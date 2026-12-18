/**
 * Deterministic, seed-driven placement engine for THE ABYSS Android
 * P02: Environmental Hazard Decoys (Prop #16).
 *
 * Implements exactly nine 100% non-lethal, non-interactive environmental
 * camouflage fixture layers translated from
 * `reference/environmental-props-reference/source/src/game/generation/hazardPlacement.js`:
 *
 *   1. Floor grates (`floorGrateDecoys` / `maze-floor-grate-decoys`)
 *   2. Wall-collapse camouflage (`wallCollapseDecoys` / `maze-wall-collapse-decoys`)
 *   3. Water tanks with condensation drips (`waterTankDecoys` / `maze-water-tank-decoys`)
 *   4. Suspended machinery (`suspendedMachineryDecoys` / `maze-suspended-machinery-decoys`)
 *   5. Ventilation ducts (`ventilationDuctDecoys` / `maze-ventilation-duct-decoys`)
 *   6. Ceiling-collapse camouflage (`ceilingCollapseDecoys` / `maze-ceiling-collapse-decoys`)
 *   7. Electrical wiring (`electricalWiringDecoys` / `maze-electrical-wiring-decoys`)
 *   8. Steam pipes (`steamPipeDecoys` / `maze-steam-pipe-decoys`)
 *   9. Falling pipe bundles (`fallingPipesDecoys` / `maze-falling-pipes-decoys`)
 *
 * Intentionally excludes a tenth rotten-furniture decoy layer because
 * existing P01 environmental props already provide that camouflage.
 *
 * Safety & determinism guarantees:
 * - Every layer uses an isolated salted RNG stream (`createRng`) so maze
 *   topology, collectibles, keycards, and P01 prop streams are never perturbed.
 * - Excludes start/exit areas, elevator zones, active hazards, hiding spots,
 *   collectibles, keycards, conflicting P01 environmental props / wall faces,
 *   and cells or wall faces claimed by earlier decoy layers.
 * - Produces zero collision damage, zero interactive triggers, and zero
 *   blocking player colliders.
 */

import { createRng, shuffleWithRng } from '../../utils/rng';
import { CELL_SIZE } from '../world/worldCoords';
import { HAZARD_TYPES } from './hazardTypes';
import { CELL_TYPES } from './mazeConfig';
import { exploreReachableCells } from './pathfinder';
import { sortCandidatesByPreference } from './placementPreferences';

export const DECOY_LAYER_KEYS = Object.freeze([
  'floorGrateDecoys',
  'wallCollapseDecoys',
  'waterTankDecoys',
  'suspendedMachineryDecoys',
  'ventilationDuctDecoys',
  'ceilingCollapseDecoys',
  'electricalWiringDecoys',
  'steamPipeDecoys',
  'fallingPipesDecoys',
]);

const WALL_MOUNT_DIRECTIONS = Object.freeze([
  Object.freeze({ side: 'north', dr: -1, dc: 0, yaw: 0 }),
  Object.freeze({ side: 'south', dr: 1, dc: 0, yaw: Math.PI }),
  Object.freeze({ side: 'west', dr: 0, dc: -1, yaw: Math.PI * 0.5 }),
  Object.freeze({ side: 'east', dr: 0, dc: 1, yaw: -Math.PI * 0.5 }),
]);

const OPEN_SURGE_DIRECTIONS = Object.freeze([
  Object.freeze({ side: 'south', dr: 1, dc: 0, yaw: 0 }),
  Object.freeze({ side: 'north', dr: -1, dc: 0, yaw: Math.PI }),
  Object.freeze({ side: 'east', dr: 0, dc: 1, yaw: Math.PI * 0.5 }),
  Object.freeze({ side: 'west', dr: 0, dc: -1, yaw: -Math.PI * 0.5 }),
]);

export const FLOOR_GRATE_CONSTANTS = Object.freeze({
  pitInnerHalfW: 0.58,
  pitInnerHalfD: 0.64,
  frameOuterHalfW: 0.67,
  frameOuterHalfD: 0.73,
  pitDepth: 0.68,
  offsetSideMag: 0.78,
  offsetCornerDepthMag: 0.76,
  decoyLayerName: 'maze-floor-grate-decoys',
});

export const WALL_COLLAPSE_CONSTANTS = Object.freeze({
  sectionHalfWidth: 1.02,
  sectionHeight: 2.38,
  slabWidth: 0.94,
  slabHeight: 1.04,
  slabThickness: 0.044,
  decoyLayerName: 'maze-wall-collapse-decoys',
});

export const WATER_TANK_CONSTANTS = Object.freeze({
  ceilingAnchorY: 3.6,
  tankRestY: 2.48,
  tankRadius: 0.39,
  tankLength: 1.48,
  decoyDripIntervalMinSec: 2.8,
  decoyDripIntervalMaxSec: 5.4,
  decoyDripDuty: 0.32,
  decoyDripOpacity: 0.42,
  decoyLayerName: 'maze-water-tank-decoys',
});

export const SUSPENDED_MACHINERY_CONSTANTS = Object.freeze({
  ceilingAnchorY: 3.6,
  gantryBeamCenterY: 2.94,
  gantryBeamTopY: 3.03,
  gantryBeamBottomY: 2.85,
  pivotY: 2.86,
  machineryRestY: 2.26,
  decoyLayerName: 'maze-suspended-machinery-decoys',
});

export const VENTILATION_DUCT_CONSTANTS = Object.freeze({
  ceilingAnchorY: 3.6,
  ductRestYGirder: 2.86,
  ductRestYRib: 3.16,
  ductRestYSoffit: 3.24,
  ductRestY: 3.16,
  ductWidth: 0.66,
  ductHeight: 0.28,
  ductLen: 1.8,
  hangerZ: 0.78,
  decoyLayerName: 'maze-ventilation-duct-decoys',
});

export const CEILING_COLLAPSE_CONSTANTS = Object.freeze({
  soffitY: 3.6,
  patchHalfW: 0.46,
  patchHalfD: 0.46,
  decoyLayerName: 'maze-ceiling-collapse-decoys',
});

export const ELECTRICAL_WIRING_CONSTANTS = Object.freeze({
  wallDischargeLocalX: 0.26,
  wallDischargeLocalY: 1.32,
  wallDischargeLocalZ: -1.38,
  ceilingDischargeLocalX: 0.26,
  ceilingDischargeLocalY: 1.65,
  ceilingDischargeLocalZ: 0,
  decoyLayerName: 'maze-electrical-wiring-decoys',
});

export const STEAM_PIPE_CONSTANTS = Object.freeze({
  ceilingAnchorY: 3.6,
  pipeMainY: 1.38,
  ruptureLocalX: 0.14,
  ruptureLocalY: 1.38,
  ruptureLocalZ: -1.72,
  ceilingRuptureLocalZ: -1.16,
  valveLocalX: -0.58,
  valveLocalY: 1.28,
  valveLocalZ: -1.72,
  ceilingValveLocalZ: -1.16,
  decoyLayerName: 'maze-steam-pipe-decoys',
});

export const FALLING_PIPES_CONSTANTS = Object.freeze({
  overheadLocalZ: 0.0,
  pipeRestY: 3.12,
  ceilingAnchorY: 3.6,
  decoyLayerName: 'maze-falling-pipes-decoys',
});

function normalizeZero(value) {
  return Math.abs(value) < 1e-9 ? 0 : value;
}

function manhattan(r1, c1, r2, c2) {
  return Math.abs(r1 - r2) + Math.abs(c1 - c2);
}

function isWalkable(grid, row, col) {
  return (
    Array.isArray(grid) &&
    row >= 0 &&
    row < grid.length &&
    Array.isArray(grid[row]) &&
    col >= 0 &&
    col < grid[row].length &&
    grid[row][col] === CELL_TYPES.PATH
  );
}

function isWallCell(grid, row, col) {
  if (!Array.isArray(grid) || grid.length === 0) return true;
  if (row < 0 || row >= grid.length) return true;
  const r = grid[row];
  if (!Array.isArray(r) || col < 0 || col >= r.length) return true;
  return r[col] === CELL_TYPES.WALL;
}

function inferPropWallSide(prop) {
  if (!prop || typeof prop !== 'object') return null;
  if (typeof prop.wallSide === 'string' && prop.wallSide) {
    return prop.wallSide;
  }
  if (
    Number.isInteger(prop.wallRow) &&
    Number.isInteger(prop.wallCol) &&
    Number.isInteger(prop.row) &&
    Number.isInteger(prop.col)
  ) {
    const dr = prop.wallRow - prop.row;
    const dc = prop.wallCol - prop.col;
    if (dr === -1 && dc === 0) return 'north';
    if (dr === 1 && dc === 0) return 'south';
    if (dr === 0 && dc === -1) return 'west';
    if (dr === 0 && dc === 1) return 'east';
  }
  if (Number.isFinite(prop.rotation)) {
    const nx = Math.sin(prop.rotation);
    const nz = Math.cos(prop.rotation);
    if (Math.abs(nz) >= Math.abs(nx)) {
      return nz >= 0 ? 'north' : 'south';
    }
    return nx >= 0 ? 'west' : 'east';
  }
  return null;
}

function resolveDecoyTargetCount(walkableCount, { min = 2, max = 8, divisor = 34 } = {}) {
  if (!Number.isFinite(walkableCount) || walkableCount <= 0) return 0;
  return Math.max(min, Math.min(max, Math.round(walkableCount / divisor)));
}

/**
 * Collects excluded cell keys (`row,col`) and wall-face keys (`row,col:side`)
 * from start/exit, active hazards, hiding spots, collectibles, keycards,
 * P01 environmental props, and any caller-provided exclusion sets.
 */
