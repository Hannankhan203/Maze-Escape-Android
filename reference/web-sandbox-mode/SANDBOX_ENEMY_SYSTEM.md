# Sandbox Enemy Configuration & Runtime Management

This document verifies the complete Sandbox enemy lifecycle from configuration through placement, Three.js instantiation, AI state machine, death behavior, and cleanup.

---

## 1. Zero-Enemy Guarantee & Auto-Spawning Rules

Does Sandbox spawn enemies automatically? **No — only if explicitly enabled in Sandbox config.**  
Can the enemy count be zero? **Yes — presets `minimal_hazards` / `single_entity_test`, clicking `Clear All` on the `Enemies` tab, disabling all enemies (`enabled: false`), or setting `quantity: 0` all produce `0` enemies.**

### Code Proof Path (`mazeGenerator.js` -> `MazeSceneEngine.js` -> `EnemyManager.js`)

1. **Generator (`mazeGenerator.js` + `sandboxConfig.js`):**
   - `resolveSandboxCategoryOptions()` builds `enemyConfig`:
     - `availableArchetypes`: array containing only enabled enemy IDs from `SANDBOX_CATEGORY_IDS.ENEMIES`.
     - `perArchetypeQuantities`: map of `{ [archetype]: quantity }` (`0` if `quantity === 0`, or target count if `quantity > 0` or `Auto`).
     - **`allowEmpty: true`** (explicitly tells `selectEnemiesForLevel()` and `placeEnemiesWithReport()` not to fall back to default Wraith spawning).
   - When `availableArchetypes.length === 0` or all quantities equal `0`, `maze.enemies` is set to **`[]`** (empty array).
2. **Engine Mount (`src/game/three/MazeSceneEngine.js:10390-10490`):**
   - `MazeSceneEngine.setMaze(maze)` invokes:
     ```js
     this.enemyManager.setMaze(maze, {
       autoSpawn: true,
       ...(this.config.enemies || {}),
       ...
     })
     ```
   - In Sandbox, `this.config.enemies` does **not** supply `count` or `archetypes` overrides (`App.jsx` passes `sandbox` payload, not `enemies: { count }`).
3. **Manager Initialization (`src/game/three/EnemyManager.js`):**
   - `EnemyManager.setMaze(maze, options)` reads `generatedEnemies = Array.isArray(maze.enemies) ? maze.enemies : []`.
   - `placements = generatedEnemies`. When `placements.length === 0`:
     - `fallbackCount = Number.isInteger(explicitCount) ? explicitCount : 0` -> **`0`**.
     - No fallback enemies are spawned. `this.enemies.size` remains **`0`**, and `stepFrame()` iterates an empty collection with zero unintended spawns.

> **Android Port Warning:** Never replicate a blind `"if enemies list is empty, spawn 1 default Wraith"` fallback when `gameMode == SANDBOX`. In Web, `allowEmpty: true` and `fallbackCount = 0` prevent ghost spawns in empty test floors.

---

## 2. Supported Enemy Archetypes (`threeConfig.js`, `EnemyAgent.js`)

All **three canonical archetypes** are supported in Sandbox (`ENEMY_TYPES` / `SANDBOX_CATEGORIES.enemies`):

| Archetype ID | Label | Sandbox Max Qty | Movement & Navigation | Distinct Mechanics in Source |
| :--- | :--- | :--- | :--- | :--- |
| `'wraith'` | **Wraith** | `12` | Standard patrol/investigate/chase speed; grid + steering | Baseline stalker; incapacitation duration 90s at Lv1 down to 25s at Lv30+ (`flareGunConfig.js`) |
| `'phantom'` | **Phantom** | `12` | Elevated agility, collision-aware pathfinding + line-of-sight pursuit | Reacts to `onPlayerExitedHiding()` (`MazeSceneEngine.js:3554-3563`); denies hiding when spotted nearby |
| `'revenant'` | **Revenant** | `12` | Larger footprint / heavy chassis (`width`/`radius` checked by `validateHazardColliderPlacement`), collision-aware pathfinding | Shorter Flare Gun incapacitation (45s at Lv1 down to 12s at Lv30+); aggressive hiding-spot spot/cancellation (`_enforceMidEntryRevenantThreatCancellation`); heavier audio & damage profile |

*(Exact per-archetype speeds, sight ranges, hearing radii, attack ranges, and damage values are defined inside `ENEMY_CONFIGS` in `src/game/three/threeConfig.js:240-410` and `src/game/three/EnemyAgent.js`.)*

