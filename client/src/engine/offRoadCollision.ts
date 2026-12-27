import * as THREE from 'three';
import type { TrackDataset } from '../maps/harborCircuitData';

export interface BoundaryColliderSegment {
  position: [number, number, number];
  yaw: number;
  halfLength: number;
  halfThickness: number;
  halfHeight: number;
}

const OFF_ROADING_ROAD_HALF_WIDTH_RAW = 8;
// Material names from the Moscow GLB's asphalt primitives.
const MOSCOW_ASPHALT_MATERIALS = new Set(['D_dibiao_7SnowD', 'D_dibiao_7', 'D_dibiao_14SnowD']);

export interface OffRoadTrackConstraint {
  sampleIndex: number;
  x: number;
  z: number;
  rightX: number;
  rightZ: number;
  signedLateral: number;
  maxLateral: number;
  clamped: boolean;
}

export interface OffRoadBoundaryBody {
  translation(): { x: number; y: number; z: number };
  linvel(): { x: number; y: number; z: number };
  setTranslation(position: { x: number; y: number; z: number }, wakeUp: boolean): void;
  setLinvel(velocity: { x: number; y: number; z: number }, wakeUp: boolean): void;
}

export interface OffRoadRouteHint {
  current: number;
}

/**
 * Constrain a vehicle's ground-plane footprint to the measured main-track
 * corridor. Projects to route segments (rather than sparse route vertices),
 * so the clamp remains stable on tight turns and at high sample speeds.
 */
export function constrainOffRoadPosition(
  x: number,
  z: number,
  dataset: TrackDataset,
  vehicleRightX: number,
  vehicleRightZ: number,
  halfWidth = 0.9,
  halfLength = 1.62,
  edgeMarginRaw = 1.25,
  hintIndex?: number,
  // During the fixed-step drive the car advances only a few route samples;
  // keeping this local avoids snapping onto a nearby return leg of a hairpin.
  searchWindow = 4,
  roadHalfWidthWorld?: number,
  edgeMarginWorld = 0.35,
): OffRoadTrackConstraint {
  const { samples, worldScale } = dataset;
  let nearestIndex = 0;
  let nearestT = 0;
  let nearestDistanceSq = Infinity;

  const searchCount = hintIndex === undefined ? samples.length : Math.min(samples.length, searchWindow * 2 + 1);
  for (let offset = 0; offset < searchCount; offset++) {
    const i = hintIndex === undefined
      ? offset
      : (hintIndex + offset - Math.floor(searchCount / 2) + samples.length) % samples.length;
    const from = samples[i].position;
    const to = samples[(i + 1) % samples.length].position;
    const dx = to.x - from.x;
    const dz = to.z - from.z;
    const lengthSq = dx * dx + dz * dz;
    const t = lengthSq > 1e-8
      ? Math.max(0, Math.min(1, ((x - from.x) * dx + (z - from.z) * dz) / lengthSq))
      : 0;
    const px = from.x + dx * t;
    const pz = from.z + dz * t;
    const distanceSq = (x - px) ** 2 + (z - pz) ** 2;
    if (distanceSq < nearestDistanceSq) {
      nearestDistanceSq = distanceSq;
      nearestIndex = i;
      nearestT = t;
    }
  }

  const from = samples[nearestIndex];
  const to = samples[(nearestIndex + 1) % samples.length];
  let rightX = from.right.x + (to.right.x - from.right.x) * nearestT;
  let rightZ = from.right.z + (to.right.z - from.right.z) * nearestT;
  const rightLength = Math.hypot(rightX, rightZ) || 1;
  rightX /= rightLength;
  rightZ /= rightLength;
  const centerX = from.position.x + (to.position.x - from.position.x) * nearestT;
  const centerZ = from.position.z + (to.position.z - from.position.z) * nearestT;
  const signedLateral = (x - centerX) * rightX + (z - centerZ) * rightZ;

  // Reserve the car's full oriented half-footprint plus a geometry tolerance
  // so the tires stay on the asphalt even where the authored road narrows.
  const vehicleForwardX = -vehicleRightZ;
  const vehicleForwardZ = vehicleRightX;
  const halfFootprint = Math.abs(vehicleRightX * rightX + vehicleRightZ * rightZ) * halfWidth +
    Math.abs(vehicleForwardX * rightX + vehicleForwardZ * rightZ) * halfLength;
  const maxLateral = Math.max(0, (roadHalfWidthWorld ?? OFF_ROADING_ROAD_HALF_WIDTH_RAW * worldScale) -
    halfFootprint - (roadHalfWidthWorld === undefined ? edgeMarginRaw * worldScale : edgeMarginWorld));
  const clampedLateral = Math.max(-maxLateral, Math.min(maxLateral, signedLateral));
  return {
    sampleIndex: nearestIndex,
    x: centerX + rightX * clampedLateral,
    z: centerZ + rightZ * clampedLateral,
    rightX,
    rightZ,
    signedLateral,
    maxLateral,
    clamped: clampedLateral !== signedLateral,
  };
}

