import { CELL_TYPES } from '../generation/mazeConfig';
import { isWithinBounds } from '../mechanics/gridBounds';
import {
  CELL_SIZE,
  PLAYER_RADIUS,
  getMazeWorldBounds,
  gridToWorld,
  isValidGridPosition,
  worldToGrid,
} from './worldCoords';

/**
 * Pure native horizontal (XZ) maze-grid + optional prop collision solver for
 * THE ABYSS Android.
 *
 * Implements circle-vs-AABB collision against non-walkable `maze.grid` cells,
 * outer maze world boundaries, and optional `propColliders` (AABB, OBB, or
 * circle descriptors such as elevator H-columns, closed cabin walls,
 * structural obstacles, control console, and closed extraction doors).
 *
 * Designed for zero-allocation per-frame execution inside `requestAnimationFrame`
 * when callers supply a reusable `options.out` buffer, and reusable identically
 * by both player and enemy locomotion callers.
 */

export const DEFAULT_MAX_SUBSTEP = 0.25;
export const DEFAULT_COLLISION_PASSES = 3;
export const DEFAULT_MAX_STEP_HEIGHT = 0.38;

const MAX_COLLISION_PASSES = 8;
const MAX_SUBSTEPS = 512;
const EPSILON = 1e-6;
const CLEARANCE_EPSILON = 1e-4;
const MAX_POOLED_SCRATCH_FRAMES = 4;

const collisionScratchStack = [];
let activeScratchDepth = 0;

function createCollisionScratchFrame() {
  return {
    bounds: {
      originX: 0,
      originZ: 0,
      minX: 0,
      maxX: 0,
      minZ: 0,
      maxZ: 0,
      rows: 0,
      cols: 0,
    },
    candidates: [],
    propCandidates: [],
    steppedOverInGather: false,
    resolveOut: {
      x: 0,
      z: 0,
      hit: false,
      normalX: 0,
      normalZ: 0,
    },
    stepState: {
      x: 0,
      z: 0,
      collided: false,
      hitBoundary: false,
      hitProp: false,
      steppedOverProp: false,
      hitX: false,
      hitZ: false,
    },
  };
}

function acquireCollisionScratchFrame() {
  const depth = activeScratchDepth;
  activeScratchDepth += 1;
  let frame = collisionScratchStack[depth];
  if (!frame) {
    frame = createCollisionScratchFrame();
    if (depth < MAX_POOLED_SCRATCH_FRAMES) {
      collisionScratchStack[depth] = frame;
    }
  }
  return frame;
}

function releaseCollisionScratchFrame() {
  if (activeScratchDepth > 0) {
    activeScratchDepth -= 1;
  }
}

function clamp(value, min, max) {
  return value < min ? min : value > max ? max : value;
}

function acquireCandidateSlot(candidates, index) {
  let cand = candidates[index];
  if (!cand) {
    cand = {
      row: 0,
      col: 0,
      minX: 0,
      maxX: 0,
      minZ: 0,
      maxZ: 0,
      distSq: 0,
    };
    candidates[index] = cand;
  }
  return cand;
}

function acquirePropCandidateSlot(candidates, index) {
  let cand = candidates[index];
  if (!cand) {
    cand = {
      prop: null,
      distSq: 0,
    };
    candidates[index] = cand;
  }
  return cand;
}

function sortCandidatesByDistSq(candidates, candidateCount) {
  for (let i = 1; i < candidateCount; i += 1) {
    const key = candidates[i];
    const keyDistSq = key.distSq;
    let j = i - 1;
    while (j >= 0 && candidates[j].distSq > keyDistSq) {
      candidates[j + 1] = candidates[j];
      j -= 1;
    }
    candidates[j + 1] = key;
  }
}

function pushUniqueBlockingCell(blockingCells, row, col, distSq) {
  if (!blockingCells) return;
  for (let i = 0; i < blockingCells.length; i += 1) {
    const existing = blockingCells[i];
    if (existing.row === row && existing.col === col) {
      return;
    }
  }
  blockingCells.push({ row, col, distSq });
}

function populateCollisionBounds(maze, radius, outBounds) {
  const worldBounds = getMazeWorldBounds(maze);
  if (!worldBounds) {
    return false;
  }

  const safeRadius = Number.isFinite(radius) ? Math.max(0, radius) : PLAYER_RADIUS;
  const minX = worldBounds.minX + safeRadius;
  const maxX = Math.max(minX, worldBounds.maxX - safeRadius);
  const minZ = worldBounds.minZ + safeRadius;
  const maxZ = Math.max(minZ, worldBounds.maxZ - safeRadius);

  outBounds.originX = worldBounds.originX;
  outBounds.originZ = worldBounds.originZ;
  outBounds.minX = minX;
  outBounds.maxX = maxX;
  outBounds.minZ = minZ;
  outBounds.maxZ = maxZ;
  outBounds.rows = worldBounds.rows;
  outBounds.cols = worldBounds.cols;
  return true;
}

function testPropColliderOverlapCircle(x, z, rSq, safeRadius, pCol, options) {
  if (!pCol || pCol.enabled === false) return false;
  const includeEnemyOnly =
    options?.includeEnemyOnly === true || options?.actorType === 'enemy';
  if (pCol.enemyOnly && !includeEnemyOnly) return false;
  if (options?.ignoreTraversable && pCol.traversable === true) return false;
  if (
    typeof options?.shouldIgnorePropCollider === 'function' &&
    options.shouldIgnorePropCollider(pCol)
  ) {
    return false;
  }
  const ignoreKinds = options?.ignorePropKinds;
  if (ignoreKinds) {
    if (ignoreKinds instanceof Set && ignoreKinds.has(pCol.kind)) return false;
    if (Array.isArray(ignoreKinds) && ignoreKinds.includes(pCol.kind)) {
      return false;
    }
  }

  if (isCirclePropDescriptor(pCol)) {
    const px = Number.isFinite(pCol.cx) ? pCol.cx : pCol.x || 0;
    const pz = Number.isFinite(pCol.cz) ? pCol.cz : pCol.z || 0;
    const minDist = Math.max(0, safeRadius + Math.max(0, pCol.radius) - CLEARANCE_EPSILON);
    const dx = x - px;
    const dz = z - pz;
    return dx * dx + dz * dz < minDist * minDist;
  }

  const minX = Number.isFinite(pCol.minX) ? pCol.minX : (pCol.cx || 0) - (pCol.halfW || 0);
  const maxX = Number.isFinite(pCol.maxX) ? pCol.maxX : (pCol.cx || 0) + (pCol.halfW || 0);
  const minZ = Number.isFinite(pCol.minZ) ? pCol.minZ : (pCol.cz || 0) - (pCol.halfD || 0);
  const maxZ = Number.isFinite(pCol.maxZ) ? pCol.maxZ : (pCol.cz || 0) + (pCol.halfD || 0);
  if (
    maxX < x - safeRadius ||
    minX > x + safeRadius ||
    maxZ < z - safeRadius ||
    minZ > z + safeRadius
  ) {
    return false;
  }

  const { hw, hd, ux, uz, vx, vz } = resolvePropLocalExtents(pCol);
  const dx = x - (pCol.cx || 0);
  const dz = z - (pCol.cz || 0);
  const localX = dx * ux + dz * uz;
  const localZ = dx * vx + dz * vz;
  const nearestX = clamp(localX, -hw, hw);
  const nearestZ = clamp(localZ, -hd, hd);
  const lx = localX - nearestX;
  const lz = localZ - nearestZ;
  return lx * lx + lz * lz < rSq;
}

/**
 * Returns true if circle `(x, z, radius)` overlaps any active prop/hazard
 * collider in `propColliders` (spatial index or descriptor array).
 */
export function overlapsAnyActivePropCollider(
  x,
  z,
  radius = PLAYER_RADIUS,
  propColliders = null,
  ignoreTraversableOrOptions = false,
  includeEnemyOnlyArg = false
) {
  if (!Number.isFinite(x) || !Number.isFinite(z) || !propColliders) {
    return false;
  }

  const options =
    ignoreTraversableOrOptions && typeof ignoreTraversableOrOptions === 'object'
      ? ignoreTraversableOrOptions
      : {
          ignoreTraversable: Boolean(ignoreTraversableOrOptions),
          includeEnemyOnly: Boolean(includeEnemyOnlyArg),
        };

  const safeRadius = Number.isFinite(radius)
    ? Math.max(0.05, radius)
    : PLAYER_RADIUS;
  const effRadius = Math.max(0, safeRadius - CLEARANCE_EPSILON);
  const rSq = effRadius * effRadius;

  if (propColliders.isPropCollisionIndex) {
    if (propColliders.buckets && propColliders.rows > 0 && propColliders.cols > 0) {
      propColliders.visitSeq = (propColliders.visitSeq || 0) + 1;
      const stamp = propColliders.visitSeq;
      const minCol = clamp(
        Math.floor((x - safeRadius - propColliders.originX) / CELL_SIZE),
        0,
        propColliders.cols - 1
      );
      const maxCol = clamp(
        Math.floor((x + safeRadius - propColliders.originX) / CELL_SIZE),
        0,
        propColliders.cols - 1
      );
      const minRow = clamp(
        Math.floor((z - safeRadius - propColliders.originZ) / CELL_SIZE),
        0,
        propColliders.rows - 1
      );
      const maxRow = clamp(
        Math.floor((z + safeRadius - propColliders.originZ) / CELL_SIZE),
        0,
        propColliders.rows - 1
      );

      for (let r = minRow; r <= maxRow; r += 1) {
        const rowOffset = r * propColliders.cols;
        for (let c = minCol; c <= maxCol; c += 1) {
          const bucket = propColliders.buckets[rowOffset + c];
          if (!bucket || bucket.length === 0) continue;
          for (let i = 0; i < bucket.length; i += 1) {
            const pCol = bucket[i];
            if (!pCol || pCol._visitStamp === stamp) continue;
            pCol._visitStamp = stamp;
            if (testPropColliderOverlapCircle(x, z, rSq, safeRadius, pCol, options)) {
              return true;
            }
          }
        }
      }

      const overflow = propColliders.overflow;
      if (Array.isArray(overflow)) {
        for (let i = 0; i < overflow.length; i += 1) {
          const pCol = overflow[i];
          if (!pCol || pCol._visitStamp === stamp) continue;
          pCol._visitStamp = stamp;
          if (testPropColliderOverlapCircle(x, z, rSq, safeRadius, pCol, options)) {
            return true;
          }
        }
      }
      return false;
    }

    const fallback = propColliders.descriptors || propColliders.overflow || [];
    for (let i = 0; i < fallback.length; i += 1) {
      if (testPropColliderOverlapCircle(x, z, rSq, safeRadius, fallback[i], options)) {
        return true;
      }
    }
    return false;
  }

  if (Array.isArray(propColliders)) {
    for (let i = 0; i < propColliders.length; i += 1) {
      if (testPropColliderOverlapCircle(x, z, rSq, safeRadius, propColliders[i], options)) {
        return true;
      }
    }
  }

  return false;
}

