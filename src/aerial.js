import { BITE } from './bite-profile.js';
import { MAP_SCALE, RULES } from './movement.js';
import {
  clampToStick,
  clampToTwig,
  span,
  twigAt,
  sameStick,
  stickAt,
  stickHeight,
  silkTarget,
} from './stage.js';

const STICK_LIFT = 1.3;
export const AIR = Object.freeze({
  gravity: 16,
  terminalSpeed: 9.5,
  groundY: -3.4396 - STICK_LIFT,
  stickY: 1.4 + STICK_LIFT,
  stickRadius: 0.075,
  leftRadius: 0.066,
  stickLeft: -6.7 * MAP_SCALE,
  stickRight: 7.7 * MAP_SCALE,
  deployTicks: 4,
  // Steering keeps a swing alive this long; letting go of it calls the winch.
  swingTicks: 210,
  swingMinTicks: 12,
  reattachTicks: 8,
  strandedTicks: 90,
  reelSpeed: 5.2,
  reelSteer: 11,
  reelEngageVy: 1.4,
  reelRampTicks: 6,
  corridor: 4.2 * MAP_SCALE,
  clearance: 0.4,
  tailSpacing: 0.4,
  pump: 14,
  fallSteer: 8,
  swingDrag: 0.05,
  maxSwingSpeed: 10,
  maxDriftSpeed: 8,
  // Ticks before a fresh line may be let go, and the kick that release adds.
  releaseTicks: 4,
  flingBoost: 1.12,
  // How far ahead of a moving spider the line is thrown.
  leadTime: 0.17,
  // While steering, the line stays slack until it is long enough for a real arc.
  minSwingRope: 1.35,
  leadSteer: 0.6,
  maxLead: 1.5,
  swingGravity: 28,
  // Share of the fall that a steered catch turns into swing instead of losing.
  catchRedirect: 0.5,
  outlet: [-0.119999997, 0.716559473, -3.220000029],
});
const DT = 1 / 60;
const SUBSTEPS = 8;
const clamp = (value, low, high) => Math.max(low, Math.min(high, value));
const smooth = (t) => t * t * (3 - 2 * t);
const smoothInverse = (t) => 0.5 - Math.sin(Math.asin(1 - 2 * t) / 3);
export const stickRadiusAtX = (x, stage) => {
  const [left, right] = twigAt(x, stage);
  return (
    AIR.leftRadius + (AIR.stickRadius - AIR.leftRadius) * clamp((x - left) / (right - left), 0, 1)
  );
};
export function stickSurfaceY(x, z, stage, height = stickHeight(x, stage)) {
  const radius = stickRadiusAtX(x, stage);
  let bottom = Infinity;
  for (let side = 0; side < 10; side++) {
    const a = (side * Math.PI) / 5,
      b = ((side + 1) * Math.PI) / 5;
    const za = Math.cos(a) * radius,
      zb = Math.cos(b) * radius;
    if ((z - za) * (z - zb) <= 0 && Math.abs(zb - za) > 1e-9) {
      const t = (z - za) / (zb - za);
      bottom = Math.min(bottom, Math.sin(a) * radius + (Math.sin(b) - Math.sin(a)) * radius * t);
    }
  }
  return bottom + height;
}
export const isAttached = (fighter) => !fighter.air || fighter.air.mode === 'attached';
export const createAir = (y = 0) => ({
  mode: 'attached',
  y,
  releaseY: y,
  targetY: y,
  groundTicks: 0,
  vx: 0,
  vy: 0,
  ticks: 0,
  animationTicks: 0,
  retrievalTicks: 0,
  anchorX: 0,
  anchorY: 0,
  anchorZ: 0,
  ropeLength: 0,
  landingX: 0,
  startX: 0,
  startY: 0,
  blocked: false,
  strandedTicks: 0,
  strandedX: 0,
  tightGrip: false,
  flung: false,
  lead: 0,
  clearDirection: 0,
  reelRamp: 1,
  exitVx: 0,
});
export function outletOffset(fighter) {
  return [
    fighter.forward * AIR.outlet[2] * BITE.scale,
    BITE.offsetY - AIR.outlet[1] * BITE.scale,
    fighter.forward * AIR.outlet[0] * BITE.scale,
  ];
}
export function silkEndpoints(fighter) {
  const offset = outletOffset(fighter),
    air = fighter.air;
  const origin = [fighter.x + offset[0], air.y + offset[1], offset[2]];
  const anchor = [air.anchorX, air.anchorY, air.anchorZ];
  const progress = air.mode === 'deploying' ? Math.min(1, air.ticks / AIR.deployTicks) : 1;
  return {
    origin,
    anchor,
    end: origin.map((value, axis) => value + (anchor[axis] - value) * progress),
    visible: ['deploying', 'swinging', 'reeling', 'reattaching'].includes(air.mode),
  };
}
export function releaseStick(fighter) {
  const air = fighter.air,
    offset = outletOffset(fighter);
  air.mode = 'falling';
  air.ticks = 0;
  air.animationTicks = 0;
  air.retrievalTicks = 0;
  air.flung = false;
  air.releaseY = air.y;
  air.targetY = air.y;
  air.groundTicks = 0;
  air.vx = fighter.velocity;
  air.vy = -0.12;
  air.landingX = fighter.x;
  air.anchorX = clampToTwig(fighter.x + offset[0], fighter.x, fighter.stage);
  air.anchorZ = offset[2];
  air.anchorY = stickSurfaceY(air.anchorX, air.anchorZ, fighter.stage, air.targetY);
  air.reelRamp = 1;
  fighter.velocity = 0;
  fighter.dashRemaining = 0;
}
// Frozen airborne headings keep the real spinneret and silk anchor continuous.
// On the far side the abdomens face inward until the silk disappears, requiring
// extra clearance during the grip. Attached combat resumes at normal spacing.
export function landingSeparation(fighter, other) {
  const side = Math.sign(fighter.x - other.x) || -fighter.forward;
  return (
    RULES.separation +
    AIR.tailSpacing * (Number(fighter.forward === side) + Number(other.forward === -side))
  );
}
// Only a fighter holding or gripping a twig is solid; in the air they pass.
const isSolid = (other) => isAttached(other) || other.air.mode === 'reattaching';
const ceiling = (other) => (isSolid(other) ? (other.air?.y ?? 0) - AIR.clearance : Infinity);
const underOpponent = (fighter, other) =>
  sameStick(fighter.x, other.x, fighter.stage) &&
  Math.abs(fighter.x - other.x) < landingSeparation(fighter, other) - 1e-9;
