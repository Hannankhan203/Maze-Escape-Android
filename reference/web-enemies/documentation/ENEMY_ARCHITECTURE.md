# Enemy Architecture Overview

## 1. Architectural Pattern: Unified Controller + Archetype Geometry & Parameterization

THE ABYSS (Web) implements all three enemies (**Wraith**, **Phantom**, **Revenant**) through a **composition-over-inheritance** runtime design rather than subclassing `EnemyAgent`:

1. **`src/game/generation/enemyPlacement.js`**
   - Defines canonical `ENEMY_TYPES` (`'wraith'`, `'phantom'`, `'revenant'`), `normalizeEnemyType()`, and `ENEMY_BASE_CONFIG`.
   - Deterministically computes patrol corridors, safety exclusions, prop clearance, and seeded spawn anchors via `placeEnemies(maze, options)`.
2. **`src/game/mechanics/levelProgression.js`**
   - Resolves per-level roster counts and archetype compositions via `ENEMY_PROGRESSION_SCHEDULE` and `resolveEnemyCompositionForLevel()`.
   - Scales base stats asymptotically by level via `resolveEnemyAiConfigForLevel()`.
3. **`src/game/three/EnemyManager.js`**
   - Owns the active `Map<string, EnemyAgent>` (`this.enemies`) and ordered array (`this.enemyList`), capped light budget (`maxEnemyLights`, default `3`), peer-separation physics (`_resolveEnemySeparation`), **Echo Pulse** blast dispatch (`applyEchoPulse`), **Time Fragment** delta dilation (`0.5x` when active), and **Flare Gun** incapacitation snapshot/restore (`getIncapacitatedEnemySnapshots`, `restoreIncapacitatedEnemies`).
4. **`src/game/three/EnemyAgent.js`**
   - Single parameterized runtime class (`EnemyAgent`, 6,812 lines) governing the 7-state FSM (`ENEMY_STATES`), perception pipeline, dual-tier navigation, obstacle avoidance, 12 bespoke attack timelines (`ENEMY_ATTACK_VARIATIONS`), 3-stage flare collapse animation, and procedural skeletal/shader animation.
   - Branches on `this.type` (`ENEMY_TYPES.WRAITH`, `ENEMY_TYPES.PHANTOM`, `ENEMY_TYPES.REVENANT`) for archetype-specific capabilities rather than polymorphism.
5. **`src/game/three/buildEnemy.js` + `*Geometry.js`**
   - Procedural 3D rig factory (`buildEnemy({ type, ... })`) backed by `wraithGeometry.js`, `phantomGeometry.js`, and `revenantGeometry.js`.
   - Pools static BufferGeometries and shared MeshStandardMaterials in `enemyGeoPool` / `enemyMatPool` (`markSharedResource`) while giving each instance its own `sensor` eye material, optional `PointLight`, Watcher's Eye purple wireframe overlay rig, and (for Revenant) custom GLSL `PointsMaterial` uniforms.

---

## 2. Canonical Archetype Identifiers & Normalization

| Archetype Name | `ENEMY_TYPES` Constant | Normalized ID | Display Label | Default Fallback Behavior |
|---|---|---|---|---|
| **Wraith** | `ENEMY_TYPES.WRAITH` | `'wraith'` | `"Wraith"` | `normalizeEnemyType()` returns `'wraith'` for null/undefined/unknown values (`enemyPlacement.js:25`). |
| **Phantom** | `ENEMY_TYPES.PHANTOM` | `'phantom'` | `"Phantom"` | Explicit `'phantom'` (case-insensitive trimmed). |
| **Revenant** | `ENEMY_TYPES.REVENANT` | `'revenant'` | `"Revenant"` | Explicit `'revenant'` (case-insensitive trimmed). |

- Note in `flareGunConfig.js:179`: `normalizeFlareEnemyType(type)` strictly returns `'wraith'`, `'phantom'`, `'revenant'`, or `null` (unlike `normalizeEnemyType`, unknown strings do **not** silently map to `'wraith'`).

