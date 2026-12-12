/**
 * Cloud Save Service for THE ABYSS (Android / Expo)
 *
 * Implements strictly authenticated, slot-isolated Firestore cloud save
 * operations on the Firebase Spark free plan (Authentication + Cloud Firestore
 * point operations only; no Firebase Storage, no Cloud Functions, no realtime
 * listeners, no background polling, and no unbounded retry loops).
 *
 * Firestore document path:
 *   players/{authenticatedUid}/saves/{slotId}
 *
 * Allowed slot IDs:
 *   - Autosave: 'autosave' (slotType: 'autosave', slotNumber: null)
 *   - Manual:   'slot_1' .. 'slot_5' (slotType: 'manual', slotNumber: 1..5)
 *
 * Compatibility:
 *   Every document produced and validated by this service conforms strictly to
 *   reference/web-firebase/firestore.rules (isValidSaveDoc) and shares the exact
 *   schemaVersion 1 contract with the web version.
 */

import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  serverTimestamp,
  setDoc,
} from 'firebase/firestore';
import NetInfo from '@react-native-community/netinfo';
import {
  auth,
  db,
  firebaseConfigError,
  firebaseProjectId,
  firebaseStatus,
  firestoreDatabaseId,
  isFirebaseConfigured,
} from './firebase';

// ============================================================================
// Constants & Contracts (Aligned 1:1 with firestore.rules & Web Reference)
// ============================================================================

export const CLOUD_SAVE_SCHEMA_VERSION = 1;

export const GAME_MODES = Object.freeze({
  STANDARD: 'standard',
  SANDBOX: 'sandbox',
});

export const AUTOSAVE_SLOT_ID = 'autosave';

export const MANUAL_SLOT_IDS = Object.freeze([
  'slot_1',
  'slot_2',
  'slot_3',
  'slot_4',
  'slot_5',
]);

export const ALL_SLOT_IDS = Object.freeze([
  AUTOSAVE_SLOT_ID,
  ...MANUAL_SLOT_IDS,
]);

export const SLOT_TYPES = Object.freeze({
  MANUAL: 'manual',
  AUTOSAVE: 'autosave',
});

export const MAX_SAVE_DOCUMENT_BYTES = 65536;
export const MAX_SLOT_NAME_LENGTH = 64;
export const MAX_REMAINING_IDS = 512;
export const MAX_COMPLETED_LEVEL_SCORE_ENTRIES = 200;

export const MAX_FLARE_AMMO = 3;
export const STARTING_FLARE_AMMO = 1;
export const MAX_INCAPACITATION_DURATION_SECONDS = 90;
export const MAX_SAVED_INCAPACITATED_ENEMIES = 9;
export const VALID_FLARE_ENEMY_TYPES = Object.freeze([
  'wraith',
  'phantom',
  'revenant',
]);

export const INVENTORY_COLLECTIBLE_TYPES = Object.freeze([
  'health_capsule',
  'soul_shards',
  'spectral_compass',
  'phantom_veil',
  'energy_cell',
  'warding_charm',
  'time_fragment',
  'watchers_eye',
  'echo_pulse',
  'spirit_lantern',
  'echo_reveal',
]);

export const ACTIVE_EFFECT_KEYS = Object.freeze([
  'echoRevealRemainingMs',
  'phantomVeilRemainingMs',
  'spectralCompassRemainingMs',
  'wardingCharmsCount',
  'timeFragmentRemainingMs',
  'watchersEyeRemainingMs',
  'spiritLanternRemainingMs',
]);

const MAX_UINT32 = 4294967295;
const MAX_VITAL_CAP = 10000;
const MAX_LEVEL = 1000000;
const MAX_PLAYTIME_MS = 3153600000000;
const MAX_SCORE = 1000000000000;
const MAX_SCORE_AND_PLAYTIME_SUM = 5153600000000;
const MAX_COUNTERS_SUM = 2200041024;
const MAX_LEVELS_SUM = 2000000;
const MAX_PLAYER_POS_AXIS = 1000;
const MAX_PLAYER_POS_SUM = 2000;
const MAX_INVENTORY_COUNT = 9999;
const MAX_INVENTORY_SUM = 109989;
const MAX_ACTIVE_EFFECT_MS = 3600000;
const MAX_ACTIVE_EFFECTS_SUM = 25200000;
const MAX_SHARD_COUNT = 10000;
const MAX_KEY_COUNT = 512;
const MAX_SEED_STRING_LENGTH = 128;

const ALLOWED_ROOT_KEYS = Object.freeze([
  'schemaVersion',
  'slotId',
  'slotType',
  'slotNumber',
  'slotName',
  'createdAt',
  'updatedAt',
  'metadata',
  'gameState',
]);

const REQUIRED_ROOT_KEYS = Object.freeze([
  'schemaVersion',
  'slotId',
  'slotType',
  'slotName',
  'updatedAt',
  'metadata',
  'gameState',
]);

const REQUIRED_METADATA_KEYS = Object.freeze([
  'level',
  'playtimeMs',
  'score',
  'health',
]);

const ALLOWED_METADATA_KEYS = Object.freeze([
  'level',
  'playtimeMs',
  'score',
  'health',
  'battery',
  'keysCollected',
  'totalKeys',
  'shardsCollected',
  'totalShards',
  'levelsCompleted',
]);

const REQUIRED_GAME_STATE_KEYS = Object.freeze([
  'baseSeed',
  'seed',
  'currentLevel',
  'health',
  'maxHealth',
  'battery',
  'maxBattery',
]);

const ALLOWED_GAME_STATE_KEYS = Object.freeze([
  'gameMode',
  'baseSeed',
  'seed',
  'currentLevel',
  'levelsCompleted',
  'highestLevelReached',
  'objectivesEnabled',
  'playerPos',
  'lastDirection',
  'health',
  'maxHealth',
  'battery',
  'maxBattery',
  'flareAmmo',
  'maxFlareAmmo',
  'chamberLoaded',
  'incapacitatedEnemies',
  'damageTaken',
  'hitsTaken',
  'hasWon',
  'isGameOver',
  'remainingItemIds',
  'totalItems',
  'itemsCollected',
  'shardsCollected',
  'totalShards',
  'shardBonus',
  'nonShardCollectiblesCollected',
  'totalNonShardCollectibles',
  'collectibleBonus',
  'remainingKeycardIds',
  'totalKeys',
  'keysCollected',
  'isExitLocked',
  'inventory',
  'activeEffects',
  'levelBaseCumulativeScore',
  'cumulativeScore',
  'completedLevelScores',
  'playtimeMs',
]);

const VALID_DIRECTIONS = Object.freeze(['up', 'down', 'left', 'right']);

const FORBIDDEN_PAYLOAD_KEY_PATTERNS = Object.freeze([
  /^password$/i,
  /^apikey$/i,
  /^api_key$/i,
  /^secret$/i,
  /^privatekey$/i,
  /^private_key$/i,
  /^accesstoken$/i,
  /^access_token$/i,
  /^refreshtoken$/i,
  /^refresh_token$/i,
  /^idtoken$/i,
  /^id_token$/i,
  /^authorization$/i,
  /^credential$/i,
  /^maze$/i,
  /^grid$/i,
]);

const RUNTIME_MARKER_KEYS = Object.freeze([
  'isObject3D',
  'isMesh',
  'isScene',
  'isCamera',
  'isMaterial',
  'isBufferGeometry',
  'isGeometry',
  'isTexture',
  'isWebGLRenderer',
  'isAudio',
  'isLight',
]);

/**
 * Runtime-only properties deliberately excluded from cloud save documents.
 * Maze geometry, hazards, hiding spots, and enemy spawn anchors are regenerated
 * deterministically from { baseSeed, seed, currentLevel, objectivesEnabled }.
 */
export const NON_RESTORABLE_RUNTIME_FIELDS = Object.freeze([
  'maze',
  'grid',
  'echoPath',
  'effects',
  'blockedBump',
  'lastEvent',
  'eventCounter',
  'recentActivationEventIds',
  'lastLevelScoreSummary',
  'completedLevel',
  'completedRunId',
  'runId',
  'sandboxConfig',
  'threeSceneState',
  'playerSubCellTransform',
  'liveEnemyAiPositions',
  'hazardRuntimeCooldowns',
  'hidingSpotOccupancy',
  'audioEngineNodes',
  'uiModalState',
]);

export const CLOUD_SAVE_ERROR_CODES = Object.freeze({
  NOT_CONFIGURED: 'not_configured',
  UNAUTHENTICATED: 'unauthenticated',
  UID_MISMATCH: 'uid_mismatch',
  INVALID_SLOT: 'invalid_slot',
  SLOT_TYPE_MISMATCH: 'slot_type_mismatch',
  INVALID_PAYLOAD: 'invalid_payload',
  PAYLOAD_TOO_LARGE: 'payload_too_large',
  DUPLICATE_WRITE: 'duplicate_write',
  MISSING_SAVE: 'missing_save',
  CORRUPTED_SAVE: 'corrupted_save',
  PERMISSION_DENIED: 'permission_denied',
  NETWORK_OFFLINE: 'network_offline',
  QUOTA_EXCEEDED: 'quota_exceeded',
  UNEXPECTED: 'unexpected',
});

export const CLOUD_SAVE_OPERATION_STAGES = Object.freeze({
  COLLECTION_READ: 'collection_read',
  DOCUMENT_READ: 'document_read',
  PRELIMINARY_DOCUMENT_READ: 'preliminary_document_read',
  AUTOSAVE_WRITE: 'autosave_write',
  MANUAL_SAVE_WRITE: 'manual_save_write',
  MANUAL_SAVE_DELETE: 'manual_save_delete',
});

// Tracks active write/delete operations per `${uid}:${slotId}` to prevent
// overlapping duplicate writes to the same slot.
const inFlightSlotOperations = new Set();

// ============================================================================
// Pure Gameplay Schema Defaults & Normalizers
// ============================================================================

export function createInitialInventory() {
  const inventory = {};
  for (let i = 0; i < INVENTORY_COLLECTIBLE_TYPES.length; i += 1) {
    inventory[INVENTORY_COLLECTIBLE_TYPES[i]] = 0;
  }
  return inventory;
}

export function createInitialActiveEffects() {
  const effects = {};
  for (let i = 0; i < ACTIVE_EFFECT_KEYS.length; i += 1) {
    effects[ACTIVE_EFFECT_KEYS[i]] = 0;
  }
  return effects;
}

export function resolveFlareAmmoCap(rawMax) {
  const numeric = Number(rawMax);
  if (!Number.isFinite(numeric)) {
    return MAX_FLARE_AMMO;
  }
  return Math.max(1, Math.min(MAX_FLARE_AMMO, Math.round(numeric)));
}

export function normalizeFlareAmmo(
  rawAmmo,
  maxCap = MAX_FLARE_AMMO,
  fallback = STARTING_FLARE_AMMO
) {
  const safeCap = resolveFlareAmmoCap(maxCap);
  if (rawAmmo === undefined || rawAmmo === null) {
    return Math.max(0, Math.min(safeCap, Math.round(Number(fallback) || 0)));
  }
  const numeric = Number(rawAmmo);
  if (!Number.isFinite(numeric)) {
    return Math.max(0, Math.min(safeCap, Math.round(Number(fallback) || 0)));
  }
  return Math.max(0, Math.min(safeCap, Math.round(numeric)));
}

export function normalizeFlareChamberLoaded(rawChamberLoaded, flareAmmo) {
  const safeAmmo = Math.max(0, Math.round(Number(flareAmmo) || 0));
  if (safeAmmo <= 0) {
    return false;
  }
  if (typeof rawChamberLoaded === 'boolean') {
    return rawChamberLoaded;
  }
  return true;
}

export function normalizeFlareEnemyType(rawType) {
  if (typeof rawType !== 'string') {
    return null;
  }
  const normalized = rawType.trim().toLowerCase();
  return VALID_FLARE_ENEMY_TYPES.includes(normalized) ? normalized : null;
}

export function resolveEnemyIncapacitationDuration(
  _enemyType,
  _currentLevel = 1,
  resolveDurationFn = null
) {
  if (typeof resolveDurationFn === 'function') {
    const resolved = Number(resolveDurationFn(_enemyType, _currentLevel));
    if (Number.isFinite(resolved)) {
      return Math.max(
        1,
        Math.min(MAX_INCAPACITATION_DURATION_SECONDS, Math.round(resolved * 10) / 10)
      );
    }
  }
  return MAX_INCAPACITATION_DURATION_SECONDS;
}

export function normalizeLevel(rawLevel) {
  const numeric = Number(rawLevel);
  if (!Number.isFinite(numeric) || numeric < 1) {
    return 1;
  }
  return Math.min(MAX_LEVEL, Math.max(1, Math.floor(numeric)));
}

function hashSeedStringFNV1a(text) {
  let hash = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const unsigned = hash >>> 0;
  return unsigned === 0 ? 1 : unsigned;
}

export function normalizeBaseSeed(rawSeed) {
  if (typeof rawSeed === 'number' && Number.isFinite(rawSeed)) {
    const floored = Math.floor(rawSeed);
    if (floored >= 1 && floored <= MAX_UINT32) {
      return floored;
    }
    if (floored > MAX_UINT32) {
      const wrapped = floored % MAX_UINT32;
      return wrapped === 0 ? 1 : wrapped;
    }
    return 1;
  }
  if (typeof rawSeed === 'string') {
    const trimmed = rawSeed.trim();
    if (trimmed) {
      return hashSeedStringFNV1a(trimmed);
    }
  }
  return 1;
}

export function normalizeSeed(rawSeed) {
  if (typeof rawSeed === 'number' && Number.isInteger(rawSeed)) {
    if (rawSeed >= 0 && rawSeed <= MAX_UINT32) {
      return rawSeed;
    }
  }
  if (typeof rawSeed === 'string') {
    const trimmed = rawSeed.trim();
    if (trimmed && trimmed.length <= MAX_SEED_STRING_LENGTH) {
      return trimmed;
    }
  }
  return normalizeBaseSeed(rawSeed);
}

// ============================================================================
// Structured Result, Network & Error Helpers
// ============================================================================

function createSuccess(data) {
  return { ok: true, data };
}

function createFailure(code, message, options = {}) {
  const error = {
    code,
    message,
    retryable: Boolean(options.retryable),
  };
  if (options.firestoreCode) {
    error.firestoreCode = options.firestoreCode;
  }
  if (options.firestoreMessage) {
    error.firestoreMessage = options.firestoreMessage;
  }
  if (options.operationStage) {
    error.operationStage = options.operationStage;
  }
  if (options.stale === true) {
    error.stale = true;
  }
  if (options.cause !== undefined) {
    error.cause = options.cause;
  }
  if (options.details) {
    error.details = options.details;
  }
  return { ok: false, error };
}

function resolveNetInfoIsOnline(netState) {
  if (!netState) {
    return true;
  }
  // Treat null isInternetReachable as potentially online; only explicit false is offline.
  if (netState.isConnected === false || netState.isInternetReachable === false) {
    return false;
  }
  return true;
}

async function resolveCurrentNetworkOnline(options = {}) {
  if (options && options.isOnline === false) {
    return false;
  }
  if (options && options.isOnline === true) {
    return true;
  }
  if (typeof NetInfo?.fetch === 'function') {
    try {
      const netState = await NetInfo.fetch();
      return resolveNetInfoIsOnline(netState);
    } catch {
      return true;
    }
  }
  return true;
}

function isOfflineHint(context = {}) {
  return Boolean(context && context.isOnline === false);
}

const DIAGNOSTIC_DEDUPE_WINDOW_MS = 30000;
const MAX_DIAGNOSTIC_DEDUPE_ENTRIES = 64;
const recentDiagnosticTimestamps = new Map();

function resolveSafeDiagnosticSlotId(rawSlotId) {
  if (rawSlotId === 'collection') return 'collection';
  if (typeof rawSlotId === 'string' && ALL_SLOT_IDS.includes(rawSlotId)) {
    return rawSlotId;
  }
  return 'unknown';
}

