/**
 * Deterministic Cloud Save Restoration for THE ABYSS (Android / Expo)
 *
 * Validates cloud save documents and deterministically reconstructs the playable
 * gameplay state via injectable gameplay adapters (`generateMaze`,
 * `findShortestPath`, `isWalkableCell`, `resolveSafePlayerPos`,
 * `buildInitialGameState`, `seedRestoredState`).
 *
 * Design guarantees:
 * - Pure and atomic: validates and reconstructs the entire state BEFORE any
 *   reducer dispatch or gameplay transition occurs.
 * - Never fabricates fake mazes, collision rules, or scoring formulas when the
 *   Android gameplay engine is not yet implemented — fails safely with
 *   structured error codes (`missing_gameplay_adapter`).
 * - Regenerates maze geometry, hazards, hiding spots, and enemy spawn anchors
 *   deterministically from { baseSeed, seed, currentLevel, objectivesEnabled }.
 * - Preserves playtimeMs, vitals, flare gun ammo/chamber state, inventory,
 *   active effects, incapacitated enemies, score history, and cumulativeScore.
 * - Resets excluded transient runtime state cleanly.
 */

import {
  ACTIVE_EFFECT_KEYS,
  CLOUD_SAVE_ERROR_CODES,
  CLOUD_SAVE_SCHEMA_VERSION,
  GAME_MODES,
  INVENTORY_COLLECTIBLE_TYPES,
  MAX_FLARE_AMMO,
  STARTING_FLARE_AMMO,
  createInitialActiveEffects,
  createInitialInventory,
  normalizeBaseSeed,
  normalizeFlareAmmo,
  normalizeFlareChamberLoaded,
  normalizeFlareEnemyType,
  normalizeLevel,
  normalizeReadSaveDocument,
  normalizeSeed,
  resolveEnemyIncapacitationDuration,
  resolveFlareAmmoCap,
  validateCloudSaveDocument,
} from '../../services/cloudSaveService';

const VALID_DIRECTIONS = Object.freeze(['up', 'down', 'left', 'right']);
const MAX_SCORE = 1000000000000;

export const CLOUD_SAVE_RESTORATION_ERROR_CODES = Object.freeze({
  INVALID_SAVE_DOCUMENT: 'invalid_save_document',
  UNSUPPORTED_SCHEMA: 'unsupported_schema',
  UNSUPPORTED_MODE: 'unsupported_mode',
  CORRUPTED_SAVE: CLOUD_SAVE_ERROR_CODES.CORRUPTED_SAVE,
  MISSING_GAMEPLAY_ADAPTER: 'missing_gameplay_adapter',
  MAZE_GENERATION_FAILED: 'maze_generation_failed',
  INVALID_PLAYER_POSITION: 'invalid_player_position',
  COLLECTIBLE_MISMATCH: 'collectible_mismatch',
  KEYCARD_MISMATCH: 'keycard_mismatch',
  SEEDING_FAILED: 'seeding_failed',
});

function createRestorationFailure(code, message, details = null) {
  return {
    ok: false,
    error: {
      code,
      message,
      ...(details ? { details } : {}),
    },
  };
}

function clampSafeScore(value) {
  const numeric = Number(value);
  if (!Number.isFinite(numeric) || numeric < 0) {
    return 0;
  }
  return Math.min(MAX_SCORE, Math.round(numeric));
}

function defaultIsWalkableWithPathValue(grid, row, col, pathCellValue) {
  if (!Array.isArray(grid) || row < 0 || row >= grid.length) {
    return false;
  }
  const rowArr = grid[row];
  if (!Array.isArray(rowArr) || col < 0 || col >= rowArr.length) {
    return false;
  }
  return rowArr[col] === pathCellValue;
}

function countSoulShards(items, soulShardsType = 'soul_shards') {
  if (!Array.isArray(items)) return 0;
  let count = 0;
  for (let i = 0; i < items.length; i += 1) {
    if (items[i]?.type === soulShardsType) {
      count += 1;
    }
  }
  return count;
}

