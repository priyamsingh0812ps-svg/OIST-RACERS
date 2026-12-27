import { io, type Socket } from 'socket.io-client';
import { supabase } from '../lib/supabaseClient';
import type {
  MultiplayerRoomSettings,
  MultiplayerStandingEntry,
  PlayerTransformPacket,
  RemotePlayerSnapshot,
  RoomAckResponse,
  RoomPublicState,
  SimpleAck,
  VehicleCustomization,
} from '@oist-racers/shared';

const SERVER_URL =
  (import.meta.env.VITE_MULTIPLAYER_URL as string | undefined) ||
  (import.meta.env.DEV ? 'http://localhost:4000' : window.location.origin);
const SESSION_KEY = 'oist_racers_mp_session_v1';

export interface InterpolatedRemoteBuffer {
  prev: RemotePlayerSnapshot;
  curr: RemotePlayerSnapshot;
  receivedAtMs: number;
}

export interface MultiplayerCallbacks {
  onConnectionChange?: (connected: boolean) => void;
  onRoomState?: (room: RoomPublicState) => void;
  onCountdown?: (tick: number, phase: RoomPublicState['phase']) => void;
  onRaceFinished?: (standings: MultiplayerStandingEntry[]) => void;
  onError?: (msg: string) => void;
}

class MultiplayerClient {
  private socket: Socket | null = null;
  private callbacks: MultiplayerCallbacks = {};
  public playerId: string | null = null;
  public room: RoomPublicState | null = null;
  public connected = false;
  public remoteBuffers = new Map<string, InterpolatedRemoteBuffer>();
  private lastEmitMs = 0;
  private seq = 0;
  private lastSent: { x: number; z: number; yaw: number; speedMs: number } | null = null;

  public setCallbacks(cb: MultiplayerCallbacks): void {
    this.callbacks = cb;
  }

  public connect(): Socket {
    if (this.socket) return this.socket;

    const socket = io(SERVER_URL, {
      transports: ['polling', 'websocket'],
      auth: (callback) => {
        if (!supabase) {
          callback({});
          return;
        }
        void supabase.auth.getSession().then(({ data, error }) => {
          callback(!error && data.session?.access_token
            ? { accessToken: data.session.access_token }
            : {});
        }).catch(() => callback({}));
      },
      reconnection: true,
      reconnectionAttempts: 8,
      reconnectionDelay: 900,
    });

    socket.on('connect', () => {
      this.connected = true;
      this.callbacks.onConnectionChange?.(true);
      this.tryAutoReconnect();
    });

    socket.on('disconnect', () => {
      this.connected = false;
      this.callbacks.onConnectionChange?.(false);
    });

    socket.on('connect_error', (error) => {
      this.connected = false;
      this.callbacks.onConnectionChange?.(false);
      this.callbacks.onError?.(error.message || 'Unable to connect to the multiplayer server.');
    });

    socket.on('room:state', (room: RoomPublicState) => {
      this.room = room;
      this.callbacks.onRoomState?.(room);
    });

    socket.on(
      'race:countdown',
      (payload: { tick: number; phase: RoomPublicState['phase'] }) => {
        if (this.room) {
          this.room = { ...this.room, phase: payload.phase, countdownTick: payload.tick };
        }
        this.callbacks.onCountdown?.(payload.tick, payload.phase);
      }
    );

    socket.on('race:snapshots', (snapshots: RemotePlayerSnapshot[]) => {
      const now = performance.now();
      for (const snap of snapshots) {
        if (snap.playerId === this.playerId) continue;
        const existing = this.remoteBuffers.get(snap.playerId);
        this.remoteBuffers.set(snap.playerId, {
          prev: existing ? existing.curr : snap,
          curr: snap,
          receivedAtMs: now,
        });
      }
    });

    socket.on('race:finished', (standings: MultiplayerStandingEntry[]) => {
      this.callbacks.onRaceFinished?.(standings);
    });

    this.socket = socket;

    // A guest socket that stays open through sign-in must reauthenticate before room actions.
    // Reconnect uses the auth callback above, so refreshed sessions are used automatically.
    supabase?.auth.onAuthStateChange((event) => {
      if ((event === 'SIGNED_IN' || event === 'SIGNED_OUT') && socket.connected) {
        socket.disconnect();
        socket.connect();
      }
    });

    return socket;
  }

  private saveSession(roomCode: string, playerId: string, reconnectToken: string): void {
    try {
      window.sessionStorage.setItem(
        SESSION_KEY,
        JSON.stringify({ roomCode, playerId, reconnectToken })
      );
    } catch {
      // Ignore storage failures
    }
  }

  public clearSession(): void {
    try {
      window.sessionStorage.removeItem(SESSION_KEY);
    } catch {
      // Ignore
    }
  }

