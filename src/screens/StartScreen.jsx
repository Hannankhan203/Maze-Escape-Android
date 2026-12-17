import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Button from '../components/common/Button';
import AccountStatusBar from '../components/auth/AccountStatusBar';
import DeveloperAccessModal from '../components/game/DeveloperAccessModal';
import { useAudioEngine } from '../game/audio/useAudioEngine';
import { isDeveloperUnlockedSession } from '../game/sandbox/sandboxAccess';
import { useKeyboardMetrics } from '../hooks/useKeyboardMetrics';
import {
  COLORS,
  FONT_FAMILIES,
  FONT_WEIGHTS,
  LAYOUT,
  SHADOWS,
  SPACING,
  TIMING,
  TYPOGRAPHY,
  getStartScreenBackgroundAsset,
} from '../theme/tokens';

const START_SCREEN_BACKGROUND = getStartScreenBackgroundAsset();

const SCRIM_COLORS = [COLORS.startScrimTop, COLORS.startScrimBottom];
const EDGE_VIGNETTE_COLORS = [
  'rgba(5, 7, 11, 0.44)',
  'rgba(5, 7, 11, 0)',
  'rgba(5, 7, 11, 0.44)',
];
const EDGE_VIGNETTE_LOCATIONS = [0, 0.5, 1];
const SCRIM_START = { x: 0.5, y: 0 };
const SCRIM_END = { x: 0.5, y: 1 };
const EDGE_START = { x: 0, y: 0.5 };
const EDGE_END = { x: 1, y: 0.5 };

const VERY_SHORT_PRIMARY_SURFACE = {
  minHeight: 46,
  paddingVertical: 9,
  paddingHorizontal: 20,
};
const VERY_SHORT_PRIMARY_TEXT = {
  fontSize: 15,
};
const VERY_SHORT_SECONDARY_SURFACE = {
  minHeight: 44,
  paddingVertical: 8,
  paddingHorizontal: 12,
};
const VERY_SHORT_SECONDARY_TEXT = {
  fontSize: 14,
};

const COMPACT_PRIMARY_SURFACE = {
  minHeight: 48,
  paddingVertical: 10,
  paddingHorizontal: 22,
};
const COMPACT_PRIMARY_TEXT = {
  fontSize: 16,
};
const COMPACT_SECONDARY_SURFACE = {
  minHeight: 44,
  paddingVertical: 9,
  paddingHorizontal: 14,
};
const COMPACT_SECONDARY_TEXT = {
  fontSize: 14,
};
const COMPACT_WIDE_SECONDARY_TEXT = {
  fontSize: 15,
};

const MEDIUM_PRIMARY_SURFACE = {
  minHeight: 50,
  paddingVertical: 12,
  paddingHorizontal: 24,
};
const MEDIUM_PRIMARY_TEXT = {
  fontSize: 16,
};
const MEDIUM_SECONDARY_SURFACE = {
  minHeight: 46,
  paddingVertical: 10,
  paddingHorizontal: 16,
};
const MEDIUM_SECONDARY_TEXT = {
  fontSize: 15,
};

const LARGE_PRIMARY_SURFACE = {
  minHeight: 54,
  paddingVertical: 13,
  paddingHorizontal: 24,
};
const LARGE_PRIMARY_TEXT = {
  fontSize: 17,
};
const LARGE_SECONDARY_SURFACE = {
  minHeight: 48,
  paddingVertical: 11,
  paddingHorizontal: 18,
};
const LARGE_SECONDARY_TEXT = {
  fontSize: 15,
};

const MIN_GESTURE_TAP_INTERVAL_MS = 35;
const ORIENTATION_WIDTH_THRESHOLD = 20;
const ROOT_LAYOUT_SETTLE_DELAY_MS = 250;

function noop() {}