function restoreInventoryFromSaved(rawInventory) {
  const restored = createInitialInventory();
  if (!rawInventory || typeof rawInventory !== 'object') {
    return restored;
  }
  for (let i = 0; i < INVENTORY_COLLECTIBLE_TYPES.length; i += 1) {
    const key = INVENTORY_COLLECTIBLE_TYPES[i];
    const val = rawInventory[key];
    if (typeof val === 'number' && Number.isFinite(val) && val >= 0) {
      restored[key] = Math.min(9999, Math.round(val));
    }
  }
  return restored;
}

function restoreActiveEffectsFromSaved(rawEffects) {
  const restored = createInitialActiveEffects();
  if (!rawEffects || typeof rawEffects !== 'object') {
    return restored;
  }
  for (let i = 0; i < ACTIVE_EFFECT_KEYS.length; i += 1) {
    const key = ACTIVE_EFFECT_KEYS[i];
    const val = rawEffects[key];
    if (typeof val === 'number' && Number.isFinite(val) && val >= 0) {
      restored[key] = Math.min(3600000, Math.round(val));
    }
  }
  return restored;
}

function restoreCompletedLevelScores(rawScores) {
  if (!rawScores || typeof rawScores !== 'object' || Array.isArray(rawScores)) {
    return {};
  }
  const restored = {};
  const entries = Object.entries(rawScores);
  for (let i = 0; i < entries.length; i += 1) {
    const [key, entry] = entries[i];
    const levelNum = Number(key);
    if (!Number.isInteger(levelNum) || levelNum < 1) continue;
    if (!entry || typeof entry !== 'object') continue;
    const score = clampSafeScore(entry.score);
    const stars = Math.max(0, Math.min(3, Math.round(Number(entry.stars) || 0)));
    const completionTimeMs = Math.max(
      0,
      Math.round(Number(entry.completionTimeMs) || 0)
    );
    const cumulativeScore = clampSafeScore(entry.cumulativeScore ?? score);
    restored[levelNum] = {
      level: levelNum,
      score,
      stars,
      completionTimeMs,
      cumulativeScore,
    };
  }
  return restored;
}

function restoreIncapacitatedEnemiesForMaze(
  rawEntries,
  maze,
  currentLevel,
  isDisabled,
  resolveDurationFn = null
) {
  if (isDisabled || !Array.isArray(rawEntries) || rawEntries.length === 0) {
    return [];
  }
  const mazeEnemies = Array.isArray(maze?.enemies) ? maze.enemies : [];
  if (mazeEnemies.length === 0) {
    return [];
  }

  const enemiesById = new Map();
  for (let i = 0; i < mazeEnemies.length; i += 1) {
    const enemy = mazeEnemies[i];
    const id = typeof enemy?.id === 'string' ? enemy.id.trim() : '';
    const canonicalType = normalizeFlareEnemyType(enemy?.type);
    if (id && canonicalType) {
      enemiesById.set(id, canonicalType);
    }
  }

  const restored = [];
  const seenIds = new Set();
  for (let i = 0; i < rawEntries.length; i += 1) {
    const entry = rawEntries[i];
    if (!entry || typeof entry !== 'object') continue;
    const id = typeof entry.id === 'string' ? entry.id.trim() : '';
    if (!id || seenIds.has(id)) continue;
    const expectedType = enemiesById.get(id);
    if (!expectedType) continue;

    const savedType = normalizeFlareEnemyType(entry.type);
    if (!savedType || savedType !== expectedType) continue;

    const rawRemaining = Number(entry.remainingSec);
    if (!Number.isFinite(rawRemaining) || rawRemaining <= 0) continue;

    const maxForLevel = resolveEnemyIncapacitationDuration(
      expectedType,
      currentLevel,
      resolveDurationFn
    );
    const rawDuration = Number(entry.durationSec);
    const safeDuration =
      Number.isFinite(rawDuration) && rawDuration > 0
        ? Math.round(
            Math.min(maxForLevel, Math.max(rawRemaining, rawDuration)) * 10
          ) / 10
        : maxForLevel;
    const safeRemaining = Math.round(Math.min(safeDuration, rawRemaining) * 10) / 10;
    if (!(safeRemaining > 0)) continue;

    seenIds.add(id);
    restored.push({
      id,
      type: expectedType,
      remainingSec: safeRemaining,
      durationSec: safeDuration,
    });
  }

  restored.sort((a, b) => a.id.localeCompare(b.id));
  return restored;
}

