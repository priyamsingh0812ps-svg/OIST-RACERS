import { create } from 'zustand';
import {
  GAME_MODES,
  TRACK_CATALOG,
  UPGRADE_TIER_COSTS,
  SUPER_CAR_ID,
  VEHICLE_CATALOG,
  type GameModeId,
  type RoomPublicState,
  type UpgradePartKey,
  type UpgradeTiers,
  type VehicleCustomization,
} from '@oist-racers/shared';
import {
  addFriendByUsername,
  claimDailyRewardCloud,
  fetchFullAccountBundle,
  purchaseCarCloud,
  purchaseCosmeticCloud,
  purchaseUpgradeCloud,
  removeFriendCloud,
  respondFriendRequestCloud,
  saveCarCustomizationCloud,
  signOutAccount,
  updateProfileCloud,
  type CloudAchievement,
  type CloudDailyReward,
  type CloudFriendEntry,
  type CloudFriendRequest,
  type CloudRaceHistoryItem,
} from '../network/accountService';

export type ScreenId =
  | 'menu'
  | 'garage'
  | 'modes'
  | 'multiplayer'
  | 'account'
  | 'events'
  | 'leaderboards'
  | 'settings'
  | 'race-preview';

export type GraphicsQuality = 'low' | 'medium' | 'high' | 'ultra';
export type EnvironmentWeather = 'clear' | 'overcast' | 'rain';
export type EnvironmentTime = 'day' | 'dawn' | 'sunset' | 'night';
export type CameraAnglePreset = 'hero' | 'front' | 'side' | 'rear';

export interface ControlBindings {
  accelerate: string;
  brake: string;
  steerLeft: string;
  steerRight: string;
  handbrake: string;
  nitro: string;
  camera: string;
  horn: string;
}

export interface GameSettings {
  graphicsQuality: GraphicsQuality;
  environmentWeather: EnvironmentWeather;
  environmentTime: EnvironmentTime;
  shadowsEnabled: boolean;
  reflectionsEnabled: boolean;
  particlesEnabled: boolean;
  masterVolume: number; // 0 - 100
  sfxVolume: number; // 0 - 100
  musicVolume: number; // 0 - 100
  musicEnabled: boolean;
  inputDevice: 'keyboard' | 'gamepad';
  steeringSensitivity: number; // 20 - 100
  steeringResponse: number; // 20 - 100
  steeringAssist: number; // 0 - 100
  cameraSensitivity: number; // 20 - 100
  accelerationSensitivity: number; // 20 - 100
  brakeSensitivity: number; // 20 - 100
  driftAssistance: number; // 0 - 100
  driftAssist: boolean;
  invertCameraY: boolean;
  bindings: ControlBindings;
}

export interface MultiplayerLobbyDraft {
  roomName: string;
  maxPlayers: number;
  classCap: 'Open' | 'A' | 'S' | 'S+';
  collisions: boolean;
  inviteCode: string;
}

export interface GameStoreState {
  currentScreen: ScreenId;
  previousScreen: ScreenId;
  selectedCarId: string;
  unlockedCarIds: string[];
  customizationsByCar: Record<string, VehicleCustomization>;
  unlockedItemsByCar: Record<string, string[]>;
  purchasedUpgradesByCar: Record<string, UpgradeTiers>;
  selectedModeId: GameModeId;
  selectedTrackId: string;
  selectedLaps: number;
  aiDifficulty: 'Casual' | 'Pro' | 'Legend';
  cameraPreset: CameraAnglePreset;
  autoRotateShowroom: boolean;
  garageCustomizeOpen: boolean;
  credits: number;
  driverLevel: number;
  driverXp: number;
  driverName: string;
  clubTag: string;
  bio: string;
  avatarColor: string;
  totalRaces: number;
  wins: number;
  losses: number;
  authUserId: string | null;
  authEmail: string | null;
  cloudSyncing: boolean;
  cloudError: string | null;
  dailyReward: CloudDailyReward;
  achievements: CloudAchievement[];
  raceHistory: CloudRaceHistoryItem[];
  friends: CloudFriendEntry[];
  friendRequests: CloudFriendRequest[];
  bestLapsByKey: Record<string, number>;
  activeMultiplayerRoom: RoomPublicState | null;
  settings: GameSettings;
  multiplayerDraft: MultiplayerLobbyDraft;
  activeEventTitle: string | null;
  toastMessage: string | null;

