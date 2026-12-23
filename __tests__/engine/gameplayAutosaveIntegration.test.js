import fs from 'fs';
import path from 'path';

jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(async () => null),
  setItem: jest.fn(async () => undefined),
  removeItem: jest.fn(async () => undefined),
  multiGet: jest.fn(async () => []),
}));

jest.mock('@react-native-community/netinfo', () => ({
  fetch: jest.fn(async () => ({
    isConnected: true,
    isInternetReachable: true,
  })),
  addEventListener: jest.fn(() => () => {}),
}));

import {
  AUTOSAVE_STATUS,
  AUTOSAVE_TRIGGERS,
  buildLevelTransitionCheckpointKey,
  createAutosaveController,
  isGameplayStateEligibleForAutosave,
} from '../../src/game/engine/autosaveController';
import {
  advanceElevatorTransitionToOpening,
  advanceElevatorTransitionToTraveling,
  beginElevatorTransitionState,
  cancelElevatorTransitionState,
  createIdleElevatorTransitionState,
  finishElevatorTransitionState,
  markElevatorTransitionMazeCommitted,
  markElevatorTransitionSceneReady,
  resolveElevatorTransitionTimings,
} from '../../src/game/engine/elevatorLevelTransition';
import { createGameplayAutosaveLifecycle } from '../../src/game/engine/gameplayAutosaveLifecycle';
import { GAME_MODES } from '../../src/services/cloudSaveService';

function createSampleSnapshot({
  level = 1,
  seed = 12345,
  hasWon = false,
  isGameOver = false,
  isSandbox = false,
  playtimeMs = 15000,
  score = 200,
} = {}) {
  return {
    isSandbox,
    playtimeMs,
    score,
    gameState: {
      gameMode: isSandbox ? GAME_MODES.SANDBOX : GAME_MODES.STANDARD,
      isSandbox,
      currentLevel: level,
      levelsCompleted: Math.max(0, level - 1),
      highestLevelReached: level,
      baseSeed: seed,
      seed: seed + level,
      maze: { grid: [[0, 0], [0, 0]] },
      playerPos: { row: 0, col: 0 },
      hasWon,
      isGameOver,
      health: 90,
      maxHealth: 100,
      battery: 80,
      maxBattery: 100,
      flareAmmo: 2,
      maxFlareAmmo: 3,
      chamberLoaded: true,
    },
  };
}

const activeHarnesses = [];

