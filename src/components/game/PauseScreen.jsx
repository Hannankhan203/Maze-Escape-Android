import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BackHandler,
  Image,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import AccountStatusBar from '../auth/AccountStatusBar';
import Button from '../common/Button';
import Modal from '../common/Modal';
import { useModalPortalStore } from '../common/ModalPortal';
import SaveLoadView from '../saves/SaveLoadView';
import SettingsView from '../settings/SettingsView';
import AbilitiesContent from './AbilitiesContent';
import { AboutContent } from './AboutView';
import { HowToPlayContent } from './HowToPlayView';
import { useKeyboardMetrics } from '../../hooks/useKeyboardMetrics';
import { MAX_FLARE_AMMO } from '../../game/mechanics/flareGunConfig';
import {
  COLORS,
  FONT_FAMILIES,
  LAYOUT,
  RADII,
  SPACING,
  TYPOGRAPHY,
  getStartScreenBackgroundAsset,
} from '../../theme/tokens';

const PAUSE_BACKGROUND_ASSET = getStartScreenBackgroundAsset();
const ORIENTATION_WIDTH_THRESHOLD = 20;
const ROOT_LAYOUT_SETTLE_DELAY_MS = 250;

const PAUSE_SCRIM_COLORS = [COLORS.pauseScrimTop, COLORS.pauseScrimBottom];
const PAUSE_SCRIM_START = { x: 0.5, y: 0 };
const PAUSE_SCRIM_END = { x: 0.5, y: 1 };

const PAUSE_EDGE_VIGNETTE_COLORS = [
  'rgba(5, 7, 11, 0.42)',
  COLORS.scrimClear,
  'rgba(5, 7, 11, 0.42)',
];
const PAUSE_EDGE_VIGNETTE_LOCATIONS = [0, 0.5, 1];
const PAUSE_EDGE_START = { x: 0, y: 0.5 };
const PAUSE_EDGE_END = { x: 1, y: 0.5 };

export const PAUSE_VIEWS = Object.freeze({
  MENU: 'menu',
  SAVE_GAME: 'save-game',
  LOAD_GAME: 'load-game',
  ABILITIES: 'abilities',
  SETTINGS: 'settings',
  HOW_TO_PLAY: 'how-to-play',
  ABOUT: 'about',
});

const PAUSE_PAGE_META = Object.freeze({
  [PAUSE_VIEWS.SAVE_GAME]: Object.freeze({
    title: 'SAVE GAME',
    subtitle: 'Save your current progress to one of 5 manual cloud slots',
  }),
  [PAUSE_VIEWS.LOAD_GAME]: Object.freeze({
    title: 'LOAD GAME',
    subtitle: 'Restore progress from your autosave or a manual cloud save',
  }),
  [PAUSE_VIEWS.ABILITIES]: Object.freeze({
    title: 'ABILITIES REFERENCE',
    subtitle: 'Collectibles, active effects & equipment overview',
  }),
  [PAUSE_VIEWS.SETTINGS]: Object.freeze({
    title: 'SETTINGS',
    subtitle: 'Preferences apply immediately and persist across sessions',
  }),
  [PAUSE_VIEWS.HOW_TO_PLAY]: Object.freeze({
    title: 'HOW TO PLAY',
    subtitle: 'Surviving the Abandoned Underground Facility',
  }),
  [PAUSE_VIEWS.ABOUT]: Object.freeze({
    title: 'ABOUT / CREDITS',
    subtitle: 'The Abyss — Abandoned Underground Facility',
  }),
});

/**
 * Complete Native Android Pause Screen for THE ABYSS.
 *
 * Faithfully reproduces reference/web-pause-screen/source/src/components/game/PauseScreen.jsx
 * over the mounted frozen 3D gameplay viewport (`zIndex: 35`):
 * - Full-screen overlay with bundled background image, dark gradient scrim,
 *   and bottom emerald atmospheric glow layer.
 * - Root menu with AccountStatusBar (`placement="pause"`), GAME PAUSED /
 *   Labyrinth Paused header, responsive 2-col (`>= 480dp`) / 1-col (`< 480dp`)
 *   action grid, sandbox actions (when applicable), and full-width primary
 *   Resume button.
 * - Full-screen native page navigation hosting all 6 documented sub-views:
 *   Save Game, Load Game, Abilities Reference, Settings, How to Play, About,
 *   visually and structurally consistent with Start Screen's SubPageShell.
 * - Native Android BackHandler priority chain (yields to ModalPortal dialogs
 *   like AuthModal and confirmations, blocks during in-flight cloud saves,
 *   returns from sub-views to root menu, then resumes gameplay).
 */
