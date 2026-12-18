import {
  DEFAULT_MAX_STEP_HEIGHT,
  DEFAULT_MAX_SUBSTEP,
  moveWithSubsteps,
  resolveSafeSpawnPosition,
  sampleTraversableObstacleHeight,
} from '../world/gridCollision';
import { FALLING_PIPES_CONSTANTS } from '../generation/hazardPlacement';
import { PLAYER_RADIUS, worldToGrid } from '../world/worldCoords';
import { getElevatorFloorHeightAtWorld } from './buildElevatorScenery';
import { FRAME_LOOP_DEFAULTS } from './renderConfig';

/**
 * Pure native player movement, rotation, collision, and stamina controller
 * for THE ABYSS Android.
 *
 * Owns authoritative runtime locomotion state:
 * - World position `(x, y, z)` and yaw (radians, YXZ right-handed `-Z` forward)
 * - Actual speed, normalized XZ movement direction, and `moved` flag
 * - Sprint state, stamina `[0, 100]`, exhaustion gating (`>= 35`), and
 *   `0.7s` recovery delay timer
 * - Current maze cell `{ row, col }`
 *
 * Mutates an existing `playerGroup.position` and `playerGroup.rotation.y`
 * directly with zero per-frame heap allocations inside `update()`.
 */

export const PLAYER_ROTATION_MODES = Object.freeze({
  FREE_LOOK: 'free_look',
  FOLLOW: 'follow',
  NONE: 'none',
});

export const DEFAULT_PLAYER_MOVEMENT_CONFIG = Object.freeze({
  walkSpeed: 5.5,
  sprintSpeed: 9.0,
  radius: PLAYER_RADIUS,
  maxSubstep: DEFAULT_MAX_SUBSTEP,
  freeLookTurnSpeed: 14.0,
  maxStamina: 100,
  staminaDrainRate: 32,
  staminaRegenRate: 42,
  recoveryDelay: 0.7,
  exhaustionRecoveryThreshold: 35,
  maxDeltaSec: FRAME_LOOP_DEFAULTS.maxDeltaSec,
  inputDeadzone: 1e-4,
  rotationMode: PLAYER_ROTATION_MODES.FREE_LOOK,
  maxStepHeight: DEFAULT_MAX_STEP_HEIGHT,
});

const TWO_PI = Math.PI * 2;
const DIR_EPSILON = 1e-6;
const MOVE_EPSILON = 1e-6;
const PLAYER_STEP_UP_SPEED = 6.0;
const PLAYER_STEP_DOWN_SPEED = 6.0;
const PLAYER_TRAVERSAL_GRAVITY = 24.0;
const PLAYER_MAX_FALL_SPEED = 12.0;
const PLAYER_RAMP_SNAP_DROP = 0.18;

function clamp(value, min, max) {
  return value < min ? min : value > max ? max : value;
}

function clampFinite(value, min, max, fallback) {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return fallback;
  }
  return clamp(value, min, max);
}

function normalizeAngle(angle) {
  if (typeof angle !== 'number' || !Number.isFinite(angle)) {
    return 0;
  }
  let a = (angle + Math.PI) % TWO_PI;
  if (a < 0) a += TWO_PI;
  return a - Math.PI;
}

function normalizeRotationMode(mode, fallback = PLAYER_ROTATION_MODES.FREE_LOOK) {
  if (
    mode === PLAYER_ROTATION_MODES.FREE_LOOK ||
    mode === PLAYER_ROTATION_MODES.FOLLOW ||
    mode === PLAYER_ROTATION_MODES.NONE
  ) {
    return mode;
  }
  return fallback;
}

function isPlayerGroupLike(value) {
  return Boolean(
    value &&
      typeof value === 'object' &&
      value.position &&
      typeof value.position.x === 'number' &&
      typeof value.position.z === 'number'
  );
}

