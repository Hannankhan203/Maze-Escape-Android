import * as THREE from 'three';
import { createExpoWebGLRenderer } from './glRendererAdapter';
import { buildMazeScene, buildMazeSceneAsync } from './buildMazeScene';
import { CameraRig } from './CameraRig';
import {
  PLAYER_ROTATION_MODES,
  PlayerController,
} from './PlayerController';
import {
  THIRD_PERSON_CAMERA_MODES,
  computeAdaptiveFov,
  resolveRenderConfig,
} from './renderConfig';
import { acquireSharedPools, releaseSharedPools } from './sharedResources';
import { createMazeSceneData } from '../world/mazeSceneModel';
import {
  buildStaminaHudSnapshot,
  shouldPublishStaminaHudSnapshot,
} from './staminaHudUtils';

function getNowMs() {
  if (typeof performance !== 'undefined' && typeof performance.now === 'function') {
    return performance.now();
  }
  return Date.now();
}

function clampInputAxis(value) {
  const num = Number(value);
  if (!Number.isFinite(num)) return 0;
  return num < -1 ? -1 : num > 1 ? 1 : num;
}

/**
 * Imperative native Three.js scene and render-loop session controller.
 *
 * Guarantees:
 * - Single active renderer and single requestAnimationFrame loop.
 * - Strict frame order: input -> basis -> PlayerController -> optional animation
 *   -> CameraRig -> scene subsystems -> render.
 * - Zero rendering or movement after disposal, while paused, or on context loss.
 * - Safe frame-delta clamping across app foreground/background pauses.
 * - Accurate surface sizing and camera aspect synchronization.
 * - Deterministic, idempotent disposal of all owned Three.js resources.
 */
export class NativeSceneSession {
  constructor({
    gl,
    renderConfig,
    mazeSceneData = null,
    mazeOptions = null,
    layoutWidth = 0,
    layoutHeight = 0,
    sceneBuilder = buildMazeScene,
    asyncSceneBuilder = buildMazeSceneAsync,
    deferSceneBuild = false,
    initialSnapshot = null,
    movementInputRef = null,
    inputSource = null,
    onStaminaChange = null,
    onFirstFrame = null,
    onContextLost = null,
    onError = null,
  }) {
    this._config = resolveRenderConfig(renderConfig);
    this._mazeSceneData =
      mazeSceneData && typeof mazeSceneData === 'object' && mazeSceneData.maze
        ? mazeSceneData
        : createMazeSceneData(mazeOptions || { level: 1 });
    this._layoutWidth = layoutWidth;
    this._layoutHeight = layoutHeight;
    this._sceneBuilder = sceneBuilder;
    this._asyncSceneBuilder = asyncSceneBuilder;
    this._onStaminaChange =
      typeof onStaminaChange === 'function' ? onStaminaChange : null;
    this._onFirstFrame = onFirstFrame;
    this._onContextLost = onContextLost;
    this._onError = onError;

    this._rafId = null;
    this._running = false;
    this._paused = false;
    this._disposed = false;
    this._contextLost = false;
    this._hasRenderedFirstFrame = false;
    this._isSceneInitialized = false;
    this._initPromise = null;

    this._lastFrameTimeMs = 0;
    this._elapsedSec = 0;
    this._lastGlDrawingBufferWidth =
      Number.isFinite(gl?.drawingBufferWidth) ? gl.drawingBufferWidth : 0;
    this._lastGlDrawingBufferHeight =
      Number.isFinite(gl?.drawingBufferHeight) ? gl.drawingBufferHeight : 0;

    this._adapter = createExpoWebGLRenderer({
      gl,
      renderConfig: this._config,
      layoutWidth,
      layoutHeight,
    });

    this._scene = new THREE.Scene();

    const initialAspect = this._adapter.initialMetrics.aspect || 16 / 9;
    this._camera = new THREE.PerspectiveCamera(
      computeAdaptiveFov(this._config.camera.fov, initialAspect),
      initialAspect,
      this._config.camera.near,
      this._config.camera.far
    );

    this._sharedPoolAcquired = false;
    acquireSharedPools(this);
    this._sharedPoolAcquired = true;

    this._sceneModule = null;
    this._cameraRig = null;
    this._playerController = null;
    this._movementInputRef =
      movementInputRef && typeof movementInputRef === 'object'
        ? movementInputRef
        : null;
    this._inputSource = typeof inputSource === 'function' ? inputSource : null;
    this._movementInput = { forward: 0, strafe: 0, sprint: false };
    this._movementInputScratch = { forward: 0, strafe: 0, sprint: false };
    this._movementBasisScratch = {
      forward: { x: 0, z: -1 },
      right: { x: 1, z: 0 },
      targetYaw: 0,
    };
    this._playerPosScratch = { x: 0, y: 0, z: 0 };
    this._animMotionScratch = {
      moved: false,
      actualSpeed: 0,
      isSprinting: false,
      walkSpeed: 5.5,
      sprintSpeed: 9.0,
    };
    this._staminaCandidateScratch = buildStaminaHudSnapshot(null, 100);
    this._lastPublishedStamina = null;
    this._lastStaminaPublishMs = 0;
    this._cachedPersistenceSnapshot =
      initialSnapshot && typeof initialSnapshot === 'object'
        ? initialSnapshot
        : null;

    this._tick = this._tick.bind(this);

    if (!deferSceneBuild) {
      try {
        const sceneModule = this._sceneBuilder(
          this._scene,
          this._config,
          this._mazeSceneData,
          { renderer: this._adapter.renderer }
        );
        this._attachBuiltScene(sceneModule);
      } catch (error) {
        this._cleanupFailedInitialization();
        throw error;
      }
    }
  }

