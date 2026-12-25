import { COMBAT, clearGap } from './combat.js';
import { AIR, isAttached, outletOffset } from './aerial.js';
import { sameStick, silkTarget, stickAt, stickFor } from './stage.js';

export const AI_RULES = Object.freeze({
  initialWait: 60,
  decisionDelay: 30,
  minDelay: 18,
  maxDelay: 48,
  retreatTicks: 25,
  castDelay: 18,
  // Drop from here and swing in feet first.
  swingChance: 0.16,
  swingRange: Object.freeze([1.7, 4.5]),
  swingCast: 13,
  // While crossing, cast by this height at the latest to stay off the pavement.
  crossingFloor: AIR.groundY + 0.75,
  landingRoom: 1.2,
  // Ticks between seeing a windup and moving, so close bites can still land.
  reaction: 6,
  webChance: 0.4,
  lungeChance: 0.3,
  // Only from mid-range, where a quick retreat still escapes the strike.
  lungeRange: Object.freeze([0.8, 1.2]),
  dodgeTicks: 12,
  rangeMargin: Math.min(0.005, COMBAT.reach / 4),
});
export function createAI(seed = 0x6d2b79f5) {
  return {
    state: 'opening_wait',
    readyAt: AI_RULES.initialWait,
    seed: seed >>> 0 || 1,
    retreatUntil: 0,
    lastHitAttack: 0,
    seenWindup: -1,
  };
}
function random(ai) {
  let value = ai.seed;
  value ^= value << 13;
  value ^= value >>> 17;
  value ^= value << 5;
  ai.seed = value >>> 0;
  return ai.seed / 0x100000000;
}
const delay = (ai) =>
  AI_RULES.minDelay + Math.floor(random(ai) * (AI_RULES.maxDelay - AI_RULES.minDelay + 1));

// Cast only once the silk would reach the player's twig: a cast made above a
// lower twig just returns to the one it left. Keep swinging until there is room
// to land, passing underneath a player who guards the edge.
function crossGap(ai, me, player, stage) {
  const goal = stickFor(player, stage),
    [outletX, outletY] = outletOffset(me);
  const inside = ai.crossing > 0 ? me.x - goal.walk[0] : goal.walk[1] - me.x;
  const clear = Math.abs(me.x - player.x) > AI_RULES.landingRoom;
  const reaches =
    silkTarget(me.x + outletX, me.air.y + outletY, stage) === goal &&
    me.air.y < goal.y - AIR.clearance;
  return {
    direction: inside > 0.3 && clear && !me.air.blocked ? 0 : ai.crossing,
    web:
      me.air.mode === 'grounded' ||
      (me.air.mode === 'falling' && (reaches || me.air.y < AI_RULES.crossingFloor)),
  };
}

