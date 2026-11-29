import '@fontsource-variable/outfit';
import './styles.css';
import { Capacitor } from '@capacitor/core';
import { App } from '@capacitor/app';
import { StatusBar, Style } from '@capacitor/status-bar';

import { Game, type GameOverResult } from './game/Game';
import { Sound } from './game/audio';
import { DEFAULT_MODE_ID, MODES, MODE_LIST, type ModeId } from './game/modes';
import { getBest, getModeBest, isMuted, setLastMode, setMuted } from './game/storage';

function el<T extends HTMLElement>(id: string): T {
  const node = document.getElementById(id);
  if (!node) throw new Error(`Missing #${id}`);
  return node as T;
}

const canvas = el<HTMLCanvasElement>('stage');
const menu = el<HTMLElement>('menu');
const hud = el<HTMLElement>('hud');
const scoreEl = el<HTMLElement>('score');
const hudMode = el<HTMLElement>('hud-mode');
const hudBest = el<HTMLElement>('hud-best');
const menuBest = el<HTMLElement>('menu-best');
const recordToast = el<HTMLElement>('record-toast');
const boostHint = el<HTMLElement>('boost-hint');
const playBtn = el<HTMLButtonElement>('play-btn');
const modesBtn = el<HTMLButtonElement>('modes-btn');
const soundBtn = el<HTMLButtonElement>('sound-btn');
const pauseBtn = el<HTMLButtonElement>('pause-btn');
const gameover = el<HTMLElement>('gameover');
const goCard = el<HTMLElement>('go-card');
const goScore = el<HTMLElement>('go-score');
const goBest = el<HTMLElement>('go-best');
const goRecord = el<HTMLElement>('go-record');
const goMode = el<HTMLElement>('go-mode');
const againBtn = el<HTMLButtonElement>('again-btn');
const menuBtn = el<HTMLButtonElement>('menu-btn');
const pauseOverlay = el<HTMLElement>('pause-overlay');
const pauseScore = el<HTMLElement>('pause-score');
const resumeBtn = el<HTMLButtonElement>('resume-btn');
const quitBtn = el<HTMLButtonElement>('quit-btn');
const modesPanel = el<HTMLElement>('modes-panel');
const modesClose = el<HTMLButtonElement>('modes-close');
const modeList = el<HTMLElement>('mode-list');
const domConfetti = el<HTMLElement>('dom-confetti');

const sound = new Sound();
sound.setMuted(isMuted());

let currentMode: ModeId = DEFAULT_MODE_ID;
let recordTimer = 0;
let hintTimer = 0;
let confettiTimer = 0;

const MODE_RING = `
  <svg viewBox="0 0 40 40" fill="none" aria-hidden="true">
    <circle cx="20" cy="20" r="15.5" stroke="currentColor" stroke-width="4"
      stroke-linecap="round" stroke-dasharray="79 18" transform="rotate(-42 20 20)" />
    <circle cx="20" cy="20" r="3.2" fill="currentColor" opacity="0.85" />
  </svg>`;

// -------------------------------------------------------------------------- game

const game = new Game(canvas, sound, {
  onScore(score) {
    scoreEl.textContent = String(score);
    hudBest.textContent = String(Math.max(getBest(), score));
    scoreEl.classList.remove('pop');
    void scoreEl.offsetWidth;
    scoreEl.classList.add('pop');
  },
  onRecord(score) {
    hudBest.textContent = String(score);
    showRecordToast();
  },
  onGameOver(result) {
    handleGameOver(result);
  },
});

// ------------------------------------------------------------------------- helpers

function refreshBests(): void {
  const best = getBest();
  menuBest.textContent = String(best);
  hudBest.textContent = String(Math.max(best, game.getScore()));
}

function setHidden(node: HTMLElement, hidden: boolean): void {
  node.classList.toggle('is-hidden', hidden);
  node.setAttribute('aria-hidden', String(hidden));
}

function showRecordToast(): void {
  recordToast.classList.add('show');
  window.clearTimeout(recordTimer);
  recordTimer = window.setTimeout(() => recordToast.classList.remove('show'), 2700);
}

function showBoostHint(): void {
  boostHint.classList.add('show');
  window.clearTimeout(hintTimer);
  hintTimer = window.setTimeout(() => boostHint.classList.remove('show'), 3200);
}

