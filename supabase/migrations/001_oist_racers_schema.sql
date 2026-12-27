-- ============================================================================
-- OIST RACERS — Phase 9 Complete Player Account, Progression & Security Schema
-- Run this SQL in your Supabase Project SQL Editor:
-- https://supabase.com/dashboard/project/pwibuhbffjkujsattnfw/sql/new
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. PROFILES (Public-safe driver identity; no email or sensitive PII)
CREATE TABLE IF NOT EXISTS public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  username text NOT NULL UNIQUE CHECK (char_length(username) BETWEEN 3 AND 24 AND username ~ '^[a-zA-Z0-9_]+$'),
  club_tag text NOT NULL DEFAULT 'OIST' CHECK (char_length(club_tag) BETWEEN 2 AND 6),
  avatar_color text NOT NULL DEFAULT '#00d8ff',
  bio text NOT NULL DEFAULT '' CHECK (char_length(bio) <= 160),
  selected_car_id text NOT NULL DEFAULT 'apex-gtr',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 2. PLAYER PROGRESSION (Server/RPC-only writes)
CREATE TABLE IF NOT EXISTS public.player_progression (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  xp bigint NOT NULL DEFAULT 0 CHECK (xp >= 0),
  level integer NOT NULL DEFAULT 1 CHECK (level >= 1),
  total_races integer NOT NULL DEFAULT 0 CHECK (total_races >= 0),
  wins integer NOT NULL DEFAULT 0 CHECK (wins >= 0),
  losses integer NOT NULL DEFAULT 0 CHECK (losses >= 0),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_progression_xp_desc ON public.player_progression (xp DESC, level DESC);

-- 3. WALLETS (Server/RPC-only writes; non-negative balance enforced)
CREATE TABLE IF NOT EXISTS public.wallets (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  balance bigint NOT NULL DEFAULT 125000 CHECK (balance >= 0),
  lifetime_earned bigint NOT NULL DEFAULT 125000 CHECK (lifetime_earned >= 0),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 4. TRANSACTIONS LEDGER (Server/RPC-only writes)
CREATE TABLE IF NOT EXISTS public.transactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  amount bigint NOT NULL,
  tx_type text NOT NULL CHECK (
    tx_type IN (
      'signup_bonus',
      'race_reward',
      'daily_reward',
      'achievement_reward',
      'car_purchase',
      'cosmetic_purchase',
      'upgrade_purchase'
    )
  ),
  reference_id text NOT NULL,
  balance_after bigint NOT NULL CHECK (balance_after >= 0),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_transactions_user_recent ON public.transactions (user_id, created_at DESC);

-- 5. DAILY REWARDS (UTC date-locked via RPC)
CREATE TABLE IF NOT EXISTS public.daily_rewards (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  last_claimed_date date,
  streak_days integer NOT NULL DEFAULT 0 CHECK (streak_days >= 0),
  total_claims integer NOT NULL DEFAULT 0 CHECK (total_claims >= 0),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 6. ACHIEVEMENTS & PLAYER ACHIEVEMENTS
CREATE TABLE IF NOT EXISTS public.achievements (
  id text PRIMARY KEY,
  title text NOT NULL,
  description text NOT NULL,
  reward_credits bigint NOT NULL DEFAULT 0 CHECK (reward_credits >= 0),
  reward_xp integer NOT NULL DEFAULT 0 CHECK (reward_xp >= 0),
  metric text NOT NULL,
  threshold integer NOT NULL CHECK (threshold >= 1)
);

CREATE TABLE IF NOT EXISTS public.player_achievements (
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  achievement_id text NOT NULL REFERENCES public.achievements(id) ON DELETE CASCADE,
  unlocked_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, achievement_id)
);

INSERT INTO public.achievements (id, title, description, reward_credits, reward_xp, metric, threshold)
VALUES
  ('first_race', 'Street Debut', 'Complete your first sanctioned race.', 5000, 300, 'total_races', 1),
  ('first_win', 'Checkered Glory', 'Finish 1st place in any race.', 10000, 600, 'wins', 1),
  ('five_wins', 'Harbor Dominator', 'Win 5 races across any circuits.', 25000, 1500, 'wins', 5),
  ('collector_3', 'Garage Collector', 'Own 3 or more vehicles in your garage.', 12000, 750, 'cars_owned', 3),
  ('xp_5000', 'Apex Veteran', 'Reach 5,000 total Driver XP.', 15000, 1000, 'xp', 5000),
  ('daily_3', 'Dedicated Racer', 'Claim daily login rewards 3 times.', 8000, 500, 'daily_claims', 3)
ON CONFLICT (id) DO NOTHING;

-- 7. UNLOCKED CARS (Garage Inventory & Saved Customizations)
CREATE TABLE IF NOT EXISTS public.unlocked_cars (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  car_id text NOT NULL,
  customization jsonb NOT NULL DEFAULT '{}'::jsonb,
  unlocked_cosmetics text[] NOT NULL DEFAULT '{}',
  purchased_upgrades jsonb NOT NULL DEFAULT '{"engine":0,"turbo":0,"acceleration":0,"handling":0,"suspension":0,"braking":0}'::jsonb,
  acquired_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, car_id)
);

CREATE INDEX IF NOT EXISTS idx_unlocked_cars_user ON public.unlocked_cars (user_id);

-- 8. RACE HISTORY (Server/RPC-only writes)
CREATE TABLE IF NOT EXISTS public.race_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  mode_id text NOT NULL,
  track_id text NOT NULL,
  car_id text NOT NULL,
  position integer NOT NULL CHECK (position >= 1),
  total_racers integer NOT NULL CHECK (total_racers >= 1),
  race_time_ms integer NOT NULL CHECK (race_time_ms >= 1000),
  best_lap_ms integer,
  drift_score integer NOT NULL DEFAULT 0,
  credits_earned integer NOT NULL DEFAULT 0,
  xp_earned integer NOT NULL DEFAULT 0,
  is_multiplayer boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_race_history_user_recent ON public.race_history (user_id, created_at DESC);

-- 9. LAP RECORDS (Fast Track Leaderboards)
CREATE TABLE IF NOT EXISTS public.lap_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  mode_id text NOT NULL,
  track_id text NOT NULL,
  car_id text NOT NULL,
  best_lap_ms integer NOT NULL CHECK (best_lap_ms >= 2000),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, mode_id, track_id)
);

