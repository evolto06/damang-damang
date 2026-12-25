import * as THREE from 'three';
import { AIR, silkEndpoints, stickSurfaceY } from './aerial.js';
import { createLooseSilk, createStrandBatch } from './strands.js';

const CAPACITY = 3200;
const WRAP_TICKS = 7;
const vector = (...values) => new THREE.Vector3(...values);
const wobble = (seed) => {
  const value = Math.sin(seed * 127.1) * 43758.5453;
  return (value - Math.floor(value)) * 2 - 1;
};

// The visible line runs from the rendered spinneret to the simulated anchor.
export function silkSpan(rig, fighter, parent) {
  const { visible, anchor } = silkEndpoints(fighter);
  const start = rig.spinneret.getWorldPosition(vector());
  parent.worldToLocal(start);
  const end = vector(...anchor);
  if (fighter.air.mode === 'deploying')
    end.lerpVectors(start, end, Math.min(1, fighter.air.ticks / AIR.deployTicks));
  return { visible, start, end };
}

// A fixed recipe of threads across one body: hoops around it, ties between legs
// and stays up to the twig. Only the joints move, so the binding follows them.
function wrapRecipe(index) {
  const hoops = Array.from({ length: 13 }, (_, i) => ({
    z: -0.3 + i * 0.145 + wobble(i + index * 40) * 0.09,
    tilt: wobble(i * 3 + 5 + index) * 0.55,
    lean: wobble(i * 5 + 2 + index) * 0.4,
    size: 1.06 + Math.abs(wobble(i * 7 + index)) * 0.16,
  }));
  const ties = Array.from({ length: 30 }, (_, i) => {
    const pick = (k, low, high) =>
      low + Math.floor(((wobble(i * 11 + k + index * 90) + 1) / 2) * (high - low + 0.999));
    return Array.from({ length: 4 }, (_, k) => ({ leg: pick(k, 0, 7), joint: pick(k + 5, 2, 6) }));
  });
  const stays = Array.from({ length: 12 }, (_, i) => ({
    leg: i % 8,
    joint: 3 + (i % 3),
    offset: wobble(i * 13 + index) * 0.55,
    depth: wobble(i * 17 + index) * 0.05,
  }));
  return { hoops, ties, stays };
}

