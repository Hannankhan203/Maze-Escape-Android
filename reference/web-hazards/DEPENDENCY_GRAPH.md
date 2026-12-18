# Web Hazards System — Complete Dependency Graph

This document maps every static ES import, runtime coupling, and downstream consumer of the Web Hazards system, distinguishing **hazard-owned modules** (to be ported cleanly) from **shared gameplay/world/rendering modules** (which must be reused by other Android systems rather than duplicated or mutated).

---

## 1. High-Level Dependency Architecture Diagram

```mermaid
flowchart TD
    %% Entry & Runtime Hosts
    subgraph HOSTS["Runtime, Generation, Audio & UI Integration Hosts (11 files)"]
        MG[mazeGenerator.js]
        MSE[MazeSceneEngine.js]
        BMM[buildMazeMeshes.js]
        HCO[highContrastOutlines.js]
        HAE[HorrorAudioEngine.js]
        AS[audioSynthesis.js]
        ST[sandboxTopology.js]
        SD[sandboxDiagnostics.js]
        CCS[centerCrosshairState.js]
        MM[minimap.js]
        SC[scoring.js]
    end

    %% Core Hazard Modules
    subgraph CORE["Core Hazard Modules (16 files — Depth 0)"]
        HT[hazardTypes.js]
        HP[hazardPlacement.js]
        HPR[hazardProximity.js]
        BH[buildHazards.js]
        HA[HazardAgent.js]
        HM[HazardManager.js]
        CTRLS["10 Interaction Controllers:\nCeilingRubble, RottenFurniture,\nFallingPipes, SteamRepair,\nElectricalWiring, FloorGrate,\nWallCollapse, FallingWaterTank,\nFallingSuspendedMachinery,\nFallingVentilationDuct"]
    end

    %% Shared Direct Dependencies
    subgraph SHARED1["Direct Shared Dependencies (20 files — Depth 1)"]
        GEN_SH[mazeConfig, pathfinder,\nplacementCoexistence,\nplacementPreferences, rng]
        PROG[levelProgression.js]
        WORLD[worldCoords, gridCollision,\npropCollision]
        RENDER[sharedResources, geometryOptimization,\nmazeSurfaceTextures, spatialChunking,\nbuildMazeCeiling, buildElevators,\nbuildCeilingVents, buildEnvironmentalProps,\nbuildStructuralDeterioration]
        CHAR[CameraRig, PlayerAnimator]
    end

    %% Transitive Dependencies
    subgraph SHARED2["Transitive Shared Dependencies (12 files — Depth 2)"]
        TRANS[sandboxConfig, threeConfig,\nenemyPlacement, hidingSpotPlacement,\nenvironmentalPropPlacement,\ncollectiblesConfig, flareGunConfig,\nhidingConfig, buildCeilingElectrical,\nbuildCeilingLights, buildElevatorShafts,\nshaftDepthShader]
    end

    %% Core internal edges
    HP --> HT
    BH --> HT
    HA --> HT & HPR & BH
    HM --> HA & HPR
    CTRLS --> HT & HA

    %% Host -> Core edges
    MG --> HP & HT & PROG
    BMM --> BH & HT
    HCO --> HT
    HAE --> AS & HT
    AS --> HT
    MSE --> HM & CTRLS & BH & HAE
    ST --> HT & HP & GEN_SH
    SD --> HT
    MM --> HT
    CCS -. "rubble/furniture/pipes snapshot" .- MSE
    SC -. "maze.hazards.length par time" .- MG

    %% Core -> Shared edges
    HP --> GEN_SH & PROG & WORLD
    HPR --> WORLD
    HA --> WORLD & RENDER
    HM --> WORLD
    BH --> RENDER & WORLD
    CTRLS --> WORLD & CHAR & RENDER

    %% Shared -> Transitive edges
    GEN_SH --> TRANS
    PROG --> TRANS
    RENDER --> TRANS
    CHAR --> TRANS
```

---

## 2. Core Hazard Modules — Internal Import/Export Map (16 Files)

