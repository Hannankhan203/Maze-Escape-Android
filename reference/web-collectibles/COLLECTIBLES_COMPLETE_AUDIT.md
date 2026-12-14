# THE ABYSS — Complete Web Collectibles Audit

**Source of Truth:** Original THE ABYSS web application (`Hannankhan203/Maze-Escape`) in this repository.  
**Scope:** Strictly source-verified audit and specification of every collectible, pickup, usable item, progression objective, tactical resource, and dormant/legacy item system. No web files were modified and no Android gameplay code was implemented in this phase.

---

## 1. Executive Summary & Classification Matrix

In the production web game, collectible mechanics span **four distinct categories**:

1. **12 World Collectible Archetypes** defined in `COLLECTIBLE_TYPES` (`src/game/mechanics/collectiblesConfig.js`), split into:
   - **3 Permanent Non-Objective Categories** (`soul_shards`, `health_capsule`, `echo_reveal`) — eligible to spawn on every standard level.
   - **8 Optional Utility & Tactical Ability Categories** (`energy_cell`, `spectral_compass`, `phantom_veil`, `warding_charm`, `time_fragment`, `watchers_eye`, `echo_pulse`, `spirit_lantern`) — deterministically selected without replacement (`OPTIONAL_COLLECTIBLE_PICK_COUNT = 4` per level).
   - **1 Scarce Survival Ordnance Category** (`flare_ammo`) — excluded from `ALL_COLLECTIBLE_CATEGORIES` and placed separately via `placeFlareAmmoPickupsWithReport()` after enemies and hiding spots.
2. **1 Mandatory Progression Objective Item** (`resonance_keycard`) — `KEYCARD_COLLECTIBLE_TYPE = 'resonance_keycard'`, stored in `maze.keycards` / `state.keycards` (not `state.items`), gated by `objectivesEnabled`.
3. **2 Non-Pickup Tactical / Environmental Resources**:
   - **Wayfinder Objective Hint** (`DEFAULT_MAX_WAYFINDER_HINTS = 3` charges per level/run, stored in local React state inside `Minimap3D.jsx`).
   - **Flashlight Battery** (recharging 0–100 pool managed in `MazeSceneEngine.js`, replenished +30% by `energy_cell`).
4. **3 Dormant Legacy Power-Up Types** (`powerups.js`: `wall_pass`, `coin_magnet`, `echo_reveal`) + `coins` / `powerUps` arrays — retained for backward compatibility and partial HUD/audio/engine hooks, while `collectiblePlacement.js` always emits `coins: []` and `powerUps: []` in production runs.

### Master Inventory Table (All 13 Active World Pickups)

| # | Production ID | Display Name | Category / Subtype | Pickup Mode | Inventory / Storage | Activation | Duration / Quantity / Cooldown | Minimap Visible |
|---|---|---|---|---|---|---|---|---|
| 1 | `soul_shards` | Soul Shards | Permanent / Score Resource | Auto swept 3D contact | No inventory; increments `shardsCollected` & `shardBonus` (`+125`) | Immediate | Instant permanent score (`+125` each) | Yes (purple diamond) |
| 2 | `health_capsule` | Health Capsule | Permanent / Vital Restore | Auto swept 3D contact (rejected if `health >= maxHealth`) | No inventory; heals `health` directly | Immediate | `+25%` of `maxHealth` (`+25` HP at `100` max) | Yes (rose `+` cross) |
| 3 | `echo_reveal` | Echo Reveal | Permanent / Navigation Ability | Auto swept 3D contact | **Dual behavior**: increments `inventory.echo_reveal` AND immediately triggers `activeEffects.echoRevealRemainingMs` | Immediate on pickup (and has dormant reducer handler) | `4500ms` (`4.5s`) BFS path to `maze.exit` | Yes (cyan double ring + BFS blue dots when active) |
| 4 | `energy_cell` | Energy Cell | Optional / Resource Restore | Auto swept 3D contact (rejected if `battery >= maxBattery`) | No inventory; restores live `battery` directly | Immediate | `+30%` of `maxBattery` (`+30` at `100` max) | Yes (emerald battery w/ amber cap) |
| 5 | `spectral_compass` | Spectral Compass | Optional / Passive Magnet & Reveal | Auto swept 3D contact | No inventory; sets `activeEffects.spectralCompassRemainingMs` | Immediate (auto-renews to `6000ms` on repeat pickup) | `6000ms` (`6s`); `6.0m` shard pull, `6`-tile minimap objective reveal | Yes (blue circle + blue ring aura around player when active) |
| 6 | `phantom_veil` | Phantom Veil | Optional / Manual Stealth Ability | Auto swept 3D contact | Stored in `inventory.phantom_veil` (stackable integer count) | Manual (`Q` / HUD slot click) | `4000ms` (`4s`); blocked while already active | Yes (cyan dot) |
| 7 | `warding_charm` | Warding Charm | Optional / Passive Protective Shield | Auto swept 3D contact | No `inventory` slot used at runtime; increments `activeEffects.wardingCharmsCount` | Passive / reactive on next damage hit | 1 charge per pickup; absorbs full attack damage once (`0` HP lost) | Yes (amber shield crest) |
| 8 | `time_fragment` | Time Fragment | Optional / Manual Temporal Ability | Auto swept 3D contact | Stored in `inventory.time_fragment` (stackable) | Manual (`T` / HUD slot click) | `5000ms` (`5s`); `0.5x` enemy speed within `8` tiles; blocked while active | Yes (pink hourglass) |
| 9 | `watchers_eye` | Watcher's Eye | Optional / Manual Reconnaissance Ability | Auto swept 3D contact | Stored in `inventory.watchers_eye` (stackable) | Manual (`F` / HUD slot click) | `6000ms` (`6s`); reveals enemies within `10` tiles; blocked while active | Yes (violet eye w/ yellow pupil) |
| 10 | `echo_pulse` | Echo Pulse | Optional / Manual Stun Ability | Auto swept 3D contact | Stored in `inventory.echo_pulse` (stackable) | Manual (`E` / HUD slot click) | `2000ms` (`2.0s` enemy stun in `6`-tile radius; `0.9s` wave visual); **not blocked while active** | Yes (cyan concentric ring) |
| 11 | `spirit_lantern` | Spirit Lantern | Optional / Instant Illumination Ability | Auto swept 3D contact | No inventory; sets `activeEffects.spiritLanternRemainingMs` | Immediate (refreshes to `8000ms` on repeat pickup) | `8000ms` (`8s`); `8`-tile minimap path reveal + 3D warm light & `-48%` fog | Yes (amber lantern + amber circle aura when active) |
| 12 | `flare_ammo` | Flare Ammo | Survival / Ammunition Pickup | Auto swept 3D contact (rejected if `flareAmmo >= maxFlareAmmo`) | No `inventory` key; increments `state.flareAmmo` capped by `maxFlareAmmo` | Immediate ammo add; manual firing via Left-Click / Spacebar & `R` reload | `+2` rounds per pack (`STARTING_FLARE_AMMO = 3`, `MAX_FLARE_AMMO = 3`, max `3` packs/level, fire cooldown `0.45s`, reload `1.65s`) | **Fallback amber circle** (no dedicated branch in `minimap.js`, hidden in fog until discovered) |
| 13 | `resonance_keycard` | Resonance Keycard | Progression / Mandatory Objective | Auto swept 3D contact (when `objectivesEnabled !== false`) | Not in `inventory`; decrements `state.keycards` and increments `keysCollected` | Automatic gate progress; unlocking triggers when `keysCollected >= totalKeys` | Instant progression unlock; 2 per standard level (`Node A`, `Node B`) | Yes (upward cyan triangle) |

