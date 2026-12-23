import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  useWindowDimensions,
} from 'react-native';
import Modal from '../common/Modal';
import Button from '../common/Button';
import { SANDBOX_CATEGORIES } from '../../game/sandbox/sandboxConfig';
import { generateLiveVerificationReport } from '../../game/sandbox/sandboxDiagnostics';
import {
  COLORS,
  FONT_FAMILIES,
  FONT_WEIGHTS,
  RADII,
  SPACING,
  TYPOGRAPHY,
} from '../../theme/tokens';

const DIAGNOSTICS_TABS = Object.freeze([
  { id: 'summary', label: 'Generation Summary' },
  { id: 'comparison', label: 'Requested vs Actual' },
  { id: 'verification', label: 'Rule Verification' },
  { id: 'inspector', label: 'Live Entity Inspector' },
]);

const CATEGORY_SUMMARY_META = Object.freeze([
  { key: 'hazards', label: 'Hazards' },
  { key: 'collectibles', label: 'Collectibles' },
  { key: 'keycards', label: 'Keycards' },
  { key: 'hidingSpots', label: 'Hiding Spots' },
  { key: 'enemies', label: 'Enemies' },
  { key: 'environmentalProps', label: 'Environmental Props' },
]);

const LIVE_REFRESH_INTERVAL_MS = 1500;

function getStatusPalette(status) {
  switch (String(status || '').toUpperCase()) {
    case 'PASS':
    case 'OK':
    case 'MATCHED':
    case 'ACTIVE':
    case 'ENABLED':
      return {
        bg: COLORS.successBg,
        border: COLORS.successBorder,
        text: COLORS.successText,
      };
    case 'FAIL':
    case 'FAILED':
    case 'MISSING':
    case 'COMPROMISED':
      return {
        bg: COLORS.errorBg,
        border: COLORS.errorBorder,
        text: COLORS.errorText,
      };
    case 'WARNING':
    case 'PARTIAL':
    case 'FALLBACK':
    case 'OFFSET':
    case 'OCCUPIED':
    case 'INCAPACITATED':
      return {
        bg: COLORS.warningBg,
        border: COLORS.warningBorder,
        text: COLORS.warningText,
      };
    case 'UNAVAILABLE':
    case 'SCENE_UNLOADED':
    case 'COLLECTED':
    case 'ZERO_QTY':
    case 'DISABLED':
    default:
      return {
        bg: 'rgba(148, 163, 184, 0.12)',
        border: COLORS.borderStone,
        text: COLORS.textSecondary,
      };
  }
}

