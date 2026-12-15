# Source File Inventory

Complete accounting of all **50 verbatim copied web source files** in [`source/`](source/) plus **cross-referenced inspected-only repository files** returned by full-repo hiding-spot grep sweeps. Every file under `source/` is byte-for-byte identical to the authoritative file under `/src/`.

---

## 1. Copied Reference Files (50 Files)

### 1.1 Core Hiding Configuration & Level Progression
| Original Web Path | Copied Reference Path | Role in Hiding System |
| :--- | :--- | :--- |
| `src/game/mechanics/hidingConfig.js` | [`source/src/game/mechanics/hidingConfig.js`](source/src/game/mechanics/hidingConfig.js) | Master spec table (`HIDING_SPOT_CONFIG`), `HIDING_SPOT_TYPES`, camera poses, subtitles, OBB collider specs, `localToWorldSpotOffset`. |
| `src/game/mechanics/levelProgression.js` | [`source/src/game/mechanics/levelProgression.js`](source/src/game/mechanics/levelProgression.js) | Deterministic 4-of-8 type selection, `DEFAULT_HIDING_QUANTITY_SCHEDULE`, `allocateHidingSpotQuantitiesForLevel`, `coordinateHazardAndHidingCapacity`. |
| `src/game/mechanics/flareProjectilePhysics.js` | [`source/src/game/mechanics/flareProjectilePhysics.js`](source/src/game/mechanics/flareProjectilePhysics.js) | Projectile OBB sweep skipping `enemyOnly` hiding colliders. |
| `src/game/mechanics/flareGunConfig.js` | [`source/src/game/mechanics/flareGunConfig.js`](source/src/game/mechanics/flareGunConfig.js) | Defines `FLARE_FEEDBACK_TYPES.BLOCKED_HIDING`. |
| `src/game/mechanics/movement.js` | [`source/src/game/mechanics/movement.js`](source/src/game/mechanics/movement.js) | Base movement constants (`PLAYER_RADIUS`) & step helpers bypassed while hiding controllers lock motion. |

### 1.2 Procedural Generation, RNG & World Spatial Collision
| Original Web Path | Copied Reference Path | Role in Hiding System |
| :--- | :--- | :--- |
| `src/game/generation/hidingSpotPlacement.js` | [`source/src/game/generation/hidingSpotPlacement.js`](source/src/game/generation/hidingSpotPlacement.js) | Procedural wall placement, pilaster/corner safety checks, corridor passage width checks, `resolveFloorHatchCutouts`, `validateHidingSpotManualPlacement`. |
| `src/game/generation/placementCoexistence.js` | [`source/src/game/generation/placementCoexistence.js`](source/src/game/generation/placementCoexistence.js) | Cross-entity footprint conflict checks between hazards and hiding spots (`getHidingSpotFootprint`, `findHazardConflictForHidingSpot`). |
| `src/game/generation/placementPreferences.js` | [`source/src/game/generation/placementPreferences.js`](source/src/game/generation/placementPreferences.js) | Topology preference scoring (`sortCandidatesByPreference`). |
| `src/game/generation/mazeGenerator.js` | [`source/src/game/generation/mazeGenerator.js`](source/src/game/generation/mazeGenerator.js) | Invokes `placeHidingSpotsWithReport` in the deterministic maze assembly pipeline. |
| `src/game/generation/mazeConfig.js` | [`source/src/game/generation/mazeConfig.js`](source/src/game/generation/mazeConfig.js) | `CELL_TYPES` definitions used during wall-adjacency & reachability checks. |
| `src/game/generation/pathfinder.js` | [`source/src/game/generation/pathfinder.js`](source/src/game/generation/pathfinder.js) | `exploreReachableCells` used to ensure every hiding spot spawns in reachable cells. |
| `src/utils/rng.js` | [`source/src/utils/rng.js`](source/src/utils/rng.js) | `createRng` / `shuffleWithRng` isolated deterministic PRNG stream helper. |
| `src/game/world/worldCoords.js` | [`source/src/game/world/worldCoords.js`](source/src/game/world/worldCoords.js) | `CELL_SIZE`, `PLAYER_RADIUS`, `gridToWorld`, `worldToGrid` coordinate helpers. |
| `src/game/world/propCollision.js` | [`source/src/game/world/propCollision.js`](source/src/game/world/propCollision.js) | Dynamic OBB collision index, `enemyOnly` filtering, and `OPEN_OR_LOW_VISION_PROP_TYPES` for hiding LOS exceptions. |
| `src/game/world/gridCollision.js` | [`source/src/game/world/gridCollision.js`](source/src/game/world/gridCollision.js) | `hasLineOfSightInMaze`, `resolveGridCollision`, and `sampleTraversableObstacleHeight`. |

