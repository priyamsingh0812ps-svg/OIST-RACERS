import { useEffect, useState } from 'react';
import {
  Gamepad2,
  Keyboard,
  Monitor,
  Music,
  RotateCcw,
  Volume2,
} from 'lucide-react';
import { audioEngine } from '../engine/audioEngine';
import {
  useGameStore,
  type ControlBindings,
  type GameSettings,
  type GraphicsQuality,
} from '../state/useGameStore';

const QUALITY_OPTIONS: { id: GraphicsQuality; label: string; desc: string }[] = [
  { id: 'low', label: 'Low', desc: '1.0x DPR • Max FPS' },
  { id: 'medium', label: 'Medium', desc: 'Shadows On' },
  { id: 'high', label: 'High', desc: 'Reflections + Particles' },
  { id: 'ultra', label: 'Ultra', desc: 'Full 1.75x Showroom' },
];

const BINDING_LABELS: { key: keyof ControlBindings; label: string }[] = [
  { key: 'accelerate', label: 'Throttle / Accelerate' },
  { key: 'brake', label: 'Brake / Reverse' },
  { key: 'steerLeft', label: 'Steer Left' },
  { key: 'steerRight', label: 'Steer Right' },
  { key: 'handbrake', label: 'Handbrake / Drift' },
  { key: 'nitro', label: 'Nitro Boost' },
  { key: 'camera', label: 'Cycle Camera' },
  { key: 'horn', label: 'Horn' },
];

const HANDLING_CONTROLS: { key: keyof Pick<GameSettings, 'steeringResponse' | 'steeringAssist' | 'cameraSensitivity' | 'accelerationSensitivity' | 'brakeSensitivity' | 'driftAssistance'>; label: string }[] = [
  { key: 'steeringResponse', label: 'Steering Response' },
  { key: 'steeringAssist', label: 'Steering Stability Assist' },
  { key: 'cameraSensitivity', label: 'Camera Follow Sensitivity' },
  { key: 'accelerationSensitivity', label: 'Acceleration Sensitivity' },
  { key: 'brakeSensitivity', label: 'Brake Sensitivity' },
  { key: 'driftAssistance', label: 'Drift Assistance' },
];

