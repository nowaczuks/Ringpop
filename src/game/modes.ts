export type ModeId = 'gravity' | 'magnetism';

/** How a tap affects the ball. */
export type ControlType = 'gravity' | 'magnetism';

export interface GameMode {
  id: ModeId;
  name: string;
  tagline: string;
  /** Accent colour used by UI chips / mode cards. */
  accent: string;
  /** Base hue for rings in this mode. */
  hue: number;
  hueShift: number;
  /** Tap behaviour. */
  control: ControlType;
  /** Ball cruising speed in px/s. */
  baseSpeed: number;
  /** Extra speed per directional boost impulse (magnetism). */
  boost: number;
  /** Hard speed cap. */
  maxSpeed: number;
  /**
   * How fast speed above baseSpeed bleeds off, per second (exponential).
   * 0 = never; higher = extra speed from slams/falls fades sooner.
   */
  overspeedDrag: number;
  /** Minimum seconds between two taps taking effect (also the hold repeat). */
  tapCooldown: number;
  /** Downward acceleration as a fraction of baseSpeed per second. */
  gravity: number;
  /**
   * Share of the into-wall speed kept on a bounce. 1 = perfectly elastic,
   * below 1 the walls soak up energy, above 1 each bounce adds a little.
   */
  restitution: number;
  /**
   * Gravity mode: `restitution` used instead for the first wall hit after a
   * slam (lower = the slam's rebound is softened). Unused in Magnetism.
   */
  firstBounce: number;
  /**
   * Wall friction coefficient: along-wall speed lost on a bounce, in
   * proportion to how hard the ball hit. 0 = frictionless.
   */
  wallFriction: number;
  /**
   * Largest share (0–1) of the along-wall speed friction may remove in one
   * hit. 1 lets a steep hit stop all sideways motion, which snaps the ball
   * back through the ring's centre and can lock it onto a straight line.
   */
  frictionCap: number;
  /**
   * Bounce chaos: largest random tilt (degrees) added to a wall rebound.
   * The tilt leans the same way for several bounces, so tiny nudges add up
   * and break repeating paths (e.g. straight up and down). 0 = off.
   */
  bounceChaos: number;
  /**
   * Speed (px/s) the ball is always topped back up to. 0 = no floor, so an
   * untouched ball calms down and can come to rest on the rim.
   */
  speedFloor: number;
  /** Downward impulse (px/s) added when the player taps (gravity). */
  slam: number;
  /** Ring spin range in rad/s. */
  spinMin: number;
  spinMax: number;
  /**
   * How many breaches a ring can have. The count follows the ring's spin:
   * the slowest rings get gapCountMax, the fastest only gapCountMin.
   */
  gapCountMin: number;
  gapCountMax: number;
  /** Gap size in radians (start, and minimum after shrinking). */
  gapBase: number;
  gapMin: number;
  gapStep: number;
  /** First ring index that may carry hazards. */
  safeRings: number;
  /** Hazards every armed ring gets; chance rolls add more, up to hazardMax. */
  hazardMin: number;
  hazardChance: number;
  hazardStep: number;
  hazardChanceMax: number;
  hazardMax: number;
  /** Ring radius multiplier. */
  radiusFactor: number;
}

export const MODES: Record<ModeId, GameMode> = {
  gravity: {
    id: 'gravity',
    name: 'Gravity',
    tagline: 'Tap to slam down. Ride the arc through a breach.',
    accent: '#fbbf24',
    hue: 38,
    hueShift: 30,
    control: 'gravity',
    baseSpeed: 330,
    boost: 200,
    maxSpeed: 1250,
    overspeedDrag: 0.75,
    tapCooldown: 0.16,
    gravity: 1.4,
    restitution: 0.78,
    firstBounce: 0.5,
    wallFriction: 0.12,
    frictionCap: 0.5,
    bounceChaos: 2,
    speedFloor: 0,
    slam: 560,
    spinMin: 0.2,
    spinMax: 1.3,
    gapCountMin: 1,
    gapCountMax: 4,
    gapBase: 0.52,
    gapMin: 0.33,
    gapStep: 0.008,
    safeRings: 2,
    hazardMin: 0,
    hazardChance: 0.72,
    hazardStep: 0.05,
    hazardChanceMax: 0.96,
    hazardMax: 2,
    radiusFactor: 0.99,
  },
  magnetism: {
    id: 'magnetism',
    name: 'Magnetism',
    tagline: 'Tap ahead to pull the ball towards your finger.',
    accent: '#5eead4',
    hue: 168,
    hueShift: 26,
    control: 'magnetism',
    baseSpeed: 310,
    boost: 250,
    maxSpeed: 1100,
    overspeedDrag: 0.75,
    tapCooldown: 0.12,
    gravity: 0.16,
    restitution: 1.006,
    firstBounce: 1.006,
    wallFriction: 0,
    frictionCap: 0.5,
    bounceChaos: 2,
    speedFloor: 310,
    slam: 0,
    spinMin: 0.2,
    spinMax: 1.2,
    gapCountMin: 1,
    gapCountMax: 1,
    gapBase: 0.64,
    gapMin: 0.34,
    gapStep: 0.011,
    safeRings: 1,
    hazardMin: 2,
    hazardChance: 0.32,
    hazardStep: 0.04,
    hazardChanceMax: 0.85,
    hazardMax: 3,
    radiusFactor: 1,
  },
};

export const MODE_LIST: GameMode[] = Object.values(MODES);

/** The mode the big Play button starts. */
export const DEFAULT_MODE_ID: ModeId = 'gravity';
