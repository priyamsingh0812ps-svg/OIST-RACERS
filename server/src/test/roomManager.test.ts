import { describe, expect, it, vi } from 'vitest';
import { getServerTrackData, VEHICLE_CATALOG } from '@oist-racers/shared';
import { computeAuthoritativeRaceRewards } from '../db/supabaseAdmin.js';
import { RoomManager } from '../rooms/RoomManager.js';

function makeManager() {
  const callbacks = {
    onRoomUpdated: vi.fn(),
    onCountdownTick: vi.fn(),
    onSnapshots: vi.fn(),
    onRaceFinished: vi.fn(),
    onSessionLifecycle: vi.fn(),
  };
  return { manager: new RoomManager(callbacks), callbacks };
}

describe('RoomManager Authoritative Multiplayer Server', () => {
  const defaultCar = VEHICLE_CATALOG[0];

  it('rejects removed cars from room and vehicle selection payloads', () => {
    const { manager } = makeManager();
    expect(manager.createPrivateRoom('sock-old', {
      roomName: 'Legacy Car',
      playerName: 'OldRacer',
      carId: 'apex-gtr',
      customization: defaultCar.defaultCustomization,
    }).ok).toBe(false);

    const host = manager.createPrivateRoom('sock-host', {
      roomName: 'Super Car Only',
      playerName: 'Host',
      carId: defaultCar.id,
      customization: defaultCar.defaultCustomization,
    });
    expect(host.ok).toBe(true);
    expect(manager.updatePlayerVehicle('sock-host', 'apex-gtr', defaultCar.defaultCustomization).ok)
      .toBe(false);
  });

  it('creates private rooms with unique codes, joins 2-8 players, and enforces host permissions', () => {
    const { manager } = makeManager();

    const hostAck = manager.createPrivateRoom('sock-host', {
      roomName: 'Night Crew',
      playerName: 'HostOne',
      carId: defaultCar.id,
      customization: defaultCar.defaultCustomization,
      maxPlayers: 2,
    });
    expect(hostAck.ok).toBe(true);
    if (!hostAck.ok) return;
    expect(hostAck.room.roomCode).toHaveLength(6);

    // Cannot start solo (needs >= 2)
    expect(manager.startRace('sock-host').ok).toBe(false);

    // Join 2nd player
    const joinAck = manager.joinPrivateRoom('sock-p2', {
      roomCode: hostAck.room.roomCode,
      playerName: 'RacerTwo',
      carId: defaultCar.id,
      customization: defaultCar.defaultCustomization,
    });
    expect(joinAck.ok).toBe(true);

    // Room is now full (max 2)
    const fullAck = manager.joinPrivateRoom('sock-p3', {
      roomCode: hostAck.room.roomCode,
      playerName: 'RacerThree',
      carId: defaultCar.id,
      customization: defaultCar.defaultCustomization,
    });
    expect(fullAck.ok).toBe(false);

    // Non-host cannot change settings or start race
    expect(manager.updateRoomSettings('sock-p2', { laps: 4 }).ok).toBe(false);
    expect(manager.startRace('sock-p2').ok).toBe(false);

    // Host updates settings
    expect(manager.updateRoomSettings('sock-host', { laps: 1, trackId: 'harbor-circuit' }).ok).toBe(
      true
    );
    expect(manager.updateRoomSettings('sock-host', { trackId: 'alpine-grand-tour' }).ok).toBe(true);
    expect(manager.getPublicRoom(hostAck.room.roomCode)?.settings.trackId).toBe('alpine-grand-tour');

    // Host cannot start until P2 is ready
    expect(manager.startRace('sock-host').ok).toBe(false);

    // P2 toggles ready -> Host starts race
    expect(manager.toggleReady('sock-p2', true).ok).toBe(true);
    expect(manager.startRace('sock-host').ok).toBe(true);
  });

  it('uses the verified account name and requires the same identity on reconnect', () => {
    const { manager } = makeManager();
    const ack = manager.createPrivateRoom('account-socket', {
      roomName: 'Identity Test',
      playerName: 'SpoofedClientName',
      carId: defaultCar.id,
      customization: defaultCar.defaultCustomization,
    }, { userId: 'verified-account-id', displayName: 'VerifiedName' });
    if (!ack.ok) throw new Error('Failed to create room');

    expect(ack.room.players[0].name).toBe('VerifiedName');
    manager.handleDisconnect('account-socket');

    expect(manager.reconnectPlayer('other-account-socket', {
      roomCode: ack.room.roomCode,
      playerId: ack.playerId,
      reconnectToken: ack.reconnectToken,
    }, { userId: 'different-account-id', displayName: 'OtherName' }).ok).toBe(false);

    expect(manager.reconnectPlayer('same-account-socket', {
      roomCode: ack.room.roomCode,
      playerId: ack.playerId,
      reconnectToken: ack.reconnectToken,
    }, { userId: 'verified-account-id', displayName: 'VerifiedName' }).ok).toBe(true);
  });

  it('issues session IDs and persists join, disconnect, reconnect, leave, and reset lifecycle events', () => {
    const { manager, callbacks } = makeManager();
    const host = manager.createPrivateRoom('host-socket', {
      roomName: 'Lifecycle Test',
      playerName: 'Host',
      carId: defaultCar.id,
      customization: defaultCar.defaultCustomization,
    });
    if (!host.ok) throw new Error('Failed to create room');
    expect(host.room.sessionId).toMatch(/^[0-9a-f-]{36}$/i);
    expect(callbacks.onSessionLifecycle).toHaveBeenCalledWith(expect.objectContaining({
      type: 'session_created',
      session: expect.objectContaining({ sessionId: host.room.sessionId, phase: 'lobby' }),
    }));

    const joined = manager.joinPrivateRoom('guest-socket', {
      roomCode: host.room.roomCode,
      playerName: 'Guest',
      carId: defaultCar.id,
      customization: defaultCar.defaultCustomization,
    });
    if (!joined.ok) throw new Error('Failed to join room');
    expect(callbacks.onSessionLifecycle).toHaveBeenCalledWith(expect.objectContaining({
      type: 'player_joined', sessionId: host.room.sessionId,
    }));

    manager.handleDisconnect('guest-socket');
    expect(callbacks.onSessionLifecycle).toHaveBeenCalledWith(expect.objectContaining({
      type: 'player_status', sessionId: host.room.sessionId,
      playerId: joined.playerId, status: 'disconnected',
    }));

    expect(manager.reconnectPlayer('guest-socket-reconnected', {
      roomCode: host.room.roomCode,
      playerId: joined.playerId,
      reconnectToken: joined.reconnectToken,
    }).ok).toBe(true);
    expect(callbacks.onSessionLifecycle).toHaveBeenCalledWith(expect.objectContaining({
      type: 'player_status', sessionId: host.room.sessionId,
      playerId: joined.playerId, status: 'connected',
    }));

    manager.leaveBySocket('guest-socket-reconnected');
    expect(callbacks.onSessionLifecycle).toHaveBeenCalledWith(expect.objectContaining({
      type: 'player_status', sessionId: host.room.sessionId,
      playerId: joined.playerId, status: 'left',
    }));

    manager.returnToLobby('host-socket');
    const reset = manager.getPublicRoom(host.room.roomCode);
    expect(reset?.sessionId).toBeTruthy();
    expect(reset?.sessionId).not.toBe(host.room.sessionId);
    expect(callbacks.onSessionLifecycle).toHaveBeenCalledWith(expect.objectContaining({
      type: 'session_created', session: expect.objectContaining({ sessionId: reset?.sessionId }),
    }));
  });

  it('validates checkpoints server-side, prevents teleporting, and handles disconnect/reconnect', () => {
    vi.useFakeTimers();
    const { manager, callbacks } = makeManager();

    const hostAck = manager.createPrivateRoom('sock-1', {
      roomName: 'Test Race',
      playerName: 'P1',
      carId: defaultCar.id,
      customization: defaultCar.defaultCustomization,
      maxPlayers: 4,
    });
    if (!hostAck.ok) throw new Error('Failed to create room');
    const code = hostAck.room.roomCode;

    const p2Ack = manager.joinPrivateRoom('sock-2', {
      roomCode: code,
      playerName: 'P2',
      carId: defaultCar.id,
      customization: defaultCar.defaultCustomization,
    });
    if (!p2Ack.ok) throw new Error('Failed to join room');

    manager.updateRoomSettings('sock-1', { laps: 1 });
    manager.toggleReady('sock-2', true);
    manager.startRace('sock-1');
    expect(callbacks.onSessionLifecycle).toHaveBeenCalledWith(expect.objectContaining({
      type: 'session_phase', phase: 'countdown',
    }));

    // Advance 3 seconds of countdown -> GO!
    vi.advanceTimersByTime(3100);
    expect(manager.getPublicRoom(code)?.phase).toBe('racing');
    expect(callbacks.onSessionLifecycle).toHaveBeenCalledWith(expect.objectContaining({
      type: 'session_phase', phase: 'racing',
    }));

    // Disconnect & reconnect P2 mid-race
    manager.handleDisconnect('sock-2');
    expect(manager.getPublicRoom(code)?.players[1].connected).toBe(false);

    const reconAck = manager.reconnectPlayer('sock-2-new', {
      roomCode: code,
      playerId: p2Ack.playerId,
      reconnectToken: p2Ack.reconnectToken,
    });
    expect(reconAck.ok).toBe(true);
    expect(manager.getPublicRoom(code)?.players[1].connected).toBe(true);

    // Anti-cheat: direct teleport to finish line without intermediate steps is rejected
    const track = getServerTrackData('harbor-circuit');
    manager.handlePlayerTransform('sock-1', {
      x: track.checkpoints[0].x,
      y: 0.12,
      z: track.checkpoints[0].z,
      yaw: 0,
      speedMs: 50,
      steerAngle: 0,
      isBraking: false,
      isBoosting: false,
      seq: 1,
    });
    expect(manager.getPublicRoom(code)?.players[0].finished).toBe(false);

    // Legitimately drive P1 & P2 through samples/checkpoints to finish
    vi.advanceTimersByTime(6000);
    let seq = 2;
    const driveCar = (socketId: string) => {
      for (let i = 0; i < track.samples.length; i += 2) {
        vi.advanceTimersByTime(150);
        const s = track.samples[i];
        manager.handlePlayerTransform(socketId, {
          x: s.x,
          y: 0.12,
          z: s.z,
          yaw: Math.atan2(s.tx, s.tz),
          speedMs: 70,
          steerAngle: 0,
          isBraking: false,
          isBoosting: false,
          seq: seq++,
        });
      }
      // Cross finish checkpoint 0 after clearing 1..7
      vi.advanceTimersByTime(150);
      manager.handlePlayerTransform(socketId, {
        x: track.checkpoints[0].x,
        y: 0.12,
        z: track.checkpoints[0].z,
        yaw: 0,
        speedMs: 70,
        steerAngle: 0,
        isBraking: false,
        isBoosting: false,
        seq: seq++,
      });
    };

    driveCar('sock-1');
    driveCar('sock-2-new');

    expect(manager.getPublicRoom(code)?.phase).toBe('finished');
    expect(callbacks.onRaceFinished).toHaveBeenCalledTimes(1);
    expect(callbacks.onSessionLifecycle).toHaveBeenCalledWith(expect.objectContaining({
      type: 'session_finished',
    }));
    vi.useRealTimers();
  });

  it('computes authoritative race rewards server-side across modes', () => {
    const soloWin = computeAuthoritativeRaceRewards({
      modeId: 'solo',
      position: 1,
      totalRacers: 6,
      driftScore: 0,
      isMultiplayer: false,
    });
    const soloLoss = computeAuthoritativeRaceRewards({
      modeId: 'solo',
      position: 4,
      totalRacers: 6,
      driftScore: 0,
      isMultiplayer: false,
    });
    const mpWin = computeAuthoritativeRaceRewards({
      modeId: 'solo',
      position: 1,
      totalRacers: 6,
      driftScore: 0,
      isMultiplayer: true,
    });

    expect(soloWin.credits).toBeGreaterThan(soloLoss.credits);
    expect(soloWin.xp).toBeGreaterThan(soloLoss.xp);
    expect(mpWin.credits).toBeGreaterThan(soloWin.credits);
    expect(soloWin).toEqual({ credits: 22200, xp: 1860 });
    expect(soloLoss).toEqual({ credits: 9324, xp: 781 });
    expect(mpWin).toEqual({ credits: 29970, xp: 2511 });

    const dragWin = computeAuthoritativeRaceRewards({
      modeId: 'drag',
      position: 1,
      totalRacers: 2,
      driftScore: 0,
      isMultiplayer: false,
    });
    expect(dragWin.credits).toBe(22000);
    expect(dragWin.xp).toBe(1600);
  });
});
