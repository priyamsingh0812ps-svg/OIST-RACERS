import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { OFF_ROADING, type TrackDataset } from '../maps/harborCircuitData';
import {
  applyOffRoadBoundaryConstraint,
  applyPredictedOffRoadBoundaryConstraint,
  constrainOffRoadPosition,
  createOffRoadBoundarySegments,
  extractRoadCollision,
} from '../engine/offRoadCollision';

beforeAll(async () => {
  await RAPIER.init();
});

function makeSurface(points: number[], indices: number[], materialName: string, position?: THREE.Vector3) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
  geometry.setIndex(indices);
  const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ name: materialName }));
  if (position) mesh.position.copy(position);
  return mesh;
}

describe('OFF ROADING road collider extraction', () => {
  it('uses route-aligned GLB surfaces without depending on generated material names', () => {
    const scene = new THREE.Group();
    // Two upward-facing triangles forming a 10 m-wide road surface.
    scene.add(makeSurface(
      [-5, 2, -5, 5, 2, 5, 5, 2, -5, -5, 2, 5],
      [0, 1, 2, 0, 3, 1],
      'Original_asset_road_material'
    ));
    // An otherwise valid horizontal surface outside the approved route corridor.
    scene.add(makeSurface(
      [-5, 2, -5, 5, 2, 5, 5, 2, -5, -5, 2, 5],
      [0, 1, 2, 0, 3, 1],
      'Scenery_material',
      new THREE.Vector3(100, 0, 0)
    ));

    const dataset = {
      samples: [
        { position: new THREE.Vector3(0, 0, 0) },
        { position: new THREE.Vector3(5, 0, 0) },
      ],
    } as unknown as TrackDataset;

    const collider = extractRoadCollision(scene, dataset, 1);
    // Shared source vertices are reused in the Rapier trimesh instead of
    // storing a duplicate position triplet for each face.
    expect(collider.positions).toHaveLength(12);
    expect(collider.indices).toHaveLength(6);
    expect([...collider.positions].every(Number.isFinite)).toBe(true);
    expect([...collider.roadSurfaceHeights]).toEqual([2, 2]);
  });

  it('excludes Angel Valley scenery mesh categories from the road collider', () => {
    const scene = new THREE.Group();
    const names = [
      'unit_014_sub_000_road_surface',
      'unit_014_inst_000_tree',
      'prop_000_rock',
      'chevron_grp_000_sign',
      'backdrop_grp_000_mountain',
    ];
    names.forEach((name, index) => {
      const mesh = makeSurface(
        [-1, 0, -1, 0, 0, 1, 1, 0, -1],
        [0, 1, 2],
        'same_generated_material',
        new THREE.Vector3(index, 0, 0),
      );
      mesh.name = name;
      scene.add(mesh);
    });
    const route = {
      id: 'angel-valley',
      worldScale: 1,
      samples: [{ position: new THREE.Vector3(0, 0, 0) }],
    } as unknown as TrackDataset;

    const collider = extractRoadCollision(scene, route, 1);
    expect(collider.stats.collisionTriangles).toBe(1);
    expect(collider.indices).toHaveLength(3);
  });

  it('creates overlapping, thick barriers on both sides of the full route', () => {
    const samples = Array.from({ length: 8 }, (_, i) => ({
      position: new THREE.Vector3(0, i * 0.2, i * 8),
      right: new THREE.Vector3(1, 0, 0),
    }));
    const dataset = { samples, worldScale: 1.345 } as unknown as TrackDataset;
    const barriers = createOffRoadBoundarySegments(dataset);

    expect(barriers.length).toBeGreaterThan(samples.length * 2);
    expect(barriers.every((segment) => segment.halfThickness >= 0.4)).toBe(true);
    expect(barriers.every((segment) => segment.halfHeight > 1.5)).toBe(true);
    expect(barriers.some((segment) => segment.position[0] < -10)).toBe(true);
    expect(barriers.some((segment) => segment.position[0] > 10)).toBe(true);
    expect(barriers.every((segment) => Number.isFinite(segment.yaw) && segment.halfLength > 0)).toBe(true);
  });

  it('keeps the barrier collider line continuous around the complete 5 km route', () => {
    const barriers = createOffRoadBoundarySegments(OFF_ROADING);
    const offset = 8 * OFF_ROADING.worldScale;
    const uncoveredEdges: Array<{ sampleIndex: number; side: number }> = [];

    for (let i = 0; i < OFF_ROADING.samples.length; i += 8) {
      const sample = OFF_ROADING.samples[i];
      for (const side of [-1, 1]) {
        const edgeX = sample.position.x + sample.right.x * side * offset;
        const edgeZ = sample.position.z + sample.right.z * side * offset;
        let nearest = Infinity;
        for (const segment of barriers) {
          nearest = Math.min(nearest, Math.hypot(segment.position[0] - edgeX, segment.position[2] - edgeZ));
        }
        if (nearest > 4.2) {
          uncoveredEdges.push({ sampleIndex: i, side });
          // Tight folded offsets may require omitting a physical box. The
          // fixed-step route boundary still clamps a car before it reaches it.
          const outside = constrainOffRoadPosition(
            sample.position.x + sample.right.x * side * 40,
            sample.position.z + sample.right.z * side * 40,
            OFF_ROADING,
            sample.right.x,
            sample.right.z,
            0.9,
            1.62,
            1.25,
            i,
          );
          expect(outside.clamped, `sample ${i}, side ${side}`).toBe(true);
          const corrected = constrainOffRoadPosition(
            outside.x,
            outside.z,
            OFF_ROADING,
            sample.right.x,
            sample.right.z,
            0.9,
            1.62,
            1.25,
            outside.sampleIndex,
          );
          expect(Math.abs(corrected.signedLateral)).toBeLessThanOrEqual(corrected.maxLateral + 0.03);
        }
      }
    }

    expect(uncoveredEdges).toEqual([
      { sampleIndex: 496, side: -1 },
      { sampleIndex: 496, side: 1 },
      { sampleIndex: 504, side: -1 },
      { sampleIndex: 504, side: 1 },
    ]);
  });

  it('removes folded hairpin wall boxes from the racing line', () => {
    const sample = OFF_ROADING.samples[502];
    const barriers = createOffRoadBoundarySegments(OFF_ROADING);
    const world = new RAPIER.World({ x: 0, y: 0, z: 0 });
    world.integrationParameters.dt = 1 / 60;
    const fixed = world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
    for (const barrier of barriers) {
      world.createCollider(
        RAPIER.ColliderDesc.cuboid(barrier.halfThickness, barrier.halfHeight, barrier.halfLength)
          .setTranslation(...barrier.position)
          .setRotation({ x: 0, y: Math.sin(barrier.yaw / 2), z: 0, w: Math.cos(barrier.yaw / 2) }),
        fixed,
      );
    }

    const car = world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic()
        .setTranslation(sample.position.x, sample.position.y + 0.04, sample.position.z)
        .setRotation({ x: 0, y: Math.sin(sample.yaw / 2), z: 0, w: Math.cos(sample.yaw / 2) })
        .setLinvel(sample.tangent.x * 15, 0, sample.tangent.z * 15)
        .setCcdEnabled(true),
    );
    const carCollider = world.createCollider(
      RAPIER.ColliderDesc.cuboid(0.78, 0.2, 1.62).setTranslation(0, 0.5, 0).setMass(1450),
      car,
    );
    world.step();
    let contacts = 0;
    world.contactPairsWith(carCollider, () => contacts++);

    expect(contacts).toBe(0);
    expect(car.linvel().x * sample.tangent.x + car.linvel().z * sample.tangent.z).toBeGreaterThan(10);
    world.free();
  });

  it('stops a high-speed CCD vehicle at an OFF ROADING barrier', () => {
    const samples = Array.from({ length: 8 }, (_, i) => ({
      position: new THREE.Vector3(0, 0, i * 8),
      right: new THREE.Vector3(1, 0, 0),
    }));
    const dataset = { samples, worldScale: 1.345 } as unknown as TrackDataset;
    const barrier = createOffRoadBoundarySegments(dataset)[0];
    const world = new RAPIER.World({ x: 0, y: 0, z: 0 });
    world.integrationParameters.dt = 1 / 60;
    const rotation = { x: 0, y: Math.sin(barrier.yaw / 2), z: 0, w: Math.cos(barrier.yaw / 2) };
    world.createCollider(
      RAPIER.ColliderDesc.cuboid(barrier.halfThickness, barrier.halfHeight, barrier.halfLength)
        .setTranslation(...barrier.position)
        .setRotation(rotation),
      world.createRigidBody(RAPIER.RigidBodyDesc.fixed())
    );
    const car = world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic()
        .setTranslation(-8, barrier.position[1], barrier.position[2])
        .setLinvel(-100, 0, 0)
        .setCcdEnabled(true)
    );
    world.createCollider(RAPIER.ColliderDesc.cuboid(0.78, 0.5, 1.62).setMass(1200), car);

    for (let step = 0; step < 8; step++) world.step();

    expect(car.translation().x).toBeGreaterThan(barrier.position[0] - barrier.halfThickness - 0.78 - 0.5);
    expect(Math.abs(car.linvel().x)).toBeLessThan(100);
    world.free();
  });

  it('stops a 100 m/s impact at the tightest mapped turn boundary', () => {
    const sample = OFF_ROADING.samples.reduce((tightest, candidate) =>
      candidate.curvature > tightest.curvature ? candidate : tightest
    );
    const targetX = sample.position.x + sample.right.x * 8 * OFF_ROADING.worldScale;
    const targetZ = sample.position.z + sample.right.z * 8 * OFF_ROADING.worldScale;
    const barriers = createOffRoadBoundarySegments(OFF_ROADING);
    const sideSegments = barriers.slice(barriers.length / 2);
    const barrier = sideSegments.reduce((closest, candidate) =>
      Math.hypot(candidate.position[0] - targetX, candidate.position[2] - targetZ) <
      Math.hypot(closest.position[0] - targetX, closest.position[2] - targetZ)
        ? candidate
        : closest
    );
    const normalX = Math.cos(barrier.yaw);
    const normalZ = -Math.sin(barrier.yaw);
    const world = new RAPIER.World({ x: 0, y: 0, z: 0 });
    world.integrationParameters.dt = 1 / 60;
    const fixed = world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
    world.createCollider(
      RAPIER.ColliderDesc.cuboid(barrier.halfThickness, barrier.halfHeight, barrier.halfLength)
        .setTranslation(...barrier.position)
        .setRotation({ x: 0, y: Math.sin(barrier.yaw / 2), z: 0, w: Math.cos(barrier.yaw / 2) }),
      fixed
    );
    const car = world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic()
        .setTranslation(
          barrier.position[0] - normalX * 6,
          barrier.position[1],
          barrier.position[2] - normalZ * 6
        )
        .setLinvel(normalX * 100, 0, normalZ * 100)
        .setCcdEnabled(true)
    );
    world.createCollider(RAPIER.ColliderDesc.cuboid(0.78, 0.5, 1.62).setMass(1200), car);

    for (let step = 0; step < 8; step++) world.step();

    const relative = car.translation();
    const normalDistance = (relative.x - barrier.position[0]) * normalX +
      (relative.z - barrier.position[2]) * normalZ;
    const normalSpeed = car.linvel().x * normalX + car.linvel().z * normalZ;
    expect(normalDistance).toBeGreaterThan(-3.5);
    expect(normalSpeed).toBeLessThan(100);
    world.free();
  });

  it.each([-1, 1])('keeps the car on the asphalt under sustained extreme steering (%s)', (side) => {
    const world = new RAPIER.World({ x: 0, y: 0, z: 0 });
    world.integrationParameters.dt = 1 / 60;
    const sample = OFF_ROADING.samples[320];
    const body = world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic()
        .setTranslation(sample.position.x, sample.position.y, sample.position.z)
        .setCcdEnabled(true)
    );
    world.createCollider(RAPIER.ColliderDesc.cuboid(0.9, 0.5, 1.62).setMass(1400), body);

    let clampedSteps = 0;
    for (let step = 0; step < 600; step++) {
      // Simulate a full steering lock that continually drives outward.
      body.setLinvel({
        x: sample.right.x * side * 100,
        y: 0,
        z: sample.right.z * side * 100,
      }, true);
      const preClamped = applyPredictedOffRoadBoundaryConstraint(
        body, OFF_ROADING, sample.right.x, sample.right.z, 1 / 60
      );
      world.step();
      const wasClamped = applyOffRoadBoundaryConstraint(body, OFF_ROADING, sample.right.x, sample.right.z);
      if (preClamped || wasClamped) clampedSteps++;

      const position = body.translation();
      const footprint = constrainOffRoadPosition(
        position.x, position.z, OFF_ROADING, sample.right.x, sample.right.z
      );
      expect(Math.abs(footprint.signedLateral)).toBeLessThanOrEqual(footprint.maxLateral + 0.03);
      if (preClamped || wasClamped) {
        expect(Math.abs(body.linvel().x * footprint.rightX + body.linvel().z * footprint.rightZ)).toBeLessThan(0.05);
      }
    }
    expect(clampedSteps).toBeGreaterThan(250);
    world.free();
  });

  it('shrinks the safe corridor for a sideways car so its corners stay inside the road edge', () => {
    const sample = OFF_ROADING.samples[320];
    const aligned = constrainOffRoadPosition(
      sample.position.x, sample.position.z, OFF_ROADING, sample.right.x, sample.right.z
    );
    const sideways = constrainOffRoadPosition(
      sample.position.x, sample.position.z, OFF_ROADING, sample.tangent.x, sample.tangent.z
    );
    expect(sideways.maxLateral).toBeLessThan(aligned.maxLateral);
  });

  it('keeps both steering extremes inside the corridor around the complete route', () => {
    for (let i = 0; i < OFF_ROADING.samples.length; i += 10) {
      const sample = OFF_ROADING.samples[i];
      for (const side of [-1, 1]) {
        const outsideX = sample.position.x + sample.right.x * side * 40;
        const outsideZ = sample.position.z + sample.right.z * side * 40;
        const edge = constrainOffRoadPosition(
          outsideX, outsideZ, OFF_ROADING, sample.right.x, sample.right.z,
          0.9, 1.62, 1.25, i,
        );
        expect(edge.clamped, `sample ${i}, side ${side}`).toBe(true);
        const corrected = constrainOffRoadPosition(
          edge.x, edge.z, OFF_ROADING, sample.right.x, sample.right.z,
          0.9, 1.62, 1.25, i,
        );
        expect(Math.abs(corrected.signedLateral), `sample ${i}, side ${side}`).toBeLessThanOrEqual(corrected.maxLateral + 0.03);
      }
    }
  });
});
