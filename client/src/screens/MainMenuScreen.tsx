import {
  Calendar,
  Car,
  ChevronRight,
  Flag,
  Play,
  Settings,
  Sparkles,
  Trophy,
  Users,
} from 'lucide-react';
import { FESTIVAL_EVENTS, GAME_MODES, VEHICLE_CATALOG } from '@oist-racers/shared';
import { useGameStore } from '../state/useGameStore';
import { audioEngine } from '../engine/audioEngine';

export function MainMenuScreen() {
  const navigate = useGameStore((s) => s.navigate);
  const selectMode = useGameStore((s) => s.selectMode);
  const selectedCarId = useGameStore((s) => s.selectedCarId);
  const selectedModeId = useGameStore((s) => s.selectedModeId);
  const settings = useGameStore((s) => s.settings);

  const activeCar = VEHICLE_CATALOG.find((c) => c.id === selectedCarId) ?? VEHICLE_CATALOG[0];
  const activeMode = GAME_MODES.find((m) => m.id === selectedModeId) ?? GAME_MODES[0];
  const featuredEvent = FESTIVAL_EVENTS[0];

  const clickSfx = (pitch = 620) =>
    audioEngine.playUiClick(settings.masterVolume, settings.sfxVolume, pitch);

  return (
    <div className="animate-screen-in relative z-10 flex h-[calc(100vh-80px)] flex-col justify-between px-5 pb-5 pt-2 md:px-10 md:pb-7 pointer-events-none">
      {/* Left Navigation Column + Right Featured Event */}
      <div className="flex flex-col justify-between gap-6 lg:flex-row lg:items-start">
        <div className="pointer-events-auto w-full max-w-[350px] space-y-5">
          {/* Logo Hero */}
          <div className="space-y-1.5">
            <div className="inline-flex items-center gap-2 rounded-full border border-rose-500/40 bg-rose-500/10 px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.25em] text-rose-300 backdrop-blur-md">
              <Sparkles className="h-3.5 w-3.5 text-rose-400" />
              Season 01 • Midnight Apex
            </div>
            <h1 className="font-display text-4xl font-black uppercase italic tracking-tight text-white drop-shadow-[0_4px_24px_rgba(244,63,94,0.35)] sm:text-5xl">
              OIST{' '}
              <span className="bg-gradient-to-r from-rose-400 via-red-500 to-amber-300 bg-clip-text text-transparent">
                RACERS
              </span>
            </h1>
            <p className="font-tech text-sm font-semibold uppercase tracking-[0.3em] text-slate-300">
              Race Together. Rule the Streets.
            </p>
          </div>

          {/* Left-Aligned Racing Navigation Stack */}
          <nav aria-label="Main Menu" className="flex flex-col gap-2">
            <button
              type="button"
              onClick={() => {
                clickSfx(740);
                navigate('modes');
              }}
              className="skew-btn group flex items-center justify-between rounded-lg border border-rose-400/50 bg-gradient-to-r from-rose-600 via-red-600 to-rose-500 px-5 py-3.5 text-white shadow-[0_0_28px_rgba(244,63,94,0.45)] transition hover:brightness-110 active:scale-[0.99]"
            >
              <span className="flex items-center gap-3 font-display text-base font-black uppercase tracking-wider">
                <Play className="h-5 w-5 fill-white" />
                Play
              </span>
              <span className="flex items-center gap-1 font-tech text-xs font-bold uppercase tracking-widest text-rose-100">
                {activeMode.title}
                <ChevronRight className="h-4 w-4 transition-transform group-hover:translate-x-1" />
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                clickSfx(660);
                selectMode('multiplayer');
                navigate('multiplayer');
              }}
              className="skew-btn group flex items-center justify-between rounded-lg border border-white/10 bg-[#0d070b]/75 px-5 py-2.5 text-left backdrop-blur-md transition hover:border-rose-500/60 hover:bg-rose-950/50"
            >
              <span className="flex items-center gap-3 font-display text-sm font-bold uppercase tracking-wider text-white">
                <Users className="h-4 w-4 text-rose-400" />
                Multiplayer
              </span>
              <span className="font-tech text-[11px] uppercase tracking-widest text-rose-300/80">
                Private Rooms
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                clickSfx(620);
                navigate('garage');
              }}
              className="skew-btn group flex items-center justify-between rounded-lg border border-white/10 bg-[#0d070b]/75 px-5 py-2.5 text-left backdrop-blur-md transition hover:border-rose-500/60 hover:bg-rose-950/50"
            >
              <span className="flex items-center gap-3 font-display text-sm font-bold uppercase tracking-wider text-white">
                <Car className="h-4 w-4 text-rose-400" />
                Garage
              </span>
              <span className="font-tech text-[11px] uppercase tracking-widest text-rose-300/80">
                {activeCar.name}
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                clickSfx(580);
                navigate('events');
              }}
              className="skew-btn group flex items-center justify-between rounded-lg border border-white/10 bg-[#0d070b]/75 px-5 py-2.5 text-left backdrop-blur-md transition hover:border-rose-500/60 hover:bg-rose-950/50"
            >
              <span className="flex items-center gap-3 font-display text-sm font-bold uppercase tracking-wider text-white">
                <Calendar className="h-4 w-4 text-amber-400" />
                Events
              </span>
              <span className="font-tech text-[11px] uppercase tracking-widest text-slate-300">
                {FESTIVAL_EVENTS.length} Active
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                clickSfx(580);
                navigate('leaderboards');
              }}
              className="skew-btn group flex items-center justify-between rounded-lg border border-white/10 bg-[#0d070b]/75 px-5 py-2.5 text-left backdrop-blur-md transition hover:border-rose-500/60 hover:bg-rose-950/50"
            >
              <span className="flex items-center gap-3 font-display text-sm font-bold uppercase tracking-wider text-white">
                <Trophy className="h-4 w-4 text-emerald-400" />
                Leaderboards
              </span>
              <span className="font-tech text-[11px] uppercase tracking-widest text-slate-300">
                Rankings
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                clickSfx(540);
                navigate('settings');
              }}
              className="skew-btn group flex items-center justify-between rounded-lg border border-white/10 bg-[#0d070b]/75 px-5 py-2.5 text-left backdrop-blur-md transition hover:border-rose-500/60 hover:bg-rose-950/50"
            >
              <span className="flex items-center gap-3 font-display text-sm font-bold uppercase tracking-wider text-white">
                <Settings className="h-4 w-4 text-slate-300" />
                Settings
              </span>
              <span className="font-tech text-[11px] uppercase tracking-widest text-slate-300">
                {settings.graphicsQuality.toUpperCase()}
              </span>
            </button>
          </nav>
        </div>

        {/* Right Side Featured Festival Card */}
        <div className="pointer-events-auto hidden max-w-[290px] flex-col gap-3 self-end lg:flex">
          <div className="rounded-xl border border-rose-500/30 bg-[#0d070b]/75 p-4 backdrop-blur-md shadow-[0_8px_30px_rgba(0,0,0,0.45)]">
            <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-widest text-amber-300">
              <span className="flex items-center gap-1.5">
                <Flag className="h-3.5 w-3.5 text-rose-400" />
                Featured Event
              </span>
              <span>{featuredEvent.timeRemaining}</span>
            </div>
            <h2 className="mt-2 font-display text-sm font-bold uppercase text-white">
              {featuredEvent.title}
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-slate-300">
              {featuredEvent.description}
            </p>
            <div className="mt-3 flex items-center justify-between border-t border-white/10 pt-3">
              <span className="font-tech text-xs font-bold text-amber-300">
                +{featuredEvent.rewardCredits.toLocaleString()} CR
              </span>
              <button
                type="button"
                onClick={() => {
                  clickSfx(700);
                  navigate('events');
                }}
                className="rounded-md bg-rose-500/20 px-3 py-1 font-tech text-xs font-bold uppercase tracking-wider text-rose-300 transition hover:bg-rose-500/35"
              >
                View Event →
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Bottom Showroom Info Bar */}
      <footer className="pointer-events-auto flex flex-wrap items-center justify-between gap-3 border-t border-white/10 pt-3 text-xs text-slate-300">
        <div className="flex items-center gap-3">
          <span className="rounded border border-rose-500/40 bg-rose-500/15 px-2 py-0.5 font-display text-[11px] font-bold text-rose-300">
            {activeCar.vehicleClass} CLASS
          </span>
          <span className="font-tech text-sm font-semibold uppercase tracking-wider text-white">
            {activeCar.manufacturer} {activeCar.name}
          </span>
          <span className="hidden sm:inline text-slate-500">•</span>
          <span className="hidden sm:inline font-tech uppercase tracking-wider text-slate-300">
            {activeCar.horsepower} HP • {activeCar.drivetrain}
          </span>
        </div>
        <div className="font-tech uppercase tracking-[0.18em] text-slate-400">
          3D Showroom • Customize in Garage before Racing
        </div>
      </footer>
    </div>
  );
}
