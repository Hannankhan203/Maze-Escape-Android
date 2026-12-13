/**
 * Drift-free gameplay run timer for THE ABYSS (Android / Expo).
 *
 * Ported from reference/web-pause-screen/source/src/game/mechanics/runTimer.js.
 * Uses high-resolution monotonic timestamps where available and tracks
 * accumulated elapsed milliseconds across pause/resume cycles and cloud save
 * restoration without losing sub-second precision.
 */

function defaultNow() {
  if (
    typeof performance !== 'undefined' &&
    typeof performance.now === 'function'
  ) {
    return performance.now();
  }
  return Date.now();
}

/**
 * Formats an elapsed duration in milliseconds as MM:SS (or H:MM:SS above 1 hour).
 *
 * @param {number} elapsedMs
 * @returns {string}
 */
export function formatElapsedTime(elapsedMs) {
  const safeMs =
    Number.isFinite(elapsedMs) && elapsedMs > 0 ? Math.floor(elapsedMs) : 0;
  const totalSeconds = Math.floor(safeMs / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  const paddedSeconds = String(seconds).padStart(2, '0');
  if (hours > 0) {
    const paddedMinutes = String(minutes).padStart(2, '0');
    return `${hours}:${paddedMinutes}:${paddedSeconds}`;
  }

  return `${String(minutes).padStart(2, '0')}:${paddedSeconds}`;
}

/**
 * Creates a drift-free stopwatch controller supporting start, pause, resume,
 * setElapsed, and reset.
 *
 * @param {() => number} [nowFn]
 */
export function createRunTimer(nowFn = defaultNow) {
  let accumulatedMs = 0;
  let startedAt = null;
  let running = false;

  const getElapsedMs = () => {
    if (!running || startedAt === null) {
      return Math.max(0, Math.round(accumulatedMs));
    }
    const delta = Math.max(0, nowFn() - startedAt);
    return Math.max(0, Math.round(accumulatedMs + delta));
  };

  return {
    start() {
      if (running) return;
      startedAt = nowFn();
      running = true;
    },

    pause() {
      if (!running) return;
      if (startedAt !== null) {
        accumulatedMs += Math.max(0, nowFn() - startedAt);
      }
      startedAt = null;
      running = false;
    },

    resume() {
      if (running) return;
      startedAt = nowFn();
      running = true;
    },

    reset(initialMs = 0) {
      const safeInitial =
        Number.isFinite(initialMs) && initialMs > 0 ? Math.round(initialMs) : 0;
      accumulatedMs = safeInitial;
      startedAt = null;
      running = false;
    },

    setElapsed(initialMs = 0) {
      const safeInitial =
        Number.isFinite(initialMs) && initialMs > 0 ? Math.round(initialMs) : 0;
      accumulatedMs = safeInitial;
      startedAt = running ? nowFn() : null;
    },

    isRunning() {
      return running;
    },

    getElapsedMs,
  };
}
