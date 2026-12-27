import { VEHICLE_CATALOG, type GameModeId } from '@oist-racers/shared';
import {
  BARRIER_OFFSET,
  HALF_ROAD_WIDTH,
  findNearestTrackPoint,
  TRACK_SAMPLES,
  type TrackDataset,
} from '../maps/harborCircuitData';
import { getStartingGridSlot } from './raceModes';
import { constrainOffRoadPosition } from './offRoadCollision';

export type AiDifficulty = 'Casual' | 'Pro' | 'Legend';

export interface AiDifficultyProfile {
  speedMultiplier: number;
  accelMultiplier: number;
  cornerConfidence: number; // Higher = brakes later and carries more apex speed
  avoidanceStrength: number;
}

export const AI_DIFFICULTY_PROFILES: Record<AiDifficulty, AiDifficultyProfile> = {
  Casual: {
    speedMultiplier: 0.74,
    accelMultiplier: 0.78,
    cornerConfidence: 0.76,
    avoidanceStrength: 0.85,
  },
  Pro: {
    speedMultiplier: 0.9,
    accelMultiplier: 0.94,
    cornerConfidence: 0.94,
    avoidanceStrength: 1.0,
  },
  Legend: {
    speedMultiplier: 1.03,
    accelMultiplier: 1.08,
    cornerConfidence: 1.12,
    avoidanceStrength: 1.15,
  },
};

export interface AiRacerState {
  id: string;
  name: string;
  carIdx: number;
  carName: string;
  x: number;
  z: number;
  yaw: number;
  speedMs: number;
  steerAngle: number;
  isBraking: boolean;
  preferredLaneOffset: number;
  avoidanceOffset: number;
  waypointIdx: number;
  splineT: number;
  lap: number;
  nextCheckpoint: number;
  finished: boolean;
  finishTimeMs: number | null;
  dragDistanceMeters: number;
}

export interface ObstacleCarSample {
  id: string;
  x: number;
  z: number;
  speedMs: number;
  waypointIdx?: number;
}

const RIVAL_ROSTER = [
  { name: 'Kaito_VR', carIdx: 0, lane: -4.2 },
  { name: 'NovaDrift', carIdx: 0, lane: 3.8 },
  { name: 'TorqueKing', carIdx: 0, lane: -1.8 },
  { name: 'SoraTouge', carIdx: 0, lane: 5.2 },
  { name: 'Vortex99', carIdx: 0, lane: 0.6 },
];

