import { ArrowLeft, Coins, Gauge, Shield, Volume2, VolumeX } from 'lucide-react';
import { VEHICLE_CATALOG } from '@oist-racers/shared';
import { useGameStore } from '../../state/useGameStore';
import { audioEngine } from '../../engine/audioEngine';

interface TopHudBarProps {
  title?: string;
  subtitle?: string;
}

export function TopHudBar({ title, subtitle }: TopHudBarProps) {
  const currentScreen = useGameStore((s) => s.currentScreen);
  const navigate = useGameStore((s) => s.navigate);
  const selectedCarId = useGameStore((s) => s.selectedCarId);
  const credits = useGameStore((s) => s.credits);
  const driverLevel = useGameStore((s) => s.driverLevel);
  const driverName = useGameStore((s) => s.driverName);
  const authUserId = useGameStore((s) => s.authUserId);
  const dailyReward = useGameStore((s) => s.dailyReward);
  const settings = useGameStore((s) => s.settings);
  const updateSettings = useGameStore((s) => s.updateSettings);

  const activeCar = VEHICLE_CATALOG.find((c) => c.id === selectedCarId) ?? VEHICLE_CATALOG[0];
  const todayUtc = new Date().toISOString().slice(0, 10);
  const hasDailyClaim = Boolean(authUserId && dailyReward.last_claimed_date !== todayUtc);

  const handleBack = () => {
    audioEngine.playUiClick(settings.masterVolume, settings.sfxVolume, 480);
    navigate('menu');
  };

  const toggleMusic = () => {
    const next = !settings.musicEnabled;
    updateSettings({ musicEnabled: next });
    audioEngine.playUiClick(settings.masterVolume, settings.sfxVolume, 640);
    audioEngine.syncAmbientMusic(next, settings.masterVolume, settings.musicVolume);
  };

  return (
    <header className="relative z-20 flex flex-wrap items-center justify-between gap-4 px-5 py-4 md:px-8">
      <div className="flex items-center gap-4">
        {currentScreen !== 'menu' ? (
          <button
            type="button"
            onClick={handleBack}
            className="glass-panel flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-semibold uppercase tracking-widest text-slate-200 transition hover:border-cyan-400/60 hover:text-cyan-300"
          >
            <ArrowLeft className="h-4 w-4 text-cyan-400" />
            Menu
          </button>
        ) : (
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-gradient-to-br from-cyan-400 to-blue-600 shadow-[0_0_20px_rgba(0,216,255,0.45)]">
              <Gauge className="h-5 w-5 text-slate-950" />
            </div>
            <div className="leading-none">
              <span className="font-display text-sm font-black tracking-[0.22em] text-white">
                OIST <span className="text-cyan-400">RACERS</span>
              </span>
              <p className="font-tech text-[11px] uppercase tracking-[0.25em] text-slate-400">
                Horizon Festival Build v0.2
              </p>
            </div>
          </div>
        )}

        {title && (
          <div className="border-l border-slate-700/70 pl-4">
            <h1 className="font-display text-base font-bold uppercase tracking-wider text-white md:text-xl">
              {title}
            </h1>
            {subtitle && (
              <p className="font-tech text-xs uppercase tracking-[0.18em] text-cyan-300/80">
                {subtitle}
              </p>
            )}
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2.5 md:gap-3">
        {/* Active Vehicle Pill */}
        <button
          type="button"
          onClick={() => {
            audioEngine.playUiClick(settings.masterVolume, settings.sfxVolume);
            navigate('garage');
          }}
          className="glass-panel hidden items-center gap-2.5 rounded-lg px-3.5 py-1.5 text-left transition hover:border-cyan-400/50 sm:flex"
          title="Open Garage"
        >
          <span className="rounded bg-cyan-500/20 px-1.5 py-0.5 font-display text-[11px] font-bold text-cyan-300">
            {activeCar.vehicleClass}
          </span>
          <div>
            <div className="font-tech text-[10px] uppercase tracking-wider text-slate-400">
              Active Ride
            </div>
            <div className="text-xs font-semibold text-white">{activeCar.name}</div>
          </div>
        </button>

        {/* Ambient Synth Toggle */}
        <button
          type="button"
          onClick={toggleMusic}
          className={`glass-panel flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition ${
            settings.musicEnabled
              ? 'border-cyan-400/50 text-cyan-300'
              : 'text-slate-400 hover:text-slate-200'
          }`}
          title="Toggle Ambient Showroom Synth"
        >
          {settings.musicEnabled ? (
            <Volume2 className="h-4 w-4 text-cyan-400" />
          ) : (
            <VolumeX className="h-4 w-4" />
          )}
          <span className="hidden md:inline font-tech uppercase tracking-wider">
            {settings.musicEnabled ? 'Synth On' : 'Synth Off'}
          </span>
        </button>

        {/* Credits */}
        <div className="glass-panel flex items-center gap-2 rounded-lg px-3 py-1.5">
          <Coins className="h-4 w-4 text-amber-400" />
          <span className="font-tech text-sm font-bold tracking-wide text-amber-300">
            {credits.toLocaleString()} CR
          </span>
        </div>

        {/* Driver Account / Profile Pill */}
        <button
          type="button"
          onClick={() => {
            audioEngine.playUiClick(settings.masterVolume, settings.sfxVolume, 660);
            navigate('account');
          }}
          className="glass-panel relative flex items-center gap-2 rounded-lg px-3 py-1.5 text-left transition hover:border-fuchsia-400/60"
          title="Open Driver Profile & Daily Rewards"
        >
          <Shield className="h-4 w-4 text-fuchsia-400" />
          <div className="leading-tight">
            <div className="font-tech text-xs font-bold text-white">
              {authUserId ? driverName : 'Sign In / Profile'}
            </div>
            <div className="font-tech text-[10px] uppercase tracking-wider text-fuchsia-300">
              {authUserId ? `Rep Lv.${driverLevel}` : 'Guest Mode'}
            </div>
          </div>
          {hasDailyClaim && (
            <span
              className="h-2 w-2 rounded-full bg-amber-400 shadow-[0_0_8px_rgba(251,191,36,0.9)]"
              title="Daily Reward Available"
            />
          )}
        </button>
      </div>
    </header>
  );
}
