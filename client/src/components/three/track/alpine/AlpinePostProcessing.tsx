import { useEffect, useMemo } from 'react';
import { useThree } from '@react-three/fiber';
import { Bloom, EffectComposer, ToneMapping } from '@react-three/postprocessing';
import { BlendFunction, Effect, EffectAttribute, ToneMappingMode } from 'postprocessing';
import * as THREE from 'three';
import type { EnvironmentWeather } from '../../../../state/useGameStore';
import type { AlpineGraphicsProfile } from './alpineGraphicsProfile';

const ALPINE_SSR_FRAGMENT = /* glsl */ `
  uniform mat4 uInvProj;
  uniform mat4 uProj;
  uniform mat3 uViewToWorldNormal;
  uniform float uIntensity;
  uniform float uWetness;
  uniform int uSteps;
  uniform int uBinarySteps;

  vec3 reconstructViewPos(vec2 uv, float d) {
    vec4 clip = vec4(uv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0);
    vec4 view = uInvProj * clip;
    return view.xyz / max(0.0001, view.w);
  }

  vec3 computeSmoothViewNormal(vec2 uv, vec3 viewPos) {
    vec2 dx = vec2(texelSize.x, 0.0);
    vec2 dy = vec2(0.0, texelSize.y);
    float dR = readDepth(uv + dx);
    float dL = readDepth(uv - dx);
    float dU = readDepth(uv + dy);
    float dD = readDepth(uv - dy);
    vec3 pR = reconstructViewPos(uv + dx, dR);
    vec3 pL = reconstructViewPos(uv - dx, dL);
    vec3 pU = reconstructViewPos(uv + dy, dU);
    vec3 pD = reconstructViewPos(uv - dy, dD);
    vec3 dpdx = abs(pR.z - viewPos.z) < abs(viewPos.z - pL.z) ? (pR - viewPos) : (viewPos - pL);
    vec3 dpdy = abs(pU.z - viewPos.z) < abs(viewPos.z - pD.z) ? (pU - viewPos) : (viewPos - pD);
    vec3 n = cross(dpdx, dpdy);
    float len = length(n);
    return len > 1e-5 ? (n / len) : vec3(0.0, 1.0, 0.0);
  }

  void mainImage(const in vec4 inputColor, const in vec2 uv, const in float depth, out vec4 outputColor) {
    // Skip sky & far horizon pixels
    if (depth >= 0.9995 || uIntensity <= 0.001) {
      outputColor = inputColor;
      return;
    }

    vec3 viewPos = reconstructViewPos(uv, depth);
    float dist = -viewPos.z;
    if (dist > 140.0 || dist < 0.4) {
      outputColor = inputColor;
      return;
    }

    vec3 viewNormal = computeSmoothViewNormal(uv, viewPos);
    vec3 worldNormal = normalize(uViewToWorldNormal * viewNormal);
    // Restrict SSR cleanly to upward-facing road, wet tarmac & river water surfaces
    float flatSurfaceMask = smoothstep(0.72, 0.94, worldNormal.y);
    if (flatSurfaceMask <= 0.01) {
      outputColor = inputColor;
      return;
    }

    vec3 viewDir = normalize(viewPos);
    vec3 reflDir = normalize(reflect(viewDir, viewNormal));
    if (reflDir.z > 0.25) {
      outputColor = inputColor;
      return;
    }

    float fresnel = pow(clamp(1.0 - max(dot(viewNormal, -viewDir), 0.0), 0.0, 1.0), 3.6);
    float stepScale = mix(0.42, 0.65, clamp(dist / 65.0, 0.0, 1.0));
    vec3 hitPos = viewPos;
    vec2 hitUv = vec2(-1.0);
    bool hit = false;

    for (int i = 1; i <= 28; i++) {
      if (i > uSteps) break;
      hitPos += reflDir * stepScale;
      vec4 proj = uProj * vec4(hitPos, 1.0);
      if (proj.w <= 0.001) break;
      proj.xyz /= proj.w;
      vec2 sampleUv = proj.xy * 0.5 + 0.5;
      if (sampleUv.x < 0.01 || sampleUv.x > 0.99 || sampleUv.y < 0.01 || sampleUv.y > 0.99) break;

      float rayDepth = proj.z * 0.5 + 0.5;
      float sceneDepth = readDepth(sampleUv);
      if (sceneDepth < 0.9995 && rayDepth > sceneDepth && (rayDepth - sceneDepth) < 0.032) {
        // Binary refinement for crisp contact reflections
        vec3 lo = hitPos - reflDir * stepScale;
        vec3 hi = hitPos;
        for (int b = 0; b < 5; b++) {
          if (b >= uBinarySteps) break;
          vec3 mid = 0.5 * (lo + hi);
          vec4 mp = uProj * vec4(mid, 1.0);
          mp.xyz /= mp.w;
          vec2 mUv = mp.xy * 0.5 + 0.5;
          float mDepth = mp.z * 0.5 + 0.5;
          float sDepth = readDepth(mUv);
          if (mDepth > sDepth) hi = mid;
          else lo = mid;
          sampleUv = mUv;
        }
        hitUv = sampleUv;
        hit = true;
        break;
      }
      stepScale *= 1.08;
    }

    if (!hit) {
      outputColor = inputColor;
      return;
    }

    vec3 reflColor = texture2D(inputBuffer, hitUv).rgb;
    vec2 edge = smoothstep(vec2(0.01), vec2(0.14), hitUv) * (1.0 - smoothstep(vec2(0.86), vec2(0.99), hitUv));
    float edgeFade = edge.x * edge.y;
    float distFade = 1.0 - smoothstep(65.0, 140.0, dist);
    float reflStrength = clamp((0.08 + 0.44 * fresnel) * uIntensity * mix(0.65, 1.35, uWetness) * flatSurfaceMask * edgeFade * distFade, 0.0, 0.48);
    outputColor = vec4(mix(inputColor.rgb, reflColor, reflStrength), inputColor.a);
  }
`;

