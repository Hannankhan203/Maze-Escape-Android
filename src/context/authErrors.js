/**
 * Platform-neutral authentication validation and user-facing error mapping
 * for THE ABYSS (Android).
 *
 * Maps authentication error codes into concise, readable messages without
 * exposing credentials, tokens, or internal provider configuration details.
 */

export const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const AUTH_ERROR_CODES = Object.freeze({
  PROVIDER_NOT_CONFIGURED: 'auth/provider-not-configured',
  SUBMISSION_IN_PROGRESS: 'auth/submission-in-progress',
  INVALID_EMAIL: 'auth/invalid-email',
  WEAK_PASSWORD: 'auth/weak-password',
  INVALID_CREDENTIAL: 'auth/invalid-credential',
  WRONG_PASSWORD: 'auth/wrong-password',
  USER_NOT_FOUND: 'auth/user-not-found',
  USER_DISABLED: 'auth/user-disabled',
  EMAIL_ALREADY_IN_USE: 'auth/email-already-in-use',
  CREDENTIAL_ALREADY_IN_USE: 'auth/credential-already-in-use',
  TOO_MANY_REQUESTS: 'auth/too-many-requests',
  NETWORK_REQUEST_FAILED: 'auth/network-request-failed',
  OPERATION_NOT_ALLOWED: 'auth/operation-not-allowed',
  ADMIN_RESTRICTED_OPERATION: 'auth/admin-restricted-operation',
  REQUIRES_RECENT_LOGIN: 'auth/requires-recent-login',
});

export const FIREBASE_NOT_CONFIGURED_MESSAGE =
  'Cloud authentication is not configured in this build. Continue as a local guest to play offline.';

const ERROR_CODE_MESSAGES = Object.freeze({
  [AUTH_ERROR_CODES.PROVIDER_NOT_CONFIGURED]: FIREBASE_NOT_CONFIGURED_MESSAGE,
  [AUTH_ERROR_CODES.SUBMISSION_IN_PROGRESS]:
    'An authentication request is already in progress.',
  [AUTH_ERROR_CODES.INVALID_EMAIL]: 'Please enter a valid email address.',
  [AUTH_ERROR_CODES.WEAK_PASSWORD]:
    'Password must be at least 6 characters long.',
  [AUTH_ERROR_CODES.INVALID_CREDENTIAL]:
    'Invalid email or password. Please check your credentials and try again.',
  [AUTH_ERROR_CODES.WRONG_PASSWORD]:
    'Invalid email or password. Please check your credentials and try again.',
  [AUTH_ERROR_CODES.USER_NOT_FOUND]:
    'No account matches those credentials. Check your email or create a new account.',
  [AUTH_ERROR_CODES.USER_DISABLED]:
    'This account has been disabled and cannot sign in.',
  [AUTH_ERROR_CODES.EMAIL_ALREADY_IN_USE]:
    'An account with this email address already exists.',
  [AUTH_ERROR_CODES.CREDENTIAL_ALREADY_IN_USE]:
    'This email address is already linked to another account. Your guest session was preserved.',
  [AUTH_ERROR_CODES.TOO_MANY_REQUESTS]:
    'Too many attempts. Please wait a moment and try again.',
  [AUTH_ERROR_CODES.NETWORK_REQUEST_FAILED]:
    'Unable to reach the authentication service. Check your connection or continue as a local guest.',
  [AUTH_ERROR_CODES.OPERATION_NOT_ALLOWED]:
    'This sign-in method is currently disabled in the Firebase Console.',
  [AUTH_ERROR_CODES.ADMIN_RESTRICTED_OPERATION]:
    'Anonymous guest authentication is currently disabled for this project.',
  [AUTH_ERROR_CODES.REQUIRES_RECENT_LOGIN]:
    'This action requires recent authentication. Please sign in again.',
});

const DEFAULT_AUTH_ERROR_MESSAGE =
  'Authentication could not be completed. Please try again.';

export function isNetworkAuthError(error) {
  if (!error) {
    return false;
  }
  const code =
    typeof error === 'string'
      ? error
      : typeof error.code === 'string'
        ? error.code
        : '';
  return code === AUTH_ERROR_CODES.NETWORK_REQUEST_FAILED;
}

export function createAuthError(code, customMessage) {
  const message =
    customMessage || ERROR_CODE_MESSAGES[code] || DEFAULT_AUTH_ERROR_MESSAGE;
  const error = new Error(message);
  error.code = code;
  return error;
}

/**
 * Validates email and password inputs before dispatching any account action.
 */
export function validateCredentials(email, password) {
  const trimmedEmail = typeof email === 'string' ? email.trim() : '';
  if (!trimmedEmail) {
    throw createAuthError(
      AUTH_ERROR_CODES.INVALID_EMAIL,
      'Please enter your email address.'
    );
  }
  if (!EMAIL_PATTERN.test(trimmedEmail)) {
    throw createAuthError(
      AUTH_ERROR_CODES.INVALID_EMAIL,
      'Please enter a valid email address.'
    );
  }
  if (typeof password !== 'string' || password.length === 0) {
    throw createAuthError(
      AUTH_ERROR_CODES.WEAK_PASSWORD,
      'Please enter your password.'
    );
  }
  if (password.length < 6) {
    throw createAuthError(
      AUTH_ERROR_CODES.WEAK_PASSWORD,
      'Password must be at least 6 characters.'
    );
  }
  return { email: trimmedEmail };
}

/**
 * Converts a raw error object or error code into a safe, readable user message.
 */
export function mapAuthError(error) {
  if (!error) {
    return DEFAULT_AUTH_ERROR_MESSAGE;
  }

  const code =
    typeof error === 'string'
      ? error
      : typeof error.code === 'string'
        ? error.code
        : '';

  if (code && ERROR_CODE_MESSAGES[code]) {
    return ERROR_CODE_MESSAGES[code];
  }

  if (
    error instanceof Error &&
    typeof error.message === 'string' &&
    error.message.trim().length > 0 &&
    !code
  ) {
    return error.message.trim();
  }

  return DEFAULT_AUTH_ERROR_MESSAGE;
}
