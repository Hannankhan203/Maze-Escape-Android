/**
 * Deterministic 10-archetype facility hazard placement engine for THE ABYSS (Android).
 *
 * Authoritative parity source:
 *   `reference/web-hazards/src/game/generation/hazardPlacement.js`
 *
 * Notes:
 * - Implements all 10 active hazard mount resolvers, archetype constants,
 *   placement validation, spec construction, two-tier fairness placement,
 *   custom placement preferences, manual/hybrid placement support, and
 *   floor-grate cutout resolution.
 * - Non-lethal visual decoy placement remains owned by `hazardDecoyPlacement.js`
 *   to avoid duplicating the 9 decoy layers already integrated into Android's
 *   static decoy renderer (`buildHazardDecoys.js`).
 */

import { createRng, shuffleWithRng } from '../../utils/rng';
import { CELL_SIZE } from '../world/worldCoords';
import { CELL_TYPES } from './mazeConfig';
import {
  analyzeWalkableGraph,
  computeBoundedBfsDistances,
  exploreReachableCells,
} from './pathfinder';
import {
  HAZARD_TYPES,
  STANDARD_HAZARD_COUNT,
  STANDARD_HAZARD_TYPES,
  WALL_COLLAPSE_CONSTANTS,
} from './hazardTypes';
import {
  normalizeLevel,
  selectHazardsForLevel,
} from '../mechanics/levelProgression';
import {
  HAZARD_FAIRNESS_POLICY,
  checkHazardHazardConflict,
  checkHazardSafetyAndRecovery,
  evaluateHazardConnectivityImpact,
  findHidingSpotConflictForHazard,
  getHazardFootprint,
  isCorridorSealingHazardType,
} from './placementCoexistence';
import { sortCandidatesByPreference } from './placementPreferences';
import { placeFloorGrateDecoys } from './hazardDecoyPlacement';

export {
  HAZARD_FAIRNESS_POLICY,
  HAZARD_TYPES,
  STANDARD_HAZARD_COUNT,
  STANDARD_HAZARD_TYPES,
  WALL_COLLAPSE_CONSTANTS,
};

const WALL_MOUNT_DIRECTIONS = [
  { side: 'north', dr: -1, dc: 0, yaw: 0 },
  { side: 'south', dr: 1, dc: 0, yaw: Math.PI },
  { side: 'west', dr: 0, dc: -1, yaw: Math.PI * 0.5 },
  { side: 'east', dr: 0, dc: 1, yaw: -Math.PI * 0.5 },
];

const WALL_DISCHARGE_LOCAL_X = 0.26;
const WALL_DISCHARGE_LOCAL_Y = 1.32;
const WALL_DISCHARGE_LOCAL_Z = -1.38;
const WALL_JUNCTION_LOCAL_X = 0.26;
const WALL_JUNCTION_LOCAL_Y = 1.62;
const WALL_JUNCTION_LOCAL_Z = -1.92;
const WALL_BREAKER_LOCAL_X = -0.78;
const WALL_BREAKER_LOCAL_Y = 1.32;
const WALL_BREAKER_LOCAL_Z = -1.88;

const CEILING_DISCHARGE_LOCAL_X = 0.26;
const CEILING_DISCHARGE_LOCAL_Y = 1.65;
const CEILING_DISCHARGE_LOCAL_Z = 0;
const CEILING_JUNCTION_LOCAL_X = 0.26;
const CEILING_JUNCTION_LOCAL_Y = 3.22;
const CEILING_JUNCTION_LOCAL_Z = 0;
const CEILING_BREAKER_LOCAL_X = -0.82;
const CEILING_BREAKER_LOCAL_Y = 1.48;
const CEILING_BREAKER_LOCAL_Z = 0;

const ELECTRICAL_HALF_CELL = CELL_SIZE * 0.5;
const ELECTRICAL_WALL_TILE_MIN_LOCAL_X = -ELECTRICAL_HALF_CELL;
const ELECTRICAL_WALL_TILE_MAX_LOCAL_X = ELECTRICAL_HALF_CELL;
const ELECTRICAL_WALL_TILE_MIN_LOCAL_Z = -ELECTRICAL_HALF_CELL;
const ELECTRICAL_WALL_TILE_MAX_LOCAL_Z = 0;
const ELECTRICAL_CEILING_TILE_MIN_LOCAL_X = -ELECTRICAL_HALF_CELL;
const ELECTRICAL_CEILING_TILE_MAX_LOCAL_X = ELECTRICAL_HALF_CELL;
const ELECTRICAL_CEILING_TILE_MIN_LOCAL_Z = -ELECTRICAL_HALF_CELL;
const ELECTRICAL_CEILING_TILE_MAX_LOCAL_Z = ELECTRICAL_HALF_CELL;
const ELECTRICAL_BOUNDARY_TOLERANCE = 0.02;

export const ELECTRICAL_WIRING_CONSTANTS = Object.freeze({
  wallDischargeLocalX: WALL_DISCHARGE_LOCAL_X,
  wallDischargeLocalY: WALL_DISCHARGE_LOCAL_Y,
  wallDischargeLocalZ: WALL_DISCHARGE_LOCAL_Z,
  ceilingDischargeLocalX: CEILING_DISCHARGE_LOCAL_X,
  ceilingDischargeLocalY: CEILING_DISCHARGE_LOCAL_Y,
  ceilingDischargeLocalZ: CEILING_DISCHARGE_LOCAL_Z,
  wallDangerMinLocalX: ELECTRICAL_WALL_TILE_MIN_LOCAL_X,
  wallDangerMaxLocalX: ELECTRICAL_WALL_TILE_MAX_LOCAL_X,
  wallDangerMinLocalZ: ELECTRICAL_WALL_TILE_MIN_LOCAL_Z,
  wallDangerMaxLocalZ: ELECTRICAL_WALL_TILE_MAX_LOCAL_Z,
  ceilingDangerMinLocalX: ELECTRICAL_CEILING_TILE_MIN_LOCAL_X,
  ceilingDangerMaxLocalX: ELECTRICAL_CEILING_TILE_MAX_LOCAL_X,
  ceilingDangerMinLocalZ: ELECTRICAL_CEILING_TILE_MIN_LOCAL_Z,
  ceilingDangerMaxLocalZ: ELECTRICAL_CEILING_TILE_MAX_LOCAL_Z,
  boundaryTolerance: ELECTRICAL_BOUNDARY_TOLERANCE,
  decoyLayerName: 'maze-electrical-wiring-decoys',
});

function parseKey(key) {
  const [rowStr, colStr] = key.split(',');
  return { row: Number(rowStr), col: Number(colStr) };
}

function normalizeZero(value) {
  return Math.abs(value) < 1e-9 ? 0 : value;
}

/**
 * Inspects adjacent maze walls for (row, col) and resolves an electrical
 * mounting configuration ('wall' flush on an adjacent corridor wall or
 * 'ceiling' in open 4-way intersections), along with an upstream isolation
 * breaker switch.
 */
export function resolveElectricalMount(
  grid,
  row,
  col,
  rng = null,
  preferredSide = null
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
      if (grid[nr]?.[nc] === CELL_TYPES.WALL) {
        const isBoundaryWall =
          nr <= 0 || nr >= rows - 1 || nc <= 0 || nc >= cols - 1;
        const hasOppositePath =
          grid[r - dir.dr]?.[c - dir.dc] === CELL_TYPES.PATH;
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
  }

  if (adjacentWalls.length > 0) {
    let chosen = null;
    if (preferredSide) {
      chosen = adjacentWalls.find((d) => d.side === preferredSide) || null;
    }
    if (!chosen) {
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
        typeof rng === 'function'
          ? Math.floor(rng() * pool.length) % pool.length
          : 0;
      chosen = pool[idx];
    }
    const cosYaw = Math.cos(chosen.yaw);
    const sinYaw = Math.sin(chosen.yaw);
    const toCellWorld = (lx, lz) => ({
      x: normalizeZero(lx * cosYaw + lz * sinYaw),
      z: normalizeZero(-lx * sinYaw + lz * cosYaw),
    });
    const dischargeWorld = toCellWorld(
      WALL_DISCHARGE_LOCAL_X,
      WALL_DISCHARGE_LOCAL_Z
    );
    const junctionWorld = toCellWorld(
      WALL_JUNCTION_LOCAL_X,
      WALL_JUNCTION_LOCAL_Z
    );
    const breakerWorld = toCellWorld(
      WALL_BREAKER_LOCAL_X,
      WALL_BREAKER_LOCAL_Z
    );

    return {
      mountType: 'wall',
      wallSide: chosen.side,
      wallRow: chosen.wallRow,
      wallCol: chosen.wallCol,
      wallYaw: normalizeZero(chosen.yaw),
      localDischargeOffset: {
        x: dischargeWorld.x,
        y: WALL_DISCHARGE_LOCAL_Y,
        z: dischargeWorld.z,
      },
      localJunctionOffset: {
        x: junctionWorld.x,
        y: WALL_JUNCTION_LOCAL_Y,
        z: junctionWorld.z,
      },
      localBreakerOffset: {
        x: breakerWorld.x,
        y: WALL_BREAKER_LOCAL_Y,
        z: breakerWorld.z,
      },
      dangerMinLocalX: ELECTRICAL_WALL_TILE_MIN_LOCAL_X,
      dangerMaxLocalX: ELECTRICAL_WALL_TILE_MAX_LOCAL_X,
      dangerMinLocalZ: ELECTRICAL_WALL_TILE_MIN_LOCAL_Z,
      dangerMaxLocalZ: ELECTRICAL_WALL_TILE_MAX_LOCAL_Z,
    };
  }

  return {
    mountType: 'ceiling',
    wallSide: null,
    wallRow: null,
    wallCol: null,
    wallYaw: 0,
    localDischargeOffset: {
      x: CEILING_DISCHARGE_LOCAL_X,
      y: CEILING_DISCHARGE_LOCAL_Y,
      z: CEILING_DISCHARGE_LOCAL_Z,
    },
    localJunctionOffset: {
      x: CEILING_JUNCTION_LOCAL_X,
      y: CEILING_JUNCTION_LOCAL_Y,
      z: CEILING_JUNCTION_LOCAL_Z,
    },
    localBreakerOffset: {
      x: CEILING_BREAKER_LOCAL_X,
      y: CEILING_BREAKER_LOCAL_Y,
      z: CEILING_BREAKER_LOCAL_Z,
    },
    dangerMinLocalX: ELECTRICAL_CEILING_TILE_MIN_LOCAL_X,
    dangerMaxLocalX: ELECTRICAL_CEILING_TILE_MAX_LOCAL_X,
    dangerMinLocalZ: ELECTRICAL_CEILING_TILE_MIN_LOCAL_Z,
    dangerMaxLocalZ: ELECTRICAL_CEILING_TILE_MAX_LOCAL_Z,
  };
}

export const FLOOR_GRATE_CONSTANTS = Object.freeze({
  pitInnerHalfW: 0.58,
  pitInnerHalfD: 0.64,
  frameOuterHalfW: 0.67,
  frameOuterHalfD: 0.73,
  pitDepth: 0.68,
  colliderHalfW: 0.62,
  colliderHalfD: 0.68,
  offsetSideMag: 0.78,
  offsetCornerDepthMag: 0.76,
  decoyLayerName: 'maze-floor-grate-decoys',
});

/**
 * Resolves floor-flush grate orientation aligned with the local corridor axis.
 */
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
  return {
    floorY: 0,
    corridorAxis,
    grateYaw,
  };
}

/**
 * Resolves a structurally integrated, non-blocking placement inside cell
 * `(row, col)` for collapsing floor grates, tucking the pit/curb toward an
 * adjacent wall or corner bay so a >= 2.08m wide corridor walkway remains.
 */
export function resolveFloorGrateMount(grid, row, col, rng = null) {
  const orient = resolveFloorGrateOrientation(grid, row, col);
  const r = Number.isInteger(row) ? row : 0;
  const c = Number.isInteger(col) ? col : 0;

  const nOpen = Boolean(
    Array.isArray(grid) && grid[r - 1]?.[c] === CELL_TYPES.PATH
  );
  const sOpen = Boolean(
    Array.isArray(grid) && grid[r + 1]?.[c] === CELL_TYPES.PATH
  );
  const wOpen = Boolean(
    Array.isArray(grid) && grid[r]?.[c - 1] === CELL_TYPES.PATH
  );
  const eOpen = Boolean(
    Array.isArray(grid) && grid[r]?.[c + 1] === CELL_TYPES.PATH
  );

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
    aftermathHalfW: FLOOR_GRATE_CONSTANTS.colliderHalfW,
    aftermathHalfD: FLOOR_GRATE_CONSTANTS.colliderHalfD,
    worldInnerHalfW: isRotatedEW
      ? FLOOR_GRATE_CONSTANTS.pitInnerHalfD
      : FLOOR_GRATE_CONSTANTS.pitInnerHalfW,
    worldInnerHalfD: isRotatedEW
      ? FLOOR_GRATE_CONSTANTS.pitInnerHalfW
      : FLOOR_GRATE_CONSTANTS.pitInnerHalfD,
  };
}

/**
 * Resolves the world-space XZ cutout aperture rectangle for a floor grate
 * hazard or safe decoy spec so floor geometry can expose a real vertical cavity
 * below y = 0.
 */
export function getFloorGrateOpeningRect(spec, maze) {
  const grid = maze?.grid;
  const rows = Array.isArray(grid) ? grid.length : 0;
  const cols = rows > 0 && Array.isArray(grid[0]) ? grid[0].length : 0;
  if (
    !spec ||
    !Number.isInteger(spec.row) ||
    !Number.isInteger(spec.col) ||
    rows === 0 ||
    cols === 0
  ) {
    return null;
  }
  const originX = -(cols * CELL_SIZE) * 0.5;
  const originZ = -(rows * CELL_SIZE) * 0.5;
  const cellCenterX = originX + (spec.col + 0.5) * CELL_SIZE;
  const cellCenterZ = originZ + (spec.row + 0.5) * CELL_SIZE;
  const fallback =
    spec.localPitOffset && Number.isFinite(spec.grateYaw)
      ? null
      : resolveFloorGrateMount(grid, spec.row, spec.col);
  const localOff = spec.localPitOffset ||
    fallback?.localPitOffset || { x: 0, y: 0, z: 0 };
  const yaw = Number.isFinite(spec.grateYaw)
    ? spec.grateYaw
    : fallback?.grateYaw || 0;
  const rotatedEW = Math.abs(Math.sin(yaw)) > 0.5;
  const innerHalfW = Number.isFinite(spec.pitInnerHalfW)
    ? spec.pitInnerHalfW
    : FLOOR_GRATE_CONSTANTS.pitInnerHalfW;
  const innerHalfD = Number.isFinite(spec.pitInnerHalfD)
    ? spec.pitInnerHalfD
    : FLOOR_GRATE_CONSTANTS.pitInnerHalfD;
  const halfW = rotatedEW ? innerHalfD : innerHalfW;
  const halfD = rotatedEW ? innerHalfW : innerHalfD;
  const cx = normalizeZero(cellCenterX + (Number(localOff.x) || 0));
  const cz = normalizeZero(cellCenterZ + (Number(localOff.z) || 0));

  return {
    id: spec.id || `grate-${spec.row}-${spec.col}`,
    kind: spec.isDecoy ? 'decoy' : 'hazard',
    row: spec.row,
    col: spec.col,
    cx,
    cz,
    halfW,
    halfD,
    minX: normalizeZero(cx - halfW),
    maxX: normalizeZero(cx + halfW),
    minZ: normalizeZero(cz - halfD),
    maxZ: normalizeZero(cz + halfD),
    yaw,
  };
}

/**
 * Resolves all floor grate cutout rectangles across active
 * `collapsing_floor_grate` hazards and floor grate decoys.
 */
export function resolveFloorGrateCutouts(maze, options = {}) {
  const grid = maze?.grid;
  if (!Array.isArray(grid) || grid.length === 0) {
    return [];
  }

  const resolvedHazards = Array.isArray(options?.hazards)
    ? options.hazards
    : Array.isArray(maze.hazards)
      ? maze.hazards
      : placeHazards(maze);

  const floorHazardSpecs = resolvedHazards.filter(
    (h) => h && h.type === HAZARD_TYPES.COLLAPSING_FLOOR_GRATE
  );

  const resolvedDecoys = Array.isArray(options?.decoys)
    ? options.decoys
    : Array.isArray(maze?.hazardDecoys?.floorGrateDecoys)
      ? maze.hazardDecoys.floorGrateDecoys
      : placeFloorGrateDecoys(maze, {
          hazards: resolvedHazards,
          collectibles: options?.collectibles,
          keycards: options?.keycards,
          hidingSpots: options?.hidingSpots,
          excludedCells: options?.excludedCells,
          placedProps: options?.placedProps,
        });

  const cutouts = [];
  const combined = floorHazardSpecs.concat(resolvedDecoys);
  for (let i = 0; i < combined.length; i += 1) {
    const rect = getFloorGrateOpeningRect(combined[i], maze);
    if (rect) {
      cutouts.push(rect);
    }
  }
  return cutouts;
}

/**
 * Inspects adjacent maze walls for (row, col) and resolves a structurally valid
 * wall section for `wall_collapse`, preferring interior corridor side walls
 * over dead-end caps or outer boundary walls while never modifying `maze.grid`.
 */
