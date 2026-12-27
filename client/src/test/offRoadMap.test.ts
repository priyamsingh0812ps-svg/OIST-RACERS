import { describe, expect, it } from 'vitest';
import { TRACK_CATALOG, getServerTrackData } from '@oist-racers/shared';
import { OFF_ROADING, findNearestTrackPoint, getTrackDataset } from '../maps/harborCircuitData';
import { createAiGridRoster, stepAiRacer } from '../engine/aiDriver';
import { getRaceModeRule, getStartingGridSlot, stepRaceModeState } from '../engine/raceModes';

describe('OFF ROADING integration', () => {
  const dataset = getTrackDataset('off-roading');

  it('is selectable and publishes the same seven route gates to client and server', () => {
    expect(TRACK_CATALOG.some((track) => track.id === 'off-roading' && track.name === 'OFF ROADING')).toBe(true);
    expect(dataset).toBe(OFF_ROADING);
    expect(dataset.checkpoints).toHaveLength(7); // start/finish plus six ordered gates

    const server = getServerTrackData('off-roading');
    expect(server.checkpoints).toHaveLength(dataset.checkpoints.length);
    for (let i = 0; i < dataset.checkpoints.length; i++) {
      expect(server.checkpoints[i].x, `server checkpoint ${i}`).toBeCloseTo(dataset.checkpoints[i].position.x, 3);
      expect(server.checkpoints[i].z, `server checkpoint ${i}`).toBeCloseTo(dataset.checkpoints[i].position.z, 3);
    }
  });

  it('places all six racers together on the westbound upper asphalt straight', () => {
    expect(dataset.totalLengthMeters).toBe(5000);
    expect(TRACK_CATALOG.find((track) => track.id === 'off-roading')?.lengthKm).toBe(5);
    const slots = Array.from({ length: 6 }, (_, slot) => getStartingGridSlot(slot, 'solo', dataset));
    for (const [slot, start] of slots.entries()) {
      const nearest = findNearestTrackPoint(start.position[0], start.position[2], dataset);
      expect(Math.abs(nearest.signedLateral), `slot ${slot} lateral`).toBeLessThan(4.1);
      expect(Math.cos(start.yaw - nearest.sample.yaw), `slot ${slot} heading`).toBeGreaterThan(0.99);
      // The GLB's main asphalt at the start is x≈20–50, z≈316–326 in raw
      // model units; the former z≈339 placement landed on the green side strip.
      const rawX = start.position[0] / dataset.worldScale;
      const rawZ = start.position[2] / dataset.worldScale;
      expect(rawX, `slot ${slot} GLB x`).toBeGreaterThan(20);
      expect(rawX, `slot ${slot} GLB x`).toBeLessThan(51);
      expect(rawZ, `slot ${slot} GLB z`).toBeGreaterThan(314);
      expect(rawZ, `slot ${slot} GLB z`).toBeLessThan(326);
    }

    // Three two-car rows, spaced by roughly 12 m and safely inside the asphalt.
    expect(Math.hypot(slots[0].position[0] - slots[1].position[0], slots[0].position[2] - slots[1].position[2])).toBeCloseTo(7.2, 0);
    for (const [front, rear] of [[0, 2], [2, 4]] as const) {
      const spacing = Math.hypot(slots[front].position[0] - slots[rear].position[0], slots[front].position[2] - slots[rear].position[2]);
      expect(spacing, `row ${rear / 2} spacing`).toBeGreaterThan(10);
      expect(spacing).toBeLessThan(14);
    }

    const aiGrid = createAiGridRoster(5, 'solo', dataset);
    expect(aiGrid).toHaveLength(5);
    for (const [idx, rival] of aiGrid.entries()) {
      expect(rival.x).toBeCloseTo(slots[idx].position[0], 5);
      expect(rival.z).toBeCloseTo(slots[idx].position[2], 5);
    }
    // The local player occupies the sixth box used by solo circuit mode.
    const playerStart = getStartingGridSlot(5, 'solo', dataset);
    expect(playerStart.position).toEqual(slots[5].position);
  });

  it('requires all six gates before detecting a lap finish', () => {
    const state = getRaceModeRule('solo').createInitialState({
      selectedLaps: 1,
      savedBestLapMs: null,
      dataset,
    });
    state.phase = 'racing';
    state.currentLapMs = 6001;
    state.raceTimeMs = 6001;

    for (let index = 1; index < dataset.checkpoints.length; index++) {
      const cp = dataset.checkpoints[index];
      stepRaceModeState(state, 0.016, {
        x: cp.position.x,
        z: cp.position.z,
        speedMs: 30,
        isDrifting: false,
        hitWall: false,
        savedBestLapMs: null,
        dataset,
      });
      expect(state.nextCheckpoint).toBe((index + 1) % dataset.checkpoints.length);
    }

    const finish = dataset.checkpoints[0];
    const result = stepRaceModeState(state, 0.016, {
      x: finish.position.x,
      z: finish.position.z,
      speedMs: 30,
      isDrifting: false,
      hitWall: false,
      savedBestLapMs: null,
      dataset,
    });
    expect(result.justFinished).toBe(true);
    expect(state.phase).toBe('finished');
  });

  it('keeps AI progressing through the geometry-derived checkpoint sequence', () => {
    const ai = createAiGridRoster(1, 'solo', dataset)[0];
    for (let step = 0; step < 14_000 && !ai.finished; step++) {
      stepAiRacer(ai, 0.05, {
        dataset,
        difficulty: 'Pro',
        modeId: 'solo',
        totalLaps: 1,
        raceTimeMs: step * 50,
        obstacles: [],
      });
    }
    expect(ai.finished, `AI after simulation: ${JSON.stringify({ lap: ai.lap, nextCheckpoint: ai.nextCheckpoint, x: ai.x, z: ai.z, t: ai.splineT, speed: ai.speedMs, yaw: ai.yaw })}`).toBe(true);
    expect(ai.lap).toBe(1);
  });
});
