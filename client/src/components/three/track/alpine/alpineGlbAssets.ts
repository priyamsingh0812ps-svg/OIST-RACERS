import { useMemo } from 'react';
import { useGLTF } from '@react-three/drei';
import * as THREE from 'three';

const ALPINE_GLB_PATHS = {
  pineTree: '/assets/alpine/alpine_pine_tree.glb',
  boulder: '/assets/alpine/alpine_boulder.glb',
  shrub: '/assets/alpine/alpine_shrub.glb',
  roadsideMarker: '/assets/alpine/alpine_roadside_marker.glb',
} as const;

export function preloadAlpineGlbAssets() {
  useGLTF.preload(ALPINE_GLB_PATHS.pineTree);
  useGLTF.preload(ALPINE_GLB_PATHS.boulder);
  useGLTF.preload(ALPINE_GLB_PATHS.shrub);
  useGLTF.preload(ALPINE_GLB_PATHS.roadsideMarker);
}

function findMeshGeometry(root: THREE.Object3D, name: string): THREE.BufferGeometry {
  let found: THREE.BufferGeometry | null = null;
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!found && mesh.isMesh && obj.name === name) {
      found = mesh.geometry;
    }
  });
  if (!found) {
    root.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (!found && mesh.isMesh) found = mesh.geometry;
    });
  }
  if (!found) {
    throw new Error(`Missing mesh "${name}" in Alpine GLB asset.`);
  }
  return found;
}

export interface AlpineGlbGeometrySet {
  pineTrunk: THREE.BufferGeometry;
  pineCanopyHigh: THREE.BufferGeometry;
  pineCanopyLod: THREE.BufferGeometry;
  boulderHigh: THREE.BufferGeometry;
  boulderLod: THREE.BufferGeometry;
  shrubHigh: THREE.BufferGeometry;
  shrubLod: THREE.BufferGeometry;
  markerPost: THREE.BufferGeometry;
  markerReflector: THREE.BufferGeometry;
}

export function useAlpineGlbAssets(): AlpineGlbGeometrySet {
  const pine = useGLTF(ALPINE_GLB_PATHS.pineTree);
  const boulder = useGLTF(ALPINE_GLB_PATHS.boulder);
  const shrub = useGLTF(ALPINE_GLB_PATHS.shrub);
  const marker = useGLTF(ALPINE_GLB_PATHS.roadsideMarker);

  return useMemo(
    () => ({
      pineTrunk: findMeshGeometry(pine.scene, 'Trunk'),
      pineCanopyHigh: findMeshGeometry(pine.scene, 'CanopyHigh'),
      pineCanopyLod: findMeshGeometry(pine.scene, 'CanopyLod'),
      boulderHigh: findMeshGeometry(boulder.scene, 'BoulderHigh'),
      boulderLod: findMeshGeometry(boulder.scene, 'BoulderLod'),
      shrubHigh: findMeshGeometry(shrub.scene, 'ShrubHigh'),
      shrubLod: findMeshGeometry(shrub.scene, 'ShrubLod'),
      markerPost: findMeshGeometry(marker.scene, 'PostBody'),
      markerReflector: findMeshGeometry(marker.scene, 'ReflectorStrip'),
    }),
    [pine.scene, boulder.scene, shrub.scene, marker.scene]
  );
}