  navigate: (screen: ScreenId) => void;
  goBack: () => void;
  selectCar: (carId: string) => void;
  cycleCar: (direction: 1 | -1) => void;
  unlockCar: (carId: string, cost: number) => boolean;
  updateCarCustomization: (
    carId: string,
    patch: Partial<VehicleCustomization>
  ) => void;
  purchaseOrEquipCosmetic: (
    carId: string,
    itemKey: string,
    cost: number,
    patch: Partial<VehicleCustomization>
  ) => boolean;
  purchaseOrSetUpgrade: (
    carId: string,
    part: UpgradePartKey,
    targetTier: number
  ) => boolean;
  upgradeCarPart: (
    carId: string,
    part: UpgradePartKey,
    delta: 1 | -1
  ) => void;
  resetCarCustomization: (carId: string) => void;
  setGarageCustomizeOpen: (open: boolean) => void;
  setCameraPreset: (preset: CameraAnglePreset) => void;
  toggleAutoRotate: () => void;
  selectMode: (modeId: GameModeId) => void;
  selectTrack: (trackId: string) => void;
  setSelectedLaps: (laps: number) => void;
  setAiDifficulty: (diff: 'Casual' | 'Pro' | 'Legend') => void;
  launchModePreview: (opts?: {
    modeId?: GameModeId;
    trackId?: string;
    carId?: string;
    eventTitle?: string | null;
  }) => void;
  updateSettings: (patch: Partial<GameSettings>) => void;
  setGraphicsPreset: (quality: GraphicsQuality) => void;
  updateBinding: (action: keyof ControlBindings, keyLabel: string) => void;
  resetBindings: () => void;
  updateMultiplayerDraft: (patch: Partial<MultiplayerLobbyDraft>) => void;
  setDriverName: (name: string) => void;
  startMultiplayerSession: (room: RoomPublicState) => void;
  setActiveMultiplayerRoom: (room: RoomPublicState | null) => void;
  recordBestLap: (modeId: GameModeId, trackId: string, lapMs: number) => boolean;
  awardRaceRewards: (creditsEarned: number, xpEarned: number) => void;
  hydrateFromCloud: (userId: string, email?: string | null) => Promise<void>;
  logoutAccount: () => Promise<void>;
  claimDailyReward: () => Promise<{ ok: boolean; error?: string }>;
  saveProfileDetails: (patch: {
    clubTag?: string;
    bio?: string;
    avatarColor?: string;
  }) => Promise<boolean>;
  addFriend: (username: string) => Promise<{ ok: boolean; error?: string }>;
  respondFriendRequest: (requestId: string, action: 'accept' | 'reject' | 'cancel') => Promise<{ ok: boolean; error?: string }>;
  removeFriend: (friendId: string) => Promise<void>;
  showToast: (message: string) => void;
  clearToast: () => void;
}

const STORAGE_KEY = 'oist_racers_state_v1';

export const DEFAULT_BINDINGS: ControlBindings = {
  accelerate: 'W / ArrowUp',
  brake: 'S / ArrowDown',
  steerLeft: 'A / ArrowLeft',
  steerRight: 'D / ArrowRight',
  handbrake: 'Space',
  nitro: 'ShiftLeft',
  camera: 'C',
  horn: 'H',
};

