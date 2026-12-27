/**
 * Pure physics & telemetry calculations for the Rapier 4-wheel raycast vehicle.
 * Kept framework-agnostic so every driving law can be unit-tested cleanly.
 */

export interface WheelPhysicsConfig {
  restLength: number; // Max raycast suspension travel (m)
  stiffness: number; // Spring constant (N/m scaled to chassis mass)
  damping: number; // Damper coefficient
  wheelRadius: number;
  maxSteerRad: number;
  massKg: number;
}

export const DEFAULT_WHEEL_CONFIG: WheelPhysicsConfig = {
  restLength: 0.55,
  stiffness: 29000,
  damping: 6000,
  wheelRadius: 0.37,
  maxSteerRad: 0.48,
  massKg: 1400,
};

/** Matches <Physics gravity={[0, -GRAVITY_ABS, 0]} /> in TrackCanvas. */
export const VEHICLE_GRAVITY_ABS = 9.81;

/**
 * Computes vertical suspension spring + damper force for a single wheel.
 * Damper and total force are clamped so a one-frame ray miss/re-hit cannot
 * launch the chassis (the previous unclamped damper was the main pop source).
 */
export function computeSuspensionForce(
  hitDistance: number,
  compressionVelocity: number,
  config: WheelPhysicsConfig = DEFAULT_WHEEL_CONFIG
): {
  forceY: number;
  compression: number;
  wheelOffsetY: number;
} {
  const minTravel = config.wheelRadius * 0.22;
  const clampedDist = Math.max(minTravel, Math.min(config.restLength, hitDistance));
  const compression = Math.max(0, config.restLength - clampedDist);

  const massScale = config.massKg / 1400;
  const restLoad = (config.massKg * VEHICLE_GRAVITY_ABS) / 4;
  // The damper uses measured chassis velocity at the contact patch, not a
  // compression delta that spikes when a suspension ray reacquires the road.
  const maxDamper = restLoad * 1.15;
  const maxForce = restLoad * 2.6;
  const suspensionVelocity = Math.max(-4, Math.min(4, compressionVelocity));

  const springForce = compression * config.stiffness * massScale;
  const rawDamper = suspensionVelocity * config.damping * massScale;
  const damperForce = Math.max(-maxDamper, Math.min(maxDamper, rawDamper));
  // Tires can only push; rebound damping may reduce that push but never pull.
  const forceY = Math.max(0, Math.min(maxForce, springForce + damperForce));

  const restHit = config.restLength - 0.15;
  const wheelOffsetY = Math.max(-0.14, Math.min(0.14, restHit - clampedDist));

  return { forceY, compression, wheelOffsetY };
}

/** Converts vertical spring support into a road-normal force on an incline. */
export function computeNormalSuspensionForce(forceY: number, surfaceNormalY: number): number {
  const verticalNormal = Math.max(0.6, Math.min(1, surfaceNormalY));
  return Math.max(0, forceY) / verticalNormal;
}

/**
 * Computes longitudinal drive/brake/reverse force and lateral tire friction
 * in the wheel's local road plane.
 */
