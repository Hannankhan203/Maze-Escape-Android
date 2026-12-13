import * as THREE from 'three';
import {
  FLARE_ADS_FOV_REDUCTION_DEG,
  FLARE_ADS_REDUCED_MOTION_FOV_DEG,
  FLARE_AIM_IN_RATE,
  FLARE_AIM_OUT_RATE,
  FLARE_AIM_RAY_DISTANCE,
  FLARE_DRAW_DURATION_SEC,
  FLARE_FEEDBACK_TYPES,
  FLARE_FIRE_COOLDOWN_SEC,
  FLARE_HOLSTER_DURATION_SEC,
  FLARE_MUZZLE_DOWN_OFFSET,
  FLARE_MUZZLE_FORWARD_OFFSET,
  FLARE_MUZZLE_RIGHT_OFFSET,
  FLARE_PROJECTILE_RADIUS,
  FLARE_PROJECTILE_SPEED,
  FLARE_RECOIL_DECAY_RATE,
  FLARE_RELOAD_COMMIT_PROGRESS,
  FLARE_RELOAD_DURATION_SEC,
  MAX_FLARE_AMMO,
  STARTING_FLARE_AMMO,
  WEAPON_SLOTS,
  WEAPON_STATES,
  computeFlareReserveAmmo,
  normalizeFlareAmmo,
  normalizeFlareChamberLoaded,
  resolveFlareAmmoCap,
  traceMazeEnvironmentRay,
} from '../mechanics/flareGunConfig';
import { resolveHidingCameraPose } from '../mechanics/hidingConfig';
import { CameraRig, THIRD_PERSON_CAMERA_MODES } from './CameraRig';
import {
  PLAYER_ROTATION_MODES,
  PlayerController,
} from './PlayerController';
import { createExpoWebGLRenderer } from './glRendererAdapter';
import { buildMazeScene, buildMazeSceneAsync } from './buildMazeScene';
import {
  FP_EMBODIED_BODY_REAR_OFFSET,
  PLAYER_PRESENTATION_MODES,
} from './buildPlayer';
import {
  CAMERA_MODES,
  FRAME_LOOP_DEFAULTS,
  computeAdaptiveFov,
  normalizeCameraMode,
  resolveRenderConfig,
} from './renderConfig';
import { acquireSharedPools, releaseSharedPools } from './sharedResources';
import {
  buildStaminaHudSnapshot,
  shouldPublishStaminaHudSnapshot,
} from './staminaHudUtils';

const TWO_PI = Math.PI * 2;

// Embodied FP <-> TP camera visibility handoff thresholds
const CAMERA_TRANSITION_FP_HIDE_DISTANCE = 0.42;
const CAMERA_TRANSITION_TP_SHOW_DISTANCE = 0.4;
const CAMERA_TRANSITION_SETTLE_FALLBACK_SEC = 0.15;

// Separated FP head/neck visibility hysteresis thresholds
const FP_HEAD_SHOW_FORWARD_DIST = 0.24;
const FP_HEAD_HIDE_FORWARD_DIST = 0.2;
const FP_HEAD_SHOW_3D_DIST = 0.24;
const FP_HEAD_HIDE_3D_DIST = 0.21;

// Stationary & movement FP body-follow tuning (radians & 1/s rates)
const FP_STATIONARY_YAW_DEADZONE_RAD = (40 * Math.PI) / 180;
const FP_STATIONARY_MAX_YAW_LAG_RAD = (68 * Math.PI) / 180;
const FP_STATIONARY_CATCHUP_RATE = 7.5;
const FP_MOVEMENT_YAW_RECONCILE_RATE = 14.0;
const FP_BODY_CATCHUP_EPSILON_RAD = 0.03;

// First-person crouched / hazard camera & torso clearance guards
const FP_HAZARD_HEAD_TO_EYE_Y = 0.166;
const FP_HAZARD_COLLAR_TO_EYE_Y = 0.166;
const FP_HAZARD_EYE_TRACK_RATE = 22.0;
const FP_HAZARD_EYE_GUARD_RATE = 32.0;
const FP_HAZARD_EYE_RELEASE_RATE = 14.0;
const FP_HAZARD_MIN_TORSO_CLEARANCE = 0.186;
const FP_HAZARD_MAX_EXTRA_REAR_Z = 0.065;
const FP_HAZARD_REAR_WALL_RADIUS = 0.24;

function clamp(value, min, max) {
  return value < min ? min : value > max ? max : value;
}

function clampAxis(value) {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return 0;
  return numeric < -1 ? -1 : numeric > 1 ? 1 : numeric;
}

function normalizeAngle(angle) {
  if (!Number.isFinite(angle)) return 0;
  let a = (angle + Math.PI) % TWO_PI;
  if (a < 0) a += TWO_PI;
  return a - Math.PI;
}

function rotateAngleToward(currentYaw, targetYaw, dt, rate) {
  const diff = Math.atan2(
    Math.sin(targetYaw - currentYaw),
    Math.cos(targetYaw - currentYaw)
  );
  if (Math.abs(diff) < 1e-4 || rate <= 0 || dt <= 0) {
    return rate <= 0 && dt > 0 ? normalizeAngle(targetYaw) : currentYaw;
  }
  const alpha = 1 - Math.exp(-rate * dt);
  return normalizeAngle(currentYaw + diff * alpha);
}

function nowMilliseconds() {
  if (typeof performance !== 'undefined' && typeof performance.now === 'function') {
    return performance.now();
  }
  return Date.now();
}

/**
 * Native Three.js scene lifecycle, camera/player simulation, embodied first-person
 * presentation, and authoritative flare-gun controller for THE ABYSS Android.
 */
export class NativeSceneSession {
  constructor(options = {}) {
    if (!options || !options.gl) {
      throw new Error('NativeSceneSession requires a valid Expo GL context.');
    }

    this.gl = options.gl;
    this.mazeSceneData = options.mazeSceneData || null;
    this._deferSceneBuild = Boolean(options.deferSceneBuild);
    this._initialSnapshot = options.initialSnapshot || null;

    this._onStaminaChange =
      typeof options.onStaminaChange === 'function' ? options.onStaminaChange : null;
    this._onWeaponStateChange =
      typeof options.onWeaponStateChange === 'function'
        ? options.onWeaponStateChange
        : null;
    this._onWeaponFeedback =
      typeof options.onWeaponFeedback === 'function'
        ? options.onWeaponFeedback
        : null;
    this._onSpecialCameraStateChange =
      typeof options.onSpecialCameraStateChange === 'function'
        ? options.onSpecialCameraStateChange
        : null;
    this._onCameraModeChange =
      typeof options.onCameraModeChange === 'function'
        ? options.onCameraModeChange
        : null;
    this._onFirstFrame =
      typeof options.onFirstFrame === 'function' ? options.onFirstFrame : null;
    this._onContextLost =
      typeof options.onContextLost === 'function' ? options.onContextLost : null;
    this._onError =
      typeof options.onError === 'function' ? options.onError : null;

    this.isDisposed = false;
    this._initialized = false;
    this._initializing = false;
    this._paused = false;
    this._running = false;
    this._firstFrameReported = false;
    this._rafId = null;
    this._lastFrameTimeMs = null;
    this._elapsedSec = 0;

    this._renderConfigInput = {
      ...(options.renderConfig && typeof options.renderConfig === 'object'
        ? options.renderConfig
        : {}),
    };
    this._renderConfig = resolveRenderConfig(this._renderConfigInput);
    this._baseFov = this._renderConfig.camera.fov;

    this._sharedPoolOwnerToken = Symbol('native-scene-session');
    acquireSharedPools(this._sharedPoolOwnerToken);

    this.rendererAdapter = null;
    this.renderer = null;
    this.scene = null;
    this.camera = null;
    this.mazeController = null;
    this.playerController = null;
    this.cameraRig = null;

    // Live movement input source + reusable scratch state
    this._movementInputSourceRef =
      options.movementInputRef && typeof options.movementInputRef === 'object'
        ? options.movementInputRef
        : null;
    this._manualMovementInput = { forward: 0, strafe: 0, sprint: false };
    this._activeMovementScratch = { forward: 0, strafe: 0, sprint: false };
    this._movementBasisScratch = {
      forward: { x: 0, z: -1 },
      right: { x: 1, z: 0 },
      targetYaw: 0,
    };

    // Throttled Stamina HUD state
    this._staminaHudScratch = buildStaminaHudSnapshot();
    this._lastPublishedStamina = null;
    this._lastStaminaPublishMs = 0;

    // Authoritative Flare Gun weapon state machine
    this._equippedSlot = WEAPON_SLOTS.EMPTY_HANDS;
    this._weaponState = WEAPON_STATES.EMPTY_HANDS;
    this._maxFlareAmmo = MAX_FLARE_AMMO;
    this._flareAmmo = STARTING_FLARE_AMMO;
    this._chamberLoaded = normalizeFlareChamberLoaded(
      undefined,
      this._flareAmmo
    );
    this._isAiming = false;
    this._weaponAimWeight = 0;
    this._weaponRecoilWeight = 0;
    this._fireCooldownRemaining = 0;
    this._weaponTransitionElapsed = 0;
    this._weaponTransitionDuration = 0;
    this._isReloading = false;
    this._reloadElapsed = 0;
    this._reloadDuration = FLARE_RELOAD_DURATION_SEC;
    this._reloadCommitted = false;
    this._lastPublishedWeapon = null;

    // Special hiding / hazard / arrival / stealth camera & interaction states
    this._hidingInteraction = null;
    this._hazardInteraction = null;
    this._arrivalInteraction = null;
    this._stealthState = null;
    this._queuedCameraMode = null;
    this._lastPublishedSpecialState = null;
    this._fpHazardClearance = {
      eyeOffsetY: 0,
      rearCompZ: 0,
    };

    // Embodied FP / visibility handoff / flashlight re-parenting state
    this._cameraVisibilityHandoff = {
      active: false,
      direction: null,
      postElapsed: 0,
    };
    this._playerPresentationMode = null;
    this._fpHeadSeparatedVisible = false;
    this._fpWorldArmsHidden = false;
    this._tpWeaponSocketVisible = null;
    this._fpBodyYaw = 0;
    this._fpBodyCatchupActive = false;
    this._flashlightParentMode = 'tp';

    // Pre-allocated scratch math objects (zero allocations inside frame loop)
    this._eyePosScratch = new THREE.Vector3();
    this._headPosScratch = new THREE.Vector3();
    this._chestPosScratch = new THREE.Vector3();
    this._collarPosScratch = new THREE.Vector3();
    this._aimOriginScratch = new THREE.Vector3();
    this._aimDirScratch = new THREE.Vector3();
    this._aimTargetScratch = new THREE.Vector3();
    this._muzzlePosScratch = new THREE.Vector3();
    this._muzzleEyeScratch = new THREE.Vector3();
    this._muzzleSegScratch = new THREE.Vector3();
    this._launchDirScratch = new THREE.Vector3();
    this._aimHitScratch = {
      hit: false,
      distance: 0,
      hitType: null,
      x: 0,
      y: 0,
      z: 0,
      nx: 0,
      ny: 0,
      nz: 0,
    };
    this._muzzleBlockHitScratch = {
      hit: false,
      distance: 0,
      hitType: null,
      x: 0,
      y: 0,
      z: 0,
      nx: 0,
      ny: 0,
      nz: 0,
    };
    this._fpWeaponPayloadScratch = {
      weaponState: WEAPON_STATES.EMPTY_HANDS,
      transitionProgress: 0,
      aimWeight: 0,
      recoilWeight: 0,
      chamberLoaded: true,
      actualSpeed: 0,
      isSprinting: false,
      stridePhase: 0,
      cameraYaw: 0,
      cameraPitch: 0,
      isReloading: false,
      reloadProgress: 0,
      reducedMotion: this._renderConfig.reducedMotion,
    };
    this._animatorMotionScratch = {
      moved: false,
      actualSpeed: 0,
      isSprinting: false,
      walkSpeed: 5.5,
      sprintSpeed: 9.0,
      fpEmbodiedActive: false,
      fpLeanScale: 0.35,
      fpLookYawTwistFactor: 0.3,
      fpLookYawDelta: 0,
      crouchWeight: 0,
      interactionArmWeight: 0,
      tpWeaponActive: false,
      weaponState: WEAPON_STATES.EMPTY_HANDS,
      weaponTransitionProgress: 0,
      weaponAimWeight: 0,
      weaponRecoilWeight: 0,
      weaponLookPitch: 0,
      chamberLoaded: true,
      weaponReloading: false,
      weaponReloadProgress: 0,
    };

    try {
      this.rendererAdapter = createExpoWebGLRenderer({
        gl: this.gl,
        renderConfig: this._renderConfig,
        layoutWidth: options.layoutWidth || 0,
        layoutHeight: options.layoutHeight || 0,
      });
      this.renderer = this.rendererAdapter.renderer;
      const metrics = this.rendererAdapter.getMetrics();
      this._aspect =
        Number.isFinite(metrics?.aspect) && metrics.aspect > 0
          ? metrics.aspect
          : 16 / 9;

      this.scene = new THREE.Scene();
      this.scene.background = new THREE.Color(
        this._renderConfig.renderer.backgroundColorHex
      );

      this.camera = new THREE.PerspectiveCamera(
        computeAdaptiveFov(this._baseFov, this._aspect),
        this._aspect,
        this._renderConfig.camera.near,
        this._renderConfig.camera.far
      );
      this.camera.rotation.order = 'YXZ';
      // Scene must own camera so camera-parented FP weapon rig & FP flashlight render cleanly
      this.scene.add(this.camera);

      if (!this._deferSceneBuild) {
        const controller = buildMazeScene(
          this.scene,
          this._renderConfig,
          this.mazeSceneData,
          { renderer: this.renderer }
        );
        this._completeSceneSetup(controller);
      }
    } catch (error) {
      this.dispose();
      throw error;
    }
  }

