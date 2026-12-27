import { randomBytes, randomUUID } from 'node:crypto';
import {
  getServerTrackData,
  getSharedStartingGridSlot,
  MULTIPLAYER_DRAG_DISTANCE_METERS,
  TRACK_CATALOG,
  VEHICLE_CATALOG,
  type LobbyPlayerInfo,
  type MultiplayerRoomPhase,
  type MultiplayerRoomSettings,
  type MultiplayerStandingEntry,
  type PlayerTransformPacket,
  type RemotePlayerSnapshot,
  type RoomAckResponse,
  type RoomPublicState,
  type SimpleAck,
  type VehicleCustomization,
} from '@oist-racers/shared';
import { crossesCheckpointForward, validateRaceMovement } from './raceValidation.js';
import { computeAuthoritativeRaceRewards } from '../db/supabaseAdmin.js';

interface InternalPlayer extends LobbyPlayerInfo {
  authUserId: string | null;
  socketId: string | null;
  reconnectToken: string;
  disconnectedAtMs: number | null;
  lastTransform: PlayerTransformPacket;
  lastServerUpdateMs: number;
  dirtySnapshot: boolean;
  clearedCheckpoints: boolean[];
  splineT: number;
  dragDistanceMeters: number;
  bestLapMs: number | null;
  lapStartedAtMs: number | null;
}

export interface VerifiedRoomIdentity {
  userId: string;
  displayName: string;
}

interface InternalRoom {
  sessionId: string;
  roomCode: string;
  roomName: string;
  hostId: string;
  phase: MultiplayerRoomPhase;
  countdownTick: number;
  settings: MultiplayerRoomSettings;
  players: Map<string, InternalPlayer>;
  raceStartedAtMs: number | null;
  countdownTimer?: NodeJS.Timeout;
  cleanupTimer?: NodeJS.Timeout;
}

export interface RoomBroadcastCallbacks {
  onRoomUpdated: (roomCode: string, state: RoomPublicState) => void;
  onCountdownTick: (roomCode: string, tick: number, phase: MultiplayerRoomPhase) => void;
  onSnapshots: (roomCode: string, snapshots: RemotePlayerSnapshot[]) => void;
  onRaceFinished: (roomCode: string, standings: MultiplayerStandingEntry[]) => void;
  onSessionLifecycle?: (event: RaceSessionLifecycleEvent) => void;
}

export interface PersistedSessionPlayer {
  playerId: string;
  userId: string | null;
  displayName: string;
  carId: string;
  customization: VehicleCustomization;
  gridSlot: number;
  connectionStatus: 'connected' | 'disconnected';
}

export type RaceSessionLifecycleEvent =
  | {
      type: 'session_created';
      session: {
        sessionId: string;
        roomCode: string;
        roomName: string;
        hostUserId: string | null;
        trackId: string;
        modeId: MultiplayerRoomSettings['modeId'];
        laps: number;
        maxPlayers: number;
        phase: MultiplayerRoomPhase;
      };
      players: PersistedSessionPlayer[];
    }
  | { type: 'player_joined'; sessionId: string; player: PersistedSessionPlayer }
  | { type: 'player_updated'; sessionId: string; player: PersistedSessionPlayer }
  | {
      type: 'player_status';
      sessionId: string;
      playerId: string;
      status: 'connected' | 'disconnected' | 'left';
      atMs: number;
    }
  | {
      type: 'session_settings';
      sessionId: string;
      trackId: string;
      modeId: MultiplayerRoomSettings['modeId'];
      laps: number;
      maxPlayers: number;
    }
  | { type: 'session_host_changed'; sessionId: string; hostUserId: string | null }
  | {
      type: 'session_phase';
      sessionId: string;
      phase: MultiplayerRoomPhase;
      startedAtMs: number | null;
    }
  | { type: 'session_finished'; sessionId: string; standings: MultiplayerStandingEntry[] }
  | { type: 'session_abandoned'; sessionId: string; atMs: number };

const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const RECONNECT_GRACE_MS = 35_000;

function generateUniqueCode(existing: Set<string>): string {
  for (let attempt = 0; attempt < 25; attempt++) {
    const bytes = randomBytes(6);
    let code = '';
    for (let i = 0; i < 6; i++) {
      code += ROOM_CODE_ALPHABET[bytes[i] % ROOM_CODE_ALPHABET.length];
    }
    if (!existing.has(code)) return code;
  }
  return randomBytes(3).toString('hex').toUpperCase();
}

