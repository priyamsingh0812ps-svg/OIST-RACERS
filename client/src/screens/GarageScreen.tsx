import { useState } from 'react';
import {
  Camera,
  ChevronLeft,
  ChevronRight,
  Lock,
  Paintbrush,
  Play,
  RotateCcw,
  Sliders,
  Unlock,
  Wrench,
} from 'lucide-react';
import {
  computeEffectiveStats,
  DECAL_STYLE_ITEMS,
  EXHAUST_STYLE_ITEMS,
  PAINT_FINISH_ITEMS,
  PLATE_STYLE_ITEMS,
  RIM_STYLE_ITEMS,
  SPOILER_STYLE_ITEMS,
  UNDERGLOW_UNLOCK_COST,
  UPGRADE_PART_META,
  UPGRADE_TIER_COSTS,
  VEHICLE_CATALOG,
} from '@oist-racers/shared';
import { StatBar } from '../components/ui/StatBar';
import { audioEngine } from '../engine/audioEngine';
import { useGameStore, type CameraAnglePreset } from '../state/useGameStore';

const PAINT_SWATCHES = [
  '#00d8ff',
  '#ff2a6d',
  '#ff3b30',
  '#f59e0b',
  '#10b981',
  '#a855f7',
  '#f8fafc',
  '#111827',
];

const ACCENT_SWATCHES = ['#ff2a6d', '#00d8ff', '#facc15', '#34d399', '#c084fc', '#ffffff'];

const CAMERA_LABELS: { id: CameraAnglePreset; label: string }[] = [
  { id: 'hero', label: 'Hero 3/4' },
  { id: 'front', label: 'Front' },
  { id: 'side', label: 'Profile' },
  { id: 'rear', label: 'Rear' },
];

