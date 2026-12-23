import React, { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useKeyboardMetrics } from '../../hooks/useKeyboardMetrics';
import {
  COLLECTIBLE_ACTIVATION_MODE,
  COLLECTIBLE_DEFINITIONS,
  COLLECTIBLE_TYPES,
} from '../../game/mechanics/collectiblesConfig';
import { MAX_FLARE_AMMO } from '../../game/mechanics/flareGunConfig';
import { getShardBonusValue } from '../../game/mechanics/scoring';
import { COLORS, FONT_FAMILIES, RADII, SPACING } from '../../theme/tokens';

const ABILITY_DISPLAY_ORDER = Object.freeze([
  COLLECTIBLE_TYPES.HEALTH_CAPSULE,
  COLLECTIBLE_TYPES.ENERGY_CELL,
  COLLECTIBLE_TYPES.SPECTRAL_COMPASS,
  COLLECTIBLE_TYPES.PHANTOM_VEIL,
  COLLECTIBLE_TYPES.TIME_FRAGMENT,
  COLLECTIBLE_TYPES.WATCHERS_EYE,
  COLLECTIBLE_TYPES.ECHO_PULSE,
  COLLECTIBLE_TYPES.SPIRIT_LANTERN,
  COLLECTIBLE_TYPES.ECHO_REVEAL,
  COLLECTIBLE_TYPES.WARDING_CHARM,
  COLLECTIBLE_TYPES.SOUL_SHARDS,
  COLLECTIBLE_TYPES.FLARE_AMMO,
]);

const EFFECT_KEY_BY_TYPE = Object.freeze({
  [COLLECTIBLE_TYPES.SPECTRAL_COMPASS]: 'spectralCompassRemainingMs',
  [COLLECTIBLE_TYPES.PHANTOM_VEIL]: 'phantomVeilRemainingMs',
  [COLLECTIBLE_TYPES.TIME_FRAGMENT]: 'timeFragmentRemainingMs',
  [COLLECTIBLE_TYPES.WATCHERS_EYE]: 'watchersEyeRemainingMs',
  [COLLECTIBLE_TYPES.SPIRIT_LANTERN]: 'spiritLanternRemainingMs',
  [COLLECTIBLE_TYPES.ECHO_REVEAL]: 'echoRevealRemainingMs',
});

function formatRemainingSeconds(ms) {
  const numeric = Number(ms);
  if (!Number.isFinite(numeric) || numeric <= 0) return null;
  const secs = Math.max(1, Math.ceil(numeric / 1000));
  return `${secs}s`;
}

/**
 * Pure React Native geometric glyphs for each collectible/ability item so zero
 * Web/SVG dependencies are required while matching the visual identity of the
 * web Abilities Reference.
 */