const DEFAULT_SETTINGS: GameSettings = {
  graphicsQuality: 'high',
  environmentWeather: 'clear',
  environmentTime: 'day',
  shadowsEnabled: true,
  reflectionsEnabled: true,
  particlesEnabled: true,
  masterVolume: 80,
  sfxVolume: 85,
  musicVolume: 60,
  musicEnabled: false,
  inputDevice: 'keyboard',
  steeringSensitivity: 72,
  steeringResponse: 65,
  steeringAssist: 45,
  cameraSensitivity: 60,
  accelerationSensitivity: 60,
  brakeSensitivity: 65,
  driftAssistance: 65,
  driftAssist: true,
  invertCameraY: false,
  bindings: DEFAULT_BINDINGS,
};

function buildDefaultCustomizations(): Record<string, VehicleCustomization> {
  const map: Record<string, VehicleCustomization> = {};
  for (const car of VEHICLE_CATALOG) {
    map[car.id] = structuredClone(car.defaultCustomization);
  }
  return map;
}

function buildDefaultUnlockedItems(): Record<string, string[]> {
  const map: Record<string, string[]> = {};
  for (const car of VEHICLE_CATALOG) {
    const def = car.defaultCustomization;
    map[car.id] = [
      'finish:metallic',
      `finish:${def.paintFinish}`,
      'rim:turbine',
      `rim:${def.rimStyle}`,
      'spoiler:none',
      `spoiler:${def.spoilerStyle}`,
      'decal:none',
      `decal:${def.decalStyle}`,
      'exhaust:dual-chrome',
      `exhaust:${def.exhaustStyle}`,
      'plate:dark-neon',
      `plate:${def.plateStyle}`,
      ...(def.underglowEnabled ? ['underglow'] : []),
    ];
  }
  return map;
}

function buildDefaultPurchasedUpgrades(): Record<string, UpgradeTiers> {
  const map: Record<string, UpgradeTiers> = {};
  for (const car of VEHICLE_CATALOG) {
    map[car.id] = { ...car.defaultCustomization.upgrades };
  }
  return map;
}

function mergeCustomizations(
  saved?: Record<string, Partial<VehicleCustomization>>
): Record<string, VehicleCustomization> {
  const base = buildDefaultCustomizations();
  if (!saved) return base;
  for (const car of VEHICLE_CATALOG) {
    const s = saved[car.id];
    if (s) {
      base[car.id] = {
        ...base[car.id],
        ...s,
        upgrades: {
          ...base[car.id].upgrades,
          ...(s.upgrades ?? {}),
        },
      };
    }
  }
  return base;
}

interface PersistedSlice {
  selectedCarId?: string;
  unlockedCarIds?: string[];
  customizationsByCar?: Record<string, Partial<VehicleCustomization>>;
  unlockedItemsByCar?: Record<string, string[]>;
  purchasedUpgradesByCar?: Record<string, UpgradeTiers>;
  credits?: number;
  driverXp?: number;
  driverLevel?: number;
  bestLapsByKey?: Record<string, number>;
  settings?: Partial<GameSettings>;
}

function loadPersisted(): PersistedSlice {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    return JSON.parse(raw) as PersistedSlice;
  } catch {
    return {};
  }
}

function savePersisted(state: GameStoreState): void {
  try {
    const payload: PersistedSlice = {
      selectedCarId: state.selectedCarId,
      unlockedCarIds: state.unlockedCarIds,
      customizationsByCar: state.customizationsByCar,
      unlockedItemsByCar: state.unlockedItemsByCar,
      purchasedUpgradesByCar: state.purchasedUpgradesByCar,
      credits: state.credits,
      driverXp: state.driverXp,
      driverLevel: state.driverLevel,
      bestLapsByKey: state.bestLapsByKey,
      settings: state.settings,
    };
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // Ignore storage quota errors in private browsing
  }
}

const persisted = typeof window !== 'undefined' ? loadPersisted() : {};
const initialCustomizations = mergeCustomizations(persisted.customizationsByCar);
const initialUnlockedItems = {
  ...buildDefaultUnlockedItems(),
  ...(persisted.unlockedItemsByCar ?? {}),
};
const initialPurchasedUpgrades = {
  ...buildDefaultPurchasedUpgrades(),
  ...(persisted.purchasedUpgradesByCar ?? {}),
};

