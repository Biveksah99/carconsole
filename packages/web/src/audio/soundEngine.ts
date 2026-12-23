/**
 * Procedural Web Audio racing sound engine.
 * Synthesizes dynamic engine harmonics, tire squeal, wind rush,
 * gear shift pops, collision impacts, countdown tones, and finish fanfare.
 */
export class SoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private engineOsc1: OscillatorNode | null = null;
  private engineOsc2: OscillatorNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;
  private engineGain: GainNode | null = null;
  private squealFilter: BiquadFilterNode | null = null;
  private squealGain: GainNode | null = null;
  private windFilter: BiquadFilterNode | null = null;
  private windGain: GainNode | null = null;
  private unlocked = false;
  private muted = false;
  private volume = 0.65;
  private lastGear = 1;
  private lastCountdownStep = -1;

  unlock(): void {
    if (this.unlocked) {
      if (this.ctx?.state === 'suspended') {
        void this.ctx.resume();
      }
      return;
    }
    try {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : this.volume;
      this.masterGain.connect(this.ctx.destination);

      // Engine synth (dual detuned sawtooth/triangle through warm low-pass)
      this.engineOsc1 = this.ctx.createOscillator();
      this.engineOsc2 = this.ctx.createOscillator();
      this.engineOsc1.type = 'sawtooth';
      this.engineOsc2.type = 'triangle';
      this.engineOsc1.frequency.value = 65;
      this.engineOsc2.frequency.value = 130;

      this.engineFilter = this.ctx.createBiquadFilter();
      this.engineFilter.type = 'lowpass';
      this.engineFilter.frequency.value = 340;
      this.engineFilter.Q.value = 3.2;

      this.engineGain = this.ctx.createGain();
      this.engineGain.gain.value = 0;

      this.engineOsc1.connect(this.engineFilter);
      this.engineOsc2.connect(this.engineFilter);
      this.engineFilter.connect(this.engineGain);
      this.engineGain.connect(this.masterGain);

      this.engineOsc1.start();
      this.engineOsc2.start();

      // Shared white noise buffer for tire squeal & wind
      const bufferSize = this.ctx.sampleRate * 2;
      const noiseBuffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
      const data = noiseBuffer.getChannelData(0);
      for (let i = 0; i < bufferSize; i++) {
        data[i] = Math.random() * 2 - 1;
      }

      // Tire squeal bandpass noise
      const squealSrc = this.ctx.createBufferSource();
      squealSrc.buffer = noiseBuffer;
      squealSrc.loop = true;
      this.squealFilter = this.ctx.createBiquadFilter();
      this.squealFilter.type = 'bandpass';
      this.squealFilter.frequency.value = 1480;
      this.squealFilter.Q.value = 9.0;
      this.squealGain = this.ctx.createGain();
      this.squealGain.gain.value = 0;
      squealSrc.connect(this.squealFilter);
      this.squealFilter.connect(this.squealGain);
      this.squealGain.connect(this.masterGain);
      squealSrc.start();

      // Wind rush lowpass noise
      const windSrc = this.ctx.createBufferSource();
      windSrc.buffer = noiseBuffer;
      windSrc.loop = true;
      this.windFilter = this.ctx.createBiquadFilter();
      this.windFilter.type = 'lowpass';
      this.windFilter.frequency.value = 420;
      this.windGain = this.ctx.createGain();
      this.windGain.gain.value = 0;
      windSrc.connect(this.windFilter);
      this.windFilter.connect(this.windGain);
      this.windGain.connect(this.masterGain);
      windSrc.start();

      this.unlocked = true;
    } catch {
      // Ignore audio failures on restricted environments
    }
  }

  setVolume(vol: number): void {
    this.volume = Math.max(0, Math.min(1, vol));
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.muted ? 0 : this.volume, this.ctx.currentTime, 0.04);
    }
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(muted ? 0 : this.volume, this.ctx.currentTime, 0.04);
    }
  }

  isMuted(): boolean {
    return this.muted;
  }

  getVolume(): number {
    return this.volume;
  }

  updateTelemetry(params: {
    active: boolean;
    rpm: number;
    throttle: number;
    speedKmh: number;
    slipRatio: number;
    gear: number;
    collisionIntensity: number;
  }): void {
    if (!this.unlocked || !this.ctx || !this.engineOsc1 || !this.engineOsc2 || !this.engineFilter || !this.engineGain) {
      return;
    }
    const now = this.ctx.currentTime;
    if (!params.active) {
      this.engineGain.gain.setTargetAtTime(0, now, 0.08);
      this.squealGain?.gain.setTargetAtTime(0, now, 0.08);
      this.windGain?.gain.setTargetAtTime(0, now, 0.08);
      return;
    }

    const baseFreq = 42 + (params.rpm / 8500) * 195;
    this.engineOsc1.frequency.setTargetAtTime(baseFreq, now, 0.03);
    this.engineOsc2.frequency.setTargetAtTime(baseFreq * 1.99, now, 0.03);
    this.engineFilter.frequency.setTargetAtTime(240 + params.throttle * 680 + (params.rpm / 8500) * 900, now, 0.04);
    this.engineGain.gain.setTargetAtTime(0.055 + params.throttle * 0.085, now, 0.04);

    // Tire squeal
    const squealAmt = params.speedKmh > 22 && params.slipRatio > 0.34 ? Math.min(0.11, (params.slipRatio - 0.3) * 0.16) : 0;
    this.squealGain?.gain.setTargetAtTime(squealAmt, now, 0.05);

    // Wind rush
    const windAmt = Math.min(0.07, Math.pow(params.speedKmh / 290, 2) * 0.08);
    this.windGain?.gain.setTargetAtTime(windAmt, now, 0.08);
    this.windFilter?.frequency.setTargetAtTime(280 + params.speedKmh * 3.8, now, 0.08);

    // Gear shift blip
    if (params.gear !== this.lastGear && params.gear > 0 && params.speedKmh > 15) {
      this.playShiftCue();
    }
    this.lastGear = params.gear;

    // Collision thud
    if (params.collisionIntensity > 0.25) {
      this.playCollision(params.collisionIntensity);
    }
  }

  playCountdown(step: number): void {
    if (!this.unlocked || !this.ctx || !this.masterGain) return;
    if (step === this.lastCountdownStep) return;
    this.lastCountdownStep = step;

    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    const isGo = step === 0;
    osc.frequency.setValueAtTime(isGo ? 880 : 440, now);
    g.gain.setValueAtTime(0.22, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + (isGo ? 0.52 : 0.22));
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + (isGo ? 0.55 : 0.25));
  }

  resetCountdown(): void {
    this.lastCountdownStep = -1;
  }

  playShiftCue(): void {
    if (!this.unlocked || !this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(160, now);
    osc.frequency.exponentialRampToValueAtTime(75, now + 0.08);
    g.gain.setValueAtTime(0.11, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.1);
  }

  playCollision(intensity = 0.6): void {
    if (!this.unlocked || !this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(125, now);
    osc.frequency.exponentialRampToValueAtTime(34, now + 0.16);
    g.gain.setValueAtTime(Math.min(0.28, intensity * 0.26), now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.2);
  }

  playFinishFanfare(): void {
    if (!this.unlocked || !this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((freq, i) => {
      if (!this.ctx || !this.masterGain) return;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'triangle';
      const t = now + i * 0.11;
      osc.frequency.setValueAtTime(freq, t);
      g.gain.setValueAtTime(0.18, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.55);
      osc.connect(g);
      g.connect(this.masterGain);
      osc.start(t);
      osc.stop(t + 0.6);
    });
  }

  playClick(): void {
    if (!this.unlocked || !this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(620, now);
    osc.frequency.exponentialRampToValueAtTime(420, now + 0.045);
    g.gain.setValueAtTime(0.08, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.05);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.06);
  }
}

export const soundEngine = new SoundEngine();
