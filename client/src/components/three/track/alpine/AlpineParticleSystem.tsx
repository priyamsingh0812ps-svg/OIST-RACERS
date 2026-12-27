import { useEffect, useMemo, useRef, type MutableRefObject } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import type { EnvironmentTime, EnvironmentWeather } from '../../../../state/useGameStore';
import type { AlpineGraphicsProfile } from './alpineGraphicsProfile';

export interface PlayerVisualSample {
  x: number;
  y?: number;
  z: number;
  yaw?: number;
  speedMs: number;
  isDrifting?: boolean;
  isBoosting?: boolean;
  isBraking?: boolean;
  throttle?: boolean;
}

interface AlpineParticleSystemProps {
  profile: AlpineGraphicsProfile;
  playerSampleRef: MutableRefObject<PlayerVisualSample>;
  weather: EnvironmentWeather;
  timeOfDay: EnvironmentTime;
  paused: boolean;
}

const PARTICLE_VERTEX = /* glsl */ `
  attribute float aSize;
  attribute float aAlpha;
  attribute float aKind;
  attribute float aSpin;
  varying vec3 vColor;
  varying float vAlpha;
  varying float vKind;
  varying float vSpin;
  uniform float uPixelRatio;

  void main() {
    vColor = color;
    vAlpha = aAlpha;
    vKind = aKind;
    vSpin = aSpin;
    vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
    float dist = max(1.0, -mvPos.z);
    gl_PointSize = clamp((aSize * uPixelRatio * 240.0) / dist, 1.5, 96.0);
    gl_Position = projectionMatrix * mvPos;
  }
`;

const PARTICLE_FRAGMENT = /* glsl */ `
  varying vec3 vColor;
  varying float vAlpha;
  varying float vKind;
  varying float vSpin;

  void main() {
    if (vAlpha <= 0.005) discard;
    vec2 p = gl_PointCoord * 2.0 - 1.0;

    // Kind 4: rotated alpine/autumn leaf silhouette
    if (vKind > 3.5) {
      float c = cos(vSpin);
      float s = sin(vSpin);
      vec2 rp = vec2(c * p.x - s * p.y, s * p.x + c * p.y);
      float leafShape = abs(rp.x) * 1.45 + abs(rp.y) * 0.72;
      float alpha = smoothstep(0.92, 0.45, leafShape) * vAlpha;
      if (alpha <= 0.01) discard;
      gl_FragColor = vec4(vColor, alpha);
      return;
    }

    float r2 = dot(p, p);
    if (r2 > 1.0) discard;

    // Kind 2: bright boost plasma/spark core
    if (vKind > 1.5 && vKind < 2.5) {
      float core = exp(-r2 * 4.2);
      gl_FragColor = vec4(vColor * (1.2 + core * 1.4), core * vAlpha);
      return;
    }

    // Smoke / dust / environmental motes: soft radial falloff
    float soft = pow(max(0.0, 1.0 - r2), 1.75);
    gl_FragColor = vec4(vColor, soft * vAlpha);
  }
`;

