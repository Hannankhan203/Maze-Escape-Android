import React, { useCallback, useMemo, useState } from 'react';
import {
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import Button from '../components/common/Button';
import Modal from '../components/common/Modal';
import SubPageShell from '../components/common/SubPageShell';
import SandboxCollectiblesConfigSection from '../components/sandbox/SandboxCollectiblesConfigSection';
import SandboxEnemyConfigSection from '../components/sandbox/SandboxEnemyConfigSection';
import SandboxEnvironmentalObjectsSection from '../components/sandbox/SandboxEnvironmentalObjectsSection';
import SandboxHidingSpotTestingSection from '../components/sandbox/SandboxHidingSpotTestingSection';
import SandboxPlayerInteractionSection from '../components/sandbox/SandboxPlayerInteractionSection';
import { useKeyboardMetrics } from '../hooks/useKeyboardMetrics';
import {
  ANDROID_SANDBOX_CAPABILITIES,
  SANDBOX_CATEGORIES,
  SANDBOX_CATEGORY_IDS,
  SANDBOX_GLOBAL_LIMITS,
  SANDBOX_PRESETS,
  applySandboxPreset,
  createDefaultSandboxConfig,
  exportSandboxConfigJson,
  getSandboxConfigSummary,
  getSandboxExportFilename,
  importSandboxConfigJson,
  resetSandboxConfig,
  setSandboxAllowFallback,
  setSandboxSeed,
  validateSandboxConfig,
  validateSandboxSeedInput,
} from '../game/sandbox/sandboxConfig';
import { generateFreshSandboxBaseSeed } from '../game/sandbox/sandboxSession';
import {
  ACCESSIBILITY_DEFAULTS,
  COLORS,
  FONT_FAMILIES,
  FONT_WEIGHTS,
  RADII,
  SPACING,
  TYPOGRAPHY,
} from '../theme/tokens';

const PLAYER_TAB_ID = 'player';

const ADDITIVE_PRESET_IDS = new Set([
  'single_instance',
  'dense_test',
  'spread_test',
]);

const SANDBOX_TABS = Object.freeze([
  Object.freeze({
    id: SANDBOX_CATEGORY_IDS.ENEMIES,
    label: 'Enemies',
    shortLabel: 'Enemies',
    supported: true,
  }),
  Object.freeze({
    id: SANDBOX_CATEGORY_IDS.HIDING_SPOTS,
    label: 'Hiding Spots',
    shortLabel: 'Hiding',
    supported: true,
  }),
  Object.freeze({
    id: SANDBOX_CATEGORY_IDS.COLLECTIBLES,
    label: 'Collectibles',
    shortLabel: 'Collectibles',
    supported: true,
  }),
  Object.freeze({
    id: SANDBOX_CATEGORY_IDS.ENVIRONMENTAL_OBJECTS,
    label: 'Environment',
    shortLabel: 'Environment',
    supported: true,
  }),
  Object.freeze({
    id: PLAYER_TAB_ID,
    label: 'Player & Controls',
    shortLabel: 'Player',
    supported: true,
  }),
  Object.freeze({
    id: SANDBOX_CATEGORY_IDS.HAZARDS,
    label: 'Hazards',
    shortLabel: 'Hazards (N/A)',
    supported: false,
  }),
]);

const VALID_TAB_ID_SET = new Set(SANDBOX_TABS.map((tab) => tab.id));

const HAZARDS_CATEGORY_META = SANDBOX_CATEGORIES.find(
  (category) => category.id === SANDBOX_CATEGORY_IDS.HAZARDS
);

const HAZARDS_CAPABILITY =
  ANDROID_SANDBOX_CAPABILITIES?.categories?.[SANDBOX_CATEGORY_IDS.HAZARDS] || {
    supported: false,
    runtimeImplemented: false,
    reason: 'Dynamic facility hazards are not yet implemented in the Android runtime.',
  };

function resolveInitialTab(candidate) {
  return VALID_TAB_ID_SET.has(candidate)
    ? candidate
    : SANDBOX_CATEGORY_IDS.ENEMIES;
}

/**
 * Full-Screen Developer Sandbox Configurator for THE ABYSS (Android).
 *
 * Unifies all P01–P08 Sandbox capabilities into the Start Screen SubPageShell
 * navigation architecture:
 *  - Deterministic seed control + Randomize / Auto modes
 *  - 11 Testing Presets (with replacement confirmation for custom edits)
 *  - JSON Import / Export + Share workflow with strict schema validation
 *  - Category views for Enemies, Hiding Spots (including isolated launch),
 *    Collectibles, Environmental Objects & Interactive Elements, Player & Controls
 *    (read-only mirror + Settings deep-link), and accurate Hazards unsupported notice
 *  - Reset Configuration confirmation + Start / Launch Sandbox session handoff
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
  onOpenSettings = null,
  initialTab = SANDBOX_CATEGORY_IDS.ENEMIES,
  testID = 'developer-sandbox-view',
}) {
  const { stableWidth, stableHeight } = useKeyboardMetrics();
  const isCompact = stableHeight > 0 && stableHeight < 460;
  const useWideLayout = stableWidth >= 760;

  const [internalConfig, setInternalConfig] = useState(() =>
    createDefaultSandboxConfig()
  );
  const [activeTab, setActiveTab] = useState(() => resolveInitialTab(initialTab));
  const [seedDraft, setSeedDraft] = useState(null);
  const [seedValidationError, setSeedValidationError] = useState(null);
  const [statusNotices, setStatusNotices] = useState([]);
  const [localLaunchError, setLocalLaunchError] = useState(null);

  const [isPresetsModalOpen, setIsPresetsModalOpen] = useState(false);
  const [pendingPreset, setPendingPreset] = useState(null);
  const [isJsonModalOpen, setIsJsonModalOpen] = useState(false);
  const [jsonText, setJsonText] = useState('');
  const [jsonFeedback, setJsonFeedback] = useState(null);
  const [pendingImport, setPendingImport] = useState(null);
  const [isResetModalOpen, setIsResetModalOpen] = useState(false);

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

  const activePresetMeta = useMemo(
    () =>
      SANDBOX_PRESETS.find(
        (preset) => preset.id === normalizedConfig.activePreset
      ) || SANDBOX_PRESETS[0],
    [normalizedConfig.activePreset]
  );

  const isBusy = Boolean(isLaunching || isLoadingConfig);
  const isConfigValid = Boolean(
    validation.valid && !seedValidationError && !isBusy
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
      if (!sandboxConfig) {
        setInternalConfig(nextConfig);
      }
      setLocalLaunchError(null);
      if (Array.isArray(sectionNotices) && sectionNotices.length > 0) {
        setStatusNotices(sectionNotices);
      }
      onChangeConfig?.(nextConfig, sectionNotices);
    },
    [sandboxConfig, onChangeConfig]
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
    commitConfigResult(setSandboxSeed(normalizedConfig, nextSeed), [
      `Seed updated to ${nextSeed}.`,
    ]);
  }, [isBusy, normalizedConfig, commitConfigResult]);

  const handleClearSeed = useCallback(() => {
    if (isBusy) return;
    setSeedDraft(null);
    setSeedValidationError(null);
    commitConfigResult(setSandboxSeed(normalizedConfig, null), [
      'Seed reset to Auto (random on launch).',
    ]);
  }, [isBusy, normalizedConfig, commitConfigResult]);

  const applyPresetConfirmed = useCallback(
    (preset) => {
      if (!preset) return;
      setSeedDraft(null);
      setSeedValidationError(null);
      setPendingPreset(null);
      setIsPresetsModalOpen(false);
      const result = applySandboxPreset(normalizedConfig, preset.id);
      const extraNotices = [];
      if (
        preset.id === 'hazard_stress_test' ||
        preset.id === 'minimal_hazards' ||
        preset.id === 'single_entity_test'
      ) {
        extraNotices.push(
          'Note: Dynamic hazards are preserved in schema v1 but inactive on the Android runtime.'
        );
      }
      commitConfigResult(result, extraNotices);
    },
    [normalizedConfig, commitConfigResult]
  );

  const handleSelectPreset = useCallback(
    (preset) => {
      if (isBusy || !preset) return;
      const isAdditive = ADDITIVE_PRESET_IDS.has(preset.id);
      const willOverwriteCustom =
        !isAdditive &&
        (normalizedConfig.customModified ||
          normalizedConfig.activePreset !== 'default');
      if (willOverwriteCustom && normalizedConfig.activePreset !== preset.id) {
        setPendingPreset(preset);
        return;
      }
      applyPresetConfirmed(preset);
    },
    [
      isBusy,
      normalizedConfig.customModified,
      normalizedConfig.activePreset,
      applyPresetConfirmed,
    ]
  );

  const handleToggleAllowFallback = useCallback(() => {
    if (isBusy) return;
    const result = setSandboxAllowFallback(
      normalizedConfig,
      !normalizedConfig.allowPreferenceFallback
    );
    commitConfigResult(result);
  }, [isBusy, normalizedConfig, commitConfigResult]);

  const handleOpenJsonModal = useCallback(() => {
    setJsonText(exportSandboxConfigJson(normalizedConfig));
    setPendingImport(null);
    setJsonFeedback(null);
    setIsJsonModalOpen(true);
  }, [normalizedConfig]);

  const handleCloseJsonModal = useCallback(() => {
    setPendingImport(null);
    setJsonFeedback(null);
    setIsJsonModalOpen(false);
  }, []);

  const handleRefreshExportJson = useCallback(() => {
    setJsonText(exportSandboxConfigJson(normalizedConfig));
    setPendingImport(null);
    setJsonFeedback({
      type: 'success',
      messages: ['Exported current Sandbox configuration to JSON preview.'],
    });
  }, [normalizedConfig]);

  const handleShareJson = useCallback(async () => {
    const payload = exportSandboxConfigJson(normalizedConfig);
    const filename = getSandboxExportFilename(normalizedConfig);
    setJsonText(payload);
    try {
      await Share.share({
        message: payload,
        title: filename,
      });
      setJsonFeedback({
        type: 'success',
        messages: [`Opened system share sheet for "${filename}".`],
      });
    } catch {
      setJsonFeedback({
        type: 'info',
        messages: [
          'System share was cancelled or unavailable. You can select and copy the JSON payload directly below.',
        ],
      });
    }
  }, [normalizedConfig]);

  const handleValidateJsonImport = useCallback(() => {
    const result = importSandboxConfigJson(jsonText, normalizedConfig);
    if (!result.success) {
      setPendingImport(null);
      setJsonFeedback({
        type: 'error',
        messages:
          result.errors?.length > 0
            ? result.errors
            : [result.error || 'Invalid Sandbox JSON configuration.'],
      });
      return;
    }

    const incomingSummary = getSandboxConfigSummary(result.config);
    setPendingImport({
      config: result.config,
      summary: incomingSummary,
      warnings: Array.isArray(result.warnings) ? result.warnings : [],
      notices: Array.isArray(result.notices) ? result.notices : [],
    });
    setJsonFeedback({
      type: 'info',
      messages: [
        'JSON schema validated. Review the summary below and confirm to replace the active configuration.',
      ],
    });
  }, [jsonText, normalizedConfig]);

  const handleConfirmJsonImport = useCallback(() => {
    if (!pendingImport?.config) return;
    const postCheck = validateSandboxConfig(pendingImport.config);
    if (!postCheck.valid) {
      setPendingImport(null);
      setJsonFeedback({
        type: 'error',
        messages: postCheck.errors,
      });
      return;
    }

    setSeedDraft(null);
    setSeedValidationError(null);
    setPendingImport(null);
    setIsJsonModalOpen(false);
    commitConfigResult(
      {
        config: postCheck.config,
        notices: [
          `Imported Sandbox configuration (${
            postCheck.config.seed
              ? `Seed: ${postCheck.config.seed}`
              : 'Seed: Auto'
          }).`,
          ...(pendingImport.notices || []),
        ],
      },
      pendingImport.warnings || []
    );
  }, [pendingImport, commitConfigResult]);

  const handleCancelJsonImport = useCallback(() => {
    setPendingImport(null);
    setJsonFeedback({
      type: 'info',
      messages: ['Import cancelled; active Sandbox configuration was preserved.'],
    });
  }, []);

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

  const handleLaunchWithConfig = useCallback(
    (targetConfig = null) => {
      if (isBusy) return;
      const candidate = targetConfig || normalizedConfig;
      const check = validateSandboxConfig(candidate);
      if (!check.valid || (targetConfig === null && seedValidationError)) {
        setLocalLaunchError(
          check.errors[0] ||
            seedValidationError ||
            'Fix Sandbox configuration errors before launching.'
        );
        return;
      }

      if (!sandboxConfig && targetConfig) {
        setInternalConfig(check.config);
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
    },
    [
      isBusy,
      normalizedConfig,
      seedValidationError,
      sandboxConfig,
      onStartSandbox,
    ]
  );

  const handleOpenDeviceSettings = useCallback(() => {
    if (typeof onOpenSettings === 'function') {
      onOpenSettings('controls');
    }
  }, [onOpenSettings]);

  const seedInputValue =
    seedDraft !== null
      ? seedDraft
      : normalizedConfig.seed !== null && normalizedConfig.seed !== undefined
        ? String(normalizedConfig.seed)
        : '';

  const effectiveLaunchError = launchError || localLaunchError;

  const headerLaunchButton = (
    <Button
      variant="primary"
      size="sm"
      disabled={!isConfigValid}
      onPress={() => handleLaunchWithConfig(null)}
      testID="sandbox-header-launch-btn"
    >
      {isLaunching ? 'Launching…' : 'Launch Sandbox'}
    </Button>
  );

  return (
    <>
      <SubPageShell
        visible={visible}
        title="DEVELOPER SANDBOX"
        subtitle="Configure isolated test levels without affecting Adventure saves or checkpoints"
        onBack={onBackToMenu}
        backLabel="Main Menu"
        backDisabled={isLaunching}
        headerRight={headerLaunchButton}
        maxContentWidth={1120}
        scrollable
        testID={testID}
        backTestID="sandbox-back-to-menu-btn"
        scrollTestID="sandbox-scroll-view"
      >
        {/* Sandbox Mode Distinction & Overview Strip */}
        <View
          style={[styles.overviewCard, isCompact && styles.overviewCardCompact]}
          testID="sandbox-overview-card"
        >
          <View style={styles.overviewTopRow}>
            <View style={styles.overviewIdentity}>
              <View style={styles.sandboxBadge}>
                <Text style={styles.sandboxBadgeText}>SANDBOX TESTING MODE</Text>
              </View>
              <Text style={styles.overviewHint}>
                Bypasses account auth gate, Adventure saves, and campaign
                checkpoints.
              </Text>
            </View>

            <View style={styles.overviewActions}>
              <Button
                variant="secondary"
                size="sm"
                disabled={isBusy}
                onPress={() => setIsPresetsModalOpen(true)}
                testID="sandbox-open-presets-btn"
              >
                {`Preset: ${activePresetMeta.label}`}
              </Button>
              <Button
                variant="secondary"
                size="sm"
                disabled={isBusy}
                onPress={handleOpenJsonModal}
                testID="sandbox-open-json-btn"
              >
                Import / Export JSON
              </Button>
              <Button
                variant="danger"
                size="sm"
                disabled={isBusy}
                onPress={() => setIsResetModalOpen(true)}
                testID="sandbox-open-reset-btn"
              >
                Reset Defaults
              </Button>
            </View>
          </View>

          <View style={styles.overviewMetricsRow}>
            <View style={styles.metricPill}>
              <Text style={styles.metricPillLabel}>Seed</Text>
              <Text style={styles.metricPillValue} testID="sandbox-status-seed">
                {normalizedConfig.seed
                  ? `Locked ${normalizedConfig.seed}`
                  : 'Auto (Random)'}
              </Text>
            </View>

            <View style={styles.metricPill}>
              <Text style={styles.metricPillLabel}>Items</Text>
              <Text style={styles.metricPillValue}>
                {summary.totalEnabled}/{summary.totalItems} active
              </Text>
            </View>

            <View style={styles.metricPill}>
              <Text style={styles.metricPillLabel}>Explicit Spawns</Text>
              <Text style={styles.metricPillValue}>
                {summary.totalConfiguredSpawnCount}/
                {SANDBOX_GLOBAL_LIMITS.maxTotalSpawnableEntities}
              </Text>
            </View>

            <View style={styles.metricPill}>
              <Text style={styles.metricPillLabel}>Exit Gate</Text>
              <Text
                style={[
                  styles.metricPillValue,
                  summary.objectivesEnabled
                    ? styles.metricValueAmber
                    : styles.metricValueCyan,
                ]}
              >
                {summary.objectivesEnabled ? 'Keycard Locked' : 'Unlocked'}
              </Text>
            </View>

            {normalizedConfig.customModified ? (
              <View style={[styles.metricPill, styles.metricPillAmber]}>
                <Text style={styles.metricValueAmber}>Modified</Text>
              </View>
            ) : null}
          </View>
        </View>

        {/* Seed & Fallback Control Row */}
        <View
          style={[
            styles.controlsRow,
            useWideLayout && styles.controlsRowWide,
          ]}
        >
          <View style={[styles.controlCard, useWideLayout && styles.controlCardWide]}>
            <View style={styles.controlCardHeader}>
              <Text style={styles.controlCardTitle}>Deterministic Seed</Text>
              <Text style={styles.controlCardHint}>
                1–2,147,483,647 or empty for Auto
              </Text>
            </View>

            <View style={styles.seedInputRow}>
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
                Randomize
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
                Auto
              </Button>
            </View>

            {seedValidationError ? (
              <Text
                style={styles.inlineErrorText}
                testID="sandbox-seed-error"
              >
                {seedValidationError}
              </Text>
            ) : null}
          </View>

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
              styles.controlCard,
              styles.fallbackCard,
              useWideLayout && styles.controlCardNarrowSide,
              pressed && !isBusy && styles.fallbackCardPressed,
            ]}
          >
            <View style={styles.fallbackCardCopy}>
              <Text style={styles.controlCardTitle}>
                Allow Preference Fallback
              </Text>
              <Text style={styles.controlCardDesc}>
                {normalizedConfig.allowPreferenceFallback
                  ? 'Enabled: falls back to valid safe cells when preferred cells are full.'
                  : 'Off (Strict): preferred cells only; omits spawns if unavailable.'}
              </Text>
            </View>
            <View
              style={[
                styles.switchBadge,
                normalizedConfig.allowPreferenceFallback
                  ? styles.switchBadgeOn
                  : styles.switchBadgeOff,
              ]}
            >
              <Text
                style={[
                  styles.switchBadgeText,
                  normalizedConfig.allowPreferenceFallback
                    ? styles.switchBadgeTextOn
                    : styles.switchBadgeTextOff,
                ]}
              >
                {normalizedConfig.allowPreferenceFallback ? 'ON' : 'OFF'}
              </Text>
            </View>
          </Pressable>
        </View>

        {/* Global Notices / Warnings / Launch Errors */}
        {effectiveLaunchError ? (
          <View
            style={[styles.callout, styles.calloutError]}
            testID="sandbox-launch-error"
          >
            <Text style={styles.calloutErrorTitle}>Launch Blocked</Text>
            <Text style={styles.calloutErrorText}>{effectiveLaunchError}</Text>
          </View>
        ) : null}

        {validation.errors.length > 0 ? (
          <View
            style={[styles.callout, styles.calloutError]}
            testID="sandbox-validation-errors"
          >
            <Text style={styles.calloutErrorTitle}>Configuration Errors</Text>
            {validation.errors.map((err, idx) => (
              <Text key={`val-err-${idx}`} style={styles.calloutErrorText}>
                {err}
              </Text>
            ))}
          </View>
        ) : null}

        {validation.warnings.length > 0 ? (
          <View
            style={[styles.callout, styles.calloutWarning]}
            testID="sandbox-validation-warnings"
          >
            <Text style={styles.calloutWarningTitle}>Warnings</Text>
            {validation.warnings.map((warn, idx) => (
              <Text key={`val-warn-${idx}`} style={styles.calloutWarningText}>
                {warn}
              </Text>
            ))}
          </View>
        ) : null}

        {statusNotices.length > 0 ? (
          <View
            style={[styles.callout, styles.calloutInfo]}
            testID="sandbox-status-notices"
          >
            <View style={styles.calloutHeaderRow}>
              <Text style={styles.calloutInfoTitle}>Configuration Notice</Text>
              <Pressable
                onPress={() => setStatusNotices([])}
                hitSlop={6}
                accessibilityRole="button"
                accessibilityLabel="Dismiss configuration notices"
              >
                <Text style={styles.dismissNoticeText}>Dismiss</Text>
              </Pressable>
            </View>
            {statusNotices.map((msg, idx) => (
              <Text key={`notice-${idx}`} style={styles.calloutInfoText}>
                {msg}
              </Text>
            ))}
          </View>
        ) : null}

        {/* Category Navigation Tabs */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.tabsBarContent}
          style={styles.tabsBar}
          testID="sandbox-category-tabs"
        >
          {SANDBOX_TABS.map((tab) => {
            const selected = activeTab === tab.id;
            const catSummary = summary.byCategory[tab.id];
            const countLabel = !tab.supported
              ? 'Unsupported'
              : catSummary
                ? `${catSummary.enabledCount}/${catSummary.totalCount}`
                : 'Settings';

            return (
              <Pressable
                key={tab.id}
                onPress={() => setActiveTab(tab.id)}
                accessibilityRole="tab"
                accessibilityState={{ selected }}
                accessibilityLabel={`${tab.label} tab (${countLabel})`}
                testID={`sandbox-tab-${tab.id}`}
                style={({ pressed }) => [
                  styles.tabButton,
                  selected && styles.tabButtonSelected,
                  !tab.supported && styles.tabButtonMuted,
                  pressed && !selected && styles.tabButtonPressed,
                ]}
              >
                <Text
                  style={[
                    styles.tabLabel,
                    selected && styles.tabLabelSelected,
                    !tab.supported && styles.tabLabelMuted,
                  ]}
                >
                  {isCompact ? tab.shortLabel : tab.label}
                </Text>
                <View
                  style={[
                    styles.tabCountBadge,
                    selected && styles.tabCountBadgeSelected,
                    !tab.supported && styles.tabCountBadgeUnsupported,
                  ]}
                >
                  <Text
                    style={[
                      styles.tabCountText,
                      selected && styles.tabCountTextSelected,
                      !tab.supported && styles.tabCountTextUnsupported,
                    ]}
                  >
                    {countLabel}
                  </Text>
                </View>
              </Pressable>
            );
          })}
        </ScrollView>

        {/* Active Category Content */}
        {isLoadingConfig && !sandboxConfig ? (
          <View
            style={styles.loadingCard}
            testID="sandbox-loading-state"
          >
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
            {activeTab === SANDBOX_CATEGORY_IDS.ENEMIES ? (
              <SandboxEnemyConfigSection
                sandboxConfig={normalizedConfig}
                onChangeConfig={handleChildSectionChange}
                disabled={isBusy}
                loading={isLoadingConfig}
                showFallbackToggle={false}
              />
            ) : null}

            {activeTab === SANDBOX_CATEGORY_IDS.HIDING_SPOTS ? (
              <SandboxHidingSpotTestingSection
                sandboxConfig={normalizedConfig}
                onChangeConfig={handleChildSectionChange}
                onLaunchIsolatedTest={(preparedConfig) =>
                  handleLaunchWithConfig(preparedConfig)
                }
                disabled={isBusy}
                loading={isLoadingConfig}
                showFallbackToggle={false}
              />
            ) : null}

            {activeTab === SANDBOX_CATEGORY_IDS.COLLECTIBLES ? (
              <SandboxCollectiblesConfigSection
                sandboxConfig={normalizedConfig}
                onChangeConfig={handleChildSectionChange}
                disabled={isBusy}
                loading={isLoadingConfig}
                showFallbackToggle={false}
              />
            ) : null}

            {activeTab === SANDBOX_CATEGORY_IDS.ENVIRONMENTAL_OBJECTS ? (
              <SandboxEnvironmentalObjectsSection
                sandboxConfig={normalizedConfig}
                onChangeConfig={handleChildSectionChange}
                disabled={isBusy}
                loading={isLoadingConfig}
                showFallbackToggle={false}
              />
            ) : null}

            {activeTab === PLAYER_TAB_ID ? (
              <SandboxPlayerInteractionSection
                disabled={isBusy}
                loading={isLoadingConfig}
                onOpenSettings={handleOpenDeviceSettings}
              />
            ) : null}

            {activeTab === SANDBOX_CATEGORY_IDS.HAZARDS ? (
              <View
                style={styles.hazardsContainer}
                testID="sandbox-hazards-unsupported-panel"
              >
                <View style={[styles.callout, styles.calloutWarning]}>
                  <Text style={styles.calloutWarningTitle}>
                    Dynamic Facility Hazards — Not Available on Android
                  </Text>
                  <Text style={styles.calloutWarningText}>
                    {HAZARDS_CAPABILITY.reason} Hazard entries are retained in
                    Schema v1 for Web JSON import/export compatibility, and no
                    lethal hazards spawn in the Android 3D engine.
                  </Text>
                  <Text style={styles.calloutWarningText}>
                    To inspect non-lethal floor grates, wiring, ducts, and pipe
                    fixtures visually, configure Safe Hazard Decoy Fixtures in
                    the Environment tab.
                  </Text>
                  <View style={styles.hazardsActionRow}>
                    <Button
                      variant="secondary"
                      size="sm"
                      onPress={() =>
                        setActiveTab(SANDBOX_CATEGORY_IDS.ENVIRONMENTAL_OBJECTS)
                      }
                      testID="sandbox-hazards-goto-env-btn"
                    >
                      Open Environment Decoys
                    </Button>
                  </View>
                </View>

                <View style={styles.hazardsCatalogCard}>
                  <Text style={styles.hazardsCatalogTitle}>
                    Schema v1 Hazard Catalog (Read-Only Reference)
                  </Text>
                  <View style={styles.hazardsList}>
                    {(HAZARDS_CATEGORY_META?.items || []).map((hazard) => (
                      <View
                        key={hazard.id}
                        style={styles.hazardRow}
                        testID={`sandbox-hazard-readonly-${hazard.id}`}
                      >
                        <View style={styles.hazardRowCopy}>
                          <Text style={styles.hazardRowTitle}>
                            {hazard.label}
                          </Text>
                          <Text style={styles.hazardRowDesc}>
                            {hazard.description}
                          </Text>
                        </View>
                        <View style={styles.unsupportedTag}>
                          <Text style={styles.unsupportedTagText}>
                            Unsupported
                          </Text>
                        </View>
                      </View>
                    ))}
                  </View>
                </View>
              </View>
            ) : null}
          </View>
        )}

        {/* Active Configuration Summary & Footer Launch Bar */}
        <View
          style={styles.summaryFooterCard}
          testID="sandbox-summary-footer"
        >
          <View style={styles.summaryGrid}>
            {SANDBOX_CATEGORIES.map((cat) => {
              const catSummary = summary.byCategory[cat.id];
              const isSupported = cat.supportedOnAndroid !== false;
              return (
                <View
                  key={cat.id}
                  style={styles.summaryStatBox}
                  testID={`sandbox-summary-${cat.id}`}
                >
                  <Text style={styles.summaryStatLabel}>
                    {cat.shortLabel}
                    {!isSupported ? ' (Inactive)' : ''}
                  </Text>
                  <Text style={styles.summaryStatValue}>
                    {catSummary.enabledCount}/{catSummary.totalCount}
                  </Text>
                  <Text style={styles.summaryStatSub}>
                    {catSummary.explicitSpawnTotal} explicit
                  </Text>
                </View>
              );
            })}
          </View>

          <View style={styles.footerActionsRow}>
            <View style={styles.footerSecondaryActions}>
              <Button
                variant="danger"
                size="md"
                disabled={isBusy}
                onPress={() => setIsResetModalOpen(true)}
                testID="sandbox-footer-reset-btn"
              >
                Reset Configuration
              </Button>
              {typeof onBackToMenu === 'function' ? (
                <Button
                  variant="secondary"
                  size="md"
                  disabled={isLaunching}
                  onPress={onBackToMenu}
                  testID="sandbox-footer-menu-btn"
                >
                  Main Menu
                </Button>
              ) : null}
            </View>

            <Button
              variant="primary"
              size="lg"
              disabled={!isConfigValid}
              onPress={() => handleLaunchWithConfig(null)}
              testID="sandbox-start-test-btn"
            >
              {isLaunching ? 'Launching Sandbox…' : 'Launch Sandbox'}
            </Button>
          </View>
        </View>
      </SubPageShell>

      {/* Testing Presets Selection Modal */}
      <Modal
        visible={visible && isPresetsModalOpen}
        onClose={() => {
          setPendingPreset(null);
          setIsPresetsModalOpen(false);
        }}
        title="SANDBOX PRESETS"
        subtitle={
          pendingPreset
            ? `Applying "${pendingPreset.label}" will replace your custom Sandbox settings.`
            : 'Choose a baseline or stress-test preset (preserves pinned seed unless additive)'
        }
        size="lg"
        testID="sandbox-presets-modal"
      >
        {pendingPreset ? (
          <View style={styles.confirmBox} testID="sandbox-preset-confirm">
            <Text style={styles.confirmTitle}>
              Replace Current Configuration?
            </Text>
            <Text style={styles.confirmCopy}>
              Applying {pendingPreset.label} will replace your customized
              Sandbox toggles and quantities. Your current pinned seed (
              {normalizedConfig.seed ?? 'Auto'}) is preserved.
            </Text>
            <View style={styles.confirmActions}>
              <Button
                variant="secondary"
                size="sm"
                onPress={() => setPendingPreset(null)}
                testID="sandbox-preset-cancel-btn"
              >
                Cancel
              </Button>
              <Button
                variant="primary"
                size="sm"
                onPress={() => applyPresetConfirmed(pendingPreset)}
                testID="sandbox-preset-confirm-btn"
              >
                Apply Preset
              </Button>
            </View>
          </View>
        ) : (
          <View style={styles.modalList}>
            {SANDBOX_PRESETS.map((preset) => {
              const isSelected =
                normalizedConfig.activePreset === preset.id &&
                !normalizedConfig.customModified;
              const isAdditive = ADDITIVE_PRESET_IDS.has(preset.id);
              return (
                <Pressable
                  key={preset.id}
                  onPress={() => handleSelectPreset(preset)}
                  accessibilityRole="button"
                  accessibilityState={{ selected: isSelected }}
                  testID={`sandbox-preset-option-${preset.id}`}
                  style={({ pressed }) => [
                    styles.presetRow,
                    isSelected && styles.presetRowSelected,
                    pressed && !isSelected && styles.presetRowPressed,
                  ]}
                >
                  <View style={styles.presetRowCopy}>
                    <View style={styles.presetRowHeader}>
                      <Text
                        style={[
                          styles.presetRowTitle,
                          isSelected && styles.presetRowTitleSelected,
                        ]}
                      >
                        {preset.label}
                      </Text>
                      {isAdditive ? (
                        <View style={styles.statusTagCyan}>
                          <Text style={styles.statusTagCyanText}>Modifier</Text>
                        </View>
                      ) : null}
                      {isSelected ? (
                        <View style={styles.statusTagAmber}>
                          <Text style={styles.statusTagAmberText}>Active</Text>
                        </View>
                      ) : null}
                    </View>
                    <Text style={styles.presetRowDesc}>
                      {preset.description}
                    </Text>
                  </View>
                </Pressable>
              );
            })}
          </View>
        )}
      </Modal>

      {/* JSON Import / Export Modal */}
      <Modal
        visible={visible && isJsonModalOpen}
        onClose={handleCloseJsonModal}
        title="IMPORT / EXPORT JSON"
        subtitle={`Schema v${normalizedConfig.version} · Portable Sandbox Configuration`}
        size="lg"
        testID="sandbox-json-modal"
      >
        <View style={styles.jsonModalBody}>
          <View style={styles.jsonActionRow}>
            <Button
              variant="secondary"
              size="sm"
              onPress={handleRefreshExportJson}
              testID="sandbox-json-export-btn"
            >
              Export Current
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onPress={handleShareJson}
              testID="sandbox-json-share-btn"
            >
              Share / Save JSON
            </Button>
            <Button
              variant="primary"
              size="sm"
              onPress={handleValidateJsonImport}
              testID="sandbox-json-import-btn"
            >
              Validate &amp; Import
            </Button>
          </View>

          <Text style={styles.jsonInputLabel}>
            Copy exported JSON or paste a valid Schema v1 payload below:
          </Text>
          <TextInput
            value={jsonText}
            onChangeText={(text) => {
              setJsonText(text);
              if (pendingImport) {
                setPendingImport(null);
              }
            }}
            multiline
            selectTextOnFocus
            autoCapitalize="none"
            autoCorrect={false}
            textAlignVertical="top"
            placeholder="Paste Sandbox JSON configuration here..."
            placeholderTextColor={COLORS.textPlaceholder}
            accessibilityLabel="Sandbox Configuration JSON"
            testID="sandbox-json-input"
            style={styles.jsonTextInput}
          />

          {pendingImport ? (
            <View
              style={styles.confirmBox}
              testID="sandbox-json-import-confirm"
            >
              <Text style={styles.confirmTitle}>
                Replace Active Sandbox Configuration?
              </Text>
              <Text style={styles.confirmCopy}>
                Seed:{' '}
                {pendingImport.config.seed
                  ? `Locked (${pendingImport.config.seed})`
                  : 'Auto'}{' '}
                · Enabled: {pendingImport.summary.totalEnabled}/
                {pendingImport.summary.totalItems} · Explicit Spawns:{' '}
                {pendingImport.summary.totalConfiguredSpawnCount} · Exit Gate:{' '}
                {pendingImport.summary.objectivesEnabled
                  ? 'Keycard Locked'
                  : 'Unlocked'}
              </Text>
              {pendingImport.warnings.length > 0 ? (
                <Text style={styles.calloutWarningText}>
                  {pendingImport.warnings.join(' ')}
                </Text>
              ) : null}
              <View style={styles.confirmActions}>
                <Button
                  variant="secondary"
                  size="sm"
                  onPress={handleCancelJsonImport}
                  testID="sandbox-json-cancel-confirm-btn"
                >
                  Cancel
                </Button>
                <Button
                  variant="primary"
                  size="sm"
                  onPress={handleConfirmJsonImport}
                  testID="sandbox-json-apply-confirm-btn"
                >
                  Confirm &amp; Apply
                </Button>
              </View>
            </View>
          ) : null}

          {jsonFeedback ? (
            <View
              style={[
                styles.callout,
                jsonFeedback.type === 'error'
                  ? styles.calloutError
                  : jsonFeedback.type === 'success'
                    ? styles.calloutInfo
                    : styles.calloutWarning,
              ]}
              testID="sandbox-json-feedback"
            >
              {jsonFeedback.messages.map((msg, idx) => (
                <Text
                  key={`json-fb-${idx}`}
                  style={
                    jsonFeedback.type === 'error'
                      ? styles.calloutErrorText
                      : jsonFeedback.type === 'success'
                        ? styles.calloutInfoText
                        : styles.calloutWarningText
                  }
                >
                  {msg}
                </Text>
              ))}
            </View>
          ) : null}
        </View>
      </Modal>

      {/* Reset Configuration Confirmation Modal */}
      <Modal
        visible={visible && isResetModalOpen}
        onClose={() => setIsResetModalOpen(false)}
        title="RESET SANDBOX CONFIGURATION"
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
              Reset Defaults
            </Button>
          </View>
        }
      >
        <View style={[styles.callout, styles.calloutError]}>
          <Text style={styles.calloutErrorTitle}>Confirm Reset</Text>
          <Text style={styles.calloutErrorText}>
            This resets your saved Sandbox seed, category toggles, quantities,
            and placement preferences back to the default baseline. Adventure
            saves and settings are unaffected.
          </Text>
        </View>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  overviewCard: {
    padding: SPACING[3],
    borderRadius: RADII.md,
    borderWidth: 1,
    borderColor: COLORS.borderStone,
    backgroundColor: COLORS.bgRecessed,
    gap: SPACING[3],
  },
  overviewCardCompact: {
    padding: SPACING[2],
    gap: SPACING[2],
  },
  overviewTopRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING[2],
  },
  overviewIdentity: {
    flex: 1,
    minWidth: 220,
    gap: 5,
  },
  sandboxBadge: {
    alignSelf: 'flex-start',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: RADII.xs,
    borderWidth: 1,
    borderColor: COLORS.borderAmber,
    backgroundColor: COLORS.warningBg,
  },
  sandboxBadgeText: {
    fontFamily: FONT_FAMILIES.mono.bold,
    fontSize: 10.5,
    letterSpacing: 0.7,
    color: COLORS.player,
    includeFontPadding: false,
  },
  overviewHint: {
    fontFamily: FONT_FAMILIES.body.regular,
    fontSize: 12,
    lineHeight: 16,
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  overviewActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: SPACING[2],
  },
  overviewMetricsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: SPACING[2],
    paddingTop: SPACING[2],
    borderTopWidth: 1,
    borderTopColor: COLORS.borderStone,
  },
  metricPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: RADII.xs,
    borderWidth: 1,
    borderColor: COLORS.borderStone,
    backgroundColor: COLORS.bgChamber,
  },
  metricPillAmber: {
    borderColor: COLORS.borderAmber,
    backgroundColor: COLORS.warningBg,
  },
  metricPillLabel: {
    fontFamily: FONT_FAMILIES.mono.regular,
    fontSize: 11,
    color: COLORS.textMuted,
    includeFontPadding: false,
  },
  metricPillValue: {
    fontFamily: FONT_FAMILIES.mono.semiBold,
    fontSize: 11,
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  metricValueAmber: {
    fontFamily: FONT_FAMILIES.mono.semiBold,
    fontSize: 11,
    color: COLORS.player,
    includeFontPadding: false,
  },
  metricValueCyan: {
    color: COLORS.shardGlow,
  },
  controlsRow: {
    gap: SPACING[3],
  },
  controlsRowWide: {
    flexDirection: 'row',
    alignItems: 'stretch',
  },
  controlCard: {
    padding: SPACING[3],
    borderRadius: RADII.md,
    borderWidth: 1,
    borderColor: COLORS.borderStone,
    backgroundColor: COLORS.bgElevated,
    gap: SPACING[2],
  },
  controlCardWide: {
    flex: 1.15,
    minWidth: 0,
  },
  controlCardNarrowSide: {
    flex: 1,
    minWidth: 0,
  },
  controlCardHeader: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING[2],
  },
  controlCardTitle: {
    fontFamily: FONT_FAMILIES.body.semiBold,
    fontSize: TYPOGRAPHY.sizes.sm,
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  controlCardHint: {
    fontFamily: FONT_FAMILIES.mono.regular,
    fontSize: 11,
    color: COLORS.textMuted,
    includeFontPadding: false,
  },
  controlCardDesc: {
    fontFamily: FONT_FAMILIES.body.regular,
    fontSize: 12,
    lineHeight: 16,
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  seedInputRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: SPACING[2],
  },
  seedInput: {
    flex: 1,
    minWidth: 130,
    height: 40,
    paddingHorizontal: SPACING[3],
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: COLORS.borderStone,
    backgroundColor: COLORS.bgChamber,
    fontFamily: FONT_FAMILIES.mono.semiBold,
    fontSize: 13.5,
    color: COLORS.textPrimary,
  },
  seedInputError: {
    borderColor: COLORS.danger,
  },
  inlineErrorText: {
    fontFamily: FONT_FAMILIES.body.medium,
    fontSize: 12,
    color: COLORS.errorText,
    includeFontPadding: false,
  },
  fallbackCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING[3],
  },
  fallbackCardPressed: {
    borderColor: COLORS.borderActive,
    backgroundColor: COLORS.bgElevatedHover,
  },
  fallbackCardCopy: {
    flex: 1,
    minWidth: 0,
    gap: 4,
  },
  switchBadge: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: RADII.full,
    borderWidth: 1,
    flexShrink: 0,
  },
  switchBadgeOn: {
    borderColor: COLORS.player,
    backgroundColor: 'rgba(245, 158, 11, 0.2)',
  },
  switchBadgeOff: {
    borderColor: COLORS.borderStone,
    backgroundColor: COLORS.bgChamber,
  },
  switchBadgeText: {
    fontFamily: FONT_FAMILIES.mono.bold,
    fontSize: 11,
    includeFontPadding: false,
  },
  switchBadgeTextOn: {
    color: COLORS.player,
  },
  switchBadgeTextOff: {
    color: COLORS.textMuted,
  },
  callout: {
    padding: SPACING[3],
    borderRadius: RADII.sm,
    borderWidth: 1,
    gap: 5,
  },
  calloutHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING[2],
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
  calloutErrorTitle: {
    fontFamily: FONT_FAMILIES.mono.semiBold,
    fontSize: 12,
    color: COLORS.errorText,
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
  dismissNoticeText: {
    fontFamily: FONT_FAMILIES.mono.semiBold,
    fontSize: 11,
    color: COLORS.infoText,
    textDecorationLine: 'underline',
    includeFontPadding: false,
  },
  tabsBar: {
    flexGrow: 0,
  },
  tabsBarContent: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING[2],
    paddingVertical: 2,
  },
  tabButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minHeight: ACCESSIBILITY_DEFAULTS.minTouchTarget,
    paddingHorizontal: SPACING[3],
    paddingVertical: SPACING[2],
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: COLORS.borderStone,
    backgroundColor: COLORS.bgRecessed,
  },
  tabButtonSelected: {
    borderColor: COLORS.player,
    backgroundColor: 'rgba(245, 158, 11, 0.12)',
  },
  tabButtonMuted: {
    opacity: 0.85,
  },
  tabButtonPressed: {
    borderColor: COLORS.borderActive,
    backgroundColor: COLORS.bgElevated,
  },
  tabLabel: {
    fontFamily: FONT_FAMILIES.body.semiBold,
    fontSize: 13,
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  tabLabelSelected: {
    color: COLORS.player,
  },
  tabLabelMuted: {
    color: COLORS.textMuted,
  },
  tabCountBadge: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: RADII.xs,
    borderWidth: 1,
    borderColor: COLORS.borderStone,
    backgroundColor: COLORS.bgChamber,
  },
  tabCountBadgeSelected: {
    borderColor: COLORS.borderAmber,
    backgroundColor: COLORS.warningBg,
  },
  tabCountBadgeUnsupported: {
    borderColor: COLORS.warningBorder,
    backgroundColor: COLORS.warningBg,
  },
  tabCountText: {
    fontFamily: FONT_FAMILIES.mono.semiBold,
    fontSize: 10.5,
    color: COLORS.textMuted,
    includeFontPadding: false,
  },
  tabCountTextSelected: {
    color: COLORS.player,
  },
  tabCountTextUnsupported: {
    color: COLORS.warningText,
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
  hazardsContainer: {
    gap: SPACING[3],
  },
  hazardsActionRow: {
    marginTop: 6,
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  hazardsCatalogCard: {
    padding: SPACING[3],
    borderRadius: RADII.md,
    borderWidth: 1,
    borderColor: COLORS.borderStone,
    backgroundColor: COLORS.bgRecessed,
    gap: SPACING[3],
  },
  hazardsCatalogTitle: {
    fontFamily: FONT_FAMILIES.mono.semiBold,
    fontSize: TYPOGRAPHY.sizes.xs,
    letterSpacing: 0.7,
    textTransform: 'uppercase',
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  hazardsList: {
    gap: SPACING[2],
  },
  hazardRow: {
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
  hazardRowCopy: {
    flex: 1,
    minWidth: 0,
    gap: 3,
  },
  hazardRowTitle: {
    fontFamily: FONT_FAMILIES.body.semiBold,
    fontSize: 13.5,
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  hazardRowDesc: {
    fontFamily: FONT_FAMILIES.body.regular,
    fontSize: 12,
    lineHeight: 16,
    color: COLORS.textMuted,
    includeFontPadding: false,
  },
  unsupportedTag: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: RADII.xs,
    borderWidth: 1,
    borderColor: COLORS.warningBorder,
    backgroundColor: COLORS.warningBg,
    flexShrink: 0,
  },
  unsupportedTagText: {
    fontFamily: FONT_FAMILIES.mono.semiBold,
    fontSize: 10.5,
    color: COLORS.warningText,
    includeFontPadding: false,
  },
  summaryFooterCard: {
    padding: SPACING[3],
    borderRadius: RADII.md,
    borderWidth: 1,
    borderColor: COLORS.borderStone,
    backgroundColor: COLORS.bgRecessed,
    gap: SPACING[3],
  },
  summaryGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACING[2],
  },
  summaryStatBox: {
    flexBasis: 135,
    flexGrow: 1,
    padding: SPACING[2],
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: COLORS.borderStone,
    backgroundColor: COLORS.bgChamber,
    gap: 3,
  },
  summaryStatLabel: {
    fontFamily: FONT_FAMILIES.mono.semiBold,
    fontSize: 11,
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  summaryStatValue: {
    fontFamily: FONT_FAMILIES.display.bold,
    fontWeight: FONT_WEIGHTS.bold,
    fontSize: TYPOGRAPHY.sizes.base,
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  summaryStatSub: {
    fontFamily: FONT_FAMILIES.mono.regular,
    fontSize: 11,
    color: COLORS.textMuted,
    includeFontPadding: false,
  },
  footerActionsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING[3],
    paddingTop: SPACING[2],
    borderTopWidth: 1,
    borderTopColor: COLORS.borderStone,
  },
  footerSecondaryActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: SPACING[2],
  },
  modalList: {
    gap: SPACING[2],
  },
  presetRow: {
    padding: SPACING[3],
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: COLORS.borderStone,
    backgroundColor: COLORS.bgChamber,
  },
  presetRowSelected: {
    borderColor: COLORS.player,
    backgroundColor: 'rgba(245, 158, 11, 0.1)',
  },
  presetRowPressed: {
    borderColor: COLORS.borderActive,
    backgroundColor: COLORS.bgElevatedHover,
  },
  presetRowCopy: {
    gap: 4,
  },
  presetRowHeader: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: SPACING[2],
  },
  presetRowTitle: {
    fontFamily: FONT_FAMILIES.display.semiBold,
    fontWeight: FONT_WEIGHTS.semiBold,
    fontSize: 14,
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  presetRowTitleSelected: {
    color: COLORS.player,
  },
  presetRowDesc: {
    fontFamily: FONT_FAMILIES.body.regular,
    fontSize: 12,
    lineHeight: 17,
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  statusTagAmber: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: RADII.xs,
    borderWidth: 1,
    borderColor: COLORS.borderAmber,
    backgroundColor: COLORS.warningBg,
  },
  statusTagAmberText: {
    fontFamily: FONT_FAMILIES.mono.semiBold,
    fontSize: 10,
    color: COLORS.player,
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
    fontSize: 10,
    color: COLORS.shardGlow,
    includeFontPadding: false,
  },
  confirmBox: {
    padding: SPACING[3],
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: COLORS.warningBorder,
    backgroundColor: COLORS.warningBg,
    gap: SPACING[2],
  },
  confirmTitle: {
    fontFamily: FONT_FAMILIES.mono.semiBold,
    fontSize: 12.5,
    color: COLORS.warningText,
    includeFontPadding: false,
  },
  confirmCopy: {
    fontFamily: FONT_FAMILIES.body.regular,
    fontSize: 12.5,
    lineHeight: 17,
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  confirmActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'flex-end',
    gap: SPACING[2],
    marginTop: 4,
  },
  jsonModalBody: {
    gap: SPACING[3],
  },
  jsonActionRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: SPACING[2],
  },
  jsonInputLabel: {
    fontFamily: FONT_FAMILIES.mono.regular,
    fontSize: 11.5,
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  jsonTextInput: {
    minHeight: 180,
    maxHeight: 280,
    padding: SPACING[3],
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: COLORS.borderStone,
    backgroundColor: COLORS.bgChamber,
    fontFamily: FONT_FAMILIES.mono.regular,
    fontSize: 11.5,
    lineHeight: 16,
    color: COLORS.textPrimary,
  },
  resetModalFooter: {
    width: '100%',
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'flex-end',
    gap: SPACING[2],
  },
});
