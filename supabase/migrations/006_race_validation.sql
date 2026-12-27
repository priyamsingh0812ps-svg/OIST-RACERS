-- Phase 4: make multiplayer race rewards depend on server-finalized results.
ALTER TABLE public.race_session_players
  ADD COLUMN IF NOT EXISTS reward_claimed_at timestamptz;

CREATE OR REPLACE FUNCTION public.record_verified_session_race_reward(
  p_session_id uuid,
  p_user_id uuid,
  p_credits integer,
  p_xp integer
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_session public.race_sessions%ROWTYPE;
  v_player public.race_session_players%ROWTYPE;
  v_total_racers integer;
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'Service role required';
  END IF;
  IF p_credits < 0 OR p_xp < 0 THEN
    RAISE EXCEPTION 'Invalid reward amount';
  END IF;

  SELECT * INTO v_session
  FROM public.race_sessions
  WHERE id = p_session_id AND status = 'finished';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Race session is not server-finished';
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

  UPDATE public.race_session_players
  SET reward_claimed_at = now(), updated_at = now()
  WHERE id = v_player.id;

  RETURN public.record_verified_race(
    p_user_id,
    v_session.mode_id,
    v_session.track_id,
    v_player.car_id,
    v_player.finish_position,
    v_total_racers,
    v_player.finish_time_ms,
    NULL,
    0,
    p_credits,
    p_xp,
    true
  );
END;
$$;

REVOKE ALL ON FUNCTION public.record_verified_session_race_reward(uuid, uuid, integer, integer)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_verified_session_race_reward(uuid, uuid, integer, integer)
  TO service_role;
