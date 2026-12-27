import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const migration = readFileSync(
  new URL('../../../supabase/migrations/004_backend_security_hardening.sql', import.meta.url),
  'utf8'
);

describe('backend security migration contract', () => {
  it('removes the client-priced cosmetic RPC and prices from the database catalog', () => {
    expect(migration).toContain('DROP FUNCTION IF EXISTS public.purchase_cosmetic(text, text, bigint)');
    expect(migration).toMatch(/purchase_cosmetic\(p_car_id text, p_item_key text\)/);
    expect(migration).toMatch(/SELECT cost INTO v_cost[\s\S]*FROM public\.cosmetic_catalog[\s\S]*item_key = p_item_key AND active = true/);
    expect(migration).toMatch(/IF v_balance < v_cost THEN[\s\S]*RAISE EXCEPTION 'Insufficient currency'/);
    expect(migration).not.toMatch(/purchase_cosmetic\([^)]*p_cost/);
  });

  it('revokes protected garage updates while allowing customization-only updates', () => {
    expect(migration).toContain('REVOKE UPDATE ON TABLE public.unlocked_cars FROM PUBLIC, anon, authenticated');
    expect(migration).toContain('GRANT UPDATE (customization) ON TABLE public.unlocked_cars TO authenticated');
  });

  it('initializes current accounts with the current Super Car catalog ID', () => {
    expect(migration).toContain("VALUES (NEW.id, v_username, 'super-car')");
    expect(migration).toContain("'super-car',");
    expect(migration).toMatch(/SELECT u\.id,[\s\S]*'super-car'[\s\S]*FROM auth\.users AS u/);
    expect(migration).toContain("ALTER COLUMN selected_car_id SET DEFAULT 'super-car'");
  });
});