function resolveAdapters(options = {}) {
  const source =
    options?.adapters && typeof options.adapters === 'object'
      ? { ...options, ...options.adapters }
      : options || {};

  return {
    generateMaze:
      typeof source.generateMaze === 'function' ? source.generateMaze : null,
    findShortestPath:
      typeof source.findShortestPath === 'function'
        ? source.findShortestPath
        : null,
    isWalkableCell:
      typeof source.isWalkableCell === 'function' ? source.isWalkableCell : null,
    pathCellValue:
      source.pathCellValue !== undefined
        ? source.pathCellValue
        : source.CELL_TYPES?.PATH,
    resolveSafePlayerPos:
      typeof source.resolveSafePlayerPos === 'function'
        ? source.resolveSafePlayerPos
        : null,
    resolveEnemyIncapacitationDuration:
      typeof source.resolveEnemyIncapacitationDuration === 'function'
        ? source.resolveEnemyIncapacitationDuration
        : null,
    resolveScore:
      typeof source.resolveScore === 'function' ? source.resolveScore : null,
    buildInitialGameState:
      typeof source.buildInitialGameState === 'function'
        ? source.buildInitialGameState
        : null,
    seedRestoredState:
      typeof source.seedRestoredState === 'function'
        ? source.seedRestoredState
        : typeof source.dispatchRestore === 'function'
          ? source.dispatchRestore
          : typeof source.applyRestoredState === 'function'
            ? source.applyRestoredState
            : null,
    soulShardsType:
      typeof source.COLLECTIBLE_TYPES?.SOUL_SHARDS === 'string'
        ? source.COLLECTIBLE_TYPES.SOUL_SHARDS
        : 'soul_shards',
  };
}

/**
 * Validates and deterministically normalizes a cloud save document before any
 * gameplay reconstruction occurs. Requires no gameplay engine dependencies.
 */
export function validateAndNormalizeSaveForRestoration(saveDocument, options = {}) {
  if (
    !saveDocument ||
    typeof saveDocument !== 'object' ||
    Array.isArray(saveDocument)
  ) {
    return createRestorationFailure(
      CLOUD_SAVE_RESTORATION_ERROR_CODES.INVALID_SAVE_DOCUMENT,
      'The selected cloud save is missing or malformed.'
    );
  }

  const rawSchema = saveDocument.schemaVersion;
  if (
    rawSchema !== undefined &&
    rawSchema !== null &&
    (!Number.isInteger(rawSchema) ||
      rawSchema < 1 ||
      rawSchema > CLOUD_SAVE_SCHEMA_VERSION)
  ) {
    return createRestorationFailure(
      CLOUD_SAVE_RESTORATION_ERROR_CODES.UNSUPPORTED_SCHEMA,
      `This save uses schema version ${String(rawSchema)}, which is not supported by this version of THE ABYSS.`
    );
  }

  const rawGameState = saveDocument.gameState;
  if (
    Boolean(saveDocument.isSandbox) ||
    Boolean(saveDocument.sandboxConfig) ||
    Boolean(saveDocument.sandboxPayload) ||
    (saveDocument.gameMode !== undefined &&
      saveDocument.gameMode !== GAME_MODES.STANDARD) ||
    (rawGameState &&
      typeof rawGameState === 'object' &&
      (Boolean(rawGameState.isSandbox) ||
        (rawGameState.isSandbox !== undefined &&
          rawGameState.isSandbox !== false) ||
        Boolean(rawGameState.sandboxConfig) ||
        Boolean(rawGameState.sandboxPayload) ||
        (rawGameState.gameMode !== undefined &&
          rawGameState.gameMode !== GAME_MODES.STANDARD)))
  ) {
    return createRestorationFailure(
      CLOUD_SAVE_RESTORATION_ERROR_CODES.UNSUPPORTED_MODE,
      'Sandbox saves cannot be restored into standard campaign gameplay.'
    );
  }

  const slotId =
    typeof saveDocument.slotId === 'string' && saveDocument.slotId
      ? saveDocument.slotId
      : typeof options?.slotId === 'string'
        ? options.slotId
        : null;

  if (!slotId) {
    return createRestorationFailure(
      CLOUD_SAVE_RESTORATION_ERROR_CODES.INVALID_SAVE_DOCUMENT,
      'The cloud save document is missing its slotId.'
    );
  }

  const directValidation = validateCloudSaveDocument(
    saveDocument,
    slotId,
    saveDocument.slotType
  );
  if (directValidation.ok) {
    return {
      ok: true,
      data: saveDocument,
    };
  }

  const normalized = normalizeReadSaveDocument(slotId, saveDocument, options);
  if (!normalized) {
    return createRestorationFailure(
      CLOUD_SAVE_RESTORATION_ERROR_CODES.CORRUPTED_SAVE,
      directValidation.error?.message ||
        'The cloud save failed schema and integrity validation.'
    );
  }

  return {
    ok: true,
    data: normalized,
  };
}

