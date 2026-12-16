# Sandbox World Generation & Environment Pipeline

World generation is shared with campaign gameplay via `generateMaze(level, options)` (`src/game/generation/mazeGenerator.js:675-975`), with explicit Sandbox branches driven by `options.sandbox`.

---

## 1. Seed & Determinism (`mazeGenerator.js`, `sandboxConfig.js`, `rng.js`)

- **Seed Resolution (`mazeGenerator.js`, `gameReducer.js`):**
  - If `config.seed` is an integer in `[1, 2147483647]`, `generateMaze` uses it deterministically (`createRng(resolvedSeed)` — Mulberry32 PRNG).
  - If `config.seed === null` (Auto), `applyStartSandboxTransition` (`gameReducer.js:1048-1056`) calls `generateFreshBaseSeed(...)` per launch or `"Restart (New Seed)"`, and stamps it onto `maze.seed`.
  - Clicking `"Restart (Same Seed)"` passes the exact active `seed` back into `generateMaze()`, guaranteeing identical maze layout, start/exit cells, and entity coordinates (for the same config).
- **Isolated PRNG Streams:** Individual systems (e.g., `flareGunConfig.resolveFlareAmmoSpawnPlan`, `HorrorDirector`, and placement passes) derive isolated sub-streams so toggling one feature stays clean and deterministic.

---

## 2. Maze Dimensions, Carving & Braiding (`mazeGenerator.js`, `levelProgression.js`)

| Property | Campaign Level 1 Default | Sandbox Mode Default | Source |
| :--- | :--- | :--- | :--- |
| **Grid Dimensions** | `13 x 13` (`DEFAULT_BASE_MAZE_DIMENSION = 13`, scales up by level in `levelProgression.js`) | Minimum **`21 x 21`** (`Math.max(defaultRows, 21) x Math.max(defaultCols, 21)`) | `levelProgression.js:47`, `mazeGenerator.js:171-177` |
| **Carving Algorithm** | Recursive Backtracker DFS on odd interior grid (`CELL_TYPES.WALL = 1`, `PATH = 0`), surrounded by outer solid boundary perimeter | Identical DFS carving | `mazeGenerator.js:213-310` |
| **Braiding (`braidFactor`)** | `0.0` at Level 1, progressive up to `0.34` | Enforced minimum `braidFactor >= 0.12` (loops/shortcuts for stealth & enemy pursuit) | `levelProgression.js:58-60`, `mazeGenerator.js:177` |
| **Start & Exit Cells** | `start` & `exit` chosen for maximum shortest-path separation (`findFurthestPath()`) + `parMoves` | Identical selection (`maze.start`, `maze.exit`, `maze.shortestPath`) | `mazeGenerator.js:400-520` |

### Preview Topology Synchronization (`sandboxTopology.js`)
`ManualGridEditorModal.jsx` calls `generateSandboxPreviewMaze(config, effectivePreviewSeed)` which runs `generateMaze({ seed, level: 1, previewOnly: true, sandboxConfig })` (skipping entity placement). Thus the walls, start cell, and exit cell shown in the 2D Manual Editor are **100% identical** to the live 3D maze generated at launch.

---

## 3. Sandbox Entity & Prop Placement Pipeline (`mazeGenerator.js:675-975`)

`generateMaze` invokes `resolveSandboxCategoryOptions(sandboxConfig, ...)` and executes entity placement in a strict sequential order, passing reserved-cell sets forward via `placementCoexistence.js` so no two mutually incompatible objects claim the same tile:

1. **Hiding Spots (`hidingSpotPlacement.js`):**
   - Only enabled hiding spot types from `SANDBOX_CATEGORY_IDS.HIDING_SPOTS` spawn.
   - Manual placements (`manualPlacements` for hiding spots) are validated against corridor geometry (e.g., `wall_alcove` needs an adjacent solid wall, `floor_hatch` cannot block critical choke paths, etc.) and placed first, then remaining `quantity` (or `Auto` target) is auto-placed.
2. **Hazards (`hazardPlacement.js` -> `placeHazardsWithReport`):**
   - Places only enabled hazard types from `SANDBOX_CATEGORY_IDS.HAZARDS`.
   - Checks coexistence rules against hiding spots, start/exit cells, critical path bottlenecks, and manual placements.
