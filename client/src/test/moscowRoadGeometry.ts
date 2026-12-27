import * as THREE from 'three';

interface GltfNode {
  matrix?: number[];
  translation?: [number, number, number];
  rotation?: [number, number, number, number];
  scale?: [number, number, number];
  children?: number[];
  mesh?: number;
}

interface GltfData {
  scene?: number;
  scenes: Array<{ nodes: number[] }>;
  nodes: GltfNode[];
  materials: Array<{ name?: string }>;
  meshes: Array<{ primitives: Array<{ attributes: { POSITION: number }; indices?: number; material?: number }> }>;
  accessors: Array<{ bufferView: number; byteOffset?: number; componentType: number; count: number }>;
  bufferViews: Array<{ byteOffset?: number; byteStride?: number }>;
}

/** Project the Moscow asphalt triangles into XZ, retaining their world heights. */
export function moscowRoadHeightSampler(glb: Buffer, worldScale: number, collisionScene?: THREE.Group) {
  const jsonLength = glb.readUInt32LE(12);
  const data = JSON.parse(glb.subarray(20, 20 + jsonLength).toString('utf8')) as GltfData;
  const binaryOffset = 28 + jsonLength;
  const asphalt = new Set(['D_dibiao_7SnowD', 'D_dibiao_7', 'D_dibiao_14SnowD']);
  type Triangle = [THREE.Vector3, THREE.Vector3, THREE.Vector3];
  const cells = new Map<string, Triangle[]>();
  const cellSize = 3;
  const key = (x: number, z: number) => `${Math.floor(x / cellSize)},${Math.floor(z / cellSize)}`;

  function readAccessor(index: number, element: number, component: number) {
    const accessor = data.accessors[index];
    const view = data.bufferViews[accessor.bufferView];
    const bytes = accessor.componentType === 5123 ? 2 : 4;
    const offset = binaryOffset + (view.byteOffset ?? 0) + (accessor.byteOffset ?? 0) +
      element * (view.byteStride ?? bytes * (component < 0 ? 1 : 3)) + Math.max(0, component) * bytes;
    if (accessor.componentType === 5126) return glb.readFloatLE(offset);
    if (accessor.componentType === 5123) return glb.readUInt16LE(offset);
    if (accessor.componentType === 5125) return glb.readUInt32LE(offset);
    throw new Error(`Unsupported Moscow accessor type ${accessor.componentType}`);
  }

  function visit(index: number, parent: THREE.Matrix4) {
    const node = data.nodes[index];
    const local = node.matrix
      ? new THREE.Matrix4().fromArray(node.matrix)
      : new THREE.Matrix4().compose(
          new THREE.Vector3(...(node.translation ?? [0, 0, 0])),
          new THREE.Quaternion(...(node.rotation ?? [0, 0, 0, 1])),
          new THREE.Vector3(...(node.scale ?? [1, 1, 1])),
        );
    const matrix = parent.clone().multiply(local);
    if (node.mesh !== undefined) {
      for (const primitive of data.meshes[node.mesh].primitives) {
        if (primitive.material === undefined || !asphalt.has(data.materials[primitive.material].name ?? '')) continue;
        const positions = data.accessors[primitive.attributes.POSITION];
        const vertices = Array.from({ length: positions.count }, (_, i) => new THREE.Vector3(
          readAccessor(primitive.attributes.POSITION, i, 0),
          readAccessor(primitive.attributes.POSITION, i, 1),
          readAccessor(primitive.attributes.POSITION, i, 2),
        ).applyMatrix4(matrix).multiplyScalar(worldScale));
        const count = primitive.indices === undefined ? positions.count : data.accessors[primitive.indices].count;
        const vertex = (i: number) => vertices[primitive.indices === undefined ? i : readAccessor(primitive.indices, i, -1)];
        if (collisionScene) {
          const geometry = new THREE.BufferGeometry();
          geometry.setAttribute('position', new THREE.Float32BufferAttribute(
            vertices.flatMap((v) => [v.x / worldScale, v.y / worldScale, v.z / worldScale]), 3,
          ));
          geometry.setIndex(Array.from({ length: count }, (_, i) =>
            primitive.indices === undefined ? i : readAccessor(primitive.indices, i, -1)));
          const material = new THREE.MeshBasicMaterial();
          material.name = data.materials[primitive.material].name ?? '';
          collisionScene.add(new THREE.Mesh(geometry, material));
        }
        for (let i = 0; i + 2 < count; i += 3) {
          const triangle: Triangle = [vertex(i), vertex(i + 1), vertex(i + 2)];
          const [a, b, c] = triangle;
          const normal = b.clone().sub(a).cross(c.clone().sub(a));
          if (Math.abs(normal.y) < normal.length() * 0.65 || normal.lengthSq() < 1e-12) continue;
          const minX = Math.floor(Math.min(a.x, b.x, c.x) / cellSize);
          const maxX = Math.floor(Math.max(a.x, b.x, c.x) / cellSize);
          const minZ = Math.floor(Math.min(a.z, b.z, c.z) / cellSize);
          const maxZ = Math.floor(Math.max(a.z, b.z, c.z) / cellSize);
          for (let x = minX; x <= maxX; x++) for (let z = minZ; z <= maxZ; z++) {
            const cell = `${x},${z}`;
            const bucket = cells.get(cell);
            if (bucket) bucket.push(triangle);
            else cells.set(cell, [triangle]);
          }
        }
      }
    }
    for (const child of node.children ?? []) visit(child, matrix);
  }
  for (const root of data.scenes[data.scene ?? 0].nodes) visit(root, new THREE.Matrix4());

  return (x: number, z: number, expectedY: number) => {
    let best: number | undefined;
    for (const [a, b, c] of cells.get(key(x, z)) ?? []) {
      const bx = b.x - a.x, bz = b.z - a.z, cx = c.x - a.x, cz = c.z - a.z;
      const det = bx * cz - cx * bz;
      if (Math.abs(det) < 1e-10) continue;
      const u = ((x - a.x) * cz - cx * (z - a.z)) / det;
      const v = (bx * (z - a.z) - (x - a.x) * bz) / det;
      if (u < -1e-6 || v < -1e-6 || u + v > 1 + 1e-6) continue;
      const y = a.y + u * (b.y - a.y) + v * (c.y - a.y);
      if (best === undefined || Math.abs(y - expectedY) < Math.abs(best - expectedY)) best = y;
    }
    return best;
  };
}
