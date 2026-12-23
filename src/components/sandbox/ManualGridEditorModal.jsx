import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import Button from '../common/Button';
import Modal from '../common/Modal';
import { formatSandboxItemDisplayLabel } from './SandboxCategorySection';
import { useKeyboardMetrics } from '../../hooks/useKeyboardMetrics';
import { CELL_TYPES } from '../../game/generation/mazeConfig';
import {
  PLACEMENT_MODES,
  SANDBOX_CATEGORIES,
  SANDBOX_CATEGORY_IDS,
  addManualPlacement,
  clearManualPlacements,
  getItemQuantityLimits,
  isItemQuantityEligible,
  normalizeSandboxConfig,
  removeManualPlacement,
  setSandboxSeed,
  validateSandboxConfig,
} from '../../game/sandbox/sandboxConfig';
import { generateFreshSandboxBaseSeed } from '../../game/sandbox/sandboxSession';
import {
  AUTO_SEED_MANUAL_PLACEMENT_WARNING,
  DEFAULT_SANDBOX_PREVIEW_SEED,
  formatManualTopologyReason,
  generateSandboxPreviewMaze,
  getActiveManualPlacementCount,
  getEnemySafetyZonesForMaze,
  resolveEffectiveSandboxSeed,
  validateAllManualPlacementsAgainstTopology,
  validateManualPlacementAgainstTopology,
  validateManualPlacementLimits,
} from '../../game/sandbox/sandboxTopology';
import {
  COLORS,
  FONT_FAMILIES,
  RADII,
  SPACING,
  TYPOGRAPHY,
} from '../../theme/tokens';

const MAX_UNDO_HISTORY = 50;
const CELL_SIZE_STEPS = Object.freeze([22, 28, 34, 42]);
const TOOLBAR_HIT_SLOP = Object.freeze({ top: 4, bottom: 4, left: 4, right: 4 });

const CATEGORY_SHORT_BADGE = Object.freeze({
  [SANDBOX_CATEGORY_IDS.HAZARDS]: 'H',
  [SANDBOX_CATEGORY_IDS.COLLECTIBLES]: 'C',
  [SANDBOX_CATEGORY_IDS.HIDING_SPOTS]: 'S',
  [SANDBOX_CATEGORY_IDS.ENEMIES]: 'E',
  [SANDBOX_CATEGORY_IDS.ENVIRONMENTAL_OBJECTS]: 'P',
});

function buildItemLabelLookup() {
  const map = new Map();
  for (const cat of SANDBOX_CATEGORIES) {
    for (const item of cat.items) {
      map.set(item.id, formatSandboxItemDisplayLabel(item));
    }
  }
  return map;
}

const ITEM_LABEL_LOOKUP = buildItemLabelLookup();

function getDefaultItemForCategory(categoryId) {
  const cat =
    SANDBOX_CATEGORIES.find((c) => c.id === categoryId) ||
    SANDBOX_CATEGORIES[0];
  const eligible = cat.items.find((item) =>
    isItemQuantityEligible(cat.id, item.id)
  );
  return eligible?.id || cat.items[0]?.id || null;
}

function getPlacementModeBadge(entry, isEligible) {
  if (!isEligible) return 'Fixed';
  const manualCount = Array.isArray(entry?.manualPlacements)
    ? entry.manualPlacements.length
    : 0;
  if (!entry?.enabled) return 'Off';
  if (manualCount > 0) {
    return entry.placementMode === PLACEMENT_MODES.MANUAL
      ? 'Manual'
      : 'Hybrid';
  }
  if (entry.placementPreference && entry.placementPreference !== 'auto') {
    return 'Pref';
  }
  return 'Auto';
}

const MazeGridCell = React.memo(function MazeGridCell({
  row,
  col,
  cellSize,
  isWall,
  isStart,
  isExit,
  isSelectedBrushHere,
  hasAnyPlacement,
  placementCount,
  firstPlacementCategory,
  isInvalid,
  isRestricted,
  isFocused,
  onPressCell,
}) {
  const handlePress = useCallback(() => {
    onPressCell(row, col);
  }, [onPressCell, row, col]);

  let label = '';
  let labelColor = COLORS.textSecondary;
  if (isStart) {
    label = 'S';
    labelColor = COLORS.exit;
  } else if (isExit) {
    label = 'E';
    labelColor = COLORS.cyan;
  } else if (isInvalid) {
    label = '!';
    labelColor = COLORS.errorText;
  } else if (hasAnyPlacement) {
    const prefix =
      placementCount > 1
        ? String(placementCount)
        : CATEGORY_SHORT_BADGE[firstPlacementCategory] || '•';
    label = prefix;
    labelColor = isSelectedBrushHere ? COLORS.bgVoid : COLORS.playerHover;
  } else if (isRestricted && !isWall) {
    label = '×';
    labelColor = 'rgba(248, 113, 113, 0.72)';
  }

  const fontSize = cellSize >= 34 ? 12 : cellSize >= 28 ? 10.5 : 9;

  return (
    <Pressable
      onPress={handlePress}
      accessibilityRole="button"
      accessibilityLabel={`Cell row ${row} column ${col}${
        isWall
          ? ', wall'
          : isStart
            ? ', start elevator'
            : isExit
              ? ', exit gate'
              : hasAnyPlacement
                ? `, ${placementCount} manual placement`
                : isRestricted
                  ? ', restricted for selected entity'
                  : ', walkable corridor'
      }`}
      testID={`manual-grid-cell-${row}-${col}`}
      style={[
        styles.gridCell,
        { width: cellSize, height: cellSize },
        isWall ? styles.cellWall : styles.cellPath,
        isStart && styles.cellStart,
        isExit && styles.cellExit,
        !isWall && !isStart && !isExit && isRestricted && !hasAnyPlacement && styles.cellRestricted,
        hasAnyPlacement && !isInvalid && styles.cellPlaced,
        isSelectedBrushHere && !isInvalid && styles.cellPlacedSelected,
        isInvalid && styles.cellInvalid,
        isFocused && styles.cellFocused,
      ]}
    >
      {label ? (
        <Text
          style={[
            styles.cellLabel,
            { fontSize, color: labelColor },
          ]}
          numberOfLines={1}
        >
          {label}
        </Text>
      ) : null}
    </Pressable>
  );
});

/**
 * Native React Native Manual Grid Placement Editor Modal for THE ABYSS Android.
 *
 * Parity source: `reference/web-sandbox-mode/src/components/sandbox/ManualGridEditorModal.jsx`
 * Uses isolated draft state with undo/redo so Cancel leaves the parent Sandbox
 * configuration untouched, and Apply commits validated manual placements back
 * to `DeveloperSandboxView`.
 */