  _completeSceneSetup(controller) {
    if (this.isDisposed || !controller) return false;

    this.mazeController = controller;
    const maze = this.mazeSceneData?.maze ?? null;
    const playerGroup = controller.playerGroup || null;
    const pose = controller.cameraPose || null;
    const initialOrientation = controller.playerOrientation || null;

    this.playerController = new PlayerController({
      playerGroup,
      maze,
      rotationMode:
        this._renderConfig.cameraRig.thirdPersonMode ===
        THIRD_PERSON_CAMERA_MODES.FREE_LOOK
          ? PLAYER_ROTATION_MODES.FREE_LOOK
          : PLAYER_ROTATION_MODES.FOLLOW,
    });

    const startYaw = Number.isFinite(initialOrientation?.yaw)
      ? initialOrientation.yaw
      : this.playerController.yaw;
    this._fpBodyYaw = startYaw;

    this.cameraRig = new CameraRig(this.camera, {
      maze,
      mode: this._renderConfig.cameraRig.mode,
      thirdPersonMode: this._renderConfig.cameraRig.thirdPersonMode,
      distancePreset: this._renderConfig.cameraRig.distancePreset,
      followDistance: this._renderConfig.cameraRig.followDistance,
      touchLookSensitivity: this._renderConfig.cameraRig.touchLookSensitivity,
      invertY: this._renderConfig.cameraRig.invertY,
      reducedMotion: this._renderConfig.reducedMotion,
      playerPosition:
        pose?.playerAnchor || playerGroup?.position || { x: 0, y: 0, z: 0 },
      playerYaw: startYaw,
      initialFirstPersonYaw: startYaw,
      initialFirstPersonPitch: 0,
    });

    if (pose?.position && pose?.lookAt) {
      this.cameraRig.setInitialOrbitFromPose(pose.position, pose.lookAt, {
        usePoseDistance: false,
        immediate: true,
      });
    } else {
      this.cameraRig.snap();
    }

    // Mount camera-space FirstPersonWeaponRig once for the lifetime of this scene
    const fpWeaponRig = this.mazeController.fpWeaponRig;
    if (fpWeaponRig && !fpWeaponRig.isDisposed && fpWeaponRig.root) {
      this.camera.add(fpWeaponRig.root);
      fpWeaponRig.setVisible(false);
    }

    // Restore player, camera, and weapon snapshot if recovering from GL context loss
    if (this._initialSnapshot && typeof this._initialSnapshot === 'object') {
      this._restorePersistenceSnapshot(this._initialSnapshot);
    }

    // Sync initial presentation, weapon visibility, flashlight, and FOV
    this._syncPlayerAnchorToCameraRig();
    this.cameraRig.update(0, { immediate: true });
    this._applyPresentationAndWeaponSync(0, null);
    this._syncCameraFov(true);

    this._initialized = true;
    this._initializing = false;

    this._publishStaminaHud(true);
    this._publishWeaponHud(true);
    this._publishSpecialCameraState(true);
    return true;
  }

  async initializeAsync({ isCancelled = null } = {}) {
    if (this.isDisposed) return false;
    if (this._initialized) return true;
    if (this._initializing) return false;

    const checkCancelled = () =>
      this.isDisposed ||
      (typeof isCancelled === 'function' && Boolean(isCancelled()));

    if (checkCancelled()) return false;

    this._initializing = true;
    try {
      const controller = await buildMazeSceneAsync(
        this.scene,
        this._renderConfig,
        this.mazeSceneData,
        {
          renderer: this.renderer,
          shouldCancel: checkCancelled,
        }
      );

      if (!controller || checkCancelled()) {
        if (controller && typeof controller.dispose === 'function') {
          controller.dispose();
        }
        this._initializing = false;
        return false;
      }

      return this._completeSceneSetup(controller);
    } catch (error) {
      this._initializing = false;
      if (!this.isDisposed) {
        this.dispose();
      }
      throw error;
    }
  }

  _restorePersistenceSnapshot(snapshot) {
    if (!snapshot || typeof snapshot !== 'object') return;

    if (snapshot.player && this.playerController && !this.playerController.isDisposed) {
      this.playerController.restoreSnapshot(snapshot.player);
      this._fpBodyYaw = this.playerController.yaw;
    }

    if (snapshot.camera && this.cameraRig && !this.cameraRig.isDisposed) {
      const pos = this.playerController
        ? this.playerController.getPosition()
        : { x: 0, y: 0, z: 0 };
      const yaw = this.playerController ? this.playerController.yaw : 0;
      this.cameraRig.setPlayerAnchor(pos.x, pos.y, pos.z, yaw);
      this.cameraRig.restoreState(snapshot.camera, { immediate: true });
      this._renderConfigInput.cameraMode = this.cameraRig.getMode();
      this._renderConfig = resolveRenderConfig(this._renderConfigInput);
    }

    if (snapshot.weapon && typeof snapshot.weapon === 'object') {
      const w = snapshot.weapon;
      this._maxFlareAmmo = resolveFlareAmmoCap(w.maxFlareAmmo);
      this._flareAmmo = normalizeFlareAmmo(
        w.flareAmmo,
        this._maxFlareAmmo,
        STARTING_FLARE_AMMO
      );
      this._chamberLoaded = normalizeFlareChamberLoaded(
        w.chamberLoaded,
        this._flareAmmo
      );

      const savedSlot =
        w.equippedSlot === WEAPON_SLOTS.FLARE_GUN
          ? WEAPON_SLOTS.FLARE_GUN
          : WEAPON_SLOTS.EMPTY_HANDS;
      this._equippedSlot = savedSlot;
      this._weaponState =
        savedSlot === WEAPON_SLOTS.FLARE_GUN
          ? WEAPON_STATES.READY
          : WEAPON_STATES.EMPTY_HANDS;
      this._isAiming = false;
      this._weaponAimWeight = 0;
      this._weaponRecoilWeight = 0;
      this._fireCooldownRemaining = 0;
      this._weaponTransitionElapsed = 0;
      this._weaponTransitionDuration = 0;
      this._isReloading = false;
      this._reloadElapsed = 0;
      this._reloadCommitted = false;

      if (this.mazeController?.fpWeaponRig) {
        this.mazeController.fpWeaponRig.reset(this._chamberLoaded);
      }
      const tpFlareGun = this.mazeController?.playerGroup?.userData?.rig?.flareGun;
      if (tpFlareGun && !tpFlareGun.isDisposed) {
        tpFlareGun.resetReloadVisuals?.(this._chamberLoaded);
      }
    }

    if (snapshot.hiding && snapshot.hiding.active) {
      this.setHidingState(snapshot.hiding);
      if (snapshot.camera && this.cameraRig && !this.cameraRig.isDisposed) {
        this.cameraRig.restoreState(snapshot.camera, { immediate: true });
      }
    }
    if (snapshot.stealthState && typeof snapshot.stealthState === 'object') {
      this._stealthState = { ...snapshot.stealthState };
    }
  }

  getPersistenceSnapshot() {
    if (this.isDisposed || !this._initialized) return null;
    return {
      player: this.playerController?.getSnapshot?.() || null,
      camera: this.cameraRig?.getState?.() || null,
      weapon: this.getWeaponState(),
      hiding: this._hidingInteraction ? { ...this._hidingInteraction } : null,
      stealthState: this._stealthState ? { ...this._stealthState } : null,
    };
  }

  getPlayerSnapshot() {
    if (this.isDisposed || !this.playerController) return null;
    return this.playerController.getSnapshot();
  }

  getCameraOrbitState() {
    if (this.isDisposed || !this.cameraRig) return null;
    return this.cameraRig.getOrbitAngles();
  }

  getCameraMode() {
    if (this.cameraRig && !this.cameraRig.isDisposed) {
      return this.cameraRig.getMode();
    }
    return this._renderConfig.cameraRig.mode;
  }

  canSwitchCameraMode() {
    if (
      this.isDisposed ||
      !this._initialized ||
      !this.cameraRig ||
      this.cameraRig.isDisposed
    ) {
      return false;
    }
    if (this.cameraRig.isTransitioning()) {
      return false;
    }
    if (
      this._hidingInteraction?.active &&
      (this._hidingInteraction.disallowCameraToggle ||
        this._hidingInteraction.transitionOnly)
    ) {
      return false;
    }
    if (
      this._hazardInteraction?.active &&
      this._hazardInteraction.disallowCameraToggle
    ) {
      return false;
    }
    if (
      this._arrivalInteraction?.active &&
      this._arrivalInteraction.disallowCameraToggle
    ) {
      return false;
    }
    return true;
  }

  setCameraMode(mode, options = {}) {
    if (this.isDisposed) {
      return this._renderConfig.cameraRig.mode;
    }
    if (!this.cameraRig || this.cameraRig.isDisposed) {
      if (!this._initialized) {
        const preInitMode = normalizeCameraMode(
          mode,
          this._renderConfig.cameraRig.mode
        );
        this._renderConfigInput.cameraMode = preInitMode;
        this._renderConfig = resolveRenderConfig(this._renderConfigInput);
      }
      return this._renderConfig.cameraRig.mode;
    }

    const prevMode = this.cameraRig.getMode();
    const targetMode = normalizeCameraMode(mode, prevMode);

    if (
      !options?.immediate &&
      !options?.force &&
      targetMode !== prevMode &&
      !this.canSwitchCameraMode()
    ) {
      this._queuedCameraMode = targetMode;
      this._publishSpecialCameraState(true);
      return prevMode;
    }

    this._queuedCameraMode = null;

    if (targetMode !== prevMode) {
      // Cancel active ADS cleanly on perspective change while retaining slot/ammo/reload
      this.setWeaponAiming(false);

      if (!options?.immediate) {
        this._cameraVisibilityHandoff.active = true;
        this._cameraVisibilityHandoff.direction =
          targetMode === CAMERA_MODES.FIRST_PERSON ? 'to-fp' : 'to-tp';
        this._cameraVisibilityHandoff.postElapsed = 0;
      } else {
        this._cameraVisibilityHandoff.active = false;
        this._cameraVisibilityHandoff.direction = null;
        this._cameraVisibilityHandoff.postElapsed = 0;
      }
    }

    const activeMode = this.cameraRig.setMode(targetMode, options);

    if (activeMode === CAMERA_MODES.FIRST_PERSON) {
      if (options?.immediate) {
        const lookYaw = this.cameraRig.getCameraLookYaw();
        this._fpBodyYaw = lookYaw;
        this._fpBodyCatchupActive = false;
        this.playerController?.setYaw?.(lookYaw);
      } else if (this.playerController) {
        this._fpBodyYaw = this.playerController.yaw;
      }
    } else if (this.playerController) {
      this.playerController.setRotationMode(
        this.cameraRig.isFreeLookActive()
          ? PLAYER_ROTATION_MODES.FREE_LOOK
          : PLAYER_ROTATION_MODES.FOLLOW
      );
    }

    this._renderConfigInput.cameraMode = activeMode;
    this._applyPresentationAndWeaponSync(0, null);
    this._syncCameraFov(true);

    if (this._paused && this._initialized && !this.isDisposed) {
      this.cameraRig.update(0);
      this._renderFrame();
    }

    if (activeMode !== prevMode && this._onCameraModeChange) {
      try {
        this._onCameraModeChange(activeMode);
      } catch {
        // Isolate HUD listener errors from render loop.
      }
    }
    this._publishSpecialCameraState(true);
    return activeMode;
  }

  _flushQueuedCameraMode() {
    if (this._queuedCameraMode === null) return;
    if (!this.canSwitchCameraMode()) return;
    const queued = this._queuedCameraMode;
    this._queuedCameraMode = null;
    this.setCameraMode(queued);
  }

