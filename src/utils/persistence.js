// Asynchronous Local Settings Persistence Layer for THE ABYSS (Android / Expo)
// Uses @react-native-async-storage/async-storage backed by a synchronous in-memory
// cache so startup rendering and audio never block on disk I/O while preserving
// full v2 schema parity (28 canonical fields + 14 nested keyBindings) and
// pre-hydration edit race protection.

import AsyncStorage from '@react-native-async-storage/async-storage';
import { AUDIO_DEFAULTS } from '../theme/tokens';

export const SETTINGS_SCHEMA_VERSION = 2;

export const STORAGE_KEYS = Object.freeze({
  SETTINGS: 'the-abyss:settings:v2',
  PENDING_SYNC: 'the-abyss:settings:pending-sync',
  SETTINGS_META: 'the-abyss:settings-meta:v1',
  LEGACY_SETTINGS: 'the-abyss:settings:v1',
  LEGACY_PREFERENCES: 'the-abyss:preferences:v1',
});

export const CAMERA_MODES = Object.freeze({
  FIRST_PERSON: 'first-person',
  THIRD_PERSON: 'third-person',
});

export const THIRD_PERSON_CAMERA_MODES = Object.freeze({
  CHARACTER_FOLLOW: 'character-follow',
  FREE_LOOK: 'free-look',
});

export const DEFAULT_THIRD_PERSON_CAMERA_MODE =
  THIRD_PERSON_CAMERA_MODES.CHARACTER_FOLLOW;

export const HORROR_INTENSITY_LEVELS = Object.freeze({
  OFF: 'off',
  LOW: 'low',
  MEDIUM: 'medium',
  HIGH: 'high',
});

export const TOUCH_CONTROL_MODES = Object.freeze(['auto', 'always', 'off']);
export const GRAPHICS_QUALITY_PRESETS = Object.freeze([
  'performance',
  'balanced',
  'high',
]);

export const DEFAULT_AUDIO_VOLUMES = Object.freeze({
  master: AUDIO_DEFAULTS.master,
  ambience: AUDIO_DEFAULTS.ambience,
  effects: AUDIO_DEFAULTS.effects,
  music: AUDIO_DEFAULTS.music,
  muted: AUDIO_DEFAULTS.muted,
});

export const DEFAULT_AUDIO_OPTIONS = Object.freeze({
  spatialAudio: true,
  footstepEchoes: true,
  subtitles: false,
});

export const DEFAULT_CONTROL_SETTINGS = Object.freeze({
  mouseSensitivity: 0.0022,
  touchLookSensitivity: 1.8,
  invertY: false,
  touchControls: 'auto',
  touchHaptics: true,
});

export const DEFAULT_GRAPHICS_SETTINGS = Object.freeze({
  qualityPreset: 'balanced',
  antialias: true,
  volumetricFog: true,
  particlesEnabled: true,
  highContrast: false,
});

export const DEFAULT_GAMEPLAY_SETTINGS = Object.freeze({
  cameraMode: CAMERA_MODES.THIRD_PERSON,
  thirdPersonCameraMode: DEFAULT_THIRD_PERSON_CAMERA_MODE,
  fieldOfView: 65,
  cameraShake: true,
  scareIntensity: HORROR_INTENSITY_LEVELS.MEDIUM,
  visualScaresEnabled: true,
  reducedMotion: false,
  wayfinderGuide: true,
  autosaveEnabled: true,
});

export const DEFAULT_KEY_BINDINGS = Object.freeze({
  moveForward: 'w',
  moveBackward: 's',
  moveLeft: 'a',
  moveRight: 'd',
  sprint: 'shift',
  flashlight: 'l',
  wayfinder: 'h',
  reloadFlare: 'r',
  phantomVeil: 'q',
  timeFragment: 't',
  watchersEye: 'f',
  echoPulse: 'e',
  cycleCameraDistance: 'v',
  pause: 'p',
});

export const KEY_BINDING_ACTION_ORDER = Object.freeze([
  'moveForward',
  'moveBackward',
  'moveLeft',
  'moveRight',
  'sprint',
  'flashlight',
  'wayfinder',
  'reloadFlare',
  'phantomVeil',
  'timeFragment',
  'watchersEye',
  'echoPulse',
  'cycleCameraDistance',
  'pause',
]);

export const RESERVED_FIXED_KEY_TOKENS = new Set([
  'c',
  'escape',
  'esc',
  'control',
  'ctrl',
  'alt',
  'altgraph',
  'meta',
  'os',
  'super',
  'contextmenu',
  'capslock',
  'numlock',
  'scrolllock',
  'fn',
  'fnlock',
  'printscreen',
  'pause',
  'dead',
  'unidentified',
  'process',
  'f1',
  'f3',
  'f5',
  'f6',
  'f7',
  'f11',
  'f12',
  'browserback',
  'browserforward',
  'browserrefresh',
  'browserstop',
  'browsersearch',
  'browserfavorites',
  'browserhome',
  'audiovolumemute',
  'audiovolumedown',
  'audiovolumeup',
  'mediatracknext',
  'mediatrackprevious',
  'mediastop',
  'mediaplaypause',
  'wakeup',
  'sleep',
  'power',
]);