const PUSH_OUT_DIRS = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
  [0.70710678, 0.70710678],
  [-0.70710678, 0.70710678],
  [0.70710678, -0.70710678],
  [-0.70710678, -0.70710678],
];
const PUSH_OUT_RINGS = [0.38, 0.78, 1.18, 1.58];

/**
 * Safely ejects a player or entity overlapped by a newly activated dynamic
 * collider while guaranteeing wall-priority safety (never pushes through walls
 * or out of bounds).
 */
export function resolveSafePushOut(x, z, maze, options = {}) {
  const safeX = Number.isFinite(x) ? x : 0;
  const safeZ = Number.isFinite(z) ? z : 0;
  const radius = Number.isFinite(options?.radius)
    ? Math.max(0.05, options.radius)
    : PLAYER_RADIUS;
  const propColliders = options?.propColliders || maze?.propColliders || null;
  const ignoreTraversable = Boolean(options?.ignoreTraversable);
  const includeEnemyOnly =
    options?.includeEnemyOnly === true || options?.actorType === 'enemy';

  if (!maze?.grid || !propColliders) {
    return { x: safeX, z: safeZ, pushed: false, safe: true, distanceMoved: 0 };
  }

  const overlapOpts = {
    ignoreTraversable,
    includeEnemyOnly,
    ignorePropKinds: options?.ignorePropKinds || null,
    shouldIgnorePropCollider: options?.shouldIgnorePropCollider || null,
  };

  if (!overlapsAnyActivePropCollider(safeX, safeZ, radius, propColliders, overlapOpts)) {
    return { x: safeX, z: safeZ, pushed: false, safe: true, distanceMoved: 0 };
  }

  const primary = resolveGridCollision(safeX, safeZ, maze, {
    radius,
    propColliders,
    passes: 4,
    allowStepOver: ignoreTraversable,
    maxStepHeight: options?.maxStepHeight ?? DEFAULT_MAX_STEP_HEIGHT,
    includeEnemyOnly,
    ignorePropKinds: options?.ignorePropKinds || null,
    shouldIgnorePropCollider: options?.shouldIgnorePropCollider || null,
  });

  const grid = maze.grid;
  const rows = grid.length;
  const cols = grid[0]?.length || 0;
  if (rows <= 0 || cols <= 0) {
    return { x: safeX, z: safeZ, pushed: false, safe: false, distanceMoved: 0 };
  }
  const originX = -(cols * CELL_SIZE) / 2;
  const originZ = -(rows * CELL_SIZE) / 2;

  const isPositionSafeAndClear = (px, pz) => {
    const col = Math.floor((px - originX) / CELL_SIZE);
    const row = Math.floor((pz - originZ) / CELL_SIZE);
    if (!isCellWalkable(row, col, maze)) return false;
    if (overlapsAnyActivePropCollider(px, pz, radius, propColliders, overlapOpts)) {
      return false;
    }
    const wallCheck = resolveGridCollision(px, pz, maze, {
      radius,
      propColliders: null,
      passes: 2,
    });
    return Math.hypot(wallCheck.x - px, wallCheck.z - pz) <= 1e-3;
  };

  if (
    isPositionSafeAndClear(primary.x, primary.z) &&
    hasLineOfSightInMaze(safeX, safeZ, primary.x, primary.z, maze)
  ) {
    const dist = Math.hypot(primary.x - safeX, primary.z - safeZ);
    return {
      x: primary.x,
      z: primary.z,
      pushed: dist > 1e-4,
      safe: true,
      distanceMoved: dist,
    };
  }

  let bestX = primary.x;
  let bestZ = primary.z;
  let bestDist = Infinity;
  let foundClean = false;

  for (let rIdx = 0; rIdx < PUSH_OUT_RINGS.length; rIdx += 1) {
    const ring = PUSH_OUT_RINGS[rIdx];
    for (let dIdx = 0; dIdx < PUSH_OUT_DIRS.length; dIdx += 1) {
      const candX = safeX + PUSH_OUT_DIRS[dIdx][0] * ring;
      const candZ = safeZ + PUSH_OUT_DIRS[dIdx][1] * ring;
      const resolved = resolveGridCollision(candX, candZ, maze, {
        radius,
        propColliders,
        passes: 4,
        allowStepOver: ignoreTraversable,
        maxStepHeight: options?.maxStepHeight ?? DEFAULT_MAX_STEP_HEIGHT,
        includeEnemyOnly,
        ignorePropKinds: options?.ignorePropKinds || null,
        shouldIgnorePropCollider: options?.shouldIgnorePropCollider || null,
      });
      if (
        isPositionSafeAndClear(resolved.x, resolved.z) &&
        hasLineOfSightInMaze(safeX, safeZ, resolved.x, resolved.z, maze)
      ) {
        const dist = Math.hypot(resolved.x - safeX, resolved.z - safeZ);
        if (dist < bestDist) {
          bestDist = dist;
          bestX = resolved.x;
          bestZ = resolved.z;
          foundClean = true;
        }
      }
    }
    if (foundClean) break;
  }

  if (!foundClean) {
    const wallOnly = resolveGridCollision(primary.x, primary.z, maze, {
      radius,
      propColliders: null,
      passes: 3,
    });
    bestX = wallOnly.x;
    bestZ = wallOnly.z;
  }

  const distanceMoved = Math.hypot(bestX - safeX, bestZ - safeZ);
  return {
    x: bestX,
    z: bestZ,
    pushed: distanceMoved > 1e-4,
    safe: foundClean,
    distanceMoved,
  };
}


function distanceSqToBoxBounds(x, z, minX, maxX, minZ, maxZ) {
  const nearestX = clamp(x, minX, maxX);
  const nearestZ = clamp(z, minZ, maxZ);
  const dx = x - nearestX;
  const dz = z - nearestZ;
  return dx * dx + dz * dz;
}

/**
 * Separates circle `(x, z, radius)` from solid cell AABB `[minX, maxX] x [minZ, maxZ]`.
 * Writes `{ x, z, hit, normalX, normalZ }` into `out`.
 */
function resolveCircleBoxInto(x, z, radius, minX, maxX, minZ, maxZ, out) {
  const nearestX = clamp(x, minX, maxX);
  const nearestZ = clamp(z, minZ, maxZ);
  const dx = x - nearestX;
  const dz = z - nearestZ;
  const distSq = dx * dx + dz * dz;

  if (distSq >= radius * radius - EPSILON) {
    out.x = x;
    out.z = z;
    out.hit = false;
    out.normalX = 0;
    out.normalZ = 0;
    return;
  }

  if (distSq > EPSILON) {
    const dist = Math.sqrt(distSq);
    const overlap = radius - dist;
    const nx = dx / dist;
    const nz = dz / dist;
    out.x = x + nx * overlap;
    out.z = z + nz * overlap;
    out.hit = true;
    out.normalX = nx;
    out.normalZ = nz;
    return;
  }

  // Fallback when circle center sits inside the solid AABB: eject via nearest face.
  const distLeft = Math.abs(x - minX);
  const distRight = Math.abs(maxX - x);
  const distTop = Math.abs(z - minZ);
  const distBottom = Math.abs(maxZ - z);
  const minFace = Math.min(distLeft, distRight, distTop, distBottom);

  if (minFace === distLeft) {
    out.x = minX - radius;
    out.z = z;
    out.hit = true;
    out.normalX = -1;
    out.normalZ = 0;
    return;
  }
  if (minFace === distRight) {
    out.x = maxX + radius;
    out.z = z;
    out.hit = true;
    out.normalX = 1;
    out.normalZ = 0;
    return;
  }
  if (minFace === distTop) {
    out.x = x;
    out.z = minZ - radius;
    out.hit = true;
    out.normalX = 0;
    out.normalZ = -1;
    return;
  }

  out.x = x;
  out.z = maxZ + radius;
  out.hit = true;
  out.normalX = 0;
  out.normalZ = 1;
}

function isCirclePropDescriptor(prop) {
  return Boolean(
    prop &&
      (prop.shape === 'circle' || prop.kind === 'circle') &&
      Number.isFinite(prop.radius)
  );
}

