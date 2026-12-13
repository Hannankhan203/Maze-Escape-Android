# THE ABYSS — Web Pause Screen File Manifest

> **Summary**: **52 production source files** and **1 supporting image asset** (**53 files total**) copied verbatim (byte-for-byte identical) into `reference/web-pause-screen/source/`, preserving original relative paths.

---

## Classification Key

- **Essential**: Core Pause Screen UI, sub-views, styles, pause state orchestration, pause audio controller, or primary simulation/input/timer pause hooks directly required to reproduce the Pause Screen experience.
- **Supporting**: Directly imported helper, service, context, mechanics definition, persistence utility, or gameplay subsystem affected by Pause that informs exact behavioral parity.

---

## 1. Core Pause Screen & Embedded Sub-Views (8 Files)

| Original Source Path | Classification | Purpose | Why Required for Pause Screen | Key Imports & Relationships |
|---|---|---|---|---|
| `src/components/game/PauseScreen.jsx` | **Essential** | Primary Pause Screen overlay component, sub-view router (`menu` + 6 sub-pages), `Escape` key arbitrator, and `#pause-resume-btn` focus controller. | Root UI implementation of the entire Pause Screen. | Imports `AccountStatusBar`, `AuthModal`, `Button`, `SettingsView`, `AbilitiesContent`, `HowToPlayContent`, `AboutContent`, `SaveLoadView`, `start_screen_background_1795627907701.jpg`. Rendered lazily by `App.jsx`. |
| `src/components/game/AbilitiesContent.jsx` | **Essential** | Displays live Keys, Soul Shards, and all 12 collectible/ability cards with counts, active timers, descriptions, and rebound hotkey badges. | Rendered inside Pause -> `Abilities` sub-view. | Imports `COLLECTIBLE_CONFIG`, `COLLECTIBLE_TYPES` (`collectiblesConfig.js`), `formatKeyTokenLabel` (`threeConfig.js`). |
| `src/components/game/HowToPlayContent.jsx` | **Essential** | Static 8-section survival & controls guide. | Rendered inside Pause -> `How to Play` sub-view. | Uses `.lv-start-info-content` / `.lv-start-info-section` styles from `settings.css`. Contains web copy note about `P`/`Escape`. |
| `src/components/game/AboutContent.jsx` | **Essential** | Static 2-section facility lore & technical credits panel. | Rendered inside Pause -> `About / Credits` sub-view. | Uses `.lv-start-info-content` / `.lv-start-info-section` styles from `settings.css`. |
| `src/components/settings/SettingsView.jsx` | **Essential** | Tabbed Settings UI (Audio, Mouse & Controls, Graphics, Gameplay) with live sliders, toggles, segmented controls, and keybind rebinding table. | Rendered inside Pause -> `Settings` sub-view (`isEmbedded={true}`, `showFooterBack={false}`). | Imports `Button`, `ToggleSwitch`, `SETTINGS_CATEGORIES`, `SETTINGS_SCHEMA`, `useSettingsViewController`, `threeConfig.js`. |
| `src/components/settings/useSettingsViewController.js` | **Essential** | Manages active category tab, keybind listening mode (`data-keybind-listening="true"`), conflict swap/reject, and `Escape` cancellation while listening. | Prevents `Escape` from leaving Pause Settings during keybind capture; allows rebinding `Pause Game`. | Imports `threeConfig.js` key-binding helpers (`applyKeyBindingChange`, `resolveInputKeyToken`, etc.). |
| `src/components/settings/settingsConfig.js` | **Essential** | Authoritative schema of all 4 settings categories, ranges, defaults, and keybind definitions (including `pause`). | Drives all controls rendered in Pause -> `Settings`. | Imports `DEFAULT_AUDIO_VOLUMES`, `DEFAULT_KEY_BINDINGS`, `KEY_BINDING_DEFINITIONS`, `THIRD_PERSON_CAMERA_MODES` (`threeConfig.js`). |
| `src/components/save/SaveLoadView.jsx` | **Essential** | Cloud Save & Load slot manager (Autosave + Manual Slots 1–5), slot naming, delete confirmation, overwrite confirmation, and 3-option Unsaved Progress guard. | Rendered inside Pause -> `Save Game` (`mode="save"`) and `Load Game` (`mode="load"`) with `context="pause"`. | Imports `Button`, `useAuth`, `formatElapsedTime` (`runTimer.js`), `cloudSaveService.js`. Emits `onBusyChange` to lock Pause navigation during async Firestore I/O. |

---

## 2. Embedded Account & Auth UI (5 Files)