export function collectDecoyExclusions(
  maze,
  {
    hazards = undefined,
    collectibles = undefined,
    keycards = undefined,
    hidingSpots = undefined,
    placedProps = undefined,
    excludedCells = undefined,
    excludedWallFaces = undefined,
    excludePropCells = false,
  } = {}
) {
  const blockedCells = new Set();
  const blockedWallFaces = new Set();

  if (maze?.start && Number.isInteger(maze.start.row) && Number.isInteger(maze.start.col)) {
    blockedCells.add(`${maze.start.row},${maze.start.col}`);
  }
  if (maze?.exit && Number.isInteger(maze.exit.row) && Number.isInteger(maze.exit.col)) {
    blockedCells.add(`${maze.exit.row},${maze.exit.col}`);
  }

  const resolvedHazards = Array.isArray(hazards)
    ? hazards
    : Array.isArray(maze?.hazards)
      ? maze.hazards
      : [];
  const activeFloorGrateCells = [];
  for (let i = 0; i < resolvedHazards.length; i += 1) {
    const h = resolvedHazards[i];
    if (!h || !Number.isInteger(h.row) || !Number.isInteger(h.col)) continue;
    blockedCells.add(`${h.row},${h.col}`);
    for (let d = 0; d < WALL_MOUNT_DIRECTIONS.length; d += 1) {
      blockedWallFaces.add(`${h.row},${h.col}:${WALL_MOUNT_DIRECTIONS[d].side}`);
    }
    if (h.wallSide) {
      blockedWallFaces.add(`${h.row},${h.col}:${h.wallSide}`);
    }
    if (h.oppositeWallSide) {
      blockedWallFaces.add(`${h.row},${h.col}:${h.oppositeWallSide}`);
    }
    if (h.type === HAZARD_TYPES.COLLAPSING_FLOOR_GRATE) {
      activeFloorGrateCells.push({ row: h.row, col: h.col });
    }
  }

  const resolvedCollectibles = Array.isArray(collectibles)
    ? collectibles
    : Array.isArray(collectibles?.items)
      ? collectibles.items
      : Array.isArray(maze?.collectibles?.items)
        ? maze.collectibles.items
        : [];
  for (let i = 0; i < resolvedCollectibles.length; i += 1) {
    const item = resolvedCollectibles[i];
    if (item && Number.isInteger(item.row) && Number.isInteger(item.col)) {
      blockedCells.add(`${item.row},${item.col}`);
    }
  }

  const resolvedKeycards = Array.isArray(keycards)
    ? keycards
    : Array.isArray(maze?.keycards)
      ? maze.keycards
      : [];
  for (let i = 0; i < resolvedKeycards.length; i += 1) {
    const kc = resolvedKeycards[i];
    if (kc && Number.isInteger(kc.row) && Number.isInteger(kc.col)) {
      blockedCells.add(`${kc.row},${kc.col}`);
    }
  }

  const resolvedHidingSpots = Array.isArray(hidingSpots)
    ? hidingSpots
    : Array.isArray(maze?.hidingSpots)
      ? maze.hidingSpots
      : [];
  for (let i = 0; i < resolvedHidingSpots.length; i += 1) {
    const hs = resolvedHidingSpots[i];
    if (hs && Number.isInteger(hs.row) && Number.isInteger(hs.col)) {
      blockedCells.add(`${hs.row},${hs.col}`);
      if (hs.wallSide) {
        blockedWallFaces.add(`${hs.row},${hs.col}:${hs.wallSide}`);
      }
    }
  }

  const resolvedProps = Array.isArray(placedProps)
    ? placedProps
    : Array.isArray(maze?.environmentalProps)
      ? maze.environmentalProps
      : [];
  for (let i = 0; i < resolvedProps.length; i += 1) {
    const p = resolvedProps[i];
    if (!p || !Number.isInteger(p.row) || !Number.isInteger(p.col)) continue;
    if (excludePropCells) {
      blockedCells.add(`${p.row},${p.col}`);
    }
    const side = inferPropWallSide(p);
    if (side) {
      blockedWallFaces.add(`${p.row},${p.col}:${side}`);
    }
  }

  if (excludedCells) {
    const list =
      excludedCells instanceof Set
        ? Array.from(excludedCells)
        : Array.isArray(excludedCells)
          ? excludedCells
          : [];
    for (let i = 0; i < list.length; i += 1) {
      const entry = list[i];
      if (typeof entry === 'string') {
        blockedCells.add(entry);
      } else if (entry && Number.isInteger(entry.row) && Number.isInteger(entry.col)) {
        blockedCells.add(`${entry.row},${entry.col}`);
      }
    }
  }

  if (excludedWallFaces) {
    const list =
      excludedWallFaces instanceof Set
        ? Array.from(excludedWallFaces)
        : Array.isArray(excludedWallFaces)
          ? excludedWallFaces
          : [];
    for (let i = 0; i < list.length; i += 1) {
      if (typeof list[i] === 'string') {
        blockedWallFaces.add(list[i]);
      }
    }
  }

  return { blockedCells, blockedWallFaces, activeFloorGrateCells };
}

function collectWalkableCandidates(
  maze,
  blockedCells,
  { startBuffer = 2, exitBuffer = 1 } = {}
) {
  const grid = maze?.grid;
  const rows = Array.isArray(grid) ? grid.length : 0;
  const cols = rows > 0 && Array.isArray(grid[0]) ? grid[0].length : 0;
  let walkableCount = 0;
  const candidates = [];

  for (let r = 1; r < rows - 1; r += 1) {
    for (let c = 1; c < cols - 1; c += 1) {
      if (grid[r][c] !== CELL_TYPES.PATH) continue;
      walkableCount += 1;
      if (blockedCells.has(`${r},${c}`)) continue;
      if (
        maze.start &&
        manhattan(r, c, maze.start.row, maze.start.col) <= startBuffer
      ) {
        continue;
      }
      if (
        maze.exit &&
        manhattan(r, c, maze.exit.row, maze.exit.col) <= exitBuffer
      ) {
        continue;
      }
      candidates.push({ row: r, col: c });
    }
  }

  return { walkableCount, candidates };
}

/* -------------------------------------------------------------------------- */
/* 1. Floor Grates                                                            */
/* -------------------------------------------------------------------------- */

export function resolveFloorGrateOrientation(grid, row, col) {
  let openNS = 0;
  let openEW = 0;
  if (Array.isArray(grid) && Number.isInteger(row) && Number.isInteger(col)) {
    if (grid[row - 1]?.[col] === CELL_TYPES.PATH) openNS += 1;
    if (grid[row + 1]?.[col] === CELL_TYPES.PATH) openNS += 1;
    if (grid[row]?.[col - 1] === CELL_TYPES.PATH) openEW += 1;
    if (grid[row]?.[col + 1] === CELL_TYPES.PATH) openEW += 1;
  }
  const corridorAxis = openEW > openNS ? 'ew' : 'ns';
  const grateYaw = corridorAxis === 'ew' ? Math.PI * 0.5 : 0;
  return { floorY: 0, corridorAxis, grateYaw };
}

export function resolveFloorGrateMount(grid, row, col, rng = null) {
  const orient = resolveFloorGrateOrientation(grid, row, col);
  const r = Number.isInteger(row) ? row : 0;
  const c = Number.isInteger(col) ? col : 0;

  const nOpen = isWalkable(grid, r - 1, c);
  const sOpen = isWalkable(grid, r + 1, c);
  const wOpen = isWalkable(grid, r, c - 1);
  const eOpen = isWalkable(grid, r, c + 1);

  const pickSign = (salt) => {
    if (typeof rng === 'function') {
      return rng() < 0.5 ? -1 : 1;
    }
    const h = ((r * 73856093) ^ (c * 19349663) ^ salt) >>> 0;
    return (h & 1) === 0 ? -1 : 1;
  };

  const sideMag = FLOOR_GRATE_CONSTANTS.offsetSideMag;
  const cornerMag = FLOOR_GRATE_CONSTANTS.offsetCornerDepthMag;
  let wx;
  let wz;

  if (!wOpen && !eOpen) {
    wx = pickSign(101) * sideMag;
    wz = 0;
  } else if (!nOpen && !sOpen) {
    wx = 0;
    wz = pickSign(211) * sideMag;
  } else if (!wOpen && eOpen && nOpen && sOpen) {
    wx = -sideMag;
    wz = 0;
  } else if (wOpen && !eOpen && nOpen && sOpen) {
    wx = sideMag;
    wz = 0;
  } else if (!nOpen && sOpen && wOpen && eOpen) {
    wx = 0;
    wz = -sideMag;
  } else if (nOpen && !sOpen && wOpen && eOpen) {
    wx = 0;
    wz = sideMag;
  } else if (!nOpen || !sOpen || !wOpen || !eOpen) {
    wx = !wOpen ? -sideMag : !eOpen ? sideMag : pickSign(307) * sideMag;
    wz = !nOpen ? -cornerMag : !sOpen ? cornerMag : pickSign(409) * cornerMag;
  } else {
    wx = pickSign(307) * sideMag;
    wz = pickSign(409) * cornerMag;
  }

  const isRotatedEW = Math.abs(Math.sin(orient.grateYaw)) > 0.5;
  return {
    floorY: 0,
    corridorAxis: orient.corridorAxis,
    grateYaw: orient.grateYaw,
    localPitOffset: {
      x: normalizeZero(wx),
      y: 0,
      z: normalizeZero(wz),
    },
    pitInnerHalfW: FLOOR_GRATE_CONSTANTS.pitInnerHalfW,
    pitInnerHalfD: FLOOR_GRATE_CONSTANTS.pitInnerHalfD,
    frameOuterHalfW: FLOOR_GRATE_CONSTANTS.frameOuterHalfW,
    frameOuterHalfD: FLOOR_GRATE_CONSTANTS.frameOuterHalfD,
    pitDepth: FLOOR_GRATE_CONSTANTS.pitDepth,
    worldInnerHalfW: isRotatedEW
      ? FLOOR_GRATE_CONSTANTS.pitInnerHalfD
      : FLOOR_GRATE_CONSTANTS.pitInnerHalfW,
    worldInnerHalfD: isRotatedEW
      ? FLOOR_GRATE_CONSTANTS.pitInnerHalfW
      : FLOOR_GRATE_CONSTANTS.pitInnerHalfD,
  };
}

