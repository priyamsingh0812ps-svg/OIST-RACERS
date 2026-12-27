import { ANGEL_VALLEY_START_T, type GameModeId } from '@oist-racers/shared';
import { CHECKPOINT_COUNT, HARBOR_CIRCUIT, type TrackDataset } from '../maps/harborCircuitData';

export type RacePhase = 'countdown' | 'racing' | 'finished';

export interface RaceParticipantProgress {
  id: string;
  name: string;
  carName: string;
  isPlayer: boolean;
  progress: number; // continuous lap + spline fraction (0..N)
  finished: boolean;
  finishTimeMs: number | null;
}

export interface RaceFinishSummary {
  modeId: GameModeId;
  headline: string;
  subheadline: string;
  position: number;
  totalRacers: number;
  totalTimeMs: number;
  bestLapMs: number | null;
  isNewBestLap: boolean;
  driftScore: number;
  trapSpeedKmh: number;
  reactionTimeMs: number | null;
  medal: 'GOLD' | 'SILVER' | 'BRONZE' | 'COMPLETED';
  creditsEarned: number;
  xpEarned: number;
}

export interface RaceRuntimeState {
  modeId: GameModeId;
  phase: RacePhase;
  countdownSeconds: number; // 3 -> 0
  countdownTick: number; // 3, 2, 1, 0 (GO)
  raceTimeMs: number;
  currentLapMs: number;
  bestLapMs: number | null;
  lap: number;
  totalLaps: number;
  nextCheckpoint: number; // 1..7 then 0 (Start/Finish)
  clearedCheckpoints: boolean[]; // index 1..7 must be true before lap completes at 0
  missedCheckpointWarning: string | null;
  // Drift mode state
  driftTotalScore: number;
  driftActiveScore: number;
  driftMultiplier: number;
  driftCooldownSec: number;
  driftTimeRemainingMs: number;
  // Drag mode state
  dragDistanceMeters: number;
  dragTargetMeters: number;
  dragReactionTimeMs: number | null;
  dragTrapSpeedKmh: number;
  // Standings
  position: number;
  totalRacers: number;
  finishSummary: RaceFinishSummary | null;
}

export interface RaceModeRule {
  id: GameModeId;
  label: string;
  totalLaps: number;
  hasAiRivals: boolean;
  aiCount: number;
  usesTimerLimit: boolean;
  createInitialState: (opts: {
    selectedLaps: number;
    savedBestLapMs: number | null;
    dataset?: TrackDataset;
  }) => RaceRuntimeState;
  getHudObjectiveText: (state: RaceRuntimeState) => string;
}

const DRAG_TARGET_METERS = 380; // Main Harbor straight length before Turn 1
const DRIFT_DURATION_MS = 75_000;

function makeEmptyCleared(checkpointCount = CHECKPOINT_COUNT): boolean[] {
  return Array.from({ length: checkpointCount }, (_, idx) => idx === 0);
}

export const CIRCUIT_RACE_MODE: RaceModeRule = {
  id: 'solo',
  label: 'Circuit Racing',
  totalLaps: 3,
  hasAiRivals: true,
  aiCount: 5,
  usesTimerLimit: false,
  createInitialState: ({ selectedLaps, savedBestLapMs, dataset }) => ({
    modeId: 'solo',
    phase: 'countdown',
    countdownSeconds: 3.4,
    countdownTick: 3,
    raceTimeMs: 0,
    currentLapMs: 0,
    bestLapMs: savedBestLapMs,
    lap: 1,
    totalLaps: Math.max(1, selectedLaps),
    nextCheckpoint: 1,
    clearedCheckpoints: makeEmptyCleared(dataset?.checkpoints.length),
    missedCheckpointWarning: null,
    driftTotalScore: 0,
    driftActiveScore: 0,
    driftMultiplier: 1,
    driftCooldownSec: 0,
    driftTimeRemainingMs: 0,
    dragDistanceMeters: 0,
    dragTargetMeters: DRAG_TARGET_METERS,
    dragReactionTimeMs: null,
    dragTrapSpeedKmh: 0,
    position: 6,
    totalRacers: 6,
    finishSummary: null,
  }),
  getHudObjectiveText: (s) => `Lap ${s.lap} / ${s.totalLaps} • Pos P${s.position}/${s.totalRacers}`,
};

