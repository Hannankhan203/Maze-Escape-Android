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
 * Pure native horizontal (XZ) maze-grid collision solver for THE ABYSS Android.
 *
 * Implements circle-vs-AABB collision against non-walkable `maze.grid` cells
 * and outer maze world boundaries using canonical `worldCoords` dimensions
 * (`CELL_SIZE = 4.0m`, `PLAYER_RADIUS = 0.75m`).
 *
 * Designed for zero-allocation per-frame execution inside `requestAnimationFrame`
 * when callers supply a reusable `options.out` buffer, while returning fresh
 * plain result objects for standalone queries.
 */

export const DEFAULT_MAX_SUBSTEP = 0.25;
export const DEFAULT_COLLISION_PASSES = 3;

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

  // Fallback when circle center sits inside the solid wall AABB: eject via nearest face.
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

function runCollisionStep(
  x,
  z,
  maze,
  radius,
  passes,
  bounds,
  frame,
  stateOut,
  blockingCells
) {
  let curX = clamp(x, bounds.minX, bounds.maxX);
  let curZ = clamp(z, bounds.minZ, bounds.maxZ);
  let hitBoundary = curX !== x || curZ !== z;
  let hitX = curX !== x;
  let hitZ = curZ !== z;

  const candidates = frame.candidates;
  const resolveOut = frame.resolveOut;
  const grid = maze.grid;
  const originX = bounds.originX;
  const originZ = bounds.originZ;
  const rows = bounds.rows;
  const cols = bounds.cols;
  let hitWall = false;

  for (let pass = 0; pass < passes; pass += 1) {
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

    if (candidateCount === 0) {
      break;
    }

    // Resolving the nearest face first prevents snagging on seams between adjacent wall cells.
    sortCandidatesByDistSq(candidates, candidateCount);

    let passAdjusted = false;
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
        passAdjusted = true;
        hitWall = true;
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

    const clampedX = clamp(curX, bounds.minX, bounds.maxX);
    const clampedZ = clamp(curZ, bounds.minZ, bounds.maxZ);
    if (clampedX !== curX || clampedZ !== curZ) {
      hitBoundary = true;
      if (clampedX !== curX) hitX = true;
      if (clampedZ !== curZ) hitZ = true;
      curX = clampedX;
      curZ = clampedZ;
    }

    if (!passAdjusted) {
      break;
    }
  }

  stateOut.x = curX;
  stateOut.z = curZ;
  stateOut.collided = hitBoundary || hitWall;
  stateOut.hitBoundary = hitBoundary;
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
 * space and clear of all maze boundaries and non-walkable wall cells.
 *
 * @param {number} x
 * @param {number} z
 * @param {object} maze
 * @param {number} [radius=PLAYER_RADIUS]
 * @returns {boolean}
 */
export function isPositionClear(x, z, maze, radius = PLAYER_RADIUS) {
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

    return true;
  } finally {
    releaseCollisionScratchFrame();
  }
}

/**
 * Resolves circular collider `(x, z)` against `maze.grid` walls and outer maze
 * boundaries in world X/Z space.
 *
 * @param {number} x
 * @param {number} z
 * @param {object} maze
 * @param {object} [options]
 * @param {number} [options.radius=PLAYER_RADIUS]
 * @param {number} [options.passes=DEFAULT_COLLISION_PASSES]
 * @param {Array|null} [options.blockingCells=null] Optional reusable array for blocked cell records
 * @param {object|null} [options.out=null] Optional reusable result object
 * @returns {{ x: number, z: number, collided: boolean, hitBoundary: boolean, hitX: boolean, hitZ: boolean, blockingCells: Array<{ row: number, col: number, distSq: number }> }}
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
      blockingCells
    );

    out.x = stepState.x;
    out.z = stepState.z;
    out.collided = stepState.collided;
    out.hitBoundary = stepState.hitBoundary;
    out.hitX = stepState.hitX;
    out.hitZ = stepState.hitZ;
    out.blockingCells = blockingCells;
    return out;
  } finally {
    releaseCollisionScratchFrame();
  }
}

/**
 * Advances continuous X/Z movement using distance-bounded substeps (~0.25m max)
 * so high speeds or frame hitches cannot tunnel through maze walls or bounds.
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
 * @param {Array|null} [options.blockingCells=null]
 * @param {object|null} [options.out=null]
 * @returns {{ x: number, z: number, collided: boolean, hitBoundary: boolean, hitX: boolean, hitZ: boolean, blockingCells: Array<{ row: number, col: number, distSq: number }>, substeps: number }}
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
  const maxStep = Number.isFinite(options?.maxStep)
    ? clamp(options.maxStep, 0.05, 0.5)
    : DEFAULT_MAX_SUBSTEP;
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
        blockingCells
      );

      curX = stepState.x;
      curZ = stepState.z;

      if (i === midStepIndex) {
        midX = curX;
        midZ = curZ;
      }

      if (stepState.collided) collided = true;
      if (stepState.hitBoundary) hitBoundary = true;
      if (stepState.hitX) hitX = true;
      if (stepState.hitZ) hitZ = true;
    }

    out.x = curX;
    out.z = curZ;
    out.collided = collided;
    out.hitBoundary = hitBoundary;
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
 * so it sits safely inside a walkable maze cell and outside wall colliders.
 *
 * Strategy:
 * 1. If `(x, z)` is already clear, return it unchanged (`corrected: false`).
 * 2. Attempt direct wall/bounds push-out via `resolveGridCollision`.
 * 3. If still blocked (e.g. embedded deep inside walls or outside maze bounds),
 *    snap to the nearest walkable cell center (or `maze.start` / first path cell).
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
  if (hasFiniteCoords && isPositionClear(x, z, maze, radius)) {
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
    });
    if (isPositionClear(resolved.x, resolved.z, maze, radius)) {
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
  });

  return {
    x: finalRes.x,
    z: finalRes.z,
    corrected: true,
    valid: isPositionClear(finalRes.x, finalRes.z, maze, radius),
    cell: worldToGrid(finalRes.x, finalRes.z, maze) || {
      row: bestCell.row,
      col: bestCell.col,
    },
  };
}
