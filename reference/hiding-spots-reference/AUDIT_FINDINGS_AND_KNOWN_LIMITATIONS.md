# Audit Findings, Known Limitations & Verified Discrepancies

Comprehensive accounting of what was directly verified in source code, minor discrepancies between existing project prose (`README.md`) and live code constants, dead/unwired paths, and subtle edge cases discovered during this read-only audit.

---

## 1. Documentation Discrepancies vs. Live Source Code (`README.md`)

All findings below are **directly verified** against line-level code:

| Topic | Claim in Root `README.md` | Verified Reality in Code | Authoritative Source |
| :--- | :--- | :--- | :--- |
| **Elevated Platform Access & Eye Height** | Lines 161 states *"accessed via ladder"* and *"`+1.88m` eye height"*. | **No ladder exists** on `elevated_platform`; player jumps and locks onto an overhead **ledge-grab pull-up bar** (`y=1.86m, z=+0.505m`) using 2-link analytical arm IK (`EP_UPPER_ARM_LEN/EP_FOREARM_LEN`). `+1.88m` is `playerOffsetY` (deck floor); camera `eyeHeight` is **`0.76m`** (`2.64m` world Y). | `hidingConfig.js:114–144`, `buildHidingSpots.js`, `ElevatedPlatformHidingController.js`, `PlayerAnimator.js:6010` |
| **Pipe Crawlspace Eye Height** | Line 162 states `0.62m` eye height. | Configured as **`eyeHeight: 0.72m`** (`playerOffsetY: 0`). | `hidingConfig.js:183` |
| **Floor Hatch Eye Height** | Line 166 states `(-1.24m eye height)`. | `-1.24m` is **`playerOffsetY`** (pit bottom); 1P uses `fpEyeHeight: 1.39m` (net world eye height **`+0.15m`** looking through the peep-slit) and config `eyeHeight` is **`1.14m`**. | `hidingConfig.js:438–441` |
| **Uniform Interaction Range** | Line 171 states fixed `2.35m`. | Per-type `triggerRadius` spans **`2.25m–2.45m`** (`wall_alcove: 2.25`, `floor_hatch: 2.40`, `elevated_platform` & `machinery_hiding: 2.45`, others `2.35`). `2.35` is only `DEFAULT_HIDING_INTERACT_RANGE`. | `hidingConfig.js:56, 118, 238, 303, 430` |
| **Flashlight Grace Period** | Line 173 claims *"1.15s grace period"* before exposure builds. | **No grace period exists** in `HidingSpotAgent.update()`. Turning on flashlight (`battery > 0`) immediately sets `flashlightLeak = true`, `warning = true`, and increments `exposure` at `flashlightExposureRate/s` (`0.42–0.56/s`) from frame 1. | `HidingSpotAgent.js:743–777` |
| **Warning Window, Eject Noise & Cooldown** | Line 174 states *"final `5s`"*, *"`12.5m` noise burst"*, and *"`2.5s` spot cooldown"*. | Warning triggers at `warningRatio` (`0.70–0.78`, leaving **`5.40s–6.25s`** remaining depending on archetype). Eject sound range is **`5.5m–8.8m`** per type (`ejectSoundRange`), not `12.5m`. Forced re-enter cooldown is **`1.1s`** (`reenterCooldownSec`), while `compromisedCooldownSec` (`3.5s` forced, `2.5s` compromised voluntary exit) only gates threat-denial checks. | `hidingConfig.js`, `HidingSpotManager.js:478`, `HidingSpotAgent.js:568–570`, `MazeSceneEngine.js:3462` |

---

## 2. Dead, Unreachable & Unwired Code Paths Discovered

1. **Dead Export `triggerHidingSpotCue` (`src/game/three/audioSynthesis.js:1726`)**:
   - Exported from `audioSynthesis.js`, **never imported or called anywhere** in `src/`. `HorrorAudioEngine.js` synthesizes hiding audio inside its own `_triggerHidingInteractionAudio` method instead.
2. **Unwired Rain Attenuation While Hiding (`HorrorAudioEngine.js:601` vs. `audioSynthesis.js:4525`)**:
   - `audioSynthesis.js` explicitly defines `THUNDERSTORM_RAIN_CONSTANTS.hiddenGain` (`0.0055`), `hiddenDuckedGain` (`0.0028`), and muffled lowpass filters (`440Hz` / `380Hz`) expecting `{ hidden: true }` in rain context updates.
   - However, `HorrorAudioEngine._rainContextPayload` only populates `{ ducked, reducedMotion, breath }` and **never reads/passes `isHiding`**, so thunderstorm rain fails to muffle when stepping inside lockers, turbine bays, or sub-floor hatches.