> **Important Note on Non-Shard Collectible Score Bonus:**  
> Verified in `src/game/mechanics/scoring.js` line 27: `STANDARD_SCORE_WEIGHTS.perCollectibleBonus = 100`. Every collected item in `state.items` EXCEPT `soul_shards` awards **+100** to `collectibleBonus` (even though the pickup toast only shows the effect/count, not `+100 Score`). `soul_shards` instead awards `perShardBonus = 125` to `shardBonus`. `resonance_keycard` awards `perKeyBonus = 300` at level completion (`calculateRunScore`), not mid-run `collectibleBonus`.

---

## 2. World Geometry, Collision & Pickup Architecture

### 2.1 How 3D Pickups Actually Trigger
In older 2D/turn-based tests, `gameReducer` supports tile-step collection via `MOVE` or `SYNC_PLAYER_CELL`. In the **production 3D game**, `MazeViewport3D` passes `skipCollectibles: true` when syncing player grid cells (`SYNC_PLAYER_CELL`) so grid-cell entry alone never prematurely collects items from a meter away. Instead:

1. **Continuous Swept 3D Capsule-vs-Collider Detection** (`src/game/three/collectiblePickup.js`):
   - Runs every animation frame in `MazeSceneEngine.update()` via `this.collectibleManager.update(...)` (`MazeSceneEngine.js:11632`) and after movement steps via `_evaluatePhysicalCollectiblePickups()` (`MazeSceneEngine.js:2289`).
   - Uses swept analytical segment-vs-cylinder/capsule intersection (`testSweptPlayerCollectibleOverlap`) between `prevPlayerWorldPos` and `playerWorldPos`, AND for moving items (attracted `soul_shards`), sweeps relative motion `(p1 - q1) - (p0 - q0)` using `prevItemPos -> currItemPos`.
   - Player capsule bounds: `playerRadius = movementConfig.radius ?? PLAYER_RADIUS` (`0.38m` from `threeConfig.js`), `playerHeight = PLAYER_CAPSULE_HEIGHT` (`1.80m`), spanning `[footY, footY + 1.80m]`.
   - Vertical overlap check (`verticalIntervalOverlap`): Player height segment overlaps `[itemCenterY - collider.halfHeight, itemCenterY + collider.halfHeight]`, where `itemCenterY` includes the mesh's animated `baseY + sin(...) * bobAmp`.
   - Horizontal overlap check: Shortest distance from segment `[(rel0.x, rel0.z) -> (rel1.x, rel1.z)]` to `(0, 0)` is `<= playerRadius + collider.radius`.

2. **Exact Per-Item 3D Pickup Collider Radii & Half-Heights** (`COLLECTIBLE_COLLIDER_SPECS`, `collectiblePickup.js:14–48`):

| Type | Horizontal Radius (`m`) | Vertical Half-Height (`m`) | Combined Trigger Distance (`PLAYER_RADIUS = 0.38m`) |
|---|---|---|---|
| `health_capsule` | `0.28` | `0.30` | `0.66m` |
| `soul_shards` | `0.26` | `0.30` | `0.64m` |
| `energy_cell` | `0.26` | `0.30` | `0.64m` |
| `echo_reveal` | `0.28` | `0.28` | `0.66m` |
| `spectral_compass` | `0.28` | `0.28` | `0.66m` |
| `phantom_veil` | `0.28` | `0.28` | `0.66m` |
| `warding_charm` | `0.28` | `0.28` | `0.66m` |
| `time_fragment` | `0.28` | `0.28` | `0.66m` |
| `watchers_eye` | `0.28` | `0.28` | `0.66m` |
| `echo_pulse` | `0.28` | `0.28` | `0.66m` |
| `spirit_lantern` | `0.26` | `0.30` | `0.64m` |
| `flare_ammo` | `0.24` | `0.27` | `0.62m` |
| `resonance_keycard` / `keycard` | `0.32` | `0.34` | `0.70m` |
| Default fallback | `0.28` | `0.28` | `0.66m` |

3. **Duplicate & Rejection Contact Debouncing** (`MazeSceneEngine.js:2243–2287`):
   - Accepted pickups are added to `this._collectedAttractedIds` immediately so swept checks over adjacent frames cannot dispatch `COLLECT_ITEM` / `COLLECT_KEYCARD` twice before React re-syncs `items`. Once `CollectibleManager` removes the entry from `this.items`/`this.keycards`, the ID is pruned.
   - Rejected pickups (full HP / full battery / full flare ammo) are tracked per-contact in `this._frameRejectedContactIds` and `this._activeRejectedContactIds`. The callback (`item_pickup_rejected` toast + low double-tap audio) fires **once on initial contact entry** and will not spam every frame while standing inside the item until the player steps out of contact and back in.

4. **Spawn/Extraction/Pause Guards**:
   - Pickups are completely disabled while `isGameOver`, `hasWon`, `isSpawnSequenceActive()`, `isExtractionSequenceActive()`, `isLevelTransitionActive()`, or `_arrivalActive` is true.

---

## 3. Complete 8-Stage Lifecycle for Every Item

### 3.1 `soul_shards` — Soul Shards
1. **Definition**: `COLLECTIBLE_TYPES.SOUL_SHARDS = 'soul_shards'`, permanent category, `scoreValue: 125`, `priority: 2` (`collectiblesConfig.js`). `getShardBonusValue() = 125` (`scoring.js:230`).
2. **Spawn/Placement**: Always included via `PERMANENT_COLLECTIBLE_CATEGORIES`. Base scale count `2` at effective level 1, scaling up to max `16` (`DEFAULT_COLLECTIBLE_QUANTITY_SETTINGS`). Placed AFTER higher-priority non-shard items in Wave 1+ (`buildWaveOrderedItemTypes`, `collectiblePlacement.js`) so non-shard pickups win scarce choke cells first. World position = cell center at `y = 0.92m`.
3. **Discovery**: Revealed on minimap only once the cell enters fog-of-war discovery (`revealAroundCell` 3×3 + 4-tile cardinal corridor LOS), `revealPathsInRadius(8)` (Spirit Lantern), `revealEchoPath` (Echo Reveal), or `revealNearbyObjectivesInRadius(6)` (Spectral Compass). Also magnetized from up to `6.0m` away (`SPECTRAL_COMPASS_ATTRACT_RADIUS_SQ = 36.0`) when Spectral Compass is active.
4. **Interaction/Pickup**: Automatic on swept capsule overlap (`0.26m` radius, `0.30m` halfHeight). No interaction key required.
5. **Ownership/Inventory**: Never enters `state.inventory` (`INVENTORY_COLLECTIBLE_TYPES` excludes `soul_shards`). Increments `state.shardsCollected += 1` and `state.shardBonus += 125`.
6. **Usage/Consumption**: Consumed instantly upon collection.
7. **Gameplay Effect**:
   - Adds `+125` to `shardBonus` (part of `calculateRunScore`).
   - Triggers HUD notice `"Soul Shard +125 Score (X/Y)"` (`2400ms`), rising amethyst crystal shimmer audio (`D6 -> A6 -> D7` pitched up `+2.5%` per shard capped at `1.18x`), subtitle `"Item collected: soul_shards"`, purple burst (`0xa855f7`, 10 spheres, `0.46s`), and light haptic pulse (`haptics.collectible`).