/** Applies the track constraint while preserving vertical and inward motion. */
export function applyOffRoadBoundaryConstraint(
  body: OffRoadBoundaryBody,
  dataset: TrackDataset,
  vehicleRightX: number,
  vehicleRightZ: number,
  routeHint?: OffRoadRouteHint,
  roadHalfWidthWorld?: number,
  edgeMarginWorld = 0.35,
): boolean {
  const position = body.translation();
  const constraint = constrainOffRoadPosition(
    position.x, position.z, dataset, vehicleRightX, vehicleRightZ,
    0.9, 1.62, 1.25, routeHint?.current, 4, roadHalfWidthWorld, edgeMarginWorld,
  );
  if (routeHint) routeHint.current = constraint.sampleIndex;
  if (!constraint.clamped) return false;

  body.setTranslation({ x: constraint.x, y: position.y, z: constraint.z }, true);
  removeOutwardOffRoadVelocity(body, constraint);
  return true;
}

/** Sweeps the next fixed-step position and cancels only boundary-crossing motion. */
export function applyPredictedOffRoadBoundaryConstraint(
  body: OffRoadBoundaryBody,
  dataset: TrackDataset,
  vehicleRightX: number,
  vehicleRightZ: number,
  stepSeconds: number,
  routeHint?: OffRoadRouteHint,
  roadHalfWidthWorld?: number,
  edgeMarginWorld = 0.35,
): boolean {
  const position = body.translation();
  const velocity = body.linvel();
  const predictedX = position.x + velocity.x * stepSeconds;
  const predictedZ = position.z + velocity.z * stepSeconds;
  const constraint = constrainOffRoadPosition(
    predictedX, predictedZ, dataset, vehicleRightX, vehicleRightZ,
    0.9, 1.62, 1.25, routeHint?.current, 4, roadHalfWidthWorld, edgeMarginWorld,
  );
  if (routeHint) routeHint.current = constraint.sampleIndex;
  if (!constraint.clamped) return false;

  // Apply only the lateral correction to the current pose, leaving the car's
  // forward progress and elevation untouched.
  body.setTranslation({
    x: position.x + constraint.x - predictedX,
    y: position.y,
    z: position.z + constraint.z - predictedZ,
  }, true);
  removeOutwardOffRoadVelocity(body, constraint);
  return true;
}

function removeOutwardOffRoadVelocity(body: OffRoadBoundaryBody, constraint: OffRoadTrackConstraint) {
  const velocity = body.linvel();
  const outwardSpeed = velocity.x * constraint.rightX + velocity.z * constraint.rightZ;
  if (outwardSpeed * Math.sign(constraint.signedLateral) <= 0) return;
  body.setLinvel({
    x: velocity.x - constraint.rightX * outwardSpeed,
    y: velocity.y,
    z: velocity.z - constraint.rightZ * outwardSpeed,
  }, true);
}

