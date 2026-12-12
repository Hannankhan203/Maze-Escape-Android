import * as THREE from 'three';
import { CELL_TYPES } from '../generation/mazeConfig';
import { CELL_SIZE } from '../world/worldCoords';
import {
  CAMERA_MODES,
  CAMERA_RIG_DEFAULTS,
  DEFAULT_THIRD_PERSON_CAMERA_DISTANCE,
  THIRD_PERSON_CAMERA_DISTANCES,
  THIRD_PERSON_CAMERA_MODES,
  normalizeCameraMode,
  normalizeThirdPersonCameraMode,
} from './renderConfig';

export {
  CAMERA_MODES,
  THIRD_PERSON_CAMERA_DISTANCES,
  THIRD_PERSON_CAMERA_MODES,
};

/**
 * Native Three.js dual-mode camera rig (third-person + first-person) for
 * THE ABYSS Android.
 *
 * Supports:
 * - Third-person `free-look` (GTA-style independent orbit around player) and
 *   `character-follow` (over-the-shoulder follow behind player facing).
 * - First-person (`first-person`) analytical eye positioning (1.65m eye
 *   height, 0.095m forward offset along look yaw, YXZ Euler order, ±81.82 deg
 *   pitch clamp, XZ lockstep tracking, bounded vertical smoothing).
 * - Smooth 0.35s cubic smoothstep + quaternion slerp transitions between modes.
 * - Coordinates: +X East, +Z South, +Y Up; yaw 0 faces -Z.
 * - Tracks moving player position via `setPlayerPosition` / `setPlayerAnchor`.
 * - Provides zero-allocation camera-relative horizontal movement basis vectors
 *   via `getCameraForwardVector`, `getCameraRightVector`, and `getMovementBasis`.
 * - Prevents maze wall penetration in third-person via O(steps) grid
 *   circle-vs-AABB swept collision plus floor/ceiling ray-plane clamping.
 * - Zero per-frame heap allocations inside `update()` and movement basis queries.
 * - Deterministic, idempotent disposal.
 */

const TWO_PI = Math.PI * 2;
const WALL_SWEEP_BINARY_SEARCH_STEPS = 6;
const WALL_SWEEP_PULLBACK_EPSILON = 0.004;
const DISTANCE_PRESET_ORDER = Object.freeze(['close', 'medium', 'far']);

function clamp(value, min, max) {
  return value < min ? min : value > max ? max : value;
}

function normalizeAngle(angle) {
  if (!Number.isFinite(angle)) return 0;
  let a = (angle + Math.PI) % TWO_PI;
  if (a < 0) a += TWO_PI;
  return a - Math.PI;
}

export function resolveThirdPersonDistancePreset(preset) {
  if (
    typeof preset === 'string' &&
    Object.prototype.hasOwnProperty.call(THIRD_PERSON_CAMERA_DISTANCES, preset)
  ) {
    return preset;
  }
  return DEFAULT_THIRD_PERSON_CAMERA_DISTANCE;
}

