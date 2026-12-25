import * as THREE from 'three';
import { weather } from './surface.js';

const FLOOR = -2.505;
const WALL_Z = -7;
function canvasTexture(width, height, draw) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  draw(canvas.getContext('2d'), width, height);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}
const PAINT_FONT =
  '"Impact", "Haettenschweiler", "Bahnschrift Condensed", "Roboto Condensed", sans-serif';

// Hand-lettered enamel, brushed over the blocks like any barangay wall notice.
function lettering(lines) {
  const width = 2048,
    height = lines.length > 1 ? 1500 : 460;
  return canvasTexture(width, height, (context) => {
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    const row = height / lines.length;
    lines.forEach((line, i) => {
      let size = row * 0.98;
      context.font = `${size}px ${PAINT_FONT}`;
      size *= Math.min(1, (width * 0.96) / context.measureText(line).width);
      context.font = `${size}px ${PAINT_FONT}`;
      const stretch = Math.min(1.35, (width * 0.96) / context.measureText(line).width);
      context.save();
      context.translate(width / 2, row * (i + 0.53));
      context.rotate(i % 2 ? 0.006 : -0.008);
      context.scale(stretch, 1);
      context.fillStyle = '#ffffff';
      context.fillText(line, 0, 0);
      context.restore();
    });
  });
}
function paint(texture, color) {
  const material = new THREE.MeshStandardMaterial({
    map: texture,
    color,
    transparent: true,
    roughness: 0.5,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -4,
  });
  const strength = { value: 1 };
  weather(material, {
    key: 'wall-paint',
    space: 'world',
    uniforms: { uStrength: strength },
    header: 'uniform float uStrength;',
    // Paint survives on the raised grain and has flaked out of the joints.
    code: /* glsl */ `
      float flake = fbm(vRest * vec3(1.5, 1.5, 1.0)) * 0.65 + fbm(vRest * 7.0) * 0.45;
      float runs = fbm(vec3(vRest.x * 5.0, vRest.y * 0.45, 3.0));
      diffuseColor.a *= smoothstep(0.3, 0.46, flake) * uStrength;
      diffuseColor.rgb *= 0.55 + 0.7 * runs;
      normal = bumped(normal, flake * 0.05);
    `,
  });
  return { material, strength };
}
function concreteWall() {
  const soft = { value: 0 };
  const material = weather(new THREE.MeshStandardMaterial({ color: '#6c6e68', roughness: 0.95 }), {
    key: 'block-wall',
    space: 'world',
    uniforms: { uSoft: soft },
    header: 'uniform float uSoft;',
    code: /* glsl */ `
      vec2 cell = vec2(vRest.x / 2.6, vRest.y / 1.3);
      cell.x += step(1.0, mod(cell.y, 2.0)) * 0.5;
      vec2 inBlock = abs(fract(cell) - 0.5);
      float focus = 1.0 - uSoft;
      float joint = smoothstep(0.5 - mix(0.035, 0.2, uSoft), 0.5, inBlock.x) ;
      joint = max(joint, smoothstep(0.5 - mix(0.065, 0.3, uSoft), 0.5, inBlock.y));
      float grime = fbm(vRest * 0.42);
      float grit = mix(0.5, fbm(vRest * 5.0), focus);
      float leaks = smoothstep(0.5, 0.8, fbm(vec3(vRest.x * 1.1, vRest.y * 0.12, 1.0)));
      vec3 tone = diffuseColor.rgb * (0.3 + grime * 0.85) * (0.6 + grit * 0.75);
      tone = mix(tone, tone * vec3(0.32, 0.36, 0.28), leaks * 0.85);
      tone *= 1.0 - joint * 0.4;
      float split = abs(fbm(vRest * vec3(0.5, 0.32, 1.0) + 5.0) * 2.0 - 1.0);
      tone *= 1.0 - (1.0 - smoothstep(0.0, 0.03, split)) * 0.7 * focus;
      float rising = smoothstep(2.2, -2.6, vRest.y + grime * 2.0);
      tone = mix(tone, tone * vec3(0.26, 0.31, 0.22), rising);
      diffuseColor.rgb = tone * mix(1.0, 0.42, uSoft);
      normal = bumped(normal, (grit * 0.05 + grime * 0.12 - joint * 0.05) * focus);
    `,
  });
  return { material, soft };
}
const wetFloor = () =>
  weather(new THREE.MeshStandardMaterial({ color: '#46433d', roughness: 0.85 }), {
    key: 'wet-floor',
    space: 'world',
    code: /* glsl */ `
      vec3 p = vRest * vec3(1.0, 1.0, 1.0);
      float broad = fbm(p * 0.55), grain = fbm(p * 6.0), pits = noise3(p * 23.0);
      float ridge = abs(fbm(p * 0.8 + 9.0) * 2.0 - 1.0);
      float crack = 1.0 - smoothstep(0.004, 0.05, ridge);
      float nearLens = smoothstep(0.8, 5.0, vRest.z);
      float water = (1.0 - nearLens) * smoothstep(0.5, 0.6, fbm(p * vec3(0.34, 1.0, 0.6) + 31.0) + (0.5 - grain) * 0.05);
      vec3 tone = diffuseColor.rgb * (0.35 + broad * 0.7) * (0.55 + grain * 0.8);
      tone *= 0.85 + 0.3 * step(0.35, pits);
      tone *= 1.0 - crack * 0.65;
      diffuseColor.rgb = mix(tone, tone * 0.3, water) * (1.0 - nearLens * 0.8);
      roughnessFactor = mix(0.6 + grain * 0.4, 0.045, water);
      normal = normalize(mix(bumped(normal, grain * 0.03 + pits * 0.009 - crack * 0.05), normal, water * 0.94));
    `,
  });