function distanceSqToPropDescriptor(x, z, prop) {
  if (!prop) return Infinity;
  if (isCirclePropDescriptor(prop)) {
    const px = Number.isFinite(prop.cx) ? prop.cx : prop.x || 0;
    const pz = Number.isFinite(prop.cz) ? prop.cz : prop.z || 0;
    const d = Math.max(0, Math.hypot(x - px, z - pz) - Math.max(0, prop.radius));
    return d * d;
  }

  if (
    Number.isFinite(prop.ux) &&
    Number.isFinite(prop.uz) &&
    Number.isFinite(prop.vx) &&
    Number.isFinite(prop.vz) &&
    Number.isFinite(prop.localHalfW) &&
    Number.isFinite(prop.localHalfD)
  ) {
    const dx = x - prop.cx;
    const dz = z - prop.cz;
    const lx = dx * prop.ux + dz * prop.uz;
    const lz = dx * prop.vx + dz * prop.vz;
    return distanceSqToBoxBounds(
      lx,
      lz,
      -prop.localHalfW,
      prop.localHalfW,
      -prop.localHalfD,
      prop.localHalfD
    );
  }

  const minX = Number.isFinite(prop.minX) ? prop.minX : (prop.cx || 0) - (prop.halfW || 0);
  const maxX = Number.isFinite(prop.maxX) ? prop.maxX : (prop.cx || 0) + (prop.halfW || 0);
  const minZ = Number.isFinite(prop.minZ) ? prop.minZ : (prop.cz || 0) - (prop.halfD || 0);
  const maxZ = Number.isFinite(prop.maxZ) ? prop.maxZ : (prop.cz || 0) + (prop.halfD || 0);
  return distanceSqToBoxBounds(x, z, minX, maxX, minZ, maxZ);
}

function resolveCirclePropInto(x, z, radius, prop, out) {
  if (!prop) {
    out.x = x;
    out.z = z;
    out.hit = false;
    out.normalX = 0;
    out.normalZ = 0;
    return;
  }

  if (isCirclePropDescriptor(prop)) {
    const px = Number.isFinite(prop.cx) ? prop.cx : prop.x || 0;
    const pz = Number.isFinite(prop.cz) ? prop.cz : prop.z || 0;
    const combined = radius + Math.max(0, prop.radius);
    const dx = x - px;
    const dz = z - pz;
    const distSq = dx * dx + dz * dz;
    if (distSq >= combined * combined - EPSILON) {
      out.x = x;
      out.z = z;
      out.hit = false;
      out.normalX = 0;
      out.normalZ = 0;
      return;
    }
    if (distSq > EPSILON) {
      const dist = Math.sqrt(distSq);
      const nx = dx / dist;
      const nz = dz / dist;
      out.x = px + nx * combined;
      out.z = pz + nz * combined;
      out.hit = true;
      out.normalX = nx;
      out.normalZ = nz;
      return;
    }
    out.x = px + combined;
    out.z = pz;
    out.hit = true;
    out.normalX = 1;
    out.normalZ = 0;
    return;
  }

  // OBB path when local basis vectors are present
  if (
    Number.isFinite(prop.ux) &&
    Number.isFinite(prop.uz) &&
    Number.isFinite(prop.vx) &&
    Number.isFinite(prop.vz) &&
    Number.isFinite(prop.localHalfW) &&
    Number.isFinite(prop.localHalfD)
  ) {
    const dx = x - prop.cx;
    const dz = z - prop.cz;
    const lx = dx * prop.ux + dz * prop.uz;
    const lz = dx * prop.vx + dz * prop.vz;
    resolveCircleBoxInto(
      lx,
      lz,
      radius,
      -prop.localHalfW,
      prop.localHalfW,
      -prop.localHalfD,
      prop.localHalfD,
      out
    );
    if (!out.hit) {
      out.x = x;
      out.z = z;
      return;
    }
    const rx = out.x;
    const rz = out.z;
    const nrx = out.normalX;
    const nrz = out.normalZ;
    out.x = prop.cx + rx * prop.ux + rz * prop.vx;
    out.z = prop.cz + rx * prop.uz + rz * prop.vz;
    out.normalX = nrx * prop.ux + nrz * prop.vx;
    out.normalZ = nrx * prop.uz + nrz * prop.vz;
    return;
  }

  // Standard world-axis AABB
  const minX = Number.isFinite(prop.minX) ? prop.minX : (prop.cx || 0) - (prop.halfW || 0);
  const maxX = Number.isFinite(prop.maxX) ? prop.maxX : (prop.cx || 0) + (prop.halfW || 0);
  const minZ = Number.isFinite(prop.minZ) ? prop.minZ : (prop.cz || 0) - (prop.halfD || 0);
  const maxZ = Number.isFinite(prop.maxZ) ? prop.maxZ : (prop.cz || 0) + (prop.halfD || 0);
  resolveCircleBoxInto(x, z, radius, minX, maxX, minZ, maxZ, out);
}

/**
 * Builds a grid-bucketed spatial index over prop collider descriptors for O(1)
 * neighborhood lookups with zero per-frame allocations.
 */
export function buildPropCollisionIndex(descriptors, maze = null) {
  const worldBounds = maze?.grid ? getMazeWorldBounds(maze) : null;
  const rows = worldBounds?.rows || 0;
  const cols = worldBounds?.cols || 0;
  const originX = worldBounds?.originX || 0;
  const originZ = worldBounds?.originZ || 0;

  const list = Array.isArray(descriptors) ? descriptors : [];
  const buckets = rows > 0 && cols > 0 ? new Array(rows * cols) : null;
  const overflow = [];

  for (let i = 0; i < list.length; i += 1) {
    const desc = list[i];
    if (!desc) continue;
    desc._visitStamp = 0;

    if (!buckets) {
      overflow.push(desc);
      continue;
    }

    let minX;
    let maxX;
    let minZ;
    let maxZ;
    if (isCirclePropDescriptor(desc)) {
      const px = Number.isFinite(desc.cx) ? desc.cx : desc.x || 0;
      const pz = Number.isFinite(desc.cz) ? desc.cz : desc.z || 0;
      minX = px - desc.radius;
      maxX = px + desc.radius;
      minZ = pz - desc.radius;
      maxZ = pz + desc.radius;
    } else if (
      Number.isFinite(desc.ux) &&
      Number.isFinite(desc.uz) &&
      Number.isFinite(desc.vx) &&
      Number.isFinite(desc.vz) &&
      Number.isFinite(desc.localHalfW) &&
      Number.isFinite(desc.localHalfD)
    ) {
      const worldHalfW = Number.isFinite(desc.halfW)
        ? desc.halfW
        : Math.abs(desc.ux) * desc.localHalfW + Math.abs(desc.vx) * desc.localHalfD;
      const worldHalfD = Number.isFinite(desc.halfD)
        ? desc.halfD
        : Math.abs(desc.uz) * desc.localHalfW + Math.abs(desc.vz) * desc.localHalfD;
      minX = Number.isFinite(desc.minX) ? desc.minX : (desc.cx || 0) - worldHalfW;
      maxX = Number.isFinite(desc.maxX) ? desc.maxX : (desc.cx || 0) + worldHalfW;
      minZ = Number.isFinite(desc.minZ) ? desc.minZ : (desc.cz || 0) - worldHalfD;
      maxZ = Number.isFinite(desc.maxZ) ? desc.maxZ : (desc.cz || 0) + worldHalfD;
    } else {
      minX = Number.isFinite(desc.minX) ? desc.minX : (desc.cx || 0) - (desc.halfW || 0);
      maxX = Number.isFinite(desc.maxX) ? desc.maxX : (desc.cx || 0) + (desc.halfW || 0);
      minZ = Number.isFinite(desc.minZ) ? desc.minZ : (desc.cz || 0) - (desc.halfD || 0);
      maxZ = Number.isFinite(desc.maxZ) ? desc.maxZ : (desc.cz || 0) + (desc.halfD || 0);
    }

    if (
      !Number.isFinite(minX) ||
      !Number.isFinite(maxX) ||
      !Number.isFinite(minZ) ||
      !Number.isFinite(maxZ)
    ) {
      overflow.push(desc);
      continue;
    }

    // Pad slightly so dynamic sliding door colliders stay indexed across their travel range
    const pad = desc.isDoor ? 0.75 : 0.15;
    const c0 = clamp(Math.floor((minX - pad - originX) / CELL_SIZE), 0, cols - 1);
    const c1 = clamp(Math.floor((maxX + pad - originX) / CELL_SIZE), 0, cols - 1);
    const r0 = clamp(Math.floor((minZ - pad - originZ) / CELL_SIZE), 0, rows - 1);
    const r1 = clamp(Math.floor((maxZ + pad - originZ) / CELL_SIZE), 0, rows - 1);

    for (let r = r0; r <= r1; r += 1) {
      for (let c = c0; c <= c1; c += 1) {
        const idx = r * cols + c;
        if (!buckets[idx]) buckets[idx] = [];
        buckets[idx].push(desc);
      }
    }
  }

  return {
    isPropCollisionIndex: true,
    descriptors: list,
    buckets,
    overflow,
    rows,
    cols,
    originX,
    originZ,
    visitSeq: 0,
  };
}

export function isColliderTraversableForStep(
  prop,
  maxStepHeight = DEFAULT_MAX_STEP_HEIGHT
) {
  if (
    !prop ||
    prop.enabled === false ||
    isCirclePropDescriptor(prop) ||
    prop.traversable !== true
  ) {
    return false;
  }
  const limit =
    Number.isFinite(maxStepHeight) && maxStepHeight > 0
      ? maxStepHeight
      : DEFAULT_MAX_STEP_HEIGHT;
  const stepHeight = Number.isFinite(prop.stepHeight) ? prop.stepHeight : 0;
  return stepHeight > 0 && stepHeight <= limit;
}

