# THE ABYSS — Character Rig & Procedural Animation Audit

This audit covers the complete 3D character hierarchy (`src/game/three/buildPlayer.js`, `playerGeometry.js`, `playerTextures.js`), procedural skeletal driver (`src/game/three/PlayerAnimator.js`, 7,691 lines), first-person weapon rig (`FirstPersonWeaponRig.js`), and synchronized player vocalizations (`playerVocalSystem.js`).

---

## 1. Character Model & Skeletal Pivot Hierarchy (`buildPlayer.js`, `playerGeometry.js`)

The character (`DEFAULT_PLAYER_MODEL_CONFIG.height = 1.80m`) is a procedural multi-jointed 3D humanoid built around nested `THREE.Group` pivots so `PlayerAnimator` drives anatomical Euler angles without external skeletal skinning dependencies:

```
playerRoot (world position & facing yaw)
 └── presentationPivot (y = 0, z shifted +0.075m..+0.14m rear in FP embodied mode)
      └── pelvisPivot (y ≈ DEFAULT_PELVIS_Y = 0.90m, restPelvisY)
           ├── spinePivot (upper torso, backpack, utility belt, chest rig)
           │    ├── neckPivot
           │    │    └── headPivot (head/helmet/visor — hidden in close FP unless separated)
           │    ├── leftShoulderPivot -> leftElbowPivot -> leftWristPivot (support hand / tool pose)
           │    └── rightShoulderPivot -> rightElbowPivot -> rightWristPivot
           │         └── weaponMount (holds third-person Flare Gun mesh when drawn)
           ├── leftHipPivot -> leftKneePivot -> leftAnklePivot (left boot mesh)
           └── rightHipPivot -> rightKneePivot -> rightAnklePivot (right boot mesh)
```

---

## 2. Grounding & Anti-Float / Anti-Sink Solver (`computeBootMinRelY`)

A signature feature of `PlayerAnimator.js` (verified lines 4700–6935) is **exact analytical foot grounding**:
- On every frame after computing `pelvisX/Y/Z`, `hipX`, `kneeX`, and `ankleX` for both legs (whether walking, sprinting, crouching into a hazard, or climbing), `PlayerAnimator` evaluates forward kinematics from pelvis down to boot sole corners (`computeBootMinRelY`).
- If a crouch or stride bends the knees deeply, `pelvisPivot.position.y` is shifted analytically so the lowest planted boot sole rests flush at `y = 0` (`groundOffsetY`) — preventing knee sinks during hazards/hiding crouches and foot floating during strides.

---

## 3. Core Locomotion State Blending (`PlayerAnimator.js`)

| Locomotion Parameter | Verified Behavior |
| :--- | :--- |
| **Gait State Weights (`walkWeight`, `sprintWeight`, `idleWeight`)** | Driven by `actualSpeed / walkSpeed` and `isSprinting`. Blended exponentially via `stateBlendRate` on start/transition and damped cleanly on halt (`stopDampRate`), eliminating hard animation pops despite instantaneous physics velocity stops. |
| **Stride Phase & Footsteps** | Continuous `stridePhase` advances proportional to `actualSpeed`. Every half-cycle (`sin(stridePhase)` zero-crossings), `PlayerAnimator` emits footstep events routed to `HorrorAudioEngine` and `playerVocalSystem` (heavy sprint footsteps vs walk vs hazard crunch). |
| **Pelvis & Thoracic Figure-8** | Opposite-phase pelvic yaw (`walkPelvisTwist` / `sprintPelvisTwist`), roll (`pelvisRollWave = cos(leftPhase - 0.18)`), and thoracic spine counter-rotation (`sin(leftPhase - 0.16)`), creating authentic hip hike and counter-swinging shoulders. |
| **Leg Kinematics** | 3-joint articulated curve: hip swing (`hipSweepWave`), stance loading yield (`smoothUnitBell`), knee bend (`baseKnee + swingKnee + stanceKnee`), and ankle heel-strike -> flat-foot -> late-stance toe push-off (`heelStrikePitch`, `pushOffPitch`, clamped ankle `[-0.64, +0.52]` rad). |
| **Idle Animation** | Layered multi-frequency sinusoidal breathing (`idleBreath`, `idleBreathChest`), lateral weight shift (`idleShift`), asymmetric stance knee micro-bend (`leftIdleKneeX` vs `rightIdleKneeX`), and subtle ambient exploratory head scan (`idleHeadScan`, dampened when weapon aimed or hazard active). |

