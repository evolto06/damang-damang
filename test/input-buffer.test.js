import test from 'node:test';
import assert from 'node:assert/strict';
import { COMBAT, createWorld, stepWorld } from '../src/combat.js';
import { BUFFER_TICKS } from '../src/input-buffer.js';
import { RULES } from '../src/movement.js';
import { createRuntime, pauseRuntime, setReady } from '../src/runtime.js';

const BITE_TOTAL = COMBAT.windup + COMBAT.active + COMBAT.recovery;
const tick = (world, count, actions) => {
  for (let i = 0; i < count; i++) stepWorld(world, actions);
};

test('a press inside the buffer window fires on the first free tick; an earlier one expires', () => {
  for (const [early, attacks] of [
    [1, 2],
    [BUFFER_TICKS, 2],
    [BUFFER_TICKS + 1, 1],
  ]) {
    const world = createWorld(),
      fighter = world.fighters[0];
    stepWorld(world, [{ bite: true }, {}]);
    tick(world, BITE_TOTAL - 1 - early);
    stepWorld(world, [{ bite: true }, {}]);
    tick(world, early);
    assert.equal(fighter.attackId, attacks, `${early} ticks early`);
    assert.equal(fighter.phase, attacks === 2 ? 'windup' : 'idle');
    tick(world, BITE_TOTAL * 2);
    assert.equal(fighter.attackId, attacks, 'a press fires at most once');
  }
});
test('the newest early press replaces an older one', () => {
  const world = createWorld(),
    fighter = world.fighters[0];
  stepWorld(world, [{ bite: true }, {}]);
  tick(world, BITE_TOTAL - 5);
  stepWorld(world, [{ bite: true }, {}]);
  stepWorld(world, [{ shoot: true }, {}]);
  tick(world, 4);
  assert.equal(fighter.phase, 'webwindup');
  assert.equal(fighter.attackId, 1);
});
test('silk pressed during the impact freeze casts as soon as the knock-off releases the twig', () => {
  const world = createWorld(),
    [attacker, target] = world.fighters;
  attacker.x = 0;
  target.x = RULES.separation;
  target.staggeredUntil = 999;
  stepWorld(world, [{ bite: true }, {}]);
  while (!world.hitstop) stepWorld(world);
  stepWorld(world, [{}, { web: true }]);
  while (world.hitstop) stepWorld(world);
  assert.equal(target.air.mode, 'falling');
  stepWorld(world);
  assert.equal(target.air.mode, 'deploying');
});
test('being hit or pausing discards a waiting press', () => {
  const world = createWorld(),
    [attacker, target] = world.fighters;
  attacker.x = 0;
  target.x = RULES.separation;
  stepWorld(world, [{ bite: true }, { bite: false }]);
  tick(world, COMBAT.windup - 3);
  target.phase = 'recovery';
  stepWorld(world, [{}, { bite: true }]);
  assert.equal(target.buffer.kind, 'bite');
  while (!world.hitstop) stepWorld(world);
  assert.equal(target.buffer.kind, null);

  const runtime = createRuntime();
  setReady(runtime, true);
  runtime.world.fighters[0].buffer = { kind: 'bite', ticks: 4 };
  pauseRuntime(runtime, true);
  assert.equal(runtime.world.fighters[0].buffer.kind, null);
});