function normalizeAngle(rad: number): number {
  let a = rad;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

export function createAiGridRoster(
  count: number,
  modeId: GameModeId,
  dataset: TrackDataset
): AiRacerState[] {
  return Array.from({ length: count }).map((_, idx) => {
    const profile = RIVAL_ROSTER[idx % RIVAL_ROSTER.length];
    const slot = getStartingGridSlot(modeId === 'drag' ? 1 : idx, modeId, dataset);
    const nearest = findNearestTrackPoint(slot.position[0], slot.position[2], dataset);
    const carSpec = VEHICLE_CATALOG[profile.carIdx % VEHICLE_CATALOG.length];

    return {
      id: `ai-${idx}`,
      name: profile.name,
      carIdx: profile.carIdx % VEHICLE_CATALOG.length,
      carName: carSpec.name,
      x: slot.position[0],
      z: slot.position[2],
      yaw: slot.yaw,
      speedMs: 0,
      steerAngle: 0,
      isBraking: false,
      // The GLB's mapped roads are narrow, so seed Moscow rivals in two
      // staggered lanes instead of sending every car down the centerline.
      preferredLaneOffset: modeId === 'drag'
        ? 3.4
        : dataset.id === 'off-roading'
          ? 0
          : dataset.id === 'moscow-circuit'
            ? (idx % 2 === 0 ? -0.9 : 0.9)
            : profile.lane,
      avoidanceOffset: 0,
      waypointIdx: nearest.sampleIndex,
      splineT: nearest.sample.t,
      lap: 1,
      nextCheckpoint: 1,
      finished: false,
      finishTimeMs: null,
      dragDistanceMeters: 0,
    };
  });
}

/**
 * Keep the spline-driven rivals inside the same oriented vehicle
 * corridor used for the player. AI cars are kinematic visuals, so resolve the
 * wall response in their planar velocity before the next update as well as
 * after contact impulses have moved their positions.
 */
export function constrainAiRacerToTrack(ai: AiRacerState, dataset: TrackDataset): boolean {
  const procedural = dataset.id === 'harbor-circuit' || dataset.id === 'coastal-expressway';
  if (!procedural && dataset.id !== 'angel-valley' && dataset.id !== 'moscow-circuit') return false;
  const boundaryWidth = procedural ? HALF_ROAD_WIDTH : dataset.roadHalfWidth;
  if (boundaryWidth === undefined) return false;
  let corrected = false;
  for (let pass = 0; pass < 3; pass++) {
    const constraint = constrainOffRoadPosition(
      ai.x,
      ai.z,
      dataset,
      Math.cos(ai.yaw),
      -Math.sin(ai.yaw),
      0.9,
      1.62,
      0,
      ai.waypointIdx,
      dataset.id === 'moscow-circuit' ? 8 : 4,
      boundaryWidth,
      dataset.id === 'moscow-circuit' ? 0.35 : 0.65,
    );
    ai.waypointIdx = constraint.sampleIndex;
    ai.splineT = dataset.samples[constraint.sampleIndex].t;
    if (!constraint.clamped) break;

    corrected = true;
    ai.x = constraint.x;
    ai.z = constraint.z;
    const velocityX = Math.sin(ai.yaw) * ai.speedMs;
    const velocityZ = Math.cos(ai.yaw) * ai.speedMs;
    const outwardDirection = Math.sign(constraint.signedLateral);
    const outwardSpeed = (velocityX * constraint.rightX + velocityZ * constraint.rightZ) * outwardDirection;
    if (outwardSpeed <= 0) continue;

    const resolvedX = velocityX - constraint.rightX * outwardSpeed * outwardDirection;
    const resolvedZ = velocityZ - constraint.rightZ * outwardSpeed * outwardDirection;
    ai.speedMs = Math.hypot(resolvedX, resolvedZ);
    if (ai.speedMs > 0.05) ai.yaw = Math.atan2(resolvedX, resolvedZ);
  }
  return corrected;
}

/**
 * Steps a single autonomous AI racer using waypoint lookahead, corner curvature braking,
 * forward collision avoidance, and shared checkpoint/lap tracking.
 */
export function stepAiRacer(
  ai: AiRacerState,
  dt: number,
  opts: {
    dataset: TrackDataset;
    difficulty: AiDifficulty;
    modeId: GameModeId;
    totalLaps: number;
    raceTimeMs: number;
    obstacles: ObstacleCarSample[];
  }
): void {
  const clampedDt = Math.min(dt, 0.05);
  const { dataset, difficulty, modeId, totalLaps, raceTimeMs, obstacles } = opts;
  const profile = AI_DIFFICULTY_PROFILES[difficulty];
  const carSpec = VEHICLE_CATALOG[ai.carIdx];

  // 1. Locate current nearest waypoint along track
  const isMoscow = dataset.id === 'moscow-circuit';
  const isProcedural = dataset.id === 'harbor-circuit' || dataset.id === 'coastal-expressway';
  const waypointHint = dataset.id === 'off-roading' || dataset.id === 'angel-valley' || isMoscow || isProcedural ? ai.waypointIdx : undefined;
  // Moscow's return lanes run beside the outbound lanes. A global nearest
  // search can jump to the opposite leg at a junction.
  const nearest = findNearestTrackPoint(ai.x, ai.z, dataset, waypointHint, isMoscow ? 8 : 48);
  ai.waypointIdx = nearest.sampleIndex;
  ai.splineT = nearest.sample.t;

  // 2. Analyze upcoming corner curvature ahead (next 8..24 samples)
  let maxCurvature = 0;
  for (let offset = isMoscow ? 0 : 6; offset <= (isMoscow ? 5 : 24); offset++) {
    const sample = dataset.samples[(ai.waypointIdx + offset) % TRACK_SAMPLES];
    if (sample.curvature > maxCurvature) {
      maxCurvature = sample.curvature;
    }
  }

  const baseTopSpeedMs = (carSpec.topSpeedKmh / 3.6) * profile.speedMultiplier;
  // Tighter curves lower the AI's target corner speed so it brakes before apexes
  const cornerPenalty = dataset.id === 'off-roading'
    ? Math.min(0.78, maxCurvature * (9.2 / profile.cornerConfidence))
    : Math.min(0.62, maxCurvature * (6.2 / profile.cornerConfidence));
  let targetSpeedMs =
    modeId === 'drag'
      ? baseTopSpeedMs * 1.05
      : Math.max(24, baseTopSpeedMs * (1 - cornerPenalty));
  if (dataset.id === 'off-roading' && modeId !== 'drag') targetSpeedMs *= 0.4;
  if (isMoscow && modeId !== 'drag') {
    const spacing = dataset.totalLengthMeters / dataset.samples.length;
    const curvaturePerMeter = maxCurvature / Math.max(2 * spacing, 0.01);
    targetSpeedMs = Math.min(targetSpeedMs, Math.max(2, Math.min(
      Math.sqrt(6 / Math.max(curvaturePerMeter, 0.0001)),
      2.2 / Math.max(curvaturePerMeter, 0.0001),
    )));
  }

  // 3. Basic collision avoidance against player and other AI vehicles
  const fwdX = Math.sin(ai.yaw);
  const fwdZ = Math.cos(ai.yaw);
  const rightX = -fwdZ;
  const rightZ = fwdX;

  let desiredAvoid = 0;
  for (const other of obstacles) {
    if (other.id === ai.id) continue;
    const dx = other.x - ai.x;
    const dz = other.z - ai.z;
    const distSq = dx * dx + dz * dz;
    if (distSq > 22 * 22 || distSq < 0.01) continue;

    const fwdProj = dx * fwdX + dz * fwdZ;
    const latProj = dx * rightX + dz * rightZ;

    // Car ahead in our path
    if (fwdProj > 0.5 && fwdProj < 19 && Math.abs(latProj) < (isMoscow ? 1.45 : 3.6)) {
      const dodgeSide = latProj >= 0 ? -4.2 : 4.2;
      desiredAvoid = isMoscow ? Math.sign(dodgeSide) * 0.9 : dodgeSide * profile.avoidanceStrength;
      if (fwdProj < 9.5) {
        targetSpeedMs = Math.min(targetSpeedMs, isMoscow
          ? Math.max(0, (fwdProj - 4.5) * 1.6)
          : Math.max(16, other.speedMs * 0.86));
      }
    }

    // Soft side-by-side separation if very close
    const dist = Math.sqrt(distSq);
    if (dist < 3.1 && !isMoscow) {
      const push = (3.1 - dist) * 0.6;
      ai.x -= (dx / dist) * push;
      ai.z -= (dz / dist) * push;
    }
  }

  ai.avoidanceOffset += (desiredAvoid - ai.avoidanceOffset) * Math.min(1, clampedDt * 3.5);
  const maxLane = BARRIER_OFFSET - 2.3;
  const laneLimit = dataset.roadHalfWidth !== undefined
    ? Math.max(0.45, dataset.roadHalfWidth - 1.45)
    : dataset.id === 'off-roading' ? 3.2 : maxLane;
  const effectiveLane = Math.max(
    -laneLimit,
    Math.min(laneLimit, ai.preferredLaneOffset + ai.avoidanceOffset)
  );

  // 4. Acceleration & Braking
  const accelRate = (17 + (carSpec.baseStats.acceleration / 100) * 14) * profile.accelMultiplier;
  const brakeRate = 34 * profile.cornerConfidence;

  if (ai.speedMs < targetSpeedMs - (isMoscow ? 0.1 : 1.2)) {
    ai.speedMs = Math.min(targetSpeedMs, ai.speedMs + accelRate * clampedDt);
    ai.isBraking = false;
  } else if (ai.speedMs > targetSpeedMs + (isMoscow ? 0.1 : 2.2)) {
    ai.speedMs = Math.max(targetSpeedMs, ai.speedMs - brakeRate * clampedDt);
    ai.isBraking = true;
  } else {
    ai.isBraking = false;
  }

  // 5. Waypoint Lookahead Steering
  const lookaheadSteps = modeId === 'drag'
    ? 4
    : dataset.id === 'off-roading'
      ? Math.round(3 + (ai.speedMs / 80) * 4)
      : isMoscow ? 2 : Math.round(5 + (ai.speedMs / 80) * 6);
  const targetSample = dataset.samples[(ai.waypointIdx + lookaheadSteps) % TRACK_SAMPLES];
  const targetX = targetSample.position.x + targetSample.right.x * effectiveLane;
  const targetZ = targetSample.position.z + targetSample.right.z * effectiveLane;

  const desiredYaw = Math.atan2(targetX - ai.x, targetZ - ai.z);
  const yawErr = normalizeAngle(desiredYaw - ai.yaw);

  const desiredSteer = Math.max(-0.52, Math.min(0.52, yawErr * 1.45));
  ai.steerAngle += (desiredSteer - ai.steerAngle) * Math.min(1, clampedDt * 9);

  // Keep steering authority at low speed on Moscow's tight GLB turns; the
  // default speed-scaled authority otherwise leaves AI stuck at hairpins.
  const speedFactor = isMoscow
    ? Math.max(0.55, Math.min(1, Math.abs(ai.speedMs) / 10))
    : Math.min(1, Math.abs(ai.speedMs) / 10);
  const turnAuthority = (isMoscow ? 5.5 : 2.45) * profile.cornerConfidence;
  ai.yaw = normalizeAngle(ai.yaw + ai.steerAngle * speedFactor * turnAuthority * clampedDt);

  // 6. Integrate position & keep inside track barriers
  ai.x += Math.sin(ai.yaw) * ai.speedMs * clampedDt;
  ai.z += Math.cos(ai.yaw) * ai.speedMs * clampedDt;
  if (modeId === 'drag') {
    ai.dragDistanceMeters += Math.max(0, ai.speedMs) * clampedDt;
  }

  if (dataset.id === 'angel-valley' || isMoscow || isProcedural) {
    constrainAiRacerToTrack(ai, dataset);
  } else {
    const postNearest = findNearestTrackPoint(ai.x, ai.z, dataset, dataset.id === 'off-roading' || isMoscow ? ai.waypointIdx : undefined, isMoscow ? 8 : 48);
    const barrierLimit = dataset.roadHalfWidth !== undefined
      ? Math.max(0.45, dataset.roadHalfWidth - 1.45)
      : BARRIER_OFFSET - 1.45;
    if (Math.abs(postNearest.signedLateral) > barrierLimit) {
      const clampedLat = Math.sign(postNearest.signedLateral) * barrierLimit;
      ai.x = postNearest.sample.position.x + postNearest.sample.right.x * clampedLat;
      ai.z = postNearest.sample.position.z + postNearest.sample.right.z * clampedLat;
      ai.speedMs *= 0.9;
    }
  }

  // 7. Sequential Checkpoint & Finish Tracking (same race rules as player)
  if (!ai.finished && modeId !== 'drag') {
    const cp = dataset.checkpoints[ai.nextCheckpoint];
    if (cp && Math.hypot(ai.x - cp.position.x, ai.z - cp.position.z) < 17) {
      if (ai.nextCheckpoint === 0) {
        if (ai.lap >= totalLaps) {
          ai.finished = true;
          ai.finishTimeMs = Math.round(raceTimeMs);
        } else {
          ai.lap += 1;
          ai.nextCheckpoint = 1;
        }
      } else {
        ai.nextCheckpoint = (ai.nextCheckpoint + 1) % dataset.checkpoints.length;
      }
    }
  } else if (!ai.finished && modeId === 'drag' && ai.dragDistanceMeters >= 380) {
    ai.finished = true;
    ai.finishTimeMs = Math.round(raceTimeMs);
  }
}
