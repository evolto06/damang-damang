import './style.css';
import { createAI, decideAI } from './ai.js';
import { createGameAudio } from './audio.js';
import { COMBAT } from './combat.js';
import { renderDialog } from './dialog.js';
import { byId, setHidden, setText } from './dom.js';
import { createGraphics } from './graphics.js';
import { createHud } from './hud.js';
import { createImpactFeedback, updateImpactFeedback } from './impact-feedback.js';
import { createInput } from './input.js';
import { createCoaching, createSeries, nextSeriesRound, scoreRound } from './match-flow.js';
import { RULES } from './movement.js';
import { createRuntime, frameRuntime, pauseRuntime, restartRuntime, setReady } from './runtime.js';
import { loadSetting, saveSetting } from './settings.js';

// Leaves room for the knockout fall and the move to the winner.
const RESULT_DELAY = 1900;
const canvas = byId('scene');
const boot = window.__damangBoot ?? {};
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
const startButtons = [byId('start-bot'), byId('start-pvp')];

function setStartStatus(message, state) {
  const status = byId('start-status');
  status.textContent = message;
  status.dataset.state = state;
  for (const button of startButtons) button.disabled = state !== 'ready';
  byId('start-retry').hidden = state !== 'error';
}
function launchError(message) {
  boot.failed = true;
  setStartStatus(message, 'error');
}
let graphics;
try {
  graphics = createGraphics(canvas);
} catch (error) {
  launchError(
    'The game needs WebGL to run. Try a browser with hardware acceleration enabled, then reload.',
  );
  throw error;
}

const audio = createGameAudio();
const runtime = createRuntime({ createOpponent: createAI, decideOpponent: decideAI });
let series = createSeries(),
  impacts = createImpactFeedback(),
  resultAt = null,
  previousFrame = null,
  hintsEnabled = loadSetting('hints', true),
  coachingFinished = loadSetting('coachingDone', false),
  touchPvp = false;

// Lifecycle commands shared by buttons, keyboard and controllers.
const game = {
  started: false,
  assetsReady: false,
  dialog: null,
  start: startMatch,
  restart: restartMatch,
  setPaused,
  changeMode,
};
const input = createInput({ runtime, game, onGesture: () => audio.unlock() });
runtime.inputSources = input.sources;
const hud = createHud({ runtime, input });
touchPvp = input.touch;

function showDialog(kind) {
  game.dialog = kind;
  renderDialog(kind, { runtime, series });
  if (!kind) canvas.focus({ preventScroll: true });
}
function resetRound() {
  resultAt = null;
  impacts = createImpactFeedback();
  audio.reset();
  graphics.resetEffects();
  input.clear();
}
function setInMatch(value) {
  game.started = value;
  setHidden(byId('start-screen'), value);
  byId('game').classList.toggle('at-menu', !value);
  const ui = byId('match-ui');
  ui.inert = !value;
  canvas.tabIndex = value ? 0 : -1;
  for (const element of [ui, canvas]) {
    if (value) element.removeAttribute('aria-hidden');
    else element.setAttribute('aria-hidden', 'true');
  }
  updateTouchLayout();
}
function startMatch(mode) {
  if (navigator.userActivation?.isActive) audio.unlock();
  input.selectMode(mode);
  if (!game.assetsReady || game.started) return;
  runtime.mode = mode;
  runtime.coaching = mode === 'bot' ? createCoaching(byId('coaching-choice').checked) : null;
  series = createSeries();
  restartRuntime(runtime, performance.now(), byId('stage-choice').value);
  graphics.setStage(runtime.world.stage, runtime.world.fighters);
  setText(byId('stage-name'), runtime.world.stage.name);
  resetRound();
  hud.setMode(mode);
  setReady(runtime, true);
  setInMatch(true);
  resize();
  canvas.focus({ preventScroll: true });
}
function setPaused(value) {
  if (!game.started || runtime.world.status === 'ended') return;
  input.clear();
  pauseRuntime(runtime, value);
  showDialog(value ? 'pause' : null);
}
function restartMatch() {
  if (!game.started || (runtime.world.status === 'ended' && game.dialog !== 'result')) return;
  series = createSeries();
  resetRound();
  restartRuntime(runtime);
  byId('round-announcement').textContent = '';
  showDialog(null);
}
function continueMatch() {
  if (series.complete) {
    restartMatch();
    return;
  }
  if (!nextSeriesRound(series)) return;
  resetRound();
  restartRuntime(runtime);
  byId('round-announcement').textContent =
    `Round ${series.round}. Score ${series.wins.join(' to ')}.`;
  showDialog(null);
}
function changeMode() {
  resetRound();
  setReady(runtime, false);
  game.dialog = null;
  setHidden(byId('overlay'), true);
  byId('round-announcement').textContent = '';
  setInMatch(false);
  startButtons[0].focus();
}
function finishCoaching() {
  if (runtime.coaching) runtime.coaching.step = 'done';
  coachingFinished = true;
  byId('coaching-choice').checked = false;
  saveSetting('coachingDone', true);
}
function updateTouchLayout() {
  const enabled = game.started && runtime.mode === 'pvp' && touchPvp;
  byId('game').classList.toggle('touch-pvp', enabled);
  setHidden(byId('p2-controls'), !enabled);
}
function updateMute() {
  byId('mute').setAttribute('aria-pressed', String(audio.muted));
  setText(byId('mute'), audio.muted ? 'Unmute sound' : 'Mute sound');
}
function resize() {
  const { width, height, top } = canvas.getBoundingClientRect();
  if (!width || !height) return;
  let bottomBand = 0;
  if (byId('game').classList.contains('touch-pvp')) {
    // Two thumb panels need whatever height they actually occupy.
    const panels = [byId('p1-controls'), byId('p2-controls')].map(
      (panel) => panel.getBoundingClientRect().top - top,
    );
    bottomBand = height - Math.min(...panels) + 12;
  }
  hud.resize(width, height, top);
  graphics.resize(width, height, bottomBand);
}

