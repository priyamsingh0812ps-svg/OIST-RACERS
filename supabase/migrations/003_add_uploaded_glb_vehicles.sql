-- Add the newly catalogued GLB vehicles to the existing atomic purchase flow.
-- Keep this as a forward migration so deployed databases can upgrade safely.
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