8. **Persistence/Removal**: Removed from `state.items` & `CollectibleManager.items`. Persisted in cloud save via `remainingItemIds`, `shardsCollected`, `shardBonus` (`cloudSaveRestoration.js` recalculates `shardsCollected = totalShards - remainingShards.length` and `shardBonus = shardsCollected * 125` deterministically from `remainingItemIds` if consistent). Lost on death (`DAMAGE_PLAYER -> isGameOver`) or level replay (`REPLAY_LEVEL`); `ADVANCE_LEVEL` carries only previous level's finalized `cumulativeScore`.

---

### 3.2 `health_capsule` — Health Capsule
1. **Definition**: `COLLECTIBLE_TYPES.HEALTH_CAPSULE = 'health_capsule'`, permanent category, `restorePercent: 25`, `priority: 1`.
2. **Spawn/Placement**: Always selected. `DEFAULT_COLLECTIBLE_QUANTITY_SETTINGS.health_capsule`: starts `minCount: 1, baseCount: 1, maxCount: 6, scalePerLevels: 0.25`. Placed at `y = 0.92m`, `dist >= 2` from `maze.start`.
3. **Discovery**: Fog-of-war / minimap item reveal rules (`#f43f5e` red cross).
4. **Interaction/Pickup**: Automatic swept 3D overlap (`0.28m`, `0.30m`). **Restriction**: If `health >= maxHealth` (100), collection is **rejected** (`rejectionReason: 'health_full'`), item stays in world, toast displays `"Health Full — Health Capsule Left"`, plays muted low double-tap audio (`triggerPickupRejectedCue`), and debounces until player separates.
5. **Ownership/Inventory**: Excluded from `INVENTORY_COLLECTIBLE_TYPES`. Does not enter `inventory`.
6. **Usage/Consumption**: Instant heal on contact when `health < maxHealth`.
7. **Gameplay Effect**:
   - `restoreAmount = Math.round(maxHealth * 0.25)` (`25` HP at `100` maxHealth).
   - `nextHealth = Math.min(maxHealth, currentHealth + restoreAmount)`.
   - Adds `+100` to `collectibleBonus` & `nonShardCollectiblesCollected += 1`.
   - Syncs to 3D `MazeSceneEngine.setHealth(state.health)` (`App.jsx`), ending any low-health audio warning above threshold.
   - Toast `"Health Capsule +X HP"` (`2400ms`), crimson burst (`0xf43f5e`), ascending chord (`F4->A4->C5->F5`), light haptic.
8. **Persistence/Removal**: Removed from world on collection (remains in world if rejected). Persisted via `health`, `remainingItemIds`, `collectibleBonus`, `nonShardCollectiblesCollected`.

---

### 3.3 `echo_reveal` — Echo Reveal
1. **Definition**: `COLLECTIBLE_TYPES.ECHO_REVEAL = 'echo_reveal'`, permanent category, `durationMs: 4500`, `priority: 3`.
2. **Spawn/Placement**: Always selected. `DEFAULT_COLLECTIBLE_QUANTITY_SETTINGS.echo_reveal`: `minCount: 1, baseCount: 1, maxCount: 3, scalePerLevels: 0.12`. Placed at `y = 0.92m`.
3. **Discovery**: Minimap renders cyan orb with outer ring (`#38bdf8`).
4. **Interaction/Pickup**: Automatic swept 3D overlap (`0.28m`, `0.28m`). No rejection condition (can be picked up even while active — resets duration to `4500ms`).
5. **Ownership/Inventory (CRITICAL QUIRK)**:
   - In `collectItemAtPosition` (`gameReducer.js:1467–1470`), `echo_reveal` falls through to the inventory branch (`inventory.echo_reveal += 1`).
   - Simultaneously in `applyCollectedItemEffectsAndFormatMessage` (`gameReducer.js:1664–1669`), it **immediately activates** `activeEffects.echoRevealRemainingMs = 4500`, and `COLLECT_ITEM` computes BFS `echoPath` from `playerPos` to `maze.exit` (`gameReducer.js:2377–2380`).
   - Although `activateStoredAbility` (`gameReducer.js:2074–2097`) has a manual activation case for `echo_reveal`, neither `useContinuousInput.js` nor `MazeViewport3D` (`MANUAL_COLLECTIBLE_TYPES`) binds a key or HUD slot to trigger it manually. `AbilitiesContent.jsx:87–95` displays countdown seconds if active, else `x{count}` if stored, else `'Auto'`.
6. **Usage/Consumption**: Consumed/activated immediately on pickup. `TICK_ABILITIES` counts down `echoRevealRemainingMs` and clears `echoPath = []` when it hits `0`. On `syncPlayerCell` while active, `resolveEchoRevealPath` reuses the remaining suffix of `echoPath` if the player stays on it, or recomputes BFS shortest path (`findShortestPath`) if the player steps off-path.
7. **Gameplay Effect**:
   - Spawns glowing blue/mint 3D floor motes + ground rings along every cell from `playerPos` to `maze.exit` (`CollectibleManager.syncEchoPath`), with final exit cell colored mint green (`0x6ee7b7`) and steps sky cyan (`0x38bdf8`).
   - Reveals all cells along `echoPath` + flanking wall cells on the minimap (`revealEchoPath`) and renders blue path dots.
   - Adds `+100` to `collectibleBonus`.
   - Toast `"Echo Reveal Acquired"`, audio E-major sonar rise, sky-cyan burst.
   - Note: In `Minimap3D.jsx`, no active-effect pill is rendered specifically for Echo Reveal in `maze-active-effects`; status is shown only in 3D path, minimap dots, and Pause → Abilities modal.
8. **Persistence/Removal**: Removed from world on pickup. Persisted via `remainingItemIds`, `inventory.echo_reveal`, and `activeEffects.echoRevealRemainingMs`. On cloud restore (`cloudSaveRestoration.js:461–471`), if `echoRevealRemainingMs > 0`, `echoPath` is freshly recomputed via `findShortestPath(maze.grid, playerPos, maze.exit)`.

---

