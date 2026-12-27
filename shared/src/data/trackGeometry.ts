import type { GameModeId } from '../types/game.js';
import { MOSCOW_CIRCUIT_CONNECTORS_BASE, MOSCOW_CIRCUIT_CONTROL_POINTS_BASE } from './moscowCircuitRoute.js';

export interface TrackPoint2D {
  x: number;
  z: number;
}

const HARBOR_CONTROL_POINTS_BASE: [number, number, number][] = [
  [0, 0, -145],
  [115, 0, -145],
  [200, 0, -110],
  [235, 0, -30],
  [210, 0, 62],
  [135, 0, 108],
  [148, 0, 184],
  [48, 0, 212],
  [-72, 0, 182],
  [-168, 0, 124],
  [-228, 0, 32],
  [-202, 0, -78],
  [-125, 0, -142],
];

const COASTAL_CONTROL_POINTS_BASE: [number, number, number][] = [
  [-20, 0, -185],
  [155, 0, -185],
  [265, 0, -125],
  [280, 0, 15],
  [220, 0, 145],
  [95, 0, 225],
  [-30, 0, 165],
  [-115, 0, 220],
  [-245, 0, 145],
  [-280, 0, 15],
  [-235, 0, -120],
  [-135, 0, -180],
];

/** New continuous world: mountain pass, forest, river bridges, farmland, then switchbacks. */
const ALPINE_GRAND_TOUR_CONTROL_POINTS_BASE: [number, number, number][] = [
  [0, 36, -340], [100, 42, -332], [205, 48, -272], [286, 43, -180],
  [326, 36, -62], [325, 30, 65], [265, 24, 184], [150, 20, 270],
  [22, 18, 312], [-105, 18, 302], [-220, 20, 236], [-300, 23, 138],
  [-333, 27, 5], [-304, 31, -125], [-230, 38, -222], [-138, 45, -286],
  [-62, 54, -325], [-25, 68, -280], [-108, 82, -244], [-72, 68, -316],
];

/** Geometry-derived OFF ROADING centerline, starting on the upper straight and travelling westbound. */
const OFF_ROADING_CONTROL_POINTS_BASE: [number, number, number][] = [
  // The GLB has a parallel green service strip near z=339 at the start. The
  // main asphalt center is z≈320 at x=0 and bends toward z≈340 by x=-100.
  // Elevations and local lateral corrections below are fitted against the
  // GLB's main asphalt band. Several spline controls otherwise sat on the
  // parallel service strip or at the edge of a road bend, displacing both the
  // road collider extraction and the generated safety corridor.
  [0, 0.1, 322], [-101, 0.184, 339], [-220, -0.07, 339], [-352, 0.981, 339],
  [-391, 0.808, 301], [-399, 1.676, 265], [-384, 2.708, 224], [-349, 8.252, 176],
  [-316, 10.373, 123], [-280, 9.937, 71], [-279, 10.447, 15], [-306, 14.328, -28],
  [-338, 21.838, -78], [-361, 20.578, -116], [-358, 20.106, -157], [-321, 25.3, -212],
  [-289, 30.879, -293], [-277, 32.225, -375], [-262, 32.765, -402], [-230, 33.878, -418],
  [-188, 36.499, -415], [-149, 40.047, -391], [-125, 43.314, -341], [-123.5, 47.404, -279.7],
  [-123, 52.154, -220.1], [-121.5, 50.345, -170], [-123, 49.076, -143.8], [-90, 45.868, -98],
  [1, 50.546, -139], [97, 59.061, -163], [200.6, 58.374, -154.4], [282.4, 55.866, -137.1],
  [362.5, 53.463, -107.7], [430, 51.555, -90], [528, 46.957, -63], [626, 41.477, 2],
  [694, 36.203, 66], [756, 29.809, 147], [755, 30.223, 157], [747, 28.962, 172],
  [734, 28.68, 184], [697, 28.567, 193], [648.3, 27.409, 181.3], [596.8, 26.319, 176.1],
  [543.8, 21.721, 142.6], [510, 19.945, 112.6], [478.3, 18.683, 84.5], [428, 13.868, 57],
  [395, 12.121, 78], [373, 11.62, 122], [340, 11.57, 164], [301, 9.216, 166],
  [281, 8.131, 151], [270, 5.78, 126], [203, 5.561, 104], [190, 4.96, 126],
  [188, 3.323, 141], [188, 2.699, 155], [189, 2.332, 220], [189, 0.904, 282],
  [171.6, 0.823, 315.9], [120, 0.147, 320], [60, 0.126, 320],
];