| Module | Key Exports | Direct Internal/Shared Imports |
|---|---|---|
| `src/game/generation/hazardTypes.js` | `HAZARD_TYPES`, `ALL_HAZARD_TYPES`, `HAZARD_STATES`, `isValidHazardType` | *(leaf module — zero imports)* |
| `src/game/generation/hazardPlacement.js` | `placeHazards`, `placeHazardsWithReport`, `buildHazardRecordFromCell`, `CEILING_COLLAPSE_CONSTANTS`, `ROTTEN_FURNITURE_CONSTANTS`, `FALLING_PIPES_CONSTANTS`, `STEAM_PIPE_CONSTANTS`, `ELECTRICAL_WIRING_CONSTANTS`, `FLOOR_GRATE_CONSTANTS`, `WALL_COLLAPSE_CONSTANTS`, `WATER_TANK_CONSTANTS`, `SUSPENDED_MACHINERY_CONSTANTS`, `VENTILATION_DUCT_CONSTANTS` | `hazardTypes`, `mazeConfig`, `pathfinder`, `placementCoexistence`, `placementPreferences`, `levelProgression`, `worldCoords`, `rng`, `propCollision` |
| `src/game/three/hazardProximity.js` | `HAZARD_PROXIMITY_CONFIG`, `evaluateHazardProximity`, `distancePointToDangerShape`, `resolvePlayerCapsuleToDangerShape`, `hasClearProximityLineOfSight` | `worldCoords`, `gridCollision`, `propCollision`, `mazeConfig` |
| `src/game/three/buildHazards.js` | `buildHazardMesh`, `updateHazardVisualState`, `disposeHazardMesh`, `resolveFloorGrateCutouts`, `buildCeilingCollapseDecoys`, `buildFallingPipesDecoys`, `buildSteamPipeDecoys`, `buildElectricalWiringDecoys`, `buildFloorGrateDecoys`, `buildWallCollapseDecoys`, `buildWaterTankDecoys`, `stepWaterTankDecoys`, `buildSuspendedMachineryDecoys`, `buildVentilationDuctDecoys`, `DECOY_LAYER_KEYS`, `WATER_TANK_DECOY_LIMITS` | `three`, `hazardTypes`, `hazardPlacement`, `mazeConfig`, `worldCoords`, `rng`, `sharedResources`, `geometryOptimization`, `mazeSurfaceTextures`, `spatialChunking`, `buildMazeCeiling`, `buildElevators`, `buildCeilingVents`, `buildEnvironmentalProps`, `buildStructuralDeterioration` |
| `src/game/three/HazardAgent.js` | `HazardAgent`, `HAZARD_CONFIGS`, `DEFAULT_HAZARD_INTERACT_RANGE` | `three`, `hazardTypes`, `hazardPlacement`, `hazardProximity`, `buildHazards`, `worldCoords`, `gridCollision`, `propCollision`, `mazeConfig` |
| `src/game/three/HazardManager.js` | `HazardManager` | `three`, `HazardAgent`, `hazardProximity`, `propCollision`, `worldCoords` |
| `src/game/three/CeilingRubbleController.js` | `CeilingRubbleController`, `CEILING_RUBBLE_CONSTANTS` | `three`, `hazardTypes`, `worldCoords`, `gridCollision`, `propCollision`, `CameraRig`, `PlayerAnimator` |
| `src/game/three/RottenFurnitureController.js` | `RottenFurnitureController`, `ROTTEN_FURNITURE_CTRL_CONSTANTS` | `three`, `hazardTypes`, `worldCoords`, `gridCollision`, `propCollision`, `CameraRig`, `PlayerAnimator` |
| `src/game/three/FallingPipesController.js` | `FallingPipesController`, `FALLING_PIPES_CTRL_CONSTANTS` | `three`, `hazardTypes`, `worldCoords`, `gridCollision`, `propCollision`, `CameraRig`, `PlayerAnimator` |
| `src/game/three/SteamRepairController.js` | `SteamRepairController` | `three`, `hazardTypes`, `hazardPlacement`, `worldCoords`, `gridCollision`, `propCollision` |
| `src/game/three/ElectricalWiringController.js` | `ElectricalWiringController` | `three`, `hazardTypes`, `hazardPlacement`, `worldCoords`, `gridCollision`, `propCollision` |
| `src/game/three/FloorGrateController.js` | `FloorGrateController` | `three`, `hazardTypes`, `hazardPlacement`, `worldCoords`, `gridCollision`, `propCollision` |
| `src/game/three/WallCollapseController.js` | `WallCollapseController` | `three`, `hazardTypes`, `hazardPlacement`, `worldCoords`, `gridCollision`, `propCollision` |
| `src/game/three/FallingWaterTankController.js` | `FallingWaterTankController` | `three`, `hazardTypes`, `hazardPlacement`, `worldCoords`, `gridCollision`, `propCollision` |
| `src/game/three/FallingSuspendedMachineryController.js` | `FallingSuspendedMachineryController` | `three`, `hazardTypes`, `hazardPlacement`, `worldCoords`, `gridCollision`, `propCollision` |
| `src/game/three/FallingVentilationDuctController.js` | `FallingVentilationDuctController` | `three`, `hazardTypes`, `hazardPlacement`, `worldCoords`, `gridCollision`, `propCollision` |

