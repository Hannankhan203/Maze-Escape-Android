import * as THREE from 'three';
import { VENTILATION_DUCT_CONSTANTS } from '../../../generation/hazardPlacement';
import { HAZARD_TYPES } from '../../../generation/hazardTypes';
import { CELL_TYPES } from '../../../generation/mazeConfig';
import { hasLineOfSightInMaze, moveWithSubsteps } from '../../../world/gridCollision';
import { hasUnobstructedPropLineOfSight } from '../../../world/propCollision';
import { CELL_SIZE, PLAYER_RADIUS } from '../../../world/worldCoords';
import { CAMERA_MODES } from '../../CameraRig';
import { VENTILATION_DUCT_ANIM_MODES } from '../../PlayerAnimator';
import { HAZARD_STATES } from '../HazardAgent';

export { VENTILATION_DUCT_ANIM_MODES };

export const VENTILATION_DUCT_STATES = Object.freeze({
  IDLE: 'idle',
  CLEARING: 'clearing',
  CLEARED: 'cleared',
});

export const VENTILATION_DUCT_ANIM_CONFIG = Object.freeze({
  clearDurationSec: 2.8,
  approachEndProgress: 0.14,
  braceEndProgress: 0.26,
  heave1EndProgress: 0.52,
  repositionEndProgress: 0.64,
  completionProgress: 0.86,
  releaseEndProgress: 0.94,
  maxReachDistance: 2.45,
  maxActiveBreakoutDistance: 3.15,
  safeEdgePad: 0.04,
  safeClearancePad: 0.01,
  followStepDistance: 0.65,
  soundEmitRange: 4.5,
});

const _tmpProjVec = new THREE.Vector3();
const SWEEP_SAMPLE_PROGRESS = [0.35, 0.7, 1.0];

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function smoothstep01(value) {
  const c = clamp(value, 0, 1);
  return c * c * (3 - 2 * c);
}

function shortestAngleDiff(targetAngle, currentAngle) {
  let diff = targetAngle - currentAngle;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  return diff;
}

export function computeVentilationDuctClearVisualProgress(animProgress) {
  const p = clamp(animProgress, 0, 1);
  const braceEnd = VENTILATION_DUCT_ANIM_CONFIG.braceEndProgress;
  const completeP = VENTILATION_DUCT_ANIM_CONFIG.completionProgress;
  if (p <= braceEnd) return 0;
  if (p >= completeP) return 1;
  return clamp((p - braceEnd) / Math.max(0.05, completeP - braceEnd), 0, 1);
}

/**
 * Controller managing grounded physical player clearing of collapsed VENTILATION_DUCT_COLLAPSE trunk.
 */
export class FallingVentilationDuctController {
  constructor(engine = null) {
    this.isDisposed = false;
    this.engine = engine;

    this._state = VENTILATION_DUCT_STATES.IDLE;
    this._activeHazard = null;
    this._elapsed = 0;
    this._duration = VENTILATION_DUCT_ANIM_CONFIG.clearDurationSec;
    this._progress = 0;
    this._clearingCommitted = false;
    this._needsApproach = false;
    this._targetYaw = 0;
    this._startYaw = 0;
    this._turnSign = 1;

    this._startPos = { x: 0, z: 0 };
    this._approachPos = { x: 0, z: 0 };
    this._startAnchor = { x: 0, z: 0 };
    this._followStepPos = { x: 0, z: 0 };
    this._hasFollowStep = false;
    this._approachLocalDir = { lx: -1, lz: 0 };
    this._stageCueFlags = {
      brace: false,
      scrapePrimary: false,
      scrapeSweep: false,
    };

    this._animatorPayload = {
      mode: VENTILATION_DUCT_ANIM_MODES.NONE,
      progress: 0,
      phase: 'idle',
      turnSign: 1,
      isFirstPerson: false,
      active: false,
    };

    // Preallocated scratches
    this._anchorOutScratch = { x: 0, y: VENTILATION_DUCT_CONSTANTS.fallenY, z: 0 };
    this._fallbackPoseScratch = { cx: 0, cz: 0, yaw: 0, halfW: 0.4, halfD: 0.6 };
    this._ptsScratch = [
      { x: 0, z: 0 },
      { x: 0, z: 0 },
      { x: 0, z: 0 },
      { x: 0, z: 0 },
      { x: 0, z: 0 },
    ];
    this._moveOptsScratch = {
      radius: PLAYER_RADIUS,
      propColliders: null,
      allowStepOver: true,
    };
    this._losOptsScratch = {
      ignoreOwnerId: null,
      ignoreTraversable: true,
    };
    this._candScratch = { x: 0, z: 0 };
    this._evalScratch = { x: 0, z: 0, lx: 0, lz: 0, distAnchor: 0, moveDist: 0 };
    this._bestEvalScratch = { x: 0, z: 0, lx: 0, lz: 0, distAnchor: 0, moveDist: 0 };
    this._approachOutScratch = {
      x: 0,
      z: 0,
      lx: 0,
      lz: 0,
      distAnchor: 0,
      moveDist: 0,
      approachLocalDir: { lx: -1, lz: 0 },
    };
    this._eligibilityOut = {
      ok: false,
      reason: 'unavailable',
      hazard: null,
      playerPos: null,
      anchor: null,
      origin: null,
      approach: null,
    };
    this._sampleLocalScratch = [
      { lx: 0, y: 0.24, lz: 0 },
      { lx: 0, y: 0.24, lz: 0 },
      { lx: 0, y: 0.24, lz: 0 },
      { lx: 0, y: 0.2, lz: 0 },
      { lx: 0, y: 0.28, lz: 0 },
      { lx: 0, y: 0.08, lz: 0.35 },
    ];
  }

  getStateName() {
    return this._state;
  }

  isActive() {
    return (
      this._state === VENTILATION_DUCT_STATES.CLEARING &&
      Boolean(this._activeHazard)
    );
  }

  isClearing() {
    return this.isActive();
  }

  getActiveHazard() {
    return this._activeHazard;
  }

  getInteractionSnapshot() {
    return {
      state: this._state,
      isClearing: this.isActive(),
      progress: Math.round(this._progress * 1000) / 1000,
      activeHazardId: this._activeHazard?.id || null,
    };
  }