export class CameraRig {
  constructor(camera, options = {}) {
    if (!camera) {
      throw new Error('CameraRig requires a valid THREE.PerspectiveCamera.');
    }

    this.camera = camera;
    this.camera.rotation.order = 'YXZ';

    const mode = normalizeCameraMode(
      options.mode ?? options.cameraMode,
      CAMERA_RIG_DEFAULTS.mode
    );
    const thirdPersonMode = normalizeThirdPersonCameraMode(
      options.thirdPersonMode ?? options.thirdPersonCameraMode,
      CAMERA_RIG_DEFAULTS.thirdPersonMode
    );
    const distancePreset = resolveThirdPersonDistancePreset(
      options.distancePreset ??
        options.cameraDistancePreset ??
        CAMERA_RIG_DEFAULTS.distancePreset
    );
    const presetDistance = THIRD_PERSON_CAMERA_DISTANCES[distancePreset];
    const followDistance =
      Number.isFinite(options.followDistance) && options.followDistance > 0
        ? options.followDistance
        : presetDistance;

    const minPitch = Number.isFinite(options.minPitch)
      ? options.minPitch
      : CAMERA_RIG_DEFAULTS.minPitch;
    const maxPitch = Number.isFinite(options.maxPitch)
      ? options.maxPitch
      : CAMERA_RIG_DEFAULTS.maxPitch;
    const fpMinPitch = Number.isFinite(options.firstPersonMinPitch)
      ? options.firstPersonMinPitch
      : CAMERA_RIG_DEFAULTS.firstPersonMinPitch;
    const fpMaxPitch = Number.isFinite(options.firstPersonMaxPitch)
      ? options.firstPersonMaxPitch
      : CAMERA_RIG_DEFAULTS.firstPersonMaxPitch;

    this.config = {
      mode,
      thirdPersonMode,
      distancePreset,
      followDistance,
      followHeight: Number.isFinite(options.followHeight)
        ? Math.max(0.8, options.followHeight)
        : CAMERA_RIG_DEFAULTS.followHeight,
      shoulderOffset: Number.isFinite(options.shoulderOffset)
        ? options.shoulderOffset
        : CAMERA_RIG_DEFAULTS.shoulderOffset,
      lookAheadDistance: Number.isFinite(options.lookAheadDistance)
        ? Math.max(1.0, options.lookAheadDistance)
        : CAMERA_RIG_DEFAULTS.lookAheadDistance,
      minOrbitDistance: Number.isFinite(options.minOrbitDistance)
        ? Math.max(0.3, options.minOrbitDistance)
        : CAMERA_RIG_DEFAULTS.minOrbitDistance,
      targetHeight: Number.isFinite(options.targetHeight)
        ? options.targetHeight
        : CAMERA_RIG_DEFAULTS.targetHeight,
      eyeHeight: Number.isFinite(options.eyeHeight)
        ? Math.max(0.4, options.eyeHeight)
        : CAMERA_RIG_DEFAULTS.eyeHeight,
      firstPersonForwardOffset: Number.isFinite(
        options.firstPersonForwardOffset
      )
        ? options.firstPersonForwardOffset
        : CAMERA_RIG_DEFAULTS.firstPersonForwardOffset,
      firstPersonSettleDuration:
        Number.isFinite(options.firstPersonSettleDuration) &&
        options.firstPersonSettleDuration >= 0
          ? options.firstPersonSettleDuration
          : CAMERA_RIG_DEFAULTS.firstPersonSettleDuration,
      firstPersonVerticalSmoothing:
        Number.isFinite(options.firstPersonVerticalSmoothing) &&
        options.firstPersonVerticalSmoothing >= 0
          ? options.firstPersonVerticalSmoothing
          : CAMERA_RIG_DEFAULTS.firstPersonVerticalSmoothing,
      firstPersonMaxVerticalLag:
        Number.isFinite(options.firstPersonMaxVerticalLag) &&
        options.firstPersonMaxVerticalLag >= 0
          ? options.firstPersonMaxVerticalLag
          : CAMERA_RIG_DEFAULTS.firstPersonMaxVerticalLag,
      modeTransitionDuration:
        Number.isFinite(options.modeTransitionDuration) &&
        options.modeTransitionDuration >= 0
          ? options.modeTransitionDuration
          : CAMERA_RIG_DEFAULTS.modeTransitionDuration,
      firstPersonMinPitch: Math.min(fpMinPitch, fpMaxPitch),
      firstPersonMaxPitch: Math.max(fpMinPitch, fpMaxPitch),
      minPitch: Math.min(minPitch, maxPitch),
      maxPitch: Math.max(minPitch, maxPitch),
      positionSmoothing: Number.isFinite(options.positionSmoothing)
        ? Math.max(0, options.positionSmoothing)
        : CAMERA_RIG_DEFAULTS.positionSmoothing,
      rotationSmoothing: Number.isFinite(options.rotationSmoothing)
        ? Math.max(0, options.rotationSmoothing)
        : CAMERA_RIG_DEFAULTS.rotationSmoothing,
      distanceShrinkRate: Number.isFinite(options.distanceShrinkRate)
        ? Math.max(1, options.distanceShrinkRate)
        : CAMERA_RIG_DEFAULTS.distanceShrinkRate,
      distanceExpandRate: Number.isFinite(options.distanceExpandRate)
        ? Math.max(1, options.distanceExpandRate)
        : CAMERA_RIG_DEFAULTS.distanceExpandRate,
      cameraCollisionRadius: Number.isFinite(options.cameraCollisionRadius)
        ? clamp(options.cameraCollisionRadius, 0.15, 0.8)
        : CAMERA_RIG_DEFAULTS.cameraCollisionRadius,
      minFloorY: Number.isFinite(options.minFloorY)
        ? Math.max(0.12, options.minFloorY)
        : CAMERA_RIG_DEFAULTS.minFloorY,
      maxCameraHeight: Number.isFinite(options.maxCameraHeight)
        ? Math.max(1.2, options.maxCameraHeight)
        : CAMERA_RIG_DEFAULTS.maxCameraHeight,
      touchLookSensitivity: Number.isFinite(options.touchLookSensitivity)
        ? clamp(
            options.touchLookSensitivity,
            CAMERA_RIG_DEFAULTS.minTouchLookSensitivity,
            CAMERA_RIG_DEFAULTS.maxTouchLookSensitivity
          )
        : CAMERA_RIG_DEFAULTS.defaultTouchLookSensitivity,
      invertY: Boolean(options.invertY ?? CAMERA_RIG_DEFAULTS.invertY),
      reducedMotion: Boolean(options.reducedMotion),
    };

    this._mode = mode;
    this._thirdPersonMode = thirdPersonMode;
    this._maze = null;
    this._mazeRows = 0;
    this._mazeCols = 0;
    this._mazeOriginX = 0;
    this._mazeOriginZ = 0;
    this.setMaze(options.maze ?? null);

    this._playerPos = new THREE.Vector3(0, 0, 0);
    this._playerYaw = 0;
    if (options.playerPosition) {
      this.setPlayerAnchor(
        options.playerPosition.x,
        options.playerPosition.y,
        options.playerPosition.z,
        options.playerYaw ?? 0
      );
    } else if (Number.isFinite(options.playerYaw)) {
      this._playerYaw = normalizeAngle(options.playerYaw);
    }

    this._orbitYaw = Number.isFinite(options.initialOrbitYaw)
      ? normalizeAngle(options.initialOrbitYaw)
      : 0;
    this._orbitPitch = Number.isFinite(options.initialOrbitPitch)
      ? clamp(options.initialOrbitPitch, this.config.minPitch, this.config.maxPitch)
      : -0.11;
    this._followYaw = Number.isFinite(options.initialFollowYaw)
      ? normalizeAngle(options.initialFollowYaw)
      : this._playerYaw;
    this._followPitch = Number.isFinite(options.initialFollowPitch)
      ? clamp(options.initialFollowPitch, this.config.minPitch, this.config.maxPitch)
      : -0.08;

    const defaultFpYaw =
      this._thirdPersonMode === THIRD_PERSON_CAMERA_MODES.FREE_LOOK
        ? this._orbitYaw
        : this._followYaw;
    const defaultFpPitch =
      this._thirdPersonMode === THIRD_PERSON_CAMERA_MODES.FREE_LOOK
        ? this._orbitPitch
        : this._followPitch;
    this._fpYaw = Number.isFinite(options.initialFirstPersonYaw)
      ? normalizeAngle(options.initialFirstPersonYaw)
      : defaultFpYaw;
    this._fpPitch = clamp(
      Number.isFinite(options.initialFirstPersonPitch)
        ? options.initialFirstPersonPitch
        : defaultFpPitch,
      this.config.firstPersonMinPitch,
      this.config.firstPersonMaxPitch
    );

    this._currentFollowDistance = this.config.followDistance;
    this._currentShoulderOffset = this.config.shoulderOffset;
    this._distanceTransitionActive = false;

    // Smooth TP <-> FP transition state (0.35s smoothstep + slerp, interrupt-safe).
    this._transitioning = false;
    this._transitionElapsed = 0;
    this._transitionDuration = this.config.modeTransitionDuration;
    this._transitionFromMode = null;
    this._transitionStartPos = new THREE.Vector3();
    this._transitionStartQuat = new THREE.Quaternion();
    this._fpSettleDuration = this.config.firstPersonSettleDuration;
    this._fpSettleElapsed = this._fpSettleDuration;
    this._fpSettling = false;

    // Pre-allocated scratch math objects (zero per-frame garbage allocations).
    this._targetPos = new THREE.Vector3();
    this._targetLookAt = new THREE.Vector3();
    this._targetEuler = new THREE.Euler(0, 0, 0, 'YXZ');
    this._targetQuat = new THREE.Quaternion();
    this._lookMatrix = new THREE.Matrix4();
    this._up = new THREE.Vector3(0, 1, 0);
    this._safeOffsets = {
      followDistance: this.config.followDistance,
      shoulderOffset: this.config.shoulderOffset,
    };
    this._fpEyeScratch = { x: 0, y: 0, z: 0 };
    this._forwardVecScratch = { x: 0, y: 0, z: -1 };
    this._rightVecScratch = { x: 1, y: 0, z: 0 };
    this._basisScratch = {
      forward: { x: 0, z: -1 },
      right: { x: 1, z: 0 },
      targetYaw: 0,
    };

    this.isDisposed = false;
  }

  /**
   * Binds the canonical maze grid for O(steps) circle-vs-AABB camera wall collision.
   */
  setMaze(maze) {
    if (this.isDisposed) return;

    const grid = maze?.grid;
    if (
      Array.isArray(grid) &&
      grid.length > 0 &&
      Array.isArray(grid[0]) &&
      grid[0].length > 0
    ) {
      this._maze = maze;
      this._mazeRows = grid.length;
      this._mazeCols = grid[0].length;
      this._mazeOriginX = -(this._mazeCols * CELL_SIZE) / 2;
      this._mazeOriginZ = -(this._mazeRows * CELL_SIZE) / 2;
    } else {
      this._maze = null;
      this._mazeRows = 0;
      this._mazeCols = 0;
      this._mazeOriginX = 0;
      this._mazeOriginZ = 0;
    }
  }

  /**
   * Records the player's current world position and optional facing yaw for
   * follow/orbit targeting. Read-only: CameraRig never mutates playerGroup.
   */
  setPlayerAnchor(x, y, z, yaw = this._playerYaw) {
    if (this.isDisposed) return;
    if (Number.isFinite(x)) this._playerPos.x = x;
    if (Number.isFinite(y)) this._playerPos.y = y;
    if (Number.isFinite(z)) this._playerPos.z = z;
    if (Number.isFinite(yaw)) this._playerYaw = normalizeAngle(yaw);
  }

