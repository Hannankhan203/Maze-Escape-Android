import fs from 'fs';
import path from 'path';

jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(async () => null),
  setItem: jest.fn(async () => undefined),
  removeItem: jest.fn(async () => undefined),
}));

jest.mock('react-native', () => ({
  Platform: { OS: 'android', select: (obj) => obj.android ?? obj.default },
  PixelRatio: { get: () => 2 },
}));

jest.mock('expo-audio', () => ({
  setAudioModeAsync: jest.fn(async () => undefined),
  createAudioPlayer: jest.fn(() => ({
    play: jest.fn(),
    pause: jest.fn(),
    remove: jest.fn(),
    seekTo: jest.fn(),
    volume: 1,
    loop: false,
  })),
}));

jest.mock('../../src/game/three/glRendererAdapter', () => ({
  createExpoWebGLRenderer: jest.fn(() => ({
    renderer: {
      dispose: jest.fn(),
      setPixelRatio: jest.fn(),
      setSize: jest.fn(),
      render: jest.fn(),
      shadowMap: { enabled: false, autoUpdate: false, needsUpdate: false },
    },
    getMetrics: jest.fn(() => ({
      aspect: 16 / 9,
      renderWidth: 640,
      renderHeight: 360,
      bufferWidth: 1280,
      bufferHeight: 720,
      renderScale: 0.5,
      usesScaledRenderTarget: false,
    })),
    dispose: jest.fn(),
  })),
}));

jest.mock('../../src/game/three/buildMazeScene', () => ({
  areMazeScenePresetTexturesCached: jest.fn(() => true),
  buildMazeScene: jest.fn(),
  buildMazeSceneAsync: jest.fn(),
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
  yieldToEventLoop: jest.fn(async () => undefined),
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
  ElevatorExitSequence: class MockElevatorExitSequence {},
}));