class AlpineSSREffectImpl extends Effect {
  private viewToWorldMat3 = new THREE.Matrix3();
  private activeCamera: THREE.Camera;

  constructor(camera: THREE.Camera, steps: number, binarySteps: number, wetness: number) {
    super('AlpineSSREffect', ALPINE_SSR_FRAGMENT, {
      blendFunction: BlendFunction.NORMAL,
      attributes: EffectAttribute.DEPTH,
      uniforms: new Map<string, THREE.Uniform<unknown>>([
        ['uInvProj', new THREE.Uniform(new THREE.Matrix4())],
        ['uProj', new THREE.Uniform(new THREE.Matrix4())],
        ['uViewToWorldNormal', new THREE.Uniform(new THREE.Matrix3())],
        ['uIntensity', new THREE.Uniform(0.75)],
        ['uWetness', new THREE.Uniform(wetness)],
        ['uSteps', new THREE.Uniform(steps)],
        ['uBinarySteps', new THREE.Uniform(binarySteps)],
      ]),
    });
    this.activeCamera = camera;
  }

  setParams(camera: THREE.Camera, steps: number, binarySteps: number, wetness: number) {
    this.activeCamera = camera;
    this.uniforms.get('uSteps')!.value = steps;
    this.uniforms.get('uBinarySteps')!.value = binarySteps;
    this.uniforms.get('uWetness')!.value = wetness;
  }

  update() {
    (this.uniforms.get('uInvProj')!.value as THREE.Matrix4).copy(this.activeCamera.projectionMatrixInverse);
    (this.uniforms.get('uProj')!.value as THREE.Matrix4).copy(this.activeCamera.projectionMatrix);
    this.viewToWorldMat3.setFromMatrix4(this.activeCamera.matrixWorld);
    (this.uniforms.get('uViewToWorldNormal')!.value as THREE.Matrix3).copy(this.viewToWorldMat3);
  }
}

interface AlpinePostProcessingProps {
  profile: AlpineGraphicsProfile;
  weather: EnvironmentWeather;
}

export function AlpinePostProcessing({ profile, weather }: AlpinePostProcessingProps) {
  const { camera } = useThree();
  const wetness = weather === 'rain' ? 1.0 : weather === 'overcast' ? 0.35 : 0.12;

  const ssrEffect = useMemo(
    () =>
      profile.ssrEnabled
        ? new AlpineSSREffectImpl(camera, 20, 4, 0.12)
        : null,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [profile.ssrEnabled]
  );

  useEffect(() => {
    const ssr = ssrEffect;
    if (ssr) {
      ssr.setParams(camera, profile.ssrSteps, profile.ssrBinarySteps, wetness);
    }
  }, [ssrEffect, camera, profile.ssrSteps, profile.ssrBinarySteps, wetness]);

  useEffect(() => {
    return () => {
      ssrEffect?.dispose();
    };
  }, [ssrEffect]);

  if (!profile.ssrEnabled && !profile.bloomEnabled) {
    return null;
  }

  return (
    <EffectComposer
      multisampling={0}
      frameBufferType={THREE.HalfFloatType}
      resolutionScale={profile.ssrEnabled ? profile.ssrResolutionScale : 1}
    >
      {ssrEffect ? <primitive object={ssrEffect} /> : <></>}
      {profile.bloomEnabled ? (
        <Bloom
          mipmapBlur
          luminanceThreshold={0.92}
          luminanceSmoothing={0.26}
          intensity={profile.bloomIntensity}
          radius={0.62}
        />
      ) : (
        <></>
      )}
      <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
    </EffectComposer>
  );
}
