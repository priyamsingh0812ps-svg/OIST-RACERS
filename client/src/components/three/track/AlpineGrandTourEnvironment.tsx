import { useEffect, useLayoutEffect, useMemo, useRef, type MutableRefObject } from 'react';
import { useFrame } from '@react-three/fiber';
import { AnyCollider, CuboidCollider, RigidBody, TrimeshCollider, useRapier } from '@react-three/rapier';
import * as THREE from 'three';
import type { EnvironmentTime, EnvironmentWeather, GraphicsQuality } from '../../../state/useGameStore';
import { createGrassTuftGeometry } from './proceduralAssets';
import { getAtmosphere } from './atmosphere';
import { TracksideObstacles } from './TracksideObstacles';
import { MapIdentityLandmarks } from './MapIdentityLandmarks';
import {
  HALF_ROAD_WIDTH,
  TRACK_SAMPLES,
  type TrackDataset,
} from '../../../maps/harborCircuitData';
import { resolveAlpineGraphicsProfile } from './alpine/alpineGraphicsProfile';
import { createAlpinePbrTextureSet } from './alpine/alpinePbrMaterials';
import { preloadAlpineGlbAssets, useAlpineGlbAssets } from './alpine/alpineGlbAssets';
import { AlpineInstancedScenery, type AlpineInstanceTransform } from './alpine/alpineInstancedScenery';
import { AlpineVolumetricClouds } from './alpine/AlpineVolumetricClouds';
import { AlpineLightingRig } from './alpine/AlpineLightingRig';
import { AlpineParticleSystem, type PlayerVisualSample } from './alpine/AlpineParticleSystem';
import { AlpinePostProcessing } from './alpine/AlpinePostProcessing';

preloadAlpineGlbAssets();

interface AlpineGrandTourEnvironmentProps {
  dataset: TrackDataset;
  graphicsQuality: GraphicsQuality;
  shadowsEnabled: boolean;
  reflectionsEnabled: boolean;
  particlesEnabled?: boolean;
  weather: EnvironmentWeather;
  timeOfDay: EnvironmentTime;
  activeCheckpointIndex: number;
  countdownTick: number;
  paused?: boolean;
  playerSampleRef?: MutableRefObject<PlayerVisualSample>;
}