const VALID_NAMED_KEY_TOKENS = new Set([
  'space',
  'shift',
  'tab',
  'enter',
  'backspace',
  'delete',
  'insert',
  'home',
  'end',
  'pageup',
  'pagedown',
  'arrowup',
  'arrowdown',
  'arrowleft',
  'arrowright',
  'f2',
  'f4',
  'f8',
  'f9',
  'f10',
]);

const FALLBACK_KEY_POOL = [
  'w',
  's',
  'a',
  'd',
  'shift',
  'f',
  'l',
  'h',
  'space',
  'e',
  'q',
  'p',
  'i',
  'k',
  'j',
  'r',
  't',
  'y',
  'u',
  'o',
  'g',
  'z',
  'x',
  'v',
  'b',
  'n',
  'm',
  '1',
  '2',
  '3',
  '4',
  '5',
  '6',
  '7',
  '8',
  '9',
  '0',
];

const VALID_CAMERA_MODES = Object.freeze(Object.values(CAMERA_MODES));
const VALID_THIRD_PERSON_MODES = Object.freeze(
  Object.values(THIRD_PERSON_CAMERA_MODES)
);
const VALID_HORROR_INTENSITIES = Object.freeze(
  Object.values(HORROR_INTENSITY_LEVELS)
);

function isPlainObject(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return false;
  }
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function clamp(value, min, max, fallback) {
  if (
    value === null ||
    value === undefined ||
    typeof value === 'boolean' ||
    typeof value === 'object' ||
    (typeof value === 'string' && !value.trim())
  ) {
    return fallback;
  }
  const num = Number(value);
  if (!Number.isFinite(num)) {
    return fallback;
  }
  return Math.max(min, Math.min(max, num));
}

function normalizeFov(value, fallback = DEFAULT_GAMEPLAY_SETTINGS.fieldOfView) {
  const clamped = clamp(value, 55, 85, fallback);
  return Math.round(clamped / 5) * 5;
}

export function normalizeThirdPersonCameraMode(
  raw,
  fallback = DEFAULT_THIRD_PERSON_CAMERA_MODE
) {
  if (VALID_THIRD_PERSON_MODES.includes(raw)) {
    return raw;
  }
  return fallback;
}

export function normalizeHorrorIntensity(raw) {
  if (VALID_HORROR_INTENSITIES.includes(raw)) {
    return raw;
  }
  return HORROR_INTENSITY_LEVELS.MEDIUM;
}

export function normalizeGraphicsPreset(raw) {
  if (typeof raw === 'string' && GRAPHICS_QUALITY_PRESETS.includes(raw)) {
    return raw;
  }
  return DEFAULT_GRAPHICS_SETTINGS.qualityPreset;
}

export function normalizeGraphicsSettings(raw = {}) {
  const src = isPlainObject(raw) ? raw : {};
  return {
    qualityPreset: normalizeGraphicsPreset(src.qualityPreset),
    antialias:
      typeof src.antialias === 'boolean'
        ? src.antialias
        : DEFAULT_GRAPHICS_SETTINGS.antialias,
    volumetricFog:
      typeof src.volumetricFog === 'boolean'
        ? src.volumetricFog
        : DEFAULT_GRAPHICS_SETTINGS.volumetricFog,
    particlesEnabled:
      typeof src.particlesEnabled === 'boolean'
        ? src.particlesEnabled
        : DEFAULT_GRAPHICS_SETTINGS.particlesEnabled,
    highContrast:
      typeof src.highContrast === 'boolean'
        ? src.highContrast
        : DEFAULT_GRAPHICS_SETTINGS.highContrast,
  };
}

export function normalizeBindingKeyToken(token) {
  if (typeof token !== 'string') return '';
  if (token === ' ') return 'space';
  const lower = token.trim().toLowerCase();
  if (!lower) return '';
  if (lower === 'spacebar' || lower === 'space') return 'space';
  if (lower === 'shift' || lower === 'shiftleft' || lower === 'shiftright') {
    return 'shift';
  }
  if (lower === 'esc') return 'escape';
  if (lower === 'ctrl') return 'control';
  return lower;
}

export function isValidCustomKeyToken(token) {
  const normalized = normalizeBindingKeyToken(token);
  if (!normalized || normalized.length > 16 || /\s/.test(normalized)) {
    return false;
  }
  if (RESERVED_FIXED_KEY_TOKENS.has(normalized)) {
    return false;
  }
  if (normalized.length === 1) {
    return true;
  }
  return VALID_NAMED_KEY_TOKENS.has(normalized);
}

