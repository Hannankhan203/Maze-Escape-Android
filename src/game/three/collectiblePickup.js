import { COLLECTIBLE_TYPES } from '../mechanics/collectiblesConfig';
import { PLAYER_RADIUS } from '../world/worldCoords';
import { DEFAULT_PLAYER_MODEL_CONFIG } from './buildPlayer';

/**
 * Authoritative physical collision capsule height for the player character.
 * Matches `DEFAULT_PLAYER_MODEL_CONFIG.height` (1.80m) so vertical overlap
 * checks reflect the actual 3D character body from feet (`y`) to crown (`y + 1.80m`).
 */
export const PLAYER_CAPSULE_HEIGHT = DEFAULT_PLAYER_MODEL_CONFIG.height;

/**
 * Calibrated 3D pickup collider dimensions (`radius`, `halfHeight`) for every
 * collectible type. Sized around each mesh's aura, halo, and high-contrast
 * bounding volume (`width ~ 0.84m`) so the combined player + collectible reach
 * (`0.75 + 0.54..0.58 = 1.29..1.33m`) covers the entire walkable 4.0m corridor
 * width (`[-1.25m, +1.25m]`) on first contact without crossing adjacent walls (`2.0m`).
 */
export const COLLECTIBLE_COLLIDER_SPECS = Object.freeze({
  [COLLECTIBLE_TYPES.HEALTH_CAPSULE]: Object.freeze({
    radius: 0.54,
    halfHeight: 0.44,
  }),
  [COLLECTIBLE_TYPES.SOUL_SHARDS]: Object.freeze({
    radius: 0.55,
    halfHeight: 0.45,
  }),
  [COLLECTIBLE_TYPES.SPECTRAL_COMPASS]: Object.freeze({
    radius: 0.55,
    halfHeight: 0.42,
  }),
  [COLLECTIBLE_TYPES.PHANTOM_VEIL]: Object.freeze({
    radius: 0.55,
    halfHeight: 0.42,
  }),
  [COLLECTIBLE_TYPES.ENERGY_CELL]: Object.freeze({
    radius: 0.54,
    halfHeight: 0.44,
  }),
  [COLLECTIBLE_TYPES.WARDING_CHARM]: Object.freeze({
    radius: 0.55,
    halfHeight: 0.42,
  }),
  [COLLECTIBLE_TYPES.TIME_FRAGMENT]: Object.freeze({
    radius: 0.57,
    halfHeight: 0.46,
  }),
  [COLLECTIBLE_TYPES.WATCHERS_EYE]: Object.freeze({
    radius: 0.56,
    halfHeight: 0.44,
  }),
  [COLLECTIBLE_TYPES.ECHO_PULSE]: Object.freeze({
    radius: 0.57,
    halfHeight: 0.46,
  }),
  [COLLECTIBLE_TYPES.SPIRIT_LANTERN]: Object.freeze({
    radius: 0.54,
    halfHeight: 0.44,
  }),
  [COLLECTIBLE_TYPES.ECHO_REVEAL]: Object.freeze({
    radius: 0.55,
    halfHeight: 0.42,
  }),
  [COLLECTIBLE_TYPES.FLARE_AMMO]: Object.freeze({
    radius: 0.55,
    halfHeight: 0.42,
  }),
  resonance_keycard: Object.freeze({
    radius: 0.58,
    halfHeight: 0.48,
  }),
});

export const DEFAULT_COLLECTIBLE_COLLIDER_SPEC = Object.freeze({
  radius: 0.55,
  halfHeight: 0.44,
});

const OVERLAP_EPSILON = 1e-6;
const BROADPHASE_MARGIN = 0.02;

export function getCollectibleColliderSpec(type) {
  if (typeof type === 'string' && type in COLLECTIBLE_COLLIDER_SPECS) {
    return COLLECTIBLE_COLLIDER_SPECS[type];
  }
  return DEFAULT_COLLECTIBLE_COLLIDER_SPEC;
}

/**
 * Allocates an instance-owned scratch bundle for zero-allocation calls to
 * `testPlayerCollectibleOverlap` and `testSweptPlayerCollectibleOverlap`.
 * Callers must own and dispose/reset their own instance (never share globally).
 */
