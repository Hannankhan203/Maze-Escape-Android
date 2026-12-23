import {
  DEFAULT_ELEVATOR_TRANSITION_CONFIG,
  ELEVATOR_TRANSITION_PHASES,
  advanceElevatorTransitionToOpening,
  advanceElevatorTransitionToTraveling,
  beginElevatorTransitionState,
  cancelElevatorTransitionState,
  createIdleElevatorTransitionState,
  easeElevatorDoorProgress,
  finishElevatorTransitionState,
  markElevatorTransitionMazeCommitted,
  markElevatorTransitionSceneReady,
  resolveElevatorTransitionTimings,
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