  toggleCameraMode(options = {}) {
    const baseMode = this._queuedCameraMode ?? this.getCameraMode();
    const nextMode =
      baseMode === CAMERA_MODES.FIRST_PERSON
        ? CAMERA_MODES.THIRD_PERSON
        : CAMERA_MODES.FIRST_PERSON;
    return this.setCameraMode(nextMode, options);
  }

  setThirdPersonMode(mode, options = {}) {
    if (this.isDisposed || !this.cameraRig || this.cameraRig.isDisposed) {
      return this._renderConfig.cameraRig.thirdPersonMode;
    }
    const nextTpMode = this.cameraRig.setThirdPersonMode(mode, options);
    this._renderConfigInput.thirdPersonMode = nextTpMode;
    if (!this.cameraRig.isFirstPerson() && this.playerController) {
      this.playerController.setRotationMode(
        this.cameraRig.isFreeLookActive()
          ? PLAYER_ROTATION_MODES.FREE_LOOK
          : PLAYER_ROTATION_MODES.FOLLOW
      );
    }
    return nextTpMode;
  }

  cycleCameraDistance(options = {}) {
    if (this.isDisposed || !this.cameraRig || this.cameraRig.isDisposed) {
      return this._renderConfig.cameraRig.distancePreset;
    }
    const preset = this.cameraRig.cycleCameraDistance(options);
    this._renderConfigInput.cameraDistancePreset = preset;
    return preset;
  }

  applyCameraLookDelta(deltaX, deltaY) {
    if (this.isDisposed || this._paused || !this.cameraRig) return;
    this.cameraRig.applyLookDelta(deltaX, deltaY);
  }

  setInputSource(ref) {
    this._movementInputSourceRef =
      ref && typeof ref === 'object' ? ref : null;
  }

  setMovementInput(nextInput = null) {
    if (!nextInput || typeof nextInput !== 'object') {
      this.resetMovementInput();
      return;
    }
    this._manualMovementInput.forward = clampAxis(nextInput.forward);
    this._manualMovementInput.strafe = clampAxis(nextInput.strafe);
    this._manualMovementInput.sprint = Boolean(nextInput.sprint);
  }

  resetMovementInput() {
    this._manualMovementInput.forward = 0;
    this._manualMovementInput.strafe = 0;
    this._manualMovementInput.sprint = false;
    this._activeMovementScratch.forward = 0;
    this._activeMovementScratch.strafe = 0;
    this._activeMovementScratch.sprint = false;
    this.playerController?.resetInput?.();
  }

  _readEffectiveMovementInput() {
    const src = this._movementInputSourceRef?.current || this._manualMovementInput;
    const out = this._activeMovementScratch;
    out.forward = clampAxis(src?.forward);
    out.strafe = clampAxis(src?.strafe);
    out.sprint = Boolean(src?.sprint);
    return out;
  }

  // =========================================================================
  // Special First-Person Camera States (Hiding Spots, Hazards & Arrivals)
  // =========================================================================

  _isMovementLocked() {
    return Boolean(
      (this._hidingInteraction?.active &&
        this._hidingInteraction.lockMovement) ||
        (this._hazardInteraction?.active &&
          this._hazardInteraction.lockMovement) ||
        (this._arrivalInteraction?.active &&
          this._arrivalInteraction.lockMovement)
    );
  }

  _syncMovementLockToController() {
    if (this.playerController && !this.playerController.isDisposed) {
      this.playerController.setMovementLocked(this._isMovementLocked());
    }
  }

  _buildResolvedStealthState() {
    const manual =
      this._stealthState && typeof this._stealthState === 'object'
        ? this._stealthState
        : null;
    const isHiding = Boolean(
      manual && typeof manual.isHiding === 'boolean'
        ? manual.isHiding
        : this._hidingInteraction?.active &&
            !this._hidingInteraction.transitionOnly
    );
    const isHazardActive = Boolean(
      manual && typeof manual.isHazardActive === 'boolean'
        ? manual.isHazardActive
        : (this._hazardInteraction?.active &&
            this._hazardInteraction.disallowWeapon) ||
            (this._arrivalInteraction?.active &&
              this._arrivalInteraction.disallowWeapon)
    );
    const hidingSpotType =
      manual?.hidingSpotType ?? this._hidingInteraction?.spotType ?? null;
    if (!manual && !isHiding && !isHazardActive && !hidingSpotType) {
      return null;
    }
    return {
      ...(manual || {}),
      isHiding,
      isHazardActive,
      hidingSpotType,
    };
  }

  getSpecialCameraState() {
    return {
      isHiding: Boolean(this._hidingInteraction?.active),
      hidingSpotType: this._hidingInteraction?.spotType ?? null,
      hidingTransitionOnly: Boolean(this._hidingInteraction?.transitionOnly),
      isConcealed: Boolean(
        this._hidingInteraction?.active && this._hidingInteraction.isConcealed
      ),
      hidePlayerMesh: Boolean(
        this._hidingInteraction?.active &&
          this._hidingInteraction.hidePlayerMesh
      ),
      isHazardActive: Boolean(this._hazardInteraction?.active),
      hazardKind: this._hazardInteraction?.kind ?? null,
      isArrivalActive: Boolean(this._arrivalInteraction?.active),
      movementLocked: this._isMovementLocked(),
      weaponBlockedReason: this._getWeaponBlockReason(),
      canSwitchCameraMode: this.canSwitchCameraMode(),
      queuedCameraMode: this._queuedCameraMode,
      stealthState: this._buildResolvedStealthState(),
    };
  }

  _publishSpecialCameraState(force = false) {
    if (this.isDisposed || !this._onSpecialCameraStateChange) return;
    const next = this.getSpecialCameraState();
    const prev = this._lastPublishedSpecialState;
    const stealthKey = next.stealthState
      ? `${next.stealthState.isHiding ? 1 : 0}:${next.stealthState.isHazardActive ? 1 : 0}:${next.stealthState.hidingSpotType || ''}:${next.stealthState.interactionPrompt || ''}:${next.stealthState.interactionState || ''}`
      : '';
    const prevStealthKey = prev?._stealthKey || '';

    const changed =
      force ||
      !prev ||
      prev.isHiding !== next.isHiding ||
      prev.hidingSpotType !== next.hidingSpotType ||
      prev.hidingTransitionOnly !== next.hidingTransitionOnly ||
      prev.isConcealed !== next.isConcealed ||
      prev.hidePlayerMesh !== next.hidePlayerMesh ||
      prev.isHazardActive !== next.isHazardActive ||
      prev.hazardKind !== next.hazardKind ||
      prev.isArrivalActive !== next.isArrivalActive ||
      prev.movementLocked !== next.movementLocked ||
      prev.weaponBlockedReason !== next.weaponBlockedReason ||
      prev.canSwitchCameraMode !== next.canSwitchCameraMode ||
      prev.queuedCameraMode !== next.queuedCameraMode ||
      stealthKey !== prevStealthKey;

    if (!changed) return;
    this._lastPublishedSpecialState = { ...next, _stealthKey: stealthKey };
    try {
      this._onSpecialCameraStateChange(next);
    } catch {
      // Isolate HUD listener errors from frame loop.
    }
  }

  setHidingState(poseOrConfig = null, overrides = null) {
    if (this.isDisposed) return null;
    const resolved = resolveHidingCameraPose(poseOrConfig, overrides);
    if (!resolved) {
      return this.clearHidingState();
    }

    this._hidingInteraction = resolved;

    if (this.playerController && !this.playerController.isDisposed) {
      if (resolved.playerPosition) {
        this.playerController.setPosition(
          resolved.playerPosition.x,
          resolved.playerPosition.y,
          resolved.playerPosition.z
        );
      }
      const targetBodyYaw = Number.isFinite(resolved.playerYaw)
        ? resolved.playerYaw
        : Number.isFinite(resolved.centerYaw)
          ? resolved.centerYaw
          : null;
      if (targetBodyYaw !== null) {
        this._fpBodyYaw = targetBodyYaw;
        this._fpBodyCatchupActive = false;
        this.playerController.setYaw(targetBodyYaw);
      }
    }

    this._syncMovementLockToController();
    this._syncPlayerAnchorToCameraRig();
    this.cameraRig?.setHidingState?.(resolved);
    this._enforceWeaponRestrictions(FLARE_FEEDBACK_TYPES.BLOCKED_HIDING);
    this.cameraRig?.update?.(0, { immediate: Boolean(resolved.snapPlayerToAnchor) });
    this._applyPresentationAndWeaponSync(0, null);
    this._syncCameraFov(true);
    this._publishWeaponHud(true);
    this._publishSpecialCameraState(true);
    return this.getSpecialCameraState();
  }

  updateHidingPoseHeights(
    eyeHeight,
    followHeight,
    followDistance,
    freeLookTargetHeight,
    tpViewHeight,
    tpViewTargetHeight,
    tpViewDistance,
    tpViewSideOffset,
    fpEyeHeight,
    fpForwardOffset
  ) {
    if (this.isDisposed || !this._hidingInteraction?.active) return false;
    if (Number.isFinite(eyeHeight)) {
      this._hidingInteraction.eyeHeight = eyeHeight;
    }
    if (Number.isFinite(followHeight)) {
      this._hidingInteraction.followHeight = followHeight;
    }
    if (Number.isFinite(followDistance)) {
      this._hidingInteraction.followDistance = followDistance;
    }
    if (Number.isFinite(freeLookTargetHeight)) {
      this._hidingInteraction.freeLookTargetHeight = freeLookTargetHeight;
    }
    if (Number.isFinite(tpViewHeight)) {
      this._hidingInteraction.tpViewHeight = tpViewHeight;
    }
    if (Number.isFinite(tpViewTargetHeight)) {
      this._hidingInteraction.tpViewTargetHeight = tpViewTargetHeight;
    }
    if (Number.isFinite(tpViewDistance)) {
      this._hidingInteraction.tpViewDistance = tpViewDistance;
    }
    if (Number.isFinite(tpViewSideOffset)) {
      this._hidingInteraction.tpViewSideOffset = tpViewSideOffset;
    }
    if (Number.isFinite(fpEyeHeight)) {
      this._hidingInteraction.fpEyeHeight = fpEyeHeight;
    }
    if (Number.isFinite(fpForwardOffset)) {
      this._hidingInteraction.fpForwardOffset = fpForwardOffset;
    }
    return Boolean(
      this.cameraRig?.updateHidingPoseHeights?.(
        eyeHeight,
        followHeight,
        followDistance,
        freeLookTargetHeight,
        tpViewHeight,
        tpViewTargetHeight,
        tpViewDistance,
        tpViewSideOffset,
        fpEyeHeight,
        fpForwardOffset
      )
    );
  }

  clearHidingState() {
    if (this.isDisposed) return null;
    this._hidingInteraction = null;
    this._syncMovementLockToController();
    this.cameraRig?.clearHidingState?.();
    this._flushQueuedCameraMode();
    this._applyPresentationAndWeaponSync(0, null);
    this._syncCameraFov(true);
    this._publishWeaponHud(true);
    this._publishSpecialCameraState(true);
    return this.getSpecialCameraState();
  }