  _cleanupFailedInitialization() {
    if (this._playerController) {
      this._playerController.dispose();
      this._playerController = null;
    }
    if (this._adapter) {
      this._adapter.dispose();
      this._adapter = null;
    }
    if (this._scene) {
      this._scene.clear();
      this._scene = null;
    }
    this._camera = null;
    this._sceneModule = null;
    this._cameraRig = null;
    this._isSceneInitialized = false;
    if (this._sharedPoolAcquired) {
      this._sharedPoolAcquired = false;
      releaseSharedPools(this);
    }
  }

  _resolveRotationModeForCamera(thirdPersonMode) {
    return thirdPersonMode === THIRD_PERSON_CAMERA_MODES.CHARACTER_FOLLOW
      ? PLAYER_ROTATION_MODES.FOLLOW
      : PLAYER_ROTATION_MODES.FREE_LOOK;
  }

  _attachBuiltScene(sceneModule) {
    this._sceneModule = sceneModule;

    const rotationMode = this._resolveRotationModeForCamera(
      this._config.cameraRig.thirdPersonMode
    );

    this._playerController = new PlayerController(
      this._sceneModule?.playerGroup || null,
      this._mazeSceneData?.maze ?? null,
      {
        rotationMode,
        maxDeltaSec: this._config.frameLoop.maxDeltaSec,
      }
    );

    const snapshot = this._cachedPersistenceSnapshot;
    if (snapshot?.player) {
      this._playerController.restoreSnapshot(snapshot.player);
    }

    const playerPos = this._playerController.getPosition(this._playerPosScratch);
    const playerAnchor =
      this._sceneModule?.playerGroup?.position ||
      (Number.isFinite(playerPos.x) ? playerPos : null) ||
      this._sceneModule?.cameraPose?.playerAnchor ||
      null;
    const playerYaw = snapshot?.player
      ? this._playerController.yaw
      : this._sceneModule?.playerOrientation?.yaw ?? this._playerController.yaw;

    this._cameraRig = new CameraRig(this._camera, {
      maze: this._mazeSceneData?.maze ?? null,
      playerPosition: playerAnchor,
      playerYaw,
      thirdPersonMode: this._config.cameraRig.thirdPersonMode,
      distancePreset: this._config.cameraRig.distancePreset,
      followDistance: this._config.cameraRig.followDistance,
      followHeight: this._config.cameraRig.followHeight,
      shoulderOffset: this._config.cameraRig.shoulderOffset,
      lookAheadDistance: this._config.cameraRig.lookAheadDistance,
      targetHeight: this._config.cameraRig.targetHeight,
      minPitch: this._config.cameraRig.minPitch,
      maxPitch: this._config.cameraRig.maxPitch,
      positionSmoothing: this._config.cameraRig.positionSmoothing,
      rotationSmoothing: this._config.cameraRig.rotationSmoothing,
      distanceShrinkRate: this._config.cameraRig.distanceShrinkRate,
      distanceExpandRate: this._config.cameraRig.distanceExpandRate,
      cameraCollisionRadius: this._config.cameraRig.cameraCollisionRadius,
      minFloorY: this._config.cameraRig.minFloorY,
      maxCameraHeight: this._config.cameraRig.maxCameraHeight,
      touchLookSensitivity: this._config.cameraRig.touchLookSensitivity,
      invertY: this._config.cameraRig.invertY,
      reducedMotion: this._config.reducedMotion,
    });

    if (snapshot?.camera) {
      this._cameraRig.restoreState(snapshot.camera, { immediate: true });
      this._playerController.setRotationMode(
        this._resolveRotationModeForCamera(this._cameraRig.getThirdPersonMode())
      );
    } else if (this._sceneModule?.cameraPose?.position) {
      const { position, lookAt } = this._sceneModule.cameraPose;
      this._cameraRig.setInitialOrbitFromPose(position, lookAt, {
        immediate: true,
      });
    } else {
      this._cameraRig.snap();
    }

    if (
      this._sceneModule &&
      typeof this._sceneModule.resetPlayerAnimation === 'function'
    ) {
      this._sceneModule.resetPlayerAnimation();
    }

    this._cachedPersistenceSnapshot = null;
    this._isSceneInitialized = true;
    this._maybePublishStaminaHud(
      this._playerController.getSnapshot(),
      { force: true }
    );
  }