3. **Environmental Props (`environmentalPropPlacement.js` -> `placeEnvironmentalPropsWithReport`):**
   - Controlled by the 12 individual `PROP_TYPES` under `environmentalObjects.items` (per-type cap `25`). If all prop types are disabled, `environmentalProps = []`.
4. **Sandbox Hazard Decoys (`hazardPlacement.js` -> `placeSandboxHazardDecoysWithReport`):**
   - **Sandbox-specific atmospheric layer:** Controlled by `environmentalObjects.items.hazard_decoys` (`0..20`). Places non-lethal visual-only damaged pipes, rubble scatter, vents, etc. (`maze.hazardDecoys.byLayer`) without hazard hitboxes or triggers.
5. **Enemies (`enemyPlacement.js` -> `placeEnemiesWithReport`):**
   - `enemyConfig` passes `allowEmpty: true`, `availableArchetypes: enabledEnemies`, and `perArchetypeQuantities`. **If 0 enemies are configured, returns `[]`.**
6. **Resonance Keycards (`keycardPlacement.js` -> `placeKeycardsWithReport`):**
   - Controlled by `collectibles.items.resonance_keycard`. When enabled with quantity > 0 (or Auto), exit gate starts **locked** (`objectivesEnabled: true`); when disabled or quantity 0, exit gate is **unlocked immediately** (`objectivesEnabled: false`, `maze.keycards = []`).
7. **Collectibles (`collectiblePlacement.js` -> `placeCollectiblesWithReport`):**
   - Places only enabled collectible types (`health_capsule`, `soul_shards`, `flare_ammo`, etc.) respecting `quantity`, `preference`, `allowPreferenceFallback`, and `manualPlacements`.

Every pass returns structured placement records (`attempted`, `placed`, `rejected`, `manualRequested`, `manualPlaced`, `manualRejected`, `failureReasons`) compiled into **`maze.sandboxValidationReport`**, which powers `SandboxDiagnosticsModal` and `sandboxDiagnostics.js`.

---

## 4. Structural & Atmospheric Geometry Toggles (`build*.js`)

Procedural builders check `maze.sandboxConfig` via `isSandboxItemEnabled(sandboxConfig, SANDBOX_CATEGORY_IDS.ENVIRONMENTAL_OBJECTS, itemId)`:

| Sandbox Toggle ID | Builder / Engine Consumer | Effect When Disabled (`false`) |
| :--- | :--- | :--- |
| `ceiling_lights` | `buildMazeCeiling.js:691-740` | Omits ceiling light fixtures and dynamic overhead flickering light sources |
| `ceiling_vents` | `buildMazeCeiling.js:691-740` | Omits ceiling ventilation grille & duct meshes |
| `surface_imperfections_graffiti` | `buildMazeCeiling.js` & `buildMazeMeshes.js` | Omits wall/ceiling grime decals and facility markings |
| `broken_start_elevator` | `buildElevators.js:586-600` | Omits broken start elevator cab geometry (spawn deck fallback still positions player safely) |
| `extraction_elevator` | `buildElevators.js:595-610` | Omits 3D extraction elevator cab/doors at exit |
| `elevator_shafts` | `buildElevatorShafts.js:354-430` | `getElevatorShaftFootprints()` returns `[]`, omitting recessed shaft volumes |
| `hazard_decoys` | `buildMazeMeshes.js:192-335`, `buildStructuralDeterioration.js:6304-6315` | Skips placing/rendering decoy structural layers (`floorGrateDecoys`, `wallCollapseDecoys`, `steamPipeDecoys`, etc.) |
| `environmental_props` | `buildMazeMeshes.js`, `EnvironmentalFurnitureController.js` | No decorative crates, desks, barrels, lockers, or interactive chairs |
| **Fog, Shadows, Dust, Audio** | `MazeSceneEngine.js` (runtime environment & audio options) | Controls volumetric fog, directional shadow casting, ambient dust particles, ambient horror bed, and environmental audio cues |

---

## 5. World Reset & Regeneration

- **"Restart (Same Seed)"** and **"Restart (New Seed)"** destroy the current `MazeSceneEngine` maze via `clearMaze()` (removing meshes, resetting `EnemyManager`, `HidingSpotManager`, `HazardManager`, `CollectibleManager`, `PropCollisionIndex`), generate a fresh `maze` via `generateMaze()`, and call `setMaze(newMaze)`.
- Returning to the Sandbox Configurator leaves the player free to tweak counts, seeds, or manual cells before launching a new build.
