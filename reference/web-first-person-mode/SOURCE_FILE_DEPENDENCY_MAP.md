# Source File Dependency Map & Classification

> **Audit Scope**: Classifies every file inspected in the web repository regarding its role in First-Person Camera Mode and its portability to the native **Expo SDK 58 / React Native 0.88.2 / Three.js 0.187 / expo-gl** Android codebase.

---

## 1. Classification Definitions

- **`DIRECT REFERENCE COPY`**: Pure Three.js (`0.187`-compatible) or pure JavaScript logic with zero browser DOM dependencies (or safely guarded `typeof window === 'undefined'`), copied **byte-for-byte** into `/reference/web-first-person-mode/src/...` as a self-contained closed subgraph.
- **`PARTIAL REFERENCE`**: Contains indispensable first-person state machines, integration glue, or formulas coupled to a larger web-only class/UI module; **not** copied verbatim due to size/coupling—reimplement only the documented subsystems natively on Android.
- **`ARCHITECTURAL REFERENCE ONLY`**: React DOM UI, browser pointer-lock capture, Firebase web SDK sync, or `localStorage` persistence; informs Android UX, settings schema, and contracts without sharing code.
- **`NOT REQUIRED`**: World/level/menu/audio systems orthogonal to first-person camera porting.

---

## 2. Closed Dependency Subgraph (`DIRECT REFERENCE COPY` — 15 Files)

Every local `import` inside these 15 copied files resolves strictly inside `/reference/web-first-person-mode/src/`:

| Copied File (`src/...`) | Role in FP Mode | Internal Dependencies | External / Runtime Dependencies & Expo Portability Notes |
|---|---|---|---|
| `src/game/three/CameraRig.js` | Authoritative FP/TP camera positioning, `0.35s` transition, `0.12s` FP settle, pitch/yaw bounds, XZ lockstep, bounded Y smoothing, collision sweep, hiding & arrival pose | `mazeConfig.js`, `worldCoords.js`, `threeConfig.js` | `three` only. **Zero DOM globals**. Directly portable. |
| `src/game/three/threeConfig.js` | `CAMERA_MODES`, `THIRD_PERSON_CAMERA_MODES`, FOV bounds (`55–85°`), `resolveAspectAwareVerticalFov`, distance presets, quality presets | None | Pure JS. `prefersReducedMotion()` guards `typeof window === 'undefined'`. Directly portable. |
| `src/game/three/FirstPersonWeaponRig.js` | Camera-parented (`0.38` scale) FP arms + Flare Gun, ADS sight centering, walk/sprint/inertia sway, recoil, 7-phase break-action reload | `playerGeometry.js`, `playerTextures.js`, `buildFlareGun.js`, `flareGunConfig.js` | `three` only. **Zero DOM globals**. |
| `src/game/three/buildFlareGun.js` | Procedural break-action Flare Gun mesh builder, hinged barrel, brass rimmed shell, hammer spur, iron sights, muzzle marker | None | `three` only. **Zero DOM globals**. |
| `src/game/three/buildPlayer.js` | Assembles explorer rig (`presentationPivot`, `headPivot`, `neckPivot`, `rearBackpackMeshes`, `leftShoulderPivot`, `rightShoulderPivot`, `rightWeaponSocket`, `tp-flare-gun`) | `worldCoords.js`, `playerGeometry.js`, `playerTextures.js`, `sharedResources.js`, `buildFlareGun.js`, `FirstPersonWeaponRig.js` | `three` only. **Zero DOM globals**. |
| `src/game/three/playerGeometry.js` | Procedural sculpted geometries (`buildArmSegmentGeometries` reused by `FirstPersonWeaponRig`, plus torso/head/legs/pelvis) | `geometryOptimization.js` | `three` only. Uses `mergeIndexedGeometries`. |
| `src/game/three/playerTextures.js` | Procedural `DataTexture` maps + `PLAYER_MATERIAL_SPECS` + `PLAYER_PALETTE` | `sharedResources.js` | `three` (`THREE.DataTexture`) — verify `DataTexture` uploads cleanly on `expo-gl` (supported in Three.js 0.187; can scale texture quality preset on low-RAM Android). |
| `src/game/three/geometryOptimization.js` | `mergeIndexedGeometries` & face-cull helpers | None | Imports `mergeGeometries` from `three/examples/jsm/utils/BufferGeometryUtils.js`. **Metro note**: verify `three/examples/jsm/...` package export resolution in Expo SDK 58 Metro config. |
| `src/game/three/sharedResources.js` | `WeakSet`/`Set` shared geometry/texture tracking & cleanup registry | None | Pure JS (`WeakSet`, `Set`). Zero DOM globals. |
| `src/game/mechanics/flareGunConfig.js` | `WEAPON_SLOTS`, `WEAPON_STATES`, ADS/reload durations (`1.65s`), `evaluateFlareReloadTimeline`, ballistics constants (`FLARE_AIM_RAY_DISTANCE = 48`) | `src/utils/rng.js` | Pure JS. Zero DOM globals. |
| `src/game/mechanics/hidingConfig.js` | `fpEyeHeight`, `fpForwardOffset`, `anchorOffset`, `yawHalfArc`, `minPitch`, `maxPitch` for all 8 hiding spot types | None | Pure JS. Zero DOM globals. |
| `src/game/world/worldCoords.js` | `CELL_SIZE = 4`, `WALL_HEIGHT = 3`, `PLAYER_RADIUS = 0.75`, `gridToWorld`, `worldToGrid` | None | Pure JS. Zero DOM globals. |
| `src/game/generation/mazeConfig.js` | `CELL_TYPES` (`PATH = 0`, `WALL = 1`) & dimension bounds | None | Pure JS. Zero DOM globals. |
| `src/utils/rng.js` | Deterministic FNV-1a + Mulberry32 PRNG required by `flareGunConfig.js` | None | Pure JS. Zero DOM globals. |
| `src/components/game/centerCrosshairState.js` | Pure state & visibility selector logic for reticle states (`WEAPON_AIMING`, `WEAPON_READY`, `WEAPON_NEEDS_RELOAD`, etc.) | `flareGunConfig.js` | Pure JS. Zero React/DOM imports (`CenterCrosshair.jsx` handles DOM). |