  /**
   * Cooperatively builds the 3D scene across yielded JS event-loop ticks so
   * loading-screen timers and React state transitions continue smoothly on
   * mobile Hermes runtimes.
   */
  async initializeAsync({ isCancelled = null } = {}) {
    if (this._isSceneInitialized) {
      return !this._disposed && !this._contextLost;
    }
    if (this._disposed || this._contextLost) {
      return false;
    }
    if (this._initPromise) {
      return this._initPromise;
    }

    const shouldCancel = () =>
      Boolean(
        this._disposed ||
          this._contextLost ||
          !this._adapter ||
          !this._scene ||
          (typeof isCancelled === 'function' && isCancelled())
      );

    this._initPromise = (async () => {
      try {
        const useAsyncBuilder =
          typeof this._asyncSceneBuilder === 'function' &&
          this._sceneBuilder === buildMazeScene;

        const sceneModule = useAsyncBuilder
          ? await this._asyncSceneBuilder(
              this._scene,
              this._config,
              this._mazeSceneData,
              {
                renderer: this._adapter.renderer,
                shouldCancel,
              }
            )
          : this._sceneBuilder(
              this._scene,
              this._config,
              this._mazeSceneData,
              { renderer: this._adapter.renderer }
            );

        if (!sceneModule || shouldCancel()) {
          if (sceneModule && typeof sceneModule.dispose === 'function') {
            try {
              sceneModule.dispose();
            } catch {
              // Ignore teardown errors on cancelled initialization.
            }
          }
          return false;
        }

        this._attachBuiltScene(sceneModule);
        this._applySurfaceSize();
        if (
          this._sceneModule &&
          typeof this._sceneModule.applyConfig === 'function'
        ) {
          this._sceneModule.applyConfig(this._config, {
            renderer: !this._contextLost ? this._adapter?.renderer : null,
          });
        }
        return true;
      } catch (error) {
        if (!this._disposed) {
          this.dispose();
        }
        throw error;
      } finally {
        this._initPromise = null;
      }
    })();

    return this._initPromise;
  }

  get isSceneInitialized() {
    return this._isSceneInitialized;
  }

  get isDisposed() {
    return this._disposed;
  }

  get isPaused() {
    return this._paused;
  }

  get mazeSceneData() {
    return this._mazeSceneData;
  }

  get maze() {
    return this._mazeSceneData?.maze ?? null;
  }

  get mazeMetadata() {
    return this._mazeSceneData?.metadata ?? null;
  }

  get mazeWorld() {
    return this._mazeSceneData?.world ?? null;
  }

  get cameraRig() {
    return this._cameraRig;
  }

  get playerController() {
    return this._playerController;
  }

  setInputSource(sourceOrRef) {
    if (this._disposed) return;
    if (typeof sourceOrRef === 'function') {
      this._inputSource = sourceOrRef;
      this._movementInputRef = null;
    } else if (sourceOrRef && typeof sourceOrRef === 'object' && 'current' in sourceOrRef) {
      this._movementInputRef = sourceOrRef;
      this._inputSource = null;
    } else {
      this._inputSource = null;
      this._movementInputRef = null;
    }
  }

