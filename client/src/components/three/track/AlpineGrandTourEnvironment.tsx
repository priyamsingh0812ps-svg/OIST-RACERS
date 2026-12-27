import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import type { ReactNode } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { AnyCollider, CuboidCollider, RigidBody, TrimeshCollider, useRapier } from '@react-three/rapier';
import * as THREE from 'three';
import type { EnvironmentTime, EnvironmentWeather, GraphicsQuality } from '../../../state/useGameStore';
import { createBroadleafCanopyGeometry, createGrassTuftGeometry, createNaturalRockGeometry, createPineCanopyGeometry } from './proceduralAssets';
import { createAtmosphereDome, getAtmosphere } from './atmosphere';
import { TracksideObstacles } from './TracksideObstacles';
import { MapIdentityLandmarks } from './MapIdentityLandmarks';
import {
  HALF_ROAD_WIDTH,
  TRACK_SAMPLES,
  type TrackDataset,
} from '../../../maps/harborCircuitData';

interface AlpineGrandTourEnvironmentProps {
  dataset: TrackDataset;
  graphicsQuality: GraphicsQuality;
  shadowsEnabled: boolean;
  reflectionsEnabled: boolean;
  weather: EnvironmentWeather;
  timeOfDay: EnvironmentTime;
  activeCheckpointIndex: number;
  countdownTick: number;
}

interface InstanceTransform {
  position: THREE.Vector3;
  rotation: THREE.Euler;
  scale: THREE.Vector3;
  color?: THREE.Color;
}

const BARRIER_THICKNESS = 0.56;
const BARRIER_EDGE_OVERLAP = 0.12;
const BARRIER_CENTER_OFFSET = HALF_ROAD_WIDTH + BARRIER_THICKNESS / 2 - BARRIER_EDGE_OVERLAP;

function makeRoadTexture(): { color: THREE.CanvasTexture; normal: THREE.CanvasTexture; roughness: THREE.CanvasTexture } {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#454b4c';
    ctx.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 7000; i++) {
      const x = (i * 73) % 512;
      const y = (i * 139) % 512;
      ctx.fillStyle = i % 3 === 0 ? 'rgba(230,235,225,.07)' : 'rgba(10,16,20,.07)';
      ctx.fillRect(x, y, 2, 2);
    }
    ctx.fillStyle = '#e4e6dd';
    ctx.fillRect(12, 0, 5, 512);
    ctx.fillRect(495, 0, 5, 512);
    ctx.fillStyle = 'rgba(227,226,208,.78)';
    for (let y = 8; y < 512; y += 84) ctx.fillRect(253, y, 5, 44);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.anisotropy = 8;

  const normalCanvas = document.createElement('canvas');
  normalCanvas.width = normalCanvas.height = 256;
  const nctx = normalCanvas.getContext('2d');
  if (nctx) {
    nctx.fillStyle = 'rgb(128,128,255)'; nctx.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 1600; i++) {
      const x = (i * 47) % 256, y = (i * 83) % 256;
      nctx.fillStyle = i % 2 ? 'rgba(112,132,246,.35)' : 'rgba(145,124,250,.3)';
      nctx.fillRect(x, y, 2, 1);
    }
  }
  const normal = new THREE.CanvasTexture(normalCanvas);
  normal.wrapS = normal.wrapT = THREE.RepeatWrapping;
  normal.anisotropy = 4;

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = roughCanvas.height = 128;
  const rctx = roughCanvas.getContext('2d');
  if (rctx) {
    rctx.fillStyle = '#c4c4c4'; rctx.fillRect(0, 0, 128, 128);
    for (let i = 0; i < 1200; i++) {
      const v = 135 + ((i * 53) % 90);
      rctx.fillStyle = `rgb(${v},${v},${v})`;
      rctx.fillRect((i * 29) % 128, (i * 71) % 128, 2, 2);
    }
  }
  const roughness = new THREE.CanvasTexture(roughCanvas);
  roughness.wrapS = roughness.wrapT = THREE.RepeatWrapping;
  roughness.anisotropy = 4;
  return { color: texture, normal, roughness };
}

function makeTerrainTexture(): { color: THREE.CanvasTexture; normal: THREE.CanvasTexture } {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 512;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#718365'; ctx.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 9000; i++) {
      const x = (i * 73) % 512, y = (i * 139) % 512;
      const region = i % 7;
      ctx.fillStyle = region < 4 ? `rgba(35,76,43,${0.08 + (i % 5) * 0.018})`
        : region < 6 ? `rgba(169,158,119,${0.07 + (i % 4) * 0.02})` : 'rgba(45,54,47,.08)';
      ctx.beginPath(); ctx.ellipse(x, y, 1 + (i % 5), 1 + (i % 3), (i % 9) * 0.2, 0, Math.PI * 2); ctx.fill();
    }
  }
  const color = new THREE.CanvasTexture(canvas);
  color.colorSpace = THREE.SRGBColorSpace;
  color.wrapS = color.wrapT = THREE.RepeatWrapping;
  color.anisotropy = 8;

  const normalCanvas = document.createElement('canvas');
  normalCanvas.width = normalCanvas.height = 256;
  const nctx = normalCanvas.getContext('2d');
  if (nctx) {
    nctx.fillStyle = 'rgb(128,128,255)'; nctx.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 1800; i++) {
      nctx.fillStyle = i % 2 ? 'rgba(116,136,249,.35)' : 'rgba(140,120,249,.3)';
      nctx.fillRect((i * 43) % 256, (i * 97) % 256, 2 + (i % 3), 2);
    }
  }
  const normal = new THREE.CanvasTexture(normalCanvas);
  normal.wrapS = normal.wrapT = THREE.RepeatWrapping;
  normal.anisotropy = 4;
  return { color, normal };
}

