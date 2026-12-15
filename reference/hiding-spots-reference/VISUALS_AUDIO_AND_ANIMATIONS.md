# Procedural Visuals, Skeletal Animations & Audio Synthesis

This document covers how hiding spots are constructed in Three.js, animated across all 8 player channels, shaded/outlined under quality settings, and paired with procedural Web Audio cues.

---

## 1. Procedural 3D Geometry, Materials & Pools (`buildHidingSpots.js`)

Zero external `.glb`/`.gltf` models or PNG/JPG texture files are used by hiding spots—every single mesh and material is synthesized procedurally in Three.js via shared resource pools registered in [`sharedResources.js`](source/src/game/three/sharedResources.js):

### 1.1 Pooling & Disposal
- `_hidingGeoPool` & `_hidingMatPool`: Cache shared `BoxGeometry`, `CylinderGeometry`, and `MeshStandardMaterial` instances keyed by dimensions/palette token and tagged with `markSharedResource(...)`.
- `disposeHidingSpotPools()` registers with `registerSharedPoolClearer`, disposing pooled resources when the last `MazeSceneEngine` instance releases shared pools.
- Per-spot dynamic/colored materials (such as cutaway-faded door/lid/tarp/curtain materials and emissive `hiding-indicator` LED strips) are cloned or non-pooled (`userData.isShared !== true`) so `disposeHidingSpotMesh(mesh)` frees per-instance materials safely without corrupting shared material state.

### 1.2 Shared Industrial Palette & Status Indicator LEDs
- **Structural Colors**: `darkSteel` (`0x28323e`), `midSteel` (`0x3b4859`), `rustedIron` (`0x453027`), `lockerBlue` (`0x263847`), `oliveMetal` (`0x2e3b34`), `copperBrass` (`0x8a6537`), `ochreStripe` (`0x9b7934`), `concreteDark` (`0x222c3b`), `acousticDark` (`0x161b22`), `heavyVinyl` (`0x1b232c`), `canvasTarp` (`0x2d352e`), `timberCrate` (`0x4b392b`), `rubberPad` (`0x14171c`).
- **Status Indicator (`hiding-indicator`)**:
  - Idle / Safe Concealed: Teal `0x2dd4bf`
  - Warning (`warningRatio` / Flashlight Leak): Amber `0xf59e0b`
  - Compromised: Red `0xef4444`

### 1.3 Quality Presets (`syncHidingSpotQuality`)
- Adjusts `castShadow` and `receiveShadow` per mesh part: `performance` disables heavy shadow casting on secondary hardware while retaining key silhouettes; `NO_SHADOW_PART_PREFIXES` skips small nuts, strips, louvers, stencil plates, and interior liners across all presets for draw efficiency.

### 1.4 Live Articulation (`updateHidingSpotVisualState`)
Driven every frame by `HidingSpotAgent.update()` (skipped beyond `36m` when idle/closed for CPU optimization):
- `openProgress`: Rotates `locker-door-pivot`, `machinery-door-pivot`, `hatch-lid-pivot`, or `shelves-tarp-pivot`.
- `latchProgress`: Rotates exterior cam-latch handle on `machinery_hiding`.
- `flywheelAngle`: Continuously spins compressor flywheel at `3.8 rad/s`.
- `curtainSweepRight` / `curtainSweepLeft` / `curtainForwardPush` / `curtainPendulum` / `swayPhase` / `swayAmp`: Drives individual vinyl strip strip-by-strip rotation & draft sway on `pipe_crawlspace` and `heavy_industrial_curtains`.
- `doorCutawayOpacity` / `curtainCutawayOpacity`: Sets `transparent = opacity < 0.999`, `opacity`, and `depthWrite = opacity >= 0.98` for 3P cutaway visibility.

---

## 2. Player Skeletal Pose Blending (`PlayerAnimator.js`)

`PlayerAnimator.update(delta, motionSample)` reads 8 exclusive normalized motion sub-objects emitted by `MazeSceneEngine._syncPlayerMotionSample()` and smooth-blends pelvics, spine lean/twist/roll, legs, and bilateral shoulder/elbow/wrist transforms:

