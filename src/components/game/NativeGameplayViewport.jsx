import React, {
  forwardRef,
  memo,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  ActivityIndicator,
  AppState,
  Platform,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { GLView } from 'expo-gl';
import Button from '../common/Button';
import { NativeSceneSession } from '../../game/three/NativeSceneSession';
import {
  isDevDiagnosticsRuntime,
  safePerfNow,
} from '../../game/three/session/performanceDiagnostics';
import {
  CAMERA_RIG_DEFAULTS,
  DEFAULT_RENDER_QUALITY_PRESET,
  RENDERER_DEFAULTS,
  resolveRenderConfig,
} from '../../game/three/renderConfig';
import { createMazeSceneData } from '../../game/world/mazeSceneModel';
import {
  COLORS,
  FONT_FAMILIES,
  RADII,
  SPACING,
  TYPOGRAPHY,
} from '../../theme/tokens';
import {
  extractTouchPoint,
  findTouchByIdentifier,
  RIGHT_LOOK_REGION_LEFT_RATIO,
} from './touchControlUtils';

const MAX_AUTO_CONTEXT_RECOVERIES = 1;
const GL_CONTEXT_CREATE_TIMEOUT_MS = 12000;
const VIEWPORT_SCENE_INIT_TIMEOUT_MS = 25000;

function clampAxis(value) {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return 0;
  return numeric < -1 ? -1 : numeric > 1 ? 1 : numeric;
}

/**
 * Native Expo GLView + Three.js gameplay viewport component.
 *
 * Responsibilities:
 * - Mounts a single native GLView surface sized to its container.
 * - Creates and owns one NativeSceneSession per GL context.
 * - Exposes a non-re-rendering ref/imperative bridge for gameplay movement,
 *   camera mode/distance, and flare gun aiming/firing/reloading controls.
 * - Preserves player, camera, and weapon state across WebGL context loss and scene rebuilds.
 * - Handles layout resize, AppState foreground/background transitions,
 *   external pause state, and GL context loss cleanly.
 * - Guarantees deterministic disposal on unmount or context replacement.
 */
const NativeGameplayViewport = forwardRef(function NativeGameplayViewport(
  {
    renderConfig: renderConfigInput = null,
    mazeSceneData: mazeSceneDataInput = null,
    initialPersistenceSnapshot = null,
    runId = 0,
    mazeOptions = null,
    movementInputRef: externalMovementInputRef = null,
    isPaused = false,
    isInteractionDisabled = false,
    isGameOver = false,
    hasWon = false,
    devBrightnessOverride = false,
    skipSpawnSequence = false,
    skipExtractionSequence = false,
    levelTransitionState = null,
    arrivalState = null,
    externalTouchCoordinator = false,
    onLookRegionLayout = null,
    onStaminaChange = null,
    onFlashlightChange = null,
    onWeaponStateChange = null,
    onWeaponFeedback = null,
    onSpecialCameraStateChange = null,
    onCameraModeChange = null,
    onMinimapFrame = null,
    initialGameplayState = null,
    onCollectiblePickup = null,
    onKeycardPickup = null,
    onPickupRejected = null,
    onExitReached = null,
    onLockedExitAttempt = null,
    onPlayerCellChange = null,
    onSpawnSequenceChange = null,
    onExtractionSequenceChange = null,
    onExtractionComplete = null,
    onElevatorAudioEvent = null,
    onFurnitureCue = null,
    onHidingAudioEvent = null,
    onEnemyAudioFrame = null,
    onEnemyAudioEvent = null,
    onHazardAudioFrame = null,
    onHazardAudioEvent = null,
    onPlayerDamage = null,
    onHidingDenied = null,
    onHorrorEvent = null,
    onHorrorEventEnd = null,
    onHorrorEventCancel = null,
    onHorrorCue = null,
    onMazeSwapped = null,
    onReady = null,
    onMovementBridgeReady = null,
    onContextLost = null,
    onError = null,
    onReturnToSandbox = null,
    onExitToMenu = null,
    children = null,
  },
  ref
) {
  const resolvedConfig = useMemo(
    () =>
      resolveRenderConfig(
        renderConfigInput || { qualityPreset: DEFAULT_RENDER_QUALITY_PRESET }
      ),
    [renderConfigInput]
  );

  // If no pre-built maze scene model was injected by GameplayScreen, generate
  // one lazily on mount so re-renders, resizes, settings changes, and GL
  // context recovery never duplicate maze generation.
  const [fallbackMazeSceneData] = useState(() =>
    mazeSceneDataInput ? null : createMazeSceneData(mazeOptions || { level: 1 })
  );
  const activeMazeSceneData = mazeSceneDataInput || fallbackMazeSceneData;

  const [surfaceKey, setSurfaceKey] = useState(0);
  const [viewportError, setViewportError] = useState(null);
  const [isViewportFrameReady, setIsViewportFrameReady] = useState(false);
  const [isAppActive, setIsAppActive] = useState(
    () => !AppState.currentState || AppState.currentState === 'active'
  );

  const isMountedRef = useRef(true);
  const sessionRef = useRef(null);
  const persistedStateRef = useRef(initialPersistenceSnapshot || null);
  const hasEverRenderedFrameRef = useRef(false);
  const internalMovementInputRef = useRef({
    forward: 0,
    strafe: 0,
    sprint: false,
  });
  const activeMovementInputRef =
    externalMovementInputRef && typeof externalMovementInputRef === 'object'
      ? externalMovementInputRef
      : internalMovementInputRef;
  const movementInputRefHandle = useRef(activeMovementInputRef);
  movementInputRefHandle.current = activeMovementInputRef;

  const layoutSizeRef = useRef({ width: 0, height: 0 });
  const configRef = useRef(resolvedConfig);
  const mazeSceneDataRef = useRef(activeMazeSceneData);
  const runIdRef = useRef(runId);
  const initialPersistenceSnapshotRef = useRef(initialPersistenceSnapshot);
  const builtSceneIdentityRef = useRef({
    session: null,
    runId,
    mazeSceneData: activeMazeSceneData,
  });
  const skipSpawnSequenceRef = useRef(Boolean(skipSpawnSequence));
  const skipExtractionSequenceRef = useRef(Boolean(skipExtractionSequence));
  const levelTransitionStateRef = useRef(levelTransitionState);
  const arrivalStateRef = useRef(arrivalState);
  const isGameOverRef = useRef(Boolean(isGameOver));
  const hasWonRef = useRef(Boolean(hasWon));
  const effectivePausedRef = useRef(Boolean(isPaused || !isAppActive));
  const interactionBlockedRef = useRef(
    Boolean(isPaused || !isAppActive || isInteractionDisabled)
  );
  const autoRecoveryCountRef = useRef(0);
  const initTokenRef = useRef(0);
  const surfaceKeyRef = useRef(surfaceKey);
  const viewportErrorRef = useRef(viewportError);
  const isViewportFrameReadyRef = useRef(isViewportFrameReady);
  const glContextCreatedForSurfaceRef = useRef(-1);
  const glMountTimestampRef = useRef(null);
  if (glMountTimestampRef.current === null && isDevDiagnosticsRuntime()) {
    glMountTimestampRef.current = safePerfNow();
  }
  const initWatchdogTimerRef = useRef(null);
  const lastFailureTokenRef = useRef(-1);
  const highestRequestedRunIdRef = useRef(runId);
  const activeSwapRequestRef = useRef(0);
  const pendingSwapRef = useRef(null);
  const onReadyRef = useRef(onReady);
  const onErrorRef = useRef(onError);
  const onContextLostRef = useRef(onContextLost);
  const onMovementBridgeReadyRef = useRef(onMovementBridgeReady);
  const onLookRegionLayoutRef = useRef(onLookRegionLayout);
  const onStaminaChangeRef = useRef(onStaminaChange);
  const onFlashlightChangeRef = useRef(onFlashlightChange);
  const onWeaponStateChangeRef = useRef(onWeaponStateChange);
  const onWeaponFeedbackRef = useRef(onWeaponFeedback);
  const onSpecialCameraStateChangeRef = useRef(onSpecialCameraStateChange);
  const onCameraModeChangeRef = useRef(onCameraModeChange);
  const onMinimapFrameRef = useRef(onMinimapFrame);
  const initialGameplayStateRef = useRef(initialGameplayState);
  const sessionSyncedGameplayRef = useRef(null);
  const onCollectiblePickupRef = useRef(onCollectiblePickup);
  const onKeycardPickupRef = useRef(onKeycardPickup);
  const onPickupRejectedRef = useRef(onPickupRejected);
  const onExitReachedRef = useRef(onExitReached);
  const onLockedExitAttemptRef = useRef(onLockedExitAttempt);
  const onPlayerCellChangeRef = useRef(onPlayerCellChange);
  const onSpawnSequenceChangeRef = useRef(onSpawnSequenceChange);
  const onExtractionSequenceChangeRef = useRef(onExtractionSequenceChange);
  const onExtractionCompleteRef = useRef(onExtractionComplete);
  const onElevatorAudioEventRef = useRef(onElevatorAudioEvent);
  const onFurnitureCueRef = useRef(onFurnitureCue);
  const onHidingAudioEventRef = useRef(onHidingAudioEvent);
  const onEnemyAudioFrameRef = useRef(onEnemyAudioFrame);
  const onEnemyAudioEventRef = useRef(onEnemyAudioEvent);
  const onHazardAudioFrameRef = useRef(onHazardAudioFrame);
  const onHazardAudioEventRef = useRef(onHazardAudioEvent);
  const onPlayerDamageRef = useRef(onPlayerDamage);
  const onHidingDeniedRef = useRef(onHidingDenied);
  const onHorrorEventRef = useRef(onHorrorEvent);
  const onHorrorEventEndRef = useRef(onHorrorEventEnd);
  const onHorrorEventCancelRef = useRef(onHorrorEventCancel);
  const onHorrorCueRef = useRef(onHorrorCue);
  const onMazeSwappedRef = useRef(onMazeSwapped);
  const lookRegionBoundsRef = useRef(null);
  const gestureRef = useRef({
    activeTouchId: null,
    slopExceeded: false,
    anchorX: 0,
    anchorY: 0,
    lastX: 0,
    lastY: 0,
  });

  configRef.current = resolvedConfig;
  mazeSceneDataRef.current = activeMazeSceneData;
  runIdRef.current = runId;
  initialPersistenceSnapshotRef.current = initialPersistenceSnapshot;
  skipSpawnSequenceRef.current = Boolean(skipSpawnSequence);
  skipExtractionSequenceRef.current = Boolean(skipExtractionSequence);
  levelTransitionStateRef.current = levelTransitionState;
  arrivalStateRef.current = arrivalState;
  isGameOverRef.current = Boolean(isGameOver);
  hasWonRef.current = Boolean(hasWon);
  onReadyRef.current = onReady;
  onErrorRef.current = onError;
  onContextLostRef.current = onContextLost;
  onMovementBridgeReadyRef.current = onMovementBridgeReady;
  onLookRegionLayoutRef.current = onLookRegionLayout;
  onStaminaChangeRef.current = onStaminaChange;
  onFlashlightChangeRef.current = onFlashlightChange;
  onWeaponStateChangeRef.current = onWeaponStateChange;
  onWeaponFeedbackRef.current = onWeaponFeedback;
  onSpecialCameraStateChangeRef.current = onSpecialCameraStateChange;
  onCameraModeChangeRef.current = onCameraModeChange;
  onMinimapFrameRef.current = onMinimapFrame;
  initialGameplayStateRef.current = initialGameplayState;
  onCollectiblePickupRef.current = onCollectiblePickup;
  onKeycardPickupRef.current = onKeycardPickup;
  onPickupRejectedRef.current = onPickupRejected;
  onExitReachedRef.current = onExitReached;
  onLockedExitAttemptRef.current = onLockedExitAttempt;
  onPlayerCellChangeRef.current = onPlayerCellChange;
  onSpawnSequenceChangeRef.current = onSpawnSequenceChange;
  onExtractionSequenceChangeRef.current = onExtractionSequenceChange;
  onExtractionCompleteRef.current = onExtractionComplete;
  onElevatorAudioEventRef.current = onElevatorAudioEvent;
  onFurnitureCueRef.current = onFurnitureCue;
  onHidingAudioEventRef.current = onHidingAudioEvent;
  onEnemyAudioFrameRef.current = onEnemyAudioFrame;
  onEnemyAudioEventRef.current = onEnemyAudioEvent;
  onHazardAudioFrameRef.current = onHazardAudioFrame;
  onHazardAudioEventRef.current = onHazardAudioEvent;
  onPlayerDamageRef.current = onPlayerDamage;
  onHidingDeniedRef.current = onHidingDenied;
  onHorrorEventRef.current = onHorrorEvent;
  onHorrorEventEndRef.current = onHorrorEventEnd;
  onHorrorEventCancelRef.current = onHorrorEventCancel;
  onHorrorCueRef.current = onHorrorCue;
  onMazeSwappedRef.current = onMazeSwapped;

  const effectivePaused = Boolean(isPaused || !isAppActive);
  const interactionBlocked = Boolean(effectivePaused || isInteractionDisabled);
  effectivePausedRef.current = effectivePaused;
  interactionBlockedRef.current = interactionBlocked;

  const resetCameraGesture = useCallback(() => {
    gestureRef.current.activeTouchId = null;
    gestureRef.current.slopExceeded = false;
    gestureRef.current.anchorX = 0;
    gestureRef.current.anchorY = 0;
    gestureRef.current.lastX = 0;
    gestureRef.current.lastY = 0;
  }, []);

  const resetMovementInput = useCallback(() => {
    const inputHolder = movementInputRefHandle.current;
    if (inputHolder && typeof inputHolder === 'object') {
      if (!inputHolder.current || typeof inputHolder.current !== 'object') {
        inputHolder.current = { forward: 0, strafe: 0, sprint: false };
      } else {
        inputHolder.current.forward = 0;
        inputHolder.current.strafe = 0;
        inputHolder.current.sprint = false;
      }
    }

    const activeSession = sessionRef.current;
    if (activeSession && !activeSession.isDisposed) {
      activeSession.resetMovementInput();
    }
  }, []);

  const setMovementInput = useCallback(
    (nextInput = null) => {
      if (interactionBlockedRef.current || !nextInput || typeof nextInput !== 'object') {
        resetMovementInput();
        return false;
      }

      const forward = clampAxis(nextInput.forward);
      const strafe = clampAxis(nextInput.strafe);
      const sprint = Boolean(nextInput.sprint);

      const inputHolder = movementInputRefHandle.current;
      if (inputHolder && typeof inputHolder === 'object') {
        if (!inputHolder.current || typeof inputHolder.current !== 'object') {
          inputHolder.current = { forward, strafe, sprint };
        } else {
          inputHolder.current.forward = forward;
          inputHolder.current.strafe = strafe;
          inputHolder.current.sprint = sprint;
        }
      }

      const activeSession = sessionRef.current;
      if (activeSession && !activeSession.isDisposed) {
        activeSession.setMovementInput({ forward, strafe, sprint });
      }
      return true;
    },
    [resetMovementInput]
  );

  const getMovementInput = useCallback(() => {
    const current = movementInputRefHandle.current?.current;
    return {
      forward: clampAxis(current?.forward),
      strafe: clampAxis(current?.strafe),
      sprint: Boolean(current?.sprint),
    };
  }, []);

  const getPlayerState = useCallback(() => {
    const activeSession = sessionRef.current;
    if (activeSession && !activeSession.isDisposed) {
      return activeSession.getPlayerSnapshot();
    }
    return persistedStateRef.current?.player || null;
  }, []);

  const getCameraState = useCallback(() => {
    const activeSession = sessionRef.current;
    if (activeSession && !activeSession.isDisposed) {
      return activeSession.getCameraOrbitState();
    }
    return persistedStateRef.current?.camera || null;
  }, []);

  const setCameraMode = useCallback((mode, options = {}) => {
    const activeSession = sessionRef.current;
    if (activeSession && !activeSession.isDisposed) {
      return activeSession.setCameraMode(mode, options);
    }
    return configRef.current.cameraRig.mode;
  }, []);

  const toggleCameraMode = useCallback((options = {}) => {
    const activeSession = sessionRef.current;
    if (activeSession && !activeSession.isDisposed) {
      return activeSession.toggleCameraMode(options);
    }
    return configRef.current.cameraRig.mode;
  }, []);

  const getCameraMode = useCallback(() => {
    const activeSession = sessionRef.current;
    if (activeSession && !activeSession.isDisposed) {
      return activeSession.getCameraMode();
    }
    return persistedStateRef.current?.camera?.mode || configRef.current.cameraRig.mode;
  }, []);

  const setThirdPersonMode = useCallback((mode, options = {}) => {
    const activeSession = sessionRef.current;
    if (activeSession && !activeSession.isDisposed) {
      return activeSession.setThirdPersonMode(mode, options);
    }
    return configRef.current.cameraRig.thirdPersonMode;
  }, []);

  const cycleCameraDistance = useCallback((options = {}) => {
    const activeSession = sessionRef.current;
    if (activeSession && !activeSession.isDisposed) {
      return activeSession.cycleCameraDistance(options);
    }
    return configRef.current.cameraRig.distancePreset;
  }, []);

  const equipWeaponSlot = useCallback((slot) => {
    const activeSession = sessionRef.current;
    if (activeSession && !activeSession.isDisposed) {
      return activeSession.equipWeaponSlot(slot);
    }
    return null;
  }, []);

  const toggleFlareGun = useCallback(() => {
    const activeSession = sessionRef.current;
    if (activeSession && !activeSession.isDisposed) {
      return activeSession.toggleFlareGun();
    }
    return null;
  }, []);

  const setWeaponAiming = useCallback((aiming) => {
    const activeSession = sessionRef.current;
    if (activeSession && !activeSession.isDisposed) {
      return activeSession.setWeaponAiming(aiming);
    }
    return false;
  }, []);

  const fireFlareGun = useCallback(() => {
    const activeSession = sessionRef.current;
    if (activeSession && !activeSession.isDisposed) {
      return activeSession.fireFlareGun();
    }
    return { fired: false, reason: 'unavailable' };
  }, []);

  const reloadFlareGun = useCallback(() => {
    const activeSession = sessionRef.current;
    if (activeSession && !activeSession.isDisposed) {
      return activeSession.reloadFlareGun();
    }
    return { started: false, reason: 'unavailable' };
  }, []);

  const getWeaponState = useCallback(() => {
    const activeSession = sessionRef.current;
    if (activeSession && !activeSession.isDisposed) {
      return activeSession.getWeaponState();
    }
    return persistedStateRef.current?.weapon || null;
  }, []);

  const toggleFlashlight = useCallback(() => {
    if (interactionBlockedRef.current) {
      return false;
    }
    const activeSession = sessionRef.current;
    if (activeSession && !activeSession.isDisposed) {
      return activeSession.toggleFlashlight();
    }
    return false;
  }, []);

  const setFlashlightActive = useCallback((nextActive, options = {}) => {
    const activeSession = sessionRef.current;
    if (activeSession && !activeSession.isDisposed) {
      return activeSession.setFlashlightActive(nextActive, options);
    }
    return false;
  }, []);

  const setBattery = useCallback((nextBattery, options = {}) => {
    const activeSession = sessionRef.current;
    if (activeSession && !activeSession.isDisposed) {
      return activeSession.setBattery(nextBattery, options);
    }
    return persistedStateRef.current?.flashlight?.battery ?? 100;
  }, []);

  const restoreBattery = useCallback((amount, options = {}) => {
    const activeSession = sessionRef.current;
    if (activeSession && !activeSession.isDisposed) {
      return activeSession.restoreBattery(amount, options);
    }
    return persistedStateRef.current?.flashlight?.battery ?? 100;
  }, []);

  const getFlashlightState = useCallback(() => {
    const activeSession = sessionRef.current;
    if (activeSession && !activeSession.isDisposed) {
      return activeSession.getFlashlightState();
    }
    return persistedStateRef.current?.flashlight || null;
  }, []);

  const setHidingState = useCallback((poseOrConfig = null, overrides = null) => {
    const activeSession = sessionRef.current;
    if (activeSession && !activeSession.isDisposed) {
      return activeSession.setHidingState(poseOrConfig, overrides);
    }
    return null;
  }, []);

  const updateHidingPoseHeights = useCallback((...args) => {
    const activeSession = sessionRef.current;
    if (activeSession && !activeSession.isDisposed) {
      return activeSession.updateHidingPoseHeights(...args);
    }
    return false;
  }, []);

  const clearHidingState = useCallback(() => {
    const activeSession = sessionRef.current;
    if (activeSession && !activeSession.isDisposed) {
      return activeSession.clearHidingState();
    }
    return null;
  }, []);

  const setHazardInteractionState = useCallback((state = null) => {
    const activeSession = sessionRef.current;
    if (activeSession && !activeSession.isDisposed) {
      return activeSession.setHazardInteractionState(state);
    }
    return null;
  }, []);

  const clearHazardInteractionState = useCallback(() => {
    const activeSession = sessionRef.current;
    if (activeSession && !activeSession.isDisposed) {
      return activeSession.clearHazardInteractionState();
    }
    return null;
  }, []);

  const handlePrimaryAction = useCallback((options = {}) => {
    if (interactionBlockedRef.current) {
      return { handled: false, action: null, reason: 'blocked' };
    }
    const activeSession = sessionRef.current;
    if (activeSession && !activeSession.isDisposed) {
      return (
        activeSession.handlePrimaryAction?.(options) ?? {
          handled: false,
          action: null,
          reason: 'unavailable',
        }
      );
    }
    return { handled: false, action: null, reason: 'unavailable' };
  }, []);

  const handleSecondaryAction = useCallback((options = {}) => {
    if (interactionBlockedRef.current) {
      return { handled: false, action: null, reason: 'blocked' };
    }
    const activeSession = sessionRef.current;
    if (activeSession && !activeSession.isDisposed) {
      return (
        activeSession.handleSecondaryAction?.(options) ?? {
          handled: false,
          action: null,
          reason: 'unavailable',
        }
      );
    }
    return { handled: false, action: null, reason: 'unavailable' };
  }, []);

  const isCarryingHazardObject = useCallback(() => {
    const activeSession = sessionRef.current;
    if (activeSession && !activeSession.isDisposed) {
      return Boolean(activeSession.isCarryingHazardObject?.());
    }
    return false;
  }, []);

  const isAnyHazardInteractionActive = useCallback(() => {
    const activeSession = sessionRef.current;
    if (activeSession && !activeSession.isDisposed) {
      return Boolean(activeSession.isAnyHazardInteractionActive?.());
    }
    return false;
  }, []);

  const setArrivalCameraPose = useCallback((pose = null) => {
    const activeSession = sessionRef.current;
    if (activeSession && !activeSession.isDisposed) {
      return activeSession.setArrivalCameraPose(pose);
    }
    return null;
  }, []);

  const clearArrivalCameraPose = useCallback(() => {
    const activeSession = sessionRef.current;
    if (activeSession && !activeSession.isDisposed) {
      return activeSession.clearArrivalCameraPose();
    }
    return null;
  }, []);

  const setStealthInteractionState = useCallback((state = null) => {
    const activeSession = sessionRef.current;
    if (activeSession && !activeSession.isDisposed) {
      return activeSession.setStealthInteractionState(state);
    }
    return null;
  }, []);

  const getSpecialCameraState = useCallback(() => {
    const activeSession = sessionRef.current;
    if (activeSession && !activeSession.isDisposed) {
      return activeSession.getSpecialCameraState();
    }
    return null;
  }, []);

  const canSwitchCameraMode = useCallback(() => {
    const activeSession = sessionRef.current;
    if (activeSession && !activeSession.isDisposed) {
      return activeSession.canSwitchCameraMode();
    }
    return true;
  }, []);

  const findNearestInteractableHidingSpot = useCallback(() => {
    const activeSession = sessionRef.current;
    if (activeSession && !activeSession.isDisposed) {
      return activeSession.findNearestInteractableHidingSpot?.() ?? null;
    }
    return null;
  }, []);

  const getHidingState = useCallback(() => {
    const activeSession = sessionRef.current;
    if (activeSession && !activeSession.isDisposed) {
      return activeSession.getHidingState?.() ?? null;
    }
    return null;
  }, []);

  const startHidingEntry = useCallback((spotOrId, options = {}) => {
    if (interactionBlockedRef.current) {
      return { handled: false, action: null, reason: 'blocked' };
    }
    const activeSession = sessionRef.current;
    if (activeSession && !activeSession.isDisposed) {
      return (
        activeSession.startHidingEntry?.(spotOrId, options) ?? {
          handled: false,
          action: null,
          reason: 'unavailable',
        }
      );
    }
    return { handled: false, action: null, reason: 'unavailable' };
  }, []);

  const interactWithNearestHidingSpot = useCallback((options = {}) => {
    if (interactionBlockedRef.current) {
      return { handled: false, action: null, reason: 'blocked' };
    }
    const activeSession = sessionRef.current;
    if (activeSession && !activeSession.isDisposed) {
      return (
        activeSession.interactWithNearestHidingSpot?.(options) ?? {
          handled: false,
          action: null,
          reason: 'unavailable',
        }
      );
    }
    return { handled: false, action: null, reason: 'unavailable' };
  }, []);

  const exitHidingSpot = useCallback((options = {}) => {
    if (interactionBlockedRef.current && !options?.forced) {
      return { handled: false, action: null, reason: 'blocked' };
    }
    const activeSession = sessionRef.current;
    if (activeSession && !activeSession.isDisposed) {
      return (
        activeSession.exitHidingSpot?.(options) ?? {
          handled: false,
          action: null,
          reason: 'unavailable',
        }
      );
    }
    return { handled: false, action: null, reason: 'unavailable' };
  }, []);

  const toggleHidingSpot = useCallback((options = {}) => {
    if (interactionBlockedRef.current) {
      return { handled: false, action: null, reason: 'blocked' };
    }
    const activeSession = sessionRef.current;
    if (activeSession && !activeSession.isDisposed) {
      return (
        activeSession.toggleHidingSpot?.(options) ?? {
          handled: false,
          action: null,
          reason: 'unavailable',
        }
      );
    }
    return { handled: false, action: null, reason: 'unavailable' };
  }, []);

  const syncGameplayState = useCallback((nextState, options = {}) => {
    const activeSession = sessionRef.current;
    if (activeSession && !activeSession.isDisposed) {
      sessionSyncedGameplayRef.current = activeSession;
      activeSession.syncGameplayState(nextState, options);
      return true;
    }
    return false;
  }, []);

  const syncFlareAmmo = useCallback((payload = {}) => {
    const activeSession = sessionRef.current;
    if (activeSession && !activeSession.isDisposed) {
      return activeSession.syncFlareAmmo(payload);
    }
    return null;
  }, []);

  const triggerEchoPulse = useCallback((options = {}) => {
    const activeSession = sessionRef.current;
    if (activeSession && !activeSession.isDisposed) {
      return activeSession.triggerEchoPulse(options);
    }
    return null;
  }, []);

  const setEnemyManager = useCallback((enemyManager = null) => {
    const activeSession = sessionRef.current;
    if (activeSession && !activeSession.isDisposed) {
      return activeSession.setEnemyManager?.(enemyManager) ?? false;
    }
    return false;
  }, []);

  const emitSound = useCallback(
    (position = null, range = 5.5, duration = 0.6, meta = null) => {
      const activeSession = sessionRef.current;
      if (activeSession && !activeSession.isDisposed) {
        return activeSession.emitSound?.(position, range, duration, meta) ?? null;
      }
      return null;
    },
    []
  );

  const applyDamage = useCallback((amount, meta = {}) => {
    const activeSession = sessionRef.current;
    if (activeSession && !activeSession.isDisposed) {
      return Boolean(activeSession.applyDamage?.(amount, meta));
    }
    return false;
  }, []);

  const getIncapacitatedEnemySnapshots = useCallback(() => {
    const activeSession = sessionRef.current;
    if (activeSession && !activeSession.isDisposed) {
      return activeSession.getIncapacitatedEnemySnapshots?.() || [];
    }
    return [];
  }, []);

  const applyRestoredIncapacitatedEnemies = useCallback((entries) => {
    const activeSession = sessionRef.current;
    if (activeSession && !activeSession.isDisposed) {
      return activeSession.applyRestoredIncapacitatedEnemies?.(entries) || [];
    }
    return [];
  }, []);

  const beginLookTouch = useCallback((identifier, x, y) => {
    const session = sessionRef.current;
    if (
      interactionBlockedRef.current ||
      !session ||
      session.isDisposed ||
      identifier === null ||
      identifier === undefined ||
      !Number.isFinite(x) ||
      !Number.isFinite(y)
    ) {
      return false;
    }

    // Never steal look control from an already active look finger.
    if (gestureRef.current.activeTouchId !== null) {
      return false;
    }

    gestureRef.current.activeTouchId = identifier;
    gestureRef.current.slopExceeded = false;
    gestureRef.current.anchorX = x;
    gestureRef.current.anchorY = y;
    gestureRef.current.lastX = x;
    gestureRef.current.lastY = y;
    return true;
  }, []);

  const moveLookTouch = useCallback(
    (identifier, x, y) => {
      const session = sessionRef.current;
      if (interactionBlockedRef.current || !session || session.isDisposed) {
        resetCameraGesture();
        return false;
      }

      if (
        gestureRef.current.activeTouchId === null ||
        gestureRef.current.activeTouchId !== identifier ||
        !Number.isFinite(x) ||
        !Number.isFinite(y)
      ) {
        return false;
      }

      if (!gestureRef.current.slopExceeded) {
        const movedDistance = Math.hypot(
          x - gestureRef.current.anchorX,
          y - gestureRef.current.anchorY
        );
        if (movedDistance < CAMERA_RIG_DEFAULTS.touchDragSlopDp) {
          return false;
        }
        gestureRef.current.slopExceeded = true;
      }

      const rawDeltaX = x - gestureRef.current.lastX;
      const rawDeltaY = y - gestureRef.current.lastY;
      gestureRef.current.lastX = x;
      gestureRef.current.lastY = y;

      if (rawDeltaX === 0 && rawDeltaY === 0) {
        return false;
      }

      const maxDelta = CAMERA_RIG_DEFAULTS.maxSingleMoveDeltaDp;
      const deltaX = Math.max(-maxDelta, Math.min(maxDelta, rawDeltaX));
      const deltaY = Math.max(-maxDelta, Math.min(maxDelta, rawDeltaY));

      session.applyCameraLookDelta(deltaX, deltaY);
      return true;
    },
    [resetCameraGesture]
  );

  const endLookTouch = useCallback(
    (identifier) => {
      if (gestureRef.current.activeTouchId === null) {
        return false;
      }
      if (
        identifier !== undefined &&
        identifier !== null &&
        gestureRef.current.activeTouchId !== identifier
      ) {
        return false;
      }
      resetCameraGesture();
      return true;
    },
    [resetCameraGesture]
  );

  const getLookRegionBounds = useCallback(
    () => lookRegionBoundsRef.current,
    []
  );

  const isSpawnSequenceActive = useCallback(() => {
    const activeSession = sessionRef.current;
    return Boolean(
      activeSession && !activeSession.isDisposed && activeSession.isSpawnSequenceActive?.()
    );
  }, []);

  const isExtractionSequenceActive = useCallback(() => {
    const activeSession = sessionRef.current;
    return Boolean(
      activeSession &&
        !activeSession.isDisposed &&
        activeSession.isExtractionSequenceActive?.()
    );
  }, []);

  const startSpawnSequence = useCallback((options = {}) => {
    const activeSession = sessionRef.current;
    if (activeSession && !activeSession.isDisposed) {
      return activeSession.startSpawnSequence?.(options) ?? false;
    }
    return false;
  }, []);

  const cancelSpawnSequence = useCallback((options = {}) => {
    const activeSession = sessionRef.current;
    if (activeSession && !activeSession.isDisposed) {
      return activeSession.cancelSpawnSequence?.(options) ?? false;
    }
    return false;
  }, []);

  const startExtractionSequence = useCallback((options = {}) => {
    const activeSession = sessionRef.current;
    if (activeSession && !activeSession.isDisposed) {
      return activeSession.startExtractionSequence?.(options) ?? false;
    }
    return false;
  }, []);

  const cancelExtractionSequence = useCallback((options = {}) => {
    const activeSession = sessionRef.current;
    if (activeSession && !activeSession.isDisposed) {
      return activeSession.cancelExtractionSequence?.(options) ?? false;
    }
    return false;
  }, []);

  const setLevelTransitionState = useCallback((nextState = null) => {
    const activeSession = sessionRef.current;
    if (activeSession && !activeSession.isDisposed) {
      return activeSession.setLevelTransitionState?.(nextState) ?? false;
    }
    return false;
  }, []);

  const setArrivalState = useCallback((nextState = null) => {
    const activeSession = sessionRef.current;
    if (activeSession && !activeSession.isDisposed) {
      return activeSession.setArrivalState?.(nextState) ?? false;
    }
    return false;
  }, []);

  const isSequenceProtected = useCallback(() => {
    const activeSession = sessionRef.current;
    return Boolean(
      activeSession &&
        !activeSession.isDisposed &&
        activeSession.isSequenceProtected?.()
    );
  }, []);

  const getHorrorState = useCallback(() => {
    const activeSession = sessionRef.current;
    if (activeSession && !activeSession.isDisposed) {
      return activeSession.getHorrorState?.() ?? null;
    }
    return null;
  }, []);

  const getHorrorConfig = useCallback(() => {
    const activeSession = sessionRef.current;
    if (activeSession && !activeSession.isDisposed) {
      return activeSession.getHorrorConfig?.() ?? null;
    }
    return null;
  }, []);

  const updateHorrorConfig = useCallback((partial = {}) => {
    const activeSession = sessionRef.current;
    if (activeSession && !activeSession.isDisposed) {
      return activeSession.updateHorrorConfig?.(partial) ?? null;
    }
    return null;
  }, []);

  const triggerHorrorEvent = useCallback((eventType = null, options = {}) => {
    const activeSession = sessionRef.current;
    if (activeSession && !activeSession.isDisposed) {
      return activeSession.triggerHorrorEvent?.(eventType, options) ?? null;
    }
    return null;
  }, []);

  const setDevBrightnessOverride = useCallback((enabled) => {
    const activeSession = sessionRef.current;
    if (activeSession && !activeSession.isDisposed) {
      return Boolean(activeSession.setDevBrightnessOverride?.(Boolean(enabled)));
    }
    return false;
  }, []);

  const getDevBrightnessOverride = useCallback(() => {
    const activeSession = sessionRef.current;
    if (activeSession && !activeSession.isDisposed) {
      return Boolean(activeSession.getDevBrightnessOverride?.());
    }
    return false;
  }, []);

  const getDiagnosticsSource = useCallback(() => {
    const activeSession = sessionRef.current;
    if (activeSession && !activeSession.isDisposed) {
      return activeSession.getDiagnosticsSource?.() ?? null;
    }
    return null;
  }, []);

  const getPerformanceDiagnostics = useCallback(() => {
    const activeSession = sessionRef.current;
    if (activeSession && !activeSession.isDisposed) {
      return activeSession.getPerformanceDiagnostics?.() ?? null;
    }
    return null;
  }, []);

  const movementBridge = useMemo(
    () => ({
      setMovementInput,
      resetMovementInput,
      getMovementInput,
      getPlayerState,
      getCameraState,
      setCameraMode,
      toggleCameraMode,
      getCameraMode,
      canSwitchCameraMode,
      setThirdPersonMode,
      cycleCameraDistance,
      setHidingState,
      updateHidingPoseHeights,
      clearHidingState,
      setHazardInteractionState,
      clearHazardInteractionState,
      handlePrimaryAction,
      handleSecondaryAction,
      isCarryingHazardObject,
      isAnyHazardInteractionActive,
      setArrivalCameraPose,
      clearArrivalCameraPose,
      setStealthInteractionState,
      getSpecialCameraState,
      findNearestInteractableHidingSpot,
      getHidingState,
      startHidingEntry,
      interactWithNearestHidingSpot,
      exitHidingSpot,
      toggleHidingSpot,
      equipWeaponSlot,
      toggleFlareGun,
      setWeaponAiming,
      fireFlareGun,
      reloadFlareGun,
      getWeaponState,
      toggleFlashlight,
      setFlashlightActive,
      setBattery,
      restoreBattery,
      getFlashlightState,
      beginLookTouch,
      moveLookTouch,
      endLookTouch,
      cancelLookTouch: endLookTouch,
      resetCameraGesture,
      getLookRegionBounds,
      syncGameplayState,
      syncFlareAmmo,
      triggerEchoPulse,
      isSpawnSequenceActive,
      isExtractionSequenceActive,
      isSequenceProtected,
      startSpawnSequence,
      cancelSpawnSequence,
      startExtractionSequence,
      cancelExtractionSequence,
      setLevelTransitionState,
      setArrivalState,
      setEnemyManager,
      emitSound,
      applyDamage,
      getIncapacitatedEnemySnapshots,
      applyRestoredIncapacitatedEnemies,
      getHorrorState,
      getHorrorConfig,
      updateHorrorConfig,
      triggerHorrorEvent,
      setDevBrightnessOverride,
      getDevBrightnessOverride,
      getDiagnosticsSource,
      getPerformanceDiagnostics,
      movementInputRef: activeMovementInputRef,
    }),
    [
      setMovementInput,
      resetMovementInput,
      getMovementInput,
      getPlayerState,
      getCameraState,
      setCameraMode,
      toggleCameraMode,
      getCameraMode,
      canSwitchCameraMode,
      setThirdPersonMode,
      cycleCameraDistance,
      setHidingState,
      updateHidingPoseHeights,
      clearHidingState,
      setHazardInteractionState,
      clearHazardInteractionState,
      handlePrimaryAction,
      handleSecondaryAction,
      isCarryingHazardObject,
      isAnyHazardInteractionActive,
      setArrivalCameraPose,
      clearArrivalCameraPose,
      setStealthInteractionState,
      getSpecialCameraState,
      findNearestInteractableHidingSpot,
      getHidingState,
      startHidingEntry,
      interactWithNearestHidingSpot,
      exitHidingSpot,
      toggleHidingSpot,
      equipWeaponSlot,
      toggleFlareGun,
      setWeaponAiming,
      fireFlareGun,
      reloadFlareGun,
      getWeaponState,
      toggleFlashlight,
      setFlashlightActive,
      setBattery,
      restoreBattery,
      getFlashlightState,
      beginLookTouch,
      moveLookTouch,
      endLookTouch,
      resetCameraGesture,
      getLookRegionBounds,
      syncGameplayState,
      syncFlareAmmo,
      triggerEchoPulse,
      isSpawnSequenceActive,
      isExtractionSequenceActive,
      isSequenceProtected,
      startSpawnSequence,
      cancelSpawnSequence,
      startExtractionSequence,
      cancelExtractionSequence,
      setLevelTransitionState,
      setArrivalState,
      setEnemyManager,
      emitSound,
      applyDamage,
      getIncapacitatedEnemySnapshots,
      applyRestoredIncapacitatedEnemies,
      getHorrorState,
      getHorrorConfig,
      updateHorrorConfig,
      triggerHorrorEvent,
      setDevBrightnessOverride,
      getDevBrightnessOverride,
      getDiagnosticsSource,
      getPerformanceDiagnostics,
      activeMovementInputRef,
    ]
  );

  useImperativeHandle(ref, () => movementBridge, [movementBridge]);

  useEffect(() => {
    if (typeof onMovementBridgeReadyRef.current === 'function') {
      onMovementBridgeReadyRef.current(movementBridge);
    }
    return () => {
      if (typeof onMovementBridgeReadyRef.current === 'function') {
        onMovementBridgeReadyRef.current(null);
      }
    };
  }, [movementBridge]);

  const clearInitWatchdog = useCallback(() => {
    if (initWatchdogTimerRef.current !== null) {
      clearTimeout(initWatchdogTimerRef.current);
      initWatchdogTimerRef.current = null;
    }
  }, []);

  const disposeActiveSession = useCallback(
    ({ preserveState = false } = {}) => {
      initTokenRef.current += 1;
      clearInitWatchdog();
      pendingSwapRef.current = null;
      resetCameraGesture();
      const activeSession = sessionRef.current;
      if (
        preserveState &&
        activeSession &&
        !activeSession.isDisposed &&
        activeSession.hasRenderedFirstFrame?.()
      ) {
        const snapshot = activeSession.getPersistenceSnapshot();
        if (snapshot) {
          persistedStateRef.current = snapshot;
        }
      }
      resetMovementInput();
      sessionRef.current = null;
      if (activeSession) {
        activeSession.dispose();
      }
    },
    [clearInitWatchdog, resetCameraGesture, resetMovementInput]
  );

  useEffect(() => {
    surfaceKeyRef.current = surfaceKey;
    viewportErrorRef.current = viewportError;
    isViewportFrameReadyRef.current = isViewportFrameReady;
  }, [isViewportFrameReady, surfaceKey, viewportError]);

  const reportViewportFailure = useCallback(
    (error, fallbackMessage) => {
      if (!isMountedRef.current) return;
      clearInitWatchdog();
      if (lastFailureTokenRef.current === initTokenRef.current) {
        return;
      }
      lastFailureTokenRef.current = initTokenRef.current;

      const message =
        (error && typeof error.message === 'string' && error.message.trim()) ||
        fallbackMessage ||
        'Unable to initialize the 3D graphics viewport on this device.';

      isViewportFrameReadyRef.current = false;
      viewportErrorRef.current = message;
      setIsViewportFrameReady(false);
      setViewportError(message);

      if (typeof onErrorRef.current === 'function') {
        onErrorRef.current(error instanceof Error ? error : new Error(message));
      }
    },
    [clearInitWatchdog]
  );

  const scheduleInitWatchdog = useCallback(() => {
    clearInitWatchdog();
    if (
      !isMountedRef.current ||
      viewportErrorRef.current ||
      isViewportFrameReadyRef.current ||
      effectivePausedRef.current
    ) {
      return;
    }

    const activeSurfaceKey = surfaceKeyRef.current;
    const contextCreated =
      glContextCreatedForSurfaceRef.current === activeSurfaceKey;
    const timeoutMs = contextCreated
      ? VIEWPORT_SCENE_INIT_TIMEOUT_MS
      : GL_CONTEXT_CREATE_TIMEOUT_MS;

    initWatchdogTimerRef.current = setTimeout(() => {
      initWatchdogTimerRef.current = null;
      if (
        !isMountedRef.current ||
        viewportErrorRef.current ||
        isViewportFrameReadyRef.current ||
        effectivePausedRef.current ||
        surfaceKeyRef.current !== activeSurfaceKey
      ) {
        return;
      }

      const timedOutAfterContext =
        glContextCreatedForSurfaceRef.current === activeSurfaceKey;
      const err = new Error(
        timedOutAfterContext
          ? '3D scene initialization timed out before rendering the first frame.'
          : '3D graphics context did not initialize in time.'
      );
      disposeActiveSession({ preserveState: true });
      reportViewportFailure(
        err,
        timedOutAfterContext
          ? 'Unable to finish building the 3D scene on this device.'
          : 'Unable to initialize the 3D graphics context on this device.'
      );
    }, timeoutMs);
  }, [clearInitWatchdog, disposeActiveSession, reportViewportFailure]);

  useEffect(() => {
    if (effectivePaused || isViewportFrameReady || viewportError) {
      clearInitWatchdog();
      return undefined;
    }
    scheduleInitWatchdog();
    return clearInitWatchdog;
  }, [
    clearInitWatchdog,
    effectivePaused,
    isViewportFrameReady,
    scheduleInitWatchdog,
    surfaceKey,
    viewportError,
  ]);

  // Sync external movementInputRef into active session if caller swaps it.
  useEffect(() => {
    const activeSession = sessionRef.current;
    if (activeSession && !activeSession.isDisposed) {
      activeSession.setInputSource(activeMovementInputRef);
    }
  }, [activeMovementInputRef]);

  // Standalone touch handlers for the right-side look region when not hosted
  // inside GameplayScreen's unified multi-touch coordinator.
  const handleLookTouchStart = useCallback(
    (event) => {
      if (externalTouchCoordinator || interactionBlockedRef.current) {
        return;
      }
      const changed = event?.nativeEvent?.changedTouches;
      if (!Array.isArray(changed)) return;
      for (let i = 0; i < changed.length; i += 1) {
        const point = extractTouchPoint(changed[i]);
        if (point && beginLookTouch(point.identifier, point.x, point.y)) {
          break;
        }
      }
    },
    [beginLookTouch, externalTouchCoordinator]
  );

  const handleLookTouchMove = useCallback(
    (event) => {
      if (
        externalTouchCoordinator ||
        gestureRef.current.activeTouchId === null
      ) {
        return;
      }
      const nativeEvent = event?.nativeEvent;
      const activeTouch =
        findTouchByIdentifier(
          nativeEvent?.changedTouches,
          gestureRef.current.activeTouchId
        ) ||
        findTouchByIdentifier(
          nativeEvent?.touches,
          gestureRef.current.activeTouchId
        );
      if (!activeTouch) return;
      const point = extractTouchPoint(activeTouch);
      if (point) {
        moveLookTouch(point.identifier, point.x, point.y);
      }
    },
    [externalTouchCoordinator, moveLookTouch]
  );

  const handleLookTouchEnd = useCallback(
    (event) => {
      if (
        externalTouchCoordinator ||
        gestureRef.current.activeTouchId === null
      ) {
        return;
      }
      const nativeEvent = event?.nativeEvent;
      const ended = findTouchByIdentifier(
        nativeEvent?.changedTouches,
        gestureRef.current.activeTouchId
      );
      const stillPresent = findTouchByIdentifier(
        nativeEvent?.touches,
        gestureRef.current.activeTouchId
      );
      if (ended || !stillPresent) {
        resetCameraGesture();
      }
    },
    [externalTouchCoordinator, resetCameraGesture]
  );

  const handleLookTouchCancel = useCallback(
    (event) => {
      if (
        externalTouchCoordinator ||
        gestureRef.current.activeTouchId === null
      ) {
        return;
      }
      const changed = event?.nativeEvent?.changedTouches;
      if (
        !Array.isArray(changed) ||
        changed.length === 0 ||
        findTouchByIdentifier(changed, gestureRef.current.activeTouchId)
      ) {
        resetCameraGesture();
      }
    },
    [externalTouchCoordinator, resetCameraGesture]
  );

  const handleLookSurfaceLayout = useCallback((event) => {
    const layout = event?.nativeEvent?.layout;
    if (!layout || layout.width <= 0 || layout.height <= 0) {
      return;
    }
    const nextBounds = {
      x: layout.x,
      y: layout.y,
      width: layout.width,
      height: layout.height,
    };
    lookRegionBoundsRef.current = nextBounds;
    if (typeof onLookRegionLayoutRef.current === 'function') {
      onLookRegionLayoutRef.current(nextBounds);
    }
  }, []);

  // Track React mount lifecycle and unconditionally dispose owned GL resources on unmount.
  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      disposeActiveSession({ preserveState: false });
      persistedStateRef.current = null;
    };
  }, [disposeActiveSession]);

  // Pause rendering and clear movement/ADS input when Android/iOS moves the app into background/inactive state.
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (nextState) => {
      if (!isMountedRef.current) return;
      const nextActive = nextState === 'active';
      if (!nextActive) {
        resetCameraGesture();
        resetMovementInput();
        const activeSession = sessionRef.current;
        if (activeSession && !activeSession.isDisposed) {
          activeSession.setWeaponAiming(false);
        }
      }
      setIsAppActive(nextActive);
    });

    return () => {
      if (subscription && typeof subscription.remove === 'function') {
        subscription.remove();
      }
    };
  }, [resetCameraGesture, resetMovementInput]);

  // Reset any in-flight swipe gesture, ADS hold, or movement input when interaction is blocked.
  useEffect(() => {
    if (interactionBlocked) {
      resetCameraGesture();
      resetMovementInput();
      const activeSession = sessionRef.current;
      if (activeSession && !activeSession.isDisposed) {
        activeSession.setWeaponAiming(false);
      }
    }
  }, [interactionBlocked, resetCameraGesture, resetMovementInput]);

  // Sync render and camera configuration updates before pause/resume transitions
  // so deferred preset changes made while Settings is open coalesce cleanly and
  // flush on resume without blocking the Pause/Settings UI thread.
  useEffect(() => {
    const session = sessionRef.current;
    if (!session || session.isDisposed) return;

    const explicitDistancePreset =
      renderConfigInput?.cameraDistancePreset ??
      renderConfigInput?.cameraRig?.distancePreset;
    const explicitCameraMode =
      renderConfigInput?.cameraMode ??
      renderConfigInput?.mode ??
      renderConfigInput?.cameraRig?.mode;

    session.updateConfig(
      {
        qualityPreset: resolvedConfig.presetId,
        antialias: resolvedConfig.renderer.antialias,
        fieldOfView: resolvedConfig.camera.fov,
        reducedMotion: resolvedConfig.reducedMotion,
        highContrast: resolvedConfig.highContrast,
        fogEnabled: resolvedConfig.environment.fogEnabled,
        particlesEnabled: resolvedConfig.environment.particlesEnabled,
        invertY: resolvedConfig.cameraRig.invertY,
        touchLookSensitivityRad: resolvedConfig.cameraRig.touchLookSensitivity,
        ...(explicitCameraMode !== undefined
          ? { cameraMode: resolvedConfig.cameraRig.mode }
          : {}),
        ...(explicitDistancePreset !== undefined
          ? { cameraDistancePreset: resolvedConfig.cameraRig.distancePreset }
          : {}),
        thirdPersonMode: resolvedConfig.cameraRig.thirdPersonMode,
        scareIntensity: resolvedConfig.scareIntensity,
        visualScaresEnabled: resolvedConfig.visualScaresEnabled,
      },
      { deferIfPaused: effectivePausedRef.current }
    );
  }, [renderConfigInput, resolvedConfig]);

  // Sync inter-level elevator transition & unified arrival state into the persistent
  // session BEFORE any setMaze swap or resume runs in the same commit.
  useEffect(() => {
    const session = sessionRef.current;
    if (!session || session.isDisposed) return;
    if (levelTransitionState) {
      session.setLevelTransitionState?.(levelTransitionState);
    } else {
      session.setLevelTransitionState?.({ active: false });
    }
    if (arrivalState) {
      session.setArrivalState?.(arrivalState);
    } else {
      session.setArrivalState?.({ active: false });
    }
  }, [
    arrivalState,
    arrivalState?.active,
    arrivalState?.entryPath,
    arrivalState?.level,
    arrivalState?.phase,
    arrivalState?.runId,
    levelTransitionState,
    levelTransitionState?.active,
    levelTransitionState?.cancelled,
    levelTransitionState?.doorsOpenDurationMs,
    levelTransitionState?.fromLevel,
    levelTransitionState?.phase,
    levelTransitionState?.toLevel,
    levelTransitionState?.transitionId,
    levelTransitionState?.travelDurationMs,
  ]);

  // Swap maze/level non-destructively inside the existing persistent EGL/Three.js session
  // BEFORE pause/resume synchronization runs in the same commit so Restart never resumes
  // an obsolete maze or drops pending swaps during async initialization.
  useEffect(() => {
    if (!activeMazeSceneData?.maze) {
      return;
    }
    if (runId < highestRequestedRunIdRef.current) {
      return;
    }
    highestRequestedRunIdRef.current = runId;

    const session = sessionRef.current;
    if (!session || session.isDisposed) {
      pendingSwapRef.current = {
        runId,
        mazeSceneData: activeMazeSceneData,
      };
      return;
    }

    const lastBuilt = builtSceneIdentityRef.current;
    if (
      lastBuilt.session === session &&
      lastBuilt.runId === runId &&
      lastBuilt.mazeSceneData === activeMazeSceneData
    ) {
      pendingSwapRef.current = null;
      return;
    }

    const replacementPayload = {
      runId,
      mazeSceneData: activeMazeSceneData,
      persistenceSnapshot: initialPersistenceSnapshotRef.current,
      gameplayState: initialGameplayStateRef.current,
      isGameOver: isGameOverRef.current,
      hasWon: hasWonRef.current,
      skipSpawnSequence: Boolean(
        skipSpawnSequenceRef.current ||
          levelTransitionStateRef.current?.active
      ),
      skipExtractionSequence: skipExtractionSequenceRef.current,
    };

    if (!session.isInitialized?.()) {
      pendingSwapRef.current = {
        runId,
        mazeSceneData: activeMazeSceneData,
      };
      session.queuePendingSceneReplacement?.(replacementPayload);
      return;
    }

    pendingSwapRef.current = null;
    const swapRequestId = ++activeSwapRequestRef.current;
    const isSwapCancelled = () =>
      !isMountedRef.current ||
      sessionRef.current !== session ||
      session.isDisposed ||
      activeSwapRequestRef.current !== swapRequestId;

    resetCameraGesture();
    resetMovementInput();

    if (!session.isPaused) {
      session.pause?.();
    }

    session
      .setMazeAsync(activeMazeSceneData, {
        ...replacementPayload,
        shouldCancel: isSwapCancelled,
      })
      .then((result) => {
        if (isSwapCancelled() || result?.status === 'cancelled') {
          return;
        }
        if (!result?.ok) {
          isViewportFrameReadyRef.current = false;
          setIsViewportFrameReady(false);
          disposeActiveSession({ preserveState: true });
          reportViewportFailure(
            result?.error instanceof Error
              ? result.error
              : new Error('Failed to rebuild the 3D maze for the new run.'),
            'Unable to reload the 3D maze on restart. You can retry the viewport or return to the menu.'
          );
          return;
        }

        builtSceneIdentityRef.current = {
          session,
          runId,
          mazeSceneData: activeMazeSceneData,
        };
        persistedStateRef.current =
          initialPersistenceSnapshotRef.current || null;
        sessionSyncedGameplayRef.current = session;
        viewportErrorRef.current = null;
        isViewportFrameReadyRef.current = true;
        setViewportError(null);
        setIsViewportFrameReady(true);
        clearInitWatchdog();
        if (effectivePausedRef.current) {
          session.pause();
          session.renderSingleFrame?.();
        } else {
          session.resume();
        }
        onMazeSwappedRef.current?.({
          maze: activeMazeSceneData?.maze || null,
          runId,
          level:
            activeMazeSceneData?.metadata?.level ??
            activeMazeSceneData?.maze?.level ??
            null,
        });
      })
      .catch((swapError) => {
        if (isSwapCancelled()) {
          return;
        }
        isViewportFrameReadyRef.current = false;
        setIsViewportFrameReady(false);
        disposeActiveSession({ preserveState: true });
        reportViewportFailure(
          swapError instanceof Error
            ? swapError
            : new Error('Failed to rebuild the 3D maze for the new run.'),
          'Unable to reload the 3D maze on restart. You can retry the viewport or return to the menu.'
        );
      });
  }, [
    activeMazeSceneData,
    clearInitWatchdog,
    disposeActiveSession,
    reportViewportFailure,
    resetCameraGesture,
    resetMovementInput,
    runId,
  ]);

  // Synchronize pause/resume state with the active session and clear movement/gesture state.
  useEffect(() => {
    if (effectivePaused) {
      resetCameraGesture();
      resetMovementInput();
    }

    const session = sessionRef.current;
    if (!session || session.isDisposed) return;

    if (effectivePaused) {
      session.pause();
    } else {
      session.resume();
    }
  }, [effectivePaused, resetCameraGesture, resetMovementInput]);

  // Keep terminal game state synchronized so active sequences cancel cleanly on victory or game over.
  useEffect(() => {
    const session = sessionRef.current;
    if (!session || session.isDisposed) return;
    session.setTerminalGameState?.({
      isGameOver: Boolean(isGameOver),
      hasWon: Boolean(hasWon),
    });
  }, [hasWon, isGameOver]);

  // Keep __DEV__-only Sandbox brightness override synchronized with the active session.
  const devBrightnessOverrideRef = useRef(Boolean(devBrightnessOverride));
  devBrightnessOverrideRef.current = Boolean(devBrightnessOverride);

  useEffect(() => {
    const session = sessionRef.current;
    if (!session || session.isDisposed) return;
    session.setDevBrightnessOverride?.(Boolean(devBrightnessOverride));
  }, [devBrightnessOverride, runId, activeMazeSceneData]);

  const handleContextLost = useCallback(() => {
    disposeActiveSession({ preserveState: true });
    if (typeof onContextLostRef.current === 'function') {
      onContextLostRef.current();
    }
    if (!isMountedRef.current) return;

    // Attempt a single automatic surface rebuild if the OS reclaimed the GL surface.
    if (autoRecoveryCountRef.current < MAX_AUTO_CONTEXT_RECOVERIES) {
      autoRecoveryCountRef.current += 1;
      glContextCreatedForSurfaceRef.current = -1;
      viewportErrorRef.current = null;
      isViewportFrameReadyRef.current = false;
      setViewportError(null);
      setIsViewportFrameReady(false);
      if (isDevDiagnosticsRuntime()) {
        glMountTimestampRef.current = safePerfNow();
      }
      setSurfaceKey((prev) => prev + 1);
      return;
    }

    isViewportFrameReadyRef.current = false;
    setIsViewportFrameReady(false);
    reportViewportFailure(
      new Error('The 3D graphics context was lost.'),
      'The 3D graphics context was interrupted. You can retry the viewport or return to the main menu.'
    );
  }, [disposeActiveSession, reportViewportFailure]);

  const handleContextCreate = useCallback(
    (gl) => {
      if (!isMountedRef.current) {
        return;
      }

      const devDiagnosticsActive = isDevDiagnosticsRuntime();
      const glContextCreatedMs = devDiagnosticsActive ? safePerfNow() : undefined;
      const glMountStartMs = devDiagnosticsActive
        ? glMountTimestampRef.current
        : undefined;

      // Prevent duplicate renderers or render loops if Expo supplies a new GL context,
      // while preserving player/camera/weapon state if replacing a live session.
      disposeActiveSession({ preserveState: Boolean(sessionRef.current) });
      const activeInitToken = initTokenRef.current;
      glContextCreatedForSurfaceRef.current = surfaceKeyRef.current;
      viewportErrorRef.current = null;
      isViewportFrameReadyRef.current = false;
      setViewportError(null);
      setIsViewportFrameReady(false);
      scheduleInitWatchdog();

      try {
        const { width, height } = layoutSizeRef.current;
        const currentConfig = configRef.current;

        const initialRunId = runIdRef.current;
        if (initialRunId > highestRequestedRunIdRef.current) {
          highestRequestedRunIdRef.current = initialRunId;
        }
        const initialSceneData = mazeSceneDataRef.current;
        const session = new NativeSceneSession({
          gl,
          runId: initialRunId,
          mazeSceneData: initialSceneData,
          deferSceneBuild: true,
          perfGlMountStartMs: glMountStartMs,
          perfGlContextCreatedMs: glContextCreatedMs,
          initialPaused: effectivePausedRef.current,
          isGameOver: isGameOverRef.current,
          hasWon: hasWonRef.current,
          initialSnapshot: persistedStateRef.current,
          movementInputRef: movementInputRefHandle.current,
          skipSpawnSequence: Boolean(
            skipSpawnSequenceRef.current ||
              levelTransitionStateRef.current?.active
          ),
          skipExtractionSequence: skipExtractionSequenceRef.current,
          levelTransitionState: levelTransitionStateRef.current,
          arrivalState: arrivalStateRef.current,
          renderConfig: {
            qualityPreset: currentConfig.presetId,
            antialias: currentConfig.renderer.antialias,
            fieldOfView: currentConfig.camera.fov,
            reducedMotion: currentConfig.reducedMotion,
            highContrast: currentConfig.highContrast,
            fogEnabled: currentConfig.environment.fogEnabled,
            particlesEnabled: currentConfig.environment.particlesEnabled,
            invertY: currentConfig.cameraRig.invertY,
            touchLookSensitivityRad: currentConfig.cameraRig.touchLookSensitivity,
            cameraMode: currentConfig.cameraRig.mode,
            cameraDistancePreset: currentConfig.cameraRig.distancePreset,
            thirdPersonMode: currentConfig.cameraRig.thirdPersonMode,
            scareIntensity: currentConfig.scareIntensity,
            visualScaresEnabled: currentConfig.visualScaresEnabled,
          },
          layoutWidth: width,
          layoutHeight: height,
          onStaminaChange: (staminaSnapshot) => {
            if (!isMountedRef.current || initTokenRef.current !== activeInitToken) {
              return;
            }
            if (typeof onStaminaChangeRef.current === 'function') {
              onStaminaChangeRef.current(staminaSnapshot);
            }
          },
          onFlashlightChange: (flashlightSnapshot) => {
            if (!isMountedRef.current || initTokenRef.current !== activeInitToken) {
              return;
            }
            if (typeof onFlashlightChangeRef.current === 'function') {
              onFlashlightChangeRef.current(flashlightSnapshot);
            }
          },
          onWeaponStateChange: (weaponSnapshot) => {
            if (!isMountedRef.current || initTokenRef.current !== activeInitToken) {
              return;
            }
            if (typeof onWeaponStateChangeRef.current === 'function') {
              onWeaponStateChangeRef.current(weaponSnapshot);
            }
          },
          onWeaponFeedback: (weaponFeedback) => {
            if (!isMountedRef.current || initTokenRef.current !== activeInitToken) {
              return;
            }
            if (typeof onWeaponFeedbackRef.current === 'function') {
              onWeaponFeedbackRef.current(weaponFeedback);
            }
          },
          onSpecialCameraStateChange: (specialCameraState) => {
            if (!isMountedRef.current || initTokenRef.current !== activeInitToken) {
              return;
            }
            if (typeof onSpecialCameraStateChangeRef.current === 'function') {
              onSpecialCameraStateChangeRef.current(specialCameraState);
            }
          },
          onCameraModeChange: (nextCameraMode) => {
            if (!isMountedRef.current || initTokenRef.current !== activeInitToken) {
              return;
            }
            if (typeof onCameraModeChangeRef.current === 'function') {
              onCameraModeChangeRef.current(nextCameraMode);
            }
          },
          onMinimapFrame: (minimapFrame) => {
            if (!isMountedRef.current || initTokenRef.current !== activeInitToken) {
              return;
            }
            if (typeof onMinimapFrameRef.current === 'function') {
              onMinimapFrameRef.current(minimapFrame);
            }
          },
          initialGameplayState: initialGameplayStateRef.current,
          onCollectiblePickup: (entry, contact) => {
            if (!isMountedRef.current || initTokenRef.current !== activeInitToken) {
              return;
            }
            if (typeof onCollectiblePickupRef.current === 'function') {
              onCollectiblePickupRef.current(entry, contact);
            }
          },
          onKeycardPickup: (entry, contact) => {
            if (!isMountedRef.current || initTokenRef.current !== activeInitToken) {
              return;
            }
            if (typeof onKeycardPickupRef.current === 'function') {
              onKeycardPickupRef.current(entry, contact);
            }
          },
          onPickupRejected: (payload) => {
            if (!isMountedRef.current || initTokenRef.current !== activeInitToken) {
              return;
            }
            if (typeof onPickupRejectedRef.current === 'function') {
              onPickupRejectedRef.current(payload);
            }
          },
          onExitReached: (cell) => {
            if (!isMountedRef.current || initTokenRef.current !== activeInitToken) {
              return;
            }
            if (typeof onExitReachedRef.current === 'function') {
              onExitReachedRef.current(cell);
            }
          },
          onLockedExitAttempt: (cell) => {
            if (!isMountedRef.current || initTokenRef.current !== activeInitToken) {
              return;
            }
            if (typeof onLockedExitAttemptRef.current === 'function') {
              onLockedExitAttemptRef.current(cell);
            }
          },
          onPlayerCellChange: (cell) => {
            if (!isMountedRef.current || initTokenRef.current !== activeInitToken) {
              return;
            }
            if (typeof onPlayerCellChangeRef.current === 'function') {
              onPlayerCellChangeRef.current(cell);
            }
          },
          onSpawnSequenceChange: (sequenceState) => {
            if (!isMountedRef.current || initTokenRef.current !== activeInitToken) {
              return;
            }
            if (typeof onSpawnSequenceChangeRef.current === 'function') {
              onSpawnSequenceChangeRef.current(sequenceState);
            }
          },
          onExtractionSequenceChange: (sequenceState) => {
            if (!isMountedRef.current || initTokenRef.current !== activeInitToken) {
              return;
            }
            if (typeof onExtractionSequenceChangeRef.current === 'function') {
              onExtractionSequenceChangeRef.current(sequenceState);
            }
          },
          onExtractionComplete: (completionState) => {
            if (!isMountedRef.current || initTokenRef.current !== activeInitToken) {
              return;
            }
            if (typeof onExtractionCompleteRef.current === 'function') {
              onExtractionCompleteRef.current(completionState);
            }
          },
          onElevatorAudioEvent: (audioEvent) => {
            if (!isMountedRef.current || initTokenRef.current !== activeInitToken) {
              return;
            }
            if (typeof onElevatorAudioEventRef.current === 'function') {
              onElevatorAudioEventRef.current(audioEvent);
            }
          },
          onFurnitureCue: (cuePayload) => {
            if (!isMountedRef.current || initTokenRef.current !== activeInitToken) {
              return;
            }
            if (typeof onFurnitureCueRef.current === 'function') {
              onFurnitureCueRef.current(cuePayload);
            }
          },
          onHidingAudioEvent: (audioPayload) => {
            if (!isMountedRef.current || initTokenRef.current !== activeInitToken) {
              return;
            }
            if (typeof onHidingAudioEventRef.current === 'function') {
              onHidingAudioEventRef.current(audioPayload);
            }
          },
          onEnemyAudioFrame: (framePayload) => {
            if (!isMountedRef.current || initTokenRef.current !== activeInitToken) {
              return;
            }
            if (typeof onEnemyAudioFrameRef.current === 'function') {
              onEnemyAudioFrameRef.current(framePayload);
            }
          },
          onEnemyAudioEvent: (audioPayload) => {
            if (!isMountedRef.current || initTokenRef.current !== activeInitToken) {
              return;
            }
            if (typeof onEnemyAudioEventRef.current === 'function') {
              onEnemyAudioEventRef.current(audioPayload);
            }
          },
          onHazardAudioFrame: (framePayload) => {
            if (!isMountedRef.current || initTokenRef.current !== activeInitToken) {
              return;
            }
            if (typeof onHazardAudioFrameRef.current === 'function') {
              onHazardAudioFrameRef.current(framePayload);
            }
          },
          onHazardAudioEvent: (audioPayload) => {
            if (!isMountedRef.current || initTokenRef.current !== activeInitToken) {
              return;
            }
            if (typeof onHazardAudioEventRef.current === 'function') {
              onHazardAudioEventRef.current(audioPayload);
            }
          },
          onPlayerDamage: (damagePayload) => {
            if (!isMountedRef.current || initTokenRef.current !== activeInitToken) {
              return;
            }
            if (typeof onPlayerDamageRef.current === 'function') {
              onPlayerDamageRef.current(damagePayload);
            }
          },
          onHidingDenied: (denialPayload) => {
            if (!isMountedRef.current || initTokenRef.current !== activeInitToken) {
              return;
            }
            if (typeof onHidingDeniedRef.current === 'function') {
              onHidingDeniedRef.current(denialPayload);
            }
          },
          onHorrorEvent: (horrorPayload) => {
            if (!isMountedRef.current || initTokenRef.current !== activeInitToken) {
              return;
            }
            if (typeof onHorrorEventRef.current === 'function') {
              onHorrorEventRef.current(horrorPayload);
            }
          },
          onHorrorEventEnd: (horrorPayload) => {
            if (!isMountedRef.current || initTokenRef.current !== activeInitToken) {
              return;
            }
            if (typeof onHorrorEventEndRef.current === 'function') {
              onHorrorEventEndRef.current(horrorPayload);
            }
          },
          onHorrorEventCancel: (horrorPayload) => {
            if (!isMountedRef.current || initTokenRef.current !== activeInitToken) {
              return;
            }
            if (typeof onHorrorEventCancelRef.current === 'function') {
              onHorrorEventCancelRef.current(horrorPayload);
            }
          },
          onHorrorCue: (cuePayload) => {
            if (!isMountedRef.current || initTokenRef.current !== activeInitToken) {
              return;
            }
            if (typeof onHorrorCueRef.current === 'function') {
              onHorrorCueRef.current(cuePayload);
            }
          },
          onFirstFrame: () => {
            if (!isMountedRef.current || initTokenRef.current !== activeInitToken) {
              return;
            }
            clearInitWatchdog();
            autoRecoveryCountRef.current = 0;
            hasEverRenderedFrameRef.current = true;
            isViewportFrameReadyRef.current = true;
            setIsViewportFrameReady(true);
            if (typeof onReadyRef.current === 'function') {
              onReadyRef.current();
            }
          },
          onContextLost: handleContextLost,
          onError: (runtimeError) => {
            if (!isMountedRef.current || initTokenRef.current !== activeInitToken) {
              return;
            }
            isViewportFrameReadyRef.current = false;
            setIsViewportFrameReady(false);
            disposeActiveSession({ preserveState: true });
            reportViewportFailure(
              runtimeError,
              'A rendering error interrupted the 3D viewport.'
            );
          },
        });

        if (!isMountedRef.current || initTokenRef.current !== activeInitToken) {
          session.dispose();
          return;
        }

        if (levelTransitionStateRef.current) {
          session.setLevelTransitionState?.(levelTransitionStateRef.current);
        }
        if (arrivalStateRef.current) {
          session.setArrivalState?.(arrivalStateRef.current);
        }

        sessionRef.current = session;
        sessionSyncedGameplayRef.current = null;
        builtSceneIdentityRef.current = {
          session,
          runId: initialRunId,
          mazeSceneData: initialSceneData,
        };

        const isCancelled = () =>
          !isMountedRef.current ||
          initTokenRef.current !== activeInitToken ||
          sessionRef.current !== session ||
          session.isDisposed;

        session
          .initializeAsync({ isCancelled })
          .then(async (initialized) => {
            if (!initialized) {
              if (!isCancelled()) {
                disposeActiveSession({ preserveState: true });
                reportViewportFailure(
                  new Error('Unable to initialize the 3D scene on this device.'),
                  'Unable to initialize the 3D scene on this device.'
                );
              }
              return;
            }
            if (isCancelled()) {
              return;
            }

            const builtRunId = session.getActiveSceneRunId?.() ?? initialRunId;
            const builtSceneData = session.mazeSceneData || initialSceneData;
            const latestRunId = runIdRef.current;
            const latestSceneData = mazeSceneDataRef.current;
            const pendingTarget = pendingSwapRef.current;

            if (
              latestSceneData &&
              (latestRunId > builtRunId ||
                (latestRunId === builtRunId && latestSceneData !== builtSceneData))
            ) {
              pendingSwapRef.current = null;
              const catchupRequestId = ++activeSwapRequestRef.current;
              const isCatchupCancelled = () =>
                isCancelled() ||
                activeSwapRequestRef.current !== catchupRequestId;
              const swapResult = await session.setMazeAsync(latestSceneData, {
                runId: latestRunId,
                persistenceSnapshot: initialPersistenceSnapshotRef.current,
                gameplayState: initialGameplayStateRef.current,
                isGameOver: isGameOverRef.current,
                hasWon: hasWonRef.current,
                skipSpawnSequence: Boolean(
                  skipSpawnSequenceRef.current ||
                    levelTransitionStateRef.current?.active
                ),
                skipExtractionSequence: skipExtractionSequenceRef.current,
                shouldCancel: isCatchupCancelled,
              });
              if (isCatchupCancelled() || swapResult?.status === 'cancelled') {
                return;
              }
              if (!swapResult?.ok) {
                if (sessionRef.current === session && !session.isDisposed) {
                  disposeActiveSession({ preserveState: true });
                  reportViewportFailure(
                    swapResult?.error instanceof Error
                      ? swapResult.error
                      : new Error('Failed to load the requested 3D maze.'),
                    'Unable to load the requested 3D scene on this device.'
                  );
                }
                return;
              }
              builtSceneIdentityRef.current = {
                session,
                runId: latestRunId,
                mazeSceneData: latestSceneData,
              };
              persistedStateRef.current =
                initialPersistenceSnapshotRef.current || null;
              sessionSyncedGameplayRef.current = session;
              onMazeSwappedRef.current?.({
                maze: latestSceneData?.maze || null,
                runId: latestRunId,
                level:
                  latestSceneData?.metadata?.level ??
                  latestSceneData?.maze?.level ??
                  null,
              });
            } else {
              builtSceneIdentityRef.current = {
                session,
                runId: builtRunId,
                mazeSceneData: builtSceneData,
              };
              pendingSwapRef.current = null;
              if (
                pendingTarget ||
                builtRunId > initialRunId ||
                builtSceneData !== initialSceneData
              ) {
                persistedStateRef.current =
                  initialPersistenceSnapshotRef.current || null;
                sessionSyncedGameplayRef.current = session;
                onMazeSwappedRef.current?.({
                  maze: builtSceneData?.maze || null,
                  runId: builtRunId,
                  level:
                    builtSceneData?.metadata?.level ??
                    builtSceneData?.maze?.level ??
                    null,
                });
              } else if (
                sessionSyncedGameplayRef.current !== session &&
                initialGameplayStateRef.current &&
                typeof initialGameplayStateRef.current === 'object'
              ) {
                session.syncGameplayState(initialGameplayStateRef.current, {
                  spawnBursts: false,
                  isReset: true,
                });
              }
            }

            const latestLayout = layoutSizeRef.current;
            if (latestLayout.width > 0 && latestLayout.height > 0) {
              session.resize(latestLayout.width, latestLayout.height);
            }
            if (devBrightnessOverrideRef.current) {
              session.setDevBrightnessOverride?.(true);
            }
            if (!effectivePausedRef.current) {
              session.start();
            } else {
              session.pause();
              session.renderSingleFrame?.();
            }
          })
          .catch((asyncInitError) => {
            if (!isMountedRef.current || initTokenRef.current !== activeInitToken) {
              return;
            }
            disposeActiveSession({ preserveState: true });
            reportViewportFailure(
              asyncInitError,
              'Unable to initialize the 3D scene on this device.'
            );
          });
      } catch (initError) {
        disposeActiveSession({ preserveState: true });
        reportViewportFailure(
          initError,
          'Unable to start the 3D renderer on this device.'
        );
      }
    },
    [
      clearInitWatchdog,
      disposeActiveSession,
      handleContextLost,
      reportViewportFailure,
      scheduleInitWatchdog,
    ]
  );

  const syncViewportLayout = useCallback((width, height) => {
    if (!Number.isFinite(width) || !Number.isFinite(height)) return;
    if (width <= 0 || height <= 0) return;

    layoutSizeRef.current = { width, height };
    if (sessionRef.current && !sessionRef.current.isDisposed) {
      sessionRef.current.resize(width, height);
    }
  }, []);

  const handleLayout = useCallback(
    (event) => {
      const { width, height } = event?.nativeEvent?.layout || {};
      syncViewportLayout(width, height);
    },
    [syncViewportLayout]
  );

  const handleRetryViewport = useCallback(() => {
    disposeActiveSession({ preserveState: true });
    autoRecoveryCountRef.current = 0;
    glContextCreatedForSurfaceRef.current = -1;
    viewportErrorRef.current = null;
    isViewportFrameReadyRef.current = false;
    setIsViewportFrameReady(false);
    setViewportError(null);
    if (isDevDiagnosticsRuntime()) {
      glMountTimestampRef.current = safePerfNow();
    }
    setSurfaceKey((prev) => prev + 1);
  }, [disposeActiveSession]);

  // Keep webglContextAttributes referentially stable for the lifetime of each
  // mounted GLView surface so live settings updates (FOV, fog, contrast,
  // motion, quality) do not trigger GLView.web.js's context-loss reset path.
  const webContextAttributes = useMemo(() => {
    const rendererConfig = configRef.current.renderer;
    return {
      alpha: rendererConfig.alpha,
      antialias: rendererConfig.antialias,
      depth: rendererConfig.depth,
      stencil: rendererConfig.stencil,
      preserveDrawingBuffer: rendererConfig.preserveDrawingBuffer,
      powerPreference: rendererConfig.powerPreference,
    };
  }, [surfaceKey]);

  return (
    <View
      style={styles.container}
      onLayout={handleLayout}
      collapsable={false}
      testID="native-gameplay-viewport"
    >
      {!viewportError ? (
        <>
          <GLView
            key={surfaceKey}
            style={styles.glSurface}
            msaaSamples={Platform.OS === 'ios' ? resolvedConfig.msaaSamples : undefined}
            webglContextAttributes={
              Platform.OS === 'web' ? webContextAttributes : undefined
            }
            onContextCreate={handleContextCreate}
            onContextLost={Platform.OS === 'web' ? handleContextLost : undefined}
          />
          <View
            style={styles.rightLookSurface}
            pointerEvents={
              interactionBlocked || externalTouchCoordinator ? 'none' : 'auto'
            }
            collapsable={false}
            onLayout={handleLookSurfaceLayout}
            onTouchStart={
              externalTouchCoordinator ? undefined : handleLookTouchStart
            }
            onTouchMove={
              externalTouchCoordinator ? undefined : handleLookTouchMove
            }
            onTouchEnd={
              externalTouchCoordinator ? undefined : handleLookTouchEnd
            }
            onTouchCancel={
              externalTouchCoordinator ? undefined : handleLookTouchCancel
            }
            testID="gameplay-camera-gesture-layer"
          />
          {!isViewportFrameReady ? (
            <View
              pointerEvents="none"
              collapsable={false}
              style={styles.initializingOverlay}
              testID="viewport-initializing-overlay"
            >
              <ActivityIndicator size="small" color={COLORS.cyan} />
              <Text style={styles.initializingLabel}>
                {hasEverRenderedFrameRef.current
                  ? 'RESTORING 3D VIEWPORT...'
                  : 'PREPARING 3D VIEWPORT...'}
              </Text>
            </View>
          ) : null}
          {children ? (
            <View
              pointerEvents="box-none"
              collapsable={false}
              style={styles.viewportOverlay}
            >
              {children}
            </View>
          ) : null}
        </>
      ) : (
        <View style={styles.errorOverlay} testID="viewport-error-fallback">
          <View style={styles.errorCard}>
            <Text style={styles.errorHeading}>3D VIEWPORT UNAVAILABLE</Text>
            <Text style={styles.errorBody}>{viewportError}</Text>
            <View style={styles.errorActions}>
              <Button
                variant="primary"
                size="md"
                onPress={handleRetryViewport}
                testID="viewport-retry-btn"
              >
                Retry Viewport
              </Button>
              {typeof onReturnToSandbox === 'function' ? (
                <Button
                  variant="secondary"
                  size="md"
                  onPress={onReturnToSandbox}
                  testID="viewport-return-sandbox-btn"
                >
                  Sandbox Config
                </Button>
              ) : null}
              {typeof onExitToMenu === 'function' ? (
                <Button
                  variant="secondary"
                  size="md"
                  onPress={onExitToMenu}
                  testID="viewport-exit-menu-btn"
                >
                  Return to Menu
                </Button>
              ) : null}
            </View>
          </View>
        </View>
      )}
    </View>
  );
});

