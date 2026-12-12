# THE ABYSS — Android Implementation Handoff (Expo SDK 58 + Three.js 0.187.0)

Practical engineering guide for porting the audited web player, controls, animation, weapon, camera, and interaction systems into **THE ABYSS Android** (**React Native + Expo SDK 58 + `expo-gl` + Three.js `0.187.0`**).

---

## 1. Architecture Strategy: Reuse the Brain, Swap the Adapters

Over **80% of the simulation codebase in `./src/` is framework-agnostic JavaScript + pure Three.js** (`MazeSceneEngine`, `CameraRig`, `PlayerAnimator`, `FirstPersonWeaponRig`, `gridCollision`, `propCollision`, `collectiblePickup`, `wayfinder`, all 8 hiding controllers, all 10 hazard controllers, and `gameReducer`).

**Do NOT rewrite movement math, raycast convergence, or procedural animation curves from scratch.** Instead, port the simulation core and replace only the 4 browser-coupled boundary layers:

| Boundary Layer | Web Implementation | Android Replacement (Expo SDK 58) |
| :--- | :--- | :--- |
| **Rendering Surface** | `HTMLDivElement` + `THREE.WebGLRenderer` in `MazeSceneEngine` | `expo-gl` `<GLView onContextCreate={...} />` -> pass `gl` context + `drawingBufferWidth/Height` to `new THREE.WebGLRenderer({ context: gl, canvas: { width, height, style: {}, addEventListener: () => {}, removeEventListener: () => {} } })` and call `gl.endFrameEXP()` at the end of each render frame |
| **Continuous Axis Input** | `useContinuousInput.js` (DOM `keydown`/`keyup`) | Mutable ref `touchInputRef.current = { forward, strafe, sprint }` fed by the Virtual Thumbstick (`setInputSource(() => touchInputRef.current)`) |
| **Look & Actions** | `viewportPointerCapture.js` + `MazeViewport3D` keydown | Right-side GestureDetector / multi-touch PanResponder calling `engine.applyLookDelta(yawDelta, pitchDelta)`, plus React Native `<Pressable>` buttons calling `handlePrimaryAction`, `handleSecondaryAction`, `fireFlare`, `setWeaponAiming`, `startFlareReload`, `toggleWeaponSlot`, `toggleFlashlight`, `toggleCameraMode`, `cycleCameraDistance` |
| **Audio & Persistence** | Web Audio API (`audioSynthesis.js`, `playerVocalSystem.js`) + `localStorage` | Swap `AudioContext` sound triggers to `expo-av` / `expo-audio` / `react-native-audio-api` (keep cue method signatures on `HorrorAudioEngine` & `playerVocalSystem` identical!); swap `localStorage` for `AsyncStorage` |

---

## 2. Critical `expo-gl` & Three.js `0.187.0` Porting Rules

1. **Procedural Textures (`playerTextures.js`, `mazeSurfaceTextures.js`)**:
   - `expo-gl` does **not** have `document.createElement('canvas').getContext('2d')`!
   - Refactor texture builders in `playerTextures.js` to write RGBA pixels into a `Uint8Array(w * h * 4)` and return `new THREE.DataTexture(data, w, h, THREE.RGBAFormat)` (calling `tex.needsUpdate = true`) instead of `THREE.CanvasTexture`.
2. **Renderer & Canvas Measurements inside `MazeSceneEngine`**:
   - In `MazeSceneEngine.constructor` & `resize()`, replace `canvasHost.clientWidth` / `getBoundingClientRect()` with explicit logical layout dimensions `(width, height, pixelRatio)` passed from `GLView.onLayout`.
   - Disable or guard `RoomEnvironment` PMREM / `domElement` append calls if any `document` reference appears during initialization (`_syncEnvironmentMap` already has a `try/catch`, which is safe, or use a lightweight hemisphere/ambient fallback on mobile GPU budgets).
3. **60 FPS Zero-Re-Render Loop (Ref-Driven Bridge)**:
   - Never drive thumbstick coordinates, camera yaw/pitch, stamina/battery bars, or crosshair updates through `useState` at 60 Hz!
   - Mirror `MazeViewport3D.jsx`'s architecture:
     - Store `inputRef`, `hudMeterRefs` (Animated.Value or direct `setNativeProps` for stamina/battery/reload arcs), and `lastSnapshotSig` in refs.
     - Only push React state updates (`setHudPromptState`) when **discrete strings/booleans change** (e.g., crosshair mode switches `NORMAL -> CAN_INTERACT`, ammo count changes, `isHidingActive` flips, or weapon state transitions `READY -> RELOADING`).