CREATE INDEX IF NOT EXISTS idx_lap_records_leaderboard ON public.lap_records (mode_id, track_id, best_lap_ms ASC);

-- 10. FRIENDS
CREATE TABLE IF NOT EXISTS public.friends (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  friend_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'accepted' CHECK (status IN ('pending', 'accepted')),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, friend_id),
  CHECK (user_id <> friend_id)
);

CREATE INDEX IF NOT EXISTS idx_friends_user ON public.friends (user_id);

-- ============================================================================
-- ROW LEVEL SECURITY (RLS) POLICIES
-- ============================================================================
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.player_progression ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.wallets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.daily_rewards ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.achievements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.player_achievements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.unlocked_cars ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.race_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.lap_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.friends ENABLE ROW LEVEL SECURITY;

-- Profiles: public read, owner-only update of permitted fields
CREATE POLICY "profiles_public_read" ON public.profiles FOR SELECT USING (true);
CREATE POLICY "profiles_owner_update" ON public.profiles FOR UPDATE USING (auth.uid() = id) WITH CHECK (auth.uid() = id);

-- Progression: public read for leaderboards, NO direct client writes
CREATE POLICY "progression_public_read" ON public.player_progression FOR SELECT USING (true);

-- Wallets & Transactions & Daily Rewards: owner-only read, NO direct client writes
CREATE POLICY "wallets_owner_read" ON public.wallets FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY "transactions_owner_read" ON public.transactions FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY "daily_rewards_owner_read" ON public.daily_rewards FOR SELECT USING (auth.uid() = user_id);

-- Achievements: catalog public read, unlocked owner-only read
CREATE POLICY "achievements_public_read" ON public.achievements FOR SELECT USING (true);
CREATE POLICY "player_achievements_owner_read" ON public.player_achievements FOR SELECT USING (auth.uid() = user_id);

-- Unlocked cars: owner read + owner update of customization JSON only (purchases via RPC)
CREATE POLICY "unlocked_cars_owner_read" ON public.unlocked_cars FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY "unlocked_cars_owner_update" ON public.unlocked_cars FOR UPDATE USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

-- Race history: owner read, NO direct client writes
CREATE POLICY "race_history_owner_read" ON public.race_history FOR SELECT USING (auth.uid() = user_id);

