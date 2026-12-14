/**
 * Character Torch / Player Flashlight constants and pure simulation/HUD helpers
 * for THE ABYSS Android.
 *
 * Mirrors the original web production source of truth (`MazeSceneEngine.js`,
 * `MazeViewport3D.jsx`, `HidingSpotAgent.js`, `hidingConfig.js`) documented in
 * `reference/web-torch/ANDROID_TORCH_IMPLEMENTATION_GUIDE.md`.
 */

export const FLASHLIGHT_COLOR = 0xfff9e6;
export const ACTIVE_FLASHLIGHT_INTENSITY = 11.5;
export const FLASHLIGHT_DISTANCE = 48;
export const FLASHLIGHT_ANGLE = Math.PI * 0.31;
export const FLASHLIGHT_PENUMBRA = 0.62;
export const FLASHLIGHT_DECAY = 1.35;

export const FLASHLIGHT_FP_POSITION = Object.freeze({ x: 0, y: -0.05, z: 0 });
export const FLASHLIGHT_FP_TARGET_POSITION = Object.freeze({
  x: 0,
  y: -0.05,
  z: -12,
});

export const FLASHLIGHT_TP_BASE_HEIGHT = 1.35;
export const FLASHLIGHT_TP_MIN_HIDING_HEIGHT = 0.68;
export const FLASHLIGHT_TP_FALLBACK_HIDING_HEIGHT = 1.25;
export const FLASHLIGHT_TP_POSITION = Object.freeze({ x: 0, y: 0, z: -0.45 });
export const FLASHLIGHT_TP_TARGET_POSITION = Object.freeze({
  x: 0,
  y: 0,
  z: -12.45,
});

export const FLASHLIGHT_SHADOW_SETTINGS = Object.freeze({
  autoUpdate: false,
  focus: 0.54,
  near: 0.25,
  far: 22,
  fov: 60,
  bias: -0.0006,
  normalBias: 0.025,
  radius: 1.2,
  mapSizeHigh: 768,
  mapSizeBalanced: 512,
  dynamicCasterRangePadding: 2.5,
  coneForwardDotThreshold: 0.62,
  closeCasterDistSq: 5.29,
  poseDeltaSqThreshold: 6.25e-4,
  minShadowUpdateIntervalMsHigh: 24,
  minShadowUpdateIntervalMsBalanced: 34,
});

export const DEFAULT_MAX_BATTERY = 100;
export const INITIAL_FLASHLIGHT_ACTIVE = false;
export const FLASHLIGHT_DRAIN_RATE_PER_SEC = 4.0;
export const FLASHLIGHT_RECHARGE_RATE_PER_SEC = 12.0;
export const FLASHLIGHT_LOW_BATTERY_THRESHOLD = 25;

export const FLASHLIGHT_FLICKER_FREQ_RAD = 24;
export const FLASHLIGHT_FLICKER_THRESHOLD = 0.2;
export const FLASHLIGHT_FLICKER_DIM_FACTOR = 0.35;
export const FLASHLIGHT_FLICKER_BASE = 0.6;
export const FLASHLIGHT_FLICKER_RANGE = 0.4;

export const HIDING_EXPOSURE_DECAY_RATE = 0.25;
export const HIDING_LEAK_PROMPT = 'Flashlight leaks cover! Turn off beam';

export const BATTERY_HUD_LEVELS = Object.freeze({
  NORMAL: 'normal',
  WARNING: 'warning',
  CRITICAL: 'critical',
});

export const BATTERY_WARNING_THRESHOLD_PCT = 45;
export const BATTERY_CRITICAL_THRESHOLD_PCT = 20;
export const FLASHLIGHT_HUD_PUBLISH_INTERVAL_MS = 75;

function clamp(value, min, max) {
  if (!Number.isFinite(value)) return min;
  return value < min ? min : value > max ? max : value;
}

export function resolveMaxBattery(maxBattery = DEFAULT_MAX_BATTERY) {
  const num = Number(maxBattery);
  return Number.isFinite(num) && num > 0 ? num : DEFAULT_MAX_BATTERY;
}

export function clampBattery(battery, maxBattery = DEFAULT_MAX_BATTERY) {
  const safeMax = resolveMaxBattery(maxBattery);
  const num = Number(battery);
  if (!Number.isFinite(num)) return safeMax;
  return clamp(num, 0, safeMax);
}

export function resolveFlashlightShadowMapSize(qualityPreset) {
  return qualityPreset === 'high'
    ? FLASHLIGHT_SHADOW_SETTINGS.mapSizeHigh
    : FLASHLIGHT_SHADOW_SETTINGS.mapSizeBalanced;
}

