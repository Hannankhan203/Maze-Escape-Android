/**
 * Android Cloud Save Snapshot & Restoration Adapters for THE ABYSS.
 *
 * Bridges the existing native procedural maze generator (`generateMaze`),
 * BFS pathfinder (`findShortestPath`), world coordinate mapping (`worldCoords`),
 * Flare Gun config (`flareGunConfig`), and Three.js `NativeSceneSession`
 * persistence snapshot format with `cloudSaveService` and `cloudSaveRestoration`
 * without duplicating any Firebase schemas or validation rules.
 */

import { CELL_TYPES } from '../generation/mazeConfig';
import { generateMaze } from '../generation/mazeGenerator';
import { findShortestPath } from '../generation/pathfinder';
import {
  MAX_FLARE_AMMO,
  STARTING_FLARE_AMMO,
  WEAPON_SLOTS,
  normalizeFlareAmmo,
  normalizeFlareChamberLoaded,
  resolveEnemyIncapacitationDuration,
  resolveFlareAmmoCap,
} from '../mechanics/flareGunConfig';
import {
  createInitialActiveEffects,
  createInitialInventory,
} from '../mechanics/collectiblesConfig';
import {
  DEFAULT_MAX_BATTERY,
  clampBattery,
  resolveMaxBattery,
} from '../mechanics/flashlightConfig';
import {
  DEFAULT_MAX_BATTERY,
  clampBattery,
} from '../mechanics/flashlightConfig';
import { gridToWorld3D, worldToGrid } from '../world/worldCoords';
import {
  GAME_MODES,
  normalizeBaseSeed,
  normalizeSeed,
} from '../../services/cloudSaveService';

