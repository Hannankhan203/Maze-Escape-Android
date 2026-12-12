import React, { useCallback, useRef } from 'react';
import {
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import {
  COLORS,
  FONT_FAMILIES,
  FONT_WEIGHTS,
  RADII,
  SPACING,
  TYPOGRAPHY,
} from '../../theme/tokens';

function snapAndClamp(rawValue, min, max, step) {
  const clamped = Math.max(min, Math.min(max, rawValue));
  if (!Number.isFinite(step) || step <= 0) {
    return clamped;
  }
  const steps = Math.round((clamped - min) / step);
  const snapped = min + steps * step;
  const clampedSnapped = Math.max(min, Math.min(max, snapped));
  return Number(clampedSnapped.toFixed(4));
}

function ScopeTag({ label, active = false }) {
  if (!label) return null;
  return (
    <View
      style={[
        styles.scopeTag,
        active ? styles.scopeTagActive : styles.scopeTagStored,
      ]}
    >
      <Text
        style={[
          styles.scopeTagText,
          active ? styles.scopeTagTextActive : styles.scopeTagTextStored,
        ]}
      >
        {label}
      </Text>
    </View>
  );
}

/**
 * Tactile stone-slab toggle switch row with clear active/pending labeling.
 */
export function SettingsToggleRow({
  title,
  description = '',
  value = false,
  onValueChange,
  disabled = false,
  scopeTag = '',
  scopeActive = false,
  testID,
}) {
  const checked = Boolean(value);

  const handlePress = useCallback(() => {
    if (disabled || typeof onValueChange !== 'function') return;
    onValueChange(!checked);
  }, [disabled, onValueChange, checked]);

  return (
    <Pressable
      onPress={handlePress}
      disabled={disabled}
      accessibilityRole="switch"
      accessibilityLabel={title}
      accessibilityHint={description}
      accessibilityState={{ checked, disabled: Boolean(disabled) }}
      testID={testID}
      style={({ pressed }) => [
        styles.rowCard,
        pressed && !disabled && styles.rowCardPressed,
        disabled && styles.rowCardDisabled,
      ]}
    >
      <View style={styles.rowHeader}>
        <View style={styles.rowTextBlock}>
          <View style={styles.titleLine}>
            <Text style={styles.rowTitle}>{title}</Text>
            <ScopeTag label={scopeTag} active={scopeActive} />
          </View>
          {description ? (
            <Text style={styles.rowDescription}>{description}</Text>
          ) : null}
        </View>

        <View
          style={[
            styles.switchTrack,
            checked ? styles.switchTrackOn : styles.switchTrackOff,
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
      </View>
    </Pressable>
  );
}

/**
 * Pure React Native stepped + press-to-scrub range control matching stone-slab UI.
 */
export function SettingsSliderRow({
  title,
  description = '',
  value,
  min = 0,
  max = 1,
  step = 0.05,
  formatValue,
  onValueChange,
  disabled = false,
  scopeTag = '',
  scopeActive = false,
  testID,
}) {
  const trackWidthRef = useRef(0);
  const trackPageXRef = useRef(0);

  const safeValue = snapAndClamp(
    Number.isFinite(Number(value)) ? Number(value) : min,
    min,
    max,
    step
  );
  const span = Math.max(0.0001, max - min);
  const ratio = Math.max(0, Math.min(1, (safeValue - min) / span));
  const formatted =
    typeof formatValue === 'function'
      ? formatValue(safeValue)
      : String(safeValue);

  const emitValue = useCallback(
    (candidate) => {
      if (disabled || typeof onValueChange !== 'function') return;
      const next = snapAndClamp(candidate, min, max, step);
      if (next !== safeValue) {
        onValueChange(next);
      }
    },
    [disabled, onValueChange, min, max, step, safeValue]
  );

  const handleTrackLayout = useCallback((event) => {
    const width = event?.nativeEvent?.layout?.width;
    if (Number.isFinite(width) && width > 0) {
      trackWidthRef.current = width;
    }
  }, []);

  const updateFromLocationX = useCallback(
    (locationX) => {
      const width = trackWidthRef.current;
      if (!Number.isFinite(width) || width <= 0 || !Number.isFinite(locationX)) {
        return;
      }
      const nextRatio = Math.max(0, Math.min(1, locationX / width));
      emitValue(min + nextRatio * span);
    },
    [emitValue, min, span]
  );

  const handleTrackPress = useCallback(
    (event) => {
      if (disabled) return;
      const locX = event?.nativeEvent?.locationX;
      if (Number.isFinite(locX)) {
        updateFromLocationX(locX);
        return;
      }
      const pageX = event?.nativeEvent?.pageX;
      if (Number.isFinite(pageX) && trackPageXRef.current >= 0) {
        updateFromLocationX(pageX - trackPageXRef.current);
      }
    },
    [disabled, updateFromLocationX]
  );

  return (
    <View
      style={[styles.rowCard, disabled && styles.rowCardDisabled]}
      accessibilityRole="adjustable"
      accessibilityLabel={`${title}, ${formatted}`}
      accessibilityHint={description}
      testID={testID}
    >
      <View style={styles.sliderTopRow}>
        <View style={styles.rowTextBlock}>
          <View style={styles.titleLine}>
            <Text style={styles.rowTitle}>{title}</Text>
            <ScopeTag label={scopeTag} active={scopeActive} />
          </View>
          {description ? (
            <Text style={styles.rowDescription}>{description}</Text>
          ) : null}
        </View>

        <View style={styles.valueBadge}>
          <Text style={styles.valueBadgeText}>{formatted}</Text>
        </View>
      </View>

      <View style={styles.sliderControlsRow}>
        <Pressable
          onPress={() => emitValue(safeValue - step)}
          disabled={disabled || safeValue <= min}
          hitSlop={6}
          accessibilityRole="button"
          accessibilityLabel={`Decrease ${title}`}
          style={({ pressed }) => [
            styles.stepButton,
            pressed && !disabled && styles.stepButtonPressed,
            (disabled || safeValue <= min) && styles.stepButtonDisabled,
          ]}
          testID={testID ? `${testID}-dec` : undefined}
        >
          <Text style={styles.stepButtonText}>−</Text>
        </Pressable>

        <Pressable
          onLayout={handleTrackLayout}
          onPress={handleTrackPress}
          disabled={disabled}
          accessibilityRole="adjustable"
          accessibilityLabel={`${title} track`}
          style={styles.trackHitArea}
          testID={testID ? `${testID}-track` : undefined}
        >
          <View style={styles.trackBg}>
            <View
              style={[
                styles.trackFill,
                { width: `${Math.round(ratio * 100)}%` },
              ]}
            />
          </View>
        </Pressable>

        <Pressable
          onPress={() => emitValue(safeValue + step)}
          disabled={disabled || safeValue >= max}
          hitSlop={6}
          accessibilityRole="button"
          accessibilityLabel={`Increase ${title}`}
          style={({ pressed }) => [
            styles.stepButton,
            pressed && !disabled && styles.stepButtonPressed,
            (disabled || safeValue >= max) && styles.stepButtonDisabled,
          ]}
          testID={testID ? `${testID}-inc` : undefined}
        >
          <Text style={styles.stepButtonText}>+</Text>
        </Pressable>
      </View>
    </View>
  );
}

/**
 * Segmented selector for discrete options (Graphics preset, Scare Intensity, etc.).
 */
export function SettingsSegmentedRow({
  title,
  description = '',
  value,
  options = [],
  onValueChange,
  disabled = false,
  scopeTag = '',
  scopeActive = false,
  testID,
}) {
  return (
    <View
      style={[styles.rowCard, disabled && styles.rowCardDisabled]}
      testID={testID}
    >
      <View style={styles.rowTextBlock}>
        <View style={styles.titleLine}>
          <Text style={styles.rowTitle}>{title}</Text>
          <ScopeTag label={scopeTag} active={scopeActive} />
        </View>
        {description ? (
          <Text style={styles.rowDescription}>{description}</Text>
        ) : null}
      </View>

      <View
        style={styles.segmentGrid}
        accessibilityRole="radiogroup"
        accessibilityLabel={title}
      >
        {options.map((opt) => {
          const selected = opt.value === value;
          return (
            <Pressable
              key={opt.value}
              onPress={() => {
                if (!disabled && typeof onValueChange === 'function') {
                  onValueChange(opt.value);
                }
              }}
              disabled={disabled}
              accessibilityRole="radio"
              accessibilityLabel={opt.label}
              accessibilityState={{ selected, disabled: Boolean(disabled) }}
              testID={testID ? `${testID}-${opt.value}` : undefined}
              style={({ pressed }) => [
                styles.segmentButton,
                selected && styles.segmentButtonSelected,
                pressed && !disabled && !selected && styles.segmentButtonPressed,
              ]}
            >
              <Text
                style={[
                  styles.segmentLabel,
                  selected && styles.segmentLabelSelected,
                ]}
              >
                {opt.label}
              </Text>
              {opt.detail ? (
                <Text
                  style={[
                    styles.segmentDetail,
                    selected && styles.segmentDetailSelected,
                  ]}
                  numberOfLines={1}
                >
                  {opt.detail}
                </Text>
              ) : null}
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  rowCard: {
    backgroundColor: COLORS.bgChamber,
    borderWidth: 1,
    borderColor: COLORS.borderStone,
    borderRadius: RADII.sm,
    padding: SPACING[3],
    gap: SPACING[3],
  },
  rowCardPressed: {
    borderColor: COLORS.borderActive,
    backgroundColor: COLORS.bgElevatedHover,
  },
  rowCardDisabled: {
    opacity: 0.55,
  },
  rowHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING[3],
  },
  sliderTopRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: SPACING[3],
  },
  rowTextBlock: {
    flex: 1,
    minWidth: 0,
    gap: 3,
  },
  titleLine: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: SPACING[2],
  },
  rowTitle: {
    fontFamily: FONT_FAMILIES.body.semiBold,
    fontWeight: FONT_WEIGHTS.semiBold,
    fontSize: TYPOGRAPHY.sizes.base,
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  rowDescription: {
    fontFamily: FONT_FAMILIES.body.regular,
    fontSize: 12.5,
    lineHeight: 17,
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  scopeTag: {
    paddingVertical: 2,
    paddingHorizontal: 6,
    borderRadius: RADII.xs,
    borderWidth: 1,
  },
  scopeTagActive: {
    backgroundColor: 'rgba(139, 195, 74, 0.14)',
    borderColor: 'rgba(139, 195, 74, 0.45)',
  },
  scopeTagStored: {
    backgroundColor: COLORS.bgRecessed,
    borderColor: COLORS.borderStone,
  },
  scopeTagText: {
    fontFamily: FONT_FAMILIES.mono.semiBold,
    fontSize: 10,
    letterSpacing: 0.4,
    textTransform: 'uppercase',
    includeFontPadding: false,
  },
  scopeTagTextActive: {
    color: COLORS.exit,
  },
  scopeTagTextStored: {
    color: COLORS.textMuted,
  },
  switchTrack: {
    flexShrink: 0,
    width: 78,
    height: 36,
    borderRadius: RADII.sm,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 5,
    justifyContent: 'space-between',
  },
  switchTrackOn: {
    backgroundColor: 'rgba(229, 169, 60, 0.16)',
    borderColor: COLORS.player,
  },
  switchTrackOff: {
    backgroundColor: COLORS.bgRecessed,
    borderColor: COLORS.borderStone,
  },
  switchThumb: {
    width: 22,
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
  valueBadge: {
    minWidth: 58,
    paddingVertical: 4,
    paddingHorizontal: 9,
    borderRadius: RADII.xs,
    backgroundColor: COLORS.bgRecessed,
    borderWidth: 1,
    borderColor: COLORS.borderStone,
    alignItems: 'center',
  },
  valueBadgeText: {
    fontFamily: FONT_FAMILIES.mono.bold,
    fontSize: TYPOGRAPHY.sizes.xs,
    color: COLORS.player,
    includeFontPadding: false,
  },
  sliderControlsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING[3],
  },
  stepButton: {
    width: 44,
    height: 40,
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
  trackHitArea: {
    flex: 1,
    height: 40,
    justifyContent: 'center',
  },
  trackBg: {
    height: 12,
    borderRadius: RADII.xs,
    backgroundColor: COLORS.bgRecessed,
    borderWidth: 1,
    borderColor: COLORS.borderStone,
    overflow: 'hidden',
  },
  trackFill: {
    height: '100%',
    backgroundColor: COLORS.player,
  },
  segmentGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACING[2],
  },
  segmentButton: {
    flexGrow: 1,
    flexBasis: 110,
    minHeight: 44,
    paddingVertical: 8,
    paddingHorizontal: 10,
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: COLORS.borderStone,
    backgroundColor: COLORS.bgRecessed,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
  },
  segmentButtonSelected: {
    backgroundColor: 'rgba(229, 169, 60, 0.16)',
    borderColor: COLORS.player,
  },
  segmentButtonPressed: {
    borderColor: COLORS.borderActive,
    backgroundColor: COLORS.bgElevatedHover,
  },
  segmentLabel: {
    fontFamily: FONT_FAMILIES.body.semiBold,
    fontSize: TYPOGRAPHY.sizes.sm,
    color: COLORS.textSecondary,
    includeFontPadding: false,
    textAlign: 'center',
  },
  segmentLabelSelected: {
    color: COLORS.player,
  },
  segmentDetail: {
    fontFamily: FONT_FAMILIES.mono.regular,
    fontSize: 10.5,
    color: COLORS.textMuted,
    includeFontPadding: false,
    textAlign: 'center',
  },
  segmentDetailSelected: {
    color: COLORS.textPrimary,
  },
});