export class PlayerController {
  /**
   * Supports both `new PlayerController(playerGroup, maze, options)` and
   * `new PlayerController({ playerGroup, maze, ...options })`.
   */
  constructor(playerGroupOrOptions = null, maze = null, options = {}) {
    let resolvedPlayerGroup = null;
    let resolvedMaze = maze;
    let resolvedOptions = options && typeof options === 'object' ? options : {};

    if (isPlayerGroupLike(playerGroupOrOptions)) {
      resolvedPlayerGroup = playerGroupOrOptions;
    } else if (
      playerGroupOrOptions &&
      typeof playerGroupOrOptions === 'object'
    ) {
      resolvedOptions = playerGroupOrOptions;
      resolvedPlayerGroup = playerGroupOrOptions.playerGroup ?? null;
      if (maze === null && playerGroupOrOptions.maze !== undefined) {
        resolvedMaze = playerGroupOrOptions.maze;
      }
    }

    this.config = {
      walkSpeed: clampFinite(
        resolvedOptions.walkSpeed,
        0.1,
        50,
        DEFAULT_PLAYER_MOVEMENT_CONFIG.walkSpeed
      ),
      sprintSpeed: clampFinite(
        resolvedOptions.sprintSpeed,
        0.1,
        50,
        DEFAULT_PLAYER_MOVEMENT_CONFIG.sprintSpeed
      ),
      radius: clampFinite(
        resolvedOptions.radius,
        0.05,
        2,
        DEFAULT_PLAYER_MOVEMENT_CONFIG.radius
      ),
      maxSubstep: clampFinite(
        resolvedOptions.maxSubstep,
        0.05,
        0.5,
        DEFAULT_PLAYER_MOVEMENT_CONFIG.maxSubstep
      ),
      freeLookTurnSpeed: clampFinite(
        resolvedOptions.freeLookTurnSpeed,
        0,
        100,
        DEFAULT_PLAYER_MOVEMENT_CONFIG.freeLookTurnSpeed
      ),
      maxStamina: clampFinite(
        resolvedOptions.maxStamina,
        1,
        1000,
        DEFAULT_PLAYER_MOVEMENT_CONFIG.maxStamina
      ),
      staminaDrainRate: clampFinite(
        resolvedOptions.staminaDrainRate,
        0,
        500,
        DEFAULT_PLAYER_MOVEMENT_CONFIG.staminaDrainRate
      ),
      staminaRegenRate: clampFinite(
        resolvedOptions.staminaRegenRate,
        0,
        500,
        DEFAULT_PLAYER_MOVEMENT_CONFIG.staminaRegenRate
      ),
      recoveryDelay: clampFinite(
        resolvedOptions.recoveryDelay,
        0,
        30,
        DEFAULT_PLAYER_MOVEMENT_CONFIG.recoveryDelay
      ),
      exhaustionRecoveryThreshold: clampFinite(
        resolvedOptions.exhaustionRecoveryThreshold,
        0,
        1000,
        DEFAULT_PLAYER_MOVEMENT_CONFIG.exhaustionRecoveryThreshold
      ),
      maxDeltaSec: clampFinite(
        resolvedOptions.maxDeltaSec,
        0.001,
        1,
        DEFAULT_PLAYER_MOVEMENT_CONFIG.maxDeltaSec
      ),
      inputDeadzone: clampFinite(
        resolvedOptions.inputDeadzone,
        0,
        0.5,
        DEFAULT_PLAYER_MOVEMENT_CONFIG.inputDeadzone
      ),
      rotationMode: normalizeRotationMode(
        resolvedOptions.rotationMode,
        DEFAULT_PLAYER_MOVEMENT_CONFIG.rotationMode
      ),
      maxStepHeight: clampFinite(
        resolvedOptions.maxStepHeight,
        0,
        2,
        DEFAULT_PLAYER_MOVEMENT_CONFIG.maxStepHeight
      ),
    };

    if (
      this.config.exhaustionRecoveryThreshold > this.config.maxStamina
    ) {
      this.config.exhaustionRecoveryThreshold = this.config.maxStamina;
    }

    this._playerGroup = null;
    this._maze = null;
    this._sceneryState = null;
    this._propColliders = null;
    this._ignorePropColliders = false;
    this._useElevatorFloorHeight =
      resolvedOptions.useElevatorFloorHeight !== false;
    this._verticalGroundingSuppressed = Boolean(
      resolvedOptions.suppressVerticalGrounding
    );
    this._initialized = false;
    this._disposed = false;

    this._position = { x: 0, y: 0, z: 0 };
    this._initialSpawn = { x: 0, y: 0, z: 0, yaw: 0 };
    this._yaw = 0;
    this._actualSpeed = 0;
    this._moveDirection = { x: 0, z: 0 };
    this._isSprinting = false;
    this._stamina = this.config.maxStamina;
    this._isExhausted = false;
    this._recoveryTimer = 0;
    this._moved = false;
    this._hasCurrentCell = false;
    this._currentCell = { row: 0, col: 0 };
    this._rotationMode = this.config.rotationMode;
    this._turnSpeed = this.config.freeLookTurnSpeed;
    this._movementLocked = Boolean(resolvedOptions.movementLocked);

    // Hazard slowdown & step-over vertical traversal state
    this._hazardSpeedMultiplier = 1;
    this._hazardSlowdownTimer = 0;
    this._playerGrounded = true;
    this._playerVerticalVelocity = 0;
    this._isTraversingPipe = false;
    this._activeTraversalColliderId = null;
    this._stepOverHeight = 0;

    // Pre-allocated scratch buffers for zero-allocation update() calls.
    this._traversalSampleScratch = {
      height: 0,
      onObstacle: false,
      onCrest: false,
      colliderId: null,
      stepHeight: 0,
      localZ: 0,
    };
    this._traversalStateScratch = {
      grounded: true,
      verticalVelocity: 0,
      isTraversingPipe: false,
      activeColliderId: null,
      stepOverHeight: 0,
    };
    this._basisScratch = {
      fwdX: 0,
      fwdZ: -1,
      rightX: 1,
      rightZ: 0,
    };
    this._blockingCellsScratch = [];
    this._midPositionScratch = { x: 0, y: 0, z: 0 };
    this._hasMidPosition = false;
    this._collisionOutScratch = {
      x: 0,
      z: 0,
      collided: false,
      hitBoundary: false,
      hitProp: false,
      steppedOverProp: false,
      hitX: false,
      hitZ: false,
      blockingCells: this._blockingCellsScratch,
      substeps: 0,
      hasMidpoint: false,
      midX: 0,
      midZ: 0,
    };
    this._collisionOptionsScratch = {
      radius: this.config.radius,
      maxStep: this.config.maxSubstep,
      passes: 3,
      propColliders: null,
      ignorePropColliders: false,
      allowStepOver: true,
      maxStepHeight: this.config.maxStepHeight,
      blockingCells: this._blockingCellsScratch,
      out: this._collisionOutScratch,
    };
    this._safeSpawnOptionsScratch = {
      radius: this.config.radius,
      propColliders: null,
      ignorePropColliders: false,
    };
    this._updateResultScratch = {
      moved: false,
      collided: false,
      hitBoundary: false,
      actualSpeed: 0,
      isSprinting: false,
      stamina: this._stamina,
      isExhausted: false,
      yaw: 0,
      position: this._position,
      midPosition: null,
      moveDirection: this._moveDirection,
      currentCell: null,
    };

    if (resolvedPlayerGroup || resolvedMaze) {
      this.initialize(resolvedPlayerGroup, resolvedMaze, resolvedOptions);
    }
  }