byId('coaching-choice').checked = !coachingFinished;
byId('button-hints').checked = hintsEnabled;
byId('touch-pvp').checked = touchPvp;
audio.setMuted(loadSetting('muted', false));
updateMute();
startButtons[0].addEventListener('click', () => startMatch('bot'));
startButtons[1].addEventListener('click', () => startMatch('pvp'));
byId('button-hints').addEventListener('change', (event) => {
  hintsEnabled = event.target.checked;
  saveSetting('hints', hintsEnabled);
});
byId('touch-pvp').addEventListener('change', (event) => {
  input.clear();
  touchPvp = event.target.checked;
  updateTouchLayout();
  resize();
});
byId('mute').addEventListener('click', () => {
  audio.setMuted(!audio.muted);
  audio.unlock();
  updateMute();
  saveSetting('muted', audio.muted);
});
byId('skip-coaching').addEventListener('click', finishCoaching);
byId('dialog-skip-coaching').addEventListener('click', () => {
  finishCoaching();
  byId('dialog-skip-coaching').hidden = true;
  byId('resume').focus();
});
byId('change-mode').addEventListener('click', changeMode);
byId('pause').addEventListener('click', () => setPaused(!runtime.paused));
byId('help').addEventListener('click', () => setPaused(true));
byId('reset').addEventListener('click', restartMatch);
byId('dialog-restart').addEventListener('click', restartMatch);
byId('resume').addEventListener('click', () =>
  runtime.world.status === 'ended' ? continueMatch() : setPaused(false),
);
window.addEventListener('resize', resize);
window.addEventListener('blur', () => setPaused(true));
document.addEventListener('visibilitychange', () => {
  if (document.hidden) setPaused(true);
});
// Mobile browsers drop WebGL under memory pressure. Preventing the default lets
// Three.js rebuild its resources; play waits until the player resumes.
canvas.addEventListener('webglcontextlost', (event) => {
  event.preventDefault();
  setPaused(true);
});

// The renderer blends the last two fixed ticks, so movement stays smooth on
// monitors that do not refresh on tick boundaries.
function blendFighters(world, alpha) {
  return world.fighters.map((fighter, index) => {
    const { air } = fighter;
    const from = world.previous?.[index] ?? {
      x: fighter.x,
      y: air.y,
      age: air.animationTicks,
      retrieval: air.retrievalTicks,
    };
    const mix = (a, b) => a + (b - a) * alpha;
    // Ages restart when a flight changes stage; only ever blend forwards.
    const age = (a, b) => (b >= a ? mix(a, b) : b);
    const x = mix(from.x, fighter.x);
    return {
      x,
      fighter: {
        ...fighter,
        x,
        air: {
          ...air,
          y: mix(from.y, air.y),
          animationTicks: age(from.age, air.animationTicks),
          retrievalTicks: age(from.retrieval, air.retrievalTicks),
        },
      },
    };
  });
}
function trackResult(time) {
  if (!game.started || runtime.world.status !== 'ended' || game.dialog === 'result') return;
  if (resultAt === null) {
    scoreRound(series, runtime.world.winner);
    resultAt = time + RESULT_DELAY;
    input.clear();
  }
  if (time >= resultAt) showDialog('result');
}
function frame(time) {
  input.poll(time);
  frameRuntime(runtime, time);
  trackResult(time);
  const delta = previousFrame === null ? 0 : Math.min(0.1, (time - previousFrame) / 1000);
  previousFrame = time;
  const { world, paused } = runtime;
  const { started, dialog } = game;
  const live = runtime.ready && !paused && world.status === 'playing';
  const alpha = live ? runtime.alpha : 1;
  if (runtime.coaching?.step === 'done' && !coachingFinished) finishCoaching();
  const view = {
    world,
    shown: blendFighters(world, alpha),
    alpha,
    delta,
    time,
    started,
    paused,
    dialog,
    series,
    hintsEnabled,
    reducedMotion: reducedMotion.matches,
    project: graphics.project,
    impacts: updateImpactFeedback(impacts, world.fighters, delta, {
      paused: paused || !started,
      reducedMotion: reducedMotion.matches,
    }),
  };
  graphics.update(view);
  hud.update(view);
  audio.update(world, { paused: paused || !started });
  graphics.draw();
}
resize();
graphics.start(frame);
graphics.loadSpiders(`${import.meta.env.BASE_URL}models/spider.glb`).then(
  () => {
    input.clear();
    game.assetsReady = true;
    boot.ready = true;
    setStartStatus('', 'ready');
  },
  (error) => {
    console.error('Spider model could not be loaded:', error);
    launchError('The spiders could not load. Check your connection and reload to try again.');
  },
);
if (import.meta.env.DEV)
  window.__spiderDerby = {
    getState: () => ({
      ...structuredClone(runtime.world),
      series: structuredClone(series),
      coaching: structuredClone(runtime.coaching),
      paused: runtime.paused,
      ready: runtime.ready,
      mode: runtime.mode,
      matchStarted: game.started,
      assetsReady: game.assetsReady,
    }),
    rules: { ...RULES, ...COMBAT },
    inspectScene: graphics.inspect,
  };