### 3.4 `energy_cell` — Energy Cell
1. **Definition**: `COLLECTIBLE_TYPES.ENERGY_CELL = 'energy_cell'`, optional category, `restorePercent: 30`, `priority: 4`.
2. **Spawn/Placement**: Spawns only on levels where deterministic `selectCollectibleCategoriesForLevel()` selects `'energy_cell'` (4 of 8 optional categories per level). `minCount: 0, baseCount: 1, maxCount: 4, scalePerLevels: 0.2`. World `y = 0.90m`.
3. **Discovery**: Emerald vertical battery icon with amber terminal cap on minimap (`#10b981` / `#fbbf24`).
4. **Interaction/Pickup**: Automatic swept 3D overlap (`0.26m`, `0.30m`). **Restriction**: Rejected if `battery >= maxBattery` (`rejectionReason: 'battery_full'`, message `"Battery Full — Energy Cell Left"`). Note: `MazeSceneEngine.handlePhysicalCollectibleContact` checks live `this.battery >= this.maxBattery` before firing `_onCollectItem`, and passes `{ battery: this.battery, maxBattery: this.maxBattery }` so `gameReducer` restores relative to real-time battery rather than stale reducer state.
5. **Ownership/Inventory**: Excluded from `INVENTORY_COLLECTIBLE_TYPES`; never enters `inventory`.
6. **Usage/Consumption**: Immediate battery refill on contact (`+30%` of `maxBattery` = `+30`). `App.jsx` immediately calls `engineRef.current.setBattery(lastEvent.battery)` when `lastEvent.batteryRestored > 0`.
7. **Gameplay Effect**: Restores `30` flashlight battery (baseline drain is `4.0/sec` ON, passive recharge `12.0/sec` OFF in `MazeSceneEngine.js:1155–1156`; below `25`, flashlight flickers). Adds `+100` `collectibleBonus`. Toast `"Energy Cell +X% Battery"`, emerald burst (`0x10b981`), sawtooth/sine electric chirp.
8. **Persistence/Removal**: Persisted via `battery`, `remainingItemIds`, `collectibleBonus`.

---

### 3.5 `spectral_compass` — Spectral Compass
1. **Definition**: `COLLECTIBLE_TYPES.SPECTRAL_COMPASS = 'spectral_compass'`, optional category, `durationMs: 6000`, `priority: 5`.
2. **Spawn/Placement**: Selected via optional 4-of-8 pool. `minCount: 0, baseCount: 1, maxCount: 2, scalePerLevels: 0.08`. World `y = 0.90m`.
3. **Discovery**: Blue dot (`#3b82f6`) on minimap.
4. **Interaction/Pickup**: Automatic swept 3D overlap (`0.28m`, `0.28m`).
5. **Ownership/Inventory**: **Immediate auto-activation** despite `spectral_compass` still existing as a key in `INVENTORY_COLLECTIBLE_TYPES`. `collectItemAtPosition` returns early without incrementing `inventory.spectral_compass` (`gameReducer.js:1410–1435`), and `applyCollectedItemEffectsAndFormatMessage` sets `activeEffects.spectralCompassRemainingMs = 6000`.
6. **Usage/Consumption**: Ticks down in `TICK_ABILITIES` (`deltaMs`). Re-collecting refreshes timer to `6000ms` (does not stack duration).
7. **Gameplay Effect**:
   - **3D Soul Shard Magnetism** (`CollectibleManager.js:763–819`): All uncollected `soul_shards` within horizontal distance `6.0m` (`distSq <= 36.0`) smoothly fly horizontally toward `playerWorldPos` at `6.5 * delta` m/s (with vertical spring settling to `baseY + 0.15`), triggering swept pickup on contact. Keycards and other items are NOT magnetized.
   - **Minimap Objective Reveal** (`minimap.js:267–320`): Reveals cells (+ 4 cardinal neighbors) containing ANY uncollected `items` or `keycards` within `SPECTRAL_COMPASS_REVEAL_RADIUS_TILES = 6` Euclidean grid tiles of the player, and draws a faint blue circle aura (`rgba(59, 130, 246, 0.55)`) around the player on the minimap.
   - **HUD Pill** (`maze-active-effects`): `"Compass · X.Xs"`.
   - Adds `+100` `collectibleBonus`. Toast `"Spectral Compass Activated (6s)"`, blue burst (`0x3b82f6`), C-major arpeggio chime.
8. **Persistence/Removal**: Remaining ms persisted in `activeEffects.spectralCompassRemainingMs`; cleared on death, level advance, or replay.

---

### 3.6 `phantom_veil` — Phantom Veil
1. **Definition**: `COLLECTIBLE_TYPES.PHANTOM_VEIL = 'phantom_veil'`, optional category, `durationMs: 4000`, `shortcut: 'Q'`, `manualActivation: true`, `priority: 6`.
2. **Spawn/Placement**: Selected via optional 4-of-8 pool. `minCount: 0, baseCount: 1, maxCount: 3, scalePerLevels: 0.1`. World `y = 0.90m`.
3. **Discovery**: Cyan dot (`#22d3ee`) on minimap.
4. **Interaction/Pickup**: Automatic swept 3D overlap (`0.28m`, `0.28m`).
5. **Ownership/Inventory**: Stackable in `inventory.phantom_veil` (`+= 1`, capped only by cloud validator `9999`). Toast `"Phantom Veil Stored (xN)"`.
6. **Usage/Consumption**: Manual trigger via `Q` (rebindable `keyBindings.phantomVeil`) or clicking HUD slot (`maze-manual-inventory`). Deduplicated by `inputEventId`. **Blocked while already active** (`if (nextActive.phantomVeilRemainingMs > 0) return state`, `gameReducer.js:2100`). Decrements inventory by 1 and sets `activeEffects.phantomVeilRemainingMs = 4000`.
7. **Gameplay Effect**:
   - Enemy vision perception (`EnemyAgent.js:3848–3851, 3996–4008`) treats `isHidden = true` whenever `phantomVeilActive || activeEffects.phantomVeilRemainingMs > 0`. Enemies **cannot see** the player even in open corridors or chase range (hearing/sound checks still apply at `noiseDamping = 1.0`, see `3915–3920`, so sprinting or loud noises can still attract investigation without visual confirmation).
   - HUD pill `"Phantom Veil · X.Xs"`, toast `"Phantom Veil Activated — Concealed (4s)"`, audio triad `B4->F#5->B5`, medium haptic.
   - Pickup gives `+100` `collectibleBonus`.
8. **Persistence/Removal**: Unspent charges persist in `inventory.phantom_veil` across cloud save/load (`cloudSaveRestoration.js`), active timer in `activeEffects.phantomVeilRemainingMs`. Cleared on death, replay, or level advance.

---