  /**
   * Initializes controller state from an existing `playerGroup` transform and
   * `maze` data without altering or teleporting the existing spawn transform.
   */
  initialize(playerGroup = null, maze = null, options = {}) {
    if (this._disposed) return this;

    if (playerGroup !== undefined) {
      this._playerGroup = playerGroup || null;
    }
    if (maze !== undefined) {
      this._maze = maze || null;
    }

    if (options && typeof options === 'object') {
      if (options.sceneryState !== undefined) {
        this._sceneryState = options.sceneryState || null;
      }
      if (options.propColliders !== undefined) {
        this._propColliders = options.propColliders || null;
        this._collisionOptionsScratch.propColliders = this._propColliders;
        this._safeSpawnOptionsScratch.propColliders = this._propColliders;
      }
      if (options.ignorePropColliders !== undefined) {
        this._ignorePropColliders = Boolean(options.ignorePropColliders);
        this._collisionOptionsScratch.ignorePropColliders =
          this._ignorePropColliders;
        this._safeSpawnOptionsScratch.ignorePropColliders =
          this._ignorePropColliders;
      }
      if (typeof options.useElevatorFloorHeight === 'boolean') {
        this._useElevatorFloorHeight = options.useElevatorFloorHeight;
      }
      if (typeof options.suppressVerticalGrounding === 'boolean') {
        this._verticalGroundingSuppressed = options.suppressVerticalGrounding;
      }
      if (options.rotationMode !== undefined) {
        this._rotationMode = normalizeRotationMode(
          options.rotationMode,
          this._rotationMode
        );
      }
      if (Number.isFinite(options.freeLookTurnSpeed)) {
        this._turnSpeed = Math.max(0, options.freeLookTurnSpeed);
      }
      if (Number.isFinite(options.radius)) {
        this.config.radius = Math.max(0.05, options.radius);
        this._collisionOptionsScratch.radius = this.config.radius;
        this._safeSpawnOptionsScratch.radius = this.config.radius;
      }
    }

    const pos = this._playerGroup?.position;
    this._position.x =
      pos && Number.isFinite(pos.x) ? pos.x : 0;
    this._position.z =
      pos && Number.isFinite(pos.z) ? pos.z : 0;
    const rawPosY = pos && Number.isFinite(pos.y) ? pos.y : 0;
    const floorY = this._resolveFloorHeightAt(this._position.x, this._position.z);
    this._position.y =
      options?.syncInitialFloorHeight === true ||
      (options?.syncInitialFloorHeight !== false && Math.abs(rawPosY) < 1e-4)
        ? floorY
        : rawPosY;
    if (this._playerGroup?.position && this._playerGroup.position.y !== this._position.y) {
      this._playerGroup.position.y = this._position.y;
    }

    const rotY = this._playerGroup?.rotation?.y;
    this._yaw = Number.isFinite(rotY) ? normalizeAngle(rotY) : 0;

    this._initialSpawn.x = this._position.x;
    this._initialSpawn.y = this._position.y;
    this._initialSpawn.z = this._position.z;
    this._initialSpawn.yaw = this._yaw;

    this._syncCurrentCell();
    this.resetInput();
    this.resetHazardModifiers();
    this.resetVerticalState();
    this._stamina = clampFinite(
      options?.initialStamina,
      0,
      this.config.maxStamina,
      this.config.maxStamina
    );
    this._isExhausted = this._stamina <= 0 ? true : Boolean(options?.isExhausted);
    if (
      this._isExhausted &&
      this._stamina >= this.config.exhaustionRecoveryThreshold
    ) {
      this._isExhausted = false;
    }
    this._recoveryTimer = clampFinite(
      options?.recoveryTimer,
      0,
      this.config.recoveryDelay,
      0
    );

    this._initialized = true;
    return this;
  }

  get isInitialized() {
    return this._initialized;
  }

  get isDisposed() {
    return this._disposed;
  }

  get yaw() {
    return this._yaw;
  }

  get stamina() {
    return this._stamina;
  }

  get maxStamina() {
    return this.config.maxStamina;
  }

  get isExhausted() {
    return this._isExhausted;
  }

  get isSprinting() {
    return this._isSprinting;
  }

  get recoveryTimer() {
    return this._recoveryTimer;
  }

  get moved() {
    return this._moved;
  }

  get actualSpeed() {
    return this._actualSpeed;
  }

  get rotationMode() {
    return this._rotationMode;
  }

  getPosition(target = null) {
    if (target && typeof target === 'object') {
      target.x = this._position.x;
      target.y = this._position.y;
      target.z = this._position.z;
      return target;
    }
    return {
      x: this._position.x,
      y: this._position.y,
      z: this._position.z,
    };
  }

  getMoveDirection(target = null) {
    if (target && typeof target === 'object') {
      target.x = this._moveDirection.x;
      target.z = this._moveDirection.z;
      return target;
    }
    return {
      x: this._moveDirection.x,
      z: this._moveDirection.z,
    };
  }

  getCurrentCell(target = null) {
    if (!this._hasCurrentCell) {
      return null;
    }
    if (target && typeof target === 'object') {
      target.row = this._currentCell.row;
      target.col = this._currentCell.col;
      return target;
    }
    return {
      row: this._currentCell.row,
      col: this._currentCell.col,
    };
  }

  setMaze(maze) {
    if (this._disposed) return;
    this._maze = maze || null;
    this.resetHazardModifiers();
    this.resetVerticalState();
    this._syncCurrentCell();
  }

  applyHazardSlowdown(multiplier = 1, duration = 0) {
    if (this._disposed) return 1;
    const clampedMult = clampFinite(multiplier, 0.5, 1.0, 1.0);
    const clampedDuration = clampFinite(duration, 0, 2.5, 0);
    if (clampedDuration <= 0 || clampedMult >= 1.0) {
      return this.getMovementSpeedMultiplier();
    }
    if (this._hazardSlowdownTimer > 0) {
      this._hazardSpeedMultiplier = Math.min(
        this._hazardSpeedMultiplier,
        clampedMult
      );
      this._hazardSlowdownTimer = Math.max(
        this._hazardSlowdownTimer,
        clampedDuration
      );
    } else {
      this._hazardSpeedMultiplier = clampedMult;
      this._hazardSlowdownTimer = clampedDuration;
    }
    return this.getMovementSpeedMultiplier();
  }

  getMovementSpeedMultiplier() {
    if (this._disposed || this._hazardSlowdownTimer <= 0) {
      return 1;
    }
    return clampFinite(this._hazardSpeedMultiplier, 0.5, 1.0, 1.0);
  }

  resetHazardModifiers() {
    this._hazardSpeedMultiplier = 1;
    this._hazardSlowdownTimer = 0;
  }

  resetVerticalState() {
    this._playerGrounded = true;
    this._playerVerticalVelocity = 0;
    this._isTraversingPipe = false;
    this._activeTraversalColliderId = null;
    this._stepOverHeight = 0;
    if (this._traversalSampleScratch) {
      this._traversalSampleScratch.height = 0;
      this._traversalSampleScratch.onObstacle = false;
      this._traversalSampleScratch.onCrest = false;
      this._traversalSampleScratch.colliderId = null;
      this._traversalSampleScratch.stepHeight = 0;
      this._traversalSampleScratch.localZ = 0;
    }
  }

