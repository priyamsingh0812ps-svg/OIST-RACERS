import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const supabaseUrl = process.env.SUPABASE_URL || '';
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY || '';

export const isSupabaseAdminReady = Boolean(supabaseUrl && serviceRoleKey);

export const supabaseAdmin: SupabaseClient | null = isSupabaseAdminReady
  ? createClient(supabaseUrl, serviceRoleKey, {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
      },
    })
  : null;

/** Look up garage ownership with the service-role client, always scoped to the verified user. */
export async function isCarOwnedByUser(
  admin: SupabaseClient | null,
  userId: string,
  carId: string
): Promise<boolean> {
  if (!admin) throw new Error('Supabase admin client is not configured.');
  const { data, error } = await admin
    .from('unlocked_cars')
    .select('id')
    .eq('user_id', userId)
    .eq('car_id', carId)
    .maybeSingle();
  if (error) throw error;
  return Boolean(data);
}

/**
 * Pure server-side reward calculator so clients can never dictate XP or credits.
 */
export function computeAuthoritativeRaceRewards(input: {
  modeId: string;
  position: number;
  totalRacers: number;
  driftScore: number;
  isMultiplayer: boolean;
}): { credits: number; xp: number } {
  const { modeId, position, totalRacers, driftScore, isMultiplayer } = input;

  if (modeId === 'drift') {
    const cappedScore = Math.max(0, Math.min(500_000, driftScore));
    const credits = Math.round(4500 + Math.min(35000, cappedScore * 0.45));
    const xp = Math.round(350 + Math.min(2500, cappedScore * 0.03));
    return { credits, xp };
  }

  if (modeId === 'drag') {
    const won = position === 1;
    return {
      credits: won ? 22000 : 11000,
      xp: won ? 1600 : 850,
    };
  }

  const winBonus = position === 1 ? 1.0 : position === 2 ? 0.65 : 0.42;
  const mpMult = isMultiplayer ? 1.35 : 1.0;
  const fieldBonus = Math.max(1, totalRacers) * 1200;

  return {
    credits: Math.round((15000 + fieldBonus) * winBonus * mpMult),
    xp: Math.round((900 + totalRacers * 160) * winBonus * mpMult),
  };
}
