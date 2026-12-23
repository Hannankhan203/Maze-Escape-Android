import fs from 'fs';
import path from 'path';
import {
  DEFAULT_ELEVATOR_READINESS_GRACE_MS,
  DEFAULT_ELEVATOR_TRANSITION_CONFIG,
  ELEVATOR_PROGRESS_STOPS,
  ELEVATOR_READINESS_TIMEOUT_ACTIONS,
  ELEVATOR_TRANSITION_PHASES,
  advanceElevatorTransitionToOpening,
  advanceElevatorTransitionToTraveling,
  beginElevatorTransitionState,
  cancelElevatorTransitionState,
  computeElevatorVisualFrame,
  createIdleElevatorTransitionState,
  easeElevatorDoorProgress,
  finishElevatorTransitionState,
  markElevatorTransitionMazeCommitted,
  markElevatorTransitionSceneReady,
  resolveElevatorOverlayPhasePlan,
  resolveElevatorReadinessGraceMs,
  resolveElevatorTransitionTimings,
  resolveElevatorTravelTimeoutOutcome,
  updateElevatorDoorProgress,
  updateElevatorTravelProgress,
} from '../../src/game/engine/elevatorLevelTransition';

describe('easeElevatorDoorProgress', () => {
  it('clamps non-finite and out-of-range inputs cleanly', () => {
    expect(easeElevatorDoorProgress(-0.5)).toBe(0);
    expect(easeElevatorDoorProgress(0)).toBe(0);
    expect(easeElevatorDoorProgress(1)).toBe(1);
    expect(easeElevatorDoorProgress(1.8)).toBe(1);
    expect(easeElevatorDoorProgress(NaN)).toBe(0);
    expect(easeElevatorDoorProgress(Infinity)).toBe(0);
  });

  it('produces a monotonic symmetric cubic ease-in-out curve', () => {
    const atQuarter = easeElevatorDoorProgress(0.25);
    const atHalf = easeElevatorDoorProgress(0.5);
    const atThreeQuarter = easeElevatorDoorProgress(0.75);

    expect(atQuarter).toBeCloseTo(0.0625, 6);
    expect(atHalf).toBeCloseTo(0.5, 6);
    expect(atThreeQuarter).toBeCloseTo(0.9375, 6);
    expect(atQuarter).toBeLessThan(atHalf);
    expect(atHalf).toBeLessThan(atThreeQuarter);
  });
});

describe('resolveElevatorTransitionTimings', () => {
  it('returns default durations when no overrides or reducedMotion are passed', () => {
    expect(resolveElevatorTransitionTimings()).toEqual({
      doorsCloseDurationMs: DEFAULT_ELEVATOR_TRANSITION_CONFIG.doorsCloseDurationMs,
      travelMinDurationMs: DEFAULT_ELEVATOR_TRANSITION_CONFIG.travelMinDurationMs,
      doorsOpenDurationMs: DEFAULT_ELEVATOR_TRANSITION_CONFIG.doorsOpenDurationMs,
      maxTravelTimeoutMs: DEFAULT_ELEVATOR_TRANSITION_CONFIG.maxTravelTimeoutMs,
    });
  });

  it('uses reduced-motion durations when reducedMotion is enabled', () => {
    expect(resolveElevatorTransitionTimings(null, true)).toEqual({
      doorsCloseDurationMs: DEFAULT_ELEVATOR_TRANSITION_CONFIG.reducedMotionCloseMs,
      travelMinDurationMs: DEFAULT_ELEVATOR_TRANSITION_CONFIG.reducedMotionTravelMs,
      doorsOpenDurationMs: DEFAULT_ELEVATOR_TRANSITION_CONFIG.reducedMotionOpenMs,
      maxTravelTimeoutMs: DEFAULT_ELEVATOR_TRANSITION_CONFIG.maxTravelTimeoutMs,
    });
  });

  it('enforces minimum duration floor of 16ms and maxTravelTimeoutMs >= travelMinDurationMs + 100', () => {
    const timings = resolveElevatorTransitionTimings(
      {
        doorsCloseDurationMs: 4,
        travelMinDurationMs: 5000,
        doorsOpenDurationMs: -10,
        maxTravelTimeoutMs: 100,
      },
      false
    );

    expect(timings.doorsCloseDurationMs).toBe(16);
    expect(timings.doorsOpenDurationMs).toBe(16);
    expect(timings.travelMinDurationMs).toBe(5000);
    expect(timings.maxTravelTimeoutMs).toBe(5100);
  });

  it('falls back to defaults when override values are zero or non-numeric', () => {
    const timings = resolveElevatorTransitionTimings(
      {
        doorsCloseDurationMs: 0,
        travelMinDurationMs: 'invalid',
        doorsOpenDurationMs: NaN,
        maxTravelTimeoutMs: null,
      },
      false
    );

    expect(timings).toEqual({
      doorsCloseDurationMs: DEFAULT_ELEVATOR_TRANSITION_CONFIG.doorsCloseDurationMs,
      travelMinDurationMs: DEFAULT_ELEVATOR_TRANSITION_CONFIG.travelMinDurationMs,
      doorsOpenDurationMs: DEFAULT_ELEVATOR_TRANSITION_CONFIG.doorsOpenDurationMs,
      maxTravelTimeoutMs: DEFAULT_ELEVATOR_TRANSITION_CONFIG.maxTravelTimeoutMs,
    });
  });
});