/**
 * Validates and builds a safe integer checkpoint player coordinate without
 * fabricating maze traversal geometry.
 */
export function buildSafeCheckpointPlayerPos(playerPos, options = {}) {
  if (
    !playerPos ||
    typeof playerPos !== 'object' ||
    Array.isArray(playerPos) ||
    !Number.isInteger(playerPos.row) ||
    !Number.isInteger(playerPos.col) ||
    playerPos.row < 0 ||
    playerPos.col < 0 ||
    playerPos.row > 1000 ||
    playerPos.col > 1000 ||
    playerPos.row + playerPos.col > 2000
  ) {
    return createRestorationFailure(
      CLOUD_SAVE_RESTORATION_ERROR_CODES.INVALID_PLAYER_POSITION,
      'Saved player coordinates are outside valid grid bounds.'
    );
  }

  const candidate = {
    row: playerPos.row,
    col: playerPos.col,
  };

  if (options?.grid) {
    return resolveSafePlayerPos({
      savedPos: candidate,
      grid: options.grid,
      maze: options.maze,
      adapters: options.adapters || options,
    });
  }

  return {
    ok: true,
    data: candidate,
  };
}

/**
 * Validates a saved player coordinate against a regenerated maze grid via
 * injected walkability / spawn-safety gameplay adapters.
 */