---

## 4. Upper-Body Layering & First-Person Calibration

### A. First-Person Embodied Mode (`isFirstPersonConnectedBody`)
Verified in `PlayerAnimator.js` lines 4501–4565 and 7483–7557:
- **Forward Lean Scaling (`fpLeanFactor`)**: Interpolates toward `fpLeanScale = 0.35` (`fpPostureBlendRate = 14.0`). Prevents sprinting torso lean, deep hazard crouches, or hiding tucks from pitching collar/backpack geometry through the FP camera near plane while keeping third-person silhouette 100% unmodified.
- **FP Hazard & Hiding Spine Calibrators**: `fpHazardCalib` scales extreme forward spine pitch by `0.54` (clamped `-0.28 rad`), and `fpHidingCalib` scales hiding entry lean by `0.65` (clamped `-0.34 rad`).
- **Stationary Look Deadzone Torso Follow**: Uses `fpLookYawDelta` (`±40°` stationary deadzone before pelvis turns) to gently twist upper spine (`yawTwistFactor = 0.30`, max `±0.28 rad`) and pitch torso slightly (`pitchDownScale = 0.032`, `pitchUpScale = 0.055`, clamped `[-0.045, +0.08] rad`). Attenuates by `55%` (`1 - 0.55 * loco`) during locomotion.

### B. Third-Person Flare Gun Pose Layer (`PlayerAnimator.js` lines 7124–7477)
Runs beneath hazard/hiding overrides (`weaponAuthority = _weaponBlend * (1 - activeBlend)`):
1. **Holster -> Low-Ready -> Raised ADS**:
   - **Holster**: `RShX: 0.14`, `RElbX: 0.92`, `RWrX: -0.24`.
   - **Low-Ready Carry**: `RShX: 0.54 - 0.12 * sprintLowBias + carrySwing + pitch * 0.22`, `RElbX: 0.64`. Left arm remains free for locomotion counterbalance!
   - **Two-Handed ADS (`wAim`)**: Right arm locks high (`RShX: 1.28 + pitch * 0.74`, `RElbX: 0.34`), and left arm sweeps smoothly up into a two-handed support grip (`leftSupportWeight`, `LShX: 1.16 + pitch * 0.68`, `LElbX: 0.62`), splitting free-look yaw between torso (`46%` * aim factor) and shoulders/head.
2. **Instantaneous Recoil Impulse (`wRecoil`)**: Unfiltered recoil kick (`RShX +0.11..0.15`, `RElbX +0.08..0.11`, `RWrX +0.17..0.24`) synced with third-person hammer/trigger animation on `tpGun.setActionState()`.
3. **7-Phase Break-Action Reload (`wReloadEnv`)**:
   - Right arm holds gun canted across chest (`RShX: 0.86`, `RElbX: 1.06`, `RWrZ: 0.36`).
   - Left hand executes 7 distinct keyframed phases (`evaluateFlareReloadTimeline`):
     - `0.00–0.14`: Reach up to receiver latch (`LShX: 0.42 -> 0.96`).
     - `0.14–0.28`: Break barrel open downward.
     - `0.28–0.44`: Clear/extract spent shell back past breech.
     - `0.44–0.51`: Drop left hand down to belt pouch (`LShX -> 0.14`).
     - `0.51–0.58`: Lift fresh shell up behind breech (`LShX -> 0.86`).
     - `0.58–0.72`: Push fresh flare shell into chamber (commits ammo at `0.70`).
     - `0.72–1.00`: Drop beneath barrel (`0.72–0.78`), snap breech shut with lock-snap kick (`0.78+`).

