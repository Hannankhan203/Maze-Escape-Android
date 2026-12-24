import AsyncStorage from '@react-native-async-storage/async-storage';

const mockPerfTestState = {
  devicePixelRatio: 2,
  platformOS: 'android',
  rendererInfoMode: 'normal', // 'normal' | 'missing' | 'throwing'
  rendererInstance: null,
  createdRenderTargets: [],
  buildMazeScene: jest.fn(),
  buildMazeSceneAsync: jest.fn(),
  areMazeScenePresetTexturesCached: jest.fn(() => true),
};

jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(async () => null),
  setItem: jest.fn(async () => undefined),
  removeItem: jest.fn(async () => undefined),
}));

jest.mock('react-native', () => ({
  Platform: {
    get OS() {
      return mockPerfTestState.platformOS;
    },
  },
  PixelRatio: {
    get: () => mockPerfTestState.devicePixelRatio,
  },
}));

jest.mock('three', () => {
  class Vector2 {
    constructor(x = 0, y = 0) {
      this.x = x;
      this.y = y;
    }
    set(x, y) {
      this.x = x;
      this.y = y;
      return this;
    }
  }
  class Vector3 {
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
  }
  class Euler {
    constructor() {
      this.x = 0;
      this.y = 0;
      this.z = 0;
      this.order = 'YXZ';
    }
  }
  class MockBufferAttribute {
    constructor(array, itemSize) {
      this.array = array;
      this.itemSize = itemSize;
    }
  }
  class MockBufferGeometry {
    constructor() {
      this.attributes = {};
      this.disposed = false;
    }
    setAttribute(name, attr) {
      this.attributes[name] = attr;
    }
    dispose() {
      this.disposed = true;
    }
  }
  class MockMeshBasicMaterial {
    constructor(options = {}) {
      Object.assign(this, options);
      this.needsUpdate = false;
      this.disposed = false;
    }
    dispose() {
      this.disposed = true;
    }
  }
  class MockMesh {
    constructor(geometry, material) {
      this.geometry = geometry;
      this.material = material;
      this.name = '';
      this.frustumCulled = true;
      this.matrixAutoUpdate = true;
      this.updateMatrix = jest.fn();
    }
  }
  class MockOrthographicCamera {
    constructor() {
      this.matrixAutoUpdate = true;
      this.updateProjectionMatrix = jest.fn();
      this.updateMatrixWorld = jest.fn();
    }
  }
  class MockPerspectiveCamera {
    constructor(fov = 72, aspect = 16 / 9, near = 0.06, far = 96) {
      this.fov = fov;
      this.aspect = aspect;
      this.near = near;
      this.far = far;
      this.position = new Vector3();
      this.rotation = new Euler();
      this.children = [];
      this.parent = null;
      this.updateProjectionMatrix = jest.fn();
      this.updateMatrixWorld = jest.fn();
    }
    add(child) {
      this.children.push(child);
      if (child && typeof child === 'object') child.parent = this;
    }
    remove(child) {
      this.children = this.children.filter((c) => c !== child);
      if (child && typeof child === 'object') child.parent = null;
    }
    clear() {
      this.children.length = 0;
    }
  }
  class MockColor {
    constructor(hex) {
      this.hex = hex;
    }
  }
  class MockScene {
    constructor() {
      this.background = null;
      this.fog = null;
      this.matrixWorldAutoUpdate = true;
      this.children = [];
      this.updateMatrixWorld = jest.fn();
    }
    add(obj) {
      this.children.push(obj);
      if (obj && typeof obj === 'object') obj.parent = this;
    }
    remove(obj) {
      this.children = this.children.filter((c) => c !== obj);
      if (obj && typeof obj === 'object') obj.parent = null;
    }
    clear() {
      this.children.length = 0;
    }
  }
  class MockWebGLRenderTarget {
    constructor(width, height, options = {}) {
      this.width = width;
      this.height = height;
      this.options = options;
      this.texture = { name: '', type: options.type ?? 1016 };
      this.disposed = false;
      this.setSize = jest.fn((w, h) => {
        this.width = w;
        this.height = h;
      });
      this.dispose = jest.fn(() => {
        this.disposed = true;
      });
      mockPerfTestState.createdRenderTargets.push(this);
    }
  }
  class MockWebGLRenderer {
    constructor() {
      this.outputColorSpace = null;
      this.toneMapping = null;
      this.toneMappingExposure = 1;
      this.shadowMap = {
        enabled: false,
        type: null,
        autoUpdate: true,
        needsUpdate: false,
      };
      this.capabilities = { isWebGL2: true, precision: 'mediump' };
      this.extensions = { has: jest.fn(() => true) };
      this.renderLists = { dispose: jest.fn() };
      this.setClearColor = jest.fn();
      this.clear = jest.fn();
      this.setPixelRatio = jest.fn();
      this.setSize = jest.fn();
      this.setViewport = jest.fn();
      this.setScissorTest = jest.fn();
      this.compile = jest.fn();
      this.dispose = jest.fn();
      this.setRenderTarget = jest.fn();
      this.getContextAttributes = jest.fn(() => ({ antialias: false }));

      if (mockPerfTestState.rendererInfoMode === 'missing') {
        this.info = undefined;
      } else if (mockPerfTestState.rendererInfoMode === 'throwing') {
        Object.defineProperty(this, 'info', {
          get() {
            throw new Error('renderer.info unavailable');
          },
        });
      } else {
        this.info = {
          render: { calls: 0, triangles: 0, points: 0, lines: 0 },
          memory: { geometries: 14, textures: 5 },
          programs: [{}, {}, {}],
        };
      }

      this.render = jest.fn((sceneObj) => {
        if (mockPerfTestState.rendererInfoMode === 'normal' && this.info) {
          const isPresentScene = Boolean(
            sceneObj?.children?.some?.(
              (c) => c?.name === 'native-scaled-present-triangle'
            )
          );
          if (isPresentScene) {
            this.info.render = { calls: 1, triangles: 1, points: 0, lines: 0 };
          } else {
            this.info.render = {
              calls: 27,
              triangles: 4812,
              points: 0,
              lines: 0,
            };
          }
        }
      });

      mockPerfTestState.rendererInstance = this;
    }
  }

  return {
    ACESFilmicToneMapping: 4,
    NoToneMapping: 0,
    LinearToneMapping: 1,
    ReinhardToneMapping: 2,
    CineonToneMapping: 3,
    AgXToneMapping: 6,
    NeutralToneMapping: 7,
    SRGBColorSpace: 'srgb',
    PCFShadowMap: 1,
    LinearFilter: 1006,
    RGBAFormat: 1023,
    HalfFloatType: 1016,
    UnsignedByteType: 1009,
    FloatType: 1015,
    DoubleSide: 2,
    NoBlending: 0,
    Vector2,
    Vector3,
    Quaternion: class Quaternion {},
    Matrix4: class Matrix4 {},
    MathUtils: {
      degToRad: (d) => (d * Math.PI) / 180,
      radToDeg: (r) => (r * 180) / Math.PI,
      clamp: (v, lo, hi) => Math.max(lo, Math.min(hi, v)),
    },
    BufferAttribute: MockBufferAttribute,
    BufferGeometry: MockBufferGeometry,
    MeshBasicMaterial: MockMeshBasicMaterial,
    Mesh: MockMesh,
    OrthographicCamera: MockOrthographicCamera,
    PerspectiveCamera: MockPerspectiveCamera,
    Color: MockColor,
    Scene: MockScene,
    Group: class Group {
      constructor() {
        this.children = [];
        this.position = new Vector3();
        this.rotation = new Euler();
      }
      add(c) {
        this.children.push(c);
      }
      remove(c) {
        this.children = this.children.filter((x) => x !== c);
      }
      updateMatrixWorld() {}
    },
    WebGLRenderer: MockWebGLRenderer,
    WebGLRenderTarget: MockWebGLRenderTarget,
  };
});

