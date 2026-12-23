jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(async () => null),
  setItem: jest.fn(async () => undefined),
  removeItem: jest.fn(async () => undefined),
}));

jest.mock('three', () => ({
  ACESFilmicToneMapping: 4,
  SRGBColorSpace: 'srgb',
  MathUtils: {
    degToRad: (deg) => (deg * Math.PI) / 180,
    radToDeg: (rad) => (rad * 180) / Math.PI,
  },
}));

import {
  createInitialGameState,
  gameReducer,
} from '../../src/game/engine/gameReducer';
import {
  computeJoystickOutput,
  createTouchControlRouter,
} from '../../src/components/game/touchControlUtils';
import {
  resolveWayfinderObjectiveTarget,
} from '../../src/game/mechanics/wayfinder';
import {
  SUBTITLE_LIFETIME_MS,
  SUBTITLE_MAX_ENTRIES,
  createSubtitleQueueController,
  enqueueSubtitleEntry,
} from '../../src/components/game/subtitleQueue';
import {
  RENDER_QUALITY_PRESETS,
  clampCameraFov,
  normalizeQualityPreset,
  resolveRenderConfig,
} from '../../src/game/three/renderConfig';

function makeActiveState(overrides = {}) {
  const base = createInitialGameState('qa-seed-1', {
    currentLevel: 1,
    objectivesEnabled: true,
  });
  return {
    ...base,
    ...overrides,
    activeEffects: {
      ...base.activeEffects,
      ...(overrides.activeEffects || {}),
    },
  };
}

