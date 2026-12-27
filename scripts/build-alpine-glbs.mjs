import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

const OUT_DIR = resolve(process.cwd(), 'client/public/assets/alpine');
mkdirSync(OUT_DIR, { recursive: true });

function ensureVertexColors(geom, colorHex) {
  const count = geom.getAttribute('position').count;
  const col = new THREE.Color(colorHex);
  const colors = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    colors[i * 3] = col.r;
    colors[i * 3 + 1] = col.g;
    colors[i * 3 + 2] = col.b;
  }
  geom.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geom;
}

function ensureNonNullUv(geom) {
  if (!geom.getAttribute('uv')) {
    const count = geom.getAttribute('position').count;
    geom.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
  }
  return geom;
}

function computeBounds(attr) {
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < attr.count; i++) {
    const x = attr.getX(i);
    const y = attr.getY(i);
    const z = attr.getZ(i);
    if (x < min[0]) min[0] = x;
    if (y < min[1]) min[1] = y;
    if (z < min[2]) min[2] = z;
    if (x > max[0]) max[0] = x;
    if (y > max[1]) max[1] = y;
    if (z > max[2]) max[2] = z;
  }
  return { min, max };
}

/**
 * Serializes one or more { name, geometry, material } meshes into a valid
 * binary glTF 2.0 (.glb) buffer with PBR metallicRoughness & emissive metadata.
 */
