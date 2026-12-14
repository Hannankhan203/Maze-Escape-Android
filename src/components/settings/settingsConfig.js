/**
 * Native Android Settings UI Configuration & Formatting Helpers for THE ABYSS.
 *
 * Preserves all 28 canonical settings fields and 14 desktop key bindings via
 * `src/utils/persistence.js` while honestly distinguishing controls active
 * today (Start Screen ambience & transition motion) from preferences stored
 * for upcoming gameplay and 3D rendering modules.
 */

import { Platform } from 'react-native';
import { AUDIO_DEFAULTS } from '../../theme/tokens';
import {
  CAMERA_MODES,
  DEFAULT_KEY_BINDINGS,
  HORROR_INTENSITY_LEVELS,
  KEY_BINDING_ACTION_ORDER,
  THIRD_PERSON_CAMERA_MODES,
  TOUCH_CONTROL_MODES,
} from '../../utils/persistence';
import { CLOUD_SETTINGS_SYNC_STATES } from '../../hooks/useCloudSettingsSync';

export { AUDIO_DEFAULTS };

export const SETTINGS_TABS = Object.freeze([
  { id: 'audio', label: 'Audio' },
  { id: 'controls', label: 'Controls' },
  { id: 'graphics', label: 'Graphics' },
  { id: 'gameplay', label: 'Gameplay' },
]);

export const GRAPHICS_PRESET_OPTIONS = Object.freeze([
  { value: 'performance', label: 'Low', detail: 'Best Battery & FPS' },
  { value: 'balanced', label: 'Balanced', detail: 'Sharpness & Stability' },
  { value: 'high', label: 'High', detail: 'Full Visual Detail' },
]);

export const TOUCH_CONTROL_OPTIONS = Object.freeze([
  { value: TOUCH_CONTROL_MODES[0], label: 'Auto' },
  { value: TOUCH_CONTROL_MODES[1], label: 'Always On' },
  { value: TOUCH_CONTROL_MODES[2], label: 'Hidden' },
]);

export const CAMERA_MODE_OPTIONS = Object.freeze([
  {
    value: CAMERA_MODES.THIRD_PERSON,
    label: 'Third Person',
  },
  {
    value: CAMERA_MODES.FIRST_PERSON,
    label: 'First Person',
  },
]);

export const THIRD_PERSON_CAMERA_OPTIONS = Object.freeze([
  {
    value: THIRD_PERSON_CAMERA_MODES.CHARACTER_FOLLOW,
    label: 'Character Follow',
  },
  {
    value: THIRD_PERSON_CAMERA_MODES.FREE_LOOK,
    label: 'Free Look',
  },
]);

export const SCARE_INTENSITY_OPTIONS = Object.freeze([
  { value: HORROR_INTENSITY_LEVELS.OFF, label: 'Off' },
  { value: HORROR_INTENSITY_LEVELS.LOW, label: 'Low' },
  { value: HORROR_INTENSITY_LEVELS.MEDIUM, label: 'Medium' },
  { value: HORROR_INTENSITY_LEVELS.HIGH, label: 'High' },
]);

export const KEY_BINDING_LABELS = Object.freeze({
  moveForward: 'Move Forward',
  moveBackward: 'Move Backward',
  moveLeft: 'Strafe Left',
  moveRight: 'Strafe Right',
  sprint: 'Sprint / Dash',
  flashlight: 'Flashlight',
  wayfinder: 'Wayfinder',
  reloadFlare: 'Reload Flare',
  phantomVeil: 'Phantom Veil',
  timeFragment: 'Time Fragment',
  watchersEye: "Watcher's Eye",
  echoPulse: 'Echo Pulse',
  cycleCameraDistance: 'Camera Distance',
  pause: 'Pause',
});

export function formatPercent(value) {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return '0%';
  return `${Math.round(Math.max(0, Math.min(1, numeric)) * 100)}%`;
}

export function formatSensitivity(value) {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return '1.8x';
  return `${Math.max(0.5, Math.min(5.0, numeric)).toFixed(1)}x`;
}

