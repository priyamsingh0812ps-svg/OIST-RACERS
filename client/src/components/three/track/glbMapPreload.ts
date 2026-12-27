import { useGLTF } from '@react-three/drei';

export function preloadAngelValleyMap() {
  useGLTF.preload('/maps/burnout_revenge_angel_valley_track.glb');
}
