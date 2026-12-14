import { DEFAULT_PLAYER_MOVEMENT_CONFIG } from './PlayerController';
import {
  WEAPON_STATES,
  evaluateFlareReloadTimeline,
} from '../mechanics/flareGunConfig';

/**
 * Compact, zero-allocation procedural locomotion animator for THE ABYSS Android.
 *
 * Drives idle, walking, and sprinting kinematics directly on the articulated
 * 16-pivot hierarchy created by `buildPlayer()` without rebuilding geometry or
 * mutating `playerGroup.position` / `playerGroup.rotation.y` (which are owned
 * exclusively by `PlayerController`).
 */

export const PLAYER_ANIM_STATES = Object.freeze({
  IDLE: 'idle',
  WALK: 'walk',
  SPRINT: 'sprint',
});

export const DEFAULT_PLAYER_ANIM_CONFIG = Object.freeze({
  idleFrequency: 2.1,
  idleBobAmplitude: 0.008,
  idleChestBreathLift: 0.0032,
  idleArmSway: 0.016,
  idleTorsoPitch: 0.013,
  idleElbowBend: 0.19,
  idleKneeBend: 0.045,
  idlePelvisRoll: 0.016,
  idlePelvisTwist: 0.018,

  walkFrequency: 8.6,
  walkStrideLength: 2.0,
  walkLegSwing: 0.48,
  walkArmSwing: 0.37,
  walkBobAmplitude: 0.03,
  walkTorsoLean: -0.046,
  walkTorsoTwist: 0.06,
  walkTorsoRoll: 0.018,
  walkPelvisTwist: 0.048,
  walkPelvisRoll: 0.028,
  walkKneeBaseBend: 0.045,
  walkKneeSwingBend: 0.84,
  walkKneeStanceBend: 0.15,
  walkHeelStrikePitch: 0.23,
  walkPushOffPitch: -0.36,
  walkElbowBaseBend: 0.33,
  walkElbowSwingBend: 0.24,

  sprintStrideLength: 2.75,
  sprintLegSwing: 0.82,
  sprintArmSwing: 0.78,
  sprintArmBendPitch: 0.16,
  sprintBobAmplitude: 0.058,
  sprintTorsoLean: -0.14,
  sprintTorsoTwist: 0.108,
  sprintTorsoRoll: 0.03,
  sprintPelvisLean: -0.055,
  sprintPelvisTwist: 0.088,
  sprintPelvisRoll: 0.044,
  sprintHipDrive: 0.22,
  sprintKneeBaseBend: 0.1,
  sprintKneeSwingBend: 1.38,
  sprintKneeStanceBend: 0.24,
  sprintHeelStrikePitch: 0.16,
  sprintPushOffPitch: -0.54,
  sprintElbowBaseBend: 1.22,
  sprintElbowSwingBend: 0.34,
  sprintFlightLift: 0.038,

  headCounterPitchFactor: 0.56,
  stateBlendRate: 11.0,
  stopDampRate: 24.0,
  maxDeltaSec: 0.05,
});

const TWO_PI = Math.PI * 2;
const THIGH_LENGTH = 0.425;
const SHIN_LENGTH = 0.395;
const BOOT_SOLE_HEIGHT = 0.1;
const BOOT_TOE_EXTENT = 0.18;
const BOOT_HEEL_EXTENT = 0.065;
const HIP_OFFSET_X = 0.094;
const DEFAULT_PELVIS_Y = THIGH_LENGTH + SHIN_LENGTH + BOOT_SOLE_HEIGHT; // 0.92m
const MIN_MOVING_SPEED = 0.05;

