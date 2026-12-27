-- OIST RACERS consolidated Supabase schema bootstrap.
-- Generated from migrations 001-008 in order; apply only to a fresh Supabase project.
-- This script does not modify application code or execute itself.
BEGIN;

-- Superseded function definitions in historical migrations are replaced by later versions.

-- ============================================================================
-- Source migration: 001_oist_racers_schema.sql
-- ============================================================================
-- ============================================================================
-- OIST RACERS — Phase 9 Complete Player Account, Progression & Security Schema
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

-- ============================================================================
-- SIGNUP INITIALIZATION TRIGGER
-- ============================================================================
-- Auth signup trigger is installed after the final initializer definition.

-- ============================================================================
-- SECURE SERVER-SIDE / RPC FUNCTIONS (SECURITY DEFINER)
-- ============================================================================

-- Internal helper to evaluate & grant achievements
CREATE OR REPLACE FUNCTION public._grant_eligible_achievements(p_user_id uuid)
RETURNS text[]
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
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
SET search_path = pg_catalog, public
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

-- D. Atomic Performance Upgrade Purchase (Server-enforced tier prices)
CREATE OR REPLACE FUNCTION public.purchase_upgrade(p_car_id text, p_part text, p_target_tier integer)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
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

-- ============================================================================
-- Source migration: 002_add_showroom_vehicles.sql
-- ============================================================================
-- Final vehicle prices are defined once in the current purchase_car function in the next section.

-- Historical car catalog changes are consolidated into the final purchase_car function below.

