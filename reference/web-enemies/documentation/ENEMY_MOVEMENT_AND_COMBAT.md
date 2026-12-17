# Enemy Movement, Navigation, Collision & Combat

> **Primary Source Files:** `src/game/three/EnemyAgent.js`, `src/game/three/EnemyManager.js`, `src/game/generation/pathfinder.js`, `src/game/world/gridCollision.js`, `src/game/world/propCollision.js`, `src/game/mechanics/flareGunConfig.js`, `src/game/mechanics/flareProjectilePhysics.js`, `src/game/three/MazeSceneEngine.js`

---

## 1. Dual-Tier Pathfinding & Navigation Architecture

THE ABYSS deliberately bifurcates navigation complexity across archetypes via `_usesCollisionAwareNavigation()` (`EnemyAgent.js:2764`):

| Feature | Wraith (`false`) | Phantom & Revenant (`true`) |
|---|---|---|
| Macro Grid Solver | `findShortestPath` (4-neighbor BFS across maze cells) | `findShortestPath` (4-neighbor BFS across maze cells) |
| Off-Center Patrol Lanes | Uses cell centers (`rawWaypoints`) | Biases patrol segments laterally using `PATROL_LANE_OFFSET_SEQUENCE = [-0.62, 0.58, -0.34, 0.34, 0.0]` via `_selectClearLaneWaypoint()` (`EnemyAgent.js:3040-3180`) |
| Corner Arc Shaping | Waypoint skipping via `_isSameCorridor` | Inward corridor corner arc smoothing for fluid turns |
| Prop Sub-Cell A\* | None (local 10-angle ray probes only) | Runs `findCollisionAwarePath` (9x9 sub-cell A\* inside blocked cells, `pathfinder.js:653`) whenever environmental props obstruct a corridor segment |
| String-Pulling Shortcut | `_isSameCorridor` direct line | `checkCorridorLineOfSight` + segment prop clearance check (`isSegmentClearInMaze`) |
| Melee Approach Goal | Aims directly at `playerWorldPos` | Samples candidate ring offsets around player via `_findBestMeleeApproachPos()` to step around nearby pillars/props (`EnemyAgent.js:3185-3355`) |

---

## 2. Steering, Obstacle Avoidance & Stuck Recovery (`_moveAlongPath`, `EnemyAgent.js:4054-4386`)

1. **Dynamic Lookahead**: Skips current waypoint if within `waypointRadius` (`0.22–0.42m`) or if a forward waypoint has clear corridor + prop LOS (`isSegmentClearInMaze`).
2. **Peer Avoidance Steering**: Accumulates separation steering impulses away from other live `enemyPeers` within `1.65m` (plus a deterministic counterclockwise tangential flanking nudge when head-on in tight corridors).
3. **10-Angle Local Obstacle Probe**: When direct travel toward next waypoint fails `isSegmentClearInMaze(currentPos, probeTarget, maze, clearanceRadius, { ignorePropIds })`, sweeps 10 symmetric angular offsets:
   `[±π/8, ±π/4, ±3π/8, ±π/2, ±5π/8]` (`22.5°` to `112.5°`), picking the lowest-cost unobstructed direction weighted by angular closeness and progress toward goal.
4. **Wall Sliding (`resolveGridCollision`)**: Applies clamped frame velocity against maze walls (`maze.grid`), dynamic doors/barriers, and active `propColliders` using the agent's `config.radius` (`0.55` / `0.50` / `0.64`).
5. **3-Stage Stuck Recovery**:
   - Tracks both `stuckTimer` (`speed < 0.08 m/s` while intending to move) and a **rolling `0.45s` oscillation displacement check** (`displacement < 0.22m` prevents corner ping-pong jitter).
   - **Stage 1 (`>= 0.5s`)**: Force immediate path recalculation (`pathRecalcTimer = 0`).
   - **Stage 2 (`>= 1.0s`)**: Clear cached `currentPath` & `rawWaypoints` to force fresh navigation solve from current cell.
   - **Stage 3 (`>= 1.8s`)**: Abort stuck branch (`INVESTIGATE`/`SEARCH`/`PATROL` advance to next anchor or revert to `PATROL`).

