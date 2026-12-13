import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import NetInfo from '@react-native-community/netinfo';
import {
  clearPendingSettingsSyncUid,
  computeSettingsDigest,
  extractCanonicalSettings,
  getDefaultAllSettings,
  getPendingSettingsSyncUid,
  hasExplicitLocalSettingsPreferences,
  hydratePersistedSettings,
  isSettingsStorageHydrated,
  loadSettingsSyncMeta,
  sanitizeAllSettings,
  savePersistedSettings,
  saveSettingsSyncMeta,
  setPendingSettingsSyncUid,
} from '../utils/persistence';
import {
  CLOUD_SETTINGS_ERROR_CODES,
  loadCloudSettings,
  saveCloudSettings,
} from '../services/cloudSettingsService';

export const CLOUD_SETTINGS_SYNC_STATES = Object.freeze({
  LOCAL_ONLY: 'LOCAL_ONLY',
  HYDRATING_CLOUD: 'HYDRATING_CLOUD',
  HYDRATE_ERROR_LOCAL_FALLBACK: 'HYDRATE_ERROR_LOCAL_FALLBACK',
  SYNCED: 'SYNCED',
  DIRTY_PENDING: 'DIRTY_PENDING',
  SAVING: 'SAVING',
  OFFLINE_PENDING: 'OFFLINE_PENDING',
});

export const CLOUD_SETTINGS_DEBOUNCE_MS = 700;
export const MAX_OFFLINE_SYNC_RETRIES = 3;

function resolveNetInfoOnline(netState) {
  if (!netState) return true;
  // Treat null isInternetReachable on startup as potentially online; only
  // explicit false indicates offline.
  if (netState.isConnected === false || netState.isInternetReachable === false) {
    return false;
  }
  return true;
}

function createEmptyPreHydrationEdits() {
  return {
    resetRequested: false,
    patches: new Map(),
  };
}

function hasPreHydrationEdits(pendingEdits) {
  return Boolean(
    pendingEdits &&
      (pendingEdits.resetRequested ||
        (pendingEdits.patches && pendingEdits.patches.size > 0))
  );
}

function applyPreHydrationEdits(baseSettings, pendingEdits) {
  if (!hasPreHydrationEdits(pendingEdits)) {
    return sanitizeAllSettings(baseSettings);
  }

  const working = pendingEdits.resetRequested
    ? getDefaultAllSettings()
    : sanitizeAllSettings(baseSettings);

  if (pendingEdits.patches && pendingEdits.patches.size > 0) {
    pendingEdits.patches.forEach(({ category, key, value }) => {
      if (!category || !key || !working[category]) return;
      if (category === 'controls' && key === 'keyBindings' && value && typeof value === 'object') {
        working.controls = {
          ...working.controls,
          keyBindings: {
            ...working.controls.keyBindings,
            ...value,
          },
        };
        return;
      }
      working[category] = {
        ...working[category],
        [key]: value,
      };
    });
  }

  return sanitizeAllSettings(working);
}

/**
 * Synchronizes canonical user settings between React state, AsyncStorage, and
 * Firestore `players/{uid}/settings/preferences` without blocking startup,
 * exposing prior account settings, or syncing Local Guest sessions.
 */
