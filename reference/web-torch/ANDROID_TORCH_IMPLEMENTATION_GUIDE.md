# THE ABYSS — Web Character Torch Audit & Android Implementation Guide

> **Audit Scope & Method**: Strictly read-only inspection of the original THE ABYSS web codebase (`three@0.187.0` + React 19 + Vite). Every constant, class, coordinate convention, formula, lifecycle call, and asset note below comes directly from production source files.

---

## 1. Feature Overview & Terminology Clarification

### 1.1 Confirmed Terminology Mapping (`torch` vs. `flashlight`)
A full case-insensitive search across `src/`, `index.html`, `public/`, and `README.md` shows **zero occurrences** of the literal word `torch`.

In UK English terminology, "the character's torch" corresponds in the web codebase to the **Player Flashlight** system (`flashlight`, `spotlight`, `flashlightRig`, `battery`), bound to **`L`** (`DEFAULT_KEY_BINDINGS.flashlight = 'l'`, labeled `"Toggle Flashlight"` in Settings).

### 1.2 Disambiguation from Other Player Light & Prop Systems
The web game has three distinct character-related light/prop systems that must not be conflated when porting:

| Feature | Web Identifiers | Mechanics & Role | Source |
| :--- | :--- | :--- | :--- |
| **Player Flashlight ("Torch")** | `MazeSceneEngine.spotlight`, `flashlightRig`, `flashlightActive`, `battery` | Toggleable (`L`) warm-white `THREE.SpotLight` beam. Drains/recharges battery, flickers below 25%, and leaks cover when hiding. **No 3D handheld mesh.** | `src/game/three/MazeSceneEngine.js` |
| **Spirit Lantern** | `COLLECTIBLE_TYPES.SPIRIT_LANTERN`, `_spiritLanternLight` | Temporary `8000 ms` radial pickup buff (`THREE.PointLight` + global ambient/hemi/fill/fog lift + minimap reveal within 8 tiles). Independent of flashlight/battery. | `src/game/three/buildCollectibles.js`, `MazeSceneEngine.js` |
| **Flare Gun & Flares** | `buildFlareGun.js`, `FirstPersonWeaponRig`, `_flareProjectilePool` | Physical 3D break-action flare pistol (`FLARE_GUN` equipment slot) + projectile/impact `PointLight`s. Separate weapon state machine; no flashlight attachment. | `src/game/three/FirstPersonWeaponRig.js`, `buildFlareGun.js` |

---

## 2. Character & Torch Model / Attachment Details

### 2.1 Absence of a 3D Torch / Flashlight Mesh
Inspection of `src/game/three/buildPlayer.js`, `src/game/three/playerGeometry.js`, `src/game/three/playerTextures.js`, and `src/game/three/FirstPersonWeaponRig.js` confirms:

- **No 3D flashlight/torch model, lens glow sphere, headlamp, chest lamp, or volumetric beam cone mesh exists anywhere in the character hierarchy.**
- In `buildPlayer.js`, the third-person character rig (`_playerGroup`) only reserves `rightWeaponSocket` on the right wrist, holding `tpFlareGun.root` (hidden unless the Flare Gun slot is equipped).
- In `FirstPersonWeaponRig.js`, the camera-anchored foreground arms (`fp-weapon-root`, scaled by `FP_WEAPON_CAMERA_SCALE = 0.38`) only mount `flareGun.root` on `rightWeaponSocket`. In `EMPTY_HANDS` mode, the character carries nothing visually in either hand.
- `src/game/three/playerGeometry.js` explicitly documents why the third-person light offset sits forward of the torso:
  > *"Preserves front chest clearance for spotlight at z = -0.45m."* (`playerGeometry.js:1904`)

### 2.2 Dynamic Parenting & Coordinate Conventions
- **World / Rig Conventions** (`src/game/three/CameraRig.js:71–75, 84`):
  - Right-handed Y-up coordinate system.
  - Euler rotation order: `'YXZ'`.
  - `yaw = 0` points along `-Z` (north / decreasing row); `yaw = -Math.PI / 2` points along `+X` (east / increasing col).
  - Positive `pitch` tilts gaze upward (`+Y`).