  /**
   * Updates the tracked player world position from either `(vector3Like, yaw)`
   * or `(x, y, z, yaw)` with zero allocations.
   */
  setPlayerPosition(xOrPos, yOrYaw = undefined, z = undefined, yaw = undefined) {
    if (this.isDisposed) return;
    if (xOrPos && typeof xOrPos === 'object') {
      if (Number.isFinite(xOrPos.x)) this._playerPos.x = xOrPos.x;
      if (Number.isFinite(xOrPos.y)) this._playerPos.y = xOrPos.y;
      if (Number.isFinite(xOrPos.z)) this._playerPos.z = xOrPos.z;
      if (Number.isFinite(yOrYaw)) {
        this._playerYaw = normalizeAngle(yOrYaw);
      }
      return;
    }
    this.setPlayerAnchor(xOrPos, yOrYaw, z, yaw ?? this._playerYaw);
  }

  /**
   * Updates live control preferences (touch sensitivity, invertY, reducedMotion,
   * camera mode, thirdPersonMode, distancePreset) without resetting active
   * camera angles.
   */
  updateSettings(partial = {}) {
    if (this.isDisposed || !partial || typeof partial !== 'object') return;

    if (Number.isFinite(partial.touchLookSensitivity)) {
      this.config.touchLookSensitivity = clamp(
        partial.touchLookSensitivity,
        CAMERA_RIG_DEFAULTS.minTouchLookSensitivity,
        CAMERA_RIG_DEFAULTS.maxTouchLookSensitivity
      );
    }
    if (typeof partial.invertY === 'boolean') {
      this.config.invertY = partial.invertY;
    }
    if (typeof partial.reducedMotion === 'boolean') {
      this.config.reducedMotion = partial.reducedMotion;
    }
    if (
      typeof partial.mode === 'string' ||
      typeof partial.cameraMode === 'string'
    ) {
      this.setMode(partial.mode ?? partial.cameraMode);
    }
    if (typeof partial.distancePreset === 'string') {
      this.setDistancePreset(partial.distancePreset);
    }
    if (
      typeof partial.thirdPersonMode === 'string' ||
      typeof partial.thirdPersonCameraMode === 'string'
    ) {
      this.setThirdPersonMode(
        partial.thirdPersonMode ?? partial.thirdPersonCameraMode
      );
    }
  }

  getMode() {
    return this._mode;
  }

  isFirstPerson() {
    return this._mode === CAMERA_MODES.FIRST_PERSON;
  }

  isThirdPerson() {
    return this._mode === CAMERA_MODES.THIRD_PERSON;
  }

  isTransitioning() {
    return Boolean(!this.isDisposed && this._transitioning);
  }

  isFirstPersonSettling() {
    return Boolean(
      !this.isDisposed &&
        this._mode === CAMERA_MODES.FIRST_PERSON &&
        this._fpSettling
    );
  }

  getTransitionFromMode() {
    if (this.isDisposed || !this._transitioning) {
      return null;
    }
    return this._transitionFromMode;
  }

  getTransitionProgress() {
    if (this.isDisposed || !this._transitioning) {
      return 1;
    }
    if (!Number.isFinite(this._transitionDuration) || this._transitionDuration <= 0) {
      return 1;
    }
    return clamp(this._transitionElapsed / this._transitionDuration, 0, 1);
  }

  getEyeWorldPosition(target = null) {
    if (this.isDisposed || !this._playerPos) {
      return null;
    }
    if (target && typeof target === 'object') {
      return this._computeFirstPersonEyePosition(target);
    }
    return this._computeFirstPersonEyePosition({ x: 0, y: 0, z: 0 });
  }

  setMode(mode, options = {}) {
    if (this.isDisposed) return this._mode;

    const nextMode = normalizeCameraMode(mode, this._mode);
    if (nextMode === this._mode && !options?.immediate) {
      return this._mode;
    }

    const prevMode = this._mode;

    if (
      nextMode === CAMERA_MODES.FIRST_PERSON &&
      prevMode !== CAMERA_MODES.FIRST_PERSON
    ) {
      const srcYaw =
        this._thirdPersonMode === THIRD_PERSON_CAMERA_MODES.FREE_LOOK
          ? this._orbitYaw
          : this._followYaw;
      const srcPitch =
        this._thirdPersonMode === THIRD_PERSON_CAMERA_MODES.FREE_LOOK
          ? this._orbitPitch
          : this._followPitch;
      this._fpYaw = normalizeAngle(srcYaw);
      this._fpPitch = clamp(
        srcPitch,
        this.config.firstPersonMinPitch,
        this.config.firstPersonMaxPitch
      );
    } else if (
      nextMode === CAMERA_MODES.THIRD_PERSON &&
      prevMode !== CAMERA_MODES.THIRD_PERSON
    ) {
      // Preserve current viewing direction into the active third-person angles
      // while retaining the player's thirdPersonMode and distancePreset.
      this._orbitYaw = this._fpYaw;
      this._orbitPitch = clamp(
        this._fpPitch,
        this.config.minPitch,
        this.config.maxPitch
      );
      this._followYaw = this._fpYaw;
      this._followPitch = clamp(
        this._fpPitch,
        this.config.minPitch,
        this.config.maxPitch
      );
    }

    if (options?.immediate) {
      this._mode = nextMode;
      this.config.mode = nextMode;
      this._currentFollowDistance = this.config.followDistance;
      this._currentShoulderOffset = this.config.shoulderOffset;
      this._transitioning = false;
      this._transitionElapsed = 0;
      this._transitionFromMode = null;
      this._fpSettling = false;
      this._fpSettleElapsed = this._fpSettleDuration;
      this.snap();
      return this._mode;
    }

    if (nextMode !== prevMode) {
      if (this.camera && this.camera.position && this.camera.quaternion) {
        this._transitionStartPos.copy(this.camera.position);
        this._transitionStartQuat.copy(this.camera.quaternion);
      } else {
        this._transitionStartPos.copy(this._targetPos);
        this._transitionStartQuat.copy(this._targetQuat);
      }

      this._mode = nextMode;
      this.config.mode = nextMode;
      this._currentFollowDistance = this.config.followDistance;
      this._currentShoulderOffset = this.config.shoulderOffset;
      this._transitioning = true;
      this._transitionElapsed = 0;
      this._transitionFromMode = prevMode;

      if (nextMode === CAMERA_MODES.FIRST_PERSON) {
        this._fpSettling = true;
        this._fpSettleElapsed = 0;
      } else {
        this._fpSettling = false;
        this._fpSettleElapsed = this._fpSettleDuration;
      }
    }

    return this._mode;
  }

  toggleMode(options = {}) {
    if (this.isDisposed) return this._mode;
    const nextMode =
      this._mode === CAMERA_MODES.FIRST_PERSON
        ? CAMERA_MODES.THIRD_PERSON
        : CAMERA_MODES.FIRST_PERSON;
    return this.setMode(nextMode, options);
  }

  getThirdPersonMode() {
    return this._thirdPersonMode;
  }

  isFreeLookActive() {
    return (
      this._mode === CAMERA_MODES.THIRD_PERSON &&
      this._thirdPersonMode === THIRD_PERSON_CAMERA_MODES.FREE_LOOK
    );
  }