function sanitizeFirestoreErrorMessage(rawMessage, requestedUid = null) {
  if (typeof rawMessage !== 'string') {
    return 'Unknown Firestore error';
  }
  let sanitized = rawMessage.replace(/\s+/g, ' ').trim();
  if (!sanitized) {
    return 'Unknown Firestore error';
  }
  if (typeof requestedUid === 'string' && requestedUid.trim().length >= 6) {
    sanitized = sanitized.split(requestedUid.trim()).join('[uid]');
  }
  const activeUid =
    typeof auth?.currentUser?.uid === 'string' ? auth.currentUser.uid.trim() : '';
  if (activeUid.length >= 6) {
    sanitized = sanitized.split(activeUid).join('[uid]');
  }
  sanitized = sanitized
    .replace(/players\/[^/\s,)]+/gi, 'players/[uid]')
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[redacted-email]')
    .replace(/Bearer\s+[A-Za-z0-9._~+/=-]+/gi, 'Bearer [redacted]')
    .replace(
      /eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g,
      '[redacted-token]'
    );
  if (sanitized.length > 240) {
    return `${sanitized.slice(0, 237)}...`;
  }
  return sanitized;
}

function resolveRuntimeDatabaseTarget() {
  const projectId =
    db?._databaseId?.projectId || firebaseProjectId || 'unconfigured';
  const databaseId = db
    ? db?._databaseId?.database || firestoreDatabaseId || '(default)'
    : firestoreDatabaseId || 'unconfigured';
  return { projectId, databaseId };
}

function logSafeCloudSaveDiagnostic({
  operationType,
  operationStage,
  slotId,
  firestoreCode,
  firestoreMessage,
  authMode,
  isAuthenticated,
  uidMatchesRequest,
  projectId,
  databaseId,
  writeMode = null,
  hasExistingDoc = null,
  preservedCreatedAt = null,
  createdAtKind = null,
  rootKeyCount = null,
  gameStateKeyCount = null,
  metadataKeyCount = null,
  remainingItemIdsCount = null,
  remainingKeycardIdsCount = null,
  incapacitatedEnemiesCount = null,
  sizeBytes = null,
  clientValidationOk = null,
}) {
  if (typeof console === 'undefined' || typeof console.warn !== 'function') {
    return;
  }

  const safeOperationType =
    typeof operationType === 'string' && operationType ? operationType : 'unknown';
  const safeOperationStage =
    typeof operationStage === 'string' && operationStage
      ? operationStage
      : 'unknown';
  const safeSlotId = resolveSafeDiagnosticSlotId(slotId);
  const safeFirestoreCode =
    typeof firestoreCode === 'string' && firestoreCode ? firestoreCode : 'unknown';
  const safeFirestoreMessage =
    typeof firestoreMessage === 'string' && firestoreMessage
      ? firestoreMessage
      : 'Unknown Firestore error';
  const safeAuthMode =
    authMode === 'anonymous' || authMode === 'authenticated' || authMode === 'none'
      ? authMode
      : 'none';
  const safeProjectId =
    typeof projectId === 'string' && projectId ? projectId : 'unconfigured';
  const safeDatabaseId =
    typeof databaseId === 'string' && databaseId ? databaseId : 'unconfigured';

  const now = Date.now();
  const dedupeKey = `${safeOperationStage}|${safeOperationType}|${safeSlotId}|${safeFirestoreCode}|${safeAuthMode}|${String(uidMatchesRequest)}|${String(writeMode)}`;
  const lastLoggedAt = recentDiagnosticTimestamps.get(dedupeKey);
  if (
    typeof lastLoggedAt === 'number' &&
    now - lastLoggedAt < DIAGNOSTIC_DEDUPE_WINDOW_MS
  ) {
    return;
  }

  if (recentDiagnosticTimestamps.size >= MAX_DIAGNOSTIC_DEDUPE_ENTRIES) {
    recentDiagnosticTimestamps.clear();
  }
  recentDiagnosticTimestamps.set(dedupeKey, now);

  console.warn('[The Abyss CloudSave] Firestore operation failed:', {
    operationType: safeOperationType,
    operationStage: safeOperationStage,
    slotId: safeSlotId,
    firestoreCode: safeFirestoreCode,
    firestoreMessage: safeFirestoreMessage,
    authMode: safeAuthMode,
    isAuthenticated: Boolean(isAuthenticated),
    uidMatchesRequest:
      typeof uidMatchesRequest === 'boolean' ? uidMatchesRequest : null,
    projectId: safeProjectId,
    databaseId: safeDatabaseId,
    ...(writeMode ? { writeMode } : {}),
    ...(typeof hasExistingDoc === 'boolean' ? { hasExistingDoc } : {}),
    ...(typeof preservedCreatedAt === 'boolean' ? { preservedCreatedAt } : {}),
    ...(createdAtKind ? { createdAtKind } : {}),
    ...(Number.isInteger(rootKeyCount) ? { rootKeyCount } : {}),
    ...(Number.isInteger(gameStateKeyCount) ? { gameStateKeyCount } : {}),
    ...(Number.isInteger(metadataKeyCount) ? { metadataKeyCount } : {}),
    ...(Number.isInteger(remainingItemIdsCount) ? { remainingItemIdsCount } : {}),
    ...(Number.isInteger(remainingKeycardIdsCount)
      ? { remainingKeycardIdsCount }
      : {}),
    ...(Number.isInteger(incapacitatedEnemiesCount)
      ? { incapacitatedEnemiesCount }
      : {}),
    ...(Number.isFinite(sizeBytes) ? { sizeBytes } : {}),
    ...(typeof clientValidationOk === 'boolean' ? { clientValidationOk } : {}),
  });
}

/**
 * Maps Firestore SDK / runtime errors to safe, user-facing cloud save error
 * objects without exposing tokens, UIDs, emails, or save payloads.
 */
export function mapFirestoreSaveError(
  error,
  operation = 'cloud save operation',
  context = {}
) {
  const rawCode =
    typeof error?.code === 'string' ? error.code.toLowerCase().trim() : '';
  const normalizedCode = rawCode.startsWith('firestore/')
    ? rawCode.slice('firestore/'.length)
    : rawCode;

  const currentUser = auth?.currentUser || null;
  const activeUid =
    typeof currentUser?.uid === 'string' ? currentUser.uid.trim() : '';
  const hasAuthenticatedContext = Boolean(
    isFirebaseConfigured && activeUid.length > 0
  );
  const authMode = hasAuthenticatedContext
    ? currentUser.isAnonymous
      ? 'anonymous'
      : 'authenticated'
    : 'none';
  const requestedUid =
    typeof context?.requestedUid === 'string' && context.requestedUid.trim()
      ? context.requestedUid.trim()
      : null;
  const uidMatchesRequest = requestedUid
    ? Boolean(activeUid && activeUid === requestedUid)
    : hasAuthenticatedContext;
  const operationType =
    typeof context?.operationType === 'string' && context.operationType
      ? context.operationType
      : operation;
  const operationStage =
    typeof context?.operationStage === 'string' && context.operationStage
      ? context.operationStage
      : 'unknown';
  const slotCategory =
    typeof context?.slotCategory === 'string' && context.slotCategory
      ? context.slotCategory
      : 'unspecified';
  const slotId = resolveSafeDiagnosticSlotId(context?.slotId);
  const firestoreMessage = sanitizeFirestoreErrorMessage(
    error?.message,
    requestedUid
  );
  const { projectId, databaseId } = resolveRuntimeDatabaseTarget();

  const structuralDiagnostics = {
    ...(context?.writeMode === 'create' || context?.writeMode === 'update'
      ? { writeMode: context.writeMode }
      : {}),
    ...(typeof context?.hasExistingDoc === 'boolean'
      ? { hasExistingDoc: context.hasExistingDoc }
      : {}),
    ...(typeof context?.preservedCreatedAt === 'boolean'
      ? { preservedCreatedAt: context.preservedCreatedAt }
      : {}),
    ...(typeof context?.createdAtKind === 'string' && context.createdAtKind
      ? { createdAtKind: context.createdAtKind }
      : {}),
    ...(Number.isInteger(context?.rootKeyCount)
      ? { rootKeyCount: context.rootKeyCount }
      : {}),
    ...(Number.isInteger(context?.gameStateKeyCount)
      ? { gameStateKeyCount: context.gameStateKeyCount }
      : {}),
    ...(Number.isInteger(context?.metadataKeyCount)
      ? { metadataKeyCount: context.metadataKeyCount }
      : {}),
    ...(Number.isInteger(context?.remainingItemIdsCount)
      ? { remainingItemIdsCount: context.remainingItemIdsCount }
      : {}),
    ...(Number.isInteger(context?.remainingKeycardIdsCount)
      ? { remainingKeycardIdsCount: context.remainingKeycardIdsCount }
      : {}),
    ...(Number.isInteger(context?.incapacitatedEnemiesCount)
      ? { incapacitatedEnemiesCount: context.incapacitatedEnemiesCount }
      : {}),
    ...(Number.isFinite(context?.sizeBytes) ? { sizeBytes: context.sizeBytes } : {}),
    ...(typeof context?.clientValidationOk === 'boolean'
      ? { clientValidationOk: context.clientValidationOk }
      : {}),
  };

  const diagnosticDetails = {
    operationType,
    operationStage,
    slotId,
    slotCategory,
    hasAuthenticatedContext,
    isAuthenticated: hasAuthenticatedContext,
    authMode,
    uidMatchesRequest,
    projectId,
    databaseId,
    firestoreCode: normalizedCode || undefined,
    firestoreMessage,
    ...structuralDiagnostics,
  };

  const recordAndFail = (code, message, retryable) => {
    logSafeCloudSaveDiagnostic({
      operationType,
      operationStage,
      slotId,
      firestoreCode: normalizedCode || code,
      firestoreMessage,
      authMode,
      isAuthenticated: hasAuthenticatedContext,
      uidMatchesRequest,
      projectId,
      databaseId,
      ...structuralDiagnostics,
    });
    return createFailure(code, message, {
      retryable,
      firestoreCode: normalizedCode || undefined,
      firestoreMessage,
      operationStage,
      cause: error,
      details: diagnosticDetails,
    });
  };

  if (normalizedCode === 'unauthenticated' || rawCode.startsWith('auth/')) {
    return recordAndFail(
      CLOUD_SAVE_ERROR_CODES.UNAUTHENTICATED,
      'Your sign-in session is no longer active. Sign in again to access cloud saves.',
      false
    );
  }

  if (normalizedCode === 'permission-denied') {
    if (!hasAuthenticatedContext) {
      return recordAndFail(
        CLOUD_SAVE_ERROR_CODES.UNAUTHENTICATED,
        'Cloud Firestore rejected this operation because no active sign-in session was available. Sign in again to access cloud saves.',
        false
      );
    }
    return recordAndFail(
      CLOUD_SAVE_ERROR_CODES.PERMISSION_DENIED,
      'Cloud Firestore rejected this operation because the current account session or save data was not accepted by the server security rules.',
      false
    );
  }

  if (normalizedCode === 'unavailable' || normalizedCode === 'deadline-exceeded') {
    return recordAndFail(
      CLOUD_SAVE_ERROR_CODES.NETWORK_OFFLINE,
      'Unable to reach cloud save storage right now. Check your network connection and try again.',
      true
    );
  }

  if (normalizedCode === 'resource-exhausted') {
    return recordAndFail(
      CLOUD_SAVE_ERROR_CODES.QUOTA_EXCEEDED,
      'Cloud save service quota has been reached temporarily. Please try again later.',
      true
    );
  }

  if (normalizedCode === 'not-found') {
    return recordAndFail(
      CLOUD_SAVE_ERROR_CODES.MISSING_SAVE,
      'The requested cloud save slot does not exist.',
      false
    );
  }

  if (normalizedCode === 'invalid-argument') {
    return recordAndFail(
      CLOUD_SAVE_ERROR_CODES.INVALID_PAYLOAD,
      'The cloud save data could not be accepted because it failed validation.',
      false
    );
  }

  if (normalizedCode === 'aborted' || normalizedCode === 'cancelled') {
    return recordAndFail(
      CLOUD_SAVE_ERROR_CODES.UNEXPECTED,
      `The ${operation} was interrupted before completion. Please try again.`,
      true
    );
  }

  if (isOfflineHint(context)) {
    return recordAndFail(
      CLOUD_SAVE_ERROR_CODES.NETWORK_OFFLINE,
      'You appear to be offline. Reconnect to the internet to use cloud saves.',
      true
    );
  }

  return recordAndFail(
    CLOUD_SAVE_ERROR_CODES.UNEXPECTED,
    `Cloud save failed during ${operation}. Please try again.`,
    true
  );
}

// ============================================================================
// Slot Validation & Isolation Helpers
// ============================================================================

export function isValidSlotId(slotId) {
  return typeof slotId === 'string' && ALL_SLOT_IDS.includes(slotId);
}

export function isManualSlotId(slotId) {
  return typeof slotId === 'string' && MANUAL_SLOT_IDS.includes(slotId);
}

export function isAutosaveSlotId(slotId) {
  return slotId === AUTOSAVE_SLOT_ID;
}

export function getExpectedSlotType(slotId) {
  if (isAutosaveSlotId(slotId)) return SLOT_TYPES.AUTOSAVE;
  if (isManualSlotId(slotId)) return SLOT_TYPES.MANUAL;
  return null;
}

export function getSlotNumber(slotId) {
  if (!isManualSlotId(slotId)) return null;
  const num = Number(slotId.slice('slot_'.length));
  return Number.isInteger(num) && num >= 1 && num <= 5 ? num : null;
}

export function getDefaultSlotName(slotId) {
  if (isAutosaveSlotId(slotId)) return 'Autosave';
  const slotNumber = getSlotNumber(slotId);
  if (slotNumber !== null) return `Save Slot ${slotNumber}`;
  return '';
}

function stripAsciiControlChars(text) {
  let out = '';
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    out += code <= 0x1f || code === 0x7f ? ' ' : text[i];
  }
  return out;
}

function sanitizeSlotName(rawName, slotId) {
  if (rawName === undefined || rawName === null) {
    return getDefaultSlotName(slotId);
  }
  if (typeof rawName !== 'string') {
    return null;
  }
  const cleaned = stripAsciiControlChars(rawName).trim();
  if (!cleaned) {
    return getDefaultSlotName(slotId);
  }
  if (cleaned.length > MAX_SLOT_NAME_LENGTH) {
    return null;
  }
  return cleaned;
}

// ============================================================================
// Authentication & Firestore Path Authority
// ============================================================================

/**
 * Strictly derives the owning player UID from Firebase Auth's active user.
 * Never trusts caller-supplied UIDs for data routing; optionally verifies
 * `expectedUid` against the active authenticated UID.
 */
function requireAuthenticatedContext(options = {}) {
  if (!isFirebaseConfigured || !auth || !db) {
    return createFailure(
      CLOUD_SAVE_ERROR_CODES.NOT_CONFIGURED,
      'Cloud saves are unavailable because Firebase is not configured in this environment.',
      {
        retryable: false,
        details: {
          firebaseStatus,
          reason: firebaseConfigError || 'missing_config',
        },
      }
    );
  }

  const currentUser = auth.currentUser;
  const uid = typeof currentUser?.uid === 'string' ? currentUser.uid.trim() : '';

  if (!uid) {
    return createFailure(
      CLOUD_SAVE_ERROR_CODES.UNAUTHENTICATED,
      'You must be signed in (including Firebase Guest Mode) to access cloud saves.',
      { retryable: false }
    );
  }

  const expectedUid =
    typeof options?.expectedUid === 'string' ? options.expectedUid.trim() : '';
  if (expectedUid && expectedUid !== uid) {
    return createFailure(
      CLOUD_SAVE_ERROR_CODES.UID_MISMATCH,
      'Authenticated account changed before cloud save operation could execute.',
      { retryable: false, stale: true }
    );
  }

  return createSuccess({
    uid,
    isAnonymous: Boolean(currentUser.isAnonymous),
  });
}

