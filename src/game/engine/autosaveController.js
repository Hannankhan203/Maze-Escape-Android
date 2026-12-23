/**
 * Automatic Cloud Save Controller for THE ABYSS (Android / Expo)
 *
 * Coordinates automatic cloud saves strictly through `writeAutosave()`
 * targeting the authenticated player's dedicated `autosave` document
 * (`players/{uid}/saves/autosave`).
 *
 * Guarantees:
 * - Never calls `writeManualSave()` or writes to manual slots (`slot_1`..`slot_5`).
 * - Never executes automatic cloud writes while Autosave is disabled in Settings.
 * - Re-verifies the live authenticated Firebase user UID before AND after every write.
 * - Discards stale asynchronous completions after sign-out, account switching, or
 *   session boundary resets so one account's state can never leak into another.
 * - Deduplicates repeated level-transition events via deterministic checkpoint keys.
 * - Enforces an in-flight lock (queuing at most one pending level-transition checkpoint
 *   if a write is already running) and always releases locks on failure.
 * - Enforces a minimum 60-second interval for periodic safety checkpoints, skipping
 *   redundant writes when gameplay state has not meaningfully changed.
 * - Uses React Native NetInfo connectivity awareness and bounded retry limits.
 * - Supports clean timer & NetInfo subscription disposal even when no gameplay
 *   engine is mounted yet.
 */

import NetInfo from '@react-native-community/netinfo';
import { auth as firebaseAuth, isFirebaseConfigured } from '../../services/firebase';
import {
  AUTOSAVE_SLOT_ID,
  CLOUD_SAVE_ERROR_CODES,
  GAME_MODES,
  hasSaveInSlot,
  writeAutosave,
} from '../../services/cloudSaveService';
import { createGameplayProgressFingerprint } from './unsavedProgress';

export const MIN_PERIODIC_AUTOSAVE_INTERVAL_MS = 60_000;
export const MAX_AUTOSAVE_RETRIES = 3;

export const AUTOSAVE_STATUS = Object.freeze({
  IDLE: 'idle',
  SAVING: 'saving',
  SAVED: 'saved',
  FAILED: 'failed',
  DISABLED: 'disabled',
});

export const AUTOSAVE_TRIGGERS = Object.freeze({
  LEVEL_TRANSITION: 'level_transition',
  PERIODIC: 'periodic',
});

const NON_RETRYABLE_AUTOSAVE_ERROR_CODES = new Set([
  CLOUD_SAVE_ERROR_CODES.NOT_CONFIGURED,
  CLOUD_SAVE_ERROR_CODES.UNAUTHENTICATED,
  CLOUD_SAVE_ERROR_CODES.UID_MISMATCH,
  CLOUD_SAVE_ERROR_CODES.PERMISSION_DENIED,
  CLOUD_SAVE_ERROR_CODES.INVALID_PAYLOAD,
  CLOUD_SAVE_ERROR_CODES.PAYLOAD_TOO_LARGE,
  CLOUD_SAVE_ERROR_CODES.INVALID_SLOT,
  CLOUD_SAVE_ERROR_CODES.SLOT_TYPE_MISMATCH,
]);

const RETRYABLE_AUTOSAVE_ERROR_CODES = new Set([
  CLOUD_SAVE_ERROR_CODES.NETWORK_OFFLINE,
  CLOUD_SAVE_ERROR_CODES.QUOTA_EXCEEDED,
  CLOUD_SAVE_ERROR_CODES.DUPLICATE_WRITE,
]);

/**
 * Classifies whether a cloud autosave failure is transient and safe to retry
 * automatically (`network_offline`, `quota_exceeded`, `duplicate_write`, or
 * retryable `unexpected`) versus non-retryable (`permission_denied`,
 * `invalid_payload`, `payload_too_large`, `invalid_slot`, `slot_type_mismatch`,
 * `unauthenticated`, `uid_mismatch`, `not_configured`, or `retryable === false`).
 */
export function isRetryableAutosaveError(error) {
  if (!error || typeof error !== 'object') {
    return false;
  }
  if (error.retryable === false) {
    return false;
  }
  const code = typeof error.code === 'string' ? error.code : '';
  if (NON_RETRYABLE_AUTOSAVE_ERROR_CODES.has(code)) {
    return false;
  }
  if (error.retryable === true) {
    return true;
  }
  if (RETRYABLE_AUTOSAVE_ERROR_CODES.has(code)) {
    return true;
  }
  if (code === CLOUD_SAVE_ERROR_CODES.UNEXPECTED) {
    return true;
  }
  return false;
}

/**
 * Maps cloud save errors into concise, player-safe messages without exposing
 * Firebase internals, stack traces, or credentials.
 */