function findNearestSample(
  x: number,
  z: number,
  samples: { x: number; z: number; t: number }[]
): { t: number; dist: number } {
  let bestIdx = 0;
  let bestSq = Infinity;
  for (let i = 0; i < samples.length; i++) {
    const dx = x - samples[i].x;
    const dz = z - samples[i].z;
    const sq = dx * dx + dz * dz;
    if (sq < bestSq) {
      bestSq = sq;
      bestIdx = i;
    }
  }
  return { t: samples[bestIdx].t, dist: Math.sqrt(bestSq) };
}

export class RoomManager {
  private rooms = new Map<string, InternalRoom>();
  private socketToPlayer = new Map<string, { roomCode: string; playerId: string }>();
  private callbacks: RoomBroadcastCallbacks;

  constructor(callbacks: RoomBroadcastCallbacks) {
    this.callbacks = callbacks;
  }

  public getRoomCount(): number {
    return this.rooms.size;
  }

  public getPublicRoom(roomCode: string): RoomPublicState | null {
    const room = this.rooms.get(roomCode.toUpperCase());
    return room ? this.toPublicState(room) : null;
  }

  public createPrivateRoom(
    socketId: string,
    payload: {
      roomName: string;
      playerName: string;
      carId: string;
      customization: VehicleCustomization;
      maxPlayers?: number;
    },
    identity?: VerifiedRoomIdentity
  ): RoomAckResponse {
    if (!VEHICLE_CATALOG.some((car) => car.id === payload.carId)) {
      return { ok: false, error: 'Unavailable vehicle.' };
    }
    this.leaveBySocket(socketId);

    const code = generateUniqueCode(new Set(this.rooms.keys()));
    const maxPlayers = Math.max(2, Math.min(8, payload.maxPlayers ?? 6));
    const playerId = randomUUID();
    const reconnectToken = randomBytes(16).toString('hex');

    const settings: MultiplayerRoomSettings = {
      trackId: TRACK_CATALOG[0].id,
      modeId: 'solo',
      laps: 2,
      maxPlayers,
      classCap: 'Open',
    };

    const grid = getSharedStartingGridSlot(0, settings.modeId, settings.trackId);
    const hostPlayer: InternalPlayer = {
      playerId,
      authUserId: identity?.userId ?? null,
      socketId,
      reconnectToken,
      disconnectedAtMs: null,
      name: identity?.displayName ?? (payload.playerName.trim().slice(0, 24) || 'Host_Racer'),
      carId: payload.carId,
      customization: payload.customization,
      isHost: true,
      ready: true,
      connected: true,
      gridSlot: 0,
      lap: 1,
      nextCheckpoint: 1,
      position: 1,
      finished: false,
      finishTimeMs: null,
      bestLapMs: null,
      lapStartedAtMs: null,
      lastTransform: {
        x: grid.x,
        y: grid.y,
        z: grid.z,
        yaw: grid.yaw,
        speedMs: 0,
        steerAngle: 0,
        isBraking: false,
        isBoosting: false,
        seq: 0,
      },
      lastServerUpdateMs: Date.now(),
      dirtySnapshot: false,
      clearedCheckpoints: Array.from({ length: getServerTrackData(settings.trackId).checkpoints.length }, (_, idx) => idx === 0),
      splineT: 0,
      dragDistanceMeters: 0,
    };

    const room: InternalRoom = {
      sessionId: randomUUID(),
      roomCode: code,
      roomName: payload.roomName.trim().slice(0, 36) || `OIST Room ${code}`,
      hostId: playerId,
      phase: 'lobby',
      countdownTick: 3,
      settings,
      players: new Map([[playerId, hostPlayer]]),
      raceStartedAtMs: null,
    };

    this.rooms.set(code, room);
    this.socketToPlayer.set(socketId, { roomCode: code, playerId });
    this.emitSessionCreated(room);

    const pub = this.toPublicState(room);
    return { ok: true, playerId, reconnectToken, room: pub };
  }

