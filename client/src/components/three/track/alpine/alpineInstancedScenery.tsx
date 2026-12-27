import { useEffect, useLayoutEffect, useMemo, useRef, type ReactNode } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import type { AlpineGraphicsProfile } from './alpineGraphicsProfile';
import type { AlpineGlbGeometrySet } from './alpineGlbAssets';
import type { PbrTextureBundle } from './alpinePbrMaterials';

export interface AlpineInstanceTransform {
  position: THREE.Vector3;
  rotation: THREE.Euler;
  scale: THREE.Vector3;
  color?: THREE.Color;
}

interface StaticChunk<T extends AlpineInstanceTransform> {
  key: string;
  center: THREE.Vector3;
  radius: number;
  items: T[];
}

const SPATIAL_CELL_SIZE = 180;

/**
 * Splits a large instanced scenery array into spatial chunks so Three.js's
 * native frustum culling skips whole off-screen mountain & forest sectors.
 */
function partitionSpatialChunks<T extends AlpineInstanceTransform>(
  items: T[],
  cellSize = SPATIAL_CELL_SIZE
): StaticChunk<T>[] {
  const buckets = new Map<string, T[]>();
  for (const item of items) {
    const cx = Math.floor(item.position.x / cellSize);
    const cz = Math.floor(item.position.z / cellSize);
    const key = `${cx},${cz}`;
    const list = buckets.get(key);
    if (list) list.push(item);
    else buckets.set(key, [item]);
  }

  const chunks: StaticChunk<T>[] = [];
  for (const [key, group] of buckets) {
    const box = new THREE.Box3();
    for (const item of group) {
      box.expandByPoint(item.position);
    }
    const sphere = new THREE.Sphere();
    box.getBoundingSphere(sphere);
    sphere.radius += 28;
    chunks.push({ key, center: sphere.center, radius: sphere.radius, items: group });
  }
  return chunks;
}

export function StaticInstancedBatch({
  items,
  geometry,
  material,
  castShadow = false,
  receiveShadow = false,
}: {
  items: AlpineInstanceTransform[];
  geometry?: THREE.BufferGeometry;
  material?: THREE.Material;
  castShadow?: boolean;
  receiveShadow?: boolean;
}) {
  const ref = useRef<THREE.InstancedMesh>(null);

  useLayoutEffect(() => {
    const mesh = ref.current;
    if (!mesh || items.length === 0) return;
    const dummy = new THREE.Object3D();
    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      dummy.position.copy(item.position);
      dummy.rotation.copy(item.rotation);
      dummy.scale.copy(item.scale);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
      if (item.color) mesh.setColorAt(i, item.color);
    }
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
  }, [items]);

  if (items.length === 0) return null;
  return (
    <instancedMesh
      ref={ref}
      args={[geometry, material, items.length]}
      castShadow={castShadow}
      receiveShadow={receiveShadow}
      frustumCulled
    />
  );
}

/**
 * Dual-tier LOD GPU instanced layer: renders detailed GLB geometry within `nearDist`,
 * low-poly proxy geometry between `nearDist` and `farDist`, and culls beyond `farDist`.
 * Matrices are pre-baked once and only re-partitioned when the camera moves >16m,
 * guaranteeing zero per-frame allocations and zero React state updates.
 */