const rust = (color) =>
  weather(new THREE.MeshStandardMaterial({ color, metalness: 0.75, roughness: 0.4 }), {
    key: 'rusted-metal',
    code: /* glsl */ `
      float eaten = smoothstep(0.3, 0.72, fbm(vRest * 6.0) * 0.8 + noise3(vRest * 34.0) * 0.2);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.12, 0.04, 0.014) * (0.5 + fbm(vRest * 20.0)), eaten);
      metalnessFactor *= 1.0 - eaten;
      roughnessFactor = mix(roughnessFactor, 0.95, eaten);
      normal = bumped(normal, eaten * 0.004);
    `,
  });

function bottleCap() {
  const profile = [
    [0, 0.2],
    [0.36, 0.2],
    [0.43, 0.17],
    [0.47, 0.1],
    [0.52, 0],
  ].map(([x, y]) => new THREE.Vector2(x, y));
  const geometry = new THREE.LatheGeometry(profile, 84);
  const { position } = geometry.attributes;
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i),
      z = position.getZ(i),
      skirt = Math.max(0, 1 - position.getY(i) / 0.17);
    const crimp = 1 + Math.cos(Math.atan2(z, x) * 21) * 0.045 * skirt;
    position.setX(i, x * crimp);
    position.setZ(i, z * crimp);
  }
  geometry.computeVertexNormals();
  return geometry;
}
// What gets dropped around a derby. At this scale a bottle cap is as wide as a fighter.
function litter(den) {
  const place = (mesh, x, z, y = 0, turn = 0, tip = 0) => {
    mesh.position.set(x, FLOOR + y, z);
    mesh.rotation.set(tip, turn, 0);
    mesh.castShadow = mesh.receiveShadow = true;
    den.add(mesh);
    return mesh;
  };
  const cap = bottleCap();
  place(new THREE.Mesh(cap, rust('#9d3a22')), -2.6, -1.5, 0, 0.4);
  place(new THREE.Mesh(cap, rust('#8a8f86')), 5.3, -0.9, 0.2, 2, Math.PI);
  place(new THREE.Mesh(cap, rust('#8a8f86')), -8.4, -1.9, 0.12, 1, 0.5);
  place(new THREE.Mesh(cap, rust('#3f5d57')), 10.6, -2.2, 0, 3);
  const coin = new THREE.CylinderGeometry(0.5, 0.5, 0.07, 48);
  place(new THREE.Mesh(coin, rust('#a88a4c')), 1.7, -1.9, 0.035);
  place(new THREE.Mesh(coin, rust('#9a9a94')), 2.35, -2.25, 0.09, 0, 0.13);
  place(new THREE.Mesh(coin, rust('#a88a4c')), -5.9, -0.7, 0.035);
  // Spiders are carried to a derby in matchboxes.
  const label = canvasTexture(512, 300, (context, width, height) => {
    context.fillStyle = '#8f2a1b';
    context.fillRect(0, 0, width, height);
    context.fillStyle = '#d9b45c';
    context.fillRect(26, 26, width - 52, height - 52);
    context.fillStyle = '#5d160e';
    context.textAlign = 'center';
    context.font = `120px ${PAINT_FONT}`;
    context.fillText('GAGAMBA', width / 2, 170, 420);
    context.font = `38px ${PAINT_FONT}`;
    context.fillText('POSPORO  40 PIRASO', width / 2, 230, 400);
  });
  const worn = (material) =>
    weather(material, {
      key: 'card',
      code: /* glsl */ `
        float scuff = smoothstep(0.5, 0.95, fbm(vRest * 3.0) * 0.8 + noise3(vRest * 18.0) * 0.35);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.34, 0.27, 0.18), scuff) * (0.5 + fbm(vRest * 2.0) * 0.7);
        normal = bumped(normal, scuff * 0.004);
      `,
    });
  const card = worn(new THREE.MeshStandardMaterial({ color: '#6b4d30', roughness: 0.95 }));
  const face = worn(new THREE.MeshStandardMaterial({ map: label, roughness: 0.85 }));
  const striker = worn(new THREE.MeshStandardMaterial({ color: '#24130e', roughness: 1 }));
  const sleeve = new THREE.BoxGeometry(2.1, 0.55, 1.25);
  const sides = [card, card, face, card, striker, striker];
  place(new THREE.Mesh(sleeve, sides), -4.4, -2.9, 0.28, 0.5);
  const upright = place(new THREE.Mesh(sleeve, sides), 7.6, -2.7, 0.63, -0.35, Math.PI / 2);
  upright.rotation.z = 0.02;
  const stick = new THREE.BoxGeometry(1.7, 0.08, 0.08);
  const head = new THREE.SphereGeometry(0.085, 10, 8).scale(1.4, 1, 1);
  const pine = worn(new THREE.MeshStandardMaterial({ color: '#b08a55', roughness: 0.9 }));
  const burnt = new THREE.MeshStandardMaterial({ color: '#0c0908', roughness: 1 });
  for (const [x, z, turn] of [
    [-3.2, -1.1, 0.7],
    [-0.4, -2.6, -0.3],
    [3.6, -1.5, 2.3],
    [8.8, -1.1, 0.2],
    [-7.1, -2.6, 1.9],
  ]) {
    const match = place(new THREE.Mesh(stick, pine), x, z, 0.045, turn);
    const tip = new THREE.Mesh(head, burnt);
    tip.position.x = 0.86;
    match.add(tip);
  }
  const butt = new THREE.CylinderGeometry(0.17, 0.17, 1.1, 18);
  const paper = worn(new THREE.MeshStandardMaterial({ color: '#b8ad98', roughness: 0.95 }));
  const filter = worn(new THREE.MeshStandardMaterial({ color: '#a4652f', roughness: 0.95 }));
  for (const [x, z, turn] of [
    [0.6, -1.0, 0.5],
    [-9.6, -1.0, 2.2],
    [6.4, -2.0, -0.7],
  ]) {
    const end = place(new THREE.Mesh(butt, filter), x, z, 0.16, turn);
    end.rotation.set(Math.PI / 2, 0, turn);
    const ash = new THREE.Mesh(new THREE.CylinderGeometry(0.165, 0.14, 0.5, 18), paper);
    ash.position.y = 0.78;
    end.add(ash);
  }
  const gravel = new THREE.IcosahedronGeometry(0.1, 1);
  const { position } = gravel.attributes;
  for (let i = 0; i < position.count; i++) {
    const k = 0.75 + 0.35 * Math.abs(Math.sin(position.getX(i) * 91 + position.getY(i) * 57));
    position.setXYZ(i, position.getX(i) * k, position.getY(i) * k, position.getZ(i) * k);
  }
  gravel.computeVertexNormals();
  const stones = new THREE.InstancedMesh(
    gravel,
    new THREE.MeshStandardMaterial({ color: '#4c463d', roughness: 0.95 }),
    240,
  );
  const pose = new THREE.Object3D();
  for (let i = 0; i < stones.count; i++) {
    const r = (k) => Math.abs(Math.sin(i * 12.9898 + k * 78.233) * 43758.5453) % 1;
    pose.position.set(-17 + r(1) * 34, FLOOR + 0.02, -5.5 + r(2) * 6.2);
    pose.rotation.set(r(3) * 6, r(4) * 6, r(5) * 6);
    pose.scale.setScalar(0.18 + r(6) ** 4 * 1.5);
    pose.updateMatrix();
    stones.setMatrixAt(i, pose.matrix);
  }
  stones.castShadow = stones.receiveShadow = true;
  den.add(stones);
}
function motes(scene) {
  const count = 170;
  const seeds = Array.from({ length: count }, () => [
    Math.random() * 26 - 13,
    Math.random() * 9 - 2,
    Math.random() * 7 - 4,
    Math.random() * 6,
  ]);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
  const texture = canvasTexture(16, 16, (context) => {
    const glow = context.createRadialGradient(8, 8, 0, 8, 8, 8);
    glow.addColorStop(0, '#ffffffff');
    glow.addColorStop(1, '#ffffff00');
    context.fillStyle = glow;
    context.fillRect(0, 0, 16, 16);
  });
  const points = new THREE.Points(
    geometry,
    new THREE.PointsMaterial({
      map: texture,
      color: '#ffc98a',
      size: 0.045,
      transparent: true,
      opacity: 0.5,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  );
  points.frustumCulled = false;
  scene.add(points);
  return (time) => {
    const { position } = geometry.attributes;
    seeds.forEach(([x, y, z, phase], i) =>
      position.setXYZ(
        i,
        x + Math.sin(time * 0.13 + phase) * 0.8,
        y + Math.sin(time * 0.09 + phase * 2) * 0.5,
        z + Math.cos(time * 0.11 + phase) * 0.5,
      ),
    );
    position.needsUpdate = true;
  };
}
// Reflections for wet floor, eyes and fangs: one hot bulb, one dead-green tube.
function reflections(renderer) {
  const room = new THREE.Scene();
  room.background = new THREE.Color('#0b0b0a');
  const light = (color, strength, position, size) => {
    const mesh = new THREE.Mesh(
      new THREE.BoxGeometry(...size),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(strength) }),
    );
    mesh.position.set(...position);
    room.add(mesh);
  };
  light('#ffb066', 26, [-2, 6, -5], [1.6, 1.6, 1.6]);
  light('#9fd8b4', 5, [8, 4, 3], [0.4, 0.4, 7]);
  light('#6b4a30', 1.4, [-9, 0, 4], [1, 5, 8]);
  const generator = new THREE.PMREMGenerator(renderer);
  const { texture } = generator.fromScene(room, 0.03);
  generator.dispose();
  return texture;
}

