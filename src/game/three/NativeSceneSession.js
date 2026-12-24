import * as THREE from 'three';
import {
  FLARE_ADS_FOV_REDUCTION_DEG,
  FLARE_ADS_REDUCED_MOTION_FOV_DEG,
  FLARE_AIM_IN_RATE,
  FLARE_AIM_OUT_RATE,
  FLARE_AIM_LOOKAHEAD_DISTANCE,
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
  normalizeFlareEnemyType,
  resolveEnemyIncapacitationDuration,
  resolveFlareAmmoCap,
} from '../mechanics/flareGunConfig';
import { resolveSweptFlareStep } from '../mechanics/flareProjectilePhysics';
import { ENEMY_STATES, ENEMY_TYPES } from './EnemyAgent';
import {
  HIDING_SPOT_CONFIG,
  HIDING_SPOT_TYPES,
  resolveHidingCameraPose,
} from '../mechanics/hidingConfig';
import { HidingControllerEngineBridge } from './hiding/HidingControllerEngineBridge';
import { HidingInteractionCoordinator } from './hiding/HidingInteractionCoordinator';
import {
  DEFAULT_MAX_BATTERY,
  FLASHLIGHT_DRAIN_RATE_PER_SEC,
  FLASHLIGHT_FP_POSITION,
  FLASHLIGHT_FP_TARGET_POSITION,
  FLASHLIGHT_RECHARGE_RATE_PER_SEC,
  FLASHLIGHT_SHADOW_SETTINGS,
  FLASHLIGHT_TP_POSITION,
  FLASHLIGHT_TP_TARGET_POSITION,
  HIDING_EXPOSURE_DECAY_RATE,
  HIDING_LEAK_PROMPT,
  INITIAL_FLASHLIGHT_ACTIVE,
  buildFlashlightHudSnapshot,
  clampBattery,
  computeFlashlightIntensity,
  isFlashlightLit,
  resolveFlashlightShadowIntervalMs,
  resolveFlashlightShadowMapSize,
  resolveFlashlightThirdPersonHeight,
  resolveMaxBattery,
  shouldPublishFlashlightHudSnapshot,
} from '../mechanics/flashlightConfig';
import { CameraRig, THIRD_PERSON_CAMERA_MODES } from './CameraRig';
import {
  DEFAULT_PLAYER_MOVEMENT_CONFIG,
  PLAYER_ROTATION_MODES,
  PlayerController,
} from './PlayerController';
import { createExpoWebGLRenderer } from './glRendererAdapter';
import {
  areMazeScenePresetTexturesCached,
  buildMazeScene,
  buildMazeSceneAsync,
} from './buildMazeScene';
import {
  DEFAULT_PLAYER_MODEL_CONFIG,
  FP_EMBODIED_BODY_REAR_OFFSET,
  PLAYER_PRESENTATION_MODES,
  resolvePlayerStartOrientation,
} from './buildPlayer';
import {
  COLLECTIBLE_CONFIG,
  COLLECTIBLE_TYPES,
} from '../mechanics/collectiblesConfig';
import {
  CAMERA_MODES,
  FRAME_LOOP_DEFAULTS,
  computeAdaptiveFov,
  normalizeCameraMode,
  resolveRenderConfig,
} from './renderConfig';
import {
  buildShaderCompileSignature,
  buildVisualConfigSignature,
  hasPendingVisualConfigChange,
  prepareMazeSwapConfig,
  resolveStagedHighFirstFrameConfig,
} from './session/visualConfigSignatures';
import {
  applyBatteryValue,
  canToggleFlashlightState,
  resolveFlashlightActiveState,
  stepFlashlightBatteryState,
} from './session/flashlightBatteryController';
import {
  createMinimapTelemetryState,
  evaluateMinimapPublishGate,
  populateMinimapFrameScratch,
  resetMinimapTelemetryState,
  shouldSkipStationaryMinimapPublish,
} from './session/minimapTelemetry';
import {
  populateDuctClearingStageAudioEvent,
  populateHazardInteractionAudioEvent,
  populateStopDuctAudioEvent,
  safeInvokeAudioCallback,
} from './session/sessionAudioCoordinator';
import {
  cancelAnimationFrameHandle,
  computeClampedFrameDelta,
  scheduleAnimationFrameHandle,
} from './session/frameScheduler';
import {
  createPerformanceDiagnostics,
  safePerfNow,
} from './session/performanceDiagnostics';
import {
  acquireSharedPools,
  releaseSharedPools,
  yieldToEventLoop,
} from './sharedResources';
import {
  buildStaminaHudSnapshot,
  shouldPublishStaminaHudSnapshot,
} from './staminaHudUtils';
import { PLAYER_RADIUS, worldToGrid } from '../world/worldCoords';
import { computeMinimapHazardsStateMeta } from '../mechanics/minimap';
import {
  hasLineOfSightInMaze,
  resolveSafePushOut,
  resolveSafeSpawnPosition,
} from '../world/gridCollision';
import { hasUnobstructedPropVisionLineOfSight } from '../world/propCollision';
import {
  EXTRACTION_SEQUENCE_STAGES,
  SPAWN_SEQUENCE_STAGES,
} from '../engine/spawnSequenceStages';
import {
  ELEVATOR_TRANSITION_PHASES,
  easeElevatorDoorProgress,
} from '../engine/elevatorLevelTransition';
import { computeInterLevelArrivalCameraPose } from '../engine/levelArrivalSequence';
import { ELEVATOR_AUDIO_CUES } from '../audio/ElevatorAudioController';
import { ElevatorExitSequence } from '../sequences/ElevatorExitSequence';
import { ElevatorExtractionSequence } from '../sequences/ElevatorExtractionSequence';
import {
  GAME_MODES,
  buildSandboxRuntimePayload,
  isSandboxSession,
} from '../sandbox/sandboxSession';
import { HORROR_EVENT_TYPES, HorrorDirector } from './HorrorDirector';
import { HAZARD_TYPES } from '../generation/hazardTypes';
import {
  CeilingRubbleController,
  ElectricalWiringController,
  FallingPipesController,
  FallingSuspendedMachineryController,
  FallingVentilationDuctController,
  FallingWaterTankController,
  FloorGrateController,
  RUBBLE_HANDLING_CONSTANTS,
  RottenFurnitureController,
  SteamRepairController,
  WallCollapseController,
} from './hazards/controllers';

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

// Minimap telemetry constants now live in ./session/minimapTelemetry.js

const WRAITH_HIDING_DENIAL_MESSAGE = "WRAITH IS NEARBY — YOU CAN'T HIDE!";
const PHANTOM_HIDING_DENIAL_MESSAGE =
  "PHANTOM HAS DETECTED YOU — YOU CAN'T HIDE!";
const REVENANT_HIDING_DENIAL_MESSAGE =
  "REVENANT HAS SPOTTED YOU — YOU CAN'T HIDE!";
const FLARE_IMPACT_ENEMY_SCALE = 1.65;
const FLARE_IMPACT_ENV_SCALE = 1.0;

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

    const rawInitialGameplay = options.initialGameplayState || null;
    this._onStaminaChange =
      typeof options.onStaminaChange === 'function' ? options.onStaminaChange : null;
    this._onFlashlightChange =
      typeof options.onFlashlightChange === 'function'
        ? options.onFlashlightChange
        : null;
    this._pendingRestoredIncapacitatedEnemies =
      Array.isArray(rawInitialGameplay?.restoredIncapacitatedEnemies) &&
      rawInitialGameplay.restoredIncapacitatedEnemies.length > 0
        ? rawInitialGameplay.restoredIncapacitatedEnemies
        : null;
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
    this._onMinimapFrame =
      typeof options.onMinimapFrame === 'function'
        ? options.onMinimapFrame
        : null;
    this._onFirstFrame =
      typeof options.onFirstFrame === 'function' ? options.onFirstFrame : null;
    this._onCollectiblePickup =
      typeof options.onCollectiblePickup === 'function'
        ? options.onCollectiblePickup
        : null;
    this._onKeycardPickup =
      typeof options.onKeycardPickup === 'function'
        ? options.onKeycardPickup
        : null;
    this._onPickupRejected =
      typeof options.onPickupRejected === 'function'
        ? options.onPickupRejected
        : null;
    this._onExitReached =
      typeof options.onExitReached === 'function' ? options.onExitReached : null;
    this._onLockedExitAttempt =
      typeof options.onLockedExitAttempt === 'function'
        ? options.onLockedExitAttempt
        : null;
    this._onPlayerCellChange =
      typeof options.onPlayerCellChange === 'function'
        ? options.onPlayerCellChange
        : null;
    this._onSpawnSequenceChange =
      typeof options.onSpawnSequenceChange === 'function'
        ? options.onSpawnSequenceChange
        : null;
    this._onExtractionSequenceChange =
      typeof options.onExtractionSequenceChange === 'function'
        ? options.onExtractionSequenceChange
        : null;
    this._onExtractionComplete =
      typeof options.onExtractionComplete === 'function'
        ? options.onExtractionComplete
        : null;
    this._onElevatorAudioEvent =
      typeof options.onElevatorAudioEvent === 'function'
        ? options.onElevatorAudioEvent
        : null;
    this._onFurnitureCue =
      typeof options.onFurnitureCue === 'function'
        ? options.onFurnitureCue
        : null;
    this._onHidingAudioEvent =
      typeof options.onHidingAudioEvent === 'function'
        ? options.onHidingAudioEvent
        : null;
    this._onEnemyAudioFrame =
      typeof options.onEnemyAudioFrame === 'function'
        ? options.onEnemyAudioFrame
        : null;
    this._onEnemyAudioEvent =
      typeof options.onEnemyAudioEvent === 'function'
        ? options.onEnemyAudioEvent
        : null;
    this._onHazardAudioFrame =
      typeof options.onHazardAudioFrame === 'function'
        ? options.onHazardAudioFrame
        : null;
    this._onHazardAudioEvent =
      typeof options.onHazardAudioEvent === 'function'
        ? options.onHazardAudioEvent
        : null;
    this._onPlayerDamage =
      typeof options.onPlayerDamage === 'function'
        ? options.onPlayerDamage
        : null;
    this._onHidingDenied =
      typeof options.onHidingDenied === 'function'
        ? options.onHidingDenied
        : null;
    this._onHorrorEvent =
      typeof options.onHorrorEvent === 'function' ? options.onHorrorEvent : null;
    this._onHorrorEventEnd =
      typeof options.onHorrorEventEnd === 'function'
        ? options.onHorrorEventEnd
        : null;
    this._onHorrorEventCancel =
      typeof options.onHorrorEventCancel === 'function'
        ? options.onHorrorEventCancel
        : null;
    this._onHorrorCue =
      typeof options.onHorrorCue === 'function' ? options.onHorrorCue : null;
    this._onContextLost =
      typeof options.onContextLost === 'function' ? options.onContextLost : null;
    this._onError =
      typeof options.onError === 'function' ? options.onError : null;

    this._skipSpawnSequence = Boolean(options.skipSpawnSequence);
    this._skipExtractionSequence = Boolean(options.skipExtractionSequence);
    this._elevatorExitSequence = new ElevatorExitSequence(
      options.spawnSequenceConfig || undefined
    );
    this._elevatorExtractionSequence = new ElevatorExtractionSequence(
      options.extractionSequenceConfig || undefined
    );
    this._hasCompletedExtractionThisRun = false;
    this._extractionCompleteEmitted = false;
    this._pendingExtractionCell = null;
    this._lastEmittedSpawnSeqKey = null;
    this._lastEmittedExtractionSeqKey = null;
    this._shaftDarknessApplied = false;
    this._isSwappingMaze = false;
    this._mazeSwapVersion = 0;
    this._activeSeqYaw = null;
    this._activeSceneRunId = options.runId ?? 0;
    this._pendingInitVersion = 0;
    this._pendingSceneReplacement = null;

    this._elevatorSeqInstanceToken = 0;
    this._startDescentCueFired = false;
    this._startImpactCueFired = false;
    this._pendingClearedThisSpawn = false;
    this._extractionDoorsCloseCueFired = false;
    this._extractionLockPauseCueFired = false;
    this._extractionDepartCueFired = false;

    this._levelTransitionState = {
      active: false,
      phase: ELEVATOR_TRANSITION_PHASES.IDLE,
      doorProgress: 0,
      doorsOpenDurationMs: 560,
      openingElapsedMs: 0,
      fromLevel: 1,
      toLevel: 2,
      transitionId: 0,
    };
    this._arrivalState = {
      active: false,
      phase: 'idle',
      entryPath: null,
      level: 1,
      runId: null,
    };
    this._interLevelArrivalPoseScratch = {
      active: false,
      backOffset: 0,
      eyeOffsetY: 0,
      pitchOffset: 0,
      followDistanceCap: null,
      shoulderWeight: 1,
      handoffProgress: 1,
    };

    this.isDisposed = false;
    this._initialized = false;
    this._initializing = false;
    this._paused = Boolean(options.initialPaused);
    this._isGameOver = Boolean(options.isGameOver);
    this._hasWon = Boolean(options.hasWon);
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

    this._frameTimingScratch = {
      isLoopFrame: false,
      frameStartMs: 0,
      frameTotalMs: 0,
      simulationTotalMs: 0,
      playerAndPhysicsMs: 0,
      mazeControllerMs: 0,
      hazardControllerMs: 0,
      enemyManagerMs: 0,
      minimapHudPublishMs: 0,
      renderTotalMs: 0,
      sceneRenderMs: 0,
      presentPassMs: 0,
      presentFrameMs: 0,
    };
    this._activeFrameTimingScratch = null;
    this._perfDiagnostics = createPerformanceDiagnostics({
      enabled: options.enablePerformanceDiagnostics,
      runId: this._activeSceneRunId,
      presetId: this._renderConfig.presetId,
      pixelRatioCap: this._renderConfig.pixelRatioCap,
    });
    this._perfInitToken = 0;
    this._perfInitCycleStartMs = Number.isFinite(options.perfGlMountStartMs)
      ? options.perfGlMountStartMs
      : safePerfNow();
    this._perfAwaitingFirstValidFrame = false;
    if (this._perfDiagnostics.enabled) {
      this._perfDiagnostics.attachAsActive();
      this._perfInitToken = this._perfDiagnostics.beginInitCycle('cold_start', {
        runId: this._activeSceneRunId,
        presetId: this._renderConfig.presetId,
        pixelRatioCap: this._renderConfig.pixelRatioCap,
      });
      this._perfAwaitingFirstValidFrame = true;
      if (
        Number.isFinite(options.perfGlMountStartMs) &&
        Number.isFinite(options.perfGlContextCreatedMs)
      ) {
        this._perfDiagnostics.recordGlMountToContext(
          options.perfGlMountStartMs,
          options.perfGlContextCreatedMs
        );
      } else {
        this._perfDiagnostics.markInitStageSpan('glMountToContext', null, null, {
          token: this._perfInitToken,
          status: 'skipped',
          detail: 'no mount timestamp provided',
        });
      }
    }

    // Monotonic preset/visual reconfiguration coalescing & deferral state
    this._configGeneration = 0;
    this._pendingVisualConfig = null;
    this._applyingVisualConfig = false;
    this._appliedVisualSignature = null;
    this._appliedPresetId = null;
    this._appliedPixelRatioCap = null;
    this._lastCompiledShaderSignature = null;
    this._liveConfigDebounceTimer = null;
    this._preuploadedTextures = typeof WeakSet === 'function' ? new WeakSet() : null;
    this._stagedHighPending = false;
    this._flashlightShadowActivated = false;
    this._flashlightShadowPrewarmToken = 0;
    this._flashlightShadowPrewarmInFlight = false;
    this._flashlightShadowPrewarmTargetKey = null;
    this._flashlightShadowPrewarmedKey = null;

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

    // Reusable zero-allocation minimap frame payload & collectible/exit tracking
    this._minimapFrameScratch = {
      maze: null,
      playerGridCell: { row: 1, col: 1 },
      playerWorldPos: { x: 0, y: 0, z: 0 },
      yaw: 0,
      enemies: null,
      hazards: null,
      hazardManager: null,
    };
    this._minimapHazardMetaScratch = { count: 0, signature: 0 };
    this._minimapTelemetry = createMinimapTelemetryState();
    this._minimapDirty = true;
    this._currCellScratch = { row: 1, col: 1 };
    this._lastEmittedCellRow = -1;
    this._lastEmittedCellCol = -1;
    this._prevPlayerPosScratch = { x: 0, y: 0, z: 0 };
    this._midPlayerPosScratch = { x: 0, y: 0, z: 0 };
    this._currPlayerPosScratch = { x: 0, y: 0, z: 0 };
    this._lastEmittedCellKey = null;
    this._lastRejectedNotifyById = new Map();
    this._rejectedProximityById = new Map();
    this._pendingItemPickups = new Map();
    this._pendingKeycardPickups = new Map();
    this._inLockedExitZone = false;
    this._lastLockedExitAttemptMs = 0;
    const initMaze = this.mazeSceneData?.maze ?? null;
    this._isSandboxMode = false;
    this._gameMode = GAME_MODES.STANDARD;
    this._sandboxConfig = null;
    this._sandboxSummary = null;
    this._devBrightnessOverride = false;
    this._savedLightingState = null;
    this._syncSandboxMetadata(initMaze, options.sandboxConfig);
    this._gameplayState = {
      health: Number.isFinite(options.initialGameplayState?.health)
        ? options.initialGameplayState.health
        : 100,
      maxHealth: Number.isFinite(options.initialGameplayState?.maxHealth)
        ? options.initialGameplayState.maxHealth
        : 100,
      objectivesEnabled:
        typeof options.initialGameplayState?.objectivesEnabled === 'boolean'
          ? options.initialGameplayState.objectivesEnabled
          : initMaze?.objectivesEnabled !== false,
      isExitLocked:
        typeof options.initialGameplayState?.isExitLocked === 'boolean'
          ? options.initialGameplayState.isExitLocked
          : Boolean(
              initMaze &&
                initMaze.objectivesEnabled !== false &&
                Array.isArray(initMaze.keycards) &&
                initMaze.keycards.length > 0
            ),
      activeEffects: options.initialGameplayState?.activeEffects || null,
    };
    this._initialGameplayStateToSync =
      rawInitialGameplay &&
      typeof rawInitialGameplay === 'object' &&
      (Array.isArray(rawInitialGameplay.items) ||
        Array.isArray(rawInitialGameplay.keycards) ||
        Array.isArray(rawInitialGameplay.echoPath) ||
        typeof rawInitialGameplay.isExitLocked === 'boolean' ||
        typeof rawInitialGameplay.objectivesEnabled === 'boolean')
        ? {
            ...this._gameplayState,
            items: rawInitialGameplay.items,
            keycards: rawInitialGameplay.keycards,
            echoPath: rawInitialGameplay.echoPath,
            maze: rawInitialGameplay.maze,
            ...(this._initialSnapshot?.weapon
              ? {}
              : {
                  flareAmmo: rawInitialGameplay.flareAmmo,
                  maxFlareAmmo: rawInitialGameplay.maxFlareAmmo,
                }),
          }
        : null;

    // Authoritative Player Flashlight ("Character Torch") & battery state
    this._flashlightActive = INITIAL_FLASHLIGHT_ACTIVE;
    this._maxBattery = resolveMaxBattery(
      options.maxBattery ?? DEFAULT_MAX_BATTERY
    );
    this._battery = clampBattery(
      options.initialBattery ?? this._maxBattery,
      this._maxBattery
    );
    this._batteryDrainRate = FLASHLIGHT_DRAIN_RATE_PER_SEC;
    this._batteryRechargeRate = FLASHLIGHT_RECHARGE_RATE_PER_SEC;
    this._flashlightHudScratch = buildFlashlightHudSnapshot({
      active: this._flashlightActive,
      battery: this._battery,
      maxBattery: this._maxBattery,
      isGameOver: this._isGameOver,
      hasWon: this._hasWon,
    });
    this._lastPublishedFlashlight = null;
    this._lastFlashlightPublishMs = 0;
    this._flashlightShadowCache = {
      dirty: true,
      hasRendered: false,
      wasVisible: false,
      hadShadowMap: false,
      castShadow: false,
      mapSize: 0,
      lastLightX: NaN,
      lastLightY: NaN,
      lastLightZ: NaN,
      lastTargetX: NaN,
      lastTargetY: NaN,
      lastTargetZ: NaN,
      lastFov: 0,
      lastFar: 0,
      lastFocus: 0,
      lastCasterCount: 0,
      lastCasterHash: 0,
      lastShadowUpdateMs: -Infinity,
    };
    this._flashlightShadowCasterScratch = [];
    this._flashlightPlayerCasterScratch = { x: 0, y: 0, z: 0, ry: 0 };
    this._flashlightEvalScratch = {
      active: false,
      battery: 0,
      maxBattery: this._maxBattery,
      elapsedSec: 0,
      isGameOver: false,
      hasWon: false,
      reason: null,
    };

    // Authoritative Flare Gun weapon state machine
    this._equippedSlot = WEAPON_SLOTS.EMPTY_HANDS;
    this._weaponState = WEAPON_STATES.EMPTY_HANDS;
    this._maxFlareAmmo =
      Number.isFinite(options.initialGameplayState?.maxFlareAmmo) &&
      options.initialGameplayState.maxFlareAmmo > 0
        ? Math.max(0, Math.round(options.initialGameplayState.maxFlareAmmo))
        : MAX_FLARE_AMMO;
    this._flareAmmo = Number.isFinite(options.initialGameplayState?.flareAmmo)
      ? Math.max(
          0,
          Math.min(
            this._maxFlareAmmo,
            Math.round(options.initialGameplayState.flareAmmo)
          )
        )
      : Math.min(this._maxFlareAmmo, STARTING_FLARE_AMMO);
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
    this._lastWeaponHudCheck = null;

    // Special hiding / hazard / arrival / stealth camera & interaction states
    this._hidingInteraction = null;
    this._nearbyHidingSpot = null;
    this._hidingDenialFeedback = null;
    this._lastHidingInteractMs = -Infinity;
    this._hidingExposureState = {
      active: false,
      timeHiddenSec: 0,
      maxDurationSec: 22,
      warningRatio: 0.72,
      flashlightExposureRate: 0.45,
      flashlightDetectRange: 7.5,
      exposure: 0,
      warning: false,
      flashlightLeak: false,
      compromised: false,
    };
    this._hidingBridge = new HidingControllerEngineBridge(this);
    this._hidingCoordinator = new HidingInteractionCoordinator(this._hidingBridge);
    this._hidingSpotStepScratch = {
      flashlightActive: false,
      reducedMotion: false,
      playerWorldPos: null,
      propColliders: null,
    };
    this._hidingFindOptionsScratch = { propColliders: null };
    this._hazardInteraction = null;
    this._arrivalInteraction = null;
    this._stealthState = null;
    this._queuedCameraMode = null;
    this._lastPublishedSpecialState = null;
    this._fpHazardClearance = {
      eyeOffsetY: 0,
      rearCompZ: 0,
    };

    // P05 hazard interaction controllers & pre-allocated engine adapter scratches
    this._playerWorldPos = new THREE.Vector3(0, 0, 0);
    this._moveCollisionOptions = {
      radius: PLAYER_RADIUS,
      propColliders: null,
      allowStepOver: true,
      maxStepHeight: DEFAULT_PLAYER_MOVEMENT_CONFIG.maxStepHeight,
    };
    this._movementConfigScratch = {
      radius: PLAYER_RADIUS,
      walkSpeed: DEFAULT_PLAYER_MOVEMENT_CONFIG.walkSpeed,
      sprintSpeed: DEFAULT_PLAYER_MOVEMENT_CONFIG.sprintSpeed,
    };
    this._hazardInteractContextScratch = {
      playerWorldPos: this._playerWorldPos,
      playerGridCell: null,
      maze: null,
      propColliders: null,
      engine: this,
      ndc: null,
    };
    this.rubbleController = new CeilingRubbleController(this);
    this.furnitureController = new RottenFurnitureController(this);
    this.pipesController = new FallingPipesController(this);
    this.steamRepairController = new SteamRepairController(this);
    this.electricalWiringController = new ElectricalWiringController(this);
    this.floorGrateController = new FloorGrateController(this);
    this.wallCollapseController = new WallCollapseController(this);
    this.waterTankController = new FallingWaterTankController(this);
    this.suspendedMachineryController = new FallingSuspendedMachineryController(this);
    this.ventilationDuctController = new FallingVentilationDuctController(this);
    this._wasFloorGrateActiveForEye = false;
    this._wasWallCollapseActiveForEye = false;
    this._wasWaterTankActiveForEye = false;
    this._wasSuspendedMachineryActiveForEye = false;
    this._wasVentilationDuctActiveForEye = false;

    // Enemy AI, perception, sound propagation, combat damage & incapacitation state
    this.damageImmunityDuration = 1.1;
    this.damageImmunityTimer = 0;
    this.damageFeedbackTimer = 0;
    this.cameraShakeIntensity = 0;
    this._hadDamageShake = false;
    this._soundEvent = null;
    this._soundTimer = 0;
    this._nextSoundEventId = 0;
    this._lastHidingDenialNoticeTime = 0;
    this._lastIncapacitatedSyncKey = '';
    this._incapacitationEventSeq = 0;
    this._mazeGenerationToken = 0;
    this._handledEchoPulseIds = new Set();
    this._externalEnemyManager = null;

    // Embodied FP / visibility handoff / flashlight re-parenting state
    this._cameraVisibilityHandoff = {
      active: false,
      direction: null,
      postElapsed: 0,
    };
    this._playerPresentationMode = null;
    this._lastAppliedPresentationRig = null;
    this._lastAppliedSeparatedHead = null;
    this._fpHeadSeparatedVisible = false;
    this._fpWorldArmsHidden = false;
    this._tpWeaponSocketVisible = null;
    this._fpBodyYaw = 0;
    this._fpBodyCatchupActive = false;
    this._flashlightParentMode = null;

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
    this._flareEyePosScratch = new THREE.Vector3();
    this._flareCamRayStartScratch = new THREE.Vector3();
    this._flareCamRayEndScratch = new THREE.Vector3();
    this._flareMuzzleStartScratch = { x: 0, y: 0, z: 0 };
    this._flareMuzzleEndScratch = { x: 0, y: 0, z: 0 };
    this._enemyPlayerContextScratch = {
      playerWorldPos: null,
      playerGridCell: null,
      playerMotion: null,
      playerHidden: false,
      hidingSpot: null,
      activeEffects: null,
      soundEvent: null,
    };
    this._enemyRuntimeOptsScratch = {
      particlesEnabled: false,
      reducedMotion: false,
      highContrast: false,
    };
    this._enemyAudioListenerPosScratch = { x: 0, y: 0, z: 0 };
    this._enemyAudioFrameScratch = {
      dt: 0,
      nowMs: 0,
      listenerPos: this._enemyAudioListenerPosScratch,
      maze: null,
      enemies: null,
      attackHits: null,
      recoveredEnemies: null,
      horrorTensionLevel: 0,
      stamina: 100,
      maxStamina: 100,
      isExhausted: false,
      playerMoved: false,
      isSprinting: false,
    };
    this._hazardAudioListenerPosScratch = { x: 0, y: 0, z: 0 };
    this._hazardAudioWorldPosScratch = { x: 0, y: 0, z: 0 };
    this._hazardAudioListScratch = [];
    this._hazardAudioListManagerRef = null;
    this._hazardAudioListVersion = -1;
    this._hazardAudioHadHazards = false;
    this._hazardAudioFrameScratch = {
      dt: 0,
      nowMs: 0,
      listenerPos: this._hazardAudioListenerPosScratch,
      maze: null,
      hazards: this._hazardAudioListScratch,
      isSpawnSequenceActive: false,
      reducedMotion: false,
    };
    this._hazardAudioEventScratch = {
      action: null,
      interactionAction: null,
      hazardType: null,
      stage: null,
      immediate: false,
      worldPos: null,
      listenerPos: this._hazardAudioListenerPosScratch,
      maze: null,
      nowMs: 0,
    };
    const selfSession = this;
    this.audioEngine = {
      onHazardInteraction(action, hazardType = null, worldPos = null) {
        selfSession._emitHazardInteractionAudio(action, hazardType, worldPos);
      },
      onDuctClearingStage(stage = 'brace', worldPos = null) {
        selfSession._emitDuctClearingStageAudio(stage, worldPos);
      },
      stopDuctClearingCues(opts = {}) {
        return selfSession._emitStopDuctClearingAudio(opts);
      },
    };
    this._hazardVelocityScratch = { x: 0, z: 0 };
    this._hazardMoveDirScratch = { x: 0, z: 0 };
    this._hazardTraversalScratch = {
      grounded: true,
      verticalVelocity: 0,
      isTraversingPipe: false,
      activeColliderId: null,
      stepOverHeight: 0,
    };
    this._hazardPlayerContextScratch = {
      playerWorldPos: null,
      prevPlayerPos: null,
      playerVelocity: this._hazardVelocityScratch,
      playerMoveDir: this._hazardMoveDirScratch,
      playerGridCell: null,
      playerRadius: PLAYER_RADIUS,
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
    this._presentationFlagsScratch = {
      isFpMode: false,
      showingFullDuringFpHandoff: false,
      hidingDuringTpHandoff: false,
      effectiveTp: false,
      isSettledFp: false,
      isConcealed: false,
      hidePlayerMesh: false,
      useInteractionArms: false,
    };
    this._weaponVisScratch = { showFpRig: false, showTpWeapon: false };
    this._skipFlashlightSyncOpt = { skipFlashlightSync: true };
    this._skipShadowMatrixUpdateOpt = { skipMatrixUpdate: true };
    this._skipWorldMatrixUpdateOpt = { updateWorldMatrices: false };
    this._loopRenderOptionsScratch = { skipShadowMatrixUpdate: true };
    this._renderSceneSkipSyncOpt = { skipSurfaceSync: true };
    this._aimWeightOptionsScratch = { reducedMotion: false };
    this._playerUpdateOptionsScratch = {
      movementLocked: false,
      extraSpeedScale: 1,
    };
    this._mazeUpdateOptionsScratch = {
      paused: false,
      reducedMotion: false,
      highContrast: false,
      qualityPreset: this._renderConfig.presetId,
      playerPosition: null,
      cameraPosition: null,
      spiritLanternActive: false,
      flashlightActive: false,
      lightScale: 1,
      lightsUnderHorror: false,
      collectiblesSteppedExternally: true,
      hidingSpotsSteppedExternally: true,
    };
    this._horrorForwardScratch = { x: 0, z: -1 };
    this._horrorContextScratch = {
      playerWorldPos: null,
      playerForward: this._horrorForwardScratch,
      playerGridCell: null,
      suppressAutoEvents: false,
      health: 100,
      maxHealth: 100,
      elapsedTime: 0,
      enemies: null,
    };
    this._horrorTriggerContextScratch = {
      playerWorldPos: null,
      playerForward: this._horrorForwardScratch,
      playerGridCell: null,
      health: 100,
      maxHealth: 100,
      elapsedTime: 0,
      enemies: null,
    };
    this._horrorEnvConfig = {
      ambientIntensity: 0,
      hemiIntensity: 0,
      keyIntensity: 0,
      fillIntensity: 0,
    };
    this._horrorSyncLightScratch = {
      playerPosition: null,
      cameraPosition: null,
      spiritLanternActive: false,
      lightsUnderHorror: false,
      reducedMotion: false,
      highContrast: false,
      qualityPreset: this._renderConfig.presetId,
    };
    this._horrorEnvAdapter = {
      lights: null,
      config: this._horrorEnvConfig,
      onLightScaleChange: (scale) => {
        this._syncHorrorLightScaleImmediate(scale);
      },
    };
    this._horrorCueListenerPosScratch = { x: 0, y: 0, z: 0 };
    this._horrorCuePayloadScratch = {
      type: null,
      worldPos: null,
      meta: null,
      elapsedTime: 0,
      tensionLevel: 0,
      listenerPos: this._horrorCueListenerPosScratch,
      maze: null,
    };
    this.horrorDirector = new HorrorDirector({
      scene: null,
      environment: this._horrorEnvAdapter,
      maze: this.mazeSceneData?.maze ?? null,
      intensity: this._renderConfig.scareIntensity,
      visualScaresEnabled: this._renderConfig.visualScaresEnabled,
      reducedMotion: this._renderConfig.reducedMotion,
      onEvent: (payload) => this._emitHorrorCallback(this._onHorrorEvent, payload),
      onEventEnd: (payload) =>
        this._emitHorrorCallback(this._onHorrorEventEnd, payload),
      onEventCancel: (payload) =>
        this._emitHorrorCallback(this._onHorrorEventCancel, payload),
      onCue: (payload) => this._handleHorrorDirectorCue(payload),
    });
    this._collectibleUpdateOptionsScratch = {
      prevPlayerWorldPos: this._prevPlayerPosScratch,
      midPlayerWorldPos: null,
      onCollectKeycard: null,
      evaluatePickups: false,
      playerRadius: undefined,
      playerHeight: DEFAULT_PLAYER_MODEL_CONFIG.height,
      qualityPreset: this._renderConfig.presetId,
    };
    this._animatorMotionScratch = {
      moved: false,
      actualSpeed: 0,
      isSprinting: false,
      walkSpeed: 5.5,
      sprintSpeed: 9.0,
      isFirstPerson: false,
      isFirstPersonEmbodied: false,
      isFirstPersonConnectedBody: false,
      isHidingTransition: false,
      isHidingConcealed: false,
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
      metalCupboard: null,
      elevatedPlatform: null,
      pipeCrawlspace: null,
      machinery: null,
      wallAlcove: null,
      heavyCurtains: null,
      floorHatch: null,
      storageShelves: null,
      rubble: null,
      furniture: null,
      pipes: null,
      steamRepair: null,
      electricalNeutralize: null,
      floorGrate: null,
      wallCollapse: null,
      waterTank: null,
      suspendedMachinery: null,
      ventilationDuct: null,
    };

    try {
      const perf = this._perfDiagnostics;
      const perfEnabled = Boolean(perf && perf.enabled);
      if (perfEnabled) {
        perf.beginInitStage('rendererAndTargetInit', this._perfInitToken);
      }
      const initialRendererConfig =
        this._deferSceneBuild && this._renderConfig.presetId === 'high'
          ? this._resolveStagedHighFirstFrameConfig(this._renderConfig)
          : this._renderConfig;
      this.rendererAdapter = createExpoWebGLRenderer({
        gl: this.gl,
        renderConfig: initialRendererConfig,
        layoutWidth: options.layoutWidth || 0,
        layoutHeight: options.layoutHeight || 0,
        diagnostics: perfEnabled ? { enabled: true, perfNow: safePerfNow } : null,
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
      this.horrorDirector?.setScene?.(this.scene);

      this.camera = new THREE.PerspectiveCamera(
        computeAdaptiveFov(this._baseFov, this._aspect),
        this._aspect,
        this._renderConfig.camera.near,
        this._renderConfig.camera.far
      );
      this.camera.rotation.order = 'YXZ';
      // Scene must own camera so camera-parented FP weapon rig & FP flashlight render cleanly
      this.scene.add(this.camera);
      if (perfEnabled) {
        perf.endInitStage('rendererAndTargetInit', this._perfInitToken);
        perf.recordRendererStats(this.rendererAdapter?.getDiagnosticsSnapshot?.());
      }

      if (!this._deferSceneBuild) {
        const builtConfig = this._renderConfig;
        const initToken = this._perfInitToken;
        if (perfEnabled) {
          perf.markInitStageSpan('texturePreupload', null, null, {
            token: initToken,
            status: 'skipped',
            detail: 'sync build',
          });
        }
        const controller = buildMazeScene(
          this.scene,
          builtConfig,
          this.mazeSceneData,
          {
            renderer: this.renderer,
            onInitStageTiming: perfEnabled
              ? (stageKey, startMs, endMs) =>
                  this._recordBuildMazeInitStageTiming(
                    stageKey,
                    startMs,
                    endMs,
                    initToken
                  )
              : undefined,
            onFurnitureCue: (cuePayload) => this._emitFurnitureCue(cuePayload),
            onHidingAudioEvent: (audioPayload) =>
              this._dispatchSpotManagerAudioEvent(audioPayload),
            onFlareImpact: (swept, slot) =>
              this._handleFlareProjectileImpact(swept, slot),
          }
        );
        this._completeSceneSetup(controller, builtConfig);
      }
    } catch (error) {
      this.dispose();
      throw error;
    }
  }

  _buildVisualConfigSignature(config) {
    return buildVisualConfigSignature(config);
  }

  _buildShaderCompileSignature(config) {
    return buildShaderCompileSignature(config);
  }

  hasPendingVisualConfig() {
    return hasPendingVisualConfigChange(
      this._pendingVisualConfig,
      this._appliedVisualSignature
    );
  }

  _clearLiveConfigDebounce() {
    if (this._liveConfigDebounceTimer !== null) {
      clearTimeout(this._liveConfigDebounceTimer);
      this._liveConfigDebounceTimer = null;
    }
  }

  _resolveStagedHighFirstFrameConfig(targetConfig = null) {
    return resolveStagedHighFirstFrameConfig(
      targetConfig || this._renderConfig,
      this._renderConfigInput
    );
  }

  _recordBuildMazeInitStageTiming(stageKey, startMs, endMs, token = null) {
    const perf = this._perfDiagnostics;
    if (!perf || !perf.enabled) return;
    if (stageKey === 'sceneControllerCreate') {
      perf.recordInitStageSlice(
        'sceneAndControllerSetup',
        startMs,
        endMs,
        token
      );
      return;
    }
    perf.recordInitStageSlice(stageKey, startMs, endMs, token);
  }

  _completeSceneSetup(
    controller,
    builtConfig = null,
    { stagedHighActivation = false } = {}
  ) {
    if (this.isDisposed || !controller) return false;

    const perf = this._perfDiagnostics;
    const perfToken = this._perfInitToken;
    if (perf?.enabled) {
      perf.beginInitStage('sceneAndControllerSetup', perfToken);
    }

    const appliedConfig = builtConfig || this._renderConfig;
    const isStagedHigh = Boolean(
      stagedHighActivation && this._renderConfig?.presetId === 'high'
    );
    this.mazeController = controller;
    this._mazeGenerationToken += 1;
    const maze = this.mazeSceneData?.maze ?? null;
    if (maze && controller.propColliders && !maze.propColliders) {
      maze.propColliders = controller.propColliders;
    }
    controller.hidingSpotManager?.setEntryValidator?.((spot, opts) =>
      this._tryHandleHidingDenial(spot, {
        revenantOnly: Boolean(opts?.revenantOnly),
        midEntry: Boolean(opts?.midEntry),
      })
    );
    this._syncHorrorEnvironmentAdapter();
    if (this.horrorDirector && !this.horrorDirector.isDisposed) {
      this.horrorDirector.setScene(this.scene);
      this.horrorDirector.setEnvironment(this._horrorEnvAdapter);
      this.horrorDirector.setMaze(maze);
      this.horrorDirector.setLightEffectsSuppressed(false);
      this.horrorDirector.setPaused(Boolean(this._paused));
      if (this._isGameOver || this._hasWon) {
        this.horrorDirector.onGameOver();
      }
    }
    const playerGroup = controller.playerGroup || null;
    const pose = controller.cameraPose || null;
    const initialOrientation = controller.playerOrientation || null;

    this.playerController = new PlayerController({
      playerGroup,
      maze,
      sceneryState: controller.elevatorSceneryGroup || null,
      propColliders: controller.propColliders || null,
      rotationMode:
        this._renderConfig.cameraRig.thirdPersonMode ===
        THIRD_PERSON_CAMERA_MODES.FREE_LOOK
          ? PLAYER_ROTATION_MODES.FREE_LOOK
          : PLAYER_ROTATION_MODES.FOLLOW,
    });
    this._syncHazardEngineState();
    this._registerP05Controllers(controller.hazardManager);
    this._syncHazardColliders({ allowPushOut: false });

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

    // Sync initial presentation, weapon visibility, flashlight, shadow settings, and FOV
    this._flashlightShadowActivated = Boolean(
      this._flashlightActive &&
        Number(this._battery) > 0 &&
        !this._isGameOver &&
        !this._hasWon
    );
    this._syncPlayerAnchorToCameraRig();
    this.cameraRig.update(0, { immediate: true });
    this._syncFlashlightShadowSettings(appliedConfig);
    this._applyPresentationAndWeaponSync(0, null);
    this._applySpotlightLightState(this._elapsedSec);
    this._syncCameraFov(true);

    if (isStagedHigh) {
      if (perf?.enabled) {
        perf.markInitStageSpan('shaderAndMaterialPrewarm', null, null, {
          token: perfToken,
          status: 'deferred_staged_high',
          detail: 'high cold-start staged at balanced',
        });
      }
      // High cold-start defers blocking full-scene compileScene() and hidden-rig
      // shader prewarm so frame 1 renders only immediately visible materials.
      this._syncFlashlightRig();
      this._applySpotlightLightState(this._elapsedSec);
      this.scene.updateMatrixWorld?.(true);
      this._updateFlashlightShadowCache();
      this._lastCompiledShaderSignature = null;
    } else {
      const prewarmStartMs = perf?.enabled ? safePerfNow() : 0;
      const compiled = this._prewarmFlashlightResources({
        skipRender: this._paused || this._deferSceneBuild,
      });
      if (perf?.enabled) {
        perf.markInitStageSpan(
          'shaderAndMaterialPrewarm',
          prewarmStartMs,
          safePerfNow(),
          {
            token: perfToken,
            status: compiled ? 'completed' : 'skipped',
          }
        );
      }
      this._lastCompiledShaderSignature = compiled
        ? this._buildShaderCompileSignature(appliedConfig)
        : null;
    }

    if (
      this.rendererAdapter &&
      (this._appliedPresetId !== appliedConfig.presetId ||
        this._appliedPixelRatioCap !== appliedConfig.pixelRatioCap)
    ) {
      if (typeof this.rendererAdapter.updateRenderConfig === 'function') {
        this.rendererAdapter.updateRenderConfig(appliedConfig);
      } else if (
        this._appliedPixelRatioCap !== null &&
        this._appliedPixelRatioCap !== appliedConfig.pixelRatioCap
      ) {
        const currentMetrics = this.rendererAdapter.getMetrics?.();
        this.rendererAdapter.syncSize?.(
          currentMetrics?.logicalWidth,
          currentMetrics?.logicalHeight,
          appliedConfig.pixelRatioCap
        );
      }
    }

    this._appliedVisualSignature = this._buildVisualConfigSignature(appliedConfig);
    this._appliedPresetId = appliedConfig.presetId;
    this._appliedPixelRatioCap = appliedConfig.pixelRatioCap;

    // If settings changed while initializeAsync was in flight (or High startup
    // staged first-frame readiness at Balanced), retain the latest visual config
    // as pending so start()/resume() progressively activates it after frame 1.
    const latestSignature = this._buildVisualConfigSignature(this._renderConfig);
    if (latestSignature !== this._appliedVisualSignature) {
      this._pendingVisualConfig = this._renderConfig;
      this._stagedHighPending = Boolean(
        isStagedHigh && this._renderConfig?.presetId === 'high'
      );
    } else {
      this._pendingVisualConfig = null;
      this._stagedHighPending = false;
      if (isStagedHigh) {
        // User switched away from High to Balanced while initializeAsync ran.
        this._syncFlashlightShadowSettings(this._renderConfig);
      }
    }

    this._initialized = true;
    this._initializing = false;

    const initialCell = this.playerController?.getCurrentCell?.();
    this._lastEmittedCellRow = initialCell ? initialCell.row : -1;
    this._lastEmittedCellCol = initialCell ? initialCell.col : -1;
    this._lastEmittedCellKey = initialCell
      ? `${initialCell.row},${initialCell.col}`
      : null;

    if (
      this._initialGameplayStateToSync &&
      typeof this._initialGameplayStateToSync === 'object'
    ) {
      this.syncGameplayState(this._initialGameplayStateToSync, {
        spawnBursts: false,
        isReset: true,
      });
      this._initialGameplayStateToSync = null;
    } else if (this.mazeController) {
      this.mazeController.setExitLockedState?.(this._gameplayState.isExitLocked);
    }

    const hasRestoredSnapshot = Boolean(
      this._initialSnapshot &&
        typeof this._initialSnapshot === 'object' &&
        this._initialSnapshot.player
    );
    if (
      !this._skipSpawnSequence &&
      !hasRestoredSnapshot &&
      !this._levelTransitionState?.active &&
      !this._isGameOver &&
      !this._hasWon &&
      maze?.start
    ) {
      const spawnStarted = this.startSpawnSequence({
        resetCamera: true,
        forceNotify: true,
      });
      if (!spawnStarted) {
        return false;
      }
    } else {
      this._emitSpawnSequenceChange(true);
    }
    this._emitExtractionSequenceChange(true);

    if (
      Array.isArray(this._pendingRestoredIncapacitatedEnemies) &&
      this._pendingRestoredIncapacitatedEnemies.length > 0
    ) {
      const pending = this._pendingRestoredIncapacitatedEnemies;
      this._pendingRestoredIncapacitatedEnemies = null;
      this.applyRestoredIncapacitatedEnemies(pending);
    } else {
      this._syncIncapacitatedEnemiesToHud(true);
    }

    this._publishStaminaHud(true);
    this._publishFlashlightHud(true, 'init');
    this._publishWeaponHud(true);
    this._publishSpecialCameraState(true);
    this._publishMinimapFrame(true);
    if (perf?.enabled) {
      perf.endInitStage('sceneAndControllerSetup', perfToken);
      perf.setSessionMeta({
        runId: this._activeSceneRunId,
        presetId: appliedConfig.presetId,
        pixelRatioCap: appliedConfig.pixelRatioCap,
      });
      perf.recordRendererStats(this.rendererAdapter?.getDiagnosticsSnapshot?.());
    }
    return true;
  }

  getActiveSceneRunId() {
    return this._activeSceneRunId;
  }

  queuePendingSceneReplacement(replacement = null) {
    if (
      this.isDisposed ||
      this._initialized ||
      !replacement ||
      !replacement.mazeSceneData?.maze?.grid
    ) {
      return false;
    }
    this._pendingInitVersion += 1;
    this._pendingSceneReplacement = replacement;
    return true;
  }

  async initializeAsync({ isCancelled = null } = {}) {
    if (this.isDisposed) return false;
    if (this._initialized) return true;
    if (this._initializing) return false;

    const checkCancelled = () =>
      this.isDisposed ||
      (typeof isCancelled === 'function' && Boolean(isCancelled()));

    if (checkCancelled()) {
      this._pendingSceneReplacement = null;
      return false;
    }

    this._initializing = true;
    try {
      let initAttempt = 0;
      while (!checkCancelled()) {
        if (this._pendingSceneReplacement) {
          const replacement = this._pendingSceneReplacement;
          this._pendingSceneReplacement = null;
          this.mazeSceneData = replacement.mazeSceneData;
          this._syncSandboxMetadata(
            replacement.mazeSceneData?.maze ?? null,
            replacement.sandboxConfig
          );
          if (replacement.runId !== undefined) {
            this._activeSceneRunId = replacement.runId;
          }
          this._initialSnapshot = replacement.persistenceSnapshot ?? null;
          this._initialGameplayStateToSync = replacement.gameplayState ?? null;
          this._isGameOver = Boolean(replacement.isGameOver);
          this._hasWon = Boolean(replacement.hasWon);
          if (typeof replacement.skipSpawnSequence === 'boolean') {
            this._skipSpawnSequence = replacement.skipSpawnSequence;
          }
          if (typeof replacement.skipExtractionSequence === 'boolean') {
            this._skipExtractionSequence = replacement.skipExtractionSequence;
          }
        }

        const initVersion = this._pendingInitVersion;
        const targetConfig = this._renderConfig;
        const stageHighActivation = targetConfig?.presetId === 'high';
        const builtConfig = stageHighActivation
          ? this._resolveStagedHighFirstFrameConfig(targetConfig)
          : targetConfig;
        const perf = this._perfDiagnostics;
        if (perf?.enabled) {
          if (initAttempt > 0) {
            this._perfInitToken = perf.beginInitCycle('cold_start', {
              runId: this._activeSceneRunId,
              presetId: builtConfig.presetId,
              pixelRatioCap: builtConfig.pixelRatioCap,
            });
            this._perfInitCycleStartMs = safePerfNow();
            this._perfAwaitingFirstValidFrame = true;
            perf.markInitStageSpan('glMountToContext', null, null, {
              token: this._perfInitToken,
              status: 'skipped',
              detail: 'reused gl session during pending replacement',
            });
            perf.markInitStageSpan('rendererAndTargetInit', null, null, {
              token: this._perfInitToken,
              status: 'skipped',
              detail: 'reused gl session during pending replacement',
            });
          } else {
            perf.setSessionMeta({
              runId: this._activeSceneRunId,
              presetId: builtConfig.presetId,
              pixelRatioCap: builtConfig.pixelRatioCap,
            });
          }
        }
        initAttempt += 1;
        const cyclePerfToken = this._perfInitToken;
        const initialShadowDeferral = Boolean(
          stageHighActivation &&
            !(
              this._flashlightActive &&
              Number(this._battery) > 0 &&
              !this._isGameOver &&
              !this._hasWon
            )
        );
        const controller = await buildMazeSceneAsync(
          this.scene,
          builtConfig,
          this.mazeSceneData,
          {
            renderer: this.renderer,
            deferInactiveShadowCast: initialShadowDeferral,
            onInitStageTiming: perf?.enabled
              ? (stageKey, startMs, endMs) =>
                  this._recordBuildMazeInitStageTiming(
                    stageKey,
                    startMs,
                    endMs,
                    cyclePerfToken
                  )
              : undefined,
            onFurnitureCue: (cuePayload) => this._emitFurnitureCue(cuePayload),
            onHidingAudioEvent: (audioPayload) =>
              this._dispatchSpotManagerAudioEvent(audioPayload),
            onFlareImpact: (swept, slot) =>
              this._handleFlareProjectileImpact(swept, slot),
            shouldCancel: () =>
              checkCancelled() || this._pendingInitVersion !== initVersion,
          }
        );

        if (checkCancelled()) {
          if (controller && typeof controller.dispose === 'function') {
            controller.dispose();
          }
          this._pendingSceneReplacement = null;
          this._initializing = false;
          return false;
        }

        if (
          this._pendingInitVersion !== initVersion ||
          this._pendingSceneReplacement
        ) {
          if (controller && typeof controller.dispose === 'function') {
            controller.dispose();
          }
          continue;
        }

        if (!controller) {
          this._initializing = false;
          return false;
        }

        // Cooperatively pre-upload generated DataTextures in bounded ~6ms
        // slices before _completeSceneSetup so compileScene() does not block
        // EXGL on ~32+ High-preset mipmapped textures in a single JS turn.
        const presetTextures =
          typeof controller.collectPresetTextures === 'function'
            ? controller.collectPresetTextures(builtConfig.presetId)
            : null;

        if (perf?.enabled) {
          perf.beginInitStage('texturePreupload', cyclePerfToken);
        }
        const uploadResult = await this._preuploadTexturesInSlicesAsync(
          presetTextures,
          {
            shouldCancel: () =>
              checkCancelled() ||
              this._pendingInitVersion !== initVersion ||
              Boolean(this._pendingSceneReplacement),
            sliceMs: 6,
          }
        );
        if (perf?.enabled && uploadResult?.completed) {
          perf.endInitStage('texturePreupload', cyclePerfToken, {
            status: uploadResult.uploadedAny ? 'completed' : 'skipped',
          });
        }

        if (checkCancelled()) {
          if (typeof controller.dispose === 'function') {
            controller.dispose();
          }
          this._pendingSceneReplacement = null;
          this._initializing = false;
          return false;
        }

        if (
          !uploadResult.completed ||
          this._pendingInitVersion !== initVersion ||
          this._pendingSceneReplacement
        ) {
          if (typeof controller.dispose === 'function') {
            controller.dispose();
          }
          continue;
        }

        if (uploadResult.uploadedAny) {
          await yieldToEventLoop();
          if (checkCancelled()) {
            if (typeof controller.dispose === 'function') {
              controller.dispose();
            }
            this._pendingSceneReplacement = null;
            this._initializing = false;
            return false;
          }
          if (
            this._pendingInitVersion !== initVersion ||
            this._pendingSceneReplacement
          ) {
            if (typeof controller.dispose === 'function') {
              controller.dispose();
            }
            continue;
          }
        }

        const completed = this._completeSceneSetup(controller, builtConfig, {
          stagedHighActivation: stageHighActivation,
        });
        if (!completed) {
          if (typeof controller.dispose === 'function') {
            controller.dispose();
          }
          this._initializing = false;
          return false;
        }

        if (
          this._pendingInitVersion !== initVersion ||
          this._pendingSceneReplacement
        ) {
          const latest = this._pendingSceneReplacement;
          this._pendingSceneReplacement = null;
          if (latest?.mazeSceneData?.maze?.grid) {
            const swapResult = await this.setMazeAsync(latest.mazeSceneData, {
              ...latest,
              shouldCancel: checkCancelled,
            });
            if (!swapResult.ok && swapResult.status !== 'cancelled') {
              this._initializing = false;
              return false;
            }
            if (checkCancelled()) {
              this._initializing = false;
              return false;
            }
          }
        }

        this._pendingSceneReplacement = null;
        return true;
      }

      this._pendingSceneReplacement = null;
      this._initializing = false;
      return false;
    } catch (error) {
      this._initializing = false;
      this._pendingSceneReplacement = null;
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

    if (snapshot.flashlight && typeof snapshot.flashlight === 'object') {
      const f = snapshot.flashlight;
      this._maxBattery = resolveMaxBattery(f.maxBattery ?? this._maxBattery);
      this._battery = clampBattery(
        f.battery ?? this._maxBattery,
        this._maxBattery
      );
      this._flashlightActive = Boolean(f.active) && this._battery > 0;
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
    if (
      Array.isArray(snapshot.incapacitatedEnemies) &&
      snapshot.incapacitatedEnemies.length > 0
    ) {
      this.applyRestoredIncapacitatedEnemies(snapshot.incapacitatedEnemies);
    }
  }

  _syncSandboxMetadata(maze = null, explicitSandboxConfig = undefined) {
    const activeSandbox = Boolean(
      isSandboxSession(maze) || isSandboxSession(explicitSandboxConfig)
    );
    if (!activeSandbox) {
      this._isSandboxMode = false;
      this._gameMode = GAME_MODES.STANDARD;
      this._sandboxConfig = null;
      this._sandboxSummary = null;
      if (this._devBrightnessOverride || this._savedLightingState) {
        this._devBrightnessOverride = false;
        this._restoreDevBrightnessLighting({ clearSaved: true });
      }
      return;
    }

    const rawConfig =
      explicitSandboxConfig ??
      maze?.sandboxConfig ??
      maze?.sandboxPayload ??
      null;
    const payload = buildSandboxRuntimePayload(rawConfig);
    this._isSandboxMode = true;
    this._gameMode = GAME_MODES.SANDBOX;
    this._sandboxConfig = payload.config;
    this._sandboxSummary = payload.summary;
  }

  setSandboxConfig(sandboxConfig = null) {
    if (this.isDisposed) return this.getSandboxState();
    if (!sandboxConfig) {
      this._syncSandboxMetadata(this.mazeSceneData?.maze ?? null, null);
    } else {
      const payload = buildSandboxRuntimePayload(sandboxConfig);
      this._isSandboxMode = true;
      this._gameMode = GAME_MODES.SANDBOX;
      this._sandboxConfig = payload.config;
      this._sandboxSummary = payload.summary;
    }
    return this.getSandboxState();
  }

  getSandboxState() {
    return {
      isSandboxMode: Boolean(this._isSandboxMode),
      gameMode: this._gameMode || GAME_MODES.STANDARD,
      sandboxConfig: this._sandboxConfig,
      sandboxSummary: this._sandboxSummary,
      devBrightnessOverride: Boolean(this._devBrightnessOverride),
    };
  }

  isDevBrightnessOverrideSupported() {
    return Boolean(
      !this.isDisposed &&
        this._isSandboxMode &&
        typeof __DEV__ !== 'undefined' &&
        __DEV__
    );
  }

  getDevBrightnessOverride() {
    return Boolean(this._devBrightnessOverride);
  }

  _captureBaselineLightingState() {
    if (this._savedLightingState) return this._savedLightingState;
    const ud = this.mazeController?.environmentGroup?.userData || null;
    const lights = ud?.lights || null;
    const saved = {
      ambientIntensity: lights?.ambientLight?.intensity ?? null,
      ambientColorHex: lights?.ambientLight?.color?.getHex?.() ?? null,
      hemiIntensity: lights?.hemiLight?.intensity ?? null,
      hemiSkyHex: lights?.hemiLight?.color?.getHex?.() ?? null,
      hemiGroundHex: lights?.hemiLight?.groundColor?.getHex?.() ?? null,
      keyIntensity: lights?.keyLight?.intensity ?? null,
      keyColorHex: lights?.keyLight?.color?.getHex?.() ?? null,
      fillIntensity: lights?.fillLight?.intensity ?? null,
      fillColorHex: lights?.fillLight?.color?.getHex?.() ?? null,
      fillVisible:
        typeof lights?.fillLight?.visible === 'boolean'
          ? lights.fillLight.visible
          : null,
      fogDensity: this.scene?.fog?.isFogExp2 ? this.scene.fog.density : null,
      baseFogDensity: Number.isFinite(ud?.baseFogDensity)
        ? ud.baseFogDensity
        : null,
      toneMappingExposure: Number.isFinite(this.renderer?.toneMappingExposure)
        ? this.renderer.toneMappingExposure
        : null,
    };
    this._savedLightingState = saved;
    return saved;
  }

  _applyDevBrightnessLighting() {
    const ud = this.mazeController?.environmentGroup?.userData || null;
    const lights = ud?.lights || null;
    const saved = this._captureBaselineLightingState();

    if (ud) {
      ud.devBrightnessOverrideActive = true;
    }

    // Mutate only existing baseline lights (0 extra dynamic lights created).
    if (lights?.ambientLight) {
      lights.ambientLight.intensity = 1.72;
      lights.ambientLight.color?.setHex?.(0xcbd5e1);
    }
    if (lights?.hemiLight) {
      lights.hemiLight.intensity = 1.58;
      lights.hemiLight.color?.setHex?.(0xdbeafe);
      lights.hemiLight.groundColor?.setHex?.(0x64748b);
    }
    if (lights?.keyLight) {
      lights.keyLight.intensity = 1.15;
      lights.keyLight.color?.setHex?.(0xf1f5f9);
    }
    // Preserve preset fillLight.visible so Low/Performance keeps 0 extra directional fill lights.
    if (lights?.fillLight && lights.fillLight.visible) {
      lights.fillLight.intensity = 0.85;
      lights.fillLight.color?.setHex?.(0xcbd5e1);
    }
    if (this.scene?.fog?.isFogExp2) {
      const baseDensity = Number.isFinite(saved.baseFogDensity)
        ? saved.baseFogDensity
        : Number.isFinite(saved.fogDensity)
          ? saved.fogDensity
          : this.scene.fog.density;
      this.scene.fog.density = Math.min(baseDensity * 0.08, 0.00075);
    }
    if (this.renderer && Number.isFinite(this.renderer.toneMappingExposure)) {
      const baseExposure = Number.isFinite(saved.toneMappingExposure)
        ? saved.toneMappingExposure
        : this.renderer.toneMappingExposure;
      this.renderer.toneMappingExposure = Math.max(1.42, baseExposure * 1.14);
    }
    this.horrorDirector?.setLightEffectsSuppressed?.(true);
  }

  _restoreDevBrightnessLighting({ clearSaved = true } = {}) {
    const ud = this.mazeController?.environmentGroup?.userData || null;
    const lights = ud?.lights || null;
    const saved = this._savedLightingState;

    if (ud) {
      ud.devBrightnessOverrideActive = false;
    }

    if (saved) {
      if (lights?.ambientLight) {
        if (Number.isFinite(saved.ambientIntensity)) {
          lights.ambientLight.intensity = saved.ambientIntensity;
        }
        if (Number.isInteger(saved.ambientColorHex)) {
          lights.ambientLight.color?.setHex?.(saved.ambientColorHex);
        }
      }
      if (lights?.hemiLight) {
        if (Number.isFinite(saved.hemiIntensity)) {
          lights.hemiLight.intensity = saved.hemiIntensity;
        }
        if (Number.isInteger(saved.hemiSkyHex)) {
          lights.hemiLight.color?.setHex?.(saved.hemiSkyHex);
        }
        if (Number.isInteger(saved.hemiGroundHex)) {
          lights.hemiLight.groundColor?.setHex?.(saved.hemiGroundHex);
        }
      }
      if (lights?.keyLight) {
        if (Number.isFinite(saved.keyIntensity)) {
          lights.keyLight.intensity = saved.keyIntensity;
        }
        if (Number.isInteger(saved.keyColorHex)) {
          lights.keyLight.color?.setHex?.(saved.keyColorHex);
        }
      }
      if (lights?.fillLight) {
        if (typeof saved.fillVisible === 'boolean') {
          lights.fillLight.visible = saved.fillVisible;
        }
        if (Number.isFinite(saved.fillIntensity)) {
          lights.fillLight.intensity = saved.fillIntensity;
        }
        if (Number.isInteger(saved.fillColorHex)) {
          lights.fillLight.color?.setHex?.(saved.fillColorHex);
        }
      }
      if (this.scene?.fog?.isFogExp2 && Number.isFinite(saved.fogDensity)) {
        this.scene.fog.density = saved.fogDensity;
      }
      if (
        this.renderer &&
        Number.isFinite(saved.toneMappingExposure)
      ) {
        this.renderer.toneMappingExposure = saved.toneMappingExposure;
      }
    }

    if (clearSaved) {
      this._savedLightingState = null;
    }

    const extractionY =
      this._elevatorExtractionSequence?.isActive?.() &&
      Number.isFinite(this._elevatorExtractionSequence.elevatorY)
        ? this._elevatorExtractionSequence.elevatorY
        : 0;
    this.horrorDirector?.setLightEffectsSuppressed?.(extractionY > 2.2);
  }

  setDevBrightnessOverride(enabled) {
    if (this.isDisposed) {
      this._devBrightnessOverride = false;
      this._savedLightingState = null;
      return false;
    }

    const nextEnabled = Boolean(enabled);
    if (nextEnabled && !this.isDevBrightnessOverrideSupported()) {
      if (this._devBrightnessOverride || this._savedLightingState) {
        this._devBrightnessOverride = false;
        this._restoreDevBrightnessLighting({ clearSaved: true });
      }
      return false;
    }

    if (nextEnabled) {
      this._devBrightnessOverride = true;
      if (this._initialized && this.mazeController) {
        this._applyDevBrightnessLighting();
        if (this._paused) {
          this.renderSingleFrame();
        }
      }
      return true;
    }

    const wasActive = Boolean(this._devBrightnessOverride || this._savedLightingState);
    this._devBrightnessOverride = false;
    if (wasActive) {
      this._restoreDevBrightnessLighting({ clearSaved: true });
      if (this._initialized && this._paused) {
        this.renderSingleFrame();
      }
    }
    return false;
  }

  getPerformanceDiagnostics() {
    if (!this._perfDiagnostics || !this._perfDiagnostics.enabled) {
      return null;
    }
    const snapshot = !this.isDisposed
      ? this.rendererAdapter?.getDiagnosticsSnapshot?.() || null
      : null;
    return this._perfDiagnostics.getReport(snapshot);
  }

  resetPerformanceDiagnostics() {
    if (!this._perfDiagnostics || !this._perfDiagnostics.enabled) {
      return false;
    }
    this._perfDiagnostics.reset();
    return true;
  }

  getDiagnosticsSource() {
    if (this.isDisposed) {
      return {
        isSandboxMode: false,
        isInitialized: false,
        isDisposed: true,
        maze: null,
        sandboxConfig: null,
        playerPosition: null,
        playerGridCell: null,
        hazardManager: null,
        enemyManager: null,
        hidingSpotManager: null,
        collectibleManager: null,
        hasEnvironmentalPropsGroup: false,
        hasHazardDecoysGroup: false,
        devBrightnessOverride: false,
        performance: null,
      };
    }

    const playerSnap = this.getPlayerSnapshot();
    const playerPos =
      playerSnap?.position && Number.isFinite(playerSnap.position.x)
        ? {
            x: playerSnap.position.x,
            y: playerSnap.position.y ?? 0,
            z: playerSnap.position.z,
          }
        : null;
    const rawCell = this.getPlayerGridCell();
    const playerGridCell =
      rawCell && Number.isInteger(rawCell.row) && Number.isInteger(rawCell.col)
        ? { row: rawCell.row, col: rawCell.col }
        : null;

    return {
      isSandboxMode: Boolean(this._isSandboxMode),
      isInitialized: Boolean(this._initialized),
      isDisposed: false,
      maze: this.mazeSceneData?.maze ?? null,
      sandboxConfig:
        this._sandboxConfig || this.mazeSceneData?.maze?.sandboxConfig || null,
      playerPosition: playerPos,
      playerGridCell,
      hazardManager: this.hazardManager,
      enemyManager: this.enemyManager,
      hidingSpotManager: this.hidingSpotManager,
      collectibleManager: this.mazeController?.collectibleManager || null,
      hasEnvironmentalPropsGroup: Boolean(
        this.mazeController?.environmentalPropsGroup
      ),
      hasHazardDecoysGroup: Boolean(this.mazeController?.hazardDecoysGroup),
      devBrightnessOverride: Boolean(this._devBrightnessOverride),
      performance: this._perfDiagnostics?.enabled
        ? this.getPerformanceDiagnostics()
        : null,
    };
  }

  getPersistenceSnapshot() {
    if (this.isDisposed || !this._initialized) return null;
    let playerSnapshot = this.playerController?.getSnapshot?.() || null;
    if (this.isSpawnSequenceActive()) {
      // Mid-arrival context loss should replay the starting lift sequence cleanly
      // rather than restoring the player mid-air above an idle cabin.
      playerSnapshot = null;
    } else if (this.isExtractionSequenceActive() && playerSnapshot?.position) {
      playerSnapshot = {
        ...playerSnapshot,
        position: {
          x: playerSnapshot.position.x,
          y: 0,
          z: playerSnapshot.position.z,
        },
      };
    }
    return {
      player: playerSnapshot,
      camera: this.cameraRig?.getState?.() || null,
      weapon: this.getWeaponState(),
      flashlight: this.getFlashlightState(),
      hiding: this._hidingInteraction ? { ...this._hidingInteraction } : null,
      stealthState: this._stealthState ? { ...this._stealthState } : null,
      incapacitatedEnemies: this.getIncapacitatedEnemySnapshots(),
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
    if (this.isSequenceProtected()) {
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
    this._minimapDirty = true;
    this._hidingCoordinator?.syncCameraModeState?.({
      immediate: Boolean(options?.immediate),
    });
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
    if (!this._running) {
      this._syncFlashlightRig();
    }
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
      this._isGameOver ||
        this._hasWon ||
        this.isSequenceProtected() ||
        this._hidingCoordinator?.isBlockingMovement?.() ||
        (this._hidingInteraction?.active &&
          this._hidingInteraction.lockMovement) ||
        (this._hazardInteraction?.active &&
          this._hazardInteraction.lockMovement) ||
        (this._arrivalInteraction?.active &&
          this._arrivalInteraction.lockMovement) ||
        this.rubbleController?.isActionLocked?.() ||
        this.furnitureController?.isActionLocked?.() ||
        this.pipesController?.isActionLocked?.()
    );
  }

  _syncMovementLockToController() {
    if (this.playerController && !this.playerController.isDisposed) {
      this.playerController.setMovementLocked(this._isMovementLocked());
    }
  }

  // =========================================================================
  // Scripted Elevator Sequences (Starting Lift & Extraction Lift) + Shaft
  // =========================================================================

  _emitElevatorAudioEvent(payload) {
    if (this.isDisposed || !this._onElevatorAudioEvent || !payload) return;
    safeInvokeAudioCallback(this._onElevatorAudioEvent, payload);
  }

  _emitFurnitureCue(payload) {
    if (this.isDisposed || !this._onFurnitureCue || !payload) return;
    safeInvokeAudioCallback(this._onFurnitureCue, payload);
  }

  _dispatchSpotManagerAudioEvent(payload) {
    if (this.isDisposed || !payload) return;
    if (this._hidingBridge && !this._hidingBridge.isDisposed) {
      this._hidingBridge.emitHidingAudioEvent(payload);
      return;
    }
    this._emitHidingAudioEvent(payload);
  }

  _emitHidingAudioEvent(payload) {
    if (this.isDisposed || !this._onHidingAudioEvent || !payload) return;
    safeInvokeAudioCallback(this._onHidingAudioEvent, payload);
  }

  _emitEnemyAudioEvent(payload) {
    if (
      (this.isDisposed && !(this._isDisposing && payload?.action === 'stop')) ||
      !this._onEnemyAudioEvent ||
      !payload
    ) {
      return;
    }
    safeInvokeAudioCallback(this._onEnemyAudioEvent, payload);
  }

  _syncHazardAudioListenerPos() {
    const out = this._hazardAudioListenerPosScratch;
    if (!out) return null;
    const p =
      this.playerController?.getPosition?.(this._currPlayerPosScratch) ||
      this._playerWorldPos;
    out.x = Number(p?.x) || 0;
    out.y = Number(p?.y) || 0;
    out.z = Number(p?.z) || 0;
    return out;
  }

  _emitHazardAudioEvent(payload) {
    const allowDisposeTeardown =
      this._isDisposing &&
      (payload?.action === 'stop' || payload?.action === 'stop_duct');
    if (
      (this.isDisposed && !allowDisposeTeardown) ||
      !this._onHazardAudioEvent ||
      !payload
    ) {
      return false;
    }
    return safeInvokeAudioCallback(this._onHazardAudioEvent, payload, {
      returnBoolean: true,
    });
  }

  _emitHazardInteractionAudio(action, hazardType = null, worldPos = null) {
    if (
      this.isDisposed ||
      this._paused ||
      this._isGameOver ||
      this._hasWon ||
      !action
    ) {
      return false;
    }
    const ev = this._hazardAudioEventScratch;
    if (!ev) return false;
    const lPos = this._syncHazardAudioListenerPos();
    populateHazardInteractionAudioEvent(ev, {
      action,
      hazardType,
      worldPos,
      worldPosScratch: this._hazardAudioWorldPosScratch,
      listenerPos: lPos,
      maze: this.mazeSceneData?.maze ?? this._currentMaze ?? null,
      nowMs: nowMilliseconds(),
    });
    return this._emitHazardAudioEvent(ev);
  }

  _emitDuctClearingStageAudio(stage = 'brace', worldPos = null) {
    if (
      this.isDisposed ||
      this._paused ||
      this._isGameOver ||
      this._hasWon ||
      !stage
    ) {
      return false;
    }
    const ev = this._hazardAudioEventScratch;
    if (!ev) return false;
    const lPos = this._syncHazardAudioListenerPos();
    populateDuctClearingStageAudioEvent(ev, {
      stage,
      worldPos,
      worldPosScratch: this._hazardAudioWorldPosScratch,
      listenerPos: lPos,
      maze: this.mazeSceneData?.maze ?? this._currentMaze ?? null,
      nowMs: nowMilliseconds(),
    });
    return this._emitHazardAudioEvent(ev);
  }

  _emitStopDuctClearingAudio(opts = {}) {
    if (this.isDisposed && !this._isDisposing) return false;
    const ev = this._hazardAudioEventScratch;
    if (!ev) return false;
    populateStopDuctAudioEvent(ev, {
      immediate: Boolean(opts?.immediate),
      nowMs: nowMilliseconds(),
    });
    return this._emitHazardAudioEvent(ev);
  }

  isLevelTransitionActive() {
    return Boolean(!this.isDisposed && this._levelTransitionState?.active);
  }

  getLevelTransitionState() {
    return { ...this._levelTransitionState };
  }

  isArrivalActive() {
    return Boolean(!this.isDisposed && this._arrivalState?.active);
  }

  getArrivalState() {
    return { ...this._arrivalState };
  }

  isSequenceProtected() {
    return Boolean(
      !this.isDisposed &&
        (this.isSpawnSequenceActive() ||
          this.isExtractionSequenceActive() ||
          this.isLevelTransitionActive() ||
          this.isArrivalActive() ||
          this._arrivalInteraction?.active)
    );
  }

  _syncArrivalCameraPose() {
    if (this.isDisposed || !this.cameraRig || this.cameraRig.isDisposed) {
      return;
    }
    const lt = this._levelTransitionState;
    if (
      lt?.active &&
      (lt.phase === ELEVATOR_TRANSITION_PHASES.TRAVELING ||
        lt.phase === ELEVATOR_TRANSITION_PHASES.OPENING_DOORS)
    ) {
      const pose = computeInterLevelArrivalCameraPose({
        active: true,
        phase: lt.phase,
        doorProgress: lt.doorProgress,
        reducedMotion: Boolean(this._renderConfig.reducedMotion),
        target: this._interLevelArrivalPoseScratch,
      });
      if (pose.active) {
        this.cameraRig.setArrivalCameraPose?.(pose);
      } else {
        this.cameraRig.clearArrivalCameraPose?.();
      }
      this.mazeController?.setStartElevatorSequenceState?.({
        stage: SPAWN_SEQUENCE_STAGES.IDLE,
        elevatorY: 0,
        vibrationY: 0,
        reducedMotion: Boolean(this._renderConfig.reducedMotion),
      });
    } else if (!this._arrivalInteraction?.active) {
      this.cameraRig.clearArrivalCameraPose?.();
    }
  }

  setLevelTransitionState(nextState = null) {
    if (this.isDisposed) return false;
    const prevActive = Boolean(this._levelTransitionState.active);
    const prevPhase = this._levelTransitionState.phase;

    const nextActive = Boolean(nextState?.active);
    const nextPhase = nextActive
      ? nextState?.phase || ELEVATOR_TRANSITION_PHASES.CLOSING_DOORS
      : ELEVATOR_TRANSITION_PHASES.IDLE;
    const nextTransitionId = Number.isFinite(Number(nextState?.transitionId))
      ? Number(nextState.transitionId)
      : this._levelTransitionState.transitionId;

    this._levelTransitionState.active = nextActive;
    this._levelTransitionState.phase = nextPhase;
    this._levelTransitionState.transitionId = nextTransitionId;
    if (Number.isFinite(Number(nextState?.fromLevel))) {
      this._levelTransitionState.fromLevel = Number(nextState.fromLevel);
    }
    if (Number.isFinite(Number(nextState?.toLevel))) {
      this._levelTransitionState.toLevel = Number(nextState.toLevel);
    }
    if (Number.isFinite(Number(nextState?.doorsOpenDurationMs))) {
      this._levelTransitionState.doorsOpenDurationMs = Math.max(
        16,
        Number(nextState.doorsOpenDurationMs)
      );
    }

    if (nextPhase !== prevPhase) {
      if (nextPhase === ELEVATOR_TRANSITION_PHASES.OPENING_DOORS) {
        this._levelTransitionState.openingElapsedMs = 0;
        this._levelTransitionState.doorProgress = 1;
      } else if (nextPhase === ELEVATOR_TRANSITION_PHASES.TRAVELING) {
        this._levelTransitionState.doorProgress = 1;
      } else if (nextPhase === ELEVATOR_TRANSITION_PHASES.CLOSING_DOORS) {
        this._levelTransitionState.doorProgress = 0;
      } else {
        this._levelTransitionState.doorProgress = 0;
        this._levelTransitionState.openingElapsedMs = 0;
      }
    } else if (Number.isFinite(Number(nextState?.doorProgress))) {
      this._levelTransitionState.doorProgress = clamp(
        Number(nextState.doorProgress),
        0,
        1
      );
    }

    if (nextActive) {
      if (this._hidingCoordinator?.isActive?.()) {
        this._hidingCoordinator.cancel({
          immediate: true,
          reason: 'level_transition',
          placeAtEntry: false,
        });
      }
      this._nearbyHidingSpot = null;
      this._hidingDenialFeedback = null;
      if (this._hidingInteraction?.active) {
        this.clearHidingState();
      }
      if (this._hazardInteraction?.active) {
        this.clearHazardInteractionState();
      }
      this.resetMovementInput();
      this.setWeaponAiming(false);
      this._enforceWeaponRestrictions(FLARE_FEEDBACK_TYPES.BLOCKED_HAZARD);
    }

    if (nextPhase !== prevPhase) {
      if (nextPhase === ELEVATOR_TRANSITION_PHASES.CLOSING_DOORS) {
        this._emitElevatorAudioEvent({
          action: 'play',
          cue: ELEVATOR_AUDIO_CUES.EXTRACTION_DOORS_CLOSE,
          sequenceToken: `level:${nextTransitionId}:close`,
        });
      } else if (nextPhase === ELEVATOR_TRANSITION_PHASES.TRAVELING) {
        const rawSec = Number.isFinite(Number(nextState?.travelDurationSec))
          ? Number(nextState.travelDurationSec)
          : (Number(nextState?.travelDurationMs) || 680) / 1000;
        this._emitElevatorAudioEvent({
          action: 'play',
          cue: ELEVATOR_AUDIO_CUES.START_ELEVATOR_DESCENT,
          durationSec: Math.max(0.35, rawSec),
          sequenceToken: `level:${nextTransitionId}:travel`,
        });
      } else if (nextPhase === ELEVATOR_TRANSITION_PHASES.OPENING_DOORS) {
        this._emitElevatorAudioEvent({
          action: 'play',
          cue: ELEVATOR_AUDIO_CUES.START_ELEVATOR_IMPACT,
          sequenceToken: `level:${nextTransitionId}:open`,
        });
      } else if (nextPhase === ELEVATOR_TRANSITION_PHASES.IDLE) {
        if (nextState?.cancelled) {
          this._emitElevatorAudioEvent({ action: 'stop', immediate: true });
        } else {
          this._emitElevatorAudioEvent({ action: 'clear_pending' });
        }
      }
    }

    this._syncMovementLockToController();
    this._syncArrivalCameraPose();
    if (this._initialized) {
      this._applyPresentationAndWeaponSync(0, null);
      this.cameraRig?.update?.(0, { immediate: !nextActive });
      if (!nextActive) {
        this._flushQueuedCameraMode();
      }
      this._publishWeaponHud(true);
    }

    if (nextActive !== prevActive || nextPhase !== prevPhase) {
      this._publishSpecialCameraState(true);
    }
    return true;
  }

  setArrivalState(nextState = null) {
    if (this.isDisposed) return false;
    const prevActive = Boolean(this._arrivalState.active);
    const prevPhase = this._arrivalState.phase;

    const nextActive = Boolean(nextState?.active);
    const nextPhase = nextActive ? nextState?.phase || 'preparing' : 'idle';

    this._arrivalState.active = nextActive;
    this._arrivalState.phase = nextPhase;
    this._arrivalState.entryPath = nextState?.entryPath ?? null;
    if (Number.isFinite(Number(nextState?.level))) {
      this._arrivalState.level = Number(nextState.level);
    }
    if (nextState?.runId !== undefined) {
      this._arrivalState.runId = nextState.runId;
    }

    if (nextActive) {
      this.resetMovementInput();
      this.setWeaponAiming(false);
      this._enforceWeaponRestrictions(FLARE_FEEDBACK_TYPES.BLOCKED_HAZARD);
    }

    this._syncMovementLockToController();
    if (this._initialized && !nextActive && prevActive) {
      this._flushQueuedCameraMode();
      this._publishWeaponHud(true);
    }
    if (nextActive !== prevActive || nextPhase !== prevPhase) {
      this._publishSpecialCameraState(true);
    }
    return true;
  }

  isSpawnSequenceActive() {
    return Boolean(!this.isDisposed && this._elevatorExitSequence?.isActive?.());
  }

  getSpawnSequenceState() {
    if (!this._elevatorExitSequence) {
      return {
        active: false,
        stage: SPAWN_SEQUENCE_STAGES.IDLE,
        elapsed: 0,
        duration: 0,
        progress: 0,
        stageProgress: 0,
        elevatorY: 0,
      };
    }
    return this._elevatorExitSequence.getState();
  }

  _emitSpawnSequenceChange(force = false) {
    if (this.isDisposed || !this._onSpawnSequenceChange) return;
    const state = this.getSpawnSequenceState();
    const key = `${state.active ? 1 : 0}:${state.stage}:${Math.round((state.progress || 0) * 50)}`;
    if (!force && key === this._lastEmittedSpawnSeqKey) return;
    this._lastEmittedSpawnSeqKey = key;
    try {
      this._onSpawnSequenceChange(state);
    } catch {
      // Isolate UI listener errors from simulation loop.
    }
  }

  startSpawnSequence(options = {}) {
    if (
      this.isDisposed ||
      !this._initialized ||
      !this.mazeSceneData?.maze?.start ||
      !this._elevatorExitSequence
    ) {
      return false;
    }

    if (this._isGameOver || this._hasWon) {
      return false;
    }

    if (!options?.force && this.isSpawnSequenceActive()) {
      return false;
    }

    if (this.isExtractionSequenceActive()) {
      this.cancelExtractionSequence({ silent: true });
    }

    const maze = this.mazeSceneData.maze;
    const orientation =
      this.mazeController?.playerOrientation ||
      resolvePlayerStartOrientation(maze, maze.start);
    const exitYaw = Number.isFinite(options?.exitYaw)
      ? options.exitYaw
      : orientation?.yaw;

    const started = this._elevatorExitSequence.start(maze, {
      exitYaw,
      preferredForward: orientation?.forward || null,
      sceneryState: this.mazeController?.elevatorSceneryGroup || null,
      walkSpeed: this.playerController?.config?.walkSpeed,
      startElevationY: options?.startElevationY,
      descentDuration: options?.descentDuration,
      impactDuration: options?.impactDuration,
      settleDurationPreExit: options?.settleDurationPreExit,
    });

    if (!started) {
      this._elevatorExitSequence.cancel?.();
      this.playerController?.setIgnorePropColliders?.(false);
      this.playerController?.resetHazardModifiers?.();
      this.playerController?.resetVerticalState?.();
      this._syncMovementLockToController();
      this._emitSpawnSequenceChange(true);
      return false;
    }

    const seqState = this._elevatorExitSequence.getState();
    this._activeSeqYaw = seqState.yaw;
    this._elevatorSeqInstanceToken += 1;
    this._startDescentCueFired = false;
    this._startImpactCueFired = false;
    this._pendingClearedThisSpawn = false;

    this.resetMovementInput();
    this.playerController?.setIgnorePropColliders?.(false);
    this._syncMovementLockToController();
    this._enforceWeaponRestrictions(FLARE_FEEDBACK_TYPES.BLOCKED_HAZARD);

    if (this.playerController && !this.playerController.isDisposed) {
      this.playerController.setPosition(seqState.x, seqState.y, seqState.z);
      this.playerController.setYaw(seqState.yaw);
    }
    this._fpBodyYaw = seqState.yaw;
    this._fpBodyCatchupActive = false;

    this.mazeController?.setStartElevatorSequenceState?.({
      stage: seqState.stage,
      elevatorY: seqState.elevatorY,
      vibrationY: seqState.vibrationY || 0,
      reducedMotion: this._renderConfig.reducedMotion,
    });

    if (this.cameraRig && !this.cameraRig.isDisposed) {
      this.cameraRig.clearArrivalCameraPose?.();
      this.cameraRig.setShakePitch?.(0);
      this.cameraRig.setShakeRoll?.(0);
      this.cameraRig.setPlayerAnchor(seqState.x, seqState.y, seqState.z, seqState.yaw);
      if (options?.resetCamera !== false) {
        this.cameraRig.setLookDirection(seqState.yaw, 0);
      } else {
        this.cameraRig.setCharacterYaw(seqState.yaw);
      }
      this.cameraRig.snap?.();
    }

    this._applyPresentationAndWeaponSync(0, null);
    this._publishWeaponHud(true);
    this._publishSpecialCameraState(true);
    this._emitSpawnSequenceChange(Boolean(options?.forceNotify));
    return true;
  }

  cancelSpawnSequence(options = {}) {
    if (!this._elevatorExitSequence) return false;
    const wasActive = this._elevatorExitSequence.cancel();
    this._activeSeqYaw = null;
    this.playerController?.setIgnorePropColliders?.(false);
    if (this.cameraRig && !this.cameraRig.isDisposed) {
      this.cameraRig.clearArrivalCameraPose?.();
      this.cameraRig.setShakePitch?.(0);
      this.cameraRig.setShakeRoll?.(0);
    }
    this._restoreBaselineShaftLighting();
    this.mazeController?.setStartElevatorSequenceState?.({
      stage: SPAWN_SEQUENCE_STAGES.IDLE,
      elevatorY: 0,
      vibrationY: 0,
      reducedMotion: this._renderConfig.reducedMotion,
    });
    if (!this.isDisposed) {
      if (
        wasActive &&
        !this._isSwappingMaze &&
        this.playerController &&
        !this.playerController.isDisposed
      ) {
        const curPos = this.playerController.getPosition(this._currPlayerPosScratch);
        const maze = this.mazeSceneData?.maze;
        if (maze?.grid) {
          const safePos = resolveSafeSpawnPosition(curPos.x, curPos.z, maze, {
            propColliders: this.mazeController?.propColliders || null,
            ignorePropColliders: false,
          });
          this.playerController.setPosition(safePos.x, null, safePos.z);
        } else {
          this.playerController.setPosition(curPos.x, null, curPos.z);
        }
        this._syncPlayerAnchorToCameraRig();
        this.cameraRig?.update?.(0, { immediate: true });
      }
      if (!this._isSwappingMaze) {
        this._syncMovementLockToController();
        this._flushQueuedCameraMode();
        this._publishWeaponHud(true);
        this._publishSpecialCameraState(true);
      }
      if (wasActive && !options?.silent) {
        this._emitElevatorAudioEvent({ action: 'stop', immediate: true });
        this._emitSpawnSequenceChange(true);
      }
    }
    return wasActive;
  }

  isExtractionSequenceActive() {
    return Boolean(
      !this.isDisposed && this._elevatorExtractionSequence?.isActive?.()
    );
  }

  getExtractionSequenceState() {
    if (!this._elevatorExtractionSequence) {
      return {
        active: false,
        stage: EXTRACTION_SEQUENCE_STAGES.IDLE,
        elapsed: 0,
        duration: 0,
        progress: 0,
        stageProgress: 0,
        doorCloseProgress: 0,
        departureProgress: 0,
        elevatorY: 0,
      };
    }
    return this._elevatorExtractionSequence.getState();
  }

  _emitExtractionSequenceChange(force = false) {
    if (this.isDisposed || !this._onExtractionSequenceChange) return;
    const state = this.getExtractionSequenceState();
    const key = `${state.active ? 1 : 0}:${state.stage}:${Math.round((state.progress || 0) * 50)}`;
    if (!force && key === this._lastEmittedExtractionSeqKey) return;
    this._lastEmittedExtractionSeqKey = key;
    try {
      this._onExtractionSequenceChange(state);
    } catch {
      // Isolate UI listener errors from simulation loop.
    }
  }

  startExtractionSequence(options = {}) {
    if (
      this.isDisposed ||
      !this._initialized ||
      !this.mazeSceneData?.maze?.exit ||
      !this._elevatorExtractionSequence
    ) {
      return false;
    }

    if (
      this.isExtractionSequenceActive() ||
      this._hasCompletedExtractionThisRun ||
      this._isGameOver ||
      this._hasWon
    ) {
      return false;
    }

    if (this.isSpawnSequenceActive()) {
      this.cancelSpawnSequence({ silent: true });
    }
    if (this._hidingCoordinator?.isActive?.()) {
      this._hidingCoordinator.cancel({
        immediate: true,
        reason: 'extraction_sequence',
        placeAtEntry: false,
      });
    }
    this._nearbyHidingSpot = null;
    this._hidingDenialFeedback = null;
    if (this._hidingInteraction?.active) {
      this.clearHidingState();
    }
    if (this._hazardInteraction?.active) {
      this.clearHazardInteractionState();
    }

    const maze = this.mazeSceneData.maze;
    const currentPos = this.playerController?.getPosition?.(
      this._currPlayerPosScratch
    ) || { x: 0, y: 0, z: 0 };
    const initialYaw = this.playerController?.yaw ?? 0;

    const started = this._elevatorExtractionSequence.start(maze, currentPos, {
      initialYaw,
      sceneryState: this.mazeController?.elevatorSceneryGroup || null,
      doorsCloseDuration: options?.doorsCloseDuration,
      departurePauseDuration: options?.departurePauseDuration,
      departDuration: options?.departDuration,
      departureHeight: options?.departureHeight,
      cabinTargetLocalZ: options?.cabinTargetLocalZ,
    });

    if (!started) {
      this._elevatorExtractionSequence.cancel?.();
      this.playerController?.setIgnorePropColliders?.(false);
      return false;
    }

    this._pendingExtractionCell = options?.triggerCell || null;
    this._extractionCompleteEmitted = false;
    const extState = this._elevatorExtractionSequence.getState();
    this._activeSeqYaw = extState.yaw;
    this._elevatorSeqInstanceToken += 1;
    this._extractionDoorsCloseCueFired = false;
    this._extractionLockPauseCueFired = false;
    this._extractionDepartCueFired = false;

    this.resetMovementInput();
    this.setWeaponAiming(false);
    this._enforceWeaponRestrictions(FLARE_FEEDBACK_TYPES.BLOCKED_HAZARD);
    this._syncMovementLockToController();
    this.playerController?.setIgnorePropColliders?.(
      this._elevatorExtractionSequence.isBoardingPropColliderBypassActive()
    );

    if (this.cameraRig && !this.cameraRig.isDisposed) {
      this.cameraRig.clearArrivalCameraPose?.();
      this.cameraRig.setShakePitch?.(0);
      this.cameraRig.setShakeRoll?.(0);
    }

    this.mazeController?.setExtractionElevatorSequenceState?.({
      stage: extState.stage,
      doorCloseProgress: extState.doorCloseProgress,
      departureProgress: extState.departureProgress,
      elevatorY: extState.elevatorY,
      elapsedSec: this._elapsedSec,
      reducedMotion: this._renderConfig.reducedMotion,
    });

    this._publishWeaponHud(true);
    this._publishSpecialCameraState(true);
    this._emitExtractionSequenceChange(true);
    return true;
  }

  cancelExtractionSequence(options = {}) {
    if (!this._elevatorExtractionSequence) return false;
    const wasActive = this._elevatorExtractionSequence.cancel();
    this._activeSeqYaw = null;
    this._pendingExtractionCell = null;
    this.playerController?.setIgnorePropColliders?.(false);
    if (this.cameraRig && !this.cameraRig.isDisposed) {
      this.cameraRig.setShakePitch?.(0);
      this.cameraRig.setShakeRoll?.(0);
    }
    this._restoreBaselineShaftLighting();
    this.mazeController?.setExtractionElevatorSequenceState?.({
      stage: EXTRACTION_SEQUENCE_STAGES.IDLE,
      doorCloseProgress: 0,
      departureProgress: 0,
      elevatorY: 0,
      elapsedSec: this._elapsedSec,
      reducedMotion: this._renderConfig.reducedMotion,
    });
    if (wasActive && !this.isDisposed) {
      if (
        !this._isSwappingMaze &&
        this.playerController &&
        !this.playerController.isDisposed
      ) {
        const curPos = this.playerController.getPosition(this._currPlayerPosScratch);
        const maze = this.mazeSceneData?.maze;
        if (maze?.grid) {
          const safePos = resolveSafeSpawnPosition(curPos.x, curPos.z, maze, {
            propColliders: this.mazeController?.propColliders || null,
            ignorePropColliders: false,
          });
          this.playerController.setPosition(safePos.x, null, safePos.z);
        } else {
          this.playerController.setPosition(curPos.x, null, curPos.z);
        }
        this._syncPlayerAnchorToCameraRig();
        this.cameraRig?.update?.(0, { immediate: true });
      }
      this._syncMovementLockToController();
      this._flushQueuedCameraMode();
      this._publishWeaponHud(true);
      this._publishSpecialCameraState(true);
      if (!options?.silent) {
        this._emitElevatorAudioEvent({ action: 'stop', immediate: true });
        this._emitExtractionSequenceChange(true);
      }
    }
    return wasActive;
  }

  _restoreBaselineShaftLighting() {
    if (!this._shaftDarknessApplied) return;
    this._shaftDarknessApplied = false;
    if (this._devBrightnessOverride) return;
    const envRoot = this.mazeController?.environmentGroup;
    const ud = envRoot?.userData;
    if (!ud?.lights || !ud.baseLightIntensities) return;

    const base = ud.baseLightIntensities;
    if (ud.lights.ambientLight) ud.lights.ambientLight.intensity = base.ambient;
    if (ud.lights.hemiLight) ud.lights.hemiLight.intensity = base.hemi;
    if (ud.lights.keyLight) ud.lights.keyLight.intensity = base.key;
    if (ud.lights.fillLight) {
      ud.lights.fillLight.intensity = ud.useFillLight ? base.fill : 0;
    }
    if (ud.fogEnabled && this.scene?.fog?.isFogExp2) {
      this.scene.fog.density = ud.baseFogDensity;
    }
  }

  _syncExtractionShaftDarkness(departureProgress = 0, elevatorY = 0) {
    if (this._devBrightnessOverride) return;
    const envRoot = this.mazeController?.environmentGroup;
    const ud = envRoot?.userData;
    if (!ud?.lights || !ud.baseLightIntensities) return;

    const maxH = Math.max(
      2.0,
      this._elevatorExtractionSequence?._departureHeight || 12.2
    );
    const heightFrac = clamp(elevatorY / maxH, 0, 1);
    const darkness = clamp(
      heightFrac * 0.92 + clamp(departureProgress, 0, 1) * 0.08,
      0,
      0.96
    );
    if (darkness <= 1e-4) {
      if (this._shaftDarknessApplied) {
        this._restoreBaselineShaftLighting();
      }
      return;
    }

    this._shaftDarknessApplied = true;
    const base = ud.baseLightIntensities;
    const ambientScale = 1 - darkness * 0.88;
    const hemiScale = 1 - darkness * 0.9;
    const keyScale = 1 - darkness * 0.94;
    const fillScale = 1 - darkness * 0.94;

    if (ud.lights.ambientLight) {
      ud.lights.ambientLight.intensity = base.ambient * ambientScale;
    }
    if (ud.lights.hemiLight) {
      ud.lights.hemiLight.intensity = base.hemi * hemiScale;
    }
    if (ud.lights.keyLight) {
      ud.lights.keyLight.intensity = base.key * keyScale;
    }
    if (ud.lights.fillLight && ud.useFillLight) {
      ud.lights.fillLight.intensity = base.fill * fillScale;
    }
    if (ud.fogEnabled && this.scene?.fog?.isFogExp2) {
      this.scene.fog.density = ud.baseFogDensity * (1 + darkness * 1.65);
    }
  }

  _syncHidingExposureConfig(resolvedHiding) {
    const exp = this._hidingExposureState;
    if (!resolvedHiding || !resolvedHiding.active || resolvedHiding.transitionOnly) {
      this._resetHidingExposureState();
      return;
    }

    const spotSpec = resolvedHiding.spotType
      ? HIDING_SPOT_CONFIG[resolvedHiding.spotType] || null
      : null;

    const maxDurationSec = Math.max(
      5,
      Number.isFinite(resolvedHiding.maxDurationSec)
        ? resolvedHiding.maxDurationSec
        : spotSpec?.maxDurationSec || 22
    );
    const warningRatio = clamp(
      Number.isFinite(resolvedHiding.warningRatio)
        ? resolvedHiding.warningRatio
        : spotSpec?.warningRatio || 0.72,
      0.05,
      0.99
    );
    const flashlightExposureRate = Math.max(
      0.01,
      Number.isFinite(resolvedHiding.flashlightExposureRate)
        ? resolvedHiding.flashlightExposureRate
        : spotSpec?.flashlightExposureRate || 0.45
    );
    const flashlightDetectRange = Math.max(
      0,
      Number.isFinite(resolvedHiding.flashlightDetectRange)
        ? resolvedHiding.flashlightDetectRange
        : spotSpec?.flashlightDetectRange || 7.5
    );

    const sameSpot =
      exp.active &&
      this._hidingInteraction?.spotType === resolvedHiding.spotType;

    exp.active = true;
    exp.maxDurationSec = maxDurationSec;
    exp.warningRatio = warningRatio;
    exp.flashlightExposureRate = flashlightExposureRate;
    exp.flashlightDetectRange = flashlightDetectRange;

    if (!sameSpot) {
      exp.timeHiddenSec = 0;
      exp.exposure = 0;
      exp.compromised = false;
    }

    const lit = this._isFlashlightLit();
    exp.flashlightLeak = lit;
    exp.warning = Boolean(
      exp.compromised ||
        lit ||
        exp.timeHiddenSec / maxDurationSec >= warningRatio
    );
  }

  _resetHidingExposureState() {
    const exp = this._hidingExposureState;
    exp.active = false;
    exp.timeHiddenSec = 0;
    exp.exposure = 0;
    exp.warning = false;
    exp.flashlightLeak = false;
    exp.compromised = false;
  }

  _stepHidingExposure(dt) {
    const exp = this._hidingExposureState;
    if (
      !this._hidingInteraction?.active ||
      this._hidingInteraction.transitionOnly ||
      this._isGameOver ||
      this._hasWon
    ) {
      if (exp.active) {
        this._resetHidingExposureState();
      }
      return;
    }

    const mgr = this.hidingSpotManager;
    if (mgr && !mgr.isDisposed && mgr.isPlayerHiding()) {
      const status = mgr.getStealthStatus();
      const activeSpot = mgr.getActiveSpot();
      const maxDur = Math.max(
        5,
        Number.isFinite(activeSpot?.config?.maxDurationSec)
          ? activeSpot.config.maxDurationSec
          : exp.maxDurationSec || 22
      );
      const timeRemaining = Number.isFinite(status?.hidingTimeRemainingSec)
        ? Math.max(0, status.hidingTimeRemainingSec)
        : maxDur;
      exp.active = true;
      exp.maxDurationSec = maxDur;
      exp.timeHiddenSec = Math.max(0, maxDur - timeRemaining);
      exp.exposure = clamp(status?.hidingExposure ?? 0, 0, 1);
      exp.warning = Boolean(status?.hidingWarning);
      exp.flashlightLeak = Boolean(status?.hidingFlashlightLeak);
      exp.compromised = Boolean(status?.hidingCompromised);
      exp.flashlightDetectRange =
        activeSpot?.config?.flashlightDetectRange ?? exp.flashlightDetectRange;
      return;
    }

    if (!exp.active) {
      this._syncHidingExposureConfig(this._hidingInteraction);
    }

    if (dt > 0) {
      exp.timeHiddenSec += dt;
    }

    const maxDur = Math.max(5, exp.maxDurationSec || 22);
    const timeRatio = exp.timeHiddenSec / maxDur;
    const flashlightOn = Boolean(
      this._flashlightActive && this._battery > 0 && !this._isGameOver && !this._hasWon
    );
    exp.flashlightLeak = flashlightOn;

    if (flashlightOn) {
      exp.exposure = Math.min(
        1,
        exp.exposure + (exp.flashlightExposureRate || 0.45) * dt
      );
    } else {
      const baselineExposure =
        timeRatio > exp.warningRatio
          ? (timeRatio - exp.warningRatio) /
            Math.max(0.05, 1 - exp.warningRatio)
          : 0;
      if (exp.exposure > baselineExposure) {
        exp.exposure = Math.max(
          baselineExposure,
          exp.exposure - dt * HIDING_EXPOSURE_DECAY_RATE
        );
      } else {
        exp.exposure = baselineExposure;
      }
    }

    if (exp.exposure >= 1.0 || exp.timeHiddenSec >= maxDur) {
      exp.compromised = true;
      exp.exposure = 1.0;
    }

    exp.warning = Boolean(
      exp.compromised || exp.flashlightLeak || timeRatio >= exp.warningRatio
    );
  }

  _refreshNearbyHidingSpot(playerPos = null) {
    if (
      this.isDisposed ||
      !this._initialized ||
      this._isGameOver ||
      this._hasWon ||
      this.isSequenceProtected() ||
      this._hazardInteraction?.active ||
      this._hidingCoordinator?.isActive?.() ||
      this.hidingSpotManager?.isPlayerHiding?.()
    ) {
      this._nearbyHidingSpot = null;
      return null;
    }

    const mgr = this.hidingSpotManager;
    const maze = this.mazeSceneData?.maze ?? null;
    if (!mgr || mgr.isDisposed) {
      this._nearbyHidingSpot = null;
      return null;
    }

    const pos =
      playerPos ||
      this.playerController?.getPosition?.(this._currPlayerPosScratch) ||
      null;
    if (!pos) {
      this._nearbyHidingSpot = null;
      return null;
    }

    const cell = maze
      ? worldToGrid(pos.x, pos.z, maze, this._currCellScratch)
      : null;
    this._hidingFindOptionsScratch.propColliders =
      this.mazeController?.propColliders || null;
    this._nearbyHidingSpot =
      mgr.findNearestInteractable(pos, cell, this._hidingFindOptionsScratch) ||
      null;
    return this._nearbyHidingSpot;
  }

  _getActiveHidingDenial() {
    const denial = this._hidingDenialFeedback;
    if (!denial) return null;
    if (nowMilliseconds() >= denial.expiresAtMs) {
      this._hidingDenialFeedback = null;
      return null;
    }
    return denial;
  }

  _buildResolvedStealthState() {
    const manual =
      this._stealthState && typeof this._stealthState === 'object'
        ? this._stealthState
        : null;
    const coordSnap = this._hidingCoordinator?.getSnapshot?.() || null;
    const isCoordActive = Boolean(coordSnap?.active);
    const isHiding = Boolean(
      manual && typeof manual.isHiding === 'boolean'
        ? manual.isHiding
        : isCoordActive ||
            (this._hidingInteraction?.active &&
              !this._hidingInteraction.transitionOnly)
    );
    const isHazardActive = Boolean(
      manual && typeof manual.isHazardActive === 'boolean'
        ? manual.isHazardActive
        : (this._hazardInteraction?.active &&
            this._hazardInteraction.disallowWeapon) ||
            (this._arrivalInteraction?.active &&
              this._arrivalInteraction.disallowWeapon) ||
            this.isAnyHazardInteractionActive()
    );
    const activeSpot =
      this._hidingCoordinator?.getActiveSpot?.() ||
      this.hidingSpotManager?.getActiveSpot?.() ||
      null;
    const nearbySpot = !isCoordActive ? this._nearbyHidingSpot : null;
    const activeDenial = this._getActiveHidingDenial();
    const hidingSpotType =
      manual?.hidingSpotType ??
      coordSnap?.spotType ??
      this._hidingInteraction?.spotType ??
      null;
    const isTransitioning = Boolean(coordSnap?.isTransitioning);
    const isConcealed = Boolean(
      coordSnap?.isConcealed ||
        (!isCoordActive &&
          this._hidingInteraction?.active &&
          this._hidingInteraction.isConcealed)
    );
    const exp = this._hidingExposureState;
    const flashlightExposed = Boolean(
      isHiding &&
        !isTransitioning &&
        (exp.active ? exp.flashlightLeak : this._isFlashlightLit())
    );
    const hidingWarning = Boolean(
      manual && typeof manual.hidingWarning === 'boolean'
        ? manual.hidingWarning
        : isHiding && !isTransitioning && (exp.warning || flashlightExposed)
    );
    const hidingFlashlightLeak = Boolean(
      manual && typeof manual.hidingFlashlightLeak === 'boolean'
        ? manual.hidingFlashlightLeak
        : flashlightExposed
    );
    const hidingCompromised = Boolean(
      manual && typeof manual.hidingCompromised === 'boolean'
        ? manual.hidingCompromised
        : isHiding && !isTransitioning && exp.compromised
    );
    const hidingExposure = isHiding
      ? clamp(
          Number.isFinite(manual?.hidingExposure)
            ? manual.hidingExposure
            : exp.exposure,
          0,
          1
        )
      : 0;
    const flashlightDetectRange = isHiding ? exp.flashlightDetectRange : 0;
    const hidingTimeRemainingSec =
      isHiding && !isTransitioning
        ? Math.max(0, (exp.maxDurationSec || 22) - exp.timeHiddenSec)
        : 0;

    const hidingSpotLabel =
      activeSpot?.config?.shortLabel ||
      activeSpot?.config?.label ||
      (hidingSpotType ? HIDING_SPOT_CONFIG[hidingSpotType]?.shortLabel : null) ||
      null;
    const nearbyHidingPrompt = nearbySpot?.prompt || null;
    const exitHidingPrompt =
      isConcealed && !isTransitioning
        ? activeSpot?.config?.exitPrompt ||
          (hidingSpotType ? HIDING_SPOT_CONFIG[hidingSpotType]?.exitPrompt : null) ||
          'Exit Hiding'
        : null;
    const interactionState = activeDenial
      ? 'denied'
      : coordSnap?.isEntering
        ? 'entering'
        : coordSnap?.isExiting
          ? 'exiting'
          : isConcealed
            ? 'concealed'
            : nearbySpot
              ? 'available'
              : 'idle';
    const interactionPrompt =
      activeDenial?.message ||
      exitHidingPrompt ||
      nearbyHidingPrompt ||
      null;

    const rubbleSnap = this.rubbleController?.getInteractionSnapshot?.() || null;
    const furnitureSnap =
      this.furnitureController?.getInteractionSnapshot?.() || null;
    const pipesSnap = this.pipesController?.getInteractionSnapshot?.() || null;
    const steamRepairSnap =
      this.steamRepairController?.getInteractionSnapshot?.() || null;
    const electricalSnap =
      this.electricalWiringController?.getInteractionSnapshot?.() || null;
    const floorGrateSnap =
      this.floorGrateController?.getInteractionSnapshot?.() || null;
    const wallCollapseSnap =
      this.wallCollapseController?.getInteractionSnapshot?.() || null;
    const waterTankSnap =
      this.waterTankController?.getInteractionSnapshot?.() || null;
    const suspendedMachinerySnap =
      this.suspendedMachineryController?.getInteractionSnapshot?.() || null;
    const ventilationDuctSnap =
      this.ventilationDuctController?.getInteractionSnapshot?.() || null;
    const nearbyHazard = this.hazardManager?.nearbyInteractable || null;

    const hasP05HazardTelemetry = Boolean(
      rubbleSnap?.canPickup ||
        rubbleSnap?.canPlace ||
        rubbleSnap?.isCarrying ||
        rubbleSnap?.feedbackMessage ||
        (rubbleSnap?.state && rubbleSnap.state !== 'idle') ||
        furnitureSnap?.canGrip ||
        furnitureSnap?.isHandling ||
        furnitureSnap?.feedbackMessage ||
        (furnitureSnap?.state && furnitureSnap.state !== 'idle') ||
        pipesSnap?.canGrip ||
        pipesSnap?.isHandling ||
        pipesSnap?.isCarrying ||
        pipesSnap?.feedbackMessage ||
        (pipesSnap?.state && pipesSnap.state !== 'idle') ||
        steamRepairSnap?.isRepairing ||
        steamRepairSnap?.reachableHazardId ||
        electricalSnap?.isNeutralizing ||
        electricalSnap?.reachableHazardId ||
        floorGrateSnap?.isSecuring ||
        (floorGrateSnap?.state && floorGrateSnap.state !== 'idle') ||
        wallCollapseSnap?.isClearing ||
        (wallCollapseSnap?.state && wallCollapseSnap.state !== 'idle') ||
        waterTankSnap?.isClearing ||
        (waterTankSnap?.state && waterTankSnap.state !== 'idle') ||
        suspendedMachinerySnap?.isClearing ||
        (suspendedMachinerySnap?.state && suspendedMachinerySnap.state !== 'idle') ||
        ventilationDuctSnap?.isClearing ||
        (ventilationDuctSnap?.state && ventilationDuctSnap.state !== 'idle') ||
        nearbyHazard
    );

    if (
      !manual &&
      !isHiding &&
      !isHazardActive &&
      !hidingSpotType &&
      !nearbySpot &&
      !activeDenial &&
      !hasP05HazardTelemetry
    ) {
      return null;
    }
    return {
      ...(manual || {}),
      isHiding,
      isHazardActive,
      hidingSpotId: activeSpot?.id || nearbySpot?.id || null,
      hidingSpotType,
      hidingSpotLabel,
      hidingExposure,
      hidingWarning,
      hidingFlashlightLeak,
      hidingCompromised,
      flashlightExposed,
      flashlightDetectRange,
      hidingTimeRemainingSec,
      hidingLeakPrompt: hidingFlashlightLeak ? HIDING_LEAK_PROMPT : null,
      nearbyHidingSpotId: nearbySpot?.id || null,
      nearbyHidingSpotType: nearbySpot?.type || null,
      nearbyHidingSpotLabel:
        nearbySpot?.shortLabel || nearbySpot?.label || null,
      nearbyHidingPrompt,
      exitHidingPrompt,
      interactionState,
      interactionPrompt,
      hidingDenialReason: activeDenial?.reason || null,
      rubbleState: rubbleSnap?.state || 'idle',
      rubbleCanPickup: Boolean(rubbleSnap?.canPickup),
      rubbleCanPlace: Boolean(rubbleSnap?.canPlace),
      rubblePlacementValid: Boolean(rubbleSnap?.placementValid),
      rubbleTargetedPieceId: rubbleSnap?.targetedPieceId || null,
      rubbleCarriedPieceId: rubbleSnap?.carriedPieceId || null,
      rubbleFeedback: rubbleSnap?.feedbackMessage || null,
      furnitureState: furnitureSnap?.state || 'idle',
      furnitureCanGrip: Boolean(furnitureSnap?.canGrip),
      furnitureIsHandling: Boolean(furnitureSnap?.isHandling),
      furnitureGripAttached: Boolean(furnitureSnap?.gripAttached),
      furnitureTargetedHazardId: furnitureSnap?.targetedHazardId || null,
      furnitureActiveHazardId: furnitureSnap?.activeHazardId || null,
      furnitureFeedback: furnitureSnap?.feedbackMessage || null,
      pipesState: pipesSnap?.state || 'idle',
      pipesCanGrip: Boolean(pipesSnap?.canGrip),
      pipesIsHandling: Boolean(pipesSnap?.isHandling),
      pipesIsCarrying: Boolean(pipesSnap?.isCarrying),
      pipesGripAttached: Boolean(pipesSnap?.gripAttached),
      pipesTargetedHazardId: pipesSnap?.targetedHazardId || null,
      pipesActiveHazardId: pipesSnap?.activeHazardId || null,
      pipesCanPlaceValid: Boolean(pipesSnap?.canPlaceValid),
      pipesFeedback: pipesSnap?.feedbackMessage || null,
      steamRepairState: steamRepairSnap?.state || 'idle',
      steamRepairActive: Boolean(steamRepairSnap?.isRepairing),
      steamRepairProgress: steamRepairSnap?.progress || 0,
      steamRepairTapeProgress: steamRepairSnap?.tapeProgress || 0,
      steamRepairReachableHazardId:
        steamRepairSnap?.reachableHazardId || null,
      electricalWiringState: electricalSnap?.state || 'idle',
      electricalWiringActive: Boolean(electricalSnap?.isNeutralizing),
      electricalWiringProgress: electricalSnap?.progress || 0,
      electricalWiringLeverProgress: electricalSnap?.leverProgress || 0,
      electricalWiringPhase: electricalSnap?.phase || 'idle',
      electricalWiringReachableHazardId:
        electricalSnap?.reachableHazardId || null,
      floorGrateState: floorGrateSnap?.state || 'idle',
      floorGrateActive: Boolean(floorGrateSnap?.isSecuring),
      floorGrateProgress: floorGrateSnap?.progress || 0,
      wallCollapseState: wallCollapseSnap?.state || 'idle',
      wallCollapseActive: Boolean(wallCollapseSnap?.isClearing),
      wallCollapseProgress: wallCollapseSnap?.progress || 0,
      waterTankState: waterTankSnap?.state || 'idle',
      waterTankActive: Boolean(waterTankSnap?.isClearing),
      waterTankProgress: waterTankSnap?.progress || 0,
      suspendedMachineryState: suspendedMachinerySnap?.state || 'idle',
      suspendedMachineryActive: Boolean(suspendedMachinerySnap?.isClearing),
      suspendedMachineryProgress: suspendedMachinerySnap?.progress || 0,
      ventilationDuctState: ventilationDuctSnap?.state || 'idle',
      ventilationDuctActive: Boolean(ventilationDuctSnap?.isClearing),
      ventilationDuctProgress: ventilationDuctSnap?.progress || 0,
      nearbyHazardId: nearbyHazard?.id || null,
      nearbyHazardType: nearbyHazard?.type || null,
      nearbyHazardAction: nearbyHazard?.action || null,
      nearbyHazardLabel: nearbyHazard?.label || null,
      nearbyHazardShortLabel: nearbyHazard?.shortLabel || null,
    };
  }

  getSpecialCameraState() {
    const stealthState = this._buildResolvedStealthState();
    const coordSnap = this._hidingCoordinator?.getSnapshot?.() || null;
    const isHiding = Boolean(
      coordSnap?.active || this._hidingInteraction?.active
    );
    const isTransitioning = Boolean(coordSnap?.isTransitioning);
    const isConcealed = Boolean(
      coordSnap?.isConcealed ||
        (!coordSnap?.active &&
          this._hidingInteraction?.active &&
          this._hidingInteraction.isConcealed)
    );
    const blockedInteractive = Boolean(
      this.isDisposed ||
        this._paused ||
        this._isGameOver ||
        this._hasWon ||
        this.isSequenceProtected() ||
        this._hazardInteraction?.active
    );
    return {
      isHiding,
      hidingSpotId: stealthState?.hidingSpotId ?? null,
      hidingSpotType:
        coordSnap?.spotType ?? this._hidingInteraction?.spotType ?? null,
      hidingSpotLabel: stealthState?.hidingSpotLabel ?? null,
      hidingPhase: coordSnap?.state || (isConcealed ? 'concealed' : 'idle'),
      hidingTransitionOnly: Boolean(
        isTransitioning || this._hidingInteraction?.transitionOnly
      ),
      isEnteringHiding: Boolean(coordSnap?.isEntering),
      isExitingHiding: Boolean(coordSnap?.isExiting),
      isConcealed,
      hidePlayerMesh: Boolean(
        this._hidingInteraction?.active &&
          this._hidingInteraction.hidePlayerMesh
      ),
      nearbyHidingSpotId: stealthState?.nearbyHidingSpotId ?? null,
      nearbyHidingSpotType: stealthState?.nearbyHidingSpotType ?? null,
      nearbyHidingSpotLabel: stealthState?.nearbyHidingSpotLabel ?? null,
      nearbyHidingPrompt: stealthState?.nearbyHidingPrompt ?? null,
      exitHidingPrompt: stealthState?.exitHidingPrompt ?? null,
      interactionPrompt: stealthState?.interactionPrompt ?? null,
      canInteractHiding: Boolean(
        !blockedInteractive && !isHiding && stealthState?.nearbyHidingSpotId
      ),
      canExitHiding: Boolean(!blockedInteractive && isConcealed && !isTransitioning),
      isHazardActive: Boolean(
        this._hazardInteraction?.active || this.isAnyHazardInteractionActive()
      ),
      isCarryingHazardObject: this.isCarryingHazardObject(),
      hazardKind: this._hazardInteraction?.kind ?? null,
      isArrivalActive: Boolean(
        this._arrivalInteraction?.active || this._arrivalState?.active
      ),
      isLevelTransitionActive: this.isLevelTransitionActive(),
      sequenceProtected: this.isSequenceProtected(),
      movementLocked: this._isMovementLocked(),
      weaponBlockedReason: this._getWeaponBlockReason(),
      canSwitchCameraMode: this.canSwitchCameraMode(),
      queuedCameraMode: this._queuedCameraMode,
      flashlightActive: Boolean(this._flashlightActive),
      flashlightLit: this._isFlashlightLit(),
      hidingFlashlightLeak: Boolean(stealthState?.hidingFlashlightLeak),
      hidingCompromised: Boolean(stealthState?.hidingCompromised),
      hidingExposure: stealthState?.hidingExposure ?? 0,
      hidingTimeRemainingSec: stealthState?.hidingTimeRemainingSec ?? 0,
      stealthState,
    };
  }

  _publishSpecialCameraState(force = false) {
    if (this.isDisposed || !this._onSpecialCameraStateChange) return;
    const prev = this._lastPublishedSpecialState;

    const hasHazards = (this.hazardManager?.getCount?.() || 0) > 0;
    // Zero-allocation fast path for steady-state frames when no special camera/stealth
    // interaction, nearby hiding target, or active/targeted hazard is present.
    if (
      !force &&
      prev &&
      !prev.stealthState &&
      !prev._stealthKey &&
      !this._stealthState &&
      !this._nearbyHidingSpot &&
      !this._hidingDenialFeedback &&
      !this._hidingCoordinator?.isActive?.() &&
      !this._hidingInteraction?.active &&
      !this._hazardInteraction?.active &&
      !this._arrivalInteraction?.active &&
      !this._arrivalState?.active &&
      !this._levelTransitionState?.active &&
      !this.isAnyHazardInteractionActive() &&
      !this.rubbleController?.targetedPiece &&
      !this.furnitureController?.getTargetedHazard?.() &&
      !this.pipesController?.getTargetedHazard?.() &&
      !this.hazardManager?.nearbyInteractable &&
      !hasHazards
    ) {
      const movementLocked = this._isMovementLocked();
      const weaponBlockedReason = this._getWeaponBlockReason();
      const canSwitchCameraMode = this.canSwitchCameraMode();
      const sequenceProtected = this.isSequenceProtected();
      if (
        prev.isHiding === false &&
        prev.hidingSpotType === null &&
        prev.hidingTransitionOnly === false &&
        prev.isConcealed === false &&
        prev.hidePlayerMesh === false &&
        prev.nearbyHidingSpotId === null &&
        prev.canInteractHiding === false &&
        prev.canExitHiding === false &&
        prev.isHazardActive === false &&
        prev.hazardKind === null &&
        prev.isArrivalActive === false &&
        prev.isLevelTransitionActive === false &&
        prev.sequenceProtected === sequenceProtected &&
        prev.movementLocked === movementLocked &&
        prev.weaponBlockedReason === weaponBlockedReason &&
        prev.canSwitchCameraMode === canSwitchCameraMode &&
        prev.queuedCameraMode === this._queuedCameraMode &&
        prev.hidingFlashlightLeak === false &&
        prev.hidingCompromised === false
      ) {
        return;
      }
    }

    const next = this.getSpecialCameraState();
    const s = next.stealthState;
    const stealthKey = s
      ? `${s.isHiding ? 1 : 0}:${s.isHazardActive ? 1 : 0}:${s.hidingSpotType || ''}:${s.nearbyHidingSpotId || ''}:${s.interactionPrompt || ''}:${s.interactionState || ''}:${s.hidingFlashlightLeak ? 1 : 0}:${s.hidingWarning ? 1 : 0}:${s.hidingCompromised ? 1 : 0}:${Math.round(s.hidingTimeRemainingSec || 0)}|${s.rubbleState}:${s.rubbleCanPickup ? 1 : 0}:${s.rubbleCanPlace ? 1 : 0}:${s.rubblePlacementValid ? 1 : 0}:${s.rubbleTargetedPieceId || ''}:${s.rubbleCarriedPieceId || ''}:${s.rubbleFeedback || ''}|${s.furnitureState}:${s.furnitureCanGrip ? 1 : 0}:${s.furnitureIsHandling ? 1 : 0}:${s.furnitureGripAttached ? 1 : 0}:${s.furnitureTargetedHazardId || ''}:${s.furnitureActiveHazardId || ''}:${s.furnitureFeedback || ''}|${s.pipesState}:${s.pipesCanGrip ? 1 : 0}:${s.pipesIsHandling ? 1 : 0}:${s.pipesIsCarrying ? 1 : 0}:${s.pipesGripAttached ? 1 : 0}:${s.pipesTargetedHazardId || ''}:${s.pipesActiveHazardId || ''}:${s.pipesFeedback || ''}|${s.steamRepairState}:${s.steamRepairActive ? 1 : 0}:${s.steamRepairReachableHazardId || ''}:${Math.round((s.steamRepairProgress || 0) * 50)}|${s.electricalWiringState}:${s.electricalWiringActive ? 1 : 0}:${s.electricalWiringPhase || ''}:${s.electricalWiringReachableHazardId || ''}:${Math.round((s.electricalWiringProgress || 0) * 50)}|${s.floorGrateState}:${s.floorGrateActive ? 1 : 0}:${Math.round((s.floorGrateProgress || 0) * 50)}|${s.wallCollapseState}:${s.wallCollapseActive ? 1 : 0}:${Math.round((s.wallCollapseProgress || 0) * 50)}|${s.waterTankState}:${s.waterTankActive ? 1 : 0}:${Math.round((s.waterTankProgress || 0) * 50)}|${s.suspendedMachineryState}:${s.suspendedMachineryActive ? 1 : 0}:${Math.round((s.suspendedMachineryProgress || 0) * 50)}|${s.ventilationDuctState}:${s.ventilationDuctActive ? 1 : 0}:${Math.round((s.ventilationDuctProgress || 0) * 50)}|${s.nearbyHazardId || ''}:${s.nearbyHazardAction || ''}`
      : '';
    const prevStealthKey = prev?._stealthKey || '';

    const changed =
      force ||
      !prev ||
      prev.isHiding !== next.isHiding ||
      prev.hidingSpotId !== next.hidingSpotId ||
      prev.hidingSpotType !== next.hidingSpotType ||
      prev.hidingPhase !== next.hidingPhase ||
      prev.hidingTransitionOnly !== next.hidingTransitionOnly ||
      prev.isConcealed !== next.isConcealed ||
      prev.hidePlayerMesh !== next.hidePlayerMesh ||
      prev.nearbyHidingSpotId !== next.nearbyHidingSpotId ||
      prev.canInteractHiding !== next.canInteractHiding ||
      prev.canExitHiding !== next.canExitHiding ||
      prev.isHazardActive !== next.isHazardActive ||
      prev.isCarryingHazardObject !== next.isCarryingHazardObject ||
      prev.hazardKind !== next.hazardKind ||
      prev.isArrivalActive !== next.isArrivalActive ||
      prev.isLevelTransitionActive !== next.isLevelTransitionActive ||
      prev.sequenceProtected !== next.sequenceProtected ||
      prev.movementLocked !== next.movementLocked ||
      prev.weaponBlockedReason !== next.weaponBlockedReason ||
      prev.canSwitchCameraMode !== next.canSwitchCameraMode ||
      prev.queuedCameraMode !== next.queuedCameraMode ||
      prev.hidingFlashlightLeak !== next.hidingFlashlightLeak ||
      prev.hidingCompromised !== next.hidingCompromised ||
      stealthKey !== prevStealthKey;

    if (!changed) return;
    this._lastPublishedSpecialState = { ...next, _stealthKey: stealthKey };
    this._perfDiagnostics?.recordSessionHudPublish('specialCamera');
    try {
      this._onSpecialCameraStateChange(next);
    } catch {
      // Isolate HUD listener errors from frame loop.
    }
  }

  findNearestInteractableHidingSpot() {
    return this._refreshNearbyHidingSpot();
  }

  getHidingState() {
    const coordSnap = this._hidingCoordinator?.getSnapshot?.() || null;
    const nearby = coordSnap?.active ? null : this._nearbyHidingSpot;
    const special = this.getSpecialCameraState();
    return {
      isActive: Boolean(coordSnap?.active || this._hidingInteraction?.active),
      isEntering: Boolean(coordSnap?.isEntering),
      isConcealed: special.isConcealed,
      isExiting: Boolean(coordSnap?.isExiting),
      isTransitioning: Boolean(coordSnap?.isTransitioning),
      isBlockingMovement: this._isMovementLocked(),
      phase: special.hidingPhase,
      spotId: special.hidingSpotId,
      spotType: special.hidingSpotType,
      spotLabel: special.hidingSpotLabel,
      nearbySpot: nearby ? { ...nearby } : null,
      prompt: special.interactionPrompt,
      canInteract: special.canInteractHiding,
      canExit: special.canExitHiding,
      exposure: special.hidingExposure,
      timeRemainingSec: special.hidingTimeRemainingSec,
      flashlightLeak: special.hidingFlashlightLeak,
      compromised: special.hidingCompromised,
    };
  }

  startHidingEntry(spotOrId, options = {}) {
    if (
      this.isDisposed ||
      !this._initialized ||
      this._paused ||
      this._isGameOver ||
      this._hasWon ||
      this.isSequenceProtected() ||
      this._hazardInteraction?.active
    ) {
      return { handled: false, action: null, reason: 'blocked' };
    }
    if (!this._hidingCoordinator) {
      return { handled: false, action: null, reason: 'unavailable' };
    }
    const nowMs = nowMilliseconds();
    if (nowMs - this._lastHidingInteractMs < 180) {
      return { handled: false, action: null, reason: 'debounced' };
    }
    if (this._hidingCoordinator.isTransitioning()) {
      return { handled: false, action: null, reason: 'transition_in_progress' };
    }
    if (this._hidingCoordinator.isConcealed()) {
      return { handled: false, action: null, reason: 'already_concealed' };
    }

    const res = this._hidingCoordinator.startEntry(spotOrId, options);
    this._lastHidingInteractMs = nowMs;
    if (res?.denied) {
      this._hidingDenialFeedback = {
        reason: res.reason || 'threat',
        message: res.message || 'Cannot hide right now',
        expiresAtMs: nowMs + 1800,
      };
      this._publishSpecialCameraState(true);
      return res;
    }
    if (res?.handled) {
      this._hidingDenialFeedback = null;
      this._nearbyHidingSpot = null;
      this._syncMovementLockToController();
      this._publishWeaponHud(true);
      this._publishSpecialCameraState(true);
    }
    return res;
  }

  interactWithNearestHidingSpot(options = {}) {
    if (
      this.isDisposed ||
      !this._initialized ||
      this._paused ||
      this._isGameOver ||
      this._hasWon ||
      this.isSequenceProtected() ||
      this._hazardInteraction?.active
    ) {
      return { handled: false, action: null, reason: 'blocked' };
    }
    if (
      this._hidingCoordinator?.isConcealed?.() ||
      this.hidingSpotManager?.isPlayerHiding?.()
    ) {
      return this.exitHidingSpot(options);
    }
    if (this._hidingCoordinator?.isTransitioning?.()) {
      return { handled: false, action: null, reason: 'transition_in_progress' };
    }
    const nearest = this.findNearestInteractableHidingSpot();
    if (!nearest) {
      return { handled: false, action: null, reason: 'no_spot_nearby' };
    }
    return this.startHidingEntry(nearest, options);
  }

  exitHidingSpot(options = {}) {
    if (
      this.isDisposed ||
      !this._initialized ||
      this._paused ||
      this._isGameOver ||
      this._hasWon ||
      this.isSequenceProtected()
    ) {
      return { handled: false, action: null, reason: 'blocked' };
    }
    if (!this._hidingCoordinator) {
      return { handled: false, action: null, reason: 'unavailable' };
    }
    const forced = Boolean(options?.forced);
    const nowMs = nowMilliseconds();
    if (!forced && nowMs - this._lastHidingInteractMs < 180) {
      return { handled: false, action: null, reason: 'debounced' };
    }
    const res = this._hidingCoordinator.startExit(options);
    if (res?.handled) {
      this._lastHidingInteractMs = nowMs;
      this._hidingDenialFeedback = null;
      this._syncMovementLockToController();
      this._publishWeaponHud(true);
      this._publishSpecialCameraState(true);
    }
    return res;
  }

  toggleHidingSpot(options = {}) {
    return this.interactWithNearestHidingSpot(options);
  }

  setHidingState(poseOrConfig = null, overrides = null) {
    if (this.isDisposed) return null;
    const resolved = resolveHidingCameraPose(poseOrConfig, overrides);
    if (!resolved) {
      return this.clearHidingState();
    }

    this._syncHidingExposureConfig(resolved);
    this._hidingInteraction = resolved;

    if (this.playerController && !this.playerController.isDisposed) {
      const elevatedMount = Boolean(
        resolved.spotType === HIDING_SPOT_TYPES.ELEVATED_PLATFORM ||
          resolved.spotType === HIDING_SPOT_TYPES.MACHINERY_HIDING ||
          resolved.spotType === HIDING_SPOT_TYPES.FLOOR_HATCH ||
          resolved.suppressVerticalGrounding ||
          (Number.isFinite(resolved.playerOffsetY) &&
            Math.abs(resolved.playerOffsetY) > 0.05) ||
          (Number.isFinite(resolved.playerPosition?.y) &&
            Math.abs(resolved.playerPosition.y) > 0.05)
      );
      this.playerController.setVerticalGroundingSuppressed?.(elevatedMount, {
        syncFloorHeight: !elevatedMount,
      });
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
    this._updateFlashlightShadowCache();
    this._syncCameraFov(true);
    this._publishWeaponHud(true);
    this._publishSpecialCameraState(true);
    return this.getSpecialCameraState();
  }

  get hidingSpotManager() {
    return this.mazeController?.hidingSpotManager || null;
  }

  get enemyManager() {
    return this._externalEnemyManager || this.mazeController?.enemyManager || null;
  }

  get hazardManager() {
    return this.mazeController?.hazardManager || null;
  }

  get _currentMaze() {
    return this.mazeSceneData?.maze ?? null;
  }

  get _mazeGroup() {
    return this.mazeController?.mazeGroup || null;
  }

  get _playerGroup() {
    return this.mazeController?.playerGroup || null;
  }

  get _propCollisionIndex() {
    return this.mazeController?.propColliders || null;
  }

  get _motionSample() {
    return this._animatorMotionScratch;
  }

  get _playerAnimator() {
    return this.mazeController?.playerAnimator || null;
  }

  get elevatorSceneryGroup() {
    return this.mazeController?.elevatorSceneryGroup || null;
  }

  get movementConfig() {
    const cfg = this.playerController?.config;
    this._movementConfigScratch.radius = cfg?.radius ?? PLAYER_RADIUS;
    this._movementConfigScratch.walkSpeed =
      cfg?.walkSpeed ?? DEFAULT_PLAYER_MOVEMENT_CONFIG.walkSpeed;
    this._movementConfigScratch.sprintSpeed =
      cfg?.sprintSpeed ?? DEFAULT_PLAYER_MOVEMENT_CONFIG.sprintSpeed;
    return this._movementConfigScratch;
  }

  get _arrivalActive() {
    return Boolean(this._arrivalInteraction?.active || this._arrivalState?.active);
  }

  get isGameOver() {
    return Boolean(this._isGameOver);
  }

  get hasWon() {
    return Boolean(this._hasWon);
  }

  get isPaused() {
    return Boolean(this._paused);
  }

  getEnemies() {
    return this.enemyManager?.getEnemies?.() || [];
  }

  getPlayerGridCell() {
    const maze = this._currentMaze;
    if (!maze || !this.playerController) return null;
    const pos = this.playerController.getPosition(this._currPlayerPosScratch);
    return worldToGrid(pos.x, pos.z, maze, this._currCellScratch);
  }

  syncPlayerVisibility() {
    if (this.isDisposed || !this._initialized) return;
    if (this.isAnyHazardInteractionActive()) {
      this._enforceWeaponRestrictions(FLARE_FEEDBACK_TYPES.BLOCKED_HAZARD);
    }
    const flags = this._applyPresentationAndWeaponSync(0, null);
    this._syncFlashlightRig(flags);
    this._syncCameraFov(false, flags);
    this._publishWeaponHud(true);
  }

  _notifyStealthChange(force = false) {
    this._publishSpecialCameraState(Boolean(force));
  }

  isHidingBlockingHazardInteraction() {
    return Boolean(
      this._hidingCoordinator?.isActive?.() ||
        this.hidingSpotManager?.isPlayerHiding?.() ||
        this._hidingInteraction?.active
    );
  }

  isHazardBlockingHidingEntry() {
    return Boolean(this.isAnyHazardInteractionActive() || this._hazardInteraction?.active);
  }

  getRubbleController() {
    return this.rubbleController || null;
  }

  getFurnitureController() {
    return this.furnitureController || null;
  }

  getPipesController() {
    return this.pipesController || null;
  }

  getSteamRepairController() {
    return this.steamRepairController || null;
  }

  getElectricalWiringController() {
    return this.electricalWiringController || null;
  }

  getFloorGrateController() {
    return this.floorGrateController || null;
  }

  getWallCollapseController() {
    return this.wallCollapseController || null;
  }

  getWaterTankController() {
    return this.waterTankController || null;
  }

  getSuspendedMachineryController() {
    return this.suspendedMachineryController || null;
  }

  getVentilationDuctController() {
    return this.ventilationDuctController || null;
  }

  isCarryingRubble() {
    return Boolean(this.rubbleController?.isCarrying?.());
  }

  isHandlingFurniture() {
    return Boolean(
      this.furnitureController?.isHandling?.() ||
        this.furnitureController?.isActive?.()
    );
  }

  isHandlingPipes() {
    return Boolean(
      this.pipesController?.isHandling?.() ||
        this.pipesController?.isCarrying?.() ||
        this.pipesController?.isActive?.()
    );
  }

  isRepairingSteamPipe() {
    return Boolean(this.steamRepairController?.isRepairing?.());
  }

  isNeutralizingElectricalWiring() {
    return Boolean(this.electricalWiringController?.isNeutralizing?.());
  }

  isSecuringFloorGrate() {
    return Boolean(this.floorGrateController?.isSecuring?.());
  }

  isClearingWallCollapse() {
    return Boolean(this.wallCollapseController?.isClearing?.());
  }

  isClearingWaterTank() {
    return Boolean(this.waterTankController?.isClearing?.());
  }

  isClearingSuspendedMachinery() {
    return Boolean(this.suspendedMachineryController?.isClearing?.());
  }

  isClearingVentilationDuct() {
    return Boolean(this.ventilationDuctController?.isClearing?.());
  }

  isCarryingHazardObject() {
    return Boolean(
      this.rubbleController?.isCarrying?.() ||
        this.pipesController?.isCarrying?.()
    );
  }

  isAnyHazardInteractionActive() {
    return Boolean(
      this.rubbleController?.isActive?.() ||
        this.furnitureController?.isActive?.() ||
        this.pipesController?.isActive?.() ||
        this.steamRepairController?.isActive?.() ||
        this.electricalWiringController?.isActive?.() ||
        this.floorGrateController?.isActive?.() ||
        this.wallCollapseController?.isActive?.() ||
        this.waterTankController?.isActive?.() ||
        this.suspendedMachineryController?.isActive?.() ||
        this.ventilationDuctController?.isActive?.()
    );
  }

  _syncHazardEngineState() {
    if (this.playerController && !this.playerController.isDisposed) {
      const pos = this.playerController.getPosition(this._currPlayerPosScratch);
      this._playerWorldPos.set(pos.x || 0, pos.y || 0, pos.z || 0);
      this._moveCollisionOptions.radius =
        this.playerController.config?.radius ?? PLAYER_RADIUS;
      this._moveCollisionOptions.maxStepHeight =
        this.playerController.config?.maxStepHeight ??
        DEFAULT_PLAYER_MOVEMENT_CONFIG.maxStepHeight;
    }
    this._moveCollisionOptions.propColliders =
      this.mazeController?.propColliders || null;
    this._moveCollisionOptions.allowStepOver = !Boolean(
      this.playerController?.isVerticalGroundingSuppressed
    );
  }

  _reconcileHazardPlayerTransform(prevX, prevZ, prevYaw, { syncCameraRig = true } = {}) {
    if (!this.playerController || this.playerController.isDisposed) return;
    const dx = this._playerWorldPos.x - prevX;
    const dz = this._playerWorldPos.z - prevZ;
    if (Math.abs(dx) > 1e-6 || Math.abs(dz) > 1e-6) {
      this.playerController.setPosition(
        this._playerWorldPos.x,
        null,
        this._playerWorldPos.z
      );
    }
    const groupYaw = this._playerGroup?.rotation?.y;
    if (Number.isFinite(groupYaw) && Math.abs(normalizeAngle(groupYaw - prevYaw)) > 1e-6) {
      const normYaw = normalizeAngle(groupYaw);
      this._fpBodyYaw = normYaw;
      this.playerController.setYaw(normYaw);
    }
    if (syncCameraRig) {
      this._syncPlayerAnchorToCameraRig();
    }
  }

  _registerP05Controllers(mgr) {
    if (!mgr || mgr.isDisposed) return;
    mgr.attachEngine?.(this);
    mgr.registerController?.('ceiling_rubble', this.rubbleController);
    mgr.registerController?.('rotten_furniture', this.furnitureController);
    mgr.registerController?.('falling_pipes', this.pipesController);
    mgr.registerController?.('steam_repair', this.steamRepairController);
    mgr.registerController?.('electrical_wiring', this.electricalWiringController);
    mgr.registerController?.(HAZARD_TYPES.COLLAPSING_FLOOR_GRATE, this.floorGrateController);
    mgr.registerController?.(HAZARD_TYPES.WALL_COLLAPSE, this.wallCollapseController);
    mgr.registerController?.(HAZARD_TYPES.FALLING_WATER_TANK, this.waterTankController);
    mgr.registerController?.(
      HAZARD_TYPES.FALLING_SUSPENDED_MACHINERY,
      this.suspendedMachineryController
    );
    mgr.registerController?.(
      HAZARD_TYPES.VENTILATION_DUCT_COLLAPSE,
      this.ventilationDuctController
    );
  }

  _unregisterP05Controllers(mgr) {
    if (!mgr) return;
    mgr.unregisterController?.('ceiling_rubble', { dispose: false });
    mgr.unregisterController?.('rotten_furniture', { dispose: false });
    mgr.unregisterController?.('falling_pipes', { dispose: false });
    mgr.unregisterController?.('steam_repair', { dispose: false });
    mgr.unregisterController?.('electrical_wiring', { dispose: false });
    mgr.unregisterController?.(HAZARD_TYPES.COLLAPSING_FLOOR_GRATE, { dispose: false });
    mgr.unregisterController?.(HAZARD_TYPES.WALL_COLLAPSE, { dispose: false });
    mgr.unregisterController?.(HAZARD_TYPES.FALLING_WATER_TANK, { dispose: false });
    mgr.unregisterController?.(HAZARD_TYPES.FALLING_SUSPENDED_MACHINERY, {
      dispose: false,
    });
    mgr.unregisterController?.(HAZARD_TYPES.VENTILATION_DUCT_COLLAPSE, {
      dispose: false,
    });
  }

  _resetP05Controllers() {
    this.rubbleController?.reset?.();
    this.furnitureController?.reset?.();
    this.pipesController?.reset?.();
    this.steamRepairController?.reset?.();
    this.electricalWiringController?.reset?.();
    this.floorGrateController?.reset?.();
    this.wallCollapseController?.reset?.();
    this.waterTankController?.reset?.();
    this.suspendedMachineryController?.reset?.();
    this.ventilationDuctController?.reset?.();
    this._wasFloorGrateActiveForEye = false;
    this._wasWallCollapseActiveForEye = false;
    this._wasWaterTankActiveForEye = false;
    this._wasSuspendedMachineryActiveForEye = false;
    this._wasVentilationDuctActiveForEye = false;
    if (this._animatorMotionScratch) {
      this._animatorMotionScratch.floorGrate = null;
      this._animatorMotionScratch.wallCollapse = null;
      this._animatorMotionScratch.waterTank = null;
      this._animatorMotionScratch.suspendedMachinery = null;
      this._animatorMotionScratch.ventilationDuct = null;
    }
  }

  _interruptP05Controllers(reason = 'interrupt', options = {}) {
    const activeDamageMeta = options?.activeDamageMeta || null;
    if (options?.reset) {
      this._resetP05Controllers();
      return;
    }
    this.rubbleController?.interruptHandling?.();
    this.furnitureController?.interruptHandling?.({ immediate: true, reason });
    this.pipesController?.interruptHandling?.({ immediate: true, reason });
    this.electricalWiringController?.interruptNeutralize?.({
      immediate: true,
      reason,
    });
    if (this.floorGrateController?.isActive?.()) {
      this.floorGrateController.interruptSecure({ immediate: true, reason });
    }
    if (this.wallCollapseController?.isActive?.()) {
      this.wallCollapseController.interruptClear({ immediate: true, reason });
    }
    if (this.waterTankController?.isActive?.()) {
      this.waterTankController.interruptClear({ immediate: true, reason });
    }
    if (this.suspendedMachineryController?.isActive?.()) {
      this.suspendedMachineryController.interruptClear({ immediate: true, reason });
    }
    if (this.ventilationDuctController?.isActive?.()) {
      this.ventilationDuctController.interruptClear({ immediate: true, reason });
    }
    const isSelfSteamTick = Boolean(
      activeDamageMeta &&
        this.steamRepairController?.isRepairing?.() &&
        activeDamageMeta.hazardId &&
        activeDamageMeta.hazardId ===
          this.steamRepairController.getActiveHazard?.()?.id &&
        !activeDamageMeta.enemyId
    );
    if (!isSelfSteamTick) {
      this.steamRepairController?.interruptRepair?.();
    }
  }

  _disposeP05Controllers() {
    const mgr = this.hazardManager;
    this._unregisterP05Controllers(mgr);
    try {
      this.rubbleController?.dispose?.();
    } catch {
      // Ignore controller dispose error.
    }
    this.rubbleController = null;
    try {
      this.furnitureController?.dispose?.();
    } catch {
      // Ignore controller dispose error.
    }
    this.furnitureController = null;
    try {
      this.pipesController?.dispose?.();
    } catch {
      // Ignore controller dispose error.
    }
    this.pipesController = null;
    try {
      this.steamRepairController?.dispose?.();
    } catch {
      // Ignore controller dispose error.
    }
    this.steamRepairController = null;
    try {
      this.electricalWiringController?.dispose?.();
    } catch {
      // Ignore controller dispose error.
    }
    this.electricalWiringController = null;
    try {
      this.floorGrateController?.dispose?.();
    } catch {
      // Ignore controller dispose error.
    }
    this.floorGrateController = null;
    try {
      this.wallCollapseController?.dispose?.();
    } catch {
      // Ignore controller dispose error.
    }
    this.wallCollapseController = null;
    try {
      this.waterTankController?.dispose?.();
    } catch {
      // Ignore controller dispose error.
    }
    this.waterTankController = null;
    try {
      this.suspendedMachineryController?.dispose?.();
    } catch {
      // Ignore controller dispose error.
    }
    this.suspendedMachineryController = null;
    try {
      this.ventilationDuctController?.dispose?.();
    } catch {
      // Ignore controller dispose error.
    }
    this.ventilationDuctController = null;
  }

  handlePrimaryAction(options = {}) {
    if (
      this.isDisposed ||
      !this._initialized ||
      this._paused ||
      this._isGameOver ||
      this._hasWon ||
      this.isSequenceProtected() ||
      this.isLevelTransitionActive() ||
      this._hazardInteraction?.active ||
      this._arrivalActive
    ) {
      return { handled: false, action: null, reason: 'blocked' };
    }

    if (this.isHidingBlockingHazardInteraction()) {
      return this.exitHidingSpot(options);
    }

    if (this.isAnyHazardInteractionActive()) {
      return { handled: false, action: null, reason: 'hazard_busy' };
    }

    this._syncHazardEngineState();
    const prevX = this._playerWorldPos.x;
    const prevZ = this._playerWorldPos.z;
    const prevYaw = this.playerController?.yaw ?? 0;

    const autoHolster = Boolean(options?.autoHolsterWeapon);
    const prepareHandsIfNeeded = () => {
      if (autoHolster && this._equippedSlot === WEAPON_SLOTS.FLARE_GUN) {
        this.equipWeaponSlot(WEAPON_SLOTS.EMPTY_HANDS);
      }
    };

    const ndcOpt = options?.ndc ? { ndc: options.ndc } : null;

    // 1. Ceiling rubble pickup
    if (this.rubbleController) {
      const target = this.rubbleController.updateTargeting(options?.ndc || null);
      if (target) {
        prepareHandsIfNeeded();
        const rubbleRes = this.rubbleController.tryPickup(ndcOpt);
        this._reconcileHazardPlayerTransform(prevX, prevZ, prevYaw);
        if (rubbleRes?.handled) {
          this._enforceWeaponRestrictions(FLARE_FEEDBACK_TYPES.BLOCKED_HAZARD);
          this.syncPlayerVisibility();
          this._publishSpecialCameraState(true);
          return {
            handled: true,
            action: 'rubble_pickup',
            result: rubbleRes,
          };
        }
      }
    }

    // 2. Rotten furniture grip
    if (this.furnitureController) {
      const furnTarget = this.furnitureController.updateTargeting(
        options?.ndc || null
      );
      if (furnTarget) {
        prepareHandsIfNeeded();
        const furnRes = this.furnitureController.tryStartHandling(ndcOpt);
        this._reconcileHazardPlayerTransform(prevX, prevZ, prevYaw);
        if (furnRes?.handled) {
          this._enforceWeaponRestrictions(FLARE_FEEDBACK_TYPES.BLOCKED_HAZARD);
          this.syncPlayerVisibility();
          this._publishSpecialCameraState(true);
          return {
            handled: true,
            action: 'furniture_grip',
            result: furnRes,
          };
        }
      }
    }

    // 3. Falling pipes & fixtures grip
    if (this.pipesController) {
      const pipesTarget = this.pipesController.updateTargeting(
        options?.ndc || null
      );
      if (pipesTarget) {
        prepareHandsIfNeeded();
        const pipesRes = this.pipesController.tryStartHandling(ndcOpt);
        this._reconcileHazardPlayerTransform(prevX, prevZ, prevYaw);
        if (pipesRes?.handled) {
          this._enforceWeaponRestrictions(FLARE_FEEDBACK_TYPES.BLOCKED_HAZARD);
          this.syncPlayerVisibility();
          this._publishSpecialCameraState(true);
          return {
            handled: true,
            action: 'pipes_grip',
            result: pipesRes,
          };
        }
      }
    }

    // 4. Direct interactable hazards (Steam / Electrical / Floor Grate / Wall Collapse / Tanks / Machinery / Duct)
    const mgr = this.hazardManager;
    if (mgr && !mgr.isDisposed) {
      const ctx = this._hazardInteractContextScratch;
      ctx.playerWorldPos = this._playerWorldPos;
      ctx.playerGridCell = this.getPlayerGridCell();
      ctx.maze = this._currentMaze;
      ctx.propColliders = this._propCollisionIndex;
      ctx.engine = this;
      ctx.ndc = options?.ndc || null;
      const nearestHaz = mgr.findNearestInteractable(
        ctx.playerWorldPos,
        ctx.playerGridCell,
        ctx
      );
      if (nearestHaz) {
        prepareHandsIfNeeded();
        const hazRes = mgr.interactWithHazard(nearestHaz.id, ctx);
        this._reconcileHazardPlayerTransform(prevX, prevZ, prevYaw);
        if (hazRes?.handled) {
          if (hazRes.clearAftermath || hazRes.disableHazard) {
            this._syncHazardColliders({ allowPushOut: false });
          }
          const anchor =
            hazRes.hazard?.getInteractionAnchor?.() ||
            nearestHaz?.getInteractionAnchor?.() ||
            this._playerWorldPos;
          if (Number.isFinite(hazRes.emitSoundRange) && hazRes.emitSoundRange > 0) {
            this.emitSound(anchor, hazRes.emitSoundRange, 0.5, {
              hazardId: nearestHaz.id,
              hazardType: nearestHaz.type,
            });
          }
          if (
            !hazRes.isRepairing &&
            !hazRes.isNeutralizing &&
            !hazRes.isSecuring &&
            !hazRes.isClearing
          ) {
            this.audioEngine?.onHazardInteraction?.(
              hazRes.action || 'hazard_interact',
              nearestHaz.type || hazRes.hazard?.type || null,
              anchor
            );
          }
          this._enforceWeaponRestrictions(FLARE_FEEDBACK_TYPES.BLOCKED_HAZARD);
          this.syncPlayerVisibility();
          this._publishSpecialCameraState(true);
          return {
            handled: true,
            action: hazRes.action || 'hazard_interact',
            isRepairing: Boolean(hazRes.isRepairing),
            isNeutralizing: Boolean(hazRes.isNeutralizing),
            isSecuring: Boolean(hazRes.isSecuring),
            isClearing: Boolean(hazRes.isClearing),
            result: hazRes,
          };
        }
        if (hazRes?.reason) {
          this._publishSpecialCameraState(true);
          return {
            handled: false,
            action: hazRes.action || 'hazard_interact',
            reason: hazRes.reason,
            result: hazRes,
          };
        }
      }
    }

    // 5. Fallback to nearest hiding spot
    const nearestSpot = this.findNearestInteractableHidingSpot();
    if (nearestSpot) {
      prepareHandsIfNeeded();
      return this.startHidingEntry(nearestSpot, options);
    }

    return { handled: false, action: null, reason: 'no_target' };
  }

  handleSecondaryAction(options = {}) {
    if (
      this.isDisposed ||
      !this._initialized ||
      this._paused ||
      this._isGameOver ||
      this._hasWon ||
      this.isSequenceProtected() ||
      this.isLevelTransitionActive() ||
      this._hazardInteraction?.active ||
      this._arrivalActive
    ) {
      return { handled: false, action: null, reason: 'blocked' };
    }

    if (this.isHidingBlockingHazardInteraction()) {
      return this.exitHidingSpot(options);
    }

    this._syncHazardEngineState();
    const prevX = this._playerWorldPos.x;
    const prevZ = this._playerWorldPos.z;
    const prevYaw = this.playerController?.yaw ?? 0;

    if (this.furnitureController?.isHandling?.()) {
      const furnRes = this.furnitureController.tryRelease();
      this._reconcileHazardPlayerTransform(prevX, prevZ, prevYaw);
      this._publishSpecialCameraState(true);
      return {
        handled: Boolean(furnRes?.handled),
        action: 'furniture_release',
        reason: furnRes?.reason || null,
        result: furnRes,
      };
    }

    if (
      this.pipesController?.isHandling?.() ||
      this.pipesController?.isCarrying?.()
    ) {
      const pipesRes = this.pipesController.tryRelease();
      this._reconcileHazardPlayerTransform(prevX, prevZ, prevYaw);
      this._publishSpecialCameraState(true);
      return {
        handled: Boolean(pipesRes?.handled),
        action: 'pipes_release',
        reason: pipesRes?.reason || null,
        placementValid: Boolean(pipesRes?.handled),
        result: pipesRes,
      };
    }

    if (this.rubbleController?.isCarrying?.()) {
      const rubbleRes = this.rubbleController.tryPlace();
      this._reconcileHazardPlayerTransform(prevX, prevZ, prevYaw);
      this._publishSpecialCameraState(true);
      return {
        handled: Boolean(rubbleRes?.handled),
        action: 'rubble_place',
        reason: rubbleRes?.reason || null,
        placementValid: Boolean(rubbleRes?.handled),
        result: rubbleRes,
      };
    }

    return { handled: false, action: null, reason: 'nothing_to_release' };
  }

  _syncHazardColliders({ allowPushOut = false } = {}) {
    if (this.isDisposed || !this.mazeController?.syncHazardColliders) {
      return null;
    }
    const syncRes = this.mazeController.syncHazardColliders();
    if (
      allowPushOut &&
      syncRes?.anyNewlyEnabled &&
      !this._isGameOver &&
      !this._hasWon &&
      !this.isSequenceProtected() &&
      !this._hidingCoordinator?.isActive?.() &&
      this.playerController &&
      !this.playerController.isDisposed &&
      this.mazeSceneData?.maze?.grid
    ) {
      const pos = this.playerController.getPosition(this._currPlayerPosScratch);
      const traversalState = this.playerController.getTraversalState?.(
        this._hazardTraversalScratch
      );
      const pushed = resolveSafePushOut(
        pos.x,
        pos.z,
        this.mazeSceneData.maze,
        {
          radius: this.playerController.config?.radius ?? PLAYER_RADIUS,
          propColliders: this.mazeController?.propColliders || null,
          ignoreTraversable: Boolean(
            !this.playerController.isVerticalGroundingSuppressed ||
              traversalState?.isTraversingPipe
          ),
        }
      );
      if (pushed?.pushed) {
        this.playerController.setPosition(pushed.x, null, pushed.z);
        this._syncPlayerAnchorToCameraRig();
        this.cameraRig?.update?.(0, { immediate: true });
        this._minimapDirty = true;
      }
    }
    return syncRes;
  }

  setEnemyManager(enemyManager = null) {
    if (this.isDisposed) return false;
    this._externalEnemyManager = enemyManager || null;
    if (
      this._externalEnemyManager?.rootGroup &&
      this.scene &&
      this._externalEnemyManager.rootGroup.parent !== this.scene
    ) {
      this.scene.add(this._externalEnemyManager.rootGroup);
    }
    return true;
  }

  _emitHorrorCallback(cb, payload) {
    const allowDisposeTeardown =
      this._isDisposing && payload?.reason === 'dispose';
    if ((this.isDisposed && !allowDisposeTeardown) || typeof cb !== 'function') {
      return;
    }
    try {
      cb(payload);
    } catch {
      // Isolate horror callback consumer errors from simulation loop.
    }
  }

  _handleHorrorDirectorCue(payload) {
    if (
      this.isDisposed ||
      !this._onHorrorCue ||
      !payload ||
      payload.handledByAudioEngine ||
      this._paused ||
      this._isGameOver ||
      this._hasWon
    ) {
      return;
    }

    const listenerScratch = this._horrorCueListenerPosScratch;
    const out = this._horrorCuePayloadScratch;
    if (!listenerScratch || !out) return;

    const playerPos = this.playerController?.getPosition?.(
      this._currPlayerPosScratch
    );
    if (playerPos) {
      listenerScratch.x = playerPos.x;
      listenerScratch.y = playerPos.y;
      listenerScratch.z = playerPos.z;
    } else if (this.camera?.position) {
      listenerScratch.x = this.camera.position.x;
      listenerScratch.y = this.camera.position.y;
      listenerScratch.z = this.camera.position.z;
    } else {
      listenerScratch.x = 0;
      listenerScratch.y = 0;
      listenerScratch.z = 0;
    }

    out.type = payload.type ?? null;
    out.worldPos = payload.worldPos ?? null;
    out.meta = payload.meta ?? null;
    out.elapsedTime = Number.isFinite(payload.elapsedTime)
      ? payload.elapsedTime
      : this._elapsedSec;
    out.tensionLevel = Number.isFinite(payload.tensionLevel)
      ? payload.tensionLevel
      : 0;
    out.listenerPos = listenerScratch;
    out.maze = this.mazeSceneData?.maze ?? null;

    this._emitHorrorCallback(this._onHorrorCue, out);
  }

  _syncHorrorEnvironmentAdapter() {
    if (!this._horrorEnvAdapter || !this._horrorEnvConfig) return null;
    const ud = this.mazeController?.environmentGroup?.userData;
    if (ud?.lights && ud?.baseLightIntensities) {
      this._horrorEnvAdapter.lights = ud.lights;
      this._horrorEnvConfig.ambientIntensity = ud.baseLightIntensities.ambient;
      this._horrorEnvConfig.hemiIntensity = ud.baseLightIntensities.hemi;
      this._horrorEnvConfig.keyIntensity = ud.baseLightIntensities.key;
      this._horrorEnvConfig.fillIntensity = ud.useFillLight
        ? ud.baseLightIntensities.fill
        : 0;
    } else {
      this._horrorEnvAdapter.lights = null;
      this._horrorEnvConfig.ambientIntensity = 0;
      this._horrorEnvConfig.hemiIntensity = 0;
      this._horrorEnvConfig.keyIntensity = 0;
      this._horrorEnvConfig.fillIntensity = 0;
    }
    return this._horrorEnvAdapter;
  }

  _syncHorrorLightScaleImmediate(scale = 1) {
    if (this.isDisposed || !this._initialized || !this.mazeController) return;
    // Active simulation updates ceiling/shaft/lantern lighting right after
    // horrorDirector.update(). Only push immediate updates when paused,
    // terminal, or restored outside the active simulation step.
    if (this._running && !this._paused && !this._isGameOver && !this._hasWon) {
      return;
    }
    const syncOpts = this._horrorSyncLightScratch;
    if (!syncOpts) return;
    const s = Number.isFinite(scale) ? clamp(scale, 0.03, 1.25) : 1;
    syncOpts.playerPosition =
      this.playerController?.getPosition?.(this._currPlayerPosScratch) || null;
    syncOpts.cameraPosition = this.camera?.position || null;
    syncOpts.spiritLanternActive =
      (this._gameplayState?.activeEffects?.spiritLanternRemainingMs || 0) > 0 &&
      !this._shaftDarknessApplied;
    syncOpts.lightsUnderHorror = Boolean(
      this.horrorDirector?.isLightsModified?.() && !this._shaftDarknessApplied
    );
    syncOpts.reducedMotion = Boolean(this._renderConfig.reducedMotion);
    syncOpts.highContrast = Boolean(this._renderConfig.highContrast);
    syncOpts.qualityPreset =
      this._appliedPresetId || this._renderConfig.presetId;
    this.mazeController.syncHorrorLightScale?.(s, this._elapsedSec, syncOpts);
  }

  getHorrorDirector() {
    return this.horrorDirector || null;
  }

  getHorrorState() {
    if (this.isDisposed || !this.horrorDirector) return null;
    return this.horrorDirector.getState();
  }

  getHorrorConfig() {
    if (this.isDisposed || !this.horrorDirector) return null;
    return this.horrorDirector.getConfig();
  }

  updateHorrorConfig(partial = {}) {
    if (this.isDisposed || !partial || typeof partial !== 'object') {
      return this.getHorrorConfig();
    }
    const patch = {};
    if (partial.intensity !== undefined || partial.scareIntensity !== undefined) {
      patch.scareIntensity = partial.intensity ?? partial.scareIntensity;
    }
    if (partial.visualScaresEnabled !== undefined) {
      patch.visualScaresEnabled = partial.visualScaresEnabled;
    }
    if (partial.reducedMotion !== undefined) {
      patch.reducedMotion = partial.reducedMotion;
    }
    if (Object.keys(patch).length > 0) {
      this.updateConfig(patch, { deferIfPaused: this._paused });
    }
    return this.getHorrorConfig();
  }

  triggerHorrorEvent(eventType = null, options = {}) {
    if (this.isDisposed || !this.horrorDirector || !this._initialized) {
      return null;
    }
    this._syncHorrorEnvironmentAdapter();
    const maze = this.mazeSceneData?.maze ?? null;
    const playerWorldPos =
      this.playerController?.getPosition?.(this._currPlayerPosScratch) || null;
    const playerGridCell =
      playerWorldPos && maze
        ? worldToGrid(
            playerWorldPos.x,
            playerWorldPos.z,
            maze,
            this._currCellScratch
          )
        : null;
    const playerForward = this.cameraRig
      ? this.cameraRig.getCameraForwardVector(this._horrorForwardScratch)
      : this._horrorForwardScratch;

    const ctx = this._horrorTriggerContextScratch;
    ctx.playerWorldPos = playerWorldPos;
    ctx.playerForward = playerForward;
    ctx.playerGridCell = playerGridCell;
    ctx.health = this._gameplayState.health;
    ctx.maxHealth = this._gameplayState.maxHealth;
    ctx.elapsedTime = this._elapsedSec;
    ctx.enemies = this.enemyManager?.getEnemies?.() || null;

    const targetType = eventType || HORROR_EVENT_TYPES.LIGHT_FLICKER;
    return this.horrorDirector.triggerEvent(targetType, ctx, options);
  }

  emitSound(position = null, range = 5.5, duration = 0.6, meta = null) {
    const maze = this.mazeSceneData?.maze;
    if (this.isDisposed || !maze || !position) return null;
    const sx = Number(position.x);
    const sz = Number(position.z);
    if (!Number.isFinite(sx) || !Number.isFinite(sz)) return null;

    this._nextSoundEventId = (this._nextSoundEventId || 0) + 1;
    this._soundEvent = {
      id: this._nextSoundEventId,
      position: { x: sx, y: Number.isFinite(position.y) ? position.y : 0, z: sz },
      cell: worldToGrid(sx, sz, maze),
      range: Math.max(0, Number(range) || 5.5),
      meta: meta && typeof meta === 'object' ? { ...meta } : null,
    };
    this._soundTimer = Math.max(0.05, Number(duration) || 0.6);
    return this._soundEvent;
  }

  _getSpottedDenialInfo(
    targetSpot = null,
    { revenantOnly = false, midEntry = false, allowArchetypes = null } = {}
  ) {
    const enemyManager = this.enemyManager;
    const maze = this.mazeSceneData?.maze ?? null;
    const playerPos = this.playerController?.getPosition?.(
      this._currPlayerPosScratch
    );
    if (!enemyManager || !maze || !playerPos) {
      return null;
    }
    const activeEffects = this._gameplayState?.activeEffects || null;
    if ((activeEffects?.phantomVeilRemainingMs || 0) > 0) {
      return null;
    }

    const isEnteringSpot = Boolean(
      midEntry || this._hidingCoordinator?.isEntering?.()
    );
    const allowedSet =
      Array.isArray(allowArchetypes) && allowArchetypes.length > 0
        ? new Set(allowArchetypes.map((t) => String(t).toLowerCase()))
        : null;
    const enemies = enemyManager.getEnemies?.() || [];
    const propColliders =
      maze.propColliders || this.mazeController?.propColliders || null;

    for (let i = 0; i < enemies.length; i += 1) {
      const enemy = enemies[i];
      if (!enemy || enemy.isDisposed) continue;
      if (
        enemy.isStunned ||
        (enemy.stunTimer || 0) > 0 ||
        enemy.state === ENEMY_STATES.INCAPACITATED ||
        enemy.isIncapacitated?.()
      ) {
        continue;
      }

      const enemyType = enemy.getType?.() || enemy.type;
      const isRevenant =
        enemyType === ENEMY_TYPES.REVENANT || enemyType === 'revenant';
      const isPhantom =
        enemyType === ENEMY_TYPES.PHANTOM || enemyType === 'phantom';
      const isWraith =
        enemyType === ENEMY_TYPES.WRAITH || enemyType === 'wraith';

      if (allowedSet) {
        if (!allowedSet.has(String(enemyType).toLowerCase())) continue;
      } else if (revenantOnly) {
        if (!isRevenant) continue;
      } else if (midEntry) {
        if (!isRevenant && !isPhantom && !isWraith) continue;
      } else if (!isRevenant && !isPhantom && !isWraith) {
        continue;
      }

      const dist = Math.hypot(
        enemy.worldPos.x - playerPos.x,
        enemy.worldPos.z - playerPos.z
      );
      const visionRange = enemy.config?.visionRange || 9;
      const closeProxRange = isRevenant
        ? enemy.config?.closeProximityRange ?? 1.5
        : isPhantom
          ? Math.max(
              enemy.config?.closeProximityRange || 2.0,
              (enemy.config?.attackRange || 1.95) + 0.45
            )
          : enemy.config?.closeProximityRange || 1.65;
      const isActiveCombatThreat =
        enemy.state === ENEMY_STATES.CHASE || enemy.state === ENEMY_STATES.ATTACK;
      const isInvestigateOrSearch =
        enemy.state === ENEMY_STATES.INVESTIGATE ||
        enemy.state === ENEMY_STATES.SEARCH;

      const phantomAlertThreshold = Math.max(4.2, closeProxRange * 1.9);
      const phantomCombatThreshold = Math.max(6.5, closeProxRange * 2.85);
      const spotThreshold = isRevenant
        ? isActiveCombatThreat
          ? Math.max(18.0, visionRange * 1.75)
          : Math.max(7.5, visionRange)
        : isPhantom
          ? isActiveCombatThreat
            ? phantomCombatThreshold
            : phantomAlertThreshold
          : Math.max(3.5, closeProxRange * 2.15);

      const entryAnchor = targetSpot?.entryAnchor || null;
      const distToEntryAnchor = entryAnchor
        ? Math.hypot(
            enemy.worldPos.x - entryAnchor.x,
            enemy.worldPos.z - entryAnchor.z
          )
        : dist;
      const effectiveDist = isEnteringSpot
        ? Math.min(dist, distToEntryAnchor)
        : dist;

      const propVisionOpts = targetSpot?.id
        ? { ignoreOwnerId: targetSpot.id, includeEnemyOnly: true }
        : { includeEnemyOnly: true };

      const hasPlayerLOS =
        dist <= spotThreshold &&
        hasLineOfSightInMaze(
          enemy.worldPos.x,
          enemy.worldPos.z,
          playerPos.x,
          playerPos.z,
          maze
        ) &&
        (!propColliders ||
          hasUnobstructedPropVisionLineOfSight(
            enemy.worldPos.x,
            enemy.worldPos.z,
            playerPos.x,
            playerPos.z,
            propColliders,
            propVisionOpts
          ));

      const hasEntryAnchorLOS = Boolean(
        isEnteringSpot &&
          entryAnchor &&
          distToEntryAnchor <= spotThreshold &&
          hasLineOfSightInMaze(
            enemy.worldPos.x,
            enemy.worldPos.z,
            entryAnchor.x,
            entryAnchor.z,
            maze
          ) &&
          (!propColliders ||
            hasUnobstructedPropVisionLineOfSight(
              enemy.worldPos.x,
              enemy.worldPos.z,
              entryAnchor.x,
              entryAnchor.z,
              propColliders,
              propVisionOpts
            ))
      );

      const hasLOS = hasPlayerLOS || hasEntryAnchorLOS;

      const hasRevenantRecentThreatMemory =
        isRevenant &&
        ((enemy.awareness || 0) >= 0.45 ||
          (enemy.loseSightTimer || 0) > 0 ||
          (enemy._postAttackThreatTimer || 0) > 0 ||
          (enemy._postExitThreatTimer || 0) > 0);

      const isRevenantAlertedThreat =
        isRevenant && (isInvestigateOrSearch || hasRevenantRecentThreatMemory);

      const hasPhantomRecentThreatMemory =
        isPhantom &&
        ((enemy.awareness || 0) >= 0.5 ||
          (enemy.loseSightTimer || 0) > 0 ||
          (enemy._postAttackThreatTimer || 0) > 0 ||
          (enemy._postExitThreatTimer || 0) > 0);

      const isPhantomAlertedCloseThreat = Boolean(
        isPhantom &&
          effectiveDist <= phantomAlertThreshold &&
          (hasPhantomRecentThreatMemory ||
            (isInvestigateOrSearch && effectiveDist <= closeProxRange * 1.35))
      );

      const sightTargetPos =
        !hasPlayerLOS && hasEntryAnchorLOS && entryAnchor
          ? entryAnchor
          : playerPos;

      const visualPerception =
        (isRevenant || isPhantom || isWraith) && hasLOS
          ? enemy._checkPerception?.({
              playerWorldPos: sightTargetPos,
              activeEffects,
              maze,
            })
          : null;

      const isRevenantClosePlayerMatch = Boolean(
        hasPlayerLOS &&
          dist <= closeProxRange &&
          (!isRevenant ||
            Math.abs((playerPos?.y || 0) - (enemy.worldPos?.y || 0)) < 1.15)
      );
      const isRevenantCloseEntryMatch = Boolean(
        isEnteringSpot &&
          hasEntryAnchorLOS &&
          entryAnchor &&
          distToEntryAnchor <= closeProxRange &&
          (!isRevenant ||
            Math.abs((entryAnchor.y || 0) - (enemy.worldPos?.y || 0)) < 1.15)
      );
      const isRevenantCloseProximityMatch =
        isRevenantClosePlayerMatch || isRevenantCloseEntryMatch;

      const isRevenantActiveVisualSpot = Boolean(
        isRevenant &&
          hasLOS &&
          (isRevenantCloseProximityMatch ||
            ((enemy._hasLiveUpdate || (enemy.awareness || 0) > 0) &&
              visualPerception?.canSee))
      );

      const isPhantomActiveVisualSpot = Boolean(
        isPhantom &&
          hasLOS &&
          (effectiveDist <= closeProxRange ||
            (effectiveDist <= phantomAlertThreshold &&
              (enemy._hasLiveUpdate || (enemy.awareness || 0) >= 0.45) &&
              visualPerception?.canSee))
      );

      const isWraithActiveVisualSpot = Boolean(
        isWraith &&
          hasLOS &&
          (effectiveDist <= closeProxRange ||
            ((enemy._hasLiveUpdate || (enemy.awareness || 0) >= 0.45) &&
              visualPerception?.canSee))
      );

      const isCompromisedSpotThreat = Boolean(
        (isRevenant || isPhantom || isWraith) &&
          targetSpot &&
          ((targetSpot.compromisedCooldownSec || 0) > 0 ||
            targetSpot.compromised) &&
          hasLOS
      );

      const buildDenial = () => {
        if (isRevenant) {
          return {
            reason: 'revenant_spotted',
            message: REVENANT_HIDING_DENIAL_MESSAGE,
          };
        }
        if (isPhantom) {
          return {
            reason: 'phantom_spotted',
            message: PHANTOM_HIDING_DENIAL_MESSAGE,
          };
        }
        return {
          reason: 'wraith_spotted',
          message: WRAITH_HIDING_DENIAL_MESSAGE,
        };
      };

      if (
        hasLOS &&
        (isActiveCombatThreat ||
          isRevenantAlertedThreat ||
          isRevenantActiveVisualSpot ||
          isPhantomAlertedCloseThreat ||
          isPhantomActiveVisualSpot ||
          isWraithActiveVisualSpot ||
          isCompromisedSpotThreat)
      ) {
        return buildDenial();
      }

      if (
        isEnteringSpot &&
        ((isRevenant
          ? isRevenantCloseProximityMatch
          : (isPhantom || isWraith) &&
            hasLOS &&
            effectiveDist <= closeProxRange &&
            Math.abs(((sightTargetPos?.y ?? playerPos?.y) || 0) - (enemy.worldPos?.y || 0)) < 1.15) ||
          (hasLOS && visualPerception?.canSee))
      ) {
        return buildDenial();
      }
    }

    return null;
  }

  _tryHandleHidingDenial(targetSpot = null, options = {}) {
    const resolvedSpot =
      targetSpot && typeof targetSpot === 'object'
        ? targetSpot.entryAnchor
          ? targetSpot
          : this.hidingSpotManager?.getHidingSpot?.(targetSpot.id) || targetSpot
        : typeof targetSpot === 'string'
          ? this.hidingSpotManager?.getHidingSpot?.(targetSpot) || null
          : null;
    const denialInfo = this._getSpottedDenialInfo(resolvedSpot, options);
    if (!denialInfo) return null;

    const denialResult = {
      handled: true,
      action: 'hide_denied',
      denied: true,
      reason: denialInfo.reason,
      message: denialInfo.message,
    };

    const nowMs = nowMilliseconds();
    if (nowMs - this._lastHidingDenialNoticeTime > 1200) {
      this._lastHidingDenialNoticeTime = nowMs;
      const playerPos = this.playerController?.getPosition?.(
        this._currPlayerPosScratch
      );
      this._hidingBridge?.emitHidingAudioEvent?.({
        action: 'hide_denied',
        spotId: resolvedSpot?.id || null,
        spotType: resolvedSpot?.type || null,
        worldPos: resolvedSpot?.worldPos || playerPos || null,
        reason: denialInfo.reason,
        message: denialInfo.message,
      });
      this._emitEnemyAudioEvent({
        action: 'hiding_denied',
        reason: denialInfo.reason,
        spotType: resolvedSpot?.type || null,
        worldPos: resolvedSpot?.worldPos || playerPos || null,
        listenerPos: playerPos || null,
        maze: this.mazeSceneData?.maze ?? null,
      });
      if (this._onHidingDenied) {
        try {
          this._onHidingDenied(denialResult);
        } catch {
          // Isolate UI listener errors from simulation loop.
        }
      }
    }

    return denialResult;
  }

  _wasPlayerSpottedEnteringHiding(targetSpot = null) {
    const activeEffects = this._gameplayState?.activeEffects || null;
    if ((activeEffects?.phantomVeilRemainingMs || 0) > 0) {
      return false;
    }
    if (this._getSpottedDenialInfo(targetSpot)) {
      return true;
    }
    const enemyManager = this.enemyManager;
    const maze = this.mazeSceneData?.maze ?? null;
    const playerPos = this.playerController?.getPosition?.(
      this._currPlayerPosScratch
    );
    if (!enemyManager || !maze || !playerPos) {
      return false;
    }
    const propColliders =
      maze.propColliders || this.mazeController?.propColliders || null;
    const propVisionOpts = targetSpot?.id
      ? { ignoreOwnerId: targetSpot.id, includeEnemyOnly: true }
      : { includeEnemyOnly: true };
    const enemies = enemyManager.getEnemies?.() || [];

    for (let i = 0; i < enemies.length; i += 1) {
      const enemy = enemies[i];
      if (!enemy || enemy.isDisposed) continue;
      if (
        enemy.isStunned ||
        (enemy.stunTimer || 0) > 0 ||
        enemy.state === ENEMY_STATES.INCAPACITATED ||
        enemy.isIncapacitated?.()
      ) {
        continue;
      }
      if (
        enemy.state === ENEMY_STATES.CHASE ||
        enemy.state === ENEMY_STATES.ATTACK
      ) {
        const dist = Math.hypot(
          enemy.worldPos.x - playerPos.x,
          enemy.worldPos.z - playerPos.z
        );
        const visionRange = enemy.config?.visionRange || 9;
        const withinVertical =
          Math.abs((playerPos.y || 0) - (enemy.worldPos?.y || 0)) < 1.15;
        if (
          withinVertical &&
          dist <= visionRange &&
          hasLineOfSightInMaze(
            enemy.worldPos.x,
            enemy.worldPos.z,
            playerPos.x,
            playerPos.z,
            maze
          ) &&
          (!propColliders ||
            hasUnobstructedPropVisionLineOfSight(
              enemy.worldPos.x,
              enemy.worldPos.z,
              playerPos.x,
              playerPos.z,
              propColliders,
              propVisionOpts
            ))
        ) {
          return true;
        }
      }

      if (
        enemy._checkPerception?.({
          playerWorldPos: playerPos,
          activeEffects,
          maze,
        })?.canSee
      ) {
        return true;
      }
    }

    return false;
  }

  _notifyEnemiesOnHidingExit(
    spot = null,
    { forced = false, exitWorldPos = null } = {}
  ) {
    const enemyManager = this.enemyManager;
    const maze = this.mazeSceneData?.maze ?? null;
    if (this.isDisposed || !enemyManager || !maze) return;
    if ((this._gameplayState?.activeEffects?.phantomVeilRemainingMs || 0) > 0) {
      return;
    }
    const pos =
      exitWorldPos ||
      this.playerController?.getPosition?.(this._currPlayerPosScratch) ||
      null;
    if (!pos || !Number.isFinite(pos.x) || !Number.isFinite(pos.z)) return;

    const exitCell = worldToGrid(pos.x, pos.z, maze);
    const enemies = enemyManager.getEnemies?.() || [];
    for (let i = 0; i < enemies.length; i += 1) {
      const enemy = enemies[i];
      if (!enemy || enemy.isDisposed) continue;
      const enemyType = enemy.getType?.() || enemy.type;
      const isRevenant =
        enemyType === ENEMY_TYPES.REVENANT || enemyType === 'revenant';
      const isPhantom =
        enemyType === ENEMY_TYPES.PHANTOM || enemyType === 'phantom';
      const isWraith =
        enemyType === ENEMY_TYPES.WRAITH || enemyType === 'wraith';
      if (!isRevenant && !isPhantom && !isWraith) continue;
      if (typeof enemy.onPlayerExitedHiding === 'function') {
        enemy.onPlayerExitedHiding(pos, exitCell, {
          forced: Boolean(forced),
          spot: spot || null,
        });
      }
    }
  }

  _abortAnyEnteringHidingController(reason = 'revenant_spotted_mid_entry') {
    if (!this._hidingCoordinator?.isEntering?.()) {
      return false;
    }
    const cancelled = this._hidingCoordinator.cancel({
      immediate: true,
      reason,
      placeAtEntry: true,
    });
    if (cancelled) {
      this.mazeController?.syncHidingSpotColliders?.();
      this._syncMovementLockToController();
      this._publishWeaponHud(true);
      this._publishSpecialCameraState(true);
    }
    return Boolean(cancelled);
  }

  _enforceMidEntryRevenantThreatCancellation() {
    if (
      this.isDisposed ||
      this._isGameOver ||
      this._hasWon ||
      !this._hidingCoordinator?.isEntering?.()
    ) {
      return false;
    }
    const spot = this._hidingCoordinator.getActiveSpot?.() || null;
    const denial = this._tryHandleHidingDenial(spot, { midEntry: true });
    if (!denial) {
      return false;
    }
    const cancelReason =
      denial.reason === 'phantom_spotted'
        ? 'phantom_spotted_mid_entry'
        : denial.reason === 'wraith_spotted'
          ? 'wraith_spotted_mid_entry'
          : 'revenant_spotted_mid_entry';
    this._hidingCoordinator.cancel({
      immediate: true,
      reason: cancelReason,
      placeAtEntry: true,
    });
    this.mazeController?.syncHidingSpotColliders?.();
    const exitPos =
      this.playerController?.getPosition?.(this._currPlayerPosScratch) || null;
    this._notifyEnemiesOnHidingExit(spot, {
      forced: true,
      exitWorldPos: exitPos,
    });
    this._syncMovementLockToController();
    this._publishWeaponHud(true);
    this._publishSpecialCameraState(true);
    return true;
  }

  getIncapacitatedEnemySnapshots() {
    if (this.isDisposed || !this.enemyManager) {
      return [];
    }
    return this.enemyManager.getIncapacitatedEnemySnapshots?.() || [];
  }

  applyRestoredIncapacitatedEnemies(entries) {
    if (this.isDisposed) return [];
    const normalized = Array.isArray(entries) ? entries : [];
    const enemyManager = this.enemyManager;
    const maze = this.mazeSceneData?.maze ?? null;
    if (
      !enemyManager ||
      !maze ||
      !enemyManager.enemies ||
      enemyManager.enemies.size === 0
    ) {
      this._pendingRestoredIncapacitatedEnemies =
        normalized.length > 0 ? normalized : null;
      if (normalized.length === 0) {
        this._syncIncapacitatedEnemiesToHud(true);
      }
      return [];
    }
    this._pendingRestoredIncapacitatedEnemies = null;
    const applied = enemyManager.restoreIncapacitatedEnemies(
      normalized,
      maze.level ?? 1
    );
    this._syncIncapacitatedEnemiesToHud(true);
    return applied;
  }

  _buildIncapacitatedSyncPayload() {
    const snapshots = this.getIncapacitatedEnemySnapshots();
    const syncKey =
      snapshots.length === 0
        ? ''
        : snapshots
            .map(
              (entry) =>
                `${entry.id}:${entry.type}:${Math.max(1, Math.ceil(entry.remainingSec))}:${entry.durationSec}`
            )
            .join('|');
    return { snapshots, syncKey };
  }

  _syncIncapacitatedEnemiesToHud(force = false) {
    if (this.isDisposed) return;
    const { snapshots, syncKey } = this._buildIncapacitatedSyncPayload();
    if (!force && syncKey === this._lastIncapacitatedSyncKey) {
      return;
    }
    this._lastIncapacitatedSyncKey = syncKey;
    this._emitWeaponFeedback(FLARE_FEEDBACK_TYPES.INCAPACITATED_SYNC, {
      incapacitatedEnemies: snapshots,
    });
  }

  _handleFlareImpactOnEnemy(enemy, point) {
    if (!enemy || !point) return null;
    const enemyType =
      normalizeFlareEnemyType(enemy.getType?.() || enemy.type) ||
      enemy.getType?.() ||
      enemy.type ||
      'wraith';
    const currentLevel = this.mazeSceneData?.maze?.level ?? 1;
    const durationSec = resolveEnemyIncapacitationDuration(
      enemyType,
      currentLevel
    );
    const applied = Boolean(enemy.applyIncapacitation?.(durationSec));
    const enemyState = enemy.getIncapacitationState?.() || null;
    const remainingSec = enemyState?.incapacitated
      ? enemyState.remainingSec
      : applied
        ? durationSec
        : 0;
    const effectiveDurationSec = enemyState?.incapacitated
      ? enemyState.durationSec
      : durationSec;

    if (applied) {
      const { snapshots, syncKey } = this._buildIncapacitatedSyncPayload();
      this._lastIncapacitatedSyncKey = syncKey;
      this._emitWeaponFeedback(FLARE_FEEDBACK_TYPES.ENEMY_INCAPACITATED, {
        eventId: `incap-${this._mazeGenerationToken}-${++this._incapacitationEventSeq}`,
        enemyId: enemy.id ?? null,
        enemyType,
        incapacitated: true,
        alreadyIncapacitated: false,
        durationSec,
        remainingSec: durationSec,
        impactPos: { x: point.x, y: point.y, z: point.z },
        incapacitatedEnemies: snapshots,
      });
      const playerPos = this.playerController?.getPosition?.(
        this._currPlayerPosScratch
      );
      this._emitEnemyAudioEvent({
        action: 'incapacitated',
        enemyId: enemy.id ?? null,
        enemyType,
        worldPos: enemy.worldPos || point,
        listenerPos: playerPos || point,
        maze: this.mazeSceneData?.maze ?? null,
      });
    } else {
      this._emitWeaponFeedback(FLARE_FEEDBACK_TYPES.HIT, {
        enemyId: enemy.id ?? null,
        enemyType,
        incapacitated: false,
        alreadyIncapacitated: true,
        durationSec: effectiveDurationSec,
        remainingSec,
        impactPos: { x: point.x, y: point.y, z: point.z },
      });
    }

    return {
      hit: true,
      kind: 'enemy',
      enemy,
      enemyType,
      incapacitated: applied,
      durationSec: effectiveDurationSec,
      remainingSec,
    };
  }

  _handleFlareImpactOnEnvironment(point, surfaceKind = 'wall') {
    if (!point) return null;
    this._emitWeaponFeedback(FLARE_FEEDBACK_TYPES.MISS, {
      surfaceKind,
      impactPos: { x: point.x, y: point.y, z: point.z },
    });
    return { hit: true, kind: surfaceKind, enemy: null };
  }

  _handleFlareProjectileImpact(swept, slot = null) {
    if (this.isDisposed || !swept?.hit || !swept.point) return null;
    if (slot?.group) {
      slot.group.scale.setScalar(
        swept.kind === 'enemy' ? FLARE_IMPACT_ENEMY_SCALE : FLARE_IMPACT_ENV_SCALE
      );
    }
    if (swept.kind === 'enemy' && swept.enemy) {
      return this._handleFlareImpactOnEnemy(swept.enemy, swept.point);
    }
    return this._handleFlareImpactOnEnvironment(
      swept.point,
      swept.kind || 'wall'
    );
  }

  applyDamage(amount, meta = {}) {
    const currentHealth = Number.isFinite(this._gameplayState?.health)
      ? this._gameplayState.health
      : 100;
    const maxHealth = Number.isFinite(this._gameplayState?.maxHealth)
      ? this._gameplayState.maxHealth
      : 100;
    if (
      this.isDisposed ||
      this._isGameOver ||
      this._hasWon ||
      this.isSequenceProtected() ||
      this.damageImmunityTimer > 0 ||
      currentHealth <= 0
    ) {
      return false;
    }

    const dmg = Math.max(0, Number(amount) || 0);
    if (dmg <= 0) return false;

    const damageSource =
      meta?.damageSource ||
      (meta?.hazardId || meta?.hazardType
        ? 'hazard'
        : meta?.enemyId || meta?.enemyType
          ? 'enemy'
          : null);
    const resolvedHazardType =
      meta?.hazardType || (damageSource === 'hazard' ? meta?.type || null : null);
    const resolvedEnemyType =
      meta?.enemyType || (damageSource === 'enemy' ? meta?.type || null : null);
    const resolvedType =
      meta?.type || resolvedHazardType || resolvedEnemyType || null;
    const resolvedRow = Number.isInteger(meta?.row) ? meta.row : null;
    const resolvedCol = Number.isInteger(meta?.col) ? meta.col : null;

    const activeEffects = this._gameplayState?.activeEffects || null;
    const wardingCount = activeEffects?.wardingCharmsCount || 0;
    if (wardingCount > 0) {
      this._gameplayState.activeEffects = {
        ...activeEffects,
        wardingCharmsCount: wardingCount - 1,
      };
      this.damageImmunityTimer = this.damageImmunityDuration;
      if (meta?.enemyId) {
        this._abortAnyEnteringHidingController('enemy_hit_during_entry');
      }
      if (this._onPlayerDamage) {
        try {
          this._onPlayerDamage({
            damage: dmg,
            health: currentHealth,
            maxHealth,
            damageSource,
            type: resolvedType,
            enemyId: meta?.enemyId || null,
            enemyType: resolvedEnemyType,
            hazardId: meta?.hazardId || null,
            hazardType: resolvedHazardType,
            row: resolvedRow,
            col: resolvedCol,
            isGameOver: false,
            absorbedByWardingCharm: true,
          });
        } catch {
          // Isolate damage listener errors from simulation loop.
        }
      }
      return false;
    }

    const nextHealth = Math.max(0, currentHealth - dmg);
    const healthDelta = currentHealth - nextHealth;
    if (healthDelta <= 0) return false;

    this._gameplayState.health = nextHealth;
    this.damageImmunityTimer = this.damageImmunityDuration;
    this.damageFeedbackTimer = 0.55;
    this.cameraShakeIntensity = !this._renderConfig.reducedMotion ? 0.28 : 0;

    const isGameOver = nextHealth <= 0;
    this._interruptP05Controllers('damage', { activeDamageMeta: meta });
    if (this._hidingCoordinator?.isActive?.()) {
      this._hidingCoordinator.handleDamage({ lethal: isGameOver });
    }
    if (isGameOver) {
      this.setTerminalGameState({ isGameOver: true });
    }

    if (this._onPlayerDamage) {
      try {
        this._onPlayerDamage({
          damage: dmg,
          health: nextHealth,
          maxHealth,
          damageSource,
          type: resolvedType,
          enemyId: meta?.enemyId || null,
          enemyType: resolvedEnemyType,
          hazardId: meta?.hazardId || null,
          hazardType: resolvedHazardType,
          row: resolvedRow,
          col: resolvedCol,
          isGameOver,
          absorbedByWardingCharm: false,
          damageFeedbackDurationSec: this.damageFeedbackTimer,
        });
      } catch {
        // Isolate damage listener errors from simulation loop.
      }
    }
    return true;
  }

  getPlayerAnchorMetadata(spotId) {
    return this.hidingSpotManager?.getPlayerAnchorMetadata?.(spotId) || null;
  }

  getPlayerPositioningMetadata(spotId) {
    return this.hidingSpotManager?.getPlayerPositioningMetadata?.(spotId) || null;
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
    const updated = Boolean(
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
    this._syncFlashlightRig();
    this._updateFlashlightShadowCache();
    return updated;
  }

  clearHidingState() {
    if (this.isDisposed) return null;
    this._hidingInteraction = null;
    this._resetHidingExposureState();
    this.playerController?.setVerticalGroundingSuppressed?.(false, {
      syncFloorHeight: true,
    });
    this._syncMovementLockToController();
    this.cameraRig?.clearHidingState?.();
    this._flushQueuedCameraMode();
    this._applyPresentationAndWeaponSync(0, null);
    this._updateFlashlightShadowCache();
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
    if (this.isSequenceProtected()) {
      return FLARE_FEEDBACK_TYPES.BLOCKED_HAZARD;
    }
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
        this._arrivalInteraction.disallowWeapon) ||
      this.isAnyHazardInteractionActive()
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
    const isBlocked = this._getWeaponBlockReason() !== null;
    const onCooldown = this._fireCooldownRemaining > 0;
    const reloadStep =
      this._isReloading && this._reloadDuration > 0
        ? Math.round(clamp(this._reloadElapsed / this._reloadDuration, 0, 1) * 50)
        : 0;
    const check = this._lastWeaponHudCheck;
    if (
      !force &&
      this._lastPublishedWeapon &&
      check &&
      check.equippedSlot === this._equippedSlot &&
      check.weaponState === this._weaponState &&
      check.flareAmmo === this._flareAmmo &&
      check.maxFlareAmmo === this._maxFlareAmmo &&
      check.chamberLoaded === this._chamberLoaded &&
      check.isAiming === this._isAiming &&
      check.isReloading === this._isReloading &&
      check.reloadStep === reloadStep &&
      check.onCooldown === onCooldown &&
      check.isBlocked === isBlocked
    ) {
      return;
    }

    if (!check) {
      this._lastWeaponHudCheck = {
        equippedSlot: this._equippedSlot,
        weaponState: this._weaponState,
        flareAmmo: this._flareAmmo,
        maxFlareAmmo: this._maxFlareAmmo,
        chamberLoaded: this._chamberLoaded,
        isAiming: this._isAiming,
        isReloading: this._isReloading,
        reloadStep,
        onCooldown,
        isBlocked,
      };
    } else {
      check.equippedSlot = this._equippedSlot;
      check.weaponState = this._weaponState;
      check.flareAmmo = this._flareAmmo;
      check.maxFlareAmmo = this._maxFlareAmmo;
      check.chamberLoaded = this._chamberLoaded;
      check.isAiming = this._isAiming;
      check.isReloading = this._isReloading;
      check.reloadStep = reloadStep;
      check.onCooldown = onCooldown;
      check.isBlocked = isBlocked;
    }

    const next = this.getWeaponState();
    this._lastPublishedWeapon = next;
    this._perfDiagnostics?.recordSessionHudPublish('weapon');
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

    // 1. Player eye world position + center-screen swept aim raycast (48m) for 1P & 3P convergence
    const eyePos = this.cameraRig?.getEyeWorldPosition(this._flareEyePosScratch);
    if (!eyePos) {
      this._flareEyePosScratch.copy(this._aimOriginScratch);
    }

    const enemiesList = this.enemyManager?.getEnemies?.() || null;
    const propIndex =
      this.mazeController?.propColliders || maze?.propColliders || null;
    const isThirdPerson = Boolean(
      this.cameraRig && !this.cameraRig.isFirstPerson?.()
    );

    this._aimTargetScratch
      .copy(this._flareEyePosScratch)
      .addScaledVector(this._aimDirScratch, FLARE_AIM_LOOKAHEAD_DISTANCE);

    if (maze) {
      const rayLead = isThirdPerson ? 0.45 : 0.12;
      this._flareCamRayStartScratch.set(
        this._aimOriginScratch.x + this._aimDirScratch.x * rayLead,
        this._aimOriginScratch.y + this._aimDirScratch.y * rayLead,
        this._aimOriginScratch.z + this._aimDirScratch.z * rayLead
      );
      const lookaheadSpan =
        FLARE_AIM_LOOKAHEAD_DISTANCE + (isThirdPerson ? 8 : 2);
      this._flareCamRayEndScratch.set(
        this._aimOriginScratch.x + this._aimDirScratch.x * lookaheadSpan,
        this._aimOriginScratch.y + this._aimDirScratch.y * lookaheadSpan,
        this._aimOriginScratch.z + this._aimDirScratch.z * lookaheadSpan
      );
      const camHit = resolveSweptFlareStep(
        this._flareCamRayStartScratch,
        this._flareCamRayEndScratch,
        maze,
        propIndex,
        enemiesList,
        { radius: 0.03 }
      );
      if (camHit?.hit && camHit.point) {
        const toHitX = camHit.point.x - this._flareEyePosScratch.x;
        const toHitY = camHit.point.y - this._flareEyePosScratch.y;
        const toHitZ = camHit.point.z - this._flareEyePosScratch.z;
        const forwardProj =
          toHitX * this._aimDirScratch.x +
          toHitY * this._aimDirScratch.y +
          toHitZ * this._aimDirScratch.z;
        if (forwardProj > 0.45) {
          this._aimTargetScratch.set(
            camHit.point.x,
            camHit.point.y,
            camHit.point.z
          );
        }
      }
    }

    // 2. Authoritative visible muzzle origin (FP weapon rig in settled FP, TP rig otherwise)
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
      this._muzzlePosScratch
        .copy(this._flareEyePosScratch)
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

    // 3. Swept point-blank safety check [eyePos -> muzzlePos]
    this._muzzleEyeScratch.copy(this._flareEyePosScratch);
    this._flareMuzzleStartScratch.x = this._muzzleEyeScratch.x;
    this._flareMuzzleStartScratch.y = this._muzzleEyeScratch.y;
    this._flareMuzzleStartScratch.z = this._muzzleEyeScratch.z;
    this._flareMuzzleEndScratch.x = muzzlePos.x;
    this._flareMuzzleEndScratch.y = muzzlePos.y;
    this._flareMuzzleEndScratch.z = muzzlePos.z;
    this._muzzleSegScratch.subVectors(muzzlePos, this._muzzleEyeScratch);
    const segmentLen = this._muzzleSegScratch.length();
    const muzzleCheck =
      maze && segmentLen > 1e-4
        ? resolveSweptFlareStep(
            this._flareMuzzleStartScratch,
            this._flareMuzzleEndScratch,
            maze,
            propIndex,
            enemiesList,
            { radius: FLARE_PROJECTILE_RADIUS }
          )
        : null;

    if (muzzleCheck?.hit && muzzleCheck.kind !== 'enemy') {
      this._emitWeaponFeedback(FLARE_FEEDBACK_TYPES.BLOCKED_BY_WALL, {
        hitType: muzzleCheck.kind,
      });
      return { fired: false, reason: 'blocked_by_wall' };
    }

    // 4. Converge projectile trajectory from muzzle toward center-screen aim target
    this._launchDirScratch.subVectors(this._aimTargetScratch, muzzlePos);
    if (
      this._launchDirScratch.lengthSq() < 1e-6 ||
      this._launchDirScratch.dot(this._aimDirScratch) <= 0.1
    ) {
      this._launchDirScratch.copy(this._aimDirScratch);
    } else {
      this._launchDirScratch.normalize();
    }

    // 5. Commit ammunition consumption, recoil impulse, and sound alert
    this._flareAmmo = Math.max(0, this._flareAmmo - 1);
    this._chamberLoaded = false;
    this._fireCooldownRemaining = FLARE_FIRE_COOLDOWN_SEC;
    this._weaponRecoilWeight = 1.0;

    this.emitSound(muzzlePos, 18.0, 0.7, { source: 'flare_gun' });

    if (muzzleCheck?.hit && muzzleCheck.kind === 'enemy' && muzzleCheck.enemy) {
      this._emitWeaponFeedback(FLARE_FEEDBACK_TYPES.FIRED);
      this._handleFlareImpactOnEnemy(muzzleCheck.enemy, muzzleCheck.point);
      this._publishWeaponHud(true);
      return {
        fired: true,
        immediateImpact: true,
        impactKind: 'enemy',
        flareAmmo: this._flareAmmo,
        chamberLoaded: this._chamberLoaded,
      };
    }

    this.mazeController?.spawnFlareProjectile?.({
      origin: muzzlePos,
      direction: this._launchDirScratch,
      speed: FLARE_PROJECTILE_SPEED,
    });

    this._emitWeaponFeedback(FLARE_FEEDBACK_TYPES.FIRED);
    this._publishWeaponHud(true);

    return {
      fired: true,
      immediateImpact: false,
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

    this._aimWeightOptionsScratch.reducedMotion = this._renderConfig.reducedMotion;
    this.cameraRig?.setWeaponAimWeight?.(
      this._weaponAimWeight,
      this._aimWeightOptionsScratch
    );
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
    const pos = this.playerController.getPosition(this._currPlayerPosScratch);
    this.cameraRig.setPlayerAnchor(
      pos.x,
      pos.y,
      pos.z,
      this.playerController.yaw
    );
  }

  _stepCameraVisibilityHandoff(dt) {
    const handoff = this._cameraVisibilityHandoff;
    if (!handoff?.active || !this.cameraRig || !this.camera) return;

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

    const coord = this._hidingCoordinator;
    const isHidingTransition = Boolean(coord?.isTransitioning?.());
    const isCoordActive = Boolean(coord?.isActive?.());
    const activeSpot = this.hidingSpotManager?.isPlayerHiding?.()
      ? this.hidingSpotManager.getActiveSpot()
      : null;

    const isMachineryVisibleTP =
      effectiveTp &&
      Boolean(
        coord?.machineryController?.isConcealed?.() ||
          coord?.machineryController?.isTransitioning?.()
      );
    const isFloorHatchVisibleTP =
      effectiveTp &&
      Boolean(
        coord?.floorHatchController?.isConcealed?.() ||
          coord?.floorHatchController?.isTransitioning?.()
      );

    const blockedByActiveSpotCover = Boolean(
      activeSpot?.config?.hidePlayerMesh &&
        !isMachineryVisibleTP &&
        !isFloorHatchVisibleTP
    );
    const manualConcealed = Boolean(
      !isCoordActive &&
        this._hidingInteraction?.active &&
        this._hidingInteraction.isConcealed
    );
    const manualHideMesh = Boolean(
      manualConcealed && this._hidingInteraction.hidePlayerMesh
    );

    const isConcealed = Boolean(
      (coord?.isConcealed?.() && !isHidingTransition) || manualConcealed
    );

    let hidePlayerMesh = false;
    if (effectiveTp) {
      hidePlayerMesh = Boolean(blockedByActiveSpotCover || manualHideMesh);
    } else if (isHidingTransition) {
      hidePlayerMesh = Boolean(blockedByActiveSpotCover);
    } else if (isCoordActive || activeSpot) {
      hidePlayerMesh = true;
    } else {
      hidePlayerMesh = Boolean(manualHideMesh);
    }

    const useInteractionArms = Boolean(
      !effectiveTp &&
        !hidePlayerMesh &&
        ((this._hazardInteraction?.active &&
          this._hazardInteraction.useInteractionArms) ||
          (this._hidingInteraction?.active &&
            this._hidingInteraction.useInteractionArms))
    );

    const out = this._presentationFlagsScratch;
    out.isFpMode = isFpMode;
    out.showingFullDuringFpHandoff = showingFullDuringFpHandoff;
    out.hidingDuringTpHandoff = hidingDuringTpHandoff;
    out.effectiveTp = effectiveTp;
    out.isSettledFp = isSettledFp;
    out.isConcealed = isConcealed;
    out.hidePlayerMesh = hidePlayerMesh;
    out.useInteractionArms = useInteractionArms;
    return out;
  }

  _shouldShowFirstPersonSeparatedHead(options = null) {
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

    if (options?.updateWorldMatrices !== false) {
      playerGroup.updateMatrixWorld(true);
    }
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

    const sequenceLockedYaw =
      (this.isSpawnSequenceActive() || this.isExtractionSequenceActive()) &&
      Number.isFinite(this._activeSeqYaw)
        ? this._activeSeqYaw
        : null;

    if (sequenceLockedYaw !== null) {
      this._fpBodyCatchupActive = false;
      this._fpBodyYaw = sequenceLockedYaw;
      this.playerController.setYaw(sequenceLockedYaw);
      return;
    }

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

  _stepFirstPersonHazardClearance(dt, flags, options = null) {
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

    if (options?.updateWorldMatrices !== false) {
      playerGroup.updateMatrixWorld(true);
    }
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

    const furnitureEyeOffset =
      this.furnitureController?.getFirstPersonEyeOffsetY?.() || 0;
    const pipesEyeOffset =
      this.pipesController?.getFirstPersonEyeOffsetY?.() || 0;
    const floorGrateEyeOffset =
      this.floorGrateController?.getFirstPersonEyeOffsetY?.() || 0;
    const wallCollapseEyeOffset =
      this.wallCollapseController?.getFirstPersonEyeOffsetY?.() || 0;
    const waterTankEyeOffset =
      this.waterTankController?.getFirstPersonEyeOffsetY?.() || 0;
    const suspendedMachineryEyeOffset =
      this.suspendedMachineryController?.getFirstPersonEyeOffsetY?.() || 0;
    const ventilationDuctEyeOffset =
      this.ventilationDuctController?.getFirstPersonEyeOffsetY?.() || 0;
    const p05EyeOffset =
      furnitureEyeOffset +
      pipesEyeOffset +
      floorGrateEyeOffset +
      wallCollapseEyeOffset +
      waterTankEyeOffset +
      suspendedMachineryEyeOffset +
      ventilationDuctEyeOffset;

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
    } else if (Math.abs(p05EyeOffset) > 1e-4) {
      targetEyeOffsetY = guardOffsetY + p05EyeOffset;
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
        const playerPos = this.playerController.getPosition(
          this._currPlayerPosScratch
        );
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

  _setMeshListCastShadow(meshes, enabled) {
    if (!Array.isArray(meshes)) return;
    const allow = Boolean(enabled);
    for (let i = 0; i < meshes.length; i += 1) {
      const m = meshes[i];
      if (!m) continue;
      const nextCast = allow ? Boolean(m.userData?.baseCastShadow ?? true) : false;
      if (m.castShadow !== nextCast) {
        m.castShadow = nextCast;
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

    const rigChanged = rig !== this._lastAppliedPresentationRig;
    const modeChanged = rigChanged || nextMode !== this._playerPresentationMode;

    if (modeChanged) {
      this._lastAppliedPresentationRig = rig;
      this._playerPresentationMode = nextMode;
      this._lastAppliedSeparatedHead = null;
      if (nextMode === PLAYER_PRESENTATION_MODES.FULL) {
        this._fpHeadSeparatedVisible = true;
        this._setMeshListVisible(rig.allMeshes, true);
        this._setMeshListCastShadow(rig.allMeshes, true);
        this._setMeshListCastShadow(rig.tpWeaponMeshes, true);
      } else if (nextMode === PLAYER_PRESENTATION_MODES.FP_INTERACTION_ARMS) {
        this._fpHeadSeparatedVisible = false;
        this._setMeshListVisible(rig.torsoMeshes, false);
        this._setMeshListVisible(rig.lowerBodyMeshes, false);
        this._setMeshListVisible(rig.headAndNeckMeshes, false);
        this._setMeshListVisible(rig.rearBackpackMeshes, false);
        this._setMeshListVisible(rig.leftArmMeshes, true);
        this._setMeshListVisible(rig.rightArmMeshes, true);
        this._setMeshListCastShadow(rig.allMeshes, false);
        this._setMeshListCastShadow(rig.tpWeaponMeshes, false);
      } else {
        this._setMeshListVisible(rig.torsoMeshes, true);
        this._setMeshListVisible(rig.lowerBodyMeshes, true);
        this._setMeshListVisible(rig.rearBackpackMeshes, false);
        this._setMeshListCastShadow(rig.allMeshes, false);
        this._setMeshListCastShadow(rig.tpWeaponMeshes, false);
      }
    }

    let presentationPivotMoved = false;
    if (rig.presentationPivot?.position) {
      const targetRearZ =
        nextMode === PLAYER_PRESENTATION_MODES.FP_EMBODIED
          ? FP_EMBODIED_BODY_REAR_OFFSET + this._fpHazardClearance.rearCompZ
          : 0;
      if (rig.presentationPivot.position.z !== targetRearZ) {
        rig.presentationPivot.position.z = targetRearZ;
        presentationPivotMoved = true;
      }
    }

    if (nextMode === PLAYER_PRESENTATION_MODES.FP_EMBODIED) {
      const showSeparatedHead = this._shouldShowFirstPersonSeparatedHead(
        !flags.hidePlayerMesh && !presentationPivotMoved
          ? this._skipWorldMatrixUpdateOpt
          : null
      );
      if (modeChanged || showSeparatedHead !== this._lastAppliedSeparatedHead) {
        this._lastAppliedSeparatedHead = showSeparatedHead;
        this._setMeshListVisible(rig.headAndNeckMeshes, showSeparatedHead);
      }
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

    this._weaponVisScratch.showFpRig = showFpRig;
    this._weaponVisScratch.showTpWeapon = showTpWeapon;
    return this._weaponVisScratch;
  }

  _syncFlashlightRig(flags = null) {
    const controller = this.mazeController;
    if (!controller || !this.camera || !this.cameraRig || this.isDisposed) return;

    const { spotlight, spotlightTarget, flashlightRig } = controller;
    if (!spotlight || !spotlightTarget) return;

    // Keep SpotLight visible=true permanently across all presets and modulate
    // illumination via intensity so NUM_SPOT_LIGHTS remains constant.
    if (spotlight.visible !== true) {
      spotlight.visible = true;
    }

    const resolvedFlags = flags || this._resolvePresentationFlags();
    const useThirdPersonRig = Boolean(resolvedFlags?.effectiveTp && flashlightRig);
    const prevParentMode = this._flashlightParentMode;

    if (useThirdPersonRig) {
      const modeChanged = prevParentMode !== 'tp';
      if (spotlight.parent !== flashlightRig) {
        flashlightRig.add(spotlight);
      }
      if (spotlightTarget.parent !== flashlightRig) {
        flashlightRig.add(spotlightTarget);
      }
      this._flashlightParentMode = 'tp';

      const flashlightHeight = resolveFlashlightThirdPersonHeight(
        this._hidingInteraction
      );
      const playerPos = this.playerController?.getPosition?.(
        this._currPlayerPosScratch
      );
      if (playerPos) {
        flashlightRig.position.set(
          playerPos.x,
          playerPos.y + flashlightHeight,
          playerPos.z
        );
      }

      // Free-Look orbits only the camera around the character; chest beam stays locked to character facing.
      const lookYaw = this.cameraRig.isFreeLookActive()
        ? (this.playerController?.yaw ?? 0)
        : this.cameraRig.getCameraLookYaw();
      const lookPitch = this.cameraRig.isFreeLookActive()
        ? 0
        : this.cameraRig.getCameraLookPitch();
      flashlightRig.rotation.set(lookPitch, lookYaw, 0, 'YXZ');

      if (modeChanged) {
        spotlight.position.set(
          FLASHLIGHT_TP_POSITION.x,
          FLASHLIGHT_TP_POSITION.y,
          FLASHLIGHT_TP_POSITION.z
        );
        spotlightTarget.position.set(
          FLASHLIGHT_TP_TARGET_POSITION.x,
          FLASHLIGHT_TP_TARGET_POSITION.y,
          FLASHLIGHT_TP_TARGET_POSITION.z
        );
      }
      if (spotlight.visible || modeChanged) {
        flashlightRig.updateMatrixWorld(true);
      }
    } else if (this.camera) {
      const modeChanged = prevParentMode !== 'fp';
      if (spotlight.parent !== this.camera) {
        this.camera.add(spotlight);
      }
      if (spotlightTarget.parent !== this.camera) {
        this.camera.add(spotlightTarget);
      }
      this._flashlightParentMode = 'fp';

      if (modeChanged) {
        spotlight.position.set(
          FLASHLIGHT_FP_POSITION.x,
          FLASHLIGHT_FP_POSITION.y,
          FLASHLIGHT_FP_POSITION.z
        );
        spotlightTarget.position.set(
          FLASHLIGHT_FP_TARGET_POSITION.x,
          FLASHLIGHT_FP_TARGET_POSITION.y,
          FLASHLIGHT_FP_TARGET_POSITION.z
        );
      }
      if (spotlight.visible || modeChanged) {
        this.camera.updateMatrixWorld(true);
      }
    }
  }

  _syncCameraFov(forceProjectionUpdate = false, providedFlags = null) {
    if (!this.camera) return;
    const baseAdaptiveFov = computeAdaptiveFov(this._baseFov, this._aspect);
    const flags = providedFlags || this._resolvePresentationFlags();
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

  _applyPresentationAndWeaponSync(dt, moveResult, syncOptions = null) {
    if (!this.mazeController || !this.cameraRig) return null;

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
    const coordActive = Boolean(this._hidingCoordinator?.isActive?.());
    animMotion.moved = Boolean(moveResult?.moved);
    animMotion.actualSpeed = Number.isFinite(moveResult?.actualSpeed)
      ? moveResult.actualSpeed
      : 0;
    animMotion.isSprinting = Boolean(moveResult?.isSprinting);
    animMotion.isFirstPerson = flags.isFpMode;
    animMotion.isFirstPersonEmbodied = Boolean(
      !flags.effectiveTp &&
        !coordActive &&
        !this.hidingSpotManager?.isPlayerHiding?.()
    );
    animMotion.isFirstPersonConnectedBody = Boolean(
      !flags.effectiveTp && !flags.hidePlayerMesh && !flags.hidingDuringTpHandoff
    );
    animMotion.isHidingTransition = Boolean(
      this._hidingCoordinator?.isTransitioning?.()
    );
    animMotion.isHidingConcealed = Boolean(
      this._hidingCoordinator?.isConcealed?.() || flags.isConcealed
    );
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
    animMotion.skipAllPivots = Boolean(
      flags.hidingDuringTpHandoff || flags.hidePlayerMesh
    );
    animMotion.skipHeadAndNeck = Boolean(
      !flags.effectiveTp &&
        !animMotion.skipAllPivots &&
        (flags.useInteractionArms || !this._fpHeadSeparatedVisible)
    );
    animMotion.skipArms = Boolean(
      !flags.effectiveTp && !flags.useInteractionArms && preliminaryShowFpRig
    );
    animMotion.rubble = this.rubbleController?.getAnimatorPayload?.() || null;
    animMotion.furniture =
      this.furnitureController?.getAnimatorPayload?.() || null;
    animMotion.pipes = this.pipesController?.getAnimatorPayload?.() || null;
    animMotion.steamRepair =
      this.steamRepairController?.getAnimatorPayload?.() || null;
    animMotion.electricalNeutralize =
      this.electricalWiringController?.getAnimatorPayload?.() || null;
    animMotion.floorGrate =
      this.floorGrateController?.getAnimatorPayload?.() || null;
    animMotion.wallCollapse =
      this.wallCollapseController?.getAnimatorPayload?.() || null;
    animMotion.waterTank =
      this.waterTankController?.getAnimatorPayload?.() || null;
    animMotion.suspendedMachinery =
      this.suspendedMachineryController?.getAnimatorPayload?.() || null;
    animMotion.ventilationDuct =
      this.ventilationDuctController?.getAnimatorPayload?.() || null;
    this._hidingCoordinator?.populateAnimatorMotion?.(animMotion);

    this.mazeController.updatePlayerAnimation(dt, animMotion);
    if (this.isSpawnSequenceActive()) {
      this._elevatorExitSequence.applyPoseAdjustments(
        this.mazeController.playerGroup
      );
    } else if (this.isExtractionSequenceActive()) {
      this._elevatorExtractionSequence.applyPoseAdjustments(
        this.mazeController.playerGroup
      );
    }
    this.mazeController.playerGroup?.updateMatrixWorld?.(true);
    this.rubbleController?.syncCarriedMeshToHands?.();
    this.pipesController?.syncCarriedMeshToHands?.();
    this._stepFirstPersonHazardClearance(dt, flags, this._skipWorldMatrixUpdateOpt);
    this._applyPlayerPresentationState(flags);
    const vis = this._syncWeaponPresentationVisibility(flags);
    if (!syncOptions?.skipFlashlightSync) {
      this._syncFlashlightRig(flags);
    }

    // Update camera-space foreground weapon rig pose
    const fpWeaponRig = this.mazeController.fpWeaponRig;
    if (fpWeaponRig && !fpWeaponRig.isDisposed && vis.showFpRig) {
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
    return flags;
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
      this._perfDiagnostics?.recordSessionHudPublish('stamina');
      try {
        this._onStaminaChange(copy);
      } catch {
        // Isolate HUD listener errors from frame loop.
      }
    }
  }

  // =========================================================================
  // Character Torch / Dynamic SpotLight, Shadows, Battery & Flicker
  // =========================================================================

  _isHighShadowDeferralActive(effectiveConfig = null) {
    const targetPreset =
      this._renderConfig?.presetId || effectiveConfig?.presetId;
    return targetPreset === 'high';
  }

  _areSpotlightShadowsEnabled(effectiveConfig = null) {
    const cfg = effectiveConfig || this._renderConfig;
    const presetId =
      cfg?.presetId || this._appliedPresetId || this._renderConfig?.presetId;
    const baseEnabled = Boolean(
      this.renderer?.shadowMap?.enabled &&
        cfg?.renderer?.shadowsEnabled &&
        cfg?.shadows?.enabled &&
        presetId !== 'performance'
    );
    if (!baseEnabled) return false;
    if (this._isHighShadowDeferralActive(cfg)) {
      return Boolean(
        this._flashlightShadowActivated ||
          (this._flashlightActive &&
            Number(this._battery) > 0 &&
            !this._isGameOver &&
            !this._hasWon)
      );
    }
    return true;
  }

  _isFlashlightLit() {
    const spot = this.mazeController?.spotlight;
    return Boolean(
      this._flashlightActive &&
        Number(this._battery) > 0 &&
        !this._isGameOver &&
        !this._hasWon &&
        spot &&
        spot.intensity > 0
    );
  }

  _applySpotlightLightState(elapsedSec = this._elapsedSec) {
    const spot = this.mazeController?.spotlight;
    if (!spot) return 0;
    const evalState = this._flashlightEvalScratch;
    evalState.active = this._flashlightActive;
    evalState.battery = this._battery;
    evalState.elapsedSec = elapsedSec;
    evalState.isGameOver = this._isGameOver;
    evalState.hasWon = this._hasWon;
    const nextIntensity = computeFlashlightIntensity(evalState);
    // Keep spotlight.visible true permanently across all presets and control
    // illumination strictly via intensity so NUM_SPOT_LIGHTS never changes.
    if (spot.visible !== true) {
      spot.visible = true;
    }
    spot.intensity = nextIntensity;
    if (
      nextIntensity > 0 &&
      !this._flashlightShadowActivated &&
      this._isHighShadowDeferralActive()
    ) {
      this._flashlightShadowActivated = true;
      this._syncFlashlightShadowSettings();
    }
    return nextIntensity;
  }

  _collectDynamicShadowCasters() {
    const list = this._flashlightShadowCasterScratch;
    list.length = 0;
    const playerGroup = this.mazeController?.playerGroup;
    if (
      playerGroup &&
      playerGroup.visible &&
      this._playerPresentationMode === PLAYER_PRESENTATION_MODES.FULL
    ) {
      const caster = this._flashlightPlayerCasterScratch;
      caster.x = playerGroup.position.x;
      caster.y = playerGroup.position.y;
      caster.z = playerGroup.position.z;
      caster.ry = playerGroup.rotation.y;
      list.push(caster);
    }
    return list;
  }

  invalidateFlashlightShadow(options = {}) {
    if (!this._flashlightShadowCache) return;
    this._flashlightShadowCache.dirty = true;
    this._flashlightShadowCache.lastShadowUpdateMs = -Infinity;
    if (options?.resetFirstRender) {
      this._flashlightShadowCache.hasRendered = false;
    }
    const spot = this.mazeController?.spotlight;
    if (spot?.shadow) {
      if (
        spot.castShadow &&
        (this._isFlashlightLit() || Boolean(options?.forceNeedsUpdate))
      ) {
        spot.shadow.needsUpdate = true;
      } else {
        spot.shadow.needsUpdate = false;
      }
    }
  }

  _syncFlashlightShadowSettings(effectiveConfig = null) {
    const spot = this.mazeController?.spotlight;
    if (!spot) return;

    const activePreset =
      effectiveConfig?.presetId ||
      this._appliedPresetId ||
      this._renderConfig?.presetId;
    const shadowsEnabled = this._areSpotlightShadowsEnabled(effectiveConfig);
    const wasEnabled = Boolean(spot.castShadow);
    spot.castShadow = shadowsEnabled;

    if (!spot.shadow) return;

    spot.shadow.autoUpdate = FLASHLIGHT_SHADOW_SETTINGS.autoUpdate;
    const targetSize = resolveFlashlightShadowMapSize(activePreset);
    let mapResized = false;

    if (
      spot.shadow.mapSize &&
      (spot.shadow.mapSize.width !== targetSize ||
        spot.shadow.mapSize.height !== targetSize)
    ) {
      spot.shadow.mapSize.set(targetSize, targetSize);
      mapResized = true;
      if (spot.shadow.map) {
        try {
          spot.shadow.map.dispose?.();
        } catch {
          // Ignore shadow map resize disposal error.
        }
        spot.shadow.map = null;
      }
      if (this._flashlightShadowCache) {
        this._flashlightShadowCache.hadShadowMap = false;
      }
      this._invalidateFlashlightShadowPrewarm();
    }

    spot.shadow.focus = FLASHLIGHT_SHADOW_SETTINGS.focus;
    if (spot.shadow.camera) {
      spot.shadow.camera.near = FLASHLIGHT_SHADOW_SETTINGS.near;
      spot.shadow.camera.far = FLASHLIGHT_SHADOW_SETTINGS.far;
      spot.shadow.camera.fov = FLASHLIGHT_SHADOW_SETTINGS.fov;
      spot.shadow.camera.updateProjectionMatrix?.();
    }
    spot.shadow.bias = FLASHLIGHT_SHADOW_SETTINGS.bias;
    spot.shadow.normalBias = FLASHLIGHT_SHADOW_SETTINGS.normalBias;
    spot.shadow.radius = FLASHLIGHT_SHADOW_SETTINGS.radius;

    if (!shadowsEnabled) {
      spot.shadow.needsUpdate = false;
      if (this._flashlightShadowCache) {
        this._flashlightShadowCache.castShadow = false;
        this._flashlightShadowCache.mapSize = targetSize;
        this._flashlightShadowCache.dirty = true;
      }
      this._invalidateFlashlightShadowPrewarm();
    } else if (
      !wasEnabled ||
      mapResized ||
      !this._flashlightShadowCache?.hasRendered ||
      this._flashlightShadowCache?.mapSize !== targetSize
    ) {
      this.invalidateFlashlightShadow({ resetFirstRender: true });
      if (!wasEnabled) {
        // Transitioning spotlight shadow casting from off -> on introduces
        // shadow shader variants not covered by any earlier prewarm.
        this._lastCompiledShaderSignature = null;
      }
      if (this._flashlightShadowCache) {
        this._flashlightShadowCache.castShadow = true;
        this._flashlightShadowCache.mapSize = targetSize;
      }
    }
  }

  _updateFlashlightShadowCache(options = null) {
    const cache = this._flashlightShadowCache;
    const spot = this.mazeController?.spotlight;
    const target = this.mazeController?.spotlightTarget;
    if (!cache || !spot || !spot.shadow) return false;

    if (!spot.visible) {
      spot.visible = true;
    }

    const shadow = spot.shadow;
    if (shadow.map) {
      cache.hadShadowMap = true;
      if (!cache.hasRendered) {
        cache.hasRendered = true;
      }
    }

    const shadowMapEnabled = this.renderer?.shadowMap
      ? Boolean(this.renderer.shadowMap.enabled)
      : false;
    if (!spot.castShadow || !shadowMapEnabled || !spot.visible || !this._isFlashlightLit()) {
      if (
        !this._isHighShadowDeferralActive() &&
        spot.castShadow &&
        shadowMapEnabled &&
        spot.visible &&
        !shadow.map &&
        !cache.hadShadowMap
      ) {
        // Defer shadow-map allocation to the first presented render frame so
        // async startup avoids a second full-scene pass before onFirstFrame().
        shadow.needsUpdate = true;
        cache.wasVisible = false;
        cache.dirty = true;
        return false;
      }
      shadow.needsUpdate = false;
      cache.wasVisible = false;
      return false;
    }

    if (!options?.skipMatrixUpdate) {
      spot.updateMatrixWorld?.(true);
      target?.updateMatrixWorld?.(true);
    }

    const lm = spot.matrixWorld.elements;
    const lx = lm[12];
    const ly = lm[13];
    const lz = lm[14];

    let tx = lx;
    let ty = ly;
    let tz = lz - 12;
    if (target) {
      const tm = target.matrixWorld.elements;
      tx = tm[12];
      ty = tm[13];
      tz = tm[14];
    }

    let dx = tx - lx;
    let dy = ty - ly;
    let dz = tz - lz;
    const dirLen = Math.hypot(dx, dy, dz);
    if (dirLen > 1e-6) {
      dx /= dirLen;
      dy /= dirLen;
      dz /= dirLen;
    } else {
      dx = 0;
      dy = 0;
      dz = -1;
    }

    const casters = this._collectDynamicShadowCasters();
    const shadowCam = shadow.camera;
    const maxRange =
      (shadowCam?.far || FLASHLIGHT_SHADOW_SETTINGS.far) +
      FLASHLIGHT_SHADOW_SETTINGS.dynamicCasterRangePadding;
    const maxRangeSq = maxRange * maxRange;
    let relevantCount = 0;
    let sigHash = 0;

    if (casters && casters.length > 0) {
      for (let i = 0; i < casters.length; i += 1) {
        const c = casters[i];
        if (!c) continue;
        const vx = c.x - lx;
        const vy = (c.y || 0) + 0.9 - ly;
        const vz = c.z - lz;
        const distSq = vx * vx + vy * vy + vz * vz;
        if (distSq > maxRangeSq) continue;
        if (distSq > FLASHLIGHT_SHADOW_SETTINGS.closeCasterDistSq) {
          const forwardDot = vx * dx + vy * dy + vz * dz;
          if (
            forwardDot <
            FLASHLIGHT_SHADOW_SETTINGS.coneForwardDotThreshold * Math.sqrt(distSq)
          ) {
            continue;
          }
        }
        relevantCount += 1;
        const qx = Math.round(c.x * 32);
        const qy = Math.round((c.y || 0) * 32);
        const qz = Math.round(c.z * 32);
        const qr = Math.round((c.ry || 0) * 16);
        sigHash =
          (sigHash +
            ((qx * 73856093) ^
              (qy * 19349663) ^
              (qz * 83492791) ^
              (qr * 49979687))) |
          0;
      }
    }

    const lightDeltaSq = Number.isFinite(cache.lastLightX)
      ? (lx - cache.lastLightX) * (lx - cache.lastLightX) +
        (ly - cache.lastLightY) * (ly - cache.lastLightY) +
        (lz - cache.lastLightZ) * (lz - cache.lastLightZ)
      : Infinity;
    const targetDeltaSq = Number.isFinite(cache.lastTargetX)
      ? (tx - cache.lastTargetX) * (tx - cache.lastTargetX) +
        (ty - cache.lastTargetY) * (ty - cache.lastTargetY) +
        (tz - cache.lastTargetZ) * (tz - cache.lastTargetZ)
      : Infinity;

    const poseChanged =
      lightDeltaSq >= FLASHLIGHT_SHADOW_SETTINGS.poseDeltaSqThreshold ||
      targetDeltaSq >= FLASHLIGHT_SHADOW_SETTINGS.poseDeltaSqThreshold;
    const fov = shadowCam?.fov || 0;
    const far = shadowCam?.far || 0;
    const focus = shadow.focus || 0;
    const cameraChanged =
      fov !== cache.lastFov || far !== cache.lastFar || focus !== cache.lastFocus;
    const castersDirty =
      (relevantCount > 0 &&
        (relevantCount !== cache.lastCasterCount ||
          sigHash !== cache.lastCasterHash)) ||
      (relevantCount === 0 && cache.lastCasterCount > 0);
    const mapRecreatedNeeded = cache.hadShadowMap && !shadow.map;
    const immediateShadowUpdate =
      cache.dirty ||
      !cache.hasRendered ||
      !cache.wasVisible ||
      mapRecreatedNeeded ||
      cameraChanged ||
      castersDirty ||
      lightDeltaSq >= 1.0 ||
      targetDeltaSq >= 1.0;

    let needsInvalidation = immediateShadowUpdate;
    const nowMs = nowMilliseconds();
    if (!needsInvalidation && poseChanged) {
      const minIntervalMs = resolveFlashlightShadowIntervalMs(
        this._appliedPresetId || this._renderConfig?.presetId
      );
      if (
        minIntervalMs <= 0 ||
        !Number.isFinite(cache.lastShadowUpdateMs) ||
        nowMs - cache.lastShadowUpdateMs >= minIntervalMs
      ) {
        needsInvalidation = true;
      }
    }

    if (needsInvalidation) {
      shadow.needsUpdate = true;
      cache.dirty = false;
      cache.hasRendered = true;
      cache.lastShadowUpdateMs = nowMs;
      cache.lastLightX = lx;
      cache.lastLightY = ly;
      cache.lastLightZ = lz;
      cache.lastTargetX = tx;
      cache.lastTargetY = ty;
      cache.lastTargetZ = tz;
      cache.lastFov = fov;
      cache.lastFar = far;
      cache.lastFocus = focus;
      cache.lastCasterCount = relevantCount;
      cache.lastCasterHash = sigHash;
    } else {
      shadow.needsUpdate = false;
    }

    cache.wasVisible = true;
    return needsInvalidation;
  }

  _prewarmFlashlightResources({ skipRender = false } = {}) {
    if (this.isDisposed || !this.scene || !this.camera || !this.mazeController) {
      return false;
    }

    this._syncFlashlightRig();
    this._applySpotlightLightState(this._elapsedSec);
    this.scene.updateMatrixWorld?.(true);

    const spot = this.mazeController.spotlight;
    const isLit = isFlashlightLit({
      active: this._flashlightActive,
      battery: this._battery,
      isGameOver: this._isGameOver,
      hasWon: this._hasWon,
    });

    let shadersCompiled = false;
    if (this.renderer && typeof this.renderer.compile === 'function') {
      const playerGroup = this.mazeController.playerGroup;
      const prevPlayerVisible = playerGroup ? playerGroup.visible : false;
      const tpGunRoot = playerGroup?.userData?.rig?.flareGun?.root || null;
      const prevTpGunVisible = tpGunRoot ? tpGunRoot.visible : false;
      const fpRigRoot = this.mazeController.fpWeaponRig?.root || null;
      const prevFpRigVisible = fpRigRoot ? fpRigRoot.visible : false;

      if (playerGroup) playerGroup.visible = true;
      if (tpGunRoot) tpGunRoot.visible = true;
      if (fpRigRoot) fpRigRoot.visible = true;

      try {
        if (typeof this.rendererAdapter?.compileScene === 'function') {
          this.rendererAdapter.compileScene(this.scene, this.camera);
        } else {
          this.renderer.compile(this.scene, this.camera);
        }
        shadersCompiled = true;
      } catch {
        shadersCompiled = false;
        // Ignore shader compile errors on restricted GL contexts.
      } finally {
        if (playerGroup) playerGroup.visible = prevPlayerVisible;
        if (tpGunRoot) tpGunRoot.visible = prevTpGunVisible;
        if (fpRigRoot) fpRigRoot.visible = prevFpRigVisible;
      }
    }

    const shadowsEnabled = Boolean(
      this.renderer?.shadowMap?.enabled && spot?.castShadow && spot?.shadow
    );
    if (
      !skipRender &&
      shadowsEnabled &&
      typeof this.renderer.render === 'function'
    ) {
      const shadow = spot.shadow;
      const prevIntensity = spot.intensity;
      const prevNeedsUpdate = Boolean(shadow.needsUpdate);
      spot.visible = true;
      spot.intensity = isLit ? prevIntensity : 0;
      shadow.needsUpdate = true;
      if (this.renderer.shadowMap) {
        this.renderer.shadowMap.needsUpdate = true;
      }
      try {
        if (typeof this.rendererAdapter?.renderScene === 'function') {
          this.rendererAdapter.renderScene(this.scene, this.camera, {
            skipPresent: true,
          });
        } else {
          this.renderer.render(this.scene, this.camera);
        }
      } catch {
        // Ignore shadow prewarm render errors.
      } finally {
        spot.visible = true;
        spot.intensity = isLit ? prevIntensity : 0;
        if (this._flashlightShadowCache) {
          this._flashlightShadowCache.hadShadowMap = Boolean(shadow.map);
          this._flashlightShadowCache.hasRendered = Boolean(shadow.map);
          if (!isLit) {
            shadow.needsUpdate = false;
            this._flashlightShadowCache.wasVisible = false;
            this._flashlightShadowCache.dirty = true;
          } else {
            shadow.needsUpdate = prevNeedsUpdate;
            this._flashlightShadowCache.wasVisible = true;
          }
        } else if (!isLit) {
          shadow.needsUpdate = false;
        }
      }
    } else {
      if (shadowsEnabled && this.renderer?.shadowMap) {
        this.renderer.shadowMap.needsUpdate = true;
      }
      this._updateFlashlightShadowCache();
    }

    if (
      shadersCompiled &&
      !skipRender &&
      shadowsEnabled &&
      spot?.castShadow &&
      spot?.shadow?.map
    ) {
      this._flashlightShadowPrewarmedKey =
        this._resolveFlashlightShadowPrewarmKey(this._renderConfig);
    }

    return shadersCompiled;
  }

  _resolveFlashlightShadowPrewarmKey(effectiveConfig = null) {
    const cfg = effectiveConfig || this._renderConfig;
    const presetId =
      cfg?.presetId ||
      this._appliedPresetId ||
      this._renderConfig?.presetId ||
      '';
    const mapSize = resolveFlashlightShadowMapSize(presetId);
    const gen = Number.isFinite(this._mazeGenerationToken)
      ? this._mazeGenerationToken
      : 0;
    return `${gen}|${presetId}|${mapSize}`;
  }

  _cancelInFlightFlashlightShadowPrewarm() {
    this._flashlightShadowPrewarmToken =
      (this._flashlightShadowPrewarmToken || 0) + 1;
    this._flashlightShadowPrewarmInFlight = false;
    this._flashlightShadowPrewarmTargetKey = null;
  }

  _invalidateFlashlightShadowPrewarm() {
    this._cancelInFlightFlashlightShadowPrewarm();
    this._flashlightShadowPrewarmedKey = null;
  }

  _needsFlashlightShadowPrewarm(effectiveConfig = null) {
    if (
      this.isDisposed ||
      !this.renderer ||
      !this.scene ||
      !this.camera ||
      !this.mazeController
    ) {
      return false;
    }
    const cfg = effectiveConfig || this._renderConfig;
    const presetId =
      cfg?.presetId || this._appliedPresetId || this._renderConfig?.presetId;
    if (
      presetId === 'performance' ||
      !this.renderer?.shadowMap?.enabled ||
      !cfg?.renderer?.shadowsEnabled ||
      !cfg?.shadows?.enabled
    ) {
      return false;
    }
    const spot = this.mazeController.spotlight;
    if (!spot || !spot.shadow) return false;
    if (this.rendererAdapter?.isContextLost?.()) return false;

    const targetKey = this._resolveFlashlightShadowPrewarmKey(cfg);
    const hasLiveShadowMap = Boolean(spot.shadow.map);
    const hasRendered = Boolean(this._flashlightShadowCache?.hasRendered);
    if (
      this._flashlightShadowPrewarmedKey === targetKey &&
      (hasLiveShadowMap || hasRendered) &&
      Boolean(spot.castShadow)
    ) {
      return false;
    }
    return true;
  }

  _scheduleFlashlightShadowPrewarm(effectiveConfig = null) {
    if (this.isDisposed || !this._initialized || this._paused) return false;
    const cfg = effectiveConfig || this._renderConfig;
    if (!this._needsFlashlightShadowPrewarm(cfg)) return false;

    const targetKey = this._resolveFlashlightShadowPrewarmKey(cfg);
    if (
      this._flashlightShadowPrewarmInFlight &&
      this._flashlightShadowPrewarmTargetKey === targetKey
    ) {
      return false;
    }

    this._flashlightShadowPrewarmToken =
      (this._flashlightShadowPrewarmToken || 0) + 1;
    const token = this._flashlightShadowPrewarmToken;
    const startController = this.mazeController;
    const startScene = this.scene;
    const startCamera = this.camera;
    this._flashlightShadowPrewarmInFlight = true;
    this._flashlightShadowPrewarmTargetKey = targetKey;

    this._runFlashlightShadowPrewarmAsync(
      cfg,
      token,
      targetKey,
      startController,
      startScene,
      startCamera
    );
    return true;
  }

  async _runFlashlightShadowPrewarmAsync(
    cfg,
    token,
    targetKey,
    startController,
    startScene,
    startCamera
  ) {
    const isCancelled = () =>
      this.isDisposed ||
      !this._initialized ||
      this._paused ||
      this.mazeController !== startController ||
      this.scene !== startScene ||
      this.camera !== startCamera ||
      this._flashlightShadowPrewarmToken !== token ||
      Boolean(this.rendererAdapter?.isContextLost?.());

    const spot = startController?.spotlight;
    const shadow = spot?.shadow;
    const presetId =
      cfg?.presetId || this._appliedPresetId || this._renderConfig?.presetId;

    const configureSpotlightShadowParams = () => {
      const targetSize = resolveFlashlightShadowMapSize(presetId);
      shadow.autoUpdate = FLASHLIGHT_SHADOW_SETTINGS.autoUpdate;
      if (
        shadow.mapSize &&
        (shadow.mapSize.width !== targetSize ||
          shadow.mapSize.height !== targetSize)
      ) {
        shadow.mapSize.set(targetSize, targetSize);
        if (shadow.map) {
          try {
            shadow.map.dispose?.();
          } catch {
            // Ignore shadow map resize disposal errors.
          }
          shadow.map = null;
        }
        if (this._flashlightShadowCache) {
          this._flashlightShadowCache.hadShadowMap = false;
          this._flashlightShadowCache.hasRendered = false;
        }
      }
      shadow.focus = FLASHLIGHT_SHADOW_SETTINGS.focus;
      if (shadow.camera) {
        shadow.camera.near = FLASHLIGHT_SHADOW_SETTINGS.near;
        shadow.camera.far = FLASHLIGHT_SHADOW_SETTINGS.far;
        shadow.camera.fov = FLASHLIGHT_SHADOW_SETTINGS.fov;
        shadow.camera.updateProjectionMatrix?.();
      }
      shadow.bias = FLASHLIGHT_SHADOW_SETTINGS.bias;
      shadow.normalBias = FLASHLIGHT_SHADOW_SETTINGS.normalBias;
      shadow.radius = FLASHLIGHT_SHADOW_SETTINGS.radius;
      return targetSize;
    };

    try {
      // Cooperative yield #1: step off the frame/commit turn before compiling.
      await yieldToEventLoop();
      if (isCancelled() || !spot || !shadow) return;
      if (
        presetId === 'performance' ||
        !this.renderer?.shadowMap?.enabled ||
        !cfg?.renderer?.shadowsEnabled ||
        !cfg?.shadows?.enabled
      ) {
        return;
      }

      const targetSize = configureSpotlightShadowParams();
      const canCompile =
        typeof this.rendererAdapter?.compileScene === 'function' ||
        typeof this.renderer?.compile === 'function';
      let shadersCompiled = false;

      if (canCompile) {
        const userLitBeforeCompile = Boolean(this._isFlashlightLit());
        const userActivatedBeforeCompile = Boolean(
          this._flashlightShadowActivated || userLitBeforeCompile
        );
        const prevCastShadow = Boolean(spot.castShadow);
        const prevVisible = Boolean(spot.visible);
        const prevIntensity = spot.intensity;
        const playerGroup = startController.playerGroup;
        const prevPlayerVisible = playerGroup ? playerGroup.visible : false;
        const tpGunRoot = playerGroup?.userData?.rig?.flareGun?.root || null;
        const prevTpGunVisible = tpGunRoot ? tpGunRoot.visible : false;
        const fpRigRoot = startController.fpWeaponRig?.root || null;
        const prevFpRigVisible = fpRigRoot ? fpRigRoot.visible : false;

        try {
          this._syncFlashlightRig?.();
          spot.visible = true;
          spot.castShadow = true;
          startScene.updateMatrixWorld?.(true);
          if (playerGroup) playerGroup.visible = true;
          if (tpGunRoot) tpGunRoot.visible = true;
          if (fpRigRoot) fpRigRoot.visible = true;

          if (typeof this.rendererAdapter?.compileScene === 'function') {
            this.rendererAdapter.compileScene(startScene, startCamera);
          } else {
            this.renderer.compile(startScene, startCamera);
          }
          shadersCompiled = true;
        } catch {
          shadersCompiled = false;
        } finally {
          if (playerGroup) playerGroup.visible = prevPlayerVisible;
          if (tpGunRoot) tpGunRoot.visible = prevTpGunVisible;
          if (fpRigRoot) fpRigRoot.visible = prevFpRigVisible;
          spot.visible = prevVisible || true;
          // Do not leave castShadow enabled across the upcoming yield unless
          // gameplay already activated it; wait until allocation completes.
          if (!userActivatedBeforeCompile && !this._flashlightShadowActivated && !this._isFlashlightLit()) {
            spot.castShadow = prevCastShadow;
          }
          if (!this._isFlashlightLit()) {
            spot.intensity = prevIntensity;
          }
        }
      }

      // Cooperative yield #2: separate shader compilation from the single
      // synchronous shadow-map allocation render pass (never presented).
      await yieldToEventLoop();
      if (isCancelled()) return;

      const userLitBeforeRender = Boolean(this._isFlashlightLit());
      const userActivatedBeforeRender = Boolean(
        this._flashlightShadowActivated || userLitBeforeRender
      );
      const canRender =
        typeof this.rendererAdapter?.renderScene === 'function' ||
        typeof this.renderer?.render === 'function';
      let allocationSucceeded = Boolean(shadow.map);

      if (canRender && !allocationSucceeded) {
        const prevCastShadow = Boolean(spot.castShadow);
        const prevVisible = Boolean(spot.visible);
        const prevIntensity = spot.intensity;
        const prevSpotNeedsUpdate = Boolean(shadow.needsUpdate);
        const prevRendererShadowNeedsUpdate = Boolean(
          this.renderer.shadowMap?.needsUpdate
        );
        const prevRendererShadowAutoUpdate =
          this.renderer.shadowMap?.autoUpdate;
        const prevAutoClear = this.renderer.autoClear;
        const prevAutoClearColor = this.renderer.autoClearColor;
        const prevAutoClearDepth = this.renderer.autoClearDepth;
        const prevRenderTarget =
          typeof this.renderer.getRenderTarget === 'function'
            ? this.renderer.getRenderTarget()
            : undefined;

        try {
          this._syncFlashlightRig?.();
          configureSpotlightShadowParams();
          spot.visible = true;
          spot.castShadow = true;
          spot.intensity = userLitBeforeRender ? prevIntensity : 0;
          shadow.needsUpdate = true;
          if (this.renderer.shadowMap) {
            this.renderer.shadowMap.needsUpdate = true;
          }
          startScene.updateMatrixWorld?.(true);

          // Render offscreen / without calling presentFrame() so nothing is
          // visibly shown to the player and no gameplay state advances.
          if (typeof this.rendererAdapter?.renderScene === 'function') {
            this.rendererAdapter.renderScene(startScene, startCamera, {
              skipPresent: true,
              skipSurfaceSync: true,
            });
          } else {
            this.renderer.render(startScene, startCamera);
          }
          allocationSucceeded = Boolean(shadow.map);
        } catch {
          allocationSucceeded = false;
        } finally {
          if (
            prevRenderTarget !== undefined &&
            typeof this.renderer.setRenderTarget === 'function'
          ) {
            try {
              this.renderer.setRenderTarget(prevRenderTarget);
            } catch {
              // Ignore render target restore error.
            }
          }
          if (this.renderer.autoClear !== undefined) {
            this.renderer.autoClear = prevAutoClear;
          }
          if (this.renderer.autoClearColor !== undefined) {
            this.renderer.autoClearColor = prevAutoClearColor;
          }
          if (this.renderer.autoClearDepth !== undefined) {
            this.renderer.autoClearDepth = prevAutoClearDepth;
          }
          if (this.renderer.shadowMap) {
            if (prevRendererShadowAutoUpdate !== undefined) {
              this.renderer.shadowMap.autoUpdate = prevRendererShadowAutoUpdate;
            }
            this.renderer.shadowMap.needsUpdate = allocationSucceeded
              ? false
              : prevRendererShadowNeedsUpdate;
          }
          spot.visible = prevVisible || true;
          if (!this._isFlashlightLit()) {
            spot.intensity = prevIntensity;
          }
          if (allocationSucceeded) {
            shadow.needsUpdate = userLitBeforeRender
              ? prevSpotNeedsUpdate
              : false;
          } else {
            shadow.needsUpdate = prevSpotNeedsUpdate;
            if (
              !userActivatedBeforeRender &&
              !this._flashlightShadowActivated &&
              !this._isFlashlightLit()
            ) {
              spot.castShadow = prevCastShadow;
            }
          }
        }
      }

      if (isCancelled()) return;

      if (allocationSucceeded && (shadersCompiled || !canCompile)) {
        // Keep spotlight shadow resources ready for first active use without
        // altering gameplay state (_flashlightActive, _battery, spot.intensity).
        spot.visible = true;
        spot.castShadow = true;
        this._flashlightShadowActivated = true;
        this._flashlightShadowPrewarmedKey = targetKey;
        if (typeof this._buildShaderCompileSignature === 'function') {
          this._lastCompiledShaderSignature =
            this._buildShaderCompileSignature(cfg);
        }
        if (this._flashlightShadowCache) {
          this._flashlightShadowCache.castShadow = true;
          this._flashlightShadowCache.mapSize = targetSize;
          this._flashlightShadowCache.hadShadowMap = Boolean(shadow.map);
          this._flashlightShadowCache.hasRendered = Boolean(shadow.map);
          if (!this._isFlashlightLit()) {
            // Keep dirty=true and wasVisible=false so the first lit frame
            // refreshes depth for the player's live pose using the already
            // allocated shadow map and compiled shaders.
            shadow.needsUpdate = false;
            this._flashlightShadowCache.wasVisible = false;
            this._flashlightShadowCache.dirty = true;
          } else {
            this._flashlightShadowCache.wasVisible = true;
          }
        }
      } else if (this._flashlightShadowPrewarmedKey === targetKey) {
        this._flashlightShadowPrewarmedKey = null;
      }
    } finally {
      if (this._flashlightShadowPrewarmToken === token) {
        this._flashlightShadowPrewarmInFlight = false;
        this._flashlightShadowPrewarmTargetKey = null;
      }
    }
  }

  _stepFlashlightAndBattery(dt) {
    const next = stepFlashlightBatteryState({
      active: this._flashlightActive,
      battery: this._battery,
      maxBattery: this._maxBattery,
      drainRate: this._batteryDrainRate,
      rechargeRate: this._batteryRechargeRate,
      dt,
      isGameOver: this._isGameOver,
      hasWon: this._hasWon,
      freezeBattery: this.isSequenceProtected(),
    });
    this._battery = next.battery;
    this._flashlightActive = next.active;
    this._applySpotlightLightState(this._elapsedSec);
    if (next.depleted) {
      this._publishFlashlightHud(true, 'depleted');
      this._publishSpecialCameraState(false);
    }
  }

  toggleFlashlight() {
    if (
      !canToggleFlashlightState({
        isDisposed: this.isDisposed,
        initialized: this._initialized,
        paused: this._paused,
        isGameOver: this._isGameOver,
        hasWon: this._hasWon,
        sequenceProtected: this.isSequenceProtected(),
        arrivalActive: Boolean(this._arrivalInteraction?.active),
        active: this._flashlightActive,
        battery: this._battery,
      })
    ) {
      return false;
    }

    this._flashlightActive = !this._flashlightActive;
    this._syncFlashlightRig();
    this._applySpotlightLightState(this._elapsedSec);
    this._updateFlashlightShadowCache();
    this._publishFlashlightHud(true, 'manual');
    this._publishSpecialCameraState(false);

    return this._flashlightActive;
  }

  setFlashlightActive(nextActive, options = {}) {
    if (this.isDisposed) return false;
    const resolved = resolveFlashlightActiveState({
      requested: nextActive,
      isGameOver: this._isGameOver,
      hasWon: this._hasWon,
      battery: this._battery,
    });
    const changed = this._flashlightActive !== resolved;
    this._flashlightActive = resolved;

    if (this._initialized) {
      this._syncFlashlightRig();
      this._applySpotlightLightState(this._elapsedSec);
      this._updateFlashlightShadowCache();
      if (changed || options?.forcePublish) {
        this._publishFlashlightHud(true, options?.reason || 'sync');
        this._publishSpecialCameraState(false);
      }
    }
    return this._flashlightActive;
  }

  setBattery(nextBattery, options = {}) {
    if (this.isDisposed) return this._battery;
    const next = applyBatteryValue({
      currentBattery: this._battery,
      maxBattery: this._maxBattery,
      nextBattery,
      active: this._flashlightActive,
    });
    this._battery = next.battery;
    this._flashlightActive = next.active;

    if (this._initialized) {
      this._applySpotlightLightState(this._elapsedSec);
      this._updateFlashlightShadowCache();
      this._publishFlashlightHud(
        true,
        next.depleted ? 'depleted' : options?.reason || 'restore'
      );
      this._publishSpecialCameraState(false);
    }
    return this._battery;
  }

  restoreBattery(amount, options = {}) {
    if (this.isDisposed) return this._battery;
    const delta = Math.max(0, Number(amount) || 0);
    return this.setBattery(this._battery + delta, {
      ...options,
      reason: options?.reason || 'pickup',
    });
  }

  getFlashlightState() {
    return {
      active: Boolean(this._flashlightActive),
      battery: this._battery,
      maxBattery: this._maxBattery,
      isLit: this._isFlashlightLit(),
    };
  }

  setTerminalGameState({ isGameOver = undefined, hasWon = undefined } = {}) {
    if (this.isDisposed) return;
    if (typeof isGameOver === 'boolean') {
      this._isGameOver = isGameOver;
    }
    if (typeof hasWon === 'boolean') {
      this._hasWon = hasWon;
    }
    if ((this._isGameOver || this._hasWon) && this._flashlightActive) {
      this._flashlightActive = false;
    }
    if (this._isGameOver || this._hasWon) {
      if (this._hidingCoordinator?.isActive?.()) {
        if (this._isGameOver) {
          this._hidingCoordinator.handleDamage({ lethal: true });
        } else {
          this._hidingCoordinator.cancel({
            immediate: true,
            reason: 'won',
            placeAtEntry: false,
          });
        }
      }
      this._nearbyHidingSpot = null;
      this._hidingDenialFeedback = null;
      if (this._hidingInteraction?.active) {
        this.clearHidingState();
      }
      this.cancelSpawnSequence({ silent: true });
      this.cancelExtractionSequence({ silent: true });
      if (this._isGameOver) {
        this._emitElevatorAudioEvent({ action: 'stop', immediate: true });
      } else {
        this._emitElevatorAudioEvent({ action: 'clear_pending' });
      }
      this._emitEnemyAudioEvent({ action: 'stop', immediate: true });
      this._emitHazardAudioEvent({ action: 'stop', immediate: true });
      this._interruptP05Controllers(
        this._isGameOver ? 'game_over' : 'won',
        { reset: true }
      );
      if (this._hazardInteraction?.active) {
        this.clearHazardInteractionState();
      }
      this.playerController?.resetHazardModifiers?.();
      this.playerController?.setIgnorePropColliders?.(false);
      this._syncMovementLockToController();
      this.resetMovementInput();
      this.setWeaponAiming(false);
      this._soundEvent = null;
      this._soundTimer = 0;
      this.cameraShakeIntensity = 0;
      this._hadDamageShake = false;
      this.horrorDirector?.onGameOver?.();
      this._emitHorrorCallback(this._onHorrorEventCancel, {
        type: null,
        reason: 'terminal',
      });
    }
    if (this._initialized) {
      this._applySpotlightLightState(this._elapsedSec);
      this._updateFlashlightShadowCache();
      this._publishFlashlightHud(true, 'terminal');
      this._publishSpecialCameraState(true);
    }
  }

  _publishFlashlightHud(force = false, reason = null) {
    if (this.isDisposed || !this._onFlashlightChange) {
      return;
    }
    const evalState = this._flashlightEvalScratch;
    evalState.active = this._flashlightActive;
    evalState.battery = this._battery;
    evalState.maxBattery = this._maxBattery;
    evalState.isGameOver = this._isGameOver;
    evalState.hasWon = this._hasWon;
    evalState.reason = reason;
    const snap = buildFlashlightHudSnapshot(
      evalState,
      this._maxBattery,
      this._flashlightHudScratch
    );
    const nowMs = nowMilliseconds();
    if (
      force ||
      shouldPublishFlashlightHudSnapshot(
        this._lastPublishedFlashlight,
        snap,
        nowMs,
        this._lastFlashlightPublishMs
      )
    ) {
      const copy = { ...snap };
      this._lastPublishedFlashlight = copy;
      this._lastFlashlightPublishMs = nowMs;
      this._perfDiagnostics?.recordSessionHudPublish('flashlight');
      try {
    this._onFlashlightChange(copy);
      } catch {
        // Isolate HUD listener errors from frame loop.
      }
    }
  }

  // =========================================================================
  // Collectibles, Progression Sync, Echo Pulse & Exit Gate Evaluation
  // =========================================================================

  syncFlareAmmo({ flareAmmo = undefined, maxFlareAmmo = undefined } = {}) {
    if (this.isDisposed) return this.getWeaponState();
    if (Number.isFinite(maxFlareAmmo)) {
      this._maxFlareAmmo = resolveFlareAmmoCap(maxFlareAmmo);
    }
    if (Number.isFinite(flareAmmo)) {
      this._flareAmmo = normalizeFlareAmmo(
        flareAmmo,
        this._maxFlareAmmo,
        this._flareAmmo
      );
      if (this._flareAmmo <= 0) {
        this._chamberLoaded = false;
        if (this._isReloading) {
          this._isReloading = false;
          this._reloadElapsed = 0;
          this._reloadCommitted = false;
          if (this._weaponState === WEAPON_STATES.RELOADING) {
            this._weaponState =
              this._equippedSlot === WEAPON_SLOTS.FLARE_GUN
                ? WEAPON_STATES.READY
                : WEAPON_STATES.EMPTY_HANDS;
          }
        }
      }
    }
    this._publishWeaponHud(true);
    return this.getWeaponState();
  }

  syncGameplayState(nextState = {}, options = {}) {
    if (this.isDisposed || !nextState || typeof nextState !== 'object') return;

    if (options.isReset) {
      this._pendingItemPickups.clear();
      this._pendingKeycardPickups.clear();
      this._lastRejectedNotifyById.clear();
      this._rejectedProximityById.clear();
      this._handledEchoPulseIds.clear();
      this._inLockedExitZone = false;
      this._lastLockedExitAttemptMs = 0;
    } else {
      const nowMs = nowMilliseconds();
      const cm = this.mazeController?.collectibleManager;
      if (Array.isArray(nextState.items) && this._pendingItemPickups.size > 0) {
        const activeIds = new Set(nextState.items.map((it) => it?.id).filter(Boolean));
        for (const [id, pending] of this._pendingItemPickups.entries()) {
          if (!activeIds.has(id)) {
            this._pendingItemPickups.delete(id);
          } else if (nowMs - pending.atMs >= 2000) {
            this._pendingItemPickups.delete(id);
            cm?.restorePendingItem?.(id);
          }
        }
      }
      if (
        Array.isArray(nextState.keycards) &&
        this._pendingKeycardPickups.size > 0
      ) {
        const activeKeys = new Set(
          nextState.keycards.map((k) => k?.id).filter(Boolean)
        );
        for (const [id, pending] of this._pendingKeycardPickups.entries()) {
          if (!activeKeys.has(id)) {
            this._pendingKeycardPickups.delete(id);
          } else if (nowMs - pending.atMs >= 2000) {
            this._pendingKeycardPickups.delete(id);
            cm?.restorePendingKeycard?.(id);
          }
        }
      }
    }

    if (Number.isFinite(nextState.health)) {
      this._gameplayState.health = nextState.health;
    }
    if (Number.isFinite(nextState.maxHealth) && nextState.maxHealth > 0) {
      this._gameplayState.maxHealth = nextState.maxHealth;
    }
    if (typeof nextState.objectivesEnabled === 'boolean') {
      this._gameplayState.objectivesEnabled = nextState.objectivesEnabled;
    }
    if (typeof nextState.isExitLocked === 'boolean') {
      this._gameplayState.isExitLocked = nextState.isExitLocked;
    }
    if (nextState.activeEffects !== undefined) {
      this._gameplayState.activeEffects = nextState.activeEffects;
    }

    if (
      Number.isFinite(nextState.flareAmmo) ||
      Number.isFinite(nextState.maxFlareAmmo)
    ) {
      this.syncFlareAmmo({
        flareAmmo: nextState.flareAmmo,
        maxFlareAmmo: nextState.maxFlareAmmo,
      });
    }

    if (!this._initialized || !this.mazeController) {
      this._initialGameplayStateToSync = {
        ...this._gameplayState,
        items: nextState.items,
        keycards: nextState.keycards,
        echoPath: nextState.echoPath,
        maze: nextState.maze,
        restoredIncapacitatedEnemies: nextState.restoredIncapacitatedEnemies,
      };
      return;
    }

    this._minimapDirty = true;
    this.mazeController.syncCollectibleState?.({
      maze: nextState.maze || this.mazeSceneData?.maze,
      items: nextState.items,
      keycards: nextState.keycards,
      echoPath: nextState.echoPath,
      isExitLocked: this._gameplayState.isExitLocked,
      spawnBursts: options.spawnBursts !== false,
      isReset: Boolean(options.isReset),
    });

    if (
      (options.isReset || options.applyRestoredIncapacitatedEnemies) &&
      Array.isArray(nextState.restoredIncapacitatedEnemies) &&
      nextState.restoredIncapacitatedEnemies.length > 0
    ) {
      this.applyRestoredIncapacitatedEnemies(
        nextState.restoredIncapacitatedEnemies
      );
    }
  }

  triggerEchoPulse(options = {}) {
    if (this.isDisposed || !this._initialized || !this.mazeController) {
      return null;
    }
    const pulseId = options?.pulseId || options?.id || null;
    if (pulseId) {
      if (this._handledEchoPulseIds.has(pulseId)) {
        return null;
      }
      this._handledEchoPulseIds.add(pulseId);
      if (this._handledEchoPulseIds.size > 16) {
        const oldestKey = this._handledEchoPulseIds.values().next().value;
        if (oldestKey !== undefined) {
          this._handledEchoPulseIds.delete(oldestKey);
        }
      }
    }
    const pos = this.playerController?.getPosition?.(this._currPlayerPosScratch);
    if (!pos) return null;
    const pulseRes = this.mazeController.spawnEchoPulse?.(pos, options) || null;
    const stunnedCount = this.enemyManager?.applyEchoPulse?.(pos, options) || 0;
    if (pulseRes) {
      return { ...pulseRes, stunnedCount };
    }
    return stunnedCount > 0 ? { stunnedCount } : null;
  }

  _emitPickupRejected(entry, reason, nowMs, contact = null) {
    if (!this._onPickupRejected || !entry) return;
    const key = entry.id || `${entry.type}-${reason}`;
    const existingProximity = entry.id
      ? this._rejectedProximityById.get(entry.id)
      : null;
    if (existingProximity && existingProximity.reason === reason) {
      return;
    }
    const lastMs = this._lastRejectedNotifyById.get(key) || 0;
    if (nowMs - lastMs < 1100) return;

    const pickupRadius =
      Number.isFinite(contact?.combinedRadius) && contact.combinedRadius > 0
        ? contact.combinedRadius
        : 0.9;
    const clearRadius = pickupRadius + 0.4;
    if (entry.id) {
      this._rejectedProximityById.set(entry.id, {
        reason,
        clearDistSq: clearRadius * clearRadius,
      });
    }
    this._lastRejectedNotifyById.set(key, nowMs);
    try {
      this._onPickupRejected({ reason, item: entry });
    } catch {
      // Isolate HUD listener errors from render loop.
    }
  }

  _handleItemContact = (entry, contact) => {
    if (!entry || this.isDisposed) return;
    if (entry.pendingCollected || (entry.id && this._pendingItemPickups.has(entry.id))) {
      return;
    }
    const nowMs = nowMilliseconds();

    const prevBattery = this._battery;
    const maxBattery = this._maxBattery;
    const prevFlareAmmo = this._flareAmmo;
    const maxFlareAmmo = this._maxFlareAmmo;
    let shouldPublishWeaponHud = false;

    if (entry.type === COLLECTIBLE_TYPES.HEALTH_CAPSULE) {
      const hp = this._gameplayState.health ?? 100;
      const maxHp = this._gameplayState.maxHealth ?? 100;
      if (hp >= maxHp - 1e-4) {
        this._emitPickupRejected(entry, 'health_full', nowMs, contact);
        return;
      }
      const defaultRestorePct =
        COLLECTIBLE_CONFIG[COLLECTIBLE_TYPES.HEALTH_CAPSULE]?.restorePercent ?? 25;
      const restorePct =
        Number.isFinite(entry.restorePercent) && entry.restorePercent > 0
          ? entry.restorePercent
          : defaultRestorePct;
      const healAmount = Math.round((maxHp * restorePct) / 100);
      this._gameplayState.health = Math.min(maxHp, hp + healAmount);
    } else if (entry.type === COLLECTIBLE_TYPES.ENERGY_CELL) {
      if (this._battery >= this._maxBattery - 1e-4) {
        this._emitPickupRejected(entry, 'battery_full', nowMs, contact);
        return;
      }
      const defaultRestorePct =
        COLLECTIBLE_CONFIG[COLLECTIBLE_TYPES.ENERGY_CELL]?.restorePercent ?? 30;
      const restorePct =
        Number.isFinite(entry.restorePercent) && entry.restorePercent > 0
          ? entry.restorePercent
          : defaultRestorePct;
      const amount = Math.round((this._maxBattery * restorePct) / 100);
      this.restoreBattery(amount, { reason: 'pickup' });
    } else if (entry.type === COLLECTIBLE_TYPES.FLARE_AMMO) {
      if (this._flareAmmo >= this._maxFlareAmmo) {
        this._emitPickupRejected(entry, 'flare_ammo_full', nowMs, contact);
        return;
      }
      const reward = Number.isFinite(entry.ammoAmount) ? entry.ammoAmount : 2;
      const gained = Math.max(0, Math.min(this._maxFlareAmmo - this._flareAmmo, reward));
      this._flareAmmo += gained;
      shouldPublishWeaponHud = true;
    }

    if (entry.id) {
      this._rejectedProximityById.delete(entry.id);
      this._pendingItemPickups.set(entry.id, { atMs: nowMs });
      this.mazeController?.collectibleManager?.consumePendingItem?.(entry.id, {
        spawnBurst: true,
      });
    }
    if (this._onCollectiblePickup) {
      const enrichedContact =
        contact && typeof contact === 'object'
          ? {
              ...contact,
              prevBattery,
              maxBattery,
              prevFlareAmmo,
              maxFlareAmmo,
            }
          : {
              prevBattery,
              maxBattery,
              prevFlareAmmo,
              maxFlareAmmo,
            };
      try {
        this._onCollectiblePickup(entry, enrichedContact);
      } catch {
        // Isolate gameplay listener errors from render loop.
      }
    }
    if (shouldPublishWeaponHud) {
      this._publishWeaponHud(true);
    }
  };

  _handleKeycardContact = (entry, contact) => {
    if (!entry || this.isDisposed) return;
    if (entry.pendingCollected || (entry.id && this._pendingKeycardPickups.has(entry.id))) {
      return;
    }
    const nowMs = nowMilliseconds();
    if (entry.id) {
      this._pendingKeycardPickups.set(entry.id, { atMs: nowMs });
      this.mazeController?.collectibleManager?.consumePendingKeycard?.(entry.id, {
        spawnBurst: true,
      });
    }
    if (this._onKeycardPickup) {
      try {
        this._onKeycardPickup(entry, contact);
      } catch {
        // Isolate gameplay listener errors from render loop.
      }
    }
  };

  _evaluateCollectiblesAndExit(dt, moveResult) {
    const cm = this.mazeController?.collectibleManager;
    const currPos =
      moveResult?.position ||
      this.playerController?.getPosition?.(this._currPlayerPosScratch) ||
      null;
    const sequenceProtected = this.isSequenceProtected();
    const canEvaluateGameplay = Boolean(
      !this._paused &&
        !this._isGameOver &&
        !this._hasWon &&
        !sequenceProtected &&
        currPos
    );

    if (currPos && this._rejectedProximityById.size > 0) {
      for (const [id, rec] of this._rejectedProximityById.entries()) {
        const itemEntry = cm?.items?.get(id);
        if (!itemEntry || itemEntry.pendingCollected || !itemEntry.worldPos) {
          this._rejectedProximityById.delete(id);
          continue;
        }
        const dx = currPos.x - itemEntry.worldPos.x;
        const dz = currPos.z - itemEntry.worldPos.z;
        if (dx * dx + dz * dz > rec.clearDistSq) {
          this._rejectedProximityById.delete(id);
        }
      }
    }

    if (cm && !cm.isDisposed) {
      const updateOpts = this._collectibleUpdateOptionsScratch;
      updateOpts.prevPlayerWorldPos = this._prevPlayerPosScratch;
      if (moveResult?.midPosition) {
        this._midPlayerPosScratch.x = moveResult.midPosition.x;
        this._midPlayerPosScratch.y = moveResult.midPosition.y ?? 0;
        this._midPlayerPosScratch.z = moveResult.midPosition.z;
        updateOpts.midPlayerWorldPos = this._midPlayerPosScratch;
      } else {
        updateOpts.midPlayerWorldPos = null;
      }
      updateOpts.onCollectKeycard = this._handleKeycardContact;
      updateOpts.evaluatePickups = canEvaluateGameplay;
      updateOpts.playerRadius = this.playerController?.config?.radius;
      updateOpts.playerHeight = DEFAULT_PLAYER_MODEL_CONFIG.height;
      updateOpts.qualityPreset =
        this._appliedPresetId || this._renderConfig.presetId;
      cm.update(
        dt,
        currPos,
        this._gameplayState.activeEffects,
        this._handleItemContact,
        updateOpts
      );
    }

    const maze = this.mazeSceneData?.maze ?? null;
    if (!maze || !currPos) return;

    const cell = worldToGrid(currPos.x, currPos.z, maze, this._currCellScratch);
    if (!cell) return;

    if (
      cell.row !== this._lastEmittedCellRow ||
      cell.col !== this._lastEmittedCellCol
    ) {
      this._lastEmittedCellRow = cell.row;
      this._lastEmittedCellCol = cell.col;
      this._lastEmittedCellKey = `${cell.row},${cell.col}`;
      this._minimapDirty = true;
      if (this._onPlayerCellChange) {
        try {
          this._onPlayerCellChange({ row: cell.row, col: cell.col });
        } catch {
          // Isolate listener errors.
        }
      }
    }

    const isAtExitCell = Boolean(
      canEvaluateGameplay &&
        maze.exit &&
        cell.row === maze.exit.row &&
        cell.col === maze.exit.col
    );

    if (!isAtExitCell) {
      this._inLockedExitZone = false;
      return;
    }

    if (
      this._gameplayState.objectivesEnabled &&
      this._gameplayState.isExitLocked
    ) {
      if (!this._inLockedExitZone) {
        this._inLockedExitZone = true;
        const nowMs = nowMilliseconds();
        if (nowMs - this._lastLockedExitAttemptMs >= 900) {
          this._lastLockedExitAttemptMs = nowMs;
          if (this._onLockedExitAttempt) {
            try {
              this._onLockedExitAttempt({ row: cell.row, col: cell.col });
            } catch {
              // Isolate listener errors.
            }
          }
        }
      }
    } else {
      this._inLockedExitZone = false;
      if (!this._hasCompletedExtractionThisRun) {
        if (this._skipExtractionSequence) {
          this._hasCompletedExtractionThisRun = true;
          this._extractionCompleteEmitted = true;
          if (this._onExitReached) {
            try {
              this._onExitReached({ row: cell.row, col: cell.col });
            } catch {
              // Isolate listener errors.
            }
          }
        } else if (!this.isExtractionSequenceActive()) {
          this.startExtractionSequence({
            triggerCell: { row: cell.row, col: cell.col },
          });
        }
      }
    }
  }

  _publishMinimapFrame(force = false) {
    if (this.isDisposed || !this._onMinimapFrame || !this.playerController) {
      return;
    }
    const scratch = this._minimapFrameScratch;
    if (!scratch) return;
    if (!this._minimapTelemetry) {
      this._minimapTelemetry = createMinimapTelemetryState();
    }
    const telemetry = this._minimapTelemetry;

    const liveEnemies = this.enemyManager?.getEnemies?.() || null;
    const enemyCount = Array.isArray(liveEnemies)
      ? liveEnemies.length
      : liveEnemies?.size || 0;
    const liveHazardManager =
      this.hazardManager && !this.hazardManager.isDisposed
        ? this.hazardManager
        : null;
    const liveHazards = liveHazardManager?.hazards || null;
    const hazardMeta = computeMinimapHazardsStateMeta(
      liveHazards,
      this._minimapHazardMetaScratch
    );
    const nowMs = nowMilliseconds();
    const gate = evaluateMinimapPublishGate(telemetry, {
      force,
      dirty: this._minimapDirty,
      nowMs,
      enemyCount,
      hazardCount: hazardMeta.count,
      hazardSignature: hazardMeta.signature,
    });
    if (!gate.shouldAttempt) {
      return;
    }

    const pos = this.playerController.getPosition(this._currPlayerPosScratch);
    const maze = this.mazeSceneData?.maze ?? null;
    const startRow = maze?.start?.row ?? 1;
    const startCol = maze?.start?.col ?? 1;

    const x = Number.isFinite(pos?.x) ? pos.x : 0;
    const y = Number.isFinite(pos?.y) ? pos.y : 0;
    const z = Number.isFinite(pos?.z) ? pos.z : 0;

    const gridCell = maze
      ? worldToGrid(x, z, maze, this._currCellScratch)
      : null;
    const cellRow = gridCell ? gridCell.row : startRow;
    const cellCol = gridCell ? gridCell.col : startCol;

    // Match web MazeSceneEngine / _syncFlashlightRig: track camera look yaw in
    // 1P and 3P character-follow (eliminating 40-deg stationary FP body-lag),
    // while keeping character facing yaw during 3P free-look orbit.
    const rawYaw =
      this.cameraRig && !this.cameraRig.isFreeLookActive()
        ? this.cameraRig.getCameraLookYaw()
        : this.playerController.yaw;
    const yaw = Number.isFinite(rawYaw) ? rawYaw : 0;

    if (
      !gate.immediate &&
      shouldSkipStationaryMinimapPublish(telemetry, {
        cellRow,
        cellCol,
        worldX: x,
        worldZ: z,
        yaw,
        enemyCount,
        nowMs,
        normalizeAngleFn: normalizeAngle,
      })
    ) {
      return;
    }

    telemetry.lastPublishMs = nowMs;
    if (enemyCount > 0 || gate.enemyCountChanged) {
      telemetry.lastEnemyPublishMs = nowMs;
    }
    telemetry.lastEnemyCount = enemyCount;
    telemetry.lastHazardCount = hazardMeta.count;
    telemetry.lastHazardSignature = hazardMeta.signature;
    telemetry.lastCellRow = cellRow;
    telemetry.lastCellCol = cellCol;
    telemetry.lastWorldX = x;
    telemetry.lastWorldZ = z;
    telemetry.lastYaw = yaw;
    this._minimapDirty = false;

    populateMinimapFrameScratch(scratch, {
      maze,
      x,
      y,
      z,
      cellRow,
      cellCol,
      yaw,
      enemies: liveEnemies,
      hazards: liveHazards,
      hazardManager: liveHazardManager,
    });

    this._perfDiagnostics?.recordSessionMinimapPublish();
    try {
      this._onMinimapFrame(scratch);
    } catch {
      // Isolate minimap listener errors from render loop.
    }
  }

  // =========================================================================
  // Frame Loop, Lifecycle, Resize, Config Updates & Disposal
  // =========================================================================

  _scheduleNextFrame() {
    this._rafId = scheduleAnimationFrameHandle({
      currentRafId: this._rafId,
      isDisposed: this.isDisposed,
      running: this._running,
      paused: this._paused,
      callback: this._handleAnimationFrame,
    });
  }

  _handleAnimationFrame = (timestampMs) => {
    this._rafId = null;
    if (this.isDisposed || !this._running || this._paused) return;

    if (this.rendererAdapter?.isContextLost?.()) {
      this._invalidateFlashlightShadowPrewarm();
      if (this._flashlightShadowCache) {
        this._flashlightShadowCache.hadShadowMap = false;
        this._flashlightShadowCache.hasRendered = false;
        this._flashlightShadowCache.dirty = true;
      }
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
    const { dt, nextLastFrameTimeMs } = computeClampedFrameDelta(
      this._lastFrameTimeMs,
      nowMs,
      FRAME_LOOP_DEFAULTS.maxDeltaSec
    );
    this._lastFrameTimeMs = nextLastFrameTimeMs;
    this._elapsedSec += dt;

    const perf = this._perfDiagnostics;
    const perfEnabled = Boolean(perf && perf.enabled);
    const loopFrameStartMs = perfEnabled ? safePerfNow() : 0;
    if (perfEnabled) {
      const fScratch = this._frameTimingScratch;
      fScratch.isLoopFrame = true;
      fScratch.frameStartMs = loopFrameStartMs;
      fScratch.frameTotalMs = 0;
      fScratch.simulationTotalMs = 0;
      fScratch.playerAndPhysicsMs = 0;
      fScratch.mazeControllerMs = 0;
      fScratch.hazardControllerMs = 0;
      fScratch.enemyManagerMs = 0;
      fScratch.minimapHudPublishMs = 0;
      fScratch.renderTotalMs = 0;
      fScratch.sceneRenderMs = 0;
      fScratch.presentPassMs = 0;
      fScratch.presentFrameMs = 0;
      this._activeFrameTimingScratch = fScratch;
    }

    try {
      const simStartMs = perfEnabled ? safePerfNow() : 0;
      this._stepSimulation(dt);
      if (perfEnabled) {
        this._frameTimingScratch.simulationTotalMs = safePerfNow() - simStartMs;
      }
      this._renderFrame(this._loopRenderOptionsScratch);
      if (perfEnabled) {
        this._frameTimingScratch.frameTotalMs = safePerfNow() - loopFrameStartMs;
        this._activeFrameTimingScratch = null;
        perf.recordFrameSample(this._frameTimingScratch);
      }
    } catch (error) {
      this._activeFrameTimingScratch = null;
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

    const fScratch = this._activeFrameTimingScratch;
    const playerSectionStartMs = fScratch ? safePerfNow() : 0;

    // 0. Flush any queued camera perspective toggle once transitions/locks finish
    this._flushQueuedCameraMode();

    // 1. Advance weapon state machine, flashlight battery/flicker, hiding exposure, & combat/sound timers
    this._stepWeaponState(dt);
    this._stepFlashlightAndBattery(dt);
    this._stepHidingExposure(dt);
    if (this.damageImmunityTimer > 0 && dt > 0) {
      this.damageImmunityTimer = Math.max(0, this.damageImmunityTimer - dt);
    }
    if (this.damageFeedbackTimer > 0 && dt > 0) {
      this.damageFeedbackTimer = Math.max(0, this.damageFeedbackTimer - dt);
    }
    if (this._soundTimer > 0 && dt > 0) {
      this._soundTimer = Math.max(0, this._soundTimer - dt);
      if (this._soundTimer <= 0) {
        this._soundEvent = null;
      }
    }

    // 2. Capture pre-move player position and step either scripted sequence or player controller
    if (this.playerController) {
      this.playerController.getPosition(this._prevPlayerPosScratch);
    }

    let moveResult = null;
    let spawnActive = this.isSpawnSequenceActive();
    let extractionActive = this.isExtractionSequenceActive();
    let extractionCompletedNow = false;
    let completedExtState = null;
    let extractionAltitudeY = 0;
    let extractionDepartProgress = 0;

    if (spawnActive && !this._isGameOver && !this._hasWon) {
      const reducedMotion = Boolean(this._renderConfig.reducedMotion);
      const isFirstPerson = this.cameraRig?.isFirstPerson?.();
      const seqState = this._elevatorExitSequence.update(dt, { reducedMotion });

      this.mazeController?.setStartElevatorSequenceState?.({
        stage: seqState.stage,
        elevatorY: seqState.elevatorY,
        vibrationY: seqState.vibrationY,
        reducedMotion,
      });

      if (
        seqState.stage === SPAWN_SEQUENCE_STAGES.ELEVATOR_DESCEND &&
        !this._startDescentCueFired
      ) {
        this._startDescentCueFired = true;
        this._emitElevatorAudioEvent({
          action: 'play',
          cue: ELEVATOR_AUDIO_CUES.START_ELEVATOR_DESCENT,
          durationSec: this._elevatorExitSequence._descentDuration || 1.45,
          sequenceToken: `spawn:${this._elevatorSeqInstanceToken}:descend`,
        });
      }

      if (seqState.impactTriggered) {
        this.mazeController?.triggerLandingDust?.(seqState.x, seqState.y, seqState.z);
        if (!this._startImpactCueFired) {
          this._startImpactCueFired = true;
          this._emitElevatorAudioEvent({
            action: 'play',
            cue: ELEVATOR_AUDIO_CUES.START_ELEVATOR_IMPACT,
            sequenceToken: `spawn:${this._elevatorSeqInstanceToken}:impact`,
          });
        }
      }

      if (
        !this._pendingClearedThisSpawn &&
        seqState.stage !== SPAWN_SEQUENCE_STAGES.ELEVATOR_DESCEND &&
        seqState.stage !== SPAWN_SEQUENCE_STAGES.ELEVATOR_IMPACT &&
        seqState.stage !== SPAWN_SEQUENCE_STAGES.ELEVATOR_SETTLE
      ) {
        this._pendingClearedThisSpawn = true;
        this._emitElevatorAudioEvent({ action: 'clear_pending' });
      }

      this._activeSeqYaw = seqState.yaw;
      this.playerController?.setMovementLocked?.(true);
      this.playerController?.setIgnorePropColliders?.(false);
      this.playerController?.setPosition?.(seqState.x, seqState.y, seqState.z);
      this.playerController?.setYaw?.(seqState.yaw);

      const eyeOffsetY = reducedMotion
        ? 0
        : isFirstPerson
          ? seqState.fpEyeOffsetY
          : seqState.fpEyeOffsetY * 0.25;

      if (this.cameraRig && !this.cameraRig.isDisposed) {
        this.cameraRig.setPlayerAnchor(
          seqState.x,
          seqState.y + eyeOffsetY,
          seqState.z,
          seqState.yaw
        );
        if (this.cameraRig.isFreeLookActive()) {
          this.cameraRig.setCharacterYaw(seqState.yaw);
        } else {
          this.cameraRig.setLookDirection(seqState.yaw, 0);
        }
        if (!reducedMotion) {
          this.cameraRig.setShakePitch?.(isFirstPerson ? seqState.fpCameraPitch || 0 : 0);
          this.cameraRig.setShakeRoll?.(
            isFirstPerson
              ? seqState.fpCameraRoll || 0
              : (seqState.fpCameraRoll || 0) * 0.35
          );
        } else {
          this.cameraRig.setShakePitch?.(0);
          this.cameraRig.setShakeRoll?.(0);
        }
      }

      this._currPlayerPosScratch.x = seqState.x;
      this._currPlayerPosScratch.y = seqState.y;
      this._currPlayerPosScratch.z = seqState.z;
      moveResult = {
        moved: seqState.moved,
        actualSpeed: seqState.actualSpeed,
        isSprinting: false,
        position: this._currPlayerPosScratch,
      };

      if (seqState.completed) {
        spawnActive = false;
        this._activeSeqYaw = null;
        if (!this._pendingClearedThisSpawn) {
          this._pendingClearedThisSpawn = true;
          this._emitElevatorAudioEvent({ action: 'clear_pending' });
        }
        if (this.cameraRig && !this.cameraRig.isDisposed) {
          this.cameraRig.setShakePitch?.(0);
          this.cameraRig.setShakeRoll?.(0);
          this.cameraRig.setPlayerAnchor(
            seqState.x,
            seqState.y,
            seqState.z,
            seqState.yaw
          );
        }
        this._syncMovementLockToController();
        this._flushQueuedCameraMode();
        this._publishWeaponHud(true);
        this._publishSpecialCameraState(true);
        this._emitSpawnSequenceChange(true);
      } else {
        this._emitSpawnSequenceChange(false);
      }
    } else if (extractionActive && !this._isGameOver && !this._hasWon) {
      const reducedMotion = Boolean(this._renderConfig.reducedMotion);
      const isFirstPerson = this.cameraRig?.isFirstPerson?.();
      const deckOffsetY = this.mazeController?.getExtractionDeckOffsetY?.() || 0;
      const extState = this._elevatorExtractionSequence.update(dt, {
        reducedMotion,
        deckOffsetY,
      });

      this.playerController?.setMovementLocked?.(true);
      this.playerController?.setIgnorePropColliders?.(
        this._elevatorExtractionSequence.isBoardingPropColliderBypassActive()
      );
      this._activeSeqYaw = extState.yaw;
      this.playerController?.setPosition?.(extState.x, extState.y, extState.z);
      this.playerController?.setYaw?.(extState.yaw);

      if (this.cameraRig && !this.cameraRig.isDisposed) {
        this.cameraRig.setPlayerAnchor(
          extState.x,
          extState.y + extState.fpEyeOffsetY,
          extState.z,
          extState.yaw
        );
        if (this.cameraRig.isFreeLookActive()) {
          this.cameraRig.setCharacterYaw(extState.yaw);
        } else if (Math.abs(extState.deltaYaw) > 1e-6) {
          const curYaw = this.cameraRig.getCameraLookYaw();
          const curPitch = this.cameraRig.getCameraLookPitch();
          this.cameraRig.setLookDirection(curYaw + extState.deltaYaw, curPitch);
        }
        if (
          extState.stage === EXTRACTION_SEQUENCE_STAGES.DEPARTING &&
          !reducedMotion
        ) {
          const sustainVib =
            0.045 *
            Math.sin(extState.departureProgress * Math.PI) *
            (0.6 + 0.4 * Math.sin(this._elapsedSec * 29));
          this.cameraRig.setShakeRoll?.(
            (isFirstPerson ? 0.08 : 0.04) *
              sustainVib *
              Math.sin(this._elapsedSec * 37)
          );
        } else {
          this.cameraRig.setShakeRoll?.(0);
        }
      }

      this.mazeController?.setExtractionElevatorSequenceState?.({
        stage: extState.stage,
        doorCloseProgress: extState.doorCloseProgress,
        departureProgress: extState.departureProgress,
        elevatorY: extState.elevatorY,
        elapsedSec: this._elapsedSec,
        reducedMotion,
      });

      if (
        extState.stage === EXTRACTION_SEQUENCE_STAGES.DOORS_CLOSING &&
        !this._extractionDoorsCloseCueFired
      ) {
        this._extractionDoorsCloseCueFired = true;
        this._emitElevatorAudioEvent({
          action: 'play',
          cue: ELEVATOR_AUDIO_CUES.EXTRACTION_DOORS_CLOSE,
          sequenceToken: `ext:${this._elevatorSeqInstanceToken}:close`,
        });
      }
      if (
        extState.stage === EXTRACTION_SEQUENCE_STAGES.DEPARTURE_PAUSE &&
        !this._extractionLockPauseCueFired
      ) {
        this._extractionLockPauseCueFired = true;
        this._emitElevatorAudioEvent({
          action: 'play',
          cue: ELEVATOR_AUDIO_CUES.EXTRACTION_LOCK_PAUSE,
          sequenceToken: `ext:${this._elevatorSeqInstanceToken}:lock`,
        });
      }
      if (
        (extState.stage === EXTRACTION_SEQUENCE_STAGES.DEPARTING ||
          extState.stage === EXTRACTION_SEQUENCE_STAGES.COMPLETED) &&
        !this._extractionDepartCueFired
      ) {
        this._extractionDepartCueFired = true;
        this._emitElevatorAudioEvent({
          action: 'play',
          cue: ELEVATOR_AUDIO_CUES.EXTRACTION_DEPART,
          durationSec: this._elevatorExtractionSequence._departDuration || 2.35,
          sequenceToken: `ext:${this._elevatorSeqInstanceToken}:depart`,
        });
      }

      extractionAltitudeY = extState.elevatorY || 0;
      extractionDepartProgress = extState.departureProgress || 0;

      this._currPlayerPosScratch.x = extState.x;
      this._currPlayerPosScratch.y = extState.y;
      this._currPlayerPosScratch.z = extState.z;
      moveResult = {
        moved: extState.moved,
        actualSpeed: extState.actualSpeed,
        isSprinting: false,
        position: this._currPlayerPosScratch,
      };

      if (extState.completed) {
        extractionActive = false;
        this._activeSeqYaw = null;
        this._hasCompletedExtractionThisRun = true;
        this.playerController?.setIgnorePropColliders?.(false);
        this.cameraRig?.setShakePitch?.(0);
        this.cameraRig?.setShakeRoll?.(0);
        this._syncMovementLockToController();
        this._publishSpecialCameraState(true);
        this._emitExtractionSequenceChange(true);
        extractionCompletedNow = true;
        completedExtState = this.getExtractionSequenceState();
      } else {
        this._emitExtractionSequenceChange(false);
      }
    } else {
      if (
        this._levelTransitionState.active &&
        this._levelTransitionState.phase ===
          ELEVATOR_TRANSITION_PHASES.OPENING_DOORS
      ) {
        this._levelTransitionState.openingElapsedMs += dt * 1000;
        const openDur = Math.max(
          16,
          this._levelTransitionState.doorsOpenDurationMs || 560
        );
        const u = clamp(
          this._levelTransitionState.openingElapsedMs / openDur,
          0,
          1
        );
        this._levelTransitionState.doorProgress = 1 - easeElevatorDoorProgress(u);
        this._syncArrivalCameraPose();
      }

      const hidingMgr = this.hidingSpotManager;
      if (
        hidingMgr &&
        !hidingMgr.isDisposed &&
        !this._isGameOver &&
        !this._hasWon &&
        !this.isSequenceProtected()
      ) {
        const stepOpts = this._hidingSpotStepScratch;
        stepOpts.flashlightActive = Boolean(
          this._flashlightActive &&
            this._battery > 0 &&
            !this._isGameOver &&
            !this._hasWon
        );
        stepOpts.reducedMotion = Boolean(this._renderConfig.reducedMotion);
        stepOpts.playerWorldPos =
          this.playerController?.getPosition?.(this._currPlayerPosScratch) ||
          null;
        stepOpts.propColliders = this.mazeController?.propColliders || null;
        const hidingUpdate = hidingMgr.update(dt, stepOpts);
        if (hidingUpdate?.collidersDirty) {
          this.mazeController?.syncHidingSpotColliders?.();
        }
        if (hidingUpdate?.warningTriggered) {
          const warnSpot = hidingMgr.getActiveSpot?.();
          if (warnSpot) {
            this._hidingBridge?.emitHidingAudioEvent?.({
              action: 'warning',
              spotId: warnSpot.id,
              spotType: warnSpot.type,
              worldPos: warnSpot.interiorAnchor || warnSpot.worldPos,
              subtitle: warnSpot.config?.subtitles?.warning || null,
            });
          }
        }
        if (hidingUpdate?.ejected && this._hidingCoordinator?.isConcealed?.()) {
          this._hidingCoordinator.startExit({ forced: true });
        }
      }

      const hidingControllerActive = Boolean(
        !this._isGameOver &&
          !this._hasWon &&
          !this.isSequenceProtected() &&
          this._hidingCoordinator?.update?.(dt)
      );

      if (hidingControllerActive || this._hidingCoordinator?.isActive?.()) {
        this.playerController?.setMovementLocked?.(true);
        const curPos =
          this.playerController?.getPosition?.(this._currPlayerPosScratch) ||
          this._currPlayerPosScratch;
        moveResult = {
          moved: Boolean(this._animatorMotionScratch?.moved),
          actualSpeed: Number(this._animatorMotionScratch?.actualSpeed) || 0,
          isSprinting: false,
          position: curPos,
        };
        this._syncPlayerAnchorToCameraRig();
      } else {
        this._syncHazardEngineState();
        const input = this._readEffectiveMovementInput();
        const hasMoveInput =
          Math.abs(input.forward) > 1e-4 || Math.abs(input.strafe) > 1e-4;
        if (hasMoveInput || input.sprint) {
          if (hasMoveInput) {
            this.rubbleController?.onMovementInput?.(true);
            this.pipesController?.onMovementInput?.(true);
            this.steamRepairController?.onMovementInput?.(true);
            this.electricalWiringController?.onMovementInput?.(true);
          }
          this.floorGrateController?.onMovementInput?.(true);
          this.wallCollapseController?.onMovementInput?.(true);
          this.waterTankController?.onMovementInput?.(true);
          this.suspendedMachineryController?.onMovementInput?.(true);
          this.ventilationDuctController?.onMovementInput?.(true);
        }

        const basis = this.cameraRig.getMovementBasis(this._movementBasisScratch);
        const movementLocked = this._isMovementLocked();
        const furnHandling = Boolean(this.furnitureController?.isHandling?.());
        const pipesHandling = Boolean(this.pipesController?.isHandling?.());

        if ((furnHandling || pipesHandling) && !movementLocked) {
          input.sprint = false;
          this.playerController?.setMovementLocked?.(false);
          const prevX = this._playerWorldPos.x;
          const prevZ = this._playerWorldPos.z;
          const prevYaw = this.playerController?.yaw ?? 0;

          if (!hasMoveInput) {
            if (furnHandling) {
              this.furnitureController.stepCoupledMovement(0, 0, dt);
            } else if (pipesHandling) {
              this.pipesController.stepCoupledMovement(0, 0, dt);
            }
            this._reconcileHazardPlayerTransform(prevX, prevZ, prevYaw, {
              syncCameraRig: true,
            });
            moveResult = this.playerController.syncCoupledDisplacement(dt, 0, 0);
          } else {
            const rawX =
              basis.fwdX * input.forward + basis.rightX * input.strafe;
            const rawZ =
              basis.fwdZ * input.forward + basis.rightZ * input.strafe;
            const rawMag = Math.hypot(rawX, rawZ);
            if (rawMag > 1e-4) {
              const dirX = rawX / rawMag;
              const dirZ = rawZ / rawMag;
              const analogScale = Math.min(1, Math.hypot(input.forward, input.strafe));
              const rubbleScale = this.rubbleController?.isCarrying?.()
                ? (this.rubbleController.getMovementSpeedScale?.() ??
                    RUBBLE_HANDLING_CONSTANTS.carrySpeedMultiplier)
                : 1.0;
              const furnScale = furnHandling
                ? (this.furnitureController.getMovementSpeedScale?.() ?? 0.5)
                : 1.0;
              const pipesScale = pipesHandling
                ? (this.pipesController.getMovementSpeedScale?.() ?? 0.5)
                : 1.0;
              const walkSpeed =
                this.playerController?.config?.walkSpeed ??
                DEFAULT_PLAYER_MOVEMENT_CONFIG.walkSpeed;
              const speed =
                walkSpeed *
                analogScale *
                (this.playerController?.getMovementSpeedMultiplier?.() ?? 1) *
                rubbleScale *
                furnScale *
                pipesScale;
              const deltaX = dirX * speed * dt;
              const deltaZ = dirZ * speed * dt;

              const coupledOut = furnHandling
                ? this.furnitureController.stepCoupledMovement(deltaX, deltaZ, dt)
                : this.pipesController.stepCoupledMovement(deltaX, deltaZ, dt);

              const nextYaw = Number.isFinite(this._playerGroup?.rotation?.y)
                ? this._playerGroup.rotation.y
                : undefined;
              this._reconcileHazardPlayerTransform(prevX, prevZ, prevYaw, {
                syncCameraRig: true,
              });
              moveResult = this.playerController.syncCoupledDisplacement(
                dt,
                coupledOut?.worldDx || 0,
                coupledOut?.worldDz || 0,
                nextYaw
              );
            } else {
              moveResult = this.playerController.syncCoupledDisplacement(dt, 0, 0);
            }
          }
          this._syncPlayerAnchorToCameraRig();
        } else {
          if (this.rubbleController?.isCarrying?.()) {
            input.sprint = false;
            this._playerUpdateOptionsScratch.extraSpeedScale =
              this.rubbleController.getMovementSpeedScale?.() ??
              RUBBLE_HANDLING_CONSTANTS.carrySpeedMultiplier;
          } else {
            this._playerUpdateOptionsScratch.extraSpeedScale = 1;
          }
          this.playerController?.setMovementLocked?.(movementLocked);
          this._playerUpdateOptionsScratch.movementLocked = movementLocked;
          this.playerController?.setIgnorePropColliders?.(false);
          moveResult = this.playerController.update(
            dt,
            input,
            basis,
            this._playerUpdateOptionsScratch
          );
          this._syncPlayerAnchorToCameraRig();
        }
      }
    }

    this._refreshNearbyHidingSpot(moveResult?.position || null);

    // 3. Synchronize embodied presentation, hazard clearance, damage shake, & camera rig
    const flags = this._applyPresentationAndWeaponSync(
      dt,
      moveResult,
      this._skipFlashlightSyncOpt
    );
    if (
      !spawnActive &&
      !extractionActive &&
      !this._hazardInteraction?.active &&
      !this._arrivalInteraction?.active
    ) {
      if (this.cameraShakeIntensity > 0) {
        this.cameraShakeIntensity = Math.max(
          0,
          this.cameraShakeIntensity - dt * 1.4
        );
        if (
          !this._renderConfig.reducedMotion &&
          this.cameraRig &&
          !this.cameraRig.isDisposed
        ) {
          const amp = this.cameraShakeIntensity;
          this.cameraRig.setShakePitch?.(
            Math.sin(this._elapsedSec * 42) * amp * 0.045
          );
          this.cameraRig.setShakeRoll?.(
            Math.cos(this._elapsedSec * 37) * amp * 0.035
          );
        }
        this._hadDamageShake = true;
      } else if (this._hadDamageShake) {
        this.cameraRig?.setShakePitch?.(0);
        this.cameraRig?.setShakeRoll?.(0);
        this._hadDamageShake = false;
      }
    }
    this.cameraRig.update(dt);
    // Sync flashlight rig exactly once per frame after final camera/player transforms.
    // Shadow-cache update executes once in _renderFrame() immediately before rendering.
    this._syncFlashlightRig(flags);

    // 4. Update FOV for ADS zoom without mutating base FOV
    this._syncCameraFov(false, flags);
    if (fScratch) {
      fScratch.playerAndPhysicsMs = safePerfNow() - playerSectionStartMs;
    }

    // 5. Step horror director, environment, Spirit Lantern lighting, flare projectiles, enemy AI & swept collectibles
    const mazeSectionStartMs = fScratch ? safePerfNow() : 0;
    const sequenceProtected = this.isSequenceProtected();
    let horrorLightScale = 1;
    let lightsUnderHorror = false;
    if (
      this.horrorDirector &&
      !this.horrorDirector.isDisposed &&
      !this._isGameOver &&
      !this._hasWon
    ) {
      this._syncHorrorEnvironmentAdapter();
      this.horrorDirector.setLightEffectsSuppressed(
        Boolean(extractionAltitudeY > 2.2 || this._devBrightnessOverride)
      );
      const horrorMaze = this.mazeSceneData?.maze ?? null;
      const horrorPlayerPos =
        moveResult?.position ||
        this.playerController?.getPosition?.(this._currPlayerPosScratch) ||
        null;
      const horrorPlayerCell =
        horrorPlayerPos && horrorMaze
          ? worldToGrid(
              horrorPlayerPos.x,
              horrorPlayerPos.z,
              horrorMaze,
              this._currCellScratch
            )
          : null;
      const horrorForward = this.cameraRig
        ? this.cameraRig.getCameraForwardVector(this._horrorForwardScratch)
        : this._horrorForwardScratch;

      const hCtx = this._horrorContextScratch;
      hCtx.playerWorldPos = horrorPlayerPos;
      hCtx.playerForward = horrorForward;
      hCtx.playerGridCell = horrorPlayerCell;
      hCtx.suppressAutoEvents = sequenceProtected;
      hCtx.health = this._gameplayState.health;
      hCtx.maxHealth = this._gameplayState.maxHealth;
      hCtx.elapsedTime = this._elapsedSec;
      hCtx.enemies = this.enemyManager?.getEnemies?.() || null;

      this.horrorDirector.update(dt, hCtx);

      if (extractionAltitudeY <= 2.2) {
        horrorLightScale = this.horrorDirector.getActiveLightScale();
        lightsUnderHorror = this.horrorDirector.isLightsModified();
      }
    }

    const spiritLanternActive =
      (this._gameplayState.activeEffects?.spiritLanternRemainingMs || 0) > 0 &&
      extractionAltitudeY <= 2.2;
    const mazeUpdateOpts = this._mazeUpdateOptionsScratch;
    mazeUpdateOpts.paused = false;
    mazeUpdateOpts.reducedMotion = this._renderConfig.reducedMotion;
    mazeUpdateOpts.highContrast = this._renderConfig.highContrast;
    mazeUpdateOpts.qualityPreset =
      this._appliedPresetId || this._renderConfig.presetId;
    mazeUpdateOpts.playerPosition = moveResult?.position || null;
    mazeUpdateOpts.cameraPosition = this.camera.position;
    mazeUpdateOpts.spiritLanternActive = spiritLanternActive;
    mazeUpdateOpts.flashlightActive = Boolean(this._isFlashlightLit());
    mazeUpdateOpts.lightScale = horrorLightScale;
    mazeUpdateOpts.lightsUnderHorror = lightsUnderHorror;
    mazeUpdateOpts.collectiblesSteppedExternally = true;
    mazeUpdateOpts.hidingSpotsSteppedExternally = true;
    mazeUpdateOpts.suppressOutages = Boolean(
      spawnActive || extractionActive || this._levelTransitionState.active
    );
    this.mazeController.update(dt, this._elapsedSec, mazeUpdateOpts);
    if (fScratch) {
      fScratch.mazeControllerMs = safePerfNow() - mazeSectionStartMs;
    }

    const hazardSectionStartMs = fScratch ? safePerfNow() : 0;
    const hazardManager = this.hazardManager;
    const enemyManager = this.enemyManager;
    const mazeForAudio = this.mazeSceneData?.maze ?? null;
    const playerWorldPosForAudio =
      moveResult?.position ||
      this.playerController?.getPosition?.(this._currPlayerPosScratch) ||
      null;

    if (
      hazardManager &&
      !hazardManager.isDisposed &&
      !this._isGameOver &&
      !this._hasWon &&
      !sequenceProtected
    ) {
      const hCtx = this._hazardPlayerContextScratch;
      const hGridCell =
        playerWorldPosForAudio && mazeForAudio
          ? worldToGrid(
              playerWorldPosForAudio.x,
              playerWorldPosForAudio.z,
              mazeForAudio,
              this._currCellScratch
            )
          : null;
      const invDt = dt > 1e-4 ? 1 / dt : 0;
      if (playerWorldPosForAudio && invDt > 0) {
        this._hazardVelocityScratch.x =
          (playerWorldPosForAudio.x - this._prevPlayerPosScratch.x) * invDt;
        this._hazardVelocityScratch.z =
          (playerWorldPosForAudio.z - this._prevPlayerPosScratch.z) * invDt;
      } else {
        this._hazardVelocityScratch.x = 0;
        this._hazardVelocityScratch.z = 0;
      }
      if (this.playerController?.getMoveDirection) {
        this.playerController.getMoveDirection(this._hazardMoveDirScratch);
      } else {
        this._hazardMoveDirScratch.x = 0;
        this._hazardMoveDirScratch.z = 0;
      }
      hCtx.playerWorldPos = playerWorldPosForAudio;
      hCtx.prevPlayerPos = this._prevPlayerPosScratch;
      hCtx.playerVelocity = this._hazardVelocityScratch;
      hCtx.playerMoveDir = this._hazardMoveDirScratch;
      hCtx.playerGridCell = hGridCell;
      hCtx.playerRadius = this.playerController?.config?.radius ?? PLAYER_RADIUS;

      const hazardResult = hazardManager.update(dt, hCtx);
      if (hazardResult?.collidersDirty) {
        this._syncHazardColliders({ allowPushOut: true });
      }
      if (
        Array.isArray(hazardResult?.triggeredHazards) &&
        hazardResult.triggeredHazards.length > 0
      ) {
        for (let i = 0; i < hazardResult.triggeredHazards.length; i += 1) {
          const trigHaz = hazardResult.triggeredHazards[i];
          const soundPos =
            trigHaz?.dangerWorldPos ||
            trigHaz?.getPosition?.() ||
            playerWorldPosForAudio;
          const soundRange = Number(trigHaz?.config?.activationSoundRange) || 11.5;
          this.emitSound(soundPos, soundRange, 0.55, {
            hazardId: trigHaz?.id || null,
            hazardType: trigHaz?.type || null,
            row: Number.isInteger(trigHaz?.row) ? trigHaz.row : null,
            col: Number.isInteger(trigHaz?.col) ? trigHaz.col : null,
          });
        }
      }
      if (hazardResult?.movementEffects) {
        this.playerController?.applyHazardSlowdown?.(
          hazardResult.movementEffects.speedMultiplier,
          hazardResult.movementEffects.duration
        );
      }
      if (
        Array.isArray(hazardResult?.hazardHits) &&
        hazardResult.hazardHits.length > 0
      ) {
        for (let i = 0; i < hazardResult.hazardHits.length; i += 1) {
          const hit = hazardResult.hazardHits[i];
          this.applyDamage(hit.damage, {
            damageSource: 'hazard',
            hazardId: hit.hazardId ?? null,
            hazardType: hit.type ?? hit.hazardType ?? null,
            type: hit.type ?? hit.hazardType ?? null,
            row: Number.isInteger(hit.row) ? hit.row : null,
            col: Number.isInteger(hit.col) ? hit.col : null,
          });
        }
      }
    } else if (
      hazardManager &&
      !hazardManager.isDisposed &&
      !this._isGameOver &&
      !this._hasWon &&
      sequenceProtected
    ) {
      hazardManager.update(dt, null);
      this._syncHazardColliders({ allowPushOut: false });
    }

    if (
      hazardManager &&
      !hazardManager.isDisposed &&
      !this._isGameOver &&
      !this._hasWon &&
      !sequenceProtected &&
      !this.isLevelTransitionActive()
    ) {
      this._syncHazardEngineState();
      const preCtrlX = this._playerWorldPos.x;
      const preCtrlZ = this._playerWorldPos.z;
      const preCtrlYaw = this.playerController?.yaw ?? 0;

      this.rubbleController?.update?.(dt);
      this.furnitureController?.update?.(dt);
      this.pipesController?.update?.(dt);
      this.steamRepairController?.update?.(dt);
      this.electricalWiringController?.update?.(dt);
      this.floorGrateController?.update?.(dt);
      this.wallCollapseController?.update?.(dt);
      this.waterTankController?.update?.(dt);
      this.suspendedMachineryController?.update?.(dt);
      this.ventilationDuctController?.update?.(dt);

      const grateActiveNow = Boolean(this.floorGrateController?.isActive?.());
      const wcActiveNow = Boolean(this.wallCollapseController?.isActive?.());
      const wtActiveNow = Boolean(this.waterTankController?.isActive?.());
      const smActiveNow = Boolean(this.suspendedMachineryController?.isActive?.());
      const ductActiveNow = Boolean(this.ventilationDuctController?.isActive?.());
      const anyP06EyeSync =
        grateActiveNow ||
        this._wasFloorGrateActiveForEye ||
        wcActiveNow ||
        this._wasWallCollapseActiveForEye ||
        wtActiveNow ||
        this._wasWaterTankActiveForEye ||
        smActiveNow ||
        this._wasSuspendedMachineryActiveForEye ||
        ductActiveNow ||
        this._wasVentilationDuctActiveForEye;
      this._wasFloorGrateActiveForEye = grateActiveNow;
      this._wasWallCollapseActiveForEye = wcActiveNow;
      this._wasWaterTankActiveForEye = wtActiveNow;
      this._wasSuspendedMachineryActiveForEye = smActiveNow;
      this._wasVentilationDuctActiveForEye = ductActiveNow;

      this._reconcileHazardPlayerTransform(preCtrlX, preCtrlZ, preCtrlYaw, {
        syncCameraRig: true,
      });
      if (anyP06EyeSync) {
        this._syncPlayerAnchorToCameraRig();
      }

      const rubbleNeedsHandSync = Boolean(
        this.rubbleController?.activePiece?.mesh ||
          this.rubbleController?.isCarrying?.()
      );
      const pipesNeedsHandSync = Boolean(
        this.pipesController?._activeHazard ||
          this.pipesController?.isCarrying?.() ||
          this.pipesController?.isHandling?.()
      );
      if (this.mazeController?.playerGroup && (rubbleNeedsHandSync || pipesNeedsHandSync)) {
        this.mazeController.playerGroup.updateMatrixWorld(true);
      }
      if (rubbleNeedsHandSync) {
        this.rubbleController.syncCarriedMeshToHands();
      }
      if (pipesNeedsHandSync) {
        this.pipesController.syncCarriedMeshToHands();
      }

      if (!this.isHidingBlockingHazardInteraction() && !this.isAnyHazardInteractionActive()) {
        const ctx = this._hazardInteractContextScratch;
        ctx.playerWorldPos = this._playerWorldPos;
        ctx.playerGridCell = this.getPlayerGridCell();
        ctx.maze = this._currentMaze;
        ctx.propColliders = this._propCollisionIndex;
        ctx.engine = this;
        ctx.ndc = null;
        hazardManager.findNearestInteractable(
          ctx.playerWorldPos,
          ctx.playerGridCell,
          ctx
        );
      } else {
        hazardManager.nearbyInteractable = null;
      }
    }
    if (fScratch) {
      fScratch.hazardControllerMs = safePerfNow() - hazardSectionStartMs;
    }

    const enemySectionStartMs = fScratch ? safePerfNow() : 0;
    let enemyResult = null;
    if (
      enemyManager &&
      !enemyManager.isDisposed &&
      !this._isGameOver &&
      !this._hasWon &&
      !sequenceProtected
    ) {
      const maze = mazeForAudio;
      const playerWorldPos = playerWorldPosForAudio;
      const playerGridCell =
        playerWorldPos && maze
          ? worldToGrid(
              playerWorldPos.x,
              playerWorldPos.z,
              maze,
              this._currCellScratch
            )
          : null;
      const hidingPerception = this.hidingSpotManager
        ? this.hidingSpotManager.getEnemyPerceptionContext(
            Boolean(this._isFlashlightLit())
          )
        : null;

      const playerCtx = this._enemyPlayerContextScratch;
      playerCtx.playerWorldPos = playerWorldPos;
      playerCtx.playerGridCell = playerGridCell;
      playerCtx.playerMotion = this._animatorMotionScratch;
      playerCtx.playerHidden = Boolean(
        !hidingPerception?.active && this._hidingCoordinator?.isConcealed?.()
      );
      playerCtx.hidingSpot = hidingPerception;
      playerCtx.activeEffects = this._gameplayState?.activeEffects || null;
      playerCtx.soundEvent = this._soundEvent;

      const runtimeOpts = this._enemyRuntimeOptsScratch;
      runtimeOpts.paused = false;
      runtimeOpts.particlesEnabled = Boolean(
        this._renderConfig.environment?.particlesEnabled
      );
      runtimeOpts.reducedMotion = Boolean(this._renderConfig.reducedMotion);
      runtimeOpts.highContrast = Boolean(this._renderConfig.highContrast);

      enemyResult = enemyManager.update(dt, playerCtx, runtimeOpts);
      const compromisedSpots = enemyResult?.compromisedSpots;
      if (
        Array.isArray(compromisedSpots) &&
        compromisedSpots.length > 0 &&
        !hidingPerception?.compromised
      ) {
        for (let i = 0; i < compromisedSpots.length; i += 1) {
          this.hidingSpotManager?.markSpotCompromised?.(compromisedSpots[i], {
            spottedEntering: false,
          });
        }
      }
      const attackHits = enemyResult?.attackHits;
      if (Array.isArray(attackHits) && attackHits.length > 0) {
        for (let i = 0; i < attackHits.length; i += 1) {
          const hit = attackHits[i];
          if (!hit) continue;
          if (
            (hit.enemyType === ENEMY_TYPES.PHANTOM ||
              hit.enemyType === 'phantom' ||
              hit.enemyType === ENEMY_TYPES.REVENANT ||
              hit.enemyType === 'revenant' ||
              hit.enemyType === ENEMY_TYPES.WRAITH ||
              hit.enemyType === 'wraith') &&
            this._hidingCoordinator?.isEntering?.()
          ) {
            this._abortAnyEnteringHidingController(
              hit.enemyType === ENEMY_TYPES.PHANTOM ||
                hit.enemyType === 'phantom'
                ? 'phantom_attack_mid_entry'
                : hit.enemyType === ENEMY_TYPES.WRAITH ||
                    hit.enemyType === 'wraith'
                  ? 'wraith_attack_mid_entry'
                  : 'revenant_attack_mid_entry'
            );
          }
          this.applyDamage(hit.damage, {
            enemyId: hit.enemyId ?? null,
            enemyType: hit.enemyType ?? null,
          });
        }
      }

      const recovered = enemyResult?.recoveredEnemies;
      if (Array.isArray(recovered) && recovered.length > 0) {
        for (let i = 0; i < recovered.length; i += 1) {
          const rec = recovered[i];
          if (!rec) continue;
          const rawType = rec.enemyType ?? rec.type;
          this._emitWeaponFeedback(FLARE_FEEDBACK_TYPES.ENEMY_AWAKENED, {
            eventId: `wake-${this._mazeGenerationToken}-${++this._incapacitationEventSeq}`,
            enemyId: rec.enemyId ?? rec.id ?? null,
            enemyType: normalizeFlareEnemyType(rawType) || rawType || 'wraith',
          });
        }
      }

      this._syncIncapacitatedEnemiesToHud(false);
      this._enforceMidEntryRevenantThreatCancellation();
    }

    const needsEnemyAudioFrame = Boolean(
      this._onEnemyAudioFrame &&
        !this._paused &&
        !this._isGameOver &&
        !this._hasWon &&
        !sequenceProtected
    );
    const needsHazardAudioFrame = Boolean(
      this._onHazardAudioFrame &&
        !this._paused &&
        !this._isGameOver &&
        !this._hasWon &&
        !this._isSwappingMaze &&
        !this.isLevelTransitionActive()
    );
    const audioNowMs =
      needsEnemyAudioFrame || needsHazardAudioFrame ? nowMilliseconds() : 0;

    if (needsEnemyAudioFrame) {
      const frame = this._enemyAudioFrameScratch;
      const lPos = frame.listenerPos;
      if (playerWorldPosForAudio) {
        lPos.x = playerWorldPosForAudio.x || 0;
        lPos.y = playerWorldPosForAudio.y || 0;
        lPos.z = playerWorldPosForAudio.z || 0;
      }
      frame.dt = dt;
      frame.nowMs = audioNowMs;
      frame.maze = mazeForAudio;
      frame.enemies =
        enemyManager && !enemyManager.isDisposed
          ? enemyManager.getEnemies?.() || null
          : null;
      frame.attackHits = enemyResult?.attackHits || null;
      frame.recoveredEnemies = enemyResult?.recoveredEnemies || null;
      frame.horrorTensionLevel = this.horrorDirector?._tensionLevel ?? 0;
      frame.stamina = this.playerController?.stamina ?? 100;
      frame.maxStamina = this.playerController?.maxStamina ?? 100;
      frame.isExhausted = Boolean(this.playerController?.isExhausted);
      frame.playerMoved = Boolean(this._animatorMotionScratch?.moved);
      frame.isSprinting = Boolean(this._animatorMotionScratch?.isSprinting);
      try {
        this._onEnemyAudioFrame(frame);
      } catch {
        // Isolate enemy audio frame consumer errors from simulation loop.
      }
    }

    if (needsHazardAudioFrame) {
      const hazList = this._hazardAudioListScratch;
      const hasLiveManager = Boolean(
        hazardManager && !hazardManager.isDisposed && hazardManager.hazards
      );
      const nextManagerRef = hasLiveManager ? hazardManager : null;
      const nextVersion = hasLiveManager
        ? typeof hazardManager.getHazardsVersion === 'function'
          ? hazardManager.getHazardsVersion()
          : -1
        : 0;
      if (
        nextManagerRef !== this._hazardAudioListManagerRef ||
        nextVersion !== this._hazardAudioListVersion ||
        (hasLiveManager && nextVersion === -1)
      ) {
        hazList.length = 0;
        if (hasLiveManager) {
          for (const h of hazardManager.hazards.values()) {
            if (h && !h.isDisposed) {
              hazList.push(h);
            }
          }
        }
        this._hazardAudioListManagerRef = nextManagerRef;
        this._hazardAudioListVersion = nextVersion;
      }

      const hasHazardsNow = hazList.length > 0;
      if (hasHazardsNow || this._hazardAudioHadHazards) {
        this._hazardAudioHadHazards = hasHazardsNow;
        const hFrame = this._hazardAudioFrameScratch;
        const hlPos = hFrame.listenerPos;
        if (playerWorldPosForAudio) {
          hlPos.x = playerWorldPosForAudio.x || 0;
          hlPos.y = playerWorldPosForAudio.y || 0;
          hlPos.z = playerWorldPosForAudio.z || 0;
        }
        hFrame.dt = dt;
        hFrame.nowMs = audioNowMs;
        hFrame.maze = mazeForAudio;
        hFrame.hazards = hazList;
        hFrame.isSpawnSequenceActive = Boolean(sequenceProtected);
        hFrame.reducedMotion = Boolean(this._renderConfig?.reducedMotion);
        try {
          this._onHazardAudioFrame(hFrame);
        } catch {
          // Isolate hazard audio frame consumer errors from simulation loop.
        }
      }
    }

    if (extractionAltitudeY > 0 || this._shaftDarknessApplied) {
      this._syncExtractionShaftDarkness(
        extractionDepartProgress,
        extractionAltitudeY
      );
    }

    this._evaluateCollectiblesAndExit(dt, moveResult);
    if (fScratch) {
      fScratch.enemyManagerMs = safePerfNow() - enemySectionStartMs;
    }

    // 6. Publish throttled HUD, special camera state, and ~18 Hz minimap telemetry
    const publishSectionStartMs = fScratch ? safePerfNow() : 0;
    this._publishStaminaHud(false);
    this._publishFlashlightHud(false);
    this._publishWeaponHud(false);
    this._publishSpecialCameraState(false);
    this._publishMinimapFrame(false);
    if (fScratch) {
      fScratch.minimapHudPublishMs = safePerfNow() - publishSectionStartMs;
    }

    // 7. Emit extraction victory/advance completion once after frame telemetry
    if (extractionCompletedNow && !this._extractionCompleteEmitted) {
      this._extractionCompleteEmitted = true;
      if (this._onExtractionComplete) {
        try {
          this._onExtractionComplete(completedExtState);
        } catch {
          // Isolate listener errors from simulation loop.
        }
      } else if (this._onExitReached) {
        const mazeExit = this.mazeSceneData?.maze?.exit;
        const exitCell = this._pendingExtractionCell ||
          (mazeExit ? { row: mazeExit.row, col: mazeExit.col } : null);
        this._pendingExtractionCell = null;
        if (exitCell) {
          try {
            this._onExitReached(exitCell);
          } catch {
            // Isolate listener errors.
          }
        }
      }
    }
  }

  _renderFrame(renderOptions = null) {
    if (this.isDisposed || !this.renderer || !this.scene || !this.camera) {
      return;
    }
    const perf = this._perfDiagnostics;
    const perfEnabled = Boolean(perf && perf.enabled);
    const renderStartMs = perfEnabled ? safePerfNow() : 0;

    const syncedMetrics = this.rendererAdapter?.syncSurfaceIfChanged?.();
    if (
      syncedMetrics &&
      Number.isFinite(syncedMetrics.aspect) &&
      syncedMetrics.aspect > 0 &&
      Math.abs(syncedMetrics.aspect - this._aspect) > 1e-4
    ) {
      this._aspect = syncedMetrics.aspect;
      this.camera.aspect = this._aspect;
      this._syncCameraFov(true);
    }
    this._updateFlashlightShadowCache(
      renderOptions?.skipShadowMatrixUpdate
        ? this._skipShadowMatrixUpdateOpt
        : null
    );
    if (typeof this.rendererAdapter?.renderScene === 'function') {
      this.rendererAdapter.renderScene(
        this.scene,
        this.camera,
        syncedMetrics ? this._renderSceneSkipSyncOpt : undefined
      );
    } else {
      this.renderer.render(this.scene, this.camera);
    }
    this.rendererAdapter?.presentFrame?.();

    if (perfEnabled) {
      const renderEndMs = safePerfNow();
      const adapterTimings = this.rendererAdapter?.getLastRenderTimings?.();
      const activeScratch = this._activeFrameTimingScratch;
      if (activeScratch) {
        activeScratch.renderTotalMs = Math.max(0, renderEndMs - renderStartMs);
        if (adapterTimings) {
          activeScratch.sceneRenderMs = adapterTimings.sceneRenderMs;
          activeScratch.presentPassMs = adapterTimings.presentPassMs;
          activeScratch.presentFrameMs = adapterTimings.presentFrameMs;
        }
      }
      perf.recordRendererStats(this.rendererAdapter?.getDiagnosticsSnapshot?.());
      if (this._perfAwaitingFirstValidFrame) {
        this._perfAwaitingFirstValidFrame = false;
        perf.markInitStageSpan(
          'firstValidRenderedFrame',
          renderStartMs,
          renderEndMs,
          {
            token: this._perfInitToken,
            status: 'completed',
          }
        );
        perf.markInitStageSpan(
          'totalViewportInit',
          this._perfInitCycleStartMs,
          renderEndMs,
          {
            token: this._perfInitToken,
            status: 'completed',
          }
        );
      }
    }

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

  hasRenderedFirstFrame() {
    return Boolean(this._firstFrameReported);
  }

  renderSingleFrame() {
    if (this.isDisposed || !this._initialized) return false;
    try {
      this._renderFrame();
      return true;
    } catch (error) {
      this.pause();
      if (!this.isDisposed && this._onError) {
        this._onError(error instanceof Error ? error : new Error(String(error)));
      }
      return false;
    }
  }

  start() {
    if (this.isDisposed || !this._initialized) return false;
    this._paused = false;
    this._perfDiagnostics?.resetFrameIntervalBaseline?.();
    this._publishMinimapFrame(true);
    if (!this._firstFrameReported) {
      if (!this.renderSingleFrame()) {
        return false;
      }
    }
    if (!this._running && !this._paused && !this.isDisposed) {
      this._running = true;
      this._lastFrameTimeMs = null;
      this._scheduleNextFrame();
    }
    if (this.hasPendingVisualConfig() && !this._applyingVisualConfig) {
      this._beginPendingConfigFlush({ startLoopOnCommit: true });
    } else if (!this._applyingVisualConfig) {
      this._scheduleFlashlightShadowPrewarm(this._renderConfig);
    }
    return true;
  }

  pause() {
    if (this.isDisposed) return;
    this._perfDiagnostics?.resetFrameIntervalBaseline?.();
    this._clearLiveConfigDebounce();
    this._cancelInFlightFlashlightShadowPrewarm();
    // Cancel any in-flight async config preparation immediately while keeping
    // _pendingVisualConfig intact so the next resume() applies the latest preset.
    if (this._applyingVisualConfig) {
      this._configGeneration += 1;
      this._applyingVisualConfig = false;
    }
    if (this._paused && !this._running && this._rafId === null) {
      this.horrorDirector?.setPaused?.(true);
      return;
    }
    this._paused = true;
    this._running = false;
    this._lastFrameTimeMs = null;
    this.horrorDirector?.setPaused?.(true);
    this._rafId = cancelAnimationFrameHandle({ currentRafId: this._rafId });
    if (this._hidingCoordinator?.isTransitioning?.()) {
      this._hidingCoordinator.cancel({
        immediate: true,
        reason: 'pause',
        placeAtEntry: true,
      });
    }
    this._hidingDenialFeedback = null;
    this._soundEvent = null;
    this._soundTimer = 0;
    this.cameraShakeIntensity = 0;
    this._hadDamageShake = false;
    this._interruptP05Controllers('pause');
    if (this._hazardInteraction?.active) {
      this.clearHazardInteractionState();
    }
    this.playerController?.setIgnorePropColliders?.(false);
    this.setWeaponAiming(false);
    this.resetMovementInput();
    this._emitEnemyAudioEvent({ action: 'stop', immediate: true });
    this._emitHazardAudioEvent({ action: 'stop', immediate: true });
  }

  _isValidMazeSceneData(nextMazeSceneData) {
    return Boolean(
      !this.isDisposed &&
        this._initialized &&
        this.scene &&
        this.renderer &&
        nextMazeSceneData &&
        nextMazeSceneData.maze &&
        Array.isArray(nextMazeSceneData.maze.grid) &&
        nextMazeSceneData.maze.grid.length > 0
    );
  }

  _prepareMazeSwapConfig(options = {}) {
    return prepareMazeSwapConfig({
      renderConfig: this._renderConfig,
      renderConfigInput: this._renderConfigInput,
      isHighPresetCached: areMazeScenePresetTexturesCached('high'),
      flashlightActive: this._flashlightActive,
      battery: this._battery,
      isGameOver: Boolean(options?.isGameOver),
      hasWon: Boolean(options?.hasWon),
    });
  }

  _rollbackFailedMazeSwap(nextController, nextPlayerController) {
    try {
      nextPlayerController?.dispose?.();
    } catch {
      // Ignore rollback player disposal errors.
    }
    try {
      nextController?.dispose?.();
    } catch {
      // Ignore rollback scene disposal errors.
    }
    try {
      const rollbackConfig =
        this._appliedPresetId &&
        this._appliedPresetId !== this._renderConfig?.presetId
          ? resolveRenderConfig({
              ...this._renderConfigInput,
              qualityPreset: this._appliedPresetId,
            })
          : this._renderConfig;
      this.mazeController?.applyConfig?.(rollbackConfig, {
        renderer: this.renderer,
      });
    } catch {
      // Ignore fog/light restore errors during rollback.
    }
  }

  /**
   * Non-destructive persistent-session level/maze replacement (`setMaze`).
   * Reuses the existing GL context, Three.js renderer, scene, camera, cameraRig,
   * and shared texture pool ownership without unmounting GLView.
   */
  _createPendingMazeSwapPerfCollector() {
    if (!this._perfDiagnostics || !this._perfDiagnostics.enabled) {
      return null;
    }
    return {
      cycleStartedAtMs: safePerfNow(),
      slices: [],
      texturePreuploadStatus: 'skipped',
      texturePreuploadStartMs: null,
      texturePreuploadEndMs: null,
    };
  }

  setMaze(nextMazeSceneData, options = {}) {
    if (!this._isValidMazeSceneData(nextMazeSceneData)) {
      return false;
    }

    if (this._isSwappingMaze) {
      return false;
    }
    this._mazeSwapVersion += 1;
    this._isSwappingMaze = true;

    try {
      // Phase A: Build replacement maze scenery & player controller atomically
      // before cancelling sequences or disposing the active maze so a failed
      // build never corrupts the live session.
      const {
        targetConfig,
        stageHighOnSwap,
        builtConfig,
        deferSwapInactiveShadow,
      } = this._prepareMazeSwapConfig(options);
      const swapPerf = this._createPendingMazeSwapPerfCollector();
      const maze = nextMazeSceneData.maze;
      let nextController = null;
      let nextPlayerController = null;
      try {
        nextController = buildMazeScene(
          this.scene,
          builtConfig,
          nextMazeSceneData,
          {
            renderer: this.renderer,
            deferInactiveShadowCast: deferSwapInactiveShadow,
            onInitStageTiming: swapPerf
              ? (stageKey, startMs, endMs) =>
                  swapPerf.slices.push(stageKey, startMs, endMs)
              : undefined,
            onFurnitureCue: (cuePayload) => this._emitFurnitureCue(cuePayload),
            onHidingAudioEvent: (audioPayload) =>
              this._dispatchSpotManagerAudioEvent(audioPayload),
            onFlareImpact: (swept, slot) =>
              this._handleFlareProjectileImpact(swept, slot),
          }
        );
        if (!nextController) {
          throw new Error('buildMazeScene returned an invalid controller.');
        }
        nextPlayerController = new PlayerController({
          playerGroup: nextController.playerGroup || null,
          maze,
          sceneryState: nextController.elevatorSceneryGroup || null,
          propColliders: nextController.propColliders || null,
          rotationMode:
            builtConfig.cameraRig.thirdPersonMode ===
            THIRD_PERSON_CAMERA_MODES.FREE_LOOK
              ? PLAYER_ROTATION_MODES.FREE_LOOK
              : PLAYER_ROTATION_MODES.FOLLOW,
        });
      } catch {
        this._rollbackFailedMazeSwap(nextController, nextPlayerController);
        return false;
      }

      return this._commitMazeSwap(
        nextMazeSceneData,
        options,
        builtConfig,
        stageHighOnSwap,
        targetConfig,
        nextController,
        nextPlayerController,
        swapPerf
      );
    } finally {
      this._isSwappingMaze = false;
    }
  }

  /**
   * Cooperative asynchronous replacement (`setMazeAsync`) for gameplay-critical
   * rebuilds (restart, level advance, cloud-save restore, and post-init catch-up).
   *
   * Yields across procedural texture generation and subsystem construction via
   * `buildMazeSceneAsync`, invalidates older overlapping requests via
   * `_mazeSwapVersion`, preserves the live maze until commit, and disposes any
   * abandoned or failed candidate resources cleanly.
   *
   * Returns `{ ok: true, status: 'swapped' }`,
   * `{ ok: false, status: 'cancelled' }`, or
   * `{ ok: false, status: 'failed', error? }`.
   */
  async setMazeAsync(nextMazeSceneData, options = {}) {
    if (!this._isValidMazeSceneData(nextMazeSceneData)) {
      return { ok: false, status: 'failed' };
    }

    const swapVersion = ++this._mazeSwapVersion;
    const isSuperseded = () =>
      this.isDisposed ||
      !this._initialized ||
      this._mazeSwapVersion !== swapVersion ||
      (typeof options?.shouldCancel === 'function' &&
        Boolean(options.shouldCancel()));

    if (isSuperseded()) {
      return { ok: false, status: 'cancelled' };
    }

    const {
      targetConfig,
      stageHighOnSwap,
      builtConfig,
      deferSwapInactiveShadow,
    } = this._prepareMazeSwapConfig(options);
    const swapPerf = this._createPendingMazeSwapPerfCollector();
    const maze = nextMazeSceneData.maze;
    let nextController = null;
    let nextPlayerController = null;

    try {
      nextController = await buildMazeSceneAsync(
        this.scene,
        builtConfig,
        nextMazeSceneData,
        {
          renderer: this.renderer,
          deferInactiveShadowCast: deferSwapInactiveShadow,
          onInitStageTiming: swapPerf
            ? (stageKey, startMs, endMs) =>
                swapPerf.slices.push(stageKey, startMs, endMs)
            : undefined,
          onFurnitureCue: (cuePayload) => this._emitFurnitureCue(cuePayload),
          onHidingAudioEvent: (audioPayload) =>
            this._dispatchSpotManagerAudioEvent(audioPayload),
          onFlareImpact: (swept, slot) =>
            this._handleFlareProjectileImpact(swept, slot),
          shouldCancel: isSuperseded,
        }
      );

      if (isSuperseded()) {
        if (nextController) {
          this._rollbackFailedMazeSwap(nextController, null);
        }
        return { ok: false, status: 'cancelled' };
      }

      if (!nextController) {
        return { ok: false, status: 'failed' };
      }

      if (typeof this._preuploadTexturesInSlicesAsync === 'function') {
        const presetTextures =
          typeof nextController.collectPresetTextures === 'function'
            ? nextController.collectPresetTextures(builtConfig.presetId)
            : null;
        if (swapPerf) {
          swapPerf.texturePreuploadStartMs = safePerfNow();
        }
        const uploadResult = await this._preuploadTexturesInSlicesAsync(
          presetTextures,
          {
            shouldCancel: isSuperseded,
            sliceMs: 6,
          }
        );
        if (swapPerf) {
          swapPerf.texturePreuploadEndMs = safePerfNow();
          swapPerf.texturePreuploadStatus = uploadResult?.uploadedAny
            ? 'completed'
            : 'skipped';
        }
        if (!uploadResult?.completed || isSuperseded()) {
          this._rollbackFailedMazeSwap(nextController, null);
          return { ok: false, status: 'cancelled' };
        }
        if (uploadResult.uploadedAny) {
          await yieldToEventLoop();
          if (isSuperseded()) {
            this._rollbackFailedMazeSwap(nextController, null);
            return { ok: false, status: 'cancelled' };
          }
        }
      }

      nextPlayerController = new PlayerController({
        playerGroup: nextController.playerGroup || null,
        maze,
        sceneryState: nextController.elevatorSceneryGroup || null,
        propColliders: nextController.propColliders || null,
        rotationMode:
          builtConfig.cameraRig.thirdPersonMode ===
          THIRD_PERSON_CAMERA_MODES.FREE_LOOK
            ? PLAYER_ROTATION_MODES.FREE_LOOK
            : PLAYER_ROTATION_MODES.FOLLOW,
      });
    } catch (error) {
      this._rollbackFailedMazeSwap(nextController, nextPlayerController);
      if (isSuperseded()) {
        return { ok: false, status: 'cancelled' };
      }
      return { ok: false, status: 'failed', error };
    }

    if (isSuperseded() || this._isSwappingMaze) {
      this._rollbackFailedMazeSwap(nextController, nextPlayerController);
      return { ok: false, status: 'cancelled' };
    }

    this._isSwappingMaze = true;
    try {
      const committed = this._commitMazeSwap(
        nextMazeSceneData,
        options,
        builtConfig,
        stageHighOnSwap,
        targetConfig,
        nextController,
        nextPlayerController,
        swapPerf
      );
      return committed
        ? { ok: true, status: 'swapped' }
        : { ok: false, status: 'failed' };
    } finally {
      this._isSwappingMaze = false;
    }
  }

  _commitMazeSwap(
    nextMazeSceneData,
    options,
    builtConfig,
    stageHighOnSwap,
    targetConfig,
    nextController,
    nextPlayerController,
    swapPerf = null
  ) {
    const perf = this._perfDiagnostics;
    let swapPerfToken = this._perfInitToken;
    if (perf?.enabled) {
      swapPerfToken = perf.beginInitCycle('maze_swap', {
        runId: options?.runId ?? this._activeSceneRunId,
        presetId: builtConfig.presetId,
        pixelRatioCap: builtConfig.pixelRatioCap,
      });
      this._perfInitToken = swapPerfToken;
      this._perfInitCycleStartMs = Number.isFinite(swapPerf?.cycleStartedAtMs)
        ? swapPerf.cycleStartedAtMs
        : safePerfNow();
      this._perfAwaitingFirstValidFrame = true;
      perf.markInitStageSpan('glMountToContext', null, null, {
        token: swapPerfToken,
        status: 'skipped',
        detail: 'persistent gl session',
      });
      perf.markInitStageSpan('rendererAndTargetInit', null, null, {
        token: swapPerfToken,
        status: 'skipped',
        detail: 'persistent gl session',
      });
      if (swapPerf && Array.isArray(swapPerf.slices)) {
        for (let i = 0; i < swapPerf.slices.length; i += 3) {
          this._recordBuildMazeInitStageTiming(
            swapPerf.slices[i],
            swapPerf.slices[i + 1],
            swapPerf.slices[i + 2],
            swapPerfToken
          );
        }
      }
      if (
        Number.isFinite(swapPerf?.texturePreuploadStartMs) &&
        Number.isFinite(swapPerf?.texturePreuploadEndMs)
      ) {
        perf.markInitStageSpan(
          'texturePreupload',
          swapPerf.texturePreuploadStartMs,
          swapPerf.texturePreuploadEndMs,
          {
            token: swapPerfToken,
            status: swapPerf.texturePreuploadStatus || 'skipped',
          }
        );
      } else {
        perf.markInitStageSpan('texturePreupload', null, null, {
          token: swapPerfToken,
          status: 'skipped',
          detail: 'sync maze swap',
        });
      }
      perf.beginInitStage('sceneAndControllerSetup', swapPerfToken);
    }
    const maze = nextMazeSceneData.maze;
    // Phase B: Candidate build succeeded; cleanly tear down the old maze
    // inside the persistent GL/renderer/scene/cameraRig session.
    this._clearLiveConfigDebounce();
      if (this._applyingVisualConfig || this._stagedHighPending) {
        this._configGeneration += 1;
        this._applyingVisualConfig = false;
        this._stagedHighPending = false;
      }

      if (this.isSpawnSequenceActive() || this.isExtractionSequenceActive()) {
        this._emitElevatorAudioEvent({
          action: 'stop',
          immediate: true,
          reason: 'setMaze',
        });
      }
      this.cancelSpawnSequence({ silent: true });
      this.cancelExtractionSequence({ silent: true });
      this._restoreBaselineShaftLighting();

      this._hidingCoordinator?.reset?.();
      this._nearbyHidingSpot = null;
      this._hidingDenialFeedback = null;
      this._hidingInteraction = null;
      this._resetHidingExposureState();
      this._hazardInteraction = null;
      this._arrivalInteraction = null;
      this._stealthState = null;
      this._queuedCameraMode = null;
      this._fpHazardClearance.eyeOffsetY = 0;
      this._fpHazardClearance.rearCompZ = 0;
      this._cameraVisibilityHandoff.active = false;
      this._cameraVisibilityHandoff.direction = null;
      this._cameraVisibilityHandoff.postElapsed = 0;

      this.setWeaponAiming(false);
      if (this._isReloading) {
        this._isReloading = false;
        this._reloadElapsed = 0;
        this._reloadCommitted = false;
        if (this._weaponState === WEAPON_STATES.RELOADING) {
          this._weaponState =
            this._equippedSlot === WEAPON_SLOTS.FLARE_GUN
              ? WEAPON_STATES.READY
              : WEAPON_STATES.EMPTY_HANDS;
        }
      }
      this.resetMovementInput();

      this._pendingItemPickups.clear();
      this._pendingKeycardPickups.clear();
      this._lastRejectedNotifyById.clear();
      this._rejectedProximityById.clear();
      this._handledEchoPulseIds.clear();
      this._soundEvent = null;
      this._soundTimer = 0;
      this.damageImmunityTimer = 0;
      this.damageFeedbackTimer = 0;
      this.cameraShakeIntensity = 0;
      this._hadDamageShake = false;
      this._externalEnemyManager = null;
      this._pendingRestoredIncapacitatedEnemies = null;
      this._lastIncapacitatedSyncKey = '';
      this._emitEnemyAudioEvent({ action: 'reset' });
      this._emitHazardAudioEvent({ action: 'reset' });
      this._mazeGenerationToken += 1;
      this._inLockedExitZone = false;
      this._lastLockedExitAttemptMs = 0;
      this._hasCompletedExtractionThisRun = false;
      this._extractionCompleteEmitted = false;
      this._pendingExtractionCell = null;
      this._lastEmittedSpawnSeqKey = null;
      this._lastEmittedExtractionSeqKey = null;
      this._isGameOver = Boolean(options?.isGameOver);
      this._hasWon = Boolean(options?.hasWon);
      if (this._devBrightnessOverride || this._savedLightingState) {
        this._devBrightnessOverride = false;
        this._restoreDevBrightnessLighting({ clearSaved: true });
      }
      this.horrorDirector?.reset?.();
      this.horrorDirector?.setLightEffectsSuppressed?.(false);
      this._emitHorrorCallback(this._onHorrorEventCancel, {
        type: null,
        reason: 'reset',
      });

      if (typeof options?.skipSpawnSequence === 'boolean') {
        this._skipSpawnSequence = options.skipSpawnSequence;
      }
      if (typeof options?.skipExtractionSequence === 'boolean') {
        this._skipExtractionSequence = options.skipExtractionSequence;
      }

      const oldPlayerController = this.playerController;
      const oldMazeController = this.mazeController;

      if (this.camera) {
        const oldFpWeapon = oldMazeController?.fpWeaponRig;
        if (oldFpWeapon?.root && oldFpWeapon.root.parent === this.camera) {
          this.camera.remove(oldFpWeapon.root);
        }
        const oldSpot = oldMazeController?.spotlight;
        if (oldSpot && oldSpot.parent === this.camera) {
          this.camera.remove(oldSpot);
        }
        const oldTarget = oldMazeController?.spotlightTarget;
        if (oldTarget && oldTarget.parent === this.camera) {
          this.camera.remove(oldTarget);
        }
      }

      try {
        oldPlayerController?.setIgnorePropColliders?.(false);
        oldPlayerController?.dispose?.();
      } catch {
        // Ignore teardown errors during swap.
      }
      this.playerController = null;

      try {
        this._unregisterP05Controllers(oldMazeController?.hazardManager);
        this._resetP05Controllers();
        oldMazeController?.dispose?.();
      } catch {
        // Ignore teardown errors during swap.
      }
      this.mazeController = null;
      if (this._minimapFrameScratch) {
        this._minimapFrameScratch.maze = null;
        this._minimapFrameScratch.enemies = null;
        this._minimapFrameScratch.hazards = null;
        this._minimapFrameScratch.hazardManager = null;
      }

      if (this._hazardAudioListScratch) {
        this._hazardAudioListScratch.length = 0;
      }
      this._hazardAudioListManagerRef = null;
      this._hazardAudioListVersion = -1;
      this._hazardAudioHadHazards = false;
      this._lastAppliedPresentationRig = null;
      this._playerPresentationMode = null;
      this._lastAppliedSeparatedHead = null;
      this._flashlightParentMode = null;
      this._tpWeaponSocketVisible = null;
      this._fpWorldArmsHidden = false;

      this.mazeSceneData = nextMazeSceneData;
      this._syncSandboxMetadata(maze, options?.sandboxConfig);
      if (options?.runId !== undefined) {
        this._activeSceneRunId = options.runId;
      }
      this.mazeController = nextController;
      if (maze && nextController.propColliders && !maze.propColliders) {
        maze.propColliders = nextController.propColliders;
      }
      nextController.hidingSpotManager?.setEntryValidator?.((spot, opts) =>
        this._tryHandleHidingDenial(spot, {
          revenantOnly: Boolean(opts?.revenantOnly),
          midEntry: Boolean(opts?.midEntry),
        })
      );
      this.playerController = nextPlayerController;
      this._syncHazardEngineState();
      this._registerP05Controllers(nextController.hazardManager);
      this._syncHazardColliders({ allowPushOut: false });

      try {
        // Restore scene.fog & background after oldMazeController.dispose() cleared scene.fog.
        this.mazeController.applyConfig?.(builtConfig, {
          renderer: this.renderer,
        });

        const pose = nextController.cameraPose || null;
        const initialOrientation = nextController.playerOrientation || null;
        const startYaw = Number.isFinite(initialOrientation?.yaw)
          ? initialOrientation.yaw
          : this.playerController.yaw;
        this._fpBodyYaw = startYaw;
        this._fpBodyCatchupActive = false;

        if (this.cameraRig && !this.cameraRig.isDisposed) {
          this.cameraRig.setMaze(maze);
          this.cameraRig.clearHidingState?.();
          this.cameraRig.clearArrivalCameraPose?.();
          this.cameraRig.setShakePitch?.(0);
          this.cameraRig.setShakeRoll?.(0);
          const anchor =
            pose?.playerAnchor ||
            nextController.playerGroup?.position || { x: 0, y: 0, z: 0 };
          this.cameraRig.setPlayerAnchor(anchor.x, anchor.y, anchor.z, startYaw);
          if (pose?.position && pose?.lookAt) {
            this.cameraRig.setInitialOrbitFromPose(pose.position, pose.lookAt, {
              usePoseDistance: false,
              immediate: true,
            });
          } else {
            this.cameraRig.setLookDirection(startYaw, 0);
            this.cameraRig.snap();
          }
        }

        const fpWeaponRig = nextController.fpWeaponRig;
        if (fpWeaponRig && !fpWeaponRig.isDisposed && fpWeaponRig.root) {
          this.camera.add(fpWeaponRig.root);
          fpWeaponRig.setVisible(false);
        }

        const nextGp = options?.gameplayState;
        const snapshot = options?.persistenceSnapshot || null;
        const initialLocked = Boolean(
          maze.objectivesEnabled !== false &&
            Array.isArray(maze.keycards) &&
            maze.keycards.length > 0
        );
        this._gameplayState = {
          health: Number.isFinite(nextGp?.health)
            ? nextGp.health
            : this._gameplayState.health ?? 100,
          maxHealth: Number.isFinite(nextGp?.maxHealth)
            ? nextGp.maxHealth
            : this._gameplayState.maxHealth ?? 100,
          objectivesEnabled:
            typeof nextGp?.objectivesEnabled === 'boolean'
              ? nextGp.objectivesEnabled
              : maze?.objectivesEnabled !== false,
          isExitLocked:
            typeof nextGp?.isExitLocked === 'boolean'
              ? nextGp.isExitLocked
              : initialLocked,
          activeEffects: nextGp?.activeEffects ?? null,
        };

        if (!snapshot?.flashlight) {
          this._maxBattery = resolveMaxBattery(
            nextGp?.maxBattery ?? DEFAULT_MAX_BATTERY
          );
          this._battery = clampBattery(
            nextGp?.battery ?? this._maxBattery,
            this._maxBattery
          );
          this._flashlightActive =
            typeof nextGp?.flashlightActive === 'boolean'
              ? nextGp.flashlightActive && this._battery > 0
              : INITIAL_FLASHLIGHT_ACTIVE;
        }

        if (!snapshot?.weapon) {
          this._maxFlareAmmo =
            Number.isFinite(nextGp?.maxFlareAmmo) && nextGp.maxFlareAmmo > 0
              ? Math.max(0, Math.round(nextGp.maxFlareAmmo))
              : MAX_FLARE_AMMO;
          this._flareAmmo = Number.isFinite(nextGp?.flareAmmo)
            ? Math.max(
                0,
                Math.min(this._maxFlareAmmo, Math.round(nextGp.flareAmmo))
              )
            : Math.min(this._maxFlareAmmo, STARTING_FLARE_AMMO);
          this._chamberLoaded = normalizeFlareChamberLoaded(
            nextGp?.chamberLoaded,
            this._flareAmmo
          );
          this._equippedSlot = WEAPON_SLOTS.EMPTY_HANDS;
          this._weaponState = WEAPON_STATES.EMPTY_HANDS;
          this._isAiming = false;
          this._weaponAimWeight = 0;
          this._weaponRecoilWeight = 0;
          this._fireCooldownRemaining = 0;
          this._weaponTransitionElapsed = 0;
          this._weaponTransitionDuration = 0;
          this._isReloading = false;
          this._reloadElapsed = 0;
          this._reloadCommitted = false;
          if (nextController.fpWeaponRig) {
            nextController.fpWeaponRig.reset(this._chamberLoaded);
          }
          const tpFlareGun = nextController.playerGroup?.userData?.rig?.flareGun;
          if (tpFlareGun && !tpFlareGun.isDisposed) {
            tpFlareGun.resetReloadVisuals?.(this._chamberLoaded);
          }
        }

        this._lastPublishedFlashlight = null;
        this._lastPublishedWeapon = null;
        this._lastWeaponHudCheck = null;
        this._lastPublishedStamina = null;
        this._lastPublishedSpecialState = null;

        if (nextGp && typeof nextGp === 'object') {
          this.syncGameplayState(
            {
              ...this._gameplayState,
              items: nextGp.items !== undefined ? nextGp.items : maze.collectibles?.items || [],
              keycards:
                nextGp.keycards !== undefined
                  ? nextGp.keycards
                  : this._gameplayState.objectivesEnabled
                    ? maze.keycards || []
                    : [],
              echoPath: nextGp.echoPath || [],
              maze,
              restoredIncapacitatedEnemies: nextGp.restoredIncapacitatedEnemies,
              ...(snapshot?.weapon
                ? {}
                : {
                    flareAmmo: nextGp.flareAmmo,
                    maxFlareAmmo: nextGp.maxFlareAmmo,
                  }),
            },
            { spawnBursts: false, isReset: true }
          );
        } else {
          this.mazeController.syncCollectibleState?.({
            maze,
            items: maze.collectibles?.items || [],
            keycards: this._gameplayState.objectivesEnabled ? maze.keycards || [] : [],
            echoPath: [],
            isExitLocked: this._gameplayState.isExitLocked,
            spawnBursts: false,
            isReset: true,
          });
        }

        if (snapshot && typeof snapshot === 'object') {
          this._restorePersistenceSnapshot(snapshot);
        }
        if (
          Array.isArray(this._pendingRestoredIncapacitatedEnemies) &&
          this._pendingRestoredIncapacitatedEnemies.length > 0
        ) {
          const pending = this._pendingRestoredIncapacitatedEnemies;
          this._pendingRestoredIncapacitatedEnemies = null;
          this.applyRestoredIncapacitatedEnemies(pending);
        } else if (!snapshot?.incapacitatedEnemies?.length) {
          this._syncIncapacitatedEnemiesToHud(true);
        }

        this._syncHorrorEnvironmentAdapter();
        if (this.horrorDirector && !this.horrorDirector.isDisposed) {
          this.horrorDirector.setScene(this.scene);
          this.horrorDirector.setEnvironment(this._horrorEnvAdapter);
          this.horrorDirector.setMaze(maze);
          this.horrorDirector.setLightEffectsSuppressed(false);
          this.horrorDirector.setPaused(Boolean(this._paused));
          if (this._isGameOver || this._hasWon) {
            this.horrorDirector.onGameOver();
          }
        }

        this._invalidateFlashlightShadowPrewarm();
        this._flashlightShadowActivated = Boolean(
          this._flashlightActive &&
            Number(this._battery) > 0 &&
            !this._isGameOver &&
            !this._hasWon
        );
        this._syncPlayerAnchorToCameraRig();
        this.cameraRig?.update?.(0, { immediate: true });
        this._syncFlashlightShadowSettings(builtConfig);
        this.invalidateFlashlightShadow({ resetFirstRender: true });
        this._applyPresentationAndWeaponSync(0, null);
        this._applySpotlightLightState(this._elapsedSec);
        this._syncCameraFov(true);
        if (targetConfig?.presetId === 'high') {
          if (perf?.enabled) {
            perf.markInitStageSpan('shaderAndMaterialPrewarm', null, null, {
              token: swapPerfToken,
              status: 'deferred_staged_high',
              detail: 'high swap staged at balanced',
            });
          }
          this._syncFlashlightRig();
          this._applySpotlightLightState(this._elapsedSec);
          this.scene.updateMatrixWorld?.(true);
          this._updateFlashlightShadowCache();
          // Synchronous compileScene() is intentionally skipped on High;
          // never mark the replacement scene's shader signature as compiled.
          this._lastCompiledShaderSignature = null;
        } else {
          const swapPrewarmStartMs = perf?.enabled ? safePerfNow() : 0;
          const compiled = this._prewarmFlashlightResources({
            skipRender: this._paused,
          });
          if (perf?.enabled) {
            perf.markInitStageSpan(
              'shaderAndMaterialPrewarm',
              swapPrewarmStartMs,
              safePerfNow(),
              {
                token: swapPerfToken,
                status: compiled ? 'completed' : 'skipped',
              }
            );
          }
          this._lastCompiledShaderSignature = compiled
            ? this._buildShaderCompileSignature(builtConfig)
            : null;
        }

        this._appliedVisualSignature = this._buildVisualConfigSignature(builtConfig);
        this._appliedPresetId = builtConfig.presetId;
        this._appliedPixelRatioCap = builtConfig.pixelRatioCap;
        if (
          stageHighOnSwap &&
          this._buildVisualConfigSignature(this._renderConfig) !==
            this._appliedVisualSignature
        ) {
          this._pendingVisualConfig = this._renderConfig;
          this._stagedHighPending = true;
        } else {
          this._pendingVisualConfig = null;
          this._stagedHighPending = false;
        }

        const initialCell = this.playerController?.getCurrentCell?.();
        this._lastEmittedCellRow = initialCell ? initialCell.row : -1;
        this._lastEmittedCellCol = initialCell ? initialCell.col : -1;
        this._lastEmittedCellKey = initialCell
          ? `${initialCell.row},${initialCell.col}`
          : null;
        if (this._minimapTelemetry) {
          this._minimapTelemetry.lastEnemyPublishMs = -Infinity;
          this._minimapTelemetry.lastEnemyCount = -1;
          this._minimapTelemetry.lastHazardCount = -1;
          this._minimapTelemetry.lastHazardSignature = 0;
        }
        this._minimapDirty = true;

        const hasRestoredPlayer = Boolean(snapshot && snapshot.player);
        if (
          !this._skipSpawnSequence &&
          !options?.skipSpawnSequence &&
          !this._levelTransitionState.active &&
          !hasRestoredPlayer &&
          !this._isGameOver &&
          !this._hasWon &&
          maze?.start
        ) {
          const spawnStarted = this.startSpawnSequence({
            resetCamera: true,
            forceNotify: true,
          });
          if (!spawnStarted) {
            throw new Error(
              'Failed to start elevator arrival sequence after maze replacement.'
            );
          }
        } else {
          if (this._levelTransitionState.active) {
            this._syncArrivalCameraPose();
            this.cameraRig?.update?.(0, { immediate: true });
            this._applyPresentationAndWeaponSync(0, null);
          }
          this._emitSpawnSequenceChange(true);
        }
        this._emitExtractionSequenceChange(true);

        this._publishStaminaHud(true);
        this._publishFlashlightHud(true, 'setMaze');
        this._publishWeaponHud(true);
        this._publishSpecialCameraState(true);
        this._publishMinimapFrame(true);
        if (perf?.enabled) {
          perf.endInitStage('sceneAndControllerSetup', swapPerfToken);
          perf.setSessionMeta({
            runId: this._activeSceneRunId,
            presetId: builtConfig.presetId,
            pixelRatioCap: builtConfig.pixelRatioCap,
          });
          perf.recordRendererStats(this.rendererAdapter?.getDiagnosticsSnapshot?.());
        }

        if (this._paused) {
          this.renderSingleFrame();
        } else if (this.hasPendingVisualConfig() && !this._applyingVisualConfig) {
          this._beginPendingConfigFlush({ startLoopOnCommit: true });
        } else if (!this._applyingVisualConfig) {
          this._scheduleFlashlightShadowPrewarm(builtConfig);
        }
        return true;
    } catch (commitError) {
      this._initialized = false;
      this.pause();
      if (!this.isDisposed && this._onError) {
        this._onError(
          commitError instanceof Error
            ? commitError
            : new Error(String(commitError))
        );
      }
      return false;
    }
  }

  resume() {
    if (this.isDisposed) return;
    if (!this._initialized) {
      this._paused = false;
      return;
    }
    this._paused = false;
    this._perfDiagnostics?.resetFrameIntervalBaseline?.();
    this.horrorDirector?.setPaused?.(false);
    this._publishMinimapFrame(true);
    if (!this._firstFrameReported) {
      if (!this.renderSingleFrame()) {
        return;
      }
    }
    if (!this._running && !this._paused && !this.isDisposed) {
      this._running = true;
      this._lastFrameTimeMs = null;
      this._scheduleNextFrame();
    }
    if (this.hasPendingVisualConfig() && !this._applyingVisualConfig) {
      this._beginPendingConfigFlush({ startLoopOnCommit: true });
    } else if (!this._applyingVisualConfig) {
      this._scheduleFlashlightShadowPrewarm(this._renderConfig);
    }
  }

  resize(width, height) {
    if (this.isDisposed || !this.rendererAdapter || !this.camera) return;
    const effectivePixelRatioCap =
      this._appliedPixelRatioCap ?? this._renderConfig.pixelRatioCap;
    const metrics = this.rendererAdapter.syncSize(
      width,
      height,
      effectivePixelRatioCap
    );
    if (Number.isFinite(metrics?.aspect) && metrics.aspect > 0) {
      this._aspect = metrics.aspect;
      this.camera.aspect = this._aspect;
      this._syncCameraFov(true);
    }
    if (this._perfDiagnostics?.enabled) {
      this._perfDiagnostics.recordRendererStats(
        this.rendererAdapter?.getDiagnosticsSnapshot?.()
      );
    }
    if (
      this._paused &&
      this._initialized &&
      !this.isDisposed &&
      !this._applyingVisualConfig &&
      (!this._firstFrameReported || !this.hasPendingVisualConfig())
    ) {
      this.renderSingleFrame();
    }
  }

  _commitVisualConfig(nextConfig, { skipShaderPrewarm = false } = {}) {
    if (this.isDisposed || !this._initialized || !nextConfig) return false;

    const prevShadowsEnabled = Boolean(this.renderer?.shadowMap?.enabled);
    const nextShadowsEnabled = Boolean(nextConfig.renderer?.shadowsEnabled);
    if (this.renderer?.shadowMap) {
      this.renderer.shadowMap.enabled = nextShadowsEnabled;
      this.renderer.shadowMap.type = THREE.PCFShadowMap;
      if (prevShadowsEnabled !== nextShadowsEnabled) {
        this.renderer.shadowMap.needsUpdate = true;
      }
    }

    this._appliedPresetId = nextConfig.presetId;

    if (this.mazeController) {
      const wasDevBrightnessActive = Boolean(this._devBrightnessOverride);
      if (wasDevBrightnessActive) {
        this._restoreDevBrightnessLighting({ clearSaved: true });
      }
      this.mazeController.applyConfig(nextConfig, { renderer: this.renderer });
      this._syncHorrorEnvironmentAdapter();
      this._syncFlashlightShadowSettings(nextConfig);
      this._applySpotlightLightState(this._elapsedSec);
      if (wasDevBrightnessActive && this.isDevBrightnessOverrideSupported()) {
        this._devBrightnessOverride = true;
        this._applyDevBrightnessLighting();
      }
    }

    if (this.rendererAdapter) {
      if (typeof this.rendererAdapter.updateRenderConfig === 'function') {
        this.rendererAdapter.updateRenderConfig(nextConfig);
      } else if (this._appliedPixelRatioCap !== nextConfig.pixelRatioCap) {
        const currentMetrics = this.rendererAdapter.getMetrics();
        this.rendererAdapter.syncSize(
          currentMetrics?.logicalWidth,
          currentMetrics?.logicalHeight,
          nextConfig.pixelRatioCap
        );
      }
    }

    this._syncCameraFov(true);

    const nextShaderSignature = this._buildShaderCompileSignature(nextConfig);
    if (skipShaderPrewarm || nextConfig.presetId === 'high') {
      // Avoid synchronous full-scene compileScene() with forced-visible hidden
      // weapon rigs on High; keep transforms/lights/shadow-cache synced and let
      // visible materials compile naturally without blocking gameplay or
      // allocating inactive flashlight shadow maps prematurely.
      // Because shader prewarming was skipped, never record nextShaderSignature
      // as compiled.
      this._syncFlashlightRig();
      this._applySpotlightLightState(this._elapsedSec);
      this.scene?.updateMatrixWorld?.(true);
      this._updateFlashlightShadowCache();
      this._lastCompiledShaderSignature = null;
    } else if (
      this.mazeController &&
      nextShaderSignature !== this._lastCompiledShaderSignature
    ) {
      // Compile any newly introduced shader variants once without performing an
      // extra full renderer.render() before the imminent resume frame.
      const compiled = this._prewarmFlashlightResources({
        skipRender: true,
      });
      this._lastCompiledShaderSignature = compiled ? nextShaderSignature : null;
    }

    this._appliedVisualSignature = this._buildVisualConfigSignature(nextConfig);
    this._appliedPresetId = nextConfig.presetId;
    this._appliedPixelRatioCap = nextConfig.pixelRatioCap;
    if (
      this._pendingVisualConfig &&
      this._buildVisualConfigSignature(this._pendingVisualConfig) ===
        this._appliedVisualSignature
    ) {
      this._pendingVisualConfig = null;
    }
    if (
      nextConfig.presetId === 'high' ||
      !this._pendingVisualConfig ||
      this._pendingVisualConfig.presetId !== 'high'
    ) {
      this._stagedHighPending = false;
    }
    if (!this._paused) {
      this._scheduleFlashlightShadowPrewarm(nextConfig);
    }
    if (this._perfDiagnostics?.enabled) {
      this._perfDiagnostics.setSessionMeta({
        presetId: nextConfig.presetId,
        pixelRatioCap: nextConfig.pixelRatioCap,
      });
      this._perfDiagnostics.recordRendererStats(
        this.rendererAdapter?.getDiagnosticsSnapshot?.()
      );
    }
    return true;
  }

  _beginPendingConfigFlush({ startLoopOnCommit = true } = {}) {
    if (this.isDisposed || !this._initialized || this._paused) return;
    if (!this.hasPendingVisualConfig()) {
      this._pendingVisualConfig = null;
      this._stagedHighPending = false;
      return;
    }
    const targetConfig = this._pendingVisualConfig;

    this._clearLiveConfigDebounce();
    this._configGeneration += 1;
    const generationToken = this._configGeneration;
    this._applyingVisualConfig = true;

    this._flushPendingConfigAsync(targetConfig, generationToken, {
      startLoopOnCommit,
    });
  }

  async _flushPendingConfigAsync(
    targetConfig,
    generationToken,
    { startLoopOnCommit = true } = {}
  ) {
    const startController = this.mazeController;
    const targetPreset = targetConfig.presetId;
    const isStagedHigh = Boolean(
      this._stagedHighPending && targetPreset === 'high'
    );

    const isCancelled = () =>
      this.isDisposed ||
      !this._initialized ||
      this._paused ||
      this.mazeController !== startController ||
      generationToken !== this._configGeneration;

    try {
      // Yield so first-frame presentation, transition overlays, or Pause/Settings
      // dismissal settle cleanly before cooperative texture/backdrop slices begin.
      await yieldToEventLoop();
      if (isCancelled()) return;
      if (isStagedHigh) {
        await yieldToEventLoop();
        if (isCancelled()) return;
      }

      // Stage 1: Cooperatively generate target preset procedural textures.
      if (
        this.mazeController &&
        typeof this.mazeController.preparePresetResourcesAsync === 'function' &&
        !this.mazeController.isPresetResourcesCached?.(targetPreset)
      ) {
        const ready = await this.mazeController.preparePresetResourcesAsync(
          targetPreset,
          {
            shouldCancel: isCancelled,
            budgetMs: 4,
          }
        );
        if (!ready || isCancelled()) return;
      }

      if (isCancelled()) return;

      // Stage 2: Cooperatively build High underground backdrop while hidden so
      // visual commit never triggers a synchronous multi-layer geometry stall.
      if (
        targetPreset === 'high' &&
        this.mazeController &&
        typeof this.mazeController.prepareBackdropAsync === 'function'
      ) {
        const backdropReady = await this.mazeController.prepareBackdropAsync(
          targetConfig,
          {
            shouldCancel: isCancelled,
            budgetMs: 6,
          }
        );
        if (!backdropReady || isCancelled()) return;
      }

      if (isCancelled()) return;

      // Stage 3: Cooperatively pre-upload preset & backdrop DataTextures in
      // bounded time slices so _commitVisualConfig avoids multi-texture upload stalls.
      if (typeof this.mazeController?.collectPresetTextures === 'function') {
        const texturesToUpload =
          this.mazeController.collectPresetTextures(targetPreset);
        const uploadResult = await this._preuploadTexturesInSlicesAsync(
          texturesToUpload,
          {
            shouldCancel: isCancelled,
            sliceMs: isStagedHigh ? 5 : 6,
          }
        );
        if (!uploadResult.completed || isCancelled()) return;
      }

      if (isCancelled()) return;
      if (isStagedHigh) {
        await yieldToEventLoop();
        if (isCancelled()) return;
      }

      // Stage 4: Commit full High visual configuration atomically onto the live scene.
      this._commitVisualConfig(targetConfig, {
        skipShaderPrewarm: targetPreset === 'high',
      });
      this._applyingVisualConfig = false;

      if (this.isDisposed || this._paused) return;

      if (startLoopOnCommit && !this._running && !this._paused && !this.isDisposed) {
        this._running = true;
        this._lastFrameTimeMs = null;
        this._publishMinimapFrame(true);
        this._scheduleNextFrame();
        this._renderFrame();
      } else if (!this._firstFrameReported) {
        this._renderFrame();
      }
    } catch (error) {
      if (generationToken === this._configGeneration) {
        this._applyingVisualConfig = false;
      }
      if (!this.isDisposed && this._onError) {
        this._onError(error instanceof Error ? error : new Error(String(error)));
      }
    } finally {
      if (generationToken === this._configGeneration) {
        this._applyingVisualConfig = false;
      }
    }
  }

  async _preuploadTexturesInSlicesAsync(
    textures,
    { shouldCancel = null, sliceMs = 6 } = {}
  ) {
    const checkCancelled = () =>
      this.isDisposed ||
      (typeof shouldCancel === 'function' && Boolean(shouldCancel()));

    if (checkCancelled()) {
      return { completed: false, uploadedAny: false };
    }
    if (
      !Array.isArray(textures) ||
      textures.length === 0 ||
      typeof this.rendererAdapter?.preuploadTexture !== 'function'
    ) {
      return { completed: true, uploadedAny: false };
    }

    let uploadedAny = false;
    let sliceStart = nowMilliseconds();
    for (let i = 0; i < textures.length; i += 1) {
      if (checkCancelled()) {
        return { completed: false, uploadedAny };
      }
      const tex = textures[i];
      if (!tex) continue;
      if (this._preuploadedTextures && this._preuploadedTextures.has(tex)) {
        continue;
      }
      if (this.rendererAdapter.preuploadTexture(tex)) {
        this._preuploadedTextures?.add(tex);
        uploadedAny = true;
      }
      if (
        i + 1 < textures.length &&
        nowMilliseconds() - sliceStart >= sliceMs
      ) {
        await yieldToEventLoop();
        if (checkCancelled()) {
          return { completed: false, uploadedAny };
        }
        sliceStart = nowMilliseconds();
      }
    }

    return { completed: true, uploadedAny };
  }

  updateConfig(partial = {}, updateOptions = {}) {
    if (this.isDisposed || !partial || typeof partial !== 'object') return;

    this._renderConfigInput = {
      ...this._renderConfigInput,
      ...partial,
    };
    const nextConfig = resolveRenderConfig(this._renderConfigInput);
    this._renderConfig = nextConfig;
    this._baseFov = nextConfig.camera.fov;

    // Lightweight non-GPU camera/input settings apply immediately at O(1) cost.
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
    this._syncCameraFov(true);

    if (this.horrorDirector && !this.horrorDirector.isDisposed) {
      this.horrorDirector.updateConfig({
        scareIntensity: nextConfig.scareIntensity,
        visualScaresEnabled: nextConfig.visualScaresEnabled,
        reducedMotion: nextConfig.reducedMotion,
      });
    }

    const nextVisualSignature = this._buildVisualConfigSignature(nextConfig);

    // If visual/preset configuration is unchanged (for example toggling
    // Balanced -> High -> Balanced while Settings is open, or changing FOV/
    // sensitivity only), cancel any stale pending apply and do zero GPU work.
    if (
      this._appliedVisualSignature !== null &&
      nextVisualSignature === this._appliedVisualSignature
    ) {
      this._clearLiveConfigDebounce();
      const wasStagedHigh = this._stagedHighPending;
      if (this._pendingVisualConfig || this._applyingVisualConfig || wasStagedHigh) {
        this._configGeneration += 1;
        this._pendingVisualConfig = null;
        this._applyingVisualConfig = false;
        this._stagedHighPending = false;
        if (wasStagedHigh && this.mazeController) {
          // Restore standard non-High shadow behavior immediately (e.g. High -> Balanced).
          this._syncFlashlightShadowSettings(nextConfig);
        }
      }
      return;
    }

    // Visual/preset configuration changed: coalesce via generation token and
    // store only the latest target config.
    if (this._stagedHighPending && nextConfig.presetId !== 'high') {
      this._stagedHighPending = false;
    }
    this._configGeneration += 1;
    this._pendingVisualConfig = nextConfig;
    this._applyingVisualConfig = false;
    this._clearLiveConfigDebounce();

    const shouldDefer =
      Boolean(updateOptions?.deferIfPaused) ||
      this._paused ||
      !this._initialized;

    // While Pause/Settings is open (or before scene init completes), defer all
    // expensive texture generation, material rebinding, shader compilation, and
    // rendering until gameplay actually resumes.
    if (shouldDefer) {
      return;
    }

    // Unpaused live update: coalesce rapid bursts briefly, then apply via the
    // non-blocking cooperative path.
    const scheduledToken = this._configGeneration;
    this._liveConfigDebounceTimer = setTimeout(() => {
      this._liveConfigDebounceTimer = null;
      if (
        this.isDisposed ||
        this._paused ||
        !this._initialized ||
        scheduledToken !== this._configGeneration ||
        !this.hasPendingVisualConfig()
      ) {
        return;
      }
      this._beginPendingConfigFlush({ startLoopOnCommit: true });
    }, 40);
  }

  dispose() {
    if (this.isDisposed) return false;
    this.isDisposed = true;
    this._isDisposing = true;
    this._stagedHighPending = false;
    this._flashlightShadowActivated = false;
    this._invalidateFlashlightShadowPrewarm();
    this._configGeneration += 1;
    this._clearLiveConfigDebounce();
    this._pendingVisualConfig = null;
    this._applyingVisualConfig = false;
    this._appliedVisualSignature = null;
    this._appliedPresetId = null;
    this._appliedPixelRatioCap = null;
    this._lastCompiledShaderSignature = null;
    if (this._devBrightnessOverride || this._savedLightingState) {
      this._devBrightnessOverride = false;
      try {
        this._restoreDevBrightnessLighting({ clearSaved: true });
      } catch {
        this._savedLightingState = null;
      }
    }
    this._running = false;
    this._paused = true;
    this._initialized = false;
    this._initializing = false;

    this._rafId = cancelAnimationFrameHandle({ currentRafId: this._rafId });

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
      this.horrorDirector?.dispose?.();
    } catch {
      // Ignore horror director teardown errors.
    }
    this.horrorDirector = null;

    this._disposeP05Controllers();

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

    this._activeFrameTimingScratch = null;
    this._perfDiagnostics?.detachIfActive?.();

    try {
      this.rendererAdapter?.dispose?.();
    } catch {
      // Ignore renderer teardown errors.
    }
    this.rendererAdapter = null;
    this.renderer = null;
    this._preuploadedTextures = null;

    releaseSharedPools(this._sharedPoolOwnerToken);

    try {
      this._elevatorExitSequence?.dispose?.();
    } catch {
      // Ignore teardown errors.
    }
    this._elevatorExitSequence = null;

    try {
      this._elevatorExtractionSequence?.dispose?.();
    } catch {
      // Ignore teardown errors.
    }
    this._elevatorExtractionSequence = null;

    try {
      this._hidingCoordinator?.dispose?.();
    } catch {
      // Ignore hiding coordinator teardown errors.
    }
    this._hidingCoordinator = null;

    try {
      this._hidingBridge?.dispose?.();
    } catch {
      // Ignore hiding bridge teardown errors.
    }
    this._hidingBridge = null;

    this._movementInputSourceRef = null;
    this._nearbyHidingSpot = null;
    this._hidingDenialFeedback = null;
    this._hidingSpotStepScratch = null;
    this._hidingFindOptionsScratch = null;
    this._hidingInteraction = null;
    this._resetHidingExposureState();
    this._hazardInteraction = null;
    if (this._hazardPlayerContextScratch) {
      this._hazardPlayerContextScratch.playerWorldPos = null;
      this._hazardPlayerContextScratch.prevPlayerPos = null;
      this._hazardPlayerContextScratch.playerVelocity = null;
      this._hazardPlayerContextScratch.playerMoveDir = null;
      this._hazardPlayerContextScratch.playerGridCell = null;
      this._hazardPlayerContextScratch = null;
    }
    this._hazardVelocityScratch = null;
    this._hazardMoveDirScratch = null;
    this._hazardTraversalScratch = null;
    this._playerWorldPos = null;
    if (this._moveCollisionOptions) {
      this._moveCollisionOptions.propColliders = null;
      this._moveCollisionOptions = null;
    }
    this._movementConfigScratch = null;
    if (this._hazardInteractContextScratch) {
      this._hazardInteractContextScratch.playerWorldPos = null;
      this._hazardInteractContextScratch.playerGridCell = null;
      this._hazardInteractContextScratch.propColliders = null;
      this._hazardInteractContextScratch.engine = null;
      this._hazardInteractContextScratch = null;
    }
    this._arrivalInteraction = null;
    this._stealthState = null;
    this._queuedCameraMode = null;
    this._lastPublishedSpecialState = null;
    this._lastPublishedFlashlight = null;
    this._lastWeaponHudCheck = null;
    this._flashlightShadowCache = null;
    this._flashlightShadowCasterScratch.length = 0;
    this._flashlightPlayerCasterScratch = null;
    this._flashlightEvalScratch = null;
    this._presentationFlagsScratch = null;
    this._weaponVisScratch = null;
    this._skipFlashlightSyncOpt = null;
    this._skipShadowMatrixUpdateOpt = null;
    this._skipWorldMatrixUpdateOpt = null;
    this._loopRenderOptionsScratch = null;
    this._renderSceneSkipSyncOpt = null;
    this._aimWeightOptionsScratch = null;
    this._playerUpdateOptionsScratch = null;
    if (this._mazeUpdateOptionsScratch) {
      this._mazeUpdateOptionsScratch.playerPosition = null;
      this._mazeUpdateOptionsScratch.cameraPosition = null;
      this._mazeUpdateOptionsScratch = null;
    }
    if (this._collectibleUpdateOptionsScratch) {
      this._collectibleUpdateOptionsScratch.prevPlayerWorldPos = null;
      this._collectibleUpdateOptionsScratch.midPlayerWorldPos = null;
      this._collectibleUpdateOptionsScratch.onCollectKeycard = null;
      this._collectibleUpdateOptionsScratch = null;
    }
    this._onFlashlightChange = null;
    this._flashlightParentMode = null;
    this._onStaminaChange = null;
    this._onWeaponStateChange = null;
    this._onWeaponFeedback = null;
    this._onSpecialCameraStateChange = null;
    this._onCameraModeChange = null;
    this._onMinimapFrame = null;
    this._minimapFrameScratch = null;
    this._minimapHazardMetaScratch = null;
    this._currCellScratch = null;
    resetMinimapTelemetryState(this._minimapTelemetry);
    this._minimapDirty = false;
    this._lastRejectedNotifyById?.clear?.();
    this._rejectedProximityById?.clear?.();
    this._pendingItemPickups?.clear?.();
    this._pendingKeycardPickups?.clear?.();
    this._inLockedExitZone = false;
    this._onCollectiblePickup = null;
    this._onKeycardPickup = null;
    this._onPickupRejected = null;
    this._onExitReached = null;
    this._onLockedExitAttempt = null;
    this._onPlayerCellChange = null;
    this._onSpawnSequenceChange = null;
    this._onExtractionSequenceChange = null;
    this._onExtractionComplete = null;
    this._onElevatorAudioEvent = null;
    this._emitEnemyAudioEvent({ action: 'stop', immediate: true });
    this._emitHazardAudioEvent({ action: 'stop', immediate: true });
    this._emitHorrorCallback(this._onHorrorEventCancel, {
      type: null,
      reason: 'dispose',
    });
    this._isDisposing = false;
    this._onFurnitureCue = null;
    this._onHidingAudioEvent = null;
    this._onEnemyAudioFrame = null;
    this._onEnemyAudioEvent = null;
    this._onHazardAudioFrame = null;
    this._onHazardAudioEvent = null;
    this.audioEngine = null;
    this._onPlayerDamage = null;
    this._onHidingDenied = null;
    this._onHorrorEvent = null;
    this._onHorrorEventEnd = null;
    this._onHorrorEventCancel = null;
    this._onHorrorCue = null;
    this._horrorForwardScratch = null;
    this._horrorContextScratch = null;
    this._horrorTriggerContextScratch = null;
    this._horrorEnvConfig = null;
    this._horrorSyncLightScratch = null;
    this._horrorEnvAdapter = null;
    this._horrorCueListenerPosScratch = null;
    if (this._horrorCuePayloadScratch) {
      this._horrorCuePayloadScratch.worldPos = null;
      this._horrorCuePayloadScratch.meta = null;
      this._horrorCuePayloadScratch.listenerPos = null;
      this._horrorCuePayloadScratch.maze = null;
      this._horrorCuePayloadScratch = null;
    }
    this._soundEvent = null;
    this._soundTimer = 0;
    this.cameraShakeIntensity = 0;
    this._hadDamageShake = false;
    this._handledEchoPulseIds?.clear?.();
    this._handledEchoPulseIds = null;
    this._externalEnemyManager = null;
    this._pendingRestoredIncapacitatedEnemies = null;
    this._enemyPlayerContextScratch = null;
    this._enemyRuntimeOptsScratch = null;
    this._enemyAudioListenerPosScratch = null;
    if (this._enemyAudioFrameScratch) {
      this._enemyAudioFrameScratch.listenerPos = null;
      this._enemyAudioFrameScratch.maze = null;
      this._enemyAudioFrameScratch.enemies = null;
      this._enemyAudioFrameScratch.attackHits = null;
      this._enemyAudioFrameScratch.recoveredEnemies = null;
      this._enemyAudioFrameScratch.horrorTensionLevel = 0;
      this._enemyAudioFrameScratch.stamina = 100;
      this._enemyAudioFrameScratch.maxStamina = 100;
      this._enemyAudioFrameScratch.isExhausted = false;
      this._enemyAudioFrameScratch.playerMoved = false;
      this._enemyAudioFrameScratch.isSprinting = false;
      this._enemyAudioFrameScratch = null;
    }
    if (this._hazardAudioListScratch) {
      this._hazardAudioListScratch.length = 0;
      this._hazardAudioListScratch = null;
    }
    this._hazardAudioListManagerRef = null;
    this._hazardAudioListVersion = -1;
    this._hazardAudioHadHazards = false;
    this._hazardAudioListenerPosScratch = null;
    this._hazardAudioWorldPosScratch = null;
    if (this._hazardAudioFrameScratch) {
      this._hazardAudioFrameScratch.listenerPos = null;
      this._hazardAudioFrameScratch.maze = null;
      this._hazardAudioFrameScratch.hazards = null;
      this._hazardAudioFrameScratch = null;
    }
    if (this._hazardAudioEventScratch) {
      this._hazardAudioEventScratch.worldPos = null;
      this._hazardAudioEventScratch.listenerPos = null;
      this._hazardAudioEventScratch.maze = null;
      this._hazardAudioEventScratch = null;
    }
    this._flareEyePosScratch = null;
    this._flareCamRayStartScratch = null;
    this._flareCamRayEndScratch = null;
    this._flareMuzzleStartScratch = null;
    this._flareMuzzleEndScratch = null;
    this._pendingExtractionCell = null;
    this._initialGameplayStateToSync = null;
    this._pendingInitVersion += 1;
    this._mazeSwapVersion += 1;
    this._pendingSceneReplacement = null;
    this._onFirstFrame = null;
    this._onContextLost = null;
    this._onError = null;
    return true;
  }
}

export default NativeSceneSession;
