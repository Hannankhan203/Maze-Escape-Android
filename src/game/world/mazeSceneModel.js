/**
 * Pure scene-data factory for procedural maze sessions in THE ABYSS Android.
 *
 * Bridges deterministic maze generation (`generateMaze`) and canonical world
 * coordinates (`worldCoords`) into a single immutable session payload without
 * coupling generation logic to React UI or Three.js rendering.
 */

import { generateMaze } from '../generation/mazeGenerator';
import {
  CELL_SIZE,
  PLAYER_RADIUS,
  WALL_HEIGHT,
  getMazeWorldBounds,
  gridToWorld3D,
} from './worldCoords';

/**
 * Creates a complete, immutable maze scene-data bundle for a gameplay launch.
 *
 * - Defaults to Level 1 (13 × 13, 52m × 52m world bounds).
 * - Reproduces the exact same maze whenever `seed` or `baseSeed` is supplied.
 * - Generates a fresh deterministic seed when neither is supplied.
 * - Accepts an already-generated `options.maze` to avoid duplicate generation.
 */
export function createMazeSceneData(options = {}) {
  const safeOptions = options && typeof options === 'object' ? options : {};
  const maze =
    safeOptions.maze &&
    typeof safeOptions.maze === 'object' &&
    Array.isArray(safeOptions.maze.grid)
      ? safeOptions.maze
      : generateMaze({
          level: safeOptions.level ?? 1,
          ...(safeOptions.seed !== undefined ? { seed: safeOptions.seed } : {}),
          ...(safeOptions.baseSeed !== undefined
            ? { baseSeed: safeOptions.baseSeed }
            : {}),
          ...(safeOptions.rows !== undefined ? { rows: safeOptions.rows } : {}),
          ...(safeOptions.cols !== undefined ? { cols: safeOptions.cols } : {}),
          ...(safeOptions.braidFactor !== undefined
            ? { braidFactor: safeOptions.braidFactor }
            : {}),
          ...(safeOptions.difficulty !== undefined
            ? { difficulty: safeOptions.difficulty }
            : {}),
          ...(safeOptions.progressionConfig !== undefined
            ? { progressionConfig: safeOptions.progressionConfig }
            : {}),
          ...(safeOptions.objectivesEnabled !== undefined
            ? { objectivesEnabled: safeOptions.objectivesEnabled }
            : {}),
          ...(safeOptions.collectibleConfig !== undefined
            ? { collectibleConfig: safeOptions.collectibleConfig }
            : {}),
          ...(safeOptions.collectibleOptions !== undefined
            ? { collectibleOptions: safeOptions.collectibleOptions }
            : {}),
          ...(safeOptions.flareAmmoConfig !== undefined
            ? { flareAmmoConfig: safeOptions.flareAmmoConfig }
            : {}),
          ...(safeOptions.propDensity !== undefined
            ? { propDensity: safeOptions.propDensity }
            : {}),
          ...(safeOptions.environmentalPropsEnabled !== undefined
            ? { environmentalPropsEnabled: safeOptions.environmentalPropsEnabled }
            : {}),
          ...(safeOptions.environmentalPropsConfig !== undefined
            ? { environmentalPropsConfig: safeOptions.environmentalPropsConfig }
            : {}),
          ...(safeOptions.hazardDecoysEnabled !== undefined
            ? { hazardDecoysEnabled: safeOptions.hazardDecoysEnabled }
            : {}),
          ...(safeOptions.hazardDecoysConfig !== undefined
            ? { hazardDecoysConfig: safeOptions.hazardDecoysConfig }
            : {}),
          ...(safeOptions.hazardsEnabled !== undefined
            ? { hazardsEnabled: safeOptions.hazardsEnabled }
            : {}),
          ...(safeOptions.hazardConfig !== undefined
            ? { hazardConfig: safeOptions.hazardConfig }
            : {}),
          ...(safeOptions.hazardOptions !== undefined
            ? { hazardOptions: safeOptions.hazardOptions }
            : {}),
          ...(safeOptions.hazards !== undefined
            ? { hazards: safeOptions.hazards }
            : {}),
          ...(safeOptions.hidingSpotsEnabled !== undefined
            ? { hidingSpotsEnabled: safeOptions.hidingSpotsEnabled }
            : {}),
          ...(safeOptions.hidingConfig !== undefined
            ? { hidingConfig: safeOptions.hidingConfig }
            : {}),
          ...(safeOptions.hidingSpotConfig !== undefined
            ? { hidingSpotConfig: safeOptions.hidingSpotConfig }
            : {}),
          ...(safeOptions.hidingSpotsConfig !== undefined
            ? { hidingSpotsConfig: safeOptions.hidingSpotsConfig }
            : {}),
          ...(safeOptions.hidingOptions !== undefined
            ? { hidingOptions: safeOptions.hidingOptions }
            : {}),
          ...(safeOptions.hidingSpots !== undefined
            ? { hidingSpots: safeOptions.hidingSpots }
            : {}),
          ...(safeOptions.enemiesEnabled !== undefined
            ? { enemiesEnabled: safeOptions.enemiesEnabled }
            : {}),
          ...(safeOptions.enemyConfig !== undefined
            ? { enemyConfig: safeOptions.enemyConfig }
            : {}),
          ...(safeOptions.enemyOptions !== undefined
            ? { enemyOptions: safeOptions.enemyOptions }
            : {}),
          ...(safeOptions.enemies !== undefined
            ? { enemies: safeOptions.enemies }
            : {}),
          ...(safeOptions.sandboxConfig !== undefined
            ? { sandboxConfig: safeOptions.sandboxConfig }
            : {}),
          ...(safeOptions.sandbox !== undefined
            ? { sandbox: safeOptions.sandbox }
            : {}),
        });

  const bounds = getMazeWorldBounds(maze);
  const startPosition = maze.start
    ? gridToWorld3D(maze.start.row, maze.start.col, maze, 0)
    : null;
  const exitPosition = maze.exit
    ? gridToWorld3D(maze.exit.row, maze.exit.col, maze, 0)
    : null;

  return Object.freeze({
    maze,
    metadata: Object.freeze({
      mazeId: maze.id,
      level: maze.level,
      seed: maze.seed,
      baseSeed: maze.baseSeed,
      rows: maze.rows,
      cols: maze.cols,
      braidFactor: maze.braidFactor,
      pathCount: maze.pathCount,
      shortestPathLength: Array.isArray(maze.shortestPath)
        ? maze.shortestPath.length
        : 0,
      parMoves: maze.parMoves,
      isValid: maze.isValid,
      objectivesEnabled: maze.objectivesEnabled !== false,
      isExitLockedByDefault: Boolean(maze.keycardMetadata?.isExitLockedByDefault),
      requiredKeys: Array.isArray(maze.keycards)
        ? maze.keycards.length
        : Number(maze.requiredKeys) || 0,
      collectibleCount: Array.isArray(maze.collectibles?.items)
        ? maze.collectibles.items.length
        : 0,
      environmentalPropCount: Array.isArray(maze.environmentalProps)
        ? maze.environmentalProps.length
        : 0,
      hazardCount: Array.isArray(maze.hazards) ? maze.hazards.length : 0,
      hazardSelectedTypes: Object.freeze(
        Array.isArray(maze.hazardSelection?.selectedTypes)
          ? [...maze.hazardSelection.selectedTypes]
          : []
      ),
      floorGrateCutoutCount: Array.isArray(maze.floorGrateCutouts)
        ? maze.floorGrateCutouts.length
        : 0,
      hazardDecoyCount: Number(maze.hazardDecoyReport?.totalPlaced) || 0,
      hidingSpotCount: Array.isArray(maze.hidingSpots)
        ? maze.hidingSpots.length
        : 0,
      hidingSpotSelectedTypes: Object.freeze(
        Array.isArray(maze.hidingSpotSelection?.selectedTypes)
          ? [...maze.hidingSpotSelection.selectedTypes]
          : []
      ),
      floorHatchCutoutCount: Array.isArray(maze.floorHatchCutouts)
        ? maze.floorHatchCutouts.length
        : 0,
      enemyCount: Array.isArray(maze.enemies) ? maze.enemies.length : 0,
      isSandbox: Boolean(maze.isSandbox),
      gameMode: maze.gameMode || (maze.isSandbox ? 'sandbox' : 'standard'),
      ...(maze.sandboxSummary ? { sandboxSummary: maze.sandboxSummary } : {}),
      ...(maze.sandboxValidationReport
        ? { sandboxValidationReport: maze.sandboxValidationReport }
        : {}),
    }),
    world: Object.freeze({
      cellSize: CELL_SIZE,
      wallHeight: WALL_HEIGHT,
      playerRadius: PLAYER_RADIUS,
      bounds: bounds ? Object.freeze(bounds) : null,
      startPosition: startPosition ? Object.freeze(startPosition) : null,
      exitPosition: exitPosition ? Object.freeze(exitPosition) : null,
    }),
  });
}