jest.mock('../../src/game/three/buildMazeScene', () => ({
  areMazeScenePresetTexturesCached: (...args) =>
    mockPerfTestState.areMazeScenePresetTexturesCached(...args),
  buildMazeScene: (...args) => mockPerfTestState.buildMazeScene(...args),
  buildMazeSceneAsync: (...args) =>
    mockPerfTestState.buildMazeSceneAsync(...args),
}));

jest.mock('../../src/game/three/buildPlayer', () => ({
  DEFAULT_PLAYER_MODEL_CONFIG: { height: 1.75 },
  FP_EMBODIED_BODY_REAR_OFFSET: 0,
  PLAYER_PRESENTATION_MODES: {
    THIRD_PERSON: 'third-person',
    FIRST_PERSON: 'first-person',
  },
  resolvePlayerStartOrientation: jest.fn(() => ({ yaw: 0 })),
}));

jest.mock('../../src/game/three/PlayerController', () => ({
  DEFAULT_PLAYER_MOVEMENT_CONFIG: { walkSpeed: 5.5, radius: 0.28 },
  PLAYER_ROTATION_MODES: { FREE_LOOK: 'free-look', FOLLOW: 'follow' },
  PlayerController: class MockPlayerController {
    constructor() {
      this.yaw = 0;
      this.stamina = 100;
      this.maxStamina = 100;
      this.isExhausted = false;
      this.config = { walkSpeed: 5.5, radius: 0.28 };
      this.disposed = false;
    }
    setMovementLocked() {}
    setIgnorePropColliders() {}
    setRotationMode() {}
    setVerticalGroundingSuppressed() {}
    isVerticalGroundingSuppressed() {
      return false;
    }
    setPosition() {}
    setYaw() {}
    resetInput() {}
    resetVerticalState() {}
    resetHazardModifier() {}
    applyHazardSlowdown() {}
    syncCoupledDisplacement() {}
    restoreSnapshot() {}
    getMovementSpeedMultiplier() {
      return 1;
    }
    getTraversalState() {
      return { grounded: true, onSlope: false };
    }
    getCurrentCell() {
      return { row: 1, col: 1 };
    }
    getPosition(out = { x: 0, y: 0, z: 0 }) {
      out.x = 0;
      out.y = 0;
      out.z = 0;
      return out;
    }
    getMoveDirection(out = { x: 0, z: 0 }) {
      out.x = 0;
      out.z = -1;
      return out;
    }
    update(_dt, _input, _basis, _opts) {
      return { moved: false, actualSpeed: 0, isSprinting: false, position: { x: 0, y: 0, z: 0 } };
    }
    getSnapshot() {
      return { position: { x: 0, y: 0, z: 0 }, yaw: 0 };
    }
    dispose() {
      this.disposed = true;
    }
  },
}));

jest.mock('../../src/game/three/CameraRig', () => ({
  THIRD_PERSON_CAMERA_MODES: { FREE_LOOK: 'free-look', FOLLOW: 'follow' },
  CameraRig: class MockCameraRig {
    constructor() {
      this.isDisposed = false;
      this._sweepClearFraction = 1;
    }
    isFirstPerson() {
      return true;
    }
    isTransitioning() {
      return false;
    }
    isFirstPersonSettling() {
      return false;
    }
    isFreeLookActive() {
      return false;
    }
    getMode() {
      return 'first-person';
    }
    setMode() {}
    setThirdPersonMode() {}
    getCameraLookYaw() {
      return 0;
    }
    getCameraLookPitch() {
      return 0;
    }
    getOrbitAngles() {
      return { yaw: 0, pitch: 0 };
    }
    getEyeWorldPosition(out = { x: 0, y: 1.6, z: 0 }) {
      out.x = 0;
      out.y = 1.6;
      out.z = 0;
      return out;
    }
    getFirstPersonHazardEyeOffset() {
      return 0;
    }
    setFirstPersonHazardEyeOffset() {}
    setHidingState() {}
    setWeaponAimWeight() {}
    setCharacterYaw() {}
    setArrivalCameraPose() {}
    restoreState() {}
    updateHidingPoseHeights() {}
    updateSettings() {}
    applyLookDelta() {}
    cycleCameraDistance() {}
    setMaze() {}
    clearHidingState() {}
    clearArrivalCameraPose() {}
    setInitialOrbitFromPose() {}
    setLookDirection() {}
    setPlayerAnchor() {}
    setShakePitch() {}
    setShakeRoll() {}
    snap() {}
    update() {}
    getMovementBasis(out) {
      return out;
    }
    getCameraForwardVector(out) {
      return out;
    }
    getState() {
      return { mode: 'first-person' };
    }
    dispose() {
      this.isDisposed = true;
    }
  },
}));