---

## 3. Partial, Architectural, and Excluded Web Files

| Web Source File | Classification | Why / What Android Uses Instead |
|---|---|---|
| `src/game/three/MazeSceneEngine.js` (12,475 lines) | **`PARTIAL REFERENCE`** | Monolithic web Three.js orchestrator owning WebGLRenderer, canvas host, all hazards, enemies, hiding controllers, and audio. **Extract & port only**: `_cameraVisibilityHandoff`, `_setPlayerPresentationMode`, `_shouldShowFirstPersonSeparatedHead`, `_stepFirstPersonBodyFollow`, `_syncFlashlightRig`, `_syncWeaponPresentationVisibility`, `_getEffectiveVerticalFov`, `_stepFirstPersonHazardClearance`, and raycast+point-blank sweep firing logic into Android `NativeSceneSession` / `PlayerController`. |
| `src/game/three/PlayerAnimator.js` (7,691 lines) | **`PARTIAL REFERENCE`** | Drives full-body kinematics + 10 hazard animations + 8 hiding animations. **Extract & port**: `fpEmbodiedActive`, `fpLookYawDelta`, `fpLookPitch`, `fpLeanScale` (`0.35`), and `fpLookYawTwistFactor` (`0.3`) spine/lean modulation into Android `PlayerController` / animator. |
| `src/game/mechanics/flareProjectilePhysics.js` | **`PARTIAL REFERENCE`** | Swept projectile segment checks (`findEarliestEnvironmentHit`, `resolveSweptFlareStep`); imports `propCollision.js`. Port `[eyePos -> muzzlePos]` obstruction guard natively using Android's collision index. |
| `src/game/engine/levelArrivalSequence.js` | **`PARTIAL REFERENCE`** | Only `computeInterLevelArrivalCameraPose` & `DEFAULT_ARRIVAL_CONFIG` (`backOffset = 0.26`, `eyeOffsetY = -0.05`, `pitchOffset = -0.032`) apply if Android implements inter-level elevator arrival; depends on `levelProgression.js` if imported wholesale. |
| `src/game/three/HidingSpotAgent.js`, `HidingSpotManager.js` | **`PARTIAL REFERENCE`** | `getCameraPose()` combines `hidingConfig.js` FP overrides with `wallYaw`. Reference for FP hiding limits (`yawHalfArc`, `minPitch`, `maxPitch`, `fpEyeHeight`). |
| `src/game/three/ElevatorExitSequence.js`, `ElevatorExtractionSequence.js` | **`PARTIAL REFERENCE`** | Supplies `fpEyeOffsetY`, `fpCameraPitch`, `fpCameraRoll` cues during spawn/extraction lifts. |
| `src/game/three/viewportPointerCapture.js` | **`ARCHITECTURAL REFERENCE ONLY`** | DOM Pointer Lock + mouse-drag capture (`delta * touchLookSensitivity * 0.0022`). Android replaces entirely with React Native multi-touch responder/PanResponder gesture look. |
| `src/hooks/useContinuousInput.js` | **`ARCHITECTURAL REFERENCE ONLY`** | Keyboard (`WASD`, `KeyC`, `KeyV`, `1/2`, `R`, `Shift`) frame loop. Replaced by Android virtual joystick, sprint handoff, look zone, and HUD buttons. |
| `src/components/game/MazeViewport3D.jsx` | **`ARCHITECTURAL REFERENCE ONLY`** | React DOM wrapper mounting `<canvas>` & overlays. Replaced by Android `GLView` (`expo-gl`) + native HUD components. |
| `src/components/game/CenterCrosshair.jsx` | **`ARCHITECTURAL REFERENCE ONLY`** | DOM SVG/CSS reticle consuming `centerCrosshairState.js`. Re-render reticle via React Native `View`/SVG overlay driven by ported `centerCrosshairState.js`. |
| `src/components/settings/SettingsView.jsx`, `settingsConfig.js`, `App.jsx` | **`ARCHITECTURAL REFERENCE ONLY`** | Shows settings wiring, locked `C` bind rationale, and `handleToggleCameraMode` persistence dispatch. |
| `src/utils/persistence.js`, `cloudSettingsService.js`, `useCloudSettingsSync.js`, `cloudSaveRestoration.js` | **`ARCHITECTURAL REFERENCE ONLY`** | Canonical settings v2 schema (`cameraMode`, `fieldOfView`, `cameraShake`, `touchLookSensitivity`, `invertY`), Firestore doc `players/{uid}/settings/preferences`, and proof that save slots exclude `cameraMode`. Replace `localStorage` with `AsyncStorage` on React Native. |
| `src/components/game/TouchUnsupportedScreen.jsx`, `src/utils/deviceSupport.js` | **`NOT REQUIRED`** | Web intentionally blocks touch devices; inverted on native Android. |
| `src/game/three/HorrorAudioEngine.js`, `audioSynthesis.js`, `buildMaze.js`, `Enemy*.js`, `Hazard*.js`, `*HidingController.js` | **`NOT REQUIRED`** | Orthogonal maze/audio/AI subsystems outside camera perspective porting. |
