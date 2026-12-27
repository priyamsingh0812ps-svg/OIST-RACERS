-- OIST RACERS Phase 3: persistent Socket.IO race sessions and participants.
-- Apply after 001-004. No high-frequency vehicle transforms are stored here.

CREATE TABLE IF NOT EXISTS public.race_sessions (
  id uuid PRIMARY KEY,
  room_code text NOT NULL CHECK (char_length(room_code) BETWEEN 4 AND 10),
  room_name text NOT NULL CHECK (char_length(room_name) BETWEEN 1 AND 40),
  host_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  track_id text NOT NULL,
  mode_id text NOT NULL CHECK (mode_id IN ('solo', 'drag')),
  laps smallint NOT NULL CHECK (laps BETWEEN 1 AND 10),
  max_players smallint NOT NULL CHECK (max_players BETWEEN 2 AND 8),
  status text NOT NULL CHECK (status IN ('lobby', 'countdown', 'racing', 'finished', 'abandoned')),
  created_at timestamptz NOT NULL DEFAULT now(),
  started_at timestamptz,
  finished_at timestamptz,
  ended_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_race_sessions_recent
  ON public.race_sessions (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_race_sessions_host_recent
  ON public.race_sessions (host_user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.race_session_players (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  race_session_id uuid NOT NULL REFERENCES public.race_sessions(id) ON DELETE CASCADE,
  player_id uuid NOT NULL,
  user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  display_name text NOT NULL CHECK (char_length(display_name) BETWEEN 1 AND 24),
  car_id text NOT NULL,
  customization jsonb NOT NULL DEFAULT '{}'::jsonb,
  grid_slot smallint NOT NULL CHECK (grid_slot BETWEEN 0 AND 7),
  connection_status text NOT NULL DEFAULT 'connected'
    CHECK (connection_status IN ('connected', 'disconnected', 'left', 'finished', 'dnf')),
  joined_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  disconnected_at timestamptz,
  reconnected_at timestamptz,
  left_at timestamptz,
  finish_position smallint CHECK (finish_position BETWEEN 1 AND 12),
  finish_time_ms integer CHECK (finish_time_ms IS NULL OR finish_time_ms >= 0),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (race_session_id, player_id)
);

CREATE INDEX IF NOT EXISTS idx_race_session_players_user_recent
  ON public.race_session_players (user_id, joined_at DESC)
  WHERE user_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_race_session_players_session_status
  ON public.race_session_players (race_session_id, connection_status);

ALTER TABLE public.race_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.race_session_players ENABLE ROW LEVEL SECURITY;

-- Sessions and participant writes/reads stay server-only. No client table policies are added.
REVOKE ALL ON TABLE public.race_sessions FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.race_session_players FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.race_sessions TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.race_session_players TO service_role;

-- Atomically store final standings and mark participants that did not finish as DNFs.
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
    v_dnf := COALESCE((v_result->>'dnf')::boolean, true);

    IF v_rank < 1 OR (v_finish_time_ms IS NOT NULL AND v_finish_time_ms < 0) THEN
      RAISE EXCEPTION 'Invalid final standing';
    END IF;

    UPDATE public.race_session_players
    SET connection_status = CASE WHEN v_dnf THEN 'dnf' ELSE 'finished' END,
        finish_position = v_rank,
        finish_time_ms = v_finish_time_ms,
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

REVOKE ALL ON FUNCTION public.finalize_race_session(uuid, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.finalize_race_session(uuid, jsonb) TO service_role;
