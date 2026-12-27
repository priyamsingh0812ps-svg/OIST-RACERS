import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/** Original, shared high-detail environment meshes used by instanced scenery. */
export function createPineCanopyGeometry(): THREE.BufferGeometry {
  const tiers = [
    { radius: 1, height: 0.68, y: -0.13 },
    { radius: 0.78, height: 0.72, y: 0.05 },
    { radius: 0.54, height: 0.66, y: 0.23 },
  ];
  const parts = tiers.map(({ radius, height, y }, tier) => {
    const geometry = new THREE.ConeGeometry(radius, height, 18, 5);
    const pos = geometry.getAttribute('position');
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), z = pos.getZ(i);
      const noise = 1 + 0.035 * Math.sin(x * 31 + z * 19 + tier * 4);
      pos.setX(i, x * noise);
      pos.setZ(i, z * noise);
    }
    geometry.translate(0, y, 0);
    geometry.computeVertexNormals();
    return geometry;
  });
  const merged = mergeGeometries(parts, false);
  parts.forEach((geometry) => geometry.dispose());
  if (!merged) throw new Error('Unable to build procedural pine canopy.');
  return merged;
}

export function createBroadleafCanopyGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const lobes = [
    [0, 0, 0, 0.62], [-0.34, -0.08, 0.03, 0.43], [0.35, -0.06, 0.02, 0.46],
    [-0.16, 0.16, -0.3, 0.42], [0.2, 0.13, 0.3, 0.4], [0.02, 0.27, 0.05, 0.4],
  ];
  for (const [x, y, z, radius] of lobes) {
    const geometry = new THREE.SphereGeometry(radius, 14, 10);
    geometry.translate(x, y, z);
    parts.push(geometry);
  }
  const merged = mergeGeometries(parts, false);
  parts.forEach((geometry) => geometry.dispose());
  if (!merged) throw new Error('Unable to build procedural broadleaf canopy.');
  return merged;
}

export function createNaturalRockGeometry(): THREE.BufferGeometry {
  const geometry = new THREE.IcosahedronGeometry(1, 3);
  const pos = geometry.getAttribute('position');
  const vertex = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    vertex.fromBufferAttribute(pos, i);
    const n = 1 + 0.075 * Math.sin(vertex.x * 8.1 + vertex.y * 4.7)
      + 0.045 * Math.cos(vertex.z * 10.3 - vertex.x * 3.2);
    vertex.multiplyScalar(n);
    vertex.y *= 0.76 + 0.12 * Math.sin(vertex.x * 5.3 + vertex.z * 7.1);
    pos.setXYZ(i, vertex.x, vertex.y, vertex.z);
  }
  geometry.computeVertexNormals();
  return geometry;
}

export function createGrassTuftGeometry(): THREE.BufferGeometry {
  const positions: number[] = [];
  const indices: number[] = [];
  for (let blade = 0; blade < 5; blade++) {
    const angle = (blade / 5) * Math.PI;
    const dx = Math.cos(angle), dz = Math.sin(angle);
    const sideX = -dz * 0.095, sideZ = dx * 0.095;
    const bend = 0.12 + 0.04 * (blade % 3);
    const base = positions.length / 3;
    positions.push(
      -sideX, 0, -sideZ,
      sideX, 0, sideZ,
      dx * bend + sideX * 0.12, 0.88 + (blade % 2) * 0.16, dz * bend + sideZ * 0.12,
      dx * bend - sideX * 0.12, 0.88 + (blade % 2) * 0.16, dz * bend - sideZ * 0.12,
    );
    indices.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}
