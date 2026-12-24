import { createMover, moveFighter, resolveContact, RULES } from './movement.js';
import { bitePose, biteContact, mixPose, BITE_CENTER_REACH, BITE_TICKS } from './bite-profile.js';
import { WEB, webPose, launchWeb, advanceWebs } from './web-attack.js';
import {
  AIR,
  createAir,
  isAttached,
  landingSeparation,
  releaseStick,
  advanceAerial,
} from './aerial.js';
import { clampToStick, getStage, sameStick, stickHeight } from './stage.js';
import { createIdle, advanceIdle } from './idle-pose.js';
import { createBuffer, holdInput, resolveInput, clearBuffer } from './input-buffer.js';

// The attacker steps in during the last windup ticks, then the fangs snap shut.
const BITE_STEP = Object.freeze({ distance: 0.25, ticks: 5 });

export const COMBAT = Object.freeze({
  tickRate: 60,
  windup: BITE_TICKS.windup,
  active: BITE_TICKS.active,
  recovery: BITE_TICKS.recovery,
  lungewindup: 10,
  lungeactive: 9,
  lungerecovery: 20,
  lungeDamage: 30,
  groundDamage: 10,
  groundInterval: 60,
  groundBurn: 5,
  hitstun: 11,
  hitstop: 6,
  lungeHitstop: 9,
  maxHealth: 100,
  damage: 20,
  biteStep: BITE_STEP.distance,
  reach: BITE_CENTER_REACH - RULES.separation + BITE_STEP.distance,
  knockback: 0.25,
  knockOffSpeed: 4.5,
  roundTicks: 60 * 60,
});
export const clearGap = (world) =>
  Math.max(0, Math.abs(world.fighters[1].x - world.fighters[0].x) - RULES.separation);

function createFighter(id, x, forward, stage) {
  return {
    ...createMover(x, forward),
    idleBounce: createIdle(),
    id,
    stage,
    hp: COMBAT.maxHealth,
    air: createAir(stickHeight(x, stage)),
    phase: 'idle',
    phaseTicks: 0,
    pose: bitePose('idle'),
    webCooldown: 0,
    webId: 0,
    attackId: 0,
    attackHit: false,
    hitTick: -1000,
    buffer: createBuffer(),
  };
}
export function createWorld(stageId = 'single') {
  const stage = getStage(stageId);
  const fighters = [
    createFighter('player', stage.start[0], 1, stage),
    createFighter('opponent', stage.start[1], -1, stage),
  ];
  return {
    stage,
    remainingTicks: COMBAT.roundTicks,
    endReason: null,
    tick: 0,
    status: 'playing',
    winner: null,
    hitstop: 0,
    projectiles: [],
    recoil: [0, 0],
    impact: null,
    fighters,
    previous: fighters.map((fighter) => ({ x: fighter.x, y: fighter.air.y })),
    events: [],
  };
}
function endRound(world, reason) {
  world.status = 'ended';
  world.endReason = reason;
  world.projectiles = [];
  const [a, b] = world.fighters;
  world.winner = a.hp === b.hp ? 'draw' : a.hp > b.hp ? 'player' : 'opponent';
  world.fighters.forEach((fighter) => {
    fighter.velocity = 0;
    fighter.dashRemaining = 0;
  });
}
function faceOpponent(world) {
  if (!world.fighters.every(isAttached)) return;
  const direction =
    Math.sign(world.fighters[1].x - world.fighters[0].x) || world.fighters[0].forward;
  world.fighters[0].forward = direction;
  world.fighters[1].forward = -direction;
}
const enter = (fighter, phase) => {
  fighter.phase = phase;
  fighter.phaseTicks = 0;
};
const fighterPose = (fighter) => ({
  ...bitePose(
    fighter.phase === 'lungewindup'
      ? 'windup'
      : fighter.phase === 'lungeactive'
        ? 'active'
        : fighter.phase === 'lungerecovery'
          ? 'recovery'
          : fighter.phase,
    fighter.phase === 'lungewindup'
      ? (fighter.phaseTicks * COMBAT.windup) / COMBAT.lungewindup
      : fighter.phase === 'lungeactive'
        ? 2
        : fighter.phaseTicks,
  ),
  ...webPose(fighter.phase, fighter.phaseTicks),
});
function transition(fighter) {
  const duration =
    {
      webwindup: WEB.windup,
      webrelease: WEB.release,
      webrecovery: WEB.recovery,
      webstun: WEB.stun,
    }[fighter.phase] ??
    COMBAT[fighter.phase] ??
    Infinity;
  if (fighter.phaseTicks < duration) return;
  enter(
    fighter,
    {
      windup: 'active',
      active: 'recovery',
      recovery: 'idle',
      lungewindup: 'lungeactive',
      lungeactive: 'lungerecovery',
      lungerecovery: 'idle',
      hitstun: 'idle',
      webwindup: 'webrelease',
      webrelease: 'webrecovery',
      webrecovery: 'idle',
      webstun: 'idle',
    }[fighter.phase],
  );
}