  public joinPrivateRoom(
    socketId: string,
    payload: {
      roomCode: string;
      playerName: string;
      carId: string;
      customization: VehicleCustomization;
    },
    identity?: VerifiedRoomIdentity
  ): RoomAckResponse {
    if (!VEHICLE_CATALOG.some((car) => car.id === payload.carId)) {
      return { ok: false, error: 'Unavailable vehicle.' };
    }
    const code = payload.roomCode.trim().toUpperCase();
    const room = this.rooms.get(code);
    if (!room) {
      return { ok: false, error: `Room ${code} was not found.` };
    }
    if (room.phase !== 'lobby') {
      return { ok: false, error: 'Race already in progress. Wait for the lobby to reopen.' };
    }
    if (room.players.size >= room.settings.maxPlayers) {
      return { ok: false, error: `Room ${code} is full (${room.settings.maxPlayers} players max).` };
    }

    this.leaveBySocket(socketId);

    const playerId = randomUUID();
    const reconnectToken = randomBytes(16).toString('hex');
    const gridSlot = room.players.size;
    const grid = getSharedStartingGridSlot(gridSlot, room.settings.modeId, room.settings.trackId);

    const player: InternalPlayer = {
      playerId,
      authUserId: identity?.userId ?? null,
      socketId,
      reconnectToken,
      disconnectedAtMs: null,
      name: identity?.displayName ?? (payload.playerName.trim().slice(0, 24) || `Racer_${gridSlot + 1}`),
      carId: payload.carId,
      customization: payload.customization,
      isHost: false,
      ready: false,
      connected: true,
      gridSlot,
      lap: 1,
      nextCheckpoint: 1,
      position: gridSlot + 1,
      finished: false,
      finishTimeMs: null,
      bestLapMs: null,
      lapStartedAtMs: null,
      lastTransform: {
        x: grid.x,
        y: grid.y,
        z: grid.z,
        yaw: grid.yaw,
        speedMs: 0,
        steerAngle: 0,
        isBraking: false,
        isBoosting: false,
        seq: 0,
      },
      lastServerUpdateMs: Date.now(),
      dirtySnapshot: false,
      clearedCheckpoints: Array.from({ length: getServerTrackData(room.settings.trackId).checkpoints.length }, (_, idx) => idx === 0),
      splineT: 0,
      dragDistanceMeters: 0,
    };

    room.players.set(playerId, player);
    this.socketToPlayer.set(socketId, { roomCode: code, playerId });
    this.callbacks.onSessionLifecycle?.({
      type: 'player_joined',
      sessionId: room.sessionId,
      player: this.toPersistedPlayer(player),
    });

    const pub = this.toPublicState(room);
    this.callbacks.onRoomUpdated(code, pub);
    return { ok: true, playerId, reconnectToken, room: pub };
  }

  public reconnectPlayer(
    socketId: string,
    payload: { roomCode: string; playerId: string; reconnectToken: string },
    identity?: VerifiedRoomIdentity
  ): RoomAckResponse {
    const code = payload.roomCode.trim().toUpperCase();
    const room = this.rooms.get(code);
    if (!room) {
      return { ok: false, error: 'Room has expired.' };
    }
    const player = room.players.get(payload.playerId);
    if (
      !player ||
      player.reconnectToken !== payload.reconnectToken ||
      player.authUserId !== (identity?.userId ?? null)
    ) {
      return { ok: false, error: 'Invalid session credentials.' };
    }

    if (player.socketId && player.socketId !== socketId) {
      this.socketToPlayer.delete(player.socketId);
    }

    player.socketId = socketId;
    player.connected = true;
    player.disconnectedAtMs = null;
    player.dirtySnapshot = true;
    this.callbacks.onSessionLifecycle?.({
      type: 'player_status',
      sessionId: room.sessionId,
      playerId: player.playerId,
      status: 'connected',
      atMs: Date.now(),
    });
    this.socketToPlayer.set(socketId, { roomCode: code, playerId: player.playerId });

    const pub = this.toPublicState(room);
    this.callbacks.onRoomUpdated(code, pub);
    return {
      ok: true,
      playerId: player.playerId,
      reconnectToken: player.reconnectToken,
      room: pub,
    };
  }

