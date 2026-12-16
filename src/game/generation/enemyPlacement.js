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

function buildPatrolRouteForSpawn(maze, spawnCell, rng, candidatePool) {
  if (!maze?.grid || !spawnCell) {
    return spawnCell ? [{ row: spawnCell.row, col: spawnCell.col }] : [];
  }
  const grid = maze.grid;
  const rows = grid.length;
  const cols = grid[0]?.length || 0;
  const route = [{ row: spawnCell.row, col: spawnCell.col }];
  const routeKeys = new Set([`${spawnCell.row},${spawnCell.col}`]);

  // Prefer cells 3..8 tiles away so patrols sweep corridors naturally
  const nearbyWaypoints = [];
  for (let i = 0; i < candidatePool.length; i += 1) {
    const c = candidatePool[i];
    if (!c) continue;
    const manhattan = Math.abs(c.row - spawnCell.row) + Math.abs(c.col - spawnCell.col);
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

function collectBlockedKeys(maze, options = {}) {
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

  if (options.reservedManualCells) {
    const manual =
      options.reservedManualCells instanceof Set
        ? Array.from(options.reservedManualCells)
        : Array.isArray(options.reservedManualCells)
          ? options.reservedManualCells
          : [];
    for (let i = 0; i < manual.length; i += 1) {
      const entry = manual[i];
      if (typeof entry === 'string') blocked.add(entry);
      else addCoord(entry);
    }
  }

  return blocked;
}

function createSpawnRecord(rawSpec, index, level, maze, rng, routePool) {
  const type = normalizeEnemyType(rawSpec?.type || rawSpec?.archetype);
  const spawnCell = rawSpec?.spawnCell
    ? { row: rawSpec.spawnCell.row, col: rawSpec.spawnCell.col }
    : Number.isInteger(rawSpec?.row) && Number.isInteger(rawSpec?.col)
      ? { row: rawSpec.row, col: rawSpec.col }
      : { row: maze.exit?.row ?? 1, col: maze.exit?.col ?? 1 };
  const id =
    typeof rawSpec?.id === 'string' && rawSpec.id.trim().length > 0
      ? rawSpec.id.trim()
      : `${type}-${index + 1}`;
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
      rawSpec?.placementOrigin ||
      (rawSpec?.isManual ? 'manual' : 'automatic'),
    manualId: rawSpec?.manualId || null,
    placementPreference: rawSpec?.placementPreference || 'auto',
    ...(rawSpec?.config && typeof rawSpec.config === 'object'
      ? { config: { ...rawSpec.config } }
      : {}),
  };
}

/**
 * Deterministically places enemy spawn records across walkable maze cells
 * avoiding the starting lift pad, exit zone, hiding spots, hazards, and items.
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

  const emptyReport = {
    level,
    seed,
    placementSeed,
    requestedTotal: 0,
    placedTotal: 0,
    missingTotal: 0,
    requestedByType: {},
    placedByType: {},
    missingByType: {},
    fullySatisfied: true,
    failures: [],
  };

  if (!maze?.grid || !Array.isArray(maze.grid) || maze.grid.length < 3) {
    return {
      enemies: [],
      report: {
        ...emptyReport,
        failures: ['Invalid maze grid for enemy placement.'],
      },
    };
  }

  const grid = maze.grid;
  const rows = grid.length;
  const cols = grid[0].length;
  const reachInfo = exploreReachableCells(grid, maze.start || { row: 1, col: 1 });
  const distances = reachInfo?.distances || new Map();

  const blockedKeys = collectBlockedKeys(maze, safeOptions);
  const minDistanceFromStart = Number.isFinite(safeOptions.minDistanceFromStart)
    ? Math.max(1, safeOptions.minDistanceFromStart)
    : Math.max(4, Math.min(8, Math.floor((rows + cols) * 0.25)));
  const minEnemySeparation = Number.isFinite(safeOptions.minEnemySeparation)
    ? Math.max(1, safeOptions.minEnemySeparation)
    : 3;

  const manualPlacements = Array.isArray(safeOptions.placements)
    ? safeOptions.placements
    : [];
  const requestedRoster = Array.isArray(safeOptions.enemyAllocation?.roster)
    ? [...safeOptions.enemyAllocation.roster]
    : Array.isArray(safeOptions.roster)
      ? [...safeOptions.roster]
      : [];

  const allReachableWalkable = [];
  const primaryCandidates = [];
  const fallbackCandidates = [];

  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1) {
      if (grid[r][c] !== CELL_TYPES.PATH) continue;
      const key = `${r},${c}`;
      const dist = distances.get(key);
      if (!Number.isFinite(dist)) continue;
      allReachableWalkable.push({ row: r, col: c, dist });
      if (blockedKeys.has(key)) continue;

      const exitDist =
        maze.exit && Number.isInteger(maze.exit.row)
          ? Math.abs(r - maze.exit.row) + Math.abs(c - maze.exit.col)
          : 99;
      if (dist >= minDistanceFromStart && exitDist >= 2) {
        primaryCandidates.push({ row: r, col: c, dist });
      } else if (dist >= 3) {
        fallbackCandidates.push({ row: r, col: c, dist });
      }
    }
  }

  const orderedPrimary = shuffleWithRng(primaryCandidates, rng);
  const orderedFallback = shuffleWithRng(fallbackCandidates, rng);
  const routePool = allReachableWalkable;

  const placedEnemies = [];
  const chosenCells = [];
  const placedKeys = new Set();
  const requestedByType = {};
  const placedByType = {};
  const missingByType = {};
  const failures = [];

  const isCellTooCloseToPlaced = (r, c, sep) => {
    for (let i = 0; i < chosenCells.length; i += 1) {
      const other = chosenCells[i];
      const d = Math.abs(r - other.row) + Math.abs(c - other.col);
      if (d < sep) return true;
    }
    return false;
  };

  // Place manual enemies first
  for (let i = 0; i < manualPlacements.length; i += 1) {
    const raw = manualPlacements[i];
    if (!raw) continue;
    const type = normalizeEnemyType(raw.type || raw.archetype);
    requestedByType[type] = (requestedByType[type] || 0) + 1;
    const r = raw.spawnCell?.row ?? raw.row;
    const c = raw.spawnCell?.col ?? raw.col;
    if (
      !Number.isInteger(r) ||
      !Number.isInteger(c) ||
      r < 0 ||
      r >= rows ||
      c < 0 ||
      c >= cols ||
      grid[r][c] !== CELL_TYPES.PATH
    ) {
      missingByType[type] = (missingByType[type] || 0) + 1;
      failures.push(`Manual enemy placement (${r},${c}) is not walkable.`);
      continue;
    }
    const record = createSpawnRecord(
      { ...raw, isManual: true, placementOrigin: 'manual' },
      placedEnemies.length,
      level,
      maze,
      rng,
      routePool
    );
    placedEnemies.push(record);
    chosenCells.push({ row: r, col: c });
    placedKeys.add(`${r},${c}`);
    placedByType[type] = (placedByType[type] || 0) + 1;
  }

  const pickCellForAuto = () => {
    for (let pass = 0; pass < 3; pass += 1) {
      const pool = pass < 2 ? orderedPrimary : orderedFallback;
      const sep = pass === 0 ? minEnemySeparation : 1;
      for (let i = 0; i < pool.length; i += 1) {
        const cand = pool[i];
        const key = `${cand.row},${cand.col}`;
        if (placedKeys.has(key)) continue;
        if (isCellTooCloseToPlaced(cand.row, cand.col, sep)) continue;
        return cand;
      }
    }
    return null;
  };

  for (let i = 0; i < requestedRoster.length; i += 1) {
    const type = normalizeEnemyType(requestedRoster[i]);
    requestedByType[type] = (requestedByType[type] || 0) + 1;

    const chosen = pickCellForAuto();
    if (!chosen) {
      missingByType[type] = (missingByType[type] || 0) + 1;
      failures.push(`Insufficient walkable corridor capacity for ${type} #${i + 1}.`);
      continue;
    }

    const record = createSpawnRecord(
      { type, row: chosen.row, col: chosen.col, placementOrigin: 'automatic' },
      placedEnemies.length,
      level,
      maze,
      rng,
      routePool
    );
    placedEnemies.push(record);
    chosenCells.push({ row: chosen.row, col: chosen.col });
    placedKeys.add(`${chosen.row},${chosen.col}`);
    placedByType[type] = (placedByType[type] || 0) + 1;
  }

  const requestedTotal = Object.values(requestedByType).reduce((s, n) => s + n, 0);
  const placedTotal = placedEnemies.length;
  const missingTotal = Math.max(0, requestedTotal - placedTotal);

  return {
    enemies: placedEnemies,
    report: {
      level,
      seed,
      placementSeed,
      requestedTotal,
      placedTotal,
      missingTotal,
      requestedByType,
      placedByType,
      missingByType,
      fullySatisfied: missingTotal === 0,
      failures,
    },
  };
}
