import { BINDINGS } from './bindings.js';
import { combinedDirection, createControllerInput } from './controller.js';
import { byId } from './dom.js';
import { clearActions, queueAction, queueDirection } from './runtime.js';

const ACTIONS = ['shoot', 'bite', 'dash', 'drop', 'web'];

// Turns keyboard, pointer and controller events into timestamped runtime input.
// `game` supplies match state and lifecycle commands; no rules live here.
export function createInput({ runtime, game, onGesture }) {
  const touch = window.matchMedia('(hover: none) and (pointer: coarse)').matches;
  const sources = [touch ? 'touch' : 'keyboard', touch ? 'touch' : 'keyboard'];
  const held = [new Set(), new Set()];
  const pointers = new Map();
  const controller = createControllerInput();
  const controllerDirections = [0, 0];
  const controllerStatuses = [...document.querySelectorAll('[data-controller-status]')];
  const directionButtons = [...document.querySelectorAll('[data-direction]')];
  for (const kind of ACTIONS) byId(kind).dataset.action = kind;
  const actionButtons = [...document.querySelectorAll('[data-action]')];
  const accepts = () => runtime.ready && !runtime.paused && runtime.world.status === 'playing';
  const bindings = () => BINDINGS[runtime.mode];

  function clear() {
    for (const keys of held) keys.clear();
    pointers.clear();
    controllerDirections.fill(0);
    controller.reset();
    clearActions(runtime);
  }
  function updateDirection(fighter, timestamp) {
    let keyboard = 0,
      pointer = 0;
    for (const code of held[fighter]) keyboard += bindings()[code]?.value ?? 0;
    for (const entry of pointers.values()) if (entry.fighter === fighter) pointer += entry.value;
    queueDirection(
      runtime,
      fighter,
      combinedDirection(keyboard, pointer, controllerDirections[fighter]),
      timestamp,
    );
  }
  const pointerSource = (event) => (event.pointerType === 'touch' ? 'touch' : 'keyboard');

  for (const button of actionButtons) {
    const fighter = Number(button.dataset.fighter ?? 0),
      kind = button.dataset.action;
    button.addEventListener('pointerdown', (event) => {
      event.preventDefault();
      onGesture();
      sources[fighter] = pointerSource(event);
      queueAction(runtime, fighter, kind, event.timeStamp);
    });
    // Keyboard and assistive activation has no pointer press before it.
    button.addEventListener('click', (event) => {
      if (event.detail === 0) queueAction(runtime, fighter, kind, event.timeStamp);
    });
  }
  for (const button of directionButtons) {
    const fighter = Number(button.dataset.fighter ?? 0);
    button.addEventListener('pointerdown', (event) => {
      event.preventDefault();
      if (!accepts()) return;
      onGesture();
      sources[fighter] = pointerSource(event);
      button.setPointerCapture(event.pointerId);
      pointers.set(event.pointerId, { fighter, value: Number(button.dataset.direction) });
      updateDirection(fighter, event.timeStamp);
    });
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'])
      button.addEventListener(type, (event) => {
        if (pointers.delete(event.pointerId)) updateDirection(fighter, event.timeStamp);
      });
  }

  function focusTargets() {
    const container = byId(game.started ? 'overlay' : 'start-screen');
    return [...container.querySelectorAll('button, select, input, summary')].filter(
      (element) =>
        !element.disabled && !element.closest('[hidden]') && element.getClientRects().length > 0,
    );
  }
  function cycleSelect(select, step) {
    select.selectedIndex =
      (select.selectedIndex + step + select.options.length) % select.options.length;
    select.dispatchEvent(new Event('change', { bubbles: true }));
  }
  function navigate({ move, adjust, activate, back, resume }) {
    const targets = focusTargets();
    if (!targets.length) return;
    if (back) {
      if (game.dialog === 'pause') game.setPaused(false);
      else if (game.dialog === 'result') game.changeMode();
      return;
    }
    if (resume && game.dialog === 'pause') {
      game.setPaused(false);
      return;
    }
    let active = targets.includes(document.activeElement) ? document.activeElement : targets[0];
    const step = (amount) => {
      active = targets[(targets.indexOf(active) + amount + targets.length) % targets.length];
    };
    if (move) step(move);
    if (adjust && active instanceof HTMLSelectElement) cycleSelect(active, adjust);
    else if (adjust && !(active instanceof HTMLInputElement)) step(adjust);
    active.focus();
    if (activate || (adjust && active instanceof HTMLInputElement)) {
      if (active instanceof HTMLSelectElement) cycleSelect(active, 1);
      else active.click();
    }
  }

  function trapFocus(event) {
    const targets = focusTargets();
    const current = targets.indexOf(document.activeElement);
    targets[(current + (event.shiftKey ? targets.length - 1 : 1)) % targets.length]?.focus();
    event.preventDefault();
  }
  window.addEventListener('keydown', (event) => {
    if (!game.started) return;
    if (game.dialog && event.code === 'Tab') {
      trapFocus(event);
      return;
    }
    const { target } = event;
    const editing = target instanceof HTMLInputElement || target instanceof HTMLSelectElement;
    if (editing && event.code !== 'Escape') return;
    if (target instanceof HTMLButtonElement && ['Space', 'Enter'].includes(event.code)) return;
    const binding = bindings()[event.code];
    if (binding) event.preventDefault();
    // Leave browser shortcuts such as Ctrl+R alone.
    if (event.repeat || event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.code === 'KeyR') game.restart();
    else if (event.code === 'Escape') game.setPaused(!runtime.paused);
    else if (event.code === 'KeyH' || event.key === '?') game.setPaused(true);
    else if (binding && accepts()) {
      onGesture();
      sources[binding.fighter] = 'keyboard';
      if (binding.kind === 'action')
        queueAction(runtime, binding.fighter, binding.value, event.timeStamp);
      else {
        held[binding.fighter].add(event.code);
        updateDirection(binding.fighter, event.timeStamp);
      }
    }
  });
  window.addEventListener('keyup', (event) => {
    held.forEach((keys, fighter) => {
      if (keys.delete(event.code)) updateDirection(fighter, event.timeStamp);
    });
  });

  function readGamepads() {
    if (typeof navigator.getGamepads !== 'function') return null;
    try {
      return navigator.getGamepads();
    } catch {
      return null;
    }
  }
  function describeControllers(result, available) {
    if (!available)
      return 'Controller access unavailable. Keyboard and touch controls work in both modes.';
    const slots = result.slots.map((slot, index) => {
      if (game.started && runtime.mode === 'bot' && index === 1)
        return 'P2: AI (second controller idle)';
      const state = !slot.connected
        ? 'keyboard available · optional pad'
        : !slot.armed
          ? 'keyboard available · release pad buttons'
          : 'keyboard + controller ready';
      return `P${index + 1}: ${state}`;
    });
    const layout = result.unsupported
      ? ' · Unrecognized layout: browser standard mapping required.'
      : '';
    const help = game.started
      ? ' · Start / Options pauses or resumes.'
      : ' · D-pad navigates; ← / → adjusts; bottom confirms.';
    return slots.join(' · ') + layout + help;
  }
  function poll(time) {
    const gamepads = readGamepads();
    const result = controller.poll(gamepads ?? [], time, {
      started: game.started,
      ready: game.assetsReady,
      paused: runtime.paused,
      ended: game.started && runtime.world.status === 'ended',
      focused: document.hasFocus() && !document.hidden,
      mode: runtime.mode,
      navigation: game.started ? game.dialog : 'menu',
    });
    const status = describeControllers(result, gamepads !== null);
    for (const element of controllerStatuses)
      if (element.textContent !== status) element.textContent = status;
    if (result.navigation) navigate(result.navigation);
    else if (result.command === 'start') game.start(result.selectedMode);
    else if (result.command === 'restart') game.restart();
    else if (result.command) game.setPaused(result.command === 'pause');
    else {
      for (const { fighter, value, at } of result.directions) {
        if (value) sources[fighter] = 'controller';
        controllerDirections[fighter] = value;
        updateDirection(fighter, at);
      }
      for (const { fighter, kind, at } of result.actions) {
        sources[fighter] = 'controller';
        queueAction(runtime, fighter, kind, at);
      }
    }
  }
  return {
    touch,
    sources,
    actionButtons,
    directionButtons,
    clear,
    poll,
    selectMode: (mode) => controller.selectMode(mode),
  };
}
