const mockYieldState = {
  queue: [],
  manual: false,
  onYield: null,
};

jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(async () => null),
  setItem: jest.fn(async () => undefined),
  removeItem: jest.fn(async () => undefined),
}));

jest.mock('../../src/game/three/sharedResources', () => ({
  MAX_CACHED_QUALITY_PRESETS: 2,
  createTieredMaterial: jest.fn((params) => ({ ...params, dispose: jest.fn() })),
  markSharedResource: jest.fn((r) => r),
  isSharedResource: jest.fn(() => false),
  registerSharedPoolClearer: jest.fn(),
  registerTextureAnisotropySyncer: jest.fn(),
  getTextureAnisotropySyncers: jest.fn(() => []),
  acquireSharedPools: jest.fn(),
  releaseSharedPools: jest.fn(),
  disposeAllSharedPools: jest.fn(),
  getActiveSharedPoolOwnerCount: jest.fn(() => 0),
  isTextureDisposed: jest.fn(() => false),
  disposeTextureSafely: jest.fn(),
  getMaterialForQualityTier: jest.fn((m) => m),
  applyMaterialTierToObject3D: jest.fn(),
  disposeMaterialWithTierPeer: jest.fn(),
  nowMs: jest.fn(() => 0),
  yieldToEventLoop: jest.fn(() => {
    if (typeof mockYieldState.onYield === 'function') {
      mockYieldState.onYield();
    }
    if (mockYieldState.manual) {
      return new Promise((resolve) => {
        mockYieldState.queue.push(resolve);
      });
    }
    return Promise.resolve();
  }),
}));

