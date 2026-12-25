import test from 'node:test';
import assert from 'node:assert/strict';
import { isAttached } from '../src/aerial.js';
import { createWorld, stepWorld } from '../src/combat.js';
import { RULES } from '../src/movement.js';
import { stickAt } from '../src/stage.js';

test('a chasing opponent can never overlap, shove or shut out a climber, in either player slot', () => {
  for (const stage of ['single', 'twin', 'terraces', 'heights'])
    for (const slot of [0, 1])
      for (const start of [0.06, 0.4, 0.9])
        for (const [castAt, steer] of [
          [3, 0],
          [3, -1],
          [4, -1],
          [12, 1],
          [24, 0],
          [40, -1],
        ]) {
          const world = createWorld(stage),
            climber = world.fighters[slot],
            chaser = world.fighters[1 - slot];
          const [low, high] = stickAt(chaser.x, world.stage);
          chaser.x = low + (high - low) * start;
          const side = chaser.x + RULES.separation <= high ? 1 : -1;
          climber.x = chaser.x + side * RULES.separation;
          climber.air.y = chaser.air.y;
          // Isolate the way home from the strike that would clear it.
          climber.swingCooldown = 9999;
          const context = JSON.stringify({ stage, slot, start, castAt, steer });
          for (let tick = 0; tick === 0 || (!isAttached(climber) && tick < 600); tick++) {
            const actions = [];
            const x = climber.x;
            // After any forced release, fall briefly before casting again.
            const free = ['falling', 'grounded'].includes(climber.air.mode);
            const cast = free && tick >= castAt && (tick < 60 || climber.air.ticks > 20);
            actions[slot] = {
              drop: tick === 0,
              web: cast || climber.air.mode === 'grounded',
              direction: climber.air.blocked ? climber.air.clearDirection : tick < 90 ? steer : 0,
            };
            actions[1 - slot] = { direction: Math.sign(climber.x - chaser.x), bite: true };
            stepWorld(world, actions);
            assert.ok(Math.abs(climber.x - x) < 0.2, `${context} moved in one step`);
            assert.ok(chaser.x >= low && chaser.x <= high, context);
          }
          assert.ok(isAttached(climber), context);
          assert.ok(Math.abs(climber.x - chaser.x) >= RULES.separation - 1e-6, context);
          assert.equal(chaser.attackHit, false);
        }
});
test('walking above a fallen opponent is allowed until silk is cast', () => {
  const world = createWorld(),
    [walker, fallen] = world.fighters;
  walker.x = 0;
  fallen.x = 1;
  stepWorld(world, [{}, { drop: true }]);
  for (let tick = 0; tick < 60; tick++) stepWorld(world, [{ direction: 1 }, {}]);
  assert.ok(walker.x > fallen.x);
});
