import * as THREE from 'three';
import { WATER_TANK_CONSTANTS } from '../../../generation/hazardPlacement';
import { HAZARD_TYPES } from '../../../generation/hazardTypes';
import { hasLineOfSightInMaze, moveWithSubsteps } from '../../../world/gridCollision';
import { hasUnobstructedPropLineOfSight } from '../../../world/propCollision';
import { PLAYER_RADIUS } from '../../../world/worldCoords';
import { CAMERA_MODES } from '../../CameraRig';
import { WATER_TANK_ANIM_MODES } from '../../PlayerAnimator';
import { HAZARD_STATES } from '../HazardAgent';

export { WATER_TANK_ANIM_MODES };

export const WATER_TANK_STATES = Object.freeze({
  IDLE: 'idle',
  CLEARING: 'clearing',
  CLEARED: 'cleared',
});

export const WATER_TANK_ANIM_CONFIG = Object.freeze({
  clearDurationSec: 2.75,
  approachEndProgress: 0.14,
  braceEndProgress: 0.26,
  heave1EndProgress: 0.52,
  repositionEndProgress: 0.64,
  completionProgress: 0.86,
  releaseEndProgress: 0.94,
  maxReachDistance: 2.45,
  maxActiveBreakoutDistance: 3.15,
  safeEdgePad: 0.14,
  safeClearancePad: 0.01,
  soundEmitRange: 4.5,
});

const _tmpProjVec = new THREE.Vector3();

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

export function computeWaterTankClearVisualProgress(animProgress) {
  const p = clamp(animProgress, 0, 1);
  const braceEnd = WATER_TANK_ANIM_CONFIG.braceEndProgress;
  const completeP = WATER_TANK_ANIM_CONFIG.completionProgress;
  if (p <= braceEnd) return 0;
  if (p >= completeP) return 1;
  return clamp((p - braceEnd) / Math.max(0.05, completeP - braceEnd), 0, 1);
}

/**
 * Controller managing grounded physical player clearing of collapsed FALLING_WATER_TANK hulls.
 */
