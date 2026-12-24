import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// Late-afternoon barangay street. Static props merge into two meshes (lit and
// self-lit), so scenery can be detailed without a draw call for every box.
const FOG = '#5a4a63';
const box = new THREE.BoxGeometry(1, 1, 1);
const matrix = new THREE.Matrix4();
const rotation = new THREE.Quaternion();
const euler = new THREE.Euler();

function createBatch() {
  const parts = [];
  return {
    add(geometry, color, position, scale = [1, 1, 1], angles = [0, 0, 0]) {
      const part = geometry.index ? geometry.toNonIndexed() : geometry.clone();
      part.deleteAttribute('uv');
      rotation.setFromEuler(euler.set(...angles));
      matrix.compose(new THREE.Vector3(...position), rotation, new THREE.Vector3(...scale));
      part.applyMatrix4(matrix);
      const { r, g, b } = new THREE.Color(color);
      const colors = new Float32Array(part.attributes.position.count * 3);
      for (let i = 0; i < colors.length; i += 3) colors.set([r, g, b], i);
      part.setAttribute('color', new THREE.BufferAttribute(colors, 3));
      parts.push(part);
    },
    build(material) {
      const mesh = new THREE.Mesh(mergeGeometries(parts), material);
      for (const part of parts) part.dispose();
      return mesh;
    },
  };
}
function canvasTexture(width, height, draw) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  draw(canvas.getContext('2d'), width, height);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}
function plane(parent, texture, position, width, height, options = {}) {
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(width, height),
    new THREE.MeshBasicMaterial({ map: texture, fog: false, toneMapped: false, ...options }),
  );
  mesh.position.set(...position);
  parent.add(mesh);
  return mesh;
}
function sky(parent) {
  const texture = canvasTexture(1024, 1024, (context, width, height) => {
    const gradient = context.createLinearGradient(0, 0, 0, height);
    for (const [stop, color] of [
      [0, '#1d2347'],
      [0.45, '#373562'],
      [0.7, '#5f4672'],
      [0.8, '#965a74'],
      [0.88, '#d8806a'],
      [1, '#f6b87c'],
    ])
      gradient.addColorStop(stop, color);
    context.fillStyle = gradient;
    context.fillRect(0, 0, width, height);
    const sun = context.createRadialGradient(330, 890, 0, 330, 890, 250);
    sun.addColorStop(0, '#fff0c8ee');
    sun.addColorStop(0.12, '#ffd79499');
    sun.addColorStop(1, '#ffb46a00');
    context.fillStyle = sun;
    context.fillRect(0, 0, width, height);
    // Long, thin cloud bands lit from below.
    for (let i = 0; i < 26; i++) {
      const x = (i * 197) % width,
        y = 420 + ((i * 83) % 390),
        length = 90 + ((i * 61) % 190);
      context.fillStyle = i % 3 ? '#ffc79a24' : '#6b476f3a';
      context.beginPath();
      context.ellipse(x, y, length, 5 + (i % 5) * 2, 0, 0, Math.PI * 2);
      context.fill();
    }
  });
  plane(parent, texture, [0, 11, -45], 100, 30);
}
function hills(parent) {
  for (const [z, color, base, amount, offset] of [
    [-34, '#7a5470', 1.6, 1.5, 0],
    [-30, '#573f60', 0.5, 1.2, 2.4],
  ]) {
    const shape = new THREE.Shape().moveTo(-50, -6);
    for (let x = -50; x <= 50; x += 2)
      shape.lineTo(
        x,
        base + Math.sin(x * 0.17 + offset) * amount + Math.sin(x * 0.43 + offset) * amount * 0.35,
      );
    shape.lineTo(50, -6);
    const mesh = new THREE.Mesh(
      new THREE.ShapeGeometry(shape),
      new THREE.MeshBasicMaterial({ color, fog: false }),
    );
    mesh.position.z = z;
    parent.add(mesh);
  }
}
function palm(batch, x, height, z, lean) {
  const color = '#544468';
  const rise = (height + 2.4) / 8;
  for (let i = 0; i < 8; i++) {
    const from = lean * (i / 8) ** 2,
      to = lean * ((i + 1) / 8) ** 2;
    batch.add(
      box,
      color,
      [x + (from + to) / 2, -2.4 + rise * (i + 0.5), z],
      [0.2 - i * 0.012, Math.hypot(rise, to - from) + 0.03, 0.1],
      [0, 0, -Math.atan2(to - from, rise)],
    );
  }
  for (let i = 0; i < 9; i++) {
    const angle = -0.5 + (i / 8) * (Math.PI + 1);
    // Three drooping links per frond read as a palm at silhouette scale.
    let px = x + lean,
      py = height,
      bend = angle;
    for (let link = 0; link < 3; link++) {
      const length = 0.85 - link * 0.12;
      const dx = Math.cos(bend) * length,
        dy = Math.sin(bend) * length;
      batch.add(
        box,
        color,
        [px + dx / 2, py + dy / 2, z],
        [length * 1.08, 0.2 - link * 0.05, 0.03],
        [0, 0, bend],
      );
      px += dx;
      py += dy;
      bend += (Math.cos(angle) >= 0 ? -1 : 1) * 0.5;
    }
  }
}
function house(lit, glow, { x, width, height, z, wall, trim, roof, windows, door }) {
  const base = -2.3;
  lit.add(box, wall, [x, base + height / 2, z], [width, height, 1.8]);
  lit.add(box, trim, [x, base + 0.55, z + 0.93], [width, 1.1, 0.05]);
  lit.add(box, trim, [x, base + 1.14, z + 0.95], [width, 0.07, 0.08]);
  lit.add(box, roof, [x, base + height + 0.12, z + 0.35], [width + 0.7, 0.2, 2.9], [0.1, 0, 0]);
  // Corrugated ribs along the roof edge.
  for (let rib = -width / 2; rib <= width / 2; rib += 0.34)
    lit.add(box, trim, [x + rib, base + height + 0.13, z + 1.82], [0.07, 0.16, 0.06]);
  for (const [offset, y, w, h, warm] of windows) {
    (warm ? glow : lit).add(
      box,
      warm ? '#e39a4c' : '#3b4a5c',
      [x + offset, y, z + 0.93],
      [w, h, 0.05],
    );
    lit.add(box, trim, [x + offset, y + h / 2 + 0.07, z + 1], [w + 0.3, 0.12, 0.2]);
    lit.add(box, trim, [x + offset, y - h / 2 - 0.05, z + 1], [w + 0.22, 0.09, 0.2]);
    for (let bar = 0; bar <= 5; bar++)
      lit.add(box, '#4a3f4c', [x + offset - w / 2 + (w * bar) / 5, y, z + 1], [0.04, h, 0.04]);
  }
  if (door !== undefined) {
    lit.add(box, '#54402f', [x + door, base + 1.15, z + 0.95], [1.15, 2.3, 0.06]);
    lit.add(box, trim, [x + door, base + 2.36, z + 0.98], [1.35, 0.12, 0.14]);
    lit.add(box, '#d8b36a', [x + door + 0.4, base + 1.1, z + 1], [0.07, 0.07, 0.06]);
  }
}
function store(lit, glow, street) {
  const x = 4.5,
    z = -6.4;
  const goods = ['#d06a4a', '#e0b552', '#6fa58c', '#c9d0b8', '#5d84a8', '#c0547a'];
  glow.add(box, '#b87a40', [x, -0.35, z - 0.35], [4.6, 2.1, 0.05]);
  for (const y of [-0.6, -0.02]) {
    lit.add(box, '#6b4a30', [x, y - 0.27, z - 0.2], [4.6, 0.07, 0.3]);
    for (let i = 0; i < 17; i++)
      lit.add(
        box,
        goods[(i * 5 + (y > -0.3 ? 2 : 0)) % goods.length],
        [x - 2.1 + i * 0.262, y - 0.05 - (i % 3) * 0.03, z - 0.16],
        [0.17, 0.4 - (i % 3) * 0.06, 0.16],
      );
  }
  // Hanging sachet strips, counter, posts and a striped awning.
  for (let i = 0; i < 11; i++)
    for (let packet = 0; packet < 2; packet++)
      lit.add(
        box,
        goods[(i + packet) % goods.length],
        [x - 2.05 + i * 0.41, 0.52 - packet * 0.17, z + 0.12],
        [0.13, 0.14, 0.02],
      );
  lit.add(box, '#8a6a48', [x, -1.2, z + 0.15], [4.9, 0.14, 0.85]);
  lit.add(box, '#4d6f69', [x, -1.8, z + 0.1], [4.7, 1.1, 0.4]);
  for (let i = 0; i < 9; i++)
    lit.add(box, '#5f857d', [x - 2.2 + i * 0.55, -1.8, z + 0.32], [0.05, 1, 0.04]);
  for (const side of [-2.45, 2.45])
    lit.add(box, '#5b4433', [x + side, -0.8, z + 0.55], [0.12, 3.2, 0.12]);
  for (let i = 0; i < 10; i++) {
    const color = i % 2 ? '#e6d8b4' : '#b9483a';
    lit.add(box, color, [x - 2.48 + i * 0.551, 0.9, z + 0.75], [0.551, 0.07, 1.5], [0.28, 0, 0]);
    lit.add(box, color, [x - 2.48 + i * 0.551, 0.6, z + 1.48], [0.551, 0.2, 0.04]);
  }
  const sign = canvasTexture(1024, 224, (context, width, height) => {
    context.fillStyle = '#e8d6a2';
    context.fillRect(0, 0, width, height);
    context.fillStyle = '#b9483a';
    context.fillRect(0, 0, width, 16);
    context.fillRect(0, height - 16, width, 16);
    context.textAlign = 'center';
    context.fillStyle = '#254b48';
    context.font = '800 98px "Trebuchet MS", sans-serif';
    context.fillText('Tindahan ni Nena', width / 2, 122, 960);
    context.font = '600 36px "Trebuchet MS", sans-serif';
    context.fillText('BIGAS  •  MERYENDA  •  PALAMIG', width / 2, 178, 900);
  });
  plane(street, sign, [x, 1.42, z + 0.6], 4.1, 0.9, { color: '#c9b8b0' });
  const pool = canvasTexture(256, 128, (context) => {
    context.setTransform(1, 0, 0, 0.5, 0, 0);
    const gradient = context.createRadialGradient(128, 128, 0, 128, 128, 128);
    gradient.addColorStop(0, '#ffb45a90');
    gradient.addColorStop(1, '#ffb45a00');
    context.fillStyle = gradient;
    context.fillRect(0, 0, 256, 256);
  });
  const additive = { transparent: true, blending: THREE.AdditiveBlending, depthWrite: false };
  plane(street, pool, [x, -2.35, -4.2], 9, 7, additive).rotation.x = -Math.PI / 2;
  plane(street, pool, [x, -0.1, -5.2], 8.5, 6, { ...additive, opacity: 0.4 });
}
function strands(street, glow) {
  const flagColors = ['#e2574c', '#f0b64a', '#4fa89a', '#e9e0c6', '#5b7fc4', '#d9709a'];
  const flags = [];
  const wire = [];
  const strand = ([x0, y0], [x1, y1], sag, z, visit) => {
    const count = Math.round((x1 - x0) / 0.5);
    let previous = null;
    for (let i = 0; i <= count; i++) {
      const t = i / count;
      const point = [x0 + (x1 - x0) * t, y0 + (y1 - y0) * t - Math.sin(Math.PI * t) * sag, z];
      if (previous) wire.push(...previous, ...point);
      previous = point;
      visit?.(point, i);
    }
  };
  // Banderitas: fiesta bunting between the posts.
  for (const [a, b, sag, z] of [
    [[-30, 5.6], [-12.6, 6.4], 1.2, -6.6],
    [[-12.6, 6.4], [0.6, 6.0], 1.4, -6.2],
    [[0.6, 6.0], [13.6, 6.4], 1.3, -6.4],
    [[13.6, 6.4], [30, 5.6], 1.2, -6.6],
    [[-12.6, 5.2], [13.6, 5.4], 1.0, -7.0],
  ])
    strand(a, b, sag, z, (point, i) => flags.push({ point, i }));
  for (const [a, b, z] of [
    [[-12.6, 4.4], [2, 4.0], -5.6],
    [[2, 4.0], [13.6, 4.5], -5.6],
  ])
    strand(a, b, 0.55, z, ([x, y], i) => {
      if (i % 3 === 1) glow.add(new THREE.IcosahedronGeometry(0.06, 1), '#ffd68a', [x, y - 0.1, z]);
    });
  for (let i = 0; i < 3; i++) strand([-32, 7.4 + i * 0.3], [32, 7.2 + i * 0.3], 1.1, -8);
  const wires = new THREE.BufferGeometry();
  wires.setAttribute('position', new THREE.Float32BufferAttribute(wire, 3));
  street.add(new THREE.LineSegments(wires, new THREE.LineBasicMaterial({ color: '#2e2740' })));

  const triangle = new THREE.BufferGeometry();
  triangle.setAttribute(
    'position',
    new THREE.Float32BufferAttribute([-0.19, 0, 0, 0, -0.42, 0, 0.19, 0, 0], 3),
  );
  const mesh = new THREE.InstancedMesh(
    triangle,
    new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }),
    flags.length,
  );
  const color = new THREE.Color();
  flags.forEach(({ i }, index) =>
    mesh.setColorAt(index, color.set(flagColors[i % flagColors.length]).multiplyScalar(0.8)),
  );
  const pose = new THREE.Object3D();
  const sway = (time) => {
    flags.forEach(({ point, i }, index) => {
      pose.position.set(...point);
      pose.rotation.set(
        Math.sin(time * 1.7 + i * 0.55) * 0.35,
        Math.sin(time * 1.1 + i * 0.8) * 0.4,
        Math.sin(time * 1.3 + i * 0.4) * 0.1,
      );
      pose.updateMatrix();
      mesh.setMatrixAt(index, pose.matrix);
    });
    mesh.instanceMatrix.needsUpdate = true;
  };
  sway(0);
  mesh.frustumCulled = false;
  street.add(mesh);
  return sway;
}
function lights(scene) {
  scene.add(new THREE.HemisphereLight('#b9b4e6', '#6b4a3c', 1.5));
  const sun = new THREE.DirectionalLight('#ffc283', 3.4);
  sun.position.set(-7, 9, 9);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  Object.assign(sun.shadow.camera, {
    left: -17,
    right: 17,
    top: 9,
    bottom: -9,
    near: 0.1,
    far: 40,
  });
  sun.shadow.normalBias = 0.035;
  scene.add(sun);
  // Cool light from behind separates legs and abdomen from the warm street.
  const back = new THREE.DirectionalLight('#8fb4ff', 1.8);
  back.position.set(6, 5, -9);
  scene.add(back);
}
function ground(lit) {
  lit.add(box, '#6f6372', [0, -2.6, -2], [90, 0.2, 34]);
  lit.add(box, '#7d7079', [0, -2.48, 1.7], [90, 0.05, 10]);
  lit.add(box, '#3c3947', [0, -2.42, -4.7], [90, 0.1, 0.5]);
  lit.add(box, '#8b7d83', [0, -2.26, -5.35], [90, 0.38, 0.75]);
  for (let x = -43; x < 44; x += 3.6) {
    lit.add(box, '#5d5364', [x, -2.44, 1.6], [0.04, 0.012, 9.6]);
    lit.add(box, '#75686f', [x + 1.1, -2.25, -4.98], [0.04, 0.36, 0.04]);
  }
}
function props(lit) {
  const pot = new THREE.CylinderGeometry(0.42, 0.32, 0.62, 9);
  const leaf = new THREE.IcosahedronGeometry(0.36, 0);
  for (const [x, z] of [
    [-10.4, -5.4],
    [-1.6, -5.3],
    [8.2, -5.4],
    [16.2, -5.4],
  ]) {
    lit.add(pot, '#a35a3c', [x, -1.78, z]);
    for (let i = 0; i < 6; i++)
      lit.add(
        leaf,
        i % 2 ? '#4d7a58' : '#3e6650',
        [x + Math.sin(i * 2.4) * 0.3, -1.25 + (i % 3) * 0.24, z + Math.cos(i * 2.4) * 0.15],
        [0.75, 1.15, 0.7],
        [i, i * 0.7, 0],
      );
  }
  // Soft-drink crates and a long bench beside the store.
  for (const [x, y, color] of [
    [8.95, -1.85, '#a8453a'],
    [9.6, -1.85, '#c28b3a'],
    [9.25, -1.4, '#a8453a'],
  ])
    lit.add(box, color, [x, y, -5.5], [0.6, 0.42, 0.45]);
  lit.add(box, '#7d5a3c', [-4.6, -1.62, -5.3], [2.6, 0.1, 0.45]);
  for (const x of [-5.7, -3.5]) lit.add(box, '#5f432d', [x, -1.85, -5.3], [0.1, 0.42, 0.4]);
  const post = new THREE.CylinderGeometry(0.12, 0.16, 1, 8);
  for (const x of [-30, -12.6, 13.6, 30]) {
    lit.add(post, '#54424c', [x, 2.9, -7], [1, 10.8, 1]);
    lit.add(box, '#54424c', [x, 7.2, -7], [1.9, 0.12, 0.12]);
  }
}
export function createStreet(scene) {
  scene.background = new THREE.Color('#1d2347');
  scene.fog = new THREE.Fog(FOG, 20, 44);
  lights(scene);
  const street = new THREE.Group();
  scene.add(street);
  sky(street);
  hills(street);
  const lit = createBatch(),
    glow = createBatch(),
    shade = createBatch();
  ground(lit);
  for (const [x, height, z, lean] of [
    [-24, 6.4, -20, 1.1],
    [-15.5, 7.6, -19, -0.8],
    [-9.5, 5.6, -21, 0.7],
    [0.2, 6.9, -20, 0.9],
    [12, 7.4, -19, -1],
    [17.2, 5.7, -21, 0.8],
    [26, 6.8, -20, -0.9],
  ])
    palm(shade, x, height, z, lean);
  const homes = [
    {
      x: -25,
      width: 9,
      height: 3.3,
      wall: '#7f7a86',
      trim: '#5e5a6e',
      roof: '#5b4754',
      windows: [
        [-2, -0.45, 1.8, 1.05, false],
        [2.4, -0.45, 1.6, 1.05, true],
      ],
      door: 0.2,
    },
    {
      x: -15.6,
      width: 8.4,
      height: 3.7,
      wall: '#8a6f78',
      trim: '#66525f',
      roof: '#503f4d',
      windows: [
        [-2.3, -0.45, 1.7, 1.05, true],
        [2.5, -0.45, 1.7, 1.05, false],
      ],
      door: 0,
    },
    {
      x: -5.8,
      width: 10,
      height: 3.2,
      wall: '#6f8086',
      trim: '#51606b',
      roof: '#5d4a55',
      windows: [
        [-3, -0.45, 2, 1.05, false],
        [2.9, -0.45, 2.2, 1.05, true],
      ],
      door: -0.4,
    },
    {
      x: 5,
      width: 10.6,
      height: 3.7,
      wall: '#8d7566',
      trim: '#6a5650',
      roof: '#5a3d42',
      windows: [],
      door: 4,
    },
    {
      x: 15.4,
      width: 9,
      height: 3.4,
      wall: '#74808a',
      trim: '#565f70',
      roof: '#574553',
      windows: [
        [-2.5, -0.45, 1.8, 1.05, true],
        [2.4, -0.45, 1.8, 1.05, false],
      ],
      door: 0,
    },
    {
      x: 25.2,
      width: 9.6,
      height: 3.7,
      wall: '#85707c',
      trim: '#625262',
      roof: '#4f3f4e',
      windows: [
        [-2.6, -0.45, 1.9, 1.05, false],
        [2.7, -0.45, 1.9, 1.05, true],
      ],
      door: 0,
    },
  ];
  homes.forEach((home, index) => house(lit, glow, { z: index % 2 ? -7.8 : -8.1, ...home }));
  props(lit);
  store(lit, glow, street);
  const sway = strands(street, glow);
  const litMesh = lit.build(
    new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, flatShading: true }),
  );
  litMesh.receiveShadow = true;
  street.add(
    litMesh,
    glow.build(new THREE.MeshBasicMaterial({ vertexColors: true, fog: false, toneMapped: false })),
    shade.build(new THREE.MeshBasicMaterial({ vertexColors: true, fog: false })),
  );
  return { root: street, update: sway };
}
