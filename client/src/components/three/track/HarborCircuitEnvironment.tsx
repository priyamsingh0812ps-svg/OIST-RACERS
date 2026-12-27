import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { Text } from '@react-three/drei';
import { CuboidCollider, RigidBody, TrimeshCollider } from '@react-three/rapier';
import {
  BARRIER_OFFSET,
  HALF_ROAD_WIDTH,
  HARBOR_CIRCUIT,
  LIGHT_OFFSET,
  TRACK_SAMPLES,
  type TrackDataset,
} from '../../../maps/harborCircuitData';
import type { GraphicsQuality } from '../../../state/useGameStore';
import type { EnvironmentTime, EnvironmentWeather } from '../../../state/useGameStore';
import { createBroadleafCanopyGeometry } from './proceduralAssets';
import { TracksideObstacles } from './TracksideObstacles';
import { MapIdentityLandmarks } from './MapIdentityLandmarks';
import { getAtmosphere } from './atmosphere';

interface HarborCircuitEnvironmentProps {
  dataset?: TrackDataset;
  graphicsQuality: GraphicsQuality;
  shadowsEnabled: boolean;
  reflectionsEnabled: boolean;
  weather: EnvironmentWeather;
  timeOfDay: EnvironmentTime;
  activeCheckpointIndex: number;
  countdownTick?: number; // 3, 2, 1, or 0 (GO)
  isDragMode?: boolean;
}

function HarborCloudBank({ dataset, quality, timeOfDay, weather }: {
  dataset: TrackDataset;
  quality: GraphicsQuality;
  timeOfDay: EnvironmentTime;
  weather: EnvironmentWeather;
}) {
  const ref = useRef<THREE.InstancedMesh>(null);
  const transforms = useMemo(() => {
    const items: { position: THREE.Vector3; scale: THREE.Vector3; rotation: THREE.Euler }[] = [];
    const stride = quality === 'low' ? 40 : quality === 'medium' ? 32 : 24;
    for (let i = 12; i < dataset.samples.length; i += stride) {
      const sample = dataset.samples[i];
      const side = i % 2 === 0 ? 1 : -1;
      const center = sample.position.clone().addScaledVector(sample.right, side * (170 + (i % 5) * 7));
      const puffCount = quality === 'low' ? 3 : 5;
      for (let j = 0; j < puffCount; j++) {
        const angle = (j / puffCount) * Math.PI * 2;
        const radius = j === 0 ? 0 : 17 + (j % 2) * 7;
        items.push({
          position: new THREE.Vector3(center.x + Math.cos(angle) * radius, 92 + (j % 3) * 3.5, center.z + Math.sin(angle) * radius),
          scale: new THREE.Vector3(22 + (j % 3) * 7, 6 + (j % 2) * 2, 14 + (j % 2) * 4),
          rotation: new THREE.Euler(0, angle, 0),
        });
      }
    }
    return items;
  }, [dataset, quality]);
  useLayoutEffect(() => {
    const mesh = ref.current;
    if (!mesh) return;
    const dummy = new THREE.Object3D();
    transforms.forEach((item, index) => {
      dummy.position.copy(item.position);
      dummy.scale.copy(item.scale);
      dummy.rotation.copy(item.rotation);
      dummy.updateMatrix();
      mesh.setMatrixAt(index, dummy.matrix);
    });
    mesh.instanceMatrix.needsUpdate = true;
  }, [transforms]);
  const cloudColor = timeOfDay === 'night' ? '#758196' : weather === 'overcast' || weather === 'rain' ? '#c4cbd0' : '#f3f6f4';
  return <instancedMesh ref={ref} args={[undefined, undefined, transforms.length]} frustumCulled={false}>
    <sphereGeometry args={[1, 14, 10]} />
    <meshBasicMaterial color={cloudColor} transparent opacity={weather === 'clear' ? 0.42 : 0.62} depthWrite={false} />
  </instancedMesh>;
}

/**
 * Generates an optimized 4-lane asphalt + lane markings texture in memory
 * so the entire closed-loop road renders in a single draw call.
 */
