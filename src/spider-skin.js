import * as THREE from 'three';
import { AIR } from './aerial.js';
import { BITE } from './bite-profile.js';
import { weather } from './surface.js';
import { WEB } from './web-attack.js';

// The visible animal. The supplied model still defines joints, reach and contact;
// this builds living tissue over it: swollen abdomen, jointed legs, wet eyes, hair.
const COATS = Object.freeze([
  { base: '#6b2c10', pale: '#b06f33', dark: '#120604', hair: '#8f5f33', rim: '#ff9a4a' },
  { base: '#36433c', pale: '#87957f', dark: '#070a09', hair: '#76847a', rim: '#8fd8c4' },
]);
const RADIAL = 10;
const RINGS = 5;
const LEG_RADII = [0.17, 0.16, 0.185, 0.155, 0.13, 0.085, 0.058, 0.03];
const FRONT_LEG = [1.12, 1.05, 0.92, 1.05];

const clamp01 = (value) => Math.max(0, Math.min(1, value));
const smooth = (value) => {
  const t = clamp01(value);
  return t * t * (3 - 2 * t);
};
// Repeatable, so both spiders and every reload grow the same animal.
function seeded(seed) {
  let state = seed >>> 0 || 1;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

function skinMaterial(coat, shared) {
  const material = new THREE.MeshStandardMaterial({ roughness: 0.5, vertexColors: true });
  return weather(material, {
    key: 'spider-skin',
    space: 'baked',
    uniforms: {
      uBase: { value: new THREE.Color(coat.base) },
      uPale: { value: new THREE.Color(coat.pale) },
      uDark: { value: new THREE.Color(coat.dark) },
      uRim: { value: new THREE.Color(coat.rim) },
      uDamage: shared.damage,
      uDeath: shared.death,
    },
    header: `uniform vec3 uBase, uPale, uDark, uRim; uniform float uDamage, uDeath;`,
    // Vertex color carries markings: r = pale, g = dark, b = gloss.
    code: /* glsl */ `
      float mottle = fbm(vRest * 3.1);
      float pores = noise3(vRest * 21.0);
      float marks = smoothstep(0.3, 0.55, vColor.r + (mottle - 0.5) * 0.6);
      float soot = smoothstep(0.3, 0.7, vColor.g + (mottle - 0.5) * 0.6);
      vec3 coat = mix(uBase * (0.55 + 0.9 * mottle), uPale * (0.65 + 0.6 * mottle), marks);
      coat = mix(coat, uDark, soot);
      coat *= 0.72 + 0.5 * pores;
      roughnessFactor = mix(0.62, 0.16, vColor.b) + (pores - 0.5) * 0.22;
      float relief = mottle * 0.012 + pores * 0.0035;
      // Injuries open along noise ridges as health drops: torn edge, wet inside.
      float tear = 1.0 - abs(fbm(vRest * 1.7 + 4.0) * 2.0 - 1.0);
      float wound = smoothstep(1.0 - uDamage * 0.2, 1.03 - uDamage * 0.2, tear + pores * 0.03);
      wound *= step(0.02, uDamage) * (1.0 - vColor.b);
      coat = mix(coat, vec3(0.055, 0.008, 0.004), wound);
      roughnessFactor = mix(roughnessFactor, 0.08, wound);
      relief -= wound * 0.014;
      coat = mix(coat, vec3(dot(coat, vec3(0.33))) * 0.6, uDeath * 0.75);
      diffuseColor.rgb = coat;
      normal = bumped(normal, relief);
      float edge = pow(1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0), 3.5);
      totalEmissiveRadiance += uRim * edge * 0.08 * (1.0 - uDeath);
    `,
  });
}
function geometryFrom({ positions, normals, rest, marks, index }) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geometry.setAttribute('rest', new THREE.Float32BufferAttribute(rest, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(marks, 3));
  if (index) geometry.setIndex(index);
  return geometry;
}
// A sphere pushed into shape; `form` edits the unit point, `paint` returns marks.
function blob({ center, radii, form = () => {}, paint = () => [0, 0, 0], detail = [44, 30] }) {
  const sphere = new THREE.SphereGeometry(1, ...detail).toNonIndexed();
  sphere.deleteAttribute('uv');
  sphere.deleteAttribute('normal');
  const point = new THREE.Vector3();
  const { position } = sphere.attributes;
  const rest = [],
    marks = [];
  for (let i = 0; i < position.count; i++) {
    point.fromBufferAttribute(position, i);
    const unit = point.clone();
    form(point, unit);
    marks.push(...paint(unit));
    point.multiply(radii).add(center);
    position.setXYZ(i, point.x, point.y, point.z);
    rest.push(point.x, point.y, point.z);
  }
  sphere.setAttribute('rest', new THREE.Float32BufferAttribute(rest, 3));
  sphere.setAttribute('color', new THREE.Float32BufferAttribute(marks, 3));
  // Average normals across the split vertices by position for a smooth surface.
  sphere.computeVertexNormals();
  const { normal } = sphere.attributes;
  const sums = new Map();
  const key = (i) =>
    `${position.getX(i).toFixed(4)},${position.getY(i).toFixed(4)},${position.getZ(i).toFixed(4)}`;
  for (let i = 0; i < position.count; i++) {
    const sum = sums.get(key(i)) ?? sums.set(key(i), new THREE.Vector3()).get(key(i));
    sum.add(point.fromBufferAttribute(normal, i));
  }
  for (let i = 0; i < position.count; i++) {
    const sum = sums.get(key(i));
    point.copy(sum).normalize();
    normal.setXYZ(i, point.x, point.y, point.z);
  }
  return sphere;
}
// Hairs are single tapered blades. Backlight catches them as a fuzzy outline.
function hairOn(surface, count, length, random, lean) {
  const { position, normal } = surface.attributes;
  const root = new THREE.Vector3(),
    out = new THREE.Vector3(),
    side = new THREE.Vector3(),
    tip = new THREE.Vector3();
  const positions = [],
    normals = [];
  for (let i = 0; i < count; i++) {
    const at = Math.floor(random() * position.count);
    root.fromBufferAttribute(position, at);
    out.fromBufferAttribute(normal, at);
    side
      .set(random() - 0.5, random() - 0.5, random() - 0.5)
      .cross(out)
      .normalize()
      .multiplyScalar(0.0065);
    tip
      .copy(out)
      .addScaledVector(lean, 0.45 + random() * 0.4)
      .normalize()
      .multiplyScalar(length * (0.45 + random() * 0.9))
      .add(root);
    positions.push(...root.clone().add(side).toArray());
    positions.push(...root.clone().sub(side).toArray(), ...tip.toArray());
    for (let k = 0; k < 3; k++) normals.push(out.x, out.y, out.z);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  return geometry;
}

// Sweeps rings along a jointed path. Joints stay pinched and slightly rounded.
function createTube(jointCount, radii, { hairs = 0, hairLength = 0.16, random, mark }) {
  const rings = (jointCount - 1) * RINGS + 1;
  const vertices = rings * RADIAL;
  const positions = new Float32Array(vertices * 3),
    normals = new Float32Array(vertices * 3);
  const rest = [],
    marks = [],
    index = [];
  const radius = [];
  for (let ring = 0; ring < rings; ring++) {
    const at = ring / RINGS,
      joint = Math.min(jointCount - 2, Math.floor(at)),
      t = at - joint;
    const swell = 0.8 + 0.34 * Math.sin(Math.PI * Math.min(1, t * 0.85 + 0.12));
    radius.push((radii[joint] + (radii[joint + 1] - radii[joint]) * t) * swell);
    for (let side = 0; side < RADIAL; side++) {
      const angle = (side / RADIAL) * Math.PI * 2;
      rest.push(Math.cos(angle) * 0.3, at * 0.8, Math.sin(angle) * 0.3);
      marks.push(...mark(at, t));
      if (ring < rings - 1) {
        const a = ring * RADIAL + side,
          b = ring * RADIAL + ((side + 1) % RADIAL);
        index.push(a, a + RADIAL, b, b, a + RADIAL, b + RADIAL);
      }
    }
  }
  const surface = geometryFrom({ positions, normals, rest, marks, index });
  const strands = Array.from({ length: hairs }, () => {
    const ring = random() * (rings - 1.2);
    return {
      ring: Math.floor(ring),
      blend: ring % 1,
      angle: random() * Math.PI * 2,
      length: hairLength * (0.4 + random()) * (random() < 0.12 ? 1.8 : 1),
      lean: 0.5 + random() * 0.7,
    };
  });
  const hair = new THREE.BufferGeometry();
  hair.setAttribute('position', new THREE.BufferAttribute(new Float32Array(hairs * 9), 3));
  hair.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(hairs * 9), 3));
  const centers = Array.from({ length: rings }, () => new THREE.Vector3());
  const tangent = new THREE.Vector3(),
    sideways = new THREE.Vector3(),
    across = new THREE.Vector3(),
    out = new THREE.Vector3(),
    root = new THREE.Vector3();
  const frames = Array.from({ length: rings }, () => [
    new THREE.Vector3(),
    new THREE.Vector3(),
    new THREE.Vector3(),
  ]);
  function pose(points) {
    for (let ring = 0; ring < rings; ring++) {
      const at = ring / RINGS,
        joint = Math.min(jointCount - 2, Math.floor(at));
      centers[ring].lerpVectors(points[joint], points[joint + 1], at - joint);
    }
    // Relax only the ring on each joint, which rounds the bend like soft membrane.
    for (let joint = 1; joint < jointCount - 1; joint++) {
      const ring = joint * RINGS;
      out.addVectors(centers[ring - 1], centers[ring + 1]).multiplyScalar(0.5);
      centers[ring].lerp(out, 0.45);
    }
    sideways.set(0.21, 0.13, 0.97);
    for (let ring = 0; ring < rings; ring++) {
      tangent.subVectors(centers[Math.min(rings - 1, ring + 1)], centers[Math.max(0, ring - 1)]);
      if (tangent.lengthSq() < 1e-10) tangent.set(0, 1, 0);
      tangent.normalize();
      // Carry the previous frame forward so the tube never twists.
      sideways.addScaledVector(tangent, -sideways.dot(tangent)).normalize();
      across.crossVectors(tangent, sideways);
      frames[ring][0].copy(sideways);
      frames[ring][1].copy(across);
      frames[ring][2].copy(tangent);
      for (let side = 0; side < RADIAL; side++) {
        const angle = (side / RADIAL) * Math.PI * 2,
          i = (ring * RADIAL + side) * 3;
        out.copy(sideways).multiplyScalar(Math.cos(angle)).addScaledVector(across, Math.sin(angle));
        normals[i] = out.x;
        normals[i + 1] = out.y;
        normals[i + 2] = out.z;
        positions[i] = centers[ring].x + out.x * radius[ring];
        positions[i + 1] = centers[ring].y + out.y * radius[ring];
        positions[i + 2] = centers[ring].z + out.z * radius[ring];
      }
    }
    surface.attributes.position.array.set(positions);
    surface.attributes.normal.array.set(normals);
    surface.attributes.position.needsUpdate = surface.attributes.normal.needsUpdate = true;
    const blades = hair.attributes.position.array,
      bladeNormals = hair.attributes.normal.array;
    strands.forEach((strand, h) => {
      const [u, v, w] = frames[strand.ring];
      out.copy(u).multiplyScalar(Math.cos(strand.angle)).addScaledVector(v, Math.sin(strand.angle));
      root
        .lerpVectors(centers[strand.ring], centers[strand.ring + 1], strand.blend)
        .addScaledVector(out, radius[strand.ring] * 0.9);
      across.crossVectors(w, out).multiplyScalar(0.0065);
      const i = h * 9;
      root.clone().add(across).toArray(blades, i);
      root
        .clone()
        .sub(across)
        .toArray(blades, i + 3);
      root
        .addScaledVector(out, strand.length)
        .addScaledVector(w, strand.length * strand.lean)
        .toArray(blades, i + 6);
      for (let k = 0; k < 3; k++) out.toArray(bladeNormals, i + k * 3);
    });
    hair.attributes.position.needsUpdate = hair.attributes.normal.needsUpdate = true;
  }
  return { surface, hair, pose };
}