  getTraversalState(target = null) {
    const out =
      target && typeof target === 'object'
        ? target
        : {
            grounded: true,
            verticalVelocity: 0,
            isTraversingPipe: false,
            activeColliderId: null,
            stepOverHeight: 0,
          };
    out.grounded = Boolean(this._playerGrounded);
    out.verticalVelocity = this._playerVerticalVelocity;
    out.isTraversingPipe = Boolean(this._isTraversingPipe);
    out.activeColliderId = this._activeTraversalColliderId;
    out.stepOverHeight = this._stepOverHeight;
    return out;
  }

  setSceneryState(sceneryState, { syncFloorHeight = true } = {}) {
    if (this._disposed) return;
    this._sceneryState = sceneryState || null;
    if (
      syncFloorHeight &&
      this._useElevatorFloorHeight &&
      !this._verticalGroundingSuppressed
    ) {
      const floorY = this._resolveFloorHeightAt(this._position.x, this._position.z);
      this._position.y = floorY;
      if (this._playerGroup?.position) {
        this._playerGroup.position.y = floorY;
      }
    }
  }

  get isVerticalGroundingSuppressed() {
    return this._verticalGroundingSuppressed;
  }

  setVerticalGroundingSuppressed(
    suppressed,
    { syncFloorHeight = true } = {}
  ) {
    if (this._disposed) return false;
    const next = Boolean(suppressed);
    this._verticalGroundingSuppressed = next;
    if (!next && syncFloorHeight && this._useElevatorFloorHeight) {
      const floorY = this._resolveFloorHeightAt(this._position.x, this._position.z);
      this._position.y = floorY;
      if (this._playerGroup?.position) {
        this._playerGroup.position.y = floorY;
      }
    }
    return this._verticalGroundingSuppressed;
  }

  setPropColliders(propColliders) {
    if (this._disposed) return;
    this._propColliders = propColliders || null;
    this._collisionOptionsScratch.propColliders = this._propColliders;
    this._safeSpawnOptionsScratch.propColliders = this._propColliders;
  }

  get ignorePropColliders() {
    return this._ignorePropColliders;
  }

  setIgnorePropColliders(ignore) {
    if (this._disposed) return false;
    this._ignorePropColliders = Boolean(ignore);
    this._collisionOptionsScratch.ignorePropColliders = this._ignorePropColliders;
    this._safeSpawnOptionsScratch.ignorePropColliders = this._ignorePropColliders;
    return this._ignorePropColliders;
  }

  _resolveFloorHeightAt(x, z) {
    if (
      !this._useElevatorFloorHeight ||
      !this._sceneryState ||
      this._verticalGroundingSuppressed
    ) {
      return this._verticalGroundingSuppressed ? this._position.y : 0;
    }
    return getElevatorFloorHeightAtWorld(x, z, this._sceneryState);
  }

  setPlayerGroup(playerGroup) {
    if (this._disposed) return;
    this._playerGroup = playerGroup || null;
    if (this._playerGroup?.position) {
      this._playerGroup.position.set(
        this._position.x,
        this._position.y,
        this._position.z
      );
    }
    if (this._playerGroup?.rotation) {
      this._playerGroup.rotation.y = this._yaw;
    }
  }

  setRotationMode(mode) {
    if (this._disposed) return this._rotationMode;
    this._rotationMode = normalizeRotationMode(mode, this._rotationMode);
    return this._rotationMode;
  }

  setTurnSpeed(turnSpeedRad) {
    if (this._disposed) return this._turnSpeed;
    if (typeof turnSpeedRad === 'number' && Number.isFinite(turnSpeedRad)) {
      this._turnSpeed = Math.max(0, turnSpeedRad);
    }
    return this._turnSpeed;
  }

  get isMovementLocked() {
    return this._movementLocked;
  }

  setMovementLocked(locked) {
    if (this._disposed) return false;
    const nextLocked = Boolean(locked);
    if (nextLocked !== this._movementLocked) {
      this._movementLocked = nextLocked;
      if (nextLocked) {
        this.resetInput();
      }
    }
    return this._movementLocked;
  }

  _stepTraversalElevation(x, z, dt) {
    if (this._disposed || this._verticalGroundingSuppressed) {
      return this._position.y;
    }
    const baseFloorY =
      this._useElevatorFloorHeight && this._sceneryState
        ? getElevatorFloorHeightAtWorld(x, z, this._sceneryState)
        : 0;
    const activeProps = this._propColliders || this._maze?.propColliders || null;
    const sample = sampleTraversableObstacleHeight(
      x,
      z,
      this.config.radius,
      activeProps,
      this.config.maxStepHeight,
      this._traversalSampleScratch
    );

    const targetHeight = sample.onObstacle ? sample.height : 0;
    this._isTraversingPipe = Boolean(sample.onObstacle);
    this._activeTraversalColliderId = sample.onObstacle
      ? sample.colliderId || null
      : null;

    if (dt > 0) {
      if (targetHeight > this._stepOverHeight) {
        this._stepOverHeight = Math.min(
          targetHeight,
          this._stepOverHeight + PLAYER_STEP_UP_SPEED * dt
        );
        this._playerVerticalVelocity = 0;
        this._playerGrounded = true;
      } else if (targetHeight < this._stepOverHeight) {
        const dropGap = this._stepOverHeight - targetHeight;
        if (dropGap <= PLAYER_RAMP_SNAP_DROP) {
          this._stepOverHeight = Math.max(
            targetHeight,
            this._stepOverHeight - PLAYER_STEP_DOWN_SPEED * dt
          );
          this._playerVerticalVelocity = 0;
          this._playerGrounded = true;
        } else {
          this._playerVerticalVelocity = Math.min(
            PLAYER_MAX_FALL_SPEED,
            this._playerVerticalVelocity + PLAYER_TRAVERSAL_GRAVITY * dt
          );
          this._stepOverHeight = Math.max(
            targetHeight,
            this._stepOverHeight - this._playerVerticalVelocity * dt
          );
          if (this._stepOverHeight <= targetHeight + 1e-4) {
            this._stepOverHeight = targetHeight;
            this._playerVerticalVelocity = 0;
            this._playerGrounded = true;
          } else {
            this._playerGrounded = false;
          }
        }
      } else {
        this._playerVerticalVelocity = 0;
        this._playerGrounded = true;
      }
    }

    const nextY = baseFloorY + this._stepOverHeight;
    this._position.y = nextY;
    if (this._playerGroup?.position) {
      this._playerGroup.position.y = nextY;
    }
    return nextY;
  }

