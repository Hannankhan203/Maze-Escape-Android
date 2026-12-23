import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  PanResponder,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import {
  COLORS,
  FONT_FAMILIES,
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

const SLIDER_THUMB_SIZE = 14;

/**
 * Pure React Native stepped + drag-to-scrub range control matching stone-slab UI.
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
  const trackRef = useRef(null);
  const trackWidthRef = useRef(0);
  const trackPageXRef = useRef(0);
  const hasMeasuredPageXRef = useRef(false);
  const grantLocalXRef = useRef(null);
  const [isDragging, setIsDragging] = useState(false);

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

  const latestPropsRef = useRef({
    disabled,
    min,
    max,
    step,
    span,
    safeValue,
    onValueChange,
  });
  latestPropsRef.current = {
    disabled,
    min,
    max,
    step,
    span,
    safeValue,
    onValueChange,
  };

  useEffect(() => {
    if (disabled) {
      setIsDragging(false);
      grantLocalXRef.current = null;
    }
  }, [disabled]);

  useEffect(
    () => () => {
      grantLocalXRef.current = null;
    },
    []
  );

  const emitValue = useCallback((candidate) => {
    const props = latestPropsRef.current;
    if (props.disabled || typeof props.onValueChange !== 'function') return;
    const next = snapAndClamp(candidate, props.min, props.max, props.step);
    if (next !== props.safeValue) {
      props.safeValue = next;
      props.onValueChange(next);
    }
  }, []);

  const updateFromLocationX = useCallback(
    (locationX) => {
      const width = trackWidthRef.current;
      if (!Number.isFinite(width) || width <= 0 || !Number.isFinite(locationX)) {
        return;
      }
      const { min: curMin, span: curSpan } = latestPropsRef.current;
      const nextRatio = Math.max(0, Math.min(1, locationX / width));
      emitValue(curMin + nextRatio * curSpan);
    },
    [emitValue]
  );

  const measureTrackPageX = useCallback(() => {
    const node = trackRef.current;
    if (!node || typeof node.measureInWindow !== 'function') {
      return;
    }
    node.measureInWindow((x, _y, measuredWidth) => {
      if (Number.isFinite(x)) {
        trackPageXRef.current = x;
        hasMeasuredPageXRef.current = true;
      }
      if (Number.isFinite(measuredWidth) && measuredWidth > 0) {
        trackWidthRef.current = measuredWidth;
      }
    });
  }, []);

  const handleTrackLayout = useCallback(
    (event) => {
      const width = event?.nativeEvent?.layout?.width;
      if (Number.isFinite(width) && width > 0) {
        trackWidthRef.current = width;
      }
      measureTrackPageX();
    },
    [measureTrackPageX]
  );

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => !latestPropsRef.current.disabled,
        onStartShouldSetPanResponderCapture: () =>
          !latestPropsRef.current.disabled,
        onMoveShouldSetPanResponder: () => !latestPropsRef.current.disabled,
        onMoveShouldSetPanResponderCapture: () =>
          !latestPropsRef.current.disabled,
        onPanResponderTerminationRequest: () => false,
        onShouldBlockNativeResponder: () => true,
        onPanResponderGrant: (evt) => {
          if (latestPropsRef.current.disabled) return;
          measureTrackPageX();
          setIsDragging(true);
          const nativeEvt = evt?.nativeEvent;
          const pageX = nativeEvt?.pageX;
          const locX = nativeEvt?.locationX;
          const resolvedX =
            hasMeasuredPageXRef.current && Number.isFinite(pageX)
              ? pageX - trackPageXRef.current
              : locX;
          if (Number.isFinite(resolvedX)) {
            grantLocalXRef.current = resolvedX;
            updateFromLocationX(resolvedX);
          }
        },
        onPanResponderMove: (evt, gestureState) => {
          if (latestPropsRef.current.disabled) return;
          const nativeEvt = evt?.nativeEvent;
          const pageX = nativeEvt?.pageX;
          let resolvedX = NaN;
          if (hasMeasuredPageXRef.current && Number.isFinite(pageX)) {
            resolvedX = pageX - trackPageXRef.current;
          } else if (Number.isFinite(grantLocalXRef.current)) {
            resolvedX = grantLocalXRef.current + (gestureState?.dx || 0);
          } else if (Number.isFinite(nativeEvt?.locationX)) {
            resolvedX = nativeEvt.locationX;
          }
          if (Number.isFinite(resolvedX)) {
            updateFromLocationX(resolvedX);
          }
        },
        onPanResponderRelease: () => {
          grantLocalXRef.current = null;
          setIsDragging(false);
        },
        onPanResponderTerminate: () => {
          grantLocalXRef.current = null;
          setIsDragging(false);
        },
      }),
    [measureTrackPageX, updateFromLocationX]
  );

  return (
    <View
      style={[styles.rowCard, disabled && styles.rowCardDisabled]}
      accessibilityRole="adjustable"
      accessibilityLabel={`${title}, ${formatted}`}
      accessibilityHint={description}
      accessibilityValue={{ min, max, now: safeValue, text: formatted }}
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
          hitSlop={4}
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

        <View
          ref={trackRef}
          collapsable={false}
          onLayout={handleTrackLayout}
          {...panResponder.panHandlers}
          accessible={!disabled}
          accessibilityRole="adjustable"
          accessibilityLabel={`${title} track`}
          accessibilityValue={{ min, max, now: safeValue, text: formatted }}
          style={styles.trackHitArea}
          testID={testID ? `${testID}-track` : undefined}
        >
          <View pointerEvents="none" style={styles.trackBg}>
            <View
              pointerEvents="none"
              style={[
                styles.trackFill,
                { width: `${Math.round(ratio * 100)}%` },
              ]}
            />
          </View>
          <View
            pointerEvents="none"
            style={[
              styles.trackThumb,
              isDragging && styles.trackThumbDragging,
              {
                left: `${ratio * 100}%`,
                transform: [{ translateX: -ratio * SLIDER_THUMB_SIZE }],
              },
            ]}
            testID={testID ? `${testID}-thumb` : undefined}
          />
        </View>

        <Pressable
          onPress={() => emitValue(safeValue + step)}
          disabled={disabled || safeValue >= max}
          hitSlop={4}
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
    backgroundColor: COLORS.successSubtleBg,
    borderColor: COLORS.successSubtleBorder,
  },
  scopeTagStored: {
    backgroundColor: COLORS.bgRecessed,
    borderColor: COLORS.borderStone,
  },
  scopeTagText: {
    fontFamily: FONT_FAMILIES.mono.semiBold,
    fontSize: TYPOGRAPHY.sizes.xs,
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
    backgroundColor: COLORS.warningSelectedBg,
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
    fontSize: TYPOGRAPHY.sizes.xs,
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
    height: 44,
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
    minHeight: 44,
    height: 44,
    justifyContent: 'center',
    position: 'relative',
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
  trackThumb: {
    position: 'absolute',
    width: SLIDER_THUMB_SIZE,
    height: SLIDER_THUMB_SIZE,
    borderRadius: RADII.xs,
    backgroundColor: COLORS.playerHover,
    borderWidth: 1.5,
    borderColor: COLORS.textPrimary,
  },
  trackThumbDragging: {
    backgroundColor: COLORS.bevelAmber,
    borderColor: COLORS.player,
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
    backgroundColor: COLORS.warningSelectedBg,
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
    fontSize: TYPOGRAPHY.sizes.xs,
    color: COLORS.textMuted,
    includeFontPadding: false,
    textAlign: 'center',
  },
  segmentDetailSelected: {
    color: COLORS.textPrimary,
  },
});