export function createCollectibleOverlapScratch() {
  return {
    cap0: {
      x: 0,
      y: 0,
      z: 0,
      radius: PLAYER_RADIUS,
      height: PLAYER_CAPSULE_HEIGHT,
      minY: 0,
      maxY: PLAYER_CAPSULE_HEIGHT,
      spineBottomY: PLAYER_RADIUS,
      spineTopY: PLAYER_CAPSULE_HEIGHT - PLAYER_RADIUS,
    },
    cap1: {
      x: 0,
      y: 0,
      z: 0,
      radius: PLAYER_RADIUS,
      height: PLAYER_CAPSULE_HEIGHT,
      minY: 0,
      maxY: PLAYER_CAPSULE_HEIGHT,
      spineBottomY: PLAYER_RADIUS,
      spineTopY: PLAYER_CAPSULE_HEIGHT - PLAYER_RADIUS,
    },
    col1: {
      x: 0,
      y: 0,
      z: 0,
      radius: DEFAULT_COLLECTIBLE_COLLIDER_SPEC.radius,
      halfHeight: DEFAULT_COLLECTIBLE_COLLIDER_SPEC.halfHeight,
      minY: 0,
      maxY: 0,
      spineBottomY: 0,
      spineTopY: 0,
    },
  };
}

/**
 * Allocates an instance-owned contact result buffer for zero-allocation overlap checks.
 */
export function createCollectibleContactResult() {
  return {
    overlapping: false,
    toi: 1,
    distance: Infinity,
    contactThreshold: 0,
    penetration: 0,
    horizontalDistance: Infinity,
    verticalGap: Infinity,
  };
}

function writeMissResult(out, includeToi) {
  if (out && typeof out === 'object') {
    out.overlapping = false;
    if (includeToi) {
      out.toi = 1;
    }
    out.distance = Infinity;
    out.contactThreshold = 0;
    out.penetration = 0;
    out.horizontalDistance = Infinity;
    out.verticalGap = Infinity;
    return out;
  }
  if (includeToi) {
    return {
      overlapping: false,
      toi: 1,
      distance: Infinity,
      contactThreshold: 0,
      penetration: 0,
      horizontalDistance: Infinity,
      verticalGap: Infinity,
    };
  }
  return {
    overlapping: false,
    distance: Infinity,
    contactThreshold: 0,
    penetration: 0,
    horizontalDistance: Infinity,
    verticalGap: Infinity,
  };
}

export function getPlayerCollisionCapsule(worldPos, options = {}, out = null) {
  if (
    !worldPos ||
    !Number.isFinite(worldPos.x) ||
    !Number.isFinite(worldPos.z)
  ) {
    return null;
  }

  const radius =
    Number.isFinite(options?.playerRadius) && options.playerRadius > 0
      ? options.playerRadius
      : PLAYER_RADIUS;
  const height =
    Number.isFinite(options?.playerHeight) && options.playerHeight > 0
      ? options.playerHeight
      : PLAYER_CAPSULE_HEIGHT;
  const baseY = Number.isFinite(worldPos.y) ? worldPos.y : 0;

  const halfHeight = height * 0.5;
  const capOffset = Math.min(radius, halfHeight);
  const spineBottomY = baseY + capOffset;
  const spineTopY = baseY + Math.max(capOffset, height - capOffset);

  if (out && typeof out === 'object') {
    out.x = worldPos.x;
    out.y = baseY;
    out.z = worldPos.z;
    out.radius = radius;
    out.height = height;
    out.minY = baseY;
    out.maxY = baseY + height;
    out.spineBottomY = spineBottomY;
    out.spineTopY = spineTopY;
    return out;
  }

  return {
    x: worldPos.x,
    y: baseY,
    z: worldPos.z,
    radius,
    height,
    minY: baseY,
    maxY: baseY + height,
    spineBottomY,
    spineTopY,
  };
}

