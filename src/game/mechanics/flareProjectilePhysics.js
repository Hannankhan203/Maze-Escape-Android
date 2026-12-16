import { CELL_TYPES } from '../generation/mazeConfig.js';
import {
  FLARE_PROJECTILE_RADIUS,
  getEnemyFlareHitDimensions,
  traceMazeEnvironmentRay,
} from './flareGunConfig.js';

const EPSILON = 1e-6;
const TMP_ORIGIN = { x: 0, y: 0, z: 0 };
const TMP_DIR = { x: 0, y: 0, z: -1 };
const TMP_RAY_HIT = {
  hit: false,
  distance: 0,
  hitType: null,
  x: 0,
  y: 0,
  z: 0,
  nx: 0,
  ny: 0,
  nz: 0,
};

function isColliderCircle(col) {
  return col.shape === 'circle' || col.kind === 'circle';
}

function intersectSegmentCollider3D(p0, p1, col, radius = FLARE_PROJECTILE_RADIUS) {
  if (!col || col.enabled === false || col.traversable || col.enemyOnly) {
    return null;
  }

  const minY = (Number.isFinite(col.minY) ? col.minY : 0) - radius;
  const rawTop = Number.isFinite(col.maxY)
    ? col.maxY
    : Number.isFinite(col.height) && col.height > 0
      ? (Number.isFinite(col.minY) ? col.minY : 0) + col.height
      : 2.75;
  const maxY = rawTop + radius;

  const dx = p1.x - p0.x;
  const dy = p1.y - p0.y;
  const dz = p1.z - p0.z;

  let tMin = 0;
  let tMax = 1;

  if (Math.abs(dy) <= EPSILON) {
    if (p0.y < minY || p0.y > maxY) return null;
  } else {
    let ty1 = (minY - p0.y) / dy;
    let ty2 = (maxY - p0.y) / dy;
    if (ty1 > ty2) {
      const tmp = ty1;
      ty1 = ty2;
      ty2 = tmp;
    }
    if (ty1 > tMin) tMin = ty1;
    if (ty2 < tMax) tMax = ty2;
    if (tMin > tMax) return null;
  }

  const cx = Number.isFinite(col.cx) ? col.cx : Number.isFinite(col.x) ? col.x : 0;
  const cz = Number.isFinite(col.cz) ? col.cz : Number.isFinite(col.z) ? col.z : 0;

  if (isColliderCircle(col)) {
    const r = (Number(col.radius) || 0.25) + radius;
    const fx = p0.x - cx;
    const fz = p0.z - cz;
    const a = dx * dx + dz * dz;
    if (a <= EPSILON) {
      return fx * fx + fz * fz <= r * r ? tMin : null;
    }
    const b = 2 * (fx * dx + fz * dz);
    const c = fx * fx + fz * fz - r * r;
    const disc = b * b - 4 * a * c;
    if (disc < 0) return null;
    const sqrtDisc = Math.sqrt(disc);
    const tc1 = (-b - sqrtDisc) / (2 * a);
    const tc2 = (-b + sqrtDisc) / (2 * a);
    if (tc1 > tMin) tMin = tc1;
    if (tc2 < tMax) tMax = tc2;
    if (tMin > tMax || tMax < 0 || tMin > 1) return null;
    return Math.max(0, tMin);
  }

  const rawHalfW = Number.isFinite(col.localHalfW) ? col.localHalfW : col.halfW;
  const rawHalfD = Number.isFinite(col.localHalfD) ? col.localHalfD : col.halfD;

  if (Number.isFinite(rawHalfW) && Number.isFinite(rawHalfD)) {
    const ux = Number.isFinite(col.ux) ? col.ux : 1;
    const uz = Number.isFinite(col.uz) ? col.uz : 0;
    const vx = Number.isFinite(col.vx) ? col.vx : 0;
    const vz = Number.isFinite(col.vz) ? col.vz : 1;
    const hw = Math.max(0.05, rawHalfW) + radius;
    const hd = Math.max(0.05, rawHalfD) + radius;

    const rx = p0.x - cx;
    const rz = p0.z - cz;

    const pU = rx * ux + rz * uz;
    const dU = dx * ux + dz * uz;
    if (Math.abs(dU) <= EPSILON) {
      if (pU < -hw || pU > hw) return null;
    } else {
      let tu1 = (-hw - pU) / dU;
      let tu2 = (hw - pU) / dU;
      if (tu1 > tu2) {
        const tmp = tu1;
        tu1 = tu2;
        tu2 = tmp;
      }
      if (tu1 > tMin) tMin = tu1;
      if (tu2 < tMax) tMax = tu2;
      if (tMin > tMax) return null;
    }

    const pV = rx * vx + rz * vz;
    const dV = dx * vx + dz * vz;
    if (Math.abs(dV) <= EPSILON) {
      if (pV < -hd || pV > hd) return null;
    } else {
      let tv1 = (-hd - pV) / dV;
      let tv2 = (hd - pV) / dV;
      if (tv1 > tv2) {
        const tmp = tv1;
        tv1 = tv2;
        tv2 = tmp;
      }
      if (tv1 > tMin) tMin = tv1;
      if (tv2 < tMax) tMax = tv2;
      if (tMin > tMax) return null;
    }

    if (tMax < 0 || tMin > 1) return null;
    return Math.max(0, tMin);
  }

  return null;
}

