# Web Hazards System — Android Stack Compatibility & Limitations

**Target Android Stack:** Expo SDK 58 · React Native 0.88 · JavaScript & JSX only · Three.js 0.187 · Expo GL · Expo Audio · Hermes  
**Source Web Stack (from `package.json`):** React 19 · Vite · Three.js `0.182.0` · Browser WebGL2 · Web Audio API · HTML5 Canvas2D · Pointer Lock API

---

## 1. Module-by-Module Compatibility Matrix

| Classification | Modules | Android Compatibility Assessment |
|---|---|---|
| **Direct Port (Zero Browser APIs — Pure JS / Math)** | `hazardTypes.js`, `hazardPlacement.js`, `hazardProximity.js`, `mazeConfig.js`, `pathfinder.js`, `placementCoexistence.js`, `placementPreferences.js`, `levelProgression.js`, `worldCoords.js`, `gridCollision.js`, `propCollision.js`, `rng.js`, `scoring.js`, `sandboxTopology.js`, `sandboxDiagnostics.js`, `centerCrosshairState.js`, `enemyPlacement.js`, `hidingSpotPlacement.js`, `environmentalPropPlacement.js`, `collectiblesConfig.js`, `flareGunConfig.js`, `hidingConfig.js`, `mazeGenerator.js` | **100% Direct Port on Hermes.** Zero DOM, Canvas, Web Audio, or browser globals. All deterministic math, PRNG, BFS, OBB/Circle collisions, and fairness algorithms run identically under Hermes. |
| **Direct Port with Three.js 0.187 / Expo GL Verification** | `HazardAgent.js`, `HazardManager.js`, `buildHazards.js`, all 10 interaction controllers (`CeilingRubbleController` … `FallingVentilationDuctController`), `sharedResources.js`, `geometryOptimization.js`, `spatialChunking.js`, `CameraRig.js`, `PlayerAnimator.js`, `buildMazeMeshes.js`, `highContrastOutlines.js`, `buildMazeCeiling.js`, `buildElevators.js`, `buildCeilingVents.js`, `buildEnvironmentalProps.js`, `buildStructuralDeterioration.js`, `buildCeilingElectrical.js`, `buildCeilingLights.js`, `buildElevatorShafts.js` | **95% Direct Port; Minor GL/Version Checks.** Zero browser globals inside these files! Requires validating Three.js `0.182.0 -> 0.187` API deltas, Expo GL WebGL/OpenGL ES 3.0 draw-call/memory behavior, and replacing mouse NDC input passed into controllers with touch/center-gaze input. |
| **Minor Adaptation Required** | `mazeSurfaceTextures.js`, `shaftDepthShader.js`, `threeConfig.js`, `sandboxConfig.js` | - **`mazeSurfaceTextures.js`:** Uses **`THREE.DataTexture` (NO HTML5 `<canvas>`!)** — huge win for Expo GL! However, line 1391 uses `material.onBeforeCompile` custom GLSL injection; must verify shader chunk anchors against Three.js `0.187` and OpenGL ES 3.0 precision qualifiers.<br>- **`shaftDepthShader.js`:** Custom shader material; verify GLSL ES 3.0 compliance on Adreno/Mali GPUs.<br>- **`threeConfig.js`:** Replace `window.devicePixelRatio` / viewport checks with RN `PixelRatio.get()` and `Dimensions.get('window')`.<br>- **`sandboxConfig.js`:** Replace `window.localStorage` persistence helpers with `AsyncStorage` (async wrapper). |
| **Redesign / Native Adapter Required** | `audioSynthesis.js`, `HorrorAudioEngine.js`, `minimap.js`, `MazeSceneEngine.js` (input/DOM host), Web React components (`MazeViewport3D.jsx`, `DeveloperSandboxView.jsx`, etc.) | - **Audio (`audioSynthesis.js` / `HorrorAudioEngine.js`):** Web Audio API (`AudioContext`, `OscillatorNode`, `BiquadFilterNode`, `AudioBuffer`) does **not** exist in Hermes / React Native. Must be replaced with an **Expo Audio** adapter playing pre-baked audio assets synthesized from `audioSynthesis.js` recipes.<br>- **Minimap (`minimap.js`):** Uses HTML5 Canvas2D (`ctx.beginPath`, `ctx.fill`, etc.). Pure geometry/visibility filtering can be reused, but drawing must target React Native SVG or Skia.<br>- **Input & Viewport (`MazeSceneEngine.js` / `MazeViewport3D.jsx`):** Browser Pointer Lock, mouse hover, wheel weapon switching, and Left/Right-Click must be replaced by RN Gesture Handler touch look, virtual movement joystick, and contextual touch action buttons. |

---

## 2. Specific Technical Risks & Platform Limitations

