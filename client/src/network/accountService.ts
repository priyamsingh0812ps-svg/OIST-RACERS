import type {
  UpgradePartKey,
  UpgradeTiers,
  VehicleCustomization,
  GameModeId,
} from '@oist-racers/shared';
import { SUPER_CAR_ID, VEHICLE_CATALOG } from '@oist-racers/shared';
import { supabase } from '../lib/supabaseClient';

const SERVER_URL =
  (import.meta.env.VITE_MULTIPLAYER_URL as string | undefined) ||
  (import.meta.env.DEV ? 'http://localhost:4000' : window.location.origin);

export interface CloudProfile {
  id: string;
  username: string;
  club_tag: string;
  avatar_color: string;
  bio: string;
  selected_car_id: string;
}

export interface CloudProgression {
  xp: number;
  level: number;
  total_races: number;
  wins: number;
  losses: number;
}

export interface CloudDailyReward {
  last_claimed_date: string | null;
  streak_days: number;
  total_claims: number;
}

export interface CloudAchievement {
  id: string;
  title: string;
  description: string;
  reward_credits: number;
  reward_xp: number;
  unlocked: boolean;
  unlocked_at?: string;
}

export interface CloudRaceHistoryItem {
  id: string;
  mode_id: string;
  track_id: string;
  car_id: string;
  position: number;
  total_racers: number;
  race_time_ms: number;
  best_lap_ms: number | null;
  credits_earned: number;
  xp_earned: number;
  is_multiplayer: boolean;
  created_at: string;
}

export interface CloudFriendEntry {
  friendId: string;
  username: string;
  clubTag: string;
  level: number;
  xp: number;
}

export interface CloudFriendRequest {
  requestId: string;
  userId: string;
  username: string;
  clubTag: string;
  direction: 'incoming' | 'outgoing';
}

export interface CloudXpLeaderboardEntry {
  rank: number;
  userId: string;
  username: string;
  clubTag: string;
  level: number;
  xp: number;
  wins: number;
  totalRaces: number;
  isSelf: boolean;
}

export interface CloudTrackTimeEntry {
  rank: number;
  id: string;
  userId: string;
  driver: string;
  clubTag: string;
  carId: string;
  carName: string;
  carClass: string;
  modeId: GameModeId;
  trackId: string;
  bestLapMs: number;
  scoreLabel: string;
  isPlayer: boolean;
}

export interface CloudLeaderboardPage<T> {
  rows: T[];
  hasMore: boolean;
  error?: string;
}

export interface CloudAccountBundle {
  profile: CloudProfile;
  progression: CloudProgression;
  balance: number;
  daily: CloudDailyReward;
  unlockedCarIds: string[];
  customizationsByCar: Record<string, Partial<VehicleCustomization>>;
  unlockedItemsByCar: Record<string, string[]>;
  purchasedUpgradesByCar: Record<string, UpgradeTiers>;
  achievements: CloudAchievement[];
  raceHistory: CloudRaceHistoryItem[];
  friends: CloudFriendEntry[];
  friendRequests: CloudFriendRequest[];
  bestLapsByKey: Record<string, number>;
}

export async function signUpWithUsername(
  email: string,
  password: string,
  username: string
): Promise<{ ok: true; userId: string; needsEmailConfirm: boolean } | { ok: false; error: string }> {
  if (!supabase) return { ok: false, error: 'Supabase is not configured.' };
  const cleanUser = username.trim();
  if (!/^[a-zA-Z0-9_]{3,24}$/.test(cleanUser)) {
    return {
      ok: false,
      error: 'Username must be 3–24 characters (letters, numbers, underscores only).',
    };
  }

  // Check username uniqueness before signup
  const { data: existing } = await supabase
    .from('profiles')
    .select('id')
    .eq('username', cleanUser)
    .maybeSingle();
  if (existing) {
    return { ok: false, error: `Username "${cleanUser}" is already taken.` };
  }

  const { data, error } = await supabase.auth.signUp({
    email: email.trim(),
    password,
    options: {
      data: { username: cleanUser },
    },
  });

  if (error || !data.user) {
    return { ok: false, error: error?.message ?? 'Registration failed.' };
  }

  return {
    ok: true,
    userId: data.user.id,
    needsEmailConfirm: !data.session,
  };
}

export async function signInWithEmail(
  email: string,
  password: string
): Promise<{ ok: true; userId: string } | { ok: false; error: string }> {
  if (!supabase) return { ok: false, error: 'Supabase is not configured.' };
  const { data, error } = await supabase.auth.signInWithPassword({
    email: email.trim(),
    password,
  });
  if (error || !data.user) {
    return { ok: false, error: error?.message ?? 'Invalid login credentials.' };
  }
  return { ok: true, userId: data.user.id };
}