  setPosition(x, y = undefined, z = this._position.z) {
    if (this._disposed) return this._position;
    if (Number.isFinite(x)) this._position.x = x;
    if (Number.isFinite(z)) this._position.z = z;
    if (Number.isFinite(y)) {
      this._position.y = y;
      this.resetVerticalState();
    } else if (y === null) {
      this._position.y =
        this._resolveFloorHeightAt(this._position.x, this._position.z) +
        this._stepOverHeight;
    }
    if (this._playerGroup?.position) {
      this._playerGroup.position.set(
        this._position.x,
        this._position.y,
        this._position.z
      );
    }
    this._syncCurrentCell();
    return this._position;
  }

  setYaw(yawRad) {
    if (this._disposed) return this._yaw;
    if (typeof yawRad === 'number' && Number.isFinite(yawRad)) {
      this._yaw = normalizeAngle(yawRad);
      if (this._playerGroup?.rotation) {
        this._playerGroup.rotation.y = this._yaw;
      }
    }
    return this._yaw;
  }

  _syncCurrentCell() {
    if (!this._maze?.grid) {
      this._hasCurrentCell = false;
      return;
    }
    const gridPos = worldToGrid(this._position.x, this._position.z, this._maze);
    if (gridPos) {
      this._currentCell.row = gridPos.row;
      this._currentCell.col = gridPos.col;
      this._hasCurrentCell = true;
    } else {
      this._hasCurrentCell = false;
    }
  }

  _resolveHorizontalBasis(basisVectors) {
    const out = this._basisScratch;
    const rawFwd = basisVectors?.forward || null;
    const rawRight = basisVectors?.right || null;

    let hasFwd = false;
    let fx = 0;
    let fz = -1;
    if (rawFwd && typeof rawFwd === 'object') {
      const x = Number.isFinite(rawFwd.x) ? rawFwd.x : 0;
      const z = Number.isFinite(rawFwd.z) ? rawFwd.z : 0;
      const len = Math.hypot(x, z);
      if (len > DIR_EPSILON) {
        fx = x / len;
        fz = z / len;
        hasFwd = true;
      }
    }

    let hasRight = false;
    let rx = 1;
    let rz = 0;
    if (rawRight && typeof rawRight === 'object') {
      const x = Number.isFinite(rawRight.x) ? rawRight.x : 0;
      const z = Number.isFinite(rawRight.z) ? rawRight.z : 0;
      const len = Math.hypot(x, z);
      if (len > DIR_EPSILON) {
        rx = x / len;
        rz = z / len;
        hasRight = true;
      }
    }

    if (hasFwd && !hasRight) {
      // Right-handed XZ plane: forward × up(0,1,0) => (-fz, fx)
      rx = -fz;
      rz = fx;
    } else if (!hasFwd && hasRight) {
      // up(0,1,0) × right => (rz, -rx)
      fx = rz;
      fz = -rx;
    }

    out.fwdX = fx;
    out.fwdZ = fz;
    out.rightX = rx;
    out.rightZ = rz;
    return out;
  }

  _rotateYawToward(targetYaw, dt, turnRate) {
    const normalizedTarget = normalizeAngle(targetYaw);
    const diff = Math.atan2(
      Math.sin(normalizedTarget - this._yaw),
      Math.cos(normalizedTarget - this._yaw)
    );
    if (Math.abs(diff) < 1e-4 || turnRate <= 0 || dt <= 0) {
      if (turnRate <= 0 && dt > 0) {
        this._yaw = normalizedTarget;
      } else if (Math.abs(diff) < 1e-4) {
        this._yaw = normalizedTarget;
      }
    } else {
      const alpha = 1 - Math.exp(-turnRate * dt);
      this._yaw = normalizeAngle(this._yaw + diff * alpha);
    }

    if (this._playerGroup?.rotation) {
      this._playerGroup.rotation.y = this._yaw;
    }
  }

  _stepStaminaRegen(dt) {
    if (dt <= 0) return;

    if (this._recoveryTimer > 0) {
      this._recoveryTimer = Math.max(0, this._recoveryTimer - dt);
      return;
    }

    if (this._stamina < this.config.maxStamina) {
      this._stamina = Math.min(
        this.config.maxStamina,
        this._stamina + this.config.staminaRegenRate * dt
      );
    }
    if (
      this._isExhausted &&
      this._stamina >= this.config.exhaustionRecoveryThreshold
    ) {
      this._isExhausted = false;
    }
  }

  _populateUpdateResult(collided, hitBoundary) {
    const res = this._updateResultScratch;
    res.moved = this._moved;
    res.collided = collided;
    res.hitBoundary = hitBoundary;
    res.actualSpeed = this._actualSpeed;
    res.isSprinting = this._isSprinting;
    res.stamina = this._stamina;
    res.isExhausted = this._isExhausted;
    res.yaw = this._yaw;
    res.position = this._position;
    res.midPosition = this._hasMidPosition ? this._midPositionScratch : null;
    res.moveDirection = this._moveDirection;
    res.currentCell = this._hasCurrentCell ? this._currentCell : null;
    return res;
  }

