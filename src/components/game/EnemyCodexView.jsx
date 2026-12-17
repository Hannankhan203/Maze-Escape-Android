import React, { memo, useMemo, useState } from 'react';
import {
  Pressable,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import SubPageShell from '../common/SubPageShell';
import InfoSectionCard, { InfoParagraph, InfoStrong } from './InfoSectionCard';
import EnemyCodexModelPreview from './EnemyCodexModelPreview';
import {
  CODEX_SHARED_INTERACTIONS,
  ENEMY_CODEX_ENTRIES,
  ENEMY_CODEX_ORDER,
  getEnemyCodexEntry,
} from '../../game/mechanics/enemyCodexData';
import {
  COLORS,
  FONT_FAMILIES,
  FONT_WEIGHTS,
  RADII,
  SPACING,
  TYPOGRAPHY,
} from '../../theme/tokens';

function StatCell({ label, value, accentColor = null }) {
  return (
    <View style={styles.statCell}>
      <Text style={styles.statLabel} numberOfLines={1}>
        {label}
      </Text>
      <Text
        style={[
          styles.statValue,
          accentColor ? { color: accentColor } : null,
        ]}
        numberOfLines={1}
      >
        {value}
      </Text>
    </View>
  );
}

/**
 * Reusable Enemy Codex dossier body rendered inside both the Start Screen
 * (`SubPageShell`) and the Pause Screen (`PAUSE_VIEWS.ENEMY_CODEX`).
 */
export function EnemyCodexContent({ compact = false, initialEnemyType = 'wraith' }) {
  const { width, height } = useWindowDimensions();
  const [selectedType, setSelectedType] = useState(
    () => getEnemyCodexEntry(initialEnemyType).type
  );

  const entry = useMemo(() => getEnemyCodexEntry(selectedType), [selectedType]);
  const isWideLayout = width >= 740;
  const isShortScreen = compact || height < 440;
  const previewHeight = isWideLayout
    ? isShortScreen
      ? 215
      : 275
    : isShortScreen
      ? 200
      : 245;

  return (
    <View style={styles.root} testID="enemy-codex-content">
      {/* Archetype Selector Tabs */}
      <View
        style={styles.tabBar}
        accessibilityRole="tablist"
        testID="enemy-codex-tab-bar"
      >
        {ENEMY_CODEX_ORDER.map((typeKey) => {
          const item = ENEMY_CODEX_ENTRIES[typeKey];
          const selected = item.type === entry.type;
          return (
            <Pressable
              key={item.type}
              onPress={() => setSelectedType(item.type)}
              accessibilityRole="tab"
              accessibilityState={{ selected }}
              testID={`enemy-codex-tab-${item.type}`}
              style={({ pressed }) => [
                styles.tabButton,
                selected && {
                  backgroundColor: item.accentSoftBg,
                  borderColor: item.accentBorder,
                },
                pressed && styles.tabButtonPressed,
              ]}
            >
              <View style={styles.tabHeaderRow}>
                <View
                  style={[
                    styles.tabDot,
                    { backgroundColor: item.accentColor },
                  ]}
                />
                <Text
                  style={[
                    styles.tabTitle,
                    selected && { color: item.accentColor },
                  ]}
                  numberOfLines={1}
                >
                  {item.name}
                </Text>
              </View>
              <Text style={styles.tabSub} numberOfLines={1}>
                {item.debutFloorLabel}
              </Text>
            </Pressable>
          );
        })}
      </View>

      {/* Main Dossier Layout: 2-Column on Landscape/Wide, Stacked on Narrow */}
      <View style={isWideLayout ? styles.wideSplit : styles.stackedSplit}>
        {/* Left Column: Real 3D Model Showcase + Key Profile Strip */}
        <View style={isWideLayout ? styles.leftColumn : styles.fullColumn}>
          <EnemyCodexModelPreview
            enemyType={entry.type}
            previewHeight={previewHeight}
          />

          <View
            style={[
              styles.quickProfileCard,
              { borderColor: entry.accentBorder },
            ]}
          >
            <View style={styles.quickProfileHeader}>
              <Text style={styles.entityTitle} testID="enemy-codex-entity-name">
                {entry.name.toUpperCase()}
              </Text>
              <Text style={[styles.entityDebut, { color: entry.accentColor }]}>
                {entry.debutFloorLabel}
              </Text>
            </View>
            <Text style={styles.entitySummary}>{entry.summary}</Text>

            <View style={styles.statGrid}>
              <StatCell
                label="CHASE SPEED"
                value={entry.stats.chaseSpeed}
                accentColor={entry.accentColor}
              />
              <StatCell
                label="ATTACK DAMAGE"
                value={entry.stats.attackDamage}
                accentColor={COLORS.danger}
              />
              <StatCell label="VISION CONE" value={`${entry.stats.visionRange} / ${entry.stats.visionFovDeg}`} />
              <StatCell label="SPRINT HEARING" value={entry.stats.hearingSprintRange} />
              <StatCell label="DETECT DELAY" value={entry.stats.detectionDelaySec} />
              <StatCell label="FLARE STUN" value={entry.stats.flareResistance} />
            </View>
          </View>
        </View>

        {/* Right Column: Authoritative Technical Dossier Cards */}
        <View style={isWideLayout ? styles.rightColumn : styles.fullColumn}>
          <InfoSectionCard
            title="VISUAL & AUDIO SIGNATURE"
            compact={isShortScreen}
            testID="enemy-codex-signature-card"
          >
            <InfoParagraph compact={isShortScreen}>
              <InfoStrong>Silhouette: </InfoStrong>
              {entry.silhouette}
            </InfoParagraph>
            <InfoParagraph compact={isShortScreen}>
              <InfoStrong>Audio Cues: </InfoStrong>
              {entry.audioCues}
            </InfoParagraph>
            <InfoParagraph compact={isShortScreen}>
              <InfoStrong>Minimap Marker: </InfoStrong>
              {entry.minimapNotes}
            </InfoParagraph>
          </InfoSectionCard>

          <InfoSectionCard
            title="MOVEMENT, PERCEPTION & COMBAT"
            compact={isShortScreen}
            testID="enemy-codex-stats-card"
          >
            <View style={styles.detailStatsGrid}>
              <StatCell label="PATROL" value={entry.stats.patrolSpeed} />
              <StatCell label="INVESTIGATE" value={entry.stats.investigateSpeed} />
              <StatCell label="CHASE (MAX)" value={`${entry.stats.chaseSpeed} (${entry.scalingCaps.chaseSpeedMax})`} />
              <StatCell label="TURN RATE" value={entry.stats.turnSpeed} />
              <StatCell label="WALK HEARING" value={entry.stats.hearingWalkRange} />
              <StatCell label="CLOSE AWARENESS" value={entry.stats.closeProximityRange} />
              <StatCell label="LOSE SIGHT" value={entry.stats.loseSightTimeSec} />
              <StatCell label="SEARCH TIME" value={entry.stats.searchDurationSec} />
              <StatCell label="MELEE REACH" value={entry.stats.attackRange} />
              <StatCell label="COOLDOWN" value={entry.stats.attackCooldownSec} />
              <StatCell label="HIT WINDUP" value={entry.stats.attackHitDelaySec} />
              <StatCell label="FLARE HITBOX" value={`${entry.dimensions.flareHitboxHeight} m`} />
            </View>

            <InfoParagraph compact={isShortScreen}>
              <InfoStrong>Pursuit & AI: </InfoStrong>
              {entry.behaviorNotes}
            </InfoParagraph>
            <InfoParagraph compact={isShortScreen}>
              <InfoStrong>Attack Profile: </InfoStrong>
              {entry.combatNotes}
            </InfoParagraph>
            <InfoParagraph compact={isShortScreen}>
              <InfoStrong>Floor Progression: </InfoStrong>
              {entry.progressionNotes}
            </InfoParagraph>
          </InfoSectionCard>

          <InfoSectionCard
            title="FLARE GUN INCAPACITATION BY FLOOR"
            compact={isShortScreen}
            testID="enemy-codex-flare-card"
          >
            <View style={styles.flareTable}>
              {entry.flareDurations.map((row) => (
                <View
                  key={row.level}
                  style={[
                    styles.flareCell,
                    row.isRevenantDebut && {
                      borderColor: entry.accentBorder,
                      backgroundColor: entry.accentSoftBg,
                    },
                  ]}
                >
                  <Text style={styles.flareLevelLabel}>{row.label}</Text>
                  <Text
                    style={[
                      styles.flareDurationValue,
                      { color: entry.accentColor },
                    ]}
                  >
                    {row.formatted}
                  </Text>
                </View>
              ))}
            </View>
            <InfoParagraph compact={isShortScreen}>
              Durations interpolate smoothly between floor milestones and match
              both Adventure progression and Developer Sandbox floor settings.
            </InfoParagraph>
          </InfoSectionCard>

          <InfoSectionCard
            title="SURVIVAL COUNTERPLAY"
            compact={isShortScreen}
            testID="enemy-codex-counterplay-card"
          >
            {entry.counterplayTips.map((tip, index) => (
              <InfoParagraph key={index} compact={isShortScreen}>
                <InfoStrong>{`${index + 1}. `}</InfoStrong>
                {tip}
              </InfoParagraph>
            ))}
          </InfoSectionCard>
        </View>
      </View>

      {/* Shared Facility Reference Card */}
      <InfoSectionCard
        title="SHARED FACILITY RULES & SANDBOX"
        compact={isShortScreen}
        testID="enemy-codex-shared-rules-card"
      >
        {CODEX_SHARED_INTERACTIONS.map((rule) => (
          <InfoParagraph key={rule.id} compact={isShortScreen}>
            <InfoStrong>{`${rule.title}: `}</InfoStrong>
            {rule.body}
          </InfoParagraph>
        ))}
      </InfoSectionCard>
    </View>
  );
}

/**
 * Full-screen Start Screen Enemy Codex view wrapped in `SubPageShell`.
 */
function EnemyCodexView({ visible, onClose }) {
  return (
    <SubPageShell
      visible={visible}
      onClose={onClose}
      title="ENEMY CODEX"
      subtitle="Field Reference — Wraith, Phantom & Revenant"
      accessibilityLabel="Enemy Codex"
      testID="enemy-codex-view"
    >
      <EnemyCodexContent />
    </SubPageShell>
  );
}

const MemoizedEnemyCodexView = memo(EnemyCodexView);
MemoizedEnemyCodexView.displayName = 'EnemyCodexView';

export default MemoizedEnemyCodexView;

const styles = StyleSheet.create({
  root: {
    width: '100%',
    gap: SPACING[3.5],
  },
  tabBar: {
    flexDirection: 'row',
    gap: SPACING[2],
    width: '100%',
  },
  tabButton: {
    flex: 1,
    paddingHorizontal: SPACING[3],
    paddingVertical: SPACING[2.5],
    borderRadius: RADII.lg,
    borderWidth: 1,
    borderColor: COLORS.panelBorder,
    backgroundColor: 'rgba(13, 21, 35, 0.86)',
    gap: 2,
  },
  tabButtonPressed: {
    opacity: 0.85,
  },
  tabHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING[1.5],
  },
  tabDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  tabTitle: {
    fontFamily: FONT_FAMILIES.sans,
    fontSize: TYPOGRAPHY.sizes.sm,
    fontWeight: FONT_WEIGHTS.bold,
    color: COLORS.textPrimary,
    letterSpacing: 0.5,
  },
  tabSub: {
    fontFamily: FONT_FAMILIES.sans,
    fontSize: 11,
    color: COLORS.textMuted,
  },
  wideSplit: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: SPACING[3.5],
    width: '100%',
  },
  stackedSplit: {
    flexDirection: 'column',
    gap: SPACING[3.5],
    width: '100%',
  },
  leftColumn: {
    flex: 5,
    gap: SPACING[3],
  },
  rightColumn: {
    flex: 7,
    gap: SPACING[3],
  },
  fullColumn: {
    width: '100%',
    gap: SPACING[3],
  },
  quickProfileCard: {
    padding: SPACING[3.5],
    borderRadius: RADII.lg,
    borderWidth: 1,
    backgroundColor: COLORS.panelSurfaceSoft,
    gap: SPACING[2.5],
  },
  quickProfileHeader: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: SPACING[2],
  },
  entityTitle: {
    fontFamily: FONT_FAMILIES.sans,
    fontSize: TYPOGRAPHY.sizes.lg,
    fontWeight: FONT_WEIGHTS.extrabold,
    color: COLORS.textPrimary,
    letterSpacing: 1.2,
  },
  entityDebut: {
    fontFamily: FONT_FAMILIES.sans,
    fontSize: TYPOGRAPHY.sizes.xs,
    fontWeight: FONT_WEIGHTS.semibold,
  },
  entitySummary: {
    fontFamily: FONT_FAMILIES.sans,
    fontSize: TYPOGRAPHY.sizes.xs,
    lineHeight: 19,
    color: COLORS.textSecondary,
  },
  statGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACING[2],
  },
  detailStatsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACING[1.5],
    marginBottom: SPACING[1],
  },
  statCell: {
    flexGrow: 1,
    flexBasis: '30%',
    minWidth: 100,
    paddingHorizontal: SPACING[2.5],
    paddingVertical: SPACING[2],
    borderRadius: RADII.md,
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.16)',
    backgroundColor: 'rgba(8, 13, 22, 0.72)',
    gap: 2,
  },
  statLabel: {
    fontFamily: FONT_FAMILIES.sans,
    fontSize: 10,
    fontWeight: FONT_WEIGHTS.semibold,
    color: COLORS.textMuted,
    letterSpacing: 0.6,
  },
  statValue: {
    fontFamily: FONT_FAMILIES.sans,
    fontSize: TYPOGRAPHY.sizes.xs,
    fontWeight: FONT_WEIGHTS.bold,
    color: COLORS.textPrimary,
  },
  flareTable: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACING[1.5],
    marginBottom: SPACING[1],
  },
  flareCell: {
    flexGrow: 1,
    flexBasis: '12%',
    minWidth: 64,
    paddingVertical: SPACING[1.5],
    paddingHorizontal: SPACING[2],
    borderRadius: RADII.md,
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.16)',
    backgroundColor: 'rgba(8, 13, 22, 0.72)',
    alignItems: 'center',
    gap: 2,
  },
  flareLevelLabel: {
    fontFamily: FONT_FAMILIES.sans,
    fontSize: 10,
    fontWeight: FONT_WEIGHTS.semibold,
    color: COLORS.textMuted,
  },
  flareDurationValue: {
    fontFamily: FONT_FAMILIES.sans,
    fontSize: TYPOGRAPHY.sizes.xs,
    fontWeight: FONT_WEIGHTS.bold,
  },
});