  getAnimatorPayload() {
    if (!this.isActive()) {
      return null;
    }
    const p = this._progress;
    let phase = 'withdraw';
    if (p < VENTILATION_DUCT_ANIM_CONFIG.approachEndProgress) {
      phase = 'approach';
    } else if (p < VENTILATION_DUCT_ANIM_CONFIG.braceEndProgress) {
      phase = 'brace';
    } else if (p < VENTILATION_DUCT_ANIM_CONFIG.heave1EndProgress) {
      phase = 'heave_primary';
    } else if (p < VENTILATION_DUCT_ANIM_CONFIG.repositionEndProgress) {
      phase = 'reposition';
    } else if (p < VENTILATION_DUCT_ANIM_CONFIG.completionProgress) {
      phase = 'heave_sweep';
    } else if (p < VENTILATION_DUCT_ANIM_CONFIG.releaseEndProgress) {
      phase = 'release';
    }
    this._animatorPayload.mode = VENTILATION_DUCT_ANIM_MODES.CLEAR;
    this._animatorPayload.progress = p;
    this._animatorPayload.phase = phase;
    this._animatorPayload.turnSign = this._turnSign;
    this._animatorPayload.isFirstPerson =
      this.engine?.cameraRig?.getMode?.() === CAMERA_MODES.FIRST_PERSON;
    this._animatorPayload.active = true;
    return this._animatorPayload;
  }

  getFirstPersonEyeOffsetY() {
    if (
      this._state !== VENTILATION_DUCT_STATES.CLEARING ||
      !this._activeHazard
    ) {
      return 0;
    }
    const p = this._progress;
    const approachEnd = VENTILATION_DUCT_ANIM_CONFIG.approachEndProgress;
    const braceEnd = VENTILATION_DUCT_ANIM_CONFIG.braceEndProgress;
    const heave1End = VENTILATION_DUCT_ANIM_CONFIG.heave1EndProgress;
    const reposEnd = VENTILATION_DUCT_ANIM_CONFIG.repositionEndProgress;
    const completeP = VENTILATION_DUCT_ANIM_CONFIG.completionProgress;

    if (p < approachEnd) {
      return -0.07 * smoothstep01(p / Math.max(0.05, approachEnd));
    }
    if (p < braceEnd) {
      const u = smoothstep01((p - approachEnd) / Math.max(0.04, braceEnd - approachEnd));
      return lerp(-0.07, -0.36, u);
    }
    if (p < heave1End) {
      const u = clamp((p - braceEnd) / Math.max(0.05, heave1End - braceEnd), 0, 1);
      return lerp(-0.36, -0.24, Math.sin(u * Math.PI));
    }
    if (p < reposEnd) {
      const u = smoothstep01((p - heave1End) / Math.max(0.04, reposEnd - heave1End));
      return lerp(-0.36, -0.3, Math.sin(u * Math.PI));
    }
    if (p < completeP) {
      const u = clamp((p - reposEnd) / Math.max(0.05, completeP - reposEnd), 0, 1);
      return lerp(-0.36, -0.26, Math.sin(u * Math.PI));
    }
    const u = smoothstep01((p - completeP) / Math.max(0.04, 1 - completeP));
    return lerp(-0.36, 0, u);
  }

  _getDuctAnchor(hazard) {
    if (!hazard) return null;
    if (
      hazard.ductClearProgress > 0 &&
      typeof hazard.getVentilationDuctPoseAtProgress === 'function'
    ) {
      const pose = hazard.getVentilationDuctPoseAtProgress(hazard.ductClearProgress);
      this._anchorOutScratch.x = pose.cx;
      this._anchorOutScratch.y = VENTILATION_DUCT_CONSTANTS.fallenY;
      this._anchorOutScratch.z = pose.cz;
      return this._anchorOutScratch;
    }
    if (hazard.fallenDuctWorldPos) return hazard.fallenDuctWorldPos;
    if (typeof hazard.getInteractionAnchor === 'function') {
      return hazard.getInteractionAnchor();
    }
    return hazard.dangerWorldPos || hazard.worldPos || hazard.cellWorldPos || null;
  }

  _getDuctOrigin(hazard) {
    return hazard?.cellWorldPos || hazard?.worldPos || hazard?.dangerWorldPos || null;
  }

  _getMoveRadius() {
    return Number.isFinite(this.engine?.movementConfig?.radius)
      ? this.engine.movementConfig.radius
      : PLAYER_RADIUS;
  }

  _isPositionSafeFromDuct(
    hazard,
    x,
    z,
    radius = PLAYER_RADIUS,
    extraPad = VENTILATION_DUCT_ANIM_CONFIG.safeClearancePad
  ) {
    if (!hazard || !Number.isFinite(x) || !Number.isFinite(z)) return false;
    const origin = this._getDuctOrigin(hazard);
    if (!origin) return false;

    let cx;
    let cz;
    let yaw;
    let halfW;
    let halfD;
    if (typeof hazard.getVentilationDuctPoseAtProgress === 'function') {
      const pose = hazard.getVentilationDuctPoseAtProgress(
        hazard.ductClearProgress || 0
      );
      cx = pose.cx;
      cz = pose.cz;
      yaw = pose.yaw;
      halfW = pose.halfW;
      halfD = pose.halfD;
    } else {
      const baseYaw = Number.isFinite(hazard.ductYaw) ? hazard.ductYaw : 0;
      const cosB = Math.cos(baseYaw);
      const sinB = Math.sin(baseYaw);
      const sSign =
        Number.isFinite(hazard.sideSign) && hazard.sideSign !== 0
          ? Math.sign(hazard.sideSign)
          : 1;
      const lx = sSign * VENTILATION_DUCT_CONSTANTS.fallenLocalX;
      const lz = VENTILATION_DUCT_CONSTANTS.fallenLocalZ;
      cx = origin.x + lx * cosB + lz * sinB;
      cz = origin.z - lx * sinB + lz * cosB;
      const ry = Number.isFinite(hazard.aftermathYawOffset)
        ? hazard.aftermathYawOffset
        : sSign * VENTILATION_DUCT_CONSTANTS.fallenRy;
      yaw = baseYaw + ry;
      halfW = Number.isFinite(hazard.aftermathHalfW)
        ? hazard.aftermathHalfW
        : VENTILATION_DUCT_CONSTANTS.aftermathHalfW;
      halfD = Number.isFinite(hazard.aftermathHalfD)
        ? hazard.aftermathHalfD
        : VENTILATION_DUCT_CONSTANTS.aftermathHalfD;
    }

    const dx = x - cx;
    const dz = z - cz;
    const cosO = Math.cos(yaw);
    const sinO = Math.sin(yaw);
    const relX = dx * cosO - dz * sinO;
    const relZ = dx * sinO + dz * cosO;
    const clampedX = clamp(relX, -halfW, halfW);
    const clampedZ = clamp(relZ, -halfD, halfD);
    const dist = Math.hypot(relX - clampedX, relZ - clampedZ);
    const minClearance =
      Math.max(0, Number(radius) || 0) + Math.max(0, Number(extraPad) || 0);
    return dist > minClearance;
  }