/** Extended Moscow route follows the mapped road network and joins its separated asphalt sections. */
const ANGEL_VALLEY_CONTROL_POINTS_BASE: [number, number, number][] = [
  [-49.788, 0.273, 6.527], [-49.405, 0.204, 4.803], [-48.810, 0.154, 2.929],
  [-48.277, 0.075, 1.234], [-47.180, 0.015, 0.281], [-45.571, -0.081, 0.372],
  [-43.585, -0.218, 1.116], [-41.607, -0.225, 1.343], [-40.361, -0.170, -0.523],
  [-38.578, -0.182, -1.620], [-36.646, -0.121, -1.704], [-34.977, -0.244, -0.645],
  [-33.624, -0.270, 0.013], [-31.717, -0.272, 0.004], [-30.596, -0.326, 0.234],
  [-29.442, -0.314, 0.367], [-28.473, -0.309, 0.296], [-27.586, -0.314, 0.591],
  [-26.465, -0.319, 0.482], [-25.462, -0.315, 0.532], [-24.717, -0.305, 0.453],
  [-23.782, -0.314, 0.288], [-23.394, -0.291, 1.099], [-23.061, -0.235, 2.182],
  [-22.179, -0.228, 2.125], [-21.409, -0.229, 2.028], [-20.333, -0.230, 1.501],
  [-19.490, -0.234, 1.825], [-19.320, -0.154, 2.706], [-18.834, -0.154, 3.633],
  [-19.798, -0.150, 4.046], [-21.039, -0.146, 4.325], [-22.061, -0.144, 4.243],
  [-22.885, -0.126, 4.751], [-23.807, -0.154, 4.920], [-24.647, -0.149, 5.214],
  [-25.649, -0.149, 5.240], [-26.624, -0.130, 5.333], [-27.514, -0.154, 5.724],
  [-28.122, -0.153, 6.366], [-28.030, -0.131, 7.850], [-28.397, -0.133, 8.856],
  [-28.534, -0.091, 9.834], [-30.170, -0.157, 10.840], [-31.700, -0.346, 11.350],
  [-33.370, -0.330, 11.500], [-34.894, -0.308, 11.858],
  [-35.738, -0.289, 11.878], [-37.136, -0.139, 12.288], [-37.937, -0.176, 12.313],
  [-39.985, -0.030, 12.030], [-42.029, -0.013, 12.157], [-43.350, 0.086, 11.981],
  [-44.695, 0.057, 11.191], [-46.418, 0.160, 9.891], [-47.618, 0.175, 8.995],
  [-49.044, 0.224, 7.653],
];

// The start/finish stays on the measured western asphalt straight.
export const ANGEL_VALLEY_START_T = 0;
export const ANGEL_VALLEY_CHECKPOINT_T = Array.from(
  { length: 8 },
  (_, index) => (ANGEL_VALLEY_START_T + index / 8) % 1,
);

export const OFF_ROADING_CHECKPOINT_T = [0, 6 / 63, 18 / 63, 28 / 63, 34 / 63, 38 / 63, 52 / 63];