/** Thick, overlapping box sections prevent tunnelling through a zero-thickness wall mesh. */
export function createOffRoadBoundarySegments(
  dataset: TrackDataset,
  maxSegmentLength = 7,
  roadSurfaceHeights?: ArrayLike<number>,
  roadHalfWidthWorld?: number,
): BoundaryColliderSegment[] {
  const segments: BoundaryColliderSegment[] = [];
  const scale = dataset.worldScale;
  // The GLB asphalt cross-sections are about 16 raw units wide. Follow that
  // measured edge instead of placing the wall out in the adjacent terrain.
  const customWorldWidth = roadHalfWidthWorld !== undefined;
  const offset = roadHalfWidthWorld ?? OFF_ROADING_ROAD_HALF_WIDTH_RAW * scale;
  const wallScale = customWorldWidth ? 1 : scale;
  const halfThickness = 0.35 * wallScale;
  const halfHeight = 1.2 * wallScale;
  const wallCenterHeight = 1.0 * wallScale;

  for (const side of [-1, 1]) {
    for (let i = 0; i < dataset.samples.length; i++) {
      const from = dataset.samples[i];
      const to = dataset.samples[(i + 1) % dataset.samples.length];
      const ax = from.position.x + from.right.x * side * offset;
      const az = from.position.z + from.right.z * side * offset;
      const bx = to.position.x + to.right.x * side * offset;
      const bz = to.position.z + to.right.z * side * offset;
      const ay = roadSurfaceHeights?.[i] ?? from.position.y;
      const by = roadSurfaceHeights?.[(i + 1) % dataset.samples.length] ?? to.position.y;
      const dx = bx - ax;
      const dz = bz - az;
      const horizontalLength = Math.hypot(dx, dz);
      const subdivisions = Math.max(1, Math.ceil(horizontalLength / maxSegmentLength));

      for (let part = 0; part < subdivisions; part++) {
        const t0 = part / subdivisions;
        const t1 = (part + 1) / subdivisions;
        const x0 = THREE_LERP(ax, bx, t0);
        const z0 = THREE_LERP(az, bz, t0);
        const x1 = THREE_LERP(ax, bx, t1);
        const z1 = THREE_LERP(az, bz, t1);
        const segmentLength = Math.hypot(x1 - x0, z1 - z0);
        if (segmentLength < 0.05) continue;
        segments.push({
          position: [
            (x0 + x1) / 2,
            THREE_LERP(ay, by, (t0 + t1) / 2) + wallCenterHeight,
            (z0 + z1) / 2,
          ],
          yaw: Math.atan2(x1 - x0, z1 - z0),
          halfLength: segmentLength / 2 + 0.2 * wallScale,
          halfThickness,
          halfHeight,
        });
      }
    }
  }

  // A constant-distance offset becomes singular on tight hairpins. The
  // resulting inner offset can fold back across the asphalt and make a solid
  // wall right through the racing line. Keep physical walls outside the full
  // vehicle-safe corridor; the fixed-step route constraint remains the
  // boundary safeguard where the road is too tight to place an inner wall.
  const vehicleHalfFootprint = Math.hypot(0.9, 1.62);
  const safeCenterRadius = Math.max(0, offset - vehicleHalfFootprint - (customWorldWidth ? 0.35 : 1.25 * scale));
  const routeSegments = dataset.samples.map((sample, index) => {
    const next = dataset.samples[(index + 1) % dataset.samples.length];
    return {
      x0: sample.position.x,
      z0: sample.position.z,
      x1: next.position.x,
      z1: next.position.z,
      y0: roadSurfaceHeights?.[index] ?? sample.position.y,
      y1: roadSurfaceHeights?.[(index + 1) % dataset.samples.length] ?? next.position.y,
    };
  });
  const clearance = safeCenterRadius + halfThickness + 0.45;
  const clearanceSq = clearance * clearance;
  const safeSegments: BoundaryColliderSegment[] = [];

  for (const wall of segments) {
    const axisX = Math.sin(wall.yaw);
    const axisZ = Math.cos(wall.yaw);
    const divisions = Math.max(2, Math.ceil((wall.halfLength * 2) / 0.75));
    let intrudesIntoRoad = false;

    for (let pointIndex = 0; pointIndex <= divisions && !intrudesIntoRoad; pointIndex++) {
      const along = -wall.halfLength + (2 * wall.halfLength * pointIndex) / divisions;
      const px = wall.position[0] + axisX * along;
      const pz = wall.position[2] + axisZ * along;

      for (const route of routeSegments) {
        const dx = route.x1 - route.x0;
        const dz = route.z1 - route.z0;
        const lengthSq = dx * dx + dz * dz;
        const t = lengthSq > 1e-8
          ? Math.max(0, Math.min(1, ((px - route.x0) * dx + (pz - route.z0) * dz) / lengthSq))
          : 0;
        const nearestX = route.x0 + dx * t;
        const nearestZ = route.z0 + dz * t;
        const distanceSq = (px - nearestX) ** 2 + (pz - nearestZ) ** 2;
        if (distanceSq >= clearanceSq) continue;

        // At a bridge or overlapping loop, keep barriers for the other level.
        const routeHeight = route.y0 + (route.y1 - route.y0) * t;
        const carBottom = routeHeight + 0.3;
        const carTop = routeHeight + 0.7;
        const wallBottom = wall.position[1] - wall.halfHeight;
        const wallTop = wall.position[1] + wall.halfHeight;
        if (wallTop < carBottom || wallBottom > carTop) continue;

        intrudesIntoRoad = true;
        break;
      }
    }

    if (!intrudesIntoRoad) safeSegments.push(wall);
  }

  return safeSegments;
}

