# Android Production Build, Signing, and Firebase Environment Setup

This guide documents the reproducible **EAS Build** release workflow for **THE ABYSS** (`com.hannankhan203.theabyss`, Expo SDK 58, `version: 1.0.0`, `versionCode: 1`).

> Keep local project files, SDKs, caches, and build artifacts on **`D:`** (for example: `ANDROID_HOME`, `GRADLE_USER_HOME`, and `EAS_LOCAL_BUILD_WORKINGDIR`).

## 1. Selected Build Strategy: EAS Build (`eas.json`)

The repository uses Expo Continuous Native Generation (`android/` and `ios/` are intentionally gitignored and absent). `eas.json` defines three profiles using `appVersionSource: "local"` so `version` and `versionCode` stay sourced reproducibly from `app.json`:

| Profile | Distribution | Android Output | Purpose |
|---|---|---|---|
| `development` | `internal` | `apk` (`developmentClient: true`) | Native dev client for `expo-gl` / `expo-audio` testing |
| `preview` | `internal` | `apk` | Standalone QA build for physical Android devices |
| `production` | `store` | `app-bundle` (`aab`, `credentialsSource: "remote"`) | Google Play-ready release bundle |

### One-time EAS setup (manual)
1. Install or invoke EAS CLI without modifying `package.json`:
   ```bash
   npx eas-cli@latest login
   npx eas-cli@latest init
   ```
   `eas init` will bind `expo.extra.eas.projectId` in `app.json` (do not invent a placeholder ID).
2. Configure Android signing credentials securely in EAS:
   ```bash
   npx eas-cli@latest credentials --platform android
   ```

### Building
```bash
npx eas-cli@latest build --platform android --profile development
npx eas-cli@latest build --platform android --profile preview
npx eas-cli@latest build --platform android --profile production
```
No automatic store submission is configured in `eas.json`.

## 2. Android Release Signing (Never Commit Keys or Passwords)

- Preferred: **EAS Managed Remote Credentials** (`credentialsSource: "remote"` in the `production` profile).
- Alternative (local upload keystore stored **outside** the repo on `D:`):
  - Format: PKCS12 / `.jks` keystore (`RSA`, `2048`-bit or higher, `10000`-day validity).
  - Example generation (run manually on a secure machine; never commit output):
    ```bash
    keytool -genkeypair -v -storetype PKCS12 -keystore D:\keys\theabyss-upload.jks -alias theabyss-upload -keyalg RSA -keysize 2048 -validity 10000
    ```
  - Pass via external environment variables when validating or running local signing:
    - `ANDROID_KEYSTORE_PATH`
    - `ANDROID_KEYSTORE_PASSWORD`
    - `ANDROID_KEY_ALIAS`
    - `ANDROID_KEY_PASSWORD`
- `.gitignore` excludes `*.jks`, `*.keystore`, `credentials.json`, `keystore.properties`, `signing.properties`, `google-services.json`, `.env`, `.env.*` (keeping `!.env.example`), `*.apk`, and `*.aab`.

## 3. Firebase Environment Variables (Names Only)

`src/services/firebase.js` reads static `process.env.EXPO_PUBLIC_FIREBASE_*` keys at bundle time and falls back safely to `firebaseStatus: "missing_config"` (with `app`, `auth`, and `db` set to `null`) when missing or set to placeholder strings.

### Required for Auth + Cloud Firestore
- `EXPO_PUBLIC_FIREBASE_API_KEY`
- `EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN`
- `EXPO_PUBLIC_FIREBASE_PROJECT_ID`
- `EXPO_PUBLIC_FIREBASE_APP_ID`

### Optional
- `EXPO_PUBLIC_FIREBASE_MESSAGING_SENDER_ID`
- `EXPO_PUBLIC_DEV_ACCESS_CODE` (client-side UI gate for Developer Sandbox only; never protects backend data)

Configure real values per environment in **EAS Environment Variables** (`development`, `preview`, `production`), or in a gitignored local `.env` file. Never commit real `.env` files.

## 4. Firestore Security Rules & Indexes (Unverified in Repo)

- `firestore.rules` and `firestore.indexes.json` are **not present** in this repository (`src/services/cloudSaveService.js` and `src/services/cloudSettingsService.js` reference the contract `players/{uid}/saves/*` and `players/{uid}/settings/preferences`).
- Firebase client API keys identify the project only; **security depends on deployed Firestore Security Rules**.
- Before shipping, manually verify in the target production Firebase project:
  1. Email/Password and/or Anonymous Auth providers enabled as intended.
  2. Strict per-UID `firestore.rules` matching `players/{uid}` ownership and schema validation are deployed.
  3. Any required composite indexes exist and are `Enabled`.
  4. Never weaken rules to debug client errors.

## 5. Pre-Build Verification Command

```bash
# Structural check (warnings only for missing local secrets)
node scripts/validate-release-config.js --mode=production

# Strict release gate (fails non-zero if Firebase or signing env vars are absent)
node scripts/validate-release-config.js --mode=production --require-firebase --require-signing
```

This validator never prints secret values.
