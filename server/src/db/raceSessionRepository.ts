import type { SupabaseClient } from '@supabase/supabase-js';
import type { MultiplayerStandingEntry } from '@oist-racers/shared';
import type { RaceSessionLifecycleEvent } from '../rooms/RoomManager.js';

/** Persists lifecycle events in order per race session; movement snapshots are never written here. */
export class RaceSessionRepository {
  private readonly pendingBySession = new Map<string, Promise<void>>();

  constructor(
    private readonly admin: SupabaseClient | null,
    private readonly onError: (message: string, error: unknown) => void = (message, error) => {
      console.error(message, error);
    }
  ) {}

  public record(event: RaceSessionLifecycleEvent): Promise<void> {
    const sessionId = event.type === 'session_created' ? event.session.sessionId : event.sessionId;
    const previous = this.pendingBySession.get(sessionId) ?? Promise.resolve();
    const pending = previous
      .catch(() => undefined)
      .then(() => this.persist(event))
      .catch((error: unknown) => {
        this.onError(`Could not persist race session ${sessionId}.`, error);
      });
    this.pendingBySession.set(sessionId, pending);
    return pending;
  }

  public flush(sessionId: string): Promise<void> {
    return this.pendingBySession.get(sessionId) ?? Promise.resolve();
  }

  private async persist(event: RaceSessionLifecycleEvent): Promise<void> {
    if (!this.admin) return; // Guest multiplayer remains available without cloud configuration.

    switch (event.type) {
      case 'session_created': {
        const { session, players } = event;
        await this.assertNoError(this.admin.from('race_sessions').upsert({
          id: session.sessionId,
          room_code: session.roomCode,
          room_name: session.roomName,
          host_user_id: session.hostUserId,
          track_id: session.trackId,
          mode_id: session.modeId,
          laps: session.laps,
          max_players: session.maxPlayers,
          status: session.phase,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        }, { onConflict: 'id' }));
        if (players.length > 0) {
          await this.assertNoError(this.admin.from('race_session_players').upsert(
            players.map((player) => this.toParticipantRow(session.sessionId, player)),
            { onConflict: 'race_session_id,player_id' }
          ));
        }
        break;
      }
      case 'player_joined':
        await this.assertNoError(this.admin.from('race_session_players').upsert(
          this.toParticipantRow(event.sessionId, event.player),
          { onConflict: 'race_session_id,player_id' }
        ));
        break;
      case 'player_updated':
        await this.assertNoError(this.admin.from('race_session_players').update({
          car_id: event.player.carId,
          customization: event.player.customization,
          grid_slot: event.player.gridSlot,
          connection_status: event.player.connectionStatus,
          updated_at: new Date().toISOString(),
        }).eq('race_session_id', event.sessionId).eq('player_id', event.player.playerId));
        break;
      case 'player_status': {
        const at = new Date(event.atMs).toISOString();
        const patch: Record<string, unknown> = {
          connection_status: event.status,
          last_seen_at: at,
          updated_at: at,
        };
        if (event.status === 'disconnected') patch.disconnected_at = at;
        if (event.status === 'connected') patch.reconnected_at = at;
        if (event.status === 'left') patch.left_at = at;
        await this.assertNoError(this.admin.from('race_session_players').update(patch)
          .eq('race_session_id', event.sessionId).eq('player_id', event.playerId));
        break;
      }
      case 'session_settings':
        await this.assertNoError(this.admin.from('race_sessions').update({
          track_id: event.trackId,
          mode_id: event.modeId,
          laps: event.laps,
          max_players: event.maxPlayers,
          updated_at: new Date().toISOString(),
        }).eq('id', event.sessionId));
        break;
      case 'session_host_changed':
        await this.assertNoError(this.admin.from('race_sessions').update({
          host_user_id: event.hostUserId,
          updated_at: new Date().toISOString(),
        }).eq('id', event.sessionId));
        break;
      case 'session_phase':
        await this.assertNoError(this.admin.from('race_sessions').update({
          status: event.phase,
          started_at: event.startedAtMs === null ? null : new Date(event.startedAtMs).toISOString(),
          updated_at: new Date().toISOString(),
        }).eq('id', event.sessionId));
        break;
      case 'session_finished':
        await this.finalize(event.sessionId, event.standings);
        break;
      case 'session_abandoned': {
        const at = new Date(event.atMs).toISOString();
        await this.assertNoError(this.admin.from('race_sessions').update({
          status: 'abandoned',
          ended_at: at,
          updated_at: at,
        }).eq('id', event.sessionId));
        break;
      }
    }
  }

  private toParticipantRow(
    sessionId: string,
    player: Extract<RaceSessionLifecycleEvent, { type: 'player_joined' }>['player']
  ) {
    return {
      race_session_id: sessionId,
      player_id: player.playerId,
      user_id: player.userId,
      display_name: player.displayName,
      car_id: player.carId,
      customization: player.customization,
      grid_slot: player.gridSlot,
      connection_status: player.connectionStatus,
    };
  }

  private async finalize(sessionId: string, standings: MultiplayerStandingEntry[]): Promise<void> {
    await this.assertNoError(this.admin!.rpc('finalize_race_session', {
      p_session_id: sessionId,
      p_standings: standings.map(({ playerId, rank, finishTimeMs, bestLapMs, dnf }) => ({
        playerId,
        rank,
        finishTimeMs,
        bestLapMs: bestLapMs ?? null,
        dnf,
      })),
    }));
  }

  private async assertNoError(result: PromiseLike<{ error: { message: string } | null }>) {
    const { error } = await result;
    if (error) throw error;
  }
}