function THREE_LERP(a: number, b: number, t: number) {
  return a + (b - a) * t;
}

/**
 * Builds an optimized collider from upward-facing GLB surfaces that follow the
 * authored route. Material names in this asset are generated per mesh/texture
 * and do not identify road surfaces reliably, so spatial/height agreement with
 * the approved route is the source of truth. The grid keeps extraction bounded
 * instead of comparing every GLB triangle with every route sample.
 */
type OffRoadCollisionData = ReturnType<typeof buildRoadCollision>;
const roadCollisionCache = new WeakMap<THREE.Object3D, Map<string, OffRoadCollisionData>>();
export interface CollisionMeshData {
  positions: Float32Array;
  indices: Uint32Array | null;
  groups: Array<{ start: number; count: number }>;
  matrixWorld: number[];
}
interface CollisionRouteSample { position: { x: number; y: number; z: number } }
export interface CollisionRouteData {
  id: string;
  worldScale: number;
  samples: CollisionRouteSample[];
}
export interface RoadCollisionOptions {
  /** Only retain road triangles within this many world units of the configured race centerline. */
  corridorRadiusWorld: number;
  /** Vertical allowance for ramps and bridges; keeps nearby elevated scenery out of the collider. */
  heightToleranceWorld: number;
}

interface RoadCollisionResource {
  promise: Promise<void>;
  result?: OffRoadCollisionData;
  error?: Error;
}
const roadCollisionResources = new WeakMap<THREE.Object3D, Map<string, RoadCollisionResource>>();

/** Reuse the derived collider when a cached GLB scene is revisited. */
export function getCachedRoadCollision(scene: THREE.Object3D, dataset: TrackDataset, scale: number, options?: RoadCollisionOptions) {
  const key = `${dataset.id}:${scale}:${options?.corridorRadiusWorld ?? 'default'}:${options?.heightToleranceWorld ?? 'default'}`;
  let sceneCache = roadCollisionCache.get(scene);
  if (!sceneCache) {
    sceneCache = new Map();
    roadCollisionCache.set(scene, sceneCache);
  }
  const cached = sceneCache.get(key);
  if (cached) return cached;
  const collision = buildRoadCollision(scene, dataset, scale, options);
  sceneCache.set(key, collision);
  return collision;
}