export function getCollectibleWorldCollider(entry, out = null) {
  if (!entry || typeof entry !== 'object') return null;

  const meshPos = entry.mesh?.position;
  const fallbackPos = entry.worldPos;
  const x = Number.isFinite(meshPos?.x)
    ? meshPos.x
    : Number.isFinite(fallbackPos?.x)
      ? fallbackPos.x
      : NaN;
  const y = Number.isFinite(meshPos?.y)
    ? meshPos.y
    : Number.isFinite(fallbackPos?.y)
      ? fallbackPos.y
      : Number.isFinite(entry.mesh?.userData?.baseY)
        ? entry.mesh.userData.baseY
        : 0.92;
  const z = Number.isFinite(meshPos?.z)
    ? meshPos.z
    : Number.isFinite(fallbackPos?.z)
      ? fallbackPos.z
      : NaN;

  if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) {
    return null;
  }

  const baseSpec = getCollectibleColliderSpec(
    entry.type || entry.mesh?.userData?.type
  );
  const radius =
    Number.isFinite(entry.collider?.radius) && entry.collider.radius > 0
      ? entry.collider.radius
      : baseSpec.radius;
  const halfHeight =
    Number.isFinite(entry.collider?.halfHeight) && entry.collider.halfHeight > 0
      ? entry.collider.halfHeight
      : baseSpec.halfHeight;
  const spineHalfLength = Math.max(0, halfHeight - radius);

  if (out && typeof out === 'object') {
    out.x = x;
    out.y = y;
    out.z = z;
    out.radius = radius;
    out.halfHeight = halfHeight;
    out.minY = y - halfHeight;
    out.maxY = y + halfHeight;
    out.spineBottomY = y - spineHalfLength;
    out.spineTopY = y + spineHalfLength;
    return out;
  }

  return {
    x,
    y,
    z,
    radius,
    halfHeight,
    minY: y - halfHeight,
    maxY: y + halfHeight,
    spineBottomY: y - spineHalfLength,
    spineTopY: y + spineHalfLength,
  };
}

/**
 * Exact, conservative squared-distance broadphase (zero `Math.sqrt` calls,
 * zero heap allocations) for rejecting collectibles that cannot possibly
 * overlap the swept player capsule over `t in [0, 1]`.
 *
 * Accounts for player sweep segment (`prevPlayerPos -> currPlayerPos`),
 * moving/magnetized collectible segment (`options.prevItemPos -> currItemPos`),
 * player capsule radius/height, and collectible radius/half-height.
 */
