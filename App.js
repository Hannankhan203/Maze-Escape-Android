import React, { useCallback, useEffect, useRef, useState } from 'react';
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
import {
  ModalPortalHost,
  ModalPortalProvider,
} from './src/components/common/ModalPortal';
import AuthModal from './src/components/auth/AuthModal';
import SaveLoadView from './src/components/saves/SaveLoadView';
import SettingsView from './src/components/settings/SettingsView';
import AboutView from './src/components/game/AboutView';
import HowToPlayView from './src/components/game/HowToPlayView';
import StartTransitionOverlay from './src/components/game/StartTransitionOverlay';
import StartScreen from './src/screens/StartScreen';
import { COLORS } from './src/theme/tokens';

SplashScreen.preventAutoHideAsync().catch(() => {});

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
 * AccountStatusBar actions, and Save/Load auth prompts), mounts ModalPortalHost
 * for flicker-free in-tree overlays, coordinates Prompt 5's audio fade-out via
 * AudioEngineProvider, and handles Settings, Load Game, How to Play, and
 * About / Credits sub-pages.
 */
function StartLaunchCoordinator({
  reducedMotion = false,
  onGameLaunchComplete = null,
}) {
  const { hasActiveSession, isLoading: isAuthLoading } = useAuth();
  const settingsContext = useSettingsOptional();
  const autosaveContext = useAutosaveOptional();
  const { fadeOutForGameTransition } = useAudioEngine();

  const [isTransitioning, setIsTransitioning] = useState(false);
  const [systemReducedMotion, setSystemReducedMotion] = useState(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [isLoadGameOpen, setIsLoadGameOpen] = useState(false);
  const [isHowToPlayOpen, setIsHowToPlayOpen] = useState(false);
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
  const onGameLaunchCompleteRef = useRef(onGameLaunchComplete);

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
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      isTransitioningRef.current = false;
      pendingStartLaunchRef.current = false;
    };
  }, []);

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
    (authLaunchPayload = null) => {
      if (isTransitioningRef.current) {
        return;
      }

      const isAuthorizedSession = Boolean(
        hasActiveSessionRef.current || authLaunchPayload?.user
      );
      if (!isAuthorizedSession) {
        return;
      }

      pendingStartLaunchRef.current = false;
      setIsPendingStartLaunch(false);
      setIsSettingsOpen(false);
      setIsLoadGameOpen(false);
      setIsHowToPlayOpen(false);
      setIsAboutOpen(false);
      setAuthModalState({
        open: false,
        initialMode: 'sign_in',
        isLaunchGate: false,
      });

      transitionSessionIdRef.current += 1;
      isTransitioningRef.current = true;
      setIsTransitioning(true);

      fadeOutForGameTransition({
        reducedMotion: effectiveReducedMotion,
      }).catch(() => {});
    },
    [effectiveReducedMotion, fadeOutForGameTransition]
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
    handleStartGameLaunch();
  }, [isAuthLoading, hasActiveSession, handleStartGameLaunch]);

  const handleRequestStartGame = useCallback(() => {
    if (isTransitioningRef.current) {
      return;
    }

    if (!isAuthLoadingRef.current && hasActiveSessionRef.current) {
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

  const handleOpenSettings = useCallback(() => {
    if (isTransitioningRef.current) return;
    pendingStartLaunchRef.current = false;
    setIsPendingStartLaunch(false);
    setIsLoadGameOpen(false);
    setIsHowToPlayOpen(false);
    setIsAboutOpen(false);
    setAuthModalState((prev) =>
      prev.open ? { open: false, initialMode: 'sign_in', isLaunchGate: false } : prev
    );
    setIsSettingsOpen(true);
  }, []);

  const handleCloseSettings = useCallback(() => {
    setIsSettingsOpen(false);
  }, []);

  const handleOpenLoadGame = useCallback(() => {
    if (isTransitioningRef.current) return;
    pendingStartLaunchRef.current = false;
    setIsPendingStartLaunch(false);
    setIsSettingsOpen(false);
    setIsHowToPlayOpen(false);
    setIsAboutOpen(false);
    setAuthModalState((prev) =>
      prev.open ? { open: false, initialMode: 'sign_in', isLaunchGate: false } : prev
    );
    setIsLoadGameOpen(true);
  }, []);

  const handleCloseLoadGame = useCallback(() => {
    setIsLoadGameOpen(false);
  }, []);

  const handleOpenHowToPlay = useCallback(() => {
    if (isTransitioningRef.current) return;
    pendingStartLaunchRef.current = false;
    setIsPendingStartLaunch(false);
    setIsSettingsOpen(false);
    setIsLoadGameOpen(false);
    setIsAboutOpen(false);
    setAuthModalState((prev) =>
      prev.open ? { open: false, initialMode: 'sign_in', isLaunchGate: false } : prev
    );
    setIsHowToPlayOpen(true);
  }, []);

  const handleCloseHowToPlay = useCallback(() => {
    setIsHowToPlayOpen(false);
  }, []);

  const handleOpenAbout = useCallback(() => {
    if (isTransitioningRef.current) return;
    pendingStartLaunchRef.current = false;
    setIsPendingStartLaunch(false);
    setIsSettingsOpen(false);
    setIsLoadGameOpen(false);
    setIsHowToPlayOpen(false);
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
      handleStartGameLaunch(authPayload);
    },
    [handleStartGameLaunch]
  );

  const handleTransitionComplete = useCallback((transitionResult = {}) => {
    const activeSessionId = transitionSessionIdRef.current;
    if (
      activeSessionId === 0 ||
      completedSessionIdRef.current === activeSessionId
    ) {
      return;
    }

    completedSessionIdRef.current = activeSessionId;
    isTransitioningRef.current = false;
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
  }, []);

  const effectiveAuthModalOpen = Boolean(
    !isTransitioning &&
      (authModalState.open ||
        (isPendingStartLaunch && !isAuthLoading && !hasActiveSession))
  );

  return (
    <View style={styles.root} collapsable={false}>
      <StatusBar style="light" translucent backgroundColor="transparent" />
      <StartScreen
        onStartGame={handleRequestStartGame}
        onLoadGame={handleOpenLoadGame}
        onOpenSettings={handleOpenSettings}
        onOpenHowToPlay={handleOpenHowToPlay}
        onOpenAbout={handleOpenAbout}
        onOpenAuthModal={handleOpenAuthModal}
        isAuthModalOpen={effectiveAuthModalOpen}
        isCheckingSession={Boolean(isAuthLoading && isPendingStartLaunch)}
        isLaunching={isTransitioning}
      />
      <SettingsView
        visible={isSettingsOpen && !isTransitioning}
        onClose={handleCloseSettings}
      />
      <SaveLoadView
        visible={isLoadGameOpen && !isTransitioning}
        mode="load"
        onClose={handleCloseLoadGame}
        onOpenAuthModal={handleOpenAuthModal}
        onMarkManualSaveBaseline={autosaveContext?.markManualSaveBaseline}
        onMarkRestoredSaveBaseline={autosaveContext?.markRestoredSaveBaseline}
      />
      <HowToPlayView
        visible={isHowToPlayOpen && !isTransitioning}
        onClose={handleCloseHowToPlay}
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
        isReady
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
