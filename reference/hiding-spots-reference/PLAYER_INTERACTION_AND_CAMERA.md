# Player Interaction, Transition Choreography & Camera Framing

This document details how player input enters, aborts, or exits hiding spots, how all 8 dedicated `*HidingController` state machines operate, and how `CameraRig` frames 1P and 3P interior views without clipping.

---

## 1. Input Routing & Mutual Exclusion (`viewportPointerCapture.js` + `MazeSceneEngine.js`)

### 1.1 Primary vs Secondary Input Arbitration
- **Enter Hiding (`Left-Click` -> `MazeSceneEngine.interact()`)**:
  - When holding **Empty Hands** (`EMPTY_HANDS`), `viewportPointerCapture.js` calls `engine.interact()`.
  - When holding **Flare Gun** (`FLARE_GUN`), Left-Click fires the flare instead of hiding (`MazeViewport3D.jsx` hides the `"Left-Click: Hide"` prompt whenever `!stealthState.isHiding && isFlareGunSelected`).
  - `MazeSceneEngine.interact()` first verifies `!this.isPlayerInActiveHidingController() && !this.hidingSpotManager.isPlayerHiding()`, ensures `!this.isHidingBlockingHazardInteraction()`, and runs through priority checks before finding the nearest valid hiding spot via `hidingSpotManager.findNearestInteractable(...)` (`triggerRadius` `2.25m–2.45m`, `reenterCooldownSec <= 0`, clear maze wall LOS to `entryAnchor`).
- **Exit Hiding (`Right-Click` -> `MazeSceneEngine.handleSecondaryAction()`)**:
  - Whenever an active hiding controller exists or `hidingSpotManager.isPlayerHiding()`, Right-Click invokes `controller.tryStartExit()`. Note that `viewportPointerCapture.js` treats hiding state identically to Empty Hands on Right-Click (even if Flare Gun was previously selected prior to auto-holster).
- **Flashlight Toggle (`L`)**: Remains usable inside cover! Toggling flashlight ON builds `exposure` immediately and shows HUD leak alert.

### 1.2 Pre-Entry Safeguards & Auto-Holster
1. **Mutual Exclusion with Hazards (`setEntryBlocker`)**: Cannot enter hiding while holding carried rubble/pipes, gripping furniture, or repairing electrical wiring/steam valves; conversely, active hiding blocks hazard interactions (`isHidingBlockingHazardInteraction`).
2. **Threat & Line-of-Sight Denial (`_getSpottedDenialInfo` / `_tryHandleHidingDenial`)**:
   - Denies hiding if any un-incapacitated enemy currently has `canSee === true`, is in active chase/attack state targeting player (`lastSeenTimer` recent), is investigating closely nearby, or if the target spot still has `compromisedCooldownSec > 0` (`2.5s` voluntary-compromised / `3.5s` forced-eject cooldown) while threats are nearby.
   - Emits `onHidingDenied` -> shows 2.6s warning toast in `MazeViewport3D.jsx` and plays `'denied'` audio cue.
3. **Weapon Auto-Holster**:
   - `MazeSceneEngine.isWeaponGameplayBlocked()` returns `true` during hiding active, hiding transition, or first-person settling. Attempting to fire while hiding triggers `FLARE_FEEDBACK_TYPES.BLOCKED_HIDING` (`"Cannot Fire While Hiding"`).

---

## 2. Dedicated Embodied Controllers (8 Archetypes)

Every hiding spot archetype has a dedicated controller inside `src/game/three/` updated every frame in `MazeSceneEngine.update(delta)`:

| Controller Class | Spot Type | Key Choreography Details |
| :--- | :--- | :--- |
| `MetalCupboardHidingController` | `metal_cupboard` | Exterior handle pull -> step in & sideways twist -> interior door pull shut -> cutaway fade in 3P; shove open on forced eject. |
| `ElevatedPlatformHidingController` | `elevated_platform` | Approach -> jump & lock hands onto `grabEdgeLocal` (`y=1.86m, z=+0.505m`) -> pull-up -> mantle onto `y=1.88m` deck; drop-down exit to `y=0.0m`. |
| `PipeCrawlspaceHidingController` | `pipe_crawlspace` | Approach -> deep crouch below `1.1014m` pipes -> right-arm vinyl curtain sweep -> crawl to `z=-0.175m` -> curtain drops (`_openProgress=0`). |
| `MachineryHidingController` | `machinery_hiding` | Approach -> unlatch exterior cam-latch -> swing hatch -> duck under `1.58m` lintel & step into `+0.38m` offset bay -> interior D-handle shut & re-latch. |
| `WallAlcoveHidingController` | `wall_alcove` | Step into dark concrete recess -> 180° turn -> wall-press crouch (`z=-0.12m`). Fastest cycle (no door). |
| `HeavyCurtainsHidingController` | `heavy_industrial_curtains` | Approach -> bilateral left+right vinyl drape sweep -> step behind strips -> damped pendulum settle. |
| `FloorHatchHidingController` | `floor_hatch` | Approach -> lift heavy grate lid -> turn -> 5-rung vertical ladder descent to `y=-1.24m` -> close lid (`0.18` 1P peep-slit / `0` + `0.28` cutaway in 3P). |
| `StorageShelvesHidingController` | `storage_shelves` | Approach -> crouch & lift canvas tarpaulin flap -> angle shoulders past crates -> tuck under `1.355m` shelf deck (`x=-0.02, z=-0.06`). |