describe('elevatorLevelTransition state machine lifecycle', () => {
  it('creates a clean idle initial state', () => {
    expect(createIdleElevatorTransitionState()).toEqual({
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
    });
  });

  it('executes a full transition lifecycle cleanly from idle to completion', () => {
    const idle = createIdleElevatorTransitionState();
    const closing = beginElevatorTransitionState(idle, {
      fromLevel: 3,
      sourceRunId: 7,
    });

    expect(closing).toEqual({
      active: true,
      phase: ELEVATOR_TRANSITION_PHASES.CLOSING_DOORS,
      transitionId: 1,
      sourceRunId: 7,
      fromLevel: 3,
      toLevel: 4,
      doorProgress: 0,
      travelProgress: 0,
      mazeCommitted: false,
      sceneReady: false,
      error: null,
    });

    const closingMid = updateElevatorDoorProgress(closing, 0.45);
    expect(closingMid.doorProgress).toBeCloseTo(0.45, 6);

    const traveling = advanceElevatorTransitionToTraveling(closingMid);
    expect(traveling.phase).toBe(ELEVATOR_TRANSITION_PHASES.TRAVELING);
    expect(traveling.doorProgress).toBe(1);
    expect(traveling.travelProgress).toBe(0);

    const travelingMid = updateElevatorTravelProgress(traveling, 0.62);
    expect(travelingMid.travelProgress).toBeCloseTo(0.62, 6);

    // Must not open before both mazeCommitted and sceneReady are true
    expect(advanceElevatorTransitionToOpening(travelingMid)).toBe(travelingMid);

    const committed = markElevatorTransitionMazeCommitted(travelingMid);
    expect(committed.mazeCommitted).toBe(true);
    expect(advanceElevatorTransitionToOpening(committed)).toBe(committed);

    const ready = markElevatorTransitionSceneReady(committed);
    expect(ready.sceneReady).toBe(true);

    const opening = advanceElevatorTransitionToOpening(ready);
    expect(opening.phase).toBe(ELEVATOR_TRANSITION_PHASES.OPENING_DOORS);
    expect(opening.doorProgress).toBe(1);
    expect(opening.travelProgress).toBe(1);

    const openingMid = updateElevatorDoorProgress(opening, 0.25);
    expect(openingMid.doorProgress).toBeCloseTo(0.25, 6);

    const finished = finishElevatorTransitionState(openingMid);
    expect(finished).toEqual({
      active: false,
      phase: ELEVATOR_TRANSITION_PHASES.IDLE,
      transitionId: 1,
      sourceRunId: null,
      fromLevel: 3,
      toLevel: 4,
      doorProgress: 0,
      travelProgress: 0,
      mazeCommitted: false,
      sceneReady: false,
      error: null,
    });
  });

  it('ignores begin requests when a transition is already active and supports explicit transitionId when idle', () => {
    const active = beginElevatorTransitionState(createIdleElevatorTransitionState(), {
      fromLevel: 1,
      toLevel: 2,
      transitionId: 42,
    });

    expect(active.transitionId).toBe(42);
    expect(
      beginElevatorTransitionState(active, {
        fromLevel: 2,
        toLevel: 3,
        transitionId: 99,
      })
    ).toBe(active);
  });

  it('normalizes invalid fromLevel and toLevel values during begin', () => {
    const started = beginElevatorTransitionState(createIdleElevatorTransitionState(), {
      fromLevel: 0,
      toLevel: -5,
    });
    expect(started.fromLevel).toBe(1);
    expect(started.toLevel).toBe(1);

    const defaultedTo = beginElevatorTransitionState(
      createIdleElevatorTransitionState(),
      { fromLevel: 2.9 }
    );
    expect(defaultedTo.fromLevel).toBe(2);
    expect(defaultedTo.toLevel).toBe(3);
  });

  it('supports force-opening during TRAVELING even when readiness flags are incomplete', () => {
    const traveling = advanceElevatorTransitionToTraveling(
      beginElevatorTransitionState(createIdleElevatorTransitionState(), {
        fromLevel: 1,
      })
    );

    const forced = advanceElevatorTransitionToOpening(traveling, { force: true });
    expect(forced.phase).toBe(ELEVATOR_TRANSITION_PHASES.OPENING_DOORS);
    expect(forced.doorProgress).toBe(1);
    expect(forced.travelProgress).toBe(1);
  });

  it('prevents stale state retention on cancellation and captures error messages', () => {
    const ready = markElevatorTransitionSceneReady(
      markElevatorTransitionMazeCommitted(
        advanceElevatorTransitionToTraveling(
          beginElevatorTransitionState(createIdleElevatorTransitionState(), {
            fromLevel: 4,
            sourceRunId: 12,
            transitionId: 5,
          })
        )
      )
    );

    const cancelled = cancelElevatorTransitionState(ready, new Error('maze load failed'));
    expect(cancelled).toEqual({
      active: false,
      phase: ELEVATOR_TRANSITION_PHASES.IDLE,
      transitionId: 5,
      sourceRunId: null,
      fromLevel: 1,
      toLevel: 2,
      doorProgress: 0,
      travelProgress: 0,
      mazeCommitted: false,
      sceneReady: false,
      error: 'maze load failed',
    });

    const cancelledString = cancelElevatorTransitionState(ready, 'timeout');
    expect(cancelledString.error).toBe('timeout');

    const cancelledClean = cancelElevatorTransitionState(ready);
    expect(cancelledClean.error).toBeNull();
  });

  it('guards against finishing an already idle state', () => {
    const idle = createIdleElevatorTransitionState();
    expect(finishElevatorTransitionState(idle)).toBe(idle);
  });
});