export const TIME_TRIAL_MODE: RaceModeRule = {
  id: 'time-trial',
  label: 'Time Trial',
  totalLaps: 2,
  hasAiRivals: false,
  aiCount: 0,
  usesTimerLimit: false,
  createInitialState: ({ savedBestLapMs, dataset }) => ({
    modeId: 'time-trial',
    phase: 'countdown',
    countdownSeconds: 3.4,
    countdownTick: 3,
    raceTimeMs: 0,
    currentLapMs: 0,
    bestLapMs: savedBestLapMs,
    lap: 1,
    totalLaps: 2,
    nextCheckpoint: 1,
    clearedCheckpoints: makeEmptyCleared(dataset?.checkpoints.length),
    missedCheckpointWarning: null,
    driftTotalScore: 0,
    driftActiveScore: 0,
    driftMultiplier: 1,
    driftCooldownSec: 0,
    driftTimeRemainingMs: 0,
    dragDistanceMeters: 0,
    dragTargetMeters: DRAG_TARGET_METERS,
    dragReactionTimeMs: null,
    dragTrapSpeedKmh: 0,
    position: 1,
    totalRacers: 1,
    finishSummary: null,
  }),
  getHudObjectiveText: (s) => `Hot Lap ${s.lap} / ${s.totalLaps} • Gold < 00:26.00`,
};

export const DRIFT_CHALLENGE_MODE: RaceModeRule = {
  id: 'drift',
  label: 'Drift Challenge',
  totalLaps: 1,
  hasAiRivals: false,
  aiCount: 0,
  usesTimerLimit: true,
  createInitialState: ({ savedBestLapMs, dataset }) => ({
    modeId: 'drift',
    phase: 'countdown',
    countdownSeconds: 3.4,
    countdownTick: 3,
    raceTimeMs: 0,
    currentLapMs: 0,
    bestLapMs: savedBestLapMs,
    lap: 1,
    totalLaps: 1,
    nextCheckpoint: 1,
    clearedCheckpoints: makeEmptyCleared(dataset?.checkpoints.length),
    missedCheckpointWarning: null,
    driftTotalScore: 0,
    driftActiveScore: 0,
    driftMultiplier: 1,
    driftCooldownSec: 0,
    driftTimeRemainingMs: DRIFT_DURATION_MS,
    dragDistanceMeters: 0,
    dragTargetMeters: DRAG_TARGET_METERS,
    dragReactionTimeMs: null,
    dragTrapSpeedKmh: 0,
    position: 1,
    totalRacers: 1,
    finishSummary: null,
  }),
  getHudObjectiveText: (s) =>
    `Score: ${Math.round(s.driftTotalScore).toLocaleString()} PTS • Target 45,000`,
};

export const DRAG_RACE_MODE: RaceModeRule = {
  id: 'drag',
  label: 'Drag Racing',
  totalLaps: 1,
  hasAiRivals: true,
  aiCount: 1,
  usesTimerLimit: false,
  createInitialState: ({ savedBestLapMs, dataset }) => ({
    modeId: 'drag',
    phase: 'countdown',
    countdownSeconds: 3.4,
    countdownTick: 3,
    raceTimeMs: 0,
    currentLapMs: 0,
    bestLapMs: savedBestLapMs,
    lap: 1,
    totalLaps: 1,
    nextCheckpoint: 1,
    clearedCheckpoints: makeEmptyCleared(dataset?.checkpoints.length),
    missedCheckpointWarning: null,
    driftTotalScore: 0,
    driftActiveScore: 0,
    driftMultiplier: 1,
    driftCooldownSec: 0,
    driftTimeRemainingMs: 0,
    dragDistanceMeters: 0,
    dragTargetMeters: DRAG_TARGET_METERS,
    dragReactionTimeMs: null,
    dragTrapSpeedKmh: 0,
    position: 2,
    totalRacers: 2,
    finishSummary: null,
  }),
  getHudObjectiveText: (s) =>
    `Quarter-Mile: ${Math.min(s.dragTargetMeters, Math.round(s.dragDistanceMeters))}m / ${s.dragTargetMeters}m`,
};

export function getRaceModeRule(modeId: GameModeId): RaceModeRule {
  switch (modeId) {
    case 'time-trial':
      return TIME_TRIAL_MODE;
    case 'drift':
      return DRIFT_CHALLENGE_MODE;
    case 'drag':
      return DRAG_RACE_MODE;
    case 'solo':
    case 'multiplayer':
    default:
      return CIRCUIT_RACE_MODE;
  }
}

/**
 * Computes starting grid slots behind the Start/Finish line so players & AI
 * sit cleanly in staggered 2x3 or side-by-side grid boxes.
 */
