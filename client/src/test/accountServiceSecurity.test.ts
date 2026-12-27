import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  rpc: vi.fn(),
  update: vi.fn(),
  eq: vi.fn(),
  from: vi.fn(),
}));
const { rpc, update, eq, from } = mocks;

vi.mock('../lib/supabaseClient', () => ({
  supabase: {
    rpc: (...args: unknown[]) => rpc(...args),
    from: (...args: unknown[]) => from(...args),
  },
}));

import { purchaseCosmeticCloud, saveCarCustomizationCloud } from '../network/accountService';

describe('garage cloud write contracts', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    from.mockImplementation(() => ({ update, eq }));
    update.mockReturnValue({ eq });
    eq.mockImplementation((column: string) =>
      column === 'user_id' ? { eq } : Promise.resolve({ error: null })
    );
  });

  it('does not send a caller-supplied cosmetic price to the purchase RPC', async () => {
    rpc.mockResolvedValue({ data: { balance: 9000 }, error: null });

    await expect(purchaseCosmeticCloud('super-car', 'rim:mesh')).resolves.toEqual({
      ok: true,
      balance: 9000,
    });
    expect(rpc).toHaveBeenCalledWith('purchase_cosmetic', {
      p_car_id: 'super-car',
      p_item_key: 'rim:mesh',
    });
    expect(rpc).not.toHaveBeenCalledWith(
      'purchase_cosmetic',
      expect.objectContaining({ p_cost: expect.anything() })
    );
  });

  it('surfaces an insufficient-balance rejection from the atomic database purchase', async () => {
    rpc.mockResolvedValue({ data: null, error: { message: 'Insufficient currency' } });
    await expect(purchaseCosmeticCloud('super-car', 'rim:mesh')).resolves.toEqual({
      ok: false,
      error: 'Insufficient currency',
    });
  });

  it('writes customization only through the client garage update path', async () => {
    const customization = { paintColor: '#123456' };
    await saveCarCustomizationCloud('account-id', 'super-car', customization as never);
    expect(from).toHaveBeenCalledWith('unlocked_cars');
    expect(update).toHaveBeenCalledWith({ customization });
    expect(eq).toHaveBeenNthCalledWith(1, 'user_id', 'account-id');
    expect(eq).toHaveBeenNthCalledWith(2, 'car_id', 'super-car');
  });
});
