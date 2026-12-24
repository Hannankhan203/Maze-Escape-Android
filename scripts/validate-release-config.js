/**
 * Read-only Android release, signing, .gitignore, and Firebase environment
 * validator for THE ABYSS (Expo SDK 58).
 *
 * Prints variable NAMES ONLY — never logs credential values or secrets.
 *
 * Usage:
 *   node scripts/validate-release-config.js
 *   node scripts/validate-release-config.js --mode=production --require-firebase --require-signing
 */

const fs = require('fs');
const path = require('path');

const EXPECTED_ANDROID_PACKAGE = 'com.hannankhan203.theabyss';

const REQUIRED_FIREBASE_VARS = Object.freeze([
  'EXPO_PUBLIC_FIREBASE_API_KEY',
  'EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN',
  'EXPO_PUBLIC_FIREBASE_PROJECT_ID',
  'EXPO_PUBLIC_FIREBASE_APP_ID',
]);

const OPTIONAL_FIREBASE_VARS = Object.freeze([
  'EXPO_PUBLIC_FIREBASE_MESSAGING_SENDER_ID',
]);

const REQUIRED_SIGNING_VARS = Object.freeze([
  'ANDROID_KEYSTORE_PATH',
  'ANDROID_KEYSTORE_PASSWORD',
  'ANDROID_KEY_ALIAS',
  'ANDROID_KEY_PASSWORD',
]);

const REQUIRED_GITIGNORE_ENTRIES = Object.freeze([
  '*.jks',
  '*.keystore',
  'credentials.json',
  'keystore.properties',
  'google-services.json',
  '.env',
  '.env.*',
  '!.env.example',
  '*.apk',
  '*.aab',
]);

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

const DEV_PROJECT_PATTERNS = [
  /(^|[-_])dev([-_]|$)/i,
  /(^|[-_])staging([-_]|$)/i,
  /(^|[-_])sandbox([-_]|$)/i,
  /^demo-/i,
  /localhost/i,
  /emulator/i,
];

function isValidNonPlaceholder(value) {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  if (!trimmed) return false;
  return !PLACEHOLDER_PATTERNS.some((re) => re.test(trimmed));
}

