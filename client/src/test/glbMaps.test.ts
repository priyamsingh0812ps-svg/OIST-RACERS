import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { TRACK_CATALOG, TRACK_SAMPLE_COUNT, VEHICLE_CATALOG, getServerTrackData, getSharedStartingGridSlot } from '@oist-racers/shared';
import { createOffRoadBoundarySegments, constrainOffRoadPosition, extractRoadCollision } from '../engine/offRoadCollision';
import { constrainAiRacerToTrack, createAiGridRoster, stepAiRacer } from '../engine/aiDriver';
import { getStartingGridSlot } from '../engine/raceModes';
import { ANGEL_VALLEY, MOSCOW_CIRCUIT, findNearestTrackPoint, getTrackDataset } from '../maps/harborCircuitData';
import { moscowRoadHeightSampler } from './moscowRoadGeometry';
import { computeVehicleImpactImpulse, getFootprintContact } from '../engine/vehicleCollisions';
import { createMoscowRoadExtensionGeometry } from '../engine/moscowRoadExtension';
import { getMoscowRoadLayerPlan, moscowRoadColliderGroups, moscowVehicleCollisionGroups } from '../engine/moscowRoadLayers';

beforeAll(async () => {
  await RAPIER.init();
});

const newMaps = [
  { id: 'moscow-circuit', file: '../../public/maps/sports_car_racing_moscow.glb', dataset: MOSCOW_CIRCUIT },
  { id: 'angel-valley', file: '../../public/maps/burnout_revenge_angel_valley_track.glb', dataset: ANGEL_VALLEY },
] as const;

