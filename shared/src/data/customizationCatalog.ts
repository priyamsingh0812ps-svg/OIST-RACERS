import type {
  DecalStyle,
  ExhaustStyle,
  PaintFinish,
  PlateStyle,
  RimStyle,
  SpoilerStyle,
  UpgradePartKey,
} from '../types/vehicle.js';

export interface CosmeticCatalogItem<T extends string> {
  id: T;
  label: string;
  cost: number;
}

export const PAINT_FINISH_ITEMS: CosmeticCatalogItem<PaintFinish>[] = [
  { id: 'metallic', label: 'Metallic', cost: 0 },
  { id: 'satin', label: 'Satin', cost: 2200 },
  { id: 'matte', label: 'Matte', cost: 2800 },
  { id: 'chrome', label: 'Chrome', cost: 6500 },
];

export const RIM_STYLE_ITEMS: CosmeticCatalogItem<RimStyle>[] = [
  { id: 'turbine', label: 'Turbine', cost: 0 },
  { id: 'five-spoke', label: '5-Spoke', cost: 2500 },
  { id: 'mesh', label: 'Mesh Pro', cost: 4200 },
  { id: 'aero-disc', label: 'Aero Disc', cost: 5800 },
];

export const SPOILER_STYLE_ITEMS: CosmeticCatalogItem<SpoilerStyle>[] = [
  { id: 'none', label: 'Stock', cost: 0 },
  { id: 'lip', label: 'Carbon Lip', cost: 2400 },
  { id: 'gt-wing', label: 'GT Wing', cost: 4800 },
  { id: 'swan-neck', label: 'Swan Neck', cost: 7200 },
];

export const DECAL_STYLE_ITEMS: CosmeticCatalogItem<DecalStyle>[] = [
  { id: 'none', label: 'Clean Body', cost: 0 },
  { id: 'racing-stripes', label: 'Twin Stripes', cost: 2600 },
  { id: 'side-bolt', label: 'Neon Bolt', cost: 3800 },
  { id: 'apex-number', label: 'Apex GT #01', cost: 5200 },
];

export const EXHAUST_STYLE_ITEMS: CosmeticCatalogItem<ExhaustStyle>[] = [
  { id: 'dual-chrome', label: 'Dual Chrome', cost: 0 },
  { id: 'center-carbon', label: 'Center Carbon', cost: 3400 },
  { id: 'quad-titanium', label: 'Quad Titanium', cost: 5500 },
  { id: 'flame-burnt', label: 'Burnt Titanium', cost: 7500 },
];

export const PLATE_STYLE_ITEMS: CosmeticCatalogItem<PlateStyle>[] = [
  { id: 'dark-neon', label: 'OIST Neon', cost: 0 },
  { id: 'euro-white', label: 'Euro Spec', cost: 1800 },
  { id: 'gold-vip', label: 'Horizon VIP', cost: 4500 },
];

export const UNDERGLOW_UNLOCK_COST = 3500;

export const UPGRADE_PART_META: {
  key: UpgradePartKey;
  label: string;
  effectText: string;
}[] = [
  { key: 'engine', label: 'Engine', effectText: '+HP & Top Speed' },
  { key: 'turbo', label: 'Turbocharger', effectText: '+Boost & Torque' },
  { key: 'acceleration', label: 'Transmission / Accel', effectText: '+Launch & 0-100' },
  { key: 'handling', label: 'Aero & Steering', effectText: '+Corner Grip' },
  { key: 'suspension', label: 'Suspension', effectText: '+Stability & Dampers' },
  { key: 'braking', label: 'Carbon Brakes', effectText: '+Stopping Power' },
];

export const UPGRADE_TIER_COSTS: Record<number, number> = {
  1: 5000,
  2: 12000,
  3: 24000,
};
