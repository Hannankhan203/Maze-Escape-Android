import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  BackHandler,
  Easing,
  Image,
  Platform,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  COLORS,
  FONT_FAMILIES,
  FONT_WEIGHTS,
  LAYOUT,
  RADII,
  SHADOWS,
  SPACING,
  TIMING,
  TYPOGRAPHY,
  getStartScreenBackgroundAsset,
} from '../../theme/tokens';

const START_SCREEN_BACKGROUND = getStartScreenBackgroundAsset();

export const DESCENT_TRANSITION_PHASES = Object.freeze([
  Object.freeze({
    level: 'SURFACE LEVEL',
    title: 'DESCENDING INTO THE FACILITY...',
  }),
  Object.freeze({
    level: 'LEVEL -1',
    title: 'MAINTENANCE CORRIDORS',
  }),
  Object.freeze({
    level: 'LEVEL -2',
    title: 'SUB-VAULT ACCESS',
  }),
  Object.freeze({
    level: 'LEVEL -3',
    title: 'ABANDONED SECTOR',
  }),
]);

const TRANSITION_HINT_COPY = 'Initializing subterranean environment...';

const BG_SCRIM_COLORS = [COLORS.transitionScrimTop, COLORS.transitionScrimBottom];
const BG_SCRIM_START = { x: 0.5, y: 0 };
const BG_SCRIM_END = { x: 0.5, y: 1 };

const SHAFT_GRADIENT_COLORS = [
  'rgba(56, 189, 248, 0)',
  COLORS.transitionShaftGlow,
  'rgba(56, 189, 248, 0)',
];
const SHAFT_GRADIENT_START = { x: 0.5, y: 0 };
const SHAFT_GRADIENT_END = { x: 0.5, y: 1 };

const CRT_TINT_COLORS = [
  COLORS.transitionCrtRed,
  COLORS.transitionCrtGreen,
  COLORS.transitionCrtBlue,
];
const CRT_TINT_START = { x: 0, y: 0.5 };
const CRT_TINT_END = { x: 1, y: 0.5 };

const BG_FADE_EASING = Easing.bezier(0.4, 0, 0.2, 1);

/**
 * Lightweight static horizontal scanline overlay translating the original
 * CRT monitor treatment (.lv-start-transition__crt-overlay) natively with
 * zero per-frame JS work.
 */
const ScanlineOverlay = React.memo(function ScanlineOverlay({ height }) {
  const lineCount = useMemo(() => {
    const safeHeight = Math.max(240, Math.ceil(height || 400));
    return Math.min(180, Math.ceil(safeHeight / 4));
  }, [height]);

  const lines = useMemo(() => {
    const items = [];
    for (let i = 0; i < lineCount; i += 1) {
      items.push(i);
    }
    return items;
  }, [lineCount]);

  return (
    <View pointerEvents="none" style={styles.crtOverlay}>
      <LinearGradient
        colors={CRT_TINT_COLORS}
        start={CRT_TINT_START}
        end={CRT_TINT_END}
        style={StyleSheet.absoluteFill}
      />
      <View style={styles.scanlineTrack}>
        {lines.map((idx) => (
          <View key={idx} style={styles.scanlineBand} />
        ))}
      </View>
    </View>
  );
});

function resolveMinDurationMs(minDurationMs, reducedMotion) {
  if (
    minDurationMs !== null &&
    minDurationMs !== undefined &&
    Number.isFinite(Number(minDurationMs)) &&
    Number(minDurationMs) >= 0
  ) {
    return Number(minDurationMs);
  }
  return reducedMotion
    ? TIMING.reducedMotionStartOverlayMinMs
    : TIMING.startOverlayMinMs;
}

/**
 * Full-screen native Android Start Game descent transition overlay for THE ABYSS.
 *
 * Faithfully translates the original web elevator descent sequence:
 *  - Full-bleed dark subterranean backdrop (#030508) with fading start-screen photo
 *  - Four sequential depth/arrival phases (SURFACE LEVEL -> LEVEL -1 -> LEVEL -2 -> LEVEL -3)
 *  - Vertical cyan shaft glow, pulsing cyan light bar, subtle CRT scanlines, and cabin micro-vibration
 *  - Deterministic phase timing, normal/reduced-motion durations, and 10-second safety watchdog
 *  - Single guaranteed completion callback (`onTransitionComplete` / `onComplete`)
 */