/**
 * Starts collision extraction in a module worker and suspends the map until the
 * finished collider is ready. Scene and route results are cached by the loaded
 * GLB scene, so later visits resolve immediately.
 */
export function loadRoadCollision(scene: THREE.Object3D, dataset: TrackDataset, scale: number, options?: RoadCollisionOptions): RoadCollisionResource {
  const key = `${dataset.id}:${scale}:${options?.corridorRadiusWorld ?? 'default'}:${options?.heightToleranceWorld ?? 'default'}`;
  const cachedResult = roadCollisionCache.get(scene)?.get(key);
  if (cachedResult) return { promise: Promise.resolve(), result: cachedResult };

  let sceneResources = roadCollisionResources.get(scene);
  if (!sceneResources) {
    sceneResources = new Map();
    roadCollisionResources.set(scene, sceneResources);
  }
  const cachedResource = sceneResources.get(key);
  if (cachedResource) return cachedResource;

  const resource: RoadCollisionResource = { promise: Promise.resolve() };
  const resolveResult = (result: OffRoadCollisionData) => {
    resource.result = result;
    let cache = roadCollisionCache.get(scene);
    if (!cache) {
      cache = new Map();
      roadCollisionCache.set(scene, cache);
    }
    cache.set(key, result);
  };

  resource.promise = new Promise<void>((resolve, reject) => {
    let worker: Worker;
    try {
      worker = new Worker(new URL('./offRoadCollision.worker.ts', import.meta.url), { type: 'module' });
    } catch {
      try { resolveResult(buildRoadCollision(scene, dataset, scale, options)); resolve(); }
      catch (error) { reject(error); }
      return;
    }

    worker.onmessage = (event: MessageEvent<{ result?: OffRoadCollisionData; error?: string }>) => {
      worker.terminate();
      if (event.data.error || !event.data.result) {
        // If extraction fails inside a worker, preserve the original synchronous
        // implementation as a last-resort path rather than losing the race map.
        try { resolveResult(buildRoadCollision(scene, dataset, scale, options)); resolve(); }
        catch (error) {
          resource.error = error instanceof Error ? error : new Error(event.data.error ?? 'OFF ROADING collision worker returned no result.');
          reject(resource.error);
        }
        return;
      }
      resolveResult(event.data.result);
      resolve();
    };
    worker.onerror = (event) => {
      worker.terminate();
      // Preserve playability in browsers which block module workers.
      try { resolveResult(buildRoadCollision(scene, dataset, scale, options)); resolve(); }
      catch (error) { resource.error = error instanceof Error ? error : new Error(event.message); reject(resource.error); }
    };

    try {
      const meshes = serializeCollisionMeshes(scene, dataset.id);
      const route: CollisionRouteData = {
        id: dataset.id,
        worldScale: dataset.worldScale,
        samples: dataset.samples.map(({ position }) => ({ position: { x: position.x, y: position.y, z: position.z } })),
      };
      const transfer: Transferable[] = [];
      for (const mesh of meshes) {
        transfer.push(mesh.positions.buffer);
        if (mesh.indices) transfer.push(mesh.indices.buffer);
      }
      worker.postMessage({ meshes, route, scale, options }, transfer);
    } catch (error) {
      worker.terminate();
      try { resolveResult(buildRoadCollision(scene, dataset, scale, options)); resolve(); }
      catch (fallbackError) { resource.error = fallbackError instanceof Error ? fallbackError : new Error(String(error)); reject(resource.error); }
    }
  });
  sceneResources.set(key, resource);
  return resource;
}

export function readRoadCollision(resource: RoadCollisionResource): OffRoadCollisionData {
  if (resource.error) throw resource.error;
  if (resource.result) return resource.result;
  throw resource.promise;
}