  /**
   * Advances player movement, wall collision, facing rotation, and stamina.
   *
   * @param {number} deltaSec Frame delta in seconds (clamped to `maxDeltaSec`)
   * @param {{ forward?: number, strafe?: number, sprint?: boolean } | null} [inputState]
   * @param {{ forward?: { x: number, z: number }, right?: { x: number, z: number }, targetYaw?: number } | null} [basisVectors]
   * @param {{ rotationMode?: string, targetYaw?: number, turnSpeed?: number } | null} [options]
   * @returns {object} Reusable frame-state view (do not retain across frames; use `getSnapshot()` for persistence)
   */
  update(deltaSec, inputState = null, basisVectors = null, options = null) {
    if (this._disposed) {
      this._hasMidPosition = false;
      return this._populateUpdateResult(false, false);
    }

    if (!this._initialized) {
      this.initialize(this._playerGroup, this._maze);
    }

    const dt =
      typeof deltaSec === 'number' && Number.isFinite(deltaSec) && deltaSec > 0
        ? Math.min(deltaSec, this.config.maxDeltaSec)
        : 0;

    if (dt <= 0) {
      this._moved = false;
      this._isSprinting = false;
      this._actualSpeed = 0;
      this._hasMidPosition = false;
      this._moveDirection.x = 0;
      this._moveDirection.z = 0;
      return this._populateUpdateResult(false, false);
    }

    if (this._hazardSlowdownTimer > 0) {
      this._hazardSlowdownTimer = Math.max(0, this._hazardSlowdownTimer - dt);
      if (this._hazardSlowdownTimer <= 0) {
        this._hazardSpeedMultiplier = 1;
      }
    }

    if (this._movementLocked || options?.movementLocked) {
      this._moved = false;
      this._isSprinting = false;
      this._actualSpeed = 0;
      this._hasMidPosition = false;
      this._moveDirection.x = 0;
      this._moveDirection.z = 0;
      this._stepTraversalElevation(this._position.x, this._position.z, dt);
      this._stepStaminaRegen(dt);
      return this._populateUpdateResult(false, false);
    }

    const rawForward = clampFinite(inputState?.forward, -1, 1, 0);
    const rawStrafe = clampFinite(inputState?.strafe, -1, 1, 0);
    const wantsSprint = Boolean(inputState?.sprint);
    const inputMag = Math.hypot(rawForward, rawStrafe);

    const activeRotationMode = options?.rotationMode
      ? normalizeRotationMode(options.rotationMode, this._rotationMode)
      : this._rotationMode;
    const activeTurnSpeed = Number.isFinite(options?.turnSpeed)
      ? Math.max(0, options.turnSpeed)
      : this._turnSpeed;
    const explicitTargetYaw = Number.isFinite(options?.targetYaw)
      ? options.targetYaw
      : Number.isFinite(basisVectors?.targetYaw)
        ? basisVectors.targetYaw
        : null;

    if (inputMag <= this.config.inputDeadzone) {
      this._moved = false;
      this._isSprinting = false;
      this._actualSpeed = 0;
      this._moveDirection.x = 0;
      this._moveDirection.z = 0;
      this._stepTraversalElevation(this._position.x, this._position.z, dt);

      if (
        activeRotationMode === PLAYER_ROTATION_MODES.FOLLOW &&
        explicitTargetYaw !== null
      ) {
        this._rotateYawToward(explicitTargetYaw, dt, activeTurnSpeed);
      }

      this._stepStaminaRegen(dt);
      return this._populateUpdateResult(false, false);
    }

    const basis = this._resolveHorizontalBasis(basisVectors);
    const rawX = basis.fwdX * rawForward + basis.rightX * rawStrafe;
    const rawZ = basis.fwdZ * rawForward + basis.rightZ * rawStrafe;
    const rawMag = Math.hypot(rawX, rawZ);

    if (rawMag <= DIR_EPSILON) {
      this._moved = false;
      this._isSprinting = false;
      this._actualSpeed = 0;
      this._moveDirection.x = 0;
      this._moveDirection.z = 0;
      this._stepTraversalElevation(this._position.x, this._position.z, dt);
      this._stepStaminaRegen(dt);
      return this._populateUpdateResult(false, false);
    }

    const dirX = rawX / rawMag;
    const dirZ = rawZ / rawMag;
    this._moveDirection.x = dirX;
    this._moveDirection.z = dirZ;

    // Preserve partial analog deflection while preventing diagonal > 1 speed boost.
    const analogScale = Math.min(1, inputMag);

    if (
      this._isExhausted &&
      this._stamina >= this.config.exhaustionRecoveryThreshold
    ) {
      this._isExhausted = false;
    }

    const activePropColliders =
      this._propColliders || this._maze?.propColliders || null;
    const preSample = !this._verticalGroundingSuppressed
      ? sampleTraversableObstacleHeight(
          this._position.x,
          this._position.z,
          this.config.radius,
          activePropColliders,
          this.config.maxStepHeight,
          this._traversalSampleScratch
        )
      : null;
    const pipeSpeedScale = preSample?.onObstacle
      ? FALLING_PIPES_CONSTANTS?.traversalSpeedScale ?? 0.78
      : 1.0;

    const extraSpeedScale =
      typeof options?.extraSpeedScale === 'number' &&
      Number.isFinite(options.extraSpeedScale)
        ? clamp(options.extraSpeedScale, 0.1, 1.0)
        : 1.0;

    const canAttemptSprint =
      wantsSprint &&
      !this._isExhausted &&
      analogScale > 0.1 &&
      extraSpeedScale >= 0.999;
    const targetSpeed =
      (canAttemptSprint ? this.config.sprintSpeed : this.config.walkSpeed) *
      analogScale *
      this.getMovementSpeedMultiplier() *
      pipeSpeedScale *
      extraSpeedScale;
    const stepDist = Math.max(0, targetSpeed) * dt;
    const deltaX = dirX * stepDist;
    const deltaZ = dirZ * stepDist;

    const startX = this._position.x;
    const startZ = this._position.z;

    let nextX = startX + deltaX;
    let nextZ = startZ + deltaZ;
    let collided = false;
    let hitBoundary = false;

    this._hasMidPosition = false;

    if (this._maze?.grid) {
      this._collisionOptionsScratch.propColliders = activePropColliders;
      this._collisionOptionsScratch.ignorePropColliders =
        typeof options?.ignorePropColliders === 'boolean'
          ? options.ignorePropColliders
          : this._ignorePropColliders;
      this._collisionOptionsScratch.allowStepOver = !this._verticalGroundingSuppressed;
      this._collisionOptionsScratch.maxStepHeight = this.config.maxStepHeight;
      const moveRes = moveWithSubsteps(
        startX,
        startZ,
        deltaX,
        deltaZ,
        this._maze,
        this._collisionOptionsScratch
      );
      nextX = moveRes.x;
      nextZ = moveRes.z;
      collided = moveRes.collided;
      hitBoundary = moveRes.hitBoundary;
      if (moveRes.hasMidpoint) {
        this._hasMidPosition = true;
        this._midPositionScratch.x = moveRes.midX;
        this._midPositionScratch.y =
          this._useElevatorFloorHeight &&
          this._sceneryState &&
          !this._verticalGroundingSuppressed
            ? getElevatorFloorHeightAtWorld(
                moveRes.midX,
                moveRes.midZ,
                this._sceneryState
              ) + this._stepOverHeight
            : this._position.y;
        this._midPositionScratch.z = moveRes.midZ;
      }
    }

    const actualDistance = Math.hypot(nextX - startX, nextZ - startZ);
    const moved = actualDistance > MOVE_EPSILON;
    const actualSpeed = moved ? actualDistance / dt : 0;

    this._position.x = nextX;
    this._position.z = nextZ;
    this._stepTraversalElevation(nextX, nextZ, dt);
    this._moved = moved;
    this._actualSpeed = actualSpeed;

    if (this._playerGroup?.position) {
      this._playerGroup.position.set(
        this._position.x,
        this._position.y,
        this._position.z
      );
    }

    this._syncCurrentCell();

    if (activeRotationMode === PLAYER_ROTATION_MODES.FREE_LOOK) {
      const targetYaw = Math.atan2(-dirX, -dirZ);
      this._rotateYawToward(targetYaw, dt, activeTurnSpeed);
    } else if (activeRotationMode === PLAYER_ROTATION_MODES.FOLLOW) {
      const followYaw =
        explicitTargetYaw !== null
          ? explicitTargetYaw
          : Math.atan2(-basis.fwdX, -basis.fwdZ);
      this._rotateYawToward(followYaw, dt, activeTurnSpeed);
    }

    // Only drain stamina when sprint is active AND the player actually displaced.
    const sprintActive = canAttemptSprint && moved;
    this._isSprinting = sprintActive;

    if (sprintActive) {
      if (this._stamina > 0) {
        this._stamina = Math.max(
          0,
          this._stamina - this.config.staminaDrainRate * dt
        );
        this._recoveryTimer = this.config.recoveryDelay;
        if (this._stamina <= 0) {
          this._stamina = 0;
          this._isExhausted = true;
        }
      } else {
        this._isExhausted = true;
      }
    } else {
      this._stepStaminaRegen(dt);
    }

    return this._populateUpdateResult(collided, hitBoundary);
  }