export function normalizeKeyBindings(raw = null) {
  const rawObj = isPlainObject(raw) ? raw : {};
  const src = { ...rawObj };
  if (Object.prototype.hasOwnProperty.call(src, 'fireFlare')) {
    delete src.fireFlare;
  }

  const rawReloadToken =
    typeof src.reloadFlare === 'string'
      ? normalizeBindingKeyToken(src.reloadFlare)
      : '';
  const hasExplicitReload = Boolean(
    rawReloadToken && isValidCustomKeyToken(rawReloadToken)
  );
  const rawWatchersToken =
    typeof src.watchersEye === 'string'
      ? normalizeBindingKeyToken(src.watchersEye)
      : '';

  if (!hasExplicitReload) {
    let anotherActionClaimsR = false;
    let anotherActionClaimsF = false;
    for (let i = 0; i < KEY_BINDING_ACTION_ORDER.length; i += 1) {
      const actionId = KEY_BINDING_ACTION_ORDER[i];
      if (actionId === 'reloadFlare' || actionId === 'watchersEye') continue;
      const candidate =
        typeof src[actionId] === 'string'
          ? normalizeBindingKeyToken(src[actionId])
          : '';
      if (!candidate || !isValidCustomKeyToken(candidate)) continue;
      if (candidate === 'r') anotherActionClaimsR = true;
      if (candidate === 'f') anotherActionClaimsF = true;
    }

    if (rawWatchersToken === 'r') {
      if (!anotherActionClaimsF) {
        src.watchersEye = 'f';
      } else {
        delete src.watchersEye;
      }
      if (!anotherActionClaimsR) {
        src.reloadFlare = 'r';
      }
    } else if (anotherActionClaimsR) {
      if (!anotherActionClaimsF && rawWatchersToken !== 'f') {
        src.reloadFlare = 'f';
      }
    }
  }

  const resolved = {};
  const usedTokens = new Set();

  const explicitlyClaimedCustomTokens = new Set();
  for (let i = 0; i < KEY_BINDING_ACTION_ORDER.length; i += 1) {
    const actionId = KEY_BINDING_ACTION_ORDER[i];
    const rawCandidate =
      typeof src[actionId] === 'string'
        ? normalizeBindingKeyToken(src[actionId])
        : '';
    if (
      rawCandidate &&
      isValidCustomKeyToken(rawCandidate) &&
      rawCandidate !== DEFAULT_KEY_BINDINGS[actionId]
    ) {
      explicitlyClaimedCustomTokens.add(rawCandidate);
    }
  }

  // Pass 1: Lock defaults unless claimed by custom override
  for (let i = 0; i < KEY_BINDING_ACTION_ORDER.length; i += 1) {
    const actionId = KEY_BINDING_ACTION_ORDER[i];
    const rawCandidate =
      typeof src[actionId] === 'string'
        ? normalizeBindingKeyToken(src[actionId])
        : '';
    const hasValidOverride = Boolean(
      rawCandidate && isValidCustomKeyToken(rawCandidate)
    );
    const defaultToken = DEFAULT_KEY_BINDINGS[actionId];

    if (!hasValidOverride || rawCandidate === defaultToken) {
      if (
        !usedTokens.has(defaultToken) &&
        (hasValidOverride || !explicitlyClaimedCustomTokens.has(defaultToken))
      ) {
        resolved[actionId] = defaultToken;
        usedTokens.add(defaultToken);
      }
    }
  }

  // Pass 2: Apply valid custom overrides
  for (let i = 0; i < KEY_BINDING_ACTION_ORDER.length; i += 1) {
    const actionId = KEY_BINDING_ACTION_ORDER[i];
    if (resolved[actionId]) continue;
    const rawCandidate =
      typeof src[actionId] === 'string'
        ? normalizeBindingKeyToken(src[actionId])
        : '';
    if (
      rawCandidate &&
      isValidCustomKeyToken(rawCandidate) &&
      !usedTokens.has(rawCandidate)
    ) {
      resolved[actionId] = rawCandidate;
      usedTokens.add(rawCandidate);
    }
  }

  // Pass 3: Resolve any remaining unassigned actions deterministically
  for (let i = 0; i < KEY_BINDING_ACTION_ORDER.length; i += 1) {
    const actionId = KEY_BINDING_ACTION_ORDER[i];
    if (resolved[actionId]) continue;
    const defaultToken = DEFAULT_KEY_BINDINGS[actionId];
    if (!usedTokens.has(defaultToken)) {
      resolved[actionId] = defaultToken;
      usedTokens.add(defaultToken);
      continue;
    }
    const freeToken =
      FALLBACK_KEY_POOL.find((candidate) => !usedTokens.has(candidate)) ||
      defaultToken;
    resolved[actionId] = freeToken;
    usedTokens.add(freeToken);
  }

  return resolved;
}