/** Extracts the route-aligned GLB triangles used as the Rapier road surface. */
export function extractRoadCollision(scene: THREE.Object3D, dataset: TrackDataset, scale: number, options?: RoadCollisionOptions) {
  return buildRoadCollision(scene, dataset, scale, options);
}

function buildRoadCollision(scene: THREE.Object3D, dataset: TrackDataset, scale: number, options?: RoadCollisionOptions) {
  scene.updateMatrixWorld(true);
  const meshes = serializeCollisionMeshes(scene, dataset.id);
  return buildRoadCollisionFromMeshes(meshes, dataset, scale, options);
}

function serializeCollisionMeshes(scene: THREE.Object3D, trackId?: string): CollisionMeshData[] {
  scene.updateMatrixWorld(true);
  const meshes: CollisionMeshData[] = [];
  scene.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    // Angel Valley's GLB separates static course pieces (`unit_###_sub_###`)
    // from vegetation/prop instances, loose props, chevrons, and backdrops.
    // Those decorative categories must not become part of the road trimesh:
    // proximity-only extraction could turn nearby scenery into invisible
    // physical surfaces on the racing line.
    if (trackId === 'angel-valley' && !/^unit_\d{3}_sub_\d{3}_/.test(object.name)) return;
    const geometry = object.geometry;
    if (trackId === 'moscow-circuit' && !Array.isArray(object.material) &&
      !MOSCOW_ASPHALT_MATERIALS.has(object.material.name)) return;
    const position = geometry.getAttribute('position');
    if (!position) return;
    const positions = new Float32Array(position.count * 3);
    for (let i = 0; i < position.count; i++) {
      positions[i * 3] = position.getX(i);
      positions[i * 3 + 1] = position.getY(i);
      positions[i * 3 + 2] = position.getZ(i);
    }
    const sourceIndices = geometry.getIndex();
    const indices = sourceIndices ? Uint32Array.from({ length: sourceIndices.count }, (_, i) => sourceIndices.getX(i)) : null;
    const groups = geometry.groups.length
      ? geometry.groups.filter(({ materialIndex }: { materialIndex?: number }) => trackId !== 'moscow-circuit' || !Array.isArray(object.material) ||
        MOSCOW_ASPHALT_MATERIALS.has(object.material[materialIndex ?? 0]?.name ?? ''))
        .map(({ start, count }: { start: number; count: number }) => ({ start, count }))
      : trackId === 'moscow-circuit' && Array.isArray(object.material) &&
        !MOSCOW_ASPHALT_MATERIALS.has(object.material[0]?.name ?? '')
        ? [] : [{ start: 0, count: sourceIndices?.count ?? position.count }];
    if (!groups.length) return;
    meshes.push({ positions, indices, groups, matrixWorld: object.matrixWorld.toArray() });
  });
  return meshes;
}

