# Enemy AI State Machine & Perception Pipeline

> **Primary Source Files:** `src/game/three/EnemyAgent.js`, `src/game/mechanics/hidingConfig.js`, `src/game/mechanics/powerups.js`, `src/game/three/MazeSceneEngine.js`

---

## 1. Finite State Machine (`ENEMY_STATES`)

Defined at `EnemyAgent.js:42-50`:

| State Constant | String Value | Primary Purpose |
|---|---|---|
| `ENEMY_STATES.IDLE` | `'idle'` | Brief dwell pause upon arriving at a patrol node (`idleDuration`). |
| `ENEMY_STATES.PATROL` | `'patrol'` | Loops across `maze.enemies[i].patrolRoute` waypoints (or random walkable anchor fallback). |
| `ENEMY_STATES.INVESTIGATE` | `'investigate'` | Moves to a heard noise or suspicion point while accumulating awareness if LOS opens. |
| `ENEMY_STATES.SEARCH` | `'search'` | Sweeps around `lastKnownPlayerPos` using cardinal/diagonal adjacent cells after losing chase LOS or failing to find target during `INVESTIGATE`. |
| `ENEMY_STATES.CHASE` | `'chase'` | Full pursuit toward live `playerWorldPos` (or `lastKnownPlayerPos` while `loseSightTimer < loseSightDuration`). |
| `ENEMY_STATES.ATTACK` | `'attack'` | Plays locked swing timeline (`attackDuration`), deals damage once at `attackHitDelay`, then checks chase range / cooldown. |
| `ENEMY_STATES.INCAPACITATED` | `'incapacitated'` | Forced by Flare Gun hit (`applyIncapacitation`). Enemy collapses flat to floor (`y = 0`), ignores perception, halts motion, counts down `incapacitatedTimer`. Upon expiry returns directly to `PATROL` (`_clearIncapacitation`). |

> **Special Override Flag — Echo Pulse Stun (`isStunned` / `stunTimer`):**
> `applyStun(durationSec)` (`EnemyAgent.js:1431`) does **not** swap `this.state` to a new enum value. Instead it saves `this._preStunState`, clears active attack state (`attackHitTriggered = false`), pauses movement & perception ticks while `stunTimer > 0`, shifts visuals to `#38bdf8`, and increments `this._lastStunEventId` so `HorrorAudioEngine` fires an edge-triggered stun sound. When `stunTimer` reaches `0`, the agent resumes.

---

## 2. State Transition Rules

```
                  (Flare Hit: any state except INCAPACITATED)
  +-------------------------------------------------------------------+
  v                                                                   |
[INCAPACITATED] --(incapacitatedTimer <= 0)--> [PATROL]               |
                                                                      |
  +---------------------------------------------------------------+   |
  v                                                               |   |
[IDLE] --(idleTimer >= idleDuration)--> [PATROL]                  |   |
  ^                                       |                       |   |
  | (waypoint reached)                    | (hears noise / exits) |   |
  +---------------------------------------+                       |   |
                                          v                       |   |
  [PATROL / IDLE] --(heardPlayer)---> [INVESTIGATE] <---+         |   |
        |                               |               |         |   |
        | (canSee && dist <=            | (target       | (Phantom|   |
        |  closeProximityRange,         |  reached or   |  hears  |   |
        |  OR suspicion >= delay,       |  3s stall)    |  new    |   |
        |  OR spot compromised)         v               |  sound) |   |
        +--------------------------> [SEARCH] ----------+         |   |
        |                               |                         |   |
        |                               | (searchTimer >=         |   |
        |                               |  searchDuration)        |   |
        |                               +------------------------>+   |
        |                                                             |
        +---------------------------> [CHASE] <--(spotted in SEARCH/--+
                                        | ^       INVESTIGATE)
                  (dist <= attackRange) | | (attackTimer >= attackDuration
                                        v |  || player hidden)
                                      [ATTACK]
```