  setHazardInteractionState(state = null) {
    if (this.isDisposed) return null;
    if (!state || typeof state !== 'object' || state.active === false) {
      return this.clearHazardInteractionState();
    }

    this._hazardInteraction = {
      active: true,
      kind: state.kind || state.hazardType || null,
      lockMovement:
        typeof state.lockMovement === 'boolean' ? state.lockMovement : true,
      disallowWeapon:
        typeof state.disallowWeapon === 'boolean' ? state.disallowWeapon : true,
      disallowCameraToggle: Boolean(state.disallowCameraToggle),
      useInteractionArms: Boolean(state.useInteractionArms),
      useEmbodiedBody:
        typeof state.useEmbodiedBody === 'boolean'
          ? state.useEmbodiedBody
          : true,
      crouchWeight: Number.isFinite(state.crouchWeight)
        ? clamp(state.crouchWeight, 0, 1)
        : 0,
      interactionArmWeight: Number.isFinite(state.interactionArmWeight)
        ? clamp(state.interactionArmWeight, 0, 1)
        : state.useInteractionArms
          ? 1
          : 0,
      targetYaw: Number.isFinite(state.targetYaw)
        ? normalizeAngle(state.targetYaw)
        : null,
      lookYaw: Number.isFinite(state.lookYaw)
        ? normalizeAngle(state.lookYaw)
        : null,
      lookPitch: Number.isFinite(state.lookPitch) ? state.lookPitch : null,
      shakePitch: Number.isFinite(state.shakePitch) ? state.shakePitch : 0,
      shakeRoll: Number.isFinite(state.shakeRoll) ? state.shakeRoll : 0,
      playerPosition:
        state.playerPosition && typeof state.playerPosition === 'object'
          ? { ...state.playerPosition }
          : null,
    };

    if (this.playerController && !this.playerController.isDisposed) {
      if (this._hazardInteraction.playerPosition) {
        this.playerController.setPosition(
          this._hazardInteraction.playerPosition.x,
          this._hazardInteraction.playerPosition.y,
          this._hazardInteraction.playerPosition.z
        );
      }
      if (this._hazardInteraction.targetYaw !== null) {
        this._fpBodyYaw = this._hazardInteraction.targetYaw;
        this._fpBodyCatchupActive = false;
        this.playerController.setYaw(this._hazardInteraction.targetYaw);
      }
    }

    if (this.cameraRig && !this.cameraRig.isDisposed) {
      if (
        this._hazardInteraction.lookYaw !== null ||
        this._hazardInteraction.lookPitch !== null
      ) {
        this.cameraRig.setLookDirection?.(
          this._hazardInteraction.lookYaw ?? this.cameraRig.getCameraLookYaw(),
          this._hazardInteraction.lookPitch ??
            this.cameraRig.getCameraLookPitch()
        );
      }
      if (!this._arrivalInteraction?.active) {
        this.cameraRig.setShakePitch?.(this._hazardInteraction.shakePitch);
        this.cameraRig.setShakeRoll?.(this._hazardInteraction.shakeRoll);
      }
    }

    this._syncMovementLockToController();
    this._syncPlayerAnchorToCameraRig();
    this._enforceWeaponRestrictions(FLARE_FEEDBACK_TYPES.BLOCKED_HAZARD);
    this._applyPresentationAndWeaponSync(0, null);
    this._syncCameraFov(true);
    this._publishWeaponHud(true);
    this._publishSpecialCameraState(true);
    return this.getSpecialCameraState();
  }

  clearHazardInteractionState() {
    if (this.isDisposed) return null;
    this._hazardInteraction = null;
    if (
      this.cameraRig &&
      !this.cameraRig.isDisposed &&
      !this._arrivalInteraction?.active
    ) {
      this.cameraRig.setShakePitch?.(0);
      this.cameraRig.setShakeRoll?.(0);
    }
    this._syncMovementLockToController();
    this._flushQueuedCameraMode();
    this._applyPresentationAndWeaponSync(0, null);
    this._syncCameraFov(true);
    this._publishWeaponHud(true);
    this._publishSpecialCameraState(true);
    return this.getSpecialCameraState();
  }

  setArrivalCameraPose(pose = null) {
    if (this.isDisposed) return null;
    if (!pose || typeof pose !== 'object' || pose.active === false) {
      return this.clearArrivalCameraPose();
    }

    this._arrivalInteraction = {
      active: true,
      lockMovement: Boolean(pose.lockMovement),
      disallowWeapon:
        typeof pose.disallowWeapon === 'boolean' ? pose.disallowWeapon : true,
      disallowCameraToggle:
        typeof pose.disallowCameraToggle === 'boolean'
          ? pose.disallowCameraToggle
          : true,
      lookYaw: Number.isFinite(pose.lookYaw)
        ? normalizeAngle(pose.lookYaw)
        : null,
      lookPitch: Number.isFinite(pose.lookPitch) ? pose.lookPitch : null,
      shakePitch: Number.isFinite(pose.shakePitch) ? pose.shakePitch : 0,
      shakeRoll: Number.isFinite(pose.shakeRoll) ? pose.shakeRoll : 0,
    };

    if (this.cameraRig && !this.cameraRig.isDisposed) {
      this.cameraRig.setArrivalCameraPose?.(pose);
      if (
        this._arrivalInteraction.lookYaw !== null ||
        this._arrivalInteraction.lookPitch !== null
      ) {
        this.cameraRig.setLookDirection?.(
          this._arrivalInteraction.lookYaw ?? this.cameraRig.getCameraLookYaw(),
          this._arrivalInteraction.lookPitch ??
            this.cameraRig.getCameraLookPitch()
        );
      }
      this.cameraRig.setShakePitch?.(this._arrivalInteraction.shakePitch);
      this.cameraRig.setShakeRoll?.(this._arrivalInteraction.shakeRoll);
    }

    this._syncMovementLockToController();
    this._enforceWeaponRestrictions(FLARE_FEEDBACK_TYPES.BLOCKED_HAZARD);
    this._applyPresentationAndWeaponSync(0, null);
    this._syncCameraFov(true);
    this._publishWeaponHud(true);
    this._publishSpecialCameraState(true);
    return this.getSpecialCameraState();
  }

  clearArrivalCameraPose() {
    if (this.isDisposed) return null;
    this._arrivalInteraction = null;
    if (this.cameraRig && !this.cameraRig.isDisposed) {
      this.cameraRig.clearArrivalCameraPose?.();
      this.cameraRig.setShakePitch?.(
        this._hazardInteraction?.active ? this._hazardInteraction.shakePitch : 0
      );
      this.cameraRig.setShakeRoll?.(
        this._hazardInteraction?.active ? this._hazardInteraction.shakeRoll : 0
      );
    }
    this._syncMovementLockToController();
    this._flushQueuedCameraMode();
    this._applyPresentationAndWeaponSync(0, null);
    this._syncCameraFov(true);
    this._publishWeaponHud(true);
    this._publishSpecialCameraState(true);
    return this.getSpecialCameraState();
  }

  setStealthInteractionState(state = null) {
    if (this.isDisposed) return null;
    this._stealthState =
      state && typeof state === 'object' ? { ...state } : null;
    this._publishSpecialCameraState(true);
    return this.getSpecialCameraState();
  }

  // =========================================================================
  // Authoritative Flare Gun Gameplay & Presentation State Machine
  // =========================================================================

  _getWeaponBlockReason() {
    if (
      this._hidingInteraction?.active &&
      this._hidingInteraction.disallowWeapon
    ) {
      return FLARE_FEEDBACK_TYPES.BLOCKED_HIDING;
    }
    if (
      (this._hazardInteraction?.active &&
        this._hazardInteraction.disallowWeapon) ||
      (this._arrivalInteraction?.active &&
        this._arrivalInteraction.disallowWeapon)
    ) {
      return FLARE_FEEDBACK_TYPES.BLOCKED_HAZARD;
    }
    return null;
  }

  _enforceWeaponRestrictions(explicitReason = null) {
    const reason = explicitReason || this._getWeaponBlockReason();
    if (!reason) return null;

    let changed = false;
    if (this._isAiming || this._weaponState === WEAPON_STATES.AIMING) {
      this._isAiming = false;
      if (this._weaponState === WEAPON_STATES.AIMING) {
        this._weaponState =
          this._equippedSlot === WEAPON_SLOTS.FLARE_GUN
            ? WEAPON_STATES.READY
            : WEAPON_STATES.EMPTY_HANDS;
      }
      changed = true;
    }

    if (this._isReloading && !this._reloadCommitted) {
      this._isReloading = false;
      this._reloadElapsed = 0;
      this._weaponState =
        this._equippedSlot === WEAPON_SLOTS.FLARE_GUN
          ? WEAPON_STATES.READY
          : WEAPON_STATES.EMPTY_HANDS;
      this._emitWeaponFeedback(FLARE_FEEDBACK_TYPES.RELOAD_CANCELED);
      changed = true;
    }

    if (changed) {
      this._publishWeaponHud(true);
    }
    return reason;
  }

  _emitWeaponFeedback(type, details = null) {
    if (this.isDisposed || !this._onWeaponFeedback || !type) return;
    try {
      this._onWeaponFeedback({
        type,
        equippedSlot: this._equippedSlot,
        state: this._weaponState,
        flareAmmo: this._flareAmmo,
        chamberLoaded: this._chamberLoaded,
        ...(details && typeof details === 'object' ? details : {}),
      });
    } catch {
      // Isolate HUD listener errors from render loop.
    }
  }

  _computeCanReload() {
    if (this.isDisposed || !this._initialized) return false;
    if (this._getWeaponBlockReason() !== null) return false;
    if (this._equippedSlot !== WEAPON_SLOTS.FLARE_GUN) return false;
    if (
      this._weaponState === WEAPON_STATES.DRAWING ||
      this._weaponState === WEAPON_STATES.HOLSTERING ||
      this._isReloading
    ) {
      return false;
    }
    if (this._chamberLoaded) return false;
    return computeFlareReserveAmmo(this._flareAmmo, this._chamberLoaded) > 0;
  }

  _computeCanFire() {
    if (this.isDisposed || !this._initialized) return false;
    if (this._getWeaponBlockReason() !== null) return false;
    if (this._equippedSlot !== WEAPON_SLOTS.FLARE_GUN) return false;
    if (
      this._weaponState === WEAPON_STATES.DRAWING ||
      this._weaponState === WEAPON_STATES.HOLSTERING ||
      this._isReloading
    ) {
      return false;
    }
    return (
      this._fireCooldownRemaining <= 0 &&
      this._flareAmmo > 0 &&
      this._chamberLoaded
    );
  }

  getWeaponState() {
    const reserveAmmo = computeFlareReserveAmmo(
      this._flareAmmo,
      this._chamberLoaded
    );
    const reloadProgress =
      this._isReloading && this._reloadDuration > 0
        ? clamp(this._reloadElapsed / this._reloadDuration, 0, 1)
        : 0;
    return {
      equippedSlot: this._equippedSlot,
      state: this._weaponState,
      flareAmmo: this._flareAmmo,
      maxFlareAmmo: this._maxFlareAmmo,
      reserveAmmo,
      chamberLoaded: this._chamberLoaded,
      isAiming: this._isAiming,
      aimWeight: this._weaponAimWeight,
      isReloading: this._isReloading,
      reloadProgress,
      canFire: this._computeCanFire(),
      canReload: this._computeCanReload(),
    };
  }

  _publishWeaponHud(force = false) {
    if (this.isDisposed || !this._onWeaponStateChange) return;
    const next = this.getWeaponState();
    const prev = this._lastPublishedWeapon;
    const reloadStep = Math.round(next.reloadProgress * 50);
    const prevReloadStep = prev ? Math.round(prev.reloadProgress * 50) : -1;

    const changed =
      force ||
      !prev ||
      prev.equippedSlot !== next.equippedSlot ||
      prev.state !== next.state ||
      prev.flareAmmo !== next.flareAmmo ||
      prev.maxFlareAmmo !== next.maxFlareAmmo ||
      prev.reserveAmmo !== next.reserveAmmo ||
      prev.chamberLoaded !== next.chamberLoaded ||
      prev.isAiming !== next.isAiming ||
      prev.isReloading !== next.isReloading ||
      prev.canFire !== next.canFire ||
      prev.canReload !== next.canReload ||
      (next.isReloading && reloadStep !== prevReloadStep);

    if (!changed) return;
    this._lastPublishedWeapon = next;
    try {
      this._onWeaponStateChange(next);
    } catch {
      // Isolate HUD listener errors from frame loop.
    }
  }

  equipWeaponSlot(slot) {
    if (this.isDisposed || !this._initialized) {
      return this.getWeaponState();
    }

    if (slot === WEAPON_SLOTS.FLARE_GUN) {
      const blockReason = this._getWeaponBlockReason();
      if (blockReason) {
        this._emitWeaponFeedback(blockReason);
        return this.getWeaponState();
      }
      if (this._equippedSlot === WEAPON_SLOTS.FLARE_GUN) {
        if (this._weaponState === WEAPON_STATES.HOLSTERING) {
          const holsterFrac =
            this._weaponTransitionDuration > 0
              ? clamp(
                  this._weaponTransitionElapsed /
                    this._weaponTransitionDuration,
                  0,
                  1
                )
              : 0;
          const remainingDrawFrac = 1 - holsterFrac;
          this._weaponState = WEAPON_STATES.DRAWING;
          this._weaponTransitionDuration = FLARE_DRAW_DURATION_SEC;
          this._weaponTransitionElapsed =
            (1 - remainingDrawFrac) * FLARE_DRAW_DURATION_SEC;
          this._applyPresentationAndWeaponSync(0, null);
          this._publishWeaponHud(true);
        }
        return this.getWeaponState();
      }

      this._equippedSlot = WEAPON_SLOTS.FLARE_GUN;
      this._weaponState = WEAPON_STATES.DRAWING;
      this._weaponTransitionDuration = FLARE_DRAW_DURATION_SEC;
      this._weaponTransitionElapsed = 0;
      this._isAiming = false;
      this._isReloading = false;
      this._reloadElapsed = 0;
      this._reloadCommitted = false;
      this._applyPresentationAndWeaponSync(0, null);
      this._publishWeaponHud(true);
      return this.getWeaponState();
    }

    // Equip EMPTY_HANDS (holster)
    if (
      this._equippedSlot === WEAPON_SLOTS.EMPTY_HANDS ||
      this._weaponState === WEAPON_STATES.HOLSTERING
    ) {
      return this.getWeaponState();
    }

    if (this._isReloading) {
      this._isReloading = false;
      this._reloadElapsed = 0;
      this._reloadCommitted = false;
      this._emitWeaponFeedback(FLARE_FEEDBACK_TYPES.RELOAD_CANCELED);
    }

    this._isAiming = false;

    if (this._weaponState === WEAPON_STATES.DRAWING) {
      const drawFrac =
        this._weaponTransitionDuration > 0
          ? clamp(
              this._weaponTransitionElapsed / this._weaponTransitionDuration,
              0,
              1
            )
          : 1;
      this._weaponState = WEAPON_STATES.HOLSTERING;
      this._weaponTransitionDuration = FLARE_HOLSTER_DURATION_SEC;
      this._weaponTransitionElapsed =
        (1 - drawFrac) * FLARE_HOLSTER_DURATION_SEC;
    } else {
      this._weaponState = WEAPON_STATES.HOLSTERING;
      this._weaponTransitionDuration = FLARE_HOLSTER_DURATION_SEC;
      this._weaponTransitionElapsed = 0;
    }

    this._applyPresentationAndWeaponSync(0, null);
    this._publishWeaponHud(true);
    return this.getWeaponState();
  }