export function placeFloorGrateDecoys(maze, options = {}) {
  const grid = maze?.grid;
  if (!Array.isArray(grid) || grid.length === 0 || !maze?.start || !maze?.exit) {
    return [];
  }

  const { blockedCells, activeFloorGrateCells } = collectDecoyExclusions(maze, {
    ...options,
    excludePropCells: true,
  });
  const { walkableCount, candidates } = collectWalkableCandidates(
    maze,
    blockedCells,
    { startBuffer: 2, exitBuffer: 1 }
  );
  if (candidates.length === 0) return [];

  const rng = createRng(`${maze.seed ?? maze.id ?? 'maze'}-floor-grate-decoys-v1`);
  const shuffled = shuffleWithRng(candidates, rng);
  const targetCount = resolveDecoyTargetCount(walkableCount, {
    min: 2,
    max: 8,
    divisor: 32,
  });

  const placedCells = [...activeFloorGrateCells];
  const decoys = [];
  for (let i = 0; i < shuffled.length && decoys.length < targetCount; i += 1) {
    const cand = shuffled[i];
    if (
      placedCells.some((c) => manhattan(c.row, c.col, cand.row, cand.col) <= 1)
    ) {
      continue;
    }
    const mount = resolveFloorGrateMount(grid, cand.row, cand.col, rng);
    placedCells.push(cand);
    decoys.push({
      id: `floor-grate-decoy-${cand.row}-${cand.col}`,
      decoyLayer: 'floorGrateDecoys',
      isDecoy: true,
      nonLethal: true,
      interactive: false,
      row: cand.row,
      col: cand.col,
      ...mount,
    });
  }

  return decoys;
}

/* -------------------------------------------------------------------------- */
/* 2. Wall-Collapse Camouflage                                                */
/* -------------------------------------------------------------------------- */

export function resolveWallCollapseMount(
  grid,
  row,
  col,
  rng = null,
  blockedWallFaces = null
) {
  const rows = Array.isArray(grid) ? grid.length : 0;
  const cols = rows > 0 && Array.isArray(grid[0]) ? grid[0].length : 0;
  if (rows === 0 || cols === 0 || !Number.isInteger(row) || !Number.isInteger(col)) {
    return null;
  }

  const adjacentWalls = [];
  for (let i = 0; i < WALL_MOUNT_DIRECTIONS.length; i += 1) {
    const dir = WALL_MOUNT_DIRECTIONS[i];
    const wr = row + dir.dr;
    const wc = col + dir.dc;
    if (grid[wr]?.[wc] !== CELL_TYPES.WALL) continue;
    if (blockedWallFaces && blockedWallFaces.has(`${row},${col}:${dir.side}`)) {
      continue;
    }
    const isBoundaryWall =
      wr <= 0 || wr >= rows - 1 || wc <= 0 || wc >= cols - 1;
    const hasOppositePath = grid[row - dir.dr]?.[col - dir.dc] === CELL_TYPES.PATH;
    const perpOpenA = grid[row + dir.dc]?.[col + dir.dr] === CELL_TYPES.PATH;
    const perpOpenB = grid[row - dir.dc]?.[col - dir.dr] === CELL_TYPES.PATH;
    const isCorridorSideWall = perpOpenA || perpOpenB;
    adjacentWalls.push({
      ...dir,
      wallRow: wr,
      wallCol: wc,
      isBoundaryWall,
      hasOppositePath,
      isCorridorSideWall,
    });
  }

  if (adjacentWalls.length === 0) return null;

  const interiorSideWithOpp = adjacentWalls.filter(
    (w) => !w.isBoundaryWall && w.isCorridorSideWall && w.hasOppositePath
  );
  const interiorSide = adjacentWalls.filter(
    (w) => !w.isBoundaryWall && w.isCorridorSideWall
  );
  const sideWalls = adjacentWalls.filter((w) => w.isCorridorSideWall);
  const interiorWalls = adjacentWalls.filter((w) => !w.isBoundaryWall);

  const pool =
    interiorSideWithOpp.length > 0
      ? interiorSideWithOpp
      : interiorSide.length > 0
        ? interiorSide
        : sideWalls.length > 0
          ? sideWalls
          : interiorWalls.length > 0
            ? interiorWalls
            : adjacentWalls;

  const idx =
    typeof rng === 'function' ? Math.floor(rng() * pool.length) % pool.length : 0;
  const chosen = pool[idx];

  return {
    wallSide: chosen.side,
    wallRow: chosen.wallRow,
    wallCol: chosen.wallCol,
    wallYaw: normalizeZero(chosen.yaw),
    sectionHalfWidth: WALL_COLLAPSE_CONSTANTS.sectionHalfWidth,
    sectionHeight: WALL_COLLAPSE_CONSTANTS.sectionHeight,
    slabWidth: WALL_COLLAPSE_CONSTANTS.slabWidth,
    slabHeight: WALL_COLLAPSE_CONSTANTS.slabHeight,
    slabThickness: WALL_COLLAPSE_CONSTANTS.slabThickness,
  };
}

export function placeWallCollapseDecoys(maze, options = {}) {
  const grid = maze?.grid;
  if (!Array.isArray(grid) || grid.length === 0 || !maze?.start || !maze?.exit) {
    return [];
  }

  const { blockedCells, blockedWallFaces } = collectDecoyExclusions(maze, {
    ...options,
    excludePropCells: false,
  });
  const { walkableCount, candidates } = collectWalkableCandidates(
    maze,
    blockedCells,
    { startBuffer: 2, exitBuffer: 1 }
  );
  if (candidates.length === 0) return [];

  const rng = createRng(`${maze.seed ?? maze.id ?? 'maze'}-wall-collapse-decoys-v1`);
  const shuffled = shuffleWithRng(candidates, rng);
  const targetCount = resolveDecoyTargetCount(walkableCount, {
    min: 2,
    max: 8,
    divisor: 30,
  });

  const placedCells = [];
  const decoys = [];
  for (let i = 0; i < shuffled.length && decoys.length < targetCount; i += 1) {
    const cand = shuffled[i];
    if (
      placedCells.some((c) => manhattan(c.row, c.col, cand.row, cand.col) <= 1)
    ) {
      continue;
    }
    const mount = resolveWallCollapseMount(
      grid,
      cand.row,
      cand.col,
      rng,
      blockedWallFaces
    );
    if (!mount) continue;
    placedCells.push(cand);
    blockedWallFaces.add(`${cand.row},${cand.col}:${mount.wallSide}`);
    decoys.push({
      id: `wall-collapse-decoy-${cand.row}-${cand.col}-${mount.wallSide}`,
      decoyLayer: 'wallCollapseDecoys',
      isDecoy: true,
      nonLethal: true,
      interactive: false,
      row: cand.row,
      col: cand.col,
      ...mount,
    });
  }

  return decoys;
}

/* -------------------------------------------------------------------------- */
/* 3. Water Tanks with Condensation Drips                                     */
/* -------------------------------------------------------------------------- */

export function resolveWaterTankMount(grid, row, col, rng = null) {
  const openDirections = [];
  if (Array.isArray(grid) && Number.isInteger(row) && Number.isInteger(col)) {
    for (let i = 0; i < OPEN_SURGE_DIRECTIONS.length; i += 1) {
      const dir = OPEN_SURGE_DIRECTIONS[i];
      const nr = row + dir.dr;
      const nc = col + dir.dc;
      if (grid[nr]?.[nc] === CELL_TYPES.PATH) {
        const backR = row - dir.dr;
        const backC = col - dir.dc;
        const hasBackWall = grid[backR]?.[backC] === CELL_TYPES.WALL;
        openDirections.push({
          ...dir,
          hasBackWall,
          wallRow: hasBackWall ? backR : null,
          wallCol: hasBackWall ? backC : null,
        });
      }
    }
  }

  let chosen = null;
  if (openDirections.length > 0) {
    const wallBacked = openDirections.filter((d) => d.hasBackWall);
    const pool = wallBacked.length > 0 ? wallBacked : openDirections;
    const idx =
      typeof rng === 'function' ? Math.floor(rng() * pool.length) % pool.length : 0;
    chosen = pool[idx];
  } else {
    chosen = {
      ...OPEN_SURGE_DIRECTIONS[0],
      hasBackWall: false,
      wallRow: null,
      wallCol: null,
    };
  }

  const backWallSide = chosen.hasBackWall
    ? chosen.side === 'south'
      ? 'north'
      : chosen.side === 'north'
        ? 'south'
        : chosen.side === 'east'
          ? 'west'
          : 'east'
    : null;

  return {
    mountType: chosen.hasBackWall ? 'ceiling_wall_brace' : 'ceiling_suspension',
    surgeSide: chosen.side,
    wallSide: backWallSide,
    wallRow: chosen.wallRow,
    wallCol: chosen.wallCol,
    tankYaw: normalizeZero(chosen.yaw),
    tankRestY: WATER_TANK_CONSTANTS.tankRestY,
    ceilingAnchorY: WATER_TANK_CONSTANTS.ceilingAnchorY,
  };
}