---

## 3. Multi-Enemy Physical Separation (`EnemyManager._resolveEnemySeparation`, `EnemyManager.js:674-838`)

Runs **3 iterative relaxation passes** after all enemies finish stepping each frame:
- Considers every pair `(A, B)` excluding disposed agents.
- Computes minimum distance `minSep = (A.radius + B.radius) * 0.94` (`EnemyAgent` base radii).
- Assigns **inverse mass weights** by state:
  - `INCAPACITATED`: weight `0.15` (grounded bodies barely slide; live enemies step around/over edges)
  - `ATTACK` or `isStunned`: weight `0.25` (keeps attackers anchored to swings)
  - `IDLE` or `SEARCH`: weight `0.65`
  - `PATROL` / `INVESTIGATE` / `CHASE`: weight `1.0`
- Splits overlap push proportionally by `wA / (wA + wB)`. Each pushed agent passes through `resolveGridCollision(...)`.
- **Wall-Pinned Reaction Transfer**: If agent `A` is pushed against a wall/prop and can only move fractionally (`actualMove < requestedPush`), the unabsorbed remainder transfers onto peer `B` so pairs never overlap inside tight doorways!

---

## 4. Melee Combat Mechanics (`EnemyAgent.js:68-1068`, `5249-5419`, `5816-6029`)

### Attack Variation Registry (`ENEMY_ATTACK_VARIATIONS`)
Each archetype owns 4 handcrafted variations cycled non-repeatingly by `_selectAttackVariation()`:
- **Wraith**: `right_slash`, `left_backhand`, `double_rend`, `lunging_thrust`
- **Phantom**: `frenzied_cross_slash`, `snapping_uppercut`, `jerking_claw_jab`, `ambush_pounce_swipe`
- **Revenant**: `crushing_slam`, `sweeping_cleave`, `skewering_lunge`, `rending_double_arc`

Each variation drives independent piecewise keyframes (`windup`, `strike`, `follow`, `recover`) for:
`torsoPitch`, `torsoYaw`, `torsoRoll`, `upperBodyOffsetY`, `upperBodyOffsetZ`, `headPitch/Yaw/Roll`, `rightArmPitch/Yaw/Roll`, `rightElbowPitch`, `rightWristPitch`, `leftArmPitch/Yaw/Roll`, `leftElbowPitch`, `leftWristPitch`.

### Hit Validation & Archetype Rules
When `this.state === ENEMY_STATES.ATTACK`:
1. **Interrupt on Stealth**: If `isPlayerHidden && !spotCompromised`, enemy aborts attack cleanly back to `CHASE`/`SEARCH`.
2. **Revenant Windup Lunge**: During attack progress `[0.14, hitPhase]`, steps forward along facing by `0.75 * delta * attackTimeScale` through `resolveGridCollision`.
3. **Hit Window Trigger** (fires once per swing when `attackTimer >= attackHitDelay` and `!attackHitTriggered`):
   - Sets `attackHitTriggered = true`.
   - Verifies `!isPlayerHidden || spotCompromised`.
   - Verifies vertical delta `Math.abs(playerY - enemyY) <= 1.10m`.
   - Calculates `effectiveAttackRange`:
     - Base `config.attackRange` (`1.35` Wraith, `1.40` Phantom, `2.05` Revenant)
     - Revenant receives **`+0.65m`** (`2.70m`) if attacking a compromised non-elevated hiding spot!
   - Checks `liveDist <= effectiveAttackRange * 1.25` (max lunge tolerance).
   - Checks wall LOS (`hasLineOfSightInMaze`) AND (for Phantom & Revenant) prop LOS (`hasUnobstructedPropLineOfSight`).
   - Checks directional strike cone:
     - **Wraith**: unconstrained (full `1.25x` reach arc).
     - **Phantom**: `dot >= Math.cos(Math.PI * 0.56)` (`±100.8°`).
     - **Revenant**: `dot >= Math.cos(Math.PI * 0.65)` (`±117°`).
   - Emits hit payload `{ enemyId, enemyType, damage: config.attackDamage, hitPos }` (`25` / `20` / `40` HP).