jest.mock('three', () => {
  class Vector2 {
    constructor(x = 0, y = 0) {
      this.width = x;
      this.height = y;
      this.x = x;
      this.y = y;
    }
    set(x, y) {
      this.width = x;
      this.height = y;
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
  class Object3D {
    constructor() {
      this.visible = true;
      this.position = new Vector3();
      this.children = [];
      this.parent = null;
      this.userData = {};
      this.matrixWorld = { elements: [1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1] };
    }
    add(c) {
      if (c) this.children.push(c);
      return this;
    }
    remove(c) {
      this.children = this.children.filter((x) => x !== c);
      return this;
    }
    updateMatrixWorld() {}
  }
  return {
    ACESFilmicToneMapping: 4,
    SRGBColorSpace: 'srgb',
    PCFShadowMap: 1,
    LinearFilter: 1006,
    RGBAFormat: 1023,
    HalfFloatType: 1016,
    DoubleSide: 2,
    NoBlending: 0,
    Vector2,
    Vector3,
    Quaternion: class Quaternion {},
    Matrix4: class Matrix4 {},
    Color: class Color {},
    Object3D,
    Group: class Group extends Object3D {},
    Scene: class Scene extends Object3D {},
    PerspectiveCamera: class PerspectiveCamera extends Object3D {},
    OrthographicCamera: class OrthographicCamera extends Object3D {},
    MathUtils: {
      degToRad: (d) => (d * Math.PI) / 180,
      radToDeg: (r) => (r * 180) / Math.PI,
      clamp: (v, lo, hi) => Math.max(lo, Math.min(hi, v)),
    },
  };
});

jest.mock('../../src/game/three/buildMazeScene', () => ({
  areMazeScenePresetTexturesCached: jest.fn(() => true),
  buildMazeScene: jest.fn(),
  buildMazeSceneAsync: jest.fn(),
}));

jest.mock('../../src/game/three/buildPlayer', () => ({
  DEFAULT_PLAYER_MODEL_CONFIG: {},
  FP_EMBODIED_BODY_REAR_OFFSET: 0,
  PLAYER_PRESENTATION_MODES: { THIRD_PERSON: 'third-person', FIRST_PERSON: 'first-person' },
  resolvePlayerStartOrientation: jest.fn(() => ({ yaw: 0 })),
}));

jest.mock('../../src/game/three/PlayerController', () => ({
  DEFAULT_PLAYER_MOVEMENT_CONFIG: {},
  PLAYER_ROTATION_MODES: { FREE_LOOK: 'free-look', FOLLOW: 'follow' },
  PlayerController: class MockPlayerController {},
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

const THREE = require('three');
const { NativeSceneSession } = require('../../src/game/three/NativeSceneSession');
const { resolveRenderConfig } = require('../../src/game/three/renderConfig');
const { FLASHLIGHT_SHADOW_SETTINGS } = require('../../src/game/mechanics/flashlightConfig');

function flushMicrotasks(count = 6) {
  let p = Promise.resolve();
  for (let i = 0; i < count; i += 1) {
    p = p.then(() => undefined);
  }
  return p;
}

function drainNextYield() {
  const resolve = mockYieldState.queue.shift();
  if (resolve) resolve();
}

function createSpotlight(presetId, { castShadow = false, hasMap = false } = {}) {
  const size = presetId === 'high' ? 768 : 512;
  const spot = new THREE.Object3D();
  spot.visible = true;
  spot.intensity = 0;
  spot.castShadow = castShadow;
  spot.shadow = {
    autoUpdate: true,
    needsUpdate: false,
    focus: 0,
    bias: 0,
    normalBias: 0,
    radius: 0,
    mapSize: new THREE.Vector2(size, size),
    map: hasMap ? { dispose: jest.fn(), size } : null,
    camera: {
      near: 0.5,
      far: 500,
      fov: 50,
      updateProjectionMatrix: jest.fn(),
    },
  };
  return spot;
}

function createSessionHarness(
  presetId,
  {
    castShadow = presetId === 'balanced',
    hasMap = false,
    compileImpl = null,
    renderImpl = null,
    contextLost = false,
    paused = false,
  } = {}
) {
  const cfg = resolveRenderConfig({ qualityPreset: presetId });
  const spot = createSpotlight(presetId, { castShadow, hasMap });
  const spotlightTarget = new THREE.Object3D();
  const playerGroup = new THREE.Object3D();
  playerGroup.visible = false;
  const tpGunRoot = new THREE.Object3D();
  tpGunRoot.visible = false;
  playerGroup.userData = { rig: { flareGun: { root: tpGunRoot } } };
  const fpRigRoot = new THREE.Object3D();
  fpRigRoot.visible = false;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera();
  const savedTarget = { id: 'saved-rt' };
  let activeRenderTarget = savedTarget;

  const renderer = {
    autoClear: true,
    autoClearColor: true,
    autoClearDepth: false,
    shadowMap: {
      enabled: Boolean(cfg.renderer.shadowsEnabled),
      type: THREE.PCFShadowMap,
      autoUpdate: false,
      needsUpdate: false,
    },
    getRenderTarget: jest.fn(() => activeRenderTarget),
    setRenderTarget: jest.fn((t) => {
      activeRenderTarget = t;
    }),
    compile: jest.fn((...args) => {
      if (compileImpl) return compileImpl(spot, ...args);
    }),
    render: jest.fn((...args) => {
      if (renderImpl) return renderImpl(spot, ...args);
      const activeSpot = session?.mazeController?.spotlight || spot;
      if (activeSpot.castShadow && activeSpot.shadow.needsUpdate && renderer.shadowMap.enabled) {
        activeSpot.shadow.map = {
          dispose: jest.fn(),
          width: activeSpot.shadow.mapSize.width,
          height: activeSpot.shadow.mapSize.height,
        };
      }
    }),
  };

  const rendererAdapter = {
    isContextLost: jest.fn(() => contextLost),
    compileScene: jest.fn((s, c) => renderer.compile(s, c)),
    renderScene: jest.fn((s, c) => renderer.render(s, c)),
    presentFrame: jest.fn(),
    dispatchContextLost: jest.fn(),
  };

  const session = Object.create(NativeSceneSession.prototype);
  session.isDisposed = false;
  session._isDisposing = false;
  session._initialized = true;
  session._paused = paused;
  session._running = !paused;
  session._renderConfig = cfg;
  session._appliedPresetId = presetId;
  session._mazeGenerationToken = 1;
  session._flashlightActive = false;
  session._battery = 100;
  session._maxBattery = 100;
  session._elapsedSec = 0;
  session._isGameOver = false;
  session._hasWon = false;
  session._arrivalInteraction = null;
  session._flashlightShadowActivated = false;
  session._flashlightShadowPrewarmToken = 0;
  session._flashlightShadowPrewarmInFlight = false;
  session._flashlightShadowPrewarmTargetKey = null;
  session._flashlightShadowPrewarmedKey = null;
  session._lastCompiledShaderSignature = null;
  session._flashlightEvalScratch = {
    active: false,
    battery: 100,
    elapsedSec: 0,
    isGameOver: false,
    hasWon: false,
  };
  session._flashlightShadowCasterScratch = [];
  session._flashlightPlayerCasterScratch = { x: 0, y: 0, z: 0, ry: 0 };
  session._flashlightShadowCache = {
    dirty: true,
    hasRendered: hasMap,
    wasVisible: false,
    hadShadowMap: hasMap,
    castShadow,
    mapSize: spot.shadow.mapSize.width,
    lastLightX: NaN,
    lastLightY: NaN,
    lastLightZ: NaN,
    lastTargetX: NaN,
    lastTargetY: NaN,
    lastTargetZ: NaN,
    lastFov: 0,
    lastFar: 0,
    lastFocus: 0,
    lastCasterCount: 0,
    lastCasterHash: 0,
    lastShadowUpdateMs: -Infinity,
  };
  session.scene = scene;
  session.camera = camera;
  session.renderer = renderer;
  session.rendererAdapter = rendererAdapter;
  session.mazeController = {
    spotlight: spot,
    spotlightTarget,
    playerGroup,
    fpWeaponRig: { root: fpRigRoot },
  };
  session._syncFlashlightRig = jest.fn();
  session._publishFlashlightHud = jest.fn();
  session._publishSpecialCameraState = jest.fn();
  session._buildShaderCompileSignature = NativeSceneSession.prototype._buildShaderCompileSignature;

  return {
    session,
    spot,
    scene,
    camera,
    renderer,
    rendererAdapter,
    playerGroup,
    tpGunRoot,
    fpRigRoot,
    savedTarget,
    cfg,
  };
}

describe('Shadow Prewarming (Prompt 06)', () => {
  beforeEach(() => {
    mockYieldState.queue = [];
    mockYieldState.manual = false;
    mockYieldState.onYield = null;
  });

  test('High preset prepares shadow shaders and 768x768 shadow map before first flashlight use without presenting or altering gameplay state', async () => {
    const h = createSessionHarness('high', { castShadow: false, hasMap: false });
    const { session, spot, renderer, rendererAdapter, playerGroup, tpGunRoot, fpRigRoot, savedTarget } = h;

    let castShadowDuringCompile = null;
    let intensityDuringRender = null;
    rendererAdapter.compileScene.mockImplementation((s, c) => {
      castShadowDuringCompile = spot.castShadow;
      renderer.compile(s, c);
    });
    rendererAdapter.renderScene.mockImplementation((s, c) => {
      intensityDuringRender = spot.intensity;
      renderer.render(s, c);
    });

    const syncSpy = jest.spyOn(session, '_syncFlashlightShadowSettings');

    expect(session._scheduleFlashlightShadowPrewarm(h.cfg)).toBe(true);
    expect(session._flashlightShadowPrewarmInFlight).toBe(true);

    await flushMicrotasks(10);

    // Shaders compiled with castShadow=true and shadow map allocated at 768x768
    expect(rendererAdapter.compileScene).toHaveBeenCalledTimes(1);
    expect(castShadowDuringCompile).toBe(true);
    expect(rendererAdapter.renderScene).toHaveBeenCalledTimes(1);
    expect(rendererAdapter.renderScene).toHaveBeenCalledWith(h.scene, h.camera, {
      skipPresent: true,
      skipSurfaceSync: true,
    });
    expect(rendererAdapter.presentFrame).not.toHaveBeenCalled();
    expect(spot.shadow.map).not.toBeNull();
    expect(spot.shadow.map.width).toBe(768);
    expect(spot.shadow.map.height).toBe(768);
    expect(intensityDuringRender).toBe(0);

    // Gameplay state & Prompt 05 visibility untouched
    expect(session._flashlightActive).toBe(false);
    expect(session._battery).toBe(100);
    expect(spot.intensity).toBe(0);
    expect(spot.visible).toBe(true);
    expect(spot.castShadow).toBe(true);
    expect(session._flashlightShadowActivated).toBe(true);
    expect(session._flashlightShadowPrewarmInFlight).toBe(false);
    expect(session._lastCompiledShaderSignature).toBe(
      session._buildShaderCompileSignature(h.cfg)
    );

    // Temporary visibility and renderer state restored cleanly
    expect(playerGroup.visible).toBe(false);
    expect(tpGunRoot.visible).toBe(false);
    expect(fpRigRoot.visible).toBe(false);
    expect(renderer.getRenderTarget()).toBe(savedTarget);
    expect(renderer.autoClear).toBe(true);
    expect(renderer.autoClearColor).toBe(true);
    expect(renderer.autoClearDepth).toBe(false);
    expect(renderer.shadowMap.autoUpdate).toBe(false);
    expect(renderer.shadowMap.needsUpdate).toBe(false);
    expect(spot.shadow.needsUpdate).toBe(false);
    expect(session._flashlightShadowCache.hadShadowMap).toBe(true);
    expect(session._flashlightShadowCache.hasRendered).toBe(true);
    expect(session._flashlightShadowCache.dirty).toBe(true);
    expect(session._flashlightShadowCache.wasVisible).toBe(false);

    // Exact shadow quality settings preserved
    expect(spot.shadow.autoUpdate).toBe(FLASHLIGHT_SHADOW_SETTINGS.autoUpdate);
    expect(spot.shadow.focus).toBe(FLASHLIGHT_SHADOW_SETTINGS.focus);
    expect(spot.shadow.bias).toBe(FLASHLIGHT_SHADOW_SETTINGS.bias);
    expect(spot.shadow.normalBias).toBe(FLASHLIGHT_SHADOW_SETTINGS.normalBias);
    expect(spot.shadow.radius).toBe(FLASHLIGHT_SHADOW_SETTINGS.radius);
    expect(spot.shadow.camera.near).toBe(FLASHLIGHT_SHADOW_SETTINGS.near);
    expect(spot.shadow.camera.far).toBe(FLASHLIGHT_SHADOW_SETTINGS.far);
    expect(spot.shadow.camera.fov).toBe(FLASHLIGHT_SHADOW_SETTINGS.fov);

    // First flashlight toggle does NOT trigger _syncFlashlightShadowSettings or clear shader signature
    const compiledSigBeforeToggle = session._lastCompiledShaderSignature;
    expect(session.toggleFlashlight()).toBe(true);
    expect(syncSpy).not.toHaveBeenCalled();
    expect(session._lastCompiledShaderSignature).toBe(compiledSigBeforeToggle);
    expect(spot.visible).toBe(true);
    expect(spot.castShadow).toBe(true);
    expect(spot.intensity).toBeGreaterThan(0);
    // First lit frame refreshes depth for live pose without re-allocating map
    expect(spot.shadow.needsUpdate).toBe(true);
  });

  test('Performance preset never enables castShadow or prewarms disabled shadow resources', async () => {
    const h = createSessionHarness('performance', { castShadow: false, hasMap: false });

    expect(h.session._needsFlashlightShadowPrewarm(h.cfg)).toBe(false);
    expect(h.session._scheduleFlashlightShadowPrewarm(h.cfg)).toBe(false);
    await flushMicrotasks(6);

    expect(h.rendererAdapter.compileScene).not.toHaveBeenCalled();
    expect(h.rendererAdapter.renderScene).not.toHaveBeenCalled();
    expect(h.rendererAdapter.presentFrame).not.toHaveBeenCalled();
    expect(h.spot.castShadow).toBe(false);
    expect(h.spot.shadow.map).toBeNull();
    expect(h.spot.visible).toBe(true);
  });

  test('Balanced preset preserves 512x512 config, skips prewarm when map exists, and prewarms when unallocated', async () => {
    const alreadyReady = createSessionHarness('balanced', { castShadow: true, hasMap: true });
    alreadyReady.session._flashlightShadowPrewarmedKey =
      alreadyReady.session._resolveFlashlightShadowPrewarmKey(alreadyReady.cfg);

    expect(alreadyReady.session._scheduleFlashlightShadowPrewarm(alreadyReady.cfg)).toBe(false);
    await flushMicrotasks(6);
    expect(alreadyReady.rendererAdapter.compileScene).not.toHaveBeenCalled();
    expect(alreadyReady.rendererAdapter.renderScene).not.toHaveBeenCalled();

    const needsAlloc = createSessionHarness('balanced', { castShadow: true, hasMap: false });
    expect(needsAlloc.session._scheduleFlashlightShadowPrewarm(needsAlloc.cfg)).toBe(true);
    await flushMicrotasks(10);

    expect(needsAlloc.rendererAdapter.compileScene).toHaveBeenCalledTimes(1);
    expect(needsAlloc.rendererAdapter.renderScene).toHaveBeenCalledTimes(1);
    expect(needsAlloc.spot.shadow.map.width).toBe(512);
    expect(needsAlloc.spot.shadow.map.height).toBe(512);
    expect(needsAlloc.spot.castShadow).toBe(true);
    expect(needsAlloc.spot.intensity).toBe(0);
    expect(needsAlloc.rendererAdapter.presentFrame).not.toHaveBeenCalled();
  });

  test('prevents duplicate concurrent and redundant post-completion prewarming requests', async () => {
    mockYieldState.manual = true;
    const h = createSessionHarness('high', { castShadow: false, hasMap: false });

    expect(h.session._scheduleFlashlightShadowPrewarm(h.cfg)).toBe(true);
    expect(h.session._scheduleFlashlightShadowPrewarm(h.cfg)).toBe(false);
    expect(h.session._scheduleFlashlightShadowPrewarm(h.cfg)).toBe(false);

    // Resolve yield #1 (compile) and yield #2 (allocate)
    drainNextYield();
    await flushMicrotasks(4);
    expect(h.rendererAdapter.compileScene).toHaveBeenCalledTimes(1);
    expect(h.rendererAdapter.renderScene).not.toHaveBeenCalled();

    drainNextYield();
    await flushMicrotasks(6);
    expect(h.rendererAdapter.renderScene).toHaveBeenCalledTimes(1);

    // Already prewarmed for this scene/preset/mapSize
    expect(h.session._scheduleFlashlightShadowPrewarm(h.cfg)).toBe(false);
    expect(h.rendererAdapter.compileScene).toHaveBeenCalledTimes(1);
    expect(h.rendererAdapter.renderScene).toHaveBeenCalledTimes(1);
  });

  test('failed prewarming restores temporary state and leaves normal flashlight activation working', async () => {
    const h = createSessionHarness('high', {
      castShadow: false,
      hasMap: false,
      compileImpl: () => {
        throw new Error('compile failed');
      },
      renderImpl: () => {
        throw new Error('render failed');
      },
    });

    expect(h.session._scheduleFlashlightShadowPrewarm(h.cfg)).toBe(true);
    await flushMicrotasks(10);

    // Failed prewarm restores state cleanly without marking prewarmed or activated
    expect(h.spot.castShadow).toBe(false);
    expect(h.spot.visible).toBe(true);
    expect(h.spot.intensity).toBe(0);
    expect(h.spot.shadow.map).toBeNull();
    expect(h.session._flashlightShadowActivated).toBe(false);
    expect(h.session._flashlightShadowPrewarmedKey).toBeNull();
    expect(h.session._flashlightShadowPrewarmInFlight).toBe(false);
    expect(h.playerGroup.visible).toBe(false);
    expect(h.renderer.getRenderTarget()).toBe(h.savedTarget);

    // Normal on-demand flashlight activation still works cleanly
    expect(h.session.toggleFlashlight()).toBe(true);
    expect(h.session._flashlightShadowActivated).toBe(true);
    expect(h.spot.castShadow).toBe(true);
    expect(h.spot.intensity).toBeGreaterThan(0);
  });

  test('scene replacement, pause, and dispose cancel stale in-flight prewarm callbacks cleanly', async () => {
    mockYieldState.manual = true;
    const h = createSessionHarness('high', { castShadow: false, hasMap: false });

    expect(h.session._scheduleFlashlightShadowPrewarm(h.cfg)).toBe(true);
    const oldSpot = h.spot;

    // Simulate maze replacement mid-prewarm
    const newSpot = createSpotlight('high', { castShadow: false, hasMap: false });
    h.session.mazeController = {
      spotlight: newSpot,
      spotlightTarget: new THREE.Object3D(),
      playerGroup: new THREE.Object3D(),
      fpWeaponRig: { root: new THREE.Object3D() },
    };
    h.session._mazeGenerationToken = 2;
    h.session._invalidateFlashlightShadowPrewarm();

    drainNextYield();
    drainNextYield();
    await flushMicrotasks(8);

    expect(h.rendererAdapter.compileScene).not.toHaveBeenCalled();
    expect(h.rendererAdapter.renderScene).not.toHaveBeenCalled();
    expect(oldSpot.castShadow).toBe(false);
    expect(newSpot.castShadow).toBe(false);
    expect(h.session._flashlightShadowPrewarmedKey).toBeNull();

    // New scene can prewarm cleanly after invalidation
    expect(h.session._scheduleFlashlightShadowPrewarm(h.cfg)).toBe(true);
    drainNextYield();
    await flushMicrotasks(4);
    expect(h.rendererAdapter.compileScene).toHaveBeenCalledTimes(1);
    expect(h.rendererAdapter.renderScene).not.toHaveBeenCalled();

    drainNextYield();
    await flushMicrotasks(6);
    expect(newSpot.shadow.map).not.toBeNull();
    expect(newSpot.shadow.map.width).toBe(768);

    // Pause cancels an in-flight prewarm without mutating state
    h.session._invalidateFlashlightShadowPrewarm();
    newSpot.shadow.map = null;
    newSpot.castShadow = false;
    h.session._flashlightShadowActivated = false;
    expect(h.session._scheduleFlashlightShadowPrewarm(h.cfg)).toBe(true);
    h.session._cancelInFlightFlashlightShadowPrewarm();
    drainNextYield();
    await flushMicrotasks(6);
    expect(h.rendererAdapter.compileScene).toHaveBeenCalledTimes(1);
    expect(h.rendererAdapter.renderScene).toHaveBeenCalledTimes(1);
    expect(newSpot.shadow.map).toBeNull();
  });

  test('shadow map resize disposes old map and invalidates prewarm key', () => {
    const h = createSessionHarness('high', { castShadow: true, hasMap: true });
    const oldMap = h.spot.shadow.map;
    h.session._flashlightShadowPrewarmedKey =
      h.session._resolveFlashlightShadowPrewarmKey(h.cfg);
    h.session._flashlightShadowActivated = true;

    // Switch to Balanced (768 -> 512)
    const balancedCfg = resolveRenderConfig({ qualityPreset: 'balanced' });
    h.session._renderConfig = balancedCfg;
    h.session._appliedPresetId = 'balanced';
    h.session._syncFlashlightShadowSettings(balancedCfg);

    expect(oldMap.dispose).toHaveBeenCalledTimes(1);
    expect(h.spot.shadow.map).toBeNull();
    expect(h.spot.shadow.mapSize.width).toBe(512);
    expect(h.spot.shadow.mapSize.height).toBe(512);
    expect(h.session._flashlightShadowPrewarmedKey).toBeNull();
  });

  test('does not regress prewarm state if user activates flashlight mid-prewarm yield', async () => {
    mockYieldState.manual = true;
    const h = createSessionHarness('high', { castShadow: false, hasMap: false });

    expect(h.session._scheduleFlashlightShadowPrewarm(h.cfg)).toBe(true);

    // User toggles flashlight on during yield #1
    expect(h.session.toggleFlashlight()).toBe(true);
    const activeIntensity = h.spot.intensity;
    expect(activeIntensity).toBeGreaterThan(0);
    expect(h.spot.castShadow).toBe(true);

    drainNextYield();
    await flushMicrotasks(4);
    // Must not revert castShadow or intensity during or after compile
    expect(h.spot.castShadow).toBe(true);
    expect(h.spot.intensity).toBe(activeIntensity);

    drainNextYield();
    await flushMicrotasks(6);
    expect(h.spot.castShadow).toBe(true);
    expect(h.spot.intensity).toBe(activeIntensity);
    expect(h.spot.shadow.map).not.toBeNull();
  });

  test('skips prewarm when GL context is lost', async () => {
    const h = createSessionHarness('high', {
      castShadow: false,
      hasMap: false,
      contextLost: true,
    });

    expect(h.session._needsFlashlightShadowPrewarm(h.cfg)).toBe(false);
    expect(h.session._scheduleFlashlightShadowPrewarm(h.cfg)).toBe(false);
    await flushMicrotasks(6);
    expect(h.rendererAdapter.compileScene).not.toHaveBeenCalled();
    expect(h.rendererAdapter.renderScene).not.toHaveBeenCalled();
  });
});
