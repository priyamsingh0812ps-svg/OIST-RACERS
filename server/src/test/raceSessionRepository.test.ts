import { describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { VEHICLE_CATALOG } from '@oist-racers/shared';
import { RaceSessionRepository } from '../db/raceSessionRepository.js';

describe('race session persistence', () => {
  it('writes session and participant lifecycle events in order without transform snapshots', async () => {
    const writes: { table: string; payload: unknown }[] = [];
    const admin = {
      from: (table: string) => ({
        upsert: async (payload: unknown) => {
          writes.push({ table, payload });
          return { error: null };
        },
      }),
    } as unknown as SupabaseClient;
    const repository = new RaceSessionRepository(admin, vi.fn());
    const sessionId = 'a1b2c3d4-e5f6-4789-8123-abcdefabcdef';
    const player = {
      playerId: 'd1b2c3d4-e5f6-4789-8123-abcdefabcdef',
      userId: null,
      displayName: 'Guest Driver',
      carId: 'super-car',
      customization: VEHICLE_CATALOG[0].defaultCustomization,
      gridSlot: 0,
      connectionStatus: 'connected' as const,
    };

    const created = repository.record({
      type: 'session_created',
      session: {
        sessionId,
        roomCode: 'ABC234',
        roomName: 'Race Night',
        hostUserId: null,
        trackId: 'harbor-circuit',
        modeId: 'solo',
        laps: 2,
        maxPlayers: 6,
        phase: 'lobby',
      },
      players: [player],
    });
    const joined = repository.record({ type: 'player_joined', sessionId, player: {
      ...player,
      playerId: 'e1b2c3d4-e5f6-4789-8123-abcdefabcdef',
      gridSlot: 1,
    } });
    await Promise.all([created, joined]);

    expect(writes.map((write) => write.table)).toEqual([
      'race_sessions', 'race_session_players', 'race_session_players',
    ]);
    expect(writes[0].payload).toMatchObject({ id: sessionId, status: 'lobby' });
    expect((writes[1].payload as unknown[])[0]).toMatchObject({
      race_session_id: sessionId,
      user_id: null,
      connection_status: 'connected',
    });
  });

  it('finalizes standings using one atomic service-side RPC', async () => {
    const rpc = vi.fn().mockResolvedValue({ error: null });
    const admin = { rpc } as unknown as SupabaseClient;
    const repository = new RaceSessionRepository(admin, vi.fn());
    const sessionId = 'a1b2c3d4-e5f6-4789-8123-abcdefabcdef';

    await repository.record({
      type: 'session_finished',
      sessionId,
      standings: [{
        rank: 1,
        playerId: 'd1b2c3d4-e5f6-4789-8123-abcdefabcdef',
        name: 'Racer',
        carId: 'super-car',
        carName: 'Super Car',
        finishTimeMs: 65000,
        dnf: false,
        creditsEarned: 0,
        xpEarned: 0,
      }],
    });

    expect(rpc).toHaveBeenCalledWith('finalize_race_session', {
      p_session_id: sessionId,
      p_standings: [{
        playerId: 'd1b2c3d4-e5f6-4789-8123-abcdefabcdef',
        rank: 1,
        finishTimeMs: 65000,
        bestLapMs: null,
        dnf: false,
      }],
    });
  });

  it('keeps guest rooms operational if Supabase persistence is not configured', async () => {
    const onError = vi.fn();
    const repository = new RaceSessionRepository(null, onError);
    await expect(repository.record({
      type: 'session_abandoned',
      sessionId: 'a1b2c3d4-e5f6-4789-8123-abcdefabcdef',
      atMs: Date.now(),
    })).resolves.toBeUndefined();
    expect(onError).not.toHaveBeenCalled();
  });
});
