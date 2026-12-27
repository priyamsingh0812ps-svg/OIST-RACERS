import { beforeAll, describe, expect, it } from 'vitest';
import RAPIER from '@dimforge/rapier3d-compat';
import { computeVehicleImpactImpulse, getFootprintContact } from '../engine/vehicleCollisions';

beforeAll(async () => {
  await RAPIER.init();
});

describe('real obstacle collision response', () => {
  it('keeps a vehicle on the road side of a solid barricade hitbox', () => {
    const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
    world.integrationParameters.dt = 1 / 60;
    const barrier = world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(2, 1, 0));
    world.createCollider(RAPIER.ColliderDesc.cuboid(0.3, 1, 6).setFriction(0.8), barrier);
    const car = world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic().setTranslation(-4, 0.55, 0).setLinvel(30, 0, 0).setCcdEnabled(true)
    );
    world.createCollider(RAPIER.ColliderDesc.cuboid(1, 0.5, 2).setMass(1200), car);

    for (let step = 0; step < 90; step++) world.step();

    expect(car.translation().x).toBeLessThanOrEqual(0.76);
    expect(car.translation().x).toBeGreaterThan(-1.2);
    world.free();
  });

  it('lets a hit move a lightweight traffic cone', () => {
    const world = new RAPIER.World({ x: 0, y: 0, z: 0 });
    world.integrationParameters.dt = 1 / 60;
    const cone = world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic().setTranslation(0, 0.43, 0).setCcdEnabled(true)
    );
    world.createCollider(RAPIER.ColliderDesc.cuboid(0.24, 0.43, 0.24).setMass(7).setRestitution(0.18).setFriction(0.62), cone);
    const car = world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic().setTranslation(0, 0.43, -3).setLinvel(0, 0, 20).setCcdEnabled(true)
    );
    world.createCollider(RAPIER.ColliderDesc.cuboid(0.78, 0.5, 1.62).setMass(1200), car);

    for (let step = 0; step < 18; step++) world.step();

    expect(cone.translation().z).toBeGreaterThan(0.2);
    world.free();
  });

  it('separates colliding vehicle footprints and transfers a side-impact yaw response', () => {
    const world = new RAPIER.World({ x: 0, y: 0, z: 0 });
    world.integrationParameters.dt = 1 / 60;
    const carA = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(0, 0.6, 0).setLinvel(10, 0, 0));
    world.createCollider(RAPIER.ColliderDesc.cuboid(1.02, 0.5, 2.15).setMass(1200), carA);
    const carB = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(1.5, 0.6, 0));
    world.createCollider(RAPIER.ColliderDesc.cuboid(1.02, 0.5, 2.15).setMass(1400), carB);

    const pA = carA.translation(), pB = carB.translation();
    const contact = getFootprintContact({ x: pA.x, z: pA.z, yaw: 0 }, { x: pB.x, z: pB.z, yaw: 0 });
    expect(contact).not.toBeNull();
    const totalMass = 2600;
    const correction = contact!.penetration + 0.02;
    carA.setTranslation({ x: pA.x - contact!.normalX * correction * 1400 / totalMass, y: pA.y, z: pA.z - contact!.normalZ * correction * 1400 / totalMass }, true);
    carB.setTranslation({ x: pB.x + contact!.normalX * correction * 1200 / totalMass, y: pB.y, z: pB.z + contact!.normalZ * correction * 1200 / totalMass }, true);

    const impulse = computeVehicleImpactImpulse(carA.linvel(), carB.linvel(), { x: contact!.normalX, z: contact!.normalZ }, 1200, 1400);
    carA.applyImpulseAtPoint({ x: -impulse.x, y: 0, z: -impulse.z }, { x: pA.x, y: pA.y, z: pA.z + 0.68 }, true);
    carB.applyImpulse({ x: impulse.x, y: 0, z: impulse.z }, true);
    world.step();

    const afterA = carA.translation(), afterB = carB.translation();
    expect(getFootprintContact({ x: afterA.x, z: afterA.z, yaw: 0 }, { x: afterB.x, z: afterB.z, yaw: 0 })).toBeNull();
    expect(Math.abs(carA.angvel().y)).toBeGreaterThan(0.01);
    expect(Math.abs(afterA.y - afterB.y)).toBeLessThan(0.05);
    world.free();
  });
});