export function SettingsScreen() {
  const settings = useGameStore((s) => s.settings);
  const updateSettings = useGameStore((s) => s.updateSettings);
  const setGraphicsPreset = useGameStore((s) => s.setGraphicsPreset);
  const updateBinding = useGameStore((s) => s.updateBinding);
  const resetBindings = useGameStore((s) => s.resetBindings);
  const showToast = useGameStore((s) => s.showToast);

  const [listeningAction, setListeningAction] = useState<keyof ControlBindings | null>(null);

  useEffect(() => {
    if (!listeningAction) return;
    const onKeyDown = (e: KeyboardEvent) => {
      e.preventDefault();
      if (e.code === 'Escape') {
        setListeningAction(null);
        return;
      }
      updateBinding(listeningAction, e.code);
      audioEngine.playUiClick(settings.masterVolume, settings.sfxVolume, 720);
      showToast(`Bound ${listeningAction} to ${e.code}`);
      setListeningAction(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [listeningAction, settings.masterVolume, settings.sfxVolume, showToast, updateBinding]);

  const clickSfx = (pitch = 600) =>
    audioEngine.playUiClick(settings.masterVolume, settings.sfxVolume, pitch);

  return (
    <div className="animate-screen-in relative z-10 mx-auto max-w-6xl space-y-5 px-5 pb-10 md:px-8">
      <section className="glass-panel space-y-4 rounded-2xl p-5">
        <div className="border-b border-slate-700/70 pb-3">
          <h2 className="font-display text-base font-bold uppercase text-white">Race Environment</h2>
          <p className="font-tech text-xs uppercase tracking-wider text-slate-400">
            Lighting and weather apply to the next race immediately
          </p>
        </div>
        <div className="grid gap-4 md:grid-cols-2">
          <div>
            <p className="mb-2 font-tech text-xs uppercase tracking-wider text-slate-300">Time of Day</p>
            <div className="grid grid-cols-4 gap-2">
              {(['day', 'dawn', 'sunset', 'night'] as const).map((time) => (
                <button key={time} type="button" onClick={() => {
                  clickSfx(640);
                  updateSettings({ environmentTime: time });
                }} className={`rounded-lg border px-2 py-2 font-tech text-xs font-bold uppercase ${settings.environmentTime === time ? 'border-cyan-400 bg-cyan-500/20 text-white' : 'border-slate-700 bg-slate-900/70 text-slate-300 hover:border-slate-500'}`}>
                  {time}
                </button>
              ))}
            </div>
          </div>
          <div>
            <p className="mb-2 font-tech text-xs uppercase tracking-wider text-slate-300">Weather</p>
            <div className="grid grid-cols-3 gap-2">
              {(['clear', 'overcast', 'rain'] as const).map((weather) => (
                <button key={weather} type="button" onClick={() => {
                  clickSfx(640);
                  updateSettings({ environmentWeather: weather });
                }} className={`rounded-lg border px-2 py-2 font-tech text-xs font-bold uppercase ${settings.environmentWeather === weather ? 'border-cyan-400 bg-cyan-500/20 text-white' : 'border-slate-700 bg-slate-900/70 text-slate-300 hover:border-slate-500'}`}>
                  {weather}
                </button>
              ))}
            </div>
          </div>
        </div>
      </section>
      <div className="grid gap-5 lg:grid-cols-2">
        {/* Graphics Quality */}
        <section className="glass-panel rounded-2xl p-5 space-y-4">
          <div className="flex items-center gap-2.5 border-b border-slate-700/70 pb-3">
            <Monitor className="h-5 w-5 text-cyan-400" />
            <div>
              <h2 className="font-display text-base font-bold uppercase text-white">
                Graphics Quality
              </h2>
              <p className="font-tech text-xs uppercase tracking-wider text-slate-400">
                Changes update the live 3D showroom immediately
              </p>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            {QUALITY_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => {
                  clickSfx(640);
                  setGraphicsPreset(opt.id);
                }}
                className={`rounded-xl border p-3 text-left transition ${
                  settings.graphicsQuality === opt.id
                    ? 'border-cyan-400 bg-cyan-500/20 text-white'
                    : 'border-slate-700/80 bg-slate-900/70 text-slate-300 hover:border-slate-500'
                }`}
              >
                <div className="font-display text-xs font-black uppercase">{opt.label}</div>
                <div className="mt-1 font-tech text-[11px] text-slate-400">{opt.desc}</div>
              </button>
            ))}
          </div>

          <div className="space-y-2.5 pt-1">
            {(
              [
                {
                  key: 'shadowsEnabled',
                  label: 'Dynamic Shadows & Contact AO',
                },
                {
                  key: 'reflectionsEnabled',
                  label: 'Studio Floor Reflections & HDRI Lighting',
                },
                {
                  key: 'particlesEnabled',
                  label: 'Atmospheric Sparks & Particles',
                },
              ] as const
            ).map((toggle) => (
              <label
                key={toggle.key}
                className="flex cursor-pointer items-center justify-between rounded-xl bg-slate-900/70 px-4 py-2.5"
              >
                <span className="text-sm text-slate-200">{toggle.label}</span>
                <input
                  type="checkbox"
                  checked={settings[toggle.key]}
                  onChange={(e) => {
                    clickSfx(620);
                    updateSettings({ [toggle.key]: e.target.checked });
                  }}
                  className="h-4 w-4 accent-cyan-400"
                />
              </label>
            ))}
          </div>
        </section>

        {/* Sound & Music Volume */}
        <section className="glass-panel rounded-2xl p-5 space-y-4">
          <div className="flex items-center gap-2.5 border-b border-slate-700/70 pb-3">
            <Volume2 className="h-5 w-5 text-fuchsia-400" />
            <div>
              <h2 className="font-display text-base font-bold uppercase text-white">
                Sound & Music Volume
              </h2>
              <p className="font-tech text-xs uppercase tracking-wider text-slate-400">
                Web Audio API synthesizer & SFX mixer
              </p>
            </div>
          </div>

          <div className="space-y-4">
            <div className="space-y-1.5">
              <div className="flex justify-between text-xs">
                <span className="font-tech uppercase tracking-wider text-slate-300">
                  Master Volume
                </span>
                <span className="font-display font-bold text-cyan-300">
                  {settings.masterVolume}%
                </span>
              </div>
              <input
                type="range"
                aria-label="Master Volume"
                min={0}
                max={100}
                value={settings.masterVolume}
                onChange={(e) => {
                  const val = Number(e.target.value);
                  updateSettings({ masterVolume: val });
                  audioEngine.syncAmbientMusic(settings.musicEnabled, val, settings.musicVolume);
                }}
                className="w-full accent-cyan-400"
              />
            </div>

            <div className="space-y-1.5">
              <div className="flex justify-between text-xs">
                <span className="font-tech uppercase tracking-wider text-slate-300">
                  Sound Effects (SFX)
                </span>
                <span className="font-display font-bold text-cyan-300">
                  {settings.sfxVolume}%
                </span>
              </div>
              <input
                type="range"
                aria-label="Sound Volume"
                min={0}
                max={100}
                value={settings.sfxVolume}
                onChange={(e) => updateSettings({ sfxVolume: Number(e.target.value) })}
                className="w-full accent-cyan-400"
              />
            </div>

            <div className="space-y-1.5">
              <div className="flex justify-between text-xs">
                <span className="font-tech uppercase tracking-wider text-slate-300">
                  Music Volume
                </span>
                <span className="font-display font-bold text-fuchsia-300">
                  {settings.musicVolume}%
                </span>
              </div>
              <input
                type="range"
                aria-label="Music Volume"
                min={0}
                max={100}
                value={settings.musicVolume}
                onChange={(e) => {
                  const val = Number(e.target.value);
                  updateSettings({ musicVolume: val });
                  audioEngine.syncAmbientMusic(settings.musicEnabled, settings.masterVolume, val);
                }}
                className="w-full accent-fuchsia-400"
              />
            </div>

            <div className="flex flex-wrap gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => audioEngine.playEngineRevTest(settings.masterVolume, settings.sfxVolume)}
                className="flex items-center gap-2 rounded-lg border border-cyan-400/50 bg-cyan-500/15 px-4 py-2 font-tech text-xs font-bold uppercase tracking-wider text-cyan-200 transition hover:bg-cyan-500/25"
              >
                <Volume2 className="h-4 w-4" />
                Test Engine Rev SFX
              </button>

              <button
                type="button"
                onClick={() => {
                  const next = !settings.musicEnabled;
                  updateSettings({ musicEnabled: next });
                  audioEngine.syncAmbientMusic(next, settings.masterVolume, settings.musicVolume);
                }}
                className={`flex items-center gap-2 rounded-lg border px-4 py-2 font-tech text-xs font-bold uppercase tracking-wider transition ${
                  settings.musicEnabled
                    ? 'border-fuchsia-400 bg-fuchsia-500/25 text-fuchsia-200'
                    : 'border-slate-700 bg-slate-900 text-slate-300 hover:border-slate-500'
                }`}
              >
                <Music className="h-4 w-4" />
                {settings.musicEnabled ? 'Stop Ambient Music' : 'Play Ambient Music'}
              </button>
            </div>
          </div>
        </section>

        {/* Control Settings */}
        <section className="glass-panel rounded-2xl p-5 lg:col-span-2 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-700/70 pb-3">
            <div className="flex items-center gap-2.5">
              <Gamepad2 className="h-5 w-5 text-amber-400" />
              <div>
                <h2 className="font-display text-base font-bold uppercase text-white">
                  Control Settings
                </h2>
                <p className="font-tech text-xs uppercase tracking-wider text-slate-400">
                  Configure driving input, assists, and click any binding to remap
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => {
                clickSfx(520);
                resetBindings();
              }}
              className="flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 font-tech text-xs font-bold uppercase tracking-wider text-slate-300 hover:border-cyan-400 hover:text-white"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Reset Controls
            </button>
          </div>

          <div className="grid gap-5 md:grid-cols-12">
            {/* Input Preferences */}
            <div className="space-y-4 md:col-span-5">
              <div className="space-y-1.5">
                <span className="font-tech text-xs uppercase tracking-wider text-slate-300">
                  Primary Input Device
                </span>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      clickSfx(620);
                      updateSettings({ inputDevice: 'keyboard' });
                    }}
                    className={`flex items-center justify-center gap-2 rounded-xl border py-2.5 font-tech text-xs font-bold uppercase tracking-wider transition ${
                      settings.inputDevice === 'keyboard'
                        ? 'border-cyan-400 bg-cyan-500/20 text-white'
                        : 'border-slate-700 bg-slate-900/70 text-slate-300'
                    }`}
                  >
                    <Keyboard className="h-4 w-4" />
                    Keyboard
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      clickSfx(620);
                      updateSettings({ inputDevice: 'gamepad' });
                    }}
                    className={`flex items-center justify-center gap-2 rounded-xl border py-2.5 font-tech text-xs font-bold uppercase tracking-wider transition ${
                      settings.inputDevice === 'gamepad'
                        ? 'border-cyan-400 bg-cyan-500/20 text-white'
                        : 'border-slate-700 bg-slate-900/70 text-slate-300'
                    }`}
                  >
                    <Gamepad2 className="h-4 w-4" />
                    Controller
                  </button>
                </div>
              </div>

              <div className="space-y-3 rounded-xl border border-slate-800 bg-slate-950/35 p-3">
                {HANDLING_CONTROLS.map((item) => (
                  <div key={item.key} className="space-y-1">
                    <div className="flex justify-between text-xs">
                      <label htmlFor={`handling-${item.key}`} className="font-tech uppercase tracking-wider text-slate-300">{item.label}</label>
                      <span className="font-display font-bold text-cyan-300">{settings[item.key]}%</span>
                    </div>
                    <input
                      id={`handling-${item.key}`}
                      type="range"
                      aria-label={item.label}
                      min={0}
                      max={100}
                      value={settings[item.key]}
                      onChange={(e) => updateSettings({ [item.key]: Number(e.target.value) })}
                      className="w-full accent-cyan-400"
                    />
                  </div>
                ))}
              </div>

              <div className="space-y-1.5">
                <div className="flex justify-between text-xs">
                  <span className="font-tech uppercase tracking-wider text-slate-300">
                    Steering Sensitivity
                  </span>
                  <span className="font-display font-bold text-cyan-300">
                    {settings.steeringSensitivity}%
                  </span>
                </div>
                <input
                  type="range"
                  aria-label="Steering Sensitivity"
                  min={20}
                  max={100}
                  value={settings.steeringSensitivity}
                  onChange={(e) =>
                    updateSettings({ steeringSensitivity: Number(e.target.value) })
                  }
                  className="w-full accent-amber-400"
                />
              </div>

              <label className="flex cursor-pointer items-center justify-between rounded-xl bg-slate-900/70 px-4 py-2.5">
                <span className="text-sm text-slate-200">Auto-Countersteer Drift Assist</span>
                <input
                  type="checkbox"
                  checked={settings.driftAssist}
                  onChange={(e) => {
                    clickSfx(600);
                    updateSettings({ driftAssist: e.target.checked });
                  }}
                  className="h-4 w-4 accent-cyan-400"
                />
              </label>

              <label className="flex cursor-pointer items-center justify-between rounded-xl bg-slate-900/70 px-4 py-2.5">
                <span className="text-sm text-slate-200">Invert Camera Y-Axis</span>
                <input
                  type="checkbox"
                  checked={settings.invertCameraY}
                  onChange={(e) => {
                    clickSfx(600);
                    updateSettings({ invertCameraY: e.target.checked });
                  }}
                  className="h-4 w-4 accent-cyan-400"
                />
              </label>
            </div>

            {/* Keybindings Grid */}
            <div className="grid gap-2 sm:grid-cols-2 md:col-span-7">
              {BINDING_LABELS.map((item) => {
                const isListening = listeningAction === item.key;
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => {
                      clickSfx(680);
                      setListeningAction(item.key);
                    }}
                    className={`flex items-center justify-between rounded-xl border px-3.5 py-2.5 text-left transition ${
                      isListening
                        ? 'border-amber-400 bg-amber-500/20'
                        : 'border-slate-700/80 bg-slate-900/70 hover:border-cyan-400/50'
                    }`}
                  >
                    <span className="text-xs font-medium text-slate-200">{item.label}</span>
                    <span className="rounded bg-slate-800 px-2.5 py-1 font-display text-[11px] font-bold text-cyan-300">
                      {isListening ? 'Press key...' : settings.bindings[item.key]}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