  setMovementInput(input = null) {
    if (this._disposed || this._contextLost || this._paused || !input || typeof input !== 'object') {
      if (this._paused && !this._disposed) {
        this.resetMovementInput();
      }
      return false;
    }

    const forward = clampInputAxis(input.forward);
    const strafe = clampInputAxis(input.strafe);
    const sprint = Boolean(input.sprint);

    this._movementInput.forward = forward;
    this._movementInput.strafe = strafe;
    this._movementInput.sprint = sprint;

    if (this._movementInputRef?.current && typeof this._movementInputRef.current === 'object') {
      this._movementInputRef.current.forward = forward;
      this._movementInputRef.current.strafe = strafe;
      this._movementInputRef.current.sprint = sprint;
    }

    return true;
  }

  getMovementInput() {
    const current = this._readCurrentMovementInput();
    return {
      forward: current.forward,
      strafe: current.strafe,
      sprint: current.sprint,
    };
  }

  resetMovementInput() {
    this._movementInput.forward = 0;
    this._movementInput.strafe = 0;
    this._movementInput.sprint = false;

    if (this._movementInputScratch) {
      this._movementInputScratch.forward = 0;
      this._movementInputScratch.strafe = 0;
      this._movementInputScratch.sprint = false;
    }

    if (this._movementInputRef?.current && typeof this._movementInputRef.current === 'object') {
      this._movementInputRef.current.forward = 0;
      this._movementInputRef.current.strafe = 0;
      this._movementInputRef.current.sprint = false;
    }

    if (this._playerController && !this._playerController.isDisposed) {
      this._playerController.resetInput();
    }
  }

  _readCurrentMovementInput() {
    const out = this._movementInputScratch;
    if (this._disposed || this._paused || this._contextLost) {
      out.forward = 0;
      out.strafe = 0;
      out.sprint = false;
      return out;
    }

    const sourceVal =
      typeof this._inputSource === 'function'
        ? this._inputSource()
        : this._movementInputRef?.current || this._movementInput;

    out.forward = clampInputAxis(sourceVal?.forward);
    out.strafe = clampInputAxis(sourceVal?.strafe);
    out.sprint = Boolean(sourceVal?.sprint);
    return out;
  }

  getCameraOrbitState() {
    if (this._disposed || !this._cameraRig || this._cameraRig.isDisposed) {
      return this._cachedPersistenceSnapshot?.camera || null;
    }
    return this._cameraRig.getOrbitAngles();
  }

  getPlayerSnapshot() {
    if (
      this._playerController &&
      !this._playerController.isDisposed &&
      this._isSceneInitialized
    ) {
      return this._playerController.getSnapshot();
    }
    return this._cachedPersistenceSnapshot?.player || null;
  }

  /**
   * Captures a serializable state snapshot (player position/yaw/stamina/
   * exhaustion/recoveryTimer + camera mode/angles/distance) for WebGL
   * context-loss recovery without persisting transient movement input.
   */
  getPersistenceSnapshot() {
    if (
      this._isSceneInitialized &&
      !this._disposed &&
      this._playerController &&
      !this._playerController.isDisposed &&
      this._cameraRig &&
      !this._cameraRig.isDisposed
    ) {
      return {
        player: this._playerController.getSnapshot(),
        camera: this._cameraRig.getState(),
      };
    }
    return this._cachedPersistenceSnapshot;
  }

  setThirdPersonMode(mode, options = {}) {
    if (this._disposed || !this._cameraRig || this._cameraRig.isDisposed) {
      return this._config.cameraRig.thirdPersonMode;
    }
    const nextMode = this._cameraRig.setThirdPersonMode(mode, options);
    this._config = resolveRenderConfig({
      qualityPreset: this._config.presetId,
      antialias: this._config.renderer.antialias,
      fieldOfView: this._config.camera.fov,
      reducedMotion: this._config.reducedMotion,
      highContrast: this._config.highContrast,
      fogEnabled: this._config.environment.fogEnabled,
      particlesEnabled: this._config.environment.particlesEnabled,
      invertY: this._config.cameraRig.invertY,
      touchLookSensitivityRad: this._config.cameraRig.touchLookSensitivity,
      cameraDistancePreset: this._cameraRig.getCameraDistancePreset(),
      thirdPersonMode: nextMode,
    });
    if (this._playerController && !this._playerController.isDisposed) {
      this._playerController.setRotationMode(
        this._resolveRotationModeForCamera(nextMode)
      );
    }
    return nextMode;
  }

