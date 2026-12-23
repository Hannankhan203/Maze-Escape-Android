import React, { useCallback, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import Button from '../common/Button';
import Modal from '../common/Modal';
import { useKeyboardMetrics } from '../../hooks/useKeyboardMetrics';
import { PLACEMENT_PREFERENCE_REGISTRY } from '../../game/generation/placementPreferences';
import {
  QUANTITY_INELIGIBLE_ENVIRONMENTAL_TYPES,
  SANDBOX_CATEGORIES,
  SANDBOX_GLOBAL_LIMITS,
  getItemQuantityLimits,
  getSandboxCategorySummary,
  getSupportedPlacementPreferences,
  isItemQuantityEligible,
  isSandboxItemEnabled,
  normalizeSandboxConfig,
  setCategoryAllEnabled,
  setItemPlacementPreference,
  setItemQuantity,
  toggleSandboxItem,
} from '../../game/sandbox/sandboxConfig';
import {
  COLORS,
  FONT_FAMILIES,
  RADII,
  SPACING,
  TYPOGRAPHY,
} from '../../theme/tokens';

const KEYBOARD_SHORTCUT_SUFFIX_RE = /\s*\[Key:\s*[^\]]+\]/gi;
const EMPTY_ITEMS = Object.freeze([]);
const STEP_HIT_SLOP = Object.freeze({ top: 4, bottom: 4, left: 4, right: 4 });

/**
 * Strips desktop keyboard shortcut suffixes (e.g. "[Key: Q]") for Android display
 * without mutating shared catalog definitions or schema IDs.
 */
export function formatSandboxItemDisplayLabel(item) {
  const rawLabel =
    typeof item?.label === 'string' && item.label.length > 0
      ? item.label
      : String(item?.id || '');
  return rawLabel.replace(KEYBOARD_SHORTCUT_SUFFIX_RE, '').trim();
}

function groupItemsBySubGroup(items = []) {
  const order = [];
  const grouped = new Map();
  for (const item of items) {
    const key = item.subGroup || 'General';
    if (!grouped.has(key)) {
      grouped.set(key, []);
      order.push(key);
    }
    grouped.get(key).push(item);
  }
  return order.map((title) => ({
    title,
    items: grouped.get(title),
  }));
}

function resolvePreferenceMetadata(prefId, supportedPrefs = []) {
  const safeId = typeof prefId === 'string' && prefId ? prefId : 'auto';
  const registryEntry = PLACEMENT_PREFERENCE_REGISTRY[safeId] || null;
  const catalogEntry =
    supportedPrefs.find((pref) => pref.id === safeId) || null;
  return {
    id: safeId,
    label:
      registryEntry?.label ||
      catalogEntry?.label ||
      PLACEMENT_PREFERENCE_REGISTRY.auto?.label ||
      'Automatic / Balanced',
    description:
      registryEntry?.description ||
      PLACEMENT_PREFERENCE_REGISTRY.auto?.description ||
      '',
  };
}

/**
 * Shared tactile ON/OFF switch indicator used by both unified category cards
 * and the DeveloperSandboxView preference fallback toggle.
 */
export function SandboxSwitchIndicator({ checked, disabled = false }) {
  return (
    <View
      style={[
        styles.switchTrack,
        checked ? styles.switchTrackOn : styles.switchTrackOff,
        disabled && styles.switchTrackDisabled,
      ]}
      accessible={false}
      importantForAccessibility="no-hide-descendants"
    >
      {checked ? (
        <>
          <Text style={[styles.switchStateText, styles.switchStateTextOn]}>
            ON
          </Text>
          <View style={[styles.switchThumb, styles.switchThumbOn]} />
        </>
      ) : (
        <>
          <View style={[styles.switchThumb, styles.switchThumbOff]} />
          <Text style={[styles.switchStateText, styles.switchStateTextOff]}>
            OFF
          </Text>
        </>
      )}
    </View>
  );
}

/**
 * Unified, data-driven Sandbox category configuration renderer for THE ABYSS (Android).
 *
 * Parity source: `reference/web-sandbox-mode/src/components/sandbox/DeveloperSandboxView.jsx`
 * Renders all five canonical categories (Hazards, Collectibles, Hiding Spots,
 * Enemies, Environment) and all 56 catalog items with uniform cards, compact
 * inline quantity controls, native Modal placement-preference selection, and
 * parent-level validation/notice bubbling.
 */