describe('progress updates and invalid transition guards', () => {
  it('supports progressive door updates during closing and opening and clamps bounds', () => {
    let state = beginElevatorTransitionState(createIdleElevatorTransitionState(), {
      fromLevel: 1,
    });

    state = updateElevatorDoorProgress(state, 0.2);
    expect(state.doorProgress).toBe(0.2);
    state = updateElevatorDoorProgress(state, 0.75);
    expect(state.doorProgress).toBe(0.75);
    state = updateElevatorDoorProgress(state, 1.5);
    expect(state.doorProgress).toBe(1);
    state = updateElevatorDoorProgress(state, -0.25);
    expect(state.doorProgress).toBe(0);
    state = updateElevatorDoorProgress(state, NaN);
    expect(state.doorProgress).toBe(0);
  });

  it('deduplicates door and travel progress updates smaller than 1e-4', () => {
    const closing = updateElevatorDoorProgress(
      beginElevatorTransitionState(createIdleElevatorTransitionState(), {
        fromLevel: 1,
      }),
      0.5
    );
    expect(updateElevatorDoorProgress(closing, 0.50005)).toBe(closing);
    expect(updateElevatorDoorProgress(closing, 0.5002).doorProgress).toBeCloseTo(
      0.5002,
      6
    );

    const traveling = updateElevatorTravelProgress(
      advanceElevatorTransitionToTraveling(closing),
      0.3
    );
    expect(updateElevatorTravelProgress(traveling, 0.30005)).toBe(traveling);
    expect(updateElevatorTravelProgress(traveling, 0.3002).travelProgress).toBeCloseTo(
      0.3002,
      6
    );
  });

  it('clamps travel progress to [0, 1] and ignores updates outside TRAVELING phase', () => {
    const idle = createIdleElevatorTransitionState();
    expect(updateElevatorDoorProgress(idle, 0.5)).toBe(idle);
    expect(updateElevatorTravelProgress(idle, 0.5)).toBe(idle);

    const closing = beginElevatorTransitionState(idle, { fromLevel: 1 });
    expect(updateElevatorTravelProgress(closing, 0.5)).toBe(closing);

    let traveling = advanceElevatorTransitionToTraveling(closing);
    traveling = updateElevatorTravelProgress(traveling, 0.35);
    expect(traveling.travelProgress).toBe(0.35);
    traveling = updateElevatorTravelProgress(traveling, 0.8);
    expect(traveling.travelProgress).toBe(0.8);
    traveling = updateElevatorTravelProgress(traveling, 2);
    expect(traveling.travelProgress).toBe(1);
    traveling = updateElevatorTravelProgress(traveling, -1);
    expect(traveling.travelProgress).toBe(0);

    const opening = advanceElevatorTransitionToOpening(traveling, { force: true });
    expect(updateElevatorTravelProgress(opening, 0.2)).toBe(opening);
  });

  it('ignores out-of-order phase advances and duplicate readiness flags without corrupting state', () => {
    const idle = createIdleElevatorTransitionState();
    expect(advanceElevatorTransitionToTraveling(idle)).toBe(idle);
    expect(markElevatorTransitionMazeCommitted(idle)).toBe(idle);
    expect(markElevatorTransitionSceneReady(idle)).toBe(idle);
    expect(advanceElevatorTransitionToOpening(idle, { force: true })).toBe(idle);

    const closing = beginElevatorTransitionState(idle, { fromLevel: 2 });
    expect(markElevatorTransitionMazeCommitted(closing)).toBe(closing);
    expect(markElevatorTransitionSceneReady(closing)).toBe(closing);
    expect(advanceElevatorTransitionToOpening(closing, { force: true })).toBe(closing);

    const traveling = advanceElevatorTransitionToTraveling(closing);
    expect(advanceElevatorTransitionToTraveling(traveling)).toBe(traveling);

    const committed = markElevatorTransitionMazeCommitted(traveling);
    expect(markElevatorTransitionMazeCommitted(committed)).toBe(committed);

    const ready = markElevatorTransitionSceneReady(committed);
    expect(markElevatorTransitionSceneReady(ready)).toBe(ready);

    const opening = advanceElevatorTransitionToOpening(ready);
    expect(advanceElevatorTransitionToTraveling(opening)).toBe(opening);
    expect(advanceElevatorTransitionToOpening(opening, { force: true })).toBe(opening);
    expect(markElevatorTransitionMazeCommitted(opening)).toBe(opening);
    expect(markElevatorTransitionSceneReady(opening)).toBe(opening);
  });

  it('prevents transitionId mismatch corruption when callers gate state updates by id', () => {
    const first = beginElevatorTransitionState(createIdleElevatorTransitionState(), {
      fromLevel: 1,
      transitionId: 10,
    });
    const finishedFirst = finishElevatorTransitionState(first);
    const second = beginElevatorTransitionState(finishedFirst, {
      fromLevel: 2,
      transitionId: 11,
    });

    expect(second.transitionId).toBe(11);
    expect(second.transitionId).not.toBe(first.transitionId);
    expect(second.fromLevel).toBe(2);
    expect(second.toLevel).toBe(3);
  });
});