  _getDuctPoseAtProgress(hazard, cp) {
    if (typeof hazard.getVentilationDuctPoseAtProgress === 'function') {
      return hazard.getVentilationDuctPoseAtProgress(cp);
    }
    const origin = this._getDuctOrigin(hazard);
    if (!origin) return null;
    const baseYaw = Number.isFinite(hazard.ductYaw) ? hazard.ductYaw : 0;
    const cosB = Math.cos(baseYaw);
    const sinB = Math.sin(baseYaw);
    const sSign =
      Number.isFinite(hazard.sideSign) && hazard.sideSign !== 0
        ? Math.sign(hazard.sideSign)
        : 1;
    const fallenLx = sSign * VENTILATION_DUCT_CONSTANTS.fallenLocalX;
    const fallenLz = VENTILATION_DUCT_CONSTANTS.fallenLocalZ;
    const clearedLx = sSign * VENTILATION_DUCT_CONSTANTS.clearedLocalX;
    const clearedLz = VENTILATION_DUCT_CONSTANTS.clearedLocalZ;
    const lx = lerp(fallenLx, clearedLx, cp);
    const lz = lerp(fallenLz, clearedLz, cp);
    this._fallbackPoseScratch.cx = origin.x + lx * cosB + lz * sinB;
    this._fallbackPoseScratch.cz = origin.z - lx * sinB + lz * cosB;
    this._fallbackPoseScratch.yaw =
      baseYaw +
      lerp(
        sSign * VENTILATION_DUCT_CONSTANTS.fallenRy,
        sSign * VENTILATION_DUCT_CONSTANTS.clearedRy,
        cp
      );
    this._fallbackPoseScratch.halfW = Number.isFinite(hazard.aftermathHalfW)
      ? hazard.aftermathHalfW
      : VENTILATION_DUCT_CONSTANTS.aftermathHalfW;
    this._fallbackPoseScratch.halfD = Number.isFinite(hazard.aftermathHalfD)
      ? hazard.aftermathHalfD
      : VENTILATION_DUCT_CONSTANTS.aftermathHalfD;
    return this._fallbackPoseScratch;
  }

  _isDuctSweepPathClear(hazard, maze, propColliders = null) {
    if (!hazard || !maze?.grid?.length) return false;
    const rows = maze.grid.length;
    const cols = Array.isArray(maze.grid[0]) ? maze.grid[0].length : 0;
    if (cols === 0) return false;

    const originX = -(cols * CELL_SIZE) / 2;
    const originZ = -(rows * CELL_SIZE) / 2;

    const colliders = Array.isArray(propColliders)
      ? propColliders
      : Array.isArray(propColliders?.colliders)
        ? propColliders.colliders
        : Array.isArray(propColliders?.descriptors)
          ? propColliders.descriptors
          : null;

    const pts = this._ptsScratch;

    for (let s = 0; s < SWEEP_SAMPLE_PROGRESS.length; s += 1) {
      const pose = this._getDuctPoseAtProgress(hazard, SWEEP_SAMPLE_PROGRESS[s]);
      if (!pose) return false;
      const cosO = Math.cos(pose.yaw);
      const sinO = Math.sin(pose.yaw);
      const iw = Math.max(0.08, pose.halfW * 0.85);
      const id = Math.max(0.12, pose.halfD * 0.85);

      pts[0].x = pose.cx;
      pts[0].z = pose.cz;
      pts[1].x = pose.cx + iw * cosO + id * sinO;
      pts[1].z = pose.cz - iw * sinO + id * cosO;
      pts[2].x = pose.cx - iw * cosO + id * sinO;
      pts[2].z = pose.cz + iw * sinO + id * cosO;
      pts[3].x = pose.cx + iw * cosO - id * sinO;
      pts[3].z = pose.cz - iw * sinO - id * cosO;
      pts[4].x = pose.cx - iw * cosO - id * sinO;
      pts[4].z = pose.cz + iw * sinO - id * cosO;

      for (let pIdx = 0; pIdx < pts.length; pIdx += 1) {
        const c = Math.floor((pts[pIdx].x - originX) / CELL_SIZE);
        const r = Math.floor((pts[pIdx].z - originZ) / CELL_SIZE);
        if (r < 0 || r >= rows || c < 0 || c >= cols) return false;
        if (maze.grid[r][c] !== CELL_TYPES.PATH) return false;
      }

      if (colliders) {
        for (let ci = 0; ci < colliders.length; ci += 1) {
          const col = colliders[ci];
          if (!col || col.enabled === false || col.traversable) continue;
          if (
            col.ownerId === hazard.id ||
            col.propId === hazard.id ||
            (typeof col.id === 'string' && col.id.startsWith(`${hazard.id}:`))
          ) {
            continue;
          }
          const colCx = Number.isFinite(col.cx) ? col.cx : col.x || 0;
          const colCz = Number.isFinite(col.cz) ? col.cz : col.z || 0;
          const isCircle =
            col.kind === 2 || col.kind === 'circle' || col.shape === 'circle';
          if (isCircle && Number.isFinite(col.radius)) {
            const dx = colCx - pose.cx;
            const dz = colCz - pose.cz;
            const relX = dx * cosO - dz * sinO;
            const relZ = dx * sinO + dz * cosO;
            const clampedX = clamp(relX, -iw, iw);
            const clampedZ = clamp(relZ, -id, id);
            if (Math.hypot(relX - clampedX, relZ - clampedZ) < col.radius * 0.85) {
              return false;
            }
          } else if (
            Number.isFinite(col.ux) &&
            Number.isFinite(col.uz) &&
            Number.isFinite(col.vx) &&
            Number.isFinite(col.vz)
          ) {
            const cHw = Number.isFinite(col.localHalfW)
              ? col.localHalfW
              : Number.isFinite(col.halfW)
                ? col.halfW
                : 0.4;
            const cHd = Number.isFinite(col.localHalfD)
              ? col.localHalfD
              : Number.isFinite(col.halfD)
                ? col.halfD
                : 0.4;
            for (let pIdx = 0; pIdx < pts.length; pIdx += 1) {
              const dx = pts[pIdx].x - colCx;
              const dz = pts[pIdx].z - colCz;
              const rx = dx * col.ux + dz * col.uz;
              const rz = dx * col.vx + dz * col.vz;
              if (Math.abs(rx) < cHw * 0.88 && Math.abs(rz) < cHd * 0.88) {
                return false;
              }
            }
          } else {
            const cHw = Number.isFinite(col.halfW) ? col.halfW : 0.4;
            const cHd = Number.isFinite(col.halfD) ? col.halfD : 0.4;
            const cYaw = Number.isFinite(col.yaw) ? col.yaw : 0;
            const cc = cYaw !== 0 ? Math.cos(cYaw) : 1;
            const cs = cYaw !== 0 ? Math.sin(cYaw) : 0;
            for (let pIdx = 0; pIdx < pts.length; pIdx += 1) {
              const dx = pts[pIdx].x - colCx;
              const dz = pts[pIdx].z - colCz;
              const rx = dx * cc - dz * cs;
              const rz = dx * cs + dz * cc;
              if (Math.abs(rx) < cHw * 0.88 && Math.abs(rz) < cHd * 0.88) {
                return false;
              }
            }
          }
        }
      }
    }
    return true;
  }

