import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import type { EnvironmentTime, EnvironmentWeather } from '../../../../state/useGameStore';
import type { TrackDataset } from '../../../../maps/harborCircuitData';
import type { AlpineGraphicsProfile } from './alpineGraphicsProfile';

interface AlpineVolumetricCloudsProps {
  dataset: TrackDataset;
  profile: AlpineGraphicsProfile;
  weather: EnvironmentWeather;
  timeOfDay: EnvironmentTime;
  sunColor: string;
}

const CLOUD_VERTEX_SHADER = /* glsl */ `
  varying vec3 vWorldPos;
  varying vec2 vUv;
  void main() {
    vUv = uv;
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

// Raymarched 3D cloud deck for High/Ultra desktop profiles with Henyey-Greenstein sun scatter
const CLOUD_RAYMARCH_FRAGMENT = /* glsl */ `
  uniform float uTime;
  uniform vec3 uCamPos;
  uniform vec3 uSunDir;
  uniform vec3 uSunColor;
  uniform vec3 uCloudBase;
  uniform vec3 uCloudShadow;
  uniform float uCoverage;
  uniform float uDensity;
  uniform int uSteps;
  varying vec3 vWorldPos;

  float hash(vec3 p) {
    p = fract(p * 0.3183099 + vec3(0.1, 0.2, 0.3));
    p *= 17.0;
    return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
  }

  float noise3d(vec3 x) {
    vec3 i = floor(x);
    vec3 f = fract(x);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(mix(hash(i + vec3(0,0,0)), hash(i + vec3(1,0,0)), f.x),
          mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
      mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x),
          mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y),
      f.z
    );
  }

  float fbm3d(vec3 p) {
    float v = 0.0;
    float a = 0.52;
    for (int i = 0; i < 4; i++) {
      v += a * noise3d(p);
      p = p * 2.04 + vec3(13.1, 5.7, 9.3);
      a *= 0.48;
    }
    return v;
  }

  float cloudDensityAt(vec3 p) {
    vec3 q = p * vec3(0.0022, 0.011, 0.0022) + vec3(uTime * 0.012, 0.0, uTime * 0.006);
    float n = fbm3d(q);
    float heightMask = 1.0 - abs((p.y - 210.0) / 52.0);
    heightMask = clamp(heightMask, 0.0, 1.0);
    float d = smoothstep(1.0 - uCoverage, 1.0 - uCoverage + 0.34, n * heightMask);
    return d * uDensity;
  }

  void main() {
    vec3 rayDir = normalize(vWorldPos - uCamPos);
    if (rayDir.y < 0.025) discard;

    float tBottom = (165.0 - uCamPos.y) / rayDir.y;
    float tTop = (255.0 - uCamPos.y) / rayDir.y;
    if (tTop <= 0.0) discard;
    float tStart = max(0.0, tBottom);
    float tEnd = min(tTop, 1950.0);
    if (tEnd <= tStart) discard;

    float stepLen = (tEnd - tStart) / float(uSteps);
    float cosTheta = dot(rayDir, normalize(uSunDir));
    float hg = 0.35 + 0.65 * pow(max(0.0, cosTheta * 0.5 + 0.5), 4.0);

    vec3 accumColor = vec3(0.0);
    float transmittance = 1.0;

    for (int i = 0; i < 16; i++) {
      if (i >= uSteps || transmittance < 0.04) break;
      float t = tStart + (float(i) + 0.5) * stepLen;
      vec3 samplePos = uCamPos + rayDir * t;
      float d = cloudDensityAt(samplePos);
      if (d > 0.002) {
        // One light-march sample toward sun for mountain/cloud self-shadowing
        float sunSample = cloudDensityAt(samplePos + normalize(uSunDir) * 34.0);
        float lightTrans = exp(-sunSample * 2.4);
        vec3 litCol = mix(uCloudShadow, uCloudBase + uSunColor * 0.38 * hg, lightTrans);
        float alphaStep = 1.0 - exp(-d * stepLen * 0.028);
        accumColor += transmittance * litCol * alphaStep;
        transmittance *= (1.0 - alphaStep);
      }
    }

    float horizonFade = smoothstep(0.025, 0.22, rayDir.y);
    float distFade = 1.0 - smoothstep(900.0, 1950.0, tStart);
    float finalAlpha = (1.0 - transmittance) * horizonFade * distFade * 0.92;
    if (finalAlpha < 0.01) discard;
    gl_FragColor = vec4(accumColor / max(0.001, 1.0 - transmittance) * finalAlpha + accumColor * (1.0 - finalAlpha), finalAlpha);
  }
