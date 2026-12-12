/**
 * Native Developer Sandbox convenience gate for THE ABYSS (Android).
 *
 * Translated from reference/web-start-screen/src/game/sandbox/sandboxAccess.js
 * without browser-only APIs (no window, URLSearchParams, or sessionStorage).
 *
 * Note: EXPO_PUBLIC_DEV_ACCESS_CODE is bundled into the client app at build
 * time. This hidden developer gate controls local UI visibility only and is
 * not a cryptographic or server-side security boundary.
 */

export const DEFAULT_DEV_ACCESS_CODE = 'dev escape';
const MAX_DEV_ACCESS_CODE_LENGTH = 128;

let developerUnlockedSession = false;

function constantTimeStringEquals(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') {
    return false;
  }
  const lenA = a.length;
  const lenB = b.length;
  const maxLen = Math.max(lenA, lenB);
  let diff = lenA ^ lenB;
  for (let i = 0; i < maxLen; i += 1) {
    const codeA = i < lenA ? a.charCodeAt(i) : 0;
    const codeB = i < lenB ? b.charCodeAt(i) : 0;
    diff |= codeA ^ codeB;
  }
  return diff === 0;
}

function resolveExpectedCode(configuredOverride) {
  const rawConfigured =
    typeof configuredOverride === 'string'
      ? configuredOverride
      : typeof process !== 'undefined' &&
          process.env &&
          typeof process.env.EXPO_PUBLIC_DEV_ACCESS_CODE === 'string'
        ? process.env.EXPO_PUBLIC_DEV_ACCESS_CODE
        : '';

  const trimmedConfigured = rawConfigured.trim();
  if (
    trimmedConfigured.length > 0 &&
    trimmedConfigured.length <= MAX_DEV_ACCESS_CODE_LENGTH
  ) {
    return trimmedConfigured;
  }

  return DEFAULT_DEV_ACCESS_CODE;
}

/**
 * Validates the entered developer access code using the original web version's
 * trimming, length cap, and exact case-sensitive constant-time comparison.
 *
 * Reads EXPO_PUBLIC_DEV_ACCESS_CODE when configured and falls back to the
 * original default code otherwise. Never logs or exposes the expected code.
 */
export function authenticateDeveloperCode(inputCode, configuredOverride) {
  if (typeof inputCode !== 'string') {
    return false;
  }

  const normalized = inputCode.trim();
  if (!normalized || normalized.length > MAX_DEV_ACCESS_CODE_LENGTH) {
    return false;
  }

  const expectedCode = resolveExpectedCode(configuredOverride);
  if (constantTimeStringEquals(normalized, expectedCode)) {
    developerUnlockedSession = true;
    return true;
  }

  return false;
}

/**
 * Returns whether Developer Sandbox access has been unlocked in the current
 * in-memory app session.
 */
export function isDeveloperUnlockedSession() {
  return developerUnlockedSession;
}

/**
 * Resets the in-memory developer unlock state.
 */
export function lockDeveloperAccess() {
  developerUnlockedSession = false;
}
