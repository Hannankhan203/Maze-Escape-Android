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
import { authenticateDeveloperCode } from '../../game/sandbox/sandboxAccess';
import {
  COLORS,
  FONT_FAMILIES,
  FONT_WEIGHTS,
  RADII,
  SPACING,
  TIMING,
  TYPOGRAPHY,
} from '../../theme/tokens';

/**
 * Native Developer Authorization modal recreated from the web start screen's
 * hidden developer access flow.
 */
function DeveloperAccessModal({ visible, onClose, onAuthorized }) {
  const [codeInput, setCodeInput] = useState('');
  const [showCode, setShowCode] = useState(false);
  const [isInputFocused, setIsInputFocused] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [successMessage, setSuccessMessage] = useState('');
  const [isAuthorizing, setIsAuthorizing] = useState(false);

  const isMountedRef = useRef(true);
  const isAuthorizingRef = useRef(false);
  const unlockTimerRef = useRef(null);
  const inputRef = useRef(null);

  const clearUnlockTimer = useCallback(() => {
    if (unlockTimerRef.current !== null) {
      clearTimeout(unlockTimerRef.current);
      unlockTimerRef.current = null;
    }
  }, []);

  const resetModalState = useCallback(() => {
    clearUnlockTimer();
    isAuthorizingRef.current = false;
    setCodeInput('');
    setShowCode(false);
    setIsInputFocused(false);
    setErrorMessage('');
    setSuccessMessage('');
    setIsAuthorizing(false);
  }, [clearUnlockTimer]);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      clearUnlockTimer();
    };
  }, [clearUnlockTimer]);

  useEffect(() => {
    if (!visible) {
      resetModalState();
    }
  }, [visible, resetModalState]);

  const handleCancel = useCallback(() => {
    if (isAuthorizingRef.current) {
      return;
    }
    Keyboard.dismiss();
    resetModalState();
    if (typeof onClose === 'function') {
      onClose();
    }
  }, [onClose, resetModalState]);

  const handleToggleVisibility = useCallback(() => {
    if (isAuthorizingRef.current) {
      return;
    }
    setShowCode((prev) => !prev);
  }, []);

  const handleChangeCode = useCallback((nextValue) => {
    if (isAuthorizingRef.current) {
      return;
    }
    setCodeInput(nextValue);
    setErrorMessage((prev) => (prev ? '' : prev));
  }, []);

  const handleSubmit = useCallback(() => {
    if (isAuthorizingRef.current) {
      return;
    }

    if (!codeInput.trim()) {
      setErrorMessage('Please enter the developer access code.');
      setSuccessMessage('');
      return;
    }

    const granted = authenticateDeveloperCode(codeInput);
    if (!granted) {
      setCodeInput('');
      setShowCode(false);
      setErrorMessage('Invalid access code. Authorization denied.');
      setSuccessMessage('');
      return;
    }

    Keyboard.dismiss();
    isAuthorizingRef.current = true;
    setIsAuthorizing(true);
    setCodeInput('');
    setShowCode(false);
    setErrorMessage('');
    setSuccessMessage('Authorization granted. Developer Sandbox unlocked!');

    clearUnlockTimer();
    unlockTimerRef.current = setTimeout(() => {
      unlockTimerRef.current = null;
      if (!isMountedRef.current) {
        return;
      }
      isAuthorizingRef.current = false;
      setIsAuthorizing(false);
      if (typeof onAuthorized === 'function') {
        onAuthorized();
      }
    }, TIMING.devUnlockDelayMs);
  }, [codeInput, clearUnlockTimer, onAuthorized]);

  const footerContent = (
    <View style={styles.actionsRow}>
      <Button
        variant="secondary"
        size="sm"
        onPress={handleCancel}
        disabled={isAuthorizing}
        testID="dev-auth-cancel-btn"
      >
        Cancel
      </Button>
      <Button
        variant="primary"
        size="sm"
        onPress={handleSubmit}
        disabled={isAuthorizing}
        testID="dev-auth-submit-btn"
      >
        Authorize
      </Button>
    </View>
  );

  return (
    <Modal
      visible={visible}
      onClose={handleCancel}
      title="DEVELOPER ACCESS"
      subtitle="Facility Override Authorization"
      size="sm"
      showCloseButton={!isAuthorizing}
      closeOnBackdrop={!isAuthorizing}
      closeOnBack={!isAuthorizing}
      footer={footerContent}
      accessibilityLabel="Developer Access Authorization"
      testID="dev-access-modal"
    >
      <View style={styles.form}>
        <Text style={styles.copy}>
          Enter the facility security authorization code to unlock the Developer
          Testing Sandbox.
        </Text>

        <View style={styles.field}>
          <Text style={styles.label} nativeID="dev-auth-code-label">
            Security Access Code
          </Text>

          <View
            style={[
              styles.inputWrapper,
              isInputFocused && styles.inputWrapperFocused,
              isAuthorizing && styles.inputWrapperDisabled,
            ]}
          >
            <TextInput
              ref={inputRef}
              value={codeInput}
              onChangeText={handleChangeCode}
              placeholder="Enter access code"
              placeholderTextColor={COLORS.textPlaceholder}
              secureTextEntry={!showCode}
              autoCapitalize="none"
              autoCorrect={false}
              spellCheck={false}
              autoComplete="off"
              textContentType="password"
              returnKeyType="done"
              blurOnSubmit={false}
              editable={!isAuthorizing}
              onFocus={() => setIsInputFocused(true)}
              onBlur={() => setIsInputFocused(false)}
              onSubmitEditing={handleSubmit}
              accessibilityLabel="Security Access Code"
              accessibilityHint="Enter the developer authorization code"
              testID="dev-auth-code-input"
              style={styles.input}
            />

            <Pressable
              onPress={handleToggleVisibility}
              disabled={isAuthorizing}
              hitSlop={6}
              accessibilityRole="button"
              accessibilityLabel={
                showCode ? 'Hide access code' : 'Show access code'
              }
              accessibilityState={{
                disabled: isAuthorizing,
                checked: showCode,
              }}
              style={({ pressed }) => [
                styles.visibilityToggle,
                pressed && !isAuthorizing && styles.visibilityTogglePressed,
              ]}
              testID="dev-auth-toggle-visibility-btn"
            >
              <Text style={styles.visibilityToggleText}>
                {showCode ? 'HIDE' : 'SHOW'}
              </Text>
            </Pressable>
          </View>
        </View>

        {errorMessage ? (
          <View
            style={styles.errorBox}
            accessibilityRole="alert"
            accessibilityLiveRegion="assertive"
            testID="dev-auth-error"
          >
            <Text style={styles.errorText}>{errorMessage}</Text>
          </View>
        ) : null}

        {successMessage ? (
          <View
            style={styles.successBox}
            accessibilityRole="alert"
            accessibilityLiveRegion="polite"
            testID="dev-auth-success"
          >
            <Text style={styles.successText}>{successMessage}</Text>
          </View>
        ) : null}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  form: {
    gap: SPACING[4],
  },
  copy: {
    fontFamily: FONT_FAMILIES.body.regular,
    fontSize: TYPOGRAPHY.sizes.sm,
    lineHeight: Math.round(TYPOGRAPHY.sizes.sm * TYPOGRAPHY.lineHeights.normal),
    color: COLORS.textSecondary,
    includeFontPadding: false,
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
    fontSize: 15,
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
  visibilityTogglePressed: {
    backgroundColor: 'rgba(255, 255, 255, 0.06)',
  },
  visibilityToggleText: {
    fontFamily: FONT_FAMILIES.mono.semiBold,
    fontWeight: FONT_WEIGHTS.semiBold,
    fontSize: TYPOGRAPHY.sizes.xxs,
    letterSpacing: 0.6,
    color: COLORS.textSecondary,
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
  actionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: SPACING[3],
  },
});

export default DeveloperAccessModal;
