# THE ABYSS — Android (Expo React Native JSX) Pause Screen Implementation Guide

> **Purpose**: Reference blueprint for translating the audited web Pause Screen (`reference/web-pause-screen/source/`) into a separate **Expo React Native (JSX)** Android application while preserving exact visual identity, state invariants, and gameplay integration.  
> **Scope**: Guide only — do not modify web production code; integrate with existing Android gameplay, Firebase Auth, Firestore saves, settings, and audio systems rather than replacing them.

---

## 1. Architectural Translation Overview

On the web, `PauseScreen` is a fixed full-screen overlay (`z-index: 35`) mounted as a sibling above `MazeViewport3D` inside `App.jsx`, while the active gameplay session remains mounted and frozen in memory underneath.

In **Expo React Native JSX**, reproduce this exact overlay architecture:

- **Do NOT navigate away from the Gameplay Screen via React Navigation stack replacement** (which would risk unmounting the GL/Three.js scene or losing live engine state).
- Instead, render `PauseScreen` as an **absolute full-screen overlay** (`StyleSheet.absoluteFillObject`, `zIndex: 35`, `elevation: 35`) inside the active Gameplay container (or as a transparent/full-screen React Native `<Modal visible={isPauseOpen} animationType="none" statusBarTranslucent />` layered above the HUD).
- Keep the existing `key={isPauseOpen ? 'open' : 'closed'}` (or reset `activeView` to `'menu'` and close `AuthModal` inside `useEffect` whenever `isOpen` changes to `false`) so reopening Pause always starts cleanly on the main Pause menu.

---

## 2. Component-by-Component Native Equivalents

