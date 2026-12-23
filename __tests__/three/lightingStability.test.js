jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(async () => null),
  setItem: jest.fn(async () => undefined),
  removeItem: jest.fn(async () => undefined),
}));

jest.mock('three', () => {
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
      this.name = '';
      this.visible = true;
      this.position = new Vector3();
      this.rotation = { x: 0, y: 0, z: 0, order: 'XYZ', set(x, y, z) { this.x = x; this.y = y; this.z = z; } };
      this.children = [];
      this.parent = null;
      this.userData = {};
      this.castShadow = false;
      this.receiveShadow = false;
    }
    add(...items) {
      for (const item of items) {
        if (!item) continue;
        if (item.parent && item.parent !== this) {
          item.parent.remove(item);
        }
        item.parent = this;
        if (!this.children.includes(item)) {
          this.children.push(item);
        }
      }
      return this;
    }
    remove(item) {
      this.children = this.children.filter((c) => c !== item);
      if (item && item.parent === this) item.parent = null;
      return this;
    }
    clear() {
      for (const c of this.children) {
        if (c) c.parent = null;
      }
      this.children = [];
      return this;
    }
    updateMatrixWorld() {}
    traverse(cb) {
      cb(this);
      for (const c of this.children) {
        if (c && typeof c.traverse === 'function') c.traverse(cb);
      }
    }
  }

  class Light extends Object3D {
    constructor(color = 0xffffff, intensity = 1) {
      super();
      this.color = { hex: color, setHex(h) { this.hex = h; } };
      this.intensity = intensity;
    }
    dispose() {}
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
    Vector2: class Vector2 {
      constructor(x = 0, y = 0) {
        this.x = x;
        this.y = y;
      }
      set(x, y) {
        this.x = x;
        this.y = y;
        return this;
      }
    },
    Vector3,
    Quaternion: class Quaternion {},
    Matrix4: class Matrix4 {},
    Color: class Color {
      constructor(v = 0) {
        this.v = v;
        this.isColor = true;
      }
      setHex(v) {
        this.v = v;
        return this;
      }
    },
    FogExp2: class FogExp2 {
      constructor(color, density) {
        this.color = { hex: color, setHex(h) { this.hex = h; } };
        this.density = density;
        this.isFogExp2 = true;
      }
    },
    Object3D,
    Group: class Group extends Object3D {},
    Scene: class Scene extends Object3D {
      constructor() {
        super();
        this.fog = null;
        this.background = null;
      }
    },
    PerspectiveCamera: class PerspectiveCamera extends Object3D {},
    OrthographicCamera: class OrthographicCamera extends Object3D {},
    Mesh: class Mesh extends Object3D {
      constructor(geometry, material) {
        super();
        this.geometry = geometry;
        this.material = material;
      }
    },
    BoxGeometry: class BoxGeometry {
      constructor(w = 1, h = 1, d = 1) {
        this.w = w;
        this.h = h;
        this.d = d;
      }
      dispose() {}
    },
    DynamicDrawUsage: 35048,
    BufferAttribute: class BufferAttribute {
      constructor(array, itemSize) {
        this.array = array;
        this.itemSize = itemSize;
        this.needsUpdate = false;
      }
      setUsage(usage) {
        this.usage = usage;
        return this;
      }
    },
    BufferGeometry: class BufferGeometry {
      constructor() {
        this.attributes = {};
      }
      setAttribute(name, attr) {
        this.attributes[name] = attr;
        return this;
      }
      setDrawRange(start, count) {
        this.drawRange = { start, count };
      }
      computeBoundingBox() {}
      computeBoundingSphere() {}
      dispose() {}
    },
    PointsMaterial: class PointsMaterial {
      constructor(params = {}) {
        Object.assign(this, params);
      }
      dispose() {}
    },
    Points: class Points extends Object3D {
      constructor(geometry, material) {
        super();
        this.geometry = geometry;
        this.material = material;
      }
    },
    AmbientLight: class AmbientLight extends Light {},
    HemisphereLight: class HemisphereLight extends Light {
      constructor(skyColor, groundColor, intensity = 1) {
        super(skyColor, intensity);
        this.groundColor = { hex: groundColor, setHex(h) { this.hex = h; } };
      }
    },
    DirectionalLight: class DirectionalLight extends Light {},
    PointLight: class PointLight extends Light {
      constructor(color, intensity = 1, distance = 0, decay = 2) {
        super(color, intensity);
        this.distance = distance;
        this.decay = decay;
      }
    },
    SpotLight: class SpotLight extends Light {
      constructor(color, intensity = 1, distance = 0, angle = 0.5, penumbra = 0.5, decay = 2) {
        super(color, intensity);
        this.distance = distance;
        this.angle = angle;
        this.penumbra = penumbra;
        this.decay = decay;
        this.shadow = { needsUpdate: false, autoUpdate: false, map: null };
      }
    },
    MathUtils: {
      degToRad: (d) => (d * Math.PI) / 180,
      radToDeg: (r) => (r * 180) / Math.PI,
      clamp: (v, lo, hi) => Math.max(lo, Math.min(hi, v)),
    },
  };
});

