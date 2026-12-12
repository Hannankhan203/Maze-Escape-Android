# Player Visibility, Embodied Body, and Camera-Coupled Animation

> **Source Truth**: Extracted directly from `src/game/three/MazeSceneEngine.js` (lines 214–265, 3780–4250, 5560–6615), `src/game/three/buildPlayer.js`, `src/game/three/playerGeometry.js`, and `src/game/three/PlayerAnimator.js`.

---

## 1. Presentation Architecture: Three Modes (`PLAYER_PRESENTATION_MODES`)

THE ABYSS does **not** use Three.js `camera.layers` bitmasks or a separate torso mesh for first-person leg/chest rendering. Instead, `MazeSceneEngine._setPlayerPresentationMode(mode)` toggles per-mesh `visible`, `castShadow`, and `rig.presentationPivot.position.z` directly on the single assembled player rig (`buildPlayer.js`):

1. `PLAYER_PRESENTATION_MODES.FULL` (`'full'`): Third-person gameplay, TP handoff window (`dist > 0.42m`), or awaiting eye settle (`camDistToEye > 0.14m` while hidden).
2. `PLAYER_PRESENTATION_MODES.FP_EMBODIED` (`'fp_embodied'`): Normal first-person traversal (and hiding entry/exit transitions when visible).
3. `PLAYER_PRESENTATION_MODES.FP_INTERACTION_ARMS` (`'fp_interaction_arms'`): Reserved mode showing only left/right arm subtrees (`leftShoulderPivot` / `rightShoulderPivot`, `castShadow = false`).

---

## 2. Exact Per-Part Visibility Matrix in `FP_EMBODIED`

| Player Part / Pivot | `FP_EMBODIED` Visibility | `castShadow` in FP | Dynamic Condition / Notes |
|---|---|---|---|
| **Torso Jacket & Chest** | **Visible** | `false` | Shifted backward via `rig.presentationPivot.position.z = 0.075` (+ hazard extra `0..0.065m`) so looking straight down displays coat/straps cleanly without clipping `camera.near = 0.10m`. |
| **Front Harness & Hardware** | **Visible** | `false` | Chest straps/buckles remain visible on look-down. |
| **Pelvis, Trousers, Boots** | **Visible** | `false` | Full lower body, knee pads, and walking/sprinting footfalls are visible when pitching camera downward (`pitch < -0.5`). |
| **Rear Backpack (`rearBackpackMeshes`)** | **Hidden** (`visible = false`) | `false` | Explicitly excluded (`!isRearBackpackMesh(obj)`) so rear pack geometry never intersects behind/around the camera origin. |
| **Head & Neck (`headPivot`, `neckPivot`)** | **Dynamically Hidden** (Normally `false`) | `false` | Controlled every frame by `_syncFirstPersonHeadVisibility()` using `_shouldShowFirstPersonSeparatedHead()`. Shows only if head center projects forward `>= 0.24m` AND distance `>= 0.24m` (with `0.04m`/`0.03m` hysteresis) and never while concealed or settling. |
| **World-Body Left/Right Arms** | **Conditional** | `false` | `_syncWeaponPresentationVisibility()` hides all non-weapon meshes inside `leftShoulderPivot` & `rightShoulderPivot` whenever `FirstPersonWeaponRig` is active (`_fpWorldArmsHidden = true`) to avoid duplicate arms; restores world arms automatically when empty-handed / holstered / repairing hazards! |
| **TP Flare Gun (`rightWeaponSocket`)** | **Hidden** (`visible = false`) | `false` | Managed exclusively by `_syncWeaponPresentationVisibility()`; hidden while `showFpRig === true` or in FP. |
| **FP Foreground Weapon + Arms** (`FirstPersonWeaponRig.root`) | **Visible** when Flare Gun drawn/reloading/holstering in settled FP | `false` | Parented directly to `this.camera` at uniform scale `0.38`. |
| **During Concealed Hiding (`isPlayerInActiveHidingController`)** | **Entire `_playerGroup.visible = false`** | `n/a` | Both FP and active hiding concealment hide `_playerGroup` (exceptions: machinery/floor-hatch cutaway rules apply in TP). |

---

## 3. First-Person Body Follow, Deadzone, Twist, and Lean

When standing still and rotating the mouse/camera in FP, the player's lower body does not spin robotically frame-for-frame with small head glances:

### A. Stationary Yaw Deadzone & Catch-Up (`MazeSceneEngine._stepFirstPersonBodyFollow`)
- `FP_STATIONARY_YAW_DEADZONE_RAD`: `40°` (`0.698 rad`) — looking left/right within `±40°` turns **only the upper spine/shoulders** while feet stay planted.
- `FP_STATIONARY_MAX_YAW_LAG_RAD`: `68°` (`1.187 rad`) — beyond `40°`, body yaw smoothly catches up at `7.5 /s` (`FP_STATIONARY_CATCHUP_RATE`), clamped never to lag further than `68°` from camera yaw.
- `FP_MOVEMENT_YAW_RECONCILE_RATE`: `14.0 /s` — the moment any locomotion (`moved === true` or `actualSpeed > 0.05`) begins, lower body aligns tightly to camera yaw (still keeping `0.008 rad` epsilon).
- In hiding transitions or hazard repairs, body follow resets immediately (`_resetFirstPersonBodyFollowState()`).

### B. Motion Sample Coupling to `PlayerAnimator.js`
`MazeSceneEngine._syncFirstPersonLookMotionSample()` populates:
- `fpEmbodiedActive: true` (when in active `FP_EMBODIED`)
- `fpLookYawDelta`: signed angular difference `normalizeAngleSigned(lookYaw - bodyYaw)`
- `fpLookPitch`: current camera pitch
- `fpLeanScale: 0.35`, `fpLookYawTwistFactor: 0.3` (damps forward sprint torso lean to `35%` in FP so sprinting chest doesn't poke toward the camera lens, while twisting upper spine/chest by `30%` of head-to-body yaw delta!).

---

## 4. Dynamic First-Person Hazard Clearance (`_stepFirstPersonHazardClearance`)

When interacting with crouched/low hazards (floor grates, steam repairs, electrical panels, falling pipes, etc.) in `FP_EMBODIED`, crouching pitches the torso/collar/head forward toward camera space. `MazeSceneEngine` computes per-frame world positions of `headPivot`, upper chest center, and collar back, and applies two bounded compensations:
1. **`eyeOffsetY` (Downward vertical guard)**: If any head/collar probe exceeds `headWorld.y + 0.166m` (`FP_HAZARD_HEAD_TO_EYE_Y` / `FP_HAZARD_COLLAR_TO_EYE_Y`) above camera eye, eye vertical offset tracks smoothly at `22.0 /s` (`32.0 /s` guard rate, `14.0 /s` release rate).
2. **`rearCompZ` (Rearward body slide)**: Ensures minimum horizontal torso clearance of `0.186m` (`FP_HAZARD_MIN_TORSO_CLEARANCE`) from camera, pushing `rig.presentationPivot.position.z` further back by up to `FP_HAZARD_MAX_EXTRA_REAR_Z = 0.065m`—after first sweeping `FP_HAZARD_REAR_WALL_RADIUS = 0.24m` against `maze.grid` so the player's back doesn't clip through corridor walls behind them!