### Player Damage Mitigation & Side Effects (`MazeSceneEngine.js:8726-8825`)
- Ignored if `isGameOver`, `hasWon`, arrival/spawn/extraction protected, `health <= 0`, or post-hit `damageImmunityTimer > 0`.
- **Warding Charm**: If `wardingCharmsCount > 0`, decrements charm count by `1`, refreshes `damageImmunityTimer`, emits `absorbedByWardingCharm: true`, and negates all HP loss.
- Otherwise deducts `dmg`, triggers camera shake (`0.28`), aborts any ongoing environmental/repair handling (`furniture`, `pipes`, `steam`, `electrical`, `floorGrate`, `wallCollapse`, `waterTank`, `suspendedMachinery`, `ventilationDuct`), triggers hurt visual/audio feedback, and transitions `isGameOver` if `health <= 0`.

---

## 5. Flare Gun Projectile Physics & Incapacitation (`flareGunConfig.js`, `flareProjectilePhysics.js`, `EnemyAgent.js:1601-2406`)

### Projectile Flight & Swept Cylinder Hitbox
- Projectile constants (`flareGunConfig.js`): `FLARE_PROJECTILE_SPEED`, `FLARE_PROJECTILE_GRAVITY`, `FLARE_PROJECTILE_MAX_DISTANCE`, `FLARE_PROJECTILE_MAX_LIFETIME_SEC`, `FLARE_PROJECTILE_RADIUS`.
- Per-step (`_updateFlareProjectiles`), `resolveSweptFlareStep(prevPos, nextPos, maze, propCollisionIndex, enemies, options)`:
  1. Computes earliest static hit against maze walls, closed hiding doors, floor (`y <= 0`), ceiling, and solid props.
  2. Clips segment end to `tEnv` and tests swept ray-versus-upright-cylinder against every active non-incapacitated enemy:
     - `cylinderRadius = Math.max(0.44, (enemy.config?.radius || 0.55) * 0.96) + projectileRadius`
     - `cylinderHeight = ENEMY_FLARE_HIT_HEIGHT[type]` (`wraith: 2.08`, `phantom: 1.88`, `revenant: 2.12`)
  3. Returns earliest hit `{ hit: true, kind: 'enemy', enemy, point }` if `tEnemy <= tEnv`.

### Non-Stacking Level-Scaled Incapacitation & Collapse Animation
- Calling `applyIncapacitation(durationSec)`:
  - **Does not stack / extend** if enemy is already incapacitated (early returns `{ applied: false, reason: 'already_incapacitated' }`!).
  - Clears `stunTimer`, `attackTimer`, `detectionTimer`, `currentPath`.
  - Sets `state = ENEMY_STATES.INCAPACITATED`, `incapacitatedDuration = durationSec`, `incapacitatedTimer = durationSec`.
  - Runs 3-stage collapse (`_incapPoseStage`):
    1. **Stagger (`0 .. 0.32s`)**: Recoil tilt backwards, flailing arms.
    2. **Prone Drop (`0.32 .. 0.90s`)**: Smoothstep drops `rigGroup.position.y` & pitches whole body onto horizontal floor plane (`±90°` roll/pitch depending on collapse angle) with limbs splayed.
    3. **Resting / Breathing**: Subtle `0.015` chest breath oscillation on floor (`0` sensor light or dimmed burnt-amber `#5c3624 @ 0.08`).
    - When `restoreIncapacitation` is called from cloud save restoration, `collapseElapsed` jumps past stagger directly into steady prone state (`skipCollapseAnimation: true`).
  - **Recovery**: When `incapacitatedTimer <= 0`, agent executes brace-to-stand pose transition back to upright, emits `{ enemyId, enemyType, worldPos }` in `recoveredEnemies`, plays `onEnemyRecovered` sound + HUD wake notice, and resumes `PATROL`.
