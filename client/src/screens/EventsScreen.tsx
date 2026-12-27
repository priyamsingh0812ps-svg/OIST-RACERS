import { Calendar, Coins, Flag, Play, Sparkles } from 'lucide-react';
import {
  FESTIVAL_EVENTS,
  GAME_MODES,
  TRACK_CATALOG,
  VEHICLE_CATALOG,
} from '@oist-racers/shared';
import { audioEngine } from '../engine/audioEngine';
import { useGameStore } from '../state/useGameStore';

export function EventsScreen() {
  const settings = useGameStore((s) => s.settings);
  const unlockedCarIds = useGameStore((s) => s.unlockedCarIds);
  const selectedCarId = useGameStore((s) => s.selectedCarId);
  const launchModePreview = useGameStore((s) => s.launchModePreview);

  const clickSfx = (pitch = 640) =>
    audioEngine.playUiClick(settings.masterVolume, settings.sfxVolume, pitch);

  return (
    <div className="animate-screen-in relative z-10 mx-auto max-w-6xl space-y-6 px-5 pb-10 md:px-8">
      {/* Festival Banner */}
      <div className="glass-panel-bright flex flex-col justify-between gap-4 rounded-2xl p-6 md:flex-row md:items-center">
        <div className="space-y-1.5">
          <div className="flex items-center gap-2 font-tech text-xs font-bold uppercase tracking-[0.25em] text-amber-300">
            <Calendar className="h-4 w-4" />
            OIST Festival Playlist • Active Challenges
          </div>
          <h2 className="font-display text-2xl font-black uppercase text-white">
            Seasonal Street Series
          </h2>
          <p className="max-w-2xl text-sm text-slate-300">
            Select any sanctioned event below to load its track, rules, and telemetry briefing.
          </p>
        </div>

        <div className="flex items-center gap-3 rounded-xl border border-amber-400/30 bg-amber-500/10 px-4 py-3">
          <Sparkles className="h-6 w-6 text-amber-300" />
          <div>
            <div className="font-tech text-[11px] uppercase tracking-wider text-amber-200">
              Series Pool
            </div>
            <div className="font-display text-lg font-black text-white">160,000 CR</div>
          </div>
        </div>
      </div>

      {/* Events Grid */}
      <div className="grid gap-4 md:grid-cols-2">
        {FESTIVAL_EVENTS.map((evt) => {
          const mode = GAME_MODES.find((m) => m.id === evt.modeId) ?? GAME_MODES[0];
          const track = TRACK_CATALOG.find((t) => t.id === evt.trackId) ?? TRACK_CATALOG[0];
          const featuredCar =
            VEHICLE_CATALOG.find((c) => c.id === evt.featuredCarId) ?? VEHICLE_CATALOG[0];
          const carToUse = unlockedCarIds.includes(featuredCar.id)
            ? featuredCar.id
            : selectedCarId;

          return (
            <article
              key={evt.id}
              className="glass-panel flex flex-col justify-between rounded-2xl p-5 transition hover:border-cyan-400/50"
            >
              <div className="space-y-3">
                <div className="flex items-center justify-between text-xs">
                  <span
                    className="rounded-full px-2.5 py-0.5 font-tech text-[11px] font-bold uppercase tracking-wider"
                    style={{
                      backgroundColor: `${mode.accentHex}22`,
                      color: mode.accentHex,
                      border: `1px solid ${mode.accentHex}55`,
                    }}
                  >
                    {mode.title}
                  </span>
                  <span className="font-tech uppercase tracking-wider text-amber-300">
                    {evt.timeRemaining}
                  </span>
                </div>

                <div>
                  <p className="font-tech text-xs uppercase tracking-widest text-slate-400">
                    {evt.series}
                  </p>
                  <h3 className="mt-0.5 font-display text-lg font-black uppercase text-white">
                    {evt.title}
                  </h3>
                </div>

                <p className="text-xs leading-relaxed text-slate-300">{evt.description}</p>

                <div className="grid grid-cols-2 gap-2 rounded-xl bg-slate-900/75 p-3 text-xs">
                  <div>
                    <div className="font-tech text-[10px] uppercase tracking-wider text-slate-400">
                      Circuit
                    </div>
                    <div className="font-semibold text-white">{track.name}</div>
                  </div>
                  <div>
                    <div className="font-tech text-[10px] uppercase tracking-wider text-slate-400">
                      Recommended
                    </div>
                    <div className="font-semibold text-cyan-300">
                      {evt.recommendedClass} • {featuredCar.name}
                    </div>
                  </div>
                </div>
              </div>

              <div className="mt-5 flex items-center justify-between border-t border-slate-700/60 pt-4">
                <div className="flex items-center gap-4">
                  <span className="flex items-center gap-1.5 font-tech text-sm font-bold text-amber-300">
                    <Coins className="h-4 w-4" />+{evt.rewardCredits.toLocaleString()} CR
                  </span>
                  <span className="flex items-center gap-1 font-tech text-xs font-bold text-fuchsia-300">
                    <Flag className="h-3.5 w-3.5" />+{evt.rewardXp.toLocaleString()} XP
                  </span>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    clickSfx(740);
                    launchModePreview({
                      modeId: evt.modeId,
                      trackId: evt.trackId,
                      carId: carToUse,
                      eventTitle: evt.title,
                    });
                  }}
                  className="flex items-center gap-1.5 rounded-lg bg-gradient-to-r from-cyan-400 to-blue-500 px-4 py-2 font-display text-xs font-black uppercase tracking-wider text-slate-950 transition hover:brightness-110"
                >
                  <Play className="h-3.5 w-3.5 fill-slate-950" />
                  Enter Event
                </button>
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
}
