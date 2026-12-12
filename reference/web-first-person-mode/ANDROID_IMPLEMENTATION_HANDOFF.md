# Android Implementation Handoff & Staged Execution Plan

> **Purpose**: Actionable, verification-driven engineering roadmap for porting **THE ABYSS** First-Person Camera Mode into the existing native Expo SDK 58 Android project without regressing existing third-person gameplay.

---

## Stage 1 — Core First-Person Camera & Live Mode Toggle

### Target Modules
- Native `CameraRig`
- Native `threeConfig` / FOV utility
- Native `NativeSceneSession`
- Native HUD Camera Toggle + Settings persistence

### Implementation Checklist
1. Import/port `CAMERA_MODES`, `resolveAspectAwareVerticalFov`, `DEFAULT_CAMERA_CONFIG` FP fields (`eyeHeight = 1.65`, `firstPersonForwardOffset = 0.095`, `firstPersonSettleDuration = 0.12`, `firstPersonVerticalSmoothing = 24`, `firstPersonMaxVerticalLag = 0.035`, `minPitch/maxPitch = ±Math.PI/2.2`).
2. Implement `_computeFirstPersonEyePosition()` in native `CameraRig` (including `firstPersonForwardOffset` along `(-sin(yaw), -cos(yaw))`).
3. Implement FP mode tracking in `CameraRig.update(delta)`:
   - Direct XZ lockstep (`cam.x = target.x; cam.z = target.z`) during settled FP.
   - Clamped exponential vertical smoothing (`alphaY = 1 - exp(-24 * dt)`, clamped `±0.035m`).
   - Orientation slerp (`rotationSmoothing = 18`) + shake (`_shakePitch`, `_shakeRoll`).
   - `0.35s` cubic smoothstep `_transitioning` between FP and TP, preserving `_yaw` / `_pitch` and TP distance preset.
4. Wire `NativeSceneSession.setCameraMode(mode)` without rebuilding geometry, lights, or maze state.
5. Add non-blocking HUD `1P / 3P` toggle button (visible when gameplay controls active) and hide/disable TP-only distance button while in FP.

### Acceptance Criteria (Stage 1)
- Camera defaults to `'first-person'` (or saved user preference) at `eyeHeight = 1.65m` looking down `-Z`.
- Sprinting produces zero forward/backward camera spring lag and never clips into corridor walls.
- Toggling `1P <-> 3P` completes smoothly in `0.35s`, preserves look yaw/pitch, and restores previous TP camera distance (`Close/Medium/Far`).

---

## Stage 2 — Multi-Touch Look, Joystick Anchor & Sprint Handoff Preservation

### Target Modules
- Native gameplay touch controller / HUD gesture layer
- Native `PlayerController`

### Implementation Checklist
1. Implement strict `touch.identifier` tracking separating:
   - `joystickTouchId` (anchored strictly to touch-down `(originX, originY)`),
   - `sprintLookTouchId` (existing sprint-to-look handoff channel),
   - `lookTouchId` (right-side look zone).
2. Scale touch-look pixel/dp deltas by `controls.touchLookSensitivity * 0.0022` (default `1.8` -> `0.00396`), applying `controls.invertY` (`invertY ? +1 : -1`) and clamping extreme single-frame delta spikes (`<= 120dp`).
3. Ensure `PlayerController` derives movement forward/right vectors from `cameraRig.getMoveAxes()` in FP so thumb look steers walking/sprinting seamlessly.

### Acceptance Criteria (Stage 2)
- Holding left thumb on joystick + dragging right thumb to look never shifts the virtual joystick origin or drops sprint/movement input.
- Existing sprint-to-camera-look handoff transitions smoothly into FP camera look while continuing sprint.
- Lifting look finger produces zero unintended camera coasting/drift.

---

## Stage 3 — Player Visibility Handoff, Embodied Body & Flashlight Re-Parenting

### Target Modules
- Native `NativeSceneSession`
- Native `PlayerController` / player animator

### Implementation Checklist
1. Port `_cameraVisibilityHandoff` (`0.42m` FP-hide / `0.40m` TP-show thresholds + `0.15s` fallback) so switching modes never causes a sudden character pop at `t = 0`.
2. Port `PLAYER_PRESENTATION_MODES` (`FULL` vs `FP_EMBODIED`):
   - Shift `presentationPivot.position.z = 0.075` in `FP_EMBODIED` (+ optional `rearCompZ`).
   - Hide `rearBackpackMeshes`, `headPivot` & `neckPivot` meshes (with `_shouldShowFirstPersonSeparatedHead` or fast FP head-hide rule), and set `castShadow = false`.
   - Keep torso coat, front harness, pelvis, trousers, and boots visible when looking down.
3. Port `_stepFirstPersonBodyFollow` (`40°` stationary deadzone, `68°` max lag, `7.5/s` catch-up, `14.0/s` movement reconcile) + `fpLeanScale = 0.35` / `fpLookYawTwistFactor = 0.3` in animator.
4. Port `_syncFlashlightRig()`: re-parent `spotlight` (`(0, -0.05, 0)`) and `spotlightTarget` (`(0, -0.05, -12)`) directly to `camera` when in effective FP; restore to chest `flashlightRig` in effective TP.

