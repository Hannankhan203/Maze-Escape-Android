import * as THREE from 'three';
import { WALL_COLLAPSE_CONSTANTS } from '../../../generation/hazardPlacement';
import { HAZARD_TYPES } from '../../../generation/hazardTypes';
import { hasLineOfSightInMaze, moveWithSubsteps } from '../../../world/gridCollision';
import { hasUnobstructedPropLineOfSight } from '../../../world/propCollision';
import { PLAYER_RADIUS } from '../../../world/worldCoords';
import { CAMERA_MODES } from '../../CameraRig';
import { WALL_COLLAPSE_ANIM_MODES } from '../../PlayerAnimator';
import { HAZARD_STATES } from '../HazardAgent';

export { WALL_COLLAPSE_ANIM_MODES };

export const WALL_COLLAPSE_STATES = Object.freeze({
  IDLE: 'idle',
  CLEARING: 'clearing',
  CLEARED: 'cleared',
});

export const WALL_COLLAPSE_ANIM_CONFIG = Object.freeze({
  clearDurationSec: 2.7,
  approachEndProgress: 0.14,
  braceEndProgress: 0.24,
  cycle1EndProgress: 0.5,
  cycle2EndProgress: 0.74,
  completionProgress: 0.86,
  releaseEndProgress: 0.94,
  maxReachDistance: 2.45,
  maxActiveBreakoutDistance: 3.15,
  safeEdgePad: 0.24,
  safeClearancePad: 0.01,
  soundEmitRange: 4.5,
});

const _tmpProjVec = new THREE.Vector3();

const LOCAL_SAMPLE_QUICKS = [
  [0, 0.22, -1.1],
  [-0.9, 0.24, -0.95],
  [0.9, 0.24, -0.95],
  [-0.55, 0.16, -0.25],
  [0.55, 0.16, -0.25],
  [0, 0.9, -1.75],
];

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

export function computeWallClearVisualProgress(animProgress) {
  const p = clamp(animProgress, 0, 1);
  const braceEnd = WALL_COLLAPSE_ANIM_CONFIG.braceEndProgress;
  const completeP = WALL_COLLAPSE_ANIM_CONFIG.completionProgress;
  if (p <= braceEnd) return 0;
  if (p >= completeP) return 1;
  return clamp((p - braceEnd) / Math.max(0.05, completeP - braceEnd), 0, 1);
}

/**
 * Controller managing grounded physical player clearing of collapsed WALL_COLLAPSE masonry.
 */