  toggleFlareGun() {
    if (
      this._equippedSlot === WEAPON_SLOTS.EMPTY_HANDS ||
      this._weaponState === WEAPON_STATES.HOLSTERING
    ) {
      return this.equipWeaponSlot(WEAPON_SLOTS.FLARE_GUN);
    }
    return this.equipWeaponSlot(WEAPON_SLOTS.EMPTY_HANDS);
  }

  setWeaponAiming(aiming) {
    const wantsAim = Boolean(aiming);
    if (!wantsAim || this.isDisposed) {
      const hadAim = this._isAiming;
      this._isAiming = false;
      if (this._weaponState === WEAPON_STATES.AIMING) {
        this._weaponState = WEAPON_STATES.READY;
      }
      if (hadAim) {
        this._publishWeaponHud(true);
      }
      return false;
    }

    const blockReason = this._getWeaponBlockReason();
    if (blockReason) {
      this._emitWeaponFeedback(blockReason);
      return false;
    }

    if (
      !this._initialized ||
      this._paused ||
      this._equippedSlot !== WEAPON_SLOTS.FLARE_GUN ||
      this._isReloading ||
      (this._weaponState !== WEAPON_STATES.READY &&
        this._weaponState !== WEAPON_STATES.AIMING)
    ) {
      return false;
    }

    if (!this._isAiming || this._weaponState !== WEAPON_STATES.AIMING) {
      this._isAiming = true;
      this._weaponState = WEAPON_STATES.AIMING;
      this._publishWeaponHud(true);
    }
    return true;
  }

  reloadFlareGun() {
    if (this.isDisposed || !this._initialized || this._paused) {
      return { started: false, reason: 'unavailable' };
    }
    const blockReason = this._getWeaponBlockReason();
    if (blockReason) {
      this._emitWeaponFeedback(blockReason);
      return { started: false, reason: blockReason };
    }
    if (this._equippedSlot !== WEAPON_SLOTS.FLARE_GUN) {
      return { started: false, reason: 'not_equipped' };
    }
    if (
      this._weaponState === WEAPON_STATES.DRAWING ||
      this._weaponState === WEAPON_STATES.HOLSTERING
    ) {
      return { started: false, reason: 'transitioning' };
    }
    if (this._isReloading) {
      return { started: false, reason: 'already_reloading' };
    }
    if (this._chamberLoaded) {
      return { started: false, reason: 'chamber_loaded' };
    }

    const reserve = computeFlareReserveAmmo(
      this._flareAmmo,
      this._chamberLoaded
    );
    if (reserve <= 0) {
      this._emitWeaponFeedback(FLARE_FEEDBACK_TYPES.EMPTY);
      return { started: false, reason: 'empty' };
    }

    this._isAiming = false;
    this._isReloading = true;
    this._reloadElapsed = 0;
    this._reloadDuration = FLARE_RELOAD_DURATION_SEC;
    this._reloadCommitted = false;
    this._weaponState = WEAPON_STATES.RELOADING;

    this._emitWeaponFeedback(FLARE_FEEDBACK_TYPES.RELOAD_STARTED);
    this._publishWeaponHud(true);
    return { started: true };
  }

  fireFlareGun() {
    if (this.isDisposed || !this._initialized || this._paused) {
      return { fired: false, reason: 'unavailable' };
    }
    const blockReason = this._getWeaponBlockReason();
    if (blockReason) {
      this._emitWeaponFeedback(blockReason);
      return { fired: false, reason: blockReason };
    }
    if (
      this._equippedSlot !== WEAPON_SLOTS.FLARE_GUN ||
      this._weaponState === WEAPON_STATES.DRAWING ||
      this._weaponState === WEAPON_STATES.HOLSTERING
    ) {
      return { fired: false, reason: 'not_equipped' };
    }
    if (this._isReloading || this._weaponState === WEAPON_STATES.RELOADING) {
      return { fired: false, reason: 'reloading' };
    }
    if (this._fireCooldownRemaining > 0) {
      return { fired: false, reason: 'cooldown' };
    }
    if (this._flareAmmo <= 0) {
      this._emitWeaponFeedback(FLARE_FEEDBACK_TYPES.EMPTY);
      return { fired: false, reason: 'empty' };
    }
    if (!this._chamberLoaded) {
      this._emitWeaponFeedback(FLARE_FEEDBACK_TYPES.NEEDS_RELOAD);
      return { fired: false, reason: 'needs_reload' };
    }

    const maze = this.mazeSceneData?.maze ?? null;
    this.camera.updateMatrixWorld(true);
    this.camera.getWorldPosition(this._aimOriginScratch);
    this.camera.getWorldDirection(this._aimDirScratch).normalize();

    // 1. Center-screen aim raycast (48m) for 1P & 3P crosshair convergence
    const aimHit = traceMazeEnvironmentRay(
      this._aimOriginScratch,
      this._aimDirScratch,
      FLARE_AIM_RAY_DISTANCE,
      maze,
      0,
      this._aimHitScratch
    );
    if (aimHit) {
      this._aimTargetScratch.set(aimHit.x, aimHit.y, aimHit.z);
    } else {
      this._aimTargetScratch
        .copy(this._aimOriginScratch)
        .addScaledVector(this._aimDirScratch, FLARE_AIM_RAY_DISTANCE);
    }

    // 2. Player eye world position for point-blank [eye -> muzzle] guard
    const eyePos = this.cameraRig?.getEyeWorldPosition(this._muzzleEyeScratch);
    if (!eyePos) {
      this._muzzleEyeScratch.copy(this._aimOriginScratch);
    }

    // 3. Authoritative visible muzzle origin (FP weapon rig in settled FP, TP rig otherwise)
    let muzzlePos = null;
    const fpWeaponRig = this.mazeController?.fpWeaponRig;
    const rig = this.mazeController?.playerGroup?.userData?.rig || null;

    if (fpWeaponRig && fpWeaponRig.isVisible()) {
      muzzlePos = fpWeaponRig.getMuzzleWorldPosition(this._muzzlePosScratch);
    } else if (
      rig?.rightWeaponSocket?.visible &&
      rig?.flareGun &&
      !rig.flareGun.isDisposed
    ) {
      this.mazeController.playerGroup.updateMatrixWorld(true);
      muzzlePos = rig.flareGun.getMuzzleWorldPosition(this._muzzlePosScratch);
    }

    if (!muzzlePos) {
      // Fallback approximate offset relative to camera orientation
      this._muzzlePosScratch
        .copy(this._muzzleEyeScratch)
        .addScaledVector(this._aimDirScratch, FLARE_MUZZLE_FORWARD_OFFSET);
      this._muzzlePosScratch.y -= FLARE_MUZZLE_DOWN_OFFSET;
      const rightX = -this._aimDirScratch.z;
      const rightZ = this._aimDirScratch.x;
      const rightLen = Math.hypot(rightX, rightZ) || 1;
      this._muzzlePosScratch.x +=
        (rightX / rightLen) * FLARE_MUZZLE_RIGHT_OFFSET;
      this._muzzlePosScratch.z +=
        (rightZ / rightLen) * FLARE_MUZZLE_RIGHT_OFFSET;
      muzzlePos = this._muzzlePosScratch;
    }

    // 4. Swept point-blank obstruction check from eye to muzzle (prevents firing behind walls)
    this._muzzleSegScratch.subVectors(muzzlePos, this._muzzleEyeScratch);
    const segmentLen = this._muzzleSegScratch.length();
    if (segmentLen > 1e-4) {
      this._muzzleSegScratch.divideScalar(segmentLen);
      const blockHit = traceMazeEnvironmentRay(
        this._muzzleEyeScratch,
        this._muzzleSegScratch,
        segmentLen + FLARE_PROJECTILE_RADIUS * 0.5,
        maze,
        FLARE_PROJECTILE_RADIUS * 0.5,
        this._muzzleBlockHitScratch
      );
      if (blockHit) {
        this._emitWeaponFeedback(FLARE_FEEDBACK_TYPES.BLOCKED_BY_WALL, {
          hitType: blockHit.hitType,
        });
        return { fired: false, reason: 'blocked_by_wall' };
      }
    }

    // 5. Converge projectile trajectory from muzzle toward center-screen aim target
    this._launchDirScratch.subVectors(this._aimTargetScratch, muzzlePos);
    if (
      this._launchDirScratch.lengthSq() < 1e-6 ||
      this._launchDirScratch.dot(this._aimDirScratch) <= 0.1
    ) {
      this._launchDirScratch.copy(this._aimDirScratch);
    } else {
      this._launchDirScratch.normalize();
    }

    // 6. Commit ammunition consumption & recoil impulse
    this._flareAmmo = Math.max(0, this._flareAmmo - 1);
    this._chamberLoaded = false;
    this._fireCooldownRemaining = FLARE_FIRE_COOLDOWN_SEC;
    this._weaponRecoilWeight = 1.0;

    this.mazeController?.spawnFlareProjectile?.({
      origin: muzzlePos,
      direction: this._launchDirScratch,
      speed: FLARE_PROJECTILE_SPEED,
    });

    this._emitWeaponFeedback(FLARE_FEEDBACK_TYPES.FIRED);
    this._publishWeaponHud(true);

    return {
      fired: true,
      flareAmmo: this._flareAmmo,
      chamberLoaded: this._chamberLoaded,
    };
  }

  _stepWeaponState(dt) {
    if (this._fireCooldownRemaining > 0 && dt > 0) {
      this._fireCooldownRemaining = Math.max(0, this._fireCooldownRemaining - dt);
    }

    if (this._weaponRecoilWeight > 0 && dt > 0) {
      this._weaponRecoilWeight *= Math.exp(-FLARE_RECOIL_DECAY_RATE * dt);
      if (this._weaponRecoilWeight < 1e-4) {
        this._weaponRecoilWeight = 0;
      }
    }

    if (this._weaponState === WEAPON_STATES.DRAWING) {
      this._weaponTransitionElapsed += dt;
      if (this._weaponTransitionElapsed >= this._weaponTransitionDuration) {
        this._weaponTransitionElapsed = this._weaponTransitionDuration;
        this._weaponState = WEAPON_STATES.READY;
      }
    } else if (this._weaponState === WEAPON_STATES.HOLSTERING) {
      this._weaponTransitionElapsed += dt;
      if (this._weaponTransitionElapsed >= this._weaponTransitionDuration) {
        this._weaponTransitionElapsed = 0;
        this._weaponTransitionDuration = 0;
        this._equippedSlot = WEAPON_SLOTS.EMPTY_HANDS;
        this._weaponState = WEAPON_STATES.EMPTY_HANDS;
        this._isAiming = false;
        this._weaponAimWeight = 0;
      }
    } else if (this._isReloading && this._weaponState === WEAPON_STATES.RELOADING) {
      this._reloadElapsed += dt;
      const progress =
        this._reloadDuration > 0
          ? clamp(this._reloadElapsed / this._reloadDuration, 0, 1)
          : 1;

      if (!this._reloadCommitted && progress >= FLARE_RELOAD_COMMIT_PROGRESS) {
        this._reloadCommitted = true;
        if (!this._chamberLoaded && this._flareAmmo > 0) {
          this._chamberLoaded = true;
          this._emitWeaponFeedback(FLARE_FEEDBACK_TYPES.RELOAD_COMMITTED);
        }
      }

      if (progress >= 1) {
        this._isReloading = false;
        this._reloadElapsed = 0;
        this._reloadCommitted = false;
        this._weaponState = WEAPON_STATES.READY;
        this._emitWeaponFeedback(FLARE_FEEDBACK_TYPES.RELOAD_COMPLETED);
      }
    }

    this._enforceWeaponRestrictions();

    // Smooth ADS blend channel
    const aimAllowed =
      this._getWeaponBlockReason() === null &&
      this._equippedSlot === WEAPON_SLOTS.FLARE_GUN &&
      this._isAiming &&
      !this._isReloading &&
      (this._weaponState === WEAPON_STATES.AIMING ||
        this._weaponState === WEAPON_STATES.READY) &&
      !this._paused;

    const targetAim = aimAllowed ? 1 : 0;
    if (dt > 0) {
      const rate = targetAim > this._weaponAimWeight ? FLARE_AIM_IN_RATE : FLARE_AIM_OUT_RATE;
      const alpha = 1 - Math.exp(-rate * dt);
      this._weaponAimWeight += (targetAim - this._weaponAimWeight) * alpha;
      if (Math.abs(targetAim - this._weaponAimWeight) < 1e-4) {
        this._weaponAimWeight = targetAim;
      }
    } else {
      this._weaponAimWeight = targetAim;
    }

    this.cameraRig?.setWeaponAimWeight?.(this._weaponAimWeight, {
      reducedMotion: this._renderConfig.reducedMotion,
    });
  }