export function placeWaterTankDecoys(maze, options = {}) {
  const grid = maze?.grid;
  if (!Array.isArray(grid) || grid.length === 0 || !maze?.start || !maze?.exit) {
    return [];
  }

  const { blockedCells } = collectDecoyExclusions(maze, {
    ...options,
    excludePropCells: false,
  });
  const { walkableCount, candidates } = collectWalkableCandidates(
    maze,
    blockedCells,
    { startBuffer: 2, exitBuffer: 1 }
  );
  if (candidates.length === 0) return [];

  const rng = createRng(`${maze.seed ?? maze.id ?? 'maze'}-water-tank-decoys-v1`);
  const shuffled = shuffleWithRng(candidates, rng);
  const targetCount = resolveDecoyTargetCount(walkableCount, {
    min: 2,
    max: 7,
    divisor: 34,
  });

  const intervalSpan =
    WATER_TANK_CONSTANTS.decoyDripIntervalMaxSec -
    WATER_TANK_CONSTANTS.decoyDripIntervalMinSec;

  const placedCells = [];
  const decoys = [];
  for (let i = 0; i < shuffled.length && decoys.length < targetCount; i += 1) {
    const cand = shuffled[i];
    if (
      placedCells.some((c) => manhattan(c.row, c.col, cand.row, cand.col) <= 2)
    ) {
      continue;
    }
    const mount = resolveWaterTankMount(grid, cand.row, cand.col, rng);
    const dripIntervalSec =
      WATER_TANK_CONSTANTS.decoyDripIntervalMinSec + rng() * intervalSpan;
    const dripPhase = rng();
    const dripOffsetX = (rng() - 0.5) * 0.42;
    const dripOffsetZ = 0.24 + (rng() - 0.5) * 0.14;

    placedCells.push(cand);
    decoys.push({
      id: `water-tank-decoy-${cand.row}-${cand.col}`,
      decoyLayer: 'waterTankDecoys',
      isDecoy: true,
      nonLethal: true,
      interactive: false,
      row: cand.row,
      col: cand.col,
      dripIntervalSec,
      dripPhase,
      dripOffsetX,
      dripOffsetZ,
      ...mount,
    });
  }

  return decoys;
}

/* -------------------------------------------------------------------------- */
/* 4. Suspended Machinery                                                     */
/* -------------------------------------------------------------------------- */

export function resolveSuspendedMachineryMount(grid, row, col, rng = null) {
  const openDirections = [];
  if (Array.isArray(grid) && Number.isInteger(row) && Number.isInteger(col)) {
    for (let i = 0; i < OPEN_SURGE_DIRECTIONS.length; i += 1) {
      const dir = OPEN_SURGE_DIRECTIONS[i];
      const nr = row + dir.dr;
      const nc = col + dir.dc;
      if (grid[nr]?.[nc] === CELL_TYPES.PATH) {
        const perpDr = dir.dc;
        const perpDc = -dir.dr;
        const leftWall = grid[row + perpDr]?.[col + perpDc] === CELL_TYPES.WALL;
        const rightWall = grid[row - perpDr]?.[col - perpDc] === CELL_TYPES.WALL;
        openDirections.push({
          ...dir,
          hasFlankingWalls: leftWall && rightWall,
          flankingWallCount: (leftWall ? 1 : 0) + (rightWall ? 1 : 0),
        });
      }
    }
  }

  let chosen = null;
  if (openDirections.length > 0) {
    const wallFlanked = openDirections.filter((d) => d.hasFlankingWalls);
    const pool = wallFlanked.length > 0 ? wallFlanked : openDirections;
    const idx =
      typeof rng === 'function' ? Math.floor(rng() * pool.length) % pool.length : 0;
    chosen = pool[idx];
  } else {
    chosen = {
      ...OPEN_SURGE_DIRECTIONS[0],
      hasFlankingWalls: false,
      flankingWallCount: 0,
    };
  }

  const beamAlongWorldX = chosen.side === 'north' || chosen.side === 'south';
  const hasRowGirder = Number.isInteger(row) && row % 2 === 0;
  const hasColGirder = Number.isInteger(col) && col % 2 === 0;
  let ceilingStructureType;
  let ceilingBeamY;
  if ((beamAlongWorldX && hasRowGirder) || (!beamAlongWorldX && hasColGirder)) {
    ceilingStructureType = 'girder_saddle';
    ceilingBeamY = 3.04;
  } else if (beamAlongWorldX) {
    ceilingStructureType = 'rib_hanger';
    ceilingBeamY = 3.38;
  } else if (hasRowGirder) {
    ceilingStructureType = 'cross_girder_saddle';
    ceilingBeamY = 3.04;
  } else {
    ceilingStructureType = 'cross_rib_truss';
    ceilingBeamY = 3.38;
  }

  return {
    mountType: chosen.hasFlankingWalls
      ? 'wall_to_wall_gantry'
      : 'ceiling_gantry_rail',
    ceilingStructureType,
    ceilingBeamY,
    swingSide: chosen.side,
    machineryYaw: normalizeZero(chosen.yaw),
    machineryRestY: SUSPENDED_MACHINERY_CONSTANTS.machineryRestY,
    ceilingAnchorY: SUSPENDED_MACHINERY_CONSTANTS.ceilingAnchorY,
  };
}

export function placeSuspendedMachineryDecoys(maze, options = {}) {
  const grid = maze?.grid;
  if (!Array.isArray(grid) || grid.length === 0 || !maze?.start || !maze?.exit) {
    return [];
  }

  const { blockedCells } = collectDecoyExclusions(maze, {
    ...options,
    excludePropCells: false,
  });
  const { walkableCount, candidates } = collectWalkableCandidates(
    maze,
    blockedCells,
    { startBuffer: 2, exitBuffer: 1 }
  );
  if (candidates.length === 0) return [];

  const rng = createRng(
    `${maze.seed ?? maze.id ?? 'maze'}-suspended-machinery-decoys-v1`
  );
  const shuffled = shuffleWithRng(candidates, rng);
  const targetCount = resolveDecoyTargetCount(walkableCount, {
    min: 2,
    max: 7,
    divisor: 36,
  });

  const placedCells = [];
  const decoys = [];
  for (let i = 0; i < shuffled.length && decoys.length < targetCount; i += 1) {
    const cand = shuffled[i];
    if (
      placedCells.some((c) => manhattan(c.row, c.col, cand.row, cand.col) <= 2)
    ) {
      continue;
    }
    const mount = resolveSuspendedMachineryMount(grid, cand.row, cand.col, rng);
    placedCells.push(cand);
    decoys.push({
      id: `suspended-machinery-decoy-${cand.row}-${cand.col}`,
      decoyLayer: 'suspendedMachineryDecoys',
      isDecoy: true,
      nonLethal: true,
      interactive: false,
      row: cand.row,
      col: cand.col,
      ...mount,
    });
  }

  return decoys;
}

/* -------------------------------------------------------------------------- */
/* 5. Ventilation Ducts                                                       */
/* -------------------------------------------------------------------------- */

export function resolveVentilationDuctMount(grid, row, col, rng = null) {
  const openDirections = [];
  if (Array.isArray(grid) && Number.isInteger(row) && Number.isInteger(col)) {
    for (let i = 0; i < OPEN_SURGE_DIRECTIONS.length; i += 1) {
      const dir = OPEN_SURGE_DIRECTIONS[i];
      const nr = row + dir.dr;
      const nc = col + dir.dc;
      if (grid[nr]?.[nc] === CELL_TYPES.PATH) {
        const backR = row - dir.dr;
        const backC = col - dir.dc;
        const hasBackWall = grid[backR]?.[backC] === CELL_TYPES.WALL;
        openDirections.push({
          ...dir,
          hasBackWall,
        });
      }
    }
  }

  let chosen = null;
  if (openDirections.length > 0) {
    const wallBacked = openDirections.filter((d) => d.hasBackWall);
    const pool = wallBacked.length > 0 ? wallBacked : openDirections;
    const idx =
      typeof rng === 'function' ? Math.floor(rng() * pool.length) % pool.length : 0;
    chosen = pool[idx];
  } else {
    chosen = { ...OPEN_SURGE_DIRECTIONS[0], hasBackWall: false };
  }

  const ductAlongWorldZ = chosen.side === 'north' || chosen.side === 'south';
  const hasRowGirder = Number.isInteger(row) && row % 2 === 0;
  const hasColGirder = Number.isInteger(col) && col % 2 === 0;

  let ceilingStructureType;
  let ductRestY;
  if (hasRowGirder && hasColGirder) {
    ceilingStructureType = 'girder_intersection';
    ductRestY = VENTILATION_DUCT_CONSTANTS.ductRestYGirder;
  } else if (
    (ductAlongWorldZ && hasColGirder) ||
    (!ductAlongWorldZ && hasRowGirder)
  ) {
    ceilingStructureType = 'girder_saddle';
    ductRestY = VENTILATION_DUCT_CONSTANTS.ductRestYGirder;
  } else if (
    (ductAlongWorldZ && hasRowGirder) ||
    (!ductAlongWorldZ && hasColGirder)
  ) {
    ceilingStructureType = 'cross_girder_saddle';
    ductRestY = VENTILATION_DUCT_CONSTANTS.ductRestYGirder;
  } else if (ductAlongWorldZ) {
    ceilingStructureType = 'rib_hanger';
    ductRestY = VENTILATION_DUCT_CONSTANTS.ductRestYRib;
  } else {
    ceilingStructureType = 'cross_rib_truss';
    ductRestY = VENTILATION_DUCT_CONSTANTS.ductRestYRib;
  }

  return {
    mountType: chosen.hasBackWall ? 'wall_bulkhead_duct' : 'ceiling_duct_run',
    ceilingStructureType,
    ductSide: chosen.side,
    ductYaw: normalizeZero(chosen.yaw),
    ductRestY,
    ceilingAnchorY: VENTILATION_DUCT_CONSTANTS.ceilingAnchorY,
  };
}

