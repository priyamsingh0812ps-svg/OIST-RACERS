import { beforeAll, describe, expect, it } from 'vitest';
import RAPIER from '@dimforge/rapier3d-compat';
import { computeSuspensionForce, DEFAULT_WHEEL_CONFIG, VEHICLE_GRAVITY_ABS } from '../engine/rapierVehicleMath';

beforeAll(async () => {
  await RAPIER.init();
});

describe('Rapier vehicle suspension integration', () => {
  it('settles onto a flat track without launching or accumulating rotation', () => {
    const world = new RAPIER.World({ x: 0, y: -VEHICLE_GRAVITY_ABS, z: 0 });
    world.integrationParameters.dt = 1 / 60;

    const floor = world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
    world.createCollider(RAPIER.ColliderDesc.cuboid(600, 0.5, 600).setTranslation(0, -0.46, 0), floor);

    const chassis = world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic()
        .setTranslation(0, 0.04, 0)
        .setLinearDamping(0.22)
        .setAngularDamping(1.2)
        .setCcdEnabled(true)
    );
    world.createCollider(
      RAPIER.ColliderDesc.cuboid(0.78, 0.2, 1.62)
        .setTranslation(0, 0.5, 0)
        .setMass(DEFAULT_WHEEL_CONFIG.massKg),
      chassis
    );
    world.updateSceneQueries();

    const hardpoints: [number, number, number][] = [
      [-0.86, 0.37, 1.38], [0.86, 0.37, 1.38],
      [-0.86, 0.37, -1.36], [0.86, 0.37, -1.36],
    ];
    const peakY: number[] = [];
    let maxVerticalSpeed = 0;
    let maxAngularSpeed = 0;

    for (let step = 0; step < 600; step++) {
      chassis.resetForces(true);
      chassis.resetTorques(true);
      const pos = chassis.translation();
      const vel = chassis.linvel();
      for (const [hx, hy, hz] of hardpoints) {
        const origin = { x: pos.x + hx, y: pos.y + hy + 0.22, z: pos.z + hz };
        const ray = new RAPIER.Ray(origin, { x: 0, y: -1, z: 0 });
        const hit = world.castRayAndGetNormal(
          ray,
          DEFAULT_WHEEL_CONFIG.restLength + 0.22,
          false,
          RAPIER.QueryFilterFlags.EXCLUDE_DYNAMIC,
          undefined,
          undefined,
          chassis
        );
        if (!hit) continue;

        const distance = hit.timeOfImpact - 0.22;
        if (distance < -0.05 || distance > DEFAULT_WHEEL_CONFIG.restLength || hit.normal.y < 0.6) continue;
        const compressionVelocity = -vel.y;
        const { forceY } = computeSuspensionForce(distance, compressionVelocity);
        const contact = {
          x: origin.x,
          y: origin.y - hit.timeOfImpact,
          z: origin.z,
        };
        const normalForce = forceY / Math.max(0.6, hit.normal.y);
        chassis.addForceAtPoint({
          x: hit.normal.x * normalForce,
          y: hit.normal.y * normalForce,
          z: hit.normal.z * normalForce,
        }, contact, true);
      }

      world.step();
      const after = chassis.translation();
      const afterVelocity = chassis.linvel();
      const angular = chassis.angvel();
      world.updateSceneQueries();
      if (step > 30) peakY.push(after.y);
      maxVerticalSpeed = Math.max(maxVerticalSpeed, Math.abs(afterVelocity.y));
      maxAngularSpeed = Math.max(maxAngularSpeed, Math.hypot(angular.x, angular.y, angular.z));
    }

    const final = chassis.translation();
    const finalVelocity = chassis.linvel();
    const finalAngularVelocity = chassis.angvel();
    expect(Math.max(...peakY)).toBeLessThan(0.6);
    expect(Math.min(...peakY)).toBeGreaterThan(-0.1);
    expect(Math.abs(final.y - 0.1)).toBeLessThan(0.05);
    expect(Math.abs(finalVelocity.y)).toBeLessThan(0.08);
    expect(maxVerticalSpeed).toBeLessThan(1.2);
    expect(maxAngularSpeed).toBeLessThan(0.6);
    expect(Math.hypot(finalAngularVelocity.x, finalAngularVelocity.y, finalAngularVelocity.z)).toBeLessThan(0.05);
    world.free();
  });
});