function AbilityGlyph({ type, color, accentColor }) {
  const stroke = accentColor || color || COLORS.textPrimary;
  const fill = color || COLORS.primaryAmber;

  switch (type) {
    case 'key':
      return (
        <View style={glyphStyles.box}>
          <View style={[glyphStyles.keyRing, { borderColor: stroke }]} />
          <View style={[glyphStyles.keyStem, { backgroundColor: stroke }]} />
          <View style={[glyphStyles.keyToothA, { backgroundColor: stroke }]} />
          <View style={[glyphStyles.keyToothB, { backgroundColor: stroke }]} />
        </View>
      );

    case COLLECTIBLE_TYPES.HEALTH_CAPSULE:
      return (
        <View style={glyphStyles.box}>
          <View style={[glyphStyles.crossV, { backgroundColor: stroke }]} />
          <View style={[glyphStyles.crossH, { backgroundColor: stroke }]} />
        </View>
      );

    case COLLECTIBLE_TYPES.ENERGY_CELL:
      return (
        <View style={glyphStyles.box}>
          <View style={[glyphStyles.batteryCap, { backgroundColor: stroke }]} />
          <View style={[glyphStyles.batteryBody, { borderColor: stroke }]}>
            <View style={[glyphStyles.batteryFill, { backgroundColor: fill }]} />
          </View>
        </View>
      );

    case COLLECTIBLE_TYPES.SPECTRAL_COMPASS:
      return (
        <View style={glyphStyles.box}>
          <View style={[glyphStyles.circleOuter, { borderColor: stroke }]} />
          <View style={[glyphStyles.compassNeedle, { backgroundColor: fill }]} />
          <View style={[glyphStyles.centerDot, { backgroundColor: stroke }]} />
        </View>
      );

    case COLLECTIBLE_TYPES.PHANTOM_VEIL:
      return (
        <View style={glyphStyles.box}>
          <View style={[glyphStyles.veilDome, { borderColor: stroke }]} />
          <View style={[glyphStyles.veilCore, { backgroundColor: fill }]} />
        </View>
      );

    case COLLECTIBLE_TYPES.TIME_FRAGMENT:
      return (
        <View style={glyphStyles.box}>
          <View style={[glyphStyles.hourglassTop, { borderColor: stroke }]} />
          <View style={[glyphStyles.hourglassBot, { borderColor: stroke }]} />
          <View style={[glyphStyles.centerDot, { backgroundColor: fill }]} />
        </View>
      );

    case COLLECTIBLE_TYPES.WATCHERS_EYE:
      return (
        <View style={glyphStyles.box}>
          <View style={[glyphStyles.eyeOuter, { borderColor: stroke }]} />
          <View style={[glyphStyles.eyeIris, { backgroundColor: fill }]} />
        </View>
      );

    case COLLECTIBLE_TYPES.ECHO_PULSE:
      return (
        <View style={glyphStyles.box}>
          <View style={[glyphStyles.pulseOuter, { borderColor: stroke }]} />
          <View style={[glyphStyles.pulseInner, { borderColor: fill }]} />
          <View style={[glyphStyles.centerDot, { backgroundColor: stroke }]} />
        </View>
      );

    case COLLECTIBLE_TYPES.SPIRIT_LANTERN:
      return (
        <View style={glyphStyles.box}>
          <View style={[glyphStyles.lanternFrame, { borderColor: stroke }]}>
            <View style={[glyphStyles.lanternFlame, { backgroundColor: fill }]} />
          </View>
        </View>
      );

    case COLLECTIBLE_TYPES.ECHO_REVEAL:
      return (
        <View style={glyphStyles.box}>
          <View style={[glyphStyles.pathNodeA, { backgroundColor: stroke }]} />
          <View style={[glyphStyles.pathLine, { backgroundColor: fill }]} />
          <View style={[glyphStyles.pathNodeB, { backgroundColor: stroke }]} />
        </View>
      );

    case COLLECTIBLE_TYPES.WARDING_CHARM:
      return (
        <View style={glyphStyles.box}>
          <View style={[glyphStyles.shieldOuter, { borderColor: stroke }]}>
            <View style={[glyphStyles.shieldInner, { backgroundColor: fill }]} />
          </View>
        </View>
      );

    case COLLECTIBLE_TYPES.SOUL_SHARDS:
      return (
        <View style={glyphStyles.box}>
          <View
            style={[
              glyphStyles.diamond,
              { borderColor: stroke, backgroundColor: `${fill}44` },
            ]}
          />
        </View>
      );

    case COLLECTIBLE_TYPES.FLARE_AMMO:
      return (
        <View style={glyphStyles.box}>
          <View style={[glyphStyles.flareTip, { backgroundColor: stroke }]} />
          <View style={[glyphStyles.flareShell, { borderColor: stroke, backgroundColor: `${fill}55` }]} />
        </View>
      );

    default:
      return (
        <View style={glyphStyles.box}>
          <View style={[glyphStyles.centerDot, { backgroundColor: stroke }]} />
        </View>
      );
  }
}

/**
 * Native Abilities Reference sub-view for the Pause Screen.
 *
 * Displays live Keys & Soul Shards counters plus the complete 12-item
 * collectible/ability reference grid with held counts, active timers,
 * effect summaries, and descriptions.
 */
