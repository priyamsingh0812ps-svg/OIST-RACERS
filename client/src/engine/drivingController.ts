import * as THREE from 'three';
import {
  BARRIER_OFFSET,
  CHECKPOINT_COUNT,
  findNearestTrackPoint,
  HARBOR_CIRCUIT,
} from '../maps/harborCircuitData';

export type TrackCameraMode = 'chase' | 'hood' | 'orbit';

export interface DrivingInputState {
  throttle: boolean;
  brake: boolean;
  left: boolean;
  right: boolean;
  handbrake: boolean;
  nitro: boolean;
  /** Analog values allow keyboard, gamepad and touch to share one physics path. */
  throttleAmount?: number;
  brakeAmount?: number;
  steerAmount?: number;
}

export type VehicleInputAction = 'throttle' | 'brake' | 'steer' | 'handbrake' | 'nitro';

export function createNeutralDrivingInput(): DrivingInputState {
  return {
    throttle: false, brake: false, left: false, right: false, handbrake: false, nitro: false,
    throttleAmount: 0, brakeAmount: 0, steerAmount: 0,
  };
}

/** Combine independent input sources without releasing keys held on another device. */
export function mergeDrivingInputs(base: DrivingInputState, touch: DrivingInputState): DrivingInputState {
  const steer = THREE.MathUtils.clamp(
    (base.steerAmount ?? (Number(base.left) - Number(base.right))) +
    (touch.steerAmount ?? (Number(touch.left) - Number(touch.right))), -1, 1
  );
  const throttleAmount = Math.max(base.throttleAmount ?? Number(base.throttle), touch.throttleAmount ?? Number(touch.throttle));
  const brakeAmount = Math.max(base.brakeAmount ?? Number(base.brake), touch.brakeAmount ?? Number(touch.brake));
  return {
    throttle: throttleAmount > 0.02, brake: brakeAmount > 0.02,
    left: steer > 0.02, right: steer < -0.02,
    handbrake: base.handbrake || touch.handbrake, nitro: base.nitro || touch.nitro,
    throttleAmount, brakeAmount, steerAmount: steer,
  };
}

/** Touch controls feed the same normalized input state as keys and gamepads. */
export function dispatchTouchVehicleInput(action: VehicleInputAction, value: number | boolean): void {
  window.dispatchEvent(new CustomEvent('oist:vehicle-input', { detail: { action, value } }));
}

export interface VehicleRuntimeState {
  x: number;
  y: number;
  z: number;
  yaw: number;
  speedMs: number; // forward velocity in m/s
  steerAngle: number;
  nitro: number; // 0..100
  isDrifting: boolean;
  isBoosting: boolean;
  lap: number;
  nextCheckpoint: number;
  lapTimeMs: number;
  bestLapMs: number | null;
}

export interface TelemetrySnapshot {
  speedKmh: number;
  gear: string;
  rpm: number;
  rpmNormalized: number;
  nitro: number;
  isBoosting: boolean;
  isDrifting: boolean;
  lap: number;
  checkpoint: number;
  totalCheckpoints: number;
  lapTimeMs: number;
  bestLapMs: number | null;
  x: number;
  z: number;
}

export function createInitialVehicleState(): VehicleRuntimeState {
  const { position, yaw } = HARBOR_CIRCUIT.startTransform;
  return {
    x: position[0],
    y: position[1],
    z: position[2],
    yaw,
    speedMs: 0,
    steerAngle: 0,
    nitro: 100,
    isDrifting: false,
    isBoosting: false,
    lap: 1,
    nextCheckpoint: 1,
    lapTimeMs: 0,
    bestLapMs: null,
  };
}