const MemoizedNativeGameplayViewport = memo(NativeGameplayViewport);
MemoizedNativeGameplayViewport.displayName = 'NativeGameplayViewport';

export default MemoizedNativeGameplayViewport;

const styles = StyleSheet.create({
  container: {
    flex: 1,
    width: '100%',
    height: '100%',
    position: 'relative',
    backgroundColor: RENDERER_DEFAULTS.backgroundColorCss,
    overflow: 'hidden',
  },
  glSurface: {
    flex: 1,
    width: '100%',
    height: '100%',
  },
  rightLookSurface: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: `${Math.round(RIGHT_LOOK_REGION_LEFT_RATIO * 100)}%`,
    zIndex: 1,
    backgroundColor: 'transparent',
  },
  viewportOverlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    zIndex: 10,
  },
  initializingOverlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    zIndex: 5,
    alignItems: 'center',
    justifyContent: 'center',
    gap: SPACING[3],
    backgroundColor: RENDERER_DEFAULTS.backgroundColorCss,
  },
  initializingLabel: {
    fontFamily: FONT_FAMILIES.mono.semiBold,
    fontSize: TYPOGRAPHY.sizes.xs,
    letterSpacing: 1.4,
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  errorOverlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    alignItems: 'center',
    justifyContent: 'center',
    padding: SPACING[6],
    backgroundColor: COLORS.bgDeep,
  },
  errorCard: {
    width: '100%',
    maxWidth: 440,
    padding: SPACING[5],
    borderRadius: RADII.md,
    backgroundColor: COLORS.bgChamber,
    borderWidth: 1,
    borderColor: COLORS.borderStone,
    gap: SPACING[3],
  },
  errorHeading: {
    fontFamily: FONT_FAMILIES.display.bold,
    fontSize: TYPOGRAPHY.sizes.base,
    letterSpacing: 1.4,
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  errorBody: {
    fontFamily: FONT_FAMILIES.body.regular,
    fontSize: TYPOGRAPHY.sizes.sm,
    lineHeight: 20,
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  errorActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACING[3],
    marginTop: SPACING[1],
  },
});