export async function signOutAccount(): Promise<void> {
  if (!supabase) return;
  await supabase.auth.signOut();
}

export async function fetchFullAccountBundle(userId: string): Promise<{
  ok: true;
  bundle: CloudAccountBundle;
} | {
  ok: false;
  error: string;
}> {
  if (!supabase) return { ok: false, error: 'Supabase not configured.' };

  const [
    profileRes,
    progRes,
    walletRes,
    dailyRes,
    carsRes,
    achRes,
    playerAchRes,
    historyRes,
    lapsRes,
    friendsRes,
  ] = await Promise.all([
    supabase.from('profiles').select('*').eq('id', userId).single(),
    supabase.from('player_progression').select('*').eq('user_id', userId).single(),
    supabase.from('wallets').select('balance').eq('user_id', userId).single(),
    supabase.from('daily_rewards').select('*').eq('user_id', userId).single(),
    supabase.from('unlocked_cars').select('*').eq('user_id', userId),
    supabase.from('achievements').select('*'),
    supabase.from('player_achievements').select('*').eq('user_id', userId),
    supabase
      .from('race_history')
      .select('*')
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      .limit(15),
    supabase.from('lap_records').select('mode_id, track_id, best_lap_ms').eq('user_id', userId),
    supabase.from('friends').select('id,user_id,friend_id,status')
      .or(`user_id.eq.${userId},friend_id.eq.${userId}`),
  ]);

  if (profileRes.error || !profileRes.data) {
    return {
      ok: false,
      error:
        profileRes.error?.message ??
        'Profile not found. Ensure the Supabase SQL schema migration has been applied.',
    };
  }

  const unlockedCarIds: string[] = [SUPER_CAR_ID];
  const customizationsByCar: Record<string, Partial<VehicleCustomization>> = {};
  const unlockedItemsByCar: Record<string, string[]> = {};
  const purchasedUpgradesByCar: Record<string, UpgradeTiers> = {};

  for (const row of carsRes.data ?? []) {
    if (typeof row.car_id !== 'string' || !VEHICLE_CATALOG.some((car) => car.id === row.car_id)) continue;
    if (!unlockedCarIds.includes(row.car_id)) unlockedCarIds.push(row.car_id);
    if (row.customization && typeof row.customization === 'object') {
      customizationsByCar[row.car_id as string] = row.customization as Partial<VehicleCustomization>;
    }
    if (Array.isArray(row.unlocked_cosmetics)) {
      unlockedItemsByCar[row.car_id as string] = row.unlocked_cosmetics as string[];
    }
    if (row.purchased_upgrades && typeof row.purchased_upgrades === 'object') {
      purchasedUpgradesByCar[row.car_id as string] = row.purchased_upgrades as UpgradeTiers;
    }
  }

  const unlockedAchMap = new Map<string, string>();
  for (const pa of playerAchRes.data ?? []) {
    unlockedAchMap.set(pa.achievement_id as string, pa.unlocked_at as string);
  }

  const achievements: CloudAchievement[] = (achRes.data ?? []).map((a) => ({
    id: a.id as string,
    title: a.title as string,
    description: a.description as string,
    reward_credits: Number(a.reward_credits),
    reward_xp: Number(a.reward_xp),
    unlocked: unlockedAchMap.has(a.id as string),
    unlocked_at: unlockedAchMap.get(a.id as string),
  }));

  const bestLapsByKey: Record<string, number> = {};
  for (const lr of lapsRes.data ?? []) {
    bestLapsByKey[`${lr.mode_id}:${lr.track_id}`] = Number(lr.best_lap_ms);
  }

  // Hydrate friend profiles & progression
  const friendRelations = friendsRes.data ?? [];
  const friendIds = Array.from(new Set(friendRelations.map((relation) =>
    (relation.user_id as string) === userId
      ? relation.friend_id as string
      : relation.user_id as string
  )));
  let friends: CloudFriendEntry[] = [];
  let friendRequests: CloudFriendRequest[] = [];
  if (friendIds.length > 0) {
    const [fProf, fProg] = await Promise.all([
      supabase.from('profiles').select('id, username, club_tag').in('id', friendIds),
      supabase.from('player_progression').select('user_id, level, xp').in('user_id', friendIds),
    ]);
    const profilesById = new Map((fProf.data ?? []).map((profile) => [profile.id as string, profile]));
    const progressionById = new Map((fProg.data ?? []).map((progress) => [progress.user_id as string, progress]));
    friends = friendRelations.filter((relation) => relation.status === 'accepted')
      .map((relation) => (relation.user_id as string) === userId
        ? relation.friend_id as string
        : relation.user_id as string)
      .filter((friendId, index, all) => all.indexOf(friendId) === index)
      .flatMap((friendId) => {
        const fp = profilesById.get(friendId);
        if (!fp) return [];
        const pr = progressionById.get(friendId);
        return [{
          friendId,
          username: fp.username as string,
          clubTag: fp.club_tag as string,
          level: Number(pr?.level ?? 1),
          xp: Number(pr?.xp ?? 0),
        }];
      });
    friendRequests = friendRelations.filter((relation) => relation.status === 'pending')
      .flatMap((relation) => {
        const direction = (relation.friend_id as string) === userId ? 'incoming' : 'outgoing';
        const counterpartId = direction === 'incoming'
          ? relation.user_id as string
          : relation.friend_id as string;
        const profile = profilesById.get(counterpartId);
        if (!profile) return [];
        return [{
          requestId: relation.id as string,
          userId: counterpartId,
          username: profile.username as string,
          clubTag: profile.club_tag as string,
          direction: direction as 'incoming' | 'outgoing',
        }];
      });
  }

  return {
    ok: true,
    bundle: {
      profile: profileRes.data as CloudProfile,
      progression: {
        xp: Number(progRes.data?.xp ?? 0),
        level: Number(progRes.data?.level ?? 1),
        total_races: Number(progRes.data?.total_races ?? 0),
        wins: Number(progRes.data?.wins ?? 0),
        losses: Number(progRes.data?.losses ?? 0),
      },
      balance: Number(walletRes.data?.balance ?? 125000),
      daily: {
        last_claimed_date: (dailyRes.data?.last_claimed_date as string | null) ?? null,
        streak_days: Number(dailyRes.data?.streak_days ?? 0),
        total_claims: Number(dailyRes.data?.total_claims ?? 0),
      },
      unlockedCarIds,
      customizationsByCar,
      unlockedItemsByCar,
      purchasedUpgradesByCar,
      achievements,
      raceHistory: (historyRes.data ?? []) as CloudRaceHistoryItem[],
      friends,
      friendRequests,
      bestLapsByKey,
    },
  };
}

