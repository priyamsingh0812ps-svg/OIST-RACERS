-- Phase 6: real, directional friend requests using the existing friends table.
-- Only participants may read a relation; all relationship writes go through
-- SECURITY DEFINER RPCs that bind the actor to auth.uid().
DROP POLICY IF EXISTS friends_owner_insert ON public.friends;
DROP POLICY IF EXISTS friends_participant_delete ON public.friends;

REVOKE ALL ON TABLE public.friends FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.friends TO authenticated;

-- Public profile rows support names in leaderboards, but profile ownership and
-- selected vehicle linkage remain protected from client updates.
REVOKE UPDATE ON TABLE public.profiles FROM PUBLIC, anon, authenticated;
GRANT UPDATE (username, club_tag, avatar_color, bio) ON TABLE public.profiles TO authenticated;

CREATE OR REPLACE FUNCTION public.send_friend_request(p_target_username text)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_target uuid;
  v_status text;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  SELECT id INTO v_target FROM public.profiles
  WHERE username = btrim(p_target_username)
  LIMIT 1;
  IF v_target IS NULL THEN RAISE EXCEPTION 'Player not found'; END IF;
  IF v_target = v_uid THEN RAISE EXCEPTION 'Cannot add yourself'; END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(
    LEAST(v_uid::text, v_target::text) || ':' || GREATEST(v_uid::text, v_target::text), 0
  ));

  SELECT status INTO v_status FROM public.friends
  WHERE (user_id = v_uid AND friend_id = v_target)
     OR (user_id = v_target AND friend_id = v_uid)
  ORDER BY CASE WHEN status = 'accepted' THEN 0 ELSE 1 END
  LIMIT 1 FOR UPDATE;
  IF v_status = 'accepted' THEN RETURN 'accepted'; END IF;

  UPDATE public.friends SET status = 'accepted'
  WHERE user_id = v_target AND friend_id = v_uid AND status = 'pending';
  IF FOUND THEN RETURN 'accepted'; END IF;

  IF EXISTS (SELECT 1 FROM public.friends
             WHERE user_id = v_uid AND friend_id = v_target AND status = 'pending') THEN
    RETURN 'pending';
  END IF;

  INSERT INTO public.friends (user_id, friend_id, status)
  VALUES (v_uid, v_target, 'pending');
  RETURN 'pending';
END;
$$;

CREATE OR REPLACE FUNCTION public.respond_friend_request(p_request_id uuid, p_action text)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_request public.friends%ROWTYPE;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  IF p_action NOT IN ('accept', 'reject', 'cancel') THEN RAISE EXCEPTION 'Invalid request action'; END IF;

  SELECT * INTO v_request FROM public.friends
  WHERE id = p_request_id AND status = 'pending'
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Friend request no longer exists'; END IF;

  IF p_action = 'cancel' THEN
    IF v_request.user_id <> v_uid THEN RAISE EXCEPTION 'Only the sender may cancel this request'; END IF;
    DELETE FROM public.friends WHERE id = p_request_id;
    RETURN 'cancelled';
  END IF;

  IF v_request.friend_id <> v_uid THEN RAISE EXCEPTION 'Only the recipient may respond to this request'; END IF;
  IF p_action = 'accept' THEN
    UPDATE public.friends SET status = 'accepted' WHERE id = p_request_id;
    RETURN 'accepted';
  END IF;
  DELETE FROM public.friends WHERE id = p_request_id;
  RETURN 'rejected';
END;
$$;

CREATE OR REPLACE FUNCTION public.remove_friend_connection(p_friend_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE v_uid uuid := auth.uid();
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  IF p_friend_id = v_uid THEN RAISE EXCEPTION 'Invalid friend'; END IF;
  DELETE FROM public.friends
  WHERE status = 'accepted'
    AND ((user_id = v_uid AND friend_id = p_friend_id)
      OR (user_id = p_friend_id AND friend_id = v_uid));
END;
$$;

REVOKE ALL ON FUNCTION public.send_friend_request(text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.respond_friend_request(uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.remove_friend_connection(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.send_friend_request(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.respond_friend_request(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.remove_friend_connection(uuid) TO authenticated;
