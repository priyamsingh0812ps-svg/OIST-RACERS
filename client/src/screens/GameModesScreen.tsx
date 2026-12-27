import { useEffect } from 'react';
import {
  Clock,
  Copy,
  Flame,
  Gauge,
  MapPin,
  Play,
  ShieldAlert,
  Trophy,
  Users,
  Zap,
} from 'lucide-react';
import {
  GAME_MODES,
  TRACK_CATALOG,
  VEHICLE_CATALOG,
  type GameModeId,
} from '@oist-racers/shared';
import { audioEngine } from '../engine/audioEngine';
import { useGameStore } from '../state/useGameStore';

const MODE_ICONS: Record<GameModeId, typeof Trophy> = {
  solo: Trophy,
  multiplayer: Users,
  'time-trial': Clock,
  drift: Flame,
  drag: Zap,
};

export function GameModesScreen() {
  const selectedModeId = useGameStore((s) => s.selectedModeId);
  const selectedTrackId = useGameStore((s) => s.selectedTrackId);
  const selectedLaps = useGameStore((s) => s.selectedLaps);
  const aiDifficulty = useGameStore((s) => s.aiDifficulty);
  const selectedCarId = useGameStore((s) => s.selectedCarId);
  const multiplayerDraft = useGameStore((s) => s.multiplayerDraft);
  const settings = useGameStore((s) => s.settings);

  const selectMode = useGameStore((s) => s.selectMode);
  const selectTrack = useGameStore((s) => s.selectTrack);
  const setSelectedLaps = useGameStore((s) => s.setSelectedLaps);
  const setAiDifficulty = useGameStore((s) => s.setAiDifficulty);
  const updateMultiplayerDraft = useGameStore((s) => s.updateMultiplayerDraft);
  const launchModePreview = useGameStore((s) => s.launchModePreview);
  const navigate = useGameStore((s) => s.navigate);
  const showToast = useGameStore((s) => s.showToast);

  // Load OFF ROADING only after the player selects it, while they configure the
  // event. The dynamic import keeps the map loader out of the initial menu bundle.
  useEffect(() => {
    if (!['off-roading', 'moscow-circuit', 'angel-valley'].includes(selectedTrackId)) return;
    let cancelled = false;
    const preload = selectedTrackId === 'off-roading'
      ? import('../components/three/track/offRoadMapPreload').then(({ preloadOffRoadMap }) => preloadOffRoadMap)
      : import('../components/three/track/glbMapPreload').then(({ preloadMoscowMap, preloadAngelValleyMap }) =>
          selectedTrackId === 'moscow-circuit' ? preloadMoscowMap : preloadAngelValleyMap);
    void preload.then((runPreload) => {
      if (!cancelled) runPreload();
    })
      .catch(() => {
        // The race screen still loads the map normally if preloading is unavailable.
      });
    return () => { cancelled = true; };
  }, [selectedTrackId]);

  const activeMode = GAME_MODES.find((m) => m.id === selectedModeId) ?? GAME_MODES[0];
  const compatibleTracks = TRACK_CATALOG.filter((t) =>
    t.supportedModes.includes(activeMode.id)
  );
  const activeTrack =
    compatibleTracks.find((t) => t.id === selectedTrackId) ?? compatibleTracks[0];
  const activeCar = VEHICLE_CATALOG.find((c) => c.id === selectedCarId) ?? VEHICLE_CATALOG[0];

  const clickSfx = (pitch = 620) =>
    audioEngine.playUiClick(settings.masterVolume, settings.sfxVolume, pitch);

  const handleCopyInvite = () => {
    clickSfx(700);
    if (navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(multiplayerDraft.inviteCode);
    }
    showToast(`Copied lobby code ${multiplayerDraft.inviteCode} (local preview).`);
  };

  return (
    <div className="animate-screen-in relative z-10 mx-auto flex min-h-[calc(100vh-88px)] max-w-7xl flex-col gap-6 px-5 pb-8 md:px-8">
      {/* 5 Game Mode Cards */}
      <section aria-label="Game Modes" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        {GAME_MODES.map((mode) => {
          const Icon = MODE_ICONS[mode.id];
          const selected = mode.id === activeMode.id;
          return (
            <button
              key={mode.id}
              type="button"
              onClick={() => {
                clickSfx(650);
                selectMode(mode.id);
              }}
              className={`glass-panel group flex flex-col justify-between rounded-xl p-4 text-left transition ${
                selected
                  ? 'border-cyan-400 bg-cyan-500/15 shadow-[0_0_26px_rgba(0,216,255,0.2)]'
                  : 'hover:border-slate-500/80 hover:bg-slate-900/80'
              }`}
            >
              <div>
                <div className="flex items-center justify-between">
                  <div
                    className="flex h-10 w-10 items-center justify-center rounded-lg"
                    style={{
                      backgroundColor: `${mode.accentHex}22`,
                      border: `1px solid ${mode.accentHex}55`,
                    }}
                  >
                    <Icon className="h-5 w-5" style={{ color: mode.accentHex }} />
                  </div>
                  {mode.requiresBackend && (
                    <span className="rounded bg-pink-500/20 px-2 py-0.5 font-tech text-[10px] font-bold uppercase tracking-wider text-pink-300">
                      UI Preview
                    </span>
                  )}
                </div>

                <h2 className="mt-3 font-display text-sm font-black uppercase tracking-wide text-white">
                  {mode.title}
                </h2>
                <p className="font-tech text-xs uppercase tracking-wider text-cyan-300/80">
                  {mode.subtitle}
                </p>
                <p className="mt-2 text-xs leading-relaxed text-slate-300">
                  {mode.description}
                </p>
              </div>

              <div className="mt-4 border-t border-slate-700/60 pt-2.5 font-tech text-[11px] uppercase tracking-wider text-slate-400">
                {mode.playersLabel}
              </div>
            </button>
          );
        })}
      </section>

      {/* Mode Configuration + Track Selection */}
      <div className="grid flex-1 gap-5 lg:grid-cols-12">
        {/* Track Selector */}
        <section className="glass-panel rounded-2xl p-5 lg:col-span-7 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="font-display text-base font-bold uppercase tracking-wider text-white">
                Select Circuit & District
              </h3>
              <p className="font-tech text-xs uppercase tracking-wider text-slate-400">
                Compatible maps for {activeMode.title}
              </p>
            </div>
            <span className="rounded-full border border-slate-700 bg-slate-900/80 px-3 py-1 font-tech text-xs uppercase text-cyan-300">
              {compatibleTracks.length} Locations
            </span>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            {compatibleTracks.map((track) => {
              const selected = track.id === activeTrack.id;
              return (
                <button
                  key={track.id}
                  type="button"
                  onClick={() => {
                    clickSfx(600);
                    selectTrack(track.id);
                  }}
                  className={`rounded-xl border p-4 text-left transition ${
                    selected
                      ? 'border-cyan-400 bg-cyan-500/15 shadow-[0_0_20px_rgba(0,216,255,0.16)]'
                      : 'border-slate-700/70 bg-slate-900/65 hover:border-slate-500'
                  }`}
                >
                  <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider">
                    <span className="flex items-center gap-1 text-cyan-300">
                      <MapPin className="h-3.5 w-3.5" />
                      {track.district}
                    </span>
                    <span className="rounded bg-slate-800 px-2 py-0.5 text-slate-300">
                      {track.difficulty}
                    </span>
                  </div>
                  <h4 className="mt-2 font-display text-sm font-bold text-white">
                    {track.name}
                  </h4>
                  <p className="mt-1 text-xs leading-relaxed text-slate-300">
                    {track.description}
                  </p>
                  <div className="mt-3 flex items-center justify-between border-t border-slate-800 pt-2 font-tech text-xs text-slate-400">
                    <span>{track.lengthKm.toFixed(1)} km</span>
                    <span>{track.timeOfDay}</span>
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        {/* Session Rules / Multiplayer Preview Configurator + Launch */}
        <section className="glass-panel-bright flex flex-col justify-between rounded-2xl p-5 lg:col-span-5 space-y-5">
          <div className="space-y-4">
            <div className="flex items-center justify-between border-b border-slate-700/70 pb-3">
              <div>
                <span className="font-tech text-xs uppercase tracking-[0.2em] text-cyan-300">
                  Event Briefing
                </span>
                <h3 className="font-display text-lg font-black uppercase text-white">
                  {activeMode.title}
                </h3>
              </div>
              <span className="rounded-lg bg-slate-900 px-3 py-1 font-tech text-xs font-bold uppercase text-amber-300">
                {activeMode.objectiveLabel}
              </span>
            </div>

            {activeMode.id === 'multiplayer' ? (
              <div className="space-y-3">
                <div className="flex items-start gap-2.5 rounded-lg border border-pink-500/35 bg-pink-500/10 p-3 text-xs text-pink-100">
                  <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-pink-400" />
                  <span>
                    Multiplayer UI & room configurator only — live Socket.IO matchmaking will be
                    connected in the backend phase.
                  </span>
                </div>

                <label className="block space-y-1">
                  <span className="font-tech text-xs uppercase tracking-wider text-slate-300">
                    Room Name
                  </span>
                  <input
                    type="text"
                    value={multiplayerDraft.roomName}
                    onChange={(e) => updateMultiplayerDraft({ roomName: e.target.value })}
                    className="w-full rounded-lg border border-slate-700 bg-slate-950/80 px-3 py-2 text-sm text-white outline-none focus:border-cyan-400"
                  />
                </label>

                <div className="grid grid-cols-2 gap-3">
                  <label className="block space-y-1">
                    <span className="font-tech text-xs uppercase tracking-wider text-slate-300">
                      Max Racers
                    </span>
                    <select
                      value={multiplayerDraft.maxPlayers}
                      onChange={(e) =>
                        updateMultiplayerDraft({ maxPlayers: Number(e.target.value) })
                      }
                      className="w-full rounded-lg border border-slate-700 bg-slate-950/80 px-3 py-2 text-sm text-white outline-none focus:border-cyan-400"
                    >
                      {[4, 6, 8, 12].map((count) => (
                        <option key={count} value={count}>
                          {count} Players
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="block space-y-1">
                    <span className="font-tech text-xs uppercase tracking-wider text-slate-300">
                      Class Cap
                    </span>
                    <select
                      value={multiplayerDraft.classCap}
                      onChange={(e) =>
                        updateMultiplayerDraft({
                          classCap: e.target.value as 'Open' | 'A' | 'S' | 'S+',
                        })
                      }
                      className="w-full rounded-lg border border-slate-700 bg-slate-950/80 px-3 py-2 text-sm text-white outline-none focus:border-cyan-400"
                    >
                      {['Open', 'A', 'S', 'S+'].map((cls) => (
                        <option key={cls} value={cls}>
                          {cls === 'Open' ? 'Open Class' : `${cls} Class Max`}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>

                <div className="flex items-center justify-between rounded-lg bg-slate-900/75 px-3 py-2">
                  <div>
                    <div className="font-tech text-[11px] uppercase tracking-wider text-slate-400">
                      Lobby Invite Code
                    </div>
                    <div className="font-display text-sm font-bold text-cyan-300">
                      {multiplayerDraft.inviteCode}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={handleCopyInvite}
                    className="flex items-center gap-1.5 rounded bg-slate-800 px-3 py-1.5 font-tech text-xs font-semibold uppercase text-slate-200 hover:bg-slate-700"
                  >
                    <Copy className="h-3.5 w-3.5" />
                    Copy
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                {activeMode.id === 'solo' && (
                  <>
                    <div className="space-y-1.5">
                      <span className="font-tech text-xs uppercase tracking-wider text-slate-300">
                        Laps ({selectedLaps})
                      </span>
                      <div className="grid grid-cols-4 gap-2">
                        {[2, 3, 5, 7].map((laps) => (
                          <button
                            key={laps}
                            type="button"
                            onClick={() => {
                              clickSfx(620);
                              setSelectedLaps(laps);
                            }}
                            className={`rounded-lg py-2 font-display text-xs font-bold transition ${
                              selectedLaps === laps
                                ? 'bg-cyan-400 text-slate-950'
                                : 'bg-slate-900/80 text-slate-300 hover:bg-slate-800'
                            }`}
                          >
                            {laps} Laps
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <span className="font-tech text-xs uppercase tracking-wider text-slate-300">
                        AI Rival Difficulty
                      </span>
                      <div className="grid grid-cols-3 gap-2">
                        {(['Casual', 'Pro', 'Legend'] as const).map((diff) => (
                          <button
                            key={diff}
                            type="button"
                            onClick={() => {
                              clickSfx(620);
                              setAiDifficulty(diff);
                            }}
                            className={`rounded-lg py-2 font-tech text-xs font-bold uppercase tracking-wider transition ${
                              aiDifficulty === diff
                                ? 'bg-cyan-400 text-slate-950'
                                : 'bg-slate-900/80 text-slate-300 hover:bg-slate-800'
                            }`}
                          >
                            {diff}
                          </button>
                        ))}
                      </div>
                    </div>
                  </>
                )}

                <div className="rounded-xl border border-slate-700/70 bg-slate-900/70 p-3.5 space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-tech uppercase tracking-wider text-slate-400">
                      Selected Track
                    </span>
                    <span className="font-semibold text-white">{activeTrack.name}</span>
                  </div>
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-tech uppercase tracking-wider text-slate-400">
                      Surface
                    </span>
                    <span className="text-slate-200">{activeTrack.surface}</span>
                  </div>
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-tech uppercase tracking-wider text-slate-400">
                      Selected Car
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        clickSfx(580);
                        navigate('garage');
                      }}
                      className="flex items-center gap-1 font-semibold text-cyan-300 hover:underline"
                    >
                      <Gauge className="h-3.5 w-3.5" />
                      {activeCar.name}
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={() => {
              clickSfx(760);
              if (activeMode.id === 'multiplayer') {
                navigate('multiplayer');
              } else {
                launchModePreview({ modeId: activeMode.id, trackId: activeTrack.id });
              }
            }}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-cyan-400 via-sky-400 to-blue-500 px-6 py-3.5 font-display text-sm font-black uppercase tracking-wider text-slate-950 shadow-[0_0_28px_rgba(0,216,255,0.4)] transition hover:brightness-110"
          >
            <Play className="h-5 w-5 fill-slate-950" />
            {activeMode.id === 'multiplayer'
              ? 'Open Private Lobby'
              : `Launch ${activeMode.title}`}
          </button>
        </section>
      </div>
    </div>
  );
}
