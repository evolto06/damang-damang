import test from 'node:test';
import assert from 'node:assert/strict';
import { AIR, isAttached } from '../src/aerial.js';
import { COMBAT, createWorld, stepWorld } from '../src/combat.js';
import { RULES } from '../src/movement.js';

const speedOf = ({ air }) => Math.hypot(air.vx, air.vy);
// Drop, cast after `cast` ticks and hold one direction until `until` is true.
function swingFrom(x, { direction = 1, cast = 18, rival = 7.5 } = {}) {
  const world = createWorld(),
    [spider, other] = world.fighters;
  spider.x = x;
  other.x = rival;
  stepWorld(world, [{ drop: true, direction }, {}]);
  for (let tick = 1; tick < cast; tick++) stepWorld(world, [{ direction }, {}]);
  stepWorld(world, [{ web: true, direction }, {}]);
  for (let tick = 0; tick < 60 && spider.air.mode !== 'swinging'; tick++)
    stepWorld(world, [{ direction }, {}]);
  assert.equal(spider.air.mode, 'swinging');
  return { world, spider, other };
}

test('holding a direction keeps the swing alive; easing off calls the winch home', () => {
  const { world, spider } = swingFrom(-6);
  for (let tick = 0; tick < 120; tick++) stepWorld(world, [{ direction: 1 }, {}]);
  assert.equal(spider.air.mode, 'swinging', 'never reeled in against the player');
  for (let tick = 0; tick < 200 && !isAttached(spider); tick++) stepWorld(world);
  assert.ok(isAttached(spider));
});
test('letting go flings the spider with all of its speed, and a new line chains the next arc', () => {
  const { world, spider } = swingFrom(-7);
  const start = spider.x;
  let chains = 0;
  for (let tick = 0; tick < 170; tick++) {
    const { mode, vx, vy, ticks, flung } = spider.air;
    const action = { direction: 1 };
    if (mode === 'swinging' && vx > 0 && vy > 3 && ticks > 8) {
      const before = speedOf(spider);
      stepWorld(world, [{ direction: 1, web: true }, {}]);
      assert.equal(spider.air.mode, 'falling');
      assert.ok(speedOf(spider) > before * 0.95, 'release keeps momentum');
      continue;
    }
    if (mode === 'falling' && flung && vy < 0) {
      action.web = true;
      chains++;
    }
    stepWorld(world, [action, {}]);
    assert.ok(speedOf(spider) <= AIR.maxSwingSpeed + AIR.terminalSpeed);
  }
  assert.ok(chains >= 2);
  assert.ok(spider.x - start > 9, `only travelled ${spider.x - start}`);
});
test('a fast swing knocks the opponent off the stick; a slow or repeated touch does nothing', () => {
  for (const slow of [false, true]) {
    const { world, spider, other } = swingFrom(-3, { rival: -3 + RULES.separation + 2 });
    let hits = 0;
    for (let tick = 0; tick < 100 && !hits; tick++) {
      if (slow) spider.air.vx = Math.min(spider.air.vx, 1);
      if (slow) spider.air.vy = Math.max(-1, Math.min(spider.air.vy, 1));
      stepWorld(world, [{ direction: 1 }, {}]);
      hits += world.events.filter((event) => event.type === 'swinghit').length;
    }
    assert.equal(hits, slow ? 0 : 1);
    assert.equal(other.hp, slow ? 100 : 100 - COMBAT.swingDamage);
    if (slow) continue;
    for (let tick = 0; tick <= COMBAT.lungeHitstop; tick++) stepWorld(world);
    assert.equal(other.air.mode, 'falling');
    assert.ok(other.air.vx > 0, 'thrown the way the attacker was travelling');
    assert.ok(spider.swingCooldown > 0);
  }
});
test('one bite staggers, a quick second breaks the grip, and a hit frees the attacker early', () => {
  const world = createWorld(),
    [attacker, target] = world.fighters;
  const bite = () => {
    attacker.x = target.x - RULES.separation;
    stepWorld(world, [{ bite: true }, {}]);
    while (!world.hitstop) stepWorld(world);
    while (world.hitstop) stepWorld(world);
  };
  bite();
  assert.ok(isAttached(target));
  let free = 0;
  while (attacker.phase !== 'idle') {
    stepWorld(world);
    free++;
  }
  assert.ok(free < COMBAT.recovery);
  bite();
  assert.equal(target.air.mode, 'falling');
});
