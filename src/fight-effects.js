import * as THREE from 'three';
import { AIR } from './aerial.js';
import { headCenter } from './web-attack.js';

const CAPACITY = 220;
const RINGS = 4;
const COLORS = Object.freeze({
  spark: ['#fff3c4', '#ffc65c', '#ff7a45'],
  silk: ['#ffffff', '#cfeef0'],
  dust: ['#a8949a', '#8b7a86'],
  trail: ['#dff4f4'],
});
const spread = (amount) => (Math.random() - 0.5) * 2 * amount;
const pick = (list) => list[Math.floor(Math.random() * list.length)];

// Pooled particles and impact rings in the arena frame. They observe simulation
// state between frames and never write to it.
export function createFightEffects(parent) {
  const mesh = new THREE.InstancedMesh(
    new THREE.OctahedronGeometry(1, 0),
    new THREE.MeshBasicMaterial({ fog: false, toneMapped: false }),
    CAPACITY,
  );
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.frustumCulled = false;
  const pose = new THREE.Object3D(),
    color = new THREE.Color();
  pose.scale.setScalar(0);
  pose.updateMatrix();
  const particles = Array.from({ length: CAPACITY }, (_, index) => {
    mesh.setMatrixAt(index, pose.matrix);
    mesh.setColorAt(index, color.set('#ffffff'));
    return { age: 1, life: 0, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, size: 0, gravity: 0, drag: 0 };
  });
  parent.add(mesh);
  const ringGeometry = new THREE.RingGeometry(0.91, 1, 40);
  const rings = Array.from({ length: RINGS }, () => {
    const ring = new THREE.Mesh(
      ringGeometry,
      new THREE.MeshBasicMaterial({
        transparent: true,
        depthTest: false,
        depthWrite: false,
        fog: false,
        toneMapped: false,
        blending: THREE.AdditiveBlending,
      }),
    );
    ring.visible = false;
    ring.renderOrder = 5;
    parent.add(ring);
    return { mesh: ring, age: 1, life: 0.24, size: 1 };
  });
  let cursor = 0,
    nextRing = 0,
    previous = null,
    trailClock = 0;

  function emit([x, y, z], options) {
    const index = cursor;
    cursor = (cursor + 1) % CAPACITY;
    Object.assign(particles[index], { age: 0, x, y, z, drag: 2.5, gravity: 0, ...options });
    mesh.setColorAt(index, color.set(pick(COLORS[options.kind])));
    mesh.instanceColor.needsUpdate = true;
  }
  function burst(point, count, speed, options) {
    for (let i = 0; i < count; i++) {
      const angle = Math.random() * Math.PI * 2,
        power = speed * (0.35 + Math.random() * 0.65);
      emit(point, {
        vx: Math.cos(angle) * power + (options.push ?? 0),
        vy: Math.sin(angle) * power + (options.lift ?? 0),
        vz: spread(speed * 0.4),
        life: options.life * (0.6 + Math.random() * 0.6),
        size: options.size * (0.6 + Math.random() * 0.8),
        gravity: options.gravity ?? 0,
        kind: options.kind,
      });
    }
  }
  function ring(point, size, tint) {
    const item = rings[nextRing];
    nextRing = (nextRing + 1) % RINGS;
    Object.assign(item, { age: 0, size });
    item.mesh.position.set(point[0], point[1], 0.4);
    item.mesh.material.color.set(tint);
  }
  const body = (fighter) => [fighter.x, fighter.air.y - 0.28, 0.1];

  function observe(world, scale) {
    const current = world.fighters.map((fighter) => ({
      hp: fighter.hp,
      phase: fighter.phase,
      mode: fighter.air.mode,
    }));
    if (previous && world.tick >= previous.tick)
      world.fighters.forEach((fighter, index) => {
        const before = previous.fighters[index];
        const damage = before.hp - fighter.hp,
          mode = fighter.air.mode;
        if (damage > 0 && mode === 'grounded') {
          const feet = [fighter.x, AIR.groundY - 0.1, 0.2];
          burst(feet, Math.round(14 * scale), 1.7, {
            kind: 'dust',
            life: 0.5,
            size: 0.05,
            lift: 0.9,
            gravity: 3,
          });
        } else if (damage > 0) {
          const contact = world.impact?.find((hit) => hit.target === index)?.contact.point;
          const point = contact ?? headCenter(fighter);
          const heavy = damage >= 30;
          burst(point, Math.round((heavy ? 34 : 20) * scale), heavy ? 5.4 : 3.8, {
            kind: 'spark',
            life: 0.36,
            size: heavy ? 0.05 : 0.038,
            push: -fighter.forward * 1.6,
            gravity: 5,
          });
          if (scale === 1) ring(point, heavy ? 1.15 : 0.75, heavy ? '#ff9a56' : '#ffd58a');
        }
        if (fighter.phase === 'webstun' && before.phase !== 'webstun') {
          burst(headCenter(fighter), Math.round(18 * scale), 2.3, {
            kind: 'silk',
            life: 0.45,
            size: 0.026,
            gravity: 1.5,
          });
          if (scale === 1) ring(headCenter(fighter), 0.6, '#9fe6e8');
        }
        if (mode === 'swinging' && before.mode !== 'swinging')
          burst([fighter.air.anchorX, fighter.air.anchorY, 0.1], Math.round(8 * scale), 1.4, {
            kind: 'silk',
            life: 0.3,
            size: 0.022,
            gravity: 2,
          });
        if (mode === 'attached' && !['attached', undefined].includes(before.mode))
          burst([fighter.x, fighter.air.y, 0.1], Math.round(7 * scale), 1.1, {
            kind: 'dust',
            life: 0.32,
            size: 0.026,
            gravity: 4,
          });
      });
    previous = { tick: world.tick, fighters: current };
  }
  function trail(world, delta, scale) {
    trailClock += delta;
    if (trailClock < 0.022) return;
    trailClock = 0;
    if (scale < 1 || world.status !== 'playing' || world.hitstop > 0) return;
    for (const fighter of world.fighters) {
      const speed = Math.hypot(fighter.air.vx, fighter.air.vy);
      const swinging = ['swinging', 'reeling', 'falling'].includes(fighter.air.mode) && speed > 3;
      if (!swinging && fighter.phase !== 'lungeactive') continue;
      const [x, y, z] = body(fighter);
      emit([x + spread(0.08), y + spread(0.08), z - 0.5], {
        kind: 'trail',
        vx: 0,
        vy: 0,
        vz: 0,
        life: 0.3,
        size: 0.035,
      });
    }
  }
  return {
    reset() {
      previous = null;
      for (const particle of particles) particle.age = particle.life = 0;
      for (const item of rings) item.age = 1;
    },
    update(world, delta, { paused = false, reducedMotion = false } = {}) {
      if (paused) return;
      const scale = reducedMotion ? 0.3 : 1;
      observe(world, scale);
      trail(world, delta, scale);
      particles.forEach((p, index) => {
        const alive = p.age < p.life;
        if (alive) {
          p.age += delta;
          const drag = Math.exp(-p.drag * delta);
          p.vx *= drag;
          p.vy = p.vy * drag - p.gravity * delta;
          p.vz *= drag;
          p.x += p.vx * delta;
          p.y += p.vy * delta;
          p.z += p.vz * delta;
        }
        const life = alive ? Math.max(0, 1 - p.age / p.life) : 0;
        const speed = Math.hypot(p.vx, p.vy);
        pose.position.set(p.x, p.y, p.z);
        pose.rotation.set(0, 0, Math.atan2(p.vy, p.vx));
        // Fast particles stretch along their travel and read as streaks.
        pose.scale.set(p.size * life * (1 + speed * 0.5), p.size * life, p.size * life);
        pose.updateMatrix();
        mesh.setMatrixAt(index, pose.matrix);
      });
      mesh.instanceMatrix.needsUpdate = true;
      for (const item of rings) {
        item.age += delta;
        const t = item.age / item.life;
        item.mesh.visible = t < 1;
        if (t >= 1) continue;
        item.mesh.scale.setScalar(item.size * (0.25 + 0.75 * (1 - (1 - t) ** 3)));
        item.mesh.material.opacity = (1 - t) ** 1.5;
      }
    },
  };
}
