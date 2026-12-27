export type VehicleClass = 'D' | 'C' | 'B' | 'A' | 'S' | 'S+';
export type DrivetrainType = 'RWD' | 'AWD' | 'FWD';
export type PaintFinish = 'metallic' | 'matte' | 'satin' | 'chrome';
export type RimStyle = 'turbine' | 'five-spoke' | 'mesh' | 'aero-disc';
export type SpoilerStyle = 'none' | 'lip' | 'gt-wing' | 'swan-neck';
export type DecalStyle = 'none' | 'racing-stripes' | 'side-bolt' | 'apex-number';
export type ExhaustStyle = 'dual-chrome' | 'quad-titanium' | 'center-carbon' | 'flame-burnt';
export type PlateStyle = 'dark-neon' | 'euro-white' | 'gold-vip';
export type BodySilhouette =
  | 'supercar'
  | 'tuner'
  | 'muscle'
  | 'hyper-ev'
  | 'awd-coupe'
  | 'mid-engine-v10'
  | 'track-coupe'
  | 'sport-sedan'
  | 'aero-hypercar';
export type VehicleEngineProfile = 'v6-turbo' | 'v8' | 'inline-6' | 'electric' | 'v6-boost' | 'v10' | 'flat-6' | 'inline-6-race' | 'v8-twin-turbo';

export interface VehicleStats {
  topSpeed: number; // 0 - 100
  acceleration: number; // 0 - 100
  handling: number; // 0 - 100
  braking: number; // 0 - 100
  nitro: number; // 0 - 100
  drift: number; // 0 - 100
}

export interface UpgradeTiers {
  engine: number; // 0 - 3
  turbo: number; // 0 - 3
  acceleration: number; // 0 - 3
  handling: number; // 0 - 3
  suspension: number; // 0 - 3
  braking: number; // 0 - 3
}

export type UpgradePartKey = keyof UpgradeTiers;

export interface VehicleCustomization {
  paintColor: string;
  accentColor: string;
  paintFinish: PaintFinish;
  rimStyle: RimStyle;
  rimColor: string;
  spoilerStyle: SpoilerStyle;
  decalStyle: DecalStyle;
  exhaustStyle: ExhaustStyle;
  plateText: string;
  plateStyle: PlateStyle;
  underglowColor: string;
  underglowEnabled: boolean;
  upgrades: UpgradeTiers;
}

export interface VehicleSpec {
  id: string;
  name: string;
  manufacturer: string;
  tagline: string;
  vehicleClass: VehicleClass;
  silhouette: BodySilhouette;
  engineAudioProfile: VehicleEngineProfile;
  drivetrain: DrivetrainType;
  horsepower: number;
  weightKg: number;
  topSpeedKmh: number;
  zeroToHundredSec: number;
  /** Optional authored 3D model rendered by the shared showroom and race preview. */
  modelAsset?: {
    url: string;
    scale: number;
    rotationY?: number;
    /** Translation in the authored GLB coordinate space, applied before scale. */
    offset?: [number, number, number];
    /** Optional names of authored wheel nodes to animate in showroom and races. */
    wheelNodePattern?: string;
    /** Material names for wheel geometry merged into one GLB mesh; split into four axle-local rigs at load time. */
    wheelMeshMaterialPattern?: string;
    /** Suspension hardpoints in FL, FR, RL, RR order, in model-sized game metres. */
    wheelHardpoints?: [[number, number, number], [number, number, number], [number, number, number], [number, number, number]];
    /** Visual tire rolling radii in metres, also FL, FR, RL, RR. */
    wheelRadii?: [number, number, number, number];
  };
  baseStats: VehicleStats;
  defaultCustomization: VehicleCustomization;
  unlockCost: number;
}

/**
 * Pure helper shared across UI, Garage, Rapier physics, and server validation
 * to compute effective stats after applying all 6 performance upgrade categories.
 */
export function computeEffectiveStats(
  spec: VehicleSpec,
  upgrades: UpgradeTiers
): {
  stats: VehicleStats;
  rating: number;
  horsepower: number;
  topSpeedKmh: number;
  zeroToHundredSec: number;
  suspensionStiffnessScale: number;
  brakePowerScale: number;
  turboBoostScale: number;
} {
  const clamp = (v: number) => Math.max(10, Math.min(100, Math.round(v)));
  const stats: VehicleStats = {
    topSpeed: clamp(spec.baseStats.topSpeed + upgrades.engine * 4.2 + upgrades.turbo * 3.1),
    acceleration: clamp(
      spec.baseStats.acceleration +
        upgrades.acceleration * 4.5 +
        upgrades.turbo * 2.8 +
        upgrades.engine * 1.6
    ),
    handling: clamp(
      spec.baseStats.handling + upgrades.handling * 4.4 + upgrades.suspension * 3.6
    ),
    braking: clamp(
      spec.baseStats.braking + upgrades.braking * 5.2 + upgrades.suspension * 2.2
    ),
    nitro: clamp(spec.baseStats.nitro + upgrades.turbo * 4.5),
    drift: clamp(spec.baseStats.drift + upgrades.handling * 1.6),
  };

  const rating = Math.round(
    (stats.topSpeed * 1.15 +
      stats.acceleration * 1.15 +
      stats.handling +
      stats.braking * 0.9 +
      stats.nitro * 0.8) /
      5
  );

  const horsepower = Math.round(
    spec.horsepower * (1 + upgrades.engine * 0.085 + upgrades.turbo * 0.065)
  );
  const topSpeedKmh = Math.round(
    spec.topSpeedKmh + upgrades.engine * 12 + upgrades.turbo * 9
  );
  const zeroToHundredSec = Number(
    Math.max(
      1.6,
      spec.zeroToHundredSec -
        upgrades.acceleration * 0.16 -
        upgrades.turbo * 0.1 -
        upgrades.engine * 0.06
    ).toFixed(2)
  );

  return {
    stats,
    rating,
    horsepower,
    topSpeedKmh,
    zeroToHundredSec,
    suspensionStiffnessScale: 1 + upgrades.suspension * 0.12,
    brakePowerScale: 1 + upgrades.braking * 0.18,
    turboBoostScale: 1 + upgrades.turbo * 0.12,
  };
}
