/**
 * Tiny WebAudio synth. Everything is generated at runtime, so the game
 * ships without a single audio asset and still gets punchy, layered sound.
 */
export class Sound {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private muted = false;
  private lastBoost = 0;

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(muted ? 0 : 0.7, this.ctx.currentTime, 0.02);
    }
  }

  get isMuted(): boolean {
    return this.muted;
  }

  /** Must be called from a user gesture the first time. */
  unlock(): void {
    const ctx = this.ensure();
    if (ctx && ctx.state === 'suspended') void ctx.resume();
  }

  private ensure(): AudioContext | null {
    if (this.ctx) return this.ctx;
    try {
      const Ctor =
        window.AudioContext ??
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return null;
      const ctx = new Ctor();
      const master = ctx.createGain();
      master.gain.value = this.muted ? 0 : 0.7;
      master.connect(ctx.destination);
      this.ctx = ctx;
      this.master = master;

      const len = Math.floor(ctx.sampleRate * 1.2);
      const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < len; i += 1) data[i] = Math.random() * 2 - 1;
      this.noiseBuffer = buffer;
      return ctx;
    } catch {
      return null;
    }
  }

  private tone(opts: {
    freq: number;
    endFreq?: number;
    dur: number;
    type?: OscillatorType;
    gain?: number;
    delay?: number;
    attack?: number;
    pan?: number;
    filter?: BiquadFilterType;
    filterFreq?: number;
    filterEnd?: number;
  }): void {
    if (this.muted) return;
    const ctx = this.ensure();
    if (!ctx || !this.master) return;
    const {
      freq,
      endFreq,
      dur,
      type = 'sine',
      gain = 0.1,
      delay = 0,
      attack = 0.006,
      pan = 0,
      filter,
      filterFreq,
      filterEnd,
    } = opts;
    const t0 = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(20, freq), t0);
    if (endFreq !== undefined) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), t0 + dur);
    }

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, t0);
    env.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), t0 + attack);
    env.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);

    let out: AudioNode = osc;
    if (filter && filterFreq !== undefined) {
      const f = ctx.createBiquadFilter();
      f.type = filter;
      f.frequency.setValueAtTime(filterFreq, t0);
      if (filterEnd !== undefined) {
        f.frequency.exponentialRampToValueAtTime(Math.max(30, filterEnd), t0 + dur);
      }
      out.connect(f);
      out = f;
    }

    if (pan !== 0 && ctx.createStereoPanner) {
      const p = ctx.createStereoPanner();
      p.pan.value = Math.max(-1, Math.min(1, pan));
      out.connect(p);
      out = p;
    }

    out.connect(env);
    env.connect(this.master);
    osc.start(t0);
    osc.stop(t0 + dur + 0.03);
  }

  private noise(opts: {
    dur: number;
    gain?: number;
    delay?: number;
    type?: BiquadFilterType;
    freq?: number;
    endFreq?: number;
    q?: number;
    pan?: number;
  }): void {
    if (this.muted) return;
    const ctx = this.ensure();
    if (!ctx || !this.master || !this.noiseBuffer) return;
    const {
      dur,
      gain = 0.08,
      delay = 0,
      type = 'bandpass',
      freq = 1200,
      endFreq,
      q = 0.8,
      pan = 0,
    } = opts;
    const t0 = ctx.currentTime + delay;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.loop = true;

    const filter = ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.setValueAtTime(freq, t0);
    if (endFreq !== undefined) {
      filter.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), t0 + dur);
    }
    filter.Q.value = q;

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, t0);
    env.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), t0 + 0.008);
    env.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);

    let out: AudioNode = filter;
    if (pan !== 0 && ctx.createStereoPanner) {
      const p = ctx.createStereoPanner();
      p.pan.value = Math.max(-1, Math.min(1, pan));
      filter.connect(p);
      out = p;
    }

    src.connect(filter);
    out.connect(env);
    env.connect(this.master);
    src.start(t0, Math.random() * 0.5);
    src.stop(t0 + dur + 0.03);
  }

  click(): void {
    this.tone({ freq: 660, endFreq: 980, dur: 0.055, type: 'triangle', gain: 0.045 });
  }

  whoosh(): void {
    this.noise({ dur: 0.3, type: 'bandpass', freq: 420, endFreq: 2600, q: 0.6, gain: 0.055 });
    this.tone({ freq: 180, endFreq: 420, dur: 0.28, type: 'sine', gain: 0.035 });
  }

  bounce(intensity = 0.5): void {
    const k = Math.max(0, Math.min(1, intensity));
    this.tone({
      freq: 150 + k * 130,
      endFreq: 95 + k * 60,
      dur: 0.07,
      type: 'sine',
      gain: 0.05 + k * 0.035,
    });
    this.noise({ dur: 0.035, type: 'highpass', freq: 2400, gain: 0.018 + k * 0.02 });
  }

  boost(): void {
    const now = performance.now();
    if (now - this.lastBoost < 90) return;
    this.lastBoost = now;
    this.noise({ dur: 0.09, type: 'bandpass', freq: 700, endFreq: 2100, q: 1.2, gain: 0.028 });
    this.tone({ freq: 220, endFreq: 330, dur: 0.08, type: 'triangle', gain: 0.02 });
  }

  pop(step = 0): void {
    const lift = Math.pow(2, Math.min(step, 12) / 22);
    this.tone({ freq: 420 * lift, endFreq: 62, dur: 0.19, type: 'sine', gain: 0.3 });
    this.tone({ freq: 210 * lift, endFreq: 50, dur: 0.23, type: 'triangle', gain: 0.12 });
    this.noise({ dur: 0.13, type: 'bandpass', freq: 2100, endFreq: 420, q: 0.7, gain: 0.1 });
    this.tone({
      freq: 1040 * lift,
      endFreq: 1560 * lift,
      dur: 0.12,
      type: 'sine',
      gain: 0.05,
      delay: 0.02,
    });
    this.tone({
      freq: 1560 * lift,
      endFreq: 2360 * lift,
      dur: 0.09,
      type: 'triangle',
      gain: 0.025,
      delay: 0.04,
    });
  }

  death(): void {
    this.tone({ freq: 150, endFreq: 34, dur: 0.65, type: 'sawtooth', gain: 0.22, filter: 'lowpass', filterFreq: 700, filterEnd: 120 });
    this.tone({ freq: 78, endFreq: 28, dur: 0.8, type: 'sine', gain: 0.3 });
    this.noise({ dur: 0.55, type: 'lowpass', freq: 1400, endFreq: 90, q: 0.4, gain: 0.2 });
    this.tone({ freq: 520, endFreq: 130, dur: 0.3, type: 'square', gain: 0.04, delay: 0.06 });
  }

  record(): void {
    const notes = [523.25, 659.25, 783.99, 1046.5, 1318.5];
    notes.forEach((freq, i) => {
      this.tone({
        freq,
        dur: 0.26,
        type: 'triangle',
        gain: 0.075 - i * 0.008,
        delay: i * 0.085,
      });
      this.tone({
        freq: freq * 2,
        dur: 0.18,
        type: 'sine',
        gain: 0.022,
        delay: i * 0.085 + 0.01,
      });
    });
    this.noise({ dur: 0.5, type: 'highpass', freq: 3800, gain: 0.022, delay: 0.1 });
  }

  gameOverTone(): void {
    this.tone({ freq: 330, endFreq: 220, dur: 0.3, type: 'triangle', gain: 0.05, delay: 0.05 });
    this.tone({ freq: 220, endFreq: 146, dur: 0.45, type: 'sine', gain: 0.06, delay: 0.24 });
  }
}