function PauseScreen({
  isOpen,
  visible,
  onResume = null,
  onRestart = null,
  onMainMenu = null,
  onReturnToMenu = null,
  isSandbox = false,
  onRestartNewSeed = null,
  onReturnToSandbox = null,
  onOpenAuthModal = null,
  // Gameplay & Abilities state
  inventory = {},
  activeEffects = {},
  keysCollected = 0,
  totalKeys = 0,
  shardsCollected = 0,
  totalShards = 0,
  flareAmmo = 0,
  maxFlareAmmo = MAX_FLARE_AMMO,
  objectivesEnabled = true,
  // Cloud Save & Restoration props
  gameState = null,
  elapsedMs = 0,
  savedBaseline = null,
  hasUnsavedProgress = false,
  getSaveSnapshot = null,
  restorationAdapters = null,
  onSaveCompleted = null,
  onLoadCompleted = null,
  autosaveController = null,
  onMarkManualSaveBaseline = null,
  onMarkRestoredSaveBaseline = null,
}) {
  const isVisible = Boolean(isOpen !== undefined ? isOpen : visible);
  const resolvedMainMenu = onMainMenu || onReturnToMenu || null;

  const insets = useSafeAreaInsets();
  const {
    windowWidth,
    windowHeight,
    stableWidth,
    stableHeight,
    isKeyboardVisible,
  } = useKeyboardMetrics();
  const portalStore = useModalPortalStore();

  const [activeView, setActiveView] = useState(PAUSE_VIEWS.MENU);
  const [isSaveLoadBusy, setIsSaveLoadBusy] = useState(false);
  const [isRestartBusy, setIsRestartBusy] = useState(false);
  const [confirmDialog, setConfirmDialog] = useState(null); // 'restart' | 'main-menu' | null
  const [latchedRootSize, setLatchedRootSize] = useState(null);
  const latchedRootSizeRef = useRef(null);
  const latestRootSizeRef = useRef(null);
  const rootLayoutSettleTimerRef = useRef(null);
  const subPageScrollRef = useRef(null);
  const isRestartBusyRef = useRef(false);
  const restartBusyTimerRef = useRef(null);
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

  const clearRestartBusy = useCallback(() => {
    if (restartBusyTimerRef.current !== null) {
      clearTimeout(restartBusyTimerRef.current);
      restartBusyTimerRef.current = null;
    }
    isRestartBusyRef.current = false;
    setIsRestartBusy(false);
  }, []);

  useEffect(() => clearRestartBusy, [clearRestartBusy]);
  useEffect(() => clearRootLayoutSettleTimer, [clearRootLayoutSettleTimer]);

  // Always reset to root Pause Menu whenever Pause closes
  useEffect(() => {
    if (!isVisible) {
      clearRestartBusy();
      clearRootLayoutSettleTimer();
      setActiveView(PAUSE_VIEWS.MENU);
      setIsSaveLoadBusy(false);
      setConfirmDialog(null);
      latestRootSizeRef.current = null;
      commitLatchedRootSize(null);
    }
  }, [
    clearRestartBusy,
    clearRootLayoutSettleTimer,
    commitLatchedRootSize,
    isVisible,
  ]);

  useEffect(() => {
    const wasVisible = isKeyboardVisibleRef.current;
    isKeyboardVisibleRef.current = Boolean(isKeyboardVisible);

    if (!isVisible || isKeyboardVisible) {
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
    isVisible,
    isKeyboardVisible,
    clearRootLayoutSettleTimer,
    commitLatchedRootSize,
  ]);

  // Reset sub-page scroll offset cleanly whenever switching between subviews
  useEffect(() => {
    if (
      activeView !== PAUSE_VIEWS.MENU &&
      activeView !== PAUSE_VIEWS.SETTINGS &&
      subPageScrollRef.current &&
      typeof subPageScrollRef.current.scrollTo === 'function'
    ) {
      subPageScrollRef.current.scrollTo({ y: 0, animated: false });
    }
  }, [activeView]);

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

  const handleOpenSubView = useCallback(
    (targetView) => {
      if (isSaveLoadBusy || !targetView || targetView === PAUSE_VIEWS.MENU) {
        return;
      }
      setConfirmDialog(null);
      setActiveView((prev) => (prev === targetView ? prev : targetView));
    },
    [isSaveLoadBusy]
  );

  const handleBackToMenu = useCallback(() => {
    if (isSaveLoadBusy) return;
    setActiveView((prev) =>
      prev === PAUSE_VIEWS.MENU ? prev : PAUSE_VIEWS.MENU
    );
  }, [isSaveLoadBusy]);

  const handleSaveLoadModeChange = useCallback((nextMode) => {
    setActiveView((prev) => {
      if (prev !== PAUSE_VIEWS.SAVE_GAME && prev !== PAUSE_VIEWS.LOAD_GAME) {
        return prev;
      }
      return nextMode === 'save'
        ? PAUSE_VIEWS.SAVE_GAME
        : PAUSE_VIEWS.LOAD_GAME;
    });
  }, []);

  const triggerRestartAction = useCallback(
    (actionFn) => {
      if (
        typeof actionFn !== 'function' ||
        isSaveLoadBusy ||
        isRestartBusyRef.current
      ) {
        return;
      }
      isRestartBusyRef.current = true;
      setIsRestartBusy(true);
      if (restartBusyTimerRef.current !== null) {
        clearTimeout(restartBusyTimerRef.current);
      }
      restartBusyTimerRef.current = setTimeout(() => {
        restartBusyTimerRef.current = null;
        isRestartBusyRef.current = false;
        setIsRestartBusy(false);
      }, 1500);

      try {
        const result = actionFn();
        if (result && typeof result.catch === 'function') {
          result.catch(() => {
            clearRestartBusy();
          });
        }
      } catch (err) {
        clearRestartBusy();
        throw err;
      }
    },
    [clearRestartBusy, isSaveLoadBusy]
  );

  const handleRequestRestart = useCallback(() => {
    if (
      typeof onRestart !== 'function' ||
      isSaveLoadBusy ||
      isRestartBusyRef.current
    ) {
      return;
    }
    if (hasUnsavedProgress && !isSandbox) {
      setConfirmDialog('restart');
      return;
    }
    triggerRestartAction(onRestart);
  }, [hasUnsavedProgress, isSandbox, isSaveLoadBusy, onRestart, triggerRestartAction]);

  const handleConfirmRestart = useCallback(() => {
    if (isSaveLoadBusy || isRestartBusyRef.current) {
      return;
    }
    setConfirmDialog(null);
    triggerRestartAction(onRestart);
  }, [isSaveLoadBusy, onRestart, triggerRestartAction]);

  const handleRequestRestartNewSeed = useCallback(() => {
    triggerRestartAction(onRestartNewSeed);
  }, [onRestartNewSeed, triggerRestartAction]);

  const handleRequestMainMenu = useCallback(() => {
    if (typeof resolvedMainMenu !== 'function') return;
    if (hasUnsavedProgress && !isSandbox) {
      setConfirmDialog('main-menu');
      return;
    }
    resolvedMainMenu();
  }, [hasUnsavedProgress, isSandbox, resolvedMainMenu]);

  const handleConfirmMainMenu = useCallback(() => {
    setConfirmDialog(null);
    if (typeof resolvedMainMenu === 'function') {
      resolvedMainMenu();
    }
  }, [resolvedMainMenu]);

  const handleSaveFromConfirm = useCallback(() => {
    setConfirmDialog(null);
    setActiveView(PAUSE_VIEWS.SAVE_GAME);
  }, []);

  const handleLoadCompletedFromPause = useCallback(
    (restoredPayload) => {
      setActiveView(PAUSE_VIEWS.MENU);
      if (typeof onLoadCompleted === 'function') {
        onLoadCompleted(restoredPayload);
      }
    },
    [onLoadCompleted]
  );

  // Android Hardware Back Button Priority Chain:
  // 1. Yield to any ModalPortal overlay (AuthModal, Save/Load confirms, Settings Reset, Pause confirms)
  // 2. Block navigation while a Firestore save/load/delete operation is in flight
  // 3. Return from any Pause sub-view back to the Pause root menu
  // 4. Resume gameplay from the Pause root menu
  useEffect(() => {
    if (!isVisible || Platform.OS !== 'android') return undefined;

    const subscription = BackHandler.addEventListener(
      'hardwareBackPress',
      () => {
        if (portalStore && portalStore.getSnapshot().length > 0) {
          return false;
        }
        if (isSaveLoadBusy) {
          return true;
        }
        if (activeView !== PAUSE_VIEWS.MENU) {
          setActiveView(PAUSE_VIEWS.MENU);
          return true;
        }
        if (typeof onResume === 'function') {
          onResume();
        }
        return true;
      }
    );

    return () => {
      subscription.remove();
    };
  }, [isVisible, portalStore, isSaveLoadBusy, activeView, onResume]);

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

  if (!isVisible) {
    return null;
  }

  const safeWidth = stableWidth > 0 ? stableWidth : 800;
  const safeHeight = stableHeight > 0 ? stableHeight : 400;
  const isTwoColumnGrid = safeWidth >= 480;
  const isCompactHeight = safeHeight <= 500;
  const isVeryCompactHeight = safeHeight <= 420;
  const isUltraCompactHeight = safeHeight <= 360;
  const isSubPageCompactHeight = safeHeight < 460;
  const isSubPageNarrowWidth = safeWidth < 480;

  const padTop = Math.max(insets.top, isVeryCompactHeight ? 8 : 14);
  const padBottom = Math.max(insets.bottom, isVeryCompactHeight ? 8 : 14);
  const padLeft = Math.max(insets.left, 14);
  const padRight = Math.max(insets.right, 14);

  // Full-screen sub-page safe-area insets matching SubPageShell.jsx
  const subPagePadTop = Math.max(
    insets.top,
    isSubPageCompactHeight ? SPACING[2] : SPACING[4]
  );
  const subPagePadBottom = Math.max(
    insets.bottom,
    isSubPageCompactHeight ? SPACING[3] : SPACING[5]
  );
  const subPagePadLeft = Math.max(
    insets.left,
    isSubPageCompactHeight ? SPACING[4] : SPACING[5]
  );
  const subPagePadRight = Math.max(
    insets.right,
    isSubPageCompactHeight ? SPACING[4] : SPACING[5]
  );

  const titleFontSize = isUltraCompactHeight
    ? 22
    : isVeryCompactHeight
      ? 26
      : isCompactHeight
        ? 32
        : 38;
  const buttonSize = isVeryCompactHeight ? 'sm' : 'md';
  const resumeSize = isVeryCompactHeight ? 'md' : 'lg';

  const isSubPage = activeView !== PAUSE_VIEWS.MENU;
  const pageMeta = isSubPage ? PAUSE_PAGE_META[activeView] : null;
  const isSettingsSubPage = activeView === PAUSE_VIEWS.SETTINGS;

  // Ordered secondary menu actions matching web PauseScreen.jsx
  const secondaryActions = [
    {
      key: 'save-game',
      label: 'Save Game',
      onPress: () => handleOpenSubView(PAUSE_VIEWS.SAVE_GAME),
      testID: 'pause-save-btn',
    },
    {
      key: 'load-game',
      label: 'Load Game',
      onPress: () => handleOpenSubView(PAUSE_VIEWS.LOAD_GAME),
      testID: 'pause-load-btn',
    },
    {
      key: 'abilities',
      label: 'Abilities',
      onPress: () => handleOpenSubView(PAUSE_VIEWS.ABILITIES),
      testID: 'pause-abilities-btn',
    },
    {
      key: 'settings',
      label: 'Settings',
      onPress: () => handleOpenSubView(PAUSE_VIEWS.SETTINGS),
      testID: 'pause-settings-btn',
    },
    {
      key: 'how-to-play',
      label: 'How to Play',
      onPress: () => handleOpenSubView(PAUSE_VIEWS.HOW_TO_PLAY),
      testID: 'pause-how-to-play-btn',
    },
    {
      key: 'about',
      label: 'About / Credits',
      onPress: () => handleOpenSubView(PAUSE_VIEWS.ABOUT),
      testID: 'pause-about-btn',
    },
    {
      key: 'restart',
      label: isSandbox ? 'Restart (Same Seed)' : 'Restart',
      onPress: handleRequestRestart,
      disabled: typeof onRestart !== 'function' || isSaveLoadBusy || isRestartBusy,
      testID: 'pause-restart-btn',
    },
  ];

  if (isSandbox && typeof onRestartNewSeed === 'function') {
    secondaryActions.push({
      key: 'restart-new-seed',
      label: 'Restart (New Seed)',
      onPress: handleRequestRestartNewSeed,
      disabled: isSaveLoadBusy || isRestartBusy,
      testID: 'pause-restart-new-seed-btn',
    });
  }

  if (isSandbox && typeof onReturnToSandbox === 'function') {
    secondaryActions.push({
      key: 'sandbox-config',
      label: 'Sandbox Config',
      onPress: onReturnToSandbox,
      testID: 'pause-sandbox-config-btn',
    });
  }

  secondaryActions.push({
    key: 'main-menu',
    label: 'Main Menu',
    onPress: handleRequestMainMenu,
    disabled: typeof resolvedMainMenu !== 'function',
    testID: 'pause-main-menu-btn',
  });

  const actionRows = [];
  if (isTwoColumnGrid) {
    for (let i = 0; i < secondaryActions.length; i += 2) {
      actionRows.push(secondaryActions.slice(i, i + 2));
    }
  } else {
    for (let i = 0; i < secondaryActions.length; i += 1) {
      actionRows.push([secondaryActions[i]]);
    }
  }

  const dialogMaxWidth = Math.min(440, Math.max(260, safeWidth - padLeft - padRight));

  return (
    <View
      collapsable={false}
      pointerEvents="auto"
      accessibilityViewIsModal
      accessibilityLabel="Game Paused"
      onLayout={handleRootLayout}
      style={styles.overlayRoot}
      testID="pause-screen-overlay"
    >
      {/* Layer 1: Isolated Full-Bleed Background, Dark Scrim & Atmospheric Glow */}
      <View
        collapsable={false}
        pointerEvents="none"
        importantForAccessibility="no-hide-descendants"
        accessibilityIgnoresInvertColors
        style={backgroundLayerStyle}
        testID="pause-background-layer"
      >
        <Image
          source={PAUSE_BACKGROUND_ASSET}
          resizeMode="cover"
          style={styles.backgroundImage}
          accessible={false}
        />

        {/* Dark Vertical Scrim Gradient (0.76 -> 0.90) */}
        <LinearGradient
          colors={PAUSE_SCRIM_COLORS}
          start={PAUSE_SCRIM_START}
          end={PAUSE_SCRIM_END}
          pointerEvents="none"
          style={styles.scrimGradient}
        />

        {/* Subtle Horizontal Edge Vignette (matching StartScreen treatment) */}
        <LinearGradient
          colors={PAUSE_EDGE_VIGNETTE_COLORS}
          locations={PAUSE_EDGE_VIGNETTE_LOCATIONS}
          start={PAUSE_EDGE_START}
          end={PAUSE_EDGE_END}
          pointerEvents="none"
          style={styles.scrimGradient}
        />

        {/* Emerald (Bottom 88%) Atmospheric Glow */}
        <View
          collapsable={false}
          pointerEvents="none"
          style={styles.atmosphericLayer}
        >
          <View
            style={[
              styles.emeraldHaloOuter,
              {
                width: Math.max(380, safeWidth * 0.76),
                height: Math.max(200, safeHeight * 0.56),
                bottom: -Math.max(50, safeHeight * 0.2),
              },
            ]}
          />
          <View
            style={[
              styles.emeraldHaloCore,
              {
                width: Math.max(240, safeWidth * 0.44),
                height: Math.max(110, safeHeight * 0.3),
                bottom: -Math.max(20, safeHeight * 0.06),
              },
            ]}
          />
        </View>
      </View>

      {/* Layer 2: Isolated Foreground Pause Content (strictly above background & scrim) */}
      <View
        collapsable={false}
        style={styles.foregroundLayer}
        testID="pause-foreground-layer"
      >
        {!isSubPage ? (
          <ScrollView
            style={styles.menuScroll}
            contentContainerStyle={[
              styles.menuScrollContent,
              {
                paddingTop: padTop,
                paddingBottom: padBottom,
                paddingLeft: padLeft,
                paddingRight: padRight,
              },
            ]}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            bounces={false}
            overScrollMode="never"
            testID="pause-menu-scroll"
          >
            {/* Top Account Status Area (root menu only) */}
            <View style={styles.accountBarWrap}>
              <AccountStatusBar
                placement="pause"
                onOpenAuthModal={onOpenAuthModal}
              />
            </View>

            <View
              style={[
                styles.menuCenterWrap,
                isVeryCompactHeight && styles.menuCenterWrapCompact,
              ]}
            >
              {/* Header */}
              <View
                style={[
                  styles.headerBlock,
                  isVeryCompactHeight && styles.headerBlockCompact,
                ]}
              >
                <Text
                  style={styles.brandMark}
                  numberOfLines={1}
                  maxFontSizeMultiplier={1.25}
                  testID="pause-brand"
                >
                  THE ABYSS
                </Text>
                <Text
                  style={[
                    styles.title,
                    {
                      fontSize: titleFontSize,
                      lineHeight: Math.round(titleFontSize * 1.12),
                    },
                  ]}
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.85}
                  maxFontSizeMultiplier={1.25}
                  accessibilityRole="header"
                  testID="pause-title"
                >
                  GAME PAUSED
                </Text>
                <Text
                  style={[
                    styles.subtitle,
                    isVeryCompactHeight && styles.subtitleCompact,
                  ]}
                  numberOfLines={1}
                  maxFontSizeMultiplier={1.25}
                  testID="pause-subtitle"
                >
                  Labyrinth Paused
                </Text>
              </View>

              {/* Responsive Action Grid */}
              <View
                style={[
                  styles.actionsContainer,
                  isVeryCompactHeight && styles.actionsContainerCompact,
                ]}
                testID="pause-actions-grid"
              >
                {actionRows.map((row) => (
                  <View
                    key={row.map((item) => item.key).join('-')}
                    style={styles.actionRow}
                  >
                    {row.map((action) => (
                      <View key={action.key} style={styles.actionCell}>
                        <Button
                          variant="secondary"
                          size={buttonSize}
                          fullWidth
                          disabled={action.disabled}
                          onPress={action.onPress}
                          surfaceStyle={styles.pauseSecondaryButton}
                          testID={action.testID}
                        >
                          {action.label}
                        </Button>
                      </View>
                    ))}
                    {isTwoColumnGrid && row.length === 1 ? (
                      <View style={styles.actionCell} />
                    ) : null}
                  </View>
                ))}

                {/* Full-Width Primary Resume CTA */}
                <View style={styles.resumeRow}>
                  <Button
                    variant="primary"
                    size={resumeSize}
                    fullWidth
                    onPress={onResume}
                    disabled={typeof onResume !== 'function'}
                    testID="pause-resume-btn"
                  >
                    Resume
                  </Button>
                </View>
              </View>
            </View>
          </ScrollView>
        ) : (
          <View
            collapsable={false}
            style={styles.subPageScreen}
            accessibilityLabel={pageMeta?.title || 'Pause Sub-page'}
            testID={`pause-subpage-${activeView}`}
          >
            {/* Full-Width Edge-to-Edge Sub-Page Header (matching Start Screen SubPageShell) */}
            <View
              style={[
                styles.subPageHeaderOuter,
                {
                  paddingTop: subPagePadTop,
                  paddingLeft: subPagePadLeft,
                  paddingRight: subPagePadRight,
                  paddingBottom: isSubPageCompactHeight
                    ? SPACING[2]
                    : SPACING[3],
                },
              ]}
            >
              <View
                style={[
                  styles.subPageHeaderInner,
                  { maxWidth: LAYOUT.subPageMaxWidth },
                ]}
              >
                <View style={styles.subPageHeading}>
                  <Text
                    style={[
                      styles.subPageTitle,
                      isSubPageCompactHeight && styles.subPageTitleCompact,
                      isSubPageNarrowWidth && styles.subPageTitleNarrow,
                    ]}
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    minimumFontScale={0.82}
                    accessibilityRole="header"
                    testID="pause-subpage-title"
                  >
                    {pageMeta?.title || 'PAUSED'}
                  </Text>
                  {pageMeta?.subtitle ? (
                    <Text
                      style={[
                        styles.subPageSubtitle,
                        isSubPageCompactHeight && styles.subPageSubtitleCompact,
                      ]}
                      numberOfLines={isSubPageCompactHeight ? 1 : 2}
                      testID="pause-subpage-subtitle"
                    >
                      {pageMeta.subtitle}
                    </Text>
                  ) : null}
                </View>

                <View style={styles.subPageHeaderActions}>
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={isSaveLoadBusy}
                    onPress={handleBackToMenu}
                    testID="pause-subpage-back-btn"
                  >
                    Back
                  </Button>
                </View>
              </View>
            </View>

            {/* Full-Screen Sub-Page Body */}
            {isSettingsSubPage ? (
              <View
                style={[
                  styles.subPageFixedBody,
                  {
                    maxWidth:
                      LAYOUT.subPageMaxWidth + subPagePadLeft + subPagePadRight,
                    paddingTop: isSubPageCompactHeight
                      ? SPACING[2]
                      : SPACING[3],
                    paddingBottom: Math.max(
                      insets.bottom,
                      isSubPageCompactHeight ? SPACING[2] : SPACING[4]
                    ),
                    paddingLeft: subPagePadLeft,
                    paddingRight: subPagePadRight,
                  },
                ]}
                testID="pause-subpage-settings-body"
              >
                <SettingsView
                  visible
                  isEmbedded
                  onClose={handleBackToMenu}
                />
              </View>
            ) : (
              <ScrollView
                ref={subPageScrollRef}
                style={styles.subPageScroll}
                contentContainerStyle={[
                  styles.subPageScrollContent,
                  {
                    maxWidth:
                      LAYOUT.subPageMaxWidth + subPagePadLeft + subPagePadRight,
                    paddingTop: isSubPageCompactHeight
                      ? SPACING[3]
                      : SPACING[4],
                    paddingBottom: subPagePadBottom,
                    paddingLeft: subPagePadLeft,
                    paddingRight: subPagePadRight,
                  },
                ]}
                showsVerticalScrollIndicator
                keyboardShouldPersistTaps="handled"
                bounces={false}
                overScrollMode="never"
                testID="pause-subpage-scroll"
              >
                {(activeView === PAUSE_VIEWS.SAVE_GAME ||
                  activeView === PAUSE_VIEWS.LOAD_GAME) ? (
                  <SaveLoadView
                    visible
                    isEmbedded
                    mode={
                      activeView === PAUSE_VIEWS.SAVE_GAME ? 'save' : 'load'
                    }
                    isSandbox={isSandbox}
                    onClose={handleBackToMenu}
                    onOpenAuthModal={onOpenAuthModal}
                    isPlaying
                    gameState={gameState}
                    elapsedMs={elapsedMs}
                    savedBaseline={savedBaseline}
                    getSaveSnapshot={getSaveSnapshot}
                    restorationAdapters={restorationAdapters}
                    onSaveCompleted={onSaveCompleted}
                    onLoadCompleted={handleLoadCompletedFromPause}
                    autosaveController={autosaveController}
                    onMarkManualSaveBaseline={onMarkManualSaveBaseline}
                    onMarkRestoredSaveBaseline={onMarkRestoredSaveBaseline}
                    onBusyChange={setIsSaveLoadBusy}
                    onModeChange={handleSaveLoadModeChange}
                  />
                ) : null}

                {activeView === PAUSE_VIEWS.ABILITIES ? (
                  <AbilitiesContent
                    inventory={inventory}
                    activeEffects={activeEffects}
                    keysCollected={keysCollected}
                    totalKeys={totalKeys}
                    shardsCollected={shardsCollected}
                    totalShards={totalShards}
                    flareAmmo={flareAmmo}
                    maxFlareAmmo={maxFlareAmmo}
                    objectivesEnabled={objectivesEnabled}
                  />
                ) : null}

                {activeView === PAUSE_VIEWS.HOW_TO_PLAY ? (
                  <HowToPlayContent compact={isSubPageCompactHeight} />
                ) : null}

                {activeView === PAUSE_VIEWS.ABOUT ? (
                  <AboutContent compact={isSubPageCompactHeight} />
                ) : null}
              </ScrollView>
            )}
          </View>
        )}
      </View>

      {/* Confirmation Dialogs via ModalPortal (zIndex: 50 above Pause zIndex: 35) */}
      {confirmDialog === 'restart' ? (
        <Modal
          visible
          onClose={() => setConfirmDialog(null)}
          title="RESTART SECTOR?"
          subtitle="Unsaved progress from your current run will be reset"
          size="md"
          maxWidth={dialogMaxWidth}
          footer={
            <View style={styles.confirmFooter}>
              <Button
                variant="secondary"
                size="sm"
                onPress={() => setConfirmDialog(null)}
                testID="pause-restart-cancel-btn"
              >
                Cancel
              </Button>
              <Button
                variant="secondary"
                size="sm"
                onPress={handleSaveFromConfirm}
                testID="pause-restart-save-btn"
              >
                Save Game
              </Button>
              <Button
                variant="danger"
                size="sm"
                disabled={typeof onRestart !== 'function' || isSaveLoadBusy || isRestartBusy}
                onPress={handleConfirmRestart}
                testID="pause-restart-confirm-btn"
              >
                Restart
              </Button>
            </View>
          }
          accessibilityLabel="Confirm Restart Sector"
          testID="pause-restart-confirm-modal"
        >
          <View style={styles.confirmBox}>
            <Text style={styles.confirmBody}>
              Restarting resets your current position, timer, stamina, and Flare
              Gun load to the beginning of this sector. Save your run first or
              restart now?
            </Text>
          </View>
        </Modal>
      ) : null}

      {confirmDialog === 'main-menu' ? (
        <Modal
          visible
          onClose={() => setConfirmDialog(null)}
          title="RETURN TO MAIN MENU?"
          subtitle="Unsaved campaign progress will be discarded"
          size="md"
          maxWidth={dialogMaxWidth}
          footer={
            <View style={styles.confirmFooter}>
              <Button
                variant="secondary"
                size="sm"
                onPress={() => setConfirmDialog(null)}
                testID="pause-main-menu-cancel-btn"
              >
                Cancel
              </Button>
              <Button
                variant="secondary"
                size="sm"
                onPress={handleSaveFromConfirm}
                testID="pause-main-menu-save-btn"
              >
                Save Game
              </Button>
              <Button
                variant="danger"
                size="sm"
                onPress={handleConfirmMainMenu}
                testID="pause-main-menu-confirm-btn"
              >
                Main Menu
              </Button>
            </View>
          }
          accessibilityLabel="Confirm Return to Main Menu"
          testID="pause-main-menu-confirm-modal"
        >
          <View style={styles.confirmBox}>
            <Text style={styles.confirmBody}>
              Leaving the facility now will discard unsaved progress from your
              current session. Would you like to save first or return to the
              Start Screen?
            </Text>
          </View>
        </Modal>
      ) : null}
    </View>
  );
}