export function getStartingGridSlot(
  slotIndex: number,
  modeId: GameModeId,
  dataset: TrackDataset = HARBOR_CIRCUIT
): {
  position: [number, number, number];
  yaw: number;
} {
  if (modeId === 'drag') {
    const startT = 0.992;
    const base = dataset.samples[Math.floor(startT * dataset.samples.length)].position;
    const tan = dataset.samples[Math.floor(startT * dataset.samples.length)].tangent.clone().setY(0).normalize();
    const right = { x: -tan.z, z: tan.x };
    const laneOffset = slotIndex === 0 ? -3.4 : 3.4;
    return {
      position: [base.x + right.x * laneOffset, base.y + 0.04, base.z + right.z * laneOffset],
      yaw: Math.atan2(tan.x, tan.z),
    };
  }

  // Staggered 2-wide grid behind Start/Finish line (supports 6+ cars cleanly)
  const row = dataset.id === 'moscow-circuit' ? slotIndex : Math.floor(slotIndex / 2);
  const col = dataset.id === 'moscow-circuit' ? 0 : slotIndex % 2;
  // OFF ROADING is a geometry-derived 5 km spline; space its grid by distance
  // (5 m per row) so all six Angel Valley cars fit on the measured straight.
  const rowSpacingT = dataset.id === 'off-roading'
    ? 12 / dataset.totalLengthMeters
    : dataset.id === 'moscow-circuit'
      ? 7 / dataset.totalLengthMeters
      : dataset.id === 'angel-valley'
        ? 5 / dataset.totalLengthMeters
    : 0.0085;
  const startT = dataset.id === 'angel-valley' ? ANGEL_VALLEY_START_T : dataset.id === 'moscow-circuit' ? 0 : 0.992;
  const t = (startT - row * rowSpacingT + 1) % 1;
  let sample = dataset.samples[Math.floor(t * dataset.samples.length) % dataset.samples.length];
  if (dataset.id === 'angel-valley' || dataset.id === 'moscow-circuit') {
    // The authored GLB road sections have uneven lengths. Place the back rows
    // by accumulated route distance so the complete grid follows the asphalt.
    let remaining = row * (dataset.id === 'moscow-circuit' ? 7 : 5);
    let currentIndex = Math.floor(startT * dataset.samples.length) % dataset.samples.length;
    const count = dataset.samples.length;
    while (remaining > 0) {
      const previousIndex = (currentIndex - 1 + count) % count;
      const current = dataset.samples[currentIndex];
      const previous = dataset.samples[previousIndex];
      const segmentLength = current.position.distanceTo(previous.position);
      if (segmentLength >= remaining) {
        const blend = remaining / Math.max(segmentLength, 1e-6);
        sample = {
          ...current,
          position: current.position.clone().lerp(previous.position, blend),
          tangent: current.tangent.clone().lerp(previous.tangent, blend).normalize(),
        };
        break;
      }
      remaining -= segmentLength;
      currentIndex = previousIndex;
    }
  }
  const base = sample.position;
  const tan = sample.tangent.clone().setY(0).normalize();
  const right = { x: -tan.z, z: tan.x };
  const lateral = dataset.id === 'moscow-circuit' ? 0 : dataset.id === 'angel-valley' ? (col === 0 ? -1.05 : 1.05) : (col === 0 ? -3.6 : 3.6);

  return {
    position: [base.x + right.x * lateral, base.y + 0.04, base.z + right.z * lateral],
    yaw: Math.atan2(tan.x, tan.z),
  };
}

/**
 * Advances countdown, checkpoint anti-skip validation, lap timing, drift combo,
 * drag strip distance, and finish detection cleanly in one testable function.
 */
