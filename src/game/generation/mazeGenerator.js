/**
 * Pure deterministic procedural maze generator for THE ABYSS Android.
 *
 * Ported from reference/web-initial-3d-scene/src/game/generation/mazeGenerator.js
 * with identical DFS carving, controlled dead-end braiding, BFS farthest-cell
 * exit selection, and BFS shortest-path / connectivity validation, while
 * completely decoupled from all gameplay entity placers and sandbox systems.
 */

import { createRng, normalizeSeed, shuffleWithRng } from '../../utils/rng';
import {
  CELL_TYPES,
  DEFAULT_BASE_MAZE_DIMENSION,
  MAX_MAZE_DIMENSION,
  MIN_BRAID_FACTOR,
  MIN_MAZE_DIMENSION,
  normalizeBraidFactor,
  normalizeDimension,
} from './mazeConfig';
import { exploreReachableCells, validateMaze } from './pathfinder';
import { isWithinBounds } from '../mechanics/gridBounds';
import {
  getLevelConfig,
  getLevelSeed,
  normalizeBaseSeed,
  normalizeLevel,
  selectCollectibleCategoriesForLevel,
  allocateCollectibleQuantitiesForLevel,
  selectEnemiesForLevel,
  allocateEnemyQuantitiesForLevel,
  selectHidingSpotTypesForLevel,
  allocateHidingSpotQuantitiesForLevel,
  coordinateHazardAndHidingCapacity,
} from '../mechanics/levelProgression';
import { COLLECTIBLE_TYPES, ALL_COLLECTIBLE_CATEGORIES, PERMANENT_COLLECTIBLE_CATEGORIES, OPTIONAL_COLLECTIBLE_CATEGORIES, KEYCARD_COLLECTIBLE_TYPE } from '../mechanics/collectiblesConfig';
import {
  ALL_HIDING_SPOT_TYPES,
  HIDING_SPOT_SELECTION_COUNT,
  MIN_HIDING_SPOT_INSTANCES_PER_TYPE,
  isValidHidingSpotType,
} from '../mechanics/hidingConfig';
import { createHidingSpotSpawnRecord } from '../mechanics/hidingSpotModel';
import {
  placeCollectiblesWithReport,
  placeFlareAmmoPickupsWithReport,
} from './collectiblePlacement';
import { KEYCARD_TYPE, placeKeycardsWithReport } from './keycardPlacement';
import {
  PROP_TYPES,
  placeEnvironmentalPropsWithReport,
} from './environmentalPropPlacement';
import {
  placeHazardsWithReport,
  resolveFloorGrateCutouts,
} from './hazardPlacement';
import { STANDARD_HAZARD_TYPES } from './hazardTypes';
import {
  placeAllHazardDecoysWithReport,
  placeSandboxHazardDecoysWithReport,
} from './hazardDecoyPlacement';
import {
  placeHidingSpotsWithReport,
  resolveFloorHatchCutouts,
} from './hidingSpotPlacement';
import { auditHazardHidingCoexistence } from './placementCoexistence';
import { ALL_ENEMY_TYPES, placeEnemiesWithReport } from './enemyPlacement';
import { buildSandboxGenerationValidationReport } from './placementPreferences';
import {
  ENVIRONMENTAL_OBJECT_TYPES,
  SANDBOX_CATEGORY_IDS,
  SANDBOX_GLOBAL_LIMITS,
  isSandboxCategorySupportedOnAndroid,
  isSandboxItemEnabled,
} from '../sandbox/sandboxConfig';
import { buildSandboxRuntimePayload } from '../sandbox/sandboxSession';

const CARVE_DIRS = [
  { row: -2, col: 0 },
  { row: 2, col: 0 },
  { row: 0, col: -2 },
  { row: 0, col: 2 },
];

const ORTHOGONAL_DIRS = [
  { row: -1, col: 0 },
  { row: 1, col: 0 },
  { row: 0, col: -1 },
  { row: 0, col: 1 },
];

function createFilledGrid(rows, cols, fillValue) {
  return Array.from({ length: rows }, () =>
    Array.from({ length: cols }, () => fillValue)
  );
}

function countWalkableNeighbors(grid, row, col) {
  let count = 0;
  for (let i = 0; i < ORTHOGONAL_DIRS.length; i += 1) {
    const nr = row + ORTHOGONAL_DIRS[i].row;
    const nc = col + ORTHOGONAL_DIRS[i].col;
    if (isWithinBounds(grid, nr, nc) && grid[nr][nc] === CELL_TYPES.PATH) {
      count += 1;
    }
  }
  return count;
}

/**
 * Optionally opens a controlled fraction of dead ends into neighboring paths
 * to introduce tactical loops without breaking outer perimeter walls.
 */
function applyControlledBraiding(grid, braidFactor, rng) {
  if (!braidFactor || braidFactor <= 0) return;

  const rows = grid.length;
  const cols = grid[0].length;

  for (let r = 1; r < rows - 1; r += 2) {
    for (let c = 1; c < cols - 1; c += 2) {
      if (grid[r][c] !== CELL_TYPES.PATH) continue;
      if (countWalkableNeighbors(grid, r, c) !== 1) continue;
      if (rng() > braidFactor) continue;

      const candidateWalls = [];
      for (let i = 0; i < ORTHOGONAL_DIRS.length; i += 1) {
        const wallR = r + ORTHOGONAL_DIRS[i].row;
        const wallC = c + ORTHOGONAL_DIRS[i].col;
        const beyondR = r + ORTHOGONAL_DIRS[i].row * 2;
        const beyondC = c + ORTHOGONAL_DIRS[i].col * 2;

        if (
          beyondR >= 1 &&
          beyondR < rows - 1 &&
          beyondC >= 1 &&
          beyondC < cols - 1 &&
          grid[wallR][wallC] === CELL_TYPES.WALL &&
          grid[beyondR][beyondC] === CELL_TYPES.PATH
        ) {
          candidateWalls.push({ row: wallR, col: wallC });
        }
      }

      if (candidateWalls.length > 0) {
        const chosen = candidateWalls[Math.floor(rng() * candidateWalls.length)];
        grid[chosen.row][chosen.col] = CELL_TYPES.PATH;
      }
    }
  }
}

/**
 * Generates a validated procedural maze using Iterative Randomized DFS
 * (Recursive Backtracking). Deterministic whenever `seed` or `baseSeed`
 * is provided; generates a fresh seed when omitted.
 *
 * Places deterministic Resonance Keycards, permanent/optional survival
 * collectibles, and scarce Flare Ammo pickups without populating legacy
 * `coins` or `powerUps`.
 */
