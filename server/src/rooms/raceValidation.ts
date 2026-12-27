import type { PlayerTransformPacket } from '@oist-racers/shared';

export interface RaceRouteSample {
  x: number;
  z: number;
  tx: number;
  tz: number;
  t: number;
}

export interface RaceCheckpoint {
  x: number;
  z: number;
}

export type MovementRejection = 'teleport' | 'speed' | 'acceleration' | 'off-route';

/**
 * Sanity limits for network snapshots. They intentionally include generous
 * allowances for packet jitter, boost and jumps; this validates race claims,
 * not the vehicle's Rapier simulation.
 */
export function validateRaceMovement(input: {
  previous: PlayerTransformPacket;
  next: PlayerTransformPacket;
  elapsedSeconds: number;
  topSpeedKmh: number;
  nearestRouteDistance: number;
  checkRoute: boolean;
}): MovementRejection | null {
  const { previous, next } = input;
  const dt = Math.max(0.01, Math.min(1, input.elapsedSeconds));
  const topSpeedMs = Math.max(1, input.topSpeedKmh / 3.6);
  const maximumReportedSpeed = topSpeedMs * 1.4 + 12;
  const maximumAcceleration = 65;

  const displacement = Math.hypot(next.x - previous.x, next.z - previous.z);
  const verticalDisplacement = Math.abs(next.y - previous.y);
  const maximumVerticalTravel = 35 * dt + 0.5 * 9.81 * dt * dt + 1;
  if (verticalDisplacement > maximumVerticalTravel) return 'teleport';
  // The additive allowance handles snapshot quantization and short pauses; it
  // does not grow into the many-meter-per-packet teleport loophole previously
  // present in RoomManager.
  const impliedSpeedLimit = Math.min(
    maximumReportedSpeed,
    (Math.abs(previous.speedMs) + Math.abs(next.speedMs)) / 2 + maximumAcceleration * dt + 12,
  );
  const maximumTravel = impliedSpeedLimit * dt + Math.min(2, 0.75 + dt * 2);
  if (displacement > maximumTravel) return 'teleport';

  if (Math.abs(next.speedMs) > maximumReportedSpeed) return 'speed';

  // Permit arcade acceleration and nitro while rejecting impossible velocity
  // changes. Braking may decelerate quickly, so use a similarly broad bound.
  if (Math.abs(next.speedMs - previous.speedMs) > maximumAcceleration * dt + 8) {
    return 'acceleration';
  }

  if (input.checkRoute && input.nearestRouteDistance > 48) return 'off-route';
  return null;
}

/** Checks that a movement segment crosses the expected checkpoint plane forward. */
export function crossesCheckpointForward(
  previous: Pick<PlayerTransformPacket, 'x' | 'z'>,
  next: Pick<PlayerTransformPacket, 'x' | 'z'>,
  checkpoint: RaceCheckpoint,
  routeSamples: RaceRouteSample[],
  gateHalfWidth = 42
): boolean {
  if (routeSamples.length < 2) return false;

  let nearestIndex = 0;
  let nearestDistanceSq = Infinity;
  for (let index = 0; index < routeSamples.length; index++) {
    const sample = routeSamples[index];
    const dx = sample.x - checkpoint.x;
    const dz = sample.z - checkpoint.z;
    const distanceSq = dx * dx + dz * dz;
    if (distanceSq < nearestDistanceSq) {
      nearestDistanceSq = distanceSq;
      nearestIndex = index;
    }
  }

  const sample = routeSamples[nearestIndex];
  const tangentLength = Math.hypot(sample.tx, sample.tz) || 1;
  const tx = sample.tx / tangentLength;
  const tz = sample.tz / tangentLength;
  const before = (previous.x - checkpoint.x) * tx + (previous.z - checkpoint.z) * tz;
  const after = (next.x - checkpoint.x) * tx + (next.z - checkpoint.z) * tz;
  if (!(before < 0 && after >= 0)) return false;

  const denominator = after - before;
  if (denominator <= 1e-6) return false;
  const fraction = -before / denominator;
  const crossX = previous.x + (next.x - previous.x) * fraction;
  const crossZ = previous.z + (next.z - previous.z) * fraction;
  const lateral = Math.abs((crossX - checkpoint.x) * -tz + (crossZ - checkpoint.z) * tx);
  return lateral <= gateHalfWidth;
}

export interface CompletedRaceClaim {
  status: string;
  participantUserId: string | null;
  requestingUserId: string;
  connectionStatus: string;
  finishPosition: number | null;
  finishTimeMs: number | null;
}

/** A result is reward eligible only when the persisted server session says it finished. */
export function isVerifiedRaceFinish(claim: CompletedRaceClaim): boolean {
  return claim.status === 'finished' &&
    claim.participantUserId === claim.requestingUserId &&
    claim.connectionStatus === 'finished' &&
    Number.isInteger(claim.finishPosition) && (claim.finishPosition ?? 0) > 0 &&
    Number.isInteger(claim.finishTimeMs) && (claim.finishTimeMs ?? 0) >= 2500 &&
    (claim.finishTimeMs ?? Infinity) <= 3_600_000;
}

export function parseRaceSessionClaim(value: unknown): { sessionId: string } | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const sessionId = (value as { sessionId?: unknown }).sessionId;
  return typeof sessionId === 'string' &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(sessionId)
    ? { sessionId }
    : null;
}
