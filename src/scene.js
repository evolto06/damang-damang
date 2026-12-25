import * as THREE from 'three';
import { AIR } from './aerial.js';
import { getStage } from './stage.js';
import { weather } from './surface.js';

const RIGHT_GROWTH = AIR.stickRight - 7.7;
const STICK_LIFT = AIR.stickY - 1.4;
export const STICK = Object.freeze({
  y: AIR.stickY,
  radius: AIR.stickRadius,
  halfLength: -AIR.stickLeft,
  rightEnd: AIR.stickRight,
  gripX: 7.28 + RIGHT_GROWTH,
  holderOffset: 1 + RIGHT_GROWTH,
});
const bark = weather(new THREE.MeshStandardMaterial({ color: '#6d5136', roughness: 0.9 }), {
  key: 'bark',
  space: 'world',
  code: /* glsl */ `
    float fibre = fbm(vec3(vRest.x * 1.6, vRest.y * 22.0, vRest.z * 22.0));
    float scab = smoothstep(0.5, 0.66, fbm(vRest * vec3(2.2, 6.0, 6.0)));
    float nick = smoothstep(0.62, 0.7, noise3(vec3(vRest.x * 9.0, vRest.yz * 5.0)));
    vec3 wood = diffuseColor.rgb * (0.35 + fibre * 1.1);
    wood = mix(wood, vec3(0.055, 0.04, 0.028), scab * 0.75);
    diffuseColor.rgb = mix(wood, vec3(0.3, 0.2, 0.11), nick * 0.5);
    normal = bumped(normal, fibre * 0.03 + scab * 0.02);
  `,
});
const bamboo = weather(new THREE.MeshStandardMaterial({ color: '#7d6a3f', roughness: 0.55 }), {
  key: 'bamboo',
  code: /* glsl */ `
    float grain = fbm(vec3(vRest.x * 14.0, vRest.y * 0.8, vRest.z * 14.0));
    float mould = smoothstep(0.45, 0.7, fbm(vRest * vec3(1.6, 0.8, 1.6)));
    diffuseColor.rgb *= 0.4 + grain * 0.9;
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.04, 0.045, 0.03), mould * 0.8);
    normal = bumped(normal, grain * 0.02);
  `,
});
const twine = new THREE.MeshStandardMaterial({ color: '#8d7650', roughness: 1 });

// A split-bamboo post with the fighting stick lashed on in hemp.
function createPost() {
  const post = new THREE.Group();
  const profile = [];
  for (let y = -7; y <= 3.2; y += 0.1) {
    const node = Math.abs((((y + 7.6) % 2.6) + 2.6) % 2.6);
    const collar = Math.exp(-(((node - 0.1) / 0.07) ** 2)) * 0.045;
    profile.push(new THREE.Vector2(0.3 + collar - y * 0.006, y));
  }
  const pole = new THREE.Mesh(new THREE.LatheGeometry(profile, 28), bamboo);
  pole.position.set(6.66, 0, -0.36);
  pole.castShadow = pole.receiveShadow = true;
  post.add(pole);
  for (const slant of [-1, 1]) {
    const points = [];
    for (let i = 0; i <= 210; i++) {
      const turn = (i / 30) * Math.PI * 2,
        along = i / 210 - 0.5;
      points.push(
        new THREE.Vector3(
          6.66 + Math.cos(turn) * 0.36 + along * 0.1,
          slant * Math.cos(turn) * 0.2 + along * 0.3,
          -0.22 + Math.sin(turn) * 0.38,
        ),
      );
    }
    const rope = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), 420, 0.026, 6);
    const coil = new THREE.Mesh(rope, twine);
    coil.castShadow = true;
    post.add(coil);
  }
  return post;
}
export function createHeldStick(scene, stage = 'single') {
  const root = new THREE.Group();
  root.position.y = STICK.y;
  scene.add(root);
  const geometryNodes = [];
  function drawTwigs(layout) {
    for (const node of geometryNodes) {
      root.remove(node);
      node.geometry?.dispose();
    }
    geometryNodes.length = 0;
    for (const {
      body: [left, right],
      y,
    } of layout.sticks) {
      const twig = new THREE.Mesh(
        new THREE.CylinderGeometry(AIR.leftRadius, STICK.radius, right - left, 10),
        bark,
      );
      twig.name = 'Twig';
      twig.position.set((left + right) / 2, y, 0);
      twig.rotation.z = Math.PI / 2;
      twig.castShadow = twig.receiveShadow = true;
      root.add(twig);
      geometryNodes.push(twig);
      // Knots and snapped shoots sit on top, clear of the walking surface.
      let turn = 0;
      for (let x = left + 0.9; x < right - 0.7; x += 1.35 + (turn % 3) * 0.55, turn++) {
        const radius =
          AIR.leftRadius + ((STICK.radius - AIR.leftRadius) * (x - left)) / (right - left);
        const knot = new THREE.Mesh(new THREE.SphereGeometry(radius * 1.16, 12, 8), bark);
        knot.scale.set(1.7, 1, 1);
        knot.position.set(x, y, 0);
        const length = 0.1 + (turn % 4) * 0.09;
        const shoot = new THREE.Mesh(
          new THREE.CylinderGeometry(0.012, 0.026, length, 7).translate(0, length / 2, 0),
          bark,
        );
        shoot.position.set(x, y + radius * 0.8, -0.02);
        shoot.rotation.set(turn % 2 ? -0.7 : -0.25, 0, turn % 2 ? -0.75 : 0.6);
        for (const node of [knot, shoot]) {
          node.castShadow = true;
          root.add(node);
          geometryNodes.push(node);
        }
      }
    }
  }
  const holder = createPost();
  holder.name = 'Holder';
  holder.position.x = STICK.holderOffset;
  root.add(holder);
  const leftHolder = holder.clone(true);
  leftHolder.name = 'Left holder';
  leftHolder.scale.x = -1;
  root.add(leftHolder);
  root.setStage = (value) => {
    const layout = getStage(value);
    drawTwigs(layout);
    holder.position.x = STICK.holderOffset + (layout.sticks.at(-1).body[1] - STICK.rightEnd);
    holder.position.y = layout.sticks.at(-1).y;
    leftHolder.visible = layout.sticks.length > 1;
    leftHolder.position.x = layout.sticks[0].body[0] + 0.6 + 6.5;
    leftHolder.position.y = layout.sticks[0].y;
    root.userData.stage = layout.id;
  };
  root.setStage(stage);
  // Restore twig-first child order after rebuilding, used by geometric inspection.
  root.children.sort((a, b) => Number(b.name === 'Twig') - Number(a.name === 'Twig'));
  return root;
}