function resolvePropLocalExtents(pCol) {
  const hw = Number.isFinite(pCol.localHalfW)
    ? pCol.localHalfW
    : Number(pCol.halfW) || 0;
  const hd = Number.isFinite(pCol.localHalfD)
    ? pCol.localHalfD
    : Number(pCol.halfD) || 0;
  const ux = Number.isFinite(pCol.ux) ? pCol.ux : 1;
  const uz = Number.isFinite(pCol.uz) ? pCol.uz : 0;
  const vx = Number.isFinite(pCol.vx) ? pCol.vx : 0;
  const vz = Number.isFinite(pCol.vz) ? pCol.vz : 1;
  return { hw, hd, ux, uz, vx, vz };
}

function sampleSingleTraversableProp(
  x,
  z,
  pCol,
  safeMaxStep,
  queryMargin,
  rampWidth,
  crestMargin,
  result
) {
  if (!isColliderTraversableForStep(pCol, safeMaxStep)) return;
  const minX = Number.isFinite(pCol.minX) ? pCol.minX : (pCol.cx || 0) - (pCol.halfW || 0);
  const maxX = Number.isFinite(pCol.maxX) ? pCol.maxX : (pCol.cx || 0) + (pCol.halfW || 0);
  const minZ = Number.isFinite(pCol.minZ) ? pCol.minZ : (pCol.cz || 0) - (pCol.halfD || 0);
  const maxZ = Number.isFinite(pCol.maxZ) ? pCol.maxZ : (pCol.cz || 0) + (pCol.halfD || 0);
  if (
    maxX < x - queryMargin ||
    minX > x + queryMargin ||
    maxZ < z - queryMargin ||
    minZ > z + queryMargin
  ) {
    return;
  }

  const { hw, hd, ux, uz, vx, vz } = resolvePropLocalExtents(pCol);
  const dx = x - (pCol.cx || 0);
  const dz = z - (pCol.cz || 0);
  const localX = dx * ux + dz * uz;
  const localZ = dx * vx + dz * vz;
  const crestHalfD = hd + crestMargin;
  const excessX = Math.max(0, Math.abs(localX) - hw);
  const excessZ = Math.max(0, Math.abs(localZ) - crestHalfD);

  if (excessX >= rampWidth || excessZ >= rampWidth) {
    return;
  }

  const distFromCrest =
    excessX === 0
      ? excessZ
      : excessZ === 0
        ? excessX
        : Math.hypot(excessX, excessZ);
  if (distFromCrest >= rampWidth) {
    return;
  }

  let sampledHeight = pCol.stepHeight;
  let onCrest = true;
  if (distFromCrest > 1e-5) {
    const t = 1 - distFromCrest / rampWidth;
    sampledHeight = pCol.stepHeight * (t * t * (3 - 2 * t));
    onCrest = false;
  }

  if (sampledHeight > result.height) {
    result.height = sampledHeight;
    result.onObstacle = sampledHeight > 1e-4;
    result.onCrest = onCrest;
    result.colliderId = pCol.id ?? null;
    result.stepHeight = pCol.stepHeight;
    result.localZ = localZ;
  }
}

/**
 * Samples the smooth C1 step-over elevation profile of any active traversable
 * obstacle (such as a fallen transverse pipe) overlapping `(x, z)` in O(1) via
 * `propColliders` spatial buckets or descriptor array. Reuses `out` when provided.
 */
export function sampleTraversableObstacleHeight(
  x,
  z,
  radius = PLAYER_RADIUS,
  propColliders = null,
  maxStepHeight = DEFAULT_MAX_STEP_HEIGHT,
  out = null
) {
  const result =
    out && typeof out === 'object'
      ? out
      : {
          height: 0,
          onObstacle: false,
          onCrest: false,
          colliderId: null,
          stepHeight: 0,
          localZ: 0,
        };
  result.height = 0;
  result.onObstacle = false;
  result.onCrest = false;
  result.colliderId = null;
  result.stepHeight = 0;
  result.localZ = 0;

  if (!Number.isFinite(x) || !Number.isFinite(z) || !propColliders) {
    return result;
  }

  const safeRadius = Number.isFinite(radius) ? Math.max(0.1, radius) : PLAYER_RADIUS;
  const safeMaxStep = Number.isFinite(maxStepHeight)
    ? Math.max(0, maxStepHeight)
    : DEFAULT_MAX_STEP_HEIGHT;
  if (safeMaxStep <= 0) {
    return result;
  }

  const crestMargin = 0.04;
  const rampWidth = Math.max(0.24, Math.min(safeRadius, 0.64) - crestMargin);
  const queryMargin = crestMargin + rampWidth + 0.05;

  if (propColliders.isPropCollisionIndex) {
    if (propColliders.buckets && propColliders.rows > 0 && propColliders.cols > 0) {
      propColliders.visitSeq = (propColliders.visitSeq || 0) + 1;
      const stamp = propColliders.visitSeq;
      const c0 = clamp(
        Math.floor((x - queryMargin - propColliders.originX) / CELL_SIZE),
        0,
        propColliders.cols - 1
      );
      const c1 = clamp(
        Math.floor((x + queryMargin - propColliders.originX) / CELL_SIZE),
        0,
        propColliders.cols - 1
      );
      const r0 = clamp(
        Math.floor((z - queryMargin - propColliders.originZ) / CELL_SIZE),
        0,
        propColliders.rows - 1
      );
      const r1 = clamp(
        Math.floor((z + queryMargin - propColliders.originZ) / CELL_SIZE),
        0,
        propColliders.rows - 1
      );

      for (let r = r0; r <= r1; r += 1) {
        const rowOffset = r * propColliders.cols;
        for (let c = c0; c <= c1; c += 1) {
          const bucket = propColliders.buckets[rowOffset + c];
          if (!bucket) continue;
          for (let i = 0; i < bucket.length; i += 1) {
            const pCol = bucket[i];
            if (!pCol || pCol._visitStamp === stamp) continue;
            pCol._visitStamp = stamp;
            sampleSingleTraversableProp(
              x,
              z,
              pCol,
              safeMaxStep,
              queryMargin,
              rampWidth,
              crestMargin,
              result
            );
          }
        }
      }

      const overflow = propColliders.overflow;
      if (Array.isArray(overflow)) {
        for (let i = 0; i < overflow.length; i += 1) {
          const pCol = overflow[i];
          if (!pCol || pCol._visitStamp === stamp) continue;
          pCol._visitStamp = stamp;
          sampleSingleTraversableProp(
            x,
            z,
            pCol,
            safeMaxStep,
            queryMargin,
            rampWidth,
            crestMargin,
            result
          );
        }
      }
      return result;
    }

    const fallbackList = propColliders.descriptors || propColliders.overflow || [];
    for (let i = 0; i < fallbackList.length; i += 1) {
      sampleSingleTraversableProp(
        x,
        z,
        fallbackList[i],
        safeMaxStep,
        queryMargin,
        rampWidth,
        crestMargin,
        result
      );
    }
    return result;
  }

  if (Array.isArray(propColliders)) {
    for (let i = 0; i < propColliders.length; i += 1) {
      sampleSingleTraversableProp(
        x,
        z,
        propColliders[i],
        safeMaxStep,
        queryMargin,
        rampWidth,
        crestMargin,
        result
      );
    }
  }

  return result;
}

function shouldSkipPropCollider(prop, options) {
  if (!prop || prop.enabled === false) return true;
  if (
    prop.enemyOnly &&
    options?.includeEnemyOnly !== true &&
    options?.actorType !== 'enemy'
  ) {
    return true;
  }
  if (options?.ignorePropColliders) return true;
  if (
    typeof options?.shouldIgnorePropCollider === 'function' &&
    options.shouldIgnorePropCollider(prop)
  ) {
    return true;
  }
  const ignoreKinds = options?.ignorePropKinds;
  if (ignoreKinds) {
    if (ignoreKinds instanceof Set && ignoreKinds.has(prop.kind)) return true;
    if (Array.isArray(ignoreKinds) && ignoreKinds.includes(prop.kind)) return true;
  }
  return false;
}

function gatherPropCandidates(curX, curZ, radius, propColliders, options, frame) {
  const propCandidates = frame.propCandidates;
  frame.steppedOverInGather = false;
  if (!propColliders || options?.ignorePropColliders) return 0;

  const paddedRadius = radius + 0.05;
  const paddedSq = paddedRadius * paddedRadius;
  const exactSq = radius * radius;
  const allowStepOver = options?.allowStepOver === true;
  const maxStepHeight = Number.isFinite(options?.maxStepHeight)
    ? Math.max(0, options.maxStepHeight)
    : DEFAULT_MAX_STEP_HEIGHT;
  let count = 0;

  const evaluateProp = (prop) => {
    if (shouldSkipPropCollider(prop, options)) return;
    const dSq = distanceSqToPropDescriptor(curX, curZ, prop);
    if (allowStepOver && isColliderTraversableForStep(prop, maxStepHeight)) {
      if (dSq < exactSq) {
        frame.steppedOverInGather = true;
      }
      return;
    }
    if (dSq < paddedSq) {
      const slot = acquirePropCandidateSlot(propCandidates, count);
      slot.prop = prop;
      slot.distSq = dSq;
      count += 1;
    }
  };

  if (propColliders.isPropCollisionIndex) {
    const index = propColliders;
    if (!index.buckets) {
      const list = index.overflow;
      for (let i = 0; i < list.length; i += 1) {
        evaluateProp(list[i]);
      }
      return count;
    }

    index.visitSeq += 1;
    const stamp = index.visitSeq;
    const c0 = clamp(
      Math.floor((curX - paddedRadius - index.originX) / CELL_SIZE),
      0,
      index.cols - 1
    );
    const c1 = clamp(
      Math.floor((curX + paddedRadius - index.originX) / CELL_SIZE),
      0,
      index.cols - 1
    );
    const r0 = clamp(
      Math.floor((curZ - paddedRadius - index.originZ) / CELL_SIZE),
      0,
      index.rows - 1
    );
    const r1 = clamp(
      Math.floor((curZ + paddedRadius - index.originZ) / CELL_SIZE),
      0,
      index.rows - 1
    );

    for (let r = r0; r <= r1; r += 1) {
      const rowOffset = r * index.cols;
      for (let c = c0; c <= c1; c += 1) {
        const bucket = index.buckets[rowOffset + c];
        if (!bucket) continue;
        for (let b = 0; b < bucket.length; b += 1) {
          const prop = bucket[b];
          if (prop._visitStamp === stamp) continue;
          prop._visitStamp = stamp;
          evaluateProp(prop);
        }
      }
    }

    const overflow = index.overflow;
    for (let i = 0; i < overflow.length; i += 1) {
      const prop = overflow[i];
      if (prop._visitStamp === stamp) continue;
      prop._visitStamp = stamp;
      evaluateProp(prop);
    }
    return count;
  }

  if (Array.isArray(propColliders)) {
    for (let i = 0; i < propColliders.length; i += 1) {
      evaluateProp(propColliders[i]);
    }
  }

  return count;
}

