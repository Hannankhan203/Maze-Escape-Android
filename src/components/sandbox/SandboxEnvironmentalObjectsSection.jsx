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
import { KEYCARD_COLLECTIBLE_TYPE } from '../../game/mechanics/collectiblesConfig';
import {
  ENVIRONMENTAL_OBJECT_TYPES,
  QUANTITY_INELIGIBLE_ENVIRONMENTAL_TYPES,
  SANDBOX_CATEGORIES,
  SANDBOX_CATEGORY_IDS,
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
  setSandboxAllowFallback,
  toggleSandboxItem,
  validateSandboxConfig,
} from '../../game/sandbox/sandboxConfig';

const ENV_CATEGORY_META = SANDBOX_CATEGORIES.find(
  (category) => category.id === SANDBOX_CATEGORY_IDS.ENVIRONMENTAL_OBJECTS
);

const ENV_ITEMS = Object.freeze(ENV_CATEGORY_META?.items || []);

const ENV_ID_SET = new Set(ENV_ITEMS.map((item) => item.id));

const EMPTY_MAP = Object.freeze({});
const EMPTY_LIST = Object.freeze([]);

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

function isEnvironmentValidationMessage(message, categoryLabel) {
  if (typeof message !== 'string' || !message) return false;
  const lower = message.toLowerCase();
  if (
    categoryLabel &&
    lower.includes(String(categoryLabel).toLowerCase())
  ) {
    return true;
  }
  if (
    lower.includes('global limit') ||
    lower.includes('environment') ||
    lower.includes('exit gate') ||
    lower.includes('extraction elevator') ||
    lower.includes('keycard')
  ) {
    return true;
  }
  for (const itemId of ENV_ID_SET) {
    if (lower.includes(itemId.toLowerCase())) {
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
 * Reusable Sandbox Environmental Objects & Interactive Elements section for
 * THE ABYSS (Android).
 *
 * Covers all 22 canonical entries across:
 *  - Interactive Elements (Broken Start Elevator, Extraction Elevator, Keycard
 *    Exit Gate Lock, Safe Hazard Decoys)
 *  - Environmental Props (12 prop types with quantities 0..25 & preferences)
 *  - Facility Architecture (6 structural/lighting layers)
 *
 * Respects `isItemQuantityEligible()` (`Fixed System` items hide fake
 * quantity/preference controls) and enforces Keycard Exit Gate Lock <->
 * Resonance Keycard / Extraction Elevator dependency normalization.
 */
export default function SandboxEnvironmentalObjectsSection({
  sandboxConfig,
  onChangeConfig,
  disabled = false,
  loading = false,
  mazeDimensions = null,
  showFallbackToggle = false,
  compact: compactProp,
  testID = 'sandbox-environmental-config-section',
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

  const itemGroups = useMemo(() => groupItemsBySubGroup(ENV_ITEMS), []);
  const categorySummary = useMemo(
    () =>
      getSandboxCategorySummary(
        normalizedConfig,
        SANDBOX_CATEGORY_IDS.ENVIRONMENTAL_OBJECTS
      ),
    [normalizedConfig]
  );
  const categoryCap =
    SANDBOX_GLOBAL_LIMITS.categoryCaps[
      SANDBOX_CATEGORY_IDS.ENVIRONMENTAL_OBJECTS
    ] ?? 120;

  const envSnapshot = useMemo(
    () =>
      JSON.stringify({
        activePreset: normalizedConfig.activePreset,
        customModified: normalizedConfig.customModified,
        allowPreferenceFallback: normalizedConfig.allowPreferenceFallback,
        environmentalObjects:
          normalizedConfig.categories?.[
            SANDBOX_CATEGORY_IDS.ENVIRONMENTAL_OBJECTS
          ],
        keycardEntry:
          normalizedConfig.categories?.[SANDBOX_CATEGORY_IDS.COLLECTIBLES]
            ?.items?.[KEYCARD_COLLECTIBLE_TYPE],
      }),
    [normalizedConfig]
  );

  const [uiState, setUiState] = useState(() => ({
    snapshot: envSnapshot,
    draftQuantities: {},
    quantityErrors: {},
    actionNotices: [],
    activePreferenceItemId: null,
  }));

  const isSameSnapshot = uiState.snapshot === envSnapshot;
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
          prev.snapshot === envSnapshot
            ? prev
            : {
                snapshot: envSnapshot,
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
    [envSnapshot]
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
        environmentalObjects:
          nextConfig.categories?.[SANDBOX_CATEGORY_IDS.ENVIRONMENTAL_OBJECTS],
        keycardEntry:
          nextConfig.categories?.[SANDBOX_CATEGORY_IDS.COLLECTIBLES]?.items?.[
            KEYCARD_COLLECTIBLE_TYPE
          ],
      });
      setUiState((prev) => {
        const prevMatches = prev.snapshot === envSnapshot;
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
    [normalizedConfig, envSnapshot, onChangeConfig]
  );

  const handleToggleAll = useCallback(
    (nextEnabled) => {
      if (isLocked) return;
      const result = setCategoryAllEnabled(
        normalizedConfig,
        SANDBOX_CATEGORY_IDS.ENVIRONMENTAL_OBJECTS,
        Boolean(nextEnabled)
      );
      commitConfigResult(result, [], null, true);
    },
    [isLocked, normalizedConfig, commitConfigResult]
  );

  const handleToggleItem = useCallback(
    (itemId, nextEnabled) => {
      if (isLocked) return;
      const result = toggleSandboxItem(
        normalizedConfig,
        SANDBOX_CATEGORY_IDS.ENVIRONMENTAL_OBJECTS,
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
          prev.snapshot === envSnapshot
            ? prev
            : {
                snapshot: envSnapshot,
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
    [envSnapshot]
  );

  const commitQuantityValue = useCallback(
    (itemId, candidateQty, limits) => {
      if (isLocked) return;

      if (candidateQty === null) {
        const result = setItemQuantity(
          normalizedConfig,
          SANDBOX_CATEGORY_IDS.ENVIRONMENTAL_OBJECTS,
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
        SANDBOX_CATEGORY_IDS.ENVIRONMENTAL_OBJECTS,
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
            prev.snapshot === envSnapshot
              ? prev
              : {
                  snapshot: envSnapshot,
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
            prev.snapshot === envSnapshot
              ? prev
              : {
                  snapshot: envSnapshot,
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
            prev.snapshot === envSnapshot
              ? prev
              : {
                  snapshot: envSnapshot,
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
    [isLocked, envSnapshot, commitQuantityValue]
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
        SANDBOX_CATEGORY_IDS.ENVIRONMENTAL_OBJECTS,
        itemId,
        prefId
      );
      commitConfigResult(result);
    },
    [isLocked, normalizedConfig, commitConfigResult]
  );

  const envEntries =
    normalizedConfig?.categories?.[SANDBOX_CATEGORY_IDS.ENVIRONMENTAL_OBJECTS]
      ?.items || {};

  const exitLockEnabled = isSandboxItemEnabled(
    normalizedConfig,
    SANDBOX_CATEGORY_IDS.ENVIRONMENTAL_OBJECTS,
    ENVIRONMENTAL_OBJECT_TYPES.KEYCARD_EXIT_LOCK
  );

  const relevantErrors = useMemo(
    () =>
      validation.errors.filter((msg) =>
        isEnvironmentValidationMessage(msg, ENV_CATEGORY_META?.label)
      ),
    [validation.errors]
  );

  const relevantWarnings = useMemo(
    () =>
      validation.warnings.filter((msg) =>
        isEnvironmentValidationMessage(msg, ENV_CATEGORY_META?.label)
      ),
    [validation.warnings]
  );

  const combinedNotices = useMemo(() => {
    const normNotices = normalization.notices.filter((msg) =>
      isEnvironmentValidationMessage(msg, ENV_CATEGORY_META?.label)
    );
    return Array.from(new Set([...actionNotices, ...normNotices]));
  }, [actionNotices, normalization.notices]);

  const activeModalItem = useMemo(() => {
    if (!activePreferenceItemId) return null;
    return ENV_ITEMS.find((item) => item.id === activePreferenceItemId) || null;
  }, [activePreferenceItemId]);

  const activeModalSupportedPrefs = useMemo(() => {
    if (!activeModalItem) return [];
    return getSupportedPlacementPreferences(
      SANDBOX_CATEGORY_IDS.ENVIRONMENTAL_OBJECTS,
      activeModalItem.id
    );
  }, [activeModalItem]);

  const activeModalCurrentPref =
    (activeModalItem &&
      envEntries[activeModalItem.id]?.placementPreference) ||
    'auto';

  const allowFallback = Boolean(normalizedConfig.allowPreferenceFallback);

  return (
    <View
      style={[styles.container, isCompact && styles.containerCompact]}
      testID={testID}
    >
      {/* Category Header & Bulk Actions */}
      <View
        style={[styles.sectionHeader, isCompact && styles.sectionHeaderCompact]}
      >
        <View style={styles.sectionHeaderCopy}>
          <View style={styles.sectionTitleRow}>
            <Text style={styles.sectionTitle} accessibilityRole="header">
              {ENV_CATEGORY_META?.label || 'Environmental Objects'}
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
                <Text style={styles.summaryPillTextCyan}>
                  Manual: {categorySummary.manualSpawnTotal}
                </Text>
              </View>
            ) : null}
          </View>
          <Text style={styles.sectionDescription}>
            {ENV_CATEGORY_META?.description ||
              'Configure interactive facility mechanisms, environmental props, and architectural layers.'}
          </Text>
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
      ) : null}

      {/* Exit Gate & Dependency Note */}
      <View
        style={[
          styles.callout,
          exitLockEnabled ? styles.calloutInfo : styles.calloutWarning,
        ]}
        testID={`${testID}-exit-dependency-banner`}
      >
        <Text
          style={
            exitLockEnabled
              ? styles.calloutInfoTitle
              : styles.calloutWarningTitle
          }
        >
          {exitLockEnabled
            ? 'Exit Gate Dependency Rule Active'
            : 'Keycard Exit Gate Lock Disabled'}
        </Text>
        <Text
          style={
            exitLockEnabled
              ? styles.calloutInfoText
              : styles.calloutWarningText
          }
        >
          Enabling Keycard Exit Gate Lock automatically ensures Resonance
          Keycard and Emergency Extraction Elevator are active so levels stay
          completable. Safe Hazard Decoy Fixtures render non-lethal architectural
          props only.
        </Text>
      </View>

      {/* Sub-grouped Environmental Items */}
      {itemGroups.map((group) => {
        const enabledInGroup = group.items.filter(
          (item) => envEntries[item.id]?.enabled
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
              style={[styles.cardsGrid, useTwoColumns && styles.cardsGridTwoCol]}
            >
              {group.items.map((item) => {
                const entry = envEntries[item.id] || {
                  enabled: true,
                  quantity: null,
                  placementMode: 'auto',
                  placementPreference: 'auto',
                  manualPlacements: [],
                  customConfig: null,
                };
                const enabled = Boolean(entry.enabled);
                const eligible = isItemQuantityEligible(
                  SANDBOX_CATEGORY_IDS.ENVIRONMENTAL_OBJECTS,
                  item.id
                );
                const limits = eligible
                  ? getItemQuantityLimits(
                      SANDBOX_CATEGORY_IDS.ENVIRONMENTAL_OBJECTS,
                      item.id,
                      mazeDimensions
                    )
                  : null;
                const supportedPrefs = eligible
                  ? getSupportedPlacementPreferences(
                      SANDBOX_CATEGORY_IDS.ENVIRONMENTAL_OBJECTS,
                      item.id
                    )
                  : EMPTY_LIST;
                const prefMeta = resolvePreferenceMetadata(
                  entry.placementPreference,
                  supportedPrefs
                );
                const hasExplicitQty =
                  eligible &&
                  entry.quantity !== null &&
                  entry.quantity !== undefined;
                const isZeroQty = hasExplicitQty && entry.quantity === 0;
                const manualCount =
                  eligible && Array.isArray(entry.manualPlacements)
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
                const ineligibleReason =
                  QUANTITY_INELIGIBLE_ENVIRONMENTAL_TYPES[item.id] ||
                  'Fixed architectural layer';
                const preservedSummaryParts = eligible
                  ? [
                      hasExplicitQty ? `Qty ${entry.quantity}` : 'Qty Auto',
                      prefMeta.label,
                      manualCount > 0 ? `Manual ${manualCount}` : null,
                    ].filter(Boolean)
                  : ['Fixed System Layer'];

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
                    <Pressable
                      onPress={() => handleToggleItem(item.id, !enabled)}
                      disabled={isLocked}
                      accessibilityRole="switch"
                      accessibilityLabel={`Enable ${item.label}`}
                      accessibilityHint={item.description}
                      accessibilityState={{
                        checked: enabled,
                        disabled: isLocked,
                      }}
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
                              <Text style={styles.statusTagMutedText}>
                                Disabled
                              </Text>
                            </View>
                          ) : !eligible ? (
                            <View
                              style={styles.statusTagMuted}
                              testID={`${testID}-fixed-badge-${item.id}`}
                            >
                              <Text style={styles.statusTagMutedText}>
                                Fixed System
                              </Text>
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
                            <View style={styles.statusTagAuto}>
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
                            <View style={styles.statusTagCyan}>
                              <Text style={styles.statusTagCyanText}>
                                Manual: {manualCount}
                              </Text>
                            </View>
                          ) : null}
                        </View>
                        <Text style={styles.cardStatsText}>
                          {item.description}
                        </Text>
                        {item.id ===
                        ENVIRONMENTAL_OBJECT_TYPES.KEYCARD_EXIT_LOCK ? (
                          <Text style={styles.dependencyHintText}>
                            Requires Resonance Keycard &amp; Emergency
                            Extraction Elevator
                          </Text>
                        ) : item.id ===
                          ENVIRONMENTAL_OBJECT_TYPES.HAZARD_DECOYS ? (
                          <Text style={styles.dependencyHintText}>
                            Non-lethal visual props only (configure active dynamic
                            hazards in the Hazards tab)
                          </Text>
                        ) : null}
                      </View>

                      <SwitchIndicator checked={enabled} disabled={isLocked} />
                    </Pressable>

                    {enabled ? (
                      !eligible ? (
                        <View
                          style={styles.ineligibleBar}
                          testID={`${testID}-ineligible-${item.id}`}
                        >
                          <Text style={styles.ineligibleText}>
                            {ineligibleReason} — controlled via Enabled toggle
                            only.
                          </Text>
                        </View>
                      ) : (
                        <View
                          style={styles.controlsBody}
                          testID={`${testID}-controls-${item.id}`}
                        >
                          <View style={styles.controlBlock}>
                            <View style={styles.controlLabelRow}>
                              <Text style={styles.controlLabel}>
                                Spawn Quantity
                              </Text>
                              <Text style={styles.limitHint}>
                                Range {limits.min}–{limits.max} (Auto =
                                procedural)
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
                                  (hasExplicitQty &&
                                    entry.quantity <= limits.min)
                                }
                                hitSlop={4}
                                accessibilityRole="button"
                                accessibilityLabel={`Decrease ${item.label} quantity`}
                                testID={`${testID}-qty-dec-${item.id}`}
                                style={({ pressed }) => [
                                  styles.stepButton,
                                  pressed &&
                                    !isLocked &&
                                    styles.stepButtonPressed,
                                  (isLocked ||
                                    (hasExplicitQty &&
                                      entry.quantity <= limits.min)) &&
                                    styles.stepButtonDisabled,
                                ]}
                              >
                                <Text style={styles.stepButtonText}>−</Text>
                              </Pressable>

                              <TextInput
                                value={inputValue}
                                onChangeText={(text) =>
                                  handleQuantityChangeText(
                                    item.id,
                                    text,
                                    limits
                                  )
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
                                  (hasExplicitQty &&
                                    entry.quantity >= limits.max)
                                }
                                hitSlop={4}
                                accessibilityRole="button"
                                accessibilityLabel={`Increase ${item.label} quantity`}
                                testID={`${testID}-qty-inc-${item.id}`}
                                style={({ pressed }) => [
                                  styles.stepButton,
                                  pressed &&
                                    !isLocked &&
                                    styles.stepButtonPressed,
                                  (isLocked ||
                                    (hasExplicitQty &&
                                      entry.quantity >= limits.max)) &&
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
                                    !hasExplicitQty &&
                                      styles.autoButtonTextActive,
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
                                pressed &&
                                  !isLocked &&
                                  styles.prefSelectorPressed,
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
                              <Text style={styles.prefSelectorChevron}>
                                Change ▾
                              </Text>
                            </Pressable>
                          </View>
                        </View>
                      )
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
          </View>
        );
      })}

      {/* Notices, Warnings & Errors */}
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

      {/* Placement Preference Modal */}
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
            ? 'Preferences rank candidate cells; fallback to other safe cells is allowed if needed.'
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
    fontSize: 12.5,
    lineHeight: 17,
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  bulkActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: SPACING[2],
  },
  summaryPill: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: RADII.xs,
    borderWidth: 1,
    borderColor: COLORS.borderStone,
    backgroundColor: COLORS.bgChamber,
  },
  summaryPillText: {
    fontFamily: FONT_FAMILIES.mono.semiBold,
    fontSize: 11,
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  summaryPillCyan: {
    borderColor: COLORS.infoBorder,
    backgroundColor: COLORS.infoBg,
  },
  summaryPillTextCyan: {
    fontFamily: FONT_FAMILIES.mono.semiBold,
    fontSize: 11,
    color: COLORS.shardGlow,
    includeFontPadding: false,
  },
  fallbackBannerPressable: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING[3],
    padding: SPACING[3],
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: COLORS.borderStone,
    backgroundColor: COLORS.bgElevated,
  },
  fallbackBannerPressed: {
    borderColor: COLORS.borderActive,
    backgroundColor: COLORS.bgElevatedHover,
  },
  fallbackBannerCopy: {
    flex: 1,
    minWidth: 180,
    gap: 3,
  },
  fallbackBannerTitle: {
    fontFamily: FONT_FAMILIES.body.semiBold,
    fontSize: TYPOGRAPHY.sizes.sm,
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  fallbackBannerText: {
    fontFamily: FONT_FAMILIES.body.regular,
    fontSize: 12,
    lineHeight: 16,
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  groupBlock: {
    gap: SPACING[2],
  },
  groupHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 2,
  },
  groupTitle: {
    fontFamily: FONT_FAMILIES.mono.semiBold,
    fontSize: TYPOGRAPHY.sizes.xs,
    letterSpacing: 0.8,
    textTransform: 'uppercase',
    color: COLORS.player,
    includeFontPadding: false,
  },
  groupCount: {
    fontFamily: FONT_FAMILIES.mono.regular,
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
    backgroundColor: COLORS.bgElevated,
    borderWidth: 1,
    borderColor: COLORS.borderStone,
    borderRadius: RADII.md,
    padding: SPACING[3],
    gap: SPACING[3],
  },
  cardTwoCol: {
    flexBasis: '48%',
    flexGrow: 1,
    minWidth: 300,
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
  },
  cardHeaderPressable: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: SPACING[3],
    minHeight: ACCESSIBILITY_DEFAULTS.minTouchTarget,
    borderRadius: RADII.sm,
  },
  cardHeaderPressed: {
    opacity: 0.86,
  },
  cardTitleBlock: {
    flex: 1,
    minWidth: 0,
    gap: 5,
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
    fontFamily: FONT_FAMILIES.body.regular,
    fontSize: 12,
    lineHeight: 17,
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  dependencyHintText: {
    fontFamily: FONT_FAMILIES.mono.regular,
    fontSize: 11,
    lineHeight: 15,
    color: COLORS.player,
    includeFontPadding: false,
  },
  statusTagAuto: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: RADII.xs,
    borderWidth: 1,
    borderColor: COLORS.infoBorder,
    backgroundColor: COLORS.infoBg,
  },
  statusTagAutoText: {
    fontFamily: FONT_FAMILIES.mono.semiBold,
    fontSize: 10.5,
    color: COLORS.infoText,
    includeFontPadding: false,
  },
  statusTagExplicit: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: RADII.xs,
    borderWidth: 1,
    borderColor: COLORS.borderAmber,
    backgroundColor: COLORS.warningBg,
  },
  statusTagExplicitText: {
    fontFamily: FONT_FAMILIES.mono.semiBold,
    fontSize: 10.5,
    color: COLORS.player,
    includeFontPadding: false,
  },
  statusTagZero: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: RADII.xs,
    borderWidth: 1,
    borderColor: COLORS.warningBorder,
    backgroundColor: COLORS.warningBg,
  },
  statusTagZeroText: {
    fontFamily: FONT_FAMILIES.mono.semiBold,
    fontSize: 10.5,
    color: COLORS.warningText,
    includeFontPadding: false,
  },
  statusTagMuted: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: RADII.xs,
    borderWidth: 1,
    borderColor: COLORS.borderStone,
    backgroundColor: COLORS.bgChamber,
  },
  statusTagMutedText: {
    fontFamily: FONT_FAMILIES.mono.regular,
    fontSize: 10.5,
    color: COLORS.textMuted,
    includeFontPadding: false,
  },
  statusTagCyan: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: RADII.xs,
    borderWidth: 1,
    borderColor: COLORS.infoBorder,
    backgroundColor: COLORS.infoBg,
  },
  statusTagCyanText: {
    fontFamily: FONT_FAMILIES.mono.semiBold,
    fontSize: 10.5,
    color: COLORS.shardGlow,
    includeFontPadding: false,
  },
  switchTrack: {
    width: 60,
    height: 30,
    borderRadius: RADII.full,
    borderWidth: 1,
    paddingHorizontal: 6,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexShrink: 0,
  },
  switchTrackOn: {
    backgroundColor: 'rgba(245, 158, 11, 0.2)',
    borderColor: COLORS.player,
  },
  switchTrackOff: {
    backgroundColor: COLORS.bgChamber,
    borderColor: COLORS.borderStone,
  },
  switchTrackDisabled: {
    opacity: 0.5,
  },
  switchStateText: {
    fontFamily: FONT_FAMILIES.mono.bold,
    fontSize: 10,
    letterSpacing: 0.4,
    includeFontPadding: false,
  },
  switchStateTextOn: {
    color: COLORS.player,
  },
  switchStateTextOff: {
    color: COLORS.textMuted,
  },
  switchThumb: {
    width: 18,
    height: 18,
    borderRadius: 9,
  },
  switchThumbOn: {
    backgroundColor: COLORS.player,
  },
  switchThumbOff: {
    backgroundColor: COLORS.textMuted,
  },
  ineligibleBar: {
    paddingVertical: SPACING[2],
    paddingHorizontal: SPACING[2],
    borderRadius: RADII.xs,
    borderWidth: 1,
    borderColor: COLORS.borderStone,
    backgroundColor: COLORS.bgChamber,
  },
  ineligibleText: {
    fontFamily: FONT_FAMILIES.body.regular,
    fontSize: 11.5,
    lineHeight: 16,
    color: COLORS.textMuted,
    includeFontPadding: false,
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
    fontSize: 12.5,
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
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: SPACING[2],
  },
  stepButton: {
    width: 40,
    height: 40,
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: COLORS.borderStone,
    backgroundColor: COLORS.bgChamber,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepButtonPressed: {
    borderColor: COLORS.borderActive,
    backgroundColor: COLORS.bgElevatedHover,
  },
  stepButtonDisabled: {
    opacity: 0.45,
  },
  stepButtonText: {
    fontFamily: FONT_FAMILIES.mono.bold,
    fontSize: 18,
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  qtyInput: {
    minWidth: 74,
    height: 40,
    paddingHorizontal: SPACING[2],
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: COLORS.borderStone,
    backgroundColor: COLORS.bgChamber,
    fontFamily: FONT_FAMILIES.mono.semiBold,
    fontSize: 14,
    color: COLORS.textPrimary,
    textAlign: 'center',
  },
  qtyInputError: {
    borderColor: COLORS.danger,
  },
  qtyInputZero: {
    borderColor: COLORS.warningBorder,
    color: COLORS.warningText,
  },
  autoButton: {
    minHeight: 40,
    paddingHorizontal: SPACING[3],
    borderRadius: RADII.sm,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  autoButtonActive: {
    borderColor: COLORS.infoBorder,
    backgroundColor: COLORS.infoBg,
  },
  autoButtonReset: {
    borderColor: COLORS.borderStone,
    backgroundColor: COLORS.bgChamber,
  },
  autoButtonPressed: {
    borderColor: COLORS.borderActive,
    backgroundColor: COLORS.bgElevatedHover,
  },
  autoButtonText: {
    fontFamily: FONT_FAMILIES.mono.semiBold,
    fontSize: 12,
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  autoButtonTextActive: {
    color: COLORS.infoText,
  },
  inlineErrorText: {
    fontFamily: FONT_FAMILIES.body.medium,
    fontSize: 12,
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
    backgroundColor: COLORS.bgChamber,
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
    fontSize: 13,
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  prefSelectorDesc: {
    fontFamily: FONT_FAMILIES.body.regular,
    fontSize: 11.5,
    lineHeight: 15,
    color: COLORS.textMuted,
    includeFontPadding: false,
  },
  prefSelectorChevron: {
    fontFamily: FONT_FAMILIES.mono.semiBold,
    fontSize: 11.5,
    color: COLORS.player,
    flexShrink: 0,
    includeFontPadding: false,
  },
  disabledPreservedBar: {
    paddingVertical: SPACING[2],
    paddingHorizontal: SPACING[2],
    borderRadius: RADII.xs,
    borderWidth: 1,
    borderColor: COLORS.borderStone,
    backgroundColor: COLORS.bgChamber,
  },
  disabledPreservedText: {
    fontFamily: FONT_FAMILIES.body.regular,
    fontSize: 11.5,
    lineHeight: 16,
    color: COLORS.textMuted,
    includeFontPadding: false,
  },
  callout: {
    padding: SPACING[3],
    borderRadius: RADII.sm,
    borderWidth: 1,
    gap: 4,
  },
  calloutInfo: {
    borderColor: COLORS.infoBorder,
    backgroundColor: COLORS.infoBg,
  },
  calloutWarning: {
    borderColor: COLORS.warningBorder,
    backgroundColor: COLORS.warningBg,
  },
  calloutError: {
    borderColor: COLORS.errorBorder,
    backgroundColor: COLORS.errorBg,
  },
  calloutInfoTitle: {
    fontFamily: FONT_FAMILIES.mono.semiBold,
    fontSize: 12,
    color: COLORS.infoText,
    includeFontPadding: false,
  },
  calloutWarningTitle: {
    fontFamily: FONT_FAMILIES.mono.semiBold,
    fontSize: 12,
    color: COLORS.warningText,
    includeFontPadding: false,
  },
  calloutInfoText: {
    fontFamily: FONT_FAMILIES.body.regular,
    fontSize: 12,
    lineHeight: 17,
    color: COLORS.infoText,
    includeFontPadding: false,
  },
  calloutWarningText: {
    fontFamily: FONT_FAMILIES.body.regular,
    fontSize: 12,
    lineHeight: 17,
    color: COLORS.warningText,
    includeFontPadding: false,
  },
  calloutErrorText: {
    fontFamily: FONT_FAMILIES.body.medium,
    fontSize: 12,
    lineHeight: 17,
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
    padding: SPACING[3],
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: COLORS.borderStone,
    backgroundColor: COLORS.bgChamber,
  },
  prefOptionRowSelected: {
    borderColor: COLORS.player,
    backgroundColor: 'rgba(245, 158, 11, 0.08)',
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
    fontSize: 13.5,
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  prefOptionTitleSelected: {
    color: COLORS.player,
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
    lineHeight: 16,
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  radioOuter: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 2,
    borderColor: COLORS.borderStone,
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
    borderRadius: 5,
    backgroundColor: COLORS.player,
  },
});