4. **Minimap Rendering on Android**:
   - Keep `src/game/mechanics/minimap.js` (`createExplorationState`, `revealAroundCell`, `applyMinimapRevealEffects`, `buildMinimapSnapshot`) and `src/game/mechanics/wayfinder.js` 100% unchanged; rewrite only `renderMinimapCanvas()` onto `react-native-svg` or `@shopify/react-native-skia`.

---

## 3. Step-by-Step Implementation Checklist for Android

1. **Bootstrap Simulation Core**: Copy the Layer 2 + Layer 3 JS files from `./src/` into the Android repo (`src/game/...`). Stub `window`/`document` reads inside `MazeSceneEngine.js` constructor (`isSoftwareGl`, `resize`, `_createRendererInstance`) cleanly behind a platform adapter interface.
2. **Adapter 1 — `GLView` Renderer Host**: Initialize `THREE.WebGLRenderer({ canvas, context: gl })` inside `onContextCreate`, drive the `requestAnimationFrame` loop calling `engine.stepFrame(dt)` + `renderer.render(scene, camera)` + `gl.endFrameEXP()`.
3. **Adapter 2 — Multi-Touch Input Router**:
   - Build `<TouchControlsLayer>` with two independent `GestureDetector` / raw `onTouchStart`/`Move`/`End` handlers tracked by `identifier`:
     - Left stick updates `touchInputRef.current` (`forward`, `strafe`, `sprint`) respecting the `0.14` deadzone and `0.82` sprint threshold.
     - Look pad invokes `engine.applyLookDelta(...)` on `touchMove` using `sensitivity * 0.0022 * (isAiming ? 0.68 : 1.0)`.
4. **Adapter 3 — Contextual Action HUD**:
   - Poll `engine.getWeaponState()`, `engine.getStealthState()`, and `centerCrosshairState` state-transition callbacks from `MazeSceneEngine`.
   - Bind Primary, Secondary/Exit, ADS (press-in/out), Reload, Slot Toggle, Flashlight, Camera Toggle/Distance, Minimap Tap (Wayfinder), Pause, and Inventory Abilities (`Q/T/F/E`) to their exact `MazeSceneEngine` / `gameReducer` calls.
5. **Adapter 4 — Audio & Haptics**:
   - Map `playerVocalSystem` footsteps/breath, weapon click/fire/reload cues, and hazard/hiding alerts to `expo-audio` / `expo-haptics` (optional subtle impact pulse on Flare fire, Reload commit at `0.70`, and damage hit when `touchHaptics` is enabled).

---

## 4. Known Pitfalls & Edge Cases to Guard Against

| Pitfall | Cause in Web Engine | How to Prevent on Android |
| :--- | :--- | :--- |
| **Sticky Sprint or Stuck Movement on Modal/Interruption** | Moving finger off screen or Android notification shade blurs touch events | Handle `onTouchCancel`, `AppState.addEventListener('change', background/inactive)`, and `controlsEnabled === false` by immediately calling `resetTouchInputs()` (`forward: 0, strafe: 0, sprint: false`) AND releasing `setWeaponAiming(false)`! |
| **Accidental Hazard Abort on Touch Resting** | Any non-zero axis (`forward != 0` or `strafe != 0`) or `sprint: true` aborts single-spot hazard repairs (`SteamRepair`, `FloorGrate`, etc.) | Enforce the **`0.14` inner radial deadzone** strictly on the thumbstick before setting non-zero `forward`/`strafe`, and never emit `sprint: true` inside the deadzone. |
| **Hiding Spot Flashlight Exposure Trap** | Flashlight stays ON across hiding entry, draining stealth `exposure` at `0.45/s` | Do **not** auto-turn-off flashlight silently (web leaves it to player skill/tension); instead, display an unmistakable pulsing `"LIGHT LEAK — TAP TO TURN OFF"` alert on the HUD Flashlight button whenever `stealthState.flashlightLeak === true`. |
| **Flare Gun Forgotten Holstered After Hiding / Rubble** | Web engine force-holsters on block and **never auto-redraws** when unblocked | Preserve exact parity (never auto-redraw, which prevents accidental shots when pressing Interact!), and keep the Flare Gun slot toggle button clearly visible with loaded pip indicator so tapping draws it in `0.22s`. |
| **Point-Blank Wall Shot Tunneling** | Muzzle sits forward of camera/eye | Always invoke `engine.fireFlare()` unmodified — it already executes the `[eyePos -> muzzleAnchor]` point-blank sweep before spawning the projectile. |
| **Android `BackHandler` vs Pause State** | Desktop uses `KeyP` and `Escape` separately | Map Android hardware Back button during gameplay to `TOGGLE_PAUSE` (mirroring `KeyP`'s `!hasWon && !isGameOver && !isArrivalLocked` guard), and if Pause/Settings modal is already open, close it cleanly. |
