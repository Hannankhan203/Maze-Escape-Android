import React, { useCallback, useMemo, useState } from 'react';
import {
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import Button from '../components/common/Button';
import Modal from '../components/common/Modal';
import SubPageShell from '../components/common/SubPageShell';
import ManualGridEditorModal from '../components/sandbox/ManualGridEditorModal';
import SandboxCategorySection, {
  SandboxSwitchIndicator,
} from '../components/sandbox/SandboxCategorySection';
import { useKeyboardMetrics } from '../hooks/useKeyboardMetrics';
import {
  SANDBOX_CATEGORIES,
  SANDBOX_CATEGORY_IDS,
  SANDBOX_PRESETS,
  applySandboxPreset,
  createDefaultSandboxConfig,
  getSandboxConfigSummary,
  resetSandboxConfig,
  setSandboxAllowFallback,
  setSandboxSeed,
  validateSandboxConfig,
  validateSandboxSeedInput,
} from '../game/sandbox/sandboxConfig';
import { generateFreshSandboxBaseSeed } from '../game/sandbox/sandboxSession';
import {
  AUTO_SEED_MANUAL_PLACEMENT_WARNING,
  generateSandboxPreviewMaze,
  getActiveManualPlacementCount,
  validateAllManualPlacementsAgainstTopology,
} from '../game/sandbox/sandboxTopology';
import {
  COLORS,
  FONT_FAMILIES,
  RADII,
  SPACING,
  TYPOGRAPHY,
} from '../theme/tokens';

const PRESET_HIT_SLOP = Object.freeze({ top: 3, bottom: 3, left: 2, right: 2 });
const VALID_CATEGORY_ID_SET = new Set(SANDBOX_CATEGORIES.map((cat) => cat.id));

function resolveInitialTab(candidate) {
  return VALID_CATEGORY_ID_SET.has(candidate)
    ? candidate
    : SANDBOX_CATEGORY_IDS.HAZARDS;
}

/**
 * Full-Screen Developer Sandbox Configurator for THE ABYSS (Android).
 *
 * Parity source: `reference/web-sandbox-mode/src/components/sandbox/DeveloperSandboxView.jsx`
 * Preserves native Android SubPageShell navigation, safe-area insets, keyboard
 * handling, hardware BackHandler behavior, and isolated AsyncStorage persistence:
 *  - Inline 11-preset Testing Presets bar with one-tap application
 *  - Deterministic seed controls + Allow Preference Fallback toggle
 *  - Five equal-width category tabs (Hazards, Collectibles, Hiding Spots,
 *    Enemies, Environment) backed by the unified `SandboxCategorySection`
 *  - Single consolidated validation/notice feedback region
 *  - Full Active Sandbox Configuration summary footer + Start Test Level CTA
 */
export default function DeveloperSandboxView({
  visible = true,
  sandboxConfig = null,
  isLoadingConfig = false,
  isLaunching = false,
  launchError = null,
  onChangeConfig = null,
  onResetConfig = null,
  onStartSandbox = null,
  onBackToMenu = null,
  initialTab = SANDBOX_CATEGORY_IDS.HAZARDS,
  testID = 'developer-sandbox-view',
}) {
  const { stableWidth, stableHeight } = useKeyboardMetrics();
  const isCompact = stableHeight > 0 && stableHeight < 460;
  const isNarrowWidth = stableWidth > 0 && stableWidth < 520;

  const [internalConfig, setInternalConfig] = useState(() =>
    createDefaultSandboxConfig()
  );
  const [activeTab, setActiveTab] = useState(() => resolveInitialTab(initialTab));
  const [seedDraft, setSeedDraft] = useState(null);
  const [seedValidationError, setSeedValidationError] = useState(null);
  const [statusNotices, setStatusNotices] = useState([]);
  const [localLaunchError, setLocalLaunchError] = useState(null);
  const [isResetModalOpen, setIsResetModalOpen] = useState(false);
  const [isManualEditorOpen, setIsManualEditorOpen] = useState(false);

  const effectiveSourceConfig = sandboxConfig || internalConfig;

  const validation = useMemo(
    () => validateSandboxConfig(effectiveSourceConfig),
    [effectiveSourceConfig]
  );
  const normalizedConfig = validation.config;

  const summary = useMemo(
    () => getSandboxConfigSummary(normalizedConfig),
    [normalizedConfig]
  );

  const activeManualCount = useMemo(
    () => getActiveManualPlacementCount(normalizedConfig),
    [normalizedConfig]
  );

  const hasLockedSeed =
    Number.isInteger(normalizedConfig.seed) && normalizedConfig.seed > 0;

  const topologyValidation = useMemo(() => {
    if (activeManualCount === 0 || !hasLockedSeed) {
      return {
        valid: true,
        invalidPlacements: [],
        invalidKeys: new Set(),
        invalidCellKeys: new Set(),
        errors: [],
      };
    }
    try {
      const previewMaze = generateSandboxPreviewMaze(
        normalizedConfig,
        normalizedConfig.seed
      );
      return validateAllManualPlacementsAgainstTopology(
        previewMaze,
        normalizedConfig
      );
    } catch (err) {
      return {
        valid: false,
        invalidPlacements: [],
        invalidKeys: new Set(),
        invalidCellKeys: new Set(),
        errors: [
          `Unable to validate manual placement topology for Seed ${normalizedConfig.seed}: ${
            err?.message || 'Unknown error'
          }`,
        ],
      };
    }
  }, [activeManualCount, hasLockedSeed, normalizedConfig]);

  const activePresetMeta = useMemo(
    () =>
      SANDBOX_PRESETS.find(
        (preset) => preset.id === normalizedConfig.activePreset
      ) || SANDBOX_PRESETS[0],
    [normalizedConfig.activePreset]
  );

  const isBusy = Boolean(isLaunching || isLoadingConfig);
  const isConfigValid = Boolean(
    validation.valid &&
      topologyValidation.valid &&
      !seedValidationError &&
      !isBusy
  );

  const commitConfigResult = useCallback(
    (result, extraNotices = []) => {
      const nextConfig = result?.config || result;
      if (!nextConfig || typeof nextConfig !== 'object') {
        return;
      }
      const nextNotices = Array.from(
        new Set(
          [
            ...(Array.isArray(extraNotices) ? extraNotices : []),
            ...(Array.isArray(result?.notices) ? result.notices : []),
          ].filter(Boolean)
        )
      );
      if (!sandboxConfig) {
        setInternalConfig(nextConfig);
      }
      setLocalLaunchError(null);
      setStatusNotices(nextNotices);
      onChangeConfig?.(nextConfig, nextNotices);
    },
    [sandboxConfig, onChangeConfig]
  );

  const handleChildSectionChange = useCallback(
    (nextConfig, sectionNotices = []) => {
      const normalizedNotices = Array.isArray(sectionNotices)
        ? Array.from(new Set(sectionNotices.filter(Boolean)))
        : [];
      if (!sandboxConfig) {
        setInternalConfig(nextConfig);
      }
      setLocalLaunchError(null);
      setStatusNotices(normalizedNotices);
      onChangeConfig?.(nextConfig, normalizedNotices);
    },
    [sandboxConfig, onChangeConfig]
  );

  const handleApplyPreset = useCallback(
    (presetId) => {
      if (isBusy || !presetId) return;
      setSeedDraft(null);
      setSeedValidationError(null);
      const result = applySandboxPreset(normalizedConfig, presetId);
      commitConfigResult(result);
    },
    [isBusy, normalizedConfig, commitConfigResult]
  );

  const handleSeedInputChange = useCallback(
    (rawValue) => {
      const check = validateSandboxSeedInput(rawValue);
      if (check.empty) {
        setSeedDraft(null);
        setSeedValidationError(null);
        commitConfigResult(setSandboxSeed(normalizedConfig, null));
        return;
      }
      setSeedDraft(rawValue);
      if (!check.valid) {
        setSeedValidationError(check.error);
        return;
      }
      setSeedDraft(null);
      setSeedValidationError(null);
      commitConfigResult(setSandboxSeed(normalizedConfig, check.seed));
    },
    [normalizedConfig, commitConfigResult]
  );

  const handleRandomizeSeed = useCallback(() => {
    if (isBusy) return;
    const nextSeed = generateFreshSandboxBaseSeed(normalizedConfig.seed);
    setSeedDraft(null);
    setSeedValidationError(null);
    commitConfigResult(setSandboxSeed(normalizedConfig, nextSeed));
  }, [isBusy, normalizedConfig, commitConfigResult]);

  const handleClearSeed = useCallback(() => {
    if (isBusy) return;
    setSeedDraft(null);
    setSeedValidationError(null);
    commitConfigResult(setSandboxSeed(normalizedConfig, null));
  }, [isBusy, normalizedConfig, commitConfigResult]);

  const handleToggleAllowFallback = useCallback(() => {
    if (isBusy) return;
    const result = setSandboxAllowFallback(
      normalizedConfig,
      !normalizedConfig.allowPreferenceFallback
    );
    commitConfigResult(result);
  }, [isBusy, normalizedConfig, commitConfigResult]);

  const handleConfirmReset = useCallback(() => {
    setIsResetModalOpen(false);
    setSeedDraft(null);
    setSeedValidationError(null);
    setLocalLaunchError(null);
    const defaults = resetSandboxConfig().config;
    if (!sandboxConfig) {
      setInternalConfig(defaults);
    }
    setStatusNotices(['Sandbox configuration reset to defaults.']);
    if (typeof onResetConfig === 'function') {
      Promise.resolve(onResetConfig(defaults)).catch(() => {});
    } else {
      onChangeConfig?.(defaults, ['Sandbox configuration reset to defaults.']);
    }
  }, [sandboxConfig, onResetConfig, onChangeConfig]);

  const handleApplyManualEditor = useCallback(
    (nextConfig, notices = []) => {
      setIsManualEditorOpen(false);
      setSeedDraft(null);
      setSeedValidationError(null);
      commitConfigResult(nextConfig, notices);
    },
    [commitConfigResult]
  );

  const handleCancelManualEditor = useCallback(() => {
    setIsManualEditorOpen(false);
  }, []);

  const handleStartTest = useCallback(() => {
    if (isBusy) return;
    const check = validateSandboxConfig(normalizedConfig);
    if (!check.valid || !topologyValidation.valid || seedValidationError) {
      setLocalLaunchError(
        check.errors[0] ||
          topologyValidation.errors[0] ||
          seedValidationError ||
          'Fix Sandbox configuration errors before launching.'
      );
      return;
    }

    setLocalLaunchError(null);
    if (typeof onStartSandbox !== 'function') {
      setLocalLaunchError('Sandbox launch handler is unavailable.');
      return;
    }
    const session = onStartSandbox(check.config);
    if (!session) {
      setLocalLaunchError(
        'Unable to start Sandbox session. Check your configuration and try again.'
      );
    }
  }, [
    isBusy,
    normalizedConfig,
    topologyValidation,
    seedValidationError,
    onStartSandbox,
  ]);

  const seedInputValue =
    seedDraft !== null
      ? seedDraft
      : normalizedConfig.seed !== null && normalizedConfig.seed !== undefined
        ? String(normalizedConfig.seed)
        : '';

  const effectiveLaunchError = launchError || localLaunchError;

  const combinedErrors = useMemo(() => {
    const list = [
      ...(validation.errors || []),
      ...(topologyValidation.errors || []),
    ];
    if (effectiveLaunchError) {
      list.push(effectiveLaunchError);
    }
    return Array.from(new Set(list.filter(Boolean)));
  }, [validation.errors, topologyValidation.errors, effectiveLaunchError]);

  const combinedWarnings = useMemo(() => {
    const list = [...(validation.warnings || [])];
    if (activeManualCount > 0 && !hasLockedSeed) {
      list.push(AUTO_SEED_MANUAL_PLACEMENT_WARNING);
    }
    return Array.from(new Set(list.filter(Boolean)));
  }, [validation.warnings, activeManualCount, hasLockedSeed]);

  const combinedNotices = useMemo(
    () =>
      Array.from(
        new Set(
          [...(statusNotices || []), ...(validation.notices || [])].filter(
            Boolean
          )
        )
      ),
    [statusNotices, validation.notices]
  );

  return (
    <>
      <SubPageShell
        visible={visible}
        title="DEVELOPER SANDBOX"
        subtitle="Isolated Test Level Configuration & System Controls"
        onBack={onBackToMenu}
        backLabel="Main Menu"
        backDisabled={isLaunching}
        maxContentWidth={1120}
        scrollable
        testID={testID}
        backTestID="sandbox-back-to-menu-btn"
        scrollTestID="sandbox-scroll-view"
      >
        {/* Inline Testing Presets Bar (all 11 presets, one-tap application) */}
        <View
          style={[styles.presetsBar, isCompact && styles.presetsBarCompact]}
          testID="sandbox-presets-bar"
        >
          <View style={styles.presetsHeaderRow}>
            <Text style={styles.barLabel}>
              {`TESTING PRESETS (${activePresetMeta.label}${
                normalizedConfig.customModified ? ' · Modified' : ''
              }):`}
            </Text>
            <Button
              variant="secondary"
              size="sm"
              disabled={isBusy}
              onPress={() => setIsManualEditorOpen(true)}
              testID="open-manual-grid-editor-btn"
            >
              {activeManualCount > 0
                ? `Manual Grid Editor (${activeManualCount})`
                : 'Open Manual Grid Editor'}
            </Button>
          </View>

          <View style={styles.presetsGrid}>
            {SANDBOX_PRESETS.map((preset) => {
              const isActive =
                normalizedConfig.activePreset === preset.id &&
                !normalizedConfig.customModified;
              return (
                <Pressable
                  key={preset.id}
                  onPress={() => handleApplyPreset(preset.id)}
                  disabled={isBusy}
                  hitSlop={PRESET_HIT_SLOP}
                  accessibilityRole="button"
                  accessibilityLabel={preset.label}
                  accessibilityHint={preset.description}
                  accessibilityState={{
                    selected: isActive,
                    disabled: isBusy,
                  }}
                  testID={`sandbox-preset-${preset.id}`}
                  style={({ pressed }) => [
                    styles.presetChip,
                    isActive && styles.presetChipActive,
                    pressed && !isBusy && !isActive && styles.presetChipPressed,
                    isBusy && styles.controlDisabled,
                  ]}
                >
                  <Text
                    style={[
                      styles.presetChipText,
                      isActive && styles.presetChipTextActive,
                    ]}
                    numberOfLines={1}
                  >
                    {preset.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>

        {/* Deterministic Seed Control Bar */}
        <View style={styles.topControlsGroup} testID="sandbox-top-controls">
          <View
            style={[styles.seedBar, isCompact && styles.seedBarCompact]}
            testID="sandbox-seed-bar"
          >
            <View style={styles.seedGroup}>
              <Text style={styles.barLabel}>DETERMINISTIC SEED:</Text>
              <TextInput
                value={seedInputValue}
                onChangeText={handleSeedInputChange}
                editable={!isBusy}
                keyboardType="number-pad"
                returnKeyType="done"
                maxLength={12}
                placeholder="Auto (Random)"
                placeholderTextColor={COLORS.textPlaceholder}
                accessibilityLabel="Deterministic Sandbox Seed"
                testID="sandbox-seed-input"
                style={[
                  styles.seedInput,
                  Boolean(seedValidationError) && styles.seedInputError,
                ]}
              />
              <Button
                variant="secondary"
                size="sm"
                disabled={isBusy}
                onPress={handleRandomizeSeed}
                testID="sandbox-randomize-seed-btn"
              >
                Randomize Seed
              </Button>
              <Button
                variant="secondary"
                size="sm"
                disabled={
                  isBusy ||
                  (normalizedConfig.seed === null && seedDraft === null)
                }
                onPress={handleClearSeed}
                testID="sandbox-clear-seed-btn"
              >
                Clear (Auto)
              </Button>
              <Text style={styles.seedStatusText} testID="sandbox-seed-status">
                {normalizedConfig.seed
                  ? `Locked: ${normalizedConfig.seed}`
                  : 'Mode: Auto (Random on launch)'}
              </Text>
            </View>
          </View>

          {seedValidationError ? (
            <View
              style={[styles.alertBox, styles.alertError]}
              testID="sandbox-seed-error"
            >
              <Text style={styles.alertErrorText}>{seedValidationError}</Text>
            </View>
          ) : null}
        </View>

        {/* Allow Preference Fallback Switch Row */}
        <Pressable
          onPress={handleToggleAllowFallback}
          disabled={isBusy}
          accessibilityRole="switch"
          accessibilityLabel="Allow Preference Fallback"
          accessibilityState={{
            checked: Boolean(normalizedConfig.allowPreferenceFallback),
            disabled: isBusy,
          }}
          testID="sandbox-global-fallback-toggle"
          style={({ pressed }) => [
            styles.fallbackRow,
            isCompact && styles.fallbackRowCompact,
            pressed && !isBusy && styles.fallbackRowPressed,
            isBusy && styles.controlDisabled,
          ]}
        >
          <View style={styles.fallbackCopy}>
            <Text style={styles.fallbackTitle}>Allow Preference Fallback</Text>
            <Text style={styles.fallbackDesc}>
              When off (default), strict placement preferences fail transparently
              rather than placing instances on non-matching cells.
            </Text>
          </View>
          <SandboxSwitchIndicator
            checked={Boolean(normalizedConfig.allowPreferenceFallback)}
            disabled={isBusy}
          />
        </Pressable>

        {/* Five Equal-Width Category Navigation Tabs */}
        <View
          accessibilityRole="tablist"
          accessibilityLabel="Sandbox configuration categories"
          style={[styles.tabsRow, isNarrowWidth && styles.tabsRowNarrow]}
          testID="sandbox-category-tabs"
        >
          {SANDBOX_CATEGORIES.map((cat) => {
            const selected = activeTab === cat.id;
            const catSummary = summary.byCategory[cat.id];
            const countLabel = `${catSummary.enabledCount}/${catSummary.totalCount}`;

            return (
              <Pressable
                key={cat.id}
                onPress={() => setActiveTab(cat.id)}
                accessibilityRole="tab"
                accessibilityState={{ selected }}
                accessibilityLabel={`${cat.shortLabel} tab (${countLabel})`}
                testID={`sandbox-tab-${cat.id}`}
                style={({ pressed }) => [
                  styles.tabButton,
                  isCompact && styles.tabButtonCompact,
                  isNarrowWidth && styles.tabButtonNarrow,
                  selected && styles.tabButtonSelected,
                  pressed && !selected && styles.tabButtonPressed,
                ]}
              >
                <Text
                  style={[
                    styles.tabLabel,
                    isNarrowWidth && styles.tabLabelNarrow,
                    selected && styles.tabLabelSelected,
                  ]}
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.76}
                >
                  {cat.shortLabel}
                </Text>
                <Text
                  style={[
                    styles.tabCount,
                    selected && styles.tabCountSelected,
                  ]}
                  testID={`sandbox-tab-count-${cat.id}`}
                  numberOfLines={1}
                >
                  {countLabel}
                </Text>
              </Pressable>
            );
          })}
        </View>

        {/* Active Category Content (Unified Renderer) */}
        {isLoadingConfig && !sandboxConfig ? (
          <View style={styles.loadingCard} testID="sandbox-loading-state">
            <Text style={styles.loadingTitle}>
              Loading Saved Sandbox Configuration…
            </Text>
            <Text style={styles.loadingCopy}>
              Hydrating persisted Sandbox presets, seed settings, and entity
              preferences.
            </Text>
          </View>
        ) : (
          <View style={styles.tabPanel} testID={`sandbox-panel-${activeTab}`}>
            <SandboxCategorySection
              categoryId={activeTab}
              sandboxConfig={normalizedConfig}
              onChangeConfig={handleChildSectionChange}
              disabled={isBusy}
              loading={isLoadingConfig}
              compact={isCompact}
            />
          </View>
        )}

        {/* Single Consolidated Validation Feedback Region (Web Semantic Colors) */}
        {combinedNotices.length > 0 ||
        combinedWarnings.length > 0 ||
        combinedErrors.length > 0 ? (
          <View
            style={styles.feedbackRegion}
            testID="sandbox-feedback-region"
          >
            {combinedNotices.length > 0 ? (
              <View
                style={[styles.alertBox, styles.alertNotice]}
                testID="sandbox-dependency-notices"
              >
                <View style={styles.alertHeaderRow}>
                  <Text style={styles.alertNoticeTitle}>Notice</Text>
                  <Pressable
                    onPress={() => setStatusNotices([])}
                    hitSlop={6}
                    style={styles.dismissNoticeBtn}
                    accessibilityRole="button"
                    accessibilityLabel="Dismiss notices"
                  >
                    <Text style={styles.dismissNoticeText}>Dismiss</Text>
                  </Pressable>
                </View>
                {combinedNotices.map((notice, idx) => (
                  <Text key={`notice-${idx}`} style={styles.alertNoticeText}>
                    {notice}
                  </Text>
                ))}
              </View>
            ) : null}

            {combinedWarnings.length > 0 ? (
              <View
                style={[styles.alertBox, styles.alertWarning]}
                testID="sandbox-validation-warnings"
              >
                <Text style={styles.alertWarningTitle}>Warning</Text>
                {combinedWarnings.map((warning, idx) => (
                  <Text key={`warn-${idx}`} style={styles.alertWarningText}>
                    {warning}
                  </Text>
                ))}
              </View>
            ) : null}

            {combinedErrors.length > 0 ? (
              <View
                style={[styles.alertBox, styles.alertError]}
                testID="sandbox-validation-errors"
              >
                <Text style={styles.alertErrorTitle}>
                  Configuration Error
                </Text>
                {combinedErrors.map((err, idx) => (
                  <Text key={`err-${idx}`} style={styles.alertErrorText}>
                    {err}
                  </Text>
                ))}
              </View>
            ) : null}
          </View>
        ) : null}

        {/* Active Sandbox Configuration Summary & Footer Launch Bar */}
        <View
          style={[styles.summaryCard, isCompact && styles.summaryCardCompact]}
          testID="sandbox-summary-footer"
        >
          <View style={styles.summaryHeader}>
            <Text style={styles.summaryTitle}>
              ACTIVE SANDBOX CONFIGURATION
            </Text>
            <Text style={styles.summaryMeta} testID="sandbox-summary-total">
              {`Seed: ${normalizedConfig.seed ?? 'Auto'} · ${summary.totalEnabled} / ${summary.totalItems} Enabled · Explicit Spawns: ${summary.totalConfiguredSpawnCount} / ${summary.globalSpawnLimit} · Custom Qty: ${summary.customQuantityCount} · Manual: ${summary.manualPlacementCount || 0} · Exit Gate: ${summary.objectivesEnabled ? 'Keycard Locked' : 'Unlocked'}`}
            </Text>
          </View>

          <View style={styles.summaryGrid}>
            {SANDBOX_CATEGORIES.map((cat) => {
              const catSummary = summary.byCategory[cat.id];
              return (
                <View
                  key={cat.id}
                  style={styles.summaryStatBox}
                  testID={`sandbox-summary-${cat.id}`}
                >
                  <Text style={styles.summaryStatLabel}>{cat.shortLabel}</Text>
                  <Text style={styles.summaryStatValue}>
                    {catSummary.enabledCount} / {catSummary.totalCount}
                  </Text>
                  <Text style={styles.summaryStatSub}>
                    {`${catSummary.customQuantityCount} qty (${catSummary.explicitSpawnTotal} spawns) · ${catSummary.manualSpawnTotal || 0} manual`}
                  </Text>
                </View>
              );
            })}
          </View>

          <View style={styles.footerActionsRow}>
            <View style={styles.footerSecondaryActions}>
              <Button
                variant="secondary"
                size="md"
                disabled={isBusy}
                onPress={() => setIsResetModalOpen(true)}
                testID="sandbox-footer-reset-btn"
              >
                Reset Configuration
              </Button>
              {typeof onBackToMenu === 'function' ? (
                <Button
                  variant="ghost"
                  size="md"
                  disabled={isLaunching}
                  onPress={onBackToMenu}
                  testID="sandbox-footer-menu-btn"
                >
                  Back to Main Menu
                </Button>
              ) : null}
            </View>

            <Button
              variant="primary"
              size="lg"
              disabled={!isConfigValid}
              onPress={handleStartTest}
              testID="sandbox-start-test-btn"
            >
              {isLaunching ? 'Launching…' : 'Start Test Level'}
            </Button>
          </View>
        </View>
      </SubPageShell>

      {/* Lightweight Mobile Safety Confirmation for Reset Configuration */}
      <Modal
        visible={visible && isResetModalOpen}
        onClose={() => setIsResetModalOpen(false)}
        title="RESET CONFIGURATION"
        subtitle="Restore all categories, quantities, and seed to Sandbox defaults"
        size="sm"
        testID="sandbox-reset-modal"
        footer={
          <View style={styles.resetModalFooter}>
            <Button
              variant="secondary"
              size="sm"
              onPress={() => setIsResetModalOpen(false)}
              testID="sandbox-reset-cancel-btn"
            >
              Cancel
            </Button>
            <Button
              variant="danger"
              size="sm"
              onPress={handleConfirmReset}
              testID="sandbox-reset-confirm-btn"
            >
              Reset Configuration
            </Button>
          </View>
        }
      >
        <View style={[styles.alertBox, styles.alertNotice]}>
          <Text style={styles.alertNoticeTitle}>Confirm Reset</Text>
          <Text style={styles.alertNoticeText}>
            This resets your saved Sandbox seed, category toggles, quantities,
            and placement preferences back to the default baseline. Adventure
            saves and settings are unaffected.
          </Text>
        </View>
      </Modal>

      {/* Interactive Manual Grid Placement Editor Modal */}
      <ManualGridEditorModal
        visible={visible && isManualEditorOpen}
        sandboxConfig={normalizedConfig}
        onApply={handleApplyManualEditor}
        onCancel={handleCancelManualEditor}
        testID="sandbox-manual-grid-editor-modal"
      />
    </>
  );
}

const styles = StyleSheet.create({
  controlDisabled: {
    opacity: 0.5,
  },
  barLabel: {
    fontFamily: FONT_FAMILIES.mono.bold,
    fontSize: TYPOGRAPHY.sizes.xs,
    letterSpacing: 0.8,
    color: COLORS.player,
    includeFontPadding: false,
  },
  presetsBar: {
    paddingVertical: SPACING[2],
    paddingHorizontal: SPACING[3],
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: COLORS.borderStone,
    backgroundColor: 'rgba(18, 24, 38, 0.78)',
    gap: SPACING[2],
  },
  presetsBarCompact: {
    paddingVertical: SPACING[2],
    paddingHorizontal: SPACING[3],
  },
  presetsHeaderRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING[2],
  },
  presetsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 6,
  },
  presetChip: {
    minHeight: 44,
    paddingHorizontal: 10,
    paddingVertical: 6,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: RADII.xs,
    borderWidth: 1,
    borderColor: COLORS.borderStone,
    backgroundColor: COLORS.bgElevated,
  },
  presetChipActive: {
    borderColor: COLORS.player,
    backgroundColor: COLORS.playerGlowSoft,
  },
  presetChipPressed: {
    borderColor: COLORS.player,
    backgroundColor: COLORS.bgElevatedHover,
  },
  presetChipText: {
    fontFamily: FONT_FAMILIES.mono.semiBold,
    fontSize: TYPOGRAPHY.sizes.xs,
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  presetChipTextActive: {
    color: COLORS.playerHover,
  },
  topControlsGroup: {
    gap: SPACING[2],
  },
  seedBar: {
    paddingVertical: SPACING[2],
    paddingHorizontal: SPACING[3],
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: COLORS.borderStone,
    backgroundColor: 'rgba(12, 17, 26, 0.90)',
  },
  seedBarCompact: {
    paddingVertical: SPACING[2],
  },
  seedGroup: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: SPACING[2],
  },
  seedInput: {
    width: 142,
    height: 44,
    paddingHorizontal: SPACING[2],
    paddingVertical: 0,
    borderRadius: RADII.xs,
    borderWidth: 1,
    borderColor: COLORS.borderStone,
    backgroundColor: COLORS.bgChamber,
    fontFamily: FONT_FAMILIES.mono.semiBold,
    fontSize: 13,
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  seedInputError: {
    borderColor: COLORS.danger,
  },
  seedStatusText: {
    fontFamily: FONT_FAMILIES.mono.regular,
    fontSize: TYPOGRAPHY.sizes.xs,
    color: COLORS.textMuted,
    includeFontPadding: false,
  },
  fallbackRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING[3],
    paddingVertical: SPACING[3],
    paddingHorizontal: SPACING[3],
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: COLORS.borderStone,
    backgroundColor: 'rgba(14, 20, 32, 0.88)',
  },
  fallbackRowCompact: {
    paddingVertical: SPACING[2],
  },
  fallbackRowPressed: {
    borderColor: COLORS.borderActive,
    backgroundColor: COLORS.bgElevated,
  },
  fallbackCopy: {
    flex: 1,
    minWidth: 0,
    gap: 3,
  },
  fallbackTitle: {
    fontFamily: FONT_FAMILIES.body.semiBold,
    fontSize: TYPOGRAPHY.sizes.sm,
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  fallbackDesc: {
    fontFamily: FONT_FAMILIES.body.regular,
    fontSize: TYPOGRAPHY.sizes.xs,
    lineHeight: 16,
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  tabsRow: {
    flexDirection: 'row',
    alignItems: 'stretch',
    gap: SPACING[2],
    paddingBottom: SPACING[3],
    borderBottomWidth: 1,
    borderBottomColor: COLORS.borderStone,
  },
  tabsRowNarrow: {
    gap: SPACING[1],
  },
  tabButton: {
    flex: 1,
    minWidth: 0,
    minHeight: 54,
    paddingHorizontal: 6,
    paddingVertical: 7,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: COLORS.borderStone,
    backgroundColor: COLORS.bgChamber,
  },
  tabButtonCompact: {
    minHeight: 48,
    paddingVertical: 5,
    gap: 3,
  },
  tabButtonNarrow: {
    paddingHorizontal: 3,
  },
  tabButtonSelected: {
    borderColor: COLORS.player,
    backgroundColor: COLORS.bgElevated,
  },
  tabButtonPressed: {
    borderColor: COLORS.borderActive,
    backgroundColor: COLORS.bgElevatedHover,
  },
  tabLabel: {
    fontFamily: FONT_FAMILIES.body.semiBold,
    fontSize: TYPOGRAPHY.sizes.xs,
    color: COLORS.textSecondary,
    textAlign: 'center',
    includeFontPadding: false,
  },
  tabLabelNarrow: {
    fontSize: TYPOGRAPHY.sizes.xs,
  },
  tabLabelSelected: {
    color: COLORS.playerHover,
  },
  tabCount: {
    fontFamily: FONT_FAMILIES.mono.bold,
    fontSize: TYPOGRAPHY.sizes.xs,
    letterSpacing: 0.6,
    color: COLORS.textMuted,
    includeFontPadding: false,
  },
  tabCountSelected: {
    color: COLORS.player,
  },
  tabPanel: {
    width: '100%',
  },
  loadingCard: {
    padding: SPACING[4],
    borderRadius: RADII.md,
    borderWidth: 1,
    borderColor: COLORS.borderStone,
    backgroundColor: COLORS.bgRecessed,
    gap: 6,
  },
  loadingTitle: {
    fontFamily: FONT_FAMILIES.display.semiBold,
    fontSize: TYPOGRAPHY.sizes.base,
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  loadingCopy: {
    fontFamily: FONT_FAMILIES.body.regular,
    fontSize: 12.5,
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  feedbackRegion: {
    gap: SPACING[2],
  },
  alertBox: {
    paddingVertical: SPACING[3],
    paddingHorizontal: SPACING[4],
    borderRadius: RADII.md,
    borderWidth: 1,
    gap: 4,
  },
  alertHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING[2],
  },
  alertNotice: {
    borderColor: COLORS.warningBorder,
    backgroundColor: COLORS.warningBg,
  },
  alertWarning: {
    borderColor: COLORS.infoBorder,
    backgroundColor: COLORS.infoBg,
  },
  alertError: {
    borderColor: COLORS.danger,
    backgroundColor: COLORS.errorBg,
  },
  alertNoticeTitle: {
    fontFamily: FONT_FAMILIES.mono.bold,
    fontSize: TYPOGRAPHY.sizes.xs,
    textTransform: 'uppercase',
    letterSpacing: 0.6,
    color: COLORS.playerHover,
    includeFontPadding: false,
  },
  alertWarningTitle: {
    fontFamily: FONT_FAMILIES.mono.bold,
    fontSize: TYPOGRAPHY.sizes.xs,
    textTransform: 'uppercase',
    letterSpacing: 0.6,
    color: COLORS.cyan,
    includeFontPadding: false,
  },
  alertErrorTitle: {
    fontFamily: FONT_FAMILIES.mono.bold,
    fontSize: TYPOGRAPHY.sizes.xs,
    textTransform: 'uppercase',
    letterSpacing: 0.6,
    color: COLORS.errorText,
    includeFontPadding: false,
  },
  alertNoticeText: {
    fontFamily: FONT_FAMILIES.body.regular,
    fontSize: TYPOGRAPHY.sizes.xs,
    lineHeight: 17,
    color: COLORS.playerGlow,
    includeFontPadding: false,
  },
  alertWarningText: {
    fontFamily: FONT_FAMILIES.body.regular,
    fontSize: TYPOGRAPHY.sizes.xs,
    lineHeight: 17,
    color: COLORS.infoText,
    includeFontPadding: false,
  },
  alertErrorText: {
    fontFamily: FONT_FAMILIES.body.medium,
    fontSize: TYPOGRAPHY.sizes.xs,
    lineHeight: 17,
    color: COLORS.dangerText,
    includeFontPadding: false,
  },
  dismissNoticeBtn: {
    minWidth: 44,
    minHeight: 44,
    paddingHorizontal: SPACING[2],
    alignItems: 'center',
    justifyContent: 'center',
  },
  dismissNoticeText: {
    fontFamily: FONT_FAMILIES.mono.semiBold,
    fontSize: TYPOGRAPHY.sizes.xs,
    color: COLORS.playerGlow,
    textDecorationLine: 'underline',
    includeFontPadding: false,
  },
  summaryCard: {
    padding: SPACING[4],
    borderRadius: RADII.md,
    borderWidth: 1,
    borderColor: COLORS.borderStone,
    backgroundColor: COLORS.hudSurfaceDark,
    gap: SPACING[3],
  },
  summaryCardCompact: {
    padding: SPACING[3],
    gap: SPACING[2],
  },
  summaryHeader: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING[2],
  },
  summaryTitle: {
    fontFamily: FONT_FAMILIES.mono.bold,
    fontSize: TYPOGRAPHY.sizes.xs,
    letterSpacing: 0.9,
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  summaryMeta: {
    fontFamily: FONT_FAMILIES.mono.regular,
    fontSize: TYPOGRAPHY.sizes.xs,
    lineHeight: 17,
    color: COLORS.playerHover,
    includeFontPadding: false,
  },
  summaryGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACING[2],
  },
  summaryStatBox: {
    flexBasis: 150,
    flexGrow: 1,
    paddingVertical: SPACING[2],
    paddingHorizontal: SPACING[3],
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: COLORS.borderStone,
    backgroundColor: COLORS.bgChamber,
    gap: 3,
  },
  summaryStatLabel: {
    fontFamily: FONT_FAMILIES.mono.semiBold,
    fontSize: TYPOGRAPHY.sizes.xs,
    textTransform: 'uppercase',
    letterSpacing: 0.6,
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  summaryStatValue: {
    fontFamily: FONT_FAMILIES.mono.bold,
    fontSize: TYPOGRAPHY.sizes.sm,
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  summaryStatSub: {
    fontFamily: FONT_FAMILIES.mono.regular,
    fontSize: TYPOGRAPHY.sizes.xs,
    color: COLORS.textMuted,
    includeFontPadding: false,
  },
  footerActionsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING[3],
    paddingTop: SPACING[3],
    borderTopWidth: 1,
    borderTopColor: COLORS.borderStone,
  },
  footerSecondaryActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: SPACING[2],
  },
  resetModalFooter: {
    width: '100%',
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'flex-end',
    gap: SPACING[2],
  },
});
