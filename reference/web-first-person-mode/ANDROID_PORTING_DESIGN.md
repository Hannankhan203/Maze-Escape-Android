# Android Porting Design Specification (Expo SDK 58 / expo-gl)

> **Scope Distinction**: Everything in this document represents **recommended Android implementation architecture** built to faithfully mirror the verified web behaviors in **THE ABYSS** while fitting cleanly into the existing native **Expo SDK 58 / React Native 0.88.2 / React 19.3 / Three.js 0.187 / expo-gl** codebase (`PlayerController`, `CameraRig`, `NativeSceneSession`, and touch HUD).

---

## 1. Target Android Architecture Mapping

| Web Component | Android Native Target | Porting Strategy |
|---|---|---|
| `CameraRig.js` | Existing native `CameraRig` | Port `_computeFirstPersonEyePosition`, FP XZ lockstep + bounded Y (`24/s`, max `0.035m`), `_fpSettling` (`0.12s`), `0.35s` smoothstep TP↔FP `_transitioning`, `minPitch/maxPitch` (`±Math.PI/2.2`), yaw/pitch orientation handoff on `setMode()`, `resolveAspectAwareVerticalFov`, and `_arrivalPose` / `_hidingCameraOverride` hooks directly into native `CameraRig`. |
| `MazeSceneEngine.js` (visibility + rig glue) | Existing `NativeSceneSession` + `PlayerController` | Add `_cameraVisibilityHandoff` (`0.42m`/`0.40m` hysteresis + `0.15s` fallback), `_setPlayerPresentationMode` (`FULL` vs `FP_EMBODIED`), `_syncFirstPersonHeadVisibility`, `_stepFirstPersonBodyFollow` (`40°` deadzone / `68°` cap), `_syncFlashlightRig` (re-parent spotlight to `camera`), and `FirstPersonWeaponRig` lifecycle without ever rebuilding the maze/scene. |
| `FirstPersonWeaponRig.js` + `buildFlareGun.js` | New native `FirstPersonWeaponRig` module | Reuse web's procedural arm (`playerGeometry.js` `buildArmSegmentGeometries`) + `buildFlareGun` (`0.38` camera-space scale) or defer foreground arms/weapon to Stage 4 behind clean feature gates in `_syncWeaponPresentationVisibility()`. |
| `viewportPointerCapture.js` + `KeyC` | Native React Native Multi-Touch Controller + HUD Toggle | Replace Pointer Lock & `KeyC` with pointer-ID-isolated touch look + an optional live HUD Camera Mode toggle button (`1P / 3P`) AND/OR Settings Gameplay toggle. |
| `localStorage` + Web Firebase | `AsyncStorage` + RN Firebase/Firestore | Persist normalized `settings.gameplay.cameraMode` (`'first-person'` default), `fieldOfView`, `cameraShake`, `touchLookSensitivity`, `invertY` under the exact v2 settings schema; sync `players/{uid}/settings/preferences` if signed in. |

---

## 2. Touch Controls, Gesture Ownership & Non-Breaking Guarantees

> **Critical Android Constraint**: Existing third-person touch gameplay (virtual joystick, sprint, **sprint-to-camera-look handoff**, camera distance controls, and stamina HUD) already works and MUST NOT regress.

### A. Strict Multi-Touch Pointer-ID Isolation
Do **not** use a single shared drag recognizer over the whole screen. Assign explicit `identifier` (`pointerId` / `touch.identifier`) ownership per gesture stream:
1. **Joystick Touch (`joystickTouchId`)**:
   - **Touch-Origin Anchoring Preservation**: When a finger touches down in the left locomotion zone (`x < screenWidth * 0.45`), capture `joystickTouchId` and record its exact `(originX, originY)` at touch-down. All movement vector deltas `(dx, dy)` MUST compute relative to that captured `originX/originY` (never snapping back to center or shifting origin when a second finger touches down on the right look zone!).
2. **Sprint-to-Camera-Look Handoff Preservation**:
   - Keep the existing sprint-to-look handoff untouched: if the sprint button or sprint-drag gesture hands off to continuous camera drag on the same active pointer ID (`sprintLookTouchId`), allow that pointer ID to continue feeding look deltas `(dx, dy)` cleanly into `CameraRig.rotateLook(dx, dy)` in **both** `'first-person'` and `'third-person'` modes!
   - During active FP sprint, look yaw continues rotating `cameraRig._yaw` smoothly so `cameraRig.getMoveAxes()` steers sprint direction effortlessly (thumb steers direction just like desktop mouse+`W+Shift`).
3. **Look Zone Touch (`lookTouchId`)**:
   - Any unclaimed pointer landing in the right camera zone (`x >= screenWidth * 0.45`, excluding HUD buttons like fire, ADS, reload, flashlight, camera toggle) claims `lookTouchId`.
   - Look deltas only read from `touches.find(t => t.identifier === lookTouchId)` (or `sprintLookTouchId` when handoff is active), completely ignoring active `joystickTouchId` movements.
   - Compute frame-stepped pixel deltas `deltaX = t.pageX - lastLookX`, `deltaY = t.pageY - lastLookY`, update `lastLookX/Y`, and feed directly into `applyLookDelta(deltaX, deltaY)` without momentum drift when the finger lifts (zero spin-on-release so aiming stays crisp).

### B. Touch Look Sensitivity Scaling
- Mirror web's `viewportPointerCapture.js` drag formula:
  $$\text{effectiveSens} = \text{controls.touchLookSensitivity} \times 0.0022$$
  Default `touchLookSensitivity = 1.8` yields `0.00396 rad/dp` (~`0.227°/dp`), meaning a comfortable ~`350–400dp` horizontal thumb swipe achieves a fast `~80°–90°` turn in tight labyrinth corridors.