  public toggleReady(socketId: string, ready?: boolean): SimpleAck {
    const ref = this.socketToPlayer.get(socketId);
    if (!ref) return { ok: false, error: 'Not in a room.' };
    const room = this.rooms.get(ref.roomCode);
    const player = room?.players.get(ref.playerId);
    if (!room || !player) return { ok: false, error: 'Room not found.' };
    if (room.phase !== 'lobby') return { ok: false, error: 'Race already started.' };

    player.ready = ready ?? !player.ready;
    this.callbacks.onRoomUpdated(room.roomCode, this.toPublicState(room));
    return { ok: true };
  }

  public updatePlayerVehicle(
    socketId: string,
    carId: string,
    customization: VehicleCustomization
  ): SimpleAck {
    if (!VEHICLE_CATALOG.some((car) => car.id === carId)) {
      return { ok: false, error: 'Unavailable vehicle.' };
    }
    const ref = this.socketToPlayer.get(socketId);
    if (!ref) return { ok: false, error: 'Not in a room.' };
    const room = this.rooms.get(ref.roomCode);
    const player = room?.players.get(ref.playerId);
    if (!room || !player) return { ok: false, error: 'Room not found.' };
    if (room.phase !== 'lobby') return { ok: false, error: 'Cannot change car mid-race.' };

    player.carId = carId;
    player.customization = customization;
    this.callbacks.onSessionLifecycle?.({
      type: 'player_updated',
      sessionId: room.sessionId,
      player: this.toPersistedPlayer(player),
    });
    this.callbacks.onRoomUpdated(room.roomCode, this.toPublicState(room));
    return { ok: true };
  }

  public updateRoomSettings(
    socketId: string,
    patch: Partial<MultiplayerRoomSettings>
  ): SimpleAck {
    const ref = this.socketToPlayer.get(socketId);
    if (!ref) return { ok: false, error: 'Not in a room.' };
    const room = this.rooms.get(ref.roomCode);
    if (!room) return { ok: false, error: 'Room not found.' };
    if (room.hostId !== ref.playerId) {
      return { ok: false, error: 'Only the room host can modify race settings.' };
    }
    if (room.phase !== 'lobby') {
      return { ok: false, error: 'Cannot change settings after race start.' };
    }

    const nextMax =
      patch.maxPlayers !== undefined
        ? Math.max(Math.max(2, room.players.size), Math.min(8, patch.maxPlayers))
        : room.settings.maxPlayers;

    room.settings = {
      ...room.settings,
      ...patch,
      maxPlayers: nextMax,
      laps: Math.max(1, Math.min(10, patch.laps ?? room.settings.laps)),
    };

    // Re-seat grid slots cleanly for updated track/mode
    let slot = 0;
    for (const p of room.players.values()) {
      p.gridSlot = slot;
      const g = getSharedStartingGridSlot(slot, room.settings.modeId, room.settings.trackId);
      p.lastTransform = {
        ...p.lastTransform,
        x: g.x,
        y: g.y,
        z: g.z,
        yaw: g.yaw,
        speedMs: 0,
      };
      slot++;
    }

    this.callbacks.onSessionLifecycle?.({
      type: 'session_settings',
      sessionId: room.sessionId,
      trackId: room.settings.trackId,
      modeId: room.settings.modeId,
      laps: room.settings.laps,
      maxPlayers: room.settings.maxPlayers,
    });
    for (const player of room.players.values()) {
      this.callbacks.onSessionLifecycle?.({
        type: 'player_updated',
        sessionId: room.sessionId,
        player: this.toPersistedPlayer(player),
      });
    }

    this.callbacks.onRoomUpdated(room.roomCode, this.toPublicState(room));
    return { ok: true };
  }