export function resolveFlashlightShadowIntervalMs(qualityPreset) {
  if (qualityPreset === 'high') {
    return FLASHLIGHT_SHADOW_SETTINGS.minShadowUpdateIntervalMsHigh;
  }
  if (qualityPreset === 'balanced') {
    return FLASHLIGHT_SHADOW_SETTINGS.minShadowUpdateIntervalMsBalanced;
  }
  return 0;
}

export function resolveFlashlightThirdPersonHeight(hidingInteraction = null) {
  if (hidingInteraction && hidingInteraction.active) {
    const rawHeight = Number.isFinite(hidingInteraction.eyeHeight)
      ? hidingInteraction.eyeHeight
      : Number.isFinite(hidingInteraction.fpEyeHeight)
        ? hidingInteraction.fpEyeHeight
        : FLASHLIGHT_TP_FALLBACK_HIDING_HEIGHT;
    return Math.max(FLASHLIGHT_TP_MIN_HIDING_HEIGHT, rawHeight);
  }
  return FLASHLIGHT_TP_BASE_HEIGHT;
}

export function isFlashlightLit({
  active = false,
  battery = 0,
  isGameOver = false,
  hasWon = false,
} = {}) {
  return Boolean(active && Number(battery) > 0 && !isGameOver && !hasWon);
}

/**
 * Computes exact spotlight intensity (`11.5` normal, `8.51` dim flicker phase
 * below 25% battery, `0` when inactive/empty/terminal) matching web
 * `MazeSceneEngine.js:11742-11754`.
 */
export function computeFlashlightIntensity({
  active = false,
  battery = DEFAULT_MAX_BATTERY,
  elapsedSec = 0,
  isGameOver = false,
  hasWon = false,
} = {}) {
  if (!(active && Number(battery) > 0 && !isGameOver && !hasWon)) {
    return 0;
  }
  let intensity = ACTIVE_FLASHLIGHT_INTENSITY;
  if (battery < FLASHLIGHT_LOW_BATTERY_THRESHOLD) {
    const t = Number.isFinite(elapsedSec) ? elapsedSec : 0;
    const flicker =
      Math.sin(t * FLASHLIGHT_FLICKER_FREQ_RAD) > FLASHLIGHT_FLICKER_THRESHOLD
        ? 1
        : FLASHLIGHT_FLICKER_DIM_FACTOR;
    intensity *= FLASHLIGHT_FLICKER_BASE + FLASHLIGHT_FLICKER_RANGE * flicker;
  }
  return intensity;
}

export function resolveBatteryHudLevel(percent = 100) {
  const safePct = Number.isFinite(percent) ? percent : 100;
  if (safePct <= BATTERY_CRITICAL_THRESHOLD_PCT) {
    return BATTERY_HUD_LEVELS.CRITICAL;
  }
  if (safePct <= BATTERY_WARNING_THRESHOLD_PCT) {
    return BATTERY_HUD_LEVELS.WARNING;
  }
  return BATTERY_HUD_LEVELS.NORMAL;
}

export function buildFlashlightHudSnapshot(
  state = null,
  fallbackMaxBattery = DEFAULT_MAX_BATTERY,
  out = null
) {
  const maxBattery = resolveMaxBattery(state?.maxBattery ?? fallbackMaxBattery);
  const battery = clampBattery(state?.battery ?? maxBattery, maxBattery);
  const active = Boolean(state?.active);
  const isLit = Boolean(
    active && battery > 0 && !state?.isGameOver && !state?.hasWon
  );
  const ratio = maxBattery > 0 ? clamp(battery / maxBattery, 0, 1) : 0;
  const percent = Math.round(ratio * 100);
  const level = resolveBatteryHudLevel(percent);
  const isFlickering = Boolean(
    isLit && battery < FLASHLIGHT_LOW_BATTERY_THRESHOLD
  );

  if (out && typeof out === 'object') {
    out.active = active;
    out.isLit = isLit;
    out.battery = battery;
    out.maxBattery = maxBattery;
    out.ratio = ratio;
    out.percent = percent;
    out.level = level;
    out.isFlickering = isFlickering;
    out.reason = state?.reason || null;
    return out;
  }

  return {
    active,
    isLit,
    battery,
    maxBattery,
    ratio,
    percent,
    level,
    isFlickering,
    reason: state?.reason || null,
  };
}

export function shouldPublishFlashlightHudSnapshot(
  prev,
  next,
  nowMs = 0,
  lastPublishMs = 0,
  minIntervalMs = FLASHLIGHT_HUD_PUBLISH_INTERVAL_MS
) {
  if (!next) return false;
  if (!prev) return true;

  if (
    prev.active !== next.active ||
    prev.isLit !== next.isLit ||
    prev.level !== next.level ||
    prev.isFlickering !== next.isFlickering
  ) {
    return true;
  }

  if (prev.percent === next.percent) {
    return false;
  }

  if (next.percent === 0 || next.percent === 100) {
    return true;
  }

  return nowMs - lastPublishMs >= minIntervalMs;
}