function verifyActiveUidUnchanged(expectedUid, operationLabel = 'cloud save operation') {
  const activeUid =
    typeof auth?.currentUser?.uid === 'string' ? auth.currentUser.uid.trim() : '';
  if (!activeUid) {
    return createFailure(
      CLOUD_SAVE_ERROR_CODES.UNAUTHENTICATED,
      `Sign-in session ended during ${operationLabel}.`,
      { retryable: false, stale: true }
    );
  }
  if (activeUid !== expectedUid) {
    return createFailure(
      CLOUD_SAVE_ERROR_CODES.UID_MISMATCH,
      `Authenticated user changed during ${operationLabel}.`,
      { retryable: false, stale: true }
    );
  }
  return null;
}

function getPlayerSavesCollectionRef(uid) {
  return collection(db, 'players', uid, 'saves');
}

function getSaveSlotDocRef(uid, slotId) {
  return doc(db, 'players', uid, 'saves', slotId);
}

function getSlotLockKey(uid, slotId) {
  return `${uid}:${slotId}`;
}

// ============================================================================
// Payload Sanitization, Size Estimation & Strict Validation
// ============================================================================

function isPlainObject(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return false;
  }
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function isFirestoreTimestampLike(value) {
  return Boolean(
    value &&
      typeof value === 'object' &&
      typeof value.toDate === 'function' &&
      typeof value.toMillis === 'function'
  );
}

function isValidStoredFirestoreTimestamp(value, maxMillis = null) {
  if (!isFirestoreTimestampLike(value)) return false;
  try {
    const ms = value.toMillis();
    if (typeof ms !== 'number' || !Number.isFinite(ms) || ms < 0) {
      return false;
    }
    if (typeof maxMillis === 'number' && Number.isFinite(maxMillis)) {
      return ms <= maxMillis;
    }
    return true;
  } catch {
    return false;
  }
}

function isServerTimestampSentinel(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return false;
  }
  if (value._methodName === 'serverTimestamp') {
    return true;
  }
  const ctorName = value.constructor?.name;
  return typeof ctorName === 'string' && ctorName.includes('FieldValue');
}

function hasRuntimeObjectMarkers(value) {
  if (!value || typeof value !== 'object') return false;
  for (let i = 0; i < RUNTIME_MARKER_KEYS.length; i += 1) {
    if (value[RUNTIME_MARKER_KEYS[i]] === true) {
      return true;
    }
  }
  return false;
}

function isForbiddenKeyName(key) {
  for (let i = 0; i < FORBIDDEN_PAYLOAD_KEY_PATTERNS.length; i += 1) {
    if (FORBIDDEN_PAYLOAD_KEY_PATTERNS[i].test(key)) {
      return true;
    }
  }
  return false;
}

function toFiniteNonNegativeInt(value, fallback = null) {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return fallback;
  }
  if (value < 0) return fallback;
  return Math.round(value);
}

function toFiniteNumber(value, fallback = null) {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return fallback;
  }
  return value;
}

function extractStringIdList(itemsOrIds, maxItems = MAX_REMAINING_IDS) {
  if (!Array.isArray(itemsOrIds)) return null;
  if (itemsOrIds.length > maxItems) return null;

  const seen = new Set();
  const ids = [];

  for (let i = 0; i < itemsOrIds.length; i += 1) {
    const entry = itemsOrIds[i];
    const rawId =
      typeof entry === 'string'
        ? entry
        : entry && typeof entry === 'object' && typeof entry.id === 'string'
          ? entry.id
          : null;

    if (!rawId || !rawId.trim() || rawId.length > 128 || rawId.includes('\n')) {
      return null;
    }
    const normalizedId = rawId.trim();
    if (!seen.has(normalizedId)) {
      seen.add(normalizedId);
      ids.push(normalizedId);
    }
  }

  return ids;
}

function sanitizeInventory(rawInventory) {
  const base = createInitialInventory();
  if (rawInventory === undefined || rawInventory === null) {
    return base;
  }
  if (!isPlainObject(rawInventory)) {
    return null;
  }

  let sum = 0;
  for (let i = 0; i < INVENTORY_COLLECTIBLE_TYPES.length; i += 1) {
    const key = INVENTORY_COLLECTIBLE_TYPES[i];
    if (key in rawInventory) {
      const count = toFiniteNonNegativeInt(rawInventory[key], null);
      if (count === null || count > MAX_INVENTORY_COUNT) {
        return null;
      }
      base[key] = count;
      sum += count;
    }
  }

  if (sum > MAX_INVENTORY_SUM) {
    return null;
  }

  return base;
}

function sanitizeActiveEffects(rawEffects) {
  const base = createInitialActiveEffects();
  if (rawEffects === undefined || rawEffects === null) {
    return base;
  }
  if (!isPlainObject(rawEffects)) {
    return null;
  }

  let sum = 0;
  for (let i = 0; i < ACTIVE_EFFECT_KEYS.length; i += 1) {
    const key = ACTIVE_EFFECT_KEYS[i];
    if (key in rawEffects) {
      const value = toFiniteNonNegativeInt(rawEffects[key], null);
      if (value === null || value > MAX_ACTIVE_EFFECT_MS) {
        return null;
      }
      base[key] = value;
      sum += value;
    }
  }

  if (sum > MAX_ACTIVE_EFFECTS_SUM) {
    return null;
  }

  return base;
}

function sanitizeCompletedLevelScores(rawScores) {
  if (rawScores === undefined || rawScores === null) {
    return {};
  }
  if (!isPlainObject(rawScores)) {
    return null;
  }

  const entries = Object.entries(rawScores);
  if (entries.length > MAX_COMPLETED_LEVEL_SCORE_ENTRIES) {
    return null;
  }

  const compact = {};
  for (let i = 0; i < entries.length; i += 1) {
    const [rawKey, entry] = entries[i];
    const levelNum = Number(rawKey);
    if (!Number.isInteger(levelNum) || levelNum < 1) {
      return null;
    }
    if (!isPlainObject(entry)) {
      return null;
    }

    const score = toFiniteNonNegativeInt(entry.score, null);
    const stars = toFiniteNonNegativeInt(entry.stars ?? 0, null);
    const completionTimeMs = toFiniteNonNegativeInt(entry.completionTimeMs ?? 0, null);
    const cumulativeScore = toFiniteNonNegativeInt(
      entry.cumulativeScore ?? entry.score ?? 0,
      null
    );

    if (
      score === null ||
      stars === null ||
      stars > 3 ||
      completionTimeMs === null ||
      cumulativeScore === null
    ) {
      return null;
    }

    compact[String(levelNum)] = {
      level: levelNum,
      score,
      stars,
      completionTimeMs,
      cumulativeScore,
    };
  }

  return compact;
}

const ALLOWED_INCAPACITATED_ENEMY_KEYS = Object.freeze([
  'id',
  'type',
  'remainingSec',
  'durationSec',
]);

function sanitizeIncapacitatedEnemies(
  rawList,
  currentLevel = 1,
  resolveDurationFn = null
) {
  if (rawList === undefined || rawList === null) {
    return [];
  }
  if (!Array.isArray(rawList) || rawList.length > MAX_SAVED_INCAPACITATED_ENEMIES) {
    return null;
  }

  const normalized = [];
  const seenIds = new Set();
  for (let i = 0; i < rawList.length; i += 1) {
    const entry = rawList[i];
    if (!isPlainObject(entry)) {
      return null;
    }
    const id = typeof entry.id === 'string' ? entry.id.trim() : '';
    if (!id || id.length > 64) {
      return null;
    }
    const enemyType = normalizeFlareEnemyType(entry.type);
    if (!enemyType) {
      return null;
    }
    const rawRemaining = toFiniteNumber(entry.remainingSec, null);
    if (rawRemaining === null || rawRemaining <= 0) {
      return null;
    }
    const maxForLevel = resolveEnemyIncapacitationDuration(
      enemyType,
      currentLevel,
      resolveDurationFn
    );
    const maxAllowedDuration = Math.min(
      MAX_INCAPACITATION_DURATION_SECONDS,
      Math.max(1, maxForLevel)
    );
    const rawDuration =
      entry.durationSec !== undefined
        ? toFiniteNumber(entry.durationSec, null)
        : maxAllowedDuration;
    if (
      rawDuration === null ||
      rawDuration < 1 ||
      rawDuration > MAX_INCAPACITATION_DURATION_SECONDS
    ) {
      return null;
    }
    if (rawRemaining > rawDuration + 0.05) {
      return null;
    }
    if (seenIds.has(id)) {
      continue;
    }
    seenIds.add(id);
    const durationSec =
      Math.round(Math.min(maxAllowedDuration, Math.max(1, rawDuration)) * 10) / 10;
    const remainingSec =
      Math.round(Math.max(0.1, Math.min(durationSec, rawRemaining)) * 10) / 10;
    normalized.push({
      id,
      type: enemyType,
      remainingSec,
      durationSec,
    });
  }

  normalized.sort((a, b) => a.id.localeCompare(b.id));
  return normalized;
}

function validateSavedIncapacitatedEnemies(rawList) {
  if (!Array.isArray(rawList) || rawList.length > MAX_SAVED_INCAPACITATED_ENEMIES) {
    return 'gameState.incapacitatedEnemies must be a bounded array.';
  }
  for (let i = 0; i < rawList.length; i += 1) {
    const entry = rawList[i];
    if (!isPlainObject(entry)) {
      return 'gameState.incapacitatedEnemies entries must be plain objects.';
    }
    const keys = Object.keys(entry);
    if (
      keys.length !== ALLOWED_INCAPACITATED_ENEMY_KEYS.length ||
      !keys.every((k) => ALLOWED_INCAPACITATED_ENEMY_KEYS.includes(k))
    ) {
      return 'gameState.incapacitatedEnemies entry has invalid fields.';
    }
    if (
      typeof entry.id !== 'string' ||
      entry.id.trim().length === 0 ||
      entry.id.length > 64
    ) {
      return 'gameState.incapacitatedEnemies entry id must be a non-empty string.';
    }
    if (!normalizeFlareEnemyType(entry.type)) {
      return 'gameState.incapacitatedEnemies entry type must be wraith, phantom, or revenant.';
    }
    if (
      typeof entry.durationSec !== 'number' ||
      !Number.isFinite(entry.durationSec) ||
      entry.durationSec < 1 ||
      entry.durationSec > MAX_INCAPACITATION_DURATION_SECONDS
    ) {
      return 'gameState.incapacitatedEnemies entry durationSec is out of bounds.';
    }
    if (
      typeof entry.remainingSec !== 'number' ||
      !Number.isFinite(entry.remainingSec) ||
      entry.remainingSec <= 0 ||
      entry.remainingSec > entry.durationSec
    ) {
      return 'gameState.incapacitatedEnemies entry remainingSec is out of bounds.';
    }
  }
  return null;
}

/**
 * Resolves numeric HUD score using an injected scoring adapter when available,
 * otherwise falling back strictly to the validated numeric `cumulativeScore`.
 */
function resolveSaveScoreFallback(cleanGameState, explicitScore, resolveScoreFn) {
  if (explicitScore !== undefined && explicitScore !== null) {
    return toFiniteNonNegativeInt(explicitScore, null);
  }
  if (typeof resolveScoreFn === 'function') {
    return toFiniteNonNegativeInt(resolveScoreFn({ state: cleanGameState }), null);
  }
  return toFiniteNonNegativeInt(
    cleanGameState?.cumulativeScore ?? cleanGameState?.levelBaseCumulativeScore ?? 0,
    null
  );
}

/**
 * Extracts a compact, deterministic, JSON-safe gameplay snapshot from THE ABYSS
 * game state, strictly excluding full maze grids, Three.js / native scene
 * graphs, audio nodes, transient animations, and sandbox state.
 */
