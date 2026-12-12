import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Keyboard,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Button from '../common/Button';
import Modal from '../common/Modal';
import { useAuth } from '../../context/useAuth';
import { isNetworkAuthError, validateCredentials } from '../../context/authErrors';
import { useKeyboardMetrics } from '../../hooks/useKeyboardMetrics';
import {
  COLORS,
  FONT_FAMILIES,
  FONT_WEIGHTS,
  RADII,
  SPACING,
  TYPOGRAPHY,
} from '../../theme/tokens';

function resolveInitialMode({
  hasActiveSession,
  isGuest,
  isLocalGuest,
  initialMode,
}) {
  if (hasActiveSession) {
    if (initialMode === 'confirm_sign_out') {
      return 'confirm_sign_out';
    }
    if (
      isGuest &&
      !isLocalGuest &&
      (initialMode === 'convert_guest' || initialMode === 'create_account')
    ) {
      return 'convert_guest';
    }
    if (isLocalGuest && initialMode === 'create_account') {
      return 'create_account';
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

const AuthEmailField = React.forwardRef(function AuthEmailField(
  {
    fieldKey,
    label,
    value,
    onChangeText,
    isCompact,
    isFocused,
    isSubmitting,
    containerRef,
    onFocusField,
    onBlurField,
    onSubmitEditing,
    testID,
  },
  inputRef
) {
  return (
    <View ref={containerRef} style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <View
        style={[
          styles.inputWrapper,
          isCompact && styles.inputWrapperCompact,
          isFocused && styles.inputWrapperFocused,
          isSubmitting && styles.inputWrapperDisabled,
        ]}
      >
        <TextInput
          ref={inputRef}
          value={value}
          onChangeText={onChangeText}
          placeholder="survivor@facility.net"
          placeholderTextColor={COLORS.textPlaceholder}
          keyboardType="email-address"
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete="email"
          textContentType="emailAddress"
          returnKeyType="next"
          blurOnSubmit={false}
          editable={!isSubmitting}
          onFocus={() => onFocusField(fieldKey)}
          onBlur={() => onBlurField(fieldKey)}
          onSubmitEditing={onSubmitEditing}
          accessibilityLabel={label}
          testID={testID}
          style={[styles.input, isCompact && styles.inputCompact]}
        />
      </View>
    </View>
  );
});

const AuthPasswordField = React.forwardRef(function AuthPasswordField(
  {
    fieldKey,
    label,
    value,
    onChangeText,
    showValue,
    onToggleShow,
    isCompact,
    isFocused,
    isSubmitting,
    containerRef,
    onFocusField,
    onBlurField,
    onSubmitEditing,
    autoComplete,
    placeholder,
    returnKeyType,
    inputTestID,
    toggleTestID,
    toggleAccessibilityLabel,
    containerStyle,
  },
  inputRef
) {
  return (
    <View ref={containerRef} style={[styles.field, containerStyle]}>
      <Text style={styles.label}>{label}</Text>
      <View
        style={[
          styles.inputWrapper,
          isCompact && styles.inputWrapperCompact,
          isFocused && styles.inputWrapperFocused,
          isSubmitting && styles.inputWrapperDisabled,
        ]}
      >
        <TextInput
          ref={inputRef}
          value={value}
          onChangeText={onChangeText}
          placeholder={placeholder}
          placeholderTextColor={COLORS.textPlaceholder}
          secureTextEntry={!showValue}
          autoCapitalize="none"
          autoCorrect={false}
          spellCheck={false}
          autoComplete={autoComplete}
          textContentType="password"
          returnKeyType={returnKeyType}
          blurOnSubmit={returnKeyType === 'done'}
          editable={!isSubmitting}
          onFocus={() => onFocusField(fieldKey)}
          onBlur={() => onBlurField(fieldKey)}
          onSubmitEditing={onSubmitEditing}
          accessibilityLabel={label}
          testID={inputTestID}
          style={[styles.input, isCompact && styles.inputCompact]}
        />
        <Pressable
          onPress={onToggleShow}
          disabled={isSubmitting}
          hitSlop={6}
          accessibilityRole="button"
          accessibilityLabel={toggleAccessibilityLabel}
          accessibilityState={{
            disabled: isSubmitting,
            checked: showValue,
          }}
          style={styles.visibilityToggle}
          testID={toggleTestID}
        >
          <Text style={styles.visibilityToggleText}>
            {showValue ? 'HIDE' : 'SHOW'}
          </Text>
        </Pressable>
      </View>
    </View>
  );
});

/**
 * Active authentication modal session content, mounted only while AuthModal
 * is open and auth initialization has settled.
 */
function AuthModalSession({
  onClose,
  initialMode = 'sign_in',
  isLaunchGate = false,
  onAuthSuccess,
  emailInput,
  setEmailInput,
}) {
  const insets = useSafeAreaInsets();
  const { windowWidth, stableWidth, stableHeight, isKeyboardVisible } =
    useKeyboardMetrics();

  const {
    userId,
    email: userEmail,
    isGuest,
    isLocalGuest,
    isEmailUser,
    hasActiveSession,
    isLoading,
    isConfigured,
    authError,
    authErrorCode,
    isSubmitting,
    clearError,
    continueAsGuest,
    continueAsLocalGuest,
    signIn,
    createAccount,
    convertGuestToAccount,
    signOut,
  } = useAuth();

  const resolvedOpen = true;

  const [mode, setMode] = useState(() =>
    resolveInitialMode({ hasActiveSession, isGuest, isLocalGuest, initialMode })
  );
  const [openedFromProfile, setOpenedFromProfile] = useState(false);

  const [passwordInput, setPasswordInput] = useState('');
  const [confirmPasswordInput, setConfirmPasswordInput] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [focusedField, setFocusedField] = useState(null);
  const [localError, setLocalError] = useState(null);
  const [actionSuccess, setActionSuccess] = useState(null);

  const isMountedRef = useRef(true);
  const closeTimerRef = useRef(null);
  const focusScrollTimerRef = useRef(null);
  const authSuccessFiredRef = useRef(false);
  const sessionTokenRef = useRef(0);
  const isSubmittingLocalRef = useRef(false);

  const modalScrollRef = useRef(null);
  const contentRootRef = useRef(null);
  const fieldContainerRefs = useRef({});
  const emailInputRef = useRef(null);
  const passwordInputRef = useRef(null);
  const confirmPasswordInputRef = useRef(null);
  const convertEmailInputRef = useRef(null);
  const convertPasswordInputRef = useRef(null);
  const convertConfirmPasswordInputRef = useRef(null);

  const clearPendingCloseTimer = useCallback(() => {
    if (closeTimerRef.current !== null) {
      clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  }, []);

  const clearFocusScrollTimer = useCallback(() => {
    if (focusScrollTimerRef.current !== null) {
      clearTimeout(focusScrollTimerRef.current);
      focusScrollTimerRef.current = null;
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
      clearFocusScrollTimer();
    };
  }, [clearPendingCloseTimer, clearFocusScrollTimer]);

  const setFieldContainerRef = useCallback(
    (fieldKey) => (node) => {
      if (node) {
        fieldContainerRefs.current[fieldKey] = node;
      } else {
        delete fieldContainerRefs.current[fieldKey];
      }
    },
    []
  );

  const scrollFieldIntoView = useCallback((fieldKey, delayMs = 60) => {
    clearFocusScrollTimer();
    focusScrollTimerRef.current = setTimeout(() => {
      focusScrollTimerRef.current = null;
      const fieldNode = fieldContainerRefs.current[fieldKey];
      const rootNode = contentRootRef.current;
      const scrollNode = modalScrollRef.current;
      if (!fieldNode || !rootNode || !scrollNode) {
        return;
      }
      try {
        fieldNode.measureLayout(
          rootNode,
          (_x, y) => {
            modalScrollRef.current?.scrollTo({
              y: Math.max(0, y - SPACING[2]),
              animated: true,
            });
          },
          () => {}
        );
      } catch {
        // Safe no-op if layout was unmounted mid-focus
      }
    }, delayMs);
  }, [clearFocusScrollTimer]);

  const handleFieldFocus = useCallback(
    (fieldKey) => {
      setFocusedField(fieldKey);
      scrollFieldIntoView(fieldKey, 80);
    },
    [scrollFieldIntoView]
  );

  const handleFieldBlur = useCallback((fieldKey) => {
    setFocusedField((prev) => (prev === fieldKey ? null : prev));
  }, []);

  useEffect(() => {
    if (resolvedOpen && isKeyboardVisible && focusedField) {
      scrollFieldIntoView(focusedField, 60);
    }
  }, [resolvedOpen, isKeyboardVisible, focusedField, scrollFieldIntoView]);

  const handleClose = useCallback(() => {
    if (isSubmitting || isSubmittingLocalRef.current) {
      return;
    }
    Keyboard.dismiss();
    sessionTokenRef.current += 1;
    authSuccessFiredRef.current = false;
    clearPendingCloseTimer();
    clearFocusScrollTimer();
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
    clearFocusScrollTimer,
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
      clearFocusScrollTimer();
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
      clearFocusScrollTimer,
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
      Keyboard.dismiss();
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

  const handleContinueOfflineLocalGuest = useCallback(async () => {
    if (isSubmitting || isSubmittingLocalRef.current || isLoading) {
      return;
    }
    Keyboard.dismiss();
    const capturedToken = sessionTokenRef.current;
    setLocalError(null);
    setActionSuccess(null);

    isSubmittingLocalRef.current = true;
    try {
      const localGuestUser = await continueAsLocalGuest();
      if (!isMountedRef.current || capturedToken !== sessionTokenRef.current) {
        return;
      }
      clearPasswordFields();
      if (isLaunchGate && typeof onAuthSuccess === 'function') {
        triggerLaunchSuccess(capturedToken, {
          method: 'local_guest',
          user: localGuestUser,
          isLocalGuest: true,
        });
        return;
      }
      setActionSuccess('Local guest session started (offline mode).');
      scheduleClose(450);
    } catch {
      // Error is safely mapped and stored in AuthContext
    } finally {
      isSubmittingLocalRef.current = false;
    }
  }, [
    isSubmitting,
    isLoading,
    continueAsLocalGuest,
    clearPasswordFields,
    isLaunchGate,
    onAuthSuccess,
    triggerLaunchSuccess,
    scheduleClose,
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
  }, [
    isSubmitting,
    isLoading,
    signOut,
    setEmailInput,
    clearPasswordFields,
    clearError,
    onClose,
  ]);

  const handleCancelSubflow = useCallback(() => {
    Keyboard.dismiss();
    if (openedFromProfile && hasActiveSession) {
      handleSwitchMode('profile', { fromProfile: false });
      return;
    }
    handleClose();
  }, [openedFromProfile, hasActiveSession, handleSwitchMode, handleClose]);

  const activeError = localError || authError;
  const canOfferOfflineLocalGuest = Boolean(
    isConfigured &&
      !hasActiveSession &&
      isNetworkAuthError(authErrorCode) &&
      typeof continueAsLocalGuest === 'function'
  );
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
      (!hasActiveSession ||
        isGuestSwitchingToExisting ||
        isLocalGuest ||
        Boolean(actionSuccess))
  );

  const availableWidth = Math.max(
    280,
    windowWidth - insets.left - insets.right - SPACING[6]
  );
  const isLandscapeLayout =
    stableWidth > stableHeight && availableWidth >= 540;
  const useSideBySidePasswords = isLandscapeLayout && availableWidth >= 600;
  const isCompactModal =
    isLandscapeLayout || stableHeight < 460 || isKeyboardVisible;

  const dialogMaxWidth =
    isLoading || mode === 'confirm_sign_out'
      ? isLandscapeLayout
        ? Math.min(520, availableWidth)
        : Math.min(432, availableWidth)
      : isLandscapeLayout
        ? Math.min(680, availableWidth)
        : Math.min(432, availableWidth);

  const renderFormFeedback = () => (
    <>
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
    </>
  );

  const renderContextNotice = () => {
    if (!isConfigured) {
      return (
        <View style={styles.warningBox} testID="auth-offline-notice">
          <Text style={styles.warningTitle}>
            Cloud Authentication Unavailable (Offline Mode)
          </Text>
          <Text style={styles.warningText}>
            Remote account sign-in and creation are not configured in this
            build. You can continue immediately in a local guest session.
          </Text>
        </View>
      );
    }
    if (isLaunchGate) {
      return (
        <View style={styles.infoBox} testID="auth-launch-gate-banner">
          <Text style={styles.infoTitle}>Authentication Choice</Text>
          <Text style={styles.infoText}>
            Sign in or create an account to enable cloud saves, or continue as a
            guest to enter THE ABYSS immediately.
          </Text>
        </View>
      );
    }
    if (isGuestSwitchingToExisting) {
      return (
        <View style={styles.warningBox} testID="auth-guest-switch-notice">
          <Text style={styles.warningTitle}>
            Switching to an Existing Account
          </Text>
          <Text style={styles.warningText}>
            Signing into an existing account switches your active session away
            from your current guest session.
          </Text>
        </View>
      );
    }
    if (isLandscapeLayout) {
      return (
        <View style={styles.infoBox}>
          <Text style={styles.infoTitle}>Cloud Saves & Sync</Text>
          <Text style={styles.infoText}>
            Sign in or register to sync cloud save slots and preferences, or
            continue directly as a guest.
          </Text>
        </View>
      );
    }
    return null;
  };

  const renderGuestAndCancelActions = () => (
    <View style={styles.actionsStack}>
      {!isGuestSwitchingToExisting && !isLocalGuest ? (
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

          {canOfferOfflineLocalGuest ? (
            <Button
              variant="secondary"
              size="sm"
              fullWidth
              onPress={handleContinueOfflineLocalGuest}
              disabled={isSubmitting}
              testID="auth-offline-local-guest-btn"
            >
              Continue Offline (Local Guest)
            </Button>
          ) : null}
        </>
      ) : null}

      <Button
        variant="ghost"
        size="sm"
        fullWidth
        onPress={
          isGuestSwitchingToExisting || isLocalGuest
            ? handleCancelSubflow
            : handleClose
        }
        disabled={isSubmitting}
        testID="auth-cancel-btn"
      >
        {isLaunchGate ? 'Cancel' : 'Cancel / Back'}
      </Button>
    </View>
  );

  return (
    <Modal
      visible={resolvedOpen}
      onClose={handleClose}
      title={title}
      subtitle={subtitle}
      maxWidth={dialogMaxWidth}
      scrollViewRef={modalScrollRef}
      showCloseButton={!isSubmitting}
      closeOnBackdrop={!isSubmitting}
      closeOnBack={!isSubmitting}
      accessibilityLabel={title}
      testID="auth-modal"
    >
      <View
        ref={contentRootRef}
        style={styles.container}
        testID="auth-modal-content"
      >

        {/* Account Status / Profile View */}
        {!isLoading && hasActiveSession && mode === 'profile' ? (
          <View
            style={
              isLandscapeLayout ? styles.landscapeColumns : styles.stack
            }
            testID="auth-profile-view"
          >
            <View
              style={
                isLandscapeLayout ? styles.profileLeftCol : styles.stack
              }
            >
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
                          backgroundColor: isGuest
                            ? COLORS.player
                            : COLORS.exit,
                        },
                      ]}
                    />
                    <Text
                      style={[
                        styles.badgeText,
                        isGuest
                          ? styles.badgeGuestText
                          : styles.badgeEmailText,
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
                      ellipsizeMode="middle"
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
                    style={
                      isLocalGuest ? styles.warningTitle : styles.infoTitle
                    }
                  >
                    {isLocalGuest
                      ? 'Local Guest Session Active'
                      : 'Guest Session Active'}
                  </Text>
                  <Text
                    style={
                      isLocalGuest ? styles.warningText : styles.infoText
                    }
                  >
                    {isLocalGuest
                      ? isConfigured
                        ? 'You are playing in an offline local guest session without a Firebase identity. Progress is not synced to the cloud, and this local session cannot be remotely upgraded. Sign in or create an account to use cloud saves.'
                        : 'You are playing in an in-memory local guest session. Cloud authentication is not configured in this build, so progress is not synced remotely.'
                      : 'You are signed in as an anonymous guest. Upgrade this guest account with an email and password to keep your saves permanently.'}
                  </Text>
                </View>
              ) : null}

              {actionSuccess ? (
                <View style={styles.successBox} accessibilityRole="alert">
                  <Text style={styles.successText}>{actionSuccess}</Text>
                </View>
              ) : null}
            </View>

            <View
              style={[
                styles.actionsStack,
                isLandscapeLayout && styles.profileRightCol,
              ]}
            >
              {isGuest && !isLocalGuest ? (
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
              ) : isLocalGuest && isConfigured ? (
                <>
                  <Button
                    variant="primary"
                    size="md"
                    fullWidth
                    onPress={() =>
                      handleSwitchMode('create_account', { fromProfile: true })
                    }
                    disabled={isSubmitting}
                    testID="auth-local-create-btn"
                  >
                    Create Account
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

            <View
              style={
                isLandscapeLayout
                  ? styles.confirmRowActions
                  : styles.actionsStack
              }
            >
              <Button
                variant="secondary"
                size={isLandscapeLayout ? 'sm' : 'md'}
                fullWidth={!isLandscapeLayout}
                onPress={handleCancelSubflow}
                disabled={isSubmitting}
                style={isLandscapeLayout ? styles.confirmRowBtn : undefined}
                testID="auth-signout-cancel-btn"
              >
                Cancel
              </Button>

              {isGuest && !isLocalGuest ? (
                <Button
                  variant="primary"
                  size={isLandscapeLayout ? 'sm' : 'md'}
                  fullWidth={!isLandscapeLayout}
                  onPress={() =>
                    handleSwitchMode('convert_guest', {
                      fromProfile: openedFromProfile,
                    })
                  }
                  disabled={isSubmitting}
                  style={isLandscapeLayout ? styles.confirmRowBtn : undefined}
                  testID="auth-signout-upgrade-btn"
                >
                  {isLandscapeLayout
                    ? 'Upgrade Guest'
                    : 'Upgrade Guest Account Instead'}
                </Button>
              ) : null}

              <Button
                variant="danger"
                size={isLandscapeLayout ? 'sm' : 'md'}
                fullWidth={!isLandscapeLayout}
                onPress={handleConfirmSignOut}
                disabled={isSubmitting}
                style={isLandscapeLayout ? styles.confirmRowBtn : undefined}
                testID="auth-signout-confirm-btn"
              >
                {isSubmitting ? 'Signing Out...' : 'Confirm Sign Out'}
              </Button>
            </View>
          </View>
        ) : null}

        {/* Sign In & Create Account Forms */}
        {showSignInOrCreateForm ? (
          <View style={styles.stack}>
            {!isGuestSwitchingToExisting ? (
              <View
                style={[styles.tabs, isCompactModal && styles.tabsCompact]}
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
                    isCompactModal && styles.tabCompact,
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
                    isCompactModal && styles.tabCompact,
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
            ) : null}

            {isLandscapeLayout ? (
              <View style={styles.landscapeColumns}>
                <View style={styles.authLeftCol}>
                  {renderContextNotice()}
                  {renderGuestAndCancelActions()}
                </View>

                <View style={styles.authRightCol}>
                  {renderFormFeedback()}

                  <AuthEmailField
                    ref={emailInputRef}
                    fieldKey="email"
                    label="Email Address"
                    value={emailInput}
                    onChangeText={handleFieldChange(setEmailInput)}
                    isCompact={isCompactModal}
                    isFocused={focusedField === 'email'}
                    isSubmitting={isSubmitting}
                    containerRef={setFieldContainerRef('email')}
                    onFocusField={handleFieldFocus}
                    onBlurField={handleFieldBlur}
                    onSubmitEditing={() => passwordInputRef.current?.focus()}
                    testID="auth-email-input"
                  />

                  <View
                    style={
                      mode === 'create_account' && useSideBySidePasswords
                        ? styles.passwordRow
                        : styles.stackCompact
                    }
                  >
                    <AuthPasswordField
                      ref={passwordInputRef}
                      fieldKey="password"
                      label="Password"
                      value={passwordInput}
                      onChangeText={handleFieldChange(setPasswordInput)}
                      showValue={showPassword}
                      onToggleShow={() => setShowPassword((prev) => !prev)}
                      isCompact={isCompactModal}
                      isFocused={focusedField === 'password'}
                      isSubmitting={isSubmitting}
                      containerRef={setFieldContainerRef('password')}
                      onFocusField={handleFieldFocus}
                      onBlurField={handleFieldBlur}
                      onSubmitEditing={() => {
                        if (mode === 'create_account') {
                          confirmPasswordInputRef.current?.focus();
                        } else {
                          handleSignInSubmit();
                        }
                      }}
                      autoComplete={
                        mode === 'sign_in' ? 'current-password' : 'new-password'
                      }
                      placeholder="Min 6 chars"
                      returnKeyType={mode === 'sign_in' ? 'done' : 'next'}
                      inputTestID="auth-password-input"
                      toggleTestID="auth-password-toggle"
                      toggleAccessibilityLabel={
                        showPassword ? 'Hide password' : 'Show password'
                      }
                      containerStyle={
                        mode === 'create_account' && useSideBySidePasswords
                          ? styles.passwordRowItem
                          : undefined
                      }
                    />

                    {mode === 'create_account' ? (
                      <AuthPasswordField
                        ref={confirmPasswordInputRef}
                        fieldKey="confirm"
                        label="Confirm Password"
                        value={confirmPasswordInput}
                        onChangeText={handleFieldChange(
                          setConfirmPasswordInput
                        )}
                        showValue={showConfirmPassword}
                        onToggleShow={() =>
                          setShowConfirmPassword((prev) => !prev)
                        }
                        isCompact={isCompactModal}
                        isFocused={focusedField === 'confirm'}
                        isSubmitting={isSubmitting}
                        containerRef={setFieldContainerRef('confirm')}
                        onFocusField={handleFieldFocus}
                        onBlurField={handleFieldBlur}
                        onSubmitEditing={handleCreateAccountSubmit}
                        autoComplete="new-password"
                        placeholder="Repeat"
                        returnKeyType="done"
                        inputTestID="auth-confirm-password-input"
                        toggleTestID="auth-confirm-password-toggle"
                        toggleAccessibilityLabel={
                          showConfirmPassword
                            ? 'Hide confirm password'
                            : 'Show confirm password'
                        }
                        containerStyle={
                          useSideBySidePasswords
                            ? styles.passwordRowItem
                            : undefined
                        }
                      />
                    ) : null}
                  </View>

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

                    {isGuestSwitchingToExisting && !isLocalGuest ? (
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
                </View>
              </View>
            ) : (
              <View style={styles.stack}>
                {renderContextNotice()}
                {renderFormFeedback()}

                <AuthEmailField
                  ref={emailInputRef}
                  fieldKey="email"
                  label="Email Address"
                  value={emailInput}
                  onChangeText={handleFieldChange(setEmailInput)}
                  isCompact={isCompactModal}
                  isFocused={focusedField === 'email'}
                  isSubmitting={isSubmitting}
                  containerRef={setFieldContainerRef('email')}
                  onFocusField={handleFieldFocus}
                  onBlurField={handleFieldBlur}
                  onSubmitEditing={() => passwordInputRef.current?.focus()}
                  testID="auth-email-input"
                />

                <AuthPasswordField
                  ref={passwordInputRef}
                  fieldKey="password"
                  label="Password"
                  value={passwordInput}
                  onChangeText={handleFieldChange(setPasswordInput)}
                  showValue={showPassword}
                  onToggleShow={() => setShowPassword((prev) => !prev)}
                  isCompact={isCompactModal}
                  isFocused={focusedField === 'password'}
                  isSubmitting={isSubmitting}
                  containerRef={setFieldContainerRef('password')}
                  onFocusField={handleFieldFocus}
                  onBlurField={handleFieldBlur}
                  onSubmitEditing={() => {
                    if (mode === 'create_account') {
                      confirmPasswordInputRef.current?.focus();
                    } else {
                      handleSignInSubmit();
                    }
                  }}
                  autoComplete={
                    mode === 'sign_in' ? 'current-password' : 'new-password'
                  }
                  placeholder="Min 6 characters"
                  returnKeyType={mode === 'sign_in' ? 'done' : 'next'}
                  inputTestID="auth-password-input"
                  toggleTestID="auth-password-toggle"
                  toggleAccessibilityLabel={
                    showPassword ? 'Hide password' : 'Show password'
                  }
                />

                {mode === 'create_account' ? (
                  <AuthPasswordField
                    ref={confirmPasswordInputRef}
                    fieldKey="confirm"
                    label="Confirm Password"
                    value={confirmPasswordInput}
                    onChangeText={handleFieldChange(setConfirmPasswordInput)}
                    showValue={showConfirmPassword}
                    onToggleShow={() =>
                      setShowConfirmPassword((prev) => !prev)
                    }
                    isCompact={isCompactModal}
                    isFocused={focusedField === 'confirm'}
                    isSubmitting={isSubmitting}
                    containerRef={setFieldContainerRef('confirm')}
                    onFocusField={handleFieldFocus}
                    onBlurField={handleFieldBlur}
                    onSubmitEditing={handleCreateAccountSubmit}
                    autoComplete="new-password"
                    placeholder="Repeat password"
                    returnKeyType="done"
                    inputTestID="auth-confirm-password-input"
                    toggleTestID="auth-confirm-password-toggle"
                    toggleAccessibilityLabel={
                      showConfirmPassword
                        ? 'Hide confirm password'
                        : 'Show confirm password'
                    }
                  />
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

                  {isGuestSwitchingToExisting && !isLocalGuest ? (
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

                {renderGuestAndCancelActions()}
              </View>
            )}
          </View>
        ) : null}

        {/* Guest-to-Account Upgrade Flow */}
        {!isLoading &&
        hasActiveSession &&
        ((isGuest && !isLocalGuest) || Boolean(actionSuccess)) &&
        mode === 'convert_guest' ? (
          <View
            style={isLandscapeLayout ? styles.landscapeColumns : styles.stack}
            testID="auth-convert-view"
          >
            <View style={isLandscapeLayout ? styles.authLeftCol : styles.stack}>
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

              {isLandscapeLayout ? (
                <View style={styles.actionsStack}>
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
                    Sign In to Existing Account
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
              ) : null}
            </View>

            <View
              style={isLandscapeLayout ? styles.authRightCol : styles.stack}
            >
              {renderFormFeedback()}

              <AuthEmailField
                ref={convertEmailInputRef}
                fieldKey="convert-email"
                label="Account Email"
                value={emailInput}
                onChangeText={handleFieldChange(setEmailInput)}
                isCompact={isCompactModal}
                isFocused={focusedField === 'convert-email'}
                isSubmitting={isSubmitting}
                containerRef={setFieldContainerRef('convert-email')}
                onFocusField={handleFieldFocus}
                onBlurField={handleFieldBlur}
                onSubmitEditing={() =>
                  convertPasswordInputRef.current?.focus()
                }
                testID="convert-email-input"
              />

              <View
                style={
                  useSideBySidePasswords
                    ? styles.passwordRow
                    : styles.stackCompact
                }
              >
                <AuthPasswordField
                  ref={convertPasswordInputRef}
                  fieldKey="convert-password"
                  label="Set Password"
                  value={passwordInput}
                  onChangeText={handleFieldChange(setPasswordInput)}
                  showValue={showPassword}
                  onToggleShow={() => setShowPassword((prev) => !prev)}
                  isCompact={isCompactModal}
                  isFocused={focusedField === 'convert-password'}
                  isSubmitting={isSubmitting}
                  containerRef={setFieldContainerRef('convert-password')}
                  onFocusField={handleFieldFocus}
                  onBlurField={handleFieldBlur}
                  onSubmitEditing={() =>
                    convertConfirmPasswordInputRef.current?.focus()
                  }
                  autoComplete="new-password"
                  placeholder="Min 6 chars"
                  returnKeyType="next"
                  inputTestID="convert-password-input"
                  toggleTestID="convert-password-toggle"
                  toggleAccessibilityLabel={
                    showPassword ? 'Hide password' : 'Show password'
                  }
                  containerStyle={
                    useSideBySidePasswords ? styles.passwordRowItem : undefined
                  }
                />

                <AuthPasswordField
                  ref={convertConfirmPasswordInputRef}
                  fieldKey="convert-confirm"
                  label="Confirm Password"
                  value={confirmPasswordInput}
                  onChangeText={handleFieldChange(setConfirmPasswordInput)}
                  showValue={showConfirmPassword}
                  onToggleShow={() => setShowConfirmPassword((prev) => !prev)}
                  isCompact={isCompactModal}
                  isFocused={focusedField === 'convert-confirm'}
                  isSubmitting={isSubmitting}
                  containerRef={setFieldContainerRef('convert-confirm')}
                  onFocusField={handleFieldFocus}
                  onBlurField={handleFieldBlur}
                  onSubmitEditing={handleConvertGuestSubmit}
                  autoComplete="new-password"
                  placeholder="Repeat"
                  returnKeyType="done"
                  inputTestID="convert-confirm-password-input"
                  toggleTestID="convert-confirm-password-toggle"
                  toggleAccessibilityLabel={
                    showConfirmPassword
                      ? 'Hide confirm password'
                      : 'Show confirm password'
                  }
                  containerStyle={
                    useSideBySidePasswords ? styles.passwordRowItem : undefined
                  }
                />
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
                {!isLandscapeLayout ? (
                  <>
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
                  </>
                ) : null}
              </View>
            </View>
          </View>
        ) : null}
      </View>
    </Modal>
  );
}

/**
 * Native Player Authentication & Start-Game Launch Gate Modal for THE ABYSS.
 *
 * Uses a responsive two-column landscape layout on phones/tablets and a
 * single-column layout on narrow/portrait screens while preserving every
 * original authentication flow, validation rule, error mapping, and guest
 * preservation semantics.
 */
function AuthModal({
  visible = false,
  isOpen,
  onClose,
  initialMode = 'sign_in',
  isLaunchGate = false,
  onAuthSuccess,
}) {
  const { isLoading, isConfigured, clearError } = useAuth();
  const insets = useSafeAreaInsets();
  const { windowWidth, stableWidth, stableHeight } = useKeyboardMetrics();
  const [emailInput, setEmailInput] = useState('');

  const resolvedOpen = isOpen !== undefined ? Boolean(isOpen) : Boolean(visible);

  useEffect(() => {
    if (resolvedOpen) {
      clearError();
    }
  }, [resolvedOpen, clearError]);

  const handleCloseLoading = useCallback(() => {
    Keyboard.dismiss();
    clearError();
    if (typeof onClose === 'function') {
      onClose();
    }
  }, [clearError, onClose]);

  if (!resolvedOpen) {
    return null;
  }

  if (isLoading) {
    const availableWidth = Math.max(
      280,
      windowWidth - insets.left - insets.right - SPACING[6]
    );
    const isLandscapeLayout =
      stableWidth > stableHeight && availableWidth >= 540;
    const loadingMaxWidth = isLandscapeLayout
      ? Math.min(520, availableWidth)
      : Math.min(432, availableWidth);
    const { title, subtitle } = getModalMetadata({
      isLoading: true,
      isLaunchGate,
      mode: initialMode,
      isGuest: false,
      isLocalGuest: !isConfigured,
      isGuestSwitchingToExisting: false,
    });

    return (
      <Modal
        visible
        onClose={handleCloseLoading}
        title={title}
        subtitle={subtitle}
        maxWidth={loadingMaxWidth}
        showCloseButton
        closeOnBackdrop
        closeOnBack
        accessibilityLabel={title}
        testID="auth-modal"
      >
        <View style={styles.container} testID="auth-modal-content">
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
              onPress={handleCloseLoading}
              testID="auth-loading-close-btn"
            >
              Cancel
            </Button>
          </View>
        </View>
      </Modal>
    );
  }

  return (
    <AuthModalSession
      key={`${initialMode}-${isLaunchGate ? 'gate' : 'std'}`}
      onClose={onClose}
      initialMode={initialMode}
      isLaunchGate={isLaunchGate}
      onAuthSuccess={onAuthSuccess}
      emailInput={emailInput}
      setEmailInput={setEmailInput}
    />
  );
}

const styles = StyleSheet.create({
  container: {
    width: '100%',
  },
  stack: {
    gap: SPACING[3],
  },
  stackCompact: {
    gap: SPACING[2],
  },
  landscapeColumns: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: SPACING[4],
  },
  authLeftCol: {
    flex: 0.86,
    minWidth: 0,
    gap: SPACING[3],
  },
  authRightCol: {
    flex: 1.14,
    minWidth: 0,
    gap: SPACING[2],
  },
  profileLeftCol: {
    flex: 1.08,
    minWidth: 0,
    gap: SPACING[3],
  },
  profileRightCol: {
    flex: 0.92,
    minWidth: 0,
    marginTop: 0,
  },
  passwordRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: SPACING[2],
  },
  passwordRowItem: {
    flex: 1,
    minWidth: 0,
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
  tabsCompact: {
    padding: 3,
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
  tabCompact: {
    minHeight: 34,
    paddingVertical: 6,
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
    gap: 5,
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
  inputWrapperCompact: {
    minHeight: 40,
    paddingLeft: SPACING[2] + 2,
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
    paddingVertical: 9,
    paddingRight: SPACING[1],
    fontFamily: FONT_FAMILIES.body.regular,
    fontSize: 14,
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  inputCompact: {
    minHeight: 38,
    paddingVertical: 7,
  },
  visibilityToggle: {
    minWidth: 40,
    minHeight: 34,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: SPACING[1] + 2,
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
  confirmRowActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'flex-end',
    alignItems: 'center',
    gap: SPACING[2],
    marginTop: 2,
  },
  confirmRowBtn: {
    flexGrow: 1,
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
    fontSize: 12.5,
    lineHeight: 17,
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
    fontSize: 12.5,
    lineHeight: 17,
    color: COLORS.warningText,
    includeFontPadding: false,
  },
  errorBox: {
    paddingVertical: 8,
    paddingHorizontal: SPACING[3],
    borderRadius: RADII.sm,
    backgroundColor: COLORS.errorBg,
    borderWidth: 1,
    borderColor: COLORS.errorBorder,
  },
  errorText: {
    fontFamily: FONT_FAMILIES.body.regular,
    fontSize: 12.5,
    lineHeight: 17,
    color: COLORS.errorText,
    includeFontPadding: false,
  },
  successBox: {
    paddingVertical: 8,
    paddingHorizontal: SPACING[3],
    borderRadius: RADII.sm,
    backgroundColor: COLORS.successBg,
    borderWidth: 1,
    borderColor: COLORS.successBorder,
  },
  successText: {
    fontFamily: FONT_FAMILIES.body.medium,
    fontWeight: FONT_WEIGHTS.medium,
    fontSize: 12.5,
    lineHeight: 17,
    color: COLORS.successText,
    textAlign: 'center',
    includeFontPadding: false,
  },
  profileCard: {
    gap: 9,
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
