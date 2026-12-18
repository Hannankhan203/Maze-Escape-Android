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

export const RUBBLE_ANIM_MODES = Object.freeze({
  NONE: 'none',
  PICKUP: 'pickup',
  CARRY: 'carry',
  PLACE: 'place',
});

export const FURNITURE_ANIM_MODES = Object.freeze({
  NONE: 'none',
  GRIP: 'grip',
  PUSH_DRAG: 'push_drag',
  RELEASE: 'release',
});

export const PIPES_ANIM_MODES = Object.freeze({
  NONE: 'none',
  PICKUP: 'pickup',
  CARRY: 'carry',
  PLACE: 'place',
  PUSH_DRAG: 'push_drag',
  GRIP: 'pickup',
  RELEASE: 'place',
});

export const STEAM_REPAIR_ANIM_MODES = Object.freeze({
  NONE: 'none',
  REPAIR: 'repair',
});

export const ELECTRICAL_WIRING_ANIM_MODES = Object.freeze({
  NONE: 'none',
  NEUTRALIZE: 'neutralize',
});

export const FLOOR_GRATE_ANIM_MODES = Object.freeze({
  NONE: 'none',
  SECURE: 'secure',
});

export const WALL_COLLAPSE_ANIM_MODES = Object.freeze({
  NONE: 'none',
  CLEAR: 'clear',
});

export const WATER_TANK_ANIM_MODES = Object.freeze({
  NONE: 'none',
  CLEAR: 'clear',
});

export const SUSPENDED_MACHINERY_ANIM_MODES = Object.freeze({
  NONE: 'none',
  CLEAR: 'clear',
});

export const VENTILATION_DUCT_ANIM_MODES = Object.freeze({
  NONE: 'none',
  CLEAR: 'clear',
});

export const METAL_CUPBOARD_ANIM_MODES = {
  NONE: 'none',
  ENTER_OPEN: 'enter_open',
  ENTER_STEP_IN: 'enter_step_in',
  ENTER_SETTLE: 'enter_settle',
  ENTER_CLOSE: 'enter_close',
  CONCEALED: 'concealed',
  EXIT_OPEN_FAST: 'exit_open_fast',
  EXIT_EMERGE_FAST: 'exit_emerge_fast',
  EXIT_STAND_FAST: 'exit_stand_fast',
  EXIT_OPEN_CAUTIOUS: 'exit_open_cautious',
  EXIT_EMERGE_CAUTIOUS: 'exit_emerge_cautious',
  EXIT_STAND_CAUTIOUS: 'exit_stand_cautious',
};

export const ELEVATED_PLATFORM_ANIM_MODES = {
  NONE: 'none',
  ENTER_APPROACH: 'enter_approach',
  ENTER_REACH: 'enter_reach',
  ENTER_GRIP: 'enter_grip',
  ENTER_PULL_UP: 'enter_pull_up',
  ENTER_TRANSITION: 'enter_transition',
  ENTER_SETTLE: 'enter_settle',
  CONCEALED: 'concealed',
  EXIT_PREPARE_FAST: 'exit_prepare_fast',
  EXIT_GRIP_EDGE_FAST: 'exit_grip_edge_fast',
  EXIT_CLIMB_DOWN_FAST: 'exit_climb_down_fast',
  EXIT_LAND_FAST: 'exit_land_fast',
  EXIT_PREPARE_CAUTIOUS: 'exit_prepare_cautious',
  EXIT_GRIP_EDGE_CAUTIOUS: 'exit_grip_edge_cautious',
  EXIT_CLIMB_DOWN_CAUTIOUS: 'exit_climb_down_cautious',
  EXIT_LAND_CAUTIOUS: 'exit_land_cautious',
};

export const PIPE_CRAWLSPACE_ANIM_MODES = {
  NONE: 'none',
  ENTER_APPROACH: 'enter_approach',
  ENTER_CROUCH: 'enter_crouch',
  ENTER_REACH: 'enter_reach',
  ENTER_SWEEP_CURTAIN: 'enter_sweep_curtain',
  ENTER_CRAWL: 'enter_crawl',
  ENTER_SETTLE: 'enter_settle',
  CONCEALED: 'concealed',
  EXIT_PREPARE_FAST: 'exit_prepare_fast',
  EXIT_SWEEP_CURTAIN_FAST: 'exit_sweep_curtain_fast',
  EXIT_CRAWL_OUT_FAST: 'exit_crawl_out_fast',
  EXIT_RELEASE_CURTAIN_FAST: 'exit_release_curtain_fast',
  EXIT_STAND_FAST: 'exit_stand_fast',
  EXIT_PREPARE_CAUTIOUS: 'exit_prepare_cautious',
  EXIT_SWEEP_CURTAIN_CAUTIOUS: 'exit_sweep_curtain_cautious',
  EXIT_CRAWL_OUT_CAUTIOUS: 'exit_crawl_out_cautious',
  EXIT_RELEASE_CURTAIN_CAUTIOUS: 'exit_release_curtain_cautious',
  EXIT_STAND_CAUTIOUS: 'exit_stand_cautious',
};

export const MACHINERY_ANIM_MODES = {
  NONE: 'none',
  ENTER_APPROACH: 'enter_approach',
  ENTER_REACH_UNLATCH: 'enter_reach_unlatch',
  ENTER_OPEN_DOOR: 'enter_open_door',
  ENTER_CROUCH_STEP: 'enter_crouch_step',
  ENTER_SQUEEZE_SETTLE: 'enter_squeeze_settle',
  ENTER_CLOSE_DOOR: 'enter_close_door',
  CONCEALED: 'concealed',
  EXIT_PREPARE_FAST: 'exit_prepare_fast',
  EXIT_OPEN_DOOR_FAST: 'exit_open_door_fast',
  EXIT_EXTRACT_FAST: 'exit_extract_fast',
  EXIT_CLOSE_STAND_FAST: 'exit_close_stand_fast',
  EXIT_PREPARE_CAUTIOUS: 'exit_prepare_cautious',
  EXIT_OPEN_DOOR_CAUTIOUS: 'exit_open_door_cautious',
  EXIT_EXTRACT_CAUTIOUS: 'exit_extract_cautious',
  EXIT_CLOSE_STAND_CAUTIOUS: 'exit_close_stand_cautious',
};

export const WALL_ALCOVE_ANIM_MODES = {
  NONE: 'none',
  ENTER_APPROACH: 'enter_approach',
  ENTER_ENTER: 'enter_enter',
  ENTER_TURN_ADJUST: 'enter_turn_adjust',
  ENTER_SETTLE: 'enter_settle',
  CONCEALED: 'concealed',
  EXIT_PREPARE_FAST: 'exit_prepare_fast',
  EXIT_STEP_OUT_FAST: 'exit_step_out_fast',
  EXIT_STAND_FAST: 'exit_stand_fast',
  EXIT_PREPARE_CAUTIOUS: 'exit_prepare_cautious',
  EXIT_STEP_OUT_CAUTIOUS: 'exit_step_out_cautious',
  EXIT_STAND_CAUTIOUS: 'exit_stand_cautious',
};

export const HEAVY_CURTAINS_ANIM_MODES = {
  NONE: 'none',
  APPROACH: 'approach',
  REACH: 'reach',
  SWEEP: 'sweep',
  WALK_THROUGH: 'walk_through',
  TURN_ADJUST: 'turn_adjust',
  SETTLE: 'settle',
  CONCEALED: 'concealed',
  EXIT_PREPARE: 'exit_prepare',
  EXIT_SWEEP: 'exit_sweep',
  EXIT_STEP_OUT: 'exit_step_out',
  EXIT_STAND: 'exit_stand',
};

export const FLOOR_HATCH_ANIM_MODES = {
  NONE: 'none',
  ENTER_APPROACH: 'enter_approach',
  ENTER_CROUCH_REACH: 'enter_crouch_reach',
  ENTER_OPEN_HATCH: 'enter_open_hatch',
  ENTER_TURN_STEP_DOWN: 'enter_turn_step_down',
  ENTER_CLIMB_DOWN: 'enter_climb_down',
  ENTER_SETTLE: 'enter_settle',
  ENTER_CLOSE_HATCH: 'enter_close_hatch',
  CONCEALED: 'concealed',
  EXIT_PREPARE_FAST: 'exit_prepare_fast',
  EXIT_OPEN_HATCH_FAST: 'exit_open_hatch_fast',
  EXIT_CLIMB_UP_FAST: 'exit_climb_up_fast',
  EXIT_CLOSE_STAND_FAST: 'exit_close_stand_fast',
  EXIT_PREPARE_CAUTIOUS: 'exit_prepare_cautious',
  EXIT_OPEN_HATCH_CAUTIOUS: 'exit_open_hatch_cautious',
  EXIT_CLIMB_UP_CAUTIOUS: 'exit_climb_up_cautious',
  EXIT_CLOSE_STAND_CAUTIOUS: 'exit_close_stand_cautious',
};

export const STORAGE_SHELVES_ANIM_MODES = {
  NONE: 'none',
  ENTER_APPROACH: 'enter_approach',
  ENTER_CROUCH: 'enter_crouch',
  ENTER_SWEEP_TARP: 'enter_sweep_tarp',
  ENTER_STEP_IN: 'enter_step_in',
  ENTER_TUCK: 'enter_tuck',
  ENTER_SETTLE: 'enter_settle',
  CONCEALED: 'concealed',
  EXIT_PREPARE_FAST: 'exit_prepare_fast',
  EXIT_SWEEP_FAST: 'exit_sweep_fast',
  EXIT_EMERGE_FAST: 'exit_emerge_fast',
  EXIT_STAND_FAST: 'exit_stand_fast',
  EXIT_PREPARE_CAUTIOUS: 'exit_prepare_cautious',
  EXIT_SWEEP_CAUTIOUS: 'exit_sweep_cautious',
  EXIT_EMERGE_CAUTIOUS: 'exit_emerge_cautious',
  EXIT_STAND_CAUTIOUS: 'exit_stand_cautious',
};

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

function smoothstep01(t) {
  const x = clamp(t, 0, 1);
  return x * x * (3 - 2 * x);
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

    // Procedural Rubble Handling channels (zero per-frame allocations)
    this._rubbleMode = RUBBLE_ANIM_MODES.NONE;
    this._rubbleProgress = 0;
    this._rubbleBlend = 0;
    this._rubbleCrouch = 0;
    this._rubbleReach = 0;
    this._rubbleCarry = 0;
    this._rubbleEffort = 0;
    this._rubbleGazeDown = 0;
    this._rubbleGripWidth = 0.34;
    this._rubbleReleaseOpen = 0;

    // Procedural Rotten Furniture Handling channels (zero per-frame allocations)
    this._furnitureMode = FURNITURE_ANIM_MODES.NONE;
    this._furnitureProgress = 0;
    this._furnitureBlend = 0;
    this._furnitureCrouch = 0;
    this._furnitureReach = 0;
    this._furnitureBrace = 0;
    this._furniturePushSign = 0;
    this._furnitureStrafeSign = 0;
    this._furnitureHeightNorm = 0;
    this._furnitureEffort = 0;
    this._furnitureGazeDown = 0;
    this._furnitureReleaseOpen = 0;

    // Procedural Falling Pipes & Fixtures Handling channels (zero per-frame allocations)
    this._pipesMode = PIPES_ANIM_MODES.NONE;
    this._pipesProgress = 0;
    this._pipesBlend = 0;
    this._pipesCrouch = 0;
    this._pipesReach = 0;
    this._pipesCarry = 0;
    this._pipesEffort = 0;
    this._pipesGazeDown = 0;
    this._pipesGripWidth = 0.52;
    this._pipesIsHeavy = true;
    this._pipesReleaseOpen = 0;
    this._pipesPushSign = 0;
    this._pipesStrafeSign = 0;
    this._pipesPlaceTurn = 0;

    // Procedural Steam Pipe Burst Tape Repair channels (zero per-frame allocations)
    this._steamRepairMode = STEAM_REPAIR_ANIM_MODES.NONE;
    this._steamRepairProgress = 0;
    this._steamRepairBlend = 0;
    this._steamRepairCrouch = 0;
    this._steamRepairReach = 0;
    this._steamRepairWrapPhase = 0;
    this._steamRepairTension = 0;
    this._steamRepairSmooth = 0;
    this._steamRepairEffort = 0;
    this._steamRepairGazeDown = 0;

    // Procedural Exposed Electrical Wiring Isolation Breaker Neutralization channels (zero per-frame allocations)
    this._elecMode = ELECTRICAL_WIRING_ANIM_MODES.NONE;
    this._elecProgress = 0;
    this._elecBlend = 0;
    this._elecCrouch = 0;
    this._elecReach = 0;
    this._elecGrip = 0;
    this._elecPull = 0;
    this._elecEffort = 0;
    this._elecGazeDown = 0;
    this._elecRelease = 0;

    // Procedural Collapsing Floor Grate Trench-Cover Securing channels (zero per-frame allocations)
    this._grateMode = FLOOR_GRATE_ANIM_MODES.NONE;
    this._grateProgress = 0;
    this._grateBlend = 0;
    this._grateCrouch = 0;
    this._grateReach = 0;
    this._grateSeat = 0;
    this._grateBolt = 0;
    this._grateBoltWave = 0;
    this._grateEffort = 0;
    this._grateGazeDown = 0;
    this._grateRelease = 0;

    // Procedural Fallen Wall Masonry Clearing channels (zero per-frame allocations)
    this._wcMode = WALL_COLLAPSE_ANIM_MODES.NONE;
    this._wcProgress = 0;
    this._wcBlend = 0;
    this._wcCrouch = 0;
    this._wcReach = 0;
    this._wcGrip = 0;
    this._wcLift = 0;
    this._wcCarryTurn = 0;
    this._wcSweepWave = 0;
    this._wcEffort = 0;
    this._wcGazeDown = 0;
    this._wcRelease = 0;

    // Procedural Fallen Water Tank Bracing & Clearing channels (zero per-frame allocations)
    this._wtMode = WATER_TANK_ANIM_MODES.NONE;
    this._wtProgress = 0;
    this._wtBlend = 0;
    this._wtCrouch = 0;
    this._wtReach = 0;
    this._wtGrip = 0;
    this._wtHeave = 0;
    this._wtShiftTurn = 0;
    this._wtSweepWave = 0;
    this._wtEffort = 0;
    this._wtGazeDown = 0;
    this._wtRelease = 0;

    // Procedural Fallen Suspended Machinery Clearing channels (zero per-frame allocations)
    this._smMode = SUSPENDED_MACHINERY_ANIM_MODES.NONE;
    this._smProgress = 0;
    this._smBlend = 0;
    this._smCrouch = 0;
    this._smReach = 0;
    this._smGrip = 0;
    this._smHeave = 0;
    this._smShiftTurn = 0;
    this._smSweepWave = 0;
    this._smEffort = 0;
    this._smGazeDown = 0;
    this._smRelease = 0;

    // Procedural Fallen Ventilation Duct Clearing channels (zero per-frame allocations)
    this._ductMode = VENTILATION_DUCT_ANIM_MODES.NONE;
    this._ductProgress = 0;
    this._ductBlend = 0;
    this._ductCrouch = 0;
    this._ductReach = 0;
    this._ductGrip = 0;
    this._ductHeave = 0;
    this._ductShiftTurn = 0;
    this._ductSweepWave = 0;
    this._ductEffort = 0;
    this._ductGazeDown = 0;
    this._ductRelease = 0;

    // Procedural Metal Cupboard hiding channels
    this._cupboardMode = METAL_CUPBOARD_ANIM_MODES.NONE;
    this._cupboardProgress = 0;
    this._cupboardBlend = 0;
    this._cupboardCrouch = 0;
    this._cupboardRightReach = 0;
    this._cupboardRightPull = 0;
    this._cupboardLeftReach = 0;
    this._cupboardLeftPull = 0;
    this._cupboardTuck = 0;
    this._cupboardStepWave = 0;
    this._cupboardHeadScan = 0;
    this._cupboardLookOutYaw = 0;
    this._cupboardBreathPhase = 0;
    this._cupboardUrgency = 0;

    // Procedural Elevated Platform hiding channels
    this._platformMode = ELEVATED_PLATFORM_ANIM_MODES.NONE;
    this._platformProgress = 0;
    this._platformBlend = 0;
    this._platformCrouch = 0;
    this._platformReach = 0;
    this._platformGrip = 0;
    this._platformPullUp = 0;
    this._platformMantle = 0;
    this._platformLegLift = 0;
    this._platformLandImpact = 0;
    this._platformStepWave = 0;
    this._platformHeadScan = 0;
    this._platformGazePitch = 0;
    this._platformBreathPhase = 0;
    this._platformUrgency = 0;
    this._platformBarLock = 0;
    this._platformBarTargetUp = 1.86;
    this._platformBarTargetFwd = 0.14;

    // Procedural Pipe Crawlspace hiding channels
    this._pcMode = PIPE_CRAWLSPACE_ANIM_MODES.NONE;
    this._pcProgress = 0;
    this._pcBlend = 0;
    this._pcCrouch = 0;
    this._pcReach = 0;
    this._pcSweep = 0;
    this._pcCrawlPhase = 0;
    this._pcCrawlDrive = 0;
    this._pcStepWave = 0;
    this._pcHeadScan = 0;
    this._pcGazePitch = 0;
    this._pcBreathPhase = 0;
    this._pcUrgency = 0;

    // Procedural Machinery Hiding channels
    this._machMode = MACHINERY_ANIM_MODES.NONE;
    this._machProgress = 0;
    this._machBlend = 0;
    this._machCrouch = 0;
    this._machRightReach = 0;
    this._machRightPull = 0;
    this._machLatchTurn = 0;
    this._machLeftBrace = 0;
    this._machTuck = 0;
    this._machStepWave = 0;
    this._machHeadScan = 0;
    this._machLookOutYaw = 0;
    this._machGazePitch = 0;
    this._machBreathPhase = 0;
    this._machUrgency = 0;

    // Procedural Wall Alcove hiding channels
    this._waMode = WALL_ALCOVE_ANIM_MODES.NONE;
    this._waProgress = 0;
    this._waBlend = 0;
    this._waCrouch = 0;
    this._waTurn = 0;
    this._waSettle = 0;
    this._waHeadScan = 0;
    this._waBreathPhase = 0;
    this._waApproachMove = 0;

    // Procedural Heavy Industrial Curtains hiding channels
    this._hcMode = HEAVY_CURTAINS_ANIM_MODES.NONE;
    this._hcProgress = 0;
    this._hcBlend = 0;
    this._hcCrouch = 0;
    this._hcReach = 0;
    this._hcSweep = 0;
    this._hcTurn = 0;
    this._hcSettle = 0;
    this._hcHeadScan = 0;
    this._hcBreathPhase = 0;
    this._hcUrgency = 0;

    // Procedural Floor Hatch hiding channels
    this._fhMode = FLOOR_HATCH_ANIM_MODES.NONE;
    this._fhProgress = 0;
    this._fhBlend = 0;
    this._fhCrouch = 0;
    this._fhReach = 0;
    this._fhPull = 0;
    this._fhTurn = 0;
    this._fhLadderClimb = 0;
    this._fhLadderStep = 0;
    this._fhTuck = 0;
    this._fhStepWave = 0;
    this._fhHeadScan = 0;
    this._fhGazePitch = 0;
    this._fhBreathPhase = 0;
    this._fhUrgency = 0;
    this._fhApproachMove = 0;

    // Procedural Storage Shelves hiding channels
    this._ssMode = STORAGE_SHELVES_ANIM_MODES.NONE;
    this._ssProgress = 0;
    this._ssBlend = 0;
    this._ssCrouch = 0;
    this._ssReach = 0;
    this._ssSweep = 0;
    this._ssBrace = 0;
    this._ssStepIn = 0;
    this._ssStepPhase = 0;
    this._ssStepDrive = 0;
    this._ssStepWave = 0;
    this._ssTuck = 0;
    this._ssSettle = 0;
    this._ssTarpOpen = 0;
    this._ssShoulderAngle = 0;
    this._ssHeadScan = 0;
    this._ssGazePitch = 0;
    this._ssLookOutYaw = 0;
    this._ssBreathPhase = 0;
    this._ssApproachMove = 0;
    this._ssUrgency = 0;

    if (playerGroup) {
      this.initialize(playerGroup, config);
    }
  }

  clearP05HazardStates() {
    this.clearRubbleState();
    this.clearFurnitureState();
    this.clearPipesState();
    this.clearSteamRepairState();
    this.clearElectricalNeutralizeState();
  }

  clearP06HazardStates() {
    this.clearFloorGrateState();
    this.clearWallCollapseState();
    this.clearWaterTankState();
    this.clearSuspendedMachineryState();
    this.clearVentilationDuctState();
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

  getMetalCupboardState() {
    return {
      metalCupboardMode: this._cupboardMode,
      metalCupboardProgress: this._cupboardProgress,
      metalCupboardBlend: this._cupboardBlend,
      metalCupboardCrouch: this._cupboardCrouch,
      metalCupboardRightReach: this._cupboardRightReach,
      metalCupboardRightPull: this._cupboardRightPull,
      metalCupboardLeftReach: this._cupboardLeftReach,
      metalCupboardLeftPull: this._cupboardLeftPull,
      metalCupboardTuck: this._cupboardTuck,
      metalCupboardHeadScan: this._cupboardHeadScan,
      metalCupboardLookOutYaw: this._cupboardLookOutYaw,
    };
  }

  clearMetalCupboardState() {
    this._cupboardMode = METAL_CUPBOARD_ANIM_MODES.NONE;
    this._cupboardProgress = 0;
    this._cupboardBlend = 0;
    this._cupboardCrouch = 0;
    this._cupboardRightReach = 0;
    this._cupboardRightPull = 0;
    this._cupboardLeftReach = 0;
    this._cupboardLeftPull = 0;
    this._cupboardTuck = 0;
    this._cupboardStepWave = 0;
    this._cupboardHeadScan = 0;
    this._cupboardLookOutYaw = 0;
    this._cupboardBreathPhase = 0;
    this._cupboardUrgency = 0;
    const ls = this.rig?.leftShoulderPivot || this.rig?.leftArmPivot;
    const rs = this.rig?.rightShoulderPivot || this.rig?.rightArmPivot;
    if (ls?.position) {
      ls.position.x = this._restLeftShoulderX;
      ls.position.z = 0;
    }
    if (rs?.position) {
      rs.position.x = this._restRightShoulderX;
      rs.position.z = 0;
    }
  }

  getFloorHatchState() {
    return {
      mode: this._fhMode,
      floorHatchMode: this._fhMode,
      floorHatchProgress: this._fhProgress,
      floorHatchBlend: this._fhBlend,
      floorHatchCrouch: this._fhCrouch,
      floorHatchReach: this._fhReach,
      floorHatchPull: this._fhPull,
      floorHatchTurn: this._fhTurn,
      floorHatchLadderClimb: this._fhLadderClimb,
      floorHatchLadderStep: this._fhLadderStep,
      floorHatchTuck: this._fhTuck,
      floorHatchStepWave: this._fhStepWave,
      floorHatchHeadScan: this._fhHeadScan,
      floorHatchGazePitch: this._fhGazePitch,
    };
  }

  clearFloorHatchState() {
    this._fhMode = FLOOR_HATCH_ANIM_MODES.NONE;
    this._fhProgress = 0;
    this._fhBlend = 0;
    this._fhCrouch = 0;
    this._fhReach = 0;
    this._fhPull = 0;
    this._fhTurn = 0;
    this._fhLadderClimb = 0;
    this._fhLadderStep = 0;
    this._fhTuck = 0;
    this._fhStepWave = 0;
    this._fhHeadScan = 0;
    this._fhGazePitch = 0;
    this._fhBreathPhase = 0;
    this._fhUrgency = 0;
    this._fhApproachMove = 0;
    const ls = this.rig?.leftShoulderPivot || this.rig?.leftArmPivot;
    const rs = this.rig?.rightShoulderPivot || this.rig?.rightArmPivot;
    if (ls?.position) {
      ls.position.x = this._restLeftShoulderX;
      ls.position.z = 0;
    }
    if (rs?.position) {
      rs.position.x = this._restRightShoulderX;
      rs.position.z = 0;
    }
  }

  getStorageShelvesState() {
    return {
      mode: this._ssMode,
      storageShelvesMode: this._ssMode,
      storageShelvesProgress: this._ssProgress,
      storageShelvesBlend: this._ssBlend,
      storageShelvesCrouch: this._ssCrouch,
      storageShelvesReach: this._ssReach,
      storageShelvesSweep: this._ssSweep,
      storageShelvesBrace: this._ssBrace,
      storageShelvesStepIn: this._ssStepIn,
      storageShelvesStepDrive: this._ssStepDrive,
      storageShelvesStepWave: this._ssStepWave,
      storageShelvesTuck: this._ssTuck,
      storageShelvesSettle: this._ssSettle,
      storageShelvesTarpOpen: this._ssTarpOpen,
      storageShelvesShoulderAngle: this._ssShoulderAngle,
      storageShelvesHeadScan: this._ssHeadScan,
      storageShelvesGazePitch: this._ssGazePitch,
      storageShelvesLookOutYaw: this._ssLookOutYaw,
    };
  }

  clearStorageShelvesState() {
    this._ssMode = STORAGE_SHELVES_ANIM_MODES.NONE;
    this._ssProgress = 0;
    this._ssBlend = 0;
    this._ssCrouch = 0;
    this._ssReach = 0;
    this._ssSweep = 0;
    this._ssBrace = 0;
    this._ssStepIn = 0;
    this._ssStepPhase = 0;
    this._ssStepDrive = 0;
    this._ssStepWave = 0;
    this._ssTuck = 0;
    this._ssSettle = 0;
    this._ssTarpOpen = 0;
    this._ssShoulderAngle = 0;
    this._ssHeadScan = 0;
    this._ssGazePitch = 0;
    this._ssLookOutYaw = 0;
    this._ssBreathPhase = 0;
    this._ssApproachMove = 0;
    this._ssUrgency = 0;
    const ls = this.rig?.leftShoulderPivot || this.rig?.leftArmPivot;
    const rs = this.rig?.rightShoulderPivot || this.rig?.rightArmPivot;
    if (ls?.position) {
      ls.position.x = this._restLeftShoulderX;
      ls.position.z = 0;
    }
    if (rs?.position) {
      rs.position.x = this._restRightShoulderX;
      rs.position.z = 0;
    }
  }

  getElevatedPlatformState() {
    return {
      mode: this._platformMode,
      elevatedPlatformMode: this._platformMode,
      elevatedPlatformProgress: this._platformProgress,
      elevatedPlatformBlend: this._platformBlend,
      elevatedPlatformCrouch: this._platformCrouch,
      elevatedPlatformReach: this._platformReach,
      elevatedPlatformGrip: this._platformGrip,
      elevatedPlatformPullUp: this._platformPullUp,
      elevatedPlatformMantle: this._platformMantle,
      elevatedPlatformLegLift: this._platformLegLift,
      elevatedPlatformLandImpact: this._platformLandImpact,
      elevatedPlatformHeadScan: this._platformHeadScan,
      elevatedPlatformGazePitch: this._platformGazePitch,
    };
  }

  clearElevatedPlatformState() {
    this._platformMode = ELEVATED_PLATFORM_ANIM_MODES.NONE;
    this._platformProgress = 0;
    this._platformBlend = 0;
    this._platformCrouch = 0;
    this._platformReach = 0;
    this._platformGrip = 0;
    this._platformPullUp = 0;
    this._platformMantle = 0;
    this._platformLegLift = 0;
    this._platformLandImpact = 0;
    this._platformStepWave = 0;
    this._platformHeadScan = 0;
    this._platformGazePitch = 0;
    this._platformBreathPhase = 0;
    this._platformUrgency = 0;
    this._platformBarLock = 0;
    this._platformBarTargetUp = 1.86;
    this._platformBarTargetFwd = 0.14;
    const ls = this.rig?.leftShoulderPivot || this.rig?.leftArmPivot;
    const rs = this.rig?.rightShoulderPivot || this.rig?.rightArmPivot;
    if (ls?.position) {
      ls.position.x = this._restLeftShoulderX;
      ls.position.z = 0;
    }
    if (rs?.position) {
      rs.position.x = this._restRightShoulderX;
      rs.position.z = 0;
    }
  }

  getPipeCrawlspaceState() {
    return {
      mode: this._pcMode,
      pipeCrawlspaceMode: this._pcMode,
      pipeCrawlspaceProgress: this._pcProgress,
      pipeCrawlspaceBlend: this._pcBlend,
      pipeCrawlspaceCrouch: this._pcCrouch,
      pipeCrawlspaceReach: this._pcReach,
      pipeCrawlspaceSweep: this._pcSweep,
      pipeCrawlspaceCrawlDrive: this._pcCrawlDrive,
      pipeCrawlspaceHeadScan: this._pcHeadScan,
      pipeCrawlspaceGazePitch: this._pcGazePitch,
    };
  }

  clearPipeCrawlspaceState() {
    this._pcMode = PIPE_CRAWLSPACE_ANIM_MODES.NONE;
    this._pcProgress = 0;
    this._pcBlend = 0;
    this._pcCrouch = 0;
    this._pcReach = 0;
    this._pcSweep = 0;
    this._pcCrawlPhase = 0;
    this._pcCrawlDrive = 0;
    this._pcStepWave = 0;
    this._pcHeadScan = 0;
    this._pcGazePitch = 0;
    this._pcBreathPhase = 0;
    this._pcUrgency = 0;
    const ls = this.rig?.leftShoulderPivot || this.rig?.leftArmPivot;
    const rs = this.rig?.rightShoulderPivot || this.rig?.rightArmPivot;
    if (ls?.position) {
      ls.position.x = this._restLeftShoulderX;
      ls.position.y = this._restLeftShoulderY;
      ls.position.z = 0;
    }
    if (rs?.position) {
      rs.position.x = this._restRightShoulderX;
      rs.position.y = this._restRightShoulderY;
      rs.position.z = 0;
    }
  }

  getMachineryState() {
    return {
      mode: this._machMode,
      machineryMode: this._machMode,
      machineryProgress: this._machProgress,
      machineryBlend: this._machBlend,
      machineryCrouch: this._machCrouch,
      machineryRightReach: this._machRightReach,
      machineryRightPull: this._machRightPull,
      machineryLatchTurn: this._machLatchTurn,
      machineryLeftBrace: this._machLeftBrace,
      machineryTuck: this._machTuck,
      machineryHeadScan: this._machHeadScan,
      machineryLookOutYaw: this._machLookOutYaw,
      machineryGazePitch: this._machGazePitch,
    };
  }

  clearMachineryState() {
    this._machMode = MACHINERY_ANIM_MODES.NONE;
    this._machProgress = 0;
    this._machBlend = 0;
    this._machCrouch = 0;
    this._machRightReach = 0;
    this._machRightPull = 0;
    this._machLatchTurn = 0;
    this._machLeftBrace = 0;
    this._machTuck = 0;
    this._machStepWave = 0;
    this._machHeadScan = 0;
    this._machLookOutYaw = 0;
    this._machGazePitch = 0;
    this._machBreathPhase = 0;
    this._machUrgency = 0;
    const ls = this.rig?.leftShoulderPivot || this.rig?.leftArmPivot;
    const rs = this.rig?.rightShoulderPivot || this.rig?.rightArmPivot;
    if (ls?.position) {
      ls.position.x = this._restLeftShoulderX;
      ls.position.z = 0;
    }
    if (rs?.position) {
      rs.position.x = this._restRightShoulderX;
      rs.position.z = 0;
    }
  }

  getWallAlcoveState() {
    return {
      mode: this._waMode,
      wallAlcoveMode: this._waMode,
      wallAlcoveProgress: this._waProgress,
      wallAlcoveBlend: this._waBlend,
      wallAlcoveCrouch: this._waCrouch,
      wallAlcoveTurn: this._waTurn,
      wallAlcoveSettle: this._waSettle,
      wallAlcoveHeadScan: this._waHeadScan,
    };
  }

  clearWallAlcoveState() {
    this._waMode = WALL_ALCOVE_ANIM_MODES.NONE;
    this._waProgress = 0;
    this._waBlend = 0;
    this._waCrouch = 0;
    this._waTurn = 0;
    this._waSettle = 0;
    this._waHeadScan = 0;
    this._waBreathPhase = 0;
    this._waApproachMove = 0;
    const ls = this.rig?.leftShoulderPivot || this.rig?.leftArmPivot;
    const rs = this.rig?.rightShoulderPivot || this.rig?.rightArmPivot;
    if (ls?.position) {
      ls.position.x = this._restLeftShoulderX;
      ls.position.y = this._restLeftShoulderY;
      ls.position.z = 0;
    }
    if (rs?.position) {
      rs.position.x = this._restRightShoulderX;
      rs.position.y = this._restRightShoulderY;
      rs.position.z = 0;
    }
  }

  getHeavyCurtainsState() {
    return {
      mode: this._hcMode,
      heavyCurtainsMode: this._hcMode,
      heavyCurtainsProgress: this._hcProgress,
      heavyCurtainsBlend: this._hcBlend,
      heavyCurtainsCrouch: this._hcCrouch,
      heavyCurtainsReach: this._hcReach,
      heavyCurtainsSweep: this._hcSweep,
      heavyCurtainsTurn: this._hcTurn,
      heavyCurtainsSettle: this._hcSettle,
      heavyCurtainsHeadScan: this._hcHeadScan,
    };
  }

  clearHeavyCurtainsState() {
    this._hcMode = HEAVY_CURTAINS_ANIM_MODES.NONE;
    this._hcProgress = 0;
    this._hcBlend = 0;
    this._hcCrouch = 0;
    this._hcReach = 0;
    this._hcSweep = 0;
    this._hcTurn = 0;
    this._hcSettle = 0;
    this._hcHeadScan = 0;
    this._hcBreathPhase = 0;
    this._hcUrgency = 0;
    const ls = this.rig?.leftShoulderPivot || this.rig?.leftArmPivot;
    const rs = this.rig?.rightShoulderPivot || this.rig?.rightArmPivot;
    if (ls?.position) {
      ls.position.x = this._restLeftShoulderX;
      ls.position.y = this._restLeftShoulderY;
      ls.position.z = 0;
    }
    if (rs?.position) {
      rs.position.x = this._restRightShoulderX;
      rs.position.y = this._restRightShoulderY;
      rs.position.z = 0;
    }
  }

  getRubbleState() {
    return {
      mode: this._rubbleMode,
      rubbleMode: this._rubbleMode,
      rubbleProgress: this._rubbleProgress,
      rubbleBlend: this._rubbleBlend,
      rubbleCrouch: this._rubbleCrouch,
      rubbleReach: this._rubbleReach,
      rubbleCarry: this._rubbleCarry,
    };
  }

  clearRubbleState() {
    this._rubbleMode = RUBBLE_ANIM_MODES.NONE;
    this._rubbleProgress = 0;
    this._rubbleBlend = 0;
    this._rubbleCrouch = 0;
    this._rubbleReach = 0;
    this._rubbleCarry = 0;
    this._rubbleEffort = 0;
    this._rubbleGazeDown = 0;
    this._rubbleReleaseOpen = 0;
  }

  getFurnitureState() {
    return {
      mode: this._furnitureMode,
      furnitureMode: this._furnitureMode,
      furnitureProgress: this._furnitureProgress,
      furnitureBlend: this._furnitureBlend,
      furnitureCrouch: this._furnitureCrouch,
      furnitureReach: this._furnitureReach,
      furnitureBrace: this._furnitureBrace,
    };
  }

  clearFurnitureState() {
    this._furnitureMode = FURNITURE_ANIM_MODES.NONE;
    this._furnitureProgress = 0;
    this._furnitureBlend = 0;
    this._furnitureCrouch = 0;
    this._furnitureReach = 0;
    this._furnitureBrace = 0;
    this._furniturePushSign = 0;
    this._furnitureStrafeSign = 0;
    this._furnitureEffort = 0;
    this._furnitureGazeDown = 0;
    this._furnitureReleaseOpen = 0;
  }

  getPipesState() {
    return {
      mode: this._pipesMode,
      pipesMode: this._pipesMode,
      pipesProgress: this._pipesProgress,
      pipesBlend: this._pipesBlend,
      pipesCrouch: this._pipesCrouch,
      pipesReach: this._pipesReach,
      pipesCarry: this._pipesCarry,
    };
  }

  clearPipesState() {
    this._pipesMode = PIPES_ANIM_MODES.NONE;
    this._pipesProgress = 0;
    this._pipesBlend = 0;
    this._pipesCrouch = 0;
    this._pipesReach = 0;
    this._pipesCarry = 0;
    this._pipesEffort = 0;
    this._pipesGazeDown = 0;
    this._pipesReleaseOpen = 0;
    this._pipesPushSign = 0;
    this._pipesStrafeSign = 0;
    this._pipesPlaceTurn = 0;
  }

  getSteamRepairState() {
    return {
      mode: this._steamRepairMode,
      steamRepairMode: this._steamRepairMode,
      steamRepairProgress: this._steamRepairProgress,
      steamRepairBlend: this._steamRepairBlend,
      steamRepairCrouch: this._steamRepairCrouch,
      steamRepairReach: this._steamRepairReach,
      steamRepairWrapPhase: this._steamRepairWrapPhase,
      steamRepairTension: this._steamRepairTension,
      steamRepairSmooth: this._steamRepairSmooth,
    };
  }

  clearSteamRepairState() {
    this._steamRepairMode = STEAM_REPAIR_ANIM_MODES.NONE;
    this._steamRepairProgress = 0;
    this._steamRepairBlend = 0;
    this._steamRepairCrouch = 0;
    this._steamRepairReach = 0;
    this._steamRepairWrapPhase = 0;
    this._steamRepairTension = 0;
    this._steamRepairSmooth = 0;
    this._steamRepairEffort = 0;
    this._steamRepairGazeDown = 0;
  }

  getElectricalNeutralizeState() {
    return {
      mode: this._elecMode,
      electricalNeutralizeMode: this._elecMode,
      electricalNeutralizeProgress: this._elecProgress,
      electricalNeutralizeBlend: this._elecBlend,
      electricalNeutralizeCrouch: this._elecCrouch,
      electricalNeutralizeReach: this._elecReach,
      electricalNeutralizeGrip: this._elecGrip,
      electricalNeutralizePull: this._elecPull,
      electricalNeutralizeRelease: this._elecRelease,
    };
  }

  clearElectricalNeutralizeState() {
    this._elecMode = ELECTRICAL_WIRING_ANIM_MODES.NONE;
    this._elecProgress = 0;
    this._elecBlend = 0;
    this._elecCrouch = 0;
    this._elecReach = 0;
    this._elecGrip = 0;
    this._elecPull = 0;
    this._elecEffort = 0;
    this._elecGazeDown = 0;
    this._elecRelease = 0;
  }

  getFloorGrateState() {
    return {
      mode: this._grateMode,
      floorGrateMode: this._grateMode,
      floorGrateProgress: this._grateProgress,
      floorGrateBlend: this._grateBlend,
      floorGrateCrouch: this._grateCrouch,
      floorGrateReach: this._grateReach,
      floorGrateSeat: this._grateSeat,
      floorGrateBolt: this._grateBolt,
      floorGrateBoltWave: this._grateBoltWave,
      floorGrateEffort: this._grateEffort,
      floorGrateGazeDown: this._grateGazeDown,
      floorGrateRelease: this._grateRelease,
    };
  }

  clearFloorGrateState() {
    this._grateMode = FLOOR_GRATE_ANIM_MODES.NONE;
    this._grateProgress = 0;
    this._grateBlend = 0;
    this._grateCrouch = 0;
    this._grateReach = 0;
    this._grateSeat = 0;
    this._grateBolt = 0;
    this._grateBoltWave = 0;
    this._grateEffort = 0;
    this._grateGazeDown = 0;
    this._grateRelease = 0;
  }

  getWallCollapseState() {
    return {
      mode: this._wcMode,
      wallCollapseMode: this._wcMode,
      wallCollapseProgress: this._wcProgress,
      wallCollapseBlend: this._wcBlend,
      wallCollapseCrouch: this._wcCrouch,
      wallCollapseReach: this._wcReach,
      wallCollapseGrip: this._wcGrip,
      wallCollapseLift: this._wcLift,
      wallCollapseCarryTurn: this._wcCarryTurn,
      wallCollapseSweepWave: this._wcSweepWave,
      wallCollapseEffort: this._wcEffort,
      wallCollapseGazeDown: this._wcGazeDown,
      wallCollapseRelease: this._wcRelease,
    };
  }

  clearWallCollapseState() {
    this._wcMode = WALL_COLLAPSE_ANIM_MODES.NONE;
    this._wcProgress = 0;
    this._wcBlend = 0;
    this._wcCrouch = 0;
    this._wcReach = 0;
    this._wcGrip = 0;
    this._wcLift = 0;
    this._wcCarryTurn = 0;
    this._wcSweepWave = 0;
    this._wcEffort = 0;
    this._wcGazeDown = 0;
    this._wcRelease = 0;
  }

  getWaterTankState() {
    return {
      mode: this._wtMode,
      waterTankMode: this._wtMode,
      waterTankProgress: this._wtProgress,
      waterTankBlend: this._wtBlend,
      waterTankCrouch: this._wtCrouch,
      waterTankReach: this._wtReach,
      waterTankGrip: this._wtGrip,
      waterTankHeave: this._wtHeave,
      waterTankShiftTurn: this._wtShiftTurn,
      waterTankSweepWave: this._wtSweepWave,
      waterTankEffort: this._wtEffort,
      waterTankGazeDown: this._wtGazeDown,
      waterTankRelease: this._wtRelease,
    };
  }

  clearWaterTankState() {
    this._wtMode = WATER_TANK_ANIM_MODES.NONE;
    this._wtProgress = 0;
    this._wtBlend = 0;
    this._wtCrouch = 0;
    this._wtReach = 0;
    this._wtGrip = 0;
    this._wtHeave = 0;
    this._wtShiftTurn = 0;
    this._wtSweepWave = 0;
    this._wtEffort = 0;
    this._wtGazeDown = 0;
    this._wtRelease = 0;
  }

  getSuspendedMachineryState() {
    return {
      mode: this._smMode,
      suspendedMachineryMode: this._smMode,
      suspendedMachineryProgress: this._smProgress,
      suspendedMachineryBlend: this._smBlend,
      suspendedMachineryCrouch: this._smCrouch,
      suspendedMachineryReach: this._smReach,
      suspendedMachineryGrip: this._smGrip,
      suspendedMachineryHeave: this._smHeave,
      suspendedMachineryShiftTurn: this._smShiftTurn,
      suspendedMachinerySweepWave: this._smSweepWave,
      suspendedMachineryEffort: this._smEffort,
      suspendedMachineryGazeDown: this._smGazeDown,
      suspendedMachineryRelease: this._smRelease,
    };
  }

  clearSuspendedMachineryState() {
    this._smMode = SUSPENDED_MACHINERY_ANIM_MODES.NONE;
    this._smProgress = 0;
    this._smBlend = 0;
    this._smCrouch = 0;
    this._smReach = 0;
    this._smGrip = 0;
    this._smHeave = 0;
    this._smShiftTurn = 0;
    this._smSweepWave = 0;
    this._smEffort = 0;
    this._smGazeDown = 0;
    this._smRelease = 0;
  }

  getVentilationDuctState() {
    return {
      mode: this._ductMode,
      ventilationDuctMode: this._ductMode,
      ventilationDuctProgress: this._ductProgress,
      ventilationDuctBlend: this._ductBlend,
      ventilationDuctCrouch: this._ductCrouch,
      ventilationDuctReach: this._ductReach,
      ventilationDuctGrip: this._ductGrip,
      ventilationDuctHeave: this._ductHeave,
      ventilationDuctShiftTurn: this._ductShiftTurn,
      ventilationDuctSweepWave: this._ductSweepWave,
      ventilationDuctEffort: this._ductEffort,
      ventilationDuctGazeDown: this._ductGazeDown,
      ventilationDuctRelease: this._ductRelease,
    };
  }

  clearVentilationDuctState() {
    this._ductMode = VENTILATION_DUCT_ANIM_MODES.NONE;
    this._ductProgress = 0;
    this._ductBlend = 0;
    this._ductCrouch = 0;
    this._ductReach = 0;
    this._ductGrip = 0;
    this._ductHeave = 0;
    this._ductShiftTurn = 0;
    this._ductSweepWave = 0;
    this._ductEffort = 0;
    this._ductGazeDown = 0;
    this._ductRelease = 0;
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
    this.clearRubbleState();
    this.clearFurnitureState();
    this.clearPipesState();
    this.clearSteamRepairState();
    this.clearElectricalNeutralizeState();
    this.clearMetalCupboardState();
    this.clearElevatedPlatformState();
    this.clearPipeCrawlspaceState();
    this.clearMachineryState();
    this.clearWallAlcoveState();
    this.clearHeavyCurtainsState();
    this.clearFloorHatchState();
    this.clearStorageShelvesState();
    this.clearP05HazardStates();
    this.clearP06HazardStates();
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
        const isHandlingFurniture = Boolean(
          motionState?.furniture &&
            motionState.furniture.mode &&
            motionState.furniture.mode !== FURNITURE_ANIM_MODES.NONE
        );
        const isHandlingPipes = Boolean(
          motionState?.pipes &&
            motionState.pipes.mode &&
            motionState.pipes.mode !== PIPES_ANIM_MODES.NONE
        );
        const strideLength =
          isHandlingFurniture || isHandlingPipes
            ? 0.94
            : lerp(cfg.walkStrideLength, cfg.sprintStrideLength, sprintRatio);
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

    const secondaryScale = this.reducedMotion ? 0 : 1;
    const gaitScale = this.reducedMotion ? 0.78 : 1;

    // --- Procedural Rubble Handling Channels ---
    const rubbleInput = motionState?.rubble || null;
    const nextRubbleMode =
      rubbleInput && typeof rubbleInput.mode === 'string'
        ? rubbleInput.mode
        : RUBBLE_ANIM_MODES.NONE;
    const rubbleProgress =
      rubbleInput && Number.isFinite(rubbleInput.progress)
        ? clamp(rubbleInput.progress, 0, 1)
        : 0;
    const targetGripWidth =
      rubbleInput && Number.isFinite(rubbleInput.slabHalfX)
        ? clamp(rubbleInput.slabHalfX, 0.22, 0.44)
        : 0.34;

    this._rubbleMode = nextRubbleMode;
    this._rubbleProgress = rubbleProgress;

    let targetBlend = 0;
    let targetRubbleCrouch = 0;
    let targetReach = 0;
    let targetCarry = 0;
    let targetEffort = 0;
    let targetGazeDown = 0;
    let targetReleaseOpen = 0;

    if (nextRubbleMode === RUBBLE_ANIM_MODES.PICKUP) {
      targetBlend = 1;
      const p = rubbleProgress;
      if (p < 0.18) {
        const u = smoothUnitBell(p / 0.18);
        targetRubbleCrouch = 0.18 * u;
        targetReach = 0.16 * u;
        targetCarry = 0;
        targetEffort = 0.12 * u;
        targetGazeDown = 0.48 * u;
      } else if (p < 0.5) {
        const u = smoothUnitBell((p - 0.18) / 0.32);
        targetRubbleCrouch = lerp(0.18, 1.0, u);
        targetReach = lerp(0.16, 1.0, u);
        targetCarry = 0;
        targetEffort = lerp(0.12, 0.72, u);
        targetGazeDown = lerp(0.48, 1.0, u);
      } else if (p < 0.6) {
        const u = (p - 0.5) / 0.1;
        targetRubbleCrouch = 1.0 - 0.04 * u;
        targetReach = 1.0 - 0.08 * u;
        targetCarry = 0.12 * smoothUnitBell(u);
        targetEffort = lerp(0.72, 1.0, Math.sin(u * Math.PI * 0.5));
        targetGazeDown = 1.0 - 0.08 * u;
      } else {
        const u = smoothUnitBell((p - 0.6) / 0.4);
        targetRubbleCrouch = lerp(0.96, 0.06, u);
        targetReach = lerp(0.92, 0.0, u);
        targetCarry = lerp(0.12, 1.0, u);
        targetEffort = lerp(1.0, 0.36, u);
        targetGazeDown = lerp(0.92, 0.14, u);
      }
    } else if (nextRubbleMode === RUBBLE_ANIM_MODES.CARRY) {
      targetBlend = 1;
      targetRubbleCrouch = 0.06;
      targetReach = 0;
      targetCarry = 1.0;
      targetEffort = 0.36;
      targetGazeDown = 0.12;
    } else if (nextRubbleMode === RUBBLE_ANIM_MODES.PLACE) {
      targetBlend = 1;
      const p = rubbleProgress;
      if (p < 0.55) {
        const u = smoothUnitBell(p / 0.55);
        targetRubbleCrouch = lerp(0.06, 0.94, u);
        targetCarry = lerp(1.0, 0.0, u);
        targetReach = lerp(0.0, 0.96, u);
        targetEffort = lerp(0.36, 0.88, Math.sin(u * Math.PI * 0.85));
        targetGazeDown = lerp(0.14, 0.95, u);
      } else {
        const u = smoothUnitBell((p - 0.55) / 0.45);
        targetRubbleCrouch = lerp(0.94, 0.0, u);
        targetCarry = 0;
        targetReach = lerp(0.96, 0.0, u);
        targetEffort = lerp(0.65, 0.0, u);
        targetGazeDown = lerp(0.95, 0.0, u);
        targetReleaseOpen = Math.sin(u * Math.PI) * 0.22;
        targetBlend = lerp(1.0, 0.0, u);
      }
    }

    const rubbleAlpha = dt > 0 ? 1 - Math.exp(-16.0 * dt) : 1;
    this._rubbleBlend += (targetBlend - this._rubbleBlend) * rubbleAlpha;
    this._rubbleCrouch += (targetRubbleCrouch - this._rubbleCrouch) * rubbleAlpha;
    this._rubbleReach += (targetReach - this._rubbleReach) * rubbleAlpha;
    this._rubbleCarry += (targetCarry - this._rubbleCarry) * rubbleAlpha;
    this._rubbleEffort += (targetEffort - this._rubbleEffort) * rubbleAlpha;
    this._rubbleGazeDown += (targetGazeDown - this._rubbleGazeDown) * rubbleAlpha;
    this._rubbleGripWidth += (targetGripWidth - this._rubbleGripWidth) * rubbleAlpha;
    this._rubbleReleaseOpen += (targetReleaseOpen - this._rubbleReleaseOpen) * rubbleAlpha;

    if (nextRubbleMode === RUBBLE_ANIM_MODES.NONE && this._rubbleBlend < 0.002) {
      this._rubbleBlend = 0;
      this._rubbleCrouch = 0;
      this._rubbleReach = 0;
      this._rubbleCarry = 0;
      this._rubbleEffort = 0;
      this._rubbleGazeDown = 0;
      this._rubbleReleaseOpen = 0;
    }

    const rBlend = this._rubbleBlend;
    const rCrouch = this._rubbleCrouch;
    const rReach = this._rubbleReach;
    const rCarry = this._rubbleCarry;
    const rEffort = this._rubbleEffort;
    const rGazeDown = this._rubbleGazeDown;
    const rArmWeight = clamp(Math.max(rReach, rCarry, rBlend * 0.85), 0, 1);

    // --- Procedural Rotten Furniture Handling Channels ---
    const furnitureInput = motionState?.furniture || null;
    const nextFurnitureMode =
      furnitureInput && typeof furnitureInput.mode === 'string'
        ? furnitureInput.mode
        : FURNITURE_ANIM_MODES.NONE;
    const furnitureProgress =
      furnitureInput && Number.isFinite(furnitureInput.progress)
        ? clamp(furnitureInput.progress, 0, 1)
        : 0;
    const targetFurnPushSign =
      furnitureInput && Number.isFinite(furnitureInput.pushSign)
        ? clamp(furnitureInput.pushSign, -1, 1)
        : 0;
    const targetFurnStrafeSign =
      furnitureInput && Number.isFinite(furnitureInput.strafeSign)
        ? clamp(furnitureInput.strafeSign, -1, 1)
        : 0;
    const targetFurnHeightNorm =
      furnitureInput && Number.isFinite(furnitureInput.gripHeightNorm)
        ? clamp(furnitureInput.gripHeightNorm, 0, 1)
        : 0;
    const targetFurnInputEffort =
      furnitureInput && Number.isFinite(furnitureInput.effort)
        ? clamp(furnitureInput.effort, 0, 1)
        : 0;

    this._furnitureMode = nextFurnitureMode;
    this._furnitureProgress = furnitureProgress;

    let targetFBlend = 0;
    let targetFCrouch = 0;
    let targetFReach = 0;
    let targetFBrace = 0;
    let targetFEffort = 0;
    let targetFGazeDown = 0;
    let targetFReleaseOpen = 0;

    if (nextFurnitureMode === FURNITURE_ANIM_MODES.GRIP) {
      targetFBlend = 1;
      const p = furnitureProgress;
      if (p < 0.22) {
        const u = smoothUnitBell(p / 0.22);
        targetFCrouch = 0.24 * u;
        targetFReach = 0.22 * u;
        targetFBrace = 0.05 * u;
        targetFEffort = 0.18 * u;
        targetFGazeDown = 0.52 * u;
      } else if (p < 0.56) {
        const u = smoothUnitBell((p - 0.22) / 0.34);
        targetFCrouch = lerp(0.24, 0.96, u);
        targetFReach = lerp(0.22, 1.0, u);
        targetFBrace = lerp(0.05, 0.48, u);
        targetFEffort = lerp(0.18, 0.65, u);
        targetFGazeDown = lerp(0.52, 0.94, u);
      } else {
        const u = smoothUnitBell((p - 0.56) / 0.44);
        targetFCrouch = lerp(0.96, lerp(0.9, 0.46, targetFurnHeightNorm), u);
        targetFReach = lerp(1.0, 0.94, u);
        targetFBrace = lerp(0.48, 1.0, u);
        targetFEffort = lerp(0.65, Math.max(0.45, targetFurnInputEffort), u);
        targetFGazeDown = lerp(0.94, lerp(0.74, 0.32, targetFurnHeightNorm), u);
      }
    } else if (nextFurnitureMode === FURNITURE_ANIM_MODES.PUSH_DRAG) {
      targetFBlend = 1;
      targetFCrouch = lerp(0.88, 0.44, targetFurnHeightNorm);
      targetFReach = 0.94;
      targetFBrace = 1.0;
      targetFEffort = Math.max(0.38, targetFurnInputEffort);
      targetFGazeDown = lerp(0.72, 0.3, targetFurnHeightNorm);
    } else if (nextFurnitureMode === FURNITURE_ANIM_MODES.RELEASE) {
      const p = furnitureProgress;
      const u = smoothUnitBell(p);
      targetFBlend = 1.0 - u;
      targetFCrouch = lerp(0.68, 0.0, u);
      targetFReach = lerp(0.88, 0.0, u);
      targetFBrace = lerp(0.9, 0.0, u);
      targetFEffort = lerp(0.4, 0.0, u);
      targetFGazeDown = lerp(0.55, 0.0, u);
      targetFReleaseOpen = Math.sin(u * Math.PI) * 0.2;
    }

    const furnAlpha = dt > 0 ? 1 - Math.exp(-15.0 * dt) : 1;
    this._furnitureBlend += (targetFBlend - this._furnitureBlend) * furnAlpha;
    this._furnitureCrouch += (targetFCrouch - this._furnitureCrouch) * furnAlpha;
    this._furnitureReach += (targetFReach - this._furnitureReach) * furnAlpha;
    this._furnitureBrace += (targetFBrace - this._furnitureBrace) * furnAlpha;
    this._furniturePushSign += (targetFurnPushSign - this._furniturePushSign) * furnAlpha;
    this._furnitureStrafeSign +=
      (targetFurnStrafeSign - this._furnitureStrafeSign) * furnAlpha;
    this._furnitureHeightNorm +=
      (targetFurnHeightNorm - this._furnitureHeightNorm) * furnAlpha;
    this._furnitureEffort += (targetFEffort - this._furnitureEffort) * furnAlpha;
    this._furnitureGazeDown += (targetFGazeDown - this._furnitureGazeDown) * furnAlpha;
    this._furnitureReleaseOpen +=
      (targetFReleaseOpen - this._furnitureReleaseOpen) * furnAlpha;

    if (
      nextFurnitureMode === FURNITURE_ANIM_MODES.NONE &&
      this._furnitureBlend < 0.002
    ) {
      this._furnitureBlend = 0;
      this._furnitureCrouch = 0;
      this._furnitureReach = 0;
      this._furnitureBrace = 0;
      this._furniturePushSign = 0;
      this._furnitureStrafeSign = 0;
      this._furnitureEffort = 0;
      this._furnitureGazeDown = 0;
      this._furnitureReleaseOpen = 0;
    }

    const fBlend = this._furnitureBlend;
    const fCrouch = this._furnitureCrouch;
    const fReach = this._furnitureReach;
    const fBrace = this._furnitureBrace;
    const fPushSign = this._furniturePushSign;
    const fStrafeSign = this._furnitureStrafeSign;
    const fHeightNorm = this._furnitureHeightNorm;
    const fEffort = this._furnitureEffort;
    const fGazeDown = this._furnitureGazeDown;
    const fArmWeight = clamp(Math.max(fReach, fBrace, fBlend * 0.9), 0, 1);

    // --- Procedural Falling Pipes & Fixtures Handling Channels ---
    const pipesInput = motionState?.pipes || null;
    let nextPipesMode =
      pipesInput && typeof pipesInput.mode === 'string'
        ? pipesInput.mode
        : PIPES_ANIM_MODES.NONE;
    if (nextPipesMode === 'grip') nextPipesMode = PIPES_ANIM_MODES.PICKUP;
    if (nextPipesMode === 'release') nextPipesMode = PIPES_ANIM_MODES.PLACE;

    const pipesProgress =
      pipesInput && Number.isFinite(pipesInput.progress)
        ? clamp(pipesInput.progress, 0, 1)
        : 0;
    const targetPipesGripWidth =
      pipesInput && Number.isFinite(pipesInput.gripWidth)
        ? clamp(pipesInput.gripWidth, 0.28, 0.85)
        : 0.52;
    const targetPipesIsHeavy =
      pipesInput && typeof pipesInput.isHeavy === 'boolean'
        ? pipesInput.isHeavy
        : true;
    const targetPipesPushSign =
      pipesInput && Number.isFinite(pipesInput.pushSign)
        ? clamp(pipesInput.pushSign, -1, 1)
        : 0;
    const targetPipesStrafeSign =
      pipesInput && Number.isFinite(pipesInput.strafeSign)
        ? clamp(pipesInput.strafeSign, -1, 1)
        : 0;
    const targetPipesEffort =
      pipesInput && Number.isFinite(pipesInput.effort)
        ? clamp(pipesInput.effort, 0, 1)
        : 0;
    const targetPipesPlaceSide =
      pipesInput && Number.isFinite(pipesInput.placeSideSign)
        ? clamp(pipesInput.placeSideSign, -1, 1)
        : 1;

    this._pipesMode = nextPipesMode;
    this._pipesProgress = pipesProgress;
    this._pipesIsHeavy = targetPipesIsHeavy;

    let targetPBlend = 0;
    let targetPCrouch = 0;
    let targetPReach = 0;
    let targetPCarry = 0;
    let targetPEffort = 0;
    let targetPGazeDown = 0;
    let targetPReleaseOpen = 0;
    let targetPPlaceTurn = 0;

    if (nextPipesMode === PIPES_ANIM_MODES.PICKUP) {
      targetPBlend = 1;
      const p = pipesProgress;
      const attachThreshold = targetPipesIsHeavy ? 0.48 : 0.44;
      if (p < 0.16) {
        const u = smoothUnitBell(p / 0.16);
        targetPCrouch = 0.45 * u;
        targetPReach = 0.35 * u;
        targetPEffort = 0.25 * u;
        targetPGazeDown = 0.55 * u;
      } else if (p < attachThreshold) {
        const u = smoothUnitBell((p - 0.16) / (attachThreshold - 0.16));
        targetPCrouch = lerp(0.45, 1.0, u);
        targetPReach = lerp(0.35, 1.0, u);
        targetPEffort = lerp(0.25, 0.58, u);
        targetPGazeDown = lerp(0.55, 0.96, u);
      } else {
        const u = smoothUnitBell((p - attachThreshold) / (1 - attachThreshold));
        targetPCrouch = lerp(1.0, 0.08, u);
        targetPReach = lerp(1.0, 0.0, u);
        targetPCarry = lerp(0.05, 1.0, u);
        targetPEffort = lerp(1.0, targetPipesIsHeavy ? 0.48 : 0.26, u);
        targetPGazeDown = lerp(0.96, 0.14, u);
      }
    } else if (nextPipesMode === PIPES_ANIM_MODES.CARRY) {
      targetPBlend = 1;
      targetPCrouch = 0.08;
      targetPReach = 0;
      targetPCarry = 1.0;
      targetPEffort = Math.max(targetPipesIsHeavy ? 0.48 : 0.26, targetPipesEffort);
      targetPGazeDown = 0.14;
    } else if (nextPipesMode === PIPES_ANIM_MODES.PLACE) {
      targetPBlend = 1;
      const p = pipesProgress;
      const releaseThreshold = targetPipesIsHeavy ? 0.52 : 0.46;
      if (p < releaseThreshold) {
        const u = smoothUnitBell(p / releaseThreshold);
        targetPCrouch = lerp(0.08, 0.96, u);
        targetPReach = lerp(0.0, 0.96, u);
        targetPCarry = lerp(1.0, 0.12, u);
        targetPEffort = lerp(0.45, 0.88, u);
        targetPGazeDown = lerp(0.14, 0.92, u);
        targetPPlaceTurn = targetPipesPlaceSide * 0.24 * u;
      } else {
        const u = smoothUnitBell((p - releaseThreshold) / (1 - releaseThreshold));
        targetPBlend = 1.0 - 0.95 * u;
        targetPCrouch = lerp(0.96, 0.0, u);
        targetPReach = lerp(0.96, 0.0, u);
        targetPCarry = 0;
        targetPEffort = lerp(0.6, 0.0, u);
        targetPGazeDown = lerp(0.92, 0.0, u);
        targetPReleaseOpen = Math.sin(u * Math.PI) * 0.3;
        targetPPlaceTurn = targetPipesPlaceSide * 0.24 * (1 - u);
      }
    } else if (nextPipesMode === PIPES_ANIM_MODES.PUSH_DRAG) {
      targetPBlend = 1;
      targetPCrouch = 0.25;
      targetPReach = 0.75;
      targetPCarry = 0.35;
      targetPEffort = 0.6;
      targetPGazeDown = 0.4;
    }

    const pipesAlpha = dt > 0 ? 1 - Math.exp(-20.0 * dt) : 1;
    this._pipesBlend += (targetPBlend - this._pipesBlend) * pipesAlpha;
    this._pipesCrouch += (targetPCrouch - this._pipesCrouch) * pipesAlpha;
    this._pipesReach += (targetPReach - this._pipesReach) * pipesAlpha;
    this._pipesCarry += (targetPCarry - this._pipesCarry) * pipesAlpha;
    this._pipesEffort += (targetPEffort - this._pipesEffort) * pipesAlpha;
    this._pipesGazeDown += (targetPGazeDown - this._pipesGazeDown) * pipesAlpha;
    this._pipesGripWidth += (targetPipesGripWidth - this._pipesGripWidth) * pipesAlpha;
    this._pipesReleaseOpen += (targetPReleaseOpen - this._pipesReleaseOpen) * pipesAlpha;
    this._pipesPushSign += (targetPipesPushSign - this._pipesPushSign) * pipesAlpha;
    this._pipesStrafeSign += (targetPipesStrafeSign - this._pipesStrafeSign) * pipesAlpha;
    this._pipesPlaceTurn += (targetPPlaceTurn - this._pipesPlaceTurn) * pipesAlpha;

    if (nextPipesMode === PIPES_ANIM_MODES.NONE && this._pipesBlend < 0.002) {
      this._pipesBlend = 0;
      this._pipesCrouch = 0;
      this._pipesReach = 0;
      this._pipesCarry = 0;
      this._pipesEffort = 0;
      this._pipesGazeDown = 0;
      this._pipesReleaseOpen = 0;
      this._pipesPushSign = 0;
      this._pipesStrafeSign = 0;
      this._pipesPlaceTurn = 0;
    }

    const pBlend = this._pipesBlend;
    const pCrouch = this._pipesCrouch;
    const pReach = this._pipesReach;
    const pCarry = this._pipesCarry;
    const pEffort = this._pipesEffort;
    const pGazeDown = this._pipesGazeDown;
    const pArmWeight = clamp(Math.max(pReach, pCarry, pBlend * 0.9), 0, 1);

    // --- Procedural Steam Pipe Burst Tape Repair Channels ---
    const steamRepairInput = motionState?.steamRepair || null;
    let nextSteamRepairMode =
      steamRepairInput && typeof steamRepairInput.mode === 'string'
        ? steamRepairInput.mode
        : STEAM_REPAIR_ANIM_MODES.NONE;
    if (nextSteamRepairMode === 'repairing') {
      nextSteamRepairMode = STEAM_REPAIR_ANIM_MODES.REPAIR;
    }

    const steamRepairProgress =
      steamRepairInput && Number.isFinite(steamRepairInput.progress)
        ? clamp(steamRepairInput.progress, 0, 1)
        : 0;

    this._steamRepairMode = nextSteamRepairMode;
    this._steamRepairProgress = steamRepairProgress;

    let targetSRBlend = 0;
    let targetSRCrouch = 0;
    let targetSRReach = 0;
    let targetSRWrapPhase = this._steamRepairWrapPhase;
    let targetSRTension = 0;
    let targetSRSmooth = 0;
    let targetSREffort = 0;
    let targetSRGazeDown = 0;

    if (nextSteamRepairMode === STEAM_REPAIR_ANIM_MODES.REPAIR) {
      targetSRBlend = 1.0;
      const p = steamRepairProgress;
      if (p < 0.14) {
        const s = smoothstep01(p / 0.14);
        targetSRCrouch = lerp(0.0, 0.36, s);
        targetSRReach = lerp(0.0, 0.92, s);
        targetSRGazeDown = lerp(0.0, 0.42, s);
        targetSREffort = lerp(0.12, 0.42, s);
        targetSRWrapPhase = 0;
      } else if (p < 0.22) {
        const u = (p - 0.14) / 0.08;
        targetSRCrouch = 0.36;
        targetSRReach = lerp(0.92, 1.0, u);
        targetSRGazeDown = lerp(0.42, 0.5, u);
        targetSREffort = lerp(0.42, 0.65, u);
        targetSRWrapPhase = u * Math.PI * 0.45;
      } else if (p < 0.42) {
        const u = (p - 0.22) / 0.2;
        targetSRCrouch = 0.36 + 0.04 * Math.sin(u * Math.PI * 2);
        targetSRReach = 1.0;
        targetSRGazeDown = 0.52;
        targetSREffort = 0.72 + 0.14 * Math.sin(u * Math.PI * 2);
        targetSRWrapPhase = Math.PI * 0.45 + u * Math.PI * 2.15;
      } else if (p < 0.5) {
        const u = (p - 0.42) / 0.08;
        const pull = Math.sin(u * Math.PI);
        targetSRCrouch = 0.38;
        targetSRReach = 1.0;
        targetSRGazeDown = 0.5;
        targetSRTension = pull;
        targetSREffort = 0.78 + 0.2 * pull;
        targetSRWrapPhase = Math.PI * 2.6;
      } else if (p < 0.68) {
        const u = (p - 0.5) / 0.18;
        targetSRCrouch = 0.36 + 0.04 * Math.sin(u * Math.PI * 2);
        targetSRReach = 1.0;
        targetSRGazeDown = 0.52;
        targetSREffort = 0.76 + 0.14 * Math.sin(u * Math.PI * 2);
        targetSRWrapPhase = Math.PI * 2.6 + u * Math.PI * 2.2;
      } else if (p < 0.76) {
        const u = (p - 0.68) / 0.08;
        const pull = Math.sin(u * Math.PI);
        targetSRCrouch = 0.38;
        targetSRReach = 1.0;
        targetSRGazeDown = 0.5;
        targetSRTension = pull;
        targetSREffort = 0.8 + 0.18 * pull;
        targetSRWrapPhase = Math.PI * 4.8;
      } else if (p < 0.9) {
        const u = (p - 0.76) / 0.14;
        const smoothEnv = Math.sin(clamp(u, 0, 1) * Math.PI);
        targetSRCrouch = 0.36;
        targetSRReach = 1.0;
        targetSRGazeDown = 0.48;
        targetSRSmooth = smoothEnv;
        targetSREffort = 0.85 + 0.12 * smoothEnv;
        targetSRWrapPhase = Math.PI * 4.8 + u * Math.PI * 2.4;
      } else {
        const s = smoothstep01((p - 0.9) / 0.1);
        targetSRCrouch = lerp(0.36, 0.0, s);
        targetSRReach = lerp(1.0, 0.0, s);
        targetSRGazeDown = lerp(0.48, 0.0, s);
        targetSREffort = lerp(0.55, 0.0, s);
        targetSRBlend = lerp(1.0, 0.0, s);
        targetSRWrapPhase = Math.PI * 7.2;
      }
    }

    const srAlpha = dt > 0 ? 1 - Math.exp(-18.0 * dt) : 1;
    this._steamRepairBlend += (targetSRBlend - this._steamRepairBlend) * srAlpha;
    this._steamRepairCrouch += (targetSRCrouch - this._steamRepairCrouch) * srAlpha;
    this._steamRepairReach += (targetSRReach - this._steamRepairReach) * srAlpha;
    this._steamRepairWrapPhase +=
      (targetSRWrapPhase - this._steamRepairWrapPhase) * srAlpha;
    this._steamRepairTension += (targetSRTension - this._steamRepairTension) * srAlpha;
    this._steamRepairSmooth += (targetSRSmooth - this._steamRepairSmooth) * srAlpha;
    this._steamRepairEffort += (targetSREffort - this._steamRepairEffort) * srAlpha;
    this._steamRepairGazeDown += (targetSRGazeDown - this._steamRepairGazeDown) * srAlpha;

    if (
      nextSteamRepairMode === STEAM_REPAIR_ANIM_MODES.NONE &&
      this._steamRepairBlend < 0.002
    ) {
      this._steamRepairBlend = 0;
      this._steamRepairCrouch = 0;
      this._steamRepairReach = 0;
      this._steamRepairWrapPhase = 0;
      this._steamRepairTension = 0;
      this._steamRepairSmooth = 0;
      this._steamRepairEffort = 0;
      this._steamRepairGazeDown = 0;
    }

    const srBlend = this._steamRepairBlend;
    const srCrouch = this._steamRepairCrouch;
    const srReach = this._steamRepairReach;
    const srWrapPhase = this._steamRepairWrapPhase;
    const srTension = this._steamRepairTension;
    const srSmooth = this._steamRepairSmooth;
    const srEffort = this._steamRepairEffort;
    const srGazeDown = this._steamRepairGazeDown;
    const srArmWeight = clamp(Math.max(srReach, srBlend * 0.92), 0, 1);

    // --- Procedural Exposed Electrical Wiring Isolation Breaker Channels ---
    const elecInput = motionState?.electricalNeutralize || null;
    let nextElecMode =
      elecInput && typeof elecInput.mode === 'string'
        ? elecInput.mode
        : ELECTRICAL_WIRING_ANIM_MODES.NONE;
    if (nextElecMode === 'neutralizing') {
      nextElecMode = ELECTRICAL_WIRING_ANIM_MODES.NEUTRALIZE;
    }

    const elecProgress =
      elecInput && Number.isFinite(elecInput.progress)
        ? clamp(elecInput.progress, 0, 1)
        : 0;
    const elecLeverInput =
      elecInput && Number.isFinite(elecInput.leverProgress)
        ? clamp(elecInput.leverProgress, 0, 1)
        : null;

    this._elecMode = nextElecMode;
    this._elecProgress = elecProgress;

    let targetEWBlend = 0;
    let targetEWCrouch = 0;
    let targetEWReach = 0;
    let targetEWGrip = 0;
    let targetEWPull = 0;
    let targetEWEffort = 0;
    let targetEWGazeDown = 0;
    let targetEWRelease = 0;

    if (nextElecMode === ELECTRICAL_WIRING_ANIM_MODES.NEUTRALIZE) {
      const p = elecProgress;
      if (p < 0.22) {
        const s = smoothstep01(p / 0.22);
        targetEWBlend = lerp(0.0, 0.72, s);
        targetEWCrouch = lerp(0.0, 0.16, s);
        targetEWReach = lerp(0.0, 0.38, s);
        targetEWGrip = 0;
        targetEWPull = 0;
        targetEWEffort = lerp(0.0, 0.14, s);
        targetEWGazeDown = lerp(0.0, 0.22, s);
      } else if (p < 0.42) {
        const s = smoothstep01((p - 0.22) / 0.2);
        targetEWBlend = lerp(0.72, 1.0, s);
        targetEWCrouch = lerp(0.16, 0.34, s);
        targetEWReach = lerp(0.38, 1.0, s);
        targetEWGrip = s;
        targetEWPull = 0;
        targetEWEffort = lerp(0.14, 0.42, s);
        targetEWGazeDown = lerp(0.22, 0.38, s);
      } else if (p < 0.56) {
        const s = smoothstep01((p - 0.42) / 0.14);
        targetEWBlend = 1.0;
        targetEWCrouch = lerp(0.34, 0.39, s);
        targetEWReach = 1.0;
        targetEWGrip = 1.0;
        targetEWPull = elecLeverInput !== null ? elecLeverInput : lerp(0.0, 0.22, s);
        targetEWEffort = lerp(0.42, 0.82, s);
        targetEWGazeDown = lerp(0.38, 0.44, s);
      } else if (p < 0.74) {
        const u = clamp((p - 0.56) / 0.18, 0, 1);
        const s = u * u * (3 - 2 * u);
        const detentPeak = Math.sin(u * Math.PI);
        targetEWBlend = 1.0;
        targetEWCrouch = lerp(0.39, 0.44, s) + 0.03 * detentPeak;
        targetEWReach = 1.0;
        targetEWGrip = 1.0;
        targetEWPull = elecLeverInput !== null ? elecLeverInput : lerp(0.22, 0.98, s);
        targetEWEffort = lerp(0.82, 0.64, s) + 0.18 * detentPeak;
        targetEWGazeDown = lerp(0.44, 0.52, s);
      } else if (p < 0.78) {
        const u = clamp((p - 0.74) / 0.04, 0, 1);
        targetEWBlend = 1.0;
        targetEWCrouch = lerp(0.44, 0.4, u);
        targetEWReach = 1.0;
        targetEWGrip = 1.0;
        targetEWPull = 1.0;
        targetEWEffort = lerp(0.64, 0.42, u);
        targetEWGazeDown = 0.5;
      } else if (p < 0.87) {
        const u = clamp((p - 0.78) / 0.09, 0, 1);
        const s = u * u * (3 - 2 * u);
        targetEWBlend = 1.0;
        targetEWCrouch = lerp(0.4, 0.24, s);
        targetEWReach = lerp(1.0, 0.62, s);
        targetEWGrip = lerp(1.0, 0.0, s);
        targetEWPull = lerp(1.0, 0.55, s);
        targetEWEffort = lerp(0.42, 0.1, s);
        targetEWGazeDown = lerp(0.5, 0.24, s);
        targetEWRelease = Math.sin(u * Math.PI);
      } else {
        const s = smoothstep01((p - 0.87) / 0.13);
        targetEWBlend = lerp(1.0, 0.0, s);
        targetEWCrouch = lerp(0.24, 0.0, s);
        targetEWReach = lerp(0.62, 0.0, s);
        targetEWGrip = 0;
        targetEWPull = lerp(0.55, 0.0, s);
        targetEWEffort = lerp(0.1, 0.0, s);
        targetEWGazeDown = lerp(0.24, 0.0, s);
        targetEWRelease = 0;
      }
    }

    const ewAlpha = dt > 0 ? 1 - Math.exp(-18.0 * dt) : 1;
    this._elecBlend += (targetEWBlend - this._elecBlend) * ewAlpha;
    this._elecCrouch += (targetEWCrouch - this._elecCrouch) * ewAlpha;
    this._elecReach += (targetEWReach - this._elecReach) * ewAlpha;
    this._elecGrip += (targetEWGrip - this._elecGrip) * ewAlpha;
    this._elecPull += (targetEWPull - this._elecPull) * ewAlpha;
    this._elecEffort += (targetEWEffort - this._elecEffort) * ewAlpha;
    this._elecGazeDown += (targetEWGazeDown - this._elecGazeDown) * ewAlpha;
    this._elecRelease += (targetEWRelease - this._elecRelease) * ewAlpha;

    if (
      nextElecMode === ELECTRICAL_WIRING_ANIM_MODES.NONE &&
      this._elecBlend < 0.002
    ) {
      this._elecBlend = 0;
      this._elecCrouch = 0;
      this._elecReach = 0;
      this._elecGrip = 0;
      this._elecPull = 0;
      this._elecEffort = 0;
      this._elecGazeDown = 0;
      this._elecRelease = 0;
    }

    const ewBlend = this._elecBlend;
    const ewCrouch = this._elecCrouch;
    const ewReach = this._elecReach;
    const ewGrip = this._elecGrip;
    const ewPull = this._elecPull;
    const ewEffort = this._elecEffort;
    const ewGazeDown = this._elecGazeDown;
    const ewRelease = this._elecRelease;
    const ewArmWeight = clamp(Math.max(ewReach, ewBlend * 0.92), 0, 1);

    // --- Collapsing Floor Grate Physical Trench-Cover Securing Kinematics ---
    const grateInput = motionState?.floorGrate || null;
    const nextGrateMode =
      grateInput && typeof grateInput.mode === 'string'
        ? grateInput.mode
        : FLOOR_GRATE_ANIM_MODES.NONE;
    const nextGrateProgress = Number.isFinite(grateInput?.progress)
      ? clamp(grateInput.progress, 0, 1)
      : 0;

    let targetFGBlend = 0;
    let targetFGCrouch = 0;
    let targetFGReach = 0;
    let targetFGSeat = 0;
    let targetFGBolt = 0;
    let targetFGBoltWave = 0;
    let targetFGEffort = 0;
    let targetFGGazeDown = 0;
    let targetFGRelease = 0;

    if (nextGrateMode === FLOOR_GRATE_ANIM_MODES.SECURE) {
      targetFGBlend = 1;
      const p = nextGrateProgress;
      if (p < 0.2) {
        const u = smoothstep01(p / 0.2);
        targetFGCrouch = 0.24 * u;
        targetFGReach = 0.34 * u;
        targetFGGazeDown = 0.45 * u;
        targetFGEffort = 0.12 * u;
      } else if (p < 0.38) {
        const u = smoothstep01((p - 0.2) / 0.18);
        targetFGCrouch = lerp(0.24, 0.92, u);
        targetFGReach = lerp(0.34, 0.78, u);
        targetFGGazeDown = lerp(0.45, 0.88, u);
        targetFGEffort = lerp(0.12, 0.42, u);
      } else if (p < 0.62) {
        const u = smoothstep01((p - 0.38) / 0.24);
        targetFGCrouch = 0.92 + 0.03 * Math.sin(u * Math.PI);
        targetFGReach = lerp(0.78, 0.96, u);
        targetFGSeat = u;
        targetFGGazeDown = 0.9;
        targetFGEffort = lerp(0.55, 0.86, Math.sin(u * Math.PI * 0.85));
      } else if (p < 0.8) {
        const u = clamp((p - 0.62) / 0.18, 0, 1);
        targetFGCrouch = lerp(0.92, 0.88, u);
        targetFGReach = lerp(0.96, 0.88, u);
        targetFGSeat = 1;
        targetFGBolt = 1;
        targetFGBoltWave = Math.sin(u * Math.PI * 2);
        targetFGGazeDown = 0.9;
        targetFGEffort = 0.88 * (0.75 + 0.25 * Math.abs(targetFGBoltWave));
      } else if (p < 0.89) {
        const u = smoothstep01((p - 0.8) / 0.09);
        targetFGCrouch = lerp(0.88, 0.56, u);
        targetFGReach = lerp(0.88, 0.38, u);
        targetFGSeat = lerp(1, 0.3, u);
        targetFGBolt = lerp(1, 0, u);
        targetFGRelease = u;
        targetFGGazeDown = lerp(0.9, 0.5, u);
        targetFGEffort = lerp(0.5, 0.12, u);
      } else {
        const u = smoothstep01((p - 0.89) / 0.11);
        targetFGBlend = lerp(1, 0.06, u);
        targetFGCrouch = lerp(0.56, 0, u);
        targetFGReach = lerp(0.38, 0, u);
        targetFGSeat = lerp(0.3, 0, u);
        targetFGRelease = lerp(1, 0, u);
        targetFGGazeDown = lerp(0.5, 0, u);
        targetFGEffort = lerp(0.12, 0, u);
      }
    }

    const fgRate = nextGrateMode === FLOOR_GRATE_ANIM_MODES.NONE ? 13 : 16;
    const fgAlpha = dt > 0 ? 1 - Math.exp(-fgRate * dt) : 1;
    const fgWaveAlpha = dt > 0 ? 1 - Math.exp(-26 * dt) : 1;
    this._grateMode = nextGrateMode;
    this._grateProgress = nextGrateProgress;
    this._grateBlend += (targetFGBlend - this._grateBlend) * fgAlpha;
    this._grateCrouch += (targetFGCrouch - this._grateCrouch) * fgAlpha;
    this._grateReach += (targetFGReach - this._grateReach) * fgAlpha;
    this._grateSeat += (targetFGSeat - this._grateSeat) * fgAlpha;
    this._grateBolt += (targetFGBolt - this._grateBolt) * fgAlpha;
    this._grateBoltWave += (targetFGBoltWave - this._grateBoltWave) * fgWaveAlpha;
    this._grateEffort += (targetFGEffort - this._grateEffort) * fgAlpha;
    this._grateGazeDown += (targetFGGazeDown - this._grateGazeDown) * fgAlpha;
    this._grateRelease += (targetFGRelease - this._grateRelease) * fgAlpha;

    if (nextGrateMode === FLOOR_GRATE_ANIM_MODES.NONE && this._grateBlend < 0.002) {
      this._grateBlend = 0;
      this._grateCrouch = 0;
      this._grateReach = 0;
      this._grateSeat = 0;
      this._grateBolt = 0;
      this._grateBoltWave = 0;
      this._grateEffort = 0;
      this._grateGazeDown = 0;
      this._grateRelease = 0;
    }

    const fgBlend = this._grateBlend;
    const fgCrouch = this._grateCrouch;
    const fgReach = this._grateReach;
    const fgSeat = this._grateSeat;
    const fgBolt = this._grateBolt;
    const fgBoltWave = this._grateBoltWave;
    const fgEffort = this._grateEffort;
    const fgGazeDown = this._grateGazeDown;
    const fgRelease = this._grateRelease;
    const fgArmWeight = clamp(Math.max(fgReach, fgBlend * 0.92), 0, 1);

    // --- Fallen Wall Masonry Two-Handed Lift, Carry-to-Wall, Reposition & Sweep Kinematics ---
    const wcInput = motionState?.wallCollapse || null;
    const nextWCMode =
      wcInput && typeof wcInput.mode === 'string'
        ? wcInput.mode
        : WALL_COLLAPSE_ANIM_MODES.NONE;
    const nextWCProgress = Number.isFinite(wcInput?.progress)
      ? clamp(wcInput.progress, 0, 1)
      : 0;
    const wcTurnSign =
      Number.isFinite(wcInput?.turnSign) && wcInput.turnSign !== 0
        ? Math.sign(wcInput.turnSign)
        : 1;

    let targetWCBlend = 0;
    let targetWCCrouch = 0;
    let targetWCReach = 0;
    let targetWCGrip = 0;
    let targetWCLift = 0;
    let targetWCCarryTurn = 0;
    let targetWCSweepWave = 0;
    let targetWCEffort = 0;
    let targetWCGazeDown = 0;
    let targetWCRelease = 0;

    if (nextWCMode === WALL_COLLAPSE_ANIM_MODES.CLEAR) {
      targetWCBlend = 1;
      const p = nextWCProgress;
      if (p < 0.14) {
        const u = smoothstep01(p / 0.14);
        targetWCCrouch = 0.22 * u;
        targetWCReach = 0.3 * u;
        targetWCGazeDown = 0.44 * u;
        targetWCEffort = 0.14 * u;
      } else if (p < 0.24) {
        const u = smoothstep01((p - 0.14) / 0.1);
        targetWCCrouch = lerp(0.22, 0.92, u);
        targetWCReach = lerp(0.3, 0.95, u);
        targetWCGrip = smoothstep01((u - 0.35) / 0.65);
        targetWCGazeDown = lerp(0.44, 0.88, u);
        targetWCEffort = lerp(0.14, 0.65, u);
      } else if (p < 0.5) {
        const u = clamp((p - 0.24) / 0.26, 0, 1);
        if (u < 0.32) {
          const t = smoothstep01(u / 0.32);
          targetWCCrouch = lerp(0.92, 0.4, t);
          targetWCReach = lerp(0.95, 0.72, t);
          targetWCGrip = 1;
          targetWCLift = t;
          targetWCCarryTurn = 0.16 * wcTurnSign * t;
          targetWCGazeDown = lerp(0.88, 0.52, t);
          targetWCEffort = lerp(0.7, 1.0, t);
        } else if (u < 0.74) {
          const t = smoothstep01((u - 0.32) / 0.42);
          targetWCCrouch = lerp(0.4, 0.68, t);
          targetWCReach = lerp(0.72, 0.88, t);
          targetWCGrip = 1;
          targetWCLift = lerp(1, 0.45, t);
          targetWCCarryTurn =
            lerp(0.16, 0.52, Math.sin(t * Math.PI * 0.75)) * wcTurnSign;
          targetWCGazeDown = lerp(0.52, 0.78, t);
          targetWCEffort = 0.94;
        } else {
          const t = smoothstep01((u - 0.74) / 0.26);
          targetWCCrouch = lerp(0.68, 0.82, t);
          targetWCReach = lerp(0.88, 0.66, t);
          targetWCGrip = lerp(1, 0.15, t);
          targetWCLift = lerp(0.45, 0, t);
          targetWCCarryTurn = lerp(0.36 * wcTurnSign, 0.08 * wcTurnSign, t);
          targetWCRelease = Math.sin(t * Math.PI) * 0.65;
          targetWCGazeDown = 0.82;
          targetWCEffort = lerp(0.75, 0.38, t);
        }
      } else if (p < 0.74) {
        const u = clamp((p - 0.5) / 0.24, 0, 1);
        if (u < 0.26) {
          const t = smoothstep01(u / 0.26);
          targetWCCrouch = lerp(0.82, 0.94, t);
          targetWCReach = lerp(0.66, 0.96, t);
          targetWCGrip = lerp(0.15, 0.95, t);
          targetWCLift = 0.12 * t;
          targetWCCarryTurn = lerp(0.08 * wcTurnSign, -0.14 * wcTurnSign, t);
          targetWCGazeDown = 0.88;
          targetWCEffort = lerp(0.42, 0.85, t);
        } else if (u < 0.72) {
          const t = smoothstep01((u - 0.26) / 0.46);
          targetWCCrouch = lerp(0.94, 0.44, Math.sin(t * Math.PI * 0.68));
          targetWCReach = lerp(0.96, 0.76, Math.sin(t * Math.PI * 0.55));
          targetWCGrip = 0.95;
          targetWCLift = lerp(0.12, 0.9, Math.sin(t * Math.PI * 0.78));
          targetWCCarryTurn = lerp(-0.14, 0.44, t) * wcTurnSign;
          targetWCGazeDown = lerp(0.88, 0.6, Math.sin(t * Math.PI * 0.5));
          targetWCEffort = 0.92;
        } else {
          const t = smoothstep01((u - 0.72) / 0.28);
          targetWCCrouch = lerp(0.76, 0.88, t);
          targetWCReach = lerp(0.86, 0.72, t);
          targetWCGrip = lerp(0.95, 0.1, t);
          targetWCLift = lerp(0.35, 0, t);
          targetWCCarryTurn = lerp(0.44 * wcTurnSign, 0, t);
          targetWCRelease = Math.sin(t * Math.PI) * 0.5;
          targetWCGazeDown = 0.86;
          targetWCEffort = lerp(0.65, 0.44, t);
        }
      } else if (p < 0.86) {
        const u = clamp((p - 0.74) / 0.12, 0, 1);
        targetWCCrouch = lerp(0.88, 0.8, u);
        targetWCReach = lerp(0.72, 0.92, Math.sin(u * Math.PI * 0.8));
        targetWCGrip = 0.25 * (1 - u);
        targetWCLift = 0.14 * Math.sin(u * Math.PI);
        targetWCSweepWave = Math.sin(u * Math.PI * 2.2);
        targetWCCarryTurn = 0.28 * targetWCSweepWave * wcTurnSign;
        targetWCGazeDown = 0.86;
        targetWCEffort = 0.78 * (1 - 0.35 * u);
      } else {
        const u = smoothstep01((p - 0.86) / 0.14);
        targetWCBlend = lerp(1, 0.04, u);
        targetWCCrouch = lerp(0.8, 0, u);
        targetWCReach = lerp(0.72, 0, u);
        targetWCGrip = 0;
        targetWCLift = 0;
        targetWCCarryTurn = lerp(0.1 * wcTurnSign, 0, u);
        targetWCSweepWave = 0;
        targetWCRelease = Math.sin(clamp(u * 1.4, 0, 1) * Math.PI);
        targetWCGazeDown = lerp(0.86, 0, u);
        targetWCEffort = lerp(0.45, 0, u);
      }
    }

    const wcRate = nextWCMode === WALL_COLLAPSE_ANIM_MODES.NONE ? 13 : 16;
    const wcAlpha = dt > 0 ? 1 - Math.exp(-wcRate * dt) : 1;
    const wcWaveAlpha = dt > 0 ? 1 - Math.exp(-24 * dt) : 1;
    this._wcMode = nextWCMode;
    this._wcProgress = nextWCProgress;
    this._wcBlend += (targetWCBlend - this._wcBlend) * wcAlpha;
    this._wcCrouch += (targetWCCrouch - this._wcCrouch) * wcAlpha;
    this._wcReach += (targetWCReach - this._wcReach) * wcAlpha;
    this._wcGrip += (targetWCGrip - this._wcGrip) * wcAlpha;
    this._wcLift += (targetWCLift - this._wcLift) * wcAlpha;
    this._wcCarryTurn += (targetWCCarryTurn - this._wcCarryTurn) * wcWaveAlpha;
    this._wcSweepWave += (targetWCSweepWave - this._wcSweepWave) * wcWaveAlpha;
    this._wcEffort += (targetWCEffort - this._wcEffort) * wcAlpha;
    this._wcGazeDown += (targetWCGazeDown - this._wcGazeDown) * wcAlpha;
    this._wcRelease += (targetWCRelease - this._wcRelease) * wcAlpha;

    if (nextWCMode === WALL_COLLAPSE_ANIM_MODES.NONE && this._wcBlend < 0.002) {
      this._wcBlend = 0;
      this._wcCrouch = 0;
      this._wcReach = 0;
      this._wcGrip = 0;
      this._wcLift = 0;
      this._wcCarryTurn = 0;
      this._wcSweepWave = 0;
      this._wcEffort = 0;
      this._wcGazeDown = 0;
      this._wcRelease = 0;
    }

    const wcBlend = this._wcBlend;
    const wcCrouch = this._wcCrouch;
    const wcReach = this._wcReach;
    const wcGrip = this._wcGrip;
    const wcLift = this._wcLift;
    const wcCarryTurn = this._wcCarryTurn;
    const wcSweepWave = this._wcSweepWave;
    const wcEffort = this._wcEffort;
    const wcGazeDown = this._wcGazeDown;
    const wcRelease = this._wcRelease;
    const wcArmWeight = clamp(Math.max(wcReach, wcBlend * 0.92), 0, 1);

    // --- Fallen Water Tank Bracing, Heavy Lateral Heave, Reposition & Debris Sweep Kinematics ---
    const wtInput = motionState?.waterTank || null;
    const nextWTMode =
      wtInput && typeof wtInput.mode === 'string'
        ? wtInput.mode
        : WATER_TANK_ANIM_MODES.NONE;
    const nextWTProgress = Number.isFinite(wtInput?.progress)
      ? clamp(wtInput.progress, 0, 1)
      : 0;
    const wtTurnSign =
      Number.isFinite(wtInput?.turnSign) && wtInput.turnSign !== 0
        ? Math.sign(wtInput.turnSign)
        : 1;

    let targetWTBlend = 0;
    let targetWTCrouch = 0;
    let targetWTReach = 0;
    let targetWTGrip = 0;
    let targetWTHeave = 0;
    let targetWTShiftTurn = 0;
    let targetWTSweepWave = 0;
    let targetWTEffort = 0;
    let targetWTGazeDown = 0;
    let targetWTRelease = 0;

    if (nextWTMode === WATER_TANK_ANIM_MODES.CLEAR) {
      targetWTBlend = 1;
      const p = nextWTProgress;
      if (p < 0.14) {
        const u = smoothstep01(p / 0.14);
        targetWTCrouch = 0.24 * u;
        targetWTReach = 0.34 * u;
        targetWTGazeDown = 0.42 * u;
        targetWTEffort = 0.16 * u;
      } else if (p < 0.26) {
        const u = smoothstep01((p - 0.14) / 0.12);
        targetWTCrouch = lerp(0.24, 0.72, u);
        targetWTReach = lerp(0.34, 0.96, u);
        targetWTGrip = smoothstep01((u - 0.25) / 0.75);
        targetWTGazeDown = lerp(0.42, 0.68, u);
        targetWTEffort = lerp(0.16, 0.64, u);
      } else if (p < 0.52) {
        const u = clamp((p - 0.26) / 0.26, 0, 1);
        const s = smoothstep01(u);
        const pushBell = Math.sin(u * Math.PI);
        targetWTCrouch = lerp(0.72, 0.52, pushBell);
        targetWTReach = lerp(0.96, 1.0, pushBell);
        targetWTGrip = 1;
        targetWTHeave = s * 0.92 + pushBell * 0.14;
        targetWTShiftTurn = 0.18 * wtTurnSign * pushBell;
        targetWTGazeDown = lerp(0.68, 0.54, pushBell);
        targetWTEffort = lerp(0.72, 1.0, pushBell);
      } else if (p < 0.64) {
        const u = smoothstep01((p - 0.52) / 0.12);
        targetWTCrouch = lerp(0.72, 0.8, Math.sin(u * Math.PI));
        targetWTReach = lerp(0.92, 0.76, Math.sin(u * Math.PI));
        targetWTGrip = lerp(1, 0.65, Math.sin(u * Math.PI));
        targetWTHeave = lerp(0.35, 0.15, u);
        targetWTShiftTurn = lerp(0.08, -0.14, u) * wtTurnSign;
        targetWTGazeDown = 0.72;
        targetWTEffort = lerp(0.55, 0.42, u);
      } else if (p < 0.86) {
        const u = clamp((p - 0.64) / 0.22, 0, 1);
        if (u < 0.55) {
          const t = smoothstep01(u / 0.55);
          const pushBell = Math.sin(t * Math.PI);
          targetWTCrouch = lerp(0.72, 0.54, pushBell);
          targetWTReach = lerp(0.92, 1.0, pushBell);
          targetWTGrip = 0.95;
          targetWTHeave = pushBell;
          targetWTShiftTurn = lerp(-0.14, 0.34, t) * wtTurnSign;
          targetWTGazeDown = 0.64;
          targetWTEffort = 0.96;
        } else {
          const t = clamp((u - 0.55) / 0.45, 0, 1);
          targetWTCrouch = lerp(0.74, 0.86, Math.sin(t * Math.PI * 0.75));
          targetWTReach = lerp(0.9, 0.96, Math.sin(t * Math.PI * 0.85));
          targetWTGrip = 0.3 * (1 - t);
          targetWTHeave = 0.2 * (1 - t);
          targetWTSweepWave = Math.sin(t * Math.PI * 2);
          targetWTShiftTurn =
            (0.24 * targetWTSweepWave + 0.12 * (1 - t)) * wtTurnSign;
          targetWTGazeDown = 0.86;
          targetWTEffort = 0.76 * (1 - 0.3 * t);
        }
      } else {
        const u = smoothstep01((p - 0.86) / 0.14);
        targetWTBlend = lerp(1, 0.04, u);
        targetWTCrouch = lerp(0.76, 0, u);
        targetWTReach = lerp(0.78, 0, u);
        targetWTGrip = 0;
        targetWTHeave = 0;
        targetWTShiftTurn = lerp(0.1 * wtTurnSign, 0, u);
        targetWTSweepWave = 0;
        targetWTRelease = Math.sin(clamp(u * 1.4, 0, 1) * Math.PI);
        targetWTGazeDown = lerp(0.84, 0, u);
        targetWTEffort = lerp(0.45, 0, u);
      }
    }

    const wtRate = nextWTMode === WATER_TANK_ANIM_MODES.NONE ? 13 : 16;
    const wtAlpha = dt > 0 ? 1 - Math.exp(-wtRate * dt) : 1;
    const wtWaveAlpha = dt > 0 ? 1 - Math.exp(-24 * dt) : 1;
    this._wtMode = nextWTMode;
    this._wtProgress = nextWTProgress;
    this._wtBlend += (targetWTBlend - this._wtBlend) * wtAlpha;
    this._wtCrouch += (targetWTCrouch - this._wtCrouch) * wtAlpha;
    this._wtReach += (targetWTReach - this._wtReach) * wtAlpha;
    this._wtGrip += (targetWTGrip - this._wtGrip) * wtAlpha;
    this._wtHeave += (targetWTHeave - this._wtHeave) * wtAlpha;
    this._wtShiftTurn += (targetWTShiftTurn - this._wtShiftTurn) * wtWaveAlpha;
    this._wtSweepWave += (targetWTSweepWave - this._wtSweepWave) * wtWaveAlpha;
    this._wtEffort += (targetWTEffort - this._wtEffort) * wtAlpha;
    this._wtGazeDown += (targetWTGazeDown - this._wtGazeDown) * wtAlpha;
    this._wtRelease += (targetWTRelease - this._wtRelease) * wtAlpha;

    if (nextWTMode === WATER_TANK_ANIM_MODES.NONE && this._wtBlend < 0.002) {
      this._wtBlend = 0;
      this._wtCrouch = 0;
      this._wtReach = 0;
      this._wtGrip = 0;
      this._wtHeave = 0;
      this._wtShiftTurn = 0;
      this._wtSweepWave = 0;
      this._wtEffort = 0;
      this._wtGazeDown = 0;
      this._wtRelease = 0;
    }

    const wtBlend = this._wtBlend;
    const wtCrouch = this._wtCrouch;
    const wtReach = this._wtReach;
    const wtGrip = this._wtGrip;
    const wtHeave = this._wtHeave;
    const wtShiftTurn = this._wtShiftTurn;
    const wtSweepWave = this._wtSweepWave;
    const wtEffort = this._wtEffort;
    const wtGazeDown = this._wtGazeDown;
    const wtRelease = this._wtRelease;
    const wtArmWeight = clamp(Math.max(wtReach, wtBlend * 0.92), 0, 1);

    // --- Fallen Suspended Machinery Low Skid-Brace, Heavy Shove, Reposition & Debris Sweep Kinematics ---
    const smInput = motionState?.suspendedMachinery || null;
    const nextSMMode =
      smInput && typeof smInput.mode === 'string'
        ? smInput.mode
        : SUSPENDED_MACHINERY_ANIM_MODES.NONE;
    const nextSMProgress = Number.isFinite(smInput?.progress)
      ? clamp(smInput.progress, 0, 1)
      : 0;
    const smTurnSign =
      Number.isFinite(smInput?.turnSign) && smInput.turnSign !== 0
        ? Math.sign(smInput.turnSign)
        : 1;

    let targetSMBlend = 0;
    let targetSMCrouch = 0;
    let targetSMReach = 0;
    let targetSMGrip = 0;
    let targetSMHeave = 0;
    let targetSMShiftTurn = 0;
    let targetSMSweepWave = 0;
    let targetSMEffort = 0;
    let targetSMGazeDown = 0;
    let targetSMRelease = 0;

    if (nextSMMode === SUSPENDED_MACHINERY_ANIM_MODES.CLEAR) {
      targetSMBlend = 1;
      const p = nextSMProgress;
      if (p < 0.14) {
        const u = smoothstep01(p / 0.14);
        targetSMCrouch = 0.3 * u;
        targetSMReach = 0.38 * u;
        targetSMGazeDown = 0.48 * u;
        targetSMEffort = 0.18 * u;
      } else if (p < 0.26) {
        const u = smoothstep01((p - 0.14) / 0.12);
        targetSMCrouch = lerp(0.3, 0.86, u);
        targetSMReach = lerp(0.38, 0.98, u);
        targetSMGrip = smoothstep01((u - 0.2) / 0.8);
        targetSMGazeDown = lerp(0.48, 0.78, u);
        targetSMEffort = lerp(0.18, 0.68, u);
      } else if (p < 0.52) {
        const u = clamp((p - 0.26) / 0.26, 0, 1);
        const pushBell = Math.sin(u * Math.PI);
        const postBreak = clamp((u - 0.14) / 0.86, 0, 1);
        const driveSmooth = smoothstep01(postBreak);
        const earlyStrain = smoothstep01(Math.min(1, u / 0.18));
        targetSMCrouch = lerp(0.88, 0.74, pushBell * postBreak);
        targetSMReach = lerp(0.98, 1.0, pushBell);
        targetSMGrip = 1;
        targetSMHeave =
          driveSmooth * 0.94 +
          pushBell * 0.12 +
          0.08 * earlyStrain * (1 - postBreak);
        targetSMShiftTurn = 0.26 * smTurnSign * pushBell;
        targetSMGazeDown = lerp(0.78, 0.64, pushBell);
        targetSMEffort = lerp(0.84, 1.0, Math.max(earlyStrain, pushBell));
      } else if (p < 0.64) {
        const u = smoothstep01((p - 0.52) / 0.12);
        targetSMCrouch = lerp(0.86, 0.95, Math.sin(u * Math.PI));
        targetSMReach = lerp(0.95, 0.78, Math.sin(u * Math.PI));
        targetSMGrip = lerp(1, 0.52, Math.sin(u * Math.PI));
        targetSMHeave = lerp(0.28, 0.1, u);
        targetSMShiftTurn = lerp(0.12, -0.22, u) * smTurnSign;
        targetSMGazeDown = 0.82;
        targetSMEffort = lerp(0.58, 0.46, u);
      } else if (p < 0.86) {
        const u = clamp((p - 0.64) / 0.22, 0, 1);
        const sweepSplit = 0.12 / 0.22;
        if (u < sweepSplit) {
          const t = smoothstep01(u / sweepSplit);
          const pushBell = Math.sin(t * Math.PI);
          targetSMCrouch = lerp(0.86, 0.72, pushBell);
          targetSMReach = lerp(0.96, 1.0, pushBell);
          targetSMGrip = 0.98;
          targetSMHeave = pushBell;
          targetSMShiftTurn = lerp(-0.2, 0.36, t) * smTurnSign;
          targetSMGazeDown = 0.74;
          targetSMEffort = 0.98;
        } else {
          const t = clamp((u - sweepSplit) / (1 - sweepSplit), 0, 1);
          targetSMCrouch = lerp(0.86, 0.94, Math.sin(t * Math.PI * 0.75));
          targetSMReach = lerp(0.92, 0.98, Math.sin(t * Math.PI * 0.85));
          targetSMGrip = 0.28 * (1 - t);
          targetSMHeave = 0.16 * (1 - t);
          targetSMSweepWave = Math.sin(t * Math.PI * 2);
          targetSMShiftTurn =
            (0.28 * targetSMSweepWave + 0.12 * (1 - t)) * smTurnSign;
          targetSMGazeDown = 0.92;
          targetSMEffort = 0.8 * (1 - 0.28 * t);
        }
      } else {
        const u = smoothstep01((p - 0.86) / 0.14);
        targetSMBlend = lerp(1, 0.04, u);
        targetSMCrouch = lerp(0.86, 0, u);
        targetSMReach = lerp(0.82, 0, u);
        targetSMGrip = 0;
        targetSMHeave = 0;
        targetSMShiftTurn = lerp(0.1 * smTurnSign, 0, u);
        targetSMSweepWave = 0;
        targetSMRelease = Math.sin(clamp(u * 1.4, 0, 1) * Math.PI);
        targetSMGazeDown = lerp(0.88, 0, u);
        targetSMEffort = lerp(0.46, 0, u);
      }
    }

    const smRate = nextSMMode === SUSPENDED_MACHINERY_ANIM_MODES.NONE ? 13 : 16;
    const smAlpha = dt > 0 ? 1 - Math.exp(-smRate * dt) : 1;
    const smWaveAlpha = dt > 0 ? 1 - Math.exp(-24 * dt) : 1;
    this._smMode = nextSMMode;
    this._smProgress = nextSMProgress;
    this._smBlend += (targetSMBlend - this._smBlend) * smAlpha;
    this._smCrouch += (targetSMCrouch - this._smCrouch) * smAlpha;
    this._smReach += (targetSMReach - this._smReach) * smAlpha;
    this._smGrip += (targetSMGrip - this._smGrip) * smAlpha;
    this._smHeave += (targetSMHeave - this._smHeave) * smAlpha;
    this._smShiftTurn += (targetSMShiftTurn - this._smShiftTurn) * smWaveAlpha;
    this._smSweepWave += (targetSMSweepWave - this._smSweepWave) * smWaveAlpha;
    this._smEffort += (targetSMEffort - this._smEffort) * smAlpha;
    this._smGazeDown += (targetSMGazeDown - this._smGazeDown) * smAlpha;
    this._smRelease += (targetSMRelease - this._smRelease) * smAlpha;

    if (
      nextSMMode === SUSPENDED_MACHINERY_ANIM_MODES.NONE &&
      this._smBlend < 0.002
    ) {
      this._smBlend = 0;
      this._smCrouch = 0;
      this._smReach = 0;
      this._smGrip = 0;
      this._smHeave = 0;
      this._smShiftTurn = 0;
      this._smSweepWave = 0;
      this._smEffort = 0;
      this._smGazeDown = 0;
      this._smRelease = 0;
    }

    const smBlend = this._smBlend;
    const smCrouch = this._smCrouch;
    const smReach = this._smReach;
    const smGrip = this._smGrip;
    const smHeave = this._smHeave;
    const smShiftTurn = this._smShiftTurn;
    const smSweepWave = this._smSweepWave;
    const smEffort = this._smEffort;
    const smGazeDown = this._smGazeDown;
    const smRelease = this._smRelease;
    const smArmWeight = clamp(Math.max(smReach, smBlend * 0.92), 0, 1);

    // --- Fallen Ventilation Duct 6-Stage Physical Push, Resistance, Reposition & Sweep Kinematics ---
    const ductInput = motionState?.ventilationDuct || null;
    const nextDuctMode =
      ductInput && typeof ductInput.mode === 'string'
        ? ductInput.mode
        : VENTILATION_DUCT_ANIM_MODES.NONE;
    const nextDuctProgress = Number.isFinite(ductInput?.progress)
      ? clamp(ductInput.progress, 0, 1)
      : 0;
    const ductTurnSign =
      Number.isFinite(ductInput?.turnSign) && ductInput.turnSign !== 0
        ? Math.sign(ductInput.turnSign)
        : 1;

    let targetDuctBlend = 0;
    let targetDuctCrouch = 0;
    let targetDuctReach = 0;
    let targetDuctGrip = 0;
    let targetDuctHeave = 0;
    let targetDuctShiftTurn = 0;
    let targetDuctSweepWave = 0;
    let targetDuctEffort = 0;
    let targetDuctGazeDown = 0;
    let targetDuctRelease = 0;

    if (nextDuctMode === VENTILATION_DUCT_ANIM_MODES.CLEAR) {
      targetDuctBlend = 1;
      const p = nextDuctProgress;
      if (p < 0.14) {
        const u = smoothstep01(p / 0.14);
        targetDuctCrouch = 0.74 * u;
        targetDuctReach = 0.78 * u;
        targetDuctGrip = smoothstep01((u - 0.45) / 0.55) * 0.35;
        targetDuctGazeDown = 0.62 * u;
        targetDuctEffort = 0.26 * u;
      } else if (p < 0.26) {
        const u = smoothstep01((p - 0.14) / 0.12);
        const settleU = clamp(u / 0.78, 0, 1);
        targetDuctCrouch = lerp(0.74, 1.02, settleU);
        targetDuctReach = lerp(0.78, 1.0, settleU);
        targetDuctGrip = lerp(0.35, 1.0, smoothstep01(u / 0.65));
        targetDuctShiftTurn = -0.14 * ductTurnSign * u;
        targetDuctGazeDown = lerp(0.62, 0.86, settleU);
        targetDuctEffort = lerp(0.26, 0.74, settleU);
      } else if (p < 0.52) {
        const u = clamp((p - 0.26) / 0.26, 0, 1);
        const pushBell = Math.sin(u * Math.PI);
        const postBreak = clamp((u - 0.16) / 0.84, 0, 1);
        const driveSmooth = smoothstep01(postBreak);
        const earlyStrain = smoothstep01(Math.min(1, u / 0.19));
        targetDuctCrouch = lerp(1.02, 0.94, pushBell * postBreak);
        targetDuctReach = 1.0;
        targetDuctGrip = 1;
        targetDuctHeave =
          driveSmooth * 0.9 +
          pushBell * 0.12 +
          0.11 * earlyStrain * (1 - postBreak);
        targetDuctShiftTurn =
          lerp(-0.14, 0.28, Math.max(earlyStrain * 0.35, driveSmooth)) *
          ductTurnSign;
        targetDuctGazeDown = lerp(0.86, 0.74, pushBell);
        targetDuctEffort = lerp(0.84, 1.0, Math.max(earlyStrain, pushBell));
      } else if (p < 0.64) {
        const u = smoothstep01((p - 0.52) / 0.12);
        targetDuctCrouch = lerp(0.98, 1.04, Math.sin(u * Math.PI));
        targetDuctReach = lerp(0.99, 0.96, Math.sin(u * Math.PI));
        targetDuctGrip = lerp(1, 0.78, Math.sin(u * Math.PI));
        targetDuctHeave = lerp(0.26, 0.2, u);
        targetDuctShiftTurn = lerp(0.22, -0.22, u) * ductTurnSign;
        targetDuctGazeDown = 0.88;
        targetDuctEffort = lerp(0.56, 0.48, u);
      } else if (p < 0.86) {
        const u = clamp((p - 0.64) / 0.22, 0, 1);
        const sweepSplit = 0.14 / 0.22;
        if (u < sweepSplit) {
          const t = smoothstep01(u / sweepSplit);
          const pushBell = Math.sin(t * Math.PI);
          const postBreak2 = clamp((t - 0.1) / 0.9, 0, 1);
          targetDuctCrouch = lerp(1.0, 0.93, pushBell * postBreak2);
          targetDuctReach = lerp(0.99, 1.0, pushBell);
          targetDuctGrip = 1;
          targetDuctHeave = lerp(0.32, 0.96, pushBell);
          targetDuctShiftTurn = lerp(-0.2, 0.3, t) * ductTurnSign;
          targetDuctGazeDown = 0.84;
          targetDuctEffort = 0.98;
        } else {
          const t = clamp((u - sweepSplit) / (1 - sweepSplit), 0, 1);
          targetDuctCrouch = lerp(0.96, 1.02, Math.sin(t * Math.PI * 0.8));
          targetDuctReach = lerp(0.96, 1.0, Math.sin(t * Math.PI * 0.85));
          targetDuctGrip = 0.42 * (1 - t);
          targetDuctHeave = 0.2 * (1 - t);
          targetDuctSweepWave = Math.sin(t * Math.PI * 2);
          targetDuctShiftTurn =
            (0.26 * targetDuctSweepWave + 0.12 * (1 - t)) * ductTurnSign;
          targetDuctGazeDown = 0.94;
          targetDuctEffort = 0.78 * (1 - 0.28 * t);
        }
      } else {
        const u = smoothstep01((p - 0.86) / 0.14);
        targetDuctBlend = lerp(1, 0.04, u);
        targetDuctCrouch = lerp(0.96, 0, u);
        targetDuctReach = lerp(0.88, 0, u);
        targetDuctGrip = 0;
        targetDuctHeave = 0;
        targetDuctShiftTurn = lerp(0.1 * ductTurnSign, 0, u);
        targetDuctSweepWave = 0;
        targetDuctRelease = Math.sin(clamp(u * 1.4, 0, 1) * Math.PI);
        targetDuctGazeDown = lerp(0.9, 0, u);
        targetDuctEffort = lerp(0.42, 0, u);
      }
    }

    const ductRate = nextDuctMode === VENTILATION_DUCT_ANIM_MODES.NONE ? 13 : 16;
    const ductAlpha = dt > 0 ? 1 - Math.exp(-ductRate * dt) : 1;
    const ductWaveAlpha = dt > 0 ? 1 - Math.exp(-24 * dt) : 1;
    this._ductMode = nextDuctMode;
    this._ductProgress = nextDuctProgress;
    this._ductBlend += (targetDuctBlend - this._ductBlend) * ductAlpha;
    this._ductCrouch += (targetDuctCrouch - this._ductCrouch) * ductAlpha;
    this._ductReach += (targetDuctReach - this._ductReach) * ductAlpha;
    this._ductGrip += (targetDuctGrip - this._ductGrip) * ductAlpha;
    this._ductHeave += (targetDuctHeave - this._ductHeave) * ductAlpha;
    this._ductShiftTurn +=
      (targetDuctShiftTurn - this._ductShiftTurn) * ductWaveAlpha;
    this._ductSweepWave +=
      (targetDuctSweepWave - this._ductSweepWave) * ductWaveAlpha;
    this._ductEffort += (targetDuctEffort - this._ductEffort) * ductAlpha;
    this._ductGazeDown += (targetDuctGazeDown - this._ductGazeDown) * ductAlpha;
    this._ductRelease += (targetDuctRelease - this._ductRelease) * ductAlpha;

    if (
      nextDuctMode === VENTILATION_DUCT_ANIM_MODES.NONE &&
      this._ductBlend < 0.002
    ) {
      this._ductBlend = 0;
      this._ductCrouch = 0;
      this._ductReach = 0;
      this._ductGrip = 0;
      this._ductHeave = 0;
      this._ductShiftTurn = 0;
      this._ductSweepWave = 0;
      this._ductEffort = 0;
      this._ductGazeDown = 0;
      this._ductRelease = 0;
    }

    const ductBlend = this._ductBlend;
    const ductCrouch = this._ductCrouch;
    const ductReach = this._ductReach;
    const ductGrip = this._ductGrip;
    const ductHeave = this._ductHeave;
    const ductShiftTurn = this._ductShiftTurn;
    const ductSweepWave = this._ductSweepWave;
    const ductEffort = this._ductEffort;
    const ductGazeDown = this._ductGazeDown;
    const ductRelease = this._ductRelease;
    const ductArmWeight = clamp(Math.max(ductReach, ductBlend * 0.92), 0, 1);

    // --- Metal Cupboard Hiding Channels ---
    const cbInput = motionState?.metalCupboard || null;
    const nextCbMode =
      cbInput && typeof cbInput.mode === 'string'
        ? cbInput.mode
        : METAL_CUPBOARD_ANIM_MODES.NONE;
    const nextCbProgress = Number.isFinite(cbInput?.progress)
      ? clamp(cbInput.progress, 0, 1)
      : 0;
    const cbBreathPhase = Number.isFinite(cbInput?.breathPhase)
      ? cbInput.breathPhase
      : this.idlePhase;
    const cbConcealedYawOffset = Number.isFinite(cbInput?.concealedYawOffset)
      ? cbInput.concealedYawOffset
      : -1.52;

    let targetCbBlend = 0;
    let targetCbCrouch = 0;
    let targetCbRightReach = 0;
    let targetCbRightPull = 0;
    let targetCbLeftReach = 0;
    let targetCbLeftPull = 0;
    let targetCbTuck = 0;
    let targetCbStepWave = 0;
    let targetCbHeadScan = 0;
    let targetCbLookOutYaw = 0;
    let targetCbUrgency = 0;
    const cbApproachMove = Number.isFinite(cbInput?.approachMove)
      ? clamp(cbInput.approachMove, 0, 1)
      : 0;

    if (nextCbMode === METAL_CUPBOARD_ANIM_MODES.ENTER_OPEN) {
      const p = nextCbProgress;
      targetCbBlend = 1;
      targetCbCrouch = 0.16 * smoothstep01(p);
      targetCbRightReach = smoothstep01(Math.min(1, p / 0.28));
      targetCbRightPull = smoothstep01(clamp((p - 0.22) / 0.78, 0, 1));
      targetCbLeftReach = 0;
      targetCbLeftPull = 0;
      targetCbTuck = 0.12 * p;
      targetCbStepWave =
        cbApproachMove > 0.05 ? Math.sin(p * Math.PI * 2.2) * cbApproachMove : 0;
      targetCbUrgency = 1;
    } else if (nextCbMode === METAL_CUPBOARD_ANIM_MODES.ENTER_STEP_IN) {
      const p = nextCbProgress;
      targetCbBlend = 1;
      targetCbCrouch = lerp(0.16, 0.58, smoothstep01(p));
      targetCbRightReach = lerp(0.75, 0, smoothstep01(Math.min(1, p / 0.55)));
      targetCbRightPull = lerp(0.8, 0, smoothstep01(Math.min(1, p / 0.5)));
      targetCbLeftReach = smoothstep01(clamp((p - 0.45) / 0.55, 0, 1)) * 0.45;
      targetCbLeftPull = 0;
      targetCbTuck = lerp(0.25, 0.7, smoothstep01(p));
      targetCbStepWave = Math.sin(p * Math.PI * 1.55);
      targetCbLookOutYaw = -cbConcealedYawOffset * 0.45 * smoothstep01(p);
      targetCbUrgency = 1;
    } else if (nextCbMode === METAL_CUPBOARD_ANIM_MODES.ENTER_SETTLE) {
      const p = nextCbProgress;
      targetCbBlend = 1;
      targetCbCrouch = lerp(0.58, 1.0, smoothstep01(p));
      targetCbRightReach = 0;
      targetCbRightPull = 0;
      targetCbLeftReach = lerp(0.45, 0.9, smoothstep01(p));
      targetCbLeftPull = 0.18 * p;
      targetCbTuck = lerp(0.7, 0.94, smoothstep01(p));
      targetCbLookOutYaw =
        -cbConcealedYawOffset * lerp(0.45, 0.88, smoothstep01(p));
      targetCbUrgency = 1;
    } else if (nextCbMode === METAL_CUPBOARD_ANIM_MODES.ENTER_CLOSE) {
      const p = nextCbProgress;
      targetCbBlend = 1;
      targetCbCrouch = 1.0;
      targetCbRightReach = 0;
      targetCbRightPull = 0;
      targetCbLeftReach = lerp(
        0.9,
        0,
        smoothstep01(clamp((p - 0.34) / 0.66, 0, 1))
      );
      targetCbLeftPull = Math.sin(clamp(p / 0.78, 0, 1) * Math.PI);
      targetCbTuck = lerp(
        0.88,
        1.0,
        smoothstep01(clamp((p - 0.3) / 0.7, 0, 1))
      );
      targetCbLookOutYaw = -cbConcealedYawOffset * 0.92;
      targetCbUrgency = 1;
    } else if (nextCbMode === METAL_CUPBOARD_ANIM_MODES.CONCEALED) {
      targetCbBlend = 1;
      targetCbCrouch = 1.0;
      targetCbRightReach = 0;
      targetCbRightPull = 0;
      targetCbLeftReach = 0;
      targetCbLeftPull = 0;
      targetCbTuck = 1.0;
      targetCbLookOutYaw = -cbConcealedYawOffset * 0.92;
      targetCbUrgency = 0.72;
    } else if (nextCbMode === METAL_CUPBOARD_ANIM_MODES.EXIT_OPEN_FAST) {
      const p = nextCbProgress;
      targetCbBlend = 1;
      targetCbCrouch = lerp(1.0, 0.56, smoothstep01(p));
      targetCbRightReach = 0;
      targetCbRightPull = 0;
      targetCbLeftReach = smoothstep01(Math.min(1, p / 0.5));
      targetCbLeftPull = -0.8 * smoothstep01(p);
      targetCbTuck = lerp(1.0, 0.28, smoothstep01(p));
      targetCbLookOutYaw =
        -cbConcealedYawOffset * lerp(0.92, 0.32, smoothstep01(p));
      targetCbUrgency = 1;
    } else if (nextCbMode === METAL_CUPBOARD_ANIM_MODES.EXIT_EMERGE_FAST) {
      const p = nextCbProgress;
      targetCbBlend = 1;
      targetCbCrouch = lerp(0.56, 0.12, smoothstep01(p));
      targetCbRightReach = 0;
      targetCbRightPull = 0;
      targetCbLeftReach = lerp(0.78, 0.12, smoothstep01(p));
      targetCbLeftPull = lerp(-0.55, 0, smoothstep01(p));
      targetCbTuck = lerp(0.28, 0.04, smoothstep01(p));
      targetCbStepWave = Math.sin(p * Math.PI * 1.4);
      targetCbLookOutYaw = -cbConcealedYawOffset * lerp(0.32, 0, smoothstep01(p));
      targetCbUrgency = 1;
    } else if (nextCbMode === METAL_CUPBOARD_ANIM_MODES.EXIT_STAND_FAST) {
      const p = nextCbProgress;
      targetCbBlend = lerp(1, 0, smoothstep01(p));
      targetCbCrouch = lerp(0.12, 0, smoothstep01(p));
      targetCbUrgency = 0.4 * (1 - p);
    } else if (nextCbMode === METAL_CUPBOARD_ANIM_MODES.EXIT_OPEN_CAUTIOUS) {
      const p = nextCbProgress;
      targetCbBlend = 1;
      targetCbCrouch = lerp(1.0, 0.78, smoothstep01(p));
      targetCbRightReach = 0;
      targetCbRightPull = 0;
      targetCbLeftReach = 0.76 * smoothstep01(p);
      targetCbLeftPull = -0.34 * smoothstep01(p);
      targetCbTuck = lerp(1.0, 0.62, smoothstep01(p));
      targetCbHeadScan = Number.isFinite(cbInput?.headScan) ? cbInput.headScan : 0;
      targetCbLookOutYaw =
        -cbConcealedYawOffset * lerp(0.92, 0.52, smoothstep01(p));
      targetCbUrgency = 0.25;
    } else if (nextCbMode === METAL_CUPBOARD_ANIM_MODES.EXIT_EMERGE_CAUTIOUS) {
      const p = nextCbProgress;
      targetCbBlend = 1;
      targetCbCrouch = lerp(0.78, 0.14, smoothstep01(p));
      targetCbRightReach = 0;
      targetCbRightPull = 0;
      targetCbLeftReach = lerp(0.68, 0.1, smoothstep01(p));
      targetCbLeftPull = lerp(-0.22, 0, smoothstep01(p));
      targetCbTuck = lerp(0.62, 0.08, smoothstep01(p));
      targetCbStepWave = Math.sin(p * Math.PI * 1.6) * 0.72;
      targetCbHeadScan = Number.isFinite(cbInput?.headScan) ? cbInput.headScan : 0;
      targetCbLookOutYaw = -cbConcealedYawOffset * lerp(0.52, 0, smoothstep01(p));
      targetCbUrgency = 0.2;
    } else if (nextCbMode === METAL_CUPBOARD_ANIM_MODES.EXIT_STAND_CAUTIOUS) {
      const p = nextCbProgress;
      targetCbBlend = lerp(1, 0, smoothstep01(p));
      targetCbCrouch = lerp(0.14, 0, smoothstep01(p));
      targetCbHeadScan = 0;
      targetCbUrgency = 0.1 * (1 - p);
    }

    const cbRate =
      nextCbMode === METAL_CUPBOARD_ANIM_MODES.NONE
        ? 16
        : nextCbMode === METAL_CUPBOARD_ANIM_MODES.CONCEALED
          ? 20
          : 24;
    const cbAlpha = dt > 0 ? 1 - Math.exp(-cbRate * dt) : 1;
    this._cupboardMode = nextCbMode;
    this._cupboardProgress = nextCbProgress;
    this._cupboardBreathPhase = cbBreathPhase;
    this._cupboardBlend += (targetCbBlend - this._cupboardBlend) * cbAlpha;
    this._cupboardCrouch += (targetCbCrouch - this._cupboardCrouch) * cbAlpha;
    this._cupboardRightReach +=
      (targetCbRightReach - this._cupboardRightReach) * cbAlpha;
    this._cupboardRightPull +=
      (targetCbRightPull - this._cupboardRightPull) * cbAlpha;
    this._cupboardLeftReach +=
      (targetCbLeftReach - this._cupboardLeftReach) * cbAlpha;
    this._cupboardLeftPull +=
      (targetCbLeftPull - this._cupboardLeftPull) * cbAlpha;
    this._cupboardTuck += (targetCbTuck - this._cupboardTuck) * cbAlpha;
    this._cupboardStepWave +=
      (targetCbStepWave - this._cupboardStepWave) * cbAlpha;
    this._cupboardHeadScan +=
      (targetCbHeadScan - this._cupboardHeadScan) * cbAlpha;
    this._cupboardLookOutYaw +=
      (targetCbLookOutYaw - this._cupboardLookOutYaw) * cbAlpha;
    this._cupboardUrgency += (targetCbUrgency - this._cupboardUrgency) * cbAlpha;

    if (
      nextCbMode === METAL_CUPBOARD_ANIM_MODES.NONE &&
      this._cupboardBlend < 0.002
    ) {
      this._cupboardBlend = 0;
      this._cupboardCrouch = 0;
      this._cupboardRightReach = 0;
      this._cupboardRightPull = 0;
      this._cupboardLeftReach = 0;
      this._cupboardLeftPull = 0;
      this._cupboardTuck = 0;
      this._cupboardStepWave = 0;
      this._cupboardHeadScan = 0;
      this._cupboardLookOutYaw = 0;
      this._cupboardUrgency = 0;
    }

    const cbBlend = this._cupboardBlend;
    const cbCrouch = this._cupboardCrouch;
    const cbRightReach = this._cupboardRightReach;
    const cbRightPull = this._cupboardRightPull;
    const cbLeftReach = this._cupboardLeftReach;
    const cbLeftPull = this._cupboardLeftPull;
    const cbTuck = this._cupboardTuck;
    const cbStepWave = this._cupboardStepWave;
    const cbHeadScan = this._cupboardHeadScan;
    const cbLookOutYaw = this._cupboardLookOutYaw;
    const cbUrgency = this._cupboardUrgency;
    const cbBreath =
      Math.sin(this._cupboardBreathPhase) *
      (0.012 + 0.01 * cbUrgency) *
      secondaryScale;
    const cbArmWeight = clamp(cbBlend, 0, 1);

    // --- Elevated Platform Hiding Channels ---
    const epInput = motionState?.elevatedPlatform || null;
    const nextEpMode =
      epInput && typeof epInput.mode === 'string'
        ? epInput.mode
        : ELEVATED_PLATFORM_ANIM_MODES.NONE;
    const nextEpProgress = Number.isFinite(epInput?.progress)
      ? clamp(epInput.progress, 0, 1)
      : 0;
    const epBreathPhase = Number.isFinite(epInput?.breathPhase)
      ? epInput.breathPhase
      : this.idlePhase;
    const epApproachMove = Number.isFinite(epInput?.approachMove)
      ? clamp(epInput.approachMove, 0, 1)
      : 0;

    let targetEpBlend = 0;
    let targetEpCrouch = 0;
    let targetEpReach = 0;
    let targetEpGrip = 0;
    let targetEpPullUp = 0;
    let targetEpMantle = 0;
    let targetEpLegLift = 0;
    let targetEpLandImpact = 0;
    let targetEpStepWave = 0;
    let targetEpHeadScan = 0;
    let targetEpGazePitch = 0;
    let targetEpUrgency = 0;
    let targetEpBarLock = 0;
    let targetEpBarTargetUp = 1.86;
    let targetEpBarTargetFwd = 0.14;

    if (nextEpMode !== ELEVATED_PLATFORM_ANIM_MODES.NONE) {
      targetEpBlend = 1;
      targetEpCrouch = Number.isFinite(epInput?.crouch)
        ? clamp(epInput.crouch, 0, 1)
        : 0;
      targetEpReach = Number.isFinite(epInput?.reach)
        ? clamp(epInput.reach, 0, 1)
        : 0;
      targetEpGrip = Number.isFinite(epInput?.grip)
        ? clamp(epInput.grip, 0, 1)
        : 0;
      targetEpPullUp = Number.isFinite(epInput?.pullUp)
        ? clamp(epInput.pullUp, 0, 1)
        : 0;
      targetEpMantle = Number.isFinite(epInput?.mantle)
        ? clamp(epInput.mantle, 0, 1)
        : 0;
      targetEpLegLift = Number.isFinite(epInput?.legLift)
        ? clamp(epInput.legLift, 0, 1)
        : 0;
      targetEpLandImpact = Number.isFinite(epInput?.landImpact)
        ? clamp(epInput.landImpact, 0, 1)
        : 0;
      targetEpHeadScan = Number.isFinite(epInput?.headScan)
        ? epInput.headScan
        : 0;
      targetEpUrgency = epInput?.urgency === 'fast' ? 1 : 0.35;
      targetEpBarLock = Number.isFinite(epInput?.barLock)
        ? clamp(epInput.barLock, 0, 1)
        : 0;
      if (Number.isFinite(epInput?.barTargetUp)) {
        targetEpBarTargetUp = epInput.barTargetUp;
      } else if (Number.isFinite(epInput?.playerY)) {
        targetEpBarTargetUp = 1.86 - epInput.playerY;
      }
      if (Number.isFinite(epInput?.barTargetFwd)) {
        targetEpBarTargetFwd = epInput.barTargetFwd;
      }

      if (nextEpMode === ELEVATED_PLATFORM_ANIM_MODES.ENTER_APPROACH) {
        targetEpStepWave =
          epApproachMove > 0.04
            ? Math.sin(nextEpProgress * Math.PI * 2.2) * epApproachMove
            : 0;
        targetEpGazePitch = 0.24 * smoothstep01(nextEpProgress);
      } else if (nextEpMode === ELEVATED_PLATFORM_ANIM_MODES.ENTER_REACH) {
        targetEpGazePitch = lerp(0.24, 0.38, smoothstep01(nextEpProgress));
      } else if (nextEpMode === ELEVATED_PLATFORM_ANIM_MODES.ENTER_GRIP) {
        targetEpGazePitch = lerp(0.38, 0.28, smoothstep01(nextEpProgress));
      } else if (nextEpMode === ELEVATED_PLATFORM_ANIM_MODES.ENTER_PULL_UP) {
        targetEpGazePitch = lerp(0.28, -0.08, smoothstep01(nextEpProgress));
      } else if (nextEpMode === ELEVATED_PLATFORM_ANIM_MODES.ENTER_TRANSITION) {
        targetEpGazePitch = lerp(-0.08, -0.22, smoothstep01(nextEpProgress));
      } else if (nextEpMode === ELEVATED_PLATFORM_ANIM_MODES.ENTER_SETTLE) {
        targetEpGazePitch = lerp(-0.22, -0.14, smoothstep01(nextEpProgress));
      } else if (nextEpMode === ELEVATED_PLATFORM_ANIM_MODES.CONCEALED) {
        targetEpGazePitch = -0.14;
        targetEpUrgency = 0.65;
      } else if (
        nextEpMode === ELEVATED_PLATFORM_ANIM_MODES.EXIT_PREPARE_FAST ||
        nextEpMode === ELEVATED_PLATFORM_ANIM_MODES.EXIT_PREPARE_CAUTIOUS
      ) {
        targetEpGazePitch = lerp(-0.14, -0.34, smoothstep01(nextEpProgress));
      } else if (
        nextEpMode === ELEVATED_PLATFORM_ANIM_MODES.EXIT_GRIP_EDGE_FAST ||
        nextEpMode === ELEVATED_PLATFORM_ANIM_MODES.EXIT_GRIP_EDGE_CAUTIOUS
      ) {
        targetEpGazePitch = lerp(-0.34, -0.06, smoothstep01(nextEpProgress));
      } else if (
        nextEpMode === ELEVATED_PLATFORM_ANIM_MODES.EXIT_CLIMB_DOWN_FAST ||
        nextEpMode === ELEVATED_PLATFORM_ANIM_MODES.EXIT_CLIMB_DOWN_CAUTIOUS
      ) {
        targetEpGazePitch = lerp(-0.06, 0.28, smoothstep01(nextEpProgress));
      } else if (
        nextEpMode === ELEVATED_PLATFORM_ANIM_MODES.EXIT_LAND_FAST ||
        nextEpMode === ELEVATED_PLATFORM_ANIM_MODES.EXIT_LAND_CAUTIOUS
      ) {
        targetEpBlend = lerp(
          1,
          0,
          smoothstep01(clamp((nextEpProgress - 0.55) / 0.45, 0, 1))
        );
        targetEpStepWave = Math.sin(nextEpProgress * Math.PI * 1.4) * 0.5;
        targetEpGazePitch = lerp(0.28, 0, smoothstep01(nextEpProgress));
      }
    }

    const epRate =
      nextEpMode === ELEVATED_PLATFORM_ANIM_MODES.NONE
        ? 16
        : nextEpMode === ELEVATED_PLATFORM_ANIM_MODES.CONCEALED
          ? 24
          : 46;
    const epAlpha = dt > 0 ? 1 - Math.exp(-epRate * dt) : 1;
    const epTrackAlpha =
      nextEpMode !== ELEVATED_PLATFORM_ANIM_MODES.NONE &&
      nextEpMode !== ELEVATED_PLATFORM_ANIM_MODES.CONCEALED
        ? 1
        : epAlpha;
    this._platformMode = nextEpMode;
    this._platformProgress = nextEpProgress;
    this._platformBreathPhase = epBreathPhase;
    this._platformBlend += (targetEpBlend - this._platformBlend) * epTrackAlpha;
    this._platformCrouch += (targetEpCrouch - this._platformCrouch) * epTrackAlpha;
    this._platformReach += (targetEpReach - this._platformReach) * epTrackAlpha;
    this._platformGrip += (targetEpGrip - this._platformGrip) * epTrackAlpha;
    this._platformPullUp += (targetEpPullUp - this._platformPullUp) * epTrackAlpha;
    this._platformMantle += (targetEpMantle - this._platformMantle) * epTrackAlpha;
    this._platformLegLift +=
      (targetEpLegLift - this._platformLegLift) * epTrackAlpha;
    this._platformLandImpact +=
      (targetEpLandImpact - this._platformLandImpact) * epTrackAlpha;
    this._platformStepWave +=
      (targetEpStepWave - this._platformStepWave) * epTrackAlpha;
    this._platformHeadScan +=
      (targetEpHeadScan - this._platformHeadScan) * epTrackAlpha;
    this._platformGazePitch +=
      (targetEpGazePitch - this._platformGazePitch) * epTrackAlpha;
    this._platformUrgency +=
      (targetEpUrgency - this._platformUrgency) * epTrackAlpha;
    this._platformBarLock =
      nextEpMode !== ELEVATED_PLATFORM_ANIM_MODES.NONE
        ? targetEpBarLock
        : this._platformBarLock +
          (targetEpBarLock - this._platformBarLock) * epAlpha;
    this._platformBarTargetUp =
      targetEpBarLock > 0.01
        ? targetEpBarTargetUp
        : this._platformBarTargetUp +
          (targetEpBarTargetUp - this._platformBarTargetUp) * epAlpha;
    this._platformBarTargetFwd =
      targetEpBarLock > 0.01
        ? targetEpBarTargetFwd
        : this._platformBarTargetFwd +
          (targetEpBarTargetFwd - this._platformBarTargetFwd) * epAlpha;

    if (
      nextEpMode === ELEVATED_PLATFORM_ANIM_MODES.NONE &&
      this._platformBlend < 0.002
    ) {
      this._platformBlend = 0;
      this._platformCrouch = 0;
      this._platformReach = 0;
      this._platformGrip = 0;
      this._platformPullUp = 0;
      this._platformMantle = 0;
      this._platformLegLift = 0;
      this._platformLandImpact = 0;
      this._platformStepWave = 0;
      this._platformHeadScan = 0;
      this._platformGazePitch = 0;
      this._platformUrgency = 0;
      this._platformBarLock = 0;
    }

    const epBlend = this._platformBlend;
    const epCrouch = this._platformCrouch;
    const epReach = this._platformReach;
    const epGrip = this._platformGrip;
    const epPullUp = this._platformPullUp;
    const epMantle = this._platformMantle;
    const epLegLift = this._platformLegLift;
    const epLandImpact = this._platformLandImpact;
    const epStepWave = this._platformStepWave;
    const epHeadScan = this._platformHeadScan;
    const epGazePitch = this._platformGazePitch;
    const epUrgency = this._platformUrgency;
    const epBarLock = this._platformBarLock;
    const epBarTargetUp = this._platformBarTargetUp;
    const epBarTargetFwd = this._platformBarTargetFwd;
    const epBreath =
      Math.sin(this._platformBreathPhase) *
      (0.011 + 0.009 * epUrgency) *
      secondaryScale;
    const epArmWeight = clamp(epBlend, 0, 1);

    // --- Pipe Crawlspace Hiding Channels ---
    const pcInput = motionState?.pipeCrawlspace || null;
    const nextPcMode =
      pcInput && typeof pcInput.mode === 'string'
        ? pcInput.mode
        : PIPE_CRAWLSPACE_ANIM_MODES.NONE;
    const nextPcProgress = Number.isFinite(pcInput?.progress)
      ? clamp(pcInput.progress, 0, 1)
      : 0;
    const pcBreathPhase = Number.isFinite(pcInput?.breathPhase)
      ? pcInput.breathPhase
      : this.idlePhase;
    const pcApproachMove = Number.isFinite(pcInput?.approachMove)
      ? clamp(pcInput.approachMove, 0, 1)
      : 0;
    const pcCrawlPhaseInput = Number.isFinite(pcInput?.crawlPhase)
      ? pcInput.crawlPhase
      : 0;

    let targetPcBlend = 0;
    let targetPcCrouch = 0;
    let targetPcReach = 0;
    let targetPcSweep = 0;
    let targetPcCrawlDrive = 0;
    let targetPcStepWave = 0;
    let targetPcHeadScan = 0;
    let targetPcGazePitch = 0;
    let targetPcUrgency = 0;

    if (nextPcMode !== PIPE_CRAWLSPACE_ANIM_MODES.NONE) {
      targetPcBlend = 1;
      targetPcCrouch = Number.isFinite(pcInput?.crouch)
        ? clamp(pcInput.crouch, 0, 1)
        : 0;
      targetPcReach = Number.isFinite(pcInput?.reach)
        ? clamp(pcInput.reach, 0, 1)
        : 0;
      targetPcSweep = Number.isFinite(pcInput?.sweep)
        ? clamp(pcInput.sweep, 0, 1)
        : 0;
      targetPcCrawlDrive = Number.isFinite(pcInput?.crawlDrive)
        ? clamp(pcInput.crawlDrive, 0, 1)
        : 0;
      targetPcHeadScan = Number.isFinite(pcInput?.headScan)
        ? pcInput.headScan
        : 0;
      targetPcUrgency = pcInput?.urgency === 'fast' ? 1 : 0.35;

      if (nextPcMode === PIPE_CRAWLSPACE_ANIM_MODES.ENTER_APPROACH) {
        targetPcStepWave =
          pcApproachMove > 0.04
            ? Math.sin(nextPcProgress * Math.PI * 2.2) * pcApproachMove
            : 0;
        targetPcGazePitch = -0.08 * smoothstep01(nextPcProgress);
      } else if (nextPcMode === PIPE_CRAWLSPACE_ANIM_MODES.ENTER_CROUCH) {
        targetPcGazePitch = lerp(-0.08, -0.18, smoothstep01(nextPcProgress));
      } else if (
        nextPcMode === PIPE_CRAWLSPACE_ANIM_MODES.ENTER_REACH ||
        nextPcMode === PIPE_CRAWLSPACE_ANIM_MODES.ENTER_SWEEP_CURTAIN
      ) {
        targetPcGazePitch = -0.14;
      } else if (nextPcMode === PIPE_CRAWLSPACE_ANIM_MODES.ENTER_CRAWL) {
        targetPcStepWave = Math.sin(pcCrawlPhaseInput) * targetPcCrawlDrive;
        targetPcGazePitch = -0.16;
      } else if (nextPcMode === PIPE_CRAWLSPACE_ANIM_MODES.ENTER_SETTLE) {
        targetPcGazePitch = lerp(-0.16, -0.1, smoothstep01(nextPcProgress));
      } else if (nextPcMode === PIPE_CRAWLSPACE_ANIM_MODES.CONCEALED) {
        targetPcGazePitch = -0.1;
        targetPcUrgency = 0.65;
      } else if (
        nextPcMode === PIPE_CRAWLSPACE_ANIM_MODES.EXIT_PREPARE_FAST ||
        nextPcMode === PIPE_CRAWLSPACE_ANIM_MODES.EXIT_PREPARE_CAUTIOUS ||
        nextPcMode === PIPE_CRAWLSPACE_ANIM_MODES.EXIT_SWEEP_CURTAIN_FAST ||
        nextPcMode === PIPE_CRAWLSPACE_ANIM_MODES.EXIT_SWEEP_CURTAIN_CAUTIOUS
      ) {
        targetPcGazePitch = -0.12;
      } else if (
        nextPcMode === PIPE_CRAWLSPACE_ANIM_MODES.EXIT_CRAWL_OUT_FAST ||
        nextPcMode === PIPE_CRAWLSPACE_ANIM_MODES.EXIT_CRAWL_OUT_CAUTIOUS
      ) {
        targetPcStepWave = Math.sin(pcCrawlPhaseInput) * targetPcCrawlDrive;
        targetPcGazePitch = -0.12;
      } else if (
        nextPcMode === PIPE_CRAWLSPACE_ANIM_MODES.EXIT_RELEASE_CURTAIN_FAST ||
        nextPcMode === PIPE_CRAWLSPACE_ANIM_MODES.EXIT_RELEASE_CURTAIN_CAUTIOUS
      ) {
        targetPcGazePitch = lerp(-0.12, -0.04, smoothstep01(nextPcProgress));
      } else if (
        nextPcMode === PIPE_CRAWLSPACE_ANIM_MODES.EXIT_STAND_FAST ||
        nextPcMode === PIPE_CRAWLSPACE_ANIM_MODES.EXIT_STAND_CAUTIOUS
      ) {
        targetPcBlend = lerp(
          1,
          0,
          smoothstep01(clamp((nextPcProgress - 0.35) / 0.65, 0, 1))
        );
        targetPcStepWave = Math.sin(nextPcProgress * Math.PI * 1.1) * 0.25;
        targetPcGazePitch = lerp(-0.04, 0, smoothstep01(nextPcProgress));
      }
    }

    const pcRate =
      nextPcMode === PIPE_CRAWLSPACE_ANIM_MODES.NONE
        ? 16
        : nextPcMode === PIPE_CRAWLSPACE_ANIM_MODES.CONCEALED
          ? 24
          : 48;
    const pcAlpha = dt > 0 ? 1 - Math.exp(-pcRate * dt) : 1;
    const pcTrackAlpha =
      nextPcMode !== PIPE_CRAWLSPACE_ANIM_MODES.NONE &&
      nextPcMode !== PIPE_CRAWLSPACE_ANIM_MODES.CONCEALED
        ? 1
        : pcAlpha;
    this._pcMode = nextPcMode;
    this._pcProgress = nextPcProgress;
    this._pcBreathPhase = pcBreathPhase;
    this._pcCrawlPhase = pcCrawlPhaseInput;
    this._pcBlend += (targetPcBlend - this._pcBlend) * pcTrackAlpha;
    this._pcCrouch += (targetPcCrouch - this._pcCrouch) * pcTrackAlpha;
    this._pcReach += (targetPcReach - this._pcReach) * pcTrackAlpha;
    this._pcSweep += (targetPcSweep - this._pcSweep) * pcTrackAlpha;
    this._pcCrawlDrive += (targetPcCrawlDrive - this._pcCrawlDrive) * pcTrackAlpha;
    this._pcStepWave += (targetPcStepWave - this._pcStepWave) * pcTrackAlpha;
    this._pcHeadScan += (targetPcHeadScan - this._pcHeadScan) * pcTrackAlpha;
    this._pcGazePitch += (targetPcGazePitch - this._pcGazePitch) * pcTrackAlpha;
    this._pcUrgency += (targetPcUrgency - this._pcUrgency) * pcTrackAlpha;

    if (
      nextPcMode === PIPE_CRAWLSPACE_ANIM_MODES.NONE &&
      this._pcBlend < 0.002
    ) {
      this._pcBlend = 0;
      this._pcCrouch = 0;
      this._pcReach = 0;
      this._pcSweep = 0;
      this._pcCrawlDrive = 0;
      this._pcStepWave = 0;
      this._pcHeadScan = 0;
      this._pcGazePitch = 0;
      this._pcUrgency = 0;
    }

    const pcBlend = this._pcBlend;
    const pcCrouch = this._pcCrouch;
    const pcReach = this._pcReach;
    const pcSweep = this._pcSweep;
    const pcCrawlPhase = this._pcCrawlPhase;
    const pcCrawlDrive = this._pcCrawlDrive;
    const pcStepWave = this._pcStepWave;
    const pcHeadScan = this._pcHeadScan;
    const pcGazePitch = this._pcGazePitch;
    const pcUrgency = this._pcUrgency;
    const pcBreath =
      Math.sin(this._pcBreathPhase) *
      (0.011 + 0.009 * pcUrgency) *
      secondaryScale;
    const pcArmWeight = clamp(pcBlend, 0, 1);

    // --- Machinery Hiding Channels ---
    const machInput = motionState?.machinery || null;
    const nextMachMode =
      machInput && typeof machInput.mode === 'string'
        ? machInput.mode
        : MACHINERY_ANIM_MODES.NONE;
    const nextMachProgress = Number.isFinite(machInput?.progress)
      ? clamp(machInput.progress, 0, 1)
      : 0;
    const machBreathPhase = Number.isFinite(machInput?.breathPhase)
      ? machInput.breathPhase
      : this.idlePhase;
    const machConcealedYawOffset = Number.isFinite(machInput?.concealedYawOffset)
      ? machInput.concealedYawOffset
      : -0.34;
    const machApproachMove = Number.isFinite(machInput?.approachMove)
      ? clamp(machInput.approachMove, 0, 1)
      : 0;

    let targetMachBlend = 0;
    let targetMachCrouch = 0;
    let targetMachRightReach = 0;
    let targetMachRightPull = 0;
    let targetMachLatchTurn = 0;
    let targetMachLeftBrace = 0;
    let targetMachTuck = 0;
    let targetMachStepWave = 0;
    let targetMachHeadScan = 0;
    let targetMachLookOutYaw = 0;
    let targetMachGazePitch = 0;
    let targetMachUrgency = 0;

    if (nextMachMode === MACHINERY_ANIM_MODES.ENTER_APPROACH) {
      const p = nextMachProgress;
      targetMachBlend = 1;
      targetMachCrouch = 0.14 * smoothstep01(p);
      targetMachRightReach =
        0.25 * smoothstep01(clamp((p - 0.35) / 0.65, 0, 1));
      targetMachLeftBrace = 0.2 * smoothstep01(p);
      targetMachStepWave =
        machApproachMove > 0.04
          ? Math.sin(p * Math.PI * 2.1) * machApproachMove
          : 0;
      targetMachGazePitch = -0.1 * smoothstep01(p);
      targetMachUrgency = 0.85;
    } else if (nextMachMode === MACHINERY_ANIM_MODES.ENTER_REACH_UNLATCH) {
      const p = nextMachProgress;
      targetMachBlend = 1;
      targetMachCrouch = lerp(0.14, 0.22, smoothstep01(p));
      targetMachRightReach = lerp(
        0.25,
        1.0,
        smoothstep01(Math.min(1, p / 0.45))
      );
      targetMachLatchTurn = smoothstep01(clamp((p - 0.32) / 0.68, 0, 1));
      targetMachLeftBrace = 0.35;
      targetMachGazePitch = lerp(-0.1, -0.16, smoothstep01(p));
      targetMachUrgency = 0.95;
    } else if (nextMachMode === MACHINERY_ANIM_MODES.ENTER_OPEN_DOOR) {
      const p = nextMachProgress;
      targetMachBlend = 1;
      targetMachCrouch = lerp(0.22, 0.72, smoothstep01(p));
      targetMachRightReach = lerp(1.0, 0.86, smoothstep01(p));
      targetMachRightPull = smoothstep01(p);
      targetMachLatchTurn = lerp(1.0, 0.25, smoothstep01(p));
      targetMachLeftBrace = 0.45;
      targetMachGazePitch = lerp(-0.16, -0.1, smoothstep01(p));
      targetMachUrgency = 1;
    } else if (nextMachMode === MACHINERY_ANIM_MODES.ENTER_CROUCH_STEP) {
      const p = nextMachProgress;
      targetMachBlend = 1;
      targetMachCrouch = lerp(0.72, 0.9, smoothstep01(p));
      targetMachRightReach = lerp(0.75, 0.15, smoothstep01(Math.min(1, p / 0.6)));
      targetMachRightPull = lerp(0.7, 0, smoothstep01(Math.min(1, p / 0.5)));
      targetMachLeftBrace = 0.55;
      targetMachTuck = lerp(0.18, 0.65, smoothstep01(p));
      targetMachStepWave = Math.sin(p * Math.PI * 1.45);
      targetMachLookOutYaw = -machConcealedYawOffset * 0.55 * smoothstep01(p);
      targetMachGazePitch = -0.08;
      targetMachUrgency = 1;
    } else if (nextMachMode === MACHINERY_ANIM_MODES.ENTER_SQUEEZE_SETTLE) {
      const p = nextMachProgress;
      targetMachBlend = 1;
      targetMachCrouch = lerp(0.9, 1.0, smoothstep01(p));
      targetMachRightReach = lerp(0.15, 0.92, smoothstep01(p));
      targetMachRightPull = 0.12 * smoothstep01(p);
      targetMachLeftBrace = 0.4;
      targetMachTuck = lerp(0.65, 0.92, smoothstep01(p));
      targetMachLookOutYaw =
        -machConcealedYawOffset * lerp(0.55, 0.92, smoothstep01(p));
      targetMachGazePitch = lerp(-0.08, -0.02, smoothstep01(p));
      targetMachUrgency = 1;
    } else if (nextMachMode === MACHINERY_ANIM_MODES.ENTER_CLOSE_DOOR) {
      const p = nextMachProgress;
      targetMachBlend = 1;
      targetMachCrouch = 1.0;
      targetMachRightReach = lerp(
        0.92,
        0,
        smoothstep01(clamp((p - 0.36) / 0.64, 0, 1))
      );
      targetMachRightPull = Math.sin(clamp(p / 0.78, 0, 1) * Math.PI);
      targetMachLatchTurn =
        p > 0.65 ? Math.sin(((p - 0.65) / 0.35) * Math.PI) * 0.6 : 0;
      targetMachLeftBrace = lerp(0.4, 0, smoothstep01(p));
      targetMachTuck = lerp(
        0.86,
        1.0,
        smoothstep01(clamp((p - 0.32) / 0.68, 0, 1))
      );
      targetMachLookOutYaw = -machConcealedYawOffset * 0.95;
      targetMachGazePitch = -0.02;
      targetMachUrgency = 1;
    } else if (nextMachMode === MACHINERY_ANIM_MODES.CONCEALED) {
      targetMachBlend = 1;
      targetMachCrouch = 1.0;
      targetMachTuck = 1.0;
      targetMachLookOutYaw = -machConcealedYawOffset * 0.95;
      targetMachGazePitch = -0.02;
      targetMachUrgency = 0.72;
    } else if (nextMachMode === MACHINERY_ANIM_MODES.EXIT_PREPARE_FAST) {
      const p = nextMachProgress;
      targetMachBlend = 1;
      targetMachCrouch = lerp(1.0, 0.84, smoothstep01(p));
      targetMachRightReach = smoothstep01(p) * 0.85;
      targetMachLatchTurn = smoothstep01(p) * 0.8;
      targetMachTuck = lerp(1.0, 0.45, smoothstep01(p));
      targetMachLookOutYaw =
        -machConcealedYawOffset * lerp(0.95, 0.55, smoothstep01(p));
      targetMachUrgency = 1;
    } else if (nextMachMode === MACHINERY_ANIM_MODES.EXIT_OPEN_DOOR_FAST) {
      const p = nextMachProgress;
      targetMachBlend = 1;
      targetMachCrouch = lerp(0.84, 0.72, smoothstep01(p));
      targetMachRightReach = lerp(0.85, 0.48, smoothstep01(p));
      targetMachRightPull = -0.88 * smoothstep01(p);
      targetMachTuck = lerp(0.45, 0.2, smoothstep01(p));
      targetMachLookOutYaw =
        -machConcealedYawOffset * lerp(0.55, 0.25, smoothstep01(p));
      targetMachUrgency = 1;
    } else if (nextMachMode === MACHINERY_ANIM_MODES.EXIT_EXTRACT_FAST) {
      const p = nextMachProgress;
      targetMachBlend = 1;
      targetMachCrouch = lerp(0.72, 0.22, smoothstep01(p));
      targetMachRightReach = lerp(0.55, 0.12, smoothstep01(p));
      targetMachRightPull = lerp(-0.5, 0, smoothstep01(p));
      targetMachTuck = lerp(0.2, 0, smoothstep01(p));
      targetMachStepWave = Math.sin(p * Math.PI * 1.4);
      targetMachLookOutYaw =
        -machConcealedYawOffset * lerp(0.25, 0, smoothstep01(p));
      targetMachUrgency = 1;
    } else if (nextMachMode === MACHINERY_ANIM_MODES.EXIT_CLOSE_STAND_FAST) {
      const p = nextMachProgress;
      targetMachBlend = lerp(
        1,
        0,
        smoothstep01(clamp((p - 0.3) / 0.7, 0, 1))
      );
      targetMachCrouch = lerp(0.22, 0, smoothstep01(p));
      targetMachRightReach = Math.sin(clamp(p / 0.68, 0, 1) * Math.PI) * 0.55;
      targetMachRightPull = Math.sin(clamp(p / 0.68, 0, 1) * Math.PI) * 0.4;
      targetMachStepWave = Math.sin(p * Math.PI) * 0.25;
      targetMachUrgency = 0.45 * (1 - p);
    } else if (nextMachMode === MACHINERY_ANIM_MODES.EXIT_PREPARE_CAUTIOUS) {
      const p = nextMachProgress;
      targetMachBlend = 1;
      targetMachCrouch = lerp(1.0, 0.88, smoothstep01(p));
      targetMachRightReach = smoothstep01(p) * 0.82;
      targetMachLatchTurn = smoothstep01(p) * 0.7;
      targetMachTuck = lerp(1.0, 0.65, smoothstep01(p));
      targetMachHeadScan = Number.isFinite(machInput?.headScan)
        ? machInput.headScan
        : 0;
      targetMachLookOutYaw =
        -machConcealedYawOffset * lerp(0.95, 0.68, smoothstep01(p));
      targetMachUrgency = 0.35;
    } else if (nextMachMode === MACHINERY_ANIM_MODES.EXIT_OPEN_DOOR_CAUTIOUS) {
      const p = nextMachProgress;
      targetMachBlend = 1;
      targetMachCrouch = lerp(0.88, 0.74, smoothstep01(p));
      targetMachRightReach = lerp(0.82, 0.52, smoothstep01(p));
      targetMachRightPull = -0.48 * smoothstep01(p);
      targetMachTuck = lerp(0.65, 0.35, smoothstep01(p));
      targetMachHeadScan = Number.isFinite(machInput?.headScan)
        ? machInput.headScan
        : 0;
      targetMachLookOutYaw =
        -machConcealedYawOffset * lerp(0.68, 0.32, smoothstep01(p));
      targetMachUrgency = 0.28;
    } else if (nextMachMode === MACHINERY_ANIM_MODES.EXIT_EXTRACT_CAUTIOUS) {
      const p = nextMachProgress;
      targetMachBlend = 1;
      targetMachCrouch = lerp(0.74, 0.24, smoothstep01(p));
      targetMachRightReach = lerp(0.6, 0.14, smoothstep01(p));
      targetMachRightPull = lerp(-0.28, 0, smoothstep01(p));
      targetMachTuck = lerp(0.35, 0.04, smoothstep01(p));
      targetMachStepWave = Math.sin(p * Math.PI * 1.5) * 0.75;
      targetMachHeadScan = Number.isFinite(machInput?.headScan)
        ? machInput.headScan
        : 0;
      targetMachLookOutYaw =
        -machConcealedYawOffset * lerp(0.32, 0, smoothstep01(p));
      targetMachUrgency = 0.22;
    } else if (
      nextMachMode === MACHINERY_ANIM_MODES.EXIT_CLOSE_STAND_CAUTIOUS
    ) {
      const p = nextMachProgress;
      targetMachBlend = lerp(
        1,
        0,
        smoothstep01(clamp((p - 0.35) / 0.65, 0, 1))
      );
      targetMachCrouch = lerp(0.24, 0, smoothstep01(p));
      targetMachRightReach = Math.sin(clamp(p / 0.72, 0, 1) * Math.PI) * 0.52;
      targetMachRightPull = Math.sin(clamp(p / 0.72, 0, 1) * Math.PI) * 0.36;
      targetMachStepWave = Math.sin(p * Math.PI) * 0.22;
      targetMachUrgency = 0.12 * (1 - p);
    }

    const machRate =
      nextMachMode === MACHINERY_ANIM_MODES.NONE
        ? 16
        : nextMachMode === MACHINERY_ANIM_MODES.CONCEALED
          ? 24
          : 46;
    const machAlpha = dt > 0 ? 1 - Math.exp(-machRate * dt) : 1;
    const machTrackAlpha =
      nextMachMode !== MACHINERY_ANIM_MODES.NONE &&
      nextMachMode !== MACHINERY_ANIM_MODES.CONCEALED
        ? 1
        : machAlpha;
    this._machMode = nextMachMode;
    this._machProgress = nextMachProgress;
    this._machBreathPhase = machBreathPhase;
    this._machBlend += (targetMachBlend - this._machBlend) * machTrackAlpha;
    this._machCrouch += (targetMachCrouch - this._machCrouch) * machTrackAlpha;
    this._machRightReach +=
      (targetMachRightReach - this._machRightReach) * machTrackAlpha;
    this._machRightPull +=
      (targetMachRightPull - this._machRightPull) * machTrackAlpha;
    this._machLatchTurn +=
      (targetMachLatchTurn - this._machLatchTurn) * machTrackAlpha;
    this._machLeftBrace +=
      (targetMachLeftBrace - this._machLeftBrace) * machTrackAlpha;
    this._machTuck += (targetMachTuck - this._machTuck) * machTrackAlpha;
    this._machStepWave +=
      (targetMachStepWave - this._machStepWave) * machTrackAlpha;
    this._machHeadScan +=
      (targetMachHeadScan - this._machHeadScan) * machTrackAlpha;
    this._machLookOutYaw +=
      (targetMachLookOutYaw - this._machLookOutYaw) * machTrackAlpha;
    this._machGazePitch +=
      (targetMachGazePitch - this._machGazePitch) * machTrackAlpha;
    this._machUrgency +=
      (targetMachUrgency - this._machUrgency) * machTrackAlpha;

    if (
      nextMachMode === MACHINERY_ANIM_MODES.NONE &&
      this._machBlend < 0.002
    ) {
      this._machBlend = 0;
      this._machCrouch = 0;
      this._machRightReach = 0;
      this._machRightPull = 0;
      this._machLatchTurn = 0;
      this._machLeftBrace = 0;
      this._machTuck = 0;
      this._machStepWave = 0;
      this._machHeadScan = 0;
      this._machLookOutYaw = 0;
      this._machGazePitch = 0;
      this._machUrgency = 0;
    }

    const machBlend = this._machBlend;
    const machCrouch = this._machCrouch;
    const machRightReach = this._machRightReach;
    const machRightPull = this._machRightPull;
    const machLatchTurn = this._machLatchTurn;
    const machLeftBrace = this._machLeftBrace;
    const machTuck = this._machTuck;
    const machStepWave = this._machStepWave;
    const machHeadScan = this._machHeadScan;
    const machLookOutYaw = this._machLookOutYaw;
    const machGazePitch = this._machGazePitch;
    const machUrgency = this._machUrgency;
    const machBreath =
      Math.sin(this._machBreathPhase) *
      (0.011 + 0.009 * machUrgency) *
      secondaryScale;
    const machArmWeight = clamp(machBlend, 0, 1);

    // --- Floor Hatch Hiding Channels ---
    const fhInput = motionState?.floorHatch || null;
    const nextFhMode =
      fhInput && typeof fhInput.mode === 'string'
        ? fhInput.mode
        : FLOOR_HATCH_ANIM_MODES.NONE;
    const nextFhProgress = Number.isFinite(fhInput?.progress)
      ? clamp(fhInput.progress, 0, 1)
      : 0;
    const fhBreathPhase = Number.isFinite(fhInput?.breathPhase)
      ? fhInput.breathPhase
      : this.idlePhase;
    const fhApproachMove = Number.isFinite(fhInput?.approachMove)
      ? clamp(fhInput.approachMove, 0, 1)
      : 0;

    let targetFhBlend = 0;
    let targetFhCrouch = 0;
    let targetFhReach = 0;
    let targetFhPull = 0;
    let targetFhTurn = 0;
    let targetFhLadderClimb = 0;
    let targetFhLadderStep = 0;
    let targetFhTuck = 0;
    let targetFhStepWave = 0;
    let targetFhHeadScan = 0;
    let targetFhGazePitch = 0;
    let targetFhUrgency = 0;

    if (nextFhMode === FLOOR_HATCH_ANIM_MODES.ENTER_APPROACH) {
      const p = nextFhProgress;
      targetFhBlend = 1;
      targetFhCrouch = 0.14 * smoothstep01(p);
      targetFhReach = 0.22 * smoothstep01(clamp((p - 0.35) / 0.65, 0, 1));
      targetFhStepWave =
        fhApproachMove > 0.04 ? Math.sin(p * Math.PI * 2) * fhApproachMove : 0;
      targetFhGazePitch = -0.18 * smoothstep01(p);
      targetFhUrgency = 0.85;
    } else if (nextFhMode === FLOOR_HATCH_ANIM_MODES.ENTER_CROUCH_REACH) {
      const p = nextFhProgress;
      targetFhBlend = 1;
      targetFhCrouch = lerp(0.14, 0.88, smoothstep01(p));
      targetFhReach = lerp(0.22, 1.0, smoothstep01(p));
      targetFhGazePitch = lerp(-0.18, -0.34, smoothstep01(p));
      targetFhUrgency = 0.9;
    } else if (nextFhMode === FLOOR_HATCH_ANIM_MODES.ENTER_OPEN_HATCH) {
      const p = nextFhProgress;
      targetFhBlend = 1;
      targetFhCrouch = lerp(0.88, 0.38, smoothstep01(p));
      targetFhReach = lerp(1.0, 0.92, smoothstep01(p));
      targetFhPull = smoothstep01(p);
      targetFhGazePitch = lerp(-0.34, -0.12, smoothstep01(p));
      targetFhUrgency = 1.0;
    } else if (nextFhMode === FLOOR_HATCH_ANIM_MODES.ENTER_TURN_STEP_DOWN) {
      const p = nextFhProgress;
      targetFhBlend = 1;
      targetFhCrouch = lerp(0.38, 0.34, smoothstep01(p));
      targetFhTurn = smoothstep01(p);
      targetFhReach = lerp(0.92, 0.72, smoothstep01(p));
      targetFhPull = lerp(1.0, 0.15, smoothstep01(p));
      targetFhLadderStep = Math.sin(p * Math.PI) * 0.65;
      targetFhGazePitch = -0.26;
      targetFhUrgency = 1.0;
    } else if (nextFhMode === FLOOR_HATCH_ANIM_MODES.ENTER_CLIMB_DOWN) {
      const p = nextFhProgress;
      targetFhBlend = 1;
      targetFhTurn = 1.0;
      targetFhLadderClimb = 1.0;
      targetFhLadderStep = Math.sin(p * Math.PI * 3);
      targetFhReach = 0.68 + 0.24 * Math.sin(p * Math.PI * 3);
      targetFhPull = 0.32 - 0.18 * Math.sin(p * Math.PI * 3);
      targetFhCrouch = lerp(0.34, 0.44, smoothstep01(p));
      targetFhGazePitch = -0.18;
      targetFhUrgency = 1.0;
    } else if (nextFhMode === FLOOR_HATCH_ANIM_MODES.ENTER_SETTLE) {
      const p = nextFhProgress;
      targetFhBlend = 1;
      targetFhTurn = 1.0;
      targetFhCrouch = lerp(0.44, 1.0, smoothstep01(p));
      targetFhTuck = lerp(0.25, 0.88, smoothstep01(p));
      targetFhReach = lerp(0.68, 0.78, smoothstep01(p));
      targetFhPull = 0.2 * (1 - p);
      targetFhGazePitch = lerp(-0.18, 0.18, smoothstep01(p));
      targetFhUrgency = 1.0;
    } else if (nextFhMode === FLOOR_HATCH_ANIM_MODES.ENTER_CLOSE_HATCH) {
      const p = nextFhProgress;
      targetFhBlend = 1;
      targetFhTurn = 1.0;
      targetFhCrouch = 1.0;
      targetFhTuck = lerp(
        0.88,
        1.0,
        smoothstep01(clamp((p - 0.5) / 0.5, 0, 1))
      );
      targetFhReach = lerp(
        0.82,
        0.14,
        smoothstep01(clamp((p - 0.45) / 0.55, 0, 1))
      );
      targetFhPull = Math.sin(clamp(p / 0.85, 0, 1) * Math.PI) * 0.85;
      targetFhGazePitch = lerp(0.18, -0.06, smoothstep01(p));
      targetFhUrgency = 1.0;
    } else if (nextFhMode === FLOOR_HATCH_ANIM_MODES.CONCEALED) {
      targetFhBlend = 1;
      targetFhTurn = 1.0;
      targetFhCrouch = 1.0;
      targetFhTuck = 1.0;
      targetFhGazePitch = -0.06;
      targetFhUrgency = 0;
    } else if (nextFhMode === FLOOR_HATCH_ANIM_MODES.EXIT_PREPARE_FAST) {
      const p = nextFhProgress;
      targetFhBlend = 1;
      targetFhTurn = 1.0;
      targetFhCrouch = 0.96;
      targetFhTuck = lerp(1.0, 0.65, smoothstep01(p));
      targetFhReach = lerp(0.1, 0.88, smoothstep01(p));
      targetFhGazePitch = 0.22;
      targetFhUrgency = 1.0;
    } else if (nextFhMode === FLOOR_HATCH_ANIM_MODES.EXIT_OPEN_HATCH_FAST) {
      const p = nextFhProgress;
      targetFhBlend = 1;
      targetFhTurn = 1.0;
      targetFhCrouch = lerp(0.96, 0.82, smoothstep01(p));
      targetFhTuck = lerp(0.65, 0.35, smoothstep01(p));
      targetFhReach = 0.9;
      targetFhPull = smoothstep01(p);
      targetFhGazePitch = 0.18;
      targetFhUrgency = 1.0;
    } else if (nextFhMode === FLOOR_HATCH_ANIM_MODES.EXIT_CLIMB_UP_FAST) {
      const p = nextFhProgress;
      targetFhBlend = 1;
      targetFhTurn = 1.0;
      targetFhLadderClimb = 1.0;
      targetFhLadderStep = Math.sin(p * Math.PI * 3);
      targetFhReach = 0.65 - 0.25 * Math.sin(p * Math.PI * 3);
      targetFhPull = 0.45 + 0.25 * Math.sin(p * Math.PI * 3);
      targetFhCrouch = lerp(0.46, 0.34, smoothstep01(p));
      targetFhGazePitch = 0.12;
      targetFhUrgency = 1.0;
    } else if (nextFhMode === FLOOR_HATCH_ANIM_MODES.EXIT_CLOSE_STAND_FAST) {
      const p = nextFhProgress;
      targetFhBlend = lerp(
        1,
        0,
        smoothstep01(clamp((p - 0.38) / 0.62, 0, 1))
      );
      targetFhTurn = lerp(1.0, 0, smoothstep01(p));
      targetFhReach = lerp(0.75, 0, smoothstep01(p));
      targetFhPull = Math.sin(clamp(p / 0.6, 0, 1) * Math.PI) * 0.55;
      targetFhCrouch = lerp(0.34, 0, smoothstep01(p));
      targetFhTuck = 0;
      targetFhGazePitch = lerp(0.12, 0, smoothstep01(p));
      targetFhStepWave = Math.sin(p * Math.PI) * 0.35;
      targetFhUrgency = 0.8 * (1 - p);
    } else if (nextFhMode === FLOOR_HATCH_ANIM_MODES.EXIT_PREPARE_CAUTIOUS) {
      const p = nextFhProgress;
      targetFhBlend = 1;
      targetFhTurn = 1.0;
      targetFhCrouch = 0.98;
      targetFhTuck = lerp(1.0, 0.72, smoothstep01(p));
      targetFhReach = lerp(0.1, 0.85, smoothstep01(p));
      targetFhGazePitch = 0.2;
      targetFhHeadScan = Number.isFinite(fhInput?.headScan) ? fhInput.headScan : 0;
      targetFhUrgency = 0.4;
    } else if (nextFhMode === FLOOR_HATCH_ANIM_MODES.EXIT_OPEN_HATCH_CAUTIOUS) {
      const p = nextFhProgress;
      targetFhBlend = 1;
      targetFhTurn = 1.0;
      targetFhCrouch = lerp(0.98, 0.62, smoothstep01(p));
      targetFhTuck = lerp(0.72, 0.35, smoothstep01(p));
      targetFhReach = 0.84;
      targetFhPull = smoothstep01(p) * 0.75;
      targetFhGazePitch = 0.16;
      targetFhHeadScan = Number.isFinite(fhInput?.headScan)
        ? fhInput.headScan
        : Math.sin(p * Math.PI * 2) * 0.35;
      targetFhUrgency = 0.35;
    } else if (nextFhMode === FLOOR_HATCH_ANIM_MODES.EXIT_CLIMB_UP_CAUTIOUS) {
      const p = nextFhProgress;
      targetFhBlend = 1;
      targetFhTurn = 1.0;
      targetFhLadderClimb = 1.0;
      targetFhLadderStep = Math.sin(p * Math.PI * 2.5);
      targetFhReach = 0.6 - 0.22 * Math.sin(p * Math.PI * 2.5);
      targetFhPull = 0.45 + 0.22 * Math.sin(p * Math.PI * 2.5);
      targetFhCrouch = lerp(0.46, 0.34, smoothstep01(p));
      targetFhGazePitch = 0.08;
      targetFhHeadScan = Number.isFinite(fhInput?.headScan)
        ? fhInput.headScan
        : Math.sin(p * Math.PI * 1.5) * 0.28;
      targetFhUrgency = 0.3;
    } else if (
      nextFhMode === FLOOR_HATCH_ANIM_MODES.EXIT_CLOSE_STAND_CAUTIOUS
    ) {
      const p = nextFhProgress;
      targetFhBlend = lerp(
        1,
        0,
        smoothstep01(clamp((p - 0.42) / 0.58, 0, 1))
      );
      targetFhTurn = lerp(1.0, 0, smoothstep01(p));
      targetFhReach = lerp(0.65, 0, smoothstep01(p));
      targetFhPull = Math.sin(clamp(p / 0.7, 0, 1) * Math.PI) * 0.45;
      targetFhCrouch = lerp(0.36, 0, smoothstep01(p));
      targetFhTuck = 0;
      targetFhGazePitch = lerp(0.08, 0, smoothstep01(p));
      targetFhStepWave = Math.sin(p * Math.PI) * 0.24;
      targetFhUrgency = 0.15 * (1 - p);
    }

    const fhRate =
      nextFhMode === FLOOR_HATCH_ANIM_MODES.NONE
        ? 16
        : nextFhMode === FLOOR_HATCH_ANIM_MODES.CONCEALED
          ? 22
          : 28;
    const fhAlpha = dt > 0 ? 1 - Math.exp(-fhRate * dt) : 1;
    this._fhMode = nextFhMode;
    this._fhProgress = nextFhProgress;
    this._fhBreathPhase = fhBreathPhase;
    this._fhBlend += (targetFhBlend - this._fhBlend) * fhAlpha;
    this._fhCrouch += (targetFhCrouch - this._fhCrouch) * fhAlpha;
    this._fhReach += (targetFhReach - this._fhReach) * fhAlpha;
    this._fhPull += (targetFhPull - this._fhPull) * fhAlpha;
    this._fhTurn += (targetFhTurn - this._fhTurn) * fhAlpha;
    this._fhLadderClimb +=
      (targetFhLadderClimb - this._fhLadderClimb) * fhAlpha;
    this._fhLadderStep += (targetFhLadderStep - this._fhLadderStep) * fhAlpha;
    this._fhTuck += (targetFhTuck - this._fhTuck) * fhAlpha;
    this._fhStepWave += (targetFhStepWave - this._fhStepWave) * fhAlpha;
    this._fhHeadScan += (targetFhHeadScan - this._fhHeadScan) * fhAlpha;
    this._fhGazePitch += (targetFhGazePitch - this._fhGazePitch) * fhAlpha;
    this._fhUrgency += (targetFhUrgency - this._fhUrgency) * fhAlpha;

    if (nextFhMode === FLOOR_HATCH_ANIM_MODES.NONE && this._fhBlend < 0.002) {
      this._fhBlend = 0;
      this._fhCrouch = 0;
      this._fhReach = 0;
      this._fhPull = 0;
      this._fhTurn = 0;
      this._fhLadderClimb = 0;
      this._fhLadderStep = 0;
      this._fhTuck = 0;
      this._fhStepWave = 0;
      this._fhHeadScan = 0;
      this._fhGazePitch = 0;
      this._fhUrgency = 0;
    }

    const fhBlend = this._fhBlend;
    const fhCrouch = this._fhCrouch;
    const fhReach = this._fhReach;
    const fhPull = this._fhPull;
    const fhTurn = this._fhTurn;
    const fhLadderClimb = this._fhLadderClimb;
    const fhLadderStep = this._fhLadderStep;
    const fhTuck = this._fhTuck;
    const fhHeadScan = this._fhHeadScan;
    const fhGazePitch = this._fhGazePitch;
    const fhUrgency = this._fhUrgency;
    const fhBreath =
      Math.sin(this._fhBreathPhase) *
      (0.011 + 0.009 * fhUrgency) *
      secondaryScale;
    const fhArmWeight = clamp(fhBlend, 0, 1);

    // --- Storage Shelves Hiding Channels ---
    const ssInput = motionState?.storageShelves || null;
    const nextSsMode = ssInput?.mode || STORAGE_SHELVES_ANIM_MODES.NONE;
    const nextSsProgress = Number.isFinite(ssInput?.progress)
      ? clamp(ssInput.progress, 0, 1)
      : 0;
    const ssBreathPhase = Number.isFinite(ssInput?.breathPhase)
      ? ssInput.breathPhase
      : 0;
    const ssApproachMove = Number.isFinite(ssInput?.approachMove)
      ? clamp(ssInput.approachMove, 0, 1)
      : 0;
    const ssStepPhase = Number.isFinite(ssInput?.stepPhase)
      ? ssInput.stepPhase
      : 0;
    const ssStepDrive = Number.isFinite(ssInput?.stepDrive)
      ? clamp(ssInput.stepDrive, 0, 1)
      : 0;

    let targetSsBlend = nextSsMode !== STORAGE_SHELVES_ANIM_MODES.NONE ? 1.0 : 0;
    if (
      (nextSsMode === STORAGE_SHELVES_ANIM_MODES.EXIT_STAND_CAUTIOUS ||
        nextSsMode === STORAGE_SHELVES_ANIM_MODES.EXIT_STAND_FAST) &&
      nextSsProgress > 0.35
    ) {
      targetSsBlend =
        1 - smoothUnitBell(clamp((nextSsProgress - 0.35) / 0.65, 0, 1));
    }

    const targetSsCrouch = Number.isFinite(ssInput?.crouch)
      ? clamp(ssInput.crouch, 0, 1)
      : 0;
    const targetSsReach = Number.isFinite(ssInput?.reach)
      ? clamp(ssInput.reach, 0, 1)
      : 0;
    const targetSsSweep = Number.isFinite(ssInput?.sweep)
      ? clamp(ssInput.sweep, 0, 1)
      : 0;
    const targetSsBrace = Number.isFinite(ssInput?.brace)
      ? clamp(ssInput.brace, 0, 1)
      : 0;
    const targetSsStepIn = Number.isFinite(ssInput?.stepIn)
      ? clamp(ssInput.stepIn, 0, 1)
      : 0;
    const targetSsTuck = Number.isFinite(ssInput?.tuck)
      ? clamp(ssInput.tuck, 0, 1)
      : 0;
    const targetSsSettle = Number.isFinite(ssInput?.settle)
      ? clamp(ssInput.settle, 0, 1)
      : 0;
    const targetSsTarpOpen = Number.isFinite(ssInput?.tarpOpen)
      ? clamp(ssInput.tarpOpen, 0, 1)
      : 0;
    const targetSsShoulderAngle = Number.isFinite(ssInput?.shoulderAngle)
      ? ssInput.shoulderAngle
      : 0;
    const targetSsHeadScan = Number.isFinite(ssInput?.headScan)
      ? ssInput.headScan
      : 0;
    const targetSsGazePitch = Number.isFinite(ssInput?.gazePitch)
      ? ssInput.gazePitch
      : 0;
    const targetSsLookOutYaw = Number.isFinite(ssInput?.lookOutYaw)
      ? ssInput.lookOutYaw
      : 0;
    const targetSsUrgency = ssInput?.urgency === 'fast' ? 1 : 0;

    const isSsTranslating =
      (nextSsMode === STORAGE_SHELVES_ANIM_MODES.ENTER_APPROACH &&
        ssApproachMove > 0.04) ||
      nextSsMode === STORAGE_SHELVES_ANIM_MODES.ENTER_STEP_IN ||
      nextSsMode === STORAGE_SHELVES_ANIM_MODES.EXIT_EMERGE_CAUTIOUS ||
      nextSsMode === STORAGE_SHELVES_ANIM_MODES.EXIT_EMERGE_FAST;
    const targetSsStepWave = isSsTranslating
      ? Math.sin(ssStepPhase) * ssStepDrive
      : 0;

    const ssRate =
      nextSsMode === STORAGE_SHELVES_ANIM_MODES.NONE
        ? 16
        : nextSsMode === STORAGE_SHELVES_ANIM_MODES.CONCEALED
          ? 24
          : 30;
    const ssAlpha = dt > 0 ? 1 - Math.exp(-ssRate * dt) : 1;
    this._ssMode = nextSsMode;
    this._ssProgress = nextSsProgress;
    this._ssBreathPhase = ssBreathPhase;
    this._ssApproachMove = ssApproachMove;
    this._ssStepPhase = ssStepPhase;
    this._ssStepDrive = ssStepDrive;
    this._ssBlend += (targetSsBlend - this._ssBlend) * ssAlpha;
    this._ssCrouch += (targetSsCrouch - this._ssCrouch) * ssAlpha;
    this._ssReach += (targetSsReach - this._ssReach) * ssAlpha;
    this._ssSweep += (targetSsSweep - this._ssSweep) * ssAlpha;
    this._ssBrace += (targetSsBrace - this._ssBrace) * ssAlpha;
    this._ssStepIn += (targetSsStepIn - this._ssStepIn) * ssAlpha;
    this._ssStepWave += (targetSsStepWave - this._ssStepWave) * ssAlpha;
    this._ssTuck += (targetSsTuck - this._ssTuck) * ssAlpha;
    this._ssSettle += (targetSsSettle - this._ssSettle) * ssAlpha;
    this._ssTarpOpen += (targetSsTarpOpen - this._ssTarpOpen) * ssAlpha;
    this._ssShoulderAngle +=
      (targetSsShoulderAngle - this._ssShoulderAngle) * ssAlpha;
    this._ssHeadScan += (targetSsHeadScan - this._ssHeadScan) * ssAlpha;
    this._ssGazePitch += (targetSsGazePitch - this._ssGazePitch) * ssAlpha;
    this._ssLookOutYaw += (targetSsLookOutYaw - this._ssLookOutYaw) * ssAlpha;
    this._ssUrgency += (targetSsUrgency - this._ssUrgency) * ssAlpha;

    if (
      nextSsMode === STORAGE_SHELVES_ANIM_MODES.NONE &&
      this._ssBlend < 0.002
    ) {
      this._ssBlend = 0;
      this._ssCrouch = 0;
      this._ssReach = 0;
      this._ssSweep = 0;
      this._ssBrace = 0;
      this._ssStepIn = 0;
      this._ssStepPhase = 0;
      this._ssStepDrive = 0;
      this._ssStepWave = 0;
      this._ssTuck = 0;
      this._ssSettle = 0;
      this._ssTarpOpen = 0;
      this._ssShoulderAngle = 0;
      this._ssHeadScan = 0;
      this._ssGazePitch = 0;
      this._ssLookOutYaw = 0;
      this._ssApproachMove = 0;
      this._ssUrgency = 0;
    }

    const ssBlend = this._ssBlend;
    const ssCrouch = this._ssCrouch;
    const ssReach = this._ssReach;
    const ssSweep = this._ssSweep;
    const ssBrace = this._ssBrace;
    const ssStepIn = this._ssStepIn;
    const ssStepWave = this._ssStepWave;
    const ssTuck = this._ssTuck;
    const ssShoulderAngle = this._ssShoulderAngle;
    const ssHeadScan = this._ssHeadScan;
    const ssGazePitch = this._ssGazePitch;
    const ssLookOutYaw = this._ssLookOutYaw;
    const ssUrgency = this._ssUrgency;
    const ssBreath =
      Math.sin(this._ssBreathPhase) *
      (0.011 + 0.008 * ssUrgency) *
      secondaryScale;
    const ssArmWeight = clamp(ssBlend, 0, 1);

    // --- Wall Alcove Hiding Channels ---
    const waInput = motionState?.wallAlcove || null;
    const nextWaMode = waInput?.mode || WALL_ALCOVE_ANIM_MODES.NONE;
    const nextWaProgress = Number.isFinite(waInput?.progress)
      ? clamp(waInput.progress, 0, 1)
      : 0;
    const waBreathPhase = Number.isFinite(waInput?.breathPhase)
      ? waInput.breathPhase
      : 0;
    const waApproachMove = Number.isFinite(waInput?.approachMove)
      ? clamp(waInput.approachMove, 0, 1)
      : 0;

    let targetWaBlend = nextWaMode !== WALL_ALCOVE_ANIM_MODES.NONE ? 1.0 : 0;
    if (
      (nextWaMode === WALL_ALCOVE_ANIM_MODES.EXIT_STAND_FAST ||
        nextWaMode === WALL_ALCOVE_ANIM_MODES.EXIT_STAND_CAUTIOUS) &&
      nextWaProgress > 0.35
    ) {
      targetWaBlend =
        1 - smoothUnitBell(clamp((nextWaProgress - 0.35) / 0.65, 0, 1));
    }
    const targetWaCrouch = Number.isFinite(waInput?.crouch)
      ? clamp(waInput.crouch, 0, 1)
      : 0;
    const targetWaTurn = Number.isFinite(waInput?.turn)
      ? clamp(waInput.turn, 0, 1)
      : 0;
    const targetWaSettle = Number.isFinite(waInput?.settle)
      ? clamp(waInput.settle, 0, 1)
      : 0;
    const targetWaHeadScan = Number.isFinite(waInput?.headScan)
      ? waInput.headScan
      : 0;

    const waRate =
      nextWaMode === WALL_ALCOVE_ANIM_MODES.NONE
        ? 16
        : nextWaMode === WALL_ALCOVE_ANIM_MODES.CONCEALED
          ? 22
          : 28;
    const waAlpha = dt > 0 ? 1 - Math.exp(-waRate * dt) : 1;
    this._waMode = nextWaMode;
    this._waProgress = nextWaProgress;
    this._waBreathPhase = waBreathPhase;
    this._waApproachMove = waApproachMove;
    this._waBlend += (targetWaBlend - this._waBlend) * waAlpha;
    this._waCrouch += (targetWaCrouch - this._waCrouch) * waAlpha;
    this._waTurn += (targetWaTurn - this._waTurn) * waAlpha;
    this._waSettle += (targetWaSettle - this._waSettle) * waAlpha;
    this._waHeadScan += (targetWaHeadScan - this._waHeadScan) * waAlpha;

    if (nextWaMode === WALL_ALCOVE_ANIM_MODES.NONE && this._waBlend < 0.002) {
      this._waBlend = 0;
      this._waCrouch = 0;
      this._waTurn = 0;
      this._waSettle = 0;
      this._waHeadScan = 0;
      this._waApproachMove = 0;
    }

    const waBlend = this._waBlend;
    const waCrouch = this._waCrouch;
    const waTurn = this._waTurn;
    const waSettle = this._waSettle;
    const waHeadScan = this._waHeadScan;
    const waBreath = Math.sin(this._waBreathPhase) * 0.011 * secondaryScale;
    const waArmWeight = clamp(waBlend, 0, 1);

    // --- Heavy Industrial Curtains Hiding Channels ---
    const hcInput = motionState?.heavyCurtains || null;
    const nextHcMode = hcInput?.mode || HEAVY_CURTAINS_ANIM_MODES.NONE;
    const nextHcProgress = Number.isFinite(hcInput?.progress)
      ? clamp(hcInput.progress, 0, 1)
      : 0;
    const hcBreathPhase = Number.isFinite(hcInput?.breathPhase)
      ? hcInput.breathPhase
      : 0;
    const hcApproachMove = Number.isFinite(hcInput?.approachMove)
      ? clamp(hcInput.approachMove, 0, 1)
      : 0;

    let targetHcBlend =
      nextHcMode !== HEAVY_CURTAINS_ANIM_MODES.NONE ? 1.0 : 0;
    if (nextHcMode === HEAVY_CURTAINS_ANIM_MODES.EXIT_STAND && nextHcProgress > 0.35) {
      targetHcBlend =
        1 - smoothUnitBell(clamp((nextHcProgress - 0.35) / 0.65, 0, 1));
    }
    const targetHcCrouch = Number.isFinite(hcInput?.crouch)
      ? clamp(hcInput.crouch, 0, 1)
      : 0;
    const targetHcReach = Number.isFinite(hcInput?.reach)
      ? clamp(hcInput.reach, 0, 1)
      : 0;
    const targetHcSweep = Number.isFinite(hcInput?.sweep)
      ? clamp(hcInput.sweep, 0, 1)
      : 0;
    const targetHcTurn = Number.isFinite(hcInput?.turn)
      ? clamp(hcInput.turn, 0, 1)
      : 0;
    const targetHcSettle = Number.isFinite(hcInput?.settle)
      ? clamp(hcInput.settle, 0, 1)
      : 0;
    const targetHcHeadScan = Number.isFinite(hcInput?.headScan)
      ? hcInput.headScan
      : 0;
    const targetHcUrgency = hcInput?.urgency === 'fast' ? 1 : 0;

    const hcRate =
      nextHcMode === HEAVY_CURTAINS_ANIM_MODES.NONE
        ? 16
        : nextHcMode === HEAVY_CURTAINS_ANIM_MODES.CONCEALED
          ? 22
          : 28;
    const hcAlpha = dt > 0 ? 1 - Math.exp(-hcRate * dt) : 1;
    this._hcMode = nextHcMode;
    this._hcProgress = nextHcProgress;
    this._hcBreathPhase = hcBreathPhase;
    this._hcBlend += (targetHcBlend - this._hcBlend) * hcAlpha;
    this._hcCrouch += (targetHcCrouch - this._hcCrouch) * hcAlpha;
    this._hcReach += (targetHcReach - this._hcReach) * hcAlpha;
    this._hcSweep += (targetHcSweep - this._hcSweep) * hcAlpha;
    this._hcTurn += (targetHcTurn - this._hcTurn) * hcAlpha;
    this._hcSettle += (targetHcSettle - this._hcSettle) * hcAlpha;
    this._hcHeadScan += (targetHcHeadScan - this._hcHeadScan) * hcAlpha;
    this._hcUrgency += (targetHcUrgency - this._hcUrgency) * hcAlpha;

    if (
      nextHcMode === HEAVY_CURTAINS_ANIM_MODES.NONE &&
      this._hcBlend < 0.002
    ) {
      this._hcBlend = 0;
      this._hcCrouch = 0;
      this._hcReach = 0;
      this._hcSweep = 0;
      this._hcTurn = 0;
      this._hcSettle = 0;
      this._hcHeadScan = 0;
      this._hcUrgency = 0;
    }

    const hcBlend = this._hcBlend;
    const hcCrouch = this._hcCrouch;
    const hcReach = this._hcReach;
    const hcSweep = this._hcSweep;
    const hcTurn = this._hcTurn;
    const hcSettle = this._hcSettle;
    const hcHeadScan = this._hcHeadScan;
    const hcUrgency = this._hcUrgency;
    const hcBreath =
      Math.sin(this._hcBreathPhase) *
      (0.011 + 0.008 * hcUrgency) *
      secondaryScale;
    const hcArmWeight = clamp(hcBlend, 0, 1);

    const hazardActiveBlend = Math.max(
      rBlend,
      fBlend,
      pBlend,
      srBlend,
      ewBlend,
      fgBlend,
      wcBlend,
      wtBlend,
      smBlend,
      ductBlend
    );

    const hidingActiveBlend = Math.max(
      cbBlend,
      epBlend,
      pcBlend,
      machBlend,
      waBlend,
      hcBlend,
      fhBlend,
      ssBlend
    );
    const activeBlend = Math.max(hazardActiveBlend, hidingActiveBlend);

    // When the entire player mesh is hidden (e.g. hiding during TP handoff),
    // locomotion phase & hiding channel weights above have already advanced so
    // transitions stay continuous; skip all 16 pivot writes.
    if (motionState?.skipAllPivots) {
      return;
    }

    const skipArms = Boolean(motionState?.skipArms);
    const skipHeadAndNeck = Boolean(motionState?.skipHeadAndNeck);

    const isFirstPersonConnectedBody = Boolean(
      motionState?.isFirstPersonConnectedBody !== undefined
        ? motionState.isFirstPersonConnectedBody
        : motionState?.isFirstPersonEmbodied !== undefined
          ? motionState.isFirstPersonEmbodied
          : motionState?.isFirstPerson
    );
    const fpEmbodiedActive = Boolean(
      motionState?.fpEmbodiedActive ||
        motionState?.isFirstPersonEmbodied ||
        motionState?.isFirstPersonConnectedBody
    );
    const isFirstPersonView = Boolean(
      fpEmbodiedActive || motionState?.isFirstPerson
    );
    const fpHazardCalib = clamp(
      (fpEmbodiedActive ? 1 : 0) *
        clamp(hazardActiveBlend * 8, 0, 1) *
        (1 - hidingActiveBlend),
      0,
      1
    );
    const fpHidingCalib = clamp(
      (fpEmbodiedActive ? 1 : 0) *
        clamp(hidingActiveBlend * 8, 0, 1) *
        (motionState?.isHidingTransition ? 1 : 0),
      0,
      1
    );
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

    const fpLookActive = fpEmbodiedActive && activeBlend < 0.999;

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

    let effPelvisShiftX = pelvisShiftX;
    let effPelvisShiftZ = 0;
    let effPelvisX = pelvisX;
    let effPelvisY = pelvisY;
    let effPelvisZ = pelvisZ;

    let effLeftHipX = lerp(leftHipBaseX, crouchLeftHipX, crouchW);
    let effLeftKneeX = lerp(leftKneeBaseX, crouchLeftKneeX, crouchW);
    let effLeftAnkleX = lerp(leftAnkleBaseX, crouchLeftAnkleX, crouchW);
    let effRightHipX = lerp(rightHipBaseX, crouchRightHipX, crouchW);
    let effRightKneeX = lerp(rightKneeBaseX, crouchRightKneeX, crouchW);
    let effRightAnkleX = lerp(rightAnkleBaseX, crouchRightAnkleX, crouchW);

    if (rBlend > 1e-4) {
      const carryLocDamp = 1 - 0.45 * rCarry;
      effPelvisY *= carryLocDamp;

      const crouchHipL = 0.88 * rCrouch;
      const crouchHipR = 0.78 * rCrouch;
      const crouchKneeL = -1.52 * rCrouch;
      const crouchKneeR = -1.38 * rCrouch;
      const crouchPelvisPitch = -0.15 * rCrouch + 0.03 * rCarry;
      const crouchWeightShiftX = -0.024 * rCrouch * (0.6 + 0.4 * rEffort);

      const crouchOverride = clamp(rCrouch * 1.15, 0, 1);
      effPelvisX = lerp(
        effPelvisX,
        crouchPelvisPitch,
        clamp(Math.max(crouchOverride, rCarry * 0.6), 0, 1)
      );
      effPelvisZ = lerp(effPelvisZ, -0.032 * rCrouch, crouchOverride);
      effPelvisShiftX = lerp(effPelvisShiftX, crouchWeightShiftX, crouchOverride);
      effPelvisShiftZ = 0.065 * rCrouch;

      const legCrouchWeight = clamp(rCrouch * (1 - 0.55 * loco * rCarry), 0, 1);
      effLeftHipX = lerp(effLeftHipX, crouchHipL, legCrouchWeight);
      effRightHipX = lerp(effRightHipX, crouchHipR, legCrouchWeight);
      effLeftKneeX = clamp(lerp(effLeftKneeX, crouchKneeL, legCrouchWeight), -1.72, 0);
      effRightKneeX = clamp(lerp(effRightKneeX, crouchKneeR, legCrouchWeight), -1.72, 0);

      const crouchAnkleL = clamp(
        -(effPelvisX + effLeftHipX + effLeftKneeX),
        -0.55,
        0.78
      );
      const crouchAnkleR = clamp(
        -(effPelvisX + effRightHipX + effRightKneeX),
        -0.55,
        0.78
      );
      effLeftAnkleX = lerp(effLeftAnkleX, crouchAnkleL, legCrouchWeight);
      effRightAnkleX = lerp(effRightAnkleX, crouchAnkleR, legCrouchWeight);
    }

    if (fBlend > 1e-4) {
      const staticCrouchWeight = clamp(fCrouch * (1 - 0.52 * loco * fBrace), 0, 1);
      const moveCrouchBias = lerp(0.58, 0.26, fHeightNorm) * fCrouch * loco * fBrace;

      const furnStaticHipL = lerp(0.96, 0.54, fHeightNorm) * fCrouch;
      const furnStaticHipR = lerp(0.88, 0.48, fHeightNorm) * fCrouch;
      const furnStaticKneeL = -lerp(1.62, 0.96, fHeightNorm) * fCrouch;
      const furnStaticKneeR = -lerp(1.5, 0.88, fHeightNorm) * fCrouch;

      const driveSign = clamp(fPushSign * 2.5, -1, 1);
      const driveLeftHip =
        leftHipBaseX * (0.35 + 0.8 * Math.abs(driveSign)) * (driveSign >= 0 ? 1 : -1) +
        moveCrouchBias * 1.18;
      const driveRightHip =
        rightHipBaseX * (0.35 + 0.8 * Math.abs(driveSign)) * (driveSign >= 0 ? 1 : -1) +
        moveCrouchBias * 1.18;
      const driveLeftKnee = clamp(
        leftKneeBaseX * 0.92 - moveCrouchBias * 1.95,
        -1.72,
        -0.18
      );
      const driveRightKnee = clamp(
        rightKneeBaseX * 0.92 - moveCrouchBias * 1.95,
        -1.72,
        -0.18
      );

      const locoLeftHip = lerp(effLeftHipX, driveLeftHip, fBrace * loco);
      const locoRightHip = lerp(effRightHipX, driveRightHip, fBrace * loco);
      const locoLeftKnee = lerp(effLeftKneeX, driveLeftKnee, fBrace * loco);
      const locoRightKnee = lerp(effRightKneeX, driveRightKnee, fBrace * loco);

      effLeftHipX = lerp(locoLeftHip, furnStaticHipL, staticCrouchWeight);
      effRightHipX = lerp(locoRightHip, furnStaticHipR, staticCrouchWeight);
      effLeftKneeX = clamp(
        lerp(locoLeftKnee, furnStaticKneeL, staticCrouchWeight),
        -1.72,
        0
      );
      effRightKneeX = clamp(
        lerp(locoRightKnee, furnStaticKneeR, staticCrouchWeight),
        -1.72,
        0
      );

      const furnPelvisPitch =
        (-0.22 * fCrouch +
          0.06 * fHeightNorm * fCrouch -
          0.05 * Math.max(0, fPushSign) * fBrace +
          0.08 * Math.max(0, -fPushSign) * fBrace) *
        fBlend;
      effPelvisX = lerp(effPelvisX, furnPelvisPitch, clamp(fBlend * 1.1, 0, 1));
      effPelvisY =
        effPelvisY * (1 - 0.35 * fBrace) - 0.06 * fStrafeSign * fBrace;
      effPelvisZ = lerp(
        effPelvisZ,
        pelvisRollWave * 0.042 * loco * fBrace - 0.025 * fStrafeSign * fBrace,
        fBlend
      );
      effPelvisShiftX = lerp(
        effPelvisShiftX,
        strideCos * 0.026 * loco * fBrace + 0.024 * fStrafeSign * fBrace,
        fBlend
      );
      effPelvisShiftZ = lerp(
        effPelvisShiftZ,
        (0.068 - 0.018 * fPushSign) * fCrouch,
        fBlend
      );

      const furnFlatAnkleL = clamp(
        -(effPelvisX + effLeftHipX + effLeftKneeX),
        -0.58,
        0.78
      );
      const furnFlatAnkleR = clamp(
        -(effPelvisX + effRightHipX + effRightKneeX),
        -0.58,
        0.78
      );
      const ankleBlend = clamp(Math.max(staticCrouchWeight, 0.55 * fBlend), 0, 1);
      effLeftAnkleX = lerp(effLeftAnkleX, furnFlatAnkleL, ankleBlend);
      effRightAnkleX = lerp(effRightAnkleX, furnFlatAnkleR, ankleBlend);
    }

    if (pBlend > 1e-4) {
      const carryLocDamp = 1 - 0.45 * pCarry;
      effPelvisY = effPelvisY * carryLocDamp - this._pipesPlaceTurn * 0.42;

      const crouchHipL = 0.88 * pCrouch;
      const crouchHipR = 0.78 * pCrouch;
      const crouchKneeL = -1.52 * pCrouch;
      const crouchKneeR = -1.38 * pCrouch;
      const crouchPelvisPitch = -0.15 * pCrouch + 0.03 * pCarry;
      const crouchWeightShiftX = -0.024 * pCrouch * (0.6 + 0.4 * pEffort);

      const crouchOverride = clamp(pCrouch * 1.15, 0, 1);
      effPelvisX = lerp(
        effPelvisX,
        crouchPelvisPitch,
        clamp(Math.max(crouchOverride, pCarry * 0.6), 0, 1)
      );
      effPelvisZ = lerp(effPelvisZ, -0.032 * pCrouch, crouchOverride);
      effPelvisShiftX = lerp(effPelvisShiftX, crouchWeightShiftX, crouchOverride);
      effPelvisShiftZ = 0.065 * pCrouch;

      const legCrouchWeight = clamp(pCrouch * (1 - 0.55 * loco * pCarry), 0, 1);
      effLeftHipX = lerp(effLeftHipX, crouchHipL, legCrouchWeight);
      effRightHipX = lerp(effRightHipX, crouchHipR, legCrouchWeight);
      effLeftKneeX = clamp(lerp(effLeftKneeX, crouchKneeL, legCrouchWeight), -1.72, 0);
      effRightKneeX = clamp(lerp(effRightKneeX, crouchKneeR, legCrouchWeight), -1.72, 0);

      const crouchAnkleL = clamp(
        -(effPelvisX + effLeftHipX + effLeftKneeX),
        -0.55,
        0.78
      );
      const crouchAnkleR = clamp(
        -(effPelvisX + effRightHipX + effRightKneeX),
        -0.55,
        0.78
      );
      effLeftAnkleX = lerp(effLeftAnkleX, crouchAnkleL, legCrouchWeight);
      effRightAnkleX = lerp(effRightAnkleX, crouchAnkleR, legCrouchWeight);
    }

    if (srBlend > 1e-4) {
      effPelvisY -= 0.04 * srCrouch;
      const crouchHipL = 0.25 * srCrouch;
      const crouchHipR = 0.22 * srCrouch;
      const crouchKneeL = -0.46 * srCrouch;
      const crouchKneeR = -0.4 * srCrouch;
      const crouchPelvisPitch = -0.06 * srCrouch;

      effPelvisX = lerp(effPelvisX, crouchPelvisPitch, srCrouch);
      effPelvisZ = lerp(effPelvisZ, -0.014 * srCrouch, srCrouch);
      effPelvisShiftZ = lerp(effPelvisShiftZ, 0.03 * srCrouch, srCrouch);

      effLeftHipX = lerp(effLeftHipX, crouchHipL, srCrouch);
      effRightHipX = lerp(effRightHipX, crouchHipR, srCrouch);
      effLeftKneeX = clamp(lerp(effLeftKneeX, crouchKneeL, srCrouch), -1.72, 0);
      effRightKneeX = clamp(lerp(effRightKneeX, crouchKneeR, srCrouch), -1.72, 0);

      const crouchAnkleL = clamp(
        -(effPelvisX + effLeftHipX + effLeftKneeX),
        -0.55,
        0.78
      );
      const crouchAnkleR = clamp(
        -(effPelvisX + effRightHipX + effRightKneeX),
        -0.55,
        0.78
      );
      effLeftAnkleX = lerp(effLeftAnkleX, crouchAnkleL, srCrouch);
      effRightAnkleX = lerp(effRightAnkleX, crouchAnkleR, srCrouch);
    }

    if (ewBlend > 1e-4) {
      effPelvisY = lerp(effPelvisY, -0.055 * ewReach - 0.04 * ewPull, ewBlend);
      const ewHipL = 0.38 * ewCrouch + 0.06 * ewPull;
      const ewHipR = 0.32 * ewCrouch + 0.08 * ewPull;
      const ewKneeL = -0.72 * ewCrouch - 0.12 * ewPull;
      const ewKneeR = -0.64 * ewCrouch - 0.14 * ewPull;
      const ewPelvisPitch = -0.075 * ewCrouch - 0.03 * ewPull;
      const ewWeightShiftX = 0.018 * ewReach + 0.014 * ewPull * ewEffort;

      const stanceW = clamp(Math.max(ewCrouch * 1.1, ewBlend * 0.75), 0, 1);
      effPelvisX = lerp(effPelvisX, ewPelvisPitch, stanceW);
      effPelvisZ = lerp(effPelvisZ, 0.018 * ewReach + 0.016 * ewPull, stanceW);
      effPelvisShiftX = lerp(effPelvisShiftX, ewWeightShiftX, stanceW);
      effPelvisShiftZ = lerp(effPelvisShiftZ, 0.034 * ewCrouch + 0.015 * ewPull, stanceW);

      effLeftHipX = lerp(effLeftHipX, ewHipL, stanceW);
      effRightHipX = lerp(effRightHipX, ewHipR, stanceW);
      effLeftKneeX = clamp(lerp(effLeftKneeX, ewKneeL, stanceW), -1.72, 0);
      effRightKneeX = clamp(lerp(effRightKneeX, ewKneeR, stanceW), -1.72, 0);

      const ewAnkleL = clamp(-(effPelvisX + effLeftHipX + effLeftKneeX), -0.55, 0.78);
      const ewAnkleR = clamp(-(effPelvisX + effRightHipX + effRightKneeX), -0.55, 0.78);
      effLeftAnkleX = lerp(effLeftAnkleX, ewAnkleL, stanceW);
      effRightAnkleX = lerp(effRightAnkleX, ewAnkleR, stanceW);
    }

    // --- Collapsing Floor Grate Grounded Asymmetric Crouch/Kneel Working Stance ---
    if (fgBlend > 1e-4) {
      const stanceW = clamp(Math.max(fgCrouch * 1.15, fgBlend * 0.85), 0, 1);
      const fgHipL =
        1.24 * fgCrouch + 0.06 * fgSeat + 0.04 * Math.max(0, fgBoltWave) * fgBolt;
      const fgHipR =
        1.12 * fgCrouch + 0.05 * fgSeat + 0.04 * Math.max(0, -fgBoltWave) * fgBolt;
      const fgKneeL = -1.7 * fgCrouch - 0.04 * fgSeat;
      const fgKneeR = -1.62 * fgCrouch - 0.04 * fgSeat;
      const fgPelvisPitch = -0.32 * fgCrouch - 0.05 * fgSeat - 0.03 * fgEffort;
      const fgWeightShiftX = 0.025 * fgBoltWave * fgBolt;

      effPelvisX = lerp(effPelvisX, fgPelvisPitch, stanceW);
      effPelvisY = lerp(effPelvisY, 0.04 * fgCrouch + 0.038 * fgBoltWave * fgBolt, stanceW);
      effPelvisZ = lerp(
        effPelvisZ,
        -0.018 * fgCrouch + 0.022 * fgBoltWave * fgBolt,
        stanceW
      );
      effPelvisShiftX = lerp(effPelvisShiftX, fgWeightShiftX, stanceW);
      effPelvisShiftZ = lerp(effPelvisShiftZ, -0.065 * fgCrouch - 0.035 * fgSeat, stanceW);

      effLeftHipX = lerp(effLeftHipX, fgHipL, stanceW);
      effRightHipX = lerp(effRightHipX, fgHipR, stanceW);
      effLeftKneeX = clamp(lerp(effLeftKneeX, fgKneeL, stanceW), -1.72, 0);
      effRightKneeX = clamp(lerp(effRightKneeX, fgKneeR, stanceW), -1.72, 0);

      const fgAnkleL = clamp(-(effPelvisX + effLeftHipX + effLeftKneeX), -0.55, 0.78);
      const fgAnkleR = clamp(-(effPelvisX + effRightHipX + effRightKneeX), -0.55, 0.78);
      effLeftAnkleX = lerp(effLeftAnkleX, fgAnkleL, stanceW);
      effRightAnkleX = lerp(effRightAnkleX, fgAnkleR, stanceW);
    }

    // --- Fallen Wall Masonry Grounded Athletic Lifting Stance & Weight Transfer ---
    if (wcBlend > 1e-4) {
      const stanceW = clamp(Math.max(wcCrouch * 1.15, wcBlend * 0.85), 0, 1);
      const wcHipL = 1.06 * wcCrouch + 0.08 * wcCarryTurn;
      const wcHipR = 0.92 * wcCrouch - 0.08 * wcCarryTurn;
      const wcKneeL = -1.62 * wcCrouch - 0.04 * wcLift;
      const wcKneeR = -1.48 * wcCrouch - 0.04 * wcLift;
      const wcPelvisPitch = -0.24 * wcCrouch + 0.08 * wcLift - 0.04 * wcEffort;
      const wcWeightShiftX = 0.045 * wcCarryTurn + 0.02 * wcSweepWave;

      effPelvisX = lerp(effPelvisX, wcPelvisPitch, stanceW);
      effPelvisY = lerp(effPelvisY, 0.24 * wcCarryTurn, stanceW);
      effPelvisZ = lerp(effPelvisZ, -0.025 * wcCrouch + 0.04 * wcCarryTurn, stanceW);
      effPelvisShiftX = lerp(effPelvisShiftX, wcWeightShiftX, stanceW);
      effPelvisShiftZ = lerp(effPelvisShiftZ, -0.05 * wcCrouch + 0.03 * wcLift, stanceW);

      effLeftHipX = lerp(effLeftHipX, wcHipL, stanceW);
      effRightHipX = lerp(effRightHipX, wcHipR, stanceW);
      effLeftKneeX = clamp(lerp(effLeftKneeX, wcKneeL, stanceW), -1.72, 0);
      effRightKneeX = clamp(lerp(effRightKneeX, wcKneeR, stanceW), -1.72, 0);

      const wcAnkleL = clamp(-(effPelvisX + effLeftHipX + effLeftKneeX), -0.55, 0.78);
      const wcAnkleR = clamp(-(effPelvisX + effRightHipX + effRightKneeX), -0.55, 0.78);
      effLeftAnkleX = lerp(effLeftAnkleX, wcAnkleL, stanceW);
      effRightAnkleX = lerp(effRightAnkleX, wcAnkleR, stanceW);
    }

    // --- Fallen Water Tank Bracing Athletic Stance & Lateral Weight Drive ---
    if (wtBlend > 1e-4) {
      const stanceW = clamp(Math.max(wtCrouch * 1.15, wtBlend * 0.88), 0, 1);
      const wtHipL = 0.98 * wtCrouch + 0.14 * wtHeave + 0.08 * wtShiftTurn;
      const wtHipR = 0.78 * wtCrouch - 0.1 * wtHeave - 0.08 * wtShiftTurn;
      const wtKneeL = -1.48 * wtCrouch - 0.12 * wtHeave;
      const wtKneeR = -1.28 * wtCrouch + 0.06 * wtHeave;
      const wtPelvisPitch = -0.22 * wtCrouch - 0.1 * wtHeave - 0.04 * wtEffort;
      const wtWeightShiftX = 0.055 * wtShiftTurn + 0.024 * wtSweepWave;

      effPelvisX = lerp(effPelvisX, wtPelvisPitch, stanceW);
      effPelvisY = lerp(effPelvisY, 0.22 * wtShiftTurn, stanceW);
      effPelvisZ = lerp(effPelvisZ, -0.025 * wtCrouch + 0.05 * wtShiftTurn, stanceW);
      effPelvisShiftX = lerp(effPelvisShiftX, wtWeightShiftX, stanceW);
      effPelvisShiftZ = lerp(effPelvisShiftZ, -0.06 * wtCrouch + 0.06 * wtHeave, stanceW);

      effLeftHipX = lerp(effLeftHipX, wtHipL, stanceW);
      effRightHipX = lerp(effRightHipX, wtHipR, stanceW);
      effLeftKneeX = clamp(lerp(effLeftKneeX, wtKneeL, stanceW), -1.72, 0);
      effRightKneeX = clamp(lerp(effRightKneeX, wtKneeR, stanceW), -1.72, 0);

      const wtAnkleL = clamp(-(effPelvisX + effLeftHipX + effLeftKneeX), -0.55, 0.78);
      const wtAnkleR = clamp(-(effPelvisX + effRightHipX + effRightKneeX), -0.55, 0.78);
      effLeftAnkleX = lerp(effLeftAnkleX, wtAnkleL, stanceW);
      effRightAnkleX = lerp(effRightAnkleX, wtAnkleR, stanceW);
    }

    // --- Fallen Suspended Machinery Low Skid-Brace Stance & Weight Transfer ---
    if (smBlend > 1e-4) {
      const stanceW = clamp(Math.max(smCrouch * 1.15, smBlend * 0.88), 0, 1);
      const smHipL = 1.16 * smCrouch + 0.14 * smHeave + 0.1 * smShiftTurn;
      const smHipR = 0.94 * smCrouch - 0.1 * smHeave - 0.1 * smShiftTurn;
      const smKneeL = -1.68 * smCrouch - 0.08 * smHeave;
      const smKneeR = -1.48 * smCrouch + 0.06 * smHeave;
      const smPelvisPitch = -0.3 * smCrouch - 0.1 * smHeave - 0.04 * smEffort;
      const smWeightShiftX = 0.068 * smShiftTurn + 0.025 * smSweepWave;

      effPelvisX = lerp(effPelvisX, smPelvisPitch, stanceW);
      effPelvisY = lerp(effPelvisY, 0.24 * smShiftTurn, stanceW);
      effPelvisZ = lerp(effPelvisZ, -0.028 * smCrouch + 0.055 * smShiftTurn, stanceW);
      effPelvisShiftX = lerp(effPelvisShiftX, smWeightShiftX, stanceW);
      effPelvisShiftZ = lerp(effPelvisShiftZ, -0.14 * smCrouch - 0.08 * smHeave, stanceW);

      effLeftHipX = lerp(effLeftHipX, smHipL, stanceW);
      effRightHipX = lerp(effRightHipX, smHipR, stanceW);
      effLeftKneeX = clamp(lerp(effLeftKneeX, smKneeL, stanceW), -1.78, 0);
      effRightKneeX = clamp(lerp(effRightKneeX, smKneeR, stanceW), -1.78, 0);

      const smAnkleL = clamp(-(effPelvisX + effLeftHipX + effLeftKneeX), -0.58, 0.82);
      const smAnkleR = clamp(-(effPelvisX + effRightHipX + effRightKneeX), -0.58, 0.82);
      effLeftAnkleX = lerp(effLeftAnkleX, smAnkleL, stanceW);
      effRightAnkleX = lerp(effRightAnkleX, smAnkleR, stanceW);
    }

    // --- Fallen Ventilation Duct Deep Staggered Athletic Brace & Leg Drive ---
    if (ductBlend > 1e-4) {
      const stanceW = clamp(Math.max(ductCrouch * 1.15, ductBlend * 0.9), 0, 1);
      const leadIsLeft = ductTurnSign >= 0;
      const leadHipTarget =
        1.44 * ductCrouch + 0.12 * ductHeave + 0.1 * ductShiftTurn * ductTurnSign;
      const trailHipTarget =
        1.2 * ductCrouch - 0.08 * ductHeave - 0.1 * ductShiftTurn * ductTurnSign;
      const leadKneeTarget = -1.94 * ductCrouch - 0.06 * ductHeave;
      const trailKneeTarget = -1.72 * ductCrouch + 0.06 * ductHeave;
      const ductHipL = leadIsLeft ? leadHipTarget : trailHipTarget;
      const ductHipR = leadIsLeft ? trailHipTarget : leadHipTarget;
      const ductKneeL = leadIsLeft ? leadKneeTarget : trailKneeTarget;
      const ductKneeR = leadIsLeft ? trailKneeTarget : leadKneeTarget;
      const ductPelvisPitch = -0.4 * ductCrouch - 0.12 * ductHeave - 0.04 * ductEffort;
      const ductWeightShiftX = 0.068 * ductShiftTurn + 0.024 * ductSweepWave;

      effPelvisX = lerp(effPelvisX, ductPelvisPitch, stanceW);
      effPelvisY = lerp(effPelvisY, 0.24 * ductShiftTurn, stanceW);
      effPelvisZ = lerp(effPelvisZ, -0.024 * ductCrouch + 0.048 * ductShiftTurn, stanceW);
      effPelvisShiftX = lerp(effPelvisShiftX, ductWeightShiftX, stanceW);
      effPelvisShiftZ = lerp(effPelvisShiftZ, -0.17 * ductCrouch - 0.08 * ductHeave, stanceW);

      effLeftHipX = lerp(effLeftHipX, ductHipL, stanceW);
      effRightHipX = lerp(effRightHipX, ductHipR, stanceW);
      effLeftKneeX = clamp(lerp(effLeftKneeX, ductKneeL, stanceW), -2.05, 0);
      effRightKneeX = clamp(lerp(effRightKneeX, ductKneeR, stanceW), -2.05, 0);

      const ductAnkleL = clamp(-(effPelvisX + effLeftHipX + effLeftKneeX), -0.68, 0.94);
      const ductAnkleR = clamp(-(effPelvisX + effRightHipX + effRightKneeX), -0.68, 0.94);
      effLeftAnkleX = lerp(effLeftAnkleX, ductAnkleL, stanceW);
      effRightAnkleX = lerp(effRightAnkleX, ductAnkleR, stanceW);
    }

    if (cbBlend > 1e-4) {
      const stanceW = clamp(cbBlend, 0, 1);
      const stepStride = cbStepWave * 0.46;
      const cbHipL = 1.04 * cbCrouch + stepStride;
      const cbHipR = 0.92 * cbCrouch - stepStride;
      const cbKneeL = -1.78 * cbCrouch - Math.max(0, stepStride) * 0.72;
      const cbKneeR = -1.66 * cbCrouch - Math.max(0, -stepStride) * 0.72;
      const cbPelvisPitch = -0.22 * cbCrouch;
      const cbPelvisShiftZ = -0.02 * cbCrouch;

      effPelvisX = lerp(effPelvisX, cbPelvisPitch, stanceW);
      effPelvisY = lerp(effPelvisY, 0.06 * cbTuck, stanceW);
      effPelvisZ = lerp(effPelvisZ, -0.02 * cbCrouch + cbBreath * 0.18, stanceW);
      effPelvisShiftX = lerp(effPelvisShiftX, 0, stanceW);
      effPelvisShiftZ = lerp(effPelvisShiftZ, cbPelvisShiftZ, stanceW);

      effLeftHipX = lerp(effLeftHipX, cbHipL, stanceW);
      effRightHipX = lerp(effRightHipX, cbHipR, stanceW);
      effLeftKneeX = clamp(lerp(effLeftKneeX, cbKneeL, stanceW), -1.98, 0);
      effRightKneeX = clamp(lerp(effRightKneeX, cbKneeR, stanceW), -1.98, 0);

      const cbAnkleL = clamp(-(effPelvisX + effLeftHipX + effLeftKneeX), -0.58, 0.88);
      const cbAnkleR = clamp(-(effPelvisX + effRightHipX + effRightKneeX), -0.58, 0.88);
      effLeftAnkleX = lerp(effLeftAnkleX, cbAnkleL, stanceW);
      effRightAnkleX = lerp(effRightAnkleX, cbAnkleR, stanceW);
    }

    if (epBlend > 1e-4) {
      const stanceW = clamp(epBlend, 0, 1);
      const stepStride = epStepWave * 0.44;
      const epHipL =
        1.54 * epCrouch +
        0.52 * epLegLift +
        0.34 * epMantle +
        0.22 * epLandImpact +
        stepStride;
      const epHipR =
        1.46 * epCrouch +
        0.28 * epLegLift -
        0.16 * epMantle +
        0.18 * epLandImpact -
        stepStride;
      const epKneeL =
        -2.62 * epCrouch -
        0.65 * epLegLift -
        0.28 * epMantle -
        0.38 * epLandImpact -
        Math.max(0, stepStride) * 0.7;
      const epKneeR =
        -2.54 * epCrouch -
        0.48 * epLegLift +
        0.12 * epMantle -
        0.34 * epLandImpact -
        Math.max(0, -stepStride) * 0.7;
      const epPelvisPitch =
        -0.18 * epCrouch - 0.14 * epMantle + 0.08 * epPullUp * (1 - epMantle);
      const epPelvisShiftZ = -0.05 * epCrouch - 0.04 * epMantle;

      effPelvisX = lerp(effPelvisX, epPelvisPitch, stanceW);
      effPelvisY = lerp(effPelvisY, 0.08 * epMantle, stanceW);
      effPelvisZ = lerp(
        effPelvisZ,
        -0.02 * epCrouch + 0.05 * epMantle + epBreath * 0.16,
        stanceW
      );
      effPelvisShiftX = lerp(effPelvisShiftX, -0.02 * epMantle, stanceW);
      effPelvisShiftZ = lerp(effPelvisShiftZ, epPelvisShiftZ, stanceW);

      effLeftHipX = lerp(effLeftHipX, epHipL, stanceW);
      effRightHipX = lerp(effRightHipX, epHipR, stanceW);
      effLeftKneeX = clamp(lerp(effLeftKneeX, epKneeL, stanceW), -2.68, 0);
      effRightKneeX = clamp(lerp(effRightKneeX, epKneeR, stanceW), -2.68, 0);

      const flatAnkleL = clamp(-(effPelvisX + effLeftHipX + effLeftKneeX), -0.58, 1.32);
      const flatAnkleR = clamp(-(effPelvisX + effRightHipX + effRightKneeX), -0.58, 1.32);
      const suspendedAnkleL = -0.28;
      const suspendedAnkleR = -0.34;
      const epAnkleL = lerp(flatAnkleL, suspendedAnkleL, clamp(epLegLift * 0.85, 0, 1));
      const epAnkleR = lerp(flatAnkleR, suspendedAnkleR, clamp(epLegLift * 0.85, 0, 1));
      effLeftAnkleX = lerp(effLeftAnkleX, epAnkleL, stanceW);
      effRightAnkleX = lerp(effRightAnkleX, epAnkleR, stanceW);
    }

    if (pcBlend > 1e-4) {
      const stanceW = clamp(pcBlend, 0, 1);
      const crawlCycle = Math.sin(pcCrawlPhase) * pcCrawlDrive;
      const stepStride = pcStepWave * 0.24 + crawlCycle * 0.16;
      const pcHipL = 1.52 * pcCrouch + 0.08 * pcCrawlDrive + stepStride;
      const pcHipR = 1.44 * pcCrouch + 0.08 * pcCrawlDrive - stepStride;
      const pcKneeL =
        -2.56 * pcCrouch - 0.04 * pcCrawlDrive - Math.max(0, stepStride) * 0.35;
      const pcKneeR =
        -2.48 * pcCrouch - 0.04 * pcCrawlDrive - Math.max(0, -stepStride) * 0.35;
      const pcPelvisPitch =
        -0.16 * pcCrouch - 0.06 * pcCrawlDrive - 0.04 * pcReach * (1 - pcCrawlDrive);
      const pcPelvisShiftZ =
        0.03 * pcCrouch - 0.02 * pcReach + 0.015 * Math.abs(crawlCycle);

      effPelvisX = lerp(effPelvisX, pcPelvisPitch, stanceW);
      effPelvisY = lerp(effPelvisY, 0.08 * crawlCycle, stanceW);
      effPelvisZ = lerp(
        effPelvisZ,
        -0.025 * pcCrawlDrive + pcBreath * 0.14,
        stanceW
      );
      effPelvisShiftX = lerp(effPelvisShiftX, 0.015 * crawlCycle, stanceW);
      effPelvisShiftZ = lerp(effPelvisShiftZ, pcPelvisShiftZ, stanceW);

      effLeftHipX = lerp(effLeftHipX, pcHipL, stanceW);
      effRightHipX = lerp(effRightHipX, pcHipR, stanceW);
      effLeftKneeX = clamp(lerp(effLeftKneeX, pcKneeL, stanceW), -2.68, 0);
      effRightKneeX = clamp(lerp(effRightKneeX, pcKneeR, stanceW), -2.68, 0);

      const pcAnkleL = clamp(-(effPelvisX + effLeftHipX + effLeftKneeX), -0.58, 1.32);
      const pcAnkleR = clamp(-(effPelvisX + effRightHipX + effRightKneeX), -0.58, 1.32);
      effLeftAnkleX = lerp(effLeftAnkleX, pcAnkleL, stanceW);
      effRightAnkleX = lerp(effRightAnkleX, pcAnkleR, stanceW);
    }

    if (ssBlend > 1e-4) {
      const stanceW = clamp(ssBlend, 0, 1);
      const tuckK = clamp(ssTuck, 0, 1);
      const stepStride = ssStepWave * 0.28;
      const ssHipL = lerp(1.22, 1.16, tuckK) * ssCrouch + stepStride;
      const ssHipR = lerp(1.18, 1.12, tuckK) * ssCrouch - stepStride;
      const ssKneeL =
        lerp(-2.2, -2.32, tuckK) * ssCrouch - Math.max(0, stepStride) * 0.5;
      const ssKneeR =
        lerp(-2.14, -2.26, tuckK) * ssCrouch - Math.max(0, -stepStride) * 0.5;
      const ssPelvisPitch = lerp(-0.16, -0.14, tuckK) * ssCrouch;
      const ssPelvisShiftZ = 0.03 * ssCrouch + 0.035 * tuckK;

      effPelvisX = lerp(effPelvisX, ssPelvisPitch, stanceW);
      effPelvisY = lerp(effPelvisY, 0.04 * ssShoulderAngle, stanceW);
      effPelvisZ = lerp(effPelvisZ, -0.012 * ssCrouch + ssBreath * 0.14, stanceW);
      effPelvisShiftX = lerp(effPelvisShiftX, 0, stanceW);
      effPelvisShiftZ = lerp(effPelvisShiftZ, ssPelvisShiftZ, stanceW);

      effLeftHipX = lerp(effLeftHipX, ssHipL, stanceW);
      effRightHipX = lerp(effRightHipX, ssHipR, stanceW);
      effLeftKneeX = clamp(lerp(effLeftKneeX, ssKneeL, stanceW), -2.56, 0);
      effRightKneeX = clamp(lerp(effRightKneeX, ssKneeR, stanceW), -2.56, 0);

      const ssAnkleL = clamp(-(effPelvisX + effLeftHipX + effLeftKneeX), -0.58, 1.28);
      const ssAnkleR = clamp(-(effPelvisX + effRightHipX + effRightKneeX), -0.58, 1.28);
      effLeftAnkleX = lerp(effLeftAnkleX, ssAnkleL, stanceW);
      effRightAnkleX = lerp(effRightAnkleX, ssAnkleR, stanceW);
    }

    if (machBlend > 1e-4) {
      const stanceW = clamp(machBlend, 0, 1);
      const stepStride = machStepWave * 0.36;
      const tuckK = machTuck * 0.85;
      const machHipL = lerp(1.36, 1.24, tuckK) * machCrouch + stepStride;
      const machHipR = lerp(1.28, 1.12, tuckK) * machCrouch - stepStride;
      const machKneeL =
        lerp(-2.3, -2.26, tuckK) * machCrouch - Math.max(0, stepStride) * 0.55;
      const machKneeR =
        lerp(-2.2, -2.12, tuckK) * machCrouch - Math.max(0, -stepStride) * 0.55;
      const machPelvisPitch = lerp(-0.22, -0.18, tuckK) * machCrouch;
      const machPelvisShiftZ = 0.025 * machCrouch;

      effPelvisX = lerp(effPelvisX, machPelvisPitch, stanceW);
      effPelvisY = lerp(effPelvisY, 0.04 * machTuck, stanceW);
      effPelvisZ = lerp(
        effPelvisZ,
        -0.015 * machCrouch + machBreath * 0.16,
        stanceW
      );
      effPelvisShiftX = lerp(effPelvisShiftX, 0, stanceW);
      effPelvisShiftZ = lerp(effPelvisShiftZ, machPelvisShiftZ, stanceW);

      effLeftHipX = lerp(effLeftHipX, machHipL, stanceW);
      effRightHipX = lerp(effRightHipX, machHipR, stanceW);
      effLeftKneeX = clamp(lerp(effLeftKneeX, machKneeL, stanceW), -2.52, 0);
      effRightKneeX = clamp(lerp(effRightKneeX, machKneeR, stanceW), -2.52, 0);

      const machAnkleL = clamp(-(effPelvisX + effLeftHipX + effLeftKneeX), -0.58, 1.24);
      const machAnkleR = clamp(-(effPelvisX + effRightHipX + effRightKneeX), -0.58, 1.24);
      effLeftAnkleX = lerp(effLeftAnkleX, machAnkleL, stanceW);
      effRightAnkleX = lerp(effRightAnkleX, machAnkleR, stanceW);
    }

    if (fhBlend > 1e-4) {
      const stanceW = clamp(fhBlend, 0, 1);
      const ladderStepL = Math.max(0, fhLadderStep) * 0.56 * fhLadderClimb;
      const ladderStepR = Math.max(0, -fhLadderStep) * 0.56 * fhLadderClimb;
      const stepStride = this._fhStepWave * 0.34 * (1 - fhLadderClimb);
      const tuckK = clamp(fhTuck, 0, 1);
      const fhHipL = lerp(1.38, 1.56, tuckK) * fhCrouch + ladderStepL + stepStride;
      const fhHipR = lerp(1.34, 1.5, tuckK) * fhCrouch + ladderStepR - stepStride;
      const fhKneeL =
        lerp(-2.36, -2.62, tuckK) * fhCrouch -
        ladderStepL * 0.85 -
        Math.max(0, stepStride) * 0.5;
      const fhKneeR =
        lerp(-2.3, -2.56, tuckK) * fhCrouch -
        ladderStepR * 0.85 -
        Math.max(0, -stepStride) * 0.5;
      const fhPelvisPitch = lerp(-0.22, -0.18, tuckK) * fhCrouch;

      effPelvisX = lerp(effPelvisX, fhPelvisPitch, stanceW);
      effPelvisY = lerp(
        effPelvisY,
        0.08 * Math.sin(fhTurn * Math.PI) + 0.05 * fhLadderStep * fhLadderClimb,
        stanceW
      );
      effPelvisZ = lerp(
        effPelvisZ,
        -0.015 * fhCrouch + 0.03 * fhLadderStep * fhLadderClimb + fhBreath * 0.16,
        stanceW
      );
      effPelvisShiftX = lerp(
        effPelvisShiftX,
        0.012 * fhLadderStep * fhLadderClimb,
        stanceW
      );
      effPelvisShiftZ = lerp(
        effPelvisShiftZ,
        0.03 * fhCrouch + 0.02 * tuckK,
        stanceW
      );

      effLeftHipX = lerp(effLeftHipX, fhHipL, stanceW);
      effRightHipX = lerp(effRightHipX, fhHipR, stanceW);
      effLeftKneeX = clamp(lerp(effLeftKneeX, fhKneeL, stanceW), -2.68, 0);
      effRightKneeX = clamp(lerp(effRightKneeX, fhKneeR, stanceW), -2.68, 0);

      const fhAnkleL = clamp(-(effPelvisX + effLeftHipX + effLeftKneeX), -0.58, 1.32);
      const fhAnkleR = clamp(-(effPelvisX + effRightHipX + effRightKneeX), -0.58, 1.32);
      effLeftAnkleX = lerp(effLeftAnkleX, fhAnkleL, stanceW);
      effRightAnkleX = lerp(effRightAnkleX, fhAnkleR, stanceW);
    }

    if (waBlend > 1e-4) {
      const stanceW = clamp(waBlend, 0, 1);
      const stepStride =
        Math.sin(nextWaProgress * Math.PI * 2) * waApproachMove * 0.24;
      const waHipL = 0.62 * waCrouch + stepStride;
      const waHipR = 0.56 * waCrouch - stepStride;
      const waKneeL = -1.04 * waCrouch - Math.max(0, stepStride) * 0.45;
      const waKneeR = -0.96 * waCrouch - Math.max(0, -stepStride) * 0.45;
      const waPelvisPitch = -0.06 * waCrouch;
      const waPelvisShiftZ = 0.02 * waSettle;

      effPelvisX = lerp(effPelvisX, waPelvisPitch, stanceW);
      effPelvisY = lerp(effPelvisY, 0.05 * Math.sin(waTurn * Math.PI), stanceW);
      effPelvisZ = lerp(effPelvisZ, waBreath * 0.14, stanceW);
      effPelvisShiftX = lerp(effPelvisShiftX, 0, stanceW);
      effPelvisShiftZ = lerp(effPelvisShiftZ, waPelvisShiftZ, stanceW);

      effLeftHipX = lerp(effLeftHipX, waHipL, stanceW);
      effRightHipX = lerp(effRightHipX, waHipR, stanceW);
      effLeftKneeX = clamp(lerp(effLeftKneeX, waKneeL, stanceW), -1.8, 0);
      effRightKneeX = clamp(lerp(effRightKneeX, waKneeR, stanceW), -1.8, 0);

      const waAnkleL = clamp(-(effPelvisX + effLeftHipX + effLeftKneeX), -0.52, 0.96);
      const waAnkleR = clamp(-(effPelvisX + effRightHipX + effRightKneeX), -0.52, 0.96);
      effLeftAnkleX = lerp(effLeftAnkleX, waAnkleL, stanceW);
      effRightAnkleX = lerp(effRightAnkleX, waAnkleR, stanceW);
    }

    if (hcBlend > 1e-4) {
      const stanceW = clamp(hcBlend, 0, 1);
      const stepStride =
        Math.sin(nextHcProgress * Math.PI * 2) * hcApproachMove * 0.26;
      const hcHipL = 0.48 * hcCrouch + 0.08 * hcReach + stepStride;
      const hcHipR = 0.44 * hcCrouch + 0.06 * hcReach - stepStride;
      const hcKneeL =
        -0.84 * hcCrouch - 0.1 * hcReach - Math.max(0, stepStride) * 0.45;
      const hcKneeR =
        -0.78 * hcCrouch - 0.08 * hcReach - Math.max(0, -stepStride) * 0.45;
      const hcPelvisPitch = -0.05 * hcCrouch - 0.04 * hcReach * (1 - hcSettle);
      const hcPelvisShiftZ = -0.02 * hcReach * (1 - hcSettle) + 0.02 * hcSettle;

      effPelvisX = lerp(effPelvisX, hcPelvisPitch, stanceW);
      effPelvisY = lerp(effPelvisY, 0.05 * Math.sin(hcTurn * Math.PI), stanceW);
      effPelvisZ = lerp(effPelvisZ, hcBreath * 0.14, stanceW);
      effPelvisShiftX = lerp(effPelvisShiftX, 0, stanceW);
      effPelvisShiftZ = lerp(effPelvisShiftZ, hcPelvisShiftZ, stanceW);

      effLeftHipX = lerp(effLeftHipX, hcHipL, stanceW);
      effRightHipX = lerp(effRightHipX, hcHipR, stanceW);
      effLeftKneeX = clamp(lerp(effLeftKneeX, hcKneeL, stanceW), -1.8, 0);
      effRightKneeX = clamp(lerp(effRightKneeX, hcKneeR, stanceW), -1.8, 0);

      const hcAnkleL = clamp(-(effPelvisX + effLeftHipX + effLeftKneeX), -0.52, 0.96);
      const hcAnkleR = clamp(-(effPelvisX + effRightHipX + effRightKneeX), -0.52, 0.96);
      effLeftAnkleX = lerp(effLeftAnkleX, hcAnkleL, stanceW);
      effRightAnkleX = lerp(effRightAnkleX, hcAnkleR, stanceW);
    }

    if (fpHazardCalib > 1e-4) {
      const hazardCrouch = Math.max(
        rCrouch,
        fCrouch,
        pCrouch,
        srCrouch,
        ewCrouch,
        fgCrouch,
        wcCrouch,
        wtCrouch,
        smCrouch,
        ductCrouch
      );
      if (effPelvisShiftZ < 0) {
        const fpCounterbalanceZ = 0.045 * hazardCrouch;
        effPelvisShiftZ = lerp(effPelvisShiftZ, fpCounterbalanceZ, fpHazardCalib);
      }
      if (effPelvisX < 0) {
        const calPelvisX = Math.max(-0.14, effPelvisX * 0.55);
        effPelvisX = lerp(effPelvisX, calPelvisX, fpHazardCalib);
      }
      if (hazardCrouch > 1e-4) {
        const ankleSyncW = clamp(fpHazardCalib * hazardCrouch, 0, 1);
        const calAnkleL = clamp(
          -(effPelvisX + effLeftHipX + effLeftKneeX),
          -0.68,
          0.94
        );
        const calAnkleR = clamp(
          -(effPelvisX + effRightHipX + effRightKneeX),
          -0.68,
          0.94
        );
        effLeftAnkleX = lerp(effLeftAnkleX, calAnkleL, ankleSyncW);
        effRightAnkleX = lerp(effRightAnkleX, calAnkleR, ankleSyncW);
      }
    }

    // --- Grounding & Pelvis Height ---
    const leftBootMinY = computeBootMinRelY(
      effPelvisX,
      effPelvisZ,
      effLeftHipX,
      effLeftKneeX,
      effLeftAnkleX,
      -1
    );
    const rightBootMinY = computeBootMinRelY(
      effPelvisX,
      effPelvisZ,
      effRightHipX,
      effRightKneeX,
      effRightAnkleX,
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
      secondaryScale *
      (1 - activeBlend);

    if (pelvis) {
      if (pelvis.position) {
        pelvis.position.x = effPelvisShiftX;
        pelvis.position.y = groundedPelvisY + sprintFlightLift;
        pelvis.position.z = effPelvisShiftZ;
      }
      pelvis.rotation.x = effPelvisX;
      pelvis.rotation.y = effPelvisY;
      pelvis.rotation.z = effPelvisZ;
    }

    const activeCrouch = Math.max(
      crouchW,
      rCrouch,
      fCrouch,
      pCrouch,
      srCrouch,
      ewCrouch,
      fgCrouch,
      wcCrouch,
      wtCrouch,
      smCrouch,
      ductCrouch,
      cbCrouch,
      epCrouch,
      pcCrouch,
      machCrouch,
      waCrouch,
      hcCrouch,
      ssCrouch
    );
    const hipTurnout =
      lerp(0.036, 0.02, sprintRatio) * gaitScale + 0.055 * activeCrouch;
    const ankleTurnout =
      lerp(0.038, 0.022, sprintRatio) * gaitScale + 0.04 * activeCrouch;

    if (leftHip) {
      leftHip.rotation.x = effLeftHipX;
      leftHip.rotation.y = hipTurnout + idleShift * 0.012 * idleWeight;
      leftHip.rotation.z = 0;
      if (leftHip.position) {
        leftHip.position.y = this._restLeftLegY;
      }
    }
    if (leftKnee) {
      leftKnee.rotation.x = effLeftKneeX;
    }
    if (leftAnkle) {
      leftAnkle.rotation.x = effLeftAnkleX;
      leftAnkle.rotation.y = ankleTurnout;
      leftAnkle.rotation.z = 0;
    }

    if (rightHip) {
      rightHip.rotation.x = effRightHipX;
      rightHip.rotation.y = -hipTurnout - idleShift * 0.012 * idleWeight;
      rightHip.rotation.z = 0;
      if (rightHip.position) {
        rightHip.position.y = this._restRightLegY;
      }
    }
    if (rightKnee) {
      rightKnee.rotation.x = effRightKneeX;
    }
    if (rightAnkle) {
      rightAnkle.rotation.x = effRightAnkleX;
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
      tpDrawBlend *= 1 - activeBlend;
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

      // --- P05 Procedural Hazard Handling Arm Layers ---
      if (hazardActiveBlend > 1e-4) {
        // 1) Ceiling Rubble
        const gripWidthFactor = clamp((this._rubbleGripWidth - 0.22) / 0.22, 0, 1);
        const carryWalkLoadBob = doubleBounce * 0.028 * loco * rCarry;
        const carryIdleBreath = idleBreathChest * 0.014 * idleWeight * rCarry;
        const reachVsCarryDenom = rReach + rCarry;
        const reachRatio = reachVsCarryDenom > 1e-4 ? rReach / reachVsCarryDenom : 0;

        const rubbleShoulderX =
          lerp(0.46 + carryWalkLoadBob + carryIdleBreath, 0.94 + 0.06 * rEffort, reachRatio) +
          lerp(0.52, 0.24, reachRatio) * fpHazardCalib;
        const rubbleShoulderAbduct =
          lerp(0.14 + gripWidthFactor * 0.14, 0.2 + gripWidthFactor * 0.18, reachRatio) +
          this._rubbleReleaseOpen;
        const rubbleShoulderYaw = lerp(0.14, 0.18, reachRatio);
        const rubbleElbowX =
          lerp(1.24 - carryWalkLoadBob * 0.6, 0.44 + 0.08 * rEffort, reachRatio) +
          lerp(-0.44, 0.14, reachRatio) * fpHazardCalib;
        const rubbleElbowYaw = lerp(
          0.24 - gripWidthFactor * 0.08,
          0.16 - gripWidthFactor * 0.05,
          reachRatio
        );
        const rubbleWristX = lerp(0.18, -0.22, reachRatio);
        const rubbleWristY = lerp(
          -0.08,
          0.48 * (1 - reachRatio) - 0.08 * reachRatio,
          fpHazardCalib
        );
        const rubbleWristZ = lerp(0.32, 0.26, reachRatio);

        // 2) Rotten Furniture
        const furnStepPulse = doubleBounce * 0.036 * loco * fBrace;
        const furnBreathPulse = idleBreathChest * 0.012 * idleWeight * fBrace;
        const furnShoulderX =
          lerp(1.24, 1.34, fHeightNorm) +
          0.06 * fPushSign * fBrace +
          0.04 * fEffort +
          furnStepPulse +
          furnBreathPulse +
          (isFirstPersonView ? lerp(0.06, 0.18, fpHazardCalib) * fBlend : 0);
        const furnShoulderAbduct =
          0.11 + 0.03 * fBrace + this._furnitureReleaseOpen;
        const furnShoulderYaw = 0.08 + 0.04 * fBrace;
        const furnElbowX =
          lerp(0.28, 0.44, fBrace) -
          0.07 * Math.max(0, fPushSign) * fBrace +
          0.09 * Math.max(0, -fPushSign) * fBrace +
          furnStepPulse * 0.7 +
          (isFirstPersonView ? 0.14 * fpHazardCalib * fBlend : 0);
        const furnElbowYaw = 0.14;
        const furnWristX = -0.4 - 0.08 * fBrace;
        const furnWristZ = 0.12;

        // 3) Falling Pipes & Fixtures
        const pipeWidthFactor = clamp((this._pipesGripWidth - 0.3) / 0.35, 0, 1);
        const pipeCarryBob = doubleBounce * 0.026 * loco * pCarry;
        const pipeCarryBreath = idleBreathChest * 0.012 * idleWeight * pCarry;
        const pipeReachVsCarry = pReach + pCarry;
        const pipeReachRatio = pipeReachVsCarry > 1e-4 ? pReach / pipeReachVsCarry : 0;

        const pipesShoulderX =
          lerp(0.48 + pipeCarryBob + pipeCarryBreath, 0.94 + 0.06 * pEffort, pipeReachRatio) +
          (isFirstPersonView
            ? lerp(0.14, 0.48, fpHazardCalib) * pCarry + 0.24 * fpHazardCalib * pReach
            : 0);
        const pipesShoulderAbduct =
          lerp(0.16 + pipeWidthFactor * 0.16, 0.22 + pipeWidthFactor * 0.18, pipeReachRatio) +
          this._pipesReleaseOpen;
        const pipesShoulderYaw = lerp(0.12, 0.16, pipeReachRatio);
        const pipesElbowX =
          lerp(1.18 - pipeCarryBob * 0.5, 0.42 + 0.06 * pEffort, pipeReachRatio) +
          lerp(-0.34, 0.14, pipeReachRatio) * fpHazardCalib;
        const pipesElbowYaw = lerp(
          0.22 - pipeWidthFactor * 0.06,
          0.15 - pipeWidthFactor * 0.04,
          pipeReachRatio
        );
        const pipesWristX = lerp(0.15, -0.24, pipeReachRatio);
        const pipesWristY = lerp(
          -0.08,
          0.44 * (1 - pipeReachRatio) - 0.08 * pipeReachRatio,
          fpHazardCalib
        );
        const pipesWristZ = lerp(0.28, 0.22, pipeReachRatio);

        // 4) Steam Pipe Burst Tape Repair
        const srWrapCos = Math.cos(srWrapPhase);
        const srWrapSin = Math.sin(srWrapPhase);
        const srWrapEnv = clamp(
          srReach * (1 - srTension * 0.65) * (1 - srSmooth * 0.75),
          0,
          1
        );
        const srSmoothRub = Math.sin(srWrapPhase * 1.5) * 0.14 * srSmooth;
        const srLatSweep = Math.sin(srWrapPhase * 0.5) * 0.08 * srWrapEnv;

        const srLeftShoulderX = lerp(
          0.36,
          1.62 + 0.05 * srEffort + 0.03 * srSmooth,
          srReach
        );
        const srLeftShoulderYaw = lerp(0.06, 0.19, srReach);
        const srLeftShoulderAbduct = lerp(0.08, 0.13, srReach);
        const srLeftElbowX = lerp(
          0.28,
          0.56 + 0.04 * srEffort + 0.04 * srSmooth,
          srReach
        );
        const srLeftElbowYaw = 0.15;
        const srLeftWristX = lerp(0.0, -0.18 - 0.05 * srSmooth, srReach);
        const srLeftWristZ = 0.14;

        const srRightBaseShoulderX = lerp(0.36, 1.6, srReach);
        const srRightShoulderX =
          srRightBaseShoulderX +
          (0.22 * srWrapSin - 0.26 * srWrapCos) * srWrapEnv -
          0.16 * srTension +
          0.06 * srSmooth +
          0.03 * srEffort +
          (isFirstPersonView ? 0.04 : 0);
        const srRightShoulderYaw =
          lerp(0.06, 0.17, srReach) + srLatSweep + 0.09 * srSmoothRub;
        const srRightShoulderAbduct =
          lerp(0.08, 0.14, srReach) + 0.07 * srWrapCos * srWrapEnv + 0.06 * srTension;
        const srRightElbowX =
          lerp(0.28, 0.58, srReach) +
          0.44 * srWrapCos * srWrapEnv +
          0.24 * srTension +
          0.08 * srSmooth;
        const srRightElbowYaw =
          0.16 + 0.1 * srWrapSin * srWrapEnv + 0.08 * srSmoothRub;
        const srRightWristX =
          lerp(0.0, -0.16, srReach) +
          0.26 * srWrapSin * srWrapEnv -
          0.14 * srTension -
          0.12 * srSmooth +
          srSmoothRub * 0.5;
        const srRightWristZ =
          -0.14 - 0.18 * srWrapCos * srWrapEnv - 0.1 * srSmooth;

        // 5) Exposed Electrical Wiring Isolation Breaker
        const ewPullMidArc = Math.sin(clamp(ewPull, 0, 1) * Math.PI);
        const ewLeftShoulderX =
          lerp(0.28, 0.96, ewReach) +
          0.08 * ewEffort -
          0.06 * ewPull +
          (isFirstPersonView ? 0.12 * ewBlend : 0);
        const ewLeftShoulderYaw = lerp(0.04, 0.16, ewReach) + 0.04 * ewEffort;
        const ewLeftShoulderAbduct =
          lerp(0.08, 0.18, ewReach) + 0.05 * ewRelease;
        const ewLeftElbowX = lerp(0.26, 0.88, ewReach) + 0.1 * ewEffort;
        const ewLeftElbowYaw = 0.18;
        const ewLeftWristX = lerp(0.0, -0.14, ewReach) - 0.04 * ewEffort;
        const ewLeftWristZ = 0.16;

        const ewRightShoulderX =
          lerp(0.32, 1.56, ewReach) -
          0.56 * ewPull +
          0.06 * ewGrip -
          0.04 * ewRelease +
          (isFirstPersonView ? 0.08 * ewBlend : 0);
        const ewRightShoulderYaw =
          lerp(0.05, 0.15, ewReach) - 0.05 * ewPull + 0.04 * ewRelease;
        const ewRightShoulderAbduct =
          lerp(0.08, 0.12, ewReach) + 0.06 * ewPullMidArc + 0.08 * ewRelease;
        const ewRightElbowX =
          lerp(0.26, 0.56, ewReach) +
          0.34 * ewPullMidArc +
          0.08 * ewEffort -
          0.1 * ewRelease;
        const ewRightElbowYaw = 0.15 + 0.08 * ewGrip - 0.06 * ewPull;
        const ewRightWristX =
          lerp(0.0, -0.22, ewReach) +
          0.42 * ewPull -
          0.08 * ewGrip +
          0.06 * ewRelease;
        const ewRightWristZ = -0.18 - 0.12 * ewGrip + 0.08 * ewPull;

        // 6) Collapsing Floor Grate (Trench-Cover Lower & Perimeter Bolting)
        const fgLeftBoltPress = Math.max(0, fgBoltWave) * fgBolt;
        const fgRightBoltPress = Math.max(0, -fgBoltWave) * fgBolt;
        const fgSeatArc = Math.sin(clamp(fgSeat, 0, 1) * Math.PI);
        const fgFpLiftPitch = isFirstPersonView ? 0.24 * fgBlend : 0;

        const fgLeftShoulderX =
          lerp(0.3, 1.18, fgReach) +
          0.08 * fgSeatArc +
          0.1 * fgSeat +
          0.1 * fgLeftBoltPress -
          0.1 * fgRelease +
          fgFpLiftPitch;
        const fgLeftShoulderYaw =
          lerp(0.03, 0.1, fgReach) - 0.04 * fgSeat + 0.08 * fgLeftBoltPress;
        const fgLeftShoulderAbduct =
          lerp(0.08, 0.16, fgReach) + 0.04 * fgSeatArc + 0.04 * fgRelease;
        const fgLeftElbowX =
          lerp(0.22, 0.24, fgReach) -
          0.12 * fgSeat +
          0.06 * fgSeatArc -
          0.1 * fgLeftBoltPress +
          0.18 * fgRelease +
          (isFirstPersonView ? lerp(0.38, 0.36, fpHazardCalib) * fgBlend : 0);
        const fgLeftElbowYaw = 0.14 + 0.05 * fgSeat;
        const fgLeftWristX =
          lerp(0.0, -0.26, fgReach) -
          0.16 * fgSeat -
          0.22 * fgLeftBoltPress +
          0.14 * fgRelease;
        const fgLeftWristZ = 0.16 + 0.06 * fgLeftBoltPress;

        const fgRightShoulderX =
          lerp(0.3, 1.18, fgReach) +
          0.08 * fgSeatArc +
          0.1 * fgSeat +
          0.1 * fgRightBoltPress -
          0.1 * fgRelease +
          fgFpLiftPitch;
        const fgRightShoulderYaw =
          lerp(0.03, 0.1, fgReach) - 0.04 * fgSeat + 0.08 * fgRightBoltPress;
        const fgRightShoulderAbduct =
          lerp(0.08, 0.16, fgReach) + 0.04 * fgSeatArc + 0.04 * fgRelease;
        const fgRightElbowX =
          lerp(0.22, 0.24, fgReach) -
          0.12 * fgSeat +
          0.06 * fgSeatArc -
          0.1 * fgRightBoltPress +
          0.18 * fgRelease +
          (isFirstPersonView ? lerp(0.38, 0.36, fpHazardCalib) * fgBlend : 0);
        const fgRightElbowYaw = 0.14 + 0.05 * fgSeat;
        const fgRightWristX =
          lerp(0.0, -0.26, fgReach) -
          0.16 * fgSeat -
          0.22 * fgRightBoltPress +
          0.14 * fgRelease;
        const fgRightWristZ = -0.16 - 0.06 * fgRightBoltPress;

        // 7) Fallen Wall Masonry Two-Handed Grip, Heavy Lift, Wall-Margin Stow & Sweep
        const wcFpLiftPitch = isFirstPersonView
          ? lerp(0.16, 0.26, fpHazardCalib) * wcBlend
          : 0;
        const wcLeftShoulderX =
          lerp(0.32, 1.06, wcReach) -
          0.34 * wcLift +
          0.06 * wcEffort +
          0.16 * Math.max(0, wcSweepWave) -
          0.14 * wcRelease +
          wcFpLiftPitch;
        const wcLeftShoulderYaw =
          lerp(0.04, 0.16, wcReach) + 0.14 * wcCarryTurn + 0.18 * wcSweepWave;
        const wcLeftShoulderAbduct =
          lerp(0.08, 0.24, wcReach) - 0.05 * wcGrip + 0.06 * wcRelease;
        const wcLeftElbowX =
          lerp(0.24, 0.42, wcReach) +
          0.74 * wcLift +
          0.12 * wcGrip -
          0.14 * wcRelease +
          (isFirstPersonView ? lerp(0.26, 0.34, fpHazardCalib) * wcBlend : 0);
        const wcLeftElbowYaw = 0.18 + 0.08 * wcGrip;
        const wcLeftWristX =
          lerp(0, -0.24, wcReach) +
          0.34 * wcLift -
          0.12 * wcGrip +
          0.14 * wcRelease;
        const wcLeftWristZ = 0.24 + 0.08 * wcGrip;

        const wcRightShoulderX =
          lerp(0.32, 1.06, wcReach) -
          0.34 * wcLift +
          0.06 * wcEffort +
          0.16 * Math.max(0, -wcSweepWave) -
          0.14 * wcRelease +
          wcFpLiftPitch;
        const wcRightShoulderYaw =
          lerp(0.04, 0.16, wcReach) - 0.14 * wcCarryTurn - 0.18 * wcSweepWave;
        const wcRightShoulderAbduct =
          lerp(0.08, 0.24, wcReach) - 0.05 * wcGrip + 0.06 * wcRelease;
        const wcRightElbowX =
          lerp(0.24, 0.42, wcReach) +
          0.74 * wcLift +
          0.12 * wcGrip -
          0.14 * wcRelease +
          (isFirstPersonView ? lerp(0.26, 0.34, fpHazardCalib) * wcBlend : 0);
        const wcRightElbowYaw = 0.18 + 0.08 * wcGrip;
        const wcRightWristX =
          lerp(0, -0.24, wcReach) +
          0.34 * wcLift -
          0.12 * wcGrip +
          0.14 * wcRelease;
        const wcRightWristZ = -0.24 - 0.08 * wcGrip;

        // 8) Fallen Water Tank Two-Handed Bracing, Heave & Bracket Sweep
        const wtFpLiftPitch = isFirstPersonView ? 0.14 * wtBlend : 0;
        const wtLeftShoulderX =
          lerp(0.36, 1.18, wtReach) +
          0.16 * wtHeave +
          0.06 * wtEffort +
          0.16 * Math.max(0, wtSweepWave) -
          0.16 * wtRelease +
          wtFpLiftPitch;
        const wtLeftShoulderYaw =
          lerp(0.05, 0.18, wtReach) + 0.16 * wtShiftTurn + 0.2 * wtSweepWave;
        const wtLeftShoulderAbduct =
          lerp(0.1, 0.28, wtReach) - 0.06 * wtGrip + 0.06 * wtRelease;
        const wtLeftElbowX =
          lerp(0.28, 0.72, wtReach) -
          0.42 * wtHeave +
          0.14 * wtGrip -
          0.16 * wtRelease +
          (isFirstPersonView ? lerp(0.24, 0.22, fpHazardCalib) * wtBlend : 0);
        const wtLeftElbowYaw = 0.22 + 0.08 * wtGrip;
        const wtLeftWristX =
          lerp(0, -0.36, wtReach) -
          0.18 * wtHeave -
          0.1 * wtGrip +
          0.16 * wtRelease;
        const wtLeftWristZ = 0.28 + 0.08 * wtGrip;

        const wtRightShoulderX =
          lerp(0.36, 1.18, wtReach) +
          0.16 * wtHeave +
          0.06 * wtEffort +
          0.16 * Math.max(0, -wtSweepWave) -
          0.16 * wtRelease +
          wtFpLiftPitch;
        const wtRightShoulderYaw =
          lerp(0.05, 0.18, wtReach) - 0.16 * wtShiftTurn - 0.2 * wtSweepWave;
        const wtRightShoulderAbduct =
          lerp(0.1, 0.28, wtReach) - 0.06 * wtGrip + 0.06 * wtRelease;
        const wtRightElbowX =
          lerp(0.28, 0.72, wtReach) -
          0.42 * wtHeave +
          0.14 * wtGrip -
          0.16 * wtRelease +
          (isFirstPersonView ? lerp(0.24, 0.22, fpHazardCalib) * wtBlend : 0);
        const wtRightElbowYaw = 0.22 + 0.08 * wtGrip;
        const wtRightWristX =
          lerp(0, -0.36, wtReach) -
          0.18 * wtHeave -
          0.1 * wtGrip +
          0.16 * wtRelease;
        const wtRightWristZ = -0.28 - 0.08 * wtGrip;

        // 9) Fallen Suspended Machinery Low Skid-Rail / Cast-Iron Rib Grip
        const smFpLiftPitch = isFirstPersonView ? 0.22 * smBlend : 0;
        const smLeftShoulderX =
          lerp(0.36, 1.12, smReach) +
          0.08 * smHeave +
          0.05 * smEffort +
          0.14 * Math.max(0, smSweepWave) -
          0.16 * smRelease +
          smFpLiftPitch;
        const smLeftShoulderYaw =
          lerp(0.05, 0.14, smReach) + 0.14 * smShiftTurn + 0.18 * smSweepWave;
        const smLeftShoulderAbduct =
          lerp(0.12, 0.24, smReach) - 0.07 * smGrip + 0.06 * smRelease;
        const smLeftElbowX =
          lerp(0.28, 0.44, smReach) -
          0.2 * smHeave +
          0.08 * smGrip -
          0.14 * smRelease +
          (isFirstPersonView ? 0.22 * smBlend : 0);
        const smLeftElbowYaw = 0.18 + 0.06 * smGrip;
        const smLeftWristX =
          lerp(0, -0.26, smReach) -
          0.1 * smHeave -
          0.08 * smGrip +
          0.14 * smRelease;
        const smLeftWristZ = 0.32 + 0.1 * smGrip;

        const smRightShoulderX =
          lerp(0.34, 1.06, smReach) +
          0.08 * smHeave +
          0.05 * smEffort +
          0.14 * Math.max(0, -smSweepWave) -
          0.16 * smRelease +
          smFpLiftPitch;
        const smRightShoulderYaw =
          lerp(0.05, 0.13, smReach) - 0.14 * smShiftTurn - 0.18 * smSweepWave;
        const smRightShoulderAbduct =
          lerp(0.12, 0.22, smReach) - 0.07 * smGrip + 0.06 * smRelease;
        const smRightElbowX =
          lerp(0.26, 0.4, smReach) -
          0.18 * smHeave +
          0.08 * smGrip -
          0.14 * smRelease +
          (isFirstPersonView ? 0.2 * smBlend : 0);
        const smRightElbowYaw = 0.16 + 0.06 * smGrip;
        const smRightWristX =
          lerp(0, -0.24, smReach) -
          0.1 * smHeave -
          0.08 * smGrip +
          0.14 * smRelease;
        const smRightWristZ = -0.32 - 0.1 * smGrip;

        // 10) Fallen Ventilation Duct Staggered Sheet-Metal Flange Contact
        const ductFpLiftPitch = isFirstPersonView
          ? lerp(-0.04, -0.22, fpHazardCalib) * ductBlend
          : 0;
        const ductLeadLeft = ductTurnSign >= 0 ? 1 : -1;
        const ductLeadRight = -ductLeadLeft;
        const ductTorsoComp =
          1.24 * ductCrouch + 0.16 * ductHeave + 0.08 * ductEffort;
        const ductLeftShoulderX =
          lerp(0.4, ductTorsoComp + 0.3, ductReach) +
          0.06 * ductLeadLeft * ductGrip -
          0.04 * Math.max(0, ductSweepWave) -
          0.24 * ductRelease +
          ductFpLiftPitch;
        const ductLeftShoulderYaw =
          lerp(0.06, 0.14, ductReach) +
          0.1 * ductShiftTurn +
          0.16 * ductSweepWave;
        const ductLeftShoulderAbduct =
          lerp(0.14, 0.22, ductReach) - 0.05 * ductGrip + 0.05 * ductRelease;
        const ductLeftElbowX =
          lerp(0.24, 0.38, ductReach) -
          0.05 * ductLeadLeft * ductGrip -
          0.16 * ductHeave +
          0.05 * ductGrip -
          0.12 * ductRelease +
          (isFirstPersonView
            ? lerp(0.06, 0.22, fpHazardCalib) * ductBlend
            : 0);
        const ductLeftElbowYaw = 0.18 + 0.06 * ductGrip;
        const ductLeftWristX =
          lerp(0, -0.44, ductReach) -
          0.12 * ductHeave -
          0.08 * ductGrip +
          0.16 * ductRelease;
        const ductLeftWristZ = 0.26 + 0.1 * ductGrip;

        const ductRightShoulderX =
          lerp(0.4, ductTorsoComp + 0.3, ductReach) +
          0.06 * ductLeadRight * ductGrip -
          0.04 * Math.max(0, -ductSweepWave) -
          0.24 * ductRelease +
          ductFpLiftPitch;
        const ductRightShoulderYaw =
          lerp(0.06, 0.14, ductReach) -
          0.1 * ductShiftTurn -
          0.16 * ductSweepWave;
        const ductRightShoulderAbduct =
          lerp(0.14, 0.22, ductReach) - 0.05 * ductGrip + 0.05 * ductRelease;
        const ductRightElbowX =
          lerp(0.24, 0.38, ductReach) -
          0.05 * ductLeadRight * ductGrip -
          0.16 * ductHeave +
          0.05 * ductGrip -
          0.12 * ductRelease +
          (isFirstPersonView
            ? lerp(0.06, 0.22, fpHazardCalib) * ductBlend
            : 0);
        const ductRightElbowYaw = 0.18 + 0.06 * ductGrip;
        const ductRightWristX =
          lerp(0, -0.44, ductReach) -
          0.12 * ductHeave -
          0.08 * ductGrip +
          0.16 * ductRelease;
        const ductRightWristZ = -0.26 - 0.1 * ductGrip;

        // Blend P05 + P06 Left Arm
        lShoulderX = lerp(lShoulderX, rubbleShoulderX + 0.015 * rEffort, rArmWeight);
        lShoulderY = lerp(lShoulderY, -rubbleShoulderYaw, rArmWeight);
        lShoulderZ = lerp(lShoulderZ, -rubbleShoulderAbduct, rArmWeight);
        lShoulderX = lerp(lShoulderX, furnShoulderX - 0.03 * fStrafeSign, fArmWeight);
        lShoulderY = lerp(lShoulderY, -furnShoulderYaw - 0.05 * fStrafeSign, fArmWeight);
        lShoulderZ = lerp(lShoulderZ, -furnShoulderAbduct, fArmWeight);
        lShoulderX = lerp(lShoulderX, pipesShoulderX + 0.015 * pEffort, pArmWeight);
        lShoulderY = lerp(lShoulderY, -pipesShoulderYaw, pArmWeight);
        lShoulderZ = lerp(lShoulderZ, -pipesShoulderAbduct, pArmWeight);
        lShoulderX = lerp(lShoulderX, srLeftShoulderX, srArmWeight);
        lShoulderY = lerp(lShoulderY, -srLeftShoulderYaw, srArmWeight);
        lShoulderZ = lerp(lShoulderZ, -srLeftShoulderAbduct, srArmWeight);
        lShoulderX = lerp(lShoulderX, ewLeftShoulderX, ewArmWeight);
        lShoulderY = lerp(lShoulderY, -ewLeftShoulderYaw, ewArmWeight);
        lShoulderZ = lerp(lShoulderZ, -ewLeftShoulderAbduct, ewArmWeight);
        lShoulderX = lerp(lShoulderX, fgLeftShoulderX, fgArmWeight);
        lShoulderY = lerp(lShoulderY, -fgLeftShoulderYaw, fgArmWeight);
        lShoulderZ = lerp(lShoulderZ, -fgLeftShoulderAbduct, fgArmWeight);
        lShoulderX = lerp(lShoulderX, wcLeftShoulderX, wcArmWeight);
        lShoulderY = lerp(lShoulderY, -wcLeftShoulderYaw, wcArmWeight);
        lShoulderZ = lerp(lShoulderZ, -wcLeftShoulderAbduct, wcArmWeight);
        lShoulderX = lerp(lShoulderX, wtLeftShoulderX, wtArmWeight);
        lShoulderY = lerp(lShoulderY, -wtLeftShoulderYaw, wtArmWeight);
        lShoulderZ = lerp(lShoulderZ, -wtLeftShoulderAbduct, wtArmWeight);
        lShoulderX = lerp(lShoulderX, smLeftShoulderX, smArmWeight);
        lShoulderY = lerp(lShoulderY, -smLeftShoulderYaw, smArmWeight);
        lShoulderZ = lerp(lShoulderZ, -smLeftShoulderAbduct, smArmWeight);
        lShoulderX = lerp(lShoulderX, ductLeftShoulderX, ductArmWeight);
        lShoulderY = lerp(lShoulderY, -ductLeftShoulderYaw, ductArmWeight);
        lShoulderZ = lerp(lShoulderZ, -ductLeftShoulderAbduct, ductArmWeight);

        lElbowX = lerp(lElbowX, rubbleElbowX, rArmWeight);
        lElbowY = lerp(lElbowY, -rubbleElbowYaw, rArmWeight);
        lElbowX = lerp(lElbowX, furnElbowX, fArmWeight);
        lElbowY = lerp(lElbowY, -furnElbowYaw, fArmWeight);
        lElbowX = lerp(lElbowX, pipesElbowX, pArmWeight);
        lElbowY = lerp(lElbowY, -pipesElbowYaw, pArmWeight);
        lElbowX = lerp(lElbowX, srLeftElbowX, srArmWeight);
        lElbowY = lerp(lElbowY, -srLeftElbowYaw, srArmWeight);
        lElbowX = lerp(lElbowX, ewLeftElbowX, ewArmWeight);
        lElbowY = lerp(lElbowY, -ewLeftElbowYaw, ewArmWeight);
        lElbowX = lerp(lElbowX, fgLeftElbowX, fgArmWeight);
        lElbowY = lerp(lElbowY, -fgLeftElbowYaw, fgArmWeight);
        lElbowX = lerp(lElbowX, wcLeftElbowX, wcArmWeight);
        lElbowY = lerp(lElbowY, -wcLeftElbowYaw, wcArmWeight);
        lElbowX = lerp(lElbowX, wtLeftElbowX, wtArmWeight);
        lElbowY = lerp(lElbowY, -wtLeftElbowYaw, wtArmWeight);
        lElbowX = lerp(lElbowX, smLeftElbowX, smArmWeight);
        lElbowY = lerp(lElbowY, -smLeftElbowYaw, smArmWeight);
        lElbowX = lerp(lElbowX, ductLeftElbowX, ductArmWeight);
        lElbowY = lerp(lElbowY, -ductLeftElbowYaw, ductArmWeight);

        lWristX = lerp(lWristX, rubbleWristX, rArmWeight);
        lWristY = lerp(lWristY, rubbleWristY, rArmWeight);
        lWristZ = lerp(lWristZ, rubbleWristZ, rArmWeight);
        lWristX = lerp(lWristX, furnWristX, fArmWeight);
        lWristY = lerp(lWristY, -0.06, fArmWeight);
        lWristZ = lerp(lWristZ, furnWristZ, fArmWeight);
        lWristX = lerp(lWristX, pipesWristX, pArmWeight);
        lWristY = lerp(lWristY, pipesWristY, pArmWeight);
        lWristZ = lerp(lWristZ, pipesWristZ, pArmWeight);
        lWristX = lerp(lWristX, srLeftWristX, srArmWeight);
        lWristY = lerp(lWristY, -0.06, srArmWeight);
        lWristZ = lerp(lWristZ, srLeftWristZ, srArmWeight);
        lWristX = lerp(lWristX, ewLeftWristX, ewArmWeight);
        lWristY = lerp(lWristY, -0.06, ewArmWeight);
        lWristZ = lerp(lWristZ, ewLeftWristZ, ewArmWeight);
        lWristX = lerp(lWristX, fgLeftWristX, fgArmWeight);
        lWristY = lerp(lWristY, -0.06 * fgSeat - 0.05 * fgLeftBoltPress, fgArmWeight);
        lWristZ = lerp(lWristZ, fgLeftWristZ, fgArmWeight);
        lWristX = lerp(lWristX, wcLeftWristX, wcArmWeight);
        lWristY = lerp(lWristY, -0.08 * wcGrip, wcArmWeight);
        lWristZ = lerp(lWristZ, wcLeftWristZ, wcArmWeight);
        lWristX = lerp(lWristX, wtLeftWristX, wtArmWeight);
        lWristY = lerp(lWristY, -0.08 * wtGrip, wtArmWeight);
        lWristZ = lerp(lWristZ, wtLeftWristZ, wtArmWeight);
        lWristX = lerp(lWristX, smLeftWristX, smArmWeight);
        lWristY = lerp(lWristY, -0.1 * smGrip, smArmWeight);
        lWristZ = lerp(lWristZ, smLeftWristZ, smArmWeight);
        lWristX = lerp(lWristX, ductLeftWristX, ductArmWeight);
        lWristY = lerp(lWristY, -0.1 * ductGrip, ductArmWeight);
        lWristZ = lerp(lWristZ, ductLeftWristZ, ductArmWeight);

        // Blend P05 + P06 Right Arm
        rShoulderX = lerp(rShoulderX, rubbleShoulderX - 0.012 * rEffort, rArmWeight);
        rShoulderY = lerp(rShoulderY, rubbleShoulderYaw, rArmWeight);
        rShoulderZ = lerp(rShoulderZ, rubbleShoulderAbduct, rArmWeight);
        rShoulderX = lerp(rShoulderX, furnShoulderX + 0.03 * fStrafeSign, fArmWeight);
        rShoulderY = lerp(rShoulderY, furnShoulderYaw - 0.05 * fStrafeSign, fArmWeight);
        rShoulderZ = lerp(rShoulderZ, furnShoulderAbduct, fArmWeight);
        rShoulderX = lerp(rShoulderX, pipesShoulderX - 0.012 * pEffort, pArmWeight);
        rShoulderY = lerp(rShoulderY, pipesShoulderYaw, pArmWeight);
        rShoulderZ = lerp(rShoulderZ, pipesShoulderAbduct, pArmWeight);
        rShoulderX = lerp(rShoulderX, srRightShoulderX, srArmWeight);
        rShoulderY = lerp(rShoulderY, srRightShoulderYaw, srArmWeight);
        rShoulderZ = lerp(rShoulderZ, srRightShoulderAbduct, srArmWeight);
        rShoulderX = lerp(rShoulderX, ewRightShoulderX, ewArmWeight);
        rShoulderY = lerp(rShoulderY, ewRightShoulderYaw, ewArmWeight);
        rShoulderZ = lerp(rShoulderZ, ewRightShoulderAbduct, ewArmWeight);
        rShoulderX = lerp(rShoulderX, fgRightShoulderX, fgArmWeight);
        rShoulderY = lerp(rShoulderY, fgRightShoulderYaw, fgArmWeight);
        rShoulderZ = lerp(rShoulderZ, fgRightShoulderAbduct, fgArmWeight);
        rShoulderX = lerp(rShoulderX, wcRightShoulderX, wcArmWeight);
        rShoulderY = lerp(rShoulderY, wcRightShoulderYaw, wcArmWeight);
        rShoulderZ = lerp(rShoulderZ, wcRightShoulderAbduct, wcArmWeight);
        rShoulderX = lerp(rShoulderX, wtRightShoulderX, wtArmWeight);
        rShoulderY = lerp(rShoulderY, wtRightShoulderYaw, wtArmWeight);
        rShoulderZ = lerp(rShoulderZ, wtRightShoulderAbduct, wtArmWeight);
        rShoulderX = lerp(rShoulderX, smRightShoulderX, smArmWeight);
        rShoulderY = lerp(rShoulderY, smRightShoulderYaw, smArmWeight);
        rShoulderZ = lerp(rShoulderZ, smRightShoulderAbduct, smArmWeight);
        rShoulderX = lerp(rShoulderX, ductRightShoulderX, ductArmWeight);
        rShoulderY = lerp(rShoulderY, ductRightShoulderYaw, ductArmWeight);
        rShoulderZ = lerp(rShoulderZ, ductRightShoulderAbduct, ductArmWeight);

        rElbowX = lerp(rElbowX, rubbleElbowX, rArmWeight);
        rElbowY = lerp(rElbowY, rubbleElbowYaw, rArmWeight);
        rElbowX = lerp(rElbowX, furnElbowX, fArmWeight);
        rElbowY = lerp(rElbowY, furnElbowYaw, fArmWeight);
        rElbowX = lerp(rElbowX, pipesElbowX, pArmWeight);
        rElbowY = lerp(rElbowY, pipesElbowYaw, pArmWeight);
        rElbowX = lerp(rElbowX, srRightElbowX, srArmWeight);
        rElbowY = lerp(rElbowY, srRightElbowYaw, srArmWeight);
        rElbowX = lerp(rElbowX, ewRightElbowX, ewArmWeight);
        rElbowY = lerp(rElbowY, ewRightElbowYaw, ewArmWeight);
        rElbowX = lerp(rElbowX, fgRightElbowX, fgArmWeight);
        rElbowY = lerp(rElbowY, fgRightElbowYaw, fgArmWeight);
        rElbowX = lerp(rElbowX, wcRightElbowX, wcArmWeight);
        rElbowY = lerp(rElbowY, wcRightElbowYaw, wcArmWeight);
        rElbowX = lerp(rElbowX, wtRightElbowX, wtArmWeight);
        rElbowY = lerp(rElbowY, wtRightElbowYaw, wtArmWeight);
        rElbowX = lerp(rElbowX, smRightElbowX, smArmWeight);
        rElbowY = lerp(rElbowY, smRightElbowYaw, smArmWeight);
        rElbowX = lerp(rElbowX, ductRightElbowX, ductArmWeight);
        rElbowY = lerp(rElbowY, ductRightElbowYaw, ductArmWeight);

        rWristX = lerp(rWristX, rubbleWristX, rArmWeight);
        rWristY = lerp(rWristY, -rubbleWristY, rArmWeight);
        rWristZ = lerp(rWristZ, -rubbleWristZ, rArmWeight);
        rWristX = lerp(rWristX, furnWristX, fArmWeight);
        rWristY = lerp(rWristY, 0.06, fArmWeight);
        rWristZ = lerp(rWristZ, -furnWristZ, fArmWeight);
        rWristX = lerp(rWristX, pipesWristX, pArmWeight);
        rWristY = lerp(rWristY, -pipesWristY, pArmWeight);
        rWristZ = lerp(rWristZ, -pipesWristZ, pArmWeight);
        rWristX = lerp(rWristX, srRightWristX, srArmWeight);
        rWristY = lerp(rWristY, 0.05 * srWrapCos, srArmWeight);
        rWristZ = lerp(rWristZ, srRightWristZ, srArmWeight);
        rWristX = lerp(rWristX, ewRightWristX, ewArmWeight);
        rWristY = lerp(rWristY, 0.06 * ewGrip - 0.04 * ewPull, ewArmWeight);
        rWristZ = lerp(rWristZ, ewRightWristZ, ewArmWeight);
        rWristX = lerp(rWristX, fgRightWristX, fgArmWeight);
        rWristY = lerp(rWristY, 0.06 * fgSeat + 0.05 * fgRightBoltPress, fgArmWeight);
        rWristZ = lerp(rWristZ, fgRightWristZ, fgArmWeight);
        rWristX = lerp(rWristX, wcRightWristX, wcArmWeight);
        rWristY = lerp(rWristY, 0.08 * wcGrip, wcArmWeight);
        rWristZ = lerp(rWristZ, wcRightWristZ, wcArmWeight);
        rWristX = lerp(rWristX, wtRightWristX, wtArmWeight);
        rWristY = lerp(rWristY, 0.08 * wtGrip, wtArmWeight);
        rWristZ = lerp(rWristZ, wtRightWristZ, wtArmWeight);
        rWristX = lerp(rWristX, smRightWristX, smArmWeight);
        rWristY = lerp(rWristY, 0.1 * smGrip, smArmWeight);
        rWristZ = lerp(rWristZ, smRightWristZ, smArmWeight);
        rWristX = lerp(rWristX, ductRightWristX, ductArmWeight);
        rWristY = lerp(rWristY, 0.1 * ductGrip, ductArmWeight);
        rWristZ = lerp(rWristZ, ductRightWristZ, ductArmWeight);
      }

      // --- All 8 Hiding Spot Procedural Arm Layers ---
      if (hidingActiveBlend > 1e-4) {
        // 1) Metal Cupboard
        const cbLeftShoulderX =
          (lerp(0.18, 0.34, cbTuck) + 0.05 * cbCrouch) *
            (1 - cbLeftReach * 0.85) +
          (0.92 +
            0.22 * Math.max(0, -cbLeftPull) -
            0.26 * Math.max(0, cbLeftPull)) *
            cbLeftReach +
          cbBreath * 0.35;
        const cbLeftShoulderYaw =
          lerp(-0.08, -0.26, cbTuck) * (1 - cbLeftReach) +
          (0.24 - 0.44 * cbLeftPull) * cbLeftReach;
        const cbLeftShoulderAbduct =
          lerp(0.06, -0.14, cbTuck) * (1 - cbLeftReach) +
          (0.14 + 0.06 * Math.abs(cbLeftPull)) * cbLeftReach;
        const cbLeftElbowX =
          lerp(0.45, 1.62, cbTuck) * (1 - cbLeftReach) +
          lerp(0.36, 1.12, Math.max(0, cbLeftPull)) * cbLeftReach;
        const cbLeftElbowYaw =
          lerp(-0.14, -0.64, cbTuck) * (1 - cbLeftReach) +
          -0.22 * Math.max(0, cbLeftPull) * cbLeftReach;
        const cbLeftWristX = lerp(0.14, -0.18, cbLeftReach);
        const cbLeftWristZ = 0.22 * cbTuck * (1 - cbLeftReach);

        const cbRightShoulderX =
          lerp(0.22, 0.38, cbTuck) * (1 - cbRightReach * 0.85) +
          (1.06 +
            0.24 * Math.max(0, -cbRightPull) -
            0.28 * Math.max(0, cbRightPull)) *
            cbRightReach +
          cbBreath * 0.35;
        const cbRightShoulderYaw =
          lerp(0.08, 0.28, cbTuck) * (1 - cbRightReach) +
          (-0.18 + 0.48 * cbRightPull) * cbRightReach;
        const cbRightShoulderAbduct =
          lerp(0.06, -0.14, cbTuck) * (1 - cbRightReach) +
          (0.12 + 0.08 * Math.abs(cbRightPull)) * cbRightReach;
        const cbRightElbowX =
          lerp(0.45, 1.64, cbTuck) * (1 - cbRightReach) +
          lerp(0.32, 1.05, Math.max(0, cbRightPull)) * cbRightReach;
        const cbRightElbowYaw =
          lerp(0.14, 0.64, cbTuck) * (1 - cbRightReach) +
          0.24 * Math.max(0, cbRightPull) * cbRightReach;
        const cbRightWristX = lerp(0.12, -0.18, cbRightReach);
        const cbRightWristZ = -0.22 * cbTuck * (1 - cbRightReach);

        // 2) Elevated Platform (with closed-form 2-link sagittal grab-bar IK)
        const epPullArc = Math.sin(clamp(epPullUp, 0, 1) * Math.PI);
        const epFreeMantle = epMantle * (1 - epBarLock);
        const epRightMantleBias = epFreeMantle * 0.16;
        const epLeftMantleBias = -epFreeMantle * 0.12;
        const epPlannedSpineLean =
          -0.82 * epCrouch * (1 - 0.68 * epBarLock) -
          0.18 * epMantle -
          0.08 * epLandImpact -
          0.06 * epGrip * (1 - epPullUp) +
          epBreath;
        const epTotalTorsoPitch = effPelvisX + epPlannedSpineLean;
        const epSpinePivotLocalY =
          groundedPelvisY + this._restSpineY * Math.cos(effPelvisX);
        const epSpinePivotLocalFwd =
          -effPelvisShiftZ + this._restSpineY * Math.sin(-effPelvisX);
        const epShoulderBaseRelY = this._restLeftShoulderY;
        const epShoulderLocalY =
          epSpinePivotLocalY +
          epShoulderBaseRelY * Math.cos(epTotalTorsoPitch);
        const epShoulderLocalFwd =
          epSpinePivotLocalFwd +
          epShoulderBaseRelY * Math.sin(-epTotalTorsoPitch);

        const epIkTargetUp = epBarTargetUp - epShoulderLocalY;
        const epIkTargetFwd = Math.max(
          0.025,
          epBarTargetFwd - epShoulderLocalFwd
        );
        const EP_UPPER_ARM_LEN = 0.28;
        const EP_FOREARM_LEN = 0.245;
        const epIkDist = clamp(
          Math.hypot(epIkTargetFwd, epIkTargetUp),
          0.08,
          EP_UPPER_ARM_LEN + EP_FOREARM_LEN - 0.002
        );
        const epIkCosElbow = clamp(
          (epIkDist * epIkDist -
            EP_UPPER_ARM_LEN * EP_UPPER_ARM_LEN -
            EP_FOREARM_LEN * EP_FOREARM_LEN) /
            (2 * EP_UPPER_ARM_LEN * EP_FOREARM_LEN),
          -1,
          1
        );
        const epIkElbowX = clamp(Math.acos(epIkCosElbow), 0.03, 2.82);
        const epIkAlphaTarget = Math.atan2(epIkTargetFwd, -epIkTargetUp);
        const epIkBeta = Math.atan2(
          EP_FOREARM_LEN * Math.sin(epIkElbowX),
          EP_UPPER_ARM_LEN + EP_FOREARM_LEN * Math.cos(epIkElbowX)
        );
        const epIkShoulderX =
          epIkAlphaTarget - epIkBeta - epTotalTorsoPitch;

        const epHeuristicShoulderX =
          lerp(2.42, 0.76, epPullUp) - 0.14 * epMantle;
        const epHeuristicElbowX =
          lerp(0.38, 0.54, epPullUp) + 0.92 * epPullArc - 0.16 * epMantle;
        const epClimbShoulderBaseX =
          lerp(epHeuristicShoulderX, epIkShoulderX, epBarLock) +
          (isFirstPersonView ? -0.16 * epReach : 0);
        const epClimbElbowBaseX =
          lerp(epHeuristicElbowX, epIkElbowX, epBarLock) +
          (isFirstPersonView ? 0.14 * epReach : 0);
        const epNonLockWeight = 1 - 0.98 * epBarLock;
        const epClimbAbduct =
          (0.1 + 0.18 * epPullArc + 0.08 * epMantle) * epNonLockWeight;
        const epClimbWristX =
          (-0.26 * epGrip - 0.24 * epMantle) * (1 - epBarLock);
        const epConcealedShoulderX = 0.54 * epCrouch + epBreath * 0.35;
        const epConcealedElbowX = 1.18 * epCrouch;
        const epConcealedAbduct = 0.08 * epCrouch;

        const epLeftShoulderX = lerp(
          epConcealedShoulderX,
          epClimbShoulderBaseX + epLeftMantleBias,
          epReach
        );
        const epLeftShoulderYaw = lerp(
          -0.14 * epCrouch,
          (0.06 * epGrip - 0.08 * epMantle) * epNonLockWeight,
          epReach
        );
        const epLeftShoulderAbduct = lerp(
          epConcealedAbduct,
          epClimbAbduct,
          epReach
        );
        const epLeftElbowX = lerp(
          epConcealedElbowX,
          epClimbElbowBaseX - epLeftMantleBias * 0.7,
          epReach
        );
        const epLeftElbowYaw = lerp(
          -0.24 * epCrouch,
          -0.16 * epPullArc * epNonLockWeight,
          epReach
        );
        const epLeftWristX = lerp(0.08 * epCrouch, epClimbWristX, epReach);
        const epLeftWristZ = lerp(0.14 * epCrouch, 0.08 * epGrip, epReach);

        const epRightShoulderX = lerp(
          epConcealedShoulderX,
          epClimbShoulderBaseX - epRightMantleBias,
          epReach
        );
        const epRightShoulderYaw = lerp(
          0.14 * epCrouch,
          (-0.06 * epGrip + 0.1 * epMantle) * epNonLockWeight,
          epReach
        );
        const epRightShoulderAbduct = lerp(
          epConcealedAbduct,
          epClimbAbduct,
          epReach
        );
        const epRightElbowX = lerp(
          epConcealedElbowX,
          epClimbElbowBaseX - epRightMantleBias * 0.5,
          epReach
        );
        const epRightElbowYaw = lerp(
          0.24 * epCrouch,
          0.16 * epPullArc * epNonLockWeight,
          epReach
        );
        const epRightWristX = lerp(0.08 * epCrouch, epClimbWristX, epReach);
        const epRightWristZ = lerp(-0.14 * epCrouch, -0.08 * epGrip, epReach);

        // 3) Pipe Crawlspace
        const pcCrawlSin = Math.sin(pcCrawlPhase);
        const pcCrawlCos = Math.cos(pcCrawlPhase);
        const pcCrawlArmL = pcCrawlDrive * Math.max(0, pcCrawlSin);
        const pcCrawlArmR = pcCrawlDrive * Math.max(0, -pcCrawlSin);
        const pcFpReachLift = isFirstPersonView ? 0.14 * pcReach : 0;

        const pcLeftShoulderX =
          0.24 * pcCrouch +
          0.72 * pcCrawlArmL +
          0.22 * pcSweep * (1 - pcReach * 0.4) +
          pcBreath * 0.35 +
          pcFpReachLift * 0.45;
        const pcLeftShoulderYaw =
          -0.14 * pcCrouch - 0.12 * pcSweep + 0.08 * pcCrawlCos * pcCrawlDrive;
        const pcLeftShoulderAbduct =
          0.06 * pcCrouch + 0.16 * pcSweep * 0.5 + 0.08 * pcCrawlDrive;
        const pcLeftElbowX =
          1.66 * pcCrouch - 0.38 * pcCrawlArmL - 0.18 * pcSweep;
        const pcLeftElbowYaw = -0.22 * pcCrouch - 0.12 * pcCrawlDrive;
        const pcLeftWristX = 0.06 * pcCrouch - 0.18 * pcCrawlArmL;
        const pcLeftWristZ = 0.14 * pcCrouch + 0.08 * pcSweep;

        const pcRightGuardShoulderX = 0.22 * pcCrouch + pcBreath * 0.35;
        const pcRightGuardElbowX = 1.68 * pcCrouch;
        const pcRightSweepShoulderX =
          1.52 +
          0.14 * Math.sin(pcReach * Math.PI * 0.5) -
          0.18 * pcSweep +
          pcFpReachLift;
        const pcRightSweepShoulderYaw = 0.16 * pcReach - 0.36 * pcSweep;
        const pcRightSweepAbduct = 0.1 * pcReach + 0.22 * pcSweep;
        const pcRightSweepElbowX = 0.88 * pcReach - 0.06 * pcSweep;
        const pcRightSweepElbowYaw = 0.22 * pcReach - 0.18 * pcSweep;
        const pcRightSweepWristX = -0.18 * pcReach + 0.08 * pcSweep;
        const pcRightSweepWristZ = -0.16 * pcReach - 0.24 * pcSweep;
        const pcRightReachBlend = clamp(
          Math.max(pcReach, pcSweep * 0.85),
          0,
          1
        );
        const pcRightShoulderX =
          lerp(pcRightGuardShoulderX, pcRightSweepShoulderX, pcRightReachBlend) +
          0.52 * pcCrawlArmR;
        const pcRightShoulderYaw = lerp(
          0.16 * pcCrouch,
          pcRightSweepShoulderYaw,
          pcRightReachBlend
        );
        const pcRightShoulderAbduct =
          lerp(0.1 * pcCrouch, pcRightSweepAbduct, pcRightReachBlend) +
          0.08 * pcCrawlDrive;
        const pcRightElbowX =
          lerp(pcRightGuardElbowX, pcRightSweepElbowX, pcRightReachBlend) -
          0.3 * pcCrawlArmR;
        const pcRightElbowYaw = lerp(
          0.22 * pcCrouch,
          pcRightSweepElbowYaw,
          pcRightReachBlend
        );
        const pcRightWristX =
          lerp(0.06 * pcCrouch, pcRightSweepWristX, pcRightReachBlend) -
          0.18 * pcCrawlArmR;
        const pcRightWristZ = lerp(
          -0.14 * pcCrouch,
          pcRightSweepWristZ,
          pcRightReachBlend
        );

        // 4) Machinery Hiding
        const machFpReachLift = isFirstPersonView ? 0.12 * machRightReach : 0;
        const machLeftShoulderX =
          lerp(0.16 * machCrouch, -0.08, machTuck) +
          0.16 * machLeftBrace * (1 - machTuck * 0.7) +
          machBreath * 0.25;
        const machLeftShoulderYaw = lerp(-0.08 * machLeftBrace, -0.44, machTuck);
        const machLeftShoulderAbduct = lerp(
          0.08 * machLeftBrace,
          -0.16,
          machTuck
        );
        const machLeftElbowX = lerp(0.32 + 0.28 * machLeftBrace, 1.42, machTuck);
        const machLeftElbowYaw = lerp(-0.12, -0.82, machTuck);
        const machLeftWristX = lerp(0.06, 0.14, machTuck);
        const machLeftWristZ = 0.22 * machTuck;

        const machInteriorArmBias = clamp((machCrouch - 0.4) / 0.5, 0, 1);
        const machRightReachPitch =
          lerp(0.92, 1.88, machInteriorArmBias) +
          0.14 * Math.max(0, -machRightPull) -
          0.16 * Math.max(0, machRightPull) +
          machFpReachLift;
        const machRightShoulderX =
          lerp(0.18 * machCrouch, -0.08, machTuck) *
            (1 - machRightReach * 0.9) +
          machRightReachPitch * machRightReach +
          machBreath * 0.25;
        const machRightShoulderYaw =
          lerp(0.08 * machLeftBrace, 0.44, machTuck) * (1 - machRightReach) +
          (lerp(-0.14, -0.24, machInteriorArmBias) +
            0.18 * machRightPull -
            0.1 * machLatchTurn) *
            machRightReach;
        const machRightShoulderAbduct =
          lerp(0.08 * machLeftBrace, -0.16, machTuck) * (1 - machRightReach) +
          (0.08 + 0.06 * Math.abs(machRightPull)) * machRightReach;
        const machRightElbowX =
          lerp(0.34, 1.42, machTuck) * (1 - machRightReach) +
          lerp(0.24, 0.96, Math.max(0, machRightPull)) * machRightReach;
        const machRightElbowYaw =
          lerp(0.12, 0.82, machTuck) * (1 - machRightReach) +
          (0.2 * Math.max(0, machRightPull) - 0.16 * machLatchTurn) *
            machRightReach;
        const machRightWristX =
          lerp(0.08, -0.18, machRightReach) + 0.08 * machLatchTurn;
        const machRightWristZ =
          -0.22 * machTuck * (1 - machRightReach) -
          0.32 * machLatchTurn * machRightReach;

        // 5) Storage Shelves
        const ssFpReachLift = isFirstPersonView
          ? 0.14 * Math.max(ssReach, ssSweep)
          : 0;
        const ssLeftBraceBlend = clamp(ssBrace * (1 - ssTuck * 0.85), 0, 1);
        const ssLeftShoulderX =
          lerp(0.18 * ssCrouch, -0.06, ssTuck) * (1 - ssLeftBraceBlend * 0.85) +
          0.74 * ssLeftBraceBlend +
          ssBreath * 0.25;
        const ssLeftShoulderYaw =
          lerp(-0.14 * ssCrouch, -0.46, ssTuck) *
            (1 - ssLeftBraceBlend * 0.7) -
          0.24 * ssLeftBraceBlend;
        const ssLeftShoulderAbduct =
          lerp(0.04 * ssCrouch, -0.18, ssTuck) * (1 - ssLeftBraceBlend * 0.7) -
          0.04 * ssLeftBraceBlend;
        const ssLeftElbowX =
          lerp(0.38 + 0.3 * ssCrouch, 1.56, ssTuck) *
            (1 - ssLeftBraceBlend * 0.65) +
          0.86 * ssLeftBraceBlend;
        const ssLeftElbowYaw =
          lerp(-0.22 * ssCrouch, -0.82, ssTuck) *
            (1 - ssLeftBraceBlend * 0.75) -
          0.32 * ssLeftBraceBlend;
        const ssLeftWristX =
          lerp(0.06 * ssCrouch, 0.12, ssTuck) - 0.18 * ssLeftBraceBlend;
        const ssLeftWristZ =
          0.24 * ssTuck * (1 - ssLeftBraceBlend * 0.7) + 0.08 * ssLeftBraceBlend;

        const ssRightSweepBlend = clamp(
          Math.max(ssReach, ssSweep * 0.9) * (1 - ssTuck * 0.85),
          0,
          1
        );
        const ssRightSweepPitch =
          lerp(0.95, 1.38, ssReach) - 0.16 * ssSweep + ssFpReachLift;
        const ssRightShoulderX =
          lerp(0.18 * ssCrouch, -0.06, ssTuck) *
            (1 - ssRightSweepBlend * 0.9) +
          ssRightSweepPitch * ssRightSweepBlend +
          ssBreath * 0.25;
        const ssRightShoulderYaw =
          lerp(0.1 * ssCrouch, 0.46, ssTuck) * (1 - ssRightSweepBlend) +
          (0.2 * ssReach - 0.54 * ssSweep) * ssRightSweepBlend;
        const ssRightShoulderAbduct =
          lerp(0.06 * ssCrouch, -0.18, ssTuck) * (1 - ssRightSweepBlend) +
          (0.1 * ssReach + 0.16 * ssSweep) * ssRightSweepBlend;
        const ssRightElbowX =
          lerp(0.38 + 0.3 * ssCrouch, 1.58, ssTuck) *
            (1 - ssRightSweepBlend * 0.85) +
          lerp(0.66, 0.54, ssSweep) * ssRightSweepBlend;
        const ssRightElbowYaw =
          lerp(0.14 * ssCrouch, 0.82, ssTuck) * (1 - ssRightSweepBlend) +
          (0.22 * ssReach - 0.28 * ssSweep) * ssRightSweepBlend;
        const ssRightWristX =
          lerp(0.06 * ssCrouch, 0.12, ssTuck) * (1 - ssRightSweepBlend) -
          0.16 * ssRightSweepBlend;
        const ssRightWristZ =
          -0.24 * ssTuck * (1 - ssRightSweepBlend) +
          (-0.14 * ssReach - 0.24 * ssSweep) * ssRightSweepBlend;

        // 6) Wall Alcove
        const waLeftShoulderX =
          lerp(0.14 * waCrouch, 0.06, waSettle) + waBreath * 0.25;
        const waLeftShoulderYaw = lerp(-0.08 * waCrouch, -0.32, waSettle);
        const waLeftShoulderAbduct = lerp(0.06 * waCrouch, -0.1, waSettle);
        const waLeftElbowX = lerp(0.32 + 0.24 * waCrouch, 1.18, waSettle);
        const waLeftElbowYaw = lerp(-0.14, -0.58, waSettle);
        const waLeftWristX = lerp(0.04, 0.1, waSettle);
        const waLeftWristZ = 0.18 * waSettle;

        const waRightShoulderX =
          lerp(0.16 * waCrouch, 0.06, waSettle) + waBreath * 0.25;
        const waRightShoulderYaw = lerp(0.08 * waCrouch, 0.32, waSettle);
        const waRightShoulderAbduct = lerp(0.06 * waCrouch, -0.1, waSettle);
        const waRightElbowX = lerp(0.34 + 0.24 * waCrouch, 1.18, waSettle);
        const waRightElbowYaw = lerp(0.14, 0.58, waSettle);
        const waRightWristX = lerp(0.04, 0.1, waSettle);
        const waRightWristZ = -0.18 * waSettle;

        // 7) Heavy Industrial Curtains
        const hcPartBlend = clamp(
          Math.max(hcReach, hcSweep) * (1 - hcSettle * 0.85),
          0,
          1
        );
        const hcFpReachLift = isFirstPersonView ? 0.14 * hcPartBlend : 0;
        const hcPartPitch =
          lerp(0.98, 1.24, hcReach) - 0.14 * hcSweep + hcFpReachLift;
        const hcPartYawOut = 0.16 * hcReach + 0.42 * hcSweep;
        const hcPartAbduct = 0.14 * hcReach + 0.32 * hcSweep;
        const hcPartElbowX = lerp(0.68, 0.48, hcSweep);

        const hcLeftShoulderX =
          lerp(0.14 * hcCrouch, 0.04, hcSettle) * (1 - hcPartBlend) +
          hcPartPitch * hcPartBlend +
          hcBreath * 0.25;
        const hcLeftShoulderYaw =
          lerp(-0.1, -0.34, hcSettle) * (1 - hcPartBlend) -
          hcPartYawOut * hcPartBlend;
        const hcLeftShoulderAbduct =
          lerp(0.05, -0.12, hcSettle) * (1 - hcPartBlend) +
          hcPartAbduct * hcPartBlend;
        const hcLeftElbowX =
          lerp(0.36, 1.28, hcSettle) * (1 - hcPartBlend) +
          hcPartElbowX * hcPartBlend;
        const hcLeftElbowYaw =
          lerp(-0.14, -0.62, hcSettle) * (1 - hcPartBlend) -
          0.24 * hcSweep * hcPartBlend;
        const hcLeftWristX = lerp(0.04, -0.14, hcPartBlend);
        const hcLeftWristZ =
          0.2 * hcSettle * (1 - hcPartBlend) + 0.14 * hcSweep * hcPartBlend;

        const hcRightShoulderX =
          lerp(0.14 * hcCrouch, 0.04, hcSettle) * (1 - hcPartBlend) +
          hcPartPitch * hcPartBlend +
          hcBreath * 0.25;
        const hcRightShoulderYaw =
          lerp(0.1, 0.34, hcSettle) * (1 - hcPartBlend) +
          hcPartYawOut * hcPartBlend;
        const hcRightShoulderAbduct =
          lerp(0.05, -0.12, hcSettle) * (1 - hcPartBlend) +
          hcPartAbduct * hcPartBlend;
        const hcRightElbowX =
          lerp(0.36, 1.28, hcSettle) * (1 - hcPartBlend) +
          hcPartElbowX * hcPartBlend;
        const hcRightElbowYaw =
          lerp(0.14, 0.62, hcSettle) * (1 - hcPartBlend) +
          0.24 * hcSweep * hcPartBlend;
        const hcRightWristX = lerp(0.04, -0.14, hcPartBlend);
        const hcRightWristZ =
          -0.2 * hcSettle * (1 - hcPartBlend) - 0.14 * hcSweep * hcPartBlend;

        // 8) Floor Hatch
        const fhClimbAltL = Math.max(0, fhLadderStep) * fhLadderClimb;
        const fhReachLift = 1.44 * fhReach + 0.42 * fhPull * (1 - fhLadderClimb);
        const fhClimbShoulderL = 0.22 + 0.22 * fhClimbAltL;
        const fhLeftShoulderX =
          lerp(0.18 * fhCrouch, -0.06, fhTuck) *
            (1 - Math.max(fhReach * 0.85, fhLadderClimb)) +
          lerp(fhReachLift, fhClimbShoulderL, fhLadderClimb) *
            Math.max(fhReach, fhLadderClimb) +
          fhBreath * 0.25;
        const fhLeftShoulderYaw =
          lerp(-0.08 * fhCrouch, -0.4, fhTuck) * (1 - fhReach * 0.7) -
          0.34 * fhReach * (1 - fhLadderClimb);
        const fhLeftShoulderAbduct =
          lerp(0.08 * fhCrouch, -0.14, fhTuck) * (1 - fhReach * 0.7) +
          (0.04 + 0.04 * fhLadderClimb) * fhReach;
        const fhLeftElbowX =
          lerp(0.38, 1.46, fhTuck) *
            (1 - Math.max(fhReach * 0.85, fhLadderClimb)) +
          lerp(0.12 + 0.34 * fhPull, 1.38 - 0.24 * fhClimbAltL, fhLadderClimb) *
            Math.max(fhReach, fhLadderClimb);
        const fhLeftElbowYaw =
          lerp(-0.12, -0.78, fhTuck) * (1 - fhReach * 0.7);
        const fhLeftWristX =
          lerp(0.06, -0.16, fhReach) - 0.12 * fhLadderClimb;
        const fhLeftWristY = -0.06 * fhTuck;
        const fhLeftWristZ = 0.2 * fhTuck * (1 - fhReach) - 0.08 * fhReach;

        const fhClimbAltR = Math.max(0, -fhLadderStep) * fhLadderClimb;
        const fhRightReachPitch =
          1.48 * fhReach +
          0.44 * fhPull * (1 - fhLadderClimb) +
          (isFirstPersonView ? 0.1 * fhReach : 0);
        const fhClimbShoulderR = 0.22 + 0.22 * fhClimbAltR;
        const fhRightShoulderX =
          lerp(0.2 * fhCrouch, -0.06, fhTuck) *
            (1 - Math.max(fhReach * 0.9, fhLadderClimb)) +
          lerp(fhRightReachPitch, fhClimbShoulderR, fhLadderClimb) *
            Math.max(fhReach, fhLadderClimb) +
          fhBreath * 0.25;
        const fhRightShoulderYaw =
          lerp(0.08 * fhCrouch, 0.4, fhTuck) * (1 - fhReach * 0.7) +
          (0.34 * fhReach + 0.08 * fhPull) * (1 - fhLadderClimb);
        const fhRightShoulderAbduct =
          lerp(0.08 * fhCrouch, -0.14, fhTuck) * (1 - fhReach * 0.7) +
          (0.04 + 0.04 * fhLadderClimb) * fhReach;
        const fhRightElbowX =
          lerp(0.4, 1.46, fhTuck) *
            (1 - Math.max(fhReach * 0.9, fhLadderClimb)) +
          lerp(0.12 + 0.36 * fhPull, 1.38 - 0.24 * fhClimbAltR, fhLadderClimb) *
            Math.max(fhReach, fhLadderClimb);
        const fhRightElbowYaw =
          lerp(0.12, 0.78, fhTuck) * (1 - fhReach * 0.7);
        const fhRightWristX =
          lerp(0.08, -0.18, fhReach) + 0.12 * fhPull - 0.12 * fhLadderClimb;
        const fhRightWristY = 0.06 * fhTuck - 0.08 * fhPull * fhReach;
        const fhRightWristZ = -0.2 * fhTuck * (1 - fhReach) - 0.12 * fhReach;

        // Sequential hiding arm blends (matching Reference)
        lShoulderX = lerp(lShoulderX, cbLeftShoulderX, cbArmWeight);
        lShoulderY = lerp(lShoulderY, cbLeftShoulderYaw, cbArmWeight);
        lShoulderZ = lerp(lShoulderZ, -cbLeftShoulderAbduct, cbArmWeight);
        lShoulderX = lerp(lShoulderX, epLeftShoulderX, epArmWeight);
        lShoulderY = lerp(lShoulderY, epLeftShoulderYaw, epArmWeight);
        lShoulderZ = lerp(lShoulderZ, -epLeftShoulderAbduct, epArmWeight);
        lShoulderX = lerp(lShoulderX, pcLeftShoulderX, pcArmWeight);
        lShoulderY = lerp(lShoulderY, pcLeftShoulderYaw, pcArmWeight);
        lShoulderZ = lerp(lShoulderZ, -pcLeftShoulderAbduct, pcArmWeight);
        lShoulderX = lerp(lShoulderX, machLeftShoulderX, machArmWeight);
        lShoulderY = lerp(lShoulderY, machLeftShoulderYaw, machArmWeight);
        lShoulderZ = lerp(lShoulderZ, -machLeftShoulderAbduct, machArmWeight);
        lShoulderX = lerp(lShoulderX, fhLeftShoulderX, fhArmWeight);
        lShoulderY = lerp(lShoulderY, fhLeftShoulderYaw, fhArmWeight);
        lShoulderZ = lerp(lShoulderZ, -fhLeftShoulderAbduct, fhArmWeight);
        lShoulderX = lerp(lShoulderX, ssLeftShoulderX, ssArmWeight);
        lShoulderY = lerp(lShoulderY, ssLeftShoulderYaw, ssArmWeight);
        lShoulderZ = lerp(lShoulderZ, -ssLeftShoulderAbduct, ssArmWeight);
        lShoulderX = lerp(lShoulderX, waLeftShoulderX, waArmWeight);
        lShoulderY = lerp(lShoulderY, waLeftShoulderYaw, waArmWeight);
        lShoulderZ = lerp(lShoulderZ, -waLeftShoulderAbduct, waArmWeight);
        lShoulderX = lerp(lShoulderX, hcLeftShoulderX, hcArmWeight);
        lShoulderY = lerp(lShoulderY, hcLeftShoulderYaw, hcArmWeight);
        lShoulderZ = lerp(lShoulderZ, -hcLeftShoulderAbduct, hcArmWeight);

        lElbowX = lerp(lElbowX, cbLeftElbowX, cbArmWeight);
        lElbowY = lerp(lElbowY, cbLeftElbowYaw, cbArmWeight);
        lElbowX = lerp(lElbowX, epLeftElbowX, epArmWeight);
        lElbowY = lerp(lElbowY, epLeftElbowYaw, epArmWeight);
        lElbowX = lerp(lElbowX, pcLeftElbowX, pcArmWeight);
        lElbowY = lerp(lElbowY, pcLeftElbowYaw, pcArmWeight);
        lElbowX = lerp(lElbowX, machLeftElbowX, machArmWeight);
        lElbowY = lerp(lElbowY, -machLeftElbowYaw, machArmWeight);
        lElbowX = lerp(lElbowX, fhLeftElbowX, fhArmWeight);
        lElbowY = lerp(lElbowY, fhLeftElbowYaw, fhArmWeight);
        lElbowX = lerp(lElbowX, ssLeftElbowX, ssArmWeight);
        lElbowY = lerp(lElbowY, ssLeftElbowYaw, ssArmWeight);
        lElbowX = lerp(lElbowX, waLeftElbowX, waArmWeight);
        lElbowY = lerp(lElbowY, waLeftElbowYaw, waArmWeight);
        lElbowX = lerp(lElbowX, hcLeftElbowX, hcArmWeight);
        lElbowY = lerp(lElbowY, hcLeftElbowYaw, hcArmWeight);

        lWristX = lerp(lWristX, cbLeftWristX, cbArmWeight);
        lWristY = lerp(lWristY, -0.06 * cbTuck, cbArmWeight);
        lWristZ = lerp(lWristZ, cbLeftWristZ, cbArmWeight);
        lWristX = lerp(lWristX, epLeftWristX, epArmWeight);
        lWristY = lerp(lWristY, -0.05 * epGrip, epArmWeight);
        lWristZ = lerp(lWristZ, epLeftWristZ, epArmWeight);
        lWristX = lerp(lWristX, pcLeftWristX, pcArmWeight);
        lWristY = lerp(lWristY, -0.04 * pcCrawlArmL, pcArmWeight);
        lWristZ = lerp(lWristZ, pcLeftWristZ, pcArmWeight);
        lWristX = lerp(lWristX, machLeftWristX, machArmWeight);
        lWristY = lerp(lWristY, -0.04 * machTuck, machArmWeight);
        lWristZ = lerp(lWristZ, machLeftWristZ, machArmWeight);
        lWristX = lerp(lWristX, fhLeftWristX, fhArmWeight);
        lWristY = lerp(lWristY, fhLeftWristY, fhArmWeight);
        lWristZ = lerp(lWristZ, fhLeftWristZ, fhArmWeight);
        lWristX = lerp(lWristX, ssLeftWristX, ssArmWeight);
        lWristY = lerp(lWristY, -0.05 * ssTuck, ssArmWeight);
        lWristZ = lerp(lWristZ, ssLeftWristZ, ssArmWeight);
        lWristX = lerp(lWristX, waLeftWristX, waArmWeight);
        lWristY = lerp(lWristY, -0.04 * waSettle, waArmWeight);
        lWristZ = lerp(lWristZ, waLeftWristZ, waArmWeight);
        lWristX = lerp(lWristX, hcLeftWristX, hcArmWeight);
        lWristY = lerp(lWristY, -0.04 * hcSettle, hcArmWeight);
        lWristZ = lerp(lWristZ, hcLeftWristZ, hcArmWeight);

        rShoulderX = lerp(rShoulderX, cbRightShoulderX, cbArmWeight);
        rShoulderY = lerp(rShoulderY, cbRightShoulderYaw, cbArmWeight);
        rShoulderZ = lerp(rShoulderZ, cbRightShoulderAbduct, cbArmWeight);
        rShoulderX = lerp(rShoulderX, epRightShoulderX, epArmWeight);
        rShoulderY = lerp(rShoulderY, epRightShoulderYaw, epArmWeight);
        rShoulderZ = lerp(rShoulderZ, epRightShoulderAbduct, epArmWeight);
        rShoulderX = lerp(rShoulderX, pcRightShoulderX, pcArmWeight);
        rShoulderY = lerp(rShoulderY, pcRightShoulderYaw, pcArmWeight);
        rShoulderZ = lerp(rShoulderZ, pcRightShoulderAbduct, pcArmWeight);
        rShoulderX = lerp(rShoulderX, machRightShoulderX, machArmWeight);
        rShoulderY = lerp(rShoulderY, machRightShoulderYaw, machArmWeight);
        rShoulderZ = lerp(rShoulderZ, machRightShoulderAbduct, machArmWeight);
        rShoulderX = lerp(rShoulderX, fhRightShoulderX, fhArmWeight);
        rShoulderY = lerp(rShoulderY, fhRightShoulderYaw, fhArmWeight);
        rShoulderZ = lerp(rShoulderZ, fhRightShoulderAbduct, fhArmWeight);
        rShoulderX = lerp(rShoulderX, ssRightShoulderX, ssArmWeight);
        rShoulderY = lerp(rShoulderY, ssRightShoulderYaw, ssArmWeight);
        rShoulderZ = lerp(rShoulderZ, ssRightShoulderAbduct, ssArmWeight);
        rShoulderX = lerp(rShoulderX, waRightShoulderX, waArmWeight);
        rShoulderY = lerp(rShoulderY, waRightShoulderYaw, waArmWeight);
        rShoulderZ = lerp(rShoulderZ, waRightShoulderAbduct, waArmWeight);
        rShoulderX = lerp(rShoulderX, hcRightShoulderX, hcArmWeight);
        rShoulderY = lerp(rShoulderY, hcRightShoulderYaw, hcArmWeight);
        rShoulderZ = lerp(rShoulderZ, hcRightShoulderAbduct, hcArmWeight);

        rElbowX = lerp(rElbowX, cbRightElbowX, cbArmWeight);
        rElbowY = lerp(rElbowY, cbRightElbowYaw, cbArmWeight);
        rElbowX = lerp(rElbowX, epRightElbowX, epArmWeight);
        rElbowY = lerp(rElbowY, epRightElbowYaw, epArmWeight);
        rElbowX = lerp(rElbowX, pcRightElbowX, pcArmWeight);
        rElbowY = lerp(rElbowY, pcRightElbowYaw, pcArmWeight);
        rElbowX = lerp(rElbowX, machRightElbowX, machArmWeight);
        rElbowY = lerp(rElbowY, machRightElbowYaw, machArmWeight);
        rElbowX = lerp(rElbowX, fhRightElbowX, fhArmWeight);
        rElbowY = lerp(rElbowY, fhRightElbowYaw, fhArmWeight);
        rElbowX = lerp(rElbowX, ssRightElbowX, ssArmWeight);
        rElbowY = lerp(rElbowY, ssRightElbowYaw, ssArmWeight);
        rElbowX = lerp(rElbowX, waRightElbowX, waArmWeight);
        rElbowY = lerp(rElbowY, waRightElbowYaw, waArmWeight);
        rElbowX = lerp(rElbowX, hcRightElbowX, hcArmWeight);
        rElbowY = lerp(rElbowY, hcRightElbowYaw, hcArmWeight);

        rWristX = lerp(rWristX, cbRightWristX, cbArmWeight);
        rWristY = lerp(rWristY, 0.06 * cbTuck, cbArmWeight);
        rWristZ = lerp(rWristZ, cbRightWristZ, cbArmWeight);
        rWristX = lerp(rWristX, epRightWristX, epArmWeight);
        rWristY = lerp(rWristY, 0.05 * epGrip, epArmWeight);
        rWristZ = lerp(rWristZ, epRightWristZ, epArmWeight);
        rWristX = lerp(rWristX, pcRightWristX, pcArmWeight);
        rWristY = lerp(rWristY, 0.08 * pcSweep, pcArmWeight);
        rWristZ = lerp(rWristZ, pcRightWristZ, pcArmWeight);
        rWristX = lerp(rWristX, machRightWristX, machArmWeight);
        rWristY = lerp(
          rWristY,
          0.06 * machTuck - 0.1 * machLatchTurn * machRightReach,
          machArmWeight
        );
        rWristZ = lerp(rWristZ, machRightWristZ, machArmWeight);
        rWristX = lerp(rWristX, fhRightWristX, fhArmWeight);
        rWristY = lerp(rWristY, fhRightWristY, fhArmWeight);
        rWristZ = lerp(rWristZ, fhRightWristZ, fhArmWeight);
        rWristX = lerp(rWristX, ssRightWristX, ssArmWeight);
        rWristY = lerp(
          rWristY,
          0.05 * ssTuck + 0.08 * ssSweep * ssRightSweepBlend,
          ssArmWeight
        );
        rWristZ = lerp(rWristZ, ssRightWristZ, ssArmWeight);
        rWristX = lerp(rWristX, waRightWristX, waArmWeight);
        rWristY = lerp(rWristY, 0.04 * waSettle, waArmWeight);
        rWristZ = lerp(rWristZ, waRightWristZ, waArmWeight);
        rWristX = lerp(rWristX, hcRightWristX, hcArmWeight);
        rWristY = lerp(
          rWristY,
          0.04 * hcSettle + 0.06 * hcSweep * hcPartBlend,
          hcArmWeight
        );
        rWristZ = lerp(rWristZ, hcRightWristZ, hcArmWeight);
      }

      const cbShoulderTuckInX = isFirstPersonConnectedBody
        ? 0
        : 0.036 *
          Math.max(
            cbTuck,
            machTuck,
            fhTuck * 0.85,
            ssTuck * 1.18,
            ssStepIn * 0.75,
            waSettle * 0.6
          );
      const cbShoulderTuckFwdZ = isFirstPersonConnectedBody
        ? 0
        : -0.024 *
          Math.max(cbTuck, machTuck, fhTuck * 0.85, ssTuck, ssStepIn * 0.6);

      if (leftShoulder) {
        if (leftShoulder.position) {
          leftShoulder.position.x = this._restLeftShoulderX + cbShoulderTuckInX;
          leftShoulder.position.y = this._restLeftShoulderY;
          leftShoulder.position.z = cbShoulderTuckFwdZ;
        }
        leftShoulder.rotation.x = lShoulderX || 0;
        leftShoulder.rotation.y = lShoulderY || 0;
        leftShoulder.rotation.z = lShoulderZ || 0;
      }
      if (leftElbow) {
        leftElbow.rotation.x = lElbowX || 0;
        leftElbow.rotation.y = lElbowY || 0;
      }
      if (leftWrist) {
        leftWrist.rotation.x = lWristX || 0;
        leftWrist.rotation.y = lWristY || 0;
        leftWrist.rotation.z = lWristZ || 0;
      }

      if (rightShoulder) {
        if (rightShoulder.position) {
          rightShoulder.position.x = this._restRightShoulderX - cbShoulderTuckInX;
          rightShoulder.position.y = this._restRightShoulderY;
          rightShoulder.position.z = cbShoulderTuckFwdZ;
        }
        rightShoulder.rotation.x = rShoulderX || 0;
        rightShoulder.rotation.y = rShoulderY || 0;
        rightShoulder.rotation.z = rShoulderZ || 0;
      }
      if (rightElbow) {
        rightElbow.rotation.x = rElbowX || 0;
        rightElbow.rotation.y = rElbowY || 0;
      }
      if (rightWrist) {
        rightWrist.rotation.x = rWristX || 0;
        rightWrist.rotation.y = rWristY || 0;
        rightWrist.rotation.z = rWristZ || 0;
      }
    }

    // --- Spine, Neck & Head Stabilization ---
    let effSpineLean = spineLean - 0.14 * crouchW * activeLeanScale;
    let effSpineTwist =
      locoSpineTwist +
      (fpLookActive ? fpLookSpineTwist : 0) * (1 - activeBlend);
    let effSpineRoll = spineRoll;

    if (rBlend > 1e-4) {
      const rubbleSpineLean =
        -0.46 * rCrouch + 0.055 * rCarry - 0.04 * rEffort * rCrouch;
      effSpineLean = lerp(
        effSpineLean,
        rubbleSpineLean,
        clamp(Math.max(rCrouch * 1.15, rCarry * 0.85), 0, 1)
      );
      effSpineTwist *= 1 - 0.62 * rCarry;
      effSpineRoll = lerp(effSpineRoll, 0.025 * rCrouch, rCrouch);
    }
    if (fBlend > 1e-4) {
      const furnSpineLean =
        lerp(-0.68, -0.34, fHeightNorm) * fCrouch -
        0.08 * Math.max(0, fPushSign) * fBrace +
        0.12 * Math.max(0, -fPushSign) * fBrace -
        0.03 * fEffort;
      effSpineLean = lerp(
        effSpineLean,
        furnSpineLean,
        clamp(Math.max(fCrouch * 1.15, fBrace * 0.94), 0, 1)
      );
      effSpineTwist =
        effSpineTwist * (1 - 0.55 * fBrace) - 0.11 * fStrafeSign * fBrace;
      effSpineRoll = lerp(
        effSpineRoll,
        -0.055 * fStrafeSign * fBrace + 0.018 * strideCos * loco * fBrace,
        fBlend
      );
    }
    if (pBlend > 1e-4) {
      const pipesSpineLean =
        -0.44 * pCrouch + 0.05 * pCarry - 0.035 * pEffort * pCrouch;
      effSpineLean = lerp(
        effSpineLean,
        pipesSpineLean,
        clamp(Math.max(pCrouch * 1.15, pCarry * 0.85), 0, 1)
      );
      effSpineTwist =
        effSpineTwist * (1 - 0.6 * pCarry) - this._pipesPlaceTurn * 0.58;
      effSpineRoll = lerp(effSpineRoll, 0.02 * pCrouch, pCrouch);
    }
    if (srBlend > 1e-4) {
      const srWrapCosSpine = Math.cos(srWrapPhase);
      const srWrapSinSpine = Math.sin(srWrapPhase);
      const srWrapEnvSpine = clamp(
        srReach * (1 - srTension * 0.65) * (1 - srSmooth * 0.75),
        0,
        1
      );
      const srSmoothRubSpine = Math.sin(srWrapPhase * 1.5) * 0.14 * srSmooth;
      const srSpineLean =
        -0.22 * srReach - 0.04 * srEffort + 0.05 * srTension;
      effSpineLean = lerp(effSpineLean, srSpineLean, srBlend);
      effSpineTwist = lerp(
        effSpineTwist,
        0.05 * srWrapSinSpine * srWrapEnvSpine - 0.04 * srTension,
        srBlend
      );
      effSpineRoll = lerp(
        effSpineRoll,
        0.02 * srBlend + 0.025 * srSmoothRubSpine + 0.005 * srWrapCosSpine * srWrapEnvSpine,
        srBlend
      );
    }
    if (ewBlend > 1e-4) {
      const ewSpineLean =
        -0.18 * ewReach - 0.08 * ewPull - 0.04 * ewEffort;
      effSpineLean = lerp(effSpineLean, ewSpineLean, ewBlend);
      effSpineTwist = lerp(
        effSpineTwist,
        0.07 * ewReach - 0.11 * ewPull,
        ewBlend
      );
      effSpineRoll = lerp(
        effSpineRoll,
        -0.025 * ewReach - 0.035 * ewPull,
        ewBlend
      );
    }
    if (fgBlend > 1e-4) {
      const fgSpineLean = -0.68 * fgCrouch - 0.08 * fgSeat - 0.04 * fgEffort;
      effSpineLean = lerp(effSpineLean, fgSpineLean, fgBlend);
      effSpineTwist = lerp(effSpineTwist, 0.09 * fgBoltWave * fgBolt, fgBlend);
      effSpineRoll = lerp(effSpineRoll, 0.035 * fgBoltWave * fgBolt, fgBlend);
    }
    if (wcBlend > 1e-4) {
      const wcSpineLean = -0.52 * wcCrouch + 0.16 * wcLift - 0.04 * wcEffort;
      effSpineLean = lerp(effSpineLean, wcSpineLean, wcBlend);
      effSpineTwist = lerp(
        effSpineTwist,
        0.54 * wcCarryTurn + 0.12 * wcSweepWave,
        wcBlend
      );
      effSpineRoll = lerp(
        effSpineRoll,
        0.045 * wcCarryTurn + 0.025 * wcSweepWave,
        wcBlend
      );
    }
    if (wtBlend > 1e-4) {
      const wtSpineLean = -0.46 * wtCrouch - 0.14 * wtHeave - 0.05 * wtEffort;
      effSpineLean = lerp(effSpineLean, wtSpineLean, wtBlend);
      effSpineTwist = lerp(
        effSpineTwist,
        0.48 * wtShiftTurn + 0.14 * wtSweepWave,
        wtBlend
      );
      effSpineRoll = lerp(
        effSpineRoll,
        0.055 * wtShiftTurn + 0.03 * wtSweepWave,
        wtBlend
      );
    }
    if (smBlend > 1e-4) {
      const smSpineLean = -0.58 * smCrouch - 0.16 * smHeave - 0.05 * smEffort;
      effSpineLean = lerp(effSpineLean, smSpineLean, smBlend);
      effSpineTwist = lerp(
        effSpineTwist,
        0.54 * smShiftTurn + 0.16 * smSweepWave,
        smBlend
      );
      effSpineRoll = lerp(
        effSpineRoll,
        0.068 * smShiftTurn + 0.032 * smSweepWave,
        smBlend
      );
    }
    if (ductBlend > 1e-4) {
      const ductSpineLean = -0.78 * ductCrouch - 0.14 * ductHeave - 0.05 * ductEffort;
      effSpineLean = lerp(effSpineLean, ductSpineLean, ductBlend);
      effSpineTwist = lerp(
        effSpineTwist,
        0.46 * ductShiftTurn + 0.15 * ductSweepWave,
        ductBlend
      );
      effSpineRoll = lerp(
        effSpineRoll,
        0.058 * ductShiftTurn + 0.028 * ductSweepWave,
        ductBlend
      );
    }

    if (cbBlend > 1e-4) {
      const cbSpineLean =
        -0.34 * cbCrouch -
        0.06 * Math.max(cbRightReach, cbLeftReach) +
        cbBreath;
      const cbSpineTwist =
        clamp(cbLookOutYaw, -1.5, 1.5) * 0.06 +
        cbHeadScan * 0.2 -
        0.1 * cbRightPull +
        0.08 * cbLeftPull;
      const cbSpineRoll =
        0.035 * cbRightPull - 0.03 * cbLeftPull - 0.015 * cbTuck;
      effSpineLean = lerp(effSpineLean, cbSpineLean, cbBlend);
      effSpineTwist = lerp(effSpineTwist, cbSpineTwist, cbBlend);
      effSpineRoll = lerp(effSpineRoll, cbSpineRoll, cbBlend);
    }
    if (epBlend > 1e-4) {
      const epNonLockSpine = 1 - 0.96 * epBarLock;
      const epSpineLean =
        -0.82 * epCrouch * (1 - 0.68 * epBarLock) -
        0.18 * epMantle -
        0.08 * epLandImpact -
        0.06 * epGrip * (1 - epPullUp) +
        epBreath;
      const epSpineTwist =
        (epHeadScan * 0.18 + 0.08 * epMantle) * epNonLockSpine;
      const epSpineRoll = 0.04 * epMantle * epNonLockSpine;
      effSpineLean = lerp(effSpineLean, epSpineLean, epBlend);
      effSpineTwist = lerp(effSpineTwist, epSpineTwist, epBlend);
      effSpineRoll = lerp(effSpineRoll, epSpineRoll, epBlend);
    }
    if (pcBlend > 1e-4) {
      const crawlCycle = Math.sin(pcCrawlPhase) * pcCrawlDrive;
      const pcSpineLean =
        -0.74 * pcCrouch -
        0.14 * pcCrawlDrive -
        0.05 * pcReach * (1 - pcCrawlDrive) +
        pcBreath;
      const pcSpineTwist =
        pcHeadScan * 0.22 - 0.16 * pcSweep * pcReach + 0.1 * crawlCycle;
      const pcSpineRoll = -0.04 * pcSweep * pcReach + 0.03 * crawlCycle;
      effSpineLean = lerp(effSpineLean, pcSpineLean, pcBlend);
      effSpineTwist = lerp(effSpineTwist, pcSpineTwist, pcBlend);
      effSpineRoll = lerp(effSpineRoll, pcSpineRoll, pcBlend);
    }
    if (machBlend > 1e-4) {
      const machSpineLean =
        -0.54 * (1 - 0.4 * machTuck) * machCrouch -
        0.18 * machRightReach * (1 - machCrouch * 0.55) +
        machBreath;
      const machSpineTwist =
        clamp(machLookOutYaw, -1.5, 1.5) * 0.1 +
        machHeadScan * 0.22 -
        0.1 * machRightPull;
      const machSpineRoll = 0.03 * machRightPull - 0.015 * machTuck;
      effSpineLean = lerp(effSpineLean, machSpineLean, machBlend);
      effSpineTwist = lerp(effSpineTwist, machSpineTwist, machBlend);
      effSpineRoll = lerp(effSpineRoll, machSpineRoll, machBlend);
    }
    if (fhBlend > 1e-4) {
      const fhSpineBase = lerp(
        -0.58 * fhCrouch,
        -0.18 * fhCrouch,
        fhLadderClimb
      );
      const fhSpineLean =
        fhSpineBase -
        0.24 * fhReach * (1 - fhTuck * 0.78) * (1 - fhLadderClimb) +
        fhBreath;
      const fhSpineTwist =
        fhHeadScan * 0.22 - 0.08 * fhPull * (1 - fhLadderClimb);
      const fhSpineRoll =
        0.025 * fhPull - 0.01 * fhTuck + 0.03 * fhLadderStep * fhLadderClimb;
      effSpineLean = lerp(effSpineLean, fhSpineLean, fhBlend);
      effSpineTwist = lerp(effSpineTwist, fhSpineTwist, fhBlend);
      effSpineRoll = lerp(effSpineRoll, fhSpineRoll, fhBlend);
    }
    if (ssBlend > 1e-4) {
      const tuckK = clamp(ssTuck, 0, 1);
      const ssSpineLean =
        lerp(-0.48, -0.34, tuckK) * ssCrouch -
        0.07 * Math.max(ssSweep, ssBrace) * (1 - tuckK * 0.7) +
        ssBreath;
      const ssClampedLookOut = clamp(ssLookOutYaw, -1.35, 1.35);
      const ssSpineTwist =
        ssShoulderAngle +
        ssClampedLookOut * 0.08 +
        ssHeadScan * 0.22 -
        0.1 * ssSweep * ssReach;
      const ssSpineRoll = 0.045 * ssShoulderAngle - 0.025 * ssSweep * ssReach;
      effSpineLean = lerp(effSpineLean, ssSpineLean, ssBlend);
      effSpineTwist = lerp(effSpineTwist, ssSpineTwist, ssBlend);
      effSpineRoll = lerp(effSpineRoll, ssSpineRoll, ssBlend);
    }
    if (waBlend > 1e-4) {
      const waSpineLean = -0.14 * waCrouch + waBreath;
      const waSpineTwist = waHeadScan * 0.24;
      const waSpineRoll = -0.01 * waSettle;
      effSpineLean = lerp(effSpineLean, waSpineLean, waBlend);
      effSpineTwist = lerp(effSpineTwist, waSpineTwist, waBlend);
      effSpineRoll = lerp(effSpineRoll, waSpineRoll, waBlend);
    }
    if (hcBlend > 1e-4) {
      const hcSpineLean =
        -0.1 * hcCrouch - 0.14 * hcReach * (1 - hcSettle) + hcBreath;
      const hcSpineTwist = hcHeadScan * 0.24;
      const hcSpineRoll = -0.01 * hcSettle;
      effSpineLean = lerp(effSpineLean, hcSpineLean, hcBlend);
      effSpineTwist = lerp(effSpineTwist, hcSpineTwist, hcBlend);
      effSpineRoll = lerp(effSpineRoll, hcSpineRoll, hcBlend);
    }
    if (fpHazardCalib > 1e-4 && effSpineLean < 0) {
      const calSpineLean = Math.max(-0.28, effSpineLean * 0.54);
      effSpineLean = lerp(effSpineLean, calSpineLean, fpHazardCalib);
    }
    if (fpHidingCalib > 1e-4 && effSpineLean < 0) {
      const calHidingSpineLean = Math.max(-0.34, effSpineLean * 0.65);
      effSpineLean = lerp(effSpineLean, calHidingSpineLean, fpHidingCalib);
    }

    if (spine) {
      if (spine.position) {
        spine.position.y =
          this._restSpineY +
          idleBreathChest * cfg.idleChestBreathLift * idleWeight;
      }
      spine.rotation.x = effSpineLean || 0;
      spine.rotation.y = effSpineTwist || 0;
      spine.rotation.z = effSpineRoll || 0;
    }

    if (!skipHeadAndNeck) {
      const totalLean = effPelvisX + effSpineLean;
      const totalYaw = effPelvisY + effSpineTwist;
      const totalRoll = effPelvisZ + effSpineRoll;
      const fpNeckLookFollow = fpEmbodiedActive
        ? fpLookYawDelta * 0.25 * (1 - activeBlend)
        : 0;
      const stepNod =
        doubleBounce * lerp(0.008, 0.012, sprintRatio) * loco * secondaryScale;
      const activeGazeDown = Math.max(
        rGazeDown,
        fGazeDown,
        pGazeDown,
        srGazeDown,
        ewGazeDown,
        fgGazeDown,
        wcGazeDown,
        wtGazeDown,
        smGazeDown,
        ductGazeDown
      );

      const gazeDownNeck =
        -0.18 * activeGazeDown -
        0.08 * cbCrouch +
        0.24 * epGazePitch * epBlend +
        0.22 * pcGazePitch * pcBlend +
        0.2 * machGazePitch * machBlend -
        0.04 * waCrouch * waBlend +
        (0.06 * hcReach - 0.04 * hcCrouch) * hcBlend +
        0.22 * fhGazePitch * fhBlend +
        (0.2 * ssGazePitch - 0.06 * ssCrouch) * ssBlend;
      const gazeDownHead =
        -0.26 * activeGazeDown -
        0.1 * cbCrouch +
        0.34 * epGazePitch * epBlend +
        0.32 * pcGazePitch * pcBlend +
        0.28 * machGazePitch * machBlend -
        0.06 * waCrouch * waBlend +
        (0.08 * hcReach - 0.05 * hcCrouch) * hcBlend +
        0.3 * fhGazePitch * fhBlend +
        (0.28 * ssGazePitch - 0.08 * ssCrouch) * ssBlend;

      const cbClampedLookOut = clamp(cbLookOutYaw, -1.5, 1.5);
      const machClampedLookOut = clamp(machLookOutYaw, -1.5, 1.5);
      const ssClampedLookOut = clamp(ssLookOutYaw, -1.35, 1.35);
      const cbNeckYaw =
        (cbClampedLookOut * 0.32 + cbHeadScan * 0.42) * cbBlend +
        epHeadScan * 0.42 * epBlend +
        pcHeadScan * 0.42 * pcBlend +
        (machClampedLookOut * 0.34 + machHeadScan * 0.42) * machBlend +
        waHeadScan * 0.42 * waBlend +
        hcHeadScan * 0.42 * hcBlend +
        fhHeadScan * 0.42 * fhBlend +
        (ssClampedLookOut * 0.34 + ssHeadScan * 0.42) * ssBlend;
      const cbHeadYaw =
        (cbClampedLookOut * 0.48 + cbHeadScan * 0.68) * cbBlend +
        epHeadScan * 0.68 * epBlend +
        pcHeadScan * 0.68 * pcBlend +
        (machClampedLookOut * 0.52 + machHeadScan * 0.68) * machBlend +
        waHeadScan * 0.68 * waBlend +
        hcHeadScan * 0.68 * hcBlend +
        fhHeadScan * 0.68 * fhBlend +
        (ssClampedLookOut * 0.52 + ssHeadScan * 0.68) * ssBlend;

      if (neck) {
        neck.rotation.x =
          (-totalLean * 0.42 -
            idleBreathChest * 0.008 * idleWeight +
            stepNod * 0.4 +
            0.05 * crouchW +
            gazeDownNeck) ||
          0;
        neck.rotation.y =
          (-totalYaw * 0.46 + cbNeckYaw + fpNeckLookFollow) || 0;
        neck.rotation.z = (-totalRoll * 0.46) || 0;
      }
      if (head) {
        head.rotation.x =
          (-totalLean * (cfg.headCounterPitchFactor * 0.85) +
            idleBreathChest * 0.006 * idleWeight +
            stepNod * 0.6 +
            0.04 * crouchW +
            gazeDownHead) ||
          0;
        head.rotation.y =
          (-totalYaw * 0.46 +
            cbHeadYaw +
            idleHeadScan * (1 - activeBlend * 0.8) +
            fpNeckLookFollow) ||
          0;
        head.rotation.z =
          (-totalRoll * 0.46 + idleHeadTilt * (1 - activeBlend * 0.8)) ||
          0;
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