  public startRace(socketId: string): SimpleAck {
    const ref = this.socketToPlayer.get(socketId);
    if (!ref) return { ok: false, error: 'Not in a room.' };
    const room = this.rooms.get(ref.roomCode);
    if (!room) return { ok: false, error: 'Room not found.' };
    if (room.hostId !== ref.playerId) {
      return { ok: false, error: 'Only the host can start the race.' };
    }
    if (room.phase !== 'lobby') {
      return { ok: false, error: 'Race is already active.' };
    }

    const connectedPlayers = Array.from(room.players.values()).filter((p) => p.connected);
    if (connectedPlayers.length < 2) {
      return { ok: false, error: 'At least 2 players are required to start a multiplayer race.' };
    }
    const unready = connectedPlayers.filter((p) => !p.isHost && !p.ready);
    if (unready.length > 0) {
      return { ok: false, error: `Waiting for ${unready.map((u) => u.name).join(', ')} to ready up.` };
    }

    this.resetRacersForGrid(room);
    room.phase = 'countdown';
    room.countdownTick = 3;
    room.raceStartedAtMs = null;

    this.callbacks.onRoomUpdated(room.roomCode, this.toPublicState(room));
    this.callbacks.onCountdownTick(room.roomCode, 3, 'countdown');
    this.callbacks.onSessionLifecycle?.({
      type: 'session_phase', sessionId: room.sessionId, phase: 'countdown', startedAtMs: null,
    });

    if (room.countdownTimer) clearInterval(room.countdownTimer);
    let tick = 3;
    room.countdownTimer = setInterval(() => {
      tick -= 1;
      if (tick > 0) {
        room.countdownTick = tick;
        this.callbacks.onCountdownTick(room.roomCode, tick, 'countdown');
      } else {
        if (room.countdownTimer) clearInterval(room.countdownTimer);
        room.countdownTimer = undefined;
        room.phase = 'racing';
        room.countdownTick = 0;
        room.raceStartedAtMs = Date.now();
        for (const player of room.players.values()) {
          player.bestLapMs = null;
          player.lapStartedAtMs = room.raceStartedAtMs;
        }
        this.callbacks.onSessionLifecycle?.({
          type: 'session_phase',
          sessionId: room.sessionId,
          phase: 'racing',
          startedAtMs: room.raceStartedAtMs,
        });
        this.callbacks.onCountdownTick(room.roomCode, 0, 'racing');
        this.callbacks.onRoomUpdated(room.roomCode, this.toPublicState(room));
      }
    }, 1000);

    return { ok: true };
  }

  public returnToLobby(socketId: string): SimpleAck {
    const ref = this.socketToPlayer.get(socketId);
    if (!ref) return { ok: false, error: 'Not in a room.' };
    const room = this.rooms.get(ref.roomCode);
    if (!room) return { ok: false, error: 'Room not found.' };
    if (room.hostId !== ref.playerId) {
      return { ok: false, error: 'Only the host can return the room to lobby.' };
    }

    if (room.countdownTimer) {
      clearInterval(room.countdownTimer);
      room.countdownTimer = undefined;
    }

    if (room.phase !== 'finished') {
      this.callbacks.onSessionLifecycle?.({
        type: 'session_abandoned', sessionId: room.sessionId, atMs: Date.now(),
      });
    }
    room.sessionId = randomUUID();
    room.phase = 'lobby';
    room.countdownTick = 3;
    room.raceStartedAtMs = null;
    for (const p of room.players.values()) {
      p.ready = p.isHost;
      p.finished = false;
      p.finishTimeMs = null;
      p.bestLapMs = null;
      p.lapStartedAtMs = null;
    }
    this.resetRacersForGrid(room);
    this.emitSessionCreated(room);
    this.callbacks.onRoomUpdated(room.roomCode, this.toPublicState(room));
    return { ok: true };
  }

