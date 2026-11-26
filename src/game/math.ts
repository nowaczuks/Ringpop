export const TAU = Math.PI * 2;

export const clamp = (v: number, min: number, max: number): number =>
  v < min ? min : v > max ? max : v;

export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

export const rand = (min: number, max: number): number => min + Math.random() * (max - min);

export const randInt = (min: number, max: number): number =>
  Math.floor(rand(min, max + 1));

export const pick = <T>(items: readonly T[]): T =>
  items[Math.floor(Math.random() * items.length)];

/** Wrap an angle into [0, TAU). */
export const norm = (a: number): number => ((a % TAU) + TAU) % TAU;

/** Wrap an angle into (-PI, PI]. */
export const signedAngle = (a: number): number => {
  const n = norm(a);
  return n > Math.PI ? n - TAU : n;
};

/** Is `angle` inside the arc that starts at `start` and spans `size` radians? */
export const inArc = (angle: number, start: number, size: number): boolean =>
  norm(angle - start) <= size;

/** Do two arcs (start + size, in radians) overlap? */
export const arcsOverlap = (
  aStart: number,
  aSize: number,
  bStart: number,
  bSize: number,
): boolean =>
  inArc(aStart, bStart, bSize) ||
  inArc(aStart + aSize, bStart, bSize) ||
  inArc(bStart, aStart, aSize) ||
  inArc(bStart + bSize, aStart, aSize);

export const easeOutCubic = (t: number): number => 1 - Math.pow(1 - t, 3);

export const easeInCubic = (t: number): number => t * t * t;

export const easeOutQuint = (t: number): number => 1 - Math.pow(1 - t, 5);

export const easeOutBack = (t: number): number => {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
};

export const easeInOutCubic = (t: number): number =>
  t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;

export const dist = (x1: number, y1: number, x2: number, y2: number): number =>
  Math.hypot(x2 - x1, y2 - y1);
