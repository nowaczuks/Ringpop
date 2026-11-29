/**
 * Dev tuning panel. Only compiled in when __DEV_PANEL__ is true
 * (`npm run dev`, `npm run build:dev`, `npm run apk:dev`).
 *
 * It edits the live MODES objects, so every change applies on the next frame.
 * Tuned values are saved on the device (localStorage) and re-applied on launch
 * until reset. "Copy values" exports them in modes.ts format.
 */
import type { Game } from '../game/Game';
import { MODES, MODE_LIST, type GameMode, type ModeId } from '../game/modes';
import { getBest, resetScores } from '../game/storage';

type NumKey = {
  [K in keyof GameMode]: GameMode[K] extends number ? K : never;
}[keyof GameMode];

interface Knob {
  key: NumKey;
  label: string;
  hint: string;
  min: number;
  max: number;
  step: number;
  /** Only shown for modes with this control type. */
  only?: GameMode['control'];
}

interface Group {
  title: string;
  note?: string;
  knobs: Knob[];
}

const GROUPS: Group[] = [
  {
    title: 'Physics',
    knobs: [
      { key: 'gravity', label: 'Gravity', hint: 'downward pull, × cruise speed per s²', min: 0, max: 4, step: 0.05 },
      { key: 'restitution', label: 'Wall bounce', hint: 'share of into-wall speed kept; 1 = no loss', min: 0.2, max: 1.1, step: 0.01 },
      { key: 'wallFriction', label: 'Wall friction', hint: 'along-wall speed lost per hit', min: 0, max: 0.6, step: 0.01 },
      { key: 'frictionCap', label: 'Friction cap', hint: 'most of the sideways speed friction can remove in one hit; 1 = all (can lock the ball onto straight lines)', min: 0, max: 1, step: 0.05 },
      { key: 'bounceChaos', label: 'Bounce chaos', hint: 'largest random tilt of a rebound, in degrees; leans one way for a few bounces', min: 0, max: 10, step: 0.5 },
      { key: 'speedFloor', label: 'Speed floor', hint: 'px/s the ball is topped up to; 0 = it can rest', min: 0, max: 700, step: 10 },
      { key: 'baseSpeed', label: 'Cruise speed', hint: 'px/s; extra speed above it bleeds off (also scales gravity)', min: 100, max: 800, step: 10 },
      { key: 'overspeedDrag', label: 'Speed bleed', hint: 'per s; how fast speed above cruise fades', min: 0, max: 4, step: 0.05 },
      { key: 'maxSpeed', label: 'Max speed', hint: 'px/s hard cap', min: 300, max: 3000, step: 25 },
    ],
  },
  {
    title: 'Taps',
    knobs: [
      { key: 'slam', label: 'Slam', hint: 'px/s added downward per tap', min: 0, max: 1500, step: 10, only: 'gravity' },
      { key: 'firstBounce', label: 'First bounce', hint: 'wall bounce for the first hit after a slam (replaces Wall bounce once)', min: 0, max: 1.1, step: 0.01, only: 'gravity' },
      { key: 'boost', label: 'Pull', hint: 'px/s added towards the finger per tap', min: 0, max: 800, step: 10, only: 'magnetism' },
      { key: 'tapCooldown', label: 'Tap cooldown', hint: 's between taps / hold repeat', min: 0.03, max: 0.6, step: 0.01 },
    ],
  },
  {
    title: 'Rings',
    note: 'Applies to rings spawned after the change.',
    knobs: [
      { key: 'spinMin', label: 'Spin min', hint: 'rad/s', min: 0, max: 3, step: 0.05 },
      { key: 'spinMax', label: 'Spin max', hint: 'rad/s', min: 0, max: 3, step: 0.05 },
      { key: 'gapBase', label: 'Gap size', hint: 'rad on the first ring (shrinks per ring)', min: 0.2, max: 1.4, step: 0.01 },
      { key: 'gapCountMax', label: 'Gaps, slow ring', hint: 'breaches on the slowest-spinning rings', min: 1, max: 6, step: 1 },
      { key: 'gapCountMin', label: 'Gaps, fast ring', hint: 'breaches on the fastest-spinning rings', min: 1, max: 6, step: 1 },
      { key: 'hazardMin', label: 'Hazards min', hint: 'danger zones on every armed ring', min: 0, max: 5, step: 1 },
      { key: 'hazardMax', label: 'Hazards max', hint: 'cap after chance rolls (more likely on later rings)', min: 0, max: 5, step: 1 },
    ],
  },
];

