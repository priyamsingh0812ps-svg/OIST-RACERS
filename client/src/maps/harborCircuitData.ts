import * as THREE from 'three';
import {
  ALPINE_GRAND_TOUR_CONTROL_POINTS,
  COASTAL_CONTROL_POINTS,
  HARBOR_CONTROL_POINTS,
  MOSCOW_CIRCUIT_CONTROL_POINTS,
  ANGEL_VALLEY_CONTROL_POINTS,
  ANGEL_VALLEY_CHECKPOINT_T,
  ANGEL_VALLEY_START_T,
  OFF_ROADING_CONTROL_POINTS,
  OFF_ROADING_CHECKPOINT_T,
  TRACK_WORLD_SCALES,
  TRACK_SAMPLE_COUNT,
  alignOffRoadingSamples,
  sampleClosedTrack,
} from '@oist-racers/shared';

export const ROAD_WIDTH = 18;
export const HALF_ROAD_WIDTH = ROAD_WIDTH / 2;
export const BARRIER_OFFSET = 9.75;
export const LIGHT_OFFSET = 10.85;
export const TRACK_SAMPLES = TRACK_SAMPLE_COUNT;
export const CHECKPOINT_COUNT = 8;

export interface TrackSample {
  t: number;
  position: THREE.Vector3;
  tangent: THREE.Vector3;
  right: THREE.Vector3;
  yaw: number;
  curvature: number;
}

export interface CheckpointMarkerData {
  index: number;
  t: number;
  position: THREE.Vector3;
  yaw: number;
  isStartFinish: boolean;
}

export interface SceneryProp {
  x: number;
  y: number;
  z: number;
  scaleX: number;
  scaleY: number;
  scaleZ: number;
  yaw: number;
  colorHex: string;
}

export interface TrackTheme {
  skyColor: string;
  fogColor: string;
  horizonColor: string;
  neonAccent: string;
  zenithColor: string;
  groundColor: string;
  mountainLow: string;
  mountainHigh: string;
  sunColor: string;
  hemiSky: string;
  hemiGround: string;
  fogNear: number;
  fogFar: number;
}

export interface TrackDataset {
  id: string;
  theme: TrackTheme;
  curve: THREE.CatmullRomCurve3;
  totalLengthMeters: number;
  worldScale: number;
  /** Measured half-width of this authored route in game world units. */
  roadHalfWidth?: number;
  samples: TrackSample[];
  checkpoints: CheckpointMarkerData[];
  buildings: SceneryProp[];
  trees: SceneryProp[];
  minimapPoints: { x: number; y: number }[];
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number; span: number };
  startTransform: { position: [number, number, number]; yaw: number };
}

