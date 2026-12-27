import { useMemo } from 'react';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { BufferGeometry, Material, Mesh, Object3D, Vector3 } from 'three';

interface OffRoadStaticVisualsProps {
  source: Object3D;
  worldScale: number;
}

interface StaticMeshEntry {
  mesh: Mesh<BufferGeometry, Material>;
  geometry: BufferGeometry;
}

interface StaticBatch {
  geometry: BufferGeometry;
  material: Material;
  castShadow: boolean;
  receiveShadow: boolean;
  renderOrder: number;
  layers: number;
}

const SPATIAL_CHUNK_SIZE_WORLD = 360;

function attributeSignature(geometry: BufferGeometry): string {
  return Object.entries(geometry.attributes)
    .map(([name, attribute]) => `${name}:${attribute.itemSize}:${attribute.normalized}:${attribute.array.constructor.name}`)
    .sort()
    .join('|') + `;indexed:${geometry.index !== null}`;
}

/**
 * Batches only static, opaque/cutout GLB meshes which share the exact same material,
 * render order, shadow flags, layers and spatial cell. Blend meshes retain their
 * authored object boundaries so Three.js transparent sorting stays unchanged.
 */
function createStaticBatches(model: Object3D, worldScale: number): StaticBatch[] {
  model.updateMatrixWorld(true);

  const materialIds = new WeakMap<Material, number>();
  let nextMaterialId = 0;
  const groups = new Map<string, StaticMeshEntry[]>();
  const batchableMeshes: Mesh<BufferGeometry, Material>[] = [];
  const cellSize = SPATIAL_CHUNK_SIZE_WORLD / Math.max(worldScale, 0.001);

  model.traverse((object) => {
    const candidate = object as Mesh<BufferGeometry, Material> & {
      isSkinnedMesh?: boolean;
      isInstancedMesh?: boolean;
    };
    if (!candidate.isMesh || candidate.isSkinnedMesh || candidate.isInstancedMesh || Array.isArray(candidate.material)) return;
    const material = candidate.material;
    const geometry = candidate.geometry;
    if (material.transparent || geometry.groups.length > 0 || Object.values(geometry.morphAttributes).some((attributes) => attributes.length > 0)) return;
    if (candidate.customDepthMaterial || candidate.customDistanceMaterial || candidate.onBeforeRender !== Object3D.prototype.onBeforeRender) return;

    // Reflections reverse triangle winding when baked into geometry. Keep those
    // rare meshes on the authored object path instead of risking a visual change.
    if (candidate.matrixWorld.determinant() < 0) return;

    let materialId = materialIds.get(material);
    if (materialId === undefined) {
      materialId = nextMaterialId++;
      materialIds.set(material, materialId);
    }
    const bounds = geometry.boundingBox ?? (geometry.computeBoundingBox(), geometry.boundingBox);
    if (!bounds) return;
    const center = bounds.clone().applyMatrix4(candidate.matrixWorld).getCenter(new Vector3());
    const signature = attributeSignature(geometry);
    const chunk = `${Math.floor(center.x / cellSize)},${Math.floor(center.y / cellSize)},${Math.floor(center.z / cellSize)}`;
    const key = [chunk, materialId, candidate.renderOrder, candidate.castShadow ? 1 : 0, candidate.receiveShadow ? 1 : 0, candidate.layers.mask, signature].join(':');
    const transformed = geometry.clone();
    transformed.applyMatrix4(candidate.matrixWorld);
    const entries = groups.get(key) ?? [];
    entries.push({ mesh: candidate, geometry: transformed });
    groups.set(key, entries);
    batchableMeshes.push(candidate);
  });

  const batches: StaticBatch[] = [];
  const consumed = new Set<Mesh<BufferGeometry, Material>>();
  for (const entries of groups.values()) {
    if (entries.length < 2) {
      entries.forEach(({ geometry }) => geometry.dispose());
      continue;
    }
    const geometry = mergeGeometries(entries.map((entry) => entry.geometry), false);
    entries.forEach((entry) => entry.geometry.dispose());
    if (!geometry) continue;
    const source = entries[0].mesh;
    batches.push({
      geometry,
      material: source.material as Material,
      castShadow: source.castShadow,
      receiveShadow: source.receiveShadow,
      renderOrder: source.renderOrder,
      layers: source.layers.mask,
    });
    entries.forEach(({ mesh }) => consumed.add(mesh));
  }

  // Hide only successfully merged source objects. Singletons and incompatible
  // groups remain untouched and visible through the original GLB scene clone.
  for (const mesh of batchableMeshes) {
    if (consumed.has(mesh)) mesh.visible = false;
  }
  return batches;
}

const staticSceneCache = new WeakMap<Object3D, Map<number, { model: Object3D; batches: StaticBatch[] }>>();

function getStaticScene(source: Object3D, worldScale: number) {
  let scaleCache = staticSceneCache.get(source);
  if (!scaleCache) {
    scaleCache = new Map();
    staticSceneCache.set(source, scaleCache);
  }
  const cached = scaleCache.get(worldScale);
  if (cached) return cached;
  const model = source.clone(true);
  const prepared = { model, batches: createStaticBatches(model, worldScale) };
  scaleCache.set(worldScale, prepared);
  return prepared;
}

export function OffRoadStaticVisuals({ source, worldScale }: OffRoadStaticVisualsProps) {
  // GLTFLoader caches the source scene. Keep its one-time clone and static
  // batches alongside that scene so returning to the map avoids rebuilding them.
  const { model, batches } = useMemo(() => getStaticScene(source, worldScale), [source, worldScale]);
  return (
    <group dispose={null}>
      <primitive object={model} />
      {batches.map((batch, index) => (
        <mesh
          key={`offroad-static-batch-${index}`}
          geometry={batch.geometry}
          material={batch.material}
          castShadow={batch.castShadow}
          receiveShadow={batch.receiveShadow}
          renderOrder={batch.renderOrder}
          frustumCulled
          onUpdate={(mesh) => { mesh.layers.mask = batch.layers; }}
        />
      ))}
    </group>
  );
}
