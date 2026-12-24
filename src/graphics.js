import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { fitPlayCamera, followCameraFocus } from './camera.js';
import { createFightEffects } from './fight-effects.js';
import { STICK, createHeldStick } from './scene.js';
import { createSilkLine } from './silk.js';
import { createSpiderRig, inspectRig } from './spider-rig.js';
import { createStreet } from './street.js';
import { createWebEffects } from './web-effects.js';

const MAX_PIXEL_RATIO = 2;
// Step resolution down when frames stay slow; combat timing matters more.
function createResolutionGuard(renderer, onChange) {
  const steps = [1, 0.75, 0.55];
  const native = Math.min(window.devicePixelRatio || 1, MAX_PIXEL_RATIO);
  let level = 0,
    slow = 0;
  renderer.setPixelRatio(native);
  return (delta) => {
    // Deltas arrive capped, so one long stall cannot trigger a step by itself.
    if (delta <= 0 || level === steps.length - 1) return;
    slow = Math.max(0, slow + (delta > 1 / 45 ? delta : -delta * 2));
    if (slow < 1.5) return;
    slow = 0;
    renderer.setPixelRatio(native * steps[++level]);
    onChange();
  };
}

// Owns every Three.js object. Throws when WebGL is unavailable.
export function createGraphics(canvas) {
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    powerPreference: 'high-performance',
  });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.1;
  const scene = new THREE.Scene();
  const camera = new THREE.OrthographicCamera(-9, 9, 5.5, -5.5, 0.1, 100);
  camera.position.set(0, 0.15, 18);
  camera.lookAt(0, 0.4, 0);
  const home = camera.position.clone();
  const street = createStreet(scene);
  const arena = createHeldStick(scene);
  const webs = createWebEffects(arena);
  const effects = createFightEffects(arena);
  const focus = { x: 0, halfSpan: 6 };
  const point = new THREE.Vector3();
  let width = 1,
    height = 1,
    rigs = [],
    silks = [];
  const applySize = () => {
    renderer.setSize(width, height, false);
    for (const silk of silks) silk.setResolution(width, height);
  };
  const guardResolution = createResolutionGuard(renderer, applySize);

  return {
    async loadSpiders(url) {
      const { scene: source } = await new GLTFLoader().loadAsync(url);
      rigs = [createSpiderRig(source, 0), createSpiderRig(source, 1)];
      silks = rigs.map(() => createSilkLine(arena));
      for (const rig of rigs) arena.add(rig.root);
      applySize();
    },
    setStage(stage, fighters) {
      arena.setStage(stage);
      focus.x = (fighters[0].x + fighters[1].x) / 2;
      focus.halfSpan = 6;
      focus.bottomY = undefined;
    },
    resetEffects: () => effects.reset(),
    resize(nextWidth, nextHeight, bottomBand) {
      width = nextWidth;
      height = nextHeight;
      focus.bottomBand = bottomBand;
      applySize();
      fitPlayCamera(camera, width, height, focus);
    },
    // Positions everything for this frame; the HUD then projects against it.
    update({ world, shown, alpha, delta, time, started, paused, impacts, reducedMotion }) {
      guardResolution(delta);
      for (const rig of rigs) {
        const { x, fighter } = shown[rig.index];
        rig.update(x, started ? fighter : { ...fighter, idleBounce: undefined });
        silks[rig.index].update(rig, fighter);
      }
      const fighters = shown.map((item) => item.fighter);
      webs.update(world, fighters, alpha);
      effects.update(world, delta, { paused: paused || !started, reducedMotion });
      if (!reducedMotion) street.update(time / 1000);
      followCameraFocus(focus, fighters, world.stage, delta);
      camera.position.copy(home);
      fitPlayCamera(camera, width, height, focus);
      camera.position.x += impacts.shake.x;
      camera.position.y += impacts.shake.y;
      camera.updateMatrixWorld();
      arena.updateMatrixWorld(true);
    },
    draw: () => renderer.render(scene, camera),
    // Arena coordinates to CSS pixels.
    project(x, y) {
      arena.localToWorld(point.set(x, y, 0)).project(camera);
      return { x: ((point.x + 1) * width) / 2, y: ((1 - point.y) * height) / 2 };
    },
    start: (frame) => renderer.setAnimationLoop(frame),
    inspect: () => ({
      stick: STICK,
      rigs: rigs.map(inspectRig),
      drawCalls: renderer.info.render.calls,
      triangles: renderer.info.render.triangles,
      pixelRatio: renderer.getPixelRatio(),
      fighterScreens: rigs.map((rig) => {
        const bounds = new THREE.Box3().setFromObject(rig.root, true);
        const top = new THREE.Vector3(
          bounds.getCenter(new THREE.Vector3()).x,
          bounds.max.y,
          0,
        ).project(camera);
        return { top: ((1 - top.y) * height) / 2 };
      }),
    }),
  };
}
