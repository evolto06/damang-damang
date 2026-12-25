// Presentation only. The simulation steps at 60 Hz and changes pose abruptly;
// this eases poses at the display rate and gives the body weight: it leans into
// motion, the heavy abdomen lags behind, and hits ripple through it.
const POSE = ['jaw', 'fang', 'rear', 'strike', 'webStand', 'webCurl'];
const LIMIT = 0.5;
const clamp = (value) => Math.max(-LIMIT, Math.min(LIMIT, value));

const createSpring = (stiffness, damping) => ({ value: 0, speed: 0, stiffness, damping });
function settle(spring, target, delta) {
  // Small steps keep stiff springs stable after a slow frame.
  const steps = Math.max(1, Math.ceil(delta / 0.008));
  const step = delta / steps;
  for (let i = 0; i < steps; i++) {
    spring.speed +=
      ((target - spring.value) * spring.stiffness - spring.speed * spring.damping) * step;
    spring.value += spring.speed * step;
  }
  return spring.value;
}

export function createFollowThrough() {
  const lean = createSpring(190, 17);
  const drag = createSpring(110, 9);
  const bob = createSpring(260, 16);
  let last = null,
    pose = null;
  return {
    reset() {
      last = pose = null;
      for (const spring of [lean, drag, bob]) spring.value = spring.speed = 0;
    },
    // Returns the fighter to draw plus offsets for the rig to add on top.
    update(fighter, delta, time, still = false) {
      const position = { x: fighter.x, y: fighter.air.y, hp: fighter.hp };
      if (!last || !delta) {
        last ??= { ...position, vx: 0 };
        pose ??= { ...fighter.pose };
        return {
          fighter: { ...fighter, pose },
          lean: lean.value,
          drag: drag.value,
          bob: bob.value,
        };
      }
      const vx = (position.x - last.x) / delta;
      const jolt = last.hp - fighter.hp;
      if (jolt > 0 && !still) {
        lean.speed -= 3 + jolt * 0.16;
        drag.speed += 5 + jolt * 0.25;
        bob.speed += 0.9 + jolt * 0.03;
      }
      const forward = vx * fighter.forward;
      const attached = fighter.air.mode === 'attached';
      const calm = still ? 0 : 1;
      settle(lean, calm * clamp(forward * (attached ? 0.045 : 0.012)), delta);
      settle(drag, calm * clamp(-forward * 0.05 - (position.y - last.y) * 1.4), delta);
      settle(bob, 0, delta);
      last = { ...position, vx };
      // Strikes stay crisp; everything around them flows.
      const rate = ['active', 'lungeactive'].includes(fighter.phase) ? 90 : 26;
      const blend = 1 - Math.exp(-rate * delta);
      const target = fighter.pose ?? {};
      pose = Object.fromEntries(
        POSE.map((key) => {
          const from = pose[key] ?? 0;
          return [key, from + ((target[key] ?? 0) - from) * blend];
        }),
      );
      const breath = calm * Math.sin(time * 2.3 + fighter.forward) * 0.018;
      return {
        fighter: { ...fighter, pose },
        lean: lean.value,
        drag: drag.value + breath,
        bob: bob.value + breath * 0.5,
      };
    },
  };
}
