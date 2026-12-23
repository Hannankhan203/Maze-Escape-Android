import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import NetInfo from '@react-native-community/netinfo';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Button from '../common/Button';
import Modal from '../common/Modal';
import SubPageShell from '../common/SubPageShell';
import { useAuth } from '../../context/useAuth';
import { useSettingsOptional } from '../../context/SettingsContext';
import { useKeyboardMetrics } from '../../hooks/useKeyboardMetrics';
import {
  ALL_SLOT_IDS,
  AUTOSAVE_SLOT_ID,
  CLOUD_SAVE_ERROR_CODES,
  MAX_SLOT_NAME_LENGTH,
  deleteManualSave,
  getDefaultSlotName,
  isAutosaveSlotId,
  listPlayerSaves,
  readSaveSlot,
  writeManualSave,
} from '../../services/cloudSaveService';
import {
  createGameplayProgressFingerprint,
  createSavedBaseline,
  hasUnsavedSessionProgress,
} from '../../game/engine/unsavedProgress';
import {
  CLOUD_SAVE_RESTORATION_ERROR_CODES,
  seedRestoredGameState,
  validateAndNormalizeSaveForRestoration,
} from '../../game/engine/cloudSaveRestoration';
import {
  COLORS,
  FONT_FAMILIES,
  RADII,
  SPACING,
  TYPOGRAPHY,
} from '../../theme/tokens';
import {
  formatPlaytime,
  formatSaveScore,
  formatSaveTimestamp,
} from './saveFormatting';

function resolveOnlineState(netState) {
  if (!netState) return true;
  if (netState.isConnected === false || netState.isInternetReachable === false) {
    return false;
  }
  return true;
}

function getReadableCloudError(error, fallback = 'Cloud save operation failed.') {
  if (!error) return fallback;
  if (typeof error === 'string') return error;
  return error.message || fallback;
}

function buildSlotRows(slotIds, twoColumns) {
  if (!twoColumns) {
    return slotIds.map((slotId) => [slotId]);
  }
  const rows = [];
  for (let i = 0; i < slotIds.length; i += 2) {
    rows.push(slotIds.slice(i, i + 2));
  }
  return rows;
}

function SaveConfirmDialog({
  dialog,
  slotNameDraft,
  onChangeSlotName,
  isMutating,
  onConfirm,
  onCancel,
  maxWidth,
}) {
  const scrollViewRef = useRef(null);
  const inputRef = useRef(null);
  const [isFocused, setIsFocused] = useState(false);

  const defaultSlotLabel = getDefaultSlotName(dialog.slotId);
  const footer = (
    <View style={styles.modalFooterActions}>
      <Button
        variant="secondary"
        size="sm"
        disabled={isMutating}
        onPress={onCancel}
        testID="saveload-save-cancel-btn"
      >
        Cancel
      </Button>
      <Button
        variant={dialog.willOverwrite ? 'danger' : 'primary'}
        size="sm"
        disabled={isMutating}
        onPress={onConfirm}
        testID="saveload-save-confirm-btn"
      >
        {isMutating
          ? 'Saving...'
          : dialog.willOverwrite
            ? 'Confirm Overwrite'
            : 'Save Slot'}
      </Button>
    </View>
  );

  return (
    <Modal
      visible
      onClose={onCancel}
      title={
        dialog.willOverwrite
          ? `OVERWRITE ${defaultSlotLabel.toUpperCase()}?`
          : `SAVE TO ${defaultSlotLabel.toUpperCase()}`
      }
      subtitle="Name this manual save slot or press Save to use the current label"
      size="md"
      maxWidth={maxWidth}
      scrollViewRef={scrollViewRef}
      showCloseButton={!isMutating}
      closeOnBackdrop={!isMutating}
      closeOnBack={!isMutating}
      footer={footer}
      accessibilityLabel={
        dialog.willOverwrite ? 'Confirm Overwrite Save' : 'Confirm Save Slot'
      }
      testID="saveload-save-confirm-dialog"
    >
      <View style={styles.dialogBodyStack}>
        {dialog.willOverwrite && dialog.existing ? (
          <View style={styles.warningBox}>
            <Text style={styles.warningBody}>
              {`Existing save: "${dialog.existing.slotName}" — Level ${dialog.existing.metadata?.level ?? 1}, Score ${formatSaveScore(dialog.existing.metadata?.score ?? 0)}, ${formatSaveTimestamp(dialog.existing.updatedAt)}`}
            </Text>
          </View>
        ) : dialog.willOverwrite && dialog.incompatible ? (
          <View style={styles.warningBox}>
            <Text style={styles.warningBody}>
              This slot currently holds legacy or incompatible data that will be replaced.
            </Text>
          </View>
        ) : null}

        <View style={styles.nameFieldRow}>
          <Text style={styles.nameFieldLabel}>Slot Label</Text>
          <View
            style={[
              styles.nameInputWrapper,
              isFocused && styles.nameInputWrapperFocused,
              isMutating && styles.nameInputWrapperDisabled,
            ]}
          >
            <TextInput
              ref={inputRef}
              value={slotNameDraft}
              onChangeText={(text) =>
                onChangeSlotName(text.slice(0, MAX_SLOT_NAME_LENGTH))
              }
              maxLength={MAX_SLOT_NAME_LENGTH}
              editable={!isMutating}
              placeholder={defaultSlotLabel}
              placeholderTextColor={COLORS.textPlaceholder}
              returnKeyType="done"
              onFocus={() => setIsFocused(true)}
              onBlur={() => setIsFocused(false)}
              onSubmitEditing={onConfirm}
              style={styles.nameInput}
              accessibilityLabel="Save slot name"
              testID="saveload-slot-name-input"
            />
          </View>
        </View>
      </View>
    </Modal>
  );
}

/**
 * Full-Screen Native Cloud Save & Load Sub-Page for THE ABYSS (Android).
 *
 * Renders inside `SubPageShell` over the mounted Start Screen (preserving its
 * dark industrial backdrop and ambient audio) or within PauseMenu, displaying
 * all 6 canonical cloud save slots (`autosave` + `slot_1`..`slot_5`) in a
 * responsive 2-column (landscape/tablet) or 1-column (narrow) grid.
 *
 * Preserves all auth gates (Email/Password + Firebase Guest vs Local Guest /
 * Signed Out), stale-request protection, custom manual slot naming/overwrite/
 * deletion, unsaved-progress 3-choice confirmation, and deterministic
 * restoration adapters. Confirmation and rename prompts open in `Modal`
 * overlays so the slot grid keeps clean, unobstructed space.
 */
