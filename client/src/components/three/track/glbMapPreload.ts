import { useGLTF } from '@react-three/drei';

export function preloadMoscowMap() {
  useGLTF.preload('/maps/sports_car_racing_moscow.glb');
}

export function preloadAngelValleyMap() {
  useGLTF.preload('/maps/burnout_revenge_angel_valley_track.glb');
}
