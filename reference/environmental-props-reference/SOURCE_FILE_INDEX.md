# THE ABYSS — Environmental Props Source File Index

> **Package Location:** `docs/environmental-props-reference/source/`  
> **Total Copied Files:** **36** verbatim JavaScript modules (**94,613 lines**, **3,121.9 KB**)  
> **Integrity Policy:** Every file under `docs/environmental-props-reference/source/` is a byte-for-byte verbatim copy of the authoritative web source file. Zero lines were rewritten, stripped, or adapted.

---

## 1. Complete File Mapping Table

### Group A — Core 12 Environmental Props (Placement, Geometry, Materials & Animation)

| Original Web Path | Copied Reference Path | Lines | Bytes | Purpose & Key Exports |
|---|---|---:|---:|---|
| `src/game/generation/environmentalPropPlacement.js` | `docs/environmental-props-reference/source/src/game/generation/environmentalPropPlacement.js` | 12,183 | 388,386 | Authoritative placement rules, footprints (`PROP_PLACEMENT_SPECS`), collision specs (`PROP_COLLIDER_SPECS`), weighted pools, variant/pose generators, corridor clearance validation, `placeEnvironmentalProps`, `placeEnvironmentalPropsWithReport`, `validateEnvironmentalPropManualPlacement` for props #1–#12. |
| `src/game/three/buildEnvironmentalProps.js` | `docs/environmental-props-reference/source/src/game/three/buildEnvironmentalProps.js` | 13,746 | 499,382 | Procedural geometry builders, vertex-colored finish palettes, `PROP_MATERIAL_PALETTE`, procedural PBR `DataTexture` generators (`buildProceduralPropTextures`), `NON_SHADOW_CASTING_PROP_PARTS`, instanced/chunked builder `buildEnvironmentalProps`, `createEnvironmentalPropMesh`, `syncEnvironmentalPropsQuality`, `disposeEnvironmentalPropPools` for props #1–#12. |
| `src/game/three/EnvironmentalFurnitureController.js` | `docs/environmental-props-reference/source/src/game/three/EnvironmentalFurnitureController.js` | 2,928 | 104,441 | Proximity-triggered ambient horror animation controller for 7 core prop types (`desk_broken`, `chair_broken`, `chair_overturned`, `filing_cabinet`, `storage_locker`, `storage_shelf`, `industrial_barrel`), dynamic OBB collider transitions on tip/settle, dust particle system, audio cue triggers (`playFurnitureCue`), `reset`, `dispose`. |

### Group B — Interactive Elevators & Keycard Exit Lock (Props #13, #14, #15)