---

## 3. Shared Dependencies Classification (32 Files — Must Be Reused, Not Duplicated on Android)

These files belong to broader THE ABYSS gameplay subsystems. On Android, they should live in shared engine/world/generation directories and remain untouched or shared cleanly across Enemies, Hiding Spots, Collectibles, Environment, and Hazards:

### A. Pure Logic / World / Generation Utilities (Zero Browser Globals, 100% Portable)
- `src/utils/rng.js` — Deterministic seeded PRNG (`createSeededRng`, `hashSeed`, `createDerivedRng`).
- `src/game/generation/mazeConfig.js` — Grid cell size (`CELL_SIZE = 4`), wall height (`WALL_HEIGHT = 3.2`), cell type constants.
- `src/game/world/worldCoords.js` — Grid-to-world and world-to-grid conversions.
- `src/game/world/gridCollision.js` — Wall sliding collision, cell openness, LOS ray marching against maze walls.
- `src/game/world/propCollision.js` — Cell-bucketed 2D OBB/Circle dynamic collision registry (`buildPropCollisionIndex`, `registerDynamicCollider`, `updateDynamicCollider`, `unregisterDynamicCollider`, `resolveSafePushOut`, `hasNavigablePassageClearance`).
- `src/game/generation/pathfinder.js` — BFS shortest paths, graph bridge/articulation detection, connectivity checks.
- `src/game/generation/placementCoexistence.js` — Cross-system fairness policy (`HAZARD_FAIRNESS_POLICY`, `CORRIDOR_SEALING_HAZARD_TYPES`), mutual exclusion with hiding spots, enemies, collectibles, and environmental props.
- `src/game/generation/placementPreferences.js` — Shared 9-mode spatial placement preference classifier (`random`, `corridors`, `dead_ends`, `intersections`, `near_start`, `near_exit`, `perimeter`, `center`, `corners`).
- `src/game/mechanics/levelProgression.js` — Adventure Mode progression tables (`resolveHazardProgressionConfig`, `getHazardBudgetForLevel`, `selectHazardsForLevel`).
- `src/game/generation/enemyPlacement.js`, `hidingSpotPlacement.js`, `environmentalPropPlacement.js` — Transitive placement definitions referenced by `placementCoexistence.js` and `levelProgression.js`.
- `src/game/mechanics/collectiblesConfig.js`, `flareGunConfig.js`, `hidingConfig.js` — Transitive mechanics configs imported by `levelProgression.js` / `PlayerAnimator.js`.

### B. Shared Three.js Rendering & Character Systems (Must Be Shared with Android 3D Engine)
- `src/game/three/sharedResources.js` — Shared geometry/material pool tagging (`markSharedResource`, `isSharedResource`) so `disposeHazardMesh` never destroys pooled assets.
- `src/game/three/geometryOptimization.js` — Geometry merging and instancing helpers.
- `src/game/three/spatialChunking.js` — Chunk grouping for static/decoy meshes.
- `src/game/three/mazeSurfaceTextures.js` — Procedural `THREE.DataTexture` PBR maps + concrete `onBeforeCompile` shader hooks.
- `src/game/three/buildMazeCeiling.js`, `buildElevators.js`, `buildCeilingVents.js`, `buildEnvironmentalProps.js`, `buildStructuralDeterioration.js`, `buildCeilingElectrical.js`, `buildCeilingLights.js`, `buildElevatorShafts.js`, `shaftDepthShader.js` — Structural constants (ceiling soffit heights, shaft clearances, shared materials/decals) consumed by `buildHazards.js` so hazards mount flush onto walls, ceilings, floors, and soffits.
- `src/game/three/CameraRig.js` — Camera look/FOV/eye-offset hooks read by rubble, furniture, pipes, and crouch-based controllers.
- `src/game/three/PlayerAnimator.js` — Full-body procedural pose blending for all 10 hazard interaction animations (rubble carry, furniture push/drag, pipe carry, steam tape wrap, breaker throw, floor-grate bolting, wall-rubble clearing, water-tank shove, suspended-machinery heave, ventilation-duct sweep).