describe('Prompt 16 — Complete Android Gameplay QA Regressions', () => {
  afterEach(() => {
    jest.useRealTimers();
  });

  describe('QA-001..QA-003: Defensive reducer terminal and finite-value guards', () => {
    test('QA-001: TICK_ABILITIES ignores terminal states and invalid deltaMs', () => {
      const active = makeActiveState({
        activeEffects: {
          echoRevealRemainingMs: 5000,
          phantomVeilRemainingMs: 4000,
        },
      });

      const won = { ...active, hasWon: true };
      expect(gameReducer(won, { type: 'TICK_ABILITIES', deltaMs: 1000 })).toBe(won);

      const lost = { ...active, isGameOver: true };
      expect(gameReducer(lost, { type: 'TICK_ABILITIES', deltaMs: 1000 })).toBe(lost);

      expect(gameReducer(active, { type: 'TICK_ABILITIES', deltaMs: NaN })).toBe(active);
      expect(gameReducer(active, { type: 'TICK_ABILITIES', deltaMs: Infinity })).toBe(active);
      expect(gameReducer(active, { type: 'TICK_ABILITIES', deltaMs: -250 })).toBe(active);
      expect(gameReducer(active, { type: 'TICK_ABILITIES', deltaMs: 0 })).toBe(active);

      const ticked = gameReducer(active, { type: 'TICK_ABILITIES', deltaMs: 1200 });
      expect(ticked.activeEffects.echoRevealRemainingMs).toBe(3800);
      expect(ticked.activeEffects.phantomVeilRemainingMs).toBe(2800);
    });

    test('QA-002: SET_HEALTH ignores won state and non-finite inputs, clears activeEffects at 0', () => {
      const active = makeActiveState({
        activeEffects: {
          phantomVeilRemainingMs: 3000,
          wardingCharmsCount: 1,
        },
      });

      const won = { ...active, hasWon: true, health: 40 };
      expect(gameReducer(won, { type: 'SET_HEALTH', health: 0 })).toBe(won);
      expect(gameReducer(won, { type: 'SET_HEALTH', health: 100 })).toBe(won);

      expect(gameReducer(active, { type: 'SET_HEALTH', health: NaN })).toBe(active);
      expect(gameReducer(active, { type: 'SET_HEALTH', health: undefined })).toBe(active);
      expect(gameReducer(active, { type: 'SET_HEALTH', health: 'bad-value' })).toBe(active);
      expect(gameReducer(active, { type: 'SET_HEALTH', health: Infinity })).toBe(active);

      const clamped = gameReducer(active, { type: 'SET_HEALTH', health: 999 });
      expect(clamped.health).toBe(active.maxHealth);
      expect(clamped.isGameOver).toBe(false);

      const lethal = gameReducer(active, { type: 'SET_HEALTH', health: -5 });
      expect(lethal.health).toBe(0);
      expect(lethal.isGameOver).toBe(true);
      expect(lethal.activeEffects.phantomVeilRemainingMs).toBe(0);
      expect(lethal.activeEffects.wardingCharmsCount).toBe(0);
    });

    test('QA-003: RESET_HEALTH ignores won state and restores non-won game-over state', () => {
      const won = makeActiveState({ hasWon: true, health: 25, isGameOver: false });
      expect(gameReducer(won, { type: 'RESET_HEALTH' })).toBe(won);

      const dead = makeActiveState({ health: 0, isGameOver: true });
      const reset = gameReducer(dead, { type: 'RESET_HEALTH' });
      expect(reset.health).toBe(dead.maxHealth);
      expect(reset.isGameOver).toBe(false);
    });
  });

  describe('Core gameplay reducer contracts: damage, extraction, cloud restore, objectives', () => {
    test('DAMAGE_PLAYER absorbs with warding charm, resets activeEffects on death, and ignores post-terminal hits', () => {
      const base = makeActiveState({
        health: 50,
        maxHealth: 100,
        activeEffects: {
          wardingCharmsCount: 1,
          spectralCompassRemainingMs: 4000,
        },
      });

      const absorbed = gameReducer(base, {
        type: 'DAMAGE_PLAYER',
        damage: 60,
        damageSource: 'enemy',
      });
      expect(absorbed.health).toBe(50);
      expect(absorbed.isGameOver).toBe(false);
      expect(absorbed.activeEffects.wardingCharmsCount).toBe(0);
      expect(absorbed.lastEvent.type).toBe('warding_charm_absorbed');

      expect(gameReducer(absorbed, { type: 'DAMAGE_PLAYER', damage: NaN })).toBe(absorbed);
      expect(gameReducer(absorbed, { type: 'DAMAGE_PLAYER', damage: 0 })).toBe(absorbed);

      const hit = gameReducer(absorbed, {
        type: 'DAMAGE_PLAYER',
        damage: 20,
        damageSource: 'hazard',
        hazardType: 'STEAM_PIPE_BURST',
      });
      expect(hit.health).toBe(30);
      expect(hit.hitsTaken).toBe(1);
      expect(hit.damageTaken).toBe(20);
      expect(hit.lastEvent.type).toBe('player_damaged');

      const lethal = gameReducer(hit, {
        type: 'DAMAGE_PLAYER',
        damage: 45,
        damageSource: 'enemy',
      });
      expect(lethal.health).toBe(0);
      expect(lethal.isGameOver).toBe(true);
      expect(lethal.activeEffects.spectralCompassRemainingMs).toBe(0);
      expect(lethal.lastEvent.type).toBe('game_over');

      expect(gameReducer(lethal, { type: 'DAMAGE_PLAYER', damage: 10 })).toBe(lethal);
    });

    test('COMPLETE_EXIT_EXTRACTION enforces lock/keycard guards and prevents duplicate victory', () => {
      const locked = makeActiveState({
        objectivesEnabled: true,
        isExitLocked: true,
        totalKeys: 2,
        keysCollected: 1,
      });
      expect(gameReducer(locked, { type: 'COMPLETE_EXIT_EXTRACTION' })).toBe(locked);

      const missingKeys = { ...locked, isExitLocked: false };
      expect(gameReducer(missingKeys, { type: 'COMPLETE_EXIT_EXTRACTION' })).toBe(missingKeys);

      const ready = {
        ...locked,
        isExitLocked: false,
        keysCollected: 2,
        keycards: [],
      };
      const won = gameReducer(ready, {
        type: 'COMPLETE_EXIT_EXTRACTION',
        completionTimeMs: 42000,
      });
      expect(won.hasWon).toBe(true);
      expect(won.completedRunId).toBe(ready.runId);
      expect(won.levelsCompleted).toBe((ready.levelsCompleted || 0) + 1);
      expect(won.lastLevelScoreSummary).toBeTruthy();

      expect(gameReducer(won, { type: 'COMPLETE_EXIT_EXTRACTION' })).toBe(won);
    });

    test('RESTORE_CLOUD_SAVE rejects sandbox and malformed payloads and bumps runId on valid restore', () => {
      const current = makeActiveState({ runId: 5 });
      const validRestored = makeActiveState({ runId: 2, health: 75 });

      expect(
        gameReducer(current, {
          type: 'RESTORE_CLOUD_SAVE',
          restoredState: { ...validRestored, isSandbox: true },
        })
      ).toBe(current);
      expect(
        gameReducer(current, {
          type: 'RESTORE_CLOUD_SAVE',
          restoredState: { ...validRestored, sandboxConfig: {} },
        })
      ).toBe(current);
      expect(
        gameReducer(current, {
          type: 'RESTORE_CLOUD_SAVE',
          restoredState: { ...validRestored, gameMode: 'sandbox' },
        })
      ).toBe(current);
      expect(
        gameReducer(current, {
          type: 'RESTORE_CLOUD_SAVE',
          restoredState: { ...validRestored, playerPos: { row: 1.5, col: 1 } },
        })
      ).toBe(current);

      const restored = gameReducer(current, {
        type: 'RESTORE_CLOUD_SAVE',
        restoredState: validRestored,
      });
      expect(restored.isSandbox).toBe(false);
      expect(restored.health).toBe(75);
      expect(restored.runId).toBe(6);
    });

    test('SET_OBJECTIVES_ENABLED unlocks exit cleanly when disabled and restores maze keycards when re-enabled', () => {
      const state = makeActiveState({ objectivesEnabled: true });
      const disabled = gameReducer(state, {
        type: 'SET_OBJECTIVES_ENABLED',
        enabled: false,
      });
      expect(disabled.objectivesEnabled).toBe(false);
      expect(disabled.isExitLocked).toBe(false);
      expect(disabled.keycards).toEqual([]);
      expect(disabled.totalKeys).toBe(0);

      const reenabled = gameReducer(disabled, {
        type: 'SET_OBJECTIVES_ENABLED',
        enabled: true,
      });
      expect(reenabled.objectivesEnabled).toBe(true);
      expect(reenabled.totalKeys).toBe(state.maze.keycards.length);
      expect(reenabled.isExitLocked).toBe(state.maze.keycards.length > 0);
    });
  });

  describe('Touch input & multi-touch router safety', () => {
    test('computeJoystickOutput applies deadzone, radial normalization, and NaN safety', () => {
      expect(computeJoystickOutput(NaN, Infinity, 50, 0.14).magnitude).toBe(0);
      expect(computeJoystickOutput(4, -3, 50, 0.14).magnitude).toBe(0);

      const diag = computeJoystickOutput(50, -50, 50, 0.14);
      expect(diag.forward).toBeGreaterThan(0);
      expect(diag.strafe).toBeGreaterThan(0);
      expect(Math.hypot(diag.forward, diag.strafe)).toBeLessThanOrEqual(1.00001);
    });

    test('createTouchControlRouter isolates simultaneous pointers and cleans up on cancel/disable', () => {
      const callbacks = {
        onJoystickStart: jest.fn(),
        onJoystickReset: jest.fn(),
        onLookStart: jest.fn(),
        onLookReset: jest.fn(),
        onActionButtonPressIn: jest.fn(),
        onActionButtonPressCancel: jest.fn(),
      };
      const router = createTouchControlRouter(callbacks);
      router.setBounds({
        joystick: { centerX: 80, centerY: 260, hitRadius: 70 },
        look: { x: 400, y: 0, width: 400, height: 360 },
        actionButtons: [
          { id: 'interact', x: 640, y: 200, width: 60, height: 60, padding: 6 },
        ],
      });

      router.handleTouchesStart([
        { identifier: 1, pageX: 80, pageY: 260 },
        { identifier: 2, pageX: 460, pageY: 120 },
        { identifier: 3, pageX: 660, pageY: 220 },
      ]);
      expect(router.getActiveIds()).toEqual({
        joystickTouchId: 1,
        sprintTouchId: null,
        lookTouchId: 2,
        buttonTouchIds: [[3, 'interact']],
      });

      // Duplicate identifier cannot steal another control
      router.handleTouchesStart([{ identifier: 1, pageX: 460, pageY: 120 }]);
      expect(router.getActiveIds().lookTouchId).toBe(2);

      // Partial cancel clears only cancelled pointer
      router.handleTouchesCancel(
        [{ identifier: 2 }],
        [{ identifier: 1 }, { identifier: 3 }]
      );
      expect(callbacks.onLookReset).toHaveBeenCalledTimes(1);
      expect(router.getActiveIds().joystickTouchId).toBe(1);
      expect(router.getActiveIds().buttonTouchIds).toEqual([[3, 'interact']]);

      // Disabling controls resets all remaining active touches
      router.setConfig({ enabled: false });
      expect(callbacks.onJoystickReset).toHaveBeenCalledTimes(1);
      expect(callbacks.onActionButtonPressCancel).toHaveBeenCalledWith('interact');
      expect(router.getActiveIds()).toEqual({
        joystickTouchId: null,
        sprintTouchId: null,
        lookTouchId: null,
        buttonTouchIds: [],
      });
    });
  });

  describe('Wayfinder objective routing', () => {
    const miniMaze = {
      grid: [
        [1, 1, 1, 1, 1],
        [1, 0, 0, 0, 1],
        [1, 0, 1, 0, 1],
        [1, 0, 0, 0, 1],
        [1, 1, 1, 1, 1],
      ],
      exit: { row: 3, col: 3 },
    };

    test('targets nearest reachable keycard while locked and switches to exit when unlocked', () => {
      const keycards = [
        { id: 'far', row: 3, col: 2 },
        { id: 'near', row: 1, col: 2 },
      ];
      const locked = resolveWayfinderObjectiveTarget({
        maze: miniMaze,
        playerCell: { row: 1, col: 1 },
        keycards,
        objectivesEnabled: true,
        isExitLocked: true,
      });
      expect(locked.found).toBe(true);
      expect(locked.targetType).toBe('keycard');
      expect(locked.targetId).toBe('near');
      expect(locked.remainingObjectives).toBe(2);

      const unlocked = resolveWayfinderObjectiveTarget({
        maze: miniMaze,
        playerCell: { row: 1, col: 1 },
        keycards,
        objectivesEnabled: true,
        isExitLocked: false,
      });
      expect(unlocked.found).toBe(true);
      expect(unlocked.targetType).toBe('exit');
      expect(unlocked.remainingObjectives).toBe(0);

      expect(resolveWayfinderObjectiveTarget({}).found).toBe(false);
    });
  });

  describe('Subtitle queue priority eviction & lifecycle cleanup', () => {
    test('enforces max entries, priority eviction, expiration, and disposal', () => {
      let entries = [];
      for (let i = 0; i < SUBTITLE_MAX_ENTRIES; i += 1) {
        const res = enqueueSubtitleEntry(entries, {
          id: `p2-${i}`,
          text: `Msg ${i}`,
          priority: 2,
        });
        expect(res.accepted).toBe(true);
        entries = res.next;
      }
      expect(entries).toHaveLength(SUBTITLE_MAX_ENTRIES);

      // Strictly lower priority is dropped when queue is full of priority-2 entries
      const dropped = enqueueSubtitleEntry(entries, {
        id: 'low-1',
        text: 'Low',
        priority: 1,
      });
      expect(dropped.accepted).toBe(false);
      expect(dropped.next).toHaveLength(SUBTITLE_MAX_ENTRIES);

      // Higher priority evicts oldest lowest-priority entry
      const promoted = enqueueSubtitleEntry(entries, {
        id: 'high-1',
        text: 'Alert',
        priority: 5,
      });
      expect(promoted.accepted).toBe(true);
      expect(promoted.evicted.map((e) => e.id)).toEqual(['p2-0']);
      expect(promoted.next).toHaveLength(SUBTITLE_MAX_ENTRIES);

      jest.useFakeTimers();
      const onChange = jest.fn();
      const controller = createSubtitleQueueController({ onChange });
      controller.push({ id: 'a', text: 'First', priority: 1 });
      expect(controller.getEntries()).toHaveLength(1);

      jest.advanceTimersByTime(SUBTITLE_LIFETIME_MS);
      expect(controller.getEntries()).toHaveLength(0);

      controller.push({ id: 'b', text: 'Second', priority: 1 });
      const callsBeforeDispose = onChange.mock.calls.length;
      controller.dispose();
      jest.advanceTimersByTime(SUBTITLE_LIFETIME_MS * 2);
      expect(controller.getEntries()).toHaveLength(0);
      expect(controller.push({ id: 'c', text: 'After', priority: 5 })).toBe(false);
      expect(onChange.mock.calls.length).toBe(callsBeforeDispose);
    });
  });

  describe('Graphics presets normalization & non-gameplay isolation', () => {
    test('performance, balanced, and high presets remain frozen and contain no gameplay rules', () => {
      const forbiddenGameplayKeys = [
        'health',
        'maxHealth',
        'damage',
        'enemySpeed',
        'playerSpeed',
        'objectiveCount',
        'keycards',
      ];
      for (const presetName of ['performance', 'balanced', 'high']) {
        const preset = RENDER_QUALITY_PRESETS[presetName];
        expect(preset).toBeDefined();
        expect(Object.isFrozen(preset)).toBe(true);
        for (const key of forbiddenGameplayKeys) {
          expect(Object.prototype.hasOwnProperty.call(preset, key)).toBe(false);
        }
        const resolved = resolveRenderConfig({ qualityPreset: presetName });
        expect(resolved.presetId).toBe(presetName);
      }

      expect(normalizeQualityPreset('ultra-unknown')).toBe('performance');
      expect(clampCameraFov(5)).toBeGreaterThanOrEqual(45);
      expect(clampCameraFov(180)).toBeLessThanOrEqual(90);
    });
  });
});