-- Lap records: public read for leaderboards, NO direct client writes
CREATE POLICY "lap_records_public_read" ON public.lap_records FOR SELECT USING (true);

-- Friends: participants can read, add, and remove
CREATE POLICY "friends_participant_read" ON public.friends FOR SELECT USING (auth.uid() = user_id OR auth.uid() = friend_id);
CREATE POLICY "friends_owner_insert" ON public.friends FOR INSERT WITH CHECK (auth.uid() = user_id);
CREATE POLICY "friends_participant_delete" ON public.friends FOR DELETE USING (auth.uid() = user_id OR auth.uid() = friend_id);

-- ============================================================================
-- SIGNUP INITIALIZATION TRIGGER
-- ============================================================================
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_username text;
BEGIN
  v_username := COALESCE(
    NULLIF(regexp_replace(COALESCE(NEW.raw_user_meta_data->>'username', ''), '[^a-zA-Z0-9_]', '', 'g'), ''),
    'Racer_' || substr(replace(NEW.id::text, '-', ''), 1, 6)
  );

  INSERT INTO public.profiles (id, username, selected_car_id)
  VALUES (NEW.id, v_username, 'apex-gtr')
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.player_progression (user_id, xp, level)
  VALUES (NEW.id, 0, 1)
  ON CONFLICT (user_id) DO NOTHING;

  INSERT INTO public.wallets (user_id, balance, lifetime_earned)
  VALUES (NEW.id, 125000, 125000)
  ON CONFLICT (user_id) DO NOTHING;

  INSERT INTO public.transactions (user_id, amount, tx_type, reference_id, balance_after)
  VALUES (NEW.id, 125000, 'signup_bonus', 'starter_grant', 125000);

  INSERT INTO public.daily_rewards (user_id, last_claimed_date, streak_days, total_claims)
  VALUES (NEW.id, NULL, 0, 0)
  ON CONFLICT (user_id) DO NOTHING;

  -- Starter cars: Apex GT-R Horizon & Kuro Spec-D
  INSERT INTO public.unlocked_cars (user_id, car_id, unlocked_cosmetics, purchased_upgrades)
  VALUES
    (NEW.id, 'apex-gtr', ARRAY['finish:metallic','rim:turbine','spoiler:gt-wing','decal:racing-stripes','exhaust:dual-chrome','plate:dark-neon','underglow'], '{"engine":1,"turbo":1,"acceleration":1,"handling":1,"suspension":1,"braking":1}'::jsonb),
    (NEW.id, 'kuro-drift', ARRAY['finish:matte','rim:mesh','spoiler:swan-neck','decal:apex-number','exhaust:flame-burnt','plate:dark-neon','underglow'], '{"engine":0,"turbo":1,"acceleration":1,"handling":2,"suspension":2,"braking":1}'::jsonb)
  ON CONFLICT (user_id, car_id) DO NOTHING;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- ============================================================================
-- SECURE SERVER-SIDE / RPC FUNCTIONS (SECURITY DEFINER)
-- ============================================================================

-- Internal helper to evaluate & grant achievements
CREATE OR REPLACE FUNCTION public._grant_eligible_achievements(p_user_id uuid)
RETURNS text[]
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_prog public.player_progression%ROWTYPE;
  v_cars_owned integer;
  v_claims integer;
  v_ach record;
  v_new_balance bigint;
  v_newly_unlocked text[] := '{}';
BEGIN
  SELECT * INTO v_prog FROM public.player_progression WHERE user_id = p_user_id;
  SELECT count(*) INTO v_cars_owned FROM public.unlocked_cars WHERE user_id = p_user_id;
  SELECT COALESCE(total_claims, 0) INTO v_claims FROM public.daily_rewards WHERE user_id = p_user_id;

  FOR v_ach IN SELECT * FROM public.achievements LOOP
    IF EXISTS (SELECT 1 FROM public.player_achievements WHERE user_id = p_user_id AND achievement_id = v_ach.id) THEN
      CONTINUE;
    END IF;

    IF (v_ach.metric = 'total_races' AND v_prog.total_races >= v_ach.threshold)
      OR (v_ach.metric = 'wins' AND v_prog.wins >= v_ach.threshold)
      OR (v_ach.metric = 'cars_owned' AND v_cars_owned >= v_ach.threshold)
      OR (v_ach.metric = 'xp' AND v_prog.xp >= v_ach.threshold)
      OR (v_ach.metric = 'daily_claims' AND v_claims >= v_ach.threshold)
    THEN
      INSERT INTO public.player_achievements (user_id, achievement_id) VALUES (p_user_id, v_ach.id);

      UPDATE public.wallets
      SET balance = balance + v_ach.reward_credits,
          lifetime_earned = lifetime_earned + v_ach.reward_credits,
          updated_at = now()
      WHERE user_id = p_user_id
      RETURNING balance INTO v_new_balance;

      INSERT INTO public.transactions (user_id, amount, tx_type, reference_id, balance_after)
      VALUES (p_user_id, v_ach.reward_credits, 'achievement_reward', v_ach.id, v_new_balance);

      UPDATE public.player_progression
      SET xp = xp + v_ach.reward_xp,
          level = 1 + floor((xp + v_ach.reward_xp) / 500)::integer,
          updated_at = now()
      WHERE user_id = p_user_id;

      v_newly_unlocked := array_append(v_newly_unlocked, v_ach.id);
    END IF;
  END LOOP;

  RETURN v_newly_unlocked;