export default function ManualGridEditorModal({
  visible = false,
  sandboxConfig = null,
  onApply = null,
  onCancel = null,
  testID = 'manual-grid-editor-modal',
}) {
  const { stableWidth, stableHeight } = useKeyboardMetrics();
  const isWideLayout = stableWidth >= 680;
  const isCompactHeight = stableHeight > 0 && stableHeight < 460;

  const [historyState, setHistoryState] = useState(() => {
    const initial = normalizeSandboxConfig(sandboxConfig).config;
    const initialSeed =
      Number.isInteger(initial.seed) && initial.seed > 0
        ? initial.seed
        : DEFAULT_SANDBOX_PREVIEW_SEED;
    return {
      entries: [{ config: initial, previewSeed: initialSeed }],
      index: 0,
    };
  });
  const [selectedCategory, setSelectedCategory] = useState(
    SANDBOX_CATEGORY_IDS.HAZARDS
  );
  const [selectedItemId, setSelectedItemId] = useState(() =>
    getDefaultItemForCategory(SANDBOX_CATEGORY_IDS.HAZARDS)
  );
  const [focusedCell, setFocusedCell] = useState(null);
  const [feedback, setFeedback] = useState(null);
  const [cellSizeIdx, setCellSizeIdx] = useState(() =>
    stableWidth >= 900 ? 2 : 1
  );

  // Re-hydrate isolated draft state every time the modal opens
  useEffect(() => {
    if (!visible) return;
    const initial = normalizeSandboxConfig(sandboxConfig).config;
    const initialSeed =
      Number.isInteger(initial.seed) && initial.seed > 0
        ? initial.seed
        : DEFAULT_SANDBOX_PREVIEW_SEED;
    setHistoryState({
      entries: [{ config: initial, previewSeed: initialSeed }],
      index: 0,
    });
    setFocusedCell(null);
    setFeedback(null);
  }, [visible, sandboxConfig]);

  const currentHistoryEntry =
    historyState.entries[historyState.index] || historyState.entries[0];
  const draftConfig = currentHistoryEntry.config;
  const previewFallbackSeed = currentHistoryEntry.previewSeed;
  const undoCount = historyState.index;
  const redoCount = Math.max(
    0,
    historyState.entries.length - 1 - historyState.index
  );

  const effectivePreviewSeed = useMemo(
    () => resolveEffectiveSandboxSeed(draftConfig, previewFallbackSeed),
    [draftConfig, previewFallbackSeed]
  );

  const isSeedLocked =
    Number.isInteger(draftConfig.seed) && draftConfig.seed > 0;

  const previewMaze = useMemo(() => {
    if (!visible) return null;
    try {
      return generateSandboxPreviewMaze(draftConfig, effectivePreviewSeed);
    } catch (_err) {
      return null;
    }
  }, [visible, draftConfig, effectivePreviewSeed]);

  const enemySafetyZones = useMemo(
    () =>
      previewMaze
        ? getEnemySafetyZonesForMaze(previewMaze)
        : { allSafetyExclusions: new Set() },
    [previewMaze]
  );

  const occupiedMap = useMemo(() => {
    const map = new Map();
    for (const cat of SANDBOX_CATEGORIES) {
      const itemsMap = draftConfig.categories?.[cat.id]?.items || {};
      for (const [itemId, entry] of Object.entries(itemsMap)) {
        if (
          !entry?.enabled ||
          entry?.quantity === 0 ||
          !isItemQuantityEligible(cat.id, itemId) ||
          !Array.isArray(entry.manualPlacements)
        ) {
          continue;
        }
        for (const coord of entry.manualPlacements) {
          if (
            !coord ||
            !Number.isInteger(coord.row) ||
            !Number.isInteger(coord.col)
          ) {
            continue;
          }
          const key = `${coord.row},${coord.col}`;
          const list = map.get(key) || [];
          list.push({
            categoryId: cat.id,
            itemId,
            label: ITEM_LABEL_LOOKUP.get(itemId) || itemId,
            row: coord.row,
            col: coord.col,
            id: coord.id || null,
          });
          map.set(key, list);
        }
      }
    }
    return map;
  }, [draftConfig]);

  const configValidation = useMemo(
    () => validateSandboxConfig(draftConfig),
    [draftConfig]
  );

  const activeManualCount = useMemo(
    () => getActiveManualPlacementCount(configValidation.config),
    [configValidation.config]
  );

  const topologyValidation = useMemo(() => {
    if (!previewMaze) {
      if (activeManualCount > 0) {
        return {
          valid: false,
          invalidPlacements: [],
          invalidKeys: new Set(),
          invalidCellKeys: new Set(),
          errors: [
            'Unable to generate preview maze to validate manual placements.',
          ],
        };
      }
      return {
        valid: true,
        invalidPlacements: [],
        invalidKeys: new Set(),
        invalidCellKeys: new Set(),
        errors: [],
      };
    }
    return validateAllManualPlacementsAgainstTopology(
      previewMaze,
      configValidation.config
    );
  }, [previewMaze, configValidation.config, activeManualCount]);

  const combinedErrors = useMemo(
    () =>
      Array.from(
        new Set(
          [
            ...(configValidation.errors || []),
            ...(topologyValidation.errors || []),
          ].filter(Boolean)
        )
      ),
    [configValidation.errors, topologyValidation.errors]
  );

  const combinedWarnings = useMemo(() => {
    const list = [...(configValidation.warnings || [])];
    if (activeManualCount > 0 && !isSeedLocked) {
      list.push(AUTO_SEED_MANUAL_PLACEMENT_WARNING);
    }
    return Array.from(new Set(list.filter(Boolean)));
  }, [configValidation.warnings, activeManualCount, isSeedLocked]);

  const isEditorValid = combinedErrors.length === 0;

  const activeCategoryMeta = useMemo(
    () =>
      SANDBOX_CATEGORIES.find((cat) => cat.id === selectedCategory) ||
      SANDBOX_CATEGORIES[0],
    [selectedCategory]
  );

  const selectedItemMeta = useMemo(
    () =>
      activeCategoryMeta.items.find((item) => item.id === selectedItemId) ||
      activeCategoryMeta.items[0] ||
      null,
    [activeCategoryMeta, selectedItemId]
  );

  const selectedItemEligible = selectedItemMeta
    ? isItemQuantityEligible(selectedCategory, selectedItemMeta.id)
    : false;

  // Precompute eligibility across all walkable cells for the currently selected brush
  const restrictedCellKeys = useMemo(() => {
    const restricted = new Set();
    if (!previewMaze?.grid || !selectedItemMeta || !selectedItemEligible) {
      return restricted;
    }
    const rows = previewMaze.grid.length;
    const cols = previewMaze.grid[0]?.length || 0;
    for (let r = 0; r < rows; r += 1) {
      for (let c = 0; c < cols; c += 1) {
        if (previewMaze.grid[r][c] !== CELL_TYPES.PATH) continue;
        if (
          (previewMaze.start?.row === r && previewMaze.start?.col === c) ||
          (previewMaze.exit?.row === r && previewMaze.exit?.col === c)
        ) {
          continue;
        }
        const check = validateManualPlacementAgainstTopology(
          previewMaze,
          selectedCategory,
          selectedItemMeta.id,
          r,
          c,
          {
            occupiedMap,
            ignoreSameItem: true,
            enemySafetyZones,
          }
        );
        if (!check.valid) {
          restricted.add(`${r},${c}`);
        }
      }
    }
    return restricted;
  }, [
    previewMaze,
    selectedCategory,
    selectedItemMeta,
    selectedItemEligible,
    occupiedMap,
    enemySafetyZones,
  ]);

  const pushDraftUpdate = useCallback(
    (nextConfig, feedbackEntry = null, nextPreviewSeed = undefined) => {
      setHistoryState((prev) => {
        const baseEntries = prev.entries.slice(0, prev.index + 1);
        const currentEntry = baseEntries[baseEntries.length - 1];
        const resolvedSeed =
          Number.isInteger(nextPreviewSeed) && nextPreviewSeed > 0
            ? nextPreviewSeed
            : Number.isInteger(nextConfig?.seed) && nextConfig.seed > 0
              ? nextConfig.seed
              : currentEntry.previewSeed;
        const appended = [
          ...baseEntries,
          { config: nextConfig, previewSeed: resolvedSeed },
        ];
        const maxEntries = MAX_UNDO_HISTORY + 1;
        const trimmed =
          appended.length > maxEntries
            ? appended.slice(appended.length - maxEntries)
            : appended;
        return {
          entries: trimmed,
          index: trimmed.length - 1,
        };
      });
      if (feedbackEntry) {
        setFeedback(feedbackEntry);
      }
    },
    []
  );

  const handleSelectCategory = useCallback((categoryId) => {
    setSelectedCategory(categoryId);
    setSelectedItemId(getDefaultItemForCategory(categoryId));
    setFeedback(null);
  }, []);

  const handleUndo = useCallback(() => {
    if (undoCount <= 0) return;
    setHistoryState((prev) => {
      if (prev.index <= 0) return prev;
      return {
        ...prev,
        index: prev.index - 1,
      };
    });
    setFeedback({ type: 'info', text: 'Undid last manual grid change.' });
  }, [undoCount]);

  const handleRedo = useCallback(() => {
    if (redoCount <= 0) return;
    setHistoryState((prev) => {
      if (prev.index >= prev.entries.length - 1) return prev;
      return {
        ...prev,
        index: prev.index + 1,
      };
    });
    setFeedback({ type: 'info', text: 'Redid manual grid change.' });
  }, [redoCount]);

  const handleNewPreviewSeed = useCallback(() => {
    const freshSeed = generateFreshSandboxBaseSeed(effectivePreviewSeed);
    const nextConfig = isSeedLocked
      ? setSandboxSeed(draftConfig, freshSeed).config
      : draftConfig;

    let conflictCount = 0;
    if (activeManualCount > 0) {
      try {
        const nextPreviewMaze = generateSandboxPreviewMaze(nextConfig, freshSeed);
        const check = validateAllManualPlacementsAgainstTopology(
          nextPreviewMaze,
          nextConfig
        );
        conflictCount = check.invalidPlacements?.length || 0;
      } catch (_err) {
        conflictCount = 0;
      }
    }

    if (conflictCount > 0) {
      pushDraftUpdate(
        nextConfig,
        {
          type: 'warning',
          text: `Switched to Seed ${freshSeed}. ${conflictCount} existing manual placement${
            conflictCount === 1 ? '' : 's'
          } conflict with the new maze layout — remove or adjust highlighted cells before applying.`,
        },
        freshSeed
      );
    } else if (isSeedLocked) {
      pushDraftUpdate(
        nextConfig,
        {
          type: 'info',
          text: `Switched locked seed to ${freshSeed} and revalidated manual placements.`,
        },
        freshSeed
      );
    } else {
      pushDraftUpdate(
        nextConfig,
        {
          type: 'info',
          text: `Generated new preview maze (Seed ${freshSeed}).`,
        },
        freshSeed
      );
    }
  }, [
    activeManualCount,
    draftConfig,
    effectivePreviewSeed,
    isSeedLocked,
    pushDraftUpdate,
  ]);

  const handleLockPreviewSeed = useCallback(() => {
    const seeded = setSandboxSeed(draftConfig, effectivePreviewSeed);
    if (seeded.valid) {
      pushDraftUpdate(
        seeded.config,
        {
          type: 'success',
          text: `Locked Deterministic Seed to ${effectivePreviewSeed}.`,
        },
        effectivePreviewSeed
      );
    }
  }, [draftConfig, effectivePreviewSeed, pushDraftUpdate]);

  const handleClearSelectedItem = useCallback(() => {
    if (!selectedItemMeta || !selectedItemEligible) return;
    const entry =
      draftConfig.categories?.[selectedCategory]?.items?.[selectedItemMeta.id];
    if (!entry?.manualPlacements?.length) {
      setFeedback({
        type: 'info',
        text: `${formatSandboxItemDisplayLabel(selectedItemMeta)} has no manual placements to clear.`,
      });
      return;
    }
    const res = clearManualPlacements(
      draftConfig,
      selectedCategory,
      selectedItemMeta.id
    );
    pushDraftUpdate(res.config, {
      type: 'info',
      text: `Cleared manual placements for ${formatSandboxItemDisplayLabel(selectedItemMeta)}.`,
    });
  }, [
    draftConfig,
    selectedCategory,
    selectedItemMeta,
    selectedItemEligible,
    pushDraftUpdate,
  ]);

  const handleClearAllManual = useCallback(() => {
    if (activeManualCount === 0) {
      setFeedback({
        type: 'info',
        text: 'No manual placements are currently configured.',
      });
      return;
    }
    let next = draftConfig;
    for (const cat of SANDBOX_CATEGORIES) {
      for (const item of cat.items) {
        const entry = next.categories?.[cat.id]?.items?.[item.id];
        if (entry?.manualPlacements?.length > 0) {
          next = clearManualPlacements(next, cat.id, item.id).config;
        }
      }
    }
    pushDraftUpdate(next, {
      type: 'info',
      text: 'Cleared all manual placements across every category.',
    });
  }, [activeManualCount, draftConfig, pushDraftUpdate]);

  const handleRemoveEntityAtCell = useCallback(
    (categoryId, itemId, row, col) => {
      const res = removeManualPlacement(draftConfig, categoryId, itemId, row, col);
      const label = ITEM_LABEL_LOOKUP.get(itemId) || itemId;
      pushDraftUpdate(res.config, {
        type: 'info',
        text: `Removed ${label} from (${row}, ${col}).`,
      });
    },
    [draftConfig, pushDraftUpdate]
  );

  const handlePressCell = useCallback(
    (row, col) => {
      setFocusedCell({ row, col });
      if (!previewMaze?.grid) return;

      const label = selectedItemMeta
        ? formatSandboxItemDisplayLabel(selectedItemMeta)
        : 'Selected entity';

      if (!selectedItemMeta || !selectedItemEligible) {
        setFeedback({
          type: 'error',
          text: `${label} is a fixed architectural/system element and does not support manual coordinate placement.`,
        });
        return;
      }

      const key = `${row},${col}`;
      const existingAtCell = occupiedMap.get(key) || [];
      const sameItemPlaced = existingAtCell.find(
        (entry) =>
          entry.categoryId === selectedCategory &&
          entry.itemId === selectedItemMeta.id
      );

      // Tapping a cell that already holds the selected entity toggles it off
      if (sameItemPlaced) {
        const res = removeManualPlacement(
          draftConfig,
          selectedCategory,
          selectedItemMeta.id,
          row,
          col
        );
        pushDraftUpdate(res.config, {
          type: 'info',
          text: `Removed ${label} from (${row}, ${col}).`,
        });
        return;
      }

      // Check topology & occupancy rules before mutating
      const topoCheck = validateManualPlacementAgainstTopology(
        previewMaze,
        selectedCategory,
        selectedItemMeta.id,
        row,
        col,
        {
          occupiedMap,
          enemySafetyZones,
        }
      );
      if (!topoCheck.valid) {
        setFeedback({
          type: 'error',
          text:
            topoCheck.message ||
            formatManualTopologyReason(topoCheck.reason, {
              itemId: label,
              row,
              col,
            }),
        });
        return;
      }

      // Check duplicate, per-item, category, and global spawn limits
      const limitCheck = validateManualPlacementLimits(
        draftConfig,
        selectedCategory,
        selectedItemMeta.id,
        row,
        col
      );
      if (!limitCheck.valid) {
        setFeedback({
          type: 'error',
          text: limitCheck.message,
        });
        return;
      }

      let nextConfig = addManualPlacement(
        draftConfig,
        selectedCategory,
        selectedItemMeta.id,
        row,
        col
      ).config;

      let seedLockNote = '';
      if (!isSeedLocked) {
        const locked = setSandboxSeed(nextConfig, effectivePreviewSeed);
        if (locked.valid) {
          nextConfig = locked.config;
          seedLockNote = ` (Seed locked to ${effectivePreviewSeed})`;
        }
      }

      pushDraftUpdate(nextConfig, {
        type: 'success',
        text: `Placed ${label} at (${row}, ${col})${seedLockNote}.`,
      });
    },
    [
      previewMaze,
      selectedItemMeta,
      selectedItemEligible,
      occupiedMap,
      selectedCategory,
      draftConfig,
      enemySafetyZones,
      isSeedLocked,
      effectivePreviewSeed,
      pushDraftUpdate,
    ]
  );

  const handleCancel = useCallback(() => {
    onCancel?.();
  }, [onCancel]);

  const handleApply = useCallback(() => {
    if (!isEditorValid) {
      setFeedback({
        type: 'error',
        text:
          combinedErrors[0] ||
          'Resolve topology or limit conflicts before applying manual placements.',
      });
      return;
    }
    const finalValidation = validateSandboxConfig(draftConfig);
    if (!finalValidation.valid) {
      setFeedback({
        type: 'error',
        text:
          finalValidation.errors[0] ||
          'Configuration has validation errors and cannot be applied.',
      });
      return;
    }
    const notices = [];
    if (activeManualCount > 0) {
      notices.push(
        `Applied ${activeManualCount} manual placement${
          activeManualCount === 1 ? '' : 's'
        }${
          finalValidation.config.seed
            ? ` on Seed ${finalValidation.config.seed}.`
            : '.'
        }`
      );
    } else {
      notices.push('Updated Sandbox manual placement configuration.');
    }
    onApply?.(finalValidation.config, notices);
  }, [
    isEditorValid,
    combinedErrors,
    draftConfig,
    activeManualCount,
    onApply,
  ]);

  const cellSize = CELL_SIZE_STEPS[cellSizeIdx] || 28;
  const rows = previewMaze?.grid?.length || 0;
  const cols = previewMaze?.grid?.[0]?.length || 0;

  const focusedCellInfo = useMemo(() => {
    if (!focusedCell || !previewMaze?.grid) return null;
    const { row, col } = focusedCell;
    const key = `${row},${col}`;
    const isWall = previewMaze.grid[row]?.[col] !== CELL_TYPES.PATH;
    const isStart =
      previewMaze.start?.row === row && previewMaze.start?.col === col;
    const isExit =
      previewMaze.exit?.row === row && previewMaze.exit?.col === col;
    const placements = occupiedMap.get(key) || [];
    const invalidReasons = topologyValidation.invalidPlacements.filter(
      (p) => p.row === row && p.col === col
    );

    let brushNote = null;
    if (selectedItemMeta && selectedItemEligible) {
      const check = validateManualPlacementAgainstTopology(
        previewMaze,
        selectedCategory,
        selectedItemMeta.id,
        row,
        col,
        {
          occupiedMap,
          ignoreSameItem: true,
          enemySafetyZones,
        }
      );
      brushNote = check.valid
        ? `Eligible for ${formatSandboxItemDisplayLabel(selectedItemMeta)}`
        : check.message;
    }

    return {
      row,
      col,
      typeLabel: isStart
        ? 'Start Elevator'
        : isExit
          ? 'Exit Gate'
          : isWall
            ? 'Solid Wall'
            : 'Walkable Corridor',
      placements,
      invalidReasons,
      brushNote,
    };
  }, [
    focusedCell,
    previewMaze,
    occupiedMap,
    topologyValidation.invalidPlacements,
    selectedItemMeta,
    selectedItemEligible,
    selectedCategory,
    enemySafetyZones,
  ]);

  const customHeader = (
    <View style={styles.headerWrapper}>
      <View style={styles.headerTopRow}>
        <View style={styles.headerTitleBlock}>
          <Text
            style={styles.headerTitle}
            accessibilityRole="header"
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.85}
          >
            MANUAL GRID PLACEMENT EDITOR
          </Text>
          <Text style={styles.headerSubtitle} numberOfLines={2}>
            {`Base Seed: ${effectivePreviewSeed} (${
              isSeedLocked ? 'Locked' : 'Auto Preview'
            }) · Grid: ${rows}×${cols} · Active Manual: ${activeManualCount}`}
          </Text>
        </View>

        <Pressable
          onPress={handleCancel}
          hitSlop={TOOLBAR_HIT_SLOP}
          accessibilityRole="button"
          accessibilityLabel="Close Manual Grid Editor"
          testID="manual-editor-close-btn"
          style={({ pressed }) => [
            styles.closeBtn,
            pressed && styles.closeBtnPressed,
          ]}
        >
          <Text style={styles.closeBtnText}>×</Text>
        </Pressable>
      </View>

      <View style={styles.toolbarRow}>
        <Pressable
          onPress={handleNewPreviewSeed}
          hitSlop={TOOLBAR_HIT_SLOP}
          accessibilityRole="button"
          accessibilityLabel="Generate new preview seed"
          testID="manual-editor-new-seed-btn"
          style={({ pressed }) => [
            styles.toolChip,
            pressed && styles.toolChipPressed,
          ]}
        >
          <Text style={styles.toolChipText}>New Seed</Text>
        </Pressable>

        {!isSeedLocked ? (
          <Pressable
            onPress={handleLockPreviewSeed}
            hitSlop={TOOLBAR_HIT_SLOP}
            accessibilityRole="button"
            accessibilityLabel={`Lock preview seed ${effectivePreviewSeed}`}
            testID="manual-editor-lock-seed-btn"
            style={({ pressed }) => [
              styles.toolChip,
              styles.toolChipAccent,
              pressed && styles.toolChipPressed,
            ]}
          >
            <Text style={[styles.toolChipText, styles.toolChipTextAccent]}>
              {`Lock Seed (${effectivePreviewSeed})`}
            </Text>
          </Pressable>
        ) : null}

        <Pressable
          onPress={handleUndo}
          disabled={undoCount === 0}
          hitSlop={TOOLBAR_HIT_SLOP}
          accessibilityRole="button"
          accessibilityLabel="Undo manual placement change"
          accessibilityState={{ disabled: undoCount === 0 }}
          testID="manual-editor-undo-btn"
          style={({ pressed }) => [
            styles.toolChip,
            undoCount === 0 && styles.toolChipDisabled,
            pressed && undoCount > 0 && styles.toolChipPressed,
          ]}
        >
          <Text style={styles.toolChipText}>
            {undoCount > 0 ? `Undo (${undoCount})` : 'Undo'}
          </Text>
        </Pressable>

        <Pressable
          onPress={handleRedo}
          disabled={redoCount === 0}
          hitSlop={TOOLBAR_HIT_SLOP}
          accessibilityRole="button"
          accessibilityLabel="Redo manual placement change"
          accessibilityState={{ disabled: redoCount === 0 }}
          testID="manual-editor-redo-btn"
          style={({ pressed }) => [
            styles.toolChip,
            redoCount === 0 && styles.toolChipDisabled,
            pressed && redoCount > 0 && styles.toolChipPressed,
          ]}
        >
          <Text style={styles.toolChipText}>Redo</Text>
        </Pressable>

        <Pressable
          onPress={handleClearAllManual}
          disabled={activeManualCount === 0}
          hitSlop={TOOLBAR_HIT_SLOP}
          accessibilityRole="button"
          accessibilityLabel="Clear all manual placements"
          testID="manual-editor-clear-all-btn"
          style={({ pressed }) => [
            styles.toolChip,
            styles.toolChipDanger,
            activeManualCount === 0 && styles.toolChipDisabled,
            pressed && activeManualCount > 0 && styles.toolChipPressed,
          ]}
        >
          <Text style={[styles.toolChipText, styles.toolChipTextDanger]}>
            Clear All
          </Text>
        </Pressable>
      </View>
    </View>
  );

  const sidebarContent = (
    <View style={styles.sidebarInner}>
      {/* Category Selector (5 categories in exact Web order) */}
      <Text style={styles.sectionHeading}>1. SELECT CATEGORY</Text>
      <View style={styles.categoryGrid} testID="manual-editor-categories">
        {SANDBOX_CATEGORIES.map((cat) => {
          const active = cat.id === selectedCategory;
          return (
            <Pressable
              key={cat.id}
              onPress={() => handleSelectCategory(cat.id)}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
              accessibilityLabel={`Filter entity palette to ${cat.shortLabel}`}
              testID={`manual-editor-cat-${cat.id}`}
              style={({ pressed }) => [
                styles.catChip,
                active && styles.catChipActive,
                pressed && !active && styles.catChipPressed,
              ]}
            >
              <Text
                style={[styles.catChipText, active && styles.catChipTextActive]}
                numberOfLines={1}
              >
                {cat.shortLabel}
              </Text>
            </Pressable>
          );
        })}
      </View>

      {/* Entity Palette */}
      <View style={styles.paletteHeaderRow}>
        <Text style={styles.sectionHeading}>2. SELECT ENTITY</Text>
        <Pressable
          onPress={handleClearSelectedItem}
          disabled={!selectedItemEligible}
          hitSlop={TOOLBAR_HIT_SLOP}
          accessibilityRole="button"
          accessibilityLabel="Clear placements for selected entity"
          testID="manual-editor-clear-selected-btn"
          style={({ pressed }) => [
            styles.clearSelectedBtn,
            !selectedItemEligible && styles.toolChipDisabled,
            pressed && selectedItemEligible && styles.toolChipPressed,
          ]}
        >
          <Text style={styles.clearSelectedText}>Clear Selected</Text>
        </Pressable>
      </View>

      <View style={styles.paletteList} testID="manual-editor-palette">
        {activeCategoryMeta.items.map((item) => {
          const entry =
            draftConfig.categories?.[selectedCategory]?.items?.[item.id];
          const eligible = isItemQuantityEligible(selectedCategory, item.id);
          const limits = getItemQuantityLimits(selectedCategory, item.id);
          const isRuntimeEnabled =
            Boolean(entry?.enabled) && entry?.quantity !== 0;
          const placedCount =
            isRuntimeEnabled && Array.isArray(entry?.manualPlacements)
              ? entry.manualPlacements.length
              : 0;
          const isSelected = selectedItemId === item.id;
          const modeLabel = getPlacementModeBadge(entry, eligible);
          const qtyLabel =
            !eligible
              ? 'Fixed'
              : entry?.quantity === null || entry?.quantity === undefined
                ? 'Auto'
                : String(entry.quantity);

          return (
            <Pressable
              key={item.id}
              onPress={() => {
                setSelectedItemId(item.id);
                setFeedback(null);
              }}
              accessibilityRole="button"
              accessibilityState={{ selected: isSelected, disabled: !eligible }}
              accessibilityLabel={`${formatSandboxItemDisplayLabel(item)}, ${placedCount} placed${!isRuntimeEnabled ? ', disabled' : ''}`}
              testID={`manual-editor-item-${item.id}`}
              style={({ pressed }) => [
                styles.paletteItem,
                isSelected && styles.paletteItemSelected,
                !eligible && styles.paletteItemIneligible,
                pressed && !isSelected && styles.paletteItemPressed,
              ]}
            >
              <View style={styles.paletteItemCopy}>
                <Text
                  style={[
                    styles.paletteItemLabel,
                    isSelected && styles.paletteItemLabelSelected,
                  ]}
                  numberOfLines={1}
                >
                  {formatSandboxItemDisplayLabel(item)}
                </Text>
                <Text style={styles.paletteItemMeta} numberOfLines={1}>
                  {eligible
                    ? `Qty: ${qtyLabel} · Placed: ${placedCount}/${limits.max}${!isRuntimeEnabled ? ' · Disabled' : ''}`
                    : `Architectural / Auto placement only${!isRuntimeEnabled ? ' · Disabled' : ''}`}
                </Text>
              </View>
              <View
                style={[
                  styles.modePill,
                  placedCount > 0 && styles.modePillManual,
                  !eligible && styles.modePillFixed,
                ]}
              >
                <Text
                  style={[
                    styles.modePillText,
                    placedCount > 0 && styles.modePillTextManual,
                  ]}
                >
                  {modeLabel}
                </Text>
              </View>
            </Pressable>
          );
        })}
      </View>

      {/* Focused Cell Inspector */}
      <View style={styles.inspectorCard} testID="manual-editor-cell-inspector">
        <Text style={styles.sectionHeading}>CELL INSPECTOR</Text>
        {focusedCellInfo ? (
          <View style={styles.inspectorBody}>
            <Text style={styles.inspectorCoords}>
              {`Cell (${focusedCellInfo.row}, ${focusedCellInfo.col}) · ${focusedCellInfo.typeLabel}`}
            </Text>

            {focusedCellInfo.brushNote ? (
              <Text style={styles.inspectorBrushNote}>
                {focusedCellInfo.brushNote}
              </Text>
            ) : null}

            {focusedCellInfo.placements.length > 0 ? (
              <View style={styles.inspectorList}>
                {focusedCellInfo.placements.map((entry) => {
                  const invalidEntry = focusedCellInfo.invalidReasons.find(
                    (inv) =>
                      inv.categoryId === entry.categoryId &&
                      inv.itemId === entry.itemId
                  );
                  return (
                    <View
                      key={`${entry.categoryId}:${entry.itemId}:${entry.row},${entry.col}`}
                      style={[
                        styles.inspectorRow,
                        invalidEntry && styles.inspectorRowInvalid,
                      ]}
                    >
                      <View style={styles.inspectorRowCopy}>
                        <Text style={styles.inspectorEntityName}>
                          {entry.label}
                        </Text>
                        {invalidEntry ? (
                          <Text style={styles.inspectorConflictText}>
                            {invalidEntry.message}
                          </Text>
                        ) : null}
                      </View>
                      <Pressable
                        onPress={() =>
                          handleRemoveEntityAtCell(
                            entry.categoryId,
                            entry.itemId,
                            entry.row,
                            entry.col
                          )
                        }
                        hitSlop={TOOLBAR_HIT_SLOP}
                        accessibilityRole="button"
                        accessibilityLabel={`Remove ${entry.label} at row ${entry.row} column ${entry.col}`}
                        testID={`manual-inspector-remove-${entry.itemId}-${entry.row}-${entry.col}`}
                        style={({ pressed }) => [
                          styles.removeBtn,
                          pressed && styles.removeBtnPressed,
                        ]}
                      >
                        <Text style={styles.removeBtnText}>Remove</Text>
                      </Pressable>
                    </View>
                  );
                })}
              </View>
            ) : (
              <Text style={styles.inspectorEmpty}>
                No manual entities placed in this cell.
              </Text>
            )}
          </View>
        ) : (
          <Text style={styles.inspectorEmpty}>
            Tap any maze cell to inspect coordinates, eligibility, or toggle the
            selected entity.
          </Text>
        )}
      </View>

      {/* Live Validation Status */}
      <View
        style={[
          styles.statusCard,
          isEditorValid ? styles.statusCardValid : styles.statusCardBlocked,
        ]}
        testID="manual-editor-validation-status"
      >
        <Text
          style={[
            styles.statusBadge,
            isEditorValid ? styles.statusBadgeValid : styles.statusBadgeBlocked,
          ]}
        >
          {isEditorValid
            ? `STATUS: VALID (${activeManualCount} manual)`
            : `STATUS: BLOCKED (${combinedErrors.length} conflict${
                combinedErrors.length === 1 ? '' : 's'
              })`}
        </Text>

        {combinedErrors.map((err, idx) => (
          <Text key={`ed-err-${idx}`} style={styles.statusErrorText}>
            {`• ${err}`}
          </Text>
        ))}

        {combinedWarnings.map((warn, idx) => (
          <Text key={`ed-warn-${idx}`} style={styles.statusWarningText}>
            {`• ${warn}`}
          </Text>
        ))}
      </View>
    </View>
  );

  const gridPaneContent = (
    <View style={styles.gridPane}>
      {/* Grid Top Strip: Brush Hint + Zoom Controls */}
      <View style={styles.gridTopBar}>
        <Text style={styles.gridHint} numberOfLines={2}>
          {selectedItemMeta && selectedItemEligible
            ? `Active Brush: ${formatSandboxItemDisplayLabel(selectedItemMeta)} — tap corridor to place or tap again to remove.`
            : 'Select an eligible entity on the left to place on walkable cells.'}
        </Text>

        <View style={styles.zoomGroup}>
          <Pressable
            onPress={() => setCellSizeIdx((idx) => Math.max(0, idx - 1))}
            disabled={cellSizeIdx === 0}
            hitSlop={TOOLBAR_HIT_SLOP}
            accessibilityRole="button"
            accessibilityLabel="Zoom out maze grid"
            testID="manual-grid-zoom-out"
            style={({ pressed }) => [
              styles.zoomBtn,
              cellSizeIdx === 0 && styles.toolChipDisabled,
              pressed && cellSizeIdx > 0 && styles.toolChipPressed,
            ]}
          >
            <Text style={styles.zoomBtnText}>−</Text>
          </Pressable>
          <Text style={styles.zoomLabel}>{`${cellSize}px`}</Text>
          <Pressable
            onPress={() =>
              setCellSizeIdx((idx) =>
                Math.min(CELL_SIZE_STEPS.length - 1, idx + 1)
              )
            }
            disabled={cellSizeIdx === CELL_SIZE_STEPS.length - 1}
            hitSlop={TOOLBAR_HIT_SLOP}
            accessibilityRole="button"
            accessibilityLabel="Zoom in maze grid"
            testID="manual-grid-zoom-in"
            style={({ pressed }) => [
              styles.zoomBtn,
              cellSizeIdx === CELL_SIZE_STEPS.length - 1 &&
                styles.toolChipDisabled,
              pressed &&
                cellSizeIdx < CELL_SIZE_STEPS.length - 1 &&
                styles.toolChipPressed,
            ]}
          >
            <Text style={styles.zoomBtnText}>+</Text>
          </Pressable>
        </View>
      </View>

      {/* Legend */}
      <View style={styles.legendRow} testID="manual-editor-legend">
        <View style={styles.legendItem}>
          <View style={[styles.legendSwatch, styles.cellPath]} />
          <Text style={styles.legendText}>Corridor</Text>
        </View>
        <View style={styles.legendItem}>
          <View style={[styles.legendSwatch, styles.cellWall]} />
          <Text style={styles.legendText}>Wall</Text>
        </View>
        <View style={styles.legendItem}>
          <View style={[styles.legendSwatch, styles.cellStart]} />
          <Text style={styles.legendText}>Start (S)</Text>
        </View>
        <View style={styles.legendItem}>
          <View style={[styles.legendSwatch, styles.cellExit]} />
          <Text style={styles.legendText}>Exit (E)</Text>
        </View>
        <View style={styles.legendItem}>
          <View style={[styles.legendSwatch, styles.cellPlaced]} />
          <Text style={styles.legendText}>Manual</Text>
        </View>
        <View style={styles.legendItem}>
          <View style={[styles.legendSwatch, styles.cellRestricted]} />
          <Text style={styles.legendText}>Restricted</Text>
        </View>
        <View style={styles.legendItem}>
          <View style={[styles.legendSwatch, styles.cellInvalid]} />
          <Text style={styles.legendText}>Conflict (!)</Text>
        </View>
      </View>

      {/* Live Action Feedback Banner */}
      {feedback ? (
        <View
          style={[
            styles.feedbackBanner,
            feedback.type === 'error'
              ? styles.feedbackError
              : feedback.type === 'success'
                ? styles.feedbackSuccess
                : styles.feedbackInfo,
          ]}
          testID="manual-editor-feedback"
        >
          <Text
            style={[
              styles.feedbackText,
              feedback.type === 'error'
                ? styles.feedbackErrorText
                : feedback.type === 'success'
                  ? styles.feedbackSuccessText
                  : styles.feedbackInfoText,
            ]}
          >
            {feedback.text}
          </Text>
        </View>
      ) : null}

      {/* Interactive 2D Scrollable Maze Grid */}
      <View style={styles.gridViewport} testID="manual-editor-grid-viewport">
        {previewMaze?.grid ? (
          <ScrollView
            nestedScrollEnabled
            showsVerticalScrollIndicator
            bounces={false}
            contentContainerStyle={styles.gridScrollVerticalContent}
          >
            <ScrollView
              horizontal
              nestedScrollEnabled
              showsHorizontalScrollIndicator
              bounces={false}
              contentContainerStyle={styles.gridScrollHorizontalContent}
            >
              <View style={styles.gridMatrix} testID="manual-editor-grid">
                {previewMaze.grid.map((rowArr, r) => (
                  <View key={`row-${r}`} style={styles.gridRow}>
                    {rowArr.map((cellVal, c) => {
                      const key = `${r},${c}`;
                      const isWall = cellVal !== CELL_TYPES.PATH;
                      const isStart =
                        previewMaze.start?.row === r &&
                        previewMaze.start?.col === c;
                      const isExit =
                        previewMaze.exit?.row === r &&
                        previewMaze.exit?.col === c;
                      const placed = occupiedMap.get(key) || null;
                      const hasAnyPlacement = Boolean(placed && placed.length > 0);
                      const isSelectedBrushHere = Boolean(
                        hasAnyPlacement &&
                          selectedItemMeta &&
                          placed.some(
                            (p) =>
                              p.categoryId === selectedCategory &&
                              p.itemId === selectedItemMeta.id
                          )
                      );
                      const isInvalid =
                        topologyValidation.invalidCellKeys.has(key);
                      const isRestricted = restrictedCellKeys.has(key);
                      const isFocused =
                        focusedCell?.row === r && focusedCell?.col === c;

                      return (
                        <MazeGridCell
                          key={key}
                          row={r}
                          col={c}
                          cellSize={cellSize}
                          isWall={isWall}
                          isStart={isStart}
                          isExit={isExit}
                          isSelectedBrushHere={isSelectedBrushHere}
                          hasAnyPlacement={hasAnyPlacement}
                          placementCount={placed ? placed.length : 0}
                          firstPlacementCategory={
                            placed?.[0]?.categoryId || null
                          }
                          isInvalid={isInvalid}
                          isRestricted={isRestricted}
                          isFocused={isFocused}
                          onPressCell={handlePressCell}
                        />
                      );
                    })}
                  </View>
                ))}
              </View>
            </ScrollView>
          </ScrollView>
        ) : (
          <View style={styles.gridEmptyState}>
            <Text style={styles.gridEmptyText}>
              Unable to generate preview maze grid.
            </Text>
          </View>
        )}
      </View>
    </View>
  );

  return (
    <Modal
      visible={visible}
      onClose={handleCancel}
      header={customHeader}
      maxWidth={1180}
      scrollable={false}
      closeOnBackdrop={false}
      closeOnBack
      containerStyle={styles.modalDialog}
      bodyStyle={styles.modalBody}
      footerStyle={styles.modalFooter}
      accessibilityLabel="Manual Grid Placement Editor"
      testID={testID}
      footer={
        <View style={styles.footerRow}>
          <Text style={styles.footerSummaryText} numberOfLines={1}>
            {isEditorValid
              ? `Ready to apply · ${activeManualCount} manual placement${
                  activeManualCount === 1 ? '' : 's'
                }`
              : `Fix ${combinedErrors.length} conflict${
                  combinedErrors.length === 1 ? '' : 's'
                } to apply`}
          </Text>
          <View style={styles.footerButtons}>
            <Button
              variant="secondary"
              size="sm"
              onPress={handleCancel}
              testID="manual-editor-cancel-btn"
            >
              Cancel
            </Button>
            <Button
              variant="primary"
              size="sm"
              disabled={!isEditorValid}
              onPress={handleApply}
              testID="manual-editor-apply-btn"
            >
              Apply Changes
            </Button>
          </View>
        </View>
      }
    >
      {isWideLayout ? (
        <View
          style={[
            styles.splitLayout,
            isCompactHeight && styles.splitLayoutCompact,
          ]}
        >
          <ScrollView
            style={styles.sidebarScroll}
            contentContainerStyle={styles.sidebarScrollContent}
            showsVerticalScrollIndicator
            bounces={false}
            nestedScrollEnabled
          >
            {sidebarContent}
          </ScrollView>
          <View style={styles.gridPaneWide}>{gridPaneContent}</View>
        </View>
      ) : (
        <ScrollView
          style={styles.stackedScroll}
          contentContainerStyle={styles.stackedScrollContent}
          showsVerticalScrollIndicator
          bounces={false}
          nestedScrollEnabled
        >
          {gridPaneContent}
          {sidebarContent}
        </ScrollView>
      )}
    </Modal>
  );
}

