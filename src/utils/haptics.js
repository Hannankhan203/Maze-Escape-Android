/**
 * Safe haptic feedback helpers for collectible pickups, keycards, gate unlock,
 * manual ability activations, and rejected interactions on Android & iOS via
 * React Native's built-in `Vibration` API (no extra native packages required).
 *
 * Gracefully degrades to a no-op on web or devices without vibration support.
 */

import { Platform, Vibration } from 'react-native';

function isHapticsSupported(enabled = true) {
  if (!enabled) return false;
  if (Platform.OS !== 'android' && Platform.OS !== 'ios') return false;
  return typeof Vibration?.vibrate === 'function';
}

function safeVibrate(pattern) {
  try {
    Vibration.vibrate(pattern);
  } catch {
    // Ignore haptic / permission failures cleanly.
  }
}

export function triggerPickupHaptic(enabled = true) {
  if (!isHapticsSupported(enabled)) return;
  safeVibrate(18);
}

export function triggerKeycardHaptic(enabled = true) {
  if (!isHapticsSupported(enabled)) return;
  safeVibrate(32);
}

export function triggerGateUnlockHaptic(enabled = true) {
  if (!isHapticsSupported(enabled)) return;
  safeVibrate([0, 28, 45, 55]);
}

export function triggerAbilityHaptic(enabled = true) {
  if (!isHapticsSupported(enabled)) return;
  safeVibrate(28);
}

export function triggerRejectedHaptic(enabled = true) {
  if (!isHapticsSupported(enabled)) return;
  safeVibrate([0, 22, 35, 22]);
}

export function triggerFurnitureImpactHaptic(enabled = true) {
  if (!isHapticsSupported(enabled)) return;
  safeVibrate(14);
}

