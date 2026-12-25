import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { AIR, createAir } from './aerial.js';
import { bitePose } from './bite-profile.js';
import { fitPlayCamera, followCameraFocus } from './camera.js';
import { createDen } from './den.js';
import { createFightEffects } from './fight-effects.js';
import { createFilm } from './film.js';
import { createFollowThrough } from './follow-through.js';
import { createHeldStick } from './scene.js';
import { createSilk } from './silk.js';
import { createSpiderRig } from './spider-rig.js';
import { createSpiderSkin } from './spider-skin.js';
import { setSurfaceDetail } from './surface.js';

const FOV = 26;
const TAN = Math.tan(THREE.MathUtils.degToRad(FOV / 2));
const MAX_PIXEL_RATIO = 2;
// Hold on the knockout before the camera moves to the winner.
const WINNER_DELAY = 0.75;
const ease = (rate, delta) => 1 - Math.exp(-rate * delta);

function isSoftwareRenderer(renderer) {
  const gl = renderer.getContext();
  const info = gl.getExtension('WEBGL_debug_renderer_info');
  const name = info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : '';
  return /swiftshader|llvmpipe|software|basic render/i.test(name);
}
// Give up the film pass first, then resolution, when frames stay slow; combat
// timing matters more.
function createQualityGuard(renderer, film, low, onChange) {
  const steps = [
    [1, true],
    [0.8, true],
    [0.75, false],
    [0.55, false],
  ];
  const native = Math.min(window.devicePixelRatio || 1, MAX_PIXEL_RATIO);
  let level = low ? steps.length - 1 : 0,
    slow = 0;
  const apply = () => {
    const [scale, graded] = steps[level];
    renderer.setPixelRatio(native * scale);
    film.enabled = graded;
  };
  apply();
  return (delta) => {
    // Deltas arrive capped, so one long stall cannot trigger a step by itself.
    if (delta <= 0 || level === steps.length - 1) return;
    slow = Math.max(0, slow + (delta > 1 / 45 ? delta : -delta * 2));
    if (slow < 1.5) return;
    slow = 0;
    level++;
    apply();
    onChange();
  };
}
// Two animals squaring up under the title. Never touches the match simulation.
function createStandoff() {
  const fighter = (x, forward) => ({
    x,
    forward,
    hp: 100,
    phase: 'idle',
    phaseTicks: 0,
    velocity: 0,
    dashRemaining: 0,
    air: createAir(0),
    pose: bitePose('idle'),
  });
  const pair = [fighter(-0.78, 1), fighter(0.78, -1)];
  return (time, still) => {
    pair.forEach((spider, i) => {
      const beat = still ? 0 : time * 0.45 + i * 2.3;
      // Mostly still, with an occasional slow threat display.
      const threat = still ? 0.35 : Math.max(0, Math.sin(beat)) ** 6;
      const { jaw, fang } = bitePose('windup', 14);
      spider.pose = { jaw: jaw * threat, fang: fang * threat, rear: threat * 0.85, strike: 0 };
      const step = still ? 0 : Math.sin(time * 0.31 + i * 1.7) * 0.13;
      spider.x = (i ? 0.78 : -0.78) + step;
    });
    return pair.map((spider) => ({ x: spider.x, fighter: spider }));
  };
}