  private tryAutoReconnect(): void {
    try {
      const raw = window.sessionStorage.getItem(SESSION_KEY);
      if (!raw || !this.socket) return;
      const saved = JSON.parse(raw) as {
        roomCode: string;
        playerId: string;
        reconnectToken: string;
      };
      this.socket.emit('room:reconnect', saved, (res: RoomAckResponse) => {
        if (res.ok) {
          this.playerId = res.playerId;
          this.room = res.room;
          this.callbacks.onRoomState?.(res.room);
        } else {
          this.clearSession();
        }
      });
    } catch {
      this.clearSession();
    }
  }

  public createPrivateRoom(payload: {
    roomName: string;
    playerName: string;
    carId: string;
    customization: VehicleCustomization;
    maxPlayers: number;
  }): Promise<RoomAckResponse> {
    const socket = this.connect();
    return new Promise((resolve) => {
      socket.emit('room:create', payload, (res: RoomAckResponse) => {
        if (res.ok) {
          this.playerId = res.playerId;
          this.room = res.room;
          this.remoteBuffers.clear();
          this.saveSession(res.room.roomCode, res.playerId, res.reconnectToken);
          this.callbacks.onRoomState?.(res.room);
        } else {
          this.callbacks.onError?.(res.error);
        }
        resolve(res);
      });
    });
  }

  public joinPrivateRoom(payload: {
    roomCode: string;
    playerName: string;
    carId: string;
    customization: VehicleCustomization;
  }): Promise<RoomAckResponse> {
    const socket = this.connect();
    return new Promise((resolve) => {
      socket.emit('room:join', payload, (res: RoomAckResponse) => {
        if (res.ok) {
          this.playerId = res.playerId;
          this.room = res.room;
          this.remoteBuffers.clear();
          this.saveSession(res.room.roomCode, res.playerId, res.reconnectToken);
          this.callbacks.onRoomState?.(res.room);
        } else {
          this.callbacks.onError?.(res.error);
        }
        resolve(res);
      });
    });
  }

  public toggleReady(ready?: boolean): Promise<SimpleAck> {
    const socket = this.connect();
    return new Promise((resolve) => {
      socket.emit('room:ready', { ready }, (res: SimpleAck) => {
        if (!res.ok && res.error) this.callbacks.onError?.(res.error);
        resolve(res);
      });
    });
  }

  public updateVehicle(carId: string, customization: VehicleCustomization): Promise<SimpleAck> {
    if (!this.socket || !this.room) return Promise.resolve({ ok: false });
    return new Promise((resolve) => {
      this.socket?.emit('room:vehicle', { carId, customization }, (res: SimpleAck) => {
        resolve(res);
      });
    });
  }

  public updateSettings(patch: Partial<MultiplayerRoomSettings>): Promise<SimpleAck> {
    const socket = this.connect();
    return new Promise((resolve) => {
      socket.emit('room:settings', patch, (res: SimpleAck) => {
        if (!res.ok && res.error) this.callbacks.onError?.(res.error);
        resolve(res);
      });
    });
  }

  public startRace(): Promise<SimpleAck> {
    const socket = this.connect();
    return new Promise((resolve) => {
      socket.emit('room:start', (res: SimpleAck) => {
        if (!res.ok && res.error) this.callbacks.onError?.(res.error);
        resolve(res);
      });
    });
  }

  public returnToLobby(): Promise<SimpleAck> {
    const socket = this.connect();
    return new Promise((resolve) => {
      socket.emit('room:return_lobby', (res: SimpleAck) => {
        if (!res.ok && res.error) this.callbacks.onError?.(res.error);
        resolve(res);
      });
    });
  }

  public leaveRoom(): void {
    this.socket?.emit('room:leave');
    this.playerId = null;
    this.room = null;
    this.remoteBuffers.clear();
    this.lastSent = null;
    this.clearSession();
  }

  /**
   * Throttled 20Hz transform emitter that skips redundant packets when stationary.
   */
  public emitTransform(packet: Omit<PlayerTransformPacket, 'seq'>): void {
    if (!this.socket || !this.connected || !this.room) return;
    const now = performance.now();
    if (now - this.lastEmitMs < 48) return;

    if (
      this.lastSent &&
      Math.abs(packet.x - this.lastSent.x) < 0.02 &&
      Math.abs(packet.z - this.lastSent.z) < 0.02 &&
      Math.abs(packet.yaw - this.lastSent.yaw) < 0.01 &&
      Math.abs(packet.speedMs) < 0.1 &&
      Math.abs(this.lastSent.speedMs) < 0.1
    ) {
      return;
    }

    this.lastEmitMs = now;
    this.seq += 1;
    this.lastSent = {
      x: packet.x,
      z: packet.z,
      yaw: packet.yaw,
      speedMs: packet.speedMs,
    };
    this.socket.emit('player:state', { ...packet, seq: this.seq });
  }
}

export const multiplayerClient = new MultiplayerClient();