function clamp(value, min, max) {
  return value < min ? min : value > max ? max : value;
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function smoothUnitBell(raw) {
  return raw * raw * (3 - 2 * raw);
}

function computeBootMinRelY(pelvisX, pelvisZ, hipX, kneeX, ankleX, hipSignX) {
  const alpha1 = pelvisX + hipX;
  const alpha2 = alpha1 + kneeX;
  const alpha3 = alpha2 + ankleX;
  const ankleY =
    -THIGH_LENGTH * Math.cos(alpha1) - SHIN_LENGTH * Math.cos(alpha2);
  const sinA3 = Math.sin(alpha3);
  const cosA3 = Math.cos(alpha3);
  const toeY = ankleY - BOOT_SOLE_HEIGHT * cosA3 + BOOT_TOE_EXTENT * sinA3;
  const heelY = ankleY - BOOT_SOLE_HEIGHT * cosA3 - BOOT_HEEL_EXTENT * sinA3;
  const rollShiftY = hipSignX * HIP_OFFSET_X * Math.sin(pelvisZ);
  return (toeY < heelY ? toeY : heelY) + rollShiftY;
}

function resetPivotRotation(pivot) {
  if (pivot?.rotation) {
    pivot.rotation.set(0, 0, 0);
  }
}

export class PlayerAnimator {
  constructor(playerGroup = null, config = {}) {
    this.isDisposed = false;
    this.config = {
      ...DEFAULT_PLAYER_ANIM_CONFIG,
      ...(config && typeof config === 'object' ? config : {}),
    };
    this.reducedMotion = Boolean(config?.reducedMotion);

    this.playerGroup = null;
    this.rig = null;

    this.state = PLAYER_ANIM_STATES.IDLE;
    this.walkWeight = 0;
    this.sprintWeight = 0;
    this.crouchWeight = 0;
    this.interactionArmWeight = 0;
    this.stridePhase = 0;
    this.idlePhase = 0;
    this._idleWeightPhase = 0;
    this._idleScanPhase = 0;
    this._idleMicroPhase = 0;

    this._restPelvisY = DEFAULT_PELVIS_Y;
    this._restSpineY = 0.05;
    this._restNeckY = 0.456;
    this._restHeadY = 0.058;
    this._restLeftShoulderX = -0.194;
    this._restLeftShoulderY = 0.422;
    this._restRightShoulderX = 0.194;
    this._restRightShoulderY = 0.422;
    this._restLeftLegY = 0;
    this._restRightLegY = 0;
    this._tpReloadSample = {};
    this._tpWeaponNeedsReset = true;
    this._tpWeaponResetState = null;
    this._tpLastHammerCock = NaN;
    this._tpLastTriggerPull = NaN;

    if (playerGroup) {
      this.initialize(playerGroup, config);
    }
  }

  initialize(playerGroup, options = {}) {
    if (this.isDisposed) return false;
    if (options && options.reducedMotion !== undefined) {
      this.reducedMotion = Boolean(options.reducedMotion);
    }

    const rig = playerGroup?.userData?.rig || null;
    if (!playerGroup || playerGroup.userData?.isDisposed || !rig) {
      this.playerGroup = null;
      this.rig = null;
      return false;
    }

    this.playerGroup = playerGroup;
    this.rig = rig;

    const restPose = rig.restPose || {};
    this._restPelvisY = Number.isFinite(restPose.pelvisY)
      ? restPose.pelvisY
      : Number.isFinite(rig.pelvisPivot?.position?.y)
        ? rig.pelvisPivot.position.y
        : DEFAULT_PELVIS_Y;
    this._restSpineY = Number.isFinite(restPose.spineY)
      ? restPose.spineY
      : Number.isFinite(restPose.upperBodyY)
        ? restPose.upperBodyY
        : 0.05;
    this._restNeckY = Number.isFinite(restPose.neckY) ? restPose.neckY : 0.456;
    this._restHeadY = Number.isFinite(restPose.headPivotY)
      ? restPose.headPivotY
      : 0.058;

    const leftShoulder = rig.leftShoulderPivot || rig.leftArmPivot;
    const rightShoulder = rig.rightShoulderPivot || rig.rightArmPivot;
    this._restLeftShoulderX = Number.isFinite(leftShoulder?.position?.x)
      ? leftShoulder.position.x
      : -0.194;
    this._restLeftShoulderY = Number.isFinite(restPose.leftShoulderY)
      ? restPose.leftShoulderY
      : Number.isFinite(leftShoulder?.position?.y)
        ? leftShoulder.position.y
        : 0.422;
    this._restRightShoulderX = Number.isFinite(rightShoulder?.position?.x)
      ? rightShoulder.position.x
      : 0.194;
    this._restRightShoulderY = Number.isFinite(restPose.rightShoulderY)
      ? restPose.rightShoulderY
      : Number.isFinite(rightShoulder?.position?.y)
        ? rightShoulder.position.y
        : 0.422;

    this._restLeftLegY = Number.isFinite(restPose.leftLegY)
      ? restPose.leftLegY
      : 0;
    this._restRightLegY = Number.isFinite(restPose.rightLegY)
      ? restPose.rightLegY
      : 0;

    this.reset();
    return true;
  }

  setReducedMotion(enabled) {
    this.reducedMotion = Boolean(enabled);
  }

  getState() {
    return {
      state: this.state,
      walkWeight: this.walkWeight,
      sprintWeight: this.sprintWeight,
      crouchWeight: this.crouchWeight,
      interactionArmWeight: this.interactionArmWeight,
      stridePhase: this.stridePhase,
      idlePhase: this.idlePhase,
      reducedMotion: this.reducedMotion,
      isDisposed: this.isDisposed,
    };
  }

  _applyNeutralPose() {
    const rig = this.playerGroup?.userData?.isDisposed ? null : this.rig;
    if (!rig) return;

    resetPivotRotation(rig.presentationPivot);
    if (rig.presentationPivot?.position) {
      // Preserve visual Z rear offset managed by NativeSceneSession (FP_EMBODIED).
      rig.presentationPivot.position.x = 0;
      rig.presentationPivot.position.y = 0;
    }

    if (rig.pelvisPivot) {
      resetPivotRotation(rig.pelvisPivot);
      rig.pelvisPivot.position?.set(0, this._restPelvisY, 0);
    }

    const spine = rig.spinePivot || rig.upperBodyPivot;
    if (spine) {
      resetPivotRotation(spine);
      spine.position?.set(0, this._restSpineY, 0);
    }

    if (rig.neckPivot) {
      resetPivotRotation(rig.neckPivot);
    }
    if (rig.headPivot) {
      resetPivotRotation(rig.headPivot);
    }

    const leftShoulder = rig.leftShoulderPivot || rig.leftArmPivot;
    if (leftShoulder) {
      resetPivotRotation(leftShoulder);
      leftShoulder.position?.set(
        this._restLeftShoulderX,
        this._restLeftShoulderY,
        0
      );
    }
    const rightShoulder = rig.rightShoulderPivot || rig.rightArmPivot;
    if (rightShoulder) {
      resetPivotRotation(rightShoulder);
      rightShoulder.position?.set(
        this._restRightShoulderX,
        this._restRightShoulderY,
        0
      );
    }

    resetPivotRotation(rig.leftElbowPivot);
    resetPivotRotation(rig.rightElbowPivot);
    resetPivotRotation(rig.leftWristPivot);
    resetPivotRotation(rig.rightWristPivot);

    const leftHip = rig.leftHipPivot || rig.leftLegPivot;
    if (leftHip) {
      resetPivotRotation(leftHip);
      if (leftHip.position) {
        leftHip.position.y = this._restLeftLegY;
      }
    }
    const rightHip = rig.rightHipPivot || rig.rightLegPivot;
    if (rightHip) {
      resetPivotRotation(rightHip);
      if (rightHip.position) {
        rightHip.position.y = this._restRightLegY;
      }
    }

    resetPivotRotation(rig.leftKneePivot);
    resetPivotRotation(rig.rightKneePivot);
    resetPivotRotation(rig.leftAnklePivot);
    resetPivotRotation(rig.rightAnklePivot);
  }

  reset() {
    this.state = PLAYER_ANIM_STATES.IDLE;
    this.walkWeight = 0;
    this.sprintWeight = 0;
    this.crouchWeight = 0;
    this.interactionArmWeight = 0;
    this.stridePhase = 0;
    this.idlePhase = 0;
    this._idleWeightPhase = 0;
    this._idleScanPhase = 0;
    this._idleMicroPhase = 0;
    this._applyNeutralPose();
    if (this.rig?.flareGun && !this.rig.flareGun.isDisposed) {
      this.rig.flareGun.resetReloadVisuals?.(true);
      this.rig.flareGun.setActionState?.(0, 0);
      this._tpWeaponNeedsReset = false;
      this._tpWeaponResetState = 'loaded';
      this._tpLastHammerCock = 0;
      this._tpLastTriggerPull = 0;
    } else {
      this._tpWeaponResetState = null;
      this._tpLastHammerCock = NaN;
      this._tpLastTriggerPull = NaN;
    }
  }

  /**
   * Advances idle/walk/sprint blend weights and updates articulated rig pivots.
   * Zero per-frame heap or Three.js allocations.
   * Driven strictly by `PlayerController` outputs (`moved`, `actualSpeed`, `isSprinting`).
   */
  update(deltaSec = 0, motionState = null) {
    if (this.isDisposed) return;

    const rig = this.playerGroup?.userData?.isDisposed ? null : this.rig;
    if (!rig) return;

    const cfg = this.config;
    const rawDt = Number.isFinite(deltaSec) ? Math.max(0, deltaSec) : 0;
    const dt = Math.min(rawDt, cfg.maxDeltaSec);

    const actualSpeed =
      motionState && Number.isFinite(motionState.actualSpeed)
        ? Math.max(0, motionState.actualSpeed)
        : 0;
    const isMoving = Boolean(motionState?.moved && actualSpeed > MIN_MOVING_SPEED);
    const isSprinting = isMoving && Boolean(motionState?.isSprinting);

    const walkRefSpeed =
      Number.isFinite(motionState?.walkSpeed) && motionState.walkSpeed > 0
        ? motionState.walkSpeed
        : DEFAULT_PLAYER_MOVEMENT_CONFIG.walkSpeed;
    const sprintRefSpeed =
      Number.isFinite(motionState?.sprintSpeed) &&
      motionState.sprintSpeed > walkRefSpeed
        ? motionState.sprintSpeed
        : DEFAULT_PLAYER_MOVEMENT_CONFIG.sprintSpeed;

    const nextState = !isMoving
      ? PLAYER_ANIM_STATES.IDLE
      : isSprinting
        ? PLAYER_ANIM_STATES.SPRINT
        : PLAYER_ANIM_STATES.WALK;
    this.state = nextState;

    const speedWalkFraction = isMoving
      ? clamp(actualSpeed / walkRefSpeed, 0.25, 1)
      : 0;
    const speedSprintFraction = isSprinting
      ? clamp(
          (actualSpeed - walkRefSpeed) / Math.max(0.5, sprintRefSpeed - walkRefSpeed),
          0.35,
          1
        )
      : 0;

    if (dt > 0) {
      if (nextState === PLAYER_ANIM_STATES.IDLE) {
        const stopDecay = Math.exp(-cfg.stopDampRate * dt);
        this.walkWeight *= stopDecay;
        this.sprintWeight *= stopDecay;

        if (this.walkWeight + this.sprintWeight < 0.004) {
          this.walkWeight = 0;
          this.sprintWeight = 0;
          this.stridePhase = 0;
        }

        if (!this.reducedMotion) {
          this.idlePhase = (this.idlePhase + cfg.idleFrequency * dt) % TWO_PI;
          this._idleWeightPhase =
            (this._idleWeightPhase + cfg.idleFrequency * 0.43 * dt) % TWO_PI;
          this._idleScanPhase =
            (this._idleScanPhase + cfg.idleFrequency * 0.27 * dt) % TWO_PI;
          this._idleMicroPhase =
            (this._idleMicroPhase + cfg.idleFrequency * 0.67 * dt) % TWO_PI;
        }
      } else {
        const blendAlpha = 1 - Math.exp(-cfg.stateBlendRate * dt);
        const stopAlpha = 1 - Math.exp(-cfg.stopDampRate * dt);
        const targetWalk =
          nextState === PLAYER_ANIM_STATES.WALK ? speedWalkFraction : 0;
        const targetSprint =
          nextState === PLAYER_ANIM_STATES.SPRINT ? speedSprintFraction : 0;

        this.walkWeight +=
          (targetWalk - this.walkWeight) *
          (targetWalk >= this.walkWeight ? blendAlpha : stopAlpha);
        this.sprintWeight +=
          (targetSprint - this.sprintWeight) *
          (targetSprint >= this.sprintWeight ? blendAlpha : stopAlpha);

        const locoSum = clamp(this.walkWeight + this.sprintWeight, 0, 1);
        const sprintRatio = locoSum > 1e-5 ? clamp(this.sprintWeight / locoSum, 0, 1) : 0;
        const strideLength = lerp(
          cfg.walkStrideLength,
          cfg.sprintStrideLength,
          sprintRatio
        );
        const distanceStep = actualSpeed * dt;
        const strideRate = (distanceStep / strideLength) * TWO_PI;
        this.stridePhase = (this.stridePhase + strideRate) % TWO_PI;

        if (!this.reducedMotion) {
          this.idlePhase = (this.idlePhase + cfg.idleFrequency * 0.35 * dt) % TWO_PI;
          this._idleWeightPhase =
            (this._idleWeightPhase + cfg.idleFrequency * 0.15 * dt) % TWO_PI;
          this._idleScanPhase =
            (this._idleScanPhase + cfg.idleFrequency * 0.1 * dt) % TWO_PI;
          this._idleMicroPhase =
            (this._idleMicroPhase + cfg.idleFrequency * 0.22 * dt) % TWO_PI;
        }
      }
    }

    const loco = clamp(this.walkWeight + this.sprintWeight, 0, 1);
    const sprintRatio = loco > 1e-5 ? clamp(this.sprintWeight / loco, 0, 1) : 0;
    const idleWeight = 1 - loco;

    const targetCrouch = Number.isFinite(motionState?.crouchWeight)
      ? clamp(motionState.crouchWeight, 0, 1)
      : 0;
    const targetInteractionArms = Number.isFinite(
      motionState?.interactionArmWeight
    )
      ? clamp(motionState.interactionArmWeight, 0, 1)
      : 0;

    if (dt > 0) {
      const crouchAlpha = 1 - Math.exp(-12.0 * dt);
      const armAlpha = 1 - Math.exp(-14.0 * dt);
      this.crouchWeight += (targetCrouch - this.crouchWeight) * crouchAlpha;
      this.interactionArmWeight +=
        (targetInteractionArms - this.interactionArmWeight) * armAlpha;
      if (Math.abs(targetCrouch - this.crouchWeight) < 1e-4) {
        this.crouchWeight = targetCrouch;
      }
      if (Math.abs(targetInteractionArms - this.interactionArmWeight) < 1e-4) {
        this.interactionArmWeight = targetInteractionArms;
      }
    } else {
      this.crouchWeight = targetCrouch;
      this.interactionArmWeight = targetInteractionArms;
    }

    const crouchW = this.crouchWeight;
    const interactionArmW = this.interactionArmWeight;

    // When the entire player mesh is hidden (e.g. hiding during TP handoff),
    // locomotion phase & weights above have already advanced so FirstPersonWeaponRig
    // bobbing and 3P restoration stay continuous; skip all 16 pivot writes.
    if (motionState?.skipAllPivots) {
      return;
    }

    const skipArms = Boolean(motionState?.skipArms);
    const skipHeadAndNeck = Boolean(motionState?.skipHeadAndNeck);

    const fpEmbodiedActive = Boolean(motionState?.fpEmbodiedActive);
    const activeLeanScale = fpEmbodiedActive
      ? Number.isFinite(motionState?.fpLeanScale)
        ? clamp(motionState.fpLeanScale, 0, 1)
        : 0.35
      : 1;
    const activeTwistFactor = fpEmbodiedActive
      ? Number.isFinite(motionState?.fpLookYawTwistFactor)
        ? clamp(motionState.fpLookYawTwistFactor, -1, 1)
        : 0.3
      : 0;
    const fpLookYawDelta =
      fpEmbodiedActive && Number.isFinite(motionState?.fpLookYawDelta)
        ? clamp(motionState.fpLookYawDelta, -1.25, 1.25)
        : 0;

    // Under reducedMotion, retain clear readable gait feedback while attenuating
    // secondary bobbing, breathing oscillations, head micro-scanning, and pelvic roll.
    const secondaryScale = this.reducedMotion ? 0 : 1;
    const gaitScale = this.reducedMotion ? 0.78 : 1;

    const leftPhase = this.stridePhase;
    const rightPhase = this.stridePhase + Math.PI;
    const strideSin = Math.sin(leftPhase);
    const strideCos = Math.cos(leftPhase);
    const hipSweepWave = 0.9 * (strideSin - 0.11 * Math.sin(3 * leftPhase));
    const doubleBounce = 0.5 * (1 - Math.cos(2 * leftPhase));

    const idleBreathChest =
      (0.62 * Math.sin(this.idlePhase) +
        0.38 * Math.sin(this.idlePhase - 0.35)) *
      secondaryScale;
    const idleShift = Math.sin(this._idleWeightPhase + 0.6) * secondaryScale;
    const idleMicro = Math.sin(this._idleMicroPhase + 1.4) * secondaryScale;
    const idleHeadScan = skipHeadAndNeck
      ? 0
      : (Math.sin(this._idleScanPhase) * 0.025 +
          Math.sin(this._idleMicroPhase * 2 + 0.5) * 0.006) *
        idleWeight *
        secondaryScale;
    const idleHeadTilt = skipHeadAndNeck
      ? 0
      : (idleShift * 0.012 + idleMicro * 0.004) * idleWeight * secondaryScale;

    const pelvis = rig.pelvisPivot;
    const spine = rig.spinePivot || rig.upperBodyPivot;
    const neck = rig.neckPivot;
    const head = rig.headPivot;

    const leftShoulder = rig.leftShoulderPivot || rig.leftArmPivot;
    const leftElbow = rig.leftElbowPivot;
    const leftWrist = rig.leftWristPivot;
    const rightShoulder = rig.rightShoulderPivot || rig.rightArmPivot;
    const rightElbow = rig.rightElbowPivot;
    const rightWrist = rig.rightWristPivot;

    const leftHip = rig.leftHipPivot || rig.leftLegPivot;
    const leftKnee = rig.leftKneePivot;
    const leftAnkle = rig.leftAnklePivot;
    const rightHip = rig.rightHipPivot || rig.rightLegPivot;
    const rightKnee = rig.rightKneePivot;
    const rightAnkle = rig.rightAnklePivot;

    // --- Pelvis & Thoracic Spine Figure-8 Kinematics ---
    const pelvisShiftX =
      (strideCos * lerp(0.016, 0.011, sprintRatio) * loco * secondaryScale +
        (idleShift * 0.009 + 0.003 * secondaryScale) * idleWeight) ||
      0;
    const pelvisX =
      (cfg.sprintPelvisLean * this.sprintWeight * gaitScale * activeLeanScale) ||
      0;
    const pelvisYawAmp =
      lerp(cfg.walkPelvisTwist, cfg.sprintPelvisTwist, sprintRatio) *
      secondaryScale;
    const pelvisRollAmp =
      lerp(cfg.walkPelvisRoll, cfg.sprintPelvisRoll, sprintRatio) *
      secondaryScale;
    const pelvisY =
      (-strideSin * pelvisYawAmp * loco +
        idleShift * cfg.idlePelvisTwist * idleWeight) ||
      0;
    const pelvisRollWave = Math.cos(leftPhase - 0.18);
    const pelvisZ =
      (pelvisRollWave * pelvisRollAmp * loco +
        (idleShift + 0.15 * secondaryScale) * cfg.idlePelvisRoll * idleWeight) ||
      0;

    const spineCounterLag = Math.sin(leftPhase - 0.16);
    const spineLean =
      ((lerp(cfg.walkTorsoLean, cfg.sprintTorsoLean, sprintRatio) *
        gaitScale *
        activeLeanScale -
        doubleBounce *
          lerp(0.012, 0.022, sprintRatio) *
          secondaryScale *
          activeLeanScale) *
        loco +
        (-0.01 * secondaryScale +
          idleBreathChest * cfg.idleTorsoPitch +
          idleMicro * 0.003) *
          idleWeight) ||
      0;
    const locoSpineTwist =
      (spineCounterLag *
        lerp(cfg.walkTorsoTwist, cfg.sprintTorsoTwist, sprintRatio) *
        loco *
        gaitScale -
        (idleShift * 0.01 - idleMicro * 0.003) * idleWeight) ||
      0;
    const fpLookSpineTwist = fpEmbodiedActive
      ? (fpLookYawDelta * activeTwistFactor) || 0
      : 0;
    const spineTwist = locoSpineTwist + fpLookSpineTwist;
    const spineRoll =
      (-pelvisRollWave *
        lerp(cfg.walkTorsoRoll, cfg.sprintTorsoRoll, sprintRatio) *
        loco *
        secondaryScale -
        (idleShift + 0.12 * secondaryScale) * 0.013 * idleWeight) ||
      0;

    // --- Leg Kinematics (Hip -> Knee -> Ankle with Loading Yield & Foot Roll) ---
    const legAmp =
      lerp(cfg.walkLegSwing, cfg.sprintLegSwing, sprintRatio) * loco * gaitScale;
    const baseKnee =
      lerp(cfg.walkKneeBaseBend, cfg.sprintKneeBaseBend, sprintRatio) * gaitScale;
    const swingKnee =
      lerp(cfg.walkKneeSwingBend, cfg.sprintKneeSwingBend, sprintRatio) * gaitScale;
    const stanceKnee =
      lerp(cfg.walkKneeStanceBend, cfg.sprintKneeStanceBend, sprintRatio) *
      gaitScale;
    const heelStrikePitch =
      lerp(cfg.walkHeelStrikePitch, cfg.sprintHeelStrikePitch, sprintRatio) *
      gaitScale;
    const pushOffPitch =
      lerp(cfg.walkPushOffPitch, cfg.sprintPushOffPitch, sprintRatio) * gaitScale;
    const swingAnkleDorsi = lerp(0.19, 0.25, sprintRatio) * gaitScale;

    const leftIdleHipX = 0.022 * secondaryScale + idleShift * 0.008;
    const rightIdleHipX = 0.016 * secondaryScale - idleShift * 0.008;
    const leftIdleKneeX =
      -cfg.idleKneeBend * secondaryScale * (1.08 + idleShift * 0.26);
    const rightIdleKneeX =
      -cfg.idleKneeBend * secondaryScale * (0.92 - idleShift * 0.26);
    const leftIdleAnkleX = -(leftIdleHipX + leftIdleKneeX);
    const rightIdleAnkleX = -(rightIdleHipX + rightIdleKneeX);

    // Left Leg
    const leftS = strideSin;
    const leftC = strideCos;
    const leftSwingBell = smoothUnitBell(Math.max(0, Math.cos(leftPhase - 0.22)));
    const leftLoadingYield = smoothUnitBell(
      Math.max(0, Math.sin(leftPhase - 1.95))
    );
    const leftStanceBell = smoothUnitBell(Math.max(0, -leftC));
    const leftContact = clamp(0.78 - 0.78 * leftC, 0, 1);

    const leftHipBaseX =
      (hipSweepWave * legAmp +
        cfg.sprintHipDrive * sprintRatio * leftSwingBell * loco * gaitScale +
        leftIdleHipX * idleWeight) ||
      0;
    const leftLocoKneeX = -(
      baseKnee +
      swingKnee * leftSwingBell +
      stanceKnee * (0.65 * leftStanceBell + 0.5 * leftLoadingYield)
    );
    const leftKneeBaseX =
      clamp(lerp(leftIdleKneeX, leftLocoKneeX, loco), -1.75, 0) || 0;
    const leftPushCurve = Math.pow(Math.max(0, -leftS), 0.85);
    const leftTargetWorldPitch =
      leftS >= 0
        ? heelStrikePitch * leftS * (1 - 0.35 * leftLoadingYield)
        : pushOffPitch * leftPushCurve;
    const leftStanceAnkleX =
      leftTargetWorldPitch - (pelvisX + leftHipBaseX + leftKneeBaseX);
    const leftLocoAnkleX = clamp(
      lerp(swingAnkleDorsi, leftStanceAnkleX, leftContact),
      -0.64,
      0.52
    );
    const leftAnkleBaseX = lerp(leftIdleAnkleX, leftLocoAnkleX, loco) || 0;

    // Right Leg
    const rightS = -strideSin;
    const rightC = -strideCos;
    const rightSwingBell = smoothUnitBell(
      Math.max(0, Math.cos(rightPhase - 0.22))
    );
    const rightLoadingYield = smoothUnitBell(
      Math.max(0, Math.sin(rightPhase - 1.95))
    );
    const rightStanceBell = smoothUnitBell(Math.max(0, -rightC));
    const rightContact = clamp(0.78 - 0.78 * rightC, 0, 1);

    const rightHipBaseX =
      (-hipSweepWave * legAmp +
        cfg.sprintHipDrive * sprintRatio * rightSwingBell * loco * gaitScale +
        rightIdleHipX * idleWeight) ||
      0;
    const rightLocoKneeX = -(
      baseKnee +
      swingKnee * rightSwingBell +
      stanceKnee * (0.65 * rightStanceBell + 0.5 * rightLoadingYield)
    );
    const rightKneeBaseX =
      clamp(lerp(rightIdleKneeX, rightLocoKneeX, loco), -1.75, 0) || 0;
    const rightPushCurve = Math.pow(Math.max(0, -rightS), 0.85);
    const rightTargetWorldPitch =
      rightS >= 0
        ? heelStrikePitch * rightS * (1 - 0.35 * rightLoadingYield)
        : pushOffPitch * rightPushCurve;
    const rightStanceAnkleX =
      rightTargetWorldPitch - (pelvisX + rightHipBaseX + rightKneeBaseX);
    const rightLocoAnkleX = clamp(
      lerp(swingAnkleDorsi, rightStanceAnkleX, rightContact),
      -0.64,
      0.52
    );
    const rightAnkleBaseX = lerp(rightIdleAnkleX, rightLocoAnkleX, loco) || 0;

    // Crouch kinematic overlay (keeps boot soles grounded via computeBootMinRelY)
    const crouchLeftHipX = 0.88;
    const crouchLeftKneeX = -1.66;
    const crouchLeftAnkleX = -(pelvisX + crouchLeftHipX + crouchLeftKneeX);
    const crouchRightHipX = 0.96;
    const crouchRightKneeX = -1.74;
    const crouchRightAnkleX = -(pelvisX + crouchRightHipX + crouchRightKneeX);

    const leftHipX = lerp(leftHipBaseX, crouchLeftHipX, crouchW);
    const leftKneeX = lerp(leftKneeBaseX, crouchLeftKneeX, crouchW);
    const leftAnkleX = lerp(leftAnkleBaseX, crouchLeftAnkleX, crouchW);
    const rightHipX = lerp(rightHipBaseX, crouchRightHipX, crouchW);
    const rightKneeX = lerp(rightKneeBaseX, crouchRightKneeX, crouchW);
    const rightAnkleX = lerp(rightAnkleBaseX, crouchRightAnkleX, crouchW);

    // --- Grounding & Pelvis Height ---
    const leftBootMinY = computeBootMinRelY(
      pelvisX,
      pelvisZ,
      leftHipX,
      leftKneeX,
      leftAnkleX,
      -1
    );
    const rightBootMinY = computeBootMinRelY(
      pelvisX,
      pelvisZ,
      rightHipX,
      rightKneeX,
      rightAnkleX,
      1
    );
    const minBootRelY =
      leftBootMinY < rightBootMinY ? leftBootMinY : rightBootMinY;
    const groundedPelvisY =
      this._restPelvisY - (DEFAULT_PELVIS_Y + minBootRelY);
    const sprintFlightLift =
      cfg.sprintFlightLift *
      doubleBounce *
      this.sprintWeight *
      secondaryScale;

    if (pelvis) {
      if (pelvis.position) {
        pelvis.position.x = pelvisShiftX;
        pelvis.position.y = groundedPelvisY + sprintFlightLift;
        pelvis.position.z = 0;
      }
      pelvis.rotation.x = pelvisX;
      pelvis.rotation.y = pelvisY;
      pelvis.rotation.z = pelvisZ;
    }

    const hipTurnout = lerp(0.036, 0.02, sprintRatio) * gaitScale;
    const ankleTurnout = lerp(0.038, 0.022, sprintRatio) * gaitScale;

    if (leftHip) {
      leftHip.rotation.x = leftHipX;
      leftHip.rotation.y = hipTurnout + idleShift * 0.012 * idleWeight;
      leftHip.rotation.z = 0;
      if (leftHip.position) {
        leftHip.position.y = this._restLeftLegY;
      }
    }
    if (leftKnee) {
      leftKnee.rotation.x = leftKneeX;
    }
    if (leftAnkle) {
      leftAnkle.rotation.x = leftAnkleX;
      leftAnkle.rotation.y = ankleTurnout;
      leftAnkle.rotation.z = 0;
    }

    if (rightHip) {
      rightHip.rotation.x = rightHipX;
      rightHip.rotation.y = -hipTurnout - idleShift * 0.012 * idleWeight;
      rightHip.rotation.z = 0;
      if (rightHip.position) {
        rightHip.position.y = this._restRightLegY;
      }
    }
    if (rightKnee) {
      rightKnee.rotation.x = rightKneeX;
    }
    if (rightAnkle) {
      rightAnkle.rotation.x = rightAnkleX;
      rightAnkle.rotation.y = -ankleTurnout;
      rightAnkle.rotation.z = 0;
    }

    // --- Arm Kinematics (Shoulder -> Elbow -> Wrist) & 3P Weapon Action Sync ---
    // Weapon telemetry for third-person carry, ADS aim, recoil, and 7-phase reload
    const weaponState = motionState?.weaponState || WEAPON_STATES.EMPTY_HANDS;
    const tpWeaponVisible = Boolean(
      !fpEmbodiedActive && motionState?.tpWeaponActive
    );
    const chamberLoaded =
      typeof motionState?.chamberLoaded === 'boolean'
        ? motionState.chamberLoaded
        : true;
    const isTpReloading =
      tpWeaponVisible &&
      (weaponState === WEAPON_STATES.RELOADING ||
        Boolean(motionState?.weaponReloading));
    const weaponRecoilWeight = tpWeaponVisible
      ? clamp(
          Number.isFinite(motionState?.weaponRecoilWeight)
            ? motionState.weaponRecoilWeight
            : 0,
          0,
          1
        )
      : 0;

    let tpReloadSample = null;
    if (isTpReloading) {
      const reloadProgress = Number.isFinite(motionState?.weaponReloadProgress)
        ? clamp(motionState.weaponReloadProgress, 0, 1)
        : 0;
      tpReloadSample = evaluateFlareReloadTimeline(
        reloadProgress,
        this._tpReloadSample
      );
      if (rig.flareGun && !rig.flareGun.isDisposed) {
        rig.flareGun.applyReloadVisuals(tpReloadSample, chamberLoaded);
        const lockCock = tpReloadSample.hasCommittedVisual
          ? (1 - tpReloadSample.barrelBreak) * 0.65
          : 0;
        rig.flareGun.setActionState(lockCock, 0);
        this._tpWeaponNeedsReset = true;
        this._tpWeaponResetState = null;
        this._tpLastHammerCock = lockCock;
        this._tpLastTriggerPull = 0;
      }
    } else if (tpWeaponVisible) {
      if (rig.flareGun && !rig.flareGun.isDisposed) {
        const targetResetState = chamberLoaded ? 'loaded' : 'unloaded';
        if (this._tpWeaponResetState !== targetResetState) {
          rig.flareGun.resetReloadVisuals(chamberLoaded);
          this._tpWeaponResetState = targetResetState;
        }
        const triggerPull = clamp(weaponRecoilWeight * 1.4, 0, 1);
        const hammerCock = chamberLoaded
          ? (1 - clamp(weaponRecoilWeight * 1.6, 0, 1)) * 0.65
          : 0;
        if (
          hammerCock !== this._tpLastHammerCock ||
          triggerPull !== this._tpLastTriggerPull
        ) {
          rig.flareGun.setActionState(hammerCock, triggerPull);
          this._tpLastHammerCock = hammerCock;
          this._tpLastTriggerPull = triggerPull;
        }
        this._tpWeaponNeedsReset = true;
      }
    } else if (
      this._tpWeaponNeedsReset &&
      rig.flareGun &&
      !rig.flareGun.isDisposed
    ) {
      // Reset hidden 3P weapon once on transition instead of every frame in 1P
      rig.flareGun.resetReloadVisuals(chamberLoaded);
      rig.flareGun.setActionState(0, 0);
      this._tpWeaponNeedsReset = false;
      this._tpWeaponResetState = chamberLoaded ? 'loaded' : 'unloaded';
      this._tpLastHammerCock = 0;
      this._tpLastTriggerPull = 0;
    }

    if (!skipArms) {
      const armAmp =
        lerp(cfg.walkArmSwing, cfg.sprintArmSwing, sprintRatio) * loco * gaitScale;
      const armForwardBias =
        cfg.sprintArmBendPitch * this.sprintWeight * gaitScale;
      const shoulderAbduct =
        (0.044 * (1 - this.sprintWeight) + 0.084 * this.sprintWeight) * gaitScale;
      const locoElbowBase =
        lerp(cfg.walkElbowBaseBend, cfg.sprintElbowBaseBend, sprintRatio) *
        gaitScale;
      const locoElbowSwing =
        lerp(cfg.walkElbowSwingBend, cfg.sprintElbowSwingBend, sprintRatio) *
        gaitScale;
      const elbowInwardYaw =
        (0.045 * this.walkWeight + 0.145 * this.sprintWeight) * gaitScale;
      const wristInwardRoll = (0.052 + 0.018 * this.sprintWeight) * gaitScale;

      const leftArmSwing = -strideSin;
      const rightArmSwing = strideSin;
      const leftArmLag = -Math.sin(leftPhase - 0.22);
      const rightArmLag = Math.sin(leftPhase - 0.22);
      const leftWristLag = -Math.sin(leftPhase - 0.38);
      const rightWristLag = Math.sin(leftPhase - 0.38);

      const weaponTransitionProgress = Number.isFinite(
        motionState?.weaponTransitionProgress
      )
        ? clamp(motionState.weaponTransitionProgress, 0, 1)
        : 0;
      let tpDrawBlend = 0;
      if (tpWeaponVisible) {
        if (weaponState === WEAPON_STATES.DRAWING) {
          tpDrawBlend = smoothUnitBell(weaponTransitionProgress);
        } else if (weaponState === WEAPON_STATES.HOLSTERING) {
          tpDrawBlend = 1 - smoothUnitBell(weaponTransitionProgress);
        } else if (
          weaponState === WEAPON_STATES.READY ||
          weaponState === WEAPON_STATES.AIMING ||
          weaponState === WEAPON_STATES.RELOADING
        ) {
          tpDrawBlend = 1;
        }
      }
      const weaponAimWeight = tpWeaponVisible
        ? clamp(
            Number.isFinite(motionState?.weaponAimWeight)
              ? motionState.weaponAimWeight
              : 0,
            0,
            1
          )
        : 0;
      const tpLookPitch = Number.isFinite(motionState?.weaponLookPitch)
        ? clamp(motionState.weaponLookPitch, -0.85, 0.85)
        : 0;

      const tpReloadEnv =
        tpReloadSample && Number.isFinite(tpReloadSample.reloadEnvelope)
          ? clamp(tpReloadSample.reloadEnvelope, 0, 1)
          : 0;

      // Base locomotion arm angles
      let lShoulderX =
        (leftArmSwing * armAmp * 1.02 +
          armForwardBias +
          (idleBreathChest * cfg.idleArmSway + idleMicro * 0.005) * idleWeight) ||
        0;
      let lShoulderY =
        ((-Math.max(0, leftArmSwing) * (0.045 + 0.065 * sprintRatio) +
          spineTwist * 0.18) *
          loco) ||
        0;
      let lShoulderZ =
        -(
          shoulderAbduct +
          idleBreathChest * 0.006 * idleWeight +
          doubleBounce * 0.008 * loco * secondaryScale
        ) || 0;

      const leftIdleElbow =
        cfg.idleElbowBend * secondaryScale +
        0.024 * secondaryScale +
        idleBreathChest * 0.017;
      const leftLocoElbow = clamp(
        locoElbowBase + locoElbowSwing * leftArmLag,
        0.1,
        1.75
      );
      let lElbowX = lerp(leftIdleElbow, leftLocoElbow, loco) || 0;
      let lElbowY = -elbowInwardYaw * loco;

      const leftIdleWrist = (-0.044 + idleBreathChest * 0.015) * secondaryScale;
      const leftLocoWrist = lerp(
        -0.038 - leftWristLag * 0.095,
        0.042 - leftWristLag * 0.06,
        sprintRatio
      );
      let lWristX = lerp(leftIdleWrist, leftLocoWrist, loco) || 0;
      let lWristY = (-leftWristLag * 0.035 * loco) || 0;
      let lWristZ = (wristInwardRoll + idleMicro * 0.008 * idleWeight) || 0;

      let rShoulderX =
        (rightArmSwing * armAmp * 0.97 +
          armForwardBias -
          (idleBreathChest * (cfg.idleArmSway * 0.9) - idleMicro * 0.004) *
            idleWeight) ||
        0;
      let rShoulderY =
        ((Math.max(0, rightArmSwing) * (0.045 + 0.065 * sprintRatio) +
          spineTwist * 0.18) *
          loco) ||
        0;
      let rShoulderZ =
        (shoulderAbduct +
          idleBreathChest * 0.006 * idleWeight +
          doubleBounce * 0.008 * loco * secondaryScale) ||
        0;

      const rightIdleElbow =
        cfg.idleElbowBend * secondaryScale -
        0.016 * secondaryScale -
        idleBreathChest * 0.013;
      const rightLocoElbow = clamp(
        locoElbowBase + locoElbowSwing * rightArmLag,
        0.1,
        1.75
      );
      let rElbowX = lerp(rightIdleElbow, rightLocoElbow, loco) || 0;
      let rElbowY = elbowInwardYaw * loco;

      const rightIdleWrist = (-0.036 - idleBreathChest * 0.013) * secondaryScale;
      const rightLocoWrist = lerp(
        -0.038 - rightWristLag * 0.095,
        0.042 - rightWristLag * 0.06,
        sprintRatio
      );
      let rWristX = lerp(rightIdleWrist, rightLocoWrist, loco) || 0;
      let rWristY = (rightWristLag * 0.035 * loco) || 0;
      let rWristZ = (-wristInwardRoll + idleMicro * 0.006 * idleWeight) || 0;

      // Third-person weapon overlay: ready carry, ADS two-hand aim, firing recoil, 7-phase reload
      if (tpDrawBlend > 1e-4) {
        const recoilScale = this.reducedMotion ? 0.45 : 1.0;
        const recoilPitch = weaponRecoilWeight * 0.28 * recoilScale;

        let wRShoulderX = lerp(0.56, 1.38 + tpLookPitch * 0.92, weaponAimWeight) + recoilPitch;
        let wRShoulderY = lerp(-0.1, -0.18, weaponAimWeight);
        let wRShoulderZ = lerp(0.14, 0.08, weaponAimWeight);
        let wRElbowX = lerp(0.92, 0.28, weaponAimWeight) + weaponRecoilWeight * 0.18 * recoilScale;
        let wRElbowY = lerp(0.12, 0.06, weaponAimWeight);
        let wRWristX = lerp(-0.26, -0.14, weaponAimWeight) + weaponRecoilWeight * 0.12 * recoilScale;
        const wRWristY = 0;
        let wRWristZ = lerp(-0.08, -0.02, weaponAimWeight);

        if (tpReloadEnv > 1e-4 && tpReloadSample) {
          const bOpen = tpReloadSample.barrelBreak || 0;
          const lockSnap = tpReloadSample.lockSnap || 0;
          wRShoulderX = lerp(wRShoulderX, 0.88 - bOpen * 0.06 + lockSnap * 0.1, tpReloadEnv);
          wRShoulderY = lerp(wRShoulderY, 0.26, tpReloadEnv);
          wRShoulderZ = lerp(wRShoulderZ, -0.14, tpReloadEnv);
          wRElbowX = lerp(wRElbowX, 1.24, tpReloadEnv);
          wRElbowY = lerp(wRElbowY, 0.24, tpReloadEnv);
          wRWristX = lerp(wRWristX, -0.22 + lockSnap * 0.14, tpReloadEnv);
          wRWristZ = lerp(wRWristZ, 0.28, tpReloadEnv);
        }

        rShoulderX = lerp(rShoulderX, wRShoulderX, tpDrawBlend);
        rShoulderY = lerp(rShoulderY, wRShoulderY, tpDrawBlend);
        rShoulderZ = lerp(rShoulderZ, wRShoulderZ, tpDrawBlend);
        rElbowX = lerp(rElbowX, wRElbowX, tpDrawBlend);
        rElbowY = lerp(rElbowY, wRElbowY, tpDrawBlend);
        rWristX = lerp(rWristX, wRWristX, tpDrawBlend);
        rWristY = lerp(rWristY, wRWristY, tpDrawBlend);
        rWristZ = lerp(rWristZ, wRWristZ, tpDrawBlend);

        const leftSupportBlend = clamp(
          tpDrawBlend * Math.max(weaponAimWeight * 0.95, tpReloadEnv),
          0,
          1
        );
        if (leftSupportBlend > 1e-4) {
          let wLShoulderX = 1.12 + tpLookPitch * 0.72 + recoilPitch * 0.65;
          let wLShoulderY = 0.42;
          let wLShoulderZ = -0.16;
          let wLElbowX = 0.92;
          let wLElbowY = -0.18;
          let wLWristX = -0.12;
          let wLWristZ = 0.26;

          if (tpReloadEnv > 1e-4 && tpReloadSample) {
            const t = tpReloadSample.progress || 0;
            const pouchDip = t >= 0.44 && t < 0.58 ? Math.sin(((t - 0.44) / 0.14) * Math.PI) : 0;
            const breechPush = t >= 0.58 && t < 0.72 ? Math.sin(((t - 0.58) / 0.14) * Math.PI) : 0;
            wLShoulderX = lerp(wLShoulderX, 0.86 - pouchDip * 0.45 + breechPush * 0.18, tpReloadEnv);
            wLShoulderY = lerp(wLShoulderY, 0.48 - pouchDip * 0.18, tpReloadEnv);
            wLShoulderZ = lerp(wLShoulderZ, -0.12 - pouchDip * 0.14, tpReloadEnv);
            wLElbowX = lerp(wLElbowX, 1.32 - pouchDip * 0.32 + breechPush * 0.15, tpReloadEnv);
            wLElbowY = lerp(wLElbowY, -0.28, tpReloadEnv);
            wLWristX = lerp(wLWristX, 0.08 - pouchDip * 0.25, tpReloadEnv);
            wLWristZ = lerp(wLWristZ, 0.42, tpReloadEnv);
          }

          lShoulderX = lerp(lShoulderX, wLShoulderX, leftSupportBlend);
          lShoulderY = lerp(lShoulderY, wLShoulderY, leftSupportBlend);
          lShoulderZ = lerp(lShoulderZ, wLShoulderZ, leftSupportBlend);
          lElbowX = lerp(lElbowX, wLElbowX, leftSupportBlend);
          lElbowY = lerp(lElbowY, wLElbowY, leftSupportBlend);
          lWristX = lerp(lWristX, wLWristX, leftSupportBlend);
          lWristZ = lerp(lWristZ, wLWristZ, leftSupportBlend);
        }
      }

      // World-space interaction arm pose (FP_INTERACTION_ARMS / hazard handling when no TP weapon out)
      if (interactionArmW > 1e-4 && tpDrawBlend <= 1e-4) {
        const workWave =
          (Math.sin(this.idlePhase * 1.45) * 0.045) *
          (this.reducedMotion ? 0 : 1);
        lShoulderX = lerp(lShoulderX, 1.04 + workWave, interactionArmW);
        lShoulderY = lerp(lShoulderY, 0.22, interactionArmW);
        lShoulderZ = lerp(lShoulderZ, -0.06, interactionArmW);
        lElbowX = lerp(lElbowX, 0.56 - workWave * 0.5, interactionArmW);
        lElbowY = lerp(lElbowY, -0.14, interactionArmW);
        lWristX = lerp(lWristX, -0.1, interactionArmW);
        lWristZ = lerp(lWristZ, 0.22, interactionArmW);

        rShoulderX = lerp(rShoulderX, 1.06 - workWave, interactionArmW);
        rShoulderY = lerp(rShoulderY, -0.22, interactionArmW);
        rShoulderZ = lerp(rShoulderZ, 0.06, interactionArmW);
        rElbowX = lerp(rElbowX, 0.54 + workWave * 0.5, interactionArmW);
        rElbowY = lerp(rElbowY, 0.14, interactionArmW);
        rWristX = lerp(rWristX, -0.1, interactionArmW);
        rWristZ = lerp(rWristZ, -0.22, interactionArmW);
      }

      if (leftShoulder) {
        if (leftShoulder.position) {
          leftShoulder.position.x = this._restLeftShoulderX;
          leftShoulder.position.y = this._restLeftShoulderY;
          leftShoulder.position.z = 0;
        }
        leftShoulder.rotation.x = lShoulderX;
        leftShoulder.rotation.y = lShoulderY;
        leftShoulder.rotation.z = lShoulderZ;
      }
      if (leftElbow) {
        leftElbow.rotation.x = lElbowX;
        leftElbow.rotation.y = lElbowY;
      }
      if (leftWrist) {
        leftWrist.rotation.x = lWristX;
        leftWrist.rotation.y = lWristY;
        leftWrist.rotation.z = lWristZ;
      }

      if (rightShoulder) {
        if (rightShoulder.position) {
          rightShoulder.position.x = this._restRightShoulderX;
          rightShoulder.position.y = this._restRightShoulderY;
          rightShoulder.position.z = 0;
        }
        rightShoulder.rotation.x = rShoulderX;
        rightShoulder.rotation.y = rShoulderY;
        rightShoulder.rotation.z = rShoulderZ;
      }
      if (rightElbow) {
        rightElbow.rotation.x = rElbowX;
        rightElbow.rotation.y = rElbowY;
      }
      if (rightWrist) {
        rightWrist.rotation.x = rWristX;
        rightWrist.rotation.y = rWristY;
        rightWrist.rotation.z = rWristZ;
      }
    }

    // --- Spine, Neck & Head Stabilization ---
    const crouchedSpineLean = spineLean - 0.14 * crouchW * activeLeanScale;
    if (spine) {
      if (spine.position) {
        spine.position.y =
          this._restSpineY +
          idleBreathChest * cfg.idleChestBreathLift * idleWeight;
      }
      spine.rotation.x = crouchedSpineLean;
      spine.rotation.y = spineTwist;
      spine.rotation.z = spineRoll;
    }

    if (!skipHeadAndNeck) {
      const totalLean = pelvisX + crouchedSpineLean;
      const totalYaw = pelvisY + locoSpineTwist;
      const totalRoll = pelvisZ + spineRoll;
      const fpNeckLookFollow = fpEmbodiedActive ? fpLookYawDelta * 0.25 : 0;
      const stepNod =
        doubleBounce * lerp(0.008, 0.012, sprintRatio) * loco * secondaryScale;

      if (neck) {
        neck.rotation.x =
          (-totalLean * 0.42 -
            idleBreathChest * 0.008 * idleWeight +
            stepNod * 0.4 +
            0.05 * crouchW) ||
          0;
        neck.rotation.y = (-totalYaw * 0.46 + fpNeckLookFollow) || 0;
        neck.rotation.z = (-totalRoll * 0.46) || 0;
      }
      if (head) {
        head.rotation.x =
          (-totalLean * (cfg.headCounterPitchFactor * 0.85) +
            idleBreathChest * 0.006 * idleWeight +
            stepNod * 0.6 +
            0.04 * crouchW) ||
          0;
        head.rotation.y = (-totalYaw * 0.46 + idleHeadScan + fpNeckLookFollow) || 0;
        head.rotation.z = (-totalRoll * 0.46 + idleHeadTilt) || 0;
      }
    }
  }

  dispose() {
    if (this.isDisposed) return false;
    this.isDisposed = true;
    const pivot = this.rig?.presentationPivot;
    this.reset();
    if (pivot?.position) {
      pivot.position.z = 0;
    }
    this.rig = null;
    this.playerGroup = null;
    return true;
  }
}
