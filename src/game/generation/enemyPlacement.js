/**
 * Deterministic enemy archetype definitions and procedural placement engine
 * for THE ABYSS Android.
 *
 * Parity with `EnemyAgent.js`, `levelProgression.js`, and
 * `hidingSpotPlacement.js` rules:
 * - Excludes start/exit elevator pads and safe arrival buffer
 * - Excludes hiding spot cells, hazards, collectibles, and keycards
 * - Validates walkability & reachability via `exploreReachableCells`
 * - Uses an isolated deterministic PRNG stream so maze/item/hiding placement
 *   remains unaffected
 * - Generates connected multi-waypoint patrol loops (`patrolRoute`)
 */

import { createRng, shuffleWithRng } from '../../utils/rng';
import { CELL_TYPES } from './mazeConfig';
import { exploreReachableCells, findShortestPath } from './pathfinder';
import { sortCandidatesByPreference } from './placementPreferences';

export const ENEMY_TYPES = Object.freeze({
  WRAITH: 'wraith',
  PHANTOM: 'phantom',
  REVENANT: 'revenant',
});

export const ALL_ENEMY_TYPES = Object.freeze([
  ENEMY_TYPES.WRAITH,
  ENEMY_TYPES.PHANTOM,
  ENEMY_TYPES.REVENANT,
]);

const DEFAULT_ROSTER = Object.freeze([
  ENEMY_TYPES.WRAITH,
  ENEMY_TYPES.PHANTOM,
  ENEMY_TYPES.REVENANT,
]);

export const ENEMY_ARCHETYPES = Object.freeze({
  [ENEMY_TYPES.WRAITH]: Object.freeze({
    type: ENEMY_TYPES.WRAITH,
    label: 'Wraith',
    patrolSpeed: 2.2,
    investigateSpeed: 2.75,
    chaseSpeed: 4.05,
    turnSpeed: 6.2,
    radius: 0.5,
    visionRange: 10.5,
    visionFov: Math.PI * 0.65,
    closeProximityRange: 1.65,
    hearingWalkRange: 4.8,
    hearingSprintRange: 9.2,
    detectionDelay: 0.42,
    idleDuration: 1.6,
    searchDuration: 5.0,
    loseSightDuration: 3.8,
    attackRange: 1.85,
    verticalAttackReach: 1.35,
    attackDamage: 25,
    attackDuration: 0.78,
    attackHitDelay: 0.36,
    attackCooldown: 1.35,
  }),
  [ENEMY_TYPES.PHANTOM]: Object.freeze({
    type: ENEMY_TYPES.PHANTOM,
    label: 'Phantom',
    patrolSpeed: 2.55,
    investigateSpeed: 3.15,
    chaseSpeed: 4.55,
    turnSpeed: 7.2,
    radius: 0.48,
    visionRange: 12.5,
    visionFov: Math.PI * 0.72,
    closeProximityRange: 1.5,
    hearingWalkRange: 5.5,
    hearingSprintRange: 10.5,
    detectionDelay: 0.28,
    idleDuration: 1.2,
    searchDuration: 6.5,
    loseSightDuration: 4.5,
    attackRange: 1.9,
    verticalAttackReach: 1.4,
    attackDamage: 22,
    attackDuration: 0.72,
    attackHitDelay: 0.32,
    attackCooldown: 1.15,
  }),
  [ENEMY_TYPES.REVENANT]: Object.freeze({
    type: ENEMY_TYPES.REVENANT,
    label: 'Revenant',
    patrolSpeed: 1.85,
    investigateSpeed: 2.35,
    chaseSpeed: 3.65,
    turnSpeed: 4.8,
    radius: 0.64,
    visionRange: 9.5,
    visionFov: Math.PI * 0.58,
    closeProximityRange: 2.2,
    hearingWalkRange: 6.2,
    hearingSprintRange: 11.5,
    detectionDelay: 0.34,
    idleDuration: 2.0,
    searchDuration: 6.0,
    loseSightDuration: 5.2,
    attackRange: 2.15,
    verticalAttackReach: 1.55,
    attackDamage: 38,
    attackDuration: 0.92,
    attackHitDelay: 0.44,
    attackCooldown: 1.7,
  }),
});

export function normalizeEnemyType(type) {
  if (typeof type !== 'string') return ENEMY_TYPES.WRAITH;
  const trimmed = type.trim().toLowerCase();
  if (trimmed === ENEMY_TYPES.PHANTOM) return ENEMY_TYPES.PHANTOM;
  if (trimmed === ENEMY_TYPES.REVENANT) return ENEMY_TYPES.REVENANT;
  return ENEMY_TYPES.WRAITH;
}

