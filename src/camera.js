import * as THREE from 'three';
import { AIR } from './aerial.js';
import { MAP_SCALE } from './movement.js';
import { span, getStage } from './stage.js';

const PAVEMENT = -2.55;
// World space kept visible below the twigs while nobody has dropped.
const DUEL_DEPTH = 1.15;
const MIN_HALF_SPAN = 2.5;

// Keep the framed volume between the HUD bands, including on short and wide
// screens. Callers without a focus depth get the full drop to the pavement.
export function fitPlayCamera(
  camera,
  width,
  height,
  focus = { x: 1.7 * MAP_SCALE, halfSpan: 8.6 * MAP_SCALE },
) {
  const short = width > 600 && height <= 520;
  const topBand = short ? 84 : 116;
  const bottomBand = Math.max(short ? 88 : width <= 600 ? 196 : 118, focus.bottomBand ?? 0);
  camera.updateMatrixWorld(true);
  const top = new THREE.Vector3(0, AIR.stickY + (focus.topY ?? 0) + 0.6, 0).applyMatrix4(
    camera.matrixWorldInverse,
  ).y;
  let bottom = new THREE.Vector3(0, focus.bottomY ?? PAVEMENT, 0).applyMatrix4(
    camera.matrixWorldInverse,
  ).y;
  const floor = new THREE.Vector3(0, PAVEMENT, 0).applyMatrix4(camera.matrixWorldInverse).y;
  const aspect = width / height,
    usable = Math.max(1, height - topBand - bottomBand);
  const halfHeight = Math.max(focus.halfSpan / aspect, ((top - bottom) * height) / (2 * usable));
  const halfWidth = halfHeight * aspect;
  // Spare height is shared, which keeps the stick near the middle of the view.
  const spare = (2 * halfHeight * usable) / height - (top - bottom);
  bottom = Math.max(Math.min(floor, bottom), bottom - Math.max(0, spare) * 0.3);
  const center = bottom + halfHeight * (1 - (2 * bottomBand) / height);
  const centerX = focus.x;
  camera.left = centerX - halfWidth;
  camera.right = centerX + halfWidth;
  camera.top = center + halfHeight;
  camera.bottom = center - halfHeight;
  camera.updateProjectionMatrix();
  return { topBand, bottomBand };
}

// Frame both fighters with a bounded zoom. Exponential easing has the same
// response at 30, 60 or 144 render Hz; physics remains on its fixed clock.
export function followCameraFocus(focus, fighters, stage, deltaSeconds = 1 / 60) {
  const xs = fighters.map((fighter) => fighter.x),
    [low, high] = span(stage);
  const ys = fighters.map((fighter) => fighter.air?.y ?? fighter.fighter?.air?.y ?? fighter.y ?? 0);
  const highest = Math.max(...ys);
  focus.topY = Math.max(highest, ...getStage(stage).sticks.map((stick) => stick.y));
  // Move in close for a duel, and open down to the pavement when someone drops.
  const airborne = fighters.some(
    (fighter) => (fighter.air ?? fighter.fighter?.air)?.mode !== 'attached' && fighter.air,
  );
  const lowest = Math.min(...ys, ...getStage(stage).sticks.map((stick) => stick.y));
  const targetBottom = airborne ? PAVEMENT : Math.max(PAVEMENT, lowest + AIR.stickY - DUEL_DEPTH);
  const step = Math.max(0, Math.min(0.1, deltaSeconds));
  focus.bottomY ??= targetBottom;
  focus.bottomY += (targetBottom - focus.bottomY) * (1 - Math.exp(-(airborne ? 7 : 2.5) * step));
  focus.bottomY = Math.max(PAVEMENT, Math.min(focus.bottomY, Math.min(...ys) + AIR.stickY - 1));
  const midpoint = (Math.min(...xs) + Math.max(...xs)) / 2;
  const targetSpan = Math.min(
    (high - low) / 2 + 1.8,
    Math.max(MIN_HALF_SPAN, (Math.max(...xs) - Math.min(...xs)) / 2 + 1.5),
  );
  const targetX = Math.max(low, Math.min(high, midpoint));
  const blend = 1 - Math.exp(-7 * step);
  focus.x += (targetX - focus.x) * blend;
  // Widen immediately enough to keep both spiders visible during a lunge.
  focus.halfSpan = Math.max(
    (Math.max(...xs) - Math.min(...xs)) / 2 + Math.abs(midpoint - focus.x) + 1.2,
    focus.halfSpan + (targetSpan - focus.halfSpan) * blend,
  );
  return focus;
}
