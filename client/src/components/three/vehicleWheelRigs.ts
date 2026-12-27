import * as THREE from 'three';
import type { VehicleSpec } from '@oist-racers/shared';

export interface ImportedWheelRig {
  steerPivot: THREE.Group;
  spinPivot: THREE.Group;
  wheelIndex: 0 | 1 | 2 | 3;
  front: boolean;
  baseY: number;
}

export function wheelSpinDelta(speedMs: number, radius: number, deltaSeconds: number): number {
  return (speedMs / Math.max(0.05, radius)) * deltaSeconds;
}

function wheelIndexAt(
  position: THREE.Vector3,
  rotationY: number,
  offset: [number, number, number]
): 0 | 1 | 2 | 3 {
  const adjusted = position.clone().add(new THREE.Vector3(...offset)).applyAxisAngle(new THREE.Vector3(0, 1, 0), rotationY);
  const front = adjusted.z >= 0;
  const left = adjusted.x < 0;
  return (front ? (left ? 0 : 1) : left ? 2 : 3) as 0 | 1 | 2 | 3;
}

function addRig(
  scene: THREE.Object3D,
  center: THREE.Vector3,
  wheelIndex: 0 | 1 | 2 | 3,
  child?: THREE.Object3D
): ImportedWheelRig {
  const steerPivot = new THREE.Group();
  steerPivot.name = `OIST_WheelSteer_${wheelIndex}`;
  steerPivot.position.copy(center);
  scene.add(steerPivot);
  const spinPivot = new THREE.Group();
  spinPivot.name = `OIST_WheelSpin_${wheelIndex}`;
  steerPivot.add(spinPivot);
  if (child) spinPivot.add(child);
  return { steerPivot, spinPivot, wheelIndex, front: wheelIndex < 2, baseY: center.y };
}

function attachWheelNode(
  scene: THREE.Object3D,
  node: THREE.Object3D,
  rotationY: number,
  offset: [number, number, number]
): ImportedWheelRig {
  const sceneInverse = scene.matrixWorld.clone().invert();
  const relativeMatrix = sceneInverse.multiply(node.matrixWorld.clone());
  const center = new THREE.Vector3().setFromMatrixPosition(relativeMatrix);
  const pivotRelative = new THREE.Matrix4().makeTranslation(-center.x, -center.y, -center.z).multiply(relativeMatrix);
  node.parent?.remove(node);
  node.matrixAutoUpdate = false;
  node.matrix.copy(pivotRelative);
  node.matrix.decompose(node.position, node.quaternion, node.scale);
  node.updateMatrix();
  const rig = addRig(scene, center, wheelIndexAt(center, rotationY, offset), node);
  // Keep the exact authored transform; matrixAutoUpdate=false preserves it after reparenting.
  node.matrix.copy(pivotRelative);
  node.matrixAutoUpdate = false;
  return rig;
}

function getMaterialName(mesh: THREE.Mesh): string {
  const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
  return materials.map((material) => material.name).join(' ');
}

function groupForMaterialOffset(geometry: THREE.BufferGeometry, offset: number): number {
  return geometry.groups.find((group) => offset >= group.start && offset < group.start + group.count)
    ?.materialIndex ?? 0;
}