export function placeVentilationDuctDecoys(maze, options = {}) {
  const grid = maze?.grid;
  if (!Array.isArray(grid) || grid.length === 0 || !maze?.start || !maze?.exit) {
    return [];
  }

  const { blockedCells } = collectDecoyExclusions(maze, {
    ...options,
    excludePropCells: false,
  });
  const { walkableCount, candidates } = collectWalkableCandidates(
    maze,
    blockedCells,
    { startBuffer: 2, exitBuffer: 1 }
  );
  if (candidates.length === 0) return [];

  const rng = createRng(
    `${maze.seed ?? maze.id ?? 'maze'}-ventilation-duct-decoys-v1`
  );
  const shuffled = shuffleWithRng(candidates, rng);
  const targetCount = resolveDecoyTargetCount(walkableCount, {
    min: 2,
    max: 7,
    divisor: 34,
  });

  const placedCells = [];
  const decoys = [];
  for (let i = 0; i < shuffled.length && decoys.length < targetCount; i += 1) {
    const cand = shuffled[i];
    if (
      placedCells.some((c) => manhattan(c.row, c.col, cand.row, cand.col) <= 2)
    ) {
      continue;
    }
    const mount = resolveVentilationDuctMount(grid, cand.row, cand.col, rng);
    placedCells.push(cand);
    decoys.push({
      id: `ventilation-duct-decoy-${cand.row}-${cand.col}`,
      decoyLayer: 'ventilationDuctDecoys',
      isDecoy: true,
      nonLethal: true,
      interactive: false,
      row: cand.row,
      col: cand.col,
      ...mount,
    });
  }

  return decoys;
}

/* -------------------------------------------------------------------------- */
/* 6. Ceiling-Collapse Camouflage                                             */
/* -------------------------------------------------------------------------- */

export function resolveCeilingCollapseMount(grid, row, col, rng = null) {
  const hasRowGirder = Number.isInteger(row) && row % 2 === 0;
  const hasColGirder = Number.isInteger(col) && col % 2 === 0;

  // Offset the spall patch cleanly into an exposed coffer quadrant away from
  // primary girders (width 0.78m) and ribs (width 0.42m) so it attaches cleanly
  // to the recessed soffit slab at y = 3.60m without clipping ceiling beams.
  const signX = typeof rng === 'function' ? (rng() < 0.5 ? -1 : 1) : (col & 1) ? 1 : -1;
  const signZ = typeof rng === 'function' ? (rng() < 0.5 ? -1 : 1) : (row & 1) ? 1 : -1;
  const offsetX = hasColGirder ? signX * 0.92 : signX * 0.58;
  const offsetZ = hasRowGirder ? signZ * 0.92 : signZ * 0.58;
  const yawChoices = [0, Math.PI * 0.5, Math.PI, -Math.PI * 0.5];
  const collapseYaw =
    typeof rng === 'function'
      ? yawChoices[Math.floor(rng() * yawChoices.length) % yawChoices.length]
      : yawChoices[(row + col) & 3];

  return {
    ceilingSoffitY: CEILING_COLLAPSE_CONSTANTS.soffitY,
    collapseYaw: normalizeZero(collapseYaw),
    localPatchOffset: {
      x: normalizeZero(offsetX),
      y: 0,
      z: normalizeZero(offsetZ),
    },
    patchHalfW: CEILING_COLLAPSE_CONSTANTS.patchHalfW,
    patchHalfD: CEILING_COLLAPSE_CONSTANTS.patchHalfD,
  };
}

export function placeCeilingCollapseDecoys(maze, options = {}) {
  const grid = maze?.grid;
  if (!Array.isArray(grid) || grid.length === 0 || !maze?.start || !maze?.exit) {
    return [];
  }

  const { blockedCells } = collectDecoyExclusions(maze, {
    ...options,
    excludePropCells: false,
  });
  const { walkableCount, candidates } = collectWalkableCandidates(
    maze,
    blockedCells,
    { startBuffer: 2, exitBuffer: 1 }
  );
  if (candidates.length === 0) return [];

  const rng = createRng(
    `${maze.seed ?? maze.id ?? 'maze'}-ceiling-collapse-decoys-v1`
  );
  const shuffled = shuffleWithRng(candidates, rng);
  const targetCount = resolveDecoyTargetCount(walkableCount, {
    min: 2,
    max: 7,
    divisor: 34,
  });

  const placedCells = [];
  const decoys = [];
  for (let i = 0; i < shuffled.length && decoys.length < targetCount; i += 1) {
    const cand = shuffled[i];
    if (
      placedCells.some((c) => manhattan(c.row, c.col, cand.row, cand.col) <= 2)
    ) {
      continue;
    }
    const mount = resolveCeilingCollapseMount(grid, cand.row, cand.col, rng);
    placedCells.push(cand);
    decoys.push({
      id: `ceiling-collapse-decoy-${cand.row}-${cand.col}`,
      decoyLayer: 'ceilingCollapseDecoys',
      isDecoy: true,
      nonLethal: true,
      interactive: false,
      row: cand.row,
      col: cand.col,
      ...mount,
    });
  }

  return decoys;
}

/* -------------------------------------------------------------------------- */
/* 7. Electrical Wiring                                                       */
/* -------------------------------------------------------------------------- */

export function resolveElectricalMount(
  grid,
  row,
  col,
  rng = null,
  blockedWallFaces = null
) {
  const rows = Array.isArray(grid) ? grid.length : 0;
  const cols = rows > 0 && Array.isArray(grid[0]) ? grid[0].length : 0;
  const r = Number.isInteger(row) ? row : 1;
  const c = Number.isInteger(col) ? col : 1;

  const adjacentWalls = [];
  if (rows > 0 && cols > 0) {
    for (let i = 0; i < WALL_MOUNT_DIRECTIONS.length; i += 1) {
      const dir = WALL_MOUNT_DIRECTIONS[i];
      const nr = r + dir.dr;
      const nc = c + dir.dc;
      if (grid[nr]?.[nc] !== CELL_TYPES.WALL) continue;
      if (blockedWallFaces && blockedWallFaces.has(`${r},${c}:${dir.side}`)) {
        continue;
      }
      const isBoundaryWall =
        nr <= 0 || nr >= rows - 1 || nc <= 0 || nc >= cols - 1;
      const hasOppositePath = grid[r - dir.dr]?.[c - dir.dc] === CELL_TYPES.PATH;
      const perpOpenA = grid[r + dir.dc]?.[c + dir.dr] === CELL_TYPES.PATH;
      const perpOpenB = grid[r - dir.dc]?.[c - dir.dr] === CELL_TYPES.PATH;
      const isCorridorSideWall = perpOpenA || perpOpenB;
      adjacentWalls.push({
        ...dir,
        wallRow: nr,
        wallCol: nc,
        isBoundaryWall,
        hasOppositePath,
        isCorridorSideWall,
      });
    }
  }

  if (adjacentWalls.length > 0) {
    const sideWithOpp = adjacentWalls.filter(
      (w) => w.isCorridorSideWall && w.hasOppositePath
    );
    const sideWalls = adjacentWalls.filter((w) => w.isCorridorSideWall);
    const interiorWalls = adjacentWalls.filter((w) => !w.isBoundaryWall);
    const pool =
      sideWithOpp.length > 0
        ? sideWithOpp
        : sideWalls.length > 0
          ? sideWalls
          : interiorWalls.length > 0
            ? interiorWalls
            : adjacentWalls;
    const idx =
      typeof rng === 'function' ? Math.floor(rng() * pool.length) % pool.length : 0;
    const chosen = pool[idx];

    return {
      mountType: 'wall',
      wallSide: chosen.side,
      wallRow: chosen.wallRow,
      wallCol: chosen.wallCol,
      wallYaw: normalizeZero(chosen.yaw),
    };
  }

  // Only allow ceiling-hung electrical trapeze in genuinely open 4-way
  // intersections where no adjacent wall exists (matches reference).
  const hasAnyAdjacentWall =
    isWallCell(grid, r - 1, c) ||
    isWallCell(grid, r + 1, c) ||
    isWallCell(grid, r, c - 1) ||
    isWallCell(grid, r, c + 1);
  if (hasAnyAdjacentWall) {
    return null;
  }

  return {
    mountType: 'ceiling',
    wallSide: null,
    wallRow: null,
    wallCol: null,
    wallYaw: 0,
  };
}

export function placeElectricalWiringDecoys(maze, options = {}) {
  const grid = maze?.grid;
  if (!Array.isArray(grid) || grid.length === 0 || !maze?.start || !maze?.exit) {
    return [];
  }

  const { blockedCells, blockedWallFaces } = collectDecoyExclusions(maze, {
    ...options,
    excludePropCells: false,
  });
  const { walkableCount, candidates } = collectWalkableCandidates(
    maze,
    blockedCells,
    { startBuffer: 2, exitBuffer: 1 }
  );
  if (candidates.length === 0) return [];

  const rng = createRng(
    `${maze.seed ?? maze.id ?? 'maze'}-electrical-wiring-decoys-v1`
  );
  const shuffled = shuffleWithRng(candidates, rng);
  const targetCount = resolveDecoyTargetCount(walkableCount, {
    min: 2,
    max: 7,
    divisor: 34,
  });

  const placedCells = [];
  const decoys = [];
  for (let i = 0; i < shuffled.length && decoys.length < targetCount; i += 1) {
    const cand = shuffled[i];
    if (
      placedCells.some((c) => manhattan(c.row, c.col, cand.row, cand.col) <= 1)
    ) {
      continue;
    }
    const mount = resolveElectricalMount(
      grid,
      cand.row,
      cand.col,
      rng,
      blockedWallFaces
    );
    if (!mount) continue;
    placedCells.push(cand);
    if (mount.wallSide) {
      blockedWallFaces.add(`${cand.row},${cand.col}:${mount.wallSide}`);
    }
    decoys.push({
      id: `electrical-wiring-decoy-${cand.row}-${cand.col}`,
      decoyLayer: 'electricalWiringDecoys',
      isDecoy: true,
      nonLethal: true,
      interactive: false,
      row: cand.row,
      col: cand.col,
      ...mount,
    });
  }

  return decoys;
}

