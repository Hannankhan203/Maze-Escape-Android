import React, { useCallback, useEffect, useId, useLayoutEffect, useMemo } from 'react';
import {
  BackHandler,
  Keyboard,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useKeyboardMetrics } from '../../hooks/useKeyboardMetrics';
import { useModalPortalStore } from './ModalPortal';
import {
  COLORS,
  FONT_FAMILIES,
  LAYOUT,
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
 * Reusable in-tree dark-surface Modal for THE ABYSS (Android).
 *
 * Renders into `ModalPortalHost` at the application root instead of a separate
 * native OS Dialog window (`RNModal`), eliminating Android translucent-window
 * keyboard flickering across Expo Go and standalone builds while preserving
 * hardware back handling, safe-area insets, and deterministic keyboard clearance.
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
  maxWidth: propMaxWidth,
  showCloseButton = true,
  closeOnBackdrop = true,
  closeOnBack = true,
  closeOnEscape,
  scrollable = true,
  scrollViewRef = null,
  backdropStyle,
  containerStyle,
  bodyStyle,
  footerStyle,
  accessibilityLabel,
  testID,
  children,
}) {
  const portalId = useId();
  const portalStore = useModalPortalStore();
  const insets = useSafeAreaInsets();
  const {
    windowWidth,
    windowHeight,
    stableHeight,
    isKeyboardVisible,
    additionalBottomInset,
  } = useKeyboardMetrics();

  const resolvedVisible =
    visible !== undefined ? Boolean(visible) : Boolean(isOpen);
  const allowBackDismiss =
    closeOnEscape !== undefined ? Boolean(closeOnEscape) : Boolean(closeOnBack);

  const padTop = isKeyboardVisible
    ? Math.max(SPACING[2], insets.top)
    : Math.max(MODAL_DIMENSIONS.backdropPadding, insets.top);
  const padBottom = isKeyboardVisible
    ? additionalBottomInset > 0
      ? additionalBottomInset + SPACING[2]
      : SPACING[2]
    : Math.max(MODAL_DIMENSIONS.backdropPadding, insets.bottom);
  const padLeft = Math.max(MODAL_DIMENSIONS.backdropPadding, insets.left);
  const padRight = Math.max(MODAL_DIMENSIONS.backdropPadding, insets.right);

  const availableHeight = Math.max(120, windowHeight - padTop - padBottom);
  const availableWidth = Math.max(240, windowWidth - padLeft - padRight);

  const baseMaxWidth =
    typeof propMaxWidth === 'number' && propMaxWidth > 0
      ? propMaxWidth
      : MODAL_DIMENSIONS.maxWidth[size] || MODAL_DIMENSIONS.maxWidth.md;
  const dialogMaxWidth = Math.min(baseMaxWidth, availableWidth);
  const dialogMaxHeight = isKeyboardVisible
    ? availableHeight
    : Math.max(140, Math.floor(availableHeight * 0.94));

  const isCompactHeight =
    (stableHeight > 0 && stableHeight < 460) || isKeyboardVisible;
  const dialogPadding = isKeyboardVisible
    ? SPACING[3]
    : isCompactHeight
      ? MODAL_DIMENSIONS.compactPadding
      : MODAL_DIMENSIONS.padding;

  const handleClose = useCallback(() => {
    if (typeof onClose === 'function') {
      onClose();
    }
  }, [onClose]);

  const handleBackdropPress = useCallback(() => {
    if (closeOnBackdrop) {
      handleClose();
    }
  }, [closeOnBackdrop, handleClose]);

  useEffect(() => {
    if (!resolvedVisible || Platform.OS !== 'android') {
      return undefined;
    }

    const subscription = BackHandler.addEventListener(
      'hardwareBackPress',
      () => {
        if (isKeyboardVisible) {
          Keyboard.dismiss();
          return true;
        }
        if (allowBackDismiss) {
          handleClose();
        }
        return true;
      }
    );

    return () => {
      subscription.remove();
    };
  }, [resolvedVisible, isKeyboardVisible, allowBackDismiss, handleClose]);

  const hasDefaultHeader = Boolean(title || subtitle || showCloseButton);

  const overlayNode = useMemo(
    () =>
      resolvedVisible ? (
        <View
      style={[
        styles.backdrop,
        {
          paddingTop: padTop,
          paddingBottom: padBottom,
          paddingLeft: padLeft,
          paddingRight: padRight,
        },
        backdropStyle,
      ]}
      pointerEvents="auto"
      accessibilityViewIsModal
      importantForAccessibility="yes"
    >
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
            maxWidth: dialogMaxWidth,
            maxHeight: dialogMaxHeight,
            padding: dialogPadding,
          },
          containerStyle,
        ]}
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
                  style={[
                    styles.title,
                    isCompactHeight && styles.titleCompact,
                  ]}
                  accessibilityRole="header"
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.85}
                >
                  {title}
                </Text>
              ) : null}
              {subtitle ? (
                <Text
                  style={[
                    styles.subtitle,
                    isCompactHeight && styles.subtitleCompact,
                  ]}
                  numberOfLines={2}
                >
                  {subtitle}
                </Text>
              ) : null}
            </View>

            {showCloseButton ? (
              <Pressable
                onPress={handleClose}
                accessibilityRole="button"
                accessibilityLabel="Close modal"
                hitSlop={4}
                style={({ pressed }) => [
                  styles.closeButton,
                  isCompactHeight && styles.closeButtonCompact,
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
            ref={scrollViewRef}
            style={styles.bodyScroll}
            contentContainerStyle={[
              styles.bodyContent,
              isCompactHeight && styles.bodyContentCompact,
              bodyStyle,
            ]}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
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
      ) : null,
    [
      accessibilityLabel,
      backdropStyle,
      bodyStyle,
      children,
      containerStyle,
      dialogMaxHeight,
      dialogMaxWidth,
      dialogPadding,
      footer,
      footerStyle,
      handleBackdropPress,
      handleClose,
      hasDefaultHeader,
      header,
      isCompactHeight,
      padBottom,
      padLeft,
      padRight,
      padTop,
      resolvedVisible,
      scrollable,
      scrollViewRef,
      showCloseButton,
      subtitle,
      testID,
      title,
    ]
  );

  useLayoutEffect(() => {
    if (!portalStore) {
      return undefined;
    }
    if (resolvedVisible && overlayNode) {
      portalStore.upsert(portalId, overlayNode);
    } else {
      portalStore.remove(portalId);
    }
    return undefined;
  }, [portalStore, portalId, resolvedVisible, overlayNode]);

  useLayoutEffect(() => {
    if (!portalStore) {
      return undefined;
    }
    return () => {
      portalStore.remove(portalId);
    };
  }, [portalStore, portalId]);

  if (portalStore) {
    return null;
  }

  if (!overlayNode) {
    return null;
  }

  return <View style={styles.inlineHost}>{overlayNode}</View>;
}

const styles = StyleSheet.create({
  inlineHost: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    zIndex: LAYOUT.zIndex.modal,
    elevation: LAYOUT.zIndex.modal,
  },
  backdrop: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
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
    gap: SPACING[3],
    paddingBottom: SPACING[3],
    borderBottomWidth: 1,
    borderBottomColor: COLORS.borderStone,
  },
  headerCompact: {
    paddingBottom: SPACING[2],
  },
  headerText: {
    flex: 1,
    minWidth: 0,
  },
  title: {
    fontFamily: FONT_FAMILIES.display.bold,
    fontSize: TYPOGRAPHY.sizes.xl,
    lineHeight: Math.round(TYPOGRAPHY.sizes.xl * TYPOGRAPHY.lineHeights.tight),
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  titleCompact: {
    fontSize: 19,
    lineHeight: Math.round(19 * TYPOGRAPHY.lineHeights.tight),
  },
  subtitle: {
    marginTop: 3,
    fontFamily: FONT_FAMILIES.body.regular,
    fontSize: TYPOGRAPHY.sizes.sm,
    lineHeight: Math.round(TYPOGRAPHY.sizes.sm * TYPOGRAPHY.lineHeights.snug),
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  subtitleCompact: {
    fontSize: 12.5,
    lineHeight: 16,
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
  closeButtonCompact: {
    width: 40,
    height: 40,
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
    marginTop: SPACING[5],
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: SPACING[3],
  },
  footerCompact: {
    marginTop: SPACING[3],
  },
});

export default Modal;
