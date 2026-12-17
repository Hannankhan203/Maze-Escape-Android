import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, Platform, StyleSheet, View } from 'react-native';
import { useFonts } from 'expo-font';
import * as ScreenOrientation from 'expo-screen-orientation';
import * as SplashScreen from 'expo-splash-screen';
import * as SystemUI from 'expo-system-ui';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import {
  SpaceGrotesk_500Medium,
  SpaceGrotesk_600SemiBold,
  SpaceGrotesk_700Bold,
} from '@expo-google-fonts/space-grotesk';
import {
  Inter_400Regular,
  Inter_400Regular_Italic,
  Inter_500Medium,
  Inter_600SemiBold,
  Inter_700Bold,
} from '@expo-google-fonts/inter';
import {
  JetBrainsMono_400Regular,
  JetBrainsMono_600SemiBold,
  JetBrainsMono_700Bold,
} from '@expo-google-fonts/jetbrains-mono';
import { AuthProvider } from './src/context/AuthContext';
import { useAuth } from './src/context/useAuth';
import {
  SettingsProvider,
  useSettingsOptional,
} from './src/context/SettingsContext';
import { firebaseAuthAdapter } from './src/services/firebaseAuthAdapter';
import { AudioEngineProvider } from './src/game/audio/AudioEngineContext';
import { useAudioEngine } from './src/game/audio/useAudioEngine';
import {
  AutosaveProvider,
  useAutosaveOptional,
} from './src/game/engine/AutosaveContext';
import { createAndroidRestorationAdapters } from './src/game/engine/androidCloudSaveAdapters';
import { isDeveloperUnlockedSession } from './src/game/sandbox/sandboxAccess';
import {
  createDefaultSandboxConfig,
  loadSandboxConfigAsync,
  normalizeSandboxConfig,
  resetPersistedSandboxConfigAsync,
  saveSandboxConfigAsync,
  validateSandboxConfig,
} from './src/game/sandbox/sandboxConfig';
import {
  isSandboxSession,
  resolveSandboxGenerationContext,
} from './src/game/sandbox/sandboxSession';
import {
  ModalPortalHost,
  ModalPortalProvider,
} from './src/components/common/ModalPortal';
import AuthModal from './src/components/auth/AuthModal';
import SaveLoadView from './src/components/saves/SaveLoadView';
import SettingsView from './src/components/settings/SettingsView';
import AboutView from './src/components/game/AboutView';
import EnemyCodexView from './src/components/game/EnemyCodexView';
import HowToPlayView from './src/components/game/HowToPlayView';
import StartTransitionOverlay from './src/components/game/StartTransitionOverlay';
import DeveloperSandboxView from './src/screens/DeveloperSandboxView';
import GameplayScreen from './src/screens/GameplayScreen';
import StartScreen from './src/screens/StartScreen';
import { COLORS } from './src/theme/tokens';

SplashScreen.preventAutoHideAsync().catch(() => {});

const START_OVERLAY_ENTRY_COVER_MS = 180;

const FONT_ASSETS = {
  SpaceGrotesk_500Medium,
  SpaceGrotesk_600SemiBold,
  SpaceGrotesk_700Bold,
  Inter_400Regular,
  Inter_400Regular_Italic,
  Inter_500Medium,
  Inter_600SemiBold,
  Inter_700Bold,
  JetBrainsMono_400Regular,
  JetBrainsMono_600SemiBold,
  JetBrainsMono_700Bold,
};

/**
 * Root-level launch & authentication coordinator for THE ABYSS.
 *
 * Owns the authoritative AuthModal instance (serving Start Screen Launch Gate,
 * AccountStatusBar actions, Pause Menu, and Save/Load auth prompts), mounts
 * ModalPortalHost for flicker-free in-tree overlays, coordinates Prompt 5's
 * audio fade-out via AudioEngineProvider, mounts the native 3D GameplayScreen
 * during launch descent, and handles Settings, Save/Load, How to Play, and
 * About / Credits sub-pages.
 */