export function resolveSafePlayerPos({
  savedPos,
  maze = null,
  grid = null,
  adapters = {},
} = {}) {
  if (
    !savedPos ||
    typeof savedPos !== 'object' ||
    !Number.isInteger(savedPos.row) ||
    !Number.isInteger(savedPos.col) ||
    savedPos.row < 0 ||
    savedPos.col < 0
  ) {
    return createRestorationFailure(
      CLOUD_SAVE_RESTORATION_ERROR_CODES.INVALID_PLAYER_POSITION,
      'Saved player coordinates are invalid or non-integer.'
    );
  }

  const resolved = resolveAdapters(adapters);
  const targetGrid = Array.isArray(grid) ? grid : maze?.grid;

  if (resolved.resolveSafePlayerPos) {
    try {
      const adapterPos = resolved.resolveSafePlayerPos({
        savedPos: { row: savedPos.row, col: savedPos.col },
        maze,
        grid: targetGrid,
      });
      if (
        !adapterPos ||
        !Number.isInteger(adapterPos.row) ||
        !Number.isInteger(adapterPos.col)
      ) {
        return createRestorationFailure(
          CLOUD_SAVE_RESTORATION_ERROR_CODES.INVALID_PLAYER_POSITION,
          'The saved player position is outside walkable corridors in the reconstructed maze.'
        );
      }
      return {
        ok: true,
        data: {
          row: adapterPos.row,
          col: adapterPos.col,
        },
      };
    } catch {
      return createRestorationFailure(
        CLOUD_SAVE_RESTORATION_ERROR_CODES.INVALID_PLAYER_POSITION,
        'Failed to verify player position inside the reconstructed maze.'
      );
    }
  }

  if (!Array.isArray(targetGrid) || targetGrid.length === 0) {
    return createRestorationFailure(
      CLOUD_SAVE_RESTORATION_ERROR_CODES.MISSING_GAMEPLAY_ADAPTER,
      'Cannot validate player coordinates without a regenerated maze grid.'
    );
  }

  if (resolved.isWalkableCell) {
    if (!resolved.isWalkableCell(targetGrid, savedPos.row, savedPos.col)) {
      return createRestorationFailure(
        CLOUD_SAVE_RESTORATION_ERROR_CODES.INVALID_PLAYER_POSITION,
        'The saved player position is outside walkable corridors in the reconstructed maze.'
      );
    }
    return {
      ok: true,
      data: {
        row: savedPos.row,
        col: savedPos.col,
      },
    };
  }

  if (resolved.pathCellValue !== undefined) {
    if (
      !defaultIsWalkableWithPathValue(
        targetGrid,
        savedPos.row,
        savedPos.col,
        resolved.pathCellValue
      )
    ) {
      return createRestorationFailure(
        CLOUD_SAVE_RESTORATION_ERROR_CODES.INVALID_PLAYER_POSITION,
        'The saved player position is outside walkable corridors in the reconstructed maze.'
      );
    }
    return {
      ok: true,
      data: {
        row: savedPos.row,
        col: savedPos.col,
      },
    };
  }

  return createRestorationFailure(
    CLOUD_SAVE_RESTORATION_ERROR_CODES.MISSING_GAMEPLAY_ADAPTER,
    'Walkability adapter (`isWalkableCell`, `pathCellValue`, or `resolveSafePlayerPos`) is required to validate restored coordinates.'
  );
}

/**
 * Validates a cloud save document and deterministically reconstructs the full
 * playable gameplay state using injected gameplay adapters.
 */