function createAsphaltRoadTexture(): { color: THREE.CanvasTexture; normal: THREE.CanvasTexture; roughness: THREE.CanvasTexture } {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    // Base tarmac — mid-value so PBR lighting can read grain and lane paint
    ctx.fillStyle = '#2c3548';
    ctx.fillRect(0, 0, 512, 512);

    // Subtle aggregate grain
    for (let i = 0; i < 4500; i++) {
      const x = (i * 73) % 512;
      const y = (i * 139) % 512;
      ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.07)' : 'rgba(0,0,0,0.1)';
      ctx.fillRect(x, y, 2, 2);
    }

    // Darkened tire wear grooves across all 4 lanes
    ctx.fillStyle = 'rgba(12, 16, 28, 0.22)';
    [82, 192, 320, 430].forEach((laneCenter) => {
      ctx.fillRect(laneCenter - 26, 0, 14, 512);
      ctx.fillRect(laneCenter + 12, 0, 14, 512);
    });

    // Outer solid white/cyan edge lines
    ctx.fillStyle = '#e2e8f0';
    ctx.fillRect(22, 0, 7, 512);
    ctx.fillRect(483, 0, 7, 512);

    // Twin amber center highway divider
    ctx.fillStyle = '#f59e0b';
    ctx.fillRect(249, 0, 5, 512);
    ctx.fillRect(258, 0, 5, 512);

    // Dashed lane dividers (Lane 1|2 and Lane 3|4)
    ctx.fillStyle = '#cbd5e1';
    for (let y = 16; y < 512; y += 96) {
      ctx.fillRect(136, y, 5, 52);
      ctx.fillRect(371, y, 5, 52);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 8;
  tex.colorSpace = THREE.SRGBColorSpace;
  const normalCanvas = document.createElement('canvas');
  normalCanvas.width = normalCanvas.height = 256;
  const normalCtx = normalCanvas.getContext('2d');
  if (normalCtx) {
    normalCtx.fillStyle = 'rgb(128,128,255)'; normalCtx.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 2200; i++) {
      const value = i % 2 ? 118 : 139;
      normalCtx.fillStyle = `rgba(${value},${256 - value},252,.24)`;
      normalCtx.fillRect((i * 47) % 256, (i * 89) % 256, 2, 1);
    }
  }
  const normal = new THREE.CanvasTexture(normalCanvas);
  normal.wrapS = normal.wrapT = THREE.RepeatWrapping;
  normal.anisotropy = 4;

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = roughCanvas.height = 128;
  const roughCtx = roughCanvas.getContext('2d');
  if (roughCtx) {
    roughCtx.fillStyle = '#c8c8c8'; roughCtx.fillRect(0, 0, 128, 128);
    for (let i = 0; i < 1500; i++) {
      const value = 135 + ((i * 37) % 96);
      roughCtx.fillStyle = `rgb(${value},${value},${value})`;
      roughCtx.fillRect((i * 31) % 128, (i * 73) % 128, 2, 2);
    }
  }
  const roughness = new THREE.CanvasTexture(roughCanvas);
  roughness.wrapS = roughness.wrapT = THREE.RepeatWrapping;
  return { color: tex, normal, roughness };
}

function createCheckeredLineTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const cols = 16;
    const rows = 4;
    const cw = canvas.width / cols;
    const ch = canvas.height / rows;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        ctx.fillStyle = (r + c) % 2 === 0 ? '#f8fafc' : '#0f172a';
        ctx.fillRect(c * cw, r * ch, cw, ch);
      }
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createFacadeMaps(): { color: THREE.CanvasTexture; emissive: THREE.CanvasTexture } {
  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = 256; colorCanvas.height = 512;
  const colorCtx = colorCanvas.getContext('2d');
  const emissiveCanvas = document.createElement('canvas');
  emissiveCanvas.width = 256; emissiveCanvas.height = 512;
  const emissiveCtx = emissiveCanvas.getContext('2d');
  if (colorCtx && emissiveCtx) {
    colorCtx.fillStyle = '#394452'; colorCtx.fillRect(0, 0, 256, 512);
    emissiveCtx.fillStyle = '#000'; emissiveCtx.fillRect(0, 0, 256, 512);
    for (let row = 0; row < 20; row++) {
      for (let col = 0; col < 10; col++) {
        const x = 8 + col * 25, y = 6 + row * 25;
        const lit = ((row * 17 + col * 29) % 11) < 4;
        colorCtx.fillStyle = '#172435'; colorCtx.fillRect(x - 2, y - 2, 19, 19);
        colorCtx.fillStyle = lit ? '#d3bd8a' : '#263d50'; colorCtx.fillRect(x, y, 15, 15);
        colorCtx.fillStyle = 'rgba(196,224,239,.28)'; colorCtx.fillRect(x, y, 2, 15);
        if (lit) {
          emissiveCtx.fillStyle = (row + col) % 3 === 0 ? '#b88042' : '#83968c';
          emissiveCtx.fillRect(x + 1, y + 1, 13, 13);
        }
      }
      colorCtx.fillStyle = 'rgba(8,13,20,.55)'; colorCtx.fillRect(0, row * 25 + 21, 256, 4);
    }
  }
  const color = new THREE.CanvasTexture(colorCanvas);
  color.colorSpace = THREE.SRGBColorSpace; color.anisotropy = 4;
  const emissive = new THREE.CanvasTexture(emissiveCanvas);
  emissive.colorSpace = THREE.SRGBColorSpace; emissive.anisotropy = 4;
  return { color, emissive };
}

function createCoastalGroundTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 512;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#52634d'; ctx.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 7200; i++) {
      const x = (i * 73) % 512, y = (i * 139) % 512;
      const palette = i % 5;
      ctx.fillStyle = palette < 3 ? 'rgba(37,73,42,.18)' : palette === 3 ? 'rgba(139,129,87,.16)' : 'rgba(197,187,144,.1)';
      ctx.beginPath();
      ctx.ellipse(x, y, 1 + (i % 4), 1 + (i % 3), (i % 7) * 0.3, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(42, 42);
  texture.anisotropy = 4;
  return texture;
}