function StartLaunchCoordinator({
  reducedMotion = false,
  onGameLaunchComplete = null,
  initialSandboxSession = null,
  onReturnToSandboxConfig = null,
  onSandboxLifecycleReady = null,
}) {
  const { hasActiveSession, isLoading: isAuthLoading } = useAuth();
  const settingsContext = useSettingsOptional();
  const autosaveContext = useAutosaveOptional();
  const { fadeOutForGameTransition } = useAudioEngine();

  const [isTransitioning, setIsTransitioning] = useState(false);
  const [isGameplayMounted, setIsGameplayMounted] = useState(false);
  const [gameplayLaunchId, setGameplayLaunchId] = useState(0);
  const [restoredSavePayload, setRestoredSavePayload] = useState(null);
  const [sandboxConfig, setSandboxConfig] = useState(null);
  const [sandboxLaunchSession, setSandboxLaunchSession] = useState(() =>
    isSandboxSession(initialSandboxSession) ? initialSandboxSession : null
  );
  const [isStartScreenMounted, setIsStartScreenMounted] = useState(true);
  const [isViewportReady, setIsViewportReady] = useState(false);
  const [hasViewportError, setHasViewportError] = useState(false);
  const [systemReducedMotion, setSystemReducedMotion] = useState(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [settingsInitialTab, setSettingsInitialTab] = useState('audio');
  const [isSandboxConfigOpen, setIsSandboxConfigOpen] = useState(false);
  const [isDeveloperUnlocked, setIsDeveloperUnlocked] = useState(() =>
    isDeveloperUnlockedSession()
  );
  const [sandboxLaunchError, setSandboxLaunchError] = useState(null);
  const [saveLoadState, setSaveLoadState] = useState({
    open: false,
    mode: 'load',
  });
  const [isHowToPlayOpen, setIsHowToPlayOpen] = useState(false);
  const [isEnemyCodexOpen, setIsEnemyCodexOpen] = useState(false);
  const [isAboutOpen, setIsAboutOpen] = useState(false);
  const [isPendingStartLaunch, setIsPendingStartLaunch] = useState(false);
  const [authModalState, setAuthModalState] = useState({
    open: false,
    initialMode: 'sign_in',
    isLaunchGate: false,
  });

  const isMountedRef = useRef(true);
  const isTransitioningRef = useRef(false);
  const hasActiveSessionRef = useRef(hasActiveSession);
  const isAuthLoadingRef = useRef(isAuthLoading);
  const pendingStartLaunchRef = useRef(false);
  const transitionSessionIdRef = useRef(0);
  const completedSessionIdRef = useRef(0);
  const startScreenHideTimerRef = useRef(null);
  const onGameLaunchCompleteRef = useRef(onGameLaunchComplete);
  const onReturnToSandboxConfigRef = useRef(onReturnToSandboxConfig);
  const sandboxConfigRef = useRef(sandboxConfig);
  const hasLoadedSandboxConfigRef = useRef(false);
  const sandboxPersistSeqRef = useRef(0);

  const clearStartScreenHideTimer = useCallback(() => {
    if (startScreenHideTimerRef.current !== null) {
      clearTimeout(startScreenHideTimerRef.current);
      startScreenHideTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    hasActiveSessionRef.current = hasActiveSession;
  }, [hasActiveSession]);

  useEffect(() => {
    isAuthLoadingRef.current = isAuthLoading;
  }, [isAuthLoading]);

  useEffect(() => {
    onGameLaunchCompleteRef.current = onGameLaunchComplete;
  }, [onGameLaunchComplete]);

  useEffect(() => {
    onReturnToSandboxConfigRef.current = onReturnToSandboxConfig;
  }, [onReturnToSandboxConfig]);

  useEffect(() => {
    sandboxConfigRef.current = sandboxConfig;
  }, [sandboxConfig]);

  useEffect(() => {
    let active = true;
    loadSandboxConfigAsync()
      .then((loadedConfig) => {
        hasLoadedSandboxConfigRef.current = true;
        if (!active || sandboxPersistSeqRef.current !== 0) {
          return;
        }
        sandboxConfigRef.current = loadedConfig;
        setSandboxConfig((prev) => prev || loadedConfig);
      })
      .catch(() => {
        hasLoadedSandboxConfigRef.current = true;
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      isTransitioningRef.current = false;
      pendingStartLaunchRef.current = false;
      clearStartScreenHideTimer();
    };
  }, [clearStartScreenHideTimer]);

  useEffect(() => {
    let active = true;
    AccessibilityInfo.isReduceMotionEnabled()
      .then((enabled) => {
        if (active) {
          setSystemReducedMotion(Boolean(enabled));
        }
      })
      .catch(() => {});

    const subscription = AccessibilityInfo.addEventListener(
      'reduceMotionChanged',
      (enabled) => {
        if (active) {
          setSystemReducedMotion(Boolean(enabled));
        }
      }
    );

    return () => {
      active = false;
      if (subscription && typeof subscription.remove === 'function') {
        subscription.remove();
      }
    };
  }, []);

  const userReducedMotion = Boolean(settingsContext?.gameplay?.reducedMotion);
  const effectiveReducedMotion = Boolean(
    reducedMotion || systemReducedMotion || userReducedMotion
  );

  const handleStartGameLaunch = useCallback(
    (authLaunchPayload = null, launchOptions = {}) => {
      if (isTransitioningRef.current) {
        return;
      }

      const bypassAuthGate = Boolean(launchOptions?.bypassAuthGate);
      const isAuthorizedSession = Boolean(
        bypassAuthGate || hasActiveSessionRef.current || authLaunchPayload?.user
      );
      if (!isAuthorizedSession) {
        return;
      }

      clearStartScreenHideTimer();
      pendingStartLaunchRef.current = false;
      setIsPendingStartLaunch(false);
      setIsSettingsOpen(false);
      setIsSandboxConfigOpen(false);
      setSandboxLaunchError(null);
      setSaveLoadState({ open: false, mode: 'load' });
      setIsHowToPlayOpen(false);
      setIsEnemyCodexOpen(false);
      setIsAboutOpen(false);
      setAuthModalState({
        open: false,
        initialMode: 'sign_in',
        isLaunchGate: false,
      });

      transitionSessionIdRef.current += 1;
      isTransitioningRef.current = true;
      setIsViewportReady(false);
      setHasViewportError(false);
      setGameplayLaunchId((prev) => prev + 1);
      setIsGameplayMounted(true);
      setIsTransitioning(true);

      // In reducedMotion, StartTransitionOverlay is immediately opaque on frame 0;
      // otherwise wait until its 160ms entry reveal covers StartScreen cleanly.
      if (effectiveReducedMotion) {
        setIsStartScreenMounted(false);
      } else {
        startScreenHideTimerRef.current = setTimeout(() => {
          startScreenHideTimerRef.current = null;
          if (isMountedRef.current) {
            setIsStartScreenMounted(false);
          }
        }, START_OVERLAY_ENTRY_COVER_MS);
      }

      fadeOutForGameTransition({
        reducedMotion: effectiveReducedMotion,
      }).catch(() => {});
    },
    [clearStartScreenHideTimer, effectiveReducedMotion, fadeOutForGameTransition]
  );

  const handleSandboxConfigUpdate = useCallback((nextConfig) => {
    const normalizedNext = normalizeSandboxConfig(nextConfig).config;
    const seq = ++sandboxPersistSeqRef.current;
    sandboxConfigRef.current = normalizedNext;
    setSandboxConfig(normalizedNext);
    setSandboxLaunchSession((prev) =>
      prev?.isSandbox ? { ...prev, sandboxConfig: normalizedNext } : prev
    );
    saveSandboxConfigAsync(normalizedNext)
      .then((result) => {
        if (
          !isMountedRef.current ||
          seq !== sandboxPersistSeqRef.current ||
          !result?.config
        ) {
          return;
        }
        sandboxConfigRef.current = result.config;
        setSandboxConfig(result.config);
        setSandboxLaunchSession((prev) =>
          prev?.isSandbox ? { ...prev, sandboxConfig: result.config } : prev
        );
      })
      .catch(() => {});
  }, []);

  const handleResetSandboxConfig = useCallback(() => {
    const seq = ++sandboxPersistSeqRef.current;
    const defaults = createDefaultSandboxConfig();
    sandboxConfigRef.current = defaults;
    setSandboxConfig(defaults);
    return resetPersistedSandboxConfigAsync()
      .then((result) => {
        const nextDefaults = result?.config || defaults;
        if (!isMountedRef.current || seq !== sandboxPersistSeqRef.current) {
          return nextDefaults;
        }
        sandboxConfigRef.current = nextDefaults;
        setSandboxConfig(nextDefaults);
        return nextDefaults;
      })
      .catch(() => defaults);
  }, []);

  const handleStartSandboxSession = useCallback(
    (overrideConfig = null, options = {}) => {
      if (isTransitioningRef.current) {
        return null;
      }

      const hasOverride =
        overrideConfig !== null && overrideConfig !== undefined;
      const targetConfig = hasOverride
        ? overrideConfig
        : sandboxConfigRef.current;
      const validation = validateSandboxConfig(targetConfig);
      if (!validation.valid) {
        setSandboxLaunchError(
          validation.errors[0] ||
            'Invalid Sandbox configuration. Review errors before launching.'
        );
        return null;
      }

      const canSafelyPersist = Boolean(
        hasOverride ||
          sandboxConfigRef.current !== null ||
          hasLoadedSandboxConfigRef.current
      );
      const context = resolveSandboxGenerationContext(validation.config, options);
      const nextSession = {
        isSandbox: true,
        sandboxConfig: context.sandboxConfig,
        level: context.level,
        baseSeed: context.baseSeed,
        seed: context.seed,
      };

      setSandboxLaunchError(null);
      autosaveContext?.markSessionBoundary?.({ resetCheckpointHistory: true });
      setRestoredSavePayload(null);
      sandboxConfigRef.current = context.sandboxConfig;
      setSandboxConfig(context.sandboxConfig);
      setSandboxLaunchSession(nextSession);

      if (options?.persist !== false && canSafelyPersist) {
        const seq = ++sandboxPersistSeqRef.current;
        saveSandboxConfigAsync(context.sandboxConfig)
          .then((result) => {
            if (
              !isMountedRef.current ||
              seq !== sandboxPersistSeqRef.current ||
              !result?.config
            ) {
              return;
            }
            sandboxConfigRef.current = result.config;
            setSandboxConfig(result.config);
          })
          .catch(() => {});
      }

      handleStartGameLaunch(null, { bypassAuthGate: true });
      return nextSession;
    },
    [autosaveContext, handleStartGameLaunch]
  );

  const handleClearSandboxLaunchSession = useCallback(() => {
    setSandboxLaunchSession(null);
  }, []);

  const handleApplyStartScreenRestoredSave = useCallback(
    (restoredData) => {
      if (
        !restoredData?.gameState?.maze ||
        isSandboxSession(restoredData.gameState)
      ) {
        return null;
      }
      setSandboxLaunchSession(null);
      setRestoredSavePayload(restoredData);
      setSaveLoadState({ open: false, mode: 'load' });
      handleStartGameLaunch();
      return restoredData;
    },
    [handleStartGameLaunch]
  );

  const startScreenRestorationAdapters = useMemo(
    () =>
      createAndroidRestorationAdapters({
        onApplyRestoredSave: handleApplyStartScreenRestoredSave,
      }),
    [handleApplyStartScreenRestoredSave]
  );

  // If Start Game was pressed while persisted auth state was still restoring,
  // automatically complete launch once an active session resolves.
  useEffect(() => {
    if (
      isAuthLoading ||
      !hasActiveSession ||
      !pendingStartLaunchRef.current ||
      isTransitioningRef.current
    ) {
      return;
    }
    setSandboxLaunchSession(null);
    setRestoredSavePayload(null);
    handleStartGameLaunch();
  }, [isAuthLoading, hasActiveSession, handleStartGameLaunch]);

  const handleRequestStartGame = useCallback(() => {
    if (isTransitioningRef.current) {
      return;
    }

    setSandboxLaunchSession(null);

    if (!isAuthLoadingRef.current && hasActiveSessionRef.current) {
      setRestoredSavePayload(null);
      handleStartGameLaunch();
      return;
    }

    if (isAuthLoadingRef.current) {
      pendingStartLaunchRef.current = true;
      setIsPendingStartLaunch(true);
      setAuthModalState((prev) =>
        prev.open ? { open: false, initialMode: 'sign_in', isLaunchGate: false } : prev
      );
      return;
    }

    pendingStartLaunchRef.current = true;
    setIsPendingStartLaunch(true);
    setAuthModalState({
      open: true,
      initialMode: 'sign_in',
      isLaunchGate: true,
    });
  }, [handleStartGameLaunch]);

  const handleDeveloperUnlocked = useCallback(() => {
    setIsDeveloperUnlocked(true);
  }, []);

  const handleOpenDeveloperSandbox = useCallback(() => {
    if (isTransitioningRef.current) return;
    pendingStartLaunchRef.current = false;
    setIsPendingStartLaunch(false);
    setIsSettingsOpen(false);
    setSaveLoadState({ open: false, mode: 'load' });
    setIsHowToPlayOpen(false);
    setIsEnemyCodexOpen(false);
    setIsAboutOpen(false);
    setAuthModalState((prev) =>
      prev.open ? { open: false, initialMode: 'sign_in', isLaunchGate: false } : prev
    );
    setSandboxLaunchError(null);
    setIsSandboxConfigOpen(true);
  }, []);

  const handleCloseDeveloperSandbox = useCallback(() => {
    setSandboxLaunchError(null);
    setIsSandboxConfigOpen(false);
  }, []);

  const handleOpenSettings = useCallback((requestedTab = 'audio') => {
    if (isTransitioningRef.current) return;
    const resolvedTab =
      typeof requestedTab === 'string' && requestedTab.trim()
        ? requestedTab.trim()
        : 'audio';
    pendingStartLaunchRef.current = false;
    setIsPendingStartLaunch(false);
    setSaveLoadState({ open: false, mode: 'load' });
    setIsHowToPlayOpen(false);
    setIsEnemyCodexOpen(false);
    setIsAboutOpen(false);
    setAuthModalState((prev) =>
      prev.open ? { open: false, initialMode: 'sign_in', isLaunchGate: false } : prev
    );
    setSettingsInitialTab(resolvedTab);
    setIsSettingsOpen(true);
  }, []);

  const handleCloseSettings = useCallback(() => {
    setIsSettingsOpen(false);
  }, []);

  const handleOpenSaveLoad = useCallback((mode = 'load') => {
    if (isTransitioningRef.current) return;
    pendingStartLaunchRef.current = false;
    setIsPendingStartLaunch(false);
    setIsSettingsOpen(false);
    setIsSandboxConfigOpen(false);
    setIsHowToPlayOpen(false);
    setIsEnemyCodexOpen(false);
    setIsAboutOpen(false);
    setAuthModalState((prev) =>
      prev.open ? { open: false, initialMode: 'sign_in', isLaunchGate: false } : prev
    );
    setSaveLoadState({
      open: true,
      mode: mode === 'save' ? 'save' : 'load',
    });
  }, []);

  const handleOpenLoadGame = useCallback(() => {
    handleOpenSaveLoad('load');
  }, [handleOpenSaveLoad]);

  const handleCloseLoadGame = useCallback(() => {
    setSaveLoadState((prev) => (prev.open ? { ...prev, open: false } : prev));
  }, []);

  const handleOpenHowToPlay = useCallback(() => {
    if (isTransitioningRef.current) return;
    pendingStartLaunchRef.current = false;
    setIsPendingStartLaunch(false);
    setIsSettingsOpen(false);
    setIsSandboxConfigOpen(false);
    setSaveLoadState({ open: false, mode: 'load' });
    setIsEnemyCodexOpen(false);
    setIsAboutOpen(false);
    setAuthModalState((prev) =>
      prev.open ? { open: false, initialMode: 'sign_in', isLaunchGate: false } : prev
    );
    setIsHowToPlayOpen(true);
  }, []);

  const handleCloseHowToPlay = useCallback(() => {
    setIsHowToPlayOpen(false);
  }, []);

  const handleOpenEnemyCodex = useCallback(() => {
    if (isTransitioningRef.current) return;
    pendingStartLaunchRef.current = false;
    setIsPendingStartLaunch(false);
    setIsSettingsOpen(false);
    setIsSandboxConfigOpen(false);
    setSaveLoadState({ open: false, mode: 'load' });
    setIsHowToPlayOpen(false);
    setIsAboutOpen(false);
    setAuthModalState((prev) =>
      prev.open ? { open: false, initialMode: 'sign_in', isLaunchGate: false } : prev
    );
    setIsEnemyCodexOpen(true);
  }, []);

  const handleCloseEnemyCodex = useCallback(() => {
    setIsEnemyCodexOpen(false);
  }, []);

  const handleOpenAbout = useCallback(() => {
    if (isTransitioningRef.current) return;
    pendingStartLaunchRef.current = false;
    setIsPendingStartLaunch(false);
    setIsSettingsOpen(false);
    setIsSandboxConfigOpen(false);
    setSaveLoadState({ open: false, mode: 'load' });
    setIsHowToPlayOpen(false);
    setIsEnemyCodexOpen(false);
    setAuthModalState((prev) =>
      prev.open ? { open: false, initialMode: 'sign_in', isLaunchGate: false } : prev
    );
    setIsAboutOpen(true);
  }, []);

  const handleCloseAbout = useCallback(() => {
    setIsAboutOpen(false);
  }, []);

  const handleOpenAuthModal = useCallback((initialMode = 'sign_in') => {
    if (isTransitioningRef.current) return;
    pendingStartLaunchRef.current = false;
    setIsPendingStartLaunch(false);
    setAuthModalState({
      open: true,
      initialMode,
      isLaunchGate: false,
    });
  }, []);

  const handleCloseAuthModal = useCallback(() => {
    pendingStartLaunchRef.current = false;
    setIsPendingStartLaunch(false);
    setAuthModalState({
      open: false,
      initialMode: 'sign_in',
      isLaunchGate: false,
    });
  }, []);

  const handleLaunchGateAuthSuccess = useCallback(
    (authPayload) => {
      if (
        !isMountedRef.current ||
        !pendingStartLaunchRef.current ||
        isTransitioningRef.current
      ) {
        return;
      }
      setSandboxLaunchSession(null);
      setRestoredSavePayload(null);
      handleStartGameLaunch(authPayload);
    },
    [handleStartGameLaunch]
  );

  const handleViewportReady = useCallback(() => {
    if (!isMountedRef.current) return;
    setIsViewportReady(true);
    setHasViewportError(false);
  }, []);

  const handleViewportError = useCallback(() => {
    if (!isMountedRef.current) return;
    setHasViewportError(true);
  }, []);

  const resetMountedGameplaySession = useCallback(
    ({ nextReturnView = 'menu' } = {}) => {
      clearStartScreenHideTimer();
      transitionSessionIdRef.current += 1;
      completedSessionIdRef.current = transitionSessionIdRef.current;
      pendingStartLaunchRef.current = false;
      setIsPendingStartLaunch(false);
      isTransitioningRef.current = false;
      setIsTransitioning(false);
      setIsSettingsOpen(false);
      setSandboxLaunchError(null);
      setSaveLoadState({ open: false, mode: 'load' });
      setIsHowToPlayOpen(false);
      setIsEnemyCodexOpen(false);
      setIsAboutOpen(false);
      setAuthModalState({
        open: false,
        initialMode: 'sign_in',
        isLaunchGate: false,
      });
      autosaveContext?.markSessionBoundary?.({ resetCheckpointHistory: true });
      setIsGameplayMounted(false);
      setSandboxLaunchSession(null);
      setRestoredSavePayload(null);
      setIsViewportReady(false);
      setHasViewportError(false);
      setIsStartScreenMounted(true);
      setIsDeveloperUnlocked(isDeveloperUnlockedSession());
      setIsSandboxConfigOpen(nextReturnView === 'sandbox');

      if (
        nextReturnView === 'sandbox' &&
        typeof onReturnToSandboxConfigRef.current === 'function'
      ) {
        onReturnToSandboxConfigRef.current({
          sandboxConfig: sandboxConfigRef.current,
        });
      }
    },
    [autosaveContext, clearStartScreenHideTimer]
  );

  const handleExitToMainMenu = useCallback(() => {
    resetMountedGameplaySession({ nextReturnView: 'menu' });
  }, [resetMountedGameplaySession]);

  const handleReturnToSandboxConfig = useCallback(() => {
    resetMountedGameplaySession({ nextReturnView: 'sandbox' });
  }, [resetMountedGameplaySession]);

  useEffect(() => {
    if (typeof onSandboxLifecycleReady === 'function') {
      onSandboxLifecycleReady({
        sandboxConfig,
        sandboxLaunchSession,
        startSandboxSession: handleStartSandboxSession,
        updateSandboxConfig: handleSandboxConfigUpdate,
        resetSandboxConfig: handleResetSandboxConfig,
        returnToSandboxConfig: handleReturnToSandboxConfig,
        exitToMainMenu: handleExitToMainMenu,
      });
    }
  }, [
    handleExitToMainMenu,
    handleResetSandboxConfig,
    handleReturnToSandboxConfig,
    handleSandboxConfigUpdate,
    handleStartSandboxSession,
    onSandboxLifecycleReady,
    sandboxConfig,
    sandboxLaunchSession,
  ]);

  const handleTransitionComplete = useCallback((transitionResult = {}) => {
    const activeSessionId = transitionSessionIdRef.current;
    if (
      activeSessionId === 0 ||
      completedSessionIdRef.current === activeSessionId
    ) {
      return;
    }

    clearStartScreenHideTimer();
    completedSessionIdRef.current = activeSessionId;
    isTransitioningRef.current = false;
    setIsStartScreenMounted(false);
    setIsTransitioning(false);

    if (typeof onGameLaunchCompleteRef.current === 'function') {
      onGameLaunchCompleteRef.current({
        sessionId: activeSessionId,
        reducedMotion: Boolean(transitionResult.reducedMotion),
        timedOut: Boolean(transitionResult.timedOut),
        finalPhaseIndex: transitionResult.finalPhaseIndex ?? 3,
        completedAtMs: Date.now(),
      });
    }
  }, [clearStartScreenHideTimer]);

  const effectiveAuthModalOpen = Boolean(
    !isTransitioning &&
      (authModalState.open ||
        (isPendingStartLaunch && !isAuthLoading && !hasActiveSession))
  );

  const isExternalGameplayOverlayOpen = Boolean(
    isSettingsOpen ||
      saveLoadState.open ||
      isHowToPlayOpen ||
      isEnemyCodexOpen ||
      isAboutOpen
  );

  return (
    <View style={styles.root} collapsable={false}>
      <StatusBar style="light" translucent backgroundColor="transparent" />
      {isGameplayMounted ? (
        <GameplayScreen
          key={gameplayLaunchId}
          reducedMotion={effectiveReducedMotion}
          isTransitioning={isTransitioning}
          isExternalOverlayOpen={isExternalGameplayOverlayOpen}
          initialLevel={sandboxLaunchSession?.isSandbox ? sandboxLaunchSession.level : 1}
          initialSeed={
            sandboxLaunchSession?.isSandbox ? sandboxLaunchSession.seed : undefined
          }
          initialBaseSeed={
            sandboxLaunchSession?.isSandbox
              ? sandboxLaunchSession.baseSeed
              : undefined
          }
          restoredSavePayload={
            sandboxLaunchSession?.isSandbox ? null : restoredSavePayload
          }
          isSandbox={Boolean(sandboxLaunchSession?.isSandbox)}
          sandboxConfig={
            sandboxLaunchSession?.isSandbox
              ? sandboxLaunchSession.sandboxConfig
              : null
          }
          onSandboxConfigUpdate={handleSandboxConfigUpdate}
          onExitSandboxMode={handleClearSandboxLaunchSession}
          onReturnToSandbox={
            sandboxLaunchSession?.isSandbox ? handleReturnToSandboxConfig : null
          }
          onViewportReady={handleViewportReady}
          onViewportError={handleViewportError}
          onExitToMenu={handleExitToMainMenu}
          onOpenAuthModal={handleOpenAuthModal}
        />
      ) : null}
      {isStartScreenMounted ? (
        <View
          style={isGameplayMounted ? StyleSheet.absoluteFill : styles.root}
          collapsable={false}
        >
          <StartScreen
            onStartGame={handleRequestStartGame}
            onLoadGame={handleOpenLoadGame}
            onOpenSettings={handleOpenSettings}
            onOpenHowToPlay={handleOpenHowToPlay}
            onOpenEnemyCodex={handleOpenEnemyCodex}
            onOpenAbout={handleOpenAbout}
            onOpenDeveloperSandbox={handleOpenDeveloperSandbox}
            isDeveloperUnlocked={isDeveloperUnlocked}
            onDeveloperUnlocked={handleDeveloperUnlocked}
            onOpenAuthModal={handleOpenAuthModal}
            isAuthModalOpen={effectiveAuthModalOpen}
            isCheckingSession={Boolean(isAuthLoading && isPendingStartLaunch)}
            isLaunching={isTransitioning}
          />
        </View>
      ) : null}
      {isSandboxConfigOpen ? (
        <DeveloperSandboxView
          visible={!isSettingsOpen && !isTransitioning}
          sandboxConfig={sandboxConfig}
          isLoadingConfig={sandboxConfig === null}
          isLaunching={isTransitioning}
          launchError={sandboxLaunchError}
          onChangeConfig={handleSandboxConfigUpdate}
          onResetConfig={handleResetSandboxConfig}
          onStartSandbox={handleStartSandboxSession}
          onBackToMenu={handleCloseDeveloperSandbox}
          onOpenSettings={handleOpenSettings}
        />
      ) : null}
      <SettingsView
        visible={isSettingsOpen && !isTransitioning}
        initialTab={settingsInitialTab}
        onClose={handleCloseSettings}
      />
      <SaveLoadView
        visible={saveLoadState.open && !isTransitioning}
        mode={saveLoadState.mode}
        onClose={handleCloseLoadGame}
        onOpenAuthModal={handleOpenAuthModal}
        restorationAdapters={startScreenRestorationAdapters}
        onMarkManualSaveBaseline={autosaveContext?.markManualSaveBaseline}
        onMarkRestoredSaveBaseline={autosaveContext?.markRestoredSaveBaseline}
      />
      <HowToPlayView
        visible={isHowToPlayOpen && !isTransitioning}
        onClose={handleCloseHowToPlay}
      />
      <EnemyCodexView
        visible={isEnemyCodexOpen && !isTransitioning}
        onClose={handleCloseEnemyCodex}
      />
      <AboutView
        visible={isAboutOpen && !isTransitioning}
        onClose={handleCloseAbout}
      />
      <AuthModal
        isOpen={effectiveAuthModalOpen}
        initialMode={authModalState.initialMode}
        isLaunchGate={authModalState.isLaunchGate || isPendingStartLaunch}
        onClose={handleCloseAuthModal}
        onAuthSuccess={
          authModalState.isLaunchGate || isPendingStartLaunch
            ? handleLaunchGateAuthSuccess
            : undefined
        }
      />
      <ModalPortalHost />
      <StartTransitionOverlay
        visible={isTransitioning}
        isReady={isViewportReady || hasViewportError}
        reducedMotion={effectiveReducedMotion}
        onTransitionComplete={handleTransitionComplete}
      />
    </View>
  );
}

export default function App({
  reducedMotion = false,
  onGameLaunchComplete = null,
} = {}) {
  const [fontsLoaded, fontError] = useFonts(FONT_ASSETS);

  useEffect(() => {
    SystemUI.setBackgroundColorAsync(COLORS.bgDeep).catch(() => {});

    if (Platform.OS !== 'web') {
      ScreenOrientation.lockAsync(
        ScreenOrientation.OrientationLock.LANDSCAPE
      ).catch(() => {});
    }
  }, []);

  useEffect(() => {
    if (fontsLoaded || fontError) {
      SplashScreen.hideAsync().catch(() => {});
    }
  }, [fontsLoaded, fontError]);

  if (!fontsLoaded && !fontError) {
    return (
      <View style={styles.loadingShell}>
        <StatusBar style="light" translucent backgroundColor="transparent" />
      </View>
    );
  }

  return (
    <SafeAreaProvider>
      <AuthProvider authAdapter={firebaseAuthAdapter}>
        <SettingsProvider>
          <AutosaveProvider>
            <AudioEngineProvider>
              <ModalPortalProvider>
                <StartLaunchCoordinator
                  reducedMotion={reducedMotion}
                  onGameLaunchComplete={onGameLaunchComplete}
                />
              </ModalPortalProvider>
            </AudioEngineProvider>
          </AutosaveProvider>
        </SettingsProvider>
      </AuthProvider>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  loadingShell: {
    flex: 1,
    backgroundColor: COLORS.bgDeep,
  },
  root: {
    flex: 1,
    position: 'relative',
    backgroundColor: COLORS.bgDeep,
  },
});