function seededRandom(seed: number): () => number {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

function buildDataset(
  id: string,
  controlPoints: [number, number, number][],
  seed: number,
  theme: TrackTheme,
  worldScale: number,
  checkpointTs?: number[],
  roadHalfWidth?: number,
): TrackDataset {
  const hasElevation = id === 'alpine-grand-tour' || id === 'off-roading' || id === 'moscow-circuit' || id === 'angel-valley';
  const vectors = controlPoints.map(([x, y, z]) => new THREE.Vector3(x, y, z));
  const curve = new THREE.CatmullRomCurve3(vectors, true, 'catmullrom', 0.5);
  if (id === 'off-roading') curve.arcLengthDivisions = TRACK_SAMPLES;
  // Shared server sampling uses the Catmull-Rom parameter directly. Using
  // Three's arc-length remapping here shifted flat-track checkpoints by 180m+.
  const pointAt = (t: number) => curve.getPoint(t);
  const tangentAt = (t: number) => curve.getTangent(t);
  let totalLengthMeters = Math.round(curve.getLength());

  const samples: TrackSample[] = [];
  for (let i = 0; i < TRACK_SAMPLES; i++) {
    const t = i / TRACK_SAMPLES;
    const position = pointAt(t);
    const tangent = tangentAt(t);
    if (!hasElevation) tangent.setY(0);
    tangent.normalize();
    const right = new THREE.Vector3(-tangent.z, 0, tangent.x).normalize();
    const yaw = Math.atan2(tangent.x, tangent.z);

    const tPrev = (i - 1 + TRACK_SAMPLES) % TRACK_SAMPLES;
    const tNext = (i + 1) % TRACK_SAMPLES;
    const tanA = tangentAt(tPrev / TRACK_SAMPLES).setY(0).normalize();
    const tanB = tangentAt(tNext / TRACK_SAMPLES).setY(0).normalize();
    const curvature = tanA.angleTo(tanB);

    samples.push({ t, position, tangent, right, yaw, curvature });
  }

  if (id === 'angel-valley') {
    totalLengthMeters = Math.round(samples.reduce((length, sample, i) =>
      length + sample.position.distanceTo(samples[(i + 1) % samples.length].position), 0
    ));
  }

  if (id === 'off-roading') {
    const aligned = alignOffRoadingSamples(sampleClosedTrack(controlPoints, TRACK_SAMPLES));
    for (let i = 0; i < samples.length; i++) {
      const sample = samples[i];
      const corrected = aligned[i];
      sample.position.set(corrected.x, corrected.y, corrected.z);
      sample.tangent.set(corrected.tx, corrected.ty, corrected.tz);
      sample.right.set(-corrected.tz, 0, corrected.tx).setY(0).normalize();
      sample.yaw = Math.atan2(corrected.tx, corrected.tz);
      const next = aligned[(i + 1) % aligned.length];
      const dot = THREE.MathUtils.clamp(
        corrected.tx * next.tx + corrected.ty * next.ty + corrected.tz * next.tz,
        -1,
        1,
      );
      sample.curvature = Math.acos(dot);
    }
    totalLengthMeters = Math.round(samples.reduce((length, sample, i) =>
      length + sample.position.distanceTo(samples[(i + 1) % samples.length].position), 0
    ));
  }

  const alignedPointAt = (t: number) => {
    const wrapped = ((t % 1) + 1) % 1;
    const index = wrapped * samples.length;
    const lower = Math.floor(index) % samples.length;
    return samples[lower].position.clone().lerp(samples[(lower + 1) % samples.length].position, index - Math.floor(index));
  };
  const alignedTangentAt = (t: number) => {
    const wrapped = ((t % 1) + 1) % 1;
    const index = wrapped * samples.length;
    const lower = Math.floor(index) % samples.length;
    return samples[lower].tangent.clone().lerp(samples[(lower + 1) % samples.length].tangent, index - Math.floor(index)).normalize();
  };

  const checkpoints: CheckpointMarkerData[] = [];
  const checkpointPositions = checkpointTs ?? Array.from({ length: CHECKPOINT_COUNT }, (_, i) => i / CHECKPOINT_COUNT);
  for (let i = 0; i < checkpointPositions.length; i++) {
    const t = checkpointPositions[i];
    const pos = id === 'off-roading' || id === 'angel-valley' ? alignedPointAt(t) : pointAt(t);
    const tan = id === 'off-roading' || id === 'angel-valley'
      ? alignedTangentAt(t).setY(0).normalize()
      : tangentAt(t).setY(0).normalize();
    checkpoints.push({
      index: i,
      t,
      position: pos,
      yaw: Math.atan2(tan.x, tan.z),
      isStartFinish: i === 0,
    });
  }

  const distToRoad = (x: number, z: number): number => {
    let minSq = Infinity;
    for (let i = 0; i < samples.length; i += 2) {
      const dx = x - samples[i].position.x;
      const dz = z - samples[i].position.z;
      const dSq = dx * dx + dz * dz;
      if (dSq < minSq) minSq = dSq;
    }
    return Math.sqrt(minSq);
  };

  const rand = seededRandom(seed);

  const buildingPalette = ['#243044', '#2c3b55', '#334155', '#2a3f6a', '#3b3270'];
  const buildings: SceneryProp[] = [];
  let attempts = 0;
  while (!hasElevation && buildings.length < 105 && attempts < 1400) {
    attempts++;
    const angle = rand() * Math.PI * 2;
    const radius = (55 + rand() * 270) * worldScale;
    const x = Math.cos(angle) * radius * 1.15;
    const z = Math.sin(angle) * radius * 0.95;

    if (distToRoad(x, z) < 27) continue;
    if (x > 20 * worldScale && x < 145 * worldScale && z > -75 * worldScale && z < 45 * worldScale) continue;

    const isSkyscraper = x > -60 && x < 180 && z > 20 && z < 280 ? rand() > 0.45 : rand() > 0.72;
    const w = 10 + rand() * 14;
    const d = 10 + rand() * 14;
    const h = isSkyscraper ? 32 + rand() * 58 : 10 + rand() * 22;

    buildings.push({
      x,
      y: h / 2,
      z,
      scaleX: w,
      scaleY: h,
      scaleZ: d,
      yaw: (Math.floor(rand() * 4) * Math.PI) / 2,
      colorHex: buildingPalette[Math.floor(rand() * buildingPalette.length)],
    });
  }

  const treePalette = ['#0f766e', '#047857', '#15803d', '#0d9488'];
  const trees: SceneryProp[] = [];
  attempts = 0;
  while (!hasElevation && trees.length < 170 && attempts < 2200) {
    attempts++;
    const sample = samples[Math.floor(rand() * samples.length)];
    const side = rand() > 0.5 ? 1 : -1;
    const offset = 14.5 + rand() * 26;
    const x = sample.position.x + sample.right.x * side * offset + (rand() - 0.5) * 4;
    const z = sample.position.z + sample.right.z * side * offset + (rand() - 0.5) * 4;

    if (distToRoad(x, z) < 14.5) continue;
    if (buildings.some((b) => Math.hypot(b.x - x, b.z - z) < 13)) continue;

    const scale = 0.8 + rand() * 0.85;
    trees.push({
      x,
      y: 0,
      z,
      scaleX: scale,
      scaleY: scale * (0.9 + rand() * 0.4),
      scaleZ: scale,
      yaw: rand() * Math.PI * 2,
      colorHex: treePalette[Math.floor(rand() * treePalette.length)],
    });
  }

  let minX = Infinity,
    maxX = -Infinity,
    minZ = Infinity,
    maxZ = -Infinity;
  for (const s of samples) {
    if (s.position.x < minX) minX = s.position.x;
    if (s.position.x > maxX) maxX = s.position.x;
    if (s.position.z < minZ) minZ = s.position.z;
    if (s.position.z > maxZ) maxZ = s.position.z;
  }
  const span = Math.max(maxX - minX, maxZ - minZ) || 1;
  const minimapPoints = samples
    .filter((_, idx) => idx % 4 === 0)
    .map((s) => ({
      x: 10 + ((s.position.x - minX) / span) * 80,
      y: 10 + ((s.position.z - minZ) / span) * 80,
    }));

  const startTransformT = id === 'angel-valley' ? ANGEL_VALLEY_START_T : 0.985;
  const startPos = id === 'off-roading' || id === 'angel-valley' ? alignedPointAt(startTransformT) : pointAt(startTransformT);
  const startTan = id === 'off-roading' || id === 'angel-valley' ? alignedTangentAt(startTransformT) : tangentAt(startTransformT);
  if (!hasElevation) startTan.setY(0);
  startTan.normalize();

  return {
    id,
    theme,
    curve,
    totalLengthMeters,
    worldScale,
    roadHalfWidth,
    samples,
    checkpoints,
    buildings,
    trees,
    minimapPoints,
    bounds: { minX, maxX, minZ, maxZ, span },
    startTransform: {
      position: [startPos.x, startPos.y, startPos.z],
      yaw: Math.atan2(startTan.x, startTan.z),
    },
  };
}

export const HARBOR_CIRCUIT: TrackDataset = buildDataset(
  'harbor-circuit',
  HARBOR_CONTROL_POINTS,
  4207,
  {
    skyColor: '#2a62a8',
    fogColor: '#7ea0c8',
    horizonColor: '#9ecbff',
    neonAccent: '#00d8ff',
    zenithColor: '#1a4f96',
    groundColor: '#3a5c48',
    mountainLow: '#3a5278',
    mountainHigh: '#8aa4c4',
    sunColor: '#f3f7ff',
    hemiSky: '#c5e4ff',
    hemiGround: '#4a5c52',
    fogNear: 240,
    fogFar: 980,
  },
  TRACK_WORLD_SCALES['harbor-circuit']
);

export const COASTAL_EXPRESSWAY: TrackDataset = buildDataset(
  'coastal-expressway',
  COASTAL_CONTROL_POINTS,
  8913,
  {
    skyColor: '#f0a05a',
    fogColor: '#e8a070',
    horizonColor: '#ff8a3c',
    neonAccent: '#a855f7',
    zenithColor: '#4d6eb8',
    groundColor: '#5a6844',
    mountainLow: '#7a5648',
    mountainHigh: '#e0a888',
    sunColor: '#ffc58a',
    hemiSky: '#ffc8a0',
    hemiGround: '#4a3428',
    fogNear: 190,
    fogFar: 920,
  },
  TRACK_WORLD_SCALES['coastal-expressway']
);

export const ALPINE_GRAND_TOUR: TrackDataset = buildDataset(
  'alpine-grand-tour',
  ALPINE_GRAND_TOUR_CONTROL_POINTS,
  23017,
  {
    skyColor: '#87b7de',
    fogColor: '#a9c8d9',
    horizonColor: '#c9e2ef',
    neonAccent: '#dbeafe',
    zenithColor: '#4d8fc0',
    groundColor: '#53684d',
    mountainLow: '#53645e',
    mountainHigh: '#c6d0c9',
    sunColor: '#fff2d8',
    hemiSky: '#d4eaff',
    hemiGround: '#526148',
    fogNear: 280,
    fogFar: 1500,
  },
  TRACK_WORLD_SCALES['alpine-grand-tour']
);

export const OFF_ROADING: TrackDataset = buildDataset(
  'off-roading',
  OFF_ROADING_CONTROL_POINTS,
  71429,
  {
    skyColor: '#91a9b2',
    fogColor: '#b4b7a7',
    horizonColor: '#d3ceae',
    neonAccent: '#e8cd8a',
    zenithColor: '#708c91',
    groundColor: '#69705b',
    mountainLow: '#596255',
    mountainHigh: '#8c8874',
    sunColor: '#fff1ce',
    hemiSky: '#dce7d7',
    hemiGround: '#494b3c',
    fogNear: 500,
    fogFar: 1700,
  },
  TRACK_WORLD_SCALES['off-roading'],
  OFF_ROADING_CHECKPOINT_T
);

export const MOSCOW_CIRCUIT: TrackDataset = buildDataset(
  'moscow-circuit',
  MOSCOW_CIRCUIT_CONTROL_POINTS,
  19473,
  {
    skyColor: '#91a6b2', fogColor: '#b8c0c2', horizonColor: '#e4e3df', neonAccent: '#73c9ff',
    zenithColor: '#526875', groundColor: '#808584', mountainLow: '#747877', mountainHigh: '#bfc2bf',
    sunColor: '#fff1d8', hemiSky: '#dce8ef', hemiGround: '#4e5557', fogNear: 120, fogFar: 650,
  },
  TRACK_WORLD_SCALES['moscow-circuit'],
  undefined,
  4.5,
);

export const ANGEL_VALLEY: TrackDataset = buildDataset(
  'angel-valley',
  ANGEL_VALLEY_CONTROL_POINTS,
  69821,
  {
    skyColor: '#8fb0c7', fogColor: '#b4c7cd', horizonColor: '#d6dedb', neonAccent: '#f2bc72',
    zenithColor: '#476078', groundColor: '#485347', mountainLow: '#3f4c43', mountainHigh: '#a0a08b',
    sunColor: '#ffe1b2', hemiSky: '#d4e5ec', hemiGround: '#373b37', fogNear: 250, fogFar: 1200,
  },
  TRACK_WORLD_SCALES['angel-valley'],
  ANGEL_VALLEY_CHECKPOINT_T,
  3.4,
);

export function getTrackDataset(trackId: string): TrackDataset {
  if (trackId === 'moscow-circuit') return MOSCOW_CIRCUIT;
  if (trackId === 'angel-valley') return ANGEL_VALLEY;
  if (trackId === 'off-roading') return OFF_ROADING;
  if (trackId === 'alpine-grand-tour') return ALPINE_GRAND_TOUR;
  if (trackId === 'coastal-expressway') return COASTAL_EXPRESSWAY;
  return HARBOR_CIRCUIT;
}

export function findNearestTrackPoint(
  x: number,
  z: number,
  dataset: TrackDataset = HARBOR_CIRCUIT,
  hintIndex?: number,
  searchWindow = 48
): {
  sampleIndex: number;
  sample: TrackSample;
  distance: number;
  signedLateral: number;
} {
  const { samples } = dataset;
  let bestIdx = 0;
  let bestDistSq = Infinity;

  const start = hintIndex === undefined ? 0 : -searchWindow;
  const end = hintIndex === undefined ? samples.length - 1 : searchWindow;
  for (let offset = start; offset <= end; offset++) {
    const i = hintIndex === undefined
      ? offset
      : (hintIndex + offset + samples.length) % samples.length;
    const dx = x - samples[i].position.x;
    const dz = z - samples[i].position.z;
    const dSq = dx * dx + dz * dz;
    if (dSq < bestDistSq) {
      bestDistSq = dSq;
      bestIdx = i;
    }
  }

  const sample = samples[bestIdx];
  const dx = x - sample.position.x;
  const dz = z - sample.position.z;
  const signedLateral = dx * sample.right.x + dz * sample.right.z;

  return {
    sampleIndex: bestIdx,
    sample,
    distance: Math.sqrt(bestDistSq),
    signedLateral,
  };
}

export function worldToMinimap(
  x: number,
  z: number,
  dataset: TrackDataset = HARBOR_CIRCUIT
): { x: number; y: number } {
  const { minX, minZ, span } = dataset.bounds;
  return {
    x: 10 + ((x - minX) / span) * 80,
    y: 10 + ((z - minZ) / span) * 80,
  };
}