---

## 5. Hazard & Hiding Animation Override Channels

`PlayerAnimator` implements **18 dedicated additive/blended kinematic channels** (`activeBlend = max(...)`), sorted hierarchically above locomotion and weapon layers:

- **10 Hazard Channels**:
  1. `rubble` (`RUBBLE_ANIM_MODES`: approach, pickup crouch, overhead/chest carry with locked bent elbows, place)
  2. `furniture` (`FURNITURE_ANIM_MODES`: two-handed shelf grip, push/drag strain lean + leg drive, release)
  3. `pipes` (`PIPES_ANIM_MODES`: low crouch pickup, balanced two-handed pipe carry / braced fixture drag, step-over)
  4. `steamRepair` (`STEAM_REPAIR_ANIM_MODES`: Valve shutoff + emergency patch wrap)
  5. `electricalWiring` (`ELECTRICAL_WIRING_ANIM_MODES`: Breaker box approach, pull against spring detent, throw OFF)
  6. `floorGrate` (`FLOOR_GRATE_ANIM_MODES`: Crouch at trench rim, lower/slide heavy cover plate, torque 6 perimeter bolts)
  7. `wallCollapse` (`WALL_COLLAPSE_ANIM_MODES`: Two heavy masonry heave/stow cycles + rebar clear)
  8. `waterTank` (`WATER_TANK_ANIM_MODES`: Deep break-free heave, footwork reposition, wall-flush shove)
  9. `suspendedMachinery` (`SUSPENDED_MACHINERY_ANIM_MODES`: Cast-iron skid diagonal brace, heave, reposition, slide clear)
  10. `ventilationDuct` (`VENTILATION_DUCT_ANIM_MODES`: Deep two-handed brace under trunk, breakaway drag, wall-flush clear)
- **8 Hiding Channels** (each featuring multi-stage Entry, Concealed breathing/head-scan/peep-out yaw, plus **Cautious** vs **Fast** Exit variants):
  1. `metalCupboard` (door open -> compact `-1.52 rad` sideways crouch -> door close)
  2. `elevatedPlatform` (reach -> edge grip -> pull-up heave onto `+1.88m` deck -> mantle -> settle)
  3. `pipeCrawlspace` (crouch -> curtain sweep -> crawl into recessed `1.10m` pipe bay)
  4. `machinery` (unlatch -> door open -> crouch step inside `0.70×0.72m` bay -> door close)
  5. `wallAlcove` (approach -> step back into recess -> turn outward -> settle)
  6. `heavyCurtains` (reach -> sweep drape aside -> walk through -> turn -> peep slit)
  7. `floorHatch` (crouch/reach -> lift heavy hatch -> turn & climb down ladder to `-1.24m` pit -> close hatch above head)
  8. `storageShelves` (crouch -> sweep tarp -> step inside mid-shelf deck -> tuck compactly)

---

## 6. First-Person Weapon Rig & Player Vocal System

- **`FirstPersonWeaponRig.js`**: Attached as child of `camera` (`camera.add(this._fpWeaponRig.root)`). Independently drives **draw rise**, **hip-to-ADS center-screen sight alignment** (reducing walk bob by ~80%), **walk/sprint figure-8 sway**, **look-delta inertia lag**, **recoil kick + smoke muzzle recovery**, and the identical **7-phase break-action reload geometry** synchronized 1:1 with `reloadProgress` in `MazeSceneEngine._updateFirstPersonWeaponRig`.
- **`playerVocalSystem.js`**: Procedural breath, effort grunts (picking up rubble/pipes, hauling up onto elevated platforms, pushing furniture/tanks), sprint panting when stamina drops/exhausts, hiding heartbeat/quiet breathing, panic gasps on enemy lunge/spotted-entering, and pain grunts on damage.