export async function updateProfileCloud(
  userId: string,
  patch: { username?: string; club_tag?: string; bio?: string; avatar_color?: string; selected_car_id?: string }
): Promise<{ ok: boolean; error?: string }> {
  if (!supabase) return { ok: false, error: 'Supabase not configured.' };
  const { error } = await supabase
    .from('profiles')
    .update({ ...patch, updated_at: new Date().toISOString() })
    .eq('id', userId);
  if (error) return { ok: false, error: error.message };
  return { ok: true };
}

export async function saveCarCustomizationCloud(
  userId: string,
  carId: string,
  customization: VehicleCustomization
): Promise<void> {
  if (!supabase) return;
  await supabase
    .from('unlocked_cars')
    .update({ customization })
    .eq('user_id', userId)
    .eq('car_id', carId);
}

export async function purchaseCarCloud(
  carId: string
): Promise<{ ok: true; balance: number } | { ok: false; error: string }> {
  if (!supabase) return { ok: false, error: 'Not connected.' };
  const { data, error } = await supabase.rpc('purchase_car', { p_car_id: carId });
  if (error) return { ok: false, error: error.message };
  return { ok: true, balance: Number((data as { balance: number }).balance) };
}

export async function purchaseCosmeticCloud(
  carId: string,
  itemKey: string
): Promise<{ ok: true; balance: number } | { ok: false; error: string }> {
  if (!supabase) return { ok: false, error: 'Not connected.' };
  const { data, error } = await supabase.rpc('purchase_cosmetic', {
    p_car_id: carId,
    p_item_key: itemKey,
  });
  if (error) return { ok: false, error: error.message };
  return { ok: true, balance: Number((data as { balance: number }).balance) };
}

export async function purchaseUpgradeCloud(
  carId: string,
  part: UpgradePartKey,
  targetTier: number
): Promise<{ ok: true; balance: number } | { ok: false; error: string }> {
  if (!supabase) return { ok: false, error: 'Not connected.' };
  const { data, error } = await supabase.rpc('purchase_upgrade', {
    p_car_id: carId,
    p_part: part,
    p_target_tier: targetTier,
  });
  if (error) return { ok: false, error: error.message };
  return { ok: true, balance: Number((data as { balance: number }).balance) };
}