jest.mock('../../src/game/three/mazeSurfaceTextures', () => ({
  getMazeSurfaceTextureSet: jest.fn(() => ({
    floor: { map: {} },
    wall: { map: {} },
    ceiling: { map: {} },
  })),
  resolveTextureQualityPreset: jest.fn((p) => p || 'performance'),
  syncMaterialSurfaceBundle: jest.fn(),
}));

jest.mock('../../src/game/three/undergroundBackdrop', () => ({
  buildUndergroundBackdrop: jest.fn(() => null),
  buildUndergroundBackdropAsync: jest.fn(async () => null),
  disposeUndergroundBackdrop: jest.fn(),
  syncUndergroundBackdropQuality: jest.fn(),
  updateUndergroundBackdrop: jest.fn(),
}));

jest.mock('../../src/game/three/buildElevatorScenery', () => ({
  subtractCutoutRectsFromBoxes: jest.fn((boxes) => boxes),
}));

jest.mock('../../src/game/three/geometryOptimization', () => ({
  buildMergedBoxesWithCulling: jest.fn(() => null),
}));

jest.mock('../../src/game/three/sharedResources', () => ({
  MAX_CACHED_QUALITY_PRESETS: 2,
  createTieredMaterial: jest.fn((params) => ({
    ...params,
    dispose: jest.fn(),
  })),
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
  yieldToEventLoop: jest.fn(async () => undefined),
}));

jest.mock('../../src/game/world/worldCoords', () => ({
  CELL_SIZE: 3.5,
}));

jest.mock('../../src/game/generation/hidingSpotPlacement', () => ({
  resolveFloorHatchCutouts: jest.fn(() => []),
}));