### Key Transition Nuances (`EnemyAgent.js:5516-6380`)
- **Immediate Instant Chase** (`IDLE` / `PATROL` / `INVESTIGATE` / `SEARCH`):
  - Player is visible **and** `dist <= config.closeProximityRange`, **OR**
  - Player is inside a **compromised hiding spot** (`hidingSpot.compromised || spottedEntering || closeDiscoveryRadius || elevatedSightlineDetected || flashlightExposed`) and enemy sees/detects them, **OR**
  - Suspicion accumulation (`detectionTimer += delta`) reaches `config.detectionDelay`. Note: if Phantom enters `INVESTIGATE` from vision, `detectionTimer` accumulates faster; losing sight decays `detectionTimer` slowly at `delta * 0.65`.
- **Hidden Player Protection (`isPlayerHidden`)**:
  - When `playerHidden === true` (without compromise or `Phantom Veil` active), enemies in `CHASE` or `ATTACK` cannot retain live tracking (`canSee = false`). They pursue `lastKnownPlayerPos` until `loseSightTimer >= loseSightDuration`, then transition to `SEARCH` and eventually back to `PATROL`.
- **Search Waypoint Generation (`SEARCH`)**:
  - Cycles up to 4 candidate offsets around `lastKnownPlayerCell` (`[±1,0]`, `[0,±1]`, diagonals) searching outward until `searchTimer >= config.searchDuration`.

---

## 3. Complete Perception Pipeline (`_checkPerception`, `EnemyAgent.js:3835-4049`)

Constants (`EnemyAgent.js:52-53`):
- `VERTICAL_AWARENESS_THRESHOLD = 1.15` m (vertical distance `|playerY - enemyY|` beyond which non-elevated detection & ground melee cannot connect).
- `FLASHLIGHT_DETECT_RANGE` = derived from `hidingSpot.flashlightDetectRange` (`3.5–5.5m` when player flashlight is on inside a hiding spot).

### Step-by-Step Evaluation Order

1. **Phantom Veil Invisibility Override (`EnemyAgent.js:3865-3874`)**:
   - Checks `activeEffects?.phantomVeilRemainingMs > 0`.
   - Forces `isHidden = true` and `noiseDamping = 1.0` (skips all hiding-spot compromise checks and completely suppresses sight & proximity detection, though active footsteps are still subject to `noiseDamping`). Wait: inspect L3865–3875 carefully — when Phantom Veil is active, `phantomVeilActive` forces `canSee = false`, `spottedInHiding = false`, and prevents detection!
2. **Hiding Spot Noise Damping & Compromise Evaluation (`L3876-3995`)**:
   - If `hidingSpot?.isHidden` and NOT Phantom Veil:
     - `noiseDamping = hidingSpot.noiseDamping` (`0.52`–`0.88`, see `hidingConfig.js` table below).
     - Checks `spotCompromised = Boolean(hidingSpot.compromised || hidingSpot.spottedEntering || hidingSpot.exposure >= 1.0)`.
     - **Close Discovery**: If `hidingSpot.closeDiscoveryRadius > 0` and `!isElevatedAboveEnemy` (player height not > enemy + 1.15m) and `dist <= closeDiscoveryRadius` with wall LOS → **discovered (`spotCompromised = true`)**.
     - **Flashlight Exposure**: If `hidingSpot.flashlightOn && hidingSpot.flashlightDetectRange > 0` and `dist <= flashlightDetectRange` and in cone + wall LOS → **discovered**.
     - **Elevated Sightline (`elevatedPlatform`)**: If `verticalElevation >= 1.45` (player standing on elevated catwalk/platform), `!isElevatedAboveEnemy` doesn't block cone checks if in `visionRange`, within `visionFov`, and wall/prop LOS is clear → **detected**.
     - Wait: **Revenant Grounded Isolation (`L3947-3954`)**: If `this.type === 'revenant'` and `Math.abs((playerPos.y || 0) - (this.worldPos.y || 0)) >= VERTICAL_AWARENESS_THRESHOLD` (`1.15m`), close omni-proximity detection (`closeProximityRange`) and elevated spot compromise bypass are suppressed so a ground Revenant cannot magically sense a player resting safely on an upper platform or deep inside a closed floor hatch!