`;

// Simplified single-pass procedural FBM sky cloud layer for Android Performance profile
const CLOUD_SIMPLIFIED_FRAGMENT = /* glsl */ `
  uniform float uTime;
  uniform vec3 uCamPos;
  uniform vec3 uSunDir;
  uniform vec3 uSunColor;
  uniform vec3 uCloudBase;
  uniform vec3 uCloudShadow;
  uniform float uCoverage;
  varying vec3 vWorldPos;

  float hash2(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
  }

  float noise2(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float a = hash2(i);
    float b = hash2(i + vec2(1.0, 0.0));
    float c = hash2(i + vec2(0.0, 1.0));
    float d = hash2(i + vec2(1.0, 1.0));
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
  }

  void main() {
    vec3 rayDir = normalize(vWorldPos - uCamPos);
    if (rayDir.y < 0.04) discard;
    vec2 skyUv = rayDir.xz / (rayDir.y + 0.18) * 1.35 + vec2(uTime * 0.012, uTime * 0.006);
    float n = noise2(skyUv) * 0.62 + noise2(skyUv * 2.13 + 4.2) * 0.38;
    float d = smoothstep(1.0 - uCoverage, 1.0 - uCoverage + 0.32, n);
    float silver = pow(max(0.0, dot(rayDir, normalize(uSunDir))), 5.0);
    vec3 col = mix(uCloudShadow, uCloudBase, d * 0.75 + 0.25) + uSunColor * silver * 0.35;
    float horizonFade = smoothstep(0.04, 0.24, rayDir.y);
    float alpha = d * horizonFade * 0.72;
    if (alpha < 0.01) discard;
    gl_FragColor = vec4(col, alpha);
  }
