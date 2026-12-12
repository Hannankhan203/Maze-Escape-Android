// Firebase Client Initialization Service for THE ABYSS (Android / Expo)
// Configured strictly for Firebase Authentication and Cloud Firestore (Spark plan).
// Firebase Storage and unsupported persistent Firestore caches are excluded.

import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { getApp, getApps, initializeApp } from 'firebase/app';
import * as firebaseAuthModule from 'firebase/auth';
import { getFirestore } from 'firebase/firestore';

const PLACEHOLDER_PATTERNS = [
  /^your[_-]/i,
  /^replace[_-]/i,
  /^enter[_-]/i,
  /^insert[_-]/i,
  /^<.*>$/,
  /^placeholder$/i,
  /^changeme$/i,
  /^example/i,
  /^xxx+$/i,
  /your_firebase_/i,
  /your-project-id/i,
];

function normalizeConfigString(value) {
  if (typeof value !== 'string') {
    return '';
  }
  return value.trim();
}

function isPlaceholderConfigValue(value) {
  if (!value) {
    return true;
  }
  return PLACEHOLDER_PATTERNS.some((pattern) => pattern.test(value));
}

function isValidRequiredConfigValue(value) {
  const normalized = normalizeConfigString(value);
  return Boolean(normalized) && !isPlaceholderConfigValue(normalized);
}

/**
 * Resolves and validates EXPO_PUBLIC_FIREBASE_* configuration values.
 * Static process.env property accesses are required so Expo Metro inlines
 * public environment variables at bundle time.
 */
function resolveFirebaseConfig() {
  const rawApiKey = process.env.EXPO_PUBLIC_FIREBASE_API_KEY;
  const rawAuthDomain = process.env.EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN;
  const rawProjectId = process.env.EXPO_PUBLIC_FIREBASE_PROJECT_ID;
  const rawAppId = process.env.EXPO_PUBLIC_FIREBASE_APP_ID;
  const rawMessagingSenderId =
    process.env.EXPO_PUBLIC_FIREBASE_MESSAGING_SENDER_ID;

  const missing = [];
  if (!isValidRequiredConfigValue(rawApiKey)) {
    missing.push('EXPO_PUBLIC_FIREBASE_API_KEY');
  }
  if (!isValidRequiredConfigValue(rawAuthDomain)) {
    missing.push('EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN');
  }
  if (!isValidRequiredConfigValue(rawProjectId)) {
    missing.push('EXPO_PUBLIC_FIREBASE_PROJECT_ID');
  }
  if (!isValidRequiredConfigValue(rawAppId)) {
    missing.push('EXPO_PUBLIC_FIREBASE_APP_ID');
  }

  const isConfigured = missing.length === 0;
  const messagingSenderId = normalizeConfigString(rawMessagingSenderId);
  const hasOptionalMessagingSenderId =
    Boolean(messagingSenderId) && !isPlaceholderConfigValue(messagingSenderId);

  const config = isConfigured
    ? {
        apiKey: normalizeConfigString(rawApiKey),
        authDomain: normalizeConfigString(rawAuthDomain),
        projectId: normalizeConfigString(rawProjectId),
        appId: normalizeConfigString(rawAppId),
        ...(hasOptionalMessagingSenderId ? { messagingSenderId } : {}),
      }
    : null;

  return { isConfigured, config, missing };
}

function initializePlatformAuth(firebaseAppInstance) {
  const { getAuth, initializeAuth } = firebaseAuthModule;
  const getReactNativePersistence = Reflect.get(
    firebaseAuthModule,
    'getReactNativePersistence'
  );

  if (
    Platform.OS !== 'web' &&
    typeof initializeAuth === 'function' &&
    typeof getReactNativePersistence === 'function'
  ) {
    try {
      return initializeAuth(firebaseAppInstance, {
        persistence: getReactNativePersistence(AsyncStorage),
      });
    } catch (error) {
      // Handle Fast Refresh / hot reload when Auth was already initialized for this app.
      if (typeof getAuth === 'function') {
        return getAuth(firebaseAppInstance);
      }
      throw error;
    }
  }

  return getAuth(firebaseAppInstance);
}

let firebaseApp = null;
let firebaseAuth = null;
let firestoreDb = null;
let status = 'uninitialized';
let configError = null;

const { isConfigured, config, missing } = resolveFirebaseConfig();

if (isConfigured && config) {
  try {
    firebaseApp = getApps().length > 0 ? getApp() : initializeApp(config);
    firebaseAuth = initializePlatformAuth(firebaseApp);
    firestoreDb = getFirestore(firebaseApp);
    status = 'ready';
    configError = null;
  } catch (err) {
    firebaseApp = null;
    firebaseAuth = null;
    firestoreDb = null;
    status = 'error';
    configError = err instanceof Error ? err.message : String(err);
    console.warn('[The Abyss Firebase] Initialization error:', configError);
  }
} else {
  status = 'missing_config';
  configError = `Firebase environment variables missing: ${missing.join(', ')}`;
}

/**
 * Flag indicating whether Firebase was successfully initialized with complete configuration.
 */
export const isFirebaseConfigured = status === 'ready';

/**
 * Current initialization status: 'ready' | 'missing_config' | 'error'
 */
export const firebaseStatus = status;

/**
 * Detailed error message or missing variable list if not ready, or null if ready.
 */
export const firebaseConfigError = configError;

/**
 * The initialized FirebaseApp instance, or null if configuration is absent.
 */
export const app = firebaseApp;

/**
 * The initialized FirebaseAuth instance, or null if configuration is absent.
 */
export const auth = firebaseAuth;

/**
 * The initialized Firestore instance, or null if configuration is absent.
 */
export const db = firestoreDb;

const resolvedProjectId =
  firestoreDb?._databaseId?.projectId ||
  firebaseApp?.options?.projectId ||
  config?.projectId ||
  null;

const resolvedDatabaseId = firestoreDb
  ? firestoreDb?._databaseId?.database || '(default)'
  : null;

/**
 * Public Firebase project ID configured for this client, or null if unconfigured.
 */
export const firebaseProjectId = resolvedProjectId;

/**
 * Target Cloud Firestore database ID (e.g. '(default)'), or null if unconfigured.
 */
export const firestoreDatabaseId = resolvedDatabaseId;

/**
 * Returns non-secret Firebase runtime target metadata for safe diagnostics.
 */
export function getFirebaseTargetInfo() {
  return {
    projectId: resolvedProjectId,
    databaseId: resolvedDatabaseId,
  };
}

/**
 * Helper to check initialization status dynamically.
 */
export function getFirebaseStatus() {
  return {
    isConfigured: status === 'ready',
    status,
    error: configError,
    hasAuth: Boolean(firebaseAuth),
    hasFirestore: Boolean(firestoreDb),
    projectId: resolvedProjectId,
    databaseId: resolvedDatabaseId,
  };
}
