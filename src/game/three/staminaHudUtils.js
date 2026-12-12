import { DEFAULT_PLAYER_MOVEMENT_CONFIG } from './PlayerController';

/**
 * Pure stamina HUD state helpers for THE ABYSS Android.
 *
 * Keeps `PlayerController` as the sole authority for stamina, exhaustion, and
 * sprint state while throttling React HUD publications to meaningful changes.
 */

export const STAMINA_STATUS = Object.freeze({
  NORMAL: 'normal',
  LOW: 'low',
  EXHAUSTED: 'exhausted',
});

export const DEFAULT_MAX_STAMINA = DEFAULT_PLAYER_MOVEMENT_CONFIG.maxStamina;
export const LOW_STAMINA_RATIO_THRESHOLD =
  DEFAULT_PLAYER_MOVEMENT_CONFIG.exhaustionRecoveryThreshold /
  DEFAULT_PLAYER_MOVEMENT_CONFIG.maxStamina; // 0.35
export const STAMINA_HUD_PUBLISH_INTERVAL_MS = 75;

function clamp01(value) {
  if (!Number.isFinite(value)) return 0;
  return value < 0 ? 0 : value > 1 ? 1 : value;
}

export function resolveStaminaStatus({
  stamina = DEFAULT_MAX_STAMINA,
  maxStamina = DEFAULT_MAX_STAMINA,
  isExhausted = false,
} = {}) {
  if (isExhausted) {
    return STAMINA_STATUS.EXHAUSTED;
  }
  const safeMax =
    Number.isFinite(maxStamina) && maxStamina > 0
      ? maxStamina
      : DEFAULT_MAX_STAMINA;
  const ratio = clamp01((Number.isFinite(stamina) ? stamina : safeMax) / safeMax);
  if (ratio <= LOW_STAMINA_RATIO_THRESHOLD) {
    return STAMINA_STATUS.LOW;
  }
  return STAMINA_STATUS.NORMAL;
}

export function buildStaminaHudSnapshot(
  playerState = null,
  fallbackMaxStamina = DEFAULT_MAX_STAMINA,
  out = null
) {
  const safeMax =
    Number.isFinite(playerState?.maxStamina) && playerState.maxStamina > 0
      ? playerState.maxStamina
      : Number.isFinite(fallbackMaxStamina) && fallbackMaxStamina > 0
        ? fallbackMaxStamina
        : DEFAULT_MAX_STAMINA;

  const rawStamina = Number.isFinite(playerState?.stamina)
    ? playerState.stamina
    : safeMax;
  const stamina = rawStamina < 0 ? 0 : rawStamina > safeMax ? safeMax : rawStamina;
  const ratio = clamp01(stamina / safeMax);
  const percent = Math.round(ratio * 100);
  const isExhausted = Boolean(playerState?.isExhausted);
  const isSprinting = Boolean(playerState?.isSprinting);
  const status = resolveStaminaStatus({
    stamina,
    maxStamina: safeMax,
    isExhausted,
  });

  if (out && typeof out === 'object') {
    out.stamina = stamina;
    out.maxStamina = safeMax;
    out.ratio = ratio;
    out.percent = percent;
    out.isExhausted = isExhausted;
    out.isSprinting = isSprinting;
    out.status = status;
    return out;
  }

  return {
    stamina,
    maxStamina: safeMax,
    ratio,
    percent,
    isExhausted,
    isSprinting,
    status,
  };
}

export function shouldPublishStaminaHudSnapshot(
  prev,
  next,
  nowMs = 0,
  lastPublishMs = 0,
  minIntervalMs = STAMINA_HUD_PUBLISH_INTERVAL_MS
) {
  if (!next) return false;
  if (!prev) return true;

  if (
    prev.isExhausted !== next.isExhausted ||
    prev.isSprinting !== next.isSprinting ||
    prev.status !== next.status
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
