import { getNextLevel, normalizeLevel } from '../mechanics/levelProgression';

export const ELEVATOR_TRANSITION_PHASES = Object.freeze({
  IDLE: 'idle',
  CLOSING_DOORS: 'closing_doors',
  TRAVELING: 'traveling',
  OPENING_DOORS: 'opening_doors',
});

export const DEFAULT_ELEVATOR_TRANSITION_CONFIG = Object.freeze({
  doorsCloseDurationMs: 520,
  travelMinDurationMs: 680,
  doorsOpenDurationMs: 560,
  maxTravelTimeoutMs: 4500,
  reducedMotionCloseMs: 160,
  reducedMotionTravelMs: 200,
  reducedMotionOpenMs: 160,
});

function clamp01(value) {
  if (!Number.isFinite(value)) return 0;
  return value < 0 ? 0 : value > 1 ? 1 : value;
}

/**
 * Smooth cubic ease-in-out curve for metallic bi-parting elevator doors.
 */
export function easeElevatorDoorProgress(t) {
  const u = clamp01(t);
  return u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2;
}

/**
 * Resolves effective durations for the inter-level elevator transition,
 * honoring reduced-motion accessibility preferences and optional overrides.
 */
export function resolveElevatorTransitionTimings(
  config = null,
  reducedMotion = false
) {
  const merged = {
    ...DEFAULT_ELEVATOR_TRANSITION_CONFIG,
    ...(config && typeof config === 'object' ? config : {}),
  };

  const doorsCloseDurationMs = Math.max(
    16,
    Number(
      reducedMotion ? merged.reducedMotionCloseMs : merged.doorsCloseDurationMs
    ) || DEFAULT_ELEVATOR_TRANSITION_CONFIG.doorsCloseDurationMs
  );
  const travelMinDurationMs = Math.max(
    16,
    Number(
      reducedMotion ? merged.reducedMotionTravelMs : merged.travelMinDurationMs
    ) || DEFAULT_ELEVATOR_TRANSITION_CONFIG.travelMinDurationMs
  );
  const doorsOpenDurationMs = Math.max(
    16,
    Number(
      reducedMotion ? merged.reducedMotionOpenMs : merged.doorsOpenDurationMs
    ) || DEFAULT_ELEVATOR_TRANSITION_CONFIG.doorsOpenDurationMs
  );
  const maxTravelTimeoutMs = Math.max(
    travelMinDurationMs + 100,
    Number(merged.maxTravelTimeoutMs) ||
      DEFAULT_ELEVATOR_TRANSITION_CONFIG.maxTravelTimeoutMs
  );

  return {
    doorsCloseDurationMs,
    travelMinDurationMs,
    doorsOpenDurationMs,
    maxTravelTimeoutMs,
  };
}

export function createIdleElevatorTransitionState() {
  return {
    active: false,
    phase: ELEVATOR_TRANSITION_PHASES.IDLE,
    transitionId: 0,
    sourceRunId: null,
    fromLevel: 1,
    toLevel: 2,
    doorProgress: 0,
    travelProgress: 0,
    mazeCommitted: false,
    sceneReady: false,
    error: null,
  };
}

/**
 * Starts a new inter-level elevator transition if none is currently active.
 * Returns the unchanged state if a transition is already running.
 */
export function beginElevatorTransitionState(
  prevState,
  { fromLevel, toLevel, sourceRunId = null, transitionId } = {}
) {
  if (prevState?.active) {
    return prevState;
  }

  const resolvedFrom = normalizeLevel(fromLevel ?? 1);
  const resolvedTo = normalizeLevel(toLevel ?? getNextLevel(resolvedFrom));
  const nextId = Number.isInteger(transitionId)
    ? transitionId
    : (Number(prevState?.transitionId) || 0) + 1;

  return {
    active: true,
    phase: ELEVATOR_TRANSITION_PHASES.CLOSING_DOORS,
    transitionId: nextId,
    sourceRunId,
    fromLevel: resolvedFrom,
    toLevel: resolvedTo,
    doorProgress: 0,
    travelProgress: 0,
    mazeCommitted: false,
    sceneReady: false,
    error: null,
  };
}

export function updateElevatorDoorProgress(state, doorProgress) {
  if (!state?.active) return state;
  const clamped = clamp01(doorProgress);
  if (Math.abs(clamped - (state.doorProgress ?? 0)) < 1e-4) {
    return state;
  }
  return {
    ...state,
    doorProgress: clamped,
  };
}