/** Split merged wheel material meshes into axle-local pieces without altering GLB materials. */
function splitMergedWheels(
  scene: THREE.Object3D,
  candidates: THREE.Mesh[],
  rotationY: number,
  modelOffset: [number, number, number]
): ImportedWheelRig[] {
  const sceneInverse = scene.matrixWorld.clone().invert();
  const extents = Array.from({ length: 4 }, () => ({
    min: new THREE.Vector3(Infinity, Infinity, Infinity),
    max: new THREE.Vector3(-Infinity, -Infinity, -Infinity),
    count: 0,
  }));
  const sceneMatrices = new Map<THREE.Mesh, THREE.Matrix4>();

  for (const mesh of candidates) {
    const matrix = sceneInverse.clone().multiply(mesh.matrixWorld);
    sceneMatrices.set(mesh, matrix);
    const positions = mesh.geometry.getAttribute('position');
    if (!positions) continue;
    const point = new THREE.Vector3();
    for (let i = 0; i < positions.count; i++) {
      point.fromBufferAttribute(positions, i).applyMatrix4(matrix);
      const extent = extents[wheelIndexAt(point, rotationY, modelOffset)];
      extent.min.min(point);
      extent.max.max(point);
      extent.count++;
    }
  }

  if (extents.some((extent) => extent.count === 0)) return [];
  const centers = extents.map((extent) => extent.min.clone().add(extent.max).multiplyScalar(0.5));
  const rigs = centers.map((center, wheelIndex) =>
    addRig(scene, center, wheelIndex as 0 | 1 | 2 | 3)
  );

  for (const mesh of candidates) {
    const sourceGeometry = mesh.geometry;
    const positions = sourceGeometry.getAttribute('position');
    const sourceIndex = sourceGeometry.index;
    const elementCount = sourceIndex?.count ?? positions.count;
    const clusteredIndices: number[][] = [[], [], [], []];
    const materialRuns: { materialIndex: number; start: number; count: number }[][] = [[], [], [], []];
    const matrix = sceneMatrices.get(mesh)!;
    const point = new THREE.Vector3();
    const centroid = new THREE.Vector3();

    for (let offset = 0; offset + 2 < elementCount; offset += 3) {
      const indices = [0, 1, 2].map((n) => sourceIndex?.getX(offset + n) ?? offset + n);
      centroid.set(0, 0, 0);
      for (const vertexIndex of indices) {
        point.fromBufferAttribute(positions, vertexIndex).applyMatrix4(matrix);
        centroid.add(point);
      }
      centroid.multiplyScalar(1 / 3);
      const wheelIndex = wheelIndexAt(centroid, rotationY, modelOffset);
      const out = clusteredIndices[wheelIndex];
      const start = out.length;
      out.push(...indices);
      const materialIndex = groupForMaterialOffset(sourceGeometry, offset);
      const runs = materialRuns[wheelIndex];
      const previous = runs[runs.length - 1];
      if (previous && previous.materialIndex === materialIndex && previous.start + previous.count === start) {
        previous.count += 3;
      } else {
        runs.push({ materialIndex, start, count: 3 });
      }
    }

    for (let wheelIndex = 0; wheelIndex < 4; wheelIndex++) {
      const index = clusteredIndices[wheelIndex];
      if (!index.length) continue;
      const center = centers[wheelIndex];
      const geometry = sourceGeometry.clone();
      geometry.setIndex(index);
      geometry.clearGroups();
      for (const run of materialRuns[wheelIndex]) {
        geometry.addGroup(run.start, run.count, run.materialIndex);
      }
      const centerTranslation = new THREE.Matrix4().makeTranslation(-center.x, -center.y, -center.z);
      geometry.applyMatrix4(centerTranslation.clone().multiply(matrix));
      geometry.computeBoundingBox();
      geometry.computeBoundingSphere();

      const wheelMesh = new THREE.Mesh(geometry, mesh.material);
      wheelMesh.name = `${mesh.name}_OIST_Wheel_${wheelIndex}`;
      wheelMesh.userData.oistGeneratedWheelGeometry = true;
      wheelMesh.castShadow = mesh.castShadow;
      wheelMesh.receiveShadow = mesh.receiveShadow;
      wheelMesh.renderOrder = mesh.renderOrder;
      rigs[wheelIndex].spinPivot.add(wheelMesh);
    }
    mesh.parent?.remove(mesh);
  }
  return rigs;
}

export function configureImportedWheelRigs(scene: THREE.Object3D, spec: VehicleSpec): ImportedWheelRig[] {
  const asset = spec.modelAsset;
  if (!asset) return [];
  scene.updateMatrixWorld(true);
  const rigs: ImportedWheelRig[] = [];

  {
    const pattern = new RegExp(asset.wheelNodePattern ?? '^Cylinder(?:\\.\\d+)?$', 'i');
    const nodes: THREE.Object3D[] = [];
    scene.traverse((object) => {
      if (!pattern.test(object.name)) return;
      if (object.parent && pattern.test(object.parent.name)) return;
      nodes.push(object);
    });
    for (const node of nodes) rigs.push(attachWheelNode(scene, node, asset.rotationY ?? 0, asset.offset ?? [0, 0, 0]));
  }

  if (asset.wheelMeshMaterialPattern) {
    const materialPattern = new RegExp(asset.wheelMeshMaterialPattern, 'i');
    const candidates: THREE.Mesh[] = [];
    scene.traverse((object) => {
      if ((object as THREE.Mesh).isMesh && materialPattern.test(getMaterialName(object as THREE.Mesh))) {
        candidates.push(object as THREE.Mesh);
      }
    });
    if (candidates.length) rigs.push(...splitMergedWheels(scene, candidates, asset.rotationY ?? 0, asset.offset ?? [0, 0, 0]));
  }

  return rigs;
}

export function disposeGeneratedWheelGeometry(rigs: ImportedWheelRig[]): void {
  for (const rig of rigs) {
    for (const child of rig.spinPivot.children) {
      const mesh = child as THREE.Mesh;
      if (mesh.isMesh && mesh.userData.oistGeneratedWheelGeometry) mesh.geometry.dispose();
    }
  }
}