---

## 3. Placement, Selection & Multiple Enemies (`enemyPlacement.js`, `levelProgression.js`)

- **Auto Quantity Allocation:** If an enabled enemy type uses `quantity: null` (`Auto`), `allocateEnemyQuantitiesForLevel()` distributes an auto budget across enabled archetypes (typically 1–2 in early baseline Sandbox). If explicit `quantity: 1..N` is set, exact count up to walkable-tile / cap bounds is requested.
- **Manual Placements (`manualPlacements`):** Coordinates placed in `ManualGridEditorModal` are validated first via `validateEnemyManualPlacement()` (must be walkable, not on `start`/`exit`, outside safe radius around player spawn, valid coexistence with hiding spots/hazards).
- **Automatic Placement (`placeEnemiesWithReport()`):** Remaining enemies are placed using `placementPreference` (`auto`, `near_start`, `far_start`, `corridors`, `dead_ends`, `central`, `spread`, `clustered`, `isolated`) with minimum spacing (`minDistanceFromStart`, inter-enemy spacing) enforced unless `allowPreferenceFallback` relaxes preference weighting.
- **Multiple Enemies:** Each entry receives a unique ID (`enemy-<archetype>-<index>`), its own `EnemyAgent` instance stored in `EnemyManager.enemies` (`Map`), its own Three.js rigged mesh (`buildEnemy.js`), independent AI state machine, independent BFS/A* path cache, and independent flare-incapacitation timer. `EnemyManager.update()` prevents enemy-enemy crowding via separation steering.

---

## 4. Enemy AI States, Combat & Hiding Interaction (`EnemyAgent.js`, `MazeSceneEngine.js`)

### 4.1 AI States (`ENEMY_STATES` in `EnemyAgent.js`)
- `'patrol'` -> navigates waypoints across walkable maze cells
- `'investigate'` -> moves toward player noise (sprinting, hazard clearing, flare shots, hiding exit) or last known position
- `'chase'` -> direct sight/pursuit of player; checks vertical Y elevation (e.g., player on `elevated_platform` above sight cone)
- `'attack'` -> executes one of 4 per-archetype attack animations + deals damage via `applyDamage()` (respects `warding_charm` one-hit shield!)
- `'incapacitated'` -> triggered when struck by a **Flare Gun projectile** (`flareProjectilePhysics.js`, `resolveEnemyIncapacitationDuration()`). Enemy freezes in collapsed pose with countdown notification (`WRAITH/PHANTOM/REVENANT INCAPACITATED` -> `HAS AWAKENED`).
- **Time Fragment & Echo Pulse effects:** `Time Fragment` (`T`) slows enemies within 8 tiles by 50% for 5s; `Echo Pulse` (`E`) stuns nearby enemies within 6 tiles for 2s; `Phantom Veil` (`Q`) conceals player from `_checkPerception()` for 4s.

### 4.2 Hiding-Spot Denial & Pursuit (`MazeSceneEngine.js:3500-3629`)
- If a **Phantom** or **Revenant** has line-of-sight or close proximity when the player attempts to enter a hiding spot, `_tryHandleHidingDenial()` rejects hiding entry (`hide_denied`).
- During hiding-entry animation, `_enforceMidEntryRevenantThreatCancellation()` cancels hiding entry mid-transition if a Phantom/Revenant spots the player, placing the player back at the entry anchor and calling `enemy.onPlayerExitedHiding()`.

---

## 5. Player Death, Restart & Instance Isolation

- **On Player Death (`health <= 0`):**
  - `MazeSceneEngine` sets `this.isGameOver = true`, invokes `horrorDirector.onGameOver()`, `audioEngine.onGameOver()`, and triggers React game-over state.
  - Inside `MazeSceneEngine.stepFrame()`, `if (this.isGameOver || this.hasWon)` **skips `this.enemyManager.update(...)`** completely. Enemies freeze in place at the moment of death — no post-death wandering or double-kills occur.
- **No Persistence Across Restarts or Regenerations:**
  - Clicking `"Restart (Same Seed)"`, `"Restart (New Seed)"`, `"Replay Test"`, or returning to Sandbox calls `MazeSceneEngine.clearMaze()` -> `this.enemyManager.clear()`, which disposes all `EnemyAgent` meshes, clears `this.enemies` Map, and nulls timers/targets before generating/loading the new maze.
  - Enemy AI state or instances **never carry over** between Sandbox sessions.
