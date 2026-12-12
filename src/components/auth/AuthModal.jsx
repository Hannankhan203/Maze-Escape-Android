import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Keyboard,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import Button from '../common/Button';
import Modal from '../common/Modal';
import { useAuth } from '../../context/useAuth';
import { validateCredentials } from '../../context/authErrors';
import {
  COLORS,
  FONT_FAMILIES,
  FONT_WEIGHTS,
  RADII,
  SPACING,
  TYPOGRAPHY,
} from '../../theme/tokens';

function resolveInitialMode({ hasActiveSession, isGuest, initialMode }) {
  if (hasActiveSession) {
    if (initialMode === 'confirm_sign_out') {
      return 'confirm_sign_out';
    }
    if (
      isGuest &&
      (initialMode === 'convert_guest' || initialMode === 'create_account')
    ) {
      return 'convert_guest';
    }
    if (isGuest && initialMode === 'sign_in') {
      return 'sign_in';
    }
    return 'profile';
  }

  if (initialMode === 'create_account') {
    return 'create_account';
  }
  return 'sign_in';
}

function getModalMetadata({
  isLoading,
  isLaunchGate,
  mode,
  isGuest,
  isLocalGuest,
  isGuestSwitchingToExisting,
}) {
  if (isLoading) {
    return {
      title: isLaunchGate ? 'ENTERING THE ABYSS' : 'ACCOUNT STATUS',
      subtitle: 'Checking Authentication Session',
    };
  }
  if (isLaunchGate) {
    return {
      title: 'ENTER THE ABYSS',
      subtitle:
        mode === 'create_account'
          ? 'Create an Account or Continue as Guest to Launch'
          : 'Sign In, Create an Account, or Continue as Guest',
    };
  }
  if (isGuestSwitchingToExisting) {
    return {
      title: 'SIGN IN TO EXISTING ACCOUNT',
      subtitle: 'Switch From Current Guest Session to Registered Account',
    };
  }
  switch (mode) {
    case 'profile':
      return {
        title: 'SURVIVOR ACCOUNT',
        subtitle: isLocalGuest
          ? 'Local Guest Session (Offline Mode)'
          : isGuest
            ? 'Active Guest Session'
            : 'Authenticated Survivor Account',
      };
    case 'convert_guest':
      return {
        title: 'UPGRADE GUEST ACCOUNT',
        subtitle: 'Attach Email & Password to Current Guest Session',
      };
    case 'confirm_sign_out':
      return {
        title: 'CONFIRM SIGN OUT',
        subtitle: isLocalGuest
          ? 'End Current Local Guest Session'
          : 'Disconnect Current Account Session',
      };
    case 'create_account':
      return {
        title: 'CREATE ACCOUNT',
        subtitle: 'Register an Email & Password Account',
      };
    case 'sign_in':
    default:
      return {
        title: 'SURVIVOR SIGN IN',
        subtitle: 'Sign In With Your Existing Account',
      };
  }
}

/**
 * Native Player Authentication & Start-Game Launch Gate Modal for THE ABYSS.
 *
 * Preserves the original web flows:
 *   - Sign In & Create Account tabs with validation
 *   - Guest continuation (establishing a real local guest session when offline)
 *   - Survivor Account / Local Guest profile view
 *   - Guest-to-Account upgrade flow (convert_guest)
 *   - Confirmed Sign Out
 *
 * Does not include password reset (not present in the original web UI) and
 * never fabricates remote authentication success when Firebase is unconfigured.
 */