  _hasClearSightToDuct(fromX, fromZ, anchor, maze, propColliders, hazardId) {
    if (!anchor) return false;
    if (maze && !hasLineOfSightInMaze(fromX, fromZ, anchor.x, anchor.z, maze)) {
      return false;
    }
    if (propColliders) {
      this._losOptsScratch.ignoreOwnerId = hazardId;
      this._losOptsScratch.ignoreTraversable = true;
      if (
        !hasUnobstructedPropLineOfSight(
          fromX,
          fromZ,
          anchor.x,
          anchor.z,
          propColliders,
          this._losOptsScratch
        )
      ) {
        return false;
      }
    }
    return true;
  }

  _evaluateApproachCandidate(hazard, playerPos, targetPos, anchor, moveRadius, origin) {
    const maze = this.engine?._currentMaze;
    const propColliders = this.engine?._propCollisionIndex || null;
    if (!maze || !playerPos || !targetPos || !anchor || !origin) return null;

    const moveDist = Math.hypot(targetPos.x - playerPos.x, targetPos.z - playerPos.z);
    let curX = playerPos.x;
    let curZ = playerPos.z;

    this._moveOptsScratch.radius = moveRadius;
    this._moveOptsScratch.propColliders = propColliders;
    this._moveOptsScratch.allowStepOver = true;

    if (moveDist > 0.02) {
      const steps = Math.max(2, Math.min(10, Math.ceil(moveDist / 0.2)));
      for (let s = 1; s <= steps; s += 1) {
        const nextX = lerp(playerPos.x, targetPos.x, s / steps);
        const nextZ = lerp(playerPos.z, targetPos.z, s / steps);
        const res = moveWithSubsteps(
          curX,
          curZ,
          nextX - curX,
          nextZ - curZ,
          maze,
          this._moveOptsScratch
        );
        curX = res.x;
        curZ = res.z;
        if (!this._isPositionSafeFromDuct(hazard, curX, curZ, moveRadius)) {
          return null;
        }
      }
      if (Math.hypot(curX - targetPos.x, curZ - targetPos.z) > 0.38) {
        return null;
      }
    } else {
      const checkRes = moveWithSubsteps(curX, curZ, 0, 0, maze, this._moveOptsScratch);
      if (
        Math.hypot(checkRes.x - curX, checkRes.z - curZ) > 0.05 ||
        !this._isPositionSafeFromDuct(hazard, checkRes.x, checkRes.z, moveRadius)
      ) {
        return null;
      }
    }

    const yaw = Number.isFinite(hazard.ductYaw) ? hazard.ductYaw : 0;
    const cos = Math.cos(yaw);
    const sin = Math.sin(yaw);
    const dx = curX - origin.x;
    const dz = curZ - origin.z;
    const lx = dx * cos - dz * sin;
    const lz = dx * sin + dz * cos;

    const distAnchor = Math.hypot(curX - anchor.x, curZ - anchor.z);
    if (distAnchor > VENTILATION_DUCT_ANIM_CONFIG.maxReachDistance + 0.08) {
      return null;
    }

    if (
      !this._hasClearSightToDuct(
        curX,
        curZ,
        anchor,
        maze,
        propColliders,
        hazard.id
      )
    ) {
      return null;
    }

    this._evalScratch.x = curX;
    this._evalScratch.z = curZ;
    this._evalScratch.lx = lx;
    this._evalScratch.lz = lz;
    this._evalScratch.distAnchor = distAnchor;
    this._evalScratch.moveDist = Math.hypot(curX - playerPos.x, curZ - playerPos.z);
    return this._evalScratch;
  }

  _resolveSafeApproachTarget(hazard, playerPos) {
    const anchor = this._getDuctAnchor(hazard);
    const origin = this._getDuctOrigin(hazard);
    const maze = this.engine?._currentMaze;
    if (!hazard || !playerPos || !anchor || !origin || !maze) {
      return null;
    }

    const moveRadius = this._getMoveRadius();
    const yaw = Number.isFinite(hazard.ductYaw) ? hazard.ductYaw : 0;
    const cos = Math.cos(yaw);
    const sin = Math.sin(yaw);
    const sSign =
      Number.isFinite(hazard.sideSign) && hazard.sideSign !== 0
        ? Math.sign(hazard.sideSign)
        : 1;

    const halfW = Number.isFinite(hazard.aftermathHalfW)
      ? hazard.aftermathHalfW
      : VENTILATION_DUCT_CONSTANTS.aftermathHalfW;
    const halfD = Number.isFinite(hazard.aftermathHalfD)
      ? hazard.aftermathHalfD
      : VENTILATION_DUCT_CONSTANTS.aftermathHalfD;
    const ry = Number.isFinite(hazard.aftermathYawOffset)
      ? hazard.aftermathYawOffset
      : sSign * VENTILATION_DUCT_CONSTANTS.fallenRy;
    const extentX = Math.abs(Math.cos(ry)) * halfW + Math.abs(Math.sin(ry)) * halfD;
    const extentZ = Math.abs(Math.sin(ry)) * halfW + Math.abs(Math.cos(ry)) * halfD;

    const fallenLx = sSign * VENTILATION_DUCT_CONSTANTS.fallenLocalX;
    const fallenLz = VENTILATION_DUCT_CONSTANTS.fallenLocalZ;

    const openSideLx =
      fallenLx - sSign * (extentX + moveRadius + VENTILATION_DUCT_ANIM_CONFIG.safeEdgePad);
    const widerSideLx = openSideLx - sSign * 0.22;
    const frontLz =
      fallenLz + extentZ + moveRadius + VENTILATION_DUCT_ANIM_CONFIG.safeEdgePad;
    const backLz =
      fallenLz - extentZ - moveRadius - VENTILATION_DUCT_ANIM_CONFIG.safeEdgePad;

    let hasBest = false;
    let bestScore = -Infinity;
    const totalCount = 12;

    for (let i = 0; i < totalCount; i += 1) {
      const isFallback = i === totalCount - 1;
      if (isFallback) {
        this._candScratch.x = playerPos.x;
        this._candScratch.z = playerPos.z;
      } else {
        let lx = openSideLx;
        let lz = fallenLz;
        if (i === 0) {
          lx = openSideLx;
          lz = fallenLz;
        } else if (i === 1) {
          lx = openSideLx;
          lz = fallenLz + 0.3;
        } else if (i === 2) {
          lx = openSideLx;
          lz = fallenLz - 0.28;
        } else if (i === 3) {
          lx = widerSideLx;
          lz = fallenLz;
        } else if (i === 4) {
          lx = widerSideLx;
          lz = fallenLz + 0.36;
        } else if (i === 5) {
          lx = sSign * 0.45;
          lz = frontLz;
        } else if (i === 6) {
          lx = 0;
          lz = frontLz;
        } else if (i === 7) {
          lx = -sSign * 0.35;
          lz = frontLz;
        } else if (i === 8) {
          lx = sSign * 0.45;
          lz = backLz;
        } else if (i === 9) {
          lx = 0;
          lz = backLz;
        } else if (i === 10) {
          lx = -sSign * 0.35;
          lz = backLz;
        }
        this._candScratch.x = origin.x + lx * cos + lz * sin;
        this._candScratch.z = origin.z - lx * sin + lz * cos;
      }

      const evaluated = this._evaluateApproachCandidate(
        hazard,
        playerPos,
        this._candScratch,
        anchor,
        moveRadius,
        origin
      );
      if (!evaluated) continue;

      const idealErr = Math.abs(evaluated.distAnchor - 0.98);
      const isSideLane = (evaluated.lx - fallenLx) * sSign < -extentX * 0.5;
      const score =
        100 -
        idealErr * 32 -
        evaluated.moveDist * 5 +
        (isSideLane ? 10 : 0) -
        (isFallback ? 8 : 0);
      if (score > bestScore) {
        bestScore = score;
        hasBest = true;
        this._bestEvalScratch.x = evaluated.x;
        this._bestEvalScratch.z = evaluated.z;
        this._bestEvalScratch.lx = evaluated.lx;
        this._bestEvalScratch.lz = evaluated.lz;
        this._bestEvalScratch.distAnchor = evaluated.distAnchor;
        this._bestEvalScratch.moveDist = evaluated.moveDist;
      }
    }

    if (!hasBest) return null;

    const dirX = this._bestEvalScratch.lx - fallenLx;
    const dirZ = this._bestEvalScratch.lz - fallenLz;
    const len = Math.hypot(dirX, dirZ);
    if (len > 1e-4) {
      this._approachOutScratch.approachLocalDir.lx = dirX / len;
      this._approachOutScratch.approachLocalDir.lz = dirZ / len;
    } else {
      this._approachOutScratch.approachLocalDir.lx = -sSign;
      this._approachOutScratch.approachLocalDir.lz = 0;
    }

    this._approachOutScratch.x = this._bestEvalScratch.x;
    this._approachOutScratch.z = this._bestEvalScratch.z;
    this._approachOutScratch.lx = this._bestEvalScratch.lx;
    this._approachOutScratch.lz = this._bestEvalScratch.lz;
    this._approachOutScratch.distAnchor = this._bestEvalScratch.distAnchor;
    this._approachOutScratch.moveDist = this._bestEvalScratch.moveDist;
    return this._approachOutScratch;
  }

