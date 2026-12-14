# THE ABYSS — Collectibles File Manifest

Every web source file in `Hannankhan203/Maze-Escape` involved in defining, generating, rendering, detecting, consuming, persisting, or presenting collectibles, keycards, flare ammo, wayfinder hints, and battery resources.

---

## 1. Core Mechanics & Configuration

| File Path | Role in Collectibles System | Key Symbols | Copied to `source/` |
|---|---|---|---|
| `src/game/mechanics/collectiblesConfig.js` | Single source of truth for all 12 item IDs, `KEYCARD_COLLECTIBLE_TYPE`, categories, durations, shortcuts, initial `inventory` & `activeEffects` shapes | `COLLECTIBLE_TYPES`, `KEYCARD_COLLECTIBLE_TYPE`, `PERMANENT_COLLECTIBLE_CATEGORIES`, `OPTIONAL_COLLECTIBLE_CATEGORIES`, `MANUAL_COLLECTIBLE_TYPES`, `INVENTORY_COLLECTIBLE_TYPES`, `COLLECTIBLE_CONFIG`, `createInitialInventory`, `createInitialActiveEffects` | Yes |
| `src/game/mechanics/flareGunConfig.js` | Flare Ammo starting/max capacity (`3`), pickup reward (`+2`), level spawn probability table, fire/reload cooldowns & incapacitation durations | `STARTING_FLARE_AMMO`, `MAX_FLARE_AMMO`, `FLARE_AMMO_PICKUP_REWARD`, `FLARE_AMMO_MAX_PICKUPS_PER_LEVEL`, `DEFAULT_FLARE_AMMO_SPAWN_SCHEDULE`, `resolveFlareAmmoSpawnPlan` | Yes |
| `src/game/mechanics/levelProgression.js` | Deterministic 4-of-8 optional collectible category selector, area-capped quantity scaling, 64-item / 44% occupancy cap | `DEFAULT_COLLECTIBLE_PROGRESSION_CONFIG`, `DEFAULT_COLLECTIBLE_QUANTITY_SETTINGS`, `selectCollectibleCategoriesForLevel`, `allocateCollectibleQuantitiesForLevel`, `getEffectiveScaleLevel` | Yes |
| `src/game/mechanics/scoring.js` | Score bonus weights (`125` shard, `100` collectible, `300` keycard) and run score calculation | `STANDARD_SCORE_WEIGHTS`, `getShardBonusValue`, `getCollectibleBonusValue`, `getKeycardBonusValue`, `calculateRunScore` | Yes |
| `src/game/mechanics/minimap.js` | Fog-of-war discovery, Spirit Lantern (`8`-tile) / Echo Reveal / Spectral Compass (`6`-tile) / Watcher's Eye (`10`-tile) reveals, 2D Canvas collectible & keycard glyphs, Wayfinder arrow & auras | `applyMinimapRevealEffects`, `revealPathsInRadius`, `revealEchoPath`, `revealNearbyObjectivesInRadius`, `resolveVisibleMinimapEnemies`, `renderMinimapCanvas` | Yes |
| `src/game/mechanics/wayfinder.js` | Non-world per-level objective hint charges (`3` per run), prioritizes nearest reachable uncollected keycard over exit | `DEFAULT_MAX_WAYFINDER_HINTS`, `WAYFINDER_HINT_DURATION_MS`, `resolveWayfinderObjectiveTarget`, `computeWayfinderHint` | Yes |
| `src/game/mechanics/powerups.js` | Dormant legacy power-up definitions (`wall_pass`, `coin_magnet`, `echo_reveal`) — no longer spawned in standard runs | `POWERUP_TYPES`, `POWERUP_CONFIG`, `resolveWallPassStep` | Yes |

---

## 2. Procedural Maze Generation & Placement

| File Path | Role in Collectibles System | Key Symbols | Copied to `source/` |
|---|---|---|---|
| `src/game/generation/mazeGenerator.js` | Coordinates maze generation pipeline: Hazards → Keycards → Standard Collectibles → Hiding Spots → Enemies → Flare Ammo | `generateMaze` | Yes |
| `src/game/generation/keycardPlacement.js` | Places `STANDARD_KEYCARD_COUNT = 2` Resonance Keycards (`Node A`, `Node B`) stratified across start-to-exit distance bands | `STANDARD_KEYCARD_COUNT`, `KEYCARD_TYPE`, `placeKeycardsWithReport` | Yes |
| `src/game/generation/collectiblePlacement.js` | Wave-interleaved placement of permanent/optional collectibles + isolated late-stage scarce `flare_ammo` placement | `placeCollectiblesWithReport`, `placeFlareAmmoPickupsWithReport`, `buildWaveOrderedItemTypes` | Yes |
| `src/game/generation/placementPreferences.js` | Sandbox & preference evaluation (near start, near exit, dead ends, choke corridors, spread) | `scorePlacementCell`, `buildSandboxGenerationValidationReport` | Yes |
| `src/game/generation/placementCoexistence.js` | Audits and resolves spatial coexistence between hazards, hiding spots, and pickups | `auditHazardHidingCoexistence` | Yes |
| `src/game/generation/pathfinder.js` | BFS shortest-path solver used by Echo Reveal (`resolveEchoRevealPath`), Wayfinder (`computeWayfinderHint`), and keycard/placement validation | `findShortestPath`, `exploreReachableCells` | No (standard BFS) |