### C. Shared Configs with Guarded Browser Fallbacks (2 Files)
- `src/game/sandbox/sandboxConfig.js` — Uses `typeof window !== 'undefined' && window.localStorage` for persisting sandbox presets (requires `AsyncStorage` adapter on React Native).
- `src/game/three/threeConfig.js` — Uses `typeof window !== 'undefined'` for DPR/viewport tier detection (requires `PixelRatio` / `Dimensions` on React Native).

---

## 4. Downstream Runtime & UI Consumers (11 Extracted Hosts + Unextracted UI/State)

| Consumer | How It Uses Hazards | Extraction Status |
|---|---|---|
| `src/game/generation/mazeGenerator.js` | Calls `placeHazardsWithReport(...)` during level generation; attaches `maze.hazards`, `maze.hazardPlacementReport`, and `maze.hazardProgression`. | Copied (Integration Host) |
| `src/game/three/buildMazeMeshes.js` | Calls `resolveFloorGrateCutouts(...)` to punch recessed floor pits for active & decoy grates; builds all 9 visual decoy layers (`build*Decoys`). | Copied (Integration Host) |
| `src/game/three/MazeSceneEngine.js` | Instantiates `HazardManager` and all 10 controllers; calls `setMaze`, `_syncHazardColliders`, `update`, `applyDamage`, `applyHazardSlowdown`, `emitSound`, `handlePrimaryAction`, `handleSecondaryAction`, `stepWaterTankDecoys`, and `dispose`. | Copied (Integration Host) |
| `src/game/three/HorrorAudioEngine.js` | Watches `hazard.state` transitions (`warning`/`active`) for positional cues & subtitles; handles `onHazardInteraction` and staged `onDuctClearingStage`/`stopDuctClearingCues`. | Copied (Integration Host) |
| `src/game/three/audioSynthesis.js` | Implements `triggerHazardCue`, `triggerHazardInteractionCue`, and `triggerDuctClearingStageCue` using Web Audio API nodes. | Copied (Integration Host) |
| `src/game/three/highContrastOutlines.js` | Renders color-coded wireframe outlines for hazards (structural = red, floor/electrical = amber). | Copied (Integration Host) |
| `src/game/sandbox/sandboxTopology.js` | Pre-validates custom sandbox hazard layouts for connectivity and passage clearance. | Copied (Integration Host) |
| `src/game/sandbox/sandboxDiagnostics.js` | Audits live spawned hazards vs requested sandbox quotas and manual placements. | Copied (Integration Host) |
| `src/components/game/centerCrosshairState.js` | Computes crosshair mode, hint text, and Flare Gun suppression for rubble/furniture/pipes targeting & carrying. | Copied (Integration Host) |
| `src/game/mechanics/minimap.js` | Draws fog-of-war discovered hazards as inverted orange warning triangles (slate-gray when disabled). | Copied (Integration Host) |
| `src/game/mechanics/scoring.js` | Adds `450ms` per hazard (capped at `18,000ms`) to level par time. | Copied (Integration Host) |
| `src/game/engine/gameReducer.js` | Applies `DAMAGE_PLAYER` from hazard hits (`damageTaken`, `health`, game over). | Referenced only (lines 2757–2809) |
| `src/game/three/EnemyAgent.js` & `EnemyManager.js` | Indirect coupling only: enemies avoid hazard dynamic colliders in `maze.propColliders` and investigate `emitSound` events fired when hazards activate or are cleared. Enemies take **no direct damage** from hazards. | Referenced only |
| `src/services/cloudSaveService.js` & `cloudSaveRestoration.js` | Explicitly excludes hazard runtime state (`hazardRuntimeCooldowns` stripped); hazards are deterministically regenerated from seed/level on load. | Referenced only |
| `src/components/game/MazeViewport3D.jsx`, `HowToPlayContent.jsx`, `DeveloperSandboxView.jsx`, `ManualGridEditorModal.jsx`, `SandboxDiagnosticsModal.jsx` | Web React DOM components wiring canvas pointer events, HUD prompts, manual grid editor, and sandbox settings. | Referenced only (to be rebuilt natively in RN/JSX) |