  _findReachableCollapsedDuct(playerPos = null) {
    const pos = playerPos || this.engine?._playerWorldPos;
    const hazards = this.engine?.hazardManager?.getHazards?.();
    if (!pos || !Array.isArray(hazards)) return null;

    let bestHaz = null;
    let bestDist = Infinity;
    for (let i = 0; i < hazards.length; i += 1) {
      const h = hazards[i];
      if (
        h &&
        h.type === HAZARD_TYPES.VENTILATION_DUCT_COLLAPSE &&
        !h.isDisposed &&
        (h.state === HAZARD_STATES.DISABLED || h.isPermanentlyCollapsed) &&
        !h.isAftermathCleared
      ) {
        const anchor = this._getDuctAnchor(h);
        if (!anchor) continue;
        const d = Math.hypot(pos.x - anchor.x, pos.z - anchor.z);
        if (d <= VENTILATION_DUCT_ANIM_CONFIG.maxReachDistance + 0.5 && d < bestDist) {
          bestDist = d;
          bestHaz = h;
        }
      }
    }
    return bestHaz;
  }

  _evaluateStartEligibility(hazard = null, options = null) {
    const out = this._eligibilityOut;
    out.ok = false;
    out.hazard = null;
    out.playerPos = null;
    out.anchor = null;
    out.origin = null;
    out.approach = null;

    if (
      this.isDisposed ||
      !this.engine ||
      this.engine.isGameOver ||
      this.engine.hasWon ||
      this.engine.isPaused
    ) {
      out.reason = 'unavailable';
      return out;
    }
    if (this._state === VENTILATION_DUCT_STATES.CLEARING) {
      out.reason = 'already_active';
      return out;
    }
    if (
      this.engine.isHidingBlockingHazardInteraction?.() ||
      this.engine.hidingSpotManager?.isPlayerHiding?.()
    ) {
      out.reason = 'hiding';
      return out;
    }
    if (
      this.engine.rubbleController?.isActive?.() ||
      this.engine.furnitureController?.isActive?.() ||
      this.engine.pipesController?.isActive?.() ||
      this.engine.steamRepairController?.isActive?.() ||
      this.engine.electricalWiringController?.isActive?.() ||
      this.engine.floorGrateController?.isActive?.() ||
      this.engine.wallCollapseController?.isActive?.() ||
      this.engine.waterTankController?.isActive?.() ||
      this.engine.suspendedMachineryController?.isActive?.()
    ) {
      out.reason = 'busy_other_controller';
      return out;
    }

    const playerPos = options?.playerWorldPos || this.engine._playerWorldPos;
    const activeHaz = hazard || this._findReachableCollapsedDuct(playerPos);
    if (!activeHaz) {
      out.reason = 'no_target';
      return out;
    }
    const isCollapsed =
      activeHaz.state === HAZARD_STATES.DISABLED || activeHaz.isPermanentlyCollapsed;
    if (
      activeHaz.type !== HAZARD_TYPES.VENTILATION_DUCT_COLLAPSE ||
      activeHaz.isDisposed ||
      !isCollapsed ||
      activeHaz.isAftermathCleared ||
      Number(activeHaz.ductClearProgress) >= 0.99
    ) {
      out.reason = 'invalid_target';
      return out;
    }

    const anchor = this._getDuctAnchor(activeHaz);
    const origin = this._getDuctOrigin(activeHaz);
    if (!playerPos || !anchor || !origin) {
      out.reason = 'missing_context';
      return out;
    }

    const moveRadius = this._getMoveRadius();
    if (!this._isPositionSafeFromDuct(activeHaz, playerPos.x, playerPos.z, moveRadius)) {
      out.reason = 'inside_fallen_duct';
      return out;
    }

    const distAnchor = Math.hypot(playerPos.x - anchor.x, playerPos.z - anchor.z);
    if (distAnchor > 2.25) {
      out.reason = 'out_of_range';
      return out;
    }

    const maze = this.engine._currentMaze;
    const propColliders =
      options?.propColliders !== undefined
        ? options.propColliders
        : this.engine._propCollisionIndex || null;
    if (!this._isDuctSweepPathClear(activeHaz, maze, propColliders)) {
      out.reason = 'path_blocked';
      return out;
    }
    if (
      !this._hasClearSightToDuct(
        playerPos.x,
        playerPos.z,
        anchor,
        maze,
        propColliders,
        activeHaz.id
      )
    ) {
      out.reason = 'blocked_los';
      return out;
    }

    const approach = this._resolveSafeApproachTarget(activeHaz, playerPos);
    if (!approach) {
      out.reason = 'no_safe_position';
      return out;
    }

    out.ok = true;
    out.reason = 'ok';
    out.hazard = activeHaz;
    out.playerPos = playerPos;
    out.anchor = anchor;
    out.origin = origin;
    out.approach = approach;
    return out;
  }