  /**
   * Authoritative server-side movement validation + sequential anti-skip checkpoint
   * evaluation. Never trusts client-reported lap completions or finish times.
   */
  public handlePlayerTransform(socketId: string, packet: PlayerTransformPacket): void {
    const ref = this.socketToPlayer.get(socketId);
    if (!ref) return;
    const room = this.rooms.get(ref.roomCode);
    const player = room?.players.get(ref.playerId);
    if (!room || !player || room.phase !== 'racing' || room.raceStartedAtMs === null) return;
    if (packet.seq <= player.lastTransform.seq) return;

    const now = Date.now();
    const dtSec = Math.max(0.01, (now - player.lastServerUpdateMs) / 1000);
    const spec = VEHICLE_CATALOG.find((c) => c.id === player.carId) ?? VEHICLE_CATALOG[0];
    const track = getServerTrackData(room.settings.trackId);
    const nearest = findNearestSample(packet.x, packet.z, track.samples);
    const speedLimitMs = (spec.topSpeedKmh / 3.6) * 1.4 + 12;
    const rejection = validateRaceMovement({
      previous: player.lastTransform,
      next: packet,
      elapsedSeconds: dtSec,
      topSpeedKmh: spec.topSpeedKmh,
      nearestRouteDistance: nearest.dist,
      checkRoute: room.settings.modeId !== 'drag',
    });
    if (rejection) return;

    const prevX = player.lastTransform.x;
    const prevZ = player.lastTransform.z;

    player.lastTransform = {
      ...packet,
      speedMs: Math.max(-speedLimitMs, Math.min(speedLimitMs, packet.speedMs)),
    };
    player.lastServerUpdateMs = now;
    player.dirtySnapshot = true;

    if (player.finished) return;

    const elapsedMs = now - room.raceStartedAtMs;
    player.splineT = nearest.t;

    let progressChanged = false;

    if (room.settings.modeId === 'drag') {
      player.dragDistanceMeters += Math.hypot(packet.x - prevX, packet.z - prevZ);
      if (player.dragDistanceMeters >= MULTIPLAYER_DRAG_DISTANCE_METERS && elapsedMs > 2500) {
        player.finished = true;
        player.finishTimeMs = elapsedMs;
        progressChanged = true;
      }
    } else {
      const targetCp = track.checkpoints[player.nextCheckpoint];
      if (targetCp && crossesCheckpointForward(
        { x: prevX, z: prevZ },
        packet,
        targetCp,
        track.samples,
      )) {
        if (player.nextCheckpoint === 0) {
          const allCleared = player.clearedCheckpoints.slice(1).every(Boolean);
          if (allCleared && elapsedMs > 5000) {
            const lapTimeMs = player.lapStartedAtMs === null
              ? null
              : elapsedMs - player.lapStartedAtMs;
            if (lapTimeMs !== null && lapTimeMs >= 2000 && lapTimeMs <= 600_000) {
              player.bestLapMs = player.bestLapMs === null
                ? lapTimeMs
                : Math.min(player.bestLapMs, lapTimeMs);
            }
            if (player.lap >= room.settings.laps) {
              player.finished = true;
              player.finishTimeMs = elapsedMs;
            } else {
              player.lap += 1;
              player.lapStartedAtMs = elapsedMs;
              player.clearedCheckpoints = Array.from({ length: track.checkpoints.length }, (_, idx) => idx === 0);
              player.nextCheckpoint = 1;
            }
            progressChanged = true;
          }
        } else {
          player.clearedCheckpoints[player.nextCheckpoint] = true;
          player.nextCheckpoint = (player.nextCheckpoint + 1) % track.checkpoints.length;
          progressChanged = true;
        }
      }
    }

    const posChanged = this.recomputeStandings(room);
    if (progressChanged || posChanged) {
      this.callbacks.onRoomUpdated(room.roomCode, this.toPublicState(room));
    }

    this.checkAllFinished(room);
  }

  public tickBroadcast(): void {
    const now = Date.now();
    for (const room of this.rooms.values()) {
      // Purge stale disconnected players past grace timeout
      for (const [pid, player] of room.players.entries()) {
        if (
          !player.connected &&
          player.disconnectedAtMs !== null &&
          now - player.disconnectedAtMs > RECONNECT_GRACE_MS
        ) {
          room.players.delete(pid);
          if (room.hostId === pid) {
            this.promoteNextHost(room);
          }
          if (room.players.size === 0) {
            this.destroyRoom(room.roomCode);
          } else {
            this.callbacks.onRoomUpdated(room.roomCode, this.toPublicState(room));
          }
        }
      }

      if (room.phase !== 'racing') continue;

      const dirtySnapshots: RemotePlayerSnapshot[] = [];
      for (const player of room.players.values()) {
        if (player.connected && player.dirtySnapshot) {
          dirtySnapshots.push({
            ...player.lastTransform,
            playerId: player.playerId,
            serverTimeMs: now,
          });
          player.dirtySnapshot = false;
        }
      }

      if (dirtySnapshots.length > 0) {
        this.callbacks.onSnapshots(room.roomCode, dirtySnapshots);
      }
    }
  }

