import { useGLTF } from '@react-three/drei';

/** Warm the existing GLTFLoader cache before the selected race is launched. */
export function preloadOffRoadMap() {
  useGLTF.preload('/maps/new-map.glb');
}
