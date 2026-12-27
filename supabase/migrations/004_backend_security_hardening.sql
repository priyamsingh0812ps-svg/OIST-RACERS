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
SET search_path = public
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