jest.mock('../../src/game/three/HorrorDirector', () => ({
  HORROR_EVENT_TYPES: {},
  HorrorDirector: class MockHorrorDirector {
    constructor() {
      this.isDisposed = false;
      this._tensionLevel = 0;
    }
    setScene() {}
    setEnvironment() {}
    setMaze() {}
    setLightEffectsSuppressed() {}
    setPaused() {}
    update() {}
    updateConfig() {}
    triggerEvent() {}
    getConfig() {
      return {};
    }
    getState() {
      return {};
    }
    reset() {}
    onGameOver() {}
    getActiveLightScale() {
      return 1;
    }
    isLightsModified() {
      return false;
    }
    dispose() {
      this.isDisposed = true;
    }
  },
}));

jest.mock('../../src/game/three/hiding/HidingControllerEngineBridge', () => ({
  HidingControllerEngineBridge: class {
    emitHidingAudioEvent() {}
    dispose() {
      this.isDisposed = true;
    }
  },
}));

jest.mock('../../src/game/three/hiding/HidingInteractionCoordinator', () => ({
  HidingInteractionCoordinator: class {
    isActive() {
      return false;
    }
    isBlockingMovement() {
      return false;
    }
    isConcealed() {
      return false;
    }
    isEntering() {
      return false;
    }
    isTransitioning() {
      return false;
    }
    getActiveSpot() {
      return null;
    }
    getSnapshot() {
      return null;
    }
    syncCameraModeState() {}
    populateAnimatorMotion() {}
    startEntry() {
      return false;
    }
    startExit() {
      return false;
    }
    handleDamage() {
      return false;
    }
    update() {}
    cancel() {}
    reset() {}
    dispose() {}
  },
}));

jest.mock('../../src/game/three/hazards/controllers', () => ({
  CeilingRubbleController: class { dispose() {} reset() {} },
  ElectricalWiringController: class { dispose() {} reset() {} },
  FallingPipesController: class { dispose() {} reset() {} isHandling() { return false; } },
  FallingSuspendedMachineryController: class { dispose() {} reset() {} isActive() { return false; } },
  FallingVentilationDuctController: class { dispose() {} reset() {} isActive() { return false; } },
  FallingWaterTankController: class { dispose() {} reset() {} isActive() { return false; } },
  FloorGrateController: class { dispose() {} reset() {} isActive() { return false; } },
  RUBBLE_HANDLING_CONSTANTS: { carrySpeedMultiplier: 0.7 },
  RottenFurnitureController: class { dispose() {} reset() {} isHandling() { return false; } },
  SteamRepairController: class { dispose() {} reset() {} },
  WallCollapseController: class { dispose() {} reset() {} isActive() { return false; } },
}));

jest.mock('../../src/game/audio/ElevatorAudioController', () => ({
  ELEVATOR_AUDIO_CUES: {
    START_ELEVATOR_DESCENT: 'start-descent',
    START_ELEVATOR_IMPACT: 'start-impact',
    EXTRACTION_DOORS_CLOSE: 'ext-close',
    EXTRACTION_LOCK_PAUSE: 'ext-pause',
    EXTRACTION_DEPART: 'ext-depart',
  },
}));

jest.mock('../../src/game/sequences/ElevatorExitSequence', () => ({
  ElevatorExitSequence: class {
    constructor() {
      this._descentDuration = 0;
      this._active = false;
    }
    start() {
      this._active = true;
      return true;
    }
    update() {
      return {
        ...this.getState(),
        moved: false,
        actualSpeed: 0,
        fpEyeOffsetY: 0,
        fpCameraPitch: 0,
        fpCameraRoll: 0,
        impactTriggered: false,
        completed: false,
      };
    }
    applyPoseAdjustments() {}
    getState() {
      return {
        stage: this._active ? 'descending' : 'idle',
        phase: this._active ? 'descending' : 'idle',
        active: this._active,
        x: 0,
        y: 0,
        z: 0,
        yaw: 0,
        elevatorY: 0,
        vibrationY: 0,
      };
    }
    isActive() {
      return this._active;
    }
    cancel() {
      const was = this._active;
      this._active = false;
      return was;
    }
    dispose() {
      this._active = false;
    }
  },
}));

jest.mock('../../src/game/sequences/ElevatorExtractionSequence', () => ({
  ElevatorExtractionSequence: class {
    constructor() {
      this._departDuration = 0;
      this._departureHeight = 0;
      this.elevatorY = 0;
      this._active = false;
    }
    start() {
      this._active = true;
      return true;
    }
    update() {
      return {
        ...this.getState(),
        moved: false,
        actualSpeed: 0,
        completed: false,
      };
    }
    applyPoseAdjustments() {}
    isBoardingPropColliderBypassActive() {
      return false;
    }
    getState() {
      return {
        stage: 'idle',
        phase: 'idle',
        active: this._active,
        x: 0,
        y: 0,
        z: 0,
        yaw: 0,
      };
    }
    isActive() {
      return this._active;
    }
    cancel() {
      const was = this._active;
      this._active = false;
      return was;
    }
    dispose() {
      this._active = false;
    }
  },
}));