  getThirdPersonMode() {
    if (this._disposed || !this._cameraRig || this._cameraRig.isDisposed) {
      return this._config.cameraRig.thirdPersonMode;
    }
    return this._cameraRig.getThirdPersonMode();
  }

  cycleCameraDistance(options = {}) {
    if (this._disposed || !this._cameraRig || this._cameraRig.isDisposed) {
      return this._config.cameraRig.distancePreset;
    }
    const nextPreset = this._cameraRig.cycleCameraDistance(options);
    this._config = resolveRenderConfig({
      qualityPreset: this._config.presetId,
      antialias: this._config.renderer.antialias,
      fieldOfView: this._config.camera.fov,
      reducedMotion: this._config.reducedMotion,
      highContrast: this._config.highContrast,
      fogEnabled: this._config.environment.fogEnabled,
      particlesEnabled: this._config.environment.particlesEnabled,
      invertY: this._config.cameraRig.invertY,
      touchLookSensitivityRad: this._config.cameraRig.touchLookSensitivity,
      cameraDistancePreset: nextPreset,
      thirdPersonMode: this._cameraRig.getThirdPersonMode(),
    });
    return nextPreset;
  }

  /**
   * Feeds single-finger swipe deltas (in density-independent pixels) directly
   * into the active third-person camera rig. Ignored while paused, disposed,
   * or during WebGL context loss.
   */
  applyCameraLookDelta(deltaX, deltaY, options) {
    if (
      this._disposed ||
      this._paused ||
      this._contextLost ||
      !this._cameraRig ||
      this._cameraRig.isDisposed
    ) {
      return false;
    }

    this._cameraRig.applyLookDelta(deltaX, deltaY, options);
    return true;
  }

  setOnStaminaChange(callback) {
    this._onStaminaChange = typeof callback === 'function' ? callback : null;
    if (
      this._onStaminaChange &&
      this._playerController &&
      !this._playerController.isDisposed &&
      this._isSceneInitialized
    ) {
      this._maybePublishStaminaHud(
        this._playerController.getSnapshot(),
        { force: true }
      );
    }
  }

  _maybePublishStaminaHud(playerState, { force = false } = {}) {
    if (
      this._disposed ||
      typeof this._onStaminaChange !== 'function' ||
      !playerState
    ) {
      return false;
    }

    const maxStamina = this._playerController?.config?.maxStamina;
    const candidate = buildStaminaHudSnapshot(
      playerState,
      maxStamina,
      this._staminaCandidateScratch
    );
    const nowMs = getNowMs();

    if (
      !force &&
      !shouldPublishStaminaHudSnapshot(
        this._lastPublishedStamina,
        candidate,
        nowMs,
        this._lastStaminaPublishMs
      )
    ) {
      return false;
    }

    const published = {
      stamina: candidate.stamina,
      maxStamina: candidate.maxStamina,
      ratio: candidate.ratio,
      percent: candidate.percent,
      isExhausted: candidate.isExhausted,
      isSprinting: candidate.isSprinting,
      status: candidate.status,
    };
    this._lastPublishedStamina = published;
    this._lastStaminaPublishMs = nowMs;
    this._onStaminaChange(published);
    return true;
  }

  start() {
    if (this._disposed || this._contextLost || !this._isSceneInitialized) {
      return;
    }
    this._paused = false;
    this._scheduleLoop();
  }

  pause() {
    if (this._disposed) return;
    this._paused = true;
    this.resetMovementInput();
    if (
      this._sceneModule &&
      typeof this._sceneModule.resetPlayerAnimation === 'function'
    ) {
      this._sceneModule.resetPlayerAnimation();
    }
    this._lastPublishedStamina = null;
    this._cancelLoop();
  }

  resume() {
    if (this._disposed || this._contextLost) return;
    if (!this._isSceneInitialized) {
      this._paused = false;
      return;
    }
    if (!this._paused && this._running) return;
    this._paused = false;
    this._lastFrameTimeMs = 0;
    if (this._playerController && !this._playerController.isDisposed) {
      this._maybePublishStaminaHud(
        this._playerController.getSnapshot(),
        { force: true }
      );
    }
    this._scheduleLoop();
  }