let toastTimer: number | undefined;

export const useGameStore = create<GameStoreState>((set, get) => ({
  currentScreen: 'menu',
  previousScreen: 'menu',
  selectedCarId:
    persisted.selectedCarId && VEHICLE_CATALOG.some((c) => c.id === persisted.selectedCarId)
      ? persisted.selectedCarId
      : SUPER_CAR_ID,
  unlockedCarIds: [...new Set([SUPER_CAR_ID, ...(persisted.unlockedCarIds ?? []).filter((id) => VEHICLE_CATALOG.some((car) => car.id === id))])],
  customizationsByCar: initialCustomizations,
  unlockedItemsByCar: initialUnlockedItems,
  purchasedUpgradesByCar: initialPurchasedUpgrades,
  selectedModeId: 'solo',
  selectedTrackId: GAME_MODES[0].defaultTrackId,
  selectedLaps: 3,
  aiDifficulty: 'Pro',
  cameraPreset: 'hero',
  autoRotateShowroom: true,
  garageCustomizeOpen: false,
  credits: persisted.credits ?? 125000,
  driverLevel: persisted.driverLevel ?? 14,
  driverXp: persisted.driverXp ?? 6840,
  driverName: 'OIST_Racer_01',
  clubTag: 'OIST',
  bio: 'Midnight street challenger.',
  avatarColor: '#00d8ff',
  totalRaces: 0,
  wins: 0,
  losses: 0,
  authUserId: null,
  authEmail: null,
  cloudSyncing: false,
  cloudError: null,
  dailyReward: { last_claimed_date: null, streak_days: 0, total_claims: 0 },
  achievements: [],
  raceHistory: [],
  friends: [],
  friendRequests: [],
  bestLapsByKey: persisted.bestLapsByKey ?? {},
  activeMultiplayerRoom: null,
  settings: {
    ...DEFAULT_SETTINGS,
    ...(persisted.settings ?? {}),
    bindings: {
      ...DEFAULT_BINDINGS,
      ...(persisted.settings?.bindings ?? {}),
    },
  },
  multiplayerDraft: {
    roomName: 'OIST Midnight Street Session',
    maxPlayers: 8,
    classCap: 'S',
    collisions: true,
    inviteCode: 'OIST-7429',
  },
  activeEventTitle: null,
  toastMessage: null,

  navigate: (screen) =>
    set((state) => ({
      previousScreen: state.currentScreen !== screen ? state.currentScreen : state.previousScreen,
      currentScreen: screen,
      garageCustomizeOpen: screen === 'garage' ? state.garageCustomizeOpen : false,
    })),

  goBack: () =>
    set((state) => ({
      currentScreen: state.previousScreen === state.currentScreen ? 'menu' : state.previousScreen,
      garageCustomizeOpen: false,
    })),

  selectCar: (carId) => {
    if (!VEHICLE_CATALOG.some((car) => car.id === carId)) return;
    set({ selectedCarId: carId });
    savePersisted(get());
    const uid = get().authUserId;
    if (uid) void updateProfileCloud(uid, { selected_car_id: carId });
  },

  cycleCar: (direction) => {
    const { selectedCarId } = get();
    const idx = VEHICLE_CATALOG.findIndex((c) => c.id === selectedCarId);
    const nextIdx = (idx + direction + VEHICLE_CATALOG.length) % VEHICLE_CATALOG.length;
    const nextId = VEHICLE_CATALOG[nextIdx].id;
    set({ selectedCarId: nextId });
    savePersisted(get());
    const uid = get().authUserId;
    if (uid && get().unlockedCarIds.includes(nextId)) {
      void updateProfileCloud(uid, { selected_car_id: nextId });
    }
  },

  unlockCar: (carId, cost) => {
    const state = get();
    if (!VEHICLE_CATALOG.some((car) => car.id === carId)) return false;
    if (state.unlockedCarIds.includes(carId)) return true;
    if (state.credits < cost) {
      state.showToast(`Need ${(cost - state.credits).toLocaleString()} more CR to unlock.`);
      return false;
    }
    set({
      credits: state.credits - cost,
      unlockedCarIds: [...state.unlockedCarIds, carId],
      selectedCarId: carId,
    });
    savePersisted(get());
    if (state.authUserId) {
      void purchaseCarCloud(carId).then((res) => {
        if (res.ok) {
          set({ credits: res.balance });
        } else {
          get().showToast(res.error);
          void get().hydrateFromCloud(state.authUserId!, state.authEmail);
        }
      });
    }
    get().showToast('Vehicle added to your OIST Garage!');
    return true;
  },

  updateCarCustomization: (carId, patch) => {
    set((state) => ({
      customizationsByCar: {
        ...state.customizationsByCar,
        [carId]: {
          ...state.customizationsByCar[carId],
          ...patch,
        },
      },
    }));
    savePersisted(get());
    const uid = get().authUserId;
    if (uid) {
      void saveCarCustomizationCloud(uid, carId, get().customizationsByCar[carId]);
    }
  },

  purchaseOrEquipCosmetic: (carId, itemKey, cost, patch) => {
    const state = get();
    const ownedList = state.unlockedItemsByCar[carId] ?? [];
    const isOwned = cost <= 0 || ownedList.includes(itemKey);

    if (!isOwned) {
      if (state.credits < cost) {
        state.showToast(
          `Insufficient CR! Need ${(cost - state.credits).toLocaleString()} more CR.`
        );
        return false;
      }
      set({
        credits: state.credits - cost,
        unlockedItemsByCar: {
          ...state.unlockedItemsByCar,
          [carId]: [...ownedList, itemKey],
        },
        customizationsByCar: {
          ...state.customizationsByCar,
          [carId]: {
            ...state.customizationsByCar[carId],
            ...patch,
          },
        },
      });
      savePersisted(get());
      if (state.authUserId) {
        void purchaseCosmeticCloud(carId, itemKey).then((res) => {
          if (res.ok) {
            set({ credits: res.balance });
            void saveCarCustomizationCloud(
              state.authUserId!,
              carId,
              get().customizationsByCar[carId]
            );
          } else {
            get().showToast(res.error);
            void get().hydrateFromCloud(state.authUserId!, state.authEmail);
          }
        });
      }
      get().showToast(`Purchased & equipped (${cost.toLocaleString()} CR)!`);
      return true;
    }

    set({
      customizationsByCar: {
        ...state.customizationsByCar,
        [carId]: {
          ...state.customizationsByCar[carId],
          ...patch,
        },
      },
    });
    savePersisted(get());
    if (state.authUserId) {
      void saveCarCustomizationCloud(state.authUserId, carId, get().customizationsByCar[carId]);
    }
    return true;
  },

  purchaseOrSetUpgrade: (carId, part, targetTier) => {
    const state = get();
    const clampedTier = Math.max(0, Math.min(3, targetTier));
    const current = state.customizationsByCar[carId];
    if (!current) return false;

    const purchasedMap =
      state.purchasedUpgradesByCar[carId] ?? {
        engine: 0,
        turbo: 0,
        acceleration: 0,
        handling: 0,
        suspension: 0,
        braking: 0,
      };
    const maxOwnedTier = purchasedMap[part] ?? 0;

    if (clampedTier <= maxOwnedTier) {
      set({
        customizationsByCar: {
          ...state.customizationsByCar,
          [carId]: {
            ...current,
            upgrades: {
              ...current.upgrades,
              [part]: clampedTier,
            },
          },
        },
      });
      savePersisted(get());
      if (state.authUserId) {
        void saveCarCustomizationCloud(state.authUserId, carId, get().customizationsByCar[carId]);
      }
      return true;
    }

    const cost = UPGRADE_TIER_COSTS[clampedTier] ?? 10000;
    if (state.credits < cost) {
      state.showToast(
        `Insufficient CR! Need ${(cost - state.credits).toLocaleString()} more CR for Lv.${clampedTier}.`
      );
      return false;
    }

    set({
      credits: state.credits - cost,
      purchasedUpgradesByCar: {
        ...state.purchasedUpgradesByCar,
        [carId]: {
          ...purchasedMap,
          [part]: clampedTier,
        },
      },
      customizationsByCar: {
        ...state.customizationsByCar,
        [carId]: {
          ...current,
          upgrades: {
            ...current.upgrades,
            [part]: clampedTier,
          },
        },
      },
    });
    savePersisted(get());
    if (state.authUserId) {
      void purchaseUpgradeCloud(carId, part, clampedTier).then((res) => {
        if (res.ok) {
          set({ credits: res.balance });
          void saveCarCustomizationCloud(
            state.authUserId!,
            carId,
            get().customizationsByCar[carId]
          );
        } else {
          get().showToast(res.error);
          void get().hydrateFromCloud(state.authUserId!, state.authEmail);
        }
      });
    }
    get().showToast(`Upgraded ${part} to Lv.${clampedTier} (-${cost.toLocaleString()} CR)!`);
    return true;
  },

  upgradeCarPart: (carId, part, delta) => {
    const state = get();
    const current = state.customizationsByCar[carId];
    if (!current) return;
    const nextTier = Math.max(0, Math.min(3, current.upgrades[part] + delta));
    if (nextTier === current.upgrades[part]) return;
    state.purchaseOrSetUpgrade(carId, part, nextTier);
  },

  resetCarCustomization: (carId) => {
    const spec = VEHICLE_CATALOG.find((c) => c.id === carId);
    if (!spec) return;
    set((state) => ({
      customizationsByCar: {
        ...state.customizationsByCar,
        [carId]: structuredClone(spec.defaultCustomization),
      },
    }));
    savePersisted(get());
    get().showToast(`${spec.name} restored to factory setup.`);
  },

  setGarageCustomizeOpen: (open) => set({ garageCustomizeOpen: open }),
  setCameraPreset: (preset) => set({ cameraPreset: preset, autoRotateShowroom: preset === 'hero' }),
  toggleAutoRotate: () => set((state) => ({ autoRotateShowroom: !state.autoRotateShowroom })),

  selectMode: (modeId) => {
    const mode = GAME_MODES.find((m) => m.id === modeId);
    const validTracks = TRACK_CATALOG.filter((t) => t.supportedModes.includes(modeId));
    set((state) => ({
      selectedModeId: modeId,
      selectedTrackId: validTracks.some((t) => t.id === state.selectedTrackId)
        ? state.selectedTrackId
        : (mode?.defaultTrackId ?? validTracks[0]?.id ?? state.selectedTrackId),
    }));
  },

  selectTrack: (trackId) => set({ selectedTrackId: trackId }),
  setSelectedLaps: (laps) => set({ selectedLaps: Math.max(1, Math.min(10, laps)) }),
  setAiDifficulty: (diff) => set({ aiDifficulty: diff }),

  launchModePreview: (opts) => {
    const state = get();
    const modeId = opts?.modeId ?? state.selectedModeId;
    const mode = GAME_MODES.find((m) => m.id === modeId);
    const trackId = opts?.trackId ?? state.selectedTrackId ?? mode?.defaultTrackId ?? TRACK_CATALOG[0].id;
    const requestedCarId = opts?.carId ?? state.selectedCarId;
    const carId = VEHICLE_CATALOG.some((car) => car.id === requestedCarId)
      ? requestedCarId
      : SUPER_CAR_ID;
    set({
      previousScreen: state.currentScreen,
      currentScreen: 'race-preview',
      selectedModeId: modeId,
      selectedTrackId: trackId,
      selectedCarId: carId,
      activeEventTitle: opts?.eventTitle ?? null,
      garageCustomizeOpen: false,
    });
  },

  updateSettings: (patch) => {
    set((state) => ({
      settings: {
        ...state.settings,
        ...patch,
      },
    }));
    savePersisted(get());
  },

  setGraphicsPreset: (quality) => {
    const presets: Record<GraphicsQuality, Pick<GameSettings, 'shadowsEnabled' | 'reflectionsEnabled' | 'particlesEnabled'>> = {
      low: { shadowsEnabled: false, reflectionsEnabled: false, particlesEnabled: false },
      medium: { shadowsEnabled: true, reflectionsEnabled: false, particlesEnabled: true },
      high: { shadowsEnabled: true, reflectionsEnabled: true, particlesEnabled: true },
      ultra: { shadowsEnabled: true, reflectionsEnabled: true, particlesEnabled: true },
    };
    set((state) => ({
      settings: {
        ...state.settings,
        graphicsQuality: quality,
        ...presets[quality],
      },
    }));
    savePersisted(get());
  },

  updateBinding: (action, keyLabel) => {
    set((state) => ({
      settings: {
        ...state.settings,
        bindings: {
          ...state.settings.bindings,
          [action]: keyLabel,
        },
      },
    }));
    savePersisted(get());
  },

  resetBindings: () => {
    set((state) => ({
      settings: {
        ...state.settings,
        bindings: { ...DEFAULT_BINDINGS },
      },
    }));
    savePersisted(get());
    get().showToast('Controls reset to defaults.');
  },

  updateMultiplayerDraft: (patch) =>
    set((state) => ({
      multiplayerDraft: { ...state.multiplayerDraft, ...patch },
    })),

  setDriverName: (name) => set({ driverName: name }),

  startMultiplayerSession: (room) =>
    set({
      activeMultiplayerRoom: room,
      selectedModeId: room.settings.modeId,
      selectedTrackId: room.settings.trackId,
      selectedLaps: room.settings.laps,
      currentScreen: 'race-preview',
      garageCustomizeOpen: false,
    }),

  setActiveMultiplayerRoom: (room) => set({ activeMultiplayerRoom: room }),

  recordBestLap: (modeId, trackId, lapMs) => {
    const key = `${modeId}:${trackId}`;
    const prev = get().bestLapsByKey[key];
    if (prev !== undefined && lapMs >= prev) return false;
    set((state) => ({
      bestLapsByKey: {
        ...state.bestLapsByKey,
        [key]: lapMs,
      },
    }));
    savePersisted(get());
    return true;
  },

  awardRaceRewards: (creditsEarned, xpEarned) => {
    const state = get();
    const nextXp = state.driverXp + xpEarned;
    const nextLevel = 1 + Math.floor(nextXp / 500);
    set({
      credits: state.credits + creditsEarned,
      driverXp: nextXp,
      driverLevel: Math.max(state.driverLevel, nextLevel),
    });
    savePersisted(get());
  },

  hydrateFromCloud: async (userId, email = null) => {
    set({ authUserId: userId, authEmail: email ?? get().authEmail, cloudSyncing: true, cloudError: null });
    const res = await fetchFullAccountBundle(userId);
    if (!res.ok) {
      set({ cloudSyncing: false, cloudError: res.error });
      return;
    }
    const b = res.bundle;
    set({
      cloudSyncing: false,
      cloudError: null,
      driverName: b.profile.username,
      clubTag: b.profile.club_tag,
      bio: b.profile.bio,
      avatarColor: b.profile.avatar_color,
      selectedCarId: VEHICLE_CATALOG.some((c) => c.id === b.profile.selected_car_id)
        ? b.profile.selected_car_id
        : SUPER_CAR_ID,
      driverXp: b.progression.xp,
      driverLevel: b.progression.level,
      totalRaces: b.progression.total_races,
      wins: b.progression.wins,
      losses: b.progression.losses,
      credits: b.balance,
      dailyReward: b.daily,
      unlockedCarIds: [...new Set([SUPER_CAR_ID, ...b.unlockedCarIds.filter((id) => VEHICLE_CATALOG.some((car) => car.id === id))])],
      customizationsByCar: mergeCustomizations(b.customizationsByCar),
      unlockedItemsByCar: { ...buildDefaultUnlockedItems(), ...b.unlockedItemsByCar },
      purchasedUpgradesByCar: { ...buildDefaultPurchasedUpgrades(), ...b.purchasedUpgradesByCar },
      achievements: b.achievements,
      raceHistory: b.raceHistory,
      friends: b.friends,
      friendRequests: b.friendRequests,
      bestLapsByKey: { ...get().bestLapsByKey, ...b.bestLapsByKey },
    });
  },

  logoutAccount: async () => {
    await signOutAccount();
    set({
      authUserId: null,
      authEmail: null,
      cloudError: null,
      driverName: 'OIST_Racer_01',
      clubTag: 'OIST',
      bio: 'Midnight street challenger.',
      achievements: [],
      raceHistory: [],
      friends: [],
      friendRequests: [],
      dailyReward: { last_claimed_date: null, streak_days: 0, total_claims: 0 },
    });
    get().showToast('Signed out. Playing in Guest mode.');
  },

  claimDailyReward: async () => {
    const uid = get().authUserId;
    if (!uid) return { ok: false, error: 'Sign in to claim daily rewards.' };
    const res = await claimDailyRewardCloud();
    if (!res.ok) {
      get().showToast(res.error);
      return res;
    }
    set({
      credits: res.balance,
      driverXp: res.xp,
      driverLevel: res.level,
    });
    await get().hydrateFromCloud(uid, get().authEmail);
    get().showToast(
      `Daily Reward (Day ${res.streakDays}): +${res.creditsAwarded.toLocaleString()} CR & +${res.xpAwarded} XP!`
    );
    return { ok: true };
  },

  saveProfileDetails: async (patch) => {
    const uid = get().authUserId;
    if (!uid) return false;
    const res = await updateProfileCloud(uid, {
      club_tag: patch.clubTag,
      bio: patch.bio,
      avatar_color: patch.avatarColor,
    });
    if (!res.ok) {
      get().showToast(res.error ?? 'Failed to update profile.');
      return false;
    }
    set((state) => ({
      clubTag: patch.clubTag ?? state.clubTag,
      bio: patch.bio ?? state.bio,
      avatarColor: patch.avatarColor ?? state.avatarColor,
    }));
    get().showToast('Profile saved to cloud!');
    return true;
  },

  addFriend: async (username) => {
    const uid = get().authUserId;
    if (!uid) return { ok: false, error: 'Sign in required.' };
    const res = await addFriendByUsername(uid, username);
    if (!res.ok) return res;
    await get().hydrateFromCloud(uid, get().authEmail);
    get().showToast(res.status === 'accepted' ? `${username} is now in your crew!` : `Friend request sent to ${username}.`);
    return { ok: true };
  },

  removeFriend: async (friendId) => {
    const uid = get().authUserId;
    if (!uid) return;
    const result = await removeFriendCloud(uid, friendId);
    if (!result.ok) {
      get().showToast(result.error ?? 'Could not remove friend.');
      return;
    }
    set((state) => ({
      friends: state.friends.filter((f) => f.friendId !== friendId),
    }));
    get().showToast('Friend removed.');
  },

  respondFriendRequest: async (requestId, action) => {
    const uid = get().authUserId;
    if (!uid) return { ok: false, error: 'Sign in required.' };
    const result = await respondFriendRequestCloud(uid, requestId, action);
    if (!result.ok) {
      get().showToast(result.error ?? 'Could not update friend request.');
      return result;
    }
    await get().hydrateFromCloud(uid, get().authEmail);
    return { ok: true };
  },

  showToast: (message) => {
    if (toastTimer) window.clearTimeout(toastTimer);
    set({ toastMessage: message });
    toastTimer = window.setTimeout(() => {
      set({ toastMessage: null });
    }, 3200);
  },

  clearToast: () => set({ toastMessage: null }),
}));
