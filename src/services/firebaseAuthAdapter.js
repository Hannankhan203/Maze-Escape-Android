// Firebase Authentication Adapter for THE ABYSS (Android / Expo)
// Bridges Firebase Auth SDK operations into the AuthProvider adapter interface.

import {
  EmailAuthProvider,
  createUserWithEmailAndPassword,
  signOut as firebaseSignOut,
  linkWithCredential,
  onAuthStateChanged,
  signInAnonymously as firebaseSignInAnonymously,
  signInWithEmailAndPassword,
} from 'firebase/auth';
import { AUTH_ERROR_CODES, createAuthError } from '../context/authErrors';
import { auth, isFirebaseConfigured } from './firebase';

function requireConfiguredAuth() {
  if (!isFirebaseConfigured || !auth) {
    throw createAuthError(AUTH_ERROR_CODES.PROVIDER_NOT_CONFIGURED);
  }
  return auth;
}

export const firebaseAuthAdapter = Object.freeze({
  get isConfigured() {
    return Boolean(isFirebaseConfigured && auth);
  },

  /**
   * Subscribes to Firebase Authentication session updates.
   */
  subscribe(onUserChange, onError) {
    if (!isFirebaseConfigured || !auth) {
      return () => {};
    }

    return onAuthStateChanged(
      auth,
      (firebaseUser) => {
        if (typeof onUserChange === 'function') {
          onUserChange(firebaseUser || null);
        }
      },
      (error) => {
        if (typeof onError === 'function') {
          onError(error);
        }
      }
    );
  },

  /**
   * Signs in with an existing Email/Password account.
   * Permits switching directly from an active anonymous guest session.
   */
  async signIn(email, password) {
    const firebaseAuth = requireConfiguredAuth();
    if (firebaseAuth.currentUser && !firebaseAuth.currentUser.isAnonymous) {
      throw new Error(
        'You are already signed in. Sign out first to switch accounts.'
      );
    }

    const normalizedEmail = typeof email === 'string' ? email.trim() : '';
    const userCredential = await signInWithEmailAndPassword(
      firebaseAuth,
      normalizedEmail,
      password
    );
    return userCredential.user;
  },

  /**
   * Creates a new Email/Password account when no remote user is signed in.
   */
  async createAccount(email, password) {
    const firebaseAuth = requireConfiguredAuth();
    if (firebaseAuth.currentUser) {
      throw new Error(
        firebaseAuth.currentUser.isAnonymous
          ? 'You are currently in a guest session. Use Upgrade Account to convert your guest session instead.'
          : 'You are already signed in. Sign out before creating another account.'
      );
    }

    const normalizedEmail = typeof email === 'string' ? email.trim() : '';
    const userCredential = await createUserWithEmailAndPassword(
      firebaseAuth,
      normalizedEmail,
      password
    );
    return userCredential.user;
  },

  /**
   * Starts or reuses a Firebase Anonymous Guest session with a real Firebase UID.
   */
  async signInAnonymously() {
    const firebaseAuth = requireConfiguredAuth();
    if (firebaseAuth.currentUser) {
      return firebaseAuth.currentUser;
    }

    const userCredential = await firebaseSignInAnonymously(firebaseAuth);
    return userCredential.user;
  },

  /**
   * Upgrades an active Firebase Anonymous Guest session to an Email/Password account
   * while preserving the exact same Firebase UID via linkWithCredential().
   */
  async convertGuestToAccount(email, password) {
    const firebaseAuth = requireConfiguredAuth();
    const currentUser = firebaseAuth.currentUser;
    if (!currentUser || !currentUser.isAnonymous) {
      throw new Error('No active guest session found to convert.');
    }

    const normalizedEmail = typeof email === 'string' ? email.trim() : '';
    const credential = EmailAuthProvider.credential(normalizedEmail, password);

    try {
      const userCredential = await linkWithCredential(currentUser, credential);
      return userCredential.user;
    } catch (err) {
      if (
        err?.code === AUTH_ERROR_CODES.EMAIL_ALREADY_IN_USE ||
        err?.code === AUTH_ERROR_CODES.CREDENTIAL_ALREADY_IN_USE
      ) {
        throw createAuthError(
          AUTH_ERROR_CODES.CREDENTIAL_ALREADY_IN_USE,
          'This email address already belongs to another account. Your active guest session has been preserved.'
        );
      }
      throw err;
    }
  },

  /**
   * Signs out of the active Firebase Authentication session.
   */
  async signOut() {
    if (!isFirebaseConfigured || !auth) {
      return;
    }
    await firebaseSignOut(auth);
  },
});

export default firebaseAuthAdapter;
