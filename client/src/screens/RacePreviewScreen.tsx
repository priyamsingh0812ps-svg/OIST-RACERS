import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Award,
  Camera,
  Car,
  Clock,
  Coins,
  Flame,
  Gauge,
  Pause,
  RotateCcw,
  Sliders,
  Trophy,
  Zap,
} from 'lucide-react';
import {
  computeEffectiveStats,
  GAME_MODES,
  TRACK_CATALOG,
  VEHICLE_CATALOG,
  type MultiplayerStandingEntry,
} from '@oist-racers/shared';
import type { AiRivalProgress } from '../components/three/track/AiRivalCars';
import { TrackCanvas } from '../components/three/track/TrackCanvas';
import { MobileRaceControls } from '../components/ui/MobileRaceControls';
import { audioEngine } from '../engine/audioEngine';
import {
  createInitialVehicleState,
  toTelemetrySnapshot,
  type TelemetrySnapshot,
  type TrackCameraMode,
} from '../engine/drivingController';
import {
  getRaceModeRule,
  type RaceFinishSummary,
  type RaceRuntimeState,
} from '../engine/raceModes';
import {
  findNearestTrackPoint,
  getTrackDataset,
  worldToMinimap,
} from '../maps/harborCircuitData';
import { multiplayerClient } from '../network/multiplayerClient';
import { submitVerifiedRaceToServer } from '../network/accountService';
import { useGameStore } from '../state/useGameStore';