| Original Source Path | Classification | Purpose | Why Required for Pause Screen | Key Imports & Relationships |
|---|---|---|---|---|
| `src/components/auth/AccountStatusBar.jsx` | **Essential** | Compact account status strip (`placement="pause"`) displaying signed-in email, guest status, or signed-out state with action buttons. | Mounted at the top of the Pause main menu (`activeView === 'menu'`). | Imports `useAuth`, `Button`. Opens `AuthModal` via `onOpenAuthModal`. Styled by `auth.css`. |
| `src/components/auth/AuthModal.jsx` | **Essential** | Multi-mode authentication & profile dialog (`profile`, `sign_in`, `create_account`, `convert_guest`). | Always mounted inside `PauseScreen` root (`isLaunchGate={false}`); opens at `z-index: 50` above Pause (`z-index: 35`). | Imports `Modal`, `Button`, `useAuth`. Sets `data-auth-overlay="true"` so `App.jsx` & `PauseScreen.jsx` yield keyboard handling. |
| `src/context/AuthContext.jsx` | **Supporting** | Firebase Auth React context provider (sign-in, create account, guest sign-in, guest upgrade via `linkWithCredential`, sign-out). | Supplies live auth state & actions to `AccountStatusBar`, `AuthModal`, and `SaveLoadView` inside Pause. | Imports `firebase/auth`, `useAuth.js`, `authErrors.js`, `services/firebase.js` (not copied). |
| `src/context/useAuth.js` | **Supporting** | `useAuth()` consumer hook and `AuthContext` definition. | Direct import of `AccountStatusBar`, `AuthModal`, and `SaveLoadView`. | Consumed across all Pause auth and save views. |
| `src/context/authErrors.js` | **Supporting** | Email/password client validation and Firebase Auth error-code-to-message mapping. | Used by `AuthContext` to present inline validation & auth errors inside Pause's `AuthModal`. | Imported by `AuthContext.jsx`. |

---

## 3. Shared Common UI Primitives & Layout (7 Files)

| Original Source Path | Classification | Purpose | Why Required for Pause Screen | Key Imports & Relationships |
|---|---|---|---|---|
| `src/components/common/Button.jsx` | **Essential** | Standard button primitive (`primary`, `secondary`, `ghost`, `danger`; `sm`, `md`, `lg`; `fullWidth`; ref forwarding). | Used for every Pause menu action button, `#pause-resume-btn`, sub-page `Back` button, and modal/save buttons. | Styled by `.lv-btn*` in `components.css` and `.lv-start-actions--pause .lv-btn` in `maze.css`. |
| `src/components/common/Modal.jsx` | **Essential** | Accessible dialog shell (`role="dialog"`, `aria-modal`, backdrop click, Escape arbitration, focus trap, scroll lock). | Wraps `AuthModal` rendered on top of the Pause Screen. | Imports `modalEscape.js`, `modalFocus.js`. Styled by `.lv-modal*` in `components.css` (`z-index: 40/50`). |
| `src/components/common/modalEscape.js` | **Essential** | Top-most modal stack registry ensuring `Escape` closes only the highest open modal. | Ensures `Escape` closes `AuthModal` without closing `PauseScreen` underneath. | Imported by `Modal.jsx`. |
| `src/components/common/modalFocus.js` | **Essential** | Focusable element discovery, Tab focus trapping, and prior-focus restoration. | Manages keyboard focus trap while `AuthModal` is open over Pause Screen. | Imported by `Modal.jsx`. |
| `src/components/common/ToggleSwitch.jsx` | **Essential** | Accessible `role="switch"` toggle component. | Renders every boolean toggle in Pause -> `Settings`. | Imported by `SettingsView.jsx`. Styled by `.lv-toggle*` in `components.css`. |
| `src/components/common/LazyChunkBoundary.jsx` | **Essential** | React ErrorBoundary for dynamic `React.lazy` chunks with retry and custom fallback support. | Wraps lazy-loaded `PauseScreen` in `App.jsx` with a custom `"GAME PAUSED"` fallback screen (`Retry`, `Main Menu`, `Resume`). | Used in `App.jsx:2924–2966`. |
| `src/components/layout/GameShell.jsx` | **Supporting** | Top-level viewport container shell (`<div className="lv-shell">`). | Houses both `MazeViewport3D` and the `PauseScreen` overlay sibling. | Rendered by `App.jsx`. |

---

## 4. App Orchestration, Viewport Bridge & Runtime Hooks (7 Files)