/* -------------------------------------------------------------------------- */
/* 8. Steam Pipes                                                             */
/* -------------------------------------------------------------------------- */

export function resolveSteamPipeMount(
  grid,
  row,
  col,
  rng = null,
  blockedWallFaces = null
) {
  const rows = Array.isArray(grid) ? grid.length : 0;
  const cols = rows > 0 && Array.isArray(grid[0]) ? grid[0].length : 0;
  const r = Number.isInteger(row) ? row : 1;
  const c = Number.isInteger(col) ? col : 1;

  const adjacentWalls = [];
  if (rows > 0 && cols > 0) {
    for (let i = 0; i < WALL_MOUNT_DIRECTIONS.length; i += 1) {
      const dir = WALL_MOUNT_DIRECTIONS[i];
      const wr = r + dir.dr;
      const wc = c + dir.dc;
      if (grid[wr]?.[wc] !== CELL_TYPES.WALL) continue;
      if (blockedWallFaces && blockedWallFaces.has(`${r},${c}:${dir.side}`)) {
        continue;
      }
      const isBoundaryWall =
        wr <= 0 || wr >= rows - 1 || wc <= 0 || wc >= cols - 1;
      const hasOppositePath = grid[r - dir.dr]?.[c - dir.dc] === CELL_TYPES.PATH;
      const perpOpenA = grid[r + dir.dc]?.[c + dir.dr] === CELL_TYPES.PATH;
      const perpOpenB = grid[r - dir.dc]?.[c - dir.dr] === CELL_TYPES.PATH;
      const isCorridorSideWall = perpOpenA || perpOpenB;
      adjacentWalls.push({
        ...dir,
        wallRow: wr,
        wallCol: wc,
        isBoundaryWall,
        hasOppositePath,
        isCorridorSideWall,
      });
    }
  }

  if (adjacentWalls.length > 0) {
    const sideWithOpp = adjacentWalls.filter(
      (w) => w.isCorridorSideWall && w.hasOppositePath
    );
    const sideWalls = adjacentWalls.filter((w) => w.isCorridorSideWall);
    const interiorWalls = adjacentWalls.filter((w) => !w.isBoundaryWall);
    const pool =
      sideWithOpp.length > 0
        ? sideWithOpp
        : sideWalls.length > 0
          ? sideWalls
          : interiorWalls.length > 0
            ? interiorWalls
            : adjacentWalls;
    const idx =
      typeof rng === 'function' ? Math.floor(rng() * pool.length) % pool.length : 0;
    const chosen = pool[idx];

    return {
      mountType: 'wall',
      wallSide: chosen.side,
      wallRow: chosen.wallRow,
      wallCol: chosen.wallCol,
      steamYaw: normalizeZero(chosen.yaw),
      corridorAxis: Math.abs(Math.sin(chosen.yaw)) > 0.5 ? 'ns' : 'ew',
      pipeMainY: STEAM_PIPE_CONSTANTS.pipeMainY,
      ceilingAnchorY: STEAM_PIPE_CONSTANTS.ceilingAnchorY,
    };
  }

  // Only allow ceiling-hung manifold in open 4-way intersections
  const hasAnyAdjacentWall =
    isWallCell(grid, r - 1, c) ||
    isWallCell(grid, r + 1, c) ||
    isWallCell(grid, r, c - 1) ||
    isWallCell(grid, r, c + 1);
  if (hasAnyAdjacentWall) {
    return null;
  }

  let openNS = 0;
  let openEW = 0;
  if (isWalkable(grid, r - 1, c)) openNS += 1;
  if (isWalkable(grid, r + 1, c)) openNS += 1;
  if (isWalkable(grid, r, c - 1)) openEW += 1;
  if (isWalkable(grid, r, c + 1)) openEW += 1;
  const steamYaw =
    openNS > openEW
      ? Math.PI * 0.5
      : openEW > openNS
        ? 0
        : ((r + c) & 1) === 0
          ? 0
          : Math.PI * 0.5;

  return {
    mountType: 'ceiling',
    wallSide: null,
    wallRow: null,
    wallCol: null,
    steamYaw: normalizeZero(steamYaw),
    corridorAxis: Math.abs(Math.sin(steamYaw)) > 0.5 ? 'ns' : 'ew',
    pipeMainY: STEAM_PIPE_CONSTANTS.pipeMainY,
    ceilingAnchorY: STEAM_PIPE_CONSTANTS.ceilingAnchorY,
  };
}

export function placeSteamPipeDecoys(maze, options = {}) {
  const grid = maze?.grid;
  if (!Array.isArray(grid) || grid.length === 0 || !maze?.start || !maze?.exit) {
    return [];
  }

  const { blockedCells, blockedWallFaces } = collectDecoyExclusions(maze, {
    ...options,
    excludePropCells: false,
  });
  const { walkableCount, candidates } = collectWalkableCandidates(
    maze,
    blockedCells,
    { startBuffer: 2, exitBuffer: 1 }
  );
  if (candidates.length === 0) return [];

  const rng = createRng(`${maze.seed ?? maze.id ?? 'maze'}-steam-pipe-decoys-v1`);
  const shuffled = shuffleWithRng(candidates, rng);
  const targetCount = resolveDecoyTargetCount(walkableCount, {
    min: 2,
    max: 7,
    divisor: 34,
  });

  const placedCells = [];
  const decoys = [];
  for (let i = 0; i < shuffled.length && decoys.length < targetCount; i += 1) {
    const cand = shuffled[i];
    if (
      placedCells.some((c) => manhattan(c.row, c.col, cand.row, cand.col) <= 1)
    ) {
      continue;
    }
    const mount = resolveSteamPipeMount(
      grid,
      cand.row,
      cand.col,
      rng,
      blockedWallFaces
    );
    if (!mount) continue;
    placedCells.push(cand);
    if (mount.wallSide) {
      blockedWallFaces.add(`${cand.row},${cand.col}:${mount.wallSide}`);
    }
    decoys.push({
      id: `steam-pipe-decoy-${cand.row}-${cand.col}`,
      decoyLayer: 'steamPipeDecoys',
      isDecoy: true,
      nonLethal: true,
      interactive: false,
      row: cand.row,
      col: cand.col,
      ...mount,
    });
  }

  return decoys;
}

/* -------------------------------------------------------------------------- */
/* 9. Falling Pipe Bundles                                                    */
/* -------------------------------------------------------------------------- */

export function resolveFallingPipesMount(grid, row, col, rng = null) {
  const rows = Array.isArray(grid) ? grid.length : 0;
  const cols = rows > 0 && Array.isArray(grid[0]) ? grid[0].length : 0;
  const r = Number.isInteger(row) ? row : 1;
  const c = Number.isInteger(col) ? col : 1;

  const wallN = isWallCell(grid, r - 1, c);
  const wallS = isWallCell(grid, r + 1, c);
  const wallW = isWallCell(grid, r, c - 1);
  const wallE = isWallCell(grid, r, c + 1);

  const openN = isWalkable(grid, r - 1, c);
  const openS = isWalkable(grid, r + 1, c);
  const openW = isWalkable(grid, r, c - 1);
  const openE = isWalkable(grid, r, c + 1);
  const openNS = (openN ? 1 : 0) + (openS ? 1 : 0);
  const openEW = (openW ? 1 : 0) + (openE ? 1 : 0);

  const nsCorridorWalls = wallW && wallE;
  const ewCorridorWalls = wallN && wallS;

  let mountType;
  let pipeYaw;
  let wallSide = null;
  let wallRow = null;
  let wallCol = null;
  let oppositeWallSide = null;
  let oppositeWallRow = null;
  let oppositeWallCol = null;

  if (nsCorridorWalls && !ewCorridorWalls) {
    mountType = 'wall';
    pipeYaw = 0;
    wallSide = 'west';
    wallRow = r;
    wallCol = c - 1;
    oppositeWallSide = 'east';
    oppositeWallRow = r;
    oppositeWallCol = c + 1;
  } else if (ewCorridorWalls && !nsCorridorWalls) {
    mountType = 'wall';
    pipeYaw = Math.PI * 0.5;
    wallSide = 'north';
    wallRow = r - 1;
    wallCol = c;
    oppositeWallSide = 'south';
    oppositeWallRow = r + 1;
    oppositeWallCol = c;
  } else if (nsCorridorWalls && ewCorridorWalls) {
    mountType = 'wall';
    const useEW = typeof rng === 'function' ? rng() >= 0.5 : ((r + c) & 1) === 1;
    if (useEW) {
      pipeYaw = Math.PI * 0.5;
      wallSide = 'north';
      wallRow = r - 1;
      wallCol = c;
      oppositeWallSide = 'south';
      oppositeWallRow = r + 1;
      oppositeWallCol = c;
    } else {
      pipeYaw = 0;
      wallSide = 'west';
      wallRow = r;
      wallCol = c - 1;
      oppositeWallSide = 'east';
      oppositeWallRow = r;
      oppositeWallCol = c + 1;
    }
  } else {
    mountType = 'ceiling';
    if (openNS > openEW) {
      pipeYaw = 0;
    } else if (openEW > openNS) {
      pipeYaw = Math.PI * 0.5;
    } else {
      pipeYaw = ((r + c) & 1) === 0 ? 0 : Math.PI * 0.5;
    }
  }

  return {
    mountType,
    wallSide,
    wallRow,
    wallCol,
    oppositeWallSide,
    oppositeWallRow,
    oppositeWallCol,
    pipeYaw: normalizeZero(pipeYaw),
    corridorAxis: Math.abs(Math.sin(pipeYaw)) > 0.5 ? 'ew' : 'ns',
    pipeRestY: FALLING_PIPES_CONSTANTS.pipeRestY,
    ceilingAnchorY: FALLING_PIPES_CONSTANTS.ceilingAnchorY,
    cellSize: CELL_SIZE,
  };
}