---

## 3. State Engine, Reducer & Cloud Persistence

| File Path | Role in Collectibles System | Key Symbols | Copied to `source/` |
|---|---|---|---|
| `src/game/engine/gameReducer.js` | Authoritative state machine for `COLLECT_ITEM`, `COLLECT_KEYCARD`, `ACTIVATE_*`, `TICK_ABILITIES`, `DAMAGE_PLAYER` (Warding Charm absorb), `FIRE_FLARE`, `SYNC_FLARE_AMMO`, `ADVANCE_LEVEL` (flare replenish), `REPLAY_LEVEL` | `collectItemAtPosition`, `collectKeycardAtPosition`, `activateStoredAbility`, `resolveEchoRevealPath`, `gameReducer` | Yes |
| `src/game/engine/cloudSaveRestoration.js` | Deterministically regenerates maze from saved seed/level, filters `remainingItemIds` & `remainingKeycardIds`, restores `inventory`, `activeEffects`, `flareAmmo`, and recomputes `echoPath` | `reconstructCloudSaveState` | Yes |
| `src/game/engine/unsavedProgress.js` | Fingerprints `remainingItemIds`, `remainingKeycardIds`, `inventory`, `wardingCharmsCount`, `flareAmmo`, `chamberLoaded`, `battery` for unsaved-progress prompt | `createGameplayProgressFingerprint`, `hasUnsavedSessionProgress` | Yes |
| `src/services/cloudSaveService.js` | Firestore save document serialization, bounds validation (`0..9999` inventory, `0..3600000` activeEffects, `MAX_REMAINING_IDS`), flare ammo schema checks | `buildCloudSaveDocument`, `validateCloudSaveGameState` | Yes |
| `src/utils/persistence.js` | Local storage persistence wrapper and offline/run state helpers | local persistence helpers | No |

---

## 4. Three.js 3D Scene, Models, Pickup Physics & Audio

| File Path | Role in Collectibles System | Key Symbols | Copied to `source/` |
|---|---|---|---|
| `src/game/three/buildCollectibles.js` | Procedural 3D geometries, materials, colors (`COLLECTIBLE_PALETTE`), bob/spin configs, Echo markers, keycard mesh, particle burst pools | `COLLECTIBLE_PALETTE`, `buildCollectibleItemMesh`, `buildEchoMarkerMesh`, `buildKeycardMesh`, `buildCollectionBurst`, `resetCollectionBurst` | Yes |
| `src/game/three/collectiblePickup.js` | Exact per-item collider specs and swept analytical 3D capsule-vs-cylinder/capsule continuous collision detection | `PLAYER_CAPSULE_HEIGHT`, `COLLECTIBLE_COLLIDER_SPECS`, `testSweptPlayerCollectibleOverlap` | Yes |
| `src/game/three/CollectibleManager.js` | Manages scene instances (`items`, `keycards`, `echoMarkers`), object pools (`burst`, `echoPulse`), 36m animation culling, 6m Spectral Compass shard attraction, swept pickup queries | `CollectibleManager`, `SPECTRAL_COMPASS_ATTRACT_RADIUS_SQ` | Yes |
| `src/game/three/MazeSceneEngine.js` | Owns `CollectibleManager`, swept contact debounce (`_collectedAttractedIds` / `_activeRejectedContactIds`), Spirit Lantern lighting & fog ramp, Echo Pulse trigger, flashlight battery drain/recharge | `_handlePhysicalCollectibleContact`, `_evaluatePhysicalCollectiblePickups`, `_syncSpiritLanternLighting`, `triggerEchoPulse` | No (12k lines; referenced in docs) |
| `src/game/three/EnemyAgent.js` | Applies Phantom Veil total vision concealment, Time Fragment `0.5x` speed slow (`8` tiles), Watcher's Eye `10`-tile reveal, Echo Pulse `2s` stun (`6` tiles) | `TIME_FRAGMENT_RADIUS_TILES`, `TIME_FRAGMENT_SPEED_MULTIPLIER`, `WATCHERS_EYE_RADIUS_TILES`, `ECHO_PULSE_RADIUS_TILES`, `ECHO_PULSE_STUN_DURATION_SEC` | No |
| `src/game/three/EnemyManager.js` | Dispatches `applyEchoPulse` stun across enemies with `eventId` deduplication | `applyEchoPulse` | No |
| `src/game/three/buildEnemy.js` | Renders Watcher's Eye through-wall hull + wireframe + beacon ring and Time Fragment cyan frost tint on enemy rigs | `setEnemyWatchersEyeReveal`, `updateEnemyVisualState` | No |
| `src/game/three/buildElevators.js` | Exit gate / extraction elevator lock bar, color palette transition on keycard unlock (`setExtractionElevatorState`) | `setExtractionElevatorState`, `updateExtractionElevator` | No |
| `src/game/three/highContrastOutlines.js` | High-contrast accessibility wireframe boxes/rings for items, keycards, Echo markers, and exit gate lock state | `HIGH_CONTRAST_COLORS`, `syncCollectibleHighContrast`, `syncExitGateOutlineColor` | Yes |
| `src/game/three/HorrorAudioEngine.js` | Deduplicates `lastEvent.id` (`handleGameEvent`), emits accessibility subtitles, triggers procedural collectible/ability/rejection/keycard/unlock cues | `onCollectiblePickup`, `onCollectibleRejected`, `onAbilityActivate`, `onWardingCharmAbsorbed`, `onKeycardPickup`, `onGateUnlocked`, `handleGameEvent` | No |
| `src/game/three/audioSynthesis.js` | Web Audio API procedural synthesis definitions (frequencies, waveforms, filters, envelopes) for all 12 items + rejections + keycards + gate unlock | `triggerCollectiblePickupCue`, `triggerPickupRejectedCue`, `triggerAbilityActivateCue`, `triggerKeycardPickupCue`, `triggerGateUnlockCue`, `triggerLockedExitCue` | No |