function createConnectedHarness({
  initialUid = 'user-a',
  initialEnabled = true,
  writeAutosaveFn = null,
  checkExistingAutosaveFn = null,
  isOnlineFn = async () => true,
  nowFn = () => Date.now(),
} = {}) {
  let liveUid = initialUid;
  let liveEnabled = initialEnabled;
  const mockWrite =
    writeAutosaveFn ||
    jest.fn(async (gameState, meta) => ({
      ok: true,
      data: { slotId: 'autosave', level: gameState.currentLevel, uid: meta.expectedUid },
    }));
  const mockCheckExisting =
    checkExistingAutosaveFn || jest.fn(async () => ({ ok: true, data: { exists: false } }));
  const statuses = [];

  const controller = createAutosaveController({
    initialEnabled: liveEnabled,
    getLiveAuthContext: () => ({
      isConfigured: true,
      uid: liveUid,
    }),
    getAutosaveEnabled: () => liveEnabled,
    writeAutosaveFn: mockWrite,
    checkExistingAutosaveFn: mockCheckExisting,
    isOnlineFn,
    enableNetInfoListener: false,
    nowFn,
    onStatusChange: (status) => statuses.push(status),
  });

  if (liveUid) {
    controller.syncAccount(liveUid);
  }

  const registerGameplayAdapters = jest.fn((adapters) =>
    controller.setRuntimeAdapters(adapters)
  );
  const startPeriodicAutosave = jest.fn((options = {}) =>
    controller.startPeriodic(options)
  );
  const requestPeriodicAutosave = jest.fn((options = {}) =>
    controller.requestAutosave({ trigger: AUTOSAVE_TRIGGERS.PERIODIC, ...options })
  );
  const requestLevelTransitionAutosave = jest.fn(
    ({ transitionId, runId, level, seed, ...rest } = {}) =>
      controller.requestAutosave({
        trigger: AUTOSAVE_TRIGGERS.LEVEL_TRANSITION,
        checkpointKey: buildLevelTransitionCheckpointKey({
          transitionId,
          runId,
          level,
          seed,
        }),
        ...rest,
      })
  );
  const stopAutosave = jest.fn(() => controller.stop());

  const lifecycle = createGameplayAutosaveLifecycle({
    registerGameplayAdapters,
    startPeriodicAutosave,
    requestPeriodicAutosave,
    requestLevelTransitionAutosave,
    stopAutosave,
  });

  const harness = {
    controller,
    lifecycle,
    statuses,
    mockWrite,
    mockCheckExisting,
    registerGameplayAdapters,
    startPeriodicAutosave,
    requestPeriodicAutosave,
    requestLevelTransitionAutosave,
    stopAutosave,
    setAuthUid(nextUid, { protectExistingAutosave = false } = {}) {
      liveUid = nextUid;
      controller.syncAccount(nextUid, { protectExistingAutosave });
    },
    setEnabled(nextEnabled) {
      liveEnabled = Boolean(nextEnabled);
      controller.setEnabled(liveEnabled, { announceDisabled: true });
    },
    dispose() {
      lifecycle.dispose();
      controller.dispose();
    },
  };
  activeHarnesses.push(harness);
  return harness;
}