export function resolveWallCollapseMount(
  grid,
  row,
  col,
  rng = null,
  preferredSide = null
) {
  const rows = Array.isArray(grid) ? grid.length : 0;
  const cols = rows > 0 && Array.isArray(grid[0]) ? grid[0].length : 0;
  const adjacentWalls = [];

  if (rows > 0 && cols > 0 && Number.isInteger(row) && Number.isInteger(col)) {
    for (let i = 0; i < WALL_MOUNT_DIRECTIONS.length; i += 1) {
      const dir = WALL_MOUNT_DIRECTIONS[i];
      const wr = row + dir.dr;
      const wc = col + dir.dc;
      if (grid[wr]?.[wc] === CELL_TYPES.WALL) {
        const isBoundaryWall =
          wr === 0 || wr === rows - 1 || wc === 0 || wc === cols - 1;
        const perpOpenA =
          grid[row + dir.dc]?.[col + dir.dr] === CELL_TYPES.PATH;
        const perpOpenB =
          grid[row - dir.dc]?.[col - dir.dr] === CELL_TYPES.PATH;
        adjacentWalls.push({
          ...dir,
          wallRow: wr,
          wallCol: wc,
          isBoundaryWall,
          isCorridorSideWall: perpOpenA || perpOpenB,
        });
      }
    }
  }

  if (adjacentWalls.length === 0) {
    return null;
  }

  let chosen = null;
  if (preferredSide) {
    chosen = adjacentWalls.find((d) => d.side === preferredSide) || null;
  }
  if (!chosen) {
    const interiorSideWalls = adjacentWalls.filter(
      (w) => !w.isBoundaryWall && w.isCorridorSideWall
    );
    const interiorWalls = adjacentWalls.filter((w) => !w.isBoundaryWall);
    const sideWalls = adjacentWalls.filter((w) => w.isCorridorSideWall);
    const pool =
      interiorSideWalls.length > 0
        ? interiorSideWalls
        : interiorWalls.length > 0
          ? interiorWalls
          : sideWalls.length > 0
            ? sideWalls
            : adjacentWalls;
    const idx =
      typeof rng === 'function'
        ? Math.floor(rng() * pool.length) % pool.length
        : 0;
    chosen = pool[idx];
  }

  const collapseDirX = normalizeZero(Math.sin(chosen.yaw));
  const collapseDirZ = normalizeZero(Math.cos(chosen.yaw));
  const localImpactX = normalizeZero(
    WALL_COLLAPSE_CONSTANTS.impactLocalZ * Math.sin(chosen.yaw)
  );
  const localImpactZ = normalizeZero(
    WALL_COLLAPSE_CONSTANTS.impactLocalZ * Math.cos(chosen.yaw)
  );

  return {
    wallSide: chosen.side,
    wallRow: chosen.wallRow,
    wallCol: chosen.wallCol,
    isBoundaryWall: chosen.isBoundaryWall,
    wallYaw: chosen.yaw,
    collapseDir: { x: collapseDirX, z: collapseDirZ },
    localImpactOffset: {
      x: localImpactX,
      y: WALL_COLLAPSE_CONSTANTS.impactLocalY,
      z: localImpactZ,
    },
  };
}

export const WATER_TANK_CONSTANTS = Object.freeze({
  ceilingAnchorY: 3.6,
  tankRestY: 2.5,
  tankRadius: 0.4,
  tankHoopRadius: 0.415,
  tankLength: 1.36,
  tankFallenY: 0.418,
  fallenLocalX: 0.86,
  fallenLocalZ: -0.36,
  clearedLocalX: 1.48,
  clearedLocalZ: -0.44,
  aftermathHalfW: 0.45,
  aftermathHalfD: 0.7,
  impactProgress: 0.28,
  surgeStartProgress: 0.28,
  decoyLayerName: 'maze-water-tank-decoys',
  dormantDripPeriodSec: 2.2,
  dormantDripDuty: 0.58,
  dormantDripOpacity: 0.24,
  decoyDripIntervalMinSec: 4.2,
  decoyDripIntervalMaxSec: 6.4,
  decoyDripDuty: 0.32,
  decoyDripOpacity: 0.19,
});

const WATER_SURGE_DIRECTIONS = [
  { side: 'south', dr: 1, dc: 0, yaw: 0, oppositeWall: 'north' },
  { side: 'north', dr: -1, dc: 0, yaw: Math.PI, oppositeWall: 'south' },
  { side: 'east', dr: 0, dc: 1, yaw: Math.PI * 0.5, oppositeWall: 'west' },
  { side: 'west', dr: 0, dc: -1, yaw: -Math.PI * 0.5, oppositeWall: 'east' },
];

/**
 * Resolves an overhead structural mounting, side-biased aftermath landing, and
 * controlled directional water surge configuration for `falling_water_tank`.
 */
