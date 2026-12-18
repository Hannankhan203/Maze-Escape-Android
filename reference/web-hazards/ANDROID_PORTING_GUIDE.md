# THE ABYSS Android — Web Hazards Porting Guide

**Target Android Runtime Stack:** Expo SDK 58, React Native 0.88, JavaScript & JSX only, Three.js 0.187, Expo GL, Expo Audio, Hermes  
**Status:** Planning & Engineering Blueprint (Implementation NOT authorized in this task)

> **Source Fidelity Notice:** Everything labeled **Verified Web Behavior** comes directly from inspected original Web source files in `reference/web-hazards/src/`. Everything labeled **Proposed Android Adaptation** is an architectural recommendation tailored for the target mobile stack.

---

## 1. Guiding Porting Strategy

The Web audit revealed an ideal architectural boundary: **all 16 core hazard modules are 100% pure JavaScript + Three.js with zero DOM, HTML5 `<canvas>`, Web Audio, or `localStorage` calls.** This allows a **clean two-layer Android port**:

1. **Direct-Port Core Layer (Preserve Logic Verbatim):** Generation, progression, fairness/coexistence, proximity math, `HazardAgent` state machines, `HazardManager`, `buildHazards`, and the 10 interaction controllers' simulation/collider math.
2. **Android Platform Adapter Layer (Redesign/Adapt):**
   - **Audio Adapter:** Replace Web Audio API procedural synthesis (`audioSynthesis.js`) with an Expo Audio spatial playback layer backed by offline-baked PCM/WAV/OGG assets (generated once from the exact Web Audio synthesis recipes!).
   - **Input & Touch Controls Adapter:** Replace Pointer Lock + Mouse Hover + Left-Click/Right-Click with center-screen gaze raycasting + contextual on-screen Touch Action Buttons (`PICK UP`, `PLACE`, `GRIP / PUSH`, `RELEASE`, `REPAIR`, `THROW BREAKER`, `BOLT COVER`, `CLEAR`).
   - **Renderer & Memory Adapter:** Validate Three.js 0.187 + Expo GL (`GLView`) shader compilation (specifically `onBeforeCompile` in `mazeSurfaceTextures.js`), disable/cap heavy shadows, and honor mobile draw-call/texture budgets.
   - **UI & Storage Adapter:** Replace Canvas2D minimap with React Native SVG / Skia; replace `window.localStorage` in `sandboxConfig.js` with AsyncStorage / Expo FileSystem; rebuild sandbox modals in React Native JSX.

---

## 2. Recommended Phased Implementation Order

### Phase 1 — Pure JS Logic, Generation & Collision Foundation (Zero Rendering Dependencies)
- **Port directly (verify shared reuse first):**
  - `hazardTypes.js`, `hazardPlacement.js`, `hazardProximity.js`
  - Ensure Android's shared `rng.js`, `mazeConfig.js`, `worldCoords.js`, `gridCollision.js`, `propCollision.js`, `pathfinder.js`, `placementCoexistence.js`, `placementPreferences.js`, `levelProgression.js`, and `scoring.js` expose the exact signatures expected by `hazardPlacement.js`.
- **Verification Milestone:** Deterministically generate levels 1–40 with identical seeds on Web and Android Hermes and assert byte-equivalent `maze.hazards[]` coordinates, types, orientations, and `hazardPlacementReport` counts.

### Phase 2 — Three.js 0.187 / Expo GL Mesh Builders, Floor Cutouts & Decoys
- **Port with Expo GL validation:**
  - `buildHazards.js` (all 10 active hazard builders + `resolveFloorGrateCutouts` + all 9 decoy builders + `stepWaterTankDecoys` + `disposeHazardMesh`).
  - Wire `resolveFloorGrateCutouts` into Android's `buildMazeMeshes.js` floor/plinth builder.
  - Ensure `sharedResources.js` (`isSharedResource`) is wired identically so `disposeHazardMesh` never frees pooled materials/geometries.
