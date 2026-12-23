import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  BackHandler,
  Easing,
  Platform,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  ELEVATOR_PROGRESS_STOPS,
  ELEVATOR_TRANSITION_PHASES,
  resolveElevatorOverlayPhasePlan,
  resolveElevatorTransitionTimings,
} from '../../game/engine/elevatorLevelTransition';
import {
  COLORS,
  FONT_FAMILIES,
  FONT_WEIGHTS,
  LAYOUT,
  RADII,
  SHADOWS,
  SPACING,
} from '../../theme/tokens';

const DOOR_GRADIENT_COLORS = ['#0c121d', '#141d2e', '#1e293b'];
const DOOR_GRADIENT_LEFT_START = { x: 0, y: 0.5 };
const DOOR_GRADIENT_LEFT_END = { x: 1, y: 0.5 };
const DOOR_GRADIENT_RIGHT_START = { x: 1, y: 0.5 };
const DOOR_GRADIENT_RIGHT_END = { x: 0, y: 0.5 };

const SEAM_GLOW_COLORS = [
  'rgba(56, 189, 248, 0)',
  'rgba(56, 189, 248, 0.85)',
  'rgba(186, 230, 253, 0.95)',
  'rgba(56, 189, 248, 0.85)',
  'rgba(56, 189, 248, 0)',
];

const CRT_TINT_COLORS = [
  COLORS.transitionCrtRed,
  COLORS.transitionCrtGreen,
  COLORS.transitionCrtBlue,
];
const CRT_TINT_START = { x: 0, y: 0.5 };
const CRT_TINT_END = { x: 1, y: 0.5 };

const HAZARD_STRIPE_COUNT = 14;
const HAZARD_STRIPE_INDICES = Array.from(
  { length: HAZARD_STRIPE_COUNT },
  (_, idx) => idx
);

const HazardStripeBar = React.memo(function HazardStripeBar() {
  return (
    <View pointerEvents="none" style={styles.hazardStripeBar}>
      {HAZARD_STRIPE_INDICES.map((idx) => (
        <View
          key={idx}
          style={[
            styles.hazardStripeSegment,
            idx % 2 === 0 ? styles.hazardStripeAmber : styles.hazardStripeDark,
          ]}
        />
      ))}
    </View>
  );
});

const ScanlineVeil = React.memo(function ScanlineVeil() {
  return (
    <View pointerEvents="none" style={styles.crtVeil}>
      <LinearGradient
        colors={CRT_TINT_COLORS}
        start={CRT_TINT_START}
        end={CRT_TINT_END}
        style={StyleSheet.absoluteFill}
      />
    </View>
  );
});

/**
 * Progressive inter-level elevator door & shaft-travel presentation for THE ABYSS (Android).
 *
 * Pure React Native implementation matching the web elevator transition hierarchy:
 *   1. CLOSING_DOORS: Bi-parting steel doors slide smoothly shut over the completed level.
 *   2. TRAVELING:     Doors remain sealed while the next maze swaps inside the persistent GLView.
 *   3. OPENING_DOORS: Doors slide open to reveal the ready next level.
 */
