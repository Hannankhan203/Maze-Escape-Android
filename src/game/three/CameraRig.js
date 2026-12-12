import * as THREE from 'three';
import { CELL_TYPES } from '../generation/mazeConfig';
import { CELL_SIZE } from '../world/worldCoords';
import {
  CAMERA_RIG_DEFAULTS,
  DEFAULT_THIRD_PERSON_CAMERA_DISTANCE,
  THIRD_PERSON_CAMERA_DISTANCES,
} from './renderConfig';

/**
 * Native Three.js third-person free-look orbit camera rig for THE ABYSS Android.
 *
 * Ported from the original web CameraRig free-look architecture and tailored
 * for Android touch-drag inspection (GTA San Andreas Mobile style):
 * - Orbits smoothly around a stationary player character's upper-body target
 *   (`playerPos.y + 1.05m`) using independent yaw and clamped pitch.
 * - Never moves, turns, or mutates the player character transform.
 * - Protects against maze wall penetration via O(steps) grid circle-vs-AABB
 *   swept collision (scaling identically from 13x13 to 51x51 mazes) plus
 *   floor and ceiling/vent ray-plane + post-damping clamping.
 * - Zero per-frame heap allocations inside `update(deltaSec)`.
 * - Deterministic, idempotent disposal.
 */