1. **`motion.cupboard` (`cbBlend`)**: Sideways torso turn (`bodyYaw`), compact crouch knees (`-2.36` max), exterior right-arm handle pull, interior left-arm door pull, then crossed chest tuck.
2. **`motion.elevatedPlatform` (`epBlend`)**: Features **closed-form 2-link analytical sagittal IK** (`EP_UPPER_ARM_LEN = 0.28m`, `EP_FOREARM_LEN = 0.245m`) locking both hands precisely onto `grabEdgeLocal` (`y = 1.86m, z = 0.505m`) during jump-grab, pull-up, mantle, and descent!
3. **`motion.pipeCrawlspace` (`pcBlend`)**: Deep spine fold (`-0.74`), right-arm wide curtain sweep (`pcSweep`), alternating low-crawl shoulder/hip cycle (`pcCrawlPhase`).
4. **`motion.machinery` (`machBlend`)**: Forward duck (`-0.54` spine lean) clearing `1.58m` door lintel, exterior cam-latch turn (`machLatchTurn`), interior D-handle pull, and ultra-tight shoulder tuck inside `0.70m × 0.72m` bay.
5. **`motion.floorHatch` (`fhBlend`)**: Lid lift bend -> 5-rung alternating ladder climb (`fhLadderClimb`, `fhLadderStep`) -> compact pit tuck (`fhTuck`, knee flex up to `-2.62 rad`) clearing pit walls.
6. **`motion.wallAlcove` (`waBlend`)**: 180° turn + mild wall-press crouch (`waHip ~0.62`, `waSpineLean ~-0.14`).
7. **`motion.heavyCurtains` (`hcBlend`)**: Symmetrical bilateral shoulder pitch/abduction parting vinyl curtain wings (`hcPartBlend`), followed by standing-crouch settle.
8. **`motion.storageShelves` (`ssBlend`)**: Angled shoulder slip (`ssShoulderAngle`), right-arm tarp flap lift (`ssSweep`), and forward crouch (`-0.48` spine lean) clearing the `1.355m` middle rack deck.

- **First-Person Chest Safety (`fpHidingCalib`)**: Automatically moderates forward spine lean (`Math.max(-0.34, effSpineLean * 0.65)`) and clears interior shoulder tuck offsets (`cbShoulderTuckInX = 0`) when in 1P connected-body mode so ribs/collar never intersect the 1P camera near clipping plane.

---

## 3. Procedural Audio Synthesis (`HorrorAudioEngine.js` & `audioSynthesis.js`)

### 3.1 Trigger Points
`HorrorAudioEngine.onHidingInteraction(action, spotType, worldPos)` supports 5 actions:
- `'enter'` — Subtle latched click/clunk, vinyl rustle, canvas flap, or metallic rung clank.
- `'exit'` — Creaking hinge/door release, curtain sweep, or ladder ascent.
- `'warning'` — Creak/groan/rattle alert triggered once when `warning` transitions `false -> true`.
- `'eject'` — Loud metallic burst bang, heavy hatch slam, or steam hiss.
- `'denied'` — Sharp locked rattle / tense low rejection tone played when `_tryHandleHidingDenial` rejects entry.

### 3.2 Synthesis Implementation & Subtitle Bus
- Synthesized completely via Web Audio API oscillators, filtered noise buffers (`noiseBuffer`), and stereo panner/gain envelopes inside `HorrorAudioEngine._triggerHidingInteractionAudio` (no `.mp3`/`.wav` asset files!).
- Subtitles are driven by strings defined in `HIDING_SPOT_CONFIG[type].subtitles` (`{ enter, exit, warning, eject }`), pushed to `AudioSubtitlesOverlay` via `HorrorAudioEngine`.
- **Audited Note (Important)**: `audioSynthesis.js` exports a standalone `triggerHidingSpotCue(ctx, dest, noiseBuffer, action)` at line 1726 that is **dead/unused**—`HorrorAudioEngine` uses its own internal synthesis method instead. Furthermore, `audioSynthesis.js`'s thunderstorm rain bed accepts `setContext({ hidden })` with ducked gain targets (`0.0055` / `0.0028` + `440Hz` / `380Hz` lowpass), **but `HorrorAudioEngine._rainContextPayload` omits `hidden`**, so rain attenuation while hiding is currently unhooked on web.