  public handleDisconnect(socketId: string): void {
    const ref = this.socketToPlayer.get(socketId);
    if (!ref) return;
    this.socketToPlayer.delete(socketId);

    const room = this.rooms.get(ref.roomCode);
    const player = room?.players.get(ref.playerId);
    if (!room || !player) return;

    player.socketId = null;
    player.connected = false;
    player.disconnectedAtMs = Date.now();
    if (room.phase !== 'finished') {
      this.callbacks.onSessionLifecycle?.({
        type: 'player_status',
        sessionId: room.sessionId,
        playerId: player.playerId,
        status: 'disconnected',
        atMs: player.disconnectedAtMs,
      });
    }

    if (room.hostId === player.playerId) {
      this.promoteNextHost(room);
    }

    const anyConnected = Array.from(room.players.values()).some((p) => p.connected);
    if (!anyConnected) {
      if (room.cleanupTimer) clearTimeout(room.cleanupTimer);
      room.cleanupTimer = setTimeout(() => {
        const latest = this.rooms.get(room.roomCode);
        if (latest && !Array.from(latest.players.values()).some((p) => p.connected)) {
          this.destroyRoom(room.roomCode);
        }
      }, RECONNECT_GRACE_MS);
    }

    this.callbacks.onRoomUpdated(room.roomCode, this.toPublicState(room));
    this.checkAllFinished(room);
  }

  public leaveBySocket(socketId: string): void {
    const ref = this.socketToPlayer.get(socketId);
    if (!ref) return;
    this.socketToPlayer.delete(socketId);

    const room = this.rooms.get(ref.roomCode);
    if (!room) return;
    if (room.phase !== 'finished') {
      this.callbacks.onSessionLifecycle?.({
        type: 'player_status',
        sessionId: room.sessionId,
        playerId: ref.playerId,
        status: 'left',
        atMs: Date.now(),
      });
    }
    room.players.delete(ref.playerId);

    if (room.players.size === 0) {
      this.destroyRoom(room.roomCode);
      return;
    }

    if (room.hostId === ref.playerId) {
      this.promoteNextHost(room);
    }
    this.callbacks.onRoomUpdated(room.roomCode, this.toPublicState(room));
  }

  private promoteNextHost(room: InternalRoom): void {
    const nextHost =
      Array.from(room.players.values()).find((p) => p.connected) ??
      Array.from(room.players.values())[0];
    if (!nextHost) return;
    for (const p of room.players.values()) {
      p.isHost = p.playerId === nextHost.playerId;
    }
    room.hostId = nextHost.playerId;
    this.callbacks.onSessionLifecycle?.({
      type: 'session_host_changed',
      sessionId: room.sessionId,
      hostUserId: nextHost.authUserId,
    });
    if (room.phase === 'lobby') nextHost.ready = true;
  }

  private resetRacersForGrid(room: InternalRoom): void {
    const checkpointCount = getServerTrackData(room.settings.trackId).checkpoints.length;
    let slot = 0;
    for (const p of room.players.values()) {
      p.gridSlot = slot;
      p.lap = 1;
      p.nextCheckpoint = 1;
      p.position = slot + 1;
      p.finished = false;
      p.finishTimeMs = null;
      p.bestLapMs = null;
      p.lapStartedAtMs = null;
      p.clearedCheckpoints = Array.from({ length: checkpointCount }, (_, idx) => idx === 0);
      p.splineT = 0;
      p.dragDistanceMeters = 0;
      const g = getSharedStartingGridSlot(slot, room.settings.modeId, room.settings.trackId);
      p.lastTransform = {
        x: g.x,
        y: g.y,
        z: g.z,
        yaw: g.yaw,
        speedMs: 0,
        steerAngle: 0,
        isBraking: false,
        isBoosting: false,
        seq: 0,
      };
      p.lastServerUpdateMs = Date.now();
      p.dirtySnapshot = true;
      slot++;
    }
  }

  private recomputeStandings(room: InternalRoom): boolean {
    const sorted = Array.from(room.players.values()).sort((a, b) => {
      if (a.finished && b.finished) {
        return (a.finishTimeMs ?? 0) - (b.finishTimeMs ?? 0);
      }
      if (a.finished) return -1;
      if (b.finished) return 1;

      const scoreA =
        room.settings.modeId === 'drag'
          ? a.dragDistanceMeters
          : a.lap - 1 + (a.lap === 1 && a.nextCheckpoint <= 1 && a.splineT > 0.9 ? a.splineT - 1 : a.splineT);
      const scoreB =
        room.settings.modeId === 'drag'
          ? b.dragDistanceMeters
          : b.lap - 1 + (b.lap === 1 && b.nextCheckpoint <= 1 && b.splineT > 0.9 ? b.splineT - 1 : b.splineT);
      return scoreB - scoreA;
    });

    let changed = false;
    sorted.forEach((p, idx) => {
      if (p.position !== idx + 1) {
        p.position = idx + 1;
        changed = true;
      }
    });
    return changed;
  }