// Signed lateral center offsets sampled from the main asphalt band in the
// original Tahiti GLB. Each value is measured every five route samples (about
// 30 m); material mat_tex240_45, which belongs to the adjacent service strip,
// was excluded during the geometry audit. Values are in unscaled GLB units.
const OFF_ROADING_ASPHALT_CENTER_OFFSETS_RAW = [
  2, -1, -3, 1.5, 2, 1, 1.5, 3.5, 3.5, 3.5, 0.5, 0.5, 1, 0.5, 0, 0, 0.5, 1.5, 0, 0,
  0.5, 1, 0, -2.5, 0, 4.5, 3.5, -1, -2.5, -0.5, 0, 0.5, 1, 1.5, 1, -0.5, -1.5, 0, 1, 2,
  0.5, 1, 1, 0.5, 1.5, 0.5, 1, 1, 0, 0, 0, 0, 0, 0, -0.5, 0, -0.5, -1.5, -2, -0.5,
  -1.5, 0.5, -2.5, -0.5, 0, -0.5, 0, 0.5, -2, -2, 2, 1.5, 0, 5.5, 2, -0.5, -1, -0.5, -1.5,
  -1.5, 0.5, 0.5, -1, 1, 1.5, 1.5, 1.5, 0.5, -0.5, -2, -1, -0.5, -7, -2, 2.5, 3, -5.5, -8.5, -11,
  5, 4, 3, -0.5, -0.5, 0.5, 0.5, 1.5, 0.5, 0.5, 3, 5, 2.5, 0.5, 1, 2, -3.5, -5, -1, 0.5,
  0.5, 0, -0.5, -1, 2, 5, 2.5, 0.5, 0.5, 0, -0.5, 0.5, -1, -2, -0.5, 0.5, 0, 0.5, 1.5, 0.5,
  0, -3, -2.5, 12.5, 14, -1.5, -4, -1, -0.5, -0.5, 0, 0, 0, 0, 0, 0.5, 0, 0.5, -0.5, 0,
  0.5, 0, 1, 1, 2, 2, 1.5, 1.5, 2.5,
];

function offRoadingAsphaltOffsetAt(t: number): number {
  const normalized = ((t % 1) + 1) % 1;
  const position = normalized * OFF_ROADING_ASPHALT_CENTER_OFFSETS_RAW.length;
  const lower = Math.floor(position);
  const fraction = position - lower;
  const a = OFF_ROADING_ASPHALT_CENTER_OFFSETS_RAW[lower];
  const b = OFF_ROADING_ASPHALT_CENTER_OFFSETS_RAW[(lower + 1) % OFF_ROADING_ASPHALT_CENTER_OFFSETS_RAW.length];
  return a + (b - a) * fraction;
}

/** Aligns route samples to the audited asphalt centerline while preserving elevation. */
export function alignOffRoadingSamples<T extends {
  x: number; y: number; z: number; tx: number; ty: number; tz: number; t: number;
}>(samples: T[]): T[] {
  const scale = TRACK_WORLD_SCALES['off-roading'];
  const aligned = samples.map((sample) => {
    const horizontalLength = Math.hypot(sample.tx, sample.tz) || 1;
    const rightX = -sample.tz / horizontalLength;
    const rightZ = sample.tx / horizontalLength;
    const offset = offRoadingAsphaltOffsetAt(sample.t) * scale;
    return { ...sample, x: sample.x + rightX * offset, z: sample.z + rightZ * offset };
  });

  // Recalculate headings from the aligned positions so AI steering, car yaw,
  // barriers, checkpoints, and multiplayer validation share the corrected path.
  for (let i = 0; i < aligned.length; i++) {
    const before = aligned[(i - 1 + aligned.length) % aligned.length];
    const after = aligned[(i + 1) % aligned.length];
    const dx = after.x - before.x;
    const dy = after.y - before.y;
    const dz = after.z - before.z;
    const length = Math.hypot(dx, dy, dz) || 1;
    aligned[i] = { ...aligned[i], tx: dx / length, ty: dy / length, tz: dz / length };
  }
  return aligned;
}

