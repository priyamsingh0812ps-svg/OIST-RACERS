import { describe, expect, it } from 'vitest';
import {
  computeSuspensionForce,
  computeNormalSuspensionForce,
  computeWheelTireForces,
  DEFAULT_WHEEL_CONFIG,
  VEHICLE_GRAVITY_ABS,
} from '../engine/rapierVehicleMath';

describe('vehicle force stability', () => {
  it('uses realistic gravity and spring rates close to static quarter-car load', () => {
    expect(VEHICLE_GRAVITY_ABS).toBe(9.81);
    const springCompression = (DEFAULT_WHEEL_CONFIG.massKg * VEHICLE_GRAVITY_ABS / 4) /
      DEFAULT_WHEEL_CONFIG.stiffness;
    const atStaticLoad = computeSuspensionForce(
      DEFAULT_WHEEL_CONFIG.restLength - springCompression,
      0
    );
    expect(atStaticLoad.forceY).toBeCloseTo(DEFAULT_WHEEL_CONFIG.massKg * VEHICLE_GRAVITY_ABS / 4, 4);
  });

  it('does not add a fake rebound when the contact ray reacquires the road', () => {
    const firstHit = computeSuspensionForce(0.39, 0);
    const reacquiredHit = computeSuspensionForce(0.39, 0);
    expect(reacquiredHit.forceY).toBe(firstHit.forceY);
    expect(reacquiredHit.forceY).toBeLessThan(DEFAULT_WHEEL_CONFIG.massKg * VEHICLE_GRAVITY_ABS * 0.5);
  });

  it('bounds compression and damper forces on a hard landing', () => {
    const landed = computeSuspensionForce(0, 4);
    const quarterWeight = DEFAULT_WHEEL_CONFIG.massKg * VEHICLE_GRAVITY_ABS / 4;
    expect(landed.forceY).toBeLessThanOrEqual(quarterWeight * 2.6);
    expect(landed.forceY).toBeGreaterThan(0);
  });

  it('supports sloped road surfaces along the collision normal', () => {
    const verticalSpringForce = 4200;
    const normalY = Math.cos(Math.PI / 6);
    const normalForce = computeNormalSuspensionForce(verticalSpringForce, normalY);
    expect(normalForce).toBeGreaterThan(verticalSpringForce);
    expect(normalForce * normalY).toBeCloseTo(verticalSpringForce, 6);
    expect(computeNormalSuspensionForce(verticalSpringForce, 0.2)).toBe(verticalSpringForce / 0.6);
  });

  it('keeps combined tire forces inside the load-dependent friction circle', () => {
    const normalLoadN = 4200;
    const result = computeWheelTireForces({
      forwardSpeedMs: 24,
      lateralSpeedMs: 9,
      throttle: true,
      brake: false,
      handbrake: false,
      nitroActive: true,
      isRearWheel: true,
      topSpeedKmh: 330,
      accelRating: 90,
      handlingRating: 88,
      massKg: 1410,
      normalLoadN,
    });
    const maxGrip = normalLoadN * (1.02 + 0.88 * 0.18) * 0.96;
    expect(Math.hypot(result.driveForce, result.lateralForce)).toBeLessThanOrEqual(maxGrip + 1e-8);
  });

  it('uses mild rolling and aerodynamic drag instead of a speed-proportional brake', () => {
    const drag = computeWheelTireForces({
      forwardSpeedMs: 20,
      lateralSpeedMs: 0,
      throttle: false,
      brake: false,
      handbrake: false,
      nitroActive: false,
      isRearWheel: false,
      topSpeedKmh: 330,
      accelRating: 88,
      handlingRating: 86,
      massKg: 1410,
    });
    const reverseDrag = computeWheelTireForces({
      forwardSpeedMs: -5,
      lateralSpeedMs: 0,
      throttle: false,
      brake: false,
      handbrake: false,
      nitroActive: false,
      isRearWheel: false,
      topSpeedKmh: 330,
      accelRating: 88,
      handlingRating: 86,
      massKg: 1410,
    });
    expect(drag.driveForce).toBeLessThan(0);
    expect(Math.abs(drag.driveForce)).toBeLessThan(500);
    expect(reverseDrag.driveForce).toBeGreaterThan(0);
  });

  it('scales partial throttle progressively and gives braking priority over throttle', () => {
    const common = {
      forwardSpeedMs: 8,
      lateralSpeedMs: 0,
      throttle: true,
      brake: false,
      handbrake: false,
      nitroActive: false,
      isRearWheel: false,
      topSpeedKmh: 330,
      accelRating: 88,
      handlingRating: 86,
      massKg: 1410,
      throttleAmount: 0.25,
    };
    const gentlePedal = computeWheelTireForces({ ...common, accelerationSensitivity: 20 });
    const responsivePedal = computeWheelTireForces({ ...common, accelerationSensitivity: 100 });
    const brakeWins = computeWheelTireForces({
      ...common,
      throttleAmount: 1,
      brake: true,
      brakeAmount: 1,
    });
    expect(gentlePedal.driveForce).toBeLessThan(responsivePedal.driveForce);
    expect(brakeWins.driveForce).toBeLessThan(0);
  });

  it('reduces rear tire grip for a controlled handbrake drift without removing front grip', () => {
    const common = {
      forwardSpeedMs: 22,
      lateralSpeedMs: 8,
      throttle: false,
      brake: false,
      handbrake: false,
      nitroActive: false,
      topSpeedKmh: 330,
      accelRating: 88,
      handlingRating: 86,
      massKg: 1410,
      normalLoadN: 3500,
    };
    const rearGrip = computeWheelTireForces({ ...common, isRearWheel: true });
    const rearDrift = computeWheelTireForces({ ...common, isRearWheel: true, handbrake: true, steerAngle: 0.15 });
    const frontDrift = computeWheelTireForces({ ...common, isRearWheel: false, handbrake: true, steerAngle: 0.15 });
    expect(Math.abs(rearDrift.lateralForce)).toBeLessThan(Math.abs(rearGrip.lateralForce));
    expect(Math.abs(frontDrift.lateralForce)).toBeGreaterThan(Math.abs(rearDrift.lateralForce));
    expect(rearDrift.isDrifting).toBe(true);
  });
});