  resize(layoutWidth, layoutHeight) {
    if (this._disposed || this._contextLost) return;
    if (!Number.isFinite(layoutWidth) || !Number.isFinite(layoutHeight)) return;
    if (layoutWidth <= 0 || layoutHeight <= 0) return;

    this._layoutWidth = layoutWidth;
    this._layoutHeight = layoutHeight;

    try {
      this._applySurfaceSize();

      // Render one fresh frame immediately if active so resizes never show stale content.
      if (this._isSceneInitialized && !this._paused && this._running) {
        this._renderSingleFrame(0);
      }
    } catch (error) {
      this._cancelLoop();
      if (typeof this._onError === 'function') {
        this._onError(error);
      }
    }
  }

  updateConfig(partialConfig) {
    if (this._disposed) return;
    const prevConfig = this._config;
    const nextConfig = resolveRenderConfig({
      qualityPreset: partialConfig?.qualityPreset ?? prevConfig.presetId,
      antialias: partialConfig?.antialias ?? prevConfig.renderer.antialias,
      fieldOfView: partialConfig?.fieldOfView ?? prevConfig.camera.fov,
      reducedMotion: partialConfig?.reducedMotion ?? prevConfig.reducedMotion,
      highContrast: partialConfig?.highContrast ?? prevConfig.highContrast,
      fogEnabled: partialConfig?.fogEnabled ?? prevConfig.environment.fogEnabled,
      particlesEnabled:
        partialConfig?.particlesEnabled ?? prevConfig.environment.particlesEnabled,
      invertY: partialConfig?.invertY ?? prevConfig.cameraRig.invertY,
      touchLookSensitivityRad:
        partialConfig?.touchLookSensitivityRad ??
        (partialConfig?.mouseSensitivity === undefined &&
        partialConfig?.touchLookSensitivity === undefined
          ? prevConfig.cameraRig.touchLookSensitivity
          : undefined),
      mouseSensitivity: partialConfig?.mouseSensitivity,
      touchLookSensitivity: partialConfig?.touchLookSensitivity,
      cameraDistancePreset:
        partialConfig?.cameraDistancePreset ??
        prevConfig.cameraRig.distancePreset,
      thirdPersonMode:
        partialConfig?.thirdPersonMode ??
        partialConfig?.thirdPersonCameraMode ??
        prevConfig.cameraRig.thirdPersonMode,
    });
    this._config = nextConfig;

    const sceneVisualChanged =
      prevConfig.presetId !== nextConfig.presetId ||
      prevConfig.reducedMotion !== nextConfig.reducedMotion ||
      prevConfig.highContrast !== nextConfig.highContrast ||
      prevConfig.environment.fogEnabled !== nextConfig.environment.fogEnabled ||
      prevConfig.environment.particlesEnabled !==
        nextConfig.environment.particlesEnabled;

    try {
      if (!this._contextLost && this._adapter) {
        this._adapter.renderer.toneMapping = nextConfig.renderer.toneMapping;
        this._adapter.renderer.toneMappingExposure =
          nextConfig.renderer.toneMappingExposure;
        this._adapter.renderer.outputColorSpace =
          nextConfig.renderer.outputColorSpace;
        this._adapter.renderer.shadowMap.enabled = false;
        this._adapter.renderer.setClearColor(
          nextConfig.renderer.backgroundColorHex,
          nextConfig.renderer.clearAlpha
        );
        this._applySurfaceSize();
      }

      if (this._cameraRig && !this._cameraRig.isDisposed) {
        this._cameraRig.updateSettings({
          touchLookSensitivity: nextConfig.cameraRig.touchLookSensitivity,
          invertY: nextConfig.cameraRig.invertY,
          reducedMotion: nextConfig.reducedMotion,
          distancePreset: nextConfig.cameraRig.distancePreset,
          thirdPersonMode: nextConfig.cameraRig.thirdPersonMode,
        });
      }

      if (this._playerController && !this._playerController.isDisposed) {
        this._playerController.setRotationMode(
          this._resolveRotationModeForCamera(
            nextConfig.cameraRig.thirdPersonMode
          )
        );
      }

      if (
        sceneVisualChanged &&
        this._sceneModule &&
        typeof this._sceneModule.applyConfig === 'function'
      ) {
        this._sceneModule.applyConfig(nextConfig, {
          renderer: !this._contextLost ? this._adapter?.renderer : null,
        });
      }
    } catch (error) {
      this._cancelLoop();
      if (typeof this._onError === 'function') {
        this._onError(error);
      }
    }
  }