export function canSweptPlayerCollectibleOverlapBroadphase(
  prevPlayerPos,
  currPlayerPos,
  entry,
  options = null
) {
  if (!entry || typeof entry !== 'object') return false;

  const hasPrev = Boolean(
    prevPlayerPos &&
      Number.isFinite(prevPlayerPos.x) &&
      Number.isFinite(prevPlayerPos.z)
  );
  const hasCurr = Boolean(
    currPlayerPos &&
      Number.isFinite(currPlayerPos.x) &&
      Number.isFinite(currPlayerPos.z)
  );
  if (!hasPrev && !hasCurr) return false;

  const startPos = hasPrev ? prevPlayerPos : currPlayerPos;
  const endPos = hasCurr ? currPlayerPos : prevPlayerPos;

  let c1x;
  let c1y;
  let c1z;
  let colRadius;
  let colHalfHeight;

  if (Number.isFinite(entry.radius) && Number.isFinite(entry.spineBottomY)) {
    c1x = entry.x;
    c1y = entry.y;
    c1z = entry.z;
    colRadius = entry.radius;
    colHalfHeight = entry.halfHeight;
  } else {
    const meshPos = entry.mesh?.position;
    const fallbackPos = entry.worldPos;
    c1x = Number.isFinite(meshPos?.x)
      ? meshPos.x
      : Number.isFinite(fallbackPos?.x)
        ? fallbackPos.x
        : NaN;
    c1y = Number.isFinite(meshPos?.y)
      ? meshPos.y
      : Number.isFinite(fallbackPos?.y)
        ? fallbackPos.y
        : Number.isFinite(entry.mesh?.userData?.baseY)
          ? entry.mesh.userData.baseY
          : 0.92;
    c1z = Number.isFinite(meshPos?.z)
      ? meshPos.z
      : Number.isFinite(fallbackPos?.z)
        ? fallbackPos.z
        : NaN;
    if (!Number.isFinite(c1x) || !Number.isFinite(c1y) || !Number.isFinite(c1z)) {
      return false;
    }
    const baseSpec = getCollectibleColliderSpec(
      entry.type || entry.mesh?.userData?.type
    );
    colRadius =
      Number.isFinite(entry.collider?.radius) && entry.collider.radius > 0
        ? entry.collider.radius
        : baseSpec.radius;
    colHalfHeight =
      Number.isFinite(entry.collider?.halfHeight) && entry.collider.halfHeight > 0
        ? entry.collider.halfHeight
        : baseSpec.halfHeight;
  }

  const playerRadius =
    Number.isFinite(options?.playerRadius) && options.playerRadius > 0
      ? options.playerRadius
      : PLAYER_RADIUS;
  const playerHeight =
    Number.isFinite(options?.playerHeight) && options.playerHeight > 0
      ? options.playerHeight
      : PLAYER_CAPSULE_HEIGHT;

  const prevItem = options?.prevItemPos;
  const c0x = Number.isFinite(prevItem?.x) ? prevItem.x : c1x;
  const c0y = Number.isFinite(prevItem?.y) ? prevItem.y : c1y;
  const c0z = Number.isFinite(prevItem?.z) ? prevItem.z : c1z;

  // Conservative horizontal swept-segment closest squared distance (no Math.sqrt)
  const dx0 = startPos.x - c0x;
  const dz0 = startPos.z - c0z;
  const dx1 = endPos.x - c1x;
  const dz1 = endPos.z - c1z;
  const vx = dx1 - dx0;
  const vz = dz1 - dz0;

  let minHorizDistSq;
  const segLenSq = vx * vx + vz * vz;
  if (segLenSq <= 1e-12) {
    minHorizDistSq = dx1 * dx1 + dz1 * dz1;
  } else {
    let t = -(dx0 * vx + dz0 * vz) / segLenSq;
    if (t < 0) t = 0;
    else if (t > 1) t = 1;
    const rx = dx0 + vx * t;
    const rz = dz0 + vz * t;
    minHorizDistSq = rx * rx + rz * rz;
  }

  const maxReach = playerRadius + colRadius + BROADPHASE_MARGIN;
  if (minHorizDistSq > maxReach * maxReach) {
    return false;
  }

  // Conservative vertical swept-interval overlap check (handles oblate/tall colliders)
  const p0y = Number.isFinite(startPos.y) ? startPos.y : 0;
  const p1y = Number.isFinite(endPos.y) ? endPos.y : 0;
  const playerMinY = (p0y < p1y ? p0y : p1y) - BROADPHASE_MARGIN;
  const playerMaxY = (p0y > p1y ? p0y : p1y) + playerHeight + BROADPHASE_MARGIN;
  const colVerticalHalf = colHalfHeight > colRadius ? colHalfHeight : colRadius;
  const itemMinY = (c0y < c1y ? c0y : c1y) - colVerticalHalf;
  const itemMaxY = (c0y > c1y ? c0y : c1y) + colVerticalHalf;

  if (itemMinY > playerMaxY || playerMinY > itemMaxY) {
    return false;
  }

  return true;
}