function LodInstancedBatch({
  items,
  highGeometry,
  lodGeometry,
  highMaterial,
  lodMaterial,
  nearDist,
  farDist,
  castShadowNear = false,
  receiveShadowNear = false,
}: {
  items: AlpineInstanceTransform[];
  highGeometry: THREE.BufferGeometry;
  lodGeometry: THREE.BufferGeometry;
  highMaterial: THREE.Material;
  lodMaterial: THREE.Material;
  nearDist: number;
  farDist: number;
  castShadowNear?: boolean;
  receiveShadowNear?: boolean;
}) {
  const nearRef = useRef<THREE.InstancedMesh>(null);
  const farRef = useRef<THREE.InstancedMesh>(null);
  const { camera } = useThree();

  const prebaked = useMemo(() => {
    const dummy = new THREE.Object3D();
    const matrices = new Float32Array(items.length * 16);
    const colors = new Float32Array(items.length * 3);
    const white = new THREE.Color('#ffffff');
    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      dummy.position.copy(item.position);
      dummy.rotation.copy(item.rotation);
      dummy.scale.copy(item.scale);
      dummy.updateMatrix();
      dummy.matrix.toArray(matrices, i * 16);
      const col = item.color ?? white;
      colors[i * 3] = col.r;
      colors[i * 3 + 1] = col.g;
      colors[i * 3 + 2] = col.b;
    }
    return { matrices, colors };
  }, [items]);

  const scratch = useMemo(
    () => ({
      lastCam: new THREE.Vector3(Infinity, Infinity, Infinity),
      mat4: new THREE.Matrix4(),
      col: new THREE.Color(),
    }),
    []
  );

  // Force initial placement on mount or when profile LOD distances change
  useLayoutEffect(() => {
    scratch.lastCam.set(Infinity, Infinity, Infinity);
    const white = new THREE.Color('#ffffff');
    if (nearRef.current && items.length > 0 && !nearRef.current.instanceColor) {
      nearRef.current.setColorAt(0, white);
      if (nearRef.current.instanceColor) nearRef.current.instanceColor.needsUpdate = true;
    }
    if (farRef.current && items.length > 0 && !farRef.current.instanceColor) {
      farRef.current.setColorAt(0, white);
      if (farRef.current.instanceColor) farRef.current.instanceColor.needsUpdate = true;
    }
  }, [nearDist, farDist, prebaked, scratch, items.length]);

  useFrame(() => {
    const nearMesh = nearRef.current;
    const farMesh = farRef.current;
    if (!nearMesh || !farMesh || items.length === 0) return;

    const dxCam = camera.position.x - scratch.lastCam.x;
    const dzCam = camera.position.z - scratch.lastCam.z;
    if (dxCam * dxCam + dzCam * dzCam < 256) return; // update every ~16m moved
    scratch.lastCam.copy(camera.position);

    const nearSq = nearDist * nearDist;
    const farSq = farDist * farDist;
    let nearCount = 0;
    let farCount = 0;

    for (let i = 0; i < items.length; i++) {
      const p = items[i].position;
      const dx = p.x - camera.position.x;
      const dz = p.z - camera.position.z;
      const dSq = dx * dx + dz * dz;
      if (dSq > farSq) continue;

      scratch.mat4.fromArray(prebaked.matrices, i * 16);
      scratch.col.setRGB(
        prebaked.colors[i * 3],
        prebaked.colors[i * 3 + 1],
        prebaked.colors[i * 3 + 2]
      );

      if (dSq <= nearSq) {
        nearMesh.setMatrixAt(nearCount, scratch.mat4);
        nearMesh.setColorAt(nearCount, scratch.col);
        nearCount++;
      } else {
        farMesh.setMatrixAt(farCount, scratch.mat4);
        farMesh.setColorAt(farCount, scratch.col);
        farCount++;
      }
    }

    nearMesh.count = nearCount;
    nearMesh.instanceMatrix.needsUpdate = true;
    if (nearMesh.instanceColor) nearMesh.instanceColor.needsUpdate = true;
    if (nearCount > 0) nearMesh.computeBoundingSphere();

    farMesh.count = farCount;
    farMesh.instanceMatrix.needsUpdate = true;
    if (farMesh.instanceColor) farMesh.instanceColor.needsUpdate = true;
    if (farCount > 0) farMesh.computeBoundingSphere();
  });

  if (items.length === 0) return null;
  return (
    <group>
      <instancedMesh
        ref={nearRef}
        args={[highGeometry, highMaterial, items.length]}
        castShadow={castShadowNear}
        receiveShadow={receiveShadowNear}
        frustumCulled={false}
      />
      <instancedMesh
        ref={farRef}
        args={[lodGeometry, lodMaterial, items.length]}
        castShadow={false}
        receiveShadow={false}
        frustumCulled={false}
      />
    </group>
  );
}

/**
 * Single-tier distance-culled instanced layer for fine ground foliage (grass tufts)
 * so grass vanishes smoothly beyond `maxDist` without GPU overhead.
 */