export function legalBounds(fighter, other, index) {
  const [spanLow, spanHigh] = span(fighter.stage);
  let low = Math.max(spanLow, fighter.air.landingX - AIR.corridor);
  let high = Math.min(spanHigh, fighter.air.landingX + AIR.corridor);
  // A released spider may change horizontal order only below the complete
  // opponent silhouette. Against its underside, retain sideways steering.
  if (
    fighter.air.y > ceiling(other) + 1e-9 ||
    (fighter.air.y >= ceiling(other) - 1e-9 && !underOpponent(fighter, other))
  ) {
    const separation = landingSeparation(fighter, other);
    if (fighter.x < other.x) high = Math.min(high, other.x - separation);
    else low = Math.max(low, other.x + separation);
  }
  // An opponent pushed past a rail can leave no legal slot. Keep the spider on
  // its own side instead of producing an empty interval that teleports it.
  if (low > high) {
    const edge = clamp(fighter.x <= other.x ? high : low, spanLow, spanHigh);
    return [edge, edge];
  }
  return [low, high];
}
function legalX(fighter, other, index, value) {
  return clamp(value, ...legalBounds(fighter, other, index));
}
// Powered retrieval prescribes vertical speed and eases the winch in after a
// swing, so pull starts from the momentum the arc actually produced instead of
// reversing it instantly. The winch carries the spider's weight, so steering is
// only the player's tangential force: under the opponent it must be able to
// build sideways speed and clear them instead of being dragged back to the
// anchor. Horizontal swing momentum persists through the climb.
function advanceReeling(fighter, other, index, offset, direction) {
  const air = fighter.air,
    centerX = air.anchorX - offset[0],
    centerY = air.anchorY - offset[1];
  air.reelRamp = Math.min(1, air.reelRamp + 1 / AIR.reelRampTicks);
  const climb = AIR.reelSpeed * smooth(air.reelRamp);
  const dt = DT / SUBSTEPS,
    startY = air.y;
  for (let step = 0; step < SUBSTEPS; step++) {
    const angle = Math.atan2(fighter.x - centerX, centerY - air.y);
    // Keep steering effective when the rope is nearly horizontal at a raised rail.
    air.vx += direction * AIR.reelSteer * Math.max(0.35, Math.cos(angle)) * dt;
    air.vx = clamp(air.vx * Math.exp(-AIR.swingDrag * dt), -AIR.maxSwingSpeed, AIR.maxSwingSpeed);
    const x = fighter.x + air.vx * dt;
    fighter.x = legalX(fighter, other, index, x);
    if (Math.abs(fighter.x - x) > 1e-9) air.vx = 0;
    let nextY = Math.min(air.targetY - 0.001, air.y + climb * dt);
    if (air.y <= ceiling(other) + 1e-9 && nextY > ceiling(other) && underOpponent(fighter, other)) {
      nextY = ceiling(other);
      air.blocked = true;
    }
    air.y = nextY;
    air.ropeLength = Math.hypot(fighter.x - centerX, centerY - air.y);
  }
  air.vy = (air.y - startY) / DT;
}