export function testPlayerCollectibleOverlap(playerPos, entry, options = {}) {
  const scratch = options?.scratch || null;
  const out = options?.out || null;
  const capsule = getPlayerCollisionCapsule(
    playerPos,
    options,
    scratch ? scratch.cap1 : null
  );
  const collider =
    entry && Number.isFinite(entry.radius) && Number.isFinite(entry.spineBottomY)
      ? entry
      : getCollectibleWorldCollider(entry, scratch ? scratch.col1 : null);

  if (!capsule || !collider) {
    return writeMissResult(out, false);
  }

  const dx = capsule.x - collider.x;
  const dz = capsule.z - collider.z;
  const horizontalDistance = Math.hypot(dx, dz);

  let spineDy = 0;
  if (collider.spineBottomY > capsule.spineTopY) {
    spineDy = collider.spineBottomY - capsule.spineTopY;
  } else if (capsule.spineBottomY > collider.spineTopY) {
    spineDy = capsule.spineBottomY - collider.spineTopY;
  }

  let verticalGap = 0;
  if (collider.minY > capsule.maxY) {
    verticalGap = collider.minY - capsule.maxY;
  } else if (capsule.minY > collider.maxY) {
    verticalGap = capsule.minY - collider.maxY;
  }

  const contactThreshold = capsule.radius + collider.radius;
  const distance = Math.hypot(horizontalDistance, spineDy);
  const overlapping = distance <= contactThreshold + OVERLAP_EPSILON;
  const penetration = overlapping ? Math.max(0, contactThreshold - distance) : 0;

  if (out && typeof out === 'object') {
    out.overlapping = overlapping;
    out.distance = distance;
    out.contactThreshold = contactThreshold;
    out.penetration = penetration;
    out.horizontalDistance = horizontalDistance;
    out.verticalGap = verticalGap;
    return out;
  }

  return {
    overlapping,
    distance,
    contactThreshold,
    penetration,
    horizontalDistance,
    verticalGap,
  };
}

/**
 * Analytical continuous collision detection (CCD) for a moving player collision
 * capsule sweeping linearly from `prevPlayerPos` to `currPlayerPos` against a
 * collectible's compact 3D pickup collider (which may itself move from
 * `options.prevItemPos` to its current position when magnetized).
 */