- **Two-Mode Parenting (`MazeSceneEngine._syncFlashlightRig`, lines 6808–6848)**:
  The `THREE.SpotLight` (`this.spotlight`) and its target `THREE.Object3D` (`this.spotlightTarget`) dynamically re-parent depending on `this._getEffectiveThirdPersonPresentation()`:

  ```text
  if (_getEffectiveThirdPersonPresentation() === true):
    scene -> flashlightRig (THREE.Group, name: "player-flashlight-rig", order: "YXZ")
              ├── spotlight         local pos: (0, 0, -0.45)
              └── spotlightTarget   local pos: (0, 0, -12.45)
  else:
    scene -> camera (THREE.PerspectiveCamera)
              ├── spotlight         local pos: (0, -0.05, 0)
              └── spotlightTarget   local pos: (0, -0.05, -12)
  ```

#### Exact Transform Values by Mode

| Presentation State | Condition (`_getEffectiveThirdPersonPresentation()`) | Parent Node | Origin Position | Orientation / Local Offsets |
| :--- | :--- | :--- | :--- | :--- |
| **First-Person** (ordinary FP, `fp_embodied`, `fp_interaction_arms`, settled handoff) | `false` | `this.camera` | Camera eye (`x, y + eyeHeight, z` + `0.095 m` forward offset along facing yaw; or active hiding/arrival eye pose) | `spotlight`: `(0, -0.05, 0)`<br>`spotlightTarget`: `(0, -0.05, -12)`<br>(Beam parallel to gaze, 5 cm below eye axis) |
| **Third-Person** (both `character-follow` and `free-look`, plus TP-to-FP transition before close handoff) | `true` | `this.flashlightRig` (child of `this.scene`) | World `(playerWorldPos.x, playerWorldPos.y + flashlightHeight, playerWorldPos.z)` where `flashlightHeight = activeSpot ? Math.max(0.68, activeSpot.config?.cameraPose?.eyeHeight ?? 1.25) : 1.35` | `flashlightRig.rotation.set(look.pitch, look.yaw, 0, 'YXZ')` from `cameraRig.getLookDirection()`<br>`spotlight`: `(0, 0, -0.45)`<br>`spotlightTarget`: `(0, 0, -12.45)` |

- After updating parent/transforms, `_syncFlashlightRig()` immediately calls `.updateMatrixWorld(true)` on the active parent (`flashlightRig` or `camera`) so shadow-cache and render transforms are coherent on the same frame.

---

## 3. Animation & Movement Behavior

### 3.1 Movement, Turning, and Bob/Sway Behavior
- **No Independent Walk Bob on the Beam**: `CameraRig.js` has no procedural stride head-bob on `this.camera.position` (stride bob only animates `FirstPersonWeaponRig` and `PlayerAnimator` limbs).
- **First-Person Tracking**:
  - Because `spotlight` and `spotlightTarget` are direct children of `this.camera`, the beam rigidly tracks mouse look (`applyLookDelta`), damped camera rotation (`rotationSmoothing: 18`), damped camera position (`positionSmoothing: 14`), hiding-pose eye offsets, damage/elevator camera trauma (`_shakePitch`, `_shakeRoll`), and mode-switch slerp transitions (`0.35 s` smoothstep).
  - *Note on `fp_embodied` Torso Lag*: Even when stationary `fp_embodied` body yaw lags behind camera yaw inside the `40°` deadzone (`_stepFirstPersonBodyFollow`), the flashlight remains parented to `this.camera`, so the beam aims instantaneously where the player looks rather than lagging with the torso.
- **Third-Person (`character-follow`) Tracking**:
  - `cameraRig.getLookDirection()` returns `{ yaw: this._yaw, pitch: this._pitch }`, which matches mouse look. `_syncFlashlightRig()` is invoked immediately inside `applyLookDelta()`, `setLookDirection()`, `setPlayerWorldPosition()`, `_updatePlayerVerticalGrounding()`, and each `stepFrame()`.
- **Third-Person (`free-look`) Tracking**:
  - In `free-look`, mouse movement mutates `_orbitYaw` / `_orbitPitch` only (`CameraRig.js:838–851`), while `getLookDirection()` / `getCharacterDirection()` continue returning character facing `{ _yaw, _pitch }`.
  - Consequently, orbiting the camera around the player does **not** swing the chest-mounted beam; the beam remains fixed to character facing until the player moves (WASD), which smoothly rotates character yaw toward movement direction at `freeLookTurnSpeed = 14` (`MazeSceneEngine.js:9678–9699`) and calls `_syncFlashlightRig()`.