function formatStateKey(key) {
  return String(key || '')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

function formatStateValue(val) {
  if (val === null || val === undefined || val === '') return 'Unavailable';
  if (typeof val === 'boolean') return val ? 'Yes' : 'No';
  if (typeof val === 'number') return String(val);
  if (typeof val === 'string') {
    return val.replace(/[_-]+/g, ' ');
  }
  return String(val);
}

function StatusPill({ status, label }) {
  const palette = getStatusPalette(status);
  return (
    <View
      style={[
        styles.statusPill,
        {
          backgroundColor: palette.bg,
          borderColor: palette.border,
        },
      ]}
    >
      <Text style={[styles.statusPillText, { color: palette.text }]}>
        {label || status}
      </Text>
    </View>
  );
}

function MetricCard({ title, value, sublabel, accentColor }) {
  return (
    <View style={styles.metricCard}>
      <Text style={styles.metricTitle} numberOfLines={1}>
        {title}
      </Text>
      <Text
        style={[
          styles.metricValue,
          accentColor ? { color: accentColor } : null,
        ]}
        numberOfLines={1}
        adjustsFontSizeToFit
        minimumFontScale={0.78}
      >
        {value}
      </Text>
      {sublabel ? (
        <Text style={styles.metricSublabel} numberOfLines={2}>
          {sublabel}
        </Text>
      ) : null}
    </View>
  );
}

/**
 * Native Android Developer Sandbox Runtime Diagnostics Modal.
 *
 * Mirrors Web's 4-section Runtime Diagnostics inspector (`Generation Summary`,
 * `Requested vs Actual`, `Rule Verification`, `Live Entity Inspector`) using
 * genuine read-only snapshots from the active `NativeSceneSession` and maze.
 */
export default function SandboxDiagnosticsModal({
  visible = false,
  onClose,
  getDiagnosticsSource = null,
  maze = null,
  sandboxConfig = null,
  runId = 0,
  devBrightnessOverride = false,
  isBusy = false,
  onRestartSameSeed = null,
  onRestartNewSeed = null,
  onOpenSandboxConfig = null,
}) {
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const isWideLayout = windowWidth >= 780;
  const isCompactHeight = windowHeight > 0 && windowHeight < 460;

  const [activeTab, setActiveTab] = useState('summary');
  const [refreshTick, setRefreshTick] = useState(0);

  // Requested vs Actual filters
  const [comparisonSearch, setComparisonSearch] = useState('');
  const [comparisonCategory, setComparisonCategory] = useState('all');
  const [comparisonEnabledOnly, setComparisonEnabledOnly] = useState(true);

  // Live Entity Inspector filters & selection
  const [inspectorSearch, setInspectorSearch] = useState('');
  const [inspectorCategory, setInspectorCategory] = useState('all');
  const [selectedEntityId, setSelectedEntityId] = useState(null);

  const handleManualRefresh = useCallback(() => {
    setRefreshTick((prev) => prev + 1);
  }, []);

  // Reset entity selection when the active run or maze swaps so stale IDs never linger.
  useEffect(() => {
    setSelectedEntityId(null);
  }, [runId, maze]);

  // Bounded refresh strictly scoped to modal visibility (zero background polling).
  useEffect(() => {
    if (!visible) return undefined;
    setRefreshTick((prev) => prev + 1);
    const intervalId = setInterval(() => {
      setRefreshTick((prev) => prev + 1);
    }, LIVE_REFRESH_INTERVAL_MS);
    return () => {
      clearInterval(intervalId);
    };
  }, [visible, runId, maze, sandboxConfig, devBrightnessOverride]);

  const report = useMemo(() => {
    if (!visible) return null;
    const source =
      typeof getDiagnosticsSource === 'function' ? getDiagnosticsSource() : null;
    return generateLiveVerificationReport(source, maze, sandboxConfig);
    // refreshTick & activeTab intentionally trigger bounded on-demand snapshot refresh.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    visible,
    getDiagnosticsSource,
    maze,
    sandboxConfig,
    refreshTick,
    activeTab,
  ]);

  const filteredComparisonRows = useMemo(() => {
    if (!report) return [];
    const q = comparisonSearch.trim().toLowerCase();
    return report.comparisonRows.filter((row) => {
      if (comparisonEnabledOnly && !row.enabled) return false;
      if (comparisonCategory !== 'all' && row.categoryId !== comparisonCategory) {
        return false;
      }
      if (q) {
        return (
          row.label.toLowerCase().includes(q) ||
          row.itemId.toLowerCase().includes(q) ||
          row.categoryLabel.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [report, comparisonSearch, comparisonCategory, comparisonEnabledOnly]);

  const filteredLiveEntities = useMemo(() => {
    if (!report) return [];
    const q = inspectorSearch.trim().toLowerCase();
    return report.liveEntities.filter((entity) => {
      if (inspectorCategory !== 'all' && entity.categoryId !== inspectorCategory) {
        return false;
      }
      if (q) {
        return (
          entity.label.toLowerCase().includes(q) ||
          entity.entityType.toLowerCase().includes(q) ||
          entity.id.toLowerCase().includes(q) ||
          (entity.manualId && String(entity.manualId).toLowerCase().includes(q))
        );
      }
      return true;
    });
  }, [report, inspectorSearch, inspectorCategory]);

  const selectedEntity = useMemo(() => {
    if (filteredLiveEntities.length === 0) return null;
    if (selectedEntityId) {
      const exact = filteredLiveEntities.find((e) => e.id === selectedEntityId);
      if (exact) return exact;
    }
    return filteredLiveEntities[0];
  }, [filteredLiveEntities, selectedEntityId]);

  const handleRestartSameSeedPress = useCallback(() => {
    onClose?.();
    onRestartSameSeed?.();
  }, [onClose, onRestartSameSeed]);

  const handleRestartNewSeedPress = useCallback(() => {
    onClose?.();
    onRestartNewSeed?.();
  }, [onClose, onRestartNewSeed]);

  const handleOpenConfigPress = useCallback(() => {
    onClose?.();
    onOpenSandboxConfig?.();
  }, [onClose, onOpenSandboxConfig]);

  const tabCounts = useMemo(() => {
    if (!report) return {};
    return {
      summary: report.warnings.length + report.blockingErrors.length,
      comparison: report.comparisonRows.filter((r) => r.enabled).length,
      verification: report.rules.filter((r) => r.status === 'PASS').length,
      inspector: report.liveEntities.length,
    };
  }, [report]);

  const headerNode = report ? (
    <View style={styles.headerWrapper}>
      <View style={styles.headerTopRow}>
        <View style={styles.headerTitleGroup}>
          <Text style={styles.headerEyebrow}>RUNTIME DIAGNOSTICS</Text>
          <View style={styles.headerTitleLine}>
            <Text
              style={[
                styles.headerTitle,
                isCompactHeight ? styles.headerTitleCompact : null,
              ]}
              numberOfLines={1}
            >
              Developer Sandbox Inspector
            </Text>
            <StatusPill
              status={report.overallStatus}
              label={`STATUS: ${report.overallStatus}`}
            />
          </View>
        </View>

        <View style={styles.headerActions}>
          <Pressable
            onPress={handleManualRefresh}
            disabled={isBusy}
            hitSlop={6}
            accessibilityRole="button"
            accessibilityLabel="Refresh diagnostics snapshot"
            accessibilityState={{ disabled: isBusy }}
            testID="sandbox-diagnostics-refresh-btn"
            style={({ pressed }) => [
              styles.headerIconBtn,
              isBusy ? { opacity: 0.48 } : null,
              pressed && !isBusy ? styles.headerIconBtnPressed : null,
            ]}
          >
            <Text style={styles.headerRefreshText}>REFRESH</Text>
          </Pressable>
          <Pressable
            onPress={onClose}
            hitSlop={6}
            accessibilityRole="button"
            accessibilityLabel="Close diagnostics"
            testID="sandbox-diagnostics-close-x-btn"
            style={({ pressed }) => [
              styles.headerCloseBtn,
              pressed ? styles.headerIconBtnPressed : null,
            ]}
          >
            <Text style={styles.headerCloseText}>×</Text>
          </Pressable>
        </View>
      </View>

      <View style={styles.metaStrip}>
        <Text style={styles.metaChip}>
          SEED: {report.meta.seed !== null && report.meta.seed !== undefined ? report.meta.seed : 'Unavailable'}
        </Text>
        <Text style={styles.metaChip}>
          GRID: {report.meta.dimensions?.label || 'Unavailable'}
        </Text>
        <Text style={styles.metaChip}>
          LIVE: {report.meta.liveEntityCount}
        </Text>
        <Text style={styles.metaChip}>
          PLAYER:{' '}
          {report.meta.playerGridCell
            ? `(${report.meta.playerGridCell.row}, ${report.meta.playerGridCell.col})`
            : 'Unavailable'}
        </Text>
        {__DEV__ && devBrightnessOverride ? (
          <Text style={[styles.metaChip, styles.metaChipAmber]}>
            TEST BRIGHTNESS: ON
          </Text>
        ) : null}
      </View>

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.tabBarContent}
        style={styles.tabBar}
      >
        {DIAGNOSTICS_TABS.map((tab) => {
          const isActive = activeTab === tab.id;
          const badgeCount = tabCounts[tab.id];
          const badgeText =
            tab.id === 'verification'
              ? `${badgeCount ?? 0}/${report.rules.length}`
              : typeof badgeCount === 'number'
                ? String(badgeCount)
                : null;
          return (
            <Pressable
              key={tab.id}
              onPress={() => setActiveTab(tab.id)}
              accessibilityRole="tab"
              accessibilityState={{ selected: isActive }}
              testID={`sandbox-diagnostics-tab-${tab.id}`}
              style={({ pressed }) => [
                styles.tabButton,
                isActive ? styles.tabButtonActive : null,
                pressed && !isActive ? styles.tabButtonPressed : null,
              ]}
            >
              <Text
                style={[
                  styles.tabButtonLabel,
                  isActive ? styles.tabButtonLabelActive : null,
                ]}
              >
                {tab.label}
              </Text>
              {badgeText !== null ? (
                <View
                  style={[
                    styles.tabBadge,
                    isActive ? styles.tabBadgeActive : null,
                  ]}
                >
                  <Text
                    style={[
                      styles.tabBadgeText,
                      isActive ? styles.tabBadgeTextActive : null,
                    ]}
                  >
                    {badgeText}
                  </Text>
                </View>
              ) : null}
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  ) : null;

  const footerNode = (
    <View style={styles.footerRow}>
      {typeof onRestartSameSeed === 'function' ? (
        <Button
          variant="secondary"
          size="sm"
          disabled={isBusy}
          onPress={handleRestartSameSeedPress}
          testID="sandbox-diagnostics-restart-same-btn"
        >
          Restart (Same Seed)
        </Button>
      ) : null}
      {typeof onRestartNewSeed === 'function' ? (
        <Button
          variant="secondary"
          size="sm"
          disabled={isBusy}
          onPress={handleRestartNewSeedPress}
          testID="sandbox-diagnostics-restart-new-btn"
        >
          Restart (New Seed)
        </Button>
      ) : null}
      {typeof onOpenSandboxConfig === 'function' ? (
        <Button
          variant="secondary"
          size="sm"
          disabled={isBusy}
          onPress={handleOpenConfigPress}
          testID="sandbox-diagnostics-config-btn"
        >
          Sandbox Config
        </Button>
      ) : null}
      <Button
        variant="primary"
        size="sm"
        onPress={onClose}
        testID="sandbox-diagnostics-close-btn"
      >
        Close Diagnostics
      </Button>
    </View>
  );

  const renderSummaryTab = () => {
    if (!report) return null;
    const { totals, categorySummaries, availability } = report;

    return (
      <ScrollView
        style={styles.tabScroll}
        contentContainerStyle={styles.tabScrollContent}
        showsVerticalScrollIndicator
      >
        {!availability.hasSession || !availability.hasValidationReport ? (
          <View style={styles.noticeBanner}>
            <Text style={styles.noticeBannerTitle}>
              PARTIAL RUNTIME TELEMETRY
            </Text>
            <Text style={styles.noticeBannerBody}>
              {!availability.hasSession
                ? 'Active 3D scene session is not ready yet; live entity managers are currently unavailable.'
                : 'Generation validation report is not attached to this maze; displaying live manager telemetry where available.'}
            </Text>
          </View>
        ) : null}

        <View style={styles.metricsGrid}>
          <MetricCard
            title="REQUESTED / PLACED"
            value={
              totals ? `${totals.placed} / ${totals.requested}` : 'Unavailable'
            }
            sublabel={
              totals
                ? `Live registered: ${report.meta.liveEntityCount}`
                : 'No validation report'
            }
            accentColor={COLORS.cyan}
          />
          <MetricCard
            title="MANUAL VS AUTOMATIC"
            value={
              totals
                ? `${totals.manualPlaced}M · ${totals.automaticPlaced}A`
                : 'Unavailable'
            }
            sublabel={
              totals
                ? `Requested: ${totals.manualRequested}M / ${totals.automaticRequested}A`
                : 'No placement breakdown'
            }
            accentColor={COLORS.textPrimary}
          />
          <MetricCard
            title="FAILED PLACEMENTS"
            value={totals ? String(totals.failed) : 'Unavailable'}
            sublabel={
              totals
                ? totals.failed === 0
                  ? 'All requested spawns satisfied'
                  : `${report.failures.length} failure record(s)`
                : 'No failure report'
            }
            accentColor={
              totals && totals.failed > 0 ? COLORS.danger : COLORS.success
            }
          />
          <MetricCard
            title="PREFERENCES & FALLBACK"
            value={
              totals
                ? totals.anyFallbackUsed
                  ? 'FALLBACK USED'
                  : totals.allPreferencesAchieved
                    ? 'ACHIEVED'
                    : 'PARTIAL'
                : 'Unavailable'
            }
            sublabel={
              totals
                ? totals.allowPreferenceFallback
                  ? 'Fallback policy: Allowed'
                  : 'Fallback policy: Strict'
                : 'Policy unavailable'
            }
            accentColor={
              totals?.anyFallbackUsed
                ? COLORS.primaryAmber
                : COLORS.success
            }
          />
        </View>

        <Text style={styles.sectionHeading}>CATEGORY BREAKDOWN</Text>
        {categorySummaries ? (
          <View style={styles.categoryGrid}>
            {CATEGORY_SUMMARY_META.map((cat) => {
              const bucket = categorySummaries[cat.key];
              if (!bucket) return null;
              return (
                <View key={cat.key} style={styles.categoryCard}>
                  <View style={styles.categoryCardHeader}>
                    <Text style={styles.categoryCardTitle}>{cat.label}</Text>
                    <Text
                      style={[
                        styles.categoryCardCount,
                        bucket.failed > 0 ? { color: COLORS.danger } : null,
                      ]}
                    >
                      {bucket.actual} / {bucket.requested}
                    </Text>
                  </View>
                  <Text style={styles.categoryCardMeta}>
                    Manual: {bucket.manual} · Auto: {bucket.automatic} · Failed:{' '}
                    {bucket.failed}
                  </Text>
                  <Text style={styles.categoryCardSub}>
                    Enabled: {bucket.selectedCount} · Excluded:{' '}
                    {bucket.excludedCount}
                  </Text>
                </View>
              );
            })}
          </View>
        ) : (
          <View style={styles.emptyCard}>
            <Text style={styles.emptyCardText}>
              Category summary breakdown is unavailable for this session.
            </Text>
          </View>
        )}

        <Text style={styles.sectionHeading}>WARNINGS & BLOCKING ERRORS</Text>
        <View style={styles.infoPanel}>
          {report.blockingErrors.length === 0 && report.warnings.length === 0 ? (
            <Text style={styles.cleanPassText}>
              No generation warnings or blocking errors detected.
            </Text>
          ) : (
            <>
              {report.blockingErrors.map((err, idx) => (
                <View key={`err-${idx}`} style={styles.alertRowError}>
                  <Text style={styles.alertRowErrorText}>BLOCKING: {err}</Text>
                </View>
              ))}
              {report.warnings.map((warn, idx) => (
                <View key={`warn-${idx}`} style={styles.alertRowWarn}>
                  <Text style={styles.alertRowWarnText}>WARNING: {warn}</Text>
                </View>
              ))}
            </>
          )}
        </View>

        <Text style={styles.sectionHeading}>
          EXCLUDED & CONSTRAINT OMISSIONS
        </Text>
        <View style={styles.infoPanel}>
          <Text style={styles.infoPanelMeta}>
            Excluded by config / zero quantity: {report.excludedEntities.length}{' '}
            · Omitted by maze constraints: {report.omittedByConstraints.length}
          </Text>
          {report.excludedEntities.length > 0 ? (
            <View style={styles.tagWrap}>
              {report.excludedEntities.slice(0, 18).map((item, idx) => (
                <View key={`ex-${idx}`} style={styles.mutedTag}>
                  <Text style={styles.mutedTagText}>
                    {formatStateKey(item.itemId)} ({formatStateValue(item.reason)})
                  </Text>
                </View>
              ))}
              {report.excludedEntities.length > 18 ? (
                <View style={styles.mutedTag}>
                  <Text style={styles.mutedTagText}>
                    +{report.excludedEntities.length - 18} more
                  </Text>
                </View>
              ) : null}
            </View>
          ) : null}
          {report.omittedByConstraints.length > 0 ? (
            <View style={styles.tagWrap}>
              {report.omittedByConstraints.slice(0, 12).map((item, idx) => (
                <View key={`om-${idx}`} style={styles.warnTag}>
                  <Text style={styles.warnTagText}>
                    {formatStateKey(item.itemId || item.type)}:{' '}
                    {formatStateValue(item.reason)}
                  </Text>
                </View>
              ))}
            </View>
          ) : null}
        </View>

        {report.failures.length > 0 ? (
          <>
            <Text style={styles.sectionHeading}>
              FAILED / INVALID PLACEMENTS ({report.failures.length})
            </Text>
            <View style={styles.infoPanel}>
              {report.failures.slice(0, 20).map((fail, idx) => (
                <View key={`fail-${idx}`} style={styles.failureRow}>
                  <Text style={styles.failureRowTitle}>
                    {formatStateKey(fail.itemId || fail.type || 'Entity')}
                    {Number.isInteger(fail.row) && Number.isInteger(fail.col)
                      ? ` at (${fail.row}, ${fail.col})`
                      : ''}
                  </Text>
                  <Text style={styles.failureRowReason}>
                    {formatStateValue(fail.reason || 'Placement constraint unmet')}
                  </Text>
                </View>
              ))}
            </View>
          </>
        ) : null}
      </ScrollView>
    );
  };

  const renderComparisonTab = () => {
    if (!report) return null;

    return (
      <View style={styles.tabBodyFlex}>
        <View style={styles.filterToolbar}>
          <TextInput
            value={comparisonSearch}
            onChangeText={setComparisonSearch}
            placeholder="Filter entity name..."
            placeholderTextColor={COLORS.textPlaceholder}
            style={styles.searchInput}
            autoCapitalize="none"
            autoCorrect={false}
            testID="sandbox-diagnostics-comparison-search"
          />
          <Pressable
            onPress={() => setComparisonEnabledOnly((prev) => !prev)}
            style={[
              styles.filterToggleChip,
              comparisonEnabledOnly ? styles.filterToggleChipActive : null,
            ]}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: comparisonEnabledOnly }}
          >
            <Text
              style={[
                styles.filterToggleChipText,
                comparisonEnabledOnly
                  ? styles.filterToggleChipTextActive
                  : null,
              ]}
            >
              Enabled Only
            </Text>
          </Pressable>
        </View>

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.filterChipRow}
          style={styles.filterChipScroll}
        >
          <Pressable
            onPress={() => setComparisonCategory('all')}
            accessibilityRole="button"
            accessibilityState={{ selected: comparisonCategory === 'all' }}
            style={[
              styles.catChip,
              comparisonCategory === 'all' ? styles.catChipActive : null,
            ]}
          >
            <Text
              style={[
                styles.catChipText,
                comparisonCategory === 'all' ? styles.catChipTextActive : null,
              ]}
            >
              All ({report.comparisonRows.filter((r) => !comparisonEnabledOnly || r.enabled).length})
            </Text>
          </Pressable>
          {SANDBOX_CATEGORIES.map((cat) => {
            const active = comparisonCategory === cat.id;
            return (
              <Pressable
                key={cat.id}
                onPress={() => setComparisonCategory(cat.id)}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                style={[styles.catChip, active ? styles.catChipActive : null]}
              >
                <Text
                  style={[
                    styles.catChipText,
                    active ? styles.catChipTextActive : null,
                  ]}
                >
                  {cat.label}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>

        <ScrollView
          style={styles.tabScroll}
          contentContainerStyle={styles.tabScrollContent}
          showsVerticalScrollIndicator
        >
          {filteredComparisonRows.length === 0 ? (
            <View style={styles.emptyCard}>
              <Text style={styles.emptyCardText}>
                No entities match the current filter.
              </Text>
            </View>
          ) : (
            filteredComparisonRows.map((row) => (
              <View key={row.key} style={styles.comparisonCard}>
                <View style={styles.comparisonCardHeader}>
                  <View style={styles.comparisonCardTitleWrap}>
                    <Text style={styles.comparisonCardTitle} numberOfLines={1}>
                      {row.label}
                    </Text>
                    <Text style={styles.comparisonCardCat}>
                      {row.categoryLabel}
                    </Text>
                  </View>
                  <StatusPill status={row.status} />
                </View>

                <View style={styles.comparisonStatsRow}>
                  <View style={styles.comparisonStat}>
                    <Text style={styles.comparisonStatLabel}>REQ</Text>
                    <Text style={styles.comparisonStatVal}>
                      {String(row.requested)}
                    </Text>
                  </View>
                  <View style={styles.comparisonStat}>
                    <Text style={styles.comparisonStatLabel}>MANUAL</Text>
                    <Text style={styles.comparisonStatVal}>
                      {row.manual}/{row.manualRequested}
                    </Text>
                  </View>
                  <View style={styles.comparisonStat}>
                    <Text style={styles.comparisonStatLabel}>AUTO</Text>
                    <Text style={styles.comparisonStatVal}>{row.automatic}</Text>
                  </View>
                  <View style={styles.comparisonStat}>
                    <Text style={styles.comparisonStatLabel}>PLACED</Text>
                    <Text style={styles.comparisonStatVal}>{row.actual}</Text>
                  </View>
                  <View style={styles.comparisonStat}>
                    <Text style={styles.comparisonStatLabel}>LIVE</Text>
                    <Text style={[styles.comparisonStatVal, { color: COLORS.cyan }]}>
                      {row.liveCount}
                    </Text>
                  </View>
                  <View style={styles.comparisonStat}>
                    <Text style={styles.comparisonStatLabel}>FAILED</Text>
                    <Text
                      style={[
                        styles.comparisonStatVal,
                        row.failed > 0 ? { color: COLORS.danger } : null,
                      ]}
                    >
                      {row.failed}
                    </Text>
                  </View>
                </View>

                <Text style={styles.comparisonPrefText}>
                  Preference: {row.preferenceLabel}
                  {row.fallbackUsed ? ' (Fallback used)' : ''}
                </Text>

                {row.failureReasons.length > 0 ? (
                  <Text style={styles.comparisonFailureText}>
                    Diagnostics: {row.failureReasons.map(formatStateValue).join('; ')}
                  </Text>
                ) : null}
              </View>
            ))
          )}
        </ScrollView>
      </View>
    );
  };

  const renderVerificationTab = () => {
    if (!report) return null;

    return (
      <ScrollView
        style={styles.tabScroll}
        contentContainerStyle={styles.tabScrollContent}
        showsVerticalScrollIndicator
      >
        <Text style={styles.sectionHeading}>
          LIVE RULE VERIFICATION ({report.rules.length} CHECKS)
        </Text>
        <View style={styles.rulesList}>
          {report.rules.map((rule) => (
            <View key={rule.id} style={styles.ruleCard}>
              <View style={styles.ruleCardHeader}>
                <Text style={styles.ruleCardTitle}>{rule.title}</Text>
                <StatusPill status={rule.status} />
              </View>
              <Text style={styles.ruleCardDetail}>{rule.detail}</Text>
              {Array.isArray(rule.violations) && rule.violations.length > 0 ? (
                <View style={styles.violationsBox}>
                  {rule.violations.map((v, idx) => (
                    <Text key={`${rule.id}-v-${idx}`} style={styles.violationLine}>
                      • {v}
                    </Text>
                  ))}
                </View>
              ) : null}
            </View>
          ))}
        </View>

        <Text style={styles.sectionHeading}>
          MANUAL PLACEMENT COORDINATE VERIFICATION ({report.manualChecks.length})
        </Text>
        {report.manualChecks.length === 0 ? (
          <View style={styles.emptyCard}>
            <Text style={styles.emptyCardText}>
              No manual coordinate placements are active in this session.
            </Text>
          </View>
        ) : (
          <View style={styles.infoPanel}>
            {report.manualChecks.map((check) => (
              <View key={check.id} style={styles.manualCheckRow}>
                <View style={styles.manualCheckLeft}>
                  <Text style={styles.manualCheckTitle}>
                    {check.label} ({check.categoryLabel})
                  </Text>
                  <Text style={styles.manualCheckMeta}>
                    Requested: ({check.requestedRow}, {check.requestedCol}) · Actual:{' '}
                    {check.actualCoord
                      ? `(${check.actualCoord.row}, ${check.actualCoord.col})`
                      : 'Not Found'}
                  </Text>
                  {check.reason ? (
                    <Text style={styles.comparisonFailureText}>
                      Reason: {formatStateValue(check.reason)}
                    </Text>
                  ) : null}
                </View>
                <StatusPill status={check.status} />
              </View>
            ))}
          </View>
        )}

        <Text style={styles.sectionHeading}>
          GENERATION FAILURE DIAGNOSTICS ({report.failures.length})
        </Text>
        {report.failures.length === 0 ? (
          <View style={styles.emptyCard}>
            <Text style={styles.cleanPassText}>
              Zero generation placement failures recorded.
            </Text>
          </View>
        ) : (
          <View style={styles.infoPanel}>
            {report.failures.slice(0, 24).map((fail, idx) => (
              <View key={`ver-fail-${idx}`} style={styles.failureRow}>
                <Text style={styles.failureRowTitle}>
                  {formatStateKey(fail.itemId || fail.type || 'Entity')}
                  {Number.isInteger(fail.row) && Number.isInteger(fail.col)
                    ? ` (${fail.row}, ${fail.col})`
                    : ''}
                </Text>
                <Text style={styles.failureRowReason}>
                  {formatStateValue(fail.reason || 'Unmet placement rule')}
                </Text>
              </View>
            ))}
          </View>
        )}
      </ScrollView>
    );
  };

  const renderInspectorTab = () => {
    if (!report) return null;

    const entityDetailNode = selectedEntity ? (
      <View style={styles.inspectorDetailCard}>
        <View style={styles.inspectorDetailHeader}>
          <View style={styles.comparisonCardTitleWrap}>
            <Text style={styles.inspectorDetailTitle}>
              {selectedEntity.label}
            </Text>
            <Text style={styles.inspectorDetailSub}>
              {selectedEntity.categoryLabel} · {selectedEntity.entityType}
            </Text>
          </View>
          <StatusPill status={selectedEntity.validationStatus} />
        </View>

        <View style={styles.detailKvGrid}>
          <View style={styles.detailKvItem}>
            <Text style={styles.detailKvLabel}>ENTITY ID</Text>
            <Text style={styles.detailKvVal} numberOfLines={1}>
              {selectedEntity.id}
            </Text>
          </View>
          <View style={styles.detailKvItem}>
            <Text style={styles.detailKvLabel}>ORIGIN</Text>
            <Text style={styles.detailKvVal}>
              {selectedEntity.isManual ? 'Manual' : 'Automatic'}
              {selectedEntity.manualId ? ` (${selectedEntity.manualId})` : ''}
            </Text>
          </View>
          <View style={styles.detailKvItem}>
            <Text style={styles.detailKvLabel}>GRID CELL</Text>
            <Text style={styles.detailKvVal}>
              {selectedEntity.gridCoord
                ? `(${selectedEntity.gridCoord.row}, ${selectedEntity.gridCoord.col})`
                : 'Unavailable'}
            </Text>
          </View>
          <View style={styles.detailKvItem}>
            <Text style={styles.detailKvLabel}>WORLD COORD</Text>
            <Text style={styles.detailKvVal}>
              {selectedEntity.worldCoord
                ? `(${selectedEntity.worldCoord.x}, ${selectedEntity.worldCoord.y}, ${selectedEntity.worldCoord.z})`
                : 'Unavailable'}
            </Text>
          </View>
          <View style={styles.detailKvItem}>
            <Text style={styles.detailKvLabel}>DISTANCE TO PLAYER</Text>
            <Text style={styles.detailKvVal}>
              {Number.isFinite(selectedEntity.distanceToPlayer)
                ? `${selectedEntity.distanceToPlayer}m`
                : 'Unavailable'}
            </Text>
          </View>
          <View style={styles.detailKvItem}>
            <Text style={styles.detailKvLabel}>PREFERENCE</Text>
            <Text style={styles.detailKvVal}>
              {selectedEntity.placementPreferenceLabel}
            </Text>
          </View>
          <View style={styles.detailKvItem}>
            <Text style={styles.detailKvLabel}>LIVE STATE</Text>
            <Text style={styles.detailKvVal}>
              {formatStateValue(selectedEntity.status)} ·{' '}
              {selectedEntity.active ? 'Active' : 'Inactive'}
              {selectedEntity.interactable ? ' · Interactable' : ''}
            </Text>
          </View>
          <View style={styles.detailKvItem}>
            <Text style={styles.detailKvLabel}>SEED</Text>
            <Text style={styles.detailKvVal}>
              {selectedEntity.seed !== null && selectedEntity.seed !== undefined
                ? String(selectedEntity.seed)
                : 'Unavailable'}
            </Text>
          </View>
        </View>

        {selectedEntity.entityState &&
        Object.keys(selectedEntity.entityState).length > 0 ? (
          <View style={styles.entityStateBox}>
            <Text style={styles.entityStateHeading}>RUNTIME PROPERTIES</Text>
            {Object.entries(selectedEntity.entityState).map(([k, v]) => (
              <View key={k} style={styles.entityStateRow}>
                <Text style={styles.entityStateKey}>{formatStateKey(k)}</Text>
                <Text style={styles.entityStateVal}>{formatStateValue(v)}</Text>
              </View>
            ))}
          </View>
        ) : null}
      </View>
    ) : (
      <View style={styles.emptyCard}>
        <Text style={styles.emptyCardText}>
          Select a live entity to inspect its runtime coordinates and state.
        </Text>
      </View>
    );

    return (
      <View style={styles.tabBodyFlex}>
        <View style={styles.playerStrip}>
          <Text style={styles.playerStripLabel}>ACTIVE PLAYER</Text>
          <Text style={styles.playerStripVal}>
            Cell:{' '}
            {report.meta.playerGridCell
              ? `(${report.meta.playerGridCell.row}, ${report.meta.playerGridCell.col})`
              : 'Unavailable'}{' '}
            · World:{' '}
            {report.meta.playerPosition
              ? `(${report.meta.playerPosition.x}, ${report.meta.playerPosition.y}, ${report.meta.playerPosition.z})`
              : 'Unavailable'}
          </Text>
        </View>

        <View style={styles.filterToolbar}>
          <TextInput
            value={inspectorSearch}
            onChangeText={setInspectorSearch}
            placeholder="Search live entities by name, type, or ID..."
            placeholderTextColor={COLORS.textPlaceholder}
            style={styles.searchInput}
            autoCapitalize="none"
            autoCorrect={false}
            testID="sandbox-diagnostics-inspector-search"
          />
        </View>

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.filterChipRow}
          style={styles.filterChipScroll}
        >
          <Pressable
            onPress={() => setInspectorCategory('all')}
            accessibilityRole="button"
            accessibilityState={{ selected: inspectorCategory === 'all' }}
            style={[
              styles.catChip,
              inspectorCategory === 'all' ? styles.catChipActive : null,
            ]}
          >
            <Text
              style={[
                styles.catChipText,
                inspectorCategory === 'all' ? styles.catChipTextActive : null,
              ]}
            >
              All ({report.liveEntities.length})
            </Text>
          </Pressable>
          {SANDBOX_CATEGORIES.map((cat) => {
            const active = inspectorCategory === cat.id;
            const catCount = report.countsByCategory?.[cat.id] || 0;
            return (
              <Pressable
                key={cat.id}
                onPress={() => setInspectorCategory(cat.id)}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                style={[styles.catChip, active ? styles.catChipActive : null]}
              >
                <Text
                  style={[
                    styles.catChipText,
                    active ? styles.catChipTextActive : null,
                  ]}
                >
                  {cat.label} ({catCount})
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>

        {isWideLayout ? (
          <View style={styles.inspectorSplit}>
            <ScrollView
              style={styles.inspectorListPane}
              contentContainerStyle={styles.inspectorListContent}
              showsVerticalScrollIndicator
            >
              {filteredLiveEntities.length === 0 ? (
                <View style={styles.emptyCard}>
                  <Text style={styles.emptyCardText}>
                    No live entities match this filter.
                  </Text>
                </View>
              ) : (
                filteredLiveEntities.map((entity) => {
                  const isSelected = selectedEntity?.id === entity.id;
                  return (
                    <Pressable
                      key={entity.id}
                      onPress={() => setSelectedEntityId(entity.id)}
                      accessibilityRole="button"
                      accessibilityState={{ selected: isSelected }}
                      accessibilityLabel={`Inspect ${entity.label}`}
                      style={[
                        styles.entityRow,
                        isSelected ? styles.entityRowSelected : null,
                      ]}
                    >
                      <View style={styles.entityRowTop}>
                        <Text style={styles.entityRowLabel} numberOfLines={1}>
                          {entity.label}
                        </Text>
                        <Text style={styles.entityRowDist}>
                          {Number.isFinite(entity.distanceToPlayer)
                            ? `${entity.distanceToPlayer}m`
                            : '—'}
                        </Text>
                      </View>
                      <View style={styles.entityRowBottom}>
                        <Text style={styles.entityRowMeta} numberOfLines={1}>
                          {entity.gridCoord
                            ? `(${entity.gridCoord.row}, ${entity.gridCoord.col})`
                            : '(—)'}{' '}
                          · {entity.placementOrigin}
                        </Text>
                        <StatusPill status={entity.validationStatus} />
                      </View>
                    </Pressable>
                  );
                })
              )}
            </ScrollView>

            <ScrollView
              style={styles.inspectorDetailPane}
              contentContainerStyle={styles.inspectorListContent}
              showsVerticalScrollIndicator
            >
              {entityDetailNode}
            </ScrollView>
          </View>
        ) : (
          <ScrollView
            style={styles.tabScroll}
            contentContainerStyle={styles.tabScrollContent}
            showsVerticalScrollIndicator
          >
            {entityDetailNode}
            <Text style={styles.sectionHeading}>
              LIVE ENTITIES ({filteredLiveEntities.length})
            </Text>
            {filteredLiveEntities.length === 0 ? (
              <View style={styles.emptyCard}>
                <Text style={styles.emptyCardText}>
                  No live entities match this filter.
                </Text>
              </View>
            ) : (
              filteredLiveEntities.map((entity) => {
                const isSelected = selectedEntity?.id === entity.id;
                return (
                  <Pressable
                    key={entity.id}
                    onPress={() => setSelectedEntityId(entity.id)}
                    accessibilityRole="button"
                    accessibilityState={{ selected: isSelected }}
                    accessibilityLabel={`Inspect ${entity.label}`}
                    style={[
                      styles.entityRow,
                      isSelected ? styles.entityRowSelected : null,
                    ]}
                  >
                    <View style={styles.entityRowTop}>
                      <Text style={styles.entityRowLabel} numberOfLines={1}>
                        {entity.label}
                      </Text>
                      <Text style={styles.entityRowDist}>
                        {Number.isFinite(entity.distanceToPlayer)
                          ? `${entity.distanceToPlayer}m`
                          : '—'}
                      </Text>
                    </View>
                    <View style={styles.entityRowBottom}>
                      <Text style={styles.entityRowMeta} numberOfLines={1}>
                        {entity.gridCoord
                          ? `(${entity.gridCoord.row}, ${entity.gridCoord.col})`
                          : '(—)'}{' '}
                        · {entity.placementOrigin}
                      </Text>
                      <StatusPill status={entity.validationStatus} />
                    </View>
                  </Pressable>
                );
              })
            )}
          </ScrollView>
        )}
      </View>
    );
  };

  return (
    <Modal
      visible={visible}
      onClose={onClose}
      maxWidth={1120}
      scrollable={false}
      header={headerNode}
      footer={footerNode}
      containerStyle={styles.modalDialog}
      bodyStyle={styles.modalBody}
      footerStyle={styles.modalFooter}
      accessibilityLabel="Developer Sandbox Runtime Diagnostics"
      testID="sandbox-diagnostics-modal"
    >
      {report ? (
        <View style={styles.contentHost}>
          {activeTab === 'summary' ? renderSummaryTab() : null}
          {activeTab === 'comparison' ? renderComparisonTab() : null}
          {activeTab === 'verification' ? renderVerificationTab() : null}
          {activeTab === 'inspector' ? renderInspectorTab() : null}
        </View>
      ) : null}
    </Modal>
  );
}

const styles = StyleSheet.create({
  modalDialog: {
    height: '92%',
    backgroundColor: COLORS.bgVoid,
    borderColor: COLORS.borderActive,
  },
  modalBody: {
    flex: 1,
    paddingTop: SPACING[2],
    minHeight: 0,
  },
  modalFooter: {
    marginTop: SPACING[3],
    paddingTop: SPACING[3],
    borderTopWidth: 1,
    borderTopColor: COLORS.borderStone,
  },
  contentHost: {
    flex: 1,
    minHeight: 0,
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
  headerTitleGroup: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  headerEyebrow: {
    fontFamily: FONT_FAMILIES.mono.bold,
    fontWeight: FONT_WEIGHTS.bold,
    fontSize: 10,
    letterSpacing: 1.4,
    color: COLORS.cyan,
    includeFontPadding: false,
  },
  headerTitleLine: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: SPACING[2],
  },
  headerTitle: {
    fontFamily: FONT_FAMILIES.display.bold,
    fontWeight: FONT_WEIGHTS.bold,
    fontSize: TYPOGRAPHY.sizes.lg,
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  headerTitleCompact: {
    fontSize: TYPOGRAPHY.sizes.base,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING[2],
  },
  headerIconBtn: {
    minHeight: 34,
    paddingHorizontal: SPACING[3],
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: COLORS.infoBorder,
    backgroundColor: COLORS.infoBg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerIconBtnPressed: {
    backgroundColor: COLORS.bgElevatedHover,
  },
  headerRefreshText: {
    fontFamily: FONT_FAMILIES.mono.bold,
    fontWeight: FONT_WEIGHTS.bold,
    fontSize: 10.5,
    letterSpacing: 0.8,
    color: COLORS.infoText,
    includeFontPadding: false,
  },
  headerCloseBtn: {
    width: 34,
    height: 34,
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: COLORS.borderStone,
    backgroundColor: COLORS.bgChamber,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerCloseText: {
    fontFamily: FONT_FAMILIES.display.bold,
    fontSize: 20,
    lineHeight: 22,
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  metaStrip: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACING[2],
  },
  metaChip: {
    fontFamily: FONT_FAMILIES.mono.semiBold,
    fontWeight: FONT_WEIGHTS.semiBold,
    fontSize: 10.5,
    color: COLORS.textSecondary,
    backgroundColor: COLORS.bgRecessed,
    borderWidth: 1,
    borderColor: COLORS.borderStone,
    borderRadius: RADII.xs,
    paddingHorizontal: 7,
    paddingVertical: 3,
    overflow: 'hidden',
    includeFontPadding: false,
  },
  metaChipAmber: {
    color: COLORS.warningText,
    backgroundColor: COLORS.warningBg,
    borderColor: COLORS.warningBorder,
  },
  tabBar: {
    flexGrow: 0,
  },
  tabBarContent: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING[2],
    paddingVertical: 2,
  },
  tabButton: {
    minHeight: 36,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: SPACING[3],
    paddingVertical: 6,
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: COLORS.borderStone,
    backgroundColor: COLORS.bgChamber,
  },
  tabButtonActive: {
    borderColor: COLORS.cyan,
    backgroundColor: 'rgba(56, 189, 248, 0.14)',
  },
  tabButtonPressed: {
    backgroundColor: COLORS.bgElevatedHover,
  },
  tabButtonLabel: {
    fontFamily: FONT_FAMILIES.body.semiBold,
    fontWeight: FONT_WEIGHTS.semiBold,
    fontSize: 12.5,
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  tabButtonLabelActive: {
    color: COLORS.textPrimary,
  },
  tabBadge: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: RADII.xs,
    backgroundColor: COLORS.bgRecessed,
  },
  tabBadgeActive: {
    backgroundColor: 'rgba(56, 189, 248, 0.24)',
  },
  tabBadgeText: {
    fontFamily: FONT_FAMILIES.mono.bold,
    fontWeight: FONT_WEIGHTS.bold,
    fontSize: 10,
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  tabBadgeTextActive: {
    color: COLORS.infoText,
  },
  tabBodyFlex: {
    flex: 1,
    minHeight: 0,
    gap: SPACING[2],
  },
  tabScroll: {
    flex: 1,
    minHeight: 0,
  },
  tabScrollContent: {
    gap: SPACING[3],
    paddingBottom: SPACING[4],
  },
  statusPill: {
    paddingHorizontal: 7,
    paddingVertical: 2.5,
    borderRadius: RADII.xs,
    borderWidth: 1,
  },
  statusPillText: {
    fontFamily: FONT_FAMILIES.mono.bold,
    fontWeight: FONT_WEIGHTS.bold,
    fontSize: 10,
    letterSpacing: 0.6,
    includeFontPadding: false,
  },
  noticeBanner: {
    padding: SPACING[3],
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: COLORS.warningBorder,
    backgroundColor: COLORS.warningBg,
    gap: 4,
  },
  noticeBannerTitle: {
    fontFamily: FONT_FAMILIES.mono.bold,
    fontWeight: FONT_WEIGHTS.bold,
    fontSize: 11,
    letterSpacing: 0.8,
    color: COLORS.warningText,
    includeFontPadding: false,
  },
  noticeBannerBody: {
    fontFamily: FONT_FAMILIES.body.regular,
    fontSize: 12.5,
    color: COLORS.textPrimary,
    lineHeight: 18,
    includeFontPadding: false,
  },
  metricsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACING[2],
  },
  metricCard: {
    flexGrow: 1,
    flexBasis: 165,
    minWidth: 145,
    padding: SPACING[3],
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: COLORS.borderStone,
    backgroundColor: COLORS.bgChamber,
    gap: 4,
  },
  metricTitle: {
    fontFamily: FONT_FAMILIES.mono.bold,
    fontWeight: FONT_WEIGHTS.bold,
    fontSize: 10,
    letterSpacing: 0.7,
    color: COLORS.textMuted,
    includeFontPadding: false,
  },
  metricValue: {
    fontFamily: FONT_FAMILIES.display.bold,
    fontWeight: FONT_WEIGHTS.bold,
    fontSize: TYPOGRAPHY.sizes.lg,
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  metricSublabel: {
    fontFamily: FONT_FAMILIES.body.regular,
    fontSize: 11.5,
    color: COLORS.textSecondary,
    lineHeight: 15,
    includeFontPadding: false,
  },
  sectionHeading: {
    fontFamily: FONT_FAMILIES.mono.bold,
    fontWeight: FONT_WEIGHTS.bold,
    fontSize: 11,
    letterSpacing: 1,
    color: COLORS.textMuted,
    marginTop: 2,
    includeFontPadding: false,
  },
  categoryGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACING[2],
  },
  categoryCard: {
    flexGrow: 1,
    flexBasis: 185,
    minWidth: 160,
    padding: SPACING[3],
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: COLORS.borderStone,
    backgroundColor: COLORS.bgRecessed,
    gap: 3,
  },
  categoryCardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING[2],
  },
  categoryCardTitle: {
    fontFamily: FONT_FAMILIES.body.semiBold,
    fontWeight: FONT_WEIGHTS.semiBold,
    fontSize: 13,
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  categoryCardCount: {
    fontFamily: FONT_FAMILIES.mono.bold,
    fontWeight: FONT_WEIGHTS.bold,
    fontSize: 12.5,
    color: COLORS.cyan,
    includeFontPadding: false,
  },
  categoryCardMeta: {
    fontFamily: FONT_FAMILIES.mono.regular,
    fontSize: 11,
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  categoryCardSub: {
    fontFamily: FONT_FAMILIES.body.regular,
    fontSize: 11,
    color: COLORS.textMuted,
    includeFontPadding: false,
  },
  infoPanel: {
    padding: SPACING[3],
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: COLORS.borderStone,
    backgroundColor: COLORS.bgRecessed,
    gap: SPACING[2],
  },
  infoPanelMeta: {
    fontFamily: FONT_FAMILIES.body.medium,
    fontWeight: FONT_WEIGHTS.medium,
    fontSize: 12.5,
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  cleanPassText: {
    fontFamily: FONT_FAMILIES.body.medium,
    fontWeight: FONT_WEIGHTS.medium,
    fontSize: 12.5,
    color: COLORS.successText,
    includeFontPadding: false,
  },
  alertRowError: {
    padding: SPACING[2],
    borderRadius: RADII.xs,
    borderWidth: 1,
    borderColor: COLORS.errorBorder,
    backgroundColor: COLORS.errorBg,
  },
  alertRowErrorText: {
    fontFamily: FONT_FAMILIES.body.medium,
    fontSize: 12,
    color: COLORS.errorText,
    lineHeight: 17,
    includeFontPadding: false,
  },
  alertRowWarn: {
    padding: SPACING[2],
    borderRadius: RADII.xs,
    borderWidth: 1,
    borderColor: COLORS.warningBorder,
    backgroundColor: COLORS.warningBg,
  },
  alertRowWarnText: {
    fontFamily: FONT_FAMILIES.body.medium,
    fontSize: 12,
    color: COLORS.warningText,
    lineHeight: 17,
    includeFontPadding: false,
  },
  tagWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  mutedTag: {
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: RADII.xs,
    borderWidth: 1,
    borderColor: COLORS.borderStone,
    backgroundColor: COLORS.bgChamber,
  },
  mutedTagText: {
    fontFamily: FONT_FAMILIES.mono.regular,
    fontSize: 10.5,
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  warnTag: {
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: RADII.xs,
    borderWidth: 1,
    borderColor: COLORS.warningBorder,
    backgroundColor: COLORS.warningBg,
  },
  warnTagText: {
    fontFamily: FONT_FAMILIES.mono.regular,
    fontSize: 10.5,
    color: COLORS.warningText,
    includeFontPadding: false,
  },
  failureRow: {
    paddingVertical: 5,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.hairline,
    gap: 2,
  },
  failureRowTitle: {
    fontFamily: FONT_FAMILIES.body.semiBold,
    fontWeight: FONT_WEIGHTS.semiBold,
    fontSize: 12.5,
    color: COLORS.errorText,
    includeFontPadding: false,
  },
  failureRowReason: {
    fontFamily: FONT_FAMILIES.body.regular,
    fontSize: 12,
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  emptyCard: {
    padding: SPACING[4],
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: COLORS.borderStone,
    backgroundColor: COLORS.bgRecessed,
    alignItems: 'center',
  },
  emptyCardText: {
    fontFamily: FONT_FAMILIES.body.regular,
    fontSize: 12.5,
    color: COLORS.textSecondary,
    textAlign: 'center',
    includeFontPadding: false,
  },
  filterToolbar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING[2],
  },
  searchInput: {
    flex: 1,
    minHeight: 38,
    paddingHorizontal: SPACING[3],
    paddingVertical: 6,
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: COLORS.borderStone,
    backgroundColor: COLORS.bgRecessed,
    fontFamily: FONT_FAMILIES.body.regular,
    fontSize: 13,
    color: COLORS.textPrimary,
  },
  filterToggleChip: {
    minHeight: 38,
    paddingHorizontal: SPACING[3],
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: COLORS.borderStone,
    backgroundColor: COLORS.bgChamber,
    alignItems: 'center',
    justifyContent: 'center',
  },
  filterToggleChipActive: {
    borderColor: COLORS.cyan,
    backgroundColor: COLORS.infoBg,
  },
  filterToggleChipText: {
    fontFamily: FONT_FAMILIES.body.semiBold,
    fontSize: 12,
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  filterToggleChipTextActive: {
    color: COLORS.infoText,
  },
  filterChipScroll: {
    flexGrow: 0,
  },
  filterChipRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 2,
  },
  catChip: {
    minHeight: 32,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: COLORS.borderStone,
    backgroundColor: COLORS.bgChamber,
    justifyContent: 'center',
  },
  catChipActive: {
    borderColor: COLORS.cyan,
    backgroundColor: 'rgba(56, 189, 248, 0.16)',
  },
  catChipText: {
    fontFamily: FONT_FAMILIES.mono.semiBold,
    fontSize: 11,
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  catChipTextActive: {
    color: COLORS.infoText,
  },
  comparisonCard: {
    padding: SPACING[3],
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: COLORS.borderStone,
    backgroundColor: COLORS.bgChamber,
    gap: SPACING[2],
  },
  comparisonCardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING[2],
  },
  comparisonCardTitleWrap: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  comparisonCardTitle: {
    fontFamily: FONT_FAMILIES.body.semiBold,
    fontWeight: FONT_WEIGHTS.semiBold,
    fontSize: 13.5,
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  comparisonCardCat: {
    fontFamily: FONT_FAMILIES.mono.regular,
    fontSize: 10.5,
    color: COLORS.textMuted,
    includeFontPadding: false,
  },
  comparisonStatsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACING[2],
    paddingTop: 2,
  },
  comparisonStat: {
    minWidth: 54,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: RADII.xs,
    backgroundColor: COLORS.bgRecessed,
    borderWidth: 1,
    borderColor: COLORS.hairline,
    gap: 1,
  },
  comparisonStatLabel: {
    fontFamily: FONT_FAMILIES.mono.bold,
    fontSize: 9,
    color: COLORS.textMuted,
    includeFontPadding: false,
  },
  comparisonStatVal: {
    fontFamily: FONT_FAMILIES.mono.bold,
    fontSize: 12,
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  comparisonPrefText: {
    fontFamily: FONT_FAMILIES.body.regular,
    fontSize: 11.5,
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  comparisonFailureText: {
    fontFamily: FONT_FAMILIES.body.medium,
    fontSize: 11.5,
    color: COLORS.errorText,
    includeFontPadding: false,
  },
  rulesList: {
    gap: SPACING[2],
  },
  ruleCard: {
    padding: SPACING[3],
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: COLORS.borderStone,
    backgroundColor: COLORS.bgChamber,
    gap: 5,
  },
  ruleCardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING[2],
  },
  ruleCardTitle: {
    flex: 1,
    fontFamily: FONT_FAMILIES.body.semiBold,
    fontWeight: FONT_WEIGHTS.semiBold,
    fontSize: 13.5,
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  ruleCardDetail: {
    fontFamily: FONT_FAMILIES.body.regular,
    fontSize: 12.5,
    color: COLORS.textSecondary,
    lineHeight: 17,
    includeFontPadding: false,
  },
  violationsBox: {
    marginTop: 3,
    padding: SPACING[2],
    borderRadius: RADII.xs,
    backgroundColor: COLORS.bgRecessed,
    borderWidth: 1,
    borderColor: COLORS.errorBorder,
    gap: 2,
  },
  violationLine: {
    fontFamily: FONT_FAMILIES.mono.regular,
    fontSize: 11,
    color: COLORS.errorText,
    includeFontPadding: false,
  },
  manualCheckRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING[2],
    paddingVertical: 6,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.hairline,
  },
  manualCheckLeft: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  manualCheckTitle: {
    fontFamily: FONT_FAMILIES.body.semiBold,
    fontSize: 12.5,
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  manualCheckMeta: {
    fontFamily: FONT_FAMILIES.mono.regular,
    fontSize: 11,
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  playerStrip: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING[2],
    paddingHorizontal: SPACING[3],
    paddingVertical: SPACING[2],
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: COLORS.infoBorder,
    backgroundColor: COLORS.infoBg,
  },
  playerStripLabel: {
    fontFamily: FONT_FAMILIES.mono.bold,
    fontSize: 10.5,
    letterSpacing: 0.8,
    color: COLORS.cyan,
    includeFontPadding: false,
  },
  playerStripVal: {
    fontFamily: FONT_FAMILIES.mono.semiBold,
    fontSize: 11.5,
    color: COLORS.infoText,
    includeFontPadding: false,
  },
  inspectorSplit: {
    flex: 1,
    minHeight: 0,
    flexDirection: 'row',
    gap: SPACING[3],
  },
  inspectorListPane: {
    flex: 0.95,
    minHeight: 0,
  },
  inspectorDetailPane: {
    flex: 1.05,
    minHeight: 0,
  },
  inspectorListContent: {
    gap: SPACING[2],
    paddingBottom: SPACING[4],
  },
  entityRow: {
    padding: SPACING[3],
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: COLORS.borderStone,
    backgroundColor: COLORS.bgChamber,
    gap: 4,
  },
  entityRowSelected: {
    borderColor: COLORS.cyan,
    backgroundColor: 'rgba(56, 189, 248, 0.12)',
  },
  entityRowTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING[2],
  },
  entityRowLabel: {
    flex: 1,
    fontFamily: FONT_FAMILIES.body.semiBold,
    fontSize: 13,
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  entityRowDist: {
    fontFamily: FONT_FAMILIES.mono.bold,
    fontSize: 11.5,
    color: COLORS.cyan,
    includeFontPadding: false,
  },
  entityRowBottom: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING[2],
  },
  entityRowMeta: {
    flex: 1,
    fontFamily: FONT_FAMILIES.mono.regular,
    fontSize: 11,
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  inspectorDetailCard: {
    padding: SPACING[3],
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: COLORS.borderActive,
    backgroundColor: COLORS.bgChamber,
    gap: SPACING[3],
  },
  inspectorDetailHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING[2],
    paddingBottom: SPACING[2],
    borderBottomWidth: 1,
    borderBottomColor: COLORS.borderStone,
  },
  inspectorDetailTitle: {
    fontFamily: FONT_FAMILIES.display.bold,
    fontSize: TYPOGRAPHY.sizes.base,
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  inspectorDetailSub: {
    fontFamily: FONT_FAMILIES.mono.regular,
    fontSize: 11,
    color: COLORS.textMuted,
    includeFontPadding: false,
  },
  detailKvGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACING[2],
  },
  detailKvItem: {
    flexGrow: 1,
    flexBasis: 140,
    minWidth: 128,
    padding: SPACING[2],
    borderRadius: RADII.xs,
    backgroundColor: COLORS.bgRecessed,
    borderWidth: 1,
    borderColor: COLORS.hairline,
    gap: 2,
  },
  detailKvLabel: {
    fontFamily: FONT_FAMILIES.mono.bold,
    fontSize: 9.5,
    letterSpacing: 0.6,
    color: COLORS.textMuted,
    includeFontPadding: false,
  },
  detailKvVal: {
    fontFamily: FONT_FAMILIES.mono.semiBold,
    fontSize: 11.5,
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  entityStateBox: {
    padding: SPACING[2],
    borderRadius: RADII.xs,
    backgroundColor: COLORS.bgRecessed,
    borderWidth: 1,
    borderColor: COLORS.borderStone,
    gap: 5,
  },
  entityStateHeading: {
    fontFamily: FONT_FAMILIES.mono.bold,
    fontSize: 10,
    letterSpacing: 0.8,
    color: COLORS.cyan,
    includeFontPadding: false,
  },
  entityStateRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING[2],
    paddingVertical: 2,
  },
  entityStateKey: {
    fontFamily: FONT_FAMILIES.body.medium,
    fontSize: 12,
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  entityStateVal: {
    fontFamily: FONT_FAMILIES.mono.semiBold,
    fontSize: 11.5,
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  footerRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: SPACING[2],
    width: '100%',
  },
});