export function reconstructGameStateFromCloudSave(saveDocument, options = {}) {
  const validatedDoc = validateAndNormalizeSaveForRestoration(
    saveDocument,
    options
  );
  if (!validatedDoc.ok) {
    return validatedDoc;
  }

  const normalizedDoc = validatedDoc.data;
  const saved = normalizedDoc.gameState;
  const adapters = resolveAdapters(options);

  if (!adapters.generateMaze) {
    return createRestorationFailure(
      CLOUD_SAVE_RESTORATION_ERROR_CODES.MISSING_GAMEPLAY_ADAPTER,
      'Cannot reconstruct cloud save gameplay state because the Android maze generator adapter is not yet implemented.',
      { missingAdapters: ['generateMaze'] }
    );
  }

  const currentLevel = normalizeLevel(saved.currentLevel);
  const baseSeed = normalizeBaseSeed(saved.baseSeed);
  const seed = normalizeSeed(saved.seed);
  const objectivesEnabled = saved.objectivesEnabled !== false;

  // 1. Deterministically regenerate the maze from the saved world/level seeds
  let maze;
  try {
    maze = adapters.generateMaze({
      level: currentLevel,
      baseSeed,
      seed,
      objectivesEnabled,
    });
  } catch {
    return createRestorationFailure(
      CLOUD_SAVE_RESTORATION_ERROR_CODES.MAZE_GENERATION_FAILED,
      'Failed to reconstruct the facility layout from the saved seed.'
    );
  }

  if (
    !maze ||
    !Array.isArray(maze.grid) ||
    maze.grid.length === 0 ||
    !Array.isArray(maze.grid[0]) ||
    maze.validation?.valid === false
  ) {
    return createRestorationFailure(
      CLOUD_SAVE_RESTORATION_ERROR_CODES.MAZE_GENERATION_FAILED,
      'The reconstructed maze layout failed structural validation.'
    );
  }

  // 2. Validate saved player grid coordinates against the regenerated maze
  const posResult = resolveSafePlayerPos({
    savedPos: saved.playerPos,
    maze,
    grid: maze.grid,
    adapters,
  });
  if (!posResult.ok) {
    return posResult;
  }
  const playerPos = posResult.data;

  // 3. Reconstruct remaining collectibles from deterministic maze items + saved IDs
  const allMazeItems = Array.isArray(maze.collectibles?.items)
    ? maze.collectibles.items
    : [];
  const mazeItemIds = new Set(allMazeItems.map((item) => item?.id).filter(Boolean));

  let restoredItems;
  if (Array.isArray(saved.remainingItemIds)) {
    for (let i = 0; i < saved.remainingItemIds.length; i += 1) {
      if (!mazeItemIds.has(saved.remainingItemIds[i])) {
        return createRestorationFailure(
          CLOUD_SAVE_RESTORATION_ERROR_CODES.COLLECTIBLE_MISMATCH,
          'Saved collectible data does not match the reconstructed maze seed.'
        );
      }
    }
    const remainingItemIdSet = new Set(saved.remainingItemIds);
    restoredItems = allMazeItems
      .filter((item) => remainingItemIdSet.has(item.id))
      .map((item) => ({ ...item }));
  } else {
    restoredItems = allMazeItems.map((item) => ({ ...item }));
  }

  // 4. Reconstruct remaining keycards from deterministic maze keycards + saved IDs
  const allMazeKeycards =
    objectivesEnabled && Array.isArray(maze.keycards) ? maze.keycards : [];
  const mazeKeycardIds = new Set(
    allMazeKeycards.map((kc) => kc?.id).filter(Boolean)
  );

  let restoredKeycards;
  if (!objectivesEnabled) {
    restoredKeycards = [];
  } else if (Array.isArray(saved.remainingKeycardIds)) {
    for (let i = 0; i < saved.remainingKeycardIds.length; i += 1) {
      if (!mazeKeycardIds.has(saved.remainingKeycardIds[i])) {
        return createRestorationFailure(
          CLOUD_SAVE_RESTORATION_ERROR_CODES.KEYCARD_MISMATCH,
          'Saved keycard data does not match the reconstructed maze seed.'
        );
      }
    }
    const remainingKeycardIdSet = new Set(saved.remainingKeycardIds);
    restoredKeycards = allMazeKeycards
      .filter((kc) => remainingKeycardIdSet.has(kc.id))
      .map((kc) => ({ ...kc }));
  } else {
    restoredKeycards = allMazeKeycards.map((kc) => ({ ...kc }));
  }

  // 5. Derive consistent item/shard/keycard progression counters
  const totalItems = allMazeItems.length;
  const itemsCollected = Math.max(0, totalItems - restoredItems.length);
  const totalShards = countSoulShards(allMazeItems, adapters.soulShardsType);
  const remainingShards = countSoulShards(restoredItems, adapters.soulShardsType);
  const shardsCollected = Math.max(0, totalShards - remainingShards);
  const totalNonShardCollectibles = Math.max(0, totalItems - totalShards);
  const nonShardCollectiblesCollected = Math.max(
    0,
    itemsCollected - shardsCollected
  );

  const totalKeys = objectivesEnabled ? allMazeKeycards.length : 0;
  const keysCollected = objectivesEnabled
    ? Math.max(0, totalKeys - restoredKeycards.length)
    : 0;
  const isExitLocked = objectivesEnabled && restoredKeycards.length > 0;

  // 6. Restore vitals, weapon ammo, inventory, active effects, scoring, and echo path
  const maxHealth = Math.max(1, Number(saved.maxHealth) || 100);
  const health = Math.max(0, Math.min(maxHealth, Number(saved.health)));
  const maxBattery = Math.max(1, Number(saved.maxBattery) || 100);
  const battery = Math.max(0, Math.min(maxBattery, Number(saved.battery)));

  const maxFlareAmmo =
    saved.maxFlareAmmo === undefined
      ? MAX_FLARE_AMMO
      : Math.min(MAX_FLARE_AMMO, resolveFlareAmmoCap(saved.maxFlareAmmo));
  const flareAmmo =
    saved.flareAmmo === undefined
      ? Math.min(maxFlareAmmo, STARTING_FLARE_AMMO)
      : normalizeFlareAmmo(saved.flareAmmo, maxFlareAmmo, STARTING_FLARE_AMMO);
  const chamberLoaded = normalizeFlareChamberLoaded(
    typeof saved.chamberLoaded === 'boolean' ? saved.chamberLoaded : undefined,
    flareAmmo
  );

  const hasWon = Boolean(saved.hasWon);
  const isGameOver = Boolean(saved.isGameOver) || health <= 0;
  const restoredIncapacitatedEnemies = restoreIncapacitatedEnemiesForMaze(
    saved.incapacitatedEnemies,
    maze,
    currentLevel,
    hasWon || isGameOver,
    adapters.resolveEnemyIncapacitationDuration
  );

  const inventory = restoreInventoryFromSaved(saved.inventory);
  const activeEffects = isGameOver
    ? createInitialActiveEffects()
    : restoreActiveEffectsFromSaved(saved.activeEffects);

  let echoPath = [];
  if (
    !hasWon &&
    !isGameOver &&
    (activeEffects.echoRevealRemainingMs || 0) > 0 &&
    maze.exit
  ) {
    if (adapters.findShortestPath) {
      const pathResult = adapters.findShortestPath(
        maze.grid,
        playerPos,
        maze.exit
      );
      if (pathResult?.found && Array.isArray(pathResult.path)) {
        echoPath = pathResult.path;
      }
    } else if (options?.requirePathfinder) {
      return createRestorationFailure(
        CLOUD_SAVE_RESTORATION_ERROR_CODES.MISSING_GAMEPLAY_ADAPTER,
        'Pathfinder adapter (`findShortestPath`) is required to restore active Echo Reveal paths.',
        { missingAdapters: ['findShortestPath'] }
      );
    }
  }

  const levelsCompleted = Math.max(
    0,
    Math.round(Number(saved.levelsCompleted) || 0)
  );
  const highestLevelReached = Math.max(
    currentLevel,
    Math.round(Number(saved.highestLevelReached) || currentLevel)
  );
  const damageTaken = Math.max(0, Math.round(Number(saved.damageTaken) || 0));
  const hitsTaken = Math.max(0, Math.round(Number(saved.hitsTaken) || 0));
  const shardBonus = clampSafeScore(saved.shardBonus);
  const collectibleBonus = clampSafeScore(saved.collectibleBonus);
  const levelBaseCumulativeScore = clampSafeScore(saved.levelBaseCumulativeScore);
  const cumulativeScore = clampSafeScore(
    saved.cumulativeScore ?? levelBaseCumulativeScore
  );
  const completedLevelScores = restoreCompletedLevelScores(
    saved.completedLevelScores
  );
  const lastDirection = VALID_DIRECTIONS.includes(saved.lastDirection)
    ? saved.lastDirection
    : 'down';

  const playtimeMs = Math.max(
    0,
    Math.round(
      Number(saved.playtimeMs ?? normalizedDoc.metadata?.playtimeMs ?? 0) || 0
    )
  );

  const prevRunId = Number.isInteger(options.previousRunId)
    ? options.previousRunId
    : 0;
  const nextRunId = Math.max(1, prevRunId + 1);

  const reconstructedState = {
    gameMode: GAME_MODES.STANDARD,
    isSandbox: false,
    sandboxConfig: null,
    currentLevel,
    completedLevel: hasWon ? currentLevel : null,
    completedRunId: null,
    levelsCompleted,
    highestLevelReached,
    baseSeed,
    seed,
    maze,
    playerPos,
    hasWon,
    isGameOver,
    health,
    maxHealth,
    damageTaken,
    hitsTaken,
    battery,
    maxBattery,
    flareAmmo,
    maxFlareAmmo,
    chamberLoaded,
    restoredIncapacitatedEnemies,
    lastDirection,
    blockedBump: null,
    items: restoredItems,
    totalItems,
    itemsCollected,
    shardsCollected,
    totalShards,
    shardBonus,
    nonShardCollectiblesCollected,
    totalNonShardCollectibles,
    collectibleBonus,
    levelBaseCumulativeScore,
    cumulativeScore,
    completedLevelScores,
    lastLevelScoreSummary: null,
    objectivesEnabled,
    keycards: restoredKeycards,
    totalKeys,
    keysCollected,
    isExitLocked,
    inventory,
    activeEffects,
    echoPath,
    effects: [],
    runId: nextRunId,
    eventCounter: 0,
    recentActivationEventIds: [],
    lastEvent: null,
  };

  return {
    ok: true,
    data: {
      gameState: reconstructedState,
      playtimeMs,
      slotId: normalizedDoc.slotId,
      slotType: normalizedDoc.slotType,
      slotName: normalizedDoc.slotName,
      metadata: normalizedDoc.metadata,
    },
  };
}