### Acceptance Criteria (Stage 3)
- Looking straight down in FP shows chest coat, boots, and walk/sprint footsteps without camera clipping inside head or collar.
- Flashlight beam tracks exact camera center immediately with zero shadow flickering or GL shader hitch.

---

## Stage 4 — First-Person Weapon Rig, ADS Zoom, Reload & Crosshair

### Target Modules
- Native `FirstPersonWeaponRig` (ported from `FirstPersonWeaponRig.js`, `buildFlareGun.js`, `flareGunConfig.js`)
- Native `CenterCrosshair` overlay (backed by `centerCrosshairState.js`)

### Implementation Checklist
1. Mount `FirstPersonWeaponRig.root` directly onto `camera` at `FP_WEAPON_CAMERA_SCALE = 0.38` using `qualityPreset`-matched `playerTextures` + `buildArmSegmentGeometries` + `buildFlareGun`.
2. Port `_syncWeaponPresentationVisibility()` mutual exclusion: hide world-body arms (`_fpWorldArmsHidden = true`) and `tp-flare-gun` while `FirstPersonWeaponRig` is active; restore world arms automatically when holstered/empty-handed.
3. Port ADS (`adsPos`, `adsRot`) + `_getEffectiveVerticalFov()` zoom (`5.5°` normal / `1.5°` reducedMotion) + 7-phase break-action reload (`1.65s`).
4. Port center-screen raycast (`48m`) + `[eyePos -> muzzlePos]` point-blank sweep guard so flares hit crosshair center without clipping behind adjacent walls.
5. Connect `centerCrosshairState.js` to native HUD reticle (`WEAPON_READY`, `WEAPON_AIMING`, `WEAPON_NEEDS_RELOAD`).

### Acceptance Criteria (Stage 4)
- Weapon & gloved hands align cleanly with center reticle during ADS (`fov` zooms smoothly), never clip walls or near plane, and never duplicate world arms when switching `1P <-> 3P` or drawing/holstering.

---

## Stage 5 — Edge Cases, Hiding Constraints, Persistence & Final QA

### Target Modules
- Hiding controllers / hazard clearance
- Settings UI + `AsyncStorage` / Firestore sync

### Implementation Checklist
1. Apply hiding spot FP camera overrides (`fpEyeHeight`, `fpForwardOffset`, `anchorOffset`, `yawHalfArc`, `minPitch`, `maxPitch` from `hidingConfig.js`) and hide `_playerGroup` + `FirstPersonWeaponRig` while concealed.
2. Add `_stepFirstPersonHazardClearance` if crouched floor-hazard repair animations exist on Android.
3. Persist `settings.gameplay.cameraMode`, `fieldOfView`, `cameraShake`, `controls.touchLookSensitivity`, and `controls.invertY` in `AsyncStorage` (v2 schema) and Firestore `players/{uid}/settings/preferences`—ensuring run save slots remain independent of `cameraMode`.
4. Handle Android `AppState` backgrounding cleanly (clear active touch IDs, clamp resume `dt`, flush settings).

---

## Third-Person Regression & Risk Checklist

### Mandatory TP Regression Checks
- [ ] Third-person Character-Follow & Free-Look still behave identically when `cameraMode === 'third-person'`.
- [ ] TP distance cycle (`Close 2.4m`, `Medium 4.2m`, `Far 6.2m`) still works and is preserved across `TP -> FP -> TP` switches.
- [ ] TP wall collision sweep (`cameraCollisionRadius = 0.35`, `MAX_THIRD_PERSON_HEIGHT = 2.75`) remains untouched.
- [ ] Virtual joystick origin anchoring, sprint button, sprint-to-camera-look handoff, locomotion animation, and stamina HUD behave identically in TP and FP.

### Key Risk Register

| Risk | Mitigation |
|---|---|
| `BufferGeometryUtils.js` Metro resolution failure in Expo 58 | Verify `three/examples/jsm/utils/BufferGeometryUtils.js` early in Stage 3; configure `unstable_enablePackageExports` or inline `mergeGeometries` if needed. |
| Portrait vs. Landscape FOV distortion on tall `20:9` Android screens | Use `resolveAspectAwareVerticalFov()` verbatim on every resize/orientation/ADS step. |
| Touch-look & joystick finger conflict | Enforce per-pointer `identifier` ownership (`joystickTouchId`, `lookTouchId`, `sprintLookTouchId`) with captured touch-down joystick origin. |
| `16-bit` GL depth buffer z-fighting or near-plane clip | Keep `camera.near = 0.10m`, `FP_WEAPON_CAMERA_SCALE = 0.38`, `FP_EMBODIED_BODY_REAR_OFFSET = 0.075`. |
| Low-end Android frame drops from procedural `DataTexture` / head check | Select `qualityPreset` by device tier and keep `castShadow = false` on all FP meshes. |