// Attacks wait for the opponent's grip, but footwork does not. A fighter on silk,
// or still level with the twig, keeps a landing space: the waiting fighter may
// walk away from it but never into it, so nobody can be shut out of returning.
function moveWhileWaiting(fighter, other, direction) {
  const from = fighter.x;
  moveFighter(fighter, { direction }, 1 / COMBAT.tickRate, fighter.phase === 'idle');
  let x = clampToStick(fighter.x, from, fighter.stage);
  const level = other.air.y > fighter.air.y - AIR.clearance;
  const returning = !['falling', 'grounded'].includes(other.air.mode);
  const sharesTwig = sameStick(from, other.air.anchorX, fighter.stage);
  if (level || (returning && sharesTwig)) {
    // Guard the climber and the place they will grip, whichever is nearer. That
    // place is the end of the twig while they hang beyond it.
    const { mode, landingX } = other.air;
    const ends = [other.x];
    if (mode === 'reattaching') ends.push(landingX);
    else if (sharesTwig) ends.push(clampToStick(other.x, from, fighter.stage));
    const claimed = ends.reduce((a, b) => (Math.abs(from - b) < Math.abs(from - a) ? b : a));
    const side = Math.sign(from - claimed) || -fighter.forward;
    const room = Math.min(landingSeparation(other, fighter), Math.abs(from - claimed));
    if ((x - claimed) * side < room) x = claimed + side * room;
  }
  if (x !== fighter.x) fighter.velocity = 0;
  fighter.x = x;
}