---

## 5. UI, HUD, Input, Sandbox & Application Shell

| File Path | Role in Collectibles System | Key Symbols | Copied to `source/` |
|---|---|---|---|
| `src/App.jsx` | Top-level game coordinator: `TICK_ABILITIES` interval loop, routes engine pickups/flare shots/damage to reducer, dispatches haptics, handles cloud save sync | `TICK_ABILITIES`, event handlers | No |
| `src/hooks/useContinuousInput.js` | Keyboard bindings for manual abilities (`Q`, `T`, `F`, `E`), Wayfinder (`G`), Flashlight, Flare Reload (`R`), preventing repeat triggers | `createContinuousInputController`, `useContinuousInput` | Yes |
| `src/components/game/MazeViewport3D.jsx` | Renders HUD vitals (Ammo, Keys), `maze-active-effects` pills, `maze-manual-inventory` clickable cards, pickup/gate/flare toasts, equipment badge, minimap host | `manualCollectibleSlots`, HUD JSX | No |
| `src/components/game/Minimap3D.jsx` | Owns Wayfinder hint state (`3` charges per `runKey`), drives `applyMinimapRevealEffects` & `renderMinimapCanvas`, renders Wayfinder button | `Minimap3D`, `WAYFINDER_HINT_DURATION_MS` | No |
| `src/components/game/AbilitiesContent.jsx` | Pause menu & Start modal "Abilities" tab displaying Keycards, Soul Shards, and all item counts/timers/shortcuts/descriptions | `AbilitiesContent` | Yes |
| `src/components/game/VictoryModal.jsx` & `victoryModalState.js` | Displays end-of-level score breakdown (`Keys`, `Soul Shards`, `+125` shard & `+100` collectible bonuses) | `VictoryModal` | No |
| `src/components/game/AudioSubtitlesOverlay.jsx` & `subtitleQueue.js` | Renders bottom-center accessibility captions for item/ability/keycard audio cues (max 6 entries, 4.5s) | `AudioSubtitlesOverlay` | No |
| `src/components/settings/settingsConfig.js` & `threeConfig.js` | Rebindable `keyBindings` (`phantomVeil`, `timeFragment`, `watchersEye`, `echoPulse`, `wayfinder`, `reloadFlare`), `highContrast`, `reducedMotion`, `subtitles`, `hapticsEnabled`, volume sliders | `DEFAULT_KEY_BINDINGS`, settings schema | No |
| `src/game/sandbox/sandboxConfig.js` | Exposes all collectible categories + `flare_ammo` + `resonance_keycard` as toggleable/quantifiable items in Developer Sandbox | `buildCollectibleItems`, `SANDBOX_CATEGORY_IDS.COLLECTIBLES` | No |
| `src/utils/haptics.js` | Web `navigator.vibrate` haptic presets for `collectible`, `keycard`, `ability`, `damage` | `triggerHapticFeedback` | No |