  /**
   * Synchronizes coupled world-space displacement driven externally by a P05
   * hazard controller (e.g. RottenFurnitureController / FallingPipesController)
   * without running standard moveWithSubsteps again.
   */
  syncCoupledDisplacement(
    deltaSec = 0,
    worldDx = 0,
    worldDz = 0,
    targetYaw = null
  ) {
    if (this._disposed || !this._initialized) return false;

    const rawDt = Number.isFinite(deltaSec) ? Math.max(0, deltaSec) : 0;
    const dt = Math.min(rawDt, this.config.maxDeltaSec);
    const dx = Number.isFinite(worldDx) ? worldDx : 0;
    const dz = Number.isFinite(worldDz) ? worldDz : 0;

    const startX = this._position.x;
    const startZ = this._position.z;
    const nextX = startX + dx;
    const nextZ = startZ + dz;

    this._position.x = nextX;
    this._position.z = nextZ;
    this._stepTraversalElevation(nextX, nextZ, dt);

    const actualDistance = Math.hypot(nextX - startX, nextZ - startZ);
    const moved = actualDistance > MOVE_EPSILON;
    this._moved = moved;
    this._isSprinting = false;
    this._actualSpeed = moved && dt > 1e-6 ? actualDistance / dt : 0;
    this._hasMidPosition = false;

    if (moved) {
      this._moveDirection.x = (nextX - startX) / actualDistance;
      this._moveDirection.z = (nextZ - startZ) / actualDistance;
    } else {
      this._moveDirection.x = 0;
      this._moveDirection.z = 0;
    }

    if (Number.isFinite(targetYaw)) {
      if (dt > 0) {
        this._rotateYawToward(targetYaw, dt, this._turnSpeed);
      } else {
        this._yaw = normalizeAngle(targetYaw);
      }
    }

    if (this._playerGroup?.position) {
      this._playerGroup.position.set(
        this._position.x,
        this._position.y,
        this._position.z
      );
    }
    if (this._playerGroup?.rotation) {
      this._playerGroup.rotation.y = this._yaw;
    }

    this._syncCurrentCell();
    if (dt > 0) {
      this._stepStaminaRegen(dt);
    }
    return moved;
  }

  /**
   * Synchronizes PlayerController motion telemetry, stamina recovery, and
   * traversal grounding after an external coupled movement step (e.g.
   * RottenFurnitureController or FallingPipesController push/pull).
   */
  syncCoupledDisplacement(dt, worldDx = 0, worldDz = 0, yaw = undefined) {
    if (this._disposed) {
      return this._populateUpdateResult(false, false);
    }
    const clampedDt = clampFinite(dt, 0, this.config.maxDeltaSec, 0);
    const dx = Number.isFinite(worldDx) ? worldDx : 0;
    const dz = Number.isFinite(worldDz) ? worldDz : 0;
    const dist = Math.hypot(dx, dz);
    const moved = dist > MOVE_EPSILON;
    this._moved = moved;
    this._isSprinting = false;
    this._actualSpeed = moved && clampedDt > 1e-5 ? dist / clampedDt : 0;
    if (moved) {
      this._moveDirection.x = dx / dist;
      this._moveDirection.z = dz / dist;
    } else {
      this._moveDirection.x = 0;
      this._moveDirection.z = 0;
    }
    if (typeof yaw === 'number' && Number.isFinite(yaw)) {
      this.setYaw(yaw);
    }
    if (clampedDt > 0) {
      this._stepTraversalElevation(this._position.x, this._position.z, clampedDt);
      this._stepStaminaRegen(clampedDt);
    }
    this._syncCurrentCell();
    return this._populateUpdateResult(false, false);
  }