export function GarageScreen() {
  const [workshopTab, setWorkshopTab] = useState<'visual' | 'performance'>('visual');

  const selectedCarId = useGameStore((s) => s.selectedCarId);
  const unlockedCarIds = useGameStore((s) => s.unlockedCarIds);
  const customizationsByCar = useGameStore((s) => s.customizationsByCar);
  const unlockedItemsByCar = useGameStore((s) => s.unlockedItemsByCar);
  const purchasedUpgradesByCar = useGameStore((s) => s.purchasedUpgradesByCar);
  const credits = useGameStore((s) => s.credits);
  const garageCustomizeOpen = useGameStore((s) => s.garageCustomizeOpen);
  const cameraPreset = useGameStore((s) => s.cameraPreset);
  const autoRotateShowroom = useGameStore((s) => s.autoRotateShowroom);
  const settings = useGameStore((s) => s.settings);

  const selectCar = useGameStore((s) => s.selectCar);
  const cycleCar = useGameStore((s) => s.cycleCar);
  const unlockCar = useGameStore((s) => s.unlockCar);
  const updateCarCustomization = useGameStore((s) => s.updateCarCustomization);
  const purchaseOrEquipCosmetic = useGameStore((s) => s.purchaseOrEquipCosmetic);
  const purchaseOrSetUpgrade = useGameStore((s) => s.purchaseOrSetUpgrade);
  const resetCarCustomization = useGameStore((s) => s.resetCarCustomization);
  const setGarageCustomizeOpen = useGameStore((s) => s.setGarageCustomizeOpen);
  const setCameraPreset = useGameStore((s) => s.setCameraPreset);
  const toggleAutoRotate = useGameStore((s) => s.toggleAutoRotate);
  const launchModePreview = useGameStore((s) => s.launchModePreview);

  const spec = VEHICLE_CATALOG.find((c) => c.id === selectedCarId) ?? VEHICLE_CATALOG[0];
  const customization = customizationsByCar[spec.id] ?? spec.defaultCustomization;
  const ownedItems = unlockedItemsByCar[spec.id] ?? [];
  const purchasedUpgrades = purchasedUpgradesByCar[spec.id] ?? spec.defaultCustomization.upgrades;
  const isCarUnlocked = unlockedCarIds.includes(spec.id);
  const canAffordCar = credits >= spec.unlockCost;
  const effective = computeEffectiveStats(spec, customization.upgrades);

  const clickSfx = (pitch = 620) =>
    audioEngine.playUiClick(settings.masterVolume, settings.sfxVolume, pitch);

  const isOwned = (key: string, cost: number) => cost === 0 || ownedItems.includes(key);

  return (
    <div className="animate-screen-in relative z-[30] isolate flex h-[calc(100vh-80px)] flex-col justify-between px-4 pb-5 md:px-8 pointer-events-none">
      {/* Top Showroom Camera Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="pointer-events-auto flex flex-wrap items-center gap-1.5 glass-panel rounded-lg p-1.5">
          <span className="flex items-center gap-1.5 px-2 font-tech text-[11px] uppercase tracking-wider text-slate-400">
            <Camera className="h-3.5 w-3.5 text-cyan-400" />
            Angle
          </span>
          {CAMERA_LABELS.map((cam) => (
            <button
              key={cam.id}
              type="button"
              onClick={() => {
                clickSfx(600);
                setCameraPreset(cam.id);
              }}
              className={`rounded px-2.5 py-1 font-tech text-xs font-semibold uppercase tracking-wider transition ${
                cameraPreset === cam.id
                  ? 'bg-cyan-400 text-slate-950'
                  : 'text-slate-300 hover:bg-slate-800'
              }`}
            >
              {cam.label}
            </button>
          ))}
          <button
            type="button"
            onClick={() => {
              clickSfx(550);
              toggleAutoRotate();
            }}
            className={`rounded px-2.5 py-1 font-tech text-xs font-semibold uppercase tracking-wider transition ${
              autoRotateShowroom
                ? 'bg-fuchsia-500/25 text-fuchsia-200 border border-fuchsia-400/40'
                : 'text-slate-400 hover:bg-slate-800'
            }`}
          >
            {autoRotateShowroom ? 'Auto-Spin: On' : 'Auto-Spin: Off'}
          </button>
        </div>

        <div className="hidden md:block font-tech text-xs uppercase tracking-[0.2em] text-slate-400">
          Drag 3D Stage to Orbit • Scroll to Zoom
        </div>
      </div>

      {/* Center Stage Area + Side Panels */}
      <div className="relative my-auto flex flex-col items-stretch justify-between gap-4 lg:flex-row lg:items-center">
        {/* Left: Customization Workshop Drawer OR Previous Arrow */}
        <div className="flex items-center gap-3">
          <button
            type="button"
            aria-label="Previous car"
            onClick={() => {
              clickSfx(500);
              cycleCar(-1);
            }}
            className="pointer-events-auto glass-panel flex h-12 w-12 shrink-0 items-center justify-center rounded-full text-slate-100 transition hover:border-cyan-400 hover:text-cyan-300"
          >
            <ChevronLeft className="h-6 w-6" />
          </button>

          {garageCustomizeOpen && (
            <aside className="pointer-events-auto glass-panel-bright max-h-[62vh] w-full max-w-md overflow-y-auto rounded-xl p-4 space-y-4">
              {/* Header + Visual/Performance Tabs */}
              <div className="space-y-3 border-b border-slate-700/70 pb-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Paintbrush className="h-4 w-4 text-cyan-400" />
                    <h2 className="font-display text-sm font-bold uppercase tracking-wider text-white">
                      Custom Workshop
                    </h2>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      clickSfx(450);
                      resetCarCustomization(spec.id);
                    }}
                    className="flex items-center gap-1 rounded px-2 py-1 font-tech text-xs uppercase text-slate-300 hover:bg-slate-800 hover:text-white"
                  >
                    <RotateCcw className="h-3 w-3" />
                    Reset
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      clickSfx(620);
                      setWorkshopTab('visual');
                    }}
                    className={`flex items-center justify-center gap-1.5 rounded-lg py-2 font-tech text-xs font-bold uppercase tracking-wider transition ${
                      workshopTab === 'visual'
                        ? 'bg-cyan-400 text-slate-950'
                        : 'bg-slate-900/80 text-slate-300 hover:bg-slate-800'
                    }`}
                  >
                    <Paintbrush className="h-3.5 w-3.5" />
                    Visual Mods
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      clickSfx(640);
                      setWorkshopTab('performance');
                    }}
                    className={`flex items-center justify-center gap-1.5 rounded-lg py-2 font-tech text-xs font-bold uppercase tracking-wider transition ${
                      workshopTab === 'performance'
                        ? 'bg-amber-400 text-slate-950'
                        : 'bg-slate-900/80 text-slate-300 hover:bg-slate-800'
                    }`}
                  >
                    <Wrench className="h-3.5 w-3.5" />
                    Performance
                  </button>
                </div>
              </div>

              {workshopTab === 'visual' ? (
                <div className="space-y-4">
                  {/* Body Paint + Color Picker */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="font-tech text-xs uppercase tracking-wider text-slate-300">
                        Body Paint & Color Picker
                      </span>
                      <label className="flex cursor-pointer items-center gap-1.5 rounded border border-slate-600 bg-slate-900 px-2 py-0.5 text-[11px] font-tech uppercase text-cyan-300">
                        <span>Custom</span>
                        <input
                          type="color"
                          aria-label="Custom Paint Color Picker"
                          value={customization.paintColor}
                          onChange={(e) =>
                            updateCarCustomization(spec.id, { paintColor: e.target.value })
                          }
                          className="h-4 w-5 cursor-pointer border-0 bg-transparent p-0"
                        />
                      </label>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {PAINT_SWATCHES.map((hex) => (
                        <button
                          key={hex}
                          type="button"
                          aria-label={`Paint ${hex}`}
                          onClick={() => {
                            clickSfx(680);
                            updateCarCustomization(spec.id, { paintColor: hex });
                          }}
                          className={`h-7 w-7 rounded-full border-2 transition ${
                            customization.paintColor === hex
                              ? 'scale-110 border-white ring-2 ring-cyan-400'
                              : 'border-slate-600 hover:scale-105'
                          }`}
                          style={{ backgroundColor: hex }}
                        />
                      ))}
                    </div>
                  </div>

                  {/* Paint Finish */}
                  <div className="space-y-1.5">
                    <div className="font-tech text-xs uppercase tracking-wider text-slate-300">
                      Paint Finish
                    </div>
                    <div className="grid grid-cols-2 gap-1.5">
                      {PAINT_FINISH_ITEMS.map((item) => {
                        const key = `finish:${item.id}`;
                        const owned = isOwned(key, item.cost);
                        const active = customization.paintFinish === item.id;
                        const affordable = credits >= item.cost;
                        return (
                          <button
                            key={item.id}
                            type="button"
                            disabled={!owned && !affordable}
                            onClick={() => {
                              clickSfx(640);
                              purchaseOrEquipCosmetic(spec.id, key, item.cost, {
                                paintFinish: item.id,
                              });
                            }}
                            className={`flex items-center justify-between rounded px-2.5 py-1.5 font-tech text-xs font-semibold uppercase transition disabled:cursor-not-allowed disabled:opacity-45 ${
                              active
                                ? 'bg-cyan-400 text-slate-950'
                                : 'bg-slate-800/80 text-slate-200 hover:bg-slate-700'
                            }`}
                          >
                            <span>{item.label}</span>
                            {!owned && (
                              <span className="text-[10px] text-amber-300">
                                {item.cost.toLocaleString()} CR
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Wheel Rims & Rim Color */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span className="font-tech text-xs uppercase tracking-wider text-slate-300">
                        Wheels & Rims
                      </span>
                      <label className="flex cursor-pointer items-center gap-1.5 rounded border border-slate-600 bg-slate-900 px-2 py-0.5 text-[11px] font-tech uppercase text-cyan-300">
                        <span>Rim Color</span>
                        <input
                          type="color"
                          aria-label="Rim Color Picker"
                          value={customization.rimColor}
                          onChange={(e) =>
                            updateCarCustomization(spec.id, { rimColor: e.target.value })
                          }
                          className="h-4 w-5 cursor-pointer border-0 bg-transparent p-0"
                        />
                      </label>
                    </div>
                    <div className="grid grid-cols-2 gap-1.5">
                      {RIM_STYLE_ITEMS.map((item) => {
                        const key = `rim:${item.id}`;
                        const owned = isOwned(key, item.cost);
                        const active = customization.rimStyle === item.id;
                        const affordable = credits >= item.cost;
                        return (
                          <button
                            key={item.id}
                            type="button"
                            disabled={!owned && !affordable}
                            onClick={() => {
                              clickSfx(640);
                              purchaseOrEquipCosmetic(spec.id, key, item.cost, {
                                rimStyle: item.id,
                              });
                            }}
                            className={`flex items-center justify-between rounded px-2.5 py-1.5 font-tech text-xs font-semibold uppercase transition disabled:cursor-not-allowed disabled:opacity-45 ${
                              active
                                ? 'bg-cyan-400 text-slate-950'
                                : 'bg-slate-800/80 text-slate-200 hover:bg-slate-700'
                            }`}
                          >
                            <span>{item.label}</span>
                            {!owned && (
                              <span className="text-[10px] text-amber-300">
                                {item.cost.toLocaleString()} CR
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Spoiler Selection */}
                  <div className="space-y-1.5">
                    <div className="font-tech text-xs uppercase tracking-wider text-slate-300">
                      Rear Spoiler
                    </div>
                    <div className="grid grid-cols-2 gap-1.5">
                      {SPOILER_STYLE_ITEMS.map((item) => {
                        const key = `spoiler:${item.id}`;
                        const owned = isOwned(key, item.cost);
                        const active = customization.spoilerStyle === item.id;
                        const affordable = credits >= item.cost;
                        return (
                          <button
                            key={item.id}
                            type="button"
                            disabled={!owned && !affordable}
                            onClick={() => {
                              clickSfx(640);
                              purchaseOrEquipCosmetic(spec.id, key, item.cost, {
                                spoilerStyle: item.id,
                              });
                            }}
                            className={`flex items-center justify-between rounded px-2.5 py-1.5 font-tech text-xs font-semibold uppercase transition disabled:cursor-not-allowed disabled:opacity-45 ${
                              active
                                ? 'bg-cyan-400 text-slate-950'
                                : 'bg-slate-800/80 text-slate-200 hover:bg-slate-700'
                            }`}
                          >
                            <span>{item.label}</span>
                            {!owned && (
                              <span className="text-[10px] text-amber-300">
                                {item.cost.toLocaleString()} CR
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Stickers & Decals */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span className="font-tech text-xs uppercase tracking-wider text-slate-300">
                        Stickers & Decals
                      </span>
                      <div className="flex items-center gap-1">
                        {ACCENT_SWATCHES.slice(0, 4).map((hex) => (
                          <button
                            key={hex}
                            type="button"
                            aria-label={`Accent ${hex}`}
                            onClick={() => updateCarCustomization(spec.id, { accentColor: hex })}
                            className={`h-4 w-4 rounded-full border ${
                              customization.accentColor === hex
                                ? 'border-white ring-1 ring-cyan-400'
                                : 'border-slate-600'
                            }`}
                            style={{ backgroundColor: hex }}
                          />
                        ))}
                      </div>
                    </div>
                    <div className="grid grid-cols-2 gap-1.5">
                      {DECAL_STYLE_ITEMS.map((item) => {
                        const key = `decal:${item.id}`;
                        const owned = isOwned(key, item.cost);
                        const active = customization.decalStyle === item.id;
                        const affordable = credits >= item.cost;
                        return (
                          <button
                            key={item.id}
                            type="button"
                            disabled={!owned && !affordable}
                            onClick={() => {
                              clickSfx(650);
                              purchaseOrEquipCosmetic(spec.id, key, item.cost, {
                                decalStyle: item.id,
                              });
                            }}
                            className={`flex items-center justify-between rounded px-2.5 py-1.5 font-tech text-xs font-semibold uppercase transition disabled:cursor-not-allowed disabled:opacity-45 ${
                              active
                                ? 'bg-cyan-400 text-slate-950'
                                : 'bg-slate-800/80 text-slate-200 hover:bg-slate-700'
                            }`}
                          >
                            <span>{item.label}</span>
                            {!owned && (
                              <span className="text-[10px] text-amber-300">
                                {item.cost.toLocaleString()} CR
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Exhaust Appearance */}
                  <div className="space-y-1.5">
                    <div className="font-tech text-xs uppercase tracking-wider text-slate-300">
                      Exhaust Appearance
                    </div>
                    <div className="grid grid-cols-2 gap-1.5">
                      {EXHAUST_STYLE_ITEMS.map((item) => {
                        const key = `exhaust:${item.id}`;
                        const owned = isOwned(key, item.cost);
                        const active = customization.exhaustStyle === item.id;
                        const affordable = credits >= item.cost;
                        return (
                          <button
                            key={item.id}
                            type="button"
                            disabled={!owned && !affordable}
                            onClick={() => {
                              clickSfx(650);
                              purchaseOrEquipCosmetic(spec.id, key, item.cost, {
                                exhaustStyle: item.id,
                              });
                            }}
                            className={`flex items-center justify-between rounded px-2.5 py-1.5 font-tech text-xs font-semibold uppercase transition disabled:cursor-not-allowed disabled:opacity-45 ${
                              active
                                ? 'bg-cyan-400 text-slate-950'
                                : 'bg-slate-800/80 text-slate-200 hover:bg-slate-700'
                            }`}
                          >
                            <span>{item.label}</span>
                            {!owned && (
                              <span className="text-[10px] text-amber-300">
                                {item.cost.toLocaleString()} CR
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Custom Number Plate */}
                  <div className="space-y-2 rounded-lg bg-slate-900/75 p-2.5">
                    <div className="font-tech text-xs uppercase tracking-wider text-slate-300">
                      Custom Number Plate
                    </div>
                    <input
                      type="text"
                      aria-label="Custom Number Plate"
                      maxLength={8}
                      value={customization.plateText ?? 'OIST-01'}
                      onChange={(e) =>
                        updateCarCustomization(spec.id, {
                          plateText: e.target.value.toUpperCase(),
                        })
                      }
                      className="w-full rounded border border-slate-700 bg-slate-950 px-2.5 py-1.5 font-display text-xs font-bold uppercase tracking-[0.2em] text-cyan-300 outline-none focus:border-cyan-400"
                    />
                    <div className="grid grid-cols-3 gap-1.5">
                      {PLATE_STYLE_ITEMS.map((item) => {
                        const key = `plate:${item.id}`;
                        const owned = isOwned(key, item.cost);
                        const active = customization.plateStyle === item.id;
                        const affordable = credits >= item.cost;
                        return (
                          <button
                            key={item.id}
                            type="button"
                            disabled={!owned && !affordable}
                            onClick={() => {
                              clickSfx(620);
                              purchaseOrEquipCosmetic(spec.id, key, item.cost, {
                                plateStyle: item.id,
                              });
                            }}
                            className={`rounded px-1.5 py-1 font-tech text-[11px] font-semibold uppercase transition disabled:cursor-not-allowed disabled:opacity-45 ${
                              active
                                ? 'bg-cyan-400 text-slate-950'
                                : 'bg-slate-800 text-slate-200 hover:bg-slate-700'
                            }`}
                          >
                            {item.label}
                            {!owned ? ` (${item.cost})` : ''}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Neon Underglow */}
                  <div className="space-y-2 rounded-lg bg-slate-900/75 p-2.5">
                    <div className="flex items-center justify-between">
                      <span className="font-tech text-xs uppercase tracking-wider text-slate-300">
                        Neon Underglow
                      </span>
                      {ownedItems.includes('underglow') ? (
                        <button
                          type="button"
                          onClick={() => {
                            clickSfx(600);
                            updateCarCustomization(spec.id, {
                              underglowEnabled: !customization.underglowEnabled,
                            });
                          }}
                          className={`rounded px-2.5 py-0.5 font-tech text-[11px] font-bold uppercase ${
                            customization.underglowEnabled
                              ? 'bg-emerald-500/25 text-emerald-300'
                              : 'bg-slate-800 text-slate-400'
                          }`}
                        >
                          {customization.underglowEnabled ? 'On' : 'Off'}
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={credits < UNDERGLOW_UNLOCK_COST}
                          onClick={() => {
                            clickSfx(700);
                            purchaseOrEquipCosmetic(spec.id, 'underglow', UNDERGLOW_UNLOCK_COST, {
                              underglowEnabled: true,
                            });
                          }}
                          className="rounded bg-amber-400 px-2.5 py-0.5 font-tech text-[11px] font-bold uppercase text-slate-950 disabled:opacity-45"
                        >
                          Unlock {UNDERGLOW_UNLOCK_COST.toLocaleString()} CR
                        </button>
                      )}
                    </div>
                    {ownedItems.includes('underglow') && (
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex gap-1.5">
                          {ACCENT_SWATCHES.slice(0, 5).map((hex) => (
                            <button
                              key={hex}
                              type="button"
                              aria-label={`Underglow ${hex}`}
                              onClick={() =>
                                updateCarCustomization(spec.id, {
                                  underglowColor: hex,
                                  underglowEnabled: true,
                                })
                              }
                              className={`h-5 w-5 rounded-full border ${
                                customization.underglowColor === hex
                                  ? 'border-white ring-2 ring-cyan-400'
                                  : 'border-slate-600'
                              }`}
                              style={{ backgroundColor: hex }}
                            />
                          ))}
                        </div>
                        <input
                          type="color"
                          aria-label="Custom Underglow Color Picker"
                          value={customization.underglowColor}
                          onChange={(e) =>
                            updateCarCustomization(spec.id, {
                              underglowColor: e.target.value,
                              underglowEnabled: true,
                            })
                          }
                          className="h-5 w-6 cursor-pointer border-0 bg-transparent p-0"
                        />
                      </div>
                    )}
                  </div>
                </div>
              ) : (
                /* Performance Tab: 6 Upgrade Categories with Purchase Lock Checks */
                <div className="space-y-2.5">
                  <div className="font-tech text-xs uppercase tracking-wider text-amber-300">
                    6-Point Performance Tuning (Tier 0–3)
                  </div>
                  {UPGRADE_PART_META.map((part) => {
                    const activeTier = customization.upgrades[part.key] ?? 0;
                    const maxOwned = purchasedUpgrades[part.key] ?? 0;
                    const nextTier = Math.min(3, activeTier + 1);
                    const needsPurchase = nextTier > maxOwned;
                    const nextCost = needsPurchase ? (UPGRADE_TIER_COSTS[nextTier] ?? 0) : 0;
                    const canBuyNext = !needsPurchase || credits >= nextCost;

                    return (
                      <div
                        key={part.key}
                        className="rounded-lg border border-slate-800 bg-slate-900/80 p-2.5 space-y-1.5"
                      >
                        <div className="flex items-center justify-between">
                          <div>
                            <div className="font-tech text-xs font-bold uppercase tracking-wider text-white">
                              {part.label}
                            </div>
                            <div className="font-tech text-[11px] text-cyan-300/80">
                              {part.effectText}
                            </div>
                          </div>
                          <span className="font-display text-xs font-black text-amber-300">
                            Lv.{activeTier} / 3
                          </span>
                        </div>

                        <div className="flex items-center justify-between gap-2">
                          <div className="flex gap-1">
                            {[0, 1, 2, 3].map((tier) => {
                              const owned = tier <= maxOwned;
                              const selected = activeTier === tier;
                              return (
                                <button
                                  key={tier}
                                  type="button"
                                  disabled={!owned && credits < (UPGRADE_TIER_COSTS[tier] ?? 999999)}
                                  onClick={() => {
                                    clickSfx(owned ? 600 : 740);
                                    purchaseOrSetUpgrade(spec.id, part.key, tier);
                                  }}
                                  className={`rounded px-2 py-1 font-tech text-[11px] font-bold uppercase transition disabled:cursor-not-allowed disabled:opacity-40 ${
                                    selected
                                      ? 'bg-cyan-400 text-slate-950'
                                      : owned
                                        ? 'bg-slate-800 text-slate-200 hover:bg-slate-700'
                                        : 'border border-amber-400/40 bg-amber-500/10 text-amber-200 hover:bg-amber-500/20'
                                  }`}
                                >
                                  {tier === 0 ? 'Stk' : `L${tier}`}
                                </button>
                              );
                            })}
                          </div>

                          {activeTier < 3 ? (
                            <button
                              type="button"
                              disabled={!canBuyNext}
                              onClick={() => {
                                clickSfx(740);
                                purchaseOrSetUpgrade(spec.id, part.key, nextTier);
                              }}
                              className="rounded bg-gradient-to-r from-amber-400 to-orange-500 px-2.5 py-1 font-tech text-[11px] font-black uppercase text-slate-950 disabled:cursor-not-allowed disabled:opacity-40"
                            >
                              {needsPurchase
                                ? `Buy L${nextTier}: ${nextCost.toLocaleString()} CR`
                                : `Equip L${nextTier}`}
                            </button>
                          ) : (
                            <span className="font-tech text-[11px] font-bold uppercase text-emerald-400">
                              Maxed
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </aside>
          )}
        </div>

        {/* Right: Vehicle Specifications & Action Buttons + Next Arrow */}
        <div className="flex items-center gap-3 self-end lg:self-center">
          <section className="pointer-events-auto glass-panel w-full max-w-md rounded-2xl p-5 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <span className="rounded bg-cyan-500/20 px-2 py-0.5 font-display text-xs font-black text-cyan-300">
                    {spec.vehicleClass}
                  </span>
                  <span className="font-tech text-xs uppercase tracking-[0.2em] text-slate-400">
                    {spec.manufacturer}
                  </span>
                </div>
                <h2 className="mt-1 font-display text-xl font-black uppercase tracking-wide text-white">
                  {spec.name}
                </h2>
                <p className="mt-1 text-xs leading-relaxed text-slate-300">{spec.tagline}</p>
              </div>

              <div className="shrink-0 rounded-xl border border-cyan-400/40 bg-cyan-500/10 px-3 py-2 text-center">
                <div className="font-tech text-[10px] uppercase tracking-widest text-cyan-300">
                  PI Rating
                </div>
                <div className="font-display text-xl font-black text-white">
                  {effective.rating}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-4 gap-2 rounded-xl bg-slate-900/75 p-2.5 text-center">
              <div>
                <div className="font-tech text-[10px] uppercase tracking-wider text-slate-400">
                  Power
                </div>
                <div className="font-display text-xs font-bold text-white">
                  {effective.horsepower} HP
                </div>
              </div>
              <div>
                <div className="font-tech text-[10px] uppercase tracking-wider text-slate-400">
                  Top Speed
                </div>
                <div className="font-display text-xs font-bold text-cyan-300">
                  {effective.topSpeedKmh} km/h
                </div>
              </div>
              <div>
                <div className="font-tech text-[10px] uppercase tracking-wider text-slate-400">
                  0-100 km/h
                </div>
                <div className="font-display text-xs font-bold text-white">
                  {effective.zeroToHundredSec}s
                </div>
              </div>
              <div>
                <div className="font-tech text-[10px] uppercase tracking-wider text-slate-400">
                  Drive
                </div>
                <div className="font-display text-xs font-bold text-fuchsia-300">
                  {spec.drivetrain}
                </div>
              </div>
            </div>

            <div className="space-y-2.5">
              <StatBar
                label="Top Speed"
                value={effective.stats.topSpeed}
                baseValue={spec.baseStats.topSpeed}
              />
              <StatBar
                label="Acceleration"
                value={effective.stats.acceleration}
                baseValue={spec.baseStats.acceleration}
                accentClass="from-emerald-400 to-cyan-500"
              />
              <StatBar
                label="Handling"
                value={effective.stats.handling}
                baseValue={spec.baseStats.handling}
                accentClass="from-violet-400 to-fuchsia-500"
              />
              <StatBar
                label="Braking"
                value={effective.stats.braking}
                baseValue={spec.baseStats.braking}
                accentClass="from-amber-400 to-orange-500"
              />
              <StatBar
                label="Turbo / Nitro"
                value={effective.stats.nitro}
                baseValue={spec.baseStats.nitro}
                accentClass="from-pink-500 to-rose-500"
              />
              <StatBar
                label="Drift Control"
                value={effective.stats.drift}
                baseValue={spec.baseStats.drift}
                accentClass="from-rose-500 to-red-500"
              />
            </div>

            <div className="flex flex-wrap gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => {
                  clickSfx(620);
                  setGarageCustomizeOpen(!garageCustomizeOpen);
                }}
                className={`flex flex-1 items-center justify-center gap-2 rounded-lg border px-4 py-2.5 font-display text-xs font-bold uppercase tracking-wider transition ${
                  garageCustomizeOpen
                    ? 'border-cyan-400 bg-cyan-400/20 text-cyan-200'
                    : 'border-slate-600 bg-slate-800/80 text-white hover:border-cyan-400/60'
                }`}
              >
                <Sliders className="h-4 w-4 text-cyan-400" />
                {garageCustomizeOpen ? 'Hide Customize' : 'Customize'}
              </button>

              {isCarUnlocked ? (
                <button
                  type="button"
                  onClick={() => {
                    clickSfx(760);
                    launchModePreview({ carId: spec.id });
                  }}
                  className="flex flex-1 items-center justify-center gap-2 rounded-lg bg-gradient-to-r from-cyan-400 to-blue-500 px-4 py-2.5 font-display text-xs font-black uppercase tracking-wider text-slate-950 shadow-[0_0_24px_rgba(0,216,255,0.4)] transition hover:brightness-110"
                >
                  <Play className="h-4 w-4 fill-slate-950" />
                  Start Racing
                </button>
              ) : (
                <button
                  type="button"
                  disabled={!canAffordCar}
                  onClick={() => {
                    clickSfx(700);
                    unlockCar(spec.id, spec.unlockCost);
                  }}
                  className="flex flex-1 items-center justify-center gap-2 rounded-lg bg-gradient-to-r from-amber-400 to-orange-500 px-4 py-2.5 font-display text-xs font-black uppercase tracking-wider text-slate-950 shadow-[0_0_20px_rgba(245,158,11,0.35)] transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-45"
                >
                  <Unlock className="h-4 w-4" />
                  {canAffordCar
                    ? `Buy ${spec.unlockCost.toLocaleString()} CR`
                    : `Need ${spec.unlockCost.toLocaleString()} CR`}
                </button>
              )}
            </div>
          </section>

          <button
            type="button"
            aria-label="Next car"
            onClick={() => {
              clickSfx(520);
              cycleCar(1);
            }}
            className="pointer-events-auto glass-panel flex h-12 w-12 shrink-0 items-center justify-center rounded-full text-slate-100 transition hover:border-cyan-400 hover:text-cyan-300"
          >
            <ChevronRight className="h-6 w-6" />
          </button>
        </div>
      </div>

      {/* Bottom Fleet Strip */}
      <div className="pointer-events-auto mx-auto flex w-full max-w-4xl items-center gap-2.5 overflow-x-auto pb-1">
        {VEHICLE_CATALOG.map((car) => {
          const active = car.id === spec.id;
          const owned = unlockedCarIds.includes(car.id);
          return (
            <button
              key={car.id}
              type="button"
              onClick={() => {
                clickSfx(620);
                selectCar(car.id);
              }}
              className={`glass-panel flex min-w-[190px] flex-1 items-center justify-between rounded-xl px-3.5 py-2.5 text-left transition ${
                active
                  ? 'border-cyan-400 bg-cyan-500/15 shadow-[0_0_20px_rgba(0,216,255,0.2)]'
                  : 'opacity-80 hover:opacity-100 hover:border-slate-500'
              }`}
            >
              <div>
                <div className="flex items-center gap-1.5">
                  <span className="rounded bg-slate-800 px-1.5 py-0.5 font-display text-[10px] font-bold text-cyan-300">
                    {car.vehicleClass}
                  </span>
                  <span className="font-tech text-[11px] uppercase text-slate-400">
                    {car.drivetrain}
                  </span>
                </div>
                <div className="mt-0.5 font-display text-xs font-bold text-white">{car.name}</div>
              </div>
              {owned ? (
                <span className={`font-tech text-[10px] font-bold uppercase tracking-wide ${active ? 'text-cyan-300' : 'text-slate-400'}`}>
                  {active ? 'Selected' : 'Owned · Select'}
                </span>
              ) : (
                <span className="flex items-center gap-1 font-tech text-[10px] font-bold uppercase tracking-wide text-amber-300">
                  <Lock className="h-3.5 w-3.5" /> Buy {car.unlockCost.toLocaleString()} CR
                </span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}