  // =========================================================================
  // Embodied First-Person Presentation, Visibility Handoff & Body Follow
  // =========================================================================

  _getCurrentTransitionProgress() {
    if (this._weaponTransitionDuration <= 0) return 0;
    return clamp(
      this._weaponTransitionElapsed / this._weaponTransitionDuration,
      0,
      1
    );
  }

  _syncPlayerAnchorToCameraRig() {
    if (!this.playerController || !this.cameraRig) return;
    const pos = this.playerController.getPosition();
    this.cameraRig.setPlayerAnchor(
      pos.x,
      pos.y,
      pos.z,
      this.playerController.yaw
    );
  }

  _stepCameraVisibilityHandoff(dt) {
    const handoff = this._cameraVisibilityHandoff;
    if (!handoff.active || !this.cameraRig || !this.camera) return;

    const eyePos = this.cameraRig.getEyeWorldPosition(this._eyePosScratch);
    const camDistToEye = eyePos
      ? eyePos.distanceTo(this.camera.position)
      : Infinity;

    if (
      this.cameraRig.isTransitioning() ||
      this.cameraRig.isFirstPersonSettling()
    ) {
      handoff.postElapsed = 0;
    } else {
      handoff.postElapsed += dt;
    }

    if (handoff.direction === 'to-fp') {
      if (
        !this.cameraRig.isFirstPerson() ||
        camDistToEye <= CAMERA_TRANSITION_FP_HIDE_DISTANCE ||
        handoff.postElapsed >= CAMERA_TRANSITION_SETTLE_FALLBACK_SEC
      ) {
        handoff.active = false;
        handoff.direction = null;
        handoff.postElapsed = 0;
      }
    } else if (handoff.direction === 'to-tp') {
      if (
        this.cameraRig.isFirstPerson() ||
        camDistToEye >= CAMERA_TRANSITION_TP_SHOW_DISTANCE ||
        handoff.postElapsed >= CAMERA_TRANSITION_SETTLE_FALLBACK_SEC
      ) {
        handoff.active = false;
        handoff.direction = null;
        handoff.postElapsed = 0;
      }
    } else {
      handoff.active = false;
    }
  }

  _resolvePresentationFlags() {
    const isFpMode = Boolean(this.cameraRig?.isFirstPerson());
    const handoff = this._cameraVisibilityHandoff;

    const showingFullDuringFpHandoff =
      isFpMode && handoff.active && handoff.direction === 'to-fp';
    const hidingDuringTpHandoff =
      !isFpMode && handoff.active && handoff.direction === 'to-tp';
    const effectiveTp = !isFpMode || showingFullDuringFpHandoff;
    const isSettledFp =
      !effectiveTp && !this.cameraRig?.isTransitioning();
    const isConcealed = Boolean(
      this._hidingInteraction?.active && this._hidingInteraction.isConcealed
    );
    const hidePlayerMesh = Boolean(
      isConcealed && this._hidingInteraction?.hidePlayerMesh
    );
    const useInteractionArms = Boolean(
      !effectiveTp &&
        !hidePlayerMesh &&
        ((this._hazardInteraction?.active &&
          this._hazardInteraction.useInteractionArms) ||
          (this._hidingInteraction?.active &&
            this._hidingInteraction.useInteractionArms))
    );

    return {
      isFpMode,
      showingFullDuringFpHandoff,
      hidingDuringTpHandoff,
      effectiveTp,
      isSettledFp,
      isConcealed,
      hidePlayerMesh,
      useInteractionArms,
    };
  }

  _shouldShowFirstPersonSeparatedHead() {
    const playerGroup = this.mazeController?.playerGroup;
    const rig = playerGroup?.userData?.rig;
    if (!playerGroup || !rig?.headPivot || !this.camera || !this.cameraRig) {
      this._fpHeadSeparatedVisible = false;
      return false;
    }

    if (
      this.cameraRig.isTransitioning() ||
      this.cameraRig.isFirstPersonSettling()
    ) {
      this._fpHeadSeparatedVisible = false;
      return false;
    }

    playerGroup.updateMatrixWorld(true);
    rig.headPivot.getWorldPosition(this._headPosScratch);

    const lookYaw = this.cameraRig.getCameraLookYaw();
    const fwdX = -Math.sin(lookYaw);
    const fwdZ = -Math.cos(lookYaw);
    const dx = this._headPosScratch.x - this.camera.position.x;
    const dz = this._headPosScratch.z - this.camera.position.z;
    const fwdDist = dx * fwdX + dz * fwdZ;
    const dist3D = this._headPosScratch.distanceTo(this.camera.position);

    if (this._fpHeadSeparatedVisible) {
      this._fpHeadSeparatedVisible =
        fwdDist >= FP_HEAD_HIDE_FORWARD_DIST && dist3D >= FP_HEAD_HIDE_3D_DIST;
    } else {
      this._fpHeadSeparatedVisible =
        fwdDist >= FP_HEAD_SHOW_FORWARD_DIST && dist3D >= FP_HEAD_SHOW_3D_DIST;
    }

    return this._fpHeadSeparatedVisible;
  }

  _stepFirstPersonBodyFollow(dt, moveResult, effectiveTp) {
    if (!this.playerController || !this.cameraRig) return;

    const lookYaw = this.cameraRig.getCameraLookYaw();

    if (effectiveTp) {
      this._fpBodyYaw = this.playerController.yaw;
      this._fpBodyCatchupActive = false;
      this.playerController.setRotationMode(
        this.cameraRig.isFreeLookActive()
          ? PLAYER_ROTATION_MODES.FREE_LOOK
          : PLAYER_ROTATION_MODES.FOLLOW
      );
      return;
    }

    this.playerController.setRotationMode(PLAYER_ROTATION_MODES.NONE);

    // Hold spot/hazard orientation during hiding or stationary hazard repairs
    const lockedBodyYaw =
      this._hidingInteraction?.active &&
      Number.isFinite(this._hidingInteraction.playerYaw ?? this._hidingInteraction.centerYaw)
        ? (this._hidingInteraction.playerYaw ?? this._hidingInteraction.centerYaw)
        : this._hazardInteraction?.active &&
            Number.isFinite(this._hazardInteraction.targetYaw)
          ? this._hazardInteraction.targetYaw
          : null;

    if (lockedBodyYaw !== null) {
      this._fpBodyCatchupActive = false;
      this._fpBodyYaw = rotateAngleToward(
        this._fpBodyYaw,
        lockedBodyYaw,
        dt,
        FP_MOVEMENT_YAW_RECONCILE_RATE
      );
      this.playerController.setYaw(this._fpBodyYaw);
      return;
    }

    const isMoving = Boolean(
      moveResult?.moved || (moveResult?.actualSpeed || 0) > 0.05
    );
    const yawDiff = normalizeAngle(lookYaw - this._fpBodyYaw);

    if (isMoving || this._isAiming || this._weaponAimWeight > 0.25) {
      this._fpBodyCatchupActive = false;
      if (Math.abs(yawDiff) > 0.008) {
        this._fpBodyYaw = rotateAngleToward(
          this._fpBodyYaw,
          lookYaw,
          dt,
          FP_MOVEMENT_YAW_RECONCILE_RATE
        );
      }
    } else {
      if (Math.abs(yawDiff) > FP_STATIONARY_YAW_DEADZONE_RAD) {
        this._fpBodyCatchupActive = true;
      }
      if (this._fpBodyCatchupActive) {
        this._fpBodyYaw = rotateAngleToward(
          this._fpBodyYaw,
          lookYaw,
          dt,
          FP_STATIONARY_CATCHUP_RATE
        );
        if (
          Math.abs(normalizeAngle(lookYaw - this._fpBodyYaw)) <=
          FP_BODY_CATCHUP_EPSILON_RAD
        ) {
          this._fpBodyCatchupActive = false;
        }
      }
      const clampedLag = clamp(
        normalizeAngle(lookYaw - this._fpBodyYaw),
        -FP_STATIONARY_MAX_YAW_LAG_RAD,
        FP_STATIONARY_MAX_YAW_LAG_RAD
      );
      this._fpBodyYaw = normalizeAngle(lookYaw - clampedLag);
    }

    this.playerController.setYaw(this._fpBodyYaw);
  }

  _resolveEffectiveCrouchWeight() {
    const hidingCrouch = this._hidingInteraction?.active
      ? this._hidingInteraction.crouchWeight || 0
      : 0;
    const hazardCrouch = this._hazardInteraction?.active
      ? this._hazardInteraction.crouchWeight || 0
      : 0;
    return Math.max(hidingCrouch, hazardCrouch);
  }

  _resolveEffectiveInteractionArmWeight() {
    if (this._hazardInteraction?.active) {
      return this._hazardInteraction.interactionArmWeight || 0;
    }
    return 0;
  }

