import { describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  createSocketAuthMiddleware,
  resolveSupabaseSocketIdentity,
  type SocketAuthMiddleware,
} from '../auth/socketAuth.js';

function makeSocket(auth: Record<string, unknown> = {}) {
  return {
    handshake: { auth },
    data: {} as Record<string, unknown>,
  };
}

async function runMiddleware(
  middleware: SocketAuthMiddleware,
  socket: ReturnType<typeof makeSocket>
): Promise<Error | undefined> {
  return new Promise((resolve) => {
    middleware(socket as never, (error) => resolve(error));
  });
}

function makeAdminMock(options: {
  user?: { id: string } | null;
  authError?: Error | null;
  profile?: { username: string } | null;
  profileError?: Error | null;
}) {
  const getUser = vi.fn().mockResolvedValue({
    data: { user: options.user === undefined ? { id: 'verified-user-1' } : options.user },
    error: options.authError ?? null,
  });
  const maybeSingle = vi.fn().mockResolvedValue({
    data: options.profile === undefined ? { username: 'VerifiedRacer' } : options.profile,
    error: options.profileError ?? null,
  });
  const eq = vi.fn(() => ({ maybeSingle }));
  const select = vi.fn(() => ({ eq }));
  const from = vi.fn(() => ({ select }));
  const admin = { auth: { getUser }, from } as unknown as SupabaseClient;
  return { admin, getUser, from, select, eq, maybeSingle };
}

describe('Socket.IO Supabase JWT authentication', () => {
  it('validates the access token and uses the verified profile username', async () => {
    const { admin, getUser, eq } = makeAdminMock({ profile: { username: 'CloudDriver' } });
    const middleware = createSocketAuthMiddleware((token) =>
      resolveSupabaseSocketIdentity(admin, token)
    );
    const socket = makeSocket({ accessToken: 'valid-access-token' });

    const error = await runMiddleware(middleware, socket);

    expect(error).toBeUndefined();
    expect(getUser).toHaveBeenCalledWith('valid-access-token');
    expect(eq).toHaveBeenCalledWith('id', 'verified-user-1');
    expect(socket.data.identity).toEqual({
      kind: 'authenticated',
      userId: 'verified-user-1',
      displayName: 'CloudDriver',
    });
  });

  it.each([
    ['expired', new Error('JWT expired')],
    ['invalid', new Error('JWT signature invalid')],
  ])('rejects a supplied %s token', async (_label, authError) => {
    const { admin } = makeAdminMock({ authError });
    const middleware = createSocketAuthMiddleware((token) =>
      resolveSupabaseSocketIdentity(admin, token)
    );
    const socket = makeSocket({ accessToken: 'bad-access-token' });

    const error = await runMiddleware(middleware, socket);

    expect(error?.message).toBe('Invalid or expired Supabase access token.');
    expect(socket.data.identity).toBeUndefined();
  });

  it('allows a missing token as a guest and does not query Supabase', async () => {
    const resolver = vi.fn();
    const middleware = createSocketAuthMiddleware(resolver);
    const socket = makeSocket();

    const error = await runMiddleware(middleware, socket);

    expect(error).toBeUndefined();
    expect(socket.data.identity).toEqual({ kind: 'guest' });
    expect(resolver).not.toHaveBeenCalled();
  });

  it('rejects a valid auth user when no verified profile is available', async () => {
    const { admin } = makeAdminMock({ profile: null });
    await expect(resolveSupabaseSocketIdentity(admin, 'valid-access-token')).rejects.toThrow(
      'Verified player profile is unavailable.'
    );
  });
});