  setThirdPersonMode(mode, options = {}) {
    if (this.isDisposed) return this._thirdPersonMode;
    const normalized = normalizeThirdPersonCameraMode(
      mode,
      this._thirdPersonMode
    );
    if (normalized === this._thirdPersonMode && !options?.forceSync) {
      return this._thirdPersonMode;
    }

    const prevMode = this._thirdPersonMode;
    this._thirdPersonMode = normalized;
    this.config.thirdPersonMode = normalized;

    if (prevMode !== normalized) {
      if (
        normalized === THIRD_PERSON_CAMERA_MODES.CHARACTER_FOLLOW &&
        !options?.preserveFollowAngles
      ) {
        const srcYaw =
          this._mode === CAMERA_MODES.FIRST_PERSON
            ? this._fpYaw
            : this._orbitYaw;
        const srcPitch =
          this._mode === CAMERA_MODES.FIRST_PERSON
            ? this._fpPitch
            : this._orbitPitch;
        this._followYaw = Number.isFinite(options?.followYaw)
          ? normalizeAngle(options.followYaw)
          : srcYaw;
        this._followPitch = clamp(
          Number.isFinite(options?.followPitch)
            ? options.followPitch
            : srcPitch,
          this.config.minPitch,
          this.config.maxPitch
        );
      } else if (
        normalized === THIRD_PERSON_CAMERA_MODES.FREE_LOOK &&
        !options?.preserveOrbitAngles
      ) {
        const srcYaw =
          this._mode === CAMERA_MODES.FIRST_PERSON
            ? this._fpYaw
            : this._followYaw;
        const srcPitch =
          this._mode === CAMERA_MODES.FIRST_PERSON
            ? this._fpPitch
            : this._followPitch;
        this._orbitYaw = Number.isFinite(options?.orbitYaw)
          ? normalizeAngle(options.orbitYaw)
          : srcYaw;
        this._orbitPitch = clamp(
          Number.isFinite(options?.orbitPitch)
            ? options.orbitPitch
            : srcPitch,
          this.config.minPitch,
          this.config.maxPitch
        );
      }
    }

    if (options?.immediate && this._mode === CAMERA_MODES.THIRD_PERSON) {
      this.snap();
    }
    return this._thirdPersonMode;
  }

  getCameraDistancePreset() {
    return this.config.distancePreset;
  }

  setDistancePreset(preset, options = {}) {
    if (this.isDisposed) return this.config.distancePreset;
    const normalized = resolveThirdPersonDistancePreset(preset);
    const nextDistance = THIRD_PERSON_CAMERA_DISTANCES[normalized];
    const changed =
      normalized !== this.config.distancePreset ||
      nextDistance !== this.config.followDistance;

    this.config.distancePreset = normalized;
    this.config.followDistance = nextDistance;
    if (options?.immediate) {
      this._currentFollowDistance = nextDistance;
      this._distanceTransitionActive = false;
      if (this._mode === CAMERA_MODES.THIRD_PERSON) {
        this.snap();
      }
    } else if (changed && this._mode === CAMERA_MODES.THIRD_PERSON) {
      this._distanceTransitionActive = true;
    }
    return this.config.distancePreset;
  }

  setCameraDistancePreset(preset, options = {}) {
    return this.setDistancePreset(preset, options);
  }

  cycleCameraDistance(options = {}) {
    if (this.isDisposed) return this.config.distancePreset;
    const idx = DISTANCE_PRESET_ORDER.indexOf(this.config.distancePreset);
    const nextPreset =
      DISTANCE_PRESET_ORDER[(idx + 1) % DISTANCE_PRESET_ORDER.length];
    return this.setDistancePreset(nextPreset, options);
  }

  /**
   * Returns active horizontal gaze yaw in radians (yaw 0 faces -Z, -PI/2 faces +X).
   */
  getCameraLookYaw() {
    if (this._mode === CAMERA_MODES.FIRST_PERSON) {
      return this._fpYaw;
    }
    return this._thirdPersonMode === THIRD_PERSON_CAMERA_MODES.FREE_LOOK
      ? this._orbitYaw
      : this._followYaw;
  }

  /**
   * Returns active vertical pitch in radians (positive tilts camera upward).
   */
  getCameraLookPitch() {
    if (this._mode === CAMERA_MODES.FIRST_PERSON) {
      return this._fpPitch;
    }
    return this._thirdPersonMode === THIRD_PERSON_CAMERA_MODES.FREE_LOOK
      ? this._orbitPitch
      : this._followPitch;
  }

  /**
   * Populates or returns horizontal camera-relative forward vector on the XZ plane
   * (`+X East, +Z South; yaw 0 -> { x: 0, z: -1 }`). Zero allocations when
   * `target` is supplied.
   */
  getCameraForwardVector(target = null) {
    const yaw = this.getCameraLookYaw();
    const x = -Math.sin(yaw);
    const z = -Math.cos(yaw);
    const out =
      target && typeof target === 'object' ? target : this._forwardVecScratch;
    out.x = x;
    if ('y' in out) {
      out.y = 0;
    }
    out.z = z;
    return target && typeof target === 'object' ? out : { x, y: 0, z };
  }

  /**
   * Populates or returns horizontal camera-relative right vector on the XZ plane
   * (`+X East, +Z South; yaw 0 -> { x: 1, z: 0 }`). Zero allocations when
   * `target` is supplied.
   */
  getCameraRightVector(target = null) {
    const yaw = this.getCameraLookYaw();
    const x = Math.cos(yaw);
    const z = -Math.sin(yaw);
    const out =
      target && typeof target === 'object' ? target : this._rightVecScratch;
    out.x = x;
    if ('y' in out) {
      out.y = 0;
    }
    out.z = z;
    return target && typeof target === 'object' ? out : { x, y: 0, z };
  }

  /**
   * Populates or returns the camera-relative horizontal basis object directly
   * consumable by `PlayerController.update(deltaSec, input, basis)`.
   * Zero allocations when `target` (or default scratch) is used.
   */
  getMovementBasis(target = null) {
    const out =
      target && typeof target === 'object' ? target : this._basisScratch;
    const yaw = this.getCameraLookYaw();
    const fwdX = -Math.sin(yaw);
    const fwdZ = -Math.cos(yaw);
    const rightX = Math.cos(yaw);
    const rightZ = -Math.sin(yaw);

    if (!out.forward || typeof out.forward !== 'object') {
      out.forward = { x: fwdX, z: fwdZ };
    } else {
      out.forward.x = fwdX;
      out.forward.z = fwdZ;
    }

    if (!out.right || typeof out.right !== 'object') {
      out.right = { x: rightX, z: rightZ };
    } else {
      out.right.x = rightX;
      out.right.z = rightZ;
    }

    out.targetYaw = yaw;
    return out;
  }

  /**
   * Initializes orbit yaw, pitch, and optional distance directly from a
   * desired world-space camera vantage position looking at the player target.
   */
  setInitialOrbitFromPose(cameraPosition, lookAtTarget = null, options = {}) {
    if (this.isDisposed || !cameraPosition) return;

    const targetX = Number.isFinite(lookAtTarget?.x)
      ? lookAtTarget.x
      : this._playerPos.x;
    const targetY = Number.isFinite(lookAtTarget?.y)
      ? lookAtTarget.y
      : this._playerPos.y + this.config.targetHeight;
    const targetZ = Number.isFinite(lookAtTarget?.z)
      ? lookAtTarget.z
      : this._playerPos.z;

    if (Number.isFinite(lookAtTarget?.y)) {
      this.config.targetHeight = Math.max(0.4, lookAtTarget.y - this._playerPos.y);
    }

    const dx = cameraPosition.x - targetX;
    const dy = cameraPosition.y - targetY;
    const dz = cameraPosition.z - targetZ;
    const dist = Math.hypot(dx, dy, dz);

    if (dist > 1e-4) {
      const rayX = dx / dist;
      const rayY = dy / dist;
      const rayZ = dz / dist;
      this._orbitYaw = normalizeAngle(Math.atan2(rayX, rayZ));
      this._orbitPitch = clamp(
        -Math.asin(clamp(rayY, -1, 1)),
        this.config.minPitch,
        this.config.maxPitch
      );
      this._fpYaw = this._orbitYaw;
      this._fpPitch = clamp(
        this._orbitPitch,
        this.config.firstPersonMinPitch,
        this.config.firstPersonMaxPitch
      );
      if (options.usePoseDistance && dist >= this.config.minOrbitDistance) {
        this.config.followDistance = dist;
      }
    }

    if (options.immediate !== false) {
      this.snap();
    }
  }