export default function SandboxCategorySection({
  categoryId,
  sandboxConfig,
  onChangeConfig,
  disabled = false,
  loading = false,
  mazeDimensions = null,
  compact: compactProp,
  testID,
}) {
  const { stableWidth, stableHeight } = useKeyboardMetrics();
  const isCompact =
    compactProp !== undefined
      ? Boolean(compactProp)
      : stableHeight > 0 && stableHeight < 460;
  const useTwoColumns = stableWidth >= 680;
  const isLocked = Boolean(disabled || loading);

  const categoryMeta = useMemo(
    () =>
      SANDBOX_CATEGORIES.find((cat) => cat.id === categoryId) ||
      SANDBOX_CATEGORIES[0],
    [categoryId]
  );

  const activeCategoryId = categoryMeta.id;
  const resolvedTestId =
    testID || `sandbox-category-section-${activeCategoryId}`;

  const normalization = useMemo(
    () => normalizeSandboxConfig(sandboxConfig),
    [sandboxConfig]
  );
  const normalizedConfig = normalization.config;

  const categoryItems = categoryMeta.items || EMPTY_ITEMS;
  const itemGroups = useMemo(
    () => groupItemsBySubGroup(categoryItems),
    [categoryItems]
  );

  const categorySummary = useMemo(
    () => getSandboxCategorySummary(normalizedConfig, activeCategoryId),
    [normalizedConfig, activeCategoryId]
  );

  const categoryCap =
    SANDBOX_GLOBAL_LIMITS.categoryCaps[activeCategoryId] ??
    SANDBOX_GLOBAL_LIMITS.maxTotalSpawnableEntities;

  const categoryEntries =
    normalizedConfig?.categories?.[activeCategoryId]?.items || {};

  // Per-item transient quantity drafts keyed by `${categoryId}:${itemId}` with
  // the persisted quantity snapshot so ordinary rerenders preserve active edits
  // while external config/preset/reset updates automatically supersede stale drafts.
  const [draftsByKey, setDraftsByKey] = useState({});
  const [preferenceModalTarget, setPreferenceModalTarget] = useState(null);

  const activePreferenceItemId =
    preferenceModalTarget?.categoryId === activeCategoryId
      ? preferenceModalTarget.itemId
      : null;

  const clearItemDraft = useCallback((catId, itemId) => {
    const key = `${catId}:${itemId}`;
    setDraftsByKey((prev) => {
      if (!Object.prototype.hasOwnProperty.call(prev, key)) {
        return prev;
      }
      const next = { ...prev };
      delete next[key];
      return next;
    });
  }, []);

  const clearCategoryDrafts = useCallback((catId) => {
    const prefix = `${catId}:`;
    setDraftsByKey((prev) => {
      let changed = false;
      const next = {};
      for (const [k, v] of Object.entries(prev)) {
        if (k.startsWith(prefix)) {
          changed = true;
        } else {
          next[k] = v;
        }
      }
      return changed ? next : prev;
    });
  }, []);

  const commitConfigResult = useCallback(
    (result, extraNotices = []) => {
      const nextConfig = result?.config || normalizedConfig;
      const combinedNotices = Array.from(
        new Set(
          [
            ...(Array.isArray(extraNotices) ? extraNotices : []),
            ...(Array.isArray(result?.notices) ? result.notices : []),
          ].filter(Boolean)
        )
      );
      if (typeof onChangeConfig === 'function') {
        onChangeConfig(nextConfig, combinedNotices);
      }
    },
    [normalizedConfig, onChangeConfig]
  );

  const handleToggleAll = useCallback(
    (nextEnabled) => {
      if (isLocked) return;
      clearCategoryDrafts(activeCategoryId);
      setPreferenceModalTarget(null);
      const result = setCategoryAllEnabled(
        normalizedConfig,
        activeCategoryId,
        Boolean(nextEnabled)
      );
      commitConfigResult(result);
    },
    [
      isLocked,
      activeCategoryId,
      normalizedConfig,
      clearCategoryDrafts,
      commitConfigResult,
    ]
  );

  const handleToggleItem = useCallback(
    (itemId, nextEnabled) => {
      if (isLocked) return;
      clearItemDraft(activeCategoryId, itemId);
      const result = toggleSandboxItem(
        normalizedConfig,
        activeCategoryId,
        itemId,
        nextEnabled
      );
      commitConfigResult(result);
    },
    [
      isLocked,
      activeCategoryId,
      normalizedConfig,
      clearItemDraft,
      commitConfigResult,
    ]
  );

  const commitQuantityValue = useCallback(
    (itemId, candidateQty, limits) => {
      if (isLocked) return;
      clearItemDraft(activeCategoryId, itemId);

      if (candidateQty === null) {
        const result = setItemQuantity(
          normalizedConfig,
          activeCategoryId,
          itemId,
          null
        );
        commitConfigResult(result);
        return;
      }

      const preClampNotices = [];
      let nextQty = candidateQty;
      if (nextQty < limits.min) {
        nextQty = limits.min;
        preClampNotices.push(
          `Clamped quantity for ${itemId} to minimum (${limits.min}).`
        );
      } else if (nextQty > limits.max) {
        nextQty = limits.max;
        preClampNotices.push(
          `Clamped quantity for ${itemId} to per-item limit (${limits.max}).`
        );
      }

      const result = setItemQuantity(
        normalizedConfig,
        activeCategoryId,
        itemId,
        nextQty
      );
      commitConfigResult(result, preClampNotices);
    },
    [
      isLocked,
      activeCategoryId,
      normalizedConfig,
      clearItemDraft,
      commitConfigResult,
    ]
  );

  const handleQuantityStep = useCallback(
    (itemId, currentQty, delta, limits) => {
      if (isLocked) return;
      let nextQty;
      if (currentQty === null || currentQty === undefined) {
        nextQty =
          delta > 0 ? Math.min(limits.max, Math.max(limits.min, 1)) : 0;
      } else {
        nextQty = Math.max(
          limits.min,
          Math.min(limits.max, currentQty + delta)
        );
      }
      commitQuantityValue(itemId, nextQty, limits);
    },
    [isLocked, commitQuantityValue]
  );

  const handleQuantityChangeText = useCallback(
    (itemId, rawText, limits, persistedQty) => {
      if (isLocked) return;
      const text = typeof rawText === 'string' ? rawText : '';
      const trimmed = text.trim();
      const key = `${activeCategoryId}:${itemId}`;

      if (trimmed === '') {
        clearItemDraft(activeCategoryId, itemId);
        if (persistedQty !== null && persistedQty !== undefined) {
          commitQuantityValue(itemId, null, limits);
        }
        return;
      }

      if (!/^\d+$/.test(trimmed)) {
        const isNegativeAttempt = trimmed.startsWith('-');
        const message = isNegativeAttempt
          ? `Negative quantities are not allowed (min ${limits.min}).`
          : `Enter a whole number (${limits.min}–${limits.max}).`;
        setDraftsByKey((prev) => ({
          ...prev,
          [key]: {
            text,
            baseQty: persistedQty,
            error: message,
          },
        }));
        return;
      }

      const parsed = Number.parseInt(trimmed, 10);
      if (!Number.isSafeInteger(parsed)) {
        setDraftsByKey((prev) => ({
          ...prev,
          [key]: {
            text,
            baseQty: persistedQty,
            error: `Enter a whole number (${limits.min}–${limits.max}).`,
          },
        }));
        return;
      }

      commitQuantityValue(itemId, parsed, limits);
    },
    [isLocked, activeCategoryId, clearItemDraft, commitQuantityValue]
  );

  const handleQuantityBlur = useCallback(
    (itemId) => {
      clearItemDraft(activeCategoryId, itemId);
    },
    [activeCategoryId, clearItemDraft]
  );

  const handleSelectPreference = useCallback(
    (itemId, prefId) => {
      if (isLocked) return;
      setPreferenceModalTarget(null);
      const result = setItemPlacementPreference(
        normalizedConfig,
        activeCategoryId,
        itemId,
        prefId
      );
      commitConfigResult(result);
    },
    [isLocked, activeCategoryId, normalizedConfig, commitConfigResult]
  );

  const activeModalItem = useMemo(() => {
    if (!activePreferenceItemId) return null;
    return (
      categoryItems.find((item) => item.id === activePreferenceItemId) || null
    );
  }, [activePreferenceItemId, categoryItems]);

  const activeModalDisplayLabel = activeModalItem
    ? formatSandboxItemDisplayLabel(activeModalItem)
    : '';

  const activeModalSupportedPrefs = useMemo(() => {
    if (!activeModalItem) return [];
    return getSupportedPlacementPreferences(
      activeCategoryId,
      activeModalItem.id
    );
  }, [activeCategoryId, activeModalItem]);

  const activeModalCurrentPref =
    (activeModalItem &&
      categoryEntries[activeModalItem.id]?.placementPreference) ||
    'auto';

  const allowFallback = Boolean(normalizedConfig.allowPreferenceFallback);

  return (
    <View
      style={[styles.container, isCompact && styles.containerCompact]}
      testID={resolvedTestId}
    >
      {/* Section Header Bar (matches Web .lv-sandbox-section-bar) */}
      <View
        style={[styles.sectionBar, isCompact && styles.sectionBarCompact]}
        testID={`sandbox-section-bar-${activeCategoryId}`}
      >
        <View style={styles.sectionBarCopy}>
          <Text style={styles.sectionBarTitle}>{categoryMeta.label}</Text>
          <Text style={styles.sectionBarDesc}>
            {`${categoryMeta.description} (Explicit spawns: ${categorySummary.explicitSpawnTotal} / ${categoryCap} cap · Manual: ${categorySummary.manualSpawnTotal || 0})`}
          </Text>
        </View>
        <View style={styles.sectionBarActions}>
          <Button
            variant="secondary"
            size="sm"
            disabled={isLocked || categorySummary.allSelected}
            onPress={() => handleToggleAll(true)}
            testID="sandbox-select-all-btn"
          >
            Select All
          </Button>
          <Button
            variant="secondary"
            size="sm"
            disabled={isLocked || categorySummary.noneSelected}
            onPress={() => handleToggleAll(false)}
            testID="sandbox-clear-all-btn"
          >
            Clear All
          </Button>
        </View>
      </View>

      {/* Sub-grouped Uniform Item Cards */}
      {itemGroups.map((group) => {
        const enabledInGroup = group.items.filter((item) =>
          isSandboxItemEnabled(normalizedConfig, activeCategoryId, item.id)
        ).length;

        return (
          <View key={group.title} style={styles.groupBlock}>
            <View style={styles.groupHeader}>
              <Text style={styles.groupTitle}>{group.title}</Text>
              <Text style={styles.groupCount}>
                {enabledInGroup}/{group.items.length} enabled
              </Text>
            </View>

            <View
              style={[
                styles.itemsGrid,
                useTwoColumns && styles.itemsGridTwoCol,
              ]}
            >
              {group.items.map((item) => {
                const displayLabel = formatSandboxItemDisplayLabel(item);
                const enabled = isSandboxItemEnabled(
                  normalizedConfig,
                  activeCategoryId,
                  item.id
                );
                const isEligible = isItemQuantityEligible(
                  activeCategoryId,
                  item.id
                );
                const itemEntry = categoryEntries[item.id] || {};
                const limits = isEligible
                  ? getItemQuantityLimits(
                      activeCategoryId,
                      item.id,
                      mazeDimensions
                    )
                  : null;
                const supportedPrefs = isEligible
                  ? getSupportedPlacementPreferences(activeCategoryId, item.id)
                  : [];
                const hasExplicitQty =
                  itemEntry.quantity !== null &&
                  itemEntry.quantity !== undefined;
                const persistedQty = hasExplicitQty ? itemEntry.quantity : null;
                const isZeroQty = hasExplicitQty && itemEntry.quantity === 0;
                const manualCount = Array.isArray(itemEntry.manualPlacements)
                  ? itemEntry.manualPlacements.length
                  : 0;
                const prefMeta = isEligible
                  ? resolvePreferenceMetadata(
                      itemEntry.placementPreference,
                      supportedPrefs
                    )
                  : null;

                const draftKey = `${activeCategoryId}:${item.id}`;
                const draftEntry = draftsByKey[draftKey];
                const isDraftActive =
                  Boolean(draftEntry) && draftEntry.baseQty === persistedQty;
                const inputValue = isDraftActive
                  ? draftEntry.text
                  : hasExplicitQty
                    ? String(itemEntry.quantity)
                    : '';
                const itemQtyError = isDraftActive ? draftEntry.error : null;

                return (
                  <View
                    key={item.id}
                    style={[
                      styles.itemCard,
                      useTwoColumns && styles.itemCardTwoCol,
                      !enabled && styles.itemCardDisabled,
                    ]}
                    testID={`sandbox-item-card-${activeCategoryId}-${item.id}`}
                  >
                    {/* Card Toggle Header */}
                    <Pressable
                      onPress={() => handleToggleItem(item.id, !enabled)}
                      disabled={isLocked}
                      accessibilityRole="switch"
                      accessibilityLabel={displayLabel}
                      accessibilityHint={item.description}
                      accessibilityState={{
                        checked: enabled,
                        disabled: isLocked,
                      }}
                      testID={`sandbox-toggle-${activeCategoryId}-${item.id}`}
                      style={({ pressed }) => [
                        styles.toggleRow,
                        pressed && !isLocked && styles.toggleRowPressed,
                      ]}
                    >
                      <View style={styles.toggleCopy}>
                        <Text style={styles.itemTitle}>{displayLabel}</Text>
                        {item.description ? (
                          <Text style={styles.itemDesc}>{item.description}</Text>
                        ) : null}
                      </View>
                      <SandboxSwitchIndicator
                        checked={enabled}
                        disabled={isLocked}
                      />
                    </Pressable>

                    {/* Enabled-Only Controls or Fixed-System Note */}
                    {enabled ? (
                      !isEligible ? (
                        <View
                          style={styles.ineligibleNote}
                          testID={`sandbox-ineligible-${activeCategoryId}-${item.id}`}
                        >
                          <View style={styles.ineligibleTag}>
                            <Text style={styles.ineligibleTagText}>
                              FIXED SYSTEM
                            </Text>
                          </View>
                          <Text style={styles.ineligibleDesc}>
                            {QUANTITY_INELIGIBLE_ENVIRONMENTAL_TYPES[item.id] ||
                              'Fixed architectural layer'}
                          </Text>
                        </View>
                      ) : (
                        <View
                          style={styles.itemControls}
                          testID={`sandbox-controls-${activeCategoryId}-${item.id}`}
                        >
                          {/* Compact Horizontal Quantity Row */}
                          <View style={styles.qtyControlGroup}>
                            <View style={styles.qtyControlRow}>
                              <Text style={styles.controlInlineLabel}>Qty:</Text>

                              <View style={styles.qtyStepper}>
                                <Pressable
                                  onPress={() =>
                                    handleQuantityStep(
                                      item.id,
                                      itemEntry.quantity,
                                      -1,
                                      limits
                                    )
                                  }
                                  disabled={
                                    isLocked ||
                                    (hasExplicitQty &&
                                      itemEntry.quantity <= limits.min)
                                  }
                                  hitSlop={STEP_HIT_SLOP}
                                  accessibilityRole="button"
                                  accessibilityLabel={`Decrease quantity for ${displayLabel}`}
                                  testID={`sandbox-qty-dec-${activeCategoryId}-${item.id}`}
                                  style={({ pressed }) => [
                                    styles.stepBtn,
                                    pressed &&
                                      !isLocked &&
                                      styles.stepBtnPressed,
                                    (isLocked ||
                                      (hasExplicitQty &&
                                        itemEntry.quantity <= limits.min)) &&
                                      styles.stepBtnDisabled,
                                  ]}
                                >
                                  <Text style={styles.stepBtnText}>−</Text>
                                </Pressable>

                                <TextInput
                                  value={inputValue}
                                  onChangeText={(text) =>
                                    handleQuantityChangeText(
                                      item.id,
                                      text,
                                      limits,
                                      persistedQty
                                    )
                                  }
                                  onBlur={() => handleQuantityBlur(item.id)}
                                  editable={!isLocked}
                                  keyboardType="number-pad"
                                  returnKeyType="done"
                                  maxLength={4}
                                  placeholder="Auto"
                                  placeholderTextColor={COLORS.textPlaceholder}
                                  accessibilityLabel={`${displayLabel} quantity`}
                                  accessibilityHint={`Enter ${limits.min} to ${limits.max}, or clear for Auto`}
                                  testID={`sandbox-qty-${activeCategoryId}-${item.id}`}
                                  style={[
                                    styles.qtyInput,
                                    Boolean(itemQtyError) &&
                                      styles.qtyInputError,
                                    isZeroQty && styles.qtyInputZero,
                                  ]}
                                />

                                <Pressable
                                  onPress={() =>
                                    handleQuantityStep(
                                      item.id,
                                      itemEntry.quantity,
                                      1,
                                      limits
                                    )
                                  }
                                  disabled={
                                    isLocked ||
                                    (hasExplicitQty &&
                                      itemEntry.quantity >= limits.max)
                                  }
                                  hitSlop={STEP_HIT_SLOP}
                                  accessibilityRole="button"
                                  accessibilityLabel={`Increase quantity for ${displayLabel}`}
                                  testID={`sandbox-qty-inc-${activeCategoryId}-${item.id}`}
                                  style={({ pressed }) => [
                                    styles.stepBtn,
                                    pressed &&
                                      !isLocked &&
                                      styles.stepBtnPressed,
                                    (isLocked ||
                                      (hasExplicitQty &&
                                        itemEntry.quantity >= limits.max)) &&
                                      styles.stepBtnDisabled,
                                  ]}
                                >
                                  <Text style={styles.stepBtnText}>+</Text>
                                </Pressable>

                                {hasExplicitQty ? (
                                  <Pressable
                                    onPress={() =>
                                      commitQuantityValue(item.id, null, limits)
                                    }
                                    disabled={isLocked}
                                    hitSlop={STEP_HIT_SLOP}
                                    accessibilityRole="button"
                                    accessibilityLabel={`Reset ${displayLabel} quantity to Auto`}
                                    testID={`sandbox-qty-auto-${activeCategoryId}-${item.id}`}
                                    style={({ pressed }) => [
                                      styles.autoBtn,
                                      pressed &&
                                        !isLocked &&
                                        styles.stepBtnPressed,
                                      isLocked && styles.stepBtnDisabled,
                                    ]}
                                  >
                                    <Text style={styles.autoBtnText}>Auto</Text>
                                  </Pressable>
                                ) : null}
                              </View>

                              <Text style={styles.qtyLimitText}>
                                {limits.min}–{limits.max}
                              </Text>

                              {isZeroQty ? (
                                <View
                                  style={styles.zeroBadge}
                                  testID={`sandbox-qty-zero-${activeCategoryId}-${item.id}`}
                                >
                                  <Text style={styles.zeroBadgeText}>
                                    Disabled (0)
                                  </Text>
                                </View>
                              ) : null}

                              {manualCount > 0 ? (
                                <View
                                  style={styles.manualBadge}
                                  testID={`sandbox-manual-count-${activeCategoryId}-${item.id}`}
                                >
                                  <Text style={styles.manualBadgeText}>
                                    Manual: {manualCount}
                                  </Text>
                                </View>
                              ) : null}
                            </View>

                            {itemQtyError ? (
                              <Text
                                style={styles.inlineErrorText}
                                testID={`sandbox-qty-error-${activeCategoryId}-${item.id}`}
                              >
                                {itemQtyError}
                              </Text>
                            ) : null}
                          </View>

                          {/* Compact Inline Placement Preference Trigger */}
                          <View style={styles.prefControlRow}>
                            <Text style={styles.controlInlineLabel}>
                              Placement:
                            </Text>
                            <Pressable
                              onPress={() =>
                                setPreferenceModalTarget({
                                  categoryId: activeCategoryId,
                                  itemId: item.id,
                                })
                              }
                              disabled={isLocked}
                              hitSlop={STEP_HIT_SLOP}
                              accessibilityRole="button"
                              accessibilityLabel={`${displayLabel} placement preference: ${prefMeta.label}`}
                              accessibilityHint="Opens placement preference selector"
                              testID={`sandbox-pref-${activeCategoryId}-${item.id}`}
                              style={({ pressed }) => [
                                styles.prefTriggerBtn,
                                pressed &&
                                  !isLocked &&
                                  styles.prefTriggerBtnPressed,
                                isLocked && styles.stepBtnDisabled,
                              ]}
                            >
                              <Text
                                style={styles.prefTriggerText}
                                numberOfLines={1}
                              >
                                {prefMeta.label}
                              </Text>
                              <Text style={styles.prefTriggerChevron}>▾</Text>
                            </Pressable>
                          </View>
                        </View>
                      )
                    ) : null}
                  </View>
                );
              })}
            </View>
          </View>
        );
      })}

      {/* Native In-Tree Placement Preference Picker Modal */}
      <Modal
        visible={Boolean(activeModalItem)}
        onClose={() => setPreferenceModalTarget(null)}
        title={
          activeModalItem
            ? `${activeModalDisplayLabel} Placement`
            : 'Placement Preference'
        }
        subtitle={
          allowFallback
            ? 'Preferences rank candidate cells; fallback to other valid cells is allowed when needed.'
            : 'Preferences strictly filter candidate cells (fallback is currently off).'
        }
        size="md"
        testID={`sandbox-pref-modal-${activeCategoryId}`}
      >
        <View
          style={styles.prefModalList}
          accessibilityRole="radiogroup"
          accessibilityLabel="Placement preference options"
        >
          {activeModalSupportedPrefs.map((pref) => {
            const meta = resolvePreferenceMetadata(
              pref.id,
              activeModalSupportedPrefs
            );
            const selected = activeModalCurrentPref === pref.id;
            return (
              <Pressable
                key={pref.id}
                onPress={() =>
                  activeModalItem &&
                  handleSelectPreference(activeModalItem.id, pref.id)
                }
                accessibilityRole="radio"
                accessibilityLabel={meta.label}
                accessibilityHint={meta.description}
                accessibilityState={{ selected }}
                testID={`sandbox-pref-option-${activeCategoryId}-${pref.id}`}
                style={({ pressed }) => [
                  styles.prefOptionRow,
                  selected && styles.prefOptionRowSelected,
                  pressed && !selected && styles.prefOptionRowPressed,
                ]}
              >
                <View style={styles.prefOptionCopy}>
                  <Text
                    style={[
                      styles.prefOptionTitle,
                      selected && styles.prefOptionTitleSelected,
                    ]}
                  >
                    {meta.label}
                  </Text>
                  {meta.description ? (
                    <Text style={styles.prefOptionDesc}>
                      {meta.description}
                    </Text>
                  ) : null}
                </View>

                <View
                  style={[
                    styles.radioOuter,
                    selected && styles.radioOuterSelected,
                  ]}
                  accessible={false}
                  importantForAccessibility="no-hide-descendants"
                >
                  {selected ? <View style={styles.radioInner} /> : null}
                </View>
              </Pressable>
            );
          })}
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    width: '100%',
    gap: SPACING[4],
  },
  containerCompact: {
    gap: SPACING[3],
  },
  sectionBar: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING[3],
    paddingVertical: SPACING[3],
    paddingHorizontal: SPACING[4],
    borderRadius: RADII.md,
    borderWidth: 1,
    borderColor: COLORS.borderStone,
    backgroundColor: COLORS.hudSurfaceDark,
  },
  sectionBarCompact: {
    paddingVertical: SPACING[2],
    paddingHorizontal: SPACING[3],
    gap: SPACING[2],
  },
  sectionBarCopy: {
    flex: 1,
    minWidth: 220,
    gap: 3,
  },
  sectionBarTitle: {
    fontFamily: FONT_FAMILIES.display.bold,
    fontSize: TYPOGRAPHY.sizes.base,
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  sectionBarDesc: {
    fontFamily: FONT_FAMILIES.body.regular,
    fontSize: TYPOGRAPHY.sizes.xs,
    lineHeight: 17,
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  sectionBarActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: SPACING[2],
    flexShrink: 0,
  },
  groupBlock: {
    gap: SPACING[2],
  },
  groupHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING[2],
  },
  groupTitle: {
    fontFamily: FONT_FAMILIES.mono.bold,
    fontSize: TYPOGRAPHY.sizes.xs,
    letterSpacing: 0.9,
    textTransform: 'uppercase',
    color: COLORS.playerHover,
    includeFontPadding: false,
  },
  groupCount: {
    fontFamily: FONT_FAMILIES.mono.regular,
    fontSize: TYPOGRAPHY.sizes.xs,
    color: COLORS.textMuted,
    includeFontPadding: false,
  },
  itemsGrid: {
    flexDirection: 'column',
    gap: SPACING[2],
  },
  itemsGridTwoCol: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'stretch',
  },
  itemCard: {
    width: '100%',
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: COLORS.borderStone,
    backgroundColor: 'rgba(12, 17, 26, 0.88)',
    overflow: 'hidden',
  },
  itemCardTwoCol: {
    width: '48.8%',
    flexGrow: 1,
    flexBasis: 310,
  },
  itemCardDisabled: {
    opacity: 0.72,
  },
  toggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING[3],
    paddingVertical: SPACING[3],
    paddingHorizontal: SPACING[3],
    minHeight: 54,
  },
  toggleRowPressed: {
    backgroundColor: COLORS.bgElevated,
  },
  toggleCopy: {
    flex: 1,
    minWidth: 0,
    gap: 3,
  },
  itemTitle: {
    fontFamily: FONT_FAMILIES.body.semiBold,
    fontSize: TYPOGRAPHY.sizes.sm,
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  itemDesc: {
    fontFamily: FONT_FAMILIES.body.regular,
    fontSize: TYPOGRAPHY.sizes.xs,
    lineHeight: 16,
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  switchTrack: {
    width: 72,
    height: 32,
    borderRadius: RADII.sm,
    borderWidth: 1,
    paddingHorizontal: 6,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexShrink: 0,
  },
  switchTrackOn: {
    backgroundColor: COLORS.playerGlowMedium,
    borderColor: COLORS.player,
  },
  switchTrackOff: {
    backgroundColor: COLORS.bgChamber,
    borderColor: COLORS.borderStone,
  },
  switchTrackDisabled: {
    opacity: 0.55,
  },
  switchThumb: {
    width: 20,
    height: 22,
    borderRadius: RADII.xs,
  },
  switchThumbOn: {
    backgroundColor: COLORS.player,
  },
  switchThumbOff: {
    backgroundColor: COLORS.textMuted,
  },
  switchStateText: {
    fontFamily: FONT_FAMILIES.mono.bold,
    fontSize: TYPOGRAPHY.sizes.xs,
    letterSpacing: 0.4,
    includeFontPadding: false,
  },
  switchStateTextOn: {
    color: COLORS.playerGlow,
    marginLeft: 2,
  },
  switchStateTextOff: {
    color: COLORS.textMuted,
    marginRight: 2,
  },
  ineligibleNote: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: SPACING[2],
    paddingVertical: SPACING[2],
    paddingHorizontal: SPACING[3],
    borderTopWidth: 1,
    borderStyle: 'dashed',
    borderTopColor: COLORS.borderStone,
    backgroundColor: 'rgba(12, 17, 26, 0.75)',
  },
  ineligibleTag: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: RADII.xs,
    borderWidth: 1,
    borderColor: COLORS.playerBorder,
    backgroundColor: 'rgba(245, 158, 11, 0.12)',
  },
  ineligibleTagText: {
    fontFamily: FONT_FAMILIES.mono.bold,
    fontSize: TYPOGRAPHY.sizes.xs,
    letterSpacing: 0.5,
    color: COLORS.player,
    includeFontPadding: false,
  },
  ineligibleDesc: {
    flex: 1,
    minWidth: 150,
    fontFamily: FONT_FAMILIES.mono.regular,
    fontSize: TYPOGRAPHY.sizes.xs,
    lineHeight: 16,
    color: COLORS.textMuted,
    includeFontPadding: false,
  },
  itemControls: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING[2],
    paddingVertical: SPACING[2],
    paddingHorizontal: SPACING[3],
    borderTopWidth: 1,
    borderStyle: 'dashed',
    borderTopColor: COLORS.borderStone,
    backgroundColor: 'rgba(10, 15, 24, 0.85)',
  },
  qtyControlGroup: {
    flexShrink: 1,
    gap: 4,
  },
  qtyControlRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 6,
  },
  controlInlineLabel: {
    fontFamily: FONT_FAMILIES.mono.regular,
    fontSize: TYPOGRAPHY.sizes.xs,
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  qtyStepper: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  stepBtn: {
    minWidth: 44,
    minHeight: 44,
    paddingHorizontal: 8,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: RADII.xs,
    borderWidth: 1,
    borderColor: COLORS.borderStone,
    backgroundColor: COLORS.bgElevated,
  },
  stepBtnPressed: {
    borderColor: COLORS.player,
    backgroundColor: COLORS.bgElevatedHover,
  },
  stepBtnDisabled: {
    opacity: 0.4,
  },
  stepBtnText: {
    fontFamily: FONT_FAMILIES.mono.bold,
    fontSize: 14,
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  qtyInput: {
    width: 52,
    height: 44,
    paddingHorizontal: 6,
    paddingVertical: 0,
    borderRadius: RADII.xs,
    borderWidth: 1,
    borderColor: COLORS.borderStone,
    backgroundColor: COLORS.bgChamber,
    fontFamily: FONT_FAMILIES.mono.semiBold,
    fontSize: 12.5,
    color: COLORS.textPrimary,
    textAlign: 'center',
    includeFontPadding: false,
  },
  qtyInputError: {
    borderColor: COLORS.danger,
  },
  qtyInputZero: {
    borderColor: COLORS.errorBorder,
    color: COLORS.errorText,
  },
  autoBtn: {
    minHeight: 44,
    paddingHorizontal: 9,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: RADII.xs,
    borderWidth: 1,
    borderColor: COLORS.borderStone,
    backgroundColor: COLORS.bgElevated,
  },
  autoBtnText: {
    fontFamily: FONT_FAMILIES.mono.bold,
    fontSize: TYPOGRAPHY.sizes.xs,
    color: COLORS.playerHover,
    includeFontPadding: false,
  },
  qtyLimitText: {
    fontFamily: FONT_FAMILIES.mono.regular,
    fontSize: TYPOGRAPHY.sizes.xs,
    color: COLORS.textMuted,
    includeFontPadding: false,
  },
  zeroBadge: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: RADII.xs,
    borderWidth: 1,
    borderColor: COLORS.errorBorder,
    backgroundColor: COLORS.errorBg,
  },
  zeroBadgeText: {
    fontFamily: FONT_FAMILIES.mono.bold,
    fontSize: TYPOGRAPHY.sizes.xs,
    textTransform: 'uppercase',
    color: COLORS.errorText,
    includeFontPadding: false,
  },
  manualBadge: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: RADII.xs,
    borderWidth: 1,
    borderColor: COLORS.infoBorder,
    backgroundColor: COLORS.infoBg,
  },
  manualBadgeText: {
    fontFamily: FONT_FAMILIES.mono.bold,
    fontSize: TYPOGRAPHY.sizes.xs,
    color: COLORS.infoText,
    includeFontPadding: false,
  },
  inlineErrorText: {
    fontFamily: FONT_FAMILIES.body.medium,
    fontSize: TYPOGRAPHY.sizes.xs,
    color: COLORS.errorText,
    includeFontPadding: false,
  },
  prefControlRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexShrink: 1,
  },
  prefTriggerBtn: {
    minHeight: 44,
    maxWidth: 196,
    paddingHorizontal: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
    borderRadius: RADII.xs,
    borderWidth: 1,
    borderColor: COLORS.borderStone,
    backgroundColor: COLORS.bgChamber,
  },
  prefTriggerBtnPressed: {
    borderColor: COLORS.player,
    backgroundColor: COLORS.bgElevated,
  },
  prefTriggerText: {
    flexShrink: 1,
    fontFamily: FONT_FAMILIES.mono.regular,
    fontSize: TYPOGRAPHY.sizes.xs,
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  prefTriggerChevron: {
    fontFamily: FONT_FAMILIES.mono.bold,
    fontSize: TYPOGRAPHY.sizes.xs,
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  prefModalList: {
    gap: SPACING[2],
  },
  prefOptionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING[3],
    minHeight: 52,
    paddingVertical: SPACING[2],
    paddingHorizontal: SPACING[3],
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: COLORS.borderStone,
    backgroundColor: COLORS.bgChamber,
  },
  prefOptionRowSelected: {
    borderColor: COLORS.player,
    backgroundColor: 'rgba(245, 158, 11, 0.12)',
  },
  prefOptionRowPressed: {
    borderColor: COLORS.borderActive,
    backgroundColor: COLORS.bgElevatedHover,
  },
  prefOptionCopy: {
    flex: 1,
    minWidth: 0,
    gap: 3,
  },
  prefOptionTitle: {
    fontFamily: FONT_FAMILIES.body.semiBold,
    fontSize: TYPOGRAPHY.sizes.sm,
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  prefOptionTitleSelected: {
    color: COLORS.playerHover,
  },
  prefOptionDesc: {
    fontFamily: FONT_FAMILIES.body.regular,
    fontSize: TYPOGRAPHY.sizes.xs,
    lineHeight: 16,
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  radioOuter: {
    width: 20,
    height: 20,
    borderRadius: RADII.full,
    borderWidth: 2,
    borderColor: COLORS.borderActive,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  radioOuterSelected: {
    borderColor: COLORS.player,
  },
  radioInner: {
    width: 10,
    height: 10,
    borderRadius: RADII.full,
    backgroundColor: COLORS.player,
  },
});
