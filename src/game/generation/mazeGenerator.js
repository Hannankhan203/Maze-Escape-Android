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
import { isValidHidingSpotType } from '../mechanics/hidingConfig';
import { createHidingSpotSpawnRecord } from '../mechanics/hidingSpotModel';
import {
  placeCollectiblesWithReport,
  placeFlareAmmoPickupsWithReport,
} from './collectiblePlacement';
import { KEYCARD_TYPE, placeKeycardsWithReport } from './keycardPlacement';
import { COLLECTIBLE_TYPES } from '../mechanics/collectiblesConfig';
import { placeEnvironmentalPropsWithReport } from './environmentalPropPlacement';
import { placeAllHazardDecoysWithReport } from './hazardDecoyPlacement';
import {
  placeHidingSpotsWithReport,
  resolveFloorHatchCutouts,
} from './hidingSpotPlacement';
import { placeEnemiesWithReport } from './enemyPlacement';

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

  let defaultRows = levelConfig.rows;
  let defaultCols = levelConfig.cols;
  let defaultBraid = levelConfig.braidFactor;
  if (diff === 'easy' || diff === 'small') {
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

  const collectibleConfig =
    safeOptions.collectibleConfig ??
    safeOptions.progressionConfig?.collectibles ??
    safeOptions.progressionConfig?.collectibleConfig ??
    safeOptions.progressionConfig?.collectibleProgression ??
    undefined;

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

  const hazards = Array.isArray(safeOptions.hazards) ? safeOptions.hazards : [];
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

  const keycardResult = placeKeycardsWithReport(
    { ...baseMaze, hazards },
    {
      collectibleAllocation,
      count: objectivesEnabled ? undefined : 0,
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
  });

  const collectibles = {
    items: collectiblesResult.items,
    coins: [],
    powerUps: [],
  };

  const hidingConfig =
    safeOptions.hidingConfig ??
    safeOptions.hidingSpotConfig ??
    safeOptions.hidingSpotsConfig ??
    safeOptions.progressionConfig?.hidingSpots ??
    safeOptions.progressionConfig?.hidingSpotConfig ??
    safeOptions.progressionConfig?.hidingSpotProgression ??
    undefined;
  const hidingSpotsEnabled =
    safeOptions.hidingSpotsEnabled !== false && hidingConfig?.enabled !== false;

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
    hazardSelection: null,
    hidingSpotAllocation: baseHidingSpotAllocation,
  });

  const hidingSpotAllocation = {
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

  const enemyConfig =
    safeOptions.enemyConfig ??
    safeOptions.enemyProgression ??
    safeOptions.progressionConfig?.enemies ??
    safeOptions.progressionConfig?.enemyConfig ??
    safeOptions.progressionConfig?.enemyProgression ??
    undefined;
  const enemiesEnabled =
    safeOptions.enemiesEnabled !== false && enemyConfig?.enabled !== false;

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
        fullySatisfied: true,
        failures: [],
      },
    };
  }
  const enemies = Array.isArray(enemyResult.enemies) ? enemyResult.enemies : [];
  const enemyPlacementReport = enemyResult.report;

  const flareAmmoResult = placeFlareAmmoPickupsWithReport(baseMaze, {
    level,
    baseSeed: resolvedBaseSeed ?? undefined,
    hazards,
    keycards,
    existingCollectibles: collectibles.items,
    hidingSpots,
    enemies,
    flareAmmoConfig: safeOptions.flareAmmoConfig,
  });

  if (flareAmmoResult.items.length > 0) {
    collectibles.items = [...collectibles.items, ...flareAmmoResult.items];
  }

  const requiredKeys = keycards.length;
  const requestedByCategory = {
    [KEYCARD_TYPE]: keycardResult.report.requestedCount,
    ...collectiblesResult.report.requestedByCategory,
    ...(flareAmmoResult.items.length > 0 ||
    flareAmmoResult.report.requestedCount > 0
      ? { [COLLECTIBLE_TYPES.FLARE_AMMO]: flareAmmoResult.report.requestedCount }
      : {}),
  };
  const placedByCategory = {
    [KEYCARD_TYPE]: keycardResult.report.placedCount,
    ...collectiblesResult.report.placedByCategory,
    ...(flareAmmoResult.items.length > 0 ||
    flareAmmoResult.report.requestedCount > 0
      ? { [COLLECTIBLE_TYPES.FLARE_AMMO]: flareAmmoResult.report.placedCount }
      : {}),
  };
  const missingByCategory = {
    [KEYCARD_TYPE]: keycardResult.report.missingCount,
    ...collectiblesResult.report.missingByCategory,
    ...(flareAmmoResult.items.length > 0 ||
    flareAmmoResult.report.requestedCount > 0
      ? { [COLLECTIBLE_TYPES.FLARE_AMMO]: flareAmmoResult.report.skippedCount }
      : {}),
  };

  const collectiblePlacementReport = {
    fullySatisfied:
      keycardResult.report.fullySatisfied &&
      collectiblesResult.report.fullySatisfied,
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
    keycardReport: keycardResult.report,
    itemReport: collectiblesResult.report,
    flareAmmoReport: flareAmmoResult.report,
    flareAmmoAllocation: flareAmmoResult.report.spawnPlan,
    failures: [
      ...keycardResult.report.failures,
      ...collectiblesResult.report.failures,
    ],
  };

  const propDensity =
    options?.propDensity ||
    options?.environmentalPropsConfig?.density ||
    'medium';
  const environmentalPropsEnabled =
    options?.environmentalPropsEnabled !== false &&
    options?.environmentalPropsConfig?.enabled !== false;
  const environmentalPropsResult = environmentalPropsEnabled
    ? placeEnvironmentalPropsWithReport(
        {
          ...baseMaze,
          hazards,
          keycards,
          collectibles,
          hidingSpots,
        },
        {
          density: propDensity,
          ...(options?.environmentalPropsConfig &&
          typeof options.environmentalPropsConfig === 'object'
            ? options.environmentalPropsConfig
            : {}),
          hazards,
          keycards,
          collectibles,
          hidingSpots,
        }
      )
    : {
        props: [],
        report: {
          requestedTotal: 0,
          placedTotal: 0,
          missingTotal: 0,
          requestedByType: {},
          placedByType: {},
          missingByType: {},
          failures: [],
          fullySatisfied: true,
        },
      };

  const hazardDecoysEnabled =
    options?.hazardDecoysEnabled !== false &&
    options?.hazardDecoysConfig?.enabled !== false;
  const hazardDecoysResult = hazardDecoysEnabled
    ? placeAllHazardDecoysWithReport(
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
      )
    : {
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

  return {
    ...baseMaze,
    objectivesEnabled,
    requiredKeys,
    keycardMetadata: {
      category: KEYCARD_TYPE,
      allocatedCount: keycardResult.report.allocatedCount,
      placedCount: keycards.length,
      requiredCount: requiredKeys,
      shortfallCount: keycardResult.report.shortfallCount,
      hadShortfall: keycardResult.report.hadShortfall,
      isExitLockedByDefault: requiredKeys > 0,
    },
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
    enemies,
  };
}