jest.mock('../../src/game/sequences/ElevatorExtractionSequence', () => ({
  ElevatorExtractionSequence: class MockElevatorExtractionSequence {},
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
    setScalar(s) {
      this.x = s;
      this.y = s;
      this.z = s;
      return this;
    }
    lengthSq() {
      return this.x * this.x + this.y * this.y + this.z * this.z;
    }
    distanceToSquared(v) {
      const dx = this.x - v.x;
      const dy = this.y - v.y;
      const dz = this.z - v.z;
      return dx * dx + dy * dy + dz * dz;
    }
    normalize() {
      const len = Math.hypot(this.x, this.y, this.z);
      if (len > 0) {
        this.x /= len;
        this.y /= len;
        this.z /= len;
      }
      return this;
    }
  }
  class Color {
    constructor(v = 0) {
      this.value = v;
    }
    set() {
      return this;
    }
    setHex(h) {
      this.value = h;
      return this;
    }
    copy(c) {
      this.value = c.value;
      return this;
    }
    clone() {
      return new Color(this.value);
    }
  }
  class Object3D {
    constructor() {
      this.position = new Vector3();
      this.rotation = { x: 0, y: 0, z: 0, set(x, y, z) { this.x = x; this.y = y; this.z = z; } };
      this.scale = new Vector3(1, 1, 1);
      this.children = [];
      this.parent = null;
      this.visible = true;
      this.userData = {};
    }
    add(child) {
      child.parent = this;
      this.children.push(child);
      return this;
    }
    remove(child) {
      const idx = this.children.indexOf(child);
      if (idx !== -1) this.children.splice(idx, 1);
      child.parent = null;
      return this;
    }
    traverse(fn) {
      fn(this);
      for (let i = 0; i < this.children.length; i += 1) {
        this.children[i].traverse?.(fn);
      }
    }
  }
  class Group extends Object3D {}
  class Scene extends Object3D {}
  class Light extends Object3D {
    constructor(color = 0xffffff, intensity = 1) {
      super();
      this.color = new Color(color);
      this.intensity = intensity;
    }
  }
  class SpotLight extends Light {
    constructor(color = 0xffffff, intensity = 1) {
      super(color, intensity);
      this.target = new Object3D();
    }
  }
  class PointLight extends Light {}
  class AmbientLight extends Light {}
  class HemisphereLight extends Light {}
  class DirectionalLight extends Light {}
  class BufferGeometry {
    constructor() {
      this.attributes = {};
    }
    setAttribute(name, attr) {
      this.attributes[name] = attr;
    }
    dispose() {}
  }
  class Material {
    constructor(params = {}) {
      Object.assign(this, params);
    }
    dispose() {}
  }
  class Mesh extends Object3D {
    constructor(geometry = new BufferGeometry(), material = new Material()) {
      super();
      this.geometry = geometry;
      this.material = material;
    }
  }
  class Texture {
    dispose() {}
  }
  class DataTexture extends Texture {}
  class BoxGeometry extends BufferGeometry {}
  class PlaneGeometry extends BufferGeometry {}
  class CylinderGeometry extends BufferGeometry {}
  class SphereGeometry extends BufferGeometry {}
  class RingGeometry extends BufferGeometry {}
  class ConeGeometry extends BufferGeometry {}
  class TorusGeometry extends BufferGeometry {}
  class CircleGeometry extends BufferGeometry {}
  class MeshStandardMaterial extends Material {}
  class MeshBasicMaterial extends Material {}
  class MeshLambertMaterial extends Material {}
  class MeshPhysicalMaterial extends Material {}
  class PerspectiveCamera extends Object3D {}
  class FogExp2 {}
  class Raycaster {
    set() {}
    intersectObjects() {
      return [];
    }
  }
  return {
    Vector3,
    Vector2: class Vector2 { constructor(x = 0, y = 0) { this.x = x; this.y = y; } },
    Color,
    Object3D,
    Group,
    Scene,
    SpotLight,
    PointLight,
    AmbientLight,
    HemisphereLight,
    DirectionalLight,
    BufferGeometry,
    BoxGeometry,
    PlaneGeometry,
    CylinderGeometry,
    SphereGeometry,
    RingGeometry,
    ConeGeometry,
    TorusGeometry,
    CircleGeometry,
    Material,
    MeshStandardMaterial,
    MeshBasicMaterial,
    MeshLambertMaterial,
    MeshPhysicalMaterial,
    Mesh,
    Texture,
    DataTexture,
    PerspectiveCamera,
    FogExp2,
    Raycaster,
    ACESFilmicToneMapping: 4,
    SRGBColorSpace: 'srgb',
    DoubleSide: 2,
    FrontSide: 0,
    BackSide: 1,
    LinearFilter: 1006,
    LinearMipmapLinearFilter: 1008,
    NearestFilter: 1003,
    RepeatWrapping: 1000,
    ClampToEdgeWrapping: 1001,
    RGBAFormat: 1023,
    UnsignedByteType: 1009,
    AdditiveBlending: 2,
    NormalBlending: 1,
    PCFSoftShadowMap: 2,
    PCFShadowMap: 1,
    BasicShadowMap: 0,
    MathUtils: {
      degToRad: (d) => (d * Math.PI) / 180,
      radToDeg: (r) => (r * 180) / Math.PI,
      clamp: (v, min, max) => Math.max(min, Math.min(max, v)),
    },
  };
});

import {
  COLLECTIBLE_CONFIG,
  COLLECTIBLE_TYPES,
} from '../../src/game/mechanics/collectiblesConfig';
import {
  createInitialGameState,
  gameReducer,
} from '../../src/game/engine/gameReducer';
import { NativeSceneSession } from '../../src/game/three/NativeSceneSession';

const ABILITY_EFFECT_TIMER_KEYS = [
  'echoRevealRemainingMs',
  'phantomVeilRemainingMs',
  'spectralCompassRemainingMs',
  'timeFragmentRemainingMs',
  'watchersEyeRemainingMs',
  'spiritLanternRemainingMs',
];

