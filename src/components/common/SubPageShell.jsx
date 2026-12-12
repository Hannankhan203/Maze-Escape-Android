import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BackHandler,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Button from './Button';
import { useModalPortalStore } from './ModalPortal';
import { useKeyboardMetrics } from '../../hooks/useKeyboardMetrics';
import {
  COLORS,
  FONT_FAMILIES,
  FONT_WEIGHTS,
  LAYOUT,
  SPACING,
  TYPOGRAPHY,
} from '../../theme/tokens';

const ORIENTATION_WIDTH_THRESHOLD = 20;
const ROOT_LAYOUT_SETTLE_DELAY_MS = 250;

/**
 * Reusable full-screen dark industrial sub-page container for THE ABYSS.
 *
 * Renders edge-to-edge above StartScreen (or Pause context) while keeping the
 * underlying StartScreen mounted with its background and audio ambience intact.
 * Uses full-edge positioning when the keyboard is hidden, latches measured
 * pre-keyboard `onLayout` bounds while the soft keyboard is visible so Android
 * `adjustResize` never reflows or flickers the page, and yields hardware Back
 * priority to any active ModalPortal dialog.
 */
export default function SubPageShell({
  visible = true,
  title = '',
  subtitle = '',
  onBack = null,
  backLabel = 'Back',
  backDisabled = false,
  disableBackHandler = false,
  headerRight = null,
  maxContentWidth = 1040,
  scrollable = true,
  testID,
  backTestID,
  scrollTestID,
  accessibilityLabel,
  children,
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
  const portalStore = useModalPortalStore();

  const [latchedRootSize, setLatchedRootSize] = useState(null);
  const latchedRootSizeRef = useRef(null);
  const latestRootSizeRef = useRef(null);
  const rootLayoutSettleTimerRef = useRef(null);
  const isKeyboardVisibleRef = useRef(Boolean(isKeyboardVisible));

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

  useEffect(() => {
    return () => {
      clearRootLayoutSettleTimer();
    };
  }, [clearRootLayoutSettleTimer]);

  useEffect(() => {
    if (!visible) {
      clearRootLayoutSettleTimer();
      latestRootSizeRef.current = null;
      commitLatchedRootSize(null);
    }
  }, [visible, clearRootLayoutSettleTimer, commitLatchedRootSize]);

  useEffect(() => {
    const wasVisible = isKeyboardVisibleRef.current;
    isKeyboardVisibleRef.current = Boolean(isKeyboardVisible);

    if (!visible || isKeyboardVisible) {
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
  }, [
    visible,
    isKeyboardVisible,
    clearRootLayoutSettleTimer,
    commitLatchedRootSize,
  ]);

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

  const rootContainerStyle = useMemo(() => {
    if (
      isKeyboardVisible &&
      latchedRootSize &&
      !isOrientationMismatchWithWindow &&
      latchedRootSize.width > 0 &&
      latchedRootSize.height > 0
    ) {
      return [
        styles.root,
        {
          width: latchedRootSize.width,
          height: latchedRootSize.height,
        },
      ];
    }
    return [styles.root, styles.rootFull];
  }, [isKeyboardVisible, latchedRootSize, isOrientationMismatchWithWindow]);

  const handleBackPress = useCallback(() => {
    if (backDisabled) {
      return;
    }
    if (typeof onBack === 'function') {
      onBack();
    }
  }, [backDisabled, onBack]);

  useEffect(() => {
    if (!visible || Platform.OS !== 'android' || disableBackHandler) {
      return undefined;
    }

    const subscription = BackHandler.addEventListener(
      'hardwareBackPress',
      () => {
        // Yield Back priority to any active Modal confirmation or AuthModal.
        if (portalStore && portalStore.getSnapshot().length > 0) {
          return false;
        }
        if (backDisabled) {
          return true;
        }
        if (typeof onBack === 'function') {
          onBack();
          return true;
        }
        return false;
      }
    );

    return () => {
      subscription.remove();
    };
  }, [visible, disableBackHandler, portalStore, backDisabled, onBack]);

  if (!visible) {
    return null;
  }

  const isCompactHeight = stableHeight > 0 && stableHeight < 460;
  const isNarrowWidth = stableWidth > 0 && stableWidth < 480;

  const padLeft = Math.max(insetLeft, isCompactHeight ? SPACING[4] : SPACING[5]);
  const padRight = Math.max(
    insetRight,
    isCompactHeight ? SPACING[4] : SPACING[5]
  );
  const padTop = Math.max(insetTop, isCompactHeight ? SPACING[2] : SPACING[4]);
  const padBottom = Math.max(
    insetBottom,
    isCompactHeight ? SPACING[3] : SPACING[5]
  );

  return (
    <View
      style={rootContainerStyle}
      onLayout={handleRootLayout}
      pointerEvents="auto"
      accessibilityViewIsModal
      accessibilityLabel={accessibilityLabel || title || 'Sub-page'}
      testID={testID}
    >
      <View
        style={[
          styles.headerOuter,
          {
            paddingTop: padTop,
            paddingLeft: padLeft,
            paddingRight: padRight,
            paddingBottom: isCompactHeight ? SPACING[2] : SPACING[3],
          },
        ]}
      >
        <View style={[styles.headerInner, { maxWidth: maxContentWidth }]}>
          <View style={styles.heading}>
            {title ? (
              <Text
                style={[
                  styles.title,
                  isCompactHeight && styles.titleCompact,
                  isNarrowWidth && styles.titleNarrow,
                ]}
                accessibilityRole="header"
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.82}
              >
                {title}
              </Text>
            ) : null}

            {subtitle ? (
              <Text
                style={[
                  styles.subtitle,
                  isCompactHeight && styles.subtitleCompact,
                ]}
                numberOfLines={isCompactHeight ? 1 : 2}
              >
                {subtitle}
              </Text>
            ) : null}
          </View>

          <View style={styles.headerActions}>
            {headerRight}
            <Button
              variant="secondary"
              size="sm"
              onPress={handleBackPress}
              disabled={backDisabled}
              testID={backTestID}
            >
              {backLabel}
            </Button>
          </View>
        </View>
      </View>

      {scrollable ? (
        <ScrollView
          style={styles.scroll}
          contentContainerStyle={[
            styles.scrollContent,
            {
              maxWidth: maxContentWidth + padLeft + padRight,
              paddingTop: isCompactHeight ? SPACING[3] : SPACING[4],
              paddingBottom: padBottom,
              paddingLeft: padLeft,
              paddingRight: padRight,
            },
          ]}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator
          bounces={false}
          overScrollMode="never"
          testID={scrollTestID}
        >
          {children}
        </ScrollView>
      ) : (
        <View
          style={[
            styles.staticBodyOuter,
            {
              maxWidth: maxContentWidth + padLeft + padRight,
              paddingTop: isCompactHeight ? SPACING[2] : SPACING[3],
              paddingBottom: Math.max(insetBottom, isCompactHeight ? SPACING[2] : SPACING[4]),
              paddingLeft: padLeft,
              paddingRight: padRight,
            },
          ]}
          testID={scrollTestID}
        >
          {children}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    position: 'absolute',
    top: 0,
    left: 0,
    backgroundColor: 'rgba(6, 9, 15, 0.90)',
    zIndex: LAYOUT.zIndex.backdrop,
    elevation: LAYOUT.zIndex.backdrop,
  },
  rootFull: {
    right: 0,
    bottom: 0,
  },
  headerOuter: {
    width: '100%',
    borderBottomWidth: 1,
    borderBottomColor: COLORS.borderStone,
    backgroundColor: 'rgba(9, 13, 20, 0.72)',
  },
  headerInner: {
    width: '100%',
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING[3],
  },
  heading: {
    flex: 1,
    minWidth: 0,
  },
  title: {
    fontFamily: FONT_FAMILIES.display.bold,
    fontWeight: FONT_WEIGHTS.bold,
    fontSize: 24,
    lineHeight: Math.round(24 * TYPOGRAPHY.lineHeights.tight),
    letterSpacing: 1.5,
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  titleCompact: {
    fontSize: 20,
    lineHeight: Math.round(20 * TYPOGRAPHY.lineHeights.tight),
    letterSpacing: 1.2,
  },
  titleNarrow: {
    fontSize: 19,
    letterSpacing: 1.0,
  },
  subtitle: {
    marginTop: 3,
    fontFamily: FONT_FAMILIES.body.regular,
    fontWeight: FONT_WEIGHTS.regular,
    fontSize: TYPOGRAPHY.sizes.sm,
    lineHeight: Math.round(TYPOGRAPHY.sizes.sm * TYPOGRAPHY.lineHeights.snug),
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  subtitleCompact: {
    marginTop: 2,
    fontSize: 12.5,
    lineHeight: 16,
  },
  headerActions: {
    flexShrink: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING[2],
  },
  scroll: {
    flex: 1,
  },
  scrollContent: {
    width: '100%',
    alignSelf: 'center',
    flexGrow: 1,
    gap: SPACING[3],
  },
  staticBodyOuter: {
    flex: 1,
    minHeight: 0,
    width: '100%',
    alignSelf: 'center',
  },
});