### 3.2 Gameplay State & Sequence Behavior
- **Spawning / Extraction Elevators**: Both `ElevatorExitSequence` (`stepFrame`, line 11178) and `ElevatorExtractionSequence` (`stepFrame`, line 11252) call `this._syncFlashlightRig()` every frame while the player rides/exits the elevator. (Note: `flashlightActive` defaults to `false`, and keyboard controls are disabled while arrival/extraction sequences lock `isInteractive`.)
- **Hiding Spots**: All 8 hiding spot controllers (`MetalCupboard`, `ElevatedPlatform`, `PipeCrawlspace`, `Machinery`, `WallAlcove`, `HeavyCurtains`, `FloorHatch`, `StorageShelves`) invoke `engine._syncFlashlightRig?.()` and `engine._updateFlashlightShadowCache?.()` when adjusting player/camera pose during concealment and exit. In Third-Person hiding, `flashlightHeight` drops from `1.35 m` to `Math.max(0.68, activeSpot.config?.cameraPose?.eyeHeight ?? 1.25)` (`0.68 m` for Floor Hatch/Crawlspace/Platform crouching up to `1.34 m` for Locker).
- **Pause (`this.isPaused`)**: `stepFrame()` returns early when `this.isPaused` is true (`MazeSceneEngine.js:11015`), freezing elapsed time, flicker phase, battery drain, and passive recharge.
- **Game Over / Victory (`isGameOver || hasWon`)**:
  - `toggleFlashlight()` refuses input (`return false`).
  - `_isFlashlightLit()` returns `false` and `stepFrame()` forces `this.spotlight.intensity = 0` while stopping battery drain/recharge.

---

## 4. Lighting, Shadows & Visual Effects

### 4.1 SpotLight Exact Configuration (`MazeSceneEngine.js:201, 1157–1161`)
```js
this.spotlight = new THREE.SpotLight(0xfff9e6, 0, 48, Math.PI * 0.31, 0.62, 1.35)
this.spotlight.visible = true
this.spotlight.intensity = 0
```

| Property | Value | Meaning / Notes |
| :--- | :--- | :--- |
| **Type** | `THREE.SpotLight` | Standard Three.js punctual spotlight |
| **Color** | `0xfff9e6` | Warm off-white (`rgb(255, 249, 230)`) |
| **Intensity (OFF)** | `0` | Never sets `visible = false` |
| **Intensity (ON)** | `ACTIVE_FLASHLIGHT_INTENSITY = 11.5` | Physical lighting unit scaled with ACES exposure `1.26` |
| **Distance** | `48` | Maximum light range in world meters (`CELL_SIZE`-scaled corridors) |
| **Angle** | `Math.PI * 0.31` (~`0.9739 rad` / `55.8°`) | Half-angle (`~111.6°` full outer cone) |
| **Penumbra** | `0.62` | Soft outer radial falloff (62% of cone angle) |
| **Decay** | `1.35` | Sub-quadratic falloff so distant corridors remain readable |
| **`visible` flag** | Permanently `true` | Keeps Three.js `NUM_SPOT_LIGHTS` constant to prevent mid-run shader recompilation stalls |

### 4.2 Shadow Mapping & Invalidation Cache (`MazeSceneEngine.js:1304–1520`)
- **Renderer Shadow Map**:
  - `renderer.shadowMap.type = THREE.PCFShadowMap`
  - `renderer.shadowMap.enabled = !this.isSoftwareGl && qualityPreset !== 'performance'`
- **Spotlight Shadow Settings (`_syncFlashlightShadowSettings`)**:
  - `spotlight.castShadow = !this.isSoftwareGl && qualityPreset !== 'performance'`
  - `spotlight.shadow.autoUpdate = false` (manual invalidation via `_flashlightShadowCache`)
  - `spotlight.shadow.mapSize`: `1024 x 1024` for `'high'`; `512 x 512` for `'balanced'` (or `'performance'`)
  - `spotlight.shadow.focus = 0.54`
  - `spotlight.shadow.camera.near = 0.25`
  - `spotlight.shadow.camera.far = 28` (shorter than light range `48 m`)
  - `spotlight.shadow.camera.fov = 60` degrees
  - `spotlight.shadow.bias = -0.0006`
  - `spotlight.shadow.normalBias = 0.025`
  - `spotlight.shadow.radius = 1.6`
- **Dynamic Shadow Cache (`_updateFlashlightShadowCache`)**:
  Sets `spotlight.shadow.needsUpdate = true` **only** when the flashlight is lit + shadows enabled AND at least one condition holds:
  1. Cache `dirty` flag is set, first shadow render hasn't occurred, previously off (`!wasVisible`), or shadow texture was lost/recreated.
  2. World position of `spotlight` or `spotlightTarget` moved by `distSq >= 1e-6` (includes any camera/player rotation).
  3. Shadow camera `fov`, `far`, or `focus` changed.
  4. Any dynamic shadow caster (`_playerGroup` in `FULL` presentation + visible active enemies within `far + 2.5 = 30.5 m` and within cone `forwardDot >= 0.62 * dist` or `distSq <= 5.29`) entered, exited, or changed quantized pose (`round(coord * 32)`, `round(rotY * 16)`).

