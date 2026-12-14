import React, { memo, useEffect, useRef } from 'react';
import {
  Animated,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import {
  BATTERY_HUD_LEVELS,
  DEFAULT_MAX_BATTERY,
  resolveBatteryHudLevel,
} from '../../game/mechanics/flashlightConfig';
import {
  COLORS,
  FONT_FAMILIES,
  FONT_WEIGHTS,
  RADII,
  SPACING,
} from '../../theme/tokens';

/**
 * Compact dark-industrial Torch / Flashlight battery indicator for THE ABYSS Android.
 *
 * Mirrors web `MazeViewport3D.jsx` battery HUD behavior:
 * - Lit (`active && battery > 0`): warm amber `#fbbf24` icon highlight + ON badge.
 * - Normal (`> 45%`): neutral readable slate readout and cool beam-charge track.
 * - Warning (`<= 45%`): amber `#fbbf24` percentage readout and bar fill.
 * - Critical (`<= 20%`): crimson `#f87171` percentage readout, fill, and
 *   600ms pulse animation (disabled when `reducedMotion` is enabled).
 *
 * Uses `pointerEvents="none"` so it never intercepts camera look gestures.
 */
function FlashlightIndicator({
  visible = true,
  active = false,
  isLit = false,
  battery = DEFAULT_MAX_BATTERY,
  maxBattery = DEFAULT_MAX_BATTERY,
  level: levelInput = null,
  isFlickering = false,
  reducedMotion = false,
  style = null,
  testID = 'flashlight-indicator',
}) {
  const { width: windowWidth } = useWindowDimensions();
  const pulseAnim = useRef(new Animated.Value(1)).current;

  const safeMax =
    Number.isFinite(maxBattery) && maxBattery > 0
      ? maxBattery
      : DEFAULT_MAX_BATTERY;
  const safeBattery = Number.isFinite(battery)
    ? Math.max(0, Math.min(safeMax, battery))
    : safeMax;
  const ratio = safeBattery / safeMax;
  const percent = Math.round(ratio * 100);
  const level = levelInput || resolveBatteryHudLevel(percent);

  const isCritical = level === BATTERY_HUD_LEVELS.CRITICAL;
  const isWarning = level === BATTERY_HUD_LEVELS.WARNING;
  const lit = Boolean((isLit || active) && safeBattery > 0);

  useEffect(() => {
    if (!visible || !isCritical || reducedMotion) {
      pulseAnim.stopAnimation();
      pulseAnim.setValue(1);
      return undefined;
    }

    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulseAnim, {
          toValue: 0.45,
          duration: 300,
          useNativeDriver: true,
        }),
        Animated.timing(pulseAnim, {
          toValue: 1,
          duration: 300,
          useNativeDriver: true,
        }),
      ])
    );
    loop.start();

    return () => {
      loop.stop();
      pulseAnim.stopAnimation();
      pulseAnim.setValue(1);
    };
  }, [isCritical, pulseAnim, reducedMotion, visible]);

  if (!visible) {
    return null;
  }

  const gaugeWidth = Math.max(
    106,
    Math.min(138, Math.round(windowWidth * 0.155))
  );

  const accessibilityLabel = `Torch ${lit ? 'on' : 'off'}, battery ${percent} percent${
    isCritical ? ', critical' : isWarning ? ', low' : ''
  }`;

  const containerStyle = [
    styles.container,
    { width: gaugeWidth },
    isCritical
      ? styles.containerCritical
      : lit
        ? styles.containerLit
        : isWarning
          ? styles.containerWarning
          : null,
    style,
  ];

  const fillColorStyle = isCritical
    ? styles.fillCritical
    : lit || isWarning
      ? styles.fillAmber
      : styles.fillOff;

  const readoutColorStyle = isCritical
    ? styles.readoutCritical
    : isWarning
      ? styles.readoutWarning
      : lit
        ? styles.readoutLit
        : styles.readoutNormal;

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
        <View style={styles.titleGroup}>
          <View style={styles.torchGlyph} accessible={false}>
            <View
              style={[
                styles.torchHandle,
                lit ? styles.torchHandleLit : null,
              ]}
            />
            <View
              style={[
                styles.torchHead,
                lit ? styles.torchHeadLit : null,
              ]}
            />
            {lit ? (
              <View
                style={[
                  styles.torchBeam,
                  isFlickering ? styles.torchBeamFlicker : null,
                ]}
              />
            ) : null}
          </View>
          <Text style={[styles.title, lit ? styles.titleLit : null]}>TORCH</Text>
        </View>

        <Animated.Text
          style={[
            styles.percentText,
            readoutColorStyle,
            isCritical && !reducedMotion ? { opacity: pulseAnim } : null,
          ]}
          testID={`${testID}-value`}
        >
          {`${percent}%`}
        </Animated.Text>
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
      </View>
    </View>
  );
}

const MemoizedFlashlightIndicator = memo(FlashlightIndicator);
MemoizedFlashlightIndicator.displayName = 'FlashlightIndicator';

export default MemoizedFlashlightIndicator;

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
  containerLit: {
    borderColor: 'rgba(251, 191, 36, 0.6)',
    backgroundColor: 'rgba(22, 19, 14, 0.84)',
  },
  containerWarning: {
    borderColor: COLORS.warningBorder,
  },
  containerCritical: {
    borderColor: COLORS.errorBorder,
    backgroundColor: 'rgba(28, 12, 18, 0.84)',
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING[1],
    minHeight: 12,
  },
  titleGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  torchGlyph: {
    flexDirection: 'row',
    alignItems: 'center',
    width: 14,
    height: 10,
  },
  torchHandle: {
    width: 6,
    height: 3.5,
    borderRadius: 1,
    backgroundColor: '#94a3b8',
  },
  torchHandleLit: {
    backgroundColor: '#fbbf24',
  },
  torchHead: {
    width: 3,
    height: 6,
    borderTopRightRadius: 1,
    borderBottomRightRadius: 1,
    backgroundColor: '#94a3b8',
  },
  torchHeadLit: {
    backgroundColor: '#fde68a',
  },
  torchBeam: {
    width: 4,
    height: 7,
    marginLeft: 1,
    borderTopRightRadius: 3,
    borderBottomRightRadius: 3,
    backgroundColor: 'rgba(251, 191, 36, 0.55)',
  },
  torchBeamFlicker: {
    backgroundColor: 'rgba(248, 113, 113, 0.65)',
  },
  title: {
    fontFamily: FONT_FAMILIES.mono.semiBold,
    fontWeight: FONT_WEIGHTS.semiBold,
    fontSize: 8.5,
    letterSpacing: 1.0,
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  titleLit: {
    color: '#fde68a',
  },
  percentText: {
    fontFamily: FONT_FAMILIES.mono.bold,
    fontWeight: FONT_WEIGHTS.bold,
    fontSize: 8.5,
    letterSpacing: 0.6,
    includeFontPadding: false,
  },
  readoutNormal: {
    color: COLORS.textPrimary,
  },
  readoutLit: {
    color: '#fde68a',
  },
  readoutWarning: {
    color: '#fbbf24',
  },
  readoutCritical: {
    color: '#f87171',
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
  fillOff: {
    backgroundColor: '#94a3b8',
  },
  fillAmber: {
    backgroundColor: '#fbbf24',
  },
  fillCritical: {
    backgroundColor: '#f87171',
  },
});
