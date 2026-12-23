import React, {
  forwardRef,
  memo,
  useCallback,
  useContext,
  useEffect,
  useImperativeHandle,
  useMemo,
  useReducer,
  useRef,
  useState,
} from 'react';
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
import { AudioSubtitlesOverlay } from '../components/game/AudioSubtitlesOverlay';
import CenterCrosshair from '../components/game/CenterCrosshair';
import { resolveCrosshairVisibility } from '../components/game/centerCrosshairState';
import {
  AbilityHotbar,
  CollectiblesVitalsHud,
  LevelCompleteModal,
  ToastOverlay,
} from '../components/game/CollectiblesHudOverlay';
import DamageFeedbackOverlay from '../components/game/DamageFeedbackOverlay';
import ElevatorTransitionOverlay from '../components/game/ElevatorTransitionOverlay';
import FlashlightIndicator from '../components/game/FlashlightIndicator';
import GameOverModal from '../components/game/GameOverModal';
import {
  computeBannerStackOffsets,
  computeRightActionStackLayout,
  computeTopHudLayout,
} from '../components/game/hudLayoutUtils';
import Minimap3D from '../components/game/Minimap3D';
import NativeGameplayViewport from '../components/game/NativeGameplayViewport';
import PauseScreen from '../components/game/PauseScreen';
import StaminaIndicator from '../components/game/StaminaIndicator';
import VirtualJoystick from '../components/game/VirtualJoystick';
import SandboxDiagnosticsModal from '../components/sandbox/SandboxDiagnosticsModal';
import {
  combineMovementInput,
  createTouchControlRouter,
  DEFAULT_JOYSTICK_BASE_SIZE,
  DEFAULT_JOYSTICK_DEADZONE,
  DEFAULT_JOYSTICK_MAX_RADIUS,
  DEFAULT_JOYSTICK_THUMB_SIZE,
  NEUTRAL_MOVEMENT_INPUT,
  resolveMinTouchTargetPadding,
  resolveTouchControlsEnabled,
  RIGHT_LOOK_REGION_LEFT_RATIO,
} from '../components/game/touchControlUtils';
import { useSettingsOptional } from '../context/SettingsContext';
import { AuthContext } from '../context/useAuth';
import { useAudioEngine } from '../game/audio/useAudioEngine';
import { useAutosaveOptional } from '../game/engine/AutosaveContext';
import { isGameplayStateEligibleForAutosave } from '../game/engine/autosaveController';
import { createGameplayAutosaveLifecycle } from '../game/engine/gameplayAutosaveLifecycle';
import {
  buildLiveGameplaySaveState,
  buildPersistenceSnapshotFromRestoredState,
  createAndroidRestorationAdapters,
} from '../game/engine/androidCloudSaveAdapters';
import {
  ELEVATOR_READINESS_TIMEOUT_ACTIONS,
  ELEVATOR_TRANSITION_PHASES,
  advanceElevatorTransitionToOpening,
  advanceElevatorTransitionToTraveling,
  beginElevatorTransitionState,
  cancelElevatorTransitionState,
  createIdleElevatorTransitionState,
  finishElevatorTransitionState,
  markElevatorTransitionMazeCommitted,
  markElevatorTransitionSceneReady,
  resolveElevatorReadinessGraceMs,
  resolveElevatorTransitionTimings,
  resolveElevatorTravelTimeoutOutcome,
} from '../game/engine/elevatorLevelTransition';
import {
  createAdvanceLevelAction,
  createInitialGameState,
  createReplayLevelAction,
  createRestoreCloudSaveAction,
  createStartSandboxAction,
  gameReducer,
  generateFreshBaseSeed,
} from '../game/engine/gameReducer';
import {
  ARRIVAL_ENTRY_PATHS,
  ARRIVAL_SEQUENCE_PHASES,
  resolveInterLevelArrivalPhase,
  resolveSpawnSequenceArrivalPhase,
} from '../game/engine/levelArrivalSequence';
import { SPAWN_SEQUENCE_STAGES } from '../game/engine/spawnSequenceStages';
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
  COLLECTIBLE_CONFIG,
  COLLECTIBLE_TYPES,
} from '../game/mechanics/collectiblesConfig';
import {
  FLARE_FEEDBACK_TYPES,
  MAX_FLARE_AMMO,
  STARTING_FLARE_AMMO,
  WEAPON_SLOTS,
  WEAPON_STATES,
  computeFlareReserveAmmo,
  formatEnemyWakeNotificationText,
  formatIncapacitationCountdown,
  formatIncapacitationNotificationText,
} from '../game/mechanics/flareGunConfig';
import {
  BATTERY_HUD_LEVELS,
  DEFAULT_MAX_BATTERY,
  HIDING_LEAK_PROMPT,
  buildFlashlightHudSnapshot,
} from '../game/mechanics/flashlightConfig';
import {
  getLevelConfig,
  getNextLevel,
  normalizeLevel,
} from '../game/mechanics/levelProgression';
import { createRunTimer } from '../game/mechanics/runTimer';
import {
  buildGameOverSummary,
  resolveAuthoritativeHudScore,
} from '../game/mechanics/scoring';
import { DEFAULT_MAX_WAYFINDER_HINTS } from '../game/mechanics/wayfinder';
import { saveSandboxConfigAsync } from '../game/sandbox/sandboxConfig';
import {
  SANDBOX_RESET_MODES,
  isSandboxSession,
  resetSandboxSession,
} from '../game/sandbox/sandboxSession';
import { buildStaminaHudSnapshot } from '../game/three/staminaHudUtils';
import { createMazeSceneData } from '../game/world/mazeSceneModel';
import {
  COLORS,
  FONT_FAMILIES,
  RADII,
  SPACING,
} from '../theme/tokens';
import {
  triggerAbilityHaptic,
  triggerFurnitureImpactHaptic,
  triggerGateUnlockHaptic,
  triggerKeycardHaptic,
  triggerPickupHaptic,
  triggerRejectedHaptic,
} from '../utils/haptics';
import { normalizeBindingKeyToken } from '../utils/persistence';

const SPRINT_BUTTON_SIZE = 58;
const SPRINT_HIT_PADDING = 8;
const TORCH_BUTTON_SIZE = 48;
const JOYSTICK_HIT_PADDING = 14;
const WEAPON_FEEDBACK_DURATION_MS = 1500;
const EMPTY_ARRAY = Object.freeze([]);
const ABILITY_EFFECT_TIMER_KEYS = Object.freeze([
  'echoRevealRemainingMs',
  'phantomVeilRemainingMs',
  'spectralCompassRemainingMs',
  'timeFragmentRemainingMs',
  'watchersEyeRemainingMs',
  'spiritLanternRemainingMs',
]);

function getCollectibleSubtitlePriority(itemOrCueKey, cueKey) {
  const key = String(cueKey || itemOrCueKey || '').toLowerCase();
  if (key.includes('gate_unlock') || key === 'exit') return 12;
  if (key.includes('keycard')) return 10;
  if (
    key.includes('echo') ||
    key.includes('compass') ||
    key.includes('phantom') ||
    key.includes('warding') ||
    key.includes('time') ||
    key.includes('watchers') ||
    key.includes('lantern') ||
    key.includes('ability')
  ) {
    return 9;
  }
  if (
    key.includes('shard') ||
    key.includes('health') ||
    key.includes('energy') ||
    key.includes('battery') ||
    key.includes('flare')
  ) {
    return 8;
  }
  if (key.includes('rejected') || key.includes('locked')) return 6;
  return 7;
}

function extractTorchButtonFlags(flashlightSnapshot) {
  const active = Boolean(flashlightSnapshot?.active);
  const isLit = Boolean(flashlightSnapshot?.isLit);
  const isCritical =
    flashlightSnapshot?.level === BATTERY_HUD_LEVELS.CRITICAL;
  const isEmpty = (Number(flashlightSnapshot?.battery) || 0) <= 0;
  return { active, isLit, isCritical, isEmpty };
}

function cloneAbilityEffectTimers(activeEffects) {
  return {
    echoRevealRemainingMs: Math.max(
      0,
      Number(activeEffects?.echoRevealRemainingMs) || 0
    ),
    phantomVeilRemainingMs: Math.max(
      0,
      Number(activeEffects?.phantomVeilRemainingMs) || 0
    ),
    spectralCompassRemainingMs: Math.max(
      0,
      Number(activeEffects?.spectralCompassRemainingMs) || 0
    ),
    timeFragmentRemainingMs: Math.max(
      0,
      Number(activeEffects?.timeFragmentRemainingMs) || 0
    ),
    watchersEyeRemainingMs: Math.max(
      0,
      Number(activeEffects?.watchersEyeRemainingMs) || 0
    ),
    spiritLanternRemainingMs: Math.max(
      0,
      Number(activeEffects?.spiritLanternRemainingMs) || 0
    ),
  };
}

/**
 * Isolated top-right Stamina + Flashlight HUD container.
 * Receives ~75ms stamina/flashlight snapshots imperatively via ref so
 * continuous drain/recharge never triggers root GameplayScreen re-renders.
 */
const TopRightVitalsHud = memo(
  forwardRef(function TopRightVitalsHud(
    {
      visible,
      topInset,
      rightInset,
      reducedMotion,
      initialStamina,
      initialFlashlight,
      onLayout,
    },
    ref
  ) {
    const [stamina, setStamina] = useState(initialStamina);
    const [flashlight, setFlashlight] = useState(initialFlashlight);

    useImperativeHandle(
      ref,
      () => ({
        setStamina(nextStamina) {
          if (nextStamina && typeof nextStamina === 'object') {
            setStamina(nextStamina);
          }
        },
        setFlashlight(nextFlashlight) {
          if (nextFlashlight && typeof nextFlashlight === 'object') {
            setFlashlight(nextFlashlight);
          }
        },
      }),
      []
    );

    if (!visible) {
      return null;
    }

    return (
      <View
        pointerEvents="none"
        onLayout={onLayout}
        style={[
          styles.staminaHudOverlay,
          { top: topInset, right: rightInset },
        ]}
      >
        <StaminaIndicator
          visible={visible}
          stamina={stamina.stamina}
          maxStamina={stamina.maxStamina}
          isExhausted={stamina.isExhausted}
          isSprinting={stamina.isSprinting}
          status={stamina.status}
          reducedMotion={reducedMotion}
        />
        <FlashlightIndicator
          visible={visible}
          active={flashlight.active}
          isLit={flashlight.isLit}
          battery={flashlight.battery}
          maxBattery={flashlight.maxBattery}
          level={flashlight.level}
          isFlickering={flashlight.isFlickering}
          reducedMotion={reducedMotion}
        />
      </View>
    );
  })
);
TopRightVitalsHud.displayName = 'TopRightVitalsHud';

/**
 * Isolated AbilityHotbar wrapper that receives 100ms countdown ticks
 * imperatively via ref so timer countdowns update only the ability chips
 * without re-rendering GameplayScreen or unrelated HUD overlays.
 */
const LiveAbilityHotbar = memo(
  forwardRef(function LiveAbilityHotbar(
    { activeEffects: baseActiveEffects, ...restProps },
    ref
  ) {
    const [timerState, setTimerState] = useState(() => ({
      activeEffects: baseActiveEffects || null,
      echoPulseRemainingMs: 0,
    }));

    useEffect(() => {
      setTimerState((prev) => ({
        activeEffects: baseActiveEffects || null,
        echoPulseRemainingMs: prev.echoPulseRemainingMs,
      }));
    }, [baseActiveEffects]);

    useImperativeHandle(
      ref,
      () => ({
        setTimers(nextActiveEffects, nextEchoPulseRemainingMs) {
          setTimerState({
            activeEffects: nextActiveEffects || null,
            echoPulseRemainingMs: Math.max(
              0,
              Number(nextEchoPulseRemainingMs) || 0
            ),
          });
        },
      }),
      []
    );

    return (
      <AbilityHotbar
        {...restProps}
        activeEffects={timerState.activeEffects}
        echoPulseRemainingMs={timerState.echoPulseRemainingMs}
      />
    );
  })
);
LiveAbilityHotbar.displayName = 'LiveAbilityHotbar';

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