- **Proposed Android Adaptation:** Audit `mazeSurfaceTextures.js` `onBeforeCompile` shader chunks against Three.js `0.187` (upgraded from Web's `0.182.0`) and Expo GL's OpenGL ES 3.0 compiler. Provide a clean quality-tier fallback (`concreteShaderDetail = 0.0`) on low-end GPUs.

### Phase 3 — Runtime State Machine, Proximity, Damage, Slowdown & Dynamic Colliders
- **Port directly:** `HazardAgent.js`, `HazardManager.js`.
- **Wire into Android Scene Engine (`MazeSceneEngine` equivalent):**
  - Call `hazardManager.setMaze(maze, { qualityPreset })` + `_syncHazardColliders({ allowPushOut: false })` on level load.
  - Step `hazardManager.update(safeDelta, playerContext)` each frame (skip damage during elevator/transition protection while still ticking visual timers with `playerContext = null`).
  - Forward `triggeredHazards` to enemy sound attraction (`emitSound`), `hazardHits` to `applyDamage` (preserving Warding Charm absorption & `damageImmunityTimer`), and `movementEffects` to `applyHazardSlowdown` (`0.62x` for `1.8s` water tank surge).
  - Run `_syncHazardColliders({ allowPushOut: true })` using `propCollision.resolveSafePushOut`.
  - Step `stepWaterTankDecoys(...)` each frame.

### Phase 4 — All 10 Embodied Interaction Controllers & Touch UX
- **Port all 10 controllers** (`CeilingRubbleController`, `RottenFurnitureController`, `FallingPipesController`, `SteamRepairController`, `ElectricalWiringController`, `FloorGrateController`, `WallCollapseController`, `FallingWaterTankController`, `FallingSuspendedMachineryController`, `FallingVentilationDuctController`) and wire their `PlayerAnimator` & `CameraRig` payloads.
- **Proposed Android Adaptation (Touch Input Mapping):**
  - **Center-Gaze Raycast (`ndc = { x: 0, y: 0 }`):** Because mobile has no mouse hover cursor, evaluate targeting continuously at screen center (`0, 0`) at a throttled cadence (e.g., 15–20 Hz) to light up contextual HUD buttons without burning Hermes CPU every frame.
  - **Primary Action Touch Button:** Replaces Web Left-Click (`handlePrimaryAction({ ndc: { x: 0, y: 0 } })`). Dynamically displays context label (`Pick Up Rubble`, `Grip Furniture`, `Carry Pipe`, `Repair Steam Pipe`, `Throw Breaker`, `Bolt Trench Cover`, `Clear Rubble`, `Shove Tank`, `Heave Machinery`, `Clear Duct`).
  - **Secondary Action Touch Button:** Replaces Web Right-Click (`handleSecondaryAction()`). Visible only when carrying rubble/pipes (`Place` — tinting green when floor validation succeeds, amber/disabled when blocked) or gripping furniture (`Release`), or while hiding (`Exit Cover`).
  - **Auto-Holster Flare Gun on Touch Action:** On Web, players scroll the mouse wheel to switch between Flare Gun and Empty Hands; on mobile, tapping a contextual hazard interaction button should automatically holster the Flare Gun (matching `HowToPlayContent.jsx`'s auto-holster rule) so players are never stuck switching weapons.
  - **Progress Ring & Interrupt Feedback:** Render a clean radial progress indicator for the 7 timed controllers (`1.95s`–`2.85s`) with visual tick marker at the atomic commit threshold (`0.78`, `0.80`, `0.86`) and preserved-progress indicator for `SteamRepairController`.

### Phase 5 — Expo Audio Spatial SFX & Accessibility Subtitles
- **Verified Web Behavior:** `HorrorAudioEngine.js` watches `hazard.state` transitions (`warning`, `active`), calls `triggerHazardCue` / `triggerHazardInteractionCue` / `triggerDuctClearingStageCue`, computes distance + wall-occlusion attenuation (`maxDistance = 18m` / `14m`), and emits prioritized `'hazard'` subtitles.
- **Proposed Android Adaptation:**
  - Because React Native / Hermes lacks browser Web Audio API (`AudioContext`, `BiquadFilterNode`, `OscillatorNode`, `GainNode`), **offline-render (pre-bake)** the exact procedural waveforms from `audioSynthesis.js` (lines 1772–2661) into compact mono 22.05kHz/44.1kHz `.ogg`/`.wav` clips during a build-time tool pass (20 state cues: 10 types × warning/active + ~10 interaction cues + 3 duct clearing stage cues = ~33 short clips, < 1.5 MB total).
  - Build a lightweight `AndroidHazardAudioAdapter` over **Expo Audio** (`expo-audio`) managing a small voice pool (e.g. 6–8 concurrent hazard players) that computes the exact same Web distance + wall-occlusion gain (`0..1`) per cue and forwards identical subtitle strings to the RN HUD subtitle queue.
  - Preserve `stopDuctClearingCues({ immediate })` semantics by immediately stopping/unloading active duct-stage sound handles on interrupt or dispose.

### Phase 6 — Minimap, High-Contrast Outlines, Sandbox UI & Diagnostics
- **Minimap:** Port the hazard data selector from `minimap.js` (discovered hazards only, active = orange inverted triangle, disabled = slate-gray) onto Android's React Native SVG or Skia minimap renderer.
- **High-Contrast Outlines:** Port `highContrastOutlines.js` (uses standard `THREE.EdgesGeometry` / `THREE.LineSegments`, compatible with Expo GL; note OpenGL ES ignores `linewidth > 1`, which Web WebGL already ignores).
- **Developer Sandbox:** Port `sandboxConfig.js` (swap `localStorage` for `AsyncStorage`), `sandboxTopology.js`, and `sandboxDiagnostics.js`, and build RN JSX screens mirroring `DeveloperSandboxView`, `ManualGridEditorModal`, and `SandboxDiagnosticsModal`.

---

## 3. Mobile Performance & Hermes Memory Guidelines (Proposed Android Adaptations)

1. **Preserve Web's Zero-Allocation Hot Loops:** Keep `HazardManager.update`'s pre-allocated result buffers and `HazardAgent`'s scratch vectors intact — Hermes GC pauses spike noticeably if per-frame objects are allocated during 60fps updates.
2. **Quality Presets for `buildHazards.js` & Decoys:** On lower-tier Android GPUs, throttle decoy counts (`waterTankDecoys`, `steamPipeDecoys`, etc.), reduce particle lobe/dust mesh counts, and enforce distance culling (`cullCollection(hazardManager.hazards.values(), hazardCullSq)` just like `MazeSceneEngine.js` line 10835).
3. **Strict `disposeHazardMesh` Verification on Level Transitions:** Mobile VRAM is unified with system RAM. Verify on device that transitioning across 10 consecutive levels leaves Three.js `renderer.info.memory.geometries` and `textures` flat (shared pools retained, per-instance hazard meshes fully freed).
4. **Cloud Save Parity:** Do **not** serialize hazard runtime state into Android cloud saves — keep deterministic seed regeneration consistent with `cloudSaveService.js`.
