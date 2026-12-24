import { COMBAT } from './combat.js';
import { byId, setAttribute, setData, setHidden, setStyle, setText } from './dom.js';
import { fightFeedback, hintsFor, keysFor } from './feedback.js';
import { coachingHint } from './match-flow.js';
import { RULES } from './movement.js';

const SIDES = ['player', 'opponent'];
const MARKER_GAP = 100;
const MARKER_MARGIN = 94;

export function createHud({ runtime, input }) {
  const panels = SIDES.map((side) => {
    const health = byId(`${side}-health`);
    return {
      hp: byId(`${side}-hp`),
      health,
      fill: health.querySelector('.health-fill'),
      trail: health.querySelector('.health-trail'),
      phase: byId(`${side}-phase`),
      score: byId(`${side}-score`),
    };
  });
  const markers = SIDES.map((side) => {
    const element = byId(`${side}-marker`);
    return { element, name: element.firstElementChild, hint: element.lastElementChild, height: 0 };
  });
  const actions = input.actionButtons.map((button) => {
    const primary = !button.dataset.fighter;
    return {
      button,
      fighter: Number(button.dataset.fighter ?? 0),
      kind: button.dataset.action,
      caption: primary ? byId(`${button.dataset.action}-status`) : null,
      label: primary ? button.querySelector('strong').textContent : button.textContent,
    };
  });
  const damage = new Map();
  const damageLayer = byId('damage-labels');
  const layout = { width: 0, height: 0, markerTop: 0 };

  function setMode(mode) {
    const pvp = mode === 'pvp';
    const names = pvp ? ['P1', 'P2'] : ['Ikaw', 'Kalaban'];
    const keys = keysFor(mode, 0);
    SIDES.forEach((side, index) => {
      setText(byId(`${side}-name`), names[index]);
      setText(markers[index].name, names[index]);
      setHidden(byId(`${side}-detail`), pvp);
    });
    setAttribute(panels[0].health, 'aria-label', pvp ? 'P1 health' : 'Your health');
    setAttribute(panels[1].health, 'aria-label', pvp ? 'P2 health' : 'Opponent health');
    setText(byId('move-hint'), pvp ? 'A / D' : 'A / D · ← / →');
    for (const [kind, description] of [
      ['shoot', 'Shoot a web to briefly stun the opponent'],
      ['bite', 'Bite'],
      ['dash', 'Lunge'],
      ['drop', 'Drop from the stick'],
      ['web', 'Shoot silk and return to the stick'],
    ])
      setAttribute(byId(kind), 'aria-label', `${description}. ${keys[kind]}`);
  }
  function resize(width, height, canvasTop) {
    layout.width = width;
    layout.height = height;
    layout.markerTop =
      document.querySelector('.fighters').getBoundingClientRect().bottom - canvasTop + 12;
    for (const marker of markers) marker.height = 0;
  }

  function updatePanels({ world, series, impacts, phases }) {
    setText(byId('series-round'), `Round ${series.round}`);
    const seconds = Math.ceil(world.remainingTicks / COMBAT.tickRate);
    const timer = byId('round-time');
    setText(timer, String(seconds));
    setData(timer, 'urgent', seconds <= 10);
    world.fighters.forEach((fighter, index) => {
      const panel = panels[index],
        wins = series.wins[index],
        width = `${(fighter.hp / COMBAT.maxHealth) * 100}%`;
      setText(panel.score, [0, 1].map((point) => (point < wins ? '●' : '○')).join(' '));
      setAttribute(panel.score, 'aria-label', `P${index + 1} round wins: ${wins} of 2`);
      setText(panel.hp, String(fighter.hp));
      setAttribute(panel.health, 'aria-valuenow', fighter.hp);
      setStyle(panel.fill, 'width', width);
      setStyle(panel.trail, 'width', width);
      setData(panel.health, 'low', fighter.hp <= 30);
      panel.health.classList.toggle('hit-flash', impacts.flashes[index]);
      setText(panel.phase, phases[index]);
      setData(panel.phase, 'phase', fighter.phase);
    });
  }
  function updateControls(feedback, hints) {
    for (const { button, fighter, kind, caption, label } of actions) {
      const state = feedback[fighter].actions[kind];
      // Not the disabled attribute: that swallows taps, and the simulation keeps
      // a slightly early press in its input buffer.
      setAttribute(button, 'aria-disabled', state.disabled);
      if (caption) {
        setText(caption, state.caption);
        setData(caption, 'ready', !state.disabled);
      }
      setAttribute(
        button,
        'title',
        state.disabled ? `${label}: ${state.caption}` : button.getAttribute('aria-label') || label,
      );
      button.classList.toggle(
        'hint-active',
        input.sources[fighter] === 'touch' && hints[fighter].some((hint) => hint.action === kind),
      );
    }
    byId('dash').classList.toggle('cooling', feedback[0].cooling);
    const cooldown = runtime.world.fighters[0].cooldown / RULES.dashCooldown;
    setStyle(byId('cooldown'), 'width', `${100 * (1 - cooldown)}%`);
    for (const button of input.directionButtons) {
      const fighter = Number(button.dataset.fighter ?? 0),
        value = Number(button.dataset.direction),
        disabled = feedback[fighter].movementDisabled,
        clear = runtime.world.fighters[fighter].air.clearDirection ?? 0;
      setAttribute(button, 'aria-disabled', disabled);
      button.classList.toggle(
        'pressed',
        !disabled && runtime.controls[fighter].direction === value,
      );
      button.classList.toggle(
        'hint-active',
        input.sources[fighter] === 'touch' &&
          hints[fighter].some((hint) => hint.action === 'move') &&
          (!clear || clear === value),
      );
    }
  }
  function updateMarkers({ shown, hints, project, visible }) {
    // Close fighters separate their labels sideways, leaving silhouettes clear.
    const close = Math.abs(shown[0].x - shown[1].x) < 2.2;
    const leftFirst = shown[0].x <= shown[1].x;
    markers.forEach((marker, index) => {
      setHidden(marker.element, !visible);
      if (!visible) return;
      setData(marker.element, 'input', input.sources[index]);
      const text = hints[index].map((hint) => hint.text).join(' · ');
      if (marker.hint.textContent !== text) {
        setText(marker.hint, text);
        marker.height = 0;
      }
      const { x, fighter } = shown[index];
      // Guidance stays above the current or return stick, including in a fall.
      const y = fighter.air.mode === 'attached' ? fighter.air.y : (fighter.air.targetY ?? 0);
      const point = project(x, y + 0.42);
      const offset = close ? ((index === 0) === leftFirst ? -MARKER_GAP : MARKER_GAP) : 0;
      const left = Math.max(
        MARKER_MARGIN,
        Math.min(layout.width - MARKER_MARGIN, point.x + offset),
      );
      marker.height ||= marker.element.offsetHeight;
      const top = Math.max(layout.markerTop + marker.height, point.y);
      setStyle(
        marker.element,
        'transform',
        `translate(${left.toFixed(1)}px, ${top.toFixed(1)}px) translate(-50%, -100%)`,
      );
    });
  }
  function updateDamage({ items, project, visible, reducedMotion }) {
    const alive = new Set();
    for (const item of items) {
      alive.add(item.id);
      let label = damage.get(item.id);
      if (!label) {
        label = document.createElement('span');
        label.className = 'damage-label';
        label.dataset.heavy = String(item.damage >= COMBAT.lungeDamage);
        label.textContent = `−${item.damage}`;
        damageLayer.append(label);
        damage.set(item.id, label);
      }
      const point = project(item.x, item.y + 0.25);
      const rise = reducedMotion ? 0 : 58 * (1 - (1 - Math.min(1, item.age / 0.8)) ** 3);
      setStyle(
        label,
        'transform',
        `translate(${point.x.toFixed(1)}px, ${(point.y - rise).toFixed(1)}px) translate(-50%, -100%)`,
      );
      setHidden(label, !visible);
    }
    for (const [id, label] of damage)
      if (!alive.has(id)) {
        label.remove();
        damage.delete(id);
      }
  }
  // `frame` is one render's snapshot; nothing here writes to the simulation.
  function update(frame) {
    const { world } = runtime;
    const playing = frame.started && !runtime.paused && !frame.dialog;
    const coaching =
      playing && world.status === 'playing'
        ? coachingHint(runtime.coaching, keysFor(runtime.mode, 0, input.sources[0]))
        : null;
    const feedback = [0, 1].map((index) => fightFeedback(runtime, index));
    const hints = [0, 1].map((index) =>
      frame.hintsEnabled && playing && (index === 0 || runtime.mode === 'pvp')
        ? hintsFor(world, index, runtime.mode, input.sources[index])
        : [],
    );
    if (coaching) hints[0] = [coaching];
    setHidden(byId('coaching-panel'), !coaching);
    if (coaching) setText(byId('coaching-copy'), coaching.text);
    setText(byId('fight-prompt'), coaching?.text ?? feedback[0].prompt);
    updatePanels({ world, ...frame, phases: feedback[0].phases });
    updateControls(feedback, hints);
    const visible = frame.started && !frame.dialog;
    updateMarkers({ ...frame, hints, visible });
    updateDamage({ ...frame, items: frame.impacts.items, visible });
  }
  return { setMode, resize, update };
}
