# Spawning and Procedural Generation

This document traces how hiding spots are selected, sized, positioned, validated against architectural geometry and hazards, and integrated into floor mesh generation.

---

## 1. Two-Stage Deterministic Selection & Quantity Allocation (`levelProgression.js`)

Contrary to enemy or hazard progressive unlocking, **all 8 hiding spot types are uniformly eligible from Level 1**:

1. **Stage 1 — Type Subset Selection (`selectHidingSpotTypesForLevel`)**:
   - Reads `DEFAULT_HIDING_PROGRESSION_CONFIG`: `availableTypes = ALL_HIDING_SPOT_TYPES` (8 types), `selectionCount = 4`, `minInstancesPerType = 2`, `maxInstancesPerType = 6`, `maxTotalHidingSpots = 24`, `maxWalkableOccupancyRatio = 0.18`.
   - Creates an isolated PRNG stream seeded by `hiding-selection:level:${normLevel}:seed:${resolvedSeed}` (`createRng` in [`rng.js`](source/src/utils/rng.js)).
   - Runs Fisher-Yates `shuffleWithRng([...cfg.availableTypes], rng)` and slices the first `4` types (`forcedTypes` override supported for Sandbox/testing).
2. **Stage 2 — Per-Type Quantity Allocation (`allocateHidingSpotQuantitiesForLevel`)**:
   - Uses effective level (`getEffectiveScaleLevel`) and estimated walkable cell count against `DEFAULT_HIDING_QUANTITY_SCHEDULE`:
     - Levels 1–5: `2–3` per type
     - Levels 6–10: `2–4` per type
     - Levels 11–20: `3–4` per type
     - Levels 21–35: `3–5` per type
     - Levels 36+: `4–6` per type
   - Rolls each type on an independent stream (`hiding-allocation:level:${normLevel}:seed:${resolvedSeed}:type:${type}`) so quantities never drift due to selection order.
   - Enforces `capacityCap = min(24, max(selectedTypes.length * minCount, floor(walkableCount * 0.18)))`, trimming excess down gracefully if capped.
3. **Coordinated Hazard + Hiding Capacity (`coordinateHazardAndHidingCapacity`)**:
   - When total walkable capacity is tight, trims *only bonus instances* above each system's minimum floor (`minInstancesPerType = 2`), guaranteeing every selected hiding spot type retains at least `2` target spawns whenever combined minimums fit.

---

## 2. Procedural Placement Algorithm (`hidingSpotPlacement.js`)

Called from [`mazeGenerator.js`](source/src/game/generation/mazeGenerator.js) via `placeHidingSpotsWithReport(maze, options)` right **after** Start/Exit & Keycard generation and **before** hazards, collectibles, enemies, and environmental props:

### 2.1 Seed & Reachability
- Uses isolated stream `(maze.seed ^ 0x3b8e4c17) >>> 0` (also respects explicit `placementSeed` or `hidingSpotSeed`).
- Computes BFS reachability (`exploreReachableCells`) from `maze.startCell` so spots only spawn in reachable cells (`startKey` and `exitKey` strictly excluded).

### 2.2 Wall Mounting, Pilasters & Passage Guarantees
For each walkable cell `(row, col)`, [`hidingSpotPlacement.js`](source/src/game/generation/hidingSpotPlacement.js) evaluates the 4 cardinal `WALL_DIRS` (`north`, `south`, `west`, `east`) adjacent to wall cells:
- **Wall-Backed Coordinate Formula**:
  `x = cellWorld.x + dir.nx * (CELL_HALF - halfDepthBack - wallGap)`
  `z = cellWorld.z + dir.nz * (CELL_HALF - halfDepthBack - wallGap)`
- **Pilaster Clearances (`PILASTER_PLINTH_OUTER_REACH = 0.08m`, `PILASTER_SEGMENT_INSET = 0.46m`, `PILASTER_SAFETY_PAD = 0.04m`)**:
  Ensures props mounted along straight or corner walls do not intersect exposed wall-end pilaster columns or protruding brickwork (`SIDE_WALL_SAFETY_PAD = 0.06m`, `OPEN_CORNER_SAFETY_PAD = 0.12m`).
- **Minimum Passage Width**:
  Verifies corridor clearance remaining opposite the spot's `halfDepthFront` is at least `MIN_CORRIDOR_PASSAGE_WIDTH = PLAYER_RADIUS * 2 + 0.42` (`>= 1.92m`) so players and wide enemies (`Revenant`) can never be corridor-locked.