function computeResponsiveLayout(
  width,
  height,
  safeTop = 0,
  safeBottom = 0,
  safeLeft = 0,
  safeRight = 0
) {
  const usableHeight = Math.max(0, height - safeTop - safeBottom);
  const symmetricHorizontalInset = Math.max(safeLeft, safeRight, SPACING[4]);
  const useSymmetricInsets = width - symmetricHorizontalInset * 2 >= 320;
  const paddingLeft = useSymmetricInsets
    ? symmetricHorizontalInset
    : Math.max(safeLeft, SPACING[4]);
  const paddingRight = useSymmetricInsets
    ? symmetricHorizontalInset
    : Math.max(safeRight, SPACING[4]);
  const usableWidth = Math.max(240, width - paddingLeft - paddingRight);
  const useTwoColumnSecondary = usableWidth >= 340;

  if (usableHeight < 350) {
    const titleFontSize = Math.round(
      Math.max(26, Math.min(34, usableHeight * 0.095))
    );
    const subtitleFontSize = 13;
    const targetMaxWidth = useTwoColumnSecondary
      ? Math.min(472, Math.max(360, Math.round(usableWidth * 0.72)))
      : LAYOUT.startContainerMaxWidth;

    return {
      useTwoColumnSecondary,
      paddingTop: Math.max(safeTop, SPACING[2]),
      paddingBottom: Math.max(safeBottom, SPACING[2]),
      paddingLeft,
      paddingRight,
      containerMaxWidth: Math.min(targetMaxWidth, usableWidth),
      containerGap: 14,
      headerGap: SPACING[1],
      primaryActionsGap: 10,
      gridRowGap: SPACING[2],
      gridColumnGap: 10,
      titleFontSize,
      titleLineHeight: Math.round(titleFontSize * TYPOGRAPHY.lineHeights.tight),
      titleLetterSpacing: Number(
        (titleFontSize * TYPOGRAPHY.letterSpacing.startTitleEm).toFixed(2)
      ),
      subtitleFontSize,
      subtitleLineHeight: Math.round(
        subtitleFontSize * TYPOGRAPHY.lineHeights.snug
      ),
      subtitleLetterSpacing: Number(
        (subtitleFontSize * TYPOGRAPHY.letterSpacing.wideEm).toFixed(2)
      ),
      primaryButtonSurfaceStyle: VERY_SHORT_PRIMARY_SURFACE,
      primaryButtonTextStyle: VERY_SHORT_PRIMARY_TEXT,
      secondaryButtonSurfaceStyle: VERY_SHORT_SECONDARY_SURFACE,
      secondaryButtonTextStyle: VERY_SHORT_SECONDARY_TEXT,
    };
  }

  if (usableHeight < 450) {
    const isShortLandscape = usableHeight < 385;
    const titleFontSize = Math.round(
      Math.max(32, Math.min(40, usableHeight * 0.095))
    );
    const subtitleFontSize = TYPOGRAPHY.sizes.sm;
    const targetMaxWidth = useTwoColumnSecondary
      ? Math.min(480, Math.max(360, Math.round(usableWidth * 0.72)))
      : LAYOUT.startContainerMaxWidth;

    return {
      useTwoColumnSecondary,
      paddingTop: Math.max(safeTop, SPACING[3]),
      paddingBottom: Math.max(safeBottom, SPACING[3]),
      paddingLeft,
      paddingRight,
      containerMaxWidth: Math.min(targetMaxWidth, usableWidth),
      containerGap: isShortLandscape ? SPACING[4] : SPACING[5],
      headerGap: isShortLandscape ? 5 : 6,
      primaryActionsGap: SPACING[3],
      gridRowGap: 10,
      gridColumnGap: usableWidth >= 680 ? SPACING[3] : 10,
      titleFontSize,
      titleLineHeight: Math.round(titleFontSize * TYPOGRAPHY.lineHeights.tight),
      titleLetterSpacing: Number(
        (titleFontSize * TYPOGRAPHY.letterSpacing.startTitleEm).toFixed(2)
      ),
      subtitleFontSize,
      subtitleLineHeight: Math.round(
        subtitleFontSize * TYPOGRAPHY.lineHeights.snug
      ),
      subtitleLetterSpacing: Number(
        (subtitleFontSize * TYPOGRAPHY.letterSpacing.wideEm).toFixed(2)
      ),
      primaryButtonSurfaceStyle: COMPACT_PRIMARY_SURFACE,
      primaryButtonTextStyle: COMPACT_PRIMARY_TEXT,
      secondaryButtonSurfaceStyle: COMPACT_SECONDARY_SURFACE,
      secondaryButtonTextStyle:
        usableWidth >= 680
          ? COMPACT_WIDE_SECONDARY_TEXT
          : COMPACT_SECONDARY_TEXT,
    };
  }

  if (usableHeight < 580) {
    const titleFontSize = Math.round(
      Math.max(
        TYPOGRAPHY.sizes.startTitleMin,
        Math.min(48, usableHeight * 0.085)
      )
    );
    const subtitleFontSize = 15;
    const targetMaxWidth = useTwoColumnSecondary
      ? Math.min(500, Math.max(380, Math.round(usableWidth * 0.78)))
      : LAYOUT.startContainerMaxWidth;

    return {
      useTwoColumnSecondary,
      paddingTop: Math.max(safeTop, SPACING[4]),
      paddingBottom: Math.max(safeBottom, SPACING[4]),
      paddingLeft,
      paddingRight,
      containerMaxWidth: Math.min(targetMaxWidth, usableWidth),
      containerGap: SPACING[6],
      headerGap: SPACING[2],
      primaryActionsGap: 14,
      gridRowGap: 10,
      gridColumnGap: SPACING[3],
      titleFontSize,
      titleLineHeight: Math.round(titleFontSize * TYPOGRAPHY.lineHeights.tight),
      titleLetterSpacing: Number(
        (titleFontSize * TYPOGRAPHY.letterSpacing.startTitleEm).toFixed(2)
      ),
      subtitleFontSize,
      subtitleLineHeight: Math.round(
        subtitleFontSize * TYPOGRAPHY.lineHeights.snug
      ),
      subtitleLetterSpacing: Number(
        (subtitleFontSize * TYPOGRAPHY.letterSpacing.wideEm).toFixed(2)
      ),
      primaryButtonSurfaceStyle: MEDIUM_PRIMARY_SURFACE,
      primaryButtonTextStyle: MEDIUM_PRIMARY_TEXT,
      secondaryButtonSurfaceStyle: MEDIUM_SECONDARY_SURFACE,
      secondaryButtonTextStyle: MEDIUM_SECONDARY_TEXT,
    };
  }

  const titleFontSize = Math.round(
    Math.min(
      TYPOGRAPHY.sizes.startTitleMax,
      Math.max(TYPOGRAPHY.sizes.startTitleMin, width * 0.055)
    )
  );
  const subtitleFontSize = TYPOGRAPHY.sizes.base;
  const targetMaxWidth = useTwoColumnSecondary
    ? 520
    : LAYOUT.startContainerMaxWidth;

  return {
    useTwoColumnSecondary,
    paddingTop: Math.max(safeTop, SPACING[6]),
    paddingBottom: Math.max(safeBottom, SPACING[6]),
    paddingLeft,
    paddingRight,
    containerMaxWidth: Math.min(targetMaxWidth, usableWidth),
    containerGap: SPACING[6],
    headerGap: SPACING[2],
    primaryActionsGap: SPACING[4],
    gridRowGap: SPACING[3],
    gridColumnGap: 14,
    titleFontSize,
    titleLineHeight: Math.round(titleFontSize * TYPOGRAPHY.lineHeights.tight),
    titleLetterSpacing: Number(
      (titleFontSize * TYPOGRAPHY.letterSpacing.startTitleEm).toFixed(2)
    ),
    subtitleFontSize,
    subtitleLineHeight: Math.round(
      subtitleFontSize * TYPOGRAPHY.lineHeights.snug
    ),
    subtitleLetterSpacing: TYPOGRAPHY.letterSpacing.subtitle,
    primaryButtonSurfaceStyle: LARGE_PRIMARY_SURFACE,
    primaryButtonTextStyle: LARGE_PRIMARY_TEXT,
    secondaryButtonSurfaceStyle: LARGE_SECONDARY_SURFACE,
    secondaryButtonTextStyle: LARGE_SECONDARY_TEXT,
  };
}