### 1.3 Three.js Hiding Builders, Managers & All 8 Dedicated Controllers
| Original Web Path | Copied Reference Path | Role in Hiding System |
| :--- | :--- | :--- |
| `src/game/three/HidingSpotManager.js` | [`source/src/game/three/HidingSpotManager.js`](source/src/game/three/HidingSpotManager.js) | Lifecycle manager, collider sync, proximity search, `enterSpot`/`exitActiveSpot`, HUD & enemy context snapshots. |
| `src/game/three/HidingSpotAgent.js` | [`source/src/game/three/HidingSpotAgent.js`](source/src/game/three/HidingSpotAgent.js) | Individual spot entity state, exposure/timer ticks, `enemyOnly` collider specs, and external override setters. |
| `src/game/three/buildHidingSpots.js` | [`source/src/game/three/buildHidingSpots.js`](source/src/game/three/buildHidingSpots.js) | Procedural Three.js geometry/material builders, pooling, quality preset syncing, cutaway opacity, and disposal. |
| `src/game/three/MetalCupboardHidingController.js` | [`source/src/game/three/MetalCupboardHidingController.js`](source/src/game/three/MetalCupboardHidingController.js) | State machine & choreography for `metal_cupboard`. |
| `src/game/three/ElevatedPlatformHidingController.js` | [`source/src/game/three/ElevatedPlatformHidingController.js`](source/src/game/three/ElevatedPlatformHidingController.js) | State machine & `+1.88m` vertical climb/drop choreography for `elevated_platform`. |
| `src/game/three/PipeCrawlspaceHidingController.js` | [`source/src/game/three/PipeCrawlspaceHidingController.js`](source/src/game/three/PipeCrawlspaceHidingController.js) | State machine & curtain-parting low-crawl choreography for `pipe_crawlspace`. |
| `src/game/three/MachineryHidingController.js` | [`source/src/game/three/MachineryHidingController.js`](source/src/game/three/MachineryHidingController.js) | State machine & cam-latch/turbine bay choreography for `machinery_hiding`. |
| `src/game/three/WallAlcoveHidingController.js` | [`source/src/game/three/WallAlcoveHidingController.js`](source/src/game/three/WallAlcoveHidingController.js) | State machine & wall-press step-in choreography for `wall_alcove`. |
| `src/game/three/HeavyCurtainsHidingController.js` | [`source/src/game/three/HeavyCurtainsHidingController.js`](source/src/game/three/HeavyCurtainsHidingController.js) | State machine & bilateral drape-sweep choreography for `heavy_industrial_curtains`. |
| `src/game/three/FloorHatchHidingController.js` | [`source/src/game/three/FloorHatchHidingController.js`](source/src/game/three/FloorHatchHidingController.js) | State machine & `-1.24m` ladder-pit/peep-slit lid choreography for `floor_hatch`. |
| `src/game/three/StorageShelvesHidingController.js` | [`source/src/game/three/StorageShelvesHidingController.js`](source/src/game/three/StorageShelvesHidingController.js) | State machine & tarpaulin-sweep crate slip-in choreography for `storage_shelves`. |