export function isValidEnemyType(type) {
  return (
    type === ENEMY_TYPES.WRAITH ||
    type === ENEMY_TYPES.PHANTOM ||
    type === ENEMY_TYPES.REVENANT
  );
}

/**
 * Resolves level-scaled archetype configuration while preserving explicit overrides.
 */
export function getEnemyArchetypeConfig(type, level = 1, overrideConfig = null) {
  const normType = normalizeEnemyType(type);
  const base = ENEMY_ARCHETYPES[normType] || ENEMY_ARCHETYPES[ENEMY_TYPES.WRAITH];
  const safeLevel = Number.isFinite(level) ? Math.max(1, Math.floor(level)) : 1;
  const levelTier = Math.min(20, safeLevel - 1);

  const speedScale = 1 + Math.min(0.24, levelTier * 0.012);
  const visionScale = 1 + Math.min(0.22, levelTier * 0.011);
  const detectionScale = Math.max(0.68, 1 - levelTier * 0.014);

  const scaled = {
    ...base,
    patrolSpeed: Number((base.patrolSpeed * speedScale).toFixed(3)),
    investigateSpeed: Number((base.investigateSpeed * speedScale).toFixed(3)),
    chaseSpeed: Number((base.chaseSpeed * speedScale).toFixed(3)),
    visionRange: Number((base.visionRange * visionScale).toFixed(2)),
    detectionDelay: Number((base.detectionDelay * detectionScale).toFixed(3)),
  };

  if (overrideConfig && typeof overrideConfig === 'object') {
    const specific =
      overrideConfig.archetypeOverrides?.[normType] ||
      overrideConfig[normType] ||
      null;
    if (specific && typeof specific === 'object') {
      Object.assign(scaled, specific);
    }
    const directKeys = Object.keys(base);
    for (let i = 0; i < directKeys.length; i += 1) {
      const k = directKeys[i];
      if (
        k !== 'type' &&
        k !== 'label' &&
        Number.isFinite(overrideConfig[k])
      ) {
        scaled[k] = overrideConfig[k];
      }
    }
  }

  return scaled;
}

const ORTHOGONAL_STEPS = [
  [-1, 0],
  [1, 0],
  [0, -1],
  [0, 1],
];

/**
 * Resolves the primary opening corridor direction from the maze start elevator.
 */
export function getStartCorridorDirection(maze) {
  if (!maze?.grid || !maze?.start) return null;
  const { row, col } = maze.start;
  const g = maze.grid;
  if (g?.[row]?.[col + 1] === CELL_TYPES.PATH) {
    return { dRow: 0, dCol: 1, direction: 'east', yaw: -Math.PI / 2 };
  }
  if (g?.[row + 1]?.[col] === CELL_TYPES.PATH) {
    return { dRow: 1, dCol: 0, direction: 'south', yaw: Math.PI };
  }
  if (g?.[row - 1]?.[col] === CELL_TYPES.PATH) {
    return { dRow: -1, dCol: 0, direction: 'north', yaw: 0 };
  }
  if (g?.[row]?.[col - 1] === CELL_TYPES.PATH) {
    return { dRow: 0, dCol: -1, direction: 'west', yaw: Math.PI / 2 };
  }
  return null;
}

/**
 * Checks 2D grid line-of-sight between two cells using Bresenham raycasting.
 */
export function checkGridLineOfSight(fromCell, toCell, grid) {
  if (!grid || !fromCell || !toCell) return false;
  let r0 = fromCell.row;
  let c0 = fromCell.col;
  const r1 = toCell.row;
  const c1 = toCell.col;
  const dR = Math.abs(r1 - r0);
  const dC = Math.abs(c1 - c0);
  const sR = r0 < r1 ? 1 : -1;
  const sC = c0 < c1 ? 1 : -1;
  let err = dC - dR;

  while (true) {
    if (grid[r0]?.[c0] !== CELL_TYPES.PATH) {
      return false;
    }
    if (r0 === r1 && c0 === c1) {
      return true;
    }
    const e2 = 2 * err;
    if (e2 > -dR) {
      err -= dR;
      c0 += sC;
    }
    if (e2 < dC) {
      err += dC;
      r0 += sR;
    }
  }
}

/**
 * Builds player spawn safety exclusion zones:
 * start vicinity (Manhattan <= 2), opening elevator doorway, forward view corridor,
 * and unobstructed grid line-of-sight from start.
 */