| Web Component / Primitive | Expo React Native JSX Equivalent | Translation Notes |
|---|---|---|
| `PauseScreen.jsx` (`div.lv-start-screen--pause`) | `ImageBackground` (`source={require('.../start_screen_background_1795627907701.jpg')}`, `resizeMode="cover"`) + `LinearGradient` (`expo-linear-gradient`) scrim + `SafeAreaView` (`react-native-safe-area-context`) | Exact gradient scrim: `['rgba(5, 7, 11, 0.76)', 'rgba(5, 7, 11, 0.90)']`. Layer a subtle radial glow SVG (`react-native-svg`) or soft translucent crimson/emerald overlay behind content to mirror `.lv-start-backdrop`. |
| `AccountStatusBar.jsx` (`placement="pause"`) | `View` row (`flexDirection: 'row'`, `justifyContent: 'space-between'`) | Shown **only** when `activeView === 'menu'`. Wire directly into existing Android Auth context (`useAuth`). Use `expo-blur` (`BlurView`) or translucent `#0c1018` (`rgba(12, 16, 24, 0.86)`) fallback for reliable Android performance. |
| `Button.jsx` (`.lv-btn--primary / secondary / ghost / danger`) | Custom `Pressable` component | Preserve variants, `6px` border radius, `translateY: 2` pressed feedback (`pressed && { transform: [{ translateY: 2 }] }`), disabled opacity `0.45`, and minimum 44–50 dp touch targets (`minHeight: 48` standard, `40–44` on compact landscape). |
| Pause Action Grid (`.lv-start-actions--pause`) | `View` with `flexDirection: 'row'`, `flexWrap: 'wrap'`, `gap: 12` (or 2-column row helper) | At width `>= 480 dp` (all landscape phones & tablets): 2 equal columns (`width: '48%'` / `flexBasis: '48%'`) with `Resume` (`primary`) spanning full width (`width: '100%'`). At narrow portrait `< 480 dp`: 1 column (`width: '100%'`). |
| Sub-Page Shell (`.lv-start-page` / `__inner`) | `View` card (`maxWidth: 960`, `flex: 1`, `borderRadius: 14`) with fixed Header (`Title`, `Subtitle`, `Back` `Pressable`) + scrollable `ScrollView` body | Respect `SafeAreaView` insets (notches, camera cutouts, gesture bar). Disable `Back` while `isSaveLoadBusy === true`. |
| `SaveLoadView.jsx` | Existing Android Cloud Save/Load screen/panel adapted for `mode="save" | "load"` & `context="pause"` | Preserve strict isolation of `autosave` vs Manual Slots 1–5, 64-char optional label, inline Overwrite confirm, inline Delete confirm, and the **3-option Unsaved Progress confirm** (`Save Game`, `Load Without Saving`, `Cancel`). Wrap inputs in `KeyboardAvoidingView`. |
| `SettingsView.jsx` + `ToggleSwitch.jsx` | Existing Android Settings panel (`isEmbedded={true}`, `showFooterBack={false}`) + React Native `Switch` / custom pill `Pressable` + `@react-native-community/slider` | **Omit desktop-only controls** (Mouse Sensitivity, Pointer Lock, Keyboard Rebind Table) unless Android supports external keyboards; retain Audio sliders/toggles, Touch Look Sensitivity, Invert Y, Touch Haptics, Graphics quality/fog/particles/high-contrast, FOV, Camera Mode, Horror Intensity, Visual Scares, Reduced Motion, Wayfinder, Cloud Autosave, and `Reset Defaults`. |
| `AbilitiesContent.jsx` | `View` counters (Keys & Soul Shards) + responsive 1/2/3-column `View` card grid inside `ScrollView` | Reuse `collectiblesConfig.js` data directly. Replace desktop hotkey badges (`Q`/`T`/`F`/`E`) with Android touch ability slot indicators or hide keyboard badges on touch-only mode. Use `react-native-svg` for the inline eye/ability glyphs. |
| `HowToPlayContent.jsx` | `ScrollView` of `.lv-start-info-section` cards | **Update desktop control copy** (WASD, Mouse, Pointer Lock, `P`/`Escape`) to document Android touch controls, HUD Pause button, and Android Back button. |
| `AboutContent.jsx` | `ScrollView` of `.lv-start-info-section` cards | Copy text verbatim; update platform credit if desired. |
| `AuthModal.jsx` + `Modal.jsx` | React Native `<Modal transparent animationType="fade">` (or absolute overlay at `zIndex: 50`) + `KeyboardAvoidingView` | Keep `isLaunchGate={false}` so closing returns cleanly to Pause menu without discarding the paused run. Wire to existing Android Firebase Auth provider. |

---

## 3. Web-Specific Features Requiring Native Android Replacements

