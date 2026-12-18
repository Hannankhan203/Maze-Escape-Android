import React, { useCallback, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import Button from '../common/Button';
import Modal from '../common/Modal';
import { useKeyboardMetrics } from '../../hooks/useKeyboardMetrics';
import {
  ACCESSIBILITY_DEFAULTS,
  COLORS,
  FONT_FAMILIES,
  FONT_WEIGHTS,
  RADII,
  SPACING,
  TYPOGRAPHY,
} from '../../theme/tokens';
import { PLACEMENT_PREFERENCE_REGISTRY } from '../../game/generation/placementPreferences';
import {
  SANDBOX_CATEGORIES,
  SANDBOX_CATEGORY_IDS,
  SANDBOX_GLOBAL_LIMITS,
  getItemQuantityLimits,
  getSandboxCategorySummary,
  getSupportedPlacementPreferences,
  normalizeSandboxConfig,
  setCategoryAllEnabled,
  setItemPlacementPreference,
  setItemQuantity,
  setSandboxAllowFallback,
  toggleSandboxItem,
  validateSandboxConfig,
} from '../../game/sandbox/sandboxConfig';

const HAZARDS_CATEGORY_META = SANDBOX_CATEGORIES.find(
  (category) => category.id === SANDBOX_CATEGORY_IDS.HAZARDS
);

const HAZARD_ID_SET = new Set(
  (HAZARDS_CATEGORY_META?.items || []).map((item) => item.id)
);

const EMPTY_MAP = Object.freeze({});
const EMPTY_LIST = Object.freeze([]);

function isHazardValidationMessage(message, categoryLabel) {
  if (typeof message !== 'string' || !message) return false;
  const lower = message.toLowerCase();
  if (
    categoryLabel &&
    lower.includes(String(categoryLabel).toLowerCase())
  ) {
    return true;
  }
  if (lower.includes('global limit') || lower.includes('hazards')) {
    return true;
  }
  for (const hazardId of HAZARD_ID_SET) {
    if (lower.includes(hazardId.toLowerCase())) {
      return true;
    }
  }
  return false;
}

function resolvePreferenceMetadata(prefId, supportedPrefs) {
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

function SwitchIndicator({ checked, disabled }) {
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
 * Reusable Sandbox Hazards Configuration section for THE ABYSS (Android).
 *
 * Operates immutably on the normalized Sandbox configuration (`sandboxConfig.js`),
 * exposing per-hazard enable/disable toggles, integer/Auto quantity controls,
 * placement preference selection, strict fallback semantics, manual-placement
 * limitation notes, and validation feedback for all 10 facility hazard types.
 */
export default function SandboxHazardsConfigSection({
  sandboxConfig,
  onChangeConfig,
  disabled = false,
  loading = false,
  mazeDimensions = null,
  hazardPlacementReport = null,
  showFallbackToggle = false,
  compact: compactProp,
  testID = 'sandbox-hazards-config-section',
}) {
  const { stableWidth, stableHeight } = useKeyboardMetrics();
  const isCompact =
    compactProp !== undefined
      ? Boolean(compactProp)
      : stableHeight > 0 && stableHeight < 460;
  const useTwoColumns = !isCompact && stableWidth >= 740;
  const isLocked = Boolean(disabled || loading);

  const normalization = useMemo(
    () => normalizeSandboxConfig(sandboxConfig),
    [sandboxConfig]
  );
  const normalizedConfig = normalization.config;

  const validation = useMemo(
    () => validateSandboxConfig(normalizedConfig),
    [normalizedConfig]
  );

  const hazardItems = useMemo(
    () => HAZARDS_CATEGORY_META?.items || [],
    []
  );
  const categorySummary = useMemo(
    () =>
      getSandboxCategorySummary(
        normalizedConfig,
        SANDBOX_CATEGORY_IDS.HAZARDS
      ),
    [normalizedConfig]
  );
  const categoryCap =
    SANDBOX_GLOBAL_LIMITS.categoryCaps[SANDBOX_CATEGORY_IDS.HAZARDS] ?? 40;

  const hazardsConfigSnapshot = useMemo(
    () =>
      JSON.stringify({
        activePreset: normalizedConfig.activePreset,
        customModified: normalizedConfig.customModified,
        allowPreferenceFallback: normalizedConfig.allowPreferenceFallback,
        hazards: normalizedConfig.categories?.[SANDBOX_CATEGORY_IDS.HAZARDS],
      }),
    [normalizedConfig]
  );

  const [uiState, setUiState] = useState(() => ({
    snapshot: hazardsConfigSnapshot,
    draftQuantities: {},
    quantityErrors: {},
    actionNotices: [],
    activePreferenceItemId: null,
  }));

  const isSameSnapshot = uiState.snapshot === hazardsConfigSnapshot;
  const draftQuantities = isSameSnapshot ? uiState.draftQuantities : EMPTY_MAP;
  const quantityErrors = isSameSnapshot ? uiState.quantityErrors : EMPTY_MAP;
  const actionNotices = isSameSnapshot ? uiState.actionNotices : EMPTY_LIST;
  const activePreferenceItemId = isSameSnapshot
    ? uiState.activePreferenceItemId
    : null;

  const setActivePreferenceItemId = useCallback(
    (itemId) => {
      setUiState((prev) => {
        const base =
          prev.snapshot === hazardsConfigSnapshot
            ? prev
            : {
                snapshot: hazardsConfigSnapshot,
                draftQuantities: {},
                quantityErrors: {},
                actionNotices: [],
                activePreferenceItemId: null,
              };
        return {
          ...base,
          activePreferenceItemId: itemId,
        };
      });
    },
    [hazardsConfigSnapshot]
  );

  const commitConfigResult = useCallback(
    (result, extraNotices = [], clearedItemId = null, clearAllDrafts = false) => {
      const nextConfig = result?.config || normalizedConfig;
      const combinedNotices = Array.from(
        new Set(
          [
            ...(Array.isArray(extraNotices) ? extraNotices : []),
            ...(Array.isArray(result?.notices) ? result.notices : []),
          ].filter(Boolean)
        )
      );
      const nextSnapshot = JSON.stringify({
        activePreset: nextConfig.activePreset,
        customModified: nextConfig.customModified,
        allowPreferenceFallback: nextConfig.allowPreferenceFallback,
        hazards: nextConfig.categories?.[SANDBOX_CATEGORY_IDS.HAZARDS],
      });
      setUiState((prev) => {
        const prevMatches = prev.snapshot === hazardsConfigSnapshot;
        const nextDrafts = clearAllDrafts
          ? {}
          : prevMatches
            ? { ...prev.draftQuantities }
            : {};
        const nextErrors = clearAllDrafts
          ? {}
          : prevMatches
            ? { ...prev.quantityErrors }
            : {};
        if (clearedItemId) {
          delete nextDrafts[clearedItemId];
          delete nextErrors[clearedItemId];
        }
        return {
          snapshot: nextSnapshot,
          draftQuantities: nextDrafts,
          quantityErrors: nextErrors,
          actionNotices: combinedNotices,
          activePreferenceItemId: null,
        };
      });
      if (typeof onChangeConfig === 'function') {
        onChangeConfig(nextConfig, combinedNotices);
      }
    },
    [normalizedConfig, hazardsConfigSnapshot, onChangeConfig]
  );

  const handleToggleAll = useCallback(
    (nextEnabled) => {
      if (isLocked) return;
      const result = setCategoryAllEnabled(
        normalizedConfig,
        SANDBOX_CATEGORY_IDS.HAZARDS,
        Boolean(nextEnabled)
      );
      commitConfigResult(result, [], null, true);
    },
    [isLocked, normalizedConfig, commitConfigResult]
  );

  const handleToggleHazard = useCallback(
    (itemId, nextEnabled) => {
      if (isLocked) return;
      const result = toggleSandboxItem(
        normalizedConfig,
        SANDBOX_CATEGORY_IDS.HAZARDS,
        itemId,
        nextEnabled
      );
      commitConfigResult(result, [], itemId, false);
    },
    [isLocked, normalizedConfig, commitConfigResult]
  );

  const handleToggleAllowFallback = useCallback(
    (nextAllowed) => {
      if (isLocked) return;
      const result = setSandboxAllowFallback(normalizedConfig, nextAllowed);
      commitConfigResult(result);
    },
    [isLocked, normalizedConfig, commitConfigResult]
  );

  const clearItemDraftAndError = useCallback(
    (itemId) => {
      setUiState((prev) => {
        const base =
          prev.snapshot === hazardsConfigSnapshot
            ? prev
            : {
                snapshot: hazardsConfigSnapshot,
                draftQuantities: {},
                quantityErrors: {},
                actionNotices: [],
                activePreferenceItemId: null,
              };
        const nextDrafts = { ...base.draftQuantities };
        const nextErrors = { ...base.quantityErrors };
        delete nextDrafts[itemId];
        delete nextErrors[itemId];
        return {
          ...base,
          draftQuantities: nextDrafts,
          quantityErrors: nextErrors,
        };
      });
    },
    [hazardsConfigSnapshot]
  );

  const commitQuantityValue = useCallback(
    (itemId, candidateQty, limits) => {
      if (isLocked) return;

      if (candidateQty === null) {
        const result = setItemQuantity(
          normalizedConfig,
          SANDBOX_CATEGORY_IDS.HAZARDS,
          itemId,
          null
        );
        commitConfigResult(result, [], itemId, false);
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
        SANDBOX_CATEGORY_IDS.HAZARDS,
        itemId,
        nextQty
      );
      commitConfigResult(result, preClampNotices, itemId, false);
    },
    [isLocked, normalizedConfig, commitConfigResult]
  );

  const handleQuantityStep = useCallback(
    (itemId, currentQty, delta, limits) => {
      if (isLocked) return;
      let nextQty;
      if (currentQty === null || currentQty === undefined) {
        nextQty =
          delta > 0 ? Math.min(limits.max, Math.max(limits.min, 1)) : 0;
      } else {
        nextQty = Math.max(limits.min, Math.min(limits.max, currentQty + delta));
      }
      commitQuantityValue(itemId, nextQty, limits);
    },
    [isLocked, commitQuantityValue]
  );

  const handleQuantityChangeText = useCallback(
    (itemId, rawText, limits) => {
      if (isLocked) return;
      const text = typeof rawText === 'string' ? rawText : '';
      const trimmed = text.trim();

      if (trimmed === '') {
        setUiState((prev) => {
          const base =
            prev.snapshot === hazardsConfigSnapshot
              ? prev
              : {
                  snapshot: hazardsConfigSnapshot,
                  draftQuantities: {},
                  quantityErrors: {},
                  actionNotices: [],
                  activePreferenceItemId: null,
                };
          const nextErrors = { ...base.quantityErrors };
          delete nextErrors[itemId];
          return {
            ...base,
            draftQuantities: { ...base.draftQuantities, [itemId]: text },
            quantityErrors: nextErrors,
          };
        });
        return;
      }

      if (!/^\d+$/.test(trimmed)) {
        const isNegativeAttempt = trimmed.startsWith('-');
        const message = isNegativeAttempt
          ? `Negative quantities are not allowed (minimum ${limits.min}).`
          : `Enter a whole number between ${limits.min} and ${limits.max}.`;
        setUiState((prev) => {
          const base =
            prev.snapshot === hazardsConfigSnapshot
              ? prev
              : {
                  snapshot: hazardsConfigSnapshot,
                  draftQuantities: {},
                  quantityErrors: {},
                  actionNotices: [],
                  activePreferenceItemId: null,
                };
          return {
            ...base,
            draftQuantities: { ...base.draftQuantities, [itemId]: text },
            quantityErrors: { ...base.quantityErrors, [itemId]: message },
          };
        });
        return;
      }

      const parsed = Number.parseInt(trimmed, 10);
      if (!Number.isSafeInteger(parsed)) {
        setUiState((prev) => {
          const base =
            prev.snapshot === hazardsConfigSnapshot
              ? prev
              : {
                  snapshot: hazardsConfigSnapshot,
                  draftQuantities: {},
                  quantityErrors: {},
                  actionNotices: [],
                  activePreferenceItemId: null,
                };
          return {
            ...base,
            draftQuantities: { ...base.draftQuantities, [itemId]: text },
            quantityErrors: {
              ...base.quantityErrors,
              [itemId]: `Enter a whole number between ${limits.min} and ${limits.max}.`,
            },
          };
        });
        return;
      }

      commitQuantityValue(itemId, parsed, limits);
    },
    [isLocked, hazardsConfigSnapshot, commitQuantityValue]
  );

  const handleQuantityBlur = useCallback(
    (itemId) => {
      clearItemDraftAndError(itemId);
    },
    [clearItemDraftAndError]
  );

  const handleSelectPreference = useCallback(
    (itemId, prefId) => {
      if (isLocked) return;
      const result = setItemPlacementPreference(
        normalizedConfig,
        SANDBOX_CATEGORY_IDS.HAZARDS,
        itemId,
        prefId
      );
      commitConfigResult(result);
    },
    [isLocked, normalizedConfig, commitConfigResult]
  );

  const hazardEntries =
    normalizedConfig?.categories?.[SANDBOX_CATEGORY_IDS.HAZARDS]?.items || {};

  const enabledItemsWithQtyZero = hazardItems.filter((item) => {
    const entry = hazardEntries[item.id];
    return entry?.enabled && entry?.quantity === 0;
  });
  const allEnabledHaveZeroQty =
    categorySummary.enabledCount > 0 &&
    enabledItemsWithQtyZero.length === categorySummary.enabledCount;
  const effectiveZeroHazards =
    categorySummary.noneSelected || allEnabledHaveZeroQty;

  const relevantErrors = useMemo(
    () =>
      validation.errors.filter((msg) =>
        isHazardValidationMessage(msg, HAZARDS_CATEGORY_META?.label)
      ),
    [validation.errors]
  );

  const relevantWarnings = useMemo(() => {
    const list = validation.warnings.filter((msg) =>
      isHazardValidationMessage(msg, HAZARDS_CATEGORY_META?.label)
    );
    if (
      hazardPlacementReport &&
      Number.isFinite(hazardPlacementReport.missingTotal) &&
      hazardPlacementReport.missingTotal > 0
    ) {
      list.push(
        `Placement report: ${hazardPlacementReport.placedTotal}/${hazardPlacementReport.requestedTotal} hazards placed (${hazardPlacementReport.missingTotal} omitted due to constraints or strict preferences).`
      );
    }
    return Array.from(new Set(list));
  }, [validation.warnings, hazardPlacementReport]);

  const combinedNotices = useMemo(() => {
    const normHazardNotices = normalization.notices.filter((msg) =>
      isHazardValidationMessage(msg, HAZARDS_CATEGORY_META?.label)
    );
    return Array.from(new Set([...actionNotices, ...normHazardNotices]));
  }, [actionNotices, normalization.notices]);

  const activeModalItem = useMemo(() => {
    if (!activePreferenceItemId) return null;
    return (
      hazardItems.find((item) => item.id === activePreferenceItemId) || null
    );
  }, [activePreferenceItemId, hazardItems]);

  const activeModalSupportedPrefs = useMemo(() => {
    if (!activeModalItem) return [];
    return getSupportedPlacementPreferences(
      SANDBOX_CATEGORY_IDS.HAZARDS,
      activeModalItem.id
    );
  }, [activeModalItem]);

  const activeModalCurrentPref =
    (activeModalItem &&
      hazardEntries[activeModalItem.id]?.placementPreference) ||
    'auto';

  const allowFallback = Boolean(normalizedConfig.allowPreferenceFallback);

  return (
    <View
      style={[styles.container, isCompact && styles.containerCompact]}
      testID={testID}
    >
      {/* Category Header & Bulk Actions */}
      <View
        style={[
          styles.sectionHeader,
          isCompact && styles.sectionHeaderCompact,
        ]}
      >
        <View style={styles.sectionHeaderCopy}>
          <View style={styles.sectionTitleRow}>
            <Text style={styles.sectionTitle} accessibilityRole="header">
              {HAZARDS_CATEGORY_META?.label || 'Hazards'}
            </Text>
            <View style={styles.summaryPill}>
              <Text
                style={styles.summaryPillText}
                testID={`${testID}-enabled-count`}
              >
                {categorySummary.enabledCount}/{categorySummary.totalCount}{' '}
                active
              </Text>
            </View>
            <View style={styles.summaryPill}>
              <Text
                style={styles.summaryPillText}
                testID={`${testID}-explicit-total`}
              >
                Explicit: {categorySummary.explicitSpawnTotal}/{categoryCap} cap
              </Text>
            </View>
            {categorySummary.manualSpawnTotal > 0 ? (
              <View style={[styles.summaryPill, styles.summaryPillCyan]}>
                <Text
                  style={styles.summaryPillTextCyan}
                  testID={`${testID}-manual-total`}
                >
                  Manual: {categorySummary.manualSpawnTotal}
                </Text>
              </View>
            ) : null}
          </View>
          <Text style={styles.sectionDescription}>
            {HAZARDS_CATEGORY_META?.description ||
              'Configure which of the 10 facility hazard types can be included in the test level.'}
          </Text>
          {loading ? (
            <Text style={styles.loadingText}>Syncing hazard configuration…</Text>
          ) : null}
        </View>

        <View style={styles.bulkActions}>
          <Button
            variant="secondary"
            size="sm"
            disabled={isLocked || categorySummary.allSelected}
            onPress={() => handleToggleAll(true)}
            testID={`${testID}-select-all`}
          >
            Select All
          </Button>
          <Button
            variant="secondary"
            size="sm"
            disabled={isLocked || categorySummary.noneSelected}
            onPress={() => handleToggleAll(false)}
            testID={`${testID}-clear-all`}
          >
            Clear All
          </Button>
        </View>
      </View>

      {/* Preference Fallback Policy Banner / Optional Toggle */}
      {showFallbackToggle ? (
        <Pressable
          onPress={() => handleToggleAllowFallback(!allowFallback)}
          disabled={isLocked}
          accessibilityRole="switch"
          accessibilityLabel="Allow Preference Fallback"
          accessibilityState={{ checked: allowFallback, disabled: isLocked }}
          testID={`${testID}-allow-fallback-toggle`}
          style={({ pressed }) => [
            styles.fallbackBannerPressable,
            pressed && !isLocked && styles.fallbackBannerPressed,
            isLocked && styles.cardDisabled,
          ]}
        >
          <View style={styles.fallbackBannerCopy}>
            <Text style={styles.fallbackBannerTitle}>
              Allow Preference Fallback
            </Text>
            <Text style={styles.fallbackBannerText}>
              {allowFallback
                ? 'Fallback enabled: if preferred cells are unavailable, remaining valid maze cells are used.'
                : 'Strict mode (default): preferences act as strict filters and omit spawns if matching cells are unavailable.'}
            </Text>
          </View>
          <SwitchIndicator checked={allowFallback} disabled={isLocked} />
        </Pressable>
      ) : (
        <View
          style={styles.policyNoteBar}
          testID={`${testID}-fallback-policy-note`}
        >
          <Text style={styles.policyNoteText}>
            {allowFallback
              ? 'Placement preferences rank candidate cells and allow fallback to other valid mounting locations if preferred cells are full.'
              : 'Placement preferences act as strict cell rankings/filters (Allow Preference Fallback is off): unmet preferences may omit hazard spawns rather than placing outside matching cells.'}
          </Text>
        </View>
      )}

      {/* Manual Coordinate Editor Limitation & Schema Compatibility Note */}
      <View
        style={styles.policyNoteBar}
        testID={`${testID}-manual-limitation-note`}
      >
        <Text style={styles.policyNoteText}>
          Schema v1 manual coordinates (such as the Manual Placement Test
          preset) are validated and spawned automatically during generation.
          Interactive grid coordinate picking is not available in the Android
          touch UI.
        </Text>
      </View>

      {/* Zero-Hazards Confirmation Banner */}
      {effectiveZeroHazards ? (
        <View
          style={[styles.callout, styles.calloutInfo]}
          testID={`${testID}-zero-hazards-banner`}
        >
          <Text style={styles.calloutTitle}>Zero Hazards Configured</Text>
          <Text style={styles.calloutInfoText}>
            {categorySummary.noneSelected
              ? 'All hazard types are disabled. Sandbox will spawn 0 active hazards without automatic fallback.'
              : 'All enabled hazard types have explicit quantity 0. Sandbox will spawn 0 active hazards.'}
          </Text>
        </View>
      ) : null}

      {/* Group Header */}
      <View style={styles.groupHeader}>
        <Text style={styles.groupTitle}>Facility Hazards</Text>
        <Text style={styles.groupCount}>
          {categorySummary.enabledCount}/{hazardItems.length} enabled
        </Text>
      </View>

      {/* Hazard Cards */}
      <View style={[styles.cardsGrid, useTwoColumns && styles.cardsGridTwoCol]}>
        {hazardItems.map((item) => {
          const entry = hazardEntries[item.id] || {
            enabled: true,
            quantity: null,
            placementMode: 'auto',
            placementPreference: 'auto',
            manualPlacements: [],
            customConfig: null,
          };
          const enabled = Boolean(entry.enabled);
          const limits = getItemQuantityLimits(
            SANDBOX_CATEGORY_IDS.HAZARDS,
            item.id,
            mazeDimensions
          );
          const supportedPrefs = getSupportedPlacementPreferences(
            SANDBOX_CATEGORY_IDS.HAZARDS,
            item.id
          );
          const prefMeta = resolvePreferenceMetadata(
            entry.placementPreference,
            supportedPrefs
          );
          const hasExplicitQty =
            entry.quantity !== null && entry.quantity !== undefined;
          const isZeroQty = hasExplicitQty && entry.quantity === 0;
          const manualCount = Array.isArray(entry.manualPlacements)
            ? entry.manualPlacements.length
            : 0;
          const draftText = draftQuantities[item.id];
          const inputValue =
            draftText !== undefined
              ? draftText
              : hasExplicitQty
                ? String(entry.quantity)
                : '';
          const itemQtyError = quantityErrors[item.id] || '';
          const reportPrefStat =
            hazardPlacementReport?.preferencesByType?.[item.id] || null;
          const reportMissingCount =
            hazardPlacementReport?.missingByType?.[item.id] || 0;

          const preservedSummaryParts = [
            hasExplicitQty ? `Qty ${entry.quantity}` : 'Qty Auto',
            prefMeta.label,
            manualCount > 0 ? `Manual ${manualCount}` : null,
          ].filter(Boolean);

          return (
            <View
              key={item.id}
              style={[
                styles.card,
                useTwoColumns && styles.cardTwoCol,
                isCompact && styles.cardCompact,
                !enabled && styles.cardDisabledState,
              ]}
              testID={`${testID}-card-${item.id}`}
            >
              {/* Card Header: Toggle + Hazard Label + Status */}
              <Pressable
                onPress={() => handleToggleHazard(item.id, !enabled)}
                disabled={isLocked}
                accessibilityRole="switch"
                accessibilityLabel={`Enable ${item.label}`}
                accessibilityHint={item.description}
                accessibilityState={{ checked: enabled, disabled: isLocked }}
                testID={`${testID}-toggle-${item.id}`}
                style={({ pressed }) => [
                  styles.cardHeaderPressable,
                  pressed && !isLocked && styles.cardHeaderPressed,
                ]}
              >
                <View style={styles.cardTitleBlock}>
                  <View style={styles.cardTitleRow}>
                    <Text style={styles.cardTitle}>{item.label}</Text>
                    {!enabled ? (
                      <View style={styles.statusTagMuted}>
                        <Text style={styles.statusTagMutedText}>Disabled</Text>
                      </View>
                    ) : isZeroQty ? (
                      <View
                        style={styles.statusTagZero}
                        testID={`${testID}-qty-zero-${item.id}`}
                      >
                        <Text style={styles.statusTagZeroText}>
                          Disabled (0)
                        </Text>
                      </View>
                    ) : !hasExplicitQty ? (
                      <View
                        style={styles.statusTagAuto}
                        testID={`${testID}-qty-auto-badge-${item.id}`}
                      >
                        <Text style={styles.statusTagAutoText}>Auto</Text>
                      </View>
                    ) : (
                      <View style={styles.statusTagExplicit}>
                        <Text style={styles.statusTagExplicitText}>
                          Qty {entry.quantity}
                        </Text>
                      </View>
                    )}
                    {manualCount > 0 ? (
                      <View
                        style={styles.statusTagCyan}
                        testID={`${testID}-manual-badge-${item.id}`}
                      >
                        <Text style={styles.statusTagCyanText}>
                          Manual: {manualCount}
                        </Text>
                      </View>
                    ) : null}
                  </View>
                  <Text style={styles.cardStatsText}>{item.description}</Text>
                </View>

                <SwitchIndicator checked={enabled} disabled={isLocked} />
              </Pressable>

              {enabled ? (
                <View
                  style={styles.controlsBody}
                  testID={`${testID}-controls-${item.id}`}
                >
                  {/* Quantity Controls */}
                  <View style={styles.controlBlock}>
                    <View style={styles.controlLabelRow}>
                      <Text style={styles.controlLabel}>Spawn Quantity</Text>
                      <Text style={styles.limitHint}>
                        Range {limits.min}–{limits.max} (Auto = procedural)
                      </Text>
                    </View>

                    <View style={styles.stepperRow}>
                      <Pressable
                        onPress={() =>
                          handleQuantityStep(
                            item.id,
                            entry.quantity,
                            -1,
                            limits
                          )
                        }
                        disabled={
                          isLocked ||
                          (hasExplicitQty && entry.quantity <= limits.min)
                        }
                        hitSlop={4}
                        accessibilityRole="button"
                        accessibilityLabel={`Decrease ${item.label} quantity`}
                        testID={`${testID}-qty-dec-${item.id}`}
                        style={({ pressed }) => [
                          styles.stepButton,
                          pressed && !isLocked && styles.stepButtonPressed,
                          (isLocked ||
                            (hasExplicitQty && entry.quantity <= limits.min)) &&
                            styles.stepButtonDisabled,
                        ]}
                      >
                        <Text style={styles.stepButtonText}>−</Text>
                      </Pressable>

                      <TextInput
                        value={inputValue}
                        onChangeText={(text) =>
                          handleQuantityChangeText(item.id, text, limits)
                        }
                        onBlur={() => handleQuantityBlur(item.id)}
                        editable={!isLocked}
                        keyboardType="number-pad"
                        returnKeyType="done"
                        maxLength={4}
                        placeholder="Auto"
                        placeholderTextColor={COLORS.textPlaceholder}
                        accessibilityLabel={`${item.label} quantity`}
                        accessibilityHint={`Enter 0 to ${limits.max}, or use Auto`}
                        testID={`${testID}-qty-input-${item.id}`}
                        style={[
                          styles.qtyInput,
                          Boolean(itemQtyError) && styles.qtyInputError,
                          isZeroQty && styles.qtyInputZero,
                        ]}
                      />

                      <Pressable
                        onPress={() =>
                          handleQuantityStep(
                            item.id,
                            entry.quantity,
                            1,
                            limits
                          )
                        }
                        disabled={
                          isLocked ||
                          (hasExplicitQty && entry.quantity >= limits.max)
                        }
                        hitSlop={4}
                        accessibilityRole="button"
                        accessibilityLabel={`Increase ${item.label} quantity`}
                        testID={`${testID}-qty-inc-${item.id}`}
                        style={({ pressed }) => [
                          styles.stepButton,
                          pressed && !isLocked && styles.stepButtonPressed,
                          (isLocked ||
                            (hasExplicitQty && entry.quantity >= limits.max)) &&
                            styles.stepButtonDisabled,
                        ]}
                      >
                        <Text style={styles.stepButtonText}>+</Text>
                      </Pressable>

                      <Pressable
                        onPress={() =>
                          commitQuantityValue(item.id, null, limits)
                        }
                        disabled={isLocked || !hasExplicitQty}
                        accessibilityRole="button"
                        accessibilityLabel={
                          hasExplicitQty
                            ? `Reset ${item.label} quantity to Auto`
                            : `${item.label} quantity is Auto`
                        }
                        accessibilityState={{
                          selected: !hasExplicitQty,
                          disabled: isLocked || !hasExplicitQty,
                        }}
                        testID={`${testID}-qty-auto-${item.id}`}
                        style={({ pressed }) => [
                          styles.autoButton,
                          !hasExplicitQty
                            ? styles.autoButtonActive
                            : styles.autoButtonReset,
                          pressed &&
                            !isLocked &&
                            hasExplicitQty &&
                            styles.autoButtonPressed,
                          isLocked && styles.stepButtonDisabled,
                        ]}
                      >
                        <Text
                          style={[
                            styles.autoButtonText,
                            !hasExplicitQty && styles.autoButtonTextActive,
                          ]}
                        >
                          {hasExplicitQty ? 'Set Auto' : 'Auto'}
                        </Text>
                      </Pressable>
                    </View>

                    {itemQtyError ? (
                      <Text
                        style={styles.inlineErrorText}
                        testID={`${testID}-qty-error-${item.id}`}
                      >
                        {itemQtyError}
                      </Text>
                    ) : null}
                  </View>

                  {/* Placement Preference Selector */}
                  <View style={styles.controlBlock}>
                    <View style={styles.controlLabelRow}>
                      <Text style={styles.controlLabel}>
                        Placement Preference
                      </Text>
                      <Text style={styles.limitHint}>
                        {prefMeta.id === 'auto'
                          ? 'Default ranking'
                          : allowFallback
                            ? 'Fallback enabled'
                            : 'Strict filter'}
                      </Text>
                    </View>

                    <Pressable
                      onPress={() => setActivePreferenceItemId(item.id)}
                      disabled={isLocked}
                      accessibilityRole="button"
                      accessibilityLabel={`${item.label} placement preference: ${prefMeta.label}`}
                      accessibilityHint="Opens placement preference options"
                      testID={`${testID}-pref-btn-${item.id}`}
                      style={({ pressed }) => [
                        styles.prefSelectorButton,
                        pressed && !isLocked && styles.prefSelectorPressed,
                      ]}
                    >
                      <View style={styles.prefSelectorCopy}>
                        <Text
                          style={styles.prefSelectorValue}
                          numberOfLines={1}
                        >
                          {prefMeta.label}
                        </Text>
                        <Text
                          style={styles.prefSelectorDesc}
                          numberOfLines={2}
                        >
                          {prefMeta.description}
                        </Text>
                      </View>
                      <Text style={styles.prefSelectorChevron}>Change ▾</Text>
                    </Pressable>
                  </View>

                  {/* Optional Runtime Placement Report Diagnostics */}
                  {reportMissingCount > 0 ||
                  reportPrefStat?.fallbackUsed ||
                  (reportPrefStat?.failedCount || 0) > 0 ? (
                    <View
                      style={styles.itemReportNotice}
                      testID={`${testID}-report-${item.id}`}
                    >
                      <Text style={styles.itemReportNoticeText}>
                        {reportMissingCount > 0
                          ? `${reportMissingCount} ${item.label} spawn(s) could not be placed under current maze/strict preference constraints.`
                          : reportPrefStat?.fallbackUsed
                            ? `${item.label} used fallback cells because "${prefMeta.label}" had no free matching cells.`
                            : `${item.label} had ${reportPrefStat.failedCount} placement shortfall(s).`}
                      </Text>
                    </View>
                  ) : null}
                </View>
              ) : (
                <View
                  style={styles.disabledPreservedBar}
                  testID={`${testID}-preserved-${item.id}`}
                >
                  <Text style={styles.disabledPreservedText}>
                    Disabled — saved settings preserved (
                    {preservedSummaryParts.join(' · ')})
                  </Text>
                </View>
              )}
            </View>
          );
        })}
      </View>

      {/* Action Notices, Warnings & Errors */}
      {combinedNotices.length > 0 ? (
        <View
          style={[styles.callout, styles.calloutInfo]}
          testID={`${testID}-notices`}
        >
          {combinedNotices.map((msg, idx) => (
            <Text key={`notice-${idx}`} style={styles.calloutInfoText}>
              {msg}
            </Text>
          ))}
        </View>
      ) : null}

      {relevantWarnings.length > 0 ? (
        <View
          style={[styles.callout, styles.calloutWarning]}
          testID={`${testID}-warnings`}
        >
          {relevantWarnings.map((msg, idx) => (
            <Text key={`warn-${idx}`} style={styles.calloutWarningText}>
              {msg}
            </Text>
          ))}
        </View>
      ) : null}

      {relevantErrors.length > 0 ? (
        <View
          style={[styles.callout, styles.calloutError]}
          testID={`${testID}-errors`}
        >
          {relevantErrors.map((msg, idx) => (
            <Text key={`err-${idx}`} style={styles.calloutErrorText}>
              {msg}
            </Text>
          ))}
        </View>
      ) : null}

      {/* Placement Preference Selection Modal */}
      <Modal
        visible={Boolean(activeModalItem)}
        onClose={() => setActivePreferenceItemId(null)}
        title={
          activeModalItem
            ? `${activeModalItem.label} Placement`
            : 'Placement Preference'
        }
        subtitle={
          allowFallback
            ? 'Preferences rank candidate cells; fallback to other valid cells is allowed if needed.'
            : 'Preferences rank and strictly filter candidate cells (fallback is disabled).'
        }
        size="md"
        testID={`${testID}-pref-modal`}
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
                testID={`${testID}-pref-option-${pref.id}`}
                style={({ pressed }) => [
                  styles.prefOptionRow,
                  selected && styles.prefOptionRowSelected,
                  pressed && !selected && styles.prefOptionRowPressed,
                ]}
              >
                <View style={styles.prefOptionCopy}>
                  <View style={styles.prefOptionTitleRow}>
                    <Text
                      style={[
                        styles.prefOptionTitle,
                        selected && styles.prefOptionTitleSelected,
                      ]}
                    >
                      {meta.label}
                    </Text>
                    <Text style={styles.prefOptionId}>{meta.id}</Text>
                  </View>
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
    gap: SPACING[3],
  },
  containerCompact: {
    gap: SPACING[2],
  },
  sectionHeader: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: SPACING[3],
    padding: SPACING[3],
    backgroundColor: COLORS.bgRecessed,
    borderWidth: 1,
    borderColor: COLORS.borderStone,
    borderRadius: RADII.md,
  },
  sectionHeaderCompact: {
    padding: SPACING[2],
    gap: SPACING[2],
  },
  sectionHeaderCopy: {
    flex: 1,
    minWidth: 220,
    gap: 6,
  },
  sectionTitleRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: SPACING[2],
  },
  sectionTitle: {
    fontFamily: FONT_FAMILIES.display.bold,
    fontWeight: FONT_WEIGHTS.bold,
    fontSize: TYPOGRAPHY.sizes.lg,
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  sectionDescription: {
    fontFamily: FONT_FAMILIES.body.regular,
    fontSize: 13,
    lineHeight: 18,
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  loadingText: {
    fontFamily: FONT_FAMILIES.mono.regular,
    fontSize: 11.5,
    color: COLORS.cyan,
    includeFontPadding: false,
  },
  summaryPill: {
    paddingVertical: 3,
    paddingHorizontal: 8,
    borderRadius: RADII.xs,
    backgroundColor: COLORS.bgChamber,
    borderWidth: 1,
    borderColor: COLORS.borderStone,
  },
  summaryPillCyan: {
    backgroundColor: COLORS.infoBg,
    borderColor: COLORS.infoBorder,
  },
  summaryPillText: {
    fontFamily: FONT_FAMILIES.mono.semiBold,
    fontSize: 11,
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  summaryPillTextCyan: {
    fontFamily: FONT_FAMILIES.mono.semiBold,
    fontSize: 11,
    color: COLORS.infoText,
    includeFontPadding: false,
  },
  bulkActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: SPACING[2],
  },
  policyNoteBar: {
    paddingVertical: SPACING[2],
    paddingHorizontal: SPACING[3],
    borderRadius: RADII.sm,
    backgroundColor: COLORS.bgRecessed,
    borderWidth: 1,
    borderColor: COLORS.borderStone,
  },
  policyNoteText: {
    fontFamily: FONT_FAMILIES.body.regular,
    fontSize: 12,
    lineHeight: 17,
    color: COLORS.textMuted,
    includeFontPadding: false,
  },
  fallbackBannerPressable: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING[3],
    padding: SPACING[3],
    borderRadius: RADII.sm,
    backgroundColor: COLORS.bgChamber,
    borderWidth: 1,
    borderColor: COLORS.borderStone,
  },
  fallbackBannerPressed: {
    borderColor: COLORS.borderActive,
    backgroundColor: COLORS.bgElevatedHover,
  },
  fallbackBannerCopy: {
    flex: 1,
    minWidth: 0,
    gap: 3,
  },
  fallbackBannerTitle: {
    fontFamily: FONT_FAMILIES.body.semiBold,
    fontWeight: FONT_WEIGHTS.semiBold,
    fontSize: TYPOGRAPHY.sizes.sm,
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  fallbackBannerText: {
    fontFamily: FONT_FAMILIES.body.regular,
    fontSize: 12,
    lineHeight: 17,
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  groupHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 2,
  },
  groupTitle: {
    fontFamily: FONT_FAMILIES.mono.bold,
    fontWeight: FONT_WEIGHTS.bold,
    fontSize: TYPOGRAPHY.sizes.xs,
    letterSpacing: 0.8,
    textTransform: 'uppercase',
    color: COLORS.playerHover,
    includeFontPadding: false,
  },
  groupCount: {
    fontFamily: FONT_FAMILIES.mono.semiBold,
    fontSize: 11.5,
    color: COLORS.textMuted,
    includeFontPadding: false,
  },
  cardsGrid: {
    gap: SPACING[3],
  },
  cardsGridTwoCol: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'stretch',
  },
  card: {
    width: '100%',
    backgroundColor: COLORS.bgChamber,
    borderWidth: 1,
    borderColor: COLORS.borderStone,
    borderRadius: RADII.md,
    padding: SPACING[3],
    gap: SPACING[3],
  },
  cardTwoCol: {
    flexBasis: '48.5%',
    flexGrow: 1,
    minWidth: 290,
  },
  cardCompact: {
    padding: SPACING[2],
    gap: SPACING[2],
  },
  cardDisabled: {
    opacity: 0.55,
  },
  cardDisabledState: {
    backgroundColor: COLORS.bgRecessed,
    borderColor: COLORS.borderStone,
    opacity: 0.78,
  },
  cardHeaderPressable: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING[3],
    minHeight: ACCESSIBILITY_DEFAULTS.minTouchTarget,
  },
  cardHeaderPressed: {
    opacity: 0.86,
  },
  cardTitleBlock: {
    flex: 1,
    minWidth: 0,
    gap: 4,
  },
  cardTitleRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: SPACING[2],
  },
  cardTitle: {
    fontFamily: FONT_FAMILIES.display.semiBold,
    fontWeight: FONT_WEIGHTS.semiBold,
    fontSize: TYPOGRAPHY.sizes.base,
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  cardStatsText: {
    fontFamily: FONT_FAMILIES.mono.regular,
    fontSize: 11.5,
    lineHeight: 16,
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  statusTagMuted: {
    paddingVertical: 2,
    paddingHorizontal: 6,
    borderRadius: RADII.xs,
    backgroundColor: COLORS.bgChamber,
    borderWidth: 1,
    borderColor: COLORS.borderStone,
  },
  statusTagMutedText: {
    fontFamily: FONT_FAMILIES.mono.semiBold,
    fontSize: 10,
    textTransform: 'uppercase',
    color: COLORS.textMuted,
    includeFontPadding: false,
  },
  statusTagZero: {
    paddingVertical: 2,
    paddingHorizontal: 6,
    borderRadius: RADII.xs,
    backgroundColor: COLORS.warningBg,
    borderWidth: 1,
    borderColor: COLORS.warningBorder,
  },
  statusTagZeroText: {
    fontFamily: FONT_FAMILIES.mono.semiBold,
    fontSize: 10,
    textTransform: 'uppercase',
    color: COLORS.warningText,
    includeFontPadding: false,
  },
  statusTagAuto: {
    paddingVertical: 2,
    paddingHorizontal: 6,
    borderRadius: RADII.xs,
    backgroundColor: COLORS.infoBg,
    borderWidth: 1,
    borderColor: COLORS.infoBorder,
  },
  statusTagAutoText: {
    fontFamily: FONT_FAMILIES.mono.semiBold,
    fontSize: 10,
    textTransform: 'uppercase',
    color: COLORS.infoText,
    includeFontPadding: false,
  },
  statusTagExplicit: {
    paddingVertical: 2,
    paddingHorizontal: 6,
    borderRadius: RADII.xs,
    backgroundColor: 'rgba(245, 158, 11, 0.14)',
    borderWidth: 1,
    borderColor: COLORS.playerBorder,
  },
  statusTagExplicitText: {
    fontFamily: FONT_FAMILIES.mono.semiBold,
    fontSize: 10,
    textTransform: 'uppercase',
    color: COLORS.playerHover,
    includeFontPadding: false,
  },
  statusTagCyan: {
    paddingVertical: 2,
    paddingHorizontal: 6,
    borderRadius: RADII.xs,
    backgroundColor: COLORS.infoBg,
    borderWidth: 1,
    borderColor: COLORS.infoBorder,
  },
  statusTagCyanText: {
    fontFamily: FONT_FAMILIES.mono.semiBold,
    fontSize: 10,
    textTransform: 'uppercase',
    color: COLORS.cyan,
    includeFontPadding: false,
  },
  switchTrack: {
    flexShrink: 0,
    width: 74,
    height: 36,
    borderRadius: RADII.sm,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 5,
    justifyContent: 'space-between',
  },
  switchTrackOn: {
    backgroundColor: 'rgba(245, 158, 11, 0.16)',
    borderColor: COLORS.player,
  },
  switchTrackOff: {
    backgroundColor: COLORS.bgRecessed,
    borderColor: COLORS.borderStone,
  },
  switchTrackDisabled: {
    opacity: 0.55,
  },
  switchThumb: {
    width: 20,
    height: 24,
    borderRadius: 4,
  },
  switchThumbOn: {
    backgroundColor: COLORS.player,
  },
  switchThumbOff: {
    backgroundColor: COLORS.textMuted,
  },
  switchStateText: {
    fontFamily: FONT_FAMILIES.mono.bold,
    fontSize: 11,
    letterSpacing: 0.6,
    includeFontPadding: false,
  },
  switchStateTextOn: {
    color: COLORS.player,
  },
  switchStateTextOff: {
    color: COLORS.textMuted,
  },
  controlsBody: {
    gap: SPACING[3],
    paddingTop: SPACING[2],
    borderTopWidth: 1,
    borderTopColor: COLORS.borderStone,
  },
  controlBlock: {
    gap: 6,
  },
  controlLabelRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING[2],
  },
  controlLabel: {
    fontFamily: FONT_FAMILIES.body.semiBold,
    fontWeight: FONT_WEIGHTS.semiBold,
    fontSize: 13,
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  limitHint: {
    fontFamily: FONT_FAMILIES.mono.regular,
    fontSize: 11,
    color: COLORS.textMuted,
    includeFontPadding: false,
  },
  stepperRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING[2],
  },
  stepButton: {
    width: ACCESSIBILITY_DEFAULTS.minTouchTarget,
    height: ACCESSIBILITY_DEFAULTS.minTouchTarget,
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: COLORS.borderStone,
    backgroundColor: COLORS.bgElevated,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepButtonPressed: {
    borderColor: COLORS.player,
    backgroundColor: COLORS.bgElevatedHover,
  },
  stepButtonDisabled: {
    opacity: 0.4,
  },
  stepButtonText: {
    fontFamily: FONT_FAMILIES.mono.bold,
    fontSize: 18,
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  qtyInput: {
    flex: 1,
    minWidth: 64,
    height: ACCESSIBILITY_DEFAULTS.minTouchTarget,
    paddingHorizontal: SPACING[2],
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: COLORS.borderStone,
    backgroundColor: COLORS.bgRecessed,
    fontFamily: FONT_FAMILIES.mono.bold,
    fontSize: 15,
    color: COLORS.textPrimary,
    textAlign: 'center',
    includeFontPadding: false,
  },
  qtyInputError: {
    borderColor: COLORS.danger,
  },
  qtyInputZero: {
    borderColor: COLORS.warningBorder,
    color: COLORS.warningText,
  },
  autoButton: {
    minWidth: 74,
    height: ACCESSIBILITY_DEFAULTS.minTouchTarget,
    paddingHorizontal: SPACING[2],
    borderRadius: RADII.sm,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  autoButtonActive: {
    backgroundColor: COLORS.infoBg,
    borderColor: COLORS.infoBorder,
  },
  autoButtonReset: {
    backgroundColor: COLORS.bgElevated,
    borderColor: COLORS.borderStone,
  },
  autoButtonPressed: {
    borderColor: COLORS.player,
    backgroundColor: COLORS.bgElevatedHover,
  },
  autoButtonText: {
    fontFamily: FONT_FAMILIES.mono.semiBold,
    fontSize: 11.5,
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  autoButtonTextActive: {
    color: COLORS.infoText,
  },
  inlineErrorText: {
    fontFamily: FONT_FAMILIES.body.regular,
    fontSize: 12,
    lineHeight: 16,
    color: COLORS.errorText,
    includeFontPadding: false,
  },
  prefSelectorButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING[2],
    minHeight: ACCESSIBILITY_DEFAULTS.minTouchTarget,
    paddingVertical: SPACING[2],
    paddingHorizontal: SPACING[3],
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: COLORS.borderStone,
    backgroundColor: COLORS.bgRecessed,
  },
  prefSelectorPressed: {
    borderColor: COLORS.borderActive,
    backgroundColor: COLORS.bgElevatedHover,
  },
  prefSelectorCopy: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  prefSelectorValue: {
    fontFamily: FONT_FAMILIES.body.semiBold,
    fontSize: TYPOGRAPHY.sizes.sm,
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  prefSelectorDesc: {
    fontFamily: FONT_FAMILIES.body.regular,
    fontSize: 11.5,
    lineHeight: 15.5,
    color: COLORS.textMuted,
    includeFontPadding: false,
  },
  prefSelectorChevron: {
    fontFamily: FONT_FAMILIES.mono.semiBold,
    fontSize: 11.5,
    color: COLORS.playerHover,
    includeFontPadding: false,
  },
  disabledPreservedBar: {
    paddingVertical: 6,
    paddingHorizontal: SPACING[2],
    borderRadius: RADII.xs,
    backgroundColor: COLORS.bgChamber,
    borderWidth: 1,
    borderColor: COLORS.borderStone,
  },
  disabledPreservedText: {
    fontFamily: FONT_FAMILIES.mono.regular,
    fontSize: 11,
    lineHeight: 15,
    color: COLORS.textMuted,
    includeFontPadding: false,
  },
  itemReportNotice: {
    paddingVertical: 6,
    paddingHorizontal: SPACING[2],
    borderRadius: RADII.xs,
    backgroundColor: COLORS.warningBg,
    borderWidth: 1,
    borderColor: COLORS.warningBorder,
  },
  itemReportNoticeText: {
    fontFamily: FONT_FAMILIES.body.regular,
    fontSize: 11.5,
    lineHeight: 16,
    color: COLORS.warningText,
    includeFontPadding: false,
  },
  callout: {
    padding: SPACING[3],
    borderRadius: RADII.sm,
    borderWidth: 1,
    gap: 4,
  },
  calloutInfo: {
    backgroundColor: COLORS.infoBg,
    borderColor: COLORS.infoBorder,
  },
  calloutWarning: {
    backgroundColor: COLORS.warningBg,
    borderColor: COLORS.warningBorder,
  },
  calloutError: {
    backgroundColor: COLORS.errorBg,
    borderColor: COLORS.errorBorder,
  },
  calloutTitle: {
    fontFamily: FONT_FAMILIES.mono.bold,
    fontSize: 11.5,
    letterSpacing: 0.5,
    textTransform: 'uppercase',
    color: COLORS.infoText,
    includeFontPadding: false,
  },
  calloutInfoText: {
    fontFamily: FONT_FAMILIES.body.regular,
    fontSize: 12.5,
    lineHeight: 18,
    color: COLORS.infoText,
    includeFontPadding: false,
  },
  calloutWarningText: {
    fontFamily: FONT_FAMILIES.body.regular,
    fontSize: 12.5,
    lineHeight: 18,
    color: COLORS.warningText,
    includeFontPadding: false,
  },
  calloutErrorText: {
    fontFamily: FONT_FAMILIES.body.regular,
    fontSize: 12.5,
    lineHeight: 18,
    color: COLORS.errorText,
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
    minHeight: ACCESSIBILITY_DEFAULTS.minTouchTarget,
    padding: SPACING[3],
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: COLORS.borderStone,
    backgroundColor: COLORS.bgChamber,
  },
  prefOptionRowSelected: {
    backgroundColor: 'rgba(245, 158, 11, 0.14)',
    borderColor: COLORS.player,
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
  prefOptionTitleRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: SPACING[2],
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
  prefOptionId: {
    fontFamily: FONT_FAMILIES.mono.regular,
    fontSize: 10.5,
    color: COLORS.textMuted,
    includeFontPadding: false,
  },
  prefOptionDesc: {
    fontFamily: FONT_FAMILIES.body.regular,
    fontSize: 12,
    lineHeight: 16.5,
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  radioOuter: {
    flexShrink: 0,
    width: 20,
    height: 20,
    borderRadius: RADII.full,
    borderWidth: 2,
    borderColor: COLORS.borderActive,
    alignItems: 'center',
    justifyContent: 'center',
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