function runGridWallPass(
  curX,
  curZ,
  maze,
  radius,
  bounds,
  frame,
  blockingCells
) {
  const candidates = frame.candidates;
  const resolveOut = frame.resolveOut;
  const grid = maze.grid;
  const originX = bounds.originX;
  const originZ = bounds.originZ;
  const rows = bounds.rows;
  const cols = bounds.cols;

  const minCol = clamp(Math.floor((curX - radius - originX) / CELL_SIZE), 0, cols - 1);
  const maxCol = clamp(Math.floor((curX + radius - originX) / CELL_SIZE), 0, cols - 1);
  const minRow = clamp(Math.floor((curZ - radius - originZ) / CELL_SIZE), 0, rows - 1);
  const maxRow = clamp(Math.floor((curZ + radius - originZ) / CELL_SIZE), 0, rows - 1);

  let candidateCount = 0;
  for (let r = minRow; r <= maxRow; r += 1) {
    const rowArr = grid[r];
    if (!rowArr) continue;
    const cellMinZ = originZ + r * CELL_SIZE;
    const cellMaxZ = cellMinZ + CELL_SIZE;

    for (let c = minCol; c <= maxCol; c += 1) {
      if (rowArr[c] !== CELL_TYPES.PATH) {
        const cellMinX = originX + c * CELL_SIZE;
        const cellMaxX = cellMinX + CELL_SIZE;
        const cand = acquireCandidateSlot(candidates, candidateCount);
        cand.row = r;
        cand.col = c;
        cand.minX = cellMinX;
        cand.maxX = cellMaxX;
        cand.minZ = cellMinZ;
        cand.maxZ = cellMaxZ;
        cand.distSq = distanceSqToBoxBounds(
          curX,
          curZ,
          cellMinX,
          cellMaxX,
          cellMinZ,
          cellMaxZ
        );
        candidateCount += 1;
      }
    }
  }

  let adjusted = false;
  let hitX = false;
  let hitZ = false;
  if (candidateCount > 0) {
    // Resolving the nearest face first prevents snagging on seams between adjacent wall cells.
    sortCandidatesByDistSq(candidates, candidateCount);
    for (let i = 0; i < candidateCount; i += 1) {
      const candidate = candidates[i];
      resolveCircleBoxInto(
        curX,
        curZ,
        radius,
        candidate.minX,
        candidate.maxX,
        candidate.minZ,
        candidate.maxZ,
        resolveOut
      );

      if (resolveOut.hit) {
        curX = resolveOut.x;
        curZ = resolveOut.z;
        adjusted = true;
        if (Math.abs(resolveOut.normalX) > 0.1) hitX = true;
        if (Math.abs(resolveOut.normalZ) > 0.1) hitZ = true;
        pushUniqueBlockingCell(
          blockingCells,
          candidate.row,
          candidate.col,
          candidate.distSq
        );
      }
    }
  }

  frame.resolveOut.x = curX;
  frame.resolveOut.z = curZ;
  frame.resolveOut.hit = adjusted;
  frame.resolveOut.normalX = hitX ? 1 : 0;
  frame.resolveOut.normalZ = hitZ ? 1 : 0;
  return adjusted;
}

function runCollisionStep(
  x,
  z,
  maze,
  radius,
  passes,
  bounds,
  frame,
  stateOut,
  blockingCells,
  propColliders,
  options
) {
  let curX = clamp(x, bounds.minX, bounds.maxX);
  let curZ = clamp(z, bounds.minZ, bounds.maxZ);
  let hitBoundary = curX !== x || curZ !== z;
  let hitX = curX !== x;
  let hitZ = curZ !== z;

  const resolveOut = frame.resolveOut;
  const propCandidates = frame.propCandidates;
  const hasProps = Boolean(propColliders && !options?.ignorePropColliders);
  let hitWall = false;
  let hitProp = false;
  let steppedOverProp = false;
  let lastPassHitProp = false;

  for (let pass = 0; pass < passes; pass += 1) {
    let passAdjusted = false;
    lastPassHitProp = false;

    if (runGridWallPass(curX, curZ, maze, radius, bounds, frame, blockingCells)) {
      curX = resolveOut.x;
      curZ = resolveOut.z;
      passAdjusted = true;
      hitWall = true;
      if (resolveOut.normalX) hitX = true;
      if (resolveOut.normalZ) hitZ = true;
    }

    if (hasProps) {
      const propCount = gatherPropCandidates(
        curX,
        curZ,
        radius,
        propColliders,
        options,
        frame
      );
      if (frame.steppedOverInGather) {
        steppedOverProp = true;
      }
      if (propCount > 0) {
        sortCandidatesByDistSq(propCandidates, propCount);
        for (let i = 0; i < propCount; i += 1) {
          const prop = propCandidates[i].prop;
          resolveCirclePropInto(curX, curZ, radius, prop, resolveOut);
          if (resolveOut.hit) {
            curX = resolveOut.x;
            curZ = resolveOut.z;
            passAdjusted = true;
            hitProp = true;
            lastPassHitProp = true;
            if (Math.abs(resolveOut.normalX) > 0.1) hitX = true;
            if (Math.abs(resolveOut.normalZ) > 0.1) hitZ = true;
          }
        }
      }
    }

    const clampedX = clamp(curX, bounds.minX, bounds.maxX);
    const clampedZ = clamp(curZ, bounds.minZ, bounds.maxZ);
    if (clampedX !== curX || clampedZ !== curZ) {
      hitBoundary = true;
      if (clampedX !== curX) hitX = true;
      if (clampedZ !== curZ) hitZ = true;
      curX = clampedX;
      curZ = clampedZ;
      passAdjusted = true;
    }

    if (!passAdjusted) {
      break;
    }
  }

  // Wall-priority final sweep: ensures props near walls/corners can never
  // wedge or oscillate the collider across a maze wall boundary.
  if (lastPassHitProp) {
    if (runGridWallPass(curX, curZ, maze, radius, bounds, frame, blockingCells)) {
      curX = resolveOut.x;
      curZ = resolveOut.z;
      hitWall = true;
      if (resolveOut.normalX) hitX = true;
      if (resolveOut.normalZ) hitZ = true;
    }
    const clampedX = clamp(curX, bounds.minX, bounds.maxX);
    const clampedZ = clamp(curZ, bounds.minZ, bounds.maxZ);
    if (clampedX !== curX || clampedZ !== curZ) {
      hitBoundary = true;
      if (clampedX !== curX) hitX = true;
      if (clampedZ !== curZ) hitZ = true;
      curX = clampedX;
      curZ = clampedZ;
    }
  }

  stateOut.x = curX;
  stateOut.z = curZ;
  stateOut.collided = hitBoundary || hitWall || hitProp;
  stateOut.hitBoundary = hitBoundary;
  stateOut.hitProp = hitProp;
  stateOut.steppedOverProp = steppedOverProp;
  stateOut.hitX = hitX;
  stateOut.hitZ = hitZ;
}

/**
 * Returns true when `(row, col)` is inside `maze.grid` and marked as a
 * walkable `CELL_TYPES.PATH` tile.
 */
export function isCellWalkable(row, col, maze) {
  if (!isValidGridPosition(row, col, maze)) {
    return false;
  }
  return isWithinBounds(maze.grid, row, col) && maze.grid[row][col] === CELL_TYPES.PATH;
}

/**
 * Computes world-space outer X/Z boundaries for a circular collider of `radius`
 * moving inside `maze.grid`. Optionally writes into `out` to avoid allocation.
 *
 * @param {object} maze
 * @param {number} [radius=PLAYER_RADIUS]
 * @param {object|null} [out=null]
 * @returns {{ originX: number, originZ: number, minX: number, maxX: number, minZ: number, maxZ: number, rows: number, cols: number } | null}
 */
export function getCollisionWorldBounds(maze, radius = PLAYER_RADIUS, out = null) {
  const target = out || {
    originX: 0,
    originZ: 0,
    minX: 0,
    maxX: 0,
    minZ: 0,
    maxZ: 0,
    rows: 0,
    cols: 0,
  };
  return populateCollisionBounds(maze, radius, target) ? target : null;
}