  canStartClear(hazard = null, options = null) {
    return this._evaluateStartEligibility(hazard, options).ok;
  }

  canQuickStart(ndc = null) {
    if (this.isDisposed || !this.engine || this.isActive()) {
      return false;
    }
    const eligibility = this._evaluateStartEligibility(null, null);
    if (!eligibility.ok || !eligibility.hazard) {
      return false;
    }

    const camera = this.engine.camera || this.engine.cameraRig?.camera || null;
    if (!camera || !ndc || (!Number.isFinite(ndc.x) && !Number.isFinite(ndc.y))) {
      return true;
    }

    const clickX = Number.isFinite(ndc.x) ? ndc.x : 0;
    const clickY = Number.isFinite(ndc.y) ? ndc.y : 0;
    const haz = eligibility.hazard;
    const origin = eligibility.origin;
    const yaw = Number.isFinite(haz.ductYaw) ? haz.ductYaw : 0;
    const cos = Math.cos(yaw);
    const sin = Math.sin(yaw);
    const sSign =
      Number.isFinite(haz.sideSign) && haz.sideSign !== 0 ? Math.sign(haz.sideSign) : 1;
    const livePose =
      typeof haz.getVentilationDuctPoseAtProgress === 'function'
        ? haz.getVentilationDuctPoseAtProgress(haz.ductClearProgress || 0)
        : null;
    const fx = livePose ? livePose.lx : sSign * VENTILATION_DUCT_CONSTANTS.fallenLocalX;
    const fz = livePose ? livePose.lz : VENTILATION_DUCT_CONSTANTS.fallenLocalZ;

    const sampleLocal = this._sampleLocalScratch;
    sampleLocal[0].lx = fx;
    sampleLocal[0].lz = fz;
    sampleLocal[1].lx = fx;
    sampleLocal[1].lz = fz - 0.56;
    sampleLocal[2].lx = fx;
    sampleLocal[2].lz = fz + 0.56;
    sampleLocal[3].lx = fx - sSign * 0.26;
    sampleLocal[3].lz = fz;
    sampleLocal[4].lx = fx + sSign * 0.26;
    sampleLocal[4].lz = fz;
    sampleLocal[5].lx = sSign * 0.58;

    let minNdcDist = Infinity;
    for (let i = 0; i < sampleLocal.length; i += 1) {
      const s = sampleLocal[i];
      const wx = origin.x + s.lx * cos + s.lz * sin;
      const wz = origin.z - s.lx * sin + s.lz * cos;
      _tmpProjVec.set(wx, s.y, wz).project(camera);
      if (_tmpProjVec.z < -1 || _tmpProjVec.z > 1) continue;
      const d = Math.hypot(_tmpProjVec.x - clickX, _tmpProjVec.y - clickY);
      if (d < minNdcDist) minNdcDist = d;
    }

    if (minNdcDist <= 0.45) {
      return true;
    }

    if (Math.abs(clickX) <= 0.2 && Math.abs(clickY) <= 0.2) {
      let minCenterDist = Infinity;
      for (let i = 0; i < sampleLocal.length; i += 1) {
        const s = sampleLocal[i];
        const wx = origin.x + s.lx * cos + s.lz * sin;
        const wz = origin.z - s.lx * sin + s.lz * cos;
        _tmpProjVec.set(wx, s.y, wz).project(camera);
        if (_tmpProjVec.z < -1 || _tmpProjVec.z > 1) continue;
        const d = Math.hypot(_tmpProjVec.x, _tmpProjVec.y);
        if (d < minCenterDist) minCenterDist = d;
      }
      if (minCenterDist <= 0.52) {
        return true;
      }
    }

    return false;
  }

  tryStartClear(hazard = null) {
    const eligibility = this._evaluateStartEligibility(hazard, null);
    if (!eligibility.ok) {
      return { handled: false, reason: eligibility.reason };
    }

    const { hazard: activeHaz, playerPos, anchor, origin, approach } = eligibility;

    this._state = VENTILATION_DUCT_STATES.CLEARING;
    this._activeHazard = activeHaz;
    this._elapsed = 0;
    this._duration = VENTILATION_DUCT_ANIM_CONFIG.clearDurationSec;
    this._progress = 0;
    this._clearingCommitted = false;

    this._startPos.x = playerPos.x;
    this._startPos.z = playerPos.z;
    this._approachPos.x = approach.x;
    this._approachPos.z = approach.z;
    this._startAnchor.x = anchor.x;
    this._startAnchor.z = anchor.z;
    this._approachLocalDir.lx = approach.approachLocalDir.lx;
    this._approachLocalDir.lz = approach.approachLocalDir.lz;
    this._needsApproach = approach.moveDist > 0.03;
    this._followStepPos.x = approach.x;
    this._followStepPos.z = approach.z;
    this._hasFollowStep = true;
    this._stageCueFlags.brace = false;
    this._stageCueFlags.scrapePrimary = false;
    this._stageCueFlags.scrapeSweep = false;

    const sSign =
      Number.isFinite(activeHaz.sideSign) && activeHaz.sideSign !== 0
        ? Math.sign(activeHaz.sideSign)
        : 1;
    const pose0 = activeHaz.getVentilationDuctPoseAtProgress?.(0);
    const pose1 = activeHaz.getVentilationDuctPoseAtProgress?.(1);
    const faceDx = anchor.x - approach.x;
    const faceDz = anchor.z - approach.z;
    let resolvedTurnSign = sSign;
    if (pose0 && pose1) {
      const pushDx = pose1.cx - pose0.cx;
      const pushDz = pose1.cz - pose0.cz;
      const cross = faceDx * pushDz - faceDz * pushDx;
      if (Math.abs(cross) > 0.04) {
        resolvedTurnSign = Math.sign(cross);
      }
    }
    this._turnSign = resolvedTurnSign;
    this._targetYaw = Math.atan2(-faceDx, -faceDz);
    this._startYaw =
      this.engine._playerGroup?.rotation?.y ??
      this.engine.cameraRig?.getCharacterDirection?.()?.yaw ??
      this._targetYaw;

    const colChanged = activeHaz.setDuctClearProgress?.(0, this._approachLocalDir);
    if (colChanged) {
      this.engine._syncHazardColliders?.({ allowPushOut: false });
    }
    this.engine.syncPlayerVisibility?.();
    this.engine._notifyStealthChange?.(true);

    return {
      handled: true,
      action: 'clear_duct',
      hazard: activeHaz,
      isClearing: true,
      clearAftermath: false,
      emitSoundRange: 0,
      origin,
    };
  }