-- ============================================================================
-- Source migration: 003_add_uploaded_glb_vehicles.sql
-- ============================================================================
-- Add the newly catalogued GLB vehicles to the existing atomic purchase flow.
-- Keep this as a forward migration so deployed databases can upgrade safely.
CREATE OR REPLACE FUNCTION public.purchase_car(p_car_id text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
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
    WHEN 'super-car' THEN 0
    WHEN 'toyota-gr-super-sport' THEN 165000
    WHEN 'cadillac-mac-26' THEN 175000
    WHEN 'ferrari-sf-26' THEN 195000
    WHEN 'veyron-enforcement' THEN 240000
    WHEN 'lamborghini-r6-tractor' THEN 65000
    WHEN 'police-interceptor-suv' THEN 95000
    WHEN 'skid-steer-loader' THEN 55000
    WHEN 'cadillac-1949-super' THEN 80000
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

-- ============================================================================
-- Source migration: 004_backend_security_hardening.sql
-- ============================================================================
-- OIST RACERS Phase 2 backend security hardening.
-- Additive migration: keep migrations 001-003 unchanged and apply this after 003.

-- The client may read cosmetic prices for display, but cannot write the price list.
CREATE TABLE IF NOT EXISTS public.cosmetic_catalog (
  item_key text PRIMARY KEY,
  cost bigint NOT NULL CHECK (cost >= 0),
  active boolean NOT NULL DEFAULT true,
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.cosmetic_catalog ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS cosmetic_catalog_active_read ON public.cosmetic_catalog;
CREATE POLICY cosmetic_catalog_active_read
  ON public.cosmetic_catalog FOR SELECT
  USING (active = true);
REVOKE ALL ON TABLE public.cosmetic_catalog FROM anon, authenticated;
GRANT SELECT ON TABLE public.cosmetic_catalog TO anon, authenticated;

INSERT INTO public.cosmetic_catalog (item_key, cost, active) VALUES
  ('finish:metallic', 0, true),
  ('finish:satin', 2200, true),
  ('finish:matte', 2800, true),
  ('finish:chrome', 6500, true),
  ('rim:turbine', 0, true),
  ('rim:five-spoke', 2500, true),
  ('rim:mesh', 4200, true),
  ('rim:aero-disc', 5800, true),
  ('spoiler:none', 0, true),
  ('spoiler:lip', 2400, true),
  ('spoiler:gt-wing', 4800, true),
  ('spoiler:swan-neck', 7200, true),
  ('decal:none', 0, true),
  ('decal:racing-stripes', 2600, true),
  ('decal:side-bolt', 3800, true),
  ('decal:apex-number', 5200, true),
  ('exhaust:dual-chrome', 0, true),
  ('exhaust:center-carbon', 3400, true),
  ('exhaust:quad-titanium', 5500, true),
  ('exhaust:flame-burnt', 7500, true),
  ('plate:dark-neon', 0, true),
  ('plate:euro-white', 1800, true),
  ('plate:gold-vip', 4500, true),
  ('underglow', 3500, true)
ON CONFLICT (item_key) DO UPDATE
SET cost = EXCLUDED.cost,
    active = EXCLUDED.active,
    updated_at = now();

-- Keep the existing owner row policy but limit authenticated UPDATE privilege to
-- the customization JSON. Inventory, ownership, cosmetics and upgrade fields
-- remain writable only by trusted SECURITY DEFINER purchase functions.
REVOKE UPDATE ON TABLE public.unlocked_cars FROM PUBLIC, anon, authenticated;
GRANT UPDATE (customization) ON TABLE public.unlocked_cars TO authenticated;

-- Remove the client-priced overload so clients cannot call the old RPC with p_cost.
DROP FUNCTION IF EXISTS public.purchase_cosmetic(text, text, bigint);

CREATE OR REPLACE FUNCTION public.purchase_cosmetic(p_car_id text, p_item_key text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_cost bigint;
  v_balance bigint;
  v_new_balance bigint;
  v_items text[];
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  SELECT cost INTO v_cost
  FROM public.cosmetic_catalog
  WHERE item_key = p_item_key AND active = true;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Unknown or unavailable cosmetic';
  END IF;

  SELECT unlocked_cosmetics INTO v_items
  FROM public.unlocked_cars
  WHERE user_id = v_uid AND car_id = p_car_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Vehicle not owned';
  END IF;

  IF p_item_key = ANY(v_items) THEN
    SELECT balance INTO v_balance FROM public.wallets WHERE user_id = v_uid;
    RETURN jsonb_build_object('balance', v_balance, 'item_key', p_item_key, 'cost', 0);
  END IF;

  SELECT balance INTO v_balance
  FROM public.wallets
  WHERE user_id = v_uid
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Player wallet not found';
  END IF;
  IF v_balance < v_cost THEN
    RAISE EXCEPTION 'Insufficient currency';
  END IF;

  IF v_cost > 0 THEN
    UPDATE public.wallets
    SET balance = balance - v_cost, updated_at = now()
    WHERE user_id = v_uid
    RETURNING balance INTO v_new_balance;

    INSERT INTO public.transactions (user_id, amount, tx_type, reference_id, balance_after)
    VALUES (v_uid, -v_cost, 'cosmetic_purchase', p_car_id || ':' || p_item_key, v_new_balance);
  ELSE
    v_new_balance := v_balance;
  END IF;

  UPDATE public.unlocked_cars
  SET unlocked_cosmetics = array_append(unlocked_cosmetics, p_item_key)
  WHERE user_id = v_uid AND car_id = p_car_id;

  RETURN jsonb_build_object('balance', v_new_balance, 'item_key', p_item_key, 'cost', v_cost);
END;
$$;

REVOKE ALL ON FUNCTION public.purchase_cosmetic(text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.purchase_cosmetic(text, text) TO authenticated;

-- Make the current default vehicle a real garage row for existing accounts.
INSERT INTO public.unlocked_cars (user_id, car_id, unlocked_cosmetics)
SELECT u.id,
       'super-car',
       ARRAY['finish:metallic', 'rim:five-spoke', 'spoiler:lip', 'decal:none', 'exhaust:dual-chrome', 'plate:euro-white']
FROM auth.users AS u
ON CONFLICT (user_id, car_id) DO NOTHING;

ALTER TABLE public.profiles
  ALTER COLUMN selected_car_id SET DEFAULT 'super-car';

UPDATE public.profiles
SET selected_car_id = 'super-car', updated_at = now()
WHERE selected_car_id NOT IN (
  'super-car', 'toyota-gr-super-sport', 'cadillac-mac-26', 'ferrari-sf-26',
  'veyron-enforcement', 'lamborghini-r6-tractor', 'police-interceptor-suv',
  'skid-steer-loader', 'cadillac-1949-super'
);

-- Replace the existing trigger function in place: preserve account initialization
-- while seeding the current catalog's free Super Car instead of retired IDs.
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_username text;
BEGIN
  v_username := COALESCE(
    NULLIF(regexp_replace(COALESCE(NEW.raw_user_meta_data->>'username', ''), '[^a-zA-Z0-9_]', '', 'g'), ''),
    'Racer_' || substr(replace(NEW.id::text, '-', ''), 1, 6)
  );

  INSERT INTO public.profiles (id, username, selected_car_id)
  VALUES (NEW.id, v_username, 'super-car')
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

  INSERT INTO public.unlocked_cars (user_id, car_id, unlocked_cosmetics)
  VALUES (
    NEW.id,
    'super-car',
    ARRAY['finish:metallic', 'rim:five-spoke', 'spoiler:lip', 'decal:none', 'exhaust:dual-chrome', 'plate:euro-white']
  )
  ON CONFLICT (user_id, car_id) DO NOTHING;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- ============================================================================
-- Source migration: 005_race_sessions.sql
-- ============================================================================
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

-- ============================================================================
-- Source migration: 006_race_validation.sql
ALTER TABLE public.race_session_players
  ADD COLUMN IF NOT EXISTS reward_claimed_at timestamptz;

-- ============================================================================
-- Source migration: 007_verified_rewards_and_lap_times.sql
-- ============================================================================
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
SET search_path = pg_catalog, public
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
SET search_path = pg_catalog, public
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
SET search_path = pg_catalog, public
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

-- ============================================================================
-- Source migration: 008_social_requests_and_leaderboards.sql
-- ============================================================================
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
SET search_path = pg_catalog, public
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
SET search_path = pg_catalog, public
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
SET search_path = pg_catalog, public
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

-- Legacy server-only settlement helper retained for migration/API compatibility.
-- Current multiplayer rewards use record_verified_session_race_reward instead.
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
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_new_balance bigint;
  v_new_xp bigint;
  v_new_level integer;
  v_is_win boolean := (p_position = 1 AND p_total_racers > 1);
  v_is_loss boolean := (p_position > 1 AND p_total_racers > 1);
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'Service role required';
  END IF;
  IF p_user_id IS NULL OR p_position < 1 OR p_total_racers < 1
     OR p_position > p_total_racers OR p_race_time_ms < 1000
     OR p_credits < 0 OR p_xp < 0 OR p_drift_score < 0
     OR (p_best_lap_ms IS NOT NULL AND p_best_lap_ms NOT BETWEEN 2000 AND 600000)
     OR p_is_multiplayer IS NULL THEN
    RAISE EXCEPTION 'Invalid race parameters';
  END IF;

  INSERT INTO public.race_history (
    user_id, mode_id, track_id, car_id, position, total_racers,
    race_time_ms, best_lap_ms, drift_score, credits_earned, xp_earned, is_multiplayer
  ) VALUES (
    p_user_id, p_mode_id, p_track_id, p_car_id, p_position, p_total_racers,
    p_race_time_ms, p_best_lap_ms, p_drift_score, p_credits, p_xp, p_is_multiplayer
  );

  IF p_best_lap_ms IS NOT NULL THEN
    INSERT INTO public.lap_records (user_id, mode_id, track_id, car_id, best_lap_ms)
    VALUES (p_user_id, p_mode_id, p_track_id, p_car_id, p_best_lap_ms)
    ON CONFLICT (user_id, mode_id, track_id)
    DO UPDATE SET
      best_lap_ms = LEAST(public.lap_records.best_lap_ms, EXCLUDED.best_lap_ms),
      car_id = CASE
        WHEN EXCLUDED.best_lap_ms < public.lap_records.best_lap_ms THEN EXCLUDED.car_id
        ELSE public.lap_records.car_id
      END,
      updated_at = pg_catalog.now();
  END IF;

  UPDATE public.wallets
  SET balance = balance + p_credits,
      lifetime_earned = lifetime_earned + p_credits,
      updated_at = pg_catalog.now()
  WHERE user_id = p_user_id
  RETURNING balance INTO v_new_balance;
  IF NOT FOUND THEN RAISE EXCEPTION 'Player wallet not found'; END IF;

  INSERT INTO public.transactions (user_id, amount, tx_type, reference_id, balance_after)
  VALUES (p_user_id, p_credits, 'race_reward', p_mode_id || ':' || p_track_id, v_new_balance);

  UPDATE public.player_progression
  SET xp = xp + p_xp,
      level = 1 + pg_catalog.floor((xp + p_xp) / 500)::integer,
      total_races = total_races + 1,
      wins = wins + CASE WHEN v_is_win THEN 1 ELSE 0 END,
      losses = losses + CASE WHEN v_is_loss THEN 1 ELSE 0 END,
      updated_at = pg_catalog.now()
  WHERE user_id = p_user_id
  RETURNING xp, level INTO v_new_xp, v_new_level;
  IF NOT FOUND THEN RAISE EXCEPTION 'Player progression row not found'; END IF;

  PERFORM public._grant_eligible_achievements(p_user_id);
  RETURN pg_catalog.jsonb_build_object(
    'balance', v_new_balance,
    'xp', v_new_xp,
    'level', v_new_level
  );
END;
$$;

-- Explicit final grants: RLS is paired with SQL privileges, never used as a substitute for them.
REVOKE CREATE ON SCHEMA public FROM PUBLIC, anon, authenticated;
GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
GRANT SELECT ON public.profiles, public.player_progression, public.achievements, public.lap_records, public.cosmetic_catalog TO anon, authenticated;
GRANT SELECT ON public.wallets, public.transactions, public.daily_rewards, public.player_achievements, public.unlocked_cars, public.race_history, public.friends TO authenticated;
GRANT UPDATE (username, club_tag, avatar_color, bio) ON public.profiles TO authenticated;
GRANT UPDATE (customization) ON public.unlocked_cars TO authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.profiles, public.player_progression, public.wallets, public.transactions, public.daily_rewards, public.achievements, public.player_achievements, public.unlocked_cars, public.race_history, public.lap_records, public.friends, public.cosmetic_catalog FROM anon, authenticated;
REVOKE ALL ON public.race_sessions, public.race_session_players FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.race_sessions, public.race_session_players TO service_role;
GRANT ALL ON public.profiles, public.player_progression, public.wallets, public.transactions, public.daily_rewards, public.achievements, public.player_achievements, public.unlocked_cars, public.race_history, public.lap_records, public.friends, public.cosmetic_catalog, public.race_sessions, public.race_session_players TO service_role;

-- Authenticated economy/social RPCs.
REVOKE ALL ON FUNCTION public.claim_daily_reward() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.purchase_car(text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.purchase_cosmetic(text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.purchase_upgrade(text, text, integer) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.send_friend_request(text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.respond_friend_request(uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.remove_friend_connection(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.claim_daily_reward() TO authenticated;
GRANT EXECUTE ON FUNCTION public.purchase_car(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.purchase_cosmetic(text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.purchase_upgrade(text, text, integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.send_friend_request(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.respond_friend_request(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.remove_friend_connection(uuid) TO authenticated;

-- Server-only routines; service_role is never distributed to the browser.
REVOKE ALL ON FUNCTION public._grant_eligible_achievements(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.record_verified_race(uuid, text, text, text, integer, integer, integer, integer, integer, integer, integer, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_verified_race(uuid, text, text, text, integer, integer, integer, integer, integer, integer, integer, boolean) TO service_role;
REVOKE ALL ON FUNCTION public.finalize_race_session(uuid, jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.record_verified_session_race(uuid, uuid, text, text, text, integer, integer, integer, integer, integer, integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.record_verified_session_race_reward(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.finalize_race_session(uuid, jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.record_verified_session_race(uuid, uuid, text, text, text, integer, integer, integer, integer, integer, integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.record_verified_session_race_reward(uuid, uuid) TO service_role;

-- The auth trigger function is callable only as a trigger, not as a client RPC.
REVOKE ALL ON FUNCTION public.handle_new_user() FROM PUBLIC, anon, authenticated;

-- Preserve the existing profile update API while allowing only garage-owned selections.
CREATE OR REPLACE FUNCTION public.enforce_selected_car_ownership()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
BEGIN
  IF NEW.selected_car_id IS DISTINCT FROM OLD.selected_car_id
     AND auth.uid() IS NOT NULL
     AND NOT EXISTS (
       SELECT 1
       FROM public.unlocked_cars AS garage
       WHERE garage.user_id = auth.uid()
         AND garage.car_id = NEW.selected_car_id
     ) THEN
    RAISE EXCEPTION 'Selected vehicle is not owned by this account';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS profiles_selected_car_ownership ON public.profiles;
CREATE TRIGGER profiles_selected_car_ownership
  BEFORE UPDATE OF selected_car_id ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.enforce_selected_car_ownership();

GRANT UPDATE (selected_car_id) ON public.profiles TO authenticated;
REVOKE ALL ON FUNCTION public.enforce_selected_car_ownership() FROM PUBLIC, anon, authenticated;

COMMIT;