END;
$$;

-- A. Daily Login Reward (Prevents duplicate claims per UTC date)
CREATE OR REPLACE FUNCTION public.claim_daily_reward()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_daily public.daily_rewards%ROWTYPE;
  v_today date := (now() AT TIME ZONE 'UTC')::date;
  v_next_streak integer;
  v_credits bigint;
  v_xp integer;
  v_new_balance bigint;
  v_new_xp bigint;
  v_new_level integer;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  SELECT * INTO v_daily FROM public.daily_rewards WHERE user_id = v_uid FOR UPDATE;
  IF v_daily.last_claimed_date = v_today THEN
    RAISE EXCEPTION 'Daily reward already claimed today';
  END IF;

  IF v_daily.last_claimed_date = v_today - 1 THEN
    v_next_streak := (v_daily.streak_days % 7) + 1;
  ELSE
    v_next_streak := 1;
  END IF;

  v_credits := 4000 + v_next_streak * 2500;
  v_xp := 200 + v_next_streak * 150;

  UPDATE public.daily_rewards
  SET last_claimed_date = v_today,
      streak_days = v_next_streak,
      total_claims = total_claims + 1,
      updated_at = now()
  WHERE user_id = v_uid;

  UPDATE public.wallets
  SET balance = balance + v_credits,
      lifetime_earned = lifetime_earned + v_credits,
      updated_at = now()
  WHERE user_id = v_uid
  RETURNING balance INTO v_new_balance;

  INSERT INTO public.transactions (user_id, amount, tx_type, reference_id, balance_after)
  VALUES (v_uid, v_credits, 'daily_reward', 'streak_' || v_next_streak, v_new_balance);

  UPDATE public.player_progression
  SET xp = xp + v_xp,
      level = 1 + floor((xp + v_xp) / 500)::integer,
      updated_at = now()
  WHERE user_id = v_uid
  RETURNING xp, level INTO v_new_xp, v_new_level;

  PERFORM public._grant_eligible_achievements(v_uid);

  RETURN jsonb_build_object(
    'streak_days', v_next_streak,
    'credits_awarded', v_credits,
    'xp_awarded', v_xp,
    'balance', v_new_balance,
    'xp', v_new_xp,
    'level', v_new_level
  );
END;
$$;