### 3.7 `warding_charm` — Warding Charm
1. **Definition**: `COLLECTIBLE_TYPES.WARDING_CHARM = 'warding_charm'`, optional category, `charges: 1`, `priority: 7`.
2. **Spawn/Placement**: Selected via optional 4-of-8 pool. `minCount: 0, baseCount: 1, maxCount: 2, scalePerLevels: 0.08`. World `y = 0.90m`.
3. **Discovery**: Amber shield polygon (`#f59e0b`) on minimap.
4. **Interaction/Pickup**: Automatic swept 3D overlap (`0.28m`, `0.28m`).
5. **Ownership/Inventory**: Despite `warding_charm` existing in `INVENTORY_COLLECTIBLE_TYPES`, `collectItemAtPosition` returns early without incrementing `inventory.warding_charm` (`gameReducer.js:1437–1465`); instead `applyCollectedItemEffectsAndFormatMessage` increments `activeEffects.wardingCharmsCount += 1`. Charges **stack infinitely** (each pickup adds +1 shield).
6. **Usage/Consumption**: Passive, consumed automatically on next `DAMAGE_PLAYER` action (`gameReducer.js:2762–2781`) regardless of source (enemy attack OR hazard damage — anything dispatching `DAMAGE_PLAYER` with `damage > 0`).
7. **Gameplay Effect**:
   - Absorbs 100% of incoming hit damage (`health` stays unchanged, `damageTaken` and `hitsTaken` do NOT increment!).
   - Decrements `wardingCharmsCount` by 1 and emits `lastEvent.type = 'warding_charm_absorbed'` (`"Warding Charm Absorbed Attack!"`).
   - Triggers audio (`onWardingCharmAbsorbed` + subtitle `"Warding charm absorbed damage"`), amber flare HUD pill (`"Warding Shield xN"`), heavy/medium haptic feedback (`App.jsx`).
   - Pickup gives `+100` `collectibleBonus`.
8. **Persistence/Removal**: Persisted in `activeEffects.wardingCharmsCount` (integer `0..3600000` in cloud validator). Cleared on death, replay, or level advance.

---

### 3.8 `time_fragment` — Time Fragment
1. **Definition**: `COLLECTIBLE_TYPES.TIME_FRAGMENT = 'time_fragment'`, optional category, `durationMs: 5000`, `shortcut: 'T'`, `manualActivation: true`, `priority: 8`.
2. **Spawn/Placement**: Selected via optional 4-of-8 pool. `minCount: 0, baseCount: 1, maxCount: 3, scalePerLevels: 0.09`. World `y = 0.92m`.
3. **Discovery**: Pink hourglass glyph (`#ec4899`) on minimap.
4. **Interaction/Pickup**: Automatic swept 3D overlap (`0.28m`, `0.28m`).
5. **Ownership/Inventory**: Stackable in `inventory.time_fragment`. Toast `"Time Fragment Stored (xN)"`.
6. **Usage/Consumption**: Manual (`T` or HUD slot click). Blocked if `timeFragmentRemainingMs > 0`. Sets `timeFragmentRemainingMs = 5000`.
7. **Gameplay Effect**:
   - In `EnemyAgent.js:35–36, 5450–5458`: Every enemy within `TIME_FRAGMENT_RADIUS_TILES = 8` tiles (`8 * 3.2m = 25.6m`) of `playerWorldPos` becomes `isTimeSlowed = true`, reducing movement `speedMultiplier` to **`0.5`** (`50%` normal speed) and attack animation windup scale (`attackTimeScale = Math.max(0.25, speedMultiplier) = 0.5`).
   - **3D Enemy Visual Tint** (`buildEnemy.js:1471, 1565–1575`): Slowed enemies blend sensor color/emissive `28%` (`32%` for Phantom) toward temporal-frost cyan (`0x67e8f9`) and dim intensities (`0.78x` sensor light, `0.74x–0.76x` eyes).
   - HUD pill `"Time Slow · X.Xs"`, toast `"Time Fragment Activated — Nearby Enemies Slowed (5s)"`, downward chrono audio (`740->260Hz`).
   - Pickup gives `+100` `collectibleBonus`.
8. **Persistence/Removal**: Unspent count saved in `inventory.time_fragment`; active timer in `activeEffects.timeFragmentRemainingMs`.

---

### 3.9 `watchers_eye` — Watcher's Eye
1. **Definition**: `COLLECTIBLE_TYPES.WATCHERS_EYE = 'watchers_eye'`, optional category, `durationMs: 6000`, `shortcut: 'F'`, `manualActivation: true`, `priority: 9`.
2. **Spawn/Placement**: Selected via optional 4-of-8 pool. `minCount: 0, baseCount: 1, maxCount: 2, scalePerLevels: 0.08`. World `y = 0.92m`.
3. **Discovery**: Violet eye with gold pupil (`#8b5cf6` / `#fde047`) on minimap.
4. **Interaction/Pickup**: Automatic swept 3D overlap (`0.28m`, `0.28m`).
5. **Ownership/Inventory**: Stackable in `inventory.watchers_eye`. Toast `"Watcher's Eye Stored (xN)"`.
6. **Usage/Consumption**: Manual (`F` or HUD slot click). Blocked if `watchersEyeRemainingMs > 0`. Sets `watchersEyeRemainingMs = 6000`.
7. **Gameplay Effect**:
   - **3D Through-Wall Enemy Silhouette** (`EnemyAgent.js:37, 5463–5469` & `buildEnemy.js:1339–1467`): Enemies within `WATCHERS_EYE_RADIUS_TILES = 10` tiles (`32.0m`) activate `setEnemyWatchersEyeReveal(true)`, rendering a `depthTest: false, fog: false` purple translucent capsule hull (`0xa855f7`, opacity `0.32`), bright orchid wireframe (`0xf0abfc`, opacity `0.92`), and pulsing overhead yellow torus beacon (`0xfde047`) visible **through walls**.
   - **Minimap Enemy Reveal** (`minimap.js:465–599, 1252–1328`): Enemies within `10` tiles are drawn on the minimap **even through fog-of-war walls**, color-shifted to violet/magenta (`#c084fc` Wraith/Phantom 4-point star, `#a855f7` Revenant shielded hexagon) with `visibilityReason: 'watchers_eye'`.
   - HUD pill `"Watcher's Eye · X.Xs"`, toast `"Watcher's Eye Activated — Enemies Revealed (6s)"`, ascending clairvoyance sweep (`D5->A5->E6`).
   - Pickup gives `+100` `collectibleBonus`.
8. **Persistence/Removal**: Saved in `inventory.watchers_eye` and `activeEffects.watchersEyeRemainingMs`.

---

