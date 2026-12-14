import React, { memo } from 'react';
import { StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import {
  DEFAULT_MAX_STAMINA,
  LOW_STAMINA_RATIO_THRESHOLD,
  STAMINA_STATUS,
  resolveStaminaStatus,
} from '../../game/three/staminaHudUtils';
import {
  COLORS,
  FONT_FAMILIES,
  FONT_WEIGHTS,
  RADII,
  SPACING,
} from '../../theme/tokens';

/**
 * Compact dark-industrial stamina indicator for THE ABYSS Android.
 *
 * Strictly reflects authoritative `PlayerController` stamina & exhaustion state:
 * - Normal stamina: cool cyan bar, minimal footprint with zero noisy copy.
 * - Low stamina (<= 35%): amber warning bar + concise `LOW` indicator.
 * - Exhausted: crimson bar + recovery threshold tick + `EXHAUSTED` tag.
 *
 * Uses `pointerEvents="none"` so it never intercepts camera look swipes.
 */
function StaminaIndicator({
  visible = true,
  stamina = DEFAULT_MAX_STAMINA,
  maxStamina = DEFAULT_MAX_STAMINA,
  isExhausted = false,
  isSprinting = false,
  status: statusInput = null,
  reducedMotion = false,
  style = null,
  testID = 'stamina-indicator',
}) {
  const { width: windowWidth } = useWindowDimensions();

  if (!visible) {
    return null;
  }

  const safeMax =
    Number.isFinite(maxStamina) && maxStamina > 0
      ? maxStamina
      : DEFAULT_MAX_STAMINA;
  const safeStamina = Number.isFinite(stamina)
    ? Math.max(0, Math.min(safeMax, stamina))
    : safeMax;
  const ratio = safeStamina / safeMax;
  const percent = Math.round(ratio * 100);
  const status =
    statusInput ||
    resolveStaminaStatus({
      stamina: safeStamina,
      maxStamina: safeMax,
      isExhausted,
    });

  const isExhaustedState = status === STAMINA_STATUS.EXHAUSTED;
  const isLowState = status === STAMINA_STATUS.LOW;

  const gaugeWidth = Math.max(
    106,
    Math.min(138, Math.round(windowWidth * 0.155))
  );
  const recoveryThresholdLeftPercent = Math.round(
    LOW_STAMINA_RATIO_THRESHOLD * 100
  );

  const badgeText = isExhaustedState
    ? 'EXHAUSTED'
    : isLowState
      ? 'LOW'
      : isSprinting
        ? 'SPRINT'
        : null;

  const accessibilityLabel = isExhaustedState
    ? `Stamina ${percent} percent, exhausted`
    : isLowState
      ? `Stamina ${percent} percent, low`
      : isSprinting
        ? `Stamina ${percent} percent, sprinting`
        : `Stamina ${percent} percent`;

  const containerStyle = [
    styles.container,
    { width: gaugeWidth },
    isExhaustedState
      ? styles.containerExhausted
      : isLowState
        ? styles.containerLow
        : isSprinting
          ? styles.containerSprinting
          : null,
    style,
  ];

  const fillColorStyle = isExhaustedState
    ? styles.fillExhausted
    : isLowState
      ? styles.fillLow
      : isSprinting
        ? styles.fillSprinting
        : styles.fillNormal;

  const badgeStyle = isExhaustedState
    ? styles.badgeExhausted
    : isLowState
      ? styles.badgeLow
      : styles.badgeSprinting;

  return (
    <View
      pointerEvents="none"
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={accessibilityLabel}
      accessibilityValue={{ min: 0, max: 100, now: percent }}
      style={containerStyle}
      testID={testID}
    >
      <View style={styles.headerRow}>
        <Text style={styles.title}>STAMINA</Text>
        {badgeText ? (
          <Text
            style={[
              styles.badgeText,
              badgeStyle,
              reducedMotion ? styles.badgeStatic : null,
            ]}
            testID={`${testID}-status`}
          >
            {badgeText}
          </Text>
        ) : null}
      </View>

      <View style={styles.track} testID={`${testID}-track`}>
        <View
          style={[
            styles.fill,
            fillColorStyle,
            { width: `${percent}%` },
          ]}
          testID={`${testID}-fill`}
        />
        {isExhaustedState || isLowState ? (
          <View
            style={[
              styles.thresholdTick,
              { left: `${recoveryThresholdLeftPercent}%` },
            ]}
            testID={`${testID}-threshold`}
          />
        ) : null}
      </View>
    </View>
  );
}

const MemoizedStaminaIndicator = memo(StaminaIndicator);
MemoizedStaminaIndicator.displayName = 'StaminaIndicator';

export default MemoizedStaminaIndicator;

const styles = StyleSheet.create({
  container: {
    paddingVertical: SPACING[1],
    paddingHorizontal: SPACING[2],
    borderRadius: RADII.xs,
    backgroundColor: 'rgba(12, 18, 28, 0.8)',
    borderWidth: 1,
    borderColor: COLORS.borderActive,
    gap: 3,
  },
  containerSprinting: {
    borderColor: COLORS.infoBorder,
  },
  containerLow: {
    borderColor: COLORS.warningBorder,
  },
  containerExhausted: {
    borderColor: COLORS.errorBorder,
    backgroundColor: 'rgba(28, 12, 18, 0.84)',
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING[1],
    minHeight: 11,
  },
  title: {
    fontFamily: FONT_FAMILIES.mono.semiBold,
    fontWeight: FONT_WEIGHTS.semiBold,
    fontSize: 8.5,
    letterSpacing: 1.0,
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  badgeText: {
    fontFamily: FONT_FAMILIES.mono.bold,
    fontWeight: FONT_WEIGHTS.bold,
    fontSize: 8,
    letterSpacing: 0.7,
    includeFontPadding: false,
  },
  badgeStatic: {
    opacity: 0.95,
  },
  badgeSprinting: {
    color: COLORS.cyan,
  },
  badgeLow: {
    color: COLORS.player,
  },
  badgeExhausted: {
    color: COLORS.dangerHover,
  },
  track: {
    position: 'relative',
    width: '100%',
    height: 4,
    borderRadius: RADII.xs,
    backgroundColor: 'rgba(241, 245, 249, 0.1)',
    overflow: 'hidden',
  },
  fill: {
    height: '100%',
    borderRadius: RADII.xs,
  },
  fillNormal: {
    backgroundColor: COLORS.cyan,
  },
  fillSprinting: {
    backgroundColor: COLORS.cyan,
  },
  fillLow: {
    backgroundColor: COLORS.player,
  },
  fillExhausted: {
    backgroundColor: COLORS.danger,
  },
  thresholdTick: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    width: 1.5,
    backgroundColor: 'rgba(241, 245, 249, 0.55)',
  },
});
