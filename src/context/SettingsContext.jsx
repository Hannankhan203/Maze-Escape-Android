import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useAuth } from './useAuth';
import {
  CLOUD_SETTINGS_SYNC_STATES,
  useCloudSettingsSync,
} from '../hooks/useCloudSettingsSync';
import {
  areCanonicalSettingsEqual,
  getDefaultAllSettings,
  getPersistedSettings,
  sanitizeAllSettings,
  savePersistedSettings,
} from '../utils/persistence';

export const SettingsContext = createContext(null);

const SETTING_CATEGORIES = ['audio', 'controls', 'graphics', 'gameplay'];

function diffChangedSettingFields(prevSettings, nextSettings) {
  const patches = [];
  for (let i = 0; i < SETTING_CATEGORIES.length; i += 1) {
    const category = SETTING_CATEGORIES[i];
    const prevCat = prevSettings?.[category] || {};
    const nextCat = nextSettings?.[category] || {};
    const keys = Object.keys(nextCat);
    for (let j = 0; j < keys.length; j += 1) {
      const key = keys[j];
      const changed =
        key === 'keyBindings'
          ? JSON.stringify(prevCat[key]) !== JSON.stringify(nextCat[key])
          : prevCat[key] !== nextCat[key];
      if (changed) {
        patches.push({ category, key });
      }
    }
  }
  return patches;
}

/**
 * Provides canonical settings state backed by AsyncStorage + Firestore cloud
 * sync (`players/{uid}/settings/preferences`) for authenticated accounts and
 * Firebase Anonymous guests, while staying strictly local for Local Guests.
 */
export function SettingsProvider({ children }) {
  const auth = useAuth();
  const [settings, setSettings] = useState(() => getPersistedSettings());
  const latestSettingsRef = useRef(settings);

  useEffect(() => {
    latestSettingsRef.current = settings;
  }, [settings]);

  const commitSyncedSettings = useCallback((nextSettingsOrUpdater) => {
    setSettings((prev) => {
      const next =
        typeof nextSettingsOrUpdater === 'function'
          ? nextSettingsOrUpdater(prev)
          : nextSettingsOrUpdater;
      const sanitized = sanitizeAllSettings(next);
      latestSettingsRef.current = sanitized;
      return sanitized;
    });
  }, []);

  const {
    syncState,
    isHydrated,
    isOnline,
    lastSyncError,
    pendingSyncUid,
    recordUserSettingsChange,
    retryCloudSync,
    flushCloudSync,
  } = useCloudSettingsSync({
    settings,
    setSettings: commitSyncedSettings,
    auth,
  });

  const updateSetting = useCallback(
    (category, key, value) => {
      if (!SETTING_CATEGORIES.includes(category) || typeof key !== 'string' || !key) {
        return latestSettingsRef.current;
      }

      const prev = latestSettingsRef.current;
      const candidate = {
        ...prev,
        [category]:
          category === 'controls' && key.startsWith('keyBindings.')
            ? {
                ...prev.controls,
                keyBindings: {
                  ...prev.controls.keyBindings,
                  [key.slice('keyBindings.'.length)]: value,
                },
              }
            : {
                ...prev[category],
                [key]: value,
              },
      };

      const nextSanitized = sanitizeAllSettings(candidate);
      if (areCanonicalSettingsEqual(prev, nextSanitized)) {
        return prev;
      }

      latestSettingsRef.current = nextSanitized;
      setSettings(nextSanitized);

      const resolvedKey = key.startsWith('keyBindings.') ? 'keyBindings' : key;
      void savePersistedSettings(nextSanitized);
      recordUserSettingsChange(nextSanitized, {
        category,
        key: resolvedKey,
      });

      return nextSanitized;
    },
    [recordUserSettingsChange]
  );

  const updateSettings = useCallback(
    (partialOrUpdater) => {
      const prev = latestSettingsRef.current;
      const rawPatch =
        typeof partialOrUpdater === 'function'
          ? partialOrUpdater(prev)
          : partialOrUpdater;

      if (!rawPatch || typeof rawPatch !== 'object') {
        return prev;
      }

      const mergedCandidate = {
        ...prev,
        ...(rawPatch.audio
          ? { audio: { ...prev.audio, ...rawPatch.audio } }
          : {}),
        ...(rawPatch.controls
          ? {
              controls: {
                ...prev.controls,
                ...rawPatch.controls,
                ...(rawPatch.controls.keyBindings
                  ? {
                      keyBindings: {
                        ...prev.controls.keyBindings,
                        ...rawPatch.controls.keyBindings,
                      },
                    }
                  : {}),
              },
            }
          : {}),
        ...(rawPatch.graphics
          ? { graphics: { ...prev.graphics, ...rawPatch.graphics } }
          : {}),
        ...(rawPatch.gameplay
          ? { gameplay: { ...prev.gameplay, ...rawPatch.gameplay } }
          : {}),
      };

      const nextSanitized = sanitizeAllSettings(mergedCandidate);
      if (areCanonicalSettingsEqual(prev, nextSanitized)) {
        return prev;
      }

      const patches = diffChangedSettingFields(prev, nextSanitized);
      latestSettingsRef.current = nextSanitized;
      setSettings(nextSanitized);

      void savePersistedSettings(nextSanitized);
      recordUserSettingsChange(
        nextSanitized,
        patches.length === 1
          ? patches[0]
          : { type: 'patch', patches }
      );

      return nextSanitized;
    },
    [recordUserSettingsChange]
  );

  const resetSettings = useCallback(() => {
    const defaults = getDefaultAllSettings();
    latestSettingsRef.current = defaults;
    setSettings(defaults);

    void savePersistedSettings(defaults, { isReset: true });
    recordUserSettingsChange(defaults, { type: 'reset' });

    return defaults;
  }, [recordUserSettingsChange]);

  const contextValue = useMemo(() => {
    const isSyncing =
      syncState === CLOUD_SETTINGS_SYNC_STATES.HYDRATING_CLOUD ||
      syncState === CLOUD_SETTINGS_SYNC_STATES.SAVING;
    const isLoading =
      !isHydrated ||
      Boolean(auth?.loading) ||
      syncState === CLOUD_SETTINGS_SYNC_STATES.HYDRATING_CLOUD;
    const hasPendingSync =
      syncState === CLOUD_SETTINGS_SYNC_STATES.DIRTY_PENDING ||
      syncState === CLOUD_SETTINGS_SYNC_STATES.OFFLINE_PENDING ||
      Boolean(pendingSyncUid);

    return {
      settings,
      audio: settings.audio,
      controls: settings.controls,
      graphics: settings.graphics,
      gameplay: settings.gameplay,
      isHydrated,
      isLoading,
      syncState,
      isSyncing,
      hasPendingSync,
      pendingSyncUid,
      isOnline,
      lastSyncError,
      updateSetting,
      updateSettings,
      resetSettings,
      retryCloudSync,
      flushCloudSync,
    };
  }, [
    auth?.loading,
    flushCloudSync,
    isHydrated,
    isOnline,
    lastSyncError,
    pendingSyncUid,
    resetSettings,
    retryCloudSync,
    settings,
    syncState,
    updateSetting,
    updateSettings,
  ]);

  return (
    <SettingsContext.Provider value={contextValue}>
      {children}
    </SettingsContext.Provider>
  );
}

export function useSettings() {
  const ctx = useContext(SettingsContext);
  if (!ctx) {
    throw new Error('useSettings must be used within a SettingsProvider.');
  }
  return ctx;
}

export function useSettingsOptional() {
  return useContext(SettingsContext);
}

export default SettingsProvider;
