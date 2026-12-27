import { describe, expect, it } from 'vitest';
import {
  crossesCheckpointForward,
  isVerifiedRaceFinish,
  parseRaceSessionClaim,
  validateRaceMovement,
} from '../rooms/raceValidation.js';
import type { PlayerTransformPacket } from '@oist-racers/shared';

const transform = (patch: Partial<PlayerTransformPacket> = {}): PlayerTransformPacket => ({
  x: 0, y: 0, z: 0, yaw: 0, speedMs: 0, steerAngle: 0,
  isBraking: false, isBoosting: false, seq: 1,
  ...patch,
});

describe('race anti-cheat validation', () => {
  it('rejects teleportation beyond plausible travel for the elapsed time', () => {
    expect(validateRaceMovement({
      previous: transform(), next: transform({ x: 120, speedMs: 30 }),
      elapsedSeconds: 0.1, topSpeedKmh: 360, nearestRouteDistance: 0, checkRoute: true,
    })).toBe('teleport');
  });

  it('rejects impossible reported speed and acceleration', () => {
    expect(validateRaceMovement({
      previous: transform(), next: transform({ speedMs: 300 }),
      elapsedSeconds: 0.1, topSpeedKmh: 360, nearestRouteDistance: 0, checkRoute: true,
    })).toBe('speed');
    expect(validateRaceMovement({
      previous: transform(), next: transform({ speedMs: 55 }),
      elapsedSeconds: 0.1, topSpeedKmh: 360, nearestRouteDistance: 0, checkRoute: true,
    })).toBe('acceleration');
  });

  it('allows plausible movement inside the map route corridor', () => {
    expect(validateRaceMovement({
      previous: transform({ speedMs: 40 }), next: transform({ x: 4, speedMs: 42 }),
      elapsedSeconds: 0.1, topSpeedKmh: 360, nearestRouteDistance: 12, checkRoute: true,
    })).toBeNull();
  });

  it('only accepts the expected checkpoint crossed in the forward direction', () => {
    const samples = [
      { x: 0, z: 0, tx: 0, tz: 1, t: 0 },
      { x: 0, z: 1, tx: 0, tz: 1, t: 0.5 },
    ];
    const expected = { x: 0, z: 10 };
    const laterGate = { x: 0, z: 20 };
    expect(crossesCheckpointForward({ x: 0, z: 8 }, { x: 0, z: 12 }, expected, samples)).toBe(true);
    expect(crossesCheckpointForward({ x: 0, z: 12 }, { x: 0, z: 8 }, expected, samples)).toBe(false);
    // If the car skipped the expected gate and reaches the next gate, it cannot
    // be credited for the expected one merely by proximity to the route.
    expect(crossesCheckpointForward({ x: 0, z: 18 }, { x: 0, z: 22 }, expected, samples)).toBe(false);
    expect(crossesCheckpointForward({ x: 0, z: 18 }, { x: 0, z: 22 }, laterGate, samples)).toBe(true);
  });

  it('rejects forged, unfinished, DNF, or malformed finish claims', () => {
    const valid = {
      status: 'finished', participantUserId: 'user-1', requestingUserId: 'user-1',
      connectionStatus: 'finished', finishPosition: 1, finishTimeMs: 90000,
    };
    expect(isVerifiedRaceFinish(valid)).toBe(true);
    expect(isVerifiedRaceFinish({ ...valid, status: 'racing' })).toBe(false);
    expect(isVerifiedRaceFinish({ ...valid, participantUserId: 'user-2' })).toBe(false);
    expect(isVerifiedRaceFinish({ ...valid, connectionStatus: 'dnf' })).toBe(false);
    expect(isVerifiedRaceFinish({ ...valid, finishPosition: null })).toBe(false);
    expect(parseRaceSessionClaim({ sessionId: 'client-claimed-rank-1' })).toBeNull();
    expect(parseRaceSessionClaim({ sessionId: '98f0f363-7874-44df-9221-20223cc84d56' }))
      .toEqual({ sessionId: '98f0f363-7874-44df-9221-20223cc84d56' });
    expect(parseRaceSessionClaim({
      sessionId: '98f0f363-7874-44df-9221-20223cc84d56', position: 1,
      credits: 999999999, raceTimeMs: 2500, trackId: 'forged-track',
    })).toEqual({ sessionId: '98f0f363-7874-44df-9221-20223cc84d56' });
  });
});
