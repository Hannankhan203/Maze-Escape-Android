const mockBuildState = {
  buildMazeScene: jest.fn(),
  buildMazeSceneAsync: jest.fn(),
  areMazeScenePresetTexturesCached: jest.fn(() => true),
  playerControllers: [],
  playerControllerShouldThrow: false,
};

jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(async () => null),
  setItem: jest.fn(async () => undefined),
  removeItem: jest.fn(async () => undefined),
}));

jest.mock('three', () => {
  const vec3 = class Vector3 {
    constructor(x = 0, y = 0, z = 0) {
      this.x = x;
      this.y = y;
      this.z = z;
    }
    set(x, y, z) {
      this.x = x;
      this.y = y;
      this.z = z;
      return this;
    }
    copy(v) {
      this.x = v.x;
      this.y = v.y;
      this.z = v.z;
      return this;
    }
    clone() {
      return new Vector3(this.x, this.y, this.z);
    }
  };
  return {
    ACESFilmicToneMapping: 4,
    SRGBColorSpace: 'srgb',
    PCFShadowMap: 1,
    LinearFilter: 1006,
    RGBAFormat: 1023,
    HalfFloatType: 1016,
    DoubleSide: 2,
    NoBlending: 0,
    Vector2: class Vector2 {},
    Vector3: vec3,
    Quaternion: class Quaternion {},
    Matrix4: class Matrix4 {},
    Color: class Color {
      constructor(v) {
        this.v = v;
      }
    },
    Group: class Group {
      constructor() {
        this.children = [];
      }
      add(c) {
        this.children.push(c);
      }
      remove(c) {
        this.children = this.children.filter((x) => x !== c);
      }
    },
    Scene: class Scene {},
    PerspectiveCamera: class PerspectiveCamera {},
    OrthographicCamera: class OrthographicCamera {},
    MathUtils: {
      degToRad: (d) => (d * Math.PI) / 180,
      radToDeg: (r) => (r * 180) / Math.PI,
      clamp: (v, lo, hi) => Math.max(lo, Math.min(hi, v)),
    },
  };
});

jest.mock('../../src/game/three/buildMazeScene', () => ({
  areMazeScenePresetTexturesCached: (...args) =>
    mockBuildState.areMazeScenePresetTexturesCached(...args),
  buildMazeScene: (...args) => mockBuildState.buildMazeScene(...args),
  buildMazeSceneAsync: (...args) => mockBuildState.buildMazeSceneAsync(...args),
}));

jest.mock('../../src/game/three/buildPlayer', () => ({
  DEFAULT_PLAYER_MODEL_CONFIG: {},
  FP_EMBODIED_BODY_REAR_OFFSET: 0,
  PLAYER_PRESENTATION_MODES: {
    THIRD_PERSON: 'third-person',
    FIRST_PERSON: 'first-person',
  },
  resolvePlayerStartOrientation: jest.fn(() => ({ yaw: 0 })),
}));

jest.mock('../../src/game/three/PlayerController', () => ({
  DEFAULT_PLAYER_MOVEMENT_CONFIG: {},
  PLAYER_ROTATION_MODES: {
    FREE_LOOK: 'free-look',
    FOLLOW: 'follow',
  },
  PlayerController: class MockPlayerController {
    constructor(options) {
      if (mockBuildState.playerControllerShouldThrow) {
        throw new Error('PlayerController init failed');
      }
      this.options = options;
      this.disposed = false;
      this.dispose = jest.fn(() => {
        this.disposed = true;
      });
      mockBuildState.playerControllers.push(this);
    }
  },
}));

jest.mock('../../src/game/three/EnemyAgent', () => ({
  ENEMY_STATES: {},
  ENEMY_TYPES: {},
}));

jest.mock('../../src/game/three/CameraRig', () => ({
  CameraRig: class MockCameraRig {},
  THIRD_PERSON_CAMERA_MODES: { FREE_LOOK: 'free-look', FOLLOW: 'follow' },
}));

jest.mock('../../src/game/three/glRendererAdapter', () => ({
  createExpoWebGLRenderer: jest.fn(),
}));