export function buildCloudSaveGameState(rawState, options = {}) {
  if (!rawState || typeof rawState !== 'object' || Array.isArray(rawState)) {
    return createFailure(
      CLOUD_SAVE_ERROR_CODES.INVALID_PAYLOAD,
      'Game state is required to create a cloud save.'
    );
  }

  if (hasRuntimeObjectMarkers(rawState)) {
    return createFailure(
      CLOUD_SAVE_ERROR_CODES.INVALID_PAYLOAD,
      'Runtime rendering objects cannot be saved to cloud storage.'
    );
  }

  if (
    Boolean(rawState.isSandbox) ||
    Boolean(rawState.sandboxConfig) ||
    Boolean(rawState.sandboxPayload) ||
    (rawState.gameMode !== undefined && rawState.gameMode !== GAME_MODES.STANDARD)
  ) {
    return createFailure(
      CLOUD_SAVE_ERROR_CODES.INVALID_PAYLOAD,
      'Developer Sandbox sessions cannot be saved to standard cloud save slots.'
    );
  }

  if (
    typeof rawState.baseSeed !== 'number' ||
    !Number.isInteger(rawState.baseSeed) ||
    rawState.baseSeed < 1 ||
    rawState.baseSeed > MAX_UINT32
  ) {
    return createFailure(
      CLOUD_SAVE_ERROR_CODES.INVALID_PAYLOAD,
      `baseSeed must be an integer between 1 and ${MAX_UINT32}.`
    );
  }
  const baseSeed = rawState.baseSeed;

  let seed;
  if (typeof rawState.seed === 'number') {
    if (
      !Number.isInteger(rawState.seed) ||
      rawState.seed < 0 ||
      rawState.seed > MAX_UINT32
    ) {
      return createFailure(
        CLOUD_SAVE_ERROR_CODES.INVALID_PAYLOAD,
        `Numeric seed must be an integer between 0 and ${MAX_UINT32}.`
      );
    }
    seed = rawState.seed;
  } else if (typeof rawState.seed === 'string') {
    const trimmedSeed = rawState.seed.trim();
    if (!trimmedSeed || rawState.seed.length > MAX_SEED_STRING_LENGTH) {
      return createFailure(
        CLOUD_SAVE_ERROR_CODES.INVALID_PAYLOAD,
        `String seed must be non-empty and at most ${MAX_SEED_STRING_LENGTH} characters.`
      );
    }
    seed = trimmedSeed;
  } else {
    return createFailure(
      CLOUD_SAVE_ERROR_CODES.INVALID_PAYLOAD,
      'A valid unsigned 32-bit integer or non-empty string level seed is required.'
    );
  }

  const currentLevelRaw = Number(rawState.currentLevel);
  if (
    !Number.isInteger(currentLevelRaw) ||
    currentLevelRaw < 1 ||
    currentLevelRaw > MAX_LEVEL
  ) {
    return createFailure(
      CLOUD_SAVE_ERROR_CODES.INVALID_PAYLOAD,
      `currentLevel must be an integer between 1 and ${MAX_LEVEL}.`
    );
  }
  const currentLevel = normalizeLevel(currentLevelRaw);

  const maxHealth = toFiniteNumber(rawState.maxHealth, null);
  const health = toFiniteNumber(rawState.health, null);
  if (
    maxHealth === null ||
    maxHealth < 1 ||
    maxHealth > MAX_VITAL_CAP ||
    health === null ||
    health < 0
  ) {
    return createFailure(
      CLOUD_SAVE_ERROR_CODES.INVALID_PAYLOAD,
      `Valid finite health and maxHealth values (1-${MAX_VITAL_CAP}) are required.`
    );
  }
  const normalizedMaxHealth = Math.round(maxHealth * 100) / 100;
  const clampedHealth =
    Math.round(Math.min(normalizedMaxHealth, health) * 100) / 100;

  const maxBattery = toFiniteNumber(rawState.maxBattery, null);
  const battery = toFiniteNumber(rawState.battery, null);
  if (
    maxBattery === null ||
    maxBattery < 1 ||
    maxBattery > MAX_VITAL_CAP ||
    battery === null ||
    battery < 0
  ) {
    return createFailure(
      CLOUD_SAVE_ERROR_CODES.INVALID_PAYLOAD,
      `Valid finite battery and maxBattery values (1-${MAX_VITAL_CAP}) are required.`
    );
  }
  const normalizedMaxBattery = Math.round(maxBattery * 100) / 100;
  const clampedBattery =
    Math.round(Math.min(normalizedMaxBattery, battery) * 100) / 100;

  let normalizedMaxFlareAmmo = MAX_FLARE_AMMO;
  if (rawState.maxFlareAmmo !== undefined) {
    if (
      typeof rawState.maxFlareAmmo !== 'number' ||
      !Number.isInteger(rawState.maxFlareAmmo) ||
      rawState.maxFlareAmmo < 1 ||
      rawState.maxFlareAmmo > MAX_FLARE_AMMO
    ) {
      return createFailure(
        CLOUD_SAVE_ERROR_CODES.INVALID_PAYLOAD,
        `maxFlareAmmo must be an integer between 1 and ${MAX_FLARE_AMMO}.`
      );
    }
    normalizedMaxFlareAmmo = rawState.maxFlareAmmo;
  }

  let normalizedFlareAmmo = Math.min(normalizedMaxFlareAmmo, STARTING_FLARE_AMMO);
  if (rawState.flareAmmo !== undefined) {
    if (
      typeof rawState.flareAmmo !== 'number' ||
      !Number.isInteger(rawState.flareAmmo) ||
      rawState.flareAmmo < 0 ||
      rawState.flareAmmo > normalizedMaxFlareAmmo
    ) {
      return createFailure(
        CLOUD_SAVE_ERROR_CODES.INVALID_PAYLOAD,
        `flareAmmo must be an integer between 0 and ${normalizedMaxFlareAmmo}.`
      );
    }
    normalizedFlareAmmo = rawState.flareAmmo;
  }

  let normalizedChamberLoaded;
  if (rawState.chamberLoaded === undefined) {
    normalizedChamberLoaded = normalizeFlareChamberLoaded(
      undefined,
      normalizedFlareAmmo
    );
  } else if (typeof rawState.chamberLoaded !== 'boolean') {
    return createFailure(
      CLOUD_SAVE_ERROR_CODES.INVALID_PAYLOAD,
      'chamberLoaded must be a boolean when provided.'
    );
  } else {
    normalizedChamberLoaded = rawState.chamberLoaded && normalizedFlareAmmo > 0;
  }

  const incapacitatedEnemies = sanitizeIncapacitatedEnemies(
    rawState.incapacitatedEnemies,
    currentLevel,
    options?.resolveEnemyIncapacitationDuration
  );
  if (incapacitatedEnemies === null) {
    return createFailure(
      CLOUD_SAVE_ERROR_CODES.INVALID_PAYLOAD,
      'incapacitatedEnemies contains malformed or out-of-range entries.'
    );
  }

  const rawPos = rawState.playerPos;
  if (
    !rawPos ||
    typeof rawPos !== 'object' ||
    !Number.isInteger(rawPos.row) ||
    !Number.isInteger(rawPos.col) ||
    rawPos.row < 0 ||
    rawPos.row > MAX_PLAYER_POS_AXIS ||
    rawPos.col < 0 ||
    rawPos.col > MAX_PLAYER_POS_AXIS ||
    rawPos.row + rawPos.col > MAX_PLAYER_POS_SUM
  ) {
    return createFailure(
      CLOUD_SAVE_ERROR_CODES.INVALID_PAYLOAD,
      'A valid integer grid playerPos ({ row, col }) is required.'
    );
  }

  const lastDirection = VALID_DIRECTIONS.includes(rawState.lastDirection)
    ? rawState.lastDirection
    : 'down';

  const remainingItemSource = Array.isArray(rawState.remainingItemIds)
    ? rawState.remainingItemIds
    : Array.isArray(rawState.items)
      ? rawState.items
      : [];
  const remainingItemIds = extractStringIdList(remainingItemSource);
  if (remainingItemIds === null) {
    return createFailure(
      CLOUD_SAVE_ERROR_CODES.INVALID_PAYLOAD,
      'Collectible item identifiers must be valid non-empty strings within bounds.'
    );
  }

  const remainingKeycardSource = Array.isArray(rawState.remainingKeycardIds)
    ? rawState.remainingKeycardIds
    : Array.isArray(rawState.keycards)
      ? rawState.keycards
      : [];
  const remainingKeycardIds = extractStringIdList(remainingKeycardSource);
  if (remainingKeycardIds === null) {
    return createFailure(
      CLOUD_SAVE_ERROR_CODES.INVALID_PAYLOAD,
      'Keycard identifiers must be valid non-empty strings within bounds.'
    );
  }

  const inventory = sanitizeInventory(rawState.inventory);
  if (inventory === null) {
    return createFailure(
      CLOUD_SAVE_ERROR_CODES.INVALID_PAYLOAD,
      'Inventory data contains invalid or out-of-range counts.'
    );
  }

  const activeEffects = sanitizeActiveEffects(rawState.activeEffects);
  if (activeEffects === null) {
    return createFailure(
      CLOUD_SAVE_ERROR_CODES.INVALID_PAYLOAD,
      'Active effects data contains invalid or out-of-range durations.'
    );
  }

  const completedLevelScores = sanitizeCompletedLevelScores(
    rawState.completedLevelScores
  );
  if (completedLevelScores === null) {
    return createFailure(
      CLOUD_SAVE_ERROR_CODES.INVALID_PAYLOAD,
      'Completed level score history contains invalid entries.'
    );
  }

  const levelsCompleted = toFiniteNonNegativeInt(rawState.levelsCompleted ?? 0, 0);
  const highestLevelReached = Math.max(
    currentLevel,
    toFiniteNonNegativeInt(rawState.highestLevelReached ?? currentLevel, currentLevel)
  );
  if (levelsCompleted + highestLevelReached > MAX_LEVELS_SUM) {
    return createFailure(
      CLOUD_SAVE_ERROR_CODES.INVALID_PAYLOAD,
      'Level progression counters exceed supported bounds.'
    );
  }

  const damageTaken = toFiniteNonNegativeInt(rawState.damageTaken ?? 0, 0);
  const hitsTaken = toFiniteNonNegativeInt(rawState.hitsTaken ?? 0, 0);

  const totalItems = toFiniteNonNegativeInt(
    rawState.totalItems ?? remainingItemIds.length,
    remainingItemIds.length
  );
  const itemsCollected = toFiniteNonNegativeInt(rawState.itemsCollected ?? 0, 0);
  const shardsCollected = toFiniteNonNegativeInt(rawState.shardsCollected ?? 0, 0);
  const totalShards = toFiniteNonNegativeInt(
    rawState.totalShards ?? shardsCollected,
    shardsCollected
  );
  const shardBonus = toFiniteNonNegativeInt(rawState.shardBonus ?? 0, 0);
  const nonShardCollectiblesCollected = toFiniteNonNegativeInt(
    rawState.nonShardCollectiblesCollected ?? 0,
    0
  );
  const totalNonShardCollectibles = toFiniteNonNegativeInt(
    rawState.totalNonShardCollectibles ?? 0,
    0
  );
  const collectibleBonus = toFiniteNonNegativeInt(
    rawState.collectibleBonus ?? 0,
    0
  );

  const objectivesEnabled = rawState.objectivesEnabled !== false;
  const keysCollected = toFiniteNonNegativeInt(rawState.keysCollected ?? 0, 0);
  const totalKeys = toFiniteNonNegativeInt(
    rawState.totalKeys ?? Math.max(keysCollected, remainingKeycardIds.length),
    Math.max(keysCollected, remainingKeycardIds.length)
  );
  const isExitLocked = Boolean(
    rawState.isExitLocked ??
      (objectivesEnabled && totalKeys > 0 && keysCollected < totalKeys)
  );

  const levelBaseCumulativeScore = toFiniteNonNegativeInt(
    rawState.levelBaseCumulativeScore ?? 0,
    0
  );
  const cumulativeScore = toFiniteNonNegativeInt(
    rawState.cumulativeScore ?? levelBaseCumulativeScore,
    levelBaseCumulativeScore
  );

  const playtimeSource =
    options?.playtimeMs !== undefined ? options.playtimeMs : rawState.playtimeMs ?? 0;
  const playtimeMs = toFiniteNonNegativeInt(playtimeSource, null);
  if (playtimeMs === null || playtimeMs > MAX_PLAYTIME_MS) {
    return createFailure(
      CLOUD_SAVE_ERROR_CODES.INVALID_PAYLOAD,
      'playtimeMs must be a finite non-negative integer within bounds.'
    );
  }

  return createSuccess({
    gameMode: GAME_MODES.STANDARD,
    baseSeed,
    seed,
    currentLevel,
    levelsCompleted,
    highestLevelReached,
    objectivesEnabled,
    playerPos: {
      row: rawPos.row,
      col: rawPos.col,
    },
    lastDirection,
    health: clampedHealth,
    maxHealth: normalizedMaxHealth,
    battery: clampedBattery,
    maxBattery: normalizedMaxBattery,
    flareAmmo: normalizedFlareAmmo,
    maxFlareAmmo: normalizedMaxFlareAmmo,
    chamberLoaded: normalizedChamberLoaded,
    incapacitatedEnemies,
    damageTaken,
    hitsTaken,
    hasWon: Boolean(rawState.hasWon),
    isGameOver: Boolean(rawState.isGameOver),
    remainingItemIds,
    totalItems,
    itemsCollected,
    shardsCollected,
    totalShards,
    shardBonus,
    nonShardCollectiblesCollected,
    totalNonShardCollectibles,
    collectibleBonus,
    remainingKeycardIds,
    totalKeys,
    keysCollected,
    isExitLocked,
    inventory,
    activeEffects,
    levelBaseCumulativeScore,
    cumulativeScore,
    completedLevelScores,
    playtimeMs,
  });
}

/**
 * Compact extraction alias aligning with reference naming and Android prompt contracts.
 */
export function parseCompactCloudGameState(rawState, options = {}) {
  return buildCloudSaveGameState(rawState, options);
}

function normalizeHealthForMetadata(health, maxHealth) {
  if (maxHealth <= 0) return 0;
  const scaled = maxHealth === 100 ? health : (health / maxHealth) * 100;
  return Math.max(0, Math.min(100, Math.round(scaled)));
}

function measureUtf8StringBytes(str) {
  if (typeof TextEncoder !== 'undefined') {
    return new TextEncoder().encode(str).length;
  }
  let bytes = 0;
  for (let i = 0; i < str.length; i += 1) {
    const code = str.charCodeAt(i);
    if (code < 0x80) {
      bytes += 1;
    } else if (code < 0x800) {
      bytes += 2;
    } else if (code >= 0xd800 && code <= 0xdbff) {
      bytes += 4;
      i += 1;
    } else {
      bytes += 3;
    }
  }
  return bytes;
}

/**
 * Estimates UTF-8 byte size of a save document payload, replacing Firestore
 * timestamp sentinels with realistic ISO timestamp strings for accurate sizing.
 */
export function estimateDocumentSizeBytes(documentPayload) {
  let serialized;
  try {
    serialized = JSON.stringify(documentPayload, (_key, value) => {
      if (isServerTimestampSentinel(value)) {
        return '2026-01-01T00:00:00.000Z';
      }
      if (isFirestoreTimestampLike(value)) {
        return value.toDate().toISOString();
      }
      return value;
    });
  } catch {
    return Number.POSITIVE_INFINITY;
  }

  if (typeof serialized !== 'string') {
    return Number.POSITIVE_INFINITY;
  }

  return measureUtf8StringBytes(serialized);
}

function inspectPayloadSafety(value, path = 'root', seen = new Set(), depth = 0) {
  if (depth > 12) {
    return `Payload nesting exceeds maximum safe depth at ${path}.`;
  }

  if (value === null || typeof value === 'boolean' || typeof value === 'string') {
    return null;
  }

  if (typeof value === 'number') {
    if (!Number.isFinite(value)) {
      return `Non-finite number detected at ${path}.`;
    }
    return null;
  }

  if (
    typeof value === 'undefined' ||
    typeof value === 'function' ||
    typeof value === 'symbol' ||
    typeof value === 'bigint'
  ) {
    return `Unsupported value type (${typeof value}) detected at ${path}.`;
  }

  if (
    (path === 'root.updatedAt' || path === 'root.createdAt') &&
    (isServerTimestampSentinel(value) || isFirestoreTimestampLike(value))
  ) {
    return null;
  }

  if (hasRuntimeObjectMarkers(value)) {
    return `Non-serializable runtime/rendering object detected at ${path}.`;
  }

  if (seen.has(value)) {
    return `Circular reference detected at ${path}.`;
  }

  if (Array.isArray(value)) {
    seen.add(value);
    for (let i = 0; i < value.length; i += 1) {
      const err = inspectPayloadSafety(value[i], `${path}[${i}]`, seen, depth + 1);
      if (err) return err;
    }
    seen.delete(value);
    return null;
  }

  if (!isPlainObject(value)) {
    return `Unsupported class or host object detected at ${path}.`;
  }

  seen.add(value);
  const keys = Object.keys(value);
  for (let i = 0; i < keys.length; i += 1) {
    const key = keys[i];
    if (isForbiddenKeyName(key)) {
      return `Forbidden field "${key}" is not allowed in cloud save payloads (${path}.${key}).`;
    }
    const err = inspectPayloadSafety(value[key], `${path}.${key}`, seen, depth + 1);
    if (err) return err;
  }
  seen.delete(value);
  return null;
}

/**
 * Validates a complete cloud save document against both service invariants and
 * reference/web-firebase/firestore.rules (isValidSaveDoc) constraints.
 */
