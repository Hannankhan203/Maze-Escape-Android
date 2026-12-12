/**
 * Reliable Unsaved-Progress Detection for THE ABYSS (Android / Expo)
 *
 * Computes a deterministic fingerprint from restorable gameplay state so
 * THE ABYSS can accurately determine whether loading another cloud save,
 * returning to the Start Screen, or signing out would discard meaningful
 * campaign progress.
 *
 * Pure JS module with no UI or gameplay-engine assumptions: accepts the live
 * gameplay state snapshot and optional live overrides cleanly.
 */

import {
  GAME_MODES,
  MAX_FLARE_AMMO,
  STARTING_FLARE_AMMO,
  normalizeFlareAmmo,
  normalizeFlareChamberLoaded,
  resolveFlareAmmoCap,
} from '../../services/cloudSaveService';

export const MIN_UNSAVED_ELAPSED_DELTA_MS = 3000;

function getSortedRemainingIds(entries) {
  if (!Array.isArray(entries)) return [];
  return entries
    .map((entry) => (typeof entry === 'string' ? entry : entry?.id || ''))
    .filter(Boolean)
    .sort();
}

function getSortedObjectEntries(obj) {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return [];
  return Object.keys(obj)
    .sort()
    .map((key) => [key, obj[key]]);
}

/**
 * Builds a deterministic fingerprint string representing all meaningful
 * restorable gameplay progress for a standard campaign session.
 */
export function createGameplayProgressFingerprint(state, options = {}) {
  if (!state || typeof state !== 'object' || Array.isArray(state)) {
    return '';
  }

  const resolvedBattery = Number.isFinite(options.liveBattery)
    ? options.liveBattery
    : Number(state.battery) || 0;

  const remainingItemIds = Array.isArray(state.remainingItemIds)
    ? [...state.remainingItemIds].sort()
    : getSortedRemainingIds(state.items);

  const remainingKeycardIds = Array.isArray(state.remainingKeycardIds)
    ? [...state.remainingKeycardIds].sort()
    : getSortedRemainingIds(state.keycards);

  const completedLevelKeys =
    state.completedLevelScores &&
    typeof state.completedLevelScores === 'object' &&
    !Array.isArray(state.completedLevelScores)
      ? Object.keys(state.completedLevelScores)
          .sort()
          .map((k) => [k, state.completedLevelScores[k]?.score ?? 0])
      : [];

  const maxFlareAmmoCap = resolveFlareAmmoCap(
    state.maxFlareAmmo ?? MAX_FLARE_AMMO
  );
  const resolvedFlareAmmo = normalizeFlareAmmo(
    state.flareAmmo,
    maxFlareAmmoCap,
    STARTING_FLARE_AMMO
  );

  const snapshot = {
    baseSeed: state.baseSeed ?? null,
    seed: state.seed ?? null,
    currentLevel: state.currentLevel ?? 1,
    levelsCompleted: state.levelsCompleted ?? 0,
    highestLevelReached: state.highestLevelReached ?? 1,
    objectivesEnabled: state.objectivesEnabled !== false,
    row: state.playerPos?.row ?? null,
    col: state.playerPos?.col ?? null,
    health: Math.round((Number(state.health) || 0) * 10) / 10,
    maxHealth: Math.round((Number(state.maxHealth) || 100) * 10) / 10,
    battery: Math.round(resolvedBattery),
    flareAmmo: resolvedFlareAmmo,
    maxFlareAmmo: maxFlareAmmoCap,
    chamberLoaded: normalizeFlareChamberLoaded(
      typeof options.liveChamberLoaded === 'boolean'
        ? options.liveChamberLoaded
        : state.chamberLoaded,
      resolvedFlareAmmo
    ),
    damageTaken: state.damageTaken ?? 0,
    hitsTaken: state.hitsTaken ?? 0,
    hasWon: Boolean(state.hasWon),
    isGameOver: Boolean(state.isGameOver),
    itemsCollected: state.itemsCollected ?? 0,
    shardsCollected: state.shardsCollected ?? 0,
    keysCollected: state.keysCollected ?? 0,
    isExitLocked: Boolean(state.isExitLocked),
    remainingItemIds,
    remainingKeycardIds,
    inventory: getSortedObjectEntries(state.inventory),
    wardingCharmsCount: state.activeEffects?.wardingCharmsCount ?? 0,
    shardBonus: state.shardBonus ?? 0,
    collectibleBonus: state.collectibleBonus ?? 0,
    levelBaseCumulativeScore: state.levelBaseCumulativeScore ?? 0,
    cumulativeScore: state.cumulativeScore ?? 0,
    completedLevelKeys,
  };

  return JSON.stringify(snapshot);
}

/**
 * Checks whether a fresh (never-saved) standard gameplay session has
 * accumulated any meaningful gameplay progress.
 */
