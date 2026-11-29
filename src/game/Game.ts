import { Sound } from './audio';
import { haptic } from './haptics';
import {
  TAU,
  clamp,
  easeOutBack,
  easeOutCubic,
  inArc,
  norm,
  pick,
  rand,
} from './math';
import { MODES, type GameMode, type ModeId } from './modes';
import { getBest, submitScore } from './storage';

export type GamePhase = 'menu' | 'playing' | 'dying' | 'gameover';

export interface GameOverResult {
  score: number;
  best: number;
  record: boolean;
  mode: ModeId;
}

export interface GameCallbacks {
  onScore?: (score: number) => void;
  onRecord?: (score: number) => void;
  onGameOver?: (result: GameOverResult) => void;
}

interface Arc {
  start: number;
  size: number;
}

interface Ring {
  x: number;
  y: number;
  radius: number;
  /** Radius this ring is easing toward (used when rings shift inward). */
  targetRadius: number;
  /** 0 = active centre ring, 1/2 = preview rings outside it. */
  slot: number;
  radiusJitter: number;
  thickness: number;
  rotation: number;
  spin: number;
  /** Safe breaches, sorted by local start angle. */
  gaps: Arc[];
  hazards: Arc[];
  hue: number;
  hue2: number;
  color: string;
  color2: string;
  appear: number;
  age: number;
  hazardArmed: number;
}

interface Ball {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  trail: { x: number; y: number; a: number }[];
}

type ParticleKind = 'spark' | 'shard' | 'ripple' | 'text' | 'confetti';

interface Particle {
  kind: ParticleKind;
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
  color: string;
  drag: number;
  gravity: number;
  rot: number;
  vr: number;
  len: number;
  thick: number;
  maxRadius: number;
  text: string;
  delay: number;
}

interface Dust {
  x: number;
  y: number;
  r: number;
  vx: number;
  vy: number;
  phase: number;
  alpha: number;
}

const CONFETTI = ['#fbbf24', '#f472b6', '#5eead4', '#a78bfa', '#f87171', '#fde68a'];

/** Share of the bounce-chaos lean that carries over to the next bounce. */
const BOUNCE_LEAN_MEMORY = 0.85;

/** Menu demo: seconds a ring holds the ball before bounces seek a breach. */
const MENU_SEEK_AFTER = 4;

const makeParticle = (overrides: Partial<Particle> & Pick<Particle, 'kind' | 'x' | 'y'>): Particle => ({
  vx: 0,
  vy: 0,
  life: 1,
  maxLife: 1,
  size: 3,
  color: '#fff',
  drag: 0,
  gravity: 0,
  rot: 0,
  vr: 0,
  len: 12,
  thick: 6,
  maxRadius: 0,
  text: '',
  delay: 0,
  ...overrides,
});

export class Game {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private sound: Sound;
  private cb: GameCallbacks;

  private w = 0;
  private h = 0;
  private cx = 0;
  private cy = 0;
  private dpr = 1;

  private raf = 0;
  private last = 0;
  private time = 0;
  private paused = false;

  phase: GamePhase = 'menu';
  /** Dev panel switch: hazards behave like plain wall instead of killing. */
  invincible = false;
  private mode: GameMode = MODES.gravity;
  private ring!: Ring;
  private outerRings: Ring[] = [];
  private ball!: Ball;
  private ballDead = false;

  private ballSprite: HTMLCanvasElement | null = null;
  private ballSpriteKey = '';
  private ballSpriteHalf = 0;

  private particles: Particle[] = [];
  private dust: Dust[] = [];

  private score = 0;
  private best = 0;
  private recordShown = false;
  private recordBanked = false;
  private deathTimer = 0;

  private ringSerial = 0;
  private shake = 0;
  private flashColor = '#ffffff';
  private flashAlpha = 0;
  private dangerVignette = 0;
  private ringFlash = 0;

  private boostHeld = false;
  /**
   * The current press has not made its swoosh yet. A press can fire several
   * slams / pulls (holding repeats them), but only the first one swooshes.
   */
  private pressSwoosh = false;
  /** A slam happened and the ball has not touched a wall since. */
  private slamPending = false;
  /** Wandering lean (-1..1) of the bounce-chaos tilt, see resolveCollision. */
  private bounceLean = 0;
  private boostCooldown = 0;
  private boostGlow = 0;
  private aimX = 0;
  private aimY = 0;
  private hasAim = false;
  private lastBounceSound = 0;
  private attractBoost = 0.8;
  /** Unscaled spin of the most recently spawned ring (see pickSpin). */
  private lastSpin = 0;

  constructor(canvas: HTMLCanvasElement, sound: Sound, cb: GameCallbacks = {}) {
    this.canvas = canvas;
    const ctx = canvas.getContext('2d', { alpha: true });
    if (!ctx) throw new Error('Canvas 2D is not available');
    this.ctx = ctx;
    this.sound = sound;
    this.cb = cb;

    this.resize();
    this.spawnDust();
    this.buildRings(0);
    this.ball = this.createBall();
    this.best = getBest();

    window.addEventListener('resize', this.handleResize);
    window.addEventListener('orientationchange', this.handleResize);

    this.last = performance.now();
    this.raf = requestAnimationFrame(this.loop);
  }

  destroy(): void {
    cancelAnimationFrame(this.raf);
    window.removeEventListener('resize', this.handleResize);
    window.removeEventListener('orientationchange', this.handleResize);
  }

  private handleResize = (): void => this.resize();

  // ---------------------------------------------------------------- lifecycle

  start(modeId: ModeId): void {
    this.mode = MODES[modeId];
    this.best = getBest();
    this.score = 0;
    this.recordShown = false;
    this.recordBanked = false;
    this.ballDead = false;
    this.paused = false;
    this.phase = 'playing';
    this.boostHeld = false;
    this.slamPending = false;
    this.boostCooldown = 0;
    this.boostGlow = 0;
    this.particles = [];
    this.shake = 7;
    this.ringFlash = 1;
    this.flashColor = this.accent();
    this.flashAlpha = 0.14;
    this.ringSerial = 0;
    this.buildRings(0);
    this.ball = this.createBall();
    this.cb.onScore?.(0);
    this.sound.whoosh();
    void haptic('light');
  }

  toMenu(): void {
    this.phase = 'menu';
    this.paused = false;
    this.ballDead = false;
    this.score = 0;
    this.recordShown = false;
    this.recordBanked = false;
    this.particles = [];
    this.shake = 0;
    this.dangerVignette = 0;
    this.ringSerial = 0;
    this.mode = MODES.gravity;
    this.buildRings(0);
    this.ball = this.createBall();
    this.boostHeld = false;
    this.slamPending = false;
    this.attractBoost = 0.9;
  }

  restart(): void {
    this.start(this.mode.id);
  }

  setPaused(paused: boolean): void {
    if (this.phase !== 'playing' && this.phase !== 'dying') return;
    this.paused = paused;
    if (paused) this.boostHeld = false;
    this.last = performance.now();
  }

  isPaused(): boolean {
    return this.paused;
  }

  // ------------------------------------------------------------------- input

  pointerDown(x?: number, y?: number): void {
    if (this.phase !== 'playing' || this.paused) return;
    this.boostHeld = true;
    this.pressSwoosh = true;

    if (this.mode.control === 'gravity') {
      // Gravity mode: a tap is a downward slam, never a steer.
      this.hasAim = false;
      if (this.boostCooldown <= 0) {
        this.slam();
        this.boostCooldown = this.mode.tapCooldown;
      }
      return;
    }

    if (x !== undefined && y !== undefined) {
      this.aimX = x;
      this.aimY = y;
      this.hasAim = true;
    }
    if (this.boostCooldown <= 0) {
      this.boost(false, x, y);
      this.boostCooldown = this.mode.tapCooldown;
    }
  }