  _stepFirstPersonHazardClearance(dt, flags) {
    const clearance = this._fpHazardClearance;
    const playerGroup = this.mazeController?.playerGroup;
    const rig = playerGroup?.userData?.rig || null;

    const active = Boolean(
      !flags.effectiveTp &&
        this.cameraRig &&
        !this.cameraRig.isDisposed &&
        playerGroup &&
        rig &&
        !flags.hidePlayerMesh &&
        !flags.useInteractionArms
    );

    if (!active) {
      const releaseAlpha = dt > 0 ? 1 - Math.exp(-FP_HAZARD_EYE_RELEASE_RATE * dt) : 1;
      clearance.eyeOffsetY += (0 - clearance.eyeOffsetY) * releaseAlpha;
      clearance.rearCompZ += (0 - clearance.rearCompZ) * releaseAlpha;
      if (Math.abs(clearance.eyeOffsetY) < 1e-4) clearance.eyeOffsetY = 0;
      if (Math.abs(clearance.rearCompZ) < 1e-4) clearance.rearCompZ = 0;
      this.cameraRig?.setFirstPersonHazardEyeOffset?.(clearance.eyeOffsetY);
      return;
    }

    playerGroup.updateMatrixWorld(true);
    const eyePos = this.cameraRig.getEyeWorldPosition(this._eyePosScratch);
    if (!eyePos) return;

    const currentOffsetY = this.cameraRig.getFirstPersonHazardEyeOffset?.() || 0;
    const uncompEyeY = eyePos.y - currentOffsetY;

    const headWorld = rig.headPivot
      ? rig.headPivot.getWorldPosition(this._headPosScratch)
      : null;
    const collarWorld = rig.neckPivot
      ? rig.neckPivot.getWorldPosition(this._collarPosScratch)
      : rig.spinePivot
        ? rig.spinePivot.getWorldPosition(this._collarPosScratch)
        : headWorld;
    const chestWorld = rig.torsoJacketMesh
      ? rig.torsoJacketMesh.getWorldPosition(this._chestPosScratch)
      : rig.spinePivot
        ? rig.spinePivot.getWorldPosition(this._chestPosScratch)
        : null;

    // 1. Dynamic head/collar near-plane guard + smooth crouched eye descent
    let targetEyeOffsetY = 0;
    const minSafeEyeY =
      headWorld && collarWorld
        ? Math.max(
            headWorld.y + FP_HAZARD_HEAD_TO_EYE_Y,
            collarWorld.y + FP_HAZARD_COLLAR_TO_EYE_Y
          )
        : uncompEyeY;
    const guardOffsetY = Math.max(0, minSafeEyeY - uncompEyeY);

    const crouchWeight = this._resolveEffectiveCrouchWeight();
    const hasSpotEyeOverride =
      Boolean(this._hidingInteraction?.active) &&
      (Number.isFinite(this._hidingInteraction.fpEyeHeight) ||
        Number.isFinite(this._hidingInteraction.eyeHeight));

    if (headWorld && crouchWeight > 0.01 && !hasSpotEyeOverride) {
      const crouchFollowOffsetY = clamp(
        headWorld.y + FP_HAZARD_HEAD_TO_EYE_Y - uncompEyeY,
        -0.85,
        0.2
      );
      targetEyeOffsetY = Math.max(
        guardOffsetY,
        crouchFollowOffsetY * crouchWeight
      );
    } else {
      targetEyeOffsetY = guardOffsetY;
    }

    targetEyeOffsetY = clamp(targetEyeOffsetY, -1.1, 0.2);
    const eyeRate =
      targetEyeOffsetY > clearance.eyeOffsetY
        ? FP_HAZARD_EYE_GUARD_RATE
        : targetEyeOffsetY === 0
          ? FP_HAZARD_EYE_RELEASE_RATE
          : FP_HAZARD_EYE_TRACK_RATE;
    const eyeAlpha = dt > 0 ? 1 - Math.exp(-eyeRate * dt) : 1;
    clearance.eyeOffsetY += (targetEyeOffsetY - clearance.eyeOffsetY) * eyeAlpha;
    if (Math.abs(targetEyeOffsetY - clearance.eyeOffsetY) < 1e-4) {
      clearance.eyeOffsetY = targetEyeOffsetY;
    }
    this.cameraRig.setFirstPersonHazardEyeOffset?.(clearance.eyeOffsetY);

    // 2. Minimum horizontal torso clearance & swept rear corridor wall guard
    let targetRearCompZ = 0;
    if (chestWorld && this.playerController) {
      const bodyFwdX = -Math.sin(this._fpBodyYaw);
      const bodyFwdZ = -Math.cos(this._fpBodyYaw);
      const torsoClearance =
        (eyePos.x - chestWorld.x) * bodyFwdX +
        (eyePos.z - chestWorld.z) * bodyFwdZ;
      const neededExtraZ = clamp(
        FP_HAZARD_MIN_TORSO_CLEARANCE - torsoClearance,
        0,
        FP_HAZARD_MAX_EXTRA_REAR_Z
      );

      if (neededExtraZ > 1e-4) {
        const playerPos = this.playerController.getPosition();
        const maxRearDist = FP_EMBODIED_BODY_REAR_OFFSET + neededExtraZ;
        const targetBackX = playerPos.x - bodyFwdX * maxRearDist;
        const targetBackZ = playerPos.z - bodyFwdZ * maxRearDist;
        const clearFrac =
          typeof this.cameraRig._sweepClearFraction === 'function'
            ? this.cameraRig._sweepClearFraction(
                playerPos.x,
                playerPos.z,
                targetBackX,
                targetBackZ,
                FP_HAZARD_REAR_WALL_RADIUS
              )
            : 1;
        targetRearCompZ = clamp(
          maxRearDist * clearFrac - FP_EMBODIED_BODY_REAR_OFFSET,
          0,
          FP_HAZARD_MAX_EXTRA_REAR_Z
        );
      }
    }

    const rearAlpha = dt > 0 ? 1 - Math.exp(-FP_HAZARD_EYE_GUARD_RATE * dt) : 1;
    clearance.rearCompZ += (targetRearCompZ - clearance.rearCompZ) * rearAlpha;
    if (Math.abs(targetRearCompZ - clearance.rearCompZ) < 1e-4) {
      clearance.rearCompZ = targetRearCompZ;
    }
  }

  _setMeshListVisible(meshes, visible) {
    if (!Array.isArray(meshes)) return;
    const next = Boolean(visible);
    for (let i = 0; i < meshes.length; i += 1) {
      const m = meshes[i];
      if (m && m.visible !== next) {
        m.visible = next;
      }
    }
  }

  _applyPlayerPresentationState(flags) {
    const playerGroup = this.mazeController?.playerGroup;
    const rig = playerGroup?.userData?.rig || null;
    if (!playerGroup || !rig) return;

    const shouldBeVisible = !flags.hidingDuringTpHandoff && !flags.hidePlayerMesh;
    if (playerGroup.visible !== shouldBeVisible) {
      playerGroup.visible = shouldBeVisible;
    }

    const nextMode = flags.effectiveTp
      ? PLAYER_PRESENTATION_MODES.FULL
      : flags.useInteractionArms
        ? PLAYER_PRESENTATION_MODES.FP_INTERACTION_ARMS
        : PLAYER_PRESENTATION_MODES.FP_EMBODIED;

    if (nextMode !== this._playerPresentationMode) {
      this._playerPresentationMode = nextMode;
      if (nextMode === PLAYER_PRESENTATION_MODES.FULL) {
        this._fpHeadSeparatedVisible = true;
        this._setMeshListVisible(rig.allMeshes, true);
      } else if (nextMode === PLAYER_PRESENTATION_MODES.FP_INTERACTION_ARMS) {
        this._fpHeadSeparatedVisible = false;
        this._setMeshListVisible(rig.torsoMeshes, false);
        this._setMeshListVisible(rig.lowerBodyMeshes, false);
        this._setMeshListVisible(rig.headAndNeckMeshes, false);
        this._setMeshListVisible(rig.rearBackpackMeshes, false);
        this._setMeshListVisible(rig.leftArmMeshes, true);
        this._setMeshListVisible(rig.rightArmMeshes, true);
      } else {
        this._setMeshListVisible(rig.torsoMeshes, true);
        this._setMeshListVisible(rig.lowerBodyMeshes, true);
        this._setMeshListVisible(rig.rearBackpackMeshes, false);
      }
    }

    if (rig.presentationPivot?.position) {
      rig.presentationPivot.position.z =
        nextMode === PLAYER_PRESENTATION_MODES.FP_EMBODIED
          ? FP_EMBODIED_BODY_REAR_OFFSET + this._fpHazardClearance.rearCompZ
          : 0;
    }

    if (nextMode === PLAYER_PRESENTATION_MODES.FP_EMBODIED) {
      const showSeparatedHead = this._shouldShowFirstPersonSeparatedHead();
      this._setMeshListVisible(rig.headAndNeckMeshes, showSeparatedHead);
      this._setMeshListVisible(rig.rearBackpackMeshes, false);
    } else if (nextMode === PLAYER_PRESENTATION_MODES.FULL) {
      this._setMeshListVisible(rig.headAndNeckMeshes, true);
      this._setMeshListVisible(rig.rearBackpackMeshes, true);
    } else {
      this._setMeshListVisible(rig.torsoMeshes, false);
      this._setMeshListVisible(rig.lowerBodyMeshes, false);
      this._setMeshListVisible(rig.headAndNeckMeshes, false);
      this._setMeshListVisible(rig.rearBackpackMeshes, false);
    }
  }

  _syncWeaponPresentationVisibility(flags) {
    const fpWeaponRig = this.mazeController?.fpWeaponRig;
    const rig = this.mazeController?.playerGroup?.userData?.rig || null;
    const isWeaponOut = this._equippedSlot === WEAPON_SLOTS.FLARE_GUN;
    const weaponAllowed = this._getWeaponBlockReason() === null;

    const showFpRig = Boolean(
      !flags.hidingDuringTpHandoff &&
        !flags.hidePlayerMesh &&
        !flags.useInteractionArms &&
        flags.isSettledFp &&
        isWeaponOut &&
        weaponAllowed
    );
    const showTpWeapon = Boolean(
      !flags.hidingDuringTpHandoff &&
        !flags.hidePlayerMesh &&
        !showFpRig &&
        flags.effectiveTp &&
        isWeaponOut &&
        weaponAllowed
    );
    const hideWorldArms = Boolean(
      !flags.hidingDuringTpHandoff &&
        !flags.hidePlayerMesh &&
        !flags.effectiveTp &&
        !flags.useInteractionArms &&
        showFpRig
    );

    if (fpWeaponRig && !fpWeaponRig.isDisposed) {
      fpWeaponRig.setVisible(showFpRig);
    }

    if (rig?.rightWeaponSocket && this._tpWeaponSocketVisible !== showTpWeapon) {
      this._tpWeaponSocketVisible = showTpWeapon;
      rig.rightWeaponSocket.visible = showTpWeapon;
    }

    if (rig) {
      const worldArmsVisible = flags.useInteractionArms ? true : !hideWorldArms;
      if (
        this._fpWorldArmsHidden !== hideWorldArms ||
        flags.effectiveTp ||
        flags.useInteractionArms
      ) {
        this._fpWorldArmsHidden = hideWorldArms;
        this._setMeshListVisible(rig.leftArmMeshes, worldArmsVisible);
        this._setMeshListVisible(rig.rightArmMeshes, worldArmsVisible);
      }
    }

    return { showFpRig, showTpWeapon };
  }

  _syncFlashlightRig(flags) {
    const controller = this.mazeController;
    if (!controller || !this.camera || !this.cameraRig) return;

    const { spotlight, spotlightTarget, flashlightRig } = controller;
    if (!spotlight || !spotlightTarget || !flashlightRig) return;

    // Flashlight toggle UI is not active on Android yet; keep light disabled while keeping parenting consistent
    if (spotlight.visible !== false) {
      spotlight.visible = false;
    }

    if (flags.isSettledFp) {
      if (this._flashlightParentMode !== 'fp') {
        this.camera.add(spotlight);
        this.camera.add(spotlightTarget);
        spotlight.position.set(0, -0.05, 0);
        spotlightTarget.position.set(0, -0.05, -12);
        this._flashlightParentMode = 'fp';
      }
    } else {
      if (this._flashlightParentMode !== 'tp') {
        flashlightRig.add(spotlight);
        flashlightRig.add(spotlightTarget);
        spotlight.position.set(0, 0, 0);
        spotlightTarget.position.set(0, 0, -12);
        this._flashlightParentMode = 'tp';
      }
      const playerPos = this.playerController?.getPosition();
      if (playerPos) {
        flashlightRig.position.set(playerPos.x, playerPos.y + 1.35, playerPos.z);
      }
      flashlightRig.rotation.set(
        this.cameraRig.getCameraLookPitch(),
        this.cameraRig.getCameraLookYaw(),
        0,
        'YXZ'
      );
    }
  }

  _syncCameraFov(forceProjectionUpdate = false) {
    if (!this.camera) return;
    const baseAdaptiveFov = computeAdaptiveFov(this._baseFov, this._aspect);
    const flags = this._resolvePresentationFlags();
    const adsMaxReduction = this._renderConfig.reducedMotion
      ? FLARE_ADS_REDUCED_MOTION_FOV_DEG
      : FLARE_ADS_FOV_REDUCTION_DEG;
    const weaponAllowed = this._getWeaponBlockReason() === null;
    const adsZoom =
      flags.isSettledFp &&
      weaponAllowed &&
      this._equippedSlot === WEAPON_SLOTS.FLARE_GUN
        ? adsMaxReduction * this._weaponAimWeight
        : 0;
    const nextFov = Math.max(30, baseAdaptiveFov - adsZoom);

    if (
      forceProjectionUpdate ||
      Math.abs(this.camera.fov - nextFov) > 1e-4
    ) {
      this.camera.fov = nextFov;
      this.camera.updateProjectionMatrix();
    }
  }