jest.mock('../../src/game/three/HorrorDirector', () => ({
  HORROR_EVENT_TYPES: {},
  HorrorDirector: class MockHorrorDirector {},
}));

jest.mock('../../src/game/three/hiding/HidingControllerEngineBridge', () => ({
  HidingControllerEngineBridge: class MockHidingBridge {},
}));

jest.mock('../../src/game/three/hiding/HidingInteractionCoordinator', () => ({
  HidingInteractionCoordinator: class MockHidingCoordinator {},
}));

jest.mock('../../src/game/three/hazards/controllers', () => ({
  CeilingRubbleController: class {},
  ElectricalWiringController: class {},
  FallingPipesController: class {},
  FallingSuspendedMachineryController: class {},
  FallingVentilationDuctController: class {},
  FallingWaterTankController: class {},
  FloorGrateController: class {},
  RUBBLE_HANDLING_CONSTANTS: {},
  RottenFurnitureController: class {},
  SteamRepairController: class {},
  WallCollapseController: class {},
}));

jest.mock('../../src/game/audio/ElevatorAudioController', () => ({
  ELEVATOR_AUDIO_CUES: {},
}));

jest.mock('../../src/game/sequences/ElevatorExitSequence', () => ({
  ElevatorExitSequence: class {},
}));

jest.mock('../../src/game/sequences/ElevatorExtractionSequence', () => ({
  ElevatorExtractionSequence: class {},
}));

jest.mock('../../src/game/three/staminaHudUtils', () => ({
  buildStaminaHudSnapshot: jest.fn(() => ({})),
  shouldPublishStaminaHudSnapshot: jest.fn(() => false),
}));

import {
  runChunkedRowsAsync,
  yieldToEventLoop,
} from '../../src/game/three/sharedResources';
import { NativeSceneSession } from '../../src/game/three/NativeSceneSession';

function createDeferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function makeMazeData(level, seed = `seed-${level}`) {
  return {
    maze: {
      level,
      seed,
      grid: [
        [1, 1, 1],
        [1, 0, 1],
        [1, 1, 1],
      ],
    },
    metadata: { level, seed },
  };
}

function makeController(label) {
  return {
    label,
    playerGroup: null,
    elevatorSceneryGroup: null,
    propColliders: null,
    disposed: false,
    dispose: jest.fn(function dispose() {
      this.disposed = true;
    }),
    applyConfig: jest.fn(),
    collectPresetTextures: jest.fn(() => []),
  };
}

function makeSessionHarness(activeController = makeController('active')) {
  const session = Object.create(NativeSceneSession.prototype);
  session.isDisposed = false;
  session._initialized = true;
  session.scene = { fog: { density: 0.01 } };
  session.renderer = {};
  session._renderConfig = {
    presetId: 'performance',
    pixelRatioCap: 1,
    cameraRig: { thirdPersonMode: 'free-look' },
  };
  session._renderConfigInput = { qualityPreset: 'performance' };
  session._appliedPresetId = 'performance';
  session._isSwappingMaze = false;
  session._mazeSwapVersion = 0;
  session._flashlightActive = false;
  session._battery = 100;
  session.mazeController = activeController;
  session.playerController = { dispose: jest.fn() };
  session.mazeSceneData = makeMazeData(1);
  session._activeSceneRunId = 1;
  session._preuploadTexturesInSlicesAsync = jest.fn(async () => ({
    completed: true,
    uploadedAny: false,
  }));
  session._commitMazeSwap = jest.fn(
    (nextMazeSceneData, options, _built, _stage, _target, nextCtrl, nextPlayer) => {
      session.mazeSceneData = nextMazeSceneData;
      session.mazeController = nextCtrl;
      session.playerController = nextPlayer;
      if (options?.runId !== undefined) {
        session._activeSceneRunId = options.runId;
      }
      return true;
    }
  );
  return session;
}