  setOrbitAngles(yaw, pitch, options = {}) {
    if (this.isDisposed) return;
    if (Number.isFinite(yaw)) {
      this._orbitYaw = normalizeAngle(yaw);
    }
    if (Number.isFinite(pitch)) {
      this._orbitPitch = clamp(pitch, this.config.minPitch, this.config.maxPitch);
    }
    if (options.immediate) {
      this.snap();
    }
  }

  setFollowAngles(yaw, pitch, options = {}) {
    if (this.isDisposed) return;
    if (Number.isFinite(yaw)) {
      this._followYaw = normalizeAngle(yaw);
    }
    if (Number.isFinite(pitch)) {
      this._followPitch = clamp(pitch, this.config.minPitch, this.config.maxPitch);
    }
    if (options.immediate) {
      this.snap();
    }
  }

  setFirstPersonAngles(yaw, pitch, options = {}) {
    if (this.isDisposed) return;
    if (Number.isFinite(yaw)) {
      this._fpYaw = normalizeAngle(yaw);
    }
    if (Number.isFinite(pitch)) {
      this._fpPitch = clamp(
        pitch,
        this.config.firstPersonMinPitch,
        this.config.firstPersonMaxPitch
      );
    }
    if (options.immediate) {
      this.snap();
    }
  }

  getOrbitAngles() {
    return {
      mode: this._mode,
      thirdPersonMode: this._thirdPersonMode,
      distancePreset: this.config.distancePreset,
      yaw: this._orbitYaw,
      pitch: this._orbitPitch,
      followYaw: this._followYaw,
      followPitch: this._followPitch,
      fpYaw: this._fpYaw,
      fpPitch: this._fpPitch,
      followDistance: this.config.followDistance,
      currentDistance: this._currentFollowDistance,
    };
  }

  getState() {
    return {
      mode: this._mode,
      thirdPersonMode: this._thirdPersonMode,
      distancePreset: this.config.distancePreset,
      followDistance: this.config.followDistance,
      orbitYaw: this._orbitYaw,
      orbitPitch: this._orbitPitch,
      followYaw: this._followYaw,
      followPitch: this._followPitch,
      fpYaw: this._fpYaw,
      fpPitch: this._fpPitch,
      currentFollowDistance: this._currentFollowDistance,
      currentShoulderOffset: this._currentShoulderOffset,
      targetHeight: this.config.targetHeight,
    };
  }

  restoreState(state, options = {}) {
    if (this.isDisposed || !state || typeof state !== 'object') return null;

    if (typeof state.mode === 'string') {
      const normalizedMode = normalizeCameraMode(state.mode, this._mode);
      this._mode = normalizedMode;
      this.config.mode = normalizedMode;
    }

    if (typeof state.thirdPersonMode === 'string') {
      const normalized = normalizeThirdPersonCameraMode(
        state.thirdPersonMode,
        this._thirdPersonMode
      );
      this._thirdPersonMode = normalized;
      this.config.thirdPersonMode = normalized;
    }

    if (typeof state.distancePreset === 'string') {
      const preset = resolveThirdPersonDistancePreset(state.distancePreset);
      this.config.distancePreset = preset;
      this.config.followDistance = THIRD_PERSON_CAMERA_DISTANCES[preset];
    } else if (
      Number.isFinite(state.followDistance) &&
      state.followDistance >= this.config.minOrbitDistance
    ) {
      this.config.followDistance = state.followDistance;
    }

    if (Number.isFinite(state.orbitYaw)) {
      this._orbitYaw = normalizeAngle(state.orbitYaw);
    }
    if (Number.isFinite(state.orbitPitch)) {
      this._orbitPitch = clamp(
        state.orbitPitch,
        this.config.minPitch,
        this.config.maxPitch
      );
    }
    if (Number.isFinite(state.followYaw)) {
      this._followYaw = normalizeAngle(state.followYaw);
    }
    if (Number.isFinite(state.followPitch)) {
      this._followPitch = clamp(
        state.followPitch,
        this.config.minPitch,
        this.config.maxPitch
      );
    }
    if (Number.isFinite(state.fpYaw)) {
      this._fpYaw = normalizeAngle(state.fpYaw);
    }
    if (Number.isFinite(state.fpPitch)) {
      this._fpPitch = clamp(
        state.fpPitch,
        this.config.firstPersonMinPitch,
        this.config.firstPersonMaxPitch
      );
    }
    if (
      Number.isFinite(state.currentFollowDistance) &&
      state.currentFollowDistance >= this.config.minOrbitDistance
    ) {
      this._currentFollowDistance = state.currentFollowDistance;
    } else {
      this._currentFollowDistance = this.config.followDistance;
    }
    if (Number.isFinite(state.currentShoulderOffset)) {
      this._currentShoulderOffset = state.currentShoulderOffset;
    }
    if (Number.isFinite(state.targetHeight) && state.targetHeight >= 0.4) {
      this.config.targetHeight = state.targetHeight;
    }

    this._distanceTransitionActive = false;
    this._transitioning = false;
    this._transitionElapsed = 0;
    this._transitionFromMode = null;
    this._fpSettling = false;
    this._fpSettleElapsed = this._fpSettleDuration;
    if (options.immediate !== false) {
      this.update(0, { immediate: true });
    }
    return this.getState();
  }

  /**
   * Applies density-independent swipe deltas (in dp) to the active camera
   * look angles (`_fpYaw/_fpPitch` in `first-person`, `_orbitYaw/_orbitPitch`
   * in `free-look`, `_followYaw/_followPitch` in `character-follow`).
   */
  applyLookDelta(deltaX, deltaY, options = {}) {
    if (this.isDisposed) return;

    const dx = Number.isFinite(deltaX) ? deltaX : 0;
    const rawDy = Number.isFinite(deltaY) ? deltaY : 0;
    if (dx === 0 && rawDy === 0) return;

    const sensitivity = Number.isFinite(options.sensitivity)
      ? clamp(
          options.sensitivity,
          CAMERA_RIG_DEFAULTS.minTouchLookSensitivity,
          CAMERA_RIG_DEFAULTS.maxTouchLookSensitivity
        )
      : this.config.touchLookSensitivity;
    const invertY =
      typeof options.invertY === 'boolean'
        ? options.invertY
        : this.config.invertY;
    const dy = invertY ? -rawDy : rawDy;

    if (this._mode === CAMERA_MODES.FIRST_PERSON) {
      if (dx !== 0) {
        this._fpYaw = normalizeAngle(this._fpYaw - dx * sensitivity);
      }
      if (dy !== 0) {
        this._fpPitch = clamp(
          this._fpPitch - dy * sensitivity,
          this.config.firstPersonMinPitch,
          this.config.firstPersonMaxPitch
        );
      }
      return;
    }

    if (this._thirdPersonMode === THIRD_PERSON_CAMERA_MODES.FREE_LOOK) {
      if (dx !== 0) {
        this._orbitYaw = normalizeAngle(this._orbitYaw - dx * sensitivity);
      }
      if (dy !== 0) {
        this._orbitPitch = clamp(
          this._orbitPitch - dy * sensitivity,
          this.config.minPitch,
          this.config.maxPitch
        );
      }
    } else {
      if (dx !== 0) {
        this._followYaw = normalizeAngle(this._followYaw - dx * sensitivity);
      }
      if (dy !== 0) {
        this._followPitch = clamp(
          this._followPitch - dy * sensitivity,
          this.config.minPitch,
          this.config.maxPitch
        );
      }
    }
  }