  _applyPresentationAndWeaponSync(dt, moveResult) {
    if (!this.mazeController || !this.cameraRig) return;

    this._stepCameraVisibilityHandoff(dt);
    const flags = this._resolvePresentationFlags();
    this._stepFirstPersonBodyFollow(dt, moveResult, flags.effectiveTp);

    const lookYaw = this.cameraRig.getCameraLookYaw();
    const lookPitch = this.cameraRig.getCameraLookPitch();
    const transitionProgress = this._getCurrentTransitionProgress();
    const reloadProgress =
      this._isReloading && this._reloadDuration > 0
        ? clamp(this._reloadElapsed / this._reloadDuration, 0, 1)
        : 0;

    // Update articulated player body animation before measuring world chest/head clearance
    const animMotion = this._animatorMotionScratch;
    animMotion.moved = Boolean(moveResult?.moved);
    animMotion.actualSpeed = Number.isFinite(moveResult?.actualSpeed)
      ? moveResult.actualSpeed
      : 0;
    animMotion.isSprinting = Boolean(moveResult?.isSprinting);
    animMotion.fpEmbodiedActive = !flags.effectiveTp;
    animMotion.fpLeanScale = 0.35;
    animMotion.fpLookYawTwistFactor = 0.3;
    animMotion.fpLookYawDelta = !flags.effectiveTp
      ? normalizeAngle(lookYaw - this._fpBodyYaw)
      : 0;
    animMotion.crouchWeight = this._resolveEffectiveCrouchWeight();
    animMotion.interactionArmWeight = this._resolveEffectiveInteractionArmWeight();
    const weaponAllowed = this._getWeaponBlockReason() === null;
    const preliminaryShowFpRig = Boolean(
      !flags.hidingDuringTpHandoff &&
        !flags.hidePlayerMesh &&
        !flags.useInteractionArms &&
        flags.isSettledFp &&
        this._equippedSlot === WEAPON_SLOTS.FLARE_GUN &&
        weaponAllowed
    );
    const preliminaryShowTpWeapon = Boolean(
      !flags.hidingDuringTpHandoff &&
        !flags.hidePlayerMesh &&
        !preliminaryShowFpRig &&
        flags.effectiveTp &&
        this._equippedSlot === WEAPON_SLOTS.FLARE_GUN &&
        weaponAllowed
    );
    animMotion.tpWeaponActive = preliminaryShowTpWeapon;
    animMotion.weaponState = this._weaponState;
    animMotion.weaponTransitionProgress = transitionProgress;
    animMotion.weaponAimWeight = this._weaponAimWeight;
    animMotion.weaponRecoilWeight = this._weaponRecoilWeight;
    animMotion.weaponLookPitch = lookPitch;
    animMotion.chamberLoaded = this._chamberLoaded;
    animMotion.weaponReloading = this._isReloading;
    animMotion.weaponReloadProgress = reloadProgress;

    this.mazeController.updatePlayerAnimation(dt, animMotion);
    this._stepFirstPersonHazardClearance(dt, flags);
    this._applyPlayerPresentationState(flags);
    const { showFpRig } = this._syncWeaponPresentationVisibility(flags);
    this._syncFlashlightRig(flags);

    // Update camera-space foreground weapon rig pose
    const fpWeaponRig = this.mazeController.fpWeaponRig;
    if (fpWeaponRig && !fpWeaponRig.isDisposed && showFpRig) {
      const payload = this._fpWeaponPayloadScratch;
      payload.weaponState = this._weaponState;
      payload.transitionProgress = transitionProgress;
      payload.aimWeight = this._weaponAimWeight;
      payload.recoilWeight = this._weaponRecoilWeight;
      payload.chamberLoaded = this._chamberLoaded;
      payload.actualSpeed = animMotion.actualSpeed;
      payload.isSprinting = animMotion.isSprinting;
      payload.stridePhase = this.mazeController.playerAnimator?.stridePhase || 0;
      payload.cameraYaw = lookYaw;
      payload.cameraPitch = lookPitch;
      payload.isReloading = this._isReloading;
      payload.reloadProgress = reloadProgress;
      payload.reducedMotion = this._renderConfig.reducedMotion;
      fpWeaponRig.update(dt, payload);
    }
  }

  _publishStaminaHud(force = false) {
    if (this.isDisposed || !this._onStaminaChange || !this.playerController) {
      return;
    }
    const snap = buildStaminaHudSnapshot(
      this.playerController,
      this.playerController.maxStamina,
      this._staminaHudScratch
    );
    const nowMs = nowMilliseconds();
    if (
      force ||
      shouldPublishStaminaHudSnapshot(
        this._lastPublishedStamina,
        snap,
        nowMs,
        this._lastStaminaPublishMs
      )
    ) {
      const copy = { ...snap };
      this._lastPublishedStamina = copy;
      this._lastStaminaPublishMs = nowMs;
      try {
        this._onStaminaChange(copy);
      } catch {
        // Isolate HUD listener errors from frame loop.
      }
    }
  }

  // =========================================================================
  // Frame Loop, Lifecycle, Resize, Config Updates & Disposal
  // =========================================================================

  _scheduleNextFrame() {
    if (
      this.isDisposed ||
      !this._running ||
      this._paused ||
      this._rafId !== null
    ) {
      return;
    }
    if (typeof requestAnimationFrame === 'function') {
      this._rafId = requestAnimationFrame(this._handleAnimationFrame);
    }
  }

  _handleAnimationFrame = (timestampMs) => {
    this._rafId = null;
    if (this.isDisposed || !this._running || this._paused) return;

    if (this.rendererAdapter?.isContextLost?.()) {
      this.rendererAdapter.dispatchContextLost?.();
      this.pause();
      if (this._onContextLost) {
        this._onContextLost();
      }
      return;
    }

    const nowMs =
      typeof timestampMs === 'number' && Number.isFinite(timestampMs)
        ? timestampMs
        : nowMilliseconds();
    const rawDt =
      this._lastFrameTimeMs !== null ? (nowMs - this._lastFrameTimeMs) / 1000 : 0;
    this._lastFrameTimeMs = nowMs;
    const dt =
      rawDt > 0 ? Math.min(rawDt, FRAME_LOOP_DEFAULTS.maxDeltaSec) : 0;
    this._elapsedSec += dt;

    try {
      this._stepSimulation(dt);
      this._renderFrame();
    } catch (error) {
      this.pause();
      if (this._onError) {
        this._onError(error instanceof Error ? error : new Error(String(error)));
      }
      return;
    }

    this._scheduleNextFrame();
  };

  _stepSimulation(dt) {
    if (!this._initialized) return;

    // 0. Flush any queued camera perspective toggle once transitions/locks finish
    this._flushQueuedCameraMode();

    // 1. Advance weapon state machine (draw, holster, reload, cooldown, recoil, ADS)
    this._stepWeaponState(dt);

    // 2. Step movement via camera-relative horizontal basis (respecting special state movement locks)
    const input = this._readEffectiveMovementInput();
    const basis = this.cameraRig.getMovementBasis(this._movementBasisScratch);
    const moveResult = this.playerController.update(dt, input, basis, {
      movementLocked: this._isMovementLocked(),
    });

    // 3. Synchronize player anchor, embodied presentation, hazard clearance, & camera rig
    this._syncPlayerAnchorToCameraRig();
    this._applyPresentationAndWeaponSync(dt, moveResult);
    this.cameraRig.update(dt);

    // 4. Update FOV for ADS zoom without mutating base FOV
    this._syncCameraFov(false);

    // 5. Step environment, lighting & flare projectiles
    this.mazeController.update(dt, this._elapsedSec, {
      paused: false,
      reducedMotion: this._renderConfig.reducedMotion,
      highContrast: this._renderConfig.highContrast,
      qualityPreset: this._renderConfig.presetId,
      playerPosition: moveResult?.position,
      cameraPosition: this.camera.position,
    });

    // 6. Publish throttled HUD & special camera state snapshots
    this._publishStaminaHud(false);
    this._publishWeaponHud(false);
    this._publishSpecialCameraState(false);
  }

  _renderFrame() {
    if (this.isDisposed || !this.renderer || !this.scene || !this.camera) {
      return;
    }
    this.renderer.render(this.scene, this.camera);
    this.rendererAdapter?.presentFrame?.();

    if (!this._firstFrameReported) {
      this._firstFrameReported = true;
      if (this._onFirstFrame) {
        try {
          this._onFirstFrame();
        } catch {
          // Ignore callback errors.
        }
      }
    }
  }

  start() {
    if (this.isDisposed || !this._initialized) return false;
    this._paused = false;
    if (!this._running) {
      this._running = true;
      this._lastFrameTimeMs = null;
      this._scheduleNextFrame();
    }
    return true;
  }

  pause() {
    if (this.isDisposed) return;
    if (this._paused && !this._running && this._rafId === null) {
      return;
    }
    this._paused = true;
    this._running = false;
    this._lastFrameTimeMs = null;
    if (this._rafId !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(this._rafId);
      this._rafId = null;
    }
    if (this._hazardInteraction?.active) {
      this.clearHazardInteractionState();
    }
    this.setWeaponAiming(false);
    this.resetMovementInput();
  }

  resume() {
    if (this.isDisposed || !this._initialized) return;
    if (this._running && !this._paused) return;
    this._paused = false;
    this._running = true;
    this._lastFrameTimeMs = null;
    this._scheduleNextFrame();
  }

  resize(width, height) {
    if (this.isDisposed || !this.rendererAdapter || !this.camera) return;
    const metrics = this.rendererAdapter.syncSize(
      width,
      height,
      this._renderConfig.pixelRatioCap
    );
    if (Number.isFinite(metrics?.aspect) && metrics.aspect > 0) {
      this._aspect = metrics.aspect;
      this.camera.aspect = this._aspect;
      this._syncCameraFov(true);
    }
    if (this._paused && this._initialized && !this.isDisposed) {
      this._renderFrame();
    }
  }

  updateConfig(partial = {}) {
    if (this.isDisposed || !partial || typeof partial !== 'object') return;

    this._renderConfigInput = {
      ...this._renderConfigInput,
      ...partial,
    };
    const nextConfig = resolveRenderConfig(this._renderConfigInput);
    const prevPreset = this._renderConfig.presetId;
    this._renderConfig = nextConfig;
    this._baseFov = nextConfig.camera.fov;

    if (this.cameraRig && !this.cameraRig.isDisposed) {
      this.cameraRig.updateSettings({
        touchLookSensitivity: nextConfig.cameraRig.touchLookSensitivity,
        invertY: nextConfig.cameraRig.invertY,
        reducedMotion: nextConfig.reducedMotion,
        thirdPersonMode: nextConfig.cameraRig.thirdPersonMode,
        ...(partial.cameraDistancePreset !== undefined
          ? { distancePreset: nextConfig.cameraRig.distancePreset }
          : {}),
      });
      if (partial.cameraMode !== undefined || partial.mode !== undefined) {
        if (nextConfig.cameraRig.mode !== this.getCameraMode()) {
          this.setCameraMode(nextConfig.cameraRig.mode, {
            immediate: !this._firstFrameReported || this._paused,
          });
        } else if (this._queuedCameraMode !== null) {
          this._queuedCameraMode = null;
          this._publishSpecialCameraState(true);
        }
      }
    }

    if (this.mazeController) {
      this.mazeController.applyConfig(nextConfig, { renderer: this.renderer });
    }

    if (this.rendererAdapter && prevPreset !== nextConfig.presetId) {
      const currentMetrics = this.rendererAdapter.getMetrics();
      this.rendererAdapter.syncSize(
        currentMetrics?.logicalWidth,
        currentMetrics?.logicalHeight,
        nextConfig.pixelRatioCap
      );
    }

    this._syncCameraFov(true);

    if (this._paused && this._initialized && !this.isDisposed) {
      this._renderFrame();
    }
  }

  dispose() {
    if (this.isDisposed) return false;
    this.isDisposed = true;
    this._running = false;
    this._paused = true;
    this._initialized = false;
    this._initializing = false;

    if (this._rafId !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(this._rafId);
      this._rafId = null;
    }

    this.resetMovementInput();

    // Detach camera-mounted weapon rig & flashlight nodes before mazeController.dispose()
    if (this.camera) {
      const fpWeaponRig = this.mazeController?.fpWeaponRig;
      if (fpWeaponRig?.root && fpWeaponRig.root.parent === this.camera) {
        this.camera.remove(fpWeaponRig.root);
      }
      const spotlight = this.mazeController?.spotlight;
      if (spotlight && spotlight.parent === this.camera) {
        this.camera.remove(spotlight);
      }
      const spotlightTarget = this.mazeController?.spotlightTarget;
      if (spotlightTarget && spotlightTarget.parent === this.camera) {
        this.camera.remove(spotlightTarget);
      }
      if (this.camera.parent) {
        this.camera.parent.remove(this.camera);
      }
      this.camera.clear?.();
    }

    try {
      this.cameraRig?.dispose?.();
    } catch {
      // Ignore teardown errors.
    }
    this.cameraRig = null;

    try {
      this.playerController?.dispose?.();
    } catch {
      // Ignore teardown errors.
    }
    this.playerController = null;

    try {
      this.mazeController?.dispose?.();
    } catch {
      // Ignore teardown errors.
    }
    this.mazeController = null;

    try {
      this.scene?.clear?.();
    } catch {
      // Ignore scene clear errors.
    }
    this.scene = null;
    this.camera = null;

    try {
      this.rendererAdapter?.dispose?.();
    } catch {
      // Ignore renderer teardown errors.
    }
    this.rendererAdapter = null;
    this.renderer = null;

    releaseSharedPools(this._sharedPoolOwnerToken);

    this._movementInputSourceRef = null;
    this._hidingInteraction = null;
    this._hazardInteraction = null;
    this._arrivalInteraction = null;
    this._stealthState = null;
    this._queuedCameraMode = null;
    this._lastPublishedSpecialState = null;
    this._onStaminaChange = null;
    this._onWeaponStateChange = null;
    this._onWeaponFeedback = null;
    this._onSpecialCameraStateChange = null;
    this._onCameraModeChange = null;
    this._onFirstFrame = null;
    this._onContextLost = null;
    this._onError = null;
    return true;
  }
}

export default NativeSceneSession;