export function updateElevatorTravelProgress(state, travelProgress) {
  if (!state?.active || state.phase !== ELEVATOR_TRANSITION_PHASES.TRAVELING) {
    return state;
  }
  const clamped = clamp01(travelProgress);
  if (Math.abs(clamped - (state.travelProgress ?? 0)) < 1e-4) {
    return state;
  }
  return {
    ...state,
    travelProgress: clamped,
  };
}

export function advanceElevatorTransitionToTraveling(state) {
  if (!state?.active || state.phase !== ELEVATOR_TRANSITION_PHASES.CLOSING_DOORS) {
    return state;
  }
  return {
    ...state,
    phase: ELEVATOR_TRANSITION_PHASES.TRAVELING,
    doorProgress: 1,
    travelProgress: 0,
  };
}

export function markElevatorTransitionMazeCommitted(state) {
  if (
    !state?.active ||
    state.phase !== ELEVATOR_TRANSITION_PHASES.TRAVELING ||
    state.mazeCommitted
  ) {
    return state;
  }
  return {
    ...state,
    mazeCommitted: true,
  };
}

export function markElevatorTransitionSceneReady(state) {
  if (
    !state?.active ||
    state.phase !== ELEVATOR_TRANSITION_PHASES.TRAVELING ||
    state.sceneReady
  ) {
    return state;
  }
  return {
    ...state,
    sceneReady: true,
  };
}

export function advanceElevatorTransitionToOpening(
  state,
  { force = false } = {}
) {
  if (!state?.active || state.phase !== ELEVATOR_TRANSITION_PHASES.TRAVELING) {
    return state;
  }
  if (!force && (!state.mazeCommitted || !state.sceneReady)) {
    return state;
  }
  return {
    ...state,
    phase: ELEVATOR_TRANSITION_PHASES.OPENING_DOORS,
    doorProgress: 1,
    travelProgress: 1,
  };
}

export function finishElevatorTransitionState(state) {
  if (!state?.active) return state;
  return {
    ...createIdleElevatorTransitionState(),
    transitionId: state.transitionId,
    fromLevel: state.fromLevel,
    toLevel: state.toLevel,
  };
}

export const DEFAULT_ELEVATOR_READINESS_GRACE_MS = 3000;

export const ELEVATOR_READINESS_TIMEOUT_ACTIONS = Object.freeze({
  OPEN: 'open',
  WAIT_GRACE: 'wait_grace',
  RECOVER_CANCEL: 'recover_cancel',
});

/**
 * Resolves the bounded grace duration to keep the elevator sealed while
 * awaiting scene readiness after a maze commit has already succeeded.
 */
export function resolveElevatorReadinessGraceMs(config = null) {
  const raw =
    config && typeof config === 'object'
      ? config.readinessGraceTimeoutMs
      : undefined;
  const numeric = Number(raw);
  if (!Number.isFinite(numeric) || numeric <= 0) {
    return DEFAULT_ELEVATOR_READINESS_GRACE_MS;
  }
  return Math.max(100, numeric);
}

/**
 * Deterministically evaluates what the elevator transition should do when a
 * travel timeout fires without ever forcing doors open on an unready scene.
 */
export function resolveElevatorTravelTimeoutOutcome(
  state,
  { stage = 'initial', transitionId } = {}
) {
  if (!state?.active || state.phase !== ELEVATOR_TRANSITION_PHASES.TRAVELING) {
    return null;
  }
  if (transitionId !== undefined && state.transitionId !== transitionId) {
    return null;
  }
  if (state.mazeCommitted && state.sceneReady) {
    return {
      action: ELEVATOR_READINESS_TIMEOUT_ACTIONS.OPEN,
      reason: 'ready',
      error: null,
    };
  }
  if (state.mazeCommitted && !state.sceneReady) {
    if (stage === 'initial') {
      return {
        action: ELEVATOR_READINESS_TIMEOUT_ACTIONS.WAIT_GRACE,
        reason: 'scene_not_ready',
        error: null,
      };
    }
    return {
      action: ELEVATOR_READINESS_TIMEOUT_ACTIONS.RECOVER_CANCEL,
      reason: 'scene_readiness_timeout',
      error: 'Elevator transition timed out waiting for scene readiness',
    };
  }
  return {
    action: ELEVATOR_READINESS_TIMEOUT_ACTIONS.RECOVER_CANCEL,
    reason: 'maze_load_timeout',
    error: 'Elevator transition timed out before maze load',
  };
}

export function cancelElevatorTransitionState(state, error = null) {
  const prevId = Number(state?.transitionId) || 0;
  return {
    ...createIdleElevatorTransitionState(),
    transitionId: prevId,
    error: error ? String(error?.message || error) : null,
  };
}