export class WallCollapseController {
  constructor(engine = null) {
    this.isDisposed = false;
    this.engine = engine;

    this._state = WALL_COLLAPSE_STATES.IDLE;
    this._activeHazard = null;
    this._elapsed = 0;
    this._duration = WALL_COLLAPSE_ANIM_CONFIG.clearDurationSec;
    this._progress = 0;
    this._clearingCommitted = false;
    this._needsApproach = false;
    this._targetYaw = 0;
    this._startYaw = 0;
    this._turnSign = 1;

    this._startPos = { x: 0, z: 0 };
    this._approachPos = { x: 0, z: 0 };
    this._approachLocalDir = { lx: 0, lz: 1 };

    this._animatorPayload = {
      mode: WALL_COLLAPSE_ANIM_MODES.NONE,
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
    this._sightPointScratch = { x: 0, z: 0 };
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
      approachLocalDir: { lx: 0, lz: 1 },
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
  }

  getStateName() {
    return this._state;
  }

  isActive() {
    return this._state === WALL_COLLAPSE_STATES.CLEARING && Boolean(this._activeHazard);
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
    if (p < WALL_COLLAPSE_ANIM_CONFIG.approachEndProgress) {
      phase = 'approach';
    } else if (p < WALL_COLLAPSE_ANIM_CONFIG.braceEndProgress) {
      phase = 'brace_lower';
    } else if (p < WALL_COLLAPSE_ANIM_CONFIG.cycle1EndProgress) {
      phase = 'lift_stow_primary';
    } else if (p < WALL_COLLAPSE_ANIM_CONFIG.cycle2EndProgress) {
      phase = 'lift_stow_secondary';
    } else if (p < WALL_COLLAPSE_ANIM_CONFIG.completionProgress) {
      phase = 'sweep_rubble';
    } else if (p < WALL_COLLAPSE_ANIM_CONFIG.releaseEndProgress) {
      phase = 'release';
    }
    this._animatorPayload.mode = WALL_COLLAPSE_ANIM_MODES.CLEAR;
    this._animatorPayload.progress = p;
    this._animatorPayload.phase = phase;
    this._animatorPayload.turnSign = this._turnSign;
    this._animatorPayload.isFirstPerson =
      this.engine?.cameraRig?.getMode?.() === CAMERA_MODES.FIRST_PERSON;
    this._animatorPayload.active = true;
    return this._animatorPayload;
  }

  getFirstPersonEyeOffsetY() {
    if (this._state !== WALL_COLLAPSE_STATES.CLEARING || !this._activeHazard) {
      return 0;
    }
    const p = this._progress;
    const approachEnd = WALL_COLLAPSE_ANIM_CONFIG.approachEndProgress;
    const braceEnd = WALL_COLLAPSE_ANIM_CONFIG.braceEndProgress;
    const cycle1End = WALL_COLLAPSE_ANIM_CONFIG.cycle1EndProgress;
    const cycle2End = WALL_COLLAPSE_ANIM_CONFIG.cycle2EndProgress;
    const completeP = WALL_COLLAPSE_ANIM_CONFIG.completionProgress;

    if (p < approachEnd) {
      return -0.07 * smoothstep01(p / Math.max(0.05, approachEnd));
    }
    if (p < braceEnd) {
      const u = smoothstep01((p - approachEnd) / Math.max(0.04, braceEnd - approachEnd));
      return lerp(-0.07, -0.38, u);
    }
    if (p < cycle1End) {
      const u = clamp((p - braceEnd) / Math.max(0.05, cycle1End - braceEnd), 0, 1);
      return lerp(-0.38, -0.18, Math.sin(u * Math.PI));
    }
    if (p < cycle2End) {
      const u = clamp((p - cycle1End) / Math.max(0.05, cycle2End - cycle1End), 0, 1);
      return lerp(-0.36, -0.19, Math.sin(u * Math.PI));
    }
    if (p < completeP) {
      return -0.35;
    }
    const u = smoothstep01((p - completeP) / Math.max(0.04, 1 - completeP));
    return lerp(-0.35, 0, u);
  }

  _getPileAnchor(hazard) {
    if (!hazard) return null;
    if (hazard.dangerWorldPos) return hazard.dangerWorldPos;
    if (typeof hazard.getInteractionAnchor === 'function') {
      return hazard.getInteractionAnchor();
    }
    return hazard.worldPos || hazard.cellWorldPos || null;
  }

  _getPileOrigin(hazard) {
    return hazard?.cellWorldPos || hazard?.worldPos || hazard?.dangerWorldPos || null;
  }

  _getMoveRadius() {
    return Number.isFinite(this.engine?.movementConfig?.radius)
      ? this.engine.movementConfig.radius
      : PLAYER_RADIUS;
  }

  _isPositionSafeFromWallCollapse(
    hazard,
    x,
    z,
    radius = PLAYER_RADIUS,
    extraPad = WALL_COLLAPSE_ANIM_CONFIG.safeClearancePad
  ) {
    if (!hazard || !Number.isFinite(x) || !Number.isFinite(z)) return false;
    const origin = this._getPileOrigin(hazard);
    if (!origin) return false;
    const yaw = Number.isFinite(hazard.wallYaw) ? hazard.wallYaw : 0;
    const cos = Math.cos(yaw);
    const sin = Math.sin(yaw);
    const dx = x - origin.x;
    const dz = z - origin.z;
    const lx = dx * cos - dz * sin;
    const lz = dx * sin + dz * cos;

    const minClearance =
      Math.max(0, Number(radius) || 0) + Math.max(0, Number(extraPad) || 0);
    const clusters = WALL_COLLAPSE_CONSTANTS.aftermathClusters;
    for (let i = 0; i < clusters.length; i += 1) {
      const cl = clusters[i];
      const relX = lx - (cl.localX || 0);
      const relZ = lz - (cl.localZ || 0);
      const cYaw = cl.yawOffset || 0;
      const cc = cYaw !== 0 ? Math.cos(cYaw) : 1;
      const cs = cYaw !== 0 ? Math.sin(cYaw) : 0;
      const ox = relX * cc - relZ * cs;
      const oz = relX * cs + relZ * cc;
      const clampedX = clamp(ox, -cl.halfW, cl.halfW);
      const clampedZ = clamp(oz, -cl.halfD, cl.halfD);
      const dist = Math.hypot(ox - clampedX, oz - clampedZ);
      if (dist <= minClearance) {
        return false;
      }
    }
    return true;
  }

  _hasClearSightToPile(fromX, fromZ, anchor, maze, propColliders, hazardId) {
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

  _evaluateApproachCandidate(hazard, playerPos, targetPos, anchor, moveRadius) {
    const maze = this.engine?._currentMaze;
    const propColliders = this.engine?._propCollisionIndex || null;
    if (!maze || !playerPos || !targetPos || !anchor) return null;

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
        if (!this._isPositionSafeFromWallCollapse(hazard, curX, curZ, moveRadius)) {
          return null;
        }
      }
      if (Math.hypot(curX - targetPos.x, curZ - targetPos.z) > 0.38) {
        return null;
      }
    } else if (!this._isPositionSafeFromWallCollapse(hazard, curX, curZ, moveRadius)) {
      return null;
    }

    const origin = this._getPileOrigin(hazard);
    const yaw = Number.isFinite(hazard.wallYaw) ? hazard.wallYaw : 0;
    const cos = Math.cos(yaw);
    const sin = Math.sin(yaw);
    const dx = curX - origin.x;
    const dz = curZ - origin.z;
    const lx = dx * cos - dz * sin;
    const lz = dx * sin + dz * cos;
    const clampedZ = clamp(lz, -1.24, -0.2);
    const refX = origin.x + clampedZ * sin;
    const refZ = origin.z + clampedZ * cos;
    const distAnchor = Math.hypot(curX - anchor.x, curZ - anchor.z);
    const distBand = Math.hypot(curX - refX, curZ - refZ);
    if (
      Math.min(distAnchor, distBand) >
      WALL_COLLAPSE_ANIM_CONFIG.maxReachDistance + 0.08
    ) {
      return null;
    }

    let sightTarget = anchor;
    if (distBand < distAnchor) {
      this._sightPointScratch.x = refX;
      this._sightPointScratch.z = refZ;
      sightTarget = this._sightPointScratch;
    }
    if (!this._hasClearSightToPile(curX, curZ, sightTarget, maze, propColliders, hazard.id)) {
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
    const anchor = this._getPileAnchor(hazard);
    const origin = this._getPileOrigin(hazard);
    const maze = this.engine?._currentMaze;
    if (!hazard || !playerPos || !anchor || !origin || !maze) {
      return null;
    }

    const moveRadius = this._getMoveRadius();
    const yaw = Number.isFinite(hazard.wallYaw) ? hazard.wallYaw : 0;
    const cos = Math.cos(yaw);
    const sin = Math.sin(yaw);

    const centeredFrontZ = 0.22 + moveRadius + 0.14;
    const frontEdgeZ = 0.22 + moveRadius + WALL_COLLAPSE_ANIM_CONFIG.safeEdgePad;
    const flankX = 1.64 + moveRadius + WALL_COLLAPSE_ANIM_CONFIG.safeEdgePad;

    let hasBest = false;
    let bestScore = -Infinity;
    const totalCount = 14;

    for (let i = 0; i < totalCount; i += 1) {
      const isFallback = i === totalCount - 1;
      if (isFallback) {
        this._candScratch.x = playerPos.x;
        this._candScratch.z = playerPos.z;
      } else {
        let lx = 0;
        let lz = centeredFrontZ;
        if (i === 0) {
          lx = 0;
          lz = centeredFrontZ;
        } else if (i === 1) {
          lx = -0.42;
          lz = centeredFrontZ;
        } else if (i === 2) {
          lx = 0.42;
          lz = centeredFrontZ;
        } else if (i === 3) {
          lx = 0;
          lz = frontEdgeZ;
        } else if (i === 4) {
          lx = -0.48;
          lz = frontEdgeZ;
        } else if (i === 5) {
          lx = 0.48;
          lz = frontEdgeZ;
        } else if (i === 6) {
          lx = 0;
          lz = frontEdgeZ + 0.24;
        } else if (i === 7) {
          lx = -0.65;
          lz = frontEdgeZ + 0.2;
        } else if (i === 8) {
          lx = 0.65;
          lz = frontEdgeZ + 0.2;
        } else if (i === 9) {
          lx = -flankX;
          lz = -0.62;
        } else if (i === 10) {
          lx = flankX;
          lz = -0.62;
        } else if (i === 11) {
          lx = -flankX;
          lz = 0.1;
        } else if (i === 12) {
          lx = flankX;
          lz = 0.1;
        }
        this._candScratch.x = origin.x + lx * cos + lz * sin;
        this._candScratch.z = origin.z - lx * sin + lz * cos;
      }

      const evaluated = this._evaluateApproachCandidate(
        hazard,
        playerPos,
        this._candScratch,
        anchor,
        moveRadius
      );
      if (!evaluated) continue;

      const idealErr = Math.abs(evaluated.distAnchor - 1.48);
      const score =
        100 -
        idealErr * 16 -
        evaluated.moveDist * 14 -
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

    const len = Math.hypot(this._bestEvalScratch.lx, this._bestEvalScratch.lz + 0.85);
    if (len > 1e-4) {
      this._approachOutScratch.approachLocalDir.lx = this._bestEvalScratch.lx / len;
      this._approachOutScratch.approachLocalDir.lz = (this._bestEvalScratch.lz + 0.85) / len;
    } else {
      this._approachOutScratch.approachLocalDir.lx = 0;
      this._approachOutScratch.approachLocalDir.lz = 1;
    }

    this._approachOutScratch.x = this._bestEvalScratch.x;
    this._approachOutScratch.z = this._bestEvalScratch.z;
    this._approachOutScratch.lx = this._bestEvalScratch.lx;
    this._approachOutScratch.lz = this._bestEvalScratch.lz;
    this._approachOutScratch.distAnchor = this._bestEvalScratch.distAnchor;
    this._approachOutScratch.moveDist = this._bestEvalScratch.moveDist;
    return this._approachOutScratch;
  }

  _findReachableCollapsedWall(playerPos = null) {
    const pos = playerPos || this.engine?._playerWorldPos;
    const hazards = this.engine?.hazardManager?.getHazards?.();
    if (!pos || !Array.isArray(hazards)) return null;

    let bestHaz = null;
    let bestDist = Infinity;
    for (let i = 0; i < hazards.length; i += 1) {
      const h = hazards[i];
      if (
        h &&
        h.type === HAZARD_TYPES.WALL_COLLAPSE &&
        !h.isDisposed &&
        (h.state === HAZARD_STATES.DISABLED || h.isPermanentlyCollapsed) &&
        !h.isAftermathCleared
      ) {
        const anchor = this._getPileAnchor(h);
        if (!anchor) continue;
        const d = Math.hypot(pos.x - anchor.x, pos.z - anchor.z);
        if (d <= WALL_COLLAPSE_ANIM_CONFIG.maxReachDistance + 0.5 && d < bestDist) {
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
    if (this._state === WALL_COLLAPSE_STATES.CLEARING) {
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
      this.engine.waterTankController?.isActive?.() ||
      this.engine.suspendedMachineryController?.isActive?.() ||
      this.engine.ventilationDuctController?.isActive?.()
    ) {
      out.reason = 'busy_other_controller';
      return out;
    }

    const playerPos = options?.playerWorldPos || this.engine._playerWorldPos;
    const activeHaz = hazard || this._findReachableCollapsedWall(playerPos);
    if (!activeHaz) {
      out.reason = 'no_target';
      return out;
    }
    const isCollapsed =
      activeHaz.state === HAZARD_STATES.DISABLED || activeHaz.isPermanentlyCollapsed;
    if (
      activeHaz.type !== HAZARD_TYPES.WALL_COLLAPSE ||
      activeHaz.isDisposed ||
      !isCollapsed ||
      activeHaz.isAftermathCleared
    ) {
      out.reason = 'invalid_target';
      return out;
    }

    const anchor = this._getPileAnchor(activeHaz);
    const origin = this._getPileOrigin(activeHaz);
    if (!playerPos || !anchor || !origin) {
      out.reason = 'missing_context';
      return out;
    }

    const moveRadius = this._getMoveRadius();
    if (!this._isPositionSafeFromWallCollapse(activeHaz, playerPos.x, playerPos.z, moveRadius)) {
      out.reason = 'inside_rubble_pile';
      return out;
    }

    const yaw = Number.isFinite(activeHaz.wallYaw) ? activeHaz.wallYaw : 0;
    const cos = Math.cos(yaw);
    const sin = Math.sin(yaw);
    const dx = playerPos.x - origin.x;
    const dz = playerPos.z - origin.z;
    const lz = dx * sin + dz * cos;
    const clampedZ = clamp(lz, -1.24, -0.2);
    const bandX = origin.x + clampedZ * sin;
    const bandZ = origin.z + clampedZ * cos;
    const distAnchor = Math.hypot(playerPos.x - anchor.x, playerPos.z - anchor.z);
    const distBand = Math.hypot(playerPos.x - bandX, playerPos.z - bandZ);
    if (Math.min(distAnchor, distBand) > 2.25) {
      out.reason = 'out_of_range';
      return out;
    }

    const maze = this.engine._currentMaze;
    const propColliders =
      options?.propColliders !== undefined
        ? options.propColliders
        : this.engine._propCollisionIndex || null;
    let sightPoint = anchor;
    if (distBand < distAnchor) {
      this._sightPointScratch.x = bandX;
      this._sightPointScratch.z = bandZ;
      sightPoint = this._sightPointScratch;
    }
    if (
      !this._hasClearSightToPile(
        playerPos.x,
        playerPos.z,
        sightPoint,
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
    const yaw = Number.isFinite(haz.wallYaw) ? haz.wallYaw : 0;
    const cos = Math.cos(yaw);
    const sin = Math.sin(yaw);

    let minNdcDist = Infinity;
    for (let i = 0; i < LOCAL_SAMPLE_QUICKS.length; i += 1) {
      const s = LOCAL_SAMPLE_QUICKS[i];
      const wx = origin.x + s[0] * cos + s[2] * sin;
      const wz = origin.z - s[0] * sin + s[2] * cos;
      _tmpProjVec.set(wx, s[1], wz).project(camera);
      if (_tmpProjVec.z < -1 || _tmpProjVec.z > 1) continue;
      const d = Math.hypot(_tmpProjVec.x - clickX, _tmpProjVec.y - clickY);
      if (d < minNdcDist) minNdcDist = d;
    }

    if (minNdcDist <= 0.45) {
      return true;
    }

    if (Math.abs(clickX) <= 0.2 && Math.abs(clickY) <= 0.2) {
      let minCenterDist = Infinity;
      for (let i = 0; i < LOCAL_SAMPLE_QUICKS.length; i += 1) {
        const s = LOCAL_SAMPLE_QUICKS[i];
        const wx = origin.x + s[0] * cos + s[2] * sin;
        const wz = origin.z - s[0] * sin + s[2] * cos;
        _tmpProjVec.set(wx, s[1], wz).project(camera);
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

    this._state = WALL_COLLAPSE_STATES.CLEARING;
    this._activeHazard = activeHaz;
    this._elapsed = 0;
    this._duration = WALL_COLLAPSE_ANIM_CONFIG.clearDurationSec;
    this._progress = 0;
    this._clearingCommitted = false;

    this._startPos.x = playerPos.x;
    this._startPos.z = playerPos.z;
    this._approachPos.x = approach.x;
    this._approachPos.z = approach.z;
    this._approachLocalDir.lx = approach.approachLocalDir.lx;
    this._approachLocalDir.lz = approach.approachLocalDir.lz;
    this._needsApproach = approach.moveDist > 0.03;
    this._turnSign = approach.lx >= 0 ? 1 : -1;

    const faceDx = anchor.x - approach.x;
    const faceDz = anchor.z - approach.z;
    this._targetYaw = Math.atan2(-faceDx, -faceDz);
    this._startYaw =
      this.engine._playerGroup?.rotation?.y ??
      this.engine.cameraRig?.getCharacterDirection?.()?.yaw ??
      this.engine.cameraRig?.getLookDirection?.()?.yaw ??
      this._targetYaw;

    activeHaz.setWallClearProgress?.(0, this._approachLocalDir);
    this.engine.syncPlayerVisibility?.();
    this.engine._notifyStealthChange?.(true);

    return {
      handled: true,
      action: 'clear_rubble',
      hazard: activeHaz,
      isClearing: true,
      clearAftermath: false,
      emitSoundRange: 0,
    };
  }

  onMovementInput(hasMovementInput = false) {
    if (!hasMovementInput) return false;
    if (this._state === WALL_COLLAPSE_STATES.CLEARING) {
      this.interruptClear({ immediate: false, reason: 'movement' });
      return true;
    }
    return false;
  }

  interruptClear(options = null) {
    const immediate = Boolean(options?.immediate);
    const reason = options?.reason || 'interrupted';
    if (this._state !== WALL_COLLAPSE_STATES.CLEARING && !this._activeHazard) {
      this._state = WALL_COLLAPSE_STATES.IDLE;
      this._progress = 0;
      return false;
    }

    const prevHazard = this._activeHazard;
    const wasCommitted = this._clearingCommitted;

    if (prevHazard && !prevHazard.isDisposed && !wasCommitted) {
      prevHazard.setWallClearProgress?.(0);
    }

    this._state = WALL_COLLAPSE_STATES.IDLE;
    this._activeHazard = null;
    this._elapsed = 0;
    this._progress = 0;
    this._clearingCommitted = false;
    this._needsApproach = false;
    this._animatorPayload.mode = WALL_COLLAPSE_ANIM_MODES.NONE;
    this._animatorPayload.progress = 0;
    this._animatorPayload.phase = 'idle';
    this._animatorPayload.active = false;

    if (this.engine?._motionSample) {
      this.engine._motionSample.wallCollapse = null;
    }
    if (immediate) {
      this.engine?._playerAnimator?.clearWallCollapseState?.();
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

    hazard.setWallClearProgress?.(1, this._approachLocalDir);
    hazard.clearAftermath?.();

    this.engine?._syncHazardColliders?.({ allowPushOut: false });
    const anchor = this._getPileAnchor(hazard) || this.engine?._playerWorldPos;
    if (anchor) {
      this.engine?.emitSound?.(anchor, WALL_COLLAPSE_ANIM_CONFIG.soundEmitRange, 0.5);
      this.engine?.audioEngine?.onHazardInteraction?.(
        'clear_rubble',
        hazard.type,
        anchor
      );
    }
    this.engine?._notifyStealthChange?.(true);
    return true;
  }

  update(delta = 0) {
    if (this.isDisposed || !this.engine) return;
    if (this._state !== WALL_COLLAPSE_STATES.CLEARING) return;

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

    const anchor = this._getPileAnchor(haz);
    if (!anchor) {
      this.interruptClear({ immediate: true, reason: 'missing_anchor' });
      return;
    }

    const moveRadius = this._getMoveRadius();
    const currentDist = Math.hypot(playerPos.x - anchor.x, playerPos.z - anchor.z);
    if (currentDist > WALL_COLLAPSE_ANIM_CONFIG.maxActiveBreakoutDistance) {
      this.interruptClear({ immediate: false, reason: 'out_of_range' });
      return;
    }

    if (
      !this._clearingCommitted &&
      !this._isPositionSafeFromWallCollapse(haz, playerPos.x, playerPos.z, moveRadius)
    ) {
      this.interruptClear({ immediate: true, reason: 'entered_rubble_pile' });
      return;
    }

    this._elapsed += dt;
    this._progress = clamp(this._elapsed / Math.max(0.1, this._duration), 0, 1);

    const approachT = smoothstep01(
      this._progress / Math.max(0.05, WALL_COLLAPSE_ANIM_CONFIG.approachEndProgress)
    );
    if (
      this._needsApproach &&
      this._progress <= WALL_COLLAPSE_ANIM_CONFIG.approachEndProgress + 0.05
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
          this._isPositionSafeFromWallCollapse(haz, res.x, res.z, moveRadius)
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
      this._progress < WALL_COLLAPSE_ANIM_CONFIG.completionProgress
    ) {
      const isFirstPerson = this.engine.cameraRig?.getMode?.() === CAMERA_MODES.FIRST_PERSON;
      if (isFirstPerson && this._progress > WALL_COLLAPSE_ANIM_CONFIG.braceEndProgress) {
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

    const clearVisualProgress = computeWallClearVisualProgress(this._progress);
    if (!this._clearingCommitted) {
      haz.setWallClearProgress?.(clearVisualProgress, this._approachLocalDir);
    }

    if (
      !this._clearingCommitted &&
      this._progress >= WALL_COLLAPSE_ANIM_CONFIG.completionProgress
    ) {
      this._commitClear(haz);
    }

    if (this._progress >= 1) {
      this._state = WALL_COLLAPSE_STATES.CLEARED;
      this._activeHazard = null;
      this._elapsed = 0;
      this._progress = 0;
      this._needsApproach = false;
      this._animatorPayload.mode = WALL_COLLAPSE_ANIM_MODES.NONE;
      this._animatorPayload.progress = 0;
      this._animatorPayload.phase = 'idle';
      this._animatorPayload.active = false;
      if (this.engine._motionSample) {
        this.engine._motionSample.wallCollapse = null;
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
    this._state = WALL_COLLAPSE_STATES.IDLE;
  }

  dispose() {
    if (this.isDisposed) return false;
    this.reset();
    this.isDisposed = true;
    this.engine = null;
    return true;
  }
}
