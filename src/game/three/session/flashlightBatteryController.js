import { clampBattery } from '../../mechanics/flashlightConfig';

/**
 * Pure flashlight & battery state-transition helpers extracted from
 * NativeSceneSession so drain/recharge/depletion/toggle logic is directly
 * testable with explicit narrow inputs.
 */
export function stepFlashlightBatteryState({
  active = false,
  battery = 0,
  maxBattery = 100,
  drainRate = 0,
  rechargeRate = 0,
  dt = 0,
  isGameOver = false,
  hasWon = false,
  freezeBattery = false,
} = {}) {
  const safeDt = Number.isFinite(dt) && dt > 0 ? dt : 0;
  let nextActive = Boolean(active);
  let nextBattery = Number.isFinite(Number(battery)) ? Number(battery) : 0;
  let depleted = false;

  if (!freezeBattery && safeDt > 0 && !isGameOver && !hasWon) {
    if (nextActive) {
      nextBattery = Math.max(0, nextBattery - drainRate * safeDt);
      if (nextBattery <= 0) {
        nextActive = false;
        depleted = true;
      }
    } else {
      nextBattery = Math.min(maxBattery, nextBattery + rechargeRate * safeDt);
    }
  }

  return {
    active: nextActive,
    battery: nextBattery,
    depleted,
    changed: nextActive !== Boolean(active) || nextBattery !== battery,
  };
}

export function canToggleFlashlightState({
  isDisposed = false,
  initialized = false,
  paused = false,
  isGameOver = false,
  hasWon = false,
  sequenceProtected = false,
  arrivalActive = false,
  active = false,
  battery = 0,
} = {}) {
  if (
    isDisposed ||
    !initialized ||
    paused ||
    isGameOver ||
    hasWon ||
    sequenceProtected ||
    arrivalActive
  ) {
    return false;
  }
  if (!active && battery <= 0) {
    return false;
  }
  return true;
}

export function resolveFlashlightActiveState({
  requested = false,
  isGameOver = false,
  hasWon = false,
  battery = 0,
} = {}) {
  return Boolean(requested) && !isGameOver && !hasWon && battery > 0;
}

export function applyBatteryValue({
  currentBattery = 0,
  maxBattery = 100,
  nextBattery,
  active = false,
} = {}) {
  const raw = Number(nextBattery);
  const clamped = Number.isFinite(raw)
    ? clampBattery(raw, maxBattery)
    : currentBattery;
  let nextActive = Boolean(active);
  let depleted = false;
  if (clamped <= 0 && nextActive) {
    nextActive = false;
    depleted = true;
  }
  return {
    battery: clamped,
    active: nextActive,
    depleted,
  };
}