export function sampleTrackPointsAtT<T extends { x: number; y: number; z: number }>(samples: T[], t: number) {
  const normalized = ((t % 1) + 1) % 1;
  const position = normalized * samples.length;
  const lower = Math.floor(position) % samples.length;
  const fraction = position - Math.floor(position);
  const a = samples[lower];
  const b = samples[(lower + 1) % samples.length];
  return {
    x: a.x + (b.x - a.x) * fraction,
    y: a.y + (b.y - a.y) * fraction,
    z: a.z + (b.z - a.z) * fraction,
  };
}

export const TRACK_LAP_LENGTH_METERS = 5000;
export const TRACK_SAMPLE_COUNT = 840;
export const TRACK_WORLD_SCALES = {
  'harbor-circuit': 3.672089489536093,
  'coastal-expressway': 3.0157128648845566,
  'alpine-grand-tour': 2.1497942561487124,
  'off-roading': 1.3376106421049139,
  'moscow-circuit': 30,
  'angel-valley': 20,
} as const;

function scaleTrackPoints(points: [number, number, number][], scale: number): [number, number, number][] {
  return points.map(([x, y, z]) => [x * scale, y * scale, z * scale]);
}

// These shared control points are the actual five-kilometer routes used by both
// the Three.js client and authoritative multiplayer checkpoint validation.
export const HARBOR_CONTROL_POINTS = scaleTrackPoints(HARBOR_CONTROL_POINTS_BASE, TRACK_WORLD_SCALES['harbor-circuit']);
export const COASTAL_CONTROL_POINTS = scaleTrackPoints(COASTAL_CONTROL_POINTS_BASE, TRACK_WORLD_SCALES['coastal-expressway']);
export const ALPINE_GRAND_TOUR_CONTROL_POINTS = scaleTrackPoints(ALPINE_GRAND_TOUR_CONTROL_POINTS_BASE, TRACK_WORLD_SCALES['alpine-grand-tour']);
export const OFF_ROADING_CONTROL_POINTS = scaleTrackPoints(OFF_ROADING_CONTROL_POINTS_BASE, TRACK_WORLD_SCALES['off-roading']);
export const MOSCOW_CIRCUIT_CONTROL_POINTS = scaleTrackPoints(MOSCOW_CIRCUIT_CONTROL_POINTS_BASE, TRACK_WORLD_SCALES['moscow-circuit']);
export const MOSCOW_CIRCUIT_CONNECTORS = MOSCOW_CIRCUIT_CONNECTORS_BASE.map((connector) =>
  scaleTrackPoints(connector, TRACK_WORLD_SCALES['moscow-circuit']) as [[number, number, number], [number, number, number]],
);
export const ANGEL_VALLEY_CONTROL_POINTS = scaleTrackPoints(ANGEL_VALLEY_CONTROL_POINTS_BASE, TRACK_WORLD_SCALES['angel-valley']);

export const MULTIPLAYER_DRAG_DISTANCE_METERS = 380;

/**
 * Lightweight Catmull-Rom evaluator shared by client & Node.js server so the server
 * can validate checkpoints, starting grid slots, and progress without Three.js.
 */
