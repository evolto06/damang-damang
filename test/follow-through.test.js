import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld } from '../src/combat.js';
import { createFollowThrough } from '../src/follow-through.js';

const run = (hz, still = false) => {
  const body = createFollowThrough(),
    fighter = createWorld().fighters[0],
    snapshot = structuredClone(fighter);
  let frame,
    peak = 0;
  for (let i = 0; i <= hz; i++) {
    const moving = { ...fighter, x: fighter.x + (i / hz) * 3, hp: i > hz / 2 ? 80 : 100 };
    frame = body.update(moving, 1 / hz, i / hz, still);
    peak = Math.max(peak, Math.abs(frame.lean), Math.abs(frame.drag), Math.abs(frame.bob));
  }
  assert.deepEqual(fighter, snapshot, 'the simulation is never written');
  return { ...frame, peak };
};
test('bodies lean and ripple alike at any display rate, stay bounded, and rest for reduced motion', () => {
  const [slow, fast] = [30, 165].map((hz) => run(hz));
  assert.ok(Math.abs(slow.lean - fast.lean) < 0.05);
  assert.ok(fast.peak > 0.1 && fast.peak < 1);
  assert.ok(run(60, true).peak < 1e-9);
});
test('poses ease between simulation steps and settle on the exact target', () => {
  const body = createFollowThrough(),
    fighter = createWorld().fighters[0];
  body.update(fighter, 1 / 165, 0);
  const rearing = { ...fighter, phase: 'windup', pose: { ...fighter.pose, rear: 1 } };
  const first = body.update(rearing, 1 / 165, 0).fighter.pose.rear;
  assert.ok(first > 0 && first < 0.5);
  let last = first;
  for (let i = 0; i < 165; i++) last = body.update(rearing, 1 / 165, 0).fighter.pose.rear;
  assert.ok(Math.abs(last - 1) < 1e-3);
});
