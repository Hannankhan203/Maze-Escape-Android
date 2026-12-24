import fs from 'fs';
import path from 'path';

jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(async () => null),
  setItem: jest.fn(async () => undefined),
  removeItem: jest.fn(async () => undefined),
}));

jest.mock('react-native', () => ({
  Platform: { OS: 'android' },
}));

const ROOT_DIR = path.resolve(__dirname, '../..');
const {
  EXPECTED_ANDROID_PACKAGE,
  REQUIRED_FIREBASE_VARS,
  REQUIRED_SIGNING_VARS,
  validateReleaseConfig,
} = require('../../scripts/validate-release-config');

describe('Prompt 5 — Android Release Config, Signing, and Firebase Environment', () => {
  test('app.json, eas.json, and .gitignore pass baseline release config validation', () => {
    const result = validateReleaseConfig({
      rootDir: ROOT_DIR,
      env: {},
      mode: 'check',
      requireFirebase: false,
      requireSigning: false,
    });

    expect(result.ok).toBe(true);
    expect(result.errors).toEqual([]);

    const appJson = JSON.parse(
      fs.readFileSync(path.join(ROOT_DIR, 'app.json'), 'utf8')
    );
    expect(appJson.expo.android.package).toBe(EXPECTED_ANDROID_PACKAGE);
    expect(appJson.expo.orientation).toBe('landscape');
    expect(appJson.expo.version).toMatch(/^\d+\.\d+\.\d+/);
    expect(Number.isInteger(appJson.expo.android.versionCode)).toBe(true);
    expect(appJson.expo.android.versionCode).toBeGreaterThanOrEqual(1);

    const easJson = JSON.parse(
      fs.readFileSync(path.join(ROOT_DIR, 'eas.json'), 'utf8')
    );
    expect(easJson.cli.appVersionSource).toBe('local');
    expect(easJson.build.development.android.buildType).toBe('apk');
    expect(easJson.build.preview.android.buildType).toBe('apk');
    expect(easJson.build.production.android.buildType).toBe('app-bundle');
    expect(easJson.build.production.distribution).toBe('store');
    expect(easJson.build.production.android.credentialsSource).toBe('remote');
  });

  test('.env.example documents all required Firebase vars with empty values', () => {
    const content = fs.readFileSync(path.join(ROOT_DIR, '.env.example'), 'utf8');
    for (const varName of REQUIRED_FIREBASE_VARS) {
      expect(content).toContain(`${varName}=`);
    }
    expect(content).toContain('EXPO_PUBLIC_FIREBASE_MESSAGING_SENDER_ID=');
    // Ensure no real credential value leaked into the template
    expect(content).not.toMatch(/AIza[0-9A-Za-z_-]{20,}/);
  });

  test('validator fails clearly in strict production mode when Firebase or signing vars are missing, without leaking values', () => {
    const missingResult = validateReleaseConfig({
      rootDir: ROOT_DIR,
      env: {},
      mode: 'production',
      requireFirebase: true,
      requireSigning: true,
    });
    expect(missingResult.ok).toBe(false);
    expect(missingResult.missingFirebaseVars).toEqual(REQUIRED_FIREBASE_VARS);
    expect(missingResult.missingSigningVars).toEqual(REQUIRED_SIGNING_VARS);

    // Reject obvious dev/staging Firebase project ID in production mode
    const sentinelKey = 'sentinel-non-real-key-999';
    const sentinelPass = 'sentinel-non-real-pass-888';
    const devLeakResult = validateReleaseConfig({
      rootDir: ROOT_DIR,
      env: {
        EXPO_PUBLIC_FIREBASE_API_KEY: sentinelKey,
        EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN: 'theabyss-dev.firebaseapp.com',
        EXPO_PUBLIC_FIREBASE_PROJECT_ID: 'theabyss-dev',
        EXPO_PUBLIC_FIREBASE_APP_ID: '1:000000000000:web:000000000000',
        ANDROID_KEYSTORE_PATH: '/nonexistent/upload.jks',
        ANDROID_KEYSTORE_PASSWORD: sentinelPass,
        ANDROID_KEY_ALIAS: 'upload',
        ANDROID_KEY_PASSWORD: sentinelPass,
      },
      mode: 'production',
      requireFirebase: true,
      requireSigning: true,
    });
    expect(devLeakResult.ok).toBe(false);
    const serialized = JSON.stringify(devLeakResult);
    expect(serialized).toContain('dev/staging/demo');
    expect(serialized).toContain('ANDROID_KEYSTORE_PATH');
    expect(serialized).not.toContain(sentinelKey);
    expect(serialized).not.toContain(sentinelPass);
  });

  test('firebase.js falls back safely to missing_config when env vars are missing or placeholders', () => {
    const saved = {};
    for (const key of REQUIRED_FIREBASE_VARS) {
      saved[key] = process.env[key];
      delete process.env[key];
    }

    try {
      jest.isolateModules(() => {
        const fb = require('../../src/services/firebase');
        expect(fb.isFirebaseConfigured).toBe(false);
        expect(fb.firebaseStatus).toBe('missing_config');
        expect(fb.app).toBeNull();
        expect(fb.auth).toBeNull();
        expect(fb.db).toBeNull();
        expect(fb.getFirebaseStatus().isConfigured).toBe(false);
      });

      process.env.EXPO_PUBLIC_FIREBASE_API_KEY = 'your_firebase_api_key';
      process.env.EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN = '<placeholder>';
      process.env.EXPO_PUBLIC_FIREBASE_PROJECT_ID = 'your-project-id';
      process.env.EXPO_PUBLIC_FIREBASE_APP_ID = 'replace_me';

      jest.isolateModules(() => {
        const fb = require('../../src/services/firebase');
        expect(fb.isFirebaseConfigured).toBe(false);
        expect(fb.firebaseStatus).toBe('missing_config');
        expect(fb.app).toBeNull();
        expect(fb.auth).toBeNull();
        expect(fb.db).toBeNull();
      });
    } finally {
      for (const key of REQUIRED_FIREBASE_VARS) {
        if (saved[key] === undefined) {
          delete process.env[key];
        } else {
          process.env[key] = saved[key];
        }
      }
    }
  });
});