function createMinimalSession() {
  const session = new NativeSceneSession({
    gl: {
      drawingBufferWidth: 1280,
      drawingBufferHeight: 720,
      getError: jest.fn(() => 0),
    },
    deferSceneBuild: true,
  });
  session._initialized = true;
  session._paused = false;
  session._isGameOver = false;
  session._hasWon = false;
  session._elapsedSec = 10;
  session._maxBattery = 100;
  session._battery = 80;
  session._batteryDrainRate = 5;
  session._batteryRechargeRate = 4;
  session._flashlightActive = true;
  session._arrivalInteraction = { active: false };
  session._spawnSequenceActive = false;
  session._extractionSequenceActive = false;
  session._levelTransitionState = { active: false, phase: 'idle' };
  session._arrivalState = { active: false };
  session.isSpawnSequenceActive = () => Boolean(session._spawnSequenceActive);
  session.isExtractionSequenceActive = () =>
    Boolean(session._extractionSequenceActive);
  session.isLevelTransitionActive = () =>
    Boolean(session._levelTransitionState?.active);
  session.isArrivalActive = () => Boolean(session._arrivalState?.active);
  session._applySpotlightLightState = jest.fn();
  session._syncFlashlightRig = jest.fn();
  session._updateFlashlightShadowCache = jest.fn();
  session._publishFlashlightHud = jest.fn();
  session._publishSpecialCameraState = jest.fn();
  session._publishWeaponHud = jest.fn();
  session._onCollectiblePickup = jest.fn();
  session._onPickupRejected = jest.fn();
  session._pendingItemPickups = new Map();
  session._rejectedProximityById = new Map();
  session._lastRejectedNotifyById = new Map();
  session._gameplayState = {
    health: 50,
    maxHealth: 100,
    activeEffects: {},
  };
  session.mazeController = {
    collectibleManager: {
      consumePendingItem: jest.fn(),
    },
  };
  return session;
}