  /**
   * Immediately clears instantaneous motion state so releasing or interrupting
   * input stops player displacement on the spot without altering position/stamina.
   */
  resetInput() {
    this._moved = false;
    this._isSprinting = false;
    this._actualSpeed = 0;
    this._moveDirection.x = 0;
    this._moveDirection.z = 0;
  }

  /**
   * Returns a fresh, serializable runtime snapshot for HUD, autosave, or
   * WebGL context-loss restoration.
   */
  getSnapshot() {
    return {
      position: {
        x: this._position.x,
        y: this._position.y,
        z: this._position.z,
      },
      yaw: this._yaw,
      stamina: this._stamina,
      maxStamina: this.config.maxStamina,
      isExhausted: this._isExhausted,
      recoveryTimer: this._recoveryTimer,
      isSprinting: this._isSprinting,
      moved: this._moved,
      actualSpeed: this._actualSpeed,
      moveDirection: {
        x: this._moveDirection.x,
        z: this._moveDirection.z,
      },
      currentCell: this._hasCurrentCell
        ? { row: this._currentCell.row, col: this._currentCell.col }
        : null,
      rotationMode: this._rotationMode,
    };
  }

  /**
   * Validates and restores a previously captured runtime snapshot, ensuring
   * the restored world position is collision-safe inside the active maze.
   */
  restoreSnapshot(snapshot) {
    if (this._disposed || !snapshot || typeof snapshot !== 'object') {
      return null;
    }

    if (!this._initialized) {
      this.initialize(this._playerGroup, this._maze);
    }

    const posIn = snapshot.position || {};
    const rawX = Number.isFinite(posIn.x) ? posIn.x : this._position.x;
    const rawY = Number.isFinite(posIn.y) ? posIn.y : this._position.y;
    const rawZ = Number.isFinite(posIn.z) ? posIn.z : this._position.z;

    if (this._maze?.grid) {
      this._safeSpawnOptionsScratch.propColliders = this._propColliders;
      this._safeSpawnOptionsScratch.ignorePropColliders =
        this._ignorePropColliders;
      const safePos = resolveSafeSpawnPosition(
        rawX,
        rawZ,
        this._maze,
        this._safeSpawnOptionsScratch
      );
      this._position.x = safePos.x;
      this._position.z = safePos.z;
      const floorY = this._resolveFloorHeightAt(safePos.x, safePos.z);
      this._position.y =
        this._useElevatorFloorHeight &&
        this._sceneryState &&
        !this._verticalGroundingSuppressed
          ? floorY
          : rawY;
    } else {
      this._position.x = rawX;
      this._position.y = rawY;
      this._position.z = rawZ;
    }

    if (Number.isFinite(snapshot.yaw)) {
      this._yaw = normalizeAngle(snapshot.yaw);
    }

    this._stamina = clampFinite(
      snapshot.stamina,
      0,
      this.config.maxStamina,
      this._stamina
    );
    this._recoveryTimer = clampFinite(
      snapshot.recoveryTimer,
      0,
      this.config.recoveryDelay,
      0
    );

    if (this._stamina <= 0) {
      this._stamina = 0;
      this._isExhausted = true;
    } else if (this._stamina >= this.config.exhaustionRecoveryThreshold) {
      this._isExhausted = false;
    } else if (typeof snapshot.isExhausted === 'boolean') {
      this._isExhausted = snapshot.isExhausted;
    }

    this._isSprinting =
      Boolean(snapshot.isSprinting) && !this._isExhausted && this._stamina > 0;
    this._moved = false;
    this._actualSpeed = 0;
    this._moveDirection.x = 0;
    this._moveDirection.z = 0;

    if (snapshot.rotationMode !== undefined) {
      this._rotationMode = normalizeRotationMode(
        snapshot.rotationMode,
        this._rotationMode
      );
    }

    if (this._playerGroup?.position) {
      this._playerGroup.position.set(
        this._position.x,
        this._position.y,
        this._position.z
      );
    }
    if (this._playerGroup?.rotation) {
      this._playerGroup.rotation.y = this._yaw;
    }

    this.resetHazardModifiers();
    this.resetVerticalState();
    this._syncCurrentCell();
    return this.getSnapshot();
  }

  /**
   * Resets dynamic locomotion and stamina state. Pass `{ restoreSpawn: true }`
   * to also return the player to the initial transform captured at initialize().
   */
  reset(options = {}) {
    if (this._disposed) return;

    this.resetInput();
    this.resetHazardModifiers();
    this.resetVerticalState();
    this._movementLocked = false;
    this._verticalGroundingSuppressed = false;
    this._stamina = this.config.maxStamina;
    this._isExhausted = false;
    this._recoveryTimer = 0;

    if (options?.restoreSpawn) {
      this._position.x = this._initialSpawn.x;
      this._position.z = this._initialSpawn.z;
      this._position.y =
        this._useElevatorFloorHeight && this._sceneryState
          ? this._resolveFloorHeightAt(
              this._initialSpawn.x,
              this._initialSpawn.z
            )
          : this._initialSpawn.y;
      this._yaw = this._initialSpawn.yaw;

      if (this._playerGroup?.position) {
        this._playerGroup.position.set(
          this._position.x,
          this._position.y,
          this._position.z
        );
      }
      if (this._playerGroup?.rotation) {
        this._playerGroup.rotation.y = this._yaw;
      }
    }

    this._syncCurrentCell();
  }

  /**
   * Releases scene and maze references cleanly. Idempotent.
   */
  dispose() {
    if (this._disposed) return false;
    this._disposed = true;
    this._initialized = false;
    this._movementLocked = false;
    this.resetInput();
    this.resetHazardModifiers();
    this.resetVerticalState();
    this._playerGroup = null;
    this._maze = null;
    this._sceneryState = null;
    this._propColliders = null;
    this._hasCurrentCell = false;
    this._blockingCellsScratch.length = 0;
    this._collisionOptionsScratch.propColliders = null;
    this._collisionOptionsScratch.blockingCells = null;
    this._collisionOptionsScratch.out = null;
    this._safeSpawnOptionsScratch.propColliders = null;
    return true;
  }
}

export default PlayerController;
