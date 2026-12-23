jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(async () => null),
  setItem: jest.fn(async () => undefined),
  removeItem: jest.fn(async () => undefined),
  multiGet: jest.fn(async () => []),
}));

import AsyncStorage from '@react-native-async-storage/async-storage';

jest.mock('@react-native-community/netinfo', () => ({
  fetch: jest.fn(async () => ({
    isConnected: true,
    isInternetReachable: true,
  })),
  addEventListener: jest.fn(() => () => {}),
}));

import {
  buildLiveGameplaySaveState,
  buildPersistenceSnapshotFromRestoredState,
  createAndroidRestorationAdapters,
  createInitialAndroidSessionProgress,
} from '../../src/game/engine/androidCloudSaveAdapters';
import {
  AUTOSAVE_STATUS,
  AUTOSAVE_TRIGGERS,
  createAutosaveController,
} from '../../src/game/engine/autosaveController';
import {
  CLOUD_SAVE_RESTORATION_ERROR_CODES,
  reconstructGameStateFromCloudSave,
  seedRestoredGameState,
} from '../../src/game/engine/cloudSaveRestoration';
import { generateMaze } from '../../src/game/generation/mazeGenerator';
import {
  SANDBOX_STORAGE_KEY,
  createDefaultSandboxConfig,
  loadSandboxConfigAsync,
  normalizeSandboxConfig,
  saveSandboxConfigAsync,
} from '../../src/game/sandbox/sandboxConfig';
import {
  CLOUD_SAVE_ERROR_CODES,
  CLOUD_SAVE_SCHEMA_VERSION,
  GAME_MODES,
  MAX_FLARE_AMMO,
  buildCloudSaveDocument,
  buildCloudSaveGameState,
  validateCloudSaveDocument,
} from '../../src/services/cloudSaveService';
import {
  STORAGE_KEYS,
  clearPendingSettingsSyncUid,
  savePersistedSettings,
  setPendingSettingsSyncUid,
} from '../../src/utils/persistence';

function createDeferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function buildValidSaveDocumentFromGameState(gameState, overrides = {}) {
  const built = buildCloudSaveDocument({
    slotId: 'slot_1',
    slotType: 'manual',
    slotName: 'Test Slot 1',
    gameState,
    playtimeMs: gameState?.playtimeMs ?? 12500,
    score: gameState?.cumulativeScore ?? 0,
    useServerTimestamps: false,
  });
  if (!built.ok) {
    throw new Error(`Expected valid cloud save document: ${built.error?.message}`);
  }
  return {
    ...built.data.document,
    ...overrides,
  };
}

function createBaseMazeScene(level = 1, baseSeed = 424242) {
  const maze = generateMaze({ level, baseSeed, seed: baseSeed + level });
  return {
    maze,
    metadata: {
      level,
      baseSeed,
      seed: maze.seed ?? baseSeed + level,
      objectivesEnabled: maze.objectivesEnabled !== false,
    },
  };
}

function findWallCell(maze) {
  for (let r = 0; r < maze.grid.length; r += 1) {
    for (let c = 0; c < maze.grid[r].length; c += 1) {
      if (maze.grid[r][c] !== 0 && maze.grid[r][c] !== maze.startCellValue) {
        if (
          !(maze.start && maze.start.row === r && maze.start.col === c) &&
          maze.grid[r][c] === 1
        ) {
          return { row: r, col: c };
        }
      }
    }
  }
  return { row: 0, col: 0 };
}

function findWalkableCell(maze) {
  if (maze?.start && maze.grid?.[maze.start.row]?.[maze.start.col] === 0) {
    return { row: maze.start.row, col: maze.start.col };
  }
  for (let r = 0; r < maze.grid.length; r += 1) {
    for (let c = 0; c < maze.grid[r].length; c += 1) {
      if (maze.grid[r][c] === 0) {
        return { row: r, col: c };
      }
    }
  }
  return { row: 1, col: 1 };
}