export function createSilk(parent) {
  const batch = createStrandBatch(parent, CAPACITY);
  const loose = createLooseSilk({ floor: AIR.groundY - 0.49 });
  const recipes = [wrapRecipe(0), wrapRecipe(1)];
  const before = [{}, {}];
  let shots = [];
  let reach = 0.004;

  function drawLine(rig, fighter, time, memory) {
    const { visible, start, end } = silkSpan(rig, fighter, parent);
    const { mode, ticks } = fighter.air;
    if (visible) {
      const length = start.distanceTo(end);
      const loosened = mode === 'deploying' ? 1 : 0;
      // Catching a falling body rings the line like a plucked string.
      const ring = mode === 'swinging' ? Math.exp(-ticks / 9) * 0.07 : 0;
      const count = 18;
      for (const twist of [0, Math.PI]) {
        const points = [];
        for (let i = 0; i <= count; i++) {
          const t = i / count,
            belly = Math.sin(Math.PI * t);
          const point = start.clone().lerp(end, t);
          point.x +=
            belly * ring * Math.sin(time * 90 + t * 6) +
            belly * loosened * Math.sin(t * 11 + ticks) * 0.08 +
            Math.cos(t * length * 9 + twist) * 0.0055 * belly;
          point.y -= belly * loosened * 0.12;
          point.z += Math.sin(t * length * 9 + twist) * 0.0055 * belly;
          points.push(point);
        }
        batch.polyline(points, 0.0052);
        memory.line = points;
      }
      if (mode !== 'deploying') drawAnchor(fighter, end);
    } else if (memory.line) {
      // Cut silk stays on the twig, so a long fight leaves its history behind.
      loose.add(memory.line.toReversed(), { pinned: true, life: 9 });
      memory.line = null;
    }
  }
  function drawAnchor(fighter, end) {
    for (let i = 0; i < 7; i++) {
      const x = end.x + wobble(i + 3) * 0.13,
        z = wobble(i + 31) * 0.05;
      const y = stickSurfaceY(x, z, fighter.stage, fighter.air.targetY);
      batch.segment(end, vector(x, Number.isFinite(y) ? y : end.y, z), 0.0032);
    }
  }
  function wrapPaths(rig, index, tighten) {
    const { hoops, ties, stays } = recipes[index];
    const place = (point, group) => parent.worldToLocal(group.localToWorld(point));
    const paths = [];
    const heart = vector(0, 0.75, 0.75);
    for (const { z, tilt, lean, size } of hoops) {
      const points = [];
      for (let i = 0; i <= 22; i++) {
        const angle = (i / 22) * Math.PI * 2,
          x = Math.cos(angle),
          y = Math.sin(angle);
        const taper = Math.sqrt(Math.max(0.12, 1 - ((z - 0.55) / 1.25) ** 2));
        points.push(
          place(
            vector(
              x * 0.88 * size * taper,
              1.05 + y * 0.52 * size * taper,
              z + tilt * x * 0.35 + lean * y * 0.35,
            ),
            rig.torso,
          ),
        );
      }
      paths.push({ points, radius: 0.0062 });
    }
    for (const tie of ties) {
      const points = [];
      tie.forEach(({ leg, joint }, i) => {
        const point = rig.legs[leg].points[joint].clone();
        if (i) {
          const middle = points.at(-1).clone().add(point).multiplyScalar(0.5);
          // Threads cut inward between legs instead of floating around them.
          points.push(middle.lerp(heart, 0.16 * tighten));
        }
        points.push(point);
      });
      paths.push({ points: points.map((point) => place(point, rig.inverted)), radius: 0.005 });
    }
    const top = rig.root.position;
    for (const { leg, joint, offset, depth } of stays) {
      const from = place(rig.legs[leg].points[joint].clone(), rig.inverted);
      paths.push({ points: [from, vector(top.x + offset, top.y - 0.03, depth)], radius: 0.0042 });
    }
    return paths;
  }
  function drawWrap(rig, fighter, index, playing, memory) {
    const bound = fighter.phase === 'webstun' && playing;
    if (bound) {
      const paths = wrapPaths(rig, index, 1);
      const shown = Math.ceil(paths.length * Math.min(1, fighter.phaseTicks / WRAP_TICKS));
      // Interleave hoops, ties and stays so it closes in from every side at once.
      const order = paths.map((_, i) => (i * 17) % paths.length);
      for (const at of order.slice(0, shown)) batch.polyline(paths[at].points, paths[at].radius);
      memory.wrap = paths;
    } else if (memory.wrap) {
      memory.wrap.forEach(({ points }, i) => {
        if (i % 3 === 0)
          loose.add(points, { life: 2.2 + (i % 4) * 0.5, push: [0.014 * wobble(i), 0.012] });
      });
      memory.wrap = null;
    }
  }
  function shotPaths(shot, alpha) {
    const head = vector(...shot.previous).lerp(vector(...shot.position), alpha);
    const origin = vector(...shot.origin);
    const flown = head.distanceTo(origin);
    const tail = origin.clone().lerp(head, Math.max(0, 1 - 1.15 / Math.max(flown, 1e-6)));
    const spread = 0.35 + Math.min(1, flown / 1.2) * 0.65;
    const spin = shot.age * 0.55;
    const paths = [];
    // A wet snarl of silk at the front, opening as it flies.
    for (let i = 0; i < 9; i++) {
      const points = [];
      for (let k = 0; k <= 14; k++) {
        const angle = (k / 14) * Math.PI * 2 * (1 + (i % 2)) + i + spin;
        const size = (0.05 + Math.abs(wobble(i + 9)) * 0.1) * spread;
        points.push(
          vector(
            head.x + Math.cos(angle) * size * 0.75 + wobble(i) * 0.05 * spread,
            head.y + Math.sin(angle + wobble(i + 2)) * size + wobble(i + 4) * 0.05 * spread,
            Math.sin(angle * 0.5 + i * 2) * size,
          ),
        );
      }
      paths.push({ points, radius: 0.0055 });
    }
    for (let i = 0; i < 6; i++) {
      const points = [];
      for (let k = 0; k <= 16; k++) {
        const t = k / 16,
          slack = (1 - t) * 0.07 + 0.012;
        const point = tail.clone().lerp(head, t);
        point.y += Math.sin(t * 9 + i * 2.1 - spin) * slack - (1 - t) * 0.03;
        point.z += Math.cos(t * 7 + i * 1.7 - spin) * slack;
        points.push(point);
      }
      paths.push({ points, radius: 0.0042 });
    }
    return paths;
  }
  return {
    mesh: batch.mesh,
    clear() {
      loose.clear();
      shots = [];
      before.forEach((memory) => {
        memory.line = memory.wrap = null;
      });
    },
    setPixelSize: (size) => (reach = size),
    update({ world, rigs, shown, alpha = 1, delta = 0, time = 0 }) {
      const playing = world.status === 'playing';
      // Thinner than about a pixel, threads crawl; draw them at that width instead.
      batch.begin(Math.min(0.012, reach * 0.62));
      for (const rig of rigs) {
        const fighter = shown[rig.index];
        rig.root.updateWorldMatrix(true, true);
        drawLine(rig, fighter, time, before[rig.index]);
        drawWrap(rig, fighter, rig.index, playing, before[rig.index]);
      }
      const flying = playing ? world.projectiles : [];
      for (const old of shots)
        if (!flying.includes(old.shot))
          old.paths.forEach(({ points }, i) =>
            loose.add(points, { life: 2 + (i % 3) * 0.4, push: [0.01 * wobble(i), 0.004] }),
          );
      shots = flying.map((shot) => ({ shot, paths: shotPaths(shot, alpha) }));
      for (const { paths } of shots)
        for (const { points, radius } of paths) batch.polyline(points, radius);
      loose.update(delta, time);
      loose.draw(batch);
      batch.end();
    },
  };
}