const ALL_KNOBS = GROUPS.flatMap((g) => g.knobs);
const STORE_KEY = 'ringpop.dev.tuning.v1';

type Values = Partial<Record<NumKey, number>>;
type Overrides = Partial<Record<ModeId, Values>>;

function loadOverrides(): Overrides {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    return raw ? (JSON.parse(raw) as Overrides) : {};
  } catch {
    return {};
  }
}

function saveOverrides(o: Overrides): void {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(o));
  } catch {
    /* storage unavailable: tuning lasts for this session only */
  }
}

/** Compact number: up to 3 decimals, no trailing zeros. */
const num = (v: number): string => String(Number(v.toFixed(3)));

function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function button(className: string, text: string): HTMLButtonElement {
  const b = h('button', className, text);
  b.type = 'button';
  return b;
}

export interface DevPanelHooks {
  /** Called after the best scores were reset, so the UI can redraw them. */
  onScoresReset?: () => void;
}

export function mountDevPanel(game: Game, hooks: DevPanelHooks = {}): void {
  // Snapshot the shipped defaults before applying saved tuning.
  const defaults = {} as Record<ModeId, Record<NumKey, number>>;
  for (const m of MODE_LIST) {
    const d = {} as Record<NumKey, number>;
    for (const k of ALL_KNOBS) d[k.key] = m[k.key];
    defaults[m.id] = d;
  }
  const saved = loadOverrides();
  for (const m of MODE_LIST) {
    const o = saved[m.id];
    if (!o) continue;
    for (const k of ALL_KNOBS) {
      const v = o[k.key];
      if (typeof v === 'number' && Number.isFinite(v)) m[k.key] = v;
    }
  }

  const isDirty = (id: ModeId): boolean =>
    ALL_KNOBS.some((k) => MODES[id][k.key] !== defaults[id][k.key]);

  const persist = (): void => {
    const out: Overrides = {};
    for (const m of MODE_LIST) {
      const diff: Values = {};
      for (const k of ALL_KNOBS) {
        if (m[k.key] !== defaults[m.id][k.key]) diff[k.key] = m[k.key];
      }
      if (Object.keys(diff).length > 0) out[m.id] = diff;
    }
    saveOverrides(out);
  };

  injectStyles();

  // ------------------------------------------------------------------ shell
  const toggle = button('devp-toggle', 'DEV');
  toggle.setAttribute('aria-expanded', 'false');
  const panel = h('section', 'devp');
  panel.hidden = true;
  panel.setAttribute('aria-label', 'Dev tuning panel');
  // Keys typed into the panel (arrows on sliders, Space on buttons) must not
  // reach the game's global keyboard controls.
  panel.addEventListener('keydown', (e) => e.stopPropagation());

  const head = h('header', 'devp-head');
  const title = h('span', 'devp-title', 'DEV TUNING');
  const tabs = h('div', 'devp-tabs');
  const close = button('devp-close', '×');
  close.setAttribute('aria-label', 'Collapse dev panel');
  head.append(title, tabs, close);

  const stats = h('div', 'devp-stats');
  const body = h('div', 'devp-body');

  const godLabel = h('label', 'devp-check');
  const god = document.createElement('input');
  god.type = 'checkbox';
  godLabel.append(god, document.createTextNode('No death (hazards act as wall)'));

  const actions = h('div', 'devp-actions');
  const copyBtn = button('devp-btn', 'Copy values');
  const resetBtn = button('devp-btn', 'Reset');
  actions.append(copyBtn, resetBtn);

  const scoreActions = h('div', 'devp-actions');
  const scoresBtn = button('devp-btn devp-danger', 'Reset best scores');
  scoreActions.append(scoresBtn);

  const out = h('textarea', 'devp-out');
  out.readOnly = true;
  out.hidden = true;
  out.rows = 8;

  const note = h('p', 'devp-note', 'Changes apply live and stay saved on this device until reset.');

  panel.append(head, stats, body, godLabel, actions, out, scoreActions, note);
  document.body.append(toggle, panel);

  // ------------------------------------------------------------------ state
  let editing: ModeId = game.getMode().id;

  const render = (): void => {
    const mode = MODES[editing];
    panel.style.setProperty('--devp-accent', mode.accent);
    resetBtn.textContent = `Reset ${mode.name}`;

    tabs.replaceChildren(
      ...MODE_LIST.map((m) => {
        const tab = button('devp-tab', m.name);
        tab.classList.toggle('active', m.id === editing);
        tab.classList.toggle('dirty', isDirty(m.id));
        tab.addEventListener('click', () => {
          editing = m.id;
          out.hidden = true;
          render();
        });
        return tab;
      }),
    );

    body.replaceChildren(
      ...GROUPS.map((group) => {
        const wrap = h('div', 'devp-group');
        wrap.append(h('h3', '', group.title));
        if (group.note) wrap.append(h('p', 'devp-hint', group.note));
        for (const knob of group.knobs) {
          if (knob.only && knob.only !== mode.control) continue;
          wrap.append(row(knob));
        }
        return wrap;
      }),
    );
  };

  const row = (knob: Knob): HTMLElement => {
    const mode = MODES[editing];
    const def = defaults[editing][knob.key];

    const wrap = h('div', 'devp-row');
    const top = h('div', 'devp-row-top');
    const minus = button('devp-nudge', '−');
    minus.setAttribute('aria-label', `Decrease ${knob.label}`);
    const val = h('span', 'devp-val');
    const plus = button('devp-nudge', '+');
    plus.setAttribute('aria-label', `Increase ${knob.label}`);
    top.append(h('span', 'devp-label', knob.label), minus, val, plus);

    const input = document.createElement('input');
    input.type = 'range';
    input.min = String(knob.min);
    input.max = String(knob.max);
    input.step = String(knob.step);
    input.setAttribute('aria-label', knob.label);

    const hint = h('div', 'devp-hint', `${knob.hint} · default ${num(def)}`);

    const show = (v: number): void => {
      val.textContent = num(v);
      wrap.classList.toggle('changed', v !== def);
    };

    const set = (raw: number, fromSlider: boolean): void => {
      const v = Number(Math.min(knob.max, Math.max(knob.min, raw)).toFixed(3));
      mode[knob.key] = v;
      show(v);
      if (!fromSlider) input.value = String(v);
      persist();
      for (const tab of tabs.children) {
        if (tab.textContent === mode.name) tab.classList.toggle('dirty', isDirty(editing));
      }
    };

    input.value = String(mode[knob.key]);
    show(mode[knob.key]);
    input.addEventListener('input', () => set(Number(input.value), true));
    minus.addEventListener('click', () => set(mode[knob.key] - knob.step, false));
    plus.addEventListener('click', () => set(mode[knob.key] + knob.step, false));

    wrap.append(top, input, hint);
    return wrap;
  };

  const exportText = (): string => {
    const mode = MODES[editing];
    const lines = [`// Ringpop dev tuning: ${mode.name} (src/game/modes.ts)`];
    for (const k of ALL_KNOBS) {
      if (k.only && k.only !== mode.control) continue;
      const v = mode[k.key];
      const def = defaults[editing][k.key];
      lines.push(`${k.key}: ${num(v)},${v !== def ? ` // was ${num(def)}` : ''}`);
    }
    return lines.join('\n');
  };

  // ------------------------------------------------------------------ live readout
  const tick = (): void => {
    if (panel.hidden) return;
    const m = game.getMode();
    const speed = Math.round(game.getBallSpeed());
    // The menu demo runs its own softened physics; tuning shows up in runs.
    stats.textContent =
      game.phase === 'menu'
        ? `menu demo · ball ${speed} px/s · start a run to feel the tuning`
        : `${m.name} · ball ${speed} px/s · gravity ${Math.round(m.baseSpeed * m.gravity)} px/s²`;
    requestAnimationFrame(tick);
  };

  // ------------------------------------------------------------------ wiring
  const setOpen = (open: boolean): void => {
    panel.hidden = !open;
    toggle.classList.toggle('open', open);
    toggle.setAttribute('aria-expanded', String(open));
    if (open) {
      if (game.phase !== 'menu') editing = game.getMode().id;
      out.hidden = true;
      render();
      tick();
    }
  };

  toggle.addEventListener('click', () => setOpen(Boolean(panel.hidden)));
  close.addEventListener('click', () => setOpen(false));

  god.addEventListener('change', () => {
    game.invincible = god.checked;
    toggle.textContent = god.checked ? 'DEV · NO DEATH' : 'DEV';
  });

  copyBtn.addEventListener('click', () => {
    const text = exportText();
    out.value = text;
    out.hidden = false;
    const done = (label: string): void => {
      copyBtn.textContent = label;
      window.setTimeout(() => (copyBtn.textContent = 'Copy values'), 1600);
    };
    navigator.clipboard
      .writeText(text)
      .then(() => done('Copied ✓'))
      .catch(() => {
        out.focus();
        out.select();
        done('Copy from the box');
      });
  });

  resetBtn.addEventListener('click', () => {
    const mode = MODES[editing];
    for (const k of ALL_KNOBS) mode[k.key] = defaults[editing][k.key];
    persist();
    out.hidden = true;
    render();
  });

  // Two taps: the first arms the button for a few seconds, the second wipes
  // the records, so a stray tap never loses them.
  let armed = 0;
  const disarm = (label = 'Reset best scores'): void => {
    window.clearTimeout(armed);
    armed = 0;
    scoresBtn.classList.remove('is-armed');
    scoresBtn.textContent = label;
  };
  scoresBtn.addEventListener('click', () => {
    if (!armed) {
      scoresBtn.classList.add('is-armed');
      scoresBtn.textContent = `Tap again to reset (best ${getBest()})`;
      armed = window.setTimeout(() => disarm(), 4000);
      return;
    }
    resetScores();
    game.reloadBest();
    hooks.onScoresReset?.();
    disarm('Scores reset ✓');
    window.setTimeout(() => {
      if (!armed) scoresBtn.textContent = 'Reset best scores';
    }, 1600);
  });
}

function injectStyles(): void {
  const style = document.createElement('style');
  style.textContent = `
.devp-toggle {
  position: fixed;
  left: calc(env(safe-area-inset-left, 0px) + 12px);
  bottom: calc(env(safe-area-inset-bottom, 0px) + 12px);
  z-index: 60;
  height: 30px;
  padding: 0 12px;
  border-radius: 999px;
  border: 1px solid rgba(251, 191, 36, 0.45);
  background: rgba(12, 15, 30, 0.86);
  color: #fbbf24;
  font: 800 11px/1 var(--font);
  letter-spacing: 0.16em;
  cursor: pointer;
}
.devp-toggle.open { background: rgba(251, 191, 36, 0.16); }

.devp {
  --devp-accent: #fbbf24;
  position: fixed;
  left: calc(env(safe-area-inset-left, 0px) + 10px);
  right: calc(env(safe-area-inset-right, 0px) + 10px);
  bottom: calc(env(safe-area-inset-bottom, 0px) + 52px);
  z-index: 60;
  max-width: 420px;
  max-height: min(56vh, 600px);
  overflow-y: auto;
  overscroll-behavior: contain;
  touch-action: pan-y;
  padding: 12px 14px 14px;
  border-radius: 18px;
  background: rgba(9, 11, 24, 0.95);
  border: 1px solid rgba(255, 255, 255, 0.1);
  box-shadow: 0 18px 50px rgba(0, 0, 0, 0.55);
  color: var(--ink);
  font: 500 13px/1.35 var(--font);
}
.devp[hidden] { display: none; }

.devp-head { display: flex; align-items: center; gap: 8px; margin-bottom: 8px; }
.devp-title { margin-right: auto; font-size: 10px; font-weight: 800; letter-spacing: 0.18em; color: var(--muted); }
.devp-tabs { display: flex; gap: 6px; }
.devp-tab {
  padding: 7px 11px;
  border-radius: 999px;
  border: 1px solid rgba(255, 255, 255, 0.12);
  background: transparent;
  color: var(--muted);
  font: 700 12px/1 var(--font);
  cursor: pointer;
}
.devp-tab.active { color: var(--devp-accent); border-color: currentColor; background: rgba(255, 255, 255, 0.05); }
.devp-tab.dirty::after { content: ' •'; }
.devp-close {
  width: 30px;
  height: 30px;
  border-radius: 50%;
  border: 1px solid rgba(255, 255, 255, 0.12);
  background: rgba(255, 255, 255, 0.04);
  color: var(--ink);
  font: 500 18px/1 var(--font);
  cursor: pointer;
}

.devp-stats {
  padding: 7px 10px;
  border-radius: 10px;
  background: rgba(255, 255, 255, 0.05);
  color: var(--muted);
  font-size: 11px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}

.devp-group { margin-top: 12px; }
.devp-group h3 {
  margin: 0 0 2px;
  font-size: 10px;
  font-weight: 800;
  letter-spacing: 0.18em;
  text-transform: uppercase;
  color: var(--muted);
}
.devp-row { padding: 8px 0 6px; border-bottom: 1px solid rgba(255, 255, 255, 0.06); }
.devp-row-top { display: flex; align-items: center; gap: 6px; }
.devp-label { margin-right: auto; font-weight: 600; }
.devp-val { min-width: 54px; text-align: center; font-weight: 700; font-variant-numeric: tabular-nums; }
.devp-row.changed .devp-val { color: var(--devp-accent); }
.devp-nudge {
  width: 32px;
  height: 30px;
  border-radius: 9px;
  border: 1px solid rgba(255, 255, 255, 0.12);
  background: rgba(255, 255, 255, 0.05);
  color: var(--ink);
  font: 600 16px/1 var(--font);
  cursor: pointer;
}
.devp input[type='range'] { width: 100%; height: 24px; margin: 4px 0 0; accent-color: var(--devp-accent); }
.devp-hint { margin: 0; font-size: 11px; color: var(--muted); }

.devp-check { display: flex; align-items: center; gap: 9px; margin-top: 14px; font-weight: 600; cursor: pointer; }
.devp-check input { width: 18px; height: 18px; margin: 0; accent-color: var(--devp-accent); }

.devp-actions { display: flex; gap: 8px; margin-top: 12px; }
.devp-btn {
  flex: 1;
  height: 38px;
  border-radius: 11px;
  border: 1px solid rgba(255, 255, 255, 0.14);
  background: rgba(255, 255, 255, 0.06);
  color: var(--ink);
  font: 700 12px/1 var(--font);
  letter-spacing: 0.04em;
  cursor: pointer;
}
.devp-danger { border-color: rgba(255, 92, 120, 0.4); color: #ff9db0; }
.devp-danger.is-armed { background: rgba(255, 59, 92, 0.22); border-color: #ff5c78; color: #fff; }
.devp-out {
  width: 100%;
  margin-top: 10px;
  padding: 8px;
  border-radius: 10px;
  border: 1px solid rgba(255, 255, 255, 0.12);
  background: rgba(0, 0, 0, 0.35);
  color: var(--ink);
  font: 12px/1.4 ui-monospace, SFMono-Regular, Menlo, monospace;
  resize: vertical;
  user-select: text;
  -webkit-user-select: text;
}
.devp-out[hidden] { display: none; }
.devp-note { margin: 10px 0 0; font-size: 11px; color: var(--muted); }
`;
  document.head.append(style);
}