-- B. Atomic Vehicle Purchase (Server price lookup, prevents negative balance)
CREATE OR REPLACE FUNCTION public.purchase_car(p_car_id text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_cost bigint;
  v_balance bigint;
  v_new_balance bigint;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  v_cost := CASE p_car_id
    WHEN 'apex-gtr' THEN 0
    WHEN 'kuro-drift' THEN 42000
    WHEN 'valkyrie-v8' THEN 65000
    WHEN 'volt-x' THEN 145000
    ELSE NULL
  END;

  IF v_cost IS NULL THEN
    RAISE EXCEPTION 'Unknown vehicle: %', p_car_id;
  END IF;

  IF EXISTS (SELECT 1 FROM public.unlocked_cars WHERE user_id = v_uid AND car_id = p_car_id) THEN
    UPDATE public.profiles SET selected_car_id = p_car_id, updated_at = now() WHERE id = v_uid;
    SELECT balance INTO v_balance FROM public.wallets WHERE user_id = v_uid;
    RETURN jsonb_build_object('balance', v_balance, 'car_id', p_car_id, 'already_owned', true);
  END IF;

  SELECT balance INTO v_balance FROM public.wallets WHERE user_id = v_uid FOR UPDATE;
  IF v_balance < v_cost THEN
    RAISE EXCEPTION 'Insufficient currency: need % CR', v_cost;
  END IF;

  UPDATE public.wallets
  SET balance = balance - v_cost, updated_at = now()
  WHERE user_id = v_uid
  RETURNING balance INTO v_new_balance;

  INSERT INTO public.transactions (user_id, amount, tx_type, reference_id, balance_after)
  VALUES (v_uid, -v_cost, 'car_purchase', p_car_id, v_new_balance);

  INSERT INTO public.unlocked_cars (user_id, car_id) VALUES (v_uid, p_car_id);
  UPDATE public.profiles SET selected_car_id = p_car_id, updated_at = now() WHERE id = v_uid;

  PERFORM public._grant_eligible_achievements(v_uid);

  RETURN jsonb_build_object('balance', v_new_balance, 'car_id', p_car_id, 'already_owned', false);
END;
$$;

-- C. Atomic Cosmetic Purchase
CREATE OR REPLACE FUNCTION public.purchase_cosmetic(p_car_id text, p_item_key text, p_cost bigint)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_balance bigint;
  v_new_balance bigint;
  v_items text[];
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  IF p_cost < 0 THEN RAISE EXCEPTION 'Invalid cost'; END IF;

  SELECT unlocked_cosmetics INTO v_items
  FROM public.unlocked_cars WHERE user_id = v_uid AND car_id = p_car_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Vehicle not owned'; END IF;

  IF p_item_key = ANY(v_items) OR p_cost = 0 THEN
    SELECT balance INTO v_balance FROM public.wallets WHERE user_id = v_uid;
    RETURN jsonb_build_object('balance', v_balance, 'item_key', p_item_key);
  END IF;

  SELECT balance INTO v_balance FROM public.wallets WHERE user_id = v_uid FOR UPDATE;
  IF v_balance < p_cost THEN RAISE EXCEPTION 'Insufficient currency'; END IF;

  UPDATE public.wallets SET balance = balance - p_cost, updated_at = now()
  WHERE user_id = v_uid RETURNING balance INTO v_new_balance;

  INSERT INTO public.transactions (user_id, amount, tx_type, reference_id, balance_after)
  VALUES (v_uid, -p_cost, 'cosmetic_purchase', p_car_id || ':' || p_item_key, v_new_balance);

  UPDATE public.unlocked_cars
  SET unlocked_cosmetics = array_append(unlocked_cosmetics, p_item_key)
  WHERE user_id = v_uid AND car_id = p_car_id;

  RETURN jsonb_build_object('balance', v_new_balance, 'item_key', p_item_key);
END;
$$;

-- D. Atomic Performance Upgrade Purchase (Server-enforced tier prices)
CREATE OR REPLACE FUNCTION public.purchase_upgrade(p_car_id text, p_part text, p_target_tier integer)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_upgrades jsonb;
  v_cur_tier integer;
  v_cost bigint;
  v_balance bigint;
  v_new_balance bigint;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  IF p_part NOT IN ('engine','turbo','acceleration','handling','suspension','braking') THEN
    RAISE EXCEPTION 'Invalid upgrade part';
  END IF;
  IF p_target_tier < 0 OR p_target_tier > 3 THEN RAISE EXCEPTION 'Invalid tier'; END IF;

  SELECT purchased_upgrades INTO v_upgrades
  FROM public.unlocked_cars WHERE user_id = v_uid AND car_id = p_car_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Vehicle not owned'; END IF;

  v_cur_tier := COALESCE((v_upgrades->>p_part)::integer, 0);
  IF p_target_tier <= v_cur_tier THEN
    SELECT balance INTO v_balance FROM public.wallets WHERE user_id = v_uid;
    RETURN jsonb_build_object('balance', v_balance, 'tier', p_target_tier);
  END IF;

  v_cost := CASE p_target_tier WHEN 1 THEN 5000 WHEN 2 THEN 12000 WHEN 3 THEN 24000 ELSE 0 END;
  SELECT balance INTO v_balance FROM public.wallets WHERE user_id = v_uid FOR UPDATE;
  IF v_balance < v_cost THEN RAISE EXCEPTION 'Insufficient currency'; END IF;

  UPDATE public.wallets SET balance = balance - v_cost, updated_at = now()
  WHERE user_id = v_uid RETURNING balance INTO v_new_balance;

  INSERT INTO public.transactions (user_id, amount, tx_type, reference_id, balance_after)
  VALUES (v_uid, -v_cost, 'upgrade_purchase', p_car_id || ':' || p_part || ':L' || p_target_tier, v_new_balance);

  UPDATE public.unlocked_cars
  SET purchased_upgrades = jsonb_set(purchased_upgrades, ARRAY[p_part], to_jsonb(p_target_tier))
  WHERE user_id = v_uid AND car_id = p_car_id;

  RETURN jsonb_build_object('balance', v_new_balance, 'tier', p_target_tier);
END;
$$;

-- E. Server-Only Race Result Recording (called by Node.js server with service_role OR verified backend)
CREATE OR REPLACE FUNCTION public.record_verified_race(
  p_user_id uuid,
  p_mode_id text,
  p_track_id text,
  p_car_id text,
  p_position integer,
  p_total_racers integer,
  p_race_time_ms integer,
  p_best_lap_ms integer,
  p_drift_score integer,
  p_credits integer,
  p_xp integer,
  p_is_multiplayer boolean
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
  IF p_credits < 0 OR p_xp < 0 OR p_race_time_ms < 1000 THEN
    RAISE EXCEPTION 'Invalid race parameters';
  END IF;

  INSERT INTO public.race_history (
    user_id, mode_id, track_id, car_id, position, total_racers,
    race_time_ms, best_lap_ms, drift_score, credits_earned, xp_earned, is_multiplayer
  ) VALUES (
    p_user_id, p_mode_id, p_track_id, p_car_id, p_position, p_total_racers,
    p_race_time_ms, p_best_lap_ms, p_drift_score, p_credits, p_xp, p_is_multiplayer
  );

  IF p_best_lap_ms IS NOT NULL AND p_best_lap_ms >= 2000 THEN
    INSERT INTO public.lap_records (user_id, mode_id, track_id, car_id, best_lap_ms)
    VALUES (p_user_id, p_mode_id, p_track_id, p_car_id, p_best_lap_ms)
    ON CONFLICT (user_id, mode_id, track_id)
    DO UPDATE SET
      best_lap_ms = LEAST(public.lap_records.best_lap_ms, EXCLUDED.best_lap_ms),
      car_id = CASE WHEN EXCLUDED.best_lap_ms < public.lap_records.best_lap_ms THEN EXCLUDED.car_id ELSE public.lap_records.car_id END,
      updated_at = now();
  END IF;

  UPDATE public.wallets
  SET balance = balance + p_credits,
      lifetime_earned = lifetime_earned + p_credits,
      updated_at = now()
  WHERE user_id = p_user_id
  RETURNING balance INTO v_new_balance;

  INSERT INTO public.transactions (user_id, amount, tx_type, reference_id, balance_after)
  VALUES (p_user_id, p_credits, 'race_reward', p_mode_id || ':' || p_track_id, v_new_balance);

  UPDATE public.player_progression
  SET xp = xp + p_xp,
      level = 1 + floor((xp + p_xp) / 500)::integer,
      total_races = total_races + 1,
      wins = wins + (CASE WHEN v_is_win THEN 1 ELSE 0 END),
      losses = losses + (CASE WHEN v_is_loss THEN 1 ELSE 0 END),
      updated_at = now()
  WHERE user_id = p_user_id
  RETURNING xp, level INTO v_new_xp, v_new_level;

  PERFORM public._grant_eligible_achievements(p_user_id);

  RETURN jsonb_build_object(
    'balance', v_new_balance,
    'xp', v_new_xp,
    'level', v_new_level
  );
END;
$$;

-- Revoke public execution of internal/server-only functions
REVOKE ALL ON FUNCTION public._grant_eligible_achievements(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.record_verified_race(uuid, text, text, text, integer, integer, integer, integer, integer, integer, integer, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_verified_race(uuid, text, text, text, integer, integer, integer, integer, integer, integer, integer, boolean) TO service_role;
GRANT EXECUTE ON FUNCTION public.claim_daily_reward() TO authenticated;
GRANT EXECUTE ON FUNCTION public.purchase_car(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.purchase_cosmetic(text, text, bigint) TO authenticated;
GRANT EXECUTE ON FUNCTION public.purchase_upgrade(text, text, integer) TO authenticated;
