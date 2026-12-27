import { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import type { EnvironmentTime, EnvironmentWeather } from '../../../../state/useGameStore';
import type { TrackDataset } from '../../../../maps/harborCircuitData';
import { createAtmosphereDome } from '../atmosphere';
import type { AlpineGraphicsProfile } from './alpineGraphicsProfile';

interface AlpineLightingRigProps {
  dataset: TrackDataset;
  profile: AlpineGraphicsProfile;
  atmosphere: {
    zenith: string;
    sky: string;
    fog: string;
    sun: string;
    sunIntensity: number;
    ambientIntensity: number;
  };
  weather: EnvironmentWeather;
  timeOfDay: EnvironmentTime;
}

/**
 * Builds a spherical-harmonic LightProbe matching the sky zenith, horizon fog,
 * sun lobe, and valley ground bounce for physically grounded indirect GI.
 */
function buildAlpineLightProbe(
  zenithHex: string,
  skyHex: string,
  groundHex: string,
  sunHex: string,
  sunIntensity: number
): THREE.LightProbe {
  const sh = new THREE.SphericalHarmonics3();
  const zenith = new THREE.Color(zenithHex);
  const sky = new THREE.Color(skyHex);
  const ground = new THREE.Color(groundHex);
  const sun = new THREE.Color(sunHex);

  const l0 = new THREE.Color().copy(sky).lerp(ground, 0.35);
  const l1Y = new THREE.Color().copy(zenith).sub(ground).multiplyScalar(0.32);
  const sunDir = new THREE.Vector3(0.46, 0.72, -0.52).normalize();
  const sunScale = Math.min(1.0, sunIntensity * 0.16);

  // Order-2 SH approximation: constant ambient + vertical sky/ground gradient + sun lobe
  sh.coefficients[0].set(l0.r * 1.4, l0.g * 1.4, l0.b * 1.4);
  sh.coefficients[1].set(l1Y.r, l1Y.g, l1Y.b);
  sh.coefficients[2].set(sun.r * sunDir.z * sunScale, sun.g * sunDir.z * sunScale, sun.b * sunDir.z * sunScale);
  sh.coefficients[3].set(sun.r * sunDir.x * sunScale, sun.g * sunDir.x * sunScale, sun.b * sunDir.x * sunScale);

  const probe = new THREE.LightProbe(sh, 0.85);
  return probe;
}

export function AlpineLightingRig({
  dataset,
  profile,
  atmosphere,
  weather,
  timeOfDay,
}: AlpineLightingRigProps) {
  const { camera } = useThree();
  const shadowRef = useRef<THREE.DirectionalLight>(null);

  const skyGeometry = useMemo(
    () => createAtmosphereDome(atmosphere.zenith, atmosphere.sky, atmosphere.fog),
    [atmosphere.zenith, atmosphere.sky, atmosphere.fog]
  );

  useEffect(() => () => skyGeometry.dispose(), [skyGeometry]);

  const lightProbe = useMemo(
    () =>
      buildAlpineLightProbe(
        atmosphere.zenith,
        atmosphere.sky,
        dataset.theme.hemiGround,
        atmosphere.sun,
        atmosphere.sunIntensity
      ),
    [atmosphere.zenith, atmosphere.sky, dataset.theme.hemiGround, atmosphere.sun, atmosphere.sunIntensity]
  );

  useFrame(() => {
    const light = shadowRef.current;
    if (!light) return;
    const sx = Math.round(camera.position.x / 8) * 8;
    const sz = Math.round(camera.position.z / 8) * 8;
    light.position.set(sx + 95, 170, sz - 115);
    light.target.position.set(sx, 0, sz);
    light.target.updateMatrixWorld();
  });

  const rimColor =
    timeOfDay === 'night'
      ? '#4d76b8'
      : timeOfDay === 'sunset'
        ? '#c797b4'
        : weather === 'rain'
          ? '#a7bfd4'
          : '#cfe4ff';

  return (
    <group>
      <mesh
        geometry={skyGeometry}
        scale={[1420 * dataset.worldScale, 1420 * dataset.worldScale, 1420 * dataset.worldScale]}
      >
        <meshBasicMaterial vertexColors side={THREE.BackSide} fog={false} depthWrite={false} />
      </mesh>

      {/* Global illumination: SH LightProbe + sky/ground hemisphere + subtle ambient */}
      <primitive object={lightProbe} />
      <ambientLight intensity={atmosphere.ambientIntensity * 0.72} color={atmosphere.fog} />
      <hemisphereLight
        args={[atmosphere.sky, dataset.theme.hemiGround, timeOfDay === 'night' ? 0.55 : 1.05]}
      />

      {/* Key directional sunlight with tight, profile-scaled shadow frustum */}
      <directionalLight
        ref={shadowRef}
        position={[95, 170, -115]}
        intensity={atmosphere.sunIntensity * 0.84}
        color={atmosphere.sun}
        castShadow={profile.shadowsEnabled}
        shadow-mapSize={[profile.shadowMapSize, profile.shadowMapSize]}
        shadow-camera-left={-profile.shadowBounds}
        shadow-camera-right={profile.shadowBounds}
        shadow-camera-top={profile.shadowBounds}
        shadow-camera-bottom={-profile.shadowBounds}
        shadow-camera-near={10}
        shadow-camera-far={360}
        shadow-bias={-0.0004}
        shadow-normalBias={0.035}
      />

      {/* Indirect mountain valley bounce / sky rim fill */}
      <directionalLight
        position={[-110, 75, 115]}
        intensity={timeOfDay === 'night' ? 0.72 : 0.46}
        color={rimColor}
      />
    </group>
  );
}