jest.mock('../../src/game/three/buildMazeScene', () => ({
  areMazeScenePresetTexturesCached: jest.fn(() => true),
  buildMazeScene: jest.fn(),
  buildMazeSceneAsync: jest.fn(),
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
const {
  buildEnvironment,
  applyEnvironmentConfig,
  stepSpiritLanternLighting,
  disposeEnvironment,
} = require('../../src/game/three/buildEnvironment');
const {
  computeFlashlightIntensity,
} = require('../../src/game/mechanics/flashlightConfig');

const PRESETS = ['performance', 'balanced', 'high'];

function trackVisibleChanges(obj) {
  let _visible = obj.visible;
  const writes = [];
  Object.defineProperty(obj, 'visible', {
    configurable: true,
    enumerable: true,
    get() {
      return _visible;
    },
    set(val) {
      writes.push(val);
      _visible = val;
    },
  });
  return {
    writes,
    forceRaw(val) {
      _visible = val;
    },
  };
}

function createSpotlightHarness(presetId) {
  const spot = new THREE.SpotLight(0xfff1d6, 0, 26, 0.55, 0.65, 1.5);
  spot.visible = true;
  spot.castShadow = presetId === 'high';
  const spotlightTarget = new THREE.Object3D();
  const flashlightRig = new THREE.Group();
  const camera = new THREE.PerspectiveCamera();
  const cameraRig = new THREE.Group();

  const session = Object.create(NativeSceneSession.prototype);
  session.isDisposed = false;
  session._appliedPresetId = presetId;
  session._renderConfig = { presetId };
  session._flashlightActive = false;
  session._battery = 100;
  session._elapsedSec = 1;
  session._isGameOver = false;
  session._hasWon = false;
  session._flashlightShadowActivated = presetId !== 'high';
  session._flashlightParentMode = 'fp';
  session._flashlightEvalScratch = {
    active: false,
    battery: 100,
    elapsedSec: 0,
    isGameOver: false,
    hasWon: false,
  };
  session._flashlightShadowCache = {
    hadShadowMap: false,
    hasRendered: false,
    wasVisible: false,
    dirty: false,
    castShadow: spot.castShadow,
    mapSize: 512,
    pendingPrewarm: false,
    lastRenderElapsedSec: -Infinity,
  };
  session.camera = camera;
  session.cameraRig = cameraRig;
  session.renderer = { shadowMap: { enabled: presetId !== 'performance' } };
  session.mazeController = { spotlight: spot, spotlightTarget, flashlightRig };
  session._isHighShadowDeferralActive = jest.fn(() => false);
  session._syncFlashlightShadowSettings = jest.fn();
  session._resolvePresentationFlags = jest.fn(() => ({ effectiveTp: false }));
  session._isFlashlightLit = NativeSceneSession.prototype._isFlashlightLit;

  return { session, spot, spotlightTarget, flashlightRig, camera };
}

function createMinimalMaze() {
  return {
    width: 5,
    height: 5,
    floorHatchCutouts: [],
    start: { x: 0, y: 0 },
    exit: { x: 4, y: 4 },
  };
}

describe('Lighting and Shader Stability (Prompt 05)', () => {
  describe('Performance, Balanced, and High spotlight visibility stability', () => {
    test.each(PRESETS)(
      'keeps spotlight.visible=true permanently while toggling intensity on %s preset',
      (presetId) => {
        const { session, spot } = createSpotlightHarness(presetId);
        const tracker = trackVisibleChanges(spot);

        // 1. Starts inactive: visible=true, intensity=0
        const offIntensity = session._applySpotlightLightState(0.5);
        expect(offIntensity).toBe(0);
        expect(spot.visible).toBe(true);
        expect(spot.intensity).toBe(0);
        expect(session._isFlashlightLit()).toBe(false);

        // 2. Flashlight turned on: visible=true, intensity matches computeFlashlightIntensity
        session._flashlightActive = true;
        session._battery = 100;
        const expectedOn = computeFlashlightIntensity({
          active: true,
          battery: 100,
          elapsedSec: 1.0,
          isGameOver: false,
          hasWon: false,
        });
        const onIntensity = session._applySpotlightLightState(1.0);
        expect(onIntensity).toBeCloseTo(expectedOn, 6);
        expect(onIntensity).toBeGreaterThan(0);
        expect(spot.visible).toBe(true);
        expect(spot.intensity).toBeCloseTo(expectedOn, 6);
        expect(session._isFlashlightLit()).toBe(true);

        // 3. Battery depleted to 0: visible stays true, intensity drops to 0
        session._battery = 0;
        expect(session._applySpotlightLightState(2.0)).toBe(0);
        expect(spot.visible).toBe(true);
        expect(spot.intensity).toBe(0);
        expect(session._isFlashlightLit()).toBe(false);

        // 4. Battery restored, then game over & won states: visible stays true, intensity=0
        session._battery = 80;
        session._isGameOver = true;
        expect(session._applySpotlightLightState(3.0)).toBe(0);
        expect(spot.visible).toBe(true);
        expect(spot.intensity).toBe(0);

        session._isGameOver = false;
        session._hasWon = true;
        expect(session._applySpotlightLightState(4.0)).toBe(0);
        expect(spot.visible).toBe(true);
        expect(spot.intensity).toBe(0);

        // 5. Rapid repeated toggles never flip visible=false
        session._hasWon = false;
        for (let i = 0; i < 10; i += 1) {
          session._flashlightActive = i % 2 === 0;
          session._applySpotlightLightState(5.0 + i * 0.1);
          expect(spot.visible).toBe(true);
        }

        // No call ever wrote visible=false
        expect(tracker.writes).not.toContain(false);
      }
    );

    test.each(PRESETS)(
      'restores spotlight.visible=true if externally hidden on %s preset',
      (presetId) => {
        const { session, spot } = createSpotlightHarness(presetId);

        spot.visible = false;
        session._applySpotlightLightState(0.5);
        expect(spot.visible).toBe(true);
        expect(spot.intensity).toBe(0);

        spot.visible = false;
        session._syncFlashlightRig();
        expect(spot.visible).toBe(true);

        spot.visible = false;
        session._updateFlashlightShadowCache();
        expect(spot.visible).toBe(true);
      }
    );
  });

  describe('Spirit Lantern light visibility stability and lifecycle', () => {
    test.each(PRESETS)(
      'initializes spiritLanternLight visible=true at intensity=0 on %s preset and preserves fillLight preset rules',
      (presetId) => {
        const scene = new THREE.Scene();
        const renderConfig = {
          presetId,
          environment: { fogEnabled: true, enableFillLight: true },
        };
        const envRoot = buildEnvironment(createMinimalMaze(), { renderConfig });
        try {
          const { spiritLanternLight, fillLight } = envRoot.userData.lights;
          expect(spiritLanternLight).toBeDefined();
          expect(spiritLanternLight.visible).toBe(true);
          expect(spiritLanternLight.intensity).toBe(0);
          expect(spiritLanternLight.castShadow).toBe(false);

          // fillLight preset contract remains intact (High only)
          expect(fillLight.visible).toBe(presetId === 'high');
        } finally {
          disposeEnvironment(envRoot, scene);
        }
      }
    );

    test.each(PRESETS)(
      'keeps spiritLanternLight.visible=true through activation, fade-out, repeated toggles, and reducedMotion on %s preset',
      (presetId) => {
        const scene = new THREE.Scene();
        const renderConfig = {
          presetId,
          environment: { fogEnabled: true, enableFillLight: true },
        };
        const envRoot = buildEnvironment(createMinimalMaze(), { renderConfig });
        applyEnvironmentConfig(envRoot, scene, renderConfig);
        try {
          const ud = envRoot.userData;
          const lantern = ud.lights.spiritLanternLight;
          const baseAmbient = ud.lights.ambientLight.intensity;
          const baseHemi = ud.lights.hemiLight.intensity;
          const baseFill = ud.lights.fillLight.intensity;
          const baseFog = scene.fog.density;
          const tracker = trackVisibleChanges(lantern);

          // Inactive baseline
          const w0 = stepSpiritLanternLighting(envRoot, scene, {
            active: false,
            playerPosition: { x: 4, y: 0, z: -2 },
            dt: 0.016,
          });
          expect(w0).toBe(0);
          expect(lantern.visible).toBe(true);
          expect(lantern.intensity).toBe(0);

          // Smooth ramp-up to full activation (0.38s blend)
          let prevWeight = 0;
          for (let i = 0; i < 30; i += 1) {
            const w = stepSpiritLanternLighting(envRoot, scene, {
              active: true,
              playerPosition: { x: 5, y: 0.5, z: -3 },
              dt: 0.02,
            });
            expect(w).toBeGreaterThanOrEqual(prevWeight);
            expect(lantern.visible).toBe(true);
            expect(lantern.intensity).toBeCloseTo(2.6 * w, 6);
            prevWeight = w;
          }
          expect(prevWeight).toBe(1);
          expect(lantern.intensity).toBeCloseTo(2.6, 6);
          expect(lantern.position.x).toBe(5);
          expect(lantern.position.y).toBeCloseTo(2.15, 6);
          expect(lantern.position.z).toBe(-3);
          expect(scene.fog.density).toBeCloseTo(baseFog * (1 - 0.48), 6);

          // Smooth fade-out back to exact zero with no stale state
          for (let i = 0; i < 30; i += 1) {
            const w = stepSpiritLanternLighting(envRoot, scene, {
              active: false,
              playerPosition: { x: 6, y: 0, z: -4 },
              dt: 0.02,
            });
            expect(w).toBeLessThanOrEqual(prevWeight);
            expect(lantern.visible).toBe(true);
            expect(lantern.intensity).toBeCloseTo(2.6 * w, 6);
            prevWeight = w;
          }
          expect(prevWeight).toBe(0);
          expect(lantern.intensity).toBe(0);
          expect(ud.lights.ambientLight.intensity).toBeCloseTo(baseAmbient, 6);
          expect(ud.lights.hemiLight.intensity).toBeCloseTo(baseHemi, 6);
          expect(ud.lights.fillLight.intensity).toBeCloseTo(baseFill, 6);
          expect(scene.fog.density).toBeCloseTo(baseFog, 6);

          // Rapid repeated toggles never flip visible=false
          for (let i = 0; i < 20; i += 1) {
            const active = i % 2 === 0;
            stepSpiritLanternLighting(envRoot, scene, {
              active,
              playerPosition: { x: i, y: 0, z: -i },
              dt: 0.05,
            });
            expect(lantern.visible).toBe(true);
          }

          // reducedMotion snaps immediately on & off while keeping visible=true
          expect(
            stepSpiritLanternLighting(envRoot, scene, {
              active: true,
              playerPosition: { x: 10, y: 1, z: 2 },
              dt: 0.016,
              reducedMotion: true,
            })
          ).toBe(1);
          expect(lantern.visible).toBe(true);
          expect(lantern.intensity).toBeCloseTo(2.6, 6);
          expect(lantern.position.x).toBe(10);
          expect(lantern.position.y).toBeCloseTo(2.65, 6);
          expect(lantern.position.z).toBe(2);

          expect(
            stepSpiritLanternLighting(envRoot, scene, {
              active: false,
              playerPosition: { x: 10, y: 1, z: 2 },
              dt: 0.016,
              reducedMotion: true,
            })
          ).toBe(0);
          expect(lantern.visible).toBe(true);
          expect(lantern.intensity).toBe(0);
          expect(scene.fog.density).toBeCloseTo(baseFog, 6);

          // Horror scaling while inactive keeps lantern.visible=true and intensity=0
          stepSpiritLanternLighting(envRoot, scene, {
            active: false,
            dt: 0.016,
            lightScale: 0.4,
            lightsUnderHorror: true,
          });
          expect(lantern.visible).toBe(true);
          expect(lantern.intensity).toBe(0);
          expect(ud.lights.ambientLight.intensity).toBeCloseTo(baseAmbient * 0.4, 6);

          // Restore if externally hidden
          tracker.forceRaw(false);
          stepSpiritLanternLighting(envRoot, scene, { active: false, dt: 0.016 });
          expect(lantern.visible).toBe(true);

          // No step ever wrote visible=false
          expect(tracker.writes).not.toContain(false);
        } finally {
          disposeEnvironment(envRoot, scene);
        }
      }
    );

    test('applyEnvironmentConfig keeps spiritLanternLight.visible=true across preset switches', () => {
      const scene = new THREE.Scene();
      const envRoot = buildEnvironment(createMinimalMaze(), {
        renderConfig: {
          presetId: 'high',
          environment: { fogEnabled: true, enableFillLight: true },
        },
      });
      try {
        const { spiritLanternLight, fillLight } = envRoot.userData.lights;
        const tracker = trackVisibleChanges(spiritLanternLight);

        for (const preset of ['performance', 'balanced', 'high', 'performance']) {
          // Inactive weight
          envRoot.userData.spiritLanternWeight = 0;
          applyEnvironmentConfig(envRoot, scene, {
            presetId: preset,
            environment: { fogEnabled: true, enableFillLight: true },
          });
          expect(spiritLanternLight.visible).toBe(true);
          expect(spiritLanternLight.intensity).toBe(0);
          expect(fillLight.visible).toBe(preset === 'high');

          // Active weight
          envRoot.userData.spiritLanternWeight = 0.5;
          applyEnvironmentConfig(envRoot, scene, {
            presetId: preset,
            environment: { fogEnabled: true, enableFillLight: true },
          });
          expect(spiritLanternLight.visible).toBe(true);
          expect(spiritLanternLight.intensity).toBeCloseTo(1.3, 6);
          expect(fillLight.visible).toBe(preset === 'high');
        }

        // Externally hidden is restored by applyEnvironmentConfig
        tracker.forceRaw(false);
        applyEnvironmentConfig(envRoot, scene, {
          presetId: 'performance',
          environment: { fogEnabled: true, enableFillLight: true },
        });
        expect(spiritLanternLight.visible).toBe(true);

        expect(tracker.writes).not.toContain(false);
      } finally {
        disposeEnvironment(envRoot, scene);
      }
    });
  });
});
