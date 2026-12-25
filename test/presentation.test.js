import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { AIR } from '../src/aerial.js';
import { BINDINGS } from '../src/bindings.js';
import { fitPlayCamera, followCameraFocus } from '../src/camera.js';
import { createWorld, stepWorld } from '../src/combat.js';
import { fightFeedback } from '../src/feedback.js';
import { createFightEffects } from '../src/fight-effects.js';
import { createSeries, resultCopy } from '../src/match-flow.js';
import { createRuntime, setReady } from '../src/runtime.js';

test('each player gets feedback from their own fighter, not from P1', () => {
  const runtime = createRuntime({ mode: 'pvp' });
  setReady(runtime, true);
  runtime.world.fighters[0].phase = 'recovery';
  assert.equal(fightFeedback(runtime, 0).actions.bite.disabled, true);
  const second = fightFeedback(runtime, 1);
  assert.equal(second.actions.bite.disabled, false);
  assert.equal(second.actions.bite.caption, ',');
  assert.equal(second.movementDisabled, false);
});
test('PvP bindings give both players every action without sharing a key', () => {
  const entries = Object.values(BINDINGS.pvp);
  for (const fighter of [0, 1])
    assert.deepEqual(
      entries
        .filter((entry) => entry.fighter === fighter)
        .map((entry) => entry.value)
        .sort(),
      [-1, 1, 'bite', 'dash', 'drop', 'shoot', 'web'].sort(),
    );
});
test('the camera closes in for a duel and always keeps a falling spider framed', () => {
  const world = createWorld(),
    focus = { x: 0, halfSpan: 6 },
    camera = new THREE.OrthographicCamera();
  camera.position.set(0, 0.15, 18);
  camera.lookAt(0, 0.4, 0);
  world.fighters[0].x = -0.5;
  world.fighters[1].x = 0.5;
  for (let i = 0; i < 120; i++) followCameraFocus(focus, world.fighters, world.stage);
  fitPlayCamera(camera, 1366, 768, focus);
  const duel = camera.top - camera.bottom;
  stepWorld(world, [{ drop: true }, {}]);
  for (let i = 0; i < 90; i++) {
    stepWorld(world);
    followCameraFocus(focus, world.fighters, world.stage);
    const { bottomBand } = fitPlayCamera(camera, 1366, 768, focus);
    const feet = new THREE.Vector3(0, world.fighters[0].air.y + AIR.stickY - 0.45, 0);
    const y = ((1 - feet.project(camera).y) * 768) / 2;
    assert.ok(y <= 768 - bottomBand + 1);
  }
  assert.ok(camera.top - camera.bottom > duel * 1.3);
});
test('fight effects observe hits without changing the simulation', () => {
  const world = createWorld(),
    effects = createFightEffects(new THREE.Group());
  world.fighters[0].x = 0;
  world.fighters[1].x = 0.8;
  effects.update(world, 0);
  stepWorld(world, [{ bite: true }, {}]);
  while (!world.hitstop) stepWorld(world);
  const snapshot = structuredClone(world);
  for (const reducedMotion of [false, true]) effects.update(world, 1 / 60, { reducedMotion });
  assert.deepEqual(world, snapshot);
});
test('result copy names the winner per mode and offers the right next step', () => {
  const series = { ...createSeries(), wins: [1, 0] };
  const copy = (options) => resultCopy({ winner: 'player', mode: 'bot', series, ...options });
  assert.match(copy().title, /You win/);
  assert.equal(copy({ mode: 'pvp', winner: 'opponent' }).title, 'Panalo si P2.');
  assert.match(copy({ winner: 'draw' }).copy, /Replay/);
  assert.match(copy({ endReason: 'timeout' }).copy, /Time is up/);
  const done = copy({ series: { ...series, wins: [2, 0], complete: true } });
  assert.match(done.title, /Match won/);
  assert.equal(done.actionLabel, 'Start new match');
});