export function getDefaultAllSettings() {
  return {
    version: SETTINGS_SCHEMA_VERSION,
    audio: {
      ...DEFAULT_AUDIO_VOLUMES,
      ...DEFAULT_AUDIO_OPTIONS,
    },
    controls: {
      ...DEFAULT_CONTROL_SETTINGS,
      keyBindings: { ...DEFAULT_KEY_BINDINGS },
    },
    graphics: {
      ...DEFAULT_GRAPHICS_SETTINGS,
    },
    gameplay: {
      ...DEFAULT_GAMEPLAY_SETTINGS,
    },
  };
}

export function sanitizeAllSettings(raw, fallbackOverrides = null) {
  const defaults = getDefaultAllSettings();

  if (isPlainObject(fallbackOverrides)) {
    if (isPlainObject(fallbackOverrides.audio)) {
      defaults.audio = { ...defaults.audio, ...fallbackOverrides.audio };
    }
    if (isPlainObject(fallbackOverrides.controls)) {
      defaults.controls = {
        ...defaults.controls,
        ...fallbackOverrides.controls,
        keyBindings: normalizeKeyBindings(
          fallbackOverrides.controls.keyBindings ?? defaults.controls.keyBindings
        ),
      };
    }
    if (isPlainObject(fallbackOverrides.graphics)) {
      defaults.graphics = normalizeGraphicsSettings({
        ...defaults.graphics,
        ...fallbackOverrides.graphics,
      });
    }
    if (isPlainObject(fallbackOverrides.gameplay)) {
      defaults.gameplay = {
        ...defaults.gameplay,
        ...fallbackOverrides.gameplay,
      };
    }
  }

  if (!isPlainObject(raw)) {
    return defaults;
  }

  const rawAudio = isPlainObject(raw.audio)
    ? raw.audio
    : isPlainObject(raw.audioVolumes)
      ? raw.audioVolumes
      : {};
  const rawAudioOpts = isPlainObject(raw.audioOptions) ? raw.audioOptions : {};

  const audio = {
    master: clamp(
      rawAudio.master ??
        (Number.isFinite(Number(raw.masterVolume))
          ? Number(raw.masterVolume) / 100
          : undefined),
      0,
      1,
      defaults.audio.master
    ),
    ambience: clamp(
      rawAudio.ambience ??
        (Number.isFinite(Number(raw.ambienceVolume))
          ? Number(raw.ambienceVolume) / 100
          : undefined),
      0,
      1,
      defaults.audio.ambience
    ),
    effects: clamp(
      rawAudio.effects ??
        (Number.isFinite(Number(raw.effectsVolume))
          ? Number(raw.effectsVolume) / 100
          : undefined),
      0,
      1,
      defaults.audio.effects
    ),
    music: clamp(
      rawAudio.music ??
        (Number.isFinite(Number(raw.musicVolume))
          ? Number(raw.musicVolume) / 100
          : undefined),
      0,
      1,
      defaults.audio.music
    ),
    muted:
      typeof rawAudio.muted === 'boolean'
        ? rawAudio.muted
        : typeof raw.muted === 'boolean'
          ? raw.muted
          : defaults.audio.muted,
    spatialAudio:
      typeof rawAudio.spatialAudio === 'boolean'
        ? rawAudio.spatialAudio
        : typeof rawAudioOpts.spatialAudio === 'boolean'
          ? rawAudioOpts.spatialAudio
          : defaults.audio.spatialAudio,
    footstepEchoes:
      typeof rawAudio.footstepEchoes === 'boolean'
        ? rawAudio.footstepEchoes
        : typeof rawAudioOpts.footstepEchoes === 'boolean'
          ? rawAudioOpts.footstepEchoes
          : defaults.audio.footstepEchoes,
    subtitles:
      typeof rawAudio.subtitles === 'boolean'
        ? rawAudio.subtitles
        : typeof raw.subtitles === 'boolean'
          ? raw.subtitles
          : defaults.audio.subtitles,
  };

  const rawControls = isPlainObject(raw.controls)
    ? raw.controls
    : isPlainObject(raw.controlSettings)
      ? raw.controlSettings
      : {};
  const touchModeCandidate =
    rawControls.touchControls ?? rawControls.touchControlsMode;
  const controls = {
    mouseSensitivity: clamp(
      rawControls.mouseSensitivity,
      0.0005,
      0.01,
      defaults.controls.mouseSensitivity
    ),
    touchLookSensitivity: clamp(
      rawControls.touchLookSensitivity,
      0.5,
      5.0,
      defaults.controls.touchLookSensitivity
    ),
    invertY:
      typeof rawControls.invertY === 'boolean'
        ? rawControls.invertY
        : defaults.controls.invertY,
    touchControls: TOUCH_CONTROL_MODES.includes(touchModeCandidate)
      ? touchModeCandidate
      : defaults.controls.touchControls,
    touchHaptics:
      typeof rawControls.touchHaptics === 'boolean'
        ? rawControls.touchHaptics
        : typeof raw.touchHaptics === 'boolean'
          ? raw.touchHaptics
          : defaults.controls.touchHaptics,
    keyBindings: normalizeKeyBindings(
      rawControls.keyBindings ?? raw.keyBindings ?? defaults.controls.keyBindings
    ),
  };

  const rawGraphics = isPlainObject(raw.graphics)
    ? raw.graphics
    : isPlainObject(raw.graphicsSettings)
      ? raw.graphicsSettings
      : {};
  const graphics = normalizeGraphicsSettings({
    ...defaults.graphics,
    ...rawGraphics,
  });

  const rawGameplay = isPlainObject(raw.gameplay)
    ? raw.gameplay
    : isPlainObject(raw.gameplaySettings)
      ? raw.gameplaySettings
      : {};
  const rawHorror = isPlainObject(raw.horrorConfig) ? raw.horrorConfig : {};

  const cameraModeCandidate =
    rawGameplay.cameraMode ?? rawGameplay.defaultCamera ?? raw.cameraMode;
  const thirdPersonModeCandidate =
    rawGameplay.thirdPersonCameraMode ??
    rawGameplay.thirdPersonMode ??
    raw.thirdPersonCameraMode;
  const intensityCandidate = rawGameplay.scareIntensity ?? rawHorror.intensity;
  const visualScaresCandidate =
    rawGameplay.visualScaresEnabled ??
    rawGameplay.visualScares ??
    rawHorror.visualScaresEnabled;
  const reducedMotionCandidate =
    rawGameplay.reducedMotion ?? rawHorror.reducedMotion;

  const gameplay = {
    cameraMode: VALID_CAMERA_MODES.includes(cameraModeCandidate)
      ? cameraModeCandidate
      : defaults.gameplay.cameraMode,
    thirdPersonCameraMode: normalizeThirdPersonCameraMode(
      thirdPersonModeCandidate,
      defaults.gameplay.thirdPersonCameraMode
    ),
    fieldOfView: normalizeFov(
      rawGameplay.fieldOfView ?? raw.fieldOfView,
      defaults.gameplay.fieldOfView
    ),
    cameraShake:
      typeof rawGameplay.cameraShake === 'boolean'
        ? rawGameplay.cameraShake
        : defaults.gameplay.cameraShake,
    scareIntensity: VALID_HORROR_INTENSITIES.includes(intensityCandidate)
      ? normalizeHorrorIntensity(intensityCandidate)
      : defaults.gameplay.scareIntensity,
    visualScaresEnabled:
      typeof visualScaresCandidate === 'boolean'
        ? visualScaresCandidate
        : defaults.gameplay.visualScaresEnabled,
    reducedMotion:
      typeof reducedMotionCandidate === 'boolean'
        ? reducedMotionCandidate
        : defaults.gameplay.reducedMotion,
    wayfinderGuide:
      typeof rawGameplay.wayfinderGuide === 'boolean'
        ? rawGameplay.wayfinderGuide
        : defaults.gameplay.wayfinderGuide,
    autosaveEnabled:
      typeof rawGameplay.autosaveEnabled === 'boolean'
        ? rawGameplay.autosaveEnabled
        : defaults.gameplay.autosaveEnabled,
  };

  return {
    version: SETTINGS_SCHEMA_VERSION,
    audio,
    controls,
    graphics,
    gameplay,
  };
}