function testColliderList(p0, p1, list, radius, minSegX, maxSegX, minSegZ, maxSegZ, best) {
  if (!Array.isArray(list) || list.length === 0) return;
  for (let i = 0; i < list.length; i += 1) {
    const col = list[i];
    if (!col || col.enabled === false || col.traversable || col.enemyOnly) continue;
    if (
      Number.isFinite(col.minX) &&
      Number.isFinite(col.maxX) &&
      Number.isFinite(col.minZ) &&
      Number.isFinite(col.maxZ)
    ) {
      if (
        col.maxX < minSegX ||
        col.minX > maxSegX ||
        col.maxZ < minSegZ ||
        col.minZ > maxSegZ
      ) {
        continue;
      }
    }
    const tProp = intersectSegmentCollider3D(p0, p1, col, radius);
    if (tProp !== null && tProp < best.t) {
      best.t = tProp;
      best.kind = col.isDoor ? 'door' : 'prop';
    }
  }
}

/**
 * Computes earliest swept obstacle hit along [p0 -> p1] against:
 * 1) Maze floor, ceiling, and solid walls (CELL_TYPES.WALL & outer boundary)
 * 2) Solid non-traversable vertical prop/door/hiding-spot colliders in propCollisionIndex
 */
export function findEarliestEnvironmentHit(
  p0,
  p1,
  maze,
  propIndex = null,
  radius = FLARE_PROJECTILE_RADIUS
) {
  if (!p0 || !p1) return null;
  const dx = p1.x - p0.x;
  const dy = p1.y - p0.y;
  const dz = p1.z - p0.z;
  const segLen = Math.hypot(dx, dy, dz);

  const best = {
    t: Infinity,
    kind: null,
  };

  if (segLen > EPSILON && maze?.grid) {
    TMP_ORIGIN.x = p0.x;
    TMP_ORIGIN.y = p0.y;
    TMP_ORIGIN.z = p0.z;
    TMP_DIR.x = dx / segLen;
    TMP_DIR.y = dy / segLen;
    TMP_DIR.z = dz / segLen;

    const rayHit = traceMazeEnvironmentRay(
      TMP_ORIGIN,
      TMP_DIR,
      segLen,
      maze,
      radius,
      TMP_RAY_HIT
    );
    if (rayHit && rayHit.hit) {
      const normalizedT = Math.max(0, Math.min(1, rayHit.distance / segLen));
      if (normalizedT < best.t) {
        best.t = normalizedT;
        best.kind = rayHit.hitType || 'wall';
      }
    }
  }

  const resolvedIndex = propIndex || maze?.propColliders || null;
  if (resolvedIndex) {
    const minSegX = Math.min(p0.x, p1.x) - radius - 0.1;
    const maxSegX = Math.max(p0.x, p1.x) + radius + 0.1;
    const minSegZ = Math.min(p0.z, p1.z) - radius - 0.1;
    const maxSegZ = Math.max(p0.z, p1.z) + radius + 0.1;

    if (Array.isArray(resolvedIndex)) {
      testColliderList(p0, p1, resolvedIndex, radius, minSegX, maxSegX, minSegZ, maxSegZ, best);
    } else if (Array.isArray(resolvedIndex.colliders)) {
      testColliderList(
        p0,
        p1,
        resolvedIndex.colliders,
        radius,
        minSegX,
        maxSegX,
        minSegZ,
        maxSegZ,
        best
      );
    } else if (Array.isArray(resolvedIndex.descriptors)) {
      testColliderList(
        p0,
        p1,
        resolvedIndex.descriptors,
        radius,
        minSegX,
        maxSegX,
        minSegZ,
        maxSegZ,
        best
      );
    } else {
      if (Array.isArray(resolvedIndex.overflow)) {
        testColliderList(
          p0,
          p1,
          resolvedIndex.overflow,
          radius,
          minSegX,
          maxSegX,
          minSegZ,
          maxSegZ,
          best
        );
      }
      if (Array.isArray(resolvedIndex.buckets)) {
        for (let b = 0; b < resolvedIndex.buckets.length; b += 1) {
          testColliderList(
            p0,
            p1,
            resolvedIndex.buckets[b],
            radius,
            minSegX,
            maxSegX,
            minSegZ,
            maxSegZ,
            best
          );
        }
      }
    }
  }

  if (!Number.isFinite(best.t) || best.t > 1) {
    return null;
  }

  const clampedT = Math.max(0, Math.min(1, best.t));
  return {
    t: clampedT,
    kind: best.kind || 'wall',
    point: {
      x: p0.x + dx * clampedT,
      y: p0.y + dy * clampedT,
      z: p0.z + dz * clampedT,
    },
  };
}