const styles = StyleSheet.create({
  modalDialog: {
    height: '94%',
  },
  modalBody: {
    flex: 1,
    paddingTop: SPACING[2],
    minHeight: 0,
  },
  modalFooter: {
    marginTop: SPACING[2],
    paddingTop: SPACING[2],
    borderTopWidth: 1,
    borderTopColor: COLORS.borderStone,
  },
  headerWrapper: {
    gap: SPACING[2],
    paddingBottom: SPACING[2],
    borderBottomWidth: 1,
    borderBottomColor: COLORS.borderStone,
  },
  headerTopRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: SPACING[2],
  },
  headerTitleBlock: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  headerTitle: {
    fontFamily: FONT_FAMILIES.display.bold,
    fontSize: TYPOGRAPHY.sizes.lg,
    color: COLORS.textPrimary,
    letterSpacing: 0.7,
    includeFontPadding: false,
  },
  headerSubtitle: {
    fontFamily: FONT_FAMILIES.mono.regular,
    fontSize: TYPOGRAPHY.sizes.xs,
    color: COLORS.playerHover,
    includeFontPadding: false,
  },
  closeBtn: {
    width: 44,
    height: 44,
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: COLORS.borderStone,
    backgroundColor: COLORS.bgChamber,
    alignItems: 'center',
    justifyContent: 'center',
  },
  closeBtnPressed: {
    borderColor: COLORS.borderActive,
    backgroundColor: COLORS.bgElevatedHover,
  },
  closeBtnText: {
    fontFamily: FONT_FAMILIES.mono.bold,
    fontSize: 20,
    lineHeight: 22,
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  toolbarRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 6,
  },
  toolChip: {
    minHeight: 44,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: RADII.xs,
    borderWidth: 1,
    borderColor: COLORS.borderStone,
    backgroundColor: COLORS.bgChamber,
    alignItems: 'center',
    justifyContent: 'center',
  },
  toolChipAccent: {
    borderColor: COLORS.player,
    backgroundColor: COLORS.playerSubtleBg,
  },
  toolChipDanger: {
    borderColor: COLORS.dangerSubtleBorder,
    backgroundColor: COLORS.dangerSubtleBg,
  },
  toolChipPressed: {
    borderColor: COLORS.borderActive,
    backgroundColor: COLORS.bgElevatedHover,
  },
  toolChipDisabled: {
    opacity: 0.42,
  },
  toolChipText: {
    fontFamily: FONT_FAMILIES.mono.semiBold,
    fontSize: TYPOGRAPHY.sizes.xs,
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  toolChipTextAccent: {
    color: COLORS.playerHover,
  },
  toolChipTextDanger: {
    color: COLORS.errorText,
  },
  splitLayout: {
    flex: 1,
    flexDirection: 'row',
    gap: SPACING[3],
    minHeight: 0,
  },
  splitLayoutCompact: {
    gap: SPACING[2],
  },
  sidebarScroll: {
    width: 300,
    flexShrink: 0,
  },
  sidebarScrollContent: {
    paddingBottom: SPACING[3],
  },
  gridPaneWide: {
    flex: 1,
    minWidth: 0,
    minHeight: 0,
  },
  stackedScroll: {
    flex: 1,
  },
  stackedScrollContent: {
    gap: SPACING[3],
    paddingBottom: SPACING[3],
  },
  sidebarInner: {
    gap: SPACING[2],
  },
  sectionHeading: {
    fontFamily: FONT_FAMILIES.mono.bold,
    fontSize: TYPOGRAPHY.sizes.xs,
    letterSpacing: 0.8,
    color: COLORS.player,
    includeFontPadding: false,
  },
  categoryGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 5,
  },
  catChip: {
    minHeight: 44,
    paddingHorizontal: 9,
    paddingVertical: 6,
    borderRadius: RADII.xs,
    borderWidth: 1,
    borderColor: COLORS.borderStone,
    backgroundColor: COLORS.bgChamber,
    alignItems: 'center',
    justifyContent: 'center',
  },
  catChipActive: {
    borderColor: COLORS.player,
    backgroundColor: COLORS.playerGlowSoft,
  },
  catChipPressed: {
    borderColor: COLORS.borderActive,
    backgroundColor: COLORS.bgElevatedHover,
  },
  catChipText: {
    fontFamily: FONT_FAMILIES.mono.semiBold,
    fontSize: TYPOGRAPHY.sizes.xs,
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  catChipTextActive: {
    color: COLORS.playerHover,
  },
  paletteHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING[2],
    marginTop: 2,
  },
  clearSelectedBtn: {
    minHeight: 44,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: RADII.xs,
    borderWidth: 1,
    borderColor: COLORS.borderStone,
    backgroundColor: COLORS.bgChamber,
    justifyContent: 'center',
  },
  clearSelectedText: {
    fontFamily: FONT_FAMILIES.mono.semiBold,
    fontSize: TYPOGRAPHY.sizes.xs,
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  paletteList: {
    gap: 5,
  },
  paletteItem: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING[2],
    paddingHorizontal: SPACING[2],
    paddingVertical: 7,
    borderRadius: RADII.xs,
    borderWidth: 1,
    borderColor: COLORS.borderStone,
    backgroundColor: COLORS.bgChamber,
  },
  paletteItemSelected: {
    borderColor: COLORS.player,
    backgroundColor: COLORS.playerSubtleBg,
  },
  paletteItemIneligible: {
    opacity: 0.56,
  },
  paletteItemPressed: {
    borderColor: COLORS.borderActive,
    backgroundColor: COLORS.bgElevatedHover,
  },
  paletteItemCopy: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  paletteItemLabel: {
    fontFamily: FONT_FAMILIES.body.semiBold,
    fontSize: 12.5,
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  paletteItemLabelSelected: {
    color: COLORS.playerHover,
  },
  paletteItemMeta: {
    fontFamily: FONT_FAMILIES.mono.regular,
    fontSize: TYPOGRAPHY.sizes.xs,
    color: COLORS.textMuted,
    includeFontPadding: false,
  },
  modePill: {
    paddingHorizontal: 6,
    paddingVertical: 3,
    borderRadius: RADII.xs,
    borderWidth: 1,
    borderColor: COLORS.borderStone,
    backgroundColor: COLORS.bgRecessed,
  },
  modePillManual: {
    borderColor: COLORS.player,
    backgroundColor: COLORS.playerGlowMedium,
  },
  modePillFixed: {
    borderColor: COLORS.borderStone,
    backgroundColor: COLORS.hudMutedTrackBg,
  },
  modePillText: {
    fontFamily: FONT_FAMILIES.mono.bold,
    fontSize: TYPOGRAPHY.sizes.xs,
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  modePillTextManual: {
    color: COLORS.playerHover,
  },
  inspectorCard: {
    padding: SPACING[2],
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: COLORS.borderStone,
    backgroundColor: COLORS.bgRecessed,
    gap: 6,
  },
  inspectorBody: {
    gap: 6,
  },
  inspectorCoords: {
    fontFamily: FONT_FAMILIES.mono.semiBold,
    fontSize: TYPOGRAPHY.sizes.xs,
    color: COLORS.cyan,
    includeFontPadding: false,
  },
  inspectorBrushNote: {
    fontFamily: FONT_FAMILIES.body.regular,
    fontSize: TYPOGRAPHY.sizes.xs,
    lineHeight: 16,
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  inspectorEmpty: {
    fontFamily: FONT_FAMILIES.body.regular,
    fontSize: TYPOGRAPHY.sizes.xs,
    lineHeight: 17,
    color: COLORS.textMuted,
    includeFontPadding: false,
  },
  inspectorList: {
    gap: 5,
  },
  inspectorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING[2],
    padding: 6,
    borderRadius: RADII.xs,
    borderWidth: 1,
    borderColor: COLORS.borderStone,
    backgroundColor: COLORS.bgChamber,
  },
  inspectorRowInvalid: {
    borderColor: COLORS.danger,
    backgroundColor: COLORS.errorBg,
  },
  inspectorRowCopy: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  inspectorEntityName: {
    fontFamily: FONT_FAMILIES.body.semiBold,
    fontSize: 12,
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  inspectorConflictText: {
    fontFamily: FONT_FAMILIES.body.regular,
    fontSize: TYPOGRAPHY.sizes.xs,
    lineHeight: 16,
    color: COLORS.errorText,
    includeFontPadding: false,
  },
  removeBtn: {
    minHeight: 44,
    paddingHorizontal: 10,
    borderRadius: RADII.xs,
    borderWidth: 1,
    borderColor: COLORS.dangerSubtleBorder,
    backgroundColor: COLORS.dangerSubtleBg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  removeBtnPressed: {
    backgroundColor: COLORS.dangerDeepBg,
  },
  removeBtnText: {
    fontFamily: FONT_FAMILIES.mono.bold,
    fontSize: TYPOGRAPHY.sizes.xs,
    color: COLORS.errorText,
    includeFontPadding: false,
  },
  statusCard: {
    padding: SPACING[2],
    borderRadius: RADII.sm,
    borderWidth: 1,
    gap: 4,
  },
  statusCardValid: {
    borderColor: COLORS.exitSubtleBorder,
    backgroundColor: COLORS.exitSubtleBg,
  },
  statusCardBlocked: {
    borderColor: COLORS.danger,
    backgroundColor: COLORS.errorBg,
  },
  statusBadge: {
    fontFamily: FONT_FAMILIES.mono.bold,
    fontSize: TYPOGRAPHY.sizes.xs,
    letterSpacing: 0.6,
    includeFontPadding: false,
  },
  statusBadgeValid: {
    color: COLORS.exit,
  },
  statusBadgeBlocked: {
    color: COLORS.errorText,
  },
  statusErrorText: {
    fontFamily: FONT_FAMILIES.body.medium,
    fontSize: TYPOGRAPHY.sizes.xs,
    lineHeight: 16,
    color: COLORS.dangerText,
    includeFontPadding: false,
  },
  statusWarningText: {
    fontFamily: FONT_FAMILIES.body.regular,
    fontSize: TYPOGRAPHY.sizes.xs,
    lineHeight: 16,
    color: COLORS.infoText,
    includeFontPadding: false,
  },
  gridPane: {
    flex: 1,
    gap: SPACING[2],
    minHeight: 260,
  },
  gridTopBar: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING[2],
  },
  gridHint: {
    flex: 1,
    minWidth: 160,
    fontFamily: FONT_FAMILIES.body.regular,
    fontSize: 12,
    lineHeight: 16,
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  zoomGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  zoomBtn: {
    width: 44,
    height: 44,
    borderRadius: RADII.xs,
    borderWidth: 1,
    borderColor: COLORS.borderStone,
    backgroundColor: COLORS.bgChamber,
    alignItems: 'center',
    justifyContent: 'center',
  },
  zoomBtnText: {
    fontFamily: FONT_FAMILIES.mono.bold,
    fontSize: 16,
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  zoomLabel: {
    minWidth: 44,
    textAlign: 'center',
    fontFamily: FONT_FAMILIES.mono.semiBold,
    fontSize: TYPOGRAPHY.sizes.xs,
    color: COLORS.textMuted,
    includeFontPadding: false,
  },
  legendRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 10,
  },
  legendItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  legendSwatch: {
    width: 12,
    height: 12,
    borderRadius: 2,
    borderWidth: 1,
  },
  legendText: {
    fontFamily: FONT_FAMILIES.mono.regular,
    fontSize: TYPOGRAPHY.sizes.xs,
    color: COLORS.textMuted,
    includeFontPadding: false,
  },
  feedbackBanner: {
    paddingHorizontal: SPACING[3],
    paddingVertical: 7,
    borderRadius: RADII.xs,
    borderWidth: 1,
  },
  feedbackInfo: {
    borderColor: COLORS.infoBorder,
    backgroundColor: COLORS.infoBg,
  },
  feedbackSuccess: {
    borderColor: COLORS.exitSubtleBorder,
    backgroundColor: COLORS.exitSubtleBg,
  },
  feedbackError: {
    borderColor: COLORS.danger,
    backgroundColor: COLORS.errorBg,
  },
  feedbackText: {
    fontFamily: FONT_FAMILIES.body.medium,
    fontSize: 12,
    lineHeight: 16,
    includeFontPadding: false,
  },
  feedbackInfoText: {
    color: COLORS.infoText,
  },
  feedbackSuccessText: {
    color: COLORS.exit,
  },
  feedbackErrorText: {
    color: COLORS.dangerText,
  },
  gridViewport: {
    flex: 1,
    minHeight: 220,
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: COLORS.borderStone,
    backgroundColor: COLORS.bgVoid,
    overflow: 'hidden',
  },
  gridScrollVerticalContent: {
    padding: SPACING[2],
  },
  gridScrollHorizontalContent: {
    flexGrow: 1,
    justifyContent: 'center',
  },
  gridMatrix: {
    alignSelf: 'flex-start',
    borderWidth: 1,
    borderColor: COLORS.borderStone,
    backgroundColor: COLORS.bgMain,
  },
  gridRow: {
    flexDirection: 'row',
  },
  gridCell: {
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 0.5,
  },
  cellWall: {
    backgroundColor: COLORS.bgVoid,
    borderColor: COLORS.bgChamber,
  },
  cellPath: {
    backgroundColor: COLORS.slate900,
    borderColor: COLORS.slate700,
  },
  cellStart: {
    backgroundColor: 'rgba(16, 185, 129, 0.30)',
    borderColor: COLORS.exit,
  },
  cellExit: {
    backgroundColor: COLORS.cyanSubtleBorder,
    borderColor: COLORS.cyan,
  },
  cellRestricted: {
    backgroundColor: COLORS.dangerSubtleBg,
    borderColor: COLORS.dangerSubtleBorder,
  },
  cellPlaced: {
    backgroundColor: 'rgba(245, 158, 11, 0.28)',
    borderColor: COLORS.player,
  },
  cellPlacedSelected: {
    backgroundColor: COLORS.player,
    borderColor: COLORS.playerHover,
  },
  cellInvalid: {
    backgroundColor: COLORS.dangerDeepBg,
    borderColor: COLORS.dangerLight,
  },
  cellFocused: {
    borderWidth: 2,
    borderColor: COLORS.cyan,
  },
  cellLabel: {
    fontFamily: FONT_FAMILIES.mono.bold,
    includeFontPadding: false,
  },
  gridEmptyState: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: SPACING[4],
  },
  gridEmptyText: {
    fontFamily: FONT_FAMILIES.body.regular,
    fontSize: 13,
    color: COLORS.textMuted,
  },
  footerRow: {
    width: '100%',
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING[2],
  },
  footerSummaryText: {
    fontFamily: FONT_FAMILIES.mono.semiBold,
    fontSize: TYPOGRAPHY.sizes.xs,
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  footerButtons: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING[2],
  },
});
