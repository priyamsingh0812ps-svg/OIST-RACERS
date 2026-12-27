import type { TrackDataset } from '../maps/harborCircuitData';

export type TrackObstacleKind = 'cone' | 'barricade' | 'service-van' | 'tire-stack' | 'warning-sign';

export interface TrackObstacle {
  id: string;
  kind: TrackObstacleKind;
  x: number;
  y: number;
  z: number;
  yaw: number;
}

interface ObstaclePlacement {
  t: number;
  lateral: number;
  kind: TrackObstacleKind;
}

// Hazards are spaced away from the starting grid, bridge decks, and tunnel.
// Alternating cone gates create mild chicane lines while leaving a wide passable
// corridor; vehicle sized hazards sit at the road edge and are exposed to AI avoidance.
const COURSE_PLACEMENTS: Record<string, ObstaclePlacement[]> = {
  'harbor-circuit': [
    { t: 0.17, lateral: -4.4, kind: 'cone' },
    { t: 0.176, lateral: 4.4, kind: 'cone' },
    { t: 0.42, lateral: 5.4, kind: 'service-van' },
    { t: 0.425, lateral: 7.2, kind: 'cone' },
    { t: 0.68, lateral: -5.7, kind: 'barricade' },
    { t: 0.686, lateral: -7.3, kind: 'cone' },
    { t: 0.83, lateral: 10.8, kind: 'warning-sign' },
  ],
  'coastal-expressway': [
    { t: 0.12, lateral: 4.3, kind: 'cone' },
    { t: 0.126, lateral: -4.3, kind: 'cone' },
    { t: 0.36, lateral: -5.4, kind: 'service-van' },
    { t: 0.366, lateral: -7.2, kind: 'cone' },
    { t: 0.62, lateral: 5.6, kind: 'barricade' },
    { t: 0.626, lateral: 7.3, kind: 'cone' },
    { t: 0.81, lateral: -7.2, kind: 'tire-stack' },
    { t: 0.88, lateral: 10.8, kind: 'warning-sign' },
  ],
  'alpine-grand-tour': [
    { t: 0.35, lateral: -4.3, kind: 'cone' },
    { t: 0.356, lateral: 4.3, kind: 'cone' },
    { t: 0.51, lateral: -5.3, kind: 'service-van' },
    { t: 0.516, lateral: -7.2, kind: 'cone' },
    { t: 0.70, lateral: 7.2, kind: 'tire-stack' },
    { t: 0.62, lateral: 5.6, kind: 'barricade' },
    { t: 0.626, lateral: 7.3, kind: 'cone' },
    { t: 0.90, lateral: -10.8, kind: 'warning-sign' },
  ],
};

export function getTrackObstacles(dataset: TrackDataset): TrackObstacle[] {
  const placements = COURSE_PLACEMENTS[dataset.id] ?? [];
  return placements.map((placement, index) => {
    const sample = dataset.samples[Math.round(placement.t * dataset.samples.length) % dataset.samples.length];
    const point = sample.position.clone().addScaledVector(sample.right, placement.lateral);
    return {
      id: `${dataset.id}-hazard-${index}`,
      kind: placement.kind,
      x: point.x,
      y: point.y,
      z: point.z,
      yaw: sample.yaw,
    };
  });
}