  private checkAllFinished(room: InternalRoom): void {
    if (room.phase !== 'racing') return;
    const connected = Array.from(room.players.values()).filter((p) => p.connected);
    if (connected.length === 0) return;

    const allDone = connected.every((p) => p.finished);
    if (!allDone) return;

    room.phase = 'finished';
    this.recomputeStandings(room);

    const standings: MultiplayerStandingEntry[] = Array.from(room.players.values())
      .sort((a, b) => a.position - b.position)
      .map((p, idx) => {
        const spec = VEHICLE_CATALOG.find((c) => c.id === p.carId) ?? VEHICLE_CATALOG[0];
        const rank = idx + 1;
        const rewards = p.finished
          ? computeAuthoritativeRaceRewards({
              modeId: room.settings.modeId,
              position: rank,
              totalRacers: room.players.size,
              driftScore: 0,
              isMultiplayer: true,
            })
          : { credits: 0, xp: 0 };
        return {
          rank,
          playerId: p.playerId,
          name: p.name,
          carId: p.carId,
          carName: spec.name,
          finishTimeMs: p.finishTimeMs,
          bestLapMs: p.bestLapMs,
          dnf: !p.finished,
          creditsEarned: rewards.credits,
          xpEarned: rewards.xp,
        };
      });

    this.callbacks.onRoomUpdated(room.roomCode, this.toPublicState(room));
    this.callbacks.onSessionLifecycle?.({
      type: 'session_finished', sessionId: room.sessionId, standings,
    });
    this.callbacks.onRaceFinished(room.roomCode, standings);
  }

  private destroyRoom(roomCode: string): void {
    const room = this.rooms.get(roomCode);
    if (!room) return;
    if (room.countdownTimer) clearInterval(room.countdownTimer);
    if (room.cleanupTimer) clearTimeout(room.cleanupTimer);
    if (room.phase !== 'finished') {
      this.callbacks.onSessionLifecycle?.({
        type: 'session_abandoned', sessionId: room.sessionId, atMs: Date.now(),
      });
    }
    this.rooms.delete(roomCode);
  }

  private toPublicState(room: InternalRoom): RoomPublicState {
    return {
      sessionId: room.sessionId,
      roomCode: room.roomCode,
      roomName: room.roomName,
      hostId: room.hostId,
      phase: room.phase,
      countdownTick: room.countdownTick,
      settings: { ...room.settings },
      raceStartedAtMs: room.raceStartedAtMs,
      players: Array.from(room.players.values()).map((p) => ({
        playerId: p.playerId,
        name: p.name,
        carId: p.carId,
        customization: p.customization,
        isHost: p.isHost,
        ready: p.ready,
        connected: p.connected,
        gridSlot: p.gridSlot,
        lap: p.lap,
        nextCheckpoint: p.nextCheckpoint,
        position: p.position,
        finished: p.finished,
        finishTimeMs: p.finishTimeMs,
      })),
    };
  }

  private toPersistedPlayer(player: InternalPlayer): PersistedSessionPlayer {
    return {
      playerId: player.playerId,
      userId: player.authUserId,
      displayName: player.name,
      carId: player.carId,
      customization: player.customization,
      gridSlot: player.gridSlot,
      connectionStatus: player.connected ? 'connected' : 'disconnected',
    };
  }

  private emitSessionCreated(room: InternalRoom): void {
    this.callbacks.onSessionLifecycle?.({
      type: 'session_created',
      session: {
        sessionId: room.sessionId,
        roomCode: room.roomCode,
        roomName: room.roomName,
        hostUserId: room.players.get(room.hostId)?.authUserId ?? null,
        trackId: room.settings.trackId,
        modeId: room.settings.modeId,
        laps: room.settings.laps,
        maxPlayers: room.settings.maxPlayers,
        phase: room.phase,
      },
      players: Array.from(room.players.values()).map((player) => this.toPersistedPlayer(player)),
    });
  }
}