### 4.3 Shader & Shadow Pre-Warming (`_prewarmFlashlightResources`, lines 10872–10995)
Called on `setMaze()` / `resize()` / setup:
- Ensures `spotlight.visible = true` and flare pool `PointLight`s `visible = true`.
- Temporarily shows hidden rigs (`_playerGroup`, `tpGunRoot`, `fpWeaponRig`, sample flare projectile/impact) and calls `renderer.compile(this.scene, this.camera)` to avoid first-toggle shader stalls.
- Forces one initial shadow-map allocation pass if shadows are enabled, then restores intensity & `needsUpdate = false` when off.

### 4.4 Low-Battery Flicker Effect (`MazeSceneEngine.js:11742–11754`)
When `this.flashlightActive && this.battery > 0 && !this.isGameOver && !this.hasWon`:
```js
let intensity = ACTIVE_FLASHLIGHT_INTENSITY // 11.5
if (this.battery < 25) {
  const flicker = Math.sin(this._elapsedSec * 24) > 0.2 ? 1 : 0.35
  intensity *= (0.6 + 0.4 * flicker)
}
this.spotlight.intensity = intensity
```
- **Behavior**: Deterministic square-wave step (no PRNG noise) at `~3.82 Hz` (`24 / 2π`) whenever `0 < battery < 25`.
- **Values**: Alternates between `11.5` (for `sin > 0.2`, ~43.6% of period) and `11.5 * 0.74 = 8.51` (for `sin <= 0.2`, ~56.4% of period).
- **Accessibility Note**: Not currently gated by `horrorDirector.reducedMotion` in the web engine.

### 4.5 Environmental & Secondary Lighting Interactions
- **Renderer & Environment Baseline (`MazeSceneEngine.js:1248–1273, 1512–1514`, `buildEnvironment.js:24–51`)**:
  - `renderer.outputColorSpace = THREE.SRGBColorSpace`
  - `renderer.toneMapping = THREE.ACESFilmicToneMapping`
  - `renderer.toneMappingExposure = 1.26`
  - `scene.environment`: `PMREMGenerator` from `RoomEnvironment`, `scene.environmentIntensity = 0.13`
  - `FogExp2(0x0b111b, 0.0072)`
  - Baseline lights: Ambient `0x33445e` (`0.26`), Hemisphere `0x3b5170`/`0x0f1521` (`0.76`), Directional `0xcfe0f5` (`0.56` at `(24, 48, 32)`), Fill `0x4c6588` (`0.28` at `(-28, 34, -26)`).
  - Floating Dust (`maze-env-dust`, `buildEnvironment.js:81–122`): `110` deterministic `THREE.Points` with `PointsMaterial({ color: 0x64748b, size: 0.11, opacity: 0.28, depthWrite: false, fog: true })` (if `particlesEnabled`). *Note: `PointsMaterial` ignores dynamic spotlights unless custom-shaded; it reacts to scene fog.*
- **HorrorDirector Blackouts & Flickers (`HorrorDirector.js:529–548`)**:
  - Modulates ceiling fixture emissives/lights and environment ambient/hemi/dir/fill intensities down to blackout multipliers, but **never modifies `this.spotlight`**. The player's flashlight remains a reliable light source during horror blackouts.
- **Spirit Lantern Power-Up (`_syncSpiritLanternLighting`, `MazeSceneEngine.js:2504–2612`)**:
  - `THREE.PointLight(0xfde68a, 0, 42, 1.3)`, `castShadow = false`, positioned at `(px, py + 1.85, pz)`.
  - `0.38 s` cubic smoothstep blend in/out (`min 0.05` initial blend when active).
  - Intensity: `Math.max(isActive ? 0.15 : 0, (7.2 + pulse) * ease)`, where `pulse = reducedMotion ? 0 : Math.sin(_elapsedSec * 5.2) * 0.45`.
  - Simultaneously lifts ambient (`+0.34 * ease`), hemi (`+0.56 * ease`), fill (`+0.38 * ease`), reduces fog density (`cfg.fogDensity * (1 - 0.48 * ease)`), and slightly extends distance culling radius.

---

## 5. Controls, Battery, Stealth, Audio & Gameplay Integration

