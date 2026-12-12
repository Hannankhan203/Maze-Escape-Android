# Settings, Input Bindings, and Persistence Audit

> **Source Truth**: Extracted directly from `src/utils/persistence.js`, `src/components/settings/settingsConfig.js`, `src/components/settings/SettingsView.jsx`, `src/hooks/useContinuousInput.js`, `src/hooks/useCloudSettingsSync.js`, `src/services/cloudSettingsService.js`, `src/game/three/viewportPointerCapture.js`, `src/game/engine/cloudSaveRestoration.js`, and `src/App.jsx`.

---

## 1. Complete Camera & Look Settings Inventory

| Setting Path (`settings.*`) | Default Value | Valid Range / Enum | Applies To FP? | Exposed in `SettingsView` UI? | Source |
|---|---|---|---|---|---|
| `gameplay.cameraMode` | `'first-person'` | `'first-person'` \| `'third-person'` | **Yes (Mode Selector)** | **No** (toggled live via hotkey `C`!) | `persistence.js:42`, `App.jsx` |
| `gameplay.thirdPersonCameraMode` | `'character-follow'` | `'character-follow'` \| `'free-look'` | No (TP-only behavior) | **Yes** (`SettingsView` Gameplay tab) | `settingsConfig.js` |
| `gameplay.fieldOfView` | `65` | Integer `55`–`85`, step `5` | **Both FP & TP** (FP ADS subtracts `5.5°` or `1.5°` reducedMotion) | **Yes** (`SettingsView` Gameplay tab) | `threeConfig.js:10-12`, `settingsConfig.js` |
| `gameplay.cameraShake` | `true` | `boolean` | **Both FP & TP** (trauma/impact roll & elevator vibration) | **Yes** (`SettingsView` Gameplay tab) | `persistence.js:46`, `MazeSceneEngine.js:1103` |
| `controls.mouseSensitivity` | `0.0022` | `0.0005`–`0.01`, step `0.0001` | **Both FP & TP** (rotational rad/px multiplier) | **Yes** (`SettingsView` Controls tab) | `persistence.js:24`, `CameraRig.js:45` |
| `controls.touchLookSensitivity` | `1.8` | `0.5`–`5.0`, step `0.1` | **Both FP & TP** (drag-look delta scaled as `touchLookSens * 0.0022`) | **Yes** (stored in schema; drag handler reads it) | `persistence.js:25`, `viewportPointerCapture.js` |
| `controls.invertY` | `false` | `boolean` | **Both FP & TP** | **Yes** (`SettingsView` Controls tab) | `persistence.js:26`, `CameraRig.js:46` |
| `accessibility.reducedMotion` | OS-detected or `false` | `boolean` | **Both FP & TP** (caps ADS FOV zoom to `1.5°`, zeroes arrival offset/pitch, disables shake) | **Yes** (`SettingsView`) | `threeConfig.js:687`, `MazeSceneEngine.js:6254` |

### Key Clarification: `cameraMode` Missing from `SettingsView`
In `src/App.jsx` (around line 2496) and `src/components/settings/settingsConfig.js`, `SettingsView` receives `gameplaySettings` props (`thirdPersonCameraMode`, `fieldOfView`, `cameraShake`, etc.) **without** passing or rendering a `cameraMode` control! In the original web game:
- Players toggle `cameraMode` **exclusively** by pressing **`C`** during gameplay (`HowToPlayContent.jsx` documents `[C] Toggle First / Third-Person Camera`, `[V] Cycle Third-Person Distance`, `[Mouse / Drag] Look Around`, `[1 / 2 / Q] Flare Gun`).
- **`KeyC` is hard-locked**: `RESERVED_FIXED_KEY_TOKENS` in `settingsConfig.js` prevents binding `'c'` to any custom movement/action key.
- Pressing `C` updates `settings.gameplay.cameraMode` in `App.jsx` (`handleToggleCameraMode`), writes immediately to `localStorage`, schedules cloud upload, and calls `engine.setCameraMode(nextMode)`.

---

## 2. Local Persistence & Schema Migration (`src/utils/persistence.js`)

- **Local Storage Keys**:
  - `the-abyss:settings:v1`: Serialized settings payload.
  - `the-abyss:settings-meta:v1`: `{ updatedAtMs, userId, lastSyncedAtMs, pendingSync }` for offline/cloud conflict resolution.
- **Schema Versioning**: `SETTINGS_SCHEMA_VERSION = 2`. Legacy v1 records missing `gameplay.cameraMode` or `controls.touchLookSensitivity` cleanly normalize/fill via `normalizeSettings()` using `DEFAULT_GAMEPLAY_SETTINGS` and `DEFAULT_CONTROL_SETTINGS`.
- **Sanitization**:
  - `cameraMode`: validated strictly against `'first-person'` / `'third-person'`, fallback `'first-person'`.
  - `fieldOfView`: clamped `55..85` (via `normalizeCameraFov` / clamping).
  - `mouseSensitivity`: finite float clamped `[0.0005, 0.01]`.
  - `touchLookSensitivity`: finite float clamped `[0.5, 5.0]`.

---

## 3. Cloud Synchronization vs. Save Slots

### A. Firestore User Preferences (`cloudSettingsService.js`, `useCloudSettingsSync.js`)
- **Document Path**: `players/{uid}/settings/preferences`.
- **Fields Synced**: Full `gameplay`, `controls`, `audio`, `graphics`, and `accessibility` trees—meaning `gameplay.cameraMode`, `fieldOfView`, `cameraShake`, `mouseSensitivity`, `touchLookSensitivity`, and `invertY` all roam across devices when signed in.
- **Debouncing & Offline Support**: Writes debounce at **`700ms`** (`SETTINGS_SYNC_DEBOUNCE_MS = 700`), queue failed/offline mutations via `pendingSync`, and merge guest edits cleanly on login.

### B. Game Run Save Slots (`cloudSaveRestoration.js`)
- Verified across `cloudSaveRestoration.js` and `MazeSceneEngine` save snapshot builders: **Camera mode (`cameraMode`) is NOT saved per game slot (`gameState`).** Restoring an autosave or manual cloud save restores maze seed, level, inventory, flare ammo, chamber state, coordinates, and yaw/facing—while respecting the player's active `settings.gameplay.cameraMode` preference!

---

## 4. Web Input & Touch Support Nuance

- Although `viewportPointerCapture.js` implements mouse-drag / touch-drag fallback scaling `delta * (touchLookSensitivity * 0.0022)`, `src/App.jsx` intentionally gates mobile/tablet touch browsers on web via `TouchUnsupportedScreen` (`src/utils/deviceSupport.js`). Thus, the web app runs desktop mouse/keyboard controls at runtime while already carrying `touchLookSensitivity` calibration hooks in the data layer.
