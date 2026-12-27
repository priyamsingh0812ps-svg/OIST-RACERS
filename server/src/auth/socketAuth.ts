import type { SupabaseClient } from '@supabase/supabase-js';
import type { Socket } from 'socket.io';

export type SocketIdentity =
  | { kind: 'guest' }
  | { kind: 'authenticated'; userId: string; displayName: string };

type AuthSocket = Socket<any, any, any, { identity?: SocketIdentity }>;
export type SocketAuthMiddleware = (socket: AuthSocket, next: (error?: Error) => void) => void;

/** Validate the bearer token with Supabase Auth and resolve the public driver name. */
export async function resolveSupabaseSocketIdentity(
  admin: SupabaseClient | null,
  accessToken: string
): Promise<Extract<SocketIdentity, { kind: 'authenticated' }>> {
  if (!admin) throw new Error('Socket authentication is unavailable.');

  const { data, error } = await admin.auth.getUser(accessToken);
  if (error || !data.user) throw new Error('Invalid or expired access token.');

  const { data: profile, error: profileError } = await admin
    .from('profiles')
    .select('username')
    .eq('id', data.user.id)
    .maybeSingle();

  if (profileError || typeof profile?.username !== 'string' || !profile.username.trim()) {
    throw new Error('Verified player profile is unavailable.');
  }

  return {
    kind: 'authenticated',
    userId: data.user.id,
    displayName: profile.username.trim().slice(0, 24),
  };
}

/** Missing credentials deliberately remain guest connections; supplied bad tokens fail closed. */
export function createSocketAuthMiddleware(
  resolveIdentity: (accessToken: string) => Promise<Extract<SocketIdentity, { kind: 'authenticated' }>>
): SocketAuthMiddleware {
  return (socket, next) => {
    const rawToken = socket.handshake.auth?.accessToken;
    const accessToken = typeof rawToken === 'string' ? rawToken.trim() : '';

    if (!accessToken) {
      socket.data.identity = { kind: 'guest' };
      next();
      return;
    }

    void resolveIdentity(accessToken)
      .then((identity) => {
        socket.data.identity = identity;
        next();
      })
      .catch(() => {
        // Keep provider details out of the client-facing handshake error.
        next(new Error('Invalid or expired Supabase access token.'));
      });
  };
}