// Phases last exactly their COMBAT/WEB tick counts, and the following tick is
// available again. A hit's tick is the first of its stunned ticks. Both actions
// are sampled before movement. Bite takes precedence over dash.
export function stepWorld(world, inputs = [{}, {}]) {
  if (world.status !== 'playing') return world;
  world.tick++;
  world.remainingTicks = Math.max(0, world.remainingTicks - 1);
  world.events = [];
  // Render interpolation samples the start of the current fixed tick. Hitstop
  // frames leave both ends equal, so presentation holds without ever rewinding.
  world.previous = world.fighters.map((fighter) => ({
    x: fighter.x,
    y: fighter.air.y,
  }));
  if (world.hitstop > 0) {
    world.fighters.forEach((fighter, index) => holdInput(fighter, inputs[index]));
    world.projectiles.forEach((shot) => {
      shot.previous = [...shot.position];
    });
    world.hitstop--;
    if (world.hitstop === 0) {
      const positions = world.fighters.map((fighter) => fighter.x);
      world.fighters.forEach((fighter, index) => {
        fighter.x += world.recoil[index];
        fighter.pose = fighterPose(fighter);
      });
      resolveContact(world.fighters, positions);
      for (const hit of world.impact ?? []) {
        const target = world.fighters[hit.target],
          source = world.fighters[hit.source];
        if (!target.hp || !isAttached(target)) continue;
        releaseStick(target);
        target.air.vx = (Math.sign(target.x - source.x) || -target.forward) * COMBAT.knockOffSpeed;
      }
      world.recoil = [0, 0];
      world.impact = null;
    }
    if (!world.remainingTicks) endRound(world, 'timeout');
    advanceIdle(world, inputs, true);
    return world;
  }
  faceOpponent(world);
  for (const fighter of world.fighters) {
    fighter.webCooldown = Math.max(0, fighter.webCooldown - 1);
    transition(fighter);
  }
  const actions = world.fighters.map((fighter, index) =>
    resolveInput(fighter, world.fighters[1 - index], inputs[index]),
  );
  const previous = world.fighters.map((fighter) => ({
    ...fighter,
    air: { ...fighter.air },
    pose: { ...fighter.pose },
    attached: isAttached(fighter),
  }));
  const dropping = world.fighters.map(
    (fighter, index) =>
      actions[index].drop &&
      isAttached(fighter) &&
      fighter.phase === 'idle' &&
      fighter.dashRemaining <= 1e-9,
  );
  world.fighters.forEach((fighter, index) => {
    if (dropping[index]) releaseStick(fighter);
  });
  for (let index = 0; index < 2; index++) {
    const fighter = world.fighters[index];
    const action = actions[index];
    if (
      advanceAerial(
        fighter,
        previous[1 - index],
        index,
        dropping[index] ? { ...action, web: false } : action,
      )
    ) {
      fighter.pose = bitePose('idle');
      continue;
    }
    if (!isAttached(world.fighters[1 - index])) {
      fighter.pose = fighterPose(fighter);
      continue;
    }
    if (
      action.dash &&
      !action.bite &&
      !action.shoot &&
      fighter.phase === 'idle' &&
      fighter.cooldown <= 1e-8 &&
      fighter.dashRemaining <= 1e-9
    ) {
      enter(fighter, 'lungewindup');
      fighter.lungeDirection = Math.sign(action.direction || fighter.forward);
      fighter.attackId++;
      fighter.attackHit = false;
    }
    if (action.bite && fighter.phase === 'idle' && fighter.dashRemaining <= 1e-9) {
      enter(fighter, 'windup');
      fighter.attackId++;
      fighter.attackHit = false;
    }
    if (
      action.shoot &&
      !action.bite &&
      fighter.phase === 'idle' &&
      fighter.webCooldown === 0 &&
      fighter.dashRemaining <= 1e-9
    ) {
      enter(fighter, 'webwindup');
      fighter.webCooldown = WEB.cooldown;
      fighter.webId++;
    }
    fighter.pose = fighterPose(fighter);
    const lunging = fighter.phase === 'lungeactive';
    moveFighter(
      fighter,
      lunging
        ? { direction: fighter.lungeDirection, dash: fighter.phaseTicks === 0 }
        : { direction: action.direction },
      1 / COMBAT.tickRate,
      fighter.phase === 'idle' || lunging,
    );
    if (fighter.phase === 'windup' && fighter.phaseTicks >= COMBAT.windup - BITE_STEP.ticks)
      fighter.x += (fighter.forward * BITE_STEP.distance) / BITE_STEP.ticks;
  }
  // Whoever still holds a twig moves after the airborne fighter, so both sides
  // resolve against the same position whichever player they are.
  world.fighters.forEach((fighter, index) => {
    const other = world.fighters[1 - index];
    if (isAttached(fighter) && !isAttached(other))
      moveWhileWaiting(fighter, other, actions[index].direction);
  });
  if (world.fighters.every(isAttached))
    resolveContact(
      world.fighters,
      previous.map((fighter) => fighter.x),
    );
  faceOpponent(world);
  world.fighters.forEach((fighter, index) => {
    fighter.distanceTravelled += Math.abs(fighter.x - previous[index].x);
  });
  for (let index = 0; index < 2; index++) {
    const fighter = world.fighters[index];
    if (
      fighter.phase === 'webrelease' &&
      fighter.phaseTicks === 0 &&
      world.fighters.every(isAttached)
    )
      world.projectiles.push(launchWeb(fighter, world.fighters[1 - index], index));
  }
  const webHits = advanceWebs(world, previous);
  // A net that arrives this tick interrupts windup/active attacks before bite
  // resolution. Ordinary bite trades still use the original shared snapshot.
  for (const hit of webHits) {
    const target = world.fighters[hit.target];
    if (target.hp <= 0 || target.phase === 'ko') continue;
    target.velocity = 0;
    target.dashRemaining = 0;
    clearBuffer(target);
    enter(target, 'webstun');
    target.pose = fighterPose(target);
  }
  // Gather against one snapshot before applying cancellations or health changes.
  const hits = [];
  for (let index = 0; index < 2; index++) {
    const fighter = world.fighters[index];
    if (
      !['active', 'lungeactive'].includes(fighter.phase) ||
      fighter.attackHit ||
      !world.fighters.every(isAttached) ||
      !previous.every((f) => f.attached) ||
      !sameStick(world.fighters[0], world.fighters[1], world.stage)
    )
      continue;
    const contact = biteContact(
      fighter,
      world.fighters[1 - index],
      previous[index],
      previous[1 - index],
    );
    if (contact)
      hits.push({
        type: 'hit',
        source: index,
        target: 1 - index,
        damage: fighter.phase === 'lungeactive' ? COMBAT.lungeDamage : COMBAT.damage,
        attackId: fighter.attackId,
        contact,
      });
  }
  if (hits.length) {
    const t = Math.min(...hits.map((hit) => hit.contact.t));
    world.fighters.forEach((fighter, index) => {
      fighter.x = previous[index].x + (fighter.x - previous[index].x) * t;
      fighter.pose = mixPose(previous[index].pose, fighter.pose, t);
    });
    world.hitstop = hits.some((hit) => hit.damage === COMBAT.lungeDamage)
      ? COMBAT.lungeHitstop
      : COMBAT.hitstop;
    world.impact = hits;
  }
  for (const hit of hits) {
    world.fighters[hit.source].attackHit = true;
    world.fighters[hit.source].pose = hit.contact.pose;
    const target = world.fighters[hit.target];
    target.hp = Math.max(0, target.hp - hit.damage);
    world.recoil[hit.target] -= target.forward * COMBAT.knockback;
    target.velocity = 0;
    target.dashRemaining = 0;
    target.hitTick = world.tick;
    clearBuffer(target);
    enter(target, target.hp ? 'hitstun' : 'ko');
  }
  const groundHits = [];
  world.fighters.forEach((fighter, index) => {
    if (fighter.air.y > AIR.groundY + 1e-8 || isAttached(fighter)) {
      fighter.air.groundTicks = 0;
      return;
    }
    const landed = previous[index].air.y > AIR.groundY + 1e-8;
    fighter.air.groundTicks = landed ? 0 : (fighter.air.groundTicks ?? 0) + 1;
    const damage = landed
      ? COMBAT.groundDamage
      : fighter.air.groundTicks > 0 && fighter.air.groundTicks % COMBAT.groundInterval === 0
        ? COMBAT.groundBurn
        : 0;
    if (!damage) return;
    fighter.hp = Math.max(0, fighter.hp - damage);
    fighter.hitTick = world.tick;
    if (!fighter.hp) enter(fighter, 'ko');
    groundHits.push({ type: 'groundhit', target: index, damage });
  });
  world.events = [...webHits, ...hits, ...groundHits];
  if (world.fighters.some((fighter) => !fighter.hp)) endRound(world, 'ko');
  else if (!world.remainingTicks) endRound(world, 'timeout');
  for (const fighter of world.fighters)
    if (!['idle', 'ko'].includes(fighter.phase)) fighter.phaseTicks++;
  advanceIdle(world, inputs, world.hitstop > 0);
  return world;
}