const MemoizedPauseScreen = memo(PauseScreen);
MemoizedPauseScreen.displayName = 'PauseScreen';

export default MemoizedPauseScreen;

const styles = StyleSheet.create({
  overlayRoot: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    width: '100%',
    height: '100%',
    zIndex: LAYOUT.zIndex.pause,
    elevation: LAYOUT.zIndex.pause,
    backgroundColor: COLORS.pauseBaseBg,
    overflow: 'hidden',
  },
  backgroundLayer: {
    position: 'absolute',
    top: 0,
    left: 0,
    overflow: 'hidden',
    zIndex: 0,
    elevation: 0,
  },
  backgroundLayerFull: {
    right: 0,
    bottom: 0,
  },
  backgroundImage: {
    width: '100%',
    height: '100%',
  },
  scrimGradient: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    width: '100%',
    height: '100%',
    zIndex: 1,
  },
  atmosphericLayer: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    width: '100%',
    height: '100%',
    alignItems: 'center',
    overflow: 'hidden',
    zIndex: 2,
  },
  emeraldHaloOuter: {
    position: 'absolute',
    borderRadius: 9999,
    backgroundColor: COLORS.pauseGlowEmeraldSoft,
  },
  emeraldHaloCore: {
    position: 'absolute',
    borderRadius: 9999,
    backgroundColor: COLORS.pauseGlowEmerald,
  },
  foregroundLayer: {
    flex: 1,
    width: '100%',
    height: '100%',
    position: 'relative',
    zIndex: 2,
    elevation: 2,
    shadowColor: 'transparent',
  },
  menuScroll: {
    flex: 1,
    width: '100%',
  },
  menuScrollContent: {
    flexGrow: 1,
    width: '100%',
    alignItems: 'center',
    gap: SPACING[2],
  },
  accountBarWrap: {
    width: '100%',
    maxWidth: 640,
    alignItems: 'center',
    flexShrink: 0,
  },
  menuCenterWrap: {
    flexGrow: 1,
    width: '100%',
    alignItems: 'center',
    justifyContent: 'center',
    gap: SPACING[4],
    paddingVertical: SPACING[2],
  },
  menuCenterWrapCompact: {
    gap: SPACING[2],
    paddingVertical: SPACING[1],
  },
  headerBlock: {
    alignItems: 'center',
    gap: 3,
  },
  headerBlockCompact: {
    gap: 2,
  },
  brandMark: {
    fontFamily: FONT_FAMILIES.mono.semiBold,
    fontSize: TYPOGRAPHY.sizes.xs,
    lineHeight: 15,
    letterSpacing: 2.8,
    textTransform: 'uppercase',
    color: COLORS.textSecondary,
    textAlign: 'center',
    includeFontPadding: false,
  },
  title: {
    fontFamily: FONT_FAMILIES.display.bold,
    letterSpacing: 3.4,
    textTransform: 'uppercase',
    color: COLORS.textPrimary,
    textAlign: 'center',
    textShadowColor: COLORS.pauseTitleGlow,
    textShadowOffset: { width: 0, height: 0 },
    textShadowRadius: 18,
    includeFontPadding: false,
  },
  subtitle: {
    fontFamily: FONT_FAMILIES.body.medium,
    fontSize: TYPOGRAPHY.sizes.sm,
    letterSpacing: 1.4,
    textTransform: 'uppercase',
    color: COLORS.textSecondary,
    textAlign: 'center',
    includeFontPadding: false,
  },
  subtitleCompact: {
    fontSize: TYPOGRAPHY.sizes.xs,
    letterSpacing: 1.2,
  },
  actionsContainer: {
    width: '100%',
    maxWidth: LAYOUT.pauseActionsMaxWidth,
    gap: 10,
  },
  actionsContainerCompact: {
    gap: 8,
  },
  actionRow: {
    flexDirection: 'row',
    width: '100%',
    gap: 10,
  },
  actionCell: {
    flex: 1,
    minWidth: 0,
  },
  pauseSecondaryButton: {
    backgroundColor: COLORS.pauseButtonBg,
    borderColor: COLORS.pausePanelBorder,
  },
  resumeRow: {
    width: '100%',
    marginTop: 4,
  },
  subPageScreen: {
    flex: 1,
    width: '100%',
    height: '100%',
    backgroundColor: 'rgba(6, 9, 15, 0.88)',
  },
  subPageHeaderOuter: {
    width: '100%',
    borderBottomWidth: 1,
    borderBottomColor: COLORS.borderStone,
    backgroundColor: 'rgba(9, 13, 20, 0.78)',
  },
  subPageHeaderInner: {
    width: '100%',
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING[3],
  },
  subPageHeading: {
    flex: 1,
    minWidth: 0,
  },
  subPageTitle: {
    fontFamily: FONT_FAMILIES.display.bold,
    fontSize: 24,
    lineHeight: Math.round(24 * TYPOGRAPHY.lineHeights.tight),
    letterSpacing: 1.5,
    textTransform: 'uppercase',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  subPageTitleCompact: {
    fontSize: 20,
    lineHeight: Math.round(20 * TYPOGRAPHY.lineHeights.tight),
    letterSpacing: 1.2,
  },
  subPageTitleNarrow: {
    fontSize: 19,
    letterSpacing: 1.0,
  },
  subPageSubtitle: {
    marginTop: 3,
    fontFamily: FONT_FAMILIES.body.regular,
    fontSize: TYPOGRAPHY.sizes.sm,
    lineHeight: Math.round(TYPOGRAPHY.sizes.sm * TYPOGRAPHY.lineHeights.snug),
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  subPageSubtitleCompact: {
    marginTop: 2,
    fontSize: 12.5,
    lineHeight: 16,
  },
  subPageHeaderActions: {
    flexShrink: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING[2],
  },
  subPageFixedBody: {
    flex: 1,
    minHeight: 0,
    width: '100%',
    alignSelf: 'center',
  },
  subPageScroll: {
    flex: 1,
    minHeight: 0,
    width: '100%',
  },
  subPageScrollContent: {
    width: '100%',
    alignSelf: 'center',
    flexGrow: 1,
    gap: SPACING[3],
  },
  confirmFooter: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'flex-end',
    gap: SPACING[2],
  },
  confirmBox: {
    padding: SPACING[3],
    borderRadius: RADII.sm,
    backgroundColor: COLORS.warningBg,
    borderWidth: 1,
    borderColor: COLORS.warningBorder,
  },
  confirmBody: {
    fontFamily: FONT_FAMILIES.body.regular,
    fontSize: TYPOGRAPHY.sizes.sm,
    lineHeight: 20,
    color: COLORS.warningText,
  },
});
