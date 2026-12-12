// Reusable Account Status & Authentication Entry Bar for THE ABYSS (Android / Expo)
// On Start Screen (placement="start"): renders nothing when unauthenticated/unconfigured so the
// Start Screen maintains a clean main navigation menu; renders a subtle in-flow status bar when
// signed in with Firebase (Email Account or Firebase Anonymous Guest).
// On Pause Menu (placement="pause"): reflects Email Account, Firebase Anonymous Guest, Local Guest,
// Signed Out, and Offline/Unconfigured states with direct Profile, Upgrade, Sign In, Create Account,
// and Sign Out actions.

import React, { useCallback } from 'react';
import {
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { useAuth } from '../../context/useAuth';
import {
  COLORS,
  FONT_FAMILIES,
  FONT_WEIGHTS,
  RADII,
  SHADOWS,
  SPACING,
  TYPOGRAPHY,
} from '../../theme/tokens';

function ActionButton({
  label,
  onPress,
  disabled = false,
  variant = 'default',
  accessibilityLabel,
  testID,
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      hitSlop={4}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel || label}
      accessibilityState={{ disabled }}
      testID={testID}
      style={({ pressed }) => [
        styles.actionBtn,
        variant === 'accent' && styles.actionBtnAccent,
        variant === 'danger' && styles.actionBtnDanger,
        pressed && !disabled && styles.actionBtnPressed,
        disabled && styles.actionBtnDisabled,
      ]}
    >
      <Text
        numberOfLines={1}
        style={[
          styles.actionBtnText,
          variant === 'accent' && styles.actionBtnTextAccent,
          variant === 'danger' && styles.actionBtnTextDanger,
        ]}
      >
        {label}
      </Text>
    </Pressable>
  );
}

