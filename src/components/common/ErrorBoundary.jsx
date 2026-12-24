import React from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import {
  COLORS,
  FONT_FAMILIES,
  RADII,
  SHADOWS,
  SPACING,
} from '../../theme/tokens';

export const DEFAULT_MAX_RETRY_ATTEMPTS = 3;
export const ERROR_BURST_WINDOW_MS = 10000;

export const ERROR_BOUNDARY_COPY = Object.freeze({
  eyebrow: 'SYSTEM FAULT',
  title: 'UNEXPECTED ERROR',
  message:
    'THE ABYSS encountered an unexpected error while rendering the interface.',
  hint: 'Tap Retry to reload the interface without losing your session.',
  repeatedWarning:
    'This error occurred again. If retrying does not recover, close and reopen the app.',
  exhaustedMessage:
    'Unable to recover automatically after multiple attempts. Please close and reopen THE ABYSS.',
  retryLabel: 'Retry',
});

const REDACTION_PATTERNS = [
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g, '[redacted-key]'],
  [/AIza[0-9A-Za-z_-]{20,}/g, '[redacted-key]'],
  [/\bBearer\s+[A-Za-z0-9\-._~+/]+=*/gi, 'Bearer [redacted]'],
  [/\b(?:sk-[A-Za-z0-9]{16,}|ghp_[A-Za-z0-9]{20,}|AKIA[0-9A-Z]{16})\b/g, '[redacted-token]'],
  [/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g, '[redacted-email]'],
  [/players\/[^/\s?#]+/g, 'players/[uid]'],
  [/([?&](?:apiKey|key|token|access_token|id_token|refresh_token|secret|password|auth|code)=)[^&\s]*/gi, '$1[redacted]'],
  [/((?:api[_-]?key|secret|password|token|authorization)\s*[:=]\s*['"]?)[^\s,'"}]+/gi, '$1[redacted]'],
];

/**
 * Redacts common credential, token, email, and player UID patterns before
 * emitting development-only diagnostic logs.
 */
export function sanitizeDiagnosticText(value, maxLength = 180) {
  let text = '';
  try {
    text = typeof value === 'string' ? value : String(value ?? '');
  } catch {
    return '[unreadable]';
  }

  let cleaned = text.replace(/\s+/g, ' ').trim();
  for (let i = 0; i < REDACTION_PATTERNS.length; i += 1) {
    const [pattern, replacement] = REDACTION_PATTERNS[i];
    cleaned = cleaned.replace(pattern, replacement);
  }

  if (maxLength > 0 && cleaned.length > maxLength) {
    return `${cleaned.slice(0, maxLength)}...`;
  }
  return cleaned;
}

function formatComponentStackPreview(componentStack, maxLines = 6) {
  if (typeof componentStack !== 'string' || !componentStack.trim()) {
    return '';
  }
  const lines = componentStack
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .slice(0, maxLines)
    .map((line) => sanitizeDiagnosticText(line, 120));
  return lines.join(' | ');
}

function logBoundaryErrorInDev(error, errorInfo) {
  const isDev = typeof __DEV__ !== 'undefined' && Boolean(__DEV__);
  if (!isDev) {
    return;
  }
  if (typeof console === 'undefined' || typeof console.warn !== 'function') {
    return;
  }
  try {
    console.warn('[ErrorBoundary] Caught rendering error', {
      name: sanitizeDiagnosticText(error?.name || 'Error', 64),
      message: sanitizeDiagnosticText(
        error?.message || 'Unexpected rendering error',
        180
      ),
      componentStack: formatComponentStackPreview(errorInfo?.componentStack, 6),
    });
  } catch {
    // Diagnostic logging must never break error recovery.
  }
}

function MinimalSafeFallback({ onRetry, retriesExhausted }) {
  return (
    <View
      style={styles.emergencyRoot}
      accessibilityRole="alert"
      testID="error-boundary-emergency-fallback"
    >
      <Text style={styles.emergencyTitle}>{ERROR_BOUNDARY_COPY.title}</Text>
      <Text style={styles.emergencyMessage}>
        {retriesExhausted
          ? ERROR_BOUNDARY_COPY.exhaustedMessage
          : ERROR_BOUNDARY_COPY.message}
      </Text>
      {!retriesExhausted ? (
        <Pressable
          onPress={onRetry}
          accessibilityRole="button"
          accessibilityLabel={ERROR_BOUNDARY_COPY.retryLabel}
          style={styles.emergencyButton}
          testID="error-boundary-retry-button"
        >
          <Text style={styles.emergencyButtonText}>
            {ERROR_BOUNDARY_COPY.retryLabel}
          </Text>
        </Pressable>
      ) : null}
    </View>
  );
}

/**
 * Default recovery screen matching THE ABYSS visual identity.
 * Intentionally depends only on React Native core primitives and static design
 * tokens (no context hooks or custom Button wrapper) so it remains safe even if
 * upstream contexts or font loading fail.
 */
function DefaultErrorFallback({
  errorCount = 1,
  maxRetryAttempts = DEFAULT_MAX_RETRY_ATTEMPTS,
  onRetry,
}) {
  const retriesExhausted = errorCount >= maxRetryAttempts;
  const isRepeatedError = errorCount >= 2;

  return (
    <View
      style={styles.root}
      accessibilityRole="alert"
      accessibilityLabel={ERROR_BOUNDARY_COPY.title}
      testID="error-boundary-fallback"
    >
      <ScrollView
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        bounces={false}
        overScrollMode="never"
      >
        <View style={styles.card}>
          <View style={styles.accentBar} />

          <Text
            style={styles.eyebrow}
            numberOfLines={1}
            maxFontSizeMultiplier={1.3}
          >
            {ERROR_BOUNDARY_COPY.eyebrow}
          </Text>

          <Text
            style={styles.title}
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.8}
            maxFontSizeMultiplier={1.3}
          >
            {ERROR_BOUNDARY_COPY.title}
          </Text>

          <Text style={styles.message} maxFontSizeMultiplier={1.35}>
            {retriesExhausted
              ? ERROR_BOUNDARY_COPY.exhaustedMessage
              : ERROR_BOUNDARY_COPY.message}
          </Text>

          {!retriesExhausted ? (
            <View
              style={isRepeatedError ? styles.warningBox : styles.hintBox}
            >
              <Text
                style={isRepeatedError ? styles.warningText : styles.hintText}
                maxFontSizeMultiplier={1.35}
              >
                {isRepeatedError
                  ? ERROR_BOUNDARY_COPY.repeatedWarning
                  : ERROR_BOUNDARY_COPY.hint}
              </Text>
            </View>
          ) : null}

          {!retriesExhausted ? (
            <Pressable
              onPress={onRetry}
              accessibilityRole="button"
              accessibilityLabel={ERROR_BOUNDARY_COPY.retryLabel}
              accessibilityHint="Resets the interface and attempts to render the application again."
              style={styles.retryPressable}
              testID="error-boundary-retry-button"
            >
              {({ pressed }) => (
                <View
                  style={[
                    styles.retryLip,
                    pressed && styles.retryLipPressed,
                  ]}
                >
                  <View
                    style={[
                      styles.retrySurface,
                      pressed && styles.retrySurfacePressed,
                    ]}
                  >
                    <View style={styles.retryHighlight} pointerEvents="none" />
                    <Text style={styles.retryText}>
                      {ERROR_BOUNDARY_COPY.retryLabel}
                    </Text>
                  </View>
                </View>
              )}
            </Pressable>
          ) : null}
        </View>
      </ScrollView>
    </View>
  );
}

/**
 * Lightweight, reusable React Error Boundary for catching rendering, lifecycle,
 * and constructor errors in descendant React components.
 *
 * Note: Per React semantics, Error Boundaries do NOT catch errors thrown in
 * event handlers, asynchronous callbacks, timers, or native crashes.
 */
export default class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = {
      hasError: false,
      errorCount: 0,
      resetKey: 0,
    };
    this._lastErrorTimestampMs = 0;
    this._isUnmounted = false;
    this.handleRetry = this.handleRetry.bind(this);
  }

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  componentDidCatch(error, errorInfo) {
    logBoundaryErrorInDev(error, errorInfo);

    const now = Date.now();
    const withinBurstWindow =
      this._lastErrorTimestampMs > 0 &&
      now - this._lastErrorTimestampMs <= ERROR_BURST_WINDOW_MS;
    this._lastErrorTimestampMs = now;

    if (!this._isUnmounted) {
      this.setState((prevState) => ({
        errorCount: withinBurstWindow ? prevState.errorCount + 1 : 1,
      }));
    }

    if (typeof this.props.onError === 'function') {
      try {
        this.props.onError(error, errorInfo);
      } catch {
        // External error observers must never destabilize recovery.
      }
    }
  }

  componentWillUnmount() {
    this._isUnmounted = true;
  }

  handleRetry() {
    const maxRetryAttempts = this._getMaxRetryAttempts();
    if (this._isUnmounted || this.state.errorCount >= maxRetryAttempts) {
      return;
    }

    this.setState((prevState) => ({
      hasError: false,
      resetKey: prevState.resetKey + 1,
    }));

    if (typeof this.props.onReset === 'function') {
      try {
        this.props.onReset();
      } catch {
        // Reset callbacks must never throw out of the recovery button handler.
      }
    }
  }

  _getMaxRetryAttempts() {
    const raw = this.props.maxRetryAttempts;
    if (Number.isInteger(raw) && raw >= 1) {
      return raw;
    }
    return DEFAULT_MAX_RETRY_ATTEMPTS;
  }

  _renderFallback() {
    const maxRetryAttempts = this._getMaxRetryAttempts();
    const errorCount = this.state.errorCount || 1;
    const retriesExhausted = errorCount >= maxRetryAttempts;

    try {
      if (typeof this.props.fallback === 'function') {
        return this.props.fallback({
          onRetry: this.handleRetry,
          errorCount,
          retriesExhausted,
        });
      }
      if (this.props.fallback) {
        return this.props.fallback;
      }
      return (
        <DefaultErrorFallback
          errorCount={errorCount}
          maxRetryAttempts={maxRetryAttempts}
          onRetry={this.handleRetry}
        />
      );
    } catch {
      return (
        <MinimalSafeFallback
          onRetry={this.handleRetry}
          retriesExhausted={retriesExhausted}
        />
      );
    }
  }

  render() {
    if (this.state.hasError) {
      return this._renderFallback();
    }

    if (this.state.resetKey === 0) {
      return this.props.children;
    }

    return (
      <React.Fragment key={`eb-reset-${this.state.resetKey}`}>
        {this.props.children}
      </React.Fragment>
    );
  }
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: COLORS.bgDeep,
  },
  scrollContent: {
    flexGrow: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingVertical: SPACING[6],
    paddingHorizontal: SPACING[5],
  },
  card: {
    width: '100%',
    maxWidth: 460,
    backgroundColor: COLORS.pausePanelBg,
    borderWidth: 1,
    borderColor: COLORS.dangerVignetteBorder,
    borderRadius: RADII.lg,
    paddingVertical: SPACING[6],
    paddingHorizontal: SPACING[6],
    alignItems: 'center',
    overflow: 'hidden',
    ...SHADOWS.elevated,
  },
  accentBar: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 3,
    backgroundColor: COLORS.danger,
  },
  eyebrow: {
    fontFamily: FONT_FAMILIES.mono.bold,
    fontSize: 12,
    letterSpacing: 2.2,
    color: COLORS.dangerLight,
    textTransform: 'uppercase',
    marginBottom: SPACING[2],
    textAlign: 'center',
  },
  title: {
    fontFamily: FONT_FAMILIES.display.bold,
    fontSize: 26,
    letterSpacing: 1.5,
    color: COLORS.textPrimary,
    textAlign: 'center',
    marginBottom: SPACING[3],
  },
  message: {
    fontFamily: FONT_FAMILIES.body.regular,
    fontSize: 14,
    lineHeight: 21,
    color: COLORS.textSecondary,
    textAlign: 'center',
    marginBottom: SPACING[4],
  },
  hintBox: {
    width: '100%',
    backgroundColor: COLORS.bgRecessed,
    borderWidth: 1,
    borderColor: COLORS.borderStone,
    borderRadius: RADII.sm,
    paddingVertical: SPACING[3],
    paddingHorizontal: SPACING[4],
    marginBottom: SPACING[5],
  },
  hintText: {
    fontFamily: FONT_FAMILIES.body.regular,
    fontSize: 12.5,
    lineHeight: 18,
    color: COLORS.textMuted,
    textAlign: 'center',
  },
  warningBox: {
    width: '100%',
    backgroundColor: COLORS.errorBg,
    borderWidth: 1,
    borderColor: COLORS.errorBorder,
    borderRadius: RADII.sm,
    paddingVertical: SPACING[3],
    paddingHorizontal: SPACING[4],
    marginBottom: SPACING[5],
  },
  warningText: {
    fontFamily: FONT_FAMILIES.body.medium,
    fontSize: 12.5,
    lineHeight: 18,
    color: COLORS.errorText,
    textAlign: 'center',
  },
  retryPressable: {
    width: '100%',
    maxWidth: 240,
  },
  retryLip: {
    backgroundColor: COLORS.playerLip,
    borderRadius: RADII.sm,
    paddingBottom: 3,
    ...SHADOWS.slab,
  },
  retryLipPressed: {
    paddingBottom: 1,
    marginTop: 2,
    ...SHADOWS.slabPressed,
  },
  retrySurface: {
    position: 'relative',
    overflow: 'hidden',
    minHeight: 46,
    borderRadius: RADII.sm,
    borderWidth: 1,
    borderColor: COLORS.player,
    backgroundColor: COLORS.player,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: SPACING[3],
    paddingHorizontal: SPACING[5],
  },
  retrySurfacePressed: {
    backgroundColor: COLORS.playerHover,
    borderColor: COLORS.playerHover,
  },
  retryHighlight: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 1,
    backgroundColor: COLORS.bevelAmber,
  },
  retryText: {
    fontFamily: FONT_FAMILIES.body.semiBold,
    fontSize: 15,
    letterSpacing: 0.4,
    color: COLORS.textInverse,
    textAlign: 'center',
    includeFontPadding: false,
  },
  emergencyRoot: {
    flex: 1,
    backgroundColor: '#090D14',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  emergencyTitle: {
    color: '#F1F5F9',
    fontSize: 22,
    marginBottom: 12,
    textAlign: 'center',
  },
  emergencyMessage: {
    color: '#94A3B8',
    fontSize: 14,
    lineHeight: 20,
    marginBottom: 20,
    textAlign: 'center',
    maxWidth: 380,
  },
  emergencyButton: {
    minHeight: 44,
    minWidth: 140,
    borderRadius: 6,
    backgroundColor: '#F59E0B',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 20,
    paddingVertical: 10,
  },
  emergencyButtonText: {
    color: '#090D14',
    fontSize: 15,
  },
});