/**
 * Exact swept 3D segment vs finite upright cylinder intersection for active enemy silhouettes.
 */
export function intersectSegmentEnemyCylinder(
  p0,
  p1,
  enemyPos,
  hitRadius,
  hitHeight,
  projRadius = FLARE_PROJECTILE_RADIUS
) {
  if (!enemyPos) return null;
  const r = Math.max(0.15, hitRadius + projRadius);
  const baseY = (Number.isFinite(enemyPos.y) ? enemyPos.y : 0) - projRadius;
  const topY = baseY + Math.max(0.6, hitHeight) + projRadius * 2;

  const dx = p1.x - p0.x;
  const dy = p1.y - p0.y;
  const dz = p1.z - p0.z;

  let tMin = 0;
  let tMax = 1;

  if (Math.abs(dy) <= EPSILON) {
    if (p0.y < baseY || p0.y > topY) return null;
  } else {
    let ty1 = (baseY - p0.y) / dy;
    let ty2 = (topY - p0.y) / dy;
    if (ty1 > ty2) {
      const tmp = ty1;
      ty1 = ty2;
      ty2 = tmp;
    }
    if (ty1 > tMin) tMin = ty1;
    if (ty2 < tMax) tMax = ty2;
    if (tMin > tMax) return null;
  }

  const fx = p0.x - enemyPos.x;
  const fz = p0.z - enemyPos.z;
  const a = dx * dx + dz * dz;
  if (a <= EPSILON) {
    return fx * fx + fz * fz <= r * r ? tMin : null;
  }

  const b = 2 * (fx * dx + fz * dz);
  const c = fx * fx + fz * fz - r * r;
  const disc = b * b - 4 * a * c;
  if (disc < 0) return null;

  const sqrtDisc = Math.sqrt(disc);
  const tc1 = (-b - sqrtDisc) / (2 * a);
  const tc2 = (-b + sqrtDisc) / (2 * a);
  if (tc1 > tMin) tMin = tc1;
  if (tc2 < tMax) tMax = tc2;
  if (tMin > tMax || tMax < 0 || tMin > 1) return null;
  return Math.max(0, tMin);
}

/**
 * Resolves a swept flare projectile substep against maze walls, vertical props, and active enemies.
 * Guarantees walls/solid tall props block enemies behind them and at most one enemy is impacted.
 */
export function resolveSweptFlareStep(
  p0,
  p1,
  maze,
  propIndex = null,
  enemies = null,
  options = {}
) {
  const projRadius = Number.isFinite(options?.radius)
    ? options.radius
    : FLARE_PROJECTILE_RADIUS;
  const envHit = findEarliestEnvironmentHit(p0, p1, maze, propIndex, projRadius);
  const envLimitT = envHit ? envHit.t : 1.0001;

  let bestEnemy = null;
  let bestEnemyT = envLimitT;
  const dx = p1.x - p0.x;
  const dy = p1.y - p0.y;
  const dz = p1.z - p0.z;

  if (enemies) {
    for (const enemy of enemies) {
      if (!enemy || enemy.isDisposed || !enemy.worldPos) continue;
      if (typeof enemy.isIncapacitated === 'function' && enemy.isIncapacitated()) {
        continue;
      }
      const enemyType = enemy.getType?.() || enemy.type;
      const baseRadius = enemy.config?.radius ?? 0.52;
      const { height, radius } = getEnemyFlareHitDimensions(enemyType, baseRadius);
      const tHit = intersectSegmentEnemyCylinder(
        p0,
        p1,
        enemy.worldPos,
        radius,
        height,
        projRadius
      );
      if (tHit !== null && tHit < bestEnemyT) {
        bestEnemyT = tHit;
        bestEnemy = enemy;
      }
    }
  }

  if (bestEnemy && (!envHit || bestEnemyT < envHit.t)) {
    return {
      hit: true,
      kind: 'enemy',
      t: bestEnemyT,
      enemy: bestEnemy,
      point: {
        x: p0.x + dx * bestEnemyT,
        y: p0.y + dy * bestEnemyT,
        z: p0.z + dz * bestEnemyT,
      },
    };
  }

  if (envHit) {
    return {
      hit: true,
      kind: envHit.kind,
      t: envHit.t,
      enemy: null,
      point: envHit.point,
    };
  }

  return {
    hit: false,
    kind: null,
    t: 1,
    enemy: null,
    point: { x: p1.x, y: p1.y, z: p1.z },
  };
}