function catmullRom1D(p0: number, p1: number, p2: number, p3: number, t: number): number {
  const t2 = t * t;
  const t3 = t2 * t;
  return (
    0.5 *
    (2 * p1 +
      (-p0 + p2) * t +
      (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 +
      (-p0 + 3 * p1 - 3 * p2 + p3) * t3)
  );
}

function catmullRomDerivative1D(p0: number, p1: number, p2: number, p3: number, t: number): number {
  const t2 = t * t;
  return 0.5 * (
    (-p0 + p2) +
    2 * (2 * p0 - 5 * p1 + 4 * p2 - p3) * t +
    3 * (-p0 + 3 * p1 - 3 * p2 + p3) * t2
  );
}

export function evaluateClosedTrackPosition(
  controlPoints: [number, number, number][],
  u: number
): { x: number; y: number; z: number } {
  const n = controlPoints.length;
  const normalized = ((u % 1) + 1) % 1;
  const scaled = normalized * n;
  const seg = Math.floor(scaled) % n;
  const localT = scaled - Math.floor(scaled);
  const p0 = controlPoints[(seg - 1 + n) % n];
  const p1 = controlPoints[seg];
  const p2 = controlPoints[(seg + 1) % n];
  const p3 = controlPoints[(seg + 2) % n];
  return {
    x: catmullRom1D(p0[0], p1[0], p2[0], p3[0], localT),
    y: catmullRom1D(p0[1], p1[1], p2[1], p3[1], localT),
    z: catmullRom1D(p0[2], p1[2], p2[2], p3[2], localT),
  };
}

export function sampleClosedTrack(
  controlPoints: [number, number, number][],
  numSamples = TRACK_SAMPLE_COUNT
): { x: number; y: number; z: number; tx: number; ty: number; tz: number; t: number }[] {
  const n = controlPoints.length;
  const result: { x: number; y: number; z: number; tx: number; ty: number; tz: number; t: number }[] = [];

  for (let i = 0; i < numSamples; i++) {
    const u = i / numSamples;
    const scaled = u * n;
    const seg = Math.floor(scaled) % n;
    const localT = scaled - Math.floor(scaled);

    const p0 = controlPoints[(seg - 1 + n) % n];
    const p1 = controlPoints[seg];
    const p2 = controlPoints[(seg + 1) % n];
    const p3 = controlPoints[(seg + 2) % n];

    const x = catmullRom1D(p0[0], p1[0], p2[0], p3[0], localT);
    const z = catmullRom1D(p0[2], p1[2], p2[2], p3[2], localT);
    const y = catmullRom1D(p0[1], p1[1], p2[1], p3[1], localT);

    const dx = catmullRomDerivative1D(p0[0], p1[0], p2[0], p3[0], localT);
    const dy = catmullRomDerivative1D(p0[1], p1[1], p2[1], p3[1], localT);
    const dz = catmullRomDerivative1D(p0[2], p1[2], p2[2], p3[2], localT);
    const len = Math.hypot(dx, dy, dz) || 1;

    result.push({ x, y, z, tx: dx / len, ty: dy / len, tz: dz / len, t: u });
  }

  return result;
}

export function getServerTrackData(trackId: string): {
  samples: { x: number; y: number; z: number; tx: number; ty: number; tz: number; t: number }[];
  checkpoints: { index: number; x: number; y: number; z: number }[];
} {
  const pts = trackId === 'alpine-grand-tour'
    ? ALPINE_GRAND_TOUR_CONTROL_POINTS
    : trackId === 'coastal-expressway'
      ? COASTAL_CONTROL_POINTS
      : trackId === 'off-roading'
        ? OFF_ROADING_CONTROL_POINTS
        : trackId === 'moscow-circuit'
          ? MOSCOW_CIRCUIT_CONTROL_POINTS
          : trackId === 'angel-valley'
            ? ANGEL_VALLEY_CONTROL_POINTS
            : HARBOR_CONTROL_POINTS;
  const rawSamples = sampleClosedTrack(pts, TRACK_SAMPLE_COUNT);
  const samples = trackId === 'off-roading' ? alignOffRoadingSamples(rawSamples) : rawSamples;
  const checkpointTs = trackId === 'off-roading'
    ? OFF_ROADING_CHECKPOINT_T
    : trackId === 'angel-valley'
      ? ANGEL_VALLEY_CHECKPOINT_T
    : Array.from({ length: 8 }, (_, idx) => idx / 8);
  const checkpoints = checkpointTs.map((t, index) => ({
    index,
    ...(trackId === 'off-roading' || trackId === 'angel-valley'
      ? sampleTrackPointsAtT(samples, t)
      : evaluateClosedTrackPosition(pts, t)),
  }));
  return { samples, checkpoints };
}

export function getSharedStartingGridSlot(
  slotIndex: number,
  modeId: GameModeId,
  trackId: string
): { x: number; y: number; z: number; yaw: number } {
  const { samples } = getServerTrackData(trackId);
  const n = samples.length;

  if (modeId === 'drag') {
    const idx = Math.floor(0.992 * n) % n;
    const s = samples[idx];
    const horizontalLen = Math.hypot(s.tx, s.tz) || 1;
    const rx = -s.tz / horizontalLen;
    const rz = s.tx / horizontalLen;
    const col = slotIndex % 2;
    const row = Math.floor(slotIndex / 2);
    const lat = (col === 0 ? -3.4 : 3.4) + row * 0.2;
    const back = row * 7;
    return {
      x: s.x + rx * lat - s.tx * back,
      y: s.y + 0.12,
      z: s.z + rz * lat - s.tz * back,
      yaw: Math.atan2(s.tx, s.tz),
    };
  }

  const row = trackId === 'moscow-circuit' ? slotIndex : Math.floor(slotIndex / 2);
  const col = trackId === 'moscow-circuit' ? 0 : slotIndex % 2;
  const lapLength = trackId === 'moscow-circuit' || trackId === 'angel-valley'
    ? Math.round(samples.reduce((length, sample, index) => {
        const next = samples[(index + 1) % samples.length];
        return length + Math.hypot(next.x - sample.x, next.y - sample.y, next.z - sample.z);
      }, 0))
    : TRACK_LAP_LENGTH_METERS;
  const rowSpacing = trackId === 'moscow-circuit' ? 7 : trackId === 'angel-valley' ? 5 : 12;
  const startT = trackId === 'angel-valley' ? ANGEL_VALLEY_START_T : trackId === 'moscow-circuit' ? 0 : 0.992;
  const t = (startT - row * (rowSpacing / lapLength) + 1) % 1;
  const idx = Math.floor(t * n) % n;
  let s = samples[idx];
  if (trackId === 'angel-valley' || trackId === 'moscow-circuit') {
    // Place each grid row by route distance rather than spline parameter. The
    // GLB's road sections have uneven lengths, so a fixed t offset can land a
    // rear row beyond a bend or on the neighboring terrain.
    let remaining = row * rowSpacing;
    let currentIndex = Math.floor(startT * n) % n;
    while (remaining > 0) {
      const previousIndex = (currentIndex - 1 + n) % n;
      const current = samples[currentIndex];
      const previous = samples[previousIndex];
      const segmentLength = Math.hypot(current.x - previous.x, current.y - previous.y, current.z - previous.z);
      if (segmentLength >= remaining) {
        const blend = remaining / Math.max(segmentLength, 1e-6);
        s = {
          x: current.x + (previous.x - current.x) * blend,
          y: current.y + (previous.y - current.y) * blend,
          z: current.z + (previous.z - current.z) * blend,
          tx: current.tx + (previous.tx - current.tx) * blend,
          ty: current.ty + (previous.ty - current.ty) * blend,
          tz: current.tz + (previous.tz - current.tz) * blend,
          t: current.t + (previous.t - current.t) * blend,
        };
        break;
      }
      remaining -= segmentLength;
      currentIndex = previousIndex;
    }
  }
  const horizontalLen = Math.hypot(s.tx, s.tz) || 1;
  const rx = -s.tz / horizontalLen;
  const rz = s.tx / horizontalLen;
  const lateral = trackId === 'moscow-circuit' ? 0 : trackId === 'angel-valley' ? (col === 0 ? -1.05 : 1.05) : (col === 0 ? -3.6 : 3.6);

  return {
    x: s.x + rx * lateral,
    y: s.y + 0.12,
    z: s.z + rz * lateral,
    yaw: Math.atan2(s.tx, s.tz),
  };
}