function abdomenForm(point, unit) {
  // Broad shoulders, sagging belly, tapering to the spinnerets.
  const back = -unit.z;
  const width = 1.04 - 0.34 * smooth((back + 0.1) / 1.1) - 0.12 * smooth((-back - 0.3) / 0.7);
  point.x *= width;
  point.y *= 1 - 0.3 * smooth((back - 0.1) / 0.9);
  if (unit.y > 0) {
    const shoulder = Math.exp(
      -(((Math.abs(unit.x) - 0.55) / 0.2) ** 2 + ((unit.z - 0.35) / 0.25) ** 2),
    );
    point.y += shoulder * 0.16;
  }
  const fold = Math.sin(unit.z * 13 + Math.abs(unit.x) * 3) * 0.012 * smooth((back + 0.2) / 0.8);
  point.multiplyScalar(1 + fold);
}
function abdomenPaint({ x, y, z }) {
  const across = Math.abs(x);
  const leaf = 0.42 + 0.16 * Math.sin(z * 9) - 0.18 * -z;
  const border = Math.exp(-(((across - leaf) / 0.09) ** 2)) * smooth((y + 0.1) / 0.4);
  const midline = Math.exp(-((across / 0.1) ** 2)) * smooth(y / 0.4);
  const flank =
    smooth(Math.sin(z * 12 + Math.abs(y) * 5) - 0.1) * smooth((0.7 - Math.abs(y)) / 0.3);
  const belly = smooth((-y - 0.45) / 0.35);
  return [clamp01(border * 0.95 + midline * 0.8 + flank * 0.9), clamp01(belly * 0.6 + 0.05), 0.3];
}
function carapaceForm(point, unit) {
  const front = smooth((unit.z - 0.1) / 0.7);
  point.x *= 1 - 0.36 * front;
  if (unit.y > 0) {
    point.y += 0.2 * front * (1 - unit.x * unit.x);
    // The central pit and radiating grooves where leg muscles attach.
    const pit = Math.exp(-((unit.x / 0.16) ** 2 + ((unit.z + 0.15) / 0.22) ** 2));
    const grooves = Math.cos(Math.atan2(unit.x, unit.z + 0.15) * 8) * 0.03;
    point.y -= pit * 0.22 + grooves * smooth(1 - unit.y * 0.6) * (1 - front);
  }
}
const carapacePaint = ({ x, y, z }) => [
  clamp01(smooth((Math.abs(x) - 0.62) / 0.2) * 0.8 * smooth((y + 0.2) / 0.3)),
  clamp01(0.12 + 0.4 * Math.exp(-((x / 0.3) ** 2)) + smooth((-y - 0.1) / 0.4) * 0.4 + z * 0.15),
  0.45,
];

