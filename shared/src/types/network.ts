import type { GameModeId } from './game.js';
import type { VehicleCustomization } from './vehicle.js';

export type MultiplayerRoomPhase = 'lobby' | 'countdown' | 'racing' | 'finished';

export interface MultiplayerRoomSettings {
  trackId: string;
  modeId: Extract<GameModeId, 'solo' | 'drag'>;
  laps: number;
  maxPlayers: number; // 2 - 8
  classCap: 'Open' | 'A' | 'S' | 'S+';
}

export interface LobbyPlayerInfo {
  playerId: string;
  name: string;
  carId: string;
  customization: VehicleCustomization;
  isHost: boolean;
  ready: boolean;
  connected: boolean;
  gridSlot: number;
  lap: number;
  nextCheckpoint: number;
  position: number;
  finished: boolean;
  finishTimeMs: number | null;
}

export interface RoomPublicState {
  /** Server-generated ID for this race; changes when a finished room starts a new race. */
  sessionId: string;
  roomCode: string;
  roomName: string;
  hostId: string;
  phase: MultiplayerRoomPhase;
  countdownTick: number;
  settings: MultiplayerRoomSettings;
  players: LobbyPlayerInfo[];
  raceStartedAtMs: number | null;
}

export interface PlayerTransformPacket {
  x: number;
  y: number;
  z: number;
  yaw: number;
  speedMs: number;
  steerAngle: number;
  isBraking: boolean;
  isBoosting: boolean;
  seq: number;
}

export interface RemotePlayerSnapshot extends PlayerTransformPacket {
  playerId: string;
  serverTimeMs: number;
}

export interface MultiplayerStandingEntry {
  rank: number;
  playerId: string;
  name: string;
  carId: string;
  carName: string;
  finishTimeMs: number | null;
  bestLapMs?: number | null;
  dnf: boolean;
  creditsEarned: number;
  xpEarned: number;
}

export interface RoomJoinedAck {
  ok: true;
  playerId: string;
  reconnectToken: string;
  room: RoomPublicState;
}

export interface RoomErrorAck {
  ok: false;
  error: string;
}

export type RoomAckResponse = RoomJoinedAck | RoomErrorAck;

export interface SimpleAck {
  ok: boolean;
  error?: string;
}
