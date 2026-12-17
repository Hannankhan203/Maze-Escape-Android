# Shared Dependencies & Cross-System Coupling

This document inventories every shared internal module, coordinate convention, math helper, and external npm dependency imported directly or transitively by the three enemy archetypes.

---

## 1. Core Dependency Hierarchy

```
src/game/three/EnemyManager.js
  ├── EnemyAgent.js
  │     ├── buildEnemy.js
  │     │     ├── three (npm ^0.187.0)
  │     │     ├── worldCoords.js
  │     │     ├── sharedResources.js
  │     │     ├── wraithGeometry.js ──> geometryOptimization.js, three
  │     │     ├── phantomGeometry.js ──> geometryOptimization.js, three
  │     │     └── revenantGeometry.js ──> geometryOptimization.js, three
  │     ├── enemyPlacement.js
  │     │     ├── rng.js
  │     │     ├── gridCollision.js ──> mazeConfig.js, worldCoords.js, propCollision.js
  │     │     ├── worldCoords.js
  │     │     ├── mazeConfig.js
  │     │     ├── pathfinder.js
  │     │     ├── placementCoexistence.js
  │     │     └── placementPreferences.js
  │     ├── flareGunConfig.js
  │     ├── pathfinder.js
  │     ├── gridCollision.js
  │     ├── propCollision.js
  │     └── worldCoords.js
  ├── enemyPlacement.js
  ├── pathfinder.js
  ├── gridCollision.js
  ├── worldCoords.js
  ├── buildEnemy.js
  └── flareGunConfig.js
```

---

## 2. Shared Utility & Simulation Modules

| Module | Copied Path | Key Exports Used by Enemies |
|---|---|---|
| **World Coordinates** | `shared/worldCoords.js` | `gridToWorld(row, col, maze)`, `worldToGrid(x, z, maze)`, `CELL_SIZE`, directional transforms connecting `(row, col)` cells to Three.js `(x, z)` space. |
| **Maze Config** | `shared/mazeConfig.js` | `CELL_TYPES` (`PATH`, `WALL`, `EXIT`, etc.), corridor sizes, wall thicknesses. |
| **Pathfinder** | `shared/pathfinder.js` | `findShortestPath` (cell BFS), `findCollisionAwarePath` (9x9 sub-cell prop-aware A*), `exploreReachableCells`, `computeBoundedBfsDistances`. |
| **Grid Collision** | `shared/gridCollision.js` | `resolveGridCollision`, `moveWithSubsteps`, `hasLineOfSightInMaze`, `isPointClearInMaze`, `isSegmentClearInMaze`, `getNavigationClearanceRadius`, `NAV_CLEARANCE_MARGIN`. |
| **Prop Collision** | `shared/propCollision.js` | `hasUnobstructedPropLineOfSight`, `hasUnobstructedPropVisionLineOfSight`, `VISION_OCCLUSION_MIN_HEIGHT (1.25m)`, `MIN_HAZARD_NAVIGABLE_CLEARANCE (1.6m)`, `buildPropCollisionIndex`, `overlapsAnyOtherPropColliderOBB`. |
| **Deterministic RNG** | `shared/rng.js` | `createRng(seed)` (Mulberry32/string-hashed PRNG used for deterministic enemy placement & patrol routes). |
| **Three Config** | `shared/threeConfig.js` | Three.js quality/shadow/lighting constants referenced by `MazeSceneEngine`. |
| **Shared Resources** | `rendering/sharedResources.js` | `markSharedResource`, `isSharedResource`, `registerSharedPoolClearer` — prevents pooled enemy geometries/materials from being disposed mid-run when individual enemies despawn. |
| **Geometry Optimization** | `rendering/geometryOptimization.js` | BufferGeometry vertex color stamping, triangle normal/merging utilities used during procedural enemy body construction. |

---

## 3. Gameplay & Engine Integration Modules

| Module | Copied Path | Integration Contract |
|---|---|---|
| **Level Progression** | `integration/levelProgression.js` | `ENEMY_PROGRESSION_SCHEDULE`, `resolveEnemyCompositionForLevel`, `resolveEnemyAiConfigForLevel` |
| **Flare Gun Config & Physics** | `integration/flareGunConfig.js`, `integration/flareProjectilePhysics.js` | `ENEMY_FLARE_INCAPACITATION_TABLES`, `ENEMY_FLARE_HIT_HEIGHT`, `resolveEnemyIncapacitationDuration`, `resolveSweptFlareStep` |
| **Hiding Spots** | `integration/hidingConfig.js`, `integration/HidingSpotManager.js`, `integration/HidingSpotAgent.js` | `noiseDamping`, `closeDiscoveryRadius`, `flashlightDetectRange`, hiding-spot visibility/denial flags |
| **Placement Rules** | `integration/placementCoexistence.js`, `integration/placementPreferences.js`, `integration/hazardTypes.js`, `integration/collectiblesConfig.js` | Safety exclusions keeping enemy spawns away from start corridors, hazards, trap pockets, and keycards |
| **Scene & Director** | `integration/MazeSceneEngine.js`, `integration/HorrorDirector.js`, `integration/minimap.js` | Main loop ticking, damage/Warding Charm consumption, Echo Pulse stun, Time Fragment dilation, Watcher's Eye wireframe & minimap tracking |
| **Spatial Audio** | `audio/HorrorAudioEngine.js`, `audio/audioSynthesis.js`, `audio/playerVocalSystem.js`, `audio/sharedAudioContext.js` | Occluded spatial audio busing, priority/concurrency caps (`maxActiveEnemyCues: 6`), and procedural waveform synthesis |

---

## 4. Direct Reference Files Not Copied (Contextual Hooks Only)

These files belong to player mechanics, React HUD, cloud persistence, or sandbox diagnostics and interact cleanly via documented public APIs without owning enemy logic:
- `src/game/mechanics/powerups.js` — Defines `POWERUP_TYPES` (`phantom_veil`, `time_fragment`, `watchers_eye`, `warding_charm`) & durations.
- `src/game/engine/cloudSaveRestoration.js` — Validates and clamps saved `incapacitatedEnemies` payloads using `flareGunConfig.js`.
- `src/game/sandbox/sandboxDiagnostics.js` — Validates live `EnemyManager` count & clearance in sandbox diagnostics.
- `src/components/game/MazeViewport3D.jsx` & `Minimap3D.jsx` — Displays active effect timers, incapacitation badges, wake notices, and Watcher's Eye minimap blips.

---

## 5. External npm Packages (`package.json`)

| Package | Version (`package.json`) | Usage by Enemy Reference |
|---|---|---|
| `three` | `^0.187.0` | Procedural `BufferGeometry`, `MeshStandardMaterial`, `Points`, `PointsMaterial` + `onBeforeCompile` GLSL injection, `PointLight`, `Group`, `WireframeGeometry`. |
| `react` / `react-dom` | `^19.3.1` | HUD/Minimap UI hooks only (`MazeViewport3D.jsx`, `Minimap3D.jsx`). |
| `firebase` | `^13.4.0` | Cloud save persistence of `incapacitatedEnemies` snapshots. |
