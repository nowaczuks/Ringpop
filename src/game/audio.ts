/**
 * Recorded sounds, generated with Mirelo. The raw takes live in sfx-src/ and
 * scripts/process-sfx.py cuts them into these files (public/sfx/ is copied
 * as-is into the build, so the paths are relative to index.html).
 */
const SAMPLE_FILES = {
  /** Seven takes of the ring break (a neon-crystal glass shatter); each break plays a random one. */
  pop: [1, 2, 3, 4, 5, 6, 7].map((i) => `sfx/pop-${i}.wav`),
  death: ['sfx/death.wav'],
  /** Beating the best score mid-run: light, so it does not distract. */
  recordLive: ['sfx/record-live.wav'],
  /** New best on the results screen: the big celebration. */
  recordFinal: ['sfx/record-final.wav'],
  /** Seven takes of a sharp glass hit over a quiet cymbal note (1 s); each bounce plays a random one. */
  bounce: [1, 2, 3, 4, 5, 6, 7].map((i) => `sfx/bounce-${i}.wav`),
  /** Short airy whoosh, once per press of a Magnetism pull. */
  swoosh: ['sfx/swoosh.wav'],
  /** Swelling airy whoosh (0.5 s, picked in the Mirelo playground), once per Gravity slam press. */
  slam: ['sfx/slam.wav'],
};
type SampleId = keyof typeof SAMPLE_FILES;

/**
 * Playback level of each recorded sound (before the master volume). Set by
 * measurement against the synth sounds: ring breaks land at the old synth
 * pop's punch (first 150 ms) with ~5 dB of peak headroom,
 * death a little above the old one, the live record chime ~2.5 dB under a
 * pop (it plays on top of one), the final fanfare clearly on top. A typical
 * bounce hits ~11 dB under a ring break (louder for hard hits, see bounce),
 * and both swooshes sit ~24 dB under one, so they never cover anything.
 */
const SAMPLE_GAIN: Record<SampleId, number> = {
  pop: 0.9,
  death: 0.45,
  recordLive: 0.28,
  recordFinal: 0.5,
  bounce: 0.41,
  swoosh: 0.048,
  slam: 0.045,
};

/** Sounds that only ever play one at a time: a new one fades the last out. */
const MONO: ReadonlySet<SampleId> = new Set<SampleId>(['slam']);

/**
 * WebAudio sound. Ring breaks, bounces, the tap swoosh, death and the record
 * fanfares are recorded samples; UI clicks and the start whoosh are
 * synthesised at runtime. Until the samples have loaded (or if they fail
 * to), synth versions play instead.
 */
export class Sound {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private muted = false;
  private lastBoost = 0;
  /** Sample files, fetched as soon as the game boots. */
  private files: Promise<Record<SampleId, ArrayBuffer[]>> | null = null;
  /** Decoded samples; a sound is missing until all of its takes decode. */
  private samples: Partial<Record<SampleId, AudioBuffer[]>> = {};
  /** Index of the take each sound played last, so it never repeats twice in a row. */
  private lastTake: Partial<Record<SampleId, number>> = {};
  /** The playing voice of each MONO sound. */
  private voices: Partial<Record<SampleId, { src: AudioBufferSourceNode; gain: GainNode }>> = {};

