import * as THREE from 'three';
import { AIR } from './aerial.js';
import { getStage } from './stage.js';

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
const materials = new Map();
const material = (color) => {
  if (!materials.has(color))
    materials.set(
      color,
      new THREE.MeshStandardMaterial({
        color,
        roughness: 0.88,
        flatShading: true,
      }),
    );
  return materials.get(color);
};
const sphereGeometry = new THREE.SphereGeometry(1, 12, 8);
const cylinderGeometry = new THREE.CylinderGeometry(1, 1, 1, 8);
function ellipsoid(parent, color, position, scale) {
  const mesh = new THREE.Mesh(sphereGeometry, material(color));
  mesh.position.set(...position);
  mesh.scale.set(...scale);
  parent.add(mesh);
  return mesh;
}
function link(parent, color, a, b, radiusA, radiusB = radiusA) {
  const start = new THREE.Vector3(...a),
    end = new THREE.Vector3(...b);
  const mesh = new THREE.Mesh(
    radiusA === radiusB ? cylinderGeometry : new THREE.CylinderGeometry(radiusB, radiusA, 1, 8),
    material(color),
  );
  mesh.position.copy(start).add(end).multiplyScalar(0.5);
  mesh.quaternion.setFromUnitVectors(
    new THREE.Vector3(0, 1, 0),
    end.clone().sub(start).normalize(),
  );
  mesh.scale.set(
    radiusA === radiusB ? radiusA : 1,
    start.distanceTo(end),
    radiusA === radiusB ? radiusA : 1,
  );
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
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
        material('#a5774a'),
      );
      twig.name = 'Twig';
      twig.position.set((left + right) / 2, y, 0);
      twig.rotation.z = Math.PI / 2;
      twig.castShadow = true;
      root.add(twig);
      geometryNodes.push(twig);
      for (let x = left + 1.35; x < right - 0.7; x += 4.35) {
        const radius =
          AIR.leftRadius + ((STICK.radius - AIR.leftRadius) * (x - left)) / (right - left);
        const node = new THREE.Mesh(
          new THREE.TorusGeometry(radius, 0.009, 4, 10),
          material('#d0a468'),
        );
        node.rotation.y = Math.PI / 2;
        node.position.set(x, y, 0);
        root.add(node);
        geometryNodes.push(node);
      }
    }
  }
  // A palm on the far side, curled fingers on the camera side and a thumb
  // crossing above the twig establish an actual enclosing hand grip. The
  // complete holder sits beyond the opponent's full endpoint silhouette.
  const holder = new THREE.Group();
  holder.name = 'Holder';
  holder.position.x = STICK.holderOffset;
  root.add(holder);
  const skin = '#b48362',
    lightSkin = '#c79771';
  ellipsoid(holder, skin, [6.64, -0.31, -0.25], [0.48, 0.5, 0.27]);
  for (let i = 0; i < 4; i++) {
    const x = 6.19 + i * 0.19;
    link(holder, skin, [x, -0.54, -0.16], [x - 0.035, -0.27, 0.17], 0.09, 0.085);
    link(holder, lightSkin, [x - 0.035, -0.27, 0.17], [x - 0.06, 0.015, 0.13], 0.085, 0.074);
    link(holder, lightSkin, [x - 0.06, 0.015, 0.13], [x - 0.075, 0.095, -0.01], 0.074, 0.064);
    ellipsoid(holder, lightSkin, [x - 0.035, -0.27, 0.17], [0.086, 0.09, 0.086]);
    ellipsoid(holder, '#d4ac8a', [x - 0.065, 0.047, 0.126], [0.048, 0.059, 0.017]);
  }
  link(holder, lightSkin, [6.98, -0.12, -0.15], [6.56, 0.15, 0.015], 0.13, 0.11);
  link(holder, lightSkin, [6.56, 0.15, 0.015], [6.27, 0.095, 0.05], 0.11, 0.085);
  const elbowY = -1.25 - STICK_LIFT / 2;
  link(holder, skin, [6.84, -0.65, -0.23], [7.45, elbowY, -0.35], 0.23, 0.3);
  link(holder, skin, [7.45, elbowY, -0.35], [8.04, -1.65 - STICK_LIFT, -0.5], 0.3, 0.36);
  const shirt = '#697e83';
  link(
    holder,
    '#87989a',
    [7.96, -1.57 - STICK_LIFT, -0.49],
    [8.1, -1.68 - STICK_LIFT, -0.53],
    0.43,
    0.44,
  );
  link(
    holder,
    shirt,
    [8.0, -1.65 - STICK_LIFT, -0.5],
    [8.48, -1.86 - STICK_LIFT, -0.64],
    0.45,
    0.53,
  );
  ellipsoid(holder, shirt, [9, -2.57 - STICK_LIFT, -0.9], [1.15, 1.36, 0.65]);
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