### 3.10 `echo_pulse` — Echo Pulse
1. **Definition**: `COLLECTIBLE_TYPES.ECHO_PULSE = 'echo_pulse'`, optional category, `durationMs: 2000`, `shortcut: 'E'`, `manualActivation: true`, `priority: 10`.
2. **Spawn/Placement**: Selected via optional 4-of-8 pool. `minCount: 0, baseCount: 1, maxCount: 3, scalePerLevels: 0.08`. World `y = 0.90m`.
3. **Discovery**: Cyan ring + center dot (`#06b6d4` / `#67e8f9`) on minimap.
4. **Interaction/Pickup**: Automatic swept 3D overlap (`0.28m`, `0.28m`).
5. **Ownership/Inventory**: Stackable in `inventory.echo_pulse`. Toast `"Echo Pulse Stored (xN)"`.
6. **Usage/Consumption**: Manual (`E` or HUD slot click). **Note**: `activateStoredAbility` (`gameReducer.js:2168–2193`) emits an instant event (`lastEvent.echoPulse = { radius: 6, duration: 2000, position: originCell }`) rather than setting a persistent `activeEffects` timer, so **there is NO cooldown/active lock** preventing rapid back-to-back consumption if stacked.
7. **Gameplay Effect**:
   - `App.jsx` forwards `lastEvent` to `MazeSceneEngine.handleGameEvent()`, which deduplicates by `eventId` and calls `triggerEchoPulse(origin, { eventId, radiusTiles: 6, durationSec: 2.0 })`.
   - `EnemyManager.applyEchoPulse` stuns every enemy within `6` tiles (`19.2m`) of the pulse origin for `2.0s` (`applyStun(2.0, eventId)` — turns enemy eyes sky-blue `0x38bdf8` and halts AI).
   - `CollectibleManager.spawnEchoPulse` spawns an expanding cyan shockwave ring mesh (`duration: 0.9s`, `maxRadius: 6 * CELL_SIZE = 19.2m`, `buildEchoPulseWaveMesh`).
   - Audio deep sub-punch (`185->48Hz`) + cyan bandpass shimmer; toast `"Echo Pulse Emitted — Nearby Enemies Stunned (2s)"`.
   - Pickup gives `+100` `collectibleBonus`.
8. **Persistence/Removal**: Unspent count saved in `inventory.echo_pulse`. Transient pulse wave/stun is not saved mid-animation (only flare incapacitations are saved in `restoredIncapacitatedEnemies`).

---

### 3.11 `spirit_lantern` — Spirit Lantern
1. **Definition**: `COLLECTIBLE_TYPES.SPIRIT_LANTERN = 'spirit_lantern'`, optional category, `durationMs: 8000`, `priority: 11`.
2. **Spawn/Placement**: Selected via optional 4-of-8 pool. `minCount: 0, baseCount: 1, maxCount: 2, scalePerLevels: 0.08`. World `y = 0.92m`.
3. **Discovery**: Golden lantern polygon (`#fbbf24`) on minimap.
4. **Interaction/Pickup**: Automatic swept 3D overlap (`0.26m`, `0.30m`).
5. **Ownership/Inventory**: **Immediate auto-activation** (`collectItemAtPosition` skips `inventory`, sets `activeEffects.spiritLanternRemainingMs = 8000`).
6. **Usage/Consumption**: Ticks down in `TICK_ABILITIES`. Re-pickup refreshes duration to `8000ms`.
7. **Gameplay Effect**:
   - **3D Illumination & Fog Clearing** (`MazeSceneEngine.js:2504–2612`): Smoothly ramps `_spiritLanternBlend` over `0.38s` (`smoothstep`). Moves `_spiritLanternLight` (`PointLight(0xfde68a, intensity, distance 42, decay 1.3)` at `playerY + 1.85m`) to `7.2 ± 0.45` intensity, boosts ambient (`+0.34`), hemisphere (`+0.56`), and fill (`+0.38`) lights, and cuts exponential fog density by **`48%`** (`cfg.fogDensity * (1 - 0.48 * ease)`).
   - **Minimap Path Illumination** (`minimap.js:183–227, 1402–1415`): Permanently reveals all `PATH` cells (+ cardinal neighbors) within Euclidean radius `SPIRIT_LANTERN_REVEAL_RADIUS_TILES = 8` tiles around the player without revealing enemies, and draws an amber circle aura on the minimap.
   - HUD pill `"Spirit Lantern · X.Xs"`, toast `"Spirit Lantern Ignited — Path & Area Illuminated (8s)"`, warm chord `A4->C#5->E5->A5`.
   - Pickup gives `+100` `collectibleBonus`.
8. **Persistence/Removal**: Remaining ms saved in `activeEffects.spiritLanternRemainingMs`. Restored lighting resumes immediately on cloud load.

---

### 3.12 `flare_ammo` — Flare Ammo (Emergency Signal Flares)
1. **Definition**: `COLLECTIBLE_TYPES.FLARE_AMMO = 'flare_ammo'`, survival ammunition category (`ammoAmount: 2`, `STARTING_FLARE_AMMO = 3`, `MAX_FLARE_AMMO = 3`, `FLARE_AMMO_PICKUP_REWARD = 2`, `FLARE_AMMO_MAX_PICKUPS_PER_LEVEL = 3`, `flareGunConfig.js`).
2. **Spawn/Placement**: **Never spawned by `placeCollectiblesWithReport`**. Placed separately at the very end of `generateMaze()` via `placeFlareAmmoPickupsWithReport()` (`collectiblePlacement.js:908–1465`) using isolated RNG stream `flare-ammo-placement-v1:level:{L}:seed:{S}`:
   - Level 1–2: **0 pickups** guaranteed (`[{ minLevel: 1, maxLevel: 2, weights: { 0: 1 } }]`).
   - Level 3–5: weighted `{ 0: 0.72, 1: 0.28 }`.
   - Level 6–9: `{ 0: 0.56, 1: 0.36, 2: 0.08 }`.
   - Level 10–14: `{ 0: 0.42, 1: 0.4, 2: 0.16, 3: 0.02 }`.
   - Level 15–19: `{ 0: 0.32, 1: 0.42, 2: 0.21, 3: 0.05 }`.
   - Level 20–25: `{ 0: 0.25, 1: 0.4, 2: 0.27, 3: 0.08 }`.
   - Level 26+: `{ 0: 0.2, 1: 0.38, 2: 0.3, 3: 0.12 }`.
   - Extra spatial safety rules: `startManhattan > 1`, `exitManhattan > 1`, strictly avoids hazard cells, corridor-sealing hazard footprints, hiding spots, and cells adjacent (`<= 1`) to enemies; maintains separation `[4..7, 3, 2]` between packs. World `y = 0.86m`.
3. **Discovery**: Rendered as fallback amber dot `#fbbf24` on minimap once discovered (no custom switch branch in `minimap.js:1208–1213`).
4. **Interaction/Pickup**: Automatic swept 3D overlap (`0.24m`, `0.27m`). **Restriction**: Rejected if live `flareAmmo >= maxFlareAmmo` (`rejectionReason: 'flare_ammo_full'`, message `"Flare Ammo Full — Flares Left"`).
5. **Ownership/Inventory**: Stored in `state.flareAmmo` (`0..3`), `state.maxFlareAmmo` (`3`), and `state.chamberLoaded` (`boolean`).
6. **Usage/Consumption**:
   - Adds `+2` rounds clamped to `3`. `App.jsx` syncs to `MazeSceneEngine.syncFlareGunState`.
   - Weapon consumption: Firing flare gun (Left-Click / Spacebar while Flare Gun equipped via `1`/`2`/scroll wheel) consumes 1 round (`FIRE_FLARE`), `cooldown: 0.45s`, manual/auto reload (`R` key or trigger when empty, `1.65s` duration, commit threshold `0.7`).
   - **Bonus scoring quirk**: `flare_ammo` pickups ARE inside `state.items` and NOT `soul_shards`, so picking up a `flare_ammo` pack also awards `+100` `collectibleBonus` (`gameReducer.js:2356–2364`).
