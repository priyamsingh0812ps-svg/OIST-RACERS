export type GameModeId = 'solo' | 'multiplayer' | 'time-trial' | 'drift' | 'drag';

export interface GameModeDefinition {
  id: GameModeId;
  title: string;
  subtitle: string;
  description: string;
  accentHex: string;
  playersLabel: string;
  objectiveLabel: string;
  requiresBackend: boolean;
  defaultTrackId: string;
}

export interface TrackDefinition {
  id: string;
  name: string;
  district: string;
  lengthKm: number;
  surface: string;
  difficulty: 'Rookie' | 'Pro' | 'Elite';
  timeOfDay: 'Midnight Neon' | 'Golden Sunset' | 'Coastal Dusk';
  supportedModes: GameModeId[];
  description: string;
}

export interface FestivalEvent {
  id: string;
  title: string;
  series: string;
  modeId: GameModeId;
  trackId: string;
  recommendedClass: string;
  rewardCredits: number;
  rewardXp: number;
  featuredCarId: string;
  timeRemaining: string;
  description: string;
}

export interface LeaderboardEntry {
  id: string;
  rank: number;
  driver: string;
  clubTag: string;
  carName: string;
  carClass: string;
  modeId: GameModeId;
  trackId: string;
  scoreLabel: string;
  numericValue: number;
  isPlayer?: boolean;
}
