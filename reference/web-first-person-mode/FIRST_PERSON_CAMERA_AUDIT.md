# First-Person Camera Audit — Executive Summary & Architecture

> **Source Truth**: All facts below are verified directly from the **THE ABYSS** web codebase.

## 1. Key Architectural Discoveries

1. **First-Person is the Default Camera Mode**  
   `DEFAULT_GAMEPLAY_SETTINGS.cameraMode` (`src/utils/persistence.js:42`) and `DEFAULT_CAMERA_CONFIG.mode` (`src/game/three/CameraRig.js:25`) both initialize to `CAMERA_MODES.FIRST_PERSON` (`'first-person'`).
2. **Embodied First-Person Body — NOT Full-Model Hiding**  
   Unlike naive first-person implementations that hide the entire player character (`_playerGroup.visible = false`), THE ABYSS renders an **embodied body** (`PLAYER_PRESENTATION_MODES.FP_EMBODIED`, `src/game/three/MazeSceneEngine.js:256-260`). Looking down reveals the torso jacket, harness straps, cargo trousers, boots, and empty-handed arms—while shifting the entire body backward by `0.075m` (`FP_EMBODIED_BODY_REAR_OFFSET`) and hiding the rear backpack and near-camera head/neck geometry.
3. **Dedicated Camera-Parented First-Person Weapon Rig (`0.38` Scale)**  
   When the Flare Gun is equipped in first-person, `MazeSceneEngine` hides the world-body arms (`_fpWorldArmsHidden = true`) to prevent duplicate arms and reveals `FirstPersonWeaponRig` (`src/game/three/FirstPersonWeaponRig.js`), which is parented directly to `this.camera` at `FP_WEAPON_CAMERA_SCALE = 0.38` so the weapon and forearms sit strictly beyond `camera.near` (`0.10m`) and inside corridor clearance.
4. **Zero-Lag Horizontal Camera + Bounded Vertical Smoothing**  
   During normal first-person traversal, `CameraRig` applies **exact XZ lockstep** (`camera.position.x = _targetPos.x`, `camera.position.z = _targetPos.z`) so sprinting never causes camera spring lag behind the head or into corridor walls, while smoothing only vertical Y (`firstPersonVerticalSmoothing = 24`, capped to `±0.035m` max lag) for smooth floor pipe step-overs (`CameraRig.js`).
5. **Dual-Mode Flashlight Parenting**  
   `this.spotlight` and `this.spotlightTarget` are dynamically re-parented directly to `this.camera` during active first-person view (`MazeSceneEngine.js:_syncFlashlightRig`), then re-parented back to `this.flashlightRig` (at chest height `playerY + 1.35`) when entering third-person presentation.
6. **Live Mode Toggle via Locked `C` Key (Stored in Preferences, Not Run Saves)**  
   Switching between `'first-person'` and `'third-person'` works live mid-gameplay via the non-rebindable `C` key (`src/hooks/useContinuousInput.js:304`, `src/components/settings/settingsConfig.js`). Interestingly, the `SettingsView` UI does **not** expose a camera-mode dropdown in `gameplaySettings`; toggling `C` directly updates React settings state, `localStorage`, and debounced Firestore preferences (`players/{uid}/settings/preferences`), while manual/auto run save slots do **not** store `cameraMode`.

---

## 2. Three.js Coordinate, Euler, and Camera Calibration