export function validateCloudSaveDocument(
  documentData,
  expectedSlotId,
  expectedSlotType
) {
  if (!isValidSlotId(expectedSlotId)) {
    return createFailure(
      CLOUD_SAVE_ERROR_CODES.INVALID_SLOT,
      `Invalid save slot ID "${String(expectedSlotId)}".`
    );
  }

  const slotTypeForId = getExpectedSlotType(expectedSlotId);
  if (expectedSlotType && expectedSlotType !== slotTypeForId) {
    return createFailure(
      CLOUD_SAVE_ERROR_CODES.SLOT_TYPE_MISMATCH,
      `Slot "${expectedSlotId}" expects slotType "${slotTypeForId}", received "${String(expectedSlotType)}".`
    );
  }

  if (!isPlainObject(documentData)) {
    return createFailure(
      CLOUD_SAVE_ERROR_CODES.INVALID_PAYLOAD,
      'Cloud save document must be a plain object.'
    );
  }

  const keys = Object.keys(documentData);
  for (let i = 0; i < REQUIRED_ROOT_KEYS.length; i += 1) {
    if (!keys.includes(REQUIRED_ROOT_KEYS[i])) {
      return createFailure(
        CLOUD_SAVE_ERROR_CODES.INVALID_PAYLOAD,
        `Cloud save document is missing required field "${REQUIRED_ROOT_KEYS[i]}".`
      );
    }
  }

  for (let i = 0; i < keys.length; i += 1) {
    if (!ALLOWED_ROOT_KEYS.includes(keys[i])) {
      return createFailure(
        CLOUD_SAVE_ERROR_CODES.INVALID_PAYLOAD,
        `Cloud save document contains disallowed root field "${keys[i]}".`
      );
    }
  }

  if (
    !Number.isInteger(documentData.schemaVersion) ||
    documentData.schemaVersion !== CLOUD_SAVE_SCHEMA_VERSION
  ) {
    return createFailure(
      CLOUD_SAVE_ERROR_CODES.INVALID_PAYLOAD,
      `schemaVersion must be integer ${CLOUD_SAVE_SCHEMA_VERSION}.`
    );
  }

  if (documentData.slotId !== expectedSlotId) {
    return createFailure(
      CLOUD_SAVE_ERROR_CODES.INVALID_SLOT,
      `Document slotId "${String(documentData.slotId)}" does not match target slot "${expectedSlotId}".`
    );
  }

  if (documentData.slotType !== slotTypeForId) {
    return createFailure(
      CLOUD_SAVE_ERROR_CODES.SLOT_TYPE_MISMATCH,
      `Document slotType "${String(documentData.slotType)}" does not match slot "${expectedSlotId}" ("${slotTypeForId}").`
    );
  }

  const expectedSlotNumber = getSlotNumber(expectedSlotId);
  if (!('slotNumber' in documentData)) {
    return createFailure(
      CLOUD_SAVE_ERROR_CODES.INVALID_SLOT,
      `Document for slot "${expectedSlotId}" must include slotNumber.`
    );
  }
  if (slotTypeForId === SLOT_TYPES.AUTOSAVE) {
    if (documentData.slotNumber !== null) {
      return createFailure(
        CLOUD_SAVE_ERROR_CODES.SLOT_TYPE_MISMATCH,
        'Autosave documents must set slotNumber to null.'
      );
    }
  } else if (documentData.slotNumber !== expectedSlotNumber) {
    return createFailure(
      CLOUD_SAVE_ERROR_CODES.INVALID_SLOT,
      `Manual slot "${expectedSlotId}" must have slotNumber ${expectedSlotNumber}.`
    );
  }

  if (
    typeof documentData.slotName !== 'string' ||
    documentData.slotName.trim().length === 0 ||
    documentData.slotName.length > MAX_SLOT_NAME_LENGTH
  ) {
    return createFailure(
      CLOUD_SAVE_ERROR_CODES.INVALID_PAYLOAD,
      `slotName must be a non-empty string up to ${MAX_SLOT_NAME_LENGTH} characters.`
    );
  }

  const validTimestampField = (val) =>
    (typeof val === 'string' && val.length > 0) ||
    isServerTimestampSentinel(val) ||
    isFirestoreTimestampLike(val);

  if (!validTimestampField(documentData.updatedAt)) {
    return createFailure(
      CLOUD_SAVE_ERROR_CODES.INVALID_PAYLOAD,
      'updatedAt must be a valid timestamp or ISO string.'
    );
  }

  if ('createdAt' in documentData && !validTimestampField(documentData.createdAt)) {
    return createFailure(
      CLOUD_SAVE_ERROR_CODES.INVALID_PAYLOAD,
      'createdAt must be a valid timestamp or ISO string when provided.'
    );
  }

  // Validate metadata (firestore.rules isValidMetadata)
  const metadata = documentData.metadata;
  if (!isPlainObject(metadata)) {
    return createFailure(
      CLOUD_SAVE_ERROR_CODES.INVALID_PAYLOAD,
      'metadata must be a plain object.'
    );
  }

  for (let i = 0; i < REQUIRED_METADATA_KEYS.length; i += 1) {
    if (!(REQUIRED_METADATA_KEYS[i] in metadata)) {
      return createFailure(
        CLOUD_SAVE_ERROR_CODES.INVALID_PAYLOAD,
        `metadata is missing required field "${REQUIRED_METADATA_KEYS[i]}".`
      );
    }
  }

  const metadataKeys = Object.keys(metadata);
  for (let i = 0; i < metadataKeys.length; i += 1) {
    if (!ALLOWED_METADATA_KEYS.includes(metadataKeys[i])) {
      return createFailure(
        CLOUD_SAVE_ERROR_CODES.INVALID_PAYLOAD,
        `metadata contains disallowed field "${metadataKeys[i]}".`
      );
    }
  }

  if (
    !Number.isInteger(metadata.level) ||
    metadata.level < 1 ||
    metadata.level > MAX_LEVEL
  ) {
    return createFailure(
      CLOUD_SAVE_ERROR_CODES.INVALID_PAYLOAD,
      `metadata.level must be an integer between 1 and ${MAX_LEVEL}.`
    );
  }

  if (
    !Number.isInteger(metadata.playtimeMs) ||
    metadata.playtimeMs < 0 ||
    metadata.playtimeMs > MAX_PLAYTIME_MS
  ) {
    return createFailure(
      CLOUD_SAVE_ERROR_CODES.INVALID_PAYLOAD,
      'metadata.playtimeMs must be an integer within supported bounds.'
    );
  }

  if (
    !Number.isInteger(metadata.score) ||
    metadata.score < 0 ||
    metadata.score > MAX_SCORE
  ) {
    return createFailure(
      CLOUD_SAVE_ERROR_CODES.INVALID_PAYLOAD,
      'metadata.score must be an integer within supported bounds.'
    );
  }

  if (
    !Number.isInteger(metadata.health) ||
    metadata.health < 0 ||
    metadata.health > 100
  ) {
    return createFailure(
      CLOUD_SAVE_ERROR_CODES.INVALID_PAYLOAD,
      'metadata.health must be an integer between 0 and 100.'
    );
  }

  if (
    'battery' in metadata &&
    (!Number.isInteger(metadata.battery) ||
      metadata.battery < 0 ||
      metadata.battery > 100)
  ) {
    return createFailure(
      CLOUD_SAVE_ERROR_CODES.INVALID_PAYLOAD,
      'metadata.battery must be an integer between 0 and 100.'
    );
  }

  if (
    'keysCollected' in metadata &&
    (!Number.isInteger(metadata.keysCollected) ||
      metadata.keysCollected < 0 ||
      metadata.keysCollected > MAX_KEY_COUNT)
  ) {
    return createFailure(
      CLOUD_SAVE_ERROR_CODES.INVALID_PAYLOAD,
      `metadata.keysCollected must be an integer between 0 and ${MAX_KEY_COUNT}.`
    );
  }

  if (
    'totalKeys' in metadata &&
    (!Number.isInteger(metadata.totalKeys) ||
      metadata.totalKeys < 0 ||
      metadata.totalKeys > MAX_KEY_COUNT)
  ) {
    return createFailure(
      CLOUD_SAVE_ERROR_CODES.INVALID_PAYLOAD,
      `metadata.totalKeys must be an integer between 0 and ${MAX_KEY_COUNT}.`
    );
  }

  if (
    'shardsCollected' in metadata &&
    (!Number.isInteger(metadata.shardsCollected) ||
      metadata.shardsCollected < 0 ||
      metadata.shardsCollected > MAX_SHARD_COUNT)
  ) {
    return createFailure(
      CLOUD_SAVE_ERROR_CODES.INVALID_PAYLOAD,
      `metadata.shardsCollected must be an integer between 0 and ${MAX_SHARD_COUNT}.`
    );
  }

  if (
    'totalShards' in metadata &&
    (!Number.isInteger(metadata.totalShards) ||
      metadata.totalShards < 0 ||
      metadata.totalShards > MAX_SHARD_COUNT)
  ) {
    return createFailure(
      CLOUD_SAVE_ERROR_CODES.INVALID_PAYLOAD,
      `metadata.totalShards must be an integer between 0 and ${MAX_SHARD_COUNT}.`
    );
  }

  if (
    'levelsCompleted' in metadata &&
    (!Number.isInteger(metadata.levelsCompleted) ||
      metadata.levelsCompleted < 0 ||
      metadata.levelsCompleted > MAX_LEVEL)
  ) {
    return createFailure(
      CLOUD_SAVE_ERROR_CODES.INVALID_PAYLOAD,
      `metadata.levelsCompleted must be an integer between 0 and ${MAX_LEVEL}.`
    );
  }

  if (
    'keysCollected' in metadata &&
    'totalKeys' in metadata &&
    metadata.totalKeys < metadata.keysCollected
  ) {
    return createFailure(
      CLOUD_SAVE_ERROR_CODES.INVALID_PAYLOAD,
      'metadata.totalKeys must be greater than or equal to metadata.keysCollected.'
    );
  }

  if (
    'shardsCollected' in metadata &&
    'totalShards' in metadata &&
    metadata.totalShards < metadata.shardsCollected
  ) {
    return createFailure(
      CLOUD_SAVE_ERROR_CODES.INVALID_PAYLOAD,
      'metadata.totalShards must be greater than or equal to metadata.shardsCollected.'
    );
  }

  // Validate gameState (mirrors firestore.rules isValidGameState)
  const gameState = documentData.gameState;
  if (!isPlainObject(gameState)) {
    return createFailure(
      CLOUD_SAVE_ERROR_CODES.INVALID_PAYLOAD,
      'gameState must be a plain object.'
    );
  }

  if (
    Boolean(gameState.isSandbox) ||
    (gameState.isSandbox !== undefined && gameState.isSandbox !== false) ||
    Boolean(gameState.sandboxConfig) ||
    Boolean(gameState.sandboxPayload) ||
    gameState.gameMode !== GAME_MODES.STANDARD
  ) {
    return createFailure(
      CLOUD_SAVE_ERROR_CODES.INVALID_PAYLOAD,
      'Only standard campaign sessions (gameMode: "standard") may be stored in cloud save slots.'
    );
  }

  const gameStateKeys = Object.keys(gameState);
  for (let i = 0; i < gameStateKeys.length; i += 1) {
    const key = gameStateKeys[i];
    if (
      key === 'isSandbox' &&
      (gameState.isSandbox === false || gameState.isSandbox === undefined)
    ) {
      continue;
    }
    if (!ALLOWED_GAME_STATE_KEYS.includes(key)) {
      return createFailure(
        CLOUD_SAVE_ERROR_CODES.INVALID_PAYLOAD,
        `gameState contains disallowed field "${key}".`
      );
    }
  }

  for (let i = 0; i < REQUIRED_GAME_STATE_KEYS.length; i += 1) {
    if (!(REQUIRED_GAME_STATE_KEYS[i] in gameState)) {
      return createFailure(
        CLOUD_SAVE_ERROR_CODES.INVALID_PAYLOAD,
        `gameState is missing required field "${REQUIRED_GAME_STATE_KEYS[i]}".`
      );
    }
  }

  if (
    typeof gameState.baseSeed !== 'number' ||
    !Number.isInteger(gameState.baseSeed) ||
    gameState.baseSeed < 1 ||
    gameState.baseSeed > MAX_UINT32
  ) {
    return createFailure(
      CLOUD_SAVE_ERROR_CODES.INVALID_PAYLOAD,
      `gameState.baseSeed must be an integer between 1 and ${MAX_UINT32}.`
    );
  }

  const isValidNumericSeed =
    typeof gameState.seed === 'number' &&
    Number.isInteger(gameState.seed) &&
    gameState.seed >= 0 &&
    gameState.seed <= MAX_UINT32;
  const isValidStringSeed =
    typeof gameState.seed === 'string' &&
    gameState.seed.trim().length > 0 &&
    gameState.seed.length <= MAX_SEED_STRING_LENGTH;
  if (!isValidNumericSeed && !isValidStringSeed) {
    return createFailure(
      CLOUD_SAVE_ERROR_CODES.INVALID_PAYLOAD,
      `gameState.seed must be an integer (0-${MAX_UINT32}) or non-empty string up to ${MAX_SEED_STRING_LENGTH} characters.`
    );
  }

  if (
    !Number.isInteger(gameState.currentLevel) ||
    gameState.currentLevel < 1 ||
    gameState.currentLevel > MAX_LEVEL
  ) {
    return createFailure(
      CLOUD_SAVE_ERROR_CODES.INVALID_PAYLOAD,
      `gameState.currentLevel must be an integer between 1 and ${MAX_LEVEL}.`
    );
  }

  if (metadata.level !== gameState.currentLevel) {
    return createFailure(
      CLOUD_SAVE_ERROR_CODES.INVALID_PAYLOAD,
      'metadata.level must match gameState.currentLevel.'
    );
  }

  if (
    'levelsCompleted' in gameState &&
    (!Number.isInteger(gameState.levelsCompleted) ||
      gameState.levelsCompleted < 0 ||
      gameState.levelsCompleted > MAX_LEVEL)
  ) {
    return createFailure(
      CLOUD_SAVE_ERROR_CODES.INVALID_PAYLOAD,
      `gameState.levelsCompleted must be an integer between 0 and ${MAX_LEVEL}.`
    );
  }

  if (
    'highestLevelReached' in gameState &&
    (!Number.isInteger(gameState.highestLevelReached) ||
      gameState.highestLevelReached < gameState.currentLevel ||
      gameState.highestLevelReached > MAX_LEVEL)
  ) {
    return createFailure(
      CLOUD_SAVE_ERROR_CODES.INVALID_PAYLOAD,
      `gameState.highestLevelReached must be an integer between currentLevel and ${MAX_LEVEL}.`
    );
  }

  const levelsSum =
    (Number(gameState.levelsCompleted) || 0) +
    (Number(gameState.highestLevelReached) || gameState.currentLevel);
  if (levelsSum > MAX_LEVELS_SUM) {
    return createFailure(
      CLOUD_SAVE_ERROR_CODES.INVALID_PAYLOAD,
      `Combined level progression counters exceed ${MAX_LEVELS_SUM}.`
    );
  }

  if (
    'lastDirection' in gameState &&
    !VALID_DIRECTIONS.includes(gameState.lastDirection)
  ) {
    return createFailure(
      CLOUD_SAVE_ERROR_CODES.INVALID_PAYLOAD,
      'gameState.lastDirection must be up, down, left, or right.'
    );
  }

  if (
    !isPlainObject(gameState.playerPos) ||
    Object.keys(gameState.playerPos).length !== 2 ||
    !Number.isInteger(gameState.playerPos.row) ||
    !Number.isInteger(gameState.playerPos.col) ||
    gameState.playerPos.row < 0 ||
    gameState.playerPos.row > MAX_PLAYER_POS_AXIS ||
    gameState.playerPos.col < 0 ||
    gameState.playerPos.col > MAX_PLAYER_POS_AXIS ||
    gameState.playerPos.row + gameState.playerPos.col > MAX_PLAYER_POS_SUM
  ) {
    return createFailure(
      CLOUD_SAVE_ERROR_CODES.INVALID_PAYLOAD,
      'gameState.playerPos must be an exact 2-key integer grid coordinate ({ row, col }) within bounds.'
    );
  }

  if (
    typeof gameState.health !== 'number' ||
    !Number.isFinite(gameState.health) ||
    gameState.health < 0 ||
    typeof gameState.maxHealth !== 'number' ||
    !Number.isFinite(gameState.maxHealth) ||
    gameState.maxHealth < 1 ||
    gameState.maxHealth > MAX_VITAL_CAP ||
    gameState.health > gameState.maxHealth
  ) {
    return createFailure(
      CLOUD_SAVE_ERROR_CODES.INVALID_PAYLOAD,
      `gameState.health and gameState.maxHealth must be finite valid values (maxHealth <= ${MAX_VITAL_CAP}).`
    );
  }

  if (
    typeof gameState.battery !== 'number' ||
    !Number.isFinite(gameState.battery) ||
    gameState.battery < 0 ||
    typeof gameState.maxBattery !== 'number' ||
    !Number.isFinite(gameState.maxBattery) ||
    gameState.maxBattery < 1 ||
    gameState.maxBattery > MAX_VITAL_CAP ||
    gameState.battery > gameState.maxBattery
  ) {
    return createFailure(
      CLOUD_SAVE_ERROR_CODES.INVALID_PAYLOAD,
      `gameState.battery and gameState.maxBattery must be finite valid values (maxBattery <= ${MAX_VITAL_CAP}).`
    );
  }

  let validatedMaxFlareAmmo = MAX_FLARE_AMMO;
  if ('maxFlareAmmo' in gameState) {
    if (
      typeof gameState.maxFlareAmmo !== 'number' ||
      !Number.isInteger(gameState.maxFlareAmmo) ||
      gameState.maxFlareAmmo < 1 ||
      gameState.maxFlareAmmo > MAX_FLARE_AMMO
    ) {
      return createFailure(
        CLOUD_SAVE_ERROR_CODES.INVALID_PAYLOAD,
        `gameState.maxFlareAmmo must be an integer between 1 and ${MAX_FLARE_AMMO}.`
      );
    }
    validatedMaxFlareAmmo = gameState.maxFlareAmmo;
  }

  if ('flareAmmo' in gameState) {
    if (
      typeof gameState.flareAmmo !== 'number' ||
      !Number.isInteger(gameState.flareAmmo) ||
      gameState.flareAmmo < 0 ||
      gameState.flareAmmo > validatedMaxFlareAmmo
    ) {
      return createFailure(
        CLOUD_SAVE_ERROR_CODES.INVALID_PAYLOAD,
        `gameState.flareAmmo must be an integer between 0 and ${validatedMaxFlareAmmo}.`
      );
    }
  }

  if ('chamberLoaded' in gameState) {
    if (typeof gameState.chamberLoaded !== 'boolean') {
      return createFailure(
        CLOUD_SAVE_ERROR_CODES.INVALID_PAYLOAD,
        'gameState.chamberLoaded must be a boolean.'
      );
    }
    const effectiveFlareAmmo =
      'flareAmmo' in gameState ? gameState.flareAmmo : 0;
    if (gameState.chamberLoaded && effectiveFlareAmmo <= 0) {
      return createFailure(
        CLOUD_SAVE_ERROR_CODES.INVALID_PAYLOAD,
        'gameState.chamberLoaded cannot be true when gameState.flareAmmo is 0 or absent.'
      );
    }
  }

  if ('incapacitatedEnemies' in gameState) {
    const incapError = validateSavedIncapacitatedEnemies(
      gameState.incapacitatedEnemies
    );
    if (incapError) {
      return createFailure(CLOUD_SAVE_ERROR_CODES.INVALID_PAYLOAD, incapError);
    }
  }

  if ('inventory' in gameState) {
    if (!isPlainObject(gameState.inventory)) {
      return createFailure(
        CLOUD_SAVE_ERROR_CODES.INVALID_PAYLOAD,
        'gameState.inventory must be a plain object.'
      );
    }
    const invKeys = Object.keys(gameState.inventory);
    let invSum = 0;
    for (let i = 0; i < invKeys.length; i += 1) {
      const key = invKeys[i];
      if (!INVENTORY_COLLECTIBLE_TYPES.includes(key)) {
        return createFailure(
          CLOUD_SAVE_ERROR_CODES.INVALID_PAYLOAD,
          `gameState.inventory contains disallowed key "${key}".`
        );
      }
      const value = gameState.inventory[key];
      if (!Number.isInteger(value) || value < 0 || value > MAX_INVENTORY_COUNT) {
        return createFailure(
          CLOUD_SAVE_ERROR_CODES.INVALID_PAYLOAD,
          `gameState.inventory.${key} must be an integer between 0 and ${MAX_INVENTORY_COUNT}.`
        );
      }
      invSum += value;
    }
    if (invSum > MAX_INVENTORY_SUM) {
      return createFailure(
        CLOUD_SAVE_ERROR_CODES.INVALID_PAYLOAD,
        `gameState.inventory total sum exceeds ${MAX_INVENTORY_SUM}.`
      );
    }
  }

  if ('activeEffects' in gameState) {
    if (!isPlainObject(gameState.activeEffects)) {
      return createFailure(
        CLOUD_SAVE_ERROR_CODES.INVALID_PAYLOAD,
        'gameState.activeEffects must be a plain object.'
      );
    }
    const effectKeys = Object.keys(gameState.activeEffects);
    let effectsSum = 0;
    for (let i = 0; i < effectKeys.length; i += 1) {
      const key = effectKeys[i];
      if (!ACTIVE_EFFECT_KEYS.includes(key)) {
        return createFailure(
          CLOUD_SAVE_ERROR_CODES.INVALID_PAYLOAD,
          `gameState.activeEffects contains disallowed key "${key}".`
        );
      }
      const value = gameState.activeEffects[key];
      if (!Number.isInteger(value) || value < 0 || value > MAX_ACTIVE_EFFECT_MS) {
        return createFailure(
          CLOUD_SAVE_ERROR_CODES.INVALID_PAYLOAD,
          `gameState.activeEffects.${key} must be an integer between 0 and ${MAX_ACTIVE_EFFECT_MS}.`
        );
      }
      effectsSum += value;
    }
    if (effectsSum > MAX_ACTIVE_EFFECTS_SUM) {
      return createFailure(
        CLOUD_SAVE_ERROR_CODES.INVALID_PAYLOAD,
        `gameState.activeEffects total sum exceeds ${MAX_ACTIVE_EFFECTS_SUM}.`
      );
    }
  }

  if ('remainingItemIds' in gameState) {
    if (
      !Array.isArray(gameState.remainingItemIds) ||
      gameState.remainingItemIds.length > MAX_REMAINING_IDS ||
      !gameState.remainingItemIds.every(
        (id) =>
          typeof id === 'string' &&
          id.trim().length > 0 &&
          id.length <= 128 &&
          !id.includes('\n')
      )
    ) {
      return createFailure(
        CLOUD_SAVE_ERROR_CODES.INVALID_PAYLOAD,
        `gameState.remainingItemIds must be a bounded array (<= ${MAX_REMAINING_IDS}) of non-empty strings.`
      );
    }
  }

  if ('remainingKeycardIds' in gameState) {
    if (
      !Array.isArray(gameState.remainingKeycardIds) ||
      gameState.remainingKeycardIds.length > MAX_REMAINING_IDS ||
      !gameState.remainingKeycardIds.every(
        (id) =>
          typeof id === 'string' &&
          id.trim().length > 0 &&
          id.length <= 128 &&
          !id.includes('\n')
      )
    ) {
      return createFailure(
        CLOUD_SAVE_ERROR_CODES.INVALID_PAYLOAD,
        `gameState.remainingKeycardIds must be a bounded array (<= ${MAX_REMAINING_IDS}) of non-empty strings.`
      );
    }
  }

  const boundedIntChecks = [
    ['keysCollected', MAX_KEY_COUNT],
    ['totalKeys', MAX_KEY_COUNT],
    ['shardsCollected', MAX_SHARD_COUNT],
    ['totalShards', MAX_SHARD_COUNT],
    ['itemsCollected', MAX_SHARD_COUNT],
    ['totalItems', MAX_SHARD_COUNT],
    ['nonShardCollectiblesCollected', MAX_SHARD_COUNT],
    ['totalNonShardCollectibles', MAX_SHARD_COUNT],
    ['damageTaken', 100000000],
    ['hitsTaken', 10000000],
    ['shardBonus', 1000000000],
    ['collectibleBonus', 1000000000],
    ['levelBaseCumulativeScore', MAX_SCORE],
    ['cumulativeScore', MAX_SCORE],
    ['playtimeMs', MAX_PLAYTIME_MS],
  ];

  for (let i = 0; i < boundedIntChecks.length; i += 1) {
    const [field, maxBound] = boundedIntChecks[i];
    if (field in gameState) {
      const val = gameState[field];
      if (!Number.isInteger(val) || val < 0 || val > maxBound) {
        return createFailure(
          CLOUD_SAVE_ERROR_CODES.INVALID_PAYLOAD,
          `gameState.${field} must be an integer between 0 and ${maxBound}.`
        );
      }
    }
  }

  const countersSum =
    (Number(gameState.totalKeys) || 0) +
    (Number(gameState.keysCollected) || 0) +
    (Number(gameState.totalItems) || 0) +
    (Number(gameState.itemsCollected) || 0) +
    (Number(gameState.shardsCollected) || 0) +
    (Number(gameState.totalShards) || 0) +
    (Number(gameState.nonShardCollectiblesCollected) || 0) +
    (Number(gameState.totalNonShardCollectibles) || 0) +
    (Number(gameState.damageTaken) || 0) +
    (Number(gameState.hitsTaken) || 0) +
    (Number(gameState.shardBonus) || 0) +
    (Number(gameState.collectibleBonus) || 0);
  if (!Number.isInteger(countersSum) || countersSum > MAX_COUNTERS_SUM) {
    return createFailure(
      CLOUD_SAVE_ERROR_CODES.INVALID_PAYLOAD,
      `Combined gameplay counters exceed ${MAX_COUNTERS_SUM}.`
    );
  }

  const scoreAndPlaytimeSum =
    (Number(gameState.levelBaseCumulativeScore) || 0) +
    (Number(gameState.cumulativeScore) || 0) +
    (Number(gameState.playtimeMs) || 0);
  if (
    !Number.isInteger(scoreAndPlaytimeSum) ||
    scoreAndPlaytimeSum > MAX_SCORE_AND_PLAYTIME_SUM
  ) {
    return createFailure(
      CLOUD_SAVE_ERROR_CODES.INVALID_PAYLOAD,
      `Combined score and playtime counters exceed ${MAX_SCORE_AND_PLAYTIME_SUM}.`
    );
  }

  if (
    'keysCollected' in gameState &&
    'totalKeys' in gameState &&
    gameState.totalKeys < gameState.keysCollected
  ) {
    return createFailure(
      CLOUD_SAVE_ERROR_CODES.INVALID_PAYLOAD,
      'gameState.totalKeys must be greater than or equal to gameState.keysCollected.'
    );
  }

  if (
    'shardsCollected' in gameState &&
    'totalShards' in gameState &&
    gameState.totalShards < gameState.shardsCollected
  ) {
    return createFailure(
      CLOUD_SAVE_ERROR_CODES.INVALID_PAYLOAD,
      'gameState.totalShards must be greater than or equal to gameState.shardsCollected.'
    );
  }

  if (
    'playtimeMs' in gameState &&
    metadata.playtimeMs !== gameState.playtimeMs
  ) {
    return createFailure(
      CLOUD_SAVE_ERROR_CODES.INVALID_PAYLOAD,
      'metadata.playtimeMs must match gameState.playtimeMs.'
    );
  }

  if ('completedLevelScores' in gameState) {
    if (
      !isPlainObject(gameState.completedLevelScores) ||
      Object.keys(gameState.completedLevelScores).length >
        MAX_COMPLETED_LEVEL_SCORE_ENTRIES
    ) {
      return createFailure(
        CLOUD_SAVE_ERROR_CODES.INVALID_PAYLOAD,
        `gameState.completedLevelScores must be a plain object with at most ${MAX_COMPLETED_LEVEL_SCORE_ENTRIES} entries.`
      );
    }
  }

  const safetyError = inspectPayloadSafety(documentData);
  if (safetyError) {
    return createFailure(CLOUD_SAVE_ERROR_CODES.INVALID_PAYLOAD, safetyError);
  }

  const sizeBytes = estimateDocumentSizeBytes(documentData);
  if (!Number.isFinite(sizeBytes) || sizeBytes > MAX_SAVE_DOCUMENT_BYTES) {
    return createFailure(
      CLOUD_SAVE_ERROR_CODES.PAYLOAD_TOO_LARGE,
      `Cloud save payload (${sizeBytes} bytes) exceeds the ${MAX_SAVE_DOCUMENT_BYTES}-byte safety limit.`,
      { details: { sizeBytes, maxBytes: MAX_SAVE_DOCUMENT_BYTES } }
    );
  }

  return createSuccess({ sizeBytes });
}