### 1.4 Engine, Camera, Animator, Enemy AI, Audio, Cutouts & Resources
| Original Web Path | Copied Reference Path | Role in Hiding System |
| :--- | :--- | :--- |
| `src/game/three/MazeSceneEngine.js` | [`source/src/game/three/MazeSceneEngine.js`](source/src/game/three/MazeSceneEngine.js) | Orchestrates input dispatch, threat denials, all 8 controllers, camera/animator handoffs, enemy updates, and disposal. |
| `src/game/three/CameraRig.js` | [`source/src/game/three/CameraRig.js`](source/src/game/three/CameraRig.js) | Enforces `yawHalfArc`/pitch clamps, 1P `fpEyeHeight`/`fpForwardOffset`, and 3P `tpInteriorFrontView` poses. |
| `src/game/three/PlayerAnimator.js` | [`source/src/game/three/PlayerAnimator.js`](source/src/game/three/PlayerAnimator.js) | Implements all 8 hiding skeletal channels, `epBarLock` 2-link sagittal IK, and `fpHidingCalib`. |
| `src/game/three/EnemyAgent.js` | [`source/src/game/three/EnemyAgent.js`](source/src/game/three/EnemyAgent.js) | Hiding spot perception, flashlight/close discovery, vertical deck occlusion, chase decay, and exit investigation. |
| `src/game/three/HorrorAudioEngine.js` | [`source/src/game/three/HorrorAudioEngine.js`](source/src/game/three/HorrorAudioEngine.js) | Synthesizes hiding `'enter'`, `'exit'`, `'warning'`, `'eject'`, and `'denied'` audio cues & subtitles. |
| `src/game/three/audioSynthesis.js` | [`source/src/game/three/audioSynthesis.js`](source/src/game/three/audioSynthesis.js) | Contains dead `triggerHidingSpotCue` export & unwired `THUNDERSTORM_RAIN_CONSTANTS` hidden attenuation targets. |
| `src/game/three/highContrastOutlines.js` | [`source/src/game/three/highContrastOutlines.js`](source/src/game/three/highContrastOutlines.js) | `syncHidingSpotHighContrast` (`0x2dd4bf` teal wireframe outlines). |
| `src/game/three/sharedResources.js` | [`source/src/game/three/sharedResources.js`](source/src/game/three/sharedResources.js) | Shared pool registry / ref-counted cleanup helper used by `buildHidingSpots.js`. |
| `src/game/three/threeConfig.js` | [`source/src/game/three/threeConfig.js`](source/src/game/three/threeConfig.js) | Camera modes, key binding helpers, and quality presets consumed by hiding visuals/camera. |
| `src/game/three/buildElevatorShafts.js` | [`source/src/game/three/buildElevatorShafts.js`](source/src/game/three/buildElevatorShafts.js) | Exports `subtractCutoutRectsFromBoxes` used for Floor Hatch floor/plinth cutouts. |
| `src/game/three/buildMazeMeshes.js` | [`source/src/game/three/buildMazeMeshes.js`](source/src/game/three/buildMazeMeshes.js) | Subtracts `resolveFloorHatchCutouts` from concrete floor geometries. |
| `src/game/three/buildEnvironment.js` | [`source/src/game/three/buildEnvironment.js`](source/src/game/three/buildEnvironment.js) | Subtracts `resolveFloorHatchCutouts` from `maze-env-plinth`. |
| `src/game/three/buildStructuralDeterioration.js` | [`source/src/game/three/buildStructuralDeterioration.js`](source/src/game/three/buildStructuralDeterioration.js) | Excludes floor hatch cutout rectangles from structural floor patches. |