  onMovementInput(hasMovementInput = false) {
    if (!hasMovementInput) return false;
    if (this._state === VENTILATION_DUCT_STATES.CLEARING) {
      this.interruptClear({ immediate: false, reason: 'movement' });
      return true;
    }
    return false;
  }

  interruptClear(options = null) {
    const immediate = Boolean(options?.immediate);
    const reason = options?.reason || 'interrupted';
    if (this._state !== VENTILATION_DUCT_STATES.CLEARING && !this._activeHazard) {
      this._state = VENTILATION_DUCT_STATES.IDLE;
      this._progress = 0;
      return false;
    }

    const prevHazard = this._activeHazard;
    const wasCommitted = this._clearingCommitted;

    if (prevHazard && !prevHazard.isDisposed && !wasCommitted) {
      const revertedCol = prevHazard.setDuctClearProgress?.(0);
      if (revertedCol) {
        this.engine?._syncHazardColliders?.({ allowPushOut: false });
      }
    }
    if (!wasCommitted || immediate) {
      this.engine?.audioEngine?.stopDuctClearingCues?.({ immediate });
    }

    this._state = VENTILATION_DUCT_STATES.IDLE;
    this._activeHazard = null;
    this._elapsed = 0;
    this._progress = 0;
    this._clearingCommitted = false;
    this._needsApproach = false;
    this._hasFollowStep = false;
    this._stageCueFlags.brace = false;
    this._stageCueFlags.scrapePrimary = false;
    this._stageCueFlags.scrapeSweep = false;
    this._animatorPayload.mode = VENTILATION_DUCT_ANIM_MODES.NONE;
    this._animatorPayload.progress = 0;
    this._animatorPayload.phase = 'idle';
    this._animatorPayload.active = false;

    if (this.engine?._motionSample) {
      this.engine._motionSample.ventilationDuct = null;
    }
    if (immediate) {
      this.engine?._playerAnimator?.clearVentilationDuctState?.();
    }
    const playerPos = this.engine?._playerWorldPos;
    if (this.engine?.cameraRig && playerPos) {
      this.engine.cameraRig.setPlayerPosition(playerPos.x, playerPos.y, playerPos.z);
    }
    this.engine?.syncPlayerVisibility?.();
    this.engine?._notifyStealthChange?.(true);
    return { interrupted: true, reason, committed: wasCommitted };
  }

  _commitClear(hazard) {
    if (this._clearingCommitted || !hazard || hazard.isDisposed) return false;
    this._clearingCommitted = true;

    hazard.setDuctClearProgress?.(1, this._approachLocalDir);
    hazard.clearAftermath?.();

    this.engine?._syncHazardColliders?.({ allowPushOut: false });
    const anchor = this._getDuctAnchor(hazard) || this.engine?._playerWorldPos;
    if (anchor) {
      this.engine?.emitSound?.(
        anchor,
        VENTILATION_DUCT_ANIM_CONFIG.soundEmitRange,
        0.5
      );
      this.engine?.audioEngine?.onHazardInteraction?.(
        'clear_duct',
        hazard.type,
        anchor
      );
    }
    this.engine?._notifyStealthChange?.(true);
    return true;
  }