/**
 * Native Android main menu screen for THE ABYSS.
 *
 * Uses full-edge positioning (`top/right/bottom/left: 0`) for its background
 * layer when the keyboard is hidden, latches the actual measured root `onLayout`
 * dimensions while the soft keyboard is visible so Android `adjustResize`
 * transitions never cause background image resizing/flickering, and preserves
 * foreground layout metrics via `useKeyboardMetrics`.
 */
function StartScreen({
  onStartGame = noop,
  onLoadGame = noop,
  onOpenSettings = noop,
  onOpenHowToPlay = noop,
  onOpenEnemyCodex = noop,
  onOpenAbout = noop,
  onOpenDeveloperSandbox = noop,
  isDeveloperUnlocked: controlledDeveloperUnlocked,
  onDeveloperUnlocked = noop,
  onOpenAuthModal = null,
  isAuthModalOpen = false,
  isCheckingSession = false,
  isLaunching = false,
}) {
  const {
    top: insetTop,
    bottom: insetBottom,
    left: insetLeft,
    right: insetRight,
  } = useSafeAreaInsets();
  const {
    stableWidth,
    stableHeight,
    windowWidth,
    windowHeight,
    isKeyboardVisible,
  } = useKeyboardMetrics();
  const { activateStartAmbience, stopStartAmbience } = useAudioEngine();

  const [internalDeveloperUnlocked, setIsDeveloperUnlocked] = useState(() =>
    isDeveloperUnlockedSession()
  );
  const isDeveloperUnlocked =
    controlledDeveloperUnlocked !== undefined
      ? Boolean(controlledDeveloperUnlocked)
      : internalDeveloperUnlocked;
  const [isDevAccessModalOpen, setIsDevAccessModalOpen] = useState(false);
  const [latchedRootSize, setLatchedRootSize] = useState(null);

  const isMountedRef = useRef(true);
  const tapTimestampsRef = useRef([]);
  const tapResetTimerRef = useRef(null);
  const isDevModalOpenRef = useRef(false);
  const isDevUnlockedRef = useRef(isDeveloperUnlocked);
  const isAuthModalOpenRef = useRef(Boolean(isAuthModalOpen));
  const latchedRootSizeRef = useRef(null);
  const latestRootSizeRef = useRef(null);
  const rootLayoutSettleTimerRef = useRef(null);
  const isKeyboardVisibleRef = useRef(Boolean(isKeyboardVisible));

  useEffect(() => {
    isAuthModalOpenRef.current = Boolean(isAuthModalOpen);
  }, [isAuthModalOpen]);

  useEffect(() => {
    isDevUnlockedRef.current = Boolean(isDeveloperUnlocked);
  }, [isDeveloperUnlocked]);

  const clearRootLayoutSettleTimer = useCallback(() => {
    if (rootLayoutSettleTimerRef.current !== null) {
      clearTimeout(rootLayoutSettleTimerRef.current);
      rootLayoutSettleTimerRef.current = null;
    }
  }, []);

  const commitLatchedRootSize = useCallback((nextSize) => {
    const prev = latchedRootSizeRef.current;
    if (nextSize === null) {
      if (prev === null) {
        return;
      }
      latchedRootSizeRef.current = null;
      setLatchedRootSize(null);
      return;
    }
    if (
      prev !== null &&
      prev.width === nextSize.width &&
      prev.height === nextSize.height
    ) {
      return;
    }
    latchedRootSizeRef.current = nextSize;
    setLatchedRootSize(nextSize);
  }, []);

  const resetTitleGesture = useCallback(() => {
    tapTimestampsRef.current = [];
    if (tapResetTimerRef.current !== null) {
      clearTimeout(tapResetTimerRef.current);
      tapResetTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      clearRootLayoutSettleTimer();
      resetTitleGesture();
    };
  }, [clearRootLayoutSettleTimer, resetTitleGesture]);

  useEffect(() => {
    const wasVisible = isKeyboardVisibleRef.current;
    isKeyboardVisibleRef.current = Boolean(isKeyboardVisible);

    if (isKeyboardVisible) {
      clearRootLayoutSettleTimer();
      return undefined;
    }

    if (wasVisible && latestRootSizeRef.current) {
      const latest = latestRootSizeRef.current;
      const prev = latchedRootSizeRef.current;
      const isOrientationChanged =
        prev === null ||
        (latest.width > latest.height) !== (prev.width > prev.height) ||
        Math.abs(latest.width - prev.width) > ORIENTATION_WIDTH_THRESHOLD;

      if (isOrientationChanged || latest.height >= prev.height) {
        clearRootLayoutSettleTimer();
        commitLatchedRootSize(latest);
        return undefined;
      }

      if (latest.width !== prev.width || latest.height !== prev.height) {
        clearRootLayoutSettleTimer();
        rootLayoutSettleTimerRef.current = setTimeout(() => {
          rootLayoutSettleTimerRef.current = null;
          if (isKeyboardVisibleRef.current) {
            return;
          }
          const currentLatest = latestRootSizeRef.current;
          if (currentLatest) {
            commitLatchedRootSize(currentLatest);
          }
        }, ROOT_LAYOUT_SETTLE_DELAY_MS);
      }
    }

    return undefined;
  }, [isKeyboardVisible, clearRootLayoutSettleTimer, commitLatchedRootSize]);

  const isOrientationMismatchWithWindow = Boolean(
    latchedRootSize &&
      windowWidth > 0 &&
      windowHeight > 0 &&
      (windowWidth > windowHeight) !==
        (latchedRootSize.width > latchedRootSize.height)
  );

  useEffect(() => {
    if (isOrientationMismatchWithWindow) {
      clearRootLayoutSettleTimer();
      latestRootSizeRef.current = null;
      commitLatchedRootSize(null);
    }
  }, [
    isOrientationMismatchWithWindow,
    clearRootLayoutSettleTimer,
    commitLatchedRootSize,
  ]);

  const handleRootLayout = useCallback(
    (event) => {
      const layout = event?.nativeEvent?.layout;
      const nextWidth = layout?.width;
      const nextHeight = layout?.height;
      if (
        !Number.isFinite(nextWidth) ||
        !Number.isFinite(nextHeight) ||
        nextWidth <= 0 ||
        nextHeight <= 0
      ) {
        return;
      }

      const nextSize = { width: nextWidth, height: nextHeight };
      latestRootSizeRef.current = nextSize;

      const prev = latchedRootSizeRef.current;
      const isOrientationChanged =
        prev !== null &&
        ((nextWidth > nextHeight) !== (prev.width > prev.height) ||
          Math.abs(nextWidth - prev.width) > ORIENTATION_WIDTH_THRESHOLD);

      if (isKeyboardVisibleRef.current) {
        if (isOrientationChanged) {
          clearRootLayoutSettleTimer();
          commitLatchedRootSize(null);
        }
        return;
      }

      if (prev === null || isOrientationChanged || nextHeight >= prev.height) {
        clearRootLayoutSettleTimer();
        commitLatchedRootSize(nextSize);
        return;
      }

      clearRootLayoutSettleTimer();
      rootLayoutSettleTimerRef.current = setTimeout(() => {
        rootLayoutSettleTimerRef.current = null;
        if (isKeyboardVisibleRef.current) {
          return;
        }
        const currentLatest = latestRootSizeRef.current;
        if (currentLatest) {
          commitLatchedRootSize(currentLatest);
        }
      }, ROOT_LAYOUT_SETTLE_DELAY_MS);
    },
    [clearRootLayoutSettleTimer, commitLatchedRootSize]
  );

  // Activate start-screen ambience while StartScreen is active.
  // Because callbacks are stable, opening/closing modals or routine re-renders
  // never restart or interrupt playback.
  useEffect(() => {
    activateStartAmbience();
    return () => {
      stopStartAmbience({ preserveActiveFadeOut: true });
    };
  }, [activateStartAmbience, stopStartAmbience]);

  const handleOpenAccountModal = useCallback(
    (mode = 'sign_in') => {
      resetTitleGesture();
      if (typeof onOpenAuthModal === 'function') {
        onOpenAuthModal(mode);
      }
    },
    [resetTitleGesture, onOpenAuthModal]
  );

  const handleStartGamePress = useCallback(() => {
    if (isLaunching) {
      return;
    }
    resetTitleGesture();
    onStartGame();
  }, [isLaunching, resetTitleGesture, onStartGame]);

  const handleTitlePress = useCallback(() => {
    if (
      isLaunching ||
      isDevUnlockedRef.current ||
      isDevModalOpenRef.current ||
      isAuthModalOpenRef.current
    ) {
      return;
    }

    const now = Date.now();
    const recentTaps = tapTimestampsRef.current.filter(
      (timestamp) => now - timestamp <= TIMING.devTapWindowMs
    );

    if (
      recentTaps.length > 0 &&
      now - recentTaps[recentTaps.length - 1] < MIN_GESTURE_TAP_INTERVAL_MS
    ) {
      return;
    }

    recentTaps.push(now);
    tapTimestampsRef.current = recentTaps;

    if (tapResetTimerRef.current !== null) {
      clearTimeout(tapResetTimerRef.current);
      tapResetTimerRef.current = null;
    }

    if (recentTaps.length >= TIMING.devTapCountRequired) {
      resetTitleGesture();
      isDevModalOpenRef.current = true;
      setIsDevAccessModalOpen(true);
      return;
    }

    tapResetTimerRef.current = setTimeout(() => {
      tapTimestampsRef.current = [];
      tapResetTimerRef.current = null;
    }, TIMING.devTapWindowMs);
  }, [isLaunching, resetTitleGesture]);

  const handleCloseDevAccessModal = useCallback(() => {
    resetTitleGesture();
    isDevModalOpenRef.current = false;
    setIsDevAccessModalOpen(false);
  }, [resetTitleGesture]);

  const handleDeveloperAuthorized = useCallback(() => {
    if (!isMountedRef.current) {
      return;
    }
    resetTitleGesture();
    isDevModalOpenRef.current = false;
    isDevUnlockedRef.current = true;
    setIsDevAccessModalOpen(false);
    setIsDeveloperUnlocked(true);
    onDeveloperUnlocked();
  }, [resetTitleGesture, onDeveloperUnlocked]);

  const handleOpenSandboxPress = useCallback(() => {
    if (isLaunching) {
      return;
    }
    resetTitleGesture();
    onOpenDeveloperSandbox();
  }, [isLaunching, resetTitleGesture, onOpenDeveloperSandbox]);

  const metrics = useMemo(
    () =>
      computeResponsiveLayout(
        stableWidth,
        stableHeight,
        insetTop,
        insetBottom,
        insetLeft,
        insetRight
      ),
    [
      stableWidth,
      stableHeight,
      insetTop,
      insetBottom,
      insetLeft,
      insetRight,
    ]
  );

  const backgroundLayerStyle = useMemo(() => {
    if (
      isKeyboardVisible &&
      latchedRootSize &&
      !isOrientationMismatchWithWindow &&
      latchedRootSize.width > 0 &&
      latchedRootSize.height > 0
    ) {
      return [
        styles.backgroundLayer,
        {
          width: latchedRootSize.width,
          height: latchedRootSize.height,
        },
      ];
    }
    return [styles.backgroundLayer, styles.backgroundLayerFull];
  }, [isKeyboardVisible, latchedRootSize, isOrientationMismatchWithWindow]);

  return (
    <View
      style={styles.root}
      onLayout={handleRootLayout}
      testID="start-screen"
    >
      <View
        pointerEvents="none"
        importantForAccessibility="no-hide-descendants"
        accessibilityIgnoresInvertColors
        style={backgroundLayerStyle}
      >
        <Image
          source={START_SCREEN_BACKGROUND}
          resizeMode="cover"
          style={styles.backgroundImage}
        />
        <LinearGradient
          colors={SCRIM_COLORS}
          start={SCRIM_START}
          end={SCRIM_END}
          pointerEvents="none"
          style={StyleSheet.absoluteFill}
        />
        <LinearGradient
          colors={EDGE_VIGNETTE_COLORS}
          locations={EDGE_VIGNETTE_LOCATIONS}
          start={EDGE_START}
          end={EDGE_END}
          pointerEvents="none"
          style={StyleSheet.absoluteFill}
        />
      </View>

      <View style={styles.foregroundLayer}>
        <ScrollView
          style={styles.scrollView}
          contentContainerStyle={[
            styles.scrollContent,
            {
              paddingTop: metrics.paddingTop,
              paddingBottom: metrics.paddingBottom,
              paddingLeft: metrics.paddingLeft,
              paddingRight: metrics.paddingRight,
            },
          ]}
          showsVerticalScrollIndicator={false}
          bounces={false}
          overScrollMode="never"
          keyboardShouldPersistTaps="handled"
        >
          <AccountStatusBar
            placement="start"
            onOpenAuthModal={handleOpenAccountModal}
          />

          <View style={styles.menuStage}>
            <View
              style={[
                styles.container,
                {
                  maxWidth: metrics.containerMaxWidth,
                  gap: metrics.containerGap,
                },
              ]}
            >
              <View style={[styles.header, { gap: metrics.headerGap }]}>
                <Pressable
                  onPress={handleTitlePress}
                  accessible={false}
                  testID="start-title-secret"
                >
                  <Text
                    accessibilityRole="header"
                    maxFontSizeMultiplier={1.25}
                    testID="start-screen-title"
                    style={[
                      styles.title,
                      {
                        fontSize: metrics.titleFontSize,
                        lineHeight: metrics.titleLineHeight,
                        letterSpacing: metrics.titleLetterSpacing,
                      },
                    ]}
                  >
                    THE ABYSS
                  </Text>
                </Pressable>

                <Text
                  maxFontSizeMultiplier={1.25}
                  testID="start-screen-subtitle"
                  style={[
                    styles.subtitle,
                    {
                      fontSize: metrics.subtitleFontSize,
                      lineHeight: metrics.subtitleLineHeight,
                      letterSpacing: metrics.subtitleLetterSpacing,
                    },
                  ]}
                >
                  You were never meant to leave.
                </Text>
              </View>

              <View
                style={[styles.actions, { gap: metrics.primaryActionsGap }]}
                accessibilityLabel="Main menu options"
              >
                <Button
                  variant="primary"
                  size="lg"
                  fullWidth
                  onPress={handleStartGamePress}
                  disabled={Boolean(isLaunching || isCheckingSession)}
                  surfaceStyle={metrics.primaryButtonSurfaceStyle}
                  textStyle={metrics.primaryButtonTextStyle}
                  testID="start-game-btn"
                >
                  {isCheckingSession ? 'Checking Session...' : 'Start Game'}
                </Button>

                <View
                  style={[styles.secondaryGroup, { gap: metrics.gridRowGap }]}
                  testID="start-secondary-actions-grid"
                >
                  <View
                    style={[
                      metrics.useTwoColumnSecondary
                        ? styles.secondaryRow
                        : styles.secondaryRowStacked,
                      {
                        gap: metrics.useTwoColumnSecondary
                          ? metrics.gridColumnGap
                          : metrics.gridRowGap,
                      },
                    ]}
                  >
                    <View
                      style={
                        metrics.useTwoColumnSecondary
                          ? styles.secondaryCell
                          : styles.secondaryCellStacked
                      }
                    >
                      <Button
                        variant="secondary"
                        size="lg"
                        fullWidth
                        onPress={onLoadGame}
                        surfaceStyle={metrics.secondaryButtonSurfaceStyle}
                        textStyle={metrics.secondaryButtonTextStyle}
                        testID="start-load-game-btn"
                      >
                        Load Game
                      </Button>
                    </View>

                    <View
                      style={
                        metrics.useTwoColumnSecondary
                          ? styles.secondaryCell
                          : styles.secondaryCellStacked
                      }
                    >
                      <Button
                        variant="secondary"
                        size="lg"
                        fullWidth
                        onPress={onOpenSettings}
                        surfaceStyle={metrics.secondaryButtonSurfaceStyle}
                        textStyle={metrics.secondaryButtonTextStyle}
                        testID="start-settings-btn"
                      >
                        Settings
                      </Button>
                    </View>
                  </View>

                  <View
                    style={[
                      metrics.useTwoColumnSecondary
                        ? styles.secondaryRow
                        : styles.secondaryRowStacked,
                      {
                        gap: metrics.useTwoColumnSecondary
                          ? metrics.gridColumnGap
                          : metrics.gridRowGap,
                      },
                    ]}
                  >
                    <View
                      style={
                        metrics.useTwoColumnSecondary
                          ? styles.secondaryCell
                          : styles.secondaryCellStacked
                      }
                    >
                      <Button
                        variant="secondary"
                        size="lg"
                        fullWidth
                        onPress={onOpenHowToPlay}
                        surfaceStyle={metrics.secondaryButtonSurfaceStyle}
                        textStyle={metrics.secondaryButtonTextStyle}
                        testID="start-how-to-play-btn"
                      >
                        How to Play
                      </Button>
                    </View>

                    <View
                      style={
                        metrics.useTwoColumnSecondary
                          ? styles.secondaryCell
                          : styles.secondaryCellStacked
                      }
                    >
                      <Button
                        variant="secondary"
                        size="lg"
                        fullWidth
                        onPress={onOpenAbout}
                        surfaceStyle={metrics.secondaryButtonSurfaceStyle}
                        textStyle={metrics.secondaryButtonTextStyle}
                        testID="start-about-btn"
                      >
                        About / Credits
                      </Button>
                    </View>
                  </View>

                  <Button
                    variant="secondary"
                    size="lg"
                    fullWidth
                    onPress={onOpenEnemyCodex}
                    surfaceStyle={metrics.secondaryButtonSurfaceStyle}
                    textStyle={metrics.secondaryButtonTextStyle}
                    testID="start-enemy-codex-btn"
                  >
                    Enemy Codex
                  </Button>

                  {isDeveloperUnlocked ? (
                    <View style={styles.sandboxEntryGroup}>
                      <Button
                        variant="secondary"
                        size="lg"
                        fullWidth
                        onPress={handleOpenSandboxPress}
                        surfaceStyle={metrics.secondaryButtonSurfaceStyle}
                        textStyle={metrics.secondaryButtonTextStyle}
                        testID="start-dev-sandbox-btn"
                      >
                        Developer Sandbox
                      </Button>
                      <Text
                        style={styles.sandboxEntryHint}
                        testID="start-dev-sandbox-hint"
                      >
                        Testing Mode · Adventure saves untouched
                      </Text>
                    </View>
                  ) : null}
                </View>
              </View>
            </View>
          </View>
        </ScrollView>
      </View>

      <DeveloperAccessModal
        visible={isDevAccessModalOpen}
        onClose={handleCloseDevAccessModal}
        onAuthorized={handleDeveloperAuthorized}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    position: 'relative',
    backgroundColor: COLORS.bgDeep,
    overflow: 'hidden',
  },
  backgroundLayer: {
    position: 'absolute',
    top: 0,
    left: 0,
    overflow: 'hidden',
    zIndex: 0,
  },
  backgroundLayerFull: {
    right: 0,
    bottom: 0,
  },
  backgroundImage: {
    width: '100%',
    height: '100%',
  },
  foregroundLayer: {
    flex: 1,
    zIndex: 1,
  },
  scrollView: {
    flex: 1,
  },
  scrollContent: {
    flexGrow: 1,
    width: '100%',
    alignItems: 'center',
    gap: SPACING[2],
  },
  menuStage: {
    flexGrow: 1,
    width: '100%',
    alignItems: 'center',
    justifyContent: 'center',
  },
  container: {
    width: '100%',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: LAYOUT.zIndex.base + 1,
  },
  header: {
    width: '100%',
    alignItems: 'center',
  },
  title: {
    fontFamily: FONT_FAMILIES.display.bold,
    fontWeight: FONT_WEIGHTS.bold,
    color: COLORS.textPrimary,
    textAlign: 'center',
    textTransform: 'uppercase',
    includeFontPadding: false,
    ...SHADOWS.titleTextGlow,
  },
  subtitle: {
    fontFamily: FONT_FAMILIES.body.italic,
    fontStyle: 'italic',
    color: COLORS.textMuted,
    textAlign: 'center',
    includeFontPadding: false,
  },
  actions: {
    width: '100%',
  },
  secondaryGroup: {
    width: '100%',
  },
  secondaryRow: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'stretch',
  },
  secondaryRowStacked: {
    width: '100%',
    flexDirection: 'column',
  },
  secondaryCell: {
    flex: 1,
    minWidth: 0,
  },
  secondaryCellStacked: {
    width: '100%',
  },
  sandboxEntryGroup: {
    width: '100%',
    alignItems: 'center',
    gap: 4,
  },
  sandboxEntryHint: {
    fontFamily: FONT_FAMILIES.mono.regular,
    fontSize: 10.5,
    color: COLORS.player,
    textAlign: 'center',
    includeFontPadding: false,
  },
});

export default StartScreen;