function buildGlb(meshes) {
  const bufferChunks = [];
  let byteOffset = 0;

  const bufferViews = [];
  const accessors = [];
  const gltfMeshes = [];
  const nodes = [];
  const materials = [];

  const appendBytes = (typedArray) => {
    const raw = Buffer.from(typedArray.buffer, typedArray.byteOffset, typedArray.byteLength);
    const pad = (4 - (raw.length % 4)) % 4;
    const chunk = pad > 0 ? Buffer.concat([raw, Buffer.alloc(pad)]) : raw;
    const viewIndex = bufferViews.length;
    bufferViews.push({
      buffer: 0,
      byteOffset,
      byteLength: raw.length,
    });
    bufferChunks.push(chunk);
    byteOffset += chunk.length;
    return viewIndex;
  };

  meshes.forEach((entry, idx) => {
    const geom = entry.geometry.index ? entry.geometry : entry.geometry.clone();
    ensureNonNullUv(geom);
    if (!geom.getAttribute('normal')) geom.computeVertexNormals();

    const pos = geom.getAttribute('position');
    const norm = geom.getAttribute('normal');
    const uv = geom.getAttribute('uv');
    const col = geom.getAttribute('color');
    const index = geom.getIndex();

    const posData = new Float32Array(pos.array);
    const normData = new Float32Array(norm.array);
    const uvData = new Float32Array(uv.array);

    const posView = appendBytes(posData);
    const normView = appendBytes(normData);
    const uvView = appendBytes(uvData);

    const { min, max } = computeBounds(pos);
    const posAccessor = accessors.length;
    accessors.push({
      bufferView: posView,
      componentType: 5126, // FLOAT
      count: pos.count,
      type: 'VEC3',
      min,
      max,
    });

    const normAccessor = accessors.length;
    accessors.push({
      bufferView: normView,
      componentType: 5126,
      count: norm.count,
      type: 'VEC3',
    });

    const uvAccessor = accessors.length;
    accessors.push({
      bufferView: uvView,
      componentType: 5126,
      count: uv.count,
      type: 'VEC2',
    });

    const attributes = {
      POSITION: posAccessor,
      NORMAL: normAccessor,
      TEXCOORD_0: uvAccessor,
    };

    if (col) {
      const colData = new Float32Array(col.array);
      const colView = appendBytes(colData);
      const colAccessor = accessors.length;
      accessors.push({
        bufferView: colView,
        componentType: 5126,
        count: col.count,
        type: 'VEC3',
      });
      attributes.COLOR_0 = colAccessor;
    }

    let indicesAccessor;
    if (index) {
      const useUint32 = pos.count > 65535;
      const idxData = useUint32 ? new Uint32Array(index.array) : new Uint16Array(index.array);
      const idxView = appendBytes(idxData);
      indicesAccessor = accessors.length;
      accessors.push({
        bufferView: idxView,
        componentType: useUint32 ? 5125 : 5123, // UNSIGNED_INT / UNSIGNED_SHORT
        count: index.count,
        type: 'SCALAR',
      });
    }

    const mat = entry.material;
    const matIdx = materials.length;
    materials.push({
      name: `${entry.name}_mat`,
      doubleSided: Boolean(mat.doubleSided),
      pbrMetallicRoughness: {
        baseColorFactor: mat.baseColorFactor ?? [1, 1, 1, 1],
        metallicFactor: mat.metallicFactor ?? 0,
        roughnessFactor: mat.roughnessFactor ?? 0.9,
      },
      ...(mat.emissiveFactor ? { emissiveFactor: mat.emissiveFactor } : {}),
    });

    const primitive = {
      attributes,
      material: matIdx,
      ...(indicesAccessor !== undefined ? { indices: indicesAccessor } : {}),
    };

    gltfMeshes.push({ name: entry.name, primitives: [primitive] });
    nodes.push({ name: entry.name, mesh: idx });
  });

  const gltf = {
    asset: { version: '2.0', generator: 'OIST-RACERS-Alpine-Asset-Builder' },
    scene: 0,
    scenes: [{ nodes: nodes.map((_, i) => i) }],
    nodes,
    meshes: gltfMeshes,
    materials,
    accessors,
    bufferViews,
    buffers: [{ byteLength: byteOffset }],
  };

  const jsonRaw = Buffer.from(JSON.stringify(gltf), 'utf8');
  const jsonPad = (4 - (jsonRaw.length % 4)) % 4;
  const jsonBuffer = jsonPad > 0 ? Buffer.concat([jsonRaw, Buffer.alloc(jsonPad, 0x20)]) : jsonRaw;
  const binBuffer = Buffer.concat(bufferChunks);

  const totalLength = 12 + 8 + jsonBuffer.length + 8 + binBuffer.length;
  const header = Buffer.alloc(12);
  header.writeUInt32LE(0x46546c67, 0); // 'glTF'
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(totalLength, 8);

  const jsonHeader = Buffer.alloc(8);
  jsonHeader.writeUInt32LE(jsonBuffer.length, 0);
  jsonHeader.writeUInt32LE(0x4e4f534a, 4); // 'JSON'

  const binHeader = Buffer.alloc(8);
  binHeader.writeUInt32LE(binBuffer.length, 0);
  binHeader.writeUInt32LE(0x004e4942, 4); // 'BIN\0'

  return Buffer.concat([header, jsonHeader, jsonBuffer, binHeader, binBuffer]);
}

