import * as THREE from 'three';
import { FLOOR_GRATE_CONSTANTS } from '../../../generation/hazardPlacement';
import { HAZARD_TYPES } from '../../../generation/hazardTypes';
import { hasLineOfSightInMaze, moveWithSubsteps } from '../../../world/gridCollision';
import { hasUnobstructedPropLineOfSight } from '../../../world/propCollision';
import { PLAYER_RADIUS } from '../../../world/worldCoords';
import { CAMERA_MODES } from '../../CameraRig';
import { FLOOR_GRATE_ANIM_MODES } from '../../PlayerAnimator';
import { HAZARD_STATES } from '../HazardAgent';

export { FLOOR_GRATE_ANIM_MODES };

export const FLOOR_GRATE_STATES = Object.freeze({
  IDLE: 'idle',
  SECURING: 'securing',
  SECURED: 'secured',
});

export const FLOOR_GRATE_ANIM_CONFIG = Object.freeze({
  secureDurationSec: 2.15,
  maxReachDistance: 2.2,
  maxActiveBreakoutDistance: 2.75,
  approachEndProgress: 0.2,
  crouchEndProgress: 0.38,
  seatEndProgress: 0.62,
  completionProgress: 0.8,
  releaseEndProgress: 0.89,
  safeEdgePad: 0.02,
  safeClearancePad: 0.01,
  soundEmitRange: 4.5,
});

const _tmpProjVec = new THREE.Vector3();

const LOCAL_APPROACH_OFFSETS = [
  [0, 1, 0, 0],
  [0, -1, 0, 0],
  [1, 0, 0, 0],
  [-1, 0, 0, 0],
  [0, 1, 0.28, 0],
  [0, 1, -0.28, 0],
  [0, -1, 0.28, 0],
  [0, -1, -0.28, 0],
  [1, 0, 0, 0.28],
  [1, 0, 0, -0.28],
  [-1, 0, 0, 0.28],
  [-1, 0, 0, -0.28],
];

function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