| Original Source Path | Classification | Purpose | Why Required for Pause Screen | Key Imports & Relationships |
|---|---|---|---|---|
| `src/App.jsx` | **Essential** | Root game state orchestrator owning `isPauseOpen`, keyboard `pause` keybinding handler, modal/control/audio gate expressions, `PauseMenuAmbienceController` lifecycle, `visibilitychange` handling, timer/ability/autosave gating, and all Pause action callbacks. | Single source of truth for Pause activation, state lifecycle, and system coordination. | Lazy-imports `PauseScreen.jsx`; imports `PauseMenuAmbienceController.js`, `sharedAudioContext.js`, `useRunTimer.js`, `useCloudSettingsSync.js`, `unsavedProgress.js`, `cloudSaveRestoration.js`, `threeConfig.js`. |
| `src/components/game/MazeViewport3D.jsx` | **Essential** | 3D viewport wrapper bridging React state (`controlsEnabled`, `audioPaused`, `showDiagnosticsModal`) to `MazeSceneEngine.setPaused()`, pointer lock exit, fullscreen exit, and HUD visibility. | Freezes 3D scene/engine/audio, exits pointer lock & fullscreen, and suppresses crosshair/subtitles/wake HUD while paused. | Imports `MazeSceneEngine.js`, `useContinuousInput.js`, `fullscreenController.js`, `viewportPointerCapture.js`, `AudioSubtitlesOverlay.jsx`, `centerCrosshairState.js`. |
| `src/components/game/AudioSubtitlesOverlay.jsx` | **Supporting** | Renders real-time accessibility audio cues from `HorrorAudioEngine`. | Unsubscribes and clears active subtitle queue when `paused={Boolean(audioPaused)}` becomes `true`. | Rendered inside `MazeViewport3D.jsx`. |
| `src/components/game/centerCrosshairState.js` | **Supporting** | Pure visibility/state resolver for the center targeting reticle. | Hides `CenterCrosshair` whenever `isPaused: Boolean(audioPaused)` is `true`. | Imported by `MazeViewport3D.jsx`. |
| `src/hooks/useRunTimer.js` | **Essential** | React hook synchronizing `createRunTimer()` with `isPaused` and `document.visibilitychange`. | Freezes and resumes run elapsed time without drift when Pause opens/closes. | Imports `runTimer.js`. Used by `App.jsx`. |
| `src/hooks/useContinuousInput.js` | **Essential** | Continuous keyboard movement, sprint, flashlight, weapon, and collectible input hook. | Resets all held key states and detaches keyboard listeners when `controlsEnabled` becomes `false` on Pause. | Imports `threeConfig.js`. Used by `MazeViewport3D.jsx`. |
| `src/hooks/useCloudSettingsSync.js` | **Supporting** | Bi-directional localStorage + Firestore settings sync hook with 700 ms debounce and offline retry. | `App.jsx` calls `retryCloudSync()` when Pause opens; persists live edits made inside Pause -> `Settings`. | Imports `persistence.js`, `cloudSettingsService.js`. |

---

## 5. Pause Audio, 3D Engine Pause, Input Controllers & Mechanics (11 Files)

