import { EngineProfile, GameSettings, SurfaceType, WeatherType } from '../types/game';

interface AudioUpdateParams {
  rpm: number;
  maxRpm: number;
  throttle: number;
  speedKmh: number;
  slipAmount: number;
  surface: SurfaceType;
  nitroActive: boolean;
  weather: WeatherType;
  active: boolean; // true during driving/intro, false in paused/garage
  musicMode: 'menu' | 'race' | 'none';
}

export class AudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private engineGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;
  private musicGain: GainNode | null = null;

  // Engine oscillators
  private oscPrimary: OscillatorNode | null = null;
  private oscHarmonic: OscillatorNode | null = null;
  private oscSub: OscillatorNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;

  // Noise loops (tire screech, gravel rumble, nitro, rain)
  private tireGain: GainNode | null = null;
  private tireFilter: BiquadFilterNode | null = null;
  private dirtGain: GainNode | null = null;
  private nitroGain: GainNode | null = null;
  private rainGain: GainNode | null = null;

  // Dual-tone car horn
  private hornGain: GainNode | null = null;
  private hornOscA: OscillatorNode | null = null;
  private hornOscB: OscillatorNode | null = null;

  private profile: EngineProfile = 'v12_hyper';
  private initialized = false;
  private settings: GameSettings | null = null;
  private musicTimer = 0;
  private musicStep = 0;
  private thunderTimer = 10;

  public unlock(): void {
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext })
          .webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
      this.setupGraph();
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  private createNoiseBuffer(ctx: AudioContext, seconds = 2): AudioBuffer {
    const length = Math.floor(ctx.sampleRate * seconds);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buffer;
  }

  private setupGraph(): void {
    if (!this.ctx || this.initialized) return;
    const ctx = this.ctx;

    this.masterGain = ctx.createGain();
    this.masterGain.gain.value = 0.0;
    this.masterGain.connect(ctx.destination);

    this.engineGain = ctx.createGain();
    this.engineGain.gain.value = 0.0;
    this.engineGain.connect(this.masterGain);

    this.sfxGain = ctx.createGain();
    this.sfxGain.gain.value = 0.8;
    this.sfxGain.connect(this.masterGain);

    this.musicGain = ctx.createGain();
    this.musicGain.gain.value = 0.35;
    this.musicGain.connect(this.masterGain);

    // Engine synth chain
    this.engineFilter = ctx.createBiquadFilter();
    this.engineFilter.type = 'lowpass';
    this.engineFilter.frequency.value = 420;
    this.engineFilter.Q.value = 2.4;
    this.engineFilter.connect(this.engineGain);

    this.oscPrimary = ctx.createOscillator();
    this.oscPrimary.type = 'sawtooth';
    this.oscPrimary.frequency.value = 65;

    this.oscHarmonic = ctx.createOscillator();
    this.oscHarmonic.type = 'triangle';
    this.oscHarmonic.frequency.value = 130;

    this.oscSub = ctx.createOscillator();
    this.oscSub.type = 'sine';
    this.oscSub.frequency.value = 32.5;

    const primGain = ctx.createGain();
    primGain.gain.value = 0.45;
    const harmGain = ctx.createGain();
    harmGain.gain.value = 0.28;
    const subGain = ctx.createGain();
    subGain.gain.value = 0.35;

    this.oscPrimary.connect(primGain).connect(this.engineFilter);
    this.oscHarmonic.connect(harmGain).connect(this.engineFilter);
    this.oscSub.connect(subGain).connect(this.engineFilter);

    this.oscPrimary.start();
    this.oscHarmonic.start();
    this.oscSub.start();

    const noiseBuffer = this.createNoiseBuffer(ctx, 2);

    // Tire screech noise loop
    const tireSrc = ctx.createBufferSource();
    tireSrc.buffer = noiseBuffer;
    tireSrc.loop = true;
    this.tireFilter = ctx.createBiquadFilter();
    this.tireFilter.type = 'bandpass';
    this.tireFilter.frequency.value = 1400;
    this.tireFilter.Q.value = 4.5;
    this.tireGain = ctx.createGain();
    this.tireGain.gain.value = 0;
    tireSrc.connect(this.tireFilter).connect(this.tireGain).connect(this.sfxGain);
    tireSrc.start();

    // Dirt / Gravel rumble
    const dirtSrc = ctx.createBufferSource();
    dirtSrc.buffer = noiseBuffer;
    dirtSrc.loop = true;
    const dirtFilter = ctx.createBiquadFilter();
    dirtFilter.type = 'lowpass';
    dirtFilter.frequency.value = 260;
    this.dirtGain = ctx.createGain();
    this.dirtGain.gain.value = 0;
    dirtSrc.connect(dirtFilter).connect(this.dirtGain).connect(this.sfxGain);
    dirtSrc.start();

    // Nitro turbine whoosh
    const nitroSrc = ctx.createBufferSource();
    nitroSrc.buffer = noiseBuffer;
    nitroSrc.loop = true;
    const nitroFilter = ctx.createBiquadFilter();
    nitroFilter.type = 'bandpass';
    nitroFilter.frequency.value = 820;
    nitroFilter.Q.value = 1.6;
    this.nitroGain = ctx.createGain();
    this.nitroGain.gain.value = 0;
    nitroSrc.connect(nitroFilter).connect(this.nitroGain).connect(this.sfxGain);
    nitroSrc.start();

    // Rain ambience
    const rainSrc = ctx.createBufferSource();
    rainSrc.buffer = noiseBuffer;
    rainSrc.loop = true;
    const rainFilter = ctx.createBiquadFilter();
    rainFilter.type = 'highpass';
    rainFilter.frequency.value = 1100;
    this.rainGain = ctx.createGain();
    this.rainGain.gain.value = 0;
    rainSrc.connect(rainFilter).connect(this.rainGain).connect(this.sfxGain);
    rainSrc.start();

    // Dual-tone supercar horn (415Hz + 523Hz resonant chord)
    this.hornGain = ctx.createGain();
    this.hornGain.gain.value = 0;
    const hornFilter = ctx.createBiquadFilter();
    hornFilter.type = 'lowpass';
    hornFilter.frequency.value = 1450;
    this.hornOscA = ctx.createOscillator();
    this.hornOscA.type = 'sawtooth';
    this.hornOscA.frequency.value = 415.3;
    this.hornOscB = ctx.createOscillator();
    this.hornOscB.type = 'sawtooth';
    this.hornOscB.frequency.value = 523.25;
    this.hornOscA.connect(hornFilter);
    this.hornOscB.connect(hornFilter);
    hornFilter.connect(this.hornGain).connect(this.sfxGain);
    this.hornOscA.start();
    this.hornOscB.start();

    this.initialized = true;
    if (this.settings) {
      this.applySettings(this.settings);
    }
  }

  public setEngineProfile(profile: EngineProfile): void {
    this.profile = profile;
    if (!this.oscPrimary || !this.oscHarmonic) return;
    switch (profile) {
      case 'v12_hyper':
        this.oscPrimary.type = 'sawtooth';
        this.oscHarmonic.type = 'sawtooth';
        break;
      case 'v8_muscle':
      case 'classic_v8':
        this.oscPrimary.type = 'square';
        this.oscHarmonic.type = 'sawtooth';
        break;
      case 'offroad_diesel':
        this.oscPrimary.type = 'triangle';
        this.oscHarmonic.type = 'square';
        break;
      default:
        this.oscPrimary.type = 'sawtooth';
        this.oscHarmonic.type = 'triangle';
    }
  }

  public applySettings(settings: GameSettings): void {
    this.settings = settings;
    if (!this.ctx || !this.initialized) return;
    const t = this.ctx.currentTime;
    const master = settings.muted ? 0 : settings.masterVolume;
    this.masterGain?.gain.setTargetAtTime(master, t, 0.05);
    this.sfxGain?.gain.setTargetAtTime(settings.sfxVolume, t, 0.05);
    this.musicGain?.gain.setTargetAtTime(settings.musicVolume * 0.45, t, 0.08);
  }

  public triggerGearShift(): void {
    if (!this.ctx || !this.sfxGain || this.settings?.muted) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(140, t);
    osc.frequency.exponentialRampToValueAtTime(52, t + 0.09);
    g.gain.setValueAtTime(0.18, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.11);
    osc.connect(g).connect(this.sfxGain);
    osc.start(t);
    osc.stop(t + 0.12);
  }

  public triggerCollision(intensity = 0.7): void {
    if (!this.ctx || !this.sfxGain || this.settings?.muted) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(110 + intensity * 60, t);
    osc.frequency.exponentialRampToValueAtTime(32, t + 0.22);
    g.gain.setValueAtTime(Math.min(0.45, 0.18 + intensity * 0.3), t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.24);
    osc.connect(g).connect(this.sfxGain);
    osc.start(t);
    osc.stop(t + 0.25);
  }

  public triggerThunder(): void {
    if (!this.ctx || !this.sfxGain || this.settings?.muted) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(68, t);
    osc.frequency.exponentialRampToValueAtTime(28, t + 1.4);
    g.gain.setValueAtTime(0.01, t);
    g.gain.linearRampToValueAtTime(0.22, t + 0.12);
    g.gain.exponentialRampToValueAtTime(0.001, t + 1.6);
    osc.connect(g).connect(this.sfxGain);
    osc.start(t);
    osc.stop(t + 1.65);
  }

  public setHorn(active: boolean): void {
    if (!this.ctx || !this.hornGain) return;
    const t = this.ctx.currentTime;
    const target = active && !this.settings?.muted ? 0.24 : 0.0;
    this.hornGain.gain.setTargetAtTime(target, t, 0.02);
  }

  public triggerSignalTick(highTone: boolean): void {
    if (!this.ctx || !this.sfxGain || this.settings?.muted) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(highTone ? 980 : 720, t);
    g.gain.setValueAtTime(0.08, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.025);
    osc.connect(g).connect(this.sfxGain);
    osc.start(t);
    osc.stop(t + 0.03);
  }

  public triggerExhaustPop(): void {
    if (!this.ctx || !this.sfxGain || this.settings?.muted) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(165, t);
    osc.frequency.exponentialRampToValueAtTime(38, t + 0.075);
    g.gain.setValueAtTime(0.22, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.085);
    osc.connect(g).connect(this.sfxGain);
    osc.start(t);
    osc.stop(t + 0.09);
  }

  private getProfileMultiplier(): number {
    switch (this.profile) {
      case 'v12_hyper':
        return 1.32;
      case 'v10_super':
        return 1.22;
      case 'turbo_sport':
        return 1.08;
      case 'flat4_rally':
        return 1.02;
      case 'v8_muscle':
        return 0.78;
      case 'classic_v8':
        return 0.84;
      case 'offroad_diesel':
        return 0.65;
    }
  }

  public update(dt: number, params: AudioUpdateParams): void {
    if (!this.ctx || !this.initialized || this.ctx.state !== 'running') return;
    const t = this.ctx.currentTime;
    const engVol = this.settings?.engineVolume ?? 0.8;

    // Engine pitch & harmonic filter
    if (params.active) {
      const rpmNorm = Math.max(0.1, Math.min(1.05, params.rpm / Math.max(1, params.maxRpm)));
      const baseHz = (42 + rpmNorm * 165) * this.getProfileMultiplier();
      this.oscPrimary?.frequency.setTargetAtTime(baseHz, t, 0.03);
      this.oscHarmonic?.frequency.setTargetAtTime(baseHz * 2.01, t, 0.03);
      this.oscSub?.frequency.setTargetAtTime(baseHz * 0.5, t, 0.03);

      const cutoff = 280 + rpmNorm * 1400 + params.throttle * 650;
      this.engineFilter?.frequency.setTargetAtTime(cutoff, t, 0.04);

      const gain = (0.12 + params.throttle * 0.14 + rpmNorm * 0.08) * engVol;
      this.engineGain?.gain.setTargetAtTime(gain, t, 0.05);
    } else {
      this.engineGain?.gain.setTargetAtTime(0.0, t, 0.08);
    }

    // Tire screech on asphalt/wet when slipping
    const isOffroad = params.surface === 'dirt' || params.surface === 'sand' || params.surface === 'grass';
    const tireAmt =
      params.active && !isOffroad && params.speedKmh > 25
        ? Math.max(0, Math.min(0.24, (params.slipAmount - 0.18) * 0.35))
        : 0;
    this.tireGain?.gain.setTargetAtTime(tireAmt, t, 0.04);
    if (this.tireFilter) {
      this.tireFilter.frequency.setTargetAtTime(1250 + params.speedKmh * 3.5, t, 0.05);
    }

    // Dirt / sand gravel rumble
    const dirtAmt =
      params.active && isOffroad && params.speedKmh > 12
        ? Math.min(0.22, (params.speedKmh / 160) * 0.2)
        : 0;
    this.dirtGain?.gain.setTargetAtTime(dirtAmt, t, 0.06);

    // Nitro boost sound
    const nitroAmt = params.active && params.nitroActive ? 0.25 : 0;
    this.nitroGain?.gain.setTargetAtTime(nitroAmt, t, 0.05);

    // Weather rain & thunder
    let rainTarget = 0;
    if (params.weather === 'rain') rainTarget = 0.08;
    else if (params.weather === 'heavy_rain') rainTarget = 0.16;
    else if (params.weather === 'storm') rainTarget = 0.22;
    this.rainGain?.gain.setTargetAtTime(rainTarget, t, 0.25);

    if (params.weather === 'storm') {
      this.thunderTimer -= dt;
      if (this.thunderTimer <= 0) {
        this.thunderTimer = 11 + Math.random() * 14;
        this.triggerThunder();
      }
    }

    // Procedural synthwave / atmospheric music pulse
    if (params.musicMode !== 'none' && !this.settings?.muted && (this.settings?.musicVolume ?? 0.45) > 0.01) {
      const stepDur = params.musicMode === 'race' ? 0.18 : 0.34;
      this.musicTimer += dt;
      if (this.musicTimer >= stepDur) {
        this.musicTimer -= stepDur;
        this.playMusicStep(params.musicMode);
        this.musicStep = (this.musicStep + 1) % 16;
      }
    }
  }

  private playMusicStep(mode: 'menu' | 'race'): void {
    if (!this.ctx || !this.musicGain) return;
    const t = this.ctx.currentTime;
    // D minor pentatonic / Horizon-style uplifting electronic progression
    const bassNotes = [73.42, 73.42, 87.31, 87.31, 65.41, 65.41, 82.41, 98.0];
    const arpNotes = [293.66, 349.23, 440.0, 523.25, 587.33, 440.0, 349.23, 392.0];

    const bIdx = Math.floor(this.musicStep / 2) % bassNotes.length;
    if (mode === 'race' || this.musicStep % 2 === 0) {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = mode === 'race' ? 'sawtooth' : 'sine';
      const freq = bassNotes[bIdx];
      osc.frequency.setValueAtTime(freq, t);

      const filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = mode === 'race' ? 520 : 280;

      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(mode === 'race' ? 0.16 : 0.12, t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.001, t + (mode === 'race' ? 0.16 : 0.3));

      osc.connect(filter).connect(g).connect(this.musicGain);
      osc.start(t);
      osc.stop(t + 0.32);
    }

    // Crisp arpeggio accent
    if (this.musicStep % 2 === 1 || mode === 'race') {
      const aOsc = this.ctx.createOscillator();
      const aGain = this.ctx.createGain();
      aOsc.type = 'triangle';
      aOsc.frequency.setValueAtTime(arpNotes[this.musicStep % arpNotes.length], t);
      aGain.gain.setValueAtTime(0.001, t);
      aGain.gain.linearRampToValueAtTime(mode === 'race' ? 0.08 : 0.05, t + 0.015);
      aGain.gain.exponentialRampToValueAtTime(0.001, t + 0.22);
      aOsc.connect(aGain).connect(this.musicGain);
      aOsc.start(t);
      aOsc.stop(t + 0.24);
    }
  }

  public dispose(): void {
    try {
      this.oscPrimary?.stop();
      this.oscHarmonic?.stop();
      this.oscSub?.stop();
      this.hornOscA?.stop();
      this.hornOscB?.stop();
      this.ctx?.close();
    } catch {
      // Ignore cleanup errors
    }
  }
}