export function placeFallingPipesDecoys(maze, options = {}) {
  const grid = maze?.grid;
  if (!Array.isArray(grid) || grid.length === 0 || !maze?.start || !maze?.exit) {
    return [];
  }

  const { blockedCells } = collectDecoyExclusions(maze, {
    ...options,
    excludePropCells: false,
  });
  const { walkableCount, candidates } = collectWalkableCandidates(
    maze,
    blockedCells,
    { startBuffer: 2, exitBuffer: 1 }
  );
  if (candidates.length === 0) return [];

  const rng = createRng(
    `${maze.seed ?? maze.id ?? 'maze'}-falling-pipes-decoys-v1`
  );
  const shuffled = shuffleWithRng(candidates, rng);
  const targetCount = resolveDecoyTargetCount(walkableCount, {
    min: 2,
    max: 7,
    divisor: 34,
  });

  const placedCells = [];
  const decoys = [];
  for (let i = 0; i < shuffled.length && decoys.length < targetCount; i += 1) {
    const cand = shuffled[i];
    if (
      placedCells.some((c) => manhattan(c.row, c.col, cand.row, cand.col) <= 2)
    ) {
      continue;
    }
    const mount = resolveFallingPipesMount(grid, cand.row, cand.col, rng);
    placedCells.push(cand);
    decoys.push({
      id: `falling-pipes-decoy-${cand.row}-${cand.col}`,
      decoyLayer: 'fallingPipesDecoys',
      isDecoy: true,
      nonLethal: true,
      interactive: false,
      row: cand.row,
      col: cand.col,
      ...mount,
    });
  }

  return decoys;
}

/* -------------------------------------------------------------------------- */
/* Unified Orchestrator (All 9 Non-Lethal Layers, Zero Cross-Layer Overlap)   */
/* -------------------------------------------------------------------------- */

/**
 * Deterministically places all nine non-lethal environmental hazard decoy
 * layers for `maze` while accumulating occupied cells and wall faces across
 * layers so fixtures never stack, clip, or conflict with elevators, active
 * hazards, hiding spots, collectibles, keycards, or P01 environmental props.
 */
export function placeAllHazardDecoysWithReport(maze, options = {}) {
  const empty = {
    decoys: {
      floorGrateDecoys: [],
      wallCollapseDecoys: [],
      waterTankDecoys: [],
      suspendedMachineryDecoys: [],
      ventilationDuctDecoys: [],
      ceilingCollapseDecoys: [],
      electricalWiringDecoys: [],
      steamPipeDecoys: [],
      fallingPipesDecoys: [],
    },
    report: {
      totalPlaced: 0,
      layerCount: DECOY_LAYER_KEYS.length,
      placedByLayer: Object.fromEntries(DECOY_LAYER_KEYS.map((k) => [k, 0])),
    },
  };

  if (!maze || !Array.isArray(maze.grid) || maze.grid.length === 0) {
    return empty;
  }

  const sharedExcludedCells = new Set();
  const sharedExcludedWallFaces = new Set();

  const seedExcludedCells = options.excludedCells;
  if (seedExcludedCells) {
    const entries =
      seedExcludedCells instanceof Set
        ? Array.from(seedExcludedCells)
        : Array.isArray(seedExcludedCells)
          ? seedExcludedCells
          : [];
    for (let i = 0; i < entries.length; i += 1) {
      const e = entries[i];
      if (typeof e === 'string') sharedExcludedCells.add(e);
      else if (e && Number.isInteger(e.row) && Number.isInteger(e.col)) {
        sharedExcludedCells.add(`${e.row},${e.col}`);
      }
    }
  }

  const recordPlaced = (items) => {
    for (let i = 0; i < items.length; i += 1) {
      const item = items[i];
      if (!item || !Number.isInteger(item.row) || !Number.isInteger(item.col)) {
        continue;
      }
      sharedExcludedCells.add(`${item.row},${item.col}`);
      if (item.wallSide) {
        sharedExcludedWallFaces.add(`${item.row},${item.col}:${item.wallSide}`);
      }
      if (item.oppositeWallSide) {
        sharedExcludedWallFaces.add(
          `${item.row},${item.col}:${item.oppositeWallSide}`
        );
      }
    }
  };

  const baseOptions = {
    hazards: options.hazards,
    collectibles: options.collectibles,
    keycards: options.keycards,
    hidingSpots: options.hidingSpots,
    placedProps: options.placedProps,
    excludedCells: sharedExcludedCells,
    excludedWallFaces: sharedExcludedWallFaces,
  };

  const floorGrateDecoys = placeFloorGrateDecoys(maze, baseOptions);
  recordPlaced(floorGrateDecoys);

  const wallCollapseDecoys = placeWallCollapseDecoys(maze, baseOptions);
  recordPlaced(wallCollapseDecoys);

  const waterTankDecoys = placeWaterTankDecoys(maze, baseOptions);
  recordPlaced(waterTankDecoys);

  const suspendedMachineryDecoys = placeSuspendedMachineryDecoys(maze, baseOptions);
  recordPlaced(suspendedMachineryDecoys);

  const ventilationDuctDecoys = placeVentilationDuctDecoys(maze, baseOptions);
  recordPlaced(ventilationDuctDecoys);

  const ceilingCollapseDecoys = placeCeilingCollapseDecoys(maze, baseOptions);
  recordPlaced(ceilingCollapseDecoys);

  const electricalWiringDecoys = placeElectricalWiringDecoys(maze, baseOptions);
  recordPlaced(electricalWiringDecoys);

  const steamPipeDecoys = placeSteamPipeDecoys(maze, baseOptions);
  recordPlaced(steamPipeDecoys);

  const fallingPipesDecoys = placeFallingPipesDecoys(maze, baseOptions);
  recordPlaced(fallingPipesDecoys);

  const decoys = {
    floorGrateDecoys,
    wallCollapseDecoys,
    waterTankDecoys,
    suspendedMachineryDecoys,
    ventilationDuctDecoys,
    ceilingCollapseDecoys,
    electricalWiringDecoys,
    steamPipeDecoys,
    fallingPipesDecoys,
  };

  const placedByLayer = {};
  let totalPlaced = 0;
  for (let i = 0; i < DECOY_LAYER_KEYS.length; i += 1) {
    const key = DECOY_LAYER_KEYS[i];
    const count = decoys[key].length;
    placedByLayer[key] = count;
    totalPlaced += count;
  }

  return {
    decoys,
    report: {
      totalPlaced,
      layerCount: DECOY_LAYER_KEYS.length,
      placedByLayer,
    },
  };
}

function createEmptyDecoyLayers() {
  return {
    floorGrateDecoys: [],
    wallCollapseDecoys: [],
    waterTankDecoys: [],
    suspendedMachineryDecoys: [],
    ventilationDuctDecoys: [],
    ceilingCollapseDecoys: [],
    electricalWiringDecoys: [],
    steamPipeDecoys: [],
    fallingPipesDecoys: [],
  };
}

/**
 * Sandbox-aware decoy orchestrator supporting enabled toggle, explicit quantity,
 * and placementPreference control, distributing decoys cleanly across all 9
 * non-lethal structural decoy layers while honoring Android's exclusion and
 * wall-face rules.
 */