| Property | Exact Web Value | Source Reference |
|---|---|---|
| Up Axis | `+Y` (`floor = 0`, `WALL_HEIGHT = 3.0m`) | `src/game/world/worldCoords.js:8-12` |
| Grid Cell Size | `CELL_SIZE = 4.0m` | `src/game/world/worldCoords.js:11` |
| Camera Euler Order | `'YXZ'` (`camera.rotation.order = 'YXZ'`) | `src/game/three/CameraRig.js`, `MazeSceneEngine.js` |
| Yaw Convention | `yaw = 0` looks along `-Z` (North); `+yaw` rotates left/CCW; facing forward vector is `(-sin(yaw), 0, -cos(yaw))` | `CameraRig.js` |
| Pitch Convention | Positive `pitch` tilts camera upward (`+Y`), clamped to `[-Math.PI / 2.2, +Math.PI / 2.2]` (`≈ ±81.82°`) | `CameraRig.js:47-48` |
| Camera Near / Far Planes | `near = 0.10m`, `far = 400m` | `MazeSceneEngine.js` (`DEFAULT_CONFIG`), `mazeConfig.js:14` |
| Player Movement Collision Radius | `PLAYER_RADIUS = 0.75m` (corridor AABB/circle sweep) | `worldCoords.js:13`, `DEFAULT_MOVEMENT_CONFIG` (`MazeSceneEngine.js:206`) |
| Player Visual Silhouette Radius | `DEFAULT_PLAYER_MODEL_CONFIG.radius = 0.34m` | `buildPlayer.js:24` |
| Player Eye Height | `eyeHeight = 1.65m` (matches sculpted head `1.52 + 0.136 = 1.656m`) | `CameraRig.js:28`, `playerGeometry.js` |
| FP Forward Eye Offset | `firstPersonForwardOffset = 0.095m` along camera facing forward | `CameraRig.js:29` |
| Base FOV Range / Default | `55°–85°` (step `5°`), default `65°` | `threeConfig.js:10-12` |
| Aspect-Aware Vertical FOV | `resolveAspectAwareVerticalFov(effectiveBaseFov, aspect)` (`1.5 <= aspect <= 1.8` unadjusted; expands on `< 1.5` portrait/narrow; dampens on `> 1.8` ultrawide) | `threeConfig.js:50-90` |

---

## 3. End-to-End Runtime Execution Flow (Web)

1. **Initialization (`MazeViewport3D.jsx` + `MazeSceneEngine.js`)**:
   - React reads normalized settings (`settings.gameplay.cameraMode`, `fieldOfView`, `cameraShake`, `thirdPersonCameraMode`, `controls.mouseSensitivity`, `invertY`) and passes them into `MazeSceneEngine`.
   - `MazeSceneEngine` constructs `PerspectiveCamera` with `resolveAspectAwareVerticalFov(fov, aspect)`, creates `CameraRig` initialized with `mode` and `thirdPersonMode`, instantiates `FirstPersonWeaponRig` and parents `this._fpWeaponRig.root` directly to `this.camera`, and calls `this._syncFlashlightRig()`.
2. **Input Acquisition (`viewportPointerCapture.js` + `useContinuousInput.js`)**:
   - Pointer Lock mouse `movementX/movementY` (or fallback pointer-drag delta scaled by `touchLookSensitivity`) calls `engine.applyLookDelta(dx, dy)` which forwards to `cameraRig.rotateLook(dx, dy)`.
   - `KeyC` (`cameraSwitch`) in `useContinuousInput` invokes `onCameraToggle` -> `App.jsx:handleToggleCameraMode()` -> updates `settings.gameplay.cameraMode` -> `MazeViewport3D` syncs `engine.setCameraMode(nextMode)`.
3. **Per-Frame Update (`MazeSceneEngine.render / step`)**:
   - Movement computes forward/right movement directions from `cameraRig.getMoveAxes()` (based on `_yaw` in FP / `CHARACTER_FOLLOW`, or `_orbitYaw` in `FREE_LOOK`).
   - `_stepFirstPersonHazardClearance()` dynamically lowers/shifts body if crouched hazards approach `camera.near`.
   - `_stepFirstPersonBodyFollow()` updates body yaw deadzone/twist/lean vs. camera look yaw.
   - `cameraRig.update(delta)` updates `_transitioning` / `_fpSettling` / eye position / quaternion + shake.
   - `_stepCameraVisibilityHandoff()` resolves TP↔FP visibility threshold (`0.42m` / `0.40m`).
   - `_syncFlashlightRig()`, `_syncFirstPersonHeadVisibility()`, `_syncWeaponPresentationVisibility()`, `_updateFirstPersonWeaponRig(delta)`, and `_syncCameraAimFov()` finalize frame state prior to `renderer.render(scene, camera)`.