describe('elevator overlay animation plan and visual frames', () => {
  it('defines strictly monotonic progress stops within [0, 1]', () => {
    expect(ELEVATOR_PROGRESS_STOPS.INITIAL).toBeGreaterThan(0);
    expect(ELEVATOR_PROGRESS_STOPS.INITIAL).toBeLessThan(
      ELEVATOR_PROGRESS_STOPS.DOORS_CLOSED
    );
    expect(ELEVATOR_PROGRESS_STOPS.DOORS_CLOSED).toBeLessThan(
      ELEVATOR_PROGRESS_STOPS.TRAVEL_TARGET
    );
    expect(ELEVATOR_PROGRESS_STOPS.TRAVEL_TARGET).toBeLessThan(
      ELEVATOR_PROGRESS_STOPS.COMPLETE
    );
    expect(ELEVATOR_PROGRESS_STOPS.COMPLETE).toBe(1);
  });

  it('resolves aligned phase plans for closing, traveling, opening, and null for idle', () => {
    const timings = resolveElevatorTransitionTimings(null, false);

    expect(resolveElevatorOverlayPhasePlan(ELEVATOR_TRANSITION_PHASES.IDLE, timings)).toBeNull();
    expect(resolveElevatorOverlayPhasePlan('unknown', timings)).toBeNull();

    const closing = resolveElevatorOverlayPhasePlan(
      ELEVATOR_TRANSITION_PHASES.CLOSING_DOORS,
      timings
    );
    expect(closing).toEqual({
      phase: ELEVATOR_TRANSITION_PHASES.CLOSING_DOORS,
      doorFrom: 0,
      doorTo: 1,
      doorDurationMs: timings.doorsCloseDurationMs,
      progressFrom: ELEVATOR_PROGRESS_STOPS.INITIAL,
      progressTo: ELEVATOR_PROGRESS_STOPS.DOORS_CLOSED,
      progressDurationMs: timings.doorsCloseDurationMs,
      useDoorEasing: true,
    });

    const traveling = resolveElevatorOverlayPhasePlan(
      ELEVATOR_TRANSITION_PHASES.TRAVELING,
      timings
    );
    expect(traveling).toEqual({
      phase: ELEVATOR_TRANSITION_PHASES.TRAVELING,
      doorFrom: 1,
      doorTo: 1,
      doorDurationMs: 0,
      progressFrom: ELEVATOR_PROGRESS_STOPS.DOORS_CLOSED,
      progressTo: ELEVATOR_PROGRESS_STOPS.TRAVEL_TARGET,
      progressDurationMs: timings.travelMinDurationMs,
      useDoorEasing: false,
    });

    const opening = resolveElevatorOverlayPhasePlan(
      ELEVATOR_TRANSITION_PHASES.OPENING_DOORS,
      timings
    );
    expect(opening.doorFrom).toBe(1);
    expect(opening.doorTo).toBe(0);
    expect(opening.doorDurationMs).toBe(timings.doorsOpenDurationMs);
    expect(opening.progressFrom).toBeNull();
    expect(opening.progressTo).toBe(ELEVATOR_PROGRESS_STOPS.COMPLETE);
    expect(opening.progressDurationMs).toBeGreaterThanOrEqual(16);
    expect(opening.progressDurationMs).toBeLessThanOrEqual(timings.doorsOpenDurationMs);
    expect(opening.useDoorEasing).toBe(true);
  });

  it('scales phase plan durations cleanly under reduced motion', () => {
    const reduced = resolveElevatorTransitionTimings(null, true);
    const closing = resolveElevatorOverlayPhasePlan(
      ELEVATOR_TRANSITION_PHASES.CLOSING_DOORS,
      reduced
    );
    const traveling = resolveElevatorOverlayPhasePlan(
      ELEVATOR_TRANSITION_PHASES.TRAVELING,
      reduced
    );
    const opening = resolveElevatorOverlayPhasePlan(
      ELEVATOR_TRANSITION_PHASES.OPENING_DOORS,
      reduced
    );

    expect(closing.doorDurationMs).toBe(DEFAULT_ELEVATOR_TRANSITION_CONFIG.reducedMotionCloseMs);
    expect(traveling.progressDurationMs).toBe(
      DEFAULT_ELEVATOR_TRANSITION_CONFIG.reducedMotionTravelMs
    );
    expect(opening.doorDurationMs).toBe(DEFAULT_ELEVATOR_TRANSITION_CONFIG.reducedMotionOpenMs);
    expect(opening.progressDurationMs).toBe(
      Math.round(DEFAULT_ELEVATOR_TRANSITION_CONFIG.reducedMotionOpenMs * 0.35)
    );
  });

  it('produces symmetric progressive door slides and continuous seam/panel opacity across closing and opening', () => {
    const halfWidth = 400;
    const samples = [0, 0.25, 0.5, 0.75, 0.9, 1];
    let prevLeft = -Infinity;
    let prevRight = Infinity;

    for (const rawT of samples) {
      const eased = easeElevatorDoorProgress(rawT);
      const frame = computeElevatorVisualFrame({
        phase: ELEVATOR_TRANSITION_PHASES.CLOSING_DOORS,
        doorProgress: eased,
        progressValue:
          ELEVATOR_PROGRESS_STOPS.INITIAL +
          eased * (ELEVATOR_PROGRESS_STOPS.DOORS_CLOSED - ELEVATOR_PROGRESS_STOPS.INITIAL),
        halfWidth,
        progressBarWidth: 180,
      });

      expect(frame.leftTranslateX).toBeCloseTo(-frame.rightTranslateX, 6);
      expect(frame.leftTranslateX).toBeGreaterThanOrEqual(prevLeft);
      expect(frame.rightTranslateX).toBeLessThanOrEqual(prevRight);
      expect(frame.seamOpacity).toBeGreaterThanOrEqual(0);
      expect(frame.seamOpacity).toBeLessThanOrEqual(1);
      expect(frame.panelOpacity).toBeGreaterThanOrEqual(0);
      expect(frame.panelOpacity).toBeLessThanOrEqual(1);

      prevLeft = frame.leftTranslateX;
      prevRight = frame.rightTranslateX;
    }

    const sealed = computeElevatorVisualFrame({
      phase: ELEVATOR_TRANSITION_PHASES.CLOSING_DOORS,
      doorProgress: 1,
      progressValue: ELEVATOR_PROGRESS_STOPS.DOORS_CLOSED,
      halfWidth,
      progressBarWidth: 180,
    });
    expect(sealed.leftTranslateX).toBeCloseTo(0, 6);
    expect(sealed.rightTranslateX).toBeCloseTo(0, 6);
    expect(sealed.seamOpacity).toBe(1);
    expect(sealed.panelOpacity).toBe(1);

    const openEnd = computeElevatorVisualFrame({
      phase: ELEVATOR_TRANSITION_PHASES.OPENING_DOORS,
      doorProgress: 0,
      progressValue: ELEVATOR_PROGRESS_STOPS.COMPLETE,
      halfWidth,
      progressBarWidth: 180,
    });
    expect(openEnd.leftTranslateX).toBe(-halfWidth);
    expect(openEnd.rightTranslateX).toBe(halfWidth);
    expect(openEnd.seamOpacity).toBe(0);
    expect(openEnd.panelOpacity).toBe(0);
    expect(openEnd.progressFillScale).toBe(1);
    expect(openEnd.progressTranslateX).toBeCloseTo(0, 6);
  });

  it('keeps doors sealed during TRAVELING and anchors progress bar scaling to the left edge', () => {
    const barWidth = 180;
    const progressSamples = [0.06, 0.25, 0.45, 0.72, 0.92, 1];

    for (const value of progressSamples) {
      const frame = computeElevatorVisualFrame({
        phase: ELEVATOR_TRANSITION_PHASES.TRAVELING,
        doorProgress: 0.2,
        progressValue: value,
        halfWidth: 360,
        progressBarWidth: barWidth,
      });

      expect(frame.doorProgress).toBe(1);
      expect(frame.leftTranslateX).toBeCloseTo(0, 6);
      expect(frame.rightTranslateX).toBeCloseTo(0, 6);
      expect(frame.panelOpacity).toBe(1);
      expect(frame.seamOpacity).toBe(1);

      const center = barWidth / 2 + frame.progressTranslateX;
      const halfScaledWidth = (barWidth * frame.progressFillScale) / 2;
      expect(center - halfScaledWidth).toBeCloseTo(0, 6);
      expect(center + halfScaledWidth).toBeCloseTo(value * barWidth, 6);
    }
  });

  it('clamps out-of-range and non-finite visual frame inputs cleanly', () => {
    const low = computeElevatorVisualFrame({
      phase: ELEVATOR_TRANSITION_PHASES.CLOSING_DOORS,
      doorProgress: -2,
      progressValue: NaN,
      halfWidth: -100,
      progressBarWidth: Infinity,
    });
    expect(low.doorProgress).toBe(0);
    expect(low.progressFillScale).toBe(0);
    expect(low.leftTranslateX).toBeCloseTo(0, 6);
    expect(low.rightTranslateX).toBeCloseTo(0, 6);
    expect(low.progressTranslateX).toBeCloseTo(0, 6);
    expect(low.seamOpacity).toBe(0);
    expect(low.panelOpacity).toBe(0);

    const high = computeElevatorVisualFrame({
      phase: ELEVATOR_TRANSITION_PHASES.OPENING_DOORS,
      doorProgress: 3.5,
      progressValue: 2.2,
      halfWidth: 300,
      progressBarWidth: 160,
    });
    expect(high.doorProgress).toBe(1);
    expect(high.progressFillScale).toBe(1);
    expect(high.leftTranslateX).toBeCloseTo(0, 6);
    expect(high.rightTranslateX).toBeCloseTo(0, 6);
    expect(high.progressTranslateX).toBeCloseTo(0, 6);
    expect(high.seamOpacity).toBe(1);
    expect(high.panelOpacity).toBe(1);
  });

  it('ensures duplicate callbacks across a full transition trigger completion exactly once and restart stays clean', () => {
    let advanceCount = 0;
    let committedTransitionId = 0;
    const commitOnce = (state) => {
      if (committedTransitionId !== state.transitionId) {
        committedTransitionId = state.transitionId;
        advanceCount += 1;
      }
      return markElevatorTransitionMazeCommitted(state);
    };

    let state = beginElevatorTransitionState(createIdleElevatorTransitionState(), {
      fromLevel: 1,
      toLevel: 2,
      sourceRunId: 3,
    });
    expect(state.phase).toBe(ELEVATOR_TRANSITION_PHASES.CLOSING_DOORS);

    state = advanceElevatorTransitionToTraveling(state);
    expect(state.phase).toBe(ELEVATOR_TRANSITION_PHASES.TRAVELING);

    // Simulate repeated commit/ready/open calls
    state = commitOnce(state);
    state = commitOnce(state);
    state = markElevatorTransitionSceneReady(state);
    state = markElevatorTransitionSceneReady(state);
    expect(advanceCount).toBe(1);

    state = advanceElevatorTransitionToOpening(state);
    const secondOpen = advanceElevatorTransitionToOpening(state, { force: true });
    expect(secondOpen).toBe(state);
    expect(state.phase).toBe(ELEVATOR_TRANSITION_PHASES.OPENING_DOORS);

    const finished = finishElevatorTransitionState(state);
    const secondFinish = finishElevatorTransitionState(finished);
    expect(secondFinish).toBe(finished);
    expect(finished.active).toBe(false);
    expect(finished.phase).toBe(ELEVATOR_TRANSITION_PHASES.IDLE);

    // Restart after completion advances cleanly with a new transitionId and clean flags
    const restarted = beginElevatorTransitionState(finished, {
      fromLevel: 2,
      toLevel: 3,
      sourceRunId: 4,
    });
    expect(restarted.active).toBe(true);
    expect(restarted.transitionId).toBe(state.transitionId + 1);
    expect(restarted.phase).toBe(ELEVATOR_TRANSITION_PHASES.CLOSING_DOORS);
    expect(restarted.doorProgress).toBe(0);
    expect(restarted.travelProgress).toBe(0);
    expect(restarted.mazeCommitted).toBe(false);
    expect(restarted.sceneReady).toBe(false);
  });
});

