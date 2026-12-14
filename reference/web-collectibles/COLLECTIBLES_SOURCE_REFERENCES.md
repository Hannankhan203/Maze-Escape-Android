# THE ABYSS — Collectibles Exact Source Code Cross-References

Exact file paths, exported identifiers, functions, constants, and verified line numbers in the original web codebase for every stage of the collectibles lifecycle.

---

## 1. Definitions & Data Schemas

| Concept | File | Lines | Exact Identifiers / Values |
|---|---|---|---|
| Collectible IDs & Keycard ID | `src/game/mechanics/collectiblesConfig.js` | `1–26` | `COLLECTIBLE_TYPES` (`12` values), `KEYCARD_COLLECTIBLE_TYPE = 'resonance_keycard'` |
| Category Partitioning | `src/game/mechanics/collectiblesConfig.js` | `28–55` | `PERMANENT_COLLECTIBLE_CATEGORIES` (`3` items + `resonance_keycard` in `ALL_COLLECTIBLE_CATEGORIES`), `OPTIONAL_COLLECTIBLE_CATEGORIES` (`8`), `OPTIONAL_COLLECTIBLE_PICK_COUNT = 4`, `MANUAL_COLLECTIBLE_TYPES` (`4`), `INVENTORY_COLLECTIBLE_TYPES` (`11`) |
| Item Metadata (`label`, `durationMs`, `restorePercent`, `charges`, `shortcut`, `priority`, `ammoAmount`) | `src/game/mechanics/collectiblesConfig.js` | `67–203` | `COLLECTIBLE_CONFIG` |
| Initial Inventory & Active Effects | `src/game/mechanics/collectiblesConfig.js` | `205–227` | `createInitialInventory()`, `createInitialActiveEffects()` (`6` timer ms fields + `wardingCharmsCount: 0`) |
| Flare Gun / Ammo Constants & Schedule | `src/game/mechanics/flareGunConfig.js` | `1–95` | `STARTING_FLARE_AMMO = 3`, `MAX_FLARE_AMMO = 3`, `FLARE_AMMO_PICKUP_REWARD = 2`, `FLARE_AMMO_MAX_PICKUPS_PER_LEVEL = 3`, `FLARE_FIRE_COOLDOWN_SEC = 0.45`, `FLARE_RELOAD_DURATION_SEC = 1.65`, `DEFAULT_FLARE_AMMO_SPAWN_SCHEDULE` |
| Flare Ammo Plan & Enemy Stun Duration | `src/game/mechanics/flareGunConfig.js` | `350–734` | `resolveFlareAmmoSpawnPlan()`, `resolveEnemyIncapacitationDuration()`, `ENEMY_INCAPACITATION_NOTIFICATIONS` |
| Scoring Weights | `src/game/mechanics/scoring.js` | `22–31`, `230–248` | `STANDARD_SCORE_WEIGHTS` (`perKeyBonus: 300`, `perShardBonus: 125`, `perCollectibleBonus: 100`), `getShardBonusValue()`, `getCollectibleBonusValue()`, `getKeycardBonusValue()` |
| Dormant Legacy Powerups | `src/game/mechanics/powerups.js` | `1–96` | `POWERUP_TYPES`, `POWERUP_CONFIG`, `resolveWallPassStep()` |

---

## 2. Progression, Selection & Placement

| Concept | File | Lines | Exact Identifiers / Values |
|---|---|---|---|
| Progression Config & Area Caps | `src/game/mechanics/levelProgression.js` | `120–230` | `DEFAULT_COLLECTIBLE_QUANTITY_SETTINGS`, `DEFAULT_COLLECTIBLE_PROGRESSION_CONFIG` (`maxTotalCollectibleItems: 64`, `maxWalkableOccupancyRatio: 0.44`, `maxKeycards: 8`, `maxKeycardWalkableRatio: 0.25`) |
| Category Selection & Quantity Allocation | `src/game/mechanics/levelProgression.js` | `780–1260` | `getEffectiveScaleLevel()`, `selectCollectibleCategoriesForLevel()`, `allocateCollectibleQuantitiesForLevel()` |
| Maze Generation Coordinator | `src/game/generation/mazeGenerator.js` | `552–824` | Calls `placeHazardsWithReport` (`552`), `placeKeycardsWithReport` (`566`), `placeCollectiblesWithReport` (`577`), `placeHidingSpotsWithReport` (`683`), `placeEnemiesWithReport` (`710`), `placeFlareAmmoPickupsWithReport` (`762`), merges `flareAmmoItems` into `collectibles.items` (`790`) |
| Keycard Placement | `src/game/generation/keycardPlacement.js` | `1–476` | `STANDARD_KEYCARD_COUNT = 2`, `KEYCARD_TYPE = 'resonance_keycard'`, `placeKeycardsWithReport()` (RNG `${maze.seed}-keycards`) |
| Standard Collectible Placement | `src/game/generation/collectiblePlacement.js` | `1–907` | `buildWaveOrderedItemTypes()`, `placeCollectiblesWithReport()`, always returns `coins: []`, `powerUps: []` |
| Scarce Flare Ammo Placement | `src/game/generation/collectiblePlacement.js` | `908–1466` | `placeFlareAmmoPickupsWithReport()` (RNG `flare-ammo-placement-v1:...`, checks hazard safety footprints, hiding spots, enemies, separation `[4..7, 3, 2]`) |
| Sandbox Collectible Controls | `src/game/sandbox/sandboxConfig.js` | `235–277` | `buildCollectibleItems()` |