const BARRIER_THICKNESS = 0.56;
const BARRIER_EDGE_OVERLAP = 0.12;
const BARRIER_CENTER_OFFSET = HALF_ROAD_WIDTH + BARRIER_THICKNESS / 2 - BARRIER_EDGE_OVERLAP;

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
  const grid = 177;
  const extent = 510 * dataset.worldScale;
  const positions = new Float32Array(grid * grid * 3);
  const colors = new Float32Array(grid * grid * 3);
  const uvs = new Float32Array(grid * grid * 2);
  const indices = new Uint32Array((grid - 1) * (grid - 1) * 6);
  const colorByRegion = [
    new THREE.Color('#7d827a'),
    new THREE.Color('#4d6f52'),
    new THREE.Color('#66795c'),
    new THREE.Color('#8e9663'),
    new THREE.Color('#787f73'),
  ];
  const bridges = [123, 142, 160].map((i) => dataset.samples[Math.round((i * TRACK_SAMPLES) / 280)]);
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
      uvs[uv] = x / (44 * dataset.worldScale);
      uvs[uv + 1] = z / (44 * dataset.worldScale);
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
  const uvs: number[] = [];
  const indices: number[] = [];
  for (let ring = 0; ring < rings.length; ring++) {
    for (let side = 0; side < sides; side++) {
      const angle = (side / sides) * Math.PI * 2;
      const ridge =
        0.78 +
        0.13 * Math.sin(angle * 2.7 + 0.7) +
        0.09 * Math.cos(angle * 5.3) +
        0.035 * Math.sin(angle * 11.1);
      const radius = rings[ring].radius * ridge * (1 + 0.025 * Math.sin(angle * 17 + ring * 2));
      const summitWave = 0.018 * Math.sin(angle * 3 + 0.7) + 0.012 * Math.cos(angle * 7.1);
      const y = rings[ring].y + (ring > 7 ? summitWave : 0);
      positions.push(Math.cos(angle) * radius, y, Math.sin(angle) * radius);
      uvs.push((side / sides) * 4, (ring / (rings.length - 1)) * 2);
      const snow = THREE.MathUtils.smoothstep(y + 0.035 * Math.sin(angle * 13), 0.31, 0.48);
      const stone = new THREE.Color('#8e8e84').multiplyScalar(0.86 + 0.14 * Math.sin(angle * 5 + ring * 0.7));
      stone.lerp(new THREE.Color('#eef2ec'), snow);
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
  uvs.push(2, 2.2);
  colors.push(0.92, 0.94, 0.93);
  const lastRing = (rings.length - 1) * sides;
  for (let side = 0; side < sides; side++) {
    indices.push(lastRing + side, peak, lastRing + ((side + 1) % sides));
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

function makeInstancedTrimesh(geometry: THREE.BufferGeometry, transforms: AlpineInstanceTransform[]) {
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
  const uvs: number[] = [];
  const indices: number[] = [];
  for (let row = -4; row <= 4; row++) {
    const sample = dataset.samples[(centerIndex + row + TRACK_SAMPLES) % TRACK_SAMPLES];
    const left = sample.position.clone().addScaledVector(sample.right, -9.05);
    const right = sample.position.clone().addScaledVector(sample.right, 9.05);
    positions.push(left.x, left.y + 0.053, left.z, right.x, right.y + 0.053, right.z);
    uvs.push(0, (row + 4) / 4, 1, (row + 4) / 4);
    if (row < 4) {
      const a = (row + 4) * 2;
      indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

function makeTunnel(dataset: TrackDataset): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const start = Math.round((238 * TRACK_SAMPLES) / 280);
  const end = Math.round((257 * TRACK_SAMPLES) / 280);
  const arcSteps = 14;
  for (let row = start; row <= end; row++) {
    const sample = dataset.samples[row];
    const v = (row - start) / Math.max(1, end - start);
    for (let j = 0; j <= arcSteps; j++) {
      const angle = Math.PI - (Math.PI * j) / arcSteps;
      const lateral = 10.4 * Math.cos(angle);
      const rise = 8.6 * Math.sin(angle);
      const point = sample.position.clone().addScaledVector(sample.right, lateral);
      positions.push(point.x, point.y + rise, point.z);
      uvs.push(j / arcSteps, v);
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
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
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
    const center = Math.round((legacyCenter * TRACK_SAMPLES) / 280);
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
  const pineTrunks: AlpineInstanceTransform[] = [];
  const pineCanopies: AlpineInstanceTransform[] = [];
  const mountains: AlpineInstanceTransform[] = [];
  const rocks: AlpineInstanceTransform[] = [];
  const shrubs: AlpineInstanceTransform[] = [];
  const grassTufts: AlpineInstanceTransform[] = [];
  const fieldRows: AlpineInstanceTransform[] = [];
  const fencePosts: AlpineInstanceTransform[] = [];
  const fenceRails: AlpineInstanceTransform[] = [];
  const roadsideMarkers: AlpineInstanceTransform[] = [];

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
          color: new THREE.Color(['#9aa096', '#b0afa2', '#899697'][Math.floor(random() * 3)]),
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
            color: new THREE.Color('#7a6244'),
          });
          if (i % 10 === 0) {
            fenceRails.push({
              position: new THREE.Vector3(x, getTerrainHeight(dataset, x, z) + 0.95, z),
              rotation: new THREE.Euler(0, yaw, 0),
              scale: new THREE.Vector3(0.14, 0.12, 16),
              color: new THREE.Color('#8e704c'),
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

    if (region === 1 || (region === 2 && i % 8 === 0)) {
      const lanes = region === 1 ? [18, 35, 54] : [26, 48];
      for (const side of [-1, 1]) {
        for (const lane of lanes) {
          const lateral = side * (lane + random() * 8);
          const x = sample.position.x + sample.right.x * lateral;
          const z = sample.position.z + sample.right.z * lateral;
          const h = 9 + random() * 6.5;
          const s = 0.82 + random() * 0.68;
          const base = getTerrainHeight(dataset, x, z);
          const yaw = random() * Math.PI * 2;
          pineTrunks.push({
            position: new THREE.Vector3(x, base + h * 0.3, z),
            rotation: new THREE.Euler(0, yaw, 0),
            scale: new THREE.Vector3(0.85 * s, h * 0.62, 0.85 * s),
            color: new THREE.Color('#f4ede4'),
          });
          pineCanopies.push({
            position: new THREE.Vector3(x, base + h * 0.63, z),
            rotation: new THREE.Euler(0, yaw, 0),
            scale: new THREE.Vector3(2.85 * s, h * 0.68, 2.85 * s),
            color: new THREE.Color(['#eef6ec', '#d7ead5', '#f3f2dc'][Math.floor(random() * 3)]),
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
          position: new THREE.Vector3(x, getTerrainHeight(dataset, x, z) + size * 0.36, z),
          rotation: new THREE.Euler(random() * 0.25, random() * Math.PI, random() * 0.2),
          scale: new THREE.Vector3(size * 1.35, size, size),
          color: new THREE.Color(['#edf0ea', '#d6dad4', '#e5dfd3'][Math.floor(random() * 3)]),
        });
      }
    }

    if (i % 2 === 0 && (region === 2 || region === 3 || region === 4)) {
      for (const side of [-1, 1]) {
        const lateral = side * (14 + random() * 8);
        const x = sample.position.x + sample.right.x * lateral;
        const z = sample.position.z + sample.right.z * lateral;
        const size = 1.05 + random() * 1.85;
        shrubs.push({
          position: new THREE.Vector3(x, getTerrainHeight(dataset, x, z) + size * 0.34, z),
          rotation: new THREE.Euler(0, random() * Math.PI, 0),
          scale: new THREE.Vector3(size, size * 0.9, size),
          color: new THREE.Color(region === 3 ? '#f4f0cb' : '#dcead8'),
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

    // Emissive roadside reflector posts outside the guardrails (never inside driveable track)
    if (i % 12 === 0) {
      const markerOffset = BARRIER_CENTER_OFFSET + 0.95;
      for (const side of [-1, 1]) {
        const px = sample.position.x + sample.right.x * side * markerOffset;
        const pz = sample.position.z + sample.right.z * side * markerOffset;
        roadsideMarkers.push({
          position: new THREE.Vector3(px, sample.position.y + 0.02, pz),
          rotation: new THREE.Euler(0, sample.yaw + (side > 0 ? Math.PI : 0), 0),
          scale: new THREE.Vector3(1, 1, 1),
        });
      }
    }
  }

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

  return {
    pineTrunks,
    pineCanopies,
    mountains,
    rocks,
    shrubs,
    grassTufts,
    fieldRows,
    fencePosts,
    fenceRails,
    roadsideMarkers,
  };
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

// Preserved continuous closed wall collider for Priyam Grand Tour track boundaries.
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
      quad(a, a + 1, b + 1, b);
      quad(a + 2, b + 2, b + 3, a + 3);
      quad(a + 1, a + 3, b + 3, b + 1);
      quad(a, b, b + 2, a + 2);
    }
  }
  return [new Float32Array(positions), new Uint32Array(indices)];
}

function makeGuardrailTransforms(dataset: TrackDataset): AlpineInstanceTransform[] {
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
  particlesEnabled = true,
  weather,
  timeOfDay,
  activeCheckpointIndex,
  countdownTick,
  paused = false,
  playerSampleRef,
}: AlpineGrandTourEnvironmentProps) {
  const { rapier } = useRapier();
  const profile = useMemo(
    () =>
      resolveAlpineGraphicsProfile(
        graphicsQuality,
        shadowsEnabled,
        reflectionsEnabled,
        particlesEnabled
      ),
    [graphicsQuality, shadowsEnabled, reflectionsEnabled, particlesEnabled]
  );

  const atmosphere = useMemo(
    () => getAtmosphere(dataset.theme, weather, timeOfDay),
    [dataset, weather, timeOfDay]
  );

  const pbrTextures = useMemo(
    () => createAlpinePbrTextureSet(profile.textureSize, profile.textureAnisotropy),
    [profile.textureSize, profile.textureAnisotropy]
  );

  const glbAssets = useAlpineGlbAssets();

  const roadGeometry = useMemo(() => createRoad(dataset), [dataset]);
  const terrainGeometry = useMemo(() => makeTerrain(dataset), [dataset]);
  const bridgeCenters = useMemo(
    () => [123, 142, 160].map((i) => Math.round((i * TRACK_SAMPLES) / 280)),
    []
  );
  const rivers = useMemo(() => bridgeCenters.map((i) => makeRiver(dataset, i)), [dataset, bridgeCenters]);
  const bridges = useMemo(() => bridgeCenters.map((i) => makeBridgeDeck(dataset, i)), [dataset, bridgeCenters]);
  const tunnelGeometry = useMemo(() => makeTunnel(dataset), [dataset]);
  const scenery = useMemo(() => makeScenery(dataset), [dataset]);
  const mountainGeometry = useMemo(makeMountainGeometry, []);
  const grassGeometry = useMemo(createGrassTuftGeometry, []);
  const mountainCollision = useMemo(
    () => makeInstancedTrimesh(mountainGeometry, scenery.mountains),
    [mountainGeometry, scenery.mountains]
  );
  const barrierCollision = useMemo(
    () => [...makeBarrierCollision(dataset), rapier.TriMeshFlags.FIX_INTERNAL_EDGES],
    [dataset, rapier]
  );
  const guardrails = useMemo(() => makeGuardrailTransforms(dataset), [dataset]);

  useEffect(() => () => pbrTextures.dispose(), [pbrTextures]);
  useEffect(
    () => () => {
      mountainGeometry.dispose();
      grassGeometry.dispose();
    },
    [mountainGeometry, grassGeometry]
  );
  useEffect(
    () => () => {
      roadGeometry.dispose();
      terrainGeometry.dispose();
      tunnelGeometry.dispose();
      rivers.forEach((geometry) => geometry.dispose());
      bridges.forEach((geometry) => geometry.dispose());
    },
    [roadGeometry, terrainGeometry, tunnelGeometry, rivers, bridges]
  );

  useFrame((_, delta) => {
    pbrTextures.waterNormal.offset.x = (pbrTextures.waterNormal.offset.x + delta * 0.011) % 1;
    pbrTextures.waterNormal.offset.y = (pbrTextures.waterNormal.offset.y + delta * 0.016) % 1;
  });

  // Keep Rapier collider typed arrays stable across UI re-renders.
  const roadColliderArgs = useMemo(
    () =>
      [
        roadGeometry.getAttribute('position').array as Float32Array,
        roadGeometry.index ? Uint32Array.from(roadGeometry.index.array) : new Uint32Array(),
      ] as [Float32Array, Uint32Array],
    [roadGeometry]
  );
  const terrainColliderArgs = useMemo(
    () =>
      [
        terrainGeometry.getAttribute('position').array as Float32Array,
        terrainGeometry.index ? Uint32Array.from(terrainGeometry.index.array) : new Uint32Array(),
      ] as [Float32Array, Uint32Array],
    [terrainGeometry]
  );
  const tunnelColliderArgs = useMemo(
    () =>
      [
        tunnelGeometry.getAttribute('position').array as Float32Array,
        tunnelGeometry.index ? Uint32Array.from(tunnelGeometry.index.array) : new Uint32Array(),
      ] as [Float32Array, Uint32Array],
    [tunnelGeometry]
  );
  const mountainColliderArgs = useMemo(
    () => [mountainCollision.positions, mountainCollision.indices] as [Float32Array, Uint32Array],
    [mountainCollision]
  );

  const bridgeSupports = useMemo(
    () =>
      bridgeCenters.flatMap((center) => {
        const sample = dataset.samples[center];
        return [-1, 1].flatMap((side) =>
          [-2, 2].map((along) => {
            const point = sample.position
              .clone()
              .addScaledVector(sample.tangent, along * 4)
              .addScaledVector(sample.right, side * 10.5);
            const ground = getTerrainHeight(dataset, point.x, point.z);
            const h = Math.max(1.2, point.y - ground - 0.3);
            return {
              position: [point.x, ground + h / 2, point.z] as [number, number, number],
              height: h,
            };
          })
        );
      }),
    [bridgeCenters, dataset]
  );

  // Frustum-culled mountain instances grouped smoothly
  const mountainMeshRef = useMemo(
    () => ({
      items: scenery.mountains,
    }),
    [scenery.mountains]
  );

  return (
    <group>
      <TracksideObstacles dataset={dataset} shadowsEnabled={profile.shadowsEnabled} />
      <MapIdentityLandmarks
        dataset={dataset}
        shadowsEnabled={profile.shadowsEnabled}
        reflectionsEnabled={profile.reflectionsEnabled}
      />

      {/* Directional Shadows + Spherical Harmonics LightProbe Global Illumination */}
      <AlpineLightingRig
        dataset={dataset}
        profile={profile}
        atmosphere={atmosphere}
        weather={weather}
        timeOfDay={timeOfDay}
      />

      {/* Volumetric 3D GLSL Cloud Layer (raymarched on High Quality, simplified on Android) */}
      <AlpineVolumetricClouds
        dataset={dataset}
        profile={profile}
        weather={weather}
        timeOfDay={timeOfDay}
        sunColor={atmosphere.sun}
      />

      {/* Preserved Rapier Physics Colliders */}
      <RigidBody type="fixed" colliders={false} friction={0.95} restitution={0}>
        <TrimeshCollider args={roadColliderArgs} friction={0.95} restitution={0} />
      </RigidBody>
      <RigidBody type="fixed" colliders={false} friction={0.85} restitution={0}>
        <TrimeshCollider args={terrainColliderArgs} friction={0.85} restitution={0} />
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

      {/* PBR Alpine Terrain with Albedo, Normal, Roughness & Ambient Occlusion */}
      <mesh geometry={terrainGeometry} receiveShadow={profile.shadowsEnabled}>
        <meshStandardMaterial
          map={pbrTextures.terrain.map}
          normalMap={pbrTextures.terrain.normalMap}
          normalScale={new THREE.Vector2(0.55, 0.55)}
          roughnessMap={pbrTextures.terrain.roughnessMap}
          aoMap={pbrTextures.terrain.aoMap}
          aoMapIntensity={0.65}
          vertexColors
          roughness={0.94}
          metalness={0.01}
        />
      </mesh>

      {/* PBR Asphalt Road with Micro-Aggregate Normal, Tire Wear Roughness, AO & Rain Clearcoat */}
      <mesh geometry={roadGeometry} receiveShadow={profile.shadowsEnabled}>
        <meshPhysicalMaterial
          map={pbrTextures.road.map}
          normalMap={pbrTextures.road.normalMap}
          normalScale={new THREE.Vector2(0.32, 0.32)}
          roughnessMap={pbrTextures.road.roughnessMap}
          aoMap={pbrTextures.road.aoMap}
          aoMapIntensity={0.55}
          roughness={weather === 'rain' ? 0.22 : weather === 'overcast' ? 0.64 : 0.78}
          metalness={0.03}
          clearcoat={weather === 'rain' ? 0.8 : profile.reflectionsEnabled ? 0.16 : 0.04}
          clearcoatRoughness={weather === 'rain' ? 0.14 : 0.48}
          envMapIntensity={profile.reflectionsEnabled ? 0.75 : 0.28}
        />
      </mesh>

      {/* River Water with Animated Normal Map & Fresnel/SSR Reflection */}
      {rivers.map((geometry, i) => (
        <mesh key={`river-${i}`} geometry={geometry}>
          <meshPhysicalMaterial
            color="#3d879d"
            normalMap={pbrTextures.waterNormal}
            normalScale={new THREE.Vector2(0.28, 0.28)}
            roughness={profile.reflectionsEnabled ? 0.14 : 0.3}
            metalness={0.14}
            clearcoat={profile.reflectionsEnabled ? 0.9 : 0.42}
            clearcoatRoughness={0.18}
            envMapIntensity={profile.reflectionsEnabled ? 0.95 : 0.35}
            side={THREE.DoubleSide}
          />
        </mesh>
      ))}

      {/* Concrete Bridge Decks & Piers with PBR Concrete Normal/Roughness/AO */}
      {bridges.map((geometry, i) => (
        <mesh
          key={`bridge-deck-${i}`}
          geometry={geometry}
          castShadow={profile.shadowsEnabled}
          receiveShadow={profile.shadowsEnabled}
        >
          <meshStandardMaterial
            map={pbrTextures.concrete.map}
            normalMap={pbrTextures.concrete.normalMap}
            normalScale={new THREE.Vector2(0.4, 0.4)}
            roughnessMap={pbrTextures.concrete.roughnessMap}
            aoMap={pbrTextures.concrete.aoMap}
            roughness={0.74}
            metalness={0.06}
          />
        </mesh>
      ))}
      {bridgeSupports.map((support, i) => (
        <RigidBody key={`bridge-pier-${i}`} type="fixed" position={support.position} colliders={false}>
          <CuboidCollider args={[0.72, support.height / 2, 0.82]} friction={0.8} />
          <mesh castShadow={profile.shadowsEnabled} receiveShadow={profile.shadowsEnabled}>
            <boxGeometry args={[1.45, support.height, 1.65]} />
            <meshStandardMaterial
              map={pbrTextures.concrete.map}
              normalMap={pbrTextures.concrete.normalMap}
              roughnessMap={pbrTextures.concrete.roughnessMap}
              roughness={0.84}
            />
          </mesh>
        </RigidBody>
      ))}

      {/* Stone-Lined Alpine Tunnel with Emissive Ceiling & Side Guide Lights */}
      <mesh
        geometry={tunnelGeometry}
        castShadow={profile.shadowsEnabled}
        receiveShadow={profile.shadowsEnabled}
      >
        <meshStandardMaterial
          map={pbrTextures.tunnel.map}
          normalMap={pbrTextures.tunnel.normalMap}
          normalScale={new THREE.Vector2(0.55, 0.55)}
          roughnessMap={pbrTextures.tunnel.roughnessMap}
          aoMap={pbrTextures.tunnel.aoMap}
          emissive="#ffae5c"
          emissiveMap={pbrTextures.tunnel.emissiveMap}
          emissiveIntensity={profile.bloomEnabled ? 1.45 : 0.85}
          roughness={0.9}
          metalness={0.04}
          side={THREE.DoubleSide}
        />
      </mesh>
      <RigidBody type="fixed" colliders={false}>
        <TrimeshCollider args={tunnelColliderArgs} />
      </RigidBody>

      {/* Instanced Mountains with Rock PBR Strata Normals, AO & Vertex Snow */}
      <MountainInstancedMesh
        items={mountainMeshRef.items}
        geometry={mountainGeometry}
        rockBundle={pbrTextures.rock}
        shadowsEnabled={profile.shadowsEnabled}
      />
      <RigidBody type="fixed" colliders={false} friction={0.92} restitution={0}>
        <TrimeshCollider args={mountainColliderArgs} friction={0.92} restitution={0} />
      </RigidBody>

      {/* GLB-Driven GPU Instanced Scenery with Spatial Frustum Culling & Distance LOD */}
      <AlpineInstancedScenery
        profile={profile}
        assets={glbAssets}
        rockBundle={pbrTextures.rock}
        timberBundle={pbrTextures.timber}
        grassGeometry={grassGeometry}
        pineTrunks={scenery.pineTrunks}
        pineCanopies={scenery.pineCanopies}
        rocks={scenery.rocks}
        shrubs={scenery.shrubs}
        grassTufts={scenery.grassTufts}
        fencePosts={scenery.fencePosts}
        fenceRails={scenery.fenceRails}
        fieldRows={scenery.fieldRows}
        roadsideMarkers={scenery.roadsideMarkers}
        guardrails={guardrails}
      />

      {/* Emissive Checkpoints (catch Bloom cleanly without washing out the scene) */}
      {dataset.checkpoints.map((checkpoint) => {
        const isNext = checkpoint.index === activeCheckpointIndex;
        const color = isNext ? '#ffd26a' : '#dce9e0';
        const sample =
          dataset.samples[Math.floor(checkpoint.t * dataset.samples.length) % dataset.samples.length];
        return (
          <group
            key={`checkpoint-${checkpoint.index}`}
            position={[checkpoint.position.x, checkpoint.position.y, checkpoint.position.z]}
            rotation={[-Math.asin(sample.tangent.y), checkpoint.yaw, 0]}
          >
            <mesh position={[-9.6, 3.2, 0]} castShadow={profile.shadowsEnabled}>
              <boxGeometry args={[0.45, 6.4, 0.5]} />
              <meshStandardMaterial
                color={color}
                emissive={color}
                emissiveIntensity={isNext ? (profile.bloomEnabled ? 1.5 : 0.75) : 0.06}
                toneMapped={!isNext}
              />
            </mesh>
            <mesh position={[9.6, 3.2, 0]} castShadow={profile.shadowsEnabled}>
              <boxGeometry args={[0.45, 6.4, 0.5]} />
              <meshStandardMaterial
                color={color}
                emissive={color}
                emissiveIntensity={isNext ? (profile.bloomEnabled ? 1.5 : 0.75) : 0.06}
                toneMapped={!isNext}
              />
            </mesh>
            <mesh position={[0, 6.35, 0]} castShadow={profile.shadowsEnabled}>
              <boxGeometry args={[19.7, 0.55, 0.65]} />
              <meshStandardMaterial color="#4e5753" roughness={0.68} metalness={0.32} />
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

      {/* Pooled GPU Particle System: Tire/Drift Smoke, Road Dust, Boost, Env Dust & Falling Leaves */}
      {playerSampleRef && (
        <AlpineParticleSystem
          profile={profile}
          playerSampleRef={playerSampleRef}
          weather={weather}
          timeOfDay={timeOfDay}
          paused={paused}
        />
      )}

      {/* Post-Processing Pipeline: Depth-Based Screen Space Reflections, Bloom & ACES Filmic */}
      <AlpinePostProcessing profile={profile} weather={weather} />
    </group>
  );
}

function MountainInstancedMesh({
  items,
  geometry,
  rockBundle,
  shadowsEnabled,
}: {
  items: AlpineInstanceTransform[];
  geometry: THREE.BufferGeometry;
  rockBundle: ReturnType<typeof createAlpinePbrTextureSet>['rock'];
  shadowsEnabled: boolean;
}) {
  const mat = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        map: rockBundle.map,
        normalMap: rockBundle.normalMap,
        normalScale: new THREE.Vector2(0.75, 0.75),
        roughnessMap: rockBundle.roughnessMap,
        aoMap: rockBundle.aoMap,
        aoMapIntensity: 0.6,
        vertexColors: true,
        roughness: 0.94,
        metalness: 0.02,
      }),
    [rockBundle]
  );

  useEffect(() => () => mat.dispose(), [mat]);

  if (items.length === 0) return null;
  return (
    <MountainInstanceInner
      items={items}
      geometry={geometry}
      material={mat}
      shadowsEnabled={shadowsEnabled}
    />
  );
}

function MountainInstanceInner({
  items,
  geometry,
  material,
  shadowsEnabled,
}: {
  items: AlpineInstanceTransform[];
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
  shadowsEnabled: boolean;
}) {
  const ref = useRef<THREE.InstancedMesh>(null);

  useLayoutEffect(() => {
    const mesh = ref.current;
    if (!mesh) return;
    const dummy = new THREE.Object3D();
    items.forEach((item, idx) => {
      dummy.position.copy(item.position);
      dummy.rotation.copy(item.rotation);
      dummy.scale.copy(item.scale);
      dummy.updateMatrix();
      mesh.setMatrixAt(idx, dummy.matrix);
      if (item.color) mesh.setColorAt(idx, item.color);
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
  }, [items]);

  return (
    <instancedMesh
      ref={ref}
      args={[geometry, material, items.length]}
      castShadow={shadowsEnabled}
      receiveShadow={shadowsEnabled}
      frustumCulled
    />
  );
}