function formatRaceMs(ms: number): string {
  const totalSec = Math.max(0, ms) / 1000;
  const mins = Math.floor(totalSec / 60);
  const secs = Math.floor(totalSec % 60);
  const hundredths = Math.floor((ms % 1000) / 10);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(hundredths).padStart(2, '0')}`;
}

export function RacePreviewScreen() {
  const selectedModeId = useGameStore((s) => s.selectedModeId);
  const selectedTrackId = useGameStore((s) => s.selectedTrackId);
  const selectedCarId = useGameStore((s) => s.selectedCarId);
  const selectedLaps = useGameStore((s) => s.selectedLaps);
  const aiDifficulty = useGameStore((s) => s.aiDifficulty);
  const activeEventTitle = useGameStore((s) => s.activeEventTitle);
  const customizationsByCar = useGameStore((s) => s.customizationsByCar);
  const bestLapsByKey = useGameStore((s) => s.bestLapsByKey);
  const activeMultiplayerRoom = useGameStore((s) => s.activeMultiplayerRoom);
  const settings = useGameStore((s) => s.settings);

  const navigate = useGameStore((s) => s.navigate);
  const recordBestLap = useGameStore((s) => s.recordBestLap);
  const awardRaceRewards = useGameStore((s) => s.awardRaceRewards);
  const setActiveMultiplayerRoom = useGameStore((s) => s.setActiveMultiplayerRoom);
  const showToast = useGameStore((s) => s.showToast);

  const isMultiplayer = Boolean(activeMultiplayerRoom);
  const mpMe = activeMultiplayerRoom?.players.find(
    (p) => p.playerId === multiplayerClient.playerId
  );
  const mpIsHost = Boolean(mpMe?.isHost);

  const mode = GAME_MODES.find((m) => m.id === selectedModeId) ?? GAME_MODES[0];
  const track = TRACK_CATALOG.find((t) => t.id === selectedTrackId) ?? TRACK_CATALOG[0];
  const car = VEHICLE_CATALOG.find((c) => c.id === selectedCarId) ?? VEHICLE_CATALOG[0];
  const customization = customizationsByCar[car.id] ?? car.defaultCustomization;
  const effective = computeEffectiveStats(car, customization.upgrades);

  const bestLapKey = `${mode.id}:${track.id}`;
  const savedBestLapMs = bestLapsByKey[bestLapKey] ?? null;
  const modeRule = useMemo(() => getRaceModeRule(mode.id), [mode.id]);
  const dataset = useMemo(() => getTrackDataset(track.id), [track.id]);
  const driverName = useGameStore((s) => s.driverName);

  const [paused, setPaused] = useState(false);
  const [cameraMode, setCameraMode] = useState<TrackCameraMode>('chase');
  const [resetSignal, setResetSignal] = useState(0);
  const [telemetry, setTelemetry] = useState<TelemetrySnapshot>(() =>
    toTelemetrySnapshot(createInitialVehicleState())
  );
  const [raceState, setRaceState] = useState<RaceRuntimeState>(() =>
    modeRule.createInitialState({ selectedLaps, savedBestLapMs, dataset })
  );
  const [aiPins, setAiPins] = useState<AiRivalProgress[]>([]);
  const [finishSummary, setFinishSummary] = useState<RaceFinishSummary | null>(null);
  const [mpStandings, setMpStandings] = useState<MultiplayerStandingEntry[] | null>(null);
  const [goFlashVisible, setGoFlashVisible] = useState(false);
  const goTimerRef = useMemo(() => ({ id: undefined as number | undefined }), []);

  useEffect(() => {
    return () => {
      if (goTimerRef.id !== undefined) window.clearTimeout(goTimerRef.id);
    };
  }, [goTimerRef]);

  // Subscribe to authoritative Socket.IO updates during multiplayer races
  useEffect(() => {
    if (!isMultiplayer) return;
    multiplayerClient.setCallbacks({
      onRoomState: (nextRoom) => {
        setActiveMultiplayerRoom(nextRoom);
        if (nextRoom.phase === 'lobby') {
          setMpStandings(null);
          navigate('multiplayer');
        }
      },
      onCountdown: (tick, phase) => {
        const cur = useGameStore.getState().activeMultiplayerRoom;
        if (cur) {
          setActiveMultiplayerRoom({ ...cur, phase, countdownTick: tick });
        }
        audioEngine.playUiClick(
          settings.masterVolume,
          settings.sfxVolume,
          tick === 0 ? 880 : 440
        );
        if (phase === 'racing') {
          setGoFlashVisible(true);
          if (goTimerRef.id !== undefined) window.clearTimeout(goTimerRef.id);
          goTimerRef.id = window.setTimeout(() => setGoFlashVisible(false), 950);
        }
      },
      onRaceFinished: (standings) => {
        setMpStandings(standings);
        const mine = standings.find((s) => s.playerId === multiplayerClient.playerId);
        if (mine) {
          const state = useGameStore.getState();
          if (!mine.dnf && state.authUserId && activeMultiplayerRoom?.sessionId) {
            void submitVerifiedRaceToServer(activeMultiplayerRoom.sessionId).then((res) => {
              if (res.ok && state.authUserId) {
                void state.hydrateFromCloud(state.authUserId, state.authEmail);
              } else if (res.error) {
                showToast(`Verified race reward was not settled: ${res.error}`);
              }
            });
          } else if (!state.authUserId) {
            awardRaceRewards(mine.creditsEarned, mine.xpEarned);
          }
        }
        audioEngine.playUiClick(settings.masterVolume, settings.sfxVolume, 960);
      },
      onError: (msg) => showToast(msg),
    });
  }, [
    isMultiplayer,
    activeMultiplayerRoom?.sessionId,
    mode.id,
    track.id,
    setActiveMultiplayerRoom,
    navigate,
    awardRaceRewards,
    showToast,
    settings.masterVolume,
    settings.sfxVolume,
    goTimerRef,
  ]);

  const handleTelemetry = useCallback((snap: TelemetrySnapshot) => {
    setTelemetry(snap);
  }, []);

  const handleRaceUpdate = useCallback((next: RaceRuntimeState) => {
    setRaceState((prev) => {
      if (prev.phase === 'countdown' && next.phase === 'racing') {
        setGoFlashVisible(true);
        if (goTimerRef.id !== undefined) window.clearTimeout(goTimerRef.id);
        goTimerRef.id = window.setTimeout(() => setGoFlashVisible(false), 950);
      }
      return next;
    });
  }, [goTimerRef]);

  const handleRecordBestLap = useCallback(
    (lapMs: number) => {
      const isNew = recordBestLap(mode.id, track.id, lapMs);
      if (isNew) {
        showToast(`New Best Lap: ${formatRaceMs(lapMs)}!`);
      }
    },
    [mode.id, track.id, recordBestLap, showToast]
  );

  const handleRaceFinish = useCallback(
    (summary: RaceFinishSummary) => {
      setFinishSummary(summary);
      awardRaceRewards(summary.creditsEarned, summary.xpEarned);

    },
    [awardRaceRewards]
  );

  const handleRestartRace = useCallback(() => {
    audioEngine.playUiClick(settings.masterVolume, settings.sfxVolume, 680);
    setPaused(false);
    setFinishSummary(null);
    setGoFlashVisible(false);
    setResetSignal((n) => n + 1);
  }, [settings.masterVolume, settings.sfxVolume]);

  const cycleCamera = useCallback(() => {
    setCameraMode((prev) => (prev === 'chase' ? 'hood' : prev === 'hood' ? 'orbit' : 'chase'));
  }, []);

  // C = cycle camera, R = restart race (solo), P = pause/resume
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'KeyC') {
        cycleCamera();
      } else if (e.code === 'KeyR' && !isMultiplayer) {
        handleRestartRace();
      } else if (e.code === 'KeyP') {
        setPaused((p) => !p);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [cycleCamera, handleRestartRace, isMultiplayer]);

  const clickSfx = (pitch = 620) =>
    audioEngine.playUiClick(settings.masterVolume, settings.sfxVolume, pitch);

  const minimapPath =
    dataset.minimapPoints
      .map((pt, idx) => `${idx === 0 ? 'M' : 'L'} ${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`)
      .join(' ') + ' Z';
  const playerPin = worldToMinimap(telemetry.x, telemetry.z, dataset);

  const effectivePhase = activeMultiplayerRoom ? activeMultiplayerRoom.phase : raceState.phase;
  const effectiveCountdown = activeMultiplayerRoom
    ? activeMultiplayerRoom.countdownTick
    : raceState.countdownTick;
  const effectivePosition = mpMe ? mpMe.position : raceState.position;
  const effectiveTotalRacers = activeMultiplayerRoom
    ? activeMultiplayerRoom.players.length
    : raceState.totalRacers;

  const liveStandings = useMemo(() => {
    if (activeMultiplayerRoom) {
      return [...activeMultiplayerRoom.players]
        .sort((a, b) => a.position - b.position)
        .map((p) => {
          const cSpec = VEHICLE_CATALOG.find((c) => c.id === p.carId);
          return {
            id: p.playerId,
            name: p.connected ? p.name : `${p.name} (Offline)`,
            carName: cSpec?.name ?? p.carId,
            isPlayer: p.playerId === multiplayerClient.playerId,
            score: -p.position,
            finished: p.finished,
            finishTimeMs: p.finishTimeMs,
          };
        });
    }
    if (!modeRule.hasAiRivals || aiPins.length === 0) return [];
    const nearest = findNearestTrackPoint(telemetry.x, telemetry.z, dataset);
    const pT =
      nearest.sample.t > 0.9 && raceState.lap === 1 && raceState.nextCheckpoint <= 1
        ? nearest.sample.t - 1
        : nearest.sample.t;
    const playerScore =
      raceState.phase === 'finished'
        ? 1_000_000 - (finishSummary?.totalTimeMs ?? raceState.raceTimeMs)
        : mode.id === 'drag'
          ? raceState.dragDistanceMeters
          : raceState.lap - 1 + pT;

    const all = [
      {
        id: 'player',
        name: driverName,
        carName: car.name,
        isPlayer: true,
        score: playerScore,
        finished: raceState.phase === 'finished',
        finishTimeMs: finishSummary?.totalTimeMs ?? null,
      },
      ...aiPins.map((ai) => ({
        id: ai.id,
        name: ai.name,
        carName: ai.carName,
        isPlayer: false,
        score: ai.finished ? 1_000_000 - (ai.finishTimeMs ?? 0) : ai.progress,
        finished: ai.finished,
        finishTimeMs: ai.finishTimeMs,
      })),
    ];

    return all.sort((a, b) => b.score - a.score);
  }, [
    activeMultiplayerRoom,
    modeRule.hasAiRivals,
    aiPins,
    telemetry.x,
    telemetry.z,
    dataset,
    raceState.lap,
    raceState.nextCheckpoint,
    raceState.phase,
    raceState.raceTimeMs,
    raceState.dragDistanceMeters,
    finishSummary?.totalTimeMs,
    mode.id,
    driverName,
    car.name,
  ]);

  return (
    <>
      <TrackCanvas
        trackId={track.id}
        modeId={mode.id}
        selectedLaps={selectedLaps}
        aiDifficulty={aiDifficulty}
        savedBestLapMs={savedBestLapMs}
        cameraMode={cameraMode}
        paused={paused}
        resetSignal={resetSignal}
        multiplayerRoom={activeMultiplayerRoom}
        localPlayerId={multiplayerClient.playerId}
        onTelemetry={handleTelemetry}
        onRaceUpdate={handleRaceUpdate}
        onAiMapUpdate={setAiPins}
        onRecordBestLap={handleRecordBestLap}
        onRaceFinish={handleRaceFinish}
      />

      <div className="animate-screen-in relative z-10 flex h-dvh flex-col justify-between px-4 pt-[max(1rem,env(safe-area-inset-top,0px))] pb-5 md:px-8 pointer-events-none">
        {/* Top Mode-Aware Race Telemetry Bar */}
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="pointer-events-auto glass-panel-bright rounded-xl px-4 py-3 space-y-1">
            <div className="flex items-center gap-2 font-tech text-[11px] font-bold uppercase tracking-[0.22em] text-cyan-300">
              <Trophy className="h-3.5 w-3.5" />
              {isMultiplayer
                ? `Online Room ${activeMultiplayerRoom?.roomCode} • ${track.name}`
                : `${activeEventTitle ?? modeRule.label} • ${track.name}`}
            </div>

            <div className="flex flex-wrap items-center gap-4 font-display text-sm font-black uppercase text-white">
              {(modeRule.hasAiRivals || isMultiplayer) && (
                <span className="rounded bg-amber-400/20 px-2 py-0.5 text-amber-300">
                  P{effectivePosition} / {effectiveTotalRacers}
                </span>
              )}

              {mode.id === 'drift' ? (
                <>
                  <span className="text-fuchsia-300">
                    {Math.round(raceState.driftTotalScore).toLocaleString()} PTS
                  </span>
                  <span className="flex items-center gap-1 font-tech text-xs text-amber-300">
                    <Clock className="h-3.5 w-3.5" />
                    {Math.ceil(raceState.driftTimeRemainingMs / 1000)}s left
                  </span>
                </>
              ) : mode.id === 'drag' && !isMultiplayer ? (
                <>
                  <span className="text-cyan-300">
                    {Math.min(raceState.dragTargetMeters, Math.round(raceState.dragDistanceMeters))}m /{' '}
                    {raceState.dragTargetMeters}m
                  </span>
                  <span className="font-tech text-xs text-slate-300">
                    Time: {formatRaceMs(raceState.raceTimeMs)}
                  </span>
                  {raceState.dragReactionTimeMs !== null && (
                    <span className="font-tech text-xs text-emerald-300">
                      RT: {(raceState.dragReactionTimeMs / 1000).toFixed(2)}s
                    </span>
                  )}
                </>
              ) : (
                <>
                  <span>
                    Lap {isMultiplayer ? telemetry.lap : raceState.lap} / {isMultiplayer ? activeMultiplayerRoom?.settings.laps : raceState.totalLaps}
                  </span>
                  <span className="text-cyan-300">
                    CP {isMultiplayer ? telemetry.checkpoint : raceState.nextCheckpoint === 0 ? raceState.clearedCheckpoints.length : raceState.nextCheckpoint} /{' '}
                    {raceState.clearedCheckpoints.length}
                  </span>
                  <span className="font-tech text-xs text-slate-300">
                    Race: {formatRaceMs(isMultiplayer ? telemetry.lapTimeMs : raceState.raceTimeMs)}
                  </span>
                  <span className="font-tech text-xs text-slate-300">
                    Lap: {formatRaceMs(raceState.currentLapMs)}
                  </span>
                  {raceState.bestLapMs !== null && (
                    <span className="font-tech text-xs text-emerald-300">
                      Best: {formatRaceMs(raceState.bestLapMs)}
                    </span>
                  )}
                </>
              )}
            </div>
            {mode.id === 'solo' && (
              <div className="font-tech text-[11px] uppercase tracking-wider text-slate-400">
                {aiDifficulty} AI • {raceState.totalRacers}-Car Grid
              </div>
            )}
          </div>

          {/* Action Controls */}
          <div className="pointer-events-auto flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                clickSfx(640);
                cycleCamera();
              }}
              className="glass-panel flex items-center gap-1.5 rounded-lg px-3.5 py-2 font-tech text-xs font-bold uppercase tracking-wider text-cyan-200 hover:border-cyan-400"
            >
              <Camera className="h-4 w-4 text-cyan-400" />
              Cam: {cameraMode.toUpperCase()}
            </button>

            {!isMultiplayer && (
              <button
                type="button"
                onClick={handleRestartRace}
                className="glass-panel flex items-center gap-1.5 rounded-lg px-3.5 py-2 font-tech text-xs font-bold uppercase tracking-wider text-slate-200 hover:border-cyan-400"
              >
                <RotateCcw className="h-4 w-4 text-amber-400" />
                Restart (R)
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                clickSfx(520);
                setPaused((p) => !p);
              }}
              className="race-desktop-pause glass-panel flex items-center gap-1.5 rounded-lg px-3.5 py-2 font-tech text-xs font-bold uppercase tracking-wider text-white hover:border-cyan-400"
            >
              <Pause className="h-4 w-4 text-cyan-400" />
              {paused ? 'Resume' : 'Pause'}
            </button>
          </div>
        </div>

        {/* Live Grid Standings Pill (left side during AI races) */}
        {liveStandings.length > 0 && !finishSummary && !paused && (
          <div className="pointer-events-none hidden self-start glass-panel rounded-xl px-3 py-2 space-y-1 md:block">
            <div className="font-tech text-[10px] font-bold uppercase tracking-widest text-slate-400">
              Live Standings
            </div>
            {liveStandings.map((row, idx) => (
              <div
                key={row.id}
                className={`flex items-center justify-between gap-4 font-tech text-xs ${
                  row.isPlayer ? 'font-bold text-cyan-300' : 'text-slate-300'
                }`}
              >
                <span>
                  P{idx + 1} {row.name}
                </span>
                {row.finished && (
                  <span className="text-[10px] uppercase text-emerald-300">FIN</span>
                )}
              </div>
            ))}
          </div>
        )}

        {/* Center Overlays: Countdown (3, 2, 1, GO!) / Drift Combo / Anti-Skip Warning / Pause / Race Results */}
        <div className="flex flex-col items-center justify-center gap-3">
          {effectivePhase === 'countdown' && (!paused || isMultiplayer) && (
            <div
              data-testid="race-countdown"
              className="glass-panel-bright rounded-2xl px-10 py-6 text-center shadow-[0_0_50px_rgba(0,216,255,0.3)]"
            >
              <div className="font-tech text-xs font-bold uppercase tracking-[0.3em] text-cyan-300">
                {isMultiplayer ? 'Synchronized Grid Start' : 'Starting Grid Ready'}
              </div>
              <div className="mt-1 font-display text-6xl font-black italic text-white drop-shadow-[0_0_24px_rgba(0,216,255,0.7)]">
                {effectiveCountdown > 0 ? effectiveCountdown : 'GO!'}
              </div>
            </div>
          )}

          {goFlashVisible && effectivePhase === 'racing' && !paused && (
            <div className="rounded-2xl border border-emerald-400/60 bg-emerald-500/20 px-10 py-4 text-center backdrop-blur-md">
              <div className="font-display text-5xl font-black italic text-emerald-300">GO!</div>
            </div>
          )}

          {/* Waiting banner when local player finishes multiplayer race before others */}
          {isMultiplayer && mpMe?.finished && !mpStandings && (
            <div className="glass-panel-bright rounded-xl px-6 py-3 text-center">
              <div className="font-display text-base font-black uppercase text-emerald-300">
                Finished P{mpMe.position}!
              </div>
              <div className="font-tech text-xs uppercase tracking-wider text-slate-300">
                Waiting for remaining racers to cross the finish line...
              </div>
            </div>
          )}

          {/* Authoritative Multiplayer Race Results Screen */}
          {mpStandings && (
            <section
              data-testid="mp-race-results-screen"
              className="pointer-events-auto glass-panel-bright w-full max-w-lg rounded-2xl p-6 text-center space-y-4 shadow-[0_0_60px_rgba(0,216,255,0.3)]"
            >
              <div>
                <div className="inline-flex items-center gap-1.5 rounded-full border border-cyan-400/40 bg-cyan-500/15 px-3 py-1 font-tech text-xs font-bold uppercase tracking-[0.2em] text-cyan-300">
                  <Award className="h-4 w-4" />
                  Server-Verified Results
                </div>
                <h2 className="mt-2 font-display text-2xl font-black uppercase text-white">
                  {mpStandings[0]?.playerId === multiplayerClient.playerId
                    ? 'Multiplayer Victory!'
                    : `Winner: ${mpStandings[0]?.name}`}
                </h2>
              </div>

              <div className="space-y-1.5 rounded-xl bg-slate-950/80 p-3 text-left text-xs">
                {mpStandings.map((row) => {
                  const isSelf = row.playerId === multiplayerClient.playerId;
                  return (
                    <div
                      key={row.playerId}
                      className={`flex items-center justify-between rounded-lg px-3 py-2 ${
                        isSelf ? 'bg-cyan-500/20 text-cyan-200 font-bold' : 'text-slate-200'
                      }`}
                    >
                      <span>
                        P{row.rank} • {row.name}{' '}
                        <span className="text-slate-400">({row.carName})</span>
                      </span>
                      <span className="font-display font-bold text-emerald-300">
                        {row.finishTimeMs !== null ? formatRaceMs(row.finishTimeMs) : 'DNF'}
                      </span>
                    </div>
                  );
                })}
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                {mpIsHost ? (
                  <button
                    type="button"
                    onClick={() => {
                      clickSfx(680);
                      void multiplayerClient.returnToLobby();
                    }}
                    className="rounded-xl bg-gradient-to-r from-cyan-400 to-blue-500 py-3 font-display text-xs font-black uppercase tracking-wider text-slate-950"
                  >
                    Return to Lobby
                  </button>
                ) : (
                  <div className="flex items-center justify-center rounded-xl border border-slate-700 bg-slate-900/70 px-3 py-3 font-tech text-xs uppercase text-slate-300">
                    Waiting for Host...
                  </div>
                )}
                <button
                  type="button"
                  onClick={() => {
                    clickSfx(500);
                    multiplayerClient.leaveRoom();
                    setActiveMultiplayerRoom(null);
                    setMpStandings(null);
                    navigate('multiplayer');
                  }}
                  className="rounded-xl border border-slate-600 bg-slate-900 py-3 font-display text-xs font-bold uppercase tracking-wider text-white hover:border-rose-400"
                >
                  Leave Room
                </button>
              </div>
            </section>
          )}

          {raceState.missedCheckpointWarning && raceState.phase === 'racing' && (
            <div className="flex items-center gap-2 rounded-xl border border-amber-400/60 bg-amber-500/20 px-4 py-2 font-tech text-xs font-bold uppercase tracking-wider text-amber-200 backdrop-blur-md">
              <AlertTriangle className="h-4 w-4 text-amber-400" />
              {raceState.missedCheckpointWarning}
            </div>
          )}

          {mode.id === 'drift' && raceState.driftActiveScore > 10 && raceState.phase === 'racing' && (
            <div className="glass-panel-bright flex items-center gap-3 rounded-xl px-5 py-2.5">
              <Flame className="h-5 w-5 text-fuchsia-400" />
              <span className="font-display text-xl font-black text-white">
                +{Math.round(raceState.driftActiveScore).toLocaleString()}
              </span>
              <span className="rounded bg-fuchsia-500/30 px-2 py-0.5 font-display text-sm font-black text-fuchsia-300">
                {raceState.driftMultiplier.toFixed(1)}x
              </span>
            </div>
          )}

          {/* Race Results Screen */}
          {finishSummary && (
            <section
              data-testid="race-results-screen"
              className="pointer-events-auto glass-panel-bright w-full max-w-lg rounded-2xl p-6 text-center space-y-5 shadow-[0_0_60px_rgba(0,216,255,0.28)]"
            >
              <div className="space-y-1">
                <div className="inline-flex items-center gap-1.5 rounded-full border border-amber-400/40 bg-amber-500/15 px-3 py-1 font-tech text-xs font-bold uppercase tracking-[0.22em] text-amber-300">
                  <Award className="h-4 w-4" />
                  {finishSummary.medal}
                </div>
                <h2 className="font-display text-2xl font-black uppercase text-white">
                  {finishSummary.headline}
                </h2>
                <p className="font-tech text-xs uppercase tracking-widest text-cyan-300">
                  {finishSummary.subheadline}
                </p>
              </div>

              <div className="grid grid-cols-2 gap-3 rounded-xl bg-slate-900/80 p-4 text-left sm:grid-cols-3">
                <div>
                  <div className="font-tech text-[10px] uppercase tracking-wider text-slate-400">
                    Total Time
                  </div>
                  <div className="font-display text-sm font-bold text-white">
                    {formatRaceMs(finishSummary.totalTimeMs)}
                  </div>
                </div>

                {finishSummary.bestLapMs !== null && (
                  <div>
                    <div className="font-tech text-[10px] uppercase tracking-wider text-slate-400">
                      Best Lap {finishSummary.isNewBestLap ? '• NEW!' : ''}
                    </div>
                    <div className="font-display text-sm font-bold text-emerald-300">
                      {formatRaceMs(finishSummary.bestLapMs)}
                    </div>
                  </div>
                )}

                {finishSummary.modeId === 'drift' && (
                  <div>
                    <div className="font-tech text-[10px] uppercase tracking-wider text-slate-400">
                      Drift Score
                    </div>
                    <div className="font-display text-sm font-bold text-fuchsia-300">
                      {finishSummary.driftScore.toLocaleString()} PTS
                    </div>
                  </div>
                )}

                {finishSummary.modeId === 'drag' && (
                  <div>
                    <div className="font-tech text-[10px] uppercase tracking-wider text-slate-400">
                      Trap Speed
                    </div>
                    <div className="font-display text-sm font-bold text-cyan-300">
                      {finishSummary.trapSpeedKmh} km/h
                    </div>
                  </div>
                )}

                <div>
                  <div className="font-tech text-[10px] uppercase tracking-wider text-slate-400">
                    Reward Earned
                  </div>
                  <div className="flex items-center gap-1 font-display text-sm font-bold text-amber-300">
                    <Coins className="h-3.5 w-3.5" />+{finishSummary.creditsEarned.toLocaleString()} CR
                  </div>
                </div>
              </div>

              {liveStandings.length > 0 && (
                <div className="max-h-36 overflow-y-auto rounded-xl border border-slate-700/70 bg-slate-950/70 p-2.5 text-left text-xs space-y-1">
                  <div className="px-1 font-tech text-[10px] font-bold uppercase tracking-widest text-slate-400">
                    Final Grid Standings
                  </div>
                  {liveStandings.map((row, idx) => (
                    <div
                      key={row.id}
                      className={`flex items-center justify-between rounded-lg px-2.5 py-1 ${
                        row.isPlayer ? 'bg-cyan-500/20 text-cyan-200 font-bold' : 'text-slate-300'
                      }`}
                    >
                      <span>
                        P{idx + 1} • {row.name}
                      </span>
                      <span className="font-tech text-[11px] text-slate-400">
                        {row.finishTimeMs !== null ? formatRaceMs(row.finishTimeMs) : row.carName}
                      </span>
                    </div>
                  ))}
                </div>
              )}

              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={handleRestartRace}
                  className="flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-cyan-400 to-blue-500 py-3 font-display text-xs font-black uppercase tracking-wider text-slate-950"
                >
                  <RotateCcw className="h-4 w-4" />
                  Restart Race
                </button>
                <button
                  type="button"
                  onClick={() => {
                    clickSfx(600);
                    navigate('modes');
                  }}
                  className="rounded-xl border border-slate-600 bg-slate-900 py-3 font-display text-xs font-bold uppercase tracking-wider text-white hover:border-cyan-400"
                >
                  Change Mode
                </button>
                <button
                  type="button"
                  onClick={() => {
                    clickSfx(560);
                    navigate('garage');
                  }}
                  className="rounded-xl border border-slate-700 bg-slate-900/70 py-2.5 font-tech text-xs font-bold uppercase tracking-wider text-slate-200 hover:border-cyan-400"
                >
                  Garage
                </button>
                <button
                  type="button"
                  onClick={() => {
                    clickSfx(480);
                    navigate('menu');
                  }}
                  className="rounded-xl border border-slate-700 bg-slate-900/70 py-2.5 font-tech text-xs font-bold uppercase tracking-wider text-slate-300 hover:border-slate-500"
                >
                  Main Menu
                </button>
              </div>
            </section>
          )}

          {/* Pause Modal */}
          {paused && !finishSummary && !mpStandings && (
            <div className="pointer-events-auto mx-auto w-full max-w-sm glass-panel-bright rounded-2xl p-6 text-center space-y-4">
              <h2 className="font-display text-xl font-black uppercase tracking-wider text-white">
                {isMultiplayer ? 'Multiplayer Menu' : 'Race Paused'}
              </h2>
              <p className="text-xs text-slate-300">
                {track.name} • {car.name}
              </p>
              <div className="flex flex-col gap-2">
                <button
                  type="button"
                  onClick={() => {
                    clickSfx(640);
                    setPaused(false);
                  }}
                  className="rounded-lg bg-cyan-400 py-2.5 font-display text-xs font-black uppercase tracking-wider text-slate-950"
                >
                  Resume Race
                </button>
                {!isMultiplayer && (
                  <button
                    type="button"
                    onClick={handleRestartRace}
                    className="flex items-center justify-center gap-2 rounded-lg border border-amber-400/50 bg-amber-500/15 py-2.5 font-display text-xs font-bold uppercase text-amber-200 hover:bg-amber-500/25"
                  >
                    <RotateCcw className="h-4 w-4" />
                    Restart Race
                  </button>
                )}
                {!isMultiplayer && (
                  <button
                    type="button"
                    onClick={() => {
                      clickSfx(600);
                      navigate('garage');
                    }}
                    className="flex items-center justify-center gap-2 rounded-lg border border-slate-600 bg-slate-900 py-2.5 font-display text-xs font-bold uppercase text-white hover:border-cyan-400"
                  >
                    <Car className="h-4 w-4 text-cyan-400" />
                    Go to Garage
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    clickSfx(560);
                    navigate('settings');
                  }}
                  className="flex items-center justify-center gap-2 rounded-lg border border-slate-600 bg-slate-900 py-2.5 font-display text-xs font-bold uppercase text-white hover:border-cyan-400"
                >
                  <Sliders className="h-4 w-4 text-cyan-400" />
                  Graphics & Settings
                </button>
                <button
                  type="button"
                  onClick={() => {
                    clickSfx(480);
                    if (isMultiplayer) {
                      multiplayerClient.leaveRoom();
                      setActiveMultiplayerRoom(null);
                    }
                    navigate('menu');
                  }}
                  className="rounded-lg py-2 font-tech text-xs font-bold uppercase tracking-wider text-slate-400 hover:text-white"
                >
                  {isMultiplayer ? 'Leave Room & Exit to Menu' : 'Exit to Main Menu'}
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Bottom HUD: Live SVG Minimap + Digital Speedometer, RPM & Nitro */}
        <div className="race-bottom-hud flex flex-wrap items-end justify-between gap-4">
          <div className="pointer-events-auto glass-panel flex items-center gap-3 rounded-2xl p-3">
            <svg viewBox="0 0 100 100" className="h-24 w-24 shrink-0">
              <path
                d={minimapPath}
                fill="none"
                stroke="rgba(148, 163, 184, 0.35)"
                strokeWidth="5"
                strokeLinejoin="round"
              />
              <path
                d={minimapPath}
                fill="none"
                stroke="#38bdf8"
                strokeWidth="2"
                strokeLinejoin="round"
              />
              {isMultiplayer
                ? activeMultiplayerRoom?.players
                    .filter((p) => p.playerId !== multiplayerClient.playerId)
                    .map((p) => {
                      const buf = multiplayerClient.remoteBuffers.get(p.playerId);
                      if (!buf) return null;
                      const pin = worldToMinimap(buf.curr.x, buf.curr.z, dataset);
                      return (
                        <circle
                          key={p.playerId}
                          cx={pin.x}
                          cy={pin.y}
                          r="3.5"
                          fill="#22d3ee"
                          stroke="#0f172a"
                          strokeWidth="1"
                        />
                      );
                    })
                : aiPins.map((rival) => {
                    const pin = worldToMinimap(rival.x, rival.z, dataset);
                    return (
                      <circle
                        key={rival.id}
                        cx={pin.x}
                        cy={pin.y}
                        r="3.2"
                        fill="#facc15"
                        stroke="#0f172a"
                        strokeWidth="1"
                      />
                    );
                  })}
              <circle
                cx={playerPin.x}
                cy={playerPin.y}
                r="4.2"
                fill="#ff2a6d"
                stroke="#ffffff"
                strokeWidth="1.4"
              />
            </svg>
            <div className="hidden sm:block space-y-1 pr-2">
              <div className="font-tech text-[10px] uppercase tracking-wider text-slate-400">
                {modeRule.getHudObjectiveText(raceState)}
              </div>
              <div className="font-display text-xs font-bold text-white">{car.name}</div>
              <div className="font-tech text-xs text-cyan-300">
                {car.vehicleClass} • PI {effective.rating} • {effective.horsepower} HP
              </div>
              {telemetry.isDrifting && (
                <div className="inline-flex items-center gap-1 rounded bg-fuchsia-500/25 px-2 py-0.5 font-tech text-[11px] font-bold uppercase text-fuchsia-300">
                  <Zap className="h-3 w-3" />
                  Drift Active!
                </div>
              )}
            </div>
          </div>

          <div className="pointer-events-auto glass-panel-bright flex flex-col gap-2.5 rounded-2xl px-6 py-3.5">
            <div className="space-y-1">
              <div className="flex items-center justify-between font-tech text-[10px] font-bold uppercase tracking-widest">
                <span className="text-slate-400">RPM</span>
                <span className={telemetry.rpm > 7000 ? 'text-rose-400' : 'text-cyan-300'}>
                  {telemetry.rpm.toLocaleString()}
                </span>
              </div>
              <div className="grid grid-cols-16 gap-1">
                {Array.from({ length: 16 }).map((_, idx) => {
                  const threshold = (idx + 1) / 16;
                  const lit = telemetry.rpmNormalized >= threshold;
                  const colorClass =
                    idx >= 13
                      ? 'bg-rose-500 shadow-[0_0_8px_rgba(244,63,94,0.8)]'
                      : idx >= 10
                        ? 'bg-amber-400'
                        : 'bg-cyan-400';
                  return (
                    <div
                      key={idx}
                      className={`h-1.5 rounded-sm transition-colors ${
                        lit ? colorClass : 'bg-slate-800'
                      }`}
                    />
                  );
                })}
              </div>
            </div>

            <div className="flex items-center gap-5">
              <div className="text-center">
                <div className="font-tech text-[10px] uppercase tracking-widest text-slate-400">
                  Gear
                </div>
                <div className="font-display text-3xl font-black text-amber-300">
                  {telemetry.gear}
                </div>
              </div>

              <div className="h-10 w-px bg-slate-700" />

              <div>
                <div className="flex items-center gap-1.5 font-tech text-[11px] uppercase tracking-widest text-cyan-300">
                  <Gauge className="h-3.5 w-3.5" />
                  Speed
                </div>
                <div className="flex items-baseline gap-1.5">
                  <span className="font-display text-4xl font-black italic text-white">
                    {telemetry.speedKmh}
                  </span>
                  <span className="font-tech text-xs font-bold uppercase text-slate-400">
                    KM/H
                  </span>
                </div>
              </div>

              <div className="h-10 w-px bg-slate-700" />

              <div className="w-32 space-y-1.5">
                <div className="flex justify-between font-tech text-[11px] font-bold uppercase tracking-wider">
                  <span className={telemetry.isBoosting ? 'text-amber-300' : 'text-pink-300'}>
                    {telemetry.isBoosting ? 'Boosting!' : 'Nitro (Shift)'}
                  </span>
                  <span className="text-white">{telemetry.nitro}%</span>
                </div>
                <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-800">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-cyan-400 via-fuchsia-500 to-pink-500 transition-all duration-100"
                    style={{ width: `${telemetry.nitro}%` }}
                  />
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
      {!paused && !finishSummary && !mpStandings && (
        <MobileRaceControls
          drivingEnabled={isMultiplayer ? activeMultiplayerRoom?.phase === 'racing' : raceState.phase === 'racing'}
          onPause={() => { clickSfx(520); setPaused(true); }}
        />
      )}
    </>
  );
}