### 5.1 Input & State Lifecycle
- **Keybind**: `DEFAULT_KEY_BINDINGS.flashlight = 'l'` (`src/game/three/threeConfig.js:175`). Rebindable in Settings (`Mouse & Controls -> Toggle Flashlight`).
- **Keyboard Handler** (`src/hooks/useContinuousInput.js:281–326`):
  - Listens on `window` when `enabled === true` (`isInteractive` in `MazeViewport3D.jsx:445–452`).
  - Ignores `meta`/`ctrl`/`alt` modifiers, editable DOM elements (`input`/`textarea`/`select`/`contentEditable`), `event.defaultPrevented`, and held-key auto-repeat (`if (event.repeat) return`).
  - Calls `handleToggleFlashlight()` in `MazeViewport3D.jsx:399–405`, which unlocks audio (`engine.unlockAudio()`) and calls `engine.toggleFlashlight()`.
- **Menu, Pause, Cutscene, & Terminal State Blocking**:
  - `isInteractive` (`MazeViewport3D.jsx:445–452`) is `false` when paused (`!controlsEnabled`), during `showDiagnosticsModal`, `hasWon`, `isGameOver`, `isLevelTransitioning`, `isArrivalLocked` (elevator arrival/spawn), or `isExtractionSequenceActive`.
  - Therefore, keyboard toggles are completely detached during menus, pause, spawn/extraction elevator sequences, win, and game over.
  - Note: Inside `MazeSceneEngine.toggleFlashlight()`, only `isDisposed || isGameOver || hasWon` are checked directly; `isPaused` gating relies on `useContinuousInput({ enabled: isInteractive })`. (On Android, touch UI buttons and hardware back/pause screens must also disable the flashlight toggle button whenever paused or in cutscenes.)
  - **No Automatic Turn-Off on Hiding/Damage/Transition**: Toggling or entering hiding does not automatically switch off the flashlight—the player must manually toggle it off to stop leaking cover. However, `resetCombat()` (`MazeSceneEngine.js:6652–6659`) and fresh engine construction initialize `flashlightActive = false`, `battery = maxBattery`.

### 5.2 Battery Drain, Passive Recharge & Energy Cell Pickups
Engine state (`MazeSceneEngine.js:1152–1156, 7038–7074, 11685–11694`):
- `flashlightActive = false` (initial state)
- `maxBattery = 100`, `battery = 100`
- `batteryDrainRate = 4.0` %/sec while active (25.0 seconds continuous use from 100% to 0%)
- `batteryRechargeRate = 12.0` %/sec **passively whenever `!flashlightActive && !isGameOver && !hasWon`** (~8.33 seconds from 0% to 100%)
- **Auto-Shutoff at 0%**: When `battery <= 0` during drain (or via `setBattery(<= 0)`), `flashlightActive` flips to `false`, triggering `audioEngine.onFlashlightToggle(false)` and `onFlashlightChange(false)`.
- **Energy Cell Pickup (`collectiblesConfig.js:89–99`, `gameReducer.js:1274–1325`)**:
  - Restores `+30%` of `maxBattery` immediately (`restoreBattery` / `setBattery` synced back via `lastEvent`).
  - Cannot be collected when `currentBattery >= maxBattery` (triggers `item_pickup_rejected` with reason `'battery_full'`).

### 5.3 Stealth & Enemy Detection Integration
- **Hiding Spot Leak (`HidingSpotAgent.js:738–784, 810–833`, `HidingSpotManager.js:413–433`)**:
  Every frame when concealed (outside protected elevator sequences), `MazeSceneEngine` passes `flashlightActive: Boolean(this.flashlightActive && this.battery > 0)`:
  - Sets `spot.flashlightLeak = true` and forces `spot.warning = true` (audio cue `'warning'` + HUD prompt `"Flashlight leaks cover! Turn off beam"`).
  - Increases `spot.exposure` at `config.flashlightExposureRate * delta` (`0.42–0.56 / sec`, blowing cover once `exposure >= 1.0`). When turned off, exposure decays at `0.25 / sec` back to the time-based baseline.
  - Passes `flashlightExposed = true` and `flashlightDetectRange` (`6.5 m`–`9.8 m` by spot type, see `hidingConfig.js`) into `EnemyAgent`.
- **Enemy AI (`EnemyAgent.js:3968–3972`)**:
  If the player is hiding and `hidingSpot.flashlightExposed === true` and `dist <= hidingSpot.flashlightDetectRange` with clear line of sight (`hasClearVisionLOS(hidingSpotId)`), the hiding spot becomes immediately compromised (`spotCompromised = true`), exposing the player to pursuit/attack.
  - *Confirmed detail*: Outside hiding spots, `EnemyAgent` uses standard vision cones, close-proximity radius, and sound perception—having the flashlight on in open corridors does **not** extend open-corridor vision range.