| Original Source Path | Classification | Purpose | Why Required for Pause Screen | Key Imports & Relationships |
|---|---|---|---|---|
| `src/game/three/PauseMenuAmbienceController.js` | **Essential** | Dedicated procedural Web Audio horror ambience synthesizer for the Pause Menu (3 continuous beds, 2-tap echo, 2 sparse irregular event channels, instant 10 ms anti-click start/stop, live `setSettings`). | Produces the entire Pause Screen soundscape; managed exclusively by `App.jsx` while `isPauseMenuActive` is `true`. | Imports `createNoiseBuffer` (`audioSynthesis.js`) and `sharedAudioContext.js`. |
| `src/game/three/sharedAudioContext.js` | **Essential** | Singleton Web Audio `AudioContext` manager (`getOrCreateSharedAudioContext`, `resumeSharedAudioContext`, `suspendSharedAudioContext`, `unlockSharedAudioContextSync`). | Prevents duplicate audio contexts across Start, Gameplay, and Pause; handles tab-hide suspend and tab-show resume while paused. | Imported by `PauseMenuAmbienceController.js`, `HorrorAudioEngine.js`, and `App.jsx`. |
| `src/game/three/audioSynthesis.js` | **Supporting** | Procedural Web Audio primitives including equal-power crossfaded pink-noise generator (`createNoiseBuffer`). | Direct import of `PauseMenuAmbienceController.js` (`createNoiseBuffer(ctx, 4.0)`). | Imported by `PauseMenuAmbienceController.js` and `HorrorAudioEngine.js`. |
| `src/game/three/MazeSceneEngine.js` | **Essential** | Core Three.js gameplay engine implementing `setPaused(paused)`, RAF cancellation/resume, `stepFrame()` freeze, interruption of 6 active hazard-clearing interactions, and static `renderFrame()` on live graphics/FOV changes while paused. | Defines exact visual, physics, enemy, hazard, weapon, and camera behavior during Pause and Resume. | Calls `HorrorAudioEngine.setPaused()`, `HorrorDirector.setPaused()`, `EnvironmentalFurnitureController.setPaused()`. |
| `src/game/three/HorrorAudioEngine.js` | **Essential** | Gameplay Web Audio engine implementing `setPaused(paused)` to silence/halt all gameplay beds, music, enemy/hazard/light/player cues, and subtitles on pause, and enforce post-resume cooldown floors. | Explains exact gameplay audio freeze & resume handoff with `PauseMenuAmbienceController`. | Called by `MazeSceneEngine.setPaused()`. |
| `src/game/three/HorrorDirector.js` | **Essential** | Psychological scare director implementing `setPaused(paused)` to freeze scare timers, restore baseline corridor lighting, and hide/cancel active silhouettes on pause. | Explains exact horror lighting/silhouette behavior when Pause opens. | Called by `MazeSceneEngine.setPaused()`. |
| `src/game/three/threeConfig.js` | **Essential** | Defines `DEFAULT_KEY_BINDINGS.pause = 'p'`, `KEY_BINDING_DEFINITIONS`, `RESERVED_FIXED_KEY_TOKENS`, `resolveInputKeyToken`, `formatKeyTokenLabel`, and audio/camera/graphics defaults. | Source of truth for the Pause keybinding, key token normalization, and Settings defaults. | Imported by `App.jsx`, `SettingsView.jsx`, `useSettingsViewController.js`, `settingsConfig.js`, `AbilitiesContent.jsx`, `useContinuousInput.js`, `persistence.js`. |
| `src/game/three/fullscreenController.js` | **Supporting** | Browser Fullscreen API controller with owned Pointer Lock release. | `MazeViewport3D.jsx` calls `exitFullscreen()` when entering Pause. | Used by `MazeViewport3D.jsx`. |
| `src/game/three/viewportPointerCapture.js` | **Supporting** | Viewport mouse/pointer/wheel controller managing drag-look, RMB aim, LMB fire/interact, and wheel weapon switching. | Clears drag state, releases RMB aim, and ignores all pointer/wheel input when `controlsEnabled === false` during Pause. | Used by `MazeViewport3D.jsx`. |
| `src/game/mechanics/runTimer.js` | **Supporting** | Drift-free timestamp stopwatch (`createRunTimer`) and `formatElapsedTime` (`MM:SS.d`). | Backs `useRunTimer.js` pause/resume math and formats playtime in Pause -> Save/Load slots. | Imported by `useRunTimer.js` and `SaveLoadView.jsx`. |
| `src/game/mechanics/collectiblesConfig.js` | **Supporting** | Canonical definitions, labels, descriptions, durations, and default shortcuts for all 12 collectibles/abilities. | Data source rendered by Pause -> `Abilities` (`AbilitiesContent.jsx`). | Imported by `AbilitiesContent.jsx`, `cloudSaveRestoration.js`, `cloudSaveService.js`. |

---

## 6. Save/Restore, Services, Persistence & Platform Gate (6 Files)

| Original Source Path | Classification | Purpose | Why Required for Pause Screen | Key Imports & Relationships |
|---|---|---|---|---|
| `src/game/engine/unsavedProgress.js` | **Supporting** | Computes deterministic gameplay state fingerprint to detect unsaved progress. | Controls whether Pause -> `Load Game` displays the 3-option Unsaved Progress protection confirmation. | Used by `App.jsx` (`hasUnsavedProgress` prop passed to `PauseScreen` -> `SaveLoadView`). |
| `src/game/engine/cloudSaveRestoration.js` | **Supporting** | Validates cloud save schema and deterministically reconstructs full reducer state from seeds. | Executes when the player restores a slot from Pause -> `Load Game`. | Imports `cloudSaveService.js`, `collectiblesConfig.js`. Used by `App.jsx`. |
| `src/services/cloudSaveService.js` | **Supporting** | Authenticated Firestore CRUD for `players/{uid}/saves/{slotId}` (`autosave` + `slot_1`..`slot_5`) and slot validation/constants. | Directly imported by `SaveLoadView.jsx` for Pause -> `Save Game` & `Load Game`. | Imports `firebase/firestore`, `services/firebase.js` (not copied), `collectiblesConfig.js`. |
| `src/services/cloudSettingsService.js` | **Supporting** | Authenticated Firestore CRUD for `players/{uid}/settings/preferences`. | Directly imported by `useCloudSettingsSync.js` for syncing Pause -> `Settings` edits. | Imports `firebase/firestore`, `services/firebase.js` (not copied), `threeConfig.js`, `persistence.js`. |
| `src/utils/persistence.js` | **Supporting** | LocalStorage settings loader/saver, schema v2 sanitizer, and canonical settings digest. | Persists edits made inside Pause -> `Settings` immediately and backs `useCloudSettingsSync`. | Imports `threeConfig.js`. Used by `App.jsx` and `useCloudSettingsSync.js`. |
| `src/utils/deviceSupport.js` | **Supporting** | Touch-hardware detection & runtime lockout monitor. | Documents why web production has zero mobile/touch pause interactions (all touch devices are blocked on web). | Used by `src/main.jsx`. |

