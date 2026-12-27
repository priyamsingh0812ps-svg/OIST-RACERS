import type { GraphicsQuality } from '../../../../state/useGameStore';

export type AlpineProfileTier = 'high' | 'android-performance';

export interface AlpineGraphicsProfile {
  tier: AlpineProfileTier;
  isAndroid: boolean;
  textureAnisotropy: number;
  textureSize: number;
  shadowsEnabled: boolean;
  shadowMapSize: number;
  shadowBounds: number;
  reflectionsEnabled: boolean;
  ssrEnabled: boolean;
  ssrResolutionScale: number;
  ssrSteps: number;
  ssrBinarySteps: number;
  bloomEnabled: boolean;
  bloomIntensity: number;
  volumetricCloudsMode: 'raymarched' | 'simplified';
  cloudSliceCount: number;
  cloudInstanceStride: number;
  lodNearDist: number;
  lodMidDist: number;
  lodFarDist: number;
  grassMaxDist: number;
  grassDensityScale: number;
  treeDensityScale: number;
  particleCounts: {
    tireSmoke: number;
    roadDust: number;
    boostExhaust: number;
    envDust: number;
    fallingLeaves: number;
  };
}

export function detectAndroidHardware(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /Android/i.test(navigator.userAgent);
}

/**
 * Resolves the rendering profile for Priyam Grand Tour, distinguishing
 * desktop High/Ultra quality from Android Performance & low-end presets
 * while honoring explicit user toggles for shadows, reflections & particles.
 */
export function resolveAlpineGraphicsProfile(
  graphicsQuality: GraphicsQuality,
  shadowsEnabled: boolean,
  reflectionsEnabled: boolean,
  particlesEnabled: boolean,
  isAndroid = detectAndroidHardware()
): AlpineGraphicsProfile {
  const androidPerf = isAndroid || graphicsQuality === 'low' || graphicsQuality === 'medium';

  if (!androidPerf) {
    const isUltra = graphicsQuality === 'ultra';
    return {
      tier: 'high',
      isAndroid: false,
      textureAnisotropy: isUltra ? 8 : 4,
      textureSize: 512,
      shadowsEnabled,
      shadowMapSize: isUltra ? 2048 : 1024,
      shadowBounds: 108,
      reflectionsEnabled,
      ssrEnabled: reflectionsEnabled,
      ssrResolutionScale: isUltra ? 1.0 : 0.75,
      ssrSteps: isUltra ? 28 : 20,
      ssrBinarySteps: isUltra ? 5 : 4,
      bloomEnabled: true,
      bloomIntensity: isUltra ? 0.48 : 0.42,
      volumetricCloudsMode: 'raymarched',
      cloudSliceCount: isUltra ? 16 : 12,
      cloudInstanceStride: isUltra ? 26 : 34,
      lodNearDist: 105,
      lodMidDist: 260,
      lodFarDist: 560,
      grassMaxDist: isUltra ? 115 : 90,
      grassDensityScale: 1.0,
      treeDensityScale: 1.0,
      particleCounts: particlesEnabled
        ? {
            tireSmoke: isUltra ? 180 : 140,
            roadDust: isUltra ? 160 : 120,
            boostExhaust: isUltra ? 110 : 84,
            envDust: isUltra ? 140 : 100,
            fallingLeaves: isUltra ? 120 : 88,
          }
        : { tireSmoke: 0, roadDust: 0, boostExhaust: 0, envDust: 0, fallingLeaves: 0 },
    };
  }

  // Android Performance / Low-Medium Profile
  const isLow = graphicsQuality === 'low';
  const allowParticles = particlesEnabled && !isLow;
  return {
    tier: 'android-performance',
    isAndroid,
    textureAnisotropy: isLow ? 1 : 2,
    textureSize: 256,
    shadowsEnabled: shadowsEnabled && !isLow,
    shadowMapSize: 512,
    shadowBounds: 64,
    reflectionsEnabled,
    // Android uses lightweight Fresnel + Environment IBL rather than full-screen SSR raymarching
    ssrEnabled: false,
    ssrResolutionScale: 0.5,
    ssrSteps: 0,
    ssrBinarySteps: 0,
    bloomEnabled: false,
    bloomIntensity: 0,
    volumetricCloudsMode: 'simplified',
    cloudSliceCount: 4,
    cloudInstanceStride: isLow ? 64 : 46,
    lodNearDist: isLow ? 42 : 58,
    lodMidDist: isLow ? 115 : 150,
    lodFarDist: isLow ? 260 : 340,
    grassMaxDist: isLow ? 0 : 48,
    grassDensityScale: isLow ? 0 : 0.45,
    treeDensityScale: isLow ? 0.55 : 0.78,
    particleCounts: allowParticles
      ? {
          tireSmoke: 48,
          roadDust: 40,
          boostExhaust: 36,
          envDust: 32,
          fallingLeaves: 28,
        }
      : { tireSmoke: 0, roadDust: 0, boostExhaust: 0, envDust: 0, fallingLeaves: 0 },
  };
}