  pointerMove(x: number, y: number): void {
    if (!this.boostHeld || this.mode.control !== 'magnetism') return;
    this.aimX = x;
    this.aimY = y;
    this.hasAim = true;
  }

  pointerUp(): void {
    this.boostHeld = false;
    this.hasAim = false;
  }

  // ------------------------------------------------------------------ getters

  getScore(): number {
    return this.score;
  }

  /** Re-read the saved best score (after the dev panel resets it). */
  reloadBest(): void {
    this.best = getBest();
  }

  getMode(): GameMode {
    return this.mode;
  }

  /** Current ball speed in px/s (dev panel readout). */
  getBallSpeed(): number {
    return this.ball ? Math.hypot(this.ball.vx, this.ball.vy) : 0;
  }

  private accent(): string {
    return this.mode.accent;
  }

  private ringHue(): number {
    return (this.mode.hue + this.ringSerial * this.mode.hueShift * 0.45 + 360) % 360;
  }

  // ------------------------------------------------------------------- layout

  private currentRadius(): number {
    const min = Math.min(this.w, this.h);
    const inPlay = this.phase === 'playing' || this.phase === 'dying' || this.phase === 'gameover';
    // Smaller centre ring leaves room for the preview rings outside it.
    const factor = 0.335 * (inPlay ? this.mode.radiusFactor : 1);
    return min * factor;
  }

  /** Target radius for ring slot 0 (centre), 1 or 2 (previews). */
  private slotRadius(slot: number, jitter = 1): number {
    return this.currentRadius() * (1 + slot * 0.205) * jitter;
  }

  private buildRings(level: number): void {
    this.ring = this.spawnRing(level, 0);
    this.outerRings = [this.spawnRing(level + 1, 1), this.spawnRing(level + 2, 2)];
  }

  private resize(): void {
    const prevW = this.w;
    const prevH = this.h;
    const prevCx = this.cx;
    const prevCy = this.cy;

    // A hidden or collapsed view reports 0×0. Scaling to that would shrink
    // every ring to radius 0 with no way back (there is no size left to scale
    // up from), so keep the last real layout until the view returns.
    if (Math.min(window.innerWidth, window.innerHeight) <= 0 && Math.min(prevW, prevH) > 0) {
      return;
    }

    this.w = window.innerWidth;
    this.h = window.innerHeight;
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.max(1, Math.round(this.w * this.dpr));
    this.canvas.height = Math.max(1, Math.round(this.h * this.dpr));
    this.canvas.style.width = `${this.w}px`;
    this.canvas.style.height = `${this.h}px`;
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);

    this.cx = this.w / 2;
    this.cy = this.h / 2;

    if (!this.ring) return;

    const oldMin = Math.min(prevW, prevH);
    const newMin = Math.min(this.w, this.h);
    if (oldMin <= 0) {
      // The game started in a 0×0 view, so its rings were built with radius
      // 0 and there is nothing to scale from: lay everything out fresh.
      this.relayout();
      this.spawnDust();
      return;
    }
    const s = newMin / oldMin;
    if (this.ball && s !== 1) {
      this.ball.x = this.cx + (this.ball.x - prevCx) * s;
      this.ball.y = this.cy + (this.ball.y - prevCy) * s;
      this.ball.vx /= s;
      this.ball.vy /= s;
      this.ball.r = this.ballRadius();
      this.ball.trail = [];
    }
    for (const ring of [this.ring, ...this.outerRings]) {
      ring.x = this.cx;
      ring.y = this.cy;
      ring.radius *= s;
      ring.targetRadius *= s;
      ring.thickness = this.ringThickness();
    }

