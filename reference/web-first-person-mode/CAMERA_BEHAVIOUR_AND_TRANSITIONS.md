# Camera Behaviour, Collision, Hiding Poses, and Mode Transitions

> **Source Truth**: Extracted directly from `src/game/three/CameraRig.js`, `src/game/three/threeConfig.js`, `src/game/mechanics/hidingConfig.js`, `src/game/engine/levelArrivalSequence.js`, and `src/game/three/MazeSceneEngine.js`.

---

## 1. First-Person Eye Positioning (`CameraRig._computeFirstPersonEyePosition`)

In normal active traversal (`mode === CAMERA_MODES.FIRST_PERSON`), `CameraRig` derives the camera eye position analytically from `_playerPos` and `_yaw` rather than reading world matrices from a head bone (preventing feedback jitter when head meshes are hidden or body follow lags):

### A. Normal Gameplay Eye Formula
- **Vertical Y**: `_playerPos.y + config.eyeHeight` (`1.65m` default; modified dynamically downward by `MazeSceneEngine` when `arrivalPose` or `_fpHazardClearance.eyeOffsetY` is applied via `cameraRig.setPlayerPosition(x, y + offset, z)`).
- **Horizontal XZ**: Player origin + forward eye projection:
  $$\text{eyeX} = \text{playerPos.x} - \sin(\text{yaw}) \times \text{forwardOffset}$$
  $$\text{eyeZ} = \text{playerPos.z} - \cos(\text{yaw}) \times \text{forwardOffset}$$
  where `DEFAULT_CAMERA_CONFIG.firstPersonForwardOffset = 0.095` (`CameraRig.js:29`).
- **Why this matters**: Combined with `FP_EMBODIED_BODY_REAR_OFFSET = 0.075` on the player's `presentationPivot.position.z`, the camera eye sits `0.095 + 0.075 = 0.17m` in front of the torso centerline while remaining well inside `PLAYER_RADIUS` (`0.75m`) and inside visual silhouette radius (`0.34m`).

### B. Inter-Level Arrival Pose (`_arrivalPose`)
Computed by `computeInterLevelArrivalCameraPose()` (`src/game/engine/levelArrivalSequence.js`):
- Smoothly fades out as elevator doors open (`doorProgress` from `0.0` to `cameraHandoffDoorThreshold = 0.40`).
- **Non-reduced motion weights**:
  - `backOffset = 0.26 * cabinWeight` (swept backward using `_sweepClearFraction(eye, backOffset)` against `maze.grid` so it never clips behind the elevator back wall).
  - `eyeOffsetY = -0.05 * cabinWeight`.
  - `pitchOffset = -0.032 * cabinWeight` (`-1.83°` downward glance on elevator cabin floor).
- Under `reducedMotion: true`, `backOffset`, `eyeOffsetY`, and `pitchOffset` are all `0`.

### C. Hiding Spot First-Person Overrides (`_hidingCameraOverride`)
When concealing inside any of the 8 hiding spot archetypes (`HidingSpotAgent.getCameraPose()` + `src/game/mechanics/hidingConfig.js`):
- `fpEyeHeight`: overrides `config.eyeHeight` when supplied (e.g., Floor Hatch uses `eyeHeight: 1.14` for TP vs. `fpEyeHeight: 1.39` for FP so camera sits cleanly above hatch frame).
- `fpForwardOffset`: overrides `0.095m` (e.g., Wall Alcove sets `fpForwardOffset: 0.11`, Floor Hatch sets `fpForwardOffset: 0.08`).
- `anchorOffset` (`{ forward, up }` along `wallYaw` outward vector `(sin(wallYaw), cos(wallYaw))`) shifts the camera origin inside the compartment (cupboard, crawlspace, machinery, shelves, alcove, curtains, platform).
- `yawHalfArc`, `minPitch`, `maxPitch`: clamps look rotation relative to `wallYaw` (e.g., Metal Cupboard restricts `yawHalfArc = 0.38 rad ≈ ±21.8°`, `minPitch = -0.26`, `maxPitch = 0.28`; Floor Hatch allows `±0.52 rad` yaw and down to `-0.52 rad` pitch).

---

## 2. Smoothing, Anti-Lag, and Settle Timing

`CameraRig.update(delta)` explicitly separates normal first-person tracking from transitions:

| Phase | XZ Camera Position | Vertical Y Position | Camera Orientation |
|---|---|---|---|
| **Normal Active FP** | **Direct lockstep**: `cam.x = target.x`, `cam.z = target.z` (zero horizontal spring lag so sprinting never clips camera into neck/walls) | **Fast damped Y with tight ceiling**: `alphaY = 1 - exp(-24 * dt)` (`firstPersonVerticalSmoothing = 24`), clamped delta `(targetY - cam.y)` within `±0.035m` (`firstPersonMaxVerticalLag = 0.035`) | Exponential slerp to target `_targetQuat` (`rotationSmoothing = 18`) + instantaneous `_shakePitch` / `_shakeRoll` |
| **FP Settle Window** (`_fpSettling`) | `0.12s` smoothstep position lerp (`firstPersonSettleDuration = 0.12`) triggered automatically when exiting hiding or ending an arrival cabin offset | Smoothstep lerp | Smoothstep + slerp |
| **TP ↔ FP Transition** (`_transitioning`) | `0.35s` cubic smoothstep (`t*t*(3 - 2*t)`) from snapshot `_transitionStartPos` to dynamic `_targetPos` | Same `0.35s` smoothstep | Quaternion slerp from `_transitionStartQuat` to `_targetQuat` |
| **Third-Person Follow / Free Look** | `positionSmoothing = 14` exponential damp | Same `positionSmoothing = 14` | Slerp (`rotationSmoothing = 18`) |