export function buildStartSafetyExclusionZones(maze) {
  const startExclusions = new Set();
  const forwardViewExclusions = new Set();
  const lineOfSightExclusions = new Set();

  if (!maze?.grid || !maze?.start) {
    return {
      allSafetyExclusions: new Set(),
      startExclusions,
      forwardViewExclusions,
      lineOfSightExclusions,
      startDirection: null,
      doorwayCell: null,
    };
  }

  const { row: sR, col: sC } = maze.start;
  const grid = maze.grid;
  const rows = grid.length;
  const cols = grid[0]?.length || 0;

  for (let r = Math.max(0, sR - 2); r <= Math.min(rows - 1, sR + 2); r += 1) {
    for (let c = Math.max(0, sC - 2); c <= Math.min(cols - 1, sC + 2); c += 1) {
      if (Math.abs(r - sR) + Math.abs(c - sC) <= 2) {
        startExclusions.add(`${r},${c}`);
      }
    }
  }

  const startDir = getStartCorridorDirection(maze);
  let doorwayCell = null;
  if (startDir) {
    const { dRow, dCol } = startDir;
    doorwayCell = { row: sR + dRow, col: sC + dCol };
    startExclusions.add(`${doorwayCell.row},${doorwayCell.col}`);

    let step = 1;
    while (true) {
      const cr = sR + step * dRow;
      const cc = sC + step * dCol;
      if (
        cr < 0 ||
        cr >= rows ||
        cc < 0 ||
        cc >= cols ||
        grid[cr]?.[cc] !== CELL_TYPES.PATH
      ) {
        break;
      }
      forwardViewExclusions.add(`${cr},${cc}`);

      if (step <= 3) {
        const latR1 = cr + dCol;
        const latC1 = cc + dRow;
        if (grid[latR1]?.[latC1] === CELL_TYPES.PATH) {
          forwardViewExclusions.add(`${latR1},${latC1}`);
        }
        const latR2 = cr - dCol;
        const latC2 = cc - dRow;
        if (grid[latR2]?.[latC2] === CELL_TYPES.PATH) {
          forwardViewExclusions.add(`${latR2},${latC2}`);
        }
      }
      step += 1;
    }
  }

  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1) {
      if (
        grid[r]?.[c] === CELL_TYPES.PATH &&
        !startExclusions.has(`${r},${c}`)
      ) {
        if (checkGridLineOfSight(maze.start, { row: r, col: c }, grid)) {
          lineOfSightExclusions.add(`${r},${c}`);
        }
      }
    }
  }

  const allSafetyExclusions = new Set([
    ...startExclusions,
    ...forwardViewExclusions,
    ...lineOfSightExclusions,
  ]);

  return {
    allSafetyExclusions,
    startExclusions,
    forwardViewExclusions,
    lineOfSightExclusions,
    startDirection: startDir,
    doorwayCell,
  };
}

function buildPatrolRouteForSpawn(maze, spawnCell, rng, candidatePool) {
  if (!maze?.grid || !spawnCell) {
    return spawnCell ? [{ row: spawnCell.row, col: spawnCell.col }] : [];
  }
  const grid = maze.grid;
  const rows = grid.length;
  const cols = grid[0]?.length || 0;
  const route = [{ row: spawnCell.row, col: spawnCell.col }];
  const routeKeys = new Set([`${spawnCell.row},${spawnCell.col}`]);

  const nearbyWaypoints = [];
  for (let i = 0; i < candidatePool.length; i += 1) {
    const c = candidatePool[i];
    if (!c) continue;
    const manhattan =
      Math.abs(c.row - spawnCell.row) + Math.abs(c.col - spawnCell.col);
    if (manhattan >= 3 && manhattan <= 10) {
      nearbyWaypoints.push(c);
    }
  }

  const ordered =
    nearbyWaypoints.length > 0 ? shuffleWithRng(nearbyWaypoints, rng) : [];
  for (let i = 0; i < ordered.length && route.length < 4; i += 1) {
    const wp = ordered[i];
    const key = `${wp.row},${wp.col}`;
    if (routeKeys.has(key)) continue;
    const prev = route[route.length - 1];
    const pathRes = findShortestPath(grid, prev, wp);
    if (pathRes.found) {
      route.push({ row: wp.row, col: wp.col });
      routeKeys.add(key);
    }
  }

  if (route.length === 1) {
    for (let d = 0; d < ORTHOGONAL_STEPS.length; d += 1) {
      const nr = spawnCell.row + ORTHOGONAL_STEPS[d][0];
      const nc = spawnCell.col + ORTHOGONAL_STEPS[d][1];
      if (
        nr >= 0 &&
        nr < rows &&
        nc >= 0 &&
        nc < cols &&
        grid[nr][nc] === CELL_TYPES.PATH
      ) {
        route.push({ row: nr, col: nc });
        break;
      }
    }
  }

  return route;
}