3. **Unreachable Instant-Teleport Fallback (`MazeSceneEngine.js:5397–5457`)**:
   - `MazeSceneEngine.interact()` routes all 8 `HIDING_SPOT_TYPES` explicitly to their dedicated `*HidingController` instances (`lines 5309–5396`), leaving lines `5397–5457` (which directly invoke `this.hidingSpotManager.enterSpot(...)` with instant `interiorAnchor` teleportation) **unreachable unless an unregistered spot type were injected**.
   - **Android Porting Guidance**: Either eliminate this unreachable fallback cleanly during porting or keep it strictly marked legacy.

---

## 3. Subtle Edge Cases & Implementation Quirks Verified

1. **Floor Hatch Camera Cutaway Check (`MazeSceneEngine.js:6471`)**:
   - In `MazeSceneEngine.syncPlayerVisibility()`, the cutaway check for `floorHatchController.isConcealed()` tests raw `this.cameraRig?.getMode?.() === CAMERA_MODES.THIRD_PERSON` instead of `_getEffectiveThirdPersonPresentation()`, whereas `machineryController` and 1P-embodied handoff logic use `_getEffectiveThirdPersonPresentation()`. Meanwhile `_applyPlayerVisibilityState()` explicitly overrides `hidePlayerMesh: true` for `machineryController.isConcealed()` in 3P so cutaway doors show the crouched player.
2. **Floor Hatch Prop vs. Agent Open-Progress Defaults (`FloorHatchHidingController.js` vs `HidingSpotAgent.js:710`)**:
   - `FloorHatchHidingController` overrides lid progress to `0` closed with `0.28` cutaway opacity in 3P vs `0.18` open peep-slit with `1.0` opaque lid in 1P. By contrast, `HidingSpotAgent`'s fallback branch (when no controller override is active) defaults to `targetOpen = 0.28` when `isOccupied`.
3. **Flare Projectiles Pass `enemyOnly` Hiding Colliders (`flareProjectilePhysics.js:206`)**:
   - Projectile sweeps skip `if (col.enemyOnly) continue`. Because the player cannot fire while hiding (`BLOCKED_HIDING`) and unoccupied ground spots have `enemyOnly: false`, this has minimal impact—though a delayed slow-moving flare already in flight when another entity could theoretically exist or during frame-exact entry transitions skips `enemyOnly` OBBs.
4. **Enemy Close Discovery vs. Vision LOS (`EnemyAgent.js:3975–3980`)**:
   - For `wall_alcove` (`2.15m`), `storage_shelves` (`1.95m`), and `heavy_industrial_curtains` (`1.85m`), `closeDiscoveryDetected` requires both `dist <= closeDiscoveryRadius` **and** `hasClearVisionLOS(hidingSpotId)`. Thus enemies walking on the *opposite side of a maze wall* within `2.0m` do **not** unfairly discover the player through solid concrete walls.
5. **Dual Disposal Safety**:
   - Every single one of the 8 hiding controllers implements `.dispose()`, and `MazeSceneEngine.dispose()` (lines `12348–12386`) explicitly calls `.dispose()` on all 8 plus `hidingSpotManager.dispose()` (`12279`), cleanly clearing colliders and pooled geometries.

---

## 4. Verification Confidence Matrix

| Audit Area | Verification Level | Basis |
| :--- | :--- | :--- |
| **All 8 Types & Numerical Configs** | **100% Direct Source Verified** | Full read of `hidingConfig.js`, `hidingSpotPlacement.js`, `levelProgression.js`. |
| **All 8 Controllers & Animations** | **100% Direct Source Verified** | Full read of all 8 `*HidingController.js` files + `PlayerAnimator.js` channels & IK blocks. |
| **Scene Engine, Camera, AI, Colliders, Audio & UI** | **100% Direct Source Verified** | Inspected every call site across `MazeSceneEngine.js`, `CameraRig.js`, `EnemyAgent.js`, `propCollision.js`, `HorrorAudioEngine.js`, `MazeViewport3D.jsx`, `highContrastOutlines.js`. |
| **Android Expo SDK 58 Architecture Plan** | **Target Mapping** | Tailored to user's specified **Expo SDK 58 + RN + JS/JSX + imperative Three.js (`expo-gl`)** stack; Android codebase itself is external to this web workspace. |