---

## 3. World Rendering, Swept Pickup Physics & Lighting

| Concept | File | Lines | Exact Identifiers / Values |
|---|---|---|---|
| Palette & Geometry/Material Pools | `src/game/three/buildCollectibles.js` | `9–128` | `COLLECTIBLE_PALETTE`, `disposeCollectiblePools()` |
| Per-Item Procedural 3D Builders | `src/game/three/buildCollectibles.js` | `183–1288` | `buildHealthCapsuleParts` (`183`), `buildSoulShardParts` (`313`), `buildEnergyCellParts` (`421`), `buildEchoRevealParts` (`533`), `buildTimeFragmentParts` (`615`), `buildWatchersEyeParts` (`718`), `buildEchoPulseParts` (`799`), `buildSpiritLanternParts` (`864`), `buildFlareAmmoParts` (`978`), `buildCollectibleItemMesh` + 3-item fallback (`1161–1288`) |
| Echo Markers, Keycard & Burst Particles | `src/game/three/buildCollectibles.js` | `1293–1614` | `buildEchoMarkerMesh`, `buildKeycardMesh`, `buildCollectionBurst`, `updateCollectionBurst`, `resetCollectionBurst` |
| Swept 3D Pickup Colliders & Overlap Math | `src/game/three/collectiblePickup.js` | `1–437` | `PLAYER_CAPSULE_HEIGHT = 1.80`, `COLLECTIBLE_COLLIDER_SPECS` (`14–48`), `testSweptPlayerCollectibleOverlap()` |
| Scene Collectible Lifecycle & Magnet Pull | `src/game/three/CollectibleManager.js` | `1–959` | `SPECTRAL_COMPASS_ATTRACT_RADIUS_SQ = 36`, `_burstPool` (24), `_echoPulsePool` (6), `syncItems`, `syncKeycards`, `syncEchoPath`, `update()` (36m anim cull + 6.5 m/s shard pull + swept contact callbacks) |
| Engine Debounce & Contact Handling | `src/game/three/MazeSceneEngine.js` | `2235–2392`, `11625–11662` | `_handlePhysicalCollectibleContact`, `_finalizePhysicalPickupRejectionTracking`, `_evaluatePhysicalCollectiblePickups`, `syncCollectibles` |
| Flashlight Battery Drain & Recharge | `src/game/three/MazeSceneEngine.js` | `1154–1156`, `7038–7073`, `11685–11754` | `batteryDrainRate = 4.0`, `batteryRechargeRate = 12.0`, `ACTIVE_FLASHLIGHT_INTENSITY = 11.5`, `setBattery()`, flicker `< 25` |
| Spirit Lantern 3D Lighting & Fog | `src/game/three/MazeSceneEngine.js` | `1175–1179`, `2489–2612` | `_spiritLanternLight` (`0xfde68a`, range `42`, decay `1.3`), `_syncSpiritLanternLighting()` (`0.38s` ramp, `-48%` fog density) |
| Echo Pulse Stun & Wave Trigger | `src/game/three/MazeSceneEngine.js`, `src/game/three/EnemyManager.js` | `MazeSceneEngine:2614–2667`, `EnemyManager:444–488` | `triggerEchoPulse()`, `applyEchoPulse()`, `ECHO_PULSE_RADIUS_TILES = 6`, `ECHO_PULSE_STUN_DURATION_SEC = 2.0` |
| Phantom Veil, Time Fragment & Watcher's Eye AI | `src/game/three/EnemyAgent.js` | `35–40`, `3848–4049`, `5450–5470` | `TIME_FRAGMENT_RADIUS_TILES = 8`, `TIME_FRAGMENT_SPEED_MULTIPLIER = 0.5`, `WATCHERS_EYE_RADIUS_TILES = 10`, `isPhantomVeil` |
| Watcher's Eye Silhouette & Time Slow Tint | `src/game/three/buildEnemy.js` | `1339–1467`, `1469–1580` | `ensureWatchersEyeRevealGroup()`, `setEnemyWatchersEyeReveal()`, `_tmpTemporalFrostTint = 0x67e8f9`, `updateEnemyVisualState()` |
| High-Contrast Outlines & Exit Gate State | `src/game/three/highContrastOutlines.js`, `src/game/three/buildElevators.js` | `highContrastOutlines:12–30, 520–582`, `buildElevators:1793–1920` | `HIGH_CONTRAST_COLORS`, `syncCollectibleHighContrast()`, `syncExitGateOutlineColor()`, `setExtractionElevatorState()` |