/**
 * Reconstructs a validated cloud save and optionally maps it through the
 * gameplay reducer's initial-state builder adapter (`buildInitialGameState`).
 */
export function restoreCloudSaveToInitialState(saveDocument, options = {}) {
  const reconstructed = reconstructGameStateFromCloudSave(saveDocument, options);
  if (!reconstructed.ok) {
    return reconstructed;
  }

  const adapters = resolveAdapters(options);
  if (adapters.buildInitialGameState) {
    try {
      const builtState = adapters.buildInitialGameState(reconstructed.data);
      return {
        ok: true,
        data: {
          ...reconstructed.data,
          gameState: builtState,
        },
      };
    } catch (error) {
      return createRestorationFailure(
        CLOUD_SAVE_RESTORATION_ERROR_CODES.SEEDING_FAILED,
        error?.message || 'Failed to build initial gameplay state from cloud save.'
      );
    }
  }

  if (options?.requireInitialStateBuilder) {
    return createRestorationFailure(
      CLOUD_SAVE_RESTORATION_ERROR_CODES.MISSING_GAMEPLAY_ADAPTER,
      'Initial game state builder adapter (`buildInitialGameState`) is not available.',
      { missingAdapters: ['buildInitialGameState'] }
    );
  }

  return reconstructed;
}

/**
 * Atomically validates, reconstructs, and seeds a restored cloud save into
 * the gameplay engine via an injected seeding/dispatch adapter.
 */
export function seedRestoredGameState(saveDocument, options = {}) {
  const restored = restoreCloudSaveToInitialState(saveDocument, options);
  if (!restored.ok) {
    return restored;
  }

  const adapters = resolveAdapters(options);
  if (!adapters.seedRestoredState) {
    return createRestorationFailure(
      CLOUD_SAVE_RESTORATION_ERROR_CODES.MISSING_GAMEPLAY_ADAPTER,
      'Cannot seed restored save because the gameplay state seeding adapter is not registered.',
      { missingAdapters: ['seedRestoredState'] }
    );
  }

  try {
    const seedOutput = adapters.seedRestoredState(restored.data);
    return {
      ok: true,
      data: {
        ...restored.data,
        seededResult: seedOutput ?? null,
      },
    };
  } catch (error) {
    return createRestorationFailure(
      CLOUD_SAVE_RESTORATION_ERROR_CODES.SEEDING_FAILED,
      error?.message || 'Failed to apply restored cloud save into gameplay state.'
    );
  }
}