describe('CG-001 — Ability timer and Echo Pulse sequence protection', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date('2026-01-01T00:00:00.000Z'));
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  function createAbilityTickDriver() {
    const clock = {
      effects: {
        echoRevealRemainingMs: 0,
        phantomVeilRemainingMs: 4000,
        spectralCompassRemainingMs: 0,
        timeFragmentRemainingMs: 0,
        watchersEyeRemainingMs: 0,
        spiritLanternRemainingMs: 0,
      },
      echoPulseRemainingMs: 2000,
      pendingDeltaMs: 0,
    };
    let intervalId = null;
    const flushedDeltas = [];

    const flush = () => {
      if (clock.pendingDeltaMs > 0) {
        flushedDeltas.push(clock.pendingDeltaMs);
        clock.pendingDeltaMs = 0;
      }
    };

    const syncEffect = ({
      controlsBlocked = false,
      spawnActive = false,
      extractionActive = false,
      levelTransitionActive = false,
    }) => {
      if (intervalId !== null) {
        clearInterval(intervalId);
        intervalId = null;
      }
      const isSequenceActive = Boolean(spawnActive || extractionActive);
      const isAbilityTimerPaused = Boolean(
        controlsBlocked || isSequenceActive || levelTransitionActive
      );
      if (isAbilityTimerPaused) {
        flush();
        return;
      }
      let lastTickMs = Date.now();
      intervalId = setInterval(() => {
        const nowMs = Date.now();
        const deltaMs = Math.max(0, Math.min(250, nowMs - lastTickMs));
        lastTickMs = nowMs;
        if (deltaMs <= 0) return;

        let hadActive = false;
        for (let i = 0; i < ABILITY_EFFECT_TIMER_KEYS.length; i += 1) {
          const key = ABILITY_EFFECT_TIMER_KEYS[i];
          const prev = clock.effects[key] || 0;
          if (prev > 0) {
            hadActive = true;
            clock.effects[key] = prev <= deltaMs ? 0 : prev - deltaMs;
          }
        }
        if (hadActive) {
          clock.pendingDeltaMs += deltaMs;
        }
        if (clock.echoPulseRemainingMs > 0) {
          clock.echoPulseRemainingMs =
            clock.echoPulseRemainingMs <= deltaMs
              ? 0
              : clock.echoPulseRemainingMs - deltaMs;
        }
      }, 100);
    };

    const cleanup = () => {
      if (intervalId !== null) {
        clearInterval(intervalId);
        intervalId = null;
      }
    };

    return { clock, flushedDeltas, syncEffect, cleanup };
  }

  it('verifies GameplayScreen derives isAbilityTimerPaused from controlsBlocked, isSequenceActive, and levelTransitionActive', () => {
    const src = fs.readFileSync(
      path.join(__dirname, '..', '..', 'src', 'screens', 'GameplayScreen.jsx'),
      'utf8'
    );
    expect(src).toMatch(
      /const isAbilityTimerPaused = Boolean\(\s*controlsBlocked \|\| isSequenceActive \|\| levelTransitionActive\s*\);/
    );
    expect(src).toMatch(
      /useEffect\(\(\) => \{\s*if \(isAbilityTimerPaused\) \{\s*flushPendingAbilityTick\(\);\s*return undefined;\s*\}/
    );
  });

  it('ticks down normally during active gameplay', () => {
    const d = createAbilityTickDriver();
    d.syncEffect({});
    jest.advanceTimersByTime(500);
    expect(d.clock.effects.phantomVeilRemainingMs).toBe(3500);
    expect(d.clock.echoPulseRemainingMs).toBe(1500);
    expect(d.clock.pendingDeltaMs).toBe(500);
    d.cleanup();
  });

  it('freezes ability timers and Echo Pulse during Starting Lift and resumes with no elapsed jump', () => {
    const d = createAbilityTickDriver();
    d.syncEffect({});
    jest.advanceTimersByTime(300);
    expect(d.clock.effects.phantomVeilRemainingMs).toBe(3700);
    expect(d.clock.echoPulseRemainingMs).toBe(1700);

    // Enter Starting Lift sequence
    d.syncEffect({ spawnActive: true });
    expect(d.flushedDeltas).toEqual([300]);
    expect(d.clock.pendingDeltaMs).toBe(0);

    jest.advanceTimersByTime(3000);
    expect(d.clock.effects.phantomVeilRemainingMs).toBe(3700);
    expect(d.clock.echoPulseRemainingMs).toBe(1700);

    // Resume normal gameplay
    d.syncEffect({ spawnActive: false });
    jest.advanceTimersByTime(200);
    expect(d.clock.effects.phantomVeilRemainingMs).toBe(3500);
    expect(d.clock.echoPulseRemainingMs).toBe(1500);
    expect(d.clock.pendingDeltaMs).toBe(200);
    d.cleanup();
  });

  it('freezes ability timers and Echo Pulse during Extraction Lift and level transitions', () => {
    const d = createAbilityTickDriver();
    d.syncEffect({});
    jest.advanceTimersByTime(400);

    // Extraction Lift
    d.syncEffect({ extractionActive: true });
    jest.advanceTimersByTime(2500);
    expect(d.clock.effects.phantomVeilRemainingMs).toBe(3600);
    expect(d.clock.echoPulseRemainingMs).toBe(1600);

    // Inter-level transition
    d.syncEffect({ levelTransitionActive: true });
    jest.advanceTimersByTime(4000);
    expect(d.clock.effects.phantomVeilRemainingMs).toBe(3600);
    expect(d.clock.echoPulseRemainingMs).toBe(1600);

    // Resume cleanly
    d.syncEffect({});
    jest.advanceTimersByTime(100);
    expect(d.clock.effects.phantomVeilRemainingMs).toBe(3500);
    expect(d.clock.echoPulseRemainingMs).toBe(1500);
    d.cleanup();
  });
});