function StartTransitionOverlay({
  visible = false,
  isOpen,
  isReady = true,
  isMazeReady,
  reducedMotion = false,
  minDurationMs = null,
  onTransitionComplete,
  onComplete,
}) {
  const resolvedOpen = isOpen !== undefined ? Boolean(isOpen) : Boolean(visible);
  const resolvedReady = isMazeReady !== undefined ? Boolean(isMazeReady) : Boolean(isReady);

  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();

  const [phaseIndex, setPhaseIndex] = useState(0);

  // Native-driver Animated values (all opacity/transform for GPU smoothness)
  const overlayOpacity = useRef(new Animated.Value(0)).current;
  const bgOpacity = useRef(new Animated.Value(1)).current;
  const flickerOpacity = useRef(new Animated.Value(0.95)).current;
  const lightBarOpacity = useRef(new Animated.Value(0.4)).current;
  const lightBarScaleX = useRef(new Animated.Value(0.5)).current;
  const cabinTranslateX = useRef(new Animated.Value(0)).current;
  const cabinTranslateY = useRef(new Animated.Value(0)).current;
  const phaseOpacity = useRef(new Animated.Value(1)).current;

  const isReadyRef = useRef(resolvedReady);
  const isMountedRef = useRef(true);
  const completionStartedRef = useRef(false);
  const completionEmittedRef = useRef(false);
  const sessionIdRef = useRef(0);
  const onTransitionCompleteRef = useRef(onTransitionComplete);
  const onCompleteRef = useRef(onComplete);

  useEffect(() => {
    isReadyRef.current = resolvedReady;
  }, [resolvedReady]);

  useEffect(() => {
    onTransitionCompleteRef.current = onTransitionComplete;
  }, [onTransitionComplete]);

  useEffect(() => {
    onCompleteRef.current = onComplete;
  }, [onComplete]);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  // Prevent accidental Android hardware back dismissal during active descent
  useEffect(() => {
    if (!resolvedOpen || Platform.OS !== 'android') {
      return undefined;
    }
    const subscription = BackHandler.addEventListener(
      'hardwareBackPress',
      () => true
    );
    return () => {
      subscription.remove();
    };
  }, [resolvedOpen]);

  // Subtle fade-in pulse when advancing through the 4 phases (disabled in reducedMotion)
  useEffect(() => {
    if (!resolvedOpen || reducedMotion || phaseIndex === 0) {
      phaseOpacity.setValue(1);
      return undefined;
    }

    phaseOpacity.setValue(0.45);
    const anim = Animated.timing(phaseOpacity, {
      toValue: 1,
      duration: 220,
      easing: Easing.out(Easing.quad),
      useNativeDriver: true,
    });
    anim.start();

    return () => {
      anim.stop();
    };
  }, [phaseIndex, resolvedOpen, reducedMotion, phaseOpacity]);

  // Main deterministic descent timeline, animations, and 10-second safety watchdog
  useEffect(() => {
    if (!resolvedOpen) {
      completionStartedRef.current = false;
      completionEmittedRef.current = false;
      setPhaseIndex(0);
      overlayOpacity.setValue(0);
      bgOpacity.setValue(1);
      flickerOpacity.setValue(0.95);
      lightBarOpacity.setValue(0.9);
      lightBarScaleX.setValue(0.75);
      cabinTranslateX.setValue(0);
      cabinTranslateY.setValue(0);
      phaseOpacity.setValue(1);
      return undefined;
    }

    const activeSessionId = sessionIdRef.current + 1;
    sessionIdRef.current = activeSessionId;
    completionStartedRef.current = false;
    completionEmittedRef.current = false;
    setPhaseIndex(0);

    const resolvedMinMs = resolveMinDurationMs(minDurationMs, reducedMotion);
    const phaseIntervalMs = reducedMotion
      ? TIMING.reducedMotionPhaseIntervalMs
      : TIMING.transitionPhaseIntervalMs;
    const bgFadeMs = reducedMotion
      ? TIMING.reducedMotionTransitionBgFadeMs
      : TIMING.transitionBgFadeMs;
    const exitFadeMs = reducedMotion
      ? TIMING.reducedMotionOverlayExitFadeMs
      : TIMING.transitionOverlayExitFadeMs;
    const safetyWatchdogMs = Math.max(
      resolvedMinMs + 1500,
      TIMING.startOverlaySafetyTimeoutMs
    );

    const activeAnimations = [];
    const phaseTimers = [];
    let minTimerId = null;
    let readyCheckIntervalId = null;
    let safetyTimerId = null;
    let exitFallbackTimerId = null;
    let isMinElapsed = resolvedMinMs === 0;

    const stopAllVisualAnimations = () => {
      for (let i = 0; i < activeAnimations.length; i += 1) {
        try {
          activeAnimations[i].stop();
        } catch {
          // Ignore already-stopped animations
        }
      }
      activeAnimations.length = 0;
    };

    const clearAllTimers = () => {
      for (let i = 0; i < phaseTimers.length; i += 1) {
        clearTimeout(phaseTimers[i]);
      }
      phaseTimers.length = 0;
      if (minTimerId !== null) {
        clearTimeout(minTimerId);
        minTimerId = null;
      }
      if (readyCheckIntervalId !== null) {
        clearInterval(readyCheckIntervalId);
        readyCheckIntervalId = null;
      }
      if (safetyTimerId !== null) {
        clearTimeout(safetyTimerId);
        safetyTimerId = null;
      }
      if (exitFallbackTimerId !== null) {
        clearTimeout(exitFallbackTimerId);
        exitFallbackTimerId = null;
      }
    };

    const emitCompletionOnce = (timedOut) => {
      if (
        completionEmittedRef.current ||
        !isMountedRef.current ||
        sessionIdRef.current !== activeSessionId
      ) {
        return;
      }
      completionEmittedRef.current = true;
      clearAllTimers();
      stopAllVisualAnimations();

      const payload = {
        timedOut: Boolean(timedOut),
        reducedMotion: Boolean(reducedMotion),
        finalPhaseIndex: DESCENT_TRANSITION_PHASES.length - 1,
      };

      if (typeof onTransitionCompleteRef.current === 'function') {
        onTransitionCompleteRef.current(payload);
      }
      if (typeof onCompleteRef.current === 'function') {
        onCompleteRef.current(payload);
      }
    };

    const beginExitAndComplete = (timedOut = false) => {
      if (
        completionStartedRef.current ||
        !isMountedRef.current ||
        sessionIdRef.current !== activeSessionId
      ) {
        return;
      }
      completionStartedRef.current = true;
      clearAllTimers();

      // Ensure final phase is shown before fading out
      setPhaseIndex(DESCENT_TRANSITION_PHASES.length - 1);

      // Stop looping ambient effects cleanly before exit dissolve
      stopAllVisualAnimations();

      const exitAnim = Animated.timing(overlayOpacity, {
        toValue: 0,
        duration: exitFadeMs,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      });
      activeAnimations.push(exitAnim);

      // Fallback timer guarantees completion even if native animation callback is interrupted
      exitFallbackTimerId = setTimeout(() => {
        emitCompletionOnce(timedOut);
      }, exitFadeMs + 80);

      exitAnim.start(() => {
        emitCompletionOnce(timedOut);
      });
    };

    // 1. Entry overlay reveal (fast crisp reveal over StartScreen)
    overlayOpacity.setValue(reducedMotion ? 1 : 0);
    if (!reducedMotion) {
      const enterAnim = Animated.timing(overlayOpacity, {
        toValue: 1,
        duration: 160,
        easing: Easing.out(Easing.quad),
        useNativeDriver: true,
      });
      activeAnimations.push(enterAnim);
      enterAnim.start();
    }

    // 2. Background photo fade-out (lvBgFadeOut: 1.0 -> 0.25 at 75% -> 0.0 at 100% over 2200ms)
    bgOpacity.setValue(1);
    const bgFadeAnim = reducedMotion
      ? Animated.timing(bgOpacity, {
          toValue: 0,
          duration: bgFadeMs,
          easing: Easing.linear,
          useNativeDriver: true,
        })
      : Animated.sequence([
          Animated.timing(bgOpacity, {
            toValue: 0.25,
            duration: Math.round(bgFadeMs * 0.75),
            easing: BG_FADE_EASING,
            useNativeDriver: true,
          }),
          Animated.timing(bgOpacity, {
            toValue: 0,
            duration: Math.round(bgFadeMs * 0.25),
            easing: BG_FADE_EASING,
            useNativeDriver: true,
          }),
        ]);
    activeAnimations.push(bgFadeAnim);
    bgFadeAnim.start();

    // 3. Restrained native animations while active (skipped cleanly in reducedMotion)
    if (reducedMotion) {
      flickerOpacity.setValue(0.85);
      lightBarOpacity.setValue(0.9);
      lightBarScaleX.setValue(0.75);
      cabinTranslateX.setValue(0);
      cabinTranslateY.setValue(0);
    } else {
      // Cyan light bar pulse (lvLightBarPulse: 1000ms alternate, 40px <-> 80px via scaleX)
      lightBarOpacity.setValue(0.4);
      lightBarScaleX.setValue(0.5);
      const pulseAnim = Animated.loop(
        Animated.sequence([
          Animated.parallel([
            Animated.timing(lightBarOpacity, {
              toValue: 1,
              duration: TIMING.lightBarPulseMs,
              easing: Easing.inOut(Easing.ease),
              useNativeDriver: true,
            }),
            Animated.timing(lightBarScaleX, {
              toValue: 1,
              duration: TIMING.lightBarPulseMs,
              easing: Easing.inOut(Easing.ease),
              useNativeDriver: true,
            }),
          ]),
          Animated.parallel([
            Animated.timing(lightBarOpacity, {
              toValue: 0.4,
              duration: TIMING.lightBarPulseMs,
              easing: Easing.inOut(Easing.ease),
              useNativeDriver: true,
            }),
            Animated.timing(lightBarScaleX, {
              toValue: 0.5,
              duration: TIMING.lightBarPulseMs,
              easing: Easing.inOut(Easing.ease),
              useNativeDriver: true,
            }),
          ]),
        ])
      );
      activeAnimations.push(pulseAnim);
      pulseAnim.start();

      // Subtle elevator cabin vibration (lvCabinVibe: 300ms cycle, +/-1px Y, +/-0.5px X)
      const quarterVibeMs = Math.max(40, Math.round(TIMING.cabinVibrationMs / 4));
      const vibeAnim = Animated.loop(
        Animated.sequence([
          Animated.parallel([
            Animated.timing(cabinTranslateY, {
              toValue: 1,
              duration: quarterVibeMs,
              easing: Easing.inOut(Easing.ease),
              useNativeDriver: true,
            }),
            Animated.timing(cabinTranslateX, {
              toValue: -0.5,
              duration: quarterVibeMs,
              easing: Easing.inOut(Easing.ease),
              useNativeDriver: true,
            }),
          ]),
          Animated.parallel([
            Animated.timing(cabinTranslateY, {
              toValue: -1,
              duration: quarterVibeMs,
              easing: Easing.inOut(Easing.ease),
              useNativeDriver: true,
            }),
            Animated.timing(cabinTranslateX, {
              toValue: 0.5,
              duration: quarterVibeMs,
              easing: Easing.inOut(Easing.ease),
              useNativeDriver: true,
            }),
          ]),
          Animated.parallel([
            Animated.timing(cabinTranslateY, {
              toValue: 0.5,
              duration: quarterVibeMs,
              easing: Easing.inOut(Easing.ease),
              useNativeDriver: true,
            }),
            Animated.timing(cabinTranslateX, {
              toValue: -0.25,
              duration: quarterVibeMs,
              easing: Easing.inOut(Easing.ease),
              useNativeDriver: true,
            }),
          ]),
          Animated.parallel([
            Animated.timing(cabinTranslateY, {
              toValue: 0,
              duration: quarterVibeMs,
              easing: Easing.inOut(Easing.ease),
              useNativeDriver: true,
            }),
            Animated.timing(cabinTranslateX, {
              toValue: 0,
              duration: quarterVibeMs,
              easing: Easing.inOut(Easing.ease),
              useNativeDriver: true,
            }),
          ]),
        ])
      );
      activeAnimations.push(vibeAnim);
      vibeAnim.start();

      // Subtle CRT flicker pulse (lvFlickerAnim: 4000ms cycle)
      flickerOpacity.setValue(0.95);
      const flickerAnim = Animated.loop(
        Animated.sequence([
          Animated.timing(flickerOpacity, {
            toValue: 0.85,
            duration: Math.round(TIMING.flickerCycleMs * 0.32),
            useNativeDriver: true,
          }),
          Animated.timing(flickerOpacity, {
            toValue: 0.4,
            duration: Math.round(TIMING.flickerCycleMs * 0.01),
            useNativeDriver: true,
          }),
          Animated.timing(flickerOpacity, {
            toValue: 0.9,
            duration: Math.round(TIMING.flickerCycleMs * 0.01),
            useNativeDriver: true,
          }),
          Animated.timing(flickerOpacity, {
            toValue: 0.95,
            duration: Math.round(TIMING.flickerCycleMs * 0.34),
            useNativeDriver: true,
          }),
          Animated.timing(flickerOpacity, {
            toValue: 0.3,
            duration: Math.round(TIMING.flickerCycleMs * 0.01),
            useNativeDriver: true,
          }),
          Animated.timing(flickerOpacity, {
            toValue: 1,
            duration: Math.round(TIMING.flickerCycleMs * 0.01),
            useNativeDriver: true,
          }),
          Animated.timing(flickerOpacity, {
            toValue: 0.95,
            duration: Math.round(TIMING.flickerCycleMs * 0.3),
            useNativeDriver: true,
          }),
        ])
      );
      activeAnimations.push(flickerAnim);
      flickerAnim.start();
    }

    // 4. Deterministic four-phase schedule (Phase 0 -> 1 -> 2 -> 3)
    for (let idx = 1; idx < DESCENT_TRANSITION_PHASES.length; idx += 1) {
      const timer = setTimeout(() => {
        if (!isMountedRef.current || sessionIdRef.current !== activeSessionId) {
          return;
        }
        setPhaseIndex(idx);
      }, phaseIntervalMs * idx);
      phaseTimers.push(timer);
    }

    // 5. Minimum sequence duration gate + readiness check + 10-second watchdog
    if (isMinElapsed && isReadyRef.current) {
      beginExitAndComplete(false);
    } else {
      minTimerId = setTimeout(() => {
        minTimerId = null;
        isMinElapsed = true;
        if (isReadyRef.current) {
          beginExitAndComplete(false);
        }
      }, resolvedMinMs);

      const pollMs = Math.min(100, Math.max(20, Math.floor(resolvedMinMs / 4) || 20));
      readyCheckIntervalId = setInterval(() => {
        if (isMinElapsed && isReadyRef.current) {
          beginExitAndComplete(false);
        }
      }, pollMs);

      safetyTimerId = setTimeout(() => {
        safetyTimerId = null;
        beginExitAndComplete(true);
      }, safetyWatchdogMs);
    }

    return () => {
      clearAllTimers();
      stopAllVisualAnimations();
    };
  }, [
    resolvedOpen,
    reducedMotion,
    minDurationMs,
    overlayOpacity,
    bgOpacity,
    flickerOpacity,
    lightBarOpacity,
    lightBarScaleX,
    cabinTranslateX,
    cabinTranslateY,
    phaseOpacity,
  ]);

  const layoutMetrics = useMemo(() => {
    const safeTop = insets?.top || 0;
    const safeBottom = insets?.bottom || 0;
    const safeLeft = insets?.left || 0;
    const safeRight = insets?.right || 0;
    const usableHeight = Math.max(200, height - safeTop - safeBottom);
    const usableWidth = Math.max(260, width - safeLeft - safeRight - SPACING[8]);
    const isShortLandscape = usableHeight < 420;

    const titleSize = isShortLandscape
      ? TYPOGRAPHY.sizes.transitionTitleMin
      : Math.round(
          Math.min(
            TYPOGRAPHY.sizes.transitionTitleMax,
            Math.max(TYPOGRAPHY.sizes.transitionTitleMin, width * 0.032)
          )
        );
    const levelSize = isShortLandscape ? 17 : TYPOGRAPHY.sizes.transitionLevel;

    return {
      contentPaddingTop: Math.max(safeTop, isShortLandscape ? SPACING[3] : SPACING[6]),
      contentPaddingBottom: Math.max(
        safeBottom,
        isShortLandscape ? SPACING[3] : SPACING[6]
      ),
      contentPaddingLeft: Math.max(safeLeft, SPACING[4]),
      contentPaddingRight: Math.max(safeRight, SPACING[4]),
      cabinMaxWidth: Math.min(LAYOUT.transitionCabinMaxWidth, usableWidth),
      cabinPaddingVertical: isShortLandscape ? SPACING[5] : SPACING[8],
      cabinPaddingHorizontal: isShortLandscape ? SPACING[5] : SPACING[8],
      cabinGap: isShortLandscape ? SPACING[3] : SPACING[4],
      shaftHeight: isShortLandscape ? 120 : 200,
      shaftTop: isShortLandscape ? -60 : -100,
      levelFontSize: levelSize,
      levelLetterSpacing: Number(
        (levelSize * TYPOGRAPHY.letterSpacing.transitionLevelEm).toFixed(2)
      ),
      titleFontSize: titleSize,
      titleLineHeight: Math.round(titleSize * TYPOGRAPHY.lineHeights.snug),
      titleLetterSpacing: Number(
        (titleSize * TYPOGRAPHY.letterSpacing.transitionTitleEm).toFixed(2)
      ),
      hintFontSize: isShortLandscape ? TYPOGRAPHY.sizes.xs : TYPOGRAPHY.sizes.sm,
    };
  }, [width, height, insets.top, insets.bottom, insets.left, insets.right]);

  if (!resolvedOpen) {
    return null;
  }

  const currentPhase =
    DESCENT_TRANSITION_PHASES[phaseIndex] || DESCENT_TRANSITION_PHASES[0];

  return (
    <Animated.View
      style={[styles.overlay, { opacity: overlayOpacity }]}
      pointerEvents="auto"
      accessibilityViewIsModal
      accessibilityLabel="Descending into facility"
      accessibilityLiveRegion="polite"
      testID="start-transition-overlay"
    >
      {/* Layer 1: Fading Start-Screen Background Image + Dark Scrim */}
      <Animated.View
        pointerEvents="none"
        style={[styles.bgLayer, { opacity: bgOpacity }]}
        testID="start-transition-bg"
      >
        <View
          accessibilityIgnoresInvertColors
          importantForAccessibility="no-hide-descendants"
          style={styles.bgContainer}
        >
          <Image
            source={START_SCREEN_BACKGROUND}
            resizeMode="cover"
            style={styles.bgImage}
          />
          <LinearGradient
            colors={BG_SCRIM_COLORS}
            start={BG_SCRIM_START}
            end={BG_SCRIM_END}
            style={StyleSheet.absoluteFill}
          />
        </View>
      </Animated.View>

      {/* Layer 2: Subtle Cyan Flicker Tint */}
      <Animated.View
        pointerEvents="none"
        style={[styles.flickerLayer, { opacity: flickerOpacity }]}
      />

      {/* Layer 3: Subtle CRT Scanline & RGB Subpixel Overlay */}
      <ScanlineOverlay height={height} />

      {/* Layer 4: Centered Elevator Descent Cabin */}
      <Animated.View
        pointerEvents="none"
        style={[
          styles.content,
          {
            paddingTop: layoutMetrics.contentPaddingTop,
            paddingBottom: layoutMetrics.contentPaddingBottom,
            paddingLeft: layoutMetrics.contentPaddingLeft,
            paddingRight: layoutMetrics.contentPaddingRight,
            transform: [
              { translateX: cabinTranslateX },
              { translateY: cabinTranslateY },
            ],
          },
        ]}
      >
        <View style={styles.cabinStage}>
          <LinearGradient
            colors={SHAFT_GRADIENT_COLORS}
            start={SHAFT_GRADIENT_START}
            end={SHAFT_GRADIENT_END}
            pointerEvents="none"
            style={[
              styles.shaftBeam,
              {
                height: layoutMetrics.shaftHeight,
                top: layoutMetrics.shaftTop,
              },
            ]}
          />

          <View
            style={[
              styles.elevatorCabin,
              {
                maxWidth: layoutMetrics.cabinMaxWidth,
                paddingVertical: layoutMetrics.cabinPaddingVertical,
                paddingHorizontal: layoutMetrics.cabinPaddingHorizontal,
                gap: layoutMetrics.cabinGap,
              },
            ]}
            testID="start-transition-cabin"
          >
            {/* Subtle inner cyan frame accent approximating CSS inset box-shadow */}
            <View pointerEvents="none" style={styles.cabinInnerHighlight} />

            <Animated.View
              style={[styles.indicator, { opacity: phaseOpacity }]}
            >
              <Text
                maxFontSizeMultiplier={1.2}
                testID="start-transition-level"
                style={[
                  styles.levelText,
                  {
                    fontSize: layoutMetrics.levelFontSize,
                    letterSpacing: layoutMetrics.levelLetterSpacing,
                  },
                ]}
              >
                {currentPhase.level}
              </Text>

              <Animated.View
                style={[
                  styles.lightBar,
                  {
                    opacity: lightBarOpacity,
                    transform: [{ scaleX: lightBarScaleX }],
                  },
                ]}
                testID="start-transition-light-bar"
              />
            </Animated.View>

            <Animated.Text
              accessibilityRole="header"
              maxFontSizeMultiplier={1.2}
              testID="start-transition-title"
              style={[
                styles.titleText,
                {
                  opacity: phaseOpacity,
                  fontSize: layoutMetrics.titleFontSize,
                  lineHeight: layoutMetrics.titleLineHeight,
                  letterSpacing: layoutMetrics.titleLetterSpacing,
                },
              ]}
            >
              {currentPhase.title}
            </Animated.Text>

            <Text
              maxFontSizeMultiplier={1.2}
              testID="start-transition-hint"
              style={[
                styles.hintText,
                {
                  fontSize: layoutMetrics.hintFontSize,
                },
              ]}
            >
              {TRANSITION_HINT_COPY}
            </Text>
          </View>
        </View>
      </Animated.View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  overlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    zIndex: LAYOUT.zIndex.transitionOverlay,
    elevation: LAYOUT.zIndex.transitionOverlay,
    backgroundColor: COLORS.bgTransition,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  bgLayer: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    zIndex: 1,
  },
  bgContainer: {
    flex: 1,
    width: '100%',
    height: '100%',
    overflow: 'hidden',
  },
  bgImage: {
    width: '100%',
    height: '100%',
  },
  flickerLayer: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    zIndex: 2,
    backgroundColor: COLORS.transitionFlicker,
  },
  crtOverlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    zIndex: 3,
    overflow: 'hidden',
  },
  scanlineTrack: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    justifyContent: 'flex-start',
  },
  scanlineBand: {
    width: '100%',
    height: 1.5,
    marginBottom: 2.5,
    backgroundColor: COLORS.transitionScanline,
    opacity: 0.65,
  },
  content: {
    position: 'relative',
    zIndex: 4,
    width: '100%',
    alignItems: 'center',
    justifyContent: 'center',
  },
  cabinStage: {
    position: 'relative',
    width: '100%',
    alignItems: 'center',
    justifyContent: 'center',
  },
  shaftBeam: {
    position: 'absolute',
    width: 2,
  },
  elevatorCabin: {
    position: 'relative',
    width: '100%',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.transitionCabinBg,
    borderWidth: 1,
    borderColor: COLORS.transitionCabinBorder,
    borderRadius: RADII.lg,
    overflow: 'hidden',
    ...SHADOWS.elevated,
  },
  cabinInnerHighlight: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    borderRadius: RADII.lg - 1,
    borderWidth: 2,
    borderColor: COLORS.transitionCabinInnerGlow,
  },
  indicator: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: SPACING[2],
  },
  levelText: {
    fontFamily: FONT_FAMILIES.display.bold,
    fontWeight: FONT_WEIGHTS.bold,
    color: COLORS.cyan,
    textAlign: 'center',
    textTransform: 'uppercase',
    includeFontPadding: false,
    ...SHADOWS.transitionLevelTextGlow,
  },
  lightBar: {
    width: 80,
    height: 3,
    borderRadius: RADII.xs,
    backgroundColor: COLORS.cyan,
    ...SHADOWS.glowShard,
  },
  titleText: {
    fontFamily: FONT_FAMILIES.display.bold,
    fontWeight: FONT_WEIGHTS.bold,
    color: COLORS.textPrimary,
    textAlign: 'center',
    textTransform: 'uppercase',
    includeFontPadding: false,
    ...SHADOWS.transitionTitleTextGlow,
  },
  hintText: {
    fontFamily: FONT_FAMILIES.body.regular,
    color: COLORS.textMuted,
    textAlign: 'center',
    letterSpacing: 1.12,
    includeFontPadding: false,
  },
});

export default StartTransitionOverlay;