7. **Gameplay Effect**: Direct projectile hit incapacitates Wraith (`7s` base), Phantom (`6s`), Revenant (`5s`) — with exponential late-level scaling (`resolveEnemyIncapacitationDuration`) floored at `3.5s`. Audio metallic click + brass shell clink. Toast `"Flare Ammo +N (X/3)"`.
8. **Persistence/Removal**: `flareAmmo`, `maxFlareAmmo`, `chamberLoaded` persist in cloud saves (`cloudSaveService.js`). On **`ADVANCE_LEVEL`** (`gameReducer.js:884`), Flare Ammo **automatically replenishes to full `3/3` chamber loaded**! On `REPLAY_LEVEL`, resets to `STARTING_FLARE_AMMO` (`3/3`).

---

### 3.13 `resonance_keycard` — Resonance Keycard
1. **Definition**: `KEYCARD_COLLECTIBLE_TYPE = 'resonance_keycard'` (`collectiblesConfig.js:25`). Separate entity array `maze.keycards` / `state.keycards`.
2. **Spawn/Placement**: Placed via `placeKeycardsWithReport()` (`keycardPlacement.js`) BEFORE standard collectibles using RNG `${maze.seed}-keycards`:
   - Standard count: `STANDARD_KEYCARD_COUNT = 2` (clamped by `maxKeycards: 8` and `25%` walkable cells; sandbox can configure 0–8+).
   - Labeled `Node A`, `Node B`, `Node C`...
   - Stratified across distance quantiles between `start` and `exit` (`dist >= 3` from start, avoids `exit`, avoids hazards and `maze.keycards` duplicates, tries to spread keycards apart). World `y = 1.02m`.
3. **Discovery**: Always shown as bright upward cyan triangle (`#22d3ee`) on minimap once cell is discovered (including via Spectral Compass `6`-tile reveal), ONLY when `objectivesEnabled === true`.
4. **Interaction/Pickup**: Automatic swept 3D overlap (`0.32m`, `0.34m`), ONLY when `objectivesEnabled !== false`.
5. **Ownership/Inventory**: Not in `inventory`. Removed from `state.keycards`; increments `keysCollected += 1`.
6. **Usage/Consumption**: Passive/automatic gate-unlock progression.
7. **Gameplay Effect**:
   - While `keysCollected < totalKeys`, `isExitLocked = true` (exit elevator doors stay locked, red palette, Wayfinder points to nearest reachable uncollected keycard).
   - Collecting an intermediate keycard triggers `lastEvent.type = 'keycard_collected'`, cyan particle burst, pitch-lifted harmonic triad (`659 -> 880 -> 1318Hz`), HUD gate notice `"Keycard Acquired (X/Y) — Z Remaining"` (`3200ms`).
   - Collecting the final keycard sets `isExitLocked = false`, triggers `gate_unlocked` + `gate_unlock` emerald burst at `maze.exit`, plays relay release + air surge + C-major chord, unlocks exit elevator doors (`setExitGateState(..., false)`), flips minimap exit marker from red-barred to emerald portal circle, and HUD notice `"Resonance Gate Unlocked — Proceed to Exit!"`.
   - Level score awards `+300` (`perKeyBonus`) per collected keycard (`calculateRunScore`).
8. **Persistence/Removal**: Persisted via `remainingKeycardIds`, `keysCollected`, `totalKeys`, `isExitLocked`. Resets per level. If `SET_OBJECTIVES_ENABLED` toggles off, keycards clear and exit unlocks immediately.

---

### 3.14 Non-Pickup Tactical Resource: Wayfinder Hint
- **Location**: `src/game/mechanics/wayfinder.js` & `src/components/game/Minimap3D.jsx`.
- **Capacity**: `DEFAULT_MAX_WAYFINDER_HINTS = 3` per level/run (`wayfinder.js:4`). Reset whenever `runKey = ${resolvedLevel}-${maze.id}-${maze.seed}-${runId}` changes (`Minimap3D.jsx:316–328`).
- **Activation**: Press `G` (`keyBindings.wayfinder`) or click `"Wayfinder [3]"` button on minimap.
- **Cooldown / Duration**: Active hint persists for `WAYFINDER_HINT_DURATION_MS = 5000` (`5s`). Clicking/pressing while a hint is ALREADY active simply refreshes the `5s` display WITHOUT consuming another charge (`Minimap3D.jsx:337–340`).
- **Effect**: Computes BFS shortest path (`computeWayfinderHint`) to **nearest reachable uncollected keycard** when `objectivesEnabled && isExitLocked`, else to **`maze.exit`**. Displays only directional ring/arrow (`North/South/East/West` + relative bearing `"Ahead"`, `"Behind Left"`, etc. + `distanceSteps` + 1-step next tile highlight if already discovered) — never leaks unexplored corridors.
- **Persistence**: **NOT persisted** in `cloudSaveService.js` — reloading a cloud save resets Wayfinder hints back to `3`.

---

### 3.15 Dormant Legacy Systems (`powerups.js` & `coins` / `powerUps`)
- **Files**: `src/game/mechanics/powerups.js`, leftover branches in `MazeViewport3D.jsx`, `App.jsx:860`, `MazeSceneEngine.js`, `highContrastOutlines.js`, `audioSynthesis.js`, `movement.js`.
- **Legacy Items**: `wall_pass` (`Space`, phases through 1 wall cell), `coin_magnet` (`Q`, `6000ms`, `2`-tile radius), `echo_reveal` (`E`, `4500ms`), and `coins`.
- **Production Status**: `placeCollectiblesWithReport` (`collectiblePlacement.js`) ALWAYS returns `coins: []` and `powerUps: []`. `gameReducer.js` never decrements or activates `wall_pass` or `coin_magnet` (`coin_magnet` was superseded by `spectral_compass`; `echo_reveal` migrated into `COLLECTIBLE_TYPES`). Do NOT expose legacy `coins`/`wall_pass`/`coin_magnet` as active pickups in Android port.

---

## 4. Placement, Scaling & Progression Rules

### 4.1 Category Selection (`selectCollectibleCategoriesForLevel`)
- File: `src/game/mechanics/levelProgression.js` (lines 780–1260).
- **Permanent 3** always selected: `['soul_shards', 'health_capsule', 'echo_reveal']` (`resonance_keycard` is managed separately as progression objective).
- **Optional 8 pool**: `['energy_cell', 'spectral_compass', 'phantom_veil', 'warding_charm', 'time_fragment', 'watchers_eye', 'echo_pulse', 'spirit_lantern']`.
- Deterministic PRNG string: `collectible-selection:level:${normLevel}:seed:${resolvedSeed}`.
- Shuffles optional pool with Fisher-Yates and picks **`4`** (`OPTIONAL_COLLECTIBLE_PICK_COUNT = 4`), so **7 standard collectible types + keycards + (optional L3+) flare ammo** can appear per level.