import {
  INIT_STAGE_ORDER,
  PERF_SAMPLE_CAPACITY,
  computeSeriesStats,
  createPerformanceDiagnostics,
  getActivePerformanceDiagnostics,
  recordDevMinimapEvent,
  recordDevOverlayEvent,
  recordDevUiHudEvent,
  safePerfNow,
} from '../../src/game/three/session/performanceDiagnostics';
import { createExpoWebGLRenderer } from '../../src/game/three/glRendererAdapter';
import { resolveRenderConfig } from '../../src/game/three/renderConfig';
import { NativeSceneSession } from '../../src/game/three/NativeSceneSession';
import {
  buildMinimapTerrainRaster,
  createTerrainRasterScratch,
} from '../../src/game/mechanics/minimapTerrainRaster';

const GL_CONSTANTS = {
  FRAMEBUFFER: 36160,
  FRAMEBUFFER_COMPLETE: 36053,
  RGBA: 6408,
  UNSIGNED_BYTE: 5121,
  UNPACK_FLIP_Y_WEBGL: 37440,
  UNPACK_ALIGNMENT: 3317,
};

function createMockGl(overrides = {}) {
  return {
    ...GL_CONSTANTS,
    drawingBufferWidth: 1600,
    drawingBufferHeight: 720,
    isContextLost: jest.fn(() => false),
    getContextAttributes: jest.fn(() => ({ alpha: false })),
    checkFramebufferStatus: jest.fn(() => GL_CONSTANTS.FRAMEBUFFER_COMPLETE),
    readPixels: jest.fn(),
    endFrameEXP: jest.fn(),
    ...overrides,
  };
}

function makeMazeSceneData(level = 1, seed = `seed-${level}`) {
  return {
    maze: {
      level,
      seed,
      start: { row: 1, col: 1 },
      exit: { row: 1, col: 3 },
      objectivesEnabled: false,
      keycards: [],
      collectibles: { items: [] },
      grid: [
        [1, 1, 1, 1, 1],
        [1, 0, 0, 0, 1],
        [1, 1, 1, 1, 1],
      ],
    },
    metadata: { level, seed },
  };
}

function makeMockMazeController(label = 'ctrl') {
  return {
    label,
    playerGroup: null,
    elevatorSceneryGroup: null,
    propColliders: null,
    spotlight: null,
    spotlightTarget: null,
    fpWeaponRig: null,
    collectibleManager: null,
    hidingSpotManager: null,
    hazardManager: null,
    enemyManager: null,
    disposed: false,
    applyConfig: jest.fn(),
    setExitLockedState: jest.fn(),
    setStartElevatorSequenceState: jest.fn(),
    setExtractionElevatorSequenceState: jest.fn(),
    getExtractionDeckOffsetY: jest.fn(() => 0),
    syncHidingSpotColliders: jest.fn(),
    syncHazardCollider: jest.fn(),
    syncCollectibleState: jest.fn(),
    syncHorrorLightScale: jest.fn(),
    update: jest.fn(),
    updatePlayerAnimation: jest.fn(),
    collectPresetTextures: jest.fn(() => []),
    dispose: jest.fn(function dispose() {
      this.disposed = true;
    }),
  };
}

function emitSimulatedInitTimings(options, baseMs = 100) {
  const cb = options?.onInitStageTiming;
  if (typeof cb !== 'function') return;
  cb('proceduralTexturesAndAssets', baseMs, baseMs + 4);
  cb('proceduralTexturesAndAssets', baseMs + 10, baseMs + 16);
  cb('mazeGeometryConstruction', baseMs + 17, baseMs + 25);
  cb('environmentAndPropsConstruction', baseMs + 26, baseMs + 34);
  cb('environmentAndPropsConstruction', baseMs + 35, baseMs + 39);
  cb('actorsAndHazardsConstruction', baseMs + 40, baseMs + 47);
  cb('sceneControllerCreate', baseMs + 48, baseMs + 50);
}