/**
 * Checks whether a circular collider `(x, z, radius)` is inside walkable maze
 * space and clear of all maze boundaries, non-walkable wall cells, and
 * optional active `propColliders`.
 *
 * @param {number} x
 * @param {number} z
 * @param {object} maze
 * @param {number} [radius=PLAYER_RADIUS]
 * @param {object} [options]
 * @returns {boolean}
 */
export function isPositionClear(x, z, maze, radius = PLAYER_RADIUS, options = {}) {
  if (!Number.isFinite(x) || !Number.isFinite(z) || !maze?.grid) {
    return false;
  }

  const safeRadius = Number.isFinite(radius) ? Math.max(0, radius) : PLAYER_RADIUS;
  const frame = acquireCollisionScratchFrame();
  try {
    if (!populateCollisionBounds(maze, safeRadius, frame.bounds)) {
      return false;
    }

    const bounds = frame.bounds;
    if (
      x < bounds.minX - CLEARANCE_EPSILON ||
      x > bounds.maxX + CLEARANCE_EPSILON ||
      z < bounds.minZ - CLEARANCE_EPSILON ||
      z > bounds.maxZ + CLEARANCE_EPSILON
    ) {
      return false;
    }

    const cell = worldToGrid(x, z, maze);
    if (!cell || !isCellWalkable(cell.row, cell.col, maze)) {
      return false;
    }

    const effectiveRadius = Math.max(0, safeRadius - CLEARANCE_EPSILON);
    if (effectiveRadius <= 0) {
      return true;
    }

    const rSq = effectiveRadius * effectiveRadius;
    const minRow = Math.max(0, cell.row - 1);
    const maxRow = Math.min(bounds.rows - 1, cell.row + 1);
    const minCol = Math.max(0, cell.col - 1);
    const maxCol = Math.min(bounds.cols - 1, cell.col + 1);
    const grid = maze.grid;

    for (let r = minRow; r <= maxRow; r += 1) {
      const boxMinZ = bounds.originZ + r * CELL_SIZE;
      const boxMaxZ = boxMinZ + CELL_SIZE;
      const rowArr = grid[r];
      for (let c = minCol; c <= maxCol; c += 1) {
        if (rowArr[c] === CELL_TYPES.PATH) continue;
        const boxMinX = bounds.originX + c * CELL_SIZE;
        const boxMaxX = boxMinX + CELL_SIZE;
        if (distanceSqToBoxBounds(x, z, boxMinX, boxMaxX, boxMinZ, boxMaxZ) < rSq) {
          return false;
        }
      }
    }

    const propColliders = options?.propColliders;
    if (propColliders && !options?.ignorePropColliders) {
      const propCount = gatherPropCandidates(
        x,
        z,
        effectiveRadius,
        propColliders,
        options,
        frame
      );
      for (let i = 0; i < propCount; i += 1) {
        if (frame.propCandidates[i].distSq < rSq) {
          return false;
        }
      }
    }

    return true;
  } finally {
    releaseCollisionScratchFrame();
  }
}

/**
 * Resolves circular collider `(x, z)` against `maze.grid` walls, outer maze
 * boundaries, and optional `propColliders` in world X/Z space.
 *
 * @param {number} x
 * @param {number} z
 * @param {object} maze
 * @param {object} [options]
 * @param {number} [options.radius=PLAYER_RADIUS]
 * @param {number} [options.passes=DEFAULT_COLLISION_PASSES]
 * @param {Array|object|null} [options.propColliders=null]
 * @param {boolean} [options.ignorePropColliders=false]
 * @param {Array|null} [options.blockingCells=null] Optional reusable array for blocked cell records
 * @param {object|null} [options.out=null] Optional reusable result object
 * @returns {{ x: number, z: number, collided: boolean, hitBoundary: boolean, hitProp: boolean, hitX: boolean, hitZ: boolean, blockingCells: Array<{ row: number, col: number, distSq: number }> }}
 */
export function resolveGridCollision(x, z, maze, options = {}) {
  const radius = Number.isFinite(options?.radius)
    ? Math.max(0, options.radius)
    : PLAYER_RADIUS;
  const passes =
    Number.isInteger(options?.passes) && options.passes > 0
      ? Math.min(MAX_COLLISION_PASSES, options.passes)
      : DEFAULT_COLLISION_PASSES;

  const blockingCells = Array.isArray(options?.blockingCells)
    ? options.blockingCells
    : [];
  blockingCells.length = 0;

  const out = options?.out && typeof options.out === 'object' ? options.out : {};

  const frame = acquireCollisionScratchFrame();
  try {
    if (
      !Number.isFinite(x) ||
      !Number.isFinite(z) ||
      !populateCollisionBounds(maze, radius, frame.bounds)
    ) {
      out.x = Number.isFinite(x) ? x : 0;
      out.z = Number.isFinite(z) ? z : 0;
      out.collided = false;
      out.hitBoundary = false;
      out.hitProp = false;
      out.steppedOverProp = false;
      out.hitX = false;
      out.hitZ = false;
      out.blockingCells = blockingCells;
      return out;
    }

    const stepState = frame.stepState;
    runCollisionStep(
      x,
      z,
      maze,
      radius,
      passes,
      frame.bounds,
      frame,
      stepState,
      blockingCells,
      options?.propColliders || null,
      options
    );

    out.x = stepState.x;
    out.z = stepState.z;
    out.collided = stepState.collided;
    out.hitBoundary = stepState.hitBoundary;
    out.hitProp = stepState.hitProp;
    out.steppedOverProp = stepState.steppedOverProp;
    out.hitX = stepState.hitX;
    out.hitZ = stepState.hitZ;
    out.blockingCells = blockingCells;
    return out;
  } finally {
    releaseCollisionScratchFrame();
  }
}

/**
 * Advances continuous X/Z movement using distance-bounded substeps so high
 * speeds or frame hitches cannot tunnel through maze walls, bounds, or thin
 * elevator prop/door colliders.
 *
 * @param {number} startX
 * @param {number} startZ
 * @param {number} deltaX
 * @param {number} deltaZ
 * @param {object} maze
 * @param {object} [options]
 * @param {number} [options.radius=PLAYER_RADIUS]
 * @param {number} [options.maxStep=DEFAULT_MAX_SUBSTEP]
 * @param {number} [options.passes=DEFAULT_COLLISION_PASSES]
 * @param {Array|object|null} [options.propColliders=null]
 * @param {boolean} [options.ignorePropColliders=false]
 * @param {Array|null} [options.blockingCells=null]
 * @param {object|null} [options.out=null]
 * @returns {{ x: number, z: number, collided: boolean, hitBoundary: boolean, hitProp: boolean, hitX: boolean, hitZ: boolean, blockingCells: Array<{ row: number, col: number, distSq: number }>, substeps: number, hasMidpoint: boolean, midX: number, midZ: number }}
 */
export function moveWithSubsteps(
  startX,
  startZ,
  deltaX,
  deltaZ,
  maze,
  options = {}
) {
  const safeStartX = Number.isFinite(startX) ? startX : 0;
  const safeStartZ = Number.isFinite(startZ) ? startZ : 0;
  const safeDeltaX = Number.isFinite(deltaX) ? deltaX : 0;
  const safeDeltaZ = Number.isFinite(deltaZ) ? deltaZ : 0;

  const blockingCells = Array.isArray(options?.blockingCells)
    ? options.blockingCells
    : [];
  blockingCells.length = 0;

  const out = options?.out && typeof options.out === 'object' ? options.out : {};

  if (!maze?.grid) {
    out.x = safeStartX;
    out.z = safeStartZ;
    out.collided = false;
    out.hitBoundary = false;
    out.hitProp = false;
    out.steppedOverProp = false;
    out.hitX = false;
    out.hitZ = false;
    out.blockingCells = blockingCells;
    out.substeps = 0;
    out.hasMidpoint = false;
    out.midX = safeStartX;
    out.midZ = safeStartZ;
    return out;
  }

  const radius = Number.isFinite(options?.radius)
    ? Math.max(0.05, options.radius)
    : PLAYER_RADIUS;
  const requestedMaxStep = Number.isFinite(options?.maxStep)
    ? clamp(options.maxStep, 0.05, 0.5)
    : DEFAULT_MAX_SUBSTEP;
  const propColliders = options?.propColliders || null;
  const hasProps = Boolean(propColliders && !options?.ignorePropColliders);
  // Prevent tunneling through thin 0.08m..0.12m prop walls/doors even for smaller radii
  const maxStep = hasProps
    ? Math.min(requestedMaxStep, Math.max(0.08, radius * 0.75))
    : requestedMaxStep;

  const passes =
    Number.isInteger(options?.passes) && options.passes > 0
      ? Math.min(MAX_COLLISION_PASSES, options.passes)
      : DEFAULT_COLLISION_PASSES;

  const distance = Math.hypot(safeDeltaX, safeDeltaZ);
  const steps =
    distance > 0
      ? Math.min(MAX_SUBSTEPS, Math.max(1, Math.ceil(distance / maxStep)))
      : 1;

  const stepX = safeDeltaX / steps;
  const stepZ = safeDeltaZ / steps;

  const frame = acquireCollisionScratchFrame();
  try {
    if (!populateCollisionBounds(maze, radius, frame.bounds)) {
      out.x = safeStartX + safeDeltaX;
      out.z = safeStartZ + safeDeltaZ;
      out.collided = false;
      out.hitBoundary = false;
      out.hitProp = false;
      out.steppedOverProp = false;
      out.hitX = false;
      out.hitZ = false;
      out.blockingCells = blockingCells;
      out.substeps = steps;
      out.hasMidpoint = false;
      out.midX = safeStartX;
      out.midZ = safeStartZ;
      return out;
    }

    let curX = safeStartX;
    let curZ = safeStartZ;
    let collided = false;
    let hitBoundary = false;
    let hitProp = false;
    let steppedOverProp = false;
    let hitX = false;
    let hitZ = false;
    const stepState = frame.stepState;
    const midStepIndex = (steps - 1) >> 1;
    let midX = safeStartX;
    let midZ = safeStartZ;

    for (let i = 0; i < steps; i += 1) {
      runCollisionStep(
        curX + stepX,
        curZ + stepZ,
        maze,
        radius,
        passes,
        frame.bounds,
        frame,
        stepState,
        blockingCells,
        propColliders,
        options
      );

      curX = stepState.x;
      curZ = stepState.z;

      if (i === midStepIndex) {
        midX = curX;
        midZ = curZ;
      }

      if (stepState.collided) collided = true;
      if (stepState.hitBoundary) hitBoundary = true;
      if (stepState.hitProp) hitProp = true;
      if (stepState.steppedOverProp) steppedOverProp = true;
      if (stepState.hitX) hitX = true;
      if (stepState.hitZ) hitZ = true;
    }

    out.x = curX;
    out.z = curZ;
    out.collided = collided;
    out.hitBoundary = hitBoundary;
    out.hitProp = hitProp;
    out.steppedOverProp = steppedOverProp;
    out.hitX = hitX;
    out.hitZ = hitZ;
    out.blockingCells = blockingCells;
    out.substeps = steps;
    out.hasMidpoint = Boolean(collided && steps > 1);
    out.midX = out.hasMidpoint ? midX : curX;
    out.midZ = out.hasMidpoint ? midZ : curZ;
    return out;
  } finally {
    releaseCollisionScratchFrame();
  }
}

