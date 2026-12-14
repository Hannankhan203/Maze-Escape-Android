/**
 * Safe haptic feedback helpers for collectible pickups, keycards, gate unlock,
 * and manual consumable activations on Android & iOS via `expo-haptics`.
 *
 * Gracefully degrades to a no-op on web or devices without haptic engines.
 */

import { Platform } from 'react-native';
import * as Haptics from 'expo-haptics';

function isHapticsSupported(enabled = true) {
  if (!enabled) return false;
  return Platform.OS === 'android' || Platform.OS === 'ios';
}

export function triggerPickupHaptic(enabled = true) {
  if (!isHapticsSupported(enabled)) return;
  try {
    Haptics.impactAsync?.(Haptics.ImpactFeedbackStyle.Light)?.catch?.(() => {});
  } catch {
    // Ignore haptic failures.
  }
}

export function triggerKeycardHaptic(enabled = true) {
  if (!isHapticsSupported(enabled)) return;
  try {
    Haptics.impactAsync?.(Haptics.ImpactFeedbackStyle.Medium)?.catch?.(() => {});
  } catch {
    // Ignore haptic failures.
  }
}

export function triggerGateUnlockHaptic(enabled = true) {
  if (!isHapticsSupported(enabled)) return;
  try {
    Haptics.notificationAsync?.(
      Haptics.NotificationFeedbackType.Success
    )?.catch?.(() => {});
  } catch {
    // Ignore haptic failures.
  }
}

export function triggerAbilityHaptic(enabled = true) {
  if (!isHapticsSupported(enabled)) return;
  try {
    Haptics.impactAsync?.(Haptics.ImpactFeedbackStyle.Medium)?.catch?.(() => {});
  } catch {
    // Ignore haptic failures.
  }
}

export function triggerRejectedHaptic(enabled = true) {
  if (!isHapticsSupported(enabled)) return;
  try {
    Haptics.notificationAsync?.(
      Haptics.NotificationFeedbackType.Warning
    )?.catch?.(() => {});
  } catch {
    // Ignore haptic failures.
  }
}