// Decisions use only visible simulation state, never input queues. Seeded choices
// are sampled at decisions, so render frequency cannot alter the opponent.
export function decideAI(ai, world) {
  const action = { direction: 0, bite: false, dash: false };
  if (world.status !== 'playing') return action;
  const [player, me] = world.fighters;
  const toward = Math.sign(player.x - me.x) || me.forward;
  if (me.attackHit && me.attackId !== ai.lastHitAttack) {
    ai.lastHitAttack = me.attackId;
    ai.pendingRetreat = true;
  }
  if (!isAttached(me)) {
    ai.state = 'aerial_hold';
    if (ai.crossing) return { ...action, ...crossGap(ai, me, player, world.stage) };
    if (ai.swinging) {
      const passed = (player.x - me.x) * ai.swinging < -0.4;
      if (passed || me.swingCooldown > 0 || me.air.blocked || !isAttached(player)) ai.swinging = 0;
      else
        return {
          ...action,
          direction: ai.swinging,
          web:
            me.air.mode === 'grounded' ||
            (me.air.mode === 'falling' && me.air.ticks >= AI_RULES.swingCast),
        };
    }
    const away = Math.sign(me.x - player.x) || -me.forward;
    return {
      ...action,
      direction: me.air.blocked ? me.air.clearDirection || away : 0,
      web:
        me.air.mode === 'grounded' ||
        (me.air.mode === 'falling' && me.air.ticks >= AI_RULES.castDelay),
    };
  }
  if (!isAttached(player)) {
    ai.state = 'aerial_hold';
    return action;
  }
  if (ai.state === 'aerial_hold') {
    ai.readyAt = Math.max(ai.readyAt, world.tick + AI_RULES.decisionDelay);
    ai.state = 'return_grace';
  }
  // Grace applies to approaching a gap as well as approaching an opponent.
  if (world.tick < ai.readyAt && ['opening_wait', 'return_grace'].includes(ai.state)) return action;
  if (!sameStick(player.x, me.x, world.stage)) {
    const [low, high] = stickAt(me.x, world.stage),
      edge = player.x > me.x ? high : low;
    if (Math.abs(me.x - edge) < 0.05 && me.phase === 'idle' && me.dashRemaining <= 0) {
      ai.crossing = toward;
      ai.state = 'aerial_hold';
      return { ...action, direction: toward, drop: true };
    }
    return { ...action, direction: Math.sign(edge - me.x) };
  }
  ai.crossing = 0;
  if (me.hp <= 0) return action;
  if (me.phase !== 'idle' || me.dashRemaining > 0) {
    ai.state = 'committed';
    return action;
  }
  if (ai.state === 'committed') {
    ai.readyAt = Math.max(ai.readyAt, world.tick + delay(ai));
    ai.state = 'decision_wait';
  }
  if (ai.pendingRetreat) {
    ai.pendingRetreat = false;
    ai.retreatUntil = world.tick + AI_RULES.retreatTicks;
    ai.readyAt = Math.max(ai.readyAt, ai.retreatUntil);
  }
  if (world.tick < ai.retreatUntil) {
    ai.state = 'retreat';
    return { ...action, direction: -toward };
  }
  const gap = clearGap(world),
    inRange = gap <= COMBAT.reach - AI_RULES.rangeMargin;
  if (
    ['windup', 'lungewindup'].includes(player.phase) &&
    gap < 0.75 &&
    player.attackId !== ai.seenWindup
  ) {
    ai.seenWindup = player.attackId;
    if (random(ai) < 0.78) {
      ai.dodgeFrom = world.tick + AI_RULES.reaction;
      ai.dodgeUntil = ai.dodgeFrom + AI_RULES.dodgeTicks;
      ai.dodgeDash = random(ai) < 0.35 && me.cooldown <= 1e-8;
    }
  }
  if (world.tick >= (ai.dodgeFrom ?? 0) && world.tick < (ai.dodgeUntil ?? 0)) {
    const dash = ai.dodgeDash;
    ai.dodgeDash = false;
    ai.state = 'dodge';
    return { ...action, direction: -toward, dash };
  }
  if (['recovery', 'lungerecovery'].includes(player.phase) && inRange) {
    ai.state = 'committed';
    return { ...action, bite: true };
  }
  if (world.tick < ai.readyAt) return action;
  const [nearest, furthest] = AI_RULES.swingRange;
  if (gap > nearest && gap < furthest && world.tick >= (ai.nextSwingAt ?? 0)) {
    ai.nextSwingAt = world.tick + AI_RULES.decisionDelay;
    if (random(ai) < AI_RULES.swingChance) {
      ai.swinging = toward;
      ai.state = 'aerial_hold';
      return { ...action, direction: toward, drop: true };
    }
  }
  if (gap > 0.45 && gap < 1.65 && world.tick >= (ai.nextTacticAt ?? 0)) {
    ai.nextTacticAt = world.tick + AI_RULES.decisionDelay;
    const choice = random(ai);
    if (
      choice > 1 - AI_RULES.lungeChance &&
      gap > AI_RULES.lungeRange[0] &&
      gap < AI_RULES.lungeRange[1] &&
      me.cooldown <= 1e-8
    ) {
      ai.state = 'committed';
      return { ...action, direction: toward, dash: true };
    }
    if (choice < AI_RULES.webChance && me.webCooldown === 0) {
      ai.state = 'committed';
      return { ...action, shoot: true };
    }
  }
  if (inRange) {
    action.bite = true;
    ai.state = 'committed';
  } else {
    action.direction = toward;
    ai.state = 'approach';
  }
  return action;
}