  /**
   * Tests whether a horizontal camera collision circle `(x, z, radius)` is
   * completely clear of solid maze wall cells and outer maze bounds.
   *
   * Uses canonical `CELL_SIZE` grid centering matching `worldCoords.js`.
   * Checks at most a 2x2 neighborhood of cells (O(1) regardless of maze size).
   */
  _isCircleClear(x, z, radius) {
    const grid = this._maze?.grid;
    if (!grid) return true;

    const r = Math.max(0.05, radius);
    const rSq = r * r;
    const rows = this._mazeRows;
    const cols = this._mazeCols;
    const originX = this._mazeOriginX;
    const originZ = this._mazeOriginZ;

    const minCol = Math.floor((x - r - originX) / CELL_SIZE);
    const maxCol = Math.floor((x + r - originX) / CELL_SIZE);
    const minRow = Math.floor((z - r - originZ) / CELL_SIZE);
    const maxRow = Math.floor((z + r - originZ) / CELL_SIZE);

    for (let row = minRow; row <= maxRow; row += 1) {
      for (let col = minCol; col <= maxCol; col += 1) {
        const isSolid =
          row < 0 ||
          row >= rows ||
          col < 0 ||
          col >= cols ||
          grid[row][col] !== CELL_TYPES.PATH;

        if (!isSolid) continue;

        const cellMinX = originX + col * CELL_SIZE;
        const cellMaxX = cellMinX + CELL_SIZE;
        const cellMinZ = originZ + row * CELL_SIZE;
        const cellMaxZ = cellMinZ + CELL_SIZE;

        const closestX = clamp(x, cellMinX, cellMaxX);
        const closestZ = clamp(z, cellMinZ, cellMaxZ);
        const diffX = x - closestX;
        const diffZ = z - closestZ;

        if (diffX * diffX + diffZ * diffZ < rSq) {
          return false;
        }
      }
    }

    return true;
  }

  /**
   * Sweeps a horizontal collision circle from `(x0, z0)` to `(x1, z1)` and
   * returns the maximum safe fraction `t` in `[0, 1]` before wall contact.
   */
  _sweepClearFraction(x0, z0, x1, z1, radius) {
    if (!this._maze?.grid) return 1;

    const dx = x1 - x0;
    const dz = z1 - z0;
    const dist = Math.hypot(dx, dz);
    if (dist <= 1e-4) {
      return this._isCircleClear(x0, z0, radius) ? 1 : 0;
    }

    const stepSize = Math.max(0.08, radius * 0.45);
    const steps = Math.max(1, Math.ceil(dist / stepSize));
    let prevT = 0;

    for (let i = 1; i <= steps; i += 1) {
      const t = i / steps;
      const sx = x0 + dx * t;
      const sz = z0 + dz * t;
      if (!this._isCircleClear(sx, sz, radius)) {
        let lo = prevT;
        let hi = t;
        for (let b = 0; b < WALL_SWEEP_BINARY_SEARCH_STEPS; b += 1) {
          const mid = (lo + hi) * 0.5;
          if (this._isCircleClear(x0 + dx * mid, z0 + dz * mid, radius)) {
            lo = mid;
          } else {
            hi = mid;
          }
        }
        const safeT = Math.max(0, lo - WALL_SWEEP_PULLBACK_EPSILON);
        return this._isCircleClear(x0 + dx * safeT, z0 + dz * safeT, radius)
          ? safeT
          : Math.max(0, lo - WALL_SWEEP_PULLBACK_EPSILON * 2);
      }
      prevT = t;
    }

    return 1;
  }

  _computeSafeOrbitDistance(px, pivotY, pz, rayX, rayY, rayZ, maxDist) {
    const minDist = this.config.minOrbitDistance;
    const minFloorY = this.config.minFloorY;
    const maxHeight = this.config.maxCameraHeight;
    const camRadius = this.config.cameraCollisionRadius;

    let safeDist = Math.max(minDist, maxDist);

    // 1. Floor and ceiling/vent ray-plane bounds along the 3D orbit ray.
    if (rayY < -1e-4) {
      const tFloor = (minFloorY - pivotY) / rayY;
      if (tFloor < safeDist) {
        safeDist = Math.max(minDist, tFloor);
      }
    } else if (rayY > 1e-4) {
      const tCeil = (maxHeight - pivotY) / rayY;
      if (tCeil < safeDist) {
        safeDist = Math.max(minDist, tCeil);
      }
    }

    // 2. Horizontal swept wall collision from player anchor outward.
    if (this._maze?.grid) {
      const endX = px + rayX * safeDist;
      const endZ = pz + rayZ * safeDist;
      const clearFrac = this._sweepClearFraction(px, pz, endX, endZ, camRadius);
      if (clearFrac < 1) {
        safeDist = Math.max(minDist, safeDist * clearFrac);
      }
    }

    return safeDist;
  }

  _computeSafeFollowOffsets(px, pz, forwardX, forwardZ, rightX, rightZ) {
    const idealDist = Math.max(
      this.config.minOrbitDistance,
      this.config.followDistance
    );
    const idealShoulder = this.config.shoulderOffset;
    const out = this._safeOffsets;

    if (!this._maze?.grid) {
      out.followDistance = idealDist;
      out.shoulderOffset = idealShoulder;
      return out;
    }

    const camRadius = this.config.cameraCollisionRadius;

    // 1. Clamp lateral shoulder offset right at the player's side
    const lateralFrac =
      Math.abs(idealShoulder) > 1e-4
        ? this._sweepClearFraction(
            px,
            pz,
            px + rightX * idealShoulder,
            pz + rightZ * idealShoulder,
            camRadius
          )
        : 1;
    const maxLateralShoulder = idealShoulder * lateralFrac;

    // 2. Sweep complete camera arm (followDistance + lateral shoulder)
    const fullFrac = this._sweepClearFraction(
      px,
      pz,
      px - forwardX * idealDist + rightX * maxLateralShoulder,
      pz - forwardZ * idealDist + rightZ * maxLateralShoulder,
      camRadius
    );

    if (fullFrac >= 0.9999) {
      out.followDistance = idealDist;
      out.shoulderOffset = maxLateralShoulder;
      return out;
    }

    // 3. Obstacle detected: check straight centerline behind player
    const centerFrac = this._sweepClearFraction(
      px,
      pz,
      px - forwardX * idealDist,
      pz - forwardZ * idealDist,
      camRadius
    );

    let safeDist;
    let safeShoulder;

    if (centerFrac > fullFrac) {
      safeDist = Math.max(this.config.minOrbitDistance, idealDist * centerFrac);
      const shoulderDistanceScale = safeDist < 1.2 ? clamp(safeDist / 1.2, 0, 1) : 1;
      const candidateMaxShoulder = maxLateralShoulder * shoulderDistanceScale;

      let lo = 0;
      let hi = 1;
      for (let b = 0; b < WALL_SWEEP_BINARY_SEARCH_STEPS; b += 1) {
        const mid = (lo + hi) * 0.5;
        const testShoulder = candidateMaxShoulder * mid;
        const frac = this._sweepClearFraction(
          px,
          pz,
          px - forwardX * safeDist + rightX * testShoulder,
          pz - forwardZ * safeDist + rightZ * testShoulder,
          camRadius
        );
        if (frac >= 0.999) {
          lo = mid;
        } else {
          hi = mid;
        }
      }
      safeShoulder = candidateMaxShoulder * lo;
    } else {
      safeDist = Math.max(this.config.minOrbitDistance, idealDist * fullFrac);
      safeShoulder = maxLateralShoulder * fullFrac;
      if (safeDist < 1.2) {
        safeShoulder *= clamp(safeDist / 1.2, 0, 1);
      }
      const verifyFrac = this._sweepClearFraction(
        px,
        pz,
        px - forwardX * safeDist + rightX * safeShoulder,
        pz - forwardZ * safeDist + rightZ * safeShoulder,
        camRadius
      );
      if (verifyFrac < 1) {
        safeDist = Math.max(this.config.minOrbitDistance, safeDist * verifyFrac);
        safeShoulder *= verifyFrac;
      }
    }

    out.followDistance = safeDist;
    out.shoulderOffset = safeShoulder;
    return out;
  }