function collectEntityExclusionKeys(maze, options = {}) {
  const blocked = new Set();
  const addCoord = (c) => {
    if (c && Number.isInteger(c.row) && Number.isInteger(c.col)) {
      blocked.add(`${c.row},${c.col}`);
    }
  };

  addCoord(maze?.start);
  addCoord(maze?.exit);

  const hidingSpots = Array.isArray(options.hidingSpots)
    ? options.hidingSpots
    : Array.isArray(maze?.hidingSpots)
      ? maze.hidingSpots
      : [];
  for (let i = 0; i < hidingSpots.length; i += 1) {
    addCoord(hidingSpots[i]);
  }

  const hazards = Array.isArray(options.hazards)
    ? options.hazards
    : Array.isArray(maze?.hazards)
      ? maze.hazards
      : [];
  for (let i = 0; i < hazards.length; i += 1) {
    addCoord(hazards[i]);
  }

  const keycards = Array.isArray(options.keycards)
    ? options.keycards
    : Array.isArray(maze?.keycards)
      ? maze.keycards
      : [];
  for (let i = 0; i < keycards.length; i += 1) {
    addCoord(keycards[i]);
  }

  const items = Array.isArray(options.collectibles?.items)
    ? options.collectibles.items
    : Array.isArray(options.collectibles)
      ? options.collectibles
      : Array.isArray(maze?.collectibles?.items)
        ? maze.collectibles.items
        : [];
  for (let i = 0; i < items.length; i += 1) {
    addCoord(items[i]);
  }

  return blocked;
}

function createSpawnRecord(rawSpec, id, level, maze, rng, routePool) {
  const type = normalizeEnemyType(rawSpec?.type || rawSpec?.archetype);
  const spawnCell = rawSpec?.spawnCell
    ? { row: rawSpec.spawnCell.row, col: rawSpec.spawnCell.col }
    : Number.isInteger(rawSpec?.row) && Number.isInteger(rawSpec?.col)
      ? { row: rawSpec.row, col: rawSpec.col }
      : { row: maze.exit?.row ?? 1, col: maze.exit?.col ?? 1 };
  const patrolRoute =
    Array.isArray(rawSpec?.patrolRoute) && rawSpec.patrolRoute.length > 0
      ? rawSpec.patrolRoute.map((c) => ({ row: c.row, col: c.col }))
      : buildPatrolRouteForSpawn(maze, spawnCell, rng, routePool);
  const yaw = Number.isFinite(rawSpec?.yaw)
    ? rawSpec.yaw
    : rng
      ? (Math.floor(rng() * 4) * Math.PI) / 2
      : 0;

  return {
    id,
    type,
    archetype: type,
    row: spawnCell.row,
    col: spawnCell.col,
    spawnCell,
    patrolRoute,
    yaw,
    level,
    isManual: Boolean(rawSpec?.isManual || rawSpec?.placementOrigin === 'manual'),
    placementOrigin:
      rawSpec?.placementOrigin || (rawSpec?.isManual ? 'manual' : 'automatic'),
    manualId: rawSpec?.manualId || null,
    placementPreference: rawSpec?.placementPreference || 'auto',
    ...(rawSpec?.config && typeof rawSpec.config === 'object'
      ? { config: { ...rawSpec.config } }
      : {}),
  };
}

/**
 * Deterministically places enemy spawn records across walkable maze cells
 * avoiding player spawn safety & forward LOS zones, exit zone, hiding spots,
 * hazards, keycards, collectibles, and cross-category reserved manual cells.
 */
