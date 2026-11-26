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
  /** Downward acceleration as a fraction of baseSpeed per second. */
  gravity: number;
  /** Downward impulse (px/s) added when the player taps (gravity). */
  slam: number;
  /** Ring spin range in rad/s. */
  spinMin: number;
  spinMax: number;
  /** How many breaches a ring can have. */
  gapCountMin: number;
  gapCountMax: number;
  /** Gap size in radians (start, and minimum after shrinking). */
  gapBase: number;
  gapMin: number;
  gapStep: number;
  /** First ring index that may carry hazards. */
  safeRings: number;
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
    gravity: 1.15,
    slam: 440,
    spinMin: 0.4,
    spinMax: 0.8,
    gapCountMin: 2,
    gapCountMax: 3,
    gapBase: 0.52,
    gapMin: 0.33,
    gapStep: 0.008,
    safeRings: 2,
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
    gravity: 0.16,
    slam: 0,
    spinMin: 0.45,
    spinMax: 0.85,
    gapCountMin: 1,
    gapCountMax: 1,
    gapBase: 0.64,
    gapMin: 0.34,
    gapStep: 0.011,
    safeRings: 1,
    hazardChance: 0.32,
    hazardStep: 0.04,
    hazardChanceMax: 0.85,
    hazardMax: 2,
    radiusFactor: 1,
  },
};

export const MODE_LIST: GameMode[] = Object.values(MODES);

/** The mode the big Play button starts. */
export const DEFAULT_MODE_ID: ModeId = 'gravity';
