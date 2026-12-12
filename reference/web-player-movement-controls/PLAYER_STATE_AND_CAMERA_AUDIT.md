# THE ABYSS — Player State & Camera Coupling Audit

Verified across `src/game/three/CameraRig.js`, `src/game/three/MazeSceneEngine.js`, `src/game/engine/gameReducer.js`, `src/game/three/ElevatorExitSequence.js`, `ElevatorExtractionSequence.js`, `HidingSpotManager.js`, and `HidingSpotAgent.js`.

---

## 1. Camera Modes, Presets & Parameters (`CameraRig.js`)

| Feature | Mode / Preset | Constants / Behavior |
| :--- | :--- | :--- |
| **Primary Modes** | `FIRST_PERSON` (`'first_person'`) vs `THIRD_PERSON` (`'third_person'`) | Toggled by `C` (`toggleCameraMode`). `DEFAULT_FOV = 68°` (aspect-aware vertical FOV on narrow portrait viewports, clamped `[50°, 95°]`). ADS reduces FOV by `8°`. |
| **Third-Person Steering Modes** | `CHARACTER_FOLLOW` (`'character-follow'`) vs `FREE_LOOK` (`'free-look'`) | Configurable in Settings (`thirdPersonCameraMode`). `CHARACTER_FOLLOW` steers camera + character yaw together. `FREE_LOOK` orbits `orbitYaw` independently around the player while travel turns the character smoothly (`14 rad/s`). |
| **Third-Person Distance Presets** | `close` (**`4.4 m`**), `medium` (**`6.2 m`**), `far` (**`8.6 m`**) | Cycled by `V` (`cycleCameraDistance`). Also smoothed during mode transitions (`modeBlendDuration`). |
| **Pitch Limits** | `minPitch = -1.36 rad` (`-78°`), `maxPitch = +1.36 rad` (`+78°`) | Clamped identically in FP and TP; further narrowed inside specific hiding spots (`peepYawMin/Max`, `peepPitchMin/Max`). |
| **Smoothing** | `positionSmoothing`, `rotationSmoothing` | Exponentially damps camera follow position & rotation (`reducedMotion` increases snap rates cleanly). |
| **Camera Wall/Prop Collision** | Spring-arm ray/sphere pull-in | Pulls TP camera inward along look ray when maze walls or solid OBB props block line of sight to the player's anchor point so walls never occlude the character. |

---

## 2. First-Person Embodied Mode & Visibility Handoff (`MazeSceneEngine.js` 217–260, 5687–5850)

The player is **NOT** a pair of floating hands in First Person; THE ABYSS renders a full **first-person embodied body**:
1. **Head/Neck Visibility Control (`_shouldShowFirstPersonSeparatedHead`)**:
   - In settled `FIRST_PERSON`, head and neck meshes (`headPivot`, `neckPivot`) are hidden so the player never sees the inside of their own skull, while torso, arms, weapon hands, legs, and boots remain visible when looking down!
   - During animated FP <-> TP camera transitions, full character + head visibility handoff tracks distance thresholds:
     - `TP -> FP`: Full head stays visible until camera closes within **`0.42 m`** (`CAMERA_TRANSITION_FP_HIDE_DISTANCE`) or **`0.15 s`** post-transition settle fallback.
     - `FP -> TP`: Full head re-appears once camera pulls back past **`0.40 m`** (`CAMERA_TRANSITION_TP_SHOW_DISTANCE`).
2. **Embodied Rear Torso Guard (`FP_EMBODIED_BODY_REAR_OFFSET = 0.075 m`)**:
   - Shifts `presentationPivot.position.z` rearward by `0.075 m` in settled FP so camera eye (`y ≈ 1.62–1.65 m`) sits naturally in front of the chest/collar rather than intersecting shoulder sockets.
3. **Dynamic Hazard Near-Plane Clearance (`_syncFirstPersonHazardClearance`)**:
   - When crouching into tight hazard animations in FP (`activeHazard`), shifts torso back up to `+0.065 m` (`FP_HAZARD_MIN_TORSO_CLEARANCE = 0.186 m`) — **after sweeping rear space against maze walls with `0.24 m` clearance radius** — and dynamically drops/raises FP eye height (`_getHazardFirstPersonEyeOffsetY`) so crouched animations match true eye level!
4. **Hiding Cutaways**:
   - In **Third Person**, opaque hiding spot doors/tarps/curtains fade cleanly to partial cutaway opacity (`0.26–0.35`, e.g., `METAL_CUPBOARD_TP_DOOR_CUTAWAY_OPACITY = 0.28`, `WALL_ALCOVE_TP_CUTAWAY_OPACITY = 0.35`) so the player can still see their crouched character inside.

---

## 3. Scripted Player Lockout Sequences & Hiding Exposure

### A. Spawn, Arrival & Extraction Sequences (`ElevatorExitSequence.js`, `ElevatorExtractionSequence.js`, `levelArrivalSequence.js`, `elevatorLevelTransition.js`)
- **Level Start (`ElevatorExitSequence`)**: Player begins inside descending start elevator cage -> floor impact (`cameraShake`, dust particles, audio) -> doors slide open -> scripted step-out walk along corridor -> `controlsEnabled` unlocks upon `completed`.
- **Exit Extraction (`ElevatorExtractionSequence`)**: Triggered by interacting with an unlocked Exit Door within `2.88 m` -> scripted walk into cage -> doors close -> mechanical pause -> vertical cage ascent -> dispatches `COMPLETE_LEVEL` / `EXT_COMPLETE` to `gameReducer.js`.
- **Hard Lock Invariant**: Throughout `spawnActive`, `extractionActive`, `levelTransitionActive`, and `isArrivalLocked`, all WASD, Sprint, Camera Look overrides, Weapon Draw/Fire, and World Interactions are strictly disabled and the Flare Gun is forced holstered.

### B. Hiding Exposure, Noise & Threat Denial (`HidingSpotManager.js`, `HidingSpotAgent.js`, `hidingConfig.js`)
- **8 Spot Archetypes**: `metal_cupboard`, `elevated_platform`, `pipe_crawlspace`, `machinery`, `wall_alcove`, `heavy_curtains`, `floor_hatch`, `storage_shelves`.
- **Entry Threat Validation (`_tryHandleHidingDenial`)**:
  - Entering in full sight/chasing proximity of Wraith, Phantom, or Revenant denies entry (`hide_denied`) OR triggers mid-entry Revenant abort (`_enforceMidEntryRevenantThreatCancellation`).
- **Flashlight Exposure Leak**: Leaving the flashlight ON while inside a hiding spot sets `flashlightLeak = true` (`exposure` climbs at `~0.45 / sec`), alerting enemies and forcing `compromised = true`!
- **Dynamic Exit Urgency (`fast` vs `cautious`)**: Right-clicking (`handleSecondaryAction`) inspects nearby enemies (`threatRadius ≈ 6.2–6.5m`, `chaseThreatRadius ≈ 8.2–8.6m`, `sightThreatRadius ≈ 7.5–7.8m`). If clear, plays slow careful peek/exit (`~0.96s–1.58s`); if threatened (or mid-exit threat closes in), snaps immediately to urgent fast exit (`~0.44s–0.92s`).
- **Sound Propagation**: Sprinting, firing the Flare Gun (`18.0 m`), dropping/handling rubble/pipes/furniture (`4.0–4.8 m`), and timed hazard clearing broadcast sound events directly into `EnemyManager` investigation radii.