export function stepRaceModeState(
  state: RaceRuntimeState,
  dt: number,
  playerSample: {
    x: number;
    z: number;
    speedMs: number;
    isDrifting: boolean;
    hitWall: boolean;
    savedBestLapMs: number | null;
    dataset?: TrackDataset;
  }
): {
  countdownJustChanged: number | null;
  checkpointJustCleared: number | null;
  lapJustCompleted: boolean;
  justFinished: boolean;
} {
  let countdownJustChanged: number | null = null;
  let checkpointJustCleared: number | null = null;
  let lapJustCompleted = false;
  let justFinished = false;

  if (state.phase === 'finished') {
    return { countdownJustChanged, checkpointJustCleared, lapJustCompleted, justFinished };
  }

  if (state.phase === 'countdown') {
    const prevTick = state.countdownTick;
    state.countdownSeconds -= dt;
    const nextTick =
      state.countdownSeconds > 2.4
        ? 3
        : state.countdownSeconds > 1.4
          ? 2
          : state.countdownSeconds > 0.4
            ? 1
            : 0;

    if (nextTick !== prevTick) {
      state.countdownTick = nextTick;
      countdownJustChanged = nextTick;
    }

    if (state.countdownSeconds <= 0) {
      state.phase = 'racing';
      state.countdownTick = 0;
    }
    return { countdownJustChanged, checkpointJustCleared, lapJustCompleted, justFinished };
  }

  // Racing phase timers
  const dtMs = dt * 1000;
  state.raceTimeMs += dtMs;
  state.currentLapMs += dtMs;

  // Drag Mode: straight-line distance from start line & reaction time
  if (state.modeId === 'drag') {
    const speedKmh = Math.abs(playerSample.speedMs) * 3.6;
    if (state.dragReactionTimeMs === null && playerSample.speedMs > 1.5) {
      state.dragReactionTimeMs = Math.round(state.raceTimeMs);
    }
    state.dragDistanceMeters += Math.max(0, playerSample.speedMs) * dt;
    state.dragTrapSpeedKmh = Math.max(state.dragTrapSpeedKmh, Math.round(speedKmh));

    if (state.dragDistanceMeters >= state.dragTargetMeters) {
      state.phase = 'finished';
      justFinished = true;
      const won = state.position === 1;
      state.finishSummary = {
        modeId: 'drag',
        headline: won ? 'Quarter-Mile Victory!' : 'Photo Finish — 2nd Place',
        subheadline: `${state.dragTargetMeters}m Strip Completed`,
        position: state.position,
        totalRacers: state.totalRacers,
        totalTimeMs: Math.round(state.raceTimeMs),
        bestLapMs: null,
        isNewBestLap: false,
        driftScore: 0,
        trapSpeedKmh: state.dragTrapSpeedKmh,
        reactionTimeMs: state.dragReactionTimeMs,
        medal: won ? 'GOLD' : 'SILVER',
        creditsEarned: won ? 22000 : 11000,
        xpEarned: won ? 1600 : 850,
      };
    }
    return { countdownJustChanged, checkpointJustCleared, lapJustCompleted, justFinished };
  }

  // Drift Mode: live drift score + combo multiplier + timer limit
  if (state.modeId === 'drift') {
    state.driftTimeRemainingMs = Math.max(0, state.driftTimeRemainingMs - dtMs);

    if (playerSample.hitWall && state.driftActiveScore > 0) {
      // Wall tap drops active unbanked combo!
      state.driftActiveScore = 0;
      state.driftMultiplier = 1;
      state.driftCooldownSec = 0;
    } else if (playerSample.isDrifting && Math.abs(playerSample.speedMs) > 8) {
      const speedBonus = Math.abs(playerSample.speedMs) * 34;
      state.driftActiveScore += speedBonus * dt;
      state.driftMultiplier = Math.min(5, Number((state.driftMultiplier + dt * 0.45).toFixed(2)));
      state.driftCooldownSec = 1.6;
    } else if (state.driftCooldownSec > 0) {
      state.driftCooldownSec -= dt;
      if (state.driftCooldownSec <= 0 && state.driftActiveScore > 0) {
        state.driftTotalScore += Math.round(state.driftActiveScore * state.driftMultiplier);
        state.driftActiveScore = 0;
        state.driftMultiplier = 1;
      }
    }

    if (state.driftTimeRemainingMs <= 0) {
      if (state.driftActiveScore > 0) {
        state.driftTotalScore += Math.round(state.driftActiveScore * state.driftMultiplier);
        state.driftActiveScore = 0;
      }
      state.phase = 'finished';
      justFinished = true;
      const finalPts = Math.round(state.driftTotalScore);
      const medal =
        finalPts >= 45000 ? 'GOLD' : finalPts >= 22000 ? 'SILVER' : finalPts >= 8000 ? 'BRONZE' : 'COMPLETED';
      state.finishSummary = {
        modeId: 'drift',
        headline: medal === 'GOLD' ? 'Drift King!' : 'Drift Session Complete',
        subheadline: `${finalPts.toLocaleString()} Drift Points`,
        position: 1,
        totalRacers: 1,
        totalTimeMs: Math.round(state.raceTimeMs),
        bestLapMs: state.bestLapMs,
        isNewBestLap: false,
        driftScore: finalPts,
        trapScore: finalPts,
        trapSpeedKmh: 0,
        reactionTimeMs: null,
        medal,
        creditsEarned: medal === 'GOLD' ? 28000 : medal === 'SILVER' ? 16000 : 8500,
        xpEarned: medal === 'GOLD' ? 2200 : 1200,
      } as RaceFinishSummary;
      return { countdownJustChanged, checkpointJustCleared, lapJustCompleted, justFinished };
    }
  }

  // Sequential Anti-Skip Checkpoint Detection
  const dataset = playerSample.dataset ?? HARBOR_CIRCUIT;
  const checkpointCount = dataset.checkpoints.length;
  const targetCp = dataset.checkpoints[state.nextCheckpoint];
  if (targetCp) {
    const dist = Math.hypot(playerSample.x - targetCp.position.x, playerSample.z - targetCp.position.z);
    if (dist < 16.5) {
      state.missedCheckpointWarning = null;

      if (state.nextCheckpoint === 0) {
        // Verify ALL intermediate checkpoints 1..7 were cleared on this lap!
        const allCleared = state.clearedCheckpoints.slice(1).every(Boolean);
        if (allCleared && state.currentLapMs > 5000) {
          lapJustCompleted = true;
          const lapMs = Math.round(state.currentLapMs);
          const isNewBest =
            playerSample.savedBestLapMs === null || lapMs < playerSample.savedBestLapMs;
          if (state.bestLapMs === null || lapMs < state.bestLapMs) {
            state.bestLapMs = lapMs;
          }

          if (state.modeId !== 'drift' && state.lap >= state.totalLaps) {
            state.phase = 'finished';
            justFinished = true;
            const won = state.position === 1;
            const timeMedal =
              state.modeId === 'time-trial'
                ? (state.bestLapMs ?? lapMs) < 26000
                  ? 'GOLD'
                  : (state.bestLapMs ?? lapMs) < 32000
                    ? 'SILVER'
                    : 'BRONZE'
                : won
                  ? 'GOLD'
                  : state.position <= 2
                    ? 'SILVER'
                    : 'BRONZE';

            state.finishSummary = {
              modeId: state.modeId,
              headline:
                state.modeId === 'time-trial'
                  ? 'Time Trial Complete!'
                  : won
                    ? '1st Place Victory!'
                    : `Finished P${state.position}`,
              subheadline:
                state.modeId === 'time-trial'
                  ? `Best Lap ${((state.bestLapMs ?? lapMs) / 1000).toFixed(2)}s`
                    : `${state.totalLaps} Laps • ${dataset.id === 'coastal-expressway' ? 'Neon Coastline Expressway' : dataset.id === 'alpine-grand-tour' ? 'Priyam Grand Tour' : dataset.id === 'off-roading' ? 'OFF ROADING' : dataset.id === 'moscow-circuit' ? 'Moscow Winter Circuit' : dataset.id === 'angel-valley' ? 'Angel Valley Run' : 'OIST Harbor Bay Circuit'}`,
              position: state.position,
              totalRacers: state.totalRacers,
              totalTimeMs: Math.round(state.raceTimeMs),
              bestLapMs: state.bestLapMs,
              isNewBestLap: isNewBest,
              driftScore: 0,
              trapSpeedKmh: 0,
              reactionTimeMs: null,
              medal: timeMedal,
              creditsEarned: won || timeMedal === 'GOLD' ? 35000 : 18000,
              xpEarned: won || timeMedal === 'GOLD' ? 2500 : 1300,
            };
          } else {
            state.lap += 1;
            state.currentLapMs = 0;
            state.clearedCheckpoints = makeEmptyCleared(checkpointCount);
            state.nextCheckpoint = 1;
          }
        }
      } else {
        state.clearedCheckpoints[state.nextCheckpoint] = true;
        checkpointJustCleared = state.nextCheckpoint;
        state.nextCheckpoint = (state.nextCheckpoint + 1) % checkpointCount;
      }
    } else if (state.nextCheckpoint !== 0) {
      // Anti-skip warning if player drives across Start/Finish line while missing checkpoints
      const finishCp = dataset.checkpoints[0];
      const distFinish = Math.hypot(
        playerSample.x - finishCp.position.x,
        playerSample.z - finishCp.position.z
      );
      if (distFinish < 12 && state.currentLapMs > 6000) {
        state.missedCheckpointWarning = `Checkpoint ${state.nextCheckpoint} missed — cannot skip gates!`;
      }
    }
  }

  return { countdownJustChanged, checkpointJustCleared, lapJustCompleted, justFinished };
}
