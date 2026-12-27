import { describe, expect, it } from 'vitest';
import { COASTAL_EXPRESSWAY, HALF_ROAD_WIDTH, HARBOR_CIRCUIT } from '../maps/harborCircuitData';
import { constrainOffRoadPosition, applyOffRoadBoundaryConstraint } from '../engine/offRoadCollision';

describe.each([HARBOR_CIRCUIT, COASTAL_EXPRESSWAY])('$id boundaries', (dataset) => {
  it('constrains both edges across every sample, including sideways vehicles', () => {
    for (let i = 0; i < dataset.samples.length; i++) {
      const sample = dataset.samples[i];
      for (const side of [-1, 1]) {
        for (const angle of [0, Math.PI / 4, Math.PI / 2]) {
          const x = sample.position.x + sample.right.x * side * (HALF_ROAD_WIDTH + 12);
          const z = sample.position.z + sample.right.z * side * (HALF_ROAD_WIDTH + 12);
          const rightX = Math.cos(angle) * sample.right.x - Math.sin(angle) * sample.right.z;
          const rightZ = Math.sin(angle) * sample.right.x + Math.cos(angle) * sample.right.z;
          const result = constrainOffRoadPosition(x, z, dataset, rightX, rightZ, 0.9, 1.62, 1.25, i, 4, HALF_ROAD_WIDTH);
          expect(result.clamped).toBe(true);
          expect(Math.abs(result.signedLateral)).toBeGreaterThan(result.maxLateral);
          expect(Math.hypot(result.x - sample.position.x, result.z - sample.position.z)).toBeLessThan(HALF_ROAD_WIDTH);
        }
      }
    }
  });

  it('removes outward velocity without changing vertical velocity on either side', () => {
    const i = Math.floor(dataset.samples.length / 3);
    const s = dataset.samples[i];
    for (const side of [-1, 1]) {
      let position = { x: s.position.x + s.right.x * side * 15, y: 3, z: s.position.z + s.right.z * side * 15 };
      let velocity = { x: s.right.x * side * 70, y: -2, z: s.right.z * side * 70 };
      const body = {
        translation: () => position, linvel: () => velocity,
        setTranslation: (p: typeof position) => { position = p; },
        setLinvel: (v: typeof velocity) => { velocity = v; },
      };
      expect(applyOffRoadBoundaryConstraint(body, dataset, s.right.x, s.right.z, { current: i }, HALF_ROAD_WIDTH)).toBe(true);
      expect(velocity.x * s.right.x + velocity.z * s.right.z).toBeCloseTo(0, 5);
      expect(velocity.y).toBe(-2);
      expect(position.y).toBe(3);
    }
  });
});
