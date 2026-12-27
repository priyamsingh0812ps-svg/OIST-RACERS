import * as THREE from 'three';
import type { TrackDataset } from '../../../maps/harborCircuitData';
import type { EnvironmentTime, EnvironmentWeather } from '../../../state/useGameStore';

export function getAtmosphere(
  theme: TrackDataset['theme'],
  weather: EnvironmentWeather,
  time: EnvironmentTime
) {
  const tint = new THREE.Color();
  const zenith = new THREE.Color(theme.zenithColor);
  const sky = new THREE.Color(theme.skyColor);
  const fog = new THREE.Color(theme.fogColor);
  let sun = new THREE.Color(theme.sunColor);
  let sunIntensity = 3.1;
  let ambientIntensity = 0.42;
  let fogFarScale = 1;

  if (time === 'dawn') {
    tint.set('#ffb878'); sky.lerp(tint, 0.3); fog.lerp(tint, 0.2);
    zenith.lerp(new THREE.Color('#786f94'), 0.32);
    sun = new THREE.Color('#ffb675'); sunIntensity = 2.1;
  } else if (time === 'sunset') {
    tint.set('#ff8758'); sky.lerp(tint, 0.42); fog.lerp(tint, 0.34);
    zenith.lerp(new THREE.Color('#514976'), 0.56);
    sun = new THREE.Color('#ff9b62'); sunIntensity = 2.35;
  } else if (time === 'night') {
    zenith.set('#030817'); sky.set('#07101f'); fog.set('#101b2b'); sun.set('#759bd2');
    sunIntensity = 0.45; ambientIntensity = 0.25; fogFarScale = 0.78;
  }

  if (weather !== 'clear') {
    const cloud = new THREE.Color('#8d9aa4');
    const strength = weather === 'rain' ? 0.57 : 0.42;
    sky.lerp(cloud, strength); fog.lerp(cloud, strength * 0.55);
    zenith.lerp(cloud, strength * 0.32);
    sunIntensity *= weather === 'rain' ? 0.52 : 0.68;
    ambientIntensity += 0.16;
    fogFarScale *= weather === 'rain' ? 0.72 : 0.84;
  }

  return {
    zenith: `#${zenith.getHexString()}`,
    sky: `#${sky.getHexString()}`,
    fog: `#${fog.getHexString()}`,
    sun: `#${sun.getHexString()}`,
    sunIntensity,
    ambientIntensity,
    fogFarScale,
  };
}

export function createAtmosphereDome(zenithHex: string, horizonHex: string, groundHex: string) {
  const geometry = new THREE.SphereGeometry(1, 64, 40);
  const zenith = new THREE.Color(zenithHex);
  const horizon = new THREE.Color(horizonHex);
  const ground = new THREE.Color(groundHex);
  const colors: number[] = [];
  const position = geometry.getAttribute('position');
  const color = new THREE.Color();
  for (let i = 0; i < position.count; i++) {
    const y = position.getY(i);
    if (y >= 0) color.copy(horizon).lerp(zenith, Math.pow(y, 0.62));
    else color.copy(horizon).lerp(ground, Math.min(1, -y * 1.1));
    colors.push(color.r, color.g, color.b);
  }
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  return geometry;
}