export class FallingWaterTankController {
  constructor(engine = null) {
    this.isDisposed = false;
    this.engine = engine;

    this._state = WATER_TANK_STATES.IDLE;
    this._activeHazard = null;
    this._elapsed = 0;
    this._duration = WATER_TANK_ANIM_CONFIG.clearDurationSec;
    this._progress = 0;
    this._clearingCommitted = false;
    this._needsApproach = false;
    this._targetYaw = 0;
    this._startYaw = 0;
    this._turnSign = 1;

    this._startPos = { x: 0, z: 0 };
    this._approachPos = { x: 0, z: 0 };
    this._approachLocalDir = { lx: -1, lz: 0 };

    this._animatorPayload = {
      mode: WATER_TANK_ANIM_MODES.NONE,
      progress: 0,
      phase: 'idle',
      turnSign: 1,
      isFirstPerson: false,
      active: false,
    };

    // Preallocated scratches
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
      { lx: 0, y: 0.42, lz: 0 },
      { lx: 0, y: 0.42, lz: 0 },
      { lx: 0, y: 0.42, lz: 0 },
      { lx: 0, y: 0.35, lz: 0 },
      { lx: 0, y: 0.45, lz: 0 },
      { lx: 0, y: 0.08, lz: 0.25 },
    ];
  }

  getStateName() {
    return this._state;
  }

  isActive() {
    return this._state === WATER_TANK_STATES.CLEARING && Boolean(this._activeHazard);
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
    if (p < WATER_TANK_ANIM_CONFIG.approachEndProgress) {
      phase = 'approach';
    } else if (p < WATER_TANK_ANIM_CONFIG.braceEndProgress) {
      phase = 'brace';
    } else if (p < WATER_TANK_ANIM_CONFIG.heave1EndProgress) {
      phase = 'heave_primary';
    } else if (p < WATER_TANK_ANIM_CONFIG.repositionEndProgress) {
      phase = 'reposition';
    } else if (p < WATER_TANK_ANIM_CONFIG.completionProgress) {
      phase = 'heave_sweep';
    } else if (p < WATER_TANK_ANIM_CONFIG.releaseEndProgress) {
      phase = 'release';
    }
    this._animatorPayload.mode = WATER_TANK_ANIM_MODES.CLEAR;
    this._animatorPayload.progress = p;
    this._animatorPayload.phase = phase;
    this._animatorPayload.turnSign = this._turnSign;
    this._animatorPayload.isFirstPerson =
      this.engine?.cameraRig?.getMode?.() === CAMERA_MODES.FIRST_PERSON;
    this._animatorPayload.active = true;
    return this._animatorPayload;
  }

  getFirstPersonEyeOffsetY() {
    if (this._state !== WATER_TANK_STATES.CLEARING || !this._activeHazard) {
      return 0;
    }
    const p = this._progress;
    const approachEnd = WATER_TANK_ANIM_CONFIG.approachEndProgress;
    const braceEnd = WATER_TANK_ANIM_CONFIG.braceEndProgress;
    const heave1End = WATER_TANK_ANIM_CONFIG.heave1EndProgress;
    const reposEnd = WATER_TANK_ANIM_CONFIG.repositionEndProgress;
    const completeP = WATER_TANK_ANIM_CONFIG.completionProgress;

    if (p < approachEnd) {
      return -0.06 * smoothstep01(p / Math.max(0.05, approachEnd));
    }
    if (p < braceEnd) {
      const u = smoothstep01((p - approachEnd) / Math.max(0.04, braceEnd - approachEnd));
      return lerp(-0.06, -0.34, u);
    }
    if (p < heave1End) {
      const u = clamp((p - braceEnd) / Math.max(0.05, heave1End - braceEnd), 0, 1);
      return lerp(-0.34, -0.22, Math.sin(u * Math.PI));
    }
    if (p < reposEnd) {
      const u = smoothstep01((p - heave1End) / Math.max(0.04, reposEnd - heave1End));
      return lerp(-0.34, -0.27, Math.sin(u * Math.PI));
    }
    if (p < completeP) {
      const u = clamp((p - reposEnd) / Math.max(0.05, completeP - reposEnd), 0, 1);
      return lerp(-0.34, -0.24, Math.sin(u * Math.PI));
    }
    const u = smoothstep01((p - completeP) / Math.max(0.04, 1 - completeP));
    return lerp(-0.3, 0, u);
  }

  _getTankAnchor(hazard) {
    if (!hazard) return null;
    if (hazard.fallenTankWorldPos) return hazard.fallenTankWorldPos;
    if (typeof hazard.getInteractionAnchor === 'function') {
      return hazard.getInteractionAnchor();
    }
    return hazard.dangerWorldPos || hazard.worldPos || hazard.cellWorldPos || null;
  }

  _getTankOrigin(hazard) {
    return hazard?.cellWorldPos || hazard?.worldPos || hazard?.dangerWorldPos || null;
  }

  _getMoveRadius() {
    return Number.isFinite(this.engine?.movementConfig?.radius)
      ? this.engine.movementConfig.radius
      : PLAYER_RADIUS;
  }

  _isPositionSafeFromWaterTank(
    hazard,
    x,
    z,
    radius = PLAYER_RADIUS,
    extraPad = WATER_TANK_ANIM_CONFIG.safeClearancePad
  ) {
    if (!hazard || !Number.isFinite(x) || !Number.isFinite(z)) return false;
    const origin = this._getTankOrigin(hazard);
    if (!origin) return false;
    const yaw = Number.isFinite(hazard.tankYaw) ? hazard.tankYaw : 0;
    const cos = Math.cos(yaw);
    const sin = Math.sin(yaw);
    const dx = x - origin.x;
    const dz = z - origin.z;
    const lx = dx * cos - dz * sin;
    const lz = dx * sin + dz * cos;

    const sSign =
      Number.isFinite(hazard.sideSign) && hazard.sideSign !== 0
        ? Math.sign(hazard.sideSign)
        : 1;
    const obbCenterX = sSign * WATER_TANK_CONSTANTS.fallenLocalX;
    const obbCenterZ = WATER_TANK_CONSTANTS.fallenLocalZ;
    const halfW = Number.isFinite(hazard.aftermathHalfW)
      ? hazard.aftermathHalfW
      : WATER_TANK_CONSTANTS.aftermathHalfW;
    const halfD = Number.isFinite(hazard.aftermathHalfD)
      ? hazard.aftermathHalfD
      : WATER_TANK_CONSTANTS.aftermathHalfD;

    const relX = lx - obbCenterX;
    const relZ = lz - obbCenterZ;
    const clampedX = clamp(relX, -halfW, halfW);
    const clampedZ = clamp(relZ, -halfD, halfD);
    const dist = Math.hypot(relX - clampedX, relZ - clampedZ);
    const minClearance =
      Math.max(0, Number(radius) || 0) + Math.max(0, Number(extraPad) || 0);
    return dist > minClearance;
  }

  _hasClearSightToTank(fromX, fromZ, anchor, maze, propColliders, hazardId) {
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
        if (!this._isPositionSafeFromWaterTank(hazard, curX, curZ, moveRadius)) {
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
        !this._isPositionSafeFromWaterTank(hazard, checkRes.x, checkRes.z, moveRadius)
      ) {
        return null;
      }
    }

    const yaw = Number.isFinite(hazard.tankYaw) ? hazard.tankYaw : 0;
    const cos = Math.cos(yaw);
    const sin = Math.sin(yaw);
    const dx = curX - origin.x;
    const dz = curZ - origin.z;
    const lx = dx * cos - dz * sin;
    const lz = dx * sin + dz * cos;

    const distAnchor = Math.hypot(curX - anchor.x, curZ - anchor.z);
    if (distAnchor > WATER_TANK_ANIM_CONFIG.maxReachDistance + 0.08) {
      return null;
    }

    if (!this._hasClearSightToTank(curX, curZ, anchor, maze, propColliders, hazard.id)) {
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
    const anchor = this._getTankAnchor(hazard);
    const origin = this._getTankOrigin(hazard);
    const maze = this.engine?._currentMaze;
    if (!hazard || !playerPos || !anchor || !origin || !maze) {
      return null;
    }

    const moveRadius = this._getMoveRadius();
    const yaw = Number.isFinite(hazard.tankYaw) ? hazard.tankYaw : 0;
    const cos = Math.cos(yaw);
    const sin = Math.sin(yaw);
    const sSign =
      Number.isFinite(hazard.sideSign) && hazard.sideSign !== 0
        ? Math.sign(hazard.sideSign)
        : 1;

    const halfW = Number.isFinite(hazard.aftermathHalfW)
      ? hazard.aftermathHalfW
      : WATER_TANK_CONSTANTS.aftermathHalfW;
    const halfD = Number.isFinite(hazard.aftermathHalfD)
      ? hazard.aftermathHalfD
      : WATER_TANK_CONSTANTS.aftermathHalfD;

    const fallenLx = sSign * WATER_TANK_CONSTANTS.fallenLocalX;
    const fallenLz = WATER_TANK_CONSTANTS.fallenLocalZ;

    const openSideLx =
      fallenLx - sSign * (halfW + moveRadius + WATER_TANK_ANIM_CONFIG.safeEdgePad);
    const widerSideLx = openSideLx - sSign * 0.22;
    const frontLz =
      fallenLz + halfD + moveRadius + WATER_TANK_ANIM_CONFIG.safeEdgePad;
    const backLz =
      fallenLz - halfD - moveRadius - WATER_TANK_ANIM_CONFIG.safeEdgePad;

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
          lz = fallenLz + 0.34;
        } else if (i === 2) {
          lx = openSideLx;
          lz = fallenLz - 0.32;
        } else if (i === 3) {
          lx = widerSideLx;
          lz = fallenLz;
        } else if (i === 4) {
          lx = widerSideLx;
          lz = fallenLz + 0.4;
        } else if (i === 5) {
          lx = sSign * 0.42;
          lz = frontLz;
        } else if (i === 6) {
          lx = 0;
          lz = frontLz;
        } else if (i === 7) {
          lx = -sSign * 0.35;
          lz = frontLz;
        } else if (i === 8) {
          lx = sSign * 0.42;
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

      const idealErr = Math.abs(evaluated.distAnchor - 1.38);
      const isSideLane = (evaluated.lx - fallenLx) * sSign < -halfW * 0.5;
      const score =
        100 -
        idealErr * 16 -
        evaluated.moveDist * 14 +
        (isSideLane ? 6 : 0) -
        (isFallback ? 4 : 0);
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

  _findReachableCollapsedWaterTank(playerPos = null) {
    const pos = playerPos || this.engine?._playerWorldPos;
    const hazards = this.engine?.hazardManager?.getHazards?.();
    if (!pos || !Array.isArray(hazards)) return null;

    let bestHaz = null;
    let bestDist = Infinity;
    for (let i = 0; i < hazards.length; i += 1) {
      const h = hazards[i];
      if (
        h &&
        h.type === HAZARD_TYPES.FALLING_WATER_TANK &&
        !h.isDisposed &&
        (h.state === HAZARD_STATES.DISABLED || h.isPermanentlyCollapsed) &&
        !h.isAftermathCleared
      ) {
        const anchor = this._getTankAnchor(h);
        if (!anchor) continue;
        const d = Math.hypot(pos.x - anchor.x, pos.z - anchor.z);
        if (d <= WATER_TANK_ANIM_CONFIG.maxReachDistance + 0.5 && d < bestDist) {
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
    if (this._state === WATER_TANK_STATES.CLEARING) {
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
      this.engine.suspendedMachineryController?.isActive?.() ||
      this.engine.ventilationDuctController?.isActive?.()
    ) {
      out.reason = 'busy_other_controller';
      return out;
    }

    const playerPos = options?.playerWorldPos || this.engine._playerWorldPos;
    const activeHaz = hazard || this._findReachableCollapsedWaterTank(playerPos);
    if (!activeHaz) {
      out.reason = 'no_target';
      return out;
    }
    const isCollapsed =
      activeHaz.state === HAZARD_STATES.DISABLED || activeHaz.isPermanentlyCollapsed;
    if (
      activeHaz.type !== HAZARD_TYPES.FALLING_WATER_TANK ||
      activeHaz.isDisposed ||
      !isCollapsed ||
      activeHaz.isAftermathCleared
    ) {
      out.reason = 'invalid_target';
      return out;
    }

    const anchor = this._getTankAnchor(activeHaz);
    const origin = this._getTankOrigin(activeHaz);
    if (!playerPos || !anchor || !origin) {
      out.reason = 'missing_context';
      return out;
    }

    const moveRadius = this._getMoveRadius();
    if (!this._isPositionSafeFromWaterTank(activeHaz, playerPos.x, playerPos.z, moveRadius)) {
      out.reason = 'inside_fallen_tank';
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
    if (
      !this._hasClearSightToTank(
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
    const yaw = Number.isFinite(haz.tankYaw) ? haz.tankYaw : 0;
    const cos = Math.cos(yaw);
    const sin = Math.sin(yaw);
    const sSign =
      Number.isFinite(haz.sideSign) && haz.sideSign !== 0 ? Math.sign(haz.sideSign) : 1;
    const fx = sSign * WATER_TANK_CONSTANTS.fallenLocalX;
    const fz = WATER_TANK_CONSTANTS.fallenLocalZ;

    const sampleLocal = this._sampleLocalScratch;
    sampleLocal[0].lx = fx;
    sampleLocal[0].lz = fz;
    sampleLocal[1].lx = fx;
    sampleLocal[1].lz = fz - 0.55;
    sampleLocal[2].lx = fx;
    sampleLocal[2].lz = fz + 0.55;
    sampleLocal[3].lx = fx - sSign * 0.34;
    sampleLocal[3].lz = fz;
    sampleLocal[4].lx = fx + sSign * 0.34;
    sampleLocal[4].lz = fz;
    sampleLocal[5].lx = sSign * 0.65;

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

    const { hazard: activeHaz, playerPos, anchor, approach } = eligibility;

    this._state = WATER_TANK_STATES.CLEARING;
    this._activeHazard = activeHaz;
    this._elapsed = 0;
    this._duration = WATER_TANK_ANIM_CONFIG.clearDurationSec;
    this._progress = 0;
    this._clearingCommitted = false;

    this._startPos.x = playerPos.x;
    this._startPos.z = playerPos.z;
    this._approachPos.x = approach.x;
    this._approachPos.z = approach.z;
    this._approachLocalDir.lx = approach.approachLocalDir.lx;
    this._approachLocalDir.lz = approach.approachLocalDir.lz;
    this._needsApproach = approach.moveDist > 0.03;

    const sSign =
      Number.isFinite(activeHaz.sideSign) && activeHaz.sideSign !== 0
        ? Math.sign(activeHaz.sideSign)
        : 1;
    this._turnSign = sSign;

    const faceDx = anchor.x - approach.x;
    const faceDz = anchor.z - approach.z;
    this._targetYaw = Math.atan2(-faceDx, -faceDz);
    this._startYaw =
      this.engine._playerGroup?.rotation?.y ??
      this.engine.cameraRig?.getCharacterDirection?.()?.yaw ??
      this.engine.cameraRig?.getLookDirection?.()?.yaw ??
      this._targetYaw;

    activeHaz.setWaterTankClearProgress?.(0, this._approachLocalDir);
    this.engine.syncPlayerVisibility?.();
    this.engine._notifyStealthChange?.(true);

    return {
      handled: true,
      action: 'clear_tank',
      hazard: activeHaz,
      isClearing: true,
      clearAftermath: false,
      emitSoundRange: 0,
    };
  }

  onMovementInput(hasMovementInput = false) {
    if (!hasMovementInput) return false;
    if (this._state === WATER_TANK_STATES.CLEARING) {
      this.interruptClear({ immediate: false, reason: 'movement' });
      return true;
    }
    return false;
  }

  interruptClear(options = null) {
    const immediate = Boolean(options?.immediate);
    const reason = options?.reason || 'interrupted';
    if (this._state !== WATER_TANK_STATES.CLEARING && !this._activeHazard) {
      this._state = WATER_TANK_STATES.IDLE;
      this._progress = 0;
      return false;
    }

    const prevHazard = this._activeHazard;
    const wasCommitted = this._clearingCommitted;

    if (prevHazard && !prevHazard.isDisposed && !wasCommitted) {
      prevHazard.setWaterTankClearProgress?.(0);
    }

    this._state = WATER_TANK_STATES.IDLE;
    this._activeHazard = null;
    this._elapsed = 0;
    this._progress = 0;
    this._clearingCommitted = false;
    this._needsApproach = false;
    this._animatorPayload.mode = WATER_TANK_ANIM_MODES.NONE;
    this._animatorPayload.progress = 0;
    this._animatorPayload.phase = 'idle';
    this._animatorPayload.active = false;

    if (this.engine?._motionSample) {
      this.engine._motionSample.waterTank = null;
    }
    if (immediate) {
      this.engine?._playerAnimator?.clearWaterTankState?.();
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

    hazard.setWaterTankClearProgress?.(1, this._approachLocalDir);
    hazard.clearAftermath?.();

    this.engine?._syncHazardColliders?.({ allowPushOut: false });
    const anchor = this._getTankAnchor(hazard) || this.engine?._playerWorldPos;
    if (anchor) {
      this.engine?.emitSound?.(anchor, WATER_TANK_ANIM_CONFIG.soundEmitRange, 0.5);
      this.engine?.audioEngine?.onHazardInteraction?.(
        'clear_tank',
        hazard.type,
        anchor
      );
    }
    this.engine?._notifyStealthChange?.(true);
    return true;
  }

  update(delta = 0) {
    if (this.isDisposed || !this.engine) return;
    if (this._state !== WATER_TANK_STATES.CLEARING) return;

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

    const anchor = this._getTankAnchor(haz);
    if (!anchor) {
      this.interruptClear({ immediate: true, reason: 'missing_anchor' });
      return;
    }

    const moveRadius = this._getMoveRadius();
    const currentDist = Math.hypot(playerPos.x - anchor.x, playerPos.z - anchor.z);
    if (currentDist > WATER_TANK_ANIM_CONFIG.maxActiveBreakoutDistance) {
      this.interruptClear({ immediate: false, reason: 'out_of_range' });
      return;
    }

    if (
      !this._clearingCommitted &&
      !this._isPositionSafeFromWaterTank(haz, playerPos.x, playerPos.z, moveRadius)
    ) {
      this.interruptClear({ immediate: true, reason: 'entered_fallen_tank' });
      return;
    }

    this._elapsed += dt;
    this._progress = clamp(this._elapsed / Math.max(0.1, this._duration), 0, 1);

    const approachT = smoothstep01(
      this._progress / Math.max(0.05, WATER_TANK_ANIM_CONFIG.approachEndProgress)
    );
    if (
      this._needsApproach &&
      this._progress <= WATER_TANK_ANIM_CONFIG.approachEndProgress + 0.05
    ) {
      const targetX = lerp(this._startPos.x, this._approachPos.x, approachT);
      const targetZ = lerp(this._startPos.z, this._approachPos.z, approachT);
      const stepDx = targetX - playerPos.x;
      const stepDz = targetZ - playerPos.z;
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
          this._isPositionSafeFromWaterTank(haz, res.x, res.z, moveRadius)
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

    if (
      this.engine._playerGroup &&
      this._progress < WATER_TANK_ANIM_CONFIG.completionProgress
    ) {
      const isFirstPerson = this.engine.cameraRig?.getMode?.() === CAMERA_MODES.FIRST_PERSON;
      if (isFirstPerson && this._progress > WATER_TANK_ANIM_CONFIG.braceEndProgress) {
        const lookYaw = this.engine.cameraRig?.getLookDirection?.()?.yaw;
        if (Number.isFinite(lookYaw)) {
          this.engine._playerGroup.rotation.y = lookYaw;
        }
      } else {
        const curYaw = this.engine._playerGroup.rotation.y;
        const diff = shortestAngleDiff(this._targetYaw, curYaw);
        const turnAlpha = dt > 0 ? 1 - Math.exp(-12 * dt) : 1;
        const nextYaw = Math.abs(diff) < 1e-3 ? this._targetYaw : curYaw + diff * turnAlpha;
        this.engine._playerGroup.rotation.y = nextYaw;
        this.engine.cameraRig?.setCharacterYaw?.(nextYaw);
      }
      this.engine._syncFlashlightRig?.();
    }

    const clearVisualProgress = computeWaterTankClearVisualProgress(this._progress);
    if (!this._clearingCommitted) {
      haz.setWaterTankClearProgress?.(clearVisualProgress, this._approachLocalDir);
    }

    if (
      !this._clearingCommitted &&
      this._progress >= WATER_TANK_ANIM_CONFIG.completionProgress
    ) {
      this._commitClear(haz);
    }

    if (this._progress >= 1) {
      this._state = WATER_TANK_STATES.CLEARED;
      this._activeHazard = null;
      this._elapsed = 0;
      this._progress = 0;
      this._needsApproach = false;
      this._animatorPayload.mode = WATER_TANK_ANIM_MODES.NONE;
      this._animatorPayload.progress = 0;
      this._animatorPayload.phase = 'idle';
      this._animatorPayload.active = false;
      if (this.engine._motionSample) {
        this.engine._motionSample.waterTank = null;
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
    this._state = WATER_TANK_STATES.IDLE;
  }

  dispose() {
    if (this.isDisposed) return false;
    this.reset();
    this.isDisposed = true;
    this.engine = null;
    return true;
  }
}