### 2.1 Web Audio API Unavailability (Critical — Redesign Required)
- **Web Reality:** `audioSynthesis.js` (lines 1772–2661) synthesizes all 10 hazards' `warning` and `active` cues, interaction SFX, and 3 duct-clearing stages live using `AudioContext`, white noise `AudioBuffer`, `OscillatorNode`, `BiquadFilterNode`, and exponential gain ramps. `HorrorAudioEngine.js` dynamically builds per-cue positional `GainNode`/`StereoPannerNode` chains with wall-occlusion filtering.
- **Android Limitation:** Expo Audio (`expo-audio`) plays encoded/PCM audio assets and supports volume/rate/looping, **not** arbitrary low-level Web Audio DSP graphs or real-time procedural oscillators.
- **Mitigation:** Offline-render the exact Web Audio synthesis outputs from `audioSynthesis.js` into ~33 compact mono audio files (bundled via Expo asset system), and compute Web's exact distance + wall-occlusion attenuation gain in JS before calling Expo Audio playback. Preserve `HorrorAudioEngine`'s state-transition map (`_hazardStateMap`), subtitle emission, and `stopDuctClearingCues` cancellation semantics.

### 2.2 Three.js Version Upgrade (`0.182.0` -> `0.187`) & Expo GL Shader Constraints
- **Custom Shader Patching:** `mazeSurfaceTextures.js` line 1391 injects GLSL via `material.onBeforeCompile`. Between Three.js `0.182` and `0.187`, internal `ShaderChunk` strings can change, silently breaking or throwing shader compile errors on Expo GL. Must test and pin exact chunk replacements on real Android hardware (both Qualcomm Adreno and ARM Mali GPUs).
- **`THREE.DataTexture` in Expo GL:** While `mazeSurfaceTextures.js` avoids HTML5 `<canvas>` completely (eliminating DOM dependency!), Expo GL's `texImage2D` bridge requires explicit `flipY = false` / `unpackAlignment` checks and valid `SRGBColorSpace` vs `NoColorSpace` handling in Three.js `0.187`.
- **Line Widths (`highContrastOutlines.js`):** OpenGL ES clamps `gl.lineWidth` to `1.0` (same as most WebGL drivers); acceptable for parity, or use thin extruded geometry if thicker outlines are desired on high-DPI phones.

### 2.3 Touch Input Ergonomics Replacing Mouse Precision
- **Free-Form Debris/Pipe Placement (`CeilingRubbleController`, `FallingPipesController`):** On Web, players aim precisely with Pointer Lock mouse look and Right-Click to place carried items. On touchscreens, simultaneous movement + camera look + Right-Click is cumbersome. Use screen-center raycast (`ndc = { x: 0, y: 0 }`) with a live placement-valid indicator and dedicated `PLACE` touch button.
- **Coupled Furniture Drag (`RottenFurnitureController`):** Pushing/dragging at `0.44x` speed while locked to furniture requires clean virtual thumbstick integration (disable auto-sprint on thumbstick full tilt while gripping furniture or carrying rubble/pipes).
- **Flare Gun Conflict (`centerCrosshairState.js`):** Web requires scrolling Mouse Wheel Down to switch from Flare Gun to Empty Hands before interacting with rubble/furniture/pipes. On Android, tapping a contextual hazard interaction button should auto-holster the Flare Gun to eliminate extra taps.

### 2.4 Hermes Runtime & Mobile Thermal/Memory Constraints
- **Large Module Sizes:** `buildHazards.js` (`471 KB`, 12,566 lines), `HazardAgent.js` (`196 KB`), `hazardPlacement.js` (`176 KB`), and `buildEnvironmentalProps.js` (`499 KB`) are large ES modules. Hermes handles them well when precompiled to Hermes bytecode (HBC), but watch initial JS evaluation memory and avoid cloning large typed arrays during level generation.
- **Per-Frame Garbage Collection:** Preserve `HazardManager`'s and `HazardAgent`'s scratch-object reuse patterns; do not introduce `.map()`/`.filter()` allocations inside per-frame updates or `stepWaterTankDecoys`.
- **Geometry & Draw Call Budgets:** Level 40+ can spawn up to `60` active hazards plus up to `20` decoys per layer. On mid-range Android devices, honor Web's `performance` graphics preset (`qualityPreset`), aggressive distance culling (`cullCollection`), and strict `disposeHazardMesh` cleanup between levels.

### 2.5 Unhandled / Incomplete / Unusual Web Behaviors Confirmed in Source
To prevent porting engineers from inventing nonexistent behavior or misdiagnosing parity differences:
1. **`rotten_furniture_collapse` has NO decoy layer:** Only 9 decoy layers exist in `DECOY_LAYER_KEYS`; do not create a 10th decoy layer unless intentionally diverging from Web.
2. **No automatic hazard cooldown / re-arm:** Despite the legacy stripped key `'hazardRuntimeCooldowns'` in `cloudSaveService.js` line 259, no hazard currently has a re-arm timer.
3. **Hazards do not persist in cloud saves:** Save/load intentionally regenerates hazards cleanly from the run seed (`cloudSaveService.js` line 239).
4. **Hazards do not harm or trigger for enemies:** Enemies only react to hazard sound events (`emitSound`) and collide with fallen hazard colliders (`maze.propColliders`).
5. **Self-steam damage exemption during repair:** `MazeSceneEngine.js` lines 8786–8797 explicitly prevent a steam tick from the same `steam_pipe_burst` hazard from canceling an active `SteamRepairController` tape repair (while enemy damage or another hazard still cancels it). Preserve this exact edge-case guard on Android!