export default function ElevatorTransitionOverlay({
  transitionState = null,
  transitionConfig = null,
  timings: timingsProp = null,
  reducedMotion = false,
}) {
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();

  const [cabinVibeX] = useState(() => new Animated.Value(0));
  const [cabinVibeY] = useState(() => new Animated.Value(0));
  const [doorProgressAnim] = useState(() => new Animated.Value(0));
  const [progressAnim] = useState(
    () => new Animated.Value(ELEVATOR_PROGRESS_STOPS.INITIAL)
  );
  const [revealedTransitionId, setRevealedTransitionId] = useState(null);
  const activePhaseAnimRef = useRef(null);
  const lastAnimKeyRef = useRef({ transitionId: 0, phase: ELEVATOR_TRANSITION_PHASES.IDLE });

  const isActive = Boolean(
    transitionState?.active &&
      transitionState.phase &&
      transitionState.phase !== ELEVATOR_TRANSITION_PHASES.IDLE
  );
  const phase = transitionState?.phase || ELEVATOR_TRANSITION_PHASES.IDLE;
  const transitionId = transitionState?.transitionId || 0;
  const isClosing = phase === ELEVATOR_TRANSITION_PHASES.CLOSING_DOORS;
  const isTraveling = phase === ELEVATOR_TRANSITION_PHASES.TRAVELING;
  const isOpening = phase === ELEVATOR_TRANSITION_PHASES.OPENING_DOORS;

  // Prevent hardware back dismissal while elevator doors are cycling
  useEffect(() => {
    if (!isActive || Platform.OS !== 'android') {
      return undefined;
    }
    const sub = BackHandler.addEventListener('hardwareBackPress', () => true);
    return () => {
      sub.remove();
    };
  }, [isActive]);

  // Subtle elevator cabin vibration while descending (skipped cleanly in reducedMotion)
  useEffect(() => {
    if (!isActive || !isTraveling || reducedMotion) {
      cabinVibeX.setValue(0);
      cabinVibeY.setValue(0);
      return undefined;
    }

    const quarterMs = 75;
    const vibeAnim = Animated.loop(
      Animated.sequence([
        Animated.parallel([
          Animated.timing(cabinVibeY, {
            toValue: 1,
            duration: quarterMs,
            easing: Easing.inOut(Easing.ease),
            useNativeDriver: true,
          }),
          Animated.timing(cabinVibeX, {
            toValue: -0.5,
            duration: quarterMs,
            easing: Easing.inOut(Easing.ease),
            useNativeDriver: true,
          }),
        ]),
        Animated.parallel([
          Animated.timing(cabinVibeY, {
            toValue: -1,
            duration: quarterMs,
            easing: Easing.inOut(Easing.ease),
            useNativeDriver: true,
          }),
          Animated.timing(cabinVibeX, {
            toValue: 0.5,
            duration: quarterMs,
            easing: Easing.inOut(Easing.ease),
            useNativeDriver: true,
          }),
        ]),
        Animated.parallel([
          Animated.timing(cabinVibeY, {
            toValue: 0.5,
            duration: quarterMs,
            easing: Easing.inOut(Easing.ease),
            useNativeDriver: true,
          }),
          Animated.timing(cabinVibeX, {
            toValue: -0.25,
            duration: quarterMs,
            easing: Easing.inOut(Easing.ease),
            useNativeDriver: true,
          }),
        ]),
        Animated.parallel([
          Animated.timing(cabinVibeY, {
            toValue: 0,
            duration: quarterMs,
            easing: Easing.inOut(Easing.ease),
            useNativeDriver: true,
          }),
          Animated.timing(cabinVibeX, {
            toValue: 0,
            duration: quarterMs,
            easing: Easing.inOut(Easing.ease),
            useNativeDriver: true,
          }),
        ]),
      ])
    );
    vibeAnim.start();

    return () => {
      vibeAnim.stop();
      cabinVibeX.setValue(0);
      cabinVibeY.setValue(0);
    };
  }, [cabinVibeX, cabinVibeY, isActive, isTraveling, reducedMotion]);

  const effectiveTransitionConfig = transitionConfig || timingsProp;
  const configCloseMs = effectiveTransitionConfig?.doorsCloseDurationMs;
  const configTravelMs = effectiveTransitionConfig?.travelMinDurationMs;
  const configOpenMs = effectiveTransitionConfig?.doorsOpenDurationMs;
  const configMaxTravelMs = effectiveTransitionConfig?.maxTravelTimeoutMs;
  const configReducedCloseMs = effectiveTransitionConfig?.reducedMotionCloseMs;
  const configReducedTravelMs = effectiveTransitionConfig?.reducedMotionTravelMs;
  const configReducedOpenMs = effectiveTransitionConfig?.reducedMotionOpenMs;

  // Memoize by primitive durations so unstable object literals cannot restart in-flight animations.
  const resolvedTimings = useMemo(
    () =>
      resolveElevatorTransitionTimings(
        {
          doorsCloseDurationMs: configCloseMs,
          travelMinDurationMs: configTravelMs,
          doorsOpenDurationMs: configOpenMs,
          maxTravelTimeoutMs: configMaxTravelMs,
          reducedMotionCloseMs: configReducedCloseMs,
          reducedMotionTravelMs: configReducedTravelMs,
          reducedMotionOpenMs: configReducedOpenMs,
        },
        Boolean(reducedMotion)
      ),
    [
      configCloseMs,
      configMaxTravelMs,
      configOpenMs,
      configReducedCloseMs,
      configReducedOpenMs,
      configReducedTravelMs,
      configTravelMs,
      reducedMotion,
    ]
  );

  // Drive smooth native-driver door slide and travel progress bar without per-frame React re-renders.
  useEffect(() => {
    if (activePhaseAnimRef.current) {
      activePhaseAnimRef.current.stop();
      activePhaseAnimRef.current = null;
    }

    if (!isActive || !transitionId) {
      lastAnimKeyRef.current = {
        transitionId: 0,
        phase: ELEVATOR_TRANSITION_PHASES.IDLE,
      };
      doorProgressAnim.setValue(0);
      progressAnim.setValue(ELEVATOR_PROGRESS_STOPS.INITIAL);
      return undefined;
    }

    const plan = resolveElevatorOverlayPhasePlan(phase, resolvedTimings);
    if (!plan) {
      return undefined;
    }

    const prevKey = lastAnimKeyRef.current;
    const isNewPhaseOrTransition =
      prevKey.transitionId !== transitionId || prevKey.phase !== phase;
    lastAnimKeyRef.current = { transitionId, phase };

    if (isNewPhaseOrTransition) {
      doorProgressAnim.setValue(plan.doorFrom);
      if (plan.progressFrom !== null) {
        progressAnim.setValue(plan.progressFrom);
      }
    }

    const doorEasing = plan.useDoorEasing
      ? Easing.inOut(Easing.cubic)
      : Easing.linear;
    const progressEasing = plan.useDoorEasing
      ? Easing.inOut(Easing.cubic)
      : Easing.out(Easing.quad);

    const animations = [];
    if (plan.doorDurationMs > 0 && plan.doorFrom !== plan.doorTo) {
      animations.push(
        Animated.timing(doorProgressAnim, {
          toValue: plan.doorTo,
          duration: plan.doorDurationMs,
          easing: doorEasing,
          useNativeDriver: true,
        })
      );
    }
    if (plan.progressDurationMs > 0) {
      animations.push(
        Animated.timing(progressAnim, {
          toValue: plan.progressTo,
          duration: plan.progressDurationMs,
          easing: progressEasing,
          useNativeDriver: true,
        })
      );
    }

    if (animations.length === 0) {
      return undefined;
    }

    const composite =
      animations.length === 1 ? animations[0] : Animated.parallel(animations);
    activePhaseAnimRef.current = composite;
    composite.start(() => {
      if (activePhaseAnimRef.current === composite) {
        activePhaseAnimRef.current = null;
      }
    });

    return () => {
      composite.stop();
      if (activePhaseAnimRef.current === composite) {
        activePhaseAnimRef.current = null;
      }
    };
  }, [
    doorProgressAnim,
    isActive,
    phase,
    progressAnim,
    resolvedTimings,
    transitionId,
  ]);

  // Schedule destination level indicator flip at 45% through travel phase
  useEffect(() => {
    if (!isActive || !isTraveling || !transitionId) {
      return undefined;
    }
    const delayMs = Math.max(
      16,
      Math.round(resolvedTimings.travelMinDurationMs * 0.45)
    );
    const timer = setTimeout(() => {
      setRevealedTransitionId(transitionId);
    }, delayMs);
    return () => {
      clearTimeout(timer);
      setRevealedTransitionId((prev) => (prev === transitionId ? null : prev));
    };
  }, [isActive, isTraveling, resolvedTimings, transitionId]);

  const layoutMetrics = useMemo(() => {
    const safeTop = insets?.top || 0;
    const safeBottom = insets?.bottom || 0;
    const safeLeft = insets?.left || 0;
    const safeRight = insets?.right || 0;
    const screenW = Math.max(320, width || 720);
    const screenH = Math.max(240, height || 400);
    const usableHeight = Math.max(200, screenH - safeTop - safeBottom);
    const usableWidth = Math.max(260, screenW - safeLeft - safeRight - SPACING[8]);
    const isShortLandscape = usableHeight < 420;
    const showDoorRibs = screenW >= 540;
    const halfWidth = screenW / 2;

    const titleSize = isShortLandscape ? 19 : Math.min(26, Math.max(19, screenW * 0.03));
    const levelSize = isShortLandscape ? 17 : 20;

    return {
      halfWidth,
      showDoorRibs,
      contentPaddingTop: Math.max(safeTop, isShortLandscape ? SPACING[3] : SPACING[6]),
      contentPaddingBottom: Math.max(
        safeBottom,
        isShortLandscape ? SPACING[3] : SPACING[6]
      ),
      contentPaddingLeft: Math.max(safeLeft, SPACING[4]),
      contentPaddingRight: Math.max(safeRight, SPACING[4]),
      cabinMaxWidth: Math.min(LAYOUT.transitionCabinMaxWidth, usableWidth),
      cabinPaddingVertical: isShortLandscape ? SPACING[4] : SPACING[6],
      cabinPaddingHorizontal: isShortLandscape ? SPACING[5] : SPACING[7],
      cabinGap: isShortLandscape ? SPACING[2] : SPACING[3],
      levelFontSize: levelSize,
      levelLetterSpacing: Number((levelSize * 0.2).toFixed(2)),
      titleFontSize: titleSize,
      titleLineHeight: Math.round(titleSize * 1.3),
      titleLetterSpacing: Number((titleSize * 0.14).toFixed(2)),
      subtextFontSize: isShortLandscape ? 12 : 14,
      progressBarWidth: Math.min(180, Math.max(120, usableWidth * 0.42)),
    };
  }, [width, height, insets.top, insets.bottom, insets.left, insets.right]);

  const leftTranslateX = useMemo(
    () =>
      doorProgressAnim.interpolate({
        inputRange: [0, 1],
        outputRange: [-layoutMetrics.halfWidth, 0],
        extrapolate: 'clamp',
      }),
    [doorProgressAnim, layoutMetrics.halfWidth]
  );

  const rightTranslateX = useMemo(
    () =>
      doorProgressAnim.interpolate({
        inputRange: [0, 1],
        outputRange: [layoutMetrics.halfWidth, 0],
        extrapolate: 'clamp',
      }),
    [doorProgressAnim, layoutMetrics.halfWidth]
  );

  const seamOpacity = useMemo(
    () =>
      doorProgressAnim.interpolate({
        inputRange: [0, 0.88, 1],
        outputRange: [0, 0, 1],
        extrapolate: 'clamp',
      }),
    [doorProgressAnim]
  );

  const closingPanelOpacity = useMemo(
    () =>
      doorProgressAnim.interpolate({
        inputRange: [0, 0.55, 1],
        outputRange: [0, 0, 1],
        extrapolate: 'clamp',
      }),
    [doorProgressAnim]
  );

  const openingPanelOpacity = useMemo(
    () =>
      doorProgressAnim.interpolate({
        inputRange: [0, 0.35, 1],
        outputRange: [0, 0, 1],
        extrapolate: 'clamp',
      }),
    [doorProgressAnim]
  );

  const progressTranslateX = useMemo(
    () =>
      progressAnim.interpolate({
        inputRange: [0, 1],
        outputRange: [-layoutMetrics.progressBarWidth / 2, 0],
        extrapolate: 'clamp',
      }),
    [layoutMetrics.progressBarWidth, progressAnim]
  );

  if (!isActive) {
    return null;
  }

  const fromLevel = transitionState.fromLevel ?? 1;
  const toLevel = transitionState.toLevel ?? fromLevel + 1;
  const clampedTravel = Math.max(
    0,
    Math.min(1, Number(transitionState.travelProgress) || 0)
  );

  const panelOpacity = isTraveling
    ? 1
    : isClosing
      ? closingPanelOpacity
      : openingPanelOpacity;

  const showDestinationFloor =
    isOpening ||
    (isTraveling &&
      (clampedTravel >= 0.45 || revealedTransitionId === transitionId));
  const displayedLevel = showDestinationFloor ? toLevel : fromLevel;

  const statusHeading = isClosing
    ? 'SEALING LIFT DOORS'
    : isOpening
      ? `ARRIVED · LEVEL ${toLevel}`
      : `DESCENDING TO LEVEL ${toLevel}`;

  const statusSubtext = isClosing
    ? `Leaving Level ${fromLevel}...`
    : isOpening
      ? 'Doors opening — prepare for deployment'
      : `Level ${fromLevel} → Level ${toLevel}`;

  return (
    <View
      pointerEvents="auto"
      accessibilityViewIsModal
      accessibilityLiveRegion="polite"
      accessibilityLabel={`Elevator transition from Level ${fromLevel} to Level ${toLevel}`}
      style={[
        styles.overlay,
        isTraveling ? styles.overlaySealedBg : styles.overlayTranslucentBg,
      ]}
      testID="elevator-level-transition"
    >
      {/* Left Steel Bi-Parting Door */}
      <Animated.View
        pointerEvents="none"
        style={[
          styles.doorLeaf,
          styles.doorLeafLeft,
          {
            width: layoutMetrics.halfWidth + 2,
            transform: [{ translateX: leftTranslateX }],
          },
        ]}
        testID="elevator-door-left"
      >
        <LinearGradient
          colors={DOOR_GRADIENT_COLORS}
          start={DOOR_GRADIENT_LEFT_START}
          end={DOOR_GRADIENT_LEFT_END}
          style={StyleSheet.absoluteFill}
        />
        {layoutMetrics.showDoorRibs ? (
          <View style={[styles.doorRib, styles.doorRibLeft]} />
        ) : null}
        <HazardStripeBar />
        <View style={[styles.doorEdge, styles.doorEdgeLeft]} />
      </Animated.View>

      {/* Right Steel Bi-Parting Door */}
      <Animated.View
        pointerEvents="none"
        style={[
          styles.doorLeaf,
          styles.doorLeafRight,
          {
            width: layoutMetrics.halfWidth + 2,
            transform: [{ translateX: rightTranslateX }],
          },
        ]}
        testID="elevator-door-right"
      >
        <LinearGradient
          colors={DOOR_GRADIENT_COLORS}
          start={DOOR_GRADIENT_RIGHT_START}
          end={DOOR_GRADIENT_RIGHT_END}
          style={StyleSheet.absoluteFill}
        />
        <View style={[styles.doorEdge, styles.doorEdgeRight]} />
        <HazardStripeBar />
        {layoutMetrics.showDoorRibs ? (
          <View style={[styles.doorRib, styles.doorRibRight]} />
        ) : null}
      </Animated.View>

      {/* Center Vertical Shaft Seam Glow */}
      <Animated.View
        pointerEvents="none"
        style={[styles.seamGlowWrap, { opacity: seamOpacity }]}
      >
        <LinearGradient
          colors={SEAM_GLOW_COLORS}
          start={{ x: 0.5, y: 0 }}
          end={{ x: 0.5, y: 1 }}
          style={styles.seamGlowLine}
        />
      </Animated.View>

      {/* Subtle CRT Scanline Tint */}
      <ScanlineVeil />

      {/* Centered Frosted Elevator Cabin Status Badge */}
      <Animated.View
        pointerEvents="none"
        style={[
          styles.panelWrap,
          {
            opacity: panelOpacity,
            paddingTop: layoutMetrics.contentPaddingTop,
            paddingBottom: layoutMetrics.contentPaddingBottom,
            paddingLeft: layoutMetrics.contentPaddingLeft,
            paddingRight: layoutMetrics.contentPaddingRight,
            transform: [
              { translateX: cabinVibeX },
              { translateY: cabinVibeY },
            ],
          },
        ]}
      >
        <View
          style={[
            styles.cabinPanel,
            {
              maxWidth: layoutMetrics.cabinMaxWidth,
              paddingVertical: layoutMetrics.cabinPaddingVertical,
              paddingHorizontal: layoutMetrics.cabinPaddingHorizontal,
              gap: layoutMetrics.cabinGap,
            },
          ]}
          testID="elevator-transition-cabin"
        >
          <View pointerEvents="none" style={styles.cabinInnerHighlight} />

          <View style={styles.indicatorGroup}>
            <Text
              maxFontSizeMultiplier={1.2}
              style={[
                styles.levelText,
                {
                  fontSize: layoutMetrics.levelFontSize,
                  letterSpacing: layoutMetrics.levelLetterSpacing,
                },
              ]}
              testID="elevator-transition-floor"
            >
              LEVEL {displayedLevel}
            </Text>

            <View
              style={[
                styles.progressTrack,
                { width: layoutMetrics.progressBarWidth },
              ]}
            >
              <Animated.View
                style={[
                  styles.progressFill,
                  {
                    width: layoutMetrics.progressBarWidth,
                    transform: [
                      { translateX: progressTranslateX },
                      { scaleX: progressAnim },
                    ],
                  },
                ]}
              />
            </View>
          </View>

          <Text
            accessibilityRole="header"
            maxFontSizeMultiplier={1.2}
            style={[
              styles.titleText,
              {
                fontSize: layoutMetrics.titleFontSize,
                lineHeight: layoutMetrics.titleLineHeight,
                letterSpacing: layoutMetrics.titleLetterSpacing,
              },
            ]}
            testID="elevator-transition-status"
          >
            {statusHeading}
          </Text>

          <Text
            maxFontSizeMultiplier={1.2}
            style={[
              styles.subtextText,
              { fontSize: layoutMetrics.subtextFontSize },
            ]}
            testID="elevator-transition-subtext"
          >
            {statusSubtext}
          </Text>
        </View>
      </Animated.View>
    </View>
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
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  overlayTranslucentBg: {
    backgroundColor: 'rgba(3, 5, 8, 0.18)',
  },
  overlaySealedBg: {
    backgroundColor: COLORS.bgTransition,
  },
  doorLeaf: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    overflow: 'hidden',
    backgroundColor: '#111827',
  },
  doorLeafLeft: {
    left: 0,
    borderRightWidth: 1,
    borderRightColor: 'rgba(56, 189, 248, 0.35)',
  },
  doorLeafRight: {
    right: 0,
    borderLeftWidth: 1,
    borderLeftColor: 'rgba(56, 189, 248, 0.35)',
  },
  doorRib: {
    position: 'absolute',
    top: '14%',
    bottom: '14%',
    width: 14,
    borderRadius: 3,
    backgroundColor: 'rgba(6, 10, 18, 0.55)',
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.12)',
  },
  doorRibLeft: {
    left: '26%',
  },
  doorRibRight: {
    right: '26%',
  },
  doorEdge: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    width: 4,
    backgroundColor: 'rgba(15, 23, 42, 0.92)',
  },
  doorEdgeLeft: {
    right: 0,
    borderLeftWidth: 1,
    borderLeftColor: 'rgba(148, 163, 184, 0.22)',
  },
  doorEdgeRight: {
    left: 0,
    borderRightWidth: 1,
    borderRightColor: 'rgba(148, 163, 184, 0.22)',
  },
  hazardStripeBar: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 22,
    height: 10,
    flexDirection: 'row',
    overflow: 'hidden',
    borderTopWidth: 1,
    borderBottomWidth: 1,
    borderColor: 'rgba(245, 158, 11, 0.45)',
    opacity: 0.72,
  },
  hazardStripeSegment: {
    flex: 1,
    height: '100%',
  },
  hazardStripeAmber: {
    backgroundColor: 'rgba(245, 158, 11, 0.85)',
  },
  hazardStripeDark: {
    backgroundColor: 'rgba(15, 23, 42, 0.95)',
  },
  seamGlowWrap: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: '50%',
    width: 4,
    marginLeft: -2,
    zIndex: 2,
    alignItems: 'center',
  },
  seamGlowLine: {
    width: 2,
    height: '100%',
  },
  crtVeil: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    zIndex: 3,
  },
  panelWrap: {
    position: 'relative',
    zIndex: 4,
    width: '100%',
    alignItems: 'center',
    justifyContent: 'center',
  },
  cabinPanel: {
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
  indicatorGroup: {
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
  progressTrack: {
    height: 4,
    borderRadius: RADII.xs,
    backgroundColor: 'rgba(15, 23, 42, 0.9)',
    borderWidth: 1,
    borderColor: 'rgba(56, 189, 248, 0.25)',
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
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
  subtextText: {
    fontFamily: FONT_FAMILIES.body.regular,
    color: COLORS.textMuted,
    textAlign: 'center',
    letterSpacing: 0.9,
    includeFontPadding: false,
  },
});