---

## 7. Stylesheets & HTML Entry (8 Files)

| Original Source Path | Classification | Purpose | Why Required for Pause Screen | Key Imports & Relationships |
|---|---|---|---|---|
| `index.html` | **Essential** | Loads Google Fonts (`Space Grotesk` 500/700, `Inter` 400/500/600/700, `JetBrains Mono` 400/600/700). | Authoritative font family & weight source for Pause Screen typography. | Referenced by `tokens.css`. |
| `src/styles/tokens.css` | **Essential** | CSS custom properties: palette, typography, spacing, radii, shadows, transitions, and z-index tiers. | Visual foundation for every Pause component and stylesheet. | Imported by `global.css`. |
| `src/styles/global.css` | **Essential** | Master stylesheet import chain, body defaults, `:focus-visible` ring, and `prefers-reduced-motion` rules. | Controls focus ring and reduced-motion behavior across Pause Screen. | Imports all other stylesheets. |
| `src/styles/components.css` | **Essential** | `.lv-btn*`, `.lv-modal*`, `.lv-toggle*`, `.lv-badge*`, and modal enter animations (`lvFadeIn`, `lvSlideUp`). | Defines exact styling & states for Pause buttons, Settings switches, and AuthModal shell. | Imported by `global.css`. |
| `src/styles/maze.css` | **Essential** | `.lv-start-screen*`, `.lv-start-screen--pause*`, `.lv-start-backdrop`, `.lv-start-container`, `.lv-start-title/subtitle`, `.lv-start-actions--pause`, `.lv-pause-*` (Abilities), and all width/height responsive rules. | Core layout, visual hierarchy, and responsive styling for the Pause Screen (`z-index: 35`). | Imported by `global.css`. |
| `src/styles/settings.css` | **Essential** | `.lv-start-page*`, `.lv-start-screen--pause .lv-start-page*`, `.lv-start-info-*` (How to Play / About), and `.lv-settings-*`. | Defines the embedded sub-page card shell and Settings/Info layouts inside Pause. | Imported by `global.css`. |
| `src/styles/saveLoad.css` | **Essential** | `.lv-saveload*` slot cards, status banners, slot label bar, and inline confirmation dialogs. | Styles Pause -> `Save Game` and `Load Game`. | Imported by `global.css`. |
| `src/styles/auth.css` | **Essential** | `.lv-account-bar--pause` and `.lv-auth-*` form/profile styles. | Styles the Pause Account Status Bar and `AuthModal`. | Imported by `global.css`. |

---

## 8. Supporting Assets (1 File)

| Original Asset Path | Copied Reference Path | Classification | Purpose & Usage |
|---|---|---|---|
| `src/assets/images/start_screen_background_1795627907701.jpg` | `reference/web-pause-screen/source/src/assets/images/start_screen_background_1795627907701.jpg` | **Essential** | Full-bleed atmospheric facility background image rendered on `.lv-start-screen--pause` under `linear-gradient(rgba(5, 7, 11, 0.76), rgba(5, 7, 11, 0.90))`. |

---

## 9. Intentionally Excluded Files

The following categories were deliberately excluded from `reference/web-pause-screen/source/` to keep the reference package clean, focused, and secret-free:

- Environment/secret files (`.env*`, `firebase.json`, `firestore.rules`, `src/services/firebase.js` — Android should integrate with its own Firebase initialization).
- Unrelated 3D geometry builders, enemy/hazard/hiding-spot controllers, maze generation algorithms, Start/Victory/Sandbox-only screens, and touch-gate UI.
- Build artifacts (`dist/`, `node_modules/`), lockfiles, and test files.