export default function AbilitiesContent({
  inventory = {},
  activeEffects = {},
  keysCollected = 0,
  totalKeys = 0,
  shardsCollected = 0,
  totalShards = 0,
  flareAmmo = 0,
  maxFlareAmmo = MAX_FLARE_AMMO,
  objectivesEnabled = true,
}) {
  const { stableWidth: width } = useKeyboardMetrics();

  const columnCount = useMemo(() => {
    if (width >= 820) return 3;
    if (width >= 500) return 2;
    return 1;
  }, [width]);

  const abilityRows = useMemo(() => {
    const rows = [];
    for (let i = 0; i < ABILITY_DISPLAY_ORDER.length; i += columnCount) {
      rows.push(ABILITY_DISPLAY_ORDER.slice(i, i + columnCount));
    }
    return rows;
  }, [columnCount]);

  const safeKeysCollected = Math.max(0, Math.floor(Number(keysCollected) || 0));
  const safeTotalKeys = Math.max(0, Math.floor(Number(totalKeys) || 0));
  const safeShardsCollected = Math.max(0, Math.floor(Number(shardsCollected) || 0));
  const safeTotalShards = Math.max(0, Math.floor(Number(totalShards) || 0));
  const safeMaxFlare = Math.max(1, Math.floor(Number(maxFlareAmmo) || MAX_FLARE_AMMO));
  const safeFlareAmmo = Math.max(
    0,
    Math.min(safeMaxFlare, Math.floor(Number(flareAmmo) || 0))
  );

  const safeInventory = inventory && typeof inventory === 'object' ? inventory : {};
  const safeEffects =
    activeEffects && typeof activeEffects === 'object' ? activeEffects : {};

  return (
    <View style={styles.container} testID="pause-abilities-content">
      {/* Top 2-Column Progression Summary (Keys & Soul Shards) */}
      <View style={styles.summaryRow}>
        <View style={[styles.summaryCard, styles.summaryCardKeys]}>
          <View style={[styles.summaryIconBadge, styles.summaryIconKeys]}>
            <AbilityGlyph type="key" color="#f59e0b" accentColor="#fde68a" />
          </View>
          <View style={styles.summaryCopy}>
            <Text style={styles.summaryLabel}>KEYCARDS</Text>
            <Text style={styles.summaryValue}>
              {objectivesEnabled
                ? `${safeKeysCollected} / ${safeTotalKeys}`
                : 'DISABLED'}
            </Text>
          </View>
          <Text style={styles.summaryHint}>
            {objectivesEnabled
              ? safeTotalKeys > 0 && safeKeysCollected >= safeTotalKeys
                ? 'Exit Unlocked'
                : 'Unlock Exit'
              : 'Free Exit'}
          </Text>
        </View>

        <View style={[styles.summaryCard, styles.summaryCardShards]}>
          <View style={[styles.summaryIconBadge, styles.summaryIconShards]}>
            <AbilityGlyph
              type={COLLECTIBLE_TYPES.SOUL_SHARDS}
              color="#a855f7"
              accentColor="#e9d5ff"
            />
          </View>
          <View style={styles.summaryCopy}>
            <Text style={styles.summaryLabel}>SOUL SHARDS</Text>
            <Text style={styles.summaryValue}>
              {`${safeShardsCollected} / ${safeTotalShards}`}
            </Text>
          </View>
          <Text style={styles.summaryHint}>{`+${getShardBonusValue()} Score Each`}</Text>
        </View>
      </View>

      {/* 12-Item Collectible & Ability Grid */}
      <View style={styles.grid}>
        {abilityRows.map((row) => (
          <View key={row.join('-')} style={styles.gridRow}>
            {row.map((type) => {
              const def = COLLECTIBLE_DEFINITIONS[type];
              if (!def) return null;

              const effectKey = EFFECT_KEY_BY_TYPE[type] || null;
              const remainingMs = effectKey
                ? Number(safeEffects[effectKey]) || 0
                : 0;
              const remainingText = formatRemainingSeconds(remainingMs);
              const isTimedActive = Boolean(remainingText);

              let statusLabel = '';
              let isHighlighted = isTimedActive;

              if (type === COLLECTIBLE_TYPES.WARDING_CHARM) {
                const count = Math.max(
                  0,
                  Math.floor(Number(safeEffects.wardingCharmsCount) || 0)
                );
                statusLabel = `Equipped: ${count}`;
                if (count > 0) isHighlighted = true;
              } else if (type === COLLECTIBLE_TYPES.SOUL_SHARDS) {
                statusLabel = `Collected: ${safeShardsCollected}/${safeTotalShards}`;
                if (safeShardsCollected > 0) isHighlighted = true;
              } else if (type === COLLECTIBLE_TYPES.FLARE_AMMO) {
                statusLabel = `Carried: ${safeFlareAmmo}/${safeMaxFlare}`;
                if (safeFlareAmmo > 0) isHighlighted = true;
              } else {
                const heldCount = Math.max(
                  0,
                  Math.floor(Number(safeInventory[type]) || 0)
                );
                statusLabel = `Held: ${heldCount}`;
                if (heldCount > 0) isHighlighted = true;
              }

              const badgeText = isTimedActive
                ? `ACTIVE ${remainingText}`
                : def.activation === COLLECTIBLE_ACTIVATION_MODE.MANUAL
                  ? def.hotkeyLabel
                  : def.activation === COLLECTIBLE_ACTIVATION_MODE.PASSIVE
                    ? 'PASSIVE'
                    : def.hotkeyLabel.toUpperCase();

              return (
                <View key={type} style={styles.gridCell}>
                  <View
                    style={[
                      styles.card,
                      isHighlighted && {
                        borderColor: `${def.color}88`,
                        backgroundColor: 'rgba(18, 26, 40, 0.94)',
                      },
                    ]}
                    testID={`ability-card-${type}`}
                  >
                    <View style={styles.cardHeader}>
                      <View
                        style={[
                          styles.iconBadge,
                          {
                            borderColor: `${def.color}66`,
                            backgroundColor: `${def.color}1C`,
                          },
                        ]}
                      >
                        <AbilityGlyph
                          type={type}
                          color={def.color}
                          accentColor={def.accentColor}
                        />
                      </View>

                      <View style={styles.cardTitleWrap}>
                        <Text style={styles.cardTitle} numberOfLines={1}>
                          {def.name}
                        </Text>
                        <Text
                          style={[styles.cardEffect, { color: def.accentColor }]}
                          numberOfLines={1}
                        >
                          {def.effectSummary}
                        </Text>
                      </View>

                      <View
                        style={[
                          styles.badge,
                          isTimedActive
                            ? {
                                backgroundColor: `${def.color}2E`,
                                borderColor: def.color,
                              }
                            : styles.badgeDefault,
                        ]}
                      >
                        <Text
                          style={[
                            styles.badgeText,
                            isTimedActive && { color: def.accentColor },
                          ]}
                          numberOfLines={1}
                        >
                          {badgeText}
                        </Text>
                      </View>
                    </View>

                    <Text style={styles.cardDescription}>
                      {def.description}
                    </Text>

                    <View style={styles.cardFooter}>
                      <Text
                        style={[
                          styles.cardStatus,
                          isHighlighted && { color: COLORS.textPrimary },
                        ]}
                      >
                        {statusLabel}
                      </Text>
                      <Text style={styles.cardCategory}>
                        {def.category.toUpperCase()}
                      </Text>
                    </View>
                  </View>
                </View>
              );
            })}
            {row.length < columnCount
              ? Array.from({ length: columnCount - row.length }).map(
                  (_, spacerIndex) => (
                    <View
                      key={`spacer-${spacerIndex}`}
                      style={styles.gridCell}
                    />
                  )
                )
              : null}
          </View>
        ))}
      </View>
    </View>
  );
}