describe('cooperative async scheduling primitives (sharedResources)', () => {
  it('yields via a macrotask turn rather than resolving synchronously', async () => {
    const order = [];
    const yieldPromise = yieldToEventLoop().then(() => {
      order.push('after-yield');
    });
    Promise.resolve().then(() => {
      order.push('microtask');
    });
    order.push('sync');

    await yieldPromise;
    expect(order).toEqual(['sync', 'microtask', 'after-yield']);
  });

  it('processes all rows cooperatively and allows interleaved event-loop work', async () => {
    const processed = [];
    let interleavedFired = false;
    setTimeout(() => {
      interleavedFired = true;
    }, 0);

    const completed = await runChunkedRowsAsync(
      24,
      (start, end) => {
        for (let r = start; r < end; r += 1) {
          processed.push(r);
        }
      },
      { budgetMs: 2, maxRowsPerSlice: 6, stepRows: 2 }
    );

    expect(completed).toBe(true);
    expect(interleavedFired).toBe(true);
    expect(processed).toHaveLength(24);
    expect(processed[0]).toBe(0);
    expect(processed[23]).toBe(23);
  });

  it('stops promptly when cancelled mid-workload without processing remaining rows', async () => {
    let cancelled = false;
    const processed = [];

    const completed = await runChunkedRowsAsync(
      40,
      (start, end) => {
        for (let r = start; r < end; r += 1) {
          processed.push(r);
        }
        if (end >= 8) {
          cancelled = true;
        }
      },
      {
        budgetMs: 2,
        maxRowsPerSlice: 8,
        stepRows: 4,
        shouldCancel: () => cancelled,
      }
    );

    expect(completed).toBe(false);
    expect(processed).toHaveLength(8);
  });
});

