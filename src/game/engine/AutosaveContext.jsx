import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { AppState } from 'react-native';
import { useAuth } from '../../context/useAuth';
import { useSettingsOptional } from '../../context/SettingsContext';
import {
  AUTOSAVE_STATUS,
  AUTOSAVE_TRIGGERS,
  buildLevelTransitionCheckpointKey,
  createAutosaveController,
} from './autosaveController';

export const AutosaveContext = createContext(null);

const DEFAULT_AUTOSAVE_STATUS = Object.freeze({
  status: AUTOSAVE_STATUS.IDLE,
  label: '',
  detail: '',
  trigger: null,
  level: null,
  updatedAtMs: 0,
  uid: null,
  isOnline: true,
  retryCount: 0,
  lastConfirmedAutosave: null,
});

/**
 * Lifecycle owner for the Android `autosaveController`.
 *
 * Bridges AuthContext (account isolation & UID-switch autosave protection),
 * SettingsContext (`gameplay.autosaveEnabled`), and React Native `AppState`
 * cleanup while keeping gameplay snapshot/eligibility adapters strictly
 * injectable so no synthetic gameplay runs are ever fabricated.
 */
export function AutosaveProvider({ children }) {
  const auth = useAuth();
  const settingsContext = useSettingsOptional();

  const effectiveUid =
    auth?.isConfigured &&
    auth?.isAuthenticated &&
    !auth?.isLocalGuest &&
    typeof auth?.userId === 'string' &&
    auth.userId.trim()
      ? auth.userId.trim()
      : null;

  const autosaveEnabled = settingsContext?.gameplay?.autosaveEnabled !== false;

  const [autosaveStatus, setAutosaveStatus] = useState(() => ({
    ...DEFAULT_AUTOSAVE_STATUS,
    status: autosaveEnabled ? AUTOSAVE_STATUS.IDLE : AUTOSAVE_STATUS.DISABLED,
    label: autosaveEnabled ? '' : 'Autosave disabled',
    detail: autosaveEnabled
      ? ''
      : 'Automatic cloud saves are turned off in Settings.',
    uid: effectiveUid,
  }));

  const controllerRef = useRef(null);
  const authRef = useRef({
    isConfigured: Boolean(auth?.isConfigured),
    uid: effectiveUid,
    isAnonymous: Boolean(auth?.isGuest && !auth?.isLocalGuest),
  });
  const autosaveEnabledRef = useRef(autosaveEnabled);
  const prevUidRef = useRef(effectiveUid);
  const transientHideTimerRef = useRef(null);

  useEffect(() => {
    authRef.current = {
      isConfigured: Boolean(auth?.isConfigured),
      uid: effectiveUid,
      isAnonymous: Boolean(auth?.isGuest && !auth?.isLocalGuest),
    };
  }, [auth?.isConfigured, auth?.isGuest, auth?.isLocalGuest, effectiveUid]);

  useEffect(() => {
    autosaveEnabledRef.current = autosaveEnabled;
  }, [autosaveEnabled]);

  const clearTransientHideTimer = useCallback(() => {
    if (transientHideTimerRef.current !== null) {
      clearTimeout(transientHideTimerRef.current);
      transientHideTimerRef.current = null;
    }
  }, []);

  // Create controller on mount and guarantee full timer/NetInfo disposal on unmount
  useEffect(() => {
    const controller = createAutosaveController({
      initialEnabled: autosaveEnabledRef.current,
      getLiveAuthContext: () => authRef.current,
      getAutosaveEnabled: () => autosaveEnabledRef.current,
      onStatusChange: (nextStatus) => {
        setAutosaveStatus(nextStatus);
        clearTransientHideTimer();
        if (nextStatus?.status === AUTOSAVE_STATUS.SAVED) {
          transientHideTimerRef.current = setTimeout(() => {
            transientHideTimerRef.current = null;
            controllerRef.current?.clearTransientStatus();
          }, 4500);
        }
      },
    });

    controllerRef.current = controller;
    if (authRef.current.uid) {
      controller.syncAccount(authRef.current.uid);
    }

    return () => {
      clearTransientHideTimer();
      controller.dispose();
      if (controllerRef.current === controller) {
        controllerRef.current = null;
      }
    };
  }, [clearTransientHideTimer]);

  // Keep account boundary synchronized (protect existing autosave when switching UIDs)
  useEffect(() => {
    const previousUid = prevUidRef.current;
    prevUidRef.current = effectiveUid;
    const controller = controllerRef.current;
    if (!controller) return;

    const switchedBetweenAccounts = Boolean(
      previousUid && effectiveUid && previousUid !== effectiveUid
    );
    controller.syncAccount(effectiveUid, {
      protectExistingAutosave: switchedBetweenAccounts,
    });
  }, [effectiveUid]);

  // Keep Settings -> Gameplay -> Cloud Autosave synchronized live
  useEffect(() => {
    controllerRef.current?.setEnabled(autosaveEnabled, {
      announceDisabled: true,
    });
  }, [autosaveEnabled]);

  // Stop periodic polling timers cleanly if Android backgrounds the app
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'background' || nextState === 'inactive') {
        controllerRef.current?.stopPeriodic();
      }
    });

    return () => {
      if (subscription && typeof subscription.remove === 'function') {
        subscription.remove();
      }
    };
  }, []);

  const registerGameplayAdapters = useCallback((adapters) => {
    controllerRef.current?.setRuntimeAdapters(adapters);
  }, []);

  const markSessionBoundary = useCallback((options) => {
    controllerRef.current?.markSessionBoundary(options);
  }, []);

  const markRestoredSaveBaseline = useCallback((options) => {
    controllerRef.current?.markRestoredSaveBaseline(options);
  }, []);

  const markManualSaveBaseline = useCallback((options) => {
    controllerRef.current?.markManualSaveBaseline(options);
  }, []);

  const requestLevelTransitionAutosave = useCallback(
    ({ transitionId, runId, level, seed, ...rest } = {}) => {
      const controller = controllerRef.current;
      if (!controller) {
        return Promise.resolve({ ok: false, skipped: true, reason: 'disposed' });
      }
      const checkpointKey = buildLevelTransitionCheckpointKey({
        transitionId,
        runId,
        level,
        seed,
      });
      return controller.requestAutosave({
        trigger: AUTOSAVE_TRIGGERS.LEVEL_TRANSITION,
        checkpointKey,
        ...rest,
      });
    },
    []
  );

  const requestPeriodicAutosave = useCallback((options = {}) => {
    const controller = controllerRef.current;
    if (!controller) {
      return Promise.resolve({ ok: false, skipped: true, reason: 'disposed' });
    }
    return controller.requestAutosave({
      trigger: AUTOSAVE_TRIGGERS.PERIODIC,
      ...options,
    });
  }, []);

  const startPeriodicAutosave = useCallback((options = {}) => {
    controllerRef.current?.startPeriodic(options);
  }, []);

  const stopAutosave = useCallback(() => {
    controllerRef.current?.stop();
  }, []);

  const clearTransientStatus = useCallback(() => {
    clearTransientHideTimer();
    controllerRef.current?.clearTransientStatus();
  }, [clearTransientHideTimer]);

  const contextValue = useMemo(
    () => ({
      autosaveStatus,
      autosaveEnabled,
      registerGameplayAdapters,
      markSessionBoundary,
      markRestoredSaveBaseline,
      markManualSaveBaseline,
      requestLevelTransitionAutosave,
      requestPeriodicAutosave,
      startPeriodicAutosave,
      stopAutosave,
      clearTransientStatus,
      getController: () => controllerRef.current,
    }),
    [
      autosaveStatus,
      autosaveEnabled,
      registerGameplayAdapters,
      markSessionBoundary,
      markRestoredSaveBaseline,
      markManualSaveBaseline,
      requestLevelTransitionAutosave,
      requestPeriodicAutosave,
      startPeriodicAutosave,
      stopAutosave,
      clearTransientStatus,
    ]
  );

  return (
    <AutosaveContext.Provider value={contextValue}>
      {children}
    </AutosaveContext.Provider>
  );
}

export function useAutosave() {
  const ctx = useContext(AutosaveContext);
  if (!ctx) {
    throw new Error('useAutosave must be used within an AutosaveProvider.');
  }
  return ctx;
}

export function useAutosaveOptional() {
  return useContext(AutosaveContext);
}

export default AutosaveProvider;