export function formatMouseSensitivityPercent(value) {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return '100%';
  return `${Math.round((numeric / 0.0022) * 100)}%`;
}

export function formatFovDegrees(value) {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return '65°';
  return `${Math.round(numeric)}°`;
}

/**
 * Returns a conservative, deterministic graphics preset recommendation.
 *
 * React Native / Expo Go does not expose reliable Android GPU hardware tier
 * benchmarks, and high display density / FHD+ resolution is common on budget
 * and mid-range Android devices. Never infer `'high'` from screen density or
 * pixel count; prefer `'performance'` (Low) on Android as the safe baseline
 * and `'balanced'` on iOS/web while keeping manual Low / Balanced / High
 * selection fully available in Settings.
 */
export function resolveRecommendedGraphicsPreset() {
  try {
    if (Platform.OS === 'android') {
      return 'performance';
    }
    if (Platform.OS === 'ios' || Platform.OS === 'web') {
      return 'balanced';
    }
    return 'performance';
  } catch {
    return 'performance';
  }
}

export function formatPreservedKeyBindingsSummary(keyBindings = {}) {
  const source = { ...DEFAULT_KEY_BINDINGS, ...(keyBindings || {}) };
  return KEY_BINDING_ACTION_ORDER.map((actionId) => ({
    actionId,
    label: KEY_BINDING_LABELS[actionId] || actionId,
    token: String(source[actionId] || DEFAULT_KEY_BINDINGS[actionId] || '').toUpperCase(),
  }));
}

export function describeSettingsSyncStatus({
  syncState,
  isConfigured,
  isAuthenticated,
  isLocalGuest,
  isOnline,
  lastSyncError,
}) {
  if (!isConfigured) {
    return {
      tone: 'warning',
      title: 'Local Storage Only',
      detail:
        'Firebase is not configured in this build. Preferences persist locally on this device.',
      canRetry: false,
    };
  }

  if (isLocalGuest || !isAuthenticated) {
    return {
      tone: 'neutral',
      title: 'Local Device Storage',
      detail:
        'Sign in or use a Firebase Guest session to sync preferences across sessions.',
      canRetry: false,
    };
  }

  if (!isOnline || syncState === CLOUD_SETTINGS_SYNC_STATES.OFFLINE_PENDING) {
    return {
      tone: 'warning',
      title: 'Saved Locally — Sync Pending',
      detail:
        lastSyncError?.message ||
        'Offline or waiting to reconnect. Changes are stored on this device and will upload automatically.',
      canRetry: true,
    };
  }

  if (syncState === CLOUD_SETTINGS_SYNC_STATES.HYDRATING_CLOUD) {
    return {
      tone: 'info',
      title: 'Syncing From Cloud...',
      detail: 'Loading saved cloud preferences for your account.',
      canRetry: false,
    };
  }

  if (syncState === CLOUD_SETTINGS_SYNC_STATES.SAVING) {
    return {
      tone: 'info',
      title: 'Saving to Cloud...',
      detail: 'Uploading your updated preferences.',
      canRetry: false,
    };
  }

  if (syncState === CLOUD_SETTINGS_SYNC_STATES.DIRTY_PENDING) {
    return {
      tone: 'info',
      title: 'Changes Queued',
      detail: 'Persisted locally; syncing to Cloud Firestore momentarily.',
      canRetry: true,
    };
  }

  if (syncState === CLOUD_SETTINGS_SYNC_STATES.HYDRATE_ERROR_LOCAL_FALLBACK) {
    return {
      tone: 'error',
      title: 'Cloud Sync Error (Saved Locally)',
      detail:
        lastSyncError?.message ||
        'Could not reach your cloud preferences right now. Local settings remain active.',
      canRetry: true,
    };
  }

  return {
    tone: 'success',
    title: 'Synced With Account',
    detail: 'All settings changes save locally and synchronize to your account.',
    canRetry: false,
  };
}
