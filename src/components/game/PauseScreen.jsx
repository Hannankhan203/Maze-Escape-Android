import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BackHandler,
  Image,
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
  FONT_WEIGHTS,
  LAYOUT,
  RADII,
  SHADOWS,
  SPACING,
  TYPOGRAPHY,
  getStartScreenBackgroundAsset,
} from '../../theme/tokens';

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
 *   and crimson + emerald atmospheric glow layers.
 * - Root menu with AccountStatusBar (`placement="pause"`), GAME PAUSED /
 *   Labyrinth Paused header, responsive 2-col (`>= 480dp`) / 1-col (`< 480dp`)
 *   action grid, sandbox actions (when applicable), and full-width primary
 *   Resume button.
 * - Embedded Sub-Page card shell hosting all 6 documented sub-views:
 *   Save Game, Load Game, Abilities Reference, Settings, How to Play, About.
 * - Native Android BackHandler priority chain (yields to ModalPortal dialogs
 *   like AuthModal and confirmations, blocks during in-flight cloud saves,
 *   returns from sub-views to root menu, then resumes gameplay).
 */
export default function PauseScreen({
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
  const { stableWidth, stableHeight } = useKeyboardMetrics();
  const portalStore = useModalPortalStore();

  const [activeView, setActiveView] = useState(PAUSE_VIEWS.MENU);
  const [isSaveLoadBusy, setIsSaveLoadBusy] = useState(false);
  const [confirmDialog, setConfirmDialog] = useState(null); // 'restart' | 'main-menu' | null

  // Always reset to root Pause Menu whenever Pause closes
  useEffect(() => {
    if (!isVisible) {
      setActiveView(PAUSE_VIEWS.MENU);
      setIsSaveLoadBusy(false);
      setConfirmDialog(null);
    }
  }, [isVisible]);

  const handleBackToMenu = useCallback(() => {
    if (isSaveLoadBusy) return;
    setActiveView(PAUSE_VIEWS.MENU);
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

  const handleRequestRestart = useCallback(() => {
    if (typeof onRestart !== 'function') return;
    if (hasUnsavedProgress && !isSandbox) {
      setConfirmDialog('restart');
      return;
    }
    onRestart();
  }, [hasUnsavedProgress, isSandbox, onRestart]);

  const handleConfirmRestart = useCallback(() => {
    setConfirmDialog(null);
    if (typeof onRestart === 'function') {
      onRestart();
    }
  }, [onRestart]);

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
    if (!isVisible) return undefined;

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

  const backgroundAsset = useMemo(() => getStartScreenBackgroundAsset(), []);

  if (!isVisible) {
    return null;
  }

  const safeWidth = stableWidth > 0 ? stableWidth : 800;
  const safeHeight = stableHeight > 0 ? stableHeight : 400;
  const isTwoColumnGrid = safeWidth >= 480;
  const isCompactHeight = safeHeight <= 500;
  const isVeryCompactHeight = safeHeight <= 420;
  const isUltraCompactHeight = safeHeight <= 360;

  const padTop = Math.max(insets.top, isVeryCompactHeight ? 8 : 14);
  const padBottom = Math.max(insets.bottom, isVeryCompactHeight ? 8 : 14);
  const padLeft = Math.max(insets.left, 14);
  const padRight = Math.max(insets.right, 14);

  const titleFontSize = isUltraCompactHeight
    ? 24
    : isVeryCompactHeight
      ? 28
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
      onPress: () => setActiveView(PAUSE_VIEWS.SAVE_GAME),
      testID: 'pause-save-btn',
    },
    {
      key: 'load-game',
      label: 'Load Game',
      onPress: () => setActiveView(PAUSE_VIEWS.LOAD_GAME),
      testID: 'pause-load-btn',
    },
    {
      key: 'abilities',
      label: 'Abilities',
      onPress: () => setActiveView(PAUSE_VIEWS.ABILITIES),
      testID: 'pause-abilities-btn',
    },
    {
      key: 'settings',
      label: 'Settings',
      onPress: () => setActiveView(PAUSE_VIEWS.SETTINGS),
      testID: 'pause-settings-btn',
    },
    {
      key: 'how-to-play',
      label: 'How to Play',
      onPress: () => setActiveView(PAUSE_VIEWS.HOW_TO_PLAY),
      testID: 'pause-how-to-play-btn',
    },
    {
      key: 'about',
      label: 'About / Credits',
      onPress: () => setActiveView(PAUSE_VIEWS.ABOUT),
      testID: 'pause-about-btn',
    },
    {
      key: 'restart',
      label: isSandbox ? 'Restart (Same Seed)' : 'Restart',
      onPress: handleRequestRestart,
      disabled: typeof onRestart !== 'function',
      testID: 'pause-restart-btn',
    },
  ];

  if (isSandbox && typeof onRestartNewSeed === 'function') {
    secondaryActions.push({
      key: 'restart-new-seed',
      label: 'Restart (New Seed)',
      onPress: onRestartNewSeed,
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
      style={styles.overlayRoot}
      testID="pause-screen-overlay"
    >
      {/* Layer 1: Full-Bleed Background Image */}
      <Image
        source={backgroundAsset}
        resizeMode="cover"
        style={styles.backgroundImage}
        accessible={false}
      />

      {/* Layer 2: Dark Vertical Scrim Gradient (0.76 -> 0.90) */}
      <LinearGradient
        colors={[COLORS.pauseScrimTop, COLORS.pauseScrimBottom]}
        start={{ x: 0.5, y: 0 }}
        end={{ x: 0.5, y: 1 }}
        pointerEvents="none"
        style={StyleSheet.absoluteFillObject}
      />

      {/* Layer 3: Crimson (Top 18%) & Emerald (Bottom 88%) Atmospheric Glow */}
      <View pointerEvents="none" style={styles.atmosphericLayer}>
        <View
          style={[
            styles.crimsonHaloOuter,
            {
              width: Math.max(360, safeWidth * 0.72),
              height: Math.max(220, safeHeight * 0.62),
              top: -Math.max(40, safeHeight * 0.16),
            },
          ]}
        />
        <View
          style={[
            styles.crimsonHaloCore,
            {
              width: Math.max(220, safeWidth * 0.42),
              height: Math.max(130, safeHeight * 0.36),
              top: Math.max(4, safeHeight * 0.03),
            },
          ]}
        />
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

      {/* Layer 4: Foreground Pause Content */}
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
                style={[
                  styles.title,
                  {
                    fontSize: titleFontSize,
                    lineHeight: Math.round(titleFontSize * 1.12),
                  },
                ]}
                accessibilityRole="header"
                testID="pause-title"
              >
                GAME PAUSED
              </Text>
              <Text style={styles.subtitle} testID="pause-subtitle">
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
                        style={styles.pauseSecondaryButton}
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
          style={[
            styles.subPageOuter,
            {
              paddingTop: padTop,
              paddingBottom: padBottom,
              paddingLeft: padLeft,
              paddingRight: padRight,
            },
          ]}
          testID={`pause-subpage-${activeView}`}
        >
          <View style={styles.subPageCard}>
            {/* Fixed Sub-Page Header */}
            <View
              style={[
                styles.subPageHeader,
                isVeryCompactHeight && styles.subPageHeaderCompact,
              ]}
            >
              <View style={styles.subPageHeading}>
                <Text
                  style={[
                    styles.subPageTitle,
                    isVeryCompactHeight && styles.subPageTitleCompact,
                  ]}
                  numberOfLines={1}
                  accessibilityRole="header"
                  testID="pause-subpage-title"
                >
                  {pageMeta?.title || 'PAUSED'}
                </Text>
                {pageMeta?.subtitle ? (
                  <Text
                    style={styles.subPageSubtitle}
                    numberOfLines={2}
                    testID="pause-subpage-subtitle"
                  >
                    {pageMeta.subtitle}
                  </Text>
                ) : null}
              </View>

              <Button
                variant="secondary"
                size="sm"
                disabled={isSaveLoadBusy}
                onPress={handleBackToMenu}
                style={styles.pauseSecondaryButton}
                testID="pause-subpage-back-btn"
              >
                Back
              </Button>
            </View>

            {/* Sub-Page Body */}
            {isSettingsSubPage ? (
              <View
                style={[
                  styles.subPageFixedBody,
                  isVeryCompactHeight && styles.subPageBodyCompact,
                ]}
              >
                <SettingsView
                  visible
                  isEmbedded
                  onClose={handleBackToMenu}
                />
              </View>
            ) : (
              <ScrollView
                style={styles.subPageScroll}
                contentContainerStyle={[
                  styles.subPageScrollContent,
                  isVeryCompactHeight && styles.subPageBodyCompact,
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
                  <HowToPlayContent compact={isVeryCompactHeight} />
                ) : null}

                {activeView === PAUSE_VIEWS.ABOUT ? (
                  <AboutContent compact={isVeryCompactHeight} />
                ) : null}
              </ScrollView>
            )}
          </View>
        </View>
      )}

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

const styles = StyleSheet.create({
  overlayRoot: {
    ...StyleSheet.absoluteFillObject,
    zIndex: LAYOUT.zIndex.pause,
    elevation: LAYOUT.zIndex.pause,
    backgroundColor: COLORS.pauseBaseBg,
    overflow: 'hidden',
  },
  backgroundImage: {
    ...StyleSheet.absoluteFillObject,
    width: '100%',
    height: '100%',
  },
  atmosphericLayer: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    overflow: 'hidden',
  },
  crimsonHaloOuter: {
    position: 'absolute',
    borderRadius: 9999,
    backgroundColor: COLORS.pauseGlowCrimsonSoft,
  },
  crimsonHaloCore: {
    position: 'absolute',
    borderRadius: 9999,
    backgroundColor: COLORS.pauseGlowCrimson,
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
  menuScroll: {
    flex: 1,
    width: '100%',
  },
  menuScrollContent: {
    flexGrow: 1,
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING[3],
  },
  accountBarWrap: {
    width: '100%',
    maxWidth: 640,
    alignItems: 'center',
  },
  menuCenterWrap: {
    flex: 1,
    width: '100%',
    alignItems: 'center',
    justifyContent: 'center',
    gap: SPACING[5],
    paddingVertical: SPACING[2],
  },
  menuCenterWrapCompact: {
    gap: SPACING[3],
    paddingVertical: SPACING[1],
  },
  headerBlock: {
    alignItems: 'center',
    gap: 4,
  },
  headerBlockCompact: {
    gap: 2,
  },
  title: {
    fontFamily: FONT_FAMILIES.display.bold,
    fontWeight: FONT_WEIGHTS.bold,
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
    fontWeight: FONT_WEIGHTS.medium,
    fontSize: TYPOGRAPHY.sizes.sm,
    letterSpacing: 1.4,
    textTransform: 'uppercase',
    color: COLORS.textSecondary,
    textAlign: 'center',
    includeFontPadding: false,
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
  subPageOuter: {
    flex: 1,
    width: '100%',
    alignItems: 'center',
    justifyContent: 'center',
  },
  subPageCard: {
    flex: 1,
    width: '100%',
    maxWidth: LAYOUT.pausePageMaxWidth,
    minHeight: 0,
    backgroundColor: COLORS.pausePanelBg,
    borderWidth: 1,
    borderColor: COLORS.pausePanelBorder,
    borderRadius: 14,
    overflow: 'hidden',
    ...SHADOWS.elevated,
  },
  subPageHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING[3],
    paddingHorizontal: SPACING[5],
    paddingVertical: SPACING[4],
    borderBottomWidth: 1,
    borderBottomColor: COLORS.borderStone,
    backgroundColor: 'rgba(10, 14, 22, 0.72)',
  },
  subPageHeaderCompact: {
    paddingHorizontal: SPACING[4],
    paddingVertical: SPACING[2],
  },
  subPageHeading: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  subPageTitle: {
    fontFamily: FONT_FAMILIES.display.bold,
    fontWeight: FONT_WEIGHTS.bold,
    fontSize: 22,
    letterSpacing: 1.8,
    textTransform: 'uppercase',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  subPageTitleCompact: {
    fontSize: 18,
    letterSpacing: 1.4,
  },
  subPageSubtitle: {
    fontFamily: FONT_FAMILIES.body.regular,
    fontSize: TYPOGRAPHY.sizes.xs,
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  subPageFixedBody: {
    flex: 1,
    minHeight: 0,
    paddingHorizontal: SPACING[5],
    paddingVertical: SPACING[4],
  },
  subPageScroll: {
    flex: 1,
    minHeight: 0,
    width: '100%',
  },
  subPageScrollContent: {
    paddingHorizontal: SPACING[5],
    paddingVertical: SPACING[4],
    paddingBottom: SPACING[6],
  },
  subPageBodyCompact: {
    paddingHorizontal: SPACING[4],
    paddingVertical: SPACING[3],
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
