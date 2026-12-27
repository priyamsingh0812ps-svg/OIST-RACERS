import { useEffect, useState } from 'react';
import {
  Car,
  CheckCircle2,
  Copy,
  Crown,
  LogOut,
  Play,
  Plus,
  RefreshCw,
  ShieldCheck,
  Users,
  Wifi,
  WifiOff,
} from 'lucide-react';
import {
  TRACK_CATALOG,
  VEHICLE_CATALOG,
  type MultiplayerRoomSettings,
  type RoomPublicState,
} from '@oist-racers/shared';
import { audioEngine } from '../engine/audioEngine';
import { multiplayerClient } from '../network/multiplayerClient';
import { useGameStore } from '../state/useGameStore';

export function MultiplayerLobbyScreen() {
  const driverName = useGameStore((s) => s.driverName);
  const selectedCarId = useGameStore((s) => s.selectedCarId);
  const customizationsByCar = useGameStore((s) => s.customizationsByCar);
  const settings = useGameStore((s) => s.settings);

  const setDriverName = useGameStore((s) => s.setDriverName);
  const navigate = useGameStore((s) => s.navigate);
  const showToast = useGameStore((s) => s.showToast);
  const startMultiplayerSession = useGameStore((s) => s.startMultiplayerSession);

  const [connected, setConnected] = useState(multiplayerClient.connected);
  const [room, setRoom] = useState<RoomPublicState | null>(multiplayerClient.room);
  const [roomNameInput, setRoomNameInput] = useState('OIST Midnight Private Room');
  const [maxPlayersInput, setMaxPlayersInput] = useState(6);
  const [joinCodeInput, setJoinCodeInput] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const activeCar = VEHICLE_CATALOG.find((c) => c.id === selectedCarId) ?? VEHICLE_CATALOG[0];
  const activeCustom = customizationsByCar[activeCar.id] ?? activeCar.defaultCustomization;

  useEffect(() => {
    multiplayerClient.setCallbacks({
      onConnectionChange: (isConn) => setConnected(isConn),
      onRoomState: (nextRoom) => {
        setRoom(nextRoom);
        if (nextRoom.phase === 'countdown' || nextRoom.phase === 'racing') {
          startMultiplayerSession(nextRoom);
        }
      },
      onCountdown: (tick, phase) => {
        if (multiplayerClient.room) {
          startMultiplayerSession({
            ...multiplayerClient.room,
            phase,
            countdownTick: tick,
          });
        }
      },
      onError: (msg) => {
        setErrorMsg(msg);
        showToast(msg);
      },
    });
    multiplayerClient.connect();
  }, [showToast, startMultiplayerSession]);

  // Sync active Garage vehicle if player already sits in a lobby
  useEffect(() => {
    if (room && room.phase === 'lobby') {
      void multiplayerClient.updateVehicle(activeCar.id, activeCustom);
    }
  }, [activeCar.id, activeCustom, room]);

  const clickSfx = (pitch = 640) =>
    audioEngine.playUiClick(settings.masterVolume, settings.sfxVolume, pitch);

  const handleCreateRoom = async () => {
    clickSfx(700);
    setBusy(true);
    setErrorMsg(null);
    const res = await multiplayerClient.createPrivateRoom({
      roomName: roomNameInput,
      playerName: driverName,
      carId: activeCar.id,
      customization: activeCustom,
      maxPlayers: maxPlayersInput,
    });
    setBusy(false);
    if (res.ok) {
      setRoom(res.room);
      showToast(`Private Room ${res.room.roomCode} created!`);
    } else {
      setErrorMsg(res.error);
    }
  };

  const handleJoinRoom = async () => {
    if (!joinCodeInput.trim()) {
      setErrorMsg('Enter a 6-character room code.');
      return;
    }
    clickSfx(700);
    setBusy(true);
    setErrorMsg(null);
    const res = await multiplayerClient.joinPrivateRoom({
      roomCode: joinCodeInput.trim().toUpperCase(),
      playerName: driverName,
      carId: activeCar.id,
      customization: activeCustom,
    });
    setBusy(false);
    if (res.ok) {
      setRoom(res.room);
      showToast(`Joined Room ${res.room.roomCode}!`);
    } else {
      setErrorMsg(res.error);
    }
  };

  const handleCopyCode = () => {
    if (!room) return;
    clickSfx(720);
    if (navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(room.roomCode);
    }
    showToast(`Copied Room Code: ${room.roomCode}`);
  };

  const me = room?.players.find((p) => p.playerId === multiplayerClient.playerId);
  const isHost = Boolean(me?.isHost);
  const connectedCount = room?.players.filter((p) => p.connected).length ?? 0;
  const allReady =
    room?.players
      .filter((p) => p.connected && !p.isHost)
      .every((p) => p.ready) ?? false;
  const canStart = isHost && connectedCount >= 2 && allReady;

  return (
    <div className="animate-screen-in relative z-10 mx-auto max-w-6xl space-y-5 px-5 pb-10 md:px-8">
      {/* Connection & Profile Bar */}
      <div className="glass-panel flex flex-wrap items-center justify-between gap-4 rounded-2xl p-4">
        <div className="flex items-center gap-3">
          <div
            className={`flex items-center gap-2 rounded-full border px-3 py-1 font-tech text-xs font-bold uppercase tracking-wider ${
              connected
                ? 'border-emerald-400/40 bg-emerald-500/15 text-emerald-300'
                : 'border-rose-400/40 bg-rose-500/15 text-rose-300'
            }`}
          >
            {connected ? <Wifi className="h-3.5 w-3.5" /> : <WifiOff className="h-3.5 w-3.5" />}
            {connected ? 'Server Online' : 'Connecting to Server...'}
          </div>
          <span className="font-tech text-xs uppercase tracking-wider text-slate-400">
            Authoritative Private Rooms (2–8 Racers)
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <label className="flex items-center gap-2 text-xs">
            <span className="font-tech uppercase tracking-wider text-slate-400">Driver Name</span>
            <input
              type="text"
              maxLength={20}
              disabled={Boolean(room)}
              value={driverName}
              onChange={(e) => setDriverName(e.target.value)}
              className="w-40 rounded-lg border border-slate-700 bg-slate-950/80 px-2.5 py-1.5 text-xs font-semibold text-white outline-none focus:border-cyan-400 disabled:opacity-60"
            />
          </label>

          <button
            type="button"
            onClick={() => {
              clickSfx(600);
              navigate('garage');
            }}
            className="flex items-center gap-1.5 rounded-lg border border-cyan-400/40 bg-cyan-500/10 px-3 py-1.5 font-tech text-xs font-bold uppercase text-cyan-300 hover:bg-cyan-500/20"
          >
            <Car className="h-3.5 w-3.5" />
            {activeCar.name}
          </button>
        </div>
      </div>

      {errorMsg && (
        <div
          role="alert"
          className="rounded-xl border border-rose-500/50 bg-rose-500/15 px-4 py-2.5 font-tech text-xs font-bold uppercase tracking-wider text-rose-200"
        >
          {errorMsg}
        </div>
      )}

      {/* Not in a Room: Create Private Room OR Join by Code */}
      {!room ? (
        <div className="grid gap-5 md:grid-cols-2">
          <section className="glass-panel-bright rounded-2xl p-6 space-y-4">
            <div className="flex items-center gap-2.5">
              <Plus className="h-5 w-5 text-cyan-400" />
              <h2 className="font-display text-lg font-black uppercase text-white">
                Create Private Room
              </h2>
            </div>
            <p className="text-xs text-slate-300">
              Host a private lobby with a unique 6-character code, configure track & laps, and
              control when the race starts.
            </p>

            <label className="block space-y-1">
              <span className="font-tech text-xs uppercase tracking-wider text-slate-300">
                Room Name
              </span>
              <input
                type="text"
                value={roomNameInput}
                onChange={(e) => setRoomNameInput(e.target.value)}
                className="w-full rounded-lg border border-slate-700 bg-slate-950/80 px-3 py-2 text-sm text-white outline-none focus:border-cyan-400"
              />
            </label>

            <label className="block space-y-1">
              <span className="font-tech text-xs uppercase tracking-wider text-slate-300">
                Max Players (2–8)
              </span>
              <select
                value={maxPlayersInput}
                onChange={(e) => setMaxPlayersInput(Number(e.target.value))}
                className="w-full rounded-lg border border-slate-700 bg-slate-950/80 px-3 py-2 text-sm text-white outline-none focus:border-cyan-400"
              >
                {[2, 4, 6, 8].map((n) => (
                  <option key={n} value={n}>
                    {n} Players
                  </option>
                ))}
              </select>
            </label>

            <button
              type="button"
              disabled={!connected || busy}
              onClick={handleCreateRoom}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-cyan-400 to-blue-500 py-3 font-display text-xs font-black uppercase tracking-wider text-slate-950 transition hover:brightness-110 disabled:opacity-50"
            >
              <Plus className="h-4 w-4" />
              Create Private Room
            </button>
          </section>

          <section className="glass-panel rounded-2xl p-6 flex flex-col justify-between space-y-4">
            <div className="space-y-4">
              <div className="flex items-center gap-2.5">
                <Users className="h-5 w-5 text-pink-400" />
                <h2 className="font-display text-lg font-black uppercase text-white">
                  Join via Room Code
                </h2>
              </div>
              <p className="text-xs text-slate-300">
                Enter the 6-character code shared by your room host to take a spot on the starting
                grid.
              </p>

              <label className="block space-y-1">
                <span className="font-tech text-xs uppercase tracking-wider text-slate-300">
                  Private Room Code
                </span>
                <input
                  type="text"
                  placeholder="e.g. K7M9P2"
                  maxLength={8}
                  value={joinCodeInput}
                  onChange={(e) => setJoinCodeInput(e.target.value.toUpperCase())}
                  className="w-full rounded-lg border border-slate-700 bg-slate-950/80 px-3 py-2.5 font-display text-lg font-black uppercase tracking-[0.25em] text-cyan-300 outline-none focus:border-pink-400"
                />
              </label>
            </div>

            <button
              type="button"
              disabled={!connected || busy}
              onClick={handleJoinRoom}
              className="flex w-full items-center justify-center gap-2 rounded-xl border border-pink-400/60 bg-pink-500/20 py-3 font-display text-xs font-black uppercase tracking-wider text-pink-100 transition hover:bg-pink-500/30 disabled:opacity-50"
            >
              <ShieldCheck className="h-4 w-4" />
              Join Private Room
            </button>
          </section>
        </div>
      ) : (
        /* Inside Active Private Lobby */
        <div className="grid gap-5 lg:grid-cols-12">
          {/* Player Roster */}
          <section className="glass-panel rounded-2xl p-5 lg:col-span-7 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-700/70 pb-3">
              <div>
                <div className="font-tech text-xs uppercase tracking-widest text-cyan-300">
                  Private Lobby • {room.players.length} / {room.settings.maxPlayers} Racers
                </div>
                <h2 className="font-display text-xl font-black uppercase text-white">
                  {room.roomName}
                </h2>
              </div>

              <div className="flex items-center gap-2">
                <div className="rounded-lg border border-cyan-400/40 bg-cyan-500/15 px-3 py-1.5 text-center">
                  <div className="font-tech text-[10px] uppercase tracking-wider text-cyan-300">
                    Room Code
                  </div>
                  <div
                    data-testid="lobby-room-code"
                    className="font-display text-base font-black tracking-[0.2em] text-white"
                  >
                    {room.roomCode}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleCopyCode}
                  className="rounded-lg border border-slate-700 bg-slate-900 p-2.5 text-slate-200 hover:border-cyan-400"
                  title="Copy Room Code"
                >
                  <Copy className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="space-y-2.5">
              {room.players.map((p) => {
                const carSpec = VEHICLE_CATALOG.find((c) => c.id === p.carId) ?? VEHICLE_CATALOG[0];
                const isSelf = p.playerId === multiplayerClient.playerId;
                return (
                  <div
                    key={p.playerId}
                    className={`flex items-center justify-between rounded-xl border px-4 py-3 ${
                      isSelf
                        ? 'border-cyan-400/60 bg-cyan-500/10'
                        : 'border-slate-700/70 bg-slate-900/70'
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-800 font-display text-xs font-black text-cyan-300">
                        P{p.gridSlot + 1}
                      </span>
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-display text-sm font-bold text-white">
                            {p.name}
                          </span>
                          {p.isHost && (
                            <span className="inline-flex items-center gap-1 rounded bg-amber-400/20 px-1.5 py-0.5 font-tech text-[10px] font-bold uppercase text-amber-300">
                              <Crown className="h-3 w-3" />
                              Host
                            </span>
                          )}
                          {!p.connected && (
                            <span className="rounded bg-rose-500/25 px-1.5 py-0.5 font-tech text-[10px] font-bold uppercase text-rose-300">
                              Reconnecting...
                            </span>
                          )}
                        </div>
                        <div className="font-tech text-xs text-slate-300">
                          {carSpec.name} ({carSpec.vehicleClass})
                        </div>
                      </div>
                    </div>

                    <div>
                      {p.isHost ? (
                        <span className="rounded-full bg-cyan-500/20 px-3 py-1 font-tech text-xs font-bold uppercase text-cyan-300">
                          Host Ready
                        </span>
                      ) : p.ready ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/20 px-3 py-1 font-tech text-xs font-bold uppercase text-emerald-300">
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          Ready
                        </span>
                      ) : (
                        <span className="rounded-full bg-slate-800 px-3 py-1 font-tech text-xs font-bold uppercase text-slate-400">
                          Not Ready
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Host Race Settings & Controls */}
          <section className="glass-panel-bright flex flex-col justify-between rounded-2xl p-5 lg:col-span-5 space-y-5">
            <div className="space-y-4">
              <div className="flex items-center justify-between border-b border-slate-700/70 pb-3">
                <h3 className="font-display text-base font-black uppercase text-white">
                  Race Settings
                </h3>
                <span className="font-tech text-[11px] uppercase tracking-wider text-slate-400">
                  {isHost ? 'Host Controls Active' : 'Controlled by Host'}
                </span>
              </div>

              <label className="block space-y-1">
                <span className="font-tech text-xs uppercase tracking-wider text-slate-300">
                  Circuit
                </span>
                <select
                  disabled={!isHost}
                  value={room.settings.trackId}
                  onChange={(e) => {
                    clickSfx(620);
                    void multiplayerClient.updateSettings({ trackId: e.target.value });
                  }}
                  className="w-full rounded-lg border border-slate-700 bg-slate-950/80 px-3 py-2 text-sm text-white outline-none disabled:opacity-65"
                >
                  {TRACK_CATALOG.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </select>
              </label>

              <div className="grid grid-cols-2 gap-3">
                <label className="block space-y-1">
                  <span className="font-tech text-xs uppercase tracking-wider text-slate-300">
                    Race Format
                  </span>
                  <select
                    disabled={!isHost}
                    value={room.settings.modeId}
                    onChange={(e) => {
                      clickSfx(620);
                      void multiplayerClient.updateSettings({
                        modeId: e.target.value as MultiplayerRoomSettings['modeId'],
                      });
                    }}
                    className="w-full rounded-lg border border-slate-700 bg-slate-950/80 px-3 py-2 text-sm text-white outline-none disabled:opacity-65"
                  >
                    <option value="solo">Circuit Racing</option>
                    <option value="drag">Drag Racing</option>
                  </select>
                </label>

                <label className="block space-y-1">
                  <span className="font-tech text-xs uppercase tracking-wider text-slate-300">
                    Laps
                  </span>
                  <select
                    disabled={!isHost || room.settings.modeId === 'drag'}
                    value={room.settings.laps}
                    onChange={(e) => {
                      clickSfx(620);
                      void multiplayerClient.updateSettings({ laps: Number(e.target.value) });
                    }}
                    className="w-full rounded-lg border border-slate-700 bg-slate-950/80 px-3 py-2 text-sm text-white outline-none disabled:opacity-65"
                  >
                    {[1, 2, 3, 5].map((l) => (
                      <option key={l} value={l}>
                        {l} {l === 1 ? 'Lap' : 'Laps'}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <label className="block space-y-1">
                <span className="font-tech text-xs uppercase tracking-wider text-slate-300">
                  Class Restriction
                </span>
                <select
                  disabled={!isHost}
                  value={room.settings.classCap}
                  onChange={(e) => {
                    clickSfx(620);
                    void multiplayerClient.updateSettings({
                      classCap: e.target.value as MultiplayerRoomSettings['classCap'],
                    });
                  }}
                  className="w-full rounded-lg border border-slate-700 bg-slate-950/80 px-3 py-2 text-sm text-white outline-none disabled:opacity-65"
                >
                  {['Open', 'A', 'S', 'S+'].map((c) => (
                    <option key={c} value={c}>
                      {c === 'Open' ? 'Open Class' : `${c} Class Max`}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <div className="space-y-2.5">
              {!isHost ? (
                <button
                  type="button"
                  onClick={() => {
                    clickSfx(700);
                    void multiplayerClient.toggleReady();
                  }}
                  className={`flex w-full items-center justify-center gap-2 rounded-xl py-3.5 font-display text-xs font-black uppercase tracking-wider transition ${
                    me?.ready
                      ? 'border border-amber-400/50 bg-amber-500/20 text-amber-200 hover:bg-amber-500/30'
                      : 'bg-gradient-to-r from-emerald-400 to-cyan-500 text-slate-950'
                  }`}
                >
                  <CheckCircle2 className="h-4 w-4" />
                  {me?.ready ? 'Unready' : 'Ready Up'}
                </button>
              ) : (
                <button
                  type="button"
                  disabled={!canStart}
                  onClick={() => {
                    clickSfx(800);
                    void multiplayerClient.startRace();
                  }}
                  className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-cyan-400 via-sky-400 to-blue-500 py-3.5 font-display text-xs font-black uppercase tracking-wider text-slate-950 shadow-[0_0_24px_rgba(0,216,255,0.35)] transition hover:brightness-110 disabled:opacity-45"
                >
                  <Play className="h-4 w-4 fill-slate-950" />
                  {connectedCount < 2
                    ? 'Waiting for 2+ Racers'
                    : !allReady
                      ? 'Waiting for Players Ready'
                      : 'Start Multiplayer Race'}
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  clickSfx(500);
                  multiplayerClient.leaveRoom();
                  setRoom(null);
                }}
                className="flex w-full items-center justify-center gap-2 rounded-xl border border-slate-700 bg-slate-900/75 py-2.5 font-tech text-xs font-bold uppercase tracking-wider text-slate-300 hover:border-rose-400 hover:text-rose-200"
              >
                <LogOut className="h-3.5 w-3.5" />
                Leave Room
              </button>

              {!connected && (
                <div className="flex items-center justify-center gap-1.5 font-tech text-[11px] uppercase text-amber-300">
                  <RefreshCw className="h-3 w-3 animate-spin" />
                  Reconnecting to multiplayer server...
                </div>
              )}
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
