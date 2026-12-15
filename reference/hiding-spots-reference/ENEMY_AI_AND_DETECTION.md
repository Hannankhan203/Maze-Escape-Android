# Enemy AI Integration, Perception & Pathfinding

This document traces how **Wraith**, **Phantom**, and **Revenant** interact with hiding spots during patrol, chase, investigation, line-of-sight checks, and melee attacks.

---

## 1. Perception Evaluation Pipeline (`EnemyAgent._checkPerception`)

Every frame, `MazeSceneEngine` builds `hidingPerception = hidingSpotManager.getEnemyPerceptionContext(flashlightActive && battery > 0)` and passes it inside `playerContext.hidingSpot` to all active enemies.

### 1.1 Concealment vs. Compromise (`spotCompromised`)
Unless `Phantom Veil` ability is active (`isPhantomVeil` overrides detection), `EnemyAgent` computes `spotCompromised` as logical OR of four conditions:
1. **`spottedOrTimedOut`**:
   - `hidingSpot.compromised === true`, OR
   - `hidingSpot.spottedEntering === true` (enemy watched player enter / denial bypass), OR
   - `hidingSpot.exposure >= 1.0` (flashlight exposure maxed out or max duration reached).
2. **`flashlightDetected`**:
   - `hidingSpot.flashlightExposed === true`, AND
   - Horizontal distance `dist <= hidingSpot.flashlightDetectRange` (`6.5m` Floor Hatch up to `9.8m` Wall Alcove), AND
   - `hasClearVisionLOS(hidingSpot.spotId)` passes.
   *(Note: Leaving the flashlight on also increments `agent.exposure` at `flashlightExposureRate` = `0.42–0.56/s`, permanently tripping `compromised = true` at `1.0` after `~1.79s–2.38s` even before an enemy walks nearby.)*
3. **`closeDiscoveryDetected`**:
   - `!isElevatedAboveEnemy` (grounded enemy cannot discover player atop `+1.88m` Elevated Platform via horizontal closeness alone), AND
   - `(hidingSpot.closeDiscoveryRadius || 0) > 0` (applies strictly to `wall_alcove: 2.15m`, `storage_shelves: 1.95m`, `heavy_industrial_curtains: 1.85m`), AND
   - `dist <= hidingSpot.closeDiscoveryRadius`, AND
   - `hasClearVisionLOS(hidingSpot.spotId)` passes.
4. **`elevatedSightlineDetected`**:
   - Triggered for Elevated Platform (`verticalElevation >= 1.45m`) only if vertical separation shrinks below `1.15m` (`!isElevatedAboveEnemy`) and player falls inside enemy's direct vision cone + LOS.

### 1.2 Result Flags Returned by `_checkPerception`
- `isHidden = isPhantomVeil || playerContext.playerHidden || playerContext.isHidden || (hidingSpot?.active && !spotCompromised)`
- `isHidingSpotConcealed = !isPhantomVeil && hidingSpot?.active && !spotCompromised && isHidden`
- If `!isHidden`:
  - `canSee` evaluates omnidirectional close-proximity sense (`dist <= closeProximityRange`) OR vision cone + LOS, ignoring the compromised hiding spot's own collider (`ignoreOwnerId = hidingSpot.spotId`) so a discovered player inside a locker/machinery/shelves cannot use that spot's OBB to shield against being seen!
  - Special vertical protection (`EnemyAgent.js:4019–4024`): Revenants cannot omnidirectionally close-sense through a `>= 1.15m` vertical floor/deck separation (e.g., player uncompromised on Elevated Platform or in Floor Hatch pit) unless `spotCompromised`.

---

## 2. Acoustic Detection & Sound Damping (`noiseDamping`)

Enemies still evaluate sound events and footsteps while a player is hiding, scaled by `noiseDamping = max(0.1, hidingSpot.noiseDamping)`:
- Effective hearing range for footsteps / sound bursts: `baseRange * noiseDamping`.
  - Best noise masking: `machinery_hiding` (`0.52`), `pipe_crawlspace` & `floor_hatch` (`0.65`), `heavy_industrial_curtains` (`0.72`), `metal_cupboard` (`0.75`), `storage_shelves` (`0.80`), `elevated_platform` (`0.85`), `wall_alcove` (`0.88`).
- **Discrete Hiding Noise Emissions (`MazeSceneEngine.emitSound`)**:
  - Entering cover emits sound radius `entrySoundRange` (`1.6m` Curtains .. `4.8m` Platform).
  - Voluntary exit emits `exitSoundRange` (`1.9m` Curtains .. `4.8m` Platform).
  - Forced timer timeout emits loud `ejectSoundRange` (`5.5m` Curtains .. `8.8m` Machinery).

---

## 3. Prop Vision LOS & Chase-Break Decay

### 3.1 Prop LOS Occlusion (`propCollision.js`)
When Phantom or Revenant check `hasClearVisionLOS()`, `hasUnobstructedPropVisionLineOfSight(..., { includeEnemyOnly: true })` tests segment intersection against dynamic OBBs in `propColliders`:
- **Blocks enemy LOS** (even when `enemyOnly: true` / occupied): `hiding_metal_cupboard`, `hiding_machinery_hiding`, `hiding_storage_shelves` (plus opaque environmental props).
- **Transparent to tall enemy LOS (`OPEN_OR_LOW_VISION_PROP_TYPES`)**: `hiding_elevated_platform`, `hiding_pipe_crawlspace`.

### 3.2 Chase Drop & Losing Sight
- When the player breaks line-of-sight and enters a hiding spot cleanly (uncompromised), `EnemyAgent` chase state accelerates `loseSightTimer` decay at `delta * 1.85` when `perception.isHidingSpotConcealed` is true (`EnemyAgent.js:6295`), transitioning the enemy back to investigating the last known corridor cell before resuming patrol.
- When `EnemyAgent` pathfinds around corridors during patrol/chase/investigation, `_resolveSafeTargetWorldPos` and `_moveAlongPath` respect `{ includeEnemyOnly: true }` against hiding spot OBBs (`halfW`/`halfD`), preventing enemies from clipping into occupied cupboards, shelves, pipe crawlspaces, or machinery bays.

---

## 4. Hiding Exit Alerting (`onPlayerExitedHiding`) & Entry Interrupts

### 4.1 `MazeSceneEngine._notifyEnemiesOnHidingExit(spot, options)`
Called automatically when exiting any hiding spot (`exitResult.exited`):
- Emits corridor noise (`emitSound(pos, exitResult.soundRange, forced ? 0.85 : 0.45)`).
- Calls `enemy.onPlayerExitedHiding(pos, exitCell, { spotId, spotType, forced, wasCompromised, soundRange })` on every enemy:
  - If `forced || wasCompromised` and the enemy has LOS or is within acoustic alert distance (`max(soundRange * 1.35, 6.5)`), the enemy immediately locks investigation/chase onto `exitCell`.

### 4.2 Mid-Entry Cancellation & Attack Interruption
- **During Controller Entry** (before lock-in): If a **Revenant** spots or physically intercepts the player, or if **Revenant** or **Phantom** lands an attack hit (`MazeSceneEngine.js:11858–11872`), `_abortAnyEnteringHidingController` cancels entry, plays no full lock-in, and leaves the player exposed in the corridor taking normal damage.
- **Once Concealed**: Damage is still applied if an enemy has discovered (`spotCompromised === true`) and reached `effectiveAttackRange` against a player's hitbox (while vertical elevation on `elevated_platform` prevents ground melee hits via `effectiveAttackRange` vertical check unless the enemy can reach vertically).
