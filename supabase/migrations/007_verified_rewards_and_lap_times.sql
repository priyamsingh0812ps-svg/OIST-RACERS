-- Phase 5: derive reward inputs from finalized server standings and store the
-- server-measured best lap in the existing verified race transaction.
ALTER TABLE public.race_session_players
  ADD COLUMN IF NOT EXISTS best_lap_ms integer
  CHECK (best_lap_ms IS NULL OR best_lap_ms BETWEEN 2000 AND 600000);

ALTER TABLE public.race_history
  ADD COLUMN IF NOT EXISTS race_session_id uuid REFERENCES public.race_sessions(id) ON DELETE SET NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_race_history_session_user
  ON public.race_history (race_session_id, user_id)
  WHERE race_session_id IS NOT NULL;

DROP FUNCTION IF EXISTS public.record_verified_session_race_reward(uuid, uuid, integer, integer);

-- Keep a durable link from each rewarded history row to the unique session.
CREATE OR REPLACE FUNCTION public.record_verified_session_race(
  p_race_session_id uuid,
  p_user_id uuid,
  p_mode_id text,
  p_track_id text,
  p_car_id text,
  p_position integer,
  p_total_racers integer,
  p_race_time_ms integer,
  p_best_lap_ms integer,
  p_credits integer,
  p_xp integer
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_new_balance bigint;
  v_new_xp bigint;
  v_new_level integer;
  v_is_win boolean := (p_position = 1 AND p_total_racers > 1);
  v_is_loss boolean := (p_position > 1 AND p_total_racers > 1);
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN RAISE EXCEPTION 'Service role required'; END IF;
  IF p_race_session_id IS NULL OR p_credits < 0 OR p_xp < 0
     OR p_race_time_ms NOT BETWEEN 2500 AND 3600000
     OR p_position < 1 OR p_position > p_total_racers OR p_total_racers < 2 THEN
    RAISE EXCEPTION 'Invalid verified session race parameters';
  END IF;

  INSERT INTO public.race_history (
    user_id, race_session_id, mode_id, track_id, car_id, position, total_racers,
    race_time_ms, best_lap_ms, drift_score, credits_earned, xp_earned, is_multiplayer
  ) VALUES (
    p_user_id, p_race_session_id, p_mode_id, p_track_id, p_car_id, p_position, p_total_racers,
    p_race_time_ms, p_best_lap_ms, 0, p_credits, p_xp, true
  );

  IF p_best_lap_ms IS NOT NULL AND p_best_lap_ms BETWEEN 2000 AND 600000 THEN
    INSERT INTO public.lap_records (user_id, mode_id, track_id, car_id, best_lap_ms)
    VALUES (p_user_id, p_mode_id, p_track_id, p_car_id, p_best_lap_ms)
    ON CONFLICT (user_id, mode_id, track_id)
    DO UPDATE SET
      best_lap_ms = LEAST(public.lap_records.best_lap_ms, EXCLUDED.best_lap_ms),
      car_id = CASE WHEN EXCLUDED.best_lap_ms < public.lap_records.best_lap_ms THEN EXCLUDED.car_id ELSE public.lap_records.car_id END,
      updated_at = now();
  END IF;

  UPDATE public.wallets SET balance = balance + p_credits,
    lifetime_earned = lifetime_earned + p_credits, updated_at = now()
  WHERE user_id = p_user_id RETURNING balance INTO v_new_balance;
  IF NOT FOUND THEN RAISE EXCEPTION 'Player wallet not found'; END IF;

  INSERT INTO public.transactions (user_id, amount, tx_type, reference_id, balance_after)
  VALUES (p_user_id, p_credits, 'race_reward', p_race_session_id::text, v_new_balance);

  UPDATE public.player_progression SET xp = xp + p_xp,
    level = 1 + floor((xp + p_xp) / 500)::integer,
    total_races = total_races + 1,
    wins = wins + CASE WHEN v_is_win THEN 1 ELSE 0 END,
    losses = losses + CASE WHEN v_is_loss THEN 1 ELSE 0 END,
    updated_at = now()
  WHERE user_id = p_user_id RETURNING xp, level INTO v_new_xp, v_new_level;
  IF NOT FOUND THEN RAISE EXCEPTION 'Player progression row not found'; END IF;

  PERFORM public._grant_eligible_achievements(p_user_id);
  RETURN jsonb_build_object('balance', v_new_balance, 'xp', v_new_xp, 'level', v_new_level);
END;
$$;

REVOKE ALL ON FUNCTION public.record_verified_session_race(uuid, uuid, text, text, text, integer, integer, integer, integer, integer, integer)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_verified_session_race(uuid, uuid, text, text, text, integer, integer, integer, integer, integer, integer)
  TO service_role;

CREATE OR REPLACE FUNCTION public.finalize_race_session(
  p_session_id uuid,
  p_standings jsonb
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_result jsonb;
  v_player_id uuid;
  v_rank smallint;
  v_finish_time_ms integer;
  v_best_lap_ms integer;
  v_dnf boolean;
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'Service role required';
  END IF;
  IF jsonb_typeof(p_standings) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'Standings must be an array';
  END IF;

  UPDATE public.race_sessions
  SET status = 'finished', finished_at = now(), ended_at = now(), updated_at = now()
  WHERE id = p_session_id AND status IN ('countdown', 'racing');
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Race session not found or is not active';
  END IF;

  FOR v_result IN SELECT value FROM jsonb_array_elements(p_standings)
  LOOP
    v_player_id := (v_result->>'playerId')::uuid;
    v_rank := (v_result->>'rank')::smallint;
    v_finish_time_ms := NULLIF(v_result->>'finishTimeMs', '')::integer;
    v_best_lap_ms := NULLIF(v_result->>'bestLapMs', '')::integer;
    v_dnf := COALESCE((v_result->>'dnf')::boolean, true);

    IF v_rank < 1 OR (v_finish_time_ms IS NOT NULL AND v_finish_time_ms < 0)
       OR (v_best_lap_ms IS NOT NULL AND v_best_lap_ms NOT BETWEEN 2000 AND 600000) THEN
      RAISE EXCEPTION 'Invalid final standing';
    END IF;

    UPDATE public.race_session_players
    SET connection_status = CASE WHEN v_dnf THEN 'dnf' ELSE 'finished' END,
        finish_position = v_rank,
        finish_time_ms = v_finish_time_ms,
        best_lap_ms = CASE WHEN v_dnf THEN NULL ELSE v_best_lap_ms END,
        updated_at = now()
    WHERE race_session_id = p_session_id AND player_id = v_player_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Final standing references a player outside this session';
    END IF;
  END LOOP;

  UPDATE public.race_session_players
  SET connection_status = 'dnf', updated_at = now()
  WHERE race_session_id = p_session_id
    AND finish_position IS NULL
    AND connection_status <> 'left';
END;
$$;

CREATE OR REPLACE FUNCTION public.record_verified_session_race_reward(
  p_session_id uuid,
  p_user_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_session public.race_sessions%ROWTYPE;
  v_player public.race_session_players%ROWTYPE;
  v_matching_players integer;
  v_total_racers integer;
  v_credits integer;
  v_xp integer;
  v_position_bonus numeric;
  v_result jsonb;
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'Service role required';
  END IF;

  SELECT * INTO v_session
  FROM public.race_sessions
  WHERE id = p_session_id AND status = 'finished';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Race session is not server-finished';
  END IF;

  SELECT count(*) INTO v_matching_players
  FROM public.race_session_players
  WHERE race_session_id = p_session_id AND user_id = p_user_id;
  IF v_matching_players <> 1 THEN
    RAISE EXCEPTION 'Expected exactly one verified participant for this account';
  END IF;

  SELECT * INTO v_player
  FROM public.race_session_players
  WHERE race_session_id = p_session_id AND user_id = p_user_id
  FOR UPDATE;
  IF NOT FOUND OR v_player.connection_status <> 'finished'
     OR v_player.finish_position IS NULL OR v_player.finish_time_ms IS NULL THEN
    RAISE EXCEPTION 'No verified finish for this account';
  END IF;
  IF v_player.reward_claimed_at IS NOT NULL THEN
    RAISE EXCEPTION 'Race reward has already been claimed';
  END IF;
  IF v_player.finish_time_ms < 2500 OR v_player.finish_time_ms > 3600000 THEN
    RAISE EXCEPTION 'Invalid server finish time';
  END IF;

  SELECT count(*) INTO v_total_racers
  FROM public.race_session_players
  WHERE race_session_id = p_session_id;
  IF v_total_racers < 2 OR v_player.finish_position > v_total_racers THEN
    RAISE EXCEPTION 'Invalid server standings';
  END IF;

  IF v_session.mode_id = 'drag' THEN
    v_credits := CASE WHEN v_player.finish_position = 1 THEN 22000 ELSE 11000 END;
    v_xp := CASE WHEN v_player.finish_position = 1 THEN 1600 ELSE 850 END;
  ELSE
    v_position_bonus := CASE v_player.finish_position WHEN 1 THEN 1.0 WHEN 2 THEN 0.65 ELSE 0.42 END;
    v_credits := round((15000 + v_total_racers * 1200) * v_position_bonus * 1.35)::integer;
    v_xp := round((900 + v_total_racers * 160) * v_position_bonus * 1.35)::integer;
  END IF;

  UPDATE public.race_session_players
  SET reward_claimed_at = now(), updated_at = now()
  WHERE id = v_player.id;

  v_result := public.record_verified_session_race(
    p_session_id,
    p_user_id,
    v_session.mode_id,
    v_session.track_id,
    v_player.car_id,
    v_player.finish_position,
    v_total_racers,
    v_player.finish_time_ms,
    v_player.best_lap_ms,
    v_credits,
    v_xp
  );

  RETURN v_result || jsonb_build_object('creditsAwarded', v_credits, 'xpAwarded', v_xp);
END;
$$;

REVOKE ALL ON FUNCTION public.record_verified_session_race_reward(uuid, uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_verified_session_race_reward(uuid, uuid)
  TO service_role;