/**
 * Validates and corrects an initial or restored world-space `(x, z)` position
 * so it sits safely inside a walkable maze cell and outside wall and optional
 * prop colliders.
 *
 * @param {number} x
 * @param {number} z
 * @param {object} maze
 * @param {object} [options]
 * @param {number} [options.radius=PLAYER_RADIUS]
 * @returns {{ x: number, z: number, corrected: boolean, valid: boolean, cell: { row: number, col: number } | null }}
 */
export function resolveSafeSpawnPosition(x, z, maze, options = {}) {
  const radius = Number.isFinite(options?.radius)
    ? Math.max(0.05, options.radius)
    : PLAYER_RADIUS;

  if (!maze?.grid || !Array.isArray(maze.grid) || maze.grid.length === 0) {
    return {
      x: Number.isFinite(x) ? x : 0,
      z: Number.isFinite(z) ? z : 0,
      corrected: false,
      valid: false,
      cell: null,
    };
  }

  const hasFiniteCoords = Number.isFinite(x) && Number.isFinite(z);
  if (hasFiniteCoords && isPositionClear(x, z, maze, radius, options)) {
    return {
      x,
      z,
      corrected: false,
      valid: true,
      cell: worldToGrid(x, z, maze),
    };
  }

  if (hasFiniteCoords) {
    const resolved = resolveGridCollision(x, z, maze, {
      radius,
      passes: 4,
      propColliders: options?.propColliders || null,
      ignorePropColliders: Boolean(options?.ignorePropColliders),
      ignorePropKinds: options?.ignorePropKinds || null,
      shouldIgnorePropCollider: options?.shouldIgnorePropCollider || null,
    });
    if (isPositionClear(resolved.x, resolved.z, maze, radius, options)) {
      return {
        x: resolved.x,
        z: resolved.z,
        corrected: true,
        valid: true,
        cell: worldToGrid(resolved.x, resolved.z, maze),
      };
    }
  }

  // Fallback: locate nearest walkable cell to the requested point, or maze.start.
  const grid = maze.grid;
  const rows = grid.length;
  const cols = Array.isArray(grid[0]) ? grid[0].length : 0;

  let bestCell = null;
  if (hasFiniteCoords && rows > 0 && cols > 0) {
    let bestDistSq = Infinity;
    for (let r = 0; r < rows; r += 1) {
      const rowArr = grid[r];
      if (!Array.isArray(rowArr)) continue;
      for (let c = 0; c < cols; c += 1) {
        if (rowArr[c] !== CELL_TYPES.PATH) continue;
        const center = gridToWorld(r, c, maze);
        if (!center) continue;
        const dx = center.x - x;
        const dz = center.z - z;
        const distSq = dx * dx + dz * dz;
        if (distSq < bestDistSq) {
          bestDistSq = distSq;
          bestCell = { row: r, col: c, world: center };
        }
      }
    }
  } else if (
    maze.start &&
    isCellWalkable(maze.start.row, maze.start.col, maze)
  ) {
    const startWorld = gridToWorld(maze.start.row, maze.start.col, maze);
    if (startWorld) {
      bestCell = { row: maze.start.row, col: maze.start.col, world: startWorld };
    }
  }

  if (!bestCell) {
    for (let r = 0; r < rows && !bestCell; r += 1) {
      const rowArr = grid[r];
      if (!Array.isArray(rowArr)) continue;
      for (let c = 0; c < cols; c += 1) {
        if (rowArr[c] === CELL_TYPES.PATH) {
          const center = gridToWorld(r, c, maze);
          if (center) {
            bestCell = { row: r, col: c, world: center };
            break;
          }
        }
      }
    }
  }

  if (!bestCell) {
    return {
      x: 0,
      z: 0,
      corrected: true,
      valid: false,
      cell: null,
    };
  }

  const finalRes = resolveGridCollision(bestCell.world.x, bestCell.world.z, maze, {
    radius,
    passes: 3,
    propColliders: options?.propColliders || null,
    ignorePropColliders: Boolean(options?.ignorePropColliders),
    ignorePropKinds: options?.ignorePropKinds || null,
    shouldIgnorePropCollider: options?.shouldIgnorePropCollider || null,
  });

  return {
    x: finalRes.x,
    z: finalRes.z,
    corrected: true,
    valid: isPositionClear(finalRes.x, finalRes.z, maze, radius, options),
    cell: worldToGrid(finalRes.x, finalRes.z, maze) || {
      row: bestCell.row,
      col: bestCell.col,
    },
  };
}

/**
 * Checks whether an unobstructed straight-line 2D segment exists between
 * `(x0, z0)` and `(x1, z1)` across walkable cells in `maze.grid` (2D DDA).
 * Prevents players from triggering interactions through walls or solid corners.
 */
export function hasLineOfSightInMaze(x0, z0, x1, z1, maze) {
  const grid = maze?.grid;
  if (
    !Array.isArray(grid) ||
    grid.length === 0 ||
    !Array.isArray(grid[0]) ||
    !Number.isFinite(x0) ||
    !Number.isFinite(z0) ||
    !Number.isFinite(x1) ||
    !Number.isFinite(z1)
  ) {
    return false;
  }

  const rows = grid.length;
  const cols = grid[0].length;
  if (cols === 0) return false;

  const originX = -(cols * CELL_SIZE) / 2;
  const originZ = -(rows * CELL_SIZE) / 2;

  const gx0 = (x0 - originX) / CELL_SIZE;
  const gz0 = (z0 - originZ) / CELL_SIZE;
  const gx1 = (x1 - originX) / CELL_SIZE;
  const gz1 = (z1 - originZ) / CELL_SIZE;

  let col = Math.floor(gx0);
  let row = Math.floor(gz0);
  const endCol = Math.floor(gx1);
  const endRow = Math.floor(gz1);

  if (
    row < 0 ||
    row >= rows ||
    col < 0 ||
    col >= cols ||
    endRow < 0 ||
    endRow >= rows ||
    endCol < 0 ||
    endCol >= cols
  ) {
    return false;
  }

  if (
    grid[row][col] !== CELL_TYPES.PATH ||
    grid[endRow][endCol] !== CELL_TYPES.PATH
  ) {
    return false;
  }

  if (row === endRow && col === endCol) {
    return true;
  }

  const dx = gx1 - gx0;
  const dz = gz1 - gz0;
  const stepCol = dx > 0 ? 1 : dx < 0 ? -1 : 0;
  const stepRow = dz > 0 ? 1 : dz < 0 ? -1 : 0;

  const tDeltaX = stepCol !== 0 ? Math.abs(1 / dx) : Infinity;
  const tDeltaZ = stepRow !== 0 ? Math.abs(1 / dz) : Infinity;

  let tMaxX =
    stepCol > 0
      ? (col + 1 - gx0) * tDeltaX
      : stepCol < 0
        ? (gx0 - col) * tDeltaX
        : Infinity;
  let tMaxZ =
    stepRow > 0
      ? (row + 1 - gz0) * tDeltaZ
      : stepRow < 0
        ? (gz0 - row) * tDeltaZ
        : Infinity;

  const maxSteps = rows + cols + 4;
  for (let iter = 0; iter < maxSteps; iter += 1) {
    if (row === endRow && col === endCol) {
      return true;
    }

    if (Math.abs(tMaxX - tMaxZ) <= 1e-7) {
      const nextCol = col + stepCol;
      const nextRow = row + stepRow;
      if (
        nextCol < 0 ||
        nextCol >= cols ||
        nextRow < 0 ||
        nextRow >= rows ||
        grid[row][nextCol] !== CELL_TYPES.PATH ||
        grid[nextRow][col] !== CELL_TYPES.PATH ||
        grid[nextRow][nextCol] !== CELL_TYPES.PATH
      ) {
        return false;
      }
      col = nextCol;
      row = nextRow;
      tMaxX += tDeltaX;
      tMaxZ += tDeltaZ;
    } else if (tMaxX < tMaxZ) {
      col += stepCol;
      tMaxX += tDeltaX;
      if (col < 0 || col >= cols || grid[row][col] !== CELL_TYPES.PATH) {
        return false;
      }
    } else {
      row += stepRow;
      tMaxZ += tDeltaZ;
      if (row < 0 || row >= rows || grid[row][col] !== CELL_TYPES.PATH) {
        return false;
      }
    }
  }

  return row === endRow && col === endCol;
}