- **Spawn & Exit Exclusions**:
  Requires `>= 2` grid cells Chebyshev/Manhattan distance buffer around `startCell` and `exitCell`.
- **Entry & Interior Anchor Clearance**:
  Computes `entryAnchor` (`entryLocal`) and `interiorAnchor` (`interiorLocal`) via `localToWorldSpotOffset` and confirms the `entryAnchor` lies cleanly in an unobstructed walkable corridor cell without wall clipping.

### 2.3 Topology Preference & Spatial Distribution
- Uses `sortCandidatesByPreference` (`placementPreferences.js`) favoring `config.placement.preferredTopologies` (`straight`, `corner`, `dead_end`, `t_junction`), while spacing identical hiding types apart across maze quadrants (`minSameTypeSpacing`) and maintaining at most 1 hiding spot per grid cell.

---

## 3. Coexistence With Hazards, Enemies, Collectibles & Environmental Props

Because hiding spots generate *first* in `mazeGenerator.js`, downstream generators consult hiding footprints ([`placementCoexistence.js`](source/src/game/generation/placementCoexistence.js)):
1. **Hazards (`hazardPlacement.js`)**: Calls `findHazardConflictForHidingSpot` / `findHidingSpotConflictForHazard` to reject hazards whose body, dynamic collider, water-surge zone, or danger radius overlaps a hiding spot body or `entryAnchor`, or whose interaction point is blocked by a hiding spot.
2. **Collectibles (`collectiblePlacement.js`)**: Rejects Keycards and Flare Ammo spawns overlapping `hiding_spot_cell`, `hiding_spot_body_overlap`, `hiding_spot_collider_overlap`, or `hiding_spot_entrance_overlap` (`evaluateFlareAmmoHidingSafety`).
3. **Enemies (`enemyPlacement.js`)**: Excludes cells occupied by hiding spots from initial patrol anchor spawns.
4. **Environmental Props (`environmentalPropPlacement.js`)**: Excludes all `maze.hidingSpots` cells so static lockers/barrels/crates never overlap hiding spots or block their `entryAnchor`.

---

## 4. Floor Hatch Pit Cutout Pipeline

For `HIDING_SPOT_TYPES.FLOOR_HATCH`:
1. `resolveFloorHatchCutouts(maze, { hidingSpots })` ([`hidingSpotPlacement.js`](source/src/game/generation/hidingSpotPlacement.js)) iterates spots of type `'floor_hatch'` and extracts `{ minX, maxX, minZ, maxZ }` using `pitHalfW = 0.56m`, `pitHalfD = 0.56m` (`1.12m × 1.12m` opening around `(spot.x, spot.z)`).
2. `buildMazeMeshes.js` merges `grateCutouts.concat(hatchCutouts)` into `floorCutouts` passed to `buildOptimizedFloorGeometry` across both unchunked and chunked maze floor slabs.
3. `buildEnvironment.js` passes those cutouts to `subtractCutoutRectsFromBoxes` ([`buildElevatorShafts.js`](source/src/game/three/buildElevatorShafts.js)) so the dark concrete outer plinth (`y = -0.26..-0.66m`) does **not** seal the sub-floor pit (`y = -1.24m`).
4. `buildStructuralDeterioration.js` passes `resolveFloorHatchCutouts` so floor decals/cracks/puddles never float across the open hatch pit.

---

## 5. Sandbox Manual Placement & Diagnostics

- [`sandboxConfig.js`](source/src/game/sandbox/sandboxConfig.js): Exposes all 8 `HIDING_SPOT_TYPES` under category `hidingSpots` (`maxPerType: 10`, category cap `32`, preset support e.g. Chaotic Survival limiting to 1 cupboard + 1 alcove).
- [`sandboxTopology.js`](source/src/game/sandbox/sandboxTopology.js): Calls `validateHidingSpotManualPlacement(maze, itemId, row, col)` to validate manual sandbox edits against adjacent wall presence, `>= 2` tile Start/Exit clearance, and hazard/hiding conflict reasons (`hazard_collider_overlaps_hiding_body`, `water_surge_reaches_hiding_entrance`, etc.).
- [`sandboxDiagnostics.js`](source/src/game/sandbox/sandboxDiagnostics.js): Audits live `HidingSpotManager.getHidingSpots()` count vs `maze.hidingSpots.length` in Rule Check #6.