export function extractCanonicalSettings(settings, fallbackOverrides = null) {
  const sanitized = sanitizeAllSettings(settings, fallbackOverrides);
  const orderedKeyBindings = {};
  for (let i = 0; i < KEY_BINDING_ACTION_ORDER.length; i += 1) {
    const actionId = KEY_BINDING_ACTION_ORDER[i];
    orderedKeyBindings[actionId] = sanitized.controls.keyBindings[actionId];
  }

  return {
    audio: {
      master: sanitized.audio.master,
      ambience: sanitized.audio.ambience,
      effects: sanitized.audio.effects,
      music: sanitized.audio.music,
      muted: sanitized.audio.muted,
      spatialAudio: sanitized.audio.spatialAudio,
      footstepEchoes: sanitized.audio.footstepEchoes,
      subtitles: sanitized.audio.subtitles,
    },
    controls: {
      mouseSensitivity: sanitized.controls.mouseSensitivity,
      touchLookSensitivity: sanitized.controls.touchLookSensitivity,
      invertY: sanitized.controls.invertY,
      touchControls: sanitized.controls.touchControls,
      touchHaptics: sanitized.controls.touchHaptics,
      keyBindings: orderedKeyBindings,
    },
    graphics: {
      qualityPreset: sanitized.graphics.qualityPreset,
      antialias: sanitized.graphics.antialias,
      volumetricFog: sanitized.graphics.volumetricFog,
      particlesEnabled: sanitized.graphics.particlesEnabled,
      highContrast: sanitized.graphics.highContrast,
    },
    gameplay: {
      cameraMode: sanitized.gameplay.cameraMode,
      thirdPersonCameraMode: sanitized.gameplay.thirdPersonCameraMode,
      fieldOfView: sanitized.gameplay.fieldOfView,
      cameraShake: sanitized.gameplay.cameraShake,
      scareIntensity: sanitized.gameplay.scareIntensity,
      visualScaresEnabled: sanitized.gameplay.visualScaresEnabled,
      reducedMotion: sanitized.gameplay.reducedMotion,
      wayfinderGuide: sanitized.gameplay.wayfinderGuide,
      autosaveEnabled: sanitized.gameplay.autosaveEnabled,
    },
  };
}