describe('Prompt 11 — Persistence & Sandbox Verification', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    AsyncStorage.getItem.mockResolvedValue(null);
    AsyncStorage.setItem.mockResolvedValue(undefined);
    AsyncStorage.removeItem.mockResolvedValue(undefined);
    AsyncStorage.multiGet.mockResolvedValue([]);
  });

  describe('PS-001: Restored incapacitated enemies preservation', () => {
    test('preserves gameState.restoredIncapacitatedEnemies returned by reconstructGameStateFromCloudSave', () => {
      const mazeScene = createBaseMazeScene(1, 13579);
      const mazeEnemy = Array.isArray(mazeScene.maze.enemies)
        ? mazeScene.maze.enemies[0]
        : null;
      const targetEnemyId = mazeEnemy?.id || null;
      const targetEnemyType = mazeEnemy?.type || 'wraith';

      const baseProgress = createInitialAndroidSessionProgress(mazeScene);
      const liveState = buildLiveGameplaySaveState({
        mazeSceneData: mazeScene,
        sessionProgress: {
          ...baseProgress,
          playerPos: findWalkableCell(mazeScene.maze),
          health: 75,
          battery: 62,
          flareAmmo: 2,
          maxFlareAmmo: MAX_FLARE_AMMO,
          chamberLoaded: false,
        },
        playtimeMs: 42000,
        incapacitatedEnemies: [
          {
            id: targetEnemyId,
            type: targetEnemyType,
            remainingSec: 12.5,
            durationSec: 20,
          },
        ],
      });

      const doc = buildValidSaveDocumentFromGameState(liveState);
      const adapters = createAndroidRestorationAdapters();
      const restored = reconstructGameStateFromCloudSave(doc, { adapters });

      expect(restored.ok).toBe(true);
      expect(restored.data.gameState.restoredIncapacitatedEnemies.length).toBe(1);
      expect(restored.data.restoredIncapacitatedEnemies).toBeUndefined();

      const snapshot = buildPersistenceSnapshotFromRestoredState(restored.data);
      expect(snapshot).not.toBeNull();
      expect(snapshot.incapacitatedEnemies).toHaveLength(1);
      expect(snapshot.incapacitatedEnemies[0]).toMatchObject({
        type: targetEnemyType,
        remainingSec: 12.5,
      });
      if (targetEnemyId) {
        expect(snapshot.incapacitatedEnemies[0].id).toBe(targetEnemyId);
      }
      expect(snapshot.weapon).toEqual({
        equippedSlot: 'empty_hands',
        flareAmmo: 2,
        maxFlareAmmo: MAX_FLARE_AMMO,
        chamberLoaded: false,
      });
      expect(snapshot.flashlight).toEqual({
        active: false,
        battery: 62,
        maxBattery: 100,
      });
    });

    test('falls back to legacy gameState.incapacitatedEnemies and top-level restoredIncapacitatedEnemies', () => {
      const mazeScene = createBaseMazeScene(1, 24680);
      const base = {
        maze: mazeScene.maze,
        playerPos: findWalkableCell(mazeScene.maze),
        lastDirection: 'right',
        health: 90,
        maxHealth: 100,
        battery: 80,
        maxBattery: 100,
        flareAmmo: 4,
        maxFlareAmmo: 6,
        chamberLoaded: true,
      };

      const topLevelSnap = buildPersistenceSnapshotFromRestoredState({
        restoredIncapacitatedEnemies: [
          { id: 'enemy-top', type: 'wraith', remainingSec: 8, durationSec: 15 },
        ],
        gameState: base,
      });
      expect(topLevelSnap.incapacitatedEnemies).toHaveLength(1);
      expect(topLevelSnap.incapacitatedEnemies[0].id).toBe('enemy-top');

      const legacySnap = buildPersistenceSnapshotFromRestoredState({
        gameState: {
          ...base,
          incapacitatedEnemies: [
            { id: 'enemy-legacy', type: 'wraith', remainingSec: 5, durationSec: 10 },
          ],
        },
      });
      expect(legacySnap.incapacitatedEnemies).toHaveLength(1);
      expect(legacySnap.incapacitatedEnemies[0].id).toBe('enemy-legacy');
    });
  });

  describe('PS-002: Sandbox field isolation in live save snapshots', () => {
    test('strips leftover sandboxConfig and sandboxPayload when isSandbox is false', () => {
      const mazeScene = createBaseMazeScene(1, 99111);
      const baseProgress = createInitialAndroidSessionProgress(mazeScene);

      const liveState = buildLiveGameplaySaveState({
        mazeSceneData: mazeScene,
        sessionProgress: {
          ...baseProgress,
          isSandbox: false,
          gameMode: GAME_MODES.STANDARD,
          sandboxConfig: { mode: 'sandbox', stale: true },
          sandboxPayload: { leaked: true },
        },
        playtimeMs: 1500,
      });

      expect(liveState.isSandbox).toBe(false);
      expect(liveState.gameMode).toBe(GAME_MODES.STANDARD);
      expect('sandboxConfig' in liveState).toBe(false);
      expect('sandboxPayload' in liveState).toBe(false);

      const built = buildCloudSaveGameState(liveState);
      expect(built.ok).toBe(true);
      expect(built.data.gameMode).toBe(GAME_MODES.STANDARD);
    });

    test('preserves sandboxConfig when isSandbox is true and cloud save rejects it', () => {
      const mazeScene = createBaseMazeScene(1, 99112);
      const sandboxCfg = createDefaultSandboxConfig();
      const baseProgress = createInitialAndroidSessionProgress({
        ...mazeScene,
        metadata: {
          ...mazeScene.metadata,
          isSandbox: true,
          gameMode: GAME_MODES.SANDBOX,
          sandboxConfig: sandboxCfg,
        },
      });

      const liveState = buildLiveGameplaySaveState({
        mazeSceneData: mazeScene,
        sessionProgress: baseProgress,
        playtimeMs: 5000,
      });

      expect(liveState.isSandbox).toBe(true);
      expect(liveState.gameMode).toBe(GAME_MODES.SANDBOX);
      expect(liveState.sandboxConfig).toBeTruthy();

      const built = buildCloudSaveGameState(liveState);
      expect(built.ok).toBe(false);
      expect(built.error.code).toBe(CLOUD_SAVE_ERROR_CODES.INVALID_PAYLOAD);
    });
  });

  describe('PS-003: Autosave controller stale async protection & concurrency', () => {
    function createSampleSnapshot(level = 2) {
      return {
        isSandbox: false,
        playtimeMs: 30000,
        score: 450,
        gameState: {
          gameMode: GAME_MODES.STANDARD,
          isSandbox: false,
          currentLevel: level,
          levelsCompleted: level - 1,
          highestLevelReached: level,
          baseSeed: 77777,
          seed: 77777 + level,
          playerPos: { row: 1, col: 1 },
          health: 80,
          maxHealth: 100,
          battery: 70,
          maxBattery: 100,
          flareAmmo: 3,
          maxFlareAmmo: 6,
          chamberLoaded: true,
        },
      };
    }

    test('aborts without writing if session boundary occurs during connectivity check', async () => {
      const netDeferred = createDeferred();
      const writeAutosaveFn = jest.fn(async () => ({ ok: true, data: { slotId: 'autosave' } }));
      const onStatusChange = jest.fn();

      const controller = createAutosaveController({
        getLiveAuthContext: () => ({ isConfigured: true, uid: 'user-a' }),
        isOnlineFn: () => netDeferred.promise,
        writeAutosaveFn,
        enableNetInfoListener: false,
        onStatusChange,
      });

      const pending = controller.requestAutosave({
        trigger: AUTOSAVE_TRIGGERS.LEVEL_TRANSITION,
        checkpointKey: 'run1:lvl2',
        snapshot: createSampleSnapshot(2),
        isEligible: true,
        hasUnsavedChanges: true,
      });

      controller.markSessionBoundary({ resetCheckpointHistory: true });
      netDeferred.resolve(true);

      const res = await pending;
      expect(res.ok).toBe(false);
      expect(res.stale).toBe(true);
      expect(res.reason).toBe('session_changed');
      expect(writeAutosaveFn).not.toHaveBeenCalled();

      controller.dispose();
    });

    test('aborts without writing if autosave is disabled during connectivity check', async () => {
      const netDeferred = createDeferred();
      const writeAutosaveFn = jest.fn(async () => ({ ok: true, data: { slotId: 'autosave' } }));

      const controller = createAutosaveController({
        getLiveAuthContext: () => ({ isConfigured: true, uid: 'user-a' }),
        isOnlineFn: () => netDeferred.promise,
        writeAutosaveFn,
        enableNetInfoListener: false,
      });

      const pending = controller.requestAutosave({
        trigger: AUTOSAVE_TRIGGERS.LEVEL_TRANSITION,
        checkpointKey: 'run1:lvl2',
        snapshot: createSampleSnapshot(2),
        isEligible: true,
        hasUnsavedChanges: true,
      });

      controller.setEnabled(false);
      netDeferred.resolve(true);

      const res = await pending;
      expect(res.ok).toBe(false);
      expect(res.skipped).toBe(true);
      expect(res.reason).toBe('disabled');
      expect(writeAutosaveFn).not.toHaveBeenCalled();

      controller.dispose();
    });

    test('aborts without writing if account UID changes during connectivity check', async () => {
      const netDeferred = createDeferred();
      let liveUid = 'user-a';
      const writeAutosaveFn = jest.fn(async () => ({ ok: true, data: { slotId: 'autosave' } }));

      const controller = createAutosaveController({
        getLiveAuthContext: () => ({ isConfigured: true, uid: liveUid }),
        isOnlineFn: () => netDeferred.promise,
        writeAutosaveFn,
        enableNetInfoListener: false,
      });

      const pending = controller.requestAutosave({
        trigger: AUTOSAVE_TRIGGERS.LEVEL_TRANSITION,
        checkpointKey: 'run1:lvl2',
        snapshot: createSampleSnapshot(2),
        isEligible: true,
        hasUnsavedChanges: true,
      });

      liveUid = 'user-b';
      netDeferred.resolve(true);

      const res = await pending;
      expect(res.ok).toBe(false);
      expect(res.stale).toBe(true);
      expect(res.reason).toBe('account_changed');
      expect(writeAutosaveFn).not.toHaveBeenCalled();

      controller.dispose();
    });

    test('aborts without writing if autosave is disabled while checking existing autosave on account switch', async () => {
      const existingCheckDeferred = createDeferred();
      const writeAutosaveFn = jest.fn(async () => ({ ok: true, data: { slotId: 'autosave' } }));

      const controller = createAutosaveController({
        getLiveAuthContext: () => ({ isConfigured: true, uid: 'user-b' }),
        isOnlineFn: async () => true,
        checkExistingAutosaveFn: () => existingCheckDeferred.promise,
        writeAutosaveFn,
        enableNetInfoListener: false,
      });

      controller.syncAccount('user-a');
      controller.syncAccount('user-b', { protectExistingAutosave: true });

      const pending = controller.requestAutosave({
        trigger: AUTOSAVE_TRIGGERS.LEVEL_TRANSITION,
        checkpointKey: 'run1:lvl2',
        snapshot: createSampleSnapshot(2),
        isEligible: true,
        hasUnsavedChanges: true,
      });

      await new Promise((resolve) => setImmediate(resolve));
      controller.setEnabled(false);
      existingCheckDeferred.resolve({ ok: true, data: { exists: false } });

      const res = await pending;
      expect(res.ok).toBe(false);
      expect(res.stale).toBe(true);
      expect(res.reason).toBe('disabled');
      expect(writeAutosaveFn).not.toHaveBeenCalled();

      controller.dispose();
    });

    test('prevents overlapping writes and recovers after a retryable failure', async () => {
      const write1 = createDeferred();
      let callCount = 0;
      const writeAutosaveFn = jest.fn(() => {
        callCount += 1;
        if (callCount === 1) return write1.promise;
        return Promise.resolve({ ok: true, data: { slotId: 'autosave' } });
      });
      const statusEvents = [];
      let clock = 100000;

      const controller = createAutosaveController({
        getLiveAuthContext: () => ({ isConfigured: true, uid: 'user-a' }),
        isOnlineFn: async () => true,
        writeAutosaveFn,
        enableNetInfoListener: false,
        nowFn: () => clock,
        onStatusChange: (s) => statusEvents.push(s.status),
      });

      const first = controller.requestAutosave({
        trigger: AUTOSAVE_TRIGGERS.LEVEL_TRANSITION,
        checkpointKey: 'run1:lvl2',
        snapshot: createSampleSnapshot(2),
        isEligible: true,
        hasUnsavedChanges: true,
      });

      await new Promise((resolve) => setImmediate(resolve));
      expect(controller.isInFlight()).toBe(true);

      clock += 61000;
      const overlappingPeriodic = await controller.requestAutosave({
        trigger: AUTOSAVE_TRIGGERS.PERIODIC,
        snapshot: createSampleSnapshot(2),
        isEligible: true,
        hasUnsavedChanges: true,
      });
      expect(overlappingPeriodic.ok).toBe(false);
      expect(overlappingPeriodic.reason).toBe('in_flight');

      write1.resolve({
        ok: false,
        error: { code: CLOUD_SAVE_ERROR_CODES.UNAVAILABLE, message: 'temp', retryable: true },
      });
      const firstRes = await first;
      expect(firstRes.ok).toBe(false);
      expect(controller.hasUnconfirmedCheckpoint()).toBe(true);
      expect(statusEvents).toContain(AUTOSAVE_STATUS.FAILED);

      clock += 6000;
      const retryRes = await controller.requestAutosave({
        trigger: AUTOSAVE_TRIGGERS.PERIODIC,
        snapshot: createSampleSnapshot(2),
        isEligible: true,
        hasUnsavedChanges: true,
      });
      expect(retryRes.ok).toBe(true);
      expect(controller.hasUnconfirmedCheckpoint()).toBe(false);
      expect(statusEvents).toContain(AUTOSAVE_STATUS.SAVED);

      controller.dispose();
    });
  });

  describe('PS-004: AsyncStorage failure reporting in persistence.js', () => {
    test('setPendingSettingsSyncUid reports saved: false when AsyncStorage.setItem fails', async () => {
      AsyncStorage.setItem.mockRejectedValueOnce(new Error('disk full'));
      const res = await setPendingSettingsSyncUid('user-sync-1');
      expect(res).toEqual({ uid: 'user-sync-1', saved: false });
    });

    test('setPendingSettingsSyncUid reports saved: true when all writes succeed', async () => {
      const res = await setPendingSettingsSyncUid('user-sync-2');
      expect(res).toEqual({ uid: 'user-sync-2', saved: true });
    });

    test('clearPendingSettingsSyncUid reports cleared: false when removeItem or setItem fails', async () => {
      AsyncStorage.removeItem.mockRejectedValueOnce(new Error('io error'));
      const res1 = await clearPendingSettingsSyncUid();
      expect(res1).toEqual({ uid: null, cleared: false });

      AsyncStorage.removeItem.mockResolvedValueOnce(undefined);
      AsyncStorage.setItem.mockRejectedValueOnce(new Error('io error'));
      const res2 = await clearPendingSettingsSyncUid();
      expect(res2).toEqual({ uid: null, cleared: false });
    });

    test('clearPendingSettingsSyncUid reports cleared: true when both operations succeed', async () => {
      const res = await clearPendingSettingsSyncUid();
      expect(res).toEqual({ uid: null, cleared: true });
    });

    test('savePersistedSettings reports saved: false on storage failure and true on success', async () => {
      AsyncStorage.setItem.mockRejectedValueOnce(new Error('write failed'));
      const failed = await savePersistedSettings({ gameplay: { autosaveEnabled: false } });
      expect(failed.saved).toBe(false);
      expect(failed.settings.gameplay.autosaveEnabled).toBe(false);

      const ok = await savePersistedSettings({ gameplay: { autosaveEnabled: true } });
      expect(ok.saved).toBe(true);
      expect(ok.settings.gameplay.autosaveEnabled).toBe(true);
    });
  });

  describe('Cloud save validation & atomic restoration guarantees', () => {
    test('rejects unsupported schema version, sandbox mode, and non-finite vitals', () => {
      const mazeScene = createBaseMazeScene(1, 55555);
      const baseProgress = createInitialAndroidSessionProgress(mazeScene);
      const liveState = buildLiveGameplaySaveState({
        mazeSceneData: mazeScene,
        sessionProgress: baseProgress,
      });
      const validDoc = buildValidSaveDocumentFromGameState(liveState);
      expect(validateCloudSaveDocument(validDoc, 'slot_1', 'manual').ok).toBe(true);

      const badSchema = { ...validDoc, schemaVersion: 999 };
      expect(validateCloudSaveDocument(badSchema, 'slot_1', 'manual').ok).toBe(false);
      expect(
        reconstructGameStateFromCloudSave(badSchema, {
          adapters: createAndroidRestorationAdapters(),
        }).ok
      ).toBe(false);

      const sandboxDoc = {
        ...validDoc,
        gameState: { ...validDoc.gameState, gameMode: GAME_MODES.SANDBOX, isSandbox: true },
      };
      expect(validateCloudSaveDocument(sandboxDoc, 'slot_1', 'manual').ok).toBe(false);

      const nanHealthDoc = {
        ...validDoc,
        gameState: { ...validDoc.gameState, health: Number.NaN },
      };
      expect(validateCloudSaveDocument(nanHealthDoc, 'slot_1', 'manual').ok).toBe(false);
    });

    test('fails atomically without calling seedRestoredState on invalid wall coordinates', () => {
      const mazeScene = createBaseMazeScene(1, 66666);
      const wallCell = findWallCell(mazeScene.maze);
      const baseProgress = createInitialAndroidSessionProgress(mazeScene);
      const liveState = buildLiveGameplaySaveState({
        mazeSceneData: mazeScene,
        sessionProgress: { ...baseProgress, playerPos: wallCell },
      });
      const doc = buildValidSaveDocumentFromGameState(liveState);
      const seedRestoredState = jest.fn();

      const res = seedRestoredGameState(doc, {
        adapters: createAndroidRestorationAdapters({
          onApplyRestoredSave: seedRestoredState,
        }),
      });

      expect(res.ok).toBe(false);
      expect(res.error.code).toBe(
        CLOUD_SAVE_RESTORATION_ERROR_CODES.INVALID_PLAYER_POSITION
      );
      expect(seedRestoredState).not.toHaveBeenCalled();
    });

    test('rejects mismatched collectible IDs without invoking seedRestoredState', () => {
      const mazeScene = createBaseMazeScene(1, 77777);
      const baseProgress = createInitialAndroidSessionProgress(mazeScene);
      const liveState = buildLiveGameplaySaveState({
        mazeSceneData: mazeScene,
        sessionProgress: {
          ...baseProgress,
          playerPos: findWalkableCell(mazeScene.maze),
          items: [{ id: 'bogus_item_from_other_seed', type: 'soul_shards' }],
        },
      });
      const doc = buildValidSaveDocumentFromGameState(liveState);
      const seedRestoredState = jest.fn();

      const res = seedRestoredGameState(doc, {
        adapters: createAndroidRestorationAdapters({
          onApplyRestoredSave: seedRestoredState,
        }),
      });

      expect(res.ok).toBe(false);
      expect(res.error.code).toBe(
        CLOUD_SAVE_RESTORATION_ERROR_CODES.COLLECTIBLE_MISMATCH
      );
      expect(seedRestoredState).not.toHaveBeenCalled();
    });
  });

  describe('Sandbox configuration resilience & storage isolation', () => {
    test('loadSandboxConfigAsync falls back to defaults on malformed JSON or storage errors', async () => {
      const defaults = createDefaultSandboxConfig();

      const badJsonStorage = {
        getItem: jest.fn(async () => '{not valid json'),
        setItem: jest.fn(async () => undefined),
      };
      const loadedBad = await loadSandboxConfigAsync(badJsonStorage);
      expect(loadedBad).toEqual(defaults);

      const throwingStorage = {
        getItem: jest.fn(async () => {
          throw new Error('storage down');
        }),
        setItem: jest.fn(async () => undefined),
      };
      const loadedThrown = await loadSandboxConfigAsync(throwingStorage);
      expect(loadedThrown).toEqual(defaults);
    });

    test('saveSandboxConfigAsync isolates sandbox key from Adventure storage keys and reports failures', async () => {
      const adventureKeys = new Set(Object.values(STORAGE_KEYS));
      expect(adventureKeys.has(SANDBOX_STORAGE_KEY)).toBe(false);

      const okStorage = {
        getItem: jest.fn(async () => null),
        setItem: jest.fn(async () => undefined),
      };
      const savedOk = await saveSandboxConfigAsync(createDefaultSandboxConfig(), okStorage);
      expect(savedOk.saved).toBe(true);
      expect(okStorage.setItem).toHaveBeenCalledWith(
        SANDBOX_STORAGE_KEY,
        expect.any(String)
      );

      const failStorage = {
        getItem: jest.fn(async () => null),
        setItem: jest.fn(async () => {
          throw new Error('quota exceeded');
        }),
      };
      const savedFail = await saveSandboxConfigAsync(createDefaultSandboxConfig(), failStorage);
      expect(savedFail.saved).toBe(false);
    });

    test('normalizeSandboxConfig safely handles malformed and out-of-range inputs', () => {
      const result = normalizeSandboxConfig({
        mode: 'invalid-mode',
        level: 99999,
        seed: '   ',
        enemies: { maxCount: -50 },
      });
      expect(result).toBeTruthy();
      expect(result.config).toBeTruthy();
      expect(result.config.version).toBeDefined();
      expect(result.config.mode).toBe('sandbox');
    });
  });
});