export const ELEVATOR_PROGRESS_STOPS = Object.freeze({
  INITIAL: 0.06,
  DOORS_CLOSED: 0.25,
  TRAVEL_TARGET: 0.92,
  COMPLETE: 1,
});

/**
 * Returns the native-driver animation targets and durations for the active
 * elevator transition phase, keeping door and progress-bar timing aligned with
 * the authoritative phase state machine.
 */
export function resolveElevatorOverlayPhasePlan(phase, timings = null) {
  const resolved = resolveElevatorTransitionTimings(timings, false);

  if (phase === ELEVATOR_TRANSITION_PHASES.CLOSING_DOORS) {
    return {
      phase,
      doorFrom: 0,
      doorTo: 1,
      doorDurationMs: resolved.doorsCloseDurationMs,
      progressFrom: ELEVATOR_PROGRESS_STOPS.INITIAL,
      progressTo: ELEVATOR_PROGRESS_STOPS.DOORS_CLOSED,
      progressDurationMs: resolved.doorsCloseDurationMs,
      useDoorEasing: true,
    };
  }

  if (phase === ELEVATOR_TRANSITION_PHASES.TRAVELING) {
    return {
      phase,
      doorFrom: 1,
      doorTo: 1,
      doorDurationMs: 0,
      progressFrom: ELEVATOR_PROGRESS_STOPS.DOORS_CLOSED,
      progressTo: ELEVATOR_PROGRESS_STOPS.TRAVEL_TARGET,
      progressDurationMs: resolved.travelMinDurationMs,
      useDoorEasing: false,
    };
  }

  if (phase === ELEVATOR_TRANSITION_PHASES.OPENING_DOORS) {
    return {
      phase,
      doorFrom: 1,
      doorTo: 0,
      doorDurationMs: resolved.doorsOpenDurationMs,
      // Continue smoothly from the current animated travel bar position to 1.0.
      progressFrom: null,
      progressTo: ELEVATOR_PROGRESS_STOPS.COMPLETE,
      progressDurationMs: Math.min(
        140,
        Math.max(16, Math.round(resolved.doorsOpenDurationMs * 0.35))
      ),
      useDoorEasing: true,
    };
  }

  return null;
}

/**
 * Computes clamped door, seam glow, panel opacity, and left-anchored progress
 * bar transform values for a single transition frame.
 */
export function computeElevatorVisualFrame({
  phase = ELEVATOR_TRANSITION_PHASES.IDLE,
  doorProgress = 0,
  progressValue = ELEVATOR_PROGRESS_STOPS.INITIAL,
  halfWidth = 360,
  progressBarWidth = 180,
} = {}) {
  const safeHalfWidth = Number.isFinite(halfWidth) && halfWidth > 0 ? halfWidth : 0;
  const safeBarWidth =
    Number.isFinite(progressBarWidth) && progressBarWidth > 0 ? progressBarWidth : 0;
  const clampedDoor = clamp01(doorProgress);
  const clampedProgress = clamp01(progressValue);
  const isTraveling = phase === ELEVATOR_TRANSITION_PHASES.TRAVELING;
  const isClosing = phase === ELEVATOR_TRANSITION_PHASES.CLOSING_DOORS;
  const isOpening = phase === ELEVATOR_TRANSITION_PHASES.OPENING_DOORS;

  const effectiveDoor = isTraveling ? 1 : clampedDoor;
  const slideOffsetPx = (1 - effectiveDoor) * safeHalfWidth;
  const seamOpacity =
    effectiveDoor >= 1
      ? 1
      : effectiveDoor > 0.88
        ? clamp01((effectiveDoor - 0.88) / 0.12)
        : 0;
  const panelOpacity = isTraveling
    ? 1
    : isClosing
      ? effectiveDoor >= 1
        ? 1
        : effectiveDoor > 0.55
          ? clamp01((effectiveDoor - 0.55) / 0.45)
          : 0
      : isOpening
        ? effectiveDoor >= 1
          ? 1
          : effectiveDoor > 0.35
            ? clamp01((effectiveDoor - 0.35) / 0.65)
            : 0
        : 0;

  return {
    doorProgress: effectiveDoor,
    leftTranslateX: -slideOffsetPx,
    rightTranslateX: slideOffsetPx,
    seamOpacity,
    panelOpacity,
    progressFillScale: clampedProgress,
    progressTranslateX: -((1 - clampedProgress) * safeBarWidth) / 2,
  };
}

