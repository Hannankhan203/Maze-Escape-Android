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
  MAX_SAVED_INCAPACITATED_ENEMIES,
  STARTING_FLARE_AMMO,
  WEAPON_SLOTS,
  normalizeFlareAmmo,
  normalizeFlareChamberLoaded,
  normalizeFlareEnemyType,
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
  const objectivesEnabled =
    meta.objectivesEnabled !== undefined
      ? Boolean(meta.objectivesEnabled)
      : maze?.objectivesEnabled !== false;
  const items = Array.isArray(maze?.collectibles?.items)
    ? maze.collectibles.items
    : [];
  let totalShards = 0;
  const remainingItemIds = [];
  for (let i = 0; i < items.length; i += 1) {
    const it = items[i];
    if (it?.id) remainingItemIds.push(it.id);
    if (it?.type === 'soul_shards') totalShards += 1;
  }
  const keycards =
    objectivesEnabled && Array.isArray(maze?.keycards) ? maze.keycards : [];
  const remainingKeycardIds = keycards.map((k) => k?.id).filter(Boolean);
  const isSandbox = Boolean(
    maze?.isSandbox ||
      meta?.isSandbox ||
      maze?.gameMode === GAME_MODES.SANDBOX ||
      meta?.gameMode === GAME_MODES.SANDBOX
  );
  const gameMode = isSandbox ? GAME_MODES.SANDBOX : GAME_MODES.STANDARD;
  const sandboxConfig = isSandbox
    ? (maze?.sandboxConfig ?? meta?.sandboxConfig ?? null)
    : null;

  return {
    gameMode,
    isSandbox,
    ...(sandboxConfig ? { sandboxConfig } : {}),
    currentLevel: meta.level ?? maze?.level ?? 1,
    levelsCompleted: 0,
    highestLevelReached: meta.level ?? maze?.level ?? 1,
    baseSeed: normalizeBaseSeed(meta.baseSeed ?? maze?.baseSeed ?? meta.seed ?? 1),
    seed: normalizeSeed(meta.seed ?? maze?.seed ?? meta.baseSeed ?? 1),
    objectivesEnabled,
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
    items,
    remainingItemIds,
    totalItems: items.length,
    itemsCollected: 0,
    shardsCollected: 0,
    totalShards,
    shardBonus: 0,
    nonShardCollectiblesCollected: 0,
    totalNonShardCollectibles: Math.max(0, items.length - totalShards),
    collectibleBonus: 0,
    keycards,
    remainingKeycardIds,
    totalKeys: keycards.length,
    keysCollected: 0,
    isExitLocked: Boolean(objectivesEnabled && keycards.length > 0),
    inventory: createInitialInventory(),
    activeEffects: createInitialActiveEffects(),
    levelBaseCumulativeScore: 0,
    cumulativeScore: 0,
    completedLevelScores: {},
  };
}