export function testSweptPlayerCollectibleOverlap(
  prevPlayerPos,
  currPlayerPos,
  entry,
  options = {}
) {
  const scratch = options?.scratch || null;
  const out = options?.out || null;

  const startPos =
    prevPlayerPos &&
    Number.isFinite(prevPlayerPos.x) &&
    Number.isFinite(prevPlayerPos.z)
      ? prevPlayerPos
      : currPlayerPos;
  const endPos =
    currPlayerPos &&
    Number.isFinite(currPlayerPos.x) &&
    Number.isFinite(currPlayerPos.z)
      ? currPlayerPos
      : startPos;

  const cap0 = getPlayerCollisionCapsule(
    startPos,
    options,
    scratch ? scratch.cap0 : null
  );
  const cap1 = getPlayerCollisionCapsule(
    endPos,
    options,
    scratch ? scratch.cap1 : null
  );
  const col1 =
    entry && Number.isFinite(entry.radius) && Number.isFinite(entry.spineBottomY)
      ? entry
      : getCollectibleWorldCollider(entry, scratch ? scratch.col1 : null);

  if (!cap0 || !cap1 || !col1) {
    return writeMissResult(out, true);
  }

  const prevItem = options?.prevItemPos;
  const c0x = Number.isFinite(prevItem?.x) ? prevItem.x : col1.x;
  const c0y = Number.isFinite(prevItem?.y) ? prevItem.y : col1.y;
  const c0z = Number.isFinite(prevItem?.z) ? prevItem.z : col1.z;

  const spineHalfC = Math.max(0, col1.halfHeight - col1.radius);
  const contactThreshold = cap1.radius + col1.radius;
  const thresholdSq = (contactThreshold + OVERLAP_EPSILON) ** 2;

  const dx0 = cap0.x - c0x;
  const dz0 = cap0.z - c0z;
  const vx = cap1.x - col1.x - dx0;
  const vz = cap1.z - col1.z - dz0;

  const topGap0 = c0y - spineHalfC - cap0.spineTopY;
  const topGap1 = col1.y - spineHalfC - cap1.spineTopY;
  const topSlope = topGap1 - topGap0;

  const botGap0 = cap0.spineBottomY - (c0y + spineHalfC);
  const botGap1 = cap1.spineBottomY - (col1.y + spineHalfC);
  const botSlope = botGap1 - botGap0;

  if (
    Math.abs(vx) < 1e-12 &&
    Math.abs(vz) < 1e-12 &&
    Math.abs(topSlope) < 1e-12 &&
    Math.abs(botSlope) < 1e-12
  ) {
    const staticRes = testPlayerCollectibleOverlap(endPos, col1, options);
    if (out && typeof out === 'object') {
      out.toi = staticRes.overlapping ? 0 : 1;
      return out;
    }
    return {
      ...staticRes,
      toi: staticRes.overlapping ? 0 : 1,
    };
  }

  // Build up to 3 piecewise-linear intervals on the stack (zero array allocations)
  let k0 = 0;
  let k1 = 1;
  let k2 = 1;
  let k3 = 1;
  let segCount = 1;
  if (Math.abs(topSlope) > 1e-12) {
    const tTop = -topGap0 / topSlope;
    if (tTop > 1e-9 && tTop < 1 - 1e-9) {
      k1 = tTop;
      segCount = 2;
    }
  }
  if (Math.abs(botSlope) > 1e-12) {
    const tBot = -botGap0 / botSlope;
    if (tBot > 1e-9 && tBot < 1 - 1e-9) {
      if (segCount === 1) {
        k1 = tBot;
        segCount = 2;
      } else if (tBot < k1) {
        k2 = k1;
        k1 = tBot;
        segCount = 3;
      } else {
        k2 = tBot;
        segCount = 3;
      }
    }
  }
  if (segCount === 2) {
    k2 = 1;
  } else if (segCount === 3) {
    k3 = 1;
  }

  let bestDistSq = Infinity;
  let bestT = 1;

  for (let i = 0; i < segCount; i += 1) {
    const ta = i === 0 ? k0 : i === 1 ? k1 : k2;
    const tb = i === 0 ? k1 : i === 1 ? k2 : k3;
    if (tb - ta < 1e-12) continue;

    const tm = 0.5 * (ta + tb);
    const topMid = topGap0 + topSlope * tm;
    const botMid = botGap0 + botSlope * tm;

    let dy0 = 0;
    let vy = 0;
    if (topMid > 0) {
      dy0 = topGap0;
      vy = topSlope;
    } else if (botMid > 0) {
      dy0 = botGap0;
      vy = botSlope;
    }

    const qa = vx * vx + vz * vz + vy * vy;
    const qb = 2 * (dx0 * vx + dz0 * vz + dy0 * vy);
    let tStar = ta;
    if (qa > 1e-12) {
      tStar = -qb / (2 * qa);
      if (tStar < ta) tStar = ta;
      else if (tStar > tb) tStar = tb;
    }

    const dxt = dx0 + vx * tStar;
    const dzt = dz0 + vz * tStar;
    const dyt = dy0 + vy * tStar;
    const distSq = dxt * dxt + dzt * dzt + dyt * dyt;

    if (distSq < bestDistSq) {
      bestDistSq = distSq;
      bestT = tStar;
    }
  }

  const bestDx = dx0 + vx * bestT;
  const bestDz = dz0 + vz * bestT;
  const horizontalDistance = Math.hypot(bestDx, bestDz);

  const playerMinY = cap0.minY + (cap1.minY - cap0.minY) * bestT;
  const playerMaxY = cap0.maxY + (cap1.maxY - cap0.maxY) * bestT;
  const itemCenterY = c0y + (col1.y - c0y) * bestT;
  const itemMinY = itemCenterY - col1.halfHeight;
  const itemMaxY = itemCenterY + col1.halfHeight;

  let verticalGap = 0;
  if (itemMinY > playerMaxY) {
    verticalGap = itemMinY - playerMaxY;
  } else if (playerMinY > itemMaxY) {
    verticalGap = playerMinY - itemMaxY;
  }

  const distance = Math.sqrt(Math.max(0, bestDistSq));
  const overlapping = bestDistSq <= thresholdSq;
  const penetration = overlapping ? Math.max(0, contactThreshold - distance) : 0;

  if (out && typeof out === 'object') {
    out.overlapping = overlapping;
    out.toi = bestT;
    out.distance = distance;
    out.contactThreshold = contactThreshold;
    out.penetration = penetration;
    out.horizontalDistance = horizontalDistance;
    out.verticalGap = verticalGap;
    return out;
  }

  return {
    overlapping,
    toi: bestT,
    distance,
    contactThreshold,
    penetration,
    horizontalDistance,
    verticalGap,
  };
}