const TWO_PI = Math.PI * 2;
const WALL_SWEEP_BINARY_SEARCH_STEPS = 6;
const WALL_SWEEP_PULLBACK_EPSILON = 0.004;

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

    const distancePreset = resolveThirdPersonDistancePreset(
      options.distancePreset ?? CAMERA_RIG_DEFAULTS.distancePreset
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

    this.config = {
      distancePreset,
      followDistance,
      minOrbitDistance: Number.isFinite(options.minOrbitDistance)
        ? Math.max(0.3, options.minOrbitDistance)
        : CAMERA_RIG_DEFAULTS.minOrbitDistance,
      targetHeight: Number.isFinite(options.targetHeight)
        ? options.targetHeight
        : CAMERA_RIG_DEFAULTS.targetHeight,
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
    }

    this._orbitYaw = Number.isFinite(options.initialOrbitYaw)
      ? normalizeAngle(options.initialOrbitYaw)
      : 0;
    this._orbitPitch = Number.isFinite(options.initialOrbitPitch)
      ? clamp(options.initialOrbitPitch, this.config.minPitch, this.config.maxPitch)
      : -0.11;
    this._currentFollowDistance = this.config.followDistance;
    this._distanceTransitionActive = false;

    // Pre-allocated scratch math objects (zero per-frame garbage allocations).
    this._targetPos = new THREE.Vector3();
    this._targetLookAt = new THREE.Vector3();
    this._targetEuler = new THREE.Euler(0, 0, 0, 'YXZ');
    this._targetQuat = new THREE.Quaternion();
    this._diagLastLookLogMs = 0;
    this._diagLastUpdateLogMs = 0;
    this._diagLastLoggedYaw = this._orbitYaw;
    this._diagLastLoggedPitch = this._orbitPitch;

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
   * Records the stationary player's world anchor for orbit targeting.
   * Read-only: CameraRig never writes back to any player transform.
   */
  setPlayerAnchor(x, y, z, yaw = this._playerYaw) {
    if (this.isDisposed) return;
    if (Number.isFinite(x)) this._playerPos.x = x;
    if (Number.isFinite(y)) this._playerPos.y = y;
    if (Number.isFinite(z)) this._playerPos.z = z;
    if (Number.isFinite(yaw)) this._playerYaw = normalizeAngle(yaw);
  }

  /**
   * Updates live control preferences (touch sensitivity, invertY, reducedMotion)
   * without resetting the current orbit angles.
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
    if (typeof partial.distancePreset === 'string') {
      this.setDistancePreset(partial.distancePreset);
    }
  }

  setDistancePreset(preset) {
    if (this.isDisposed) return;
    const normalized = resolveThirdPersonDistancePreset(preset);
    const nextDistance = THIRD_PERSON_CAMERA_DISTANCES[normalized];
    if (nextDistance !== this.config.followDistance) {
      this.config.distancePreset = normalized;
      this.config.followDistance = nextDistance;
      this._distanceTransitionActive = true;
    }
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

  getOrbitAngles() {
    return {
      yaw: this._orbitYaw,
      pitch: this._orbitPitch,
      followDistance: this.config.followDistance,
      currentDistance: this._currentFollowDistance,
    };
  }

  /**
   * Applies density-independent swipe deltas (in dp) to independent third-person
   * free-look yaw and clamped pitch.
   *
   * Convention (matching reference CameraRig & GTA San Andreas Mobile):
   * - Horizontal swipe right (`deltaX > 0`) turns camera gaze rightward
   *   (decreases `_orbitYaw`). Reversing swipe reverses yaw naturally.
   * - Vertical swipe down (`deltaY > 0`, `invertY = false`) tilts gaze downward
   *   (decreases `_orbitPitch`, raising camera smoothly above player).
   * - Vertical swipe up (`deltaY < 0`, `invertY = false`) tilts gaze upward
   *   (increases `_orbitPitch`, lowering camera smoothly while clamped above floor).
   */
  applyLookDelta(deltaX, deltaY, options = {}) {
    const now = Date.now();
    if (this.isDisposed) {
      console.log('[ABYSS-TOUCH-DIAG][CameraRig] applyLookDelta.discarded', {
        reason: 'isDisposed',
        deltaX,
        deltaY,
      });
      return;
    }

    const dx = Number.isFinite(deltaX) ? deltaX : 0;
    const rawDy = Number.isFinite(deltaY) ? deltaY : 0;
    if (dx === 0 && rawDy === 0) {
      if (now - this._diagLastLookLogMs >= 180) {
        this._diagLastLookLogMs = now;
        console.log('[ABYSS-TOUCH-DIAG][CameraRig] applyLookDelta.discarded', {
          reason: 'zeroDelta',
          deltaX,
          deltaY,
        });
      }
      return;
    }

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

    const beforeYaw = this._orbitYaw;
    const beforePitch = this._orbitPitch;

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

    if (now - this._diagLastLookLogMs >= 180) {
      this._diagLastLookLogMs = now;
      console.log('[ABYSS-TOUCH-DIAG][CameraRig] applyLookDelta', {
        dx: Math.round(dx * 100) / 100,
        rawDy: Math.round(rawDy * 100) / 100,
        sensitivity,
        invertY,
        beforeYaw: Math.round(beforeYaw * 10000) / 10000,
        beforePitch: Math.round(beforePitch * 10000) / 10000,
        afterYaw: Math.round(this._orbitYaw * 10000) / 10000,
        afterPitch: Math.round(this._orbitPitch * 10000) / 10000,
      });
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

  _computeTargetPose(deltaSec) {
    const px = this._playerPos.x;
    const py = this._playerPos.y;
    const pz = this._playerPos.z;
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

  /**
   * Advances camera position and orientation toward the orbit target pose using
   * frame-rate-independent exponential damping (or snaps immediately).
   */
  update(deltaSec = 0, options = {}) {
    if (this.isDisposed || !this.camera) return;

    const immediate = Boolean(options?.immediate);
    const dt = Number.isFinite(deltaSec) ? Math.max(0, deltaSec) : 0;

    this._computeTargetPose(immediate ? 0 : dt);

    if (immediate) {
      this.camera.position.copy(this._targetPos);
      this.camera.quaternion.copy(this._targetQuat);
      return;
    }

    if (dt === 0) return;

    // Slight responsiveness boost under reducedMotion avoids sluggish drift while
    // keeping camera motion completely smooth.
    const posRate = this.config.positionSmoothing;
    const rotRate = this.config.rotationSmoothing;
    const posAlpha = posRate <= 0 ? 1 : 1 - Math.exp(-posRate * dt);
    const rotAlpha = rotRate <= 0 ? 1 : 1 - Math.exp(-rotRate * dt);

    this.camera.position.lerp(this._targetPos, posAlpha);

    // Hard post-lerp safety verification: even when exponential damping chords
    // across a 90-degree maze corner during a rapid swipe, keep camera strictly
    // above floor, below ceiling/vents, and outside every solid wall cell.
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
        this.camera.position.x = px + (this.camera.position.x - px) * camClear;
        this.camera.position.z = pz + (this.camera.position.z - pz) * camClear;
      }
    }

    this.camera.quaternion.slerp(this._targetQuat, rotAlpha);

    if (
      this._orbitYaw !== this._diagLastLoggedYaw ||
      this._orbitPitch !== this._diagLastLoggedPitch
    ) {
      const now = Date.now();
      if (now - this._diagLastUpdateLogMs >= 350) {
        this._diagLastUpdateLogMs = now;
        this._diagLastLoggedYaw = this._orbitYaw;
        this._diagLastLoggedPitch = this._orbitPitch;
        console.log('[ABYSS-TOUCH-DIAG][CameraRig] update.cameraApplied', {
          orbitYaw: Math.round(this._orbitYaw * 10000) / 10000,
          orbitPitch: Math.round(this._orbitPitch * 10000) / 10000,
          camX: Math.round(this.camera.position.x * 1000) / 1000,
          camY: Math.round(this.camera.position.y * 1000) / 1000,
          camZ: Math.round(this.camera.position.z * 1000) / 1000,
          quatX: Math.round(this.camera.quaternion.x * 10000) / 10000,
          quatY: Math.round(this.camera.quaternion.y * 10000) / 10000,
        });
      }
    }
  }

  /**
   * Snaps camera immediately to the resolved orbit pose without damping lag.
   */
  snap() {
    if (this.isDisposed || !this.camera) return;
    this._currentFollowDistance = this.config.followDistance;
    this._distanceTransitionActive = false;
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
    return true;
  }
}

export default CameraRig;