function AuthModal({
  visible = false,
  isOpen,
  onClose,
  initialMode = 'sign_in',
  isLaunchGate = false,
  onAuthSuccess,
}) {
  const {
    userId,
    email: userEmail,
    isAuthenticated,
    isGuest,
    isLocalGuest,
    isEmailUser,
    hasActiveSession,
    isLoading,
    isConfigured,
    authError,
    isSubmitting,
    clearError,
    continueAsGuest,
    signIn,
    createAccount,
    convertGuestToAccount,
    signOut,
  } = useAuth();

  const resolvedOpen = isOpen !== undefined ? Boolean(isOpen) : Boolean(visible);

  const [mode, setMode] = useState(() =>
    resolveInitialMode({ hasActiveSession, isGuest, initialMode })
  );
  const [openedFromProfile, setOpenedFromProfile] = useState(false);

  const [emailInput, setEmailInput] = useState('');
  const [passwordInput, setPasswordInput] = useState('');
  const [confirmPasswordInput, setConfirmPasswordInput] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [focusedField, setFocusedField] = useState(null);
  const [localError, setLocalError] = useState(null);
  const [actionSuccess, setActionSuccess] = useState(null);

  const isMountedRef = useRef(true);
  const closeTimerRef = useRef(null);
  const authSuccessFiredRef = useRef(false);
  const sessionTokenRef = useRef(0);
  const isSubmittingLocalRef = useRef(false);

  const clearPendingCloseTimer = useCallback(() => {
    if (closeTimerRef.current !== null) {
      clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  }, []);

  const clearPasswordFields = useCallback(() => {
    setPasswordInput('');
    setConfirmPasswordInput('');
    setShowPassword(false);
    setShowConfirmPassword(false);
    setFocusedField(null);
  }, []);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      clearPendingCloseTimer();
    };
  }, [clearPendingCloseTimer]);

  useEffect(() => {
    sessionTokenRef.current += 1;
    authSuccessFiredRef.current = false;
    isSubmittingLocalRef.current = false;
    clearPendingCloseTimer();

    if (resolvedOpen) {
      clearError();
      setLocalError(null);
      setActionSuccess(null);
      clearPasswordFields();
      setOpenedFromProfile(false);
      setMode(resolveInitialMode({ hasActiveSession, isGuest, initialMode }));
    } else {
      clearPasswordFields();
      setLocalError(null);
      setActionSuccess(null);
    }
  }, [
    resolvedOpen,
    initialMode,
    isLaunchGate,
    isLoading,
    clearError,
    clearPasswordFields,
    clearPendingCloseTimer,
  ]);

  const handleClose = useCallback(() => {
    if (isSubmitting || isSubmittingLocalRef.current) {
      return;
    }
    Keyboard.dismiss();
    sessionTokenRef.current += 1;
    authSuccessFiredRef.current = false;
    clearPendingCloseTimer();
    clearPasswordFields();
    setLocalError(null);
    setActionSuccess(null);
    clearError();
    if (typeof onClose === 'function') {
      onClose();
    }
  }, [
    isSubmitting,
    clearPendingCloseTimer,
    clearPasswordFields,
    clearError,
    onClose,
  ]);

  const triggerLaunchSuccess = useCallback(
    (capturedToken, payload) => {
      if (
        !isMountedRef.current ||
        !resolvedOpen ||
        authSuccessFiredRef.current ||
        capturedToken !== sessionTokenRef.current ||
        typeof onAuthSuccess !== 'function'
      ) {
        return false;
      }
      authSuccessFiredRef.current = true;
      sessionTokenRef.current += 1;
      clearPendingCloseTimer();
      clearPasswordFields();
      setLocalError(null);
      setActionSuccess(null);
      clearError();
      onAuthSuccess(payload);
      return true;
    },
    [
      resolvedOpen,
      onAuthSuccess,
      clearPendingCloseTimer,
      clearPasswordFields,
      clearError,
    ]
  );

  const scheduleClose = useCallback(
    (delayMs = 450) => {
      clearPendingCloseTimer();
      const capturedToken = sessionTokenRef.current;
      closeTimerRef.current = setTimeout(() => {
        closeTimerRef.current = null;
        if (!isMountedRef.current || capturedToken !== sessionTokenRef.current) {
          return;
        }
        clearPasswordFields();
        setLocalError(null);
        setActionSuccess(null);
        clearError();
        if (typeof onClose === 'function') {
          onClose();
        }
      }, delayMs);
    },
    [clearPendingCloseTimer, clearPasswordFields, clearError, onClose]
  );

  const handleSwitchMode = useCallback(
    (nextMode, { fromProfile = false } = {}) => {
      if (isSubmitting || isSubmittingLocalRef.current) {
        return;
      }
      clearPendingCloseTimer();
      clearError();
      setLocalError(null);
      setActionSuccess(null);
      clearPasswordFields();
      setOpenedFromProfile(fromProfile);
      setMode(nextMode);
    },
    [isSubmitting, clearPendingCloseTimer, clearError, clearPasswordFields]
  );

  const handleFieldChange = useCallback(
    (setter) => (value) => {
      setLocalError(null);
      clearError();
      setter(value);
    },
    [clearError]
  );

  const handleSignInSubmit = useCallback(async () => {
    if (isSubmitting || isSubmittingLocalRef.current || isLoading) {
      return;
    }
    const capturedToken = sessionTokenRef.current;
    setLocalError(null);
    setActionSuccess(null);

    let normalizedEmail = '';
    try {
      const validated = validateCredentials(emailInput, passwordInput);
      normalizedEmail = validated.email;
    } catch (validationErr) {
      setLocalError(validationErr.message);
      return;
    }

    Keyboard.dismiss();
    isSubmittingLocalRef.current = true;
    try {
      const signedInUser = await signIn(normalizedEmail, passwordInput);
      if (!isMountedRef.current || capturedToken !== sessionTokenRef.current) {
        return;
      }
      clearPasswordFields();
      if (isLaunchGate && typeof onAuthSuccess === 'function') {
        triggerLaunchSuccess(capturedToken, {
          method: 'sign_in',
          user: signedInUser,
          isLocalGuest: false,
        });
        return;
      }
      setActionSuccess('Signed in successfully.');
      scheduleClose(450);
    } catch {
      // Error is safely mapped and stored in AuthContext; modal stays open
    } finally {
      isSubmittingLocalRef.current = false;
    }
  }, [
    isSubmitting,
    isLoading,
    emailInput,
    passwordInput,
    signIn,
    clearPasswordFields,
    isLaunchGate,
    onAuthSuccess,
    triggerLaunchSuccess,
    scheduleClose,
  ]);

  const handleCreateAccountSubmit = useCallback(async () => {
    if (isSubmitting || isSubmittingLocalRef.current || isLoading) {
      return;
    }
    const capturedToken = sessionTokenRef.current;
    setLocalError(null);
    setActionSuccess(null);

    let normalizedEmail = '';
    try {
      const validated = validateCredentials(emailInput, passwordInput);
      normalizedEmail = validated.email;
    } catch (validationErr) {
      setLocalError(validationErr.message);
      return;
    }

    if (passwordInput !== confirmPasswordInput) {
      setLocalError('Passwords do not match.');
      return;
    }

    Keyboard.dismiss();
    isSubmittingLocalRef.current = true;
    try {
      const createdUser = await createAccount(normalizedEmail, passwordInput);
      if (!isMountedRef.current || capturedToken !== sessionTokenRef.current) {
        return;
      }
      clearPasswordFields();
      if (isLaunchGate && typeof onAuthSuccess === 'function') {
        triggerLaunchSuccess(capturedToken, {
          method: 'create_account',
          user: createdUser,
          isLocalGuest: false,
        });
        return;
      }
      setActionSuccess('Account created and signed in.');
      scheduleClose(450);
    } catch {
      // Error is safely mapped and stored in AuthContext; modal stays open
    } finally {
      isSubmittingLocalRef.current = false;
    }
  }, [
    isSubmitting,
    isLoading,
    emailInput,
    passwordInput,
    confirmPasswordInput,
    createAccount,
    clearPasswordFields,
    isLaunchGate,
    onAuthSuccess,
    triggerLaunchSuccess,
    scheduleClose,
  ]);

  const handleContinueAsGuest = useCallback(async () => {
    if (isSubmitting || isSubmittingLocalRef.current || isLoading) {
      return;
    }
    Keyboard.dismiss();
    const capturedToken = sessionTokenRef.current;
    setLocalError(null);
    setActionSuccess(null);

    if (hasActiveSession) {
      if (isLaunchGate && typeof onAuthSuccess === 'function') {
        triggerLaunchSuccess(capturedToken, {
          method: isLocalGuest ? 'local_guest' : isGuest ? 'guest' : 'authenticated',
          isLocalGuest,
        });
      } else {
        handleClose();
      }
      return;
    }

    isSubmittingLocalRef.current = true;
    try {
      const guestUser = await continueAsGuest();
      if (!isMountedRef.current || capturedToken !== sessionTokenRef.current) {
        return;
      }
      clearPasswordFields();
      if (isLaunchGate && typeof onAuthSuccess === 'function') {
        triggerLaunchSuccess(capturedToken, {
          method: isConfigured ? 'guest' : 'local_guest',
          user: guestUser,
          isLocalGuest: !isConfigured,
        });
        return;
      }
      setActionSuccess(
        isConfigured
          ? 'Guest session started.'
          : 'Local guest session started (offline mode).'
      );
      scheduleClose(450);
    } catch {
      // Error is safely mapped and stored in AuthContext
    } finally {
      isSubmittingLocalRef.current = false;
    }
  }, [
    isSubmitting,
    isLoading,
    hasActiveSession,
    isLaunchGate,
    onAuthSuccess,
    isLocalGuest,
    isGuest,
    continueAsGuest,
    clearPasswordFields,
    triggerLaunchSuccess,
    isConfigured,
    scheduleClose,
    handleClose,
  ]);

  const handleConvertGuestSubmit = useCallback(async () => {
    if (isSubmitting || isSubmittingLocalRef.current || isLoading) {
      return;
    }
    const capturedToken = sessionTokenRef.current;
    setLocalError(null);
    setActionSuccess(null);

    let normalizedEmail = '';
    try {
      const validated = validateCredentials(emailInput, passwordInput);
      normalizedEmail = validated.email;
    } catch (validationErr) {
      setLocalError(validationErr.message);
      return;
    }

    if (passwordInput !== confirmPasswordInput) {
      setLocalError('Passwords do not match.');
      return;
    }

    Keyboard.dismiss();
    isSubmittingLocalRef.current = true;
    try {
      await convertGuestToAccount(normalizedEmail, passwordInput);
      if (!isMountedRef.current || capturedToken !== sessionTokenRef.current) {
        return;
      }
      clearPasswordFields();
      setActionSuccess(
        'Guest account upgraded successfully. Your session identity was preserved.'
      );
      scheduleClose(550);
    } catch {
      // Error is safely mapped and stored in AuthContext; active guest session preserved
    } finally {
      isSubmittingLocalRef.current = false;
    }
  }, [
    isSubmitting,
    isLoading,
    emailInput,
    passwordInput,
    confirmPasswordInput,
    convertGuestToAccount,
    clearPasswordFields,
    scheduleClose,
  ]);

  const handleConfirmSignOut = useCallback(async () => {
    if (isSubmitting || isSubmittingLocalRef.current || isLoading) {
      return;
    }
    Keyboard.dismiss();
    const capturedToken = sessionTokenRef.current;
    setLocalError(null);
    isSubmittingLocalRef.current = true;
    try {
      await signOut();
      if (!isMountedRef.current || capturedToken !== sessionTokenRef.current) {
        return;
      }
      setEmailInput('');
      clearPasswordFields();
      setLocalError(null);
      setActionSuccess(null);
      clearError();
      if (typeof onClose === 'function') {
        onClose();
      }
    } catch {
      // Error stored in AuthContext
    } finally {
      isSubmittingLocalRef.current = false;
    }
  }, [isSubmitting, isLoading, signOut, clearPasswordFields, clearError, onClose]);

  const handleCancelSubflow = useCallback(() => {
    if (openedFromProfile && hasActiveSession) {
      handleSwitchMode('profile', { fromProfile: false });
      return;
    }
    handleClose();
  }, [openedFromProfile, hasActiveSession, handleSwitchMode, handleClose]);

  const activeError = localError || authError;
  const isGuestSwitchingToExisting = Boolean(
    hasActiveSession && isGuest && mode === 'sign_in'
  );

  const { title, subtitle } = getModalMetadata({
    isLoading,
    isLaunchGate,
    mode,
    isGuest,
    isLocalGuest,
    isGuestSwitchingToExisting,
  });

  const showSignInOrCreateForm = Boolean(
    !isLoading &&
      (mode === 'sign_in' || mode === 'create_account') &&
      (!hasActiveSession || isGuestSwitchingToExisting || Boolean(actionSuccess))
  );

  return (
    <Modal
      visible={resolvedOpen}
      onClose={handleClose}
      title={title}
      subtitle={subtitle}
      size="sm"
      showCloseButton={!isSubmitting}
      closeOnBackdrop={!isSubmitting}
      closeOnBack={!isSubmitting}
      accessibilityLabel={title}
      testID="auth-modal"
    >
      <View style={styles.container} testID="auth-modal-content">
        {isLoading ? (
          <View style={styles.stack} testID="auth-loading-view">
            <View style={styles.infoBox}>
              <Text style={styles.infoTitle}>Restoring Session</Text>
              <Text style={styles.infoText}>
                Checking for an active survivor session. Please wait a moment.
              </Text>
            </View>
            <Button
              variant="secondary"
              size="md"
              fullWidth
              onPress={handleClose}
              testID="auth-loading-close-btn"
            >
              Cancel
            </Button>
          </View>
        ) : null}

        {/* Account Status / Profile View */}
        {!isLoading && hasActiveSession && mode === 'profile' ? (
          <View style={styles.stack} testID="auth-profile-view">
            <View style={styles.profileCard}>
              <View style={styles.profileRow}>
                <Text style={styles.profileLabel}>Status</Text>
                <View
                  style={[
                    styles.badge,
                    isGuest ? styles.badgeGuest : styles.badgeEmail,
                  ]}
                  testID="auth-profile-status-badge"
                >
                  <View
                    style={[
                      styles.badgeDot,
                      {
                        backgroundColor: isGuest ? COLORS.player : COLORS.exit,
                      },
                    ]}
                  />
                  <Text
                    style={[
                      styles.badgeText,
                      isGuest ? styles.badgeGuestText : styles.badgeEmailText,
                    ]}
                  >
                    {isLocalGuest
                      ? 'Local Guest Session'
                      : isGuest
                        ? 'Guest Session'
                        : 'Email Account'}
                  </Text>
                </View>
              </View>

              <View style={styles.profileRow}>
                <Text style={styles.profileLabel}>Sync Mode</Text>
                <Text style={styles.profileValue}>
                  {isLocalGuest ? 'Local Only (Offline)' : 'Cloud Linked'}
                </Text>
              </View>

              {isEmailUser && userEmail ? (
                <View style={styles.profileRow}>
                  <Text style={styles.profileLabel}>Email</Text>
                  <Text
                    style={styles.profileValue}
                    numberOfLines={1}
                    testID="auth-profile-email"
                  >
                    {userEmail}
                  </Text>
                </View>
              ) : null}

              {userId ? (
                <View style={styles.profileRow}>
                  <Text style={styles.profileLabel}>Account ID</Text>
                  <Text style={styles.profileValueMono}>
                    {`${userId.slice(0, 12)}...`}
                  </Text>
                </View>
              ) : null}
            </View>

            {isGuest ? (
              <View
                style={isLocalGuest ? styles.warningBox : styles.infoBox}
              >
                <Text
                  style={isLocalGuest ? styles.warningTitle : styles.infoTitle}
                >
                  {isLocalGuest
                    ? 'Local Guest Session Active'
                    : 'Guest Session Active'}
                </Text>
                <Text
                  style={isLocalGuest ? styles.warningText : styles.infoText}
                >
                  {isLocalGuest
                    ? 'You are playing in an in-memory local guest session. Cloud authentication is not configured in this build, so progress is not synced remotely.'
                    : 'You are signed in as an anonymous guest. Upgrade this guest account with an email and password to keep your saves permanently.'}
                </Text>
              </View>
            ) : null}

            {actionSuccess ? (
              <View style={styles.successBox} accessibilityRole="alert">
                <Text style={styles.successText}>{actionSuccess}</Text>
              </View>
            ) : null}

            <View style={styles.actionsStack}>
              {isGuest ? (
                <>
                  <Button
                    variant="primary"
                    size="md"
                    fullWidth
                    onPress={() =>
                      handleSwitchMode('convert_guest', { fromProfile: true })
                    }
                    disabled={isSubmitting}
                    testID="auth-upgrade-btn"
                  >
                    Upgrade Guest Account
                  </Button>
                  <Button
                    variant="secondary"
                    size="md"
                    fullWidth
                    onPress={() =>
                      handleSwitchMode('sign_in', { fromProfile: true })
                    }
                    disabled={isSubmitting}
                    testID="auth-guest-switch-signin-btn"
                  >
                    Sign In to Existing Account
                  </Button>
                </>
              ) : null}

              <Button
                variant="danger"
                size="md"
                fullWidth
                onPress={() =>
                  handleSwitchMode('confirm_sign_out', { fromProfile: true })
                }
                disabled={isSubmitting}
                testID="auth-signout-init-btn"
              >
                Sign Out
              </Button>

              <Button
                variant="secondary"
                size="md"
                fullWidth
                onPress={handleClose}
                disabled={isSubmitting}
                testID="auth-profile-back-btn"
              >
                Back
              </Button>
            </View>
          </View>
        ) : null}

        {/* Confirmed Sign-Out View */}
        {!isLoading && hasActiveSession && mode === 'confirm_sign_out' ? (
          <View style={styles.stack} testID="auth-confirm-signout-view">
            <View style={isGuest ? styles.warningBox : styles.infoBox}>
              <Text style={isGuest ? styles.warningTitle : styles.infoTitle}>
                {isLocalGuest
                  ? 'End Local Guest Session?'
                  : isGuest
                    ? 'Sign Out of Guest Session?'
                    : 'Sign Out of Account?'}
              </Text>
              <Text style={isGuest ? styles.warningText : styles.infoText}>
                {isLocalGuest
                  ? 'Signing out clears your active local guest session on this device. You will be prompted again before starting a new game.'
                  : isGuest
                    ? 'Signing out disconnects this anonymous guest session on this device.'
                    : 'Signing out disconnects your account from this device.'}
              </Text>
            </View>

            {activeError ? (
              <View
                style={styles.errorBox}
                accessibilityRole="alert"
                testID="auth-error-banner"
              >
                <Text style={styles.errorText}>{activeError}</Text>
              </View>
            ) : null}

            <View style={styles.actionsStack}>
              <Button
                variant="danger"
                size="md"
                fullWidth
                onPress={handleConfirmSignOut}
                disabled={isSubmitting}
                testID="auth-signout-confirm-btn"
              >
                {isSubmitting ? 'Signing Out...' : 'Confirm Sign Out'}
              </Button>

              {isGuest ? (
                <Button
                  variant="primary"
                  size="md"
                  fullWidth
                  onPress={() =>
                    handleSwitchMode('convert_guest', {
                      fromProfile: openedFromProfile,
                    })
                  }
                  disabled={isSubmitting}
                  testID="auth-signout-upgrade-btn"
                >
                  Upgrade Guest Account Instead
                </Button>
              ) : null}

              <Button
                variant="secondary"
                size="md"
                fullWidth
                onPress={handleCancelSubflow}
                disabled={isSubmitting}
                testID="auth-signout-cancel-btn"
              >
                Cancel
              </Button>
            </View>
          </View>
        ) : null}

        {/* Sign In & Create Account Forms */}
        {showSignInOrCreateForm ? (
          <View style={styles.stack}>
            {!isConfigured ? (
              <View style={styles.warningBox} testID="auth-offline-notice">
                <Text style={styles.warningTitle}>
                  Cloud Authentication Unavailable (Offline Mode)
                </Text>
                <Text style={styles.warningText}>
                  Remote account sign-in and creation are not configured in this
                  build. You can continue immediately in a local guest session.
                </Text>
              </View>
            ) : isLaunchGate ? (
              <View style={styles.infoBox} testID="auth-launch-gate-banner">
                <Text style={styles.infoTitle}>Authentication Choice</Text>
                <Text style={styles.infoText}>
                  Sign in or create an account to enable cloud saves, or
                  continue as a guest to enter THE ABYSS immediately.
                </Text>
              </View>
            ) : null}

            {isGuestSwitchingToExisting ? (
              <View style={styles.warningBox} testID="auth-guest-switch-notice">
                <Text style={styles.warningTitle}>
                  Switching to an Existing Account
                </Text>
                <Text style={styles.warningText}>
                  Signing into an existing account switches your active session
                  away from your current guest session.
                </Text>
              </View>
            ) : (
              <View
                style={styles.tabs}
                accessibilityRole="tablist"
                accessibilityLabel="Authentication mode"
              >
                <Pressable
                  onPress={() => handleSwitchMode('sign_in')}
                  disabled={isSubmitting}
                  accessibilityRole="tab"
                  accessibilityState={{
                    selected: mode === 'sign_in',
                    disabled: isSubmitting,
                  }}
                  style={[
                    styles.tab,
                    mode === 'sign_in' && styles.tabActive,
                  ]}
                  testID="auth-tab-signin"
                >
                  <Text
                    style={[
                      styles.tabText,
                      mode === 'sign_in' && styles.tabTextActive,
                    ]}
                  >
                    Sign In
                  </Text>
                </Pressable>

                <Pressable
                  onPress={() => handleSwitchMode('create_account')}
                  disabled={isSubmitting}
                  accessibilityRole="tab"
                  accessibilityState={{
                    selected: mode === 'create_account',
                    disabled: isSubmitting,
                  }}
                  style={[
                    styles.tab,
                    mode === 'create_account' && styles.tabActive,
                  ]}
                  testID="auth-tab-create"
                >
                  <Text
                    style={[
                      styles.tabText,
                      mode === 'create_account' && styles.tabTextActive,
                    ]}
                  >
                    Create Account
                  </Text>
                </Pressable>
              </View>
            )}

            {activeError ? (
              <View
                style={styles.errorBox}
                accessibilityRole="alert"
                accessibilityLiveRegion="assertive"
                testID="auth-error-banner"
              >
                <Text style={styles.errorText}>{activeError}</Text>
              </View>
            ) : null}

            {actionSuccess ? (
              <View
                style={styles.successBox}
                accessibilityRole="alert"
                accessibilityLiveRegion="polite"
              >
                <Text style={styles.successText}>{actionSuccess}</Text>
              </View>
            ) : null}

            <View style={styles.field}>
              <Text style={styles.label}>Email Address</Text>
              <View
                style={[
                  styles.inputWrapper,
                  focusedField === 'email' && styles.inputWrapperFocused,
                  isSubmitting && styles.inputWrapperDisabled,
                ]}
              >
                <TextInput
                  value={emailInput}
                  onChangeText={handleFieldChange(setEmailInput)}
                  placeholder="survivor@facility.net"
                  placeholderTextColor={COLORS.textPlaceholder}
                  keyboardType="email-address"
                  autoCapitalize="none"
                  autoCorrect={false}
                  autoComplete="email"
                  textContentType="emailAddress"
                  returnKeyType="next"
                  editable={!isSubmitting}
                  onFocus={() => setFocusedField('email')}
                  onBlur={() => setFocusedField(null)}
                  accessibilityLabel="Email Address"
                  testID="auth-email-input"
                  style={styles.input}
                />
              </View>
            </View>

            <View style={styles.field}>
              <Text style={styles.label}>Password</Text>
              <View
                style={[
                  styles.inputWrapper,
                  focusedField === 'password' && styles.inputWrapperFocused,
                  isSubmitting && styles.inputWrapperDisabled,
                ]}
              >
                <TextInput
                  value={passwordInput}
                  onChangeText={handleFieldChange(setPasswordInput)}
                  placeholder="Min 6 characters"
                  placeholderTextColor={COLORS.textPlaceholder}
                  secureTextEntry={!showPassword}
                  autoCapitalize="none"
                  autoCorrect={false}
                  spellCheck={false}
                  autoComplete={
                    mode === 'sign_in' ? 'current-password' : 'new-password'
                  }
                  textContentType="password"
                  returnKeyType={mode === 'sign_in' ? 'done' : 'next'}
                  editable={!isSubmitting}
                  onFocus={() => setFocusedField('password')}
                  onBlur={() => setFocusedField(null)}
                  onSubmitEditing={
                    mode === 'sign_in' ? handleSignInSubmit : undefined
                  }
                  accessibilityLabel="Password"
                  testID="auth-password-input"
                  style={styles.input}
                />
                <Pressable
                  onPress={() => setShowPassword((prev) => !prev)}
                  disabled={isSubmitting}
                  hitSlop={6}
                  accessibilityRole="button"
                  accessibilityLabel={
                    showPassword ? 'Hide password' : 'Show password'
                  }
                  accessibilityState={{
                    disabled: isSubmitting,
                    checked: showPassword,
                  }}
                  style={styles.visibilityToggle}
                  testID="auth-password-toggle"
                >
                  <Text style={styles.visibilityToggleText}>
                    {showPassword ? 'HIDE' : 'SHOW'}
                  </Text>
                </Pressable>
              </View>
            </View>

            {mode === 'create_account' ? (
              <View style={styles.field}>
                <Text style={styles.label}>Confirm Password</Text>
                <View
                  style={[
                    styles.inputWrapper,
                    focusedField === 'confirm' && styles.inputWrapperFocused,
                    isSubmitting && styles.inputWrapperDisabled,
                  ]}
                >
                  <TextInput
                    value={confirmPasswordInput}
                    onChangeText={handleFieldChange(setConfirmPasswordInput)}
                    placeholder="Repeat password"
                    placeholderTextColor={COLORS.textPlaceholder}
                    secureTextEntry={!showConfirmPassword}
                    autoCapitalize="none"
                    autoCorrect={false}
                    spellCheck={false}
                    autoComplete="new-password"
                    textContentType="password"
                    returnKeyType="done"
                    editable={!isSubmitting}
                    onFocus={() => setFocusedField('confirm')}
                    onBlur={() => setFocusedField(null)}
                    onSubmitEditing={handleCreateAccountSubmit}
                    accessibilityLabel="Confirm Password"
                    testID="auth-confirm-password-input"
                    style={styles.input}
                  />
                  <Pressable
                    onPress={() => setShowConfirmPassword((prev) => !prev)}
                    disabled={isSubmitting}
                    hitSlop={6}
                    accessibilityRole="button"
                    accessibilityLabel={
                      showConfirmPassword
                        ? 'Hide confirm password'
                        : 'Show confirm password'
                    }
                    accessibilityState={{
                      disabled: isSubmitting,
                      checked: showConfirmPassword,
                    }}
                    style={styles.visibilityToggle}
                    testID="auth-confirm-password-toggle"
                  >
                    <Text style={styles.visibilityToggleText}>
                      {showConfirmPassword ? 'HIDE' : 'SHOW'}
                    </Text>
                  </Pressable>
                </View>
              </View>
            ) : null}

            <View style={styles.actionsStack}>
              <Button
                variant="primary"
                size="md"
                fullWidth
                onPress={
                  mode === 'sign_in'
                    ? handleSignInSubmit
                    : handleCreateAccountSubmit
                }
                disabled={isSubmitting}
                testID="auth-submit-btn"
              >
                {isSubmitting
                  ? mode === 'sign_in'
                    ? 'Signing In...'
                    : 'Creating Account...'
                  : mode === 'sign_in'
                    ? isLaunchGate
                      ? 'Sign In & Enter'
                      : 'Sign In'
                    : isLaunchGate
                      ? 'Create Account & Enter'
                      : 'Create Account'}
              </Button>

              {isGuestSwitchingToExisting ? (
                <Button
                  variant="secondary"
                  size="sm"
                  fullWidth
                  onPress={() =>
                    handleSwitchMode('convert_guest', {
                      fromProfile: openedFromProfile,
                    })
                  }
                  disabled={isSubmitting}
                  testID="auth-switch-to-upgrade-btn"
                >
                  Upgrade Current Guest Account Instead
                </Button>
              ) : null}
            </View>

            {!isGuestSwitchingToExisting ? (
              <>
                <View style={styles.dividerRow}>
                  <View style={styles.dividerLine} />
                  <Text style={styles.dividerText}>OR</Text>
                  <View style={styles.dividerLine} />
                </View>

                <Button
                  variant="secondary"
                  size="md"
                  fullWidth
                  onPress={handleContinueAsGuest}
                  disabled={isSubmitting}
                  testID="auth-guest-btn"
                >
                  {isSubmitting
                    ? 'Starting Session...'
                    : isConfigured
                      ? 'Continue as Guest'
                      : 'Continue as Guest (Local Session)'}
                </Button>
              </>
            ) : null}

            <Button
              variant="ghost"
              size="sm"
              fullWidth
              onPress={
                isGuestSwitchingToExisting ? handleCancelSubflow : handleClose
              }
              disabled={isSubmitting}
              testID="auth-cancel-btn"
            >
              {isLaunchGate ? 'Cancel' : 'Cancel / Back'}
            </Button>
          </View>
        ) : null}

        {/* Guest-to-Account Upgrade Flow */}
        {!isLoading &&
        hasActiveSession &&
        (isGuest || Boolean(actionSuccess)) &&
        mode === 'convert_guest' ? (
          <View style={styles.stack} testID="auth-convert-view">
            <View style={isConfigured ? styles.infoBox : styles.warningBox}>
              <Text
                style={isConfigured ? styles.infoTitle : styles.warningTitle}
              >
                {isConfigured
                  ? 'Preserve Guest Identity & Cloud Saves'
                  : 'Cloud Upgrade Unavailable (Offline Mode)'}
              </Text>
              <Text
                style={isConfigured ? styles.infoText : styles.warningText}
              >
                {isConfigured
                  ? 'Upgrading links an email and password to your active guest session without creating a duplicate account.'
                  : 'Cloud authentication is not configured in this build. Your local guest session will remain active.'}
              </Text>
            </View>

            {activeError ? (
              <View
                style={styles.errorBox}
                accessibilityRole="alert"
                accessibilityLiveRegion="assertive"
                testID="auth-error-banner"
              >
                <Text style={styles.errorText}>{activeError}</Text>
              </View>
            ) : null}

            {actionSuccess ? (
              <View style={styles.successBox} accessibilityRole="alert">
                <Text style={styles.successText}>{actionSuccess}</Text>
              </View>
            ) : null}

            <View style={styles.field}>
              <Text style={styles.label}>Account Email</Text>
              <View
                style={[
                  styles.inputWrapper,
                  focusedField === 'convert-email' && styles.inputWrapperFocused,
                  isSubmitting && styles.inputWrapperDisabled,
                ]}
              >
                <TextInput
                  value={emailInput}
                  onChangeText={handleFieldChange(setEmailInput)}
                  placeholder="survivor@facility.net"
                  placeholderTextColor={COLORS.textPlaceholder}
                  keyboardType="email-address"
                  autoCapitalize="none"
                  autoCorrect={false}
                  autoComplete="email"
                  textContentType="emailAddress"
                  returnKeyType="next"
                  editable={!isSubmitting}
                  onFocus={() => setFocusedField('convert-email')}
                  onBlur={() => setFocusedField(null)}
                  accessibilityLabel="Account Email"
                  testID="convert-email-input"
                  style={styles.input}
                />
              </View>
            </View>

            <View style={styles.field}>
              <Text style={styles.label}>Set Password</Text>
              <View
                style={[
                  styles.inputWrapper,
                  focusedField === 'convert-password' &&
                    styles.inputWrapperFocused,
                  isSubmitting && styles.inputWrapperDisabled,
                ]}
              >
                <TextInput
                  value={passwordInput}
                  onChangeText={handleFieldChange(setPasswordInput)}
                  placeholder="Min 6 characters"
                  placeholderTextColor={COLORS.textPlaceholder}
                  secureTextEntry={!showPassword}
                  autoCapitalize="none"
                  autoCorrect={false}
                  spellCheck={false}
                  autoComplete="new-password"
                  textContentType="password"
                  returnKeyType="next"
                  editable={!isSubmitting}
                  onFocus={() => setFocusedField('convert-password')}
                  onBlur={() => setFocusedField(null)}
                  accessibilityLabel="Set Password"
                  testID="convert-password-input"
                  style={styles.input}
                />
                <Pressable
                  onPress={() => setShowPassword((prev) => !prev)}
                  disabled={isSubmitting}
                  hitSlop={6}
                  accessibilityRole="button"
                  accessibilityLabel={
                    showPassword ? 'Hide password' : 'Show password'
                  }
                  style={styles.visibilityToggle}
                  testID="convert-password-toggle"
                >
                  <Text style={styles.visibilityToggleText}>
                    {showPassword ? 'HIDE' : 'SHOW'}
                  </Text>
                </Pressable>
              </View>
            </View>

            <View style={styles.field}>
              <Text style={styles.label}>Confirm Password</Text>
              <View
                style={[
                  styles.inputWrapper,
                  focusedField === 'convert-confirm' &&
                    styles.inputWrapperFocused,
                  isSubmitting && styles.inputWrapperDisabled,
                ]}
              >
                <TextInput
                  value={confirmPasswordInput}
                  onChangeText={handleFieldChange(setConfirmPasswordInput)}
                  placeholder="Repeat password"
                  placeholderTextColor={COLORS.textPlaceholder}
                  secureTextEntry={!showConfirmPassword}
                  autoCapitalize="none"
                  autoCorrect={false}
                  spellCheck={false}
                  autoComplete="new-password"
                  textContentType="password"
                  returnKeyType="done"
                  editable={!isSubmitting}
                  onFocus={() => setFocusedField('convert-confirm')}
                  onBlur={() => setFocusedField(null)}
                  onSubmitEditing={handleConvertGuestSubmit}
                  accessibilityLabel="Confirm Password"
                  testID="convert-confirm-password-input"
                  style={styles.input}
                />
                <Pressable
                  onPress={() => setShowConfirmPassword((prev) => !prev)}
                  disabled={isSubmitting}
                  hitSlop={6}
                  accessibilityRole="button"
                  accessibilityLabel={
                    showConfirmPassword
                      ? 'Hide confirm password'
                      : 'Show confirm password'
                  }
                  style={styles.visibilityToggle}
                  testID="convert-confirm-password-toggle"
                >
                  <Text style={styles.visibilityToggleText}>
                    {showConfirmPassword ? 'HIDE' : 'SHOW'}
                  </Text>
                </Pressable>
              </View>
            </View>

            <View style={styles.actionsStack}>
              <Button
                variant="primary"
                size="md"
                fullWidth
                onPress={handleConvertGuestSubmit}
                disabled={isSubmitting}
                testID="convert-submit-btn"
              >
                {isSubmitting ? 'Upgrading Account...' : 'Upgrade Account'}
              </Button>
              <Button
                variant="secondary"
                size="sm"
                fullWidth
                onPress={() =>
                  handleSwitchMode('sign_in', {
                    fromProfile: openedFromProfile,
                  })
                }
                disabled={isSubmitting}
                testID="convert-switch-signin-btn"
              >
                Sign In to Existing Account Instead
              </Button>
              <Button
                variant="ghost"
                size="sm"
                fullWidth
                onPress={handleCancelSubflow}
                disabled={isSubmitting}
                testID="convert-cancel-btn"
              >
                Cancel / Back
              </Button>
            </View>
          </View>
        ) : null}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: {
    width: '100%',
  },
  stack: {
    gap: SPACING[3],
  },
  tabs: {
    flexDirection: 'row',
    gap: 6,
    padding: 4,
    backgroundColor: COLORS.bgRecessed,
    borderWidth: 1,
    borderColor: COLORS.borderStone,
    borderRadius: RADII.sm,
  },
  tab: {
    flex: 1,
    minHeight: 38,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 8,
    paddingHorizontal: 10,
    borderRadius: 4,
    borderWidth: 1,
    borderColor: 'transparent',
  },
  tabActive: {
    backgroundColor: COLORS.bgElevated,
    borderColor: COLORS.borderActive,
  },
  tabText: {
    fontFamily: FONT_FAMILIES.display.bold,
    fontWeight: FONT_WEIGHTS.bold,
    fontSize: 13,
    letterSpacing: 0.6,
    textTransform: 'uppercase',
    color: COLORS.textMuted,
    includeFontPadding: false,
  },
  tabTextActive: {
    color: COLORS.textPrimary,
  },
  field: {
    gap: 6,
  },
  label: {
    fontFamily: FONT_FAMILIES.mono.semiBold,
    fontWeight: FONT_WEIGHTS.semiBold,
    fontSize: TYPOGRAPHY.sizes.xs,
    letterSpacing: 0.6,
    textTransform: 'uppercase',
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  inputWrapper: {
    flexDirection: 'row',
    alignItems: 'center',
    width: '100%',
    minHeight: 44,
    backgroundColor: COLORS.bgRecessed,
    borderWidth: 1,
    borderColor: COLORS.borderStone,
    borderRadius: RADII.sm,
    paddingLeft: SPACING[3],
    paddingRight: SPACING[1],
  },
  inputWrapperFocused: {
    borderColor: COLORS.player,
  },
  inputWrapperDisabled: {
    opacity: 0.55,
  },
  input: {
    flex: 1,
    minWidth: 0,
    minHeight: 42,
    paddingVertical: 10,
    paddingRight: SPACING[2],
    fontFamily: FONT_FAMILIES.body.regular,
    fontSize: 14,
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  visibilityToggle: {
    minWidth: 44,
    minHeight: 36,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: SPACING[2],
    borderRadius: RADII.xs,
  },
  visibilityToggleText: {
    fontFamily: FONT_FAMILIES.mono.semiBold,
    fontWeight: FONT_WEIGHTS.semiBold,
    fontSize: TYPOGRAPHY.sizes.xxs,
    letterSpacing: 0.6,
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  actionsStack: {
    gap: SPACING[2],
    marginTop: 2,
  },
  dividerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING[3],
    marginVertical: 2,
  },
  dividerLine: {
    flex: 1,
    height: 1,
    backgroundColor: COLORS.borderStone,
  },
  dividerText: {
    fontFamily: FONT_FAMILIES.mono.semiBold,
    fontWeight: FONT_WEIGHTS.semiBold,
    fontSize: TYPOGRAPHY.sizes.xxs,
    letterSpacing: 1,
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  infoBox: {
    gap: 4,
    padding: SPACING[3],
    borderRadius: RADII.sm,
    backgroundColor: COLORS.infoBg,
    borderWidth: 1,
    borderColor: COLORS.infoBorder,
  },
  infoTitle: {
    fontFamily: FONT_FAMILIES.display.bold,
    fontWeight: FONT_WEIGHTS.bold,
    fontSize: 13,
    color: COLORS.infoText,
    includeFontPadding: false,
  },
  infoText: {
    fontFamily: FONT_FAMILIES.body.regular,
    fontSize: 13,
    lineHeight: 18,
    color: COLORS.infoText,
    includeFontPadding: false,
  },
  warningBox: {
    gap: 4,
    padding: SPACING[3],
    borderRadius: RADII.sm,
    backgroundColor: COLORS.warningBg,
    borderWidth: 1,
    borderColor: COLORS.warningBorder,
  },
  warningTitle: {
    fontFamily: FONT_FAMILIES.display.bold,
    fontWeight: FONT_WEIGHTS.bold,
    fontSize: 13,
    color: COLORS.warningText,
    includeFontPadding: false,
  },
  warningText: {
    fontFamily: FONT_FAMILIES.body.regular,
    fontSize: 13,
    lineHeight: 18,
    color: COLORS.warningText,
    includeFontPadding: false,
  },
  errorBox: {
    paddingVertical: 10,
    paddingHorizontal: SPACING[3],
    borderRadius: RADII.sm,
    backgroundColor: COLORS.errorBg,
    borderWidth: 1,
    borderColor: COLORS.errorBorder,
  },
  errorText: {
    fontFamily: FONT_FAMILIES.body.regular,
    fontSize: 13,
    lineHeight: 19,
    color: COLORS.errorText,
    includeFontPadding: false,
  },
  successBox: {
    paddingVertical: 9,
    paddingHorizontal: SPACING[3],
    borderRadius: RADII.sm,
    backgroundColor: COLORS.successBg,
    borderWidth: 1,
    borderColor: COLORS.successBorder,
  },
  successText: {
    fontFamily: FONT_FAMILIES.body.medium,
    fontWeight: FONT_WEIGHTS.medium,
    fontSize: 13,
    lineHeight: 18,
    color: COLORS.successText,
    textAlign: 'center',
    includeFontPadding: false,
  },
  profileCard: {
    gap: 10,
    padding: SPACING[3],
    borderRadius: RADII.sm,
    backgroundColor: COLORS.bgRecessed,
    borderWidth: 1,
    borderColor: COLORS.borderStone,
  },
  profileRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING[3],
  },
  profileLabel: {
    fontFamily: FONT_FAMILIES.mono.semiBold,
    fontWeight: FONT_WEIGHTS.semiBold,
    fontSize: TYPOGRAPHY.sizes.xs,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  profileValue: {
    flexShrink: 1,
    fontFamily: FONT_FAMILIES.body.medium,
    fontWeight: FONT_WEIGHTS.medium,
    fontSize: 13,
    color: COLORS.textPrimary,
    textAlign: 'right',
    includeFontPadding: false,
  },
  profileValueMono: {
    fontFamily: FONT_FAMILIES.mono.regular,
    fontSize: 12,
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 4,
    paddingHorizontal: 8,
    borderRadius: RADII.full,
    borderWidth: 1,
  },
  badgeGuest: {
    backgroundColor: COLORS.warningBg,
    borderColor: COLORS.warningBorder,
  },
  badgeEmail: {
    backgroundColor: COLORS.successBg,
    borderColor: COLORS.successBorder,
  },
  badgeDot: {
    width: 7,
    height: 7,
    borderRadius: RADII.full,
  },
  badgeText: {
    fontFamily: FONT_FAMILIES.mono.semiBold,
    fontWeight: FONT_WEIGHTS.semiBold,
    fontSize: 11,
    includeFontPadding: false,
  },
  badgeGuestText: {
    color: COLORS.warningText,
  },
  badgeEmailText: {
    color: COLORS.successText,
  },
});

export default AuthModal;