describe('Prompt 11B — Automatic Cloud Autosave Integration', () => {
  afterEach(() => {
    while (activeHarnesses.length > 0) {
      activeHarnesses.pop().dispose();
    }
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  describe('Adapter registration', () => {
    test('does not register adapters before gameplay readiness, in sandbox, or when unauthenticated', () => {
      const harness = createConnectedHarness({ initialUid: 'user-a' });
      const getSnapshot = jest.fn(() => createSampleSnapshot());

      harness.lifecycle.syncSession({
        sessionKey: 'sess-1',
        authUid: 'user-a',
        isReady: false,
        isSandbox: false,
        autosaveEnabled: true,
        getSnapshot,
      });
      expect(harness.registerGameplayAdapters).not.toHaveBeenCalled();

      harness.lifecycle.syncSession({
        sessionKey: 'sess-1',
        authUid: 'user-a',
        isReady: true,
        isSandbox: true,
        autosaveEnabled: true,
        getSnapshot,
      });
      expect(harness.registerGameplayAdapters).not.toHaveBeenCalled();

      harness.lifecycle.syncSession({
        sessionKey: 'sess-1',
        authUid: null,
        isReady: true,
        isSandbox: false,
        autosaveEnabled: true,
        getSnapshot,
      });
      expect(harness.registerGameplayAdapters).not.toHaveBeenCalled();

      harness.lifecycle.syncSession({
        sessionKey: 'sess-1',
        authUid: 'user-a',
        isReady: true,
        isSandbox: false,
        autosaveEnabled: true,
        getSnapshot,
      });
      expect(harness.registerGameplayAdapters).toHaveBeenCalledTimes(1);
      harness.dispose();
    });

    test('repeated renders do not duplicate adapter registrations', () => {
      const harness = createConnectedHarness({ initialUid: 'user-a' });
      const getSnapshot = jest.fn(() => createSampleSnapshot());

      for (let i = 0; i < 5; i += 1) {
        harness.lifecycle.syncSession({
          sessionKey: 'sess-1',
          authUid: 'user-a',
          isReady: true,
          isSandbox: false,
          autosaveEnabled: true,
          isAppActive: true,
          getSnapshot,
          checkEligibility: () => true,
          hasUnsavedChanges: () => true,
        });
      }

      expect(harness.registerGameplayAdapters).toHaveBeenCalledTimes(1);
      expect(harness.startPeriodicAutosave).toHaveBeenCalledTimes(1);
      harness.dispose();
    });

    test('new sessions replace adapters and invalidate old captured adapter callbacks', () => {
      const harness = createConnectedHarness({ initialUid: 'user-a' });
      const session1Snap = jest.fn(() => createSampleSnapshot({ level: 1, score: 111 }));
      const session2Snap = jest.fn(() => createSampleSnapshot({ level: 3, score: 999 }));

      harness.lifecycle.syncSession({
        sessionKey: 'sess-1',
        authUid: 'user-a',
        isReady: true,
        isSandbox: false,
        autosaveEnabled: true,
        getSnapshot: session1Snap,
        checkEligibility: () => true,
        hasUnsavedChanges: () => true,
      });
      const oldRegistered = harness.registerGameplayAdapters.mock.calls[0][0];

      harness.lifecycle.syncSession({
        sessionKey: 'sess-2',
        authUid: 'user-a',
        isReady: true,
        isSandbox: false,
        autosaveEnabled: true,
        getSnapshot: session2Snap,
        checkEligibility: () => true,
        hasUnsavedChanges: () => true,
      });

      // Old session's callback must never read or save the new session
      expect(oldRegistered.getSnapshot()).toBeNull();
      expect(oldRegistered.checkEligibility()).toBe(false);
      expect(oldRegistered.hasUnsavedChanges()).toBe(false);
      expect(session1Snap).not.toHaveBeenCalled();

      const latestRegistered =
        harness.registerGameplayAdapters.mock.calls[
          harness.registerGameplayAdapters.mock.calls.length - 1
        ][0];
      expect(latestRegistered.getSnapshot().score).toBe(999);
      harness.dispose();
    });
  });

  describe('Periodic autosave lifecycle', () => {
    test('starts when enabled and ready, fires on controller interval, stops when disabled, and restarts when re-enabled', async () => {
      jest.useFakeTimers();
      let nowMs = 1_000_000;
      const harness = createConnectedHarness({
        initialUid: 'user-a',
        initialEnabled: true,
        nowFn: () => nowMs,
      });
      const snapshot = createSampleSnapshot({ level: 1, score: 300 });

      harness.lifecycle.syncSession({
        sessionKey: 'sess-1',
        authUid: 'user-a',
        isReady: true,
        isSandbox: false,
        autosaveEnabled: true,
        isAppActive: true,
        getSnapshot: () => snapshot,
        checkEligibility: () =>
          isGameplayStateEligibleForAutosave({
            isPlaying: true,
            gameLaunchState: 'playing',
            gameState: snapshot.gameState,
          }),
        hasUnsavedChanges: () => true,
      });

      expect(harness.startPeriodicAutosave).toHaveBeenCalledTimes(1);

      // Re-rendering does not create duplicate timers
      harness.lifecycle.syncSession({
        sessionKey: 'sess-1',
        authUid: 'user-a',
        isReady: true,
        isSandbox: false,
        autosaveEnabled: true,
        isAppActive: true,
        getSnapshot: () => snapshot,
        checkEligibility: () => true,
        hasUnsavedChanges: () => true,
      });
      expect(harness.startPeriodicAutosave).toHaveBeenCalledTimes(1);

      // Advance past controller's 60s periodic interval
      nowMs += 60_000;
      jest.advanceTimersByTime(60_000);
      await Promise.resolve();
      await Promise.resolve();
      expect(harness.mockWrite).toHaveBeenCalledTimes(1);

      // Disable Cloud Autosave -> stops periodic timer, no further writes
      harness.setEnabled(false);
      harness.lifecycle.syncSession({
        sessionKey: 'sess-1',
        authUid: 'user-a',
        isReady: true,
        isSandbox: false,
        autosaveEnabled: false,
        isAppActive: true,
        getSnapshot: () => snapshot,
        checkEligibility: () => true,
        hasUnsavedChanges: () => true,
      });
      expect(harness.stopAutosave).toHaveBeenCalledTimes(1);

      nowMs += 120_000;
      jest.advanceTimersByTime(120_000);
      await Promise.resolve();
      expect(harness.mockWrite).toHaveBeenCalledTimes(1);

      // Re-enable Cloud Autosave -> restarts periodic timer cleanly
      harness.setEnabled(true);
      harness.lifecycle.syncSession({
        sessionKey: 'sess-1',
        authUid: 'user-a',
        isReady: true,
        isSandbox: false,
        autosaveEnabled: true,
        isAppActive: true,
        getSnapshot: () => createSampleSnapshot({ level: 2, score: 500 }),
        checkEligibility: () => true,
        hasUnsavedChanges: () => true,
      });
      expect(harness.startPeriodicAutosave).toHaveBeenCalledTimes(2);

      nowMs += 60_000;
      jest.advanceTimersByTime(60_000);
      await Promise.resolve();
      await Promise.resolve();
      expect(harness.mockWrite).toHaveBeenCalledTimes(2);

      harness.dispose();
    });

    test('does not start periodic autosave when initially disabled and pauses on background', () => {
      jest.useFakeTimers();
      const harness = createConnectedHarness({
        initialUid: 'user-a',
        initialEnabled: false,
      });

      harness.lifecycle.syncSession({
        sessionKey: 'sess-1',
        authUid: 'user-a',
        isReady: true,
        isSandbox: false,
        autosaveEnabled: false,
        isAppActive: true,
        getSnapshot: () => createSampleSnapshot(),
        checkEligibility: () => true,
        hasUnsavedChanges: () => true,
      });
      expect(harness.startPeriodicAutosave).not.toHaveBeenCalled();

      // Enable & background -> does not start until foreground
      harness.setEnabled(true);
      harness.lifecycle.syncSession({
        sessionKey: 'sess-1',
        authUid: 'user-a',
        isReady: true,
        isSandbox: false,
        autosaveEnabled: true,
        isAppActive: false,
        getSnapshot: () => createSampleSnapshot(),
        checkEligibility: () => true,
        hasUnsavedChanges: () => true,
      });
      expect(harness.startPeriodicAutosave).not.toHaveBeenCalled();

      // Foreground -> starts once
      harness.lifecycle.syncSession({
        sessionKey: 'sess-1',
        authUid: 'user-a',
        isReady: true,
        isSandbox: false,
        autosaveEnabled: true,
        isAppActive: true,
        getSnapshot: () => createSampleSnapshot(),
        checkEligibility: () => true,
        hasUnsavedChanges: () => true,
      });
      expect(harness.startPeriodicAutosave).toHaveBeenCalledTimes(1);

      // Background again -> stops cleanly
      harness.lifecycle.syncSession({
        sessionKey: 'sess-1',
        authUid: 'user-a',
        isReady: true,
        isSandbox: false,
        autosaveEnabled: true,
        isAppActive: false,
        getSnapshot: () => createSampleSnapshot(),
        checkEligibility: () => true,
        hasUnsavedChanges: () => true,
      });
      expect(harness.stopAutosave).toHaveBeenCalledTimes(1);

      harness.dispose();
    });

    test('requestPeriodic delegates through the controller and respects throttling and overlap guards', async () => {
      let nowMs = 500_000;
      const harness = createConnectedHarness({
        initialUid: 'user-a',
        initialEnabled: true,
        nowFn: () => nowMs,
      });

      harness.lifecycle.syncSession({
        sessionKey: 'sess-1',
        authUid: 'user-a',
        isReady: true,
        isSandbox: false,
        autosaveEnabled: true,
        getSnapshot: () => createSampleSnapshot({ level: 1, score: 100 }),
        checkEligibility: () => true,
        hasUnsavedChanges: () => true,
      });

      // Immediately throttled (< 60s since anchor)
      const throttled = await harness.lifecycle.requestPeriodic();
      expect(throttled.ok).toBe(false);
      expect(throttled.reason).toBe('throttled');

      nowMs += 60_000;
      const saved = await harness.lifecycle.requestPeriodic();
      expect(saved.ok).toBe(true);
      expect(harness.mockWrite).toHaveBeenCalledTimes(1);

      harness.dispose();
    });
  });

  describe('Level-transition autosave', () => {
    test('triggers once for a valid completed elevator transition and deduplicates repeats', async () => {
      const harness = createConnectedHarness({
        initialUid: 'user-a',
        initialEnabled: true,
      });
      const level2Snapshot = createSampleSnapshot({ level: 2, seed: 555, score: 640 });

      harness.lifecycle.syncSession({
        sessionKey: 'sess-1',
        authUid: 'user-a',
        isReady: true,
        isSandbox: false,
        autosaveEnabled: true,
        getSnapshot: () => level2Snapshot,
        checkEligibility: () =>
          isGameplayStateEligibleForAutosave({
            isPlaying: true,
            gameLaunchState: 'playing',
            gameState: level2Snapshot.gameState,
          }),
        hasUnsavedChanges: () => true,
      });

      // Walk the real elevator transition state machine
      let tx = createIdleElevatorTransitionState();
      tx = beginElevatorTransitionState(tx, { fromLevel: 1, toLevel: 2, sourceRunId: 1 });
      tx = advanceElevatorTransitionToTraveling(tx);
      tx = markElevatorTransitionMazeCommitted(tx);
      tx = markElevatorTransitionSceneReady(tx);
      tx = advanceElevatorTransitionToOpening(tx);
      tx = finishElevatorTransitionState(tx);

      const first = await harness.lifecycle.triggerLevelTransitionAutosave({
        transitionId: tx.transitionId,
        runId: 2,
        level: tx.toLevel,
        seed: 557,
        sessionKey: 'sess-1',
      });
      expect(first.ok).toBe(true);
      expect(harness.requestLevelTransitionAutosave).toHaveBeenCalledTimes(1);
      expect(harness.mockWrite).toHaveBeenCalledTimes(1);
      expect(harness.mockWrite.mock.calls[0][0].currentLevel).toBe(2);

      // Duplicate request for same transition is rejected without calling write again
      const duplicate = await harness.lifecycle.triggerLevelTransitionAutosave({
        transitionId: tx.transitionId,
        runId: 2,
        level: tx.toLevel,
        seed: 557,
        sessionKey: 'sess-1',
      });
      expect(duplicate.ok).toBe(false);
      expect(duplicate.reason).toBe('duplicate_transition');
      expect(harness.mockWrite).toHaveBeenCalledTimes(1);

      // Elevator timing defaults are completely untouched
      const timings = resolveElevatorTransitionTimings(null, false);
      expect(timings.doorsCloseDurationMs).toBeGreaterThan(0);
      expect(timings.travelMinDurationMs).toBeGreaterThan(0);
      expect(timings.doorsOpenDurationMs).toBeGreaterThan(0);

      harness.dispose();
    });

    test('rejects canceled, superseded, and obsolete-session transitions without saving', async () => {
      const harness = createConnectedHarness({
        initialUid: 'user-a',
        initialEnabled: true,
      });

      harness.lifecycle.syncSession({
        sessionKey: 'sess-2',
        authUid: 'user-a',
        isReady: true,
        isSandbox: false,
        autosaveEnabled: true,
        getSnapshot: () => createSampleSnapshot({ level: 2 }),
        checkEligibility: () => true,
        hasUnsavedChanges: () => true,
      });

      let canceledTx = beginElevatorTransitionState(createIdleElevatorTransitionState(), {
        fromLevel: 1,
        toLevel: 2,
        sourceRunId: 1,
      });
      canceledTx = cancelElevatorTransitionState(canceledTx, 'timeout');

      const resCanceled = await harness.lifecycle.triggerLevelTransitionAutosave({
        transitionId: canceledTx.transitionId,
        runId: 2,
        level: 2,
        seed: 100,
        isCancelled: true,
      });
      expect(resCanceled.ok).toBe(false);
      expect(resCanceled.reason).toBe('cancelled');

      const resSuperseded = await harness.lifecycle.triggerLevelTransitionAutosave({
        transitionId: 9,
        runId: 2,
        level: 2,
        seed: 100,
        isSuperseded: true,
      });
      expect(resSuperseded.ok).toBe(false);
      expect(resSuperseded.reason).toBe('superseded');

      const resOldSession = await harness.lifecycle.triggerLevelTransitionAutosave({
        transitionId: 10,
        runId: 2,
        level: 2,
        seed: 100,
        sessionKey: 'sess-1',
      });
      expect(resOldSession.ok).toBe(false);
      expect(resOldSession.reason).toBe('session_changed');

      expect(harness.mockWrite).not.toHaveBeenCalled();
      harness.dispose();
    });
  });

  describe('Authentication, cleanup, and manual-save independence', () => {
    test('sign-out stops periodic scheduling and invalidates user-specific callbacks', () => {
      const harness = createConnectedHarness({ initialUid: 'user-a' });
      harness.lifecycle.syncSession({
        sessionKey: 'sess-1',
        authUid: 'user-a',
        isReady: true,
        isSandbox: false,
        autosaveEnabled: true,
        getSnapshot: () => createSampleSnapshot(),
        checkEligibility: () => true,
        hasUnsavedChanges: () => true,
      });
      const userAAdapters = harness.registerGameplayAdapters.mock.calls[0][0];

      harness.setAuthUid(null);
      harness.lifecycle.syncSession({
        sessionKey: 'sess-1',
        authUid: null,
        isReady: true,
        isSandbox: false,
        autosaveEnabled: true,
        getSnapshot: () => createSampleSnapshot(),
        checkEligibility: () => true,
        hasUnsavedChanges: () => true,
      });

      expect(harness.stopAutosave).toHaveBeenCalledTimes(1);
      expect(userAAdapters.getSnapshot()).toBeNull();
      expect(userAAdapters.checkEligibility()).toBe(false);
      harness.dispose();
    });

    test('account switching invalidates previous-account adapters and protects existing autosave', async () => {
      const mockCheckExisting = jest.fn(async () => ({ ok: true, data: { exists: true } }));
      const harness = createConnectedHarness({
        initialUid: 'user-a',
        checkExistingAutosaveFn: mockCheckExisting,
      });

      const userASnap = jest.fn(() => createSampleSnapshot({ level: 1, score: 111 }));
      const userBSnap = jest.fn(() => createSampleSnapshot({ level: 2, score: 222 }));

      harness.lifecycle.syncSession({
        sessionKey: 'sess-1',
        authUid: 'user-a',
        isReady: true,
        isSandbox: false,
        autosaveEnabled: true,
        getSnapshot: userASnap,
        checkEligibility: () => true,
        hasUnsavedChanges: () => true,
      });
      const userAAdapters = harness.registerGameplayAdapters.mock.calls[0][0];

      harness.setAuthUid('user-b', { protectExistingAutosave: true });
      harness.lifecycle.syncSession({
        sessionKey: 'sess-1',
        authUid: 'user-b',
        isReady: true,
        isSandbox: false,
        autosaveEnabled: true,
        getSnapshot: userBSnap,
        checkEligibility: () => true,
        hasUnsavedChanges: () => true,
      });

      expect(userAAdapters.getSnapshot()).toBeNull();
      expect(userASnap).not.toHaveBeenCalled();

      const res = await harness.lifecycle.triggerLevelTransitionAutosave({
        transitionId: 3,
        runId: 2,
        level: 2,
        seed: 888,
      });
      expect(res.ok).toBe(false);
      expect(res.reason).toBe('existing_autosave_protected');
      expect(mockCheckExisting).toHaveBeenCalledWith(
        'autosave',
        expect.objectContaining({ expectedUid: 'user-b' })
      );
      expect(harness.mockWrite).not.toHaveBeenCalled();
      harness.dispose();
    });

    test('cleanup for an old session cannot stop a newer active session; dispose stops scheduling', () => {
      const harness = createConnectedHarness({ initialUid: 'user-a' });
      harness.lifecycle.syncSession({
        sessionKey: 'sess-new',
        authUid: 'user-a',
        isReady: true,
        isSandbox: false,
        autosaveEnabled: true,
        getSnapshot: () => createSampleSnapshot(),
        checkEligibility: () => true,
        hasUnsavedChanges: () => true,
      });

      const cleaned = harness.lifecycle.cleanupForSession('sess-old');
      expect(cleaned).toBe(false);
      expect(harness.lifecycle.getState().registered).toBe(true);
      expect(harness.lifecycle.getState().periodicRunning).toBe(true);
      expect(harness.stopAutosave).not.toHaveBeenCalled();

      harness.lifecycle.dispose();
      expect(harness.stopAutosave).toHaveBeenCalledTimes(1);
      expect(harness.lifecycle.getState().registered).toBe(false);
      expect(harness.lifecycle.getState().periodicRunning).toBe(false);
      harness.controller.dispose();
    });

    test('manual save baseline updates still work when Cloud Autosave is disabled', () => {
      const harness = createConnectedHarness({
        initialUid: 'user-a',
        initialEnabled: false,
      });
      expect(harness.controller.getStatus().status).toBe(AUTOSAVE_STATUS.DISABLED);

      harness.controller.markManualSaveBaseline({ fingerprint: 'manual-fp-1' });
      harness.lifecycle.syncSession({
        sessionKey: 'sess-1',
        authUid: 'user-a',
        isReady: true,
        isSandbox: false,
        autosaveEnabled: false,
        getSnapshot: () => createSampleSnapshot(),
      });
      expect(harness.startPeriodicAutosave).not.toHaveBeenCalled();
      expect(harness.controller.getStatus().enabled).toBe(false);
      harness.dispose();
    });
  });

  describe('GameplayScreen integration wiring & hygiene guards', () => {
    test('wires all required autosave lifecycle methods without unstable autosaveContext unmount deps or competing timers', () => {
      const gameplayPath = path.resolve(
        __dirname,
        '../../src/screens/GameplayScreen.jsx'
      );
      const lifecyclePath = path.resolve(
        __dirname,
        '../../src/game/engine/gameplayAutosaveLifecycle.js'
      );
      const gameplaySrc = fs.readFileSync(gameplayPath, 'utf8');
      const lifecycleSrc = fs.readFileSync(lifecyclePath, 'utf8');

      expect(gameplaySrc).toContain('createGameplayAutosaveLifecycle');
      expect(gameplaySrc).toContain('registerGameplayAdapters');
      expect(gameplaySrc).toContain('startPeriodicAutosave');
      expect(gameplaySrc).toContain('requestPeriodicAutosave');
      expect(gameplaySrc).toContain('requestLevelTransitionAutosave');
      expect(gameplaySrc).toContain('stopAutosave');

      // Unstable context object must NOT be in useCallback/useEffect dependency arrays
      expect(gameplaySrc).not.toMatch(/\n\s+autosaveContext,\n/);

      // No competing timers in the lifecycle coordinator
      expect(lifecycleSrc).not.toMatch(/\bsetInterval\b/);
      expect(lifecycleSrc).not.toMatch(/\bsetTimeout\b/);
    });
  });
});