| Original Web Path | Copied Reference Path | Lines | Bytes | Purpose & Key Exports |
|---|---|---:|---:|---|
| `src/game/three/buildElevators.js` | `docs/environmental-props-reference/source/src/game/three/buildElevators.js` | 2,764 | 83,196 | Geometry, procedural textures (`getElevatorTextureSet`), and state controllers for `broken_start_elevator` (#13), `extraction_elevator` (#14), and `keycard_exit_lock` (#15): `createBrokenStartElevator`, `createExtractionElevator`, `resolveElevatorLayout`, `setExtractionElevatorState`, `updateExtractionElevator`, collider descriptor getters. |
| `src/game/three/ElevatorExitSequence.js` | `docs/environmental-props-reference/source/src/game/three/ElevatorExitSequence.js` | 883 | 29,944 | Level-start descent, impact shake, 28-point landing dust burst, lamp flicker, and player recovery sequence controller for `broken_start_elevator` (#13). |
| `src/game/three/ElevatorExtractionSequence.js` | `docs/environmental-props-reference/source/src/game/three/ElevatorExtractionSequence.js` | 993 | 31,380 | Level-exit bi-parting door closure, electromagnetic lock pause, upward hoist ascent, and camera/audio choreography for `extraction_elevator` (#14) and `keycard_exit_lock` (#15). |
| `src/game/engine/spawnSequenceStages.js` | `docs/environmental-props-reference/source/src/game/engine/spawnSequenceStages.js` | 12 | 322 | Stage enum constants (`SPAWN_SEQUENCE_STAGES`) imported by `ElevatorExitSequence.js`. |

### Group C — Safe Hazard Decoy Fixtures (Prop #16 — 9 Camouflage Layers)

| Original Web Path | Copied Reference Path | Lines | Bytes | Purpose & Key Exports |
|---|---|---:|---:|---|
| `src/game/generation/hazardPlacement.js` | `docs/environmental-props-reference/source/src/game/generation/hazardPlacement.js` | 5,191 | 176,335 | Authoritative placement logic and constants for all 9 safe decoy fixture layers (`placeFloorGrateDecoys`, `placeWallCollapseDecoys`, `placeWaterTankDecoys`, `placeSuspendedMachineryDecoys`, `placeVentilationDuctDecoys`, `placeCeilingCollapseDecoys`, `placeElectricalWiringDecoys`, `placeSteamPipeDecoys`, `placeFallingPipesDecoys`, `placeSandboxHazardDecoysWithReport`) and `resolveFloorGrateCutouts`. *(Also contains active hazard placement for coexistence/exclusions.)* |
| `src/game/generation/hazardTypes.js` | `docs/environmental-props-reference/source/src/game/generation/hazardTypes.js` | 72 | 2,010 | Canonical `HAZARD_TYPES` constants imported by `hazardPlacement.js` and `buildHazards.js`. |
| `src/game/three/buildHazards.js` | `docs/environmental-props-reference/source/src/game/three/buildHazards.js` | 12,566 | 471,457 | Authoritative geometry/material builders for all 9 safe decoy layers (`buildFloorGrateDecoys` through `buildFallingPipesDecoys`), `HAZARD_PALETTE`, pooled geometry/material caches (`disposeHazardPools`), and per-frame water-tank drip animator `stepWaterTankDecoys`. *(Also contains active hazard builders sharing the same pooled geometries.)* |

### Group D — Facility Architecture Environmental Layers (Props #17–#22)

| Original Web Path | Copied Reference Path | Lines | Bytes | Purpose & Key Exports |
|---|---|---:|---:|---|
| `src/game/three/buildCeilingLights.js` | `docs/environmental-props-reference/source/src/game/three/buildCeilingLights.js` | 1,998 | 64,912 | `ceiling_lights` (#17): 3 fixture designs, 3 operational states, radial halo `DataTexture`, rolling power outage state machine, pooled `PointLight` & cached shadow `SpotLight` managers, `buildCeilingLights`, `stepCeilingLights`, `syncCeilingLightsQuality`, `invalidateOverheadShadowCache`. |
| `src/game/three/buildCeilingVents.js` | `docs/environmental-props-reference/source/src/game/three/buildCeilingVents.js` | 2,100 | 63,725 | `ceiling_vents` (#18): X/Z HVAC trunks, takeoffs, elbows, reducers, 4 grille designs, 4 weathering conditions, `CEILING_VENT_PALETTE`, `buildCeilingVents`, `syncCeilingVentsQuality`, and shared procedural galvanized metal texture generator `getGalvanizedMetalTextureSet`. |
| `src/game/three/buildCeilingElectrical.js` | `docs/environmental-props-reference/source/src/game/three/buildCeilingElectrical.js` | 2,161 | 64,420 | `ceiling_electrical` (#19): EMT conduits, cable trays, junction boxes, sagging wire loops (`>= 3.05m` clearance), 3 conditions, `buildCeilingElectrical`, `syncCeilingElectricalQuality`. |
| `src/game/three/buildStructuralDeterioration.js` | `docs/environmental-props-reference/source/src/game/three/buildStructuralDeterioration.js` | 8,147 | 278,920 | `structural_deterioration` (#20): 3D physical wall/ceiling/beam/rib/floor spalls, cavities, cracks, and exposed rebar (`DETERIORATION_PROFILES`, `STRUCTURAL_DETERIORATION_PALETTE`), spatial-hash exclusion against props/hazards/hiding spots, `buildStructuralDeterioration`, `syncStructuralDeteriorationQuality`. |
| `src/game/three/buildElevatorShafts.js` | `docs/environmental-props-reference/source/src/game/three/buildElevatorShafts.js` | 5,333 | 163,569 | `elevator_shafts` (#21): Vertical start (`22.8m`) and exit (`25.4m`) hoistways, `3.08×3.08m` cutout resolvers, `64×64` wire-rope texture triplet, `256×256` `B-04..B-01` stencil plaque atlas, counterweights, blind landings, `buildElevatorShafts`, `syncElevatorShaftsLighting`, `syncElevatorShaftsQuality`, `syncExtractionShaftState`. |
| `src/game/three/shaftDepthShader.js` | `docs/environmental-props-reference/source/src/game/three/shaftDepthShader.js` | 161 | 5,185 | Custom `onBeforeCompile` vertical depth-darkness GLSL shader (`elevator-shaft-depth-v3`), `ELEVATOR_SHAFT_CONFIG`, `ELEVATOR_SHAFT_PALETTE`, `applyShaftDepthDarknessShader`, `computeShaftDepthVisibility`. |
| `src/game/three/mazeSurfaceTextures.js` | `docs/environmental-props-reference/source/src/game/three/mazeSurfaceTextures.js` | 4,130 | 151,083 | `surface_imperfections_graffiti` (#22) + shared surface textures: `TEXTURE_QUALITY_PRESETS`, base concrete procedural textures, `applyWorldSpaceConcreteShader` GLSL, 3×3 graffiti atlas (`buildGraffitiAtlasTexture`), 4×4 wall & floor detail atlases, `buildSelectiveGraffitiMesh`, `buildWallImperfectionMesh`, `buildFloorImperfectionMesh`, `buildCeilingImperfectionMesh`, `syncMazeGroupSurfaceTextures`. |
| `src/game/three/buildMazeCeiling.js` | `docs/environmental-props-reference/source/src/game/three/buildMazeCeiling.js` | 829 | 27,431 | Host ceiling architecture (`MAZE_CEILING_CONFIG`, `MAZE_CEILING_PALETTE`, beams, ribs, wall-engaged pilasters) that invokes `buildCeilingImperfectionMesh` and defines pilaster/soffit clearances used by props #1–#12 and #17–#22. |
| `src/game/three/buildMazeMeshes.js` | `docs/environmental-props-reference/source/src/game/three/buildMazeMeshes.js` | 985 | 30,536 | Top-level maze assembly orchestrator wiring all 22 environmental props into the scene graph, exposing `setExitGateState`, `syncExitGateOutlineColor`, and `disposeMazeMeshes`. |
| `src/game/three/buildEnvironment.js` | `docs/environmental-props-reference/source/src/game/three/buildEnvironment.js` | 651 | 20,032 | Ambient lighting, fog, hemisphere/directional baseline, and tone calibration context required to reproduce calibrated dark-slate prop PBR response. |
| `src/game/three/undergroundBackdrop.js` | `docs/environmental-props-reference/source/src/game/three/undergroundBackdrop.js` | 1,337 | 40,795 | Direct dependency of `buildEnvironment.js` providing deep underground vault backdrop geometry/materials. |

### Group E — Shared Rendering, Collision, Topology, Catalog & Utility Modules

| Original Web Path | Copied Reference Path | Lines | Bytes | Purpose & Key Exports |
|---|---|---:|---:|---|
| `src/game/world/worldCoords.js` | `docs/environmental-props-reference/source/src/game/world/worldCoords.js` | 140 | 3,545 | Canonical spatial constants (`CELL_SIZE = 4.0`, `WALL_HEIGHT = 4.2`, `PLAYER_RADIUS = 0.75`) and `gridToWorld` / `worldToGrid` coordinate transforms. |
| `src/game/world/propCollision.js` | `docs/environmental-props-reference/source/src/game/world/propCollision.js` | 1,426 | 43,990 | Spatial-hashed 2D OBB prop collision index (`buildPropCollisionIndex`), dynamic OBB mutation for animated furniture, and circle-vs-OBB resolution helpers. |
| `src/game/world/gridCollision.js` | `docs/environmental-props-reference/source/src/game/world/gridCollision.js` | 1,612 | 43,668 | Unified maze wall + prop OBB + elevator bulkhead/console collision solver. |
| `src/game/three/geometryOptimization.js` | `docs/environmental-props-reference/source/src/game/three/geometryOptimization.js` | 825 | 22,583 | Face-culled box builder (`buildMergedBoxesWithCulling`, `FACE_*` bitmasks) and indexed geometry merger (`mergeIndexedGeometries`) used across props, vents, lights, electrical, shafts, and maze meshes. |
| `src/game/three/sharedResources.js` | `docs/environmental-props-reference/source/src/game/three/sharedResources.js` | 63 | 1,563 | Shared GPU resource tagging (`markSharedResource`), `registerSharedPoolClearer`, `clearSharedResourcePools`, and `registerTextureAnisotropySyncer`. |
| `src/game/three/spatialChunking.js` | `docs/environmental-props-reference/source/src/game/three/spatialChunking.js` | 584 | 16,562 | Spatial chunk partitioning (`createMazeChunkLayout`, `shouldChunkLayer`, `buildChunkedLayerNode`, `getLayerMeshes`) for frustum-culled prop/decal/architecture layers. |
| `src/game/generation/mazeConfig.js` | `docs/environmental-props-reference/source/src/game/generation/mazeConfig.js` | 99 | 3,506 | Canonical `CELL_TYPES` (`WALL`, `PATH`) and maze sizing constants. |
| `src/game/generation/pathfinder.js` | `docs/environmental-props-reference/source/src/game/generation/pathfinder.js` | 1,551 | 46,733 | BFS reachability (`exploreReachableCells`) and distance-field helpers used by prop and decoy placement. |
| `src/game/generation/placementPreferences.js` | `docs/environmental-props-reference/source/src/game/generation/placementPreferences.js` | 948 | 37,862 | Candidate sorting and corridor-zone distribution (`sortCandidatesByPreference`) used by prop and decoy placers. |
| `src/game/generation/placementCoexistence.js` | `docs/environmental-props-reference/source/src/game/generation/placementCoexistence.js` | 1,853 | 68,150 | Cross-layer spatial exclusion and coexistence rules preventing collisions between props, decoys, hazards, hiding spots, and cutouts. |
| `src/game/generation/hidingSpotPlacement.js` | `docs/environmental-props-reference/source/src/game/generation/hidingSpotPlacement.js` | 1,092 | 34,439 | Direct dependency of `buildStructuralDeterioration.js` and `buildMazeMeshes.js` providing `placeHidingSpots` and `resolveFloorHatchCutouts` for exclusion bounds. |
| `src/game/mechanics/hidingConfig.js` | `docs/environmental-props-reference/source/src/game/mechanics/hidingConfig.js` | 555 | 15,662 | Direct dependency of `buildStructuralDeterioration.js` and `hidingSpotPlacement.js` providing `HIDING_SPOT_CONFIG`, `HIDING_SPOT_TYPES`, and `localToWorldSpotOffset`. |
| `src/game/mechanics/levelProgression.js` | `docs/environmental-props-reference/source/src/game/mechanics/levelProgression.js` | 2,190 | 76,734 | Direct dependency of `hazardPlacement.js` and `buildMazeMeshes.js` defining per-level prop density tiers, decoy budgets, and keycard lock parameters. |
| `src/game/sandbox/sandboxConfig.js` | `docs/environmental-props-reference/source/src/game/sandbox/sandboxConfig.js` | 2,453 | 83,097 | Authoritative catalog `ENVIRONMENTAL_OBJECT_TYPES` (all 22 identifiers), `SANDBOX_CATEGORY_IDS`, and `isSandboxItemEnabled` gating used by all builders. |
| `src/utils/rng.js` | `docs/environmental-props-reference/source/src/utils/rng.js` | 52 | 1,237 | Deterministic FNV-1a + Mulberry32 PRNG (`createRng`, `shuffleWithRng`). |

---

## 2. External Engine / Non-Prop Files Intentionally Not Copied

The following web files interact with or are referenced by cross-system config modules but belong to separate non-environmental systems and were intentionally excluded from the reference package to avoid bloating it with unrelated code:

1. **`src/game/three/MazeSceneEngine.js`** (app-wide Three.js scene loop, player camera, flashlight, enemy/hazard/collectible orchestration): Relevant environmental hooks are documented in `ENVIRONMENTAL_PROPS_MASTER_REFERENCE.md` (Section 4):
   - Line 703: `new EnvironmentalFurnitureController(this)`
   - Line 1753–1761: `syncElevatorShaftsQuality`, `syncExtractionShaftState`
   - Line 1921–1940: `stepCeilingLights`, `syncElevatorShaftsLighting`
   - Line 2393–2438: `setExitLocked` (drives `keycard_exit_lock` #15)
   - Line 10304: `buildMazeMeshes(maze, ...)`
   - Line 12017: `stepWaterTankDecoys(...)` (drives animated drips on water-tank decoys #16)
2. **`src/game/three/HorrorAudioEngine.js` & `src/game/three/audioSynthesis.js`** (Web Audio API procedural synthesizer): Environmental prop audio cue signatures (`playFurnitureCue`, `updateCeilingLights`, elevator & gate-unlock cues) are cataloged in `ASSET_INDEX.md`.
3. **`src/game/mechanics/collectiblesConfig.js` & `src/game/generation/enemyPlacement.js`**: Imported only by `levelProgression.js` and `sandboxConfig.js` for non-environmental gameplay systems (collectibles and enemies).
4. **`src/game/three/RottenFurnitureController.js`**: Active hazard controller for `rotten_furniture_collapse` (NOT an environmental prop).
5. **External npm runtime dependency (`package.json`)**: `three` (`^0.187.0`, including `three/examples/jsm/utils/BufferGeometryUtils.js` used by `buildElevatorShafts.js` and `geometryOptimization.js`).
