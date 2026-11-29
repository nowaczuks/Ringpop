import type { ModeId } from './modes';

const KEY = 'ringpop.best.v1';
const MUTE_KEY = 'ringpop.muted.v1';
const MODE_KEY = 'ringpop.lastmode.v1';
const TUTORIAL_KEY = 'ringpop.tutorial.v1';

interface SaveData {
  overall: number;
  modes: Partial<Record<ModeId, number>>;
}

function read(): SaveData {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return { overall: 0, modes: {} };
    const parsed = JSON.parse(raw) as Partial<SaveData>;
    return {
      overall: Number.isFinite(parsed.overall) ? Number(parsed.overall) : 0,
      modes: parsed.modes ?? {},
    };
  } catch {
    return { overall: 0, modes: {} };
  }
}

function write(data: SaveData): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(data));
  } catch {
    /* storage can be unavailable — records are simply session-only */
  }
}

export function getBest(): number {
  return read().overall;
}

export function getModeBest(id: ModeId): number {
  return read().modes[id] ?? 0;
}

export function submitScore(score: number, mode: ModeId): { best: number; record: boolean } {
  const data = read();
  const record = score > data.overall;
  if (record) data.overall = score;
  if (score > (data.modes[mode] ?? 0)) data.modes[mode] = score;
  write(data);
  return { best: data.overall, record };
}

/** Forget every best score on this device (overall and per mode). */
export function resetScores(): void {
  write({ overall: 0, modes: {} });
}

export function isMuted(): boolean {
  try {
    return localStorage.getItem(MUTE_KEY) === '1';
  } catch {
    return false;
  }
}

export function setMuted(muted: boolean): void {
  try {
    localStorage.setItem(MUTE_KEY, muted ? '1' : '0');
  } catch {
    /* noop */
  }
}

export function getLastMode(): ModeId | null {
  try {
    const raw = localStorage.getItem(MODE_KEY);
    if (raw === 'gravity' || raw === 'magnetism') return raw;
  } catch {
    /* noop */
  }
  return null;
}

export function setLastMode(mode: ModeId): void {
  try {
    localStorage.setItem(MODE_KEY, mode);
  } catch {
    /* noop */
  }
}

export function hasSeenTutorial(): boolean {
  try {
    return localStorage.getItem(TUTORIAL_KEY) === '1';
  } catch {
    return false;
  }
}

export function markTutorialSeen(): void {
  try {
    localStorage.setItem(TUTORIAL_KEY, '1');
  } catch {
    /* noop */
  }
}