### Shared Controller Guarantees
- **Collider Synchronization**: Controllers invoke `agent.setCollidersSuppressed(true)` before stepping through doors/frames/tarps (`MetalCupboard`, `PipeCrawlspace`, `Machinery`, `StorageShelves` flip to `enemyOnly: true`; `ElevatedPlatform` disables its OBB; `FloorHatch`, `WallAlcove`, `HeavyCurtains` have no empty OBB). Restored on full exit.
- **Re-entry Mid-Entry Interruption (`_enforceMidEntryRevenantThreatCancellation`)**: If a Revenant or Phantom closes in or attacks while a controller is mid-entry (not yet `CONCEALED`), `MazeSceneEngine` calls `controller.cancelEntry('revenant_attack_during_entry')`, cleanly restoring floor height, colliders, camera bounds, and movement.

---

## 3. Camera Rig Framing, Clamps & Cutaways (`CameraRig.js`)

`CameraRig` tracks hiding state via `setHidingState(cameraPose)` and `clearHidingState()`:

### 3.1 Look Restrictions (`_clampHidingAngles`)
- **Outward Center Yaw**: `centerYaw = outwardLookYaw ?? (wallYaw + Math.PI)` (facing out into the corridor).
- **Arc Clamp**: When `yawHalfArc !== null`, wraps delta `normalizeAngle(yaw - centerYaw)` inside `[-yawHalfArc, +yawHalfArc]` (ranging from `±0.34π` Wall Alcove to `±0.56π` Storage Shelves; `null` = unrestricted 360° for Elevated Platform and Floor Hatch).
- **Pitch Clamp**: Clamped between `[minPitch, maxPitch]` (e.g., `-0.95..+0.42` looking down from Elevated Platform; `-0.35..+0.85` looking up out of Floor Hatch).

### 3.2 First-Person Eye & Embodied Alignment
- `_computeFirstPersonEyePosition` elevates camera to:
  `eyeY = playerPos.y + (fpEyeHeight ?? eyeHeight)`
  plus optional `fpForwardOffset` (`0.11m` Wall Alcove, `0.08m` Floor Hatch) displaced along outward look normal to prevent chest/neck/wall near-plane clipping.
- `PlayerAnimator` activates `fpHidingCalib` (`PlayerAnimator.js:7094`) in 1P to gently cap extreme forward spine lean (`Math.max(-0.34, effSpineLean * 0.65)`) so the torso collar stays behind the camera near plane.
- `_shouldShowFirstPersonSeparatedHead()` hides the player's local head mesh cleanly in 1P even inside hiding spots while keeping lower body & hands visible during embodied transitions.

### 3.3 Third-Person Interior Front-Cutaway Framing
For tight ground enclosures (`metal_cupboard`, `pipe_crawlspace`, `machinery_hiding`, `wall_alcove`, `heavy_industrial_curtains`, `storage_shelves`), `HidingSpotAgent.getCameraPose()` sets `tpInteriorFrontView: true` along with:
- `tpViewDistance` (`1.52m–1.66m`), `tpViewHeight` (`0.96m–1.52m`), `tpViewSideOffset` (`0.34m–0.44m`, negative `-0.28m` for `machinery_hiding` to avoid the left turbine block), and `tpViewTargetHeight` (`0.54m–1.00m`).
- **Side Cutaway Transparency**: Controllers drive `agent.setDoorCutawayOpacity(0.12..1)` or `agent.setCurtainCutawayOpacity(0.18..1)` in 3P so opaque doors, lids (`0.28` on Floor Hatch), tarps, and vinyl strips turn semi-transparent, allowing third-person players to see their character crouching inside cover!
- **Elevated Platform & Floor Hatch 3P**: Use `CHARACTER_FOLLOW` overhead/angled framing (`tpFollowDistance: 1.85 / 1.28`, `tpFollowHeight: 0.72 / 1.98`).
- **Free-Look Constraints**: `tpFreeLookOrbitArc`, `tpFreeLookMinFloorY` (`0.42m`), and `tpFreeLookMinOutwardZ` (`0.58–0.66m`) prevent free-look orbit cameras from dipping behind backing concrete maze walls.
