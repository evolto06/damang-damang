import { AIR, outletOffset } from './aerial.js';

// Turning over must finish within the shortest possible cast and return.
const FLIP_TICKS = 12;
const clamp = (value, low, high) => Math.max(low, Math.min(high, value));
const smooth = (value) => {
  const t = clamp(value, 0, 1);
  return t * t * (3 - 2 * t);
};

// Presentation only: sample fixed simulation age, never integrate render deltas.
export function hangingPose(fighter, forward = fighter?.forward ?? 1) {
  const air = fighter?.air;
  if (!air || air.mode === 'attached')
    return {
      blend: 0,
      upright: 0,
      pitch: 0,
      phase: 0,
      motion: 0,
      climb: 0,
      drift: 0,
    };
  const age = air.animationTicks ?? air.ticks;
  const blend =
    air.mode === 'reattaching'
      ? 1 - smooth(air.ticks / AIR.reattachTicks)
      : air.mode === 'falling'
        ? smooth(age / 6)
        : 1;
  const suspended = ['deploying', 'swinging', 'reeling', 'reattaching'].includes(air.mode);
  // Rotation adds height to the silhouette. Keep the calibrated folded envelope
  // near the floor and below an opponent, and settle before the final twig grip.
  const clearance = smooth((-air.y - 0.65) / 0.35) * smooth((air.y - AIR.groundY - 0.35) / 0.5);
  const phase = age * 0.2;
  const drift = clamp((air.vx * forward) / AIR.maxSwingSpeed, -1, 1);
  const offset = outletOffset({ forward });
  const ropeX = air.anchorX - (fighter.x + offset[0]);
  const ropeY = air.anchorY - (air.y + offset[1]);
  const lean = Math.atan2(ropeX * forward, Math.max(0.1, ropeY));
  const motion = suspended ? blend * smooth((air.y - AIR.groundY) / 0.3) : 0;
  const pitch =
    clamp(0.1 * Math.sin(phase * 0.55) + 0.24 * drift + 0.18 * lean, -0.38, 0.38) *
    motion *
    clearance;
  const climb =
    air.mode === 'reeling' && !air.blocked
      ? smooth(air.ticks / 6) * clamp(air.vy / AIR.reelSpeed, 0, 1)
      : 0;
  // Dead spiders roll onto their backs with the legs drawn in.
  if (fighter.deathTicks !== undefined) {
    const over = smooth(fighter.deathTicks / 22);
    const from = air.landed ? 1 : 0;
    return { blend, upright: from * (1 - over), pitch: 0, phase, motion: 0, climb: 0, drift: 0 };
  }
  const retrieving = suspended;
  const castAge = Math.max(0, age - (air.retrievalTicks ?? 0));
  const upright = retrieving
    ? smooth(castAge / FLIP_TICKS) * (1 - smooth((air.retrievalTicks ?? 0) / FLIP_TICKS))
    : smooth(age / FLIP_TICKS);
  return { blend, upright, pitch, phase, motion, climb, drift };
}