---

## 3. Base Archetype Configuration Matrix (`ENEMY_BASE_CONFIG`)

Source: `src/game/generation/enemyPlacement.js` L27–95.

| Parameter | Unit | Wraith | Phantom | Revenant |
|---|---|---|---|---|
| `patrolSpeed` | m/s | `2.5` | `2.85` | `1.85` |
| `investigateSpeed` | m/s | `3.5` | `4.2` | `2.55` |
| `chaseSpeed` | m/s | `5.15` | `4.75` | `3.65` |
| `turnSpeed` | rad/s | `7.5` | `9.0` | `5.0` |
| `radius` | m | `0.55` | `0.50` | `0.64` |
| `visionRange` | m | `13.5` | `12.5` | `10.5` |
| `visionFov` | rad (deg) | `Math.PI * 0.65` (117°) | `Math.PI * 0.78` (140.4°) | `Math.PI * 0.55` (99°) |
| `closeProximityRange` | m | `1.65` | `2.0` | `1.5` |
| `hearingSprintRange` | m | `11.0` | `15.5` | `8.5` |
| `hearingWalkRange` | m | `4.5` | `7.8` | `3.5` |
| `detectionDelay` | s | `0.32` | `0.24` | `0.48` |
| `loseSightDuration` | s | `2.35` | `2.0` | `1.9` |
| `searchDuration` | s | `3.2` | `4.8` | `2.8` |
| `idleDuration` | s | `1.8` | `1.4` | `2.4` |
| `attackRange` | m | `1.35` | `1.4` | `2.05` |
| `attackDuration` | s | `0.8` | `0.68` | `1.05` |
| `attackHitDelay` | s | `0.38` | `0.32` | `0.58` |
| `attackCooldown` | s | `1.75` | `1.45` | `2.35` |
| `attackDamage` | HP | `25` | `20` | `40` |

---

## 4. Behavioral & Architectural Differences Summary

| Subsystem | Wraith (`wraith`) | Phantom (`phantom`) | Revenant (`revenant`) |
|---|---|---|---|
| **Tactical Identity** | Fast hovering spectral purifier / pursuit sprinter (highest chase speed `5.15 m/s`, `25` dmg) | High-awareness acoustic stalker & rapid slasher (widest FOV `140.4°`, swept head look yaw, highest hearing `15.5m / 7.8m`, longest search `4.8s`, shortest cooldown `1.45s`) | Heavy armored juggernaut & hiding-spot bruiser (largest radius `0.64m`, longest melee reach `2.05m` + `0.65m` compromised-spot bonus, highest damage `40`, 3-phase turn rate, circling stalk, shorter flare incap `45s→12s`) |
| **Prop Vision Occlusion** | Wall LOS only (`hasLineOfSightInMaze`) | Wall LOS + Prop Vision LOS (`hasUnobstructedPropVisionLineOfSight`) | Wall LOS + Prop Vision LOS (`hasUnobstructedPropVisionLineOfSight`) |
| **Melee Strike Prop LOS** | Wall LOS only | Wall + Prop LOS (`hasUnobstructedPropLineOfSight`) | Wall + Prop LOS (`hasUnobstructedPropLineOfSight`) |
| **Collision-Aware Sub-Cell A*** | Disabled (BFS cell centers + direct same-cell steer) | Enabled (`findCollisionAwarePath` 9x9 grid, off-center patrol lanes, corner arcs, melee approach ring search) | Enabled (`findCollisionAwarePath` 9x9 grid, off-center patrol lanes, corner arcs, melee approach ring search) |
| **Vertical Attack & Perception** | Omnidirectional within vertical awareness (`1.15m` perception, `1.10m` attack) | Omnidirectional + swept head look (`[-1.05, 1.05]` rad) | Grounded: `Math.abs(playerY - enemyY) < 1.15` blocks close omni-sense through overhead platforms/floor hatches (`EnemyAgent.js:3947-3954`) and triggers immediate mid-entry hiding denial (`MazeSceneEngine.js:3601`) |
| **Post-Attack / Cooldown Behavior** | Direct pursuit hold at `attackRange * 0.85` | Direct pursuit hold; fast repeat slashes | Windup forward lunge (`0.75 * delta`); active circling strafe at `chaseSpeed * 0.46` toward `1.18m` standoff during `attackCooldownTimer > 0` |
| **Visual Scale & Rig** | `(1.0, 1.0, 1.0)`, floating robe/tendrils (`hipHeight 1.08`), no leg knees, luminous pale eyes | `(0.90, 0.93, 0.95)`, articulated crooked legs/knees, burial coat, ragged hair, dim dead cataract eyes | `(1.12, 1.18, 1.12)`, abyssal void core + dual transparent shrouds + custom GLSL additive `THREE.Points` motes (`72` inner + `56` outer) |
| **Flare Incapacitation Curve** | `90s` (Lv1) down to `25s` (Lv30+) | `90s` (Lv1) down to `25s` (Lv30+) | `45s` (Lv1) down to `12s` (Lv30+) |