- Apply `controls.invertY` identically: `invertSign = invertY ? 1 : -1`.
- Clamp per-event `(deltaX, deltaY)` spikes (`<= 120dp` per event) to prevent wild camera snaps when Android batches touch frames after garbage collection or app resume.

---

## 3. Aspect Ratio, FOV & Projection Matrix in `expo-gl`

1. **Both Portrait and Landscape Phone Aspect Ratios**:
   - Phones in landscape (`20:9` ≈ `2.22` or `19.5:9` ≈ `2.17`) trigger the **ultrawide damping branch** (`aspect > 1.8`) of `resolveAspectAwareVerticalFov(baseFov, aspect)` (`src/game/three/threeConfig.js:78-90`).
   - Phones in portrait (`9:20` ≈ `0.45`, or split-screen `0.7`) trigger the **narrow expansion branch** (`aspect < 1.5`), smoothly boosting vertical FOV so narrow walls don't create extreme tunnel vision.
   - **Action**: Port `resolveAspectAwareVerticalFov()` verbatim and run it on `GLView` `onLayout` / resize AND whenever ADS zoom or `settings.gameplay.fieldOfView` changes. Never hardcode fixed `fov = 65` without aspect adaptation.
2. **Projection Matrix Update Cost**:
   - Mirror `MazeSceneEngine._syncCameraAimFov()`: only call `camera.updateProjectionMatrix()` when `Math.abs(camera.fov - nextFov) > 1e-3`.
3. **Near Plane Guard (`camera.near = 0.10`)**:
   - Keep `near = 0.10m` and `far = 400m` (`gl` depth buffer on Android is typically `24-bit` or `16-bit`; avoid pushing `near` below `0.10m` so z-fighting on distant corridor floors does not worsen on `16-bit` depth GPUs!).

---

## 4. Camera Switching, Mode Transitions & Stamina HUD

- **Zero Scene Reconstruction**: `NativeSceneSession.setCameraMode(nextMode)` updates `cameraRig.setMode(nextMode)`, triggers `_beginCameraVisibilityHandoff`, and lets the render loop converge over `0.35s`. Never dispose/rebuild the maze, lights, or player rig on toggle.
- **UI Switching Entry Points**:
  1. Add a lightweight, unobtrusive **HUD Camera Toggle button** (respecting multi-touch isolation; icon toggling `1P`/`3P`) so touch players don't need a keyboard `'C'` key.
  2. Optionally also expose `Camera Perspective` (`First-Person` / `Third-Person`) inside Android Settings -> Gameplay tab for clarity (while keeping web's canonical `'first-person'` default).
- **Camera Distance Controls**:
  - When in `'first-person'`, disable/hide the TP distance-cycle button (or queue/update the stored TP preset silently without snapping into TP), and **restore** the user's selected TP distance preset (`Close 2.4m`, `Medium 4.2m`, `Far 6.2m`) when toggling back to `'third-person'`.
- **Stamina HUD**: Remains completely independent of camera perspective; sprint stamina drain/recovery and movement speed (`walkSpeed`, `sprintSpeed`) work identically in FP and TP.

---

## 5. Android Mobile Performance & GPU/GL Considerations

1. **Shadows Disabled in FP (`castShadow = false`)**:
   - In `FP_EMBODIED`, every visible body mesh AND `FirstPersonWeaponRig` sets `castShadow = false`, saving shadow-map render cost and avoiding self-shadow acne centimeters from the eye.
2. **Embodied Body vs. Performance Tiering**:
   - `buildPlayer` + `playerGeometry` merges subparts cleanly (`mergeIndexedGeometries`) into very few draw calls. On low-end Android devices:
     - Pass `qualityPreset: 'low'` or `'medium'` into `FirstPersonWeaponRig` / `buildPlayer` so procedural `DataTexture` resolution drops cleanly via `resolvePlayerTextureQualityPreset()`.
     - **Option for extreme low-end tier**: Keep chest/legs (`FP_EMBODIED`) on standard tier; only omit per-frame `headPivot` matrix traversal (`_shouldShowFirstPersonSeparatedHead` -> simply `head/neck = false` in `FP_EMBODIED`) if CPU skinning/matrix costs spike—because in practice separated head only ever becomes visible at extreme edge angles/animations!
3. **Metro Bundler & `BufferGeometryUtils.js`**:
   - In Expo SDK 58 + Three.js `0.187`, `three/examples/jsm/utils/BufferGeometryUtils.js` works if Metro resolves `.js` extension aliases or package exports cleanly. Test importing `mergeGeometries`; if Metro complains about `three/examples/jsm`, configure `metro.config.js` `resolver.unstable_enablePackageExports = true` or alias `three/addons` / inline `mergeGeometries`.
4. **Flashlight SpotLight Re-Parenting**:
   - Re-parenting `spotlight` and `spotlightTarget` between `camera` and `flashlightRig` touches zero shaders/lights count (same single `SpotLight` instance—zero shader recompilation hitch in `expo-gl`!). Remember to call `camera.add(spotlight)` and `camera.add(spotlightTarget)` once on mode boundary, only updating transforms when needed rather than re-parenting every frame (`MazeSceneEngine._syncFlashlightRig` checks `this.spotlight.parent !== camera`).
5. **Lifecycle & App Backgrounding**:
   - On React Native `AppState` change (`background` / `inactive`), cancel active `lookTouchId`, `joystickTouchId`, `sprintLookTouchId`, pause `_transitioning` / delta spikes (`clamp(delta, 0, 0.05)`), and flush pending `AsyncStorage` settings writes so camera mode changes never drop on app kill.
