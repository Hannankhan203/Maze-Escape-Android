/**
 * Pure frame-delta clamping and requestAnimationFrame scheduling helpers
 * extracted from NativeSceneSession.
 */
export function computeClampedFrameDelta(
  lastFrameTimeMs,
  nowMs,
  maxDeltaSec = 0.05
) {
  const safeNow =
    typeof nowMs === 'number' && Number.isFinite(nowMs) ? nowMs : 0;
  const rawDt =
    lastFrameTimeMs !== null && lastFrameTimeMs !== undefined
      ? (safeNow - lastFrameTimeMs) / 1000
      : 0;
  const dt = rawDt > 0 ? Math.min(rawDt, maxDeltaSec) : 0;
  return {
    dt,
    nextLastFrameTimeMs: safeNow,
  };
}

export function scheduleAnimationFrameHandle({
  currentRafId = null,
  isDisposed = false,
  running = false,
  paused = false,
  callback,
  requestFrameFn = typeof requestAnimationFrame === 'function'
    ? requestAnimationFrame
    : null,
} = {}) {
  if (
    isDisposed ||
    !running ||
    paused ||
    currentRafId !== null ||
    typeof callback !== 'function' ||
    typeof requestFrameFn !== 'function'
  ) {
    return currentRafId;
  }
  return requestFrameFn(callback);
}

export function cancelAnimationFrameHandle({
  currentRafId = null,
  cancelFrameFn = typeof cancelAnimationFrame === 'function'
    ? cancelAnimationFrame
    : null,
} = {}) {
  if (currentRafId !== null && typeof cancelFrameFn === 'function') {
    cancelFrameFn(currentRafId);
  }
  return null;
}