// Integrate angular momentum about the actual silk attachment. Gravity and
// player force act along the tangent of the fixed-length free swing.
function advancePendulum(fighter, other, index, offset, direction) {
  const air = fighter.air,
    centerX = air.anchorX - offset[0],
    centerY = air.anchorY - offset[1];
  let angle = Math.atan2(fighter.x - centerX, centerY - air.y);
  let momentum = air.ropeLength * (air.vx * Math.cos(angle) + air.vy * Math.sin(angle));
  const dt = DT / SUBSTEPS;
  for (let step = 0; step < SUBSTEPS; step++) {
    const length = air.ropeLength;
    momentum +=
      length * (direction * AIR.pump * Math.cos(angle) - AIR.swingGravity * Math.sin(angle)) * dt;
    momentum *= Math.exp(-AIR.swingDrag * dt);
    momentum = clamp(momentum, -AIR.maxSwingSpeed * length, AIR.maxSwingSpeed * length);
    const previousAngle = angle;
    const freeAngle = angle + (momentum / (length * length)) * dt;
    const [low, high] = legalBounds(fighter, other, index);
    // Obstacles stop tangential motion while keeping the outlet on the rope's
    // circle. Clamping x and y separately would stretch or slacken visible silk.
    const topAngle = Math.acos(clamp((centerY - air.targetY + 0.001) / length, 0, 1));
    angle = clamp(
      freeAngle,
      Math.max(-topAngle, Math.asin(clamp((low - centerX) / length, -1, 1))),
      Math.min(topAngle, Math.asin(clamp((high - centerX) / length, -1, 1))),
    );
    const floorAngle = Math.acos(clamp((centerY - AIR.groundY) / length, 0, 1));
    if (Math.abs(angle) < floorAngle)
      angle = (Math.sign(previousAngle) || Math.sign(angle) || 1) * floorAngle;
    const candidate = { ...fighter, x: centerX + length * Math.sin(angle) };
    const candidateY = centerY - length * Math.cos(angle);
    if (
      air.y <= ceiling(other) + 1e-9 &&
      candidateY > ceiling(other) &&
      underOpponent(candidate, other)
    ) {
      angle =
        (Math.sign(angle) || Math.sign(previousAngle) || 1) *
        Math.acos(clamp((centerY - ceiling(other)) / length, 0, 1));
      air.blocked = true;
    }
    fighter.x = centerX + length * Math.sin(angle);
    air.y = centerY - length * Math.cos(angle);
    if (Math.abs(angle - freeAngle) > 1e-10) momentum = 0;
  }
  const speed = momentum / air.ropeLength;
  fighter.x = centerX + air.ropeLength * Math.sin(angle);
  air.y = centerY - air.ropeLength * Math.cos(angle);
  air.vx = speed * Math.cos(angle);
  air.vy = speed * Math.sin(angle);
}
// A taut line cancels all speed along the rope, so a straight fall would stop
// dead. Steering through the catch bends part of that lost fall into the arc.
// The result never exceeds the speed the spider arrived with.
function catchSwing(fighter, offset, direction) {
  const air = fighter.air;
  const angle = Math.atan2(fighter.x + offset[0] - air.anchorX, air.anchorY - (air.y + offset[1]));
  const speed = Math.hypot(air.vx, air.vy);
  const tangent = air.vx * Math.cos(angle) + air.vy * Math.sin(angle);
  const lost = Math.sqrt(Math.max(0, speed * speed - tangent * tangent));
  const swing = clamp(tangent + direction * lost * AIR.catchRedirect, -speed, speed);
  air.vx = swing * Math.cos(angle);
  air.vy = swing * Math.sin(angle);
}
const lineLength = ({ x, air }, offset) =>
  Math.hypot(x + offset[0] - air.anchorX, air.y + offset[1] - air.anchorY);