---

## 3. Look Rotation, Sensitivity, and Pitch/Yaw Limits

- **`CameraRig.rotateLook(deltaX, deltaY)`**:
  - Multiplies pixel delta by effective sensitivity (`config.sensitivity`, default `0.0022 rad/px`).
  - `yaw -= deltaX * sens` (clamped/wrapped smoothly; unlimited 360° horizontally unless inside a `hidingCameraOverride` with `yawHalfArc < Math.PI`).
  - `invertSign = config.invertY ? 1 : -1`
  - `pitch = clamp(pitch + deltaY * sens * invertSign, minPitch, maxPitch)`
- **Pitch Bounds**:
  - Standard FP & `CHARACTER_FOLLOW` TP: `[-Math.PI / 2.2, +Math.PI / 2.2]` (`±1.428 rad ≈ ±81.82°`).
  - `FREE_LOOK` TP: `[-(Math.PI/2 - 0.015), +(Math.PI/2 - 0.015)]` (`≈ ±89.14°`) with `freeLookMinY = 0.16` floor clearance.
- **Sprint & Movement Coupling**:
  - In FP (and `CHARACTER_FOLLOW`), `cameraRig.getMoveAxes()` derives forward `(-sin(yaw), 0, -cos(yaw))` and right `(cos(yaw), 0, -sin(yaw))` strictly from camera `_yaw`. Sprinting does **not** lock camera yaw or restrict look sensitivity (`movementConfig` sprint speed is `9.0 m/s` vs walk `5.5 m/s`).

---

## 4. Camera Wall Collision & Clipping Prevention

- **Third-Person Mode**: `CameraRig._sweepClearFraction(anchor, target)` ray/grid-steps against `maze.grid` (`CELL_TYPES.WALL`) using `cameraCollisionRadius = 0.35m` (plus corridor wall padding) and clamps height to `MAX_THIRD_PERSON_HEIGHT = 2.75m` (`WALL_HEIGHT = 3.0m`) so TP cameras never enter ceiling slabs or walls.
- **First-Person Mode**: No continuous rear-collision sweep is run for normal FP because:
  1. Player cylinder movement keeps body center at least `PLAYER_RADIUS = 0.75m` from `CELL_TYPES.WALL` boundaries (`0.75m >> 0.095m` forward eye offset + `0.10m` near plane).
  2. When arrival pose applies `backOffset = 0.26m`, `CameraRig` sweeps `_sweepClearFraction` backward so the camera stays inside the elevator cabin.
  3. When crouching/repairing floor hazards, `MazeSceneEngine._stepFirstPersonHazardClearance()` dynamically guards `camera.near = 0.10m` against the player's own head/collar meshes and checks rear wall clearance (`FP_HAZARD_REAR_WALL_RADIUS = 0.24m`).

---

## 5. Camera Mode Switching & Visibility Handoff (`C` Key)

- **Trigger**: Fixed hotkey `C` (`cameraSwitch` action in `useContinuousInput.js:304`). Blocked in `MazeSceneEngine.setCameraMode()` only if `this.isDisposed`, `this.isGameOver`, or `this.hasWon` (Wait: note `MazeSceneEngine.toggleCameraMode()` simply alternates `FIRST_PERSON` ↔ `THIRD_PERSON` during gameplay).
- **Orientation Preservation (`CameraRig.setMode`)**:
  - `FP -> TP`: Preserves `_yaw` as `_orbitYaw = _yaw` and `_orbitPitch = clamp(_pitch, freeLookMinPitch, freeLookMaxPitch)` (`CAMERA_MODES.THIRD_PERSON` restores the previously selected `cameraDistancePreset` — Close `2.4m`, Medium `4.2m`, or Far `6.2m`).
  - `TP -> FP`: Restores/preserves look direction without snapping movement position (`_yaw` in `CHARACTER_FOLLOW` is identical; in `FREE_LOOK`, `yaw` aligns to camera look direction).
- **Weapon ADS Cancellation**: Switching modes cancels active aiming (`setWeaponAiming(false)` during camera transitions in `MazeSceneEngine`), while keeping equipped slot, ammo, and reload progress intact.
- **Spawn & Extraction Scripted Sequences (`MazeSceneEngine.js:11095-11320`)**:
  - During start elevator descent/impact/exit (`spawnSequence`), FP receives `fpEyeOffsetY`, `fpCameraPitch`, and `fpCameraRoll` head-bob/impact cues (scaled down to `0.22x` / `0.35x` in TP, or `0` if `reducedMotion` or `!cameraShakeEnabled`).
  - During exit extraction (`elevatorExtractionSequence`), FP applies `extState.y + extState.fpEyeOffsetY` and camera vibration roll while doors seal and the lift departs.
- **Visibility Handoff Hysteresis (`MazeSceneEngine.js:5700-5820`)**:
  - Switching `TP -> FP` does **not** pop the third-person model away at `t = 0`: `_isShowingFullPlayerDuringFpHandoff()` keeps `PLAYER_PRESENTATION_MODES.FULL` visible until Euclidean distance `camera.position -> eyeWorldPos <= 0.42m` (`CAMERA_TRANSITION_FP_HIDE_DISTANCE`), or after fallback `0.15s` post-transition (`CAMERA_TRANSITION_SETTLE_FALLBACK_SEC`).
  - Switching `FP -> TP` hides the TP model via `_isHidingPlayerDuringTpHandoff()` until camera recedes to `>= 0.40m` (`CAMERA_TRANSITION_TP_SHOW_DISTANCE`), or `0.15s` post-transition fallback.
