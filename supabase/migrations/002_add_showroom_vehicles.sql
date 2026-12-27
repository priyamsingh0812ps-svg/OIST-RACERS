-- Extend the atomic vehicle purchase allowlist for the five fictional showroom cars.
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
    WHEN 'nightfall-r35' THEN 118000
    WHEN 'velora-v10' THEN 168000
    WHEN 'circuit-rs' THEN 192000
    WHEN 'm4r-competition' THEN 108000
    WHEN 'aria-720' THEN 218000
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
