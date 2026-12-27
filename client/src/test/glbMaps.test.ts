import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import RAPIER from '@dimforge/rapier3d-compat';
import { TRACK_CATALOG, TRACK_SAMPLE_COUNT, getServerTrackData, getSharedStartingGridSlot } from '@oist-racers/shared';
import { createOffRoadBoundarySegments, constrainOffRoadPosition } from '../engine/offRoadCollision';
import { constrainAiRacerToTrack, createAiGridRoster, stepAiRacer } from '../engine/aiDriver';
import { getStartingGridSlot } from '../engine/raceModes';
import { ANGEL_VALLEY, findNearestTrackPoint, getTrackDataset } from '../maps/harborCircuitData';
import { getFootprintContact } from '../engine/vehicleCollisions';

beforeAll(async () => {
  await RAPIER.init();
});

const newMaps = [
  { id: 'angel-valley', file: '../../public/maps/burnout_revenge_angel_valley_track.glb', dataset: ANGEL_VALLEY },
] as const;

describe('new GLB race maps', () => {
  it('registers Angel Valley and keeps existing maps selectable', () => {
    expect(TRACK_CATALOG.map((track) => track.id)).toEqual([
      'harbor-circuit', 'coastal-expressway', 'alpine-grand-tour', 'off-roading', 'angel-valley',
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
    const assetPath: string = newMaps[0].file;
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
      expect(findNearestTrackPoint(serverSlot.x, serverSlot.z, dataset).distance).toBeLessThan(1.8);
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
          4,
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
