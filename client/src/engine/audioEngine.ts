import type { VehicleEngineProfile } from '@oist-racers/shared';

interface VehicleEngineVoice {
  profile: VehicleEngineProfile;
  primary: OscillatorNode;
  secondary: OscillatorNode;
  filter: BiquadFilterNode;
  gain: GainNode;
}

const ENGINE_TUNING: Record<VehicleEngineProfile, { wave: OscillatorType; secondaryWave: OscillatorType; base: number; ratio: number }> = {
  'v6-turbo': { wave: 'sawtooth', secondaryWave: 'triangle', base: 34, ratio: 0.51 },
  v8: { wave: 'sawtooth', secondaryWave: 'square', base: 30, ratio: 0.5 },
  'inline-6': { wave: 'triangle', secondaryWave: 'sawtooth', base: 39, ratio: 0.67 },
  electric: { wave: 'sine', secondaryWave: 'sine', base: 54, ratio: 2 },
  'v6-boost': { wave: 'sawtooth', secondaryWave: 'square', base: 38, ratio: 0.51 },
  v10: { wave: 'sawtooth', secondaryWave: 'triangle', base: 48, ratio: 0.83 },
  'flat-6': { wave: 'triangle', secondaryWave: 'sawtooth', base: 42, ratio: 0.5 },
  'inline-6-race': { wave: 'sawtooth', secondaryWave: 'triangle', base: 45, ratio: 0.67 },
  'v8-twin-turbo': { wave: 'sawtooth', secondaryWave: 'square', base: 36, ratio: 0.5 },
};

/**
 * Lightweight Web Audio API sound & menu synth controller.
 * Keeps zero external audio asset dependencies while making volume sliders,
 * SFX test buttons, and ambient showroom music immediately functional.
 */
class AudioEngine {
  private ctx: AudioContext | null = null;
  private musicOscA: OscillatorNode | null = null;
  private musicOscB: OscillatorNode | null = null;
  private musicGain: GainNode | null = null;
  private vehicleEngine: VehicleEngineVoice | null = null;

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;
    if (!this.ctx) {
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  public playUiClick(masterVol: number, sfxVol: number, pitch = 620): void {
    const gainValue = (masterVol / 100) * (sfxVol / 100) * 0.14;
    if (gainValue <= 0.001) return;
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(pitch, now);
    osc.frequency.exponentialRampToValueAtTime(pitch * 1.45, now + 0.055);

    gain.gain.setValueAtTime(gainValue, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.08);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.085);
  }

  public playEngineRevTest(masterVol: number, sfxVol: number): void {
    const gainValue = (masterVol / 100) * (sfxVol / 100) * 0.18;
    if (gainValue <= 0.001) return;
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const sub = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();

    osc.type = 'sawtooth';
    sub.type = 'triangle';

    osc.frequency.setValueAtTime(75, now);
    osc.frequency.exponentialRampToValueAtTime(240, now + 0.35);
    osc.frequency.exponentialRampToValueAtTime(95, now + 0.85);

    sub.frequency.setValueAtTime(38, now);
    sub.frequency.exponentialRampToValueAtTime(120, now + 0.35);
    sub.frequency.exponentialRampToValueAtTime(48, now + 0.85);

    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(650, now);
    filter.frequency.linearRampToValueAtTime(1400, now + 0.35);
    filter.frequency.linearRampToValueAtTime(480, now + 0.85);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(gainValue, now + 0.08);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.9);

    osc.connect(filter);
    sub.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);

    osc.start(now);
    sub.start(now);
    osc.stop(now + 0.92);
    sub.stop(now + 0.92);
  }

  /** Maintains one low-cost, vehicle-specific engine voice for the local driver. */
  public syncVehicleEngine(
    profile: VehicleEngineProfile,
    rpm: number,
    throttle: number,
    boosting: boolean,
    masterVol: number,
    sfxVol: number
  ): void {
    const ctx = this.ensureContext();
    if (!ctx) return;

    if (!this.vehicleEngine || this.vehicleEngine.profile !== profile) {
      this.stopVehicleEngine();
      const primary = ctx.createOscillator();
      const secondary = ctx.createOscillator();
      const filter = ctx.createBiquadFilter();
      const gain = ctx.createGain();
      const profileTune = ENGINE_TUNING[profile];
      primary.type = profileTune.wave;
      secondary.type = profileTune.secondaryWave;
      filter.type = 'lowpass';
      filter.Q.value = 0.65;
      gain.gain.value = 0;
      primary.connect(filter);
      secondary.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);
      primary.start();
      secondary.start();
      this.vehicleEngine = { profile, primary, secondary, filter, gain };
    }

    const voice = this.vehicleEngine;
    const tune = ENGINE_TUNING[profile];
    const safeRpm = Math.max(700, Math.min(9000, rpm));
    const normalized = safeRpm / 9000;
    const now = ctx.currentTime;
    const fundamental = profile === 'electric' ? tune.base + normalized * 760 : tune.base + normalized * 390;
    const pedal = Math.max(0, Math.min(1, throttle));
    voice.primary.frequency.setTargetAtTime(fundamental, now, 0.045);
    voice.secondary.frequency.setTargetAtTime(fundamental * tune.ratio, now, 0.045);
    voice.filter.frequency.setTargetAtTime(460 + normalized * 1700 + pedal * 650, now, 0.06);
    const volume = (masterVol / 100) * (sfxVol / 100);
    const level = volume * (0.009 + pedal * 0.035 + (boosting ? 0.012 : 0));
    voice.gain.gain.setTargetAtTime(level, now, 0.055);
  }

  public stopVehicleEngine(): void {
    if (!this.vehicleEngine) return;
    try {
      this.vehicleEngine.primary.stop();
      this.vehicleEngine.secondary.stop();
    } catch {
      // Ignore nodes that have already been stopped.
    }
    this.vehicleEngine = null;
  }

  public syncAmbientMusic(enabled: boolean, masterVol: number, musicVol: number): void {
    const targetGain = enabled ? (masterVol / 100) * (musicVol / 100) * 0.06 : 0;
    if (!enabled || targetGain <= 0.0005) {
      this.stopAmbientMusic();
      return;
    }

    const ctx = this.ensureContext();
    if (!ctx) return;

    if (!this.musicOscA || !this.musicOscB || !this.musicGain) {
      const oscA = ctx.createOscillator();
      const oscB = ctx.createOscillator();
      const filter = ctx.createBiquadFilter();
      const gain = ctx.createGain();

      oscA.type = 'sawtooth';
      oscB.type = 'sine';
      oscA.frequency.value = 55; // Deep A1 synth drone
      oscB.frequency.value = 110.2; // Slight detune for warmth

      filter.type = 'lowpass';
      filter.frequency.value = 280;

      gain.gain.value = targetGain;

      oscA.connect(filter);
      oscB.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);

      oscA.start();
      oscB.start();

      this.musicOscA = oscA;
      this.musicOscB = oscB;
      this.musicGain = gain;
    } else {
      this.musicGain.gain.setTargetAtTime(targetGain, ctx.currentTime, 0.08);
    }
  }

  public stopAmbientMusic(): void {
    try {
      this.musicOscA?.stop();
      this.musicOscB?.stop();
    } catch {
      // Ignore already-stopped nodes
    }
    this.musicOscA = null;
    this.musicOscB = null;
    this.musicGain = null;
  }
}

export const audioEngine = new AudioEngine();

