import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { AuthContext } from './useAuth';
import {
  AUTH_ERROR_CODES,
  createAuthError,
  mapAuthError,
  validateCredentials,
} from './authErrors';

function createEmptySession() {
  return {
    user: null,
    userId: null,
    email: null,
    isAnonymous: false,
    isLocalOnly: false,
  };
}

function createLocalGuestSession() {
  const localGuestUser = Object.freeze({
    uid: null,
    displayName: 'Local Guest',
    email: null,
    isAnonymous: true,
    isLocalOnly: true,
    provider: 'local',
  });

  return {
    user: localGuestUser,
    userId: null,
    email: null,
    isAnonymous: true,
    isLocalOnly: true,
  };
}

function toRemoteSession(remoteUser) {
  if (!remoteUser) {
    return createEmptySession();
  }
  return {
    user: remoteUser,
    userId: remoteUser.uid || null,
    email: remoteUser.email || null,
    isAnonymous: Boolean(remoteUser.isAnonymous),
    isLocalOnly: false,
  };
}

/**
 * Offline-safe native account session provider for THE ABYSS (Android).
 *
 * Designed with an explicit optional `authAdapter` boundary so a future
 * Firebase Authentication adapter can plug in without rewriting start-screen
 * or modal UI. When `authAdapter` is not configured:
 *   - Remote actions (signIn, createAccount, convertGuestToAccount) fail with
 *     a clear provider-not-configured error and never fabricate success.
 *   - Guest continuation establishes an explicitly local in-memory guest
 *     session (`isGuest: true`, `isLocalGuest: true`, `isAuthenticated: false`).
 */
