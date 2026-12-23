/**
 * Gameplay Autosave Lifecycle Coordinator for THE ABYSS (Android / Expo)
 *
 * Thin, timer-free coordination layer between `GameplayScreen.jsx` and the
 * existing `AutosaveContext` / `autosaveController` contract.
 *
 * Guarantees:
 * - Zero competing timers or schedulers: delegates periodic scheduling strictly
 *   to `startPeriodicAutosave()` / `stopAutosave()` owned by `autosaveController`.
 * - Zero duplicate save-state serialization: delegates snapshots strictly to the
 *   live gameplay `getSnapshot()` / `hasUnsavedChanges()` callbacks.
 * - Registers adapters only when a valid, ready, authenticated, non-sandbox
 *   gameplay session is active, and clears them safely on invalidation/unmount.
 * - Guards every registered callback with a monotonic ownership token bound to
 *   the active `{ sessionKey, authUid }` pair so stale closures from old runs,
 *   restarts, or previous accounts can never read or save a newer session.
 * - Deduplicates completed inter-level transition autosave triggers and rejects
 *   canceled or superseded transitions.
 * - Ensures cleanup for an older session cannot stop a newer active session.
 */

export function createGameplayAutosaveLifecycle({
  registerGameplayAdapters = null,
  startPeriodicAutosave = null,
  requestPeriodicAutosave = null,
  requestLevelTransitionAutosave = null,
  stopAutosave = null,
} = {}) {
  let disposed = false;
  let activeToken = 0;
  let registered = false;
  let periodicRunning = false;
  let currentSessionKey = null;
  let currentAuthUid = null;
  let currentAutosaveEnabled = false;
  let requestedTransitionKeys = new Set();

  let latestCallbacks = {
    getSnapshot: null,
    checkEligibility: null,
    hasUnsavedChanges: null,
  };

  let wrappedAdapters = null;

  function normalizeAuthUid(rawUid) {
    return typeof rawUid === 'string' && rawUid.trim() ? rawUid.trim() : null;
  }

  function clearRegisteredAdapters() {
    if (!registered) {
      return;
    }
    registered = false;
    wrappedAdapters = null;
    latestCallbacks = {
      getSnapshot: null,
      checkEligibility: null,
      hasUnsavedChanges: null,
    };
    if (typeof registerGameplayAdapters === 'function') {
      registerGameplayAdapters({
        getSnapshot: null,
        checkEligibility: null,
        hasUnsavedChanges: null,
      });
    }
  }

  function stopPeriodicIfRunning(force = false) {
    if (!periodicRunning && !force) {
      return;
    }
    periodicRunning = false;
    if (typeof stopAutosave === 'function') {
      stopAutosave();
    }
  }

  function invalidateActiveSession({ forceStop = false } = {}) {
    activeToken += 1;
    stopPeriodicIfRunning(forceStop);
    clearRegisteredAdapters();
    currentSessionKey = null;
    currentAuthUid = null;
    currentAutosaveEnabled = false;
    requestedTransitionKeys = new Set();
  }

  function buildTokenBoundAdapters(token, boundSessionKey, boundAuthUid) {
    const isStillOwner = () =>
      !disposed &&
      registered &&
      token === activeToken &&
      boundSessionKey === currentSessionKey &&
      boundAuthUid === currentAuthUid;

    return {
      getSnapshot: () => {
        if (!isStillOwner()) return null;
        const fn = latestCallbacks.getSnapshot;
        if (typeof fn !== 'function') return null;
        return fn();
      },
      checkEligibility: () => {
        if (!isStillOwner()) return false;
        const fn = latestCallbacks.checkEligibility;
        if (typeof fn !== 'function') return false;
        return Boolean(fn());
      },
      hasUnsavedChanges: () => {
        if (!isStillOwner()) return false;
        const fn = latestCallbacks.hasUnsavedChanges;
        if (typeof fn !== 'function') return true;
        return Boolean(fn());
      },
    };
  }

  /**
   * Synchronizes adapter registration and periodic autosave scheduling with
   * the current gameplay session, settings, auth, and app foreground state.
   * Safe to invoke repeatedly during React renders/effects without duplicating
   * registrations or restarting the controller's periodic interval timer.
   */
  function syncSession({
    sessionKey = null,
    authUid = null,
    isReady = false,
    isSandbox = false,
    autosaveEnabled = false,
    isAppActive = true,
    getSnapshot = null,
    checkEligibility = null,
    hasUnsavedChanges = null,
  } = {}) {
    if (disposed) {
      return {
        registered: false,
        periodicRunning: false,
        sessionKey: null,
      };
    }

    const normalizedSessionKey =
      sessionKey !== null && sessionKey !== undefined && String(sessionKey).trim()
        ? String(sessionKey).trim()
        : null;
    const normalizedUid = normalizeAuthUid(authUid);
    const canRegister = Boolean(
      normalizedSessionKey &&
        normalizedUid &&
        isReady &&
        !isSandbox &&
        typeof getSnapshot === 'function'
    );

    if (!canRegister) {
      if (registered || periodicRunning || currentSessionKey !== null) {
        invalidateActiveSession();
      }
      return {
        registered: false,
        periodicRunning: false,
        sessionKey: null,
      };
    }

    const identityChanged =
      !registered ||
      normalizedSessionKey !== currentSessionKey ||
      normalizedUid !== currentAuthUid;

    if (identityChanged) {
      stopPeriodicIfRunning();
      clearRegisteredAdapters();

      activeToken += 1;
      currentSessionKey = normalizedSessionKey;
      currentAuthUid = normalizedUid;
      requestedTransitionKeys = new Set();

      const token = activeToken;
      wrappedAdapters = buildTokenBoundAdapters(
        token,
        normalizedSessionKey,
        normalizedUid
      );
      registered = true;
      latestCallbacks = {
        getSnapshot,
        checkEligibility,
        hasUnsavedChanges,
      };
      if (typeof registerGameplayAdapters === 'function') {
        registerGameplayAdapters(wrappedAdapters);
      }
    } else {
      latestCallbacks = {
        getSnapshot,
        checkEligibility,
        hasUnsavedChanges,
      };
    }

    currentAutosaveEnabled = Boolean(autosaveEnabled);
    const shouldRunPeriodic = Boolean(currentAutosaveEnabled && isAppActive);

    if (shouldRunPeriodic) {
      if (!periodicRunning) {
        periodicRunning = true;
        if (typeof startPeriodicAutosave === 'function') {
          startPeriodicAutosave();
        }
      }
    } else if (periodicRunning) {
      stopPeriodicIfRunning();
    }

    return {
      registered,
      periodicRunning,
      sessionKey: currentSessionKey,
    };
  }

  /**
   * Explicitly requests a periodic autosave through the controller without
   * creating any secondary timer.
   */
  function requestPeriodic(options = {}) {
    if (
      disposed ||
      !registered ||
      !currentAutosaveEnabled ||
      typeof requestPeriodicAutosave !== 'function'
    ) {
      return Promise.resolve({
        ok: false,
        skipped: true,
        reason: disposed
          ? 'disposed'
          : !currentAutosaveEnabled
            ? 'disabled'
            : 'not_registered',
      });
    }

    return requestPeriodicAutosave({
      ...options,
      ...(wrappedAdapters
        ? {
            getSnapshot: options.getSnapshot || wrappedAdapters.getSnapshot,
            checkEligibility:
              options.checkEligibility || wrappedAdapters.checkEligibility,
            hasUnsavedChanges:
              options.hasUnsavedChanges ?? wrappedAdapters.hasUnsavedChanges,
          }
        : {}),
    });
  }

  /**
   * Dispatches a deduplicated inter-level transition autosave through the
   * existing controller contract. Rejects canceled, superseded, duplicate,
   * disabled, or obsolete-session transition requests.
   */
  function triggerLevelTransitionAutosave({
    transitionId,
    runId,
    level,
    seed,
    sessionKey = null,
    isCancelled = false,
    isSuperseded = false,
    snapshot = null,
    ...rest
  } = {}) {
    if (disposed) {
      return Promise.resolve({ ok: false, skipped: true, reason: 'disposed' });
    }
    if (isCancelled) {
      return Promise.resolve({ ok: false, skipped: true, reason: 'cancelled' });
    }
    if (isSuperseded) {
      return Promise.resolve({ ok: false, skipped: true, reason: 'superseded' });
    }
    if (
      sessionKey !== null &&
      currentSessionKey !== null &&
      String(sessionKey).trim() !== currentSessionKey
    ) {
      return Promise.resolve({ ok: false, stale: true, reason: 'session_changed' });
    }
    if (!registered || !currentSessionKey || !currentAuthUid) {
      return Promise.resolve({
        ok: false,
        skipped: true,
        reason: 'not_registered',
      });
    }
    if (!currentAutosaveEnabled) {
      return Promise.resolve({ ok: false, skipped: true, reason: 'disabled' });
    }
    const numericTransitionId = Number(transitionId) || 0;
    if (numericTransitionId <= 0) {
      return Promise.resolve({
        ok: false,
        skipped: true,
        reason: 'invalid_transition_id',
      });
    }
    if (typeof requestLevelTransitionAutosave !== 'function') {
      return Promise.resolve({
        ok: false,
        skipped: true,
        reason: 'unavailable',
      });
    }

    const dedupeKey = `${currentSessionKey}:tx:${numericTransitionId}:run:${Number(runId) || 0}:lvl:${Number(level) || 1}`;
    if (requestedTransitionKeys.has(dedupeKey)) {
      return Promise.resolve({
        ok: false,
        skipped: true,
        reason: 'duplicate_transition',
      });
    }
    requestedTransitionKeys.add(dedupeKey);

    return requestLevelTransitionAutosave({
      transitionId: numericTransitionId,
      runId,
      level,
      seed,
      ...(snapshot ? { snapshot } : {}),
      ...(wrappedAdapters
        ? {
            getSnapshot: rest.getSnapshot || wrappedAdapters.getSnapshot,
            checkEligibility:
              rest.checkEligibility || wrappedAdapters.checkEligibility,
          }
        : {}),
      ...rest,
    });
  }

  /**
   * Cleans up adapters and stops periodic scheduling for a specific session.
   * Safe no-op if a newer session has already superseded `expectedSessionKey`.
   */
  function cleanupForSession(expectedSessionKey = null) {
    if (disposed) return false;
    if (
      expectedSessionKey !== null &&
      expectedSessionKey !== undefined &&
      currentSessionKey !== null &&
      String(expectedSessionKey).trim() !== currentSessionKey
    ) {
      return false;
    }
    invalidateActiveSession({ forceStop: true });
    return true;
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    invalidateActiveSession({ forceStop: true });
  }

  function getState() {
    return {
      disposed,
      registered,
      periodicRunning,
      sessionKey: currentSessionKey,
      authUid: currentAuthUid,
      autosaveEnabled: currentAutosaveEnabled,
      token: activeToken,
    };
  }

  return {
    syncSession,
    requestPeriodic,
    triggerLevelTransitionAutosave,
    cleanupForSession,
    dispose,
    getState,
  };
}