export function createSpiderSkin(rig) {
  const coat = COATS[rig.index];
  const random = seeded(77);
  const shared = { damage: { value: 0 }, death: { value: 0 } };
  const skin = skinMaterial(coat, shared);
  const hairMaterial = new THREE.MeshStandardMaterial({
    color: coat.hair,
    roughness: 0.55,
    side: THREE.DoubleSide,
  });
  const glass = new THREE.MeshStandardMaterial({ color: '#050403', roughness: 0.05 });
  const fangMaterial = new THREE.MeshStandardMaterial({ color: '#1a0503', roughness: 0.12 });
  const add = (parent, geometry, material, shadow = true) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.castShadow = shadow;
    mesh.receiveShadow = shadow;
    mesh.frustumCulled = false;
    parent.add(mesh);
    return mesh;
  };
  const vector = (...values) => new THREE.Vector3(...values);
  const backward = vector(0, 0.05, -1);

  const pivot = vector(...WEB.pivot);
  const abdomen = blob({
    center: vector(0, 1.27, -1.95).sub(pivot),
    radii: vector(1.12, 0.84, 1.42),
    form: abdomenForm,
    paint: abdomenPaint,
    detail: [56, 38],
  });
  add(rig.abdomen, abdomen, skin);
  add(rig.abdomen, hairOn(abdomen, 3400, 0.15, random, backward), hairMaterial, false);
  // Spinnerets: the silk really leaves from the tip of this cluster.
  const outlet = vector(...AIR.outlet).sub(pivot);
  for (const [x, y, length] of [
    [0, 0, 0.36],
    [0.22, -0.04, 0.3],
    [-0.18, -0.06, 0.28],
    [0.1, 0.16, 0.24],
  ]) {
    const tube = createTube(2, [0.1, 0.035], { mark: () => [0.1, 0.55, 0.2] });
    const tip = outlet.clone().add(vector(x, y, x || y ? 0.05 : 0));
    tube.pose([tip.clone().add(vector(-x * 0.4, 0.12, length)), tip]);
    add(rig.abdomen, tube.surface, skin);
  }
  const carapace = blob({
    center: vector(0, 1.05, 0.58),
    radii: vector(0.84, 0.44, 1.04),
    form: carapaceForm,
    paint: carapacePaint,
  });
  add(rig.torso, carapace, skin);
  add(rig.torso, hairOn(carapace, 1100, 0.1, random, vector(0, 0.2, 1)), hairMaterial, false);
  const waist = createTube(3, [0.15, 0.1, 0.17], { mark: () => [0, 0.8, 0.4] });
  waist.pose([vector(0, 1.05, -0.25), vector(0, 1.08, -0.5), vector(0, 1.12, -0.75)]);
  add(rig.torso, waist.surface, skin);
  const eye = new THREE.SphereGeometry(1, 14, 10);
  for (const [x, y, z, size] of [
    [0.1, 1.4, 1.46, 0.085],
    [0.29, 1.34, 1.36, 0.062],
    [0.12, 1.53, 1.27, 0.07],
    [0.37, 1.42, 1.2, 0.058],
  ])
    for (const side of [-1, 1]) {
      const mesh = add(rig.torso, eye, glass, false);
      mesh.position.set(x * side, y, z);
      mesh.scale.setScalar(size);
    }

  for (const { jaw, fang, jawPivot, fangPivot } of rig.jaws) {
    const side = Math.sign(jawPivot[0]);
    const chelicera = blob({
      center: vector(0.21 * side, 0.82, 1.5).sub(vector(...jawPivot)),
      radii: vector(0.19, 0.34, 0.23),
      paint: ({ y }) => [0, 0.55 - y * 0.2, 0.55],
      detail: [20, 16],
    });
    add(jaw, chelicera, skin);
    add(jaw, hairOn(chelicera, 90, 0.12, random, vector(0, -0.6, 0.6)), hairMaterial, false);
    const base = vector(...fangPivot);
    const curve = [
      base.clone().add(vector(0, 0.05, -0.04)),
      vector(0.25 * side, 0.5, 1.68),
      vector(0.17 * side, 0.45, 1.75),
      vector(BITE.tip[0] * -side, BITE.tip[1], BITE.tip[2]),
    ].map((point) => point.sub(base));
    const blade = createTube(4, [0.075, 0.062, 0.04, 0.004], { mark: () => [0, 1, 1] });
    blade.pose(curve);
    add(fang, blade.surface, fangMaterial);
  }
  for (const { side, group, pivot: base } of rig.palps) {
    const s = side === 'L' ? -1 : 1;
    const path = [
      [0.4, 0.83, 1.36],
      [0.47, 0.82, 1.54],
      [0.6, 0.86, 1.78],
      [0.7, 0.82, 1.98],
      [0.67, 0.66, 2.12],
      [0.61, 0.52, 2.26],
    ].map(([x, y, z]) => vector(x * s, y, z).sub(base));
    const palp = createTube(6, [0.09, 0.085, 0.085, 0.08, 0.085, 0.03], {
      hairs: 60,
      hairLength: 0.11,
      random,
      mark: (at, t) => [t > 0.55 ? 0.5 : 0.1, t < 0.2 ? 0.8 : 0.2, 0.25],
    });
    palp.pose(path);
    add(group, palp.surface, skin);
    add(group, palp.hair, hairMaterial, false);
  }
  const legs = rig.legs.map((leg) => {
    const size = FRONT_LEG[leg.number];
    const tube = createTube(
      8,
      LEG_RADII.map((value) => value * size),
      {
        hairs: 260,
        hairLength: 0.13,
        random,
        // Banded legs: pale mid-shaft, sooty joints.
        mark: (at, t) => [
          at > 2 && t > 0.3 && t < 0.72 ? 0.85 : 0.08,
          t < 0.16 || t > 0.86 || at > 6.4 ? 0.85 : 0.16,
          0.18,
        ],
      },
    );
    add(rig.inverted, tube.surface, skin);
    add(rig.inverted, tube.hair, hairMaterial, false);
    return { leg, tube };
  });
  return {
    update(fighter) {
      for (const { leg, tube } of legs) tube.pose(leg.points);
      shared.damage.value = fighter ? 1 - fighter.hp / 100 : 0;
    },
    setDeath: (value) => (shared.death.value = value),
  };
}