export function placeEnemiesWithReport(maze, options = {}) {
  const safeOptions = options && typeof options === 'object' ? options : {};
  const level = Number.isFinite(maze?.level)
    ? maze.level
    : Number.isFinite(safeOptions.level)
      ? safeOptions.level
      : 1;
  const seed = safeOptions.seed ?? maze?.seed ?? 1;
  const placementSeed = `enemy-placement:level:${level}:seed:${seed}`;
  const rng = createRng(placementSeed);

  if (!maze?.grid || !Array.isArray(maze.grid) || maze.grid.length < 3 || !maze?.start) {
    return {
      enemies: [],
      report: {
        level,
        seed,
        placementSeed,
        requestedCount: 0,
        placedCount: 0,
        missingCount: 0,
        requestedTotal: 0,
        placedTotal: 0,
        missingTotal: 0,
        candidateCellCount: 0,
        requestedByType: {},
        placedByType: {},
        missingByType: {},
        preferences: {},
        fullySatisfied: false,
        failures: [{ reason: 'invalid_maze_structure' }],
      },
    };
  }

  const grid = maze.grid;
  const rows = grid.length;
  const cols = grid[0]?.length || 0;
  const reachInfo = exploreReachableCells(grid, maze.start);
  const distances = reachInfo?.distances || new Map();
  if (!reachInfo?.valid || distances.size < 2) {
    return {
      enemies: [],
      report: {
        level,
        seed,
        placementSeed,
        requestedCount: 0,
        placedCount: 0,
        missingCount: 0,
        requestedTotal: 0,
        placedTotal: 0,
        missingTotal: 0,
        candidateCellCount: 0,
        requestedByType: {},
        placedByType: {},
        missingByType: {},
        preferences: {},
        fullySatisfied: false,
        failures: [{ reason: 'insufficient_reachable_cells' }],
      },
    };
  }

  const hasExplicitCount =
    Number.isInteger(safeOptions.count) && safeOptions.count >= 0;
  const hasExplicitArchetypes =
    Array.isArray(safeOptions.archetypes) && safeOptions.archetypes.length > 0;
  const allocation =
    !hasExplicitCount && !hasExplicitArchetypes
      ? safeOptions.enemyAllocation || null
      : null;

  let roster;
  if (
    Array.isArray(allocation?.roster) &&
    (allocation.roster.length > 0 ||
      allocation.targetCount === 0 ||
      safeOptions.enemyConfig?.allowEmpty)
  ) {
    roster = allocation.roster.map(normalizeEnemyType);
  } else if (Array.isArray(safeOptions.roster)) {
    roster = safeOptions.roster.map(normalizeEnemyType);
  } else if (hasExplicitArchetypes) {
    roster = safeOptions.archetypes.map(normalizeEnemyType);
  } else if (hasExplicitCount) {
    roster = Array.from(
      { length: safeOptions.count },
      (_, idx) => DEFAULT_ROSTER[idx % DEFAULT_ROSTER.length]
    );
  } else if (safeOptions.enemyConfig?.allowEmpty) {
    roster = [];
  } else {
    roster = [...DEFAULT_ROSTER];
  }

  const explicitPlacements = Array.isArray(safeOptions.placements)
    ? safeOptions.placements
    : [];

  if (roster.length === 0 && explicitPlacements.length === 0) {
    return {
      enemies: [],
      report: {
        level,
        seed,
        placementSeed,
        requestedCount: 0,
        placedCount: 0,
        missingCount: 0,
        requestedTotal: 0,
        placedTotal: 0,
        missingTotal: 0,
        candidateCellCount: 0,
        requestedByType: {},
        placedByType: {
          [ENEMY_TYPES.WRAITH]: 0,
          [ENEMY_TYPES.PHANTOM]: 0,
          [ENEMY_TYPES.REVENANT]: 0,
        },
        missingByType: {},
        preferences: {},
        fullySatisfied: true,
        failures: [],
      },
    };
  }

  const safety = buildStartSafetyExclusionZones(maze);
  const blockedEntityKeys = collectEntityExclusionKeys(maze, safeOptions);
  const minDistanceFromStart = Number.isFinite(safeOptions.minDistanceFromStart)
    ? Math.max(1, safeOptions.minDistanceFromStart)
    : Math.max(4, Math.min(8, Math.floor((rows + cols) * 0.25)));
  const minEnemySeparation = Number.isFinite(safeOptions.minEnemySeparation)
    ? Math.max(1, safeOptions.minEnemySeparation)
    : 3;

  const allReachableWalkable = [];
  const primaryCandidates = [];
  const safeCandidates = [];
  const preferenceCandidatePool = [];

  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1) {
      if (grid[r][c] !== CELL_TYPES.PATH) continue;
      const key = `${r},${c}`;
      const dist = distances.get(key);
      if (!Number.isFinite(dist)) continue;
      allReachableWalkable.push({ key, row: r, col: c, dist });
      if (dist < 3) continue;
      if (safety.allSafetyExclusions.has(key)) continue;
      if (blockedEntityKeys.has(key)) continue;

      const cand = { key, row: r, col: c, dist };
      preferenceCandidatePool.push(cand);

      const exitDist =
        maze.exit && Number.isInteger(maze.exit.row)
          ? Math.abs(r - maze.exit.row) + Math.abs(c - maze.exit.col)
          : 99;
      if (dist >= minDistanceFromStart && exitDist >= 2) {
        primaryCandidates.push(cand);
      } else {
        safeCandidates.push(cand);
      }
    }
  }

  primaryCandidates.sort((a, b) => b.dist - a.dist || a.row - b.row || a.col - b.col);
  safeCandidates.sort((a, b) => b.dist - a.dist || a.row - b.row || a.col - b.col);
  preferenceCandidatePool.sort(
    (a, b) => b.dist - a.dist || a.row - b.row || a.col - b.col
  );

  const orderedPrimary = shuffleWithRng(primaryCandidates, rng);
  const orderedSafe = shuffleWithRng(safeCandidates, rng);
  const routePool = allReachableWalkable;

  const placedEnemies = [];
  const chosenCells = [];
  const placedKeys = new Set();
  const typeCounters = {
    [ENEMY_TYPES.WRAITH]: 0,
    [ENEMY_TYPES.PHANTOM]: 0,
    [ENEMY_TYPES.REVENANT]: 0,
  };
  const requestedByType = {};
  for (let i = 0; i < roster.length; i += 1) {
    requestedByType[roster[i]] = (requestedByType[roster[i]] || 0) + 1;
  }

  const allowFallback = Boolean(safeOptions.allowFallback);
  const preferenceStats = {};
  const failures = [];
  const explicitZeroTypes = new Set();
  const perArchQty =
    safeOptions.enemyConfig?.perArchetypeQuantities ||
    allocation?.perArchetypeQuantities ||
    {};
  for (const [arch, qty] of Object.entries(perArchQty)) {
    if (qty === 0) explicitZeroTypes.add(arch);
  }

  const startKey = `${maze.start.row},${maze.start.col}`;
  const exitKey = maze.exit ? `${maze.exit.row},${maze.exit.col}` : null;
  let totalRequestedCount = roster.length;

  // 1. Place explicit manual placements first with full safety & diagnostic reporting
  for (let i = 0; i < explicitPlacements.length; i += 1) {
    const req = explicitPlacements[i];
    const normType =
      req?.type && isValidEnemyType(req.type.trim?.().toLowerCase?.() || req.type)
        ? normalizeEnemyType(req.type)
        : req?.archetype && isValidEnemyType(req.archetype.trim?.().toLowerCase?.() || req.archetype)
          ? normalizeEnemyType(req.archetype)
          : null;
    const reqRow = req?.spawnCell?.row ?? req?.row;
    const reqCol = req?.spawnCell?.col ?? req?.col;

    if (!req || !normType || !Number.isInteger(reqRow) || !Number.isInteger(reqCol)) {
      failures.push({
        type: req?.type || req?.archetype || null,
        archetype: req?.type || req?.archetype || null,
        row: reqRow,
        col: reqCol,
        manualId: req?.id || null,
        isManual: true,
        placementOrigin: 'manual',
        stage: 'manual_validation',
        reason: 'invalid_manual_coordinates',
        instanceIndex: i,
      });
      continue;
    }

    if (explicitZeroTypes.has(normType) || safeOptions.count === 0) {
      failures.push({
        type: normType,
        archetype: normType,
        row: reqRow,
        col: reqCol,
        manualId: req.id || null,
        isManual: true,
        placementOrigin: 'manual',
        stage: 'manual_validation',
        reason: 'quantity_zero_conflict',
        instanceIndex: i,
      });
      continue;
    }

    const key = `${reqRow},${reqCol}`;
    if (reqRow < 0 || reqRow >= rows || reqCol < 0 || reqCol >= cols) {
      failures.push({
        type: normType,
        archetype: normType,
        row: reqRow,
        col: reqCol,
        manualId: req.id || null,
        isManual: true,
        placementOrigin: 'manual',
        stage: 'manual_validation',
        reason: 'out_of_bounds',
        instanceIndex: i,
      });
      continue;
    }

    if (key === startKey || key === exitKey) {
      failures.push({
        type: normType,
        archetype: normType,
        row: reqRow,
        col: reqCol,
        manualId: req.id || null,
        isManual: true,
        placementOrigin: 'manual',
        stage: 'manual_validation',
        reason: 'start_or_exit_cell',
        instanceIndex: i,
      });
      continue;
    }

    if (grid[reqRow]?.[reqCol] !== CELL_TYPES.PATH) {
      failures.push({
        type: normType,
        archetype: normType,
        row: reqRow,
        col: reqCol,
        manualId: req.id || null,
        isManual: true,
        placementOrigin: 'manual',
        stage: 'manual_validation',
        reason: 'wall_cell',
        instanceIndex: i,
      });
      continue;
    }

    const manhattanFromStart =
      Math.abs(reqRow - maze.start.row) + Math.abs(reqCol - maze.start.col);
    if (manhattanFromStart < 3 || safety.allSafetyExclusions.has(key)) {
      failures.push({
        type: normType,
        archetype: normType,
        row: reqRow,
        col: reqCol,
        manualId: req.id || null,
        isManual: true,
        placementOrigin: 'manual',
        stage: 'manual_validation',
        reason: 'start_safety_clearance',
        instanceIndex: i,
      });
      continue;
    }

    if (placedKeys.has(key)) {
      failures.push({
        type: normType,
        archetype: normType,
        row: reqRow,
        col: reqCol,
        manualId: req.id || null,
        isManual: true,
        placementOrigin: 'manual',
        stage: 'manual_validation',
        reason: 'duplicate_manual_coordinate',
        instanceIndex: i,
      });
      continue;
    }

    if (blockedEntityKeys.has(key)) {
      failures.push({
        type: normType,
        archetype: normType,
        row: reqRow,
        col: reqCol,
        manualId: req.id || null,
        isManual: true,
        placementOrigin: 'manual',
        stage: 'manual_validation',
        reason: 'entity_collision',
        instanceIndex: i,
      });
      continue;
    }

    placedKeys.add(key);
    typeCounters[normType] = (typeCounters[normType] || 0) + 1;
    const id = `${normType}-${typeCounters[normType]}`;
    const manualPref =
      req.placementPreference ||
      safeOptions.placementPreferences?.[normType] ||
      'manual';

    const record = createSpawnRecord(
      {
        ...req,
        type: normType,
        row: reqRow,
        col: reqCol,
        isManual: true,
        placementOrigin: 'manual',
        manualId: req.id || null,
        placementPreference: manualPref,
      },
      id,
      level,
      maze,
      rng,
      routePool
    );
    placedEnemies.push(record);
    chosenCells.push({ row: reqRow, col: reqCol });

    const removeIdx = roster.indexOf(normType);
    if (removeIdx !== -1) {
      roster.splice(removeIdx, 1);
    } else {
      requestedByType[normType] = (requestedByType[normType] || 0) + 1;
      totalRequestedCount += 1;
    }

    if (!preferenceStats[normType]) {
      preferenceStats[normType] = {
        preference: manualPref,
        requested: requestedByType[normType] || 0,
        achievedCount: 0,
        fallbackCount: 0,
        failedCount: 0,
      };
    } else {
      preferenceStats[normType].requested = requestedByType[normType] || 0;
    }
    preferenceStats[normType].achievedCount += 1;
  }

  // 2. Defer reservedManualCells until AFTER manual enemy placement so manual
  //    coordinates reserved by later categories remain blocked for auto spawning.
  if (safeOptions.reservedManualCells) {
    const reserved =
      safeOptions.reservedManualCells instanceof Set
        ? Array.from(safeOptions.reservedManualCells)
        : Array.isArray(safeOptions.reservedManualCells)
          ? safeOptions.reservedManualCells
          : [];
    for (let i = 0; i < reserved.length; i += 1) {
      const entry = reserved[i];
      if (typeof entry === 'string') placedKeys.add(entry);
      else if (entry && Number.isInteger(entry.row) && Number.isInteger(entry.col)) {
        placedKeys.add(`${entry.row},${entry.col}`);
      }
    }
  }

  const isCellTooCloseToPlaced = (r, c, sep) => {
    for (let i = 0; i < chosenCells.length; i += 1) {
      const other = chosenCells[i];
      if (Math.abs(r - other.row) + Math.abs(c - other.col) < sep) return true;
    }
    return false;
  };

  const pickCellForAuto = () => {
    for (let pass = 0; pass < 3; pass += 1) {
      const pool = pass < 2 ? orderedPrimary : orderedSafe;
      const sep = pass === 0 ? minEnemySeparation : 1;
      for (let i = 0; i < pool.length; i += 1) {
        const cand = pool[i];
        if (placedKeys.has(cand.key)) continue;
        if (isCellTooCloseToPlaced(cand.row, cand.col, sep)) continue;
        return cand;
      }
    }
    return null;
  };

  // 3. Automatic placement for remaining roster slots
  for (let i = 0; i < roster.length; i += 1) {
    const type = normalizeEnemyType(roster[i]);
    const pref =
      safeOptions.placementPreferences?.[type] ||
      safeOptions.placementPreference ||
      'auto';

    if (!preferenceStats[type]) {
      preferenceStats[type] = {
        preference: pref,
        requested: requestedByType[type] || 0,
        achievedCount: 0,
        fallbackCount: 0,
        failedCount: 0,
      };
    }

    let chosen = null;
    let usedFallback = false;

    if (pref === 'auto') {
      chosen = pickCellForAuto();
      if (!chosen) {
        preferenceStats[type].failedCount += 1;
        failures.push({
          type,
          archetype: type,
          isManual: false,
          placementOrigin: 'automatic',
          stage: 'candidate_allocation',
          reason: 'insufficient_valid_cells',
          instanceIndex: i,
        });
        continue;
      }
    } else {
      const basePool =
        pref === 'far_start' && primaryCandidates.length > 0
          ? primaryCandidates
          : preferenceCandidatePool;
      const availablePool = basePool.filter((c) => !placedKeys.has(c.key));
      const prefRes = sortCandidatesByPreference(availablePool, pref, {
        grid,
        rows,
        cols,
        start: maze.start,
        exit: maze.exit,
        maxDistance: reachInfo.maxDistance,
        placedInstances: placedEnemies.filter((e) => e.type === type),
        allEntities: placedEnemies,
        allowFallback,
      });

      const candidates = prefRes.sortedCandidates;
      const preferSeparated =
        pref !== 'clustered'
          ? candidates.find(
              (c) => !isCellTooCloseToPlaced(c.row, c.col, minEnemySeparation)
            )
          : null;
      chosen = preferSeparated || candidates[0] || null;
      const chosenIdx = chosen ? candidates.indexOf(chosen) : -1;
      usedFallback = Boolean(
        prefRes.fallbackUsed ||
          prefRes.preferredCount === 0 ||
          chosenIdx >= prefRes.preferredCount
      );

      if (!chosen) {
        preferenceStats[type].failedCount += 1;
        failures.push({
          type,
          archetype: type,
          isManual: false,
          placementOrigin: 'automatic',
          stage: 'preference_placement',
          reason:
            prefRes.reason ||
            (availablePool.length === 0
              ? 'insufficient_valid_cells'
              : `strict_preference_${pref}_unavailable`),
          instanceIndex: i,
        });
        continue;
      }
    }

    placedKeys.add(chosen.key);
    typeCounters[type] = (typeCounters[type] || 0) + 1;
    if (usedFallback) {
      preferenceStats[type].fallbackCount += 1;
    } else {
      preferenceStats[type].achievedCount += 1;
    }

    const id = `${type}-${typeCounters[type]}`;
    const record = createSpawnRecord(
      {
        type,
        row: chosen.row,
        col: chosen.col,
        isManual: false,
        placementOrigin: 'automatic',
        manualId: null,
        placementPreference: pref,
      },
      id,
      level,
      maze,
      rng,
      routePool
    );
    placedEnemies.push(record);
    chosenCells.push({ row: chosen.row, col: chosen.col });
  }

  const preferences = {};
  for (const [type, stat] of Object.entries(preferenceStats)) {
    const req = stat.requested || 0;
    const plc = typeCounters[type] || 0;
    preferences[type] = {
      ...stat,
      fallbackUsed: stat.fallbackCount > 0,
      achieved:
        req === 0
          ? true
          : stat.preference === 'auto'
            ? plc > 0
            : stat.failedCount === 0 && stat.fallbackCount === 0 && plc === req,
    };
  }

  const missingByType = {};
  for (const [type, req] of Object.entries(requestedByType)) {
    const plc = typeCounters[type] || 0;
    if (req > plc) {
      missingByType[type] = req - plc;
    }
  }

  const placedTotal = placedEnemies.length;
  const missingTotal = Math.max(0, totalRequestedCount - placedTotal);

  return {
    enemies: placedEnemies,
    report: {
      level,
      seed,
      placementSeed,
      requestedCount: totalRequestedCount,
      placedCount: placedTotal,
      missingCount: missingTotal,
      shortfallCount: missingTotal,
      hadShortfall: missingTotal > 0,
      requestedTotal: totalRequestedCount,
      placedTotal,
      missingTotal,
      candidateCellCount: preferenceCandidatePool.length,
      safetyExclusionCount: safety.allSafetyExclusions.size,
      requestedByType,
      placedByType: typeCounters,
      missingByType,
      preferences,
      fullySatisfied: missingTotal === 0 && failures.length === 0,
      failures,
    },
  };
}

export function placeEnemies(maze, options = {}) {
  return placeEnemiesWithReport(maze, options).enemies;
}