function createInitialSessionProgressState(
  mazeSceneData,
  restoredSavePayload = null,
  options = {}
) {
  const maze = mazeSceneData?.maze || null;
  const meta = mazeSceneData?.metadata || {};
  const isSandboxMode = Boolean(
    options?.isSandbox || isSandboxSession(maze) || isSandboxSession(meta)
  );
  const restoredGs = isSandboxMode
    ? null
    : restoredSavePayload?.gameState || null;

  if (!restoredGs && isSandboxMode) {
    const resolvedSandboxConfig =
      options?.sandboxConfig ??
      maze?.sandboxConfig ??
      meta?.sandboxConfig ??
      null;
    const prebuiltAction =
      options?.sandboxStartAction ||
      (maze && Array.isArray(maze.grid)
        ? {
            type: 'START_SANDBOX',
            maze,
            level: meta.level ?? maze.level ?? 1,
            seed: meta.seed ?? maze.seed,
            baseSeed: meta.baseSeed ?? maze.baseSeed,
            objectivesEnabled:
              meta.objectivesEnabled !== undefined
                ? meta.objectivesEnabled !== false
                : maze.objectivesEnabled !== false,
            sandboxConfig: resolvedSandboxConfig,
          }
        : createStartSandboxAction(resolvedSandboxConfig, {
            level: meta.level ?? maze?.level ?? 1,
            seed: meta.seed ?? maze?.seed,
            baseSeed: meta.baseSeed ?? maze?.baseSeed,
          }));
    return gameReducer(undefined, prebuiltAction);
  }

  const baseState = createInitialGameState({
    maze,
    level: restoredGs?.currentLevel ?? meta.level ?? maze?.level ?? 1,
    seed: restoredGs?.seed ?? meta.seed ?? maze?.seed,
    baseSeed: restoredGs?.baseSeed ?? meta.baseSeed ?? maze?.baseSeed,
    objectivesEnabled:
      restoredGs?.objectivesEnabled !== undefined
        ? restoredGs.objectivesEnabled !== false
        : meta.objectivesEnabled !== undefined
          ? meta.objectivesEnabled !== false
          : maze?.objectivesEnabled !== false,
    maxHealth: restoredGs?.maxHealth ?? 100,
    health: restoredGs?.health,
    maxBattery: restoredGs?.maxBattery ?? 100,
    battery: restoredGs?.battery,
    maxFlareAmmo: restoredGs?.maxFlareAmmo,
    flareAmmo: restoredGs?.flareAmmo,
    chamberLoaded: restoredGs?.chamberLoaded,
    isSandbox: false,
    sandboxConfig: null,
  });

  if (restoredGs) {
    return gameReducer(baseState, createRestoreCloudSaveAction(restoredGs));
  }
  return baseState;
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
  sandboxConfig = null,
  onSandboxConfigUpdate = null,
  onExitSandboxMode = null,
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
  const authContext = useContext(AuthContext);
  const retryCloudSync = settingsContext?.retryCloudSync ?? null;
  const flushCloudSync = settingsContext?.flushCloudSync ?? null;
  const autosaveContext = useAutosaveOptional();
  const effectiveAutosaveUid =
    authContext?.isConfigured &&
    authContext?.isAuthenticated &&
    !authContext?.isLocalGuest &&
    typeof authContext?.userId === 'string' &&
    authContext.userId.trim()
      ? authContext.userId.trim()
      : null;
  const autosaveEnabled = autosaveContext?.autosaveEnabled === true;
  const registerGameplayAdapters =
    autosaveContext?.registerGameplayAdapters ?? null;
  const startPeriodicAutosave = autosaveContext?.startPeriodicAutosave ?? null;
  const requestPeriodicAutosave =
    autosaveContext?.requestPeriodicAutosave ?? null;
  const requestLevelTransitionAutosave =
    autosaveContext?.requestLevelTransitionAutosave ?? null;
  const stopAutosave = autosaveContext?.stopAutosave ?? null;
  const markSessionBoundary = autosaveContext?.markSessionBoundary ?? null;
  const markManualSaveBaseline =
    autosaveContext?.markManualSaveBaseline ?? null;
  const markRestoredSaveBaseline =
    autosaveContext?.markRestoredSaveBaseline ?? null;
  const getAutosaveController = autosaveContext?.getController ?? null;
  const {
    startPauseAmbience,
    stopPauseAmbience,
    playFlashlightToggleCue,
    playCollectibleSfx,
    playElevatorCue,
    stopElevatorCues,
    clearPendingElevatorCues,
    pauseElevatorAudio,
    resumeElevatorAudio,
    playFurnitureCue,
    playHidingAudioEvent,
    stepEnemyAudio,
    playEnemyAudioEvent,
    stopEnemyAudio,
    pauseEnemyAudio,
    resumeEnemyAudio,
    resetEnemyAudio,
    stepHazardAudio,
    handleHazardAudioEvent,
    stopHazardAudio,
    pauseHazardAudio,
    resumeHazardAudio,
    resetHazardAudio,
    playHorrorDirectorCue,
    stopHorrorDirectorAudio,
    pauseHorrorDirectorAudio,
    resumeHorrorDirectorAudio,
    resetHorrorDirectorAudio,
    stepAdaptiveMusic,
    pauseAdaptiveMusic,
    resumeAdaptiveMusic,
    stopAdaptiveMusic,
    resetAdaptiveMusic,
    stepPlayerVocals,
    playPlayerDamageVocal,
    playPlayerDeathVocal,
    pausePlayerVocals,
    resumePlayerVocals,
    stopPlayerVocals,
    resetPlayerVocals,
    onGameplayGameOver,
    onGameplayVictory,
    emitAudioSubtitle,
    clearAudioSubtitles,
    subtitleFeed,
  } = useAudioEngine();

  const persistedCameraMode = normalizeCameraMode(
    settingsContext?.gameplay?.cameraMode,
    DEFAULT_CAMERA_MODE
  );
  const [cameraMode, setCameraMode] = useState(() => persistedCameraMode);
  const cameraModeRef = useRef(cameraMode);
  const persistedCameraModeRef = useRef(persistedCameraMode);
  const prevPersistedCameraModeRef = useRef(persistedCameraMode);
  const updateSettingFnRef = useRef(settingsContext?.updateSetting || null);

  const [isPauseMenuOpen, setIsPauseMenuOpen] = useState(false);
  const isPauseMenuOpenRef = useRef(isPauseMenuOpen);
  const [isDiagnosticsOpen, setIsDiagnosticsOpen] = useState(false);
  const isDiagnosticsOpenRef = useRef(isDiagnosticsOpen);
  const [devBrightnessOverride, setDevBrightnessOverride] = useState(false);
  const [pauseSnapshot, setPauseSnapshot] = useState(null);
  const [isSprintPressed, setIsSprintPressed] = useState(false);
  const initialStaminaSnapshotRef = useRef(null);
  if (initialStaminaSnapshotRef.current === null) {
    initialStaminaSnapshotRef.current = buildStaminaHudSnapshot();
  }
  const isInitialSandboxLaunch = Boolean(
    isSandbox ||
      sandboxConfig?.mode === 'sandbox' ||
      isSandboxSession(externalMazeSceneData?.metadata) ||
      isSandboxSession(externalMazeSceneData?.maze)
  );
  const effectiveInitialRestoredSave = isInitialSandboxLaunch
    ? null
    : restoredSavePayload;

  const initialFlashlightSnapshotRef = useRef(null);
  if (initialFlashlightSnapshotRef.current === null) {
    initialFlashlightSnapshotRef.current = buildFlashlightHudSnapshot(
      effectiveInitialRestoredSave?.gameState
        ? {
            active: false,
            battery: effectiveInitialRestoredSave.gameState.battery,
            maxBattery: effectiveInitialRestoredSave.gameState.maxBattery,
          }
        : null
    );
  }
  const topRightVitalsRef = useRef(null);
  const abilityHotbarRef = useRef(null);
  const staminaHudRef = useRef(initialStaminaSnapshotRef.current);
  const flashlightHudRef = useRef(initialFlashlightSnapshotRef.current);
  const [torchButtonFlags, setTorchButtonFlags] = useState(() =>
    extractTorchButtonFlags(initialFlashlightSnapshotRef.current)
  );
  const prevFlashlightActiveRef = useRef(
    initialFlashlightSnapshotRef.current.active
  );
  const [weaponHud, setWeaponHud] = useState(() =>
    buildInitialWeaponHud(effectiveInitialRestoredSave?.gameState || null)
  );
  const weaponHudRef = useRef(weaponHud);
  const [specialCameraState, setSpecialCameraState] = useState(null);
  const [weaponFeedbackMessage, setWeaponFeedbackMessage] = useState(null);
  const [isAppActive, setIsAppActive] = useState(
    () => !AppState.currentState || AppState.currentState === 'active'
  );
  const [viewportSessionKey] = useState(0);
  const [runId, setRunId] = useState(1);
  const runIdRef = useRef(runId);
  const echoPulseSeqRef = useRef(0);
  const [isViewportReady, setIsViewportReady] = useState(false);
  const isViewportReadyRef = useRef(isViewportReady);
  const [pendingRestartRunId, setPendingRestartRunId] = useState(null);
  const pendingRestartRunIdRef = useRef(pendingRestartRunId);
  const hasExitedRef = useRef(false);
  const [sequenceState, setSequenceState] = useState({
    spawnActive: false,
    spawnStage: SPAWN_SEQUENCE_STAGES.IDLE,
    extractionActive: false,
  });
  const [levelTransition, setLevelTransition] = useState(() =>
    createIdleElevatorTransitionState()
  );
  const levelTransitionRef = useRef(levelTransition);
  const committedTransitionIdRef = useRef(0);
  const minTravelElapsedRef = useRef({ transitionId: 0, elapsed: false });
  const levelTransitionSourceProgressRef = useRef(null);
  const levelTransitionTimersRef = useRef({
    phaseTimeoutId: null,
    safetyTimeoutId: null,
    graceTimeoutId: null,
  });
  const [arrivalEntryPath, setArrivalEntryPath] = useState(
    ARRIVAL_ENTRY_PATHS.FRESH_GAME
  );
  const [activeTouchButtonId, setActiveTouchButtonId] = useState(null);
  const [staminaHudHeight, setStaminaHudHeight] = useState(74);
  const [vitalsBarHeight, setVitalsBarHeight] = useState(26);
  const [abilityStripHeight, setAbilityStripHeight] = useState(0);
  const [topHudOverlaySize, setTopHudOverlaySize] = useState({ width: 0, height: 0 });
  const [sandboxHudHeight, setSandboxHudHeight] = useState(0);
  const [hidingBannerHeight, setHidingBannerHeight] = useState(0);
  const [weaponHudHeight, setWeaponHudHeight] = useState(0);
  const [damageFeedbackPulse, setDamageFeedbackPulse] = useState(() => ({
    key: 0,
    intensity: 0,
    isLethal: false,
  }));
  const [isEchoPulseHudActive, setIsEchoPulseHudActive] = useState(false);
  const liveAbilityClockRef = useRef({
    effects: cloneAbilityEffectTimers(null),
    echoPulseRemainingMs: 0,
    pendingDeltaMs: 0,
  });

  // Lazily create or restore the maze scene data once per gameplay session so
  // re-renders, resizes, settings changes, and GL recovery reuse the exact maze
  // while Restart, New Seed, or Cloud Save Load explicitly swaps the active session.
  const [sessionMazeSceneData, setSessionMazeSceneData] = useState(() => {
    if (effectiveInitialRestoredSave?.gameState?.maze) {
      return createMazeSceneData({
        maze: effectiveInitialRestoredSave.gameState.maze,
      });
    }
    if (externalMazeSceneData) {
      return externalMazeSceneData;
    }
    if (isInitialSandboxLaunch) {
      const startAction = createStartSandboxAction(sandboxConfig, {
        level: initialLevel,
        ...(initialSeed !== undefined ? { seed: initialSeed } : {}),
        ...(initialBaseSeed !== undefined
          ? { baseSeed: initialBaseSeed }
          : {}),
      });
      return createMazeSceneData({ maze: startAction.maze });
    }
    return createMazeSceneData({
      level: initialLevel,
      ...(initialSeed !== undefined ? { seed: initialSeed } : {}),
      ...(initialBaseSeed !== undefined ? { baseSeed: initialBaseSeed } : {}),
    });
  });

  const [initialPersistenceSnapshot, setInitialPersistenceSnapshot] = useState(
    () =>
      effectiveInitialRestoredSave
        ? buildPersistenceSnapshotFromRestoredState(effectiveInitialRestoredSave)
        : null
  );

  const [sessionProgress, dispatchProgress] = useReducer(
    gameReducer,
    undefined,
    () =>
      createInitialSessionProgressState(
        sessionMazeSceneData,
        effectiveInitialRestoredSave,
        {
          isSandbox: isInitialSandboxLaunch,
          sandboxConfig,
        }
      )
  );
  const [wayfinderHintsRemaining, setWayfinderHintsRemaining] = useState(
    DEFAULT_MAX_WAYFINDER_HINTS
  );
  const [toasts, setToasts] = useState(EMPTY_ARRAY);

  const [savedBaseline, setSavedBaseline] = useState(() =>
    effectiveInitialRestoredSave?.gameState
      ? createSavedBaseline({
          gameState: sessionProgress,
          elapsedMs: effectiveInitialRestoredSave.playtimeMs || 0,
        })
      : null
  );

  const [runTimer] = useState(() => {
    const timer = createRunTimer();
    if (effectiveInitialRestoredSave?.playtimeMs) {
      timer.reset(effectiveInitialRestoredSave.playtimeMs);
    }
    return timer;
  });
  const runTimerRef = useRef(runTimer);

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
      scareIntensity: gameplay?.scareIntensity,
      visualScaresEnabled: gameplay?.visualScaresEnabled,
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
    settingsContext?.gameplay?.scareIntensity,
    settingsContext?.gameplay?.visualScaresEnabled,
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
  const hudOverlayLayoutRef = useRef(null);
  const pauseBtnLayoutRef = useRef(null);
  const cameraToggleLayoutRef = useRef(null);
  const camera1pLayoutRef = useRef(null);
  const camera3pLayoutRef = useRef(null);
  const sandboxHudLayoutRef = useRef(null);
  const sandboxDiagBtnLayoutRef = useRef(null);
  const sandboxBrightnessBtnLayoutRef = useRef(null);
  const torchBtnLayoutRef = useRef(null);
  const hidingBtnLayoutRef = useRef(null);
  const hazardPrimaryBtnLayoutRef = useRef(null);
  const hazardSecondaryBtnLayoutRef = useRef(null);
  const weaponHudLayoutRef = useRef(null);
  const weaponActionsLayoutRef = useRef(null);
  const weaponAimLayoutRef = useRef(null);
  const weaponReloadLayoutRef = useRef(null);
  const weaponFireLayoutRef = useRef(null);
  const weaponToggleLayoutRef = useRef(null);
  const abilitySlotBoundsRef = useRef({});
  const actionButtonConfigRef = useRef({});
  const actionButtonCallbacksRef = useRef({});
  const weaponFeedbackTimerRef = useRef(null);
  const toastIdRef = useRef(0);
  const toastTimersRef = useRef(new Map());
  const sessionProgressRef = useRef(sessionProgress);
  const isExternalOverlayOpenRef = useRef(isExternalOverlayOpen);
  const isAppActiveRef = useRef(isAppActive);
  const latestPlayerCellRef = useRef(
    sessionProgress?.playerPos || sessionMazeSceneData?.maze?.start || null
  );
  const getSaveSnapshotRef = useRef(null);
  const savedBaselineRef = useRef(savedBaseline);
  const activeMazeSceneDataRef = useRef(activeMazeSceneData);
  const effectiveIsSandboxRef = useRef(isInitialSandboxLaunch);
  const sequenceStateRef = useRef(sequenceState);
  const arrivalActiveRef = useRef(false);
  const isTransitioningRef = useRef(isTransitioning);
  const autosaveSessionInstanceIdRef = useRef(
    `gameplay-${Date.now()}-${Math.floor(Math.random() * 1e6)}`
  );
  const [autosaveSessionEpoch, setAutosaveSessionEpoch] = useState(0);
  const autosaveSessionEpochRef = useRef(0);
  const autosaveLifecycleRef = useRef(null);
  const lastSyncedWeaponAmmoRef = useRef({
    flareAmmo: weaponHud.flareAmmo,
    maxFlareAmmo: weaponHud.maxFlareAmmo,
    chamberLoaded: weaponHud.chamberLoaded,
  });
  const hasWonRef = useRef(Boolean(sessionProgress?.hasWon));
  const isGameOverRef = useRef(Boolean(sessionProgress?.isGameOver));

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
        onActionButtonPressIn: (buttonId) => {
          setActiveTouchButtonId(buttonId);
        },
        onActionButtonPressOut: (buttonId) => {
          setActiveTouchButtonId((prev) => (prev === buttonId ? null : prev));
        },
        onActionButtonPressCancel: (buttonId) => {
          setActiveTouchButtonId((prev) => (prev === buttonId ? null : prev));
        },
        onActionButtonPress: (buttonId) => {
          actionButtonCallbacksRef.current?.[buttonId]?.();
        },
      }),
    [setSprintHeld, syncCombinedMovementInput]
  );

  const syncActionButtonsInRouter = useCallback(() => {
    if (Platform.OS === 'web') {
      touchRouter.setBounds({ actionButtons: EMPTY_ARRAY });
      return;
    }

    const cfg = actionButtonConfigRef.current || {};
    const nextButtons = [];

    if (cfg.isTopHudVisible && hudOverlayLayoutRef.current) {
      const hx = hudOverlayLayoutRef.current.x;
      const hy = hudOverlayLayoutRef.current.y;
      const pauseLayout = pauseBtnLayoutRef.current;
      if (pauseLayout && pauseLayout.width > 0 && pauseLayout.height > 0) {
        nextButtons.push({
          id: 'pause',
          x: hx + pauseLayout.x,
          y: hy + pauseLayout.y,
          width: pauseLayout.width,
          height: pauseLayout.height,
          padding: resolveMinTouchTargetPadding(
            pauseLayout,
            44,
            {
              top: cfg.isCompactTopHud ? 11 : 8,
              right: cfg.isCompactTopHud ? 8 : 3,
              bottom: cfg.isCompactTopHud ? 3 : 8,
              left: 8,
            },
            cfg.isCompactTopHud ? { bottom: 3 } : { right: 3 }
          ),
          disabled: Boolean(cfg.pauseDisabled),
        });
      }

      const toggleLayout = cameraToggleLayoutRef.current;
      if (toggleLayout) {
        const tx = hx + toggleLayout.x;
        const ty = hy + toggleLayout.y;
        const c1 = camera1pLayoutRef.current;
        if (c1 && c1.width > 0 && c1.height > 0) {
          nextButtons.push({
            id: 'camera:1p',
            x: tx + c1.x,
            y: ty + c1.y,
            width: c1.width,
            height: c1.height,
            padding: resolveMinTouchTargetPadding(
              c1,
              44,
              {
                top: cfg.isCompactTopHud ? 3 : 8,
                right: 1,
                bottom: cfg.isCompactTopHud ? 13 : 8,
                left: 8,
              },
              {
                top: cfg.isCompactTopHud ? 3 : 14,
                right: 1,
                bottom: 16,
                left: 10,
              }
            ),
            disabled: Boolean(cfg.controlsBlocked),
          });
        }
        const c3 = camera3pLayoutRef.current;
        if (c3 && c3.width > 0 && c3.height > 0) {
          nextButtons.push({
            id: 'camera:3p',
            x: tx + c3.x,
            y: ty + c3.y,
            width: c3.width,
            height: c3.height,
            padding: resolveMinTouchTargetPadding(
              c3,
              44,
              {
                top: cfg.isCompactTopHud ? 3 : 8,
                right: 8,
                bottom: cfg.isCompactTopHud ? 13 : 8,
                left: 1,
              },
              {
                top: cfg.isCompactTopHud ? 3 : 14,
                right: 10,
                bottom: 16,
                left: 1,
              }
            ),
            disabled: Boolean(cfg.controlsBlocked),
          });
        }
      }
    }

    if (cfg.isSandboxHudVisible && sandboxHudLayoutRef.current) {
      const sx = sandboxHudLayoutRef.current.x;
      const sy = sandboxHudLayoutRef.current.y;
      const diagRect = sandboxDiagBtnLayoutRef.current;
      if (diagRect && diagRect.width > 0 && diagRect.height > 0) {
        nextButtons.push({
          id: 'sandbox:diagnostics',
          x: sx + diagRect.x,
          y: sy + diagRect.y,
          width: diagRect.width,
          height: diagRect.height,
          padding: resolveMinTouchTargetPadding(
            diagRect,
            44,
            { top: 8, right: 2, bottom: 8, left: 6 },
            { right: 2 }
          ),
          disabled: Boolean(cfg.sandboxHudDisabled),
        });
      }
      if (cfg.isDevBrightnessAllowed) {
        const brightRect = sandboxBrightnessBtnLayoutRef.current;
        if (brightRect && brightRect.width > 0 && brightRect.height > 0) {
          nextButtons.push({
            id: 'sandbox:brightness',
            x: sx + brightRect.x,
            y: sy + brightRect.y,
            width: brightRect.width,
            height: brightRect.height,
            padding: resolveMinTouchTargetPadding(
              brightRect,
              44,
              { top: 8, right: 8, bottom: 8, left: 2 },
              { left: 2 }
            ),
            disabled: Boolean(cfg.sandboxHudDisabled),
          });
        }
      }
    }

    if (cfg.isWeaponHudVisible) {
      const tb = torchBtnLayoutRef.current;
      if (tb && tb.width > 0 && tb.height > 0) {
        nextButtons.push({
          id: 'torch',
          x: tb.x,
          y: tb.y,
          width: tb.width,
          height: tb.height,
          padding: resolveMinTouchTargetPadding(tb, 44, 6),
          disabled: Boolean(cfg.isTorchDisabled),
        });
      }

      if (cfg.isHidingActionVisible) {
        const hb = hidingBtnLayoutRef.current;
        if (hb && hb.width > 0 && hb.height > 0) {
          nextButtons.push({
            id: 'hiding:interact',
            x: hb.x,
            y: hb.y,
            width: hb.width,
            height: hb.height,
            padding: resolveMinTouchTargetPadding(hb, 44, 6),
            disabled: Boolean(cfg.isHidingActionDisabled),
          });
        }
      }

      if (cfg.isHazardPrimaryVisible) {
        const hpb = hazardPrimaryBtnLayoutRef.current;
        if (hpb && hpb.width > 0 && hpb.height > 0) {
          nextButtons.push({
            id: 'hazard:primary',
            x: hpb.x,
            y: hpb.y,
            width: hpb.width,
            height: hpb.height,
            padding: resolveMinTouchTargetPadding(hpb, 44, 6),
            disabled: Boolean(cfg.isHazardPrimaryDisabled),
          });
        }
      }

      if (cfg.isHazardSecondaryVisible) {
        const hsb = hazardSecondaryBtnLayoutRef.current;
        if (hsb && hsb.width > 0 && hsb.height > 0) {
          nextButtons.push({
            id: 'hazard:secondary',
            x: hsb.x,
            y: hsb.y,
            width: hsb.width,
            height: hsb.height,
            padding: resolveMinTouchTargetPadding(hsb, 44, 6),
            disabled: Boolean(cfg.isHazardSecondaryDisabled),
          });
        }
      }

      const wh = weaponHudLayoutRef.current;
      if (wh) {
        const wx = wh.x;
        const wy = wh.y;
        const wt = weaponToggleLayoutRef.current;
        if (wt && wt.width > 0 && wt.height > 0) {
          nextButtons.push({
            id: 'weapon:toggle',
            x: wx + wt.x,
            y: wy + wt.y,
            width: wt.width,
            height: wt.height,
            padding: resolveMinTouchTargetPadding(
              wt,
              44,
              { top: 2, right: 8, bottom: 10, left: 8 },
              { top: 2 }
            ),
            disabled: Boolean(cfg.weaponToggleDisabled),
          });
        }

        const wa = weaponActionsLayoutRef.current;
        if (cfg.isFlareEquipped && wa) {
          const ax = wx + wa.x;
          const ay = wy + wa.y;
          const aim = weaponAimLayoutRef.current;
          if (aim && aim.width > 0 && aim.height > 0) {
            nextButtons.push({
              id: 'weapon:aim',
              x: ax + aim.x,
              y: ay + aim.y,
              width: aim.width,
              height: aim.height,
              padding: resolveMinTouchTargetPadding(
                aim,
                44,
                { top: 10, right: 2, bottom: 2, left: 6 },
                { right: 2, bottom: 2 }
              ),
              disabled: Boolean(cfg.weaponAimDisabled),
            });
          }
          const reload = weaponReloadLayoutRef.current;
          if (reload && reload.width > 0 && reload.height > 0) {
            nextButtons.push({
              id: 'weapon:reload',
              x: ax + reload.x,
              y: ay + reload.y,
              width: reload.width,
              height: reload.height,
              padding: resolveMinTouchTargetPadding(
                reload,
                44,
                { top: 10, right: 2, bottom: 2, left: 2 },
                { left: 2, right: 2, bottom: 2 }
              ),
              disabled: Boolean(cfg.weaponReloadDisabled),
            });
          }
          const fire = weaponFireLayoutRef.current;
          if (fire && fire.width > 0 && fire.height > 0) {
            nextButtons.push({
              id: 'weapon:fire',
              x: ax + fire.x,
              y: ay + fire.y,
              width: fire.width,
              height: fire.height,
              padding: resolveMinTouchTargetPadding(
                fire,
                44,
                { top: 10, right: 6, bottom: 2, left: 2 },
                { left: 2, bottom: 2 }
              ),
              disabled: Boolean(cfg.weaponFireDisabled),
            });
          }
        }
      }
    }

    if (cfg.isGameplayHudVisible && abilitySlotBoundsRef.current) {
      const slots = abilitySlotBoundsRef.current;
      const slotIds = Object.keys(slots);
      for (let i = 0; i < slotIds.length; i += 1) {
        const slotId = slotIds[i];
        const rect = slots[slotId];
        if (!rect || rect.width <= 0 || rect.height <= 0) continue;

        const abilityPadding = resolveMinTouchTargetPadding(
          rect,
          44,
          { top: 12, right: 1, bottom: 12, left: 1 },
          { left: 1, right: 1 }
        );

        if (slotId === 'ability:wayfinder_hint') {
          if (!cfg.wayfinderEnabled) continue;
          nextButtons.push({
            id: slotId,
            x: rect.x,
            y: rect.y,
            width: rect.width,
            height: rect.height,
            padding: abilityPadding,
            disabled: Boolean(cfg.controlsBlocked || cfg.wayfinderHintsRemaining <= 0),
          });
          continue;
        }

        if (slotId.startsWith('ability:')) {
          const abilityType = slotId.slice('ability:'.length);
          const count = Math.max(0, Number(cfg.inventory?.[abilityType]) || 0);
          let isActive = false;
          if (abilityType === COLLECTIBLE_TYPES.PHANTOM_VEIL) {
            isActive = (cfg.activeEffects?.phantomVeilRemainingMs || 0) > 0;
          } else if (abilityType === COLLECTIBLE_TYPES.TIME_FRAGMENT) {
            isActive = (cfg.activeEffects?.timeFragmentRemainingMs || 0) > 0;
          } else if (abilityType === COLLECTIBLE_TYPES.WATCHERS_EYE) {
            isActive = (cfg.activeEffects?.watchersEyeRemainingMs || 0) > 0;
          }
          const isEchoPulse = abilityType === COLLECTIBLE_TYPES.ECHO_PULSE;
          nextButtons.push({
            id: slotId,
            x: rect.x,
            y: rect.y,
            width: rect.width,
            height: rect.height,
            padding: abilityPadding,
            disabled: Boolean(
              cfg.controlsBlocked || count <= 0 || (!isEchoPulse && isActive)
            ),
          });
        }
      }
    }

    touchRouter.setBounds({ actionButtons: nextButtons });
  }, [touchRouter]);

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
        event?.nativeEvent?.touches,
        getPointerOriginOffset()
      );
    },
    [getPointerOriginOffset, touchRouter]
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

  const handleHudOverlayLayout = useCallback(
    (event) => {
      const l = event?.nativeEvent?.layout;
      if (!l) return;
      hudOverlayLayoutRef.current = { x: l.x, y: l.y, width: l.width, height: l.height };
      const w = Math.round(l.width || 0);
      const h = Math.round(l.height || 0);
      if (w > 0 && h > 0) {
        setTopHudOverlaySize((prev) =>
          prev.width === w && prev.height === h ? prev : { width: w, height: h }
        );
      }
      syncActionButtonsInRouter();
    },
    [syncActionButtonsInRouter]
  );

  const handlePauseBtnLayout = useCallback(
    (event) => {
      const l = event?.nativeEvent?.layout;
      if (!l) return;
      pauseBtnLayoutRef.current = { x: l.x, y: l.y, width: l.width, height: l.height };
      syncActionButtonsInRouter();
    },
    [syncActionButtonsInRouter]
  );

  const handleCameraToggleLayout = useCallback(
    (event) => {
      const l = event?.nativeEvent?.layout;
      if (!l) return;
      cameraToggleLayoutRef.current = { x: l.x, y: l.y, width: l.width, height: l.height };
      syncActionButtonsInRouter();
    },
    [syncActionButtonsInRouter]
  );

  const handleCamera1pLayout = useCallback(
    (event) => {
      const l = event?.nativeEvent?.layout;
      if (!l) return;
      camera1pLayoutRef.current = { x: l.x, y: l.y, width: l.width, height: l.height };
      syncActionButtonsInRouter();
    },
    [syncActionButtonsInRouter]
  );

  const handleCamera3pLayout = useCallback(
    (event) => {
      const l = event?.nativeEvent?.layout;
      if (!l) return;
      camera3pLayoutRef.current = { x: l.x, y: l.y, width: l.width, height: l.height };
      syncActionButtonsInRouter();
    },
    [syncActionButtonsInRouter]
  );

  const handleSandboxHudLayout = useCallback(
    (event) => {
      const l = event?.nativeEvent?.layout;
      if (!l) return;
      sandboxHudLayoutRef.current = { x: l.x, y: l.y, width: l.width, height: l.height };
      const h = Math.round(l.height || 0);
      if (h > 0) {
        setSandboxHudHeight((prev) => (prev === h ? prev : h));
      }
      syncActionButtonsInRouter();
    },
    [syncActionButtonsInRouter]
  );

  const handleSandboxDiagBtnLayout = useCallback(
    (event) => {
      const l = event?.nativeEvent?.layout;
      if (!l) return;
      sandboxDiagBtnLayoutRef.current = { x: l.x, y: l.y, width: l.width, height: l.height };
      syncActionButtonsInRouter();
    },
    [syncActionButtonsInRouter]
  );

  const handleSandboxBrightnessBtnLayout = useCallback(
    (event) => {
      const l = event?.nativeEvent?.layout;
      if (!l) return;
      sandboxBrightnessBtnLayoutRef.current = {
        x: l.x,
        y: l.y,
        width: l.width,
        height: l.height,
      };
      syncActionButtonsInRouter();
    },
    [syncActionButtonsInRouter]
  );

  const handleTorchBtnLayout = useCallback(
    (event) => {
      const l = event?.nativeEvent?.layout;
      if (!l) return;
      torchBtnLayoutRef.current = { x: l.x, y: l.y, width: l.width, height: l.height };
      syncActionButtonsInRouter();
    },
    [syncActionButtonsInRouter]
  );

  const handleHidingBtnLayout = useCallback(
    (event) => {
      const l = event?.nativeEvent?.layout;
      if (!l) return;
      hidingBtnLayoutRef.current = { x: l.x, y: l.y, width: l.width, height: l.height };
      syncActionButtonsInRouter();
    },
    [syncActionButtonsInRouter]
  );

  const handleHazardPrimaryBtnLayout = useCallback(
    (event) => {
      const l = event?.nativeEvent?.layout;
      if (!l) return;
      hazardPrimaryBtnLayoutRef.current = {
        x: l.x,
        y: l.y,
        width: l.width,
        height: l.height,
      };
      syncActionButtonsInRouter();
    },
    [syncActionButtonsInRouter]
  );

  const handleHazardSecondaryBtnLayout = useCallback(
    (event) => {
      const l = event?.nativeEvent?.layout;
      if (!l) return;
      hazardSecondaryBtnLayoutRef.current = {
        x: l.x,
        y: l.y,
        width: l.width,
        height: l.height,
      };
      syncActionButtonsInRouter();
    },
    [syncActionButtonsInRouter]
  );

  const handleWeaponHudLayout = useCallback(
    (event) => {
      const l = event?.nativeEvent?.layout;
      if (!l) return;
      weaponHudLayoutRef.current = { x: l.x, y: l.y, width: l.width, height: l.height };
      const h = Math.round(l.height || 0);
      if (h > 0) {
        setWeaponHudHeight((prev) => (prev === h ? prev : h));
      }
      syncActionButtonsInRouter();
    },
    [syncActionButtonsInRouter]
  );

  const handleWeaponActionsLayout = useCallback(
    (event) => {
      const l = event?.nativeEvent?.layout;
      if (!l) return;
      weaponActionsLayoutRef.current = { x: l.x, y: l.y, width: l.width, height: l.height };
      syncActionButtonsInRouter();
    },
    [syncActionButtonsInRouter]
  );

  const handleWeaponAimLayout = useCallback(
    (event) => {
      const l = event?.nativeEvent?.layout;
      if (!l) return;
      weaponAimLayoutRef.current = { x: l.x, y: l.y, width: l.width, height: l.height };
      syncActionButtonsInRouter();
    },
    [syncActionButtonsInRouter]
  );

  const handleWeaponReloadLayout = useCallback(
    (event) => {
      const l = event?.nativeEvent?.layout;
      if (!l) return;
      weaponReloadLayoutRef.current = { x: l.x, y: l.y, width: l.width, height: l.height };
      syncActionButtonsInRouter();
    },
    [syncActionButtonsInRouter]
  );

  const handleWeaponFireLayout = useCallback(
    (event) => {
      const l = event?.nativeEvent?.layout;
      if (!l) return;
      weaponFireLayoutRef.current = { x: l.x, y: l.y, width: l.width, height: l.height };
      syncActionButtonsInRouter();
    },
    [syncActionButtonsInRouter]
  );

  const handleWeaponToggleLayout = useCallback(
    (event) => {
      const l = event?.nativeEvent?.layout;
      if (!l) return;
      weaponToggleLayoutRef.current = { x: l.x, y: l.y, width: l.width, height: l.height };
      syncActionButtonsInRouter();
    },
    [syncActionButtonsInRouter]
  );

  const handleAbilitySlotBoundsChange = useCallback(
    (nextBounds) => {
      abilitySlotBoundsRef.current =
        nextBounds && typeof nextBounds === 'object' ? nextBounds : {};
      syncActionButtonsInRouter();
    },
    [syncActionButtonsInRouter]
  );

  const handleStaminaHudLayout = useCallback((event) => {
    const h = Math.round(event?.nativeEvent?.layout?.height || 0);
    if (h > 0) {
      setStaminaHudHeight((prev) => (prev === h ? prev : h));
    }
  }, []);

  const handleVitalsBarLayout = useCallback((layout) => {
    const h = Math.round(layout?.height || 0);
    if (h > 0) {
      setVitalsBarHeight((prev) => (prev === h ? prev : h));
    }
  }, []);

  const handleAbilityStripHeightChange = useCallback((nextHeight) => {
    const h = Math.max(0, Math.round(Number(nextHeight) || 0));
    setAbilityStripHeight((prev) => (prev === h ? prev : h));
  }, []);

  const handleHidingBannerLayout = useCallback((event) => {
    const h = Math.round(event?.nativeEvent?.layout?.height || 0);
    if (h > 0) {
      setHidingBannerHeight((prev) => (prev === h ? prev : h));
    }
  }, []);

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

  const clearNotifications = useCallback(() => {
    if (toastTimersRef.current.size > 0) {
      for (const timerId of toastTimersRef.current.values()) {
        clearTimeout(timerId);
      }
      toastTimersRef.current.clear();
    }
    setToasts(EMPTY_ARRAY);
    clearAudioSubtitles?.('clear_notifications');
  }, [clearAudioSubtitles]);

  const pushToast = useCallback(
    (message, tone = 'info', durationMs = 2400, dedupeKey = null) => {
      if (!message || typeof message !== 'string') return;
      const resolvedKey = dedupeKey || `${tone}:${message}`;

      setToasts((prev) => {
        const existingIndex = prev.findIndex((item) => item.dedupeKey === resolvedKey);
        if (existingIndex !== -1) {
          const existing = prev[existingIndex];
          const prevTimer = toastTimersRef.current.get(existing.id);
          if (prevTimer) {
            clearTimeout(prevTimer);
          }
          const refreshedTimerId = setTimeout(() => {
            toastTimersRef.current.delete(existing.id);
            setToasts((curr) => curr.filter((item) => item.id !== existing.id));
          }, durationMs);
          toastTimersRef.current.set(existing.id, refreshedTimerId);

          if (existing.message === message && existing.tone === tone) {
            return prev;
          }
          const next = prev.slice();
          next[existingIndex] = { ...existing, message, tone };
          return next;
        }

        const id = (toastIdRef.current += 1);
        const timerId = setTimeout(() => {
          toastTimersRef.current.delete(id);
          setToasts((curr) => curr.filter((item) => item.id !== id));
        }, durationMs);
        toastTimersRef.current.set(id, timerId);

        const kept = prev.slice(-1);
        if (prev.length > kept.length) {
          const evicted = prev[0];
          const evictedTimer = toastTimersRef.current.get(evicted.id);
          if (evictedTimer) {
            clearTimeout(evictedTimer);
            toastTimersRef.current.delete(evicted.id);
          }
        }
        return [...kept, { id, message, tone, dedupeKey: resolvedKey }];
      });
    },
    []
  );

  const touchHapticsEnabled = settingsContext?.controls?.touchHaptics ?? true;
  const subtitlesEnabled = Boolean(settingsContext?.audio?.subtitles);

  const playCueWithSubtitle = useCallback(
    (itemOrCueKey) => {
      if (!playCollectibleSfx) return;
      const result = playCollectibleSfx(itemOrCueKey);
      if (subtitlesEnabled && result?.subtitle) {
        let priority = 8;
        if (result.cueKey === 'gate_unlock') {
          priority = 12;
        } else if (result.cueKey === 'keycard') {
          priority = 10;
        } else if (
          result.cueKey === 'echo_reveal' ||
          result.cueKey === 'echo_pulse' ||
          result.cueKey === 'ability' ||
          result.cueKey === 'warding_charm'
        ) {
          priority = 9;
        } else if (result.cueKey === 'rejected') {
          priority = 6;
        }
        emitAudioSubtitle?.(result.subtitle, {
          category: 'sfx',
          priority,
        });
      }
    },
    [emitAudioSubtitle, playCollectibleSfx, subtitlesEnabled]
  );

  const emitProgressEventFeedback = useCallback(
    (event) => {
      if (!event) return;
      if (event.type === 'item_collected') {
        playCueWithSubtitle(event.item?.type);
        triggerPickupHaptic(touchHapticsEnabled);
        if (event.message) {
          pushToast(
            event.message,
            'success',
            2400,
            `collected:${event.item?.type || 'item'}`
          );
        }
      } else if (event.type === 'item_pickup_rejected') {
        playCueWithSubtitle('rejected');
        triggerRejectedHaptic(touchHapticsEnabled);
        if (event.message) {
          pushToast(
            event.message,
            'warning',
            2100,
            `pickup_rejected:${event.reason || 'item'}`
          );
        }
      } else if (event.type === 'keycard_collected') {
        playCueWithSubtitle('keycard');
        triggerKeycardHaptic(touchHapticsEnabled);
        if (event.message) {
          pushToast(event.message, 'info', 2600, 'keycard_collected');
        }
      } else if (event.type === 'gate_unlocked') {
        playCueWithSubtitle('gate_unlock');
        triggerGateUnlockHaptic(touchHapticsEnabled);
        if (event.message) {
          pushToast(event.message, 'success', 3200, 'gate_unlocked');
        }
      } else if (event.type === 'ability_activated') {
        playCueWithSubtitle(event.abilityType);
        triggerAbilityHaptic(touchHapticsEnabled);
        if (event.message) {
          pushToast(
            event.message,
            'info',
            2400,
            `ability:${event.abilityType || 'active'}`
          );
        }
      } else if (event.type === 'exit') {
        playCueWithSubtitle('gate_unlock');
        triggerGateUnlockHaptic(touchHapticsEnabled);
      }
    },
    [playCueWithSubtitle, pushToast, touchHapticsEnabled]
  );

  const flushPendingPlayerCell = useCallback((shouldDispatch = true) => {
    const latestCell = latestPlayerCellRef.current;
    const current = sessionProgressRef.current;
    if (
      !current ||
      !latestCell ||
      !Number.isInteger(latestCell.row) ||
      !Number.isInteger(latestCell.col)
    ) {
      return current;
    }
    const prevCell = current.playerPos;
    if (
      prevCell &&
      prevCell.row === latestCell.row &&
      prevCell.col === latestCell.col
    ) {
      return current;
    }
    const syncAction = {
      type: 'SYNC_PLAYER_CELL',
      row: latestCell.row,
      col: latestCell.col,
      skipCollectibles: true,
    };
    const nextProgress = gameReducer(current, syncAction);
    if (nextProgress !== current) {
      sessionProgressRef.current = nextProgress;
      if (shouldDispatch) {
        dispatchProgress(syncAction);
      }
    }
    return sessionProgressRef.current;
  }, []);

  const clearLevelTransitionTimers = useCallback(() => {
    const timers = levelTransitionTimersRef.current;
    if (timers.phaseTimeoutId !== null) {
      clearTimeout(timers.phaseTimeoutId);
      timers.phaseTimeoutId = null;
    }
    if (timers.safetyTimeoutId !== null) {
      clearTimeout(timers.safetyTimeoutId);
      timers.safetyTimeoutId = null;
    }
    if (timers.graceTimeoutId !== null) {
      clearTimeout(timers.graceTimeoutId);
      timers.graceTimeoutId = null;
    }
  }, []);

  const cancelActiveLevelTransition = useCallback(
    (error = null) => {
      clearLevelTransitionTimers();
      committedTransitionIdRef.current = 0;
      minTravelElapsedRef.current = { transitionId: 0, elapsed: false };
      levelTransitionSourceProgressRef.current = null;
      const prev = levelTransitionRef.current;
      if (!prev?.active) {
        return;
      }
      const next = {
        ...cancelElevatorTransitionState(prev, error),
        cancelled: true,
      };
      levelTransitionRef.current = next;
      setLevelTransition(next);
      stopElevatorCues?.({ immediate: true });
    },
    [clearLevelTransitionTimers, stopElevatorCues]
  );

  const handleOpenPause = useCallback(() => {
    if (
      !isViewportReadyRef.current ||
      pendingRestartRunIdRef.current !== null ||
      isTransitioning ||
      levelTransitionRef.current?.active ||
      isPauseMenuOpenRef.current ||
      isDiagnosticsOpenRef.current ||
      hasWonRef.current ||
      isGameOverRef.current
    ) {
      return;
    }
    touchRouter.resetAll();
    resetAllControlInputs();
    viewportBridgeRef.current?.setWeaponAiming?.(false);
    clearWeaponFeedback();
    flushPendingPlayerCell(true);
    setPauseSnapshot(getSaveSnapshotRef.current?.() || null);
    setIsPauseMenuOpen(true);
  }, [
    clearWeaponFeedback,
    flushPendingPlayerCell,
    isTransitioning,
    resetAllControlInputs,
    touchRouter,
  ]);

  const handleResume = useCallback(() => {
    setPauseSnapshot(null);
    setIsPauseMenuOpen(false);
  }, []);

  const applyRestartStateReset = useCallback(
    (action, nextMazeSceneData = null, options = {}) => {
      cancelActiveLevelTransition();
      stopElevatorCues?.({ immediate: true });
      resetEnemyAudio?.();
      resetHazardAudio?.();
      resetHorrorDirectorAudio?.();
      resetAdaptiveMusic?.();
      resetPlayerVocals?.();
      clearAudioSubtitles?.('restart_reset');
      touchRouter.resetAll();
      resetAllControlInputs();
      viewportBridgeRef.current?.setWeaponAiming?.(false);
      clearWeaponFeedback();
      clearNotifications();
      autosaveLifecycleRef.current?.cleanupForSession?.(
        `${autosaveSessionInstanceIdRef.current}-epoch-${autosaveSessionEpochRef.current}`
      );
      markSessionBoundary?.({ resetCheckpointHistory: true });
      const nextAutosaveEpoch = autosaveSessionEpochRef.current + 1;
      autosaveSessionEpochRef.current = nextAutosaveEpoch;
      setAutosaveSessionEpoch(nextAutosaveEpoch);

      const current = sessionProgressRef.current;
      const nextProgress = gameReducer(current, action);
      sessionProgressRef.current = nextProgress;
      latestPlayerCellRef.current =
        nextProgress?.playerPos ||
        nextMazeSceneData?.maze?.start ||
        nextProgress?.maze?.start ||
        null;
      if (nextMazeSceneData) {
        setSessionMazeSceneData(nextMazeSceneData);
      }
      dispatchProgress(action);

      const nextInitialWeapon = buildInitialWeaponHud(nextProgress);
      lastSyncedWeaponAmmoRef.current = {
        flareAmmo: nextInitialWeapon.flareAmmo,
        maxFlareAmmo: nextInitialWeapon.maxFlareAmmo,
        chamberLoaded: nextInitialWeapon.chamberLoaded,
      };

      setInitialPersistenceSnapshot({
        player: null,
        weapon: {
          equippedSlot: WEAPON_SLOTS.EMPTY_HANDS,
          flareAmmo: nextInitialWeapon.flareAmmo,
          maxFlareAmmo: nextInitialWeapon.maxFlareAmmo,
          chamberLoaded: nextInitialWeapon.chamberLoaded,
        },
        flashlight: {
          active: false,
          battery: nextProgress?.battery ?? DEFAULT_MAX_BATTERY,
          maxBattery: nextProgress?.maxBattery ?? DEFAULT_MAX_BATTERY,
        },
      });
      setSavedBaseline(null);
      runTimerRef.current?.reset(0);
      setSpecialCameraState(null);
      const resetStamina = buildStaminaHudSnapshot();
      staminaHudRef.current = resetStamina;
      topRightVitalsRef.current?.setStamina(resetStamina);
      const resetFlashlight = buildFlashlightHudSnapshot({
        active: false,
        battery: nextProgress?.battery,
        maxBattery: nextProgress?.maxBattery,
      });
      flashlightHudRef.current = resetFlashlight;
      topRightVitalsRef.current?.setFlashlight(resetFlashlight);
      setTorchButtonFlags(extractTorchButtonFlags(resetFlashlight));
      prevFlashlightActiveRef.current = false;
      setWeaponHud(nextInitialWeapon);
      setWayfinderHintsRemaining(DEFAULT_MAX_WAYFINDER_HINTS);
      liveAbilityClockRef.current = {
        effects: cloneAbilityEffectTimers(nextProgress?.activeEffects),
        echoPulseRemainingMs: 0,
        pendingDeltaMs: 0,
      };
      setIsEchoPulseHudActive(false);
      abilityHotbarRef.current?.setTimers(
        liveAbilityClockRef.current.effects,
        0
      );

      const nextRunId = runIdRef.current + 1;
      runIdRef.current = nextRunId;
      pendingRestartRunIdRef.current = nextRunId;
      setPendingRestartRunId(nextRunId);
      setArrivalEntryPath(
        options?.arrivalEntryPath || ARRIVAL_ENTRY_PATHS.REPLAY_LEVEL
      );
      setSequenceState({
        spawnActive: false,
        spawnStage: SPAWN_SEQUENCE_STAGES.IDLE,
        extractionActive: false,
      });
      setRunId(nextRunId);
      setPauseSnapshot(null);
      setIsPauseMenuOpen(false);
      setIsDiagnosticsOpen(false);
      setDevBrightnessOverride(false);
    },
    [
      markSessionBoundary,
      cancelActiveLevelTransition,
      clearAudioSubtitles,
      clearNotifications,
      clearWeaponFeedback,
      resetAllControlInputs,
      resetAdaptiveMusic,
      resetEnemyAudio,
      resetHazardAudio,
      resetHorrorDirectorAudio,
      resetPlayerVocals,
      stopElevatorCues,
      touchRouter,
    ]
  );

  const handleRestart = useCallback(() => {
    if (pendingRestartRunIdRef.current !== null) {
      return;
    }
    const current = sessionProgressRef.current;
    const replayAction = createReplayLevelAction(current);
    applyRestartStateReset(replayAction, null, {
      arrivalEntryPath: ARRIVAL_ENTRY_PATHS.REPLAY_LEVEL,
    });
  }, [applyRestartStateReset]);

  const handleRestartNewSeed = useCallback(() => {
    if (pendingRestartRunIdRef.current !== null) {
      return;
    }
    if (typeof onRestartNewSeed === 'function') {
      onRestartNewSeed();
      return;
    }
    const current = sessionProgressRef.current;
    const activeInSandbox = Boolean(
      isSandboxSession(current) ||
        isSandbox ||
        sandboxConfig?.mode === 'sandbox'
    );

    if (activeInSandbox) {
      const currentSandboxConfig =
        current?.sandboxConfig ??
        sandboxConfig ??
        activeMazeSceneData?.maze?.sandboxConfig ??
        null;
      const previousSeed =
        current?.baseSeed ??
        current?.seed ??
        activeMazeSceneData?.metadata?.baseSeed ??
        initialBaseSeed ??
        initialSeed ??
        currentSandboxConfig?.seed ??
        null;
      const resetPlan = resetSandboxSession(
        {
          isSandbox: true,
          sandboxConfig: currentSandboxConfig,
          sandboxPayload: current?.sandboxPayload ?? null,
          baseSeed: previousSeed,
        },
        {
          resetMode: SANDBOX_RESET_MODES.NEW_SEED,
          previousBaseSeed: previousSeed,
          progressionConfig: current?.progressionConfig ?? undefined,
        }
      );

      if (
        currentSandboxConfig?.seed !== null &&
        currentSandboxConfig?.seed !== undefined
      ) {
        if (typeof onSandboxConfigUpdate === 'function') {
          onSandboxConfigUpdate(resetPlan.sandboxConfig);
        } else {
          saveSandboxConfigAsync(resetPlan.sandboxConfig).catch(() => {});
        }
      }

      const startSandboxAction = createStartSandboxAction(
        resetPlan.sandboxConfig,
        {
          baseSeed: resetPlan.baseSeed,
          seed: resetPlan.seed,
          level: resetPlan.level,
          objectivesEnabled: resetPlan.objectivesEnabled,
          ...(current?.progressionConfig
            ? { progressionConfig: current.progressionConfig }
            : {}),
        }
      );
      const nextMazeSceneData = createMazeSceneData({
        maze: startSandboxAction.maze,
      });
      applyRestartStateReset(startSandboxAction, nextMazeSceneData, {
        arrivalEntryPath: ARRIVAL_ENTRY_PATHS.FRESH_GAME,
      });
      return;
    }

    const currentLevel = normalizeLevel(
      current?.currentLevel ??
        activeMazeSceneData?.metadata?.level ??
        initialLevel
    );
    const previousSeed =
      current?.baseSeed ??
      current?.seed ??
      initialBaseSeed ??
      initialSeed ??
      null;
    const freshBaseSeed = generateFreshBaseSeed(previousSeed);
    const progressionConfig = current?.progressionConfig ?? undefined;
    const levelConfig = getLevelConfig(
      currentLevel,
      freshBaseSeed,
      progressionConfig
    );
    const objectivesEnabled = current?.objectivesEnabled !== false;
    const nextMazeSceneData = createMazeSceneData({
      level: levelConfig.level,
      seed: levelConfig.seed,
      baseSeed: levelConfig.baseSeed,
      objectivesEnabled,
      ...(progressionConfig ? { progressionConfig } : {}),
    });
    const replayNewSeedAction = createReplayLevelAction(current, {
      maze: nextMazeSceneData.maze,
      seed: nextMazeSceneData.maze.seed,
      baseSeed: nextMazeSceneData.maze.baseSeed,
      objectivesEnabled,
    });
    applyRestartStateReset(replayNewSeedAction, nextMazeSceneData, {
      arrivalEntryPath: ARRIVAL_ENTRY_PATHS.REPLAY_LEVEL,
    });
  }, [
    activeMazeSceneData?.maze?.sandboxConfig,
    activeMazeSceneData?.metadata?.baseSeed,
    activeMazeSceneData?.metadata?.level,
    applyRestartStateReset,
    initialBaseSeed,
    initialLevel,
    initialSeed,
    isSandbox,
    onRestartNewSeed,
    onSandboxConfigUpdate,
    sandboxConfig,
  ]);

  const effectiveTransitionTimings = useMemo(
    () =>
      resolveElevatorTransitionTimings(null, Boolean(renderConfig.reducedMotion)),
    [renderConfig.reducedMotion]
  );

  const handleAdvanceLevel = useCallback(() => {
    const current = sessionProgressRef.current;
    if (
      isSandbox ||
      isTransitioning ||
      levelTransitionRef.current?.active ||
      !current?.hasWon
    ) {
      return;
    }

    const fromLevel =
      current.currentLevel ??
      activeMazeSceneData?.metadata?.level ??
      initialLevel ??
      1;
    const toLevel = getNextLevel(fromLevel);

    touchRouter.resetAll();
    resetAllControlInputs();
    viewportBridgeRef.current?.setWeaponAiming?.(false);
    clearWeaponFeedback();
    clearNotifications();
    setPauseSnapshot(null);
    setIsPauseMenuOpen(false);
    setIsDiagnosticsOpen(false);
    setDevBrightnessOverride(false);
    runTimerRef.current?.pause();

    levelTransitionSourceProgressRef.current = current;
    minTravelElapsedRef.current = { transitionId: 0, elapsed: false };
    setArrivalEntryPath(ARRIVAL_ENTRY_PATHS.NEXT_LEVEL);

    setLevelTransition((prev) => {
      if (prev.active) return prev;
      const started = beginElevatorTransitionState(prev, {
        fromLevel,
        toLevel,
        sourceRunId: runIdRef.current,
      });
      levelTransitionRef.current = started;
      return started;
    });
  }, [
    activeMazeSceneData?.metadata?.level,
    clearNotifications,
    clearWeaponFeedback,
    initialLevel,
    isSandbox,
    isTransitioning,
    resetAllControlInputs,
    touchRouter,
  ]);

  const handleMazeSwapped = useCallback(
    ({ maze: readyMaze, runId: readyRunId } = {}) => {
      if (
        pendingRestartRunIdRef.current !== null &&
        (typeof readyRunId !== 'number' ||
          readyRunId >= pendingRestartRunIdRef.current)
      ) {
        pendingRestartRunIdRef.current = null;
        setPendingRestartRunId(null);
      }

      const cur = levelTransitionRef.current;
      if (!cur?.active || cur.phase !== ELEVATOR_TRANSITION_PHASES.TRAVELING) {
        return;
      }
      const matchesTargetLevel =
        readyMaze && Number(readyMaze.level) === Number(cur.toLevel);
      const matchesNewRun =
        cur.sourceRunId == null ||
        (typeof readyRunId === 'number' && readyRunId > cur.sourceRunId);
      if (!matchesTargetLevel && !matchesNewRun) {
        return;
      }

      setLevelTransition((prev) => {
        if (!prev.active || prev.transitionId !== cur.transitionId) {
          return prev;
        }
        let updated = markElevatorTransitionSceneReady(prev);
        if (
          updated.active &&
          updated.phase === ELEVATOR_TRANSITION_PHASES.TRAVELING &&
          updated.mazeCommitted &&
          updated.sceneReady &&
          minTravelElapsedRef.current.transitionId === updated.transitionId &&
          minTravelElapsedRef.current.elapsed
        ) {
          clearLevelTransitionTimers();
          updated = advanceElevatorTransitionToOpening(updated);
        }
        levelTransitionRef.current = updated;
        return updated;
      });
    },
    [clearLevelTransitionTimers]
  );

  const isLevelTransitionActive = Boolean(
    levelTransition?.active &&
      levelTransition.phase !== ELEVATOR_TRANSITION_PHASES.IDLE
  );
  const levelTransitionActive = isLevelTransitionActive;
  const levelTransitionPhase = levelTransition.phase;
  const levelTransitionId = levelTransition.transitionId;

  useEffect(() => {
    if (!levelTransitionActive) {
      return undefined;
    }

    const phase = levelTransitionPhase;
    const transitionId = levelTransitionId;
    const timings = effectiveTransitionTimings;

    if (phase === ELEVATOR_TRANSITION_PHASES.CLOSING_DOORS) {
      let completed = false;
      levelTransitionTimersRef.current.phaseTimeoutId = setTimeout(() => {
        if (completed) return;
        completed = true;
        clearLevelTransitionTimers();
        setLevelTransition((prev) => {
          if (!prev.active || prev.transitionId !== transitionId) return prev;
          const next = advanceElevatorTransitionToTraveling(prev);
          levelTransitionRef.current = next;
          return next;
        });
      }, timings.doorsCloseDurationMs);

      return () => {
        completed = true;
        clearLevelTransitionTimers();
      };
    }

    if (phase === ELEVATOR_TRANSITION_PHASES.TRAVELING) {
      let completed = false;

      if (committedTransitionIdRef.current !== transitionId) {
        committedTransitionIdRef.current = transitionId;
        const sourceProgress =
          levelTransitionSourceProgressRef.current || sessionProgressRef.current;
        try {
          const advanceAction = createAdvanceLevelAction(sourceProgress, {
            requireVictory: true,
          });
          const nextProgress = gameReducer(sourceProgress, advanceAction);
          if (nextProgress === sourceProgress || !nextProgress?.maze) {
            throw new Error('Failed to advance to next level maze');
          }

          const nextMazeSceneData = createMazeSceneData({
            maze: nextProgress.maze,
          });
          const nextPersistence = {
            player: null,
            weapon: {
              equippedSlot: WEAPON_SLOTS.EMPTY_HANDS,
              flareAmmo: nextProgress.flareAmmo,
              maxFlareAmmo: nextProgress.maxFlareAmmo,
              chamberLoaded: nextProgress.chamberLoaded,
            },
            flashlight: {
              active: false,
              battery: nextProgress.battery,
              maxBattery: nextProgress.maxBattery,
            },
          };
          const nextInitialWeapon = buildInitialWeaponHud(nextProgress);
          lastSyncedWeaponAmmoRef.current = {
            flareAmmo: nextInitialWeapon.flareAmmo,
            maxFlareAmmo: nextInitialWeapon.maxFlareAmmo,
            chamberLoaded: nextInitialWeapon.chamberLoaded,
          };
          sessionProgressRef.current = nextProgress;
          latestPlayerCellRef.current =
            nextProgress?.playerPos || nextMazeSceneData?.maze?.start || null;

          setSessionMazeSceneData(nextMazeSceneData);
          setInitialPersistenceSnapshot(nextPersistence);
          dispatchProgress(advanceAction);
          setSavedBaseline(null);
          runTimerRef.current?.reset(0);
          setSpecialCameraState(null);
          const nextStamina = buildStaminaHudSnapshot();
          staminaHudRef.current = nextStamina;
          topRightVitalsRef.current?.setStamina(nextStamina);
          const nextFlashlight = buildFlashlightHudSnapshot({
            active: false,
            battery: nextProgress.battery,
            maxBattery: nextProgress.maxBattery,
          });
          flashlightHudRef.current = nextFlashlight;
          topRightVitalsRef.current?.setFlashlight(nextFlashlight);
          setTorchButtonFlags(extractTorchButtonFlags(nextFlashlight));
          prevFlashlightActiveRef.current = false;
          setWeaponHud(nextInitialWeapon);
          setWayfinderHintsRemaining(DEFAULT_MAX_WAYFINDER_HINTS);
          liveAbilityClockRef.current = {
            effects: cloneAbilityEffectTimers(nextProgress?.activeEffects),
            echoPulseRemainingMs: 0,
            pendingDeltaMs: 0,
          };
          setIsEchoPulseHudActive(false);
          abilityHotbarRef.current?.setTimers(
            liveAbilityClockRef.current.effects,
            0
          );
          pendingRestartRunIdRef.current = null;
          setPendingRestartRunId(null);
          setSequenceState({
            spawnActive: false,
            spawnStage: SPAWN_SEQUENCE_STAGES.IDLE,
            extractionActive: false,
          });
          const nextRunId = runIdRef.current + 1;
          runIdRef.current = nextRunId;
          setRunId(nextRunId);

          setLevelTransition((prev) => {
            if (!prev.active || prev.transitionId !== transitionId) return prev;
            const committed = markElevatorTransitionMazeCommitted(prev);
            levelTransitionRef.current = committed;
            return committed;
          });
        } catch (err) {
          cancelActiveLevelTransition(err);
          return undefined;
        }
      }

      levelTransitionTimersRef.current.phaseTimeoutId = setTimeout(() => {
        if (completed) return;
        minTravelElapsedRef.current = { transitionId, elapsed: true };
        setLevelTransition((prev) => {
          if (!prev.active || prev.transitionId !== transitionId) return prev;
          if (
            prev.phase === ELEVATOR_TRANSITION_PHASES.TRAVELING &&
            prev.mazeCommitted &&
            prev.sceneReady
          ) {
            completed = true;
            clearLevelTransitionTimers();
            const opened = advanceElevatorTransitionToOpening(prev);
            levelTransitionRef.current = opened;
            return opened;
          }
          return prev;
        });
      }, timings.travelMinDurationMs);

      levelTransitionTimersRef.current.safetyTimeoutId = setTimeout(() => {
        levelTransitionTimersRef.current.safetyTimeoutId = null;
        if (completed) return;
        const cur = levelTransitionRef.current;
        const outcome = resolveElevatorTravelTimeoutOutcome(cur, {
          stage: 'initial',
          transitionId,
        });
        if (!outcome) return;

        if (outcome.action === ELEVATOR_READINESS_TIMEOUT_ACTIONS.OPEN) {
          completed = true;
          minTravelElapsedRef.current = { transitionId, elapsed: true };
          clearLevelTransitionTimers();
          setLevelTransition((prev) => {
            if (!prev.active || prev.transitionId !== transitionId) return prev;
            const opened = advanceElevatorTransitionToOpening(prev);
            levelTransitionRef.current = opened;
            return opened;
          });
          return;
        }

        if (outcome.action === ELEVATOR_READINESS_TIMEOUT_ACTIONS.WAIT_GRACE) {
          const graceMs = resolveElevatorReadinessGraceMs();
          levelTransitionTimersRef.current.graceTimeoutId = setTimeout(() => {
            levelTransitionTimersRef.current.graceTimeoutId = null;
            if (completed) return;
            completed = true;
            clearLevelTransitionTimers();
            const graceCur = levelTransitionRef.current;
            const graceOutcome = resolveElevatorTravelTimeoutOutcome(graceCur, {
              stage: 'grace',
              transitionId,
            });
            if (!graceOutcome) return;

            if (
              graceOutcome.action === ELEVATOR_READINESS_TIMEOUT_ACTIONS.OPEN
            ) {
              minTravelElapsedRef.current = { transitionId, elapsed: true };
              setLevelTransition((prev) => {
                if (!prev.active || prev.transitionId !== transitionId) {
                  return prev;
                }
                const opened = advanceElevatorTransitionToOpening(prev);
                levelTransitionRef.current = opened;
                return opened;
              });
              return;
            }

            cancelActiveLevelTransition(new Error(graceOutcome.error));
          }, graceMs);
          return;
        }

        completed = true;
        clearLevelTransitionTimers();
        cancelActiveLevelTransition(new Error(outcome.error));
      }, timings.maxTravelTimeoutMs);

      return () => {
        completed = true;
        clearLevelTransitionTimers();
      };
    }

    if (phase === ELEVATOR_TRANSITION_PHASES.OPENING_DOORS) {
      let completed = false;
      levelTransitionTimersRef.current.phaseTimeoutId = setTimeout(() => {
        if (completed) return;
        completed = true;
        clearLevelTransitionTimers();
        minTravelElapsedRef.current = { transitionId: 0, elapsed: false };
        levelTransitionSourceProgressRef.current = null;
        setLevelTransition((prev) => {
          if (!prev.active || prev.transitionId !== transitionId) return prev;
          const finished = finishElevatorTransitionState(prev);
          levelTransitionRef.current = finished;
          return finished;
        });
      }, timings.doorsOpenDurationMs);

      return () => {
        completed = true;
        clearLevelTransitionTimers();
      };
    }

    return undefined;
  }, [
    cancelActiveLevelTransition,
    clearLevelTransitionTimers,
    effectiveTransitionTimings,
    levelTransitionActive,
    levelTransitionId,
    levelTransitionPhase,
  ]);

  const handleApplyRestoredSave = useCallback(
    (restoredData) => {
      if (
        !restoredData?.gameState?.maze ||
        isSandboxSession(restoredData.gameState)
      ) {
        return null;
      }

      cancelActiveLevelTransition();
      stopElevatorCues?.({ immediate: true });
      resetEnemyAudio?.();
      resetHazardAudio?.();
      resetHorrorDirectorAudio?.();
      resetAdaptiveMusic?.();
      resetPlayerVocals?.();
      clearAudioSubtitles?.('restore_cloud_save');
      touchRouter.resetAll();
      resetAllControlInputs();
      viewportBridgeRef.current?.setWeaponAiming?.(false);
      clearWeaponFeedback();
      clearNotifications();
      autosaveLifecycleRef.current?.cleanupForSession?.(
        `${autosaveSessionInstanceIdRef.current}-epoch-${autosaveSessionEpochRef.current}`
      );
      markSessionBoundary?.({ resetCheckpointHistory: true });
      const nextAutosaveEpoch = autosaveSessionEpochRef.current + 1;
      autosaveSessionEpochRef.current = nextAutosaveEpoch;
      setAutosaveSessionEpoch(nextAutosaveEpoch);
      if (typeof onExitSandboxMode === 'function') {
        onExitSandboxMode();
      }

      const nextMazeSceneData = createMazeSceneData({
        maze: restoredData.gameState.maze,
      });
      const nextPersistence =
        buildPersistenceSnapshotFromRestoredState(restoredData);
      const restoreAction = createRestoreCloudSaveAction(restoredData.gameState);
      const baseForRestore = createInitialSessionProgressState(
        nextMazeSceneData,
        null
      );
      const nextProgress = gameReducer(baseForRestore, restoreAction);
      const restoredElapsedMs = Math.max(
        0,
        Math.round(Number(restoredData.playtimeMs) || 0)
      );
      const nextInitialWeapon = buildInitialWeaponHud(nextProgress);
      lastSyncedWeaponAmmoRef.current = {
        flareAmmo: nextInitialWeapon.flareAmmo,
        maxFlareAmmo: nextInitialWeapon.maxFlareAmmo,
        chamberLoaded: nextInitialWeapon.chamberLoaded,
      };
      sessionProgressRef.current = nextProgress;
      latestPlayerCellRef.current =
        nextProgress?.playerPos || nextMazeSceneData?.maze?.start || null;

      setSessionMazeSceneData(nextMazeSceneData);
      setInitialPersistenceSnapshot(nextPersistence);
      dispatchProgress(restoreAction);
      setSavedBaseline(
        createSavedBaseline({
          gameState: nextProgress,
          elapsedMs: restoredElapsedMs,
        })
      );
      runTimerRef.current?.reset(restoredElapsedMs);
      setSpecialCameraState(null);
      const restoredStamina = buildStaminaHudSnapshot();
      staminaHudRef.current = restoredStamina;
      topRightVitalsRef.current?.setStamina(restoredStamina);
      const restoredFlashlight = buildFlashlightHudSnapshot({
        active: false,
        battery: nextProgress.battery,
        maxBattery: nextProgress.maxBattery,
      });
      flashlightHudRef.current = restoredFlashlight;
      topRightVitalsRef.current?.setFlashlight(restoredFlashlight);
      setTorchButtonFlags(extractTorchButtonFlags(restoredFlashlight));
      prevFlashlightActiveRef.current = false;
      setWeaponHud(nextInitialWeapon);
      setWayfinderHintsRemaining(DEFAULT_MAX_WAYFINDER_HINTS);
      liveAbilityClockRef.current = {
        effects: cloneAbilityEffectTimers(nextProgress?.activeEffects),
        echoPulseRemainingMs: 0,
        pendingDeltaMs: 0,
      };
      setIsEchoPulseHudActive(false);
      abilityHotbarRef.current?.setTimers(liveAbilityClockRef.current.effects, 0);
      pendingRestartRunIdRef.current = null;
      setPendingRestartRunId(null);
      setArrivalEntryPath(ARRIVAL_ENTRY_PATHS.FRESH_GAME);
      setSequenceState({
        spawnActive: false,
        spawnStage: SPAWN_SEQUENCE_STAGES.IDLE,
        extractionActive: false,
      });
      const nextRunId = runIdRef.current + 1;
      runIdRef.current = nextRunId;
      setRunId(nextRunId);
      setPauseSnapshot(null);
      setIsPauseMenuOpen(false);
      return nextProgress;
    },
    [
      markSessionBoundary,
      cancelActiveLevelTransition,
      clearAudioSubtitles,
      clearNotifications,
      clearWeaponFeedback,
      onExitSandboxMode,
      resetAllControlInputs,
      resetAdaptiveMusic,
      resetEnemyAudio,
      resetHazardAudio,
      resetHorrorDirectorAudio,
      resetPlayerVocals,
      stopElevatorCues,
      touchRouter,
    ]
  );

  const restorationAdapters = useMemo(
    () =>
      createAndroidRestorationAdapters({
        onApplyRestoredSave: handleApplyRestoredSave,
      }),
    [handleApplyRestoredSave]
  );

  const flushPendingAbilityTick = useCallback((shouldDispatch = true) => {
    const clock = liveAbilityClockRef.current;
    const pendingDeltaMs = clock.pendingDeltaMs || 0;
    if (pendingDeltaMs > 0) {
      clock.pendingDeltaMs = 0;
      const current = sessionProgressRef.current;
      if (current) {
        const tickAction = { type: 'TICK_ABILITIES', deltaMs: pendingDeltaMs };
        const nextProgress = gameReducer(current, tickAction);
        sessionProgressRef.current = nextProgress;
        if (shouldDispatch) {
          dispatchProgress(tickAction);
        }
      }
    }
    return sessionProgressRef.current;
  }, []);

  const getSaveSnapshot = useCallback(() => {
    const playerSnapshot = viewportBridgeRef.current?.getPlayerState?.() || null;
    const liveWeapon =
      viewportBridgeRef.current?.getWeaponState?.() || weaponHudRef.current;
    const liveFlashlight =
      viewportBridgeRef.current?.getFlashlightState?.() ||
      flashlightHudRef.current;
    const elapsedMs = runTimerRef.current ? runTimerRef.current.getElapsedMs() : 0;
    const pendingDeltaMs = liveAbilityClockRef.current.pendingDeltaMs || 0;
    const syncedProgress = flushPendingPlayerCell(false) || sessionProgressRef.current;
    const baseProgress = syncedProgress;
    const liveProgress =
      pendingDeltaMs > 0 && baseProgress
        ? gameReducer(baseProgress, {
            type: 'TICK_ABILITIES',
            deltaMs: pendingDeltaMs,
          })
        : baseProgress;
    const incapacitatedEnemies =
      viewportBridgeRef.current?.getIncapacitatedEnemySnapshots?.() || [];
    const gameState = buildLiveGameplaySaveState({
      mazeSceneData: activeMazeSceneData,
      playerSnapshot,
      weaponState: liveWeapon,
      flashlightState: liveFlashlight,
      sessionProgress: liveProgress,
      playtimeMs: elapsedMs,
      incapacitatedEnemies,
    });
    return {
      gameState,
      playtimeMs: elapsedMs,
      score: gameState.cumulativeScore ?? 0,
    };
  }, [activeMazeSceneData, flushPendingPlayerCell]);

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

  const cleanupGameplayExitState = useCallback(() => {
    cancelActiveLevelTransition();
    viewportBridgeRef.current?.cancelSpawnSequence?.();
    viewportBridgeRef.current?.cancelExtractionSequence?.();
    stopElevatorCues?.({ immediate: true });
    resetEnemyAudio?.();
    resetHazardAudio?.();
    resetHorrorDirectorAudio?.();
    resetAdaptiveMusic?.();
    resetPlayerVocals?.();
    clearAudioSubtitles?.('gameplay_exit');
    clearNotifications();
    touchRouter.resetAll();
    resetAllControlInputs();
    viewportBridgeRef.current?.resetMovementInput?.();
    viewportBridgeRef.current?.resetCameraGesture?.();
    viewportBridgeRef.current?.setWeaponAiming?.(false);
    clearWeaponFeedback();
    stopPauseAmbience();
    runTimerRef.current?.pause?.();
    autosaveLifecycleRef.current?.cleanupForSession?.(
      `${autosaveSessionInstanceIdRef.current}-epoch-${autosaveSessionEpochRef.current}`
    );
    markSessionBoundary?.({ resetCheckpointHistory: true });
    pendingRestartRunIdRef.current = null;
    setPendingRestartRunId(null);
    setSpecialCameraState(null);
    setPauseSnapshot(null);
    setIsPauseMenuOpen(false);
    setIsDiagnosticsOpen(false);
    setDevBrightnessOverride(false);
    viewportBridgeRef.current?.setDevBrightnessOverride?.(false);
  }, [
    cancelActiveLevelTransition,
    clearAudioSubtitles,
    clearNotifications,
    clearWeaponFeedback,
    markSessionBoundary,
    resetAdaptiveMusic,
    resetAllControlInputs,
    resetEnemyAudio,
    resetHazardAudio,
    resetHorrorDirectorAudio,
    resetPlayerVocals,
    stopElevatorCues,
    stopPauseAmbience,
    touchRouter,
  ]);

  const handleExitToMenu = useCallback(() => {
    if (hasExitedRef.current) return;
    hasExitedRef.current = true;
    cleanupGameplayExitState();
    if (typeof onExitToMenu === 'function') {
      onExitToMenu();
    }
  }, [cleanupGameplayExitState, onExitToMenu]);

  const handleReturnToSandbox = useCallback(() => {
    if (hasExitedRef.current) return;
    hasExitedRef.current = true;
    cleanupGameplayExitState();
    if (typeof onReturnToSandbox === 'function') {
      onReturnToSandbox();
    }
  }, [cleanupGameplayExitState, onReturnToSandbox]);

  const handleStaminaChange = useCallback((nextStaminaSnapshot) => {
    if (!nextStaminaSnapshot || typeof nextStaminaSnapshot !== 'object') {
      return;
    }
    staminaHudRef.current = nextStaminaSnapshot;
    topRightVitalsRef.current?.setStamina(nextStaminaSnapshot);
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
      flashlightHudRef.current = nextFlashlightSnapshot;
      topRightVitalsRef.current?.setFlashlight(nextFlashlightSnapshot);

      const nextFlags = extractTorchButtonFlags(nextFlashlightSnapshot);
      setTorchButtonFlags((prev) =>
        prev.active === nextFlags.active &&
        prev.isLit === nextFlags.isLit &&
        prev.isCritical === nextFlags.isCritical &&
        prev.isEmpty === nextFlags.isEmpty
          ? prev
          : nextFlags
      );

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

    const prev = lastSyncedWeaponAmmoRef.current;
    if (
      prev.flareAmmo !== nextWeaponSnapshot.flareAmmo ||
      prev.maxFlareAmmo !== nextWeaponSnapshot.maxFlareAmmo ||
      prev.chamberLoaded !== nextWeaponSnapshot.chamberLoaded
    ) {
      lastSyncedWeaponAmmoRef.current = {
        flareAmmo: nextWeaponSnapshot.flareAmmo,
        maxFlareAmmo: nextWeaponSnapshot.maxFlareAmmo,
        chamberLoaded: nextWeaponSnapshot.chamberLoaded,
      };
      dispatchProgress({
        type: 'SYNC_FLARE_AMMO',
        flareAmmo: nextWeaponSnapshot.flareAmmo,
        maxFlareAmmo: nextWeaponSnapshot.maxFlareAmmo,
        chamberLoaded: nextWeaponSnapshot.chamberLoaded,
      });
    }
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

  const handleCollectiblePickup = useCallback(
    (entry, contact) => {
      if (!entry || hasWonRef.current || isGameOverRef.current) return;
      const action = {
        type: 'COLLECT_ITEM',
        itemId: entry.id,
        row: entry.row,
        col: entry.col,
        battery: contact?.prevBattery,
        maxBattery: contact?.maxBattery,
        flareAmmo: contact?.prevFlareAmmo,
        maxFlareAmmo: contact?.maxFlareAmmo,
      };
      if (entry.type === COLLECTIBLE_TYPES.ECHO_REVEAL) {
        flushPendingPlayerCell(true);
      }
      const current = flushPendingAbilityTick();
      const nextProgress = gameReducer(current, action);
      if (nextProgress !== current) {
        if (
          nextProgress.flareAmmo !== current.flareAmmo ||
          nextProgress.maxFlareAmmo !== current.maxFlareAmmo ||
          nextProgress.chamberLoaded !== current.chamberLoaded
        ) {
          lastSyncedWeaponAmmoRef.current = {
            flareAmmo: nextProgress.flareAmmo,
            maxFlareAmmo: nextProgress.maxFlareAmmo,
            chamberLoaded: Boolean(nextProgress.chamberLoaded),
          };
        }
        sessionProgressRef.current = nextProgress;
        dispatchProgress(action);
        emitProgressEventFeedback(nextProgress.lastEvent);
      } else {
        dispatchProgress(action);
      }
    },
    [emitProgressEventFeedback, flushPendingAbilityTick, flushPendingPlayerCell]
  );

  const handleKeycardPickup = useCallback(
    (entry) => {
      if (!entry || hasWonRef.current || isGameOverRef.current) return;
      const action = {
        type: 'COLLECT_KEYCARD',
        keycardId: entry.id,
        row: entry.row,
        col: entry.col,
      };
      const current = sessionProgressRef.current;
      const nextProgress = gameReducer(current, action);
      dispatchProgress(action);
      if (nextProgress !== current) {
        sessionProgressRef.current = nextProgress;
        emitProgressEventFeedback(nextProgress.lastEvent);
      }
    },
    [emitProgressEventFeedback]
  );

  const handlePickupRejected = useCallback(
    (payload) => {
      if (!payload || hasWonRef.current || isGameOverRef.current) return;
      playCueWithSubtitle('rejected');
      triggerRejectedHaptic(touchHapticsEnabled);
      const dedupeKey = `pickup_rejected:${payload.reason || 'unknown'}`;
      if (payload.reason === 'health_full') {
        pushToast('Health Full — Health Capsule Left', 'warning', 2000, dedupeKey);
      } else if (payload.reason === 'battery_full') {
        pushToast('Battery Full — Energy Cell Left', 'warning', 2000, dedupeKey);
      } else if (payload.reason === 'flare_ammo_full') {
        pushToast('Flare Ammo Full — Flares Left', 'warning', 2000, dedupeKey);
      }
    },
    [playCueWithSubtitle, pushToast, touchHapticsEnabled]
  );

  const handleLockedExitAttempt = useCallback(() => {
    if (hasWonRef.current || isGameOverRef.current) return;
    const current = sessionProgressRef.current;
    const totalKeys = Math.max(0, Number(current?.totalKeys) || 0);
    const keysCollected = Math.max(0, Number(current?.keysCollected) || 0);
    const remaining = Math.max(1, totalKeys - keysCollected);
    playCueWithSubtitle('locked_exit');
    triggerRejectedHaptic(touchHapticsEnabled);
    pushToast(
      `Exit Gate Locked — Collect ${remaining} more Resonance Keycard${remaining === 1 ? '' : 's'}`,
      'warning',
      2600,
      'locked_exit'
    );
  }, [playCueWithSubtitle, pushToast, touchHapticsEnabled]);

  const handleExitReached = useCallback(() => {
    if (hasWonRef.current || isGameOverRef.current) return;
    const elapsedMs = runTimerRef.current
      ? runTimerRef.current.getElapsedMs()
      : 0;
    const action = {
      type: 'COMPLETE_EXIT_EXTRACTION',
      completionTimeMs: elapsedMs,
    };
    const current = sessionProgressRef.current;
    const nextProgress = gameReducer(current, action);
    dispatchProgress(action);
    if (nextProgress !== current) {
      sessionProgressRef.current = nextProgress;
      emitProgressEventFeedback(nextProgress.lastEvent);
    }
  }, [emitProgressEventFeedback]);

  const handleSpawnSequenceChange = useCallback((nextState) => {
    const nextActive = Boolean(nextState?.active);
    const nextStage = nextState?.stage || SPAWN_SEQUENCE_STAGES.IDLE;
    if (nextActive && pendingRestartRunIdRef.current !== null) {
      pendingRestartRunIdRef.current = null;
      setPendingRestartRunId(null);
    }
    setSequenceState((prev) =>
      prev.spawnActive === nextActive && prev.spawnStage === nextStage
        ? prev
        : { ...prev, spawnActive: nextActive, spawnStage: nextStage }
    );
  }, []);

  const handleExtractionSequenceChange = useCallback((nextState) => {
    const nextActive = Boolean(nextState?.active);
    setSequenceState((prev) =>
      prev.extractionActive === nextActive
        ? prev
        : { ...prev, extractionActive: nextActive }
    );
  }, []);

  const handleExtractionComplete = useCallback(() => {
    setSequenceState((prev) =>
      prev.extractionActive ? { ...prev, extractionActive: false } : prev
    );
    handleExitReached();
  }, [handleExitReached]);

  const handleElevatorAudioEvent = useCallback(
    (audioEvent) => {
      if (!audioEvent || typeof audioEvent !== 'object') return;
      if (audioEvent.action === 'play' && audioEvent.cue) {
        playElevatorCue?.(audioEvent.cue, {
          durationSec: audioEvent.durationSec,
          sequenceToken: audioEvent.sequenceToken,
          skipVocal: Boolean(audioEvent.skipVocal),
          paused: Boolean(
            isPauseMenuOpenRef.current ||
              isDiagnosticsOpenRef.current ||
              isExternalOverlayOpenRef.current ||
              !isAppActiveRef.current ||
              isGameOverRef.current
          ),
        });
      } else if (audioEvent.action === 'stop') {
        stopElevatorCues?.({ immediate: audioEvent.immediate !== false });
      } else if (audioEvent.action === 'clear_pending') {
        clearPendingElevatorCues?.();
      }
    },
    [clearPendingElevatorCues, playElevatorCue, stopElevatorCues]
  );

  const handleFurnitureCue = useCallback(
    (cuePayload) => {
      if (!cuePayload || typeof cuePayload !== 'object' || !cuePayload.cue) {
        return;
      }
      const paused = Boolean(
        isPauseMenuOpenRef.current ||
          isDiagnosticsOpenRef.current ||
          isExternalOverlayOpenRef.current ||
          !isAppActiveRef.current ||
          isGameOverRef.current ||
          hasWonRef.current
      );
      if (paused) return;
      playFurnitureCue?.({
        cue: cuePayload.cue,
        distance: cuePayload.distance,
        intensity: cuePayload.intensity,
        paused: false,
      });
      if (
        cuePayload.cue === 'chair_tip_full' &&
        Number.isFinite(cuePayload.distance) &&
        cuePayload.distance <= 5.5
      ) {
        triggerFurnitureImpactHaptic(touchHapticsEnabled);
      }
    },
    [playFurnitureCue, touchHapticsEnabled]
  );

  const handleHidingAudioEvent = useCallback(
    (audioPayload) => {
      if (!audioPayload || typeof audioPayload !== 'object') {
        return;
      }
      const paused = Boolean(
        isPauseMenuOpenRef.current ||
          isDiagnosticsOpenRef.current ||
          isExternalOverlayOpenRef.current ||
          !isAppActiveRef.current ||
          isGameOverRef.current ||
          hasWonRef.current
      );
      if (paused) return;
      playHidingAudioEvent?.({
        ...audioPayload,
        paused: false,
      });
    },
    [playHidingAudioEvent]
  );

  const handleEnemyAudioFrame = useCallback(
    (framePayload) => {
      if (!framePayload || typeof framePayload !== 'object') {
        return;
      }
      const paused = Boolean(
        isPauseMenuOpenRef.current ||
          isDiagnosticsOpenRef.current ||
          isExternalOverlayOpenRef.current ||
          !isAppActiveRef.current ||
          isGameOverRef.current ||
          hasWonRef.current
      );
      if (paused) return;
      stepEnemyAudio?.(framePayload);
      stepAdaptiveMusic?.(framePayload);
      stepPlayerVocals?.(framePayload);
    },
    [stepAdaptiveMusic, stepEnemyAudio, stepPlayerVocals]
  );

  const handleEnemyAudioEvent = useCallback(
    (audioPayload) => {
      if (!audioPayload || typeof audioPayload !== 'object') {
        return;
      }
      if (audioPayload.action === 'stop' || audioPayload.action === 'reset') {
        playEnemyAudioEvent?.(audioPayload);
        return;
      }
      const paused = Boolean(
        isPauseMenuOpenRef.current ||
          isDiagnosticsOpenRef.current ||
          isExternalOverlayOpenRef.current ||
          !isAppActiveRef.current ||
          isGameOverRef.current ||
          hasWonRef.current
      );
      if (paused) return;
      playEnemyAudioEvent?.({
        ...audioPayload,
        paused: false,
      });
    },
    [playEnemyAudioEvent]
  );

  const handleHazardAudioFrame = useCallback(
    (framePayload) => {
      if (!framePayload || typeof framePayload !== 'object') {
        return;
      }
      const paused = Boolean(
        isPauseMenuOpenRef.current ||
          isDiagnosticsOpenRef.current ||
          isExternalOverlayOpenRef.current ||
          !isAppActiveRef.current ||
          isGameOverRef.current ||
          hasWonRef.current
      );
      if (paused) return;
      stepHazardAudio?.(framePayload);
    },
    [stepHazardAudio]
  );

  const handleHazardAudioCallback = useCallback(
    (audioPayload) => {
      if (!audioPayload || typeof audioPayload !== 'object') {
        return;
      }
      if (
        audioPayload.action === 'stop' ||
        audioPayload.action === 'reset' ||
        audioPayload.action === 'stop_duct'
      ) {
        handleHazardAudioEvent?.(audioPayload);
        return;
      }
      const paused = Boolean(
        isPauseMenuOpenRef.current ||
          isDiagnosticsOpenRef.current ||
          isExternalOverlayOpenRef.current ||
          !isAppActiveRef.current ||
          isGameOverRef.current ||
          hasWonRef.current
      );
      if (paused) return;
      handleHazardAudioEvent?.(audioPayload);
    },
    [handleHazardAudioEvent]
  );

  const handleHorrorCue = useCallback(
    (cuePayload) => {
      if (!cuePayload || typeof cuePayload !== 'object') {
        return;
      }
      const paused = Boolean(
        isPauseMenuOpenRef.current ||
          isDiagnosticsOpenRef.current ||
          isExternalOverlayOpenRef.current ||
          !isAppActiveRef.current ||
          isGameOverRef.current ||
          hasWonRef.current
      );
      if (paused) return;
      playHorrorDirectorCue?.(cuePayload);
    },
    [playHorrorDirectorCue]
  );

  const handleHorrorEventCancel = useCallback(
    (cancelPayload) => {
      if (cancelPayload?.reason === 'reset') {
        resetHorrorDirectorAudio?.();
        resetAdaptiveMusic?.();
        resetPlayerVocals?.();
        return;
      }
      stopHorrorDirectorAudio?.({
        eventType: cancelPayload?.type || null,
        immediate: true,
      });
    },
    [
      resetAdaptiveMusic,
      resetHorrorDirectorAudio,
      resetPlayerVocals,
      stopHorrorDirectorAudio,
    ]
  );

  const handlePlayerDamage = useCallback(
    (payload) => {
      if (!payload || hasWonRef.current || isGameOverRef.current) return;
      const damage = Math.max(0, Number(payload.damage) || 0);
      if (damage <= 0) return;

      const action = {
        type: 'DAMAGE_PLAYER',
        damage,
        damageSource: payload.damageSource || (payload.hazardId || payload.hazardType ? 'hazard' : 'enemy'),
        enemyId: payload.enemyId || null,
        enemyType: payload.enemyType || null,
        hazardId: payload.hazardId || null,
        hazardType: payload.hazardType || null,
        row: Number.isInteger(payload.row) ? payload.row : null,
        col: Number.isInteger(payload.col) ? payload.col : null,
      };
      const current = flushPendingAbilityTick();
      const nextProgress = gameReducer(current, action);
      dispatchProgress(action);
      if (nextProgress !== current) {
        sessionProgressRef.current = nextProgress;
        if (nextProgress.lastEvent?.type === 'warding_charm_absorbed') {
          playCueWithSubtitle('warding_charm');
          triggerAbilityHaptic(touchHapticsEnabled);
          if (nextProgress.lastEvent?.message) {
            pushToast(
              nextProgress.lastEvent.message,
              'info',
              2400,
              'warding_charm_absorbed'
            );
          }
        } else {
          triggerRejectedHaptic(touchHapticsEnabled);
          const isLethal = Boolean(
            nextProgress.isGameOver ||
              nextProgress.health <= 0 ||
              payload.isGameOver
          );
          const maxHp = Math.max(1, Number(nextProgress.maxHealth) || 100);
          const damageRatio = Math.max(0.25, Math.min(1, damage / Math.max(25, maxHp * 0.45)));
          setDamageFeedbackPulse((prev) => ({
            key: (prev?.key || 0) + 1,
            intensity: damageRatio,
            isLethal,
          }));
          if (isLethal) {
            playPlayerDeathVocal?.();
            onGameplayGameOver?.();
          } else {
            playPlayerDamageVocal?.({
              damageAmount: damage,
              enemyId: payload.enemyId || null,
              enemyType: payload.enemyType || null,
            });
          }
        }
      }
    },
    [
      flushPendingAbilityTick,
      onGameplayGameOver,
      playCueWithSubtitle,
      playPlayerDamageVocal,
      playPlayerDeathVocal,
      pushToast,
      touchHapticsEnabled,
    ]
  );

  const handleHidingDenied = useCallback(
    (payload) => {
      if (!payload || hasWonRef.current || isGameOverRef.current) return;
      triggerRejectedHaptic(touchHapticsEnabled);
      pushToast(
        payload.message || "You can't hide right now",
        'warning',
        2400,
        payload.reason ? `hiding_denied:${payload.reason}` : 'hiding_denied'
      );
    },
    [pushToast, touchHapticsEnabled]
  );

  const handlePlayerCellChange = useCallback((cell) => {
    if (!cell || !Number.isInteger(cell.row) || !Number.isInteger(cell.col)) {
      return;
    }
    if (hasWonRef.current || isGameOverRef.current) return;
    latestPlayerCellRef.current = { row: cell.row, col: cell.col };
  }, []);

  const handleWeaponFeedback = useCallback(
    (feedback) => {
      if (!feedback || typeof feedback !== 'object') {
        return;
      }

      if (feedback.type === FLARE_FEEDBACK_TYPES.ENEMY_INCAPACITATED) {
        const label =
          formatIncapacitationNotificationText(feedback.enemyType) ||
          'ENEMY INCAPACITATED';
        const durationLabel = Number.isFinite(feedback.durationSec)
          ? ` (${formatIncapacitationCountdown(feedback.durationSec)})`
          : '';
        pushToast(
          `${label}${durationLabel}`,
          'info',
          2600,
          feedback.eventId || 'enemy_incapacitated'
        );
        return;
      }

      if (feedback.type === FLARE_FEEDBACK_TYPES.ENEMY_AWAKENED) {
        const label =
          formatEnemyWakeNotificationText(feedback.enemyType) ||
          'ENEMY HAS AWAKENED';
        pushToast(label, 'warning', 2400, feedback.eventId || 'enemy_awakened');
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
    },
    [pushToast]
  );

  const handleViewportReady = useCallback(() => {
    isViewportReadyRef.current = true;
    setIsViewportReady(true);
    if (typeof onViewportReady === 'function') {
      onViewportReady();
    }
  }, [onViewportReady]);

  const handleViewportContextLost = useCallback(() => {
    isViewportReadyRef.current = false;
    setIsViewportReady(false);
    autosaveLifecycleRef.current?.cleanupForSession?.(
      `${autosaveSessionInstanceIdRef.current}-epoch-${autosaveSessionEpochRef.current}`
    );
    pendingRestartRunIdRef.current = null;
    setPendingRestartRunId(null);
    touchRouter.resetAll();
    resetAllControlInputs();
    clearWeaponFeedback();
    setSpecialCameraState(null);
    setSequenceState({
      spawnActive: false,
      spawnStage: SPAWN_SEQUENCE_STAGES.IDLE,
      extractionActive: false,
    });
    const resetStamina = buildStaminaHudSnapshot();
    staminaHudRef.current = resetStamina;
    topRightVitalsRef.current?.setStamina(resetStamina);
    setWeaponHud(buildInitialWeaponHud());
    stopEnemyAudio?.({ immediate: true });
    stopHazardAudio?.({ immediate: true });
    stopHorrorDirectorAudio?.({ immediate: true });
    stopAdaptiveMusic?.({ immediate: true });
    stopPlayerVocals?.({ immediate: true, preserveDeath: false });
  }, [
    clearWeaponFeedback,
    resetAllControlInputs,
    stopAdaptiveMusic,
    stopEnemyAudio,
    stopHazardAudio,
    stopHorrorDirectorAudio,
    stopPlayerVocals,
    touchRouter,
  ]);

  const handleViewportError = useCallback(
    (error) => {
      isViewportReadyRef.current = false;
      setIsViewportReady(false);
      autosaveLifecycleRef.current?.cleanupForSession?.(
        `${autosaveSessionInstanceIdRef.current}-epoch-${autosaveSessionEpochRef.current}`
      );
      pendingRestartRunIdRef.current = null;
      setPendingRestartRunId(null);
      cancelActiveLevelTransition(error);
      stopElevatorCues?.({ immediate: true });
      stopEnemyAudio?.({ immediate: true });
      stopHazardAudio?.({ immediate: true });
      stopHorrorDirectorAudio?.({ immediate: true });
      stopAdaptiveMusic?.({ immediate: true });
      stopPlayerVocals?.({ immediate: true, preserveDeath: false });
      touchRouter.resetAll();
      resetAllControlInputs();
      clearWeaponFeedback();
      setSpecialCameraState(null);
      setSequenceState({
        spawnActive: false,
        spawnStage: SPAWN_SEQUENCE_STAGES.IDLE,
        extractionActive: false,
      });
      const resetStamina = buildStaminaHudSnapshot();
      staminaHudRef.current = resetStamina;
      topRightVitalsRef.current?.setStamina(resetStamina);
      const resetFlashlight = buildFlashlightHudSnapshot();
      flashlightHudRef.current = resetFlashlight;
      topRightVitalsRef.current?.setFlashlight(resetFlashlight);
      setTorchButtonFlags(extractTorchButtonFlags(resetFlashlight));
      prevFlashlightActiveRef.current = false;
      setWeaponHud(buildInitialWeaponHud());
      if (typeof onViewportError === 'function') {
        onViewportError(error);
      }
    },
    [
      cancelActiveLevelTransition,
      clearWeaponFeedback,
      onViewportError,
      resetAllControlInputs,
      stopAdaptiveMusic,
      stopElevatorCues,
      stopEnemyAudio,
      stopHazardAudio,
      stopHorrorDirectorAudio,
      stopPlayerVocals,
      touchRouter,
    ]
  );

  // Intercept Android hardware back button during active gameplay to open Pause.
  // When Pause is already open, return false so PauseScreen handles its own
  // 6-level BackHandler priority chain (ModalPortal -> Busy -> Sub-view -> Resume).
  useEffect(() => {
    if (Platform.OS !== 'android') return undefined;

    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (
        isTransitioning ||
        levelTransitionActive ||
        isExternalOverlayOpen ||
        isPauseMenuOpen ||
        isDiagnosticsOpen
      ) {
        return false;
      }
      if (hasWonRef.current || isGameOverRef.current) {
        if (
          pendingRestartRunIdRef.current !== null ||
          levelTransitionRef.current?.active
        ) {
          return true;
        }
        handleExitToMenu();
        return true;
      }
      handleOpenPause();
      return true;
    });

    return () => subscription.remove();
  }, [
    handleExitToMenu,
    handleOpenPause,
    isDiagnosticsOpen,
    isExternalOverlayOpen,
    isPauseMenuOpen,
    isTransitioning,
    levelTransitionActive,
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
        if (
          !isTransitioning &&
          !levelTransitionRef.current?.active &&
          !isDiagnosticsOpenRef.current &&
          !hasWonRef.current &&
          !isGameOverRef.current
        ) {
          setPauseSnapshot(getSaveSnapshotRef.current?.() || null);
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

  const isGameOver = Boolean(sessionProgress?.isGameOver);
  const hasWon = Boolean(sessionProgress?.hasWon);
  const effectiveIsSandbox = Boolean(
    sessionProgress ? isSandboxSession(sessionProgress) : isInitialSandboxLaunch
  );
  const isDevBrightnessAllowed = Boolean(
    effectiveIsSandbox && typeof __DEV__ !== 'undefined' && __DEV__
  );
  const effectiveDevBrightnessOverride = Boolean(
    isDevBrightnessAllowed && devBrightnessOverride
  );
  useEffect(() => {
    if (!effectiveIsSandbox) {
      setIsDiagnosticsOpen(false);
      setDevBrightnessOverride(false);
    }
  }, [effectiveIsSandbox]);

  useEffect(() => {
    if (
      isDiagnosticsOpen &&
      (isTransitioning ||
        levelTransitionActive ||
        isExternalOverlayOpen ||
        isPauseMenuOpen ||
        hasWon ||
        isGameOver)
    ) {
      setIsDiagnosticsOpen(false);
    }
  }, [
    hasWon,
    isDiagnosticsOpen,
    isExternalOverlayOpen,
    isGameOver,
    isPauseMenuOpen,
    isTransitioning,
    levelTransitionActive,
  ]);

  const handleOpenDiagnostics = useCallback(() => {
    if (
      !effectiveIsSandbox ||
      isTransitioning ||
      levelTransitionActive ||
      isExternalOverlayOpen ||
      isPauseMenuOpen ||
      hasWon ||
      isGameOver
    ) {
      return;
    }
    touchRouter.resetAll();
    resetAllControlInputs();
    viewportBridgeRef.current?.setWeaponAiming?.(false);
    setIsDiagnosticsOpen(true);
  }, [
    effectiveIsSandbox,
    hasWon,
    isExternalOverlayOpen,
    isGameOver,
    isPauseMenuOpen,
    isTransitioning,
    levelTransitionActive,
    resetAllControlInputs,
    touchRouter,
  ]);

  const handleCloseDiagnostics = useCallback(() => {
    setIsDiagnosticsOpen(false);
  }, []);

  const handleToggleDevBrightness = useCallback(() => {
    if (!isDevBrightnessAllowed) return;
    setDevBrightnessOverride((prev) => !prev);
  }, [isDevBrightnessAllowed]);

  const handleGetDiagnosticsSource = useCallback(
    () => viewportBridgeRef.current?.getDiagnosticsSource?.() || null,
    []
  );

  const gameOverSummary = useMemo(() => {
    if (!isGameOver) {
      return null;
    }
    return buildGameOverSummary({
      ...sessionProgress,
      currentLevel:
        sessionProgress?.currentLevel ??
        activeMazeSceneData?.metadata?.level ??
        initialLevel,
    });
  }, [
    activeMazeSceneData?.metadata?.level,
    initialLevel,
    isGameOver,
    sessionProgress,
  ]);
  const isPendingRestart = pendingRestartRunId !== null;
  const isViewportPaused = Boolean(
    !isTransitioning &&
      (isPauseMenuOpen ||
        isDiagnosticsOpen ||
        isExternalOverlayOpen ||
        hasWon ||
        isGameOver)
  );
  const isPauseScreenVisible = Boolean(
    isPauseMenuOpen &&
      !isDiagnosticsOpen &&
      !isTransitioning &&
      !levelTransitionActive &&
      !isExternalOverlayOpen &&
      !hasWon &&
      !isGameOver
  );
  const controlsBlocked = Boolean(
    !isViewportReady ||
      isPendingRestart ||
      isViewportPaused ||
      isTransitioning ||
      levelTransitionActive ||
      isExternalOverlayOpen ||
      !isAppActive ||
      hasWon ||
      isGameOver
  );
  const isSequenceActive = Boolean(
    sequenceState.spawnActive || sequenceState.extractionActive
  );
  const isAbilityTimerPaused = Boolean(
    controlsBlocked || isSequenceActive || levelTransitionActive
  );
  const isGameplayInputLocked = Boolean(
    controlsBlocked || isSequenceActive || levelTransitionActive
  );
  const isTorchBlocked = Boolean(
    isGameplayInputLocked || specialCameraState?.isArrivalActive
  );
  const isTouchHudVisible = Boolean(
    showTouchControls &&
      isViewportReady &&
      !isPendingRestart &&
      !isTransitioning &&
      !levelTransitionActive &&
      !isPauseMenuOpen &&
      !isDiagnosticsOpen &&
      !isExternalOverlayOpen &&
      !hasWon &&
      !isGameOver
  );
  const currentActiveLevel =
    sessionProgress?.currentLevel ??
    activeMazeSceneData?.metadata?.level ??
    initialLevel;
  const arrivalState = useMemo(() => {
    if (levelTransition.active) {
      const phase = resolveInterLevelArrivalPhase(levelTransition);
      return {
        active: phase !== ARRIVAL_SEQUENCE_PHASES.IDLE,
        phase,
        entryPath: ARRIVAL_ENTRY_PATHS.NEXT_LEVEL,
        level: levelTransition.toLevel,
        runId,
      };
    }
    if (sequenceState.spawnActive) {
      const phase = resolveSpawnSequenceArrivalPhase(sequenceState.spawnStage);
      return {
        active: phase !== ARRIVAL_SEQUENCE_PHASES.IDLE,
        phase,
        entryPath: arrivalEntryPath,
        level: currentActiveLevel,
        runId,
      };
    }
    if (isPendingRestart || isTransitioning) {
      return {
        active: true,
        phase: ARRIVAL_SEQUENCE_PHASES.PREPARING,
        entryPath: arrivalEntryPath,
        level: currentActiveLevel,
        runId,
      };
    }
    return {
      active: false,
      phase: ARRIVAL_SEQUENCE_PHASES.IDLE,
      entryPath: null,
      level: currentActiveLevel,
      runId,
    };
  }, [
    arrivalEntryPath,
    currentActiveLevel,
    isPendingRestart,
    isTransitioning,
    levelTransition,
    runId,
    sequenceState.spawnActive,
    sequenceState.spawnStage,
  ]);
  const levelTransitionViewportPayload = useMemo(
    () => ({
      active: Boolean(levelTransition.active),
      phase: levelTransition.phase,
      transitionId: levelTransition.transitionId,
      fromLevel: levelTransition.fromLevel,
      toLevel: levelTransition.toLevel,
      doorsOpenDurationMs: effectiveTransitionTimings.doorsOpenDurationMs,
      travelDurationMs: effectiveTransitionTimings.travelMinDurationMs,
      cancelled: Boolean(levelTransition.error),
    }),
    [
      effectiveTransitionTimings.doorsOpenDurationMs,
      effectiveTransitionTimings.travelMinDurationMs,
      levelTransition.active,
      levelTransition.error,
      levelTransition.fromLevel,
      levelTransition.phase,
      levelTransition.toLevel,
      levelTransition.transitionId,
    ]
  );

  // Freeze drift-free run timer whenever paused, transitioning, in any elevator
  // sequence (Starting Lift, Extraction Lift, or Inter-Level Descent), won,
  // before first viewport frame, or backgrounded.
  const isGameplayTimerPaused = Boolean(
    controlsBlocked ||
      isSequenceActive ||
      levelTransitionActive ||
      !isViewportReady
  );
  useEffect(() => {
    const timer = runTimerRef.current;
    if (!timer) return;
    if (isGameplayTimerPaused) {
      timer.pause();
    } else {
      timer.resume();
    }
  }, [isGameplayTimerPaused]);

  const isElevatorAudioPaused = Boolean(
    isPauseMenuOpen ||
      isDiagnosticsOpen ||
      isExternalOverlayOpen ||
      !isAppActive ||
      isGameOver
  );
  useEffect(() => {
    if (isElevatorAudioPaused) {
      pauseElevatorAudio?.();
    } else {
      resumeElevatorAudio?.();
    }
  }, [isElevatorAudioPaused, pauseElevatorAudio, resumeElevatorAudio]);

  const isEnemyAudioPaused = Boolean(
    isPauseMenuOpen ||
      isDiagnosticsOpen ||
      isExternalOverlayOpen ||
      !isAppActive ||
      isGameOver ||
      hasWon ||
      isSequenceActive ||
      levelTransitionActive
  );
  useEffect(() => {
    if (isEnemyAudioPaused) {
      pauseEnemyAudio?.();
      pauseHazardAudio?.();
      pauseHorrorDirectorAudio?.();
      if (hasWon) {
        onGameplayVictory?.();
      } else if (
        isGameOver &&
        !isPauseMenuOpen &&
        !isDiagnosticsOpen &&
        !isExternalOverlayOpen &&
        isAppActive
      ) {
        onGameplayGameOver?.();
        pausePlayerVocals?.({ preserveDeath: true });
      } else {
        pauseAdaptiveMusic?.();
        pausePlayerVocals?.({ preserveDeath: false });
      }
    } else {
      resumeEnemyAudio?.();
      resumeHazardAudio?.();
      resumeHorrorDirectorAudio?.();
      resumeAdaptiveMusic?.();
      resumePlayerVocals?.();
    }
  }, [
    hasWon,
    isAppActive,
    isDiagnosticsOpen,
    isEnemyAudioPaused,
    isExternalOverlayOpen,
    isGameOver,
    isPauseMenuOpen,
    onGameplayGameOver,
    onGameplayVictory,
    pauseAdaptiveMusic,
    pauseEnemyAudio,
    pauseHazardAudio,
    pauseHorrorDirectorAudio,
    pausePlayerVocals,
    resumeAdaptiveMusic,
    resumeEnemyAudio,
    resumeHazardAudio,
    resumeHorrorDirectorAudio,
    resumePlayerVocals,
  ]);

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
      enabled: !isGameplayInputLocked,
      touchMovementEnabled: showTouchControls,
    });

    if (isGameplayInputLocked) {
      resetAllControlInputs();
      viewportBridgeRef.current?.setWeaponAiming?.(false);
    }

    if (!isTouchHudVisible) {
      joystickLayoutRef.current = null;
      sprintLayoutRef.current = null;
      touchRouter.setBounds({ joystick: null, sprint: null });
    }

    if (!showTouchControls && !isGameplayInputLocked) {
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
    isGameplayInputLocked,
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
      clearLevelTransitionTimers();
      stopElevatorCues?.({ immediate: true });
      resetEnemyAudio?.();
      resetHazardAudio?.();
      resetHorrorDirectorAudio?.();
      resetAdaptiveMusic?.();
      resetPlayerVocals?.();
      clearAudioSubtitles?.('unmount');
      clearNotifications();
      touchRouter.resetAll();
      resetAllControlInputs();
      runTimerRef.current?.pause?.();
      autosaveLifecycleRef.current?.dispose?.();
      autosaveLifecycleRef.current = null;
      markSessionBoundary?.({ resetCheckpointHistory: true });
    },
    [
      clearAudioSubtitles,
      clearLevelTransitionTimers,
      clearNotifications,
      markSessionBoundary,
      resetAdaptiveMusic,
      resetAllControlInputs,
      resetEnemyAudio,
      resetHazardAudio,
      resetHorrorDirectorAudio,
      resetPlayerVocals,
      stopElevatorCues,
      touchRouter,
    ]
  );

  // Clear any active damage vignette pulse cleanly when switching runs,
  // restarting, restoring a save, or advancing levels.
  useEffect(() => {
    setDamageFeedbackPulse({
      key: 0,
      intensity: 0,
      isLethal: false,
    });
  }, [runId]);

  // Create one timer-free gameplay autosave lifecycle coordinator bound to
  // AutosaveContext's stable callbacks; dispose cleanly on unmount.
  useEffect(() => {
    const lifecycle = createGameplayAutosaveLifecycle({
      registerGameplayAdapters,
      startPeriodicAutosave,
      requestPeriodicAutosave,
      requestLevelTransitionAutosave,
      stopAutosave,
    });
    autosaveLifecycleRef.current = lifecycle;
    return () => {
      lifecycle.dispose();
      if (autosaveLifecycleRef.current === lifecycle) {
        autosaveLifecycleRef.current = null;
      }
    };
  }, [
    registerGameplayAdapters,
    requestLevelTransitionAutosave,
    requestPeriodicAutosave,
    startPeriodicAutosave,
    stopAutosave,
  ]);

  // Synchronize adapter registration and controller-owned periodic autosave
  // with gameplay readiness, session epoch, auth UID, Cloud Autosave setting,
  // and foreground state without restarting timers on unrelated renders.
  useEffect(() => {
    const lifecycle = autosaveLifecycleRef.current;
    if (!lifecycle) return;
    const sessionKey = `${autosaveSessionInstanceIdRef.current}-epoch-${autosaveSessionEpoch}`;
    const isReady = Boolean(
      !hasExitedRef.current &&
        isViewportReady &&
        !isTransitioning &&
        !effectiveIsSandbox &&
        sessionProgress?.maze &&
        activeMazeSceneData?.maze
    );

    lifecycle.syncSession({
      sessionKey,
      authUid: effectiveAutosaveUid,
      isReady,
      isSandbox: effectiveIsSandbox,
      autosaveEnabled,
      isAppActive,
      getSnapshot: () => {
        if (hasExitedRef.current || effectiveIsSandboxRef.current) {
          return null;
        }
        return getSaveSnapshotRef.current?.() || null;
      },
      checkEligibility: () => {
        if (
          hasExitedRef.current ||
          effectiveIsSandboxRef.current ||
          isPauseMenuOpenRef.current ||
          isDiagnosticsOpenRef.current ||
          isExternalOverlayOpenRef.current ||
          !isAppActiveRef.current ||
          !isViewportReadyRef.current ||
          isTransitioningRef.current ||
          pendingRestartRunIdRef.current !== null
        ) {
          return false;
        }
        return isGameplayStateEligibleForAutosave({
          isPlaying: true,
          gameLaunchState: 'playing',
          gameState: sessionProgressRef.current,
          isArrivalLocked: arrivalActiveRef.current,
          isLevelTransitionActive: Boolean(levelTransitionRef.current?.active),
          isSpawnIntroActive: Boolean(sequenceStateRef.current?.spawnActive),
          isExtractionActive: Boolean(
            sequenceStateRef.current?.extractionActive
          ),
          viewportError: !isViewportReadyRef.current,
          checkMazeReady: () => {
            const maze = activeMazeSceneDataRef.current?.maze;
            return Array.isArray(maze?.grid) && maze.grid.length > 0;
          },
        });
      },
      hasUnsavedChanges: () => {
        const snapshot = getSaveSnapshotRef.current?.();
        if (!snapshot?.gameState) return false;
        return hasUnsavedSessionProgress({
          isPlaying: true,
          gameState: snapshot.gameState,
          elapsedMs: snapshot.playtimeMs ?? 0,
          liveBattery: snapshot.gameState.battery,
          liveChamberLoaded: snapshot.gameState.chamberLoaded,
          savedBaseline: savedBaselineRef.current,
        });
      },
    });
  }, [
    activeMazeSceneData,
    autosaveEnabled,
    autosaveSessionEpoch,
    effectiveAutosaveUid,
    effectiveIsSandbox,
    isAppActive,
    isTransitioning,
    isViewportReady,
    sessionProgress?.maze,
  ]);

  // Trigger a single deduplicated level-transition checkpoint once an elevator
  // transition finishes cleanly and the newly entered level is committed.
  useEffect(() => {
    const lifecycle = autosaveLifecycleRef.current;
    if (
      !lifecycle ||
      hasExitedRef.current ||
      effectiveIsSandbox ||
      !isViewportReady ||
      isTransitioning ||
      levelTransition.active ||
      levelTransition.phase !== ELEVATOR_TRANSITION_PHASES.IDLE ||
      !levelTransition.transitionId ||
      levelTransition.toLevel == null ||
      levelTransition.cancelled ||
      levelTransition.error
    ) {
      return;
    }

    const currentProgress = sessionProgressRef.current;
    if (
      !currentProgress ||
      currentProgress.hasWon ||
      currentProgress.isGameOver ||
      Number(currentProgress.currentLevel) !== Number(levelTransition.toLevel)
    ) {
      return;
    }

    const sessionKey = `${autosaveSessionInstanceIdRef.current}-epoch-${autosaveSessionEpoch}`;
    void lifecycle.triggerLevelTransitionAutosave({
      transitionId: levelTransition.transitionId,
      runId: runIdRef.current,
      level: currentProgress.currentLevel,
      seed:
        currentProgress.seed ??
        activeMazeSceneDataRef.current?.metadata?.seed ??
        0,
      sessionKey,
      isCancelled: Boolean(levelTransition.cancelled),
      isSuperseded:
        Boolean(levelTransitionRef.current?.active) ||
        Number(levelTransitionRef.current?.transitionId) !==
          Number(levelTransition.transitionId),
    });
  }, [
    autosaveSessionEpoch,
    effectiveIsSandbox,
    isTransitioning,
    isViewportReady,
    levelTransition.active,
    levelTransition.cancelled,
    levelTransition.error,
    levelTransition.phase,
    levelTransition.toLevel,
    levelTransition.transitionId,
  ]);

  // Keep imperative refs synchronized outside of React render
  useEffect(() => {
    cameraModeRef.current = cameraMode;
    persistedCameraModeRef.current = persistedCameraMode;
    updateSettingFnRef.current = settingsContext?.updateSetting || null;
    isPauseMenuOpenRef.current = isPauseMenuOpen;
    isDiagnosticsOpenRef.current = isDiagnosticsOpen;
    isExternalOverlayOpenRef.current = isExternalOverlayOpen;
    isAppActiveRef.current = isAppActive;
    isViewportReadyRef.current = isViewportReady;
    pendingRestartRunIdRef.current = pendingRestartRunId;
    runIdRef.current = runId;
    levelTransitionRef.current = levelTransition;
    hasWonRef.current = Boolean(sessionProgress?.hasWon);
    isGameOverRef.current = Boolean(sessionProgress?.isGameOver);
    sessionProgressRef.current = sessionProgress;
    weaponHudRef.current = weaponHud;
    getSaveSnapshotRef.current = getSaveSnapshot;
    savedBaselineRef.current = savedBaseline;
    activeMazeSceneDataRef.current = activeMazeSceneData;
    effectiveIsSandboxRef.current = effectiveIsSandbox;
    sequenceStateRef.current = sequenceState;
    arrivalActiveRef.current = Boolean(arrivalState?.active);
    isTransitioningRef.current = isTransitioning;
  });

  // Sync isolated live ability clock whenever authoritative reducer activeEffects change.
  useEffect(() => {
    const clock = liveAbilityClockRef.current;
    clock.effects = cloneAbilityEffectTimers(sessionProgress?.activeEffects);
    clock.pendingDeltaMs = 0;
    abilityHotbarRef.current?.setTimers(
      { ...clock.effects },
      clock.echoPulseRemainingMs
    );
  }, [sessionProgress?.activeEffects]);

  const isSpiritLanternActive =
    (sessionProgress?.activeEffects?.spiritLanternRemainingMs || 0) > 0;
  const isSpectralCompassActive =
    (sessionProgress?.activeEffects?.spectralCompassRemainingMs || 0) > 0;
  const isEchoRevealActive =
    (sessionProgress?.activeEffects?.echoRevealRemainingMs || 0) > 0;
  const isWatchersEyeActive =
    (sessionProgress?.activeEffects?.watchersEyeRemainingMs || 0) > 0;
  const isPhantomVeilActive =
    (sessionProgress?.activeEffects?.phantomVeilRemainingMs || 0) > 0;
  const isTimeFragmentActive =
    (sessionProgress?.activeEffects?.timeFragmentRemainingMs || 0) > 0;

  const wardingCharmsCount =
    sessionProgress?.activeEffects?.wardingCharmsCount || 0;

  const active3DEffects = useMemo(
    () => ({
      spiritLanternRemainingMs: isSpiritLanternActive ? 1 : 0,
      spectralCompassRemainingMs: isSpectralCompassActive ? 1 : 0,
      phantomVeilRemainingMs: isPhantomVeilActive ? 1 : 0,
      timeFragmentRemainingMs: isTimeFragmentActive ? 1 : 0,
      watchersEyeRemainingMs: isWatchersEyeActive ? 1 : 0,
      wardingCharmsCount,
    }),
    [
      isPhantomVeilActive,
      isSpectralCompassActive,
      isSpiritLanternActive,
      isTimeFragmentActive,
      isWatchersEyeActive,
      wardingCharmsCount,
    ]
  );

  // Synchronize collectible, keycard, Echo path, exit lock, and Spirit Lantern state to 3D session
  useEffect(() => {
    viewportBridgeRef.current?.syncGameplayState?.(
      {
        maze: activeMazeSceneData?.maze,
        items: sessionProgress.items,
        keycards: sessionProgress.keycards,
        echoPath: sessionProgress.echoPath,
        isExitLocked: Boolean(sessionProgress.isExitLocked),
        objectivesEnabled: sessionProgress.objectivesEnabled !== false,
        health: sessionProgress.health,
        maxHealth: sessionProgress.maxHealth,
        activeEffects: active3DEffects,
      },
      { spawnBursts: true }
    );
  }, [
    activeMazeSceneData?.maze,
    sessionProgress.items,
    sessionProgress.keycards,
    sessionProgress.echoPath,
    sessionProgress.isExitLocked,
    sessionProgress.objectivesEnabled,
    sessionProgress.health,
    sessionProgress.maxHealth,
    active3DEffects,
  ]);

  // Isolated 100ms ability & echo-pulse timer countdown loop:
  // Updates only LiveAbilityHotbar at ~10 Hz and dispatches TICK_ABILITIES to
  // the root GameplayScreen reducer ONLY on discrete expiration or pause/save
  // flush so active countdowns never re-render GameplayScreen or 3D/HUD siblings.
  const hasActiveAbilityTimer = Boolean(
    isEchoRevealActive ||
      isPhantomVeilActive ||
      isSpectralCompassActive ||
      isTimeFragmentActive ||
      isWatchersEyeActive ||
      isSpiritLanternActive
  );

  useEffect(() => {
    if (hasWon || isGameOver) {
      if (liveAbilityClockRef.current.echoPulseRemainingMs > 0) {
        liveAbilityClockRef.current.echoPulseRemainingMs = 0;
        abilityHotbarRef.current?.setTimers(
          { ...liveAbilityClockRef.current.effects },
          0
        );
      }
      setIsEchoPulseHudActive(false);
    }
  }, [hasWon, isGameOver]);

  useEffect(() => {
    if (isAbilityTimerPaused) {
      flushPendingAbilityTick();
      return undefined;
    }
    if (!hasActiveAbilityTimer && !isEchoPulseHudActive) {
      return undefined;
    }

    let lastTickMs = Date.now();
    const intervalId = setInterval(() => {
      const nowMs = Date.now();
      const deltaMs = Math.max(0, Math.min(250, nowMs - lastTickMs));
      lastTickMs = nowMs;
      if (deltaMs <= 0) return;

      const clock = liveAbilityClockRef.current;
      const effects = clock.effects;
      let hadReducerActive = false;
      let anyReducerExpired = false;

      for (let i = 0; i < ABILITY_EFFECT_TIMER_KEYS.length; i += 1) {
        const key = ABILITY_EFFECT_TIMER_KEYS[i];
        const prev = effects[key] || 0;
        if (prev > 0) {
          hadReducerActive = true;
          const next = prev <= deltaMs ? 0 : prev - deltaMs;
          effects[key] = next;
          if (next === 0) {
            anyReducerExpired = true;
          }
        }
      }

      if (hadReducerActive) {
        clock.pendingDeltaMs += deltaMs;
      }

      let echoPulseExpired = false;
      if (clock.echoPulseRemainingMs > 0) {
        const nextEchoPulse =
          clock.echoPulseRemainingMs <= deltaMs
            ? 0
            : clock.echoPulseRemainingMs - deltaMs;
        clock.echoPulseRemainingMs = nextEchoPulse;
        if (nextEchoPulse === 0) {
          echoPulseExpired = true;
        }
      }

      abilityHotbarRef.current?.setTimers(
        { ...effects },
        clock.echoPulseRemainingMs
      );

      if (anyReducerExpired) {
        flushPendingAbilityTick();
      }
      if (echoPulseExpired) {
        setIsEchoPulseHudActive(false);
      }
    }, 100);

    return () => {
      clearInterval(intervalId);
    };
  }, [
    flushPendingAbilityTick,
    hasActiveAbilityTimer,
    isAbilityTimerPaused,
    isEchoPulseHudActive,
  ]);

  const isStaminaHudVisible = Boolean(
    isViewportReady &&
      !isPendingRestart &&
      !isTransitioning &&
      !levelTransitionActive &&
      !isPauseMenuOpen &&
      !isExternalOverlayOpen &&
      !hasWon &&
      !isGameOver &&
      isAppActive
  );

  const isWeaponHudVisible = isStaminaHudVisible;

  const isCrosshairVisible = Boolean(
    resolveCrosshairVisibility({
      controlsEnabled: !isGameplayInputLocked && isAppActive,
      isPaused: isPauseMenuOpen,
      isTransitioning: Boolean(
        isTransitioning || levelTransitionActive || isSequenceActive
      ),
    }) && !isExternalOverlayOpen
  );

  useEffect(() => {
    if (isTransitioning) {
      const resetStamina = buildStaminaHudSnapshot();
      staminaHudRef.current = resetStamina;
      topRightVitalsRef.current?.setStamina(resetStamina);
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
      if (isGameplayInputLocked) return;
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
    [isGameplayInputLocked]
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
  const isWayfinderKeyBlocked = Boolean(
    isGameplayInputLocked ||
      !wayfinderEnabled ||
      isGameOver ||
      hasWon ||
      showTouchControls
  );

  const handleTriggerWayfinderHint = useCallback(() => {
    if (isGameplayInputLocked || !wayfinderEnabled || hasWon || isGameOver) {
      return null;
    }
    const hint = minimapRef.current?.triggerHint?.() || null;
    const wfState = minimapRef.current?.getWayfinderState?.();
    if (wfState && typeof wfState.remainingHints === 'number') {
      setWayfinderHintsRemaining(wfState.remainingHints);
    }
    if (hint) {
      triggerPickupHaptic(touchHapticsEnabled);
    }
    return hint;
  }, [
    isGameplayInputLocked,
    hasWon,
    isGameOver,
    touchHapticsEnabled,
    wayfinderEnabled,
  ]);

  const handleActivateAbility = useCallback(
    (abilityType) => {
      if (abilityType === COLLECTIBLE_TYPES.ECHO_PULSE) {
        flushPendingPlayerCell(true);
      }
      const current = flushPendingAbilityTick();
      if (!current || isGameplayInputLocked || current.hasWon || current.isGameOver) {
        return;
      }
      const available = current.inventory?.[abilityType] || 0;
      if (available <= 0) return;

      const activeEffects = current.activeEffects || {};
      if (
        abilityType === COLLECTIBLE_TYPES.PHANTOM_VEIL &&
        (activeEffects.phantomVeilRemainingMs || 0) > 0
      ) {
        return;
      }
      if (
        abilityType === COLLECTIBLE_TYPES.TIME_FRAGMENT &&
        (activeEffects.timeFragmentRemainingMs || 0) > 0
      ) {
        return;
      }
      if (
        abilityType === COLLECTIBLE_TYPES.WATCHERS_EYE &&
        (activeEffects.watchersEyeRemainingMs || 0) > 0
      ) {
        return;
      }

      const action = { type: 'ACTIVATE_ABILITY', abilityType };
      const nextProgress = gameReducer(current, action);
      dispatchProgress(action);
      if (nextProgress !== current) {
        sessionProgressRef.current = nextProgress;
        if (abilityType === COLLECTIBLE_TYPES.ECHO_PULSE) {
          echoPulseSeqRef.current += 1;
          const pulseId = `pulse-${runIdRef.current}-${echoPulseSeqRef.current}`;
          viewportBridgeRef.current?.triggerEchoPulse?.({ pulseId });
          const pulseDurationMs =
            COLLECTIBLE_CONFIG[COLLECTIBLE_TYPES.ECHO_PULSE]?.durationMs || 2000;
          liveAbilityClockRef.current.echoPulseRemainingMs = pulseDurationMs;
          abilityHotbarRef.current?.setTimers(
            { ...liveAbilityClockRef.current.effects },
            pulseDurationMs
          );
          setIsEchoPulseHudActive(true);
        }
        emitProgressEventFeedback(nextProgress.lastEvent);
      }
    },
    [
      isGameplayInputLocked,
      emitProgressEventFeedback,
      flushPendingAbilityTick,
      flushPendingPlayerCell,
    ]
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
        handleTriggerWayfinderHint();
      }
    };

    window.addEventListener('keydown', handleWayfinderKeyDown);
    return () => {
      window.removeEventListener('keydown', handleWayfinderKeyDown);
    };
  }, [handleTriggerWayfinderHint, isWayfinderKeyBlocked, wayfinderKeyBinding]);

  const abilityKeyBindings = settingsContext?.controls?.keyBindings;

  useEffect(() => {
    if (
      Platform.OS !== 'web' ||
      typeof window === 'undefined' ||
      isGameplayInputLocked ||
      hasWon ||
      isGameOver
    ) {
      return undefined;
    }

    const bindings = [
      {
        type: COLLECTIBLE_TYPES.PHANTOM_VEIL,
        token: normalizeBindingKeyToken(abilityKeyBindings?.phantomVeil) || 'q',
      },
      {
        type: COLLECTIBLE_TYPES.TIME_FRAGMENT,
        token: normalizeBindingKeyToken(abilityKeyBindings?.timeFragment) || 't',
      },
      {
        type: COLLECTIBLE_TYPES.WATCHERS_EYE,
        token: normalizeBindingKeyToken(abilityKeyBindings?.watchersEye) || 'f',
      },
      {
        type: COLLECTIBLE_TYPES.ECHO_PULSE,
        token: normalizeBindingKeyToken(abilityKeyBindings?.echoPulse) || 'e',
      },
    ];

    const handleAbilityKeyDown = (event) => {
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
      for (let i = 0; i < bindings.length; i += 1) {
        const { type, token } = bindings[i];
        const expectedCode =
          token.length === 1 && token >= 'a' && token <= 'z'
            ? `Key${token.toUpperCase()}`
            : null;
        if (
          (normalizedEventKey && normalizedEventKey === token) ||
          (expectedCode && event.code === expectedCode)
        ) {
          handleActivateAbility(type);
          break;
        }
      }
    };

    window.addEventListener('keydown', handleAbilityKeyDown);
    return () => {
      window.removeEventListener('keydown', handleAbilityKeyDown);
    };
  }, [
    abilityKeyBindings,
    isGameplayInputLocked,
    handleActivateAbility,
    hasWon,
    isGameOver,
  ]);

  const handleToggleFlareGun = useCallback(() => {
    if (isGameplayInputLocked) return;
    viewportBridgeRef.current?.toggleFlareGun?.();
  }, [isGameplayInputLocked]);

  const handleToggleWeaponAim = useCallback(() => {
    if (isGameplayInputLocked) return;
    const bridge = viewportBridgeRef.current;
    if (!bridge || typeof bridge.setWeaponAiming !== 'function') return;
    const liveWeaponState = bridge.getWeaponState?.();
    const currentlyAiming =
      liveWeaponState && typeof liveWeaponState.isAiming === 'boolean'
        ? liveWeaponState.isAiming
        : weaponHud.isAiming;
    bridge.setWeaponAiming(!currentlyAiming);
  }, [isGameplayInputLocked, weaponHud.isAiming]);

  const handleFireFlareGun = useCallback(() => {
    if (isGameplayInputLocked) return;
    viewportBridgeRef.current?.fireFlareGun?.();
  }, [isGameplayInputLocked]);

  const handleReloadFlareGun = useCallback(() => {
    if (isGameplayInputLocked) return;
    viewportBridgeRef.current?.reloadFlareGun?.();
  }, [isGameplayInputLocked]);

  const handleInteractHiding = useCallback(() => {
    if (isGameplayInputLocked) return null;
    const bridge = viewportBridgeRef.current;
    if (!bridge || typeof bridge.interactWithNearestHidingSpot !== 'function') {
      return null;
    }
    const result = bridge.interactWithNearestHidingSpot();
    if (result?.denied) {
      triggerRejectedHaptic(touchHapticsEnabled);
      pushToast(
        result.message || 'Cannot hide right now',
        'warning',
        2400,
        `hiding_denied:${result.reason || 'threat'}`
      );
      return result;
    }
    if (result?.handled) {
      triggerPickupHaptic(touchHapticsEnabled);
      bridge.setWeaponAiming?.(false);
    }
    return result;
  }, [isGameplayInputLocked, pushToast, touchHapticsEnabled]);

  useEffect(() => {
    if (
      Platform.OS !== 'web' ||
      typeof window === 'undefined' ||
      isGameplayInputLocked
    ) {
      return undefined;
    }

    const handleHidingKeyDown = (event) => {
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
      if (normalizedEventKey === 'x' || event.code === 'KeyX') {
        handleInteractHiding();
      }
    };

    window.addEventListener('keydown', handleHidingKeyDown);
    return () => {
      window.removeEventListener('keydown', handleHidingKeyDown);
    };
  }, [handleInteractHiding, isGameplayInputLocked]);

  const handleHazardPrimaryAction = useCallback(() => {
    if (isGameplayInputLocked) return null;
    const bridge = viewportBridgeRef.current;
    if (!bridge || typeof bridge.handlePrimaryAction !== 'function') {
      return null;
    }
    const result = bridge.handlePrimaryAction({ autoHolsterWeapon: true });
    if (result?.handled) {
      triggerPickupHaptic(touchHapticsEnabled);
      bridge.setWeaponAiming?.(false);
      return result;
    }
    if (result?.reason || result?.feedbackMessage) {
      triggerRejectedHaptic(touchHapticsEnabled);
      let msg = result.feedbackMessage || null;
      if (!msg && result.reason === 'player_in_danger_zone') {
        msg = 'Step back from the danger zone first';
      } else if (!msg && result.reason === 'unsafe_position') {
        msg = 'Move to a safe angle before interacting';
      } else if (!msg && result.reason === 'hiding_active') {
        msg = 'Exit hiding before interacting with hazards';
      }
      if (msg) {
        pushToast(msg, 'warning', 2000, `hazard_primary_denied:${result.reason || 'blocked'}`);
      }
    }
    return result;
  }, [isGameplayInputLocked, pushToast, touchHapticsEnabled]);

  const handleHazardSecondaryAction = useCallback(() => {
    if (isGameplayInputLocked) return null;
    const bridge = viewportBridgeRef.current;
    if (!bridge || typeof bridge.handleSecondaryAction !== 'function') {
      return null;
    }
    const result = bridge.handleSecondaryAction();
    if (result?.handled) {
      triggerPickupHaptic(touchHapticsEnabled);
      return result;
    }
    const failReason = result?.reason || result?.result?.reason || null;
    if (
      result?.placementValid === false ||
      failReason === 'invalid_placement' ||
      failReason === 'no_valid_placement' ||
      failReason === 'wall_blocked' ||
      failReason === 'prop_blocked' ||
      failReason === 'outside_bounds'
    ) {
      triggerRejectedHaptic(touchHapticsEnabled);
      const blockedMsg =
        result?.action === 'pipes_release'
          ? 'Cannot place pipes here — move to clear floor'
          : 'Cannot place rubble here — move to clear floor';
      pushToast(
        blockedMsg,
        'warning',
        1800,
        `hazard_secondary_invalid_place:${result?.action || 'unknown'}`
      );
    }
    return result;
  }, [isGameplayInputLocked, pushToast, touchHapticsEnabled]);

  useEffect(() => {
    if (
      Platform.OS !== 'web' ||
      typeof window === 'undefined' ||
      isGameplayInputLocked
    ) {
      return undefined;
    }

    const handleHazardKeyDown = (event) => {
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
      if (normalizedEventKey === 'g' || event.code === 'KeyG') {
        handleHazardPrimaryAction();
      } else if (normalizedEventKey === 'v' || event.code === 'KeyV') {
        handleHazardSecondaryAction();
      }
    };

    window.addEventListener('keydown', handleHazardKeyDown);
    return () => {
      window.removeEventListener('keydown', handleHazardKeyDown);
    };
  }, [
    handleHazardPrimaryAction,
    handleHazardSecondaryAction,
    isGameplayInputLocked,
  ]);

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
  const isHidingConcealedHudVisible = Boolean(
    isStaminaHudVisible &&
      specialCameraState?.isConcealed &&
      !specialCameraState?.hidingTransitionOnly
  );
  const isHidingTransitioning = Boolean(specialCameraState?.hidingTransitionOnly);
  const canEnterHiding = Boolean(specialCameraState?.canInteractHiding);
  const canExitHiding = Boolean(specialCameraState?.canExitHiding);
  const isHidingActionVisible = Boolean(
    isWeaponHudVisible &&
      (canEnterHiding || canExitHiding || isHidingTransitioning)
  );
  const isHidingActionDisabled = Boolean(
    isGameplayInputLocked ||
      isHidingTransitioning ||
      (!canEnterHiding && !canExitHiding)
  );
  const hidingActionLabel = isHidingTransitioning
    ? specialCameraState?.isExitingHiding
      ? 'EXITING'
      : 'HIDING'
    : canExitHiding
      ? 'EXIT'
      : 'HIDE';
  const hidingActionSubLabel = canExitHiding
    ? specialCameraState?.hidingSpotLabel || null
    : specialCameraState?.nearbyHidingSpotLabel || null;
  const hidingActionAccessibilityLabel = isHidingTransitioning
    ? specialCameraState?.isExitingHiding
      ? 'Exiting hiding spot'
      : 'Entering hiding spot'
    : canExitHiding
      ? specialCameraState?.exitHidingPrompt || 'Exit Hiding Spot'
      : specialCameraState?.nearbyHidingPrompt || 'Hide in Cover';

  const stealthSnap = specialCameraState?.stealthState || null;
  const isSteamActionTarget = Boolean(
    stealthSnap?.steamRepairActive ||
      stealthSnap?.steamRepairReachableHazardId ||
      stealthSnap?.nearbyHazardAction === 'seal_steam_pipe'
  );
  const isElectricalActionTarget = Boolean(
    stealthSnap?.electricalWiringActive ||
      stealthSnap?.electricalWiringReachableHazardId ||
      stealthSnap?.nearbyHazardAction === 'insulate_wiring'
  );
  const isFloorGrateActionTarget = Boolean(
    stealthSnap?.floorGrateActive ||
      stealthSnap?.nearbyHazardAction === 'secure_floor_opening'
  );
  const isWallCollapseActionTarget = Boolean(
    stealthSnap?.wallCollapseActive ||
      stealthSnap?.nearbyHazardAction === 'clear_rubble'
  );
  const isWaterTankActionTarget = Boolean(
    stealthSnap?.waterTankActive ||
      stealthSnap?.nearbyHazardAction === 'clear_tank'
  );
  const isSuspendedMachineryActionTarget = Boolean(
    stealthSnap?.suspendedMachineryActive ||
      stealthSnap?.nearbyHazardAction === 'clear_machinery'
  );
  const isVentilationDuctActionTarget = Boolean(
    stealthSnap?.ventilationDuctActive ||
      stealthSnap?.nearbyHazardAction === 'clear_duct'
  );
  const hazardPrimaryCanTrigger = Boolean(
    !isGameplayInputLocked &&
      !isHidingTransitioning &&
      !canExitHiding &&
      (stealthSnap?.rubbleCanPickup ||
        stealthSnap?.furnitureCanGrip ||
        stealthSnap?.pipesCanGrip ||
        isSteamActionTarget ||
        isElectricalActionTarget ||
        isFloorGrateActionTarget ||
        isWallCollapseActionTarget ||
        isWaterTankActionTarget ||
        isSuspendedMachineryActionTarget ||
        isVentilationDuctActionTarget)
  );
  const isHazardPrimaryActiveAnim = Boolean(
    stealthSnap?.steamRepairActive ||
      stealthSnap?.electricalWiringActive ||
      stealthSnap?.floorGrateActive ||
      stealthSnap?.wallCollapseActive ||
      stealthSnap?.waterTankActive ||
      stealthSnap?.suspendedMachineryActive ||
      stealthSnap?.ventilationDuctActive
  );
  const isHazardPrimaryVisible = Boolean(
    isWeaponHudVisible && (hazardPrimaryCanTrigger || isHazardPrimaryActiveAnim)
  );
  const isHazardPrimaryDisabled = Boolean(
    isGameplayInputLocked || isHazardPrimaryActiveAnim || !hazardPrimaryCanTrigger
  );
  let hazardPrimaryLabel = 'INTERACT';
  let hazardPrimarySubLabel = null;
  if (stealthSnap?.steamRepairActive) {
    const pct = Math.round(
      Math.max(0, Math.min(1, Number(stealthSnap?.steamRepairProgress) || 0)) * 100
    );
    hazardPrimaryLabel = 'SEALING';
    hazardPrimarySubLabel = `${pct}%`;
  } else if (stealthSnap?.electricalWiringActive) {
    const pct = Math.round(
      Math.max(0, Math.min(1, Number(stealthSnap?.electricalWiringProgress) || 0)) * 100
    );
    hazardPrimaryLabel = 'ISOLATING';
    hazardPrimarySubLabel = `${pct}%`;
  } else if (stealthSnap?.floorGrateActive) {
    const pct = Math.round(
      Math.max(0, Math.min(1, Number(stealthSnap?.floorGrateProgress) || 0)) * 100
    );
    hazardPrimaryLabel = 'SECURING';
    hazardPrimarySubLabel = `${pct}%`;
  } else if (stealthSnap?.wallCollapseActive) {
    const pct = Math.round(
      Math.max(0, Math.min(1, Number(stealthSnap?.wallCollapseProgress) || 0)) * 100
    );
    hazardPrimaryLabel = 'CLEARING';
    hazardPrimarySubLabel = `${pct}%`;
  } else if (stealthSnap?.waterTankActive) {
    const pct = Math.round(
      Math.max(0, Math.min(1, Number(stealthSnap?.waterTankProgress) || 0)) * 100
    );
    hazardPrimaryLabel = 'MOVING';
    hazardPrimarySubLabel = `${pct}%`;
  } else if (stealthSnap?.suspendedMachineryActive) {
    const pct = Math.round(
      Math.max(0, Math.min(1, Number(stealthSnap?.suspendedMachineryProgress) || 0)) * 100
    );
    hazardPrimaryLabel = 'MOVING';
    hazardPrimarySubLabel = `${pct}%`;
  } else if (stealthSnap?.ventilationDuctActive) {
    const pct = Math.round(
      Math.max(0, Math.min(1, Number(stealthSnap?.ventilationDuctProgress) || 0)) * 100
    );
    hazardPrimaryLabel = 'MOVING';
    hazardPrimarySubLabel = `${pct}%`;
  } else if (stealthSnap?.rubbleCanPickup) {
    hazardPrimaryLabel = 'GRAB';
    hazardPrimarySubLabel = 'RUBBLE';
  } else if (stealthSnap?.furnitureCanGrip) {
    hazardPrimaryLabel = 'GRIP';
    hazardPrimarySubLabel = 'SHELF';
  } else if (stealthSnap?.pipesCanGrip) {
    hazardPrimaryLabel = 'GRIP';
    hazardPrimarySubLabel = 'PIPES';
  } else if (isSteamActionTarget) {
    hazardPrimaryLabel =
      stealthSnap?.nearbyHazardShortLabel === 'Seal' ? 'SEAL' : 'REPAIR';
    hazardPrimarySubLabel = 'STEAM';
  } else if (isElectricalActionTarget) {
    hazardPrimaryLabel = 'ISOLATE';
    hazardPrimarySubLabel = 'BREAKER';
  } else if (isFloorGrateActionTarget) {
    hazardPrimaryLabel = 'SECURE';
    hazardPrimarySubLabel = 'GRATE';
  } else if (isWallCollapseActionTarget) {
    hazardPrimaryLabel = 'CLEAR';
    hazardPrimarySubLabel = 'MASONRY';
  } else if (isWaterTankActionTarget) {
    hazardPrimaryLabel = 'MOVE';
    hazardPrimarySubLabel = 'TANK';
  } else if (isSuspendedMachineryActionTarget) {
    hazardPrimaryLabel = 'MOVE';
    hazardPrimarySubLabel = 'RIG';
  } else if (isVentilationDuctActionTarget) {
    hazardPrimaryLabel = 'MOVE';
    hazardPrimarySubLabel = 'DUCT';
  }
  const hazardPrimaryAccessibilityLabel = hazardPrimarySubLabel
    ? `${hazardPrimaryLabel} ${hazardPrimarySubLabel}`
    : hazardPrimaryLabel;

  const isRubbleSecondaryVisible = Boolean(
    stealthSnap?.rubbleCanPlace || stealthSnap?.rubbleCarriedPieceId
  );
  const isFurnitureSecondaryVisible = Boolean(stealthSnap?.furnitureIsHandling);
  const isPipesSecondaryVisible = Boolean(
    stealthSnap?.pipesIsHandling || stealthSnap?.pipesIsCarrying
  );
  const isHazardSecondaryVisible = Boolean(
    isWeaponHudVisible &&
      (isRubbleSecondaryVisible ||
        isFurnitureSecondaryVisible ||
        isPipesSecondaryVisible)
  );
  const isPipesPlaceInvalid = Boolean(
    isPipesSecondaryVisible &&
      stealthSnap?.pipesState === 'handling' &&
      stealthSnap?.pipesCanPlaceValid === false
  );
  const isRubblePlaceInvalid = Boolean(
    isRubbleSecondaryVisible && stealthSnap?.rubblePlacementValid === false
  );
  const isHazardSecondaryInvalid = Boolean(
    isRubblePlaceInvalid || isPipesPlaceInvalid
  );
  const isHazardSecondaryDisabled = Boolean(isGameplayInputLocked);
  let hazardSecondaryLabel = 'DROP';
  let hazardSecondarySubLabel = null;
  if (isFurnitureSecondaryVisible) {
    hazardSecondaryLabel = 'RELEASE';
    hazardSecondarySubLabel = 'SHELF';
  } else if (isPipesSecondaryVisible) {
    hazardSecondaryLabel = isPipesPlaceInvalid
      ? 'BLOCKED'
      : stealthSnap?.pipesIsHandling
        ? 'RELEASE'
        : 'DROP';
    hazardSecondarySubLabel = isPipesPlaceInvalid ? 'FLOOR' : 'PIPES';
  } else if (isRubbleSecondaryVisible) {
    hazardSecondaryLabel = isRubblePlaceInvalid ? 'BLOCKED' : 'PLACE';
    hazardSecondarySubLabel = isRubblePlaceInvalid ? 'FLOOR' : 'RUBBLE';
  }
  const hazardSecondaryAccessibilityLabel = hazardSecondarySubLabel
    ? `${hazardSecondaryLabel} ${hazardSecondarySubLabel}`
    : hazardSecondaryLabel;

  const {
    torchButtonBottomOffset,
    torchButtonRightOffset,
    hidingActionBottomOffset,
    hidingActionRightOffset,
    hazardPrimaryBottomOffset,
    hazardPrimaryRightOffset,
    hazardSecondaryBottomOffset,
    hazardSecondaryRightOffset,
  } = computeRightActionStackLayout({
    windowHeight,
    topInset,
    bottomInset,
    rightInset,
    isTouchHudVisible,
    isHidingActionVisible,
    isHazardPrimaryVisible,
    isHazardSecondaryVisible,
    isFlareEquipped,
    staminaHudHeight,
    subtitlesEnabled,
    weaponHudHeight,
    sprintButtonSize: SPRINT_BUTTON_SIZE,
    sprintHitPadding: SPRINT_HIT_PADDING,
    torchButtonSize: TORCH_BUTTON_SIZE,
  });
  const hidingExposurePct = Math.round(
    Math.max(0, Math.min(1, Number(specialCameraState?.hidingExposure) || 0)) * 100
  );
  const hidingRemainingSec = Math.max(
    0,
    Math.ceil(Number(specialCameraState?.hidingTimeRemainingSec) || 0)
  );
  const isHidingStatusWarning = Boolean(
    specialCameraState?.hidingCompromised ||
      specialCameraState?.hidingFlashlightLeak ||
      specialCameraState?.stealthState?.hidingWarning ||
      hidingExposurePct >= 65
  );
  const isTorchCritical = torchButtonFlags.isCritical;
  const isTorchDisabled = Boolean(
    isTorchBlocked || (!torchButtonFlags.active && torchButtonFlags.isEmpty)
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
  const activeMinimapEffects = useMemo(() => {
    if (isGameOver || hasWon) return null;
    return {
      spiritLanternRemainingMs: isSpiritLanternActive ? 1 : 0,
      echoRevealRemainingMs: isEchoRevealActive ? 1 : 0,
      watchersEyeRemainingMs: isWatchersEyeActive ? 1 : 0,
      spectralCompassRemainingMs: isSpectralCompassActive ? 1 : 0,
    };
  }, [
    hasWon,
    isEchoRevealActive,
    isGameOver,
    isSpectralCompassActive,
    isSpiritLanternActive,
    isWatchersEyeActive,
  ]);
  const isMinimapVisible = Boolean(
    activeMinimapMaze &&
      isViewportReady &&
      !isPendingRestart &&
      !isTransitioning &&
      !levelTransitionActive &&
      !isPauseMenuOpen &&
      !isDiagnosticsOpen &&
      !isExternalOverlayOpen &&
      isAppActive
  );
  const minimapBottomOffset = isTouchHudVisible
    ? bottomInset + DEFAULT_JOYSTICK_BASE_SIZE + 16
    : bottomInset;
  const topHudClearance =
    topInset +
    (isCompactTopHud ? 70 : 40) +
    (effectiveIsSandbox ? 36 : 0);
  const availableMinimapHeight =
    windowHeight > 0
      ? Math.max(54, windowHeight - minimapBottomOffset - topHudClearance - 24)
      : null;

  const initialGameplayStateForViewport = useMemo(
    () => ({
      items: sessionProgress.items,
      keycards: sessionProgress.keycards,
      echoPath: sessionProgress.echoPath,
      isExitLocked: Boolean(sessionProgress.isExitLocked),
      objectivesEnabled: sessionProgress.objectivesEnabled !== false,
      health: sessionProgress.health,
      maxHealth: sessionProgress.maxHealth,
      activeEffects: active3DEffects,
      flareAmmo: sessionProgress.flareAmmo,
      maxFlareAmmo: sessionProgress.maxFlareAmmo,
      restoredIncapacitatedEnemies:
        sessionProgress.restoredIncapacitatedEnemies,
    }),
    [
      sessionProgress.items,
      sessionProgress.keycards,
      sessionProgress.echoPath,
      sessionProgress.isExitLocked,
      sessionProgress.objectivesEnabled,
      sessionProgress.health,
      sessionProgress.maxHealth,
      active3DEffects,
      sessionProgress.flareAmmo,
      sessionProgress.maxFlareAmmo,
      sessionProgress.restoredIncapacitatedEnemies,
    ]
  );

  const isGameplayHudVisible = Boolean(
    isViewportReady &&
      !isPendingRestart &&
      !isTransitioning &&
      !levelTransitionActive &&
      !isPauseMenuOpen &&
      !isDiagnosticsOpen &&
      !isExternalOverlayOpen &&
      !hasWon &&
      !isGameOver &&
      isAppActive
  );
  const isTopHudVisible = Boolean(
    isViewportReady &&
      !isPendingRestart &&
      !isTransitioning &&
      !levelTransitionActive &&
      !isPauseMenuOpen &&
      !isDiagnosticsOpen &&
      !isExternalOverlayOpen
  );
  const isSandboxHudVisible = Boolean(
    effectiveIsSandbox && isTopHudVisible && !hasWon && !isGameOver
  );
  const isSandboxHudDisabled = Boolean(
    !isViewportReady ||
      isPendingRestart ||
      isTransitioning ||
      levelTransitionActive ||
      isPauseMenuOpen ||
      isDiagnosticsOpen ||
      hasWon ||
      isGameOver
  );

  const {
    sandboxHudTopOffset,
    vitalsTopOffset,
    abilityStripTopOffset,
    abilityStripLeftBound,
    abilityStripRightBound,
    abilityStripMaxWidth,
    isAbilityStripCompact,
    belowTopHudOffset,
  } = computeTopHudLayout({
    windowWidth,
    topInset,
    leftInset,
    rightInset,
    isSandboxHudVisible,
    topHudOverlayHeight: topHudOverlaySize.height,
    topHudOverlayWidth: topHudOverlaySize.width,
    sandboxHudHeight,
    vitalsBarHeight,
    abilityStripHeight,
  });

  const subtitleTopOffset = topInset + staminaHudHeight + 6;
  const subtitleMaxWidth = Math.min(
    280,
    Math.max(168, Math.round((windowWidth || 720) * 0.34))
  );
  const isSubtitlesPaused = Boolean(
    !isViewportReady ||
      isPendingRestart ||
      isPauseMenuOpen ||
      isDiagnosticsOpen ||
      isExternalOverlayOpen ||
      !isAppActive ||
      isTransitioning ||
      levelTransition.phase === ELEVATOR_TRANSITION_PHASES.CLOSING_DOORS ||
      levelTransition.phase === ELEVATOR_TRANSITION_PHASES.TRAVELING
  );

  const { hidingLeakTopOffset, toastTopOffset } = computeBannerStackOffsets({
    belowTopHudOffset,
    isHidingConcealedHudVisible,
    isHidingLeakAlertVisible,
    measuredHidingBannerHeight: hidingBannerHeight,
  });

  const isPauseDisabled = Boolean(
    !isViewportReady ||
      isPendingRestart ||
      isTransitioning ||
      isLevelTransitionActive ||
      isPauseMenuOpen ||
      isDiagnosticsOpen ||
      hasWon ||
      isGameOver
  );

  useEffect(() => {
    actionButtonConfigRef.current = {
      isTopHudVisible,
      isCompactTopHud,
      isSandboxHudVisible,
      sandboxHudDisabled: isSandboxHudDisabled,
      isDevBrightnessAllowed,
      isWeaponHudVisible,
      isGameplayHudVisible,
      isFlareEquipped,
      controlsBlocked: isGameplayInputLocked,
      pauseDisabled: isPauseDisabled,
      isTorchDisabled,
      isHidingActionVisible,
      isHidingActionDisabled,
      isHazardPrimaryVisible,
      isHazardPrimaryDisabled,
      isHazardSecondaryVisible,
      isHazardSecondaryDisabled,
      weaponAimDisabled: isGameplayInputLocked || weaponHud.isReloading || isSlotTransitioning,
      weaponReloadDisabled: isGameplayInputLocked || !weaponHud.canReload,
      weaponFireDisabled: isGameplayInputLocked || weaponHud.isReloading || isSlotTransitioning,
      weaponToggleDisabled: isGameplayInputLocked,
      inventory: sessionProgress?.inventory || null,
      activeEffects: {
        phantomVeilRemainingMs: isPhantomVeilActive ? 1 : 0,
        timeFragmentRemainingMs: isTimeFragmentActive ? 1 : 0,
        watchersEyeRemainingMs: isWatchersEyeActive ? 1 : 0,
      },
      wayfinderEnabled,
      wayfinderHintsRemaining,
    };

    actionButtonCallbacksRef.current = {
      pause: handleOpenPause,
      'camera:1p': () => handleSelectCameraMode(CAMERA_MODES.FIRST_PERSON),
      'camera:3p': () => handleSelectCameraMode(CAMERA_MODES.THIRD_PERSON),
      'sandbox:diagnostics': handleOpenDiagnostics,
      'sandbox:brightness': handleToggleDevBrightness,
      torch: handleToggleFlashlight,
      'hiding:interact': handleInteractHiding,
      'hazard:primary': handleHazardPrimaryAction,
      'hazard:secondary': handleHazardSecondaryAction,
      'weapon:toggle': handleToggleFlareGun,
      'weapon:aim': handleToggleWeaponAim,
      'weapon:reload': handleReloadFlareGun,
      'weapon:fire': handleFireFlareGun,
      'ability:wayfinder_hint': handleTriggerWayfinderHint,
      [`ability:${COLLECTIBLE_TYPES.PHANTOM_VEIL}`]: () =>
        handleActivateAbility(COLLECTIBLE_TYPES.PHANTOM_VEIL),
      [`ability:${COLLECTIBLE_TYPES.TIME_FRAGMENT}`]: () =>
        handleActivateAbility(COLLECTIBLE_TYPES.TIME_FRAGMENT),
      [`ability:${COLLECTIBLE_TYPES.WATCHERS_EYE}`]: () =>
        handleActivateAbility(COLLECTIBLE_TYPES.WATCHERS_EYE),
      [`ability:${COLLECTIBLE_TYPES.ECHO_PULSE}`]: () =>
        handleActivateAbility(COLLECTIBLE_TYPES.ECHO_PULSE),
    };

    if (!isTopHudVisible) {
      hudOverlayLayoutRef.current = null;
      pauseBtnLayoutRef.current = null;
      cameraToggleLayoutRef.current = null;
      camera1pLayoutRef.current = null;
      camera3pLayoutRef.current = null;
    }
    if (!isSandboxHudVisible) {
      sandboxHudLayoutRef.current = null;
      sandboxDiagBtnLayoutRef.current = null;
      sandboxBrightnessBtnLayoutRef.current = null;
    } else if (!isDevBrightnessAllowed) {
      sandboxBrightnessBtnLayoutRef.current = null;
    }
    if (!isWeaponHudVisible) {
      torchBtnLayoutRef.current = null;
      hidingBtnLayoutRef.current = null;
      hazardPrimaryBtnLayoutRef.current = null;
      hazardSecondaryBtnLayoutRef.current = null;
      weaponHudLayoutRef.current = null;
      weaponActionsLayoutRef.current = null;
      weaponAimLayoutRef.current = null;
      weaponReloadLayoutRef.current = null;
      weaponFireLayoutRef.current = null;
      weaponToggleLayoutRef.current = null;
    } else if (!isFlareEquipped) {
      weaponActionsLayoutRef.current = null;
      weaponAimLayoutRef.current = null;
      weaponReloadLayoutRef.current = null;
      weaponFireLayoutRef.current = null;
    }
    if (!isHidingActionVisible) {
      hidingBtnLayoutRef.current = null;
    }
    if (!isHazardPrimaryVisible) {
      hazardPrimaryBtnLayoutRef.current = null;
    }
    if (!isHazardSecondaryVisible) {
      hazardSecondaryBtnLayoutRef.current = null;
    }
    if (!isGameplayHudVisible) {
      abilitySlotBoundsRef.current = {};
    }
    syncActionButtonsInRouter();
  }, [
    isDevBrightnessAllowed,
    isGameplayInputLocked,
    isLevelTransitionActive,
    isSandboxHudDisabled,
    isSandboxHudVisible,
    handleActivateAbility,
    handleFireFlareGun,
    handleHazardPrimaryAction,
    handleHazardSecondaryAction,
    handleInteractHiding,
    handleOpenDiagnostics,
    handleOpenPause,
    handleReloadFlareGun,
    handleSelectCameraMode,
    handleToggleDevBrightness,
    handleToggleFlareGun,
    handleToggleFlashlight,
    handleToggleWeaponAim,
    handleTriggerWayfinderHint,
    hasWon,
    isFlareEquipped,
    isGameplayHudVisible,
    isGameOver,
    isHazardPrimaryDisabled,
    isHazardPrimaryVisible,
    isHazardSecondaryDisabled,
    isHazardSecondaryVisible,
    isHidingActionDisabled,
    isHidingActionVisible,
    isPauseDisabled,
    isPauseMenuOpen,
    isPhantomVeilActive,
    isSlotTransitioning,
    isTimeFragmentActive,
    isTopHudVisible,
    isTorchDisabled,
    isWatchersEyeActive,
    isWeaponHudVisible,
    sessionProgress?.inventory,
    syncActionButtonsInRouter,
    wayfinderEnabled,
    wayfinderHintsRemaining,
    weaponHud.canReload,
    weaponHud.isReloading,
  ]);

  const touchButtonPointerMode = Platform.OS === 'web' ? 'auto' : 'none';
  const touchWrapperPointerMode = Platform.OS === 'web' ? 'box-none' : 'none';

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
        onTouchStart={isGameplayInputLocked ? undefined : handleCoordinatorTouchStart}
        onTouchMove={isGameplayInputLocked ? undefined : handleCoordinatorTouchMove}
        onTouchEnd={isGameplayInputLocked ? undefined : handleCoordinatorTouchEnd}
        onTouchCancel={
          isGameplayInputLocked ? undefined : handleCoordinatorTouchCancel
        }
        onMouseDown={
          Platform.OS === 'web' && !isGameplayInputLocked
            ? handleWebMouseDown
            : undefined
        }
        testID="gameplay-touch-coordinator"
      >
        <NativeGameplayViewport
          key={viewportSessionKey}
          ref={viewportBridgeRef}
          runId={runId}
          movementInputRef={movementInputRef}
          renderConfig={renderConfig}
          mazeSceneData={activeMazeSceneData}
          initialPersistenceSnapshot={initialPersistenceSnapshot}
          initialGameplayState={initialGameplayStateForViewport}
          isPaused={isViewportPaused}
          isInteractionDisabled={Boolean(
            !isViewportReady ||
              isPendingRestart ||
              isTransitioning ||
              levelTransitionActive ||
              isSequenceActive
          )}
          isGameOver={isGameOver}
          hasWon={hasWon}
          devBrightnessOverride={effectiveDevBrightnessOverride}
          levelTransitionState={levelTransitionViewportPayload}
          arrivalState={arrivalState}
          externalTouchCoordinator
          onLookRegionLayout={handleLookRegionLayout}
          onStaminaChange={handleStaminaChange}
          onFlashlightChange={handleFlashlightChange}
          onWeaponStateChange={handleWeaponStateChange}
          onWeaponFeedback={handleWeaponFeedback}
          onSpecialCameraStateChange={handleSpecialCameraStateChange}
          onCameraModeChange={handleViewportCameraModeChange}
          onMinimapFrame={handleMinimapFrame}
          onCollectiblePickup={handleCollectiblePickup}
          onKeycardPickup={handleKeycardPickup}
          onPickupRejected={handlePickupRejected}
          onExitReached={handleExitReached}
          onLockedExitAttempt={handleLockedExitAttempt}
          onPlayerCellChange={handlePlayerCellChange}
          onSpawnSequenceChange={handleSpawnSequenceChange}
          onExtractionSequenceChange={handleExtractionSequenceChange}
          onExtractionComplete={handleExtractionComplete}
          onElevatorAudioEvent={handleElevatorAudioEvent}
          onFurnitureCue={handleFurnitureCue}
          onHidingAudioEvent={handleHidingAudioEvent}
          onEnemyAudioFrame={handleEnemyAudioFrame}
          onEnemyAudioEvent={handleEnemyAudioEvent}
          onHazardAudioFrame={handleHazardAudioFrame}
          onHazardAudioEvent={handleHazardAudioCallback}
          onHorrorCue={handleHorrorCue}
          onHorrorEventCancel={handleHorrorEventCancel}
          onPlayerDamage={handlePlayerDamage}
          onHidingDenied={handleHidingDenied}
          onMazeSwapped={handleMazeSwapped}
          onReady={handleViewportReady}
          onContextLost={handleViewportContextLost}
          onError={handleViewportError}
          onReturnToSandbox={
            effectiveIsSandbox && typeof onReturnToSandbox === 'function'
              ? handleReturnToSandbox
              : null
          }
          onExitToMenu={handleExitToMenu}
        />

        <View
          pointerEvents="none"
          style={styles.crosshairOverlay}
          collapsable={false}
        >
          <CenterCrosshair
            visible={isCrosshairVisible}
            weaponState={weaponHud}
            stealthState={specialCameraState?.stealthState}
            reloadKeyLabel="RELOAD"
            reducedMotion={renderConfig.reducedMotion}
          />
        </View>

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
                disabled={isGameplayInputLocked}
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
                  disabled: isGameplayInputLocked,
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

        {isHazardPrimaryVisible ? (
          <Pressable
            pointerEvents={touchButtonPointerMode}
            onLayout={handleHazardPrimaryBtnLayout}
            onPress={handleHazardPrimaryAction}
            disabled={isHazardPrimaryDisabled}
            hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
            accessibilityRole="button"
            accessibilityLabel={hazardPrimaryAccessibilityLabel}
            accessibilityState={{
              disabled: isHazardPrimaryDisabled,
              busy: isHazardPrimaryActiveAnim,
            }}
            testID="gameplay-hazard-primary-btn"
            style={({ pressed }) => [
              styles.hazardActionButton,
              {
                bottom: hazardPrimaryBottomOffset,
                right: hazardPrimaryRightOffset,
              },
              styles.hazardActionButtonPrimary,
              isHazardPrimaryDisabled ? styles.weaponActionButtonDisabled : null,
              (pressed || activeTouchButtonId === 'hazard:primary') &&
              !isHazardPrimaryDisabled
                ? styles.hazardActionButtonPressed
                : null,
            ]}
          >
            <Text numberOfLines={1} style={styles.hazardActionLabel}>
              {hazardPrimaryLabel}
            </Text>
            {hazardPrimarySubLabel ? (
              <Text numberOfLines={1} style={styles.hazardActionSubLabel}>
                {hazardPrimarySubLabel}
              </Text>
            ) : null}
          </Pressable>
        ) : null}

        {isHazardSecondaryVisible ? (
          <Pressable
            pointerEvents={touchButtonPointerMode}
            onLayout={handleHazardSecondaryBtnLayout}
            onPress={handleHazardSecondaryAction}
            disabled={isHazardSecondaryDisabled}
            hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
            accessibilityRole="button"
            accessibilityLabel={hazardSecondaryAccessibilityLabel}
            accessibilityState={{
              disabled: isHazardSecondaryDisabled,
            }}
            testID="gameplay-hazard-secondary-btn"
            style={({ pressed }) => [
              styles.hazardActionButton,
              {
                bottom: hazardSecondaryBottomOffset,
                right: hazardSecondaryRightOffset,
              },
              isHazardSecondaryInvalid
                ? styles.hazardActionButtonInvalid
                : styles.hazardActionButtonSecondary,
              isHazardSecondaryDisabled ? styles.weaponActionButtonDisabled : null,
              (pressed || activeTouchButtonId === 'hazard:secondary') &&
              !isHazardSecondaryDisabled
                ? styles.hazardActionButtonPressed
                : null,
            ]}
          >
            <Text
              numberOfLines={1}
              style={[
                styles.hazardActionLabel,
                isHazardSecondaryInvalid ? styles.hazardActionLabelInvalid : null,
              ]}
            >
              {hazardSecondaryLabel}
            </Text>
            {hazardSecondarySubLabel ? (
              <Text numberOfLines={1} style={styles.hazardActionSubLabel}>
                {hazardSecondarySubLabel}
              </Text>
            ) : null}
          </Pressable>
        ) : null}

        {isTopHudVisible ? (
          <View
            pointerEvents={touchWrapperPointerMode}
            collapsable={false}
            onLayout={handleHudOverlayLayout}
            style={[
              styles.hudOverlay,
              isCompactTopHud ? styles.hudOverlayCompact : null,
              { top: topInset, left: leftInset },
            ]}
          >
            <Pressable
              pointerEvents={touchButtonPointerMode}
              onLayout={handlePauseBtnLayout}
              onPress={handleOpenPause}
              disabled={isPauseDisabled}
              hitSlop={
                isCompactTopHud
                  ? { top: 11, bottom: 3, left: 8, right: 8 }
                  : { top: 8, bottom: 8, left: 8, right: 3 }
              }
              accessibilityRole="button"
              accessibilityLabel="Open Pause Menu"
              accessibilityState={{ disabled: isPauseDisabled }}
              testID="gameplay-pause-btn"
              style={({ pressed }) => [
                styles.pauseButton,
                (pressed || activeTouchButtonId === 'pause') && !isPauseDisabled
                  ? styles.pauseButtonPressed
                  : null,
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
              <Text
                style={styles.pauseLabel}
                numberOfLines={1}
                maxFontSizeMultiplier={1.2}
              >
                PAUSE
              </Text>
            </Pressable>

            <View
              pointerEvents={touchWrapperPointerMode}
              collapsable={false}
              onLayout={handleCameraToggleLayout}
              style={styles.cameraModeToggle}
              testID="gameplay-camera-mode-toggle"
              accessibilityLabel="Camera Perspective"
            >
              <Pressable
                pointerEvents={touchButtonPointerMode}
                onLayout={handleCamera1pLayout}
                onPress={() => handleSelectCameraMode(CAMERA_MODES.FIRST_PERSON)}
                disabled={controlsBlocked}
                hitSlop={{
                  top: isCompactTopHud ? 3 : 8,
                  bottom: isCompactTopHud ? 13 : 8,
                  left: 8,
                  right: 1,
                }}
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
                  (pressed || activeTouchButtonId === 'camera:1p') &&
                  !controlsBlocked
                    ? styles.cameraModeOptionPressed
                    : null,
                ]}
              >
                <Text
                  numberOfLines={1}
                  maxFontSizeMultiplier={1.2}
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
                pointerEvents={touchButtonPointerMode}
                onLayout={handleCamera3pLayout}
                onPress={() => handleSelectCameraMode(CAMERA_MODES.THIRD_PERSON)}
                disabled={controlsBlocked}
                hitSlop={{
                  top: isCompactTopHud ? 3 : 8,
                  bottom: isCompactTopHud ? 13 : 8,
                  left: 1,
                  right: 8,
                }}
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
                  (pressed || activeTouchButtonId === 'camera:3p') &&
                  !controlsBlocked
                    ? styles.cameraModeOptionPressed
                    : null,
                ]}
              >
                <Text
                  numberOfLines={1}
                  maxFontSizeMultiplier={1.2}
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

        {isSandboxHudVisible ? (
          <View
            pointerEvents={touchWrapperPointerMode}
            collapsable={false}
            onLayout={handleSandboxHudLayout}
            style={[
              styles.sandboxHudCluster,
              {
                top: sandboxHudTopOffset,
                left: leftInset,
                maxWidth:
                  windowWidth > 0
                    ? Math.min(420, Math.max(200, windowWidth - leftInset - rightInset))
                    : 420,
              },
            ]}
            testID="gameplay-sandbox-hud"
          >
            <View style={styles.sandboxModeBadge} testID="sandbox-hud-badge">
              <View style={styles.sandboxBadgeDot} />
              <Text style={styles.sandboxBadgeText}>SANDBOX</Text>
            </View>

            <Pressable
              pointerEvents={touchButtonPointerMode}
              onLayout={handleSandboxDiagBtnLayout}
              onPress={handleOpenDiagnostics}
              disabled={isSandboxHudDisabled}
              hitSlop={{ top: 8, bottom: 8, left: 6, right: 2 }}
              accessibilityRole="button"
              accessibilityLabel="Open Sandbox Runtime Diagnostics"
              accessibilityState={{ disabled: isSandboxHudDisabled }}
              testID="sandbox-hud-diagnostics-btn"
              style={({ pressed }) => [
                styles.sandboxHudButton,
                (pressed || activeTouchButtonId === 'sandbox:diagnostics') &&
                !isSandboxHudDisabled
                  ? styles.sandboxHudButtonPressed
                  : null,
              ]}
            >
              <Text style={styles.sandboxHudButtonText}>DIAGNOSTICS</Text>
            </Pressable>

            {isDevBrightnessAllowed ? (
              <Pressable
                pointerEvents={touchButtonPointerMode}
                onLayout={handleSandboxBrightnessBtnLayout}
                onPress={handleToggleDevBrightness}
                disabled={isSandboxHudDisabled}
                hitSlop={{ top: 8, bottom: 8, left: 2, right: 8 }}
                accessibilityRole="button"
                accessibilityLabel={
                  effectiveDevBrightnessOverride
                    ? 'Disable Test Brightness Override'
                    : 'Enable Test Brightness Override'
                }
                accessibilityState={{
                  selected: effectiveDevBrightnessOverride,
                  disabled: isSandboxHudDisabled,
                }}
                testID="sandbox-hud-brightness-btn"
                style={({ pressed }) => [
                  styles.sandboxHudButton,
                  effectiveDevBrightnessOverride
                    ? styles.sandboxBrightnessButtonActive
                    : null,
                  (pressed || activeTouchButtonId === 'sandbox:brightness') &&
                  !isSandboxHudDisabled
                    ? styles.sandboxHudButtonPressed
                    : null,
                ]}
              >
                <Text
                  style={[
                    styles.sandboxHudButtonText,
                    effectiveDevBrightnessOverride
                      ? styles.sandboxBrightnessTextActive
                      : null,
                  ]}
                >
                  {windowWidth > 0 && windowWidth < 600
                    ? effectiveDevBrightnessOverride
                      ? 'BRIGHT: ON'
                      : 'BRIGHT: OFF'
                    : effectiveDevBrightnessOverride
                      ? 'TEST BRIGHTNESS: ON'
                      : 'TEST BRIGHTNESS: OFF'}
                </Text>
              </Pressable>
            ) : null}
          </View>
        ) : null}

        {isWeaponHudVisible ? (
          <Pressable
            pointerEvents={touchButtonPointerMode}
            onLayout={handleTorchBtnLayout}
            onPress={handleToggleFlashlight}
            disabled={isTorchDisabled}
            hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
            accessibilityRole="button"
            accessibilityLabel={
              torchButtonFlags.active ? 'Turn off Torch' : 'Turn on Torch'
            }
            accessibilityHint="Toggles your character spotlight beam."
            accessibilityState={{
              selected: torchButtonFlags.active,
              disabled: isTorchDisabled,
            }}
            testID="gameplay-torch-toggle-btn"
            style={({ pressed }) => [
              styles.torchButton,
              {
                bottom: torchButtonBottomOffset,
                right: torchButtonRightOffset,
              },
              torchButtonFlags.isLit ? styles.torchButtonActive : null,
              isTorchCritical && torchButtonFlags.isLit
                ? styles.torchButtonCritical
                : null,
              isTorchDisabled ? styles.weaponActionButtonDisabled : null,
              (pressed || activeTouchButtonId === 'torch') && !isTorchDisabled
                ? styles.torchButtonPressed
                : null,
            ]}
          >
            <View style={styles.torchButtonIcon} accessible={false}>
              <View
                style={[
                  styles.torchButtonBody,
                  torchButtonFlags.isLit ? styles.torchButtonBodyActive : null,
                ]}
              />
              <View
                style={[
                  styles.torchButtonLens,
                  torchButtonFlags.isLit ? styles.torchButtonLensActive : null,
                ]}
              />
            </View>
            <Text
              numberOfLines={1}
              maxFontSizeMultiplier={1.2}
              style={[
                styles.torchButtonLabel,
                torchButtonFlags.isLit ? styles.torchButtonLabelActive : null,
              ]}
            >
              TORCH
            </Text>
          </Pressable>
        ) : null}

        {isHidingActionVisible ? (
          <Pressable
            pointerEvents={touchButtonPointerMode}
            onLayout={handleHidingBtnLayout}
            onPress={handleInteractHiding}
            disabled={isHidingActionDisabled}
            hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
            accessibilityRole="button"
            accessibilityLabel={hidingActionAccessibilityLabel}
            accessibilityState={{
              selected: canExitHiding,
              disabled: isHidingActionDisabled,
              busy: isHidingTransitioning,
            }}
            testID="gameplay-hiding-interact-btn"
            style={({ pressed }) => [
              styles.hidingActionButton,
              {
                bottom: hidingActionBottomOffset,
                right: hidingActionRightOffset,
              },
              canExitHiding
                ? styles.hidingActionButtonExit
                : styles.hidingActionButtonEnter,
              isHidingActionDisabled ? styles.weaponActionButtonDisabled : null,
              (pressed || activeTouchButtonId === 'hiding:interact') &&
              !isHidingActionDisabled
                ? styles.hidingActionButtonPressed
                : null,
            ]}
          >
            <Text
              numberOfLines={1}
              maxFontSizeMultiplier={1.2}
              style={[
                styles.hidingActionLabel,
                canExitHiding ? styles.hidingActionLabelExit : null,
              ]}
            >
              {hidingActionLabel}
            </Text>
            {hidingActionSubLabel ? (
              <Text
                numberOfLines={1}
                maxFontSizeMultiplier={1.2}
                style={styles.hidingActionSubLabel}
              >
                {hidingActionSubLabel.toUpperCase()}
              </Text>
            ) : null}
          </Pressable>
        ) : null}

        {isWeaponHudVisible ? (
          <View
            pointerEvents={touchWrapperPointerMode}
            collapsable={false}
            onLayout={handleWeaponHudLayout}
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
                pointerEvents={touchWrapperPointerMode}
                collapsable={false}
                onLayout={handleWeaponActionsLayout}
                style={styles.weaponActionsRow}
              >
                <Pressable
                  pointerEvents={touchButtonPointerMode}
                  onLayout={handleWeaponAimLayout}
                  onPress={handleToggleWeaponAim}
                  disabled={
                    isGameplayInputLocked || weaponHud.isReloading || isSlotTransitioning
                  }
                  hitSlop={{ top: 10, bottom: 2, left: 6, right: 2 }}
                  accessibilityRole="button"
                  accessibilityLabel="Toggle Aim Down Sights"
                  accessibilityState={{
                    selected: weaponHud.isAiming,
                    disabled:
                      isGameplayInputLocked || weaponHud.isReloading || isSlotTransitioning,
                  }}
                  testID="gameplay-weapon-aim-btn"
                  style={({ pressed }) => [
                    styles.weaponActionButton,
                    weaponHud.isAiming ? styles.weaponActionButtonActive : null,
                    isGameplayInputLocked || weaponHud.isReloading || isSlotTransitioning
                      ? styles.weaponActionButtonDisabled
                      : null,
                    (pressed || activeTouchButtonId === 'weapon:aim') &&
                    !(
                      isGameplayInputLocked ||
                      weaponHud.isReloading ||
                      isSlotTransitioning
                    )
                      ? styles.weaponButtonPressed
                      : null,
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
                  pointerEvents={touchButtonPointerMode}
                  onLayout={handleWeaponReloadLayout}
                  onPress={handleReloadFlareGun}
                  disabled={isGameplayInputLocked || !weaponHud.canReload}
                  hitSlop={{ top: 10, bottom: 2, left: 2, right: 2 }}
                  accessibilityRole="button"
                  accessibilityLabel="Reload Flare Gun"
                  accessibilityState={{
                    disabled: isGameplayInputLocked || !weaponHud.canReload,
                    busy: weaponHud.isReloading,
                  }}
                  testID="gameplay-weapon-reload-btn"
                  style={({ pressed }) => [
                    styles.weaponActionButton,
                    styles.weaponReloadButton,
                    weaponHud.canReload || weaponHud.isReloading
                      ? styles.weaponReloadButtonReady
                      : styles.weaponActionButtonDisabled,
                    (pressed || activeTouchButtonId === 'weapon:reload') &&
                    !(isGameplayInputLocked || !weaponHud.canReload)
                      ? styles.weaponButtonPressed
                      : null,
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
                  pointerEvents={touchButtonPointerMode}
                  onLayout={handleWeaponFireLayout}
                  onPress={handleFireFlareGun}
                  disabled={
                    isGameplayInputLocked || weaponHud.isReloading || isSlotTransitioning
                  }
                  hitSlop={{ top: 10, bottom: 2, left: 2, right: 6 }}
                  accessibilityRole="button"
                  accessibilityLabel="Fire Flare Gun"
                  accessibilityState={{
                    disabled:
                      isGameplayInputLocked || weaponHud.isReloading || isSlotTransitioning,
                  }}
                  testID="gameplay-weapon-fire-btn"
                  style={({ pressed }) => [
                    styles.weaponActionButton,
                    weaponHud.canFire
                      ? styles.weaponFireButtonReady
                      : styles.weaponActionButtonDimmed,
                    isGameplayInputLocked || weaponHud.isReloading || isSlotTransitioning
                      ? styles.weaponActionButtonDisabled
                      : null,
                    (pressed || activeTouchButtonId === 'weapon:fire') &&
                    !(
                      isGameplayInputLocked ||
                      weaponHud.isReloading ||
                      isSlotTransitioning
                    )
                      ? styles.weaponButtonPressed
                      : null,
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
              pointerEvents={touchButtonPointerMode}
              onLayout={handleWeaponToggleLayout}
              onPress={handleToggleFlareGun}
              disabled={isGameplayInputLocked}
              hitSlop={{ top: 2, bottom: 10, left: 8, right: 8 }}
              accessibilityRole="button"
              accessibilityLabel={
                isFlareEquipped ? 'Holster Flare Gun' : 'Equip Flare Gun'
              }
              accessibilityState={{
                selected: isFlareEquipped,
                disabled: isGameplayInputLocked,
              }}
              testID="gameplay-weapon-toggle-btn"
              style={({ pressed }) => [
                styles.weaponEquipButton,
                isFlareEquipped ? styles.weaponEquipButtonActive : null,
                isGameplayInputLocked ? styles.weaponActionButtonDisabled : null,
                (pressed || activeTouchButtonId === 'weapon:toggle') &&
                !isGameplayInputLocked
                  ? styles.weaponButtonPressed
                  : null,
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

        <LiveAbilityHotbar
          ref={abilityHotbarRef}
          visible={isGameplayHudVisible}
          topOffset={abilityStripTopOffset}
          leftBound={abilityStripLeftBound}
          rightBound={abilityStripRightBound}
          maxWidth={abilityStripMaxWidth}
          compact={isAbilityStripCompact}
          showKeyHints={!isTouchHudVisible}
          inventory={sessionProgress?.inventory}
          activeEffects={sessionProgress?.activeEffects}
          controlsBlocked={isGameplayInputLocked}
          wayfinderEnabled={wayfinderEnabled}
          wayfinderHintsRemaining={wayfinderHintsRemaining}
          keyBindings={abilityKeyBindings}
          activeTouchButtonId={activeTouchButtonId}
          onSlotBoundsChange={handleAbilitySlotBoundsChange}
          onStripHeightChange={handleAbilityStripHeightChange}
          onActivateAbility={handleActivateAbility}
          onTriggerWayfinderHint={handleTriggerWayfinderHint}
        />
      </View>

      <TopRightVitalsHud
        ref={topRightVitalsRef}
        visible={isStaminaHudVisible}
        topInset={topInset}
        rightInset={rightInset}
        reducedMotion={renderConfig.reducedMotion}
        initialStamina={initialStaminaSnapshotRef.current}
        initialFlashlight={initialFlashlightSnapshotRef.current}
        onLayout={handleStaminaHudLayout}
      />

      <CollectiblesVitalsHud
        visible={isGameplayHudVisible}
        topOffset={vitalsTopOffset}
        currentLevel={
          sessionProgress?.currentLevel ??
          activeMazeSceneData?.metadata?.level ??
          initialLevel
        }
        health={sessionProgress?.health ?? 100}
        maxHealth={sessionProgress?.maxHealth ?? 100}
        keysCollected={sessionProgress?.keysCollected ?? 0}
        totalKeys={sessionProgress?.totalKeys ?? 0}
        isExitLocked={Boolean(sessionProgress?.isExitLocked)}
        objectivesEnabled={sessionProgress?.objectivesEnabled !== false}
        shardsCollected={sessionProgress?.shardsCollected ?? 0}
        totalShards={sessionProgress?.totalShards ?? 0}
        cumulativeScore={resolveAuthoritativeHudScore({ state: sessionProgress })}
        onBarLayout={handleVitalsBarLayout}
      />

      <DamageFeedbackOverlay
        pulseKey={isGameplayHudVisible ? damageFeedbackPulse.key : 0}
        intensity={damageFeedbackPulse.intensity}
        isLethal={damageFeedbackPulse.isLethal}
        reducedMotion={renderConfig.reducedMotion}
      />

      {isHidingConcealedHudVisible || isHidingLeakAlertVisible ? (
        <View
          pointerEvents="none"
          onLayout={handleHidingBannerLayout}
          style={[
            styles.hidingLeakAlertContainer,
            { top: hidingLeakTopOffset },
          ]}
          testID="gameplay-hiding-leak-alert"
        >
          {isHidingConcealedHudVisible ? (
            <View
              style={[
                styles.hidingCoverHudBadge,
                isHidingStatusWarning ? styles.hidingCoverHudBadgeWarning : null,
              ]}
              testID="gameplay-hiding-cover-hud"
            >
              <View style={styles.hidingCoverHudRow}>
                <Text style={styles.hidingCoverHudLabel}>
                  {specialCameraState?.hidingSpotLabel
                    ? `COVER · ${specialCameraState.hidingSpotLabel.toUpperCase()}`
                    : 'CONCEALED'}
                </Text>
                <Text
                  style={[
                    styles.hidingCoverHudTimer,
                    isHidingStatusWarning ? styles.hidingCoverHudTimerWarning : null,
                  ]}
                >
                  {`${hidingRemainingSec}s`}
                </Text>
              </View>
              <View style={styles.hidingCoverBarTrack}>
                <View
                  style={[
                    styles.hidingCoverBarFill,
                    isHidingStatusWarning ? styles.hidingCoverBarFillWarning : null,
                    { width: `${Math.max(4, Math.min(100, hidingExposurePct))}%` },
                  ]}
                />
              </View>
            </View>
          ) : null}

          {isHidingLeakAlertVisible ? (
            <View style={styles.hidingLeakAlertBadge}>
              <Text style={styles.hidingLeakAlertText}>{HIDING_LEAK_PROMPT}</Text>
            </View>
          ) : null}
        </View>
      ) : null}

      <ToastOverlay
        toasts={toasts}
        topOffset={toastTopOffset}
      />

      <AudioSubtitlesOverlay
        audioEngine={subtitleFeed}
        enabled={subtitlesEnabled}
        paused={isSubtitlesPaused}
        gameOver={isGameOver}
        won={hasWon}
        reducedMotion={renderConfig.reducedMotion}
        topOffset={subtitleTopOffset}
        rightOffset={rightInset}
        maxWidth={subtitleMaxWidth}
      />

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
            controlsEnabled={!isGameplayInputLocked && !isGameOver && !hasWon}
            wayfinderEnabled={wayfinderEnabled}
            visible={isMinimapVisible}
            maxAllowedHeight={availableMinimapHeight}
          />
        </View>
      ) : null}

      <LevelCompleteModal
        visible={Boolean(
          hasWon &&
            !isTransitioning &&
            !levelTransitionActive &&
            !isExternalOverlayOpen
        )}
        summary={sessionProgress?.lastLevelScoreSummary}
        currentLevel={sessionProgress?.currentLevel ?? initialLevel}
        cumulativeScore={sessionProgress?.cumulativeScore ?? 0}
        isSandbox={effectiveIsSandbox}
        isBusy={isPendingRestart}
        objectivesEnabled={sessionProgress?.objectivesEnabled !== false}
        onAdvanceLevel={handleAdvanceLevel}
        onReplayLevel={handleRestart}
        onRestartNewSeed={effectiveIsSandbox ? handleRestartNewSeed : null}
        onReturnToSandbox={
          effectiveIsSandbox && typeof onReturnToSandbox === 'function'
            ? handleReturnToSandbox
            : null
        }
        onMainMenu={handleExitToMenu}
      />

      <GameOverModal
        visible={Boolean(
          isGameOver &&
            !hasWon &&
            !isTransitioning &&
            !levelTransitionActive &&
            !isExternalOverlayOpen
        )}
        summary={gameOverSummary}
        currentLevel={sessionProgress?.currentLevel ?? initialLevel}
        isSandbox={effectiveIsSandbox}
        isBusy={isPendingRestart}
        onRestartSameSeed={handleRestart}
        onRestartNewSeed={handleRestartNewSeed}
        onReturnToSandbox={
          effectiveIsSandbox && typeof onReturnToSandbox === 'function'
            ? handleReturnToSandbox
            : null
        }
        onMainMenu={handleExitToMenu}
      />

      <ElevatorTransitionOverlay
        transitionState={levelTransition}
        reducedMotion={renderConfig.reducedMotion}
        transitionConfig={effectiveTransitionTimings}
      />

      {(() => {
        const activePauseSnapshot = isPauseScreenVisible ? pauseSnapshot : null;
        const pauseGameState = isPauseScreenVisible
          ? activePauseSnapshot?.gameState || sessionProgress
          : null;
        const pauseElapsedMs = activePauseSnapshot?.playtimeMs ?? 0;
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
            isSandbox={effectiveIsSandbox}
            onRestartNewSeed={effectiveIsSandbox ? handleRestartNewSeed : null}
            onReturnToSandbox={
              effectiveIsSandbox && typeof onReturnToSandbox === 'function'
                ? handleReturnToSandbox
                : null
            }
            onOpenAuthModal={onOpenAuthModal}
            inventory={pauseGameState?.inventory}
            activeEffects={pauseGameState?.activeEffects}
            keysCollected={pauseGameState?.keysCollected ?? 0}
            totalKeys={pauseGameState?.totalKeys ?? 0}
            shardsCollected={pauseGameState?.shardsCollected ?? 0}
            totalShards={pauseGameState?.totalShards ?? 0}
            flareAmmo={isPauseScreenVisible ? weaponHud.flareAmmo : 0}
            maxFlareAmmo={
              isPauseScreenVisible ? weaponHud.maxFlareAmmo : MAX_FLARE_AMMO
            }
            objectivesEnabled={pauseGameState?.objectivesEnabled ?? false}
            gameState={pauseGameState}
            elapsedMs={pauseElapsedMs}
            savedBaseline={savedBaseline}
            hasUnsavedProgress={unsavedProgress}
            getSaveSnapshot={getSaveSnapshot}
            restorationAdapters={restorationAdapters}
            onSaveCompleted={handleSaveCompleted}
            autosaveController={getAutosaveController?.() || null}
            onMarkManualSaveBaseline={markManualSaveBaseline}
            onMarkRestoredSaveBaseline={markRestoredSaveBaseline}
          />
        );
      })()}

      {effectiveIsSandbox ? (
        <SandboxDiagnosticsModal
          visible={Boolean(
            isDiagnosticsOpen &&
              !isTransitioning &&
              !levelTransitionActive &&
              !isExternalOverlayOpen &&
              !hasWon &&
              !isGameOver
          )}
          onClose={handleCloseDiagnostics}
          getDiagnosticsSource={handleGetDiagnosticsSource}
          maze={activeMazeSceneData?.maze || null}
          sandboxConfig={
            sessionProgress?.sandboxConfig ||
            sandboxConfig ||
            activeMazeSceneData?.maze?.sandboxConfig ||
            null
          }
          runId={runId}
          devBrightnessOverride={effectiveDevBrightnessOverride}
          isBusy={isPendingRestart}
          onRestartSameSeed={handleRestart}
          onRestartNewSeed={handleRestartNewSeed}
          onOpenSandboxConfig={
            typeof onReturnToSandbox === 'function'
              ? handleReturnToSandbox
              : null
          }
        />
      ) : null}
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
  crosshairOverlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    zIndex: 10,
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
    gap: 4,
  },
  hidingCoverHudBadge: {
    minWidth: 164,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: RADII.xs,
    backgroundColor: 'rgba(8, 22, 28, 0.86)',
    borderWidth: 1,
    borderColor: COLORS.infoBorder,
    gap: 4,
  },
  hidingCoverHudBadgeWarning: {
    backgroundColor: 'rgba(28, 12, 18, 0.9)',
    borderColor: COLORS.warningBorder,
  },
  hidingCoverHudRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  hidingCoverHudLabel: {
    fontFamily: FONT_FAMILIES.mono.bold,
    fontSize: 11,
    letterSpacing: 0.8,
    color: COLORS.infoText,
    includeFontPadding: false,
  },
  hidingCoverHudTimer: {
    fontFamily: FONT_FAMILIES.mono.bold,
    fontSize: 11.5,
    letterSpacing: 0.6,
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  hidingCoverHudTimerWarning: {
    color: COLORS.playerHover,
  },
  hidingCoverBarTrack: {
    width: '100%',
    height: 3,
    borderRadius: 1.5,
    backgroundColor: COLORS.hudTrackSubtleBg,
    overflow: 'hidden',
  },
  hidingCoverBarFill: {
    height: '100%',
    backgroundColor: COLORS.cyan,
  },
  hidingCoverBarFillWarning: {
    backgroundColor: COLORS.player,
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
    fontSize: 11.5,
    letterSpacing: 0.7,
    color: COLORS.playerHover,
    includeFontPadding: false,
  },
  hidingActionButton: {
    position: 'absolute',
    zIndex: 21,
    minWidth: 74,
    maxWidth: 112,
    minHeight: 40,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: RADII.xs,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
    borderWidth: 1.5,
  },
  hidingActionButtonEnter: {
    backgroundColor: COLORS.hudInfoBg,
    borderColor: COLORS.cyan,
  },
  hidingActionButtonExit: {
    backgroundColor: 'rgba(32, 20, 10, 0.88)',
    borderColor: COLORS.player,
  },
  hidingActionButtonPressed: {
    backgroundColor: 'rgba(26, 35, 50, 0.95)',
  },
  hidingActionLabel: {
    fontFamily: FONT_FAMILIES.mono.bold,
    fontSize: 12,
    letterSpacing: 1.1,
    color: COLORS.infoText,
    includeFontPadding: false,
  },
  hidingActionLabelExit: {
    color: COLORS.playerGlow,
  },
  hidingActionSubLabel: {
    fontFamily: FONT_FAMILIES.mono.semiBold,
    fontSize: 10,
    letterSpacing: 0.7,
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  hazardActionButton: {
    position: 'absolute',
    zIndex: 21,
    minWidth: 78,
    maxWidth: 118,
    minHeight: 40,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: RADII.xs,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
    borderWidth: 1.5,
  },
  hazardActionButtonPrimary: {
    backgroundColor: 'rgba(10, 32, 34, 0.88)',
    borderColor: COLORS.success,
  },
  hazardActionButtonSecondary: {
    backgroundColor: COLORS.hudWarningBg,
    borderColor: COLORS.player,
  },
  hazardActionButtonInvalid: {
    backgroundColor: 'rgba(42, 12, 14, 0.90)',
    borderColor: COLORS.dangerRed,
  },
  hazardActionButtonPressed: {
    backgroundColor: 'rgba(26, 35, 50, 0.95)',
  },
  hazardActionLabel: {
    fontFamily: FONT_FAMILIES.mono.bold,
    fontSize: 12,
    letterSpacing: 1.0,
    color: COLORS.exitSoft,
    includeFontPadding: false,
  },
  hazardActionLabelInvalid: {
    color: COLORS.dangerSoft,
  },
  hazardActionSubLabel: {
    fontFamily: FONT_FAMILIES.mono.semiBold,
    fontSize: 10,
    letterSpacing: 0.7,
    color: COLORS.textSecondary,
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
    borderColor: COLORS.playerHover,
  },
  torchButtonCritical: {
    borderColor: COLORS.dangerLight,
  },
  torchButtonPressed: {
    backgroundColor: COLORS.hudButtonPressedBg,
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
    backgroundColor: COLORS.playerHover,
  },
  torchButtonLens: {
    width: 4,
    height: 7,
    borderTopRightRadius: 2,
    borderBottomRightRadius: 2,
    backgroundColor: COLORS.textSecondary,
  },
  torchButtonLensActive: {
    backgroundColor: COLORS.playerSoft,
  },
  torchButtonLabel: {
    fontFamily: FONT_FAMILIES.mono.semiBold,
    fontSize: 10,
    letterSpacing: 0.6,
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  torchButtonLabelActive: {
    color: COLORS.playerGlow,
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
    backgroundColor: COLORS.playerSubtleBgStrong,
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
    fontSize: 11,
    letterSpacing: 0.8,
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
    backgroundColor: COLORS.hudButtonBg,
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
    fontSize: 11,
    letterSpacing: 0.9,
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
    backgroundColor: COLORS.hudButtonBg,
    borderWidth: 1,
    borderColor: COLORS.borderActive,
  },
  cameraModeOption: {
    minWidth: 36,
    minHeight: 28,
    paddingHorizontal: 7,
    borderRadius: RADII.xs,
    borderWidth: 1,
    borderColor: 'transparent',
    alignItems: 'center',
    justifyContent: 'center',
  },
  cameraModeOptionActive: {
    backgroundColor: COLORS.playerSubtleBgStrong,
    borderColor: COLORS.playerBorder,
  },
  cameraModeOptionPressed: {
    backgroundColor: 'rgba(26, 35, 50, 0.92)',
  },
  cameraModeOptionText: {
    fontFamily: FONT_FAMILIES.mono.semiBold,
    fontSize: 11,
    letterSpacing: 0.7,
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
    backgroundColor: COLORS.hudDangerBg,
    borderWidth: 1,
    borderColor: COLORS.warningBorder,
  },
  weaponFeedbackText: {
    fontFamily: FONT_FAMILIES.mono.bold,
    fontSize: 10.5,
    letterSpacing: 0.8,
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
    minHeight: 32,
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
    backgroundColor: COLORS.playerGlowSoft,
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
    backgroundColor: COLORS.hudButtonPressedBg,
  },
  weaponActionLabel: {
    fontFamily: FONT_FAMILIES.mono.semiBold,
    fontSize: 11,
    letterSpacing: 0.7,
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
    backgroundColor: COLORS.playerGlowMedium,
    borderColor: COLORS.player,
  },
  weaponEquipName: {
    fontFamily: FONT_FAMILIES.mono.semiBold,
    fontSize: 11,
    letterSpacing: 0.8,
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  weaponAmmoBadge: {
    paddingHorizontal: 4,
    paddingVertical: 1.5,
    borderRadius: RADII.xs,
    backgroundColor: COLORS.hudTrackBg,
  },
  weaponAmmoBadgeEmpty: {
    backgroundColor: 'rgba(244, 63, 94, 0.2)',
  },
  weaponAmmoText: {
    fontFamily: FONT_FAMILIES.mono.bold,
    fontSize: 11,
    letterSpacing: 0.5,
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  weaponAmmoTextEmpty: {
    color: COLORS.dangerHover,
  },
  sandboxHudCluster: {
    position: 'absolute',
    zIndex: 20,
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 5,
    maxWidth: 420,
  },
  sandboxModeBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    minHeight: 28,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: RADII.xs,
    backgroundColor: 'rgba(12, 22, 34, 0.86)',
    borderWidth: 1,
    borderColor: COLORS.playerBorder,
  },
  sandboxBadgeDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: COLORS.primaryAmber,
  },
  sandboxBadgeText: {
    fontFamily: FONT_FAMILIES.mono.bold,
    fontSize: 11,
    letterSpacing: 0.8,
    color: COLORS.warningText,
    includeFontPadding: false,
  },
  sandboxHudButton: {
    minHeight: 28,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: RADII.xs,
    backgroundColor: 'rgba(12, 18, 28, 0.86)',
    borderWidth: 1,
    borderColor: COLORS.infoBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sandboxHudButtonPressed: {
    backgroundColor: 'rgba(26, 39, 58, 0.96)',
  },
  sandboxHudButtonText: {
    fontFamily: FONT_FAMILIES.mono.bold,
    fontSize: 11,
    letterSpacing: 0.65,
    color: COLORS.infoText,
    includeFontPadding: false,
  },
  sandboxBrightnessButtonActive: {
    backgroundColor: 'rgba(245, 158, 11, 0.24)',
    borderColor: COLORS.primaryAmber,
  },
  sandboxBrightnessTextActive: {
    color: COLORS.playerGlow,
  },
});
