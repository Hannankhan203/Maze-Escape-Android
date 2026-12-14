import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AppState,
  BackHandler,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import CenterCrosshair from '../components/game/CenterCrosshair';
import { resolveCrosshairVisibility } from '../components/game/centerCrosshairState';
import FlashlightIndicator from '../components/game/FlashlightIndicator';
import Minimap3D from '../components/game/Minimap3D';
import NativeGameplayViewport from '../components/game/NativeGameplayViewport';
import PauseScreen from '../components/game/PauseScreen';
import StaminaIndicator from '../components/game/StaminaIndicator';
import VirtualJoystick from '../components/game/VirtualJoystick';
import {
  combineMovementInput,
  createTouchControlRouter,
  DEFAULT_JOYSTICK_BASE_SIZE,
  DEFAULT_JOYSTICK_DEADZONE,
  DEFAULT_JOYSTICK_MAX_RADIUS,
  DEFAULT_JOYSTICK_THUMB_SIZE,
  NEUTRAL_MOVEMENT_INPUT,
  resolveTouchControlsEnabled,
  RIGHT_LOOK_REGION_LEFT_RATIO,
} from '../components/game/touchControlUtils';
import { useSettingsOptional } from '../context/SettingsContext';
import { useAudioEngine } from '../game/audio/useAudioEngine';
import { useAutosaveOptional } from '../game/engine/AutosaveContext';
import {
  buildLiveGameplaySaveState,
  buildPersistenceSnapshotFromRestoredState,
  createAndroidRestorationAdapters,
  createInitialAndroidSessionProgress,
} from '../game/engine/androidCloudSaveAdapters';
import {
  createSavedBaseline,
  hasUnsavedSessionProgress,
} from '../game/engine/unsavedProgress';
import {
  CAMERA_MODES,
  DEFAULT_CAMERA_MODE,
  DEFAULT_RENDER_QUALITY_PRESET,
  RENDERER_DEFAULTS,
  normalizeCameraMode,
  resolveRenderConfig,
} from '../game/three/renderConfig';
import {
  FLARE_FEEDBACK_TYPES,
  MAX_FLARE_AMMO,
  STARTING_FLARE_AMMO,
  WEAPON_SLOTS,
  WEAPON_STATES,
  computeFlareReserveAmmo,
} from '../game/mechanics/flareGunConfig';
import {
  BATTERY_HUD_LEVELS,
  HIDING_LEAK_PROMPT,
  buildFlashlightHudSnapshot,
} from '../game/mechanics/flashlightConfig';
import { createRunTimer } from '../game/mechanics/runTimer';
import { buildStaminaHudSnapshot } from '../game/three/staminaHudUtils';
import { createMazeSceneData } from '../game/world/mazeSceneModel';
import {
  COLORS,
  FONT_FAMILIES,
  FONT_WEIGHTS,
  RADII,
  SPACING,
} from '../theme/tokens';
import { normalizeBindingKeyToken } from '../utils/persistence';

const SPRINT_BUTTON_SIZE = 58;
const SPRINT_HIT_PADDING = 8;
const TORCH_BUTTON_SIZE = 48;
const JOYSTICK_HIT_PADDING = 14;
const WEAPON_FEEDBACK_DURATION_MS = 1500;
const EMPTY_ARRAY = Object.freeze([]);

function buildInitialWeaponHud(sourceState = null) {
  const maxFlareAmmo =
    Number.isInteger(sourceState?.maxFlareAmmo) && sourceState.maxFlareAmmo > 0
      ? Math.min(MAX_FLARE_AMMO, sourceState.maxFlareAmmo)
      : MAX_FLARE_AMMO;
  const flareAmmo =
    Number.isInteger(sourceState?.flareAmmo) && sourceState.flareAmmo >= 0
      ? Math.min(maxFlareAmmo, sourceState.flareAmmo)
      : Math.min(maxFlareAmmo, STARTING_FLARE_AMMO);
  const chamberLoaded =
    typeof sourceState?.chamberLoaded === 'boolean'
      ? flareAmmo > 0 && sourceState.chamberLoaded
      : flareAmmo > 0;
  return {
    equippedSlot: WEAPON_SLOTS.EMPTY_HANDS,
    state: WEAPON_STATES.EMPTY_HANDS,
    flareAmmo,
    maxFlareAmmo,
    reserveAmmo: computeFlareReserveAmmo(flareAmmo, chamberLoaded),
    chamberLoaded,
    isAiming: false,
    aimWeight: 0,
    isReloading: false,
    reloadProgress: 0,
    canFire: false,
    canReload: false,
  };
}

/**
 * Full-screen landscape gameplay viewport host for THE ABYSS Android.
 *
 * Hosts the native 3D viewport, bottom-left VirtualJoystick, bottom-right
 * dedicated Sprint hold control, isolated right-side camera-look surface via
 * a unified identifier-tracked multi-touch router (including sprint-to-look
 * handoff), and Pause/Settings/Save/Auth overlays.
 */