export function serializeCanonicalSettings(settings, fallbackOverrides = null) {
  return JSON.stringify(extractCanonicalSettings(settings, fallbackOverrides));
}

export function computeSettingsDigest(settings, fallbackOverrides = null) {
  return serializeCanonicalSettings(settings, fallbackOverrides);
}

export function areCanonicalSettingsEqual(a, b) {
  return computeSettingsDigest(a) === computeSettingsDigest(b);
}

// ============================================================================
// Sync Metadata Normalization
// ============================================================================

function sanitizeOptionalUid(value) {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 128) return null;
  return trimmed;
}

export function getDefaultSettingsSyncMeta() {
  return {
    dirtyGuestEdits: false,
    lastSyncedUid: null,
    pendingSyncUid: null,
    lastSyncedDigest: null,
    guestSnapshot: null,
    updatedAtMs: 0,
  };
}

export function sanitizeSettingsSyncMeta(raw) {
  const defaults = getDefaultSettingsSyncMeta();
  if (!isPlainObject(raw)) {
    return defaults;
  }

  let guestSnapshot = null;
  if (isPlainObject(raw.guestSnapshot)) {
    guestSnapshot = extractCanonicalSettings(raw.guestSnapshot);
  }

  return {
    dirtyGuestEdits: Boolean(raw.dirtyGuestEdits),
    lastSyncedUid: sanitizeOptionalUid(raw.lastSyncedUid),
    pendingSyncUid: sanitizeOptionalUid(raw.pendingSyncUid),
    lastSyncedDigest:
      typeof raw.lastSyncedDigest === 'string' && raw.lastSyncedDigest.trim()
        ? raw.lastSyncedDigest
        : null,
    guestSnapshot,
    updatedAtMs:
      typeof raw.updatedAtMs === 'number' &&
      Number.isFinite(raw.updatedAtMs) &&
      raw.updatedAtMs >= 0
        ? Math.floor(raw.updatedAtMs)
        : 0,
  };
}

// ============================================================================
// In-Memory Cache + Asynchronous AsyncStorage Hydration + Race Protection
// ============================================================================

let cachedSettings = getDefaultAllSettings();
let cachedSyncMeta = getDefaultSettingsSyncMeta();
let cachedHasExplicitLocalPrefs = false;
let hydrationCompleted = false;
let hydrationPromise = null;

// Tracks any writes performed before AsyncStorage hydration finishes so delayed
// disk reads never overwrite newer in-memory changes.
let localResetBeforeHydration = false;
let pendingSyncUidMutatedBeforeHydration = false;
let syncMetaMutatedBeforeHydration = false;
const preHydrationSettingPatches = new Map();