export function computeWheelTireForces(params: {
  forwardSpeedMs: number;
  lateralSpeedMs: number;
  throttle: boolean;
  brake: boolean;
  handbrake: boolean;
  nitroActive: boolean;
  isRearWheel: boolean;
  topSpeedKmh: number;
  accelRating: number;
  handlingRating: number;
  driftRating?: number;
  massKg: number;
  normalLoadN?: number;
  driftAssist?: boolean;
  brakePowerScale?: number;
  turboBoostScale?: number;
  throttleAmount?: number;
  brakeAmount?: number;
  accelerationSensitivity?: number;
  brakeSensitivity?: number;
  steeringAssist?: number;
  driftAssistance?: number;
  steerAngle?: number;
}): {
  driveForce: number;
  lateralForce: number;
  isDrifting: boolean;
} {
  const {
    forwardSpeedMs,
    lateralSpeedMs,
    throttle,
    brake,
    handbrake,
    nitroActive,
    isRearWheel,
    topSpeedKmh,
    accelRating,
    handlingRating,
    driftRating = handlingRating,
    massKg,
    normalLoadN = (massKg * VEHICLE_GRAVITY_ABS) / 4,
    driftAssist = true,
    brakePowerScale = 1,
    turboBoostScale = 1,
    throttleAmount = throttle ? 1 : 0,
    brakeAmount = brake ? 1 : 0,
    accelerationSensitivity = 60,
    brakeSensitivity = 65,
    steeringAssist = 45,
    driftAssistance = 65,
    steerAngle = 0,
  } = params;

  const baseMaxMs = topSpeedKmh / 3.6;
  const maxForwardMs = nitroActive ? baseMaxMs * (1.18 + 0.06 * turboBoostScale) : baseMaxMs;
  const maxReverseMs = 20;

  // Per-wheel drive thrust scaled by vehicle mass, accel stat, and turbo upgrade
  // Request enough engine force for brisk supercar acceleration. Tire grip,
  // below, remains the physical limit on what reaches the road.
  const baseDrivePerWheel = massKg * (2.7 + (accelRating / 100) * 2);
  const nitroBonus = nitroActive ? massKg * 1.5 * turboBoostScale : 0;
  const aeroAndRollingDrag = -forwardSpeedMs * (massKg * 0.015 / 4) -
    Math.sign(forwardSpeedMs) * forwardSpeedMs * forwardSpeedMs * 0.105;

  let driveForce = 0;

  if (throttle && (!brake || throttleAmount > brakeAmount)) {
    const speedRatio = Math.max(0, forwardSpeedMs / maxForwardMs);
    const torqueCurve = Math.max(0, 1 - speedRatio * 0.72);
    const throttleCurve = Math.pow(THREE_CLAMP01(throttleAmount), 1.18);
    const pedalScale = 0.78 + THREE_CLAMP01(accelerationSensitivity / 100) * 0.36;
    driveForce = (baseDrivePerWheel + nitroBonus) * torqueCurve * throttleCurve * pedalScale + aeroAndRollingDrag;
  } else if (brake) {
    const brakeCurve = Math.pow(THREE_CLAMP01(brakeAmount), 1.12);
    const brakeScale = (0.75 + THREE_CLAMP01(brakeSensitivity / 100) * 0.38) * brakeCurve;
    if (forwardSpeedMs > 1.8) {
      // Forward braking scaled by Carbon Brakes upgrade tier
      driveForce = -massKg * 9.5 * brakePowerScale * brakeScale + aeroAndRollingDrag;
    } else if (forwardSpeedMs > -maxReverseMs) {
      // Smooth reverse gear
      driveForce = -massKg * 4.4 * brakeScale + aeroAndRollingDrag;
    } else driveForce = aeroAndRollingDrag;
  } else {
    // A quarter share of rolling drag and a modest per-wheel aerodynamic drag.
    driveForce = aeroAndRollingDrag;
  }

  // Handbrake locks rear wheels longitudinally to initiate drift
  if (handbrake && isRearWheel) {
    driveForce = -forwardSpeedMs * (massKg * 1.3) + aeroAndRollingDrag;
  }

  // Lateral tire friction (grip vs controlled drift slip).
  // Slightly softer than before so yaw from grip isn't a roll/flip impulse.
  const frictionCoefficient = 1.02 + (handlingRating / 100) * 0.18;
  const driftEligible = handbrake && Math.abs(forwardSpeedMs) > 7 && Math.abs(steerAngle) > 0.06;
  const assistMix = THREE_CLAMP01(driftAssistance / 100);
  const handbrakeRearGrip = driftEligible && isRearWheel
    ? THREE_CLAMP01((driftAssist ? 0.46 : 0.36) + assistMix * 0.24 + (60 - driftRating) * 0.0015)
    : isRearWheel ? 0.96 : 1;
  const maxCombinedForce = Math.max(0, normalLoadN) * frictionCoefficient * handbrakeRearGrip;
  const gripBase = massKg * (2.15 + (handlingRating / 100) * 1.45);
  const driftGripScale = THREE_CLAMP01(0.88 - driftRating * 0.0015);
  const maxLateralForce = maxCombinedForce * (handbrake && isRearWheel ? driftGripScale : 1);

  const assistCorrection = 0.7 + assistMix * 0.38 + THREE_CLAMP01(steeringAssist / 100) * 0.28;
  const desiredLateralStop = -lateralSpeedMs * gripBase * assistCorrection;
  let lateralForce = Math.max(-maxLateralForce, Math.min(maxLateralForce, desiredLateralStop));

  driveForce = Math.max(-maxCombinedForce, Math.min(maxCombinedForce, driveForce));
  const combined = Math.hypot(driveForce, lateralForce);
  if (combined > maxCombinedForce && combined > 0) {
    const scale = maxCombinedForce / combined;
    driveForce *= scale;
    lateralForce *= scale;
  }

  const isDrifting =
    Math.abs(lateralSpeedMs) > 2.6 && Math.abs(forwardSpeedMs) > 6 && (driftEligible || Math.abs(lateralSpeedMs) > 4.5);

  return { driveForce, lateralForce, isDrifting };
}

function THREE_CLAMP01(value: number): number {
  return Math.max(0, Math.min(1, Number.isFinite(value) ? value : 0));
}

/**
 * Computes realistic 6-speed gearbox + RPM telemetry from wheel/vehicle speed.
 */
export function computeGearAndRpm(
  forwardSpeedMs: number,
  throttle: boolean,
  nitroActive: boolean
): { gear: string; rpm: number; rpmNormalized: number } {
  const speedKmh = Math.abs(forwardSpeedMs) * 3.6;

  if (forwardSpeedMs < -0.8) {
    const revRpm = Math.min(7200, 1400 + speedKmh * 90);
    return { gear: 'R', rpm: Math.round(revRpm), rpmNormalized: revRpm / 8500 };
  }

  if (speedKmh < 1.5 && !throttle) {
    return { gear: 'N', rpm: 950, rpmNormalized: 950 / 8500 };
  }

  const gearThresholds = [0, 52, 102, 155, 212, 272, 390];
  let gearIdx = 1;
  for (let i = 1; i < gearThresholds.length; i++) {
    if (speedKmh >= gearThresholds[i]) {
      gearIdx = Math.min(6, i + 1);
    }
  }

  const low = gearThresholds[gearIdx - 1];
  const high = gearThresholds[gearIdx];
  const span = Math.max(1, high - low);
  const progress = Math.max(0, Math.min(1, (speedKmh - low) / span));

  let rpm = 2200 + progress * 5600;
  if (throttle) rpm += 450;
  if (nitroActive) rpm += 550;
  rpm = Math.max(950, Math.min(8400, rpm));

  return {
    gear: String(gearIdx),
    rpm: Math.round(rpm),
    rpmNormalized: rpm / 8500,
  };
}