  _computeFirstPersonEyePosition(out) {
    const px = this._playerPos.x;
    const py = this._playerPos.y;
    const pz = this._playerPos.z;
    const eyeHeight = this.config.eyeHeight;
    const fpForwardOffset = this.config.firstPersonForwardOffset;
    const fwdX = -Math.sin(this._fpYaw);
    const fwdZ = -Math.cos(this._fpYaw);
    const fpX = px + fwdX * fpForwardOffset;
    const fpY = py + eyeHeight;
    const fpZ = pz + fwdZ * fpForwardOffset;

    if (typeof out.set === 'function') {
      out.set(fpX, fpY, fpZ);
    } else {
      out.x = fpX;
      out.y = fpY;
      out.z = fpZ;
    }
    return out;
  }

  _computeTargetPose(deltaSec) {
    const px = this._playerPos.x;
    const py = this._playerPos.y;
    const pz = this._playerPos.z;

    if (this._mode === CAMERA_MODES.FIRST_PERSON) {
      this._currentFollowDistance = this.config.followDistance;
      this._currentShoulderOffset = this.config.shoulderOffset;
      this._computeFirstPersonEyePosition(this._targetPos);
      this._targetEuler.set(this._fpPitch, this._fpYaw, 0, 'YXZ');
      this._targetQuat.setFromEuler(this._targetEuler);
    } else if (
      this._thirdPersonMode === THIRD_PERSON_CAMERA_MODES.CHARACTER_FOLLOW
    ) {
      const forwardX = -Math.sin(this._followYaw);
      const forwardZ = -Math.cos(this._followYaw);
      const rightX = Math.cos(this._followYaw);
      const rightZ = -Math.sin(this._followYaw);
      const camRadius = this.config.cameraCollisionRadius;

      const safeOffsets = this._computeSafeFollowOffsets(
        px,
        pz,
        forwardX,
        forwardZ,
        rightX,
        rightZ
      );

      if (deltaSec <= 0) {
        this._currentFollowDistance = safeOffsets.followDistance;
        this._currentShoulderOffset = safeOffsets.shoulderOffset;
        this._distanceTransitionActive = false;
      } else {
        const shrinkRate = this._distanceTransitionActive
          ? 11.0
          : this.config.distanceShrinkRate;
        const expandRate = this._distanceTransitionActive
          ? 11.0
          : this.config.distanceExpandRate;
        const distRate =
          safeOffsets.followDistance < this._currentFollowDistance
            ? shrinkRate
            : expandRate;
        const shoulderRate =
          Math.abs(safeOffsets.shoulderOffset) <
          Math.abs(this._currentShoulderOffset)
            ? shrinkRate
            : expandRate;

        const distAlpha = 1 - Math.exp(-distRate * deltaSec);
        const shoulderAlpha = 1 - Math.exp(-shoulderRate * deltaSec);

        this._currentFollowDistance +=
          (safeOffsets.followDistance - this._currentFollowDistance) * distAlpha;
        this._currentShoulderOffset +=
          (safeOffsets.shoulderOffset - this._currentShoulderOffset) *
          shoulderAlpha;
        if (
          Math.abs(safeOffsets.followDistance - this._currentFollowDistance) <=
          0.01
        ) {
          this._distanceTransitionActive = false;
        }
      }

      let camX =
        px -
        forwardX * this._currentFollowDistance +
        rightX * this._currentShoulderOffset;
      let camZ =
        pz -
        forwardZ * this._currentFollowDistance +
        rightZ * this._currentShoulderOffset;

      if (this._maze?.grid) {
        const armClear = this._sweepClearFraction(px, pz, camX, camZ, camRadius);
        if (armClear < 1) {
          camX = px + (camX - px) * armClear;
          camZ = pz + (camZ - pz) * armClear;
          this._currentFollowDistance *= armClear;
          this._currentShoulderOffset *= armClear;
        }
      }

      const camY = clamp(
        py +
          this.config.followHeight -
          Math.sin(this._followPitch) * (this._currentFollowDistance * 0.45),
        this.config.minFloorY + 0.13,
        this.config.maxCameraHeight
      );
      this._targetPos.set(camX, camY, camZ);

      const lookAheadDistance = this.config.lookAheadDistance;
      const idealLookX =
        px +
        forwardX * lookAheadDistance +
        rightX * (this._currentShoulderOffset * 0.35);
      const idealLookZ =
        pz +
        forwardZ * lookAheadDistance +
        rightZ * (this._currentShoulderOffset * 0.35);
      const lookClear = this._maze?.grid
        ? this._sweepClearFraction(px, pz, idealLookX, idealLookZ, 0.22)
        : 1;
      const lookX = px + (idealLookX - px) * lookClear;
      const lookZ = pz + (idealLookZ - pz) * lookClear;
      const effectiveLookAhead = lookAheadDistance * lookClear;
      const lookY = clamp(
        py +
          this.config.targetHeight * 1.25 +
          Math.sin(this._followPitch) * (effectiveLookAhead * 0.6),
        this.config.minFloorY,
        this.config.maxCameraHeight
      );
      this._targetLookAt.set(lookX, lookY, lookZ);

      this._lookMatrix.lookAt(this._targetPos, this._targetLookAt, this._up);
      this._targetQuat.setFromRotationMatrix(this._lookMatrix);
    } else {
      const pivotY = clamp(
        py + this.config.targetHeight,
        this.config.minFloorY + 0.1,
        this.config.maxCameraHeight - 0.1
      );

      const cosPitch = Math.cos(this._orbitPitch);
      const sinPitch = Math.sin(this._orbitPitch);
      const sinYaw = Math.sin(this._orbitYaw);
      const cosYaw = Math.cos(this._orbitYaw);

      // Forward vector from camera toward player target; orbit ray is -forward.
      const rayX = sinYaw * cosPitch;
      const rayY = -sinPitch;
      const rayZ = cosYaw * cosPitch;

      const idealDist = this.config.followDistance;
      const safeDist = this._computeSafeOrbitDistance(
        px,
        pivotY,
        pz,
        rayX,
        rayY,
        rayZ,
        idealDist
      );

      if (deltaSec <= 0) {
        this._currentFollowDistance = safeDist;
        this._distanceTransitionActive = false;
      } else {
        const shrinkRate = this._distanceTransitionActive
          ? 11.0
          : this.config.distanceShrinkRate;
        const expandRate = this._distanceTransitionActive
          ? 11.0
          : this.config.distanceExpandRate;
        const distRate =
          safeDist < this._currentFollowDistance ? shrinkRate : expandRate;
        const distAlpha = 1 - Math.exp(-distRate * deltaSec);
        this._currentFollowDistance +=
          (safeDist - this._currentFollowDistance) * distAlpha;
        if (Math.abs(safeDist - this._currentFollowDistance) <= 0.01) {
          this._distanceTransitionActive = false;
        }
      }

      // Re-clamp active distance against immediate floor/ceiling/wall constraints
      // so sudden swipes toward a wall never momentarily penetrate geometry.
      const activeDist = Math.min(this._currentFollowDistance, safeDist);
      this._currentFollowDistance = activeDist;

      const camX = px + rayX * activeDist;
      const camY = clamp(
        pivotY + rayY * activeDist,
        this.config.minFloorY,
        this.config.maxCameraHeight
      );
      const camZ = pz + rayZ * activeDist;

      this._targetPos.set(camX, camY, camZ);
      this._targetLookAt.set(px, pivotY, pz);

      // Pole-safe YXZ Euler orientation pointing directly along forward toward target.
      this._targetEuler.set(this._orbitPitch, this._orbitYaw, 0, 'YXZ');
      this._targetQuat.setFromEuler(this._targetEuler);
    }

    if (this._transitioning && deltaSec > 0) {
      this._transitionElapsed += deltaSec;
      const duration =
        Number.isFinite(this._transitionDuration) &&
        this._transitionDuration > 0
          ? this._transitionDuration
          : 0;
      const t =
        duration > 0
          ? clamp(this._transitionElapsed / duration, 0, 1)
          : 1;
      const tSmooth = t * t * (3 - 2 * t);

      this._targetPos.lerpVectors(
        this._transitionStartPos,
        this._targetPos,
        tSmooth
      );
      this._targetQuat.slerpQuaternions(
        this._transitionStartQuat,
        this._targetQuat,
        tSmooth
      );

      if (t >= 1) {
        this._transitioning = false;
        this._transitionFromMode = null;
      }
    }
  }