export async function claimDailyRewardCloud(): Promise<
  | {
      ok: true;
      streakDays: number;
      creditsAwarded: number;
      xpAwarded: number;
      balance: number;
      xp: number;
      level: number;
    }
  | { ok: false; error: string }
> {
  if (!supabase) return { ok: false, error: 'Not connected.' };
  const { data, error } = await supabase.rpc('claim_daily_reward');
  if (error) return { ok: false, error: error.message };
  const d = data as {
    streak_days: number;
    credits_awarded: number;
    xp_awarded: number;
    balance: number;
    xp: number;
    level: number;
  };
  return {
    ok: true,
    streakDays: d.streak_days,
    creditsAwarded: d.credits_awarded,
    xpAwarded: d.xp_awarded,
    balance: d.balance,
    xp: d.xp,
    level: d.level,
  };
}

export async function addFriendByUsername(
  _userId: string,
  friendUsername: string
): Promise<{ ok: boolean; error?: string; status?: 'pending' | 'accepted' }> {
  if (!supabase) return { ok: false, error: 'Supabase not configured.' };
  const { data, error } = await supabase.rpc('send_friend_request', {
    p_target_username: friendUsername.trim(),
  });
  if (error) return { ok: false, error: error.message };
  return { ok: true, status: data === 'accepted' ? 'accepted' : 'pending' };
}

export async function respondFriendRequestCloud(
  _userId: string,
  requestId: string,
  action: 'accept' | 'reject' | 'cancel',
): Promise<{ ok: boolean; error?: string }> {
  if (!supabase) return { ok: false, error: 'Supabase not configured.' };
  const { error } = await supabase.rpc('respond_friend_request', {
    p_request_id: requestId,
    p_action: action,
  });
  return error ? { ok: false, error: error.message } : { ok: true };
}

export async function removeFriendCloud(
  _userId: string,
  friendId: string,
): Promise<{ ok: boolean; error?: string }> {
  if (!supabase) return { ok: false, error: 'Supabase not configured.' };
  const { error } = await supabase.rpc('remove_friend_connection', { p_friend_id: friendId });
  return error ? { ok: false, error: error.message } : { ok: true };
}

export async function fetchGlobalXpLeaderboard(
  currentUserId: string | null,
  offset = 0,
  pageSize = 25,
): Promise<CloudLeaderboardPage<CloudXpLeaderboardEntry>> {
  if (!supabase) return { rows: [], hasMore: false };
  const { data: progRows, error } = await supabase
    .from('player_progression')
    .select('user_id, xp, level, wins, total_races')
    .order('xp', { ascending: false })
    .order('user_id', { ascending: true })
    .range(offset, offset + pageSize);

  if (error) return { rows: [], hasMore: false, error: error.message };
  if (!progRows || progRows.length === 0) return { rows: [], hasMore: false };
  const hasMore = progRows.length > pageSize;
  const pageRows = progRows.slice(0, pageSize);
  const ids = pageRows.map((r) => r.user_id as string);
  const { data: profRows } = await supabase
    .from('profiles')
    .select('id, username, club_tag')
    .in('id', ids);

  const profMap = new Map((profRows ?? []).map((p) => [p.id as string, p]));
  return { hasMore, rows: pageRows.map((r, idx) => {
    const p = profMap.get(r.user_id as string);
    return {
      rank: offset + idx + 1,
      userId: r.user_id as string,
      username: (p?.username as string) ?? 'Unknown_Racer',
      clubTag: (p?.club_tag as string) ?? 'OIST',
      level: Number(r.level),
      xp: Number(r.xp),
      wins: Number(r.wins),
      totalRaces: Number(r.total_races),
      isSelf: r.user_id === currentUserId,
    };
  }) };
}

