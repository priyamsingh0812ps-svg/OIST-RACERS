import type { TrackDataset } from '../maps/harborCircuitData';

const SAMPLES_PER_SECTION = 6;
const VEHICLE_GROUP = 1 << 15;
const plans = new WeakMap<TrackDataset, MoscowRoadLayerPlan>();

export interface MoscowRoadLayerPlan {
  colors: number[];
  sectionSize: number;
  sectionCount: number;
}

/** Give nearby, nonconsecutive parts of the circuit separate collision groups.
 * The GLB contains adjacent roads at different elevations. A car should
 * collide with the part it is driving on and its immediate route neighbors.
 */
export function getMoscowRoadLayerPlan(dataset: TrackDataset): MoscowRoadLayerPlan {
  const cached = plans.get(dataset);
  if (cached) return cached;
  const samples = dataset.samples;
  const count = Math.ceil(samples.length / SAMPLES_PER_SECTION);
  const neighbors = Array.from({ length: count }, () => new Set<number>());
  const link = (a: number, b: number) => {
    if (a !== b) { neighbors[a].add(b); neighbors[b].add(a); }
  };
  for (let i = 0; i < samples.length; i++) for (let j = i + 1; j < samples.length; j++) {
    const a = Math.floor(i / SAMPLES_PER_SECTION);
    const b = Math.floor(j / SAMPLES_PER_SECTION);
    const separation = Math.min((a - b + count) % count, (b - a + count) % count);
    if (separation <= 1) continue;
    const p = samples[i].position, q = samples[j].position;
    if ((p.x - q.x) ** 2 + (p.z - q.z) ** 2 > 12 ** 2) continue;
    for (const near of [(a + count - 1) % count, a, (a + 1) % count]) if (near !== b) link(near, b);
    for (const near of [(b + count - 1) % count, b, (b + 1) % count]) if (near !== a) link(near, a);
  }
  const colors = Array<number>(count).fill(-1);
  const order = Array.from({ length: count }, (_, i) => i).sort((a, b) => neighbors[b].size - neighbors[a].size);
  for (const section of order) {
    const used = new Set(Array.from(neighbors[section], (other) => colors[other]));
    let color = 0;
    while (used.has(color)) color++;
    if (color >= 15) throw new Error('Moscow road requires more collision groups than Rapier supports');
    colors[section] = color;
  }
  const plan = { colors, sectionSize: SAMPLES_PER_SECTION, sectionCount: count };
  plans.set(dataset, plan);
  return plan;
}

export function moscowRoadSectionColor(plan: MoscowRoadLayerPlan, sampleIndex: number) {
  return plan.colors[Math.floor(sampleIndex / plan.sectionSize) % plan.sectionCount];
}

export function moscowRoadColliderGroups(color: number) {
  return (((1 << color) << 16) | 0xffff) >>> 0;
}

export function moscowVehicleCollisionGroups(plan: MoscowRoadLayerPlan, sampleIndex: number) {
  const section = Math.floor(sampleIndex / plan.sectionSize) % plan.sectionCount;
  const mask = [section, (section + 1) % plan.sectionCount, (section + plan.sectionCount - 1) % plan.sectionCount]
    .reduce((bits, index) => bits | (1 << plan.colors[index]), VEHICLE_GROUP);
  return ((VEHICLE_GROUP << 16) | mask) >>> 0;
}