export function AlpineParticleSystem({
  profile,
  playerSampleRef,
  weather,
  timeOfDay,
  paused,
}: AlpineParticleSystemProps) {
  const { camera, gl } = useThree();
  const pointsRef = useRef<THREE.Points>(null);

  const counts = profile.particleCounts;
  const totalCount =
    counts.tireSmoke +
    counts.roadDust +
    counts.boostExhaust +
    counts.envDust +
    counts.fallingLeaves;

  // Pre-allocated typed-array object pool (zero per-frame heap allocations)
  const pool = useMemo(() => {
    const n = Math.max(1, totalCount);
    return {
      capacity: n,
      positions: new Float32Array(n * 3),
      velocities: new Float32Array(n * 3),
      colors: new Float32Array(n * 3),
      sizes: new Float32Array(n),
      alphas: new Float32Array(n),
      kinds: new Float32Array(n),
      spins: new Float32Array(n),
      ages: new Float32Array(n),
      maxAges: new Float32Array(n),
      baseSizes: new Float32Array(n),
      baseAlphas: new Float32Array(n),
      // Segment offsets inside single pooled buffer
      smokeStart: 0,
      smokeCount: counts.tireSmoke,
      smokeCursor: 0,
      dustStart: counts.tireSmoke,
      dustCount: counts.roadDust,
      dustCursor: 0,
      boostStart: counts.tireSmoke + counts.roadDust,
      boostCount: counts.boostExhaust,
      boostCursor: 0,
      envStart: counts.tireSmoke + counts.roadDust + counts.boostExhaust,
      envCount: counts.envDust,
      leafStart: counts.tireSmoke + counts.roadDust + counts.boostExhaust + counts.envDust,
      leafCount: counts.fallingLeaves,
      smokeAccum: 0,
      dustAccum: 0,
      boostAccum: 0,
      seed: 1337,
    };
  }, [
    totalCount,
    counts.tireSmoke,
    counts.roadDust,
    counts.boostExhaust,
    counts.envDust,
    counts.fallingLeaves,
  ]);

  const geometry = useMemo(() => {
    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.BufferAttribute(pool.positions, 3));
    geom.setAttribute('color', new THREE.BufferAttribute(pool.colors, 3));
    geom.setAttribute('aSize', new THREE.BufferAttribute(pool.sizes, 1));
    geom.setAttribute('aAlpha', new THREE.BufferAttribute(pool.alphas, 1));
    geom.setAttribute('aKind', new THREE.BufferAttribute(pool.kinds, 1));
    geom.setAttribute('aSpin', new THREE.BufferAttribute(pool.spins, 1));

    const rand = () => {
      pool.seed = (pool.seed * 16807) % 2147483647;
      return (pool.seed - 1) / 2147483646;
    };

    // Initialize ambient dust & falling leaves inside the pool
    for (let i = 0; i < pool.envCount; i++) {
      const idx = pool.envStart + i;
      pool.ages[idx] = rand() * 6;
      pool.maxAges[idx] = 6 + rand() * 4;
      pool.kinds[idx] = 3;
      pool.baseSizes[idx] = 0.16 + rand() * 0.22;
      pool.baseAlphas[idx] = timeOfDay === 'night' ? 0.18 : 0.34;
      pool.colors[idx * 3] = timeOfDay === 'sunset' ? 1.0 : 0.92;
      pool.colors[idx * 3 + 1] = timeOfDay === 'sunset' ? 0.85 : 0.95;
      pool.colors[idx * 3 + 2] = timeOfDay === 'sunset' ? 0.72 : 0.98;
      pool.positions[idx * 3] = (rand() - 0.5) * 65;
      pool.positions[idx * 3 + 1] = 1 + rand() * 14;
      pool.positions[idx * 3 + 2] = (rand() - 0.5) * 65;
      pool.velocities[idx * 3] = (rand() - 0.5) * 0.6;
      pool.velocities[idx * 3 + 1] = 0.1 + rand() * 0.2;
      pool.velocities[idx * 3 + 2] = (rand() - 0.5) * 0.6;
    }

    const leafPalette = [
      [0.82, 0.48, 0.18],
      [0.74, 0.58, 0.2],
      [0.36, 0.58, 0.28],
      [0.68, 0.34, 0.18],
    ];
    for (let i = 0; i < pool.leafCount; i++) {
      const idx = pool.leafStart + i;
      const col = leafPalette[i % leafPalette.length];
      pool.ages[idx] = rand() * 7;
      pool.maxAges[idx] = 7 + rand() * 4;
      pool.kinds[idx] = 4;
      pool.baseSizes[idx] = 0.22 + rand() * 0.18;
      pool.baseAlphas[idx] = 0.86;
      pool.spins[idx] = rand() * Math.PI * 2;
      pool.colors[idx * 3] = col[0];
      pool.colors[idx * 3 + 1] = col[1];
      pool.colors[idx * 3 + 2] = col[2];
      pool.positions[idx * 3] = (rand() - 0.5) * 70;
      pool.positions[idx * 3 + 1] = 2 + rand() * 16;
      pool.positions[idx * 3 + 2] = (rand() - 0.5) * 70;
      pool.velocities[idx * 3] = 0.8 + rand() * 0.9;
      pool.velocities[idx * 3 + 1] = -(0.9 + rand() * 0.8);
      pool.velocities[idx * 3 + 2] = (rand() - 0.5) * 0.8;
    }

    // Mark vehicle pools inactive initially
    for (let i = 0; i < pool.envStart; i++) {
      pool.ages[i] = 999;
      pool.maxAges[i] = 1;
      pool.alphas[i] = 0;
    }

    return geom;
  }, [pool, timeOfDay]);

  const material = useMemo(() => {
    return new THREE.ShaderMaterial({
      vertexShader: PARTICLE_VERTEX,
      fragmentShader: PARTICLE_FRAGMENT,
      transparent: true,
      depthWrite: false,
      vertexColors: true,
      uniforms: {
        uPixelRatio: { value: Math.min(2, gl.getPixelRatio()) },
      },
    });
  }, [gl]);

  useEffect(() => {
    return () => {
      geometry.dispose();
      material.dispose();
    };
  }, [geometry, material]);

  useFrame((_, rawDelta) => {
    if (totalCount <= 0 || paused) return;
    const dt = Math.min(rawDelta, 0.05);
    const sample = playerSampleRef.current;
    const px = sample.x;
    const py = sample.y ?? 1.0;
    const pz = sample.z;
    const yaw = sample.yaw ?? 0;
    const sinY = Math.sin(yaw);
    const cosY = Math.cos(yaw);
    const speed = Math.abs(sample.speedMs);

    const rand = () => {
      pool.seed = (pool.seed * 16807) % 2147483647;
      return (pool.seed - 1) / 2147483646;
    };

    const spawn = (
      idx: number,
      x: number,
      y: number,
      z: number,
      vx: number,
      vy: number,
      vz: number,
      size: number,
      alpha: number,
      maxAge: number,
      kind: number,
      r: number,
      g: number,
      b: number
    ) => {
      const p3 = idx * 3;
      pool.positions[p3] = x;
      pool.positions[p3 + 1] = y;
      pool.positions[p3 + 2] = z;
      pool.velocities[p3] = vx;
      pool.velocities[p3 + 1] = vy;
      pool.velocities[p3 + 2] = vz;
      pool.colors[p3] = r;
      pool.colors[p3 + 1] = g;
      pool.colors[p3 + 2] = b;
      pool.baseSizes[idx] = size;
      pool.sizes[idx] = size;
      pool.baseAlphas[idx] = alpha;
      pool.alphas[idx] = alpha;
      pool.ages[idx] = 0;
      pool.maxAges[idx] = maxAge;
      pool.kinds[idx] = kind;
    };

    // 1. Tire Smoke & Drift Smoke (rear tires at local (±0.85, 0.25, -1.36))
    const wantsSmoke =
      pool.smokeCount > 0 &&
      ((sample.isDrifting && speed > 5) || (sample.isBraking && speed > 10));
    if (wantsSmoke) {
      pool.smokeAccum += dt * (sample.isDrifting ? 56 : 32);
      const emit = Math.min(4, Math.floor(pool.smokeAccum));
      pool.smokeAccum -= emit;
      for (let e = 0; e < emit; e++) {
        const side = e % 2 === 0 ? -0.86 : 0.86;
        const wx = px + cosY * side - sinY * 1.38;
        const wz = pz - sinY * side - cosY * 1.38;
        const idx = pool.smokeStart + pool.smokeCursor;
        pool.smokeCursor = (pool.smokeCursor + 1) % pool.smokeCount;
        const shade = weather === 'rain' ? 0.72 : 0.84;
        spawn(
          idx,
          wx + (rand() - 0.5) * 0.24,
          py + 0.18,
          wz + (rand() - 0.5) * 0.24,
          (rand() - 0.5) * 1.1 - sinY * 1.2,
          0.65 + rand() * 0.75,
          (rand() - 0.5) * 1.1 - cosY * 1.2,
          sample.isDrifting ? 0.72 + rand() * 0.4 : 0.5 + rand() * 0.28,
          sample.isDrifting ? 0.46 : 0.28,
          0.65 + rand() * 0.45,
          0,
          shade,
          shade,
          shade + 0.03
        );
      }
    }

    // 2. Road Dust / Water Spray at speed
    if (pool.dustCount > 0 && speed > 12) {
      pool.dustAccum += dt * Math.min(48, speed * 0.9);
      const emit = Math.min(3, Math.floor(pool.dustAccum));
      pool.dustAccum -= emit;
      for (let e = 0; e < emit; e++) {
        const side = (e % 2 === 0 ? -1 : 1) * (0.78 + rand() * 0.2);
        const wx = px + cosY * side - sinY * 1.45;
        const wz = pz - sinY * side - cosY * 1.45;
        const idx = pool.dustStart + pool.dustCursor;
        pool.dustCursor = (pool.dustCursor + 1) % pool.dustCount;
        const isRain = weather === 'rain';
        spawn(
          idx,
          wx,
          py + 0.12,
          wz,
          (rand() - 0.5) * 1.4 - sinY * 1.6,
          0.35 + rand() * 0.55,
          (rand() - 0.5) * 1.4 - cosY * 1.6,
          isRain ? 0.36 + rand() * 0.25 : 0.42 + rand() * 0.32,
          isRain ? 0.28 : 0.22,
          0.42 + rand() * 0.3,
          1,
          isRain ? 0.78 : 0.62,
          isRain ? 0.85 : 0.58,
          isRain ? 0.92 : 0.48
        );
      }
    }

    // 3. Vehicle Acceleration / Nitro Exhaust
    const wantsBoost =
      pool.boostCount > 0 &&
      (sample.isBoosting || (sample.throttle && speed > 2 && speed < 18));
    if (wantsBoost) {
      pool.boostAccum += dt * (sample.isBoosting ? 72 : 24);
      const emit = Math.min(4, Math.floor(pool.boostAccum));
      pool.boostAccum -= emit;
      for (let e = 0; e < emit; e++) {
        const pipe = e % 2 === 0 ? -0.42 : 0.42;
        const wx = px + cosY * pipe - sinY * 1.92;
        const wz = pz - sinY * pipe - cosY * 1.92;
        const idx = pool.boostStart + pool.boostCursor;
        pool.boostCursor = (pool.boostCursor + 1) % pool.boostCount;
        const isNitro = Boolean(sample.isBoosting);
        spawn(
          idx,
          wx + (rand() - 0.5) * 0.1,
          py + 0.36 + (rand() - 0.5) * 0.08,
          wz + (rand() - 0.5) * 0.1,
          -sinY * (isNitro ? 7 : 3) + (rand() - 0.5) * 0.8,
          0.25 + rand() * 0.4,
          -cosY * (isNitro ? 7 : 3) + (rand() - 0.5) * 0.8,
          isNitro ? 0.38 + rand() * 0.22 : 0.24,
          isNitro ? 0.9 : 0.35,
          isNitro ? 0.22 + rand() * 0.12 : 0.28,
          2,
          isNitro ? 0.42 : 0.85,
          isNitro ? 0.88 : 0.62,
          isNitro ? 1.45 : 0.38
        );
      }
    }

    // Integrate all pooled particles in place
    for (let i = 0; i < pool.capacity; i++) {
      const p3 = i * 3;
      const age = pool.ages[i] + dt;
      pool.ages[i] = age;
      const maxAge = pool.maxAges[i];

      if (i >= pool.envStart) {
        // Wrap ambient dust & falling leaves seamlessly in a box around the camera
        if (age >= maxAge) pool.ages[i] = 0;
        const flutter = i >= pool.leafStart ? Math.sin(age * 3.1 + i) * 0.9 : 0;
        pool.positions[p3] += (pool.velocities[p3] + flutter) * dt;
        pool.positions[p3 + 1] += pool.velocities[p3 + 1] * dt;
        pool.positions[p3 + 2] += pool.velocities[p3 + 2] * dt;
        pool.spins[i] += dt * (i >= pool.leafStart ? 2.4 : 0.4);

        const rx = pool.positions[p3] - camera.position.x;
        const ry = pool.positions[p3 + 1] - camera.position.y;
        const rz = pool.positions[p3 + 2] - camera.position.z;
        if (rx > 36) pool.positions[p3] -= 72;
        else if (rx < -36) pool.positions[p3] += 72;
        if (rz > 36) pool.positions[p3 + 2] -= 72;
        else if (rz < -36) pool.positions[p3 + 2] += 72;
        if (ry < -4) pool.positions[p3 + 1] += 20;
        else if (ry > 16) pool.positions[p3 + 1] -= 20;

        const lifeT = pool.ages[i] / maxAge;
        const envelope = Math.sin(lifeT * Math.PI);
        pool.alphas[i] = pool.baseAlphas[i] * envelope;
        pool.sizes[i] = pool.baseSizes[i];
      } else if (age < maxAge) {
        const lifeT = age / maxAge;
        pool.positions[p3] += pool.velocities[p3] * dt;
        pool.positions[p3 + 1] += pool.velocities[p3 + 1] * dt;
        pool.positions[p3 + 2] += pool.velocities[p3 + 2] * dt;
        pool.velocities[p3] *= 1 - dt * 1.4;
        pool.velocities[p3 + 2] *= 1 - dt * 1.4;
        pool.sizes[i] = pool.baseSizes[i] * (1 + lifeT * (pool.kinds[i] === 0 ? 1.85 : 0.7));
        pool.alphas[i] = pool.baseAlphas[i] * (1 - lifeT) * (1 - lifeT);
      } else {
        pool.alphas[i] = 0;
      }
    }

    (geometry.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
    (geometry.getAttribute('color') as THREE.BufferAttribute).needsUpdate = true;
    (geometry.getAttribute('aSize') as THREE.BufferAttribute).needsUpdate = true;
    (geometry.getAttribute('aAlpha') as THREE.BufferAttribute).needsUpdate = true;
    (geometry.getAttribute('aKind') as THREE.BufferAttribute).needsUpdate = true;
    (geometry.getAttribute('aSpin') as THREE.BufferAttribute).needsUpdate = true;
  });

  if (totalCount <= 0) return null;

  return (
    <points
      ref={pointsRef}
      geometry={geometry}
      material={material}
      frustumCulled={false}
      renderOrder={5}
    />
  );
}