function launchDomConfetti(): void {
  const colors = ['#fbbf24', '#f472b6', '#5eead4', '#a78bfa', '#f87171', '#fde68a', '#67e8f9'];
  domConfetti.replaceChildren();
  for (let i = 0; i < 34; i += 1) {
    const bit = document.createElement('i');
    const size = 4 + Math.random() * 6;
    bit.style.left = `${Math.random() * 100}%`;
    bit.style.width = `${size}px`;
    bit.style.height = `${size * (1.2 + Math.random())}px`;
    bit.style.background = colors[Math.floor(Math.random() * colors.length)];
    bit.style.opacity = String(0.7 + Math.random() * 0.3);
    bit.style.animationDuration = `${1.9 + Math.random() * 1.7}s`;
    bit.style.animationDelay = `${Math.random() * 0.5}s`;
    bit.style.setProperty('--drift', `${-140 + Math.random() * 280}px`);
    bit.style.setProperty('--spin', `${(Math.random() < 0.5 ? -1 : 1) * (360 + Math.random() * 720)}deg`);
    domConfetti.appendChild(bit);
  }
  window.clearTimeout(confettiTimer);
  confettiTimer = window.setTimeout(() => domConfetti.replaceChildren(), 4600);
}

// --------------------------------------------------------------------------- flow

function startRun(modeId: ModeId): void {
  sound.unlock();
  sound.click();
  currentMode = modeId;
  setLastMode(modeId);

  const mode = MODES[modeId];
  setHidden(menu, true);
  setHidden(gameover, true);
  setHidden(pauseOverlay, true);
  setHidden(modesPanel, true);
  hud.classList.remove('is-hidden');
  hud.setAttribute('aria-hidden', 'false');

  hudMode.textContent = mode.name.toUpperCase();
  hudMode.style.color = mode.accent;
  boostHint.textContent = mode.control === 'gravity' ? 'TAP TO SLAM DOWN' : 'TAP AHEAD TO STEER';
  scoreEl.textContent = '0';
  recordToast.classList.remove('show');
  viewBestAtStart();
  game.start(modeId);
  showBoostHint();
}

function viewBestAtStart(): void {
  const best = getBest();
  menuBest.textContent = String(best);
  hudBest.textContent = String(best);
}

function handleGameOver(result: GameOverResult): void {
  recordToast.classList.remove('show');
  boostHint.classList.remove('show');
  hud.classList.add('is-hidden');
  hud.setAttribute('aria-hidden', 'true');

  goScore.textContent = String(result.score);
  goBest.textContent = String(result.best);
  goRecord.classList.toggle('is-hidden', !result.record);
  goCard.classList.toggle('record', result.record);
  goMode.textContent = `${MODES[result.mode].name.toUpperCase()} MODE`;
  setHidden(gameover, false);
  refreshBests();

  if (result.record) {
    launchDomConfetti();
    hudBest.textContent = String(result.best);
  }
}

function goToMenu(): void {
  game.toMenu();
  setHidden(gameover, true);
  setHidden(pauseOverlay, true);
  setHidden(modesPanel, true);
  hud.classList.add('is-hidden');
  hud.setAttribute('aria-hidden', 'true');
  setHidden(menu, false);
  recordToast.classList.remove('show');
  boostHint.classList.remove('show');
  refreshBests();
}

function playDefault(): void {
  startRun(DEFAULT_MODE_ID);
}

function openPause(): void {
  if (game.phase !== 'playing' || game.isPaused()) return;
  game.setPaused(true);
  pauseScore.textContent = String(game.getScore());
  setHidden(pauseOverlay, false);
  boostHint.classList.remove('show');
  sound.click();
}

function resume(): void {
  setHidden(pauseOverlay, true);
  game.setPaused(false);
  sound.click();
}

function quitRun(): void {
  game.setPaused(false);
  goToMenu();
  sound.click();
}

// -------------------------------------------------------------------------- modes

function renderModes(): void {
  modeList.replaceChildren();
  for (const mode of MODE_LIST) {
    const best = getModeBest(mode.id);
    const card = document.createElement('button');
    card.type = 'button';
    card.className = 'mode-card';
    card.style.setProperty('--accent', mode.accent);
    card.innerHTML = `
      <span class="mode-emblem" aria-hidden="true">${MODE_RING}</span>
      <span class="mode-info">
        <strong>${mode.name}</strong>
        <small>${mode.tagline}</small>
      </span>
      <span class="mode-best"><span>BEST</span><b>${best}</b></span>
    `;
    card.addEventListener('click', () => {
      sound.unlock();
      closeModes();
      startRun(mode.id);
    });
    modeList.appendChild(card);
  }
}

function openModes(): void {
  sound.unlock();
  sound.click();
  renderModes();
  setHidden(modesPanel, false);
}

function closeModes(): void {
  setHidden(modesPanel, true);
}

// ------------------------------------------------------------------------- wiring

playBtn.addEventListener('click', () => {
  playDefault();
});

// Tapping anywhere on the menu (outside its buttons) jumps straight into a
// Gravity run, same as PLAY.
menu.addEventListener('click', (event) => {
  if ((event.target as HTMLElement).closest('button')) return;
  if (game.phase !== 'menu' || !modesPanel.classList.contains('is-hidden')) return;
  playDefault();
});

modesBtn.addEventListener('click', () => {
  openModes();
});