export default function SaveLoadView(props) {
  const { visible = false, isEmbedded = false, mode = 'load' } = props;
  const {
    userId,
    isAuthenticated,
    isLocalGuest,
    isConfigured,
    isLoading: isAuthLoading,
  } = useAuth();

  if (!visible && !isEmbedded) {
    return null;
  }

  const canAccessCloudSaves = Boolean(
    isConfigured && isAuthenticated && userId && !isLocalGuest
  );
  const resolvedMode = mode === 'save' ? 'save' : 'load';
  const sessionKey = [
    isAuthLoading ? 'auth_loading' : 'auth_ready',
    canAccessCloudSaves
      ? userId
      : isLocalGuest
        ? 'local_guest'
        : 'signed_out',
  ].join(':');

  return (
    <SaveLoadViewInner
      key={sessionKey}
      {...props}
      initialMode={resolvedMode}
    />
  );
}

function SaveLoadViewInner({
  initialMode = 'load',
  isEmbedded = false,
  isSandbox = false,
  onClose,
  onOpenAuthModal = null,
  isPlaying = false,
  gameState = null,
  elapsedMs = 0,
  savedBaseline = null,
  getSaveSnapshot = null,
  restorationAdapters = null,
  onSaveCompleted = null,
  onLoadCompleted = null,
  autosaveController = null,
  onMarkManualSaveBaseline = null,
  onMarkRestoredSaveBaseline = null,
  onBusyChange = null,
  onModeChange = null,
}) {
  const {
    userId,
    isAuthenticated,
    isGuest,
    isLocalGuest,
    isConfigured,
    isLoading: isAuthLoading,
  } = useAuth();
  const settingsContext = useSettingsOptional();
  const { left: insetLeft, right: insetRight } = useSafeAreaInsets();
  const { stableWidth, stableHeight } = useKeyboardMetrics();

  const canAccessCloudSaves = Boolean(
    isConfigured && isAuthenticated && userId && !isLocalGuest
  );

  const [activeMode, setActiveMode] = useState(
    initialMode === 'save' ? 'save' : 'load'
  );
  useEffect(() => {
    const normalized = initialMode === 'save' ? 'save' : 'load';
    setActiveMode((prev) => (prev === normalized ? prev : normalized));
  }, [initialMode]);
  const [slotsLoading, setSlotsLoading] = useState(() =>
    Boolean(!isAuthLoading && canAccessCloudSaves)
  );
  const [slotsError, setSlotsError] = useState(null);
  const [bySlotId, setBySlotId] = useState({});
  const [incompatibleBySlotId, setIncompatibleBySlotId] = useState({});
  const [statusBanner, setStatusBanner] = useState(null);
  const [isMutating, setIsMutating] = useState(false);

  // Confirmations: { type: 'save_confirm' | 'delete_confirm' | 'unsaved_load', ... }
  const [pendingDialog, setPendingDialog] = useState(null);
  const [slotNameDraft, setSlotNameDraft] = useState('');
  const [pendingLoadAfterSaveSlotId, setPendingLoadAfterSaveSlotId] =
    useState(null);

  const isMountedRef = useRef(true);
  const actionLockRef = useRef(false);
  const requestSeqRef = useRef(0);
  const mutationSeqRef = useRef(0);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      requestSeqRef.current += 1;
      mutationSeqRef.current += 1;
      actionLockRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (typeof onBusyChange === 'function') {
      onBusyChange(Boolean(isMutating));
    }
    return () => {
      if (typeof onBusyChange === 'function') {
        onBusyChange(false);
      }
    };
  }, [isMutating, onBusyChange]);

  useEffect(() => {
    if (typeof onModeChange === 'function') {
      onModeChange(activeMode);
    }
  }, [activeMode, onModeChange]);

  const checkOnline = useCallback(async () => {
    if (settingsContext && typeof settingsContext.isOnline === 'boolean') {
      try {
        const netState = await NetInfo.fetch();
        return resolveOnlineState(netState);
      } catch {
        return settingsContext.isOnline;
      }
    }
    try {
      const netState = await NetInfo.fetch();
      return resolveOnlineState(netState);
    } catch {
      return true;
    }
  }, [settingsContext]);

  const fetchSlots = useCallback(
    async ({ preserveBanner = false } = {}) => {
      if (!canAccessCloudSaves || !userId) {
        return;
      }

      const seq = ++requestSeqRef.current;
      const targetUid = userId;
      setSlotsLoading(true);
      setSlotsError(null);
      if (!preserveBanner) {
        setStatusBanner(null);
      }

      const isOnline = await checkOnline();
      if (!isMountedRef.current || seq !== requestSeqRef.current) {
        return;
      }

      const result = await listPlayerSaves({
        expectedUid: targetUid,
        isOnline,
      });

      if (
        !isMountedRef.current ||
        seq !== requestSeqRef.current ||
        targetUid !== userId
      ) {
        return;
      }

      setSlotsLoading(false);

      if (!result.ok) {
        setSlotsError({
          code: result.error?.code || CLOUD_SAVE_ERROR_CODES.UNEXPECTED,
          message: getReadableCloudError(
            result.error,
            'Could not retrieve your cloud save slots.'
          ),
        });
        return;
      }

      setBySlotId(result.data?.bySlotId || {});
      setIncompatibleBySlotId(result.data?.incompatibleBySlotId || {});
    },
    [canAccessCloudSaves, userId, checkOnline]
  );

  // Initial load after mount: slotsLoading starts true, all setState calls run in async callbacks
  useEffect(() => {
    if (isAuthLoading || !canAccessCloudSaves || !userId) {
      return undefined;
    }

    let cancelled = false;
    const seq = ++requestSeqRef.current;
    const targetUid = userId;

    checkOnline()
      .then((isOnline) => {
        if (
          cancelled ||
          !isMountedRef.current ||
          seq !== requestSeqRef.current
        ) {
          return null;
        }
        return listPlayerSaves({
          expectedUid: targetUid,
          isOnline,
        });
      })
      .then((result) => {
        if (
          !result ||
          cancelled ||
          !isMountedRef.current ||
          seq !== requestSeqRef.current ||
          targetUid !== userId
        ) {
          return;
        }

        setSlotsLoading(false);

        if (!result.ok) {
          setSlotsError({
            code: result.error?.code || CLOUD_SAVE_ERROR_CODES.UNEXPECTED,
            message: getReadableCloudError(
              result.error,
              'Could not retrieve your cloud save slots.'
            ),
          });
          return;
        }

        setBySlotId(result.data?.bySlotId || {});
        setIncompatibleBySlotId(result.data?.incompatibleBySlotId || {});
      });

    return () => {
      cancelled = true;
    };
  }, [isAuthLoading, canAccessCloudSaves, userId, checkOnline]);

  const resolvedSaveSnapshot = useMemo(() => {
    if (typeof getSaveSnapshot === 'function') {
      try {
        return getSaveSnapshot();
      } catch {
        return null;
      }
    }
    if (isPlaying && gameState) {
      return {
        gameState,
        playtimeMs: elapsedMs,
        score: gameState.cumulativeScore ?? 0,
      };
    }
    return null;
  }, [getSaveSnapshot, isPlaying, gameState, elapsedMs]);

  const isSandboxActive = Boolean(
    isSandbox ||
      resolvedSaveSnapshot?.gameState?.isSandbox ||
      resolvedSaveSnapshot?.isSandbox ||
      gameState?.isSandbox
  );

  const canWriteManualSaves = Boolean(
    canAccessCloudSaves &&
      resolvedSaveSnapshot?.gameState &&
      !isSandboxActive
  );

  const hasUnsavedProgress = useMemo(() => {
    if (!isPlaying || !gameState) return false;
    return hasUnsavedSessionProgress({
      isPlaying,
      gameState,
      elapsedMs,
      liveBattery: resolvedSaveSnapshot?.gameState?.battery,
      liveChamberLoaded: resolvedSaveSnapshot?.gameState?.chamberLoaded,
      savedBaseline,
    });
  }, [isPlaying, gameState, elapsedMs, resolvedSaveSnapshot, savedBaseline]);

  const handleClose = useCallback(() => {
    if (actionLockRef.current) return;
    setPendingDialog(null);
    setPendingLoadAfterSaveSlotId(null);
    setStatusBanner(null);
    if (typeof onClose === 'function') {
      onClose();
    }
  }, [onClose]);

  const executeLoadSlot = useCallback(
    async (slotId) => {
      if (!canAccessCloudSaves || !userId || actionLockRef.current) return;

      const seq = ++mutationSeqRef.current;
      const targetUid = userId;
      actionLockRef.current = true;
      setIsMutating(true);
      setPendingDialog(null);
      setStatusBanner({
        tone: 'info',
        title: `Loading ${getDefaultSlotName(slotId)}...`,
        detail: 'Validating cloud save snapshot.',
      });

      try {
        const isOnline = await checkOnline();
        if (!isMountedRef.current || seq !== mutationSeqRef.current) {
          return;
        }

        const readResult = await readSaveSlot(slotId, {
          expectedUid: targetUid,
          isOnline,
        });

        if (
          !isMountedRef.current ||
          seq !== mutationSeqRef.current ||
          targetUid !== userId
        ) {
          return;
        }

        if (!readResult.ok) {
          setStatusBanner({
            tone: 'error',
            title: 'Load Failed',
            detail: getReadableCloudError(
              readResult.error,
              'Could not load the selected cloud save.'
            ),
          });
          return;
        }

        const saveDoc = readResult.data;
        const normalizedCheck = validateAndNormalizeSaveForRestoration(
          saveDoc,
          { slotId }
        );
        if (!normalizedCheck.ok) {
          setStatusBanner({
            tone: 'error',
            title: 'Invalid Save Data',
            detail:
              normalizedCheck.error?.message ||
              'Save document failed validation.',
          });
          return;
        }

        const seeded = seedRestoredGameState(normalizedCheck.data, {
          ...(restorationAdapters || {}),
          slotId,
        });

        if (!seeded.ok) {
          const code = seeded.error?.code;
          if (
            code === CLOUD_SAVE_RESTORATION_ERROR_CODES.MISSING_GAMEPLAY_ADAPTER
          ) {
            const meta = normalizedCheck.data.metadata || {};
            setStatusBanner({
              tone: 'warning',
              title: 'Save Verified — Gameplay Restoration Pending',
              detail: `"${normalizedCheck.data.slotName}" (Level ${meta.level ?? 1}, Score ${formatSaveScore(meta.score ?? 0)}) passed validation, but the native Android gameplay engine is not mounted yet to resume into the maze.`,
            });
          } else {
            setStatusBanner({
              tone: 'error',
              title: 'Restoration Failed',
              detail:
                seeded.error?.message ||
                'Unable to reconstruct gameplay state from this cloud save.',
            });
          }
          return;
        }

        const restoredData = seeded.data;
        const baseline = createSavedBaseline({
          gameState: restoredData.gameState,
          elapsedMs: restoredData.playtimeMs,
        });
        if (typeof onMarkRestoredSaveBaseline === 'function') {
          onMarkRestoredSaveBaseline({ fingerprint: baseline.fingerprint });
        } else {
          autosaveController?.markRestoredSaveBaseline?.({
            fingerprint: baseline.fingerprint,
          });
        }

        if (typeof onLoadCompleted === 'function') {
          onLoadCompleted(restoredData, baseline);
        }

        setStatusBanner({
          tone: 'success',
          title: 'Save Restored',
          detail: `Loaded "${restoredData.slotName}" cleanly.`,
        });
      } finally {
        if (isMountedRef.current) {
          actionLockRef.current = false;
          setIsMutating(false);
        } else {
          actionLockRef.current = false;
        }
      }
    },
    [
      canAccessCloudSaves,
      userId,
      checkOnline,
      restorationAdapters,
      autosaveController,
      onMarkRestoredSaveBaseline,
      onLoadCompleted,
    ]
  );

  const handleRequestLoadSlot = useCallback(
    (slotId) => {
      if (isMutating || actionLockRef.current) return;
      if (hasUnsavedProgress) {
        setPendingDialog({
          type: 'unsaved_load',
          slotId,
          slotLabel:
            bySlotId[slotId]?.slotName || getDefaultSlotName(slotId),
        });
        return;
      }
      void executeLoadSlot(slotId);
    },
    [isMutating, hasUnsavedProgress, bySlotId, executeLoadSlot]
  );

  const handleRequestSaveSlot = useCallback(
    (slotId) => {
      if (isMutating || actionLockRef.current || isAutosaveSlotId(slotId)) {
        return;
      }
      const existing = bySlotId[slotId] || null;
      const incompatible = incompatibleBySlotId[slotId] || null;
      setSlotNameDraft(existing?.slotName || getDefaultSlotName(slotId));
      setPendingDialog({
        type: 'save_confirm',
        slotId,
        willOverwrite: Boolean(existing || incompatible),
        existing,
        incompatible,
      });
    },
    [isMutating, bySlotId, incompatibleBySlotId]
  );

  const handleConfirmSaveSlot = useCallback(async () => {
    if (
      !pendingDialog ||
      pendingDialog.type !== 'save_confirm' ||
      !canAccessCloudSaves ||
      !userId ||
      actionLockRef.current
    ) {
      return;
    }

    const { slotId } = pendingDialog;
    if (!resolvedSaveSnapshot?.gameState || isSandboxActive) {
      setPendingDialog(null);
      setStatusBanner({
        tone: 'error',
        title: 'Cannot Save',
        detail: isSandboxActive
          ? 'Developer Sandbox sessions cannot be written to standard campaign slots.'
          : 'No active standard gameplay state is available to save.',
      });
      return;
    }

    const seq = ++mutationSeqRef.current;
    const targetUid = userId;
    const trimmedName = slotNameDraft.trim() || getDefaultSlotName(slotId);

    actionLockRef.current = true;
    setIsMutating(true);
    setStatusBanner({
      tone: 'info',
      title: `Saving to ${getDefaultSlotName(slotId)}...`,
      detail: 'Uploading gameplay snapshot to Cloud Firestore.',
    });

    try {
      const isOnline = await checkOnline();
      if (!isMountedRef.current || seq !== mutationSeqRef.current) {
        return;
      }

      const writeResult = await writeManualSave(
        slotId,
        resolvedSaveSnapshot.gameState,
        {
          slotName: trimmedName.slice(0, MAX_SLOT_NAME_LENGTH),
          playtimeMs: resolvedSaveSnapshot.playtimeMs ?? elapsedMs ?? 0,
          score: resolvedSaveSnapshot.score,
          expectedUid: targetUid,
          isOnline,
        }
      );

      if (
        !isMountedRef.current ||
        seq !== mutationSeqRef.current ||
        targetUid !== userId
      ) {
        return;
      }

      setPendingDialog(null);

      if (!writeResult.ok) {
        setStatusBanner({
          tone: 'error',
          title: 'Save Failed',
          detail: getReadableCloudError(
            writeResult.error,
            'Could not save progress to this cloud slot.'
          ),
        });
        return;
      }

      const baseline = createSavedBaseline({
        gameState: resolvedSaveSnapshot.gameState,
        elapsedMs: resolvedSaveSnapshot.playtimeMs ?? elapsedMs ?? 0,
        liveBattery: resolvedSaveSnapshot.gameState?.battery,
        liveChamberLoaded: resolvedSaveSnapshot.gameState?.chamberLoaded,
      });

      const fingerprint =
        baseline.fingerprint ||
        createGameplayProgressFingerprint(resolvedSaveSnapshot.gameState);
      if (typeof onMarkManualSaveBaseline === 'function') {
        onMarkManualSaveBaseline({ fingerprint });
      } else {
        autosaveController?.markManualSaveBaseline?.({ fingerprint });
      }

      if (typeof onSaveCompleted === 'function') {
        onSaveCompleted(writeResult.data, baseline);
      }

      const queuedLoadId = pendingLoadAfterSaveSlotId;
      setPendingLoadAfterSaveSlotId(null);

      await fetchSlots({ preserveBanner: true });
      if (!isMountedRef.current || seq !== mutationSeqRef.current) return;

      if (queuedLoadId) {
        actionLockRef.current = false;
        setIsMutating(false);
        await executeLoadSlot(queuedLoadId);
        return;
      }

      setStatusBanner({
        tone: 'success',
        title: 'Cloud Save Complete',
        detail: `Saved "${writeResult.data?.slotName || trimmedName}" to ${getDefaultSlotName(slotId)}.`,
      });
    } finally {
      if (isMountedRef.current) {
        actionLockRef.current = false;
        setIsMutating(false);
      } else {
        actionLockRef.current = false;
      }
    }
  }, [
    pendingDialog,
    canAccessCloudSaves,
    userId,
    resolvedSaveSnapshot,
    isSandboxActive,
    slotNameDraft,
    checkOnline,
    elapsedMs,
    autosaveController,
    onMarkManualSaveBaseline,
    onSaveCompleted,
    pendingLoadAfterSaveSlotId,
    fetchSlots,
    executeLoadSlot,
  ]);

  const handleRequestDeleteSlot = useCallback(
    (slotId) => {
      if (isMutating || actionLockRef.current || isAutosaveSlotId(slotId)) {
        return;
      }
      const existing = bySlotId[slotId] || null;
      const incompatible = incompatibleBySlotId[slotId] || null;
      setPendingDialog({
        type: 'delete_confirm',
        slotId,
        slotName:
          existing?.slotName ||
          incompatible?.slotName ||
          getDefaultSlotName(slotId),
      });
    },
    [isMutating, bySlotId, incompatibleBySlotId]
  );

  const handleConfirmDeleteSlot = useCallback(async () => {
    if (
      !pendingDialog ||
      pendingDialog.type !== 'delete_confirm' ||
      !canAccessCloudSaves ||
      !userId ||
      actionLockRef.current
    ) {
      return;
    }

    const { slotId, slotName } = pendingDialog;
    const seq = ++mutationSeqRef.current;
    const targetUid = userId;

    actionLockRef.current = true;
    setIsMutating(true);
    setStatusBanner({
      tone: 'info',
      title: `Deleting ${getDefaultSlotName(slotId)}...`,
      detail: 'Removing manual save slot from Cloud Firestore.',
    });

    try {
      const isOnline = await checkOnline();
      if (!isMountedRef.current || seq !== mutationSeqRef.current) return;

      const deleteResult = await deleteManualSave(slotId, {
        expectedUid: targetUid,
        isOnline,
      });

      if (
        !isMountedRef.current ||
        seq !== mutationSeqRef.current ||
        targetUid !== userId
      ) {
        return;
      }

      setPendingDialog(null);

      if (!deleteResult.ok) {
        setStatusBanner({
          tone: 'error',
          title: 'Delete Failed',
          detail: getReadableCloudError(
            deleteResult.error,
            'Could not delete this manual save slot.'
          ),
        });
        return;
      }

      await fetchSlots({ preserveBanner: true });
      if (!isMountedRef.current || seq !== mutationSeqRef.current) return;

      setStatusBanner({
        tone: 'success',
        title: 'Slot Cleared',
        detail: `Deleted "${slotName}" from Cloud Firestore.`,
      });
    } finally {
      if (isMountedRef.current) {
        actionLockRef.current = false;
        setIsMutating(false);
      } else {
        actionLockRef.current = false;
      }
    }
  }, [
    pendingDialog,
    canAccessCloudSaves,
    userId,
    checkOnline,
    fetchSlots,
  ]);

  const title = activeMode === 'save' ? 'SAVE GAME' : 'LOAD GAME';
  const subtitle =
    activeMode === 'save'
      ? 'Select a manual slot (1–5) to store current progress'
      : 'Restore your Autosave or a named cloud save slot';

  const isCompactHeight = stableHeight > 0 && stableHeight < 460;
  const sidePadding =
    Math.max(insetLeft, isCompactHeight ? SPACING[4] : SPACING[5]) +
    Math.max(insetRight, isCompactHeight ? SPACING[4] : SPACING[5]);
  const maxPageContentWidth = 1040;
  const availableContentWidth = Math.min(
    maxPageContentWidth,
    Math.max(0, stableWidth - sidePadding)
  );
  const useTwoColumns = availableContentWidth >= 560;
  const dialogMaxWidth = Math.min(480, Math.max(260, stableWidth - sidePadding));

  const slotRows = useMemo(
    () => buildSlotRows(ALL_SLOT_IDS, useTwoColumns),
    [useTwoColumns]
  );

  const headerRight = canAccessCloudSaves ? (
    <Button
      variant="secondary"
      size="sm"
      onPress={() => void fetchSlots()}
      disabled={slotsLoading || isMutating}
      testID="saveload-refresh-btn"
    >
      {slotsLoading ? 'Refreshing...' : 'Refresh Slots'}
    </Button>
  ) : null;

  const dismissPendingDialog = useCallback(() => {
    if (isMutating || actionLockRef.current) return;
    setPendingDialog(null);
  }, [isMutating]);

  const saveLoadBodyContent = (
    <View style={styles.pageBody}>
      {isEmbedded && canAccessCloudSaves ? (
        <View style={styles.embeddedToolbar}>
          <Text style={styles.embeddedToolbarLabel}>
            {activeMode === 'save'
              ? 'Manual Slots (1–5)'
              : 'Autosave & Manual Slots'}
          </Text>
          {headerRight}
        </View>
      ) : null}
          {/* Strict Authentication & Local Guest Access Gate */}
          {isAuthLoading ? (
            <View style={styles.infoBox} testID="saveload-auth-loading">
              <Text style={styles.infoTitle}>Checking Account Session...</Text>
              <Text style={styles.infoBody}>
                Verifying your active survivor session before contacting cloud storage.
              </Text>
            </View>
          ) : !canAccessCloudSaves ? (
            <View style={styles.warningBox} testID="saveload-auth-gate">
              <Text style={styles.warningTitle}>
                {!isConfigured
                  ? 'Cloud Saves Unavailable (Offline Build)'
                  : isLocalGuest
                    ? 'Local Guest Session — Cloud Saves Disabled'
                    : 'Sign In Required for Cloud Saves'}
              </Text>
              <Text style={styles.warningBody}>
                {!isConfigured
                  ? 'Firebase is not configured in this build, so cloud save and load slots are disabled.'
                  : isLocalGuest
                    ? 'You are in a local offline guest session without a Firebase identity. Sign in or create an account to enable cloud save slots.'
                    : 'Sign in with an Email/Password account or start a Firebase Guest session to access your cloud save slots.'}
              </Text>
              {isConfigured && typeof onOpenAuthModal === 'function' ? (
                <View style={styles.gateActions}>
                  <Button
                    variant="primary"
                    size="sm"
                    onPress={() => onOpenAuthModal('sign_in')}
                    testID="saveload-open-auth-btn"
                  >
                    {isLocalGuest
                      ? 'Sign In / Create Account'
                      : 'Sign In or Use Guest Mode'}
                  </Button>
                </View>
              ) : null}
            </View>
          ) : (
            <>
              {isGuest ? (
                <View style={styles.infoBox} testID="saveload-guest-notice">
                  <Text style={styles.infoTitle}>
                    Firebase Guest Cloud Saves Active
                  </Text>
                  <Text style={styles.infoBody}>
                    Your saves sync to this anonymous guest profile on this device. Upgrade to an Email account in Account Details to keep access across reinstalls or devices.
                  </Text>
                </View>
              ) : null}

              {activeMode === 'save' && !canWriteManualSaves ? (
                <View
                  style={styles.warningBox}
                  testID="saveload-no-session-notice"
                >
                  <Text style={styles.warningTitle}>
                    {isSandboxActive
                      ? 'Sandbox Sessions Cannot Be Cloud Saved'
                      : 'No Active Campaign Session Connected'}
                  </Text>
                  <Text style={styles.warningBody}>
                    {isSandboxActive
                      ? 'Developer Sandbox runs are isolated from standard campaign cloud save slots.'
                      : 'Manual saving becomes available once an active standard campaign session provides a live gameplay snapshot.'}
                  </Text>
                </View>
              ) : null}

              {pendingLoadAfterSaveSlotId ? (
                <View
                  style={styles.infoBox}
                  testID="saveload-pending-load-banner"
                >
                  <Text style={styles.infoTitle}>
                    Step 1 of 2: Choose a Manual Slot to Save Current Run
                  </Text>
                  <Text style={styles.infoBody}>
                    {`After saving, "${bySlotId[pendingLoadAfterSaveSlotId]?.slotName || getDefaultSlotName(pendingLoadAfterSaveSlotId)}" will be loaded automatically.`}
                  </Text>
                  <View style={styles.gateActions}>
                    <Button
                      variant="ghost"
                      size="sm"
                      onPress={() => {
                        setPendingLoadAfterSaveSlotId(null);
                        setActiveMode('load');
                      }}
                    >
                      Cancel Save & Return to Load
                    </Button>
                  </View>
                </View>
              ) : null}

              {statusBanner ? (
                <View
                  style={[
                    styles.bannerBox,
                    statusBanner.tone === 'success'
                      ? styles.bannerSuccess
                      : statusBanner.tone === 'warning'
                        ? styles.bannerWarning
                        : statusBanner.tone === 'error'
                          ? styles.bannerError
                          : styles.bannerInfo,
                  ]}
                  testID="saveload-status-banner"
                >
                  <Text
                    style={[
                      styles.bannerTitle,
                      statusBanner.tone === 'success'
                        ? styles.bannerTitleSuccess
                        : statusBanner.tone === 'warning'
                          ? styles.warningTitle
                          : statusBanner.tone === 'error'
                            ? styles.bannerTitleError
                            : styles.infoTitle,
                    ]}
                  >
                    {statusBanner.title}
                  </Text>
                  <Text style={styles.bannerBody}>{statusBanner.detail}</Text>
                </View>
              ) : null}

              {slotsError ? (
                <View style={styles.errorBox} testID="saveload-fetch-error">
                  <Text style={styles.bannerTitleError}>
                    Unable to Load Save Slots
                  </Text>
                  <Text style={styles.errorBody}>{slotsError.message}</Text>
                  <View style={styles.gateActions}>
                    <Button
                      variant="secondary"
                      size="sm"
                      onPress={() => void fetchSlots()}
                      disabled={slotsLoading}
                      testID="saveload-retry-btn"
                    >
                      Retry
                    </Button>
                  </View>
                </View>
              ) : null}

              {/* Canonical 6-Slot Responsive Grid: autosave first, then slot_1..slot_5 */}
              {slotsLoading && Object.keys(bySlotId).length === 0 ? (
                <View style={styles.loadingCard} testID="saveload-slots-loading">
                  <Text style={styles.infoTitle}>Loading Cloud Slots...</Text>
                  <Text style={styles.infoBody}>
                    Reading Autosave and Manual Slots 1–5 from Cloud Firestore.
                  </Text>
                </View>
              ) : (
                <View style={styles.slotGrid}>
                  {slotRows.map((rowIds, rowIndex) => (
                    <View
                      key={rowIds.join('-')}
                      style={
                        useTwoColumns ? styles.slotGridRow : styles.slotStackRow
                      }
                    >
                      {rowIds.map((slotId) => {
                        const isAutosave = slotId === AUTOSAVE_SLOT_ID;
                        const saveDoc = bySlotId[slotId] || null;
                        const incompatible =
                          incompatibleBySlotId[slotId] || null;
                        const meta = saveDoc?.metadata || null;

                        return (
                          <View
                            key={slotId}
                            style={
                              useTwoColumns
                                ? styles.slotGridCol
                                : styles.slotStackCol
                            }
                          >
                            <View
                              style={[
                                styles.slotCard,
                                isAutosave && styles.slotCardAutosave,
                                useTwoColumns && styles.slotCardStretch,
                              ]}
                              testID={`saveload-slot-${slotId}`}
                            >
                              <View style={styles.slotCardMain}>
                                <View style={styles.slotHeaderRow}>
                                  <View style={styles.slotTitleGroup}>
                                    <View
                                      style={[
                                        styles.slotTypeTag,
                                        isAutosave
                                          ? styles.slotTypeTagAuto
                                          : styles.slotTypeTagManual,
                                      ]}
                                    >
                                      <Text
                                        style={[
                                          styles.slotTypeTagText,
                                          isAutosave
                                            ? styles.slotTypeTagTextAuto
                                            : styles.slotTypeTagTextManual,
                                        ]}
                                      >
                                        {isAutosave
                                          ? 'AUTOSAVE • READ ONLY'
                                          : getDefaultSlotName(
                                              slotId
                                            ).toUpperCase()}
                                      </Text>
                                    </View>

                                    <Text
                                      style={styles.slotName}
                                      numberOfLines={1}
                                    >
                                      {saveDoc
                                        ? saveDoc.slotName
                                        : incompatible
                                          ? incompatible.slotName
                                          : isAutosave
                                            ? 'No Autosave Recorded'
                                            : 'Empty Slot'}
                                    </Text>
                                  </View>

                                  <Text style={styles.slotUpdatedText}>
                                    {saveDoc?.updatedAt
                                      ? formatSaveTimestamp(saveDoc.updatedAt)
                                      : incompatible?.updatedAt
                                        ? formatSaveTimestamp(
                                            incompatible.updatedAt
                                          )
                                        : '—'}
                                  </Text>
                                </View>

                                {saveDoc && meta ? (
                                  <View style={styles.metaGrid}>
                                    <Text style={styles.metaPill}>
                                      {`Lvl ${meta.level ?? 1}`}
                                    </Text>
                                    <Text style={styles.metaPill}>
                                      {`Time ${formatPlaytime(meta.playtimeMs)}`}
                                    </Text>
                                    <Text style={styles.metaPill}>
                                      {`Score ${formatSaveScore(meta.score)}`}
                                    </Text>
                                    <Text style={styles.metaPill}>
                                      {`HP ${meta.health ?? 100}%`}
                                    </Text>
                                    <Text style={styles.metaPill}>
                                      {`Battery ${meta.battery ?? 100}%`}
                                    </Text>
                                    <Text style={styles.metaPill}>
                                      {`Keys ${meta.keysCollected ?? 0}/${meta.totalKeys ?? 0}`}
                                    </Text>
                                  </View>
                                ) : incompatible ? (
                                  <Text style={styles.incompatibleText}>
                                    {incompatible.reason}
                                  </Text>
                                ) : (
                                  <Text style={styles.emptySlotText}>
                                    {isAutosave
                                      ? 'Created automatically during standard campaign checkpoints when Cloud Autosave is enabled.'
                                      : 'Available manual save slot.'}
                                  </Text>
                                )}
                              </View>

                              <View style={styles.slotActionsRow}>
                                {activeMode === 'save' ? (
                                  isAutosave ? (
                                    <Text style={styles.readOnlyNote}>
                                      Managed automatically by Cloud Autosave
                                    </Text>
                                  ) : (
                                    <>
                                      <Button
                                        variant={
                                          saveDoc || incompatible
                                            ? 'secondary'
                                            : 'primary'
                                        }
                                        size="sm"
                                        disabled={
                                          !canWriteManualSaves || isMutating
                                        }
                                        onPress={() =>
                                          handleRequestSaveSlot(slotId)
                                        }
                                        testID={`saveload-save-btn-${slotId}`}
                                      >
                                        {saveDoc || incompatible
                                          ? 'Overwrite'
                                          : 'Save Here'}
                                      </Button>

                                      {saveDoc || incompatible ? (
                                        <Button
                                          variant="danger"
                                          size="sm"
                                          disabled={isMutating}
                                          onPress={() =>
                                            handleRequestDeleteSlot(slotId)
                                          }
                                          testID={`saveload-delete-btn-${slotId}`}
                                        >
                                          Delete
                                        </Button>
                                      ) : null}
                                    </>
                                  )
                                ) : (
                                  <>
                                    {saveDoc ? (
                                      <Button
                                        variant="primary"
                                        size="sm"
                                        disabled={isMutating}
                                        onPress={() =>
                                          handleRequestLoadSlot(slotId)
                                        }
                                        testID={`saveload-load-btn-${slotId}`}
                                      >
                                        Load Save
                                      </Button>
                                    ) : null}

                                    {!isAutosave &&
                                    (saveDoc || incompatible) ? (
                                      <Button
                                        variant="danger"
                                        size="sm"
                                        disabled={isMutating}
                                        onPress={() =>
                                          handleRequestDeleteSlot(slotId)
                                        }
                                        testID={`saveload-delete-btn-${slotId}`}
                                      >
                                        Delete
                                      </Button>
                                    ) : null}
                                  </>
                                )}
                              </View>
                            </View>
                          </View>
                        );
                      })}
                      {useTwoColumns &&
                      rowIndex === slotRows.length - 1 &&
                      rowIds.length === 1 ? (
                        <View style={styles.slotGridCol} />
                      ) : null}
                    </View>
                  ))}
                </View>
              )}
            </>
          )}
        </View>
  );

  return (
    <>
      {isEmbedded ? (
        saveLoadBodyContent
      ) : (
        <SubPageShell
          visible
          title={title}
          subtitle={subtitle}
          onBack={handleClose}
          backLabel="Back"
          backDisabled={isMutating}
          headerRight={headerRight}
          maxContentWidth={maxPageContentWidth}
          testID="save-load-page"
          backTestID="saveload-back-btn"
          scrollTestID="saveload-scroll"
        >
          {saveLoadBodyContent}
        </SubPageShell>
      )}

      {/* Portal Confirmation Dialogs */}
      {pendingDialog?.type === 'unsaved_load' ? (
        <Modal
          visible
          onClose={dismissPendingDialog}
          title="UNSAVED PROGRESS"
          subtitle={`Loading "${pendingDialog.slotLabel}" replaces your current run`}
          size="md"
          maxWidth={dialogMaxWidth}
          showCloseButton={!isMutating}
          closeOnBackdrop={!isMutating}
          closeOnBack={!isMutating}
          footer={
            <View style={styles.modalFooterActions}>
              <Button
                variant="secondary"
                size="sm"
                disabled={isMutating}
                onPress={dismissPendingDialog}
                testID="saveload-unsaved-cancel-btn"
              >
                Cancel
              </Button>
              <Button
                variant="danger"
                size="sm"
                disabled={isMutating}
                onPress={() => void executeLoadSlot(pendingDialog.slotId)}
                testID="saveload-unsaved-discard-btn"
              >
                Load Without Saving
              </Button>
              {canWriteManualSaves ? (
                <Button
                  variant="primary"
                  size="sm"
                  disabled={isMutating}
                  onPress={() => {
                    const targetId = pendingDialog.slotId;
                    setPendingDialog(null);
                    setPendingLoadAfterSaveSlotId(targetId);
                    setActiveMode('save');
                  }}
                  testID="saveload-unsaved-save-btn"
                >
                  Save Game & Load
                </Button>
              ) : null}
            </View>
          }
          accessibilityLabel="Unsaved Campaign Progress Detected"
          testID="saveload-unsaved-dialog"
        >
          <View style={styles.warningBox}>
            <Text style={styles.warningTitle}>
              Unsaved Campaign Progress Detected
            </Text>
            <Text style={styles.warningBody}>
              {`Loading "${pendingDialog.slotLabel}" will discard unsaved progress from your current session. Save your run first or load directly?`}
            </Text>
          </View>
        </Modal>
      ) : null}

      {pendingDialog?.type === 'save_confirm' ? (
        <SaveConfirmDialog
          dialog={pendingDialog}
          slotNameDraft={slotNameDraft}
          onChangeSlotName={setSlotNameDraft}
          isMutating={isMutating}
          onConfirm={() => void handleConfirmSaveSlot()}
          onCancel={dismissPendingDialog}
          maxWidth={dialogMaxWidth}
        />
      ) : null}

      {pendingDialog?.type === 'delete_confirm' ? (
        <Modal
          visible
          onClose={dismissPendingDialog}
          title="DELETE SAVE SLOT"
          subtitle={getDefaultSlotName(pendingDialog.slotId)}
          size="md"
          maxWidth={dialogMaxWidth}
          showCloseButton={!isMutating}
          closeOnBackdrop={!isMutating}
          closeOnBack={!isMutating}
          footer={
            <View style={styles.modalFooterActions}>
              <Button
                variant="secondary"
                size="sm"
                disabled={isMutating}
                onPress={dismissPendingDialog}
                testID="saveload-delete-cancel-btn"
              >
                Cancel
              </Button>
              <Button
                variant="danger"
                size="sm"
                disabled={isMutating}
                onPress={() => void handleConfirmDeleteSlot()}
                testID="saveload-delete-confirm-btn"
              >
                {isMutating ? 'Deleting...' : 'Delete Slot'}
              </Button>
            </View>
          }
          accessibilityLabel={`Delete ${pendingDialog.slotName}`}
          testID="saveload-delete-confirm-dialog"
        >
          <View style={styles.errorBox}>
            <Text style={styles.bannerTitleError}>
              {`Delete "${pendingDialog.slotName}"?`}
            </Text>
            <Text style={styles.errorBody}>
              {`This permanently deletes ${getDefaultSlotName(pendingDialog.slotId)} from your cloud saves.`}
            </Text>
          </View>
        </Modal>
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  pageBody: {
    width: '100%',
    gap: SPACING[3],
  },
  embeddedToolbar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING[3],
  },
  embeddedToolbarLabel: {
    fontFamily: FONT_FAMILIES.mono.semiBold,
    fontSize: TYPOGRAPHY.sizes.xs,
    letterSpacing: 0.7,
    textTransform: 'uppercase',
    color: COLORS.textSecondary,
  },
  infoBox: {
    padding: SPACING[3],
    borderRadius: RADII.sm,
    backgroundColor: COLORS.infoBg,
    borderWidth: 1,
    borderColor: COLORS.infoBorder,
    gap: 5,
  },
  infoTitle: {
    fontFamily: FONT_FAMILIES.mono.semiBold,
    fontSize: TYPOGRAPHY.sizes.xs,
    letterSpacing: 0.5,
    textTransform: 'uppercase',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  infoBody: {
    fontFamily: FONT_FAMILIES.body.regular,
    fontSize: 12.5,
    lineHeight: 17,
    color: COLORS.infoText,
    includeFontPadding: false,
  },
  warningBox: {
    padding: SPACING[3],
    borderRadius: RADII.sm,
    backgroundColor: COLORS.warningBg,
    borderWidth: 1,
    borderColor: COLORS.warningBorder,
    gap: 6,
  },
  warningTitle: {
    fontFamily: FONT_FAMILIES.mono.semiBold,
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
  errorBox: {
    padding: SPACING[3],
    borderRadius: RADII.sm,
    backgroundColor: COLORS.errorBg,
    borderWidth: 1,
    borderColor: COLORS.errorBorder,
    gap: 6,
  },
  errorBody: {
    fontFamily: FONT_FAMILIES.body.regular,
    fontSize: 12.5,
    lineHeight: 17,
    color: COLORS.errorText,
    includeFontPadding: false,
  },
  bannerBox: {
    padding: SPACING[3],
    borderRadius: RADII.sm,
    borderWidth: 1,
    gap: 4,
  },
  bannerSuccess: {
    backgroundColor: COLORS.successSubtleBg,
    borderColor: COLORS.successSubtleBorder,
  },
  bannerWarning: {
    backgroundColor: COLORS.warningBg,
    borderColor: COLORS.warningBorder,
  },
  bannerError: {
    backgroundColor: COLORS.errorBg,
    borderColor: COLORS.errorBorder,
  },
  bannerInfo: {
    backgroundColor: COLORS.infoBg,
    borderColor: COLORS.infoBorder,
  },
  bannerTitle: {
    fontFamily: FONT_FAMILIES.mono.semiBold,
    fontSize: TYPOGRAPHY.sizes.xs,
    letterSpacing: 0.5,
    textTransform: 'uppercase',
    includeFontPadding: false,
  },
  bannerTitleSuccess: {
    color: COLORS.exit,
  },
  bannerTitleError: {
    color: COLORS.errorText,
  },
  bannerBody: {
    fontFamily: FONT_FAMILIES.body.regular,
    fontSize: 12.5,
    lineHeight: 17,
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  dialogBodyStack: {
    gap: SPACING[3],
  },
  modalFooterActions: {
    width: '100%',
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'flex-end',
    gap: SPACING[2],
  },
  nameFieldRow: {
    gap: 6,
  },
  nameFieldLabel: {
    fontFamily: FONT_FAMILIES.mono.semiBold,
    fontSize: TYPOGRAPHY.sizes.xs,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  nameInputWrapper: {
    height: 44,
    paddingHorizontal: SPACING[3],
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: COLORS.borderActive,
    backgroundColor: COLORS.bgRecessed,
    justifyContent: 'center',
  },
  nameInputWrapperFocused: {
    borderColor: COLORS.player,
  },
  nameInputWrapperDisabled: {
    opacity: 0.6,
  },
  nameInput: {
    fontFamily: FONT_FAMILIES.body.regular,
    fontSize: TYPOGRAPHY.sizes.sm,
    color: COLORS.textPrimary,
    paddingVertical: 0,
    includeFontPadding: false,
  },
  gateActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACING[2],
    marginTop: 2,
  },
  loadingCard: {
    padding: SPACING[4],
    borderRadius: RADII.sm,
    backgroundColor: COLORS.bgChamber,
    borderWidth: 1,
    borderColor: COLORS.borderStone,
    gap: 6,
  },
  slotGrid: {
    width: '100%',
    gap: SPACING[3],
  },
  slotGridRow: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'stretch',
    gap: SPACING[3],
  },
  slotStackRow: {
    width: '100%',
  },
  slotGridCol: {
    flex: 1,
    minWidth: 0,
  },
  slotStackCol: {
    width: '100%',
  },
  slotCard: {
    padding: SPACING[3],
    borderRadius: RADII.sm,
    backgroundColor: COLORS.bgChamber,
    borderWidth: 1,
    borderColor: COLORS.borderStone,
    gap: SPACING[3],
    justifyContent: 'space-between',
  },
  slotCardStretch: {
    flex: 1,
  },
  slotCardAutosave: {
    borderColor: COLORS.playerBorder,
    backgroundColor: COLORS.bgRecessed,
  },
  slotCardMain: {
    gap: SPACING[2],
  },
  slotHeaderRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING[2],
  },
  slotTitleGroup: {
    flex: 1,
    minWidth: 160,
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: SPACING[2],
  },
  slotTypeTag: {
    paddingVertical: 2,
    paddingHorizontal: 6,
    borderRadius: RADII.xs,
    borderWidth: 1,
  },
  slotTypeTagAuto: {
    backgroundColor: 'rgba(229, 169, 60, 0.14)',
    borderColor: COLORS.playerBorder,
  },
  slotTypeTagManual: {
    backgroundColor: COLORS.bgElevated,
    borderColor: COLORS.borderStone,
  },
  slotTypeTagText: {
    fontFamily: FONT_FAMILIES.mono.semiBold,
    fontSize: TYPOGRAPHY.sizes.xs,
    letterSpacing: 0.4,
    includeFontPadding: false,
  },
  slotTypeTagTextAuto: {
    color: COLORS.player,
  },
  slotTypeTagTextManual: {
    color: COLORS.textSecondary,
  },
  slotName: {
    fontFamily: FONT_FAMILIES.body.semiBold,
    fontSize: TYPOGRAPHY.sizes.base,
    color: COLORS.textPrimary,
    includeFontPadding: false,
    flexShrink: 1,
  },
  slotUpdatedText: {
    fontFamily: FONT_FAMILIES.mono.regular,
    fontSize: TYPOGRAPHY.sizes.xs,
    color: COLORS.textMuted,
    includeFontPadding: false,
  },
  metaGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  metaPill: {
    fontFamily: FONT_FAMILIES.mono.semiBold,
    fontSize: TYPOGRAPHY.sizes.xs,
    color: COLORS.textSecondary,
    backgroundColor: COLORS.bgRecessed,
    borderWidth: 1,
    borderColor: COLORS.borderStone,
    borderRadius: RADII.xs,
    paddingVertical: 3,
    paddingHorizontal: 7,
    includeFontPadding: false,
  },
  incompatibleText: {
    fontFamily: FONT_FAMILIES.body.regular,
    fontSize: 12,
    lineHeight: 17,
    color: COLORS.warningText,
    includeFontPadding: false,
  },
  emptySlotText: {
    fontFamily: FONT_FAMILIES.body.regular,
    fontSize: 12,
    lineHeight: 17,
    color: COLORS.textMuted,
    includeFontPadding: false,
  },
  slotActionsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: SPACING[2],
    marginTop: 2,
  },
  readOnlyNote: {
    fontFamily: FONT_FAMILIES.mono.regular,
    fontSize: TYPOGRAPHY.sizes.xs,
    color: COLORS.textMuted,
    includeFontPadding: false,
  },
});