---

## 5. Runtime Lifecycle & Frame Dataflow

1. **Maze Build (`MazeSceneEngine.setMaze`)**:
   - `mazeGenerator.js` calls `placeEnemies(maze, { level, seed, ... })` after placing hiding spots, hazards, props, keycards, collectibles, and coins.
   - `MazeSceneEngine.js:10430` calls `enemyManager.setMaze(maze, { autoSpawn: true, maxEnemyLights, particlesEnabled, reducedMotion })`.
   - `EnemyManager.setMaze` clears previous agents, resolves level-scaled configs via `resolveEnemyAiConfigForLevel`, allocates sensor lights up to `maxEnemyLights` (`3` default, prioritizing Revenant/Phantom/closer enemies or round-robin), and instantiates `new EnemyAgent(scene, config)`.
   - If restoring a cloud save, `MazeSceneEngine` calls `enemyManager.restoreIncapacitatedEnemies(pending, maze.level)` immediately after spawning.
2. **Per-Frame Update (`MazeSceneEngine.update` → `EnemyManager.update` → `EnemyAgent.update`)**:
   - Time Fragment (`activeEffects.timeFragmentRemainingMs > 0`) scales enemy `delta` by `0.5` (`TIME_FRAGMENT_ENEMY_TIME_SCALE`).
   - Each non-incapacitated `EnemyAgent.update(enemyDelta, context)` runs: stun check → `_checkPerception` → FSM transition (`IDLE`/`PATROL`/`INVESTIGATE`/`SEARCH`/`CHASE`/`ATTACK`) → navigation & collision → `updateEnemyVisualState` → skeletal & shader animation (`> 34m` distance skips heavy limb articulation unless `CHASE`/`ATTACK`).
   - `EnemyManager._resolveEnemySeparation` runs 3 passes of inverse-mass circle separation with grid collision clamping.
   - `EnemyManager.update` returns `{ chasingCount, attackingCount, alertCount, nearestEnemyDistance, incapacitatedCount, attackHits, recoveredEnemies }`.
   - `MazeSceneEngine` routes `attackHits` to `applyDamage()` (handling Warding Charm absorption, health deduction, and hiding-spot entry abort), `recoveredEnemies` to audio/HUD wake banners, and passes `enemies` to `HorrorAudioEngine.update()`, `HorrorDirector.update()`, and `Minimap3D`.
3. **Destruction (`EnemyManager.dispose` / `disposeEnemy`)**:
   - Disposes per-instance materials (`sensor`, `PointsMaterial` shader clone, Watcher's Eye overlay materials) and removes `THREE.Group` from scene while preserving pooled shared geometries and materials (`isSharedResource === true`). Static shared pools clear on full scene teardown via `disposeEnemyPools()`.