// 1. Alpine Pine Tree (Detailed multi-tier canopy + tapered trunk + LOD proxy)
function createPineTreeAsset() {
  const trunk = new THREE.CylinderGeometry(0.18, 0.36, 1.0, 10, 3);
  const tPos = trunk.getAttribute('position');
  for (let i = 0; i < tPos.count; i++) {
    const y = tPos.getY(i);
    const flare = y < -0.25 ? 1 + (-0.25 - y) * 0.65 : 1;
    tPos.setX(i, tPos.getX(i) * flare);
    tPos.setZ(i, tPos.getZ(i) * flare);
  }
  trunk.computeVertexNormals();
  ensureVertexColors(trunk, '#5c4632');

  const tiers = [
    { r: 1.05, h: 0.54, y: -0.16, seg: 14 },
    { r: 0.86, h: 0.54, y: 0.04, seg: 14 },
    { r: 0.66, h: 0.52, y: 0.24, seg: 12 },
    { r: 0.44, h: 0.48, y: 0.43, seg: 10 },
  ];
  const canopyParts = tiers.map(({ r, h, y, seg }, tierIdx) => {
    const cone = new THREE.ConeGeometry(r, h, seg, 3);
    const pos = cone.getAttribute('position');
    const colors = new Float32Array(pos.count * 3);
    const baseCol = new THREE.Color(tierIdx > 1 ? '#2e6a4b' : '#214d39');
    const tipCol = new THREE.Color('#427f59');
    for (let i = 0; i < pos.count; i++) {
      const px = pos.getX(i);
      const py = pos.getY(i);
      const pz = pos.getZ(i);
      const ang = Math.atan2(pz, px);
      const branch = 1 + 0.11 * Math.sin(ang * (7 + tierIdx) + tierIdx * 1.7) + 0.05 * Math.cos(ang * 13);
      const droop = py < 0 ? -0.05 * Math.hypot(px, pz) : 0;
      pos.setXYZ(i, px * branch, py + droop, pz * branch);
      const t = THREE.MathUtils.clamp((py + h * 0.5) / h, 0, 1);
      const c = baseCol.clone().lerp(tipCol, t * 0.65);
      colors[i * 3] = c.r;
      colors[i * 3 + 1] = c.g;
      colors[i * 3 + 2] = c.b;
    }
    cone.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    cone.translate(0, y, 0);
    cone.computeVertexNormals();
    return cone;
  });
  const canopyHigh = mergeGeometries(canopyParts, false);
  canopyParts.forEach((g) => g.dispose());

  // Ultra-light LOD proxy (6-sided cone)
  const canopyLod = new THREE.ConeGeometry(0.95, 1.0, 6, 1);
  ensureVertexColors(canopyLod, '#2a5f44');

  const glb = buildGlb([
    { name: 'Trunk', geometry: trunk, material: { roughnessFactor: 0.96, metallicFactor: 0.0 } },
    { name: 'CanopyHigh', geometry: canopyHigh, material: { roughnessFactor: 0.92, metallicFactor: 0.0 } },
    { name: 'CanopyLod', geometry: canopyLod, material: { roughnessFactor: 0.94, metallicFactor: 0.0 } },
  ]);
  writeFileSync(resolve(OUT_DIR, 'alpine_pine_tree.glb'), glb);
  trunk.dispose();
  canopyHigh.dispose();
  canopyLod.dispose();
}

// 2. Alpine Stratified Granite Boulder (High + LOD)
function createBoulderAsset() {
  const high = new THREE.IcosahedronGeometry(1, 3);
  const pos = high.getAttribute('position');
  const colors = new Float32Array(pos.count * 3);
  const v = new THREE.Vector3();
  const darkSlate = new THREE.Color('#5a5f5d');
  const lightGranite = new THREE.Color('#97988e');
  const mossTint = new THREE.Color('#5b6a4e');
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const strata = 0.08 * Math.sin(v.y * 9.5 + v.x * 3.1) + 0.06 * Math.cos(v.z * 7.4 - v.y * 5.2);
    const ridge = 1 + 0.14 * Math.sin(v.x * 4.3 + v.z * 3.7) + strata;
    v.multiplyScalar(ridge);
    // Flatten bottom so boulders bed naturally into slopes
    if (v.y < -0.32) v.y = -0.32 + (v.y + 0.32) * 0.25;
    v.y *= 0.82;
    pos.setXYZ(i, v.x, v.y, v.z);
    const c = darkSlate.clone().lerp(lightGranite, THREE.MathUtils.clamp((v.y + 0.5) * 0.85, 0, 1));
    if (v.y > 0.25) c.lerp(mossTint, 0.25);
    colors[i * 3] = c.r;
    colors[i * 3 + 1] = c.g;
    colors[i * 3 + 2] = c.b;
  }
  high.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  high.computeVertexNormals();

  const lod = new THREE.DodecahedronGeometry(1, 0);
  lod.scale(1.0, 0.78, 1.0);
  ensureVertexColors(lod, '#777971');
  lod.computeVertexNormals();

  const glb = buildGlb([
    { name: 'BoulderHigh', geometry: high, material: { roughnessFactor: 0.94, metallicFactor: 0.03 } },
    { name: 'BoulderLod', geometry: lod, material: { roughnessFactor: 0.95, metallicFactor: 0.02 } },
  ]);
  writeFileSync(resolve(OUT_DIR, 'alpine_boulder.glb'), glb);
  high.dispose();
  lod.dispose();
}

