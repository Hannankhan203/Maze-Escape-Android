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
    volume: 1,
    loop: false,
    muted: false,
    playing: false,
    play: jest.fn(),
    pause: jest.fn(),
    seekTo: jest.fn(),
    remove: jest.fn(),
    addListener: jest.fn(() => ({ remove: jest.fn() })),
  })),
}));

jest.mock('../../src/game/three/glRendererAdapter', () => ({
  createExpoWebGLRenderer: jest.fn(),
}));

jest.mock('../../src/game/three/buildMazeScene', () => ({
  buildMazeScene: jest.fn(),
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
    add(v) {
      this.x += v.x;
      this.y += v.y;
      this.z += v.z;
      return this;
    }
    sub(v) {
      this.x -= v.x;
      this.y -= v.y;
      this.z -= v.z;
      return this;
    }
    addScaledVector(v, s) {
      this.x += v.x * s;
      this.y += v.y * s;
      this.z += v.z * s;
      return this;
    }
    distanceTo(v) {
      return Math.hypot(this.x - v.x, this.y - v.y, this.z - v.z);
    }
    normalize() {
      const len = Math.hypot(this.x, this.y, this.z) || 1;
      this.x /= len;
      this.y /= len;
      this.z /= len;
      return this;
    }
    crossVectors(a, b) {
      this.x = a.y * b.z - a.z * b.y;
      this.y = a.z * b.x - a.x * b.z;
      this.z = a.x * b.y - a.y * b.x;
      return this;
    }
    lengthSq() {
      return this.x * this.x + this.y * this.y + this.z * this.z;
    }
  }
  class Quaternion {
    constructor(x = 0, y = 0, z = 0, w = 1) {
      this.x = x;
      this.y = y;
      this.z = z;
      this.w = w;
    }
    set(x, y, z, w) {
      this.x = x;
      this.y = y;
      this.z = z;
      this.w = w;
      return this;
    }
    copy(q) {
      return this.set(q.x, q.y, q.z, q.w);
    }
    setFromEuler() {
      return this;
    }
    invert() {
      return this;
    }
    multiply() {
      return this;
    }
    slerp() {
      return this;
    }
  }
  class Euler {
    constructor(x = 0, y = 0, z = 0, order = 'XYZ') {
      this.x = x;
      this.y = y;
      this.z = z;
      this.order = order;
    }
    set(x, y, z, order = this.order) {
      this.x = x;
      this.y = y;
      this.z = z;
      this.order = order;
      return this;
    }
    setFromQuaternion() {
      return this;
    }
  }
  class Matrix4 {
    constructor() {
      this.elements = new Float32Array(16);
      this.elements[0] = 1;
      this.elements[5] = 1;
      this.elements[10] = 1;
      this.elements[15] = 1;
    }
    identity() {
      return this;
    }
    copy(m) {
      this.elements.set(m.elements);
      return this;
    }
    invert() {
      return this;
    }
  }
  class Color {
    constructor(c = 0) {
      this.value = c;
    }
    set(c) {
      this.value = c;
      return this;
    }
    clone() {
      return new Color(this.value);
    }
  }
  class Object3D {
    constructor() {
      this.isObject3D = true;
      this.name = '';
      this.visible = true;
      this.position = new Vector3();
      this.rotation = new Euler();
      this.quaternion = new Quaternion();
      this.scale = new Vector3(1, 1, 1);
      this.matrixWorld = new Matrix4();
      this.children = [];
      this.parent = null;
      this.userData = {};
      this.castShadow = false;
      this.receiveShadow = false;
    }
    add(...items) {
      for (const item of items) {
        if (!item) continue;
        if (item.parent) item.parent.remove(item);
        item.parent = this;
        this.children.push(item);
      }
      return this;
    }
    remove(item) {
      const idx = this.children.indexOf(item);
      if (idx !== -1) {
        this.children.splice(idx, 1);
        item.parent = null;
      }
      return this;
    }
    updateMatrixWorld() {
      this.matrixWorld.elements[12] =
        (this.parent?.matrixWorld?.elements[12] || 0) + this.position.x;
      this.matrixWorld.elements[13] =
        (this.parent?.matrixWorld?.elements[13] || 0) + this.position.y;
      this.matrixWorld.elements[14] =
        (this.parent?.matrixWorld?.elements[14] || 0) + this.position.z;
      for (const c of this.children) {
        c.updateMatrixWorld?.(true);
      }
    }
    getWorldPosition(out = new Vector3()) {
      const e = this.matrixWorld.elements;
      return out.set(e[12], e[13], e[14]);
    }
    getWorldQuaternion(out = new Quaternion()) {
      return out.copy(this.quaternion);
    }
    getWorldDirection(out = new Vector3()) {
      return out.set(0, 0, -1);
    }
    traverse(fn) {
      fn(this);
      for (const c of this.children) c.traverse?.(fn);
    }
  }
  class Group extends Object3D {}
  class Mesh extends Object3D {
    constructor(geometry, material) {
      super();
      this.isMesh = true;
      this.geometry = geometry || null;
      this.material = material || null;
    }
  }
  class PerspectiveCamera extends Object3D {
    constructor(fov = 70, aspect = 1, near = 0.1, far = 100) {
      super();
      this.fov = fov;
      this.aspect = aspect;
      this.near = near;
      this.far = far;
    }
    updateProjectionMatrix() {}
  }
  class BoxGeometry {
    dispose() {}
  }
  class MeshBasicMaterial {
    constructor(opts = {}) {
      Object.assign(this, opts);
    }
    dispose() {}
  }
  class MeshStandardMaterial extends MeshBasicMaterial {}
  class BufferGeometry {
    setAttribute() {}
    dispose() {}
  }
  class BufferAttribute {}
  class ShaderMaterial extends MeshBasicMaterial {}
  class SpotLight extends Object3D {
    constructor() {
      super();
      this.target = new Object3D();
      this.shadow = { mapSize: { width: 512, height: 512 }, map: null };
    }
  }
  class PointLight extends Object3D {}
  class AmbientLight extends Object3D {}
  class HemisphereLight extends Object3D {}
  class FogExp2 {}
  class DataTexture {
    dispose() {}
  }
  class Texture {
    dispose() {}
  }
  class Scene extends Object3D {}

  return {
    Vector3,
    Vector2: class { constructor(x = 0, y = 0) { this.x = x; this.y = y; } },
    Quaternion,
    Euler,
    Matrix4,
    Color,
    Object3D,
    Group,
    Mesh,
    Scene,
    PerspectiveCamera,
    OrthographicCamera: PerspectiveCamera,
    BoxGeometry,
    PlaneGeometry: BoxGeometry,
    CylinderGeometry: BoxGeometry,
    SphereGeometry: BoxGeometry,
    BufferGeometry,
    BufferAttribute,
    MeshBasicMaterial,
    MeshStandardMaterial,
    MeshLambertMaterial: MeshBasicMaterial,
    MeshPhongMaterial: MeshBasicMaterial,
    ShaderMaterial,
    SpotLight,
    PointLight,
    AmbientLight,
    HemisphereLight,
    FogExp2,
    DataTexture,
    Texture,
    DoubleSide: 2,
    FrontSide: 0,
    BackSide: 1,
    NoBlending: 0,
    NormalBlending: 1,
    AdditiveBlending: 2,
    LinearFilter: 1006,
    NearestFilter: 1003,
    RGBAFormat: 1023,
    UnsignedByteType: 1009,
    HalfFloatType: 1016,
    RepeatWrapping: 1000,
    ClampToEdgeWrapping: 1001,
    SRGBColorSpace: 'srgb',
    NoColorSpace: '',
    ACESFilmicToneMapping: 4,
    NoToneMapping: 0,
    PCFShadowMap: 1,
    MathUtils: {
      clamp: (v, lo, hi) => Math.max(lo, Math.min(hi, v)),
      lerp: (a, b, t) => a + (b - a) * t,
    },
  };
});