describe('Prompt 1 — LOW Graphics Performance Instrumentation & Baseline Diagnostics', () => {
  const originalDev = global.__DEV__;
  const originalPerformanceDescriptor = Object.getOwnPropertyDescriptor(
    globalThis,
    'performance'
  );
  const originalLocalStorageDescriptor = Object.getOwnPropertyDescriptor(
    globalThis,
    'localStorage'
  );
  const originalFetchDescriptor = Object.getOwnPropertyDescriptor(
    globalThis,
    'fetch'
  );

  beforeEach(() => {
    global.__DEV__ = true;
    mockPerfTestState.devicePixelRatio = 2;
    mockPerfTestState.platformOS = 'android';
    mockPerfTestState.rendererInfoMode = 'normal';
    mockPerfTestState.rendererInstance = null;
    mockPerfTestState.createdRenderTargets = [];
    mockPerfTestState.areMazeScenePresetTexturesCached.mockReturnValue(true);
    mockPerfTestState.buildMazeScene.mockImplementation((_s, _c, _d, opts) => {
      emitSimulatedInitTimings(opts, 100);
      return makeMockMazeController('sync');
    });
    mockPerfTestState.buildMazeSceneAsync.mockImplementation(
      async (_s, _c, _d, opts) => {
        emitSimulatedInitTimings(opts, 200);
        return makeMockMazeController('async');
      }
    );
    jest.clearAllMocks();
    if (globalThis.__ABYSS_PERF__) {
      delete globalThis.__ABYSS_PERF__;
    }
  });

  afterEach(() => {
    getActivePerformanceDiagnostics()?.detachIfActive?.();
    recordDevOverlayEvent('reset');
    global.__DEV__ = originalDev;
    if (originalPerformanceDescriptor) {
      Object.defineProperty(
        globalThis,
        'performance',
        originalPerformanceDescriptor
      );
    }
    if (originalLocalStorageDescriptor) {
      Object.defineProperty(
        globalThis,
        'localStorage',
        originalLocalStorageDescriptor
      );
    } else if ('localStorage' in globalThis) {
      delete globalThis.localStorage;
    }
    if (originalFetchDescriptor) {
      Object.defineProperty(globalThis, 'fetch', originalFetchDescriptor);
    }
    if (globalThis.__ABYSS_PERF__) {
      delete globalThis.__ABYSS_PERF__;
    }
  });

  test('1. rolling frame ring buffer never exceeds 120 samples', () => {
    let clock = 1000;
    const collector = createPerformanceDiagnostics({
      enabled: true,
      perfNow: () => clock,
    });

    for (let i = 1; i <= 200; i += 1) {
      clock += 20;
      collector.recordFrameSample({
        isLoopFrame: true,
        frameStartMs: clock,
        frameTotalMs: i,
        simulationTotalMs: i * 0.5,
        playerAndPhysicsMs: i * 0.1,
        mazeControllerMs: i * 0.1,
        hazardControllerMs: i * 0.1,
        enemyManagerMs: i * 0.1,
        minimapHudPublishMs: i * 0.1,
        renderTotalMs: i * 0.5,
        sceneRenderMs: i * 0.35,
        presentPassMs: i * 0.15,
        presentFrameMs: 1,
      });
    }

    const report = collector.getReport();
    expect(PERF_SAMPLE_CAPACITY).toBe(120);
    expect(report.frames.sampleCapacity).toBe(120);
    expect(report.frames.frameTotalMs.count).toBe(120);
    // Oldest 80 samples (1..80) should be evicted; retained set is 81..200.
    expect(report.frames.frameTotalMs.min).toBe(81);
    expect(report.frames.frameTotalMs.max).toBe(200);
    expect(report.frames.frameIntervalMs.count).toBe(120);
  });

  test('2. frame stats compute avg, min, max, estimatedFps, jsBudgetFpsCeiling, and sub-timings accurately', () => {
    let clock = 100;
    const collector = createPerformanceDiagnostics({
      enabled: true,
      perfNow: () => clock,
    });

    // Intervals: 16ms, 20ms, 24ms => avg 20ms => estimatedFps = 50
    // frameTotalMs: 10ms, 12ms, 14ms => avg 12ms => jsBudgetFpsCeiling = 1000 / 12
    const samples = [
      { start: 100, total: 10, sim: 4, render: 6, scene: 4.5, pass: 1.5, present: 0.8 },
      { start: 116, total: 12, sim: 5, render: 7, scene: 5.0, pass: 2.0, present: 1.2 },
      { start: 136, total: 14, sim: 6, render: 8, scene: 5.5, pass: 2.5, present: 1.6 },
      { start: 160, total: 12, sim: 5, render: 7, scene: 5.0, pass: 2.0, present: 1.2 },
    ];
    for (const s of samples) {
      collector.recordFrameSample({
        isLoopFrame: true,
        frameStartMs: s.start,
        frameTotalMs: s.total,
        simulationTotalMs: s.sim,
        playerAndPhysicsMs: 1.5,
        mazeControllerMs: 1.2,
        hazardControllerMs: 0.8,
        enemyManagerMs: 1.0,
        minimapHudPublishMs: 0.5,
        renderTotalMs: s.render,
        sceneRenderMs: s.scene,
        presentPassMs: s.pass,
        presentFrameMs: s.present,
      });
    }

    const report = collector.getReport();
    expect(report.frames.frameIntervalMs.count).toBe(3);
    expect(report.frames.frameIntervalMs.avg).toBeCloseTo(20, 6);
    expect(report.frames.estimatedFps).toBeCloseTo(50, 6);

    expect(report.frames.frameTotalMs.count).toBe(4);
    expect(report.frames.frameTotalMs.avg).toBeCloseTo(12, 6);
    expect(report.frames.frameTotalMs.min).toBe(10);
    expect(report.frames.frameTotalMs.max).toBe(14);
    expect(report.frames.jsBudgetFpsCeiling).toBeCloseTo(1000 / 12, 6);

    expect(report.frames.simulationTotalMs.avg).toBeCloseTo(5, 6);
    expect(report.frames.sceneRenderMs.avg).toBeCloseTo(5, 6);
    expect(report.frames.presentPassMs.avg).toBeCloseTo(2, 6);
    expect(report.frames.presentFrameMs.avg).toBeCloseTo(1.2, 6);
    expect(report.frames.breakdownMs.playerAndPhysicsMs.avg).toBeCloseTo(1.5, 6);
    expect(report.frames.breakdownMs.mazeControllerMs.avg).toBeCloseTo(1.2, 6);
    expect(report.frames.breakdownMs.hazardControllerMs.avg).toBeCloseTo(0.8, 6);
    expect(report.frames.breakdownMs.enemyManagerMs.avg).toBeCloseTo(1.0, 6);
    expect(report.frames.breakdownMs.minimapHudPublishMs.avg).toBeCloseTo(0.5, 6);

    // Pausing/resetting baseline ignores long pause gap on resume.
    collector.resetFrameIntervalBaseline();
    collector.recordFrameSample({
      isLoopFrame: true,
      frameStartMs: 50000,
      frameTotalMs: 12,
    });
    expect(collector.getReport().frames.frameIntervalMs.count).toBe(3);
  });

  test('3. median (odd and even) and p95 calculations are mathematically exact', () => {
    const oddRing = new Float64Array([9, 1, 5, 3, 7]);
    const oddStats = computeSeriesStats(oddRing, 5);
    expect(oddStats).toEqual({
      count: 5,
      avg: 5,
      median: 5,
      p95: 9,
      min: 1,
      max: 9,
    });

    const evenRing = new Float64Array([40, 10, 30, 20]);
    const evenStats = computeSeriesStats(evenRing, 4);
    expect(evenStats).toEqual({
      count: 4,
      avg: 25,
      median: 25,
      p95: 40,
      min: 10,
      max: 40,
    });

    // 100 unsorted values 100..1 => median = 50.5, nearest-rank p95 = 95
    const hundred = new Float64Array(100);
    for (let i = 0; i < 100; i += 1) {
      hundred[i] = 100 - i;
    }
    const hundredStats = computeSeriesStats(hundred, 100);
    expect(hundredStats.median).toBe(50.5);
    expect(hundredStats.p95).toBe(95);
    expect(hundredStats.min).toBe(1);
    expect(hundredStats.max).toBe(100);
  });

  test('4. missing or throwing performance API safely falls back without throwing', () => {
    Object.defineProperty(globalThis, 'performance', {
      configurable: true,
      value: undefined,
    });
    const fallbackNow = safePerfNow();
    expect(typeof fallbackNow).toBe('number');
    expect(Number.isFinite(fallbackNow)).toBe(true);

    Object.defineProperty(globalThis, 'performance', {
      configurable: true,
      value: {
        now() {
          throw new Error('performance.now blocked');
        },
      },
    });
    const collector = createPerformanceDiagnostics({ enabled: true });
    expect(() => {
      const token = collector.beginInitCycle('cold_start');
      collector.beginInitStage('rendererAndTargetInit', token);
      collector.endInitStage('rendererAndTargetInit', token);
      collector.recordFrameSample({ isLoopFrame: true, frameStartMs: safePerfNow(), frameTotalMs: 4 });
      collector.getReport();
    }).not.toThrow();
  });

  test('5. missing or throwing renderer.info does not throw', () => {
    for (const mode of ['missing', 'throwing']) {
      mockPerfTestState.rendererInfoMode = mode;
      const adapter = createExpoWebGLRenderer({
        gl: createMockGl(),
        renderConfig: resolveRenderConfig({ qualityPreset: 'performance' }),
        layoutWidth: 800,
        layoutHeight: 360,
        diagnostics: { enabled: true },
      });

      expect(() => {
        adapter.renderScene({}, {});
        adapter.presentFrame();
      }).not.toThrow();

      const snap = adapter.getDiagnosticsSnapshot();
      expect(snap.rendererInfo.scene).toEqual({
        calls: 0,
        triangles: 0,
        points: 0,
        lines: 0,
      });
      expect(snap.rendererInfo.presentPass).toEqual({ calls: 0, triangles: 0 });
      expect(snap.rendererInfo.memory).toEqual({ geometries: 0, textures: 0 });
      expect(snap.rendererInfo.programsCount).toBe(0);
    }
  });

  test('6. disposed renderer, disposed session, and lost GL context never crash diagnostics', () => {
    let lost = false;
    const gl = createMockGl({ isContextLost: jest.fn(() => lost) });
    const session = new NativeSceneSession({
      gl,
      mazeSceneData: makeMazeSceneData(1),
      renderConfig: { qualityPreset: 'performance' },
      deferSceneBuild: false,
      enablePerformanceDiagnostics: true,
    });

    session.start();
    lost = true;
    expect(() => session.renderSingleFrame()).not.toThrow();
    expect(() => session.getPerformanceDiagnostics()).not.toThrow();

    session.dispose();
    expect(getActivePerformanceDiagnostics()).toBeNull();
    expect(globalThis.__ABYSS_PERF__).toBeUndefined();
    expect(() => session.getPerformanceDiagnostics()).not.toThrow();
    expect(() => session.resetPerformanceDiagnostics()).not.toThrow();

    // Direct disposed adapter diagnostics snapshot guard
    const adapter = createExpoWebGLRenderer({
      gl: createMockGl(),
      renderConfig: resolveRenderConfig({ qualityPreset: 'performance' }),
      layoutWidth: 800,
      layoutHeight: 360,
      diagnostics: { enabled: true },
    });
    adapter.dispose();
    const disposedSnap = adapter.getDiagnosticsSnapshot();
    expect(disposedSnap.isDisposed).toBe(true);
    expect(disposedSnap.rendererInfo.programsCount).toBe(0);
  });

  test('7. diagnostics reset cleanly between sessions and maze rebuilds (setMaze / setMazeAsync) without stale timestamp leakage', async () => {
    const gl = createMockGl();
    const session = new NativeSceneSession({
      gl,
      mazeSceneData: makeMazeSceneData(1),
      renderConfig: { qualityPreset: 'performance' },
      deferSceneBuild: false,
      enablePerformanceDiagnostics: true,
      runId: 10,
      perfGlMountStartMs: 50,
      perfGlContextCreatedMs: 65,
    });

    session.renderSingleFrame();
    const coldReport = session.getPerformanceDiagnostics();
    expect(coldReport.initStages.cycleMode).toBe('cold_start');
    expect(coldReport.initStages.stages.glMountToContext.durationMs).toBe(15);

    // Record loop frames in runId 10
    session._perfDiagnostics.recordFrameSample({
      isLoopFrame: true,
      frameStartMs: 1000,
      frameTotalMs: 33,
      simulationTotalMs: 15,
      renderTotalMs: 18,
    });
    session._perfDiagnostics.recordSessionHudPublish('stamina');
    expect(session.getPerformanceDiagnostics().frames.frameTotalMs.count).toBe(1);
    expect(
      session.getPerformanceDiagnostics().minimapAndUi.hudPublishCounts.stamina
    ).toBeGreaterThanOrEqual(1);

    // Failed / cancelled setMazeAsync MUST preserve prior live report
    mockPerfTestState.buildMazeSceneAsync.mockImplementationOnce(async () => null);
    const failedSwap = await session.setMazeAsync(makeMazeSceneData(2), { runId: 11 });
    expect(failedSwap.ok).toBe(false);
    expect(session.getPerformanceDiagnostics().initStages.cycleMode).toBe('cold_start');
    expect(session.getPerformanceDiagnostics().frames.frameTotalMs.count).toBe(1);

    // Committed async maze swap resets frame samples and starts fresh maze_swap cycle
    const swapResult = await session.setMazeAsync(makeMazeSceneData(2), {
      runId: 12,
    });
    expect(swapResult).toEqual({ ok: true, status: 'swapped' });

    const swapReport = session.getPerformanceDiagnostics();
    expect(swapReport.session.runId).toBe(12);
    expect(swapReport.initStages.cycleMode).toBe('maze_swap');
    expect(swapReport.initStages.cycleId).toBeGreaterThan(coldReport.initStages.cycleId);
    expect(swapReport.frames.frameTotalMs.count).toBe(0);
    expect(swapReport.initStages.stages.glMountToContext.status).toBe('skipped');
    expect(swapReport.initStages.stages.rendererAndTargetInit.status).toBe('skipped');
    expect(swapReport.initStages.stages.mazeGeometryConstruction.status).toBe('completed');
    expect(swapReport.initStages.stages.firstValidRenderedFrame.status).toBe('pending');

    // Rendering first frame of new maze completes firstValidRenderedFrame + totalViewportInit
    session.renderSingleFrame();
    const afterSwapFrame = session.getPerformanceDiagnostics();
    expect(afterSwapFrame.initStages.stages.firstValidRenderedFrame.status).toBe('completed');
    expect(afterSwapFrame.initStages.stages.totalViewportInit.status).toBe('completed');

    // Synchronous setMaze also resets frames & starts a clean maze_swap cycle
    const syncSwapOk = session.setMaze(makeMazeSceneData(3), { runId: 13 });
    expect(syncSwapOk).toBe(true);
    const syncSwapReport = session.getPerformanceDiagnostics();
    expect(syncSwapReport.session.runId).toBe(13);
    expect(syncSwapReport.initStages.cycleMode).toBe('maze_swap');
    expect(syncSwapReport.initStages.stages.texturePreupload.status).toBe('skipped');
    expect(syncSwapReport.frames.frameTotalMs.count).toBe(0);

    // Real _handleAnimationFrame simulation loop records loop frame sample + sub-timings
    session._running = true;
    session._lastFrameMs = 100;
    session._handleAnimationFrame(116.67);
    const loopReport = session.getPerformanceDiagnostics();
    expect(loopReport.frames.frameTotalMs.count).toBe(1);
    expect(loopReport.frames.simulationTotalMs.count).toBe(1);
    expect(loopReport.frames.renderTotalMs.count).toBe(1);

    // Manual reset clears counters cleanly
    expect(session.resetPerformanceDiagnostics()).toBe(true);
    expect(session.getPerformanceDiagnostics().frames.frameTotalMs.count).toBe(0);
    session.dispose();
  });

  test('8. all 11 initialization stages are recorded cleanly across cold async init and StartTransitionOverlay events', async () => {
    const gl = createMockGl();
    recordDevOverlayEvent('open', { reducedMotion: false, nowMs: 10 });
    recordDevOverlayEvent('ready', { nowMs: 55 });

    const session = new NativeSceneSession({
      gl,
      mazeSceneData: makeMazeSceneData(1),
      renderConfig: { qualityPreset: 'performance' },
      deferSceneBuild: true,
      enablePerformanceDiagnostics: true,
      perfGlMountStartMs: 20,
      perfGlContextCreatedMs: 32,
    });

    const ok = await session.initializeAsync();
    expect(ok).toBe(true);
    session.renderSingleFrame();
    recordDevOverlayEvent('complete', {
      timedOut: false,
      reducedMotion: false,
      nowMs: 110,
    });

    const report = session.getPerformanceDiagnostics();
    expect(Object.keys(report.initStages.stages)).toEqual(INIT_STAGE_ORDER);
    for (const stageKey of INIT_STAGE_ORDER) {
      expect(report.initStages.stages[stageKey]).toBeDefined();
      expect(report.initStages.stages[stageKey].status).not.toBe('pending');
    }
    expect(report.initStages.stages.glMountToContext.durationMs).toBe(12);
    expect(report.initStages.stages.proceduralTexturesAndAssets.activeCpuMs).toBe(10);
    expect(report.initStages.stages.proceduralTexturesAndAssets.durationMs).toBe(16);
    expect(report.initStages.stages.environmentAndPropsConstruction.activeCpuMs).toBe(12);
    expect(report.initStages.stages.mazeGeometryConstruction.durationMs).toBe(8);
    expect(report.initStages.stages.actorsAndHazardsConstruction.durationMs).toBe(7);
    expect(report.initStages.stages.firstValidRenderedFrame.status).toBe('completed');
    expect(report.initStages.stages.totalViewportInit.status).toBe('completed');
    expect(report.transitionOverlay.openCount).toBe(1);
    expect(report.transitionOverlay.readyCount).toBe(1);
    expect(report.transitionOverlay.completeCount).toBe(1);
    expect(report.transitionOverlay.lastReadyDelayMs).toBe(45);
    expect(report.transitionOverlay.lastTotalVisibleMs).toBe(100);

    session.dispose();
  });

  test('9. zero persistence (AsyncStorage/localStorage) and zero network (fetch) calls are made', async () => {
    const localGet = jest.fn();
    const localSet = jest.fn();
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: { getItem: localGet, setItem: localSet },
    });
    const fetchSpy = jest.fn();
    Object.defineProperty(globalThis, 'fetch', {
      configurable: true,
      value: fetchSpy,
    });
    const infoSpy = jest.spyOn(console, 'info').mockImplementation(() => {});

    const session = new NativeSceneSession({
      gl: createMockGl(),
      mazeSceneData: makeMazeSceneData(1),
      renderConfig: { qualityPreset: 'performance' },
      deferSceneBuild: true,
      enablePerformanceDiagnostics: true,
      perfGlMountStartMs: 10,
      perfGlContextCreatedMs: 20,
    });
    await session.initializeAsync();
    session.renderSingleFrame();
    recordDevMinimapEvent('syncCall');
    recordDevUiHudEvent('stamina');
    globalThis.__ABYSS_PERF__.logReport('TEST');
    session.resetPerformanceDiagnostics();
    session.dispose();

    expect(AsyncStorage.getItem).not.toHaveBeenCalled();
    expect(AsyncStorage.setItem).not.toHaveBeenCalled();
    expect(AsyncStorage.removeItem).not.toHaveBeenCalled();
    expect(localGet).not.toHaveBeenCalled();
    expect(localSet).not.toHaveBeenCalled();
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(infoSpy).toHaveBeenCalledTimes(1);
    infoSpy.mockRestore();
  });

  test('10. production mode (__DEV__ = false) leaves diagnostics disabled and never attaches global __ABYSS_PERF__', async () => {
    global.__DEV__ = false;

    const collector = createPerformanceDiagnostics();
    expect(collector.enabled).toBe(false);
    expect(collector.getReport()).toBeNull();
    collector.attachAsActive();
    expect(getActivePerformanceDiagnostics()).toBeNull();
    expect(globalThis.__ABYSS_PERF__).toBeUndefined();

    recordDevOverlayEvent('open');
    recordDevMinimapEvent('syncCall');
    recordDevUiHudEvent('weapon');
    expect(globalThis.__ABYSS_PERF__).toBeUndefined();

    const session = new NativeSceneSession({
      gl: createMockGl(),
      mazeSceneData: makeMazeSceneData(1),
      renderConfig: { qualityPreset: 'performance' },
      deferSceneBuild: true,
    });
    await session.initializeAsync();
    session.renderSingleFrame();

    expect(session.getPerformanceDiagnostics()).toBeNull();
    expect(session.resetPerformanceDiagnostics()).toBe(false);
    expect(session.getDiagnosticsSource().performance).toBeNull();
    expect(globalThis.__ABYSS_PERF__).toBeUndefined();
    session.dispose();
  });

  test('11. existing glRendererAdapter and NativeSceneSession behavior remain unchanged when diagnostics are disabled', () => {
    global.__DEV__ = false;
    const glLow = createMockGl();
    const lowConfig = resolveRenderConfig({ qualityPreset: 'performance' });
    const lowAdapter = createExpoWebGLRenderer({
      gl: glLow,
      renderConfig: lowConfig,
      layoutWidth: 800,
      layoutHeight: 360,
    });
    expect(lowAdapter.getMetrics().usesScaledRenderTarget).toBe(false);
    lowAdapter.renderScene({}, {});
    lowAdapter.presentFrame();
    expect(glLow.endFrameEXP).toHaveBeenCalledTimes(1);
    expect(mockPerfTestState.rendererInstance.render).toHaveBeenCalledTimes(1);
    expect(lowAdapter.getLastRenderTimings()).toEqual({
      sceneRenderMs: 0,
      presentPassMs: 0,
      totalRenderMs: 0,
      presentFrameMs: 0,
    });
    lowAdapter.dispose();

    mockPerfTestState.rendererInstance = null;
    mockPerfTestState.createdRenderTargets = [];
    const gl = createMockGl();
    const renderConfig = resolveRenderConfig({ qualityPreset: 'balanced' });
    const adapter = createExpoWebGLRenderer({
      gl,
      renderConfig,
      layoutWidth: 800,
      layoutHeight: 360,
    });

    const beforeMetrics = adapter.getMetrics();
    expect(beforeMetrics.usesScaledRenderTarget).toBe(true);
    expect(beforeMetrics.renderScale).toBeCloseTo(0.625, 6);
    expect(beforeMetrics.renderWidth).toBe(1000);
    expect(beforeMetrics.renderHeight).toBe(450);

    adapter.renderScene({}, {});
    adapter.presentFrame();
    expect(gl.endFrameEXP).toHaveBeenCalledTimes(1);
    expect(mockPerfTestState.rendererInstance.render).toHaveBeenCalledTimes(2);
    expect(adapter.getLastRenderTimings()).toEqual({
      sceneRenderMs: 0,
      presentPassMs: 0,
      totalRenderMs: 0,
      presentFrameMs: 0,
    });

    adapter.dispose();
  });

  test('12. separate renderer.info attribution for scene vs presentScene pass and minimap terrain raster timings', () => {
    const gl = createMockGl();
    const renderConfig = resolveRenderConfig({ qualityPreset: 'balanced' });
    let t = 500;
    const adapter = createExpoWebGLRenderer({
      gl,
      renderConfig,
      layoutWidth: 800,
      layoutHeight: 360,
      diagnostics: {
        enabled: true,
        perfNow: () => {
          t += 2;
          return t;
        },
      },
    });

    adapter.renderScene({ name: 'main-maze' }, {});
    adapter.presentFrame();

    const snap = adapter.getDiagnosticsSnapshot();
    expect(snap.usesHalfFloatType).toBe(true);
    expect(snap.renderTargetType).toBe('HalfFloatType');
    expect(snap.presentationPassActive).toBe(true);
    expect(snap.rendererInfo.scene.calls).toBe(27);
    expect(snap.rendererInfo.scene.triangles).toBe(4812);
    expect(snap.rendererInfo.presentPass.calls).toBe(1);
    expect(snap.rendererInfo.presentPass.triangles).toBe(1);
    expect(snap.rendererInfo.combinedFrame.calls).toBe(28);
    expect(snap.rendererInfo.combinedFrame.triangles).toBe(4813);
    expect(snap.rendererInfo.memory).toEqual({ geometries: 14, textures: 5 });
    expect(snap.rendererInfo.programsCount).toBe(3);

    // Minimap rasterizer optional diagStats
    const maze = makeMazeSceneData(1).maze;
    const exploration = {
      rows: 3,
      cols: 5,
      discoveredCount: 15,
      discovered: new Uint8Array(15).fill(1),
    };
    const scratch = createTerrainRasterScratch();
    const diagStats = { rasterMs: -1, base64Ms: -1 };
    const raster = buildMinimapTerrainRaster(maze, exploration, scratch, diagStats);
    expect(raster.uri).toMatch(/^data:image\/png;base64,/);
    expect(diagStats.rasterMs).toBeGreaterThanOrEqual(0);
    expect(diagStats.base64Ms).toBeGreaterThanOrEqual(0);
    expect(diagStats.rasterMs).toBeGreaterThanOrEqual(diagStats.base64Ms);

    adapter.dispose();
  });
});