  constructor() {
    // Fetching needs no user gesture, so start right away; decoding waits
    // for the AudioContext (see ensure).
    this.files = this.fetchSamples();
  }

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
      void this.decodeSamples(ctx);
      return ctx;
    } catch {
      return null;
    }
  }

  private async fetchSamples(): Promise<Record<SampleId, ArrayBuffer[]>> {
    const entries = await Promise.all(
      (Object.keys(SAMPLE_FILES) as SampleId[]).map(async (id) => {
        const takes = await Promise.all(
          SAMPLE_FILES[id].map(async (path) => {
            try {
              const res = await fetch(path);
              return res.ok ? await res.arrayBuffer() : null;
            } catch {
              return null;
            }
          }),
        );
        return [id, takes.filter((t): t is ArrayBuffer => t !== null)] as const;
      }),
    );
    return Object.fromEntries(entries) as Record<SampleId, ArrayBuffer[]>;
  }

  private async decodeSamples(ctx: AudioContext): Promise<void> {
    if (!this.files) return;
    const files = await this.files;
    this.files = null;
    for (const id of Object.keys(files) as SampleId[]) {
      const buffers: AudioBuffer[] = [];
      for (const data of files[id]) {
        try {
          buffers.push(await ctx.decodeAudioData(data));
        } catch {
          /* unreadable file: that take is skipped */
        }
      }
      if (buffers.length > 0) this.samples[id] = buffers;
    }
  }

  /**
   * Play a random take of a recorded sound, never the same take twice in a
   * row, at SAMPLE_GAIN × `level`. Returns false when the sound is not
   * loaded, so the caller can fall back to its synth version.
   */
  private play(id: SampleId, level = 1): boolean {
    if (this.muted) return true;
    const ctx = this.ensure();
    const takes = this.samples[id];
    if (!ctx || !this.master || !takes) return false;
    let take = 0;
    if (takes.length > 1) {
      const last = this.lastTake[id];
      if (last === undefined) {
        take = Math.floor(Math.random() * takes.length);
      } else {
        // Pick from the other takes: skip over the one that just played.
        take = Math.floor(Math.random() * (takes.length - 1));
        if (take >= last) take += 1;
      }
    }
    this.lastTake[id] = take;
    const src = ctx.createBufferSource();
    src.buffer = takes[take];
    const gain = ctx.createGain();
    gain.gain.value = SAMPLE_GAIN[id] * level;
    src.connect(gain);
    gain.connect(this.master);
    if (MONO.has(id)) {
      // Restarted before it ends (a quick second slam): fade the old one out
      // quickly instead of stacking two swooshes.
      const prev = this.voices[id];
      if (prev) {
        prev.gain.gain.setTargetAtTime(0, ctx.currentTime, 0.03);
        prev.src.stop(ctx.currentTime + 0.2);
      }
      this.voices[id] = { src, gain };
      src.onended = () => {
        if (this.voices[id]?.src === src) delete this.voices[id];
      };
    }
    src.start();
    return true;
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

  /**
   * Ball hits a wall: a random crystal note. `intensity` (0-1, the rebound
   * speed relative to max speed) sets the volume, so soft touches ring
   * quietly and hard hits ring out.
   */
  bounce(intensity = 0.5): void {
    const k = Math.max(0, Math.min(1, intensity));
    if (this.play('bounce', 0.4 + 0.6 * k)) return;
    this.tone({
      freq: 150 + k * 130,
      endFreq: 95 + k * 60,
      dur: 0.07,
      type: 'sine',
      gain: 0.05 + k * 0.035,
    });
    this.noise({ dur: 0.035, type: 'highpass', freq: 2400, gain: 0.018 + k * 0.02 });
  }

  /** A Magnetism pull: a short quiet swoosh. */
  boost(): void {
    const now = performance.now();
    if (now - this.lastBoost < 90) return;
    this.lastBoost = now;
    if (this.play('swoosh')) return;
    this.synthTap();
  }

  /** A Gravity slam: a quiet swoosh that swells over half a second. */
  slam(): void {
    if (this.play('slam')) return;
    this.synthTap();
  }

  private synthTap(): void {
    this.noise({ dur: 0.09, type: 'bandpass', freq: 700, endFreq: 2100, q: 1.2, gain: 0.028 });
    this.tone({ freq: 220, endFreq: 330, dur: 0.08, type: 'triangle', gain: 0.02 });
  }

  /** A ring breaks: a random one of the seven pop takes. */
  pop(step = 0): void {
    if (this.play('pop')) return;
    this.synthPop(step);
  }

  /** The ball is destroyed. */
  death(): void {
    if (this.play('death')) return;
    this.synthDeath();
  }

  /** The run just beat the best score (plays mid-game, over the pop). */
  recordLive(): void {
    if (this.play('recordLive')) return;
    this.synthRecord();
  }

  /** Results screen for a new best score. */
  recordFinal(): void {
    if (this.play('recordFinal')) return;
    this.synthRecord();
  }

  // Synth fallbacks, used until the samples have loaded.

  private synthPop(step: number): void {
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

  private synthDeath(): void {
    this.tone({ freq: 150, endFreq: 34, dur: 0.65, type: 'sawtooth', gain: 0.22, filter: 'lowpass', filterFreq: 700, filterEnd: 120 });
    this.tone({ freq: 78, endFreq: 28, dur: 0.8, type: 'sine', gain: 0.3 });
    this.noise({ dur: 0.55, type: 'lowpass', freq: 1400, endFreq: 90, q: 0.4, gain: 0.2 });
    this.tone({ freq: 520, endFreq: 130, dur: 0.3, type: 'square', gain: 0.04, delay: 0.06 });
  }

  private synthRecord(): void {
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
