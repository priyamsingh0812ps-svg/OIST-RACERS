import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  client: null as unknown,
  from: vi.fn(),
  rpc: vi.fn(),
}));

vi.mock('../lib/supabaseClient', () => ({
  get supabase() { return mocks.client; },
}));

import {
  addFriendByUsername,
  fetchGlobalXpLeaderboard,
  fetchTrackTimesLeaderboard,
  removeFriendCloud,
  respondFriendRequestCloud,
  submitVerifiedRaceToServer,
} from '../network/accountService';

interface MockQuery {
  select: () => MockQuery;
  eq: () => MockQuery;
  or: () => MockQuery;
  order: () => MockQuery;
  in: () => Promise<{ data: unknown[]; error: null | { message: string } }>;
  range: (from: number, to: number) => Promise<{ data: unknown[]; error: null | { message: string } }>;
}

function queryFor(data: unknown[], error: null | { message: string } = null): MockQuery {
  const query = {} as MockQuery;
  query.select = vi.fn(() => query);
  query.eq = vi.fn(() => query);
  query.or = vi.fn(() => query);
  query.order = vi.fn(() => query);
  query.in = vi.fn(() => Promise.resolve({ data, error }));
  query.range = vi.fn((from: number, to: number) =>
    Promise.resolve({ data: data.slice(from, to + 1), error })
  );
  return query;
}

describe('cloud social features and leaderboards', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.client = {
      from: mocks.from,
      rpc: mocks.rpc,
      auth: { getSession: vi.fn().mockResolvedValue({ data: { session: { access_token: 'valid-access-token' } } }) },
    };
    mocks.rpc.mockResolvedValue({ data: 'pending', error: null });
    mocks.from.mockImplementation((table: string) => {
      if (table === 'lap_records') return queryFor([
        { user_id: 'driver-1', mode_id: 'time-trial', track_id: 'harbor-circuit', car_id: 'super-car', best_lap_ms: 65432 },
        { user_id: 'driver-2', mode_id: 'time-trial', track_id: 'harbor-circuit', car_id: 'super-car', best_lap_ms: 70000 },
      ]);
      if (table === 'profiles') return queryFor([
        { id: 'driver-1', username: 'HarborAce', club_tag: 'OIST' },
        { id: 'driver-2', username: 'CoastRunner', club_tag: 'APEX' },
      ]);
      if (table === 'player_progression') return queryFor([
        { user_id: 'driver-1', xp: 1200, level: 3, wins: 2, total_races: 4 },
        { user_id: 'driver-2', xp: 900, level: 2, wins: 1, total_races: 3 },
      ]);
      throw new Error(`Unexpected table ${table}`);
    });
  });

  it('queries actual lap_records for guest and signed-in leaderboard views with page ranges', async () => {
    const page = await fetchTrackTimesLeaderboard({
      modeId: 'all', offset: 0, pageSize: 1, currentUserId: null,
    });
    expect(page.hasMore).toBe(true);
    expect(page.rows[0]).toMatchObject({
      driver: 'HarborAce', carName: 'Super Car', bestLapMs: 65432, rank: 1,
    });
    expect(mocks.from).toHaveBeenCalledWith('lap_records');
    const range = mocks.from.mock.results[0].value.range;
    expect(range).toHaveBeenCalledWith(0, 1);

    const next = await fetchTrackTimesLeaderboard({
      modeId: 'all', offset: 1, pageSize: 1, currentUserId: 'driver-2',
    });
    expect(next.rows[0]).toMatchObject({ driver: 'CoastRunner', rank: 2, isPlayer: true });
  });

  it('paginates public XP rankings and handles unavailable backend configuration for guests', async () => {
    const page = await fetchGlobalXpLeaderboard(null, 0, 1);
    expect(page.rows[0]).toMatchObject({ username: 'HarborAce', rank: 1, xp: 1200 });
    expect(page.hasMore).toBe(true);

    mocks.client = null;
    await expect(fetchGlobalXpLeaderboard(null)).resolves.toEqual({ rows: [], hasMore: false });
    await expect(fetchTrackTimesLeaderboard({ modeId: 'all', currentUserId: null }))
      .resolves.toEqual({ rows: [], hasMore: false });
  });

  it('sends friend requests and responses through identity-bound database RPCs', async () => {
    await expect(addFriendByUsername('untrusted-id', 'Racer_2')).resolves.toMatchObject({
      ok: true, status: 'pending',
    });
    expect(mocks.rpc).toHaveBeenCalledWith('send_friend_request', { p_target_username: 'Racer_2' });
    expect(mocks.from).not.toHaveBeenCalled();

    await expect(respondFriendRequestCloud('untrusted-id', 'request-id', 'accept'))
      .resolves.toEqual({ ok: true });
    expect(mocks.rpc).toHaveBeenCalledWith('respond_friend_request', {
      p_request_id: 'request-id', p_action: 'accept',
    });

    await removeFriendCloud('untrusted-id', 'friend-id');
    expect(mocks.rpc).toHaveBeenCalledWith('remove_friend_connection', { p_friend_id: 'friend-id' });
  });

  it('surfaces rejected friend writes instead of mutating local-only state', async () => {
    mocks.rpc.mockResolvedValue({ data: null, error: { message: 'Only the recipient may respond' } });
    await expect(respondFriendRequestCloud('me', 'other-request', 'accept')).resolves.toEqual({
      ok: false, error: 'Only the recipient may respond',
    });
  });

  it('submits only the server-issued session ID for reward settlement', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      json: async () => ({ ok: true, creditsAwarded: 29970, xpAwarded: 2511 }),
    });
    vi.stubGlobal('fetch', fetchMock);
    await submitVerifiedRaceToServer('98f0f363-7874-44df-9221-20223cc84d56');
    const request = fetchMock.mock.calls[0][1] as RequestInit;
    expect(JSON.parse(String(request.body))).toEqual({
      sessionId: '98f0f363-7874-44df-9221-20223cc84d56',
    });
    expect(request.headers).toMatchObject({ Authorization: 'Bearer valid-access-token' });
    vi.unstubAllGlobals();
  });
});