| Hiding Spot Type | `flashlightExposureRate` (/s) | `flashlightDetectRange` (m) | TP `cameraPose.eyeHeight` -> Rig Height |
| :--- | :--- | :--- | :--- |
| `metal_cupboard` (Locker) | `0.45` | `7.5` | `1.34` -> `1.34` |
| `elevated_platform` | `0.52` | `9.5` | `0.76` -> `0.76` |
| `pipe_crawlspace` | `0.42` | `7.2` | `0.72` -> `0.72` |
| `machinery_hiding` | `0.46` | `8.0` | `1.145` -> `1.145` |
| `wall_alcove` | `0.56` | `9.8` | `1.24` -> `1.24` |
| `heavy_industrial_curtains` | `0.54` | `9.2` | `1.32` -> `1.32` |
| `floor_hatch` (Pit) | `0.42` | `6.5` | `1.14` -> `1.14` |
| `storage_shelves` | `0.50` | `8.8` | `0.88` -> `0.88` |

### 5.4 Audio Synthesis (`HorrorAudioEngine.js:3010–3015`, `audioSynthesis.js:4743–4758`)
- **No Audio File Used**: 100% Web Audio procedural synthesis (`triggerFlashlightCue`), routed to `this.effectsGain` (non-spatial UI/player-body SFX).
- Guards: Returns silently on `isDisposed`; records `'flashlight_toggle'` cue metadata first, then plays audio only if `isUnlocked && ctx && effectsGain && !isPaused`.
- **Exact Synthesis Recipe**:
  1. **Switch Thunk (Triangle Oscillator)**: `duration = 0.06 s`, `attack = 0.002 s`, `gain = 0.22`, frequency glide:
     - Active (`ON`): `850 Hz -> 320 Hz`
     - Inactive (`OFF`): `620 Hz -> 410 Hz`
  2. **Mechanical Snap (Filtered White Noise Burst)**: `duration = 0.05 s`, `gain = 0.15`, `BiquadFilter` `'highpass'` at `2200 Hz`.

### 5.5 HUD Indicator & Cloud Save Persistence
- **Battery Vitals Item (`MazeViewport3D.jsx:1248–1267, 2554–2579`, `src/styles/maze.css:467–484`)**:
  - Updated imperatively via DOM refs in `engine.setFrameCallback` to avoid 60 fps React re-renders.
  - Displays a `14x14` SVG flashlight/torch glyph + rounded percentage (`100%`).
  - `data-active="true"` when lit -> icon turns `#fbbf24` with `drop-shadow(0 0 6px rgba(251, 191, 36, 0.65))` (otherwise `#94a3b8`).
  - `data-level` thresholds:
    - `> 45%`: `'normal'`
    - `<= 45%`: `'warning'` (numeric `#fbbf24`)
    - `<= 20%`: `'critical'` (numeric `#f87171` + `lvCriticalPulse 600ms ease-in-out infinite`)
- **Touch Controls**: The original web app currently gates out touch devices (`TouchUnsupportedScreen.jsx`), so **no touch toggle button** exists in `MazeViewport3D.jsx`—Android must add one.
- **Persistence (`App.jsx:1671–1719`, `cloudSaveRestoration.js:379, 470`, `unsavedProgress.js:58–88`)**:
  - Live `engine.battery` is sampled for cloud manual saves, autosaves, and unsaved-progress fingerprinting, and restored into `engine.setBattery()` on load / level sync.
  - `flashlightActive` (on/off boolean) is **not** persisted across saves or level-reload resets (always boots `false`).

---

## 6. Asset Inventory & Reusability Assessment