  /**
   * Advances camera position and orientation toward the target pose using
   * frame-rate-independent exponential damping (or snaps immediately).
   * In settled first-person mode, tracks player XZ in lockstep with bounded
   * vertical smoothing.
   */
  update(deltaSec = 0, options = {}) {
    if (this.isDisposed || !this.camera) return;

    const immediate = Boolean(options?.immediate);
    const dt = Number.isFinite(deltaSec) ? Math.max(0, deltaSec) : 0;

    this._computeTargetPose(immediate ? 0 : dt);

    if (immediate) {
      this._transitioning = false;
      this._transitionElapsed = 0;
      this._transitionFromMode = null;
      this._fpSettling = false;
      this._fpSettleElapsed = this._fpSettleDuration;
      this.camera.position.copy(this._targetPos);
      this.camera.quaternion.copy(this._targetQuat);
      return;
    }

    if (dt === 0) return;

    const posRate = this.config.positionSmoothing;
    const rotRate = this.config.rotationSmoothing;
    const posAlpha = posRate <= 0 ? 1 : 1 - Math.exp(-posRate * dt);
    const rotAlpha = rotRate <= 0 ? 1 : 1 - Math.exp(-rotRate * dt);

    if (this._mode === CAMERA_MODES.FIRST_PERSON && !this._transitioning) {
      const settleDur =
        Number.isFinite(this.config.firstPersonSettleDuration) &&
        this.config.firstPersonSettleDuration > 0
          ? this.config.firstPersonSettleDuration
          : 0;

      if (this._fpSettling && settleDur > 0) {
        this._fpSettleElapsed += dt;
        const u = clamp(this._fpSettleElapsed / settleDur, 0, 1);
        const uSmooth = u * u * (3 - 2 * u);
        const settleAlpha = posAlpha + (1 - posAlpha) * uSmooth;
        this.camera.position.lerp(this._targetPos, settleAlpha);
        if (
          u >= 1 ||
          this.camera.position.distanceToSquared(this._targetPos) <= 1.6e-5
        ) {
          this._fpSettling = false;
          this._fpSettleElapsed = settleDur;
        }
      } else {
        this._fpSettling = false;
        this._fpSettleElapsed = settleDur;
        // Direct XZ synchronization eliminates walking/sprinting spring lag.
        this.camera.position.x = this._targetPos.x;
        this.camera.position.z = this._targetPos.z;

        // Tightly bounded vertical smoothing avoids harsh jitter without vertical drift.
        const targetY = this._targetPos.y;
        const dy = targetY - this.camera.position.y;
        const vertRate = this.config.firstPersonVerticalSmoothing;
        const maxVertLag = this.config.firstPersonMaxVerticalLag;
        if (vertRate <= 0 || Math.abs(dy) <= 0.002) {
          this.camera.position.y = targetY;
        } else {
          const yAlpha = 1 - Math.exp(-vertRate * dt);
          const nextY = this.camera.position.y + dy * yAlpha;
          this.camera.position.y =
            maxVertLag > 0
              ? clamp(nextY, targetY - maxVertLag, targetY + maxVertLag)
              : nextY;
        }
      }
    } else {
      this.camera.position.lerp(this._targetPos, posAlpha);

      // Hard post-lerp safety verification in third-person (and TP transitions):
      // keep camera strictly above floor, below ceiling/vents, and outside solid walls.
      if (this._mode === CAMERA_MODES.THIRD_PERSON) {
        this.camera.position.y = clamp(
          this.camera.position.y,
          this.config.minFloorY,
          this.config.maxCameraHeight
        );

        if (this._maze?.grid) {
          const px = this._playerPos.x;
          const pz = this._playerPos.z;
          const camClear = this._sweepClearFraction(
            px,
            pz,
            this.camera.position.x,
            this.camera.position.z,
            this.config.cameraCollisionRadius
          );
          if (camClear < 1) {
            this.camera.position.x =
              px + (this.camera.position.x - px) * camClear;
            this.camera.position.z =
              pz + (this.camera.position.z - pz) * camClear;
          }
        }
      }
    }

    this.camera.quaternion.slerp(this._targetQuat, rotAlpha);
  }

  /**
   * Snaps camera immediately to the resolved pose without damping lag.
   */
  snap() {
    if (this.isDisposed || !this.camera) return;
    this._currentFollowDistance = this.config.followDistance;
    this._currentShoulderOffset = this.config.shoulderOffset;
    this._distanceTransitionActive = false;
    this._transitioning = false;
    this._transitionElapsed = 0;
    this._transitionFromMode = null;
    this._fpSettling = false;
    this._fpSettleElapsed = this._fpSettleDuration;
    this.update(0, { immediate: true });
  }

  /**
   * Releases references cleanly. Safe to call multiple times.
   */
  dispose() {
    if (this.isDisposed) return false;
    this.isDisposed = true;
    this.camera = null;
    this._maze = null;
    this._playerPos = null;
    this._targetPos = null;
    this._targetLookAt = null;
    this._targetEuler = null;
    this._targetQuat = null;
    this._lookMatrix = null;
    this._up = null;
    this._transitionFromMode = null;
    this._transitionStartPos = null;
    this._transitionStartQuat = null;
    this._safeOffsets = null;
    this._fpEyeScratch = null;
    this._forwardVecScratch = null;
    this._rightVecScratch = null;
    this._basisScratch = null;
    return true;
  }
}

export default CameraRig;