`;

export function AlpineVolumetricClouds({
  dataset,
  profile,
  weather,
  timeOfDay,
  sunColor,
}: AlpineVolumetricCloudsProps) {
  const { camera } = useThree();
  const domeRef = useRef<THREE.Mesh>(null);
  const puffRef = useRef<THREE.InstancedMesh>(null);

  const cloudColors = useMemo(() => {
    const sun = new THREE.Color(sunColor);
    const base = new THREE.Color(
      timeOfDay === 'night'
        ? '#263652'
        : timeOfDay === 'sunset'
          ? '#ffd5b8'
          : timeOfDay === 'dawn'
            ? '#ffe2c8'
            : weather === 'rain'
              ? '#9ba7b4'
              : weather === 'overcast'
                ? '#ccd4dc'
                : '#f7f9fc'
    );
    const shadow = new THREE.Color(
      timeOfDay === 'night'
        ? '#0f172a'
        : timeOfDay === 'sunset'
          ? '#75536c'
          : weather === 'rain'
            ? '#475569'
            : '#7c92a8'
    );
    const coverage = weather === 'rain' ? 0.78 : weather === 'overcast' ? 0.66 : 0.48;
    const density = weather === 'rain' ? 1.35 : weather === 'overcast' ? 1.15 : 0.95;
    return { sun, base, shadow, coverage, density };
  }, [sunColor, timeOfDay, weather]);

  const shaderMaterial = useMemo(() => {
    const isRaymarched = profile.volumetricCloudsMode === 'raymarched';
    return new THREE.ShaderMaterial({
      vertexShader: CLOUD_VERTEX_SHADER,
      fragmentShader: isRaymarched ? CLOUD_RAYMARCH_FRAGMENT : CLOUD_SIMPLIFIED_FRAGMENT,
      transparent: true,
      depthWrite: false,
      side: THREE.BackSide,
      uniforms: {
        uTime: { value: 0 },
        uCamPos: { value: new THREE.Vector3() },
        uSunDir: { value: new THREE.Vector3(0.45, 0.75, -0.48).normalize() },
        uSunColor: { value: new THREE.Color('#fff2d8') },
        uCloudBase: { value: new THREE.Color('#f7f9fc') },
        uCloudShadow: { value: new THREE.Color('#7c92a8') },
        uCoverage: { value: 0.48 },
        uDensity: { value: 0.95 },
        uSteps: { value: profile.cloudSliceCount },
      },
    });
  }, [profile.volumetricCloudsMode, profile.cloudSliceCount]);

  useEffect(() => {
    shaderMaterial.uniforms.uSunColor.value.copy(cloudColors.sun);
    shaderMaterial.uniforms.uCloudBase.value.copy(cloudColors.base);
    shaderMaterial.uniforms.uCloudShadow.value.copy(cloudColors.shadow);
    shaderMaterial.uniforms.uCoverage.value = cloudColors.coverage;
    shaderMaterial.uniforms.uDensity.value = cloudColors.density;
  }, [shaderMaterial, cloudColors]);

  useEffect(() => () => shaderMaterial.dispose(), [shaderMaterial]);

  // Low-altitude mountain valley cloud wisps drifting around peaks
  const cloudPuffs = useMemo(() => {
    const puffs: { pos: THREE.Vector3; rotY: number; scale: THREE.Vector3 }[] = [];
    const stride = profile.cloudInstanceStride;
    for (let i = 18; i < dataset.samples.length; i += stride) {
      const sample = dataset.samples[i];
      const side = i % 2 ? 1 : -1;
      const cx = sample.position.x + sample.right.x * side * 215;
      const cz = sample.position.z + sample.right.z * side * 215;
      const baseY = sample.position.y + 104 + (i % 3) * 8;
      const count = profile.tier === 'high' ? 4 : 2;
      for (let j = 0; j < count; j++) {
        const angle = (j / count) * Math.PI * 2;
        const radius = j === 0 ? 0 : 16 + (j % 2) * 9;
        puffs.push({
          pos: new THREE.Vector3(
            cx + Math.cos(angle) * radius,
            baseY + (j % 3) * 2.8,
            cz + Math.sin(angle) * radius
          ),
          rotY: angle,
          scale: new THREE.Vector3(28 + (j % 3) * 8, 8.5 + (j % 2) * 3, 18 + (j % 2) * 5),
        });
      }
    }
    return puffs;
  }, [dataset, profile.cloudInstanceStride, profile.tier]);

  useLayoutEffect(() => {
    const mesh = puffRef.current;
    if (!mesh) return;
    const dummy = new THREE.Object3D();
    cloudPuffs.forEach((p, idx) => {
      dummy.position.copy(p.pos);
      dummy.rotation.set(0, p.rotY, 0);
      dummy.scale.copy(p.scale);
      dummy.updateMatrix();
      mesh.setMatrixAt(idx, dummy.matrix);
    });
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
  }, [cloudPuffs]);

  useFrame((_, delta) => {
    shaderMaterial.uniforms.uTime.value += delta;
    shaderMaterial.uniforms.uCamPos.value.copy(camera.position);
    if (domeRef.current) {
      domeRef.current.position.copy(camera.position);
    }
    if (puffRef.current) {
      puffRef.current.position.x = Math.sin(shaderMaterial.uniforms.uTime.value * 0.04) * 18;
      puffRef.current.position.z = Math.cos(shaderMaterial.uniforms.uTime.value * 0.03) * 14;
    }
  });

  const domeRadius = 1150 * dataset.worldScale;

  return (
    <group>
      <mesh ref={domeRef} material={shaderMaterial} renderOrder={-1} frustumCulled={false}>
        <sphereGeometry args={[domeRadius, 32, 20]} />
      </mesh>
      {cloudPuffs.length > 0 && (
        <instancedMesh
          ref={puffRef}
          args={[undefined, undefined, cloudPuffs.length]}
          frustumCulled={false}
        >
          <sphereGeometry args={[1, 10, 7]} />
          <meshStandardMaterial
            color={cloudColors.base}
            emissive={cloudColors.shadow}
            emissiveIntensity={0.2}
            roughness={0.95}
            transparent
            opacity={weather === 'clear' ? 0.34 : 0.52}
            depthWrite={false}
          />
        </instancedMesh>
      )}
    </group>
  );
}