| Asset Type | Web Source / Mechanism | External Files? | Android Expo Reusability & Adaptation |
| :--- | :--- | :--- | :--- |
| **3D Flashlight/Torch Mesh** | None (light-only rig) | None | N/A — reproduces 1:1 with zero model assets required. |
| **Textures / Beam Cookies** | None (standard Three.js `SpotLight` smooth cone + `penumbra`) | None | N/A — standard WebGL/GLSL `SpotLight` shader via `three`. |
| **Audio Click Cue** | `audioSynthesis.js` Web Audio API (`OscillatorNode` + `AudioBufferSourceNode` + `BiquadFilterNode`) | None | **Requires adaptation**: Expo native lacks browser `AudioContext`. Either pre-render/bundle two tiny `.wav` assets (`flashlight_on.wav`, `flashlight_off.wav` generated from the exact synth parameters above) for `expo-av`/`expo-audio`, or use `react-native-audio-api`. |
| **HUD Battery Icon & Hiding Alert Copy** | Inline JSX SVG in `MazeViewport3D.jsx:2562–2574` + CSS states in `maze.css` | None | Directly portable as `react-native-svg` + React Native styles/animations. |
| **Spirit Lantern Pickup Prop** *(secondary)* | Procedural `THREE.Group` cage + glowing core (`buildCollectibles.js:850–970`) | None | Pure Three.js geometry/materials; directly reusable in `expo-gl` + `three`. |

---

## 7. Exact Production Source References & Call Graph

### 7.1 Minimum Set of Files to Inspect When Porting
1. `src/game/three/MazeSceneEngine.js` — Owns `spotlight`, `spotlightTarget`, `flashlightRig`, `battery`, `_syncFlashlightRig()`, `toggleFlashlight()`, `setBattery()`, `restoreBattery()`, `_isFlashlightLit()`, `_updateFlashlightShadowCache()`, `_syncFlashlightShadowSettings()`, `_prewarmFlashlightResources()`, `stepFrame()` drain/recharge/flicker, `resetCombat()`, and `dispose()`.
2. `src/game/three/CameraRig.js` — Defines coordinate conventions (`YXZ`, `-Z` forward), eye height (`1.65 m`), `firstPersonForwardOffset` (`0.095 m`), `getLookDirection()` vs `getCameraLookDirection()` (critical for `free-look`), and hiding/arrival camera poses.
3. `src/game/mechanics/hidingConfig.js`, `src/game/three/HidingSpotAgent.js`, `src/game/three/HidingSpotManager.js`, `src/game/three/EnemyAgent.js` — Cover leak rates, `flashlightDetectRange`, and LOS compromise logic.
4. `src/game/three/audioSynthesis.js` (`triggerFlashlightCue`) & `src/game/three/HorrorAudioEngine.js` (`onFlashlightToggle`) — Sound effect parameters.
5. `src/hooks/useContinuousInput.js` & `src/game/three/threeConfig.js` — Keybinding normalization (`flashlight: 'l'`) and interactive state gating.
6. `src/components/game/MazeViewport3D.jsx` & `src/styles/maze.css` — HUD battery gauge thresholds (`45%`, `20%`), glow states, hiding leak alert text, and React/engine synchronization.
7. `src/game/mechanics/collectiblesConfig.js` & `src/game/engine/gameReducer.js` — `ENERGY_CELL` (`+30%`, full rejection) & battery state persistence hooks (`src/App.jsx`, `src/game/engine/cloudSaveRestoration.js`).
8. `src/game/three/buildPlayer.js` & `src/game/three/playerGeometry.js` — Confirms absence of 3D mesh and chest clearance at `z = -0.45 m`.

### 7.2 Runtime Lifecycle Call Graph
```text
INIT (MazeSceneEngine constructor, lines 1152-1180)
  ├── create SpotLight(0xfff9e6, 0, 48, PI*0.31, 0.62, 1.35), visible = true
  ├── create Object3D spotlightTarget -> spotlight.target
  ├── create Group flashlightRig ('YXZ') -> scene.add(flashlightRig)
  ├── _syncFlashlightRig() -> parent to camera (FP) or flashlightRig (TP)
  └── _applyRendererSettings() -> _syncFlashlightShadowSettings() (PCFShadowMap, autoUpdate = false)

MAZE LOAD / RESIZE (_prewarmFlashlightResources, lines 10540, 10872)
  └── keep spot.visible = true -> renderer.compile(scene, camera) -> pre-warm shadow RT

PLAYER INPUT (useContinuousInput -> MazeViewport3D.handleToggleFlashlight)
  └── gated by isInteractive -> engine.unlockAudio() -> engine.toggleFlashlight() (line 6850)
        ├── flip flashlightActive
        ├── _syncFlashlightRig()
        ├── spotlight.intensity = lit ? 11.5 : 0
        ├── _updateFlashlightShadowCache()
        ├── audioEngine.onFlashlightToggle(flashlightActive)
        └── _onFlashlightChange(flashlightActive)

PER FRAME (MazeSceneEngine.stepFrame, lines 11014-12000)
  ├── if (isPaused) return false
  ├── elevator spawn/extraction/movement/hiding controllers -> _syncFlashlightRig()
  ├── battery step (lines 11685-11694):
  │     ├── active: battery -= 4.0 * dt -> if <= 0: force OFF + audio + callback
  │     └── inactive: battery = min(100, battery + 12.0 * dt)
  ├── _onFrame(payload) -> updates MazeViewport3D battery DOM refs directly
  ├── low-battery flicker (lines 11742-11754): if battery < 25 step 11.5 <-> 8.51
  ├── hidingSpotManager.update(dt, { flashlightActive: active && battery > 0 })
  ├── enemyManager.update(dt, { hidingSpot: getEnemyPerceptionContext(lit) })
  ├── cameraRig.update(dt) -> _syncFlashlightRig()
  └── renderFrame() -> _updateFlashlightShadowCache() -> renderer.render(scene, camera)

DISPOSE (MazeSceneEngine.dispose, lines 12220-12246)
  └── dispose spotlight.shadow.map, clear target, remove & dispose spotlight, target, and flashlightRig
```

