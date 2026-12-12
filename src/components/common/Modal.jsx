import React, { useCallback } from 'react';
import {
  KeyboardAvoidingView,
  Modal as RNModal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import {
  COLORS,
  FONT_FAMILIES,
  FONT_WEIGHTS,
  MODAL_DIMENSIONS,
  RADII,
  SHADOWS,
  SPACING,
  TYPOGRAPHY,
} from '../../theme/tokens';

function CloseIcon({ color }) {
  return (
    <View
      style={styles.closeIconBox}
      accessible={false}
      importantForAccessibility="no-hide-descendants"
    >
      <View
        style={[
          styles.closeIconStroke,
          styles.closeIconStrokeA,
          { backgroundColor: color },
        ]}
      />
      <View
        style={[
          styles.closeIconStroke,
          styles.closeIconStrokeB,
          { backgroundColor: color },
        ]}
      />
    </View>
  );
}

/**
 * Reusable native dark-surface Modal for THE ABYSS (Android).
 *
 * Designed for upcoming Developer Access and Authentication dialogs, supporting
 * sm/md/lg widths, dark backdrop isolation, Android hardware back handling,
 * keyboard avoidance, and scrollable content on compact landscape screens.
 */
function Modal({
  visible,
  isOpen,
  onClose,
  title = '',
  subtitle = '',
  header = null,
  footer = null,
  size = 'md',
  showCloseButton = true,
  closeOnBackdrop = true,
  closeOnBack = true,
  closeOnEscape,
  scrollable = true,
  animationType = 'fade',
  backdropStyle,
  containerStyle,
  bodyStyle,
  footerStyle,
  accessibilityLabel,
  testID,
  children,
}) {
  const { height: windowHeight } = useWindowDimensions();

  const resolvedVisible = visible !== undefined ? Boolean(visible) : Boolean(isOpen);
  const allowBackDismiss =
    closeOnEscape !== undefined ? Boolean(closeOnEscape) : Boolean(closeOnBack);
  const maxWidth =
    MODAL_DIMENSIONS.maxWidth[size] || MODAL_DIMENSIONS.maxWidth.md;
  const isCompactHeight = windowHeight > 0 && windowHeight < 460;
  const dialogPadding = isCompactHeight
    ? MODAL_DIMENSIONS.compactPadding
    : MODAL_DIMENSIONS.padding;

  const handleRequestClose = useCallback(() => {
    if (allowBackDismiss && typeof onClose === 'function') {
      onClose();
    }
  }, [allowBackDismiss, onClose]);

  const handleBackdropPress = useCallback(() => {
    if (closeOnBackdrop && typeof onClose === 'function') {
      onClose();
    }
  }, [closeOnBackdrop, onClose]);

  const hasDefaultHeader = Boolean(title || subtitle || showCloseButton);

  return (
    <RNModal
      visible={resolvedVisible}
      transparent
      animationType={animationType}
      statusBarTranslucent
      navigationBarTranslucent
      hardwareAccelerated
      supportedOrientations={['landscape', 'landscape-left', 'landscape-right']}
      onRequestClose={handleRequestClose}
    >
      <KeyboardAvoidingView
        style={styles.keyboardRoot}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        <View style={[styles.backdrop, backdropStyle]}>
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={handleBackdropPress}
            accessible={false}
            importantForAccessibility="no"
            testID={testID ? `${testID}-backdrop` : undefined}
          />

          <View
            style={[
              styles.dialog,
              {
                maxWidth,
                maxHeight: Math.max(240, Math.floor(windowHeight * 0.9)),
                padding: dialogPadding,
              },
              containerStyle,
            ]}
            accessibilityViewIsModal
            importantForAccessibility="yes"
            accessibilityLabel={accessibilityLabel || title || 'Dialog'}
            testID={testID}
          >
            <View pointerEvents="none" style={styles.topBevel} />

            {header !== null ? (
              <View style={styles.customHeader}>{header}</View>
            ) : hasDefaultHeader ? (
              <View
                style={[
                  styles.header,
                  isCompactHeight && styles.headerCompact,
                ]}
              >
                <View style={styles.headerText}>
                  {title ? (
                    <Text
                      style={styles.title}
                      accessibilityRole="header"
                      numberOfLines={2}
                    >
                      {title}
                    </Text>
                  ) : null}
                  {subtitle ? (
                    <Text style={styles.subtitle}>{subtitle}</Text>
                  ) : null}
                </View>

                {showCloseButton ? (
                  <Pressable
                    onPress={onClose}
                    accessibilityRole="button"
                    accessibilityLabel="Close modal"
                    hitSlop={4}
                    style={({ pressed }) => [
                      styles.closeButton,
                      pressed && styles.closeButtonPressed,
                    ]}
                  >
                    {({ pressed }) => (
                      <CloseIcon
                        color={
                          pressed ? COLORS.textPrimary : COLORS.textSecondary
                        }
                      />
                    )}
                  </Pressable>
                ) : null}
              </View>
            ) : null}

            {scrollable ? (
              <ScrollView
                style={styles.bodyScroll}
                contentContainerStyle={[
                  styles.bodyContent,
                  isCompactHeight && styles.bodyContentCompact,
                  bodyStyle,
                ]}
                keyboardShouldPersistTaps="handled"
                showsVerticalScrollIndicator={false}
                bounces={false}
              >
                {children}
              </ScrollView>
            ) : (
              <View
                style={[
                  styles.bodyStatic,
                  isCompactHeight && styles.bodyContentCompact,
                  bodyStyle,
                ]}
              >
                {children}
              </View>
            )}

            {footer ? (
              <View
                style={[
                  styles.footer,
                  isCompactHeight && styles.footerCompact,
                  footerStyle,
                ]}
              >
                {footer}
              </View>
            ) : null}
          </View>
        </View>
      </KeyboardAvoidingView>
    </RNModal>
  );
}

const styles = StyleSheet.create({
  keyboardRoot: {
    flex: 1,
  },
  backdrop: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: MODAL_DIMENSIONS.backdropPadding,
    backgroundColor: COLORS.modalBackdrop,
  },
  dialog: {
    position: 'relative',
    width: '100%',
    overflow: 'hidden',
    backgroundColor: COLORS.bgElevated,
    borderWidth: MODAL_DIMENSIONS.borderWidth,
    borderColor: COLORS.borderActive,
    borderRadius: MODAL_DIMENSIONS.borderRadius,
    ...SHADOWS.elevated,
  },
  topBevel: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 1,
    backgroundColor: COLORS.bevelStone,
  },
  customHeader: {
    flexShrink: 0,
  },
  header: {
    flexShrink: 0,
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: SPACING[4],
    paddingBottom: SPACING[4],
    borderBottomWidth: 1,
    borderBottomColor: COLORS.borderStone,
  },
  headerCompact: {
    paddingBottom: SPACING[3],
  },
  headerText: {
    flex: 1,
    minWidth: 0,
  },
  title: {
    fontFamily: FONT_FAMILIES.display.bold,
    fontWeight: FONT_WEIGHTS.bold,
    fontSize: TYPOGRAPHY.sizes.xl,
    lineHeight: Math.round(TYPOGRAPHY.sizes.xl * TYPOGRAPHY.lineHeights.tight),
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  subtitle: {
    marginTop: SPACING[1],
    fontFamily: FONT_FAMILIES.body.regular,
    fontWeight: FONT_WEIGHTS.regular,
    fontSize: TYPOGRAPHY.sizes.sm,
    lineHeight: Math.round(TYPOGRAPHY.sizes.sm * TYPOGRAPHY.lineHeights.snug),
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  closeButton: {
    flexShrink: 0,
    width: MODAL_DIMENSIONS.closeButtonSize,
    height: MODAL_DIMENSIONS.closeButtonSize,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: COLORS.borderStone,
    backgroundColor: COLORS.bgChamber,
  },
  closeButtonPressed: {
    borderColor: COLORS.borderActive,
    backgroundColor: COLORS.bgElevatedHover,
  },
  closeIconBox: {
    width: 14,
    height: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  closeIconStroke: {
    position: 'absolute',
    width: 14,
    height: 2,
    borderRadius: 1,
  },
  closeIconStrokeA: {
    transform: [{ rotate: '45deg' }],
  },
  closeIconStrokeB: {
    transform: [{ rotate: '-45deg' }],
  },
  bodyScroll: {
    flexShrink: 1,
  },
  bodyContent: {
    paddingTop: SPACING[4],
  },
  bodyContentCompact: {
    paddingTop: SPACING[3],
  },
  bodyStatic: {
    flexShrink: 1,
    paddingTop: SPACING[4],
  },
  footer: {
    flexShrink: 0,
    marginTop: SPACING[6],
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: SPACING[3],
  },
  footerCompact: {
    marginTop: SPACING[4],
  },
});

export default Modal;