function directionFromYaw(yaw) {
  if (!Number.isFinite(yaw)) return 'down';
  const normalized = ((yaw % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
  if (normalized >= Math.PI * 0.25 && normalized < Math.PI * 0.75) {
    return 'right';
  }
  if (normalized >= Math.PI * 0.75 && normalized < Math.PI * 1.25) {
    return 'up';
  }
  if (normalized >= Math.PI * 1.25 && normalized < Math.PI * 1.75) {
    return 'left';
  }
  return 'down';
}

function yawFromDirection(direction) {
  switch (direction) {
    case 'up':
      return Math.PI;
    case 'right':
      return Math.PI * 0.5;
    case 'left':
      return Math.PI * 1.5;
    case 'down':
    default:
      return 0;
  }
}

export function createInitialAndroidSessionProgress(mazeSceneData) {
  const maze = mazeSceneData?.maze || null;
  const meta = mazeSceneData?.metadata || {};
  const startPos = maze?.start
    ? { row: maze.start.row, col: maze.start.col }
    : { row: 1, col: 1 };

  return {
    gameMode: GAME_MODES.STANDARD,
    isSandbox: false,
    currentLevel: meta.level ?? 1,
    levelsCompleted: 0,
    highestLevelReached: meta.level ?? 1,
    baseSeed: normalizeBaseSeed(meta.baseSeed ?? meta.seed ?? 1),
    seed: normalizeSeed(meta.seed ?? meta.baseSeed ?? 1),
    objectivesEnabled: false,
    playerPos: startPos,
    lastDirection: 'down',
    health: 100,
    maxHealth: 100,
    battery: 100,
    maxBattery: 100,
    flareAmmo: STARTING_FLARE_AMMO,
    maxFlareAmmo: MAX_FLARE_AMMO,
    chamberLoaded: STARTING_FLARE_AMMO > 0,
    incapacitatedEnemies: [],
    damageTaken: 0,
    hitsTaken: 0,
    hasWon: false,
    isGameOver: false,
    remainingItemIds: [],
    totalItems: 0,
    itemsCollected: 0,
    shardsCollected: 0,
    totalShards: 0,
    shardBonus: 0,
    nonShardCollectiblesCollected: 0,
    totalNonShardCollectibles: 0,
    collectibleBonus: 0,
    remainingKeycardIds: [],
    totalKeys: 0,
    keysCollected: 0,
    isExitLocked: false,
    inventory: createInitialInventory(),
    activeEffects: createInitialActiveEffects(),
    levelBaseCumulativeScore: 0,
    cumulativeScore: 0,
    completedLevelScores: {},
  };
}

/**
 * Builds a schema-valid gameplay state snapshot from the live Android gameplay
 * session for `writeManualSave`, `unsavedProgress`, and `SaveLoadView`.
 */
export function buildLiveGameplaySaveState({
  mazeSceneData,
  playerSnapshot = null,
  weaponState = null,
  flashlightState = null,
  sessionProgress = null,
  playtimeMs = 0,
}) {
  const base =
    sessionProgress || createInitialAndroidSessionProgress(mazeSceneData);
  const maze = mazeSceneData?.maze || null;
  const meta = mazeSceneData?.metadata || {};

  let playerPos = base.playerPos ||
    (maze?.start ? { row: maze.start.row, col: maze.start.col } : { row: 1, col: 1 });
  let lastDirection = base.lastDirection || 'down';

  if (
    maze &&
    playerSnapshot?.position &&
    Number.isFinite(playerSnapshot.position.x) &&
    Number.isFinite(playerSnapshot.position.z)
  ) {
    const gridPos = worldToGrid(
      playerSnapshot.position.x,
      playerSnapshot.position.z,
      maze
    );
    if (
      gridPos &&
      maze.grid?.[gridPos.row]?.[gridPos.col] === CELL_TYPES.PATH
    ) {
      playerPos = gridPos;
    }
  }

  if (Number.isFinite(playerSnapshot?.yaw)) {
    lastDirection = directionFromYaw(playerSnapshot.yaw);
  }

  const maxFlareAmmo = resolveFlareAmmoCap(
    weaponState?.maxFlareAmmo ?? base.maxFlareAmmo ?? MAX_FLARE_AMMO
  );
  const flareAmmo = normalizeFlareAmmo(
    weaponState?.flareAmmo ?? base.flareAmmo,
    maxFlareAmmo,
    STARTING_FLARE_AMMO
  );
  const chamberLoaded = normalizeFlareChamberLoaded(
    typeof weaponState?.chamberLoaded === 'boolean'
      ? weaponState.chamberLoaded
      : base.chamberLoaded,
    flareAmmo
  );

  const rawMaxBattery =
    flashlightState?.maxBattery ?? base.maxBattery ?? DEFAULT_MAX_BATTERY;
  const maxBattery =
    Number.isFinite(rawMaxBattery) && rawMaxBattery > 0
      ? rawMaxBattery
      : DEFAULT_MAX_BATTERY;
  const battery = clampBattery(
    flashlightState?.battery !== undefined
      ? flashlightState.battery
      : base.battery !== undefined
        ? base.battery
        : maxBattery,
    maxBattery
  );

  const safePlaytimeMs =
    Number.isFinite(playtimeMs) && playtimeMs >= 0 ? Math.round(playtimeMs) : 0;

  return {
    ...base,
    gameMode: GAME_MODES.STANDARD,
    isSandbox: false,
    baseSeed: normalizeBaseSeed(meta.baseSeed ?? base.baseSeed ?? 1),
    seed: normalizeSeed(meta.seed ?? base.seed ?? 1),
    currentLevel: meta.level ?? base.currentLevel ?? 1,
    playerPos,
    lastDirection,
    battery,
    maxBattery,
    flareAmmo,
    maxFlareAmmo,
    chamberLoaded,
    playtimeMs: safePlaytimeMs,
    startPos: maze?.start
      ? { row: maze.start.row, col: maze.start.col }
      : { row: 1, col: 1 },
  };
}

/**
 * Converts a deterministically restored cloud save payload into the
 * `NativeSceneSession` persistence snapshot format so the 3D scene spawns
 * directly at the saved corridor position, facing direction, and Flare Gun load.
 */
export function buildPersistenceSnapshotFromRestoredState(restoredData) {
  const gs = restoredData?.gameState;
  const maze = gs?.maze;
  if (!gs || !maze) return null;

  const worldPos = gs.playerPos
    ? gridToWorld3D(gs.playerPos.row, gs.playerPos.col, maze, 0)
    : null;
  const yaw = yawFromDirection(gs.lastDirection);

  const maxFlareAmmo = resolveFlareAmmoCap(gs.maxFlareAmmo ?? MAX_FLARE_AMMO);
  const flareAmmo = normalizeFlareAmmo(
    gs.flareAmmo,
    maxFlareAmmo,
    STARTING_FLARE_AMMO
  );
  const chamberLoaded = normalizeFlareChamberLoaded(gs.chamberLoaded, flareAmmo);

  const maxBattery =
    Number.isFinite(gs.maxBattery) && gs.maxBattery > 0
      ? gs.maxBattery
      : DEFAULT_MAX_BATTERY;
  const battery = clampBattery(
    gs.battery !== undefined ? gs.battery : maxBattery,
    maxBattery
  );

  return {
    player: worldPos
      ? {
          position: { x: worldPos.x, y: 0, z: worldPos.z },
          yaw,
        }
      : null,
    weapon: {
      equippedSlot: WEAPON_SLOTS.EMPTY_HANDS,
      flareAmmo,
      maxFlareAmmo,
      chamberLoaded,
    },
    flashlight: {
      active: false,
      battery,
      maxBattery,
    },
  };
}

/**
 * Creates the restoration adapter bundle required by `seedRestoredGameState`
 * in `cloudSaveRestoration.js` using the existing Android maze generator and
 * BFS pathfinder.
 */
export function createAndroidRestorationAdapters({
  onApplyRestoredSave = null,
} = {}) {
  return {
    generateMaze: ({ level, baseSeed, seed }) =>
      generateMaze({
        level,
        baseSeed,
        seed,
      }),
    findShortestPath: (grid, start, goal) =>
      findShortestPath(grid, start, goal),
    isWalkableCell: (grid, row, col) =>
      Boolean(
        Array.isArray(grid) &&
          row >= 0 &&
          row < grid.length &&
          Array.isArray(grid[row]) &&
          col >= 0 &&
          col < grid[row].length &&
          grid[row][col] === CELL_TYPES.PATH
      ),
    pathCellValue: CELL_TYPES.PATH,
    resolveEnemyIncapacitationDuration,
    seedRestoredState: (restoredData) => {
      if (typeof onApplyRestoredSave === 'function') {
        return onApplyRestoredSave(restoredData);
      }
      return restoredData;
    },
  };
}