describe('CG-002 — Flashlight battery and toggle sequence protection', () => {
  it('drains battery while active and shuts off automatically on depletion during normal gameplay', () => {
    const session = createMinimalSession();
    session._battery = 10;
    session._batteryDrainRate = 5;
    session._flashlightActive = true;

    session._stepFlashlightAndBattery(1);
    expect(session._battery).toBe(5);
    expect(session._flashlightActive).toBe(true);
    expect(session._applySpotlightLightState).toHaveBeenCalledTimes(1);

    session._stepFlashlightAndBattery(2);
    expect(session._battery).toBe(0);
    expect(session._flashlightActive).toBe(false);
    expect(session._publishFlashlightHud).toHaveBeenCalledWith(true, 'depleted');
    expect(session._publishSpecialCameraState).toHaveBeenCalledWith(false);
  });

  it('recharges battery while inactive during normal gameplay', () => {
    const session = createMinimalSession();
    session._battery = 40;
    session._flashlightActive = false;

    session._stepFlashlightAndBattery(2);
    expect(session._battery).toBe(48);
    expect(session._applySpotlightLightState).toHaveBeenCalledTimes(1);
  });

  it('freezes both drain and recharge during Starting Lift, Extraction Lift, and level transition while preserving light sync', () => {
    const session = createMinimalSession();

    // Starting Lift (active flashlight -> must not drain)
    session._spawnSequenceActive = true;
    session._flashlightActive = true;
    session._battery = 75;
    session._stepFlashlightAndBattery(2);
    expect(session._battery).toBe(75);
    expect(session._applySpotlightLightState).toHaveBeenCalledTimes(1);

    // Extraction Lift (inactive flashlight -> must not recharge)
    session._spawnSequenceActive = false;
    session._extractionSequenceActive = true;
    session._flashlightActive = false;
    session._battery = 50;
    session._stepFlashlightAndBattery(3);
    expect(session._battery).toBe(50);
    expect(session._applySpotlightLightState).toHaveBeenCalledTimes(2);

    // Level transition (active -> must not drain)
    session._extractionSequenceActive = false;
    session._levelTransitionState = { active: true, phase: 'traveling' };
    session._flashlightActive = true;
    session._battery = 60;
    session._stepFlashlightAndBattery(4);
    expect(session._battery).toBe(60);
    expect(session._applySpotlightLightState).toHaveBeenCalledTimes(3);

    // Resume normal gameplay -> drains only the new frame dt
    session._levelTransitionState = { active: false, phase: 'idle' };
    session._stepFlashlightAndBattery(0.5);
    expect(session._battery).toBeCloseTo(57.5, 5);
  });

  it('ignores non-positive and NaN dt values safely', () => {
    const session = createMinimalSession();
    session._battery = 50;
    session._flashlightActive = true;

    session._stepFlashlightAndBattery(NaN);
    session._stepFlashlightAndBattery(-1);
    session._stepFlashlightAndBattery(0);
    expect(session._battery).toBe(50);
  });

  it('rejects direct toggleFlashlight() calls during protected sequences and arrival interaction, then allows toggle afterward', () => {
    const session = createMinimalSession();
    session._flashlightActive = false;
    session._battery = 80;

    session._spawnSequenceActive = true;
    expect(session.toggleFlashlight()).toBe(false);
    expect(session._flashlightActive).toBe(false);

    session._spawnSequenceActive = false;
    session._extractionSequenceActive = true;
    expect(session.toggleFlashlight()).toBe(false);
    expect(session._flashlightActive).toBe(false);

    session._extractionSequenceActive = false;
    session._levelTransitionState = { active: true, phase: 'opening_doors' };
    expect(session.toggleFlashlight()).toBe(false);
    expect(session._flashlightActive).toBe(false);

    session._levelTransitionState = { active: false, phase: 'idle' };
    session._arrivalInteraction = { active: true };
    expect(session.toggleFlashlight()).toBe(false);
    expect(session._flashlightActive).toBe(false);

    session._arrivalInteraction = { active: false };
    expect(session.toggleFlashlight()).toBe(true);
    expect(session._flashlightActive).toBe(true);
    expect(session._syncFlashlightRig).toHaveBeenCalledTimes(1);
    expect(session._updateFlashlightShadowCache).toHaveBeenCalledTimes(1);
    expect(session._publishFlashlightHud).toHaveBeenCalledWith(true, 'manual');
  });
});