/**
 * Builds and validates a complete Firestore save document ready for setDoc().
 */
export function buildCloudSaveDocument({
  slotId,
  slotType,
  slotName,
  gameState,
  playtimeMs,
  score,
  createdAt,
  useServerTimestamps = true,
  resolveScore,
  resolveEnemyIncapacitationDuration: resolveEnemyDurationFn,
} = {}) {
  if (!isValidSlotId(slotId)) {
    return createFailure(
      CLOUD_SAVE_ERROR_CODES.INVALID_SLOT,
      `Invalid save slot ID "${String(slotId)}".`
    );
  }

  const expectedSlotType = getExpectedSlotType(slotId);
  if (slotType && slotType !== expectedSlotType) {
    return createFailure(
      CLOUD_SAVE_ERROR_CODES.SLOT_TYPE_MISMATCH,
      `Slot "${slotId}" cannot be written as "${String(slotType)}".`
    );
  }

  const resolvedSlotName = sanitizeSlotName(slotName, slotId);
  if (!resolvedSlotName) {
    return createFailure(
      CLOUD_SAVE_ERROR_CODES.INVALID_PAYLOAD,
      `Slot name must be a string between 1 and ${MAX_SLOT_NAME_LENGTH} characters.`
    );
  }

  const extractedStateResult = buildCloudSaveGameState(gameState, {
    playtimeMs,
    resolveEnemyIncapacitationDuration: resolveEnemyDurationFn,
  });
  if (!extractedStateResult.ok) {
    return extractedStateResult;
  }
  const cleanGameState = extractedStateResult.data;

  const resolvedScore = resolveSaveScoreFallback(
    cleanGameState,
    score,
    resolveScore
  );
  if (resolvedScore === null || resolvedScore > MAX_SCORE) {
    return createFailure(
      CLOUD_SAVE_ERROR_CODES.INVALID_PAYLOAD,
      'score must be a finite non-negative number within bounds.'
    );
  }

  const nowIso = new Date().toISOString();
  const resolvedUpdatedAt = useServerTimestamps ? serverTimestamp() : nowIso;

  let resolvedCreatedAt;
  if (createdAt !== undefined && createdAt !== null) {
    if (useServerTimestamps) {
      if (
        isValidStoredFirestoreTimestamp(createdAt) ||
        isServerTimestampSentinel(createdAt)
      ) {
        resolvedCreatedAt = createdAt;
      } else {
        resolvedCreatedAt = serverTimestamp();
      }
    } else if (
      (typeof createdAt === 'string' && createdAt.trim().length > 0) ||
      isFirestoreTimestampLike(createdAt)
    ) {
      resolvedCreatedAt =
        typeof createdAt === 'string' ? createdAt.trim() : createdAt;
    } else {
      return createFailure(
        CLOUD_SAVE_ERROR_CODES.INVALID_PAYLOAD,
        'createdAt must be a non-empty ISO string or Firestore Timestamp.'
      );
    }
  } else {
    resolvedCreatedAt = useServerTimestamps ? serverTimestamp() : nowIso;
  }

  const documentData = {
    schemaVersion: CLOUD_SAVE_SCHEMA_VERSION,
    slotId,
    slotType: expectedSlotType,
    slotNumber: getSlotNumber(slotId),
    slotName: resolvedSlotName,
    createdAt: resolvedCreatedAt,
    updatedAt: resolvedUpdatedAt,
    metadata: {
      level: cleanGameState.currentLevel,
      playtimeMs: cleanGameState.playtimeMs,
      score: resolvedScore,
      health: normalizeHealthForMetadata(
        cleanGameState.health,
        cleanGameState.maxHealth
      ),
      battery: Math.max(
        0,
        Math.min(
          100,
          Math.round((cleanGameState.battery / cleanGameState.maxBattery) * 100)
        )
      ),
      keysCollected: cleanGameState.keysCollected,
      totalKeys: cleanGameState.totalKeys,
      shardsCollected: cleanGameState.shardsCollected,
      totalShards: cleanGameState.totalShards,
      levelsCompleted: cleanGameState.levelsCompleted,
    },
    gameState: cleanGameState,
  };

  const validation = validateCloudSaveDocument(
    documentData,
    slotId,
    expectedSlotType
  );
  if (!validation.ok) {
    return validation;
  }

  return createSuccess({
    document: documentData,
    sizeBytes: validation.data.sizeBytes,
  });
}

// ============================================================================
// Read Normalization & Incompatible Slot Inspection
// ============================================================================

function normalizeTimestampToIso(value) {
  if (typeof value === 'string' && value.trim()) {
    return value.trim();
  }
  if (isFirestoreTimestampLike(value)) {
    try {
      return value.toDate().toISOString();
    } catch {
      return null;
    }
  }
  if (value instanceof Date && Number.isFinite(value.getTime())) {
    return value.toISOString();
  }
  return null;
}