// Letting go keeps every bit of the arc's speed. The spider flies until it falls,
// casts again to chain the next swing, or carries up into a twig and grabs it.
function fling(fighter) {
  const air = fighter.air;
  const speed = Math.hypot(air.vx, air.vy) || 1;
  const boost = Math.min(AIR.flingBoost, AIR.maxSwingSpeed / speed);
  Object.assign(air, {
    mode: 'falling',
    flung: true,
    ticks: 0,
    animationTicks: 0,
    retrievalTicks: 0,
    releaseY: Math.max(air.y, air.targetY),
    vx: air.vx * boost,
    vy: air.vy * boost,
  });
}
// Throw the line ahead of the motion, so it pulls through a full arc.
function castLead(fighter, direction, height) {
  const ahead = fighter.air.vx * AIR.leadTime + direction * AIR.leadSteer;
  const limit = Math.min(AIR.maxLead, height * 0.85);
  return clamp(ahead, -limit, limit);
}
// Where the grip would finish, kept on the rail whose silk supports the spider;
// crossing to another height requires a fresh cast.
function gripPoint(fighter, other, index) {
  const glide = fighter.x + fighter.air.vx * AIR.reattachTicks * DT;
  const landing = clampToStick(legalX(fighter, other, index, glide), fighter.x, fighter.stage);
  return stickHeight(landing, fighter.stage) === fighter.air.targetY
    ? landing
    : clampToStick(fighter.x, fighter.x, fighter.stage);
}
// A winch must resolve the top somehow; a swing or fling only grabs a twig that
// is really there, with room, and otherwise carries on through.
function canGrab(fighter, other, index, direction) {
  const { air, stage } = fighter;
  if (air.mode === 'reeling') return true;
  // Steering means keep flying; easing off reaches for the twig.
  if (direction) return false;
  if (air.vy < -2 || stickHeight(fighter.x, stage) !== air.targetY) return false;
  const [low, high] = stickAt(fighter.x, stage);
  if (fighter.x < low || fighter.x > high) return false;
  const landing = gripPoint(fighter, other, index);
  return (
    !sameStick(landing, other.x, stage) || Math.abs(landing - other.x) >= RULES.separation - 1e-9
  );
}
// A flung spider arrives without a line; give the grip a short one overhead.
function grabTwig(fighter, offset) {
  const air = fighter.air;
  air.flung = false;
  air.anchorX = clampToTwig(fighter.x + offset[0], fighter.x, fighter.stage);
  air.anchorZ = offset[2];
  air.anchorY = stickSurfaceY(air.anchorX, air.anchorZ, fighter.stage, air.targetY);
  return 'reeling';
}
// Hold at the top while there is nowhere to grip. An opponent can leave no way
// back, so without progress the line gives way and the player can cast again.
function strand(fighter, reason, clearDirection) {
  const air = fighter.air;
  // Measure from the furthest point reached, so reversing a fast swing counts but
  // jittering against an opponent does not.
  const start = air.strandedTicks ? air.strandedX : fighter.x;
  const progress = (fighter.x - start) * clearDirection;
  // Drifting off a crowded twig end only leads into the gap, so it never counts.
  const returning = reason === 'height' && progress > 0.3;
  Object.assign(air, {
    blocked: true,
    blockReason: reason,
    clearDirection,
    strandedTicks: returning ? 0 : air.strandedTicks + 1,
    strandedX: returning || progress < 0 ? fighter.x : start,
  });
  if (air.strandedTicks < AIR.strandedTicks) return;
  Object.assign(air, {
    mode: 'falling',
    ticks: 0,
    animationTicks: 0,
    retrievalTicks: 0,
    strandedTicks: 0,
    releaseY: air.y,
    vy: 0,
    blocked: false,
    blockReason: null,
    clearDirection: 0,
  });
}
// The way out from beneath an opponent: the nearer side, unless the twig ends
// before there is room to land there.
function openSide(fighter, other, index) {
  const away = Math.sign(fighter.x - other.x) || -fighter.forward;
  const room = landingSeparation(fighter, other);
  const [low, high] = legalBounds(fighter, other, index);
  const [twigLow, twigHigh] = stickAt(other.x, fighter.stage);
  const fits = (side, from, to) => {
    const x = other.x + side * room;
    return x >= from - 1e-9 && x <= to + 1e-9;
  };
  return (
    [away, -away].find((side) => fits(side, twigLow, twigHigh) && fits(side, low, high)) ??
    [away, -away].find((side) => fits(side, low, high)) ??
    0
  );
}
export function advanceAerial(fighter, other, index, action) {
  const air = fighter.air;
  if (isAttached(fighter)) return false;
  air.blocked = false;
  air.blockReason = null;
  air.clearDirection = 0;
  fighter.velocity = 0;
  fighter.dashRemaining = 0;
  fighter.cooldown = Math.max(0, fighter.cooldown - DT);
  const offset = outletOffset(fighter);
  const direction = Number.isFinite(action.direction) ? Math.sign(action.direction) : 0;
  if (action.web && air.mode === 'swinging' && air.ticks >= AIR.releaseTicks) fling(fighter);
  else if (action.web && ['falling', 'grounded'].includes(air.mode)) {
    const target = silkTarget(fighter.x + offset[0], air.y + offset[1], fighter.stage);
    if (!target) return true;
    air.mode = 'deploying';
    air.ticks = 0;
    air.retrievalTicks = 0;
    air.strandedTicks = 0;
    // Silk is fired from the spinneret at the moment of the cast, so the anchor
    // follows the current position rather than the earlier drop point. A
    // moving spider otherwise attaches to a rope angled behind it, which turns
    // most of its forward speed into radial tension and kills the swing.
    air.lead = castLead(fighter, direction, target.y - air.y);
    air.flung = false;
    air.anchorX = clamp(fighter.x + offset[0] + air.lead, ...target.body);
    air.targetY = target.y;
    air.anchorZ = offset[2];
    air.anchorY = stickSurfaceY(air.anchorX, air.anchorZ, fighter.stage, air.targetY);
    air.landingX = fighter.x;
  }
  if (air.mode === 'deploying') {
    const target = silkTarget(fighter.x + offset[0], air.y + offset[1], fighter.stage);
    if (target) {
      air.anchorX = clamp(fighter.x + offset[0] + air.lead, ...target.body);
      air.targetY = target.y;
    }
    air.anchorY = stickSurfaceY(air.anchorX, air.anchorZ, fighter.stage, air.targetY);
  }
  if (air.mode === 'grounded') return true;
  air.ticks++;
  air.animationTicks = (air.animationTicks ?? 0) + 1;
  if (
    ['deploying', 'swinging', 'reeling', 'reattaching'].includes(air.mode) &&
    air.y > AIR.groundY + 0.6
  )
    air.retrievalTicks = (air.retrievalTicks ?? 0) + 1;
  if (air.mode === 'reattaching') {
    const t = Math.min(1, air.ticks / AIR.reattachTicks);
    const fall = (1 - t) * (1 - t);
    const x = air.startX + (air.landingX - air.startX) * t;
    fighter.x = air.tightGrip ? x : legalX(fighter, other, index, x);
    // Quadratic fall matches the reel's vertical speed on the first grip tick,
    // so the winch decelerates into the twig instead of stopping dead.
    air.y = air.targetY + (air.startY - air.targetY) * fall;
    air.vx = 0;
    air.vy = 0;
    air.ropeLength = Math.hypot(
      fighter.x + offset[0] - air.anchorX,
      air.y + offset[1] - air.anchorY,
    );
    if (t === 1) {
      const exitVx = air.exitVx;
      fighter.air = createAir(air.targetY);
      fighter.velocity = exitVx;
    }
    return true;
  }
  // The completed cast attaches before physics so the swing continues on this
  // tick with the momentum the taut line leaves it.
  if (
    air.mode === 'deploying' &&
    air.ticks >= AIR.deployTicks &&
    (!direction || air.y <= AIR.groundY || lineLength(fighter, offset) >= AIR.minSwingRope)
  ) {
    air.ropeLength = Math.hypot(
      fighter.x + offset[0] - air.anchorX,
      air.y + offset[1] - air.anchorY,
    );
    catchSwing(fighter, offset, direction);
    air.mode = 'swinging';
    air.ticks = 0;
    air.reelRamp = 0;
  }
  if (air.mode === 'swinging') {
    advancePendulum(fighter, other, index, offset, direction);
  } else if (air.mode === 'reeling') {
    advanceReeling(fighter, other, index, offset, direction);
  } else {
    air.vx = clamp(
      (air.vx + direction * AIR.fallSteer * DT) * Math.exp(-0.12 * DT),
      -Math.max(AIR.maxDriftSpeed, Math.abs(air.vx)),
      Math.max(AIR.maxDriftSpeed, Math.abs(air.vx)),
    );
    air.vy = Math.max(-AIR.terminalSpeed, air.vy - AIR.gravity * DT);
    const x = fighter.x + air.vx * DT;
    fighter.x = legalX(fighter, other, index, x);
    if (fighter.x !== x) air.vx = 0;
    air.y = Math.max(AIR.groundY, Math.min(air.releaseY - 0.001, air.y + air.vy * DT));
    if (air.y === AIR.groundY) {
      air.vy = 0;
      if (air.mode === 'falling') {
        air.mode = 'grounded';
        air.vx = 0;
      }
    }
  }
  // Holding a direction swings for as long as the player likes. Otherwise the
  // powered climb engages once the arc has had time to develop and stops
  // fighting downward momentum: switch on the upswing, or after a motionless
  // hang, or at the swing limit. The winch then eases in over a few ticks.
  if (air.mode === 'swinging') {
    const speed = Math.hypot(air.vx, air.vy);
    if (
      air.ticks >= AIR.swingTicks ||
      (!direction && air.ticks >= AIR.swingMinTicks && (air.vy >= AIR.reelEngageVy || speed < 0.4))
    ) {
      air.mode = 'reeling';
      air.ticks = 0;
      // Begin the winch at the swing's current upward speed so the handoff has
      // no vertical velocity step; it then eases on to the full reel speed.
      air.reelRamp = smoothInverse(clamp(Math.max(0, air.vy) / AIR.reelSpeed, 0, 1));
    }
  }
  const arriving =
    air.mode === 'reeling' || (air.mode === 'swinging' && air.ticks > 8) || air.flung;
  if (arriving && air.y >= air.targetY - 0.28 && canGrab(fighter, other, index, direction)) {
    air.mode = air.mode === 'falling' ? grabTwig(fighter, offset) : air.mode;
    // A low anchor cannot hoist a spider onto a higher twig. Keep steering
    // available instead of interpolating a long jump back across the gap.
    if (stickHeight(fighter.x, fighter.stage) !== air.targetY) {
      strand(fighter, 'height', Math.sign(air.anchorX - fighter.x));
      return true;
    }
    // Finish the grip where the swing and steering actually left the spider,
    // letting a little lateral momentum glide out, instead of dragging it back
    // to the cast point during the grip.
    const landing = gripPoint(fighter, other, index);
    const onSameTwig = sameStick(landing, other.x, fighter.stage);
    if (onSameTwig && Math.abs(landing - other.x) < RULES.separation - 1e-9) {
      strand(fighter, 'crowded', Math.sign(fighter.x - other.x) || -fighter.forward);
      return true;
    }
    air.mode = 'reattaching';
    air.ticks = 0;
    air.startX = fighter.x;
    air.startY = air.y;
    air.exitVx = air.vx;
    air.landingX = landing;
    // At a twig end only body spacing may be left; tails then briefly overlap.
    air.tightGrip = Math.abs(legalX(fighter, other, index, landing) - landing) > 1e-9;
  }
  if (air.blocked) air.clearDirection = openSide(fighter, other, index);
  return true;
}