  handleContextLost() {
    if (this._disposed || this._contextLost) return;
    const snapshot = this.getPersistenceSnapshot();
    if (snapshot) {
      this._cachedPersistenceSnapshot = snapshot;
    }
    this._contextLost = true;
    this.resetMovementInput();
    if (
      this._sceneModule &&
      typeof this._sceneModule.resetPlayerAnimation === 'function'
    ) {
      this._sceneModule.resetPlayerAnimation();
    }
    this._lastPublishedStamina = null;
    this._cancelLoop();
    this._adapter?.dispatchContextLost?.();
    if (typeof this._onContextLost === 'function') {
      this._onContextLost();
    }
  }

  dispose() {
    if (this._disposed) return;
    const snapshot = this.getPersistenceSnapshot();
    if (snapshot) {
      this._cachedPersistenceSnapshot = snapshot;
    }
    this._disposed = true;
    this._paused = true;
    this.resetMovementInput();
    this._cancelLoop();

    if (this._playerController) {
      try {
        this._playerController.dispose();
      } catch {
        // Ignore player controller teardown errors during unmount.
      }
      this._playerController = null;
    }

    if (this._sceneModule && typeof this._sceneModule.dispose === 'function') {
      try {
        this._sceneModule.dispose();
      } catch {
        // Ignore teardown errors during unmount.
      }
    }
    this._sceneModule = null;

    if (this._cameraRig) {
      try {
        this._cameraRig.dispose();
      } catch {
        // Ignore camera rig teardown errors during unmount.
      }
      this._cameraRig = null;
    }

    if (this._scene) {
      this._scene.clear();
      this._scene.background = null;
      this._scene.fog = null;
    }
    this._scene = null;
    this._camera = null;

    if (this._adapter) {
      this._adapter.dispose();
    }
    this._adapter = null;

    if (this._sharedPoolAcquired) {
      this._sharedPoolAcquired = false;
      releaseSharedPools(this);
    }

    this._mazeSceneData = null;
    this._movementInputRef = null;
    this._inputSource = null;
    this._onStaminaChange = null;
    this._lastPublishedStamina = null;
    this._onFirstFrame = null;
    this._onContextLost = null;
    this._onError = null;
  }

  _scheduleLoop() {
    if (this._disposed || this._paused || this._contextLost || this._running) {
      return;
    }
    this._running = true;
    this._lastFrameTimeMs = getNowMs();
    this._rafId = requestAnimationFrame(this._tick);
  }

  _cancelLoop() {
    this._running = false;
    if (this._rafId !== null) {
      cancelAnimationFrame(this._rafId);
      this._rafId = null;
    }
  }

  _applySurfaceSize() {
    if (this._disposed || this._contextLost || !this._adapter || !this._camera) {
      return;
    }

    const metrics = this._adapter.syncSize(
      this._layoutWidth,
      this._layoutHeight,
      this._config.pixelRatioCap
    );

    const aspect = metrics.aspect > 0 ? metrics.aspect : 16 / 9;
    this._camera.aspect = aspect;
    this._camera.fov = computeAdaptiveFov(this._config.camera.fov, aspect);
    this._camera.updateProjectionMatrix();
  }

  _syncIfNativeBufferChanged() {
    if (!this._adapter || !this._adapter.gl) return;
    const gl = this._adapter.gl;
    const currentWidth = gl.drawingBufferWidth;
    const currentHeight = gl.drawingBufferHeight;

    if (
      Number.isFinite(currentWidth) &&
      Number.isFinite(currentHeight) &&
      currentWidth > 0 &&
      currentHeight > 0 &&
      (currentWidth !== this._lastGlDrawingBufferWidth ||
        currentHeight !== this._lastGlDrawingBufferHeight)
    ) {
      this._lastGlDrawingBufferWidth = currentWidth;
      this._lastGlDrawingBufferHeight = currentHeight;
      this._applySurfaceSize();
    }
  }