modesClose.addEventListener('click', (e) => {
  e.stopPropagation();
  sound.click();
  closeModes();
});

modesPanel.querySelector('[data-close]')?.addEventListener('click', () => {
  closeModes();
});

pauseBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  openPause();
});

resumeBtn.addEventListener('click', () => {
  resume();
});

quitBtn.addEventListener('click', () => {
  quitRun();
});

againBtn.addEventListener('click', () => {
  sound.click();
  startRun(currentMode);
});

menuBtn.addEventListener('click', () => {
  sound.click();
  goToMenu();
});

soundBtn.addEventListener('click', () => {
  sound.unlock();
  const next = !sound.isMuted;
  sound.setMuted(next);
  setMuted(next);
  refreshSoundButton();
  if (!next) sound.click();
});

function refreshSoundButton(): void {
  const muted = sound.isMuted;
  soundBtn.classList.toggle('muted', muted);
  soundBtn.setAttribute('aria-pressed', String(muted));
  soundBtn.setAttribute('aria-label', muted ? 'Unmute sound' : 'Mute sound');
}

// Input: tap / hold anywhere in the play field to boost.
canvas.addEventListener('pointerdown', (event) => {
  event.preventDefault();
  sound.unlock();
  if (game.phase === 'playing' && !game.isPaused()) {
    game.pointerDown(event.clientX, event.clientY);
  }
});

canvas.addEventListener('pointermove', (event) => {
  if (game.phase === 'playing' && !game.isPaused()) {
    game.pointerMove(event.clientX, event.clientY);
  }
});

window.addEventListener('pointerup', () => game.pointerUp());
window.addEventListener('pointercancel', () => game.pointerUp());
window.addEventListener('blur', () => game.pointerUp());

window.addEventListener('keydown', (event) => {
  if (event.code === 'Space') {
    event.preventDefault();
    // Holding Space auto-repeats keydown; only a fresh press counts as a tap.
    if (event.repeat) return;
    if (game.phase === 'menu' && modesPanel.classList.contains('is-hidden')) {
      playDefault();
    } else if (game.phase === 'playing' && !game.isPaused()) {
      sound.unlock();
      game.pointerDown();
    }  }

  if (event.code === 'Escape') {
    if (!modesPanel.classList.contains('is-hidden')) {
      closeModes();
    } else if (!pauseOverlay.classList.contains('is-hidden')) {
      resume();
    } else if (game.phase === 'playing') {
      openPause();
    }
  }

  if (event.code === 'Enter' && game.phase === 'gameover') {
    startRun(currentMode);
  }
});

window.addEventListener('keyup', (event) => {
  if (event.code === 'Space') game.pointerUp();
});

document.addEventListener('visibilitychange', () => {
  if (document.hidden && game.phase === 'playing' && !game.isPaused()) openPause();
});

document.addEventListener('contextmenu', (event) => event.preventDefault());
document.addEventListener('gesturestart', (event) => event.preventDefault());

// ------------------------------------------------------------------- native shell

if (Capacitor.isNativePlatform()) {
  void StatusBar.setStyle({ style: Style.Light }).catch(() => undefined);
  void StatusBar.setBackgroundColor({ color: '#05060f' }).catch(() => undefined);
  void StatusBar.setOverlaysWebView({ overlay: false }).catch(() => undefined);

  void App.addListener('backButton', () => {
    if (!modesPanel.classList.contains('is-hidden')) {
      closeModes();
      return;
    }
    if (!pauseOverlay.classList.contains('is-hidden')) {
      quitRun();
      return;
    }
    if (!gameover.classList.contains('is-hidden')) {
      goToMenu();
      return;
    }
    if (game.phase === 'playing') {
      openPause();
      return;
    }
    void App.exitApp().catch(() => undefined);
  });

  void App.addListener('appStateChange', ({ isActive }) => {
    if (!isActive && game.phase === 'playing' && !game.isPaused()) openPause();
  });
}

// --------------------------------------------------------------------------- boot

refreshSoundButton();
refreshBests();
renderModes();
setHidden(gameover, true);
setHidden(pauseOverlay, true);
setHidden(modesPanel, true);

if (import.meta.env.DEV) {
  (window as unknown as { __ringpop?: Game }).__ringpop = game;
}

// Dev tuning panel: compiled in only for dev builds (see vite.config.ts).
if (__DEV_PANEL__) {
  void import('./dev/devPanel').then(({ mountDevPanel }) =>
    mountDevPanel(game, {
      onScoresReset: () => {
        refreshBests();
        renderModes();
      },
    }),
  );
}

// Keep the layout safe when the mobile URL bar or keyboard changes the viewport.
if (window.visualViewport) {
  window.visualViewport.addEventListener('resize', () => {
    window.dispatchEvent(new Event('resize'));
  });
}
