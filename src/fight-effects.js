import * as THREE from 'three';
import { AIR } from './aerial.js';
import { headCenter } from './web-attack.js';

const DROPS = 140;
const STAINS = 70;
const DUST = 260;
const FLOOR = AIR.groundY - 0.505;
const spread = (amount) => (Math.random() - 0.5) * 2 * amount;

const DUST_VERTEX = /* glsl */ `
attribute vec3 look; varying vec2 vLook; uniform float uScale;
void main() {
  vLook = look.yz;
  vec4 view = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * view;
  gl_PointSize = look.x * uScale / -view.z;
}`;
const DUST_FRAGMENT = /* glsl */ `
uniform vec3 uColor; varying vec2 vLook;
float hash(vec2 p) { return fract(sin(dot(p, vec2(12.99, 78.23))) * 43758.5); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x),
             mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
void main() {
  vec2 p = gl_PointCoord - 0.5;
  float body = smoothstep(0.5, 0.05, length(p));
  float torn = noise(p * 6.0 + vLook.y * 40.0) * 0.6 + noise(p * 13.0 + vLook.y * 9.0) * 0.4;
  float alpha = body * smoothstep(0.2, 0.75, torn + body * 0.35) * vLook.x;
  gl_FragColor = vec4(uColor, alpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

// Fluid, dust and stains. They watch the simulation between frames and never
// write to it.
export function createFightEffects(parent) {
  const fluid = new THREE.MeshStandardMaterial({ color: '#6a1206', roughness: 0.05 });
  const drops = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 8, 6), fluid, DROPS);
  const stains = new THREE.InstancedMesh(
    new THREE.CircleGeometry(1, 14).rotateX(-Math.PI / 2),
    new THREE.MeshStandardMaterial({
      color: '#170402',
      roughness: 0.12,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    }),
    STAINS,
  );
  const pose = new THREE.Object3D();
  pose.scale.setScalar(0);
  pose.updateMatrix();
  for (const mesh of [drops, stains]) {
    mesh.frustumCulled = false;
    for (let i = 0; i < mesh.instanceMatrix.count; i++) mesh.setMatrixAt(i, pose.matrix);
    parent.add(mesh);
  }
  drops.castShadow = true;
  const beads = Array.from({ length: DROPS }, () => ({ alive: false }));
  const motes = Array.from({ length: DUST }, () => ({ age: 1, life: 0 }));
  const cloud = new THREE.BufferGeometry();
  cloud.setAttribute('position', new THREE.BufferAttribute(new Float32Array(DUST * 3), 3));
  cloud.setAttribute('look', new THREE.BufferAttribute(new Float32Array(DUST * 3), 3));
  const dustMaterial = new THREE.ShaderMaterial({
    vertexShader: DUST_VERTEX,
    fragmentShader: DUST_FRAGMENT,
    uniforms: { uColor: { value: new THREE.Color('#9a8264') }, uScale: { value: 1000 } },
    transparent: true,
    depthWrite: false,
  });
  const points = new THREE.Points(cloud, dustMaterial);
  points.frustumCulled = false;
  points.renderOrder = 4;
  parent.add(points);
  let nextDrop = 0,
    nextMote = 0,
    nextStain = 0,
    previous = null;

  function bleed([x, y, z], count, power, push) {
    for (let i = 0; i < count; i++) {
      const angle = Math.random() * Math.PI * 2,
        speed = power * Math.random() ** 1.6;
      beads[nextDrop] = {
        alive: true,
        x,
        y,
        z: z + spread(0.05),
        vx: Math.cos(angle) * speed + push,
        vy: Math.sin(angle) * speed + power * 0.25,
        vz: spread(speed * 0.7),
        size: 0.012 + Math.random() ** 3 * 0.028,
      };
      nextDrop = (nextDrop + 1) % DROPS;
    }
  }
  function puff(
    [x, y, z],
    count,
    { width = 0.2, rise = 0.5, size = 0.35, life = 1.1, shade = 0.4 },
  ) {
    for (let i = 0; i < count; i++) {
      motes[nextMote] = {
        age: 0,
        life: life * (0.6 + Math.random() * 0.8),
        x: x + spread(width * 0.3),
        y: y + Math.random() * 0.06 + size * 0.42,
        z: z + spread(width * 0.4),
        vx: spread(width * 5),
        vy: Math.random() * rise,
        size: size * (0.5 + Math.random()),
        shade,
        seed: Math.random(),
      };
      nextMote = (nextMote + 1) % DUST;
    }
  }
  function stain(x, z, size) {
    pose.position.set(x, FLOOR + 0.004 + nextStain * 0.00004, z);
    pose.rotation.set(0, Math.random() * 6, 0);
    pose.scale.set(size * (1 + Math.random() * 1.6), 1, size);
    pose.updateMatrix();
    stains.setMatrixAt(nextStain, pose.matrix);
    stains.instanceMatrix.needsUpdate = true;
    nextStain = (nextStain + 1) % STAINS;
  }
  function observe(world, scale) {
    const amount = (count) => Math.round(count * scale);
    if (previous && world.tick >= previous.tick)
      world.fighters.forEach((fighter, index) => {
        const old = previous.fighters[index],
          mode = fighter.air.mode,
          damage = old.hp - fighter.hp;
        if (mode === 'grounded' && old.mode !== 'grounded')
          puff([fighter.x, FLOOR + 0.05, 0], amount(26), { width: 0.5, size: 0.6, shade: 0.55 });
        if (damage > 0 && mode !== 'grounded') {
          const contact = world.impact?.find((hit) => hit.target === index)?.contact.point;
          const point = contact ?? headCenter(fighter),
            heavy = damage >= 30;
          bleed(point, amount(heavy ? 46 : 26), heavy ? 3.4 : 2.3, -fighter.forward * 0.9);
          // Hairs and scale knocked loose hang in the light.
          puff(point, amount(heavy ? 14 : 8), { width: 0.14, rise: 0.3, size: 0.26, life: 0.7 });
        } else if (damage > 0) bleed([fighter.x, FLOOR + 0.2, 0], amount(5), 0.8, 0);
        if (mode === 'attached' && old.mode !== 'attached')
          puff([fighter.x, fighter.air.y - 0.05, 0], amount(9), { size: 0.2, rise: -0.4 });
      });
    previous = {
      tick: world.tick,
      fighters: world.fighters.map(({ hp, air }) => ({ hp, mode: air.mode })),
    };
  }
  return {
    reset() {
      previous = null;
      for (const bead of beads) bead.alive = false;
      for (const mote of motes) mote.life = 0;
      pose.scale.setScalar(0);
      pose.updateMatrix();
      for (let i = 0; i < STAINS; i++) stains.setMatrixAt(i, pose.matrix);
      stains.instanceMatrix.needsUpdate = true;
    },
    // Used by the knockout, which happens after the simulation has stopped.
    thud: (x) => puff([x, FLOOR + 0.05, 0], 30, { width: 0.6, size: 0.7, shade: 0.6 }),
    setScale: (value) => (dustMaterial.uniforms.uScale.value = value),
    update(world, delta, { paused = false, reducedMotion = false } = {}) {
      if (paused) return;
      observe(world, reducedMotion ? 0.35 : 1);
      beads.forEach((bead, i) => {
        if (bead.alive) {
          bead.vy -= 13 * delta;
          bead.x += bead.vx * delta;
          bead.y += bead.vy * delta;
          bead.z += bead.vz * delta;
          if (bead.y <= FLOOR) {
            bead.alive = false;
            stain(bead.x, bead.z, bead.size * 1.7);
          }
        }
        const speed = Math.hypot(bead.vx, bead.vy) || 0,
          size = bead.alive ? bead.size : 0;
        pose.position.set(bead.x || 0, bead.y || 0, bead.z || 0);
        pose.rotation.set(0, 0, Math.atan2(bead.vy || 0, bead.vx || 1));
        pose.scale.set(size * (1 + speed * 0.1), size, size);
        pose.updateMatrix();
        drops.setMatrixAt(i, pose.matrix);
      });
      drops.instanceMatrix.needsUpdate = true;
      const { position, look } = cloud.attributes;
      motes.forEach((mote, i) => {
        const alive = mote.age < mote.life;
        if (alive) {
          mote.age += delta;
          const drag = Math.exp(-3.2 * delta);
          mote.vx *= drag;
          mote.vy *= drag;
          mote.x += mote.vx * delta;
          mote.y += mote.vy * delta;
        }
        const t = alive ? mote.age / mote.life : 1;
        position.setXYZ(i, mote.x || 0, mote.y || 0, mote.z || 0);
        look.setXYZ(
          i,
          alive ? mote.size * (0.5 + t * 1.3) : 0,
          (1 - t) * (mote.shade || 0),
          mote.seed || 0,
        );
      });
      position.needsUpdate = look.needsUpdate = true;
    },
  };
}