describe('new GLB race maps', () => {
  it('lets Moscow player and AI use the added lateral space', () => {
    const sample = MOSCOW_CIRCUIT.samples[0];
    const x = sample.position.x + sample.right.x * 2;
    const z = sample.position.z + sample.right.z * 2;
    const player = constrainOffRoadPosition(
      x, z, MOSCOW_CIRCUIT, sample.right.x, sample.right.z,
      0.9, 1.62, 0, sample.t * MOSCOW_CIRCUIT.samples.length, 0, MOSCOW_CIRCUIT.roadHalfWidth, 0.35,
    );
    expect(player.clamped).toBe(false);
    expect(Math.hypot(player.x - x, player.z - z)).toBeLessThan(0.25);

    const rival = createAiGridRoster(1, 'solo', MOSCOW_CIRCUIT)[0];
    rival.x = x;
    rival.z = z;
    rival.yaw = sample.yaw;
    rival.waypointIdx = 0;
    expect(constrainAiRacerToTrack(rival, MOSCOW_CIRCUIT)).toBe(false);
    expect(Math.hypot(rival.x - x, rival.z - z)).toBeLessThan(0.25);
  });

  it('extends both Moscow road edges to the expanded width with a supporting Rapier surface', () => {
    const heights = Float32Array.from(MOSCOW_CIRCUIT.samples, (sample) => sample.position.y);
    const extension = createMoscowRoadExtensionGeometry(MOSCOW_CIRCUIT, heights, 2.45, 4.5);
    const sample = MOSCOW_CIRCUIT.samples[0];
    expect(MOSCOW_CIRCUIT.roadHalfWidth).toBe(4.5);

    const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
    world.timestep = 1 / 60;
    world.createCollider(RAPIER.ColliderDesc.trimesh(extension.positions, extension.indices).setFriction(0.9));
    const supportX = sample.position.x + sample.right.x * 3.2;
    const supportZ = sample.position.z + sample.right.z * 3.2;
    const body = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(supportX, sample.position.y + 2, supportZ));
    world.createCollider(RAPIER.ColliderDesc.cuboid(0.55, 0.45, 0.9).setMass(100), body);
    for (let step = 0; step < 150; step++) world.step();
    expect(body.translation().y).toBeGreaterThan(sample.position.y + 0.35);
    expect(body.translation().y).toBeLessThan(sample.position.y + 1.2);
    world.free();
    extension.geometry.dispose();
  });

  it('supports the complete Moscow route on authored asphalt or the paved links', () => {
    const glb = readFileSync(new URL(newMaps[0].file, import.meta.url));
    const scene = new THREE.Group();
    moscowRoadHeightSampler(glb, MOSCOW_CIRCUIT.worldScale, scene);
    const collision = extractRoadCollision(scene, MOSCOW_CIRCUIT, MOSCOW_CIRCUIT.worldScale, {
      corridorRadiusWorld: 6, heightToleranceWorld: 0.45,
    });
    const heights = collision.roadSurfaceHeights;
    const coverage = collision.roadSurfaceCoverage;
    const extension = createMoscowRoadExtensionGeometry(MOSCOW_CIRCUIT, heights, 2.45, 4.5, coverage);
    const material = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
    const mesh = new THREE.Mesh(extension.geometry, material);
    mesh.updateMatrixWorld();
    const ray = new THREE.Raycaster();
    const origin = new THREE.Vector3();
    const down = new THREE.Vector3(0, -1, 0);
    const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
    const plan = getMoscowRoadLayerPlan(MOSCOW_CIRCUIT);
    for (const layer of extension.collisionLayers) {
      world.createCollider(RAPIER.ColliderDesc.trimesh(layer.positions, layer.indices)
        .setFriction(0.92).setCollisionGroups(moscowRoadColliderGroups(layer.color)));
    }
    world.step();
    for (const [index, sample] of MOSCOW_CIRCUIT.samples.entries()) {
      const { x, y, z } = sample.position;
      expect(Math.abs(y - heights[index])).toBeLessThan(0.45);
      for (const lateral of [-4.25, -2.4, -1, 0, 1, 2.4, 4.25]) {
        origin.set(x + sample.right.x * lateral, heights[index] + 5, z + sample.right.z * lateral);
        ray.set(origin, down);
        ray.far = 10;
        const supported = ray.intersectObject(mesh).some((hit) => Math.abs(hit.point.y - heights[index]) < 0.5);
        expect(supported, `Moscow paving missing at ${index}, lateral ${lateral}`).toBe(true);
      }
      for (const lateral of [-0.8, 0.8]) for (const forward of [-1.3, 1.3]) {
        const rayOrigin = {
          x: x + sample.right.x * lateral + Math.sin(sample.yaw) * forward,
          y: heights[index] + 0.9,
          z: z + sample.right.z * lateral + Math.cos(sample.yaw) * forward,
        };
        const hit = world.castRayAndGetNormal(new RAPIER.Ray(rayOrigin, { x: 0, y: -1, z: 0 }), 4, true,
          undefined, moscowVehicleCollisionGroups(plan, index));
        expect(hit, `Moscow wheel has no ground at ${index}`).not.toBeNull();
        expect(hit!.normal.y, `Moscow wheel slope at ${index}`).toBeGreaterThanOrEqual(0.6);
        expect(Math.abs((rayOrigin.y - hit!.timeOfImpact) - heights[index]),
          `Moscow wheel ground at ${index}, lateral ${lateral}, forward ${forward}`).toBeLessThan(1.2);
      }
    }
    world.free();
    extension.geometry.dispose();
    material.dispose();
    scene.traverse((object) => {
      if (object instanceof THREE.Mesh) {
        object.geometry.dispose();
        (object.material as THREE.Material).dispose();
      }
    });
  }, 120000);

  it('excludes Moscow decorative materials from road collision', () => {
    const scene = new THREE.Scene();
    const p = MOSCOW_CIRCUIT.samples[0].position.clone().divideScalar(MOSCOW_CIRCUIT.worldScale);
    const geometry = new THREE.PlaneGeometry(0.02, 0.02).rotateX(-Math.PI / 2);
    for (const name of ['D_dibiao_7', 'D_tiezhalan_4']) {
      const material = new THREE.MeshBasicMaterial();
      material.name = name;
      const mesh = new THREE.Mesh(geometry, material);
      mesh.position.copy(p);
      scene.add(mesh);
    }
    const collision = extractRoadCollision(scene, MOSCOW_CIRCUIT, MOSCOW_CIRCUIT.worldScale, {
      corridorRadiusWorld: 6, heightToleranceWorld: 3.5,
    });
    expect(collision.stats.collisionTriangles).toBe(2);
    geometry.dispose();
  });

  it('runs the Moscow rivals through all eight gates for three laps on the connected circuit', () => {
    const rivals = createAiGridRoster(5, 'solo', MOSCOW_CIRCUIT);
    const gates = rivals.map(() => new Set<number>());
    const visited = rivals.map(() => new Set<number>());
    // The expanded Moscow lap is about 2.5 km; give cautious AI enough time
    // to complete three full laps in this deterministic simulation.
    for (let frame = 0; frame < 200000 && rivals.some((rival) => !rival.finished); frame++) {
      const obstacles = rivals.map((rival) => ({
        id: rival.id, x: rival.x, z: rival.z, speedMs: rival.speedMs, waypointIdx: rival.waypointIdx,
      }));
      rivals.forEach((rival, index) => {
        const previousGate = rival.nextCheckpoint;
        stepAiRacer(rival, 0.05, {
          dataset: MOSCOW_CIRCUIT, difficulty: 'Pro', modeId: 'solo',
          totalLaps: 3, raceTimeMs: frame * 50, obstacles,
        });
        if (rival.nextCheckpoint !== previousGate || rival.finished) gates[index].add(previousGate);
        visited[index].add(rival.waypointIdx);
      });
      // Match the rival contact resolution used by AiRivalCars, including
      // opposing traffic on the shared western connector.
      for (let i = 0; i < rivals.length; i++) for (let j = i + 1; j < rivals.length; j++) {
        const a = rivals[i], b = rivals[j];
        const contact = getFootprintContact(a, b);
        if (!contact) continue;
        const massA = VEHICLE_CATALOG[a.carIdx].weightKg, massB = VEHICLE_CATALOG[b.carIdx].weightKg;
        const shareA = (1 / massA) / (1 / massA + 1 / massB);
        const correction = contact.penetration + 0.02;
        a.x -= contact.normalX * correction * shareA;
        a.z -= contact.normalZ * correction * shareA;
        b.x += contact.normalX * correction * (1 - shareA);
        b.z += contact.normalZ * correction * (1 - shareA);
        const impulse = computeVehicleImpactImpulse(
          { x: a.speedMs * Math.sin(a.yaw), z: a.speedMs * Math.cos(a.yaw) },
          { x: b.speedMs * Math.sin(b.yaw), z: b.speedMs * Math.cos(b.yaw) },
          { x: contact.normalX, z: contact.normalZ }, massA, massB,
        );
        if (impulse.x || impulse.z) {
          const ax = a.speedMs * Math.sin(a.yaw) - impulse.x / massA;
          const az = a.speedMs * Math.cos(a.yaw) - impulse.z / massA;
          const bx = b.speedMs * Math.sin(b.yaw) + impulse.x / massB;
          const bz = b.speedMs * Math.cos(b.yaw) + impulse.z / massB;
          a.speedMs = Math.hypot(ax, az); a.yaw = Math.atan2(ax, az) - contact.normalX * 0.02;
          b.speedMs = Math.hypot(bx, bz); b.yaw = Math.atan2(bx, bz) + contact.normalX * 0.02;
        }
      }
      for (const rival of rivals) constrainAiRacerToTrack(rival, MOSCOW_CIRCUIT);
    }
    rivals.forEach((rival, index) => {
      expect(rival.finished, JSON.stringify(rivals.map(({ lap, nextCheckpoint, waypointIdx, speedMs, x, z, yaw }) =>
        ({ lap, nextCheckpoint, waypointIdx, speedMs, x, z, yaw })))).toBe(true);
      expect(rival.lap).toBe(3);
      expect(gates[index].size).toBe(8);
      expect(visited[index].size).toBeGreaterThan(MOSCOW_CIRCUIT.samples.length * 0.5);
    });
  }, 120000);

  it('registers both maps and keeps all four existing maps selectable', () => {
    expect(TRACK_CATALOG.map((track) => track.id)).toEqual([
      'harbor-circuit', 'coastal-expressway', 'alpine-grand-tour', 'off-roading', 'moscow-circuit', 'angel-valley',
    ]);
  });

  it.each(newMaps)('$id uses its own GLB and a closed server/client route', ({ id, file, dataset }) => {
    const bytes = readFileSync(new URL(file, import.meta.url));
    expect(bytes.subarray(0, 4).toString('ascii')).toBe('glTF');
    expect(getTrackDataset(id)).toBe(dataset);

    const server = getServerTrackData(id);
    expect(server.samples).toHaveLength(TRACK_SAMPLE_COUNT);
    expect(server.checkpoints).toHaveLength(8);
    expect(dataset.samples).toHaveLength(server.samples.length);
    for (const index of [0, 90, 210, 420, 630, 839]) {
      const client = dataset.samples[index].position;
      const authoritative = server.samples[index];
      expect(Math.hypot(client.x - authoritative.x, client.y - authoritative.y, client.z - authoritative.z)).toBeLessThan(0.02);
    }
    expect(dataset.totalLengthMeters).toBeGreaterThan(90);
    expect(dataset.checkpoints[0].isStartFinish).toBe(true);
  });

  it('uses the Angel GLB static course node category as the collision source', () => {
    const assetPath: string = newMaps[1].file;
    const bytes = readFileSync(new URL(assetPath, import.meta.url));
    const jsonLength = bytes.readUInt32LE(12);
    const gltf = JSON.parse(bytes.subarray(20, 20 + jsonLength).toString('utf8')) as {
      nodes: Array<{ name?: string; mesh?: number }>;
    };
    const meshNames = gltf.nodes.filter((node) => node.mesh !== undefined).map((node) => node.name ?? '');
    const staticCourseMeshes = meshNames.filter((name) => /^unit_\d{3}_sub_\d{3}_/.test(name));
    expect(staticCourseMeshes.length).toBeGreaterThan(1000);
    expect(meshNames.some((name) => /^unit_\d{3}_inst_/.test(name))).toBe(true);
    expect(meshNames.some((name) => /^prop_/.test(name))).toBe(true);
    expect(meshNames.some((name) => /^chevron_/.test(name))).toBe(true);
    expect(meshNames.some((name) => /^backdrop_/.test(name))).toBe(true);
  });

  it.each(newMaps)('$id keeps every grid slot on the configured circuit and clamps extreme steering', ({ id, dataset }) => {
    for (let slot = 0; slot < 6; slot++) {
      const serverSlot = getSharedStartingGridSlot(slot, 'solo', id);
      const clientSlot = getStartingGridSlot(slot, 'solo', dataset);
      expect(Math.hypot(serverSlot.x - clientSlot.position[0], serverSlot.z - clientSlot.position[2])).toBeLessThan(0.02);
      expect(findNearestTrackPoint(serverSlot.x, serverSlot.z, dataset).distance).toBeLessThan(id === 'angel-valley' ? 1.8 : id === 'moscow-circuit' ? 1.7 : 1.2);
    }

    for (const sample of dataset.samples) {
      for (const side of [-1, 1]) {
        const result = constrainOffRoadPosition(
          sample.position.x + sample.right.x * side * 100,
          sample.position.z + sample.right.z * side * 100,
          dataset,
          sample.right.x,
          sample.right.z,
          0.9,
          1.62,
          1.25,
          sample.t * dataset.samples.length,
          id === 'moscow-circuit' ? 0 : 4,
          dataset.roadHalfWidth,
          id === 'angel-valley' ? 0.65 : 0.35,
        );
        expect(result.clamped).toBe(true);
        expect(findNearestTrackPoint(result.x, result.z, dataset).distance).toBeLessThan(dataset.roadHalfWidth!);
        expect(result.maxLateral).toBeGreaterThan(0);
      }
    }

    const boundarySegments = createOffRoadBoundarySegments(dataset, 7, undefined, dataset.roadHalfWidth);
    if (dataset.id === 'angel-valley') {
      // Test actual projected wall coverage along both edges. One folded
      // inner-wall segment may be culled at a hairpin, but neighboring thick
      // segments must overlap it so no physical gap remains.
      for (const sample of dataset.samples) {
        for (const side of [-1, 1]) {
          const edgeX = sample.position.x + sample.right.x * side * dataset.roadHalfWidth!;
          const edgeZ = sample.position.z + sample.right.z * side * dataset.roadHalfWidth!;
          const nearestWallDistance = Math.min(...boundarySegments.map((wall) => {
            const axisX = Math.sin(wall.yaw);
            const axisZ = Math.cos(wall.yaw);
            const along = Math.max(-wall.halfLength, Math.min(wall.halfLength,
              (edgeX - wall.position[0]) * axisX + (edgeZ - wall.position[2]) * axisZ));
            return Math.hypot(edgeX - (wall.position[0] + axisX * along), edgeZ - (wall.position[2] + axisZ * along));
          }));
          expect(nearestWallDistance).toBeLessThan(0.8);
        }
      }
    } else {
      expect(boundarySegments.length).toBeGreaterThan(dataset.samples.length);
    }
  });

  it('places the Angel Valley grid on the re-traced GLB start straight', () => {
    // The west straight is around raw GLB x=-50,z=7 and raw elevation 0.24.
    // The scene uses a world scale of 20 and the grid places the chassis origin
    // just above the route surface, so this check catches the previous terrain
    // spawn (roughly 15-20 world units above the road).
    for (let slot = 0; slot < 6; slot++) {
      const spawn = getStartingGridSlot(slot, 'solo', ANGEL_VALLEY);
      expect(spawn.position[1]).toBeGreaterThan(3.5);
      expect(spawn.position[1]).toBeLessThan(7.5);
      expect(findNearestTrackPoint(spawn.position[0], spawn.position[2], ANGEL_VALLEY).distance).toBeLessThan(1.8);
      expect(Number.isFinite(spawn.yaw)).toBe(true);
    }
    const rowCenters = [0, 1, 2].map((row) => {
      const left = getStartingGridSlot(row * 2, 'solo', ANGEL_VALLEY).position;
      const right = getStartingGridSlot(row * 2 + 1, 'solo', ANGEL_VALLEY).position;
      return findNearestTrackPoint((left[0] + right[0]) / 2, (left[2] + right[2]) / 2, ANGEL_VALLEY).sampleIndex;
    });
    for (let row = 1; row < rowCenters.length; row++) {
      let index = rowCenters[row - 1];
      let distance = 0;
      while (index !== rowCenters[row]) {
        const previous = (index - 1 + ANGEL_VALLEY.samples.length) % ANGEL_VALLEY.samples.length;
        distance += ANGEL_VALLEY.samples[index].position.distanceTo(ANGEL_VALLEY.samples[previous].position);
        index = previous;
      }
      expect(distance).toBeGreaterThan(4);
      expect(distance).toBeLessThan(6);
    }
    const xExtent = ANGEL_VALLEY.bounds.maxX - ANGEL_VALLEY.bounds.minX;
    const zExtent = ANGEL_VALLEY.bounds.maxZ - ANGEL_VALLEY.bounds.minZ;
    expect(xExtent / ANGEL_VALLEY.worldScale).toBeGreaterThan(30);
    expect(zExtent / ANGEL_VALLEY.worldScale).toBeGreaterThan(12);
    expect(ANGEL_VALLEY.totalLengthMeters).toBeGreaterThan(900);
    expect(ANGEL_VALLEY.checkpoints[0].position.distanceTo(ANGEL_VALLEY.samples[0].position)).toBeLessThan(0.001);

    const aiGrid = createAiGridRoster(5, 'solo', ANGEL_VALLEY);
    const completeGrid = [
      ...aiGrid.map((rival, index) => {
        const slot = getStartingGridSlot(index, 'solo', ANGEL_VALLEY);
        return [rival.x, rival.z, rival.yaw, slot.position[1]] as const;
      }),
      (() => {
        const player = getStartingGridSlot(5, 'solo', ANGEL_VALLEY);
        return [player.position[0], player.position[2], player.yaw, player.position[1]] as const;
      })(),
    ];
    expect(new Set(completeGrid.map(([x, z]) => `${x.toFixed(3)}:${z.toFixed(3)}`)).size).toBe(6);
    for (const [x, z, yaw, spawnY] of completeGrid) {
      const nearest = findNearestTrackPoint(x, z, ANGEL_VALLEY);
      expect(nearest.distance).toBeLessThan(1.8);
      expect(Math.abs(Math.atan2(Math.sin(yaw - nearest.sample.yaw), Math.cos(yaw - nearest.sample.yaw)))).toBeLessThan(0.08);
      expect(Math.abs(spawnY - nearest.sample.position.y)).toBeLessThan(0.2);
    }
    for (let first = 0; first < completeGrid.length; first++) {
      for (let second = first + 1; second < completeGrid.length; second++) {
        expect(Math.hypot(completeGrid[first][0] - completeGrid[second][0], completeGrid[first][1] - completeGrid[second][1])).toBeGreaterThan(1.8);
        expect(getFootprintContact(
          { x: completeGrid[first][0], z: completeGrid[first][1], yaw: completeGrid[first][2] },
          { x: completeGrid[second][0], z: completeGrid[second][1], yaw: completeGrid[second][2] },
        )).toBeNull();
      }
    }
  });

  it('keeps every Angel Valley AI inside the oriented road corridor after an outward impact', () => {
    const ai = createAiGridRoster(5, 'solo', ANGEL_VALLEY);
    for (let index = 0; index < ANGEL_VALLEY.samples.length; index++) {
      const sample = ANGEL_VALLEY.samples[index];
      for (const side of [-1, 1]) {
        const rival = ai[(index + (side > 0 ? 1 : 0)) % ai.length];
        rival.waypointIdx = index;
        rival.x = sample.position.x + sample.right.x * side * 40;
        rival.z = sample.position.z + sample.right.z * side * 40;
        rival.yaw = sample.yaw + side * 0.18;
        rival.speedMs = 55;

        expect(constrainAiRacerToTrack(rival, ANGEL_VALLEY)).toBe(true);
        const safe = constrainOffRoadPosition(
          rival.x,
          rival.z,
          ANGEL_VALLEY,
          Math.cos(rival.yaw),
          -Math.sin(rival.yaw),
          0.9,
          1.62,
          0,
          rival.waypointIdx,
          4,
          ANGEL_VALLEY.roadHalfWidth,
          0.65,
        );
        expect(Math.abs(safe.signedLateral), `route sample ${index}, side ${side}`).toBeLessThanOrEqual(safe.maxLateral + 0.01);
        expect(rival.speedMs).toBeLessThanOrEqual(55);
      }
    }
  });

  it('drives an Angel Valley AI through the complete route without leaving the road corridor', () => {
    const [rival] = createAiGridRoster(1, 'solo', ANGEL_VALLEY);
    const visited = new Set<number>();
    let timeMs = 0;
    for (let frame = 0; frame < 6000 && rival.lap < 2; frame++) {
      timeMs += 50;
      stepAiRacer(rival, 0.05, {
        dataset: ANGEL_VALLEY,
        difficulty: 'Pro',
        modeId: 'solo',
        totalLaps: 2,
        raceTimeMs: timeMs,
        obstacles: [],
      });
      visited.add(rival.waypointIdx);
      const sample = ANGEL_VALLEY.samples[rival.waypointIdx];
      const edge = constrainOffRoadPosition(
        rival.x,
        rival.z,
        ANGEL_VALLEY,
        Math.cos(rival.yaw),
        -Math.sin(rival.yaw),
        0.9,
        1.62,
        0,
        rival.waypointIdx,
        4,
        ANGEL_VALLEY.roadHalfWidth,
        0.65,
      );
      expect(Math.abs(edge.signedLateral)).toBeLessThanOrEqual(edge.maxLateral + 0.01);
      expect(Math.abs(rival.x - sample.position.x) + Math.abs(rival.z - sample.position.z)).toBeLessThan(ANGEL_VALLEY.roadHalfWidth! + 2);
    }
    expect(visited.size).toBeGreaterThan(ANGEL_VALLEY.samples.length * 0.55);
    expect(rival.lap).toBeGreaterThanOrEqual(2);
  });

  it('stops high-speed Rapier impacts at both Angel Valley boundaries on the tightest turn', () => {
    const sample = ANGEL_VALLEY.samples.reduce((tightest, candidate) =>
      candidate.curvature > tightest.curvature ? candidate : tightest
    );
    const barriers = createOffRoadBoundarySegments(ANGEL_VALLEY, 7, undefined, ANGEL_VALLEY.roadHalfWidth);

    for (const side of [-1, 1]) {
      const edgeX = sample.position.x + sample.right.x * side * ANGEL_VALLEY.roadHalfWidth!;
      const edgeZ = sample.position.z + sample.right.z * side * ANGEL_VALLEY.roadHalfWidth!;
      const barrier = barriers.reduce((closest, candidate) =>
        Math.hypot(candidate.position[0] - edgeX, candidate.position[2] - edgeZ) <
        Math.hypot(closest.position[0] - edgeX, closest.position[2] - edgeZ)
          ? candidate
          : closest
      );
      const outwardX = barrier.position[0] - sample.position.x;
      const outwardZ = barrier.position[2] - sample.position.z;
      const length = Math.hypot(outwardX, outwardZ);
      const nx = outwardX / length;
      const nz = outwardZ / length;
      const world = new RAPIER.World({ x: 0, y: 0, z: 0 });
      world.integrationParameters.dt = 1 / 60;
      const fixed = world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
      world.createCollider(
        RAPIER.ColliderDesc.cuboid(barrier.halfThickness, barrier.halfHeight, barrier.halfLength)
          .setTranslation(...barrier.position)
          .setRotation({ x: 0, y: Math.sin(barrier.yaw / 2), z: 0, w: Math.cos(barrier.yaw / 2) }),
        fixed,
      );
      const yawRotation = { x: 0, y: Math.sin(sample.yaw / 2), z: 0, w: Math.cos(sample.yaw / 2) };
      const car = world.createRigidBody(
        RAPIER.RigidBodyDesc.dynamic()
          .setTranslation(barrier.position[0] - nx * 6, sample.position.y + 0.04, barrier.position[2] - nz * 6)
          .setRotation(yawRotation)
          .setLinvel(nx * 100, 0, nz * 100)
          .setCcdEnabled(true),
      );
      world.createCollider(RAPIER.ColliderDesc.cuboid(0.78, 0.2, 1.62).setTranslation(0, 0.5, 0).setMass(1450), car);
      for (let frame = 0; frame < 8; frame++) world.step();

      const position = car.translation();
      const velocity = car.linvel();
      const normalDistance = (position.x - barrier.position[0]) * nx + (position.z - barrier.position[2]) * nz;
      const outwardSpeed = velocity.x * nx + velocity.z * nz;
      expect(normalDistance).toBeGreaterThan(-1.6);
      expect(outwardSpeed).toBeLessThan(100);
      world.free();
    }
  });
});