export function resolveWaterTankMount(
  grid,
  row,
  col,
  rng = null,
  preferredDirection = null
) {
  const openDirections = [];
  if (Array.isArray(grid) && Number.isInteger(row) && Number.isInteger(col)) {
    for (let i = 0; i < WATER_SURGE_DIRECTIONS.length; i += 1) {
      const dir = WATER_SURGE_DIRECTIONS[i];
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
  if (preferredDirection && openDirections.length > 0) {
    chosen = openDirections.find((d) => d.side === preferredDirection) || null;
  }
  if (!chosen && openDirections.length > 0) {
    const wallBacked = openDirections.filter((d) => d.hasBackWall);
    const pool = wallBacked.length > 0 ? wallBacked : openDirections;
    const idx =
      typeof rng === 'function'
        ? Math.floor(rng() * pool.length) % pool.length
        : 0;
    chosen = pool[idx];
  }
  if (!chosen) {
    chosen = {
      ...WATER_SURGE_DIRECTIONS[0],
      hasBackWall: false,
      wallRow: null,
      wallCol: null,
    };
  }

  const flowDirX = normalizeZero(Math.sin(chosen.yaw));
  const flowDirZ = normalizeZero(Math.cos(chosen.yaw));
  const hasOpenAhead =
    Array.isArray(grid) &&
    Number.isInteger(row) &&
    Number.isInteger(col) &&
    grid[row + chosen.dr]?.[col + chosen.dc] === CELL_TYPES.PATH;
  const surgeLength = hasOpenAhead ? 2.55 : 1.48;

  let sideSign =
    Number.isInteger(row) && Number.isInteger(col) && (row + col) % 2 === 0
      ? 1
      : -1;
  if (Array.isArray(grid) && Number.isInteger(row) && Number.isInteger(col)) {
    const rightColOff = Math.round(Math.cos(chosen.yaw));
    const rightRowOff = Math.round(-Math.sin(chosen.yaw));
    const rightClosed =
      grid[row + rightRowOff]?.[col + rightColOff] !== CELL_TYPES.PATH;
    const leftClosed =
      grid[row - rightRowOff]?.[col - rightColOff] !== CELL_TYPES.PATH;
    if (rightClosed && !leftClosed) sideSign = 1;
    else if (leftClosed && !rightClosed) sideSign = -1;
  }

  return {
    mountType: chosen.hasBackWall ? 'ceiling_wall_brace' : 'ceiling_suspended',
    wallSide: chosen.hasBackWall ? chosen.oppositeWall : null,
    wallRow: chosen.wallRow,
    wallCol: chosen.wallCol,
    flowSide: chosen.side,
    tankYaw: chosen.yaw,
    flowDir: { x: flowDirX, z: flowDirZ },
    surgeLength,
    surgeHalfWidth: 1.05,
    tankRestY: WATER_TANK_CONSTANTS.tankRestY,
    ceilingAnchorY: WATER_TANK_CONSTANTS.ceilingAnchorY,
    sideSign,
    aftermathHalfW: WATER_TANK_CONSTANTS.aftermathHalfW,
    aftermathHalfD: WATER_TANK_CONSTANTS.aftermathHalfD,
  };
}

export const SUSPENDED_MACHINERY_CONSTANTS = Object.freeze({
  ceilingAnchorY: 3.6,
  gantryBeamCenterY: 2.94,
  gantryBeamTopY: 3.03,
  gantryBeamBottomY: 2.85,
  pivotY: 2.86,
  machineryRestY: 2.26,
  fallenY: 0.342,
  impactLocalZ: 0.72,
  fallenLocalX: 0.96,
  fallenLocalZ: 0.68,
  fallenRy: 1.48,
  clearedLocalX: 1.56,
  clearedLocalZ: 0.44,
  clearedOpenLocalX: 1.48,
  clearedOpenLocalZ: 1.18,
  clearedRy: 1.54,
  aftermathHalfW: 0.46,
  aftermathHalfD: 0.31,
  impactProgress: 0.52,
  decoyLayerName: 'maze-suspended-machinery-decoys',
});

const MACHINERY_IMPACT_LOCAL_Z = SUSPENDED_MACHINERY_CONSTANTS.impactLocalZ;
const MACHINERY_IMPACT_LOCAL_Y = 0.75;

/**
 * Resolves an overhead gantry/hoist mounting aligned with ceiling concrete
 * girders or transverse coffer ribs, wall-biased aftermath resting side, and
 * controlled swing-drop direction for `falling_suspended_machinery`.
 */
export function resolveSuspendedMachineryMount(
  grid,
  row,
  col,
  rng = null,
  preferredSwingSide = null
) {
  const openDirections = [];
  if (Array.isArray(grid) && Number.isInteger(row) && Number.isInteger(col)) {
    for (let i = 0; i < WATER_SURGE_DIRECTIONS.length; i += 1) {
      const dir = WATER_SURGE_DIRECTIONS[i];
      const nr = row + dir.dr;
      const nc = col + dir.dc;
      if (grid[nr]?.[nc] === CELL_TYPES.PATH) {
        const perpDr = dir.dc;
        const perpDc = -dir.dr;
        const leftWall = grid[row + perpDr]?.[col + perpDc] === CELL_TYPES.WALL;
        const rightWall =
          grid[row - perpDr]?.[col - perpDc] === CELL_TYPES.WALL;
        openDirections.push({
          ...dir,
          hasFlankingWalls: leftWall && rightWall,
          flankingWallCount: (leftWall ? 1 : 0) + (rightWall ? 1 : 0),
        });
      }
    }
  }

  let chosen = null;
  if (preferredSwingSide && openDirections.length > 0) {
    chosen = openDirections.find((d) => d.side === preferredSwingSide) || null;
  }
  if (!chosen && openDirections.length > 0) {
    const wallFlanked = openDirections.filter((d) => d.hasFlankingWalls);
    const pool = wallFlanked.length > 0 ? wallFlanked : openDirections;
    const idx =
      typeof rng === 'function'
        ? Math.floor(rng() * pool.length) % pool.length
        : 0;
    chosen = pool[idx];
  }
  if (!chosen) {
    chosen = {
      ...WATER_SURGE_DIRECTIONS[0],
      hasFlankingWalls: false,
      flankingWallCount: 0,
    };
  }

  const swingDirX = normalizeZero(Math.sin(chosen.yaw));
  const swingDirZ = normalizeZero(Math.cos(chosen.yaw));
  const localImpactX = normalizeZero(
    MACHINERY_IMPACT_LOCAL_Z * Math.sin(chosen.yaw)
  );
  const localImpactZ = normalizeZero(
    MACHINERY_IMPACT_LOCAL_Z * Math.cos(chosen.yaw)
  );

  const beamAlongWorldX = chosen.side === 'north' || chosen.side === 'south';
  const hasRowGirder = Number.isInteger(row) && row % 2 === 0;
  const hasColGirder = Number.isInteger(col) && col % 2 === 0;
  let ceilingStructureType;
  let ceilingBeamY;
  if (
    (beamAlongWorldX && hasRowGirder) ||
    (!beamAlongWorldX && hasColGirder)
  ) {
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

  let sideSign =
    Number.isInteger(row) && Number.isInteger(col) && (row + col) % 2 === 0
      ? 1
      : -1;
  let rightClosed = false;
  let leftClosed = false;
  if (Array.isArray(grid) && Number.isInteger(row) && Number.isInteger(col)) {
    const rightColOff = Math.round(Math.cos(chosen.yaw));
    const rightRowOff = Math.round(-Math.sin(chosen.yaw));
    rightClosed =
      grid[row + rightRowOff]?.[col + rightColOff] !== CELL_TYPES.PATH;
    leftClosed =
      grid[row - rightRowOff]?.[col - rightColOff] !== CELL_TYPES.PATH;
    if (rightClosed && !leftClosed) sideSign = 1;
    else if (leftClosed && !rightClosed) sideSign = -1;
  }
  const hasSideWall = sideSign > 0 ? rightClosed : leftClosed;
  const clearedLocalX =
    sideSign *
    (hasSideWall
      ? SUSPENDED_MACHINERY_CONSTANTS.clearedLocalX
      : SUSPENDED_MACHINERY_CONSTANTS.clearedOpenLocalX);
  const clearedLocalZ = hasSideWall
    ? SUSPENDED_MACHINERY_CONSTANTS.clearedLocalZ
    : SUSPENDED_MACHINERY_CONSTANTS.clearedOpenLocalZ;
  const aftermathYawOffset = sideSign * SUSPENDED_MACHINERY_CONSTANTS.fallenRy;

  return {
    mountType: chosen.hasFlankingWalls
      ? 'wall_to_wall_gantry'
      : 'ceiling_gantry_rail',
    ceilingStructureType,
    ceilingBeamY,
    swingSide: chosen.side,
    machineryYaw: chosen.yaw,
    swingDir: { x: swingDirX, z: swingDirZ },
    localImpactOffset: {
      x: localImpactX,
      y: MACHINERY_IMPACT_LOCAL_Y,
      z: localImpactZ,
    },
    machineryRestY: SUSPENDED_MACHINERY_CONSTANTS.machineryRestY,
    ceilingAnchorY: SUSPENDED_MACHINERY_CONSTANTS.ceilingAnchorY,
    sideSign,
    hasSideWall,
    clearedLocalX,
    clearedLocalZ,
    aftermathHalfW: SUSPENDED_MACHINERY_CONSTANTS.aftermathHalfW,
    aftermathHalfD: SUSPENDED_MACHINERY_CONSTANTS.aftermathHalfD,
    aftermathYawOffset,
  };
}

export const VENTILATION_DUCT_CONSTANTS = Object.freeze({
  ceilingAnchorY: 3.6,
  girderBottomY: 3.04,
  ribBottomY: 3.38,
  ductRestY: 3.16,
  ductRestYGirder: 2.83,
  ductRestYRib: 3.16,
  ductRestYSoffit: 3.34,
  ductWidth: 0.66,
  ductHeight: 0.28,
  ductLen: 1.8,
  pivotZ: -0.92,
  bodyOffsetZ: 0.92,
  hangerZ: 0.78,
  fallenY: 0.174,
  impactLocalZ: 0.56,
  fallenLocalX: 1.12,
  fallenLocalZ: 0.62,
  fallenRy: 0.14,
  clearedLocalX: 1.54,
  clearedLocalZ: 0.25,
  clearedOpenLocalX: 1.48,
  clearedOpenLocalZ: 0.78,
  clearedRy: 0.04,
  aftermathHalfW: 0.36,
  aftermathHalfD: 0.91,
  impactProgress: 0.48,
  decoyLayerName: 'maze-ventilation-duct-decoys',
});

const DUCT_IMPACT_LOCAL_Z = VENTILATION_DUCT_CONSTANTS.impactLocalZ;
const DUCT_IMPACT_LOCAL_Y = 0.65;

/**
 * Resolves an overhead ventilation duct run and drop orientation for
 * `ventilation_duct_collapse`.
 */
export function resolveVentilationDuctMount(
  grid,
  row,
  col,
  rng = null,
  preferredDropSide = null
) {
  const openDirections = [];
  if (Array.isArray(grid) && Number.isInteger(row) && Number.isInteger(col)) {
    for (let i = 0; i < WATER_SURGE_DIRECTIONS.length; i += 1) {
      const dir = WATER_SURGE_DIRECTIONS[i];
      const nr = row + dir.dr;
      const nc = col + dir.dc;
      if (grid[nr]?.[nc] === CELL_TYPES.PATH) {
        const backR = row - dir.dr;
        const backC = col - dir.dc;
        const hasRearWall = grid[backR]?.[backC] === CELL_TYPES.WALL;
        const hasRearOpen = grid[backR]?.[backC] === CELL_TYPES.PATH;
        openDirections.push({
          ...dir,
          hasRearWall,
          hasRearOpen,
          wallRow: hasRearWall ? backR : null,
          wallCol: hasRearWall ? backC : null,
        });
      }
    }
  }

  let chosen = null;
  if (preferredDropSide && openDirections.length > 0) {
    chosen = openDirections.find((d) => d.side === preferredDropSide) || null;
  }
  if (!chosen && openDirections.length > 0) {
    const straightRuns = openDirections.filter((d) => d.hasRearOpen);
    const pool = straightRuns.length > 0 ? straightRuns : openDirections;
    const idx =
      typeof rng === 'function'
        ? Math.floor(rng() * pool.length) % pool.length
        : 0;
    chosen = pool[idx];
  }
  if (!chosen) {
    chosen = {
      ...WATER_SURGE_DIRECTIONS[0],
      hasRearWall: false,
      hasRearOpen: false,
      wallRow: null,
      wallCol: null,
    };
  }

  const dropDirX = normalizeZero(Math.sin(chosen.yaw));
  const dropDirZ = normalizeZero(Math.cos(chosen.yaw));
  const localImpactX = normalizeZero(
    DUCT_IMPACT_LOCAL_Z * Math.sin(chosen.yaw)
  );
  const localImpactZ = normalizeZero(
    DUCT_IMPACT_LOCAL_Z * Math.cos(chosen.yaw)
  );

  const ductAlongWorldZ = chosen.side === 'north' || chosen.side === 'south';
  const hasRowGirder = Number.isInteger(row) && Math.abs(row) % 2 === 0;
  const hasColGirder = Number.isInteger(col) && Math.abs(col) % 2 === 0;
  const hasParallelGirder =
    (ductAlongWorldZ && hasColGirder) || (!ductAlongWorldZ && hasRowGirder);
  const hasCrossGirder =
    (ductAlongWorldZ && hasRowGirder) || (!ductAlongWorldZ && hasColGirder);

  let ceilingStructureType;
  let ceilingBeamY;
  let ductRestY;
  let hangerPivotY;

  if (hasParallelGirder && hasCrossGirder) {
    ceilingStructureType = 'girder_intersection';
    ceilingBeamY = VENTILATION_DUCT_CONSTANTS.girderBottomY;
    ductRestY = VENTILATION_DUCT_CONSTANTS.ductRestYGirder;
    hangerPivotY = 3.035;
  } else if (hasParallelGirder) {
    ceilingStructureType = 'girder_saddle';
    ceilingBeamY = VENTILATION_DUCT_CONSTANTS.girderBottomY;
    ductRestY = VENTILATION_DUCT_CONSTANTS.ductRestYGirder;
    hangerPivotY = 3.035;
  } else if (hasCrossGirder) {
    ceilingStructureType = 'cross_girder_saddle';
    ceilingBeamY = VENTILATION_DUCT_CONSTANTS.girderBottomY;
    ductRestY = VENTILATION_DUCT_CONSTANTS.ductRestYGirder;
    hangerPivotY = VENTILATION_DUCT_CONSTANTS.ceilingAnchorY;
  } else if (!ductAlongWorldZ) {
    ceilingStructureType = 'rib_hanger';
    ceilingBeamY = VENTILATION_DUCT_CONSTANTS.ribBottomY;
    ductRestY = VENTILATION_DUCT_CONSTANTS.ductRestYRib;
    hangerPivotY = VENTILATION_DUCT_CONSTANTS.ceilingAnchorY;
  } else {
    ceilingStructureType = 'cross_rib_truss';
    ceilingBeamY = VENTILATION_DUCT_CONSTANTS.ribBottomY;
    ductRestY = VENTILATION_DUCT_CONSTANTS.ductRestYRib;
    hangerPivotY = VENTILATION_DUCT_CONSTANTS.ceilingAnchorY;
  }

  let sideSign =
    Number.isInteger(row) && Number.isInteger(col) && (row + col) % 2 === 0
      ? 1
      : -1;
  let rightClosed = false;
  let leftClosed = false;
  if (Array.isArray(grid) && Number.isInteger(row) && Number.isInteger(col)) {
    const rightColOff = Math.round(Math.cos(chosen.yaw));
    const rightRowOff = Math.round(-Math.sin(chosen.yaw));
    rightClosed =
      grid[row + rightRowOff]?.[col + rightColOff] !== CELL_TYPES.PATH;
    leftClosed =
      grid[row - rightRowOff]?.[col - rightColOff] !== CELL_TYPES.PATH;
    if (rightClosed && !leftClosed) sideSign = 1;
    else if (leftClosed && !rightClosed) sideSign = -1;
  }
  const hasSideWall = sideSign > 0 ? rightClosed : leftClosed;
  const clearedLocalX =
    sideSign *
    (hasSideWall
      ? VENTILATION_DUCT_CONSTANTS.clearedLocalX
      : VENTILATION_DUCT_CONSTANTS.clearedOpenLocalX);
  const clearedLocalZ = hasSideWall
    ? VENTILATION_DUCT_CONSTANTS.clearedLocalZ
    : VENTILATION_DUCT_CONSTANTS.clearedOpenLocalZ;
  const aftermathYawOffset = sideSign * VENTILATION_DUCT_CONSTANTS.fallenRy;

  return {
    mountType: chosen.hasRearWall ? 'wall_bulkhead_duct' : 'ceiling_duct_run',
    ceilingStructureType,
    ceilingBeamY,
    hangerPivotY,
    wallSide: chosen.hasRearWall ? chosen.oppositeWall : null,
    wallRow: chosen.wallRow,
    wallCol: chosen.wallCol,
    dropSide: chosen.side,
    ductYaw: chosen.yaw,
    dropDir: { x: dropDirX, z: dropDirZ },
    localImpactOffset: {
      x: localImpactX,
      y: DUCT_IMPACT_LOCAL_Y,
      z: localImpactZ,
    },
    ductRestY,
    ceilingAnchorY: VENTILATION_DUCT_CONSTANTS.ceilingAnchorY,
    fallenY: VENTILATION_DUCT_CONSTANTS.fallenY,
    sideSign,
    hasSideWall,
    clearedLocalX,
    clearedLocalZ,
    aftermathHalfW: VENTILATION_DUCT_CONSTANTS.aftermathHalfW,
    aftermathHalfD: VENTILATION_DUCT_CONSTANTS.aftermathHalfD,
    aftermathYawOffset,
  };
}

const CEILING_SOFFIT_Y = 3.6;
const CEILING_RUBBLE_HALF_W = 1.84;
const CEILING_RUBBLE_HALF_D = 3.0;
const CEILING_WALL_CLAMPED_HALF_D = 1.84;
const CEILING_DANGER_HALF_W = 2.0;
const CEILING_DANGER_HALF_D = 3.4;
const CEILING_WALL_CLAMPED_DANGER_HALF_D = 1.96;
const CEILING_TRIGGER_HALF_W = 2.0;
const CEILING_TRIGGER_HALF_D = 2.2;
const CEILING_WALL_CLAMPED_TRIGGER_HALF_D = 1.9;

export const CEILING_COLLAPSE_CONSTANTS = Object.freeze({
  soffitY: CEILING_SOFFIT_Y,
  rubbleHalfW: CEILING_RUBBLE_HALF_W,
  rubbleHalfD: CEILING_RUBBLE_HALF_D,
  wallClampedHalfD: CEILING_WALL_CLAMPED_HALF_D,
  dangerHalfW: CEILING_DANGER_HALF_W,
  dangerHalfD: CEILING_DANGER_HALF_D,
  wallClampedDangerHalfD: CEILING_WALL_CLAMPED_DANGER_HALF_D,
  triggerHalfW: CEILING_TRIGGER_HALF_W,
  triggerHalfD: CEILING_TRIGGER_HALF_D,
  wallClampedTriggerHalfD: CEILING_WALL_CLAMPED_TRIGGER_HALF_D,
  decoyLayerName: 'maze-ceiling-collapse-decoys',
});

/**
 * Resolves a full-width, longitudinally extended overhead ceiling-collapse bay
 * centered across both lanes of the 4.0m corridor at `(row, col)`.
 */
export function resolveCeilingCollapseMount(
  grid,
  row,
  col,
  rng = null,
  preferredWallSide = null
) {
  const rows = Array.isArray(grid) ? grid.length : 0;
  const cols = rows > 0 && Array.isArray(grid[0]) ? grid[0].length : 0;
  const hasGrid = rows > 0 && cols > 0;

  const isWalkable = (r, c) =>
    hasGrid &&
    r >= 0 &&
    r < rows &&
    c >= 0 &&
    c < cols &&
    grid[r][c] === CELL_TYPES.PATH;
  const isWall = (r, c) =>
    hasGrid &&
    r >= 0 &&
    r < rows &&
    c >= 0 &&
    c < cols &&
    grid[r][c] === CELL_TYPES.WALL;

  const wallN = isWall(row - 1, col);
  const wallS = isWall(row + 1, col);
  const wallW = isWall(row, col - 1);
  const wallE = isWall(row, col + 1);

  const openN = isWalkable(row - 1, col);
  const openS = isWalkable(row + 1, col);
  const openW = isWalkable(row, col - 1);
  const openE = isWalkable(row, col + 1);

  let corridorAxis;
  if ((openE || openW) && !(openN || openS)) {
    corridorAxis = 'ew';
  } else if ((openN || openS) && !(openE || openW)) {
    corridorAxis = 'ns';
  } else if (openE && openW && !(openN && openS)) {
    corridorAxis = 'ew';
  } else if (openN && openS && !(openE && openW)) {
    corridorAxis = 'ns';
  } else {
    let ewSpan = 0;
    for (let d = 1; d <= 3 && isWalkable(row, col - d); d += 1) ewSpan += 1;
    for (let d = 1; d <= 3 && isWalkable(row, col + d); d += 1) ewSpan += 1;
    let nsSpan = 0;
    for (let d = 1; d <= 3 && isWalkable(row - d, col); d += 1) nsSpan += 1;
    for (let d = 1; d <= 3 && isWalkable(row + d, col); d += 1) nsSpan += 1;
    if (ewSpan > nsSpan) corridorAxis = 'ew';
    else if (nsSpan > ewSpan) corridorAxis = 'ns';
    else
      corridorAxis =
        Math.abs((Number(row) || 0) + (Number(col) || 0)) % 2 === 0
          ? 'ew'
          : 'ns';
  }

  const collapseYaw = corridorAxis === 'ew' ? Math.PI * 0.5 : 0;

  const openNeg = corridorAxis === 'ew' ? openW : openN;
  const openPos = corridorAxis === 'ew' ? openE : openS;

  const rubbleMinLocalZ = openNeg
    ? -CEILING_RUBBLE_HALF_D
    : -CEILING_WALL_CLAMPED_HALF_D;
  const rubbleMaxLocalZ = openPos
    ? CEILING_RUBBLE_HALF_D
    : CEILING_WALL_CLAMPED_HALF_D;
  const rubbleCenterLocalZ = (rubbleMinLocalZ + rubbleMaxLocalZ) * 0.5;
  const rubbleHalfD = (rubbleMaxLocalZ - rubbleMinLocalZ) * 0.5;

  const dangerMinLocalZ = openNeg
    ? -CEILING_DANGER_HALF_D
    : -CEILING_WALL_CLAMPED_DANGER_HALF_D;
  const dangerMaxLocalZ = openPos
    ? CEILING_DANGER_HALF_D
    : CEILING_WALL_CLAMPED_DANGER_HALF_D;

  const triggerMinLocalZ = openNeg
    ? -CEILING_TRIGGER_HALF_D
    : -CEILING_WALL_CLAMPED_TRIGGER_HALF_D;
  const triggerMaxLocalZ = openPos
    ? CEILING_TRIGGER_HALF_D
    : CEILING_WALL_CLAMPED_TRIGGER_HALF_D;

  let wallSide = null;
  if (
    preferredWallSide === 'north' ||
    preferredWallSide === 'south' ||
    preferredWallSide === 'east' ||
    preferredWallSide === 'west'
  ) {
    wallSide = preferredWallSide;
  } else {
    const bordering = [];
    if (wallN) bordering.push('north');
    if (wallS) bordering.push('south');
    if (wallW) bordering.push('west');
    if (wallE) bordering.push('east');
    if (bordering.length > 0) {
      const idx =
        typeof rng === 'function'
          ? Math.floor(rng() * bordering.length) % bordering.length
          : Math.abs((Number(row) || 0) * 13 + (Number(col) || 0) * 7) %
            bordering.length;
      wallSide = bordering[idx];
    }
  }

  const clearDirX = corridorAxis === 'ew' ? 0 : 1;
  const clearDirZ = corridorAxis === 'ew' ? 1 : 0;

  return {
    wallSide,
    corridorAxis,
    collapseYaw: normalizeZero(collapseYaw),
    localPatchOffset: {
      x: 0,
      y: CEILING_SOFFIT_Y,
      z: 0,
    },
    ceilingSoffitY: CEILING_SOFFIT_Y,
    rubbleHalfW: CEILING_RUBBLE_HALF_W,
    rubbleHalfD: normalizeZero(rubbleHalfD),
    rubbleMinLocalZ: normalizeZero(rubbleMinLocalZ),
    rubbleMaxLocalZ: normalizeZero(rubbleMaxLocalZ),
    rubbleCenterLocalZ: normalizeZero(rubbleCenterLocalZ),
    dangerHalfW: CEILING_DANGER_HALF_W,
    dangerMinLocalZ: normalizeZero(dangerMinLocalZ),
    dangerMaxLocalZ: normalizeZero(dangerMaxLocalZ),
    triggerHalfW: CEILING_TRIGGER_HALF_W,
    triggerMinLocalZ: normalizeZero(triggerMinLocalZ),
    triggerMaxLocalZ: normalizeZero(triggerMaxLocalZ),
    clearBias: {
      x: normalizeZero(clearDirX),
      z: normalizeZero(clearDirZ),
    },
  };
}

const ROTTEN_FURNITURE_RACK_HEIGHT = 2.94;
const ROTTEN_FURNITURE_RACK_DEPTH = 0.46;
const ROTTEN_FURNITURE_PIVOT_Z = -1.5;
const ROTTEN_FURNITURE_UPRIGHT_LOCAL_Z = -1.73;
const ROTTEN_FURNITURE_UPRIGHT_HALF_D = 0.23;
const ROTTEN_FURNITURE_FALLEN_PIVOT_Z = -1.26;
const ROTTEN_FURNITURE_FALLEN_LOCAL_Z = 0.21;
const ROTTEN_FURNITURE_AFTERMATH_HALF_D = 1.47;
const ROTTEN_FURNITURE_CLEARED_PIVOT_Z = -1.52;
const ROTTEN_FURNITURE_CLEARED_LOCAL_Z = -1.73;
const ROTTEN_FURNITURE_CLEARED_HALF_D = 0.25;
const ROTTEN_FURNITURE_IMPACT_LOCAL_Y = 0.46;
const ROTTEN_FURNITURE_HALF_SPAN_OPEN = 2.6;
const ROTTEN_FURNITURE_HALF_SPAN_WALL_CLAMP = 1.84;
const ROTTEN_FURNITURE_TRIGGER_HALF_D = 2.0;
const ROTTEN_FURNITURE_TRIGGER_HALF_W_OPEN = 2.2;
const ROTTEN_FURNITURE_TRIGGER_HALF_W_CLAMP = 1.86;
const ROTTEN_FURNITURE_DANGER_HALF_D = 2.0;
const ROTTEN_FURNITURE_DANGER_HALF_W_OPEN = 3.15;
const ROTTEN_FURNITURE_DANGER_HALF_W_CLAMP = 1.94;

export const ROTTEN_FURNITURE_CONSTANTS = Object.freeze({
  rackHeight: ROTTEN_FURNITURE_RACK_HEIGHT,
  rackDepth: ROTTEN_FURNITURE_RACK_DEPTH,
  pivotZ: ROTTEN_FURNITURE_PIVOT_Z,
  uprightLocalZ: ROTTEN_FURNITURE_UPRIGHT_LOCAL_Z,
  uprightHalfD: ROTTEN_FURNITURE_UPRIGHT_HALF_D,
  fallenPivotZ: ROTTEN_FURNITURE_FALLEN_PIVOT_Z,
  fallenLocalZ: ROTTEN_FURNITURE_FALLEN_LOCAL_Z,
  aftermathHalfD: ROTTEN_FURNITURE_AFTERMATH_HALF_D,
  clearedPivotZ: ROTTEN_FURNITURE_CLEARED_PIVOT_Z,
  clearedLocalZ: ROTTEN_FURNITURE_CLEARED_LOCAL_Z,
  clearedHalfD: ROTTEN_FURNITURE_CLEARED_HALF_D,
  impactLocalY: ROTTEN_FURNITURE_IMPACT_LOCAL_Y,
  halfSpanOpen: ROTTEN_FURNITURE_HALF_SPAN_OPEN,
  halfSpanWallClamp: ROTTEN_FURNITURE_HALF_SPAN_WALL_CLAMP,
  triggerHalfD: ROTTEN_FURNITURE_TRIGGER_HALF_D,
  triggerHalfWOpen: ROTTEN_FURNITURE_TRIGGER_HALF_W_OPEN,
  triggerHalfWClamp: ROTTEN_FURNITURE_TRIGGER_HALF_W_CLAMP,
  dangerHalfD: ROTTEN_FURNITURE_DANGER_HALF_D,
  dangerHalfWOpen: ROTTEN_FURNITURE_DANGER_HALF_W_OPEN,
  dangerHalfWClamp: ROTTEN_FURNITURE_DANGER_HALF_W_CLAMP,
});

/**
 * Resolves a wall-mounted multi-bay industrial storage rack placement for
 * `rotten_furniture_collapse`.
 */
export function resolveRottenFurnitureMount(
  grid,
  row,
  col,
  rng = null,
  preferredWallSide = null
) {
  const rows = Array.isArray(grid) ? grid.length : 0;
  const cols = rows > 0 && Array.isArray(grid[0]) ? grid[0].length : 0;
  const r = Number.isInteger(row) ? row : 1;
  const c = Number.isInteger(col) ? col : 1;

  const isWallAt = (rr, cc) => {
    if (rows <= 0 || cols <= 0) return false;
    if (rr < 0 || rr >= rows || cc < 0 || cc >= cols) return true;
    return grid[rr]?.[cc] === CELL_TYPES.WALL;
  };
  const isPathAt = (rr, cc) => {
    if (rows <= 0 || cols <= 0) return false;
    if (rr < 0 || rr >= rows || cc < 0 || cc >= cols) return false;
    return grid[rr]?.[cc] === CELL_TYPES.PATH;
  };

  const adjacentWalls = [];
  if (rows > 0 && cols > 0) {
    for (let i = 0; i < WALL_MOUNT_DIRECTIONS.length; i += 1) {
      const dir = WALL_MOUNT_DIRECTIONS[i];
      const wr = r + dir.dr;
      const wc = c + dir.dc;
      if (isWallAt(wr, wc)) {
        const isBoundaryWall =
          wr <= 0 || wr >= rows - 1 || wc <= 0 || wc >= cols - 1;
        const hasOppositePath = isPathAt(r - dir.dr, c - dir.dc);
        const cosY = Math.cos(dir.yaw);
        const sinY = Math.sin(dir.yaw);
        const stepRow = Math.round(-sinY);
        const stepCol = Math.round(cosY);
        const posXOpen = isPathAt(r + stepRow, c + stepCol);
        const negXOpen = isPathAt(r - stepRow, c - stepCol);
        const posXWallCont = posXOpen && isWallAt(wr + stepRow, wc + stepCol);
        const negXWallCont = negXOpen && isWallAt(wr - stepRow, wc - stepCol);
        const isCorridorSideWall = posXOpen || negXOpen;
        const hasContinuousRun = posXWallCont && negXWallCont;
        adjacentWalls.push({
          ...dir,
          wallRow: wr,
          wallCol: wc,
          isBoundaryWall,
          hasOppositePath,
          isCorridorSideWall,
          hasContinuousRun,
          posXWallCont,
          negXWallCont,
        });
      }
    }
  }

  let chosen = null;
  if (preferredWallSide) {
    chosen =
      adjacentWalls.find((w) => w.side === preferredWallSide) ||
      WALL_MOUNT_DIRECTIONS.find((d) => d.side === preferredWallSide) ||
      null;
    if (chosen && chosen.wallRow === undefined) {
      chosen = {
        ...chosen,
        wallRow: r + chosen.dr,
        wallCol: c + chosen.dc,
        isBoundaryWall: false,
      };
    }
  }

  if (!chosen && adjacentWalls.length > 0) {
    const continuousCorridorWalls = adjacentWalls.filter(
      (w) => w.hasContinuousRun && !w.hasOppositePath
    );
    const anyContinuousWalls = adjacentWalls.filter((w) => w.hasContinuousRun);
    const sideWalls = adjacentWalls.filter((w) => w.isCorridorSideWall);
    const interiorWalls = adjacentWalls.filter((w) => !w.isBoundaryWall);
    const pool =
      continuousCorridorWalls.length > 0
        ? continuousCorridorWalls
        : anyContinuousWalls.length > 0
          ? anyContinuousWalls
          : sideWalls.length > 0
            ? sideWalls
            : interiorWalls.length > 0
              ? interiorWalls
              : adjacentWalls;
    const idx =
      typeof rng === 'function'
        ? Math.floor(rng() * pool.length) % pool.length
        : (r * 7 + c * 13) % pool.length;
    chosen = pool[idx];
  }

  if (!chosen) {
    const fallbackDir =
      WALL_MOUNT_DIRECTIONS[(r + c) % WALL_MOUNT_DIRECTIONS.length];
    chosen = {
      ...fallbackDir,
      wallRow: r + fallbackDir.dr,
      wallCol: c + fallbackDir.dc,
      isBoundaryWall: false,
    };
  }

  const cosYaw = Math.cos(chosen.yaw);
  const sinYaw = Math.sin(chosen.yaw);
  const posXStepRow = Math.round(-sinYaw);
  const posXStepCol = Math.round(cosYaw);
  const openPlusX = isPathAt(r + posXStepRow, c + posXStepCol);
  const openMinusX = isPathAt(r - posXStepRow, c - posXStepCol);
  const wallContPlusX =
    openPlusX && isWallAt(chosen.wallRow + posXStepRow, chosen.wallCol + posXStepCol);
  const wallContMinusX =
    openMinusX &&
    isWallAt(chosen.wallRow - posXStepRow, chosen.wallCol - posXStepCol);

  const minLocalX = wallContMinusX
    ? -ROTTEN_FURNITURE_HALF_SPAN_OPEN
    : -ROTTEN_FURNITURE_HALF_SPAN_WALL_CLAMP;
  const maxLocalX = wallContPlusX
    ? ROTTEN_FURNITURE_HALF_SPAN_OPEN
    : ROTTEN_FURNITURE_HALF_SPAN_WALL_CLAMP;
  const lateralOffset = normalizeZero((minLocalX + maxLocalX) * 0.5);
  const spanHalfW = normalizeZero((maxLocalX - minLocalX) * 0.5);

  const triggerMinLocalX = openMinusX
    ? -ROTTEN_FURNITURE_TRIGGER_HALF_W_OPEN
    : -ROTTEN_FURNITURE_TRIGGER_HALF_W_CLAMP;
  const triggerMaxLocalX = openPlusX
    ? ROTTEN_FURNITURE_TRIGGER_HALF_W_OPEN
    : ROTTEN_FURNITURE_TRIGGER_HALF_W_CLAMP;
  const dangerMinLocalX = openMinusX
    ? -ROTTEN_FURNITURE_DANGER_HALF_W_OPEN
    : -ROTTEN_FURNITURE_DANGER_HALF_W_CLAMP;
  const dangerMaxLocalX = openPlusX
    ? ROTTEN_FURNITURE_DANGER_HALF_W_OPEN
    : ROTTEN_FURNITURE_DANGER_HALF_W_CLAMP;

  const corridorAxis =
    chosen.side === 'north' || chosen.side === 'south'
      ? 'east-west'
      : 'north-south';

  const toCellWorld = (lx, lz) => ({
    x: normalizeZero(lx * cosYaw + lz * sinYaw),
    z: normalizeZero(-lx * sinYaw + lz * cosYaw),
  });

  const uprightWorld = toCellWorld(
    lateralOffset,
    ROTTEN_FURNITURE_UPRIGHT_LOCAL_Z
  );
  const impactWorld = toCellWorld(
    lateralOffset,
    ROTTEN_FURNITURE_FALLEN_LOCAL_Z
  );
  const tipDirX = normalizeZero(sinYaw);
  const tipDirZ = normalizeZero(cosYaw);

  return {
    wallSide: chosen.side,
    wallRow: chosen.wallRow,
    wallCol: chosen.wallCol,
    wallYaw: normalizeZero(chosen.yaw),
    corridorAxis,
    lateralOffset,
    minLocalX,
    maxLocalX,
    tipDir: { x: tipDirX, z: tipDirZ },
    localUprightOffset: {
      x: uprightWorld.x,
      y: ROTTEN_FURNITURE_RACK_HEIGHT * 0.5,
      z: uprightWorld.z,
    },
    localImpactOffset: {
      x: impactWorld.x,
      y: ROTTEN_FURNITURE_IMPACT_LOCAL_Y,
      z: impactWorld.z,
    },
    uprightHalfW: spanHalfW,
    uprightHalfD: ROTTEN_FURNITURE_UPRIGHT_HALF_D,
    aftermathHalfW: spanHalfW,
    aftermathHalfD: ROTTEN_FURNITURE_AFTERMATH_HALF_D,
    fallenLocalZ: ROTTEN_FURNITURE_FALLEN_LOCAL_Z,
    clearedLocalZ: ROTTEN_FURNITURE_CLEARED_LOCAL_Z,
    clearedHalfD: ROTTEN_FURNITURE_CLEARED_HALF_D,
    triggerMinLocalX,
    triggerMaxLocalX,
    triggerHalfD: ROTTEN_FURNITURE_TRIGGER_HALF_D,
    dangerMinLocalX,
    dangerMaxLocalX,
    dangerHalfD: ROTTEN_FURNITURE_DANGER_HALF_D,
  };
}

const FALLING_PIPES_OVERHEAD_LOCAL_Z = 0;
const FALLING_PIPES_OVERHEAD_LOCAL_Y = 3.12;
const FALLING_PIPES_IMPACT_LOCAL_Z = 0;
const FALLING_PIPES_IMPACT_LOCAL_Y = 0.155;
const FALLING_PIPES_CEILING_SOFFIT_Y = 3.6;
const FALLING_PIPES_AFTERMATH_HALF_W = 1.92;
const FALLING_PIPES_AFTERMATH_HALF_D = 0.24;
const FALLING_PIPES_DANGER_HALF_W = 1.92;
const FALLING_PIPES_DANGER_HALF_D = 0.68;
const FALLING_PIPES_STEP_HEIGHT = 0.31;
const FALLING_PIPES_TRAVERSAL_SPEED_SCALE = 0.78;

export const FALLING_PIPES_CONSTANTS = Object.freeze({
  overheadLocalZ: FALLING_PIPES_OVERHEAD_LOCAL_Z,
  pipeRestY: FALLING_PIPES_OVERHEAD_LOCAL_Y,
  ceilingAnchorY: FALLING_PIPES_CEILING_SOFFIT_Y,
  impactLocalZ: FALLING_PIPES_IMPACT_LOCAL_Z,
  impactLocalY: FALLING_PIPES_IMPACT_LOCAL_Y,
  aftermathHalfW: FALLING_PIPES_AFTERMATH_HALF_W,
  aftermathHalfD: FALLING_PIPES_AFTERMATH_HALF_D,
  dangerHalfW: FALLING_PIPES_DANGER_HALF_W,
  dangerHalfD: FALLING_PIPES_DANGER_HALF_D,
  stepHeight: FALLING_PIPES_STEP_HEIGHT,
  traversalSpeedScale: FALLING_PIPES_TRAVERSAL_SPEED_SCALE,
  decoyLayerName: 'maze-falling-pipes-decoys',
});

/**
 * Resolves a transverse overhead pipe & valve assembly mount for
 * `falling_pipes_fixtures`.
 */
export function resolveFallingPipesMount(
  grid,
  row,
  col,
  rng = null,
  preferredWallSide = null
) {
  const rows = Array.isArray(grid) ? grid.length : 0;
  const cols = rows > 0 && Array.isArray(grid[0]) ? grid[0].length : 0;
  const r = Number.isInteger(row) ? row : 1;
  const c = Number.isInteger(col) ? col : 1;

  const isWallAt = (wr, wc) =>
    wr < 0 ||
    wr >= rows ||
    wc < 0 ||
    wc >= cols ||
    grid[wr]?.[wc] === CELL_TYPES.WALL;
  const isPathAt = (pr, pc) =>
    pr >= 0 &&
    pr < rows &&
    pc >= 0 &&
    pc < cols &&
    grid[pr]?.[pc] === CELL_TYPES.PATH;

  let mountType;
  let pipeYaw;
  let wallSide = null;
  let wallRow = null;
  let wallCol = null;
  let oppositeWallSide = null;
  let oppositeWallRow = null;
  let oppositeWallCol = null;

  if (rows > 0 && cols > 0) {
    const wallN = isWallAt(r - 1, c);
    const wallS = isWallAt(r + 1, c);
    const wallW = isWallAt(r, c - 1);
    const wallE = isWallAt(r, c + 1);

    const openN = isPathAt(r - 1, c);
    const openS = isPathAt(r + 1, c);
    const openW = isPathAt(r, c - 1);
    const openE = isPathAt(r, c + 1);
    const openNS = (openN ? 1 : 0) + (openS ? 1 : 0);
    const openEW = (openW ? 1 : 0) + (openE ? 1 : 0);

    const nsCorridorWalls = wallW && wallE;
    const ewCorridorWalls = wallN && wallS;

    if (preferredWallSide === 'west' || preferredWallSide === 'east') {
      mountType = 'wall';
      pipeYaw = preferredWallSide === 'east' ? Math.PI : 0;
      wallSide = preferredWallSide;
      wallRow = r;
      wallCol = preferredWallSide === 'west' ? c - 1 : c + 1;
      oppositeWallSide = preferredWallSide === 'west' ? 'east' : 'west';
      oppositeWallRow = r;
      oppositeWallCol = preferredWallSide === 'west' ? c + 1 : c - 1;
    } else if (preferredWallSide === 'north' || preferredWallSide === 'south') {
      mountType = 'wall';
      pipeYaw =
        preferredWallSide === 'south' ? -Math.PI * 0.5 : Math.PI * 0.5;
      wallSide = preferredWallSide;
      wallRow = preferredWallSide === 'north' ? r - 1 : r + 1;
      wallCol = c;
      oppositeWallSide = preferredWallSide === 'north' ? 'south' : 'north';
      oppositeWallRow = preferredWallSide === 'north' ? r + 1 : r - 1;
      oppositeWallCol = c;
    } else if (nsCorridorWalls && !ewCorridorWalls) {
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
      const useEW =
        typeof rng === 'function' ? rng() >= 0.5 : ((r + c) & 1) === 1;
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
  } else {
    mountType = 'wall';
    const useEW = ((r + c) & 1) === 1;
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
  }

  pipeYaw = normalizeZero(pipeYaw);
  const cosYaw = Math.cos(pipeYaw);
  const sinYaw = Math.sin(pipeYaw);
  const toCellWorld = (lx, lz) => ({
    x: normalizeZero(lx * cosYaw + lz * sinYaw),
    z: normalizeZero(-lx * sinYaw + lz * cosYaw),
  });

  const overheadWorld = toCellWorld(0, FALLING_PIPES_OVERHEAD_LOCAL_Z);
  const impactWorld = toCellWorld(0, FALLING_PIPES_IMPACT_LOCAL_Z);
  const rollDirX = normalizeZero(sinYaw);
  const rollDirZ = normalizeZero(cosYaw);

  return {
    mountType,
    wallSide,
    wallRow,
    wallCol,
    oppositeWallSide,
    oppositeWallRow,
    oppositeWallCol,
    pipeYaw,
    corridorAxis: Math.abs(Math.sin(pipeYaw)) > 0.5 ? 'ew' : 'ns',
    rollDir: { x: rollDirX, z: rollDirZ },
    localOverheadOffset: {
      x: overheadWorld.x,
      y: FALLING_PIPES_OVERHEAD_LOCAL_Y,
      z: overheadWorld.z,
    },
    localImpactOffset: {
      x: impactWorld.x,
      y: FALLING_PIPES_IMPACT_LOCAL_Y,
      z: impactWorld.z,
    },
    pipeRestY: FALLING_PIPES_OVERHEAD_LOCAL_Y,
    ceilingAnchorY: FALLING_PIPES_CEILING_SOFFIT_Y,
    aftermathHalfW: FALLING_PIPES_AFTERMATH_HALF_W,
    aftermathHalfD: FALLING_PIPES_AFTERMATH_HALF_D,
    dangerHalfW: FALLING_PIPES_DANGER_HALF_W,
    dangerHalfD: FALLING_PIPES_DANGER_HALF_D,
  };
}

const STEAM_PIPE_CEILING_SOFFIT_Y = 3.6;
const STEAM_PIPE_MAIN_Y = 1.38;
const STEAM_PIPE_RUPTURE_LOCAL_X = 0.14;
const STEAM_PIPE_RUPTURE_LOCAL_Y = 1.38;
const STEAM_PIPE_RUPTURE_LOCAL_Z = -1.72;
const STEAM_PIPE_CEILING_RUPTURE_LOCAL_Z = -1.16;
const STEAM_PIPE_VALVE_LOCAL_X = -0.58;
const STEAM_PIPE_VALVE_LOCAL_Y = 1.28;
const STEAM_PIPE_VALVE_LOCAL_Z = -1.72;
const STEAM_PIPE_CEILING_VALVE_LOCAL_Z = -1.16;
const STEAM_PIPE_PLUME_LOCAL_X = 0.12;
const STEAM_PIPE_PLUME_LOCAL_Y = 1.26;
const STEAM_PIPE_PLUME_LOCAL_Z = 0.0;

export const STEAM_PIPE_CONSTANTS = Object.freeze({
  ceilingSoffitY: STEAM_PIPE_CEILING_SOFFIT_Y,
  pipeMainY: STEAM_PIPE_MAIN_Y,
  ruptureLocalX: STEAM_PIPE_RUPTURE_LOCAL_X,
  ruptureLocalY: STEAM_PIPE_RUPTURE_LOCAL_Y,
  ruptureLocalZ: STEAM_PIPE_RUPTURE_LOCAL_Z,
  ceilingRuptureLocalZ: STEAM_PIPE_CEILING_RUPTURE_LOCAL_Z,
  valveLocalX: STEAM_PIPE_VALVE_LOCAL_X,
  valveLocalY: STEAM_PIPE_VALVE_LOCAL_Y,
  valveLocalZ: STEAM_PIPE_VALVE_LOCAL_Z,
  ceilingValveLocalZ: STEAM_PIPE_CEILING_VALVE_LOCAL_Z,
  plumeLocalX: STEAM_PIPE_PLUME_LOCAL_X,
  plumeLocalY: STEAM_PIPE_PLUME_LOCAL_Y,
  plumeLocalZ: STEAM_PIPE_PLUME_LOCAL_Z,
  dangerCenterLocalX: 0.12,
  dangerHalfW: 1.28,
  dangerMinLocalZ: -2.0,
  ceilingDangerMinLocalZ: -2.0,
  dangerMaxLocalZ: 2.0,
  playerFootprintPad: 0.2,
  decoyLayerName: 'maze-steam-pipe-decoys',
});

/**
 * Resolves a wall- or ceiling-integrated mounting pose for `steam_pipe_burst`.
 */
export function resolveSteamPipeMount(
  grid,
  row,
  col,
  rng = null,
  preferredWallSide = null
) {
  const rows = Array.isArray(grid) ? grid.length : 0;
  const cols = rows > 0 && Array.isArray(grid[0]) ? grid[0].length : 0;
  const r = Number.isFinite(row) ? row : 0;
  const c = Number.isFinite(col) ? col : 0;

  const adjacentWalls = [];
  if (rows > 0 && cols > 0) {
    for (let i = 0; i < WALL_MOUNT_DIRECTIONS.length; i += 1) {
      const dir = WALL_MOUNT_DIRECTIONS[i];
      const wr = r + dir.dr;
      const wc = c + dir.dc;
      if (grid[wr]?.[wc] === CELL_TYPES.WALL) {
        const isBoundaryWall =
          wr <= 0 || wr >= rows - 1 || wc <= 0 || wc >= cols - 1;
        const hasOppositePath =
          grid[r - dir.dr]?.[c - dir.dc] === CELL_TYPES.PATH;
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
  }

  let chosen = null;

  if (preferredWallSide) {
    chosen =
      adjacentWalls.find((w) => w.side === preferredWallSide) ||
      WALL_MOUNT_DIRECTIONS.find((d) => d.side === preferredWallSide) ||
      null;
    if (chosen && chosen.wallRow === undefined) {
      chosen = {
        ...chosen,
        wallRow: r + chosen.dr,
        wallCol: c + chosen.dc,
        isBoundaryWall: false,
      };
    }
  }

  if (!chosen && adjacentWalls.length > 0) {
    const sideWithOppositeOpen = adjacentWalls.filter(
      (w) => w.isCorridorSideWall && w.hasOppositePath
    );
    const sideWalls = adjacentWalls.filter((w) => w.isCorridorSideWall);
    const interiorWalls = adjacentWalls.filter((w) => !w.isBoundaryWall);
    const pool =
      sideWithOppositeOpen.length > 0
        ? sideWithOppositeOpen
        : sideWalls.length > 0
          ? sideWalls
          : interiorWalls.length > 0
            ? interiorWalls
            : adjacentWalls;
    const idx =
      typeof rng === 'function'
        ? Math.floor(rng() * pool.length) % pool.length
        : (r * 13 + c * 19) % pool.length;
    chosen = pool[idx];
  }

  let mountType;
  let steamYaw;
  let wallSide = null;
  let wallRow = null;
  let wallCol = null;

  if (chosen) {
    mountType = 'wall';
    wallSide = chosen.side;
    wallRow = chosen.wallRow;
    wallCol = chosen.wallCol;
    steamYaw = normalizeZero(chosen.yaw);
  } else if (rows > 0 && cols > 0) {
    mountType = 'ceiling';
    let openNS = 0;
    let openEW = 0;
    if (grid[r - 1]?.[c] === CELL_TYPES.PATH) openNS += 1;
    if (grid[r + 1]?.[c] === CELL_TYPES.PATH) openNS += 1;
    if (grid[r]?.[c - 1] === CELL_TYPES.PATH) openEW += 1;
    if (grid[r]?.[c + 1] === CELL_TYPES.PATH) openEW += 1;
    if (openNS > openEW) {
      steamYaw = Math.PI * 0.5;
    } else if (openEW > openNS) {
      steamYaw = 0;
    } else {
      steamYaw = ((r + c) & 1) === 0 ? 0 : Math.PI * 0.5;
    }
  } else {
    const fallbackDir =
      WALL_MOUNT_DIRECTIONS[(r + c) % WALL_MOUNT_DIRECTIONS.length];
    mountType = 'wall';
    wallSide = fallbackDir.side;
    wallRow = r + fallbackDir.dr;
    wallCol = c + fallbackDir.dc;
    steamYaw = normalizeZero(fallbackDir.yaw);
  }

  const cosYaw = Math.cos(steamYaw);
  const sinYaw = Math.sin(steamYaw);
  const toCellWorld = (lx, lz) => ({
    x: normalizeZero(lx * cosYaw + lz * sinYaw),
    z: normalizeZero(-lx * sinYaw + lz * cosYaw),
  });

  const ruptureLocalZ =
    mountType === 'ceiling'
      ? STEAM_PIPE_CEILING_RUPTURE_LOCAL_Z
      : STEAM_PIPE_RUPTURE_LOCAL_Z;
  const valveLocalZ =
    mountType === 'ceiling'
      ? STEAM_PIPE_CEILING_VALVE_LOCAL_Z
      : STEAM_PIPE_VALVE_LOCAL_Z;
  const plumeLocalZ = STEAM_PIPE_PLUME_LOCAL_Z;
  const dangerMinLocalZ =
    mountType === 'ceiling'
      ? STEAM_PIPE_CONSTANTS.ceilingDangerMinLocalZ
      : STEAM_PIPE_CONSTANTS.dangerMinLocalZ;

  const ruptureWorld = toCellWorld(STEAM_PIPE_RUPTURE_LOCAL_X, ruptureLocalZ);
  const valveWorld = toCellWorld(STEAM_PIPE_VALVE_LOCAL_X, valveLocalZ);
  const plumeWorld = toCellWorld(STEAM_PIPE_PLUME_LOCAL_X, plumeLocalZ);
  const ruptureDirX = normalizeZero(sinYaw);
  const ruptureDirZ = normalizeZero(cosYaw);

  return {
    mountType,
    wallSide,
    wallRow,
    wallCol,
    steamYaw,
    corridorAxis: Math.abs(Math.sin(steamYaw)) > 0.5 ? 'ns' : 'ew',
    ruptureDir: { x: ruptureDirX, z: ruptureDirZ },
    localRuptureOffset: {
      x: ruptureWorld.x,
      y: STEAM_PIPE_RUPTURE_LOCAL_Y,
      z: ruptureWorld.z,
    },
    localValveOffset: {
      x: valveWorld.x,
      y: STEAM_PIPE_VALVE_LOCAL_Y,
      z: valveWorld.z,
    },
    localImpactOffset: {
      x: plumeWorld.x,
      y: STEAM_PIPE_PLUME_LOCAL_Y,
      z: plumeWorld.z,
    },
    pipeMainY: STEAM_PIPE_MAIN_Y,
    ceilingAnchorY: STEAM_PIPE_CEILING_SOFFIT_Y,
    dangerCenterLocalX: STEAM_PIPE_CONSTANTS.dangerCenterLocalX,
    dangerHalfW: STEAM_PIPE_CONSTANTS.dangerHalfW,
    dangerMinLocalZ,
    dangerMaxLocalZ: STEAM_PIPE_CONSTANTS.dangerMaxLocalZ,
  };
}

const VALID_HAZARD_TYPE_SET = new Set(Object.values(HAZARD_TYPES));

const MOUNT_DIR_BY_SIDE = Object.freeze(
  Object.fromEntries(WALL_MOUNT_DIRECTIONS.map((d) => [d.side, d]))
);

const SURGE_DIR_BY_SIDE = Object.freeze(
  Object.fromEntries(WATER_SURGE_DIRECTIONS.map((d) => [d.side, d]))
);

function normalizeCellKeySet(input) {
  const keys = new Set();
  if (!input) return keys;
  const entries =
    input instanceof Set ? Array.from(input) : Array.isArray(input) ? input : [];
  for (let i = 0; i < entries.length; i += 1) {
    const entry = entries[i];
    if (typeof entry === 'string') {
      keys.add(entry);
    } else if (
      entry &&
      Number.isInteger(entry.row) &&
      Number.isInteger(entry.col)
    ) {
      keys.add(`${entry.row},${entry.col}`);
    }
  }
  return keys;
}

function getMountingCategoryForType(type) {
  if (
    type === HAZARD_TYPES.WALL_COLLAPSE ||
    type === HAZARD_TYPES.ROTTEN_FURNITURE_COLLAPSE
  ) {
    return 'wall';
  }
  if (
    type === HAZARD_TYPES.STEAM_PIPE_BURST ||
    type === HAZARD_TYPES.EXPOSED_ELECTRICAL_WIRING ||
    type === HAZARD_TYPES.FALLING_PIPES_FIXTURES
  ) {
    return 'dual_wall_ceiling';
  }
  if (type === HAZARD_TYPES.COLLAPSING_FLOOR_GRATE) {
    return 'floor';
  }
  if (
    type === HAZARD_TYPES.CEILING_COLLAPSE ||
    type === HAZARD_TYPES.FALLING_WATER_TANK ||
    type === HAZARD_TYPES.FALLING_SUSPENDED_MACHINERY ||
    type === HAZARD_TYPES.VENTILATION_DUCT_COLLAPSE
  ) {
    return 'ceiling';
  }
  return 'unknown';
}

function getAdjacentWallDirections(grid, row, col) {
  const dirs = [];
  for (let i = 0; i < WALL_MOUNT_DIRECTIONS.length; i += 1) {
    const dir = WALL_MOUNT_DIRECTIONS[i];
    if (grid[row + dir.dr]?.[col + dir.dc] === CELL_TYPES.WALL) {
      dirs.push(dir);
    }
  }
  return dirs;
}

function getAdjacentPathDirections(grid, row, col) {
  const dirs = [];
  for (let i = 0; i < WATER_SURGE_DIRECTIONS.length; i += 1) {
    const dir = WATER_SURGE_DIRECTIONS[i];
    if (grid[row + dir.dr]?.[col + dir.dc] === CELL_TYPES.PATH) {
      dirs.push(dir);
    }
  }
  return dirs;
}

function resolveDirectionFromVector(vec) {
  if (!vec || !Number.isFinite(vec.x) || !Number.isFinite(vec.z)) return null;
  const dz = Math.round(vec.z);
  const dx = Math.round(vec.x);
  for (let i = 0; i < WATER_SURGE_DIRECTIONS.length; i += 1) {
    const d = WATER_SURGE_DIRECTIONS[i];
    if (d.dr === dz && d.dc === dx) return d;
  }
  return null;
}

function resolveUniqueHazardId(preferredId, type, row, col, usedIds) {
  const trimmed = typeof preferredId === 'string' ? preferredId.trim() : '';
  if (trimmed && !usedIds.has(trimmed)) {
    usedIds.add(trimmed);
    return trimmed;
  }
  const cellBase = `hazard-${row}-${col}`;
  if (!trimmed && !usedIds.has(cellBase)) {
    usedIds.add(cellBase);
    return cellBase;
  }
  const typedBase = trimmed || `hazard-${type}-${row}-${col}`;
  if (!usedIds.has(typedBase)) {
    usedIds.add(typedBase);
    return typedBase;
  }
  let suffix = 2;
  while (usedIds.has(`${typedBase}-${suffix}`)) {
    suffix += 1;
  }
  const finalId = `${typedBase}-${suffix}`;
  usedIds.add(finalId);
  return finalId;
}

/**
 * Validates an individual hazard placement/spec against maze geometry,
 * start/exit exclusion, cell occupancy, coexistence, fairness, and
 * mounting-category structural constraints.
 */
export function validateHazardPlacement(maze, spec, options = {}) {
  const type = spec?.type;
  const category = getMountingCategoryForType(type);

  const grid = maze?.grid;
  if (!Array.isArray(grid) || grid.length === 0 || !Array.isArray(grid[0])) {
    return { valid: false, reason: 'invalid_maze_grid', category };
  }
  if (!type || !VALID_HAZARD_TYPE_SET.has(type)) {
    return { valid: false, reason: 'unsupported_hazard_type', category };
  }

  const rows = grid.length;
  const cols = grid[0].length;
  const row = spec?.row;
  const col = spec?.col;
  if (!Number.isInteger(row) || !Number.isInteger(col)) {
    return { valid: false, reason: 'invalid_coordinates', category };
  }
  if (row < 0 || row >= rows || col < 0 || col >= cols) {
    return { valid: false, reason: 'out_of_bounds', category };
  }
  if (grid[row]?.[col] !== CELL_TYPES.PATH) {
    return { valid: false, reason: 'non_walkable_cell', category };
  }

  const key = `${row},${col}`;
  if (!options.allowStartExit) {
    if (maze.start && maze.start.row === row && maze.start.col === col) {
      return { valid: false, reason: 'overlaps_start', category };
    }
    if (maze.exit && maze.exit.row === row && maze.exit.col === col) {
      return { valid: false, reason: 'overlaps_exit', category };
    }
  }

  if (!options.skipOccupancyCheck && options.occupiedCells?.has?.(key)) {
    return { valid: false, reason: 'cell_occupied', category };
  }
  if (
    !options.skipCoexistenceCheck &&
    Array.isArray(options.hidingSpots) &&
    options.hidingSpots.length > 0
  ) {
    const conflict = findHidingSpotConflictForHazard(
      spec,
      options.hidingSpots,
      maze
    );
    if (conflict.conflict) {
      return {
        valid: false,
        reason:
          conflict.reason === 'same_cell_overlap'
            ? 'overlaps_hiding_spot'
            : conflict.reason,
        category,
        conflictWith: conflict.hidingSpot?.id || null,
      };
    }
  }
  if (
    options.fairnessCheck !== false &&
    Array.isArray(options.existingHazards) &&
    options.existingHazards.length > 0
  ) {
    for (let i = 0; i < options.existingHazards.length; i += 1) {
      const other = options.existingHazards[i];
      if (!other) continue;
      const conflict = checkHazardHazardConflict(
        spec,
        other,
        maze,
        HAZARD_FAIRNESS_POLICY
      );
      if (conflict.conflict) {
        return {
          valid: false,
          reason: conflict.reason || 'hazard_conflict',
          category,
          conflictWith: other.id || null,
        };
      }
    }
  }
  if (options.excludedCells?.has?.(key)) {
    return { valid: false, reason: 'cell_excluded', category };
  }

  const validateExplicitWallTarget = (allowNullSide = false) => {
    if (spec.wallSide !== undefined && spec.wallSide !== null) {
      const dir = MOUNT_DIR_BY_SIDE[spec.wallSide];
      if (!dir) {
        return { valid: false, reason: 'invalid_wall_side', category };
      }
      if (grid[row + dir.dr]?.[col + dir.dc] !== CELL_TYPES.WALL) {
        return { valid: false, reason: 'wall_side_not_solid_wall', category };
      }
    } else if (!allowNullSide && spec.wallSide === null) {
      return { valid: false, reason: 'missing_wall_side', category };
    }

    if (
      (spec.wallRow !== undefined && spec.wallRow !== null) ||
      (spec.wallCol !== undefined && spec.wallCol !== null)
    ) {
      if (!Number.isInteger(spec.wallRow) || !Number.isInteger(spec.wallCol)) {
        return { valid: false, reason: 'invalid_wall_coordinates', category };
      }
      const dist = Math.abs(spec.wallRow - row) + Math.abs(spec.wallCol - col);
      if (dist !== 1 || grid[spec.wallRow]?.[spec.wallCol] !== CELL_TYPES.WALL) {
        return { valid: false, reason: 'wall_target_not_solid_wall', category };
      }
    }
    return null;
  };

  if (type === HAZARD_TYPES.WALL_COLLAPSE) {
    const adjacentWalls = getAdjacentWallDirections(grid, row, col);
    if (adjacentWalls.length === 0) {
      return {
        valid: false,
        reason: 'wall_collapse_requires_adjacent_wall',
        category,
      };
    }
    const wallErr = validateExplicitWallTarget(false);
    if (wallErr) return wallErr;
    return { valid: true, reason: null, category };
  }

  if (type === HAZARD_TYPES.ROTTEN_FURNITURE_COLLAPSE) {
    const adjacentWalls = getAdjacentWallDirections(grid, row, col);
    if (adjacentWalls.length === 0) {
      return {
        valid: false,
        reason: 'furniture_requires_adjacent_wall',
        category,
      };
    }
    const wallErr = validateExplicitWallTarget(false);
    if (wallErr) return wallErr;
    return { valid: true, reason: null, category };
  }

  if (
    type === HAZARD_TYPES.STEAM_PIPE_BURST ||
    type === HAZARD_TYPES.EXPOSED_ELECTRICAL_WIRING
  ) {
    if (spec.mountType === 'wall') {
      const adjacentWalls = getAdjacentWallDirections(grid, row, col);
      if (adjacentWalls.length === 0) {
        return {
          valid: false,
          reason: `${type}_wall_mount_requires_adjacent_wall`,
          category,
        };
      }
      const wallErr = validateExplicitWallTarget(false);
      if (wallErr) return wallErr;
    } else if (spec.mountType === 'ceiling') {
      if (spec.wallSide !== undefined && spec.wallSide !== null) {
        return {
          valid: false,
          reason: `${type}_ceiling_mount_unexpected_wall_side`,
          category,
        };
      }
    } else {
      const wallErr = validateExplicitWallTarget(true);
      if (wallErr) return wallErr;
    }
    return { valid: true, reason: null, category };
  }

  if (type === HAZARD_TYPES.FALLING_PIPES_FIXTURES) {
    const wallN = grid[row - 1]?.[col] === CELL_TYPES.WALL;
    const wallS = grid[row + 1]?.[col] === CELL_TYPES.WALL;
    const wallW = grid[row]?.[col - 1] === CELL_TYPES.WALL;
    const wallE = grid[row]?.[col + 1] === CELL_TYPES.WALL;

    if (spec.mountType === 'wall') {
      if (spec.wallSide === 'west' || spec.wallSide === 'east') {
        if (!wallW || !wallE) {
          return {
            valid: false,
            reason: 'falling_pipes_wall_mount_requires_ew_walls',
            category,
          };
        }
      } else if (spec.wallSide === 'north' || spec.wallSide === 'south') {
        if (!wallN || !wallS) {
          return {
            valid: false,
            reason: 'falling_pipes_wall_mount_requires_ns_walls',
            category,
          };
        }
      } else if (spec.wallSide !== undefined && spec.wallSide !== null) {
        return { valid: false, reason: 'invalid_wall_side', category };
      } else if (!(wallW && wallE) && !(wallN && wallS)) {
        return {
          valid: false,
          reason: 'falling_pipes_wall_mount_requires_flanking_walls',
          category,
        };
      }
    } else if (spec.wallSide !== undefined && spec.wallSide !== null) {
      const dir = MOUNT_DIR_BY_SIDE[spec.wallSide];
      if (!dir || grid[row + dir.dr]?.[col + dir.dc] !== CELL_TYPES.WALL) {
        return { valid: false, reason: 'wall_side_not_solid_wall', category };
      }
    }
    return { valid: true, reason: null, category };
  }

  if (type === HAZARD_TYPES.COLLAPSING_FLOOR_GRATE) {
    const mount = spec.localPitOffset
      ? spec
      : resolveFloorGrateMount(grid, row, col);
    const offsetX = Number(mount.localPitOffset?.x ?? 0);
    const offsetZ = Number(mount.localPitOffset?.z ?? 0);
    const grateYaw = Number.isFinite(mount.grateYaw) ? mount.grateYaw : 0;
    const rawHalfW = Number.isFinite(mount.frameOuterHalfW)
      ? mount.frameOuterHalfW
      : FLOOR_GRATE_CONSTANTS.frameOuterHalfW;
    const rawHalfD = Number.isFinite(mount.frameOuterHalfD)
      ? mount.frameOuterHalfD
      : FLOOR_GRATE_CONSTANTS.frameOuterHalfD;
    const cosY = Math.abs(Math.cos(grateYaw));
    const sinY = Math.abs(Math.sin(grateYaw));
    const worldHalfW = cosY * rawHalfW + sinY * rawHalfD;
    const worldHalfD = sinY * rawHalfW + cosY * rawHalfD;
    const cellHalf = CELL_SIZE * 0.5;
    if (
      !Number.isFinite(offsetX) ||
      !Number.isFinite(offsetZ) ||
      Math.abs(offsetX) + worldHalfW > cellHalf + 1e-4 ||
      Math.abs(offsetZ) + worldHalfD > cellHalf + 1e-4
    ) {
      return {
        valid: false,
        reason: 'floor_grate_out_of_cell_bounds',
        category,
      };
    }
    return { valid: true, reason: null, category };
  }

  if (type === HAZARD_TYPES.CEILING_COLLAPSE) {
    if (spec.wallSide !== undefined && spec.wallSide !== null) {
      const dir = MOUNT_DIR_BY_SIDE[spec.wallSide];
      if (!dir || grid[row + dir.dr]?.[col + dir.dc] !== CELL_TYPES.WALL) {
        return {
          valid: false,
          reason: 'ceiling_collapse_wall_side_not_solid_wall',
          category,
        };
      }
    }
    if (spec.localPatchOffset) {
      const ox = Number(spec.localPatchOffset.x);
      const oz = Number(spec.localPatchOffset.z);
      const cellHalf = CELL_SIZE * 0.5;
      if (
        !Number.isFinite(ox) ||
        !Number.isFinite(oz) ||
        Math.abs(ox) >= cellHalf ||
        Math.abs(oz) >= cellHalf
      ) {
        return {
          valid: false,
          reason: 'ceiling_patch_out_of_cell_bounds',
          category,
        };
      }
    }
    return { valid: true, reason: null, category };
  }

  if (type === HAZARD_TYPES.FALLING_WATER_TANK) {
    const openDirs = getAdjacentPathDirections(grid, row, col);
    if (openDirs.length === 0) {
      return {
        valid: false,
        reason: 'water_tank_requires_open_corridor_direction',
        category,
      };
    }
    const flowDirObj = spec.flowSide
      ? SURGE_DIR_BY_SIDE[spec.flowSide] || null
      : spec.flowDir
        ? resolveDirectionFromVector(spec.flowDir)
        : null;
    if (
      (spec.flowSide || spec.flowDir) &&
      (!flowDirObj ||
        grid[row + flowDirObj.dr]?.[col + flowDirObj.dc] !== CELL_TYPES.PATH)
    ) {
      return {
        valid: false,
        reason: 'water_tank_flow_blocked_by_wall',
        category,
      };
    }
    if (spec.mountType === 'ceiling_wall_brace') {
      const wallErr = validateExplicitWallTarget(false);
      if (wallErr) return wallErr;
      if (
        !spec.wallSide &&
        getAdjacentWallDirections(grid, row, col).length === 0
      ) {
        return {
          valid: false,
          reason: 'water_tank_wall_brace_requires_wall',
          category,
        };
      }
    } else if (spec.wallSide !== undefined && spec.wallSide !== null) {
      const wallErr = validateExplicitWallTarget(true);
      if (wallErr) return wallErr;
    }
    return { valid: true, reason: null, category };
  }

  if (type === HAZARD_TYPES.FALLING_SUSPENDED_MACHINERY) {
    const openDirs = getAdjacentPathDirections(grid, row, col);
    if (openDirs.length === 0) {
      return {
        valid: false,
        reason: 'machinery_requires_open_swing_direction',
        category,
      };
    }
    const swingDirObj = spec.swingSide
      ? SURGE_DIR_BY_SIDE[spec.swingSide] || null
      : spec.swingDir
        ? resolveDirectionFromVector(spec.swingDir)
        : null;
    if (
      (spec.swingSide || spec.swingDir) &&
      (!swingDirObj ||
        grid[row + swingDirObj.dr]?.[col + swingDirObj.dc] !== CELL_TYPES.PATH)
    ) {
      return {
        valid: false,
        reason: 'machinery_swing_blocked_by_wall',
        category,
      };
    }
    if (spec.mountType === 'wall_to_wall_gantry') {
      const dirToCheck = swingDirObj || openDirs[0];
      const perpDr = dirToCheck.dc;
      const perpDc = -dirToCheck.dr;
      const leftWall = grid[row + perpDr]?.[col + perpDc] === CELL_TYPES.WALL;
      const rightWall = grid[row - perpDr]?.[col - perpDc] === CELL_TYPES.WALL;
      if (!leftWall || !rightWall) {
        return {
          valid: false,
          reason: 'machinery_wall_gantry_requires_flanking_walls',
          category,
        };
      }
    }
    return { valid: true, reason: null, category };
  }

  if (type === HAZARD_TYPES.VENTILATION_DUCT_COLLAPSE) {
    const openDirs = getAdjacentPathDirections(grid, row, col);
    if (openDirs.length === 0) {
      return {
        valid: false,
        reason: 'ventilation_duct_requires_open_drop_direction',
        category,
      };
    }
    const dropDirObj = spec.dropSide
      ? SURGE_DIR_BY_SIDE[spec.dropSide] || null
      : spec.dropDir
        ? resolveDirectionFromVector(spec.dropDir)
        : null;
    if (
      (spec.dropSide || spec.dropDir) &&
      (!dropDirObj ||
        grid[row + dropDirObj.dr]?.[col + dropDirObj.dc] !== CELL_TYPES.PATH)
    ) {
      return {
        valid: false,
        reason: 'ventilation_duct_drop_blocked_by_wall',
        category,
      };
    }
    if (spec.mountType === 'wall_bulkhead_duct') {
      const wallErr = validateExplicitWallTarget(false);
      if (wallErr) return wallErr;
      if (
        !spec.wallSide &&
        getAdjacentWallDirections(grid, row, col).length === 0
      ) {
        return {
          valid: false,
          reason: 'ventilation_duct_bulkhead_requires_wall',
          category,
        };
      }
    } else if (spec.wallSide !== undefined && spec.wallSide !== null) {
      const wallErr = validateExplicitWallTarget(true);
      if (wallErr) return wallErr;
    }
    return { valid: true, reason: null, category };
  }

  return { valid: false, reason: 'unsupported_hazard_type', category };
}

/**
 * Builds a fully resolved, individually configured hazard spec at `(row, col)`
 * for `type`, preserving optional explicit mount preferences when supplied.
 */
export function buildHazardSpec(
  maze,
  type,
  cell,
  rng = null,
  usedIds = null,
  explicitSpec = null
) {
  const row = cell.row;
  const col = cell.col;
  const grid = maze.grid;
  const idSet = usedIds instanceof Set ? usedIds : new Set();
  const preferredId = explicitSpec?.id ?? cell.id ?? null;

  const spec = {
    id: resolveUniqueHazardId(preferredId, type, row, col, idSet),
    type,
    row,
    col,
    active:
      explicitSpec?.active !== undefined ? Boolean(explicitSpec.active) : true,
  };

  if (type === HAZARD_TYPES.CEILING_COLLAPSE) {
    const mount = resolveCeilingCollapseMount(
      grid,
      row,
      col,
      rng,
      explicitSpec?.wallSide ?? null
    );
    spec.wallSide =
      explicitSpec?.wallSide !== undefined
        ? explicitSpec.wallSide
        : mount.wallSide;
    spec.corridorAxis = explicitSpec?.corridorAxis || mount.corridorAxis;
    spec.collapseYaw = Number.isFinite(explicitSpec?.collapseYaw)
      ? explicitSpec.collapseYaw
      : mount.collapseYaw;
    spec.localPatchOffset = explicitSpec?.localPatchOffset
      ? { ...explicitSpec.localPatchOffset }
      : mount.localPatchOffset;
    spec.ceilingSoffitY = Number.isFinite(explicitSpec?.ceilingSoffitY)
      ? explicitSpec.ceilingSoffitY
      : mount.ceilingSoffitY;
    spec.rubbleHalfW = Number.isFinite(explicitSpec?.rubbleHalfW)
      ? explicitSpec.rubbleHalfW
      : mount.rubbleHalfW;
    spec.rubbleHalfD = Number.isFinite(explicitSpec?.rubbleHalfD)
      ? explicitSpec.rubbleHalfD
      : mount.rubbleHalfD;
    spec.rubbleMinLocalZ = Number.isFinite(explicitSpec?.rubbleMinLocalZ)
      ? explicitSpec.rubbleMinLocalZ
      : mount.rubbleMinLocalZ;
    spec.rubbleMaxLocalZ = Number.isFinite(explicitSpec?.rubbleMaxLocalZ)
      ? explicitSpec.rubbleMaxLocalZ
      : mount.rubbleMaxLocalZ;
    spec.rubbleCenterLocalZ = Number.isFinite(explicitSpec?.rubbleCenterLocalZ)
      ? explicitSpec.rubbleCenterLocalZ
      : mount.rubbleCenterLocalZ;
    spec.dangerHalfW = Number.isFinite(explicitSpec?.dangerHalfW)
      ? explicitSpec.dangerHalfW
      : mount.dangerHalfW;
    spec.dangerMinLocalZ = Number.isFinite(explicitSpec?.dangerMinLocalZ)
      ? explicitSpec.dangerMinLocalZ
      : mount.dangerMinLocalZ;
    spec.dangerMaxLocalZ = Number.isFinite(explicitSpec?.dangerMaxLocalZ)
      ? explicitSpec.dangerMaxLocalZ
      : mount.dangerMaxLocalZ;
    spec.triggerHalfW = Number.isFinite(explicitSpec?.triggerHalfW)
      ? explicitSpec.triggerHalfW
      : mount.triggerHalfW;
    spec.triggerMinLocalZ = Number.isFinite(explicitSpec?.triggerMinLocalZ)
      ? explicitSpec.triggerMinLocalZ
      : mount.triggerMinLocalZ;
    spec.triggerMaxLocalZ = Number.isFinite(explicitSpec?.triggerMaxLocalZ)
      ? explicitSpec.triggerMaxLocalZ
      : mount.triggerMaxLocalZ;
    spec.clearBias = explicitSpec?.clearBias
      ? { ...explicitSpec.clearBias }
      : mount.clearBias;
  } else if (type === HAZARD_TYPES.ROTTEN_FURNITURE_COLLAPSE) {
    const mount = resolveRottenFurnitureMount(
      grid,
      row,
      col,
      rng,
      explicitSpec?.wallSide ?? null
    );
    spec.wallSide = mount.wallSide;
    spec.wallRow = mount.wallRow;
    spec.wallCol = mount.wallCol;
    spec.wallYaw = mount.wallYaw;
    spec.corridorAxis = mount.corridorAxis;
    spec.lateralOffset = mount.lateralOffset;
    spec.minLocalX = mount.minLocalX;
    spec.maxLocalX = mount.maxLocalX;
    spec.tipDir = mount.tipDir;
    spec.localUprightOffset = mount.localUprightOffset;
    spec.localImpactOffset = mount.localImpactOffset;
    spec.uprightHalfW = mount.uprightHalfW;
    spec.uprightHalfD = mount.uprightHalfD;
    spec.aftermathHalfW = mount.aftermathHalfW;
    spec.aftermathHalfD = mount.aftermathHalfD;
    spec.fallenLocalZ = mount.fallenLocalZ;
    spec.clearedLocalZ = mount.clearedLocalZ;
    spec.clearedHalfD = mount.clearedHalfD;
    spec.triggerMinLocalX = mount.triggerMinLocalX;
    spec.triggerMaxLocalX = mount.triggerMaxLocalX;
    spec.triggerHalfD = mount.triggerHalfD;
    spec.dangerMinLocalX = mount.dangerMinLocalX;
    spec.dangerMaxLocalX = mount.dangerMaxLocalX;
    spec.dangerHalfD = mount.dangerHalfD;
  } else if (type === HAZARD_TYPES.FALLING_PIPES_FIXTURES) {
    const mount = resolveFallingPipesMount(
      grid,
      row,
      col,
      rng,
      explicitSpec?.wallSide ?? null
    );
    spec.mountType = mount.mountType;
    spec.wallSide = mount.wallSide;
    spec.wallRow = mount.wallRow;
    spec.wallCol = mount.wallCol;
    spec.oppositeWallSide = mount.oppositeWallSide;
    spec.oppositeWallRow = mount.oppositeWallRow;
    spec.oppositeWallCol = mount.oppositeWallCol;
    spec.pipeYaw = mount.pipeYaw;
    spec.corridorAxis = mount.corridorAxis;
    spec.rollDir = mount.rollDir;
    spec.localOverheadOffset = mount.localOverheadOffset;
    spec.localImpactOffset = mount.localImpactOffset;
    spec.pipeRestY = mount.pipeRestY;
    spec.ceilingAnchorY = mount.ceilingAnchorY;
    spec.aftermathHalfW = mount.aftermathHalfW;
    spec.aftermathHalfD = mount.aftermathHalfD;
    spec.dangerHalfW = mount.dangerHalfW;
    spec.dangerHalfD = mount.dangerHalfD;
  } else if (type === HAZARD_TYPES.STEAM_PIPE_BURST) {
    const mount = resolveSteamPipeMount(
      grid,
      row,
      col,
      rng,
      explicitSpec?.wallSide ?? null
    );
    spec.mountType = mount.mountType;
    spec.wallSide = mount.wallSide;
    spec.wallRow = mount.wallRow;
    spec.wallCol = mount.wallCol;
    spec.steamYaw = mount.steamYaw;
    spec.corridorAxis = mount.corridorAxis;
    spec.ruptureDir = mount.ruptureDir;
    spec.localRuptureOffset = mount.localRuptureOffset;
    spec.localValveOffset = mount.localValveOffset;
    spec.localImpactOffset = mount.localImpactOffset;
    spec.pipeMainY = mount.pipeMainY;
    spec.ceilingAnchorY = mount.ceilingAnchorY;
    spec.dangerCenterLocalX = mount.dangerCenterLocalX;
    spec.dangerHalfW = mount.dangerHalfW;
    spec.dangerMinLocalZ = mount.dangerMinLocalZ;
    spec.dangerMaxLocalZ = mount.dangerMaxLocalZ;
  } else if (type === HAZARD_TYPES.EXPOSED_ELECTRICAL_WIRING) {
    const mount = resolveElectricalMount(
      grid,
      row,
      col,
      rng,
      explicitSpec?.wallSide ?? null
    );
    spec.mountType = mount.mountType;
    spec.wallSide = mount.wallSide;
    spec.wallRow = mount.wallRow;
    spec.wallCol = mount.wallCol;
    spec.wallYaw = mount.wallYaw;
    spec.localDischargeOffset = mount.localDischargeOffset;
    spec.localJunctionOffset = mount.localJunctionOffset;
    spec.localBreakerOffset = mount.localBreakerOffset;
    spec.dangerMinLocalX = mount.dangerMinLocalX;
    spec.dangerMaxLocalX = mount.dangerMaxLocalX;
    spec.dangerMinLocalZ = mount.dangerMinLocalZ;
    spec.dangerMaxLocalZ = mount.dangerMaxLocalZ;
  } else if (type === HAZARD_TYPES.COLLAPSING_FLOOR_GRATE) {
    const mount = resolveFloorGrateMount(grid, row, col);
    spec.floorY = mount.floorY;
    spec.corridorAxis = mount.corridorAxis;
    spec.grateYaw = mount.grateYaw;
    spec.localPitOffset = mount.localPitOffset;
    spec.pitInnerHalfW = mount.pitInnerHalfW;
    spec.pitInnerHalfD = mount.pitInnerHalfD;
    spec.frameOuterHalfW = mount.frameOuterHalfW;
    spec.frameOuterHalfD = mount.frameOuterHalfD;
    spec.pitDepth = mount.pitDepth;
    spec.aftermathHalfW = mount.aftermathHalfW;
    spec.aftermathHalfD = mount.aftermathHalfD;
  } else if (type === HAZARD_TYPES.WALL_COLLAPSE) {
    const mount = resolveWallCollapseMount(
      grid,
      row,
      col,
      rng,
      explicitSpec?.wallSide ?? null
    );
    if (!mount) {
      return null;
    }
    spec.wallSide = mount.wallSide;
    spec.wallRow = mount.wallRow;
    spec.wallCol = mount.wallCol;
    spec.isBoundaryWall = mount.isBoundaryWall;
    spec.wallYaw = mount.wallYaw;
    spec.collapseDir = mount.collapseDir;
    spec.localImpactOffset = mount.localImpactOffset;
  } else if (type === HAZARD_TYPES.FALLING_WATER_TANK) {
    const mount = resolveWaterTankMount(
      grid,
      row,
      col,
      rng,
      explicitSpec?.flowSide ?? null
    );
    spec.mountType = mount.mountType;
    spec.wallSide = mount.wallSide;
    spec.wallRow = mount.wallRow;
    spec.wallCol = mount.wallCol;
    spec.flowSide = mount.flowSide;
    spec.tankYaw = mount.tankYaw;
    spec.flowDir = mount.flowDir;
    spec.surgeLength = mount.surgeLength;
    spec.surgeHalfWidth = mount.surgeHalfWidth;
    spec.tankRestY = mount.tankRestY;
    spec.ceilingAnchorY = mount.ceilingAnchorY;
    spec.sideSign = mount.sideSign;
    spec.aftermathHalfW = mount.aftermathHalfW;
    spec.aftermathHalfD = mount.aftermathHalfD;
  } else if (type === HAZARD_TYPES.FALLING_SUSPENDED_MACHINERY) {
    const mount = resolveSuspendedMachineryMount(
      grid,
      row,
      col,
      rng,
      explicitSpec?.swingSide ?? null
    );
    spec.mountType = mount.mountType;
    spec.ceilingStructureType = mount.ceilingStructureType;
    spec.ceilingBeamY = mount.ceilingBeamY;
    spec.swingSide = mount.swingSide;
    spec.machineryYaw = mount.machineryYaw;
    spec.swingDir = mount.swingDir;
    spec.localImpactOffset = mount.localImpactOffset;
    spec.machineryRestY = mount.machineryRestY;
    spec.ceilingAnchorY = mount.ceilingAnchorY;
    spec.sideSign = mount.sideSign;
    spec.hasSideWall = mount.hasSideWall;
    spec.clearedLocalX = mount.clearedLocalX;
    spec.clearedLocalZ = mount.clearedLocalZ;
    spec.aftermathHalfW = mount.aftermathHalfW;
    spec.aftermathHalfD = mount.aftermathHalfD;
    spec.aftermathYawOffset = mount.aftermathYawOffset;
  } else if (type === HAZARD_TYPES.VENTILATION_DUCT_COLLAPSE) {
    const mount = resolveVentilationDuctMount(
      grid,
      row,
      col,
      rng,
      explicitSpec?.dropSide ?? null
    );
    spec.mountType = mount.mountType;
    spec.ceilingStructureType = mount.ceilingStructureType;
    spec.ceilingBeamY = mount.ceilingBeamY;
    spec.hangerPivotY = mount.hangerPivotY;
    spec.wallSide = mount.wallSide;
    spec.wallRow = mount.wallRow;
    spec.wallCol = mount.wallCol;
    spec.dropSide = mount.dropSide;
    spec.ductYaw = mount.ductYaw;
    spec.dropDir = mount.dropDir;
    spec.localImpactOffset = mount.localImpactOffset;
    spec.ductRestY = mount.ductRestY;
    spec.ceilingAnchorY = mount.ceilingAnchorY;
    spec.fallenY = mount.fallenY;
    spec.sideSign = mount.sideSign;
    spec.hasSideWall = mount.hasSideWall;
    spec.clearedLocalX = mount.clearedLocalX;
    spec.clearedLocalZ = mount.clearedLocalZ;
    spec.aftermathHalfW = mount.aftermathHalfW;
    spec.aftermathHalfD = mount.aftermathHalfD;
    spec.aftermathYawOffset = mount.aftermathYawOffset;
  }

  return spec;
}

function evaluateCandidatePreference(
  maze,
  type,
  cell,
  assignedSlots = null,
  selfIdx = -1
) {
  const check = validateHazardPlacement(
    maze,
    { type, row: cell.row, col: cell.col },
    { skipOccupancyCheck: true }
  );
  if (!check.valid) {
    return { requiredOk: false, preferredOk: false };
  }

  const grid = maze.grid;
  if (type === HAZARD_TYPES.WALL_COLLAPSE) {
    const m = resolveWallCollapseMount(grid, cell.row, cell.col);
    return {
      requiredOk: Boolean(m),
      preferredOk: Boolean(m && !m.isBoundaryWall),
    };
  }
  if (type === HAZARD_TYPES.FALLING_PIPES_FIXTURES) {
    const m = resolveFallingPipesMount(grid, cell.row, cell.col);
    return {
      requiredOk: true,
      preferredOk: m.mountType === 'wall',
    };
  }
  if (type === HAZARD_TYPES.STEAM_PIPE_BURST) {
    const hasWall = getAdjacentWallDirections(grid, cell.row, cell.col).length > 0;
    return {
      requiredOk: true,
      preferredOk: hasWall,
    };
  }
  if (
    type === HAZARD_TYPES.COLLAPSING_FLOOR_GRATE &&
    Array.isArray(assignedSlots)
  ) {
    let tooCloseToOtherGrate = false;
    for (let i = 0; i < assignedSlots.length; i += 1) {
      if (i === selfIdx) continue;
      const slot = assignedSlots[i];
      if (
        !slot ||
        !slot.cell ||
        slot.type !== HAZARD_TYPES.COLLAPSING_FLOOR_GRATE
      ) {
        continue;
      }
      const dist =
        Math.abs(slot.cell.row - cell.row) +
        Math.abs(slot.cell.col - cell.col);
      if (dist <= 1) {
        tooCloseToOtherGrate = true;
        break;
      }
    }
    return {
      requiredOk: true,
      preferredOk: !tooCloseToOtherGrate,
    };
  }

  return { requiredOk: true, preferredOk: true };
}

function countTypes(list) {
  const counts = {};
  for (let i = 0; i < list.length; i += 1) {
    const t = typeof list[i] === 'string' ? list[i] : list[i]?.type;
    if (!t) continue;
    counts[t] = (counts[t] || 0) + 1;
  }
  return counts;
}

function buildPlacementReport({
  requestedTypes = [],
  placed = [],
  selection = null,
  failures = [],
  coexistenceRejections = 0,
  fairnessRejections = 0,
  fallbackSpacingCount = 0,
  preferencesByType = null,
}) {
  const requestedByType =
    selection?.typeQuantities &&
    requestedTypes.length === selection.totalTargetCount
      ? { ...selection.typeQuantities }
      : countTypes(requestedTypes);
  const placedByType = countTypes(placed);
  const missingByType = {};
  const missingSelectedTypes = [];
  const underMinimumTypes = [];
  const minRequired = selection?.minInstancesPerType ?? 0;

  for (const [type, reqCount] of Object.entries(requestedByType)) {
    const got = placedByType[type] || 0;
    if (got < reqCount) {
      missingByType[type] = reqCount - got;
    }
    if (got === 0 && reqCount > 0) {
      missingSelectedTypes.push(type);
    }
    if (minRequired > 0 && got < minRequired && reqCount >= minRequired) {
      underMinimumTypes.push({ type, expectedMin: minRequired, actual: got });
    }
  }

  const resolvedPrefsByType = preferencesByType || {};
  if (!preferencesByType) {
    for (const [type, reqCount] of Object.entries(requestedByType)) {
      const got = placedByType[type] || 0;
      resolvedPrefsByType[type] = {
        preference: 'auto',
        requested: reqCount,
        achievedCount: got,
        fallbackCount: 0,
        failedCount: Math.max(0, reqCount - got),
        fallbackUsed: false,
        achieved: reqCount === 0 ? true : got > 0,
      };
    }
  }

  const requestedTotal = requestedTypes.length;
  const placedTotal = placed.length;
  const missingTotal = Math.max(0, requestedTotal - placedTotal);

  return {
    requestedTotal,
    placedTotal,
    missingTotal,
    shortfallTotal: missingTotal,
    hadShortfall: missingTotal > 0,
    requestedByType,
    placedByType,
    missingByType,
    shortfallsByType: { ...missingByType },
    missingSelectedTypes,
    underMinimumTypes,
    coexistenceRejections,
    fairnessRejections,
    fallbackSpacingCount,
    fairnessPolicy: HAZARD_FAIRNESS_POLICY,
    preferencesByType: resolvedPrefsByType,
    failures,
    fullySatisfied:
      missingTotal === 0 &&
      failures.length === 0 &&
      missingSelectedTypes.length === 0 &&
      underMinimumTypes.length === 0,
  };
}

/**
 * Places deterministic, non-overlapping environmental hazards on reachable
 * walkable maze tiles while avoiding the start and exit positions, and returns
 * `{ hazards, selection, report }`.
 */
export function placeHazardsWithReport(maze, options = {}) {
  if (!maze?.grid || !maze?.start || !maze?.exit) {
    const emptyReport = buildPlacementReport({
      requestedTypes: [],
      placed: [],
      selection: null,
      failures: [{ stage: 'maze_validation', reason: 'invalid_maze' }],
    });
    return { hazards: [], selection: null, report: emptyReport };
  }

  const seedValue = options?.seed !== undefined ? options.seed : maze.seed;
  const rng = createRng(`${seedValue}-hazards`);
  const excludedCells = normalizeCellKeySet(options?.excludedCells);
  const allowStartExit = Boolean(options?.allowStartExit);
  const existingHidingSpots = Array.isArray(options?.hidingSpots)
    ? options.hidingSpots
    : options?.hidingSpots !== null &&
        Array.isArray(maze.hidingSpots) &&
        !Array.isArray(maze.hazards)
      ? maze.hidingSpots
      : [];

  for (let i = 0; i < existingHidingSpots.length; i += 1) {
    const spot = existingHidingSpots[i];
    if (spot && Number.isInteger(spot.row) && Number.isInteger(spot.col)) {
      excludedCells.add(`${spot.row},${spot.col}`);
    }
  }

  const explicitTypes = Array.isArray(options?.hazardTypes)
    ? options.hazardTypes
    : Array.isArray(options?.types)
      ? options.types
      : null;

  const explicitPlacements = Array.isArray(options?.placements)
    ? options.placements
    : Array.isArray(options?.specs)
      ? options.specs
      : null;

  const hasAutoGenerationOptions = Boolean(
    explicitTypes ||
      options?.hazardConfig !== undefined ||
      options?.count !== undefined ||
      options?.combineManualAndAuto ||
      options?.placementPreferences ||
      (options?.placementPreference && options.placementPreference !== 'auto')
  );

  const placed = [];
  const occupiedCells = new Set();
  const usedIds = new Set();
  const manualFailures = [];
  const manualRequestedTypes = [];
  const manualPlacedByType = {};
  const manualRequestedByType = {};
  let manualCoexistenceRejections = 0;

  if (explicitPlacements) {
    const startKey = `${maze.start.row},${maze.start.col}`;
    const exitKey = `${maze.exit.row},${maze.exit.col}`;
    const rows = maze.grid.length;
    const cols = maze.grid[0]?.length || 0;

    for (let i = 0; i < explicitPlacements.length; i += 1) {
      const req = explicitPlacements[i];
      if (!req) {
        manualFailures.push({
          slotIndex: i,
          type: null,
          isManual: true,
          placementOrigin: 'manual',
          stage: 'input',
          reason: 'null_placement_request',
        });
        continue;
      }
      if (!Number.isInteger(req.row) || !Number.isInteger(req.col)) {
        if (req.type) {
          manualRequestedTypes.push(req.type);
          manualRequestedByType[req.type] =
            (manualRequestedByType[req.type] || 0) + 1;
        }
        manualFailures.push({
          slotIndex: i,
          type: req.type || null,
          row: req.row,
          col: req.col,
          manualId: req.id || null,
          isManual: true,
          placementOrigin: 'manual',
          stage: 'pre_validation',
          reason: 'invalid_manual_coordinates',
        });
        continue;
      }

      if (req.type && options?.hazardConfig?.perTypeQuantities?.[req.type] === 0) {
        manualFailures.push({
          slotIndex: i,
          type: req.type,
          row: req.row,
          col: req.col,
          manualId: req.id || null,
          isManual: true,
          placementOrigin: 'manual',
          stage: 'manual_validation',
          reason: 'quantity_zero_conflict',
        });
        continue;
      }

      if (req.type) {
        manualRequestedTypes.push(req.type);
        manualRequestedByType[req.type] =
          (manualRequestedByType[req.type] || 0) + 1;
      }

      const cellKey = `${req.row},${req.col}`;
      if (req.row < 0 || req.row >= rows || req.col < 0 || req.col >= cols) {
        manualFailures.push({
          slotIndex: i,
          type: req.type || null,
          row: req.row,
          col: req.col,
          manualId: req.id || null,
          isManual: true,
          placementOrigin: 'manual',
          stage: 'pre_validation',
          reason: 'out_of_bounds',
        });
        continue;
      }
      if (!allowStartExit && (cellKey === startKey || cellKey === exitKey)) {
        manualFailures.push({
          slotIndex: i,
          type: req.type || null,
          row: req.row,
          col: req.col,
          manualId: req.id || null,
          isManual: true,
          placementOrigin: 'manual',
          stage: 'pre_validation',
          reason: 'start_or_exit_cell',
        });
        continue;
      }
      if (occupiedCells.has(cellKey)) {
        manualFailures.push({
          slotIndex: i,
          type: req.type || null,
          row: req.row,
          col: req.col,
          manualId: req.id || null,
          isManual: true,
          placementOrigin: 'manual',
          stage: 'pre_validation',
          reason: 'duplicate_manual_coordinate',
        });
        continue;
      }

      const check = validateHazardPlacement(maze, req, {
        occupiedCells,
        excludedCells,
        allowStartExit,
        hidingSpots: existingHidingSpots,
      });
      if (!check.valid) {
        const isConflict = Boolean(
          check.conflictWith || check.reason === 'overlaps_hiding_spot'
        );
        if (isConflict) {
          manualCoexistenceRejections += 1;
        }
        manualFailures.push({
          slotIndex: i,
          type: req.type || null,
          row: req.row,
          col: req.col,
          manualId: req.id || null,
          isManual: true,
          placementOrigin: 'manual',
          stage: 'pre_validation',
          reason: check.reason || 'invalid_placement',
        });
        continue;
      }

      const spec = buildHazardSpec(
        maze,
        req.type,
        { row: req.row, col: req.col, id: req.id },
        rng,
        usedIds,
        req
      );
      if (!spec) {
        manualFailures.push({
          slotIndex: i,
          type: req.type || null,
          row: req.row,
          col: req.col,
          manualId: req.id || null,
          isManual: true,
          placementOrigin: 'manual',
          stage: 'build_spec',
          reason: 'mount_resolution_failed',
        });
        continue;
      }

      const builtCheck = validateHazardPlacement(maze, spec, {
        occupiedCells,
        excludedCells,
        allowStartExit,
        hidingSpots: existingHidingSpots,
      });
      if (!builtCheck.valid) {
        usedIds.delete(spec.id);
        if (
          builtCheck.conflictWith ||
          builtCheck.reason === 'overlaps_hiding_spot'
        ) {
          manualCoexistenceRejections += 1;
        }
        manualFailures.push({
          slotIndex: i,
          type: req.type || null,
          row: req.row,
          col: req.col,
          manualId: req.id || null,
          isManual: true,
          placementOrigin: 'manual',
          stage: 'post_validation',
          reason: builtCheck.reason || 'invalid_built_spec',
        });
        continue;
      }

      spec.isManual = true;
      spec.placementOrigin = 'manual';
      spec.manualId = req.id || null;
      spec.placementPreference =
        req.placementPreference ||
        options?.placementPreferences?.[req.type] ||
        options?.placementPreference ||
        'manual';

      occupiedCells.add(`${spec.row},${spec.col}`);
      placed.push(spec);
      manualPlacedByType[spec.type] = (manualPlacedByType[spec.type] || 0) + 1;
    }

    if (!hasAutoGenerationOptions) {
      const report = buildPlacementReport({
        requestedTypes: manualRequestedTypes,
        placed,
        selection: null,
        failures: manualFailures,
        coexistenceRejections: manualCoexistenceRejections,
      });
      if (typeof options?.onReport === 'function') {
        options.onReport(report, null);
      }
      return { hazards: placed, selection: null, report };
    }
  }

  const reachInfo = exploreReachableCells(maze.grid, maze.start);
  if (!reachInfo.valid || reachInfo.distances.size <= 3) {
    const emptyReport = buildPlacementReport({
      requestedTypes: explicitTypes || manualRequestedTypes || [],
      placed,
      selection: null,
      failures: [
        ...manualFailures,
        { stage: 'reachability', reason: 'insufficient_reachable_cells' },
      ],
      coexistenceRejections: manualCoexistenceRejections,
    });
    return { hazards: placed, selection: null, report: emptyReport };
  }

  let selection = null;
  let fullRequestedTypes;
  let minInstancesFloor = 0;

  if (explicitTypes) {
    if (explicitTypes.length === 0) {
      const emptyReport = buildPlacementReport({
        requestedTypes: manualRequestedTypes,
        placed,
        selection: null,
        failures: manualFailures,
        coexistenceRejections: manualCoexistenceRejections,
      });
      return { hazards: placed, selection: null, report: emptyReport };
    }
    const targetCount = Number.isInteger(options?.count)
      ? Math.max(0, options.count)
      : explicitTypes.length;
    if (targetCount === 0 && manualRequestedTypes.length === 0) {
      const emptyReport = buildPlacementReport({
        requestedTypes: [],
        placed: [],
        selection: null,
        failures: manualFailures,
        coexistenceRejections: manualCoexistenceRejections,
      });
      return { hazards: [], selection: null, report: emptyReport };
    }
    fullRequestedTypes = [];
    for (let i = 0; i < targetCount; i += 1) {
      fullRequestedTypes.push(explicitTypes[i % explicitTypes.length]);
    }
  } else {
    const resolvedLevel = normalizeLevel(
      options?.level ?? maze.level ?? maze.currentLevel ?? 1
    );
    const hasSeedOverride =
      options?.seed !== undefined &&
      options?.seed !== null &&
      options?.seed !== '';
    const hasLevelOverride =
      options?.level !== undefined && options?.level !== null;
    const hasConfigOverride = options?.hazardConfig !== undefined;
    const canReuseMazeSelection =
      maze.hazardSelection &&
      !hasSeedOverride &&
      !hasLevelOverride &&
      !hasConfigOverride &&
      options?.reservedCoexistenceCells === undefined &&
      maze.hazardSelection.level === resolvedLevel &&
      maze.hazardSelection.seed === maze.seed;

    selection = canReuseMazeSelection
      ? maze.hazardSelection
      : selectHazardsForLevel({
          level: resolvedLevel,
          seed: seedValue,
          baseSeed: options?.baseSeed ?? maze.baseSeed,
          rows: maze.rows ?? maze.grid.length,
          cols: maze.cols ?? maze.grid[0]?.length,
          walkableCount: reachInfo.distances.size,
          hazardConfig: options?.hazardConfig,
          reservedCoexistenceCells: options?.reservedCoexistenceCells,
        });

    fullRequestedTypes = [...(selection.requestedHazardTypes || [])];
    minInstancesFloor = selection.minInstancesPerType;
  }

  const remainingRequestedTypes = [...fullRequestedTypes];
  for (const placedSpec of placed) {
    const rmIdx = remainingRequestedTypes.indexOf(placedSpec.type);
    if (rmIdx !== -1) {
      remainingRequestedTypes.splice(rmIdx, 1);
    } else {
      fullRequestedTypes.push(placedSpec.type);
    }
  }
  const requestedTypes = remainingRequestedTypes;

  if (
    (!Array.isArray(fullRequestedTypes) || fullRequestedTypes.length === 0) &&
    manualFailures.length === 0
  ) {
    const emptyReport = buildPlacementReport({
      requestedTypes: [],
      placed,
      selection,
      failures: [],
      coexistenceRejections: manualCoexistenceRejections,
    });
    return { hazards: placed, selection, report: emptyReport };
  }

  const startKey = `${maze.start.row},${maze.start.col}`;
  const exitKey = `${maze.exit.row},${maze.exit.col}`;

  const reservedManualKeys = options?.reservedManualCells
    ? new Set(
        (options.reservedManualCells instanceof Set
          ? Array.from(options.reservedManualCells)
          : Array.isArray(options.reservedManualCells)
            ? options.reservedManualCells
            : []
        ).map((c) => (typeof c === 'string' ? c : `${c.row},${c.col}`))
      )
    : null;

  const candidates = [];
  reachInfo.distances.forEach((dist, key) => {
    if (key === startKey || key === exitKey) return;
    if (
      excludedCells.has(key) ||
      occupiedCells.has(key) ||
      reservedManualKeys?.has(key)
    ) {
      return;
    }
    const { row, col } = parseKey(key);
    const manhattan =
      Math.abs(row - maze.start.row) + Math.abs(col - maze.start.col);
    if (dist < 3 || manhattan < 3) return;
    candidates.push({ key, row, col, dist });
  });

  if (candidates.length === 0 && requestedTypes.length > 0) {
    const emptyReport = buildPlacementReport({
      requestedTypes: fullRequestedTypes,
      placed,
      selection,
      failures: [
        ...manualFailures,
        ...requestedTypes.map((type, idx) => ({
          slotIndex: idx,
          type,
          isManual: false,
          placementOrigin: 'automatic',
          stage: 'candidate_discovery',
          reason: 'no_valid_candidate_cells',
        })),
      ],
      coexistenceRejections: manualCoexistenceRejections,
    });
    return { hazards: placed, selection, report: emptyReport };
  }

  candidates.sort((a, b) => a.dist - b.dist || a.row - b.row || a.col - b.col);
  const shuffled = shuffleWithRng(candidates, rng);

  const existingEnemies = Array.isArray(options?.enemies)
    ? options.enemies
    : Array.isArray(maze.enemies)
      ? maze.enemies
      : [];
  for (let i = 0; i < existingEnemies.length; i += 1) {
    const eCell = existingEnemies[i]?.spawnCell || existingEnemies[i];
    if (eCell && Number.isInteger(eCell.row) && Number.isInteger(eCell.col)) {
      excludedCells.add(`${eCell.row},${eCell.col}`);
    }
  }

  const graphAnalysis = analyzeWalkableGraph(maze.grid, maze.start, maze.exit);
  const placedFoots = [];
  const placedBfsMaps = [];
  const blockedSealingKeys = new Set();

  const commitPlacedHazard = (spec) => {
    const cellKey = `${spec.row},${spec.col}`;
    occupiedCells.add(cellKey);
    placed.push(spec);
    placedFoots.push(getHazardFootprint(spec, maze));
    placedBfsMaps.push(
      computeBoundedBfsDistances(maze.grid, spec.row, spec.col, 6)
    );
    if (isCorridorSealingHazardType(spec.type)) {
      blockedSealingKeys.add(cellKey);
    }
  };

  for (let i = 0; i < placed.length; i += 1) {
    const spec = placed[i];
    const cellKey = `${spec.row},${spec.col}`;
    placedFoots.push(getHazardFootprint(spec, maze));
    placedBfsMaps.push(
      computeBoundedBfsDistances(maze.grid, spec.row, spec.col, 6)
    );
    if (isCorridorSealingHazardType(spec.type)) {
      blockedSealingKeys.add(cellKey);
    }
  }

  const tryBuildFairCandidate = (
    type,
    targetCell,
    { relaxSoftPreferences = false } = {}
  ) => {
    const preCheck = validateHazardPlacement(
      maze,
      { type, row: targetCell.row, col: targetCell.col },
      { occupiedCells, excludedCells, allowStartExit, skipCoexistenceCheck: true }
    );
    if (!preCheck.valid) {
      return {
        ok: false,
        stage: 'pre_validation',
        reason: preCheck.reason,
        conflict: false,
        fairnessConflict: false,
      };
    }

    const prefEval = evaluateCandidatePreference(
      maze,
      type,
      targetCell,
      null,
      -1
    );
    if (!prefEval.requiredOk) {
      return {
        ok: false,
        stage: 'mount_preference',
        reason: 'no_valid_mounting_location',
        conflict: false,
        fairnessConflict: false,
      };
    }
    if (!relaxSoftPreferences && !prefEval.preferredOk) {
      return {
        ok: false,
        stage: 'mount_preference',
        reason: 'mount_preference_unmet',
        conflict: false,
        fairnessConflict: true,
        softOnly: true,
      };
    }

    const isSealing = isCorridorSealingHazardType(type);
    for (let p = 0; p < placed.length; p += 1) {
      const bfsDist = placedBfsMaps[p].get(targetCell.key);
      if (bfsDist === undefined) continue;
      if (bfsDist < HAZARD_FAIRNESS_POLICY.minHardBfsDistance) {
        return {
          ok: false,
          stage: 'fairness_spacing',
          reason: 'adjacent_open_cell_clustering',
          conflict: false,
          fairnessConflict: true,
        };
      }
      if (
        isSealing &&
        isCorridorSealingHazardType(placed[p].type) &&
        bfsDist < HAZARD_FAIRNESS_POLICY.minBfsDistanceBlockingPair
      ) {
        return {
          ok: false,
          stage: 'fairness_spacing',
          reason: 'blocking_hazard_pair_too_close',
          conflict: false,
          fairnessConflict: true,
        };
      }
      if (
        !relaxSoftPreferences &&
        bfsDist < HAZARD_FAIRNESS_POLICY.preferredBfsDistance
      ) {
        return {
          ok: false,
          stage: 'fairness_spacing',
          reason: 'soft_spacing_below_preferred',
          conflict: false,
          fairnessConflict: true,
          softOnly: true,
        };
      }
    }

    const connRes = evaluateHazardConnectivityImpact(
      maze,
      graphAnalysis,
      targetCell,
      type,
      placed,
      blockedSealingKeys,
      { allowStartExit, enemies: existingEnemies }
    );
    if (!connRes.allowedFallback) {
      return {
        ok: false,
        stage: 'connectivity_protection',
        reason: connRes.reason,
        conflict: false,
        fairnessConflict: true,
      };
    }
    if (!relaxSoftPreferences && !connRes.allowedStrict) {
      return {
        ok: false,
        stage: 'connectivity_protection',
        reason: connRes.reason || 'tree_corridor_fallback',
        conflict: false,
        fairnessConflict: true,
        softOnly: true,
      };
    }

    const spec = buildHazardSpec(maze, type, targetCell, rng, usedIds);
    if (!spec) {
      return {
        ok: false,
        stage: 'build_spec',
        reason: 'mount_resolution_failed',
        conflict: false,
        fairnessConflict: false,
      };
    }

    const postCheck = validateHazardPlacement(maze, spec, {
      occupiedCells,
      excludedCells,
      allowStartExit,
      hidingSpots: existingHidingSpots,
    });
    if (!postCheck.valid) {
      usedIds.delete(spec.id);
      const isConflict = Boolean(
        postCheck.conflictWith || postCheck.reason === 'overlaps_hiding_spot'
      );
      return {
        ok: false,
        stage: 'post_validation',
        reason: postCheck.reason,
        conflict: isConflict,
        fairnessConflict: false,
      };
    }

    const candFoot = getHazardFootprint(spec, maze);
    for (let p = 0; p < placed.length; p += 1) {
      const bfsDist = placedBfsMaps[p].get(targetCell.key) ?? Infinity;
      const hazConflict = checkHazardHazardConflict(
        spec,
        placed[p],
        maze,
        HAZARD_FAIRNESS_POLICY,
        {
          bfsDist,
          footA: candFoot,
          footB: placedFoots[p],
        }
      );
      if (hazConflict.conflict) {
        usedIds.delete(spec.id);
        return {
          ok: false,
          stage: 'fairness_conflict',
          reason: hazConflict.reason,
          conflict: false,
          fairnessConflict: true,
        };
      }
    }

    const safetyRes = checkHazardSafetyAndRecovery(
      spec,
      placed,
      maze,
      HAZARD_FAIRNESS_POLICY,
      {
        foot: candFoot,
        existingFoots: placedFoots,
        allowStartExit,
      }
    );
    if (!safetyRes.valid) {
      usedIds.delete(spec.id);
      return {
        ok: false,
        stage: 'safety_and_recovery',
        reason: safetyRes.reason,
        conflict: false,
        fairnessConflict: true,
      };
    }

    return { ok: true, spec };
  };

  const placementPreferences = options?.placementPreferences || {};
  const globalPref = options?.placementPreference || 'auto';
  const allowFallback = Boolean(options?.allowFallback);
  const hasCustomPrefs = Boolean(
    (globalPref && globalPref !== 'auto') ||
      Object.values(placementPreferences).some((p) => p && p !== 'auto')
  );

  if (hasCustomPrefs) {
    const prefFailures = [...manualFailures];
    const prefStats = {};
    let prefCoexistenceRejections = manualCoexistenceRejections;
    let prefFairnessRejections = 0;
    let prefFallbackSpacingCount = 0;

    for (let i = 0; i < fullRequestedTypes.length; i += 1) {
      const t = fullRequestedTypes[i];
      if (!prefStats[t]) {
        prefStats[t] = {
          preference: placementPreferences[t] || globalPref || 'auto',
          requested: 0,
          achievedCount: 0,
          fallbackCount: 0,
          failedCount: 0,
        };
      }
      prefStats[t].requested += 1;
    }
    for (const pSpec of placed) {
      if (prefStats[pSpec.type]) {
        prefStats[pSpec.type].achievedCount += 1;
      }
    }

    for (let i = 0; i < requestedTypes.length; i += 1) {
      const type = requestedTypes[i];
      const pref = prefStats[type].preference;
      const relaxSoftForPref = pref === 'clustered';

      const mountablePreferred = [];
      const mountableFallback = [];
      for (let c = 0; c < shuffled.length; c += 1) {
        const cand = shuffled[c];
        if (occupiedCells.has(cand.key)) continue;
        const ev = evaluateCandidatePreference(maze, type, cand, null, -1);
        if (!ev.requiredOk) continue;
        if (ev.preferredOk) mountablePreferred.push(cand);
        else mountableFallback.push(cand);
      }

      const mountablePool =
        mountablePreferred.length > 0 || pref === 'auto'
          ? [...mountablePreferred, ...mountableFallback]
          : mountableFallback;

      let orderedCandidates = mountablePool;
      let preferredCount = mountablePool.length;
      let sortFallbackUsed = false;
      let prefFailureReason = null;

      if (pref !== 'auto') {
        const prefRes = sortCandidatesByPreference(mountablePool, pref, {
          grid: maze.grid,
          rows: maze.rows ?? maze.grid.length,
          cols: maze.cols ?? maze.grid[0]?.length,
          start: maze.start,
          exit: maze.exit,
          maxDistance: reachInfo.maxDistance,
          placedInstances: placed.filter((h) => h.type === type),
          allEntities: [...placed, ...existingHidingSpots],
          allowFallback,
        });
        orderedCandidates = prefRes.sortedCandidates;
        preferredCount = prefRes.preferredCount;
        sortFallbackUsed = prefRes.fallbackUsed;
        prefFailureReason = prefRes.reason || null;
      }

      let built = null;
      let chosenIdx = 0;
      let hadConflict = false;
      let usedSpacingFallback = false;
      let lastReason = null;

      for (let cIdx = 0; cIdx < orderedCandidates.length; cIdx += 1) {
        const attempt = tryBuildFairCandidate(type, orderedCandidates[cIdx], {
          relaxSoftPreferences: relaxSoftForPref,
        });
        if (attempt.ok) {
          built = attempt.spec;
          chosenIdx = cIdx;
          break;
        }
        if (attempt.conflict) {
          prefCoexistenceRejections += 1;
          hadConflict = true;
        }
        if (attempt.fairnessConflict && !attempt.softOnly) {
          prefFairnessRejections += 1;
        }
        if (!attempt.softOnly || !lastReason) {
          lastReason = attempt.reason;
        }
      }

      if (!built && !relaxSoftForPref) {
        for (let cIdx = 0; cIdx < orderedCandidates.length; cIdx += 1) {
          const attempt = tryBuildFairCandidate(type, orderedCandidates[cIdx], {
            relaxSoftPreferences: true,
          });
          if (attempt.ok) {
            built = attempt.spec;
            chosenIdx = cIdx;
            usedSpacingFallback = true;
            break;
          }
          if (attempt.conflict) {
            prefCoexistenceRejections += 1;
            hadConflict = true;
          }
          if (attempt.fairnessConflict) {
            prefFairnessRejections += 1;
          }
          lastReason = attempt.reason;
        }
      }

      if (!built) {
        prefStats[type].failedCount += 1;
        prefFailures.push({
          slotIndex: i,
          type,
          isManual: false,
          placementOrigin: 'automatic',
          stage: 'preference_placement',
          reason:
            prefFailureReason ||
            (hadConflict
              ? 'coexistence_conflict'
              : mountablePool.length === 0
                ? 'no_valid_mounting_location'
                : lastReason || 'insufficient_candidate_cells'),
        });
        continue;
      }

      built.isManual = false;
      built.placementOrigin = 'automatic';
      built.manualId = null;
      built.placementPreference = pref;
      if (usedSpacingFallback) {
        built.fairnessFallbackUsed = true;
        prefFallbackSpacingCount += 1;
      }

      commitPlacedHazard(built);
      if (
        pref !== 'auto' &&
        (sortFallbackUsed || chosenIdx >= preferredCount)
      ) {
        prefStats[type].fallbackCount += 1;
      } else {
        prefStats[type].achievedCount += 1;
      }
    }

    const preferencesByType = {};
    for (const [type, stat] of Object.entries(prefStats)) {
      const placedCount = placed.filter((h) => h.type === type).length;
      preferencesByType[type] = {
        ...stat,
        fallbackUsed: stat.fallbackCount > 0,
        achieved:
          stat.requested === 0
            ? true
            : stat.preference === 'auto'
              ? placedCount > 0
              : stat.failedCount === 0 &&
                stat.fallbackCount === 0 &&
                placedCount === stat.requested,
      };
    }

    const report = buildPlacementReport({
      requestedTypes: fullRequestedTypes,
      placed,
      selection,
      failures: prefFailures,
      coexistenceRejections: prefCoexistenceRejections,
      fairnessRejections: prefFairnessRejections,
      fallbackSpacingCount: prefFallbackSpacingCount,
      preferencesByType,
    });
    if (typeof options?.onReport === 'function') {
      options.onReport(report, selection);
    }
    return { hazards: placed, selection, report };
  }

  // Standard automatic two-tier deterministic candidate selection
  const typeInstanceCounts = {};
  const requestedSlots = requestedTypes.map((type, slotIndex) => {
    const wave = typeInstanceCounts[type] || 0;
    typeInstanceCounts[type] = wave + 1;
    return { slotIndex, type, wave };
  });
  const orderedSlots =
    minInstancesFloor > 0
      ? [
          ...requestedSlots.filter((s) => s.wave < minInstancesFloor),
          ...requestedSlots.filter((s) => s.wave >= minInstancesFloor),
        ]
      : requestedSlots;

  const failures = [...manualFailures];
  let coexistenceRejections = manualCoexistenceRejections;
  let fairnessRejections = 0;
  let fallbackSpacingCount = 0;

  for (let sIdx = 0; sIdx < orderedSlots.length; sIdx += 1) {
    const slot = orderedSlots[sIdx];
    let built = null;
    let usedFallback = false;
    let bestFailureStage = 'fairness_validation';
    let bestFailureReason = null;

    // Tier 1: Strict fairness
    for (let cIdx = 0; cIdx < shuffled.length; cIdx += 1) {
      const cand = shuffled[cIdx];
      if (occupiedCells.has(cand.key)) continue;
      const attempt = tryBuildFairCandidate(slot.type, cand, {
        relaxSoftPreferences: false,
      });
      if (attempt.ok) {
        built = attempt.spec;
        break;
      }
      if (attempt.conflict) coexistenceRejections += 1;
      if (attempt.fairnessConflict && !attempt.softOnly) {
        fairnessRejections += 1;
      }
      if (!attempt.softOnly || !bestFailureReason) {
        bestFailureStage = attempt.stage;
        bestFailureReason = attempt.reason;
      }
    }

    // Tier 2: Controlled soft-spacing fallback
    if (!built) {
      for (let cIdx = 0; cIdx < shuffled.length; cIdx += 1) {
        const cand = shuffled[cIdx];
        if (occupiedCells.has(cand.key)) continue;
        const attempt = tryBuildFairCandidate(slot.type, cand, {
          relaxSoftPreferences: true,
        });
        if (attempt.ok) {
          built = attempt.spec;
          usedFallback = true;
          break;
        }
        if (attempt.conflict) coexistenceRejections += 1;
        if (attempt.fairnessConflict) fairnessRejections += 1;
        bestFailureStage = attempt.stage;
        bestFailureReason = attempt.reason;
      }
    }

    if (!built) {
      failures.push({
        slotIndex: slot.slotIndex,
        type: slot.type,
        isManual: false,
        placementOrigin: 'automatic',
        stage: bestFailureStage,
        reason: bestFailureReason || 'insufficient_valid_candidate_cells',
      });
      continue;
    }

    built.isManual = false;
    built.placementOrigin = 'automatic';
    built.manualId = null;
    built.placementPreference = 'auto';
    if (usedFallback) {
      built.fairnessFallbackUsed = true;
      fallbackSpacingCount += 1;
    }

    commitPlacedHazard(built);
  }

  const report = buildPlacementReport({
    requestedTypes: fullRequestedTypes,
    placed,
    selection,
    failures,
    coexistenceRejections,
    fairnessRejections,
    fallbackSpacingCount,
  });
  if (typeof options?.onReport === 'function') {
    options.onReport(report, selection);
  }

  return { hazards: placed, selection, report };
}

/**
 * Convenience wrapper returning only the placed hazard specs array.
 */
export function placeHazards(maze, options = {}) {
  return placeHazardsWithReport(maze, options).hazards;
}
