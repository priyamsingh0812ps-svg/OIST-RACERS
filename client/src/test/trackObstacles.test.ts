import { describe, expect, it } from 'vitest';
import { getTrackObstacles } from '../engine/trackObstacles';
import { getTrackDataset, findNearestTrackPoint } from '../maps/harborCircuitData';
import { createAiGridRoster, stepAiRacer } from '../engine/aiDriver';
import { getStartingGridSlot } from '../engine/raceModes';

describe('track obstacle layouts', () => {
  it('uses distinct course-specific obstacles on all three circuits', () => {
    const harbor = getTrackObstacles(getTrackDataset('harbor-circuit'));
    const coast = getTrackObstacles(getTrackDataset('coastal-expressway'));
    const alpine = getTrackObstacles(getTrackDataset('alpine-grand-tour'));
    expect(harbor.length).toBeGreaterThanOrEqual(6);
    expect(coast.some((item) => item.kind === 'tire-stack')).toBe(true);
    expect(alpine.some((item) => item.kind === 'service-van')).toBe(true);
    expect(new Set([harbor.map((item) => item.kind).join(','), coast.map((item) => item.kind).join(','), alpine.map((item) => item.kind).join(',')]).size).toBe(3);
  });

  it('keeps the obstacles clear of the start grid and leaves a wide center lane', () => {
    for (const trackId of ['harbor-circuit', 'coastal-expressway', 'alpine-grand-tour']) {
      const dataset = getTrackDataset(trackId);
      const obstacles = getTrackObstacles(dataset);
      const grid = Array.from({ length: 8 }, (_, slot) => getStartingGridSlot(slot, 'solo', dataset));
      for (const obstacle of obstacles) {
        const nearest = findNearestTrackPoint(obstacle.x, obstacle.z, dataset);
        expect(Math.abs(nearest.signedLateral)).toBeGreaterThanOrEqual(4.2);
        const start = dataset.startTransform.position;
        expect(Math.hypot(obstacle.x - start[0], obstacle.z - start[2])).toBeGreaterThan(100);
        for (const slot of grid) {
          expect(Math.hypot(obstacle.x - slot.position[0], obstacle.z - slot.position[2])).toBeGreaterThan(20);
        }
      }
    }
  });

  it('lets the existing AI avoidance steer around course hazards on every map', () => {
    for (const trackId of ['harbor-circuit', 'coastal-expressway', 'alpine-grand-tour']) {
      const dataset = getTrackDataset(trackId);
      const hazards = getTrackObstacles(dataset).map(({ id, x, z }) => ({ id, x, z, speedMs: 0 }));
      let maxAvoidance = 0;
      for (const cone of getTrackObstacles(dataset).filter((item) => item.kind === 'cone')) {
        const ai = createAiGridRoster(1, 'solo', dataset)[0];
        ai.x = cone.x - Math.sin(cone.yaw) * 10;
        ai.z = cone.z - Math.cos(cone.yaw) * 10;
        ai.yaw = cone.yaw;
        ai.speedMs = 35;
        for (let frame = 0; frame < 15; frame++) {
          stepAiRacer(ai, 0.05, {
            dataset,
            difficulty: 'Pro',
            modeId: 'solo',
            totalLaps: 2,
            raceTimeMs: frame * 50,
            obstacles: hazards,
          });
          maxAvoidance = Math.max(maxAvoidance, Math.abs(ai.avoidanceOffset));
        }
      }
      expect(maxAvoidance).toBeGreaterThan(0.5);
    }
  });
});

