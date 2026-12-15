# Android Porting Requirements (Expo SDK 58 + React Native + JavaScript/JSX + Imperative Three.js via `expo-gl`)

Target-architecture guide for reproducing THE ABYSS hiding-spot system identically in the Android mobile application using **Expo SDK 58**, **React Native**, **JavaScript / JSX**, and **imperative Three.js rendering onto `expo-gl` (`GLView`)**.

---

## 1. Directly Portable Pure JavaScript Modules (Drop-In Candidates)

Because the Android project uses pure JavaScript (`ES modules`) and imperative `three`, the following web modules have **zero DOM, CSS, or browser dependencies** and should be ported verbatim (retaining exact math, constants, and PRNG seeds):

1. `src/game/mechanics/hidingConfig.js` — Copy verbatim (retains identical 8 spot types, `HIDING_SPOT_CONFIG`, durations, `warningRatio`, `closeDiscoveryRadius`, `triggerRadius`, `cameraPose`, subtitles, and OBB `colliderSpec`).
2. `src/game/mechanics/levelProgression.js` — Copy hiding selection/allocation/capacity functions verbatim (`selectHidingSpotTypesForLevel`, `allocateHidingSpotQuantitiesForLevel`, `coordinateHazardAndHidingCapacity`) so seeded campaign runs spawn the exact same spots on Android and Web.
3. `src/game/generation/hidingSpotPlacement.js` & `placementCoexistence.js` — Copy verbatim (including `resolveFloorHatchCutouts` for `1.12m × 1.12m` pit openings and `validateHidingSpotManualPlacement`).
4. `src/game/world/propCollision.js`, `gridCollision.js`, `worldCoords.js` — Pure math; copy `enemyOnly` collider filtering and `OPEN_OR_LOW_VISION_PROP_TYPES` (`hiding_elevated_platform`, `hiding_pipe_crawlspace`) verbatim.
5. `src/game/three/HidingSpotManager.js` & `HidingSpotAgent.js` — Pure JS + Three.js orchestration; zero DOM calls!
6. `src/game/three/buildHidingSpots.js` — Pure imperative Three.js procedural `BoxGeometry` / `CylinderGeometry` / `MeshStandardMaterial` builders + `sharedResources.js` pooling!
7. **All 8 Dedicated Controllers (`*HidingController.js`)** — Pure JS + imperative Three.js math (`MetalCupboard`, `ElevatedPlatform`, `PipeCrawlspace`, `Machinery`, `WallAlcove`, `HeavyCurtains`, `FloorHatch`, `StorageShelves`).
8. `PlayerAnimator.js`, `CameraRig.js`, `EnemyAgent.js`, `highContrastOutlines.js` — Pure imperative Three.js logic; port all 8 `PlayerAnimator` skeletal channels (including `epBarLock` 2-link IK and `fpHidingCalib`), `CameraRig` yaw/pitch clamps + 3P interior front-cutaway poses, and `EnemyAgent` perception checks verbatim.

---

## 2. Mobile Rendering Adjustments on `expo-gl`

1. **Imperative WebGL Context (`GLView` `onContextCreate(gl)`)**:
   - Bind `THREE.WebGLRenderer({ canvas, context: gl, ... })` inside `GLView` and call `gl.endFrameEXP()` at the end of each `requestAnimationFrame` render tick.
   - Maintain a strict WebGL frame/context lifecycle: ensure `disposeHidingSpotMesh` and `disposeHidingSpotPools()` run inside cleanup hooks (`useEffect` unmount / level unload) so GPU buffers never leak across runs on Android.
2. **Cutaway Opacity & Transparent Sorting (`depthWrite`)**:
   - OpenGL ES 3.0 mobile GPUs inside `expo-gl` strictly follow `material.transparent = opacity < 0.999` and `material.depthWrite = opacity >= 0.98` already implemented in `buildHidingSpots.js`—preserve these exact flags for 3P locker doors, compressor hatches, floor hatch lids (`0.28`), storage tarp flaps, and vinyl curtains (`0.18`).
3. **Shadow Map Budget & Quality Scaling**:
   - Retain `syncHidingSpotQuality(qualityPreset)` and `NO_SHADOW_PART_PREFIXES` to skip shadow casting on trim, indicator strips, louvers, and interior liners on mobile GPUs.
4. **Adaptive Vertical FOV on Portrait / Narrow Viewports**:
   - Preserve `resolveAspectAwareVerticalFov` from `threeConfig.js` so narrow phone viewports in landscape/portrait never clip 1P interior frames inside tight lockers (`metal_cupboard`) or turbine bays (`machinery_hiding`).

---

## 3. Touch / Gesture Input & Mobile HUD Replacement (React Native JSX)

Desktop mouse buttons and keyboard bindings in `viewportPointerCapture.js` and `MazeViewport3D.jsx` must be replaced with native React Native UI & touch controls triggering the **exact same engine entry points** (`engine.interact()`, `engine.handleSecondaryAction()`, `engine.toggleFlashlight()`, `engine.applyLookDelta(dx, dy)`):