| Web Mechanism | Why It Cannot Be Ported Directly | Native Android Replacement |
|---|---|---|
| **Keyboard-Only Pause Trigger (`P` key)** | Web blocks touch devices (`deviceSupport.js`) and has **no HUD Pause button**. | 1. **Add an always-accessible HUD Pause button** (top-right or top-left corner, `>= 44x44 dp` hit slop) visible during active gameplay (`!hasWon && !isGameOver && !isArrivalLocked && !isPauseOpen`).<br>2. **Wire Android hardware/gesture Back button** via `BackHandler.addEventListener('hardwareBackPress', ...)` to open Pause during gameplay, navigate back through Pause layers when paused, and resume from Pause menu. |
| **`Escape` Key Layer Stack (`PauseScreen.jsx` + `modalEscape.js`)** | Android uses system Back gesture / hardware Back button instead of `Escape`. | Replicate the exact **6-level priority chain** inside `BackHandler` (return `true` to consume event):<br>1. If `AuthModal` is open -> close `AuthModal`.<br>2. If `SaveLoadView` inline confirm dialog (Overwrite / Unsaved / Delete) is open -> dismiss confirm.<br>3. If `isSaveLoadBusy === true` -> ignore (block back while Firestore I/O is active).<br>4. If `activeView !== 'menu'` -> `setActiveView('menu')`.<br>5. If `activeView === 'menu'` -> call `onResume()`.<br>6. During active gameplay (not paused, not arrival-locked, not won/game-over) -> open Pause (`setIsPauseOpen(true)`). |
| **Pointer Lock & Fullscreen API (`fullscreenController.js`, `viewportPointerCapture.js`)** | No Pointer Lock API on Android; Android uses immersive sticky status/navigation bars + multi-touch virtual joystick / look pad. | On pause: immediately cancel all active multi-touch gestures (joystick vector -> `{0, 0}`, look drag cleared, sprint/aim buttons released, `setWeaponAiming(false)`), disable touch HUD input layer (`pointerEvents="none"`), and optionally keep immersive mode stable (`expo-status-bar` / `expo-navigation-bar`) to prevent jarring layout jumps. |
| **`document.visibilitychange` / `window.blur` (`App.jsx:666–705`)** | React Native uses `AppState` instead of DOM `visibilitychange`. | Subscribe to `AppState.addEventListener('change', nextState)`:<br>• **When backgrounding (`'background'` or `'inactive'`) during active gameplay**: **Auto-pause gameplay** (recommended Android mobile safeguard — call `setIsPauseOpen(true)` if `!hasWon && !isGameOver && !isArrivalLocked`), stop Pause ambience & gameplay audio, pause timer, and flush pending settings sync.<br>• **When backgrounding while already paused**: stop Pause ambience immediately and keep `isPauseOpen === true`.<br>• **When returning to `'active'` while paused**: keep `isPauseOpen === true` (never auto-resume gameplay), restart Pause ambience, and call `retryCloudSync()`. |
| **Procedural Web Audio `PauseMenuAmbienceController.js`** | React Native JS runtime lacks browser `AudioContext` / Web Audio DSP nodes. | **Recommended Native Strategy**:<br>• **Option A (Best Performance & Battery — Recommended)**: Pre-render the procedural Pause soundscape offline (or capture from web) into:<br>  1. One seamless looping stereo bed (`pause_ambience_bed.ogg`, 30–60 s loop combining the F#/C# sub-pressure drone + duct/shaft airflow + minor-second tension + vault echo), and<br>  2. 7 short mono/stereo one-shot clips (`metallic_knock`, `rusty_scrape`, `structural_groan`, `pipe_surge`, `breath_whisper`, `reversed_swell`, `dissonant_shimmer`) triggered by two JS `setTimeout` schedulers using the exact web intervals (Industrial: first `2.2–4.8 s`, next `6.5–15.0 s`; Psychological: first `4.5–9.0 s`, next `11.0–24.0 s`; max 2 concurrent total, 1 per channel).<br>• Play via existing Android audio library (`expo-audio` / `expo-av` / `react-native-sound`).<br>• Apply the exact web gain formula live when Settings change: `volume = muted ? 0 : clamp(master, 0, 1) * clamp(ambience, 0, 1) * 0.80`.<br>• Start immediately on Pause (`<= 10 ms` anti-click ramp or instant play) and stop/unload timers synchronously on Resume/Unmount to prevent leaks across rapid Pause -> Resume -> Pause toggles. |
| **Web Fonts (`index.html` Google Fonts)** | React Native loads bundled `.ttf`/`.otf` fonts via `expo-font`. | Bundle `@expo-google-fonts/space-grotesk` (500, 700), `@expo-google-fonts/inter` (400, 500, 600, 700), and `@expo-google-fonts/jetbrains-mono` (400, 600, 700). Note: use `SpaceGrotesk_700Bold` for `.lv-start-title` (do not set `fontWeight: '800'` on Android as it can fall back to system font when weight 800 is absent). |
| **CSS `backdrop-filter: blur(...)`** | Android `BlurView` can be heavy over WebGL/GLView surfaces. | Because Pause root already uses a full-bleed `ImageBackground` + dark gradient (`0.76 -> 0.90` opacity), solid/translucent dark surfaces (`rgba(12, 16, 24, 0.88)` for sub-page card, `rgba(12, 16, 24, 0.82)` for Account bar, `rgba(18, 24, 36, 0.90)` for secondary buttons) match the web look cleanly without GPU blur overhead. |

---

## 4. Behaviors That Must Remain Identical to Web

1. **Complete Simulation Freeze**: `isPaused = true` halts the GL render/simulation loop (`requestAnimationFrame` cancelled, `stepFrame()` early-returns), freezes enemies, hazards, weapon reload/draw/aim, camera pose, and `HorrorDirector`.
2. **Active Hazard-Clearing Interruption**: Entering Pause immediately interrupts any in-progress hazard interaction (Electrical Wiring, Floor Grate, Wall Collapse, Water Tank, Suspended Machinery, Ventilation Duct) with `reason: 'paused'` and resets player animation state so resuming never leaves stuck animations.
3. **Zero-Drift Run Timer & Frozen Ability Cooldowns**: Stopwatch commits elapsed ms up to the exact pause timestamp and stops ticking; timed collectibles/abilities (`Phantom Veil`, `Time Fragment`, `Watcher's Eye`, `Spirit Lantern`, `Spectral Compass`, `Echo Reveal`) stop counting down; Cloud Autosave is completely gated off while paused.
4. **Audio Handoff & Resume Safety Floors**: Gameplay audio silences/pauses immediately on Pause open (including active enemy/director/light/player cues and subtitles); Pause ambience starts immediately; on Resume, Pause ambience stops immediately and gameplay audio enforces the `4.0 s` ambient / `2.5 s` thunder resume cooldown floor.
5. **Delta-Time Spike Protection on Resume**: Reset `_lastTimestamp = performance.now()` upon unpausing and clamp `delta <= 0.05 s` so long pauses never teleport enemies or drain battery/health in one frame.
6. **Live Settings Application While Paused**: Changing audio sliders/mute immediately updates Pause ambience gain; changing FOV, camera mode, graphics quality, fog, particles, or high contrast immediately updates the engine and renders a single static frame behind the Pause screen; settings save locally and debounce-sync (`700 ms`) to Firestore when authenticated.
7. **Cloud Settings Retry on Pause Open**: Opening Pause triggers `retryCloudSync()` to recover any previously offline/dirty settings.
8. **Unsaved Progress Protection on Load**: Loading a cloud save from Pause -> `Load Game` checks `hasUnsavedSessionProgress()` (`unsavedProgress.js`) and presents the exact 3 options (`Save Game`, `Load Without Saving`, `Cancel`) when meaningful unsaved progress exists.
9. **Strict Busy Locking**: While a Firestore save, load, or delete request is in flight (`isSaveLoadBusy === true`), disable `Back`, `BackHandler`, and Pause toggle so partial transitions cannot occur.
10. **Exact Action Set & Ordering**:
    - Standard mode: `Save Game`, `Load Game`, `Abilities`, `Settings`, `How to Play`, `About / Credits`, `Restart`, `Main Menu`, and full-width primary `Resume`.
    - Sandbox mode (if enabled on Android): `Restart (Same Seed)`, `Restart (New Seed)`, `Sandbox Config` alongside the standard buttons.
11. **Gate Conditions**: Pause cannot open during Arrival Lock / Spawn Sequence, Victory, Game Over, or Extraction; any of those transitions (plus Restart, Main Menu, Cloud Save Restore) deterministically forces `isPauseOpen = false`.

---

## 5. Exact Visual Design Tokens for React Native `StyleSheet`

```js
export const PAUSE_THEME = {
  bgCanvas: '#05070b',
  bgSurface: '#0c1018',
  bgSurfaceElevated: '#121824',
  bgSurfaceSubtle: '#080b11',
  scrimTop: 'rgba(5, 7, 11, 0.76)',
  scrimBottom: 'rgba(5, 7, 11, 0.90)',
  cardSurface: 'rgba(12, 16, 24, 0.88)',
  accountBarSurface: 'rgba(12, 16, 24, 0.82)',
  secondaryBtnBg: 'rgba(18, 24, 36, 0.88)',
  secondaryBtnPressed: '#1a2233',
  borderSubtle: '#1e283b',
  borderStrong: '#2e3d57',
  borderStrongHover: '#435578',
  textPrimary: '#edf2fa',
  textSecondary: '#94a3b8',
  textMuted: '#64748b',
  accentPrimary: '#e11d48',
  accentPrimaryBorder: '#f43f5e',
  accentPrimaryPressed: '#be123c',
  accentPrimaryGlow: 'rgba(225, 29, 72, 0.35)',
  accentCyan: '#22d3ee',
  accentEmerald: '#10b981',
  accentAmber: '#f59e0b',
  accentDanger: '#ef4444',
  dangerSoftBg: 'rgba(239, 68, 68, 0.16)',
  dangerSoftText: '#fca5a5',
  radiusSm: 4,
  radiusMd: 6,
  radiusLg: 10,
  radiusXl: 14,
  zIndexPause: 35,
  zIndexModalBackdrop: 40,
  zIndexModal: 50,
}
```

### Android Responsive Layout Rules (`useWindowDimensions()`)
Mirror the web's width AND height breakpoints (especially critical because Android phones in **landscape** have `height <= 420 dp`):
- **Columns**: `width >= 480` -> 2-column button grid with `Resume` spanning full width; `width < 480` -> 1-column stack.
- **Compact Landscape Mode (`height <= 500 dp`)**:
  - Wrap the main Pause menu container in a `ScrollView` (`contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', alignItems: 'center' }}`) so no button is ever clipped on short landscape screens (`360–412 dp` height).
  - Compact header: Title `24–28 sp` (`letterSpacing: 3`), Subtitle `12 sp`, container gap `10 dp`, button `minHeight: 40 dp`, grid gap `8 dp`.
- **Standard Portrait / Tablet (`height > 600 dp`)**:
  - Title `34–42 sp`, Subtitle `14 sp`, container gap `18–24 dp`, button `minHeight: 48–50 dp`, grid gap `12 dp`, container `maxWidth: 720` (menu) / `960` (sub-page).

---

## 6. Integrating With Existing Android Systems (Do Not Replace)

When implementing the Pause Screen inside the native Android project, **connect to the existing Android subsystems** via props/callbacks (just as `App.jsx` injects callbacks into `PauseScreen.jsx`):

1. **Existing Android 3D / GL Engine**: Call the existing engine's pause/resume method (`engine.setPaused(true/false)`), weapon aim release, and single-frame re-render hook on graphics/FOV edits. Do **not** fork or replace the Android 3D renderer.
2. **Existing Android Touch Input & HUD**: Pass `controlsEnabled` and `audioPaused` into the existing touch HUD controller to freeze joystick/look inputs and hide crosshair, subtitles, and enemy wake notices while paused. Add only the HUD Pause button trigger.
3. **Existing Android Audio Engine**: Pause gameplay ambience/SFX/music via the existing Android audio manager and wire `PauseMenuAmbienceController` (native port) to the existing audio settings (`muted`, `master`, `ambience`).
4. **Existing Android Firebase Auth & Cloud Saves**: Reuse the Android app's existing `AuthContext`, `cloudSaveService`, `cloudSaveRestoration`, `unsavedProgress`, and `useCloudSettingsSync` modules — Firestore document paths (`players/{uid}/saves/{slotId}` and `players/{uid}/settings/preferences`) and schemas are shared across web and Android.
5. **Existing Android Run Timer & Ability Loop**: Gate the existing Android stopwatch and ability tick interval using the same `isAnyModalOpen` / `isPauseMenuActive` boolean derivations from `App.jsx:611–629`.
