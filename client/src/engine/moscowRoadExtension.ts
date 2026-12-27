import * as THREE from 'three';
import type { TrackDataset } from '../maps/harborCircuitData';
import { getMoscowRoadLayerPlan, moscowRoadSectionColor } from './moscowRoadLayers';

export interface MoscowRoadExtensionGeometry {
  geometry: THREE.BufferGeometry;
  positions: Float32Array;
  indices: Uint32Array;
  collisionLayers: Array<{ color: number; positions: Float32Array; indices: Uint32Array }>;
}

/** Pave the Moscow route and its shoulders. */
export function createMoscowRoadExtensionGeometry(
  dataset: TrackDataset, roadSurfaceHeights: ArrayLike<number>,
  originalHalfWidth = 2.45, expandedHalfWidth = 4.5, roadSurfaceCoverage?: ArrayLike<number>,
): MoscowRoadExtensionGeometry {
  const positions: number[] = [], uvs: number[] = [], indices: number[] = [];
  const plan = getMoscowRoadLayerPlan(dataset);
  const layerIndices = Array.from({ length: 15 }, () => [] as number[]);
  const samples = dataset.samples;
  let layer = 0, distance = 0;
  function vertex(x: number, y: number, z: number, u: number, v: number) {
    const index = positions.length / 3;
    positions.push(x, y, z); uvs.push(u, v); return index;
  }
  function triangle(a: number, b: number, c: number) {
    const ai = a * 3, bi = b * 3, ci = c * 3;
    const normalY = (positions[bi + 2] - positions[ai + 2]) * (positions[ci] - positions[ai]) -
      (positions[bi] - positions[ai]) * (positions[ci + 2] - positions[ai + 2]);
    if (Math.abs(normalY) < 1e-8) return;
    const face = normalY > 0 ? [a, b, c] : [a, c, b];
    indices.push(...face); layerIndices[layer].push(...face);
  }
  function height(i: number, lateral: number) {
    const under = roadSurfaceCoverage?.[i] ? 0.12 * Math.max(0, 1 - Math.abs(lateral) / originalHalfWidth) : 0;
    return (roadSurfaceHeights[i] ?? samples[i].position.y) + 0.018 - under;
  }
  const normals = samples.map((s, i) => {
    const next = samples[(i + 1) % samples.length].position;
    const dx = next.x - s.position.x, dz = next.z - s.position.z;
    const length = Math.hypot(dx, dz) || 1;
    return { x: -dz / length, z: dx / length, length };
  });
  const ranges: Array<[number, number]> = [[-expandedHalfWidth, -originalHalfWidth], [originalHalfWidth, expandedHalfWidth]];
  if (roadSurfaceCoverage) ranges.push([-originalHalfWidth, 0], [0, originalHalfWidth]);
  for (let i = 0; i < samples.length; i++) {
    layer = moscowRoadSectionColor(plan, i);
    const next = (i + 1) % samples.length, a = samples[i].position, b = samples[next].position, normal = normals[i];
    const ox = normal.z * 0.03, oz = -normal.x * 0.03;
    for (const [inner, outer] of ranges) {
      const v0 = vertex(a.x - ox + normal.x * inner, height(i, inner), a.z - oz + normal.z * inner, distance / 8, 0);
      const v1 = vertex(a.x - ox + normal.x * outer, height(i, outer), a.z - oz + normal.z * outer, distance / 8, 1);
      const v2 = vertex(b.x + ox + normal.x * inner, height(next, inner), b.z + oz + normal.z * inner, (distance + normal.length) / 8, 0);
      const v3 = vertex(b.x + ox + normal.x * outer, height(next, outer), b.z + oz + normal.z * outer, (distance + normal.length) / 8, 1);
      triangle(v0, v1, v2); triangle(v1, v3, v2);
    }
    const previous = normals[(i + samples.length - 1) % samples.length];
    const angle = Math.atan2(previous.x * normal.z - previous.z * normal.x, previous.x * normal.x + previous.z * normal.z);
    const steps = Math.ceil(Math.abs(angle) / (Math.PI / 12));
    if (steps > 0 && Math.abs(angle) > 1e-5) {
      const start = Math.atan2(previous.z, previous.x);
      // Only the outside of a bend needs a fan. The inside already overlaps
      // the neighboring strips; a fan there can cross the lane on a ramp.
      for (const [inner, outer] of ranges.filter(([a, b]) => (a + b) * angle < 0)) for (let step = 0; step < steps; step++) {
        const t0 = start + angle * step / steps, t1 = start + angle * (step + 1) / steps;
        const v0 = vertex(a.x + Math.cos(t0) * inner, height(i, inner), a.z + Math.sin(t0) * inner, distance / 8, 0);
        const v1 = vertex(a.x + Math.cos(t0) * outer, height(i, outer), a.z + Math.sin(t0) * outer, distance / 8, 1);
        const v2 = vertex(a.x + Math.cos(t1) * inner, height(i, inner), a.z + Math.sin(t1) * inner, distance / 8, 0);
        const v3 = vertex(a.x + Math.cos(t1) * outer, height(i, outer), a.z + Math.sin(t1) * outer, distance / 8, 1);
        triangle(v0, v1, v2); triangle(v1, v3, v2);
      }
    }
    distance += normal.length;
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices); geometry.computeVertexNormals(); geometry.computeBoundingSphere();
  const collisionLayers = layerIndices.flatMap((faces, color) => {
    if (!faces.length) return [];
    const remap = new Map<number, number>(), points: number[] = [];
    const mapped = faces.map((oldIndex) => {
      let index = remap.get(oldIndex);
      if (index === undefined) {
        index = points.length / 3; remap.set(oldIndex, index);
        points.push(positions[oldIndex * 3], positions[oldIndex * 3 + 1], positions[oldIndex * 3 + 2]);
      }
      return index;
    });
    return [{ color, positions: new Float32Array(points), indices: new Uint32Array(mapped) }];
  });
  return { geometry, positions: new Float32Array(positions), indices: new Uint32Array(indices), collisionLayers };
}