function DistanceCulledInstancedBatch({
  items,
  geometry,
  material,
  maxDist,
}: {
  items: AlpineInstanceTransform[];
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
  maxDist: number;
}) {
  const ref = useRef<THREE.InstancedMesh>(null);
  const { camera } = useThree();

  const prebaked = useMemo(() => {
    const dummy = new THREE.Object3D();
    const matrices = new Float32Array(items.length * 16);
    const colors = new Float32Array(items.length * 3);
    const white = new THREE.Color('#ffffff');
    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      dummy.position.copy(item.position);
      dummy.rotation.copy(item.rotation);
      dummy.scale.copy(item.scale);
      dummy.updateMatrix();
      dummy.matrix.toArray(matrices, i * 16);
      const col = item.color ?? white;
      colors[i * 3] = col.r;
      colors[i * 3 + 1] = col.g;
      colors[i * 3 + 2] = col.b;
    }
    return { matrices, colors };
  }, [items]);

  const scratch = useMemo(
    () => ({
      lastCam: new THREE.Vector3(Infinity, Infinity, Infinity),
      mat4: new THREE.Matrix4(),
      col: new THREE.Color(),
    }),
    []
  );

  useLayoutEffect(() => {
    scratch.lastCam.set(Infinity, Infinity, Infinity);
    if (ref.current && items.length > 0 && !ref.current.instanceColor) {
      ref.current.setColorAt(0, new THREE.Color('#ffffff'));
      if (ref.current.instanceColor) ref.current.instanceColor.needsUpdate = true;
    }
  }, [maxDist, prebaked, scratch, items.length]);

  useFrame(() => {
    const mesh = ref.current;
    if (!mesh || items.length === 0) return;
    if (maxDist <= 0) {
      mesh.count = 0;
      return;
    }
    const dxCam = camera.position.x - scratch.lastCam.x;
    const dzCam = camera.position.z - scratch.lastCam.z;
    if (dxCam * dxCam + dzCam * dzCam < 144) return;
    scratch.lastCam.copy(camera.position);

    const maxSq = maxDist * maxDist;
    let count = 0;
    for (let i = 0; i < items.length; i++) {
      const p = items[i].position;
      const dx = p.x - camera.position.x;
      const dz = p.z - camera.position.z;
      if (dx * dx + dz * dz > maxSq) continue;
      scratch.mat4.fromArray(prebaked.matrices, i * 16);
      scratch.col.setRGB(
        prebaked.colors[i * 3],
        prebaked.colors[i * 3 + 1],
        prebaked.colors[i * 3 + 2]
      );
      mesh.setMatrixAt(count, scratch.mat4);
      mesh.setColorAt(count, scratch.col);
      count++;
    }
    mesh.count = count;
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  });

  if (items.length === 0 || maxDist <= 0) return null;
  return (
    <instancedMesh
      ref={ref}
      args={[geometry, material, items.length]}
      frustumCulled={false}
    />
  );
}

export function ChunkedInstancedLayer({
  items,
  children,
  castShadow = false,
  receiveShadow = false,
}: {
  items: AlpineInstanceTransform[];
  children: ReactNode;
  castShadow?: boolean;
  receiveShadow?: boolean;
}) {
  const chunks = useMemo(() => partitionSpatialChunks(items), [items]);
  return (
    <group>
      {chunks.map((chunk) => (
        <ChunkInstanceMesh
          key={chunk.key}
          items={chunk.items}
          castShadow={castShadow}
          receiveShadow={receiveShadow}
        >
          {children}
        </ChunkInstanceMesh>
      ))}
    </group>
  );
}