export function placeSandboxHazardDecoysWithReport(maze, options = {}) {
  const safeOptions = options && typeof options === 'object' ? options : {};
  const enabled = safeOptions.enabled !== false;
  const pref = safeOptions.placementPreference || 'auto';
  const allowFallback = Boolean(safeOptions.allowFallback);
  const hasExplicitQty =
    safeOptions.quantity !== null &&
    safeOptions.quantity !== undefined &&
    Number.isFinite(Number(safeOptions.quantity));
  const explicitQty = hasExplicitQty
    ? Math.max(0, Math.floor(Number(safeOptions.quantity)))
    : null;

  const byLayer = createEmptyDecoyLayers();

  if (!enabled || explicitQty === 0 || !maze?.grid || !maze?.start || !maze?.exit) {
    return {
      decoys: [],
      byLayer,
      report: {
        requestedCount: 0,
        placedCount: 0,
        missingCount: 0,
        totalPlaced: 0,
        layerCount: DECOY_LAYER_KEYS.length,
        placedByLayer: Object.fromEntries(DECOY_LAYER_KEYS.map((k) => [k, 0])),
        preferenceReport: {
          preference: pref,
          requested: 0,
          achievedCount: 0,
          fallbackCount: 0,
          failedCount: 0,
          fallbackUsed: false,
          achieved: true,
        },
        failures: [],
        fullySatisfied: true,
      },
    };
  }

  const hazards = Array.isArray(safeOptions.hazards)
    ? safeOptions.hazards
    : maze.hazards || [];
  const collectibles = safeOptions.collectibles || maze.collectibles || null;
  const keycards = Array.isArray(safeOptions.keycards)
    ? safeOptions.keycards
    : maze.keycards || [];
  const hidingSpots = Array.isArray(safeOptions.hidingSpots)
    ? safeOptions.hidingSpots
    : maze.hidingSpots || [];
  const placedProps = Array.isArray(safeOptions.placedProps)
    ? safeOptions.placedProps
    : maze.environmentalProps || [];
  const baseExcluded = [
    ...(Array.isArray(safeOptions.excludedCells) ? safeOptions.excludedCells : []),
    ...hidingSpots,
  ];

  // When both quantity and placementPreference are Auto, preserve standard 9-layer orchestrator
  if (explicitQty === null && pref === 'auto') {
    const standardResult = placeAllHazardDecoysWithReport(maze, {
      hazards,
      collectibles,
      keycards,
      hidingSpots,
      placedProps,
      excludedCells: baseExcluded,
    });
    const flatDecoys = DECOY_LAYER_KEYS.flatMap(
      (k) => standardResult.decoys[k] || []
    );
    return {
      decoys: flatDecoys,
      byLayer: standardResult.decoys,
      report: {
        ...standardResult.report,
        requestedCount: flatDecoys.length,
        placedCount: flatDecoys.length,
        missingCount: 0,
        preferenceReport: {
          preference: 'auto',
          requested: flatDecoys.length,
          achievedCount: flatDecoys.length,
          fallbackCount: 0,
          failedCount: 0,
          fallbackUsed: false,
          achieved: true,
        },
        failures: [],
        fullySatisfied: true,
      },
    };
  }

  const reachInfo = exploreReachableCells(maze.grid, maze.start);
  const { blockedCells, blockedWallFaces } = collectDecoyExclusions(maze, {
    hazards,
    collectibles,
    keycards,
    hidingSpots,
    excludedCells: baseExcluded,
    placedProps,
    excludePropCells: false,
  });

  const candidates = [];
  reachInfo.distances.forEach((dist, key) => {
    if (blockedCells.has(key)) return;
    const parts = String(key).split(',');
    const row = Number.parseInt(parts[0], 10);
    const col = Number.parseInt(parts[1], 10);
    if (!Number.isInteger(row) || !Number.isInteger(col)) return;
    if (maze.grid[row]?.[col] !== CELL_TYPES.PATH) return;
    if (manhattan(row, col, maze.start.row, maze.start.col) <= 2) return;
    if (manhattan(row, col, maze.exit.row, maze.exit.col) <= 1) return;
    candidates.push({ key, row, col, dist });
  });

  const targetCount =
    explicitQty !== null
      ? explicitQty
      : resolveDecoyTargetCount(reachInfo.distances.size, {
          min: 14,
          max: 48,
          divisor: 7,
        });
  const rng = createRng(`${maze.seed ?? maze.id ?? 'maze'}-sandbox-decoys-v1`);
  const shuffled = shuffleWithRng(candidates, rng);
  const usedKeys = new Set();
  const flatDecoys = [];
  const failures = [];
  let achievedCount = 0;
  let fallbackCount = 0;
  let failedCount = 0;

  const decoyCycle = [
    'floorGrateDecoys',
    'ceilingCollapseDecoys',
    'steamPipeDecoys',
    'electricalWiringDecoys',
    'ventilationDuctDecoys',
    'waterTankDecoys',
    'suspendedMachineryDecoys',
    'fallingPipesDecoys',
    'wallCollapseDecoys',
  ];

  const intervalSpan =
    WATER_TANK_CONSTANTS.decoyDripIntervalMaxSec -
    WATER_TANK_CONSTANTS.decoyDripIntervalMinSec;

  const buildSandboxDecoySpec = (layerKey, cand) => {
    const { row, col } = cand;
    const baseSpec = {
      decoyLayer: layerKey,
      isDecoy: true,
      nonLethal: true,
      interactive: false,
      row,
      col,
    };

    if (layerKey === 'floorGrateDecoys') {
      return {
        id: `floor-grate-decoy-${row}-${col}`,
        ...baseSpec,
        ...resolveFloorGrateMount(maze.grid, row, col, rng),
      };
    }
    if (layerKey === 'wallCollapseDecoys') {
      const m = resolveWallCollapseMount(
        maze.grid,
        row,
        col,
        rng,
        blockedWallFaces
      );
      if (!m) return null;
      return {
        id: `wall-collapse-decoy-${row}-${col}-${m.wallSide}`,
        ...baseSpec,
        ...m,
      };
    }
    if (layerKey === 'waterTankDecoys') {
      const m = resolveWaterTankMount(maze.grid, row, col, rng);
      if (!m) return null;
      return {
        id: `water-tank-decoy-${row}-${col}`,
        ...baseSpec,
        dripIntervalSec:
          WATER_TANK_CONSTANTS.decoyDripIntervalMinSec + rng() * intervalSpan,
        dripPhase: rng(),
        dripOffsetX: (rng() - 0.5) * 0.42,
        dripOffsetZ: 0.24 + (rng() - 0.5) * 0.14,
        ...m,
      };
    }
    if (layerKey === 'suspendedMachineryDecoys') {
      return {
        id: `suspended-machinery-decoy-${row}-${col}`,
        ...baseSpec,
        ...resolveSuspendedMachineryMount(maze.grid, row, col, rng),
      };
    }
    if (layerKey === 'ventilationDuctDecoys') {
      return {
        id: `ventilation-duct-decoy-${row}-${col}`,
        ...baseSpec,
        ...resolveVentilationDuctMount(maze.grid, row, col, rng),
      };
    }
    if (layerKey === 'ceilingCollapseDecoys') {
      return {
        id: `ceiling-collapse-decoy-${row}-${col}`,
        ...baseSpec,
        ...resolveCeilingCollapseMount(maze.grid, row, col, rng),
      };
    }
    if (layerKey === 'electricalWiringDecoys') {
      const m = resolveElectricalMount(
        maze.grid,
        row,
        col,
        rng,
        blockedWallFaces
      );
      if (!m) return null;
      return {
        id: `electrical-wiring-decoy-${row}-${col}`,
        ...baseSpec,
        ...m,
      };
    }
    if (layerKey === 'steamPipeDecoys') {
      const m = resolveSteamPipeMount(
        maze.grid,
        row,
        col,
        rng,
        blockedWallFaces
      );
      if (!m) return null;
      return {
        id: `steam-pipe-decoy-${row}-${col}`,
        ...baseSpec,
        ...m,
      };
    }
    if (layerKey === 'fallingPipesDecoys') {
      return {
        id: `falling-pipes-decoy-${row}-${col}`,
        ...baseSpec,
        ...resolveFallingPipesMount(maze.grid, row, col, rng),
      };
    }
    return null;
  };

  const entityList = [
    ...hazards,
    ...keycards,
    ...(Array.isArray(collectibles?.items) ? collectibles.items : []),
    ...hidingSpots,
    ...placedProps,
  ];

  for (let i = 0; i < targetCount; i += 1) {
    const remaining = shuffled.filter((c) => !usedKeys.has(c.key));
    let ordered = remaining;
    let preferredCount = remaining.length;
    let sortFallback = false;
    let prefReason = null;

    if (pref !== 'auto') {
      const prefRes = sortCandidatesByPreference(remaining, pref, {
        grid: maze.grid,
        rows: maze.rows ?? maze.grid.length,
        cols: maze.cols ?? maze.grid[0]?.length,
        start: maze.start,
        exit: maze.exit,
        maxDistance: reachInfo.maxDistance,
        placedInstances: flatDecoys,
        allEntities: [...entityList, ...flatDecoys],
        allowFallback,
      });
      ordered = prefRes.sortedCandidates;
      preferredCount = prefRes.preferredCount;
      sortFallback = prefRes.fallbackUsed;
      prefReason = prefRes.reason || null;
    }

    if (ordered.length === 0) {
      failedCount += targetCount - i;
      failures.push(prefReason || 'insufficient_valid_decoy_cells');
      break;
    }

    let placedItem = null;
    let chosenIdx = 0;
    for (let cIdx = 0; cIdx < ordered.length && !placedItem; cIdx += 1) {
      const cand = ordered[cIdx];
      for (let step = 0; step < decoyCycle.length; step += 1) {
        const layerKey = decoyCycle[(i + step) % decoyCycle.length];
        const spec = buildSandboxDecoySpec(layerKey, cand);
        if (spec) {
          placedItem = { layerKey, spec, key: cand.key };
          chosenIdx = cIdx;
          break;
        }
      }
    }

    if (!placedItem) {
      failedCount += 1;
      failures.push('no_valid_decoy_mount');
      continue;
    }

    usedKeys.add(placedItem.key);
    if (placedItem.spec.wallSide) {
      blockedWallFaces.add(
        `${placedItem.spec.row},${placedItem.spec.col}:${placedItem.spec.wallSide}`
      );
    }
    if (placedItem.spec.oppositeWallSide) {
      blockedWallFaces.add(
        `${placedItem.spec.row},${placedItem.spec.col}:${placedItem.spec.oppositeWallSide}`
      );
    }
    byLayer[placedItem.layerKey].push(placedItem.spec);
    flatDecoys.push(placedItem.spec);
    if (pref !== 'auto' && (sortFallback || chosenIdx >= preferredCount)) {
      fallbackCount += 1;
    } else {
      achievedCount += 1;
    }
  }

  const placedByLayer = Object.fromEntries(
    DECOY_LAYER_KEYS.map((k) => [k, byLayer[k].length])
  );

  return {
    decoys: flatDecoys,
    byLayer,
    report: {
      requestedCount: targetCount,
      placedCount: flatDecoys.length,
      missingCount: Math.max(0, targetCount - flatDecoys.length),
      totalPlaced: flatDecoys.length,
      layerCount: DECOY_LAYER_KEYS.length,
      placedByLayer,
      preferenceReport: {
        preference: pref,
        requested: targetCount,
        achievedCount,
        fallbackCount,
        failedCount,
        fallbackUsed: fallbackCount > 0,
        achieved:
          targetCount === 0
            ? true
            : pref === 'auto'
              ? flatDecoys.length > 0
              : failedCount === 0 &&
                fallbackCount === 0 &&
                flatDecoys.length === targetCount,
      },
      failures,
      fullySatisfied: flatDecoys.length === targetCount,
    },
  };
}