function smoothstep01(t) {
  const c = clamp(t, 0, 1);
  return c * c * (3 - 2 * c);
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function shortestAngleDiff(target, current) {
  return Math.atan2(Math.sin(target - current), Math.cos(target - current));
}

function computeCoverSecureProgress(progress) {
  const start = FLOOR_GRATE_ANIM_CONFIG.crouchEndProgress;
  const seatEnd = FLOOR_GRATE_ANIM_CONFIG.seatEndProgress;
  const end = FLOOR_GRATE_ANIM_CONFIG.completionProgress;
  if (progress <= start) return 0;
  if (progress >= end) return 1;
  if (progress <= seatEnd) {
    const u = clamp((progress - start) / Math.max(0.05, seatEnd - start), 0, 1);
    return 0.55 * smoothstep01(u);
  }
  const u = clamp((progress - seatEnd) / Math.max(0.05, end - seatEnd), 0, 1);
  return lerp(0.55, 1.0, smoothstep01(u));
}

/**
 * Physical Collapsing Floor Grate Neutralization Animation Controller.
 */
export class FloorGrateController {
  constructor(engine = null) {
    this.engine = engine || null;
    this.isDisposed = false;

    this._state = FLOOR_GRATE_STATES.IDLE;
    this._activeHazard = null;
    this._elapsed = 0;
    this._duration = FLOOR_GRATE_ANIM_CONFIG.secureDurationSec;
    this._progress = 0;
    this._securingCommitted = false;

    this._startPos = { x: 0, z: 0 };
    this._approachPos = { x: 0, z: 0 };
    this._approachLocalDir = { lx: 0, lz: 1 };
    this._needsApproach = false;
    this._targetYaw = 0;
    this._startYaw = 0;

    this._animatorPayload = {
      mode: FLOOR_GRATE_ANIM_MODES.NONE,
      progress: 0,
      phase: 'idle',
      isFirstPerson: false,
      active: false,
    };

    // Preallocated scratches to keep prompt & update checks allocation-free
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
    this._evalScratch = { x: 0, z: 0, distCenter: 0, moveDist: 0 };
    this._bestEvalScratch = { x: 0, z: 0, distCenter: 0, moveDist: 0 };
    this._approachOutScratch = {
      x: 0,
      z: 0,
      distCenter: 0,
      moveDist: 0,
      approachLocalDir: { lx: 0, lz: 1 },
    };
    this._eligibilityOut = {
      ok: false,
      reason: 'unavailable',
      hazard: null,
      playerPos: null,
      grateCenter: null,
      approach: null,
    };
    this._samplePtsScratch = [
      { x: 0, y: 0.04, z: 0 },
      { x: 0, y: 0.04, z: 0 },
      { x: 0, y: 0.04, z: 0 },
      { x: 0, y: 0.04, z: 0 },
      { x: 0, y: 0.04, z: 0 },
    ];
  }

  getStateName() {
    return this._state;
  }

  isSecuring() {
    return this._state === FLOOR_GRATE_STATES.SECURING;
  }

  isActive() {
    return this._state === FLOOR_GRATE_STATES.SECURING;
  }

  getActiveHazard() {
    return this._activeHazard;
  }

  getProgress() {
    return this._progress;
  }

  getInteractionSnapshot() {
    return {
      state: this._state,
      isSecuring: this._state === FLOOR_GRATE_STATES.SECURING,
      activeHazardId: this._activeHazard?.id || null,
      progress: this._progress,
      committed: this._securingCommitted,
    };
  }

  getAnimatorPayload() {
    if (this._state !== FLOOR_GRATE_STATES.SECURING || !this._activeHazard) {
      return null;
    }
    const p = this._progress;
    let phase = 'withdraw';
    if (p < FLOOR_GRATE_ANIM_CONFIG.approachEndProgress) {
      phase = 'approach';
    } else if (p < FLOOR_GRATE_ANIM_CONFIG.crouchEndProgress) {
      phase = 'crouch';
    } else if (p < FLOOR_GRATE_ANIM_CONFIG.seatEndProgress) {
      phase = 'seat_cover';
    } else if (p < FLOOR_GRATE_ANIM_CONFIG.completionProgress) {
      phase = 'bolt_cover';
    } else if (p < FLOOR_GRATE_ANIM_CONFIG.releaseEndProgress) {
      phase = 'release';
    }
    this._animatorPayload.mode = FLOOR_GRATE_ANIM_MODES.SECURE;
    this._animatorPayload.progress = p;
    this._animatorPayload.phase = phase;
    this._animatorPayload.isFirstPerson =
      this.engine?.cameraRig?.getMode?.() === CAMERA_MODES.FIRST_PERSON;
    this._animatorPayload.active = true;
    return this._animatorPayload;
  }

  getFirstPersonEyeOffsetY() {
    if (this._state !== FLOOR_GRATE_STATES.SECURING || !this._activeHazard) {
      return 0;
    }
    const p = this._progress;
    const approachEnd = FLOOR_GRATE_ANIM_CONFIG.approachEndProgress;
    const crouchEnd = FLOOR_GRATE_ANIM_CONFIG.crouchEndProgress;
    const completeP = FLOOR_GRATE_ANIM_CONFIG.completionProgress;
    const releaseEnd = FLOOR_GRATE_ANIM_CONFIG.releaseEndProgress;

    if (p < approachEnd) {
      return -0.08 * smoothstep01(p / Math.max(0.05, approachEnd));
    }
    if (p < crouchEnd) {
      const u = smoothstep01((p - approachEnd) / Math.max(0.05, crouchEnd - approachEnd));
      return lerp(-0.08, -0.44, u);
    }
    if (p < completeP) {
      const u = clamp((p - crouchEnd) / Math.max(0.05, completeP - crouchEnd), 0, 1);
      return -0.44 - 0.02 * Math.sin(u * Math.PI);
    }
    if (p < releaseEnd) {
      const u = smoothstep01((p - completeP) / Math.max(0.04, releaseEnd - completeP));
      return lerp(-0.44, -0.24, u);
    }
    const u = smoothstep01((p - releaseEnd) / Math.max(0.04, 1 - releaseEnd));
    return lerp(-0.24, 0, u);
  }

  _getGrateCenter(hazard) {
    if (!hazard) return null;
    if (hazard.dangerWorldPos) return hazard.dangerWorldPos;
    if (typeof hazard.getInteractionAnchor === 'function') {
      return hazard.getInteractionAnchor();
    }
    return hazard.worldPos || hazard.cellWorldPos || null;
  }

  _getMoveRadius() {
    return Number.isFinite(this.engine?.movementConfig?.radius)
      ? this.engine.movementConfig.radius
      : PLAYER_RADIUS;
  }

  _isPositionSafeFromGrate(
    hazard,
    x,
    z,
    radius = PLAYER_RADIUS,
    extraPad = FLOOR_GRATE_ANIM_CONFIG.safeClearancePad
  ) {
    if (!hazard || !Number.isFinite(x) || !Number.isFinite(z)) return false;
    const center = this._getGrateCenter(hazard);
    if (!center) return false;
    const yaw = Number.isFinite(hazard.grateYaw) ? hazard.grateYaw : 0;
    const cos = Math.cos(yaw);
    const sin = Math.sin(yaw);
    const dx = x - center.x;
    const dz = z - center.z;
    const lx = dx * cos - dz * sin;
    const lz = dx * sin + dz * cos;
    const hw = hazard.pitInnerHalfW ?? FLOOR_GRATE_CONSTANTS.pitInnerHalfW;
    const hd = hazard.pitInnerHalfD ?? FLOOR_GRATE_CONSTANTS.pitInnerHalfD;
    const clampedX = clamp(lx, -hw, hw);
    const clampedZ = clamp(lz, -hd, hd);
    const distToPit = Math.hypot(lx - clampedX, lz - clampedZ);
    const minClearance = Math.max(0, Number(radius) || 0) + Math.max(0, Number(extraPad) || 0);
    return distToPit > minClearance;
  }

  _hasClearSightToGrate(fromX, fromZ, grateCenter, maze, propColliders, hazardId) {
    if (!grateCenter) return false;
    if (maze && !hasLineOfSightInMaze(fromX, fromZ, grateCenter.x, grateCenter.z, maze)) {
      return false;
    }
    if (propColliders) {
      this._losOptsScratch.ignoreOwnerId = hazardId;
      this._losOptsScratch.ignoreTraversable = true;
      if (
        !hasUnobstructedPropLineOfSight(
          fromX,
          fromZ,
          grateCenter.x,
          grateCenter.z,
          propColliders,
          this._losOptsScratch
        )
      ) {
        return false;
      }
    }
    return true;
  }

  _evaluateApproachCandidate(hazard, playerPos, targetPos, grateCenter, moveRadius) {
    const maze = this.engine?._currentMaze;
    const propColliders = this.engine?._propCollisionIndex || null;
    if (!maze || !playerPos || !targetPos || !grateCenter) return null;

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
        if (!this._isPositionSafeFromGrate(hazard, curX, curZ, moveRadius)) {
          return null;
        }
      }
      if (Math.hypot(curX - targetPos.x, curZ - targetPos.z) > 0.34) {
        return null;
      }
    } else if (!this._isPositionSafeFromGrate(hazard, curX, curZ, moveRadius)) {
      return null;
    }

    const distCenter = Math.hypot(curX - grateCenter.x, curZ - grateCenter.z);
    if (distCenter > FLOOR_GRATE_ANIM_CONFIG.maxReachDistance + 0.06) {
      return null;
    }
    if (distCenter < 0.55) {
      return null;
    }

    if (!this._hasClearSightToGrate(curX, curZ, grateCenter, maze, propColliders, hazard.id)) {
      return null;
    }

    this._evalScratch.x = curX;
    this._evalScratch.z = curZ;
    this._evalScratch.distCenter = distCenter;
    this._evalScratch.moveDist = Math.hypot(curX - playerPos.x, curZ - playerPos.z);
    return this._evalScratch;
  }

  _resolveSafeApproachTarget(hazard, playerPos) {
    const grateCenter = this._getGrateCenter(hazard);
    const maze = this.engine?._currentMaze;
    if (!hazard || !playerPos || !grateCenter || !maze) {
      return null;
    }

    const moveRadius = this._getMoveRadius();
    const yaw = Number.isFinite(hazard.grateYaw) ? hazard.grateYaw : 0;
    const cos = Math.cos(yaw);
    const sin = Math.sin(yaw);

    const halfW = Math.max(
      hazard.aftermathHalfW ?? FLOOR_GRATE_CONSTANTS.colliderHalfW,
      hazard.pitInnerHalfW ?? FLOOR_GRATE_CONSTANTS.pitInnerHalfW
    );
    const halfD = Math.max(
      hazard.aftermathHalfD ?? FLOOR_GRATE_CONSTANTS.colliderHalfD,
      hazard.pitInnerHalfD ?? FLOOR_GRATE_CONSTANTS.pitInnerHalfD
    );
    const edgePad = FLOOR_GRATE_ANIM_CONFIG.safeEdgePad;
    const edgeX = halfW + moveRadius + edgePad;
    const edgeZ = halfD + moveRadius + edgePad;

    let hasBest = false;
    let bestScore = -Infinity;
    const totalCount = LOCAL_APPROACH_OFFSETS.length + 1;

    for (let i = 0; i < totalCount; i += 1) {
      const isCurrentFallback = i === totalCount - 1;
      if (isCurrentFallback) {
        this._candScratch.x = playerPos.x;
        this._candScratch.z = playerPos.z;
      } else {
        const entry = LOCAL_APPROACH_OFFSETS[i];
        const lx = entry[0] * edgeX + entry[2];
        const lz = entry[1] * edgeZ + entry[3];
        this._candScratch.x = grateCenter.x + lx * cos + lz * sin;
        this._candScratch.z = grateCenter.z - lx * sin + lz * cos;
      }

      const evaluated = this._evaluateApproachCandidate(
        hazard,
        playerPos,
        this._candScratch,
        grateCenter,
        moveRadius
      );
      if (!evaluated) continue;

      const idealDistErr = Math.abs(evaluated.distCenter - 1.45);
      const score =
        100 -
        idealDistErr * 18 -
        evaluated.moveDist * 14 -
        (isCurrentFallback ? 3 : 0);

      if (score > bestScore) {
        bestScore = score;
        hasBest = true;
        this._bestEvalScratch.x = evaluated.x;
        this._bestEvalScratch.z = evaluated.z;
        this._bestEvalScratch.distCenter = evaluated.distCenter;
        this._bestEvalScratch.moveDist = evaluated.moveDist;
      }
    }

    if (!hasBest) {
      return null;
    }

    const dx = this._bestEvalScratch.x - grateCenter.x;
    const dz = this._bestEvalScratch.z - grateCenter.z;
    const lx = dx * cos - dz * sin;
    const lz = dx * sin + dz * cos;
    const len = Math.hypot(lx, lz);
    if (len > 1e-4) {
      this._approachOutScratch.approachLocalDir.lx = lx / len;
      this._approachOutScratch.approachLocalDir.lz = lz / len;
    } else {
      this._approachOutScratch.approachLocalDir.lx = 0;
      this._approachOutScratch.approachLocalDir.lz = 1;
    }

    this._approachOutScratch.x = this._bestEvalScratch.x;
    this._approachOutScratch.z = this._bestEvalScratch.z;
    this._approachOutScratch.distCenter = this._bestEvalScratch.distCenter;
    this._approachOutScratch.moveDist = this._bestEvalScratch.moveDist;
    return this._approachOutScratch;
  }

  _findReachableCollapsedGrate(playerPos = null) {
    const pos = playerPos || this.engine?._playerWorldPos;
    const hazards = this.engine?.hazardManager?.getHazards?.();
    if (!pos || !Array.isArray(hazards)) return null;

    let bestHaz = null;
    let bestDist = Infinity;
    for (let i = 0; i < hazards.length; i += 1) {
      const h = hazards[i];
      if (
        h &&
        h.type === HAZARD_TYPES.COLLAPSING_FLOOR_GRATE &&
        !h.isDisposed &&
        (h.state === HAZARD_STATES.DISABLED || h.isPermanentlyCollapsed) &&
        !h.isAftermathCleared
      ) {
        const center = this._getGrateCenter(h);
        if (!center) continue;
        const d = Math.hypot(pos.x - center.x, pos.z - center.z);
        if (d <= FLOOR_GRATE_ANIM_CONFIG.maxReachDistance && d < bestDist) {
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
    out.grateCenter = null;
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
    if (this._state === FLOOR_GRATE_STATES.SECURING) {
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
      this.engine.wallCollapseController?.isActive?.() ||
      this.engine.waterTankController?.isActive?.() ||
      this.engine.suspendedMachineryController?.isActive?.() ||
      this.engine.ventilationDuctController?.isActive?.()
    ) {
      out.reason = 'busy_other_controller';
      return out;
    }

    const playerPos = options?.playerWorldPos || this.engine._playerWorldPos;
    const activeHaz = hazard || this._findReachableCollapsedGrate(playerPos);
    if (!activeHaz) {
      out.reason = 'no_target';
      return out;
    }
    const isCollapsed =
      activeHaz.state === HAZARD_STATES.DISABLED || activeHaz.isPermanentlyCollapsed;
    if (
      activeHaz.type !== HAZARD_TYPES.COLLAPSING_FLOOR_GRATE ||
      activeHaz.isDisposed ||
      !isCollapsed ||
      activeHaz.isAftermathCleared
    ) {
      out.reason = 'invalid_target';
      return out;
    }

    const grateCenter = this._getGrateCenter(activeHaz);
    if (!playerPos || !grateCenter) {
      out.reason = 'missing_context';
      return out;
    }

    const dist = Math.hypot(playerPos.x - grateCenter.x, playerPos.z - grateCenter.z);
    if (dist > FLOOR_GRATE_ANIM_CONFIG.maxReachDistance) {
      out.reason = 'out_of_range';
      return out;
    }

    const moveRadius = this._getMoveRadius();
    if (!this._isPositionSafeFromGrate(activeHaz, playerPos.x, playerPos.z, moveRadius)) {
      out.reason = 'unsafe_inside_pit';
      return out;
    }

    const maze = this.engine._currentMaze;
    const propColliders =
      options?.propColliders !== undefined
        ? options.propColliders
        : this.engine._propCollisionIndex || null;

    if (
      !this._hasClearSightToGrate(
        playerPos.x,
        playerPos.z,
        grateCenter,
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
    out.grateCenter = grateCenter;
    out.approach = approach;
    return out;
  }

  canStartSecure(hazard = null, options = null) {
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
    const center = eligibility.grateCenter;
    const yaw = Number.isFinite(haz.grateYaw) ? haz.grateYaw : 0;
    const cos = Math.cos(yaw);
    const sin = Math.sin(yaw);
    const hw = (haz.pitInnerHalfW ?? FLOOR_GRATE_CONSTANTS.pitInnerHalfW) + 0.14;
    const hd = (haz.pitInnerHalfD ?? FLOOR_GRATE_CONSTANTS.pitInnerHalfD) + 0.14;

    const pts = this._samplePtsScratch;
    pts[0].x = center.x;
    pts[0].z = center.z;
    pts[1].x = center.x + hw * cos;
    pts[1].z = center.z - hw * sin;
    pts[2].x = center.x - hw * cos;
    pts[2].z = center.z + hw * sin;
    pts[3].x = center.x + hd * sin;
    pts[3].z = center.z + hd * cos;
    pts[4].x = center.x - hd * sin;
    pts[4].z = center.z - hd * cos;

    let minNdcDist = Infinity;
    for (let i = 0; i < pts.length; i += 1) {
      const pt = pts[i];
      _tmpProjVec.set(pt.x, pt.y, pt.z).project(camera);
      if (_tmpProjVec.z < -1 || _tmpProjVec.z > 1) continue;
      const d = Math.hypot(_tmpProjVec.x - clickX, _tmpProjVec.y - clickY);
      if (d < minNdcDist) minNdcDist = d;
    }

    if (minNdcDist <= 0.42) {
      return true;
    }

    if (Math.abs(clickX) <= 0.18 && Math.abs(clickY) <= 0.18) {
      let minCenterDist = Infinity;
      for (let i = 0; i < pts.length; i += 1) {
        const pt = pts[i];
        _tmpProjVec.set(pt.x, pt.y, pt.z).project(camera);
        if (_tmpProjVec.z < -1 || _tmpProjVec.z > 1) continue;
        const d = Math.hypot(_tmpProjVec.x, _tmpProjVec.y);
        if (d < minCenterDist) minCenterDist = d;
      }
      if (minCenterDist <= 0.48) {
        return true;
      }
    }

    return false;
  }

  tryStartSecure(hazard = null) {
    const eligibility = this._evaluateStartEligibility(hazard, null);
    if (!eligibility.ok) {
      return { handled: false, reason: eligibility.reason };
    }

    const { hazard: activeHaz, playerPos, grateCenter, approach } = eligibility;

    this._state = FLOOR_GRATE_STATES.SECURING;
    this._activeHazard = activeHaz;
    this._elapsed = 0;
    this._duration = FLOOR_GRATE_ANIM_CONFIG.secureDurationSec;
    this._progress = 0;
    this._securingCommitted = false;

    this._startPos.x = playerPos.x;
    this._startPos.z = playerPos.z;
    this._approachPos.x = approach.x;
    this._approachPos.z = approach.z;
    this._approachLocalDir.lx = approach.approachLocalDir.lx;
    this._approachLocalDir.lz = approach.approachLocalDir.lz;
    this._needsApproach = approach.moveDist > 0.03;

    const faceDx = grateCenter.x - approach.x;
    const faceDz = grateCenter.z - approach.z;
    this._targetYaw = Math.atan2(-faceDx, -faceDz);
    this._startYaw =
      this.engine._playerGroup?.rotation?.y ??
      this.engine.cameraRig?.getCharacterDirection?.()?.yaw ??
      this.engine.cameraRig?.getLookDirection?.()?.yaw ??
      this._targetYaw;

    activeHaz.setGrateSecureProgress?.(0, this._approachLocalDir);
    this.engine.syncPlayerVisibility?.();
    this.engine._notifyStealthChange?.(true);

    return {
      handled: true,
      action: 'secure_floor_opening',
      hazard: activeHaz,
      isSecuring: true,
      clearAftermath: false,
      emitSoundRange: 0,
    };
  }

  onMovementInput(hasMovementInput = false) {
    if (!hasMovementInput) return false;
    if (this._state === FLOOR_GRATE_STATES.SECURING) {
      this.interruptSecure({ immediate: false, reason: 'movement' });
      return true;
    }
    return false;
  }

  interruptSecure(options = null) {
    const immediate = Boolean(options?.immediate);
    const reason = options?.reason || 'interrupted';
    if (this._state !== FLOOR_GRATE_STATES.SECURING && !this._activeHazard) {
      this._state = FLOOR_GRATE_STATES.IDLE;
      this._progress = 0;
      return false;
    }

    const prevHazard = this._activeHazard;
    const wasCommitted = this._securingCommitted;

    if (prevHazard && !prevHazard.isDisposed && !wasCommitted) {
      prevHazard.setGrateSecureProgress?.(0);
    }

    this._state = FLOOR_GRATE_STATES.IDLE;
    this._activeHazard = null;
    this._elapsed = 0;
    this._progress = 0;
    this._securingCommitted = false;
    this._needsApproach = false;
    this._animatorPayload.mode = FLOOR_GRATE_ANIM_MODES.NONE;
    this._animatorPayload.progress = 0;
    this._animatorPayload.phase = 'idle';
    this._animatorPayload.active = false;

    if (this.engine?._motionSample) {
      this.engine._motionSample.floorGrate = null;
    }
    if (immediate) {
      this.engine?._playerAnimator?.clearFloorGrateState?.();
    }
    const playerPos = this.engine?._playerWorldPos;
    if (this.engine?.cameraRig && playerPos) {
      this.engine.cameraRig.setPlayerPosition(playerPos.x, playerPos.y, playerPos.z);
    }
    this.engine?.syncPlayerVisibility?.();
    this.engine?._notifyStealthChange?.(true);
    return { interrupted: true, reason, committed: wasCommitted };
  }

  _commitSecuring(hazard) {
    if (this._securingCommitted || !hazard || hazard.isDisposed) return false;
    this._securingCommitted = true;

    hazard.setGrateSecureProgress?.(1, this._approachLocalDir);
    hazard.clearAftermath?.();

    this.engine?._syncHazardColliders?.({ allowPushOut: false });
    const anchor = this._getGrateCenter(hazard) || this.engine?._playerWorldPos;
    if (anchor) {
      this.engine?.emitSound?.(anchor, FLOOR_GRATE_ANIM_CONFIG.soundEmitRange, 0.5);
      this.engine?.audioEngine?.onHazardInteraction?.(
        'secure_floor_opening',
        hazard.type,
        anchor
      );
    }
    this.engine?._notifyStealthChange?.(true);
    return true;
  }

  update(delta = 0) {
    if (this.isDisposed || !this.engine) return;
    if (this._state !== FLOOR_GRATE_STATES.SECURING) return;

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
      this.interruptSecure({ immediate: true, reason: 'invalid_state' });
      return;
    }

    const isStillCollapsed =
      haz.state === HAZARD_STATES.DISABLED || haz.isPermanentlyCollapsed;
    if (!this._securingCommitted && (!isStillCollapsed || haz.isAftermathCleared)) {
      this.interruptSecure({ immediate: true, reason: 'hazard_state_changed' });
      return;
    }

    const grateCenter = this._getGrateCenter(haz);
    if (!grateCenter) {
      this.interruptSecure({ immediate: true, reason: 'missing_center' });
      return;
    }

    const moveRadius = this._getMoveRadius();
    const currentDist = Math.hypot(
      playerPos.x - grateCenter.x,
      playerPos.z - grateCenter.z
    );
    if (currentDist > FLOOR_GRATE_ANIM_CONFIG.maxActiveBreakoutDistance) {
      this.interruptSecure({ immediate: false, reason: 'out_of_range' });
      return;
    }

    if (
      !this._securingCommitted &&
      !this._isPositionSafeFromGrate(haz, playerPos.x, playerPos.z, moveRadius)
    ) {
      this.interruptSecure({ immediate: true, reason: 'entered_pit_area' });
      return;
    }

    this._elapsed += dt;
    this._progress = clamp(this._elapsed / Math.max(0.1, this._duration), 0, 1);

    const approachT = smoothstep01(
      this._progress / Math.max(0.05, FLOOR_GRATE_ANIM_CONFIG.approachEndProgress)
    );
    if (this._needsApproach && this._progress <= FLOOR_GRATE_ANIM_CONFIG.approachEndProgress + 0.05) {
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
          this._securingCommitted ||
          this._isPositionSafeFromGrate(haz, res.x, res.z, moveRadius)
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

    if (this.engine._playerGroup && this._progress < FLOOR_GRATE_ANIM_CONFIG.completionProgress) {
      const isFirstPerson = this.engine.cameraRig?.getMode?.() === CAMERA_MODES.FIRST_PERSON;
      if (isFirstPerson && this._progress > FLOOR_GRATE_ANIM_CONFIG.crouchEndProgress) {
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

    const coverProgress = computeCoverSecureProgress(this._progress);
    if (!this._securingCommitted) {
      haz.setGrateSecureProgress?.(coverProgress, this._approachLocalDir);
    }

    if (
      !this._securingCommitted &&
      this._progress >= FLOOR_GRATE_ANIM_CONFIG.completionProgress
    ) {
      this._commitSecuring(haz);
    }

    if (this._progress >= 1) {
      this._state = FLOOR_GRATE_STATES.SECURED;
      this._activeHazard = null;
      this._elapsed = 0;
      this._progress = 0;
      this._needsApproach = false;
      this._animatorPayload.mode = FLOOR_GRATE_ANIM_MODES.NONE;
      this._animatorPayload.progress = 0;
      this._animatorPayload.phase = 'idle';
      this._animatorPayload.active = false;
      if (this.engine._motionSample) {
        this.engine._motionSample.floorGrate = null;
      }
      if (this.engine.cameraRig && playerPos) {
        this.engine.cameraRig.setPlayerPosition(playerPos.x, playerPos.y, playerPos.z);
      }
      this.engine.syncPlayerVisibility?.();
      this.engine._notifyStealthChange?.(true);
    }
  }

  reset() {
    this.interruptSecure({ immediate: true, reason: 'reset' });
    this._state = FLOOR_GRATE_STATES.IDLE;
  }

  dispose() {
    if (this.isDisposed) return false;
    this.reset();
    this.isDisposed = true;
    this.engine = null;
    return true;
  }
}