export function buildRoadCollisionFromMeshes(meshes: CollisionMeshData[], dataset: CollisionRouteData, scale: number, options?: RoadCollisionOptions) {
  const positions: number[] = [];
  const indices: number[] = [];
  // The authored GLB stores disconnected mesh primitives. The old extractor
  // emitted three fresh vertices for every accepted face, even when adjacent
  // faces shared the same exact transformed point. Reuse those points in the
  // Rapier trimesh while keeping every accepted triangle and its surface exact.
  const vertexByPosition = new Map<string, number>();
  const uniqueFaces = new Set<string>();
  let acceptedTriangleCount = 0;
  let duplicateTriangleCount = 0;
  const routeRadius = options?.corridorRadiusWorld ?? (OFF_ROADING_ROAD_HALF_WIDTH_RAW + 2) * scale;
  const routeCellSize = options ? Math.max(2, routeRadius * 1.5) : 10 * scale;
  const routeCells = new Map<string, CollisionRouteSample[]>();
  const cellKey = (x: number, z: number) => `${Math.floor(x / routeCellSize)},${Math.floor(z / routeCellSize)}`;
  for (const sample of dataset.samples) {
    const key = cellKey(sample.position.x, sample.position.z);
    const bucket = routeCells.get(key);
    if (bucket) bucket.push(sample);
    else routeCells.set(key, [sample]);
  }
  // This corridor is wider than the car boundary, to retain edge triangles;
  // the narrower runtime clamp keeps vehicles on the authored main roadway.
  const routeRadiusSq = routeRadius * routeRadius;
  // The GLB has two steep elevation transitions; match the corrected road
  // centerline without dropping the ramp triangles at their endpoints.
  const routeHeightTolerance = options?.heightToleranceWorld ?? 7.5 * scale;
  const routeSearchCells = Math.ceil(routeRadius / routeCellSize) + 1;
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  const ab = new THREE.Vector3();
  const ac = new THREE.Vector3();
  const center = new THREE.Vector3();
  const matrix = new THREE.Matrix4();

  const addTriangle = (pa: THREE.Vector3, pb: THREE.Vector3, pc: THREE.Vector3) => {
    ab.subVectors(pb, pa);
    ac.subVectors(pc, pa);
    const normalY = ab.z * ac.x - ab.x * ac.z;
    const normalLength = Math.hypot(ab.y * ac.z - ab.z * ac.y, normalY, ab.x * ac.y - ab.y * ac.x);
    if (normalLength <= 1e-10 || normalY <= 0 || normalY / normalLength < 0.45) return;

    center.copy(pa).add(pb).add(pc).multiplyScalar(scale / 3);
    // Height matching avoids selecting upper levels at crossings or bridges.
    const cellX = Math.floor(center.x / routeCellSize);
    const cellZ = Math.floor(center.z / routeCellSize);
    let nearestRouteDistanceSq = Infinity;
    for (let x = cellX - routeSearchCells; x <= cellX + routeSearchCells; x++) {
      for (let z = cellZ - routeSearchCells; z <= cellZ + routeSearchCells; z++) {
        const bucket = routeCells.get(`${x},${z}`);
        if (!bucket) continue;
        for (const sample of bucket) {
          if (Math.abs(center.y - sample.position.y) > routeHeightTolerance) continue;
          const dx = center.x - sample.position.x;
          const dz = center.z - sample.position.z;
          nearestRouteDistanceSq = Math.min(nearestRouteDistanceSq, dx * dx + dz * dz);
        }
      }
    }
    if (nearestRouteDistanceSq > routeRadiusSq) return;
    acceptedTriangleCount++;

    const face: number[] = [];
    for (const point of [pa, pb, pc]) {
      // Match the Float32 positions actually handed to Rapier, so vertices
      // that round to the same collider coordinate share one index.
      const x = Math.fround(point.x * scale);
      const y = Math.fround(point.y * scale);
      const z = Math.fround(point.z * scale);
      const key = `${x},${y},${z}`;
      let vertexIndex = vertexByPosition.get(key);
      if (vertexIndex === undefined) {
        vertexIndex = positions.length / 3;
        vertexByPosition.set(key, vertexIndex);
        positions.push(x, y, z);
      }
      face.push(vertexIndex);
    }
    const faceKey = [...face].sort((left, right) => left - right).join(':');
    if (uniqueFaces.has(faceKey)) {
      duplicateTriangleCount++;
      return;
    }
    uniqueFaces.add(faceKey);
    indices.push(face[0], face[1], face[2]);
  };

  for (const mesh of meshes) {
    matrix.fromArray(mesh.matrixWorld);
    for (const group of mesh.groups) {
      const end = Math.min(group.start + group.count, mesh.indices?.length ?? mesh.positions.length / 3);
      for (let i = group.start; i + 2 < end; i += 3) {
        const ia = mesh.indices ? mesh.indices[i] : i;
        const ib = mesh.indices ? mesh.indices[i + 1] : i + 1;
        const ic = mesh.indices ? mesh.indices[i + 2] : i + 2;
        a.fromArray(mesh.positions, ia * 3).applyMatrix4(matrix);
        b.fromArray(mesh.positions, ib * 3).applyMatrix4(matrix);
        c.fromArray(mesh.positions, ic * 3).applyMatrix4(matrix);
        addTriangle(a, b, c);
      }
    }
  }

  const collisionPositions = Float32Array.from(positions);
  const collisionIndices = Uint32Array.from(indices);
  const { heights: roadSurfaceHeights, coverage: roadSurfaceCoverage } = sampleRoadSurfaceHeights(
    collisionPositions,
    collisionIndices,
    dataset,
    routeHeightTolerance
  );
  return {
    positions: collisionPositions,
    indices: collisionIndices,
    roadSurfaceHeights,
    roadSurfaceCoverage,
    stats: {
      acceptedTriangles: acceptedTriangleCount,
      duplicateTriangles: duplicateTriangleCount,
      collisionTriangles: collisionIndices.length / 3,
      uniqueVertices: collisionPositions.length / 3,
    },
  };
}