export function stepVehicleSimulation(
  state: VehicleRuntimeState,
  input: DrivingInputState,
  dt: number,
  params: {
    topSpeedKmh: number;
    accelRating: number;
    handlingRating: number;
    steeringSensitivity: number;
  }
): void {
  const clampedDt = Math.min(dt, 0.05);
  state.lapTimeMs += clampedDt * 1000;

  const baseMaxSpeedMs = params.topSpeedKmh / 3.6;
  const boostActive = input.nitro && state.nitro > 4 && (input.throttle || state.speedMs > 5);
  state.isBoosting = boostActive;

  if (boostActive) {
    state.nitro = Math.max(0, state.nitro - clampedDt * 26);
  } else {
    state.nitro = Math.min(100, state.nitro + clampedDt * 8.5);
  }

  const maxSpeedMs = boostActive ? baseMaxSpeedMs * 1.24 : baseMaxSpeedMs;
  const accelPower = 18 + (params.accelRating / 100) * 16 + (boostActive ? 18 : 0);

  if (input.throttle) {
    state.speedMs += accelPower * clampedDt;
  } else if (input.brake) {
    if (state.speedMs > 1.5) {
      state.speedMs -= 38 * clampedDt;
    } else {
      state.speedMs -= 14 * clampedDt; // Reverse
    }
  } else {
    // Natural rolling drag
    state.speedMs *= Math.max(0, 1 - 1.15 * clampedDt);
  }

  if (input.handbrake && Math.abs(state.speedMs) > 4) {
    state.speedMs *= Math.max(0, 1 - 1.6 * clampedDt);
  }

  state.speedMs = THREE.MathUtils.clamp(state.speedMs, -22, maxSpeedMs);

  // Steering response scaled by speed and user sensitivity
  const steerInput = (input.left ? 1 : 0) - (input.right ? 1 : 0);
  const sensScale = 0.65 + (params.steeringSensitivity / 100) * 0.65;
  const targetSteer = steerInput * sensScale;
  state.steerAngle = THREE.MathUtils.lerp(state.steerAngle, targetSteer, Math.min(1, clampedDt * 10));

  const speedFactor = Math.min(1, Math.abs(state.speedMs) / 14);
  const reverseSign = state.speedMs >= -0.2 ? 1 : -1;
  const handlingFactor = 1.45 + (params.handlingRating / 100) * 0.85;
  const driftMultiplier = input.handbrake && Math.abs(state.speedMs) > 10 ? 1.38 : 1;

  state.isDrifting = Boolean(input.handbrake && Math.abs(state.speedMs) > 10 && Math.abs(steerInput) > 0);
  state.yaw += state.steerAngle * speedFactor * handlingFactor * driftMultiplier * reverseSign * clampedDt;

  // Integrate position
  state.x += Math.sin(state.yaw) * state.speedMs * clampedDt;
  state.z += Math.cos(state.yaw) * state.speedMs * clampedDt;

  // Road barrier collision clamping so the car stays inside the circuit
  const nearest = findNearestTrackPoint(state.x, state.z);
  const maxLateral = BARRIER_OFFSET - 1.45;
  if (Math.abs(nearest.signedLateral) > maxLateral) {
    const clampedLateral = Math.sign(nearest.signedLateral) * maxLateral;
    state.x = nearest.sample.position.x + nearest.sample.right.x * clampedLateral;
    state.z = nearest.sample.position.z + nearest.sample.right.z * clampedLateral;
    // Gentle barrier speed scrub
    state.speedMs *= 0.92;
  }

  // Checkpoint & Lap progression
  const targetCp = HARBOR_CIRCUIT.checkpoints[state.nextCheckpoint];
  if (targetCp) {
    const dist = Math.hypot(state.x - targetCp.position.x, state.z - targetCp.position.z);
    if (dist < 16) {
      if (state.nextCheckpoint === 0) {
        // Completed a full lap!
        if (state.lapTimeMs > 4000) {
          if (state.bestLapMs === null || state.lapTimeMs < state.bestLapMs) {
            state.bestLapMs = Math.round(state.lapTimeMs);
          }
          state.lap += 1;
          state.lapTimeMs = 0;
        }
        state.nextCheckpoint = 1;
      } else {
        state.nextCheckpoint = (state.nextCheckpoint + 1) % CHECKPOINT_COUNT;
      }
    }
  }
}

export function toTelemetrySnapshot(state: VehicleRuntimeState): TelemetrySnapshot {
  const speedKmh = Math.round(Math.abs(state.speedMs) * 3.6);
  let gear = 'N';
  if (state.speedMs < -0.5) gear = 'R';
  else if (speedKmh > 250) gear = '6';
  else if (speedKmh > 200) gear = '5';
  else if (speedKmh > 145) gear = '4';
  else if (speedKmh > 95) gear = '3';
  else if (speedKmh > 45) gear = '2';
  else if (speedKmh > 2) gear = '1';

  return {
    speedKmh,
    gear,
    rpm: speedKmh > 2 ? Math.min(8400, 1800 + speedKmh * 22) : 950,
    rpmNormalized: speedKmh > 2 ? Math.min(1, (1800 + speedKmh * 22) / 8500) : 950 / 8500,
    nitro: Math.round(state.nitro),
    isBoosting: state.isBoosting,
    isDrifting: state.isDrifting,
    lap: state.lap,
    checkpoint: state.nextCheckpoint === 0 ? CHECKPOINT_COUNT : state.nextCheckpoint,
    totalCheckpoints: CHECKPOINT_COUNT,
    lapTimeMs: Math.round(state.lapTimeMs),
    bestLapMs: state.bestLapMs,
    x: state.x,
    z: state.z,
  };
}
