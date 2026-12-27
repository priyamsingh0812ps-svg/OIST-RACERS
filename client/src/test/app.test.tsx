import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  computeEffectiveStats,
  TRACK_CATALOG,
  getServerTrackData,
  getSharedStartingGridSlot,
  SUPER_CAR_ID,
  VEHICLE_CATALOG,
} from '@oist-racers/shared';
import App from '../App';
import { createAiGridRoster, stepAiRacer } from '../engine/aiDriver';
import { createInitialVehicleState, stepVehicleSimulation } from '../engine/drivingController';
import {
  computeGearAndRpm,
  computeSuspensionForce,
  computeWheelTireForces,
} from '../engine/rapierVehicleMath';
import { getRaceModeRule, getStartingGridSlot, stepRaceModeState } from '../engine/raceModes';
import {
  BARRIER_OFFSET,
  COASTAL_EXPRESSWAY,
  getTrackDataset,
  HARBOR_CIRCUIT,
  ALPINE_GRAND_TOUR,
  findNearestTrackPoint,
} from '../maps/harborCircuitData';
import { useGameStore } from '../state/useGameStore';

describe('OIST RACERS Frontend & UI', () => {
  beforeEach(() => {
    window.localStorage.clear();
    useGameStore.setState({
      currentScreen: 'menu',
      previousScreen: 'menu',
      selectedCarId: VEHICLE_CATALOG[0].id,
      unlockedCarIds: [SUPER_CAR_ID],
      garageCustomizeOpen: false,
      selectedModeId: 'solo',
    });
  });

  it('keeps Super Car as the default and adds all eight GLB vehicles to the catalog', () => {
    expect(VEHICLE_CATALOG).toHaveLength(9);
    expect(VEHICLE_CATALOG[0].id).toBe(SUPER_CAR_ID);
    expect(VEHICLE_CATALOG[0].modelAsset?.url).toBe('/models/super_car.glb');
    expect(useGameStore.getState().selectedCarId).toBe(SUPER_CAR_ID);
    expect(useGameStore.getState().unlockedCarIds).toEqual([SUPER_CAR_ID]);

    expect(new Set(VEHICLE_CATALOG.map((car) => car.id)).size).toBe(9);
    expect(new Set(VEHICLE_CATALOG.map((car) => car.modelAsset?.url)).size).toBe(9);
    for (const car of VEHICLE_CATALOG.slice(1)) {
      expect(car.modelAsset?.url).toMatch(/^\/models\/.+\.glb$/);
      expect(existsSync(resolve(process.cwd(), 'public', car.modelAsset!.url.slice(1)))).toBe(true);
      expect(car.modelAsset?.scale).toBeGreaterThan(0);
      expect(car.unlockCost).toBeGreaterThan(0);
      useGameStore.setState({ credits: 1_000_000, unlockedCarIds: [SUPER_CAR_ID] });
      expect(useGameStore.getState().unlockCar(car.id, car.unlockCost)).toBe(true);
      expect(useGameStore.getState().selectedCarId).toBe(car.id);
      expect(useGameStore.getState().unlockedCarIds).toContain(car.id);
      useGameStore.getState().launchModePreview({ carId: car.id });
      expect(useGameStore.getState().selectedCarId).toBe(car.id);
      expect(useGameStore.getState().currentScreen).toBe('race-preview');
    }
  });

  it('assigns Super Car to AI grids on every map', () => {
    for (const track of TRACK_CATALOG) {
      const roster = createAiGridRoster(5, 'solo', getTrackDataset(track.id));
      expect(roster).toHaveLength(5);
      expect(roster.every((racer) => racer.carIdx === 0 && racer.carName === 'Super Car')).toBe(true);
    }
  });

  it('computes vehicle upgrade stats deterministically', () => {
    const superCar = VEHICLE_CATALOG[0];
    const base = computeEffectiveStats(superCar, {
      engine: 0,
      turbo: 0,
      acceleration: 0,
      handling: 0,
      suspension: 0,
      braking: 0,
    });
    const maxed = computeEffectiveStats(superCar, {
      engine: 3,
      turbo: 3,
      acceleration: 3,
      handling: 3,
      suspension: 3,
      braking: 3,
    });

    expect(maxed.horsepower).toBeGreaterThan(base.horsepower);
    expect(maxed.topSpeedKmh).toBeGreaterThan(base.topSpeedKmh);
    expect(maxed.zeroToHundredSec).toBeLessThan(base.zeroToHundredSec);
    expect(maxed.rating).toBeGreaterThan(base.rating);
    expect(maxed.brakePowerScale).toBeGreaterThan(base.brakePowerScale);
    expect(maxed.suspensionStiffnessScale).toBeGreaterThan(base.suspensionStiffnessScale);
  });

  it('renders Main Menu with branding and all required navigation buttons', () => {
    render(<App />);
    const nav = screen.getByRole('navigation', { name: 'Main Menu' });

    expect(screen.getByText(/Race Together\. Rule the Streets\./i)).toBeInTheDocument();
    expect(within(nav).getByRole('button', { name: /^Play/i })).toBeInTheDocument();
    expect(within(nav).getByRole('button', { name: /^Multiplayer/i })).toBeInTheDocument();
    expect(within(nav).getByRole('button', { name: /^Garage/i })).toBeInTheDocument();
    expect(within(nav).getByRole('button', { name: /^Events/i })).toBeInTheDocument();
    expect(within(nav).getByRole('button', { name: /^Leaderboards/i })).toBeInTheDocument();
    expect(within(nav).getByRole('button', { name: /^Settings/i })).toBeInTheDocument();
  });

  it('navigates through Garage, cycles vehicles, opens Customize, and launches Race Preview', async () => {
    render(<App />);
    const nav = screen.getByRole('navigation', { name: 'Main Menu' });

    fireEvent.click(within(nav).getByRole('button', { name: /^Garage/i }));
    expect(screen.getAllByText(VEHICLE_CATALOG[0].name).length).toBeGreaterThan(0);

    fireEvent.click(screen.getByRole('button', { name: /Next car/i }));
    expect(screen.getAllByText(VEHICLE_CATALOG[0].name).length).toBeGreaterThan(0);

    fireEvent.click(screen.getByRole('button', { name: /Previous car/i }));
    expect(screen.getAllByText(VEHICLE_CATALOG[0].name).length).toBeGreaterThan(0);

    fireEvent.click(screen.getByRole('button', { name: /Customize/i }));
    expect(screen.getByText(/Custom Workshop/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Start Racing/i }));
    expect((await screen.findAllByText(/OIST Harbor Bay Circuit/i)).length).toBeGreaterThan(0);
    expect(await screen.findByText(/^KM\/H$/i)).toBeInTheDocument();
  });

  it('builds a valid closed-loop track and clamps vehicle inside barriers', () => {
    expect(HARBOR_CIRCUIT.checkpoints).toHaveLength(8);
    expect(HARBOR_CIRCUIT.totalLengthMeters).toBe(5000);

    const state = createInitialVehicleState();
    for (let i = 0; i < 40; i++) {
      stepVehicleSimulation(
        state,
        { throttle: true, brake: false, left: false, right: false, handbrake: false, nitro: true },
        0.016,
        { topSpeedKmh: 330, accelRating: 90, handlingRating: 85, steeringSensitivity: 75 }
      );
    }

    expect(state.speedMs).toBeGreaterThan(10);
    const nearest = findNearestTrackPoint(state.x, state.z);
    expect(Math.abs(nearest.signedLateral)).toBeLessThanOrEqual(BARRIER_OFFSET);
  });

  it('keeps each shared server and client circuit at exactly five kilometers', () => {
    for (const [id, route] of [
      ['harbor-circuit', HARBOR_CIRCUIT],
      ['coastal-expressway', COASTAL_EXPRESSWAY],
      ['alpine-grand-tour', ALPINE_GRAND_TOUR],
    ] as const) {
      expect(route.totalLengthMeters).toBe(5000);
      expect(route.samples).toHaveLength(840);
      const server = getServerTrackData(id);
      expect(server.samples).toHaveLength(route.samples.length);
      for (let i = 0; i < route.samples.length; i++) {
        expect(Math.hypot(route.samples[i].position.x - server.samples[i].x,
          route.samples[i].position.z - server.samples[i].z)).toBeLessThan(0.1);
        const next = route.samples[(i + 1) % route.samples.length];
        const spacing = route.samples[i].position.distanceTo(next.position);
        expect(spacing).toBeGreaterThan(0.1);
        expect(spacing).toBeLessThan(30);
      }
    }
  });

  it('builds the connected five-region alpine route with matching server samples and elevated grid', () => {
    const route = getTrackDataset('alpine-grand-tour');
    const serverRoute = getServerTrackData('alpine-grand-tour');

    expect(route).toBe(ALPINE_GRAND_TOUR);
    expect(route.checkpoints).toHaveLength(8);
    expect(route.totalLengthMeters).toBe(5000);
    expect(Math.max(...route.samples.map((sample) => sample.position.y)) -
      Math.min(...route.samples.map((sample) => sample.position.y))).toBeGreaterThan(35);
    expect(serverRoute.samples).toHaveLength(route.samples.length);

    for (let sampleIndex = 0; sampleIndex < route.samples.length; sampleIndex++) {
      const client = route.samples[sampleIndex];
      const server = serverRoute.samples[sampleIndex];
      expect(Math.hypot(client.position.x - server.x, client.position.z - server.z)).toBeLessThan(0.1);
      expect(client.position.y).toBeCloseTo(server.y, 1);
      const next = route.samples[(sampleIndex + 1) % route.samples.length];
      expect(client.position.distanceTo(next.position)).toBeLessThan(30);
    }

    const grid = getStartingGridSlot(0, 'solo', route);
    const serverGrid = getSharedStartingGridSlot(0, 'solo', 'alpine-grand-tour');
    expect(grid.position[1]).toBeGreaterThan(10);
    expect(Math.hypot(grid.position[0] - serverGrid.x, grid.position[2] - serverGrid.z)).toBeLessThan(0.1);
  });

  it('spawns race cars at wheel height on the track surface', () => {
    expect(getStartingGridSlot(0, 'solo').position[1]).toBeCloseTo(0.04);
    expect(getStartingGridSlot(0, 'drag').position[1]).toBeCloseTo(0.04);
  });

  it('computes Rapier suspension, tire friction, braking, reverse, drift, nitro, and RPM', () => {
    const rest = computeSuspensionForce(0.4, 0);
    expect(rest.forceY).toBeGreaterThan(4000);

    const compressed = computeSuspensionForce(0.25, 0);
    expect(compressed.forceY).toBeGreaterThan(rest.forceY);

    const landingSpike = computeSuspensionForce(0.12, 4);
    const vehicleWeight = 1400 * 9.81;
    expect(landingSpike.forceY).toBeLessThan(vehicleWeight * 0.7);

    const accel = computeWheelTireForces({
      forwardSpeedMs: 85,
      lateralSpeedMs: 0,
      throttle: true,
      brake: false,
      handbrake: false,
      nitroActive: false,
      isRearWheel: true,
      topSpeedKmh: 330,
      accelRating: 88,
      handlingRating: 86,
      massKg: 1410,
    });
    const boosted = computeWheelTireForces({
      forwardSpeedMs: 85,
      lateralSpeedMs: 0,
      throttle: true,
      brake: false,
      handbrake: false,
      nitroActive: true,
      isRearWheel: true,
      topSpeedKmh: 330,
      accelRating: 88,
      handlingRating: 86,
      massKg: 1410,
    });
    expect(accel.driveForce).toBeGreaterThan(0);
    expect(boosted.driveForce).toBeGreaterThan(accel.driveForce);

    const braking = computeWheelTireForces({
      forwardSpeedMs: 25,
      lateralSpeedMs: 0,
      throttle: false,
      brake: true,
      handbrake: false,
      nitroActive: false,
      isRearWheel: true,
      topSpeedKmh: 330,
      accelRating: 88,
      handlingRating: 86,
      massKg: 1410,
    });
    expect(braking.driveForce).toBeLessThan(0);

    const reverse = computeWheelTireForces({
      forwardSpeedMs: -2,
      lateralSpeedMs: 0,
      throttle: false,
      brake: true,
      handbrake: false,
      nitroActive: false,
      isRearWheel: true,
      topSpeedKmh: 330,
      accelRating: 88,
      handlingRating: 86,
      massKg: 1410,
    });
    expect(reverse.driveForce).toBeLessThan(0);

    const gripRear = computeWheelTireForces({
      forwardSpeedMs: 22,
      lateralSpeedMs: 5,
      throttle: true,
      brake: false,
      handbrake: false,
      nitroActive: false,
      isRearWheel: true,
      topSpeedKmh: 330,
      accelRating: 88,
      handlingRating: 86,
      massKg: 1410,
    });
    const driftRear = computeWheelTireForces({
      forwardSpeedMs: 22,
      lateralSpeedMs: 5,
      throttle: true,
      brake: false,
      handbrake: true,
      nitroActive: false,
      isRearWheel: true,
      topSpeedKmh: 330,
      accelRating: 88,
      handlingRating: 86,
      massKg: 1410,
    });
    expect(Math.abs(driftRear.lateralForce)).toBeLessThan(Math.abs(gripRear.lateralForce));
    expect(driftRear.isDrifting).toBe(true);

    expect(computeGearAndRpm(-5, false, false).gear).toBe('R');
    expect(computeGearAndRpm(0, false, false).gear).toBe('N');
    expect(Number(computeGearAndRpm(60, true, false).gear)).toBeGreaterThanOrEqual(4);
  });

  it('runs countdown 3-2-1-GO and prevents skipping checkpoints in Circuit Racing', () => {
    const rule = getRaceModeRule('solo');
    const race = rule.createInitialState({ selectedLaps: 2, savedBestLapMs: null });
    expect(race.phase).toBe('countdown');
    expect(race.countdownTick).toBe(3);

    // Step through 3.5 seconds of countdown
    for (let i = 0; i < 36; i++) {
      stepRaceModeState(race, 0.1, {
        x: 0,
        z: 0,
        speedMs: 0,
        isDrifting: false,
        hitWall: false,
        savedBestLapMs: null,
      });
    }
    expect(race.phase).toBe('racing');

    // Attempt to cross Start/Finish (checkpoint 0) immediately without clearing checkpoints 1..7
    race.currentLapMs = 7000;
    const finishCp = HARBOR_CIRCUIT.checkpoints[0];
    const skipAttempt = stepRaceModeState(race, 0.1, {
      x: finishCp.position.x,
      z: finishCp.position.z,
      speedMs: 40,
      isDrifting: false,
      hitWall: false,
      savedBestLapMs: null,
    });
    expect(skipAttempt.lapJustCompleted).toBe(false);
    expect(race.lap).toBe(1);
    expect(race.missedCheckpointWarning).toMatch(/Checkpoint 1 missed/i);

    // Now clear all checkpoints 1..7 in order and cross finish line
    for (let cpIdx = 1; cpIdx < HARBOR_CIRCUIT.checkpoints.length; cpIdx++) {
      const cp = HARBOR_CIRCUIT.checkpoints[cpIdx];
      stepRaceModeState(race, 0.5, {
        x: cp.position.x,
        z: cp.position.z,
        speedMs: 45,
        isDrifting: false,
        hitWall: false,
        savedBestLapMs: null,
      });
    }
    expect(race.nextCheckpoint).toBe(0);

    const lap1Done = stepRaceModeState(race, 0.5, {
      x: finishCp.position.x,
      z: finishCp.position.z,
      speedMs: 45,
      isDrifting: false,
      hitWall: false,
      savedBestLapMs: null,
    });
    expect(lap1Done.lapJustCompleted).toBe(true);
    expect(race.lap).toBe(2);
    expect(race.bestLapMs).not.toBeNull();
  });

  it('completes Time Trial, Drift Challenge, and Drag Racing modes independently', () => {
    // 1. Time Trial
    const tt = getRaceModeRule('time-trial').createInitialState({
      selectedLaps: 2,
      savedBestLapMs: null,
    });
    tt.phase = 'racing';
    tt.lap = 2;
    tt.currentLapMs = 24500;
    for (let i = 1; i < HARBOR_CIRCUIT.checkpoints.length; i++) {
      tt.clearedCheckpoints[i] = true;
    }
    tt.nextCheckpoint = 0;
    const finishCp = HARBOR_CIRCUIT.checkpoints[0];
    const ttRes = stepRaceModeState(tt, 0.1, {
      x: finishCp.position.x,
      z: finishCp.position.z,
      speedMs: 60,
      isDrifting: false,
      hitWall: false,
      savedBestLapMs: null,
    });
    expect(ttRes.justFinished).toBe(true);
    expect(tt.finishSummary?.medal).toBe('GOLD');

    // 2. Drift Challenge
    const drift = getRaceModeRule('drift').createInitialState({
      selectedLaps: 1,
      savedBestLapMs: null,
    });
    drift.phase = 'racing';
    stepRaceModeState(drift, 1.0, {
      x: 0,
      z: 0,
      speedMs: 30,
      isDrifting: true,
      hitWall: false,
      savedBestLapMs: null,
    });
    expect(drift.driftActiveScore).toBeGreaterThan(0);
    expect(drift.driftMultiplier).toBeGreaterThan(1);

    // Finish drift timer
    drift.driftTimeRemainingMs = 50;
    const driftDone = stepRaceModeState(drift, 0.1, {
      x: 0,
      z: 0,
      speedMs: 30,
      isDrifting: true,
      hitWall: false,
      savedBestLapMs: null,
    });
    expect(driftDone.justFinished).toBe(true);
    expect(drift.finishSummary?.driftScore).toBeGreaterThan(0);

    // 3. Drag Racing
    const drag = getRaceModeRule('drag').createInitialState({
      selectedLaps: 1,
      savedBestLapMs: null,
    });
    drag.phase = 'racing';
    drag.position = 1;
    for (let i = 0; i < 60; i++) {
      const res = stepRaceModeState(drag, 0.1, {
        x: 0,
        z: 0,
        speedMs: 75,
        isDrifting: false,
        hitWall: false,
        savedBestLapMs: null,
      });
      if (res.justFinished) break;
    }
    expect(drag.phase).toBe('finished');
    expect(drag.finishSummary?.modeId).toBe('drag');
    expect(drag.finishSummary?.trapSpeedKmh).toBeGreaterThan(200);
    expect(drag.finishSummary?.reactionTimeMs).not.toBeNull();
  });

  it('runs 5 AI opponents with waypoint steering, corner braking, avoidance, and 3 difficulties across tracks', () => {
    expect(getTrackDataset('harbor-circuit').id).toBe('harbor-circuit');
    expect(getTrackDataset('coastal-expressway').id).toBe('coastal-expressway');
    expect(getTrackDataset('alpine-grand-tour').id).toBe('alpine-grand-tour');

    for (const dataset of [HARBOR_CIRCUIT, COASTAL_EXPRESSWAY, ALPINE_GRAND_TOUR]) {
      const roster = createAiGridRoster(5, 'solo', dataset);
      expect(roster).toHaveLength(5);

      const casualAi = { ...roster[0] };
      const legendAi = { ...roster[0] };

      for (let i = 0; i < 60; i++) {
        stepAiRacer(casualAi, 0.05, {
          dataset,
          difficulty: 'Casual',
          modeId: 'solo',
          totalLaps: 2,
          raceTimeMs: i * 50,
          obstacles: [],
        });
        stepAiRacer(legendAi, 0.05, {
          dataset,
          difficulty: 'Legend',
          modeId: 'solo',
          totalLaps: 2,
          raceTimeMs: i * 50,
          obstacles: [],
        });
      }

      expect(casualAi.speedMs).toBeGreaterThan(15);
      expect(legendAi.speedMs).toBeGreaterThan(casualAi.speedMs);

      // Verify collision avoidance shifts lane away from a slow blocker directly ahead
      const avoider = { ...roster[1], speedMs: 45 };
      const blockerX = avoider.x + Math.sin(avoider.yaw) * 10;
      const blockerZ = avoider.z + Math.cos(avoider.yaw) * 10;
      let maxAvoidance = 0;
      for (let i = 0; i < 15; i++) {
        stepAiRacer(avoider, 0.05, {
          dataset,
          difficulty: 'Pro',
          modeId: 'solo',
          totalLaps: 2,
          raceTimeMs: i * 50,
          obstacles: [{ id: 'player', x: blockerX, z: blockerZ, speedMs: 10 }],
        });
        maxAvoidance = Math.max(maxAvoidance, Math.abs(avoider.avoidanceOffset));
      }
      expect(maxAvoidance).toBeGreaterThan(0.5);

      // Verify corner braking triggers when entering a tight curve at high speed
      const tightSample = dataset.samples.reduce((best, s) =>
        s.curvature > best.curvature ? s : best
      );
      const preCornerIdx = (dataset.samples.indexOf(tightSample) - 10 + dataset.samples.length) % dataset.samples.length;
      const preSample = dataset.samples[preCornerIdx];
      const fastCornerAi = {
        ...roster[2],
        x: preSample.position.x,
        z: preSample.position.z,
        yaw: preSample.yaw,
        speedMs: 85,
      };
      stepAiRacer(fastCornerAi, 0.05, {
        dataset,
        difficulty: 'Pro',
        modeId: 'solo',
        totalLaps: 2,
        raceTimeMs: 1000,
        obstacles: [],
      });
      expect(fastCornerAi.isBraking).toBe(true);
      expect(fastCornerAi.speedMs).toBeLessThan(85);
    }
  });

  it('displays all 5 game modes and allows switching tracks', () => {
    render(<App />);
    const nav = screen.getByRole('navigation', { name: 'Main Menu' });

    fireEvent.click(within(nav).getByRole('button', { name: /^Play/i }));

    const modesGrid = screen.getByRole('region', { name: 'Game Modes' });

    expect(within(modesGrid).getByRole('button', { name: /Solo Racing/i })).toBeInTheDocument();
    expect(within(modesGrid).getByRole('button', { name: /Multiplayer/i })).toBeInTheDocument();
    expect(within(modesGrid).getByRole('button', { name: /Time Trial/i })).toBeInTheDocument();
    expect(within(modesGrid).getByRole('button', { name: /Drift Challenge/i })).toBeInTheDocument();
    expect(within(modesGrid).getByRole('button', { name: /Drag Racing/i })).toBeInTheDocument();

    fireEvent.click(within(modesGrid).getByRole('button', { name: /Drift Challenge/i }));
    expect(screen.getByRole('button', { name: /Launch Drift Challenge/i })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /City Track/i })).not.toBeInTheDocument();

    const alpineTrack = screen.getByRole('button', { name: /Priyam Grand Tour/i });
    fireEvent.click(alpineTrack);
    expect(useGameStore.getState().selectedTrackId).toBe('alpine-grand-tour');

  });

  it('renders Events, Leaderboards, and Settings screens with interactive controls', async () => {
    render(<App />);
    const nav = screen.getByRole('navigation', { name: 'Main Menu' });

    fireEvent.click(within(nav).getByRole('button', { name: /^Events/i }));
    expect(screen.getByText(/Seasonal Street Series/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Menu/i }));
    fireEvent.click(
      within(screen.getByRole('navigation', { name: 'Main Menu' })).getByRole('button', {
        name: /^Leaderboards/i,
      })
    );
    expect(screen.getByText(/Street Leaderboards/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Menu/i }));
    fireEvent.click(
      within(screen.getByRole('navigation', { name: 'Main Menu' })).getByRole('button', {
        name: /^Settings/i,
      })
    );
    expect(screen.getByText(/Graphics Quality/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/Sound Volume/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/Music Volume/i)).toBeInTheDocument();
    expect(screen.getByText(/Control Settings/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Low/i }));
    expect(useGameStore.getState().settings.graphicsQuality).toBe('low');

    fireEvent.click(screen.getByRole('button', { name: /Menu/i }));
    fireEvent.click(
      within(screen.getByRole('navigation', { name: 'Main Menu' })).getByRole('button', {
        name: /^Multiplayer/i,
      })
    );
    expect((await screen.findAllByText(/Create Private Room/i)).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/Join via Room Code/i).length).toBeGreaterThan(0);
  });

  it('supports garage visual/performance purchases and blocks unaffordable items', () => {
    const store = useGameStore.getState();
    const carId = VEHICLE_CATALOG[0].id;
    useGameStore.setState({ credits: 10000 });

    const boughtChrome = store.purchaseOrEquipCosmetic(carId, 'finish:chrome', 6500, {
      paintFinish: 'chrome',
    });
    expect(boughtChrome).toBe(true);
    expect(useGameStore.getState().credits).toBe(3500);
    expect(useGameStore.getState().customizationsByCar[carId].paintFinish).toBe('chrome');

    const boughtUpgrade = store.purchaseOrSetUpgrade(carId, 'engine', 2);
    expect(boughtUpgrade).toBe(false);
    expect(useGameStore.getState().credits).toBe(3500);
    expect(useGameStore.getState().customizationsByCar[carId].upgrades.engine).toBe(0);

    const unlockedCar = store.unlockCar('volt-x', 145000);
    expect(unlockedCar).toBe(false);
    expect(useGameStore.getState().unlockedCarIds).not.toContain('volt-x');

    render(<App />);
    fireEvent.click(
      within(screen.getByRole('navigation', { name: 'Main Menu' })).getByRole('button', {
        name: /^Garage/i,
      })
    );
    fireEvent.click(screen.getByRole('button', { name: /Customize/i }));
    const plateInput = screen.getByLabelText(/Custom Number Plate/i);
    fireEvent.change(plateInput, { target: { value: 'OIST-99' } });
    expect(useGameStore.getState().customizationsByCar[carId].plateText).toBe('OIST-99');

    fireEvent.click(screen.getByRole('button', { name: /Performance/i }));
    expect(screen.getByText(/6-Point Performance Tuning/i)).toBeInTheDocument();
  });

  it('renders Account Login/Register and authenticated Profile, Daily Rewards & Leaderboards', async () => {
    render(<App />);

    // Open Account screen from TopHudBar
    fireEvent.click(screen.getByRole('button', { name: /Sign In \/ Profile/i }));
    expect(await screen.findByText(/OIST Driver Account/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Login$/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Register$/i })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /^Register$/i }));
    expect(screen.getByLabelText(/Unique Username/i)).toBeInTheDocument();

    // Simulate authenticated profile state and verify Profile, Daily Rewards, Achievements & Friends
    act(() => {
      useGameStore.setState({
        authUserId: 'user-123',
        authEmail: 'racer@oistracers.com',
        driverName: 'Kaito_VR',
        driverLevel: 5,
        driverXp: 2150,
        credits: 140000,
        achievements: [
          {
            id: 'first_race',
            title: 'Street Debut',
            description: 'Complete your first sanctioned race.',
            reward_credits: 5000,
            reward_xp: 300,
            unlocked: true,
          },
        ],
      });
    });

    expect(screen.getByText(/Daily Login Rewards/i)).toBeInTheDocument();
    expect(screen.getByText(/Street Debut/i)).toBeInTheDocument();
    expect(screen.getByText(/Crew & Friends/i)).toBeInTheDocument();
    expect(screen.getByText(/Recent Sanctioned Race History/i)).toBeInTheDocument();
  });

  it('hides lobby TopHudBar elements during active race-preview and restores them on exit', async () => {
    act(() => {
      useGameStore.setState({ authUserId: null, driverName: 'OIST_Racer_01' });
    });
    render(<App />);

    // Lobby HUD elements are visible on Main Menu
    expect(screen.getByText(/Active Ride/i)).toBeInTheDocument();
    expect(screen.getByTitle(/Toggle Ambient Showroom Synth/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Sign In \/ Profile/i })).toBeInTheDocument();

    // Enter active race
    act(() => {
      useGameStore.getState().navigate('race-preview');
    });

    // Wait for lazy RacePreviewScreen to render racing HUD
    expect(await screen.findByRole('button', { name: /Cam:/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Restart \(R\)/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Pause/i })).toBeInTheDocument();

    // Lobby-only TopHudBar elements must be completely unmounted
    expect(screen.queryByText(/Active Ride/i)).toBeNull();
    expect(screen.queryByTitle(/Toggle Ambient Showroom Synth/i)).toBeNull();
    expect(screen.queryByRole('button', { name: /Sign In \/ Profile/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Menu$/i })).toBeNull();

    // Exit race back to Main Menu
    act(() => {
      useGameStore.getState().navigate('menu');
    });

    expect(screen.getByText(/Active Ride/i)).toBeInTheDocument();
    expect(screen.getByTitle(/Toggle Ambient Showroom Synth/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Sign In \/ Profile/i })).toBeInTheDocument();
  });
});
