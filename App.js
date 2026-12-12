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
import { AudioEngineProvider } from './src/game/audio/AudioEngineContext';
import { useAudioEngine } from './src/game/audio/useAudioEngine';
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
 * Root-level launch coordinator for THE ABYSS start-screen phase.
 *
 * Owns the active descent transition state, coordinates Prompt 5's audio fade-out
 * via AudioEngineProvider, honors OS/explicit reduced-motion settings, enforces
 * single-fire transition completion, and leaves the app in a stable state when no
 * gameplay destination is connected yet.
 */
function StartLaunchCoordinator({
  reducedMotion = false,
  onGameLaunchComplete = null,
}) {
  const { hasActiveSession } = useAuth();
  const { fadeOutForGameTransition } = useAudioEngine();

  const [isTransitioning, setIsTransitioning] = useState(false);
  const [systemReducedMotion, setSystemReducedMotion] = useState(false);

  const isTransitioningRef = useRef(false);
  const hasActiveSessionRef = useRef(hasActiveSession);
  const transitionSessionIdRef = useRef(0);
  const completedSessionIdRef = useRef(0);
  const onGameLaunchCompleteRef = useRef(onGameLaunchComplete);

  useEffect(() => {
    hasActiveSessionRef.current = hasActiveSession;
  }, [hasActiveSession]);

  useEffect(() => {
    onGameLaunchCompleteRef.current = onGameLaunchComplete;
  }, [onGameLaunchComplete]);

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

  useEffect(() => {
    return () => {
      isTransitioningRef.current = false;
    };
  }, []);

  const effectiveReducedMotion = Boolean(reducedMotion || systemReducedMotion);

  const handleStartGameLaunch = useCallback(
    (authLaunchPayload = null) => {
      if (isTransitioningRef.current) {
        return;
      }

      // Defensive guard preserving Prompt 4's authentication launch gate
      const isAuthorizedSession = Boolean(
        hasActiveSessionRef.current || authLaunchPayload?.user
      );
      if (!isAuthorizedSession) {
        return;
      }

      transitionSessionIdRef.current += 1;
      isTransitioningRef.current = true;
      setIsTransitioning(true);

      // Coordinate start-screen ambience fade-out through Prompt 5's audio engine.
      // Audio failure never blocks the transition from completing cleanly.
      fadeOutForGameTransition({
        reducedMotion: effectiveReducedMotion,
      }).catch(() => {});
    },
    [effectiveReducedMotion, fadeOutForGameTransition]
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

  return (
    <View style={styles.root}>
      <StatusBar style="light" translucent backgroundColor="transparent" />
      <StartScreen
        onStartGame={handleStartGameLaunch}
        isLaunching={isTransitioning}
      />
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
      <AuthProvider>
        <AudioEngineProvider>
          <StartLaunchCoordinator
            reducedMotion={reducedMotion}
            onGameLaunchComplete={onGameLaunchComplete}
          />
        </AudioEngineProvider>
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
    backgroundColor: COLORS.bgDeep,
  },
});