export function generateMaze(options = {}) {
  const safeOptions = options && typeof options === 'object' ? options : {};
  const diff =
    typeof safeOptions.difficulty === 'string'
      ? safeOptions.difficulty.toLowerCase()
      : '';
  const level = normalizeLevel(safeOptions.level ?? safeOptions.currentLevel ?? 1);
  const objectivesEnabled =
    typeof safeOptions.objectivesEnabled === 'boolean'
      ? safeOptions.objectivesEnabled
      : true;

  const hasExplicitBaseSeed =
    safeOptions.baseSeed !== undefined &&
    safeOptions.baseSeed !== null &&
    safeOptions.baseSeed !== '';
  const baseSeed = hasExplicitBaseSeed
    ? normalizeBaseSeed(safeOptions.baseSeed)
    : undefined;

  const hasExplicitSeed =
    safeOptions.seed !== undefined &&
    safeOptions.seed !== null &&
    safeOptions.seed !== '';
  const resolvedInputSeed = hasExplicitSeed
    ? safeOptions.seed
    : baseSeed !== undefined
      ? getLevelSeed(level, baseSeed)
      : undefined;

  const levelConfig = getLevelConfig(
    level,
    baseSeed ?? resolvedInputSeed,
    safeOptions.progressionConfig
  );

  const rawSandboxInput = safeOptions.sandboxConfig ?? safeOptions.sandbox ?? null;
  const hasSandboxOverride = Boolean(
    rawSandboxInput && typeof rawSandboxInput === 'object'
  );

  let defaultRows = levelConfig.rows;
  let defaultCols = levelConfig.cols;
  let defaultBraid = levelConfig.braidFactor;
  if (
    hasSandboxOverride &&
    safeOptions.rows === undefined &&
    safeOptions.cols === undefined
  ) {
    defaultRows = Math.max(defaultRows, 21);
    defaultCols = Math.max(defaultCols, 21);
    defaultBraid = Math.max(defaultBraid, 0.12);
  } else if (diff === 'easy' || diff === 'small') {
    defaultRows = DEFAULT_BASE_MAZE_DIMENSION;
    defaultCols = DEFAULT_BASE_MAZE_DIMENSION;
    defaultBraid = 0.0;
  } else if (diff === 'medium') {
    defaultRows = 17;
    defaultCols = 17;
    defaultBraid = 0.08;
  } else if (diff === 'hard' || diff === 'large') {
    defaultRows = 23;
    defaultCols = 23;
    defaultBraid = 0.14;
  } else if (diff === 'hardcore') {
    defaultRows = 31;
    defaultCols = 31;
    defaultBraid = 0.18;
  }

  const maxDim = levelConfig.maxDimension ?? MAX_MAZE_DIMENSION;
  const rows = normalizeDimension(safeOptions.rows, defaultRows, {
    min: MIN_MAZE_DIMENSION,
    max: maxDim,
  });
  const cols = normalizeDimension(safeOptions.cols, defaultCols, {
    min: MIN_MAZE_DIMENSION,
    max: maxDim,
  });
  const braidFactor = normalizeBraidFactor(
    safeOptions.braidFactor,
    defaultBraid,
    { min: MIN_BRAID_FACTOR, max: 1 }
  );

  const seed = normalizeSeed(resolvedInputSeed);
  const resolvedBaseSeed =
    baseSeed !== undefined
      ? baseSeed
      : level === 1
        ? normalizeBaseSeed(seed)
        : null;
  const rng = createRng(seed);

  const grid = createFilledGrid(rows, cols, CELL_TYPES.WALL);

  const start = { row: 1, col: 1 };
  grid[start.row][start.col] = CELL_TYPES.PATH;

  const stack = [start];

  while (stack.length > 0) {
    const current = stack[stack.length - 1];
    const shuffledDirs = shuffleWithRng(CARVE_DIRS, rng);
    let carvedNext = false;

    for (let i = 0; i < shuffledDirs.length; i += 1) {
      const nextRow = current.row + shuffledDirs[i].row;
      const nextCol = current.col + shuffledDirs[i].col;

      if (
        nextRow >= 1 &&
        nextRow < rows - 1 &&
        nextCol >= 1 &&
        nextCol < cols - 1 &&
        grid[nextRow][nextCol] === CELL_TYPES.WALL
      ) {
        const betweenRow = current.row + shuffledDirs[i].row / 2;
        const betweenCol = current.col + shuffledDirs[i].col / 2;

        grid[betweenRow][betweenCol] = CELL_TYPES.PATH;
        grid[nextRow][nextCol] = CELL_TYPES.PATH;
        stack.push({ row: nextRow, col: nextCol });
        carvedNext = true;
        break;
      }
    }

    if (!carvedNext) {
      stack.pop();
    }
  }

  applyControlledBraiding(grid, braidFactor, rng);

  // Choose the farthest reachable walkable cell from start for the exit gate.
  const reachInfo = exploreReachableCells(grid, start);
  const exit =
    reachInfo.farthestCell &&
    (reachInfo.farthestCell.row !== start.row ||
      reachInfo.farthestCell.col !== start.col)
      ? reachInfo.farthestCell
      : { row: rows - 2, col: cols - 2 };

  const validation = validateMaze({ grid, start, exit });

  const sandboxPayload = hasSandboxOverride
    ? buildSandboxRuntimePayload(rawSandboxInput.config ?? rawSandboxInput)
    : null;
  const sandboxConfig = sandboxPayload?.config || null;

  let hazardConfig =
    safeOptions.hazardConfig ??
    safeOptions.progressionConfig?.hazards ??
    safeOptions.progressionConfig?.hazardConfig ??
    safeOptions.progressionConfig?.hazardProgression ??
    undefined;

  let collectibleConfig =
    safeOptions.collectibleConfig ??
    safeOptions.progressionConfig?.collectibles ??
    safeOptions.progressionConfig?.collectibleConfig ??
    safeOptions.progressionConfig?.collectibleProgression ??
    undefined;

  let hidingConfig =
    safeOptions.hidingConfig ??
    safeOptions.hidingSpotConfig ??
    safeOptions.hidingSpotsConfig ??
    safeOptions.progressionConfig?.hidingSpots ??
    safeOptions.progressionConfig?.hidingSpotConfig ??
    safeOptions.progressionConfig?.hidingSpotProgression ??
    undefined;

  let enemyConfig =
    safeOptions.enemyConfig ??
    safeOptions.enemyProgression ??
    safeOptions.progressionConfig?.enemies ??
    safeOptions.progressionConfig?.enemyConfig ??
    safeOptions.progressionConfig?.enemyProgression ??
    undefined;

  const hazardPerTypeQuantities = {};
  const collectiblePerCategoryQuantities = {};
  const hidingPerTypeQuantities = {};
  const enemyPerArchetypeQuantities = {};
  const propPerTypeQuantities = {};
  const placementPreferences = {};
  const allowFallback = Boolean(sandboxConfig?.allowPreferenceFallback);

  const manualHazardPlacements = [];
  const manualCollectiblePlacements = [];
  const manualFlareAmmoPlacements = [];
  const manualKeycardPlacements = [];
  const manualHidingPlacements = [];
  const manualEnemyPlacements = [];
  const manualPropPlacements = [];

  const activeManualKeycardCells = [];
  const activeManualCollectibleCells = [];
  const activeManualFlareAmmoCells = [];
  const activeManualHidingCells = [];
  const activeManualEnemyCells = [];
  const activeManualPropCells = [];

  if (sandboxConfig) {
    for (const catId of Object.values(SANDBOX_CATEGORY_IDS)) {
      const catItems = sandboxConfig.categories?.[catId]?.items || {};
      for (const [itemId, entry] of Object.entries(catItems)) {
        if (!entry || typeof entry !== 'object') continue;
        if (entry.quantity !== null && entry.quantity !== undefined) {
          const q = Math.max(0, Math.floor(Number(entry.quantity) || 0));
          if (catId === SANDBOX_CATEGORY_IDS.HAZARDS) {
            hazardPerTypeQuantities[itemId] = q;
          } else if (
            catId === SANDBOX_CATEGORY_IDS.COLLECTIBLES &&
            itemId !== COLLECTIBLE_TYPES.FLARE_AMMO
          ) {
            collectiblePerCategoryQuantities[itemId] = q;
          } else if (catId === SANDBOX_CATEGORY_IDS.HIDING_SPOTS) {
            hidingPerTypeQuantities[itemId] = q;
          } else if (catId === SANDBOX_CATEGORY_IDS.ENEMIES) {
            enemyPerArchetypeQuantities[itemId] = q;
          } else if (catId === SANDBOX_CATEGORY_IDS.ENVIRONMENTAL_OBJECTS) {
            propPerTypeQuantities[itemId] = q;
          }
        }
        if (entry.placementPreference && entry.placementPreference !== 'auto') {
          placementPreferences[itemId] = entry.placementPreference;
        }
        if (entry.enabled && Array.isArray(entry.manualPlacements)) {
          const isActiveQty = entry.quantity !== 0;
          for (let mpIdx = 0; mpIdx < entry.manualPlacements.length; mpIdx += 1) {
            const p = entry.manualPlacements[mpIdx];
            if (!p || !Number.isInteger(p.row) || !Number.isInteger(p.col)) {
              continue;
            }
            const manualPayload = {
              type: itemId,
              row: p.row,
              col: p.col,
              ...(p.id ? { id: p.id } : {}),
              placementPreference: entry.placementPreference || 'manual',
            };
            const cellKey = `${p.row},${p.col}`;
            if (catId === SANDBOX_CATEGORY_IDS.HAZARDS) {
              if (isActiveQty) {
                manualHazardPlacements.push(manualPayload);
              }
            } else if (catId === SANDBOX_CATEGORY_IDS.COLLECTIBLES) {
              if (itemId === KEYCARD_COLLECTIBLE_TYPE) {
                manualKeycardPlacements.push(manualPayload);
                if (isActiveQty) activeManualKeycardCells.push(cellKey);
              } else if (itemId === COLLECTIBLE_TYPES.FLARE_AMMO) {
                manualFlareAmmoPlacements.push(manualPayload);
                if (isActiveQty) activeManualFlareAmmoCells.push(cellKey);
              } else {
                manualCollectiblePlacements.push(manualPayload);
                if (isActiveQty) activeManualCollectibleCells.push(cellKey);
              }
            } else if (catId === SANDBOX_CATEGORY_IDS.HIDING_SPOTS) {
              manualHidingPlacements.push(manualPayload);
              if (isActiveQty) activeManualHidingCells.push(cellKey);
            } else if (catId === SANDBOX_CATEGORY_IDS.ENEMIES) {
              manualEnemyPlacements.push(manualPayload);
              if (isActiveQty) activeManualEnemyCells.push(cellKey);
            } else if (catId === SANDBOX_CATEGORY_IDS.ENVIRONMENTAL_OBJECTS) {
              manualPropPlacements.push(manualPayload);
              if (isActiveQty) activeManualPropCells.push(cellKey);
            }
          }
        }
      }
    }

    const enabledHazards = STANDARD_HAZARD_TYPES.filter((type) =>
      isSandboxItemEnabled(sandboxConfig, SANDBOX_CATEGORY_IDS.HAZARDS, type)
    );
    hazardConfig = {
      ...(hazardConfig || {}),
      allowEmpty: true,
      availableTypes: enabledHazards,
      minDistinctTypes: enabledHazards.length > 0 ? enabledHazards.length : 1,
      minInstancesPerType: Object.keys(hazardPerTypeQuantities).length > 0 ? 0 : 2,
      maxTotalHazards: SANDBOX_GLOBAL_LIMITS.categoryCaps.hazards,
      maxWalkableOccupancyRatio: 0.85,
      perTypeQuantities: hazardPerTypeQuantities,
    };

    const enabledCollectibles = ALL_COLLECTIBLE_CATEGORIES.filter((type) =>
      isSandboxItemEnabled(
        sandboxConfig,
        SANDBOX_CATEGORY_IDS.COLLECTIBLES,
        type
      )
    );
    const enabledPerm = PERMANENT_COLLECTIBLE_CATEGORIES.filter(
      (type) =>
        enabledCollectibles.includes(type) &&
        !(
          type === KEYCARD_COLLECTIBLE_TYPE &&
          collectiblePerCategoryQuantities[type] === 0
        )
    );
    const enabledOpt = OPTIONAL_COLLECTIBLE_CATEGORIES.filter((type) =>
      enabledCollectibles.includes(type)
    );
    collectibleConfig = {
      ...(collectibleConfig || {}),
      allowEmpty: true,
      permanentCategories: enabledPerm,
      optionalCategories: enabledOpt,
      optionalSelectionCount: enabledOpt.length,
      forcedOptionalCategories: enabledOpt,
      maxTotalCollectibleItems: SANDBOX_GLOBAL_LIMITS.categoryCaps.collectibles,
      maxKeycards: 8,
      maxWalkableOccupancyRatio: 0.85,
      perCategoryQuantities: collectiblePerCategoryQuantities,
    };

    const enabledHiding = ALL_HIDING_SPOT_TYPES.filter((type) =>
      isSandboxItemEnabled(
        sandboxConfig,
        SANDBOX_CATEGORY_IDS.HIDING_SPOTS,
        type
      )
    );
    hidingConfig = {
      ...(hidingConfig || {}),
      allowEmpty: true,
      availableTypes: enabledHiding,
      selectionCount: enabledHiding.length,
      minInstancesPerType: Object.keys(hidingPerTypeQuantities).length > 0 ? 0 : 2,
      maxTotalHidingSpots: SANDBOX_GLOBAL_LIMITS.categoryCaps.hidingSpots,
      maxWalkableOccupancyRatio: 0.85,
      forcedTypes: enabledHiding,
      perTypeQuantities: hidingPerTypeQuantities,
    };

    const enabledEnemies = ALL_ENEMY_TYPES.filter((type) =>
      isSandboxItemEnabled(sandboxConfig, SANDBOX_CATEGORY_IDS.ENEMIES, type)
    );
    enemyConfig = {
      ...(enemyConfig || {}),
      allowEmpty: true,
      availableArchetypes: enabledEnemies,
      maxTotalEnemies: SANDBOX_GLOBAL_LIMITS.categoryCaps.enemies,
      maxWalkableOccupancyRatio: 0.5,
      perArchetypeQuantities: enemyPerArchetypeQuantities,
      schedule: [
        {
          minLevel: 1,
          maxLevel: Infinity,
          archetypes: enabledEnemies,
          minCount: Math.max(0, enabledEnemies.length),
          maxCount: Math.max(0, enabledEnemies.length * 4),
        },
      ],
    };
  }

  const reservedForHazards = [
    ...activeManualKeycardCells,
    ...activeManualCollectibleCells,
    ...activeManualFlareAmmoCells,
    ...activeManualHidingCells,
    ...activeManualEnemyCells,
    ...activeManualPropCells,
  ];
  const reservedForKeycards = [
    ...activeManualCollectibleCells,
    ...activeManualFlareAmmoCells,
    ...activeManualHidingCells,
    ...activeManualEnemyCells,
    ...activeManualPropCells,
  ];
  const reservedForCollectibles = [
    ...activeManualFlareAmmoCells,
    ...activeManualHidingCells,
    ...activeManualEnemyCells,
    ...activeManualPropCells,
  ];
  const reservedForHiding = [
    ...activeManualFlareAmmoCells,
    ...activeManualEnemyCells,
    ...activeManualPropCells,
  ];
  const reservedForEnemies = [
    ...activeManualFlareAmmoCells,
    ...activeManualPropCells,
  ];
  const reservedForFlareAmmo = [...activeManualPropCells];

  const collectibleSelection = selectCollectibleCategoriesForLevel({
    level,
    baseSeed: resolvedBaseSeed ?? undefined,
    seed,
    collectibleConfig,
  });

  const collectibleAllocation = allocateCollectibleQuantitiesForLevel({
    level,
    baseSeed: resolvedBaseSeed ?? undefined,
    seed,
    rows,
    cols,
    walkableCount: validation.reachableCount,
    selection: collectibleSelection,
    collectibleConfig,
  });

  const hasExplicitHazardsArray =
    !sandboxConfig && Array.isArray(safeOptions.hazards);
  const hazardsEnabled =
    safeOptions.hazardsEnabled !== false &&
    hazardConfig?.enabled !== false &&
    (!sandboxConfig ||
      isSandboxCategorySupportedOnAndroid(SANDBOX_CATEGORY_IDS.HAZARDS));
  const hasExplicitHidingSpots = Array.isArray(safeOptions.hidingSpots);
  const hasExplicitEnemies = Array.isArray(safeOptions.enemies);
  const enemiesPlaceholder = hasExplicitEnemies ? safeOptions.enemies : [];

  const baseMaze = {
    id: `maze-L${level}-${rows}x${cols}-${seed}`,
    grid,
    rows,
    cols,
    dimensions: { rows, cols },
    start,
    exit,
    shortestPath: validation.shortestPath,
    seed,
    baseSeed: resolvedBaseSeed,
    level,
    currentLevel: level,
    braidFactor,
    pathCount: validation.totalPathCells,
    isValid: validation.valid,
    parMoves: validation.distance,
    ...(hazardConfig ? { hazardProgressionConfig: hazardConfig } : {}),
    ...(collectibleConfig
      ? { collectibleProgressionConfig: collectibleConfig }
      : {}),
    collectibleSelection,
    collectibleAllocation,
    validation: {
      valid: validation.valid,
      reachableCount: validation.reachableCount,
      totalPathCells: validation.totalPathCells,
      issues: validation.issues,
    },
  };

  const hasExplicitHazardOverride = Boolean(
    safeOptions.hazardOptions?.placements ||
      safeOptions.hazardOptions?.specs ||
      safeOptions.hazardOptions?.hazardTypes ||
      safeOptions.hazardOptions?.types ||
      hazardConfig?.perTypeQuantities
  );
  // Constant cross-system reserve (start/exit buffer + mandatory hiding minimum floor +
  // baseline collectible/keycard/clearance reserve), matching Web mazeGenerator.js.
  const defaultReservedCoexistenceCells =
    6 + HIDING_SPOT_SELECTION_COUNT * MIN_HIDING_SPOT_INSTANCES_PER_TYPE + 22;

  let hazardResult;
  if (hasExplicitHazardsArray) {
    const explicitHazards = safeOptions.hazards;
    const placedByType = {};
    for (let i = 0; i < explicitHazards.length; i += 1) {
      const t = explicitHazards[i]?.type;
      if (t) placedByType[t] = (placedByType[t] || 0) + 1;
    }
    const explicitSelectedTypes = Object.keys(placedByType);
    hazardResult = {
      hazards: explicitHazards,
      selection: {
        level,
        seed,
        selectionSeed: 'explicit-hazards',
        distinctTypeCount: explicitSelectedTypes.length,
        totalAvailableTypes: explicitSelectedTypes.length,
        minInstancesPerType: 0,
        targetInstancesPerType: 0,
        selectedTypes: explicitSelectedTypes,
        unselectedTypes: [],
        typeQuantities: { ...placedByType },
        requestedHazardTypes: explicitHazards.map((h) => h?.type).filter(Boolean),
        totalTargetCount: explicitHazards.length,
      },
      report: {
        level,
        seed,
        placementSeed: 'explicit-hazards',
        candidateCellCount: validation.reachableCount,
        requestedTotal: explicitHazards.length,
        placedTotal: explicitHazards.length,
        missingTotal: 0,
        requestedByType: { ...placedByType },
        placedByType: { ...placedByType },
        missingByType: {},
        preferencesByType: {},
        selectedTypes: explicitSelectedTypes,
        unselectedTypes: [],
        unselectedSpawnCount: 0,
        missingSelectedTypes: [],
        fullySatisfied: true,
        failures: [],
      },
    };
  } else if (!hazardsEnabled) {
    hazardResult = {
      hazards: [],
      selection: {
        level,
        seed,
        selectionSeed: sandboxConfig ? 'sandbox-hazards-disabled' : 'hazards-disabled',
        distinctTypeCount: 0,
        totalAvailableTypes: 0,
        minInstancesPerType: 0,
        targetInstancesPerType: 0,
        selectedTypes: [],
        unselectedTypes: [],
        typeQuantities: {},
        requestedHazardTypes: [],
        totalTargetCount: 0,
      },
      report: {
        ...(sandboxConfig
          ? {
              supportedOnAndroid: isSandboxCategorySupportedOnAndroid(
                SANDBOX_CATEGORY_IDS.HAZARDS
              ),
            }
          : {}),
        level,
        seed,
        placementSeed: sandboxConfig ? 'sandbox-hazards-disabled' : 'hazards-disabled',
        candidateCellCount: validation.reachableCount,
        requestedTotal: 0,
        placedTotal: 0,
        missingTotal: 0,
        requestedByType: {},
        placedByType: {},
        missingByType: {},
        preferencesByType: {},
        selectedTypes: [],
        unselectedTypes: [],
        unselectedSpawnCount: 0,
        missingSelectedTypes: [],
        fullySatisfied: true,
        failures: [],
      },
    };
  } else {
    hazardResult = placeHazardsWithReport(baseMaze, {
      ...(safeOptions.hazardOptions || {}),
      ...(hazardConfig ? { hazardConfig } : {}),
      ...(sandboxConfig ? { placementPreferences, allowFallback } : {}),
      ...(manualHazardPlacements.length > 0
        ? { placements: manualHazardPlacements }
        : {}),
      ...(reservedForHazards.length > 0
        ? { reservedManualCells: reservedForHazards }
        : {}),
      ...(!hasExplicitHazardOverride &&
      !sandboxConfig &&
      safeOptions.hazardOptions?.reservedCoexistenceCells === undefined
        ? { reservedCoexistenceCells: defaultReservedCoexistenceCells }
        : {}),
    });
  }
  const hazards = hazardResult.hazards;

  const keycardEnabledInSandbox =
    !sandboxConfig ||
    (isSandboxItemEnabled(
      sandboxConfig,
      SANDBOX_CATEGORY_IDS.COLLECTIBLES,
      KEYCARD_COLLECTIBLE_TYPE
    ) &&
      collectiblePerCategoryQuantities[KEYCARD_COLLECTIBLE_TYPE] !== 0);

  const keycardResult = placeKeycardsWithReport(
    { ...baseMaze, hazards },
    {
      collectibleAllocation,
      count: sandboxConfig
        ? keycardEnabledInSandbox
          ? undefined
          : 0
        : objectivesEnabled
          ? undefined
          : 0,
      ...(sandboxConfig ? { placementPreferences, allowFallback } : {}),
      ...(manualKeycardPlacements.length > 0
        ? { placements: manualKeycardPlacements }
        : {}),
      ...(reservedForKeycards.length > 0
        ? { reservedManualCells: reservedForKeycards }
        : {}),
    }
  );
  const keycards = keycardResult.keycards;

  const collectiblesResult = placeCollectiblesWithReport(baseMaze, {
    ...(safeOptions.collectibleOptions || {}),
    hazards,
    keycards,
    collectibleSelection,
    collectibleAllocation,
    ...(collectibleConfig ? { collectibleConfig } : {}),
    ...(sandboxConfig ? { placementPreferences, allowFallback } : {}),
    ...(manualCollectiblePlacements.length > 0
      ? { placements: manualCollectiblePlacements }
      : {}),
    ...(reservedForCollectibles.length > 0
      ? { reservedManualCells: reservedForCollectibles }
      : {}),
  });

  const collectibles = {
    items: collectiblesResult.items,
    coins: [],
    powerUps: [],
  };

  const hidingSpotsEnabled =
    safeOptions.hidingSpotsEnabled !== false &&
    hidingConfig?.enabled !== false &&
    (!sandboxConfig ||
      (Array.isArray(hidingConfig?.availableTypes) &&
        hidingConfig.availableTypes.length > 0));

  const hidingSpotSelection = selectHidingSpotTypesForLevel({
    level,
    baseSeed: resolvedBaseSeed ?? undefined,
    seed,
    hidingConfig,
  });

  const baseHidingSpotAllocation = allocateHidingSpotQuantitiesForLevel({
    level,
    baseSeed: resolvedBaseSeed ?? undefined,
    seed,
    rows,
    cols,
    walkableCount: validation.reachableCount,
    selection: hidingSpotSelection,
    hidingConfig,
  });

  const hazardHidingCapacityPlan = coordinateHazardAndHidingCapacity({
    rows,
    cols,
    walkableCount: validation.reachableCount,
    reservedOtherCount: keycards.length + collectibles.items.length,
    hazardSelection: hazardResult.selection,
    hidingSpotAllocation: baseHidingSpotAllocation,
  });

  const hidingSpotAllocation = sandboxConfig
    ? baseHidingSpotAllocation
    : {
        ...baseHidingSpotAllocation,
        typeQuantities: hazardHidingCapacityPlan.hidingQuantities,
        totalTargetSpots: hazardHidingCapacityPlan.hidingCoordinatedTotal,
      };

  let hidingResult;
  if (hasExplicitHidingSpots) {
    const normalizedExplicitSpots = safeOptions.hidingSpots.map((spot) =>
      spot && isValidHidingSpotType(spot.type)
        ? createHidingSpotSpawnRecord(spot, baseMaze, { level, seed })
        : spot
    );
    const placedByType = {};
    for (let i = 0; i < normalizedExplicitSpots.length; i += 1) {
      const t = normalizedExplicitSpots[i]?.type;
      if (t) placedByType[t] = (placedByType[t] || 0) + 1;
    }
    const explicitSelectedTypes = Array.from(new Set(Object.keys(placedByType)));
    hidingResult = {
      hidingSpots: normalizedExplicitSpots,
      selection: {
        ...hidingSpotSelection,
        selectedTypes:
          explicitSelectedTypes.length > 0
            ? explicitSelectedTypes
            : hidingSpotSelection.selectedTypes,
      },
      allocation: hidingSpotAllocation,
      report: {
        level,
        seed,
        placementSeed: 'explicit-hiding-spots',
        candidateCellCount: validation.reachableCount,
        requestedTotal: normalizedExplicitSpots.length,
        placedTotal: normalizedExplicitSpots.length,
        missingTotal: 0,
        shortfallTotal: 0,
        hadShortfall: false,
        requestedByType: { ...placedByType },
        allocatedByType: { ...placedByType },
        placedByType,
        missingByType: {},
        shortfallsByType: {},
        shortfallTypes: [],
        preferencesByType: {},
        unselectedSpawnCount: 0,
        coexistenceRejections: 0,
        coexistenceRejectionReasons: {},
        fullySatisfied: true,
        failures: [],
        selectedTypes: explicitSelectedTypes,
        unselectedTypes: hidingSpotSelection.availableTypesPool.filter(
          (t) => !placedByType[t]
        ),
      },
    };
  } else if (hidingSpotsEnabled) {
    hidingResult = placeHidingSpotsWithReport(baseMaze, {
      ...(safeOptions.hidingOptions && typeof safeOptions.hidingOptions === 'object'
        ? safeOptions.hidingOptions
        : {}),
      level,
      seed,
      baseSeed: resolvedBaseSeed ?? undefined,
      hazards,
      keycards,
      collectibles,
      enemies: enemiesPlaceholder,
      hidingConfig,
      hidingSpotSelection,
      hidingSpotAllocation,
      ...(sandboxConfig ? { placementPreferences, allowFallback } : {}),
      ...(manualHidingPlacements.length > 0
        ? { placements: manualHidingPlacements }
        : {}),
      ...(reservedForHiding.length > 0
        ? { reservedManualCells: reservedForHiding }
        : {}),
    });
  } else {
    hidingResult = {
      hidingSpots: [],
      selection: hidingSpotSelection,
      allocation: hidingSpotAllocation,
      report: {
        level,
        seed,
        placementSeed: '',
        candidateCellCount: 0,
        requestedTotal: 0,
        placedTotal: 0,
        missingTotal: 0,
        shortfallTotal: 0,
        hadShortfall: false,
        requestedByType: {},
        allocatedByType: {},
        placedByType: {},
        missingByType: {},
        shortfallsByType: {},
        shortfallTypes: [],
        preferencesByType: {},
        unselectedSpawnCount: 0,
        coexistenceRejections: 0,
        coexistenceRejectionReasons: {},
        fullySatisfied: true,
        failures: [],
        selectedTypes: [...hidingSpotSelection.selectedTypes],
        unselectedTypes: [...hidingSpotSelection.unselectedTypes],
      },
    };
  }

  const hidingSpots = Array.isArray(hidingResult.hidingSpots)
    ? hidingResult.hidingSpots
    : [];
  const floorHatchCutouts = resolveFloorHatchCutouts(hidingSpots);

  const enemiesEnabled =
    safeOptions.enemiesEnabled !== false &&
    enemyConfig?.enabled !== false &&
    (!sandboxConfig ||
      (Array.isArray(enemyConfig?.availableArchetypes) &&
        enemyConfig.availableArchetypes.length > 0));

  const enemySelection = selectEnemiesForLevel({
    level,
    baseSeed: resolvedBaseSeed ?? undefined,
    seed,
    enemyConfig,
  });

  const enemyAllocation = allocateEnemyQuantitiesForLevel({
    level,
    baseSeed: resolvedBaseSeed ?? undefined,
    seed,
    rows,
    cols,
    walkableCount: validation.reachableCount,
    selection: enemySelection,
    enemyConfig,
  });

  let enemyResult;
  if (hasExplicitEnemies) {
    enemyResult = placeEnemiesWithReport(baseMaze, {
      ...(safeOptions.enemyOptions || {}),
      hazards,
      keycards,
      collectibles,
      hidingSpots,
      enemySelection,
      enemyAllocation: { ...enemyAllocation, roster: [] },
      placements: safeOptions.enemies,
      ...(enemyConfig ? { enemyConfig } : {}),
    });
  } else if (enemiesEnabled) {
    enemyResult = placeEnemiesWithReport(baseMaze, {
      ...(safeOptions.enemyOptions || {}),
      hazards,
      keycards,
      collectibles,
      hidingSpots,
      enemySelection,
      enemyAllocation,
      ...(enemyConfig ? { enemyConfig } : {}),
      ...(sandboxConfig ? { placementPreferences, allowFallback } : {}),
      ...(manualEnemyPlacements.length > 0
        ? { placements: manualEnemyPlacements }
        : {}),
      ...(reservedForEnemies.length > 0
        ? { reservedManualCells: reservedForEnemies }
        : {}),
    });
  } else {
    enemyResult = {
      enemies: [],
      report: {
        level,
        seed,
        placementSeed: 'enemies-disabled',
        requestedTotal: 0,
        placedTotal: 0,
        missingTotal: 0,
        requestedByType: {},
        placedByType: {},
        missingByType: {},
        preferencesByType: {},
        fullySatisfied: true,
        failures: [],
      },
    };
  }
  const enemies = Array.isArray(enemyResult.enemies) ? enemyResult.enemies : [];
  const enemyPlacementReport = enemyResult.report;

  const sandboxFlareAmmoEntry = sandboxConfig
    ? sandboxConfig.categories?.[SANDBOX_CATEGORY_IDS.COLLECTIBLES]?.items?.[
        COLLECTIBLE_TYPES.FLARE_AMMO
      ] || null
    : null;
  let effectiveFlareAmmoConfig = safeOptions.flareAmmoConfig;
  if (effectiveFlareAmmoConfig === undefined) {
    if (sandboxConfig) {
      const flareEnabled = Boolean(sandboxFlareAmmoEntry?.enabled);
      const hasExplicitQty =
        sandboxFlareAmmoEntry?.quantity !== null &&
        sandboxFlareAmmoEntry?.quantity !== undefined;
      const explicitQty = hasExplicitQty
        ? Math.max(0, Math.floor(Number(sandboxFlareAmmoEntry.quantity) || 0))
        : null;
      if (!flareEnabled || explicitQty === 0) {
        effectiveFlareAmmoConfig = { enabled: false };
      } else {
        const autoTarget = Math.max(1, manualFlareAmmoPlacements.length);
        const forcedCount = explicitQty !== null ? explicitQty : autoTarget;
        effectiveFlareAmmoConfig = {
          enabled: true,
          forcedCount,
          allowSandboxCapOverride: true,
          maxPickupsPerLevel: Math.max(12, forcedCount),
        };
      }
    } else {
      effectiveFlareAmmoConfig = null;
    }
  }

  const flareAmmoResult = placeFlareAmmoPickupsWithReport(baseMaze, {
    level,
    baseSeed: resolvedBaseSeed ?? undefined,
    hazards,
    keycards,
    existingCollectibles: collectibles.items,
    hidingSpots,
    enemies,
    ...(sandboxConfig && reservedForFlareAmmo.length > 0
      ? { reservedManualCells: reservedForFlareAmmo }
      : {}),
    flareAmmoConfig: effectiveFlareAmmoConfig,
    ...(sandboxConfig
      ? {
          sandboxMode: true,
          manualPlacements: manualFlareAmmoPlacements,
          placementPreference:
            sandboxFlareAmmoEntry?.placementPreference || 'auto',
          allowFallback,
        }
      : {}),
  });

  if (flareAmmoResult.items.length > 0) {
    collectibles.items = [...collectibles.items, ...flareAmmoResult.items];
  }

  const requiredKeys = keycards.length;
  const includeFlareInCategorySummary =
    flareAmmoResult.items.length > 0 ||
    flareAmmoResult.report.requestedCount > 0 ||
    (sandboxConfig && sandboxFlareAmmoEntry?.enabled);

  const requestedByCategory = {
    [KEYCARD_TYPE]: keycardResult.report.requestedCount,
    ...collectiblesResult.report.requestedByCategory,
    ...(includeFlareInCategorySummary
      ? { [COLLECTIBLE_TYPES.FLARE_AMMO]: flareAmmoResult.report.requestedCount }
      : {}),
  };
  const placedByCategory = {
    [KEYCARD_TYPE]: keycardResult.report.placedCount,
    ...collectiblesResult.report.placedByCategory,
    ...(includeFlareInCategorySummary
      ? { [COLLECTIBLE_TYPES.FLARE_AMMO]: flareAmmoResult.report.placedCount }
      : {}),
  };
  const missingByCategory = {
    [KEYCARD_TYPE]: keycardResult.report.missingCount,
    ...collectiblesResult.report.missingByCategory,
    ...(includeFlareInCategorySummary
      ? { [COLLECTIBLE_TYPES.FLARE_AMMO]: flareAmmoResult.report.skippedCount }
      : {}),
  };

  const collectiblePlacementReport = {
    fullySatisfied:
      keycardResult.report.fullySatisfied &&
      collectiblesResult.report.fullySatisfied &&
      flareAmmoResult.report.fullySatisfied,
    selectedCategories: [...collectibleSelection.selectedCategories],
    permanentCategories: [...collectibleSelection.permanentCategories],
    selectedOptionalCategories: [
      ...collectibleSelection.selectedOptionalCategories,
    ],
    unselectedOptionalCategories: [
      ...collectibleSelection.unselectedOptionalCategories,
    ],
    requestedTotal:
      keycardResult.report.requestedCount +
      collectiblesResult.report.requestedTotal +
      flareAmmoResult.report.requestedCount,
    placedTotal:
      keycardResult.report.placedCount +
      collectiblesResult.report.placedTotal +
      flareAmmoResult.report.placedCount,
    missingTotal:
      keycardResult.report.missingCount +
      collectiblesResult.report.missingTotal +
      flareAmmoResult.report.skippedCount,
    requestedByCategory,
    allocatedByCategory: requestedByCategory,
    placedByCategory,
    missingByCategory,
    keycardTarget:
      keycardResult.report.keycardTarget ?? keycardResult.report.requestedCount,
    keycardFailureReason: keycardResult.report.keycardFailureReason ?? null,
    preferencesByCategory: {
      ...(keycardResult.report.preferencesByCategory || {}),
      ...(collectiblesResult.report.preferencesByCategory || {}),
      ...(flareAmmoResult.report.preferenceMeta
        ? { [COLLECTIBLE_TYPES.FLARE_AMMO]: flareAmmoResult.report.preferenceMeta }
        : {}),
    },
    keycardReport: keycardResult.report,
    itemReport: collectiblesResult.report,
    flareAmmoReport: flareAmmoResult.report,
    flareAmmoAllocation: flareAmmoResult.report.spawnPlan,
    failures: [
      ...keycardResult.report.failures,
      ...collectiblesResult.report.failures,
      ...(Array.isArray(flareAmmoResult.report.failures)
        ? flareAmmoResult.report.failures
        : []),
    ],
  };

  const propDensity =
    safeOptions.propDensity ||
    safeOptions.environmentalPropsConfig?.density ||
    'medium';
  const environmentalPropsEnabled =
    safeOptions.environmentalPropsEnabled !== false &&
    safeOptions.environmentalPropsConfig?.enabled !== false;

  let environmentalPropsResult;
  if (!environmentalPropsEnabled) {
    environmentalPropsResult = {
      props: [],
      report: {
        requestedTotal: 0,
        placedTotal: 0,
        missingTotal: 0,
        requestedByType: {},
        placedByType: {},
        missingByType: {},
        preferencesByType: {},
        failures: [],
        fullySatisfied: true,
      },
    };
  } else if (sandboxConfig) {
    const enabledPropTypes = Object.values(PROP_TYPES).filter((type) =>
      isSandboxItemEnabled(
        sandboxConfig,
        SANDBOX_CATEGORY_IDS.ENVIRONMENTAL_OBJECTS,
        type
      )
    );
    environmentalPropsResult = placeEnvironmentalPropsWithReport(
      {
        ...baseMaze,
        hazards,
        keycards,
        collectibles,
        hidingSpots,
      },
      {
        density: propDensity,
        ...(safeOptions.environmentalPropsConfig &&
        typeof safeOptions.environmentalPropsConfig === 'object'
          ? safeOptions.environmentalPropsConfig
          : {}),
        hazards,
        keycards,
        collectibles,
        hidingSpots,
        excludedCells: enemies.map((e) => e.spawnCell).filter(Boolean),
        enabledTypes: enabledPropTypes,
        perTypeQuantities: propPerTypeQuantities,
        placementPreferences,
        allowFallback,
        globalMax: SANDBOX_GLOBAL_LIMITS.categoryCaps.environmentalObjects,
        ...(manualPropPlacements.length > 0
          ? { placements: manualPropPlacements }
          : {}),
      }
    );
  } else {
    environmentalPropsResult = placeEnvironmentalPropsWithReport(
      {
        ...baseMaze,
        hazards,
        keycards,
        collectibles,
        hidingSpots,
      },
      {
        density: propDensity,
        ...(safeOptions.environmentalPropsConfig &&
        typeof safeOptions.environmentalPropsConfig === 'object'
          ? safeOptions.environmentalPropsConfig
          : {}),
        hazards,
        keycards,
        collectibles,
        hidingSpots,
      }
    );
  }

  const sandboxDecoysEnabled =
    !sandboxConfig ||
    isSandboxItemEnabled(
      sandboxConfig,
      SANDBOX_CATEGORY_IDS.ENVIRONMENTAL_OBJECTS,
      ENVIRONMENTAL_OBJECT_TYPES.HAZARD_DECOYS
    );
  const hazardDecoysEnabled =
    safeOptions.hazardDecoysEnabled !== false &&
    safeOptions.hazardDecoysConfig?.enabled !== false &&
    sandboxDecoysEnabled;

  let hazardDecoysResult;
  if (sandboxConfig) {
    const decoyEntry =
      sandboxConfig.categories?.[SANDBOX_CATEGORY_IDS.ENVIRONMENTAL_OBJECTS]
        ?.items?.[ENVIRONMENTAL_OBJECT_TYPES.HAZARD_DECOYS] || null;
    const decoyRes = placeSandboxHazardDecoysWithReport(
      {
        ...baseMaze,
        hazards,
        keycards,
        collectibles,
        hidingSpots,
        environmentalProps: environmentalPropsResult.props,
      },
      {
        enabled: hazardDecoysEnabled,
        quantity: decoyEntry?.quantity ?? null,
        placementPreference: decoyEntry?.placementPreference || 'auto',
        allowFallback,
        hazards,
        keycards,
        collectibles,
        hidingSpots,
        placedProps: environmentalPropsResult.props,
        excludedCells: enemies.map((e) => e.spawnCell).filter(Boolean),
      }
    );
    hazardDecoysResult = {
      decoys: decoyRes.byLayer,
      flatDecoys: decoyRes.decoys,
      report: decoyRes.report,
    };
  } else if (hazardDecoysEnabled) {
    hazardDecoysResult = placeAllHazardDecoysWithReport(
      {
        ...baseMaze,
        hazards,
        keycards,
        collectibles,
        hidingSpots,
        environmentalProps: environmentalPropsResult.props,
      },
      {
        hazards,
        keycards,
        collectibles: collectibles.items,
        hidingSpots,
        placedProps: environmentalPropsResult.props,
      }
    );
  } else {
    hazardDecoysResult = {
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
        layerCount: 9,
        placedByLayer: {},
      },
    };
  }

  const keycardExitLockEnabled =
    !sandboxConfig ||
    isSandboxItemEnabled(
      sandboxConfig,
      SANDBOX_CATEGORY_IDS.ENVIRONMENTAL_OBJECTS,
      ENVIRONMENTAL_OBJECT_TYPES.KEYCARD_EXIT_LOCK
    );
  const extractionElevatorEnabled =
    !sandboxConfig ||
    isSandboxItemEnabled(
      sandboxConfig,
      SANDBOX_CATEGORY_IDS.ENVIRONMENTAL_OBJECTS,
      ENVIRONMENTAL_OBJECT_TYPES.EXTRACTION_ELEVATOR
    );
  const effectiveObjectivesEnabled = sandboxConfig
    ? Boolean(
        objectivesEnabled &&
          keycardExitLockEnabled &&
          extractionElevatorEnabled &&
          requiredKeys > 0
      )
    : objectivesEnabled;
  const isExitLockedByDefault = sandboxConfig
    ? Boolean(
        keycardExitLockEnabled &&
          extractionElevatorEnabled &&
          requiredKeys > 0
      )
    : requiredKeys > 0;

  const floorGrateCutouts = resolveFloorGrateCutouts(baseMaze, {
    hazards,
    decoys: hazardDecoysResult.decoys?.floorGrateDecoys || [],
  });

  const placementCoexistenceReport = auditHazardHidingCoexistence(
    {
      ...baseMaze,
      hazards,
      hidingSpots,
      keycards,
      collectibles,
      enemies,
      hazardSelection: hazardResult.selection,
      hazardPlacementReport: hazardResult.report,
      hidingSpotSelection: hidingResult.selection || hidingSpotSelection,
      hidingSpotAllocation: hidingResult.allocation || hidingSpotAllocation,
      hidingSpotPlacementReport: hidingResult.report,
    },
    {
      capacityPlan: hazardHidingCapacityPlan,
      hazardReport: hazardResult.report,
      hidingReport: hidingResult.report,
    }
  );

  const sandboxValidationReport = sandboxConfig
    ? buildSandboxGenerationValidationReport({
        sandboxConfig,
        seed,
        dimensions: { rows, cols },
        generationMode: 'sandbox',
        hazardsReport: {
          ...(hazardResult.report || {}),
          supportedOnAndroid: Boolean(
            hazardResult.report?.supportedOnAndroid ??
              isSandboxCategorySupportedOnAndroid(SANDBOX_CATEGORY_IDS.HAZARDS)
          ),
        },
        collectiblesReport: collectiblePlacementReport,
        hidingSpotsReport: hidingResult.report,
        enemiesReport: enemyPlacementReport,
        propsReport: environmentalPropsResult.report,
        decoysReport: hazardDecoysResult.report,
        hazards,
        collectibles: { ...collectibles, keycards },
        hidingSpots,
        enemies,
        props: environmentalPropsResult.props || [],
        hazardDecoys: {
          decoys: hazardDecoysResult.flatDecoys || [],
          byLayer: hazardDecoysResult.decoys,
        },
      })
    : null;

  return {
    ...baseMaze,
    objectivesEnabled: effectiveObjectivesEnabled,
    requiredKeys,
    keycardMetadata: {
      category: KEYCARD_TYPE,
      allocatedCount: keycardResult.report.allocatedCount,
      placedCount: keycards.length,
      requiredCount: requiredKeys,
      shortfallCount: keycardResult.report.shortfallCount,
      hadShortfall: keycardResult.report.hadShortfall,
      isExitLockedByDefault,
    },
    hazardsEnabled,
    hazardBudget: levelConfig.hazardBudget,
    hazardSelection: hazardResult.selection,
    hazardPlacementReport: hazardResult.report,
    floorGrateCutouts,
    collectiblePlacementReport,
    flareAmmoAllocation: flareAmmoResult.report.spawnPlan,
    flareAmmoPlacementReport: flareAmmoResult.report,
    propDensity,
    environmentalProps: environmentalPropsResult.props,
    environmentalPropReport: environmentalPropsResult.report,
    hazardDecoys: hazardDecoysResult.decoys,
    hazardDecoyReport: hazardDecoysResult.report,
    hidingSpotsEnabled,
    ...(hidingConfig ? { hidingProgressionConfig: hidingConfig } : {}),
    hidingSpotSelection: hidingResult.selection || hidingSpotSelection,
    hidingSpotAllocation: hidingResult.allocation || hidingSpotAllocation,
    hidingSpotPlacementReport: hidingResult.report,
    hazardHidingCapacityPlan,
    placementCoexistenceReport,
    floorHatchCutouts,
    hidingSpotMetadata: {
      category: 'hiding_spot',
      enabled: hidingSpotsEnabled,
      selectedTypes: [
        ...((hidingResult.selection || hidingSpotSelection).selectedTypes || []),
      ],
      unselectedTypes: [
        ...((hidingResult.selection || hidingSpotSelection).unselectedTypes ||
          []),
      ],
      allocatedTotal:
        (hidingResult.allocation || hidingSpotAllocation).totalTargetSpots || 0,
      placedCount: hidingSpots.length,
      floorHatchCutoutCount: floorHatchCutouts.length,
      shortfallCount: hidingResult.report?.missingTotal || 0,
      hadShortfall: Boolean(hidingResult.report?.hadShortfall),
    },
    hazards,
    keycards,
    collectibles,
    hidingSpots,
    enemySelection,
    enemyAllocation,
    enemyPlacementReport,
    ...(enemyConfig ? { enemyConfig } : {}),
    enemies,
    ...(sandboxPayload
      ? {
          gameMode: sandboxPayload.mode,
          isSandbox: true,
          sandboxConfig: sandboxPayload.config,
          sandboxSummary: sandboxPayload.summary,
          sandboxValidationReport,
        }
      : {}),
  };
}