describe('CG-004 elevator scene-readiness timeout and bounded grace recovery', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  function createTravelHarness({ reducedMotion = false, graceMs } = {}) {
    const timings = resolveElevatorTransitionTimings(null, reducedMotion);
    const resolvedGraceMs = resolveElevatorReadinessGraceMs(
      graceMs !== undefined ? { readinessGraceTimeoutMs: graceMs } : null
    );
    const ref = {
      state: createIdleElevatorTransitionState(),
      timers: { phaseTimeoutId: null, safetyTimeoutId: null, graceTimeoutId: null },
      minTravelElapsed: { transitionId: 0, elapsed: false },
      completed: false,
      cancelledError: null,
      openCount: 0,
    };

    const clearTimers = () => {
      if (ref.timers.phaseTimeoutId !== null) {
        clearTimeout(ref.timers.phaseTimeoutId);
        ref.timers.phaseTimeoutId = null;
      }
      if (ref.timers.safetyTimeoutId !== null) {
        clearTimeout(ref.timers.safetyTimeoutId);
        ref.timers.safetyTimeoutId = null;
      }
      if (ref.timers.graceTimeoutId !== null) {
        clearTimeout(ref.timers.graceTimeoutId);
        ref.timers.graceTimeoutId = null;
      }
    };

    const cancel = (error = null) => {
      clearTimers();
      ref.minTravelElapsed = { transitionId: 0, elapsed: false };
      ref.completed = true;
      ref.cancelledError = error ? String(error.message || error) : null;
      ref.state = {
        ...cancelElevatorTransitionState(ref.state, error),
        cancelled: true,
      };
    };

    const startTraveling = ({ fromLevel = 1, toLevel = 2, transitionId } = {}) => {
      clearTimers();
      ref.completed = false;
      ref.cancelledError = null;
      ref.state = advanceElevatorTransitionToTraveling(
        beginElevatorTransitionState(
          { ...ref.state, active: false, phase: ELEVATOR_TRANSITION_PHASES.IDLE },
          { fromLevel, toLevel, transitionId }
        )
      );
      const activeId = ref.state.transitionId;
      ref.minTravelElapsed = { transitionId: activeId, elapsed: false };

      ref.timers.phaseTimeoutId = setTimeout(() => {
        if (ref.completed || ref.state.transitionId !== activeId) return;
        ref.minTravelElapsed = { transitionId: activeId, elapsed: true };
        if (
          ref.state.phase === ELEVATOR_TRANSITION_PHASES.TRAVELING &&
          ref.state.mazeCommitted &&
          ref.state.sceneReady
        ) {
          ref.completed = true;
          clearTimers();
          ref.openCount += 1;
          ref.state = advanceElevatorTransitionToOpening(ref.state);
        }
      }, timings.travelMinDurationMs);

      ref.timers.safetyTimeoutId = setTimeout(() => {
        ref.timers.safetyTimeoutId = null;
        if (ref.completed) return;
        const outcome = resolveElevatorTravelTimeoutOutcome(ref.state, {
          stage: 'initial',
          transitionId: activeId,
        });
        if (!outcome) return;

        if (outcome.action === ELEVATOR_READINESS_TIMEOUT_ACTIONS.OPEN) {
          ref.completed = true;
          ref.minTravelElapsed = { transitionId: activeId, elapsed: true };
          clearTimers();
          ref.openCount += 1;
          ref.state = advanceElevatorTransitionToOpening(ref.state);
          return;
        }

        if (outcome.action === ELEVATOR_READINESS_TIMEOUT_ACTIONS.WAIT_GRACE) {
          ref.timers.graceTimeoutId = setTimeout(() => {
            ref.timers.graceTimeoutId = null;
            if (ref.completed) return;
            ref.completed = true;
            clearTimers();
            const graceOutcome = resolveElevatorTravelTimeoutOutcome(ref.state, {
              stage: 'grace',
              transitionId: activeId,
            });
            if (!graceOutcome) return;
            if (graceOutcome.action === ELEVATOR_READINESS_TIMEOUT_ACTIONS.OPEN) {
              ref.minTravelElapsed = { transitionId: activeId, elapsed: true };
              ref.openCount += 1;
              ref.state = advanceElevatorTransitionToOpening(ref.state);
              return;
            }
            cancel(new Error(graceOutcome.error));
          }, resolvedGraceMs);
          return;
        }

        cancel(new Error(outcome.error));
      }, timings.maxTravelTimeoutMs);

      return activeId;
    };

    const commitMaze = (transitionId) => {
      if (!ref.state.active || ref.state.transitionId !== transitionId) return;
      ref.state = markElevatorTransitionMazeCommitted(ref.state);
    };

    const reportSceneReady = (transitionId) => {
      if (!ref.state.active || ref.state.transitionId !== transitionId) return;
      ref.state = markElevatorTransitionSceneReady(ref.state);
      if (
        ref.state.phase === ELEVATOR_TRANSITION_PHASES.TRAVELING &&
        ref.state.mazeCommitted &&
        ref.state.sceneReady &&
        ref.minTravelElapsed.transitionId === transitionId &&
        ref.minTravelElapsed.elapsed
      ) {
        ref.completed = true;
        clearTimers();
        ref.openCount += 1;
        ref.state = advanceElevatorTransitionToOpening(ref.state);
      }
    };

    return {
      ref,
      timings,
      resolvedGraceMs,
      startTraveling,
      commitMaze,
      reportSceneReady,
      cancel,
      clearTimers,
    };
  }

  it('resolves readiness grace ms with safe default and minimum floor', () => {
    expect(resolveElevatorReadinessGraceMs()).toBe(DEFAULT_ELEVATOR_READINESS_GRACE_MS);
    expect(resolveElevatorReadinessGraceMs({ readinessGraceTimeoutMs: 0 })).toBe(
      DEFAULT_ELEVATOR_READINESS_GRACE_MS
    );
    expect(resolveElevatorReadinessGraceMs({ readinessGraceTimeoutMs: -50 })).toBe(
      DEFAULT_ELEVATOR_READINESS_GRACE_MS
    );
    expect(resolveElevatorReadinessGraceMs({ readinessGraceTimeoutMs: 25 })).toBe(100);
    expect(resolveElevatorReadinessGraceMs({ readinessGraceTimeoutMs: 1800 })).toBe(1800);
  });

  it('opens normally when replacement scene becomes ready before timeout', () => {
    const h = createTravelHarness();
    const id = h.startTraveling();
    h.commitMaze(id);
    h.reportSceneReady(id);

    jest.advanceTimersByTime(h.timings.travelMinDurationMs);
    expect(h.ref.state.phase).toBe(ELEVATOR_TRANSITION_PHASES.OPENING_DOORS);
    expect(h.ref.openCount).toBe(1);
    expect(h.ref.cancelledError).toBeNull();
  });

  it('opens cleanly when scene readiness arrives near the initial timeout boundary', () => {
    const h = createTravelHarness();
    const id = h.startTraveling();
    h.commitMaze(id);

    jest.advanceTimersByTime(h.timings.maxTravelTimeoutMs - 10);
    expect(h.ref.state.phase).toBe(ELEVATOR_TRANSITION_PHASES.TRAVELING);
    expect(h.ref.openCount).toBe(0);

    h.reportSceneReady(id);
    expect(h.ref.state.phase).toBe(ELEVATOR_TRANSITION_PHASES.OPENING_DOORS);
    expect(h.ref.openCount).toBe(1);

    jest.advanceTimersByTime(h.timings.maxTravelTimeoutMs + h.resolvedGraceMs);
    expect(h.ref.openCount).toBe(1);
    expect(h.ref.cancelledError).toBeNull();
  });

  it('does not force-open doors when maze is committed but scene is not ready at initial timeout', () => {
    const h = createTravelHarness();
    const id = h.startTraveling();
    h.commitMaze(id);

    jest.advanceTimersByTime(h.timings.maxTravelTimeoutMs);
    expect(h.ref.state.active).toBe(true);
    expect(h.ref.state.phase).toBe(ELEVATOR_TRANSITION_PHASES.TRAVELING);
    expect(h.ref.openCount).toBe(0);
    expect(h.ref.timers.graceTimeoutId).not.toBeNull();
    expect(h.ref.cancelledError).toBeNull();
  });

  it('opens smoothly when readiness arrives during the recovery grace period', () => {
    const h = createTravelHarness();
    const id = h.startTraveling();
    h.commitMaze(id);

    jest.advanceTimersByTime(h.timings.maxTravelTimeoutMs + 500);
    expect(h.ref.state.phase).toBe(ELEVATOR_TRANSITION_PHASES.TRAVELING);
    expect(h.ref.openCount).toBe(0);

    h.reportSceneReady(id);
    expect(h.ref.state.phase).toBe(ELEVATOR_TRANSITION_PHASES.OPENING_DOORS);
    expect(h.ref.openCount).toBe(1);
    expect(h.ref.timers.graceTimeoutId).toBeNull();
    expect(h.ref.cancelledError).toBeNull();
  });

  it('recovers via bounded cancellation without opening doors when readiness never arrives', () => {
    const h = createTravelHarness();
    const id = h.startTraveling();
    h.commitMaze(id);

    jest.advanceTimersByTime(h.timings.maxTravelTimeoutMs + h.resolvedGraceMs);
    expect(h.ref.openCount).toBe(0);
    expect(h.ref.state.active).toBe(false);
    expect(h.ref.state.phase).toBe(ELEVATOR_TRANSITION_PHASES.IDLE);
    expect(h.ref.cancelledError).toMatch(/scene readiness/i);
    expect(h.ref.timers.phaseTimeoutId).toBeNull();
    expect(h.ref.timers.safetyTimeoutId).toBeNull();
    expect(h.ref.timers.graceTimeoutId).toBeNull();
  });

  it('cancels pending readiness grace timeout cleanly on transition cancellation', () => {
    const h = createTravelHarness();
    const id = h.startTraveling();
    h.commitMaze(id);

    jest.advanceTimersByTime(h.timings.maxTravelTimeoutMs);
    expect(h.ref.timers.graceTimeoutId).not.toBeNull();

    h.cancel(new Error('manual cancel'));
    expect(h.ref.timers.graceTimeoutId).toBeNull();
    expect(h.ref.state.active).toBe(false);

    jest.advanceTimersByTime(h.resolvedGraceMs * 2);
    expect(h.ref.openCount).toBe(0);
    expect(h.ref.cancelledError).toBe('manual cancel');
  });

  it('invalidates stale readiness timeout callbacks on restart and newer transitions', () => {
    const h = createTravelHarness();
    const firstId = h.startTraveling({ fromLevel: 1, toLevel: 2, transitionId: 1 });
    h.commitMaze(firstId);
    jest.advanceTimersByTime(h.timings.maxTravelTimeoutMs);
    expect(h.ref.timers.graceTimeoutId).not.toBeNull();

    // Simulate stale callback evaluation after a newer transition starts
    const staleStateSnapshot = h.ref.state;
    const secondId = h.startTraveling({ fromLevel: 2, toLevel: 3, transitionId: 2 });
    expect(secondId).toBe(2);
    expect(
      resolveElevatorTravelTimeoutOutcome(h.ref.state, {
        stage: 'grace',
        transitionId: firstId,
      })
    ).toBeNull();
    expect(staleStateSnapshot.transitionId).toBe(1);

    h.commitMaze(secondId);
    h.reportSceneReady(secondId);
    jest.advanceTimersByTime(h.timings.travelMinDurationMs);
    expect(h.ref.state.phase).toBe(ELEVATOR_TRANSITION_PHASES.OPENING_DOORS);
    expect(h.ref.state.transitionId).toBe(2);
    expect(h.ref.openCount).toBe(1);
    expect(h.ref.cancelledError).toBeNull();
  });

  it('never opens doors before confirmed scene readiness under reduced motion', () => {
    const h = createTravelHarness({ reducedMotion: true });
    expect(h.timings.travelMinDurationMs).toBe(
      DEFAULT_ELEVATOR_TRANSITION_CONFIG.reducedMotionTravelMs
    );

    const id = h.startTraveling();
    h.commitMaze(id);

    jest.advanceTimersByTime(h.timings.travelMinDurationMs);
    expect(h.ref.state.phase).toBe(ELEVATOR_TRANSITION_PHASES.TRAVELING);
    expect(h.ref.openCount).toBe(0);

    jest.advanceTimersByTime(h.timings.maxTravelTimeoutMs);
    expect(h.ref.state.phase).toBe(ELEVATOR_TRANSITION_PHASES.TRAVELING);
    expect(h.ref.openCount).toBe(0);

    h.reportSceneReady(id);
    expect(h.ref.state.phase).toBe(ELEVATOR_TRANSITION_PHASES.OPENING_DOORS);
    expect(h.ref.openCount).toBe(1);
  });

  it('cancels immediately at initial timeout when maze was never committed', () => {
    const h = createTravelHarness();
    h.startTraveling();

    jest.advanceTimersByTime(h.timings.maxTravelTimeoutMs);
    expect(h.ref.openCount).toBe(0);
    expect(h.ref.state.active).toBe(false);
    expect(h.ref.cancelledError).toMatch(/before maze load/i);
  });

  it('verifies GameplayScreen wires bounded graceTimeoutId and removes forced opening', () => {
    const gameplaySrc = fs.readFileSync(
      path.join(__dirname, '..', '..', 'src', 'screens', 'GameplayScreen.jsx'),
      'utf8'
    );
    expect(gameplaySrc).toContain('graceTimeoutId: null');
    expect(gameplaySrc).toContain('clearTimeout(timers.graceTimeoutId)');
    expect(gameplaySrc).toContain('resolveElevatorTravelTimeoutOutcome(');
    expect(gameplaySrc).toContain('resolveElevatorReadinessGraceMs(');
    expect(gameplaySrc).not.toContain('advanceElevatorTransitionToOpening(prev, {\n              force: true');
    expect(gameplaySrc).not.toContain('advanceElevatorTransitionToOpening(prev, { force: true })');
  });
});

