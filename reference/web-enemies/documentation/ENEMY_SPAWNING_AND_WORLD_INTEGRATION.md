# Enemy Spawning, Progression & World Integration

> **Primary Source Files:** `src/game/generation/enemyPlacement.js`, `src/game/mechanics/levelProgression.js`, `src/game/generation/placementCoexistence.js`, `src/game/generation/placementPreferences.js`, `src/game/three/EnemyManager.js`, `src/game/three/MazeSceneEngine.js`, `src/game/engine/cloudSaveRestoration.js`, `src/game/mechanics/minimap.js`, `src/game/sandbox/sandboxDiagnostics.js`

---

## 1. Level Progression Roster & Stat Scaling (`src/game/mechanics/levelProgression.js`)

### Asymptotic Stat Scaling Formula (`L1378-1499`)
Given normalized integer `level >= 1`:
```js
const progress = Math.max(0, level - 1) / (Math.max(0, level - 1) + 25)
```
At `Lv 1`, `progress = 0.0` (exact `ENEMY_BASE_CONFIG`). At `Lv 26`, `progress = 0.50` (halfway to max caps). At `Lv 100`, `progress ≈ 0.798`.

| Stat Category | Wraith Max Scalar | Phantom Max Scalar | Revenant Max Scalar | Formula |
|---|---|---|---|---|
| `patrolSpeed`, `investigateSpeed`, `chaseSpeed` | `1.25x` | `1.30x` | `1.20x` | `base * (1 + progress * (maxMult - 1))` |
| `visionRange` | `1.22x` | `1.28x` | `1.22x` | `base * (1 + progress * (maxMult - 1))` |
| `hearingSprintRange`, `hearingWalkRange` | `1.25x` | `1.32x` | `1.25x` | `base * (1 + progress * (maxMult - 1))` |
| `loseSightDuration` | `1.15x` | `1.15x` | `1.15x` | `base * (1 + 0.15 * progress)` |
| `searchDuration` | `1.20x` | `1.20x` | `1.20x` | `base * (1 + 0.20 * progress)` |
| `detectionDelay` | `0.80x` | `0.80x` | `0.80x` | `base * (1 - 0.20 * progress)` |
| `attackCooldown` | `0.85x` | `0.85x` | `0.85x` | `base * (1 - 0.15 * progress)` |

### Progressive Roster Composition (`ENEMY_PROGRESSION_SCHEDULE`, `L1291-1376`)

| Level Range | Allowed Archetypes | Target Count Range | Composition Rules |
|---|---|---|---|
| `1 – 3` | Single deterministic pick from `['wraith', 'phantom']` (50/50 by seed) | `2 – 3` | Early onboarding: only 1 archetype per maze |
| `4 – 5` | `['wraith', 'phantom']` | `3 – 4` | Splits `ceil(n/2)` vs `floor(n/2)`, alternating lead by seed parity |
| `6 – 7` | `['wraith', 'phantom']` | `4` | `2 Wraith, 2 Phantom` |
| `8 – 10` | `['wraith', 'phantom']` | `4 – 5` | Mixed stealth & speed pressure |
| `11 – 15` | `['wraith', 'phantom', 'revenant']` | `6 – 9` | **Revenant debut:** `1` Revenant (or `2` if `targetCount >= 8`); remainder split Phantom-first across Wraith/Phantom |
| `16 – 20` | `['wraith', 'phantom', 'revenant']` | `8 – 11` | `max(1, floor(targetCount * 0.3))` Revenants |
| `21 – 25` | `['wraith', 'phantom', 'revenant']` | `10 – 13` | `floor(targetCount * 0.3)` Revenants |
| `26 – 50` | `['wraith', 'phantom', 'revenant']` | `12 – 18` | `floor(targetCount * 0.3)` Revenants |
| `51+` | `['wraith', 'phantom', 'revenant']` | `16 – 24` | Hard cap `maxTotalEnemies = 24`, max walkable ratio `0.22` |

---

## 2. Deterministic Spawn Placement & Safety Exclusions (`enemyPlacement.js`)

Seeded deterministically via `createRng(`${maze.seed}-enemies`)` (`enemyPlacement.js:658`).