export function mapAutosaveErrorMessage(error) {
  const code = error?.code || '';
  switch (code) {
    case CLOUD_SAVE_ERROR_CODES.NOT_CONFIGURED:
      return 'Cloud saves are unavailable in Offline Mode.';
    case CLOUD_SAVE_ERROR_CODES.UNAUTHENTICATED:
    case CLOUD_SAVE_ERROR_CODES.UID_MISMATCH:
      return 'Sign in or use Guest Mode to enable cloud autosave.';
    case CLOUD_SAVE_ERROR_CODES.PERMISSION_DENIED:
      return 'Cloud autosave was rejected by server security rules for the current session or save data.';
    case CLOUD_SAVE_ERROR_CODES.QUOTA_EXCEEDED:
      return 'Cloud save quota limit reached. Try again later or use manual save.';
    case CLOUD_SAVE_ERROR_CODES.NETWORK_OFFLINE:
      return 'Unable to reach cloud storage. Check your internet connection.';
    case CLOUD_SAVE_ERROR_CODES.DUPLICATE_WRITE:
      return 'Another autosave is already in progress.';
    case CLOUD_SAVE_ERROR_CODES.PAYLOAD_TOO_LARGE:
    case CLOUD_SAVE_ERROR_CODES.INVALID_PAYLOAD:
    case CLOUD_SAVE_ERROR_CODES.SLOT_TYPE_MISMATCH:
    case CLOUD_SAVE_ERROR_CODES.INVALID_SLOT:
      return 'Current gameplay snapshot could not be validated for autosave.';
    default:
      return 'Could not complete cloud autosave. Your previous save remains intact.';
  }
}

/**
 * Verifies that the current gameplay runtime is at a stable, standard campaign
 * state safe to capture for autosave (never during loading, elevator animation,
 * spawn intro, extraction, victory/game-over, sandbox, or viewport errors).
 */
export function isGameplayStateEligibleForAutosave({
  isPlaying,
  gameLaunchState,
  gameState,
  isArrivalLocked = false,
  isLevelTransitionActive = false,
  isSpawnIntroActive = false,
  isExtractionActive = false,
  viewportError = null,
  checkMazeReady = null,
} = {}) {
  if (!isPlaying || gameLaunchState !== 'playing') {
    return false;
  }
  if (
    isArrivalLocked ||
    isLevelTransitionActive ||
    isSpawnIntroActive ||
    isExtractionActive ||
    viewportError
  ) {
    return false;
  }
  if (!gameState || typeof gameState !== 'object') {
    return false;
  }
  if (gameState.isSandbox || gameState.gameMode === GAME_MODES.SANDBOX) {
    return false;
  }
  if (gameState.hasWon || gameState.isGameOver) {
    return false;
  }

  const hasValidMaze =
    typeof checkMazeReady === 'function'
      ? Boolean(checkMazeReady(gameState))
      : Array.isArray(gameState.maze?.grid) && gameState.maze.grid.length > 0;
  if (!hasValidMaze) {
    return false;
  }

  if (
    !gameState.playerPos ||
    !Number.isInteger(gameState.playerPos.row) ||
    !Number.isInteger(gameState.playerPos.col)
  ) {
    return false;
  }
  return true;
}

/**
 * Deterministic checkpoint identity for a completed inter-level transition.
 */
export function buildLevelTransitionCheckpointKey({
  transitionId,
  runId,
  level,
  seed,
} = {}) {
  const safeSeed =
    typeof seed === 'string' && seed.trim() ? seed.trim() : Number(seed) || 0;
  return `level-transition:${Number(transitionId) || 0}:run:${Number(runId) || 0}:lvl:${Number(level) || 1}:seed:${safeSeed}`;
}

function defaultGetLiveAuthContext() {
  const configured = Boolean(isFirebaseConfigured && firebaseAuth);
  const currentUser = configured ? firebaseAuth.currentUser : null;
  const uid =
    typeof currentUser?.uid === 'string' && currentUser.uid.trim()
      ? currentUser.uid.trim()
      : null;
  return {
    isConfigured: configured,
    uid,
    isAnonymous: Boolean(currentUser?.isAnonymous),
  };
}

function resolveNetInfoIsOnline(netState) {
  if (!netState) return true;
  if (netState.isConnected === false || netState.isInternetReachable === false) {
    return false;
  }
  return true;
}

/**
 * Creates an isolated, stateful autosave coordinator with concurrency locking,
 * checkpoint deduplication, periodic throttling, account-switch collision safety,
 * NetInfo connectivity handling, and injectable gameplay/settings adapters.
 */