---

## 8. Android Expo Implementation Requirements & Adaptation Points

1. **Preserve Shader Stability (`visible = true`, `intensity = 0`)**:
   In `expo-gl` + `three`, OpenGL ES shader compilation on mobile drivers causes severe frame hitches. Keep `spotlight.visible = true` and pre-warm with `renderer.compile()` just like web.
2. **Mobile GPU Shadow-Map Budget**:
   Web `'high'` uses a `1024x1024` `PCFShadowMap` with manual cache invalidation (`_flashlightShadowCache`), and disables shadows completely on software/performance presets (`qualityPreset === 'performance'`). On Android, verify GPU frame times; defaulting to `512x512` (or retaining the dynamic `_flashlightShadowCache` so stationary frames skip shadow passes) is essential to hold 60 fps on mid-tier Adreno/Mali GPUs. Wait to test actual `expo-gl` `SpotLight` shadow precision—`-0.0006` bias / `0.025` normalBias may need verification on 16-bit/24-bit mobile depth buffers.
3. **Dedicated Touch HUD Control**:
   Since mobile lacks a keyboard `'l'` binding, add a dedicated on-screen **Torch/Flashlight toggle button** (or interactive battery HUD button) gated by the same `isInteractive` conditions (disabled during pause, arrival/spawn/extraction sequences, win, and game over).
4. **Audio Synthesis Port**:
   Generate static PCM/WAV buffers (or pre-baked `.wav` files matching the exact triangle sweep + `2200 Hz` highpass noise envelope in `triggerFlashlightCue`) and play via Expo audio playback rather than trying to use browser `AudioContext`.
5. **Preserve FP/TP Re-Parenting & `free-look` Rules**:
   If Third-Person mode is supported on Android, port `_getEffectiveThirdPersonPresentation()` and `_syncFlashlightRig()` verbatim so the spotlight attaches to `camera` at `(0, -0.05, 0)` in FP and switches to `flashlightRig` at chest height `1.35 m` (`z = -0.45 m`) in TP.

---

## 9. Uncertainties, Confirmed Gaps & Readiness Verdict

### Confirmed Gaps / Deliberate Non-Features in Web Source
- **No 3D torch model or handheld mesh** exists in the web version (`EMPTY_HANDS` stays empty). If an Android-only visual prop is ever desired later, that would be a net-new addition outside web parity.
- **No volumetric beam / dust-cone shader**: Fog (`FogExp2`) and unlit `Points` dust are environmental only; the beam effect comes purely from Three.js `SpotLight` cone + penumbra (`0.62`) against dark corridors.
- **Passive recharge + Energy Cells coexistence**: In the web engine (`MazeSceneEngine.js:11692–11694`), the battery automatically recharges at `12 %/s` whenever off, **and** `Energy Cell` pickups also add `+30%` immediately. Reproduce both behaviors for exact gameplay parity.
- **Reduced Motion omission**: Low-battery `<25%` square-wave flicker does **not** check `reducedMotion` in the web engine (if desired as an Android accessibility enhancement, note it diverges from web parity).

### Verification Uncertainty for Native Target
- `expo-gl` + `three@0.187.0` SpotLight shadow map rendering (`shadow.focus`, `radius`, `bias`, and PMREM `RoomEnvironment`) cannot be validated in this web-only repo and must be runtime-tested on physical Android hardware.

### Readiness Verdict
**READY FOR ANDROID IMPLEMENTATION.** Every visual parameter, attachment transform, shadow-cache heuristic, battery/flicker curve, stealth leak interaction, audio synthesis envelope, HUD threshold, and lifecycle hook has been completely extracted from the web source of truth.