function safeParseJsonObject(raw) {
  if (typeof raw !== 'string' || !raw.trim()) {
    return null;
  }
  try {
    const parsed = JSON.parse(raw);
    return isPlainObject(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function applyInMemoryPreHydrationPatches(baseSettings) {
  let working = localResetBeforeHydration
    ? getDefaultAllSettings()
    : sanitizeAllSettings(baseSettings);

  if (preHydrationSettingPatches.size > 0) {
    preHydrationSettingPatches.forEach((value, category) => {
      if (isPlainObject(value) && working[category]) {
        working[category] = {
          ...working[category],
          ...value,
        };
      }
    });
    working = sanitizeAllSettings(working);
  }

  return working;
}

function recordPreHydrationSettingValues(prevSettings, nextSettings) {
  const categories = ['audio', 'controls', 'graphics', 'gameplay'];
  for (let i = 0; i < categories.length; i += 1) {
    const category = categories[i];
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
        const existingPatch = preHydrationSettingPatches.get(category) || {};
        existingPatch[key] = nextCat[key];
        preHydrationSettingPatches.set(category, existingPatch);
      }
    }
  }
}

function persistAsyncStorageKey(key, value) {
  return AsyncStorage.setItem(key, JSON.stringify(value)).then(
    () => true,
    () => false
  );
}

function removeAsyncStorageKey(key) {
  return AsyncStorage.removeItem(key).then(
    () => true,
    () => false
  );
}

/**
 * Hydrates cached settings and sync metadata from AsyncStorage asynchronously.
 * Safe to invoke multiple times; concurrent callers share the same promise.
 * Preserves any in-memory edits performed while AsyncStorage was loading.
 */
export function hydratePersistedSettings() {
  if (hydrationCompleted) {
    return Promise.resolve({
      settings: sanitizeAllSettings(cachedSettings),
      syncMeta: sanitizeSettingsSyncMeta(cachedSyncMeta),
      hasExplicitLocalPreferences: cachedHasExplicitLocalPrefs,
    });
  }

  if (hydrationPromise) {
    return hydrationPromise;
  }

  hydrationPromise = (async () => {
    let entries = [];
    try {
      entries = await AsyncStorage.multiGet([
        STORAGE_KEYS.SETTINGS,
        STORAGE_KEYS.PENDING_SYNC,
        STORAGE_KEYS.SETTINGS_META,
        STORAGE_KEYS.LEGACY_SETTINGS,
        STORAGE_KEYS.LEGACY_PREFERENCES,
      ]);
    } catch {
      entries = [];
    }

    const entryMap = new Map(entries);
    const rawSettingsV2 = safeParseJsonObject(
      entryMap.get(STORAGE_KEYS.SETTINGS)
    );
    const rawPendingSync = safeParseJsonObject(
      entryMap.get(STORAGE_KEYS.PENDING_SYNC)
    );
    const rawSyncMeta = safeParseJsonObject(
      entryMap.get(STORAGE_KEYS.SETTINGS_META)
    );
    const rawLegacySettings = safeParseJsonObject(
      entryMap.get(STORAGE_KEYS.LEGACY_SETTINGS)
    );
    const rawLegacyPrefs = safeParseJsonObject(
      entryMap.get(STORAGE_KEYS.LEGACY_PREFERENCES)
    );

    const diskSource = rawSettingsV2 || rawLegacySettings || rawLegacyPrefs;
    const diskHasExplicitSettings = Boolean(diskSource);
    const baseFromDisk = sanitizeAllSettings(diskSource);

    // Apply any edits made before AsyncStorage finished loading
    const hasPreHydrationLocalEdits = Boolean(
      localResetBeforeHydration || preHydrationSettingPatches.size > 0
    );
    const mergedSettings = hasPreHydrationLocalEdits
      ? applyInMemoryPreHydrationPatches(baseFromDisk)
      : baseFromDisk;

    const parsedMetaFromDisk = sanitizeSettingsSyncMeta(rawSyncMeta);
    const pendingSyncUidFromKey = sanitizeOptionalUid(rawPendingSync?.uid);
    if (!parsedMetaFromDisk.pendingSyncUid && pendingSyncUidFromKey) {
      parsedMetaFromDisk.pendingSyncUid = pendingSyncUidFromKey;
    }

    const resolvedSyncMeta = syncMetaMutatedBeforeHydration
      ? sanitizeSettingsSyncMeta({
          ...parsedMetaFromDisk,
          ...cachedSyncMeta,
          pendingSyncUid: pendingSyncUidMutatedBeforeHydration
            ? cachedSyncMeta.pendingSyncUid
            : parsedMetaFromDisk.pendingSyncUid,
        })
      : pendingSyncUidMutatedBeforeHydration
        ? sanitizeSettingsSyncMeta({
            ...parsedMetaFromDisk,
            pendingSyncUid: cachedSyncMeta.pendingSyncUid,
          })
        : parsedMetaFromDisk;

    cachedSettings = mergedSettings;
    cachedSyncMeta = resolvedSyncMeta;
    cachedHasExplicitLocalPrefs = Boolean(
      diskHasExplicitSettings ||
        hasPreHydrationLocalEdits ||
        resolvedSyncMeta.dirtyGuestEdits
    );
    hydrationCompleted = true;

    // Persist merged pre-hydration edits or migrate legacy settings cleanly
    if (hasPreHydrationLocalEdits || (!rawSettingsV2 && diskSource)) {
      void persistAsyncStorageKey(STORAGE_KEYS.SETTINGS, mergedSettings);
    }

    localResetBeforeHydration = false;
    pendingSyncUidMutatedBeforeHydration = false;
    syncMetaMutatedBeforeHydration = false;
    preHydrationSettingPatches.clear();

    return {
      settings: sanitizeAllSettings(cachedSettings),
      syncMeta: sanitizeSettingsSyncMeta(cachedSyncMeta),
      hasExplicitLocalPreferences: cachedHasExplicitLocalPrefs,
    };
  })().finally(() => {
    hydrationPromise = null;
  });

  return hydrationPromise;
}

/**
 * Returns the latest sanitized settings synchronously from the in-memory cache.
 */
export function getPersistedSettings() {
  return sanitizeAllSettings(cachedSettings);
}

/**
 * Updates the in-memory cache synchronously and writes sanitized v2 settings
 * asynchronously to AsyncStorage (`the-abyss:settings:v2`).
 */
export async function savePersistedSettings(settings, options = {}) {
  const previous = cachedSettings;
  const sanitized = sanitizeAllSettings(settings);

  if (!hydrationCompleted) {
    if (options?.isReset) {
      localResetBeforeHydration = true;
      preHydrationSettingPatches.clear();
    } else {
      recordPreHydrationSettingValues(previous, sanitized);
    }
  }

  cachedSettings = sanitized;
  cachedHasExplicitLocalPrefs = true;

  try {
    await AsyncStorage.setItem(
      STORAGE_KEYS.SETTINGS,
      JSON.stringify(sanitized)
    );
    return { settings: sanitizeAllSettings(sanitized), saved: true };
  } catch {
    return { settings: sanitizeAllSettings(sanitized), saved: false };
  }
}

export function isSettingsStorageHydrated() {
  return hydrationCompleted;
}

export function hasExplicitLocalSettingsPreferences() {
  return Boolean(cachedHasExplicitLocalPrefs);
}

export function getPendingSettingsSyncUid() {
  return sanitizeOptionalUid(cachedSyncMeta.pendingSyncUid);
}

export async function setPendingSettingsSyncUid(uid) {
  const normalizedUid = sanitizeOptionalUid(uid);
  if (!normalizedUid) {
    return clearPendingSettingsSyncUid();
  }

  if (!hydrationCompleted) {
    pendingSyncUidMutatedBeforeHydration = true;
  }

  const now = Date.now();
  cachedSyncMeta = sanitizeSettingsSyncMeta({
    ...cachedSyncMeta,
    pendingSyncUid: normalizedUid,
    updatedAtMs: now,
  });

  const payload = { uid: normalizedUid, updatedAtMs: now };
  const [savedPending, savedMeta] = await Promise.all([
    persistAsyncStorageKey(STORAGE_KEYS.PENDING_SYNC, payload),
    persistAsyncStorageKey(STORAGE_KEYS.SETTINGS_META, cachedSyncMeta),
  ]).catch(() => [false, false]);

  return {
    uid: normalizedUid,
    saved: Boolean(savedPending && savedMeta),
  };
}

export async function clearPendingSettingsSyncUid() {
  if (!hydrationCompleted) {
    pendingSyncUidMutatedBeforeHydration = true;
  }

  cachedSyncMeta = sanitizeSettingsSyncMeta({
    ...cachedSyncMeta,
    pendingSyncUid: null,
    updatedAtMs: Date.now(),
  });

  const [removedPending, savedMeta] = await Promise.all([
    removeAsyncStorageKey(STORAGE_KEYS.PENDING_SYNC),
    persistAsyncStorageKey(STORAGE_KEYS.SETTINGS_META, cachedSyncMeta),
  ]).catch(() => [false, false]);

  return {
    uid: null,
    cleared: Boolean(removedPending && savedMeta),
  };
}

export function loadSettingsSyncMeta() {
  return sanitizeSettingsSyncMeta(cachedSyncMeta);
}

export function saveSettingsSyncMeta(meta) {
  const sanitized = sanitizeSettingsSyncMeta(meta);
  if (!hydrationCompleted) {
    syncMetaMutatedBeforeHydration = true;
    if (sanitized.pendingSyncUid !== cachedSyncMeta.pendingSyncUid) {
      pendingSyncUidMutatedBeforeHydration = true;
    }
  }
  cachedSyncMeta = sanitized;

  void persistAsyncStorageKey(STORAGE_KEYS.SETTINGS_META, sanitized);
  if (sanitized.pendingSyncUid) {
    void persistAsyncStorageKey(STORAGE_KEYS.PENDING_SYNC, {
      uid: sanitized.pendingSyncUid,
      updatedAtMs: sanitized.updatedAtMs,
    });
  } else {
    void removeAsyncStorageKey(STORAGE_KEYS.PENDING_SYNC);
  }

  return {
    meta: sanitizeSettingsSyncMeta(sanitized),
    saved: true,
  };
}

export function clearSettingsSyncMeta() {
  return saveSettingsSyncMeta(getDefaultSettingsSyncMeta());
}