export function AuthProvider({ authAdapter = null, children }) {
  const isConfigured = Boolean(authAdapter && authAdapter.isConfigured);
  const authProviderStatus = isConfigured ? 'ready' : 'not_configured';

  const [session, setSession] = useState(createEmptySession);
  const [isLoading, setIsLoading] = useState(() =>
    Boolean(isConfigured && typeof authAdapter?.subscribe === 'function')
  );
  const [authError, setAuthError] = useState(null);
  const [authErrorCode, setAuthErrorCode] = useState(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const isMountedRef = useRef(true);
  const isSubmittingRef = useRef(false);
  const sessionRef = useRef(session);

  useEffect(() => {
    sessionRef.current = session;
  }, [session]);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  // Firebase / auth adapter subscription lifecycle
  useEffect(() => {
    if (!isConfigured || typeof authAdapter?.subscribe !== 'function') {
      setIsLoading(false);
      return undefined;
    }

    setIsLoading(true);
    let active = true;
    const unsubscribe = authAdapter.subscribe(
      (remoteUser) => {
        if (!active || !isMountedRef.current) return;
        setSession((prev) => {
          // Preserve an explicit offline local-guest session if Firebase still has no remote user.
          if (!remoteUser && prev.isLocalOnly) {
            return prev;
          }
          return toRemoteSession(remoteUser);
        });
        setIsLoading(false);
      },
      (error) => {
        if (!active || !isMountedRef.current) return;
        setAuthError(mapAuthError(error));
        setAuthErrorCode(
          error && typeof error.code === 'string' ? error.code : null
        );
        setIsLoading(false);
      }
    );

    return () => {
      active = false;
      if (typeof unsubscribe === 'function') {
        unsubscribe();
      }
    };
  }, [authAdapter, isConfigured]);

  const clearError = useCallback(() => {
    setAuthError(null);
    setAuthErrorCode(null);
  }, []);

  const withSubmissionLock = useCallback(async (actionFn) => {
    if (isSubmittingRef.current) {
      throw createAuthError(AUTH_ERROR_CODES.SUBMISSION_IN_PROGRESS);
    }
    isSubmittingRef.current = true;
    if (isMountedRef.current) {
      setIsSubmitting(true);
      setAuthError(null);
      setAuthErrorCode(null);
    }

    try {
      return await actionFn();
    } catch (err) {
      const mappedMessage = mapAuthError(err);
      const errorCode = err && typeof err.code === 'string' ? err.code : null;
      if (isMountedRef.current) {
        setAuthError(mappedMessage);
        setAuthErrorCode(errorCode);
      }
      const normalizedError = new Error(mappedMessage);
      if (errorCode) {
        normalizedError.code = errorCode;
      }
      throw normalizedError;
    } finally {
      isSubmittingRef.current = false;
      if (isMountedRef.current) {
        setIsSubmitting(false);
      }
    }
  }, []);

  // 1a. Explicit Local Guest Session (uid: null, isLocalOnly: true, never Firestore-authenticated)
  const continueAsLocalGuest = useCallback(async () => {
    return withSubmissionLock(async () => {
      const current = sessionRef.current;
      if (current.user && !current.isLocalOnly) {
        return current.user;
      }
      const localSession = createLocalGuestSession();
      if (isMountedRef.current) {
        setSession(localSession);
      }
      return localSession.user;
    });
  }, [withSubmissionLock]);

  // 1b. Continue as Guest (Firebase Anonymous Auth when configured; Local Guest only when unconfigured)
  const continueAsGuest = useCallback(async () => {
    return withSubmissionLock(async () => {
      if (isConfigured && typeof authAdapter?.signInAnonymously === 'function') {
        const remoteGuest = await authAdapter.signInAnonymously();
        const nextSession = toRemoteSession(remoteGuest);
        if (isMountedRef.current) {
          setSession(nextSession);
        }
        return nextSession.user;
      }

      const localSession = createLocalGuestSession();
      if (isMountedRef.current) {
        setSession(localSession);
      }
      return localSession.user;
    });
  }, [authAdapter, isConfigured, withSubmissionLock]);

  // 2. Sign In (Requires configured remote authentication adapter)
  const signIn = useCallback(
    async (email, password) => {
      return withSubmissionLock(async () => {
        const { email: normalizedEmail } = validateCredentials(email, password);
        if (!isConfigured || typeof authAdapter?.signIn !== 'function') {
          throw createAuthError(AUTH_ERROR_CODES.PROVIDER_NOT_CONFIGURED);
        }
        const current = sessionRef.current;
        if (current.user && !current.isAnonymous && !current.isLocalOnly) {
          throw new Error(
            'You are already signed in. Sign out first to switch accounts.'
          );
        }
        const remoteUser = await authAdapter.signIn(normalizedEmail, password);
        const nextSession = toRemoteSession(remoteUser);
        if (isMountedRef.current) {
          setSession(nextSession);
        }
        return nextSession.user;
      });
    },
    [authAdapter, isConfigured, withSubmissionLock]
  );

  // 3. Create Account (Requires configured remote authentication adapter)
  const createAccount = useCallback(
    async (email, password) => {
      return withSubmissionLock(async () => {
        const { email: normalizedEmail } = validateCredentials(email, password);
        if (!isConfigured || typeof authAdapter?.createAccount !== 'function') {
          throw createAuthError(AUTH_ERROR_CODES.PROVIDER_NOT_CONFIGURED);
        }
        const current = sessionRef.current;
        if (current.user && !current.isLocalOnly) {
          throw new Error(
            current.isAnonymous
              ? 'You are currently in a guest session. Use Upgrade Account to convert your guest session instead.'
              : 'You are already signed in. Sign out before creating another account.'
          );
        }
        const remoteUser = await authAdapter.createAccount(
          normalizedEmail,
          password
        );
        const nextSession = toRemoteSession(remoteUser);
        if (isMountedRef.current) {
          setSession(nextSession);
        }
        return nextSession.user;
      });
    },
    [authAdapter, isConfigured, withSubmissionLock]
  );

  // 4. Convert / Upgrade Firebase Anonymous Guest Account (Preserves Firebase UID)
  const convertGuestToAccount = useCallback(
    async (email, password) => {
      return withSubmissionLock(async () => {
        const { email: normalizedEmail } = validateCredentials(email, password);
        const current = sessionRef.current;
        if (current.isLocalOnly) {
          throw new Error(
            'Offline local guest sessions do not have a cloud identity to upgrade. Create an account or sign in instead.'
          );
        }
        if (!current.user || !current.isAnonymous) {
          throw new Error('No active guest session found to upgrade.');
        }
        if (
          !isConfigured ||
          typeof authAdapter?.convertGuestToAccount !== 'function'
        ) {
          throw createAuthError(AUTH_ERROR_CODES.PROVIDER_NOT_CONFIGURED);
        }
        const upgradedUser = await authAdapter.convertGuestToAccount(
          normalizedEmail,
          password
        );
        const nextSession = toRemoteSession(upgradedUser);
        if (isMountedRef.current) {
          setSession(nextSession);
        }
        return nextSession.user;
      });
    },
    [authAdapter, isConfigured, withSubmissionLock]
  );

  // 5. Sign Out (Clears remote adapter session if active, and always clears local session)
  const signOut = useCallback(async () => {
    return withSubmissionLock(async () => {
      const current = sessionRef.current;
      if (
        isConfigured &&
        !current.isLocalOnly &&
        typeof authAdapter?.signOut === 'function'
      ) {
        await authAdapter.signOut();
      }
      if (isMountedRef.current) {
        setSession(createEmptySession());
      }
    });
  }, [authAdapter, isConfigured, withSubmissionLock]);

  const value = useMemo(() => {
    const isLocalGuest = Boolean(session.user && session.isLocalOnly);
    const isGuest = Boolean(
      session.user && (session.isAnonymous || session.isLocalOnly)
    );
    const isAuthenticated = Boolean(session.user && !session.isLocalOnly);
    const isEmailUser = Boolean(
      session.user && !session.isAnonymous && !session.isLocalOnly
    );
    const hasActiveSession = Boolean(isAuthenticated || isGuest);

    return {
      user: session.user,
      userId: session.userId,
      email: session.email,
      isAuthenticated,
      isGuest,
      isLocalGuest,
      isEmailUser,
      hasActiveSession,
      isLoading,
      loading: isLoading,
      isConfigured,
      authProviderStatus,
      authError,
      authErrorCode,
      isSubmitting,
      clearError,
      continueAsGuest,
      continueAsLocalGuest,
      signInAsGuest: continueAsGuest,
      signIn,
      createAccount,
      convertGuestToAccount,
      signOut,
    };
  }, [
    session,
    isLoading,
    isConfigured,
    authProviderStatus,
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
  ]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export default AuthProvider;