describe('NativeSceneSession cooperative setMazeAsync and synchronous setMaze', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockBuildState.playerControllers = [];
    mockBuildState.playerControllerShouldThrow = false;
    mockBuildState.areMazeScenePresetTexturesCached.mockReturnValue(true);
  });

  it('completes asynchronous maze rebuild with expected controller and active runId', async () => {
    const active = makeController('level-1');
    const replacement = makeController('level-2');
    const session = makeSessionHarness(active);
    const nextData = makeMazeData(2);

    mockBuildState.buildMazeSceneAsync.mockResolvedValueOnce(replacement);

    const result = await session.setMazeAsync(nextData, { runId: 2 });

    expect(result).toEqual({ ok: true, status: 'swapped' });
    expect(mockBuildState.buildMazeSceneAsync).toHaveBeenCalledTimes(1);
    expect(mockBuildState.buildMazeScene).not.toHaveBeenCalled();
    expect(session._commitMazeSwap).toHaveBeenCalledTimes(1);
    expect(session.mazeController).toBe(replacement);
    expect(session._activeSceneRunId).toBe(2);
    expect(session._isSwappingMaze).toBe(false);
  });

  it('invalidates an older overlapping rebuild (e.g. restart or cloud-save restore) and disposes its abandoned controller', async () => {
    const active = makeController('initial');
    const staleCtrl = makeController('stale-restart');
    const winningCtrl = makeController('cloud-restore');
    const session = makeSessionHarness(active);

    const staleDeferred = createDeferred();
    const winningDeferred = createDeferred();
    let capturedStaleCancel = null;

    mockBuildState.buildMazeSceneAsync
      .mockImplementationOnce((_scene, _cfg, _data, opts) => {
        capturedStaleCancel = opts.shouldCancel;
        return staleDeferred.promise;
      })
      .mockImplementationOnce(() => winningDeferred.promise);

    const stalePromise = session.setMazeAsync(makeMazeData(2, 'restart-seed'), {
      runId: 2,
    });
    const winningPromise = session.setMazeAsync(makeMazeData(4, 'cloud-seed'), {
      runId: 3,
    });

    // Older swap must already see itself as cancelled before it even resolves.
    expect(capturedStaleCancel()).toBe(true);

    staleDeferred.resolve(staleCtrl);
    const staleResult = await stalePromise;
    expect(staleResult).toEqual({ ok: false, status: 'cancelled' });
    expect(staleCtrl.dispose).toHaveBeenCalledTimes(1);
    expect(active.applyConfig).toHaveBeenCalledTimes(1);
    expect(session._commitMazeSwap).not.toHaveBeenCalled();
    expect(session.mazeController).toBe(active);

    winningDeferred.resolve(winningCtrl);
    const winningResult = await winningPromise;
    expect(winningResult).toEqual({ ok: true, status: 'swapped' });
    expect(session._commitMazeSwap).toHaveBeenCalledTimes(1);
    expect(session.mazeController).toBe(winningCtrl);
    expect(session._activeSceneRunId).toBe(3);
  });

  it('handles external cancellation during texture pre-upload without committing an obsolete maze', async () => {
    const active = makeController('active');
    const candidate = makeController('candidate');
    const session = makeSessionHarness(active);
    let cancelled = false;

    mockBuildState.buildMazeSceneAsync.mockResolvedValueOnce(candidate);
    session._preuploadTexturesInSlicesAsync.mockImplementationOnce(async () => {
      cancelled = true;
      return { completed: false, uploadedAny: false };
    });

    const result = await session.setMazeAsync(makeMazeData(3), {
      runId: 5,
      shouldCancel: () => cancelled,
    });

    expect(result).toEqual({ ok: false, status: 'cancelled' });
    expect(candidate.dispose).toHaveBeenCalledTimes(1);
    expect(session._commitMazeSwap).not.toHaveBeenCalled();
    expect(session.mazeController).toBe(active);
  });

  it('preserves the active scene and rolls back candidate resources when async generation or PlayerController fails', async () => {
    const active = makeController('active');
    const session = makeSessionHarness(active);

    mockBuildState.buildMazeSceneAsync.mockRejectedValueOnce(
      new Error('procedural build boom')
    );

    const buildFailResult = await session.setMazeAsync(makeMazeData(2), { runId: 2 });
    expect(buildFailResult.ok).toBe(false);
    expect(buildFailResult.status).toBe('failed');
    expect(session.mazeController).toBe(active);
    expect(session._commitMazeSwap).not.toHaveBeenCalled();
    expect(session._isSwappingMaze).toBe(false);

    const candidate = makeController('candidate');
    mockBuildState.buildMazeSceneAsync.mockResolvedValueOnce(candidate);
    mockBuildState.playerControllerShouldThrow = true;

    const playerFailResult = await session.setMazeAsync(makeMazeData(3), { runId: 3 });
    expect(playerFailResult.ok).toBe(false);
    expect(playerFailResult.status).toBe('failed');
    expect(candidate.dispose).toHaveBeenCalledTimes(1);
    expect(active.applyConfig).toHaveBeenCalled();
    expect(session.mazeController).toBe(active);
    expect(session._commitMazeSwap).not.toHaveBeenCalled();
  });

  it('invalidates an in-flight async swap when a synchronous setMaze() runs and preserves sync behavior', async () => {
    const active = makeController('active');
    const staleAsyncCtrl = makeController('stale-async');
    const syncCtrl = makeController('sync-win');
    const session = makeSessionHarness(active);

    const deferred = createDeferred();
    mockBuildState.buildMazeSceneAsync.mockImplementationOnce(() => deferred.promise);
    mockBuildState.buildMazeScene.mockReturnValueOnce(syncCtrl);

    const asyncPromise = session.setMazeAsync(makeMazeData(2), { runId: 2 });
    const syncOk = session.setMaze(makeMazeData(5), { runId: 5 });

    expect(syncOk).toBe(true);
    expect(session.mazeController).toBe(syncCtrl);
    expect(session._activeSceneRunId).toBe(5);

    deferred.resolve(staleAsyncCtrl);
    const asyncResult = await asyncPromise;
    expect(asyncResult).toEqual({ ok: false, status: 'cancelled' });
    expect(staleAsyncCtrl.dispose).toHaveBeenCalledTimes(1);
    expect(session.mazeController).toBe(syncCtrl);
    expect(session._commitMazeSwap).toHaveBeenCalledTimes(1);
  });

  it('returns failed cleanly for invalid maze data or disposed session', async () => {
    const session = makeSessionHarness();
    expect(await session.setMazeAsync(null)).toEqual({ ok: false, status: 'failed' });
    expect(session.setMaze(null)).toBe(false);

    session.isDisposed = true;
    expect(await session.setMazeAsync(makeMazeData(2))).toEqual({
      ok: false,
      status: 'failed',
    });
    expect(session.setMaze(makeMazeData(2))).toBe(false);
  });
});