export function useCloudSettingsSync({ settings, setSettings, auth }) {
  const [syncState, setSyncState] = useState(
    CLOUD_SETTINGS_SYNC_STATES.LOCAL_ONLY
  );
  const [isLocalHydrated, setIsLocalHydrated] = useState(() =>
    isSettingsStorageHydrated()
  );
  const [isOnline, setIsOnline] = useState(true);
  const [lastSyncError, setLastSyncError] = useState(null);

  const syncStateRef = useRef(syncState);
  const isLocalHydratedRef = useRef(isLocalHydrated);
  const isOnlineRef = useRef(isOnline);
  const latestSettingsRef = useRef(settings);
  const setSettingsRef = useRef(setSettings);

  const authEpochRef = useRef(0);
  const hasSettledAuthRef = useRef(false);
  const activeUidRef = useRef(null);
  const hydratedUidRef = useRef(null);
  const hydrationInFlightRef = useRef(false);
  const needsRehydrationRef = useRef(false);

  const docExistsRef = useRef(false);
  const cloudCreatedAtRef = useRef(null);
  const needsCreatedAtHealRef = useRef(false);
  const lastSyncedDigestRef = useRef(null);

  const debounceTimerRef = useRef(null);
  const writeInFlightUidRef = useRef(null);
  const queuedWriteAfterInFlightRef = useRef(false);
  const retryCountRef = useRef(0);
  const isMountedRef = useRef(true);

  const preHydrationEditsRef = useRef(createEmptyPreHydrationEdits());

  const updateSyncState = useCallback((nextState) => {
    syncStateRef.current = nextState;
    if (isMountedRef.current) {
      setSyncState(nextState);
    }
  }, []);

  const updateLastSyncError = useCallback((nextError) => {
    if (isMountedRef.current) {
      setLastSyncError(nextError || null);
    }
  }, []);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    latestSettingsRef.current = settings;
  }, [settings]);

  useEffect(() => {
    setSettingsRef.current = setSettings;
  }, [setSettings]);

  const clearDebounceTimer = useCallback(() => {
    if (debounceTimerRef.current !== null) {
      clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
  }, []);

  // Initial asynchronous AsyncStorage hydration (non-blocking)
  useEffect(() => {
    let active = true;

    if (isLocalHydratedRef.current) {
      return undefined;
    }

    hydratePersistedSettings()
      .then((hydrated) => {
        if (!active || !isMountedRef.current) return;
        isLocalHydratedRef.current = true;

        // Commit local storage snapshot only if cloud hydration has not already
        // populated an authenticated user's settings.
        if (!hydratedUidRef.current) {
          const resolved = applyPreHydrationEdits(
            hydrated.settings,
            preHydrationEditsRef.current
          );
          latestSettingsRef.current = resolved;
          setSettingsRef.current?.(resolved);
        }

        setIsLocalHydrated(true);
      })
      .catch(() => {
        if (!active || !isMountedRef.current) return;
        isLocalHydratedRef.current = true;
        setIsLocalHydrated(true);
      });

    return () => {
      active = false;
    };
  }, []);

  const flushCloudSave = useCallback(
    async (targetUid = null, options = {}) => {
      const uid = targetUid || activeUidRef.current;
      if (!uid) return false;
      if (activeUidRef.current !== uid) return false;
      if (hydrationInFlightRef.current || hydratedUidRef.current !== uid) {
        return false;
      }

      if (writeInFlightUidRef.current === uid) {
        queuedWriteAfterInFlightRef.current = true;
        return false;
      }
      if (writeInFlightUidRef.current !== null) {
        return false;
      }

      if (!isOnlineRef.current) {
        void setPendingSettingsSyncUid(uid);
        updateLastSyncError({
          code: CLOUD_SETTINGS_ERROR_CODES.NETWORK_OFFLINE,
          message:
            'You appear to be offline. Settings are saved locally and will sync later.',
          retryable: true,
        });
        updateSyncState(CLOUD_SETTINGS_SYNC_STATES.OFFLINE_PENDING);
        return false;
      }

      const opEpoch = authEpochRef.current;
      writeInFlightUidRef.current = uid;

      try {
        let forceWrite = Boolean(options.force);
        let clearGuestMigration = Boolean(options.clearGuestMigration);

        while (true) {
          if (
            opEpoch !== authEpochRef.current ||
            activeUidRef.current !== uid
          ) {
            queuedWriteAfterInFlightRef.current = false;
            return false;
          }

          const canonicalToSave = sanitizeAllSettings(latestSettingsRef.current);
          const nextDigest = computeSettingsDigest(canonicalToSave);

          if (
            !forceWrite &&
            docExistsRef.current &&
            lastSyncedDigestRef.current === nextDigest
          ) {
            const currentMeta = loadSettingsSyncMeta();
            if (currentMeta.pendingSyncUid === uid || getPendingSettingsSyncUid() === uid) {
              saveSettingsSyncMeta({
                ...currentMeta,
                pendingSyncUid: null,
                lastSyncedUid: uid,
                lastSyncedDigest: nextDigest,
                updatedAtMs: Date.now(),
              });
              void clearPendingSettingsSyncUid();
            }
            queuedWriteAfterInFlightRef.current = false;
            updateLastSyncError(null);
            updateSyncState(CLOUD_SETTINGS_SYNC_STATES.SYNCED);
            return true;
          }

          queuedWriteAfterInFlightRef.current = false;
          updateSyncState(CLOUD_SETTINGS_SYNC_STATES.SAVING);

          const result = await saveCloudSettings(uid, canonicalToSave, {
            existingCreatedAt: cloudCreatedAtRef.current,
            docExists: docExistsRef.current,
            healCreatedAt: needsCreatedAtHealRef.current,
            isOnline: isOnlineRef.current,
          });

          // Discard stale response if user switched accounts or signed out mid-flight
          if (
            opEpoch !== authEpochRef.current ||
            activeUidRef.current !== uid
          ) {
            queuedWriteAfterInFlightRef.current = false;
            return false;
          }

          if (result.ok) {
            docExistsRef.current = true;
            if (result.data.createdAt) {
              cloudCreatedAtRef.current = result.data.createdAt;
            }
            needsCreatedAtHealRef.current = false;
            lastSyncedDigestRef.current = result.data.digest;
            retryCountRef.current = 0;

            const currentMeta = loadSettingsSyncMeta();
            saveSettingsSyncMeta({
              ...currentMeta,
              lastSyncedUid: uid,
              pendingSyncUid: null,
              lastSyncedDigest: result.data.digest,
              ...(clearGuestMigration
                ? { dirtyGuestEdits: false, guestSnapshot: null }
                : {}),
              updatedAtMs: Date.now(),
            });
            void clearPendingSettingsSyncUid();

            updateLastSyncError(null);

            if (queuedWriteAfterInFlightRef.current) {
              queuedWriteAfterInFlightRef.current = false;
              forceWrite = false;
              clearGuestMigration = false;
              continue;
            }

            updateSyncState(CLOUD_SETTINGS_SYNC_STATES.SYNCED);
            return true;
          }

          queuedWriteAfterInFlightRef.current = false;
          void setPendingSettingsSyncUid(uid);
          updateLastSyncError(result.error || null);

          if (result.error?.retryable) {
            updateSyncState(CLOUD_SETTINGS_SYNC_STATES.OFFLINE_PENDING);
          } else {
            updateSyncState(
              CLOUD_SETTINGS_SYNC_STATES.HYDRATE_ERROR_LOCAL_FALLBACK
            );
          }
          return false;
        }
      } finally {
        if (writeInFlightUidRef.current === uid) {
          writeInFlightUidRef.current = null;
        }
      }
    },
    [updateLastSyncError, updateSyncState]
  );

  const scheduleDebouncedCloudSave = useCallback(
    (uid, candidateSettings) => {
      if (!uid || activeUidRef.current !== uid) return;

      clearDebounceTimer();
      const digest = computeSettingsDigest(candidateSettings);

      if (
        docExistsRef.current &&
        lastSyncedDigestRef.current === digest &&
        !queuedWriteAfterInFlightRef.current
      ) {
        void clearPendingSettingsSyncUid();
        updateLastSyncError(null);
        updateSyncState(CLOUD_SETTINGS_SYNC_STATES.SYNCED);
        return;
      }

      void setPendingSettingsSyncUid(uid);

      if (!isOnlineRef.current) {
        updateSyncState(CLOUD_SETTINGS_SYNC_STATES.OFFLINE_PENDING);
        return;
      }

      updateSyncState(CLOUD_SETTINGS_SYNC_STATES.DIRTY_PENDING);

      debounceTimerRef.current = setTimeout(() => {
        debounceTimerRef.current = null;
        void flushCloudSave(uid);
      }, CLOUD_SETTINGS_DEBOUNCE_MS);
    },
    [clearDebounceTimer, flushCloudSave, updateLastSyncError, updateSyncState]
  );

  const hydrateUserFromCloud = useCallback(
    async (uid, opEpoch, { wasAnotherUidSwitch = false } = {}) => {
      hydrationInFlightRef.current = true;
      needsRehydrationRef.current = false;
      updateSyncState(CLOUD_SETTINGS_SYNC_STATES.HYDRATING_CLOUD);

      const result = await loadCloudSettings(uid, {
        isOnline: isOnlineRef.current,
      });

      if (opEpoch !== authEpochRef.current || activeUidRef.current !== uid) {
        return;
      }

      hydrationInFlightRef.current = false;

      if (!result.ok) {
        needsRehydrationRef.current = Boolean(result.error?.retryable);
        updateLastSyncError(result.error || null);
        const meta = loadSettingsSyncMeta();

        // Never expose another user's cached AsyncStorage settings as fallback
        if (meta.lastSyncedUid !== uid && wasAnotherUidSwitch) {
          const safeFallback = getDefaultAllSettings();
          void savePersistedSettings(safeFallback, { isReset: true });
          latestSettingsRef.current = safeFallback;
          setSettingsRef.current?.(safeFallback);
        }

        if (meta.pendingSyncUid === uid && result.error?.retryable) {
          updateSyncState(CLOUD_SETTINGS_SYNC_STATES.OFFLINE_PENDING);
        } else {
          updateSyncState(
            CLOUD_SETTINGS_SYNC_STATES.HYDRATE_ERROR_LOCAL_FALLBACK
          );
        }
        return;
      }

      retryCountRef.current = 0;
      updateLastSyncError(null);
      const meta = loadSettingsSyncMeta();
      const pendingEdits = preHydrationEditsRef.current;
      preHydrationEditsRef.current = createEmptyPreHydrationEdits();

      if (result.data.exists) {
        docExistsRef.current = true;
        hydratedUidRef.current = uid;
        cloudCreatedAtRef.current = result.data.createdAt;
        needsCreatedAtHealRef.current = !result.data.createdAt;
        lastSyncedDigestRef.current = result.data.digest;

        const hasOwnedPendingLocalOnStartup = Boolean(
          meta.pendingSyncUid === uid &&
            !wasAnotherUidSwitch &&
            hasExplicitLocalSettingsPreferences() &&
            (!meta.lastSyncedUid || meta.lastSyncedUid === uid)
        );

        const resolvedSettings = hasOwnedPendingLocalOnStartup
          ? applyPreHydrationEdits(latestSettingsRef.current, pendingEdits)
          : applyPreHydrationEdits(result.data.settings, pendingEdits);

        const resolvedDigest = computeSettingsDigest(resolvedSettings);

        void savePersistedSettings(resolvedSettings);
        latestSettingsRef.current = resolvedSettings;
        setSettingsRef.current?.(resolvedSettings);

        const hasNewerLocalOverlay = resolvedDigest !== result.data.digest;

        saveSettingsSyncMeta({
          ...meta,
          lastSyncedUid: uid,
          dirtyGuestEdits: false,
          guestSnapshot: null,
          pendingSyncUid: hasNewerLocalOverlay ? uid : null,
          lastSyncedDigest: result.data.digest,
          updatedAtMs: Date.now(),
        });

        if (hasNewerLocalOverlay) {
          scheduleDebouncedCloudSave(uid, resolvedSettings);
        } else {
          void clearPendingSettingsSyncUid();
          updateSyncState(CLOUD_SETTINGS_SYNC_STATES.SYNCED);
        }
        return;
      }

      // No cloud settings document exists yet for this UID
      docExistsRef.current = false;
      hydratedUidRef.current = uid;
      cloudCreatedAtRef.current = null;
      needsCreatedAtHealRef.current = false;
      lastSyncedDigestRef.current = null;

      const hasExplicitPreHydrationEdits = hasPreHydrationEdits(pendingEdits);
      const hasGenuineGuestEdits = Boolean(
        meta.dirtyGuestEdits &&
          meta.guestSnapshot &&
          !meta.lastSyncedUid &&
          !wasAnotherUidSwitch
      );
      const hasOfflinePendingForSameUid = Boolean(
        meta.pendingSyncUid === uid &&
          (!meta.lastSyncedUid || meta.lastSyncedUid === uid) &&
          !wasAnotherUidSwitch
      );

      if (
        hasExplicitPreHydrationEdits ||
        hasGenuineGuestEdits ||
        hasOfflinePendingForSameUid
      ) {
        const seedBase = hasGenuineGuestEdits
          ? meta.guestSnapshot
          : hasOfflinePendingForSameUid
            ? latestSettingsRef.current
            : getDefaultAllSettings();

        const migratedSettings = applyPreHydrationEdits(seedBase, pendingEdits);
        void savePersistedSettings(migratedSettings);
        latestSettingsRef.current = migratedSettings;
        setSettingsRef.current?.(migratedSettings);

        await flushCloudSave(uid, {
          force: true,
          clearGuestMigration: true,
        });
        return;
      }

      // Fresh account with no genuine local guest edits:
      // keep clean defaults locally and defer creating the cloud doc until the
      // user explicitly changes a setting.
      const cleanSettings =
        wasAnotherUidSwitch ||
        (meta.lastSyncedUid && meta.lastSyncedUid !== uid)
          ? getDefaultAllSettings()
          : sanitizeAllSettings(latestSettingsRef.current);

      void savePersistedSettings(cleanSettings);
      latestSettingsRef.current = cleanSettings;
      setSettingsRef.current?.(cleanSettings);

      saveSettingsSyncMeta({
        ...meta,
        lastSyncedUid: uid,
        dirtyGuestEdits: false,
        guestSnapshot: null,
        pendingSyncUid: null,
        lastSyncedDigest: null,
        updatedAtMs: Date.now(),
      });
      void clearPendingSettingsSyncUid();

      updateSyncState(CLOUD_SETTINGS_SYNC_STATES.SYNCED);
    },
    [
      flushCloudSave,
      scheduleDebouncedCloudSave,
      updateLastSyncError,
      updateSyncState,
    ]
  );

  // React to Firebase Authentication state transitions once local storage and
  // auth have settled. Local Guest (`isAuthenticated: false, userId: null`)
  // resolves `currentUid = null` and never touches Firestore.
  useEffect(() => {
    if (!isLocalHydrated || auth?.loading) {
      return;
    }

    const currentUid =
      auth?.isConfigured && auth?.isAuthenticated && auth?.userId
        ? String(auth.userId).trim()
        : null;
    const previousUid = activeUidRef.current;
    const isInitialSettlement = !hasSettledAuthRef.current;

    // Same UID (including anonymous guest upgrade via linkWithCredential):
    // preserve active hydration/sync state and flush pending saves if online.
    if (!isInitialSettlement && currentUid === previousUid) {
      if (
        currentUid &&
        syncStateRef.current === CLOUD_SETTINGS_SYNC_STATES.OFFLINE_PENDING &&
        isOnlineRef.current
      ) {
        void flushCloudSave(currentUid);
      }
      return;
    }

    hasSettledAuthRef.current = true;
    authEpochRef.current += 1;
    const opEpoch = authEpochRef.current;

    clearDebounceTimer();
    queuedWriteAfterInFlightRef.current = false;
    retryCountRef.current = 0;
    activeUidRef.current = currentUid;

    // Signed out, Firebase unconfigured, or Local Guest
    if (!currentUid) {
      hydrationInFlightRef.current = false;
      hydratedUidRef.current = null;
      needsRehydrationRef.current = false;
      docExistsRef.current = false;
      cloudCreatedAtRef.current = null;
      lastSyncedDigestRef.current = null;
      updateLastSyncError(null);

      const meta = loadSettingsSyncMeta();
      const preAuthEdits = preHydrationEditsRef.current;
      preHydrationEditsRef.current = createEmptyPreHydrationEdits();

      if (previousUid !== null || meta.lastSyncedUid !== null) {
        // Explicit sign-out or session expiration: isolate prior account preferences
        // so they never leak into guest mode or another account.
        const restoredGuest =
          meta.dirtyGuestEdits && meta.guestSnapshot
            ? sanitizeAllSettings(meta.guestSnapshot)
            : getDefaultAllSettings();

        const nextLocal = hasPreHydrationEdits(preAuthEdits)
          ? applyPreHydrationEdits(restoredGuest, preAuthEdits)
          : restoredGuest;

        void savePersistedSettings(nextLocal, {
          isReset: !meta.dirtyGuestEdits && !hasPreHydrationEdits(preAuthEdits),
        });
        latestSettingsRef.current = nextLocal;
        setSettingsRef.current?.(nextLocal);

        saveSettingsSyncMeta({
          ...meta,
          lastSyncedUid: null,
          pendingSyncUid: null,
          lastSyncedDigest: null,
          ...(hasPreHydrationEdits(preAuthEdits)
            ? {
                dirtyGuestEdits: true,
                guestSnapshot: extractCanonicalSettings(nextLocal),
              }
            : {}),
          updatedAtMs: Date.now(),
        });
        void clearPendingSettingsSyncUid();
      } else if (hasPreHydrationEdits(preAuthEdits)) {
        const nextGuest = applyPreHydrationEdits(
          latestSettingsRef.current,
          preAuthEdits
        );
        void savePersistedSettings(nextGuest);
        latestSettingsRef.current = nextGuest;
        setSettingsRef.current?.(nextGuest);

        saveSettingsSyncMeta({
          ...meta,
          dirtyGuestEdits: true,
          lastSyncedUid: null,
          pendingSyncUid: null,
          lastSyncedDigest: null,
          guestSnapshot: extractCanonicalSettings(nextGuest),
          updatedAtMs: Date.now(),
        });
      }

      Promise.resolve().then(() => {
        if (opEpoch === authEpochRef.current && activeUidRef.current === null) {
          updateSyncState(CLOUD_SETTINGS_SYNC_STATES.LOCAL_ONLY);
        }
      });
      return;
    }

    // Authenticated Firebase UID active (anonymous guest or email account)
    const wasAnotherUidSwitch = Boolean(
      previousUid !== null && previousUid !== currentUid
    );
    hydratedUidRef.current = null;
    docExistsRef.current = false;
    cloudCreatedAtRef.current = null;
    lastSyncedDigestRef.current = null;
    updateLastSyncError(null);

    if (wasAnotherUidSwitch) {
      preHydrationEditsRef.current = createEmptyPreHydrationEdits();
    }

    void hydrateUserFromCloud(currentUid, opEpoch, { wasAnotherUidSwitch });
  }, [
    auth?.isAuthenticated,
    auth?.isConfigured,
    auth?.loading,
    auth?.userId,
    clearDebounceTimer,
    flushCloudSave,
    hydrateUserFromCloud,
    isLocalHydrated,
    updateLastSyncError,
    updateSyncState,
  ]);

  /**
   * Notifies the sync controller of an explicit user settings edit or reset.
   * Must only be called from user-driven setting updates/resets.
   */
  const recordUserSettingsChange = useCallback(
    (nextCanonicalSettings, changeInfo = null) => {
      const canonical = sanitizeAllSettings(nextCanonicalSettings);
      latestSettingsRef.current = canonical;

      const recordPendingEdits = (targetPending) => {
        if (changeInfo?.type === 'reset') {
          targetPending.resetRequested = true;
          targetPending.patches.clear();
          return;
        }
        if (Array.isArray(changeInfo?.patches)) {
          for (let i = 0; i < changeInfo.patches.length; i += 1) {
            const patch = changeInfo.patches[i];
            if (patch?.category && patch?.key) {
              targetPending.patches.set(`${patch.category}.${patch.key}`, {
                category: patch.category,
                key: patch.key,
                value: canonical[patch.category]?.[patch.key],
              });
            }
          }
          return;
        }
        if (changeInfo?.category && changeInfo?.key) {
          targetPending.patches.set(`${changeInfo.category}.${changeInfo.key}`, {
            category: changeInfo.category,
            key: changeInfo.key,
            value: canonical[changeInfo.category]?.[changeInfo.key],
          });
        }
      };

      if (
        !isLocalHydratedRef.current ||
        !hasSettledAuthRef.current ||
        hydrationInFlightRef.current
      ) {
        recordPendingEdits(preHydrationEditsRef.current);

        if (activeUidRef.current) {
          updateSyncState(CLOUD_SETTINGS_SYNC_STATES.DIRTY_PENDING);
        }
        return;
      }

      const activeUid = activeUidRef.current;
      if (!activeUid) {
        // Local-only / signed-out / Local Guest edit
        const meta = loadSettingsSyncMeta();
        saveSettingsSyncMeta({
          ...meta,
          dirtyGuestEdits: true,
          lastSyncedUid: null,
          pendingSyncUid: null,
          lastSyncedDigest: null,
          guestSnapshot: extractCanonicalSettings(canonical),
          updatedAtMs: Date.now(),
        });
        updateSyncState(CLOUD_SETTINGS_SYNC_STATES.LOCAL_ONLY);
        return;
      }

      retryCountRef.current = 0;
      if (hydratedUidRef.current !== activeUid) {
        // Cloud hydration has not succeeded yet (e.g., started offline)
        recordPendingEdits(preHydrationEditsRef.current);
        void setPendingSettingsSyncUid(activeUid);
        updateSyncState(CLOUD_SETTINGS_SYNC_STATES.OFFLINE_PENDING);
        return;
      }

      scheduleDebouncedCloudSave(activeUid, canonical);
    },
    [scheduleDebouncedCloudSave, updateSyncState]
  );

  const retryCloudSync = useCallback(async () => {
    const uid = activeUidRef.current;
    if (!uid) return false;
    if (!isOnlineRef.current) return false;
    if (retryCountRef.current >= MAX_OFFLINE_SYNC_RETRIES) return false;

    if (needsRehydrationRef.current && !hydrationInFlightRef.current) {
      retryCountRef.current += 1;
      await hydrateUserFromCloud(uid, authEpochRef.current);
      return hydratedUidRef.current === uid;
    }

    const pendingUid = getPendingSettingsSyncUid();
    if (
      syncStateRef.current === CLOUD_SETTINGS_SYNC_STATES.OFFLINE_PENDING ||
      syncStateRef.current === CLOUD_SETTINGS_SYNC_STATES.DIRTY_PENDING ||
      pendingUid === uid
    ) {
      retryCountRef.current += 1;
      clearDebounceTimer();
      return flushCloudSave(uid);
    }

    return false;
  }, [clearDebounceTimer, flushCloudSave, hydrateUserFromCloud]);

  const flushCloudSyncNow = useCallback(async () => {
    const uid = activeUidRef.current;
    if (!uid) return false;
    clearDebounceTimer();
    return flushCloudSave(uid);
  }, [clearDebounceTimer, flushCloudSave]);

  // NetInfo connectivity tracking and offline-to-online recovery
  useEffect(() => {
    let active = true;

    const applyNetState = (netState) => {
      if (!active || !isMountedRef.current) return;
      const wasOnline = isOnlineRef.current;
      const nextOnline = resolveNetInfoOnline(netState);
      isOnlineRef.current = nextOnline;
      setIsOnline(nextOnline);

      if (!nextOnline) {
        if (
          activeUidRef.current &&
          syncStateRef.current === CLOUD_SETTINGS_SYNC_STATES.DIRTY_PENDING
        ) {
          updateSyncState(CLOUD_SETTINGS_SYNC_STATES.OFFLINE_PENDING);
        }
        return;
      }

      if (!wasOnline && nextOnline) {
        retryCountRef.current = 0;
        const uid = activeUidRef.current;
        if (!uid) return;

        if (needsRehydrationRef.current && !hydrationInFlightRef.current) {
          void hydrateUserFromCloud(uid, authEpochRef.current);
          return;
        }

        const pendingUid = getPendingSettingsSyncUid();
        if (
          syncStateRef.current === CLOUD_SETTINGS_SYNC_STATES.OFFLINE_PENDING ||
          syncStateRef.current === CLOUD_SETTINGS_SYNC_STATES.DIRTY_PENDING ||
          pendingUid === uid
        ) {
          clearDebounceTimer();
          void flushCloudSave(uid);
        }
      }
    };

    NetInfo.fetch()
      .then(applyNetState)
      .catch(() => {});

    const unsubscribe = NetInfo.addEventListener(applyNetState);

    return () => {
      active = false;
      if (typeof unsubscribe === 'function') {
        unsubscribe();
      }
    };
  }, [clearDebounceTimer, flushCloudSave, hydrateUserFromCloud, updateSyncState]);

  // React Native AppState background/inactive flush & foreground active retry
  useEffect(() => {
    let lastAppState = AppState.currentState || 'active';

    const subscription = AppState.addEventListener('change', (nextAppState) => {
      const uid = activeUidRef.current;

      if (nextAppState === 'background' || nextAppState === 'inactive') {
        const hasPendingDebounce = debounceTimerRef.current !== null;
        if (
          hasPendingDebounce ||
          syncStateRef.current === CLOUD_SETTINGS_SYNC_STATES.DIRTY_PENDING ||
          syncStateRef.current === CLOUD_SETTINGS_SYNC_STATES.OFFLINE_PENDING
        ) {
          void savePersistedSettings(latestSettingsRef.current);
          if (uid) {
            void setPendingSettingsSyncUid(uid);
          }
        }

        if (uid && hasPendingDebounce) {
          clearDebounceTimer();
          void flushCloudSave(uid);
        }
      } else if (nextAppState === 'active' && lastAppState !== 'active') {
        NetInfo.fetch()
          .then((netState) => {
            const nextOnline = resolveNetInfoOnline(netState);
            isOnlineRef.current = nextOnline;
            if (isMountedRef.current) {
              setIsOnline(nextOnline);
            }
            if (nextOnline) {
              return retryCloudSync().catch(() => false);
            }
            return false;
          })
          .catch(() => {
            if (isOnlineRef.current) {
              return retryCloudSync().catch(() => false);
            }
            return false;
          });
      }

      lastAppState = nextAppState;
    });

    return () => {
      if (subscription && typeof subscription.remove === 'function') {
        subscription.remove();
      }
    };
  }, [clearDebounceTimer, flushCloudSave, retryCloudSync]);

  // Cleanup debounce timer on unmount
  useEffect(() => {
    return () => {
      clearDebounceTimer();
    };
  }, [clearDebounceTimer]);

  return {
    syncState,
    isHydrated: isLocalHydrated,
    isOnline,
    lastSyncError,
    pendingSyncUid: getPendingSettingsSyncUid(),
    recordUserSettingsChange,
    retryCloudSync,
    flushCloudSync: flushCloudSyncNow,
  };
}

export default useCloudSettingsSync;