export function createAutosaveController({
  writeAutosaveFn = writeAutosave,
  checkExistingAutosaveFn = (slotId, options) => hasSaveInSlot(slotId, options),
  getLiveAuthContext = defaultGetLiveAuthContext,
  getAutosaveEnabled = null,
  initialEnabled = true,
  getSnapshot: defaultGetSnapshot = null,
  checkEligibility: defaultCheckEligibility = null,
  hasUnsavedChanges: defaultHasUnsavedChanges = null,
  isOnlineFn = null,
  enableNetInfoListener = true,
  nowFn = () => Date.now(),
  minPeriodicIntervalMs = MIN_PERIODIC_AUTOSAVE_INTERVAL_MS,
  maxRetries = MAX_AUTOSAVE_RETRIES,
  onStatusChange = null,
  onAutosaveConfirmed = null,
} = {}) {
  const safeMinIntervalMs = Math.max(
    MIN_PERIODIC_AUTOSAVE_INTERVAL_MS,
    Number(minPeriodicIntervalMs) || MIN_PERIODIC_AUTOSAVE_INTERVAL_MS
  );
  const safeMaxRetries = Math.max(1, Math.floor(Number(maxRetries) || MAX_AUTOSAVE_RETRIES));

  let disposed = false;
  let enabled = Boolean(initialEnabled);
  let activeUid = null;
  let sessionEpoch = 0;
  let inFlight = false;
  let completedCheckpointKeys = new Set();
  let pendingRetryCheckpointKey = null;
  let retryCount = 0;
  let lastNonRetryableFailureFingerprint = null;
  let lastConfirmedFingerprint = null;
  let lastConfirmedAutosave = null;
  let lastPeriodicAnchorMs = nowFn();
  let queuedLevelTransition = null;
  let requiresExistingAutosaveCheck = false;
  let autosaveCollisionProtected = false;

  let isOnline = true;
  let netInfoUnsubscribe = null;
  let periodicTimerId = null;

  let runtimeAdapters = {
    getSnapshot: typeof defaultGetSnapshot === 'function' ? defaultGetSnapshot : null,
    checkEligibility:
      typeof defaultCheckEligibility === 'function' ? defaultCheckEligibility : null,
    hasUnsavedChanges:
      typeof defaultHasUnsavedChanges === 'function' ? defaultHasUnsavedChanges : null,
    getAutosaveEnabled:
      typeof getAutosaveEnabled === 'function' ? getAutosaveEnabled : null,
  };

  let statusState = {
    status: enabled ? AUTOSAVE_STATUS.IDLE : AUTOSAVE_STATUS.DISABLED,
    label: enabled ? '' : 'Autosave disabled',
    detail: enabled ? '' : 'Automatic cloud saves are turned off in Settings.',
    trigger: null,
    level: null,
    updatedAtMs: 0,
    uid: null,
    isOnline: true,
    retryCount: 0,
    lastConfirmedAutosave: null,
  };

  function resolveEffectiveEnabled(explicitOverride) {
    if (explicitOverride !== undefined) {
      return Boolean(explicitOverride);
    }
    if (typeof runtimeAdapters.getAutosaveEnabled === 'function') {
      const adapterValue = runtimeAdapters.getAutosaveEnabled();
      if (typeof adapterValue === 'boolean') {
        enabled = adapterValue;
      }
    }
    return enabled;
  }

  function emitStatus(nextPatch) {
    if (disposed) return;
    statusState = {
      ...statusState,
      ...nextPatch,
      uid: activeUid,
      isOnline,
      retryCount,
      lastConfirmedAutosave: lastConfirmedAutosave
        ? { ...lastConfirmedAutosave }
        : null,
      updatedAtMs: nowFn(),
    };
    onStatusChange?.({ ...statusState });
  }

  function hasUnconfirmedCheckpoint() {
    return Boolean(
      pendingRetryCheckpointKey &&
        !completedCheckpointKeys.has(pendingRetryCheckpointKey)
    );
  }

  function getStatus() {
    return {
      ...statusState,
      enabled: resolveEffectiveEnabled(),
      disposed,
      isOnline,
      retryCount,
      requiresExistingAutosaveCheck,
      autosaveCollisionProtected,
      hasUnconfirmedCheckpoint: hasUnconfirmedCheckpoint(),
      lastConfirmedAutosave: lastConfirmedAutosave
        ? { ...lastConfirmedAutosave }
        : null,
    };
  }

  function isInFlight() {
    return inFlight;
  }

  function setRuntimeAdapters(nextAdapters = {}) {
    if (disposed || !nextAdapters || typeof nextAdapters !== 'object') return;
    if ('getSnapshot' in nextAdapters) {
      runtimeAdapters.getSnapshot =
        typeof nextAdapters.getSnapshot === 'function'
          ? nextAdapters.getSnapshot
          : null;
    }
    if ('checkEligibility' in nextAdapters) {
      runtimeAdapters.checkEligibility =
        typeof nextAdapters.checkEligibility === 'function'
          ? nextAdapters.checkEligibility
          : null;
    }
    if ('hasUnsavedChanges' in nextAdapters) {
      runtimeAdapters.hasUnsavedChanges =
        typeof nextAdapters.hasUnsavedChanges === 'function'
          ? nextAdapters.hasUnsavedChanges
          : null;
    }
    if ('getAutosaveEnabled' in nextAdapters) {
      runtimeAdapters.getAutosaveEnabled =
        typeof nextAdapters.getAutosaveEnabled === 'function'
          ? nextAdapters.getAutosaveEnabled
          : null;
    }
  }

  function setEnabled(nextEnabled, { announceDisabled = false } = {}) {
    if (disposed) return;
    const normalized = Boolean(nextEnabled);
    const changed = normalized !== enabled;
    enabled = normalized;
    if (!enabled) {
      queuedLevelTransition = null;
      if ((changed || announceDisabled) && !inFlight) {
        emitStatus({
          status: AUTOSAVE_STATUS.DISABLED,
          label: 'Autosave disabled',
          detail: 'Automatic cloud saves are turned off in Settings.',
          trigger: null,
        });
      }
      return;
    }
    if (changed) {
      lastNonRetryableFailureFingerprint = null;
      retryCount = 0;
      lastPeriodicAnchorMs = nowFn();
      if (statusState.status === AUTOSAVE_STATUS.DISABLED) {
        emitStatus({
          status: AUTOSAVE_STATUS.IDLE,
          label: '',
          detail: '',
          trigger: null,
        });
      }
    }
  }

  function syncAccount(nextUid, { protectExistingAutosave = false } = {}) {
    if (disposed) return;
    const normalizedUid =
      typeof nextUid === 'string' && nextUid.trim() ? nextUid.trim() : null;
    if (normalizedUid === activeUid) {
      if (protectExistingAutosave && normalizedUid) {
        requiresExistingAutosaveCheck = true;
        autosaveCollisionProtected = false;
        lastNonRetryableFailureFingerprint = null;
        retryCount = 0;
      }
      return;
    }
    activeUid = normalizedUid;
    sessionEpoch += 1;
    completedCheckpointKeys = new Set();
    pendingRetryCheckpointKey = null;
    retryCount = 0;
    lastNonRetryableFailureFingerprint = null;
    lastConfirmedFingerprint = null;
    lastConfirmedAutosave = null;
    queuedLevelTransition = null;
    requiresExistingAutosaveCheck = Boolean(protectExistingAutosave && normalizedUid);
    autosaveCollisionProtected = false;
    lastPeriodicAnchorMs = nowFn();
    const currentlyEnabled = resolveEffectiveEnabled();
    emitStatus({
      status: currentlyEnabled ? AUTOSAVE_STATUS.IDLE : AUTOSAVE_STATUS.DISABLED,
      label: currentlyEnabled ? '' : 'Autosave disabled',
      detail: currentlyEnabled ? '' : 'Automatic cloud saves are turned off in Settings.',
      trigger: null,
      level: null,
    });
  }

  function markSessionBoundary({ resetCheckpointHistory = true } = {}) {
    if (disposed) return;
    sessionEpoch += 1;
    queuedLevelTransition = null;
    pendingRetryCheckpointKey = null;
    retryCount = 0;
    lastNonRetryableFailureFingerprint = null;
    requiresExistingAutosaveCheck = false;
    autosaveCollisionProtected = false;
    lastPeriodicAnchorMs = nowFn();
    if (resetCheckpointHistory) {
      completedCheckpointKeys = new Set();
      lastConfirmedFingerprint = null;
    }
  }

  function markRestoredSaveBaseline({ fingerprint = null } = {}) {
    if (disposed) return;
    sessionEpoch += 1;
    queuedLevelTransition = null;
    pendingRetryCheckpointKey = null;
    retryCount = 0;
    lastNonRetryableFailureFingerprint = null;
    requiresExistingAutosaveCheck = false;
    autosaveCollisionProtected = false;
    lastConfirmedFingerprint = typeof fingerprint === 'string' ? fingerprint : null;
    lastPeriodicAnchorMs = nowFn();
  }

  function markManualSaveBaseline({ fingerprint = null } = {}) {
    if (disposed) return;
    if (typeof fingerprint === 'string' && fingerprint) {
      lastConfirmedFingerprint = fingerprint;
    }
    pendingRetryCheckpointKey = null;
    retryCount = 0;
    lastNonRetryableFailureFingerprint = null;
    lastPeriodicAnchorMs = nowFn();
  }

  function clearTransientStatus() {
    if (disposed || inFlight) return;
    if (
      statusState.status === AUTOSAVE_STATUS.SAVED ||
      statusState.status === AUTOSAVE_STATUS.FAILED ||
      statusState.status === AUTOSAVE_STATUS.DISABLED
    ) {
      emitStatus({
        status: AUTOSAVE_STATUS.IDLE,
        label: '',
        detail: '',
        trigger: null,
      });
    }
  }

  async function drainQueuedLevelTransitionIfValid() {
    if (
      !disposed &&
      queuedLevelTransition &&
      resolveEffectiveEnabled() &&
      queuedLevelTransition.epoch === sessionEpoch
    ) {
      const nextQueued = queuedLevelTransition;
      queuedLevelTransition = null;
      await requestAutosave({
        trigger: nextQueued.trigger,
        checkpointKey: nextQueued.checkpointKey,
        getSnapshot: nextQueued.getSnapshot,
        checkEligibility: nextQueued.checkEligibility,
        hasUnsavedChanges: true,
      });
    }
  }

  async function resolveNetworkConnectivity() {
    if (typeof isOnlineFn === 'function') {
      try {
        return Boolean(await isOnlineFn());
      } catch {
        return isOnline;
      }
    }
    if (typeof NetInfo?.fetch === 'function') {
      try {
        const netState = await NetInfo.fetch();
        isOnline = resolveNetInfoIsOnline(netState);
      } catch {
        // Keep cached NetInfo state if transient fetch throws.
      }
    }
    return isOnline;
  }

  async function requestAutosave({
    trigger = AUTOSAVE_TRIGGERS.LEVEL_TRANSITION,
    checkpointKey = null,
    getSnapshot = null,
    snapshot = null,
    isEligible = true,
    checkEligibility = null,
    hasUnsavedChanges = true,
    enabledOverride,
  } = {}) {
    if (disposed) {
      return { ok: false, skipped: true, reason: 'disposed' };
    }

    const effectiveEnabled = resolveEffectiveEnabled(enabledOverride);

    // 1. Respect disabled autosave setting strictly (zero cloud writes)
    if (!effectiveEnabled) {
      queuedLevelTransition = null;
      return { ok: false, skipped: true, reason: 'disabled' };
    }

    // 2. Verify live gameplay stability before capturing or writing
    const eligibilityChecker =
      typeof checkEligibility === 'function'
        ? checkEligibility
        : runtimeAdapters.checkEligibility;
    const liveEligible =
      typeof eligibilityChecker === 'function'
        ? Boolean(eligibilityChecker())
        : Boolean(isEligible);
    if (!liveEligible) {
      return { ok: false, skipped: true, reason: 'not_eligible' };
    }

    const snapshotGetter =
      typeof getSnapshot === 'function' ? getSnapshot : runtimeAdapters.getSnapshot;
    const resolvedSnapshot =
      snapshot || (typeof snapshotGetter === 'function' ? snapshotGetter() : null);
    if (!resolvedSnapshot?.gameState || resolvedSnapshot.isSandbox) {
      return { ok: false, skipped: true, reason: 'not_eligible' };
    }

    // 3. Re-check live Firebase configuration & authenticated UID before write.
    const preAuth = getLiveAuthContext();
    if (!preAuth?.isConfigured) {
      return { ok: false, skipped: true, reason: 'unconfigured' };
    }

    if (!preAuth.uid) {
      if (activeUid !== null) {
        syncAccount(null);
      }
      return { ok: false, skipped: true, reason: 'unauthenticated' };
    }

    if (preAuth.uid !== activeUid) {
      syncAccount(preAuth.uid, {
        protectExistingAutosave: activeUid !== null,
      });
    }

    // 4. Deduplicate completed level-transition checkpoints
    if (
      trigger === AUTOSAVE_TRIGGERS.LEVEL_TRANSITION &&
      checkpointKey &&
      completedCheckpointKeys.has(checkpointKey)
    ) {
      return { ok: false, skipped: true, reason: 'duplicate_checkpoint' };
    }

    const currentFingerprint = createGameplayProgressFingerprint(
      resolvedSnapshot.gameState
    );

    const resolvedHasUnsaved =
      typeof hasUnsavedChanges === 'function'
        ? Boolean(hasUnsavedChanges())
        : typeof runtimeAdapters.hasUnsavedChanges === 'function' &&
            trigger === AUTOSAVE_TRIGGERS.PERIODIC
          ? Boolean(runtimeAdapters.hasUnsavedChanges())
          : Boolean(hasUnsavedChanges);

    // 5. Enforce minimum 60s interval for periodic saves (or 5s backoff when retrying)
    const now = nowFn();
    const isRetryingFailedCheckpoint = hasUnconfirmedCheckpoint();
    if (trigger === AUTOSAVE_TRIGGERS.PERIODIC) {
      if (
        !isRetryingFailedCheckpoint &&
        lastNonRetryableFailureFingerprint &&
        currentFingerprint === lastNonRetryableFailureFingerprint
      ) {
        return {
          ok: false,
          skipped: true,
          reason: 'non_retryable_failure_unchanged',
        };
      }
      if (isRetryingFailedCheckpoint && retryCount >= safeMaxRetries) {
        return {
          ok: false,
          skipped: true,
          reason: 'max_retries_reached',
        };
      }
      const requiredIntervalMs = isRetryingFailedCheckpoint
        ? Math.min(safeMinIntervalMs, 5_000)
        : safeMinIntervalMs;
      if (now - lastPeriodicAnchorMs < requiredIntervalMs) {
        return { ok: false, skipped: true, reason: 'throttled' };
      }
      if (
        !isRetryingFailedCheckpoint &&
        (!resolvedHasUnsaved ||
          (lastConfirmedFingerprint && currentFingerprint === lastConfirmedFingerprint))
      ) {
        return { ok: false, skipped: true, reason: 'unchanged' };
      }
    }

    // 5.5. Protect existing autosave on switched-to account
    if (autosaveCollisionProtected) {
      lastPeriodicAnchorMs = now;
      if (trigger === AUTOSAVE_TRIGGERS.LEVEL_TRANSITION) {
        emitStatus({
          status: AUTOSAVE_STATUS.FAILED,
          label: 'Existing Autosave protected',
          detail:
            'Your account already has a cloud Autosave. Use Save Game in the Pause Menu to save this run to a manual slot.',
          trigger,
          level: resolvedSnapshot.gameState.currentLevel ?? 1,
        });
      }
      return {
        ok: false,
        skipped: true,
        protectedExistingAutosave: true,
        reason: 'existing_autosave_protected',
      };
    }

    // 6. Check connectivity via NetInfo before acquiring write lock
    const preNetworkEpoch = sessionEpoch;
    const preNetworkUid = preAuth.uid;
    const networkOnline = await resolveNetworkConnectivity();
    if (disposed) {
      return { ok: false, skipped: true, reason: 'disposed' };
    }
    if (sessionEpoch !== preNetworkEpoch) {
      return { ok: false, stale: true, reason: 'session_changed' };
    }
    if (!resolveEffectiveEnabled()) {
      return { ok: false, skipped: true, reason: 'disabled' };
    }
    if (autosaveCollisionProtected) {
      return {
        ok: false,
        skipped: true,
        protectedExistingAutosave: true,
        reason: 'existing_autosave_protected',
      };
    }
    const postNetworkAuth = getLiveAuthContext();
    if (
      !postNetworkAuth?.isConfigured ||
      !postNetworkAuth.uid ||
      postNetworkAuth.uid !== preNetworkUid
    ) {
      return { ok: false, stale: true, reason: 'account_changed' };
    }
    if (!networkOnline) {
      const targetCheckpoint =
        checkpointKey || (isRetryingFailedCheckpoint ? pendingRetryCheckpointKey : null);
      if (targetCheckpoint) {
        pendingRetryCheckpointKey = targetCheckpoint;
      }
      lastPeriodicAnchorMs = nowFn();
      const offlineError = {
        code: CLOUD_SAVE_ERROR_CODES.NETWORK_OFFLINE,
        message: 'Unable to reach cloud storage while offline.',
        retryable: true,
      };
      emitStatus({
        status: AUTOSAVE_STATUS.FAILED,
        label: 'Autosave pending reconnect',
        detail: mapAutosaveErrorMessage(offlineError),
        trigger,
        level: resolvedSnapshot.gameState.currentLevel ?? 1,
      });
      return {
        ok: false,
        error: offlineError,
      };
    }

    // 7. Prevent overlapping writes via in-flight lock
    if (inFlight) {
      if (trigger === AUTOSAVE_TRIGGERS.LEVEL_TRANSITION) {
        queuedLevelTransition = {
          trigger,
          checkpointKey,
          getSnapshot:
            typeof snapshotGetter === 'function'
              ? snapshotGetter
              : () => resolvedSnapshot,
          checkEligibility:
            typeof eligibilityChecker === 'function'
              ? eligibilityChecker
              : () => Boolean(isEligible),
          epoch: sessionEpoch,
        };
        return { ok: false, queued: true, reason: 'in_flight_queued' };
      }
      return { ok: false, skipped: true, reason: 'in_flight' };
    }

    const writeEpoch = sessionEpoch;
    const writeUid = preAuth.uid;
    const writeLevel = resolvedSnapshot.gameState.currentLevel ?? 1;
    const effectiveCheckpointKey =
      checkpointKey || (isRetryingFailedCheckpoint ? pendingRetryCheckpointKey : null);

    if (
      lastNonRetryableFailureFingerprint &&
      (trigger === AUTOSAVE_TRIGGERS.LEVEL_TRANSITION ||
        currentFingerprint !== lastNonRetryableFailureFingerprint)
    ) {
      lastNonRetryableFailureFingerprint = null;
    }

    inFlight = true;
    lastPeriodicAnchorMs = now;

    // 7.5. Verify whether the switched-to account already has an `autosave` document
    if (requiresExistingAutosaveCheck) {
      let existingCheck;
      try {
        existingCheck = await checkExistingAutosaveFn(AUTOSAVE_SLOT_ID, {
          expectedUid: writeUid,
          isOnline: networkOnline,
        });
      } catch (error) {
        existingCheck = {
          ok: false,
          error: {
            code: CLOUD_SAVE_ERROR_CODES.UNEXPECTED,
            message: error?.message || 'Unable to verify existing cloud autosave.',
            retryable: true,
          },
        };
      }

      const postCheckAuth = getLiveAuthContext();
      if (
        disposed ||
        sessionEpoch !== writeEpoch ||
        !resolveEffectiveEnabled() ||
        !postCheckAuth?.uid ||
        postCheckAuth.uid !== writeUid
      ) {
        inFlight = false;
        await drainQueuedLevelTransitionIfValid();
        return {
          ok: false,
          stale: true,
          reason: disposed
            ? 'disposed'
            : !resolveEffectiveEnabled()
              ? 'disabled'
              : 'account_or_session_changed',
        };
      }

      if (!existingCheck?.ok) {
        inFlight = false;
        if (isRetryableAutosaveError(existingCheck?.error)) {
          if (effectiveCheckpointKey) {
            pendingRetryCheckpointKey = effectiveCheckpointKey;
          }
          retryCount += 1;
        } else {
          pendingRetryCheckpointKey = null;
          retryCount = 0;
          lastNonRetryableFailureFingerprint = currentFingerprint;
        }
        lastPeriodicAnchorMs = nowFn();
        emitStatus({
          status: AUTOSAVE_STATUS.FAILED,
          label: 'Autosave failed',
          detail: mapAutosaveErrorMessage(existingCheck?.error),
          trigger,
          level: writeLevel,
        });
        await drainQueuedLevelTransitionIfValid();
        return existingCheck;
      }

      if (existingCheck.data?.exists) {
        inFlight = false;
        requiresExistingAutosaveCheck = false;
        autosaveCollisionProtected = true;
        pendingRetryCheckpointKey = null;
        retryCount = 0;
        lastPeriodicAnchorMs = nowFn();
        emitStatus({
          status: AUTOSAVE_STATUS.FAILED,
          label: 'Existing Autosave protected',
          detail:
            'Your account already has a cloud Autosave. Use Save Game in the Pause Menu to save this run to a manual slot.',
          trigger,
          level: writeLevel,
        });
        await drainQueuedLevelTransitionIfValid();
        return {
          ok: false,
          skipped: true,
          protectedExistingAutosave: true,
          reason: 'existing_autosave_protected',
        };
      }

      requiresExistingAutosaveCheck = false;
    }

    emitStatus({
      status: AUTOSAVE_STATUS.SAVING,
      label: 'Autosaving...',
      detail: `Saving Level ${writeLevel} to cloud Autosave slot`,
      trigger,
      level: writeLevel,
    });

    let result;
    try {
      result = await writeAutosaveFn(resolvedSnapshot.gameState, {
        playtimeMs: resolvedSnapshot.playtimeMs,
        score: resolvedSnapshot.score,
        expectedUid: writeUid,
        isOnline: networkOnline,
      });
    } catch (error) {
      result = {
        ok: false,
        error: {
          code: CLOUD_SAVE_ERROR_CODES.UNEXPECTED,
          message: error?.message || 'Autosave failed.',
          retryable: true,
        },
      };
    } finally {
      inFlight = false;
    }

    // 8. Re-verify active account & session epoch after async write completes
    const postAuth = getLiveAuthContext();
    const accountOrSessionChanged =
      disposed ||
      sessionEpoch !== writeEpoch ||
      !postAuth?.uid ||
      postAuth.uid !== writeUid;

    if (accountOrSessionChanged) {
      await drainQueuedLevelTransitionIfValid();
      return {
        ok: false,
        stale: true,
        reason: disposed ? 'disposed' : 'account_or_session_changed',
      };
    }

    if (result?.ok) {
      if (effectiveCheckpointKey) {
        completedCheckpointKeys.add(effectiveCheckpointKey);
      }
      if (
        pendingRetryCheckpointKey &&
        (!effectiveCheckpointKey ||
          pendingRetryCheckpointKey === effectiveCheckpointKey)
      ) {
        completedCheckpointKeys.add(pendingRetryCheckpointKey);
        pendingRetryCheckpointKey = null;
      }
      retryCount = 0;
      lastNonRetryableFailureFingerprint = null;
      lastConfirmedFingerprint = currentFingerprint;
      lastConfirmedAutosave = {
        uid: writeUid,
        slotId: AUTOSAVE_SLOT_ID,
        level: writeLevel,
        savedAtMs: nowFn(),
        checkpointKey: effectiveCheckpointKey || null,
      };
      lastPeriodicAnchorMs = nowFn();

      emitStatus({
        status: AUTOSAVE_STATUS.SAVED,
        label: 'Autosaved',
        detail: `Level ${writeLevel} stored in Autosave slot`,
        trigger,
        level: writeLevel,
      });

      onAutosaveConfirmed?.({
        uid: writeUid,
        snapshot: resolvedSnapshot,
        fingerprint: currentFingerprint,
        result,
        checkpointKey: effectiveCheckpointKey,
        trigger,
      });
    } else {
      if (isRetryableAutosaveError(result?.error)) {
        if (effectiveCheckpointKey) {
          pendingRetryCheckpointKey = effectiveCheckpointKey;
        }
        retryCount += 1;
      } else {
        pendingRetryCheckpointKey = null;
        retryCount = 0;
        lastNonRetryableFailureFingerprint = currentFingerprint;
      }
      lastPeriodicAnchorMs = nowFn();
      emitStatus({
        status: AUTOSAVE_STATUS.FAILED,
        label: 'Autosave failed',
        detail: mapAutosaveErrorMessage(result?.error),
        trigger,
        level: writeLevel,
      });
    }

    // 9. Drain at most one queued level-transition checkpoint if still valid & enabled
    await drainQueuedLevelTransitionIfValid();

    return result;
  }

  function stopPeriodic() {
    if (periodicTimerId !== null) {
      clearInterval(periodicTimerId);
      periodicTimerId = null;
    }
  }

  function startPeriodic({
    getSnapshot: intervalGetSnapshot = null,
    checkEligibility: intervalCheckEligibility = null,
    hasUnsavedChanges: intervalHasUnsaved = null,
    intervalMs = safeMinIntervalMs,
  } = {}) {
    if (disposed) return;
    stopPeriodic();

    if (
      intervalGetSnapshot ||
      intervalCheckEligibility ||
      intervalHasUnsaved
    ) {
      setRuntimeAdapters({
        ...(intervalGetSnapshot ? { getSnapshot: intervalGetSnapshot } : {}),
        ...(intervalCheckEligibility
          ? { checkEligibility: intervalCheckEligibility }
          : {}),
        ...(intervalHasUnsaved !== null
          ? { hasUnsavedChanges: intervalHasUnsaved }
          : {}),
      });
    }

    const effectiveTickMs = Math.max(
      5_000,
      Number(intervalMs) || safeMinIntervalMs
    );
    periodicTimerId = setInterval(() => {
      if (disposed) {
        stopPeriodic();
        return;
      }
      void requestAutosave({
        trigger: AUTOSAVE_TRIGGERS.PERIODIC,
        getSnapshot: runtimeAdapters.getSnapshot,
        checkEligibility: runtimeAdapters.checkEligibility,
        hasUnsavedChanges: runtimeAdapters.hasUnsavedChanges ?? true,
      });
    }, effectiveTickMs);
  }

  function stop() {
    stopPeriodic();
    queuedLevelTransition = null;
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    stop();
    if (typeof netInfoUnsubscribe === 'function') {
      try {
        netInfoUnsubscribe();
      } catch {
        // Ignore teardown errors
      }
      netInfoUnsubscribe = null;
    }
    runtimeAdapters = {
      getSnapshot: null,
      checkEligibility: null,
      hasUnsavedChanges: null,
      getAutosaveEnabled: null,
    };
  }

  if (enableNetInfoListener && typeof NetInfo?.addEventListener === 'function') {
    if (typeof NetInfo?.fetch === 'function') {
      NetInfo.fetch()
        .then((netState) => {
          if (!disposed) {
            isOnline = resolveNetInfoIsOnline(netState);
          }
        })
        .catch(() => {});
    }

    netInfoUnsubscribe = NetInfo.addEventListener((netState) => {
      if (disposed) return;
      const wasOnline = isOnline;
      isOnline = resolveNetInfoIsOnline(netState);
      if (
        !wasOnline &&
        isOnline &&
        resolveEffectiveEnabled() &&
        !inFlight &&
        hasUnconfirmedCheckpoint() &&
        retryCount < safeMaxRetries &&
        typeof runtimeAdapters.getSnapshot === 'function'
      ) {
        void requestAutosave({
          trigger: AUTOSAVE_TRIGGERS.LEVEL_TRANSITION,
          checkpointKey: pendingRetryCheckpointKey,
          getSnapshot: runtimeAdapters.getSnapshot,
          checkEligibility: runtimeAdapters.checkEligibility,
          hasUnsavedChanges: true,
        });
      }
    });
  }

  return {
    getStatus,
    isInFlight,
    hasUnconfirmedCheckpoint,
    setRuntimeAdapters,
    setEnabled,
    syncAccount,
    markSessionBoundary,
    markRestoredSaveBaseline,
    markManualSaveBaseline,
    clearTransientStatus,
    requestAutosave,
    startPeriodic,
    stopPeriodic,
    stop,
    dispose,
  };
}
