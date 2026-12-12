import React, { useCallback, useMemo, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import Modal from '../common/Modal';
import Button from '../common/Button';
import AccountStatusBar from '../auth/AccountStatusBar';
import AuthModal from '../auth/AuthModal';
import SettingsView from '../settings/SettingsView';
import SaveLoadView from '../saves/SaveLoadView';
import { useAuth } from '../../context/useAuth';
import { useAutosaveOptional } from '../../game/engine/AutosaveContext';
import { AUTOSAVE_STATUS } from '../../game/engine/autosaveController';
import { hasUnsavedSessionProgress } from '../../game/engine/unsavedProgress';
import {
  COLORS,
  FONT_FAMILIES,
  FONT_WEIGHTS,
  RADII,
  SPACING,
  TYPOGRAPHY,
} from '../../theme/tokens';
import { formatPlaytime, formatSaveScore } from '../saves/saveFormatting';

function resolveAutosaveBadgeTone(status) {
  switch (status) {
    case AUTOSAVE_STATUS.SAVING:
      return {
        box: styles.autoBadgeInfo,
        text: styles.autoBadgeTextInfo,
        label: 'Autosaving...',
      };
    case AUTOSAVE_STATUS.SAVED:
      return {
        box: styles.autoBadgeSuccess,
        text: styles.autoBadgeTextSuccess,
        label: 'Autosaved',
      };
    case AUTOSAVE_STATUS.FAILED:
      return {
        box: styles.autoBadgeWarning,
        text: styles.autoBadgeTextWarning,
        label: 'Autosave Attention',
      };
    case AUTOSAVE_STATUS.DISABLED:
      return {
        box: styles.autoBadgeMuted,
        text: styles.autoBadgeTextMuted,
        label: 'Autosave Off',
      };
    case AUTOSAVE_STATUS.IDLE:
    default:
      return {
        box: styles.autoBadgeMuted,
        text: styles.autoBadgeTextMuted,
        label: 'Autosave Ready',
      };
  }
}

/**
 * Reusable Native Pause Menu & Gameplay Integration Contract for THE ABYSS.
 *
 * NOTE: The Android 3D/gameplay screen is not mounted yet; this component is a
 * clean, self-contained UI contract ready to drop into the future gameplay
 * navigator/container with injected callbacks & adapters:
 *   - `visible`: boolean controlling pause overlay visibility
 *   - `onResume`: () => void
 *   - `onRestart`: () => void (called only after unsaved/restart confirmation)
 *   - `onExitToMenu`: () => void (protected by 3-choice unsaved-progress prompt)
 *   - `isPlaying`, `gameState`, `elapsedMs`, `savedBaseline`
 *   - `getSaveSnapshot`: () => ({ gameState, playtimeMs, score } | null)
 *   - `restorationAdapters`: deterministic restoration adapters for Load Game
 *   - `onSaveCompleted`, `onLoadCompleted`
 *   - `autosaveStatus`: optional override (defaults to `AutosaveContext`)
 */
export default function PauseMenu({
  visible = false,
  onResume = null,
  onRestart = null,
  onExitToMenu = null,
  isPlaying = false,
  gameState = null,
  elapsedMs = 0,
  savedBaseline = null,
  getSaveSnapshot = null,
  restorationAdapters = null,
  autosaveStatus: propAutosaveStatus = null,
  autosaveController: propAutosaveController = null,
  hasActiveGameplaySession,
  onSaveCompleted = null,
  onLoadCompleted = null,
  onOpenSettings = null,
  onOpenSaveLoad = null,
  onOpenAuthModal = null,
}) {
  const { isAuthenticated, isGuest, isLocalGuest, isConfigured } = useAuth();
  const autosaveContext = useAutosaveOptional();

  const resolvedAutosaveStatus =
    propAutosaveStatus || autosaveContext?.autosaveStatus || null;

  const isSessionActive =
    hasActiveGameplaySession !== undefined
      ? Boolean(hasActiveGameplaySession)
      : Boolean(isPlaying && gameState);

  const [subModal, setSubModal] = useState(null); // 'settings' | 'save' | 'load' | null
  const [authModalState, setAuthModalState] = useState({
    open: false,
    mode: 'sign_in',
  });
  const [pendingConfirmation, setPendingConfirmation] = useState(null);
  // pendingConfirmation: null | { type: 'exit_to_menu' | 'restart' | 'sign_out', payload?: string }

  const canUseCloudSaves = Boolean(
    isConfigured && isAuthenticated && !isLocalGuest
  );

  const hasUnsavedProgress = useMemo(() => {
    if (!isSessionActive || !gameState) return false;
    return hasUnsavedSessionProgress({
      isPlaying: isSessionActive,
      gameState,
      elapsedMs,
      savedBaseline,
    });
  }, [isSessionActive, gameState, elapsedMs, savedBaseline]);

  const badgeInfo = useMemo(
    () => resolveAutosaveBadgeTone(resolvedAutosaveStatus?.status),
    [resolvedAutosaveStatus?.status]
  );

  const handleOpenSave = useCallback(() => {
    setPendingConfirmation(null);
    if (typeof onOpenSaveLoad === 'function') {
      onOpenSaveLoad('save');
      return;
    }
    setSubModal('save');
  }, [onOpenSaveLoad]);

  const handleOpenLoad = useCallback(() => {
    setPendingConfirmation(null);
    if (typeof onOpenSaveLoad === 'function') {
      onOpenSaveLoad('load');
      return;
    }
    setSubModal('load');
  }, [onOpenSaveLoad]);

  const handleOpenSettings = useCallback(() => {
    setPendingConfirmation(null);
    if (typeof onOpenSettings === 'function') {
      onOpenSettings();
      return;
    }
    setSubModal('settings');
  }, [onOpenSettings]);

  const openAuthDialog = useCallback(
    (mode = 'sign_in') => {
      if (typeof onOpenAuthModal === 'function') {
        onOpenAuthModal(mode);
        return;
      }
      setAuthModalState({ open: true, mode });
    },
    [onOpenAuthModal]
  );

  const handleAccountBarAuthPress = useCallback(
    (mode = 'sign_in') => {
      if (
        (mode === 'confirm_sign_out' || (isGuest && mode === 'sign_in')) &&
        hasUnsavedProgress
      ) {
        setPendingConfirmation({ type: 'sign_out', payload: mode });
        return;
      }
      openAuthDialog(mode);
    },
    [hasUnsavedProgress, isGuest, openAuthDialog]
  );

  const handleExitPress = useCallback(() => {
    if (hasUnsavedProgress) {
      setPendingConfirmation({ type: 'exit_to_menu' });
      return;
    }
    if (typeof onExitToMenu === 'function') {
      onExitToMenu();
    }
  }, [hasUnsavedProgress, onExitToMenu]);

  const handleRestartPress = useCallback(() => {
    setPendingConfirmation({ type: 'restart' });
  }, []);

  const handleResumePress = useCallback(() => {
    setPendingConfirmation(null);
    if (typeof onResume === 'function') {
      onResume();
    }
  }, [onResume]);

  const runSummaryText = useMemo(() => {
    if (!isSessionActive || !gameState) {
      return 'No active gameplay session connected';
    }
    const level = Number(gameState.currentLevel) || 1;
    const score = formatSaveScore(gameState.cumulativeScore ?? 0);
    const time = formatPlaytime(elapsedMs);
    return `Level ${level} • Time ${time} • Score ${score}`;
  }, [isSessionActive, gameState, elapsedMs]);

  return (
    <>
      <Modal
        visible={visible && subModal === null && !authModalState.open}
        onClose={handleResumePress}
        title="PAUSED"
        subtitle={runSummaryText}
        size="md"
        scrollable={false}
        accessibilityLabel="Pause Menu"
        testID="pause-menu-modal"
      >
        <ScrollView
          style={styles.scroll}
          contentContainerStyle={styles.content}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          <AccountStatusBar
            placement="pause"
            onOpenAuthModal={handleAccountBarAuthPress}
          />

          <View style={[styles.autoBadge, badgeInfo.box]} testID="pause-autosave-status">
            <Text style={[styles.autoBadgeTitle, badgeInfo.text]}>
              {resolvedAutosaveStatus?.label || badgeInfo.label}
            </Text>
            {resolvedAutosaveStatus?.detail ? (
              <Text style={styles.autoBadgeDetail}>
                {resolvedAutosaveStatus.detail}
              </Text>
            ) : null}
          </View>

          {/* 3-Choice Unsaved Progress Confirmation */}
          {pendingConfirmation?.type === 'exit_to_menu' ? (
            <View style={styles.warningBox} testID="pause-unsaved-exit-dialog">
              <Text style={styles.warningTitle}>
                Unsaved Progress Will Be Lost
              </Text>
              <Text style={styles.warningBody}>
                Returning to the main menu will end this run. Save to a manual cloud slot first?
              </Text>
              <View style={styles.confirmActions}>
                {canUseCloudSaves && typeof getSaveSnapshot === 'function' ? (
                  <Button
                    variant="primary"
                    size="sm"
                    onPress={handleOpenSave}
                    testID="pause-unsaved-save-btn"
                  >
                    Save Game
                  </Button>
                ) : null}
                <Button
                  variant="danger"
                  size="sm"
                  onPress={() => {
                    setPendingConfirmation(null);
                    onExitToMenu?.();
                  }}
                  testID="pause-unsaved-continue-btn"
                >
                  Continue Without Saving
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  onPress={() => setPendingConfirmation(null)}
                  testID="pause-unsaved-cancel-btn"
                >
                  Cancel
                </Button>
              </View>
            </View>
          ) : null}

          {pendingConfirmation?.type === 'sign_out' ? (
            <View style={styles.warningBox} testID="pause-unsaved-signout-dialog">
              <Text style={styles.warningTitle}>
                Unsaved Campaign Progress
              </Text>
              <Text style={styles.warningBody}>
                Switching or signing out of your account ends cloud saving for the current run. Save your progress before changing accounts?
              </Text>
              <View style={styles.confirmActions}>
                {canUseCloudSaves && typeof getSaveSnapshot === 'function' ? (
                  <Button
                    variant="primary"
                    size="sm"
                    onPress={handleOpenSave}
                  >
                    Save Game
                  </Button>
                ) : null}
                <Button
                  variant="danger"
                  size="sm"
                  onPress={() => {
                    const mode = pendingConfirmation.payload || 'confirm_sign_out';
                    setPendingConfirmation(null);
                    openAuthDialog(mode);
                  }}
                >
                  Continue Without Saving
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  onPress={() => setPendingConfirmation(null)}
                >
                  Cancel
                </Button>
              </View>
            </View>
          ) : null}

          {pendingConfirmation?.type === 'restart' ? (
            <View style={styles.warningBox} testID="pause-restart-confirm-dialog">
              <Text style={styles.warningTitle}>Restart Current Level?</Text>
              <Text style={styles.warningBody}>
                {hasUnsavedProgress
                  ? 'Unsaved progress on this floor will be reset. Restart anyway?'
                  : 'Reset the current level from the arrival elevator?'}
              </Text>
              <View style={styles.confirmActions}>
                {hasUnsavedProgress &&
                canUseCloudSaves &&
                typeof getSaveSnapshot === 'function' ? (
                  <Button variant="primary" size="sm" onPress={handleOpenSave}>
                    Save Game
                  </Button>
                ) : null}
                <Button
                  variant="danger"
                  size="sm"
                  onPress={() => {
                    setPendingConfirmation(null);
                    onRestart?.();
                  }}
                  testID="pause-restart-confirm-btn"
                >
                  Restart Level
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  onPress={() => setPendingConfirmation(null)}
                  testID="pause-restart-cancel-btn"
                >
                  Cancel
                </Button>
              </View>
            </View>
          ) : null}

          <View style={styles.actionsStack}>
            <Button
              variant="primary"
              size="lg"
              fullWidth
              onPress={handleResumePress}
              disabled={typeof onResume !== 'function'}
              testID="pause-resume-btn"
            >
              Resume Game
            </Button>

            <View style={styles.twoColRow}>
              <View style={styles.colItem}>
                <Button
                  variant="secondary"
                  size="md"
                  fullWidth
                  onPress={handleOpenSave}
                  disabled={!isSessionActive}
                  testID="pause-save-btn"
                >
                  Save Game
                </Button>
              </View>
              <View style={styles.colItem}>
                <Button
                  variant="secondary"
                  size="md"
                  fullWidth
                  onPress={handleOpenLoad}
                  testID="pause-load-btn"
                >
                  Load Game
                </Button>
              </View>
            </View>

            <View style={styles.twoColRow}>
              <View style={styles.colItem}>
                <Button
                  variant="secondary"
                  size="md"
                  fullWidth
                  onPress={handleOpenSettings}
                  testID="pause-settings-btn"
                >
                  Settings
                </Button>
              </View>
              <View style={styles.colItem}>
                <Button
                  variant="secondary"
                  size="md"
                  fullWidth
                  onPress={handleRestartPress}
                  disabled={typeof onRestart !== 'function' || !isSessionActive}
                  testID="pause-restart-btn"
                >
                  Restart Level
                </Button>
              </View>
            </View>

            <Button
              variant="danger"
              size="md"
              fullWidth
              onPress={handleExitPress}
              disabled={typeof onExitToMenu !== 'function'}
              testID="pause-exit-menu-btn"
            >
              Return to Main Menu
            </Button>
          </View>
        </ScrollView>
      </Modal>

      {typeof onOpenSettings !== 'function' ? (
        <SettingsView
          visible={visible && subModal === 'settings'}
          onClose={() => setSubModal(null)}
        />
      ) : null}

      {typeof onOpenSaveLoad !== 'function' ? (
        <SaveLoadView
          visible={visible && (subModal === 'save' || subModal === 'load')}
          mode={subModal === 'save' ? 'save' : 'load'}
          onClose={() => setSubModal(null)}
          onOpenAuthModal={openAuthDialog}
          isPlaying={isSessionActive}
          gameState={gameState}
          elapsedMs={elapsedMs}
          savedBaseline={savedBaseline}
          getSaveSnapshot={getSaveSnapshot}
          restorationAdapters={restorationAdapters}
          onSaveCompleted={onSaveCompleted}
          onLoadCompleted={onLoadCompleted}
          autosaveController={propAutosaveController}
          onMarkManualSaveBaseline={autosaveContext?.markManualSaveBaseline}
          onMarkRestoredSaveBaseline={autosaveContext?.markRestoredSaveBaseline}
        />
      ) : null}

      {typeof onOpenAuthModal !== 'function' ? (
        <AuthModal
          isOpen={visible && authModalState.open}
          initialMode={authModalState.mode}
          onClose={() => setAuthModalState({ open: false, mode: 'sign_in' })}
        />
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  scroll: {
    flexGrow: 0,
    flexShrink: 1,
  },
  content: {
    alignItems: 'center',
    gap: SPACING[3],
    paddingBottom: SPACING[2],
  },
  autoBadge: {
    width: '100%',
    paddingVertical: SPACING[2],
    paddingHorizontal: SPACING[3],
    borderRadius: RADII.sm,
    borderWidth: 1,
    gap: 2,
  },
  autoBadgeInfo: {
    backgroundColor: COLORS.infoBg,
    borderColor: COLORS.infoBorder,
  },
  autoBadgeSuccess: {
    backgroundColor: 'rgba(139, 195, 74, 0.12)',
    borderColor: 'rgba(139, 195, 74, 0.4)',
  },
  autoBadgeWarning: {
    backgroundColor: COLORS.warningBg,
    borderColor: COLORS.warningBorder,
  },
  autoBadgeMuted: {
    backgroundColor: COLORS.bgRecessed,
    borderColor: COLORS.borderStone,
  },
  autoBadgeTitle: {
    fontFamily: FONT_FAMILIES.mono.semiBold,
    fontSize: 11.5,
    letterSpacing: 0.5,
    textTransform: 'uppercase',
    includeFontPadding: false,
  },
  autoBadgeTextInfo: {
    color: COLORS.infoText,
  },
  autoBadgeTextSuccess: {
    color: COLORS.exit,
  },
  autoBadgeTextWarning: {
    color: COLORS.warningText,
  },
  autoBadgeTextMuted: {
    color: COLORS.textSecondary,
  },
  autoBadgeDetail: {
    fontFamily: FONT_FAMILIES.body.regular,
    fontSize: 12,
    lineHeight: 16,
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  warningBox: {
    width: '100%',
    padding: SPACING[3],
    borderRadius: RADII.sm,
    backgroundColor: COLORS.warningBg,
    borderWidth: 1,
    borderColor: COLORS.warningBorder,
    gap: 6,
  },
  warningTitle: {
    fontFamily: FONT_FAMILIES.mono.semiBold,
    fontWeight: FONT_WEIGHTS.semiBold,
    fontSize: TYPOGRAPHY.sizes.xs,
    letterSpacing: 0.5,
    textTransform: 'uppercase',
    color: COLORS.warningText,
    includeFontPadding: false,
  },
  warningBody: {
    fontFamily: FONT_FAMILIES.body.regular,
    fontSize: 12.5,
    lineHeight: 17,
    color: COLORS.warningText,
    includeFontPadding: false,
  },
  confirmActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACING[2],
    marginTop: 4,
  },
  actionsStack: {
    width: '100%',
    gap: SPACING[3],
  },
  twoColRow: {
    width: '100%',
    flexDirection: 'row',
    gap: SPACING[3],
  },
  colItem: {
    flex: 1,
    minWidth: 0,
  },
});