function buildNormalizedReadMetadata(rawMetadata, cleanGameState, resolveScore) {
  const metaObj = isPlainObject(rawMetadata) ? rawMetadata : {};

  const level = Math.max(1, toFiniteNonNegativeInt(cleanGameState.currentLevel, 1));
  const playtimeMs = toFiniteNonNegativeInt(
    cleanGameState.playtimeMs ?? metaObj.playtimeMs ?? 0,
    0
  );
  const fallbackScore = resolveSaveScoreFallback(
    cleanGameState,
    undefined,
    resolveScore
  ) ?? 0;
  const score = toFiniteNonNegativeInt(metaObj.score ?? fallbackScore, fallbackScore);
  const fallbackHealth = normalizeHealthForMetadata(
    cleanGameState.health,
    cleanGameState.maxHealth
  );
  const rawHealth = toFiniteNonNegativeInt(metaObj.health, null);
  const health =
    rawHealth !== null && rawHealth >= 0 && rawHealth <= 100
      ? rawHealth
      : fallbackHealth;

  const fallbackBattery = Math.max(
    0,
    Math.min(
      100,
      Math.round((cleanGameState.battery / cleanGameState.maxBattery) * 100)
    )
  );
  const rawBattery = toFiniteNonNegativeInt(metaObj.battery, null);
  const battery =
    rawBattery !== null && rawBattery >= 0 && rawBattery <= 100
      ? rawBattery
      : fallbackBattery;

  const keysCollected = toFiniteNonNegativeInt(
    metaObj.keysCollected ?? cleanGameState.keysCollected,
    cleanGameState.keysCollected
  );
  const totalKeys = Math.max(
    keysCollected,
    toFiniteNonNegativeInt(
      metaObj.totalKeys ?? cleanGameState.totalKeys,
      cleanGameState.totalKeys
    )
  );
  const shardsCollected = toFiniteNonNegativeInt(
    metaObj.shardsCollected ?? cleanGameState.shardsCollected,
    cleanGameState.shardsCollected
  );
  const totalShards = Math.max(
    shardsCollected,
    toFiniteNonNegativeInt(
      metaObj.totalShards ?? cleanGameState.totalShards,
      cleanGameState.totalShards
    )
  );

  return {
    level,
    playtimeMs,
    score,
    health,
    battery,
    keysCollected,
    totalKeys,
    shardsCollected,
    totalShards,
    levelsCompleted: toFiniteNonNegativeInt(
      metaObj.levelsCompleted ?? cleanGameState.levelsCompleted,
      cleanGameState.levelsCompleted
    ),
  };
}

/**
 * Normalizes a raw Firestore document snapshot's data into a clean, validated
 * client save record with ISO timestamp strings and deterministic legacy support.
 */
export function normalizeReadSaveDocument(slotId, rawData, options = {}) {
  if (!isValidSlotId(slotId) || !isPlainObject(rawData)) {
    return null;
  }

  const expectedSlotType = getExpectedSlotType(slotId);
  const expectedSlotNum = getSlotNumber(slotId);
  const updatedAtIso = normalizeTimestampToIso(rawData.updatedAt);
  const createdAtIso = normalizeTimestampToIso(rawData.createdAt);
  const resolvedUpdatedAtIso = updatedAtIso || createdAtIso;

  const rawGameStateObj = isPlainObject(rawData.gameState) ? rawData.gameState : null;
  if (
    Boolean(rawData.isSandbox) ||
    Boolean(rawData.sandboxConfig) ||
    Boolean(rawData.sandboxPayload) ||
    (rawData.gameMode !== undefined && rawData.gameMode !== GAME_MODES.STANDARD) ||
    (rawGameStateObj &&
      (Boolean(rawGameStateObj.isSandbox) ||
        (rawGameStateObj.isSandbox !== undefined &&
          rawGameStateObj.isSandbox !== false) ||
        Boolean(rawGameStateObj.sandboxConfig) ||
        Boolean(rawGameStateObj.sandboxPayload) ||
        (rawGameStateObj.gameMode !== undefined &&
          rawGameStateObj.gameMode !== GAME_MODES.STANDARD)))
  ) {
    return null;
  }

  // Fast path: document already satisfies current schema and includes current gameState fields
  const hasCompleteCurrentGameState =
    rawGameStateObj !== null &&
    typeof rawGameStateObj.chamberLoaded === 'boolean' &&
    Number.isInteger(rawGameStateObj.flareAmmo) &&
    Number.isInteger(rawGameStateObj.maxFlareAmmo) &&
    Array.isArray(rawGameStateObj.incapacitatedEnemies);

  if (hasCompleteCurrentGameState) {
    const normalizedFastGameState = {
      ...rawGameStateObj,
      gameMode: GAME_MODES.STANDARD,
    };
    delete normalizedFastGameState.isSandbox;

    const directCandidate = {
      schemaVersion: rawData.schemaVersion,
      slotId: rawData.slotId,
      slotType: rawData.slotType,
      slotNumber:
        'slotNumber' in rawData && rawData.slotNumber !== undefined
          ? rawData.slotNumber
          : expectedSlotNum,
      slotName: rawData.slotName,
      ...(createdAtIso ? { createdAt: createdAtIso } : {}),
      updatedAt: resolvedUpdatedAtIso,
      metadata: rawData.metadata,
      gameState: normalizedFastGameState,
    };

    const directValidation = validateCloudSaveDocument(
      directCandidate,
      slotId,
      expectedSlotType
    );
    if (directValidation.ok) {
      return directCandidate;
    }
  }

  // Deterministic legacy migration path:
  const hasExplicitSchemaVersion =
    rawData.schemaVersion !== undefined && rawData.schemaVersion !== null;
  if (
    hasExplicitSchemaVersion &&
    (!Number.isInteger(rawData.schemaVersion) ||
      rawData.schemaVersion < 1 ||
      rawData.schemaVersion > CLOUD_SAVE_SCHEMA_VERSION)
  ) {
    return null;
  }

  if (
    typeof rawData.slotId === 'string' &&
    isValidSlotId(rawData.slotId) &&
    rawData.slotId !== slotId
  ) {
    return null;
  }

  const hasLegacyRootGameState =
    !isPlainObject(rawData.gameState) &&
    rawData.currentLevel !== undefined &&
    isPlainObject(rawData.playerPos) &&
    rawData.health !== undefined &&
    rawData.battery !== undefined &&
    (rawData.baseSeed !== undefined || rawData.seed !== undefined);

  let rawGameStateCandidate = null;
  if (isPlainObject(rawData.gameState)) {
    rawGameStateCandidate = rawData.gameState;
  } else if (hasLegacyRootGameState) {
    const rootCopy = { ...rawData };
    for (let i = 0; i < ALLOWED_ROOT_KEYS.length; i += 1) {
      delete rootCopy[ALLOWED_ROOT_KEYS[i]];
    }
    rawGameStateCandidate = rootCopy;
  }

  if (!rawGameStateCandidate) {
    return null;
  }

  const rawHealthNum = toFiniteNumber(rawGameStateCandidate.health, null);
  const rawBatteryNum = toFiniteNumber(rawGameStateCandidate.battery, null);

  let migratedLegacyBaseSeed = rawGameStateCandidate.baseSeed;
  if (
    migratedLegacyBaseSeed === undefined &&
    rawGameStateCandidate.seed !== undefined
  ) {
    if (
      typeof rawGameStateCandidate.seed === 'number' &&
      Number.isInteger(rawGameStateCandidate.seed) &&
      rawGameStateCandidate.seed >= 1 &&
      rawGameStateCandidate.seed <= MAX_UINT32
    ) {
      migratedLegacyBaseSeed = rawGameStateCandidate.seed;
    } else if (
      typeof rawGameStateCandidate.seed === 'string' &&
      rawGameStateCandidate.seed.trim().length > 0 &&
      rawGameStateCandidate.seed.length <= MAX_SEED_STRING_LENGTH
    ) {
      migratedLegacyBaseSeed = normalizeBaseSeed(rawGameStateCandidate.seed.trim());
    }
  }

  const legacyGameStateInput = {
    ...rawGameStateCandidate,
    ...(migratedLegacyBaseSeed !== undefined
      ? { baseSeed: migratedLegacyBaseSeed }
      : {}),
    ...(rawGameStateCandidate.seed === undefined &&
    rawGameStateCandidate.baseSeed !== undefined
      ? { seed: rawGameStateCandidate.baseSeed }
      : {}),
    ...(rawGameStateCandidate.maxHealth === undefined &&
    rawHealthNum !== null &&
    rawHealthNum >= 0
      ? { maxHealth: Math.max(100, rawHealthNum) }
      : {}),
    ...(rawGameStateCandidate.maxBattery === undefined &&
    rawBatteryNum !== null &&
    rawBatteryNum >= 0
      ? { maxBattery: Math.max(100, rawBatteryNum) }
      : {}),
  };

  const playtimeHint =
    rawGameStateCandidate.playtimeMs !== undefined
      ? rawGameStateCandidate.playtimeMs
      : isPlainObject(rawData.metadata) && rawData.metadata.playtimeMs !== undefined
        ? rawData.metadata.playtimeMs
        : 0;

  const migratedStateResult = buildCloudSaveGameState(legacyGameStateInput, {
    playtimeMs: playtimeHint,
    resolveEnemyIncapacitationDuration: options?.resolveEnemyIncapacitationDuration,
  });
  if (!migratedStateResult.ok) {
    return null;
  }

  const cleanGameState = migratedStateResult.data;
  const resolvedSlotName =
    sanitizeSlotName(rawData.slotName, slotId) || getDefaultSlotName(slotId);
  const migratedMetadata = buildNormalizedReadMetadata(
    rawData.metadata,
    cleanGameState,
    options?.resolveScore
  );

  const migratedCandidate = {
    schemaVersion: CLOUD_SAVE_SCHEMA_VERSION,
    slotId,
    slotType: expectedSlotType,
    slotNumber: expectedSlotNum,
    slotName: resolvedSlotName,
    ...(createdAtIso ? { createdAt: createdAtIso } : {}),
    updatedAt: resolvedUpdatedAtIso || '1970-01-01T00:00:00.000Z',
    metadata: migratedMetadata,
    gameState: cleanGameState,
  };

  const migratedValidation = validateCloudSaveDocument(
    migratedCandidate,
    slotId,
    expectedSlotType
  );
  if (!migratedValidation.ok) {
    return null;
  }

  return migratedCandidate;
}

/**
 * Produces a non-destructive diagnostic record for an occupied Firestore slot
 * whose stored document cannot be safely normalized into a playable save.
 */
export function inspectIncompatibleSaveDocument(slotId, rawData) {
  const expectedSlotType = getExpectedSlotType(slotId);
  const expectedSlotNum = getSlotNumber(slotId);
  const isObj = isPlainObject(rawData);

  const slotName =
    (isObj && sanitizeSlotName(rawData.slotName, slotId)) ||
    getDefaultSlotName(slotId);
  const updatedAt = isObj
    ? normalizeTimestampToIso(rawData.updatedAt) ||
      normalizeTimestampToIso(rawData.createdAt)
    : null;
  const rawSchemaVersion =
    isObj && typeof rawData.schemaVersion === 'number'
      ? rawData.schemaVersion
      : null;
  const level =
    isObj &&
    isPlainObject(rawData.metadata) &&
    Number.isInteger(rawData.metadata.level)
      ? rawData.metadata.level
      : isObj &&
          isPlainObject(rawData.gameState) &&
          Number.isInteger(rawData.gameState.currentLevel)
        ? rawData.gameState.currentLevel
        : null;

  let reason =
    'This cloud slot contains existing data in an incompatible or incomplete format and cannot be loaded.';
  if (!isObj) {
    reason = 'Stored slot document is empty or not a valid object.';
  } else if (
    rawSchemaVersion !== null &&
    rawSchemaVersion !== CLOUD_SAVE_SCHEMA_VERSION
  ) {
    reason = `Stored save uses unsupported schema version (v${rawSchemaVersion}).`;
  } else if (
    rawData.slotId !== undefined &&
    rawData.slotId !== null &&
    rawData.slotId !== slotId
  ) {
    reason = `Stored slot identifier does not match slot "${slotId}".`;
  } else if (!isPlainObject(rawData.gameState)) {
    reason = 'Stored save document is missing required gameplay state.';
  }

  return Object.freeze({
    slotId,
    slotType: expectedSlotType,
    slotNumber: expectedSlotNum,
    slotName,
    updatedAt,
    schemaVersion: rawSchemaVersion,
    level,
    isIncompatible: true,
    reason,
  });
}

// ============================================================================
// Public Cloud Save Service APIs
// ============================================================================

/**
 * 1. Lists all existing cloud saves for the currently authenticated user.
 * Uses a single explicit Firestore getDocs() query (no realtime listeners).
 */
export async function listPlayerSaves(options = {}) {
  const authResult = requireAuthenticatedContext(options);
  if (!authResult.ok) return authResult;

  const { uid } = authResult.data;
  const isOnline = await resolveCurrentNetworkOnline(options);
  if (!isOnline) {
    return createFailure(
      CLOUD_SAVE_ERROR_CODES.NETWORK_OFFLINE,
      'You appear to be offline. Reconnect to the internet to list cloud saves.',
      {
        retryable: true,
        operationStage: CLOUD_SAVE_OPERATION_STAGES.COLLECTION_READ,
      }
    );
  }

  try {
    const snapshot = await getDocs(getPlayerSavesCollectionRef(uid));
    const authMismatch = verifyActiveUidUnchanged(uid, 'listing cloud saves');
    if (authMismatch) return authMismatch;

    const bySlotId = {};
    const incompatibleBySlotId = {};
    const incompatibleSaves = [];
    const manualSaves = [];
    let autosave = null;
    let skippedInvalidCount = 0;

    snapshot.forEach((docSnap) => {
      const slotId = docSnap.id;
      if (!isValidSlotId(slotId)) {
        skippedInvalidCount += 1;
        return;
      }
      const rawData = docSnap.data();
      const normalized = normalizeReadSaveDocument(slotId, rawData, options);
      if (!normalized) {
        skippedInvalidCount += 1;
        const incompatibleInfo = inspectIncompatibleSaveDocument(slotId, rawData);
        incompatibleBySlotId[slotId] = incompatibleInfo;
        incompatibleSaves.push(incompatibleInfo);
        return;
      }
      bySlotId[slotId] = normalized;
      if (isAutosaveSlotId(slotId)) {
        autosave = normalized;
      } else {
        manualSaves.push(normalized);
      }
    });

    manualSaves.sort((a, b) => (a.slotNumber || 0) - (b.slotNumber || 0));
    const saves = autosave ? [autosave, ...manualSaves] : [...manualSaves];

    return createSuccess({
      saves,
      autosave,
      manualSaves,
      bySlotId,
      incompatibleBySlotId,
      incompatibleSaves,
      skippedInvalidCount,
    });
  } catch (error) {
    return mapFirestoreSaveError(error, 'listing saves', {
      operationType: 'list_saves',
      operationStage: CLOUD_SAVE_OPERATION_STAGES.COLLECTION_READ,
      slotId: 'collection',
      slotCategory: 'collection',
      requestedUid: uid,
      isOnline,
    });
  }
}

/**
 * 2. Reads one specific cloud save slot ('autosave' or 'slot_1'..'slot_5') for
 * the currently authenticated player.
 */
export async function readSaveSlot(slotId, options = {}) {
  if (!isValidSlotId(slotId)) {
    return createFailure(
      CLOUD_SAVE_ERROR_CODES.INVALID_SLOT,
      `Invalid save slot ID "${String(slotId)}". Allowed slots: ${ALL_SLOT_IDS.join(', ')}.`
    );
  }

  const authResult = requireAuthenticatedContext(options);
  if (!authResult.ok) return authResult;

  const { uid } = authResult.data;
  const slotCategory = isAutosaveSlotId(slotId)
    ? SLOT_TYPES.AUTOSAVE
    : SLOT_TYPES.MANUAL;

  const isOnline = await resolveCurrentNetworkOnline(options);
  if (!isOnline) {
    return createFailure(
      CLOUD_SAVE_ERROR_CODES.NETWORK_OFFLINE,
      'You appear to be offline. Reconnect to the internet to load cloud saves.',
      {
        retryable: true,
        operationStage: CLOUD_SAVE_OPERATION_STAGES.DOCUMENT_READ,
      }
    );
  }

  try {
    const docSnap = await getDoc(getSaveSlotDocRef(uid, slotId));
    const authMismatch = verifyActiveUidUnchanged(uid, `reading slot "${slotId}"`);
    if (authMismatch) return authMismatch;

    if (!docSnap.exists()) {
      return createFailure(
        CLOUD_SAVE_ERROR_CODES.MISSING_SAVE,
        `No cloud save exists in slot "${slotId}".`
      );
    }

    const rawData = docSnap.data();
    const normalized = normalizeReadSaveDocument(slotId, rawData, options);
    if (!normalized) {
      const incompatibleInfo = inspectIncompatibleSaveDocument(slotId, rawData);
      return createFailure(
        CLOUD_SAVE_ERROR_CODES.CORRUPTED_SAVE,
        incompatibleInfo.reason ||
          `The cloud save in slot "${slotId}" is malformed or incompatible with schema v${CLOUD_SAVE_SCHEMA_VERSION}.`,
        {
          details: {
            slotId,
            slotCategory,
            isIncompatible: true,
          },
        }
      );
    }

    return createSuccess(normalized);
  } catch (error) {
    return mapFirestoreSaveError(error, `reading slot "${slotId}"`, {
      operationType: 'read_slot',
      operationStage: CLOUD_SAVE_OPERATION_STAGES.DOCUMENT_READ,
      slotId,
      slotCategory,
      requestedUid: uid,
      isOnline,
    });
  }
}