export default function AccountStatusBar({
  placement = 'start',
  onOpenAuthModal = null,
}) {
  const { width: windowWidth } = useWindowDimensions();
  const {
    email,
    isGuest,
    isLocalGuest,
    isAuthenticated,
    isConfigured,
    isLoading,
    isSubmitting,
    authError,
    clearError,
  } = useAuth();

  const handleOpen = useCallback(
    (mode) => {
      clearError();
      if (typeof onOpenAuthModal === 'function') {
        onOpenAuthModal(mode);
      }
    },
    [clearError, onOpenAuthModal]
  );

  // Start Screen never permanently displays unauthenticated auth buttons.
  // Only show a subtle account indicator when authenticated with Firebase.
  if (placement === 'start' && (isLoading || !isConfigured || !isAuthenticated)) {
    return null;
  }

  const visibleError = !isAuthenticated ? authError : null;
  const isStartPlacement = placement === 'start';
  const isCompactStartWidth = isStartPlacement && windowWidth < 520;
  const emailMaxWidth = isStartPlacement
    ? Math.min(240, Math.max(140, Math.round(windowWidth * 0.3)))
    : 260;

  return (
    <View
      style={[
        styles.wrap,
        isStartPlacement ? styles.wrapStart : styles.wrapPause,
      ]}
      testID={`${placement}-account-bar`}
    >
      <View
        accessibilityLabel="Account status and authentication"
        style={[
          styles.bar,
          isStartPlacement ? styles.barStart : styles.barPause,
        ]}
      >
        {isLoading ? (
          <View style={styles.statusGroup} testID="account-bar-loading">
            <View style={[styles.dot, styles.dotPending]} />
            <Text style={styles.statusLabel} numberOfLines={1}>
              Checking session...
            </Text>
          </View>
        ) : !isConfigured ? (
          <>
            <View style={styles.statusGroup} testID="account-bar-offline">
              <View style={[styles.dot, styles.dotOffline]} />
              <Text style={styles.statusLabel} numberOfLines={1}>
                Local Guest Session (Offline)
              </Text>
            </View>
            <View style={styles.actions}>
              <ActionButton
                label="Account Status"
                onPress={() => handleOpen('sign_in')}
                disabled={isSubmitting}
                testID="account-bar-offline-info-btn"
              />
            </View>
          </>
        ) : isAuthenticated ? (
          <>
            <Pressable
              onPress={() => handleOpen('profile')}
              disabled={isSubmitting}
              hitSlop={4}
              accessibilityRole="button"
              accessibilityLabel={
                isGuest
                  ? 'Guest session active. Open account details.'
                  : `Signed in as ${email || 'authenticated account'}. Open account details.`
              }
              testID="account-bar-profile-btn"
              style={({ pressed }) => [
                styles.identityBtn,
                !isGuest && { maxWidth: emailMaxWidth },
                pressed && !isSubmitting && styles.identityBtnPressed,
                isSubmitting && styles.actionBtnDisabled,
              ]}
            >
              <View
                style={[
                  styles.dot,
                  isGuest ? styles.dotGuest : styles.dotEmail,
                ]}
              />
              {!isStartPlacement && !isGuest ? (
                <Text style={styles.roleText}>Account</Text>
              ) : null}
              <Text
                style={styles.identityText}
                numberOfLines={1}
                ellipsizeMode={isGuest ? 'tail' : 'middle'}
              >
                {isGuest ? 'Guest Session' : email || 'Signed In'}
              </Text>
            </Pressable>

            <View style={styles.actions}>
              {isGuest ? (
                <>
                  <ActionButton
                    label={isCompactStartWidth ? 'Upgrade' : 'Upgrade Account'}
                    variant="accent"
                    onPress={() => handleOpen('convert_guest')}
                    disabled={isSubmitting}
                    accessibilityLabel="Upgrade Guest Account"
                    testID="account-bar-upgrade-btn"
                  />
                  {!isStartPlacement ? (
                    <ActionButton
                      label="Sign In to Existing Account"
                      onPress={() => handleOpen('sign_in')}
                      disabled={isSubmitting}
                      testID="account-bar-guest-signin-btn"
                    />
                  ) : null}
                </>
              ) : null}

              <ActionButton
                label="Sign Out"
                variant="danger"
                onPress={() => handleOpen('confirm_sign_out')}
                disabled={isSubmitting}
                testID="account-bar-signout-btn"
              />
            </View>
          </>
        ) : isLocalGuest ? (
          <>
            <Pressable
              onPress={() => handleOpen('profile')}
              disabled={isSubmitting}
              hitSlop={4}
              accessibilityRole="button"
              accessibilityLabel="Local offline guest session active. Open session details."
              testID="account-bar-local-guest-btn"
              style={({ pressed }) => [
                styles.identityBtn,
                pressed && !isSubmitting && styles.identityBtnPressed,
                isSubmitting && styles.actionBtnDisabled,
              ]}
            >
              <View style={[styles.dot, styles.dotOffline]} />
              <Text style={styles.roleText}>Offline</Text>
              <Text style={styles.identityText} numberOfLines={1}>
                Local Guest
              </Text>
            </Pressable>

            <View style={styles.actions}>
              <ActionButton
                label="Sign In"
                variant="accent"
                onPress={() => handleOpen('sign_in')}
                disabled={isSubmitting}
                testID="auth-entry-signin-btn"
              />
              <ActionButton
                label="Create Account"
                onPress={() => handleOpen('create_account')}
                disabled={isSubmitting}
                testID="auth-entry-create-btn"
              />
              <ActionButton
                label="Sign Out"
                variant="danger"
                onPress={() => handleOpen('confirm_sign_out')}
                disabled={isSubmitting}
                testID="account-bar-signout-btn"
              />
            </View>
          </>
        ) : (
          <>
            <View style={styles.statusGroup} testID="account-bar-signed-out">
              <View style={[styles.dot, styles.dotIdle]} />
              <Text style={styles.statusLabel} numberOfLines={1}>
                Signed Out
              </Text>
            </View>
            <View style={styles.actions}>
              <ActionButton
                label="Sign In"
                variant="accent"
                onPress={() => handleOpen('sign_in')}
                disabled={isSubmitting}
                testID="auth-entry-signin-btn"
              />
              <ActionButton
                label="Create Account"
                onPress={() => handleOpen('create_account')}
                disabled={isSubmitting}
                testID="auth-entry-create-btn"
              />
            </View>
          </>
        )}
      </View>

      {visibleError && !isAuthenticated ? (
        <View
          accessibilityRole="alert"
          style={styles.errorBanner}
          testID="account-bar-error"
        >
          <Text style={styles.errorText}>{visibleError}</Text>
          <Pressable
            onPress={clearError}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="Dismiss authentication error"
            style={styles.errorDismissBtn}
            testID="account-bar-error-dismiss"
          >
            <Text style={styles.errorDismissText}>×</Text>
          </Pressable>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    flexDirection: 'column',
    gap: SPACING[2],
  },
  wrapStart: {
    width: '100%',
    alignItems: 'flex-end',
    flexShrink: 0,
  },
  wrapPause: {
    width: '100%',
    maxWidth: 480,
    alignItems: 'center',
  },
  bar: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: SPACING[2],
    maxWidth: '100%',
    backgroundColor: COLORS.accountBarBg,
    borderWidth: 1,
    borderColor: COLORS.accountBarBorder,
    borderRadius: RADII.md,
    ...SHADOWS.slab,
  },
  barStart: {
    justifyContent: 'flex-end',
    paddingVertical: 5,
    paddingHorizontal: 8,
  },
  barPause: {
    width: '100%',
    justifyContent: 'space-between',
    paddingVertical: 7,
    paddingHorizontal: SPACING[3],
  },
  statusGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingVertical: 4,
    paddingHorizontal: 4,
    flexShrink: 1,
  },
  statusLabel: {
    fontFamily: FONT_FAMILIES.mono.semiBold,
    fontWeight: FONT_WEIGHTS.semiBold,
    fontSize: TYPOGRAPHY.sizes.xs,
    letterSpacing: 0.3,
    color: COLORS.textSecondary,
    includeFontPadding: false,
    flexShrink: 1,
  },
  identityBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    maxWidth: 260,
    minHeight: 32,
    paddingVertical: 4,
    paddingHorizontal: 9,
    borderRadius: RADII.sm,
    backgroundColor: COLORS.bgRecessed,
    borderWidth: 1,
    borderColor: COLORS.borderStone,
    flexShrink: 1,
  },
  identityBtnPressed: {
    backgroundColor: COLORS.bgElevated,
    borderColor: COLORS.borderActive,
  },
  dot: {
    width: 7,
    height: 7,
    borderRadius: RADII.full,
    flexShrink: 0,
  },
  dotEmail: {
    backgroundColor: COLORS.exit,
  },
  dotGuest: {
    backgroundColor: COLORS.player,
  },
  dotOffline: {
    backgroundColor: COLORS.player,
  },
  dotPending: {
    backgroundColor: COLORS.shard,
  },
  dotIdle: {
    backgroundColor: COLORS.textSecondary,
  },
  roleText: {
    fontFamily: FONT_FAMILIES.mono.semiBold,
    fontWeight: FONT_WEIGHTS.semiBold,
    fontSize: 11,
    letterSpacing: 0.6,
    textTransform: 'uppercase',
    color: COLORS.textSecondary,
    includeFontPadding: false,
    flexShrink: 0,
  },
  identityText: {
    fontFamily: FONT_FAMILIES.mono.semiBold,
    fontWeight: FONT_WEIGHTS.semiBold,
    fontSize: TYPOGRAPHY.sizes.xs,
    color: COLORS.textPrimary,
    includeFontPadding: false,
    flexShrink: 1,
  },
  actions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 6,
  },
  actionBtn: {
    minHeight: 32,
    paddingVertical: 5,
    paddingHorizontal: 10,
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: COLORS.borderStone,
    backgroundColor: COLORS.bgChamber,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionBtnAccent: {
    backgroundColor: COLORS.warningBg,
    borderColor: COLORS.warningBorder,
  },
  actionBtnDanger: {
    backgroundColor: COLORS.errorBg,
    borderColor: COLORS.errorBorder,
  },
  actionBtnPressed: {
    backgroundColor: COLORS.bgElevatedHover,
    borderColor: COLORS.borderActive,
  },
  actionBtnDisabled: {
    opacity: 0.45,
  },
  actionBtnText: {
    fontFamily: FONT_FAMILIES.mono.semiBold,
    fontWeight: FONT_WEIGHTS.semiBold,
    fontSize: 11.5,
    letterSpacing: 0.4,
    textTransform: 'uppercase',
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  actionBtnTextAccent: {
    color: COLORS.warningText,
  },
  actionBtnTextDanger: {
    color: COLORS.errorText,
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING[2],
    maxWidth: 440,
    paddingVertical: 7,
    paddingHorizontal: 10,
    borderRadius: RADII.sm,
    backgroundColor: COLORS.errorBg,
    borderWidth: 1,
    borderColor: COLORS.errorBorder,
  },
  errorText: {
    flexShrink: 1,
    fontFamily: FONT_FAMILIES.body.regular,
    fontSize: 12.5,
    lineHeight: 17,
    color: COLORS.errorText,
    includeFontPadding: false,
  },
  errorDismissBtn: {
    minWidth: 26,
    minHeight: 26,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: RADII.xs,
  },
  errorDismissText: {
    fontFamily: FONT_FAMILIES.body.bold,
    fontWeight: FONT_WEIGHTS.bold,
    fontSize: 16,
    lineHeight: 18,
    color: COLORS.errorText,
    includeFontPadding: false,
  },
});