function buildRoadGeometry(dataset: TrackDataset): THREE.BufferGeometry {
  const { samples } = dataset;
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= samples.length; i++) {
    const s = samples[i % samples.length];
    const left = s.position.clone().addScaledVector(s.right, -HALF_ROAD_WIDTH);
    const right = s.position.clone().addScaledVector(s.right, HALF_ROAD_WIDTH);

    positions.push(left.x, 0.04, left.z, right.x, 0.04, right.z);
    normals.push(0, 1, 0, 0, 1, 0);

    const v = (i / samples.length) * (dataset.totalLengthMeters / 30);
    uvs.push(0, v, 1, v);

    if (i < samples.length) {
      const a = i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      // Keep the road faces oriented upward for both rendering and Rapier's
      // one-sided ray tests (the previous winding pointed the surface down).
      indices.push(a, b, c, b, d, c);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  return geo;
}

function buildSkyDomeGeometry(zenithHex: string, horizonHex: string, groundHex: string): THREE.BufferGeometry {
  const geo = new THREE.SphereGeometry(1, 48, 28);
  const colors: number[] = [];
  const pos = geo.getAttribute('position');
  const zenith = new THREE.Color(zenithHex);
  const horizon = new THREE.Color(horizonHex);
  const ground = new THREE.Color(groundHex);
  const tmp = new THREE.Color();

  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    if (y >= 0) {
      tmp.copy(horizon).lerp(zenith, Math.pow(y, 0.65));
    } else {
      tmp.copy(horizon).lerp(ground, Math.min(1, -y * 1.15));
    }
    colors.push(tmp.r, tmp.g, tmp.b);
  }
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  return geo;
}