1. **Context-Sensitive Interact / Exit Button**:
   - When `stealthState.canInteract && !stealthState.isHiding`: render a prominent HUD action button labeled with `stealthState.nearbyInteractableLabel` (`"Hide in Metal Locker"`, `"Climb Elevated Platform"`, etc.) that calls `engine.interact()`. Note that on touchscreens, Flare Gun draw state can use a separate **Fire Flare** button rather than forcing weapon holstering just to tap the **Hide** button—or mirror Empty Hands gating cleanly via UX design while calling `engine.interact()`.
   - When `stealthState.isHiding`: swap the action button to an unmistakable **Exit Cover** button (`stealthState.nearbyInteractableLabel`) calling `engine.handleSecondaryAction()`.
2. **Camera Look-Around While Hidden**:
   - Route touch-drag deltas across the viewport directly into `engine.applyLookDelta(dx, dy)`, which automatically passes through `CameraRig._clampHidingAngles` (`yawHalfArc`, `minPitch`, `maxPitch`), enforcing identical locker/crawlspace/alcove look arcs and unrestricted 360° look on `elevated_platform` and `floor_hatch`.
3. **Flashlight Toggle (`L` Equivalent)**:
   - Keep the Flashlight toggle button accessible while `stealthState.isHiding` is `true` so mobile players can immediately extinguish leaked beams (`hidingFlashlightLeak`) and stop `exposure` gain.
4. **React Native HUD Overlays**:
   - Port `.maze-hiding-vignette` (full-screen radial border/tint overlay with `pointerEvents="none"`), `.maze-hiding-hud` (`HIDDEN · <Label>` / `COVER BLOWN`, ceiling seconds timer, color-shifting progress meter `#2dd4bf` -> `#f59e0b` -> `#ef4444`, leak/warning banner), and `.maze-hiding-denied-notice` (2.6s warning banner) using standard React Native `<View>` and `<Text>` components driven by `onStealthChange` and `onHidingDenied` callbacks.
   - Hook `AccessibilityInfo.isReduceMotionEnabled()` from `react-native` into `horrorDirector.reducedMotion` / `hidingSpotManager.update()` so snap transitions (`speedRate = 16`) respect Android reduced-motion preferences.

---

## 4. Audio Replacement Strategy (Without Browser Web Audio API)

Android Hermes/JavaScriptCore in Expo SDK 58 does **not** include the browser `AudioContext` / `BiquadFilterNode` synthesizer from `HorrorAudioEngine.js`:
- **Recommended Expo Approach**: Pre-synthesize or author lightweight `.wav`/`.m4a` clips per archetype action (`enter`, `exit`, `warning`, `eject`, plus shared `denied`) and play them through Expo Audio (`expo-av` or `expo-audio`) with distance-based volume attenuation calculated from `worldPos` vs `playerWorldPos`.
- Preserve exact `entrySoundRange`, `exitSoundRange`, and `ejectSoundRange` gameplay sound radii in `HIDING_SPOT_CONFIG` for **AI enemy hearing** (`EnemyAgent`), decoupled cleanly from playback audio volume.
- Retain `HIDING_SPOT_CONFIG[type].subtitles` (`{ enter, exit, warning, eject }`) queued into the Android React Native audio subtitle overlay.
- **Bonus Parity Fix Opportunity**: While porting ambient rain audio, wire `isHiding` into rain lowpass/gain ducking (fixing the unwired `hidden` context gap noted in [AUDIT_FINDINGS_AND_KNOWN_LIMITATIONS.md](AUDIT_FINDINGS_AND_KNOWN_LIMITATIONS.md)).

---

## 5. Checklist for Verified Behavioral Parity on Android

- [ ] Deterministic 4-of-8 hiding spot selection (`hiding-selection:level:...:seed:...`) matches web exactly for identical `(level, seed)`.
- [ ] Floor Hatch spawns cut real `1.12m × 1.12m` holes through maze concrete floor & plinth meshes without Z-fighting.
- [ ] All 8 dedicated hiding controllers lock movement, holster Flare Gun cleanly, update `_motionSample` skeletal channels, and restore grounding on mid-entry Revenant/Phantom attack abort.
- [ ] `enemyOnly` OBB toggling blocks enemies from entering occupied `metal_cupboard` / `machinery_hiding` / `pipe_crawlspace` / `storage_shelves` without trapping the player inside.
- [ ] Flashlight ON while hidden builds exposure immediately at `flashlightExposureRate/s` (`0.42–0.56/s`) and cools at `0.25/s` when switched OFF.
- [ ] Forced eject triggers at `maxDurationSec`, clears spot, applies `1.1s` reenter + `3.5s` compromised cooldown, and alerts enemies inside `ejectSoundRange`.
- [ ] Hiding occupancy is stripped from saved/restored cloud saves; restoring a save spawns the player clear in corridor space.