/**
 * Resolves the final Firestore document to write for a save slot, preserving
 * an existing document's valid Firestore Timestamp `createdAt` when overwriting
 * an existing slot to satisfy `firestore.rules`.
 */
async function resolveDocumentForSlotWrite(
  docRef,
  uid,
  builtDocument,
  _explicitCreatedAt,
  { slotId, slotCategory, parentOperationType, isOnline } = {}
) {
  let existingSnap;
  try {
    existingSnap = await getDoc(docRef);
  } catch (error) {
    return mapFirestoreSaveError(
      error,
      `reading existing slot "${slotId || 'unknown'}" before write`,
      {
        operationType: parentOperationType
          ? `${parentOperationType}_preflight_read`
          : 'preflight_read',
        operationStage: CLOUD_SAVE_OPERATION_STAGES.PRELIMINARY_DOCUMENT_READ,
        slotId,
        slotCategory,
        requestedUid: uid,
        isOnline,
      }
    );
  }

  const authMismatch = verifyActiveUidUnchanged(
    uid,
    `preparing write for slot "${slotId || 'unknown'}"`
  );
  if (authMismatch) {
    return authMismatch;
  }

  let writeMode = 'create';
  let hasExistingDoc = false;
  let preservedCreatedAt = false;
  let resolvedCreatedAt = serverTimestamp();

  if (existingSnap.exists()) {
    writeMode = 'update';
    hasExistingDoc = true;
    const existingData = existingSnap.data();
    if (isValidStoredFirestoreTimestamp(existingData?.createdAt)) {
      resolvedCreatedAt = existingData.createdAt;
      preservedCreatedAt = true;
    }
  }

  const finalDocument = {
    ...builtDocument,
    createdAt: resolvedCreatedAt,
  };

  const finalValidation = validateCloudSaveDocument(
    finalDocument,
    slotId,
    slotCategory
  );
  if (!finalValidation.ok) {
    return finalValidation;
  }

  return createSuccess({
    document: finalDocument,
    sizeBytes: finalValidation.data.sizeBytes,
    diagnostics: {
      writeMode,
      hasExistingDoc,
      preservedCreatedAt,
      createdAtKind: isServerTimestampSentinel(resolvedCreatedAt)
        ? 'serverTimestamp'
        : 'preservedTimestamp',
      rootKeyCount: Object.keys(finalDocument).length,
      gameStateKeyCount: isPlainObject(finalDocument.gameState)
        ? Object.keys(finalDocument.gameState).length
        : 0,
      metadataKeyCount: isPlainObject(finalDocument.metadata)
        ? Object.keys(finalDocument.metadata).length
        : 0,
      remainingItemIdsCount: Array.isArray(finalDocument.gameState?.remainingItemIds)
        ? finalDocument.gameState.remainingItemIds.length
        : 0,
      remainingKeycardIdsCount: Array.isArray(
        finalDocument.gameState?.remainingKeycardIds
      )
        ? finalDocument.gameState.remainingKeycardIds.length
        : 0,
      incapacitatedEnemiesCount: Array.isArray(
        finalDocument.gameState?.incapacitatedEnemies
      )
        ? finalDocument.gameState.incapacitatedEnemies.length
        : 0,
      sizeBytes: finalValidation.data.sizeBytes,
      clientValidationOk: true,
    },
  });
}

/**
 * 3. Writes a manual cloud save to one of the dedicated manual slots
 * ('slot_1' .. 'slot_5'). Strictly rejects 'autosave' and invalid slot IDs.
 */
export async function writeManualSave(slotId, gameStateInput, options = {}) {
  if (isAutosaveSlotId(slotId)) {
    return createFailure(
      CLOUD_SAVE_ERROR_CODES.SLOT_TYPE_MISMATCH,
      'Manual saves cannot target the autosave slot. Use writeAutosave() instead.'
    );
  }

  if (!isManualSlotId(slotId)) {
    return createFailure(
      CLOUD_SAVE_ERROR_CODES.INVALID_SLOT,
      `Invalid manual save slot "${String(slotId)}". Allowed manual slots: ${MANUAL_SLOT_IDS.join(', ')}.`
    );
  }

  const authResult = requireAuthenticatedContext(options);
  if (!authResult.ok) return authResult;

  const { uid } = authResult.data;
  const lockKey = getSlotLockKey(uid, slotId);
  if (inFlightSlotOperations.has(lockKey)) {
    return createFailure(
      CLOUD_SAVE_ERROR_CODES.DUPLICATE_WRITE,
      `A cloud save operation is already in progress for "${slotId}".`,
      { retryable: true }
    );
  }

  const isOnline = await resolveCurrentNetworkOnline(options);
  if (!isOnline) {
    return createFailure(
      CLOUD_SAVE_ERROR_CODES.NETWORK_OFFLINE,
      'You appear to be offline. Reconnect to the internet to save to the cloud.',
      {
        retryable: true,
        operationStage: CLOUD_SAVE_OPERATION_STAGES.MANUAL_SAVE_WRITE,
      }
    );
  }

  const built = buildCloudSaveDocument({
    slotId,
    slotType: SLOT_TYPES.MANUAL,
    slotName: options?.slotName,
    gameState: gameStateInput,
    playtimeMs: options?.playtimeMs,
    score: options?.score,
    createdAt: options?.createdAt,
    useServerTimestamps: true,
    resolveScore: options?.resolveScore,
    resolveEnemyIncapacitationDuration:
      options?.resolveEnemyIncapacitationDuration,
  });
  if (!built.ok) return built;

  inFlightSlotOperations.add(lockKey);
  try {
    const docRef = getSaveSlotDocRef(uid, slotId);
    const resolved = await resolveDocumentForSlotWrite(
      docRef,
      uid,
      built.data.document,
      options?.createdAt,
      {
        slotId,
        slotCategory: SLOT_TYPES.MANUAL,
        parentOperationType: 'manual_save',
        isOnline,
      }
    );
    if (!resolved.ok) return resolved;

    try {
      await setDoc(docRef, resolved.data.document);
    } catch (error) {
      return mapFirestoreSaveError(error, `saving to slot "${slotId}"`, {
        operationType: 'manual_save',
        operationStage: CLOUD_SAVE_OPERATION_STAGES.MANUAL_SAVE_WRITE,
        slotId,
        slotCategory: SLOT_TYPES.MANUAL,
        requestedUid: uid,
        isOnline,
        ...resolved.data.diagnostics,
      });
    }

    const postWriteMismatch = verifyActiveUidUnchanged(
      uid,
      `manual save to "${slotId}"`
    );
    if (postWriteMismatch) return postWriteMismatch;

    return createSuccess({
      slotId,
      slotType: SLOT_TYPES.MANUAL,
      slotNumber: resolved.data.document.slotNumber,
      slotName: resolved.data.document.slotName,
      schemaVersion: resolved.data.document.schemaVersion,
      sizeBytes: resolved.data.sizeBytes,
      metadata: resolved.data.document.metadata,
    });
  } finally {
    inFlightSlotOperations.delete(lockKey);
  }
}

/**
 * 4. Writes the player's dedicated autosave strictly to the 'autosave' slot.
 * Never overwrites manual slots ('slot_1' .. 'slot_5').
 */
export async function writeAutosave(gameStateInput, options = {}) {
  if (
    options &&
    typeof options === 'object' &&
    'slotId' in options &&
    options.slotId !== AUTOSAVE_SLOT_ID
  ) {
    return createFailure(
      CLOUD_SAVE_ERROR_CODES.SLOT_TYPE_MISMATCH,
      'Autosave operations can only target the dedicated "autosave" slot.'
    );
  }

  const authResult = requireAuthenticatedContext(options);
  if (!authResult.ok) return authResult;

  const { uid } = authResult.data;
  const lockKey = getSlotLockKey(uid, AUTOSAVE_SLOT_ID);
  if (inFlightSlotOperations.has(lockKey)) {
    return createFailure(
      CLOUD_SAVE_ERROR_CODES.DUPLICATE_WRITE,
      'An autosave write is already in progress.',
      { retryable: true }
    );
  }

  const isOnline = await resolveCurrentNetworkOnline(options);
  if (!isOnline) {
    return createFailure(
      CLOUD_SAVE_ERROR_CODES.NETWORK_OFFLINE,
      'You appear to be offline. Autosave will retry when connectivity returns.',
      {
        retryable: true,
        operationStage: CLOUD_SAVE_OPERATION_STAGES.AUTOSAVE_WRITE,
      }
    );
  }

  const built = buildCloudSaveDocument({
    slotId: AUTOSAVE_SLOT_ID,
    slotType: SLOT_TYPES.AUTOSAVE,
    slotName: options?.slotName ?? 'Autosave',
    gameState: gameStateInput,
    playtimeMs: options?.playtimeMs,
    score: options?.score,
    createdAt: options?.createdAt,
    useServerTimestamps: true,
    resolveScore: options?.resolveScore,
    resolveEnemyIncapacitationDuration:
      options?.resolveEnemyIncapacitationDuration,
  });
  if (!built.ok) return built;

  inFlightSlotOperations.add(lockKey);
  try {
    const docRef = getSaveSlotDocRef(uid, AUTOSAVE_SLOT_ID);
    const resolved = await resolveDocumentForSlotWrite(
      docRef,
      uid,
      built.data.document,
      options?.createdAt,
      {
        slotId: AUTOSAVE_SLOT_ID,
        slotCategory: SLOT_TYPES.AUTOSAVE,
        parentOperationType: 'autosave',
        isOnline,
      }
    );
    if (!resolved.ok) return resolved;

    try {
      await setDoc(docRef, resolved.data.document);
    } catch (error) {
      return mapFirestoreSaveError(error, 'writing autosave', {
        operationType: 'autosave',
        operationStage: CLOUD_SAVE_OPERATION_STAGES.AUTOSAVE_WRITE,
        slotId: AUTOSAVE_SLOT_ID,
        slotCategory: SLOT_TYPES.AUTOSAVE,
        requestedUid: uid,
        isOnline,
        ...resolved.data.diagnostics,
      });
    }

    const postWriteMismatch = verifyActiveUidUnchanged(uid, 'autosave write');
    if (postWriteMismatch) return postWriteMismatch;

    return createSuccess({
      slotId: AUTOSAVE_SLOT_ID,
      slotType: SLOT_TYPES.AUTOSAVE,
      slotNumber: null,
      slotName: resolved.data.document.slotName,
      schemaVersion: resolved.data.document.schemaVersion,
      sizeBytes: resolved.data.sizeBytes,
      metadata: resolved.data.document.metadata,
    });
  } finally {
    inFlightSlotOperations.delete(lockKey);
  }
}

/**
 * 5. Deletes a selected manual cloud save slot ('slot_1' .. 'slot_5').
 * Strictly rejects 'autosave' to keep manual save management separate.
 */
export async function deleteManualSave(slotId, options = {}) {
  if (isAutosaveSlotId(slotId)) {
    return createFailure(
      CLOUD_SAVE_ERROR_CODES.SLOT_TYPE_MISMATCH,
      'The autosave slot cannot be deleted via deleteManualSave().'
    );
  }

  if (!isManualSlotId(slotId)) {
    return createFailure(
      CLOUD_SAVE_ERROR_CODES.INVALID_SLOT,
      `Invalid manual save slot "${String(slotId)}". Allowed manual slots: ${MANUAL_SLOT_IDS.join(', ')}.`
    );
  }

  const authResult = requireAuthenticatedContext(options);
  if (!authResult.ok) return authResult;

  const { uid } = authResult.data;
  const lockKey = getSlotLockKey(uid, slotId);
  if (inFlightSlotOperations.has(lockKey)) {
    return createFailure(
      CLOUD_SAVE_ERROR_CODES.DUPLICATE_WRITE,
      `A cloud save operation is already in progress for "${slotId}".`,
      { retryable: true }
    );
  }

  const isOnline = await resolveCurrentNetworkOnline(options);
  if (!isOnline) {
    return createFailure(
      CLOUD_SAVE_ERROR_CODES.NETWORK_OFFLINE,
      'You appear to be offline. Reconnect to delete a cloud save slot.',
      {
        retryable: true,
        operationStage: CLOUD_SAVE_OPERATION_STAGES.MANUAL_SAVE_DELETE,
      }
    );
  }

  inFlightSlotOperations.add(lockKey);
  try {
    await deleteDoc(getSaveSlotDocRef(uid, slotId));
    const postDeleteMismatch = verifyActiveUidUnchanged(
      uid,
      `deleting slot "${slotId}"`
    );
    if (postDeleteMismatch) return postDeleteMismatch;

    return createSuccess({
      slotId,
      deleted: true,
    });
  } catch (error) {
    return mapFirestoreSaveError(error, `deleting slot "${slotId}"`, {
      operationType: 'delete_slot',
      operationStage: CLOUD_SAVE_OPERATION_STAGES.MANUAL_SAVE_DELETE,
      slotId,
      slotCategory: SLOT_TYPES.MANUAL,
      requestedUid: uid,
      isOnline,
    });
  } finally {
    inFlightSlotOperations.delete(lockKey);
  }
}

/**
 * 6. Checks whether a specific valid save slot ('autosave' or 'slot_1'..'slot_5')
 * currently contains a document for the authenticated player.
 */
export async function hasSaveInSlot(slotId, options = {}) {
  if (!isValidSlotId(slotId)) {
    return createFailure(
      CLOUD_SAVE_ERROR_CODES.INVALID_SLOT,
      `Invalid save slot ID "${String(slotId)}". Allowed slots: ${ALL_SLOT_IDS.join(', ')}.`
    );
  }

  const authResult = requireAuthenticatedContext(options);
  if (!authResult.ok) return authResult;

  const { uid } = authResult.data;
  const slotCategory = isAutosaveSlotId(slotId)
    ? SLOT_TYPES.AUTOSAVE
    : SLOT_TYPES.MANUAL;

  const isOnline = await resolveCurrentNetworkOnline(options);
  if (!isOnline) {
    return createFailure(
      CLOUD_SAVE_ERROR_CODES.NETWORK_OFFLINE,
      'You appear to be offline. Unable to check cloud save slot.',
      {
        retryable: true,
        operationStage: CLOUD_SAVE_OPERATION_STAGES.DOCUMENT_READ,
      }
    );
  }

  try {
    const docSnap = await getDoc(getSaveSlotDocRef(uid, slotId));
    const authMismatch = verifyActiveUidUnchanged(
      uid,
      `checking slot "${slotId}"`
    );
    if (authMismatch) return authMismatch;

    return createSuccess({
      slotId,
      slotType: getExpectedSlotType(slotId),
      exists: docSnap.exists(),
    });
  } catch (error) {
    return mapFirestoreSaveError(error, `checking slot "${slotId}"`, {
      operationType: 'check_slot',
      operationStage: CLOUD_SAVE_OPERATION_STAGES.DOCUMENT_READ,
      slotId,
      slotCategory,
      requestedUid: uid,
      isOnline,
    });
  }
}