  update(delta = 0) {
    if (this.isDisposed || !this.engine) return;
    if (this._state !== VENTILATION_DUCT_STATES.CLEARING) return;

    const dt = Number.isFinite(delta) ? Math.max(0, Math.min(0.1, delta)) : 0;
    const haz = this._activeHazard;
    const playerPos = this.engine._playerWorldPos;
    const maze = this.engine._currentMaze;

    if (
      !haz ||
      haz.isDisposed ||
      !playerPos ||
      !maze ||
      this.engine.isGameOver ||
      this.engine.hasWon ||
      this.engine.isPaused
    ) {
      this.interruptClear({ immediate: true, reason: 'invalid_state' });
      return;
    }

    const isStillCollapsed =
      haz.state === HAZARD_STATES.DISABLED || haz.isPermanentlyCollapsed;
    if (!this._clearingCommitted && (!isStillCollapsed || haz.isAftermathCleared)) {
      this.interruptClear({ immediate: true, reason: 'hazard_state_changed' });
      return;
    }

    const anchor = this._getDuctAnchor(haz);
    if (!anchor) {
      this.interruptClear({ immediate: true, reason: 'missing_anchor' });
      return;
    }

    const moveRadius = this._getMoveRadius();
    const currentDist = Math.hypot(playerPos.x - anchor.x, playerPos.z - anchor.z);
    if (currentDist > VENTILATION_DUCT_ANIM_CONFIG.maxActiveBreakoutDistance) {
      this.interruptClear({ immediate: false, reason: 'out_of_range' });
      return;
    }

    if (
      !this._clearingCommitted &&
      !this._isPositionSafeFromDuct(haz, playerPos.x, playerPos.z, moveRadius)
    ) {
      this.interruptClear({ immediate: true, reason: 'entered_fallen_duct' });
      return;
    }

    this._elapsed += dt;
    this._progress = clamp(this._elapsed / Math.max(0.1, this._duration), 0, 1);

    const approachEnd = VENTILATION_DUCT_ANIM_CONFIG.approachEndProgress;
    const braceEnd = VENTILATION_DUCT_ANIM_CONFIG.braceEndProgress;
    const heave1End = VENTILATION_DUCT_ANIM_CONFIG.heave1EndProgress;
    const reposEnd = VENTILATION_DUCT_ANIM_CONFIG.repositionEndProgress;
    const completeP = VENTILATION_DUCT_ANIM_CONFIG.completionProgress;

    if (!this._stageCueFlags.brace && this._progress >= approachEnd + 0.07) {
      this._stageCueFlags.brace = true;
      this.engine?.audioEngine?.onDuctClearingStage?.('brace', anchor);
    }
    if (!this._stageCueFlags.scrapePrimary && this._progress >= braceEnd + 0.045) {
      this._stageCueFlags.scrapePrimary = true;
      this.engine?.audioEngine?.onDuctClearingStage?.('scrape_primary', anchor);
    }
    if (!this._stageCueFlags.scrapeSweep && this._progress >= reposEnd + 0.035) {
      this._stageCueFlags.scrapeSweep = true;
      this.engine?.audioEngine?.onDuctClearingStage?.('scrape_sweep', anchor);
    }

    const clearVisualProgress = computeVentilationDuctClearVisualProgress(this._progress);
    if (!this._clearingCommitted) {
      const colChanged = haz.setDuctClearProgress?.(
        clearVisualProgress,
        this._approachLocalDir
      );
      if (colChanged) {
        this.engine._syncHazardColliders?.({ allowPushOut: false });
      }
    }

    const approachT = smoothstep01(this._progress / Math.max(0.05, approachEnd));
    let desiredX = null;
    let desiredZ = null;

    if (this._needsApproach && this._progress <= braceEnd) {
      desiredX = lerp(this._startPos.x, this._approachPos.x, approachT);
      desiredZ = lerp(this._startPos.z, this._approachPos.z, approachT);
    } else if (
      this._hasFollowStep &&
      this._progress >= braceEnd &&
      this._progress <= completeP
    ) {
      const livePose =
        typeof haz.getVentilationDuctPoseAtProgress === 'function'
          ? haz.getVentilationDuctPoseAtProgress(clearVisualProgress)
          : null;
      if (livePose) {
        let deltaX = livePose.cx - this._startAnchor.x;
        let deltaZ = livePose.cz - this._startAnchor.z;
        const maxTravel = VENTILATION_DUCT_ANIM_CONFIG.followStepDistance;
        const deltaLen = Math.hypot(deltaX, deltaZ);
        if (deltaLen > maxTravel && deltaLen > 1e-4) {
          const s = maxTravel / deltaLen;
          deltaX *= s;
          deltaZ *= s;
        }
        let followGain;
        if (this._progress < heave1End) {
          followGain = lerp(
            0.66,
            0.84,
            smoothstep01((this._progress - braceEnd) / Math.max(0.05, heave1End - braceEnd))
          );
        } else if (this._progress < reposEnd) {
          followGain = lerp(
            0.84,
            0.95,
            smoothstep01((this._progress - heave1End) / Math.max(0.04, reposEnd - heave1End))
          );
        } else {
          followGain = lerp(
            0.95,
            1.0,
            smoothstep01((this._progress - reposEnd) / 0.14)
          );
        }
        desiredX = this._approachPos.x + deltaX * followGain;
        desiredZ = this._approachPos.z + deltaZ * followGain;
        this._followStepPos.x = desiredX;
        this._followStepPos.z = desiredZ;
      }
    }

    if (desiredX !== null && desiredZ !== null) {
      const stepDx = desiredX - playerPos.x;
      const stepDz = desiredZ - playerPos.z;
      if (Math.hypot(stepDx, stepDz) > 1e-4) {
        this._moveOptsScratch.radius = moveRadius;
        this._moveOptsScratch.propColliders = this.engine._propCollisionIndex || null;
        this._moveOptsScratch.allowStepOver = true;
        const res = moveWithSubsteps(
          playerPos.x,
          playerPos.z,
          stepDx,
          stepDz,
          maze,
          this._moveOptsScratch
        );
        if (
          this._clearingCommitted ||
          this._isPositionSafeFromDuct(haz, res.x, res.z, moveRadius)
        ) {
          playerPos.x = res.x;
          playerPos.z = res.z;
          if (this.engine._playerGroup) {
            this.engine._playerGroup.position.x = res.x;
            this.engine._playerGroup.position.z = res.z;
          }
          if (this.engine.cameraRig) {
            const fpEyeOffset =
              this.engine.cameraRig.getMode?.() === CAMERA_MODES.FIRST_PERSON
                ? this.getFirstPersonEyeOffsetY()
                : 0;
            this.engine.cameraRig.setPlayerPosition(
              playerPos.x,
              playerPos.y + fpEyeOffset,
              playerPos.z
            );
          }
        }
      }
    }

    if (this.engine._playerGroup && this._progress < completeP) {
      const liveAnchor = this._getDuctAnchor(haz) || anchor;
      const faceDx = liveAnchor.x - playerPos.x;
      const faceDz = liveAnchor.z - playerPos.z;
      if (Math.hypot(faceDx, faceDz) > 0.15) {
        this._targetYaw = Math.atan2(-faceDx, -faceDz);
      }
      const isFirstPerson = this.engine.cameraRig?.getMode?.() === CAMERA_MODES.FIRST_PERSON;
      if (
        isFirstPerson &&
        this._progress > VENTILATION_DUCT_ANIM_CONFIG.braceEndProgress
      ) {
        const lookYaw = this.engine.cameraRig?.getLookDirection?.()?.yaw;
        if (Number.isFinite(lookYaw)) {
          const curYaw = this.engine._playerGroup.rotation.y;
          const diff = shortestAngleDiff(lookYaw, curYaw);
          const turnAlpha = dt > 0 ? 1 - Math.exp(-24 * dt) : 1;
          this.engine._playerGroup.rotation.y =
            Math.abs(diff) < 1e-3 ? lookYaw : curYaw + diff * turnAlpha;
        }
      } else {
        const curYaw = this.engine._playerGroup.rotation.y;
        const diff = shortestAngleDiff(this._targetYaw, curYaw);
        const turnAlpha = dt > 0 ? 1 - Math.exp(-12 * dt) : 1;
        const nextYaw =
          Math.abs(diff) < 1e-3 ? this._targetYaw : curYaw + diff * turnAlpha;
        this.engine._playerGroup.rotation.y = nextYaw;
        this.engine.cameraRig?.setCharacterYaw?.(nextYaw);
      }
      this.engine._syncFlashlightRig?.();
    }

    if (
      !this._clearingCommitted &&
      this._progress >= VENTILATION_DUCT_ANIM_CONFIG.completionProgress
    ) {
      this._commitClear(haz);
    }

    if (this._progress >= 1) {
      this._state = VENTILATION_DUCT_STATES.CLEARED;
      this._activeHazard = null;
      this._elapsed = 0;
      this._progress = 0;
      this._needsApproach = false;
      this._hasFollowStep = false;
      this._stageCueFlags.brace = false;
      this._stageCueFlags.scrapePrimary = false;
      this._stageCueFlags.scrapeSweep = false;
      this._animatorPayload.mode = VENTILATION_DUCT_ANIM_MODES.NONE;
      this._animatorPayload.progress = 0;
      this._animatorPayload.phase = 'idle';
      this._animatorPayload.active = false;
      if (this.engine._motionSample) {
        this.engine._motionSample.ventilationDuct = null;
      }
      if (this.engine.cameraRig && playerPos) {
        this.engine.cameraRig.setPlayerPosition(playerPos.x, playerPos.y, playerPos.z);
      }
      this.engine.syncPlayerVisibility?.();
      this.engine._notifyStealthChange?.(true);
    }
  }

  reset() {
    this.interruptClear({ immediate: true, reason: 'reset' });
    this._state = VENTILATION_DUCT_STATES.IDLE;
  }

  dispose() {
    if (this.isDisposed) return false;
    this.reset();
    this.isDisposed = true;
    this.engine = null;
    return true;
  }
}
