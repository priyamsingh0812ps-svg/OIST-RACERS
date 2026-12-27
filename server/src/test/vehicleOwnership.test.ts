import { describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { isCarOwnedByUser } from '../db/supabaseAdmin.js';
import { canSelectVehicle } from '../auth/vehicleOwnership.js';
import type { SocketIdentity } from '../auth/socketAuth.js';

describe('authenticated vehicle ownership', () => {
  it('allows a catalog selection only when the verified account owns the garage row', async () => {
    const ownsCar = vi.fn(async (userId: string, carId: string) =>
      userId === 'verified-user' && carId === 'super-car'
    );
    const identity: SocketIdentity = {
      kind: 'authenticated', userId: 'verified-user', displayName: 'Racer',
    };

    await expect(canSelectVehicle(identity, 'super-car', ownsCar)).resolves.toBe(true);
    await expect(canSelectVehicle(identity, 'locked-car', ownsCar)).resolves.toBe(false);
    expect(ownsCar).toHaveBeenNthCalledWith(1, 'verified-user', 'super-car');
  });

  it('preserves guest selection without a Supabase ownership lookup', async () => {
    const ownsCar = vi.fn();
    await expect(canSelectVehicle({ kind: 'guest' }, 'guest-local-car', ownsCar)).resolves.toBe(true);
    expect(ownsCar).not.toHaveBeenCalled();
  });

  it('scopes the admin garage query by both verified user ID and car ID', async () => {
    const maybeSingle = vi.fn().mockResolvedValue({ data: null, error: null });
    const eqCarId = vi.fn(() => ({ maybeSingle }));
    const eqUserId = vi.fn(() => ({ eq: eqCarId }));
    const select = vi.fn(() => ({ eq: eqUserId }));
    const from = vi.fn(() => ({ select }));
    const admin = { from } as unknown as SupabaseClient;

    await expect(isCarOwnedByUser(admin, 'verified-user', 'locked-car')).resolves.toBe(false);
    expect(from).toHaveBeenCalledWith('unlocked_cars');
    expect(select).toHaveBeenCalledWith('id');
    expect(eqUserId).toHaveBeenCalledWith('user_id', 'verified-user');
    expect(eqCarId).toHaveBeenCalledWith('car_id', 'locked-car');
  });
});