import * as THREE from 'three';
import {
  EnemySfxController,
  nowMonotonicMs,
} from '../../src/game/audio/EnemySfxController';
import { HazardSfxController } from '../../src/game/audio/HazardSfxController';
import { AdaptiveChaseMusicController } from '../../src/game/audio/AdaptiveChaseMusicController';
import { HazardManager } from '../../src/game/three/hazards/HazardManager';
import NativeSceneSession from '../../src/game/three/NativeSceneSession';

describe('Prompt 08 — Rendering and Runtime Optimization', () => {
  describe('ISS-10: Present triangle tone mapping contract (Three.js 0.187.0)', () => {
    test('keeps toneMapped: true on presentMaterial because Three.js skips tone mapping on non-null HalfFloat render targets', () => {
      const adapterSrc = fs.readFileSync(
        path.join(__dirname, '../../src/game/three/glRendererAdapter.js'),
        'utf8'
      );
      expect(adapterSrc).toMatch(/presentMaterial\s*=\s*new\s+THREE\.MeshBasicMaterial\(\{[\s\S]*?toneMapped:\s*true/);

      const threeSrc = fs.readFileSync(
        path.join(__dirname, '../../node_modules/three/build/three.module.js'),
        'utf8'
      );
      expect(threeSrc).toContain(
        'if ( currentRenderTarget === null || currentRenderTarget.isXRRenderTarget === true )'
      );
      expect(threeSrc).toContain('toneMapping = renderer.toneMapping;');
    });
  });

  describe('ISS-11: Redundant playerGroup.updateMatrixWorld elimination', () => {
    function buildMinimalSessionForPlayerPresentation() {
      const playerGroup = new THREE.Group();
      const presentationPivot = new THREE.Group();
      const headPivot = new THREE.Group();
      headPivot.position.set(0, 1.6, 0);
      const torsoMesh = new THREE.Mesh(
        new THREE.BoxGeometry(0.4, 0.5, 0.2),
        new THREE.MeshBasicMaterial()
      );
      const headMesh = new THREE.Mesh(
        new THREE.BoxGeometry(0.2, 0.2, 0.2),
        new THREE.MeshBasicMaterial()
      );
      presentationPivot.add(torsoMesh);
      presentationPivot.add(headPivot);
      headPivot.add(headMesh);
      playerGroup.add(presentationPivot);

      const rig = {
        presentationPivot,
        headPivot,
        torsoJacketMesh: torsoMesh,
        allMeshes: [torsoMesh, headMesh],
        torsoMeshes: [torsoMesh],
        lowerBodyMeshes: [],
        headAndNeckMeshes: [headMesh],
        rearBackpackMeshes: [],
        leftArmMeshes: [],
        rightArmMeshes: [],
        tpWeaponMeshes: [],
      };
      playerGroup.userData.rig = rig;
      playerGroup.updateMatrixWorld(true);

      const updateMatrixSpy = jest.spyOn(playerGroup, 'updateMatrixWorld');

      const session = Object.create(NativeSceneSession.prototype);
      session.mazeController = { playerGroup };
      session.camera = new THREE.PerspectiveCamera(70, 16 / 9, 0.1, 100);
      session.camera.position.set(0, 1.6, 0.2);
      session.cameraRig = {
        isDisposed: false,
        isTransitioning: () => false,
        isFirstPersonSettling: () => false,
        getCameraLookYaw: () => 0,
        getEyeWorldPosition: (out) => out.set(0, 1.6, 0.2),
        getFirstPersonHazardEyeOffset: () => 0,
        setFirstPersonHazardEyeOffset: jest.fn(),
      };
      session._fpHazardClearance = { eyeOffsetY: 0, rearCompZ: 0 };
      session._fpHeadSeparatedVisible = false;
      session._playerPresentationMode = null;
      session._lastAppliedPresentationRig = null;
      session._lastAppliedSeparatedHead = null;
      session._eyePosScratch = new THREE.Vector3();
      session._headPosScratch = new THREE.Vector3();
      session._collarPosScratch = new THREE.Vector3();
      session._chestPosScratch = new THREE.Vector3();
      session._skipWorldMatrixUpdateOpt = { updateWorldMatrices: false };
      session._setMeshListVisible = jest.fn();
      session._setMeshListCastShadow = jest.fn();

      return { session, playerGroup, presentationPivot, updateMatrixSpy };
    }

    test('_stepFirstPersonHazardClearance skips redundant updateMatrixWorld when instructed and preserves default update', () => {
      const { session, updateMatrixSpy } = buildMinimalSessionForPlayerPresentation();
      const flags = {
        effectiveTp: false,
        hidePlayerMesh: false,
        useInteractionArms: false,
      };

      session._stepFirstPersonHazardClearance(
        0.016,
        flags,
        session._skipWorldMatrixUpdateOpt
      );
      expect(updateMatrixSpy).toHaveBeenCalledTimes(0);

      // Default call (without skip option) still updates matrices for safety
      session._stepFirstPersonHazardClearance(0.016, flags);
      expect(updateMatrixSpy).toHaveBeenCalledTimes(1);
    });

    test('_applyPlayerPresentationState skips separated-head updateMatrixWorld when presentationPivot is stationary and updates when rearCompZ moves it', () => {
      const { session, presentationPivot, updateMatrixSpy } =
        buildMinimalSessionForPlayerPresentation();
      const flags = {
        effectiveTp: false,
        hidePlayerMesh: false,
        useInteractionArms: false,
      };

      // First call moves presentationPivot.position.z from 0 -> FP_EMBODIED_BODY_REAR_OFFSET
      session._applyPlayerPresentationState(flags);
      const callsAfterMove = updateMatrixSpy.mock.calls.length;
      expect(callsAfterMove).toBe(1);
      const settledRearZ = presentationPivot.position.z;

      // Second steady-state call with unchanged presentationPivot.position.z must skip updateMatrixWorld
      session._applyPlayerPresentationState(flags);
      expect(updateMatrixSpy).toHaveBeenCalledTimes(callsAfterMove);

      // Changing rearCompZ moves presentationPivot.position.z -> must update world matrices again
      session._fpHazardClearance.rearCompZ = -0.12;
      session._applyPlayerPresentationState(flags);
      expect(updateMatrixSpy).toHaveBeenCalledTimes(callsAfterMove + 1);
      expect(presentationPivot.position.z).not.toBe(settledRearZ);
    });
  });

  describe('ISS-12: Monotonic clock domain consistency', () => {
    afterEach(() => {
      jest.restoreAllMocks();
    });

    test('nowMonotonicMs prefers performance.now() and falls back to Date.now() only when unavailable', () => {
      const perfSpy = jest
        .spyOn(globalThis.performance, 'now')
        .mockReturnValue(1234.5);
      const dateSpy = jest.spyOn(Date, 'now').mockReturnValue(1798000000000);

      expect(nowMonotonicMs()).toBe(1234.5);
      expect(perfSpy).toHaveBeenCalled();
      expect(dateSpy).not.toHaveBeenCalled();
    });

    test('NativeSceneSession hazard audio events emit monotonic nowMs instead of Date.now()', () => {
      jest.spyOn(globalThis.performance, 'now').mockReturnValue(4321.25);
      jest.spyOn(Date, 'now').mockReturnValue(1798000005000);

      const emitted = [];
      const session = Object.create(NativeSceneSession.prototype);
      session.isDisposed = false;
      session._isDisposing = false;
      session._paused = false;
      session._isGameOver = false;
      session._hasWon = false;
      session.mazeSceneData = { maze: null };
      session._currentMaze = null;
      session._hazardAudioListenerPosScratch = { x: 1, y: 1.6, z: 2 };
      session._hazardAudioWorldPosScratch = { x: 0, y: 0, z: 0 };
      session._hazardAudioEventScratch = {};
      session._syncHazardAudioListenerPos = () =>
        session._hazardAudioListenerPosScratch;
      session._onHazardAudioEvent = (payload) => {
        emitted.push({ action: payload.action, nowMs: payload.nowMs });
        return true;
      };

      expect(
        session._emitHazardInteractionAudio('clear_rubble', 'ceiling_rubble', {
          x: 2,
          y: 0,
          z: 3,
        })
      ).toBe(true);
      expect(
        session._emitDuctClearingStageAudio('brace', { x: 2, y: 1, z: 3 })
      ).toBe(true);
      expect(session._emitStopDuctClearingAudio({ immediate: true })).toBe(true);

      expect(emitted).toEqual([
        { action: 'interaction', nowMs: 4321.25 },
        { action: 'duct_stage', nowMs: 4321.25 },
        { action: 'stop_duct', nowMs: 4321.25 },
      ]);

      // Disposed session must stop emitting non-stop events
      session.isDisposed = true;
      expect(
        session._emitHazardInteractionAudio('clear_rubble', 'ceiling_rubble', {
          x: 2,
          y: 0,
          z: 3,
        })
      ).toBe(false);
      expect(emitted).toHaveLength(3);
    });

    test('EnemySfxController.handleEvent shares monotonic clock domain with stepEnemiesFrame', () => {
      let fakePerfNow = 2000;
      jest
        .spyOn(globalThis.performance, 'now')
        .mockImplementation(() => fakePerfNow);
      jest.spyOn(Date, 'now').mockReturnValue(1798000999000);

      const ctrl = new EnemySfxController();
      ctrl._enemyTrackers.set('w1', {
        lastIncapMs: 1800,
        lastIncapRecoveryMs: 1800,
        wasIncapacitated: false,
        wasStunned: false,
        lastState: 'chase',
        stepTimer: 0,
      });

      // Only 200ms elapsed on monotonic clock -> must be deduplicated (< 350ms cooldown).
      // Under the old Date.now() bug, 1798000999000 - 1800 bypassed the cooldown!
      const dupResult = ctrl.handleEnemyEvent({
        action: 'incapacitated',
        enemyId: 'w1',
        enemyType: 'wraith',
        listenerPos: { x: 0, y: 0, z: 0 },
        worldPos: { x: 1, y: 0, z: 1 },
      });
      expect(dupResult).toBe(false);
      expect(ctrl._enemyTrackers.get('w1').lastIncapMs).toBe(1800);

      // Advance monotonic clock past 350ms cooldown -> accepted & stored in monotonic domain
      fakePerfNow = 2300;
      ctrl.handleEnemyEvent({
        action: 'incapacitated',
        enemyId: 'w1',
        enemyType: 'wraith',
        listenerPos: { x: 0, y: 0, z: 0 },
        worldPos: { x: 1, y: 0, z: 1 },
      });
      expect(ctrl._enemyTrackers.get('w1').lastIncapMs).toBe(2300);
      ctrl.dispose();
    });

    test('HazardSfxController and AdaptiveChaseMusicController fall back to monotonic clock consistently', () => {
      let fakePerfNow = 5000;
      jest
        .spyOn(globalThis.performance, 'now')
        .mockImplementation(() => fakePerfNow);
      jest.spyOn(Date, 'now').mockReturnValue(1798000999000);

      const subtitleSpy = jest.fn();
      const hzCtrl = new HazardSfxController(
        { subtitles: true },
        { onSubtitle: subtitleSpy }
      );

      // First interaction records monotonic timestamp (5000)
      hzCtrl.onHazardInteraction('clear_rubble', 'ceiling_rubble', { x: 0, y: 0, z: 0 });
      expect(subtitleSpy).toHaveBeenCalledTimes(1);
      expect(hzCtrl._recentSubtitles.values().next().value).toBe(5000);

      // Repeating within dedup window must suppress subtitle (no clock mismatch)
      fakePerfNow = 5200;
      hzCtrl.onHazardInteraction('clear_rubble', 'ceiling_rubble', { x: 0, y: 0, z: 0 });
      expect(subtitleSpy).toHaveBeenCalledTimes(1);
      hzCtrl.dispose();

      const musicCtrl = new AdaptiveChaseMusicController();
      musicCtrl.stepFrame({ dt: 0.016, enemies: [], horrorTensionLevel: 0 });
      expect(musicCtrl._lastVolumeSyncMs).toBeLessThan(1e9);
      musicCtrl.dispose();
    });

    test('NativeSceneSession pause() and resume() reset _lastFrameTimeMs to prevent elapsed-time spikes', () => {
      const session = Object.create(NativeSceneSession.prototype);
      session.isDisposed = false;
      session._initialized = true;
      session._paused = false;
      session._running = true;
      session._rafId = null;
      session._lastFrameTimeMs = 999999;
      session._firstFrameReported = true;
      session._applyingVisualConfig = false;
      session._clearLiveConfigDebounce = jest.fn();
      session._cancelInFlightFlashlightShadowPrewarm = jest.fn();
      session._interruptP05Controllers = jest.fn();
      session._emitEnemyAudioEvent = jest.fn();
      session._emitHazardAudioEvent = jest.fn();
      session.setWeaponAiming = jest.fn();
      session.resetMovementInput = jest.fn();
      session._publishMinimapFrame = jest.fn();
      session._scheduleNextFrame = jest.fn();
      session.hasPendingVisualConfig = () => false;
      session._scheduleFlashlightShadowPrewarm = jest.fn();
      session.horrorDirector = { setPaused: jest.fn() };

      session.pause();
      expect(session._lastFrameTimeMs).toBeNull();
      expect(session._paused).toBe(true);
      expect(session._running).toBe(false);

      session._lastFrameTimeMs = 12345;
      session.resume();
      expect(session._lastFrameTimeMs).toBeNull();
      expect(session._paused).toBe(false);
      expect(session._running).toBe(true);
    });
  });

  describe('ISS-18: Hazard audio list caching and redundant state-map write elimination', () => {
    test('HazardManager.getHazardsVersion increments only on membership mutations', () => {
      const manager = new HazardManager(null, { buildMeshes: false });
      expect(manager.getHazardsVersion()).toBe(0);

      // Clear on empty map does not bump version
      manager.clear();
      expect(manager.getHazardsVersion()).toBe(0);

      const added = manager.addHazard({
        id: 'hz-1',
        type: 'steam_pipe_burst',
        row: 1,
        col: 1,
      });
      expect(added).not.toBeNull();
      expect(manager.getHazardsVersion()).toBe(1);

      // Steady-state update ticks do not bump version
      manager.update(0.016, null);
      manager.update(0.016, null);
      expect(manager.getHazardsVersion()).toBe(1);

      // Removal bumps version
      expect(manager.removeHazard('hz-1')).toBe(true);
      expect(manager.getHazardsVersion()).toBe(2);

      // Adding again then clearing bumps version
      manager.addHazard({
        id: 'hz-2',
        type: 'steam_pipe_burst',
        row: 2,
        col: 2,
      });
      expect(manager.getHazardsVersion()).toBe(3);
      manager.clear();
      expect(manager.getHazardsVersion()).toBe(4);
      manager.dispose();
    });

    test('HazardSfxController.stepHazardsFrame avoids redundant Map.set calls when hazard states are unchanged and still triggers on real transitions', () => {
      const hzCtrl = new HazardSfxController();
      const setSpy = jest.spyOn(hzCtrl._hazardStateMap, 'set');
      const triggerSpy = jest.spyOn(hzCtrl, '_triggerSpatialCue');

      const hazards = [
        {
          id: 'h1',
          type: 'steam_pipe_burst',
          state: 'idle',
          isDisposed: false,
          worldPos: { x: 1, y: 0, z: 1 },
        },
        {
          id: 'h2',
          type: 'exposed_electrical_wiring',
          state: 'idle',
          isDisposed: false,
          worldPos: { x: 2, y: 0, z: 2 },
        },
      ];

      // Seed frame writes initial states (2 writes, 0 cues)
      hzCtrl.stepHazardsFrame({
        hazards,
        listenerPos: { x: 0, y: 0, z: 0 },
        nowMs: 1000,
      });
      expect(setSpy).toHaveBeenCalledTimes(2);
      expect(triggerSpy).toHaveBeenCalledTimes(0);

      // Steady-state frames with unchanged states perform 0 redundant Map.set writes
      setSpy.mockClear();
      hzCtrl.stepHazardsFrame({
        hazards,
        listenerPos: { x: 0, y: 0, z: 0 },
        nowMs: 1016,
      });
      hzCtrl.stepHazardsFrame({
        hazards,
        listenerPos: { x: 0, y: 0, z: 0 },
        nowMs: 1032,
      });
      expect(setSpy).toHaveBeenCalledTimes(0);
      expect(triggerSpy).toHaveBeenCalledTimes(0);

      // Real transition into 'warning' updates only the changed hazard & triggers spatial cue
      hazards[0].state = 'warning';
      hzCtrl.stepHazardsFrame({
        hazards,
        listenerPos: { x: 0, y: 0, z: 0 },
        nowMs: 1048,
      });
      expect(setSpy).toHaveBeenCalledTimes(1);
      expect(setSpy).toHaveBeenCalledWith('h1', 'warning');
      expect(triggerSpy).toHaveBeenCalledTimes(1);

      hzCtrl.dispose();
    });

    test('NativeSceneSession caches hazard audio list by manager version, shares monotonic audioNowMs with enemy audio, and skips empty steady-state frames', () => {
      jest.spyOn(globalThis.performance, 'now').mockReturnValue(7777.5);
      jest.spyOn(Date, 'now').mockReturnValue(1798000999000);

      const manager = new HazardManager(null, { buildMeshes: false });
      let sessionValuesCalls = 0;
      const origValues = manager.hazards.values.bind(manager.hazards);
      const valuesSpy = jest.spyOn(manager.hazards, 'values').mockImplementation(() => {
        const frames = (new Error().stack || '').split('\n').slice(1);
        const directCaller =
          frames.find(
            (line) =>
              line.includes('src/game/') || line.includes('src\\game\\')
          ) || '';
        if (directCaller.includes('NativeSceneSession')) {
          sessionValuesCalls += 1;
        }
        return origValues();
      });
      const onEnemyAudioFrame = jest.fn();
      const onHazardAudioFrame = jest.fn();

      // Run only the exact audio frame dispatch section via a minimal session stub
      const session = Object.create(NativeSceneSession.prototype);
      session.isDisposed = false;
      session._initialized = true;
      session._paused = false;
      session._isGameOver = false;
      session._hasWon = false;
      session._isSwappingMaze = false;
      session._renderConfig = {
        reducedMotion: false,
        environment: { particlesEnabled: false },
      };
      session._onEnemyAudioFrame = onEnemyAudioFrame;
      session._onHazardAudioFrame = onHazardAudioFrame;
      session._enemyAudioFrameScratch = { listenerPos: { x: 0, y: 0, z: 0 } };
      session._hazardAudioListScratch = [];
      session._hazardAudioListManagerRef = null;
      session._hazardAudioListVersion = -1;
      session._hazardAudioHadHazards = false;
      session._hazardAudioFrameScratch = {
        dt: 0,
        nowMs: 0,
        listenerPos: { x: 0, y: 0, z: 0 },
        maze: null,
        hazards: session._hazardAudioListScratch,
        isSpawnSequenceActive: false,
        reducedMotion: false,
      };
      session._playerWorldPos = new THREE.Vector3(1, 0, 2);
      session._animatorMotionScratch = { moved: false, isSprinting: false };
      session.mazeSceneData = { maze: null };
      session._currentMaze = null;
      session._levelTransitionState = { active: false, phase: null };
      session._isMovementLocked = () => false;
      session.isSequenceProtected = () => false;
      session._readEffectiveMovementInput = () => ({ forward: 0, strafe: 0, sprint: false, moveX: 0, moveY: 0 });
      session._movementBasisScratch = { forwardX: 0, forwardZ: -1, rightX: 1, rightZ: 0 };
      session._prevPlayerPosScratch = new THREE.Vector3(1, 0, 2);
      session._currPlayerPosScratch = new THREE.Vector3(1, 0, 2);
      session._currCellScratch = { row: 1, col: 1 };
      session._hazardVelocityScratch = new THREE.Vector3(0, 0, 0);
      session._hazardMoveDirScratch = new THREE.Vector3(0, 0, 0);
      session._hazardPlayerContextScratch = {};
      session._enemyPlayerContextScratch = {};
      session._enemyRuntimeOptsScratch = {};
      session._hidingSpotStepScratch = {};
      session._horrorContextScratch = {};
      session._horrorForwardScratch = new THREE.Vector3(0, 0, -1);
      session._mazeUpdateOptionsScratch = {};
      session._playerUpdateOptionsScratch = {};
      session._skipFlashlightSyncOpt = {};
      session._elapsedSec = 0;
      session._battery = 100;
      session._flashlightActive = false;
      session._isFlashlightLit = () => false;
      session._hadDamageShake = false;
      session.cameraShakeIntensity = 0;
      session._soundEvent = null;
      session._incapacitationEventSeq = 0;
      session._mazeGenerationToken = 1;
      session._appliedPresetId = 'balanced';
      session._devBrightnessOverride = null;
      session._syncPlayerAnchorToCameraRig = jest.fn();
      session._applyPresentationAndWeaponSync = jest.fn();
      session._syncArrivalCameraPose = jest.fn();
      session._syncCameraFov = jest.fn();
      session._syncFlashlightRig = jest.fn();
      session._syncHazardColliders = jest.fn();
      session._syncHorrorEnvironmentAdapter = jest.fn();
      session._syncIncapacitatedEnemiesToHud = jest.fn();
      session._enforceMidEntryRevenantThreatCancellation = jest.fn();
      session._refreshNearbyHidingSpot = jest.fn();
      session._abortAnyEnteringHidingController = jest.fn();
      session._emitExtractionSequenceChange = jest.fn();
      session._emitWeaponFeedback = jest.fn();
      session.getExtractionSequenceState = () => null;
      session.camera = { position: new THREE.Vector3(1, 1.6, 2) };
      session.cameraRig = {
        isDisposed: false,
        isFirstPerson: () => true,
        getYaw: () => 0,
        getPitch: () => 0,
        getLookDirection: (out) => (out ? out.set(0, 0, -1) : new THREE.Vector3(0, 0, -1)),
        getCameraForwardVector: (out) => (out ? out.set(0, 0, -1) : new THREE.Vector3(0, 0, -1)),
        getMovementBasis: (out) => out || { forwardX: 0, forwardZ: -1, rightX: 1, rightZ: 0 },
        setShakePitch: jest.fn(),
        setShakeRoll: jest.fn(),
        update: jest.fn(),
        syncToPlayer: jest.fn(),
      };
      session.mazeController = {
        hazardManager: manager,
        playerGroup: null,
        update: jest.fn(),
      };
      session.hazardManager = manager;
      session.enemyManager = null;
      session.playerController = {
        stamina: 100,
        maxStamina: 100,
        isExhausted: false,
        getMoveDirection: (out) => (out ? out.set(0, 0, 0) : new THREE.Vector3(0, 0, 0)),
        syncCoupledDisplacement: jest.fn(),
        update: jest.fn(() => ({ moved: false, isSprinting: false })),
        getPosition: jest.fn((out) => {
          if (out) {
            out.x = 1;
            out.y = 0;
            out.z = 2;
          }
          return out || { x: 1, y: 0, z: 2 };
        }),
      };
      session.horrorDirector = {
        _tensionLevel: 0,
        isDisposed: false,
        isLightsModified: () => false,
        getActiveLightScale: () => 1,
        setLightEffectsSuppressed: jest.fn(),
        update: jest.fn(),
      };
      session.isLevelTransitionActive = () => false;
      session.isSpawnSequenceActive = () => false;
      session.isExtractionSequenceActive = () => false;
      session._flushQueuedCameraMode = jest.fn();
      session._stepWeaponState = jest.fn();
      session._stepFlashlightAndBattery = jest.fn();
      session._stepHidingExposure = jest.fn();
      session._evaluateCollectiblesAndExit = jest.fn();
      session._publishStaminaHud = jest.fn();
      session._publishFlashlightHud = jest.fn();
      session._publishWeaponHud = jest.fn();
      session._publishSpecialCameraState = jest.fn();
      session._publishMinimapFrame = jest.fn();
      session._syncExtractionShaftDarkness = jest.fn();
      session._syncHazardEngineState = jest.fn();
      session._reconcileHazardPlayerTransform = jest.fn();
      session._hazardInteractContextScratch = {};
      session.getPlayerGridCell = () => null;
      session.isHidingBlockingHazardInteraction = () => true;
      session.isAnyHazardInteractionActive = () => false;
      session.damageImmunityTimer = 0;
      session.damageFeedbackTimer = 0;
      session._soundTimer = 0;
      session._stepCameraAndPlayer = jest.fn();
      session._syncPlayerPresentation = jest.fn();
      session._stepHorrorDirector = jest.fn();
      session._stepFlares = jest.fn();
      session._stepSpawnSequence = jest.fn();
      session._stepExtractionSequence = jest.fn();
      session._stepElevatorDoorSync = jest.fn();
      session._syncShaftLighting = jest.fn();
      session._updateDynamicEnvironment = jest.fn();
      session.hidingSpotManager = null;
      session._hidingCoordinator = null;
      session._gameplayState = { health: 100, maxHealth: 100, activeEffects: {} };

      // Empty map on startup: skips _onHazardAudioFrame completely
      session._stepSimulation(0.016);
      expect(onHazardAudioFrame).toHaveBeenCalledTimes(0);
      expect(onEnemyAudioFrame).toHaveBeenCalledTimes(1);
      expect(onEnemyAudioFrame.mock.calls[0][0].nowMs).toBe(7777.5);

      // Add a hazard -> rebuilds list once and dispatches shared monotonic audioNowMs
      manager.addHazard({ id: 'hz-a', type: 'steam_pipe_burst', row: 1, col: 1 });
      sessionValuesCalls = 0;
      session._stepSimulation(0.016);
      expect(sessionValuesCalls).toBe(1);
      expect(onHazardAudioFrame).toHaveBeenCalledTimes(1);
      expect(onHazardAudioFrame.mock.calls[0][0].nowMs).toBe(7777.5);
      const firstListRef = onHazardAudioFrame.mock.calls[0][0].hazards;
      expect(firstListRef).toHaveLength(1);

      // Subsequent steady-state frames: 0 NativeSceneSession Map.values() iterations!
      sessionValuesCalls = 0;
      session._stepSimulation(0.016);
      session._stepSimulation(0.016);
      expect(sessionValuesCalls).toBe(0);
      expect(onHazardAudioFrame).toHaveBeenCalledTimes(3);
      expect(onHazardAudioFrame.mock.calls[1][0].hazards).toBe(firstListRef);
      expect(onHazardAudioFrame.mock.calls[2][0].hazards).toBe(firstListRef);

      // Removing last hazard -> sends exactly 1 empty flush, then skips empty steady-state frames
      manager.removeHazard('hz-a');
      onHazardAudioFrame.mockClear();
      sessionValuesCalls = 0;
      session._stepSimulation(0.016);
      expect(sessionValuesCalls).toBe(1);
      expect(onHazardAudioFrame).toHaveBeenCalledTimes(1);
      expect(onHazardAudioFrame.mock.calls[0][0].hazards).toHaveLength(0);

      sessionValuesCalls = 0;
      session._stepSimulation(0.016);
      session._stepSimulation(0.016);
      expect(sessionValuesCalls).toBe(0);
      expect(onHazardAudioFrame).toHaveBeenCalledTimes(1);

      valuesSpy.mockRestore();
      manager.dispose();
    });
  });
});