### 4.2 Quantity Scaling & Maze Caps (`allocateCollectibleQuantitiesForLevel`)
- Effective scaling level is **area-capped** (`getEffectiveScaleLevel(level, rows, cols)`):
  - `area <= 169` (`13×13`): effective level capped at `5`
  - `area <= 289` (`17×17`): capped at `10`
  - `area <= 625` (`25×25`): capped at `20`
  - Larger mazes: uncapped linear level
- Formula per selected category: `baseCount + floor((effectiveScaleLevel - 1) * scalePerLevels)`, clamped to `[minCount, maxCount]`.
- Global budget enforcement:
  - `maxTotalCollectibleItems = 64`
  - `maxWalkableOccupancyRatio = 0.44` (total collectibles + keycards cannot exceed 44% of walkable `PATH` cells).
  - If over budget, `soul_shards` and lower-priority items are trimmed down to category `minCount`.

### 4.3 Spatial Placement Constraints (`collectiblePlacement.js`)
- `placeCollectiblesWithReport` filters candidate `PATH` cells avoiding:
  - `maze.start` and `maze.exit`
  - Cells with BFS distance `< 2` from `maze.start` (`minStartDist: 2`)
  - All hazard cells (`hazards`), all keycard cells (`keycards`), already-used collectible cells, and reserved manual sandbox cells.
- **Wave Priority Interleaving** (`buildWaveOrderedItemTypes`):
  - Wave 0 places **1 instance of every non-shard item first** (sorted by priority: Health Capsule -> Echo Reveal -> Energy Cell -> Spectral Compass -> Phantom Veil -> Warding Charm -> Time Fragment -> Watcher's Eye -> Echo Pulse -> Spirit Lantern), followed by **half the shards**.
  - Subsequent waves alternate remaining utility items and shards so high-value survival items never lose all valid alcoves to shards.
- Deterministic RNG per run: seeded from `maze.seed`. Replaying or restoring a cloud save with the same `(level, baseSeed, seed)` regenerates identical item IDs, types, and `(row, col)` coordinates, allowing `remainingItemIds` / `remainingKeycardIds` filtering to restore world state identically.

---

## 5. Cross-Level, Death & Cloud Save Persistence Rules

| State Field | On `COLLECT_ITEM` / Use | On `DAMAGE_PLAYER` (`isGameOver`) | On `REPLAY_LEVEL` | On `ADVANCE_LEVEL` | Cloud Save & Restore (`cloudSaveService` + `cloudSaveRestoration`) |
|---|---|---|---|---|---|
| `items` / `remainingItemIds` | Removed by `id` | Frozen at death | Reset to full `maze.collectibles.items` | Reset to new level's items | Saved as `remainingItemIds`; restored by filtering regenerated `maze` |
| `keycards` / `remainingKeycardIds` | Removed by `id` | Frozen at death | Reset to `maze.keycards` | Reset to new level's keycards | Saved as `remainingKeycardIds`; restored & derives `keysCollected` & `isExitLocked` |
| `inventory` (6 keys in `collectiblesConfig` + 5 inactive keys) | Incremented/decremented | Retained in state (buttons disabled) | Reset to `0` (`createInitialInventory()`) | Reset to `0` (`createInitialInventory()`) | Saved as non-negative integer map (`0..9999`) |
| `activeEffects` (6 timers + `wardingCharmsCount`) | Activated / Ticked down (`TICK_ABILITIES`) | **Cleared to all `0`s** (`createInitialActiveEffects()`) | Reset to all `0`s | Reset to all `0`s | Saved as integer ms (`0..3600000`) & shield count; **forced to all 0s if `isGameOver`** on restore |
| `echoPath` | Set on `echo_reveal`, trimmed on move, cleared when timer hits 0 | Cleared if timer = 0 | Reset to `[]` | Reset to `[]` | **Not saved directly** — recomputed via BFS on restore if `echoRevealRemainingMs > 0` |
| `flareAmmo` / `chamberLoaded` | `+2` capped at `3` / `-1` on fire | Retained until replay | Reset to `STARTING_FLARE_AMMO` (`3`, `true`) | **Replenished to `3` (`MAX_FLARE_AMMO`), `chamberLoaded = true`** | Saved explicitly (`0..maxFlareAmmo`, bool) |
| `shardBonus` / `collectibleBonus` | `+125` / `+100` per pickup | Frozen | Reset to `0` | Folded into `cumulativeScore` on victory, reset for new level | Saved & cross-checked on restore |
| Wayfinder hints (`Minimap3D` local state) | Consumes 1 of 3 (`G` / click) | Lost on unmount | Reset to `3` (`runId` increments) | Reset to `3` | **Not saved** — resets to `3` on reload |
| Settings affecting collectibles | Audio SFX volumes, `highContrast`, `reducedMotion`, `subtitles`, custom `keyBindings` | Persists | Persists | Persists | Saved independently in user settings / `localStorage` |

---

## 6. Audited Quirks & Edge Cases (Documented As-Implemented)

1. **`echo_reveal` Dual Auto-Activate + Inventory Increment**: Collecting `echo_reveal` both stores `inventory.echo_reveal += 1` AND starts the `4500ms` timer immediately, yet there is no keyboard binding or HUD button to spend stored `inventory.echo_reveal` charges.
2. **`echo_pulse` Stack Re-Triggering**: `phantom_veil`, `time_fragment`, and `watchers_eye` explicitly guard against re-activation while active; `echo_pulse` has no cooldown guard and can fire multiple shockwaves back-to-back if the player has >= 2 stored.
3. **`warding_charm`, `spectral_compass`, `spirit_lantern` Unused Inventory Keys**: All three appear in `INVENTORY_COLLECTIBLE_TYPES` (`createInitialInventory()`) and `cloudSaveService` schema, yet `collectItemAtPosition` handles them immediately and leaves their `inventory[type]` values permanently at `0` (`AbilitiesContent.jsx` shows `x0` or countdown ms).
4. **3 Shared Fallback 3D Meshes**: `spectral_compass`, `phantom_veil`, and `warding_charm` share the fallback dodecahedron+octahedron+torus procedural builder in `buildCollectibles.js` (differentiated by accent colors `0x3b82f6`, `0x06b6d4`, `0xf59e0b`).
5. **`flare_ammo` Uses Minimap Fallback Circle**: `minimap.js` handles 11 named `item.type` branches (`collectible_types`), causing `flare_ammo` to render using the generic `#fbbf24` amber dot fallback.
6. **`flare_ammo` Awards `+100` Non-Shard Collectible Bonus**: `gameReducer.js` awards `perCollectibleBonus` (`100`) to any item in `state.items` whose `type !== 'soul_shards'`, including `flare_ammo`.
7. **Stale `magnetRemainingMs` Reference in `App.jsx:860`**: `App.jsx` checks `state.activeEffects?.magnetRemainingMs || state.activeEffects?.spectralCompassRemainingMs`, though `magnetRemainingMs` does not exist on `createInitialActiveEffects()`.
8. **Score Constants**: `perShardBonus = 125`, `perCollectibleBonus = 100`, `perKeyBonus = 300` (`scoring.js:23–28`). Any external doc stating `250` for collectibles is outdated.