export default function GameplayScreen({
  reducedMotion = false,
  isTransitioning = false,
  isExternalOverlayOpen = false,
  initialLevel = 1,
  initialSeed = undefined,
  initialBaseSeed = undefined,
  mazeSceneData: externalMazeSceneData = null,
  restoredSavePayload = null,
  isSandbox = false,
  onRestartNewSeed = null,
  onReturnToSandbox = null,
  onViewportReady = null,
  onViewportError = null,
  onExitToMenu = null,
  onOpenAuthModal = null,
}) {
  const insets = useSafeAreaInsets();
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const settingsContext = useSettingsOptional();
  const retryCloudSync = settingsContext?.retryCloudSync ?? null;
  const flushCloudSync = settingsContext?.flushCloudSync ?? null;
  const autosaveContext = useAutosaveOptional();
  const {
    startPauseAmbience,
    stopPauseAmbience,
    playFlashlightToggleCue,
  } = useAudioEngine();

  const persistedCameraMode = normalizeCameraMode(
    settingsContext?.gameplay?.cameraMode,
    DEFAULT_CAMERA_MODE
  );
  const [cameraMode, setCameraMode] = useState(() => persistedCameraMode);
  const cameraModeRef = useRef(cameraMode);
  cameraModeRef.current = cameraMode;
  const persistedCameraModeRef = useRef(persistedCameraMode);
  const prevPersistedCameraModeRef = useRef(persistedCameraMode);
  persistedCameraModeRef.current = persistedCameraMode;
  const updateSettingFnRef = useRef(settingsContext?.updateSetting || null);
  updateSettingFnRef.current = settingsContext?.updateSetting || null;

  const [isPauseMenuOpen, setIsPauseMenuOpen] = useState(false);
  const isPauseMenuOpenRef = useRef(isPauseMenuOpen);
  isPauseMenuOpenRef.current = isPauseMenuOpen;
  const [isSprintPressed, setIsSprintPressed] = useState(false);
  const [staminaHud, setStaminaHud] = useState(() => buildStaminaHudSnapshot());
  const [flashlightHud, setFlashlightHud] = useState(() =>
    buildFlashlightHudSnapshot(
      restoredSavePayload?.gameState
        ? {
            active: false,
            battery: restoredSavePayload.gameState.battery,
            maxBattery: restoredSavePayload.gameState.maxBattery,
          }
        : null
    )
  );
  const prevFlashlightActiveRef = useRef(flashlightHud.active);
  const [weaponHud, setWeaponHud] = useState(() =>
    buildInitialWeaponHud(restoredSavePayload?.gameState || null)
  );
  const [specialCameraState, setSpecialCameraState] = useState(null);
  const [weaponFeedbackMessage, setWeaponFeedbackMessage] = useState(null);
  const [isAppActive, setIsAppActive] = useState(
    () => !AppState.currentState || AppState.currentState === 'active'
  );
  const [viewportSessionKey, setViewportSessionKey] = useState(0);
  const [runId, setRunId] = useState(1);

  // Lazily create or restore the maze scene data once per gameplay session so
  // re-renders, resizes, settings changes, and GL recovery reuse the exact maze
  // while Restart or Cloud Save Load explicitly swaps the active session.
  const [sessionMazeSceneData, setSessionMazeSceneData] = useState(() => {
    if (restoredSavePayload?.gameState?.maze) {
      return createMazeSceneData({ maze: restoredSavePayload.gameState.maze });
    }
    if (externalMazeSceneData) {
      return externalMazeSceneData;
    }
    return createMazeSceneData({
      level: initialLevel,
      ...(initialSeed !== undefined ? { seed: initialSeed } : {}),
      ...(initialBaseSeed !== undefined ? { baseSeed: initialBaseSeed } : {}),
    });
  });

  const [initialPersistenceSnapshot, setInitialPersistenceSnapshot] = useState(
    () =>
      restoredSavePayload
        ? buildPersistenceSnapshotFromRestoredState(restoredSavePayload)
        : null
  );

  const [sessionProgress, setSessionProgress] = useState(() => {
    if (restoredSavePayload?.gameState) {
      return {
        ...createInitialAndroidSessionProgress(sessionMazeSceneData),
        ...restoredSavePayload.gameState,
      };
    }
    return createInitialAndroidSessionProgress(sessionMazeSceneData);
  });

  const [savedBaseline, setSavedBaseline] = useState(() =>
    restoredSavePayload?.gameState
      ? createSavedBaseline({
          gameState: restoredSavePayload.gameState,
          elapsedMs: restoredSavePayload.playtimeMs || 0,
        })
      : null
  );

  const runTimerRef = useRef(null);
  if (!runTimerRef.current) {
    const timer = createRunTimer();
    if (restoredSavePayload?.playtimeMs) {
      timer.reset(restoredSavePayload.playtimeMs);
    }
    runTimerRef.current = timer;
  }

  const activeMazeSceneData = sessionMazeSceneData;

  const renderConfig = useMemo(() => {
    const graphics = settingsContext?.graphics;
    const gameplay = settingsContext?.gameplay;
    const controls = settingsContext?.controls;

    return resolveRenderConfig({
      qualityPreset: graphics?.qualityPreset ?? DEFAULT_RENDER_QUALITY_PRESET,
      antialias: graphics?.antialias,
      fogEnabled: graphics?.volumetricFog,
      particlesEnabled: graphics?.particlesEnabled,
      highContrast: graphics?.highContrast,
      fieldOfView: gameplay?.fieldOfView,
      reducedMotion: Boolean(reducedMotion || gameplay?.reducedMotion),
      mouseSensitivity: controls?.mouseSensitivity,
      touchLookSensitivity: controls?.touchLookSensitivity,
      invertY: controls?.invertY,
      cameraMode,
      thirdPersonCameraMode: gameplay?.thirdPersonCameraMode,
    });
  }, [
    cameraMode,
    reducedMotion,
    settingsContext?.graphics?.qualityPreset,
    settingsContext?.graphics?.antialias,
    settingsContext?.graphics?.volumetricFog,
    settingsContext?.graphics?.particlesEnabled,
    settingsContext?.graphics?.highContrast,
    settingsContext?.gameplay?.fieldOfView,
    settingsContext?.gameplay?.reducedMotion,
    settingsContext?.gameplay?.thirdPersonCameraMode,
    settingsContext?.controls?.mouseSensitivity,
    settingsContext?.controls?.touchLookSensitivity,
    settingsContext?.controls?.invertY,
  ]);

  const showTouchControls = useMemo(
    () =>
      resolveTouchControlsEnabled(settingsContext?.controls?.touchControls, {
        platformOS: Platform.OS,
      }),
    [settingsContext?.controls?.touchControls]
  );

  const viewportBridgeRef = useRef(null);
  const minimapRef = useRef(null);
  const joystickRef = useRef(null);
  const coordinatorRef = useRef(null);
  const coordinatorWindowOriginRef = useRef({ x: 0, y: 0 });
  const coordinatorSizeRef = useRef({ width: 0, height: 0 });
  const joystickLayoutRef = useRef(null);
  const sprintLayoutRef = useRef(null);
  const weaponFeedbackTimerRef = useRef(null);

  const movementInputRef = useRef({ ...NEUTRAL_MOVEMENT_INPUT });
  const joystickVectorRef = useRef({ forward: 0, strafe: 0 });
  const sprintHeldRef = useRef(false);

  const syncCombinedMovementInput = useCallback(() => {
    const combined = combineMovementInput(
      joystickVectorRef.current,
      sprintHeldRef.current
    );

    if (movementInputRef.current && typeof movementInputRef.current === 'object') {
      movementInputRef.current.forward = combined.forward;
      movementInputRef.current.strafe = combined.strafe;
      movementInputRef.current.sprint = combined.sprint;
    }

    viewportBridgeRef.current?.setMovementInput?.(combined);
  }, []);

  const handleJoystickChange = useCallback(
    (nextVector) => {
      joystickVectorRef.current = {
        forward: nextVector?.forward ?? 0,
        strafe: nextVector?.strafe ?? 0,
      };
      syncCombinedMovementInput();
    },
    [syncCombinedMovementInput]
  );

  const setSprintHeld = useCallback(
    (held) => {
      const nextHeld = Boolean(held);
      if (sprintHeldRef.current !== nextHeld) {
        sprintHeldRef.current = nextHeld;
        setIsSprintPressed(nextHeld);
      }
      syncCombinedMovementInput();
    },
    [syncCombinedMovementInput]
  );

  const resetAllControlInputs = useCallback(() => {
    joystickVectorRef.current = { forward: 0, strafe: 0 };
    if (sprintHeldRef.current) {
      sprintHeldRef.current = false;
      setIsSprintPressed(false);
    }

    if (movementInputRef.current && typeof movementInputRef.current === 'object') {
      movementInputRef.current.forward = 0;
      movementInputRef.current.strafe = 0;
      movementInputRef.current.sprint = false;
    }

    joystickRef.current?.reset?.();
    viewportBridgeRef.current?.resetMovementInput?.();
    viewportBridgeRef.current?.resetCameraGesture?.();
  }, []);

  const touchRouter = useMemo(
    () =>
      createTouchControlRouter({
        onJoystickStart: (point) => {
          joystickRef.current?.handleTouchStartPoint?.(point);
        },
        onJoystickMove: (point) => {
          joystickRef.current?.handleTouchMovePoint?.(point);
        },
        onJoystickReset: () => {
          joystickVectorRef.current = { forward: 0, strafe: 0 };
          joystickRef.current?.reset?.();
          syncCombinedMovementInput();
        },
        onSprintStart: () => {
          setSprintHeld(true);
        },
        onSprintReset: () => {
          setSprintHeld(false);
        },
        onLookStart: (point) => {
          viewportBridgeRef.current?.beginLookTouch?.(
            point.identifier,
            point.x,
            point.y
          );
        },
        onLookMove: (point) => {
          viewportBridgeRef.current?.moveLookTouch?.(
            point.identifier,
            point.x,
            point.y
          );
        },
        onLookReset: () => {
          viewportBridgeRef.current?.resetCameraGesture?.();
        },
      }),
    [setSprintHeld, syncCombinedMovementInput]
  );

  const updateControlBoundsInRouter = useCallback(() => {
    const jLayout = joystickLayoutRef.current;
    const sLayout = sprintLayoutRef.current;

    if (jLayout && jLayout.width > 0 && jLayout.height > 0) {
      const centerX = jLayout.x + jLayout.width / 2;
      const centerY = jLayout.y + jLayout.height / 2;
      const hitRadius =
        Math.max(jLayout.width, jLayout.height) / 2 + JOYSTICK_HIT_PADDING;

      joystickRef.current?.setCenterCoordinates?.(centerX, centerY);
      touchRouter.setBounds({
        joystick: {
          x: jLayout.x,
          y: jLayout.y,
          width: jLayout.width,
          height: jLayout.height,
          centerX,
          centerY,
          hitRadius,
        },
      });
    } else {
      touchRouter.setBounds({ joystick: null });
    }

    if (sLayout && sLayout.width > 0 && sLayout.height > 0) {
      touchRouter.setBounds({
        sprint: {
          x: sLayout.x,
          y: sLayout.y,
          width: sLayout.width,
          height: sLayout.height,
          padding: SPRINT_HIT_PADDING,
          handoffPadding: SPRINT_HIT_PADDING,
        },
      });
    } else {
      touchRouter.setBounds({ sprint: null });
    }
  }, [touchRouter]);

  const refreshCoordinatorOrigin = useCallback(() => {
    const node = coordinatorRef.current;
    if (!node) return;

    if (Platform.OS === 'web') {
      if (typeof node.measureInWindow === 'function') {
        node.measureInWindow((wx, wy) => {
          if (Number.isFinite(wx) && Number.isFinite(wy)) {
            const scrollX =
              typeof window !== 'undefined' && Number.isFinite(window.scrollX)
                ? window.scrollX
                : 0;
            const scrollY =
              typeof window !== 'undefined' && Number.isFinite(window.scrollY)
                ? window.scrollY
                : 0;
            coordinatorWindowOriginRef.current = {
              x: wx + scrollX,
              y: wy + scrollY,
            };
          }
        });
      }
      return;
    }

    // Native touch.pageX / touch.pageY are reported in RootReactView coordinates
    // (without Android ReactSurfaceView viewportOffset / status-bar inset shift).
    // view.measure() uses includeViewportOffset = false in Fabric/Paper so its
    // (pageX, pageY) shares the exact coordinate space as touch.pageX/pageY.
    if (typeof node.measure === 'function') {
      node.measure((_x, _y, _width, _height, pageX, pageY) => {
        if (Number.isFinite(pageX) && Number.isFinite(pageY)) {
          coordinatorWindowOriginRef.current = { x: pageX, y: pageY };
        }
      });
    }
  }, []);

  const handleCoordinatorLayout = useCallback(
    (event) => {
      const layout = event?.nativeEvent?.layout;
      if (layout && layout.width > 0 && layout.height > 0) {
        coordinatorSizeRef.current = {
          width: layout.width,
          height: layout.height,
        };
        touchRouter.setBounds({
          look: {
            x: layout.width * RIGHT_LOOK_REGION_LEFT_RATIO,
            y: 0,
            width: layout.width * (1 - RIGHT_LOOK_REGION_LEFT_RATIO),
            height: layout.height,
          },
        });
      }

      refreshCoordinatorOrigin();
    },
    [refreshCoordinatorOrigin, touchRouter]
  );

  const handleLookRegionLayout = useCallback(
    (bounds) => {
      if (bounds && bounds.width > 0 && bounds.height > 0) {
        touchRouter.setBounds({ look: bounds });
      }
    },
    [touchRouter]
  );

  const handleJoystickLayout = useCallback(
    (event) => {
      const layout = event?.nativeEvent?.layout;
      if (!layout) return;
      joystickLayoutRef.current = {
        x: layout.x,
        y: layout.y,
        width: layout.width,
        height: layout.height,
      };
      updateControlBoundsInRouter();
      refreshCoordinatorOrigin();
    },
    [refreshCoordinatorOrigin, updateControlBoundsInRouter]
  );

  const handleSprintLayout = useCallback(
    (event) => {
      const layout = event?.nativeEvent?.layout;
      if (!layout) return;
      sprintLayoutRef.current = {
        x: layout.x,
        y: layout.y,
        width: layout.width,
        height: layout.height,
      };
      updateControlBoundsInRouter();
      refreshCoordinatorOrigin();
    },
    [refreshCoordinatorOrigin, updateControlBoundsInRouter]
  );

  const getPointerOriginOffset = useCallback(() => {
    const origin = coordinatorWindowOriginRef.current;
    if (origin && (origin.x !== 0 || origin.y !== 0)) {
      return origin;
    }
    return null;
  }, []);

  const handleCoordinatorTouchStart = useCallback(
    (event) => {
      touchRouter.handleTouchesStart(
        event?.nativeEvent?.changedTouches,
        getPointerOriginOffset()
      );
    },
    [getPointerOriginOffset, touchRouter]
  );

  const handleCoordinatorTouchMove = useCallback(
    (event) => {
      touchRouter.handleTouchesMove(
        event?.nativeEvent?.changedTouches,
        event?.nativeEvent?.touches,
        getPointerOriginOffset()
      );
    },
    [getPointerOriginOffset, touchRouter]
  );

  const handleCoordinatorTouchEnd = useCallback(
    (event) => {
      touchRouter.handleTouchesEnd(
        event?.nativeEvent?.changedTouches,
        event?.nativeEvent?.touches
      );
    },
    [touchRouter]
  );

  const handleCoordinatorTouchCancel = useCallback(
    (event) => {
      touchRouter.handleTouchesCancel(
        event?.nativeEvent?.changedTouches,
        event?.nativeEvent?.touches
      );
    },
    [touchRouter]
  );

  // Desktop Web mouse drag fallback so browser previews can look/drag cleanly
  // without interfering with native multi-touch on Android/iOS.
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') {
      return undefined;
    }

    const handleWindowMouseMove = (domEvent) => {
      if ((domEvent.buttons & 1) !== 1) return;
      touchRouter.handleTouchesMove(
        [
          {
            identifier: '__mouse__',
            pageX: domEvent.pageX,
            pageY: domEvent.pageY,
          },
        ],
        null,
        coordinatorWindowOriginRef.current
      );
    };

    const handleWindowMouseUp = (domEvent) => {
      touchRouter.handleTouchesEnd(
        [
          {
            identifier: '__mouse__',
            pageX: domEvent.pageX,
            pageY: domEvent.pageY,
          },
        ],
        null
      );
    };

    window.addEventListener('mousemove', handleWindowMouseMove);
    window.addEventListener('mouseup', handleWindowMouseUp);
    return () => {
      window.removeEventListener('mousemove', handleWindowMouseMove);
      window.removeEventListener('mouseup', handleWindowMouseUp);
    };
  }, [touchRouter]);

  const handleWebMouseDown = useCallback(
    (event) => {
      if (Platform.OS !== 'web') return;
      const nativeEvent = event?.nativeEvent;
      if (!nativeEvent || nativeEvent.button !== 0) return;
      touchRouter.handleTouchesStart(
        [
          {
            identifier: '__mouse__',
            pageX: nativeEvent.pageX,
            pageY: nativeEvent.pageY,
          },
        ],
        coordinatorWindowOriginRef.current
      );
    },
    [touchRouter]
  );

  const clearWeaponFeedback = useCallback(() => {
    if (weaponFeedbackTimerRef.current) {
      clearTimeout(weaponFeedbackTimerRef.current);
      weaponFeedbackTimerRef.current = null;
    }
    setWeaponFeedbackMessage(null);
  }, []);

  const handleOpenPause = useCallback(() => {
    if (isTransitioning || isPauseMenuOpenRef.current) return;
    touchRouter.resetAll();
    resetAllControlInputs();
    viewportBridgeRef.current?.setWeaponAiming?.(false);
    clearWeaponFeedback();
    setIsPauseMenuOpen(true);
  }, [clearWeaponFeedback, isTransitioning, resetAllControlInputs, touchRouter]);

  const handleResume = useCallback(() => {
    setIsPauseMenuOpen(false);
  }, []);

  const handleRestart = useCallback(() => {
    touchRouter.resetAll();
    resetAllControlInputs();
    viewportBridgeRef.current?.setWeaponAiming?.(false);
    clearWeaponFeedback();

    const meta = activeMazeSceneData?.metadata || {};
    const restartedMazeData = createMazeSceneData({
      level: meta.level ?? initialLevel,
      seed: meta.seed,
      baseSeed: meta.baseSeed,
    });

    setSessionMazeSceneData(restartedMazeData);
    setInitialPersistenceSnapshot(null);
    setSessionProgress(createInitialAndroidSessionProgress(restartedMazeData));
    setSavedBaseline(null);
    runTimerRef.current?.reset(0);
    setSpecialCameraState(null);
    setStaminaHud(buildStaminaHudSnapshot());
    setFlashlightHud(buildFlashlightHudSnapshot());
    prevFlashlightActiveRef.current = false;
    setWeaponHud(buildInitialWeaponHud());
    setViewportSessionKey((prev) => prev + 1);
    setRunId((prev) => prev + 1);
    setIsPauseMenuOpen(false);
  }, [
    activeMazeSceneData,
    clearWeaponFeedback,
    initialLevel,
    resetAllControlInputs,
    touchRouter,
  ]);

  const handleApplyRestoredSave = useCallback(
    (restoredData) => {
      if (!restoredData?.gameState?.maze) {
        return null;
      }

      touchRouter.resetAll();
      resetAllControlInputs();
      viewportBridgeRef.current?.setWeaponAiming?.(false);
      clearWeaponFeedback();

      const nextMazeSceneData = createMazeSceneData({
        maze: restoredData.gameState.maze,
      });
      const nextPersistence =
        buildPersistenceSnapshotFromRestoredState(restoredData);
      const nextProgress = {
        ...createInitialAndroidSessionProgress(nextMazeSceneData),
        ...restoredData.gameState,
      };
      const restoredElapsedMs = Math.max(
        0,
        Math.round(Number(restoredData.playtimeMs) || 0)
      );

      setSessionMazeSceneData(nextMazeSceneData);
      setInitialPersistenceSnapshot(nextPersistence);
      setSessionProgress(nextProgress);
      setSavedBaseline(
        createSavedBaseline({
          gameState: nextProgress,
          elapsedMs: restoredElapsedMs,
        })
      );
      runTimerRef.current?.reset(restoredElapsedMs);
      setSpecialCameraState(null);
      setStaminaHud(buildStaminaHudSnapshot());
      setFlashlightHud(
        buildFlashlightHudSnapshot({
          active: false,
          battery: nextProgress.battery,
          maxBattery: nextProgress.maxBattery,
        })
      );
      prevFlashlightActiveRef.current = false;
      setWeaponHud(buildInitialWeaponHud(nextProgress));
      setViewportSessionKey((prev) => prev + 1);
      setRunId((prev) => prev + 1);
      setIsPauseMenuOpen(false);
      return nextProgress;
    },
    [clearWeaponFeedback, resetAllControlInputs, touchRouter]
  );

  const restorationAdapters = useMemo(
    () =>
      createAndroidRestorationAdapters({
        onApplyRestoredSave: handleApplyRestoredSave,
      }),
    [handleApplyRestoredSave]
  );

  const getSaveSnapshot = useCallback(() => {
    const playerSnapshot = viewportBridgeRef.current?.getPlayerState?.() || null;
    const liveWeapon = viewportBridgeRef.current?.getWeaponState?.() || weaponHud;
    const liveFlashlight =
      viewportBridgeRef.current?.getFlashlightState?.() || flashlightHud;
    const elapsedMs = runTimerRef.current ? runTimerRef.current.getElapsedMs() : 0;
    const gameState = buildLiveGameplaySaveState({
      mazeSceneData: activeMazeSceneData,
      playerSnapshot,
      weaponState: liveWeapon,
      flashlightState: liveFlashlight,
      sessionProgress,
      playtimeMs: elapsedMs,
    });
    return {
      gameState,
      playtimeMs: elapsedMs,
      score: gameState.cumulativeScore ?? 0,
    };
  }, [activeMazeSceneData, flashlightHud, sessionProgress, weaponHud]);

  const handleSaveCompleted = useCallback(
    (saveResult, baseline = null) => {
      if (baseline && typeof baseline.fingerprint === 'string') {
        setSavedBaseline(baseline);
        return;
      }
      const fallbackSnapshot = getSaveSnapshot();
      const savedState =
        saveResult?.document?.gameState ||
        saveResult?.gameState ||
        fallbackSnapshot?.gameState;
      const savedElapsed =
        saveResult?.document?.metadata?.playtimeMs ??
        saveResult?.metadata?.playtimeMs ??
        saveResult?.playtimeMs ??
        fallbackSnapshot?.playtimeMs ??
        (runTimerRef.current ? runTimerRef.current.getElapsedMs() : 0);
      if (savedState) {
        setSavedBaseline(
          createSavedBaseline({
            gameState: savedState,
            elapsedMs: savedElapsed,
            liveBattery: savedState?.battery,
            liveChamberLoaded: savedState?.chamberLoaded,
          })
        );
      }
    },
    [getSaveSnapshot]
  );

  const handleExitToMenu = useCallback(() => {
    touchRouter.resetAll();
    resetAllControlInputs();
    viewportBridgeRef.current?.setWeaponAiming?.(false);
    clearWeaponFeedback();
    stopPauseAmbience();
    setIsPauseMenuOpen(false);
    if (typeof onExitToMenu === 'function') {
      onExitToMenu();
    }
  }, [
    clearWeaponFeedback,
    onExitToMenu,
    resetAllControlInputs,
    stopPauseAmbience,
    touchRouter,
  ]);

  const handleStaminaChange = useCallback((nextStaminaSnapshot) => {
    if (!nextStaminaSnapshot || typeof nextStaminaSnapshot !== 'object') {
      return;
    }
    setStaminaHud(nextStaminaSnapshot);
  }, []);

  const handleFlashlightChange = useCallback(
    (nextFlashlightSnapshot) => {
      if (
        !nextFlashlightSnapshot ||
        typeof nextFlashlightSnapshot !== 'object'
      ) {
        return;
      }
      const nextActive = Boolean(nextFlashlightSnapshot.active);
      const prevActive = prevFlashlightActiveRef.current;
      prevFlashlightActiveRef.current = nextActive;
      setFlashlightHud(nextFlashlightSnapshot);

      if (
        (nextFlashlightSnapshot.reason === 'manual' ||
          nextFlashlightSnapshot.reason === 'depleted') &&
        prevActive !== nextActive
      ) {
        playFlashlightToggleCue(nextActive);
      }
    },
    [playFlashlightToggleCue]
  );

  const handleWeaponStateChange = useCallback((nextWeaponSnapshot) => {
    if (!nextWeaponSnapshot || typeof nextWeaponSnapshot !== 'object') {
      return;
    }
    setWeaponHud(nextWeaponSnapshot);
  }, []);

  const handleSpecialCameraStateChange = useCallback((nextSpecialState) => {
    setSpecialCameraState(
      nextSpecialState && typeof nextSpecialState === 'object'
        ? nextSpecialState
        : null
    );
  }, []);

  const handleViewportCameraModeChange = useCallback((nextMode) => {
    const normalized = normalizeCameraMode(nextMode, DEFAULT_CAMERA_MODE);
    setCameraMode(normalized);
    if (
      updateSettingFnRef.current &&
      persistedCameraModeRef.current !== normalized
    ) {
      updateSettingFnRef.current('gameplay', 'cameraMode', normalized);
    }
  }, []);

  const handleMinimapFrame = useCallback((frameData) => {
    minimapRef.current?.syncFrame?.(frameData);
  }, []);

  const handleWeaponFeedback = useCallback((feedback) => {
    if (!feedback || typeof feedback !== 'object') {
      return;
    }
    let nextMessage = null;
    if (feedback.type === FLARE_FEEDBACK_TYPES.BLOCKED_BY_WALL) {
      nextMessage = 'MUZZLE BLOCKED';
    } else if (feedback.type === FLARE_FEEDBACK_TYPES.BLOCKED_HIDING) {
      nextMessage = 'UNAVAILABLE WHILE HIDING';
    } else if (feedback.type === FLARE_FEEDBACK_TYPES.BLOCKED_HAZARD) {
      nextMessage = 'HANDS BUSY';
    } else if (feedback.type === FLARE_FEEDBACK_TYPES.EMPTY) {
      nextMessage = 'NO FLARES LEFT';
    } else if (feedback.type === FLARE_FEEDBACK_TYPES.NEEDS_RELOAD) {
      nextMessage = 'RELOAD REQUIRED';
    } else if (feedback.type === FLARE_FEEDBACK_TYPES.RELOAD_CANCELED) {
      nextMessage = 'RELOAD CANCELED';
    }

    if (!nextMessage) {
      return;
    }

    if (weaponFeedbackTimerRef.current) {
      clearTimeout(weaponFeedbackTimerRef.current);
      weaponFeedbackTimerRef.current = null;
    }
    setWeaponFeedbackMessage(nextMessage);
    weaponFeedbackTimerRef.current = setTimeout(() => {
      weaponFeedbackTimerRef.current = null;
      setWeaponFeedbackMessage(null);
    }, WEAPON_FEEDBACK_DURATION_MS);
  }, []);

  const handleViewportContextLost = useCallback(() => {
    touchRouter.resetAll();
    resetAllControlInputs();
    clearWeaponFeedback();
    setSpecialCameraState(null);
    setStaminaHud(buildStaminaHudSnapshot());
    setWeaponHud(buildInitialWeaponHud());
  }, [clearWeaponFeedback, resetAllControlInputs, touchRouter]);

  const handleViewportError = useCallback(
    (error) => {
      touchRouter.resetAll();
      resetAllControlInputs();
      clearWeaponFeedback();
      setSpecialCameraState(null);
      setStaminaHud(buildStaminaHudSnapshot());
      setFlashlightHud(buildFlashlightHudSnapshot());
      prevFlashlightActiveRef.current = false;
      setWeaponHud(buildInitialWeaponHud());
      if (typeof onViewportError === 'function') {
        onViewportError(error);
      }
    },
    [clearWeaponFeedback, onViewportError, resetAllControlInputs, touchRouter]
  );

  // Intercept Android hardware back button during active gameplay to open Pause.
  // When Pause is already open, return false so PauseScreen handles its own
  // 6-level BackHandler priority chain (ModalPortal -> Busy -> Sub-view -> Resume).
  useEffect(() => {
    if (Platform.OS !== 'android') return undefined;

    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (isTransitioning || isExternalOverlayOpen || isPauseMenuOpen) {
        return false;
      }
      handleOpenPause();
      return true;
    });

    return () => subscription.remove();
  }, [
    handleOpenPause,
    isExternalOverlayOpen,
    isPauseMenuOpen,
    isTransitioning,
  ]);

  // Auto-pause active gameplay and flush settings sync when backgrounded on Android.
  useEffect(() => {
    let isEffectActive = true;
    const subscription = AppState.addEventListener('change', (nextState) => {
      if (!isEffectActive) return;
      const nextActive = nextState === 'active';
      setIsAppActive(nextActive);
      if (!nextActive) {
        touchRouter.resetAll();
        resetAllControlInputs();
        viewportBridgeRef.current?.setWeaponAiming?.(false);
        if (typeof flushCloudSync === 'function') {
          const flushResult = flushCloudSync();
          if (flushResult && typeof flushResult.catch === 'function') {
            flushResult.catch((error) => {
              if (isEffectActive) {
                console.warn(
                  '[GameplayScreen] Cloud settings sync flush failed:',
                  error
                );
              }
            });
          }
        }
        if (!isTransitioning) {
          setIsPauseMenuOpen((prev) => (prev ? prev : true));
        }
      }
    });

    return () => {
      isEffectActive = false;
      if (subscription && typeof subscription.remove === 'function') {
        subscription.remove();
      }
    };
  }, [flushCloudSync, isTransitioning, resetAllControlInputs, touchRouter]);

  const isViewportPaused = Boolean(
    !isTransitioning && (isPauseMenuOpen || isExternalOverlayOpen)
  );
  const isPauseScreenVisible = Boolean(
    isPauseMenuOpen && !isTransitioning && !isExternalOverlayOpen
  );
  const controlsBlocked = Boolean(
    isViewportPaused || isTransitioning || isExternalOverlayOpen || !isAppActive
  );
  const isTorchBlocked = Boolean(
    controlsBlocked || specialCameraState?.isArrivalActive
  );
  const isTouchHudVisible = Boolean(
    showTouchControls &&
      !isTransitioning &&
      !isPauseMenuOpen &&
      !isExternalOverlayOpen
  );

  // Freeze drift-free run timer whenever paused, transitioning, or backgrounded.
  useEffect(() => {
    const timer = runTimerRef.current;
    if (!timer) return;
    if (controlsBlocked) {
      timer.pause();
    } else {
      timer.resume();
    }
  }, [controlsBlocked]);

  // Synchronize Pause Menu ambience and retry pending cloud settings sync on Pause open.
  useEffect(() => {
    if (!isPauseScreenVisible) {
      stopPauseAmbience();
      return undefined;
    }

    let isEffectActive = true;
    startPauseAmbience();

    if (typeof retryCloudSync === 'function') {
      const retryResult = retryCloudSync();
      if (retryResult && typeof retryResult.catch === 'function') {
        retryResult.catch((error) => {
          if (isEffectActive) {
            console.warn(
              '[GameplayScreen] Cloud settings sync retry failed:',
              error
            );
          }
        });
      }
    }

    return () => {
      isEffectActive = false;
    };
  }, [
    isPauseScreenVisible,
    retryCloudSync,
    startPauseAmbience,
    stopPauseAmbience,
  ]);

  useEffect(
    () => () => {
      stopPauseAmbience();
    },
    [stopPauseAmbience]
  );

  useEffect(() => {
    touchRouter.setConfig({
      enabled: !controlsBlocked,
      touchMovementEnabled: showTouchControls,
    });

    if (controlsBlocked) {
      resetAllControlInputs();
      viewportBridgeRef.current?.setWeaponAiming?.(false);
    }

    if (!isTouchHudVisible) {
      joystickLayoutRef.current = null;
      sprintLayoutRef.current = null;
      touchRouter.setBounds({ joystick: null, sprint: null });
    }

    if (!showTouchControls && !controlsBlocked) {
      joystickVectorRef.current = { forward: 0, strafe: 0 };
      if (sprintHeldRef.current) {
        sprintHeldRef.current = false;
        setIsSprintPressed(false);
      }
      if (movementInputRef.current && typeof movementInputRef.current === 'object') {
        movementInputRef.current.forward = 0;
        movementInputRef.current.strafe = 0;
        movementInputRef.current.sprint = false;
      }
      viewportBridgeRef.current?.resetMovementInput?.();
    }
  }, [
    controlsBlocked,
    isTouchHudVisible,
    resetAllControlInputs,
    showTouchControls,
    touchRouter,
  ]);

  useEffect(() => {
    refreshCoordinatorOrigin();
  }, [
    insets.bottom,
    insets.left,
    insets.right,
    insets.top,
    isTouchHudVisible,
    refreshCoordinatorOrigin,
    windowHeight,
    windowWidth,
  ]);

  useEffect(
    () => () => {
      if (weaponFeedbackTimerRef.current) {
        clearTimeout(weaponFeedbackTimerRef.current);
        weaponFeedbackTimerRef.current = null;
      }
      touchRouter.resetAll();
      resetAllControlInputs();
    },
    [resetAllControlInputs, touchRouter]
  );

  const isStaminaHudVisible = Boolean(
    !isTransitioning &&
      !isPauseMenuOpen &&
      !isExternalOverlayOpen &&
      isAppActive
  );

  const isWeaponHudVisible = isStaminaHudVisible;

  const isCrosshairVisible = Boolean(
    resolveCrosshairVisibility({
      controlsEnabled: !controlsBlocked && isAppActive,
      isPaused: isPauseMenuOpen,
      isTransitioning,
    }) && !isExternalOverlayOpen
  );

  useEffect(() => {
    if (isTransitioning) {
      setStaminaHud(buildStaminaHudSnapshot());
    }
  }, [isTransitioning]);

  useEffect(() => {
    if (prevPersistedCameraModeRef.current === persistedCameraMode) {
      return;
    }
    prevPersistedCameraModeRef.current = persistedCameraMode;

    if (cameraModeRef.current === persistedCameraMode) {
      return;
    }

    const bridge = viewportBridgeRef.current;
    if (!bridge || typeof bridge.setCameraMode !== 'function') {
      setCameraMode(persistedCameraMode);
      return;
    }

    bridge.setWeaponAiming?.(false);
    const activeMode = bridge.setCameraMode(persistedCameraMode, {
      immediate: Boolean(isTransitioning),
    });
    setCameraMode(normalizeCameraMode(activeMode, persistedCameraMode));
  }, [isTransitioning, persistedCameraMode]);

  const handleSelectCameraMode = useCallback(
    (nextMode) => {
      if (controlsBlocked) return;
      const normalized = normalizeCameraMode(nextMode, DEFAULT_CAMERA_MODE);
      const bridge = viewportBridgeRef.current;
      if (!bridge || typeof bridge.setCameraMode !== 'function') {
        setCameraMode(normalized);
        if (
          updateSettingFnRef.current &&
          persistedCameraModeRef.current !== normalized
        ) {
          updateSettingFnRef.current('gameplay', 'cameraMode', normalized);
        }
        return;
      }

      bridge.setWeaponAiming?.(false);
      const activeMode = bridge.setCameraMode(normalized);
      const resolvedActive = normalizeCameraMode(activeMode, normalized);
      setCameraMode(resolvedActive);
      if (
        resolvedActive === normalized &&
        updateSettingFnRef.current &&
        persistedCameraModeRef.current !== resolvedActive
      ) {
        updateSettingFnRef.current('gameplay', 'cameraMode', resolvedActive);
      }
    },
    [controlsBlocked]
  );

  const handleToggleFlashlight = useCallback(() => {
    if (isTorchBlocked) return;
    viewportBridgeRef.current?.toggleFlashlight?.();
  }, [isTorchBlocked]);

  const flashlightKeyBinding =
    settingsContext?.controls?.keyBindings?.flashlight || 'l';

  useEffect(() => {
    if (
      Platform.OS !== 'web' ||
      typeof window === 'undefined' ||
      isTorchBlocked
    ) {
      return undefined;
    }

    const boundToken = normalizeBindingKeyToken(flashlightKeyBinding) || 'l';
    const expectedCode =
      boundToken === 'space'
        ? 'Space'
        : boundToken.length === 1 && boundToken >= 'a' && boundToken <= 'z'
          ? `Key${boundToken.toUpperCase()}`
          : null;

    const handleKeyDown = (event) => {
      if (
        !event ||
        event.defaultPrevented ||
        event.repeat ||
        event.metaKey ||
        event.ctrlKey ||
        event.altKey
      ) {
        return;
      }
      const target = event.target;
      if (target && typeof target.tagName === 'string') {
        const tag = target.tagName.toUpperCase();
        if (
          tag === 'INPUT' ||
          tag === 'TEXTAREA' ||
          tag === 'SELECT' ||
          target.isContentEditable
        ) {
          return;
        }
      }
      const normalizedEventKey =
        typeof event.key === 'string'
          ? normalizeBindingKeyToken(event.key)
          : '';
      const keyMatch = Boolean(
        normalizedEventKey && normalizedEventKey === boundToken
      );
      const codeMatch =
        expectedCode && typeof event.code === 'string' && event.code === expectedCode;
      if (keyMatch || codeMatch) {
        handleToggleFlashlight();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [flashlightKeyBinding, handleToggleFlashlight, isTorchBlocked]);

  const wayfinderEnabled = Boolean(
    settingsContext?.gameplay?.wayfinderGuide ?? true
  );
  const wayfinderKeyBinding =
    settingsContext?.controls?.keyBindings?.wayfinder || 'h';
  const isGameOver = Boolean(sessionProgress?.isGameOver);
  const hasWon = Boolean(sessionProgress?.hasWon);
  const isWayfinderKeyBlocked = Boolean(
    controlsBlocked ||
      !wayfinderEnabled ||
      isGameOver ||
      hasWon ||
      showTouchControls
  );

  useEffect(() => {
    if (
      Platform.OS !== 'web' ||
      typeof window === 'undefined' ||
      isWayfinderKeyBlocked
    ) {
      return undefined;
    }

    const boundToken = normalizeBindingKeyToken(wayfinderKeyBinding) || 'h';
    const expectedCode =
      boundToken === 'space'
        ? 'Space'
        : boundToken.length === 1 && boundToken >= 'a' && boundToken <= 'z'
          ? `Key${boundToken.toUpperCase()}`
          : null;

    const handleWayfinderKeyDown = (event) => {
      if (
        !event ||
        event.defaultPrevented ||
        event.repeat ||
        event.metaKey ||
        event.ctrlKey ||
        event.altKey
      ) {
        return;
      }
      const target = event.target;
      if (target && typeof target.tagName === 'string') {
        const tag = target.tagName.toUpperCase();
        if (
          tag === 'INPUT' ||
          tag === 'TEXTAREA' ||
          tag === 'SELECT' ||
          target.isContentEditable
        ) {
          return;
        }
      }
      const normalizedEventKey =
        typeof event.key === 'string'
          ? normalizeBindingKeyToken(event.key)
          : '';
      const keyMatch = Boolean(
        normalizedEventKey && normalizedEventKey === boundToken
      );
      const codeMatch =
        expectedCode &&
        typeof event.code === 'string' &&
        event.code === expectedCode;
      if (keyMatch || codeMatch) {
        minimapRef.current?.triggerHint?.();
      }
    };

    window.addEventListener('keydown', handleWayfinderKeyDown);
    return () => {
      window.removeEventListener('keydown', handleWayfinderKeyDown);
    };
  }, [isWayfinderKeyBlocked, wayfinderKeyBinding]);

  const handleToggleFlareGun = useCallback(() => {
    if (controlsBlocked) return;
    viewportBridgeRef.current?.toggleFlareGun?.();
  }, [controlsBlocked]);

  const handleToggleWeaponAim = useCallback(() => {
    if (controlsBlocked) return;
    const bridge = viewportBridgeRef.current;
    if (!bridge || typeof bridge.setWeaponAiming !== 'function') return;
    const liveWeaponState = bridge.getWeaponState?.();
    const currentlyAiming =
      liveWeaponState && typeof liveWeaponState.isAiming === 'boolean'
        ? liveWeaponState.isAiming
        : weaponHud.isAiming;
    bridge.setWeaponAiming(!currentlyAiming);
  }, [controlsBlocked, weaponHud.isAiming]);

  const handleFireFlareGun = useCallback(() => {
    if (controlsBlocked) return;
    viewportBridgeRef.current?.fireFlareGun?.();
  }, [controlsBlocked]);

  const handleReloadFlareGun = useCallback(() => {
    if (controlsBlocked) return;
    viewportBridgeRef.current?.reloadFlareGun?.();
  }, [controlsBlocked]);

  const topInset = Math.max(insets.top, SPACING[3]);
  const bottomInset = Math.max(insets.bottom, SPACING[4]);
  const leftInset = Math.max(insets.left, SPACING[5]);
  const rightInset = Math.max(insets.right, SPACING[5]);
  const isCompactTopHud = windowWidth > 0 && windowWidth < 480;
  const isFirstPersonActive = cameraMode === CAMERA_MODES.FIRST_PERSON;
  const isFlareEquipped = weaponHud.equippedSlot === WEAPON_SLOTS.FLARE_GUN;
  const isSlotTransitioning =
    weaponHud.state === WEAPON_STATES.DRAWING ||
    weaponHud.state === WEAPON_STATES.HOLSTERING;
  const chamberRoundCount = weaponHud.chamberLoaded ? 1 : 0;
  const ammoReadout = `${chamberRoundCount}+${weaponHud.reserveAmmo}`;
  const torchButtonBottomOffset =
    bottomInset +
    12 +
    (isTouchHudVisible ? SPRINT_BUTTON_SIZE + SPRINT_HIT_PADDING + 10 : 0);
  const torchButtonRightOffset =
    rightInset +
    (isTouchHudVisible
      ? Math.round((SPRINT_BUTTON_SIZE - TORCH_BUTTON_SIZE) / 2)
      : 0);
  const weaponHudBottomOffset = bottomInset + 12;
  const weaponHudRightOffset =
    rightInset +
    (isTouchHudVisible
      ? SPRINT_BUTTON_SIZE + SPRINT_HIT_PADDING + 14
      : TORCH_BUTTON_SIZE + 14);
  const isHidingLeakAlertVisible = Boolean(
    isStaminaHudVisible &&
      specialCameraState?.isHiding &&
      !specialCameraState?.hidingTransitionOnly &&
      specialCameraState?.stealthState?.hidingFlashlightLeak
  );
  const isTorchCritical =
    flashlightHud.level === BATTERY_HUD_LEVELS.CRITICAL;
  const isTorchDisabled = Boolean(
    isTorchBlocked || (!flashlightHud.active && flashlightHud.battery <= 0)
  );
  const activeMinimapMaze = activeMazeSceneData?.maze || null;
  const minimapLevel =
    activeMazeSceneData?.metadata?.level ??
    sessionProgress?.currentLevel ??
    initialLevel;
  const minimapPlayerCell =
    sessionProgress?.playerPos || activeMinimapMaze?.start || null;
  const minimapItems = Array.isArray(sessionProgress?.items)
    ? sessionProgress.items
    : EMPTY_ARRAY;
  const minimapKeycards = Array.isArray(sessionProgress?.keycards)
    ? sessionProgress.keycards
    : EMPTY_ARRAY;
  const minimapEchoPath = Array.isArray(sessionProgress?.echoPath)
    ? sessionProgress.echoPath
    : EMPTY_ARRAY;
  const activeMinimapEffects =
    isGameOver || hasWon ? null : sessionProgress?.activeEffects || null;
  const isMinimapVisible = Boolean(
    activeMinimapMaze &&
      !isTransitioning &&
      !isPauseMenuOpen &&
      !isExternalOverlayOpen &&
      isAppActive
  );
  const minimapBottomOffset = isTouchHudVisible
    ? bottomInset + DEFAULT_JOYSTICK_BASE_SIZE + 16
    : bottomInset;
  const topHudClearance = topInset + (isCompactTopHud ? 70 : 40);
  const availableMinimapHeight =
    windowHeight > 0
      ? Math.max(54, windowHeight - minimapBottomOffset - topHudClearance - 24)
      : null;

  return (
    <View
      style={styles.root}
      collapsable={false}
      testID="gameplay-screen"
    >
      <View
        ref={coordinatorRef}
        style={styles.touchCoordinator}
        collapsable={false}
        onLayout={handleCoordinatorLayout}
        onTouchStart={controlsBlocked ? undefined : handleCoordinatorTouchStart}
        onTouchMove={controlsBlocked ? undefined : handleCoordinatorTouchMove}
        onTouchEnd={controlsBlocked ? undefined : handleCoordinatorTouchEnd}
        onTouchCancel={
          controlsBlocked ? undefined : handleCoordinatorTouchCancel
        }
        onMouseDown={
          Platform.OS === 'web' && !controlsBlocked
            ? handleWebMouseDown
            : undefined
        }
        testID="gameplay-touch-coordinator"
      >
        <NativeGameplayViewport
          key={viewportSessionKey}
          ref={viewportBridgeRef}
          movementInputRef={movementInputRef}
          renderConfig={renderConfig}
          mazeSceneData={activeMazeSceneData}
          initialPersistenceSnapshot={initialPersistenceSnapshot}
          isPaused={isViewportPaused}
          isInteractionDisabled={isTransitioning}
          externalTouchCoordinator
          onLookRegionLayout={handleLookRegionLayout}
          onStaminaChange={handleStaminaChange}
          onFlashlightChange={handleFlashlightChange}
          onWeaponStateChange={handleWeaponStateChange}
          onWeaponFeedback={handleWeaponFeedback}
          onSpecialCameraStateChange={handleSpecialCameraStateChange}
          onCameraModeChange={handleViewportCameraModeChange}
          onMinimapFrame={handleMinimapFrame}
          onReady={onViewportReady}
          onContextLost={handleViewportContextLost}
          onError={handleViewportError}
          onExitToMenu={handleExitToMenu}
        >
          <CenterCrosshair
            visible={isCrosshairVisible}
            weaponState={weaponHud}
            stealthState={specialCameraState?.stealthState}
            reloadKeyLabel="RELOAD"
            reducedMotion={renderConfig.reducedMotion}
          />
        </NativeGameplayViewport>

        {isTouchHudVisible ? (
          <>
            <View
              pointerEvents="box-none"
              collapsable={false}
              onLayout={handleJoystickLayout}
              style={[
                styles.bottomLeftJoystick,
                {
                  bottom: bottomInset,
                  left: leftInset,
                },
              ]}
              testID="gameplay-touch-controls"
            >
              <VirtualJoystick
                ref={joystickRef}
                disabled={controlsBlocked}
                deadzone={DEFAULT_JOYSTICK_DEADZONE}
                size={DEFAULT_JOYSTICK_BASE_SIZE}
                thumbSize={DEFAULT_JOYSTICK_THUMB_SIZE}
                maxRadius={DEFAULT_JOYSTICK_MAX_RADIUS}
                externalTouchManaged
                onChange={handleJoystickChange}
              />
            </View>

            <View
              pointerEvents="box-none"
              collapsable={false}
              onLayout={handleSprintLayout}
              style={[
                styles.bottomRightSprint,
                {
                  bottom: bottomInset + 12,
                  right: rightInset,
                },
              ]}
              testID="gameplay-sprint-control"
            >
              <View
                pointerEvents="none"
                accessible
                accessibilityRole="button"
                accessibilityLabel="Sprint"
                accessibilityHint="Press and hold while moving to sprint, or drag outward to look while sprinting."
                accessibilityState={{
                  disabled: controlsBlocked,
                  selected: isSprintPressed,
                }}
                testID="gameplay-sprint-btn"
                style={[
                  styles.sprintButton,
                  isSprintPressed ? styles.sprintButtonActive : null,
                ]}
              >
                <View style={styles.sprintChevrons} accessible={false}>
                  <View
                    style={[
                      styles.sprintChevronBar,
                      isSprintPressed ? styles.sprintChevronBarActive : null,
                    ]}
                  />
                  <View
                    style={[
                      styles.sprintChevronBar,
                      isSprintPressed ? styles.sprintChevronBarActive : null,
                    ]}
                  />
                </View>
                <Text
                  style={[
                    styles.sprintLabel,
                    isSprintPressed ? styles.sprintLabelActive : null,
                  ]}
                >
                  RUN
                </Text>
              </View>
            </View>
          </>
        ) : null}
      </View>

      {!isTransitioning && !isPauseMenuOpen && !isExternalOverlayOpen ? (
        <View
          pointerEvents="box-none"
          style={[
            styles.hudOverlay,
            isCompactTopHud ? styles.hudOverlayCompact : null,
            { top: topInset, left: leftInset },
          ]}
        >
          <Pressable
            onPress={handleOpenPause}
            hitSlop={{ top: 6, bottom: 6, left: 6, right: 4 }}
            accessibilityRole="button"
            accessibilityLabel="Open Pause Menu"
            testID="gameplay-pause-btn"
            style={({ pressed }) => [
              styles.pauseButton,
              pressed ? styles.pauseButtonPressed : null,
            ]}
          >
            <View
              style={styles.pauseBars}
              accessible={false}
              importantForAccessibility="no-hide-descendants"
            >
              <View style={styles.pauseBar} />
              <View style={styles.pauseBar} />
            </View>
            <Text style={styles.pauseLabel}>PAUSE</Text>
          </Pressable>

          <View
            style={styles.cameraModeToggle}
            testID="gameplay-camera-mode-toggle"
            accessibilityLabel="Camera Perspective"
          >
            <Pressable
              onPress={() => handleSelectCameraMode(CAMERA_MODES.FIRST_PERSON)}
              disabled={controlsBlocked}
              hitSlop={{ top: 6, bottom: 6, left: 2, right: 2 }}
              accessibilityRole="button"
              accessibilityLabel="First-person camera"
              accessibilityState={{
                selected: isFirstPersonActive,
                disabled: controlsBlocked,
              }}
              testID="gameplay-camera-mode-1p"
              style={({ pressed }) => [
                styles.cameraModeOption,
                isFirstPersonActive ? styles.cameraModeOptionActive : null,
                pressed && !controlsBlocked
                  ? styles.cameraModeOptionPressed
                  : null,
              ]}
            >
              <Text
                style={[
                  styles.cameraModeOptionText,
                  isFirstPersonActive
                    ? styles.cameraModeOptionTextActive
                    : null,
                ]}
              >
                1P
              </Text>
            </Pressable>

            <Pressable
              onPress={() => handleSelectCameraMode(CAMERA_MODES.THIRD_PERSON)}
              disabled={controlsBlocked}
              hitSlop={{ top: 6, bottom: 6, left: 2, right: 4 }}
              accessibilityRole="button"
              accessibilityLabel="Third-person camera"
              accessibilityState={{
                selected: !isFirstPersonActive,
                disabled: controlsBlocked,
              }}
              testID="gameplay-camera-mode-3p"
              style={({ pressed }) => [
                styles.cameraModeOption,
                !isFirstPersonActive ? styles.cameraModeOptionActive : null,
                pressed && !controlsBlocked
                  ? styles.cameraModeOptionPressed
                  : null,
              ]}
            >
              <Text
                style={[
                  styles.cameraModeOptionText,
                  !isFirstPersonActive
                    ? styles.cameraModeOptionTextActive
                    : null,
                ]}
              >
                3P
              </Text>
            </Pressable>
          </View>
        </View>
      ) : null}

      {isStaminaHudVisible ? (
        <View
          pointerEvents="none"
          style={[styles.staminaHudOverlay, { top: topInset, right: rightInset }]}
        >
          <StaminaIndicator
            visible={isStaminaHudVisible}
            stamina={staminaHud.stamina}
            maxStamina={staminaHud.maxStamina}
            isExhausted={staminaHud.isExhausted}
            isSprinting={staminaHud.isSprinting}
            status={staminaHud.status}
            reducedMotion={renderConfig.reducedMotion}
          />
          <FlashlightIndicator
            visible={isStaminaHudVisible}
            active={flashlightHud.active}
            isLit={flashlightHud.isLit}
            battery={flashlightHud.battery}
            maxBattery={flashlightHud.maxBattery}
            level={flashlightHud.level}
            isFlickering={flashlightHud.isFlickering}
            reducedMotion={renderConfig.reducedMotion}
          />
        </View>
      ) : null}

      {isHidingLeakAlertVisible ? (
        <View
          pointerEvents="none"
          style={[
            styles.hidingLeakAlertContainer,
            { top: topInset + (isCompactTopHud ? 74 : 62) },
          ]}
          testID="gameplay-hiding-leak-alert"
        >
          <View style={styles.hidingLeakAlertBadge}>
            <Text style={styles.hidingLeakAlertText}>{HIDING_LEAK_PROMPT}</Text>
          </View>
        </View>
      ) : null}

      {activeMinimapMaze ? (
        <View
          pointerEvents="none"
          accessible={false}
          importantForAccessibility="no-hide-descendants"
          style={[
            styles.minimapHudOverlay,
            {
              bottom: minimapBottomOffset,
              left: leftInset,
            },
            !isMinimapVisible ? styles.minimapHudOverlayHidden : null,
          ]}
          testID="gameplay-minimap-overlay"
        >
          <Minimap3D
            ref={minimapRef}
            maze={activeMinimapMaze}
            runId={runId}
            currentLevel={minimapLevel}
            playerCell={minimapPlayerCell}
            items={minimapItems}
            keycards={minimapKeycards}
            echoPath={minimapEchoPath}
            activeEffects={activeMinimapEffects}
            hazards={
              sessionProgress?.hazards ?? activeMinimapMaze?.hazards ?? null
            }
            enemies={sessionProgress?.enemies ?? null}
            objectivesEnabled={Boolean(sessionProgress?.objectivesEnabled)}
            isExitLocked={Boolean(sessionProgress?.isExitLocked)}
            controlsEnabled={!controlsBlocked && !isGameOver && !hasWon}
            wayfinderEnabled={wayfinderEnabled}
            maxAllowedHeight={availableMinimapHeight}
          />
        </View>
      ) : null}

      {isWeaponHudVisible ? (
        <Pressable
          onPress={handleToggleFlashlight}
          disabled={isTorchDisabled}
          hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
          accessibilityRole="button"
          accessibilityLabel={
            flashlightHud.active ? 'Turn off Torch' : 'Turn on Torch'
          }
          accessibilityHint="Toggles your character spotlight beam."
          accessibilityState={{
            selected: flashlightHud.active,
            disabled: isTorchDisabled,
          }}
          testID="gameplay-torch-toggle-btn"
          style={({ pressed }) => [
            styles.torchButton,
            {
              bottom: torchButtonBottomOffset,
              right: torchButtonRightOffset,
            },
            flashlightHud.isLit ? styles.torchButtonActive : null,
            isTorchCritical && flashlightHud.isLit
              ? styles.torchButtonCritical
              : null,
            isTorchDisabled ? styles.weaponActionButtonDisabled : null,
            pressed && !isTorchDisabled ? styles.torchButtonPressed : null,
          ]}
        >
          <View style={styles.torchButtonIcon} accessible={false}>
            <View
              style={[
                styles.torchButtonBody,
                flashlightHud.isLit ? styles.torchButtonBodyActive : null,
              ]}
            />
            <View
              style={[
                styles.torchButtonLens,
                flashlightHud.isLit ? styles.torchButtonLensActive : null,
              ]}
            />
          </View>
          <Text
            style={[
              styles.torchButtonLabel,
              flashlightHud.isLit ? styles.torchButtonLabelActive : null,
            ]}
          >
            TORCH
          </Text>
        </Pressable>
      ) : null}

      {isWeaponHudVisible ? (
        <View
          pointerEvents="box-none"
          style={[
            styles.weaponHudOverlay,
            { bottom: weaponHudBottomOffset, right: weaponHudRightOffset },
          ]}
          testID="gameplay-weapon-hud"
        >
          {weaponFeedbackMessage ? (
            <View
              pointerEvents="none"
              style={styles.weaponFeedbackBadge}
              testID="gameplay-weapon-feedback"
            >
              <Text style={styles.weaponFeedbackText}>
                {weaponFeedbackMessage}
              </Text>
            </View>
          ) : null}

          {isFlareEquipped ? (
            <View
              pointerEvents="box-none"
              style={styles.weaponActionsRow}
            >
              <Pressable
                onPress={handleToggleWeaponAim}
                disabled={
                  controlsBlocked || weaponHud.isReloading || isSlotTransitioning
                }
                hitSlop={{ top: 5, bottom: 5, left: 3, right: 3 }}
                accessibilityRole="button"
                accessibilityLabel="Toggle Aim Down Sights"
                accessibilityState={{
                  selected: weaponHud.isAiming,
                  disabled:
                    controlsBlocked || weaponHud.isReloading || isSlotTransitioning,
                }}
                testID="gameplay-weapon-aim-btn"
                style={({ pressed }) => [
                  styles.weaponActionButton,
                  weaponHud.isAiming ? styles.weaponActionButtonActive : null,
                  controlsBlocked || weaponHud.isReloading || isSlotTransitioning
                    ? styles.weaponActionButtonDisabled
                    : null,
                  pressed ? styles.weaponButtonPressed : null,
                ]}
              >
                <Text
                  style={[
                    styles.weaponActionLabel,
                    weaponHud.isAiming ? styles.weaponActionLabelActive : null,
                  ]}
                >
                  AIM
                </Text>
              </Pressable>

              <Pressable
                onPress={handleReloadFlareGun}
                disabled={controlsBlocked || !weaponHud.canReload}
                hitSlop={{ top: 5, bottom: 5, left: 3, right: 3 }}
                accessibilityRole="button"
                accessibilityLabel="Reload Flare Gun"
                accessibilityState={{
                  disabled: controlsBlocked || !weaponHud.canReload,
                  busy: weaponHud.isReloading,
                }}
                testID="gameplay-weapon-reload-btn"
                style={({ pressed }) => [
                  styles.weaponActionButton,
                  styles.weaponReloadButton,
                  weaponHud.canReload || weaponHud.isReloading
                    ? styles.weaponReloadButtonReady
                    : styles.weaponActionButtonDisabled,
                  pressed ? styles.weaponButtonPressed : null,
                ]}
              >
                <Text
                  style={[
                    styles.weaponActionLabel,
                    weaponHud.canReload || weaponHud.isReloading
                      ? styles.weaponActionLabelActive
                      : null,
                  ]}
                >
                  {weaponHud.isReloading
                    ? `${Math.round(weaponHud.reloadProgress * 100)}%`
                    : 'RELOAD'}
                </Text>
              </Pressable>

              <Pressable
                onPress={handleFireFlareGun}
                disabled={
                  controlsBlocked || weaponHud.isReloading || isSlotTransitioning
                }
                hitSlop={{ top: 5, bottom: 5, left: 3, right: 3 }}
                accessibilityRole="button"
                accessibilityLabel="Fire Flare Gun"
                accessibilityState={{
                  disabled:
                    controlsBlocked || weaponHud.isReloading || isSlotTransitioning,
                }}
                testID="gameplay-weapon-fire-btn"
                style={({ pressed }) => [
                  styles.weaponActionButton,
                  weaponHud.canFire
                    ? styles.weaponFireButtonReady
                    : styles.weaponActionButtonDimmed,
                  controlsBlocked || weaponHud.isReloading || isSlotTransitioning
                    ? styles.weaponActionButtonDisabled
                    : null,
                  pressed ? styles.weaponButtonPressed : null,
                ]}
              >
                <Text
                  style={[
                    styles.weaponActionLabel,
                    weaponHud.canFire ? styles.weaponFireLabelReady : null,
                  ]}
                >
                  FIRE
                </Text>
              </Pressable>
            </View>
          ) : null}

          <Pressable
            onPress={handleToggleFlareGun}
            disabled={controlsBlocked}
            hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
            accessibilityRole="button"
            accessibilityLabel={
              isFlareEquipped ? 'Holster Flare Gun' : 'Equip Flare Gun'
            }
            accessibilityState={{
              selected: isFlareEquipped,
              disabled: controlsBlocked,
            }}
            testID="gameplay-weapon-toggle-btn"
            style={({ pressed }) => [
              styles.weaponEquipButton,
              isFlareEquipped ? styles.weaponEquipButtonActive : null,
              controlsBlocked ? styles.weaponActionButtonDisabled : null,
              pressed ? styles.weaponButtonPressed : null,
            ]}
          >
            <Text
              style={[
                styles.weaponEquipName,
                isFlareEquipped ? styles.weaponActionLabelActive : null,
              ]}
            >
              FLARE
            </Text>
            <View
              style={[
                styles.weaponAmmoBadge,
                weaponHud.flareAmmo <= 0 ? styles.weaponAmmoBadgeEmpty : null,
              ]}
            >
              <Text
                style={[
                  styles.weaponAmmoText,
                  weaponHud.flareAmmo <= 0 ? styles.weaponAmmoTextEmpty : null,
                ]}
                testID="gameplay-weapon-ammo"
              >
                {ammoReadout}
              </Text>
            </View>
          </Pressable>
        </View>
      ) : null}

      {(() => {
        const pauseSnapshot = isPauseScreenVisible ? getSaveSnapshot() : null;
        const pauseGameState = pauseSnapshot?.gameState || sessionProgress;
        const pauseElapsedMs = pauseSnapshot?.playtimeMs ?? 0;
        const unsavedProgress = isPauseScreenVisible
          ? hasUnsavedSessionProgress({
              isPlaying: true,
              gameState: pauseGameState,
              elapsedMs: pauseElapsedMs,
              liveBattery: pauseGameState?.battery,
              liveChamberLoaded: pauseGameState?.chamberLoaded,
              savedBaseline,
            })
          : false;

        return (
          <PauseScreen
            isOpen={isPauseScreenVisible}
            onResume={handleResume}
            onRestart={handleRestart}
            onMainMenu={handleExitToMenu}
            isSandbox={isSandbox}
            onRestartNewSeed={onRestartNewSeed}
            onReturnToSandbox={onReturnToSandbox}
            onOpenAuthModal={onOpenAuthModal}
            inventory={pauseGameState?.inventory}
            activeEffects={pauseGameState?.activeEffects}
            keysCollected={pauseGameState?.keysCollected ?? 0}
            totalKeys={pauseGameState?.totalKeys ?? 0}
            shardsCollected={pauseGameState?.shardsCollected ?? 0}
            totalShards={pauseGameState?.totalShards ?? 0}
            flareAmmo={weaponHud.flareAmmo}
            maxFlareAmmo={weaponHud.maxFlareAmmo}
            objectivesEnabled={pauseGameState?.objectivesEnabled ?? false}
            gameState={pauseGameState}
            elapsedMs={pauseElapsedMs}
            savedBaseline={savedBaseline}
            hasUnsavedProgress={unsavedProgress}
            getSaveSnapshot={getSaveSnapshot}
            restorationAdapters={restorationAdapters}
            onSaveCompleted={handleSaveCompleted}
            autosaveController={autosaveContext?.controller || null}
            onMarkManualSaveBaseline={autosaveContext?.markManualSaveBaseline}
            onMarkRestoredSaveBaseline={
              autosaveContext?.markRestoredSaveBaseline
            }
          />
        );
      })()}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    width: '100%',
    height: '100%',
    position: 'relative',
    backgroundColor: RENDERER_DEFAULTS.backgroundColorCss,
  },
  touchCoordinator: {
    flex: 1,
    width: '100%',
    height: '100%',
    position: 'relative',
  },
  hudOverlay: {
    position: 'absolute',
    zIndex: 20,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  hudOverlayCompact: {
    flexDirection: 'column',
    alignItems: 'flex-start',
  },
  staminaHudOverlay: {
    position: 'absolute',
    zIndex: 20,
    alignItems: 'flex-end',
    gap: 5,
  },
  minimapHudOverlay: {
    position: 'absolute',
    zIndex: 18,
  },
  minimapHudOverlayHidden: {
    opacity: 0,
  },
  hidingLeakAlertContainer: {
    position: 'absolute',
    left: 0,
    right: 0,
    zIndex: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  hidingLeakAlertBadge: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: RADII.xs,
    backgroundColor: 'rgba(28, 12, 18, 0.9)',
    borderWidth: 1,
    borderColor: COLORS.warningBorder,
  },
  hidingLeakAlertText: {
    fontFamily: FONT_FAMILIES.mono.bold,
    fontWeight: FONT_WEIGHTS.bold,
    fontSize: 10,
    letterSpacing: 0.7,
    color: '#fbbf24',
    includeFontPadding: false,
  },
  torchButton: {
    position: 'absolute',
    zIndex: 21,
    width: TORCH_BUTTON_SIZE,
    height: TORCH_BUTTON_SIZE,
    borderRadius: TORCH_BUTTON_SIZE / 2,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
    backgroundColor: 'rgba(12, 18, 28, 0.78)',
    borderWidth: 1.5,
    borderColor: 'rgba(74, 98, 133, 0.78)',
  },
  torchButtonActive: {
    backgroundColor: 'rgba(251, 191, 36, 0.24)',
    borderColor: '#fbbf24',
  },
  torchButtonCritical: {
    borderColor: '#f87171',
  },
  torchButtonPressed: {
    backgroundColor: 'rgba(26, 35, 50, 0.94)',
  },
  torchButtonIcon: {
    flexDirection: 'row',
    alignItems: 'center',
    width: 15,
    height: 8,
  },
  torchButtonBody: {
    width: 9,
    height: 4,
    borderRadius: 1,
    backgroundColor: COLORS.textSecondary,
  },
  torchButtonBodyActive: {
    backgroundColor: '#fbbf24',
  },
  torchButtonLens: {
    width: 4,
    height: 7,
    borderTopRightRadius: 2,
    borderBottomRightRadius: 2,
    backgroundColor: COLORS.textSecondary,
  },
  torchButtonLensActive: {
    backgroundColor: '#fef3c7',
  },
  torchButtonLabel: {
    fontFamily: FONT_FAMILIES.mono.semiBold,
    fontWeight: FONT_WEIGHTS.semiBold,
    fontSize: 8.5,
    letterSpacing: 0.8,
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  torchButtonLabelActive: {
    color: '#fde68a',
  },
  bottomLeftJoystick: {
    position: 'absolute',
    zIndex: 12,
  },
  bottomRightSprint: {
    position: 'absolute',
    zIndex: 12,
  },
  sprintButton: {
    width: SPRINT_BUTTON_SIZE,
    height: SPRINT_BUTTON_SIZE,
    borderRadius: SPRINT_BUTTON_SIZE / 2,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
    backgroundColor: 'rgba(12, 18, 28, 0.72)',
    borderWidth: 1.5,
    borderColor: 'rgba(74, 98, 133, 0.72)',
  },
  sprintButtonActive: {
    backgroundColor: 'rgba(245, 158, 11, 0.22)',
    borderColor: COLORS.player,
  },
  sprintChevrons: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
  },
  sprintChevronBar: {
    width: 6,
    height: 10,
    borderTopWidth: 2,
    borderRightWidth: 2,
    borderColor: COLORS.textSecondary,
    transform: [{ rotate: '45deg' }],
  },
  sprintChevronBarActive: {
    borderColor: COLORS.playerGlow,
  },
  sprintLabel: {
    fontFamily: FONT_FAMILIES.mono.semiBold,
    fontWeight: FONT_WEIGHTS.semiBold,
    fontSize: 10,
    letterSpacing: 1,
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  sprintLabelActive: {
    color: COLORS.playerGlow,
  },
  pauseButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    minHeight: 30,
    paddingVertical: 4,
    paddingHorizontal: 9,
    borderRadius: RADII.xs,
    backgroundColor: 'rgba(13, 18, 28, 0.78)',
    borderWidth: 1,
    borderColor: COLORS.borderActive,
  },
  pauseButtonPressed: {
    backgroundColor: 'rgba(26, 35, 50, 0.92)',
    borderColor: COLORS.player,
  },
  pauseBars: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
  },
  pauseBar: {
    width: 2.5,
    height: 10,
    borderRadius: 1,
    backgroundColor: COLORS.textPrimary,
  },
  pauseLabel: {
    fontFamily: FONT_FAMILIES.mono.semiBold,
    fontWeight: FONT_WEIGHTS.semiBold,
    fontSize: 10,
    letterSpacing: 1.0,
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  cameraModeToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 30,
    padding: 2,
    gap: 2,
    borderRadius: RADII.xs,
    backgroundColor: 'rgba(13, 18, 28, 0.78)',
    borderWidth: 1,
    borderColor: COLORS.borderActive,
  },
  cameraModeOption: {
    minWidth: 28,
    minHeight: 24,
    paddingHorizontal: 7,
    borderRadius: RADII.xs,
    borderWidth: 1,
    borderColor: 'transparent',
    alignItems: 'center',
    justifyContent: 'center',
  },
  cameraModeOptionActive: {
    backgroundColor: 'rgba(245, 158, 11, 0.22)',
    borderColor: COLORS.playerBorder,
  },
  cameraModeOptionPressed: {
    backgroundColor: 'rgba(26, 35, 50, 0.92)',
  },
  cameraModeOptionText: {
    fontFamily: FONT_FAMILIES.mono.semiBold,
    fontWeight: FONT_WEIGHTS.semiBold,
    fontSize: 10,
    letterSpacing: 0.8,
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  cameraModeOptionTextActive: {
    color: COLORS.playerGlow,
  },
  weaponHudOverlay: {
    position: 'absolute',
    zIndex: 20,
    alignItems: 'flex-end',
    gap: 5,
  },
  weaponFeedbackBadge: {
    paddingHorizontal: 6,
    paddingVertical: 3,
    borderRadius: RADII.xs,
    backgroundColor: 'rgba(28, 12, 18, 0.88)',
    borderWidth: 1,
    borderColor: COLORS.warningBorder,
  },
  weaponFeedbackText: {
    fontFamily: FONT_FAMILIES.mono.bold,
    fontWeight: FONT_WEIGHTS.bold,
    fontSize: 9,
    letterSpacing: 0.9,
    color: COLORS.playerGlow,
    includeFontPadding: false,
  },
  weaponActionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  weaponActionButton: {
    minWidth: 42,
    minHeight: 30,
    paddingHorizontal: 7,
    paddingVertical: 4,
    borderRadius: RADII.xs,
    backgroundColor: 'rgba(13, 18, 28, 0.82)',
    borderWidth: 1,
    borderColor: COLORS.borderActive,
    alignItems: 'center',
    justifyContent: 'center',
  },
  weaponActionButtonActive: {
    backgroundColor: 'rgba(245, 158, 11, 0.24)',
    borderColor: COLORS.player,
  },
  weaponReloadButton: {
    minWidth: 54,
  },
  weaponReloadButtonReady: {
    backgroundColor: 'rgba(245, 158, 11, 0.18)',
    borderColor: COLORS.playerBorder,
  },
  weaponFireButtonReady: {
    minWidth: 44,
    backgroundColor: 'rgba(244, 63, 94, 0.24)',
    borderColor: COLORS.danger,
  },
  weaponActionButtonDimmed: {
    minWidth: 44,
    backgroundColor: 'rgba(13, 18, 28, 0.65)',
    borderColor: COLORS.borderStone,
  },
  weaponActionButtonDisabled: {
    opacity: 0.48,
  },
  weaponButtonPressed: {
    backgroundColor: 'rgba(26, 35, 50, 0.94)',
  },
  weaponActionLabel: {
    fontFamily: FONT_FAMILIES.mono.semiBold,
    fontWeight: FONT_WEIGHTS.semiBold,
    fontSize: 10,
    letterSpacing: 0.8,
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  weaponActionLabelActive: {
    color: COLORS.playerGlow,
  },
  weaponFireLabelReady: {
    color: COLORS.dangerText,
  },
  weaponEquipButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    minHeight: 32,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: RADII.xs,
    backgroundColor: 'rgba(13, 18, 28, 0.82)',
    borderWidth: 1,
    borderColor: COLORS.borderActive,
  },
  weaponEquipButtonActive: {
    backgroundColor: 'rgba(245, 158, 11, 0.2)',
    borderColor: COLORS.player,
  },
  weaponEquipName: {
    fontFamily: FONT_FAMILIES.mono.semiBold,
    fontWeight: FONT_WEIGHTS.semiBold,
    fontSize: 10,
    letterSpacing: 0.9,
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  weaponAmmoBadge: {
    paddingHorizontal: 4,
    paddingVertical: 1.5,
    borderRadius: RADII.xs,
    backgroundColor: 'rgba(241, 245, 249, 0.1)',
  },
  weaponAmmoBadgeEmpty: {
    backgroundColor: 'rgba(244, 63, 94, 0.2)',
  },
  weaponAmmoText: {
    fontFamily: FONT_FAMILIES.mono.bold,
    fontWeight: FONT_WEIGHTS.bold,
    fontSize: 10,
    letterSpacing: 0.6,
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  weaponAmmoTextEmpty: {
    color: COLORS.dangerHover,
  },
});