export async function fetchFriendsXpLeaderboard(
  currentUserId: string,
  friendIds: string[],
  offset = 0,
  pageSize = 25,
): Promise<CloudLeaderboardPage<CloudXpLeaderboardEntry>> {
  if (!supabase) return { rows: [], hasMore: false };
  const allIds = Array.from(new Set([currentUserId, ...friendIds]));
  const [progRes, profRes] = await Promise.all([
    supabase
      .from('player_progression')
      .select('user_id, xp, level, wins, total_races')
      .in('user_id', allIds)
      .order('xp', { ascending: false })
      .order('user_id', { ascending: true })
      .range(offset, offset + pageSize),
    supabase.from('profiles').select('id, username, club_tag').in('id', allIds),
  ]);

  if (progRes.error || profRes.error) {
    return { rows: [], hasMore: false, error: progRes.error?.message ?? profRes.error?.message };
  }
  const allRows = progRes.data ?? [];
  const hasMore = allRows.length > pageSize;
  const rows = allRows.slice(0, pageSize);
  const profMap = new Map((profRes.data ?? []).map((p) => [p.id as string, p]));
  return { hasMore, rows: rows.map((r, idx) => {
    const p = profMap.get(r.user_id as string);
    return {
      rank: offset + idx + 1,
      userId: r.user_id as string,
      username: (p?.username as string) ?? 'Racer',
      clubTag: (p?.club_tag as string) ?? 'OIST',
      level: Number(r.level),
      xp: Number(r.xp),
      wins: Number(r.wins),
      totalRaces: Number(r.total_races),
      isSelf: r.user_id === currentUserId,
    };
  }) };
}

export async function fetchTrackTimesLeaderboard(input: {
  modeId: string | 'all';
  trackId?: string | 'all';
  offset?: number;
  pageSize?: number;
  currentUserId: string | null;
}): Promise<CloudLeaderboardPage<CloudTrackTimeEntry>> {
  if (!supabase) return { rows: [], hasMore: false };
  const offset = input.offset ?? 0;
  const pageSize = input.pageSize ?? 25;
  let query = supabase.from('lap_records')
    .select('user_id,mode_id,track_id,car_id,best_lap_ms')
    .order('best_lap_ms', { ascending: true })
    .order('mode_id', { ascending: true })
    .order('track_id', { ascending: true })
    .order('user_id', { ascending: true });
  if (input.modeId !== 'all') query = query.eq('mode_id', input.modeId);
  if (input.trackId && input.trackId !== 'all') query = query.eq('track_id', input.trackId);
  const { data, error } = await query.range(offset, offset + pageSize);
  if (error) return { rows: [], hasMore: false, error: error.message };
  const hasMore = (data?.length ?? 0) > pageSize;
  const pageRows = (data ?? []).slice(0, pageSize);
  if (pageRows.length === 0) return { rows: [], hasMore: false };

  const userIds = Array.from(new Set(pageRows.map((row) => row.user_id as string)));
  const { data: profiles, error: profileError } = await supabase
    .from('profiles').select('id,username,club_tag').in('id', userIds);
  if (profileError) return { rows: [], hasMore, error: profileError.message };
  const profileById = new Map((profiles ?? []).map((profile) => [profile.id as string, profile]));
  return {
    hasMore,
    rows: pageRows.map((row, index) => {
      const car = VEHICLE_CATALOG.find((item) => item.id === row.car_id);
      const lapMs = Number(row.best_lap_ms);
      const minutes = Math.floor(lapMs / 60000);
      const seconds = Math.floor((lapMs % 60000) / 1000);
      const millis = lapMs % 1000;
      const profile = profileById.get(row.user_id as string);
      return {
        rank: offset + index + 1,
        id: `${row.user_id}:${row.mode_id}:${row.track_id}`,
        userId: row.user_id as string,
        driver: (profile?.username as string) ?? 'Unknown_Racer',
        clubTag: (profile?.club_tag as string) ?? 'OIST',
        carId: row.car_id as string,
        carName: car?.name ?? 'Unknown Vehicle',
        carClass: car?.vehicleClass ?? '?',
        modeId: row.mode_id as GameModeId,
        trackId: row.track_id as string,
        bestLapMs: lapMs,
        scoreLabel: `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}.${String(millis).padStart(3, '0')}`,
        isPlayer: row.user_id === input.currentUserId,
      };
    }),
  };
}

/**
 * Requests rewards for a server-issued multiplayer session. Result fields are
 * looked up from the finalized server record; client race claims are not sent.
 */
export async function submitVerifiedRaceToServer(sessionId: string): Promise<{
  ok: boolean; balance?: number; xp?: number; level?: number; error?: string
}> {
  if (!supabase) return { ok: false, error: 'Guest mode' };
  const { data } = await supabase.auth.getSession();
  const accessToken = data.session?.access_token;
  if (!accessToken) return { ok: false, error: 'Not signed in' };

  try {
    const res = await fetch(`${SERVER_URL}/api/race/complete`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify({ sessionId }),
    });
    const json = (await res.json()) as {
      ok: boolean;
      balance?: number;
      xp?: number;
      level?: number;
      error?: string;
    };
    return json;
  } catch {
    return { ok: false, error: 'Validation server unreachable.' };
  }
}