const glyphStyles = StyleSheet.create({
  box: {
    width: 18,
    height: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  keyRing: {
    position: 'absolute',
    left: 1,
    width: 7,
    height: 7,
    borderRadius: 4,
    borderWidth: 1.8,
  },
  keyStem: {
    position: 'absolute',
    left: 7,
    width: 9,
    height: 2,
    borderRadius: 1,
  },
  keyToothA: {
    position: 'absolute',
    right: 3,
    top: 10,
    width: 2,
    height: 3.5,
  },
  keyToothB: {
    position: 'absolute',
    right: 6,
    top: 10,
    width: 2,
    height: 2.5,
  },
  crossV: {
    position: 'absolute',
    width: 4,
    height: 12,
    borderRadius: 1,
  },
  crossH: {
    position: 'absolute',
    width: 12,
    height: 4,
    borderRadius: 1,
  },
  batteryCap: {
    width: 5,
    height: 2,
    borderTopLeftRadius: 1,
    borderTopRightRadius: 1,
    marginBottom: 1,
  },
  batteryBody: {
    width: 10,
    height: 12,
    borderWidth: 1.6,
    borderRadius: 2,
    padding: 1.5,
    justifyContent: 'flex-end',
  },
  batteryFill: {
    width: '100%',
    height: '65%',
    borderRadius: 1,
  },
  circleOuter: {
    position: 'absolute',
    width: 14,
    height: 14,
    borderRadius: 7,
    borderWidth: 1.6,
  },
  compassNeedle: {
    position: 'absolute',
    width: 2.2,
    height: 9,
    borderRadius: 1,
    transform: [{ rotate: '35deg' }],
  },
  centerDot: {
    width: 3.5,
    height: 3.5,
    borderRadius: 2,
  },
  veilDome: {
    width: 12,
    height: 13,
    borderWidth: 1.6,
    borderTopLeftRadius: 6,
    borderTopRightRadius: 6,
    borderBottomLeftRadius: 2,
    borderBottomRightRadius: 2,
  },
  veilCore: {
    position: 'absolute',
    width: 5,
    height: 5,
    borderRadius: 2.5,
  },
  hourglassTop: {
    width: 10,
    height: 6,
    borderWidth: 1.5,
    borderBottomLeftRadius: 5,
    borderBottomRightRadius: 5,
  },
  hourglassBot: {
    width: 10,
    height: 6,
    borderWidth: 1.5,
    borderTopLeftRadius: 5,
    borderTopRightRadius: 5,
    marginTop: -1,
  },
  eyeOuter: {
    width: 14,
    height: 9,
    borderRadius: 5,
    borderWidth: 1.6,
  },
  eyeIris: {
    position: 'absolute',
    width: 5,
    height: 5,
    borderRadius: 2.5,
  },
  pulseOuter: {
    position: 'absolute',
    width: 15,
    height: 15,
    borderRadius: 7.5,
    borderWidth: 1.3,
    opacity: 0.75,
  },
  pulseInner: {
    position: 'absolute',
    width: 9,
    height: 9,
    borderRadius: 4.5,
    borderWidth: 1.5,
  },
  lanternFrame: {
    width: 11,
    height: 13,
    borderRadius: 3,
    borderWidth: 1.6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  lanternFlame: {
    width: 5,
    height: 7,
    borderRadius: 2.5,
  },
  pathNodeA: {
    position: 'absolute',
    left: 2,
    bottom: 3,
    width: 4,
    height: 4,
    borderRadius: 2,
  },
  pathNodeB: {
    position: 'absolute',
    right: 2,
    top: 3,
    width: 4,
    height: 4,
    borderRadius: 2,
  },
  pathLine: {
    width: 12,
    height: 2,
    borderRadius: 1,
    transform: [{ rotate: '-35deg' }],
  },
  shieldOuter: {
    width: 12,
    height: 14,
    borderWidth: 1.6,
    borderTopLeftRadius: 2,
    borderTopRightRadius: 2,
    borderBottomLeftRadius: 6,
    borderBottomRightRadius: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  shieldInner: {
    width: 5,
    height: 6,
    borderBottomLeftRadius: 3,
    borderBottomRightRadius: 3,
  },
  diamond: {
    width: 10,
    height: 10,
    borderWidth: 1.6,
    borderRadius: 1.5,
    transform: [{ rotate: '45deg' }],
  },
  flareTip: {
    width: 6,
    height: 4,
    borderTopLeftRadius: 3,
    borderTopRightRadius: 3,
    marginBottom: 1,
  },
  flareShell: {
    width: 8,
    height: 10,
    borderWidth: 1.5,
    borderRadius: 1.5,
  },
});

const styles = StyleSheet.create({
  container: {
    width: '100%',
    gap: SPACING[3],
  },
  summaryRow: {
    width: '100%',
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACING[3],
  },
  summaryCard: {
    flex: 1,
    minWidth: 200,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING[3],
    paddingVertical: 11,
    paddingHorizontal: SPACING[4],
    borderRadius: RADII.md,
    borderWidth: 1,
    backgroundColor: COLORS.hudSurfaceCard,
  },
  summaryCardKeys: {
    borderColor: 'rgba(245, 158, 11, 0.36)',
  },
  summaryCardShards: {
    borderColor: COLORS.shardVioletBorder,
  },
  summaryIconBadge: {
    width: 34,
    height: 34,
    borderRadius: RADII.sm,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  summaryIconKeys: {
    borderColor: COLORS.playerBorderStrong,
    backgroundColor: COLORS.playerSubtleBg,
  },
  summaryIconShards: {
    borderColor: COLORS.shardVioletBorderStrong,
    backgroundColor: COLORS.shardVioletSubtleBg,
  },
  summaryCopy: {
    flex: 1,
    minWidth: 0,
  },
  summaryLabel: {
    fontFamily: FONT_FAMILIES.mono.bold,
    fontSize: 12,
    letterSpacing: 1.1,
    color: COLORS.textSecondary,
  },
  summaryValue: {
    fontFamily: FONT_FAMILIES.display.bold,
    fontSize: 18,
    color: COLORS.textPrimary,
    marginTop: 1,
  },
  summaryHint: {
    fontFamily: FONT_FAMILIES.mono.semiBold,
    fontSize: 12,
    color: COLORS.textMuted,
  },
  grid: {
    width: '100%',
    gap: SPACING[3],
  },
  gridRow: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'stretch',
    gap: SPACING[3],
  },
  gridCell: {
    flex: 1,
    minWidth: 0,
  },
  card: {
    flex: 1,
    backgroundColor: 'rgba(13, 19, 30, 0.88)',
    borderWidth: 1,
    borderColor: COLORS.borderStone,
    borderRadius: 10,
    padding: SPACING[3],
    gap: SPACING[2],
    justifyContent: 'space-between',
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  iconBadge: {
    width: 32,
    height: 32,
    borderRadius: RADII.sm,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  cardTitleWrap: {
    flex: 1,
    minWidth: 0,
  },
  cardTitle: {
    fontFamily: FONT_FAMILIES.display.bold,
    fontSize: 14,
    color: COLORS.textPrimary,
  },
  cardEffect: {
    fontFamily: FONT_FAMILIES.mono.semiBold,
    fontSize: 12,
    marginTop: 1,
  },
  badge: {
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: RADII.xs,
    borderWidth: 1,
    flexShrink: 0,
  },
  badgeDefault: {
    backgroundColor: 'rgba(24, 35, 52, 0.9)',
    borderColor: COLORS.borderStone,
  },
  badgeText: {
    fontFamily: FONT_FAMILIES.mono.bold,
    fontSize: 12,
    letterSpacing: 0.6,
    color: COLORS.textSecondary,
  },
  cardDescription: {
    fontFamily: FONT_FAMILIES.body.regular,
    fontSize: 12.5,
    lineHeight: 18,
    color: COLORS.textSecondary,
  },
  cardFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 6,
    borderTopWidth: 1,
    borderTopColor: 'rgba(44, 59, 82, 0.55)',
  },
  cardStatus: {
    fontFamily: FONT_FAMILIES.mono.semiBold,
    fontSize: 12,
    color: COLORS.textMuted,
  },
  cardCategory: {
    fontFamily: FONT_FAMILIES.mono.regular,
    fontSize: 12,
    letterSpacing: 0.9,
    color: COLORS.textPlaceholder,
  },
});