### Exclusion Zones (`buildStartSafetyExclusionZones`, `L171-364`)
1. **Player Arrival Immunity**: Start cell `(start.row, start.col)`, Manhattan distance `<= 2`, arrival elevator doorway + initial forward corridor march (4 cells ahead + lateral neighbors for steps `<= 3`), plus Bresenham corridor LOS straight from `maze.start`.
2. **Objective & Deadlock Guard**: Exit elevator cell, hazard cells, hazard trap corridors, pockets behind hazards, and keycard pockets.
3. **Coexistence Tiers** (`placementCoexistence.js`): Checks prop clearance (`getNavigationClearanceRadius(radius)` ensures minimum navigable radius around furniture/machinery), spacing between enemy spawns, and reachability back to `maze.start` via BFS. If strict spacing cannot place the full requested count, relaxes soft preference spacing while **never** relaxing start safety, prop overlap, or hazard isolation.

---

## 3. World & Powerup Integration Points (`MazeSceneEngine.js`, `minimap.js`, `HorrorDirector.js`)

### Powerups Affecting Enemies
- **Phantom Veil (`phantom_veil`)**: Forces `isHidden = true` and `noiseDamping = 1.0` inside `_checkPerception`, disables hiding-spot mid-entry denial, and forces existing `CHASE`/`ATTACK` enemies to drop live LOS and decay into `SEARCH`.
- **Time Fragment (`time_fragment`)**: Inside `EnemyManager.update` (`L517-524`), halves effective `enemyDelta = delta * 0.5` (`TIME_FRAGMENT_ENEMY_TIME_SCALE`), reducing enemy locomotion speed, swing animation cadence, turn rate, timers, and Revenant shader swirl (`uMotionScale = 0.25`) + frost tinting (`0x67e8f9`).
- **Watcher's Eye (`watchers_eye`)**:
  - **3D Scene**: Calls `enemy.setWatchersEyeHighlight(true, elapsedSec)` revealing purple glowing wireframe capsule (`renderOrder 60–62`, `depthTest: false`) + floating gold threat ring halo (`y = 2.38`) through walls. Hidden automatically when an enemy is `INCAPACITATED`.
  - **2D Minimap (`minimap.js:465-595`)**: Reveals all non-incapacitated enemies within `WATCHERS_EYE_REVEAL_RADIUS_TILES = 10` tiles regardless of LOS/fog.
- **Echo Pulse (`echo_pulse`)**: `MazeSceneEngine.triggerEchoPulse(origin)` calls `enemyManager.applyEchoPulse` (`L436-508`), stunning enemies within `2.5D` blast radius (`verticalDelta <= 2.4m`), saving `_preStunState`, and firing `ENEMY_AUDIO_CATEGORIES.STUN`.
- **Warding Charm (`warding_charm`)**: Consumed (`-1`) inside `MazeSceneEngine.applyDamage()` (`L8744-8767`) to absorb `100%` of an enemy strike while triggering standard `damageImmunityDuration`.

---

## 4. Cloud Save Restoration, HUD & Sandbox (`cloudSaveRestoration.js`, `MazeViewport3D.jsx`, `sandboxDiagnostics.js`)

### Incapacitation Snapshot Persistence
- `EnemyManager.getIncapacitatedEnemySnapshots()` (`EnemyManager.js:597-626`) exports deterministic sorted array:
  `[{ id, type, remainingSec, durationSec }]` rounded to `0.1s`.
- `cloudSaveRestoration.js:135-189` (`restoreIncapacitatedEnemiesForMaze`) cross-checks each saved `id` against deterministically regenerated `maze.enemies`, verifies exact archetype match via `normalizeFlareEnemyType`, clamps `remainingSec <= durationSec <= resolveEnemyIncapacitationDuration(expectedType, currentLevel)`, and rejects invalid entries.
- `EnemyManager.restoreIncapacitatedEnemies(entries, level)` applies `enemy.restoreIncapacitation(remainingSec, durationSec)` (`skipCollapseAnimation: true`), placing enemies cleanly prone at `y = 0` upon reload.

### HUD & Sandbox Validation
- `MazeSceneEngine._syncIncapacitatedEnemiesToHud()` emits sorted HUD countdown entries whenever IDs/counts or rounded timer values change; `recoveredEnemies` emits `FLARE_FEEDBACK_TYPES.ENEMY_AWAKENED` notices in `MazeViewport3D.jsx`.
- `sandboxDiagnostics.js:204-265` & `884-890` verifies every deterministic spawn in `maze.enemies` registered successfully in `EnemyManager` (`liveEnemies === expectedEnemies`) and audits minimum spawn clearance and live AI states (`aiState`).