// Owns every Three.js object. Throws when WebGL is unavailable.
export function createGraphics(canvas) {
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    powerPreference: 'high-performance',
  });
  const low = isSoftwareRenderer(renderer);
  setSurfaceDetail(low);
  renderer.shadowMap.enabled = !low;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.15;
  const scene = new THREE.Scene();
  // Framing rules work on a flat guide; the lens then matches it at the stick.
  const guide = new THREE.OrthographicCamera(-9, 9, 5.5, -5.5, 0.1, 100);
  guide.position.set(0, 0.15, 18);
  guide.lookAt(0, 0.4, 0);
  const lens = new THREE.PerspectiveCamera(FOV, 1, 0.5, 160);
  const den = createDen(scene, renderer, { low });
  const arena = createHeldStick(scene);
  const silk = createSilk(arena);
  const effects = createFightEffects(arena);
  const film = createFilm(renderer, scene, lens);
  const standoff = createStandoff();
  const focus = { x: 0, halfSpan: 6 };
  const shot = { x: 0, y: 2, height: 5, yaw: 0, ready: false };
  const bodies = [createFollowThrough(), createFollowThrough()];
  const point = new THREE.Vector3();
  let width = 1,
    height = 1,
    rigs = [],
    hit = 0,
    mute = 0,
    endedFor = 0,
    lastHp = null,
    fallen = [null, null];
  const applySize = () => {
    renderer.setSize(width, height, false);
    film.resize(width, height);
  };
  const guard = createQualityGuard(renderer, film, low, applySize);

  function frameFight() {
    fitPlayCamera(guide, width, height, focus);
    return {
      x: (guide.left + guide.right) / 2,
      y: guide.position.y + (guide.top + guide.bottom) / 2,
      height: guide.top - guide.bottom,
      yaw: 0,
    };
  }
  function frameMenu(time, still) {
    const aspect = width / height;
    // Portrait has to fit both spiders across; landscape leaves room for the wall.
    const tall = Math.max(2.7, 3.4 / aspect);
    return {
      x: 0,
      y: AIR.stickY + (aspect < 1 ? -tall * 0.1 : -0.34),
      height: tall,
      yaw: still ? 0 : Math.sin(time * 0.12) * 0.07,
    };
  }
  function frameWinner(world, fight) {
    const winner = world.fighters.find((fighter) => fighter.hp > 0 && world.winner !== 'draw');
    if (!winner || world.winner === 'draw') return fight;
    const aspect = width / height;
    const tall = Math.max(1.85, 1.9 / aspect);
    // Leave the left side of wide screens to the result text.
    const side = aspect > 1.2 ? tall * aspect * 0.2 : 0;
    return {
      x: winner.x - side,
      y: winner.air.y + AIR.stickY - 0.25 - (aspect > 1.2 ? 0 : tall * 0.2),
      height: tall,
      yaw: winner.forward * 0.3,
    };
  }
  function moveLens(target, rate, delta) {
    const blend = shot.ready ? ease(rate, delta) : 1;
    for (const key of ['x', 'y', 'height', 'yaw']) shot[key] += (target[key] - shot[key]) * blend;
    shot.ready = true;
  }
  function placeLens(shake) {
    const distance = shot.height / 2 / TAN;
    lens.aspect = width / height;
    lens.position.set(
      shot.x + Math.sin(shot.yaw) * distance + shake.x,
      shot.y + shake.y,
      Math.cos(shot.yaw) * distance,
    );
    lens.lookAt(shot.x + shake.x, shot.y + shake.y, 0);
    lens.rotateZ(shake.x * 0.12);
    lens.updateProjectionMatrix();
    lens.updateMatrixWorld();
    // Haze starts at the stick, however far back a tall screen pushes the lens.
    scene.fog.near = distance + 3;
    scene.fog.far = distance + 30;
    return distance;
  }
  // The simulation stops on the final hit; the loser's fall is presentation.
  function presentFallen(world, shown, delta) {
    return shown.map((item, index) => {
      const { fighter } = item;
      if (world.status !== 'ended' || fighter.hp > 0) {
        fallen[index] = null;
        return item;
      }
      const body = (fallen[index] ??= {
        y: fighter.air.y,
        speed: 0,
        ticks: 0,
        wait: 0.28,
        landed: fighter.air.mode === 'grounded',
      });
      body.wait -= delta;
      if (body.wait > 0) return item;
      body.ticks += delta * 60;
      if (body.y > AIR.groundY) {
        body.speed -= AIR.gravity * 1.2 * delta;
        body.y += body.speed * delta;
        if (body.y <= AIR.groundY) {
          body.y = AIR.groundY;
          effects.thud(item.x);
          den.startle(0.8);
        }
      }
      return {
        x: item.x,
        fighter: {
          ...fighter,
          deathTicks: body.ticks,
          air: {
            ...fighter.air,
            mode: 'falling',
            y: body.y,
            animationTicks: body.ticks,
            landed: body.landed,
          },
        },
      };
    });
  }
  function reactToHits(world, delta, started) {
    hit *= Math.exp(-7 * delta);
    const hp = world.fighters.map((fighter) => fighter.hp);
    if (started && lastHp) {
      const damage = Math.max(...hp.map((value, i) => lastHp[i] - value));
      if (damage > 5) {
        hit = Math.min(1, damage / 26);
        den.startle(damage / 30);
      }
    }
    lastHp = hp;
  }

  return {
    async loadSpiders(url) {
      const { scene: source } = await new GLTFLoader().loadAsync(url);
      rigs = [0, 1].map((index) => {
        const rig = createSpiderRig(source, index);
        rig.dress(createSpiderSkin);
        arena.add(rig.root);
        return rig;
      });
      // Compile everything up front so the first bite never stutters.
      await renderer.compileAsync(scene, lens).catch(() => {});
    },
    setStage(stage, fighters) {
      arena.setStage(stage);
      focus.x = (fighters[0].x + fighters[1].x) / 2;
      focus.halfSpan = 6;
      focus.bottomY = undefined;
    },
    resetEffects() {
      effects.reset();
      silk.clear();
      for (const body of bodies) body.reset();
      fallen = [null, null];
      endedFor = 0;
      lastHp = null;
    },
    resize(nextWidth, nextHeight, bottomBand) {
      width = nextWidth;
      height = nextHeight;
      focus.bottomBand = bottomBand;
      shot.ready = false;
      applySize();
    },
    // Positions everything for this frame; the HUD then projects against it.
    update({ world, shown, alpha, delta, time, started, paused, impacts, reducedMotion }) {
      guard(delta);
      const seconds = time / 1000,
        step = paused ? 0 : delta;
      const cast = started ? presentFallen(world, shown, step) : standoff(seconds, reducedMotion);
      for (const rig of rigs) {
        const { x, fighter } = cast[rig.index];
        const body = bodies[rig.index].update(fighter, step, seconds, reducedMotion);
        rig.update(x, body.fighter);
        // Added after posing: joints and silk still read the finished transforms.
        rig.torso.rotation.x = body.lean;
        rig.torso.position.y += body.bob;
        rig.abdomen.rotation.x += body.drag;
        rig.skin.setDeath(fighter.deathTicks ? Math.min(1, fighter.deathTicks / 50) : 0);
      }
      const fighters = cast.map((item) => item.fighter);
      reactToHits(world, step, started);
      const ended = started && world.status === 'ended';
      endedFor = ended ? endedFor + step : 0;
      if (started)
        followCameraFocus(
          focus,
          shown.map((item) => item.fighter),
          world.stage,
          delta,
        );
      const fight = frameFight();
      if (!started) moveLens(frameMenu(seconds, reducedMotion), 3.2, delta);
      else if (endedFor > WINNER_DELAY) moveLens(frameWinner(world, fight), 2.2, delta);
      // During play the guide already eases, so follow it tightly.
      else moveLens(fight, 14, delta);
      const distance = placeLens(impacts.shake);
      den.update({
        time: seconds,
        delta: paused ? 0 : delta,
        menu: !started,
        still: reducedMotion,
        view: { ...shot, width: shot.height * (width / height), distance },
      });
      const perPixel = shot.height / height;
      silk.setPixelSize(perPixel);
      silk.update({ world, rigs, shown: fighters, alpha, delta: step, time: seconds });
      effects.setScale((height * renderer.getPixelRatio()) / (2 * TAN));
      effects.update(world, delta, { paused: paused || !started, reducedMotion });
      const weakest = Math.min(...world.fighters.map((fighter) => fighter.hp));
      mute += ((paused && started ? 1 : 0) - mute) * ease(9, delta);
      film.set({
        time: seconds,
        hit,
        dread: started && !ended ? Math.max(0, 1 - weakest / 32) : 0,
        mute,
        still: reducedMotion,
      });
      arena.updateMatrixWorld(true);
    },
    draw: () => film.draw(),
    // Arena coordinates to CSS pixels.
    project(x, y) {
      arena.localToWorld(point.set(x, y, 0)).project(lens);
      return { x: ((point.x + 1) * width) / 2, y: ((1 - point.y) * height) / 2 };
    },
    start: (frame) => renderer.setAnimationLoop(frame),
    inspect: () => ({
      drawCalls: renderer.info.render.calls,
      triangles: renderer.info.render.triangles,
      pixelRatio: renderer.getPixelRatio(),
      graded: film.enabled,
      fighterScreens: rigs.map((rig) => {
        const bounds = new THREE.Box3().setFromObject(rig.torso, true);
        bounds.getCenter(point).setY(bounds.max.y).project(lens);
        return { top: ((1 - point.y) * height) / 2 };
      }),
    }),
  };
}