---

## 4. State Reducer, Input, HUD, Audio & Persistence

| Concept | File | Lines | Exact Identifiers / Values |
|---|---|---|---|
| Initial State & Level Transitions | `src/game/engine/gameReducer.js` | `530–560`, `720–950` | `buildStateFromMaze()`, `resolveReplenishedFlareState()`, `applyReplayLevelTransition()`, `applyAdvanceLevelTransition()` |
| Item Collection & Rejection Rules | `src/game/engine/gameReducer.js` | `1142–1496` | `collectItemAtPosition()` (`health_full`, `battery_full`, `flare_ammo_full`, `+125` shards, immediate vs inventory items) |
| Echo Path Solver & Keycard Collection | `src/game/engine/gameReducer.js` | `1498–1647` | `resolveEchoRevealPath()`, `collectKeycardAtPosition()`, `resolveExitVictory()` |
| Pickup Effect Application & Notices | `src/game/engine/gameReducer.js` | `1649–1724`, `1923–1952` | `applyCollectedItemEffectsAndFormatMessage()`, `+100` `perCollectibleBonus` |
| Manual Ability Activation | `src/game/engine/gameReducer.js` | `2044–2196` | `activateStoredAbility()` (`echo_reveal`, `phantom_veil`, `time_fragment`, `watchers_eye`, `echo_pulse`) |
| Reducer Action Handlers (`COLLECT_ITEM`, `COLLECT_KEYCARD`, `TICK_ABILITIES`, `DAMAGE_PLAYER`, `FIRE_FLARE`) | `src/game/engine/gameReducer.js` | `2241–2918` | `TICK_ABILITIES` (`2609–2654`), `DAMAGE_PLAYER` Warding Charm absorb (`2762–2781`), `FIRE_FLARE` (`2848–2895`) |
| Keyboard Input & Anti-Repeat | `src/hooks/useContinuousInput.js` | `17–74`, `230–379` | `buildTokenActionMap()`, `createContinuousInputController()` |
| `TICK_ABILITIES` Interval & Haptics Wiring | `src/App.jsx` | `~450–920`, `~2190–2979` | Dispatches `TICK_ABILITIES`, `COLLECT_ITEM`, `COLLECT_KEYCARD`, `FIRE_FLARE`, triggers `haptics` |
| Minimap Fog, Reveals & Canvas Rendering | `src/game/mechanics/minimap.js` | `10–13`, `183–395`, `465–599`, `871–1444` | `applyMinimapRevealEffects()`, `resolveVisibleMinimapEnemies()`, `renderMinimapCanvas()` |
| Wayfinder Hint State & Button | `src/game/mechanics/wayfinder.js`, `src/components/game/Minimap3D.jsx` | `wayfinder:1–391`, `Minimap3D:300–400` | `DEFAULT_MAX_WAYFINDER_HINTS = 3`, `WAYFINDER_HINT_DURATION_MS = 5000`, `computeWayfinderHint()` |
| HUD Bars, Hotbar, Toasts & Subtitles | `src/components/game/MazeViewport3D.jsx`, `src/components/game/AbilitiesContent.jsx` | `MazeViewport3D:2174, 2706+`, `AbilitiesContent:1–209` | `maze-vitals-hud`, `maze-active-effects`, `maze-manual-inventory`, `pickupNotice` (`2400ms`), `gateNotice` (`3200ms`), `AbilitiesContent` |
| Audio Dispatch & Web Audio Synthesis | `src/game/three/HorrorAudioEngine.js`, `src/game/three/audioSynthesis.js` | `HorrorAudioEngine:3567–3866`, `audioSynthesis:2761–3117, 4760–4837` | `handleGameEvent()`, `triggerCollectiblePickupCue()`, `triggerPickupRejectedCue()`, `triggerKeycardPickupCue()`, `triggerGateUnlockCue()` |
| Cloud Save Schema & Restoration | `src/services/cloudSaveService.js`, `src/game/engine/cloudSaveRestoration.js`, `src/game/engine/unsavedProgress.js` | `cloudSaveService:922, 1266–1475, 2068–2193`, `cloudSaveRestoration:1–518` | `validateCloudSaveGameState()`, `reconstructCloudSaveState()`, `createGameplayProgressFingerprint()` |
