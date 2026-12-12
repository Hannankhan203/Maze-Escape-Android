import * as THREE from 'three';
import { createExpoWebGLRenderer } from './glRendererAdapter';
import { buildMazeScene, buildMazeSceneAsync } from './buildMazeScene';
import { CameraRig } from './CameraRig';
import { computeAdaptiveFov, resolveRenderConfig } from './renderConfig';
import { acquireSharedPools, releaseSharedPools } from './sharedResources';
import { createMazeSceneData } from '../world/mazeSceneModel';

function getNowMs() {
  if (typeof performance !== 'undefined' && typeof performance.now === 'function') {
    return performance.now();
  }
  return Date.now();
}

/**
 * Imperative native Three.js scene and render-loop session controller.
 *
 * Guarantees:
 * - Single active renderer and single requestAnimationFrame loop.
 * - Zero rendering after disposal, while paused, or after GL context loss.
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
    this._tick = this._tick.bind(this);
    this._diagLastLookLogMs = 0;
    this._diagLastFramePoseLogMs = 0;
    this._diagLastPoseYaw = null;
    this._diagLastPosePitch = null;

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

  _attachBuiltScene(sceneModule) {
    this._sceneModule = sceneModule;

    const playerAnchor =
      this._sceneModule?.playerGroup?.position ||
      this._sceneModule?.cameraPose?.playerAnchor ||
      null;
    const playerYaw = this._sceneModule?.playerOrientation?.yaw ?? 0;

    this._cameraRig = new CameraRig(this._camera, {
      maze: this._mazeSceneData?.maze ?? null,
      playerPosition: playerAnchor,
      playerYaw,
      distancePreset: this._config.cameraRig.distancePreset,
      followDistance: this._config.cameraRig.followDistance,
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

    if (this._sceneModule?.cameraPose?.position) {
      const { position, lookAt } = this._sceneModule.cameraPose;
      this._cameraRig.setInitialOrbitFromPose(position, lookAt, {
        immediate: true,
      });
    } else {
      this._cameraRig.snap();
    }

    this._isSceneInitialized = true;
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

  getCameraOrbitState() {
    if (this._disposed || !this._cameraRig || this._cameraRig.isDisposed) {
      return null;
    }
    return this._cameraRig.getOrbitAngles();
  }

  /**
   * Feeds single-finger swipe deltas (in density-independent pixels) directly
   * into the third-person free-look camera rig. Ignored while paused, disposed,
   * or during WebGL context loss. Never rotates or moves the player character.
   */
  applyCameraLookDelta(deltaX, deltaY, options) {
    const now = Date.now();
    if (
      this._disposed ||
      this._paused ||
      this._contextLost ||
      !this._cameraRig ||
      this._cameraRig.isDisposed
    ) {
      const reason = this._disposed
        ? 'disposed'
        : this._paused
          ? 'paused'
          : this._contextLost
            ? 'contextLost'
            : !this._cameraRig
              ? 'missingCameraRig'
              : 'cameraRigDisposed';
      if (now - this._diagLastLookLogMs >= 180) {
        this._diagLastLookLogMs = now;
        console.log('[ABYSS-TOUCH-DIAG][Session] applyCameraLookDelta.discarded', {
          reason,
          deltaX,
          deltaY,
          isSceneInitialized: this._isSceneInitialized,
          running: this._running,
        });
      }
      return false;
    }

    if (now - this._diagLastLookLogMs >= 180) {
      this._diagLastLookLogMs = now;
      console.log('[ABYSS-TOUCH-DIAG][Session] applyCameraLookDelta.accepted', {
        deltaX: Math.round(deltaX * 100) / 100,
        deltaY: Math.round(deltaY * 100) / 100,
        isSceneInitialized: this._isSceneInitialized,
        paused: this._paused,
        running: this._running,
      });
    }
    this._cameraRig.applyLookDelta(deltaX, deltaY, options);
    return true;
  }

  start() {
    if (this._disposed || this._contextLost || !this._isSceneInitialized) {
      console.log('[ABYSS-TOUCH-DIAG][Session] start.ignored', {
        disposed: this._disposed,
        contextLost: this._contextLost,
        isSceneInitialized: this._isSceneInitialized,
      });
      return;
    }
    this._paused = false;
    console.log('[ABYSS-TOUCH-DIAG][Session] start', {
      isSceneInitialized: this._isSceneInitialized,
      running: this._running,
    });
    this._scheduleLoop();
  }

  pause() {
    if (this._disposed) return;
    this._paused = true;
    console.log('[ABYSS-TOUCH-DIAG][Session] pause');
    this._cancelLoop();
  }

  resume() {
    if (this._disposed || this._contextLost) return;
    if (!this._isSceneInitialized) {
      this._paused = false;
      console.log('[ABYSS-TOUCH-DIAG][Session] resume.deferredUntilInitialized');
      return;
    }
    if (!this._paused && this._running) return;
    this._paused = false;
    this._lastFrameTimeMs = 0;
    console.log('[ABYSS-TOUCH-DIAG][Session] resume');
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
        });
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
    this._contextLost = true;
    console.log('[ABYSS-TOUCH-DIAG][Session] handleContextLost');
    this._cancelLoop();
    this._adapter?.dispatchContextLost?.();
    if (typeof this._onContextLost === 'function') {
      this._onContextLost();
    }
  }

  dispose() {
    if (this._disposed) return;
    this._disposed = true;
    this._paused = true;
    console.log('[ABYSS-TOUCH-DIAG][Session] dispose', {
      wasSceneInitialized: this._isSceneInitialized,
      wasRunning: this._running,
    });
    this._cancelLoop();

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

    this._elapsedSec += deltaSec;

    if (this._cameraRig && !this._cameraRig.isDisposed) {
      this._cameraRig.update(deltaSec);
    }

    if (this._sceneModule && typeof this._sceneModule.update === 'function') {
      this._sceneModule.update(deltaSec, this._elapsedSec, {
        reducedMotion: this._config.reducedMotion,
        highContrast: this._config.highContrast,
        qualityPreset: this._config.presetId,
        cameraPosition: this._camera?.position || null,
        paused: this._paused,
      });
    }

    this._adapter.renderer.render(this._scene, this._camera);
    this._adapter.presentFrame();

    if (this._cameraRig && !this._cameraRig.isDisposed && this._camera) {
      const rigYaw = this._cameraRig._orbitYaw;
      const rigPitch = this._cameraRig._orbitPitch;
      if (
        rigYaw !== this._diagLastPoseYaw ||
        rigPitch !== this._diagLastPosePitch
      ) {
        const now = Date.now();
        if (now - this._diagLastFramePoseLogMs >= 350) {
          this._diagLastFramePoseLogMs = now;
          this._diagLastPoseYaw = rigYaw;
          this._diagLastPosePitch = rigPitch;
          console.log('[ABYSS-TOUCH-DIAG][Session] frameRenderedAfterOrbitChange', {
            rigYaw: Math.round(rigYaw * 10000) / 10000,
            rigPitch: Math.round(rigPitch * 10000) / 10000,
            camPosX: Math.round(this._camera.position.x * 1000) / 1000,
            camPosY: Math.round(this._camera.position.y * 1000) / 1000,
            camPosZ: Math.round(this._camera.position.z * 1000) / 1000,
            camQuatY: Math.round(this._camera.quaternion.y * 10000) / 10000,
            camQuatX: Math.round(this._camera.quaternion.x * 10000) / 10000,
          });
        }
      }
    }

    if (!this._hasRenderedFirstFrame) {
      this._hasRenderedFirstFrame = true;
      console.log('[ABYSS-TOUCH-DIAG][Session] firstFrameRendered', {
        hasCameraRig: Boolean(this._cameraRig),
        running: this._running,
        paused: this._paused,
      });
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
