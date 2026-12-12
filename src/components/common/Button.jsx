import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import {
  ACCESSIBILITY_DEFAULTS,
  BUTTON_DIMENSIONS,
  COLORS,
  FONT_FAMILIES,
  FONT_WEIGHTS,
  RADII,
  SHADOWS,
  TYPOGRAPHY,
} from '../../theme/tokens';

const VARIANT_CONFIG = Object.freeze({
  primary: {
    backgroundColor: COLORS.player,
    pressedBackgroundColor: COLORS.playerHover,
    borderColor: COLORS.player,
    pressedBorderColor: COLORS.playerHover,
    textColor: COLORS.textInverse,
    pressedTextColor: COLORS.textInverse,
    lipColor: COLORS.playerLip,
    topHighlightColor: COLORS.bevelAmber,
    hasLip: true,
  },
  secondary: {
    backgroundColor: COLORS.bgElevated,
    pressedBackgroundColor: COLORS.bgElevatedHover,
    borderColor: COLORS.borderStone,
    pressedBorderColor: COLORS.borderActive,
    textColor: COLORS.textPrimary,
    pressedTextColor: COLORS.textPrimary,
    lipColor: COLORS.bgRecessed,
    topHighlightColor: COLORS.bevelStone,
    hasLip: true,
  },
  danger: {
    backgroundColor: COLORS.danger,
    pressedBackgroundColor: COLORS.dangerHover,
    borderColor: COLORS.danger,
    pressedBorderColor: COLORS.dangerHover,
    textColor: COLORS.dangerText,
    pressedTextColor: COLORS.dangerText,
    lipColor: COLORS.dangerLip,
    topHighlightColor: COLORS.bevelDanger,
    hasLip: true,
  },
  ghost: {
    backgroundColor: 'transparent',
    pressedBackgroundColor: COLORS.ghostHover,
    borderColor: 'transparent',
    pressedBorderColor: COLORS.borderStone,
    textColor: COLORS.textSecondary,
    pressedTextColor: COLORS.textPrimary,
    lipColor: 'transparent',
    topHighlightColor: null,
    hasLip: false,
  },
});

function resolveAccessibilityLabel(accessibilityLabel, children) {
  if (typeof accessibilityLabel === 'string' && accessibilityLabel.length > 0) {
    return accessibilityLabel;
  }
  if (typeof children === 'string' || typeof children === 'number') {
    return String(children);
  }
  return undefined;
}

function resolveHitSlop(sizeConfig, customHitSlop) {
  if (customHitSlop !== undefined) {
    return customHitSlop;
  }
  const deficit = ACCESSIBILITY_DEFAULTS.minTouchTarget - sizeConfig.minHeight;
  if (deficit > 0) {
    const verticalSlop = Math.ceil(deficit / 2);
    return { top: verticalSlop, bottom: verticalSlop, left: 4, right: 4 };
  }
  return undefined;
}

/**
 * Tactile native stone-slab Button recreating THE ABYSS web button geometry,
 * 3D bottom lip, subtle top inner highlight, and pressed vertical compression.
 */
function Button({
  variant = 'secondary',
  size = 'md',
  fullWidth = false,
  icon = null,
  disabled = false,
  onPress,
  onLongPress,
  style,
  surfaceStyle,
  textStyle,
  accessibilityLabel,
  accessibilityHint,
  accessibilityState,
  hitSlop,
  testID,
  children,
  ...rest
}) {
  const variantTheme = VARIANT_CONFIG[variant] || VARIANT_CONFIG.secondary;
  const sizeConfig = BUTTON_DIMENSIONS[size] || BUTTON_DIMENSIONS.md;
  const computedHitSlop = resolveHitSlop(sizeConfig, hitSlop);
  const computedLabel = resolveAccessibilityLabel(accessibilityLabel, children);

  const isSimpleLabel =
    typeof children === 'string' || typeof children === 'number';

  return (
    <Pressable
      onPress={onPress}
      onLongPress={onLongPress}
      disabled={disabled}
      hitSlop={computedHitSlop}
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={computedLabel}
      accessibilityHint={accessibilityHint}
      accessibilityState={{
        ...accessibilityState,
        disabled: Boolean(disabled),
      }}
      style={[
        styles.pressable,
        fullWidth && styles.fullWidth,
        disabled && styles.disabled,
        style,
      ]}
      {...rest}
    >
      {({ pressed }) => {
        const isActive = pressed && !disabled;
        const lipPaddingBottom = variantTheme.hasLip
          ? isActive
            ? sizeConfig.pressedLipHeight
            : sizeConfig.lipHeight
          : 0;
        const pressShiftTop =
          variantTheme.hasLip && isActive ? sizeConfig.pressOffsetY : 0;

        return (
          <View
            style={[
              styles.slabBase,
              fullWidth && styles.fullWidth,
              variantTheme.hasLip && {
                backgroundColor: variantTheme.lipColor,
                borderRadius: sizeConfig.borderRadius,
                paddingBottom: lipPaddingBottom,
                marginTop: pressShiftTop,
              },
              variantTheme.hasLip &&
                (isActive ? SHADOWS.slabPressed : SHADOWS.slab),
            ]}
          >
            <View
              style={[
                styles.surface,
                fullWidth && styles.fullWidth,
                {
                  minHeight: sizeConfig.minHeight,
                  paddingVertical: sizeConfig.paddingVertical,
                  paddingHorizontal: sizeConfig.paddingHorizontal,
                  borderRadius: sizeConfig.borderRadius,
                  backgroundColor: isActive
                    ? variantTheme.pressedBackgroundColor
                    : variantTheme.backgroundColor,
                  borderColor: isActive
                    ? variantTheme.pressedBorderColor
                    : variantTheme.borderColor,
                },
                surfaceStyle,
              ]}
            >
              {variantTheme.topHighlightColor ? (
                <View
                  pointerEvents="none"
                  style={[
                    styles.topHighlight,
                    { backgroundColor: variantTheme.topHighlightColor },
                  ]}
                />
              ) : null}

              <View style={styles.contentRow}>
                {icon ? (
                  <View
                    style={styles.iconWrapper}
                    accessible={false}
                    importantForAccessibility="no-hide-descendants"
                  >
                    {icon}
                  </View>
                ) : null}

                {isSimpleLabel ? (
                  <Text
                    numberOfLines={1}
                    ellipsizeMode="tail"
                    style={[
                      styles.label,
                      {
                        fontSize: sizeConfig.fontSize,
                        color: isActive
                          ? variantTheme.pressedTextColor
                          : variantTheme.textColor,
                      },
                      textStyle,
                    ]}
                  >
                    {children}
                  </Text>
                ) : (
                  children
                )}
              </View>
            </View>
          </View>
        );
      }}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  pressable: {
    alignSelf: 'flex-start',
  },
  fullWidth: {
    width: '100%',
    alignSelf: 'stretch',
  },
  disabled: {
    opacity: BUTTON_DIMENSIONS.disabledOpacity,
  },
  slabBase: {
    borderRadius: RADII.sm,
  },
  surface: {
    position: 'relative',
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: BUTTON_DIMENSIONS.borderWidth,
  },
  topHighlight: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: BUTTON_DIMENSIONS.topHighlightHeight,
  },
  contentRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: BUTTON_DIMENSIONS.iconGap,
  },
  iconWrapper: {
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  label: {
    fontFamily: FONT_FAMILIES.body.semiBold,
    fontWeight: FONT_WEIGHTS.semiBold,
    letterSpacing: TYPOGRAPHY.letterSpacing.button,
    textAlign: 'center',
    includeFontPadding: false,
  },
});

export default Button;