// 3. Alpine Shrub / Mountain Bush
function createShrubAsset() {
  const lobes = [
    [0, 0.08, 0, 0.56],
    [-0.36, -0.02, 0.14, 0.42],
    [0.38, -0.04, -0.08, 0.44],
    [0.08, 0.18, -0.32, 0.38],
    [-0.14, 0.22, 0.3, 0.36],
    [0.04, 0.36, 0.02, 0.34],
  ];
  const parts = lobes.map(([x, y, z, r], idx) => {
    const g = new THREE.IcosahedronGeometry(r, 1);
    const pos = g.getAttribute('position');
    const col = new Float32Array(pos.count * 3);
    const c = new THREE.Color(idx % 2 === 0 ? '#3f5f42' : '#557249');
    for (let i = 0; i < pos.count; i++) {
      const px = pos.getX(i);
      const py = pos.getY(i);
      const pz = pos.getZ(i);
      const n = 1 + 0.14 * Math.sin(px * 12 + pz * 9 + idx);
      pos.setXYZ(i, px * n, py * n, pz * n);
      col[i * 3] = c.r;
      col[i * 3 + 1] = c.g;
      col[i * 3 + 2] = c.b;
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.translate(x, y, z);
    g.computeVertexNormals();
    return g;
  });
  const high = mergeGeometries(parts, false);
  parts.forEach((p) => p.dispose());

  const lod = new THREE.IcosahedronGeometry(0.68, 0);
  ensureVertexColors(lod, '#496844');

  const glb = buildGlb([
    { name: 'ShrubHigh', geometry: high, material: { roughnessFactor: 0.96, metallicFactor: 0.0 } },
    { name: 'ShrubLod', geometry: lod, material: { roughnessFactor: 0.96, metallicFactor: 0.0 } },
  ]);
  writeFileSync(resolve(OUT_DIR, 'alpine_shrub.glb'), glb);
  high.dispose();
  lod.dispose();
}

// 4. Roadside Reflector Marker Post (with emissive reflector strip for Bloom)
function createRoadsideMarkerAsset() {
  const post = new THREE.BoxGeometry(0.14, 1.05, 0.09);
  post.translate(0, 0.525, 0);
  ensureVertexColors(post, '#d9dde2');

  const cap = new THREE.BoxGeometry(0.15, 0.18, 0.1);
  cap.translate(0, 0.96, 0);
  ensureVertexColors(cap, '#1f2937');

  const body = mergeGeometries([post, cap], false);
  post.dispose();
  cap.dispose();

  const reflector = new THREE.BoxGeometry(0.11, 0.22, 0.106);
  reflector.translate(0, 0.78, 0);
  ensureVertexColors(reflector, '#ffaa33');

  const glb = buildGlb([
    { name: 'PostBody', geometry: body, material: { roughnessFactor: 0.55, metallicFactor: 0.25 } },
    {
      name: 'ReflectorStrip',
      geometry: reflector,
      material: {
        baseColorFactor: [1, 0.75, 0.25, 1],
        emissiveFactor: [1.8, 0.85, 0.15],
        roughnessFactor: 0.2,
        metallicFactor: 0.1,
      },
    },
  ]);
  writeFileSync(resolve(OUT_DIR, 'alpine_roadside_marker.glb'), glb);
  body.dispose();
  reflector.dispose();
}

createPineTreeAsset();
createBoulderAsset();
createShrubAsset();
createRoadsideMarkerAsset();
console.log('Generated Alpine GLB environmental assets in', OUT_DIR);