/**
 * Counts distinct interior wall cells (`CELL_TYPES.WALL`) crossed along the 2D
 * horizontal sound path between `(x0, z0)` and `(x1, z1)` using exact zero-allocation
 * 2D DDA traversal over `maze.grid`.
 *
 * Acoustic stability guarantees:
 * - Excludes both the listener's starting cell and the source's ending cell so
 *   standing near wall boundaries or doorway frames never falsely triggers occlusion.
 * - On diagonal corner grazes (`|tMaxX - tMaxZ| <= 1e-3`), allows sound diffraction
 *   through an open flanking doorway cell instead of abruptly toggling occlusion.
 * - Caps traversal at `maxWalls` (default `4`) to bound per-query cost.
 */
export function countOccludingWallsInMaze(x0, z0, x1, z1, maze, maxWalls = 4) {
  const grid = maze?.grid;
  if (
    !Array.isArray(grid) ||
    grid.length === 0 ||
    !Array.isArray(grid[0]) ||
    !Number.isFinite(x0) ||
    !Number.isFinite(z0) ||
    !Number.isFinite(x1) ||
    !Number.isFinite(z1)
  ) {
    return 0;
  }

  const rows = grid.length;
  const cols = grid[0].length;
  if (cols === 0) return 0;

  const dxWorld = x1 - x0;
  const dzWorld = z1 - z0;
  const distSq = dxWorld * dxWorld + dzWorld * dzWorld;
  const minCheckDist = CELL_SIZE * 0.35;
  if (distSq <= minCheckDist * minCheckDist) {
    return 0;
  }

  const originX = -(cols * CELL_SIZE) / 2;
  const originZ = -(rows * CELL_SIZE) / 2;

  const gx0 = (x0 - originX) / CELL_SIZE;
  const gz0 = (z0 - originZ) / CELL_SIZE;
  const gx1 = (x1 - originX) / CELL_SIZE;
  const gz1 = (z1 - originZ) / CELL_SIZE;

  const startCol = Math.floor(gx0);
  const startRow = Math.floor(gz0);
  const endCol = Math.floor(gx1);
  const endRow = Math.floor(gz1);

  if (startRow === endRow && startCol === endCol) {
    return 0;
  }

  const wallCap =
    Number.isFinite(maxWalls) && maxWalls > 0 ? Math.floor(maxWalls) : 4;

  let col = startCol;
  let row = startRow;

  const dx = gx1 - gx0;
  const dz = gz1 - gz0;
  const stepCol = dx > 0 ? 1 : dx < 0 ? -1 : 0;
  const stepRow = dz > 0 ? 1 : dz < 0 ? -1 : 0;

  const tDeltaX = stepCol !== 0 ? Math.abs(1 / dx) : Infinity;
  const tDeltaZ = stepRow !== 0 ? Math.abs(1 / dz) : Infinity;

  let tMaxX =
    stepCol > 0
      ? (col + 1 - gx0) * tDeltaX
      : stepCol < 0
        ? (gx0 - col) * tDeltaX
        : Infinity;
  let tMaxZ =
    stepRow > 0
      ? (row + 1 - gz0) * tDeltaZ
      : stepRow < 0
        ? (gz0 - row) * tDeltaZ
        : Infinity;

  let wallCount = 0;
  const maxSteps = Math.min(rows + cols + 4, 64);

  for (let iter = 0; iter < maxSteps; iter += 1) {
    if (row === endRow && col === endCol) {
      break;
    }

    if (Math.abs(tMaxX - tMaxZ) <= 1e-3) {
      // Diagonal corner crossing: sound diffracts around an open doorway corner.
      // Only count a wall if both orthogonal flanking cells are solid walls.
      const nextCol = col + stepCol;
      const nextRow = row + stepRow;
      const flankAIsWall =
        row >= 0 &&
        row < rows &&
        nextCol >= 0 &&
        nextCol < cols &&
        grid[row][nextCol] === CELL_TYPES.WALL;
      const flankBIsWall =
        nextRow >= 0 &&
        nextRow < rows &&
        col >= 0 &&
        col < cols &&
        grid[nextRow][col] === CELL_TYPES.WALL;
      if (flankAIsWall && flankBIsWall) {
        wallCount += 1;
        if (wallCount >= wallCap) return wallCap;
      }
      col = nextCol;
      row = nextRow;
      tMaxX += tDeltaX;
      tMaxZ += tDeltaZ;
    } else if (tMaxX < tMaxZ) {
      col += stepCol;
      tMaxX += tDeltaX;
    } else {
      row += stepRow;
      tMaxZ += tDeltaZ;
    }

    if (row === endRow && col === endCol) {
      break;
    }
    if (row === startRow && col === startCol) {
      continue;
    }

    if (
      row >= 0 &&
      row < rows &&
      col >= 0 &&
      col < cols &&
      grid[row][col] === CELL_TYPES.WALL
    ) {
      wallCount += 1;
      if (wallCount >= wallCap) {
        return wallCap;
      }
    }
  }

  return wallCount;
}

/**
 * Authoritative safety margin added to an agent's physical collision radius
 * for navigation planning. Accounts for segment-sampling chord tolerances and
 * continuous movement integration so the planner never approves a passage
 * narrower than physical collision can traverse.
 */
export const NAV_CLEARANCE_MARGIN = 0.02;

/**
 * Segment sampling interval (meters) for swept-circle corridor clearance checks.
 */
export const NAV_SEGMENT_SAMPLE_STEP = 0.16;

/**
 * Computes the authoritative navigation clearance radius for an agent given its
 * physical collision radius.
 */
export function getNavigationClearanceRadius(
  physicalRadius = PLAYER_RADIUS,
  margin = NAV_CLEARANCE_MARGIN
) {
  const safeRadius = Number.isFinite(physicalRadius)
    ? Math.max(0.05, physicalRadius)
    : PLAYER_RADIUS;
  const safeMargin = Number.isFinite(margin)
    ? Math.max(0, margin)
    : NAV_CLEARANCE_MARGIN;
  return safeRadius + safeMargin;
}

/**
 * Authoritative point clearance test matching `resolveGridCollision` against
 * walkable `maze.grid` walls and active Android `propColliders` (`propCollisionIndex`).
 */
export function isPointClearInMaze(
  x,
  z,
  maze,
  clearanceRadius = PLAYER_RADIUS,
  options = null
) {
  if (!maze?.grid || !Number.isFinite(x) || !Number.isFinite(z)) {
    return false;
  }

  const ignoreProps = options?.ignoreProps === true || options?.ignorePropColliders === true;
  const resolvedPropColliders = ignoreProps
    ? null
    : options && options.propColliders !== undefined
      ? options.propColliders
      : maze.propColliders || null;

  return isPositionClear(x, z, maze, clearanceRadius, {
    ...(options || {}),
    ignorePropColliders: ignoreProps,
    propColliders: resolvedPropColliders,
    allowStepOver:
      options?.allowStepOver !== undefined
        ? Boolean(options.allowStepOver)
        : Boolean(options?.ignoreTraversable),
    includeEnemyOnly:
      options?.includeEnemyOnly === true || options?.actorType === 'enemy',
  });
}

/**
 * Authoritative swept-circle segment clearance test against maze walls and
 * active prop colliders.
 */
export function isSegmentClearInMaze(
  fromPos,
  toPos,
  maze,
  clearanceRadius = PLAYER_RADIUS,
  options = null
) {
  if (
    !maze?.grid ||
    !fromPos ||
    !toPos ||
    !Number.isFinite(fromPos.x) ||
    !Number.isFinite(fromPos.z) ||
    !Number.isFinite(toPos.x) ||
    !Number.isFinite(toPos.z)
  ) {
    return false;
  }

  if (!hasLineOfSightInMaze(fromPos.x, fromPos.z, toPos.x, toPos.z, maze)) {
    return false;
  }

  const r = Number.isFinite(clearanceRadius)
    ? Math.max(0, clearanceRadius)
    : PLAYER_RADIUS;
  if (r <= 1e-4) {
    return true;
  }

  const dx = toPos.x - fromPos.x;
  const dz = toPos.z - fromPos.z;
  const dist = Math.hypot(dx, dz);
  if (dist < 1e-4) {
    return isPointClearInMaze(toPos.x, toPos.z, maze, r, options);
  }

  const step =
    options && Number.isFinite(options.step) && options.step > 0
      ? options.step
      : NAV_SEGMENT_SAMPLE_STEP;
  const steps = Math.max(1, Math.ceil(dist / step));
  const ux = dx / dist;
  const uz = dz / dist;

  const startGraceRadius =
    options &&
    Number.isFinite(options.startGraceRadius) &&
    options.startGraceRadius > 0 &&
    options.startGraceRadius < r
      ? options.startGraceRadius
      : null;
  const startGraceDist =
    options &&
    Number.isFinite(options.startGraceDist) &&
    options.startGraceDist > 0
      ? options.startGraceDist
      : 0.18;

  for (let i = 0; i <= steps; i += 1) {
    const d = i === steps ? dist : Math.min(dist, i * step);
    const cx = fromPos.x + ux * d;
    const cz = fromPos.z + uz * d;
    const sampleRadius =
      startGraceRadius !== null && i < steps && d <= startGraceDist
        ? startGraceRadius
        : r;
    if (!isPointClearInMaze(cx, cz, maze, sampleRadius, options)) {
      return false;
    }
  }

  return true;
}