  _renderSingleFrame(deltaSec) {
    if (
      this._disposed ||
      this._paused ||
      this._contextLost ||
      !this._adapter ||
      !this._isSceneInitialized
    ) {
      return;
    }

    if (this._adapter.isContextLost()) {
      this.handleContextLost();
      return;
    }

    this._syncIfNativeBufferChanged();

    const dt =
      Number.isFinite(deltaSec) && deltaSec > 0
        ? Math.min(deltaSec, this._config.frameLoop.maxDeltaSec)
        : 0;
    this._elapsedSec += dt;

    // 1. Read the latest movement input.
    const movementInput = this._readCurrentMovementInput();

    // 2. Obtain camera-relative movement basis vectors.
    const hasRig = Boolean(this._cameraRig && !this._cameraRig.isDisposed);
    const basis = hasRig
      ? this._cameraRig.getMovementBasis(this._movementBasisScratch)
      : this._movementBasisScratch;
    const rotationMode = hasRig
      ? this._resolveRotationModeForCamera(this._cameraRig.getThirdPersonMode())
      : PLAYER_ROTATION_MODES.FREE_LOOK;

    // 3. Update PlayerController.
    let playerState = null;
    if (this._playerController && !this._playerController.isDisposed) {
      playerState = this._playerController.update(dt, movementInput, basis, {
        rotationMode,
      });
      this._maybePublishStaminaHud(playerState);
    }

    // 4. Update player animation using authoritative PlayerController outputs.
    if (
      playerState &&
      this._sceneModule &&
      typeof this._sceneModule.updatePlayerAnimation === 'function'
    ) {
      const animMotion = this._animMotionScratch;
      animMotion.moved = playerState.moved;
      animMotion.actualSpeed = playerState.actualSpeed;
      animMotion.isSprinting = playerState.isSprinting;
      animMotion.walkSpeed =
        this._playerController?.config?.walkSpeed ?? animMotion.walkSpeed;
      animMotion.sprintSpeed =
        this._playerController?.config?.sprintSpeed ?? animMotion.sprintSpeed;
      this._sceneModule.updatePlayerAnimation(dt, animMotion);
    }

    // 5. Update CameraRig using the latest player position and orientation (zero 1-frame lag).
    const activePlayerPos =
      playerState?.position || this._sceneModule?.playerGroup?.position || null;
    const activePlayerYaw = Number.isFinite(playerState?.yaw)
      ? playerState.yaw
      : this._sceneModule?.playerGroup?.rotation?.y ?? 0;

    if (hasRig) {
      if (activePlayerPos) {
        this._cameraRig.setPlayerAnchor(
          activePlayerPos.x,
          activePlayerPos.y,
          activePlayerPos.z,
          activePlayerYaw
        );
      }
      this._cameraRig.update(dt);
    }

    // 6. Update other player-dependent scene systems.
    if (this._sceneModule && typeof this._sceneModule.update === 'function') {
      this._sceneModule.update(dt, this._elapsedSec, {
        reducedMotion: this._config.reducedMotion,
        highContrast: this._config.highContrast,
        qualityPreset: this._config.presetId,
        playerPosition: activePlayerPos,
        cameraPosition: this._camera?.position || null,
        paused: this._paused,
      });
    }

    // 7. Render.
    this._adapter.renderer.render(this._scene, this._camera);
    this._adapter.presentFrame();

    if (!this._hasRenderedFirstFrame) {
      this._hasRenderedFirstFrame = true;
      if (typeof this._onFirstFrame === 'function') {
        const callback = this._onFirstFrame;
        this._onFirstFrame = null;
        callback();
      }
    }
  }

  _tick(timestampMs) {
    if (this._disposed || this._paused || this._contextLost || !this._running) {
      this._rafId = null;
      this._running = false;
      return;
    }

    const nowMs =
      Number.isFinite(timestampMs) && timestampMs > 0 ? timestampMs : getNowMs();
    const rawDeltaSec =
      this._lastFrameTimeMs > 0 ? (nowMs - this._lastFrameTimeMs) / 1000 : 0;
    this._lastFrameTimeMs = nowMs;

    const clampedDeltaSec = Math.max(
      0,
      Math.min(rawDeltaSec, this._config.frameLoop.maxDeltaSec)
    );

    try {
      this._renderSingleFrame(clampedDeltaSec);
    } catch (error) {
      this._cancelLoop();
      if (typeof this._onError === 'function') {
        this._onError(error);
      }
      return;
    }

    if (!this._disposed && !this._paused && !this._contextLost && this._running) {
      this._rafId = requestAnimationFrame(this._tick);
    } else {
      this._rafId = null;
      this._running = false;
    }
  }
}