export function createDen(scene, renderer, { low = false } = {}) {
  scene.background = new THREE.Color('#080706');
  scene.fog = new THREE.Fog('#0b0908', 14, 40);
  scene.environment = reflections(renderer);
  scene.environmentIntensity = 0.75;
  const den = new THREE.Group();
  scene.add(den);

  const wall = concreteWall();
  const back = new THREE.Mesh(new THREE.PlaneGeometry(120, 60), wall.material);
  back.position.set(0, 20, WALL_Z);
  den.add(back);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(120, 30), wetFloor());
  floor.rotation.x = -Math.PI / 2;
  floor.position.set(0, FLOOR, 7.9);
  floor.receiveShadow = true;
  den.add(floor);
  const titles = [['DAMANG DAMANG'], ['DAMANG', 'DAMANG']].map((lines) => {
    const { material, strength } = paint(lettering(lines), '#a63a1f');
    const aspect = lines.length > 1 ? 2048 / 1500 : 2048 / 460;
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1 / aspect), material);
    mesh.position.z = WALL_Z + 0.02;
    den.add(mesh);
    return { mesh, strength, aspect };
  });
  litter(den);

  // The bulb hangs behind the stick, so hair, legs and silk are lit from behind.
  const bulb = new THREE.Group();
  const cable = new THREE.Mesh(
    new THREE.CylinderGeometry(0.03, 0.03, 24, 6),
    new THREE.MeshStandardMaterial({ color: '#0a0807' }),
  );
  cable.position.y = 12.7;
  const glassBulb = new THREE.Mesh(
    new THREE.SphereGeometry(0.42, 20, 16),
    new THREE.MeshBasicMaterial({
      color: new THREE.Color('#ffc27a').multiplyScalar(3.2),
      fog: false,
    }),
  );
  bulb.add(cable, glassBulb);
  bulb.position.set(-2.2, 7.6, -3.4);
  den.add(bulb);
  const lamp = new THREE.SpotLight('#ffb981', 6.5, 0, 1.32, 0.55, 0);
  lamp.position.copy(bulb.position);
  lamp.target.position.set(0, -2.5, 0.6);
  lamp.castShadow = !low;
  lamp.shadow.mapSize.set(2048, 2048);
  lamp.shadow.camera.near = 1;
  lamp.shadow.camera.far = 30;
  lamp.shadow.bias = -0.0006;
  lamp.shadow.normalBias = 0.012;
  lamp.shadow.radius = 5;
  // Spill reaches the wall and the fighters' near side.
  const spill = new THREE.PointLight('#f0a86c', 20, 26, 1.5);
  spill.position.set(-1.5, 4.6, -4.4);
  const key = new THREE.DirectionalLight('#ffcf9f', 2.5);
  key.position.set(-6, 5, 9);
  const tube = new THREE.DirectionalLight('#93b8a4', 0.8);
  tube.position.set(9, 3, 3);
  den.add(
    lamp,
    lamp.target,
    spill,
    key,
    tube,
    new THREE.HemisphereLight('#3c4a46', '#1c120b', 0.9),
  );
  const drift = motes(scene);
  let jolt = 0,
    presence = 0,
    follow = 0;
  return {
    // Heavy hits set the lamp swinging, which drags every shadow with it.
    startle: (amount) => (jolt = Math.max(jolt, amount)),
    // Menu: the painted wall is the title. Fight: it sinks back out of focus.
    update({ time, delta, menu, view, still }) {
      const settle = 1 - Math.exp(-3 * delta);
      presence += ((menu ? 0 : 1) - presence) * (delta ? settle : 1);
      jolt *= Math.exp(-1.4 * delta);
      const sway = still
        ? 0
        : Math.sin(time * 0.7) * 0.05 +
          Math.sin(time * 1.13) * 0.02 +
          Math.sin(time * 5) * jolt * 0.22;
      // Whoever holds the lamp follows the fight, so nobody is lost in the dark.
      follow += (view.x - follow) * (delta ? 1 - Math.exp(-2.2 * delta) : 1);
      bulb.position.x = follow - 1.6 + sway * 3;
      lamp.target.position.x = follow;
      spill.position.x = follow - 1.2;
      // Wide views put the fighters far from the bulb, so open the lamp up.
      const reach = 1 + Math.min(1, Math.max(0, view.width - 6) / 9) * 0.75;
      const flicker = still
        ? 1
        : 1 - Math.max(0, Math.sin(time * 2.1) * Math.sin(time * 7.3) - 0.86) * 2.2;
      lamp.position.copy(bulb.position);
      lamp.intensity = 6.5 * flicker * reach;
      spill.intensity = 20 * flicker * reach;
      key.intensity = 2.5 * reach;
      wall.soft.value = presence;
      const narrow = view.width < view.height;
      titles.forEach(({ mesh, strength, aspect }, i) => {
        // The name belongs to the menu; it is gone before the first exchange.
        strength.value = Math.max(0, 1 - presence * 1.7);
        mesh.visible = (i === 1) === narrow && strength.value > 0;
        // Fill the wall that the menu camera can see, whatever the screen shape.
        const depth = 1 - WALL_Z / view.distance;
        const width = view.width * depth * (narrow ? 0.9 : 0.84);
        const size = menu ? width : mesh.scale.x;
        mesh.scale.set(size, size, 1);
        if (menu) {
          const top = view.y + (view.height / 2) * depth;
          mesh.position.set(
            view.x + Math.tan(view.yaw) * WALL_Z,
            top - size / aspect / 2 - view.height * depth * (narrow ? 0.045 : 0.1),
            mesh.position.z,
          );
        }
      });
      if (!still) drift(time);
    },
  };
}