function ChunkInstanceMesh({
  items,
  children,
  castShadow,
  receiveShadow,
}: {
  items: AlpineInstanceTransform[];
  children: ReactNode;
  castShadow: boolean;
  receiveShadow: boolean;
}) {
  const ref = useRef<THREE.InstancedMesh>(null);
  useLayoutEffect(() => {
    const mesh = ref.current;
    if (!mesh) return;
    const dummy = new THREE.Object3D();
    items.forEach((item, i) => {
      dummy.position.copy(item.position);
      dummy.rotation.copy(item.rotation);
      dummy.scale.copy(item.scale);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
      if (item.color) mesh.setColorAt(i, item.color);
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
  }, [items]);
  if (items.length === 0) return null;
  return (
    <instancedMesh
      ref={ref}
      args={[undefined, undefined, items.length]}
      castShadow={castShadow}
      receiveShadow={receiveShadow}
      frustumCulled
    >
      {children}
    </instancedMesh>
  );
}

interface AlpineInstancedSceneryProps {
  profile: AlpineGraphicsProfile;
  assets: AlpineGlbGeometrySet;
  rockBundle: PbrTextureBundle;
  timberBundle: PbrTextureBundle;
  grassGeometry: THREE.BufferGeometry;
  pineTrunks: AlpineInstanceTransform[];
  pineCanopies: AlpineInstanceTransform[];
  rocks: AlpineInstanceTransform[];
  shrubs: AlpineInstanceTransform[];
  grassTufts: AlpineInstanceTransform[];
  fencePosts: AlpineInstanceTransform[];
  fenceRails: AlpineInstanceTransform[];
  fieldRows: AlpineInstanceTransform[];
  roadsideMarkers: AlpineInstanceTransform[];
  guardrails: AlpineInstanceTransform[];
}

export function AlpineInstancedScenery({
  profile,
  assets,
  rockBundle,
  timberBundle,
  grassGeometry,
  pineTrunks,
  pineCanopies,
  rocks,
  shrubs,
  grassTufts,
  fencePosts,
  fenceRails,
  fieldRows,
  roadsideMarkers,
  guardrails,
}: AlpineInstancedSceneryProps) {
  // Trim densities smoothly on Android Performance profile without touching road layout
  const filteredTrunks = useMemo(
    () =>
      profile.treeDensityScale >= 0.99
        ? pineTrunks
        : pineTrunks.filter((_, idx) => (idx * 7) % 10 < profile.treeDensityScale * 10),
    [pineTrunks, profile.treeDensityScale]
  );
  const filteredCanopies = useMemo(
    () =>
      profile.treeDensityScale >= 0.99
        ? pineCanopies
        : pineCanopies.filter((_, idx) => (idx * 7) % 10 < profile.treeDensityScale * 10),
    [pineCanopies, profile.treeDensityScale]
  );
  const filteredGrass = useMemo(
    () =>
      profile.grassDensityScale >= 0.99
        ? grassTufts
        : profile.grassDensityScale <= 0
          ? []
          : grassTufts.filter((_, idx) => (idx * 3) % 10 < profile.grassDensityScale * 10),
    [grassTufts, profile.grassDensityScale]
  );

  const materials = useMemo(() => {
    const trunkMat = new THREE.MeshStandardMaterial({
      map: timberBundle.map,
      normalMap: timberBundle.normalMap,
      normalScale: new THREE.Vector2(0.45, 0.45),
      roughnessMap: timberBundle.roughnessMap,
      aoMap: timberBundle.aoMap,
      vertexColors: true,
      roughness: 0.95,
      metalness: 0.0,
    });
    const canopyHighMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.9,
      metalness: 0.02,
      envMapIntensity: 0.45,
    });
    const canopyLodMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.95,
      metalness: 0.0,
    });
    const rockHighMat = new THREE.MeshStandardMaterial({
      map: rockBundle.map,
      normalMap: rockBundle.normalMap,
      normalScale: new THREE.Vector2(0.85, 0.85),
      roughnessMap: rockBundle.roughnessMap,
      aoMap: rockBundle.aoMap,
      vertexColors: true,
      roughness: 0.94,
      metalness: 0.03,
    });
    const rockLodMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.96,
      metalness: 0.02,
    });
    const shrubMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.93,
      metalness: 0.0,
    });
    const grassMat = new THREE.MeshStandardMaterial({
      roughness: 0.95,
      side: THREE.DoubleSide,
    });
    const markerPostMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.52,
      metalness: 0.25,
    });
    const markerReflectorMat = new THREE.MeshStandardMaterial({
      color: '#ffbe44',
      emissive: '#ff8a1f',
      emissiveIntensity: profile.bloomEnabled ? 1.55 : 0.75,
      roughness: 0.2,
      metalness: 0.1,
      toneMapped: false,
    });
    return {
      trunkMat,
      canopyHighMat,
      canopyLodMat,
      rockHighMat,
      rockLodMat,
      shrubMat,
      grassMat,
      markerPostMat,
      markerReflectorMat,
    };
  }, [rockBundle, timberBundle, profile.bloomEnabled]);

  useEffect(() => {
    return () => {
      Object.values(materials).forEach((m) => m.dispose());
    };
  }, [materials]);

  return (
    <group>
      {/* Pine trunks & canopies with 2-tier distance LOD */}
      <DistanceCulledInstancedBatch
        items={filteredTrunks}
        geometry={assets.pineTrunk}
        material={materials.trunkMat}
        maxDist={profile.lodMidDist}
      />
      <LodInstancedBatch
        items={filteredCanopies}
        highGeometry={assets.pineCanopyHigh}
        lodGeometry={assets.pineCanopyLod}
        highMaterial={materials.canopyHighMat}
        lodMaterial={materials.canopyLodMat}
        nearDist={profile.lodNearDist}
        farDist={profile.lodFarDist}
        castShadowNear={profile.shadowsEnabled}
      />

      {/* Alpine granite boulders from GLB with normal/AO PBR & LOD */}
      <LodInstancedBatch
        items={rocks}
        highGeometry={assets.boulderHigh}
        lodGeometry={assets.boulderLod}
        highMaterial={materials.rockHighMat}
        lodMaterial={materials.rockLodMat}
        nearDist={profile.lodNearDist}
        farDist={profile.lodFarDist}
        castShadowNear={profile.shadowsEnabled}
        receiveShadowNear={profile.shadowsEnabled}
      />

      {/* Mountain shrubs from GLB with LOD */}
      <LodInstancedBatch
        items={shrubs}
        highGeometry={assets.shrubHigh}
        lodGeometry={assets.shrubLod}
        highMaterial={materials.shrubMat}
        lodMaterial={materials.shrubMat}
        nearDist={profile.lodNearDist * 0.85}
        farDist={profile.lodMidDist}
      />

      {/* Distance-culled meadow grass tufts */}
      <DistanceCulledInstancedBatch
        items={filteredGrass}
        geometry={grassGeometry}
        material={materials.grassMat}
        maxDist={profile.grassMaxDist}
      />

      {/* Emissive roadside reflector posts (safe outside barriers, catch Bloom) */}
      <StaticInstancedBatch
        items={roadsideMarkers}
        geometry={assets.markerPost}
        material={materials.markerPostMat}
        castShadow={profile.shadowsEnabled}
      />
      <StaticInstancedBatch
        items={roadsideMarkers}
        geometry={assets.markerReflector}
        material={materials.markerReflectorMat}
      />

      {/* Timber farm fences & fields with PBR wood normal/roughness */}
      <ChunkedInstancedLayer items={fencePosts} castShadow={profile.shadowsEnabled}>
        <boxGeometry args={[1, 1, 1]} />
        <meshStandardMaterial
          map={timberBundle.map}
          normalMap={timberBundle.normalMap}
          roughnessMap={timberBundle.roughnessMap}
          roughness={0.9}
        />
      </ChunkedInstancedLayer>
      <ChunkedInstancedLayer items={fenceRails} castShadow={profile.shadowsEnabled}>
        <boxGeometry args={[1, 1, 1]} />
        <meshStandardMaterial
          map={timberBundle.map}
          normalMap={timberBundle.normalMap}
          roughnessMap={timberBundle.roughnessMap}
          roughness={0.88}
        />
      </ChunkedInstancedLayer>
      <ChunkedInstancedLayer items={fieldRows} receiveShadow={profile.shadowsEnabled}>
        <planeGeometry args={[1, 1]} />
        <meshStandardMaterial roughness={0.94} side={THREE.DoubleSide} />
      </ChunkedInstancedLayer>

      {/* Spatial-chunked steel/timber guardrails */}
      <ChunkedInstancedLayer items={guardrails} castShadow={profile.shadowsEnabled}>
        <boxGeometry args={[1, 1, 1]} />
        <meshStandardMaterial
          roughness={0.46}
          metalness={0.62}
          envMapIntensity={profile.reflectionsEnabled ? 0.8 : 0.3}
        />
      </ChunkedInstancedLayer>
    </group>
  );
}