function hasMeaningfulFreshSessionActivity(
  state,
  elapsedMs,
  liveBattery,
  liveChamberLoaded
) {
  if (!state || typeof state !== 'object') return false;

  if ((state.currentLevel || 1) > 1) return true;
  if ((state.levelsCompleted || 0) > 0) return true;
  if ((state.itemsCollected || 0) > 0) return true;
  if ((state.shardsCollected || 0) > 0) return true;
  if ((state.keysCollected || 0) > 0) return true;
  if ((state.damageTaken || 0) > 0 || (state.hitsTaken || 0) > 0) return true;
  if ((state.cumulativeScore || 0) > 0 || (state.shardBonus || 0) > 0) {
    return true;
  }
  if (state.flareAmmo !== undefined && state.flareAmmo !== STARTING_FLARE_AMMO) {
    return true;
  }

  const maxFlareAmmoCap = resolveFlareAmmoCap(
    state.maxFlareAmmo ?? MAX_FLARE_AMMO
  );
  const resolvedChamberLoaded = normalizeFlareChamberLoaded(
    typeof liveChamberLoaded === 'boolean'
      ? liveChamberLoaded
      : state.chamberLoaded,
    normalizeFlareAmmo(state.flareAmmo, maxFlareAmmoCap, STARTING_FLARE_AMMO)
  );
  if (resolvedChamberLoaded !== (STARTING_FLARE_AMMO > 0)) {
    return true;
  }
  if (state.hasWon || state.isGameOver) return true;

  const startPos = state.maze?.start || state.startPos || null;
  if (
    startPos &&
    state.playerPos &&
    (state.playerPos.row !== startPos.row ||
      state.playerPos.col !== startPos.col)
  ) {
    return true;
  }

  const maxHealth = Number(state.maxHealth) || 100;
  if (Number.isFinite(state.health) && state.health < maxHealth) {
    return true;
  }

  const maxBattery = Number(state.maxBattery) || 100;
  const resolvedBattery = Number.isFinite(liveBattery)
    ? liveBattery
    : Number(state.battery);
  if (Number.isFinite(resolvedBattery) && resolvedBattery < maxBattery - 1) {
    return true;
  }

  if (Number.isFinite(elapsedMs) && elapsedMs >= MIN_UNSAVED_ELAPSED_DELTA_MS) {
    return true;
  }

  return false;
}

/**
 * Creates a baseline record corresponding to a just-saved or just-loaded run.
 */
export function createSavedBaseline({
  gameState,
  elapsedMs = 0,
  liveBattery,
  liveChamberLoaded,
} = {}) {
  const fingerprint = createGameplayProgressFingerprint(gameState, {
    liveBattery,
    liveChamberLoaded,
  });
  return {
    fingerprint,
    playtimeMs: Number.isFinite(elapsedMs) ? Math.max(0, Math.round(elapsedMs)) : 0,
  };
}

/**
 * Determines whether the player currently has unsaved gameplay progress that
 * would be lost by loading another save slot or abandoning the active session.
 */
export function hasUnsavedSessionProgress({
  isPlaying,
  gameState,
  elapsedMs = 0,
  liveBattery,
  liveChamberLoaded,
  savedBaseline = null,
} = {}) {
  if (!isPlaying || !gameState) {
    return false;
  }

  if (gameState.isSandbox || gameState.gameMode === GAME_MODES.SANDBOX) {
    return false;
  }

  const currentFingerprint = createGameplayProgressFingerprint(gameState, {
    liveBattery,
    liveChamberLoaded,
  });

  if (savedBaseline && typeof savedBaseline.fingerprint === 'string') {
    if (currentFingerprint !== savedBaseline.fingerprint) {
      return true;
    }
    const baselinePlaytime = Number.isFinite(savedBaseline.playtimeMs)
      ? savedBaseline.playtimeMs
      : 0;
    const deltaMs = Math.abs((Number(elapsedMs) || 0) - baselinePlaytime);
    return deltaMs >= MIN_UNSAVED_ELAPSED_DELTA_MS;
  }

  return hasMeaningfulFreshSessionActivity(
    gameState,
    elapsedMs,
    liveBattery,
    liveChamberLoaded
  );
}

/**
 * Returns structured unsaved-progress status including whether autosave is
 * currently enabled for the user's settings context.
 */
export function getUnsavedProgressStatus({
  isPlaying = false,
  gameState = null,
  elapsedMs = 0,
  liveBattery,
  liveChamberLoaded,
  savedBaseline = null,
  autosaveEnabled = true,
} = {}) {
  const hasUnsaved = hasUnsavedSessionProgress({
    isPlaying,
    gameState,
    elapsedMs,
    liveBattery,
    liveChamberLoaded,
    savedBaseline,
  });

  const currentFingerprint =
    isPlaying && gameState
      ? createGameplayProgressFingerprint(gameState, {
          liveBattery,
          liveChamberLoaded,
        })
      : '';

  const baselinePlaytimeMs = Number.isFinite(savedBaseline?.playtimeMs)
    ? savedBaseline.playtimeMs
    : 0;

  return {
    hasUnsavedProgress: hasUnsaved,
    hasSavedBaseline: Boolean(
      savedBaseline && typeof savedBaseline.fingerprint === 'string'
    ),
    currentFingerprint,
    elapsedDeltaMs:
      savedBaseline && typeof savedBaseline.fingerprint === 'string'
        ? Math.abs((Number(elapsedMs) || 0) - baselinePlaytimeMs)
        : Math.max(0, Number(elapsedMs) || 0),
    autosaveEnabled: Boolean(autosaveEnabled),
  };
}