function buildMountainRingGeometry(lowHex: string, peakHex: string, worldScale: number): THREE.BufferGeometry {
  const radialSegs = 192;
  const rings = 12;
  const innerR = 400 * worldScale;
  const outerR = 740 * worldScale;

  const positions: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];

  const colorLow = new THREE.Color(lowHex);
  const colorPeak = new THREE.Color(peakHex);

  for (let r = 0; r <= rings; r++) {
    const t = r / rings;
    const radius = THREE.MathUtils.lerp(innerR, outerR, t);
    for (let s = 0; s <= radialSegs; s++) {
      const angle = (s / radialSegs) * Math.PI * 2;
      const x = Math.cos(angle) * radius;
      const z = Math.sin(angle) * radius;

      // Keep bay horizon slightly lower on the eastern seafront
      const bayDip = Math.cos(angle - 0.15) > 0.35 ? 0.35 : 1;
      const ridgeWave =
        (Math.sin(angle * 7) * 18 + Math.cos(angle * 13 + 1.2) * 12 + Math.sin(angle * 23) * 6 + Math.cos(angle * 37 + 0.6) * 3.2 + Math.sin(angle * 53 - 1.8) * 1.7) * worldScale;
      const height =
        r === 0
          ? -1
          : Math.max(2, (t === 1 ? 26 : 48 * Math.sin(t * Math.PI * 0.85) + ridgeWave) * bayDip);

      positions.push(x, height, z);
      const col = colorLow.clone().lerp(colorPeak, Math.min(1, height / 62));
      colors.push(col.r, col.g, col.b);
    }
  }

  const rowStride = radialSegs + 1;
  for (let r = 0; r < rings; r++) {
    for (let s = 0; s < radialSegs; s++) {
      const a = r * rowStride + s;
      const b = a + 1;
      const c = a + rowStride;
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

export function HarborCircuitEnvironment({
  dataset = HARBOR_CIRCUIT,
  graphicsQuality,
  shadowsEnabled,
  reflectionsEnabled,
  weather,
  timeOfDay,
  activeCheckpointIndex,
  countdownTick = 0,
  isDragMode = false,
}: HarborCircuitEnvironmentProps) {
  const atmosphere = useMemo(() => getAtmosphere(dataset.theme, weather, timeOfDay), [dataset, weather, timeOfDay]);
  const roadMaps = useMemo(() => createAsphaltRoadTexture(), []);
  const cityMaps = useMemo(createFacadeMaps, []);
  const groundTexture = useMemo(createCoastalGroundTexture, []);
  const treeGeometry = useMemo(createBroadleafCanopyGeometry, []);
  const finishTexture = useMemo(() => createCheckeredLineTexture(), []);
  const roadGeometry = useMemo(() => buildRoadGeometry(dataset), [dataset]);
  const mountainGeometry = useMemo(
    () => buildMountainRingGeometry(dataset.theme.mountainLow, dataset.theme.mountainHigh, dataset.worldScale),
    [dataset.theme.mountainLow, dataset.theme.mountainHigh, dataset.worldScale]
  );
  const skyGeometry = useMemo(
    () =>
      buildSkyDomeGeometry(
        atmosphere.zenith,
        atmosphere.sky,
        atmosphere.fog
      ),
    [atmosphere.zenith, atmosphere.sky, atmosphere.fog]
  );

  useEffect(() => {
    return () => {
      roadMaps.color.dispose(); roadMaps.normal.dispose(); roadMaps.roughness.dispose();
      cityMaps.color.dispose(); cityMaps.emissive.dispose(); groundTexture.dispose();
      treeGeometry.dispose();
      finishTexture.dispose();
      mountainGeometry.dispose();
    };
  }, [roadMaps, cityMaps, groundTexture, treeGeometry, finishTexture, mountainGeometry]);
  useEffect(() => () => {
    roadGeometry.dispose();
  }, [roadGeometry]);
  useEffect(() => () => skyGeometry.dispose(), [skyGeometry]);

  // Precompute instanced transforms & Rapier barrier collider boxes
  const {
    barrierMatrices,
    barrierColliders,
    barrierNeonMatrices,
    curbMatrices,
    curbColors,
    lightPoleMatrices,
    lightHeadMatrices,
    buildingMatrices,
    buildingColors,
    windowBandMatrices,
    treeTrunkMatrices,
    treeCanopyMatrices,
    treeCanopyColors,
  } = useMemo(() => {
    const dummy = new THREE.Object3D();
    const bMats: THREE.Matrix4[] = [];
    const bCols: { x: number; z: number; yaw: number; halfLen: number }[] = [];
    const bNeonMats: THREE.Matrix4[] = [];
    const cMats: THREE.Matrix4[] = [];
    const cCols: THREE.Color[] = [];
    const lPoleMats: THREE.Matrix4[] = [];
    const lHeadMats: THREE.Matrix4[] = [];

    const { samples, buildings, trees } = dataset;

    for (let i = 0; i < TRACK_SAMPLES; i++) {
      const s = samples[i];
      const next = samples[(i + 1) % TRACK_SAMPLES];
      const segLen = s.position.distanceTo(next.position) + 0.35;

      // Barriers on both sides every 2nd sample
      if (i % 2 === 0) {
        for (const side of [-1, 1]) {
          const bx = s.position.x + s.right.x * side * BARRIER_OFFSET;
          const bz = s.position.z + s.right.z * side * BARRIER_OFFSET;

          dummy.position.set(bx, 0.45, bz);
          dummy.rotation.set(0, s.yaw, 0);
          dummy.scale.set(0.5, 0.9, segLen * 2);
          dummy.updateMatrix();
          bMats.push(dummy.matrix.clone());
          bCols.push({ x: bx, z: bz, yaw: s.yaw, halfLen: segLen });

          // Neon reflector strip on upper barrier edge
          dummy.position.set(bx - s.right.x * side * 0.28, 0.72, bz - s.right.z * side * 0.28);
          dummy.scale.set(0.06, 0.1, segLen * 1.9);
          dummy.updateMatrix();
          bNeonMats.push(dummy.matrix.clone());
        }
      }

      // Red/white apex curbs on curved corners
      if (s.curvature > 0.026) {
        for (const side of [-1, 1]) {
          const cx = s.position.x + s.right.x * side * (HALF_ROAD_WIDTH + 0.35);
          const cz = s.position.z + s.right.z * side * (HALF_ROAD_WIDTH + 0.35);
          dummy.position.set(cx, 0.06, cz);
          dummy.rotation.set(0, s.yaw, 0);
          dummy.scale.set(0.75, 0.12, segLen * 1.05);
          dummy.updateMatrix();
          cMats.push(dummy.matrix.clone());
          cCols.push(new THREE.Color(i % 2 === 0 ? '#ef4444' : '#f8fafc'));
        }
      }

      // Streetlights spaced every 8 samples
      if (i % 8 === 0) {
        const side = (i / 8) % 2 === 0 ? 1 : -1;
        const lx = s.position.x + s.right.x * side * LIGHT_OFFSET;
        const lz = s.position.z + s.right.z * side * LIGHT_OFFSET;
        const poleYaw = Math.atan2(-s.right.x * side, -s.right.z * side);

        dummy.position.set(lx, 4.2, lz);
        dummy.rotation.set(0, poleYaw, 0);
        dummy.scale.set(0.22, 8.4, 0.22);
        dummy.updateMatrix();
        lPoleMats.push(dummy.matrix.clone());

        // Lamp head overhanging toward track
        const hx = lx - s.right.x * side * 1.65;
        const hz = lz - s.right.z * side * 1.65;
        dummy.position.set(hx, 8.35, hz);
        dummy.rotation.set(0, poleYaw, 0);
        dummy.scale.set(0.65, 0.2, 1.8);
        dummy.updateMatrix();
        lHeadMats.push(dummy.matrix.clone());
      }
    }

    const bldMats: THREE.Matrix4[] = [];
    const bldCols: THREE.Color[] = [];
    const winMats: THREE.Matrix4[] = [];

    for (const b of buildings) {
      dummy.position.set(b.x, b.y, b.z);
      dummy.rotation.set(0, b.yaw, 0);
      dummy.scale.set(b.scaleX, b.scaleY, b.scaleZ);
      dummy.updateMatrix();
      bldMats.push(dummy.matrix.clone());
      bldCols.push(new THREE.Color(b.colorHex));

      // Glowing rooftop / mid-tower neon band
      dummy.position.set(b.x, b.scaleY - 1.2, b.z);
      dummy.scale.set(b.scaleX + 0.35, 0.7, b.scaleZ + 0.35);
      dummy.updateMatrix();
      winMats.push(dummy.matrix.clone());
    }

    const tTrunkMats: THREE.Matrix4[] = [];
    const tCanopyMats: THREE.Matrix4[] = [];
    const tCanopyCols: THREE.Color[] = [];

    for (const t of trees) {
      dummy.position.set(t.x, 1.9 * t.scaleY, t.z);
      dummy.rotation.set(0, t.yaw, 0);
      dummy.scale.set(0.42 * t.scaleX, 3.8 * t.scaleY, 0.42 * t.scaleZ);
      dummy.updateMatrix();
      tTrunkMats.push(dummy.matrix.clone());

      dummy.position.set(t.x, 4.4 * t.scaleY, t.z);
      dummy.scale.set(2.3 * t.scaleX, 3.4 * t.scaleY, 2.3 * t.scaleZ);
      dummy.updateMatrix();
      tCanopyMats.push(dummy.matrix.clone());
      tCanopyCols.push(new THREE.Color(t.colorHex));
    }

    return {
      barrierMatrices: bMats,
      barrierColliders: bCols,
      barrierNeonMatrices: bNeonMats,
      curbMatrices: cMats,
      curbColors: cCols,
      lightPoleMatrices: lPoleMats,
      lightHeadMatrices: lHeadMats,
      buildingMatrices: bldMats,
      buildingColors: bldCols,
      windowBandMatrices: winMats,
      treeTrunkMatrices: tTrunkMats,
      treeCanopyMatrices: tCanopyMats,
      treeCanopyColors: tCanopyCols,
    };
  }, [dataset]);

  const barrierRef = useRef<THREE.InstancedMesh>(null);
  const barrierNeonRef = useRef<THREE.InstancedMesh>(null);
  const curbRef = useRef<THREE.InstancedMesh>(null);
  const lightPoleRef = useRef<THREE.InstancedMesh>(null);
  const lightHeadRef = useRef<THREE.InstancedMesh>(null);
  const buildingRef = useRef<THREE.InstancedMesh>(null);
  const windowBandRef = useRef<THREE.InstancedMesh>(null);
  const treeTrunkRef = useRef<THREE.InstancedMesh>(null);
  const treeCanopyRef = useRef<THREE.InstancedMesh>(null);

  useEffect(() => {
    const apply = (
      mesh: THREE.InstancedMesh | null,
      matrices: THREE.Matrix4[],
      colors?: THREE.Color[]
    ) => {
      if (!mesh) return;
      matrices.forEach((m, idx) => {
        mesh.setMatrixAt(idx, m);
        if (colors?.[idx]) mesh.setColorAt(idx, colors[idx]);
      });
      mesh.instanceMatrix.needsUpdate = true;
      if (colors && mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    };

    apply(barrierRef.current, barrierMatrices);
    apply(barrierNeonRef.current, barrierNeonMatrices);
    apply(curbRef.current, curbMatrices, curbColors);
    apply(lightPoleRef.current, lightPoleMatrices);
    apply(lightHeadRef.current, lightHeadMatrices);
    apply(buildingRef.current, buildingMatrices, buildingColors);
    apply(windowBandRef.current, windowBandMatrices);
    apply(treeTrunkRef.current, treeTrunkMatrices);
    apply(treeCanopyRef.current, treeCanopyMatrices, treeCanopyColors);
  }, [
    barrierMatrices,
    barrierNeonMatrices,
    curbMatrices,
    curbColors,
    lightPoleMatrices,
    lightHeadMatrices,
    buildingMatrices,
    buildingColors,
    windowBandMatrices,
    treeTrunkMatrices,
    treeCanopyMatrices,
    treeCanopyColors,
  ]);

  const startFinish = dataset.checkpoints[0];
  const shadowSize = graphicsQuality === 'ultra' ? 2048 : graphicsQuality === 'high' ? 1024 : 512;
  const castEnvShadows = shadowsEnabled && (graphicsQuality === 'high' || graphicsQuality === 'ultra');

  const { camera } = useThree();
  const dirLightRef = useRef<THREE.DirectionalLight>(null);

  // Quantized follow-camera shadow frustum (+/- 60m) for crisp shadows & low GPU cost
  useFrame(() => {
    const light = dirLightRef.current;
    if (!light || !shadowsEnabled) return;
    const snapX = Math.round(camera.position.x / 6) * 6;
    const snapZ = Math.round(camera.position.z / 6) * 6;
    light.position.set(snapX + 45, 75, snapZ - 35);
    light.target.position.set(snapX, 0, snapZ);
    light.target.updateMatrixWorld();
  });

  // Position stunt ramp and cones relative to the dataset's straightaway
  const rampSample = dataset.samples[Math.round(22 * TRACK_SAMPLES / 280)];
  const pylonSample = dataset.samples[Math.round(34 * TRACK_SAMPLES / 280)];

  return (
    <group>
      <TracksideObstacles dataset={dataset} shadowsEnabled={shadowsEnabled} />
      <MapIdentityLandmarks dataset={dataset} shadowsEnabled={shadowsEnabled} reflectionsEnabled={reflectionsEnabled} />
      {/* Sky & Atmospheric Depth — vertex-colored dome, not a black void */}
      <mesh geometry={skyGeometry} scale={[920 * dataset.worldScale, 920 * dataset.worldScale, 920 * dataset.worldScale]}>
        <meshBasicMaterial vertexColors side={THREE.BackSide} fog={false} depthWrite={false} />
      </mesh>
      <HarborCloudBank dataset={dataset} quality={graphicsQuality} timeOfDay={timeOfDay} weather={weather} />
      {/* Horizon sun / city-glow disc */}
        <mesh position={[(dataset.id === 'coastal-expressway' ? 420 : 280) * dataset.worldScale, 48, -180 * dataset.worldScale]} rotation={[0, -Math.PI / 2.4, 0]}>
        <circleGeometry args={[64 * dataset.worldScale, 32]} />
        <meshBasicMaterial color={atmosphere.sky} transparent opacity={timeOfDay === 'night' ? 0.15 : 0.55} fog={false} />
      </mesh>

      {/* Atmospheric Lighting & Follow-Cam Shadows */}
      <ambientLight intensity={atmosphere.ambientIntensity} color={atmosphere.fog} />
      <hemisphereLight args={[atmosphere.sky, dataset.theme.hemiGround, timeOfDay === 'night' ? 0.6 : 1.35]} />
      <directionalLight
        ref={dirLightRef}
        position={[45, 75, -35]}
        intensity={atmosphere.sunIntensity * (dataset.id === 'coastal-expressway' ? 1.15 : 1)}
        color={atmosphere.sun}
        castShadow={shadowsEnabled}
        shadow-mapSize={[shadowSize, shadowSize]}
        shadow-camera-left={-60}
        shadow-camera-right={60}
        shadow-camera-top={60}
        shadow-camera-bottom={-60}
        shadow-camera-near={5}
        shadow-camera-far={220}
        shadow-bias={-0.0005}
      />
      <directionalLight
        position={[-160, 55, 140]}
        intensity={0.85}
        color={dataset.theme.neonAccent}
      />
      <directionalLight position={[20, 30, 80]} intensity={0.55} color="#fff4e0" />

      {/* Rapier Static Physics: Road Surface, Track Barriers & Gantry Pillars */}
      <RigidBody type="fixed" colliders={false} friction={0.95} restitution={0}>
        <TrimeshCollider
          args={[
            roadGeometry.getAttribute('position').array as Float32Array,
            roadGeometry.index ? Uint32Array.from(roadGeometry.index.array) : new Uint32Array(),
          ]}
          friction={0.95}
          restitution={0}
        />
      </RigidBody>
      <RigidBody type="fixed" colliders={false} friction={0.08} restitution={0}>
        {/* The visible ground plane scales with the circuit; keep its physical
            support the same size and at the same top height everywhere. */}
        <CuboidCollider args={[800 * dataset.worldScale, 0.25, 800 * dataset.worldScale]} position={[0, -0.33, 0]} />
        {barrierColliders.map((seg, idx) => (
          <CuboidCollider
            key={`bar-${idx}`}
            args={[0.28, 0.6, seg.halfLen]}
            position={[seg.x, 0.6, seg.z]}
            rotation={[0, seg.yaw, 0]}
          />
        ))}
      </RigidBody>

      {/* Interactive Launch Ramp on the outer right lane of the main straight for suspension testing */}
      <RigidBody
        type="fixed"
        position={[
          rampSample.position.x + rampSample.right.x * 4.5,
          0.38,
          rampSample.position.z + rampSample.right.z * 4.5,
        ]}
        rotation={[0, rampSample.yaw, 0]}
        friction={0.25}
        restitution={0}
      >
        <group rotation={[-0.16, 0, 0]}>
          <mesh castShadow={shadowsEnabled} receiveShadow={shadowsEnabled}>
            <boxGeometry args={[5.2, 0.32, 8.5]} />
            <meshStandardMaterial color="#334155" roughness={0.45} metalness={0.35} />
          </mesh>
          <mesh position={[0, 0.17, 0]}>
            <boxGeometry args={[0.35, 0.04, 8.4]} />
            <meshBasicMaterial color={dataset.theme.neonAccent} />
          </mesh>
        </group>
      </RigidBody>

      {/* Knockable Dynamic Traffic Pylons along the inner shoulder for collision testing */}
      {[-12, -4, 4, 12, 20].map((offset, idx) => (
        <RigidBody
          key={`pylon-${idx}`}
          position={[
            pylonSample.position.x - pylonSample.right.x * 6.5 + pylonSample.tangent.x * offset,
            0.55,
            pylonSample.position.z - pylonSample.right.z * 6.5 + pylonSample.tangent.z * offset,
          ]}
          mass={14}
          linearDamping={0.4}
          angularDamping={0.4}
          restitution={0.12}
        >
          <mesh castShadow={shadowsEnabled}>
            <cylinderGeometry args={[0.24, 0.36, 0.95, 10]} />
            <meshStandardMaterial color="#f97316" emissive="#ea580c" emissiveIntensity={0.6} roughness={0.4} />
          </mesh>
        </RigidBody>
      ))}

      {/* Coastal Ground Plane */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.08, 0]} receiveShadow={shadowsEnabled}>
        <planeGeometry args={[1600 * dataset.worldScale, 1600 * dataset.worldScale]} />
        <meshStandardMaterial map={groundTexture} color={dataset.theme.groundColor} roughness={0.96} metalness={0.01} envMapIntensity={0.25} />
      </mesh>

      {/* Open Harbor Bay Water Basin (Harbor Circuit cove) */}
      {dataset.id === 'harbor-circuit' && (
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[90 * dataset.worldScale, -0.02, -15 * dataset.worldScale]}>
          <circleGeometry args={[95 * dataset.worldScale, 48]} />
          <meshStandardMaterial
            color="#0a4a6e"
            roughness={reflectionsEnabled ? 0.28 : 0.45}
            metalness={reflectionsEnabled ? 0.35 : 0.18}
            envMapIntensity={0.7}
          />
        </mesh>
      )}

      {/* 360° Distant Mountain Range */}
      <mesh geometry={mountainGeometry}>
        <meshStandardMaterial vertexColors roughness={0.92} metalness={0.05} />
      </mesh>

      {/* 4-Lane Racing Road Ribbon */}
      <mesh geometry={roadGeometry} receiveShadow={shadowsEnabled}>
        <meshPhysicalMaterial
          map={roadMaps.color}
          normalMap={roadMaps.normal}
          normalScale={new THREE.Vector2(0.18, 0.18)}
          roughnessMap={roadMaps.roughness}
          roughness={weather === 'rain' ? 0.2 : weather === 'overcast' ? 0.62 : 0.78}
          metalness={0.06}
          clearcoat={weather === 'rain' ? 0.78 : 0.14}
          clearcoatRoughness={weather === 'rain' ? 0.16 : 0.58}
          envMapIntensity={weather === 'rain' ? 0.86 : 0.4}
        />
      </mesh>

      {/* Checkered Start / Finish Line & Starting Grid */}
      <group
        position={[startFinish.position.x, 0.055, startFinish.position.z]}
        rotation={[0, startFinish.yaw, 0]}
      >
        <mesh rotation={[-Math.PI / 2, 0, 0]}>
          <planeGeometry args={[HALF_ROAD_WIDTH * 1.92, 3.6]} />
          <meshStandardMaterial map={finishTexture} roughness={0.5} />
        </mesh>

        {/* Overhead Start/Finish Gantry */}
        {[-HALF_ROAD_WIDTH - 0.6, HALF_ROAD_WIDTH + 0.6].map((x) => (
          <mesh key={x} position={[x, 4.4, 0]} castShadow={shadowsEnabled}>
            <boxGeometry args={[0.9, 8.8, 1.1]} />
            <meshStandardMaterial color="#243044" roughness={0.45} metalness={0.45} />
          </mesh>
        ))}
        <mesh position={[0, 8.4, 0]} castShadow={shadowsEnabled}>
          <boxGeometry args={[HALF_ROAD_WIDTH * 2 + 2.4, 1.5, 1.3]} />
          <meshStandardMaterial color="#1c2a44" roughness={0.4} metalness={0.45} />
        </mesh>
        <mesh position={[0, 7.6, 0]}>
          <boxGeometry args={[HALF_ROAD_WIDTH * 2, 0.18, 1.38]} />
          <meshBasicMaterial color="#00d8ff" />
        </mesh>
        {/* 5 Race Start Lights (Red during 3-2-1 countdown, Green on GO) */}
        {[-3.2, -1.6, 0, 1.6, 3.2].map((lx, idx) => {
          const isCountdown = countdownTick > 0;
          const litRed = isCountdown && idx <= 4 - countdownTick;
          const lightColor = isCountdown ? (litRed ? '#ef4444' : '#334155') : '#22c55e';
          return (
            <mesh key={lx} position={[lx, 8.35, -0.7]}>
              <circleGeometry args={[0.26, 16]} />
              <meshBasicMaterial color={lightColor} />
            </mesh>
          );
        })}
        <Text
          position={[0, 8.45, -0.72]}
          rotation={[0, Math.PI, 0]}
          fontSize={0.85}
          color="#f8fafc"
          anchorX="center"
          anchorY="middle"
        >
          OIST RACERS • START / FINISH
        </Text>

        {/* Painted Starting Grid Slots behind the Start Line (supports 6-car grid) */}
        {(isDragMode
          ? [
              { x: -3.4, z: -8 },
              { x: 3.4, z: -8 },
            ]
          : [
              { x: -3.6, z: -9 },
              { x: 3.6, z: -14 },
              { x: -3.6, z: -20 },
              { x: 3.6, z: -25 },
              { x: -3.6, z: -31 },
              { x: 3.6, z: -36 },
            ]
        ).map((slot, idx) => (
          <group key={`grid-box-${idx}`} position={[slot.x, 0.015, slot.z]}>
            {/* Front starting bar */}
            <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0, 2.2]}>
              <planeGeometry args={[2.5, 0.2]} />
              <meshBasicMaterial color="#e2e8f0" />
            </mesh>
            {/* Left & right side lines */}
            {[-1.25, 1.25].map((sx) => (
              <mesh key={sx} rotation={[-Math.PI / 2, 0, 0]} position={[sx, 0, 1.1]}>
                <planeGeometry args={[0.16, 2.2]} />
                <meshBasicMaterial color="#cbd5e1" />
              </mesh>
            ))}
          </group>
        ))}
      </group>

      {/* Checkpoint Gates around Circuit */}
      {dataset.checkpoints
        .filter((cp) => !cp.isStartFinish)
        .map((cp) => {
          const isNext = cp.index === activeCheckpointIndex;
          const isPassed = cp.index < activeCheckpointIndex;
          const gateColor = isNext ? '#00d8ff' : isPassed ? '#10b981' : '#6366f1';

          return (
            <group
              key={cp.index}
              position={[cp.position.x, 0, cp.position.z]}
              rotation={[0, cp.yaw, 0]}
            >
              {/* Left & Right Beacon Pylons */}
              {[-HALF_ROAD_WIDTH - 0.15, HALF_ROAD_WIDTH + 0.15].map((px) => (
                <mesh key={px} position={[px, 3.2, 0]}>
                  <boxGeometry args={[0.35, 6.4, 0.35]} />
                  <meshStandardMaterial
                    color={gateColor}
                    emissive={gateColor}
                    emissiveIntensity={isNext ? 1.8 : 0.7}
                  />
                </mesh>
              ))}
              {/* Overhead Checkpoint Beam */}
              <mesh position={[0, 6.3, 0]}>
                <boxGeometry args={[HALF_ROAD_WIDTH * 2 + 0.5, 0.35, 0.35]} />
                <meshStandardMaterial
                  color={gateColor}
                  emissive={gateColor}
                  emissiveIntensity={isNext ? 1.8 : 0.65}
                />
              </mesh>
              {/* Translucent Light Curtain */}
              <mesh position={[0, 3.1, 0]}>
                <planeGeometry args={[HALF_ROAD_WIDTH * 1.95, 6.0]} />
                <meshBasicMaterial
                  color={gateColor}
                  transparent
                  opacity={isNext ? 0.2 : 0.06}
                  side={THREE.DoubleSide}
                  depthWrite={false}
                />
              </mesh>
            </group>
          );
        })}

      {/* Instanced Barriers */}
      <instancedMesh
        ref={barrierRef}
        args={[undefined, undefined, barrierMatrices.length]}
        castShadow={shadowsEnabled}
        receiveShadow={shadowsEnabled}
      >
        <boxGeometry args={[1, 1, 1]} />
        <meshStandardMaterial color="#334155" roughness={0.62} metalness={0.28} envMapIntensity={0.45} />
      </instancedMesh>

      {/* Instanced Barrier Neon Reflectors */}
      <instancedMesh ref={barrierNeonRef} args={[undefined, undefined, barrierNeonMatrices.length]}>
        <boxGeometry args={[1, 1, 1]} />
        <meshBasicMaterial color="#00d8ff" />
      </instancedMesh>

      {/* Instanced Apex Curbs */}
      <instancedMesh ref={curbRef} args={[undefined, undefined, curbMatrices.length]}>
        <boxGeometry args={[1, 1, 1]} />
        <meshStandardMaterial roughness={0.65} />
      </instancedMesh>

      {/* Instanced Streetlight Poles & Glowing Lamp Heads */}
      <instancedMesh
        ref={lightPoleRef}
        args={[undefined, undefined, lightPoleMatrices.length]}
        castShadow={shadowsEnabled}
      >
        <cylinderGeometry args={[0.5, 0.7, 1, 8]} />
        <meshStandardMaterial color="#334155" roughness={0.4} metalness={0.8} />
      </instancedMesh>
      <instancedMesh ref={lightHeadRef} args={[undefined, undefined, lightHeadMatrices.length]}>
        <boxGeometry args={[1, 1, 1]} />
        <meshStandardMaterial color="#e0f2fe" emissive="#38bdf8" emissiveIntensity={2.2} />
      </instancedMesh>

      {/* Instanced Skyline Buildings & Rooftop Neon Bands */}
      <instancedMesh
        ref={buildingRef}
        args={[undefined, undefined, buildingMatrices.length]}
        castShadow={castEnvShadows}
        receiveShadow={shadowsEnabled}
      >
        <boxGeometry args={[1, 1, 1]} />
        <meshStandardMaterial
          map={cityMaps.color}
          emissive="#f4cb8b"
          emissiveMap={cityMaps.emissive}
          emissiveIntensity={timeOfDay === 'night' ? 0.95 : 0.16}
          roughness={0.44}
          metalness={0.24}
          envMapIntensity={reflectionsEnabled ? 0.68 : 0.3}
        />
      </instancedMesh>
      <instancedMesh ref={windowBandRef} args={[undefined, undefined, windowBandMatrices.length]}>
        <boxGeometry args={[1, 1, 1]} />
        <meshBasicMaterial color="#38bdf8" />
      </instancedMesh>

      {/* Instanced Coastal Trees (LOD-culled on Low quality) */}
      <instancedMesh
        ref={treeTrunkRef}
        args={[undefined, undefined, treeTrunkMatrices.length]}
        visible={graphicsQuality !== 'low'}
        castShadow={castEnvShadows}
      >
        <cylinderGeometry args={[0.5, 0.8, 1, 7]} />
        <meshStandardMaterial color="#451a03" roughness={0.9} />
      </instancedMesh>
      <instancedMesh
        ref={treeCanopyRef}
        args={[undefined, undefined, treeCanopyMatrices.length]}
        visible={graphicsQuality !== 'low'}
        castShadow={castEnvShadows}
      >
        <primitive object={treeGeometry} attach="geometry" />
        <meshStandardMaterial roughness={0.88} />
      </instancedMesh>
    </group>
  );
}