describe('CG-003 — Authoritative HEALTH_CAPSULE and ENERGY_CELL restoration', () => {
  it('restores exactly 25 health on HEALTH_CAPSULE pickup and agrees with gameReducer', () => {
    const expectedRestore =
      COLLECTIBLE_CONFIG[COLLECTIBLE_TYPES.HEALTH_CAPSULE].restorePercent;
    expect(expectedRestore).toBe(25);

    const session = createMinimalSession();
    session._gameplayState = { health: 40, maxHealth: 100 };
    const capsule = {
      id: 'hc-1',
      type: COLLECTIBLE_TYPES.HEALTH_CAPSULE,
      row: 1,
      col: 1,
    };

    session._handleItemContact(capsule, { source: 'test' });
    expect(session._gameplayState.health).toBe(65);
    expect(session._onCollectiblePickup).toHaveBeenCalledTimes(1);

    const baseState = {
      ...createInitialGameState({ level: 1, seed: 'cg003-test' }),
      health: 40,
      maxHealth: 100,
      items: [capsule],
    };
    const reduced = gameReducer(baseState, {
      type: 'COLLECT_ITEM',
      itemId: 'hc-1',
    });
    expect(reduced.health).toBe(65);
    expect(reduced.health).toBe(session._gameplayState.health);
  });

  it('clamps health to maxHealth and rejects pickup when already full', () => {
    const session = createMinimalSession();
    session._gameplayState = { health: 90, maxHealth: 100 };
    session._handleItemContact(
      { id: 'hc-clamp', type: COLLECTIBLE_TYPES.HEALTH_CAPSULE },
      { source: 'test' }
    );
    expect(session._gameplayState.health).toBe(100);

    session._handleItemContact(
      { id: 'hc-full', type: COLLECTIBLE_TYPES.HEALTH_CAPSULE },
      { source: 'test' }
    );
    expect(session._onPickupRejected).toHaveBeenCalledWith(
      expect.objectContaining({ reason: 'health_full' })
    );
    expect(session._gameplayState.health).toBe(100);
  });

  it('handles missing or malformed restorePercent metadata safely using COLLECTIBLE_CONFIG', () => {
    const malformedValues = [undefined, null, NaN, -15, 0, 'invalid'];
    for (let i = 0; i < malformedValues.length; i += 1) {
      const session = createMinimalSession();
      session._gameplayState = { health: 30, maxHealth: 100 };
      session._handleItemContact(
        {
          id: `hc-bad-${i}`,
          type: COLLECTIBLE_TYPES.HEALTH_CAPSULE,
          restorePercent: malformedValues[i],
        },
        { source: 'test' }
      );
      expect(session._gameplayState.health).toBe(55);
    }
  });

  it('retains authoritative 30% restoration for ENERGY_CELL pickups', () => {
    expect(COLLECTIBLE_CONFIG[COLLECTIBLE_TYPES.ENERGY_CELL].restorePercent).toBe(30);

    const session = createMinimalSession();
    session._battery = 40;
    session._maxBattery = 100;
    session.restoreBattery = jest.fn((amount) => {
      session._battery = Math.min(session._maxBattery, session._battery + amount);
    });

    session._handleItemContact(
      { id: 'ec-1', type: COLLECTIBLE_TYPES.ENERGY_CELL },
      { source: 'test' }
    );
    expect(session.restoreBattery).toHaveBeenCalledWith(30, { reason: 'pickup' });
    expect(session._battery).toBe(70);
  });

  it('prevents repeated contact with the same HEALTH_CAPSULE from restoring twice', () => {
    const session = createMinimalSession();
    session._gameplayState = { health: 20, maxHealth: 100 };
    const capsule = {
      id: 'hc-dup',
      type: COLLECTIBLE_TYPES.HEALTH_CAPSULE,
    };

    session._handleItemContact(capsule, { source: 'test' });
    session._handleItemContact(capsule, { source: 'test' });

    expect(session._gameplayState.health).toBe(45);
    expect(session._onCollectiblePickup).toHaveBeenCalledTimes(1);
  });
});