function makeWaterNormal(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = 'rgb(128,128,255)'; ctx.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 380; i++) {
      ctx.strokeStyle = i % 2 ? 'rgba(105,142,246,.5)' : 'rgba(153,116,246,.45)';
      ctx.lineWidth = 1 + (i % 2);
      const x = (i * 61) % 256, y = (i * 37) % 256;
      ctx.beginPath(); ctx.moveTo(x, y); ctx.quadraticCurveTo(x + 5, y - 3, x + 12, y + 1); ctx.stroke();
    }
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(2, 2);
  texture.anisotropy = 4;
  return texture;
}

function createRoad(dataset: TrackDataset): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const samples = dataset.samples;
  for (let i = 0; i <= samples.length; i++) {
    const sample = samples[i % samples.length];
    const left = sample.position.clone().addScaledVector(sample.right, -HALF_ROAD_WIDTH);
    const right = sample.position.clone().addScaledVector(sample.right, HALF_ROAD_WIDTH);
    positions.push(left.x, left.y + 0.05, left.z, right.x, right.y + 0.05, right.z);
    const v = (i / samples.length) * (dataset.totalLengthMeters / 30);
    uvs.push(0, v, 1, v);
    if (i < samples.length) {
      const a = i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      // Winding faces the top side, so both the material and Rapier see the road.
      indices.push(a, b, c, b, d, c);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

function makeTerrain(dataset: TrackDataset): THREE.BufferGeometry {
  // A finer single terrain mesh removes the large triangular facets that were
  // obvious from the chase camera while keeping this world to one draw call.
  const grid = 177;
  const extent = 510 * dataset.worldScale;
  const positions = new Float32Array(grid * grid * 3);
  const colors = new Float32Array(grid * grid * 3);
  const uvs = new Float32Array(grid * grid * 2);
  const indices = new Uint32Array((grid - 1) * (grid - 1) * 6);
  const colorByRegion = [
    new THREE.Color('#686d66'),
    new THREE.Color('#3e5c43'),
    new THREE.Color('#55664d'),
    new THREE.Color('#798052'),
    new THREE.Color('#666c61'),
  ];
  const bridges = [123, 142, 160].map((i) => dataset.samples[Math.round(i * TRACK_SAMPLES / 280)]);
  let k = 0;

  for (let iz = 0; iz < grid; iz++) {
    const z = -extent + (2 * extent * iz) / (grid - 1);
    for (let ix = 0; ix < grid; ix++) {
      const x = -extent + (2 * extent * ix) / (grid - 1);
      let best = dataset.samples[0];
      let bestSq = Infinity;
      for (let i = 0; i < dataset.samples.length; i++) {
        const sample = dataset.samples[i];
        const dx = x - sample.position.x;
        const dz = z - sample.position.z;
        const sq = dx * dx + dz * dz;
        if (sq < bestSq) {
          bestSq = sq;
          best = sample;
        }
      }
      const distance = Math.sqrt(bestSq);
      let height = Math.max(1.5, best.position.y - 5 - Math.min(32, distance * 0.2));
      for (const bridge of bridges) {
        const dx = x - bridge.position.x;
        const dz = z - bridge.position.z;
        const along = dx * bridge.tangent.x + dz * bridge.tangent.z;
        const across = dx * bridge.right.x + dz * bridge.right.z;
        if (Math.abs(along) < 24 && Math.abs(across) < 78) {
          const riverBank = 4 + Math.max(0, Math.abs(across) - 14) * 0.16;
          height = Math.min(height, riverBank);
        }
      }

      const vertex = iz * grid + ix;
      const p = vertex * 3;
      positions[p] = x;
      positions[p + 1] = height;
      positions[p + 2] = z;
      const region = Math.min(4, Math.floor(best.t * 5));
      const noise = 0.92 + 0.16 * ((Math.sin(x * 0.19) * Math.cos(z * 0.13) + 1) * 0.5);
      const color = colorByRegion[region].clone().multiplyScalar(noise);
      colors[p] = color.r;
      colors[p + 1] = color.g;
      colors[p + 2] = color.b;
      const uv = vertex * 2;
      uvs[uv] = x / (58 * dataset.worldScale);
      uvs[uv + 1] = z / (58 * dataset.worldScale);
      if (ix < grid - 1 && iz < grid - 1) {
        const a = vertex;
        const b = vertex + 1;
        const c = vertex + grid;
        const d = c + 1;
        indices.set([a, c, b, b, c, d], k);
        k += 6;
      }
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geometry.setIndex(new THREE.BufferAttribute(indices, 1));
  geometry.computeVertexNormals();
  return geometry;
}

function makeMountainGeometry(): THREE.BufferGeometry {
  // A layered ridge silhouette reads more naturally at distance than the
  // single seven-sided cone previously used for every mountain instance.
  const sides = 48;
  const rings = [
    { y: -0.5, radius: 1 }, { y: -0.4, radius: 0.99 },
    { y: -0.29, radius: 0.95 }, { y: -0.18, radius: 0.88 },
    { y: -0.07, radius: 0.8 }, { y: 0.04, radius: 0.69 },
    { y: 0.15, radius: 0.57 }, { y: 0.25, radius: 0.44 },
    { y: 0.34, radius: 0.32 }, { y: 0.42, radius: 0.19 },
  ];
  const positions: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];
  for (let ring = 0; ring < rings.length; ring++) {
    for (let side = 0; side < sides; side++) {
      const angle = (side / sides) * Math.PI * 2;
      const ridge = 0.78 + 0.13 * Math.sin(angle * 2.7 + 0.7) + 0.09 * Math.cos(angle * 5.3) + 0.035 * Math.sin(angle * 11.1);
      const radius = rings[ring].radius * ridge * (1 + 0.025 * Math.sin(angle * 17 + ring * 2));
      const summitWave = 0.018 * Math.sin(angle * 3 + 0.7) + 0.012 * Math.cos(angle * 7.1);
      const y = rings[ring].y + (ring > 7 ? summitWave : 0);
      positions.push(Math.cos(angle) * radius, y, Math.sin(angle) * radius);
      const snow = THREE.MathUtils.smoothstep(y + 0.035 * Math.sin(angle * 13), 0.31, 0.48);
      const stone = new THREE.Color('#77776e').multiplyScalar(0.86 + 0.14 * Math.sin(angle * 5 + ring * 0.7));
      stone.lerp(new THREE.Color('#e0e3dc'), snow);
      colors.push(stone.r, stone.g, stone.b);
      if (ring > 0) {
        const a = (ring - 1) * sides + side;
        const b = (ring - 1) * sides + ((side + 1) % sides);
        const c = ring * sides + side;
        const d = ring * sides + ((side + 1) % sides);
        indices.push(a, c, b, b, c, d);
      }
    }
  }
  const peak = positions.length / 3;
  positions.push(0.045, 0.49, -0.025);
  colors.push(0.83, 0.86, 0.84);
  const lastRing = (rings.length - 1) * sides;
  for (let side = 0; side < sides; side++) {
    indices.push(lastRing + side, peak, lastRing + ((side + 1) % sides));
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

function makeInstancedTrimesh(geometry: THREE.BufferGeometry, transforms: InstanceTransform[]) {
  const sourcePositions = geometry.getAttribute('position');
  const sourceIndices = geometry.index?.array;
  if (!sourceIndices) throw new Error('Mountain collision geometry requires indexed triangles.');

  const positions = new Float32Array(sourcePositions.count * transforms.length * 3);
  const indices = new Uint32Array(sourceIndices.length * transforms.length);
  const instance = new THREE.Object3D();
  const vertex = new THREE.Vector3();
  let positionOffset = 0;
  let indexOffset = 0;

  for (const transform of transforms) {
    instance.position.copy(transform.position);
    instance.rotation.copy(transform.rotation);
    instance.scale.copy(transform.scale);
    instance.updateMatrix();

    const vertexBase = positionOffset / 3;
    for (let i = 0; i < sourcePositions.count; i++) {
      vertex.fromBufferAttribute(sourcePositions, i).applyMatrix4(instance.matrix);
      positions[positionOffset++] = vertex.x;
      positions[positionOffset++] = vertex.y;
      positions[positionOffset++] = vertex.z;
    }
    for (let i = 0; i < sourceIndices.length; i++) {
      indices[indexOffset++] = sourceIndices[i] + vertexBase;
    }
  }

  return { positions, indices };
}

function makeRiver(dataset: TrackDataset, centerIndex: number): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  for (let row = -3; row <= 3; row++) {
    const sample = dataset.samples[(centerIndex + row + TRACK_SAMPLES) % TRACK_SAMPLES];
    const ripple = Math.sin((row + centerIndex) * 0.42) * 1.1;
    const l = sample.position.clone().addScaledVector(sample.right, -74);
    const r = sample.position.clone().addScaledVector(sample.right, 74);
    positions.push(l.x, 4.55 + ripple, l.z, r.x, 4.55 - ripple, r.z);
    uvs.push(0, (row + 3) / 6, 1, (row + 3) / 6);
    if (row < 3) {
      const a = (row + 3) * 2;
      indices.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

function makeBridgeDeck(dataset: TrackDataset, centerIndex: number): THREE.BufferGeometry {
  const positions: number[] = [];
  const indices: number[] = [];
  for (let row = -4; row <= 4; row++) {
    const sample = dataset.samples[(centerIndex + row + TRACK_SAMPLES) % TRACK_SAMPLES];
    const left = sample.position.clone().addScaledVector(sample.right, -9.05);
    const right = sample.position.clone().addScaledVector(sample.right, 9.05);
    positions.push(left.x, left.y + 0.053, left.z, right.x, right.y + 0.053, right.z);
    if (row < 4) {
      const a = (row + 4) * 2;
      indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

function makeTunnel(dataset: TrackDataset): THREE.BufferGeometry {
  const positions: number[] = [];
  const indices: number[] = [];
  const start = Math.round(238 * TRACK_SAMPLES / 280);
  const end = Math.round(257 * TRACK_SAMPLES / 280);
  const arcSteps = 14;
  for (let row = start; row <= end; row++) {
    const sample = dataset.samples[row];
    for (let j = 0; j <= arcSteps; j++) {
      const angle = Math.PI - (Math.PI * j) / arcSteps;
      const lateral = 10.4 * Math.cos(angle);
      const rise = 8.6 * Math.sin(angle);
      const point = sample.position.clone().addScaledVector(sample.right, lateral);
      positions.push(point.x, point.y + rise, point.z);
      if (row < end && j < arcSteps) {
        const a = (row - start) * (arcSteps + 1) + j;
        const b = a + 1;
        const c = a + arcSteps + 1;
        const d = c + 1;
        indices.push(a, c, b, b, c, d);
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

function InstancedLayer({
  transforms,
  children,
  castShadow = false,
  receiveShadow = false,
}: {
  transforms: InstanceTransform[];
  children: ReactNode;
  castShadow?: boolean;
  receiveShadow?: boolean;
}) {
  const ref = useRef<THREE.InstancedMesh>(null);
  useLayoutEffect(() => {
    const mesh = ref.current;
    if (!mesh) return;
    const dummy = new THREE.Object3D();
    transforms.forEach((item, i) => {
      dummy.position.copy(item.position);
      dummy.rotation.copy(item.rotation);
      dummy.scale.copy(item.scale);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
      if (item.color) mesh.setColorAt(i, item.color);
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }, [transforms]);
  if (transforms.length === 0) return null;
  return (
    <instancedMesh
      ref={ref}
      args={[undefined, undefined, transforms.length]}
      castShadow={castShadow}
      receiveShadow={receiveShadow}
    >
      {children}
    </instancedMesh>
  );
}

function getTerrainHeight(dataset: TrackDataset, x: number, z: number): number {
  let nearest = dataset.samples[0];
  let best = Infinity;
  for (const sample of dataset.samples) {
    const dx = x - sample.position.x;
    const dz = z - sample.position.z;
    const d = dx * dx + dz * dz;
    if (d < best) {
      nearest = sample;
      best = d;
    }
  }
  let height = Math.max(1.5, nearest.position.y - 5 - Math.min(32, Math.sqrt(best) * 0.2));
  for (const legacyCenter of [123, 142, 160]) {
    const center = Math.round(legacyCenter * TRACK_SAMPLES / 280);
    const bridge = dataset.samples[center];
    const dx = x - bridge.position.x;
    const dz = z - bridge.position.z;
    const along = dx * bridge.tangent.x + dz * bridge.tangent.z;
    const across = dx * bridge.right.x + dz * bridge.right.z;
    if (Math.abs(along) < 24 && Math.abs(across) < 78) {
      height = Math.min(height, 4 + Math.max(0, Math.abs(across) - 14) * 0.16);
    }
  }
  return height;
}

function makeScenery(dataset: TrackDataset) {
  const pineTrunks: InstanceTransform[] = [];
  const pineLower: InstanceTransform[] = [];
  const pineUpper: InstanceTransform[] = [];
  const mountains: InstanceTransform[] = [];
  const rocks: InstanceTransform[] = [];
  const shrubs: InstanceTransform[] = [];
  const grassTufts: InstanceTransform[] = [];
  const fieldRows: InstanceTransform[] = [];
  const fencePosts: InstanceTransform[] = [];
  const fenceRails: InstanceTransform[] = [];
  let seed = 12917;
  const random = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  for (let i = 0; i < TRACK_SAMPLES; i += 2) {
    const sample = dataset.samples[i];
    const region = Math.floor(sample.t * 5);
    if ((region === 0 || region === 4) && i % 6 === 0) {
      for (const side of [-1, 1]) {
        const offset = 205 + random() * 145;
        const x = sample.position.x + sample.right.x * side * offset;
        const z = sample.position.z + sample.right.z * side * offset;
        const height = 42 + random() * 68;
        mountains.push({
          position: new THREE.Vector3(x, getTerrainHeight(dataset, x, z) + height / 2 - 1, z),
          rotation: new THREE.Euler(0, random() * Math.PI, 0),
          scale: new THREE.Vector3(25 + random() * 23, height, 25 + random() * 25),
          color: new THREE.Color(['#74776e', '#87867a', '#626f70'][Math.floor(random() * 3)]),
        });
      }
    }

    if (region === 3) {
      for (const side of [-1, 1]) {
        for (const lane of [22, 46]) {
          const lateral = side * (lane + random() * 7);
          const x = sample.position.x + sample.right.x * lateral;
          const z = sample.position.z + sample.right.z * lateral;
          const yaw = sample.yaw + (random() - 0.5) * 0.16;
          fencePosts.push({
            position: new THREE.Vector3(x, getTerrainHeight(dataset, x, z) + 0.8, z),
            rotation: new THREE.Euler(0, yaw, 0),
            scale: new THREE.Vector3(0.16, 1.6, 0.16),
            color: new THREE.Color('#624c32'),
          });
          if (i % 10 === 0) {
            fenceRails.push({
              position: new THREE.Vector3(x, getTerrainHeight(dataset, x, z) + 0.95, z),
              rotation: new THREE.Euler(0, yaw, 0),
              scale: new THREE.Vector3(0.14, 0.12, 16),
              color: new THREE.Color('#806440'),
            });
          }
        }
      }
      if (i % 10 === 0) {
        const side = random() > 0.5 ? 1 : -1;
        const x = sample.position.x + sample.right.x * side * (72 + random() * 25);
        const z = sample.position.z + sample.right.z * side * (72 + random() * 25);
        fieldRows.push({
          position: new THREE.Vector3(x, getTerrainHeight(dataset, x, z) + 0.03, z),
          rotation: new THREE.Euler(-Math.PI / 2, 0, sample.yaw),
          scale: new THREE.Vector3(82, 0.05, 46),
          color: new THREE.Color(random() > 0.5 ? '#9a9a55' : '#647a48'),
        });
      }
    }

    if (region === 1) {
      for (const side of [-1, 1]) {
        for (const lane of [18, 35, 54]) {
          const lateral = side * (lane + random() * 8);
          const x = sample.position.x + sample.right.x * lateral;
          const z = sample.position.z + sample.right.z * lateral;
          const h = 9 + random() * 6;
          const s = 0.8 + random() * 0.7;
          const base = getTerrainHeight(dataset, x, z);
          pineTrunks.push({
            position: new THREE.Vector3(x, base + h * 0.34, z),
            rotation: new THREE.Euler(0, random() * Math.PI * 2, 0),
            scale: new THREE.Vector3(0.5 * s, h * 0.34, 0.5 * s),
            color: new THREE.Color('#65513b'),
          });
          pineLower.push({
            position: new THREE.Vector3(x, base + h * 0.58, z),
            rotation: new THREE.Euler(0, random() * Math.PI * 2, 0),
            scale: new THREE.Vector3(3.4 * s, h * 0.48, 3.4 * s),
            color: new THREE.Color(['#245642', '#2c6345', '#345d3e'][Math.floor(random() * 3)]),
          });
          pineUpper.push({
            position: new THREE.Vector3(x, base + h * 0.81, z),
            rotation: new THREE.Euler(0, random() * Math.PI * 2, 0),
            scale: new THREE.Vector3(2.45 * s, h * 0.38, 2.45 * s),
            color: new THREE.Color(['#2c694d', '#34764d', '#2e6044'][Math.floor(random() * 3)]),
          });
        }
      }
    }

    if (region === 2 || region === 0 || region === 4) {
      if (i % 2 === 0) {
        const side = random() > 0.5 ? 1 : -1;
        const lateral = side * (16 + random() * 50);
        const x = sample.position.x + sample.right.x * lateral;
        const z = sample.position.z + sample.right.z * lateral;
        const size = 1.2 + random() * 3.4;
        rocks.push({
          position: new THREE.Vector3(x, getTerrainHeight(dataset, x, z) + size * 0.42, z),
          rotation: new THREE.Euler(random() * 0.3, random() * Math.PI, random() * 0.25),
          scale: new THREE.Vector3(size * 1.4, size, size),
          color: new THREE.Color(['#73776d', '#89867a', '#696f68'][Math.floor(random() * 3)]),
        });
      }
    }

    if (i % 2 === 0 && (region === 2 || region === 3 || region === 4)) {
      for (const side of [-1, 1]) {
        const lateral = side * (14 + random() * 8);
        const x = sample.position.x + sample.right.x * lateral;
        const z = sample.position.z + sample.right.z * lateral;
        const size = 1.1 + random() * 2;
        shrubs.push({
          position: new THREE.Vector3(x, getTerrainHeight(dataset, x, z) + size * 0.45, z),
          rotation: new THREE.Euler(0, random() * Math.PI, 0),
          scale: new THREE.Vector3(size, size, size),
          color: new THREE.Color(region === 3 ? '#819050' : '#46634b'),
        });
      }
      for (const side of [-1, 1]) {
        const lateral = side * (12 + random() * 17);
        const x = sample.position.x + sample.right.x * lateral;
        const z = sample.position.z + sample.right.z * lateral;
        grassTufts.push({
          position: new THREE.Vector3(x, getTerrainHeight(dataset, x, z) + 0.06, z),
          rotation: new THREE.Euler(0, random() * Math.PI, 0),
          scale: new THREE.Vector3(0.75 + random() * 0.55, 0.75 + random() * 0.75, 0.75 + random() * 0.55),
          color: new THREE.Color(['#647b42', '#7d8b4d', '#526f3c', '#91884c'][Math.floor(random() * 4)]),
        });
      }
    }
  }

  // Keep the complete driveable ribbon clear even if later scenery edits add
  // larger mountain instances near the start/finish or another track segment.
  for (let i = mountains.length - 1; i >= 0; i--) {
    const mountain = mountains[i];
    const clearance = HALF_ROAD_WIDTH + Math.max(mountain.scale.x, mountain.scale.z) + 10;
    let closestSq = Infinity;
    for (const sample of dataset.samples) {
      const dx = mountain.position.x - sample.position.x;
      const dz = mountain.position.z - sample.position.z;
      closestSq = Math.min(closestSq, dx * dx + dz * dz);
    }
    if (closestSq < clearance * clearance) mountains.splice(i, 1);
  }

  return { pineTrunks, pineLower, pineUpper, mountains, rocks, shrubs, grassTufts, fieldRows, fencePosts, fenceRails };
}

function makeClouds(dataset: TrackDataset): InstanceTransform[] {
  const puffs: InstanceTransform[] = [];
  for (let i = 18; i < dataset.samples.length; i += 34) {
    const sample = dataset.samples[i];
    const side = i % 2 ? 1 : -1;
    const cx = sample.position.x + sample.right.x * side * 205;
    const cz = sample.position.z + sample.right.z * side * 205;
    const baseY = sample.position.y + 98 + (i % 3) * 7;
    const count = 5;
    for (let j = 0; j < count; j++) {
      const angle = (j / count) * Math.PI * 2;
      const radius = j === 0 ? 0 : 15 + (j % 2) * 8;
      puffs.push({
        position: new THREE.Vector3(cx + Math.cos(angle) * radius, baseY + (j % 3) * 2.5, cz + Math.sin(angle) * radius),
        rotation: new THREE.Euler(0, angle, 0),
        scale: new THREE.Vector3(24 + (j % 3) * 7, 8 + (j % 2) * 3, 15 + (j % 2) * 5),
      });
    }
  }
  return puffs;
}

function makeBarrierSegments(dataset: TrackDataset) {
  const segments = [];
  for (let i = 0; i < dataset.samples.length; i += 2) {
    const a = dataset.samples[i];
    const b = dataset.samples[(i + 2) % dataset.samples.length];
    for (const side of [-1, 1]) {
      const start = a.position.clone().addScaledVector(a.right, side * BARRIER_CENTER_OFFSET);
      const end = b.position.clone().addScaledVector(b.right, side * BARRIER_CENTER_OFFSET);
      const delta = end.clone().sub(start);
      const center = start.clone().add(end).multiplyScalar(0.5);
      const horizontalDistance = Math.hypot(delta.x, delta.z);
      segments.push({
        position: new THREE.Vector3(center.x, center.y + 0.73, center.z),
        yaw: Math.atan2(delta.x, delta.z),
        pitch: -Math.atan2(delta.y, horizontalDistance),
        halfLength: delta.length() * 0.5 + 0.2,
        color: a.t < 0.82 ? '#78817e' : '#776b59',
      });
    }
  }
  return segments;
}

// A continuous closed wall avoids exposed ends and gaps between tilted rail
// boxes. Its inner face overlaps the road edge and extends below the surface.
function makeBarrierCollision(dataset: TrackDataset): [Float32Array, Uint32Array] {
  const positions: number[] = [];
  const indices: number[] = [];
  const count = dataset.samples.length;
  const innerOffset = BARRIER_CENTER_OFFSET - BARRIER_THICKNESS / 2;
  const outerOffset = BARRIER_CENTER_OFFSET + BARRIER_THICKNESS / 2;

  for (const side of [-1, 1]) {
    const base = positions.length / 3;
    for (const sample of dataset.samples) {
      for (const [offset, height] of [
        [innerOffset, -1.2], [innerOffset, 1.55],
        [outerOffset, -1.2], [outerOffset, 1.55],
      ]) {
        positions.push(
          sample.position.x + sample.right.x * side * offset,
          sample.position.y + height,
          sample.position.z + sample.right.z * side * offset
        );
      }
    }
    const quad = (a: number, b: number, c: number, d: number) => {
      if (side === 1) indices.push(a, b, c, a, c, d);
      else indices.push(a, c, b, a, d, c);
    };
    for (let i = 0; i < count; i++) {
      const a = base + i * 4;
      const b = base + ((i + 1) % count) * 4;
      quad(a, a + 1, b + 1, b);             // inner face
      quad(a + 2, b + 2, b + 3, a + 3);     // outer face
      quad(a + 1, a + 3, b + 3, b + 1);     // top
      quad(a, b, b + 2, a + 2);             // bottom
    }
  }
  return [new Float32Array(positions), new Uint32Array(indices)];
}

function makeGuardrailTransforms(dataset: TrackDataset): InstanceTransform[] {
  return makeBarrierSegments(dataset).map((segment) => ({
    position: segment.position,
    rotation: new THREE.Euler(segment.pitch, segment.yaw, 0),
    scale: new THREE.Vector3(BARRIER_THICKNESS, 1.36, segment.halfLength * 2),
    color: new THREE.Color(segment.color),
  }));
}

export function AlpineGrandTourEnvironment({
  dataset,
  graphicsQuality,
  shadowsEnabled,
  reflectionsEnabled,
  weather,
  timeOfDay,
  activeCheckpointIndex,
  countdownTick,
}: AlpineGrandTourEnvironmentProps) {
  const { rapier } = useRapier();
  const atmosphere = useMemo(() => getAtmosphere(dataset.theme, weather, timeOfDay), [dataset, weather, timeOfDay]);
  const skyGeometry = useMemo(
    () => createAtmosphereDome(atmosphere.zenith, atmosphere.sky, atmosphere.fog),
    [atmosphere.zenith, atmosphere.sky, atmosphere.fog]
  );
  const roadGeometry = useMemo(() => createRoad(dataset), [dataset]);
  const terrainGeometry = useMemo(() => makeTerrain(dataset), [dataset]);
  const roadMaps = useMemo(makeRoadTexture, []);
  const terrainMaps = useMemo(makeTerrainTexture, []);
  const waterNormal = useMemo(makeWaterNormal, []);
  const bridgeCenters = useMemo(
    () => [123, 142, 160].map((i) => Math.round(i * TRACK_SAMPLES / 280)),
    []
  );
  const rivers = useMemo(() => bridgeCenters.map((i) => makeRiver(dataset, i)), [dataset, bridgeCenters]);
  const bridges = useMemo(() => bridgeCenters.map((i) => makeBridgeDeck(dataset, i)), [dataset, bridgeCenters]);
  const tunnelGeometry = useMemo(() => makeTunnel(dataset), [dataset]);
  const scenery = useMemo(() => makeScenery(dataset), [dataset]);
  const mountainGeometry = useMemo(makeMountainGeometry, []);
  const pineCanopyGeometry = useMemo(createPineCanopyGeometry, []);
  const broadleafGeometry = useMemo(createBroadleafCanopyGeometry, []);
  const grassGeometry = useMemo(createGrassTuftGeometry, []);
  const rockGeometry = useMemo(createNaturalRockGeometry, []);
  const mountainCollision = useMemo(
    () => makeInstancedTrimesh(mountainGeometry, scenery.mountains),
    [mountainGeometry, scenery.mountains]
  );
  const clouds = useMemo(() => makeClouds(dataset), [dataset]);
  const barrierCollision = useMemo(
    () => [...makeBarrierCollision(dataset), rapier.TriMeshFlags.FIX_INTERNAL_EDGES],
    [dataset, rapier]
  );
  const guardrails = useMemo(() => makeGuardrailTransforms(dataset), [dataset]);
  const { camera } = useThree();
  const shadowRef = useRef<THREE.DirectionalLight>(null);

  useEffect(() => () => {
    roadMaps.color.dispose(); roadMaps.normal.dispose(); roadMaps.roughness.dispose();
    terrainMaps.color.dispose(); terrainMaps.normal.dispose(); waterNormal.dispose();
    mountainGeometry.dispose(); pineCanopyGeometry.dispose(); broadleafGeometry.dispose(); grassGeometry.dispose(); rockGeometry.dispose();
  }, [roadMaps, terrainMaps, waterNormal, mountainGeometry, pineCanopyGeometry, broadleafGeometry, grassGeometry, rockGeometry]);
  useEffect(() => () => {
    roadGeometry.dispose(); terrainGeometry.dispose(); tunnelGeometry.dispose();
    rivers.forEach((geometry) => geometry.dispose());
    bridges.forEach((geometry) => geometry.dispose());
  }, [roadGeometry, terrainGeometry, tunnelGeometry, rivers, bridges]);
  useEffect(() => () => skyGeometry.dispose(), [skyGeometry]);

  useFrame((_, delta) => {
    waterNormal.offset.x = (waterNormal.offset.x + delta * 0.009) % 1;
    waterNormal.offset.y = (waterNormal.offset.y + delta * 0.014) % 1;
    const light = shadowRef.current;
    if (!light) return;
    const sx = Math.round(camera.position.x / 8) * 8;
    const sz = Math.round(camera.position.z / 8) * 8;
    light.position.set(sx + 95, 170, sz - 115);
    light.target.position.set(sx, 0, sz);
    light.target.updateMatrixWorld();
  });

  // Rapier recreates a trimesh when either argument changes identity.
  // Keep the typed arrays stable while telemetry and race state re-render the scene.
  const roadColliderArgs = useMemo(() => [
    roadGeometry.getAttribute('position').array as Float32Array,
    roadGeometry.index ? Uint32Array.from(roadGeometry.index.array) : new Uint32Array(),
  ] as [Float32Array, Uint32Array], [roadGeometry]);
  const terrainColliderArgs = useMemo(() => [
    terrainGeometry.getAttribute('position').array as Float32Array,
    terrainGeometry.index ? Uint32Array.from(terrainGeometry.index.array) : new Uint32Array(),
  ] as [Float32Array, Uint32Array], [terrainGeometry]);
  const tunnelColliderArgs = useMemo(() => [
    tunnelGeometry.getAttribute('position').array as Float32Array,
    tunnelGeometry.index ? Uint32Array.from(tunnelGeometry.index.array) : new Uint32Array(),
  ] as [Float32Array, Uint32Array], [tunnelGeometry]);
  const mountainColliderArgs = useMemo(() => [
    mountainCollision.positions, mountainCollision.indices,
  ] as [Float32Array, Uint32Array], [mountainCollision]);
  const shadowMapSize = graphicsQuality === 'ultra' ? 2048 : graphicsQuality === 'high' ? 1024 : 512;
  const bridgeSupports = bridgeCenters.flatMap((center) => {
    const sample = dataset.samples[center];
    return [-1, 1].flatMap((side) => [-2, 2].map((along) => {
      const point = sample.position.clone().addScaledVector(sample.tangent, along * 4).addScaledVector(sample.right, side * 10.5);
      const ground = getTerrainHeight(dataset, point.x, point.z);
      const h = Math.max(1.2, point.y - ground - 0.3);
      return { position: [point.x, ground + h / 2, point.z] as [number, number, number], height: h };
    }));
  });

  return (
    <group>
      <TracksideObstacles dataset={dataset} shadowsEnabled={shadowsEnabled} />
      <MapIdentityLandmarks dataset={dataset} shadowsEnabled={shadowsEnabled} reflectionsEnabled={reflectionsEnabled} />
      <mesh geometry={skyGeometry} scale={[1420 * dataset.worldScale, 1420 * dataset.worldScale, 1420 * dataset.worldScale]}>
        <meshBasicMaterial vertexColors side={THREE.BackSide} fog={false} depthWrite={false} />
      </mesh>
      <ambientLight intensity={atmosphere.ambientIntensity} color={atmosphere.fog} />
      <hemisphereLight args={[atmosphere.sky, dataset.theme.hemiGround, timeOfDay === 'night' ? 0.55 : 1.1]} />
      <directionalLight
        ref={shadowRef}
        position={[95, 170, -115]}
        intensity={atmosphere.sunIntensity * 0.78}
        color={atmosphere.sun}
        castShadow={shadowsEnabled}
        shadow-mapSize={[shadowMapSize, shadowMapSize]}
        shadow-camera-left={-100}
        shadow-camera-right={100}
        shadow-camera-top={100}
        shadow-camera-bottom={-100}
        shadow-camera-near={10}
        shadow-camera-far={360}
        shadow-bias={-0.00045}
      />
      <directionalLight position={[-100, 80, 110]} intensity={timeOfDay === 'night' ? 0.75 : 0.48} color={timeOfDay === 'night' ? '#527ab5' : '#d7e9ff'} />

      {/* Instanced soft cloud forms supplement the procedural daylight sky. */}
      <InstancedLayer transforms={clouds}>
        <sphereGeometry args={[1, 10, 7]} />
        <meshBasicMaterial color="#f6f8f5" transparent opacity={0.5} depthWrite={false} />
      </InstancedLayer>

      <RigidBody type="fixed" colliders={false} friction={0.95} restitution={0}>
        <TrimeshCollider args={roadColliderArgs} friction={0.95} restitution={0} />
      </RigidBody>
      <RigidBody type="fixed" colliders={false} friction={0.85} restitution={0}>
        <TrimeshCollider
          args={terrainColliderArgs}
          friction={0.85}
          restitution={0}
        />
      </RigidBody>
      <RigidBody type="fixed" colliders={false}>
        <AnyCollider shape="trimesh" args={barrierCollision} friction={0.06} restitution={0} />
      </RigidBody>
      <RigidBody type="fixed" position={[0, -12, 0]} colliders="cuboid" friction={0.8}>
        <mesh visible={false}>
          <boxGeometry args={[1200 * dataset.worldScale, 2, 1200 * dataset.worldScale]} />
          <meshBasicMaterial />
        </mesh>
      </RigidBody>

      <mesh geometry={terrainGeometry} receiveShadow={shadowsEnabled}>
        <meshStandardMaterial map={terrainMaps.color} normalMap={terrainMaps.normal} normalScale={new THREE.Vector2(0.28, 0.28)} vertexColors roughness={0.96} metalness={0.01} />
      </mesh>
      <mesh geometry={roadGeometry} receiveShadow={shadowsEnabled}>
        <meshPhysicalMaterial
          map={roadMaps.color}
          normalMap={roadMaps.normal}
          normalScale={new THREE.Vector2(0.16, 0.16)}
          roughnessMap={roadMaps.roughness}
          roughness={weather === 'rain' ? 0.25 : weather === 'overcast' ? 0.68 : 0.82}
          metalness={0.025}
          clearcoat={weather === 'rain' ? 0.72 : 0.1}
          clearcoatRoughness={weather === 'rain' ? 0.18 : 0.58}
          envMapIntensity={reflectionsEnabled ? 0.5 : 0.22}
        />
      </mesh>

      {rivers.map((geometry, i) => (
        <mesh key={`river-${i}`} geometry={geometry}>
          <meshPhysicalMaterial
            color="#4b92a7"
            normalMap={waterNormal}
            normalScale={new THREE.Vector2(0.18, 0.18)}
            roughness={reflectionsEnabled ? 0.2 : 0.34}
            metalness={0.12}
            clearcoat={reflectionsEnabled ? 0.82 : 0.4}
            clearcoatRoughness={0.24}
            envMapIntensity={reflectionsEnabled ? 0.7 : 0.25}
            side={THREE.DoubleSide}
          />
        </mesh>
      ))}
      {bridges.map((geometry, i) => (
        <mesh key={`bridge-deck-${i}`} geometry={geometry} castShadow receiveShadow={shadowsEnabled}>
          <meshStandardMaterial color="#888b82" roughness={0.72} metalness={0.06} />
        </mesh>
      ))}
      {bridgeSupports.map((support, i) => (
        <RigidBody key={`bridge-pier-${i}`} type="fixed" position={support.position} colliders={false}>
          <CuboidCollider args={[0.72, support.height / 2, 0.82]} friction={0.8} />
          <mesh castShadow receiveShadow={shadowsEnabled}>
            <boxGeometry args={[1.45, support.height, 1.65]} />
            <meshStandardMaterial color="#73766f" roughness={0.86} />
          </mesh>
        </RigidBody>
      ))}

      <mesh geometry={tunnelGeometry} castShadow receiveShadow={shadowsEnabled}>
        <meshStandardMaterial color="#555953" roughness={0.92} metalness={0.02} side={THREE.DoubleSide} />
      </mesh>
      <RigidBody type="fixed" colliders={false}>
        <TrimeshCollider
          args={tunnelColliderArgs}
        />
      </RigidBody>

      <InstancedLayer transforms={scenery.mountains} castShadow receiveShadow={shadowsEnabled}>
        <primitive object={mountainGeometry} attach="geometry" />
        <meshStandardMaterial vertexColors roughness={0.96} />
      </InstancedLayer>
      <RigidBody type="fixed" colliders={false} friction={0.92} restitution={0}>
        <TrimeshCollider args={mountainColliderArgs} friction={0.92} restitution={0} />
      </RigidBody>
      <InstancedLayer transforms={scenery.pineTrunks} castShadow>
        <cylinderGeometry args={[0.3, 0.56, 1, 12, 3]} />
        <meshStandardMaterial color="#584737" roughness={0.96} />
      </InstancedLayer>
      <InstancedLayer transforms={scenery.pineLower} castShadow>
        <primitive object={pineCanopyGeometry} attach="geometry" />
        <meshStandardMaterial roughness={0.94} />
      </InstancedLayer>
      <InstancedLayer transforms={scenery.pineUpper} castShadow>
        <primitive object={pineCanopyGeometry} attach="geometry" />
        <meshStandardMaterial roughness={0.94} />
      </InstancedLayer>
      <InstancedLayer transforms={scenery.rocks} castShadow receiveShadow={shadowsEnabled}>
        <primitive object={rockGeometry} attach="geometry" />
        <meshStandardMaterial roughness={0.98} />
      </InstancedLayer>
      <InstancedLayer transforms={scenery.shrubs}>
        <primitive object={broadleafGeometry} attach="geometry" />
        <meshStandardMaterial roughness={0.96} />
      </InstancedLayer>
      <InstancedLayer transforms={scenery.grassTufts}>
        <primitive object={grassGeometry} attach="geometry" />
        <meshStandardMaterial roughness={1} side={THREE.DoubleSide} />
      </InstancedLayer>
      <InstancedLayer transforms={scenery.fencePosts} castShadow>
        <boxGeometry args={[1, 1, 1]} />
        <meshStandardMaterial roughness={0.92} />
      </InstancedLayer>
      <InstancedLayer transforms={scenery.fenceRails} castShadow>
        <boxGeometry args={[1, 1, 1]} />
        <meshStandardMaterial roughness={0.9} />
      </InstancedLayer>
      <InstancedLayer transforms={scenery.fieldRows} receiveShadow={shadowsEnabled}>
        <planeGeometry args={[1, 1]} />
        <meshStandardMaterial roughness={0.95} side={THREE.DoubleSide} />
      </InstancedLayer>

      {/* Wooden and steel guardrail beams are batched into instanced draws. */}
      <InstancedLayer transforms={guardrails} castShadow={shadowsEnabled}>
        <boxGeometry args={[1, 1, 1]} />
        <meshStandardMaterial roughness={0.58} metalness={0.56} />
      </InstancedLayer>

      {dataset.checkpoints.map((checkpoint) => {
        const isNext = checkpoint.index === activeCheckpointIndex;
        const color = isNext ? '#f5d88b' : '#dce9e0';
        const sample = dataset.samples[Math.floor(checkpoint.t * dataset.samples.length) % dataset.samples.length];
        return (
          <group
            key={`checkpoint-${checkpoint.index}`}
            position={[checkpoint.position.x, checkpoint.position.y, checkpoint.position.z]}
            rotation={[-Math.asin(sample.tangent.y), checkpoint.yaw, 0]}
          >
            <mesh position={[-9.6, 3.2, 0]} castShadow={shadowsEnabled}>
              <boxGeometry args={[0.45, 6.4, 0.5]} />
              <meshStandardMaterial color={color} emissive={color} emissiveIntensity={isNext ? 0.22 : 0.02} />
            </mesh>
            <mesh position={[9.6, 3.2, 0]} castShadow={shadowsEnabled}>
              <boxGeometry args={[0.45, 6.4, 0.5]} />
              <meshStandardMaterial color={color} emissive={color} emissiveIntensity={isNext ? 0.22 : 0.02} />
            </mesh>
            <mesh position={[0, 6.35, 0]} castShadow={shadowsEnabled}>
              <boxGeometry args={[19.7, 0.55, 0.65]} />
              <meshStandardMaterial color="#4e5753" roughness={0.74} metalness={0.26} />
            </mesh>
            {checkpoint.isStartFinish && (
              <mesh position={[0, 0.08, 0]} rotation={[-Math.PI / 2, 0, 0]}>
                <planeGeometry args={[17.5, 3]} />
                <meshBasicMaterial color={countdownTick > 0 ? '#f3f4ee' : '#dadfd7'} />
              </mesh>
            )}
          </group>
        );
      })}
    </group>
  );
}