function sampleRoadSurfaceHeights(
  positions: Float32Array,
  indices: Uint32Array,
  dataset: { id: string; samples: CollisionRouteSample[] },
  tolerance: number
): { heights: Float32Array; coverage: Uint8Array } {
  const heights = Float32Array.from(dataset.samples, (sample) => sample.position.y);
  const found = new Uint8Array(dataset.samples.length);
  if (indices.length === 0) return { heights, coverage: found };

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setIndex(new THREE.BufferAttribute(indices, 1));
  const surface = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
  surface.updateMatrixWorld(true);
  const raycaster = new THREE.Raycaster();
  raycaster.far = tolerance * 2;
  const down = new THREE.Vector3(0, -1, 0);
  const origin = new THREE.Vector3();

  for (let i = 0; i < dataset.samples.length; i++) {
    const sample = dataset.samples[i];
    origin.set(sample.position.x, sample.position.y + tolerance, sample.position.z);
    raycaster.set(origin, down);
    const hits = raycaster.intersectObject(surface, false);
    let bestHeight = sample.position.y;
    let bestDifference = tolerance;
    for (const hit of hits) {
      const difference = Math.abs(hit.point.y - sample.position.y);
      if (difference < bestDifference) {
        bestDifference = difference;
        bestHeight = hit.point.y;
        found[i] = 1;
      }
    }
    heights[i] = bestHeight;
  }

  // Smooth over any sparse mesh sampling misses so boundary sections remain
  // continuous in elevation instead of snapping back to spline height.
  const validIndices = Array.from(found.entries()).filter(([, isFound]) => isFound).map(([index]) => index);
  // Moscow's route includes ramps linking separate road levels. Keep the
  // traced route elevation in gaps so the generated paving follows the ramp.
  if (dataset.id !== 'moscow-circuit' && validIndices.length > 0 && validIndices.length < heights.length) {
    for (let i = 0; i < heights.length; i++) {
      if (found[i]) continue;
      let before = validIndices[0];
      let after = validIndices[0];
      let beforeDistance = Infinity;
      let afterDistance = Infinity;
      for (const index of validIndices) {
        const backwardDistance = (i - index + heights.length) % heights.length;
        const forwardDistance = (index - i + heights.length) % heights.length;
        if (backwardDistance < beforeDistance) { beforeDistance = backwardDistance; before = index; }
        if (forwardDistance < afterDistance) { afterDistance = forwardDistance; after = index; }
      }
      const span = beforeDistance + afterDistance;
      const blend = span > 0 ? beforeDistance / span : 0;
      heights[i] = THREE_LERP(heights[before], heights[after], blend);
    }
  }

  geometry.dispose();
  surface.material.dispose();
  return { heights, coverage: found };
}