3. **Visual Cone + Dual LOS (`L3900-3960`)**:
   - `lookYaw = this._getPerceptionLookYaw()` (`L3814-3833`):
     - **Wraith / Revenant**: `this.facingAngle`
     - **Phantom**: `this.facingAngle + clamp(headPivot?.rotation?.y || 0, -1.05, 1.05)`
   - Horizontal forward vector `(sin(lookYaw), cos(lookYaw))` dotted with normalized `(toPlayerX, toPlayerZ)`.
   - Must satisfy `dist <= config.visionRange` AND `(angle <= config.visionFov * 0.5 || dist <= config.closeProximityRange)`.
   - Must pass `hasLineOfSightInMaze(enemyX, enemyZ, playerX, playerZ, maze)`.
   - If `_usesPropVisionOcclusion()` (**Phantom** & **Revenant** only), ALSO must pass `hasUnobstructedPropVisionLineOfSight(..., { includeEnemyOnly: true })` (height `>= 1.25m` props block vision).
4. **Sound & Acoustic Hearing (`L3996-4048`)**:
   - **Discrete Sound Event (`context.soundEvent`)**:
     - If present and `dist <= soundEvent.range * noiseDamping`, sets `heardPlayer = true` and records `soundTarget` + `soundTimestamp`.
   - **Continuous Movement Noise (`context.playerMotion`)**:
     - Only if `playerMotion.moved` and player isn't hidden (or exits loudly):
       - Base range = `playerMotion.isSprinting ? config.hearingSprintRange : config.hearingWalkRange`.
       - Effective range = `baseRange * noiseDamping`.
       - If `dist <= effectiveRange`, sets `heardPlayer = true`.

---

## 4. Hiding Spot Interaction Constants (`src/game/mechanics/hidingConfig.js`)

| Hiding Spot Type | `noiseDamping` | `closeDiscoveryRadius` | `flashlightDetectRange` | Enemy Interaction Notes |
|---|---|---|---|---|
| `metal_cupboard` (Industrial Locker) | `0.75` | `0` | `4.0` m | Doors shield sight; flashlight glow leaks detection |
| `pipe_crawlspace` (Utility Pipe Crawlspace) | `0.65` | `0` | `3.5` m | Low belly crawl; tightest acoustic seal after machinery |
| `machinery_housing` (Heavy Machinery) | `0.52` | `0` | `3.2` m | Best acoustic masking (`0.52x` sound range) |
| `wall_alcove` (Deep Shadow Recess) | `0.88` | `2.6` m | `5.0` m | Open shadow nook; close enemy sweep compromises at `2.6m`! |
| `elevated_platform` (Catwalk / Scaffold) | `0.85` | `0` | `4.8` m | `playerY` elevated above `1.15m`; Revenant ignores ground omni-sense |
| `heavy_curtains` (Industrial Divider Curtains) | `0.72` | `1.8` m | `4.2` m | Soft barrier; close contact (`1.8m`) exposes player |
| `floor_hatch` (Sunken Maintenance Hatch) | `0.65` | `0` | `3.5` m | Sub-floor recess; `playerY < -1.15m` shields from Revenant ground omni-sense |
| `storage_shelves` (Deep Rack Bay) | `0.80` | `2.2` m | `4.6` m | Slatted shelves; close enemy pass (`2.2m`) compromises |

### Mid-Entry Spotting & Denial (`MazeSceneEngine.js:3250-3635` & `4249-4323`)
- `_wasPlayerSpottedEnteringHiding(targetSpot)` checks if any non-stunned, non-incapacitated enemy is already chasing/attacking within `visionRange` with clear wall/prop LOS, or sees the player via `_checkPerception` at entry start.
- `_enforceMidEntryRevenantThreatCancellation()` runs continuously during any hiding-entry animation: if a **Revenant** (or active attacker on entry) spots the player mid-entry, entry immediately cancels (`abortReason = 'revenant_spotted_mid_entry'`), forcing the player back into combat and triggering `HorrorAudioEngine.onHidingDenied(...)`.