function validateReleaseConfig({
  rootDir = process.cwd(),
  env = process.env,
  mode = 'check',
  requireFirebase = false,
  requireSigning = false,
} = {}) {
  const errors = [];
  const warnings = [];

  // 1. app.json checks
  const appJsonPath = path.join(rootDir, 'app.json');
  if (!fs.existsSync(appJsonPath)) {
    errors.push('Missing app.json.');
  } else {
    const appJson = JSON.parse(fs.readFileSync(appJsonPath, 'utf8'));
    const expo = appJson?.expo || {};
    if (!expo.name || !expo.slug) {
      errors.push('app.json must define expo.name and expo.slug.');
    }
    if (!/^\d+\.\d+\.\d+/.test(String(expo.version || ''))) {
      errors.push('app.json expo.version must be a valid semver string.');
    }
    if (expo.orientation !== 'landscape') {
      errors.push('app.json expo.orientation must remain "landscape".');
    }
    if (expo.android?.package !== EXPECTED_ANDROID_PACKAGE) {
      errors.push(
        `app.json expo.android.package must be "${EXPECTED_ANDROID_PACKAGE}".`
      );
    }
    if (
      !Number.isInteger(expo.android?.versionCode) ||
      expo.android.versionCode < 1
    ) {
      errors.push('app.json expo.android.versionCode must be an integer >= 1.');
    }
    const audioPlugin = (expo.plugins || []).find(
      (entry) => Array.isArray(entry) && entry[0] === 'expo-audio'
    );
    if (!audioPlugin) {
      warnings.push('app.json is missing the expo-audio plugin entry.');
    } else if (
      audioPlugin[1]?.microphonePermission !== false ||
      audioPlugin[1]?.recordAudioAndroid !== false ||
      audioPlugin[1]?.enableBackgroundRecording !== false ||
      audioPlugin[1]?.enableBackgroundPlayback !== false
    ) {
      errors.push(
        'app.json expo-audio plugin must keep mic/record/background flags false.'
      );
    }
  }

  // 2. eas.json checks
  const easJsonPath = path.join(rootDir, 'eas.json');
  if (!fs.existsSync(easJsonPath)) {
    errors.push('Missing eas.json.');
  } else {
    const easRaw = fs.readFileSync(easJsonPath, 'utf8');
    const easJson = JSON.parse(easRaw);
    if (easJson?.cli?.appVersionSource !== 'local') {
      errors.push('eas.json cli.appVersionSource must be "local".');
    }
    for (const profile of ['development', 'preview', 'production']) {
      if (!easJson?.build?.[profile]) {
        errors.push(`eas.json is missing build profile "${profile}".`);
      }
    }
    if (easJson?.build?.production?.android?.buildType !== 'app-bundle') {
      errors.push('eas.json production android.buildType must be "app-bundle".');
    }
    if (
      /AIza[0-9A-Za-z_-]{20,}|BEGIN (RSA |EC |DSA )?PRIVATE KEY|keystorePassword|keyPassword/i.test(
        easRaw
      )
    ) {
      errors.push('eas.json must never contain API keys, private keys, or passwords.');
    }
  }

  // 3. .gitignore checks
  const gitignorePath = path.join(rootDir, '.gitignore');
  if (!fs.existsSync(gitignorePath)) {
    errors.push('Missing .gitignore.');
  } else {
    const lines = new Set(
      fs
        .readFileSync(gitignorePath, 'utf8')
        .split(/\r?\n/)
        .map((line) => line.trim())
    );
    for (const entry of REQUIRED_GITIGNORE_ENTRIES) {
      if (!lines.has(entry)) {
        errors.push(`.gitignore must contain "${entry}".`);
      }
    }
  }

  // 4. Firebase environment checks (names only — never emit values)
  const missingFirebaseVars = REQUIRED_FIREBASE_VARS.filter(
    (name) => !isValidNonPlaceholder(env[name])
  );
  if (missingFirebaseVars.length > 0) {
    const message = `Missing or placeholder Firebase env vars: ${missingFirebaseVars.join(', ')}`;
    if (requireFirebase) {
      errors.push(message);
    } else {
      warnings.push(message);
    }
  } else if (mode === 'production') {
    const projectId = String(env.EXPO_PUBLIC_FIREBASE_PROJECT_ID || '').trim();
    if (DEV_PROJECT_PATTERNS.some((re) => re.test(projectId))) {
      errors.push(
        'EXPO_PUBLIC_FIREBASE_PROJECT_ID appears to reference a dev/staging/demo project in production mode.'
      );
    }
  }

  // 5. Local signing environment checks (names only — never emit values)
  const missingSigningVars = REQUIRED_SIGNING_VARS.filter(
    (name) => !isValidNonPlaceholder(env[name])
  );
  if (missingSigningVars.length > 0) {
    const message = `Missing Android signing env vars: ${missingSigningVars.join(', ')}`;
    if (requireSigning) {
      errors.push(message);
    } else {
      warnings.push(message);
    }
  } else if (requireSigning) {
    const ksPath = String(env.ANDROID_KEYSTORE_PATH || '').trim();
    if (!fs.existsSync(ksPath)) {
      errors.push('ANDROID_KEYSTORE_PATH does not exist on disk.');
    }
  }

  return {
    ok: errors.length === 0,
    mode,
    errors,
    warnings,
    requiredFirebaseVars: [...REQUIRED_FIREBASE_VARS],
    optionalFirebaseVars: [...OPTIONAL_FIREBASE_VARS],
    missingFirebaseVars,
    requiredSigningVars: [...REQUIRED_SIGNING_VARS],
    missingSigningVars,
  };
}

function parseCliArgs(argv) {
  let mode = 'check';
  let requireFirebase = false;
  let requireSigning = false;
  for (const arg of argv) {
    if (arg.startsWith('--mode=')) {
      mode = arg.slice('--mode='.length).trim() || 'check';
    } else if (arg === '--require-firebase') {
      requireFirebase = true;
    } else if (arg === '--require-signing') {
      requireSigning = true;
    }
  }
  return { mode, requireFirebase, requireSigning };
}

if (require.main === module) {
  const opts = parseCliArgs(process.argv.slice(2));
  const result = validateReleaseConfig(opts);
  if (result.warnings.length > 0) {
    for (const warning of result.warnings) {
      console.warn(`[validate-release-config] WARN: ${warning}`);
    }
  }
  if (!result.ok) {
    for (const error of result.errors) {
      console.error(`[validate-release-config] ERROR: ${error}`);
    }
    process.exit(1);
  }
  console.log(
    `[validate-release-config] OK (mode=${result.mode}, errors=0, warnings=${result.warnings.length})`
  );
}

module.exports = {
  EXPECTED_ANDROID_PACKAGE,
  REQUIRED_FIREBASE_VARS,
  OPTIONAL_FIREBASE_VARS,
  REQUIRED_SIGNING_VARS,
  REQUIRED_GITIGNORE_ENTRIES,
  validateReleaseConfig,
};
