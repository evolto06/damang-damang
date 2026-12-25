import { AIR, isAttached } from './aerial.js';

// A press made up to this many ticks early fires on the first legal tick.
export const BUFFER_TICKS = 8;
// Order also decides which of several simultaneous early presses is kept.
const ACTIONS = ['drop', 'bite', 'shoot', 'dash', 'web'];

export const createBuffer = () => ({ kind: null, ticks: 0 });
export function clearBuffer(fighter) {
  fighter.buffer.kind = null;
  fighter.buffer.ticks = 0;
}
function hold(fighter, kind) {
  fighter.buffer.kind = kind;
  fighter.buffer.ticks = BUFFER_TICKS;
}
function canPerform(fighter, opponent, kind) {
  if (kind === 'web')
    return (
      ['falling', 'grounded'].includes(fighter.air.mode) ||
      (fighter.air.mode === 'swinging' && fighter.air.ticks >= AIR.releaseTicks)
    );
  if (!isAttached(fighter) || fighter.phase !== 'idle' || fighter.dashRemaining > 1e-9)
    return false;
  if (kind === 'drop') return true;
  if (!isAttached(opponent)) return false;
  if (kind === 'dash') return fighter.cooldown <= 1e-8;
  return kind !== 'shoot' || fighter.webCooldown === 0;
}
// Attacks are meaningless mid-air. An early web press never waits: it would let
// go of the very line it was meant to throw.
const canWait = (fighter, kind) =>
  kind !== 'web' && (isAttached(fighter) || fighter.air.mode === 'reattaching');

// Hitstop freezes play, so remember the newest press without ageing it. Silk is
// accepted here because the frozen fighter may be about to leave the twig.
export function holdInput(fighter, action = {}) {
  const kind = ACTIONS.find((name) => action?.[name]);
  if (kind) hold(fighter, kind);
}
export function resolveInput(fighter, opponent, action) {
  action ??= {};
  const pressed = ACTIONS.filter((kind) => action[kind]);
  if (pressed.length) {
    clearBuffer(fighter);
    if (!pressed.some((kind) => canPerform(fighter, opponent, kind))) {
      const kind = pressed.find((name) => canWait(fighter, name));
      if (kind) hold(fighter, kind);
    }
    return action;
  }
  const { kind } = fighter.buffer;
  if (!kind) return action;
  if (canPerform(fighter, opponent, kind)) {
    clearBuffer(fighter);
    return { ...action, [kind]: true };
  }
  if (--fighter.buffer.ticks <= 0) clearBuffer(fighter);
  return action;
}