function normalizeIncapacitatedEnemiesList(rawList) {
  if (!Array.isArray(rawList) || rawList.length === 0) {
    return [];
  }
  const normalized = [];
  for (
    let i = 0;
    i < rawList.length && normalized.length < MAX_SAVED_INCAPACITATED_ENEMIES;
    i += 1
  ) {
    const entry = rawList[i];
    if (!entry || typeof entry !== 'object') continue;
    const remainingSec = Number(entry.remainingSec);
    if (!Number.isFinite(remainingSec) || remainingSec <= 0) continue;
    const type = normalizeFlareEnemyType(entry.type) || 'wraith';
    const rawDur = Number(entry.durationSec);
    const durationSec =
      Number.isFinite(rawDur) && rawDur > 0 ? rawDur : remainingSec;
    normalized.push({
      id: typeof entry.id === 'string' && entry.id.trim() ? entry.id.trim() : null,
      type,
      remainingSec: Number(remainingSec.toFixed(2)),
      durationSec: Number(Math.max(remainingSec, durationSec).toFixed(2)),
    });
  }
  return normalized;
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
  incapacitatedEnemies = null,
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

  const maxBattery = resolveMaxBattery(
    flashlightState?.maxBattery ?? base.maxBattery ?? DEFAULT_MAX_BATTERY
  );
  const battery = clampBattery(
    flashlightState?.battery !== undefined
      ? flashlightState.battery
      : base.battery !== undefined
        ? base.battery
        : maxBattery,
    maxBattery
  );

  const objectivesEnabled = base.objectivesEnabled !== false;
  const remainingItemIds = Array.isArray(base.items)
    ? base.items.map((item) => item?.id).filter(Boolean)
    : Array.isArray(base.remainingItemIds)
      ? base.remainingItemIds
      : [];
  const remainingKeycardIds = !objectivesEnabled
    ? []
    : Array.isArray(base.keycards)
      ? base.keycards.map((kc) => kc?.id).filter(Boolean)
      : Array.isArray(base.remainingKeycardIds)
        ? base.remainingKeycardIds
        : [];

  const safePlaytimeMs =
    Number.isFinite(playtimeMs) && playtimeMs >= 0 ? Math.round(playtimeMs) : 0;
  const serializedIncapacitated = Array.isArray(incapacitatedEnemies)
    ? normalizeIncapacitatedEnemiesList(incapacitatedEnemies)
    : normalizeIncapacitatedEnemiesList(base.incapacitatedEnemies);
  const isSandbox = Boolean(
    base?.isSandbox ||
      base?.gameMode === GAME_MODES.SANDBOX ||
      meta?.isSandbox ||
      maze?.isSandbox ||
      maze?.gameMode === GAME_MODES.SANDBOX ||
      meta?.gameMode === GAME_MODES.SANDBOX
  );
  const gameMode = isSandbox ? GAME_MODES.SANDBOX : GAME_MODES.STANDARD;

  const {
    sandboxConfig: baseSandboxConfig,
    sandboxPayload: _ignoredSandboxPayload,
    ...safeBase
  } = base;
  const resolvedSandboxConfig = isSandbox
    ? (baseSandboxConfig ?? meta?.sandboxConfig ?? maze?.sandboxConfig ?? null)
    : null;

  return {
    ...safeBase,
    gameMode,
    isSandbox,
    ...(isSandbox && resolvedSandboxConfig
      ? { sandboxConfig: resolvedSandboxConfig }
      : {}),
    baseSeed: normalizeBaseSeed(meta.baseSeed ?? base.baseSeed ?? 1),
    seed: normalizeSeed(meta.seed ?? base.seed ?? 1),
    currentLevel: base.currentLevel ?? meta.level ?? 1,
    objectivesEnabled,
    playerPos,
    lastDirection,
    battery,
    maxBattery,
    flareAmmo,
    maxFlareAmmo,
    chamberLoaded,
    incapacitatedEnemies: serializedIncapacitated,
    remainingItemIds,
    remainingKeycardIds,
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

  const maxBattery = resolveMaxBattery(gs.maxBattery);
  const battery = clampBattery(
    gs.battery !== undefined ? gs.battery : maxBattery,
    maxBattery
  );

  const restoredIncapacitated = normalizeIncapacitatedEnemiesList(
    Array.isArray(restoredData?.restoredIncapacitatedEnemies)
      ? restoredData.restoredIncapacitatedEnemies
      : Array.isArray(gs.restoredIncapacitatedEnemies)
        ? gs.restoredIncapacitatedEnemies
        : gs.incapacitatedEnemies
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
    incapacitatedEnemies: restoredIncapacitated,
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
    generateMaze: ({ level, baseSeed, seed, objectivesEnabled }) =>
      generateMaze({
        level,
        baseSeed,
        seed,
        ...(typeof objectivesEnabled === 'boolean'
          ? { objectivesEnabled }
          : {}),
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