    this.spawnDust();
  }

  /** Size every ring from its slot and put the ball back in the centre. */
  private relayout(): void {
    for (const ring of [this.ring, ...this.outerRings]) {
      ring.x = this.cx;
      ring.y = this.cy;
      ring.targetRadius = this.slotRadius(ring.slot, ring.radiusJitter);
      ring.radius = ring.targetRadius;
      ring.thickness = this.ringThickness();
    }
    if (this.ball) {
      this.ball.x = this.cx;
      this.ball.y = this.cy;
      this.ball.r = this.ballRadius();
      this.ball.trail = [];
    }
  }

  private ballRadius(): number {
    return clamp(Math.min(this.w, this.h) * 0.021, 7, 12.5);
  }

  private ringThickness(): number {
    return clamp(Math.min(this.w, this.h) * 0.021, 6.5, 13);
  }

  private spawnDust(): void {
    const count = clamp(Math.round((this.w * this.h) / 30000), 18, 52);
    this.dust = Array.from({ length: count }, () => ({
      x: rand(0, this.w),
      y: rand(0, this.h),
      r: rand(0.5, 2),
      vx: rand(-4, 4),
      vy: rand(-7, -1.5),
      phase: rand(0, TAU),
      alpha: rand(0.06, 0.22),
    }));
  }

  // ------------------------------------------------------------------ spawning

  private createRing(level: number, slot = 0, spawnRadius?: number): Ring {
    const hue = this.ringHue();
    const jitter = rand(0.985, 1.02);
    const targetRadius = this.slotRadius(slot, jitter);
    const radius = spawnRadius ?? targetRadius;
    const gapSize = clamp(
      this.mode.gapBase - level * this.mode.gapStep,
      this.mode.gapMin,
      this.mode.gapBase,
    );

    // Spin is picked first: it decides how many breaches the ring gets.
    const baseSpin = this.pickSpin();

    // Spread the breaches around the ring, each slightly jittered so the
    // layout never looks stamped.
    const gapCount = this.gapCountFor(baseSpin);
    const sector = TAU / gapCount;
    const gaps: Arc[] = [];
    for (let i = 0; i < gapCount; i += 1) {
      const center = i * sector + rand(-sector * 0.14, sector * 0.14);
      gaps.push({ start: norm(center - gapSize / 2), size: gapSize });
    }
    gaps.sort((a, b) => a.start - b.start);

    const hazards: Arc[] = [];
    const inMenu = this.phase === 'menu';
    const armed = !inMenu && level >= this.mode.safeRings;

    if (armed && this.mode.hazardMax > 0) {
      const chance = clamp(
        this.mode.hazardChance + level * this.mode.hazardStep,
        0,
        this.mode.hazardChanceMax,
      );
      let count = Math.min(this.mode.hazardMin, this.mode.hazardMax);
      if (count < this.mode.hazardMax && Math.random() < chance) count += 1;
      let guard = 0;
      while (count < this.mode.hazardMax && Math.random() < chance * 0.45 && guard < 8) {
        count += 1;
        guard += 1;
      }

      let attempts = 0;
      while (hazards.length < count && attempts < 100) {
        attempts += 1;
        const size = rand(0.16, 0.34);
        const start = rand(0, TAU);
        const margin = 0.2;
        const padded = size + margin * 2;
        const clashesGap = gaps.some((gap) =>
          this.arcsClash(start - margin, padded, gap.start, gap.size),
        );
        if (clashesGap) continue;
        const clashesHazard = hazards.some((h) =>
          this.arcsClash(start - margin, padded, h.start, h.size),
        );
        if (!clashesHazard) hazards.push({ start, size });
      }
    }

    const menuSpin = this.phase === 'menu' ? 0.55 : 1;
    const levelSpin = 1 + Math.min(level, 24) * 0.012;
    const spin = baseSpin * menuSpin * levelSpin;

    return {
      x: this.cx,
      y: this.cy,
      radius,
      targetRadius,
      slot,
      radiusJitter: jitter,
      thickness: this.ringThickness(),
      rotation: rand(0, TAU),
      spin,
      gaps,
      hazards,
      hue,
      hue2: (hue + 42) % 360,
      color: `hsl(${hue} 92% 62%)`,
      color2: `hsl(${(hue + 42) % 360} 95% 66%)`,
      appear: 0,
      age: 0,
      hazardArmed: inMenu ? 0 : 0.65,
    };
  }

  /** Overlap test for two small arcs (< PI each), wrap-around safe. */
  private arcsClash(aStart: number, aSize: number, bStart: number, bSize: number): boolean {
    const aMid = norm(aStart + aSize / 2);
    const bMid = norm(bStart + bSize / 2);
    const delta = Math.abs(Math.atan2(Math.sin(aMid - bMid), Math.cos(aMid - bMid)));
    return delta < (aSize + bSize) / 2;
  }

  /**
   * Random signed spin (rad/s) for a new ring, before menu/level scaling.
   * Rings are spawned inside-out, so `lastSpin` belongs to the ring directly
   * inside this one; re-roll if the two would turn almost alike.
   */
  private pickSpin(): number {
    const { spinMin, spinMax } = this.mode;
    const minDiff = (spinMax - spinMin) * 0.3;
    let spin = 0;
    for (let i = 0; i < 8; i += 1) {
      spin = (Math.random() < 0.5 ? -1 : 1) * rand(spinMin, spinMax);
      if (Math.abs(spin - this.lastSpin) >= minDiff) break;
    }
    this.lastSpin = spin;
    return spin;
  }

  /**
   * Breach count for a ring with this (unscaled) spin: the slowest rings get
   * gapCountMax, the fastest gapCountMin. In between the count is rounded up
   * or down at random, weighted by the speed, so it follows the spin
   * without every ring of one speed looking the same.
   */
  private gapCountFor(spin: number): number {
    const { spinMin, spinMax, gapCountMin, gapCountMax } = this.mode;
    const range = spinMax - spinMin;
    const fast = range > 0 ? clamp((Math.abs(spin) - spinMin) / range, 0, 1) : 0.5;
    const ideal = gapCountMax - fast * (gapCountMax - gapCountMin);
    return clamp(Math.floor(ideal + Math.random()), Math.max(1, gapCountMin), Math.max(1, gapCountMax));
  }

  /** Create a ring and advance the colour sequence. */
  private spawnRing(level: number, slot: number, spawnRadius?: number): Ring {
    const ring = this.createRing(level, slot, spawnRadius);
    this.ringSerial += 1;
    return ring;
  }

  private createBall(): Ball {
    const a = rand(0, TAU);
    const speed = this.mode.baseSpeed * (this.phase === 'menu' ? 0.62 : 1);
    return {
      x: this.ring.x + Math.cos(a) * this.ring.radius * 0.3,
      y: this.ring.y + Math.sin(a) * this.ring.radius * 0.3,
      vx: Math.cos(a + rand(-1, 1)) * speed,
      vy: Math.sin(a + rand(-1, 1)) * speed,
      r: this.ballRadius(),
      trail: [],
    };
  }

  // -------------------------------------------------------------------- update

  private loop = (now: number): void => {
    this.raf = requestAnimationFrame(this.loop);
    let dt = (now - this.last) / 1000;
    this.last = now;
    if (!this.paused) {
      dt = Math.min(dt, 1 / 30);
      this.time += dt;
      this.update(dt);
    }
    this.render();
  };

  private update(dt: number): void {
    this.shake *= Math.pow(0.001, dt);
    if (this.shake < 0.05) this.shake = 0;
    this.flashAlpha *= Math.pow(0.002, dt);
    if (this.flashAlpha < 0.004) this.flashAlpha = 0;
    this.dangerVignette *= Math.pow(0.02, dt);
    this.ringFlash *= Math.pow(0.01, dt);
    this.boostGlow = Math.max(0, this.boostGlow - dt * 4);
    this.boostCooldown -= dt;

    const rotating = this.phase !== 'dying';
    const radiusEase = 1 - Math.exp(-dt * 9);
    for (const ring of [this.ring, ...this.outerRings]) {
      ring.age += dt;
      ring.appear = Math.min(1, ring.appear + dt / 0.34);
      if (ring.hazardArmed > 0) ring.hazardArmed = Math.max(0, ring.hazardArmed - dt);
      ring.radius += (ring.targetRadius - ring.radius) * radiusEase;
      if (rotating) ring.rotation += ring.spin * dt;
    }

    switch (this.phase) {
      case 'menu':
        this.updateMenu(dt);
        break;
      case 'playing':
        this.updatePlaying(dt);
        break;
      case 'dying':
        this.deathTimer -= dt;
        if (this.deathTimer <= 0) this.finishGameOver();
        break;
      case 'gameover':
        break;
    }

    this.updateParticles(dt);
    this.updateDust(dt);
  }

  private updateMenu(dt: number): void {
    this.attractBoost -= dt;
    if (this.attractBoost <= 0) {
      // The demo "player" taps for a little speed now and then. A boost
      // follows the ball's own direction, so it never bends the path.
      // Once a ring has held the ball for a while, wall bounces steer it
      // into a breach instead (aimReboundAtBreach).
      if (this.ring.age <= MENU_SEEK_AFTER) this.boost(true);
      this.attractBoost = rand(0.55, 1.35);
    }
    this.stepBall(dt);
    this.updateTrail();
  }

  /** Gravity strength (× baseSpeed per s²) for the current phase. */
  private gravityScale(): number {
    return this.phase === 'menu' ? Math.min(this.mode.gravity, 0.3) : this.mode.gravity;
  }

  /**
   * Menu demo: send a wall rebound towards the middle of a random breach,
   * leading the ring's rotation and gravity's drop by the time the ball
   * needs to get there. Steering only happens at a wall, so the flight
   * between bounces stays a natural arc: no turns in mid-air.
   * `nx, ny` is the outward wall normal at the contact point.
   */
  private aimReboundAtBreach(nx: number, ny: number): void {
    const b = this.ball;
    const ring = this.ring;
    const gap = pick(ring.gaps);
    const mid = gap.start + gap.size / 2;
    const reach = ring.radius - b.r;
    const fall = this.mode.baseSpeed * this.gravityScale();
    const speed = Math.max(Math.hypot(b.vx, b.vy), this.mode.baseSpeed);
    const px = ring.x + nx * reach;
    const py = ring.y + ny * reach;
    let eta = 0;
    let dx = 0;
    let dy = 0;
    for (let i = 0; i < 3; i += 1) {
      const a = ring.rotation + mid + ring.spin * eta;
      dx = ring.x + Math.cos(a) * reach - px;
      // Aim above the target by the distance gravity will pull the ball down.
      dy = ring.y + Math.sin(a) * reach - py - 0.5 * fall * eta * eta;
      eta = Math.hypot(dx, dy) / speed;
    }
    const d = Math.hypot(dx, dy) || 1;
    const ux = dx / d;
    const uy = dy / d;
    // A breach right beside the ball would need a skim along the rim; keep
    // the natural rebound and try again on a later bounce.
    if (ux * nx + uy * ny > -0.25) return;
    b.vx = ux * speed;
    b.vy = uy * speed;
  }

  private updatePlaying(dt: number): void {
    if (this.boostHeld && this.boostCooldown <= 0) {
      if (this.mode.control === 'gravity') {
        this.slam(false);
      } else {
        this.boost(false, this.hasAim ? this.aimX : undefined, this.hasAim ? this.aimY : undefined);
      }
      this.boostCooldown = this.mode.tapCooldown;
    }
    this.stepBall(dt);
    this.updateTrail();
  }

  private updateTrail(): void {
    if (this.ballDead) return;
    const b = this.ball;
    const last = b.trail[b.trail.length - 1];
    if (last) {
      const dx = b.x - last.x;
      const dy = b.y - last.y;
      const d = Math.hypot(dx, dy);
      if (d > 6) {
        const steps = Math.min(10, Math.floor(d / 6));
        for (let i = 1; i <= steps; i += 1) {
          const t = i / steps;
          b.trail.push({ x: last.x + dx * t, y: last.y + dy * t, a: 1 });
        }
      } else {
        b.trail.push({ x: b.x, y: b.y, a: 1 });
      }
    } else {
      b.trail.push({ x: b.x, y: b.y, a: 1 });
    }
    while (b.trail.length > 26) b.trail.shift();
    for (let i = 0; i < b.trail.length; i += 1) {
      b.trail[i].a = i / b.trail.length;
    }
  }

  private stepBall(dt: number): void {
    const b = this.ball;
    if (this.ballDead) return;

    // A gentle downward pull in the menu, a heavy one in Gravity mode.
    b.vy += this.mode.baseSpeed * this.gravityScale() * dt;

    // Speed regulation: below the floor the ball is topped back up (modes
    // where it must never settle); above cruising speed the excess slowly
    // bleeds off. With no floor an untouched ball calms down on its own.
    const { speedFloor } = this.physics();
    const speed = Math.hypot(b.vx, b.vy);
    if (speed > 0.001) {
      const base = this.mode.baseSpeed;
      let targetSpeed = speed;
      if (speed < speedFloor) {
        targetSpeed = Math.min(speedFloor, speed + (speedFloor - speed) * Math.min(1, dt * 2.4));
      } else if (speed > base) {
        targetSpeed = base + (speed - base) * Math.exp(-dt * this.mode.overspeedDrag);
      }
      const scale = targetSpeed / speed;
      b.vx *= scale;
      b.vy *= scale;
    }

    const capped = Math.hypot(b.vx, b.vy);
    if (capped > this.mode.maxSpeed) {
      const k = this.mode.maxSpeed / capped;
      b.vx *= k;
      b.vy *= k;
    }

    const travel = Math.hypot(b.vx, b.vy) * dt;
    const steps = clamp(Math.ceil(travel / 5.5), 1, 12);
    const sub = dt / steps;
    for (let i = 0; i < steps; i += 1) {
      b.x += b.vx * sub;
      b.y += b.vy * sub;
      if (this.resolveCollision()) break;
      if (this.ballDead) break;
    }
  }

  private resolveCollision(): boolean {
    const b = this.ball;
    const ring = this.ring;
    const dx = b.x - ring.x;
    const dy = b.y - ring.y;
    const d = Math.hypot(dx, dy) || 0.0001;
    const angle = Math.atan2(dy, dx);
    const contact = ring.radius - b.r;
    if (d < contact) return false;

    // The ball's centre must fit inside a breach with its own radius to spare.
    const ballPad = b.r / ring.radius + 0.012;
    const inBreach = ring.gaps.some((gap) => {
      const usable = gap.size - ballPad * 2;
      return usable > 0 && inArc(angle, ring.rotation + gap.start + ballPad, usable);
    });
    if (inBreach) {
      // Reaching any breach is enough to pop the ring. The ball keeps its
      // current position, velocity and trail — only the ring disappears.
      // The menu demo pops the same way, just without score or haptics.
      if (d >= contact - 0.5) {
        this.popRing(this.phase === 'menu');
        return true;
      }
      return false;
    }

    if (!this.invincible && ring.hazardArmed <= 0 && ring.hazards.length > 0) {
      const reach = ring.radius - b.r - ring.thickness * 0.55;
      if (d >= reach) {
        const pad = b.r / ring.radius;
        for (const h of ring.hazards) {
          if (inArc(angle, ring.rotation + h.start - pad, h.size + pad * 2)) {
            this.die();
            return true;
          }
        }
      }
    }

    const phys = this.physics();
    const nx = dx / d;
    const ny = dy / d;
    const vn = b.vx * nx + b.vy * ny;
    if (vn > 0) {
      // The first wall hit after a slam bounces with its own (softer)
      // restitution and ends the touch: a held finger stops repeating slams
      // once the ball has hit a wall, so the next slam needs a fresh tap.
      let restitution = phys.restitution;
      if (this.slamPending) {
        this.slamPending = false;
        this.boostHeld = false;
        restitution = this.mode.firstBounce;
      }
      // Split the velocity into its into-wall (normal) and along-wall
      // (tangent) parts. Restitution scales the rebound; friction takes
      // tangent speed off in proportion to how hard the ball hit.
      let tx = b.vx - vn * nx;
      let ty = b.vy - vn * ny;
      const vt = Math.hypot(tx, ty);
      if (vt > 0.0001 && phys.wallFriction > 0) {
        const lost = phys.wallFriction * (1 + restitution) * vn;
        // Capped, so a steep hit never wipes out all sideways motion (that
        // would snap the ball onto a line through the centre, see bounce chaos).
        const keep = Math.max(1 - phys.frictionCap, Math.max(0, vt - lost) / vt);
        tx *= keep;
        ty *= keep;
      }
      b.vx = tx - vn * restitution * nx;
      b.vy = ty - vn * restitution * ny;
      // Bounce chaos: tilt the rebound by a small random angle. Wall friction
      // snaps shallow hits back through the ring's centre, which can lock the
      // ball into a repeating path (straight up and down); zero-mean jitter
      // alone just cancels out. Part of the tilt is a lean that keeps its
      // direction for several bounces, so the tiny nudges add up instead.
      // Only real impacts count, not a ball resting on the rim.
      if (vn > 40 && phys.bounceChaos > 0) {
        this.bounceLean = clamp(
          this.bounceLean * BOUNCE_LEAN_MEMORY + rand(-0.35, 0.35),
          -1,
          1,
        );
        const maxTilt = (phys.bounceChaos * Math.PI) / 180;
        const tilt = maxTilt * clamp(this.bounceLean + rand(-0.4, 0.4), -1, 1);
        const cos = Math.cos(tilt);
        const sin = Math.sin(tilt);
        const rvx = b.vx * cos - b.vy * sin;
        const rvy = b.vx * sin + b.vy * cos;
        b.vx = rvx;
        b.vy = rvy;
      }
      if (this.phase === 'menu' && ring.age > MENU_SEEK_AFTER) this.aimReboundAtBreach(nx, ny);
    }
    // Modes with a speed floor never let the ball hug the wall: a small
    // inward push after every contact stops a perfectly tangent hit from
    // orbiting the rim forever. Without a floor, gravity and friction pull
    // the ball off the rim on their own, and it is allowed to settle.
    if (phys.speedFloor > 0) {
      const inward = b.vx * nx + b.vy * ny;
      const minInward = -70;
      if (inward > minInward) {
        const kick = minInward - inward;
        b.vx += nx * kick;
        b.vy += ny * kick;
      }
    }

    const bounced = Math.hypot(b.vx, b.vy);
    if (bounced > this.mode.maxSpeed) {
      const k = this.mode.maxSpeed / bounced;
      b.vx *= k;
      b.vy *= k;
    }
    b.x = ring.x + nx * contact * 0.999;
    b.y = ring.y + ny * contact * 0.999;

    // Bounces are sound only: no sparks and no screen shake, so the ball
    // glides around the rim without visual jitter. A ball resting or rolling
    // on the rim (tiny impacts) stays silent.
    if (vn > 40 && this.time - this.lastBounceSound > 0.035) {
      const intensity = clamp(Math.hypot(b.vx, b.vy) / this.mode.maxSpeed, 0, 1);
      this.sound.bounce(intensity);
      this.lastBounceSound = this.time;
    }
    return false;
  }

  /**
   * Wall and speed behaviour for the current phase. The menu demo always
   * keeps its lively, never-settling feel, whatever the mode's tuning.
   */
  private physics(): Pick<
    GameMode,
    'restitution' | 'wallFriction' | 'frictionCap' | 'speedFloor' | 'bounceChaos'
  > {
    if (this.phase === 'menu') {
      return {
        restitution: 1.006,
        wallFriction: 0,
        frictionCap: 1,
        speedFloor: this.mode.baseSpeed,
        bounceChaos: 2,
      };
    }
    return this.mode;
  }

  private boost(silent = false, px?: number, py?: number): void {
    const b = this.ball;
    if (!b || this.ballDead) return;

    let speed = Math.hypot(b.vx, b.vy);
    let dx = 0;
    let dy = 0;
    let aimed = false;

    if (px !== undefined && py !== undefined) {
      const ax = px - b.x;
      const ay = py - b.y;
      const ad = Math.hypot(ax, ay);
      if (ad > 14) {
        dx = ax / ad;
        dy = ay / ad;
        aimed = true;
      }
    }

    if (!aimed) {
      if (speed < 1) {
        const a = rand(0, TAU);
        dx = Math.cos(a);
        dy = Math.sin(a);
      } else {
        dx = b.vx / speed;
        dy = b.vy / speed;
      }
    }

    const power = this.mode.boost * (this.phase === 'menu' ? 0.72 : 1);
    b.vx += dx * power;
    b.vy += dy * power;

    // if a sharp aim completely killed the momentum, keep the ball alive
    speed = Math.hypot(b.vx, b.vy);
    const minSpeed = this.mode.baseSpeed * 0.55;
    if (speed < minSpeed) {
      b.vx = dx * minSpeed;
      b.vy = dy * minSpeed;
      speed = minSpeed;
    }
    if (speed > this.mode.maxSpeed) {
      const k = this.mode.maxSpeed / speed;
      b.vx *= k;
      b.vy *= k;
    }

    this.boostGlow = 1;
    this.spawnBoostSparks(dx, dy);
    if (!silent) this.pressSound();
  }

  /** Gravity mode tap: add a downward impulse wherever the player touched. */
  private slam(feedback = true): void {
    const b = this.ball;
    if (!b || this.ballDead) return;

    b.vy += this.mode.slam;
    this.slamPending = true;

    const speed = Math.hypot(b.vx, b.vy);
    if (speed > this.mode.maxSpeed) {
      const k = this.mode.maxSpeed / speed;
      b.vx *= k;
      b.vy *= k;
    }

    this.boostGlow = 1;
    this.spawnSlamSparks();
    this.pressSound();
    if (feedback) void haptic('light');
  }

  /**
   * The swoosh, once per press: hold repeats of a slam / pull stay silent.
   * A Gravity slam gets the long swoosh, a Magnetism pull the short one.
   */
  private pressSound(): void {
    if (!this.pressSwoosh) return;
    this.pressSwoosh = false;
    if (this.mode.control === 'gravity') this.sound.slam();
    else this.sound.boost();
  }

  // ------------------------------------------------------------------- events

  private popRing(silent = false): void {
    if (this.phase === 'dying' || this.phase === 'gameover') return;
    const ring = this.ring;
    const scoring = this.phase === 'playing' && !silent;

    this.burstRing(ring);
    this.ringFlash = 1.4;
    this.flashColor = `hsl(${ring.hue} 95% 62%)`;
    this.flashAlpha = 0.1;
    this.shake = Math.max(this.shake, scoring ? 8.5 : 5.5);
    this.sound.pop(scoring ? this.score : 0);
    if (!silent) void haptic('medium');

    if (scoring) {
      this.score += 1;
      this.cb.onScore?.(this.score);
      this.addText(this.ball.x, this.ball.y - 8, '+1', `hsl(${ring.hue2} 95% 72%)`, 24);
      if (!this.recordBanked && this.best > 0 && this.score > this.best && !this.recordShown) {
        this.recordShown = true;
        this.cb.onRecord?.(this.score);
        this.sound.recordLive();
        this.spawnConfetti(52);
        void haptic('success');
      }
    }

    const level = scoring ? this.score : 0;
    const promoted = this.outerRings.shift();
    if (promoted) {
      // The next ring slides inward and becomes the active ring, keeping
      // its own rotation, breaches and hazards from the preview. Its hazards
      // are live immediately: escaping straight into one is a death.
      promoted.slot = 0;
      promoted.targetRadius = this.currentRadius() * promoted.radiusJitter;
      promoted.hazardArmed = 0;
      promoted.age = 0;
      this.ring = promoted;
    } else {
      this.ring = this.spawnRing(level, 0);
    }

    this.outerRings.forEach((ring, index) => {
      ring.slot = index + 1;
      ring.targetRadius = this.slotRadius(index + 1, ring.radiusJitter);
    });
    this.outerRings.push(this.spawnRing(level + 2, this.outerRings.length + 1));
  }

  private die(): void {
    if (this.phase !== 'playing') return;
    this.phase = 'dying';
    this.deathTimer = 0.95;
    this.ballDead = true;
    this.boostHeld = false;
    this.shake = 22;
    this.flashColor = '#ff3b5c';
    this.flashAlpha = 0.42;
    this.dangerVignette = 1;
    this.burstDeath();
    this.sound.death();
    void haptic('heavy');
  }

  private finishGameOver(): void {
    this.phase = 'gameover';
    this.recordBanked = true;
    const result = submitScore(this.score, this.mode.id);
    this.best = result.best;
    this.cb.onGameOver?.({
      score: this.score,
      best: result.best,
      record: result.record && this.score > 0,
      mode: this.mode.id,
    });
    if (result.record && this.score > 0) {
      this.spawnConfetti(86);
      this.sound.recordFinal();
    } else {
      this.sound.gameOverTone();
    }
  }

  // ---------------------------------------------------------------- particles

  private push(p: Particle): void {
    if (this.particles.length > 620) this.particles.shift();
    this.particles.push(p);
  }

  private addText(x: number, y: number, text: string, color: string, size: number): void {
    this.push(
      makeParticle({
        kind: 'text',
        x,
        y,
        vy: -42,
        life: 0.9,
        maxLife: 0.9,
        size,
        color,
        text,
        drag: 1.8,
      }),
    );
  }

  private spawnBoostSparks(dirX: number, dirY: number): void {
    const b = this.ball;
    const back = Math.atan2(-dirY, -dirX);
    for (let i = 0; i < 7; i += 1) {
      const a = back + rand(-0.55, 0.55);
      const s = rand(50, 190);
      this.push(
        makeParticle({
          kind: 'spark',
          x: b.x + rand(-2, 2),
          y: b.y + rand(-2, 2),
          vx: Math.cos(a) * s,
          vy: Math.sin(a) * s,
          life: rand(0.2, 0.45),
          maxLife: 0.45,
          size: rand(1.2, 3),
          color: this.accent(),
          drag: 2.2,
        }),
      );
    }
    this.push(
      makeParticle({
        kind: 'ripple',
        x: b.x,
        y: b.y,
        life: 0.28,
        maxLife: 0.28,
        maxRadius: b.r * 4.5,
        color: this.accent(),
        thick: 2,
      }),
    );
  }

  private spawnSlamSparks(): void {
    const b = this.ball;
    for (let i = 0; i < 7; i += 1) {
      const a = -Math.PI / 2 + rand(-0.75, 0.75);
      const s = rand(50, 190);
      this.push(
        makeParticle({
          kind: 'spark',
          x: b.x + rand(-3, 3),
          y: b.y + rand(-3, 3),
          vx: Math.cos(a) * s,
          vy: Math.sin(a) * s,
          life: rand(0.18, 0.4),
          maxLife: 0.4,
          size: rand(1.2, 2.8),
          color: this.accent(),
          drag: 2.4,
        }),
      );
    }
    this.push(
      makeParticle({
        kind: 'ripple',
        x: b.x,
        y: b.y + b.r * 0.4,
        life: 0.26,
        maxLife: 0.26,
        maxRadius: b.r * 4,
        color: this.accent(),
        thick: 2,
      }),
    );
  }

  private burstRing(ring: Ring): void {
    const arcs = this.solidArcs(ring);
    const shardCount = 26;
    for (const arc of arcs) {
      const count = Math.max(2, Math.round((arc.size / TAU) * shardCount));
      for (let i = 0; i < count; i += 1) {
        const a =
          ring.rotation + arc.start + ((i + 0.5) / count) * arc.size + rand(-0.015, 0.015);
        const r = ring.radius;
        const x = ring.x + Math.cos(a) * r;
        const y = ring.y + Math.sin(a) * r;
        const out = rand(90, 360);
        const tangent = rand(-90, 90);
        this.push(
          makeParticle({
            kind: 'shard',
            x,
            y,
            vx: Math.cos(a) * out + Math.cos(a + Math.PI / 2) * tangent,
            vy: Math.sin(a) * out + Math.sin(a + Math.PI / 2) * tangent,
            life: rand(0.5, 0.95),
            maxLife: 0.95,
            size: rand(12, 24),
            len: (arc.size / count) * r * rand(0.85, 1.15),
            thick: ring.thickness * rand(0.7, 1.05),
            color: `hsl(${ring.hue2} 92% ${60 + rand(0, 16)}%)`,
            rot: a + Math.PI / 2,
            vr: rand(-5, 5),
            drag: 0.7,
            gravity: 260,
          }),
        );
      }
    }
    for (let i = 0; i < 46; i += 1) {
      const a = rand(0, TAU);
      const s = rand(80, 520);
      this.push(
        makeParticle({
          kind: 'spark',
          x: ring.x + Math.cos(a) * ring.radius * rand(0.9, 1.03),
          y: ring.y + Math.sin(a) * ring.radius * rand(0.9, 1.03),
          vx: Math.cos(a) * s,
          vy: Math.sin(a) * s,
          life: rand(0.25, 0.75),
          maxLife: 0.75,
          size: rand(1.2, 3.8),
          color:
            Math.random() < 0.3
              ? '#ffffff'
              : `hsl(${Math.random() < 0.5 ? ring.hue : ring.hue2} 100% 70%)`,
          drag: 1.4,
          gravity: 100,
        }),
      );
    }
    for (let i = 0; i < 2; i += 1) {
      this.push(
        makeParticle({
          kind: 'ripple',
          x: ring.x,
          y: ring.y,
          life: 0.45 + i * 0.15,
          maxLife: 0.6,
          maxRadius: ring.radius * (1.25 + i * 0.25),
          color: `hsl(${ring.hue} 100% 72%)`,
          thick: 4 - i * 1.5,
        }),
      );
    }
  }

  private burstDeath(): void {
    const b = this.ball;
    for (let i = 0; i < 70; i += 1) {
      const a = rand(0, TAU);
      const s = rand(40, 560);
      const hot = Math.random();
      this.push(
        makeParticle({
          kind: 'spark',
          x: b.x,
          y: b.y,
          vx: Math.cos(a) * s,
          vy: Math.sin(a) * s,
          life: rand(0.3, 1),
          maxLife: 1,
          size: rand(1.4, 4.2),
          color: hot < 0.4 ? '#fff1f2' : hot < 0.75 ? '#ff3b5c' : '#fbbf24',
          drag: 1.2,
          gravity: 80,
        }),
      );
    }
    this.push(
      makeParticle({
        kind: 'ripple',
        x: b.x,
        y: b.y,
        life: 0.6,
        maxLife: 0.6,
        maxRadius: Math.max(this.w, this.h) * 0.7,
        color: '#ff3b5c',
        thick: 8,
      }),
    );
    this.push(
      makeParticle({
        kind: 'ripple',
        x: b.x,
        y: b.y,
        life: 0.4,
        maxLife: 0.4,
        maxRadius: b.r * 9,
        color: '#ffffff',
        thick: 3,
      }),
    );
  }

  private spawnConfetti(count: number): void {
    for (let i = 0; i < count; i += 1) {
      const fromTop = Math.random() < 0.55;
      this.push(
        makeParticle({
          kind: 'confetti',
          x: fromTop ? rand(0, this.w) : rand(this.w * 0.2, this.w * 0.8),
          y: fromTop ? rand(-40, 0) : rand(0, this.h * 0.25),
          vx: rand(-140, 140),
          vy: rand(40, 260),
          life: rand(1.4, 2.6),
          maxLife: 2.6,
          size: rand(3.5, 7),
          len: rand(5, 10),
          color: pick(CONFETTI),
          rot: rand(0, TAU),
          vr: rand(-8, 8),
          drag: 0.3,
          gravity: 260,
        }),
      );
    }
  }

  private updateParticles(dt: number): void {
    for (let i = this.particles.length - 1; i >= 0; i -= 1) {
      const p = this.particles[i];
      if (p.delay > 0) {
        p.delay -= dt;
        continue;
      }
      p.life -= dt;
      if (p.life <= 0) {
        this.particles.splice(i, 1);
        continue;
      }
      if (p.kind === 'ripple') continue;
      const damping = Math.exp(-p.drag * dt);
      p.vx *= damping;
      p.vy = p.vy * damping + p.gravity * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.rot += p.vr * dt;
    }
  }

  private updateDust(dt: number): void {
    for (const d of this.dust) {
      d.x += d.vx * dt;
      d.y += d.vy * dt;
      if (d.y < -10) {
        d.y = this.h + 10;
        d.x = rand(0, this.w);
      }
      if (d.x < -10) d.x = this.w + 10;
      if (d.x > this.w + 10) d.x = -10;
    }
  }

  // -------------------------------------------------------------------- render

  private render(): void {
    const ctx = this.ctx;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, this.w, this.h);

    ctx.save();
    if (this.shake > 0.05) {
      ctx.translate(rand(-1, 1) * this.shake, rand(-1, 1) * this.shake);
    }

    this.drawDust(ctx);
    this.drawParticles(ctx, true);
    for (let i = this.outerRings.length - 1; i >= 0; i -= 1) {
      const ring = this.outerRings[i];
      this.drawRing(ctx, ring, i === 0 ? 0.6 : 0.34, false);
    }
    this.drawRing(ctx, this.ring, 1, true);
    this.drawBall(ctx);
    this.drawParticles(ctx, false);

    ctx.restore();

    if (this.dangerVignette > 0.01) {
      const g = ctx.createRadialGradient(
        this.w / 2,
        this.h / 2,
        Math.min(this.w, this.h) * 0.2,
        this.w / 2,
        this.h / 2,
        Math.max(this.w, this.h) * 0.72,
      );
      g.addColorStop(0, 'rgba(255,0,40,0)');
      g.addColorStop(1, `rgba(255,0,40,${this.dangerVignette * 0.45})`);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, this.w, this.h);
    }

    if (this.flashAlpha > 0.003) {
      ctx.globalAlpha = clamp(this.flashAlpha, 0, 0.7);
      ctx.fillStyle = this.flashColor;
      ctx.fillRect(0, 0, this.w, this.h);
      ctx.globalAlpha = 1;
    }
  }

  private drawDust(ctx: CanvasRenderingContext2D): void {
    ctx.save();
    ctx.fillStyle = '#8ea7ff';
    for (const d of this.dust) {
      const a = d.alpha * (0.6 + 0.4 * Math.sin(this.time * 0.8 + d.phase));
      ctx.globalAlpha = a;
      ctx.beginPath();
      ctx.arc(d.x, d.y, d.r, 0, TAU);
      ctx.fill();
    }
    ctx.restore();
  }

  /** Solid segments between breaches, in local angles. */
  private solidArcs(ring: Ring): Arc[] {
    const gaps = ring.gaps;
    if (gaps.length === 0) return [{ start: 0, size: TAU }];
    const arcs: Arc[] = [];
    for (let i = 0; i < gaps.length; i += 1) {
      const gap = gaps[i];
      const next = gaps[(i + 1) % gaps.length];
      const start = gap.start + gap.size;
      const span =
        i === gaps.length - 1 ? next.start + TAU - start : next.start - start;
      if (span > 0.001) arcs.push({ start, size: span });
    }
    return arcs;
  }

  private strokeArcs(
    ctx: CanvasRenderingContext2D,
    ring: Ring,
    radius: number,
    arcs: Arc[],
  ): void {
    ctx.beginPath();
    for (const arc of arcs) {
      const a0 = ring.rotation + arc.start;
      ctx.moveTo(ring.x + Math.cos(a0) * radius, ring.y + Math.sin(a0) * radius);
      ctx.arc(ring.x, ring.y, radius, a0, a0 + arc.size);
    }
  }

  private drawRing(
    ctx: CanvasRenderingContext2D,
    ring: Ring,
    dim: number,
    active: boolean,
  ): void {
    // A ring with no real size (no layout yet) cannot be drawn: canvas arcs
    // throw on a negative radius, which would kill the whole frame.
    if (!ring || ring.radius <= ring.thickness) return;
    const t = clamp(ring.appear, 0, 1);
    const scale = 0.86 + 0.14 * easeOutBack(t);
    const r = ring.radius * scale;
    const th = ring.thickness;
    const color = ring.color;
    const color2 = ring.color2;
    const flash = active ? this.ringFlash * 0.35 : 0;
    const arcs = this.solidArcs(ring);

    ctx.save();
    ctx.lineCap = 'round';

    // Soft bloom: a couple of cheap wide strokes instead of shadowBlur.
    ctx.globalAlpha = (0.1 + flash * 0.5) * t * dim;
    ctx.strokeStyle = color;
    ctx.lineWidth = th * (active ? 3.4 : 2.8);
    this.strokeArcs(ctx, ring, r, arcs);
    ctx.stroke();

    // Main band.
    ctx.globalAlpha = t * dim;
    ctx.lineWidth = th;
    this.strokeArcs(ctx, ring, r, arcs);
    ctx.stroke();

    // Gap lips, one pair per breach.
    for (const gap of ring.gaps) {
      for (const localAngle of [gap.start, gap.start + gap.size]) {
        const a = ring.rotation + localAngle;
        const x = ring.x + Math.cos(a) * r;
        const y = ring.y + Math.sin(a) * r;
        ctx.globalAlpha = 0.95 * t * dim;
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(x, y, th * (active ? 0.5 : 0.4), 0, TAU);
        ctx.fill();
        ctx.globalAlpha = 0.35 * t * dim;
        ctx.fillStyle = color2;
        ctx.beginPath();
        ctx.arc(x, y, th * (active ? 0.95 : 0.75), 0, TAU);
        ctx.fill();
      }
    }

    if (active) {
      // Two-tone highlight, inset slightly from each breach.
      const inset = arcs.map((arc) => {
        const pad = Math.min(0.05, arc.size * 0.06);
        return { start: arc.start + pad, size: Math.max(0.02, arc.size - pad * 2) };
      });
      ctx.strokeStyle = color2;
      ctx.globalAlpha = 0.55 * t;
      ctx.lineWidth = Math.max(1.5, th * 0.32);
      this.strokeArcs(ctx, ring, r - th * 0.26, inset);
      ctx.stroke();

      // Inner white glint on the longest segment.
      let longest = arcs[0];
      for (const arc of arcs) {
        if (arc.size > longest.size) longest = arc;
      }
      const glintPad = Math.min(0.04, longest.size * 0.03);
      const glintSpan = Math.min(0.42, longest.size * 0.2);
      ctx.strokeStyle = 'rgba(255,255,255,0.72)';
      ctx.globalAlpha = 0.3 * t;
      ctx.lineWidth = 1.4;
      this.strokeArcs(ctx, ring, r - th * 0.05, [
        { start: longest.start + glintPad, size: glintSpan },
      ]);
      ctx.stroke();
    }

    // Hazards.
    if (ring.hazards.length > 0) {
      const armed = ring.hazardArmed <= 0;
      const pulse = 0.78 + 0.22 * Math.sin(this.time * 8);
      for (const h of ring.hazards) {
        const a0 = ring.rotation + h.start;
        const ha = (active ? (armed ? 1 : 0.45) : armed ? 0.72 : 0.42) * dim;
        ctx.globalAlpha = ha * t;

        // Dark notch carves the danger zone out of the ring.
        ctx.strokeStyle = 'rgba(24, 2, 9, 0.9)';
        ctx.lineWidth = th * 2.05;
        ctx.beginPath();
        ctx.arc(ring.x, ring.y, r, a0 - 0.012, a0 + h.size + 0.012);
        ctx.stroke();

        // Hot red band.
        ctx.strokeStyle = '#ff1f3d';
        ctx.lineWidth = th * (active ? 1.2 : 1.05);
        ctx.beginPath();
        ctx.arc(ring.x, ring.y, r, a0, a0 + h.size);
        ctx.stroke();

        // Yellow warning dashes.
        ctx.strokeStyle = armed ? '#ffd166' : 'rgba(255, 209, 102, 0.55)';
        ctx.lineWidth = Math.max(1.6, th * 0.32);
        ctx.setLineDash([th * 1.05, th * 0.85]);
        ctx.beginPath();
        ctx.arc(ring.x, ring.y, r, a0 + 0.01, a0 + h.size - 0.01);
        ctx.stroke();
        ctx.setLineDash([]);

        if (!active) continue;

        // Inward teeth.
        const innerR = r - th * 0.45;
        const teethLen = th * (1.35 + 0.25 * pulse);
        const step = 0.062;
        const count = Math.max(2, Math.floor(h.size / step));
        for (let i = 0; i < count; i += 1) {
          const a = a0 + ((i + 0.5) / count) * h.size;
          const half = step * 0.34;
          ctx.fillStyle = armed ? '#ffd166' : 'rgba(255, 209, 102, 0.5)';
          ctx.beginPath();
          ctx.moveTo(
            ring.x + Math.cos(a - half) * innerR,
            ring.y + Math.sin(a - half) * innerR,
          );
          ctx.lineTo(
            ring.x + Math.cos(a + half) * innerR,
            ring.y + Math.sin(a + half) * innerR,
          );
          ctx.lineTo(
            ring.x + Math.cos(a) * (innerR - teethLen),
            ring.y + Math.sin(a) * (innerR - teethLen),
          );
          ctx.closePath();
          ctx.fill();
        }
      }
    }

    ctx.restore();
  }

  private ensureBallSprite(color: string, r: number): HTMLCanvasElement | null {
    const key = `${color}|${r.toFixed(2)}`;
    if (this.ballSprite && this.ballSpriteKey === key) return this.ballSprite;

    const half = Math.ceil(r * 2.7);
    const size = half * 2;
    const scale = 2;
    const canvas = document.createElement('canvas');
    canvas.width = Math.ceil(size * scale);
    canvas.height = Math.ceil(size * scale);
    const g = canvas.getContext('2d');
    if (!g) return null;
    g.setTransform(scale, 0, 0, scale, 0, 0);
    g.translate(half, half);

    const glow = g.createRadialGradient(0, 0, r * 0.15, 0, 0, r * 2.6);
    glow.addColorStop(0, 'rgba(255,255,255,0.9)');
    glow.addColorStop(0.32, color);
    glow.addColorStop(1, `${color}00`);
    g.globalAlpha = 0.52;
    g.fillStyle = glow;
    g.beginPath();
    g.arc(0, 0, r * 2.6, 0, TAU);
    g.fill();

    g.globalAlpha = 1;
    const body = g.createRadialGradient(-r * 0.35, -r * 0.35, r * 0.1, 0, 0, r);
    body.addColorStop(0, '#ffffff');
    body.addColorStop(0.55, '#f8fbff');
    body.addColorStop(1, color);
    g.fillStyle = body;
    g.beginPath();
    g.arc(0, 0, r, 0, TAU);
    g.fill();

    g.globalAlpha = 0.9;
    g.fillStyle = '#ffffff';
    g.beginPath();
    g.arc(-r * 0.28, -r * 0.3, r * 0.26, 0, TAU);
    g.fill();

    this.ballSprite = canvas;
    this.ballSpriteKey = key;
    this.ballSpriteHalf = half;
    return canvas;
  }

  private drawBall(ctx: CanvasRenderingContext2D): void {
    if (this.ballDead) return;
    const b = this.ball;
    const color = this.accent();
    const r = b.r;

    // Trail: a wide faint pass plus a tapered pass, no shadow blur.
    if (b.trail.length > 1) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.lineCap = 'round';
      ctx.strokeStyle = color;
      ctx.globalAlpha = 0.06;
      ctx.lineWidth = r * 1.5;
      ctx.beginPath();
      ctx.moveTo(b.trail[0].x, b.trail[0].y);
      for (let i = 1; i < b.trail.length; i += 1) {
        ctx.lineTo(b.trail[i].x, b.trail[i].y);
      }
      ctx.stroke();

      ctx.lineCap = 'butt';
      for (let i = 1; i < b.trail.length; i += 1) {
        const prev = b.trail[i - 1];
        const cur = b.trail[i];
        const k = i / b.trail.length;
        ctx.globalAlpha = k * k * 0.22;
        ctx.lineWidth = r * (0.2 + k * 0.9);
        ctx.beginPath();
        ctx.moveTo(prev.x, prev.y);
        ctx.lineTo(cur.x, cur.y);
        ctx.stroke();
      }
      ctx.restore();
    }

    const speed = Math.hypot(b.vx, b.vy);
    const stretch = clamp(speed / this.mode.maxSpeed, 0, 1) * 0.26;

    if (this.boostHeld && this.hasAim) {
      const ax = this.aimX - b.x;
      const ay = this.aimY - b.y;
      const ad = Math.hypot(ax, ay);
      if (ad > 38) {
        const ux = ax / ad;
        const uy = ay / ad;
        const reach = Math.min(ad, 138);
        ctx.save();
        ctx.globalAlpha = 0.3;
        ctx.strokeStyle = color;
        ctx.lineWidth = 1.3;
        ctx.setLineDash([3, 7]);
        ctx.beginPath();
        ctx.moveTo(b.x + ux * r * 2, b.y + uy * r * 2);
        ctx.lineTo(b.x + ux * reach, b.y + uy * reach);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.globalAlpha = 0.55;
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(b.x + ux * reach, b.y + uy * reach, 2, 0, TAU);
        ctx.fill();
        ctx.restore();
      }
    }

    const sprite = this.ensureBallSprite(color, r);
    ctx.save();
    ctx.translate(b.x, b.y);
    ctx.rotate(Math.atan2(b.vy, b.vx));
    ctx.scale(1 + stretch, 1 - stretch * 0.55);

    if (sprite) {
      const half = this.ballSpriteHalf;
      ctx.drawImage(sprite, -half, -half, half * 2, half * 2);
    } else {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, TAU);
      ctx.fill();
    }

    if (this.boostGlow > 0.01) {
      ctx.globalAlpha = this.boostGlow * 0.45;
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(0, 0, r * (1.6 + (1 - this.boostGlow) * 2.4), 0, TAU);
      ctx.stroke();
    }
    ctx.restore();
  }

  private drawParticles(ctx: CanvasRenderingContext2D, behind: boolean): void {
    ctx.save();
    for (const p of this.particles) {
      if (p.delay > 0) continue;
      const isBehind = p.kind === 'ripple';
      if (isBehind !== behind) continue;
      const lifeK = clamp(p.life / p.maxLife, 0, 1);
      if (p.kind === 'ripple') {
        const t = 1 - lifeK;
        const radius = p.maxRadius * easeOutCubic(t);
        ctx.globalAlpha = lifeK * 0.7;
        ctx.strokeStyle = p.color;
        ctx.lineWidth = p.thick * (0.5 + lifeK * 0.8);
        ctx.beginPath();
        ctx.arc(p.x, p.y, radius, 0, TAU);
        ctx.stroke();
      } else if (p.kind === 'spark') {
        const size = p.size * (0.4 + lifeK * 0.8);
        ctx.globalAlpha = Math.min(1, lifeK * 0.25);
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, size * 2.3, 0, TAU);
        ctx.fill();
        ctx.globalAlpha = Math.min(1, lifeK * 1.4);
        ctx.beginPath();
        ctx.arc(p.x, p.y, size, 0, TAU);
        ctx.fill();
      } else if (p.kind === 'shard') {
        ctx.save();
        ctx.globalAlpha = Math.min(1, lifeK * 1.5);
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.fillStyle = p.color;
        const h = Math.max(2, p.thick * lifeK);
        const radius = 2.5;
        ctx.beginPath();
        ctx.roundRect(-p.len / 2, -h / 2, p.len, h, radius);
        ctx.fill();
        ctx.restore();
      } else if (p.kind === 'text') {
        const a = Math.min(1, lifeK * 2);
        const scale = 1 + (1 - lifeK) * 0.35;
        ctx.save();
        ctx.globalAlpha = a;
        ctx.translate(p.x, p.y);
        ctx.scale(scale, scale);
        ctx.font = `700 ${p.size}px "Outfit Variable", "Outfit", system-ui, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = p.color;
        ctx.fillText(p.text, 0, 0);
        ctx.restore();
      } else if (p.kind === 'confetti') {
        ctx.save();
        ctx.globalAlpha = Math.min(1, lifeK * 1.6);
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.fillStyle = p.color;
        ctx.fillRect(-p.size / 2, -p.len / 2, p.size, p.len);
        ctx.restore();
      }
    }
    ctx.restore();
  }
}