### 1.5 UI, Input Controls, Sandbox & Cloud Saves
| Original Web Path | Copied Reference Path | Role in Hiding System |
| :--- | :--- | :--- |
| `src/components/game/MazeViewport3D.jsx` | [`source/src/components/game/MazeViewport3D.jsx`](source/src/components/game/MazeViewport3D.jsx) | Renders `.maze-hiding-vignette`, `.maze-hiding-hud`, denial toast, and click prompt badge. |
| `src/components/game/HowToPlayContent.jsx` | [`source/src/components/game/HowToPlayContent.jsx`](source/src/components/game/HowToPlayContent.jsx) | Player manual section explaining hiding controls and stealth rules. |
| `src/components/game/centerCrosshairState.js` | [`source/src/components/game/centerCrosshairState.js`](source/src/components/game/centerCrosshairState.js) | Suppresses Flare Gun crosshair states while `stealthState.isHiding` is active. |
| `src/hooks/useContinuousInput.js` | [`source/src/hooks/useContinuousInput.js`](source/src/hooks/useContinuousInput.js) | Movement / Flashlight (`L`) / Camera (`C`/`V`) keyboard input controller. |
| `src/game/three/viewportPointerCapture.js` | [`source/src/hooks/useContinuousInput.js` (companion): `viewportPointerCapture.js`](source/src/game/three/viewportPointerCapture.js) | Desktop LMB/RMB pointer arbitration routing Empty Hands LMB -> `interact()` and Hiding RMB -> `handleSecondaryAction()`. |
| `src/styles/maze.css` | [`source/src/styles/maze.css`](source/src/styles/maze.css) | CSS styling for `.maze-hiding-vignette`, `.maze-hiding-hud`, and `.maze-hiding-denied-notice`. |
| `src/game/sandbox/sandboxConfig.js` | [`source/src/game/sandbox/sandboxConfig.js`](source/src/game/sandbox/sandboxConfig.js) | Registers `HIDING_SPOTS` sandbox category and all 8 hiding spot entries/caps. |
| `src/game/sandbox/sandboxDiagnostics.js` | [`source/src/game/sandbox/sandboxDiagnostics.js`](source/src/game/sandbox/sandboxDiagnostics.js) | Extracts live `HidingSpotManager` runtime checks for Sandbox Diagnostics Modal. |
| `src/game/sandbox/sandboxTopology.js` | [`source/src/game/sandbox/sandboxTopology.js`](source/src/game/sandbox/sandboxTopology.js) | Wraps `validateHidingSpotManualPlacement` and human-readable conflict messages. |
| `src/services/cloudSaveService.js` | [`source/src/services/cloudSaveService.js`](source/src/services/cloudSaveService.js) | Defines `NON_RESTORABLE_RUNTIME_FIELDS` omitting `hidingSpotOccupancy`. |
| `src/game/engine/cloudSaveRestoration.js` | [`source/src/game/engine/cloudSaveRestoration.js`](source/src/game/engine/cloudSaveRestoration.js) | Documents/implements deterministic hiding spot regeneration on save load. |

---

## 2. Inspected-Only Cross-References (11 Additional Grep Matches, Intentionally Omitted from `source/`)

These remaining files matched the repository-wide `hiding|floorHatch` search strictly as downstream exclusions, shared mutual-exclusion checks, or unrelated helper comments and were verified during the audit without duplicating hazard/enemy subsystems unnecessarily:
1. `src/game/generation/hazardPlacement.js` — Passes `hidingSpots` to `placementCoexistence.js` so hazards do not overlap hiding spots.
2. `src/game/generation/collectiblePlacement.js` — Calls `evaluateFlareAmmoHidingSafety` using `getHidingSpotFootprint` from `placementCoexistence.js`.
3. `src/game/generation/enemyPlacement.js` — Excludes `maze.hidingSpots` cells from enemy patrol spawns.
4. `src/game/generation/environmentalPropPlacement.js` — Excludes `maze.hidingSpots` cells from decorative props.
5. `src/game/mechanics/scoring.js` — Reads `levelConfig.hazardHidingCapacityPlan.hazardCoordinatedTotal` for par-time budget.
6. `src/components/sandbox/SandboxDiagnosticsModal.jsx` — Lists `{ key: 'hidingSpots', label: 'Hiding Spots' }` diagnostic tab.
7. `src/game/three/buildMazeCeiling.js` & `src/game/three/undergroundBackdrop.js` — Call `subtractCutoutRectsFromBoxes` purely for elevator shafts (not floor hatches).
8. `src/game/three/HazardManager.js` & `src/game/three/HazardAgent.js` — Expose hazard state & coexistence queries; hazard mutual exclusion during hiding (`isHidingBlockingHazardInteraction`) is enforced cleanly by `MazeSceneEngine`.
9. Individual hazard controllers (`CeilingRubbleController.js`, `ElectricalWiringController.js`, `FallingPipesController.js`, `FallingSuspendedMachineryController.js`, `FallingVentilationDuctController.js`, `FallingWaterTankController.js`, `FloorGrateController.js`, `RottenFurnitureController.js`, `SteamRepairController.js`, `WallCollapseController.js`) — Reference `isHazardBlockingHidingEntry` / `isHidingBlockingHazardInteraction` strictly as hazard-side guard clauses.
10. `src/game/three/wraithGeometry.js` — Line 1466 contains only the English prose word *"hiding"* in a geometry comment (not hiding-spot code).
