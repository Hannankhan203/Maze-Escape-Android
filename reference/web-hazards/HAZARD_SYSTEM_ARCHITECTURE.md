# Web Hazards System — Complete Architecture

This document explains how the THE ABYSS Web Hazards system operates end-to-end across generation, visual decoys, runtime state machines, proximity triggering, damage/slowdown, dynamic collision, all 10 embodied interaction controllers, audio, enemy attraction, UI, scoring, persistence, and resource disposal. All facts are verified directly from the extracted Web source code.

---

## 1. End-to-End Lifecycle Overview

```text
1. Generation (mazeGenerator.js -> levelProgression.js -> hazardPlacement.js)
   └─ Deterministic PRNG streams select types, budgets, cells, wall/ceiling mounts, and fairness spacing.
   └─ Outputs maze.hazards[] records + maze.hazardPlacementReport + maze.hazardProgression.

2. Static Environment Integration (buildMazeMeshes.js)
   └─ Subtractive floor/plinth cutouts carved for active & decoy collapsing_floor_grate cells.
   └─ 9 procedural visual decoy layers built on non-hazard cells (all types except rotten_furniture_collapse).

3. Scene Initialization (MazeSceneEngine.setMaze -> HazardManager.setMaze)
   └─ Builds a HazardAgent + procedural Three.js hierarchy (buildHazards.js) per hazard record.
   └─ Registers pre-existing static/dormant colliders into propCollision.js spatial index.
   └─ Initializes high-contrast outlines (highContrastOutlines.js) if enabled.

4. Per-Frame Simulation (MazeSceneEngine._animate)
   ├─ 10 Interaction Controllers update active sequences (carry, push/drag, tape repair, breaker, bolt, heave/sweep).
   ├─ HazardManager.update(dt, playerContext):
   │   ├─ Evaluates capsule-aware proximity + wall LOS + sphere-trace (hazardProximity.js).
   │   ├─ Steps HazardAgent finite state machine (IDLE -> WARNING -> ACTIVE -> DISABLED).
   │   ├─ Emits triggeredHazards[] (triggers enemy sound attraction via engine.emitSound).
   │   ├─ Emits hazardHits[] (routes through MazeSceneEngine.applyDamage -> Warding Charm -> health/UI).
   │   └─ Emits movementEffects (water-tank directional surge slowdown).
   ├─ _syncHazardColliders({ allowPushOut: true }):
   │   └─ Version-tracked incremental OBB/Circle sync into propCollision.js + safe player push-out.
   ├─ stepWaterTankDecoys(...): animates dripping water-tank decoys.
   └─ HorrorAudioEngine.update(...): detects hazard.state transitions for spatial SFX + subtitles.

5. Player Input & Embodied Interaction (MazeSceneEngine.handlePrimaryAction / handleSecondaryAction)
   ├─ Left-Click (Empty Hands): raycasts/targets fallen rubble, furniture, pipes, or triggers E/primary controller sequence.
   ├─ Right-Click: places carried rubble/pipes or releases furniture grip.
   └─ Damage or Movement Interrupts: cancels or pauses active sequences per-controller rules.

6. Reset & Disposal (MazeSceneEngine.resetRun / setMaze / dispose)
   └─ Resets controllers and hazard states, unregisters dynamic colliders, disposes instance-owned geometries/materials
      while protecting shared pools via sharedResources.js (isSharedResource).
```

---

## 2. Procedural Generation, Fairness Policy & Progression

### 2.1 Adventure Mode Progression (`src/game/mechanics/levelProgression.js`)
Hazard diversity and density scale smoothly across levels using deterministic PRNG streams (`hazard-selection:level:${level}:seed:${seed}`):

- **Distinct Hazard Types per Level:**
  - L1–3: `2` | L4–6: `3` | L7–10: `4` | L11–14: `5` | L15–18: `6` | L19–22: `7` | L23–26: `8` | L27–30: `9` | L31+: all `10` types.
- **Instances per Selected Type:**
  - L1–9: `2` | L10–19: `3` | L20–29: `4` | L30–39: `5` | L40+: `6`.
- **Global Caps:** `maxTotalHazards = 60`, `maxWalkableOccupancyRatio = 0.35`.
- **Scoring Impact (`src/game/mechanics/scoring.js`):** Each spawned hazard adds `450 ms` to level par time (capped at `18,000 ms`).

### 2.2 Two-Tier Fairness & Coexistence Policy (`placementCoexistence.js`, `hazardPlacement.js`)
`placeHazardsWithReport` enforces strict solvability and fairness constraints before committing any hazard cell:

- **Start / Exit Safe Buffer:** Must maintain BFS distance `>= 3` and Manhattan distance `>= 3` from spawn elevator and exit elevator.
- **Hazard-to-Hazard Spacing:**
  - Hard minimum BFS distance: `2` cells (`minHardBfsDistance: 2`).
  - Preferred BFS distance: `4` cells (`preferredBfsDistance: 4`).
  - Blocking/corridor-sealing hazard pair minimum BFS distance: `3` cells (`minBfsDistanceBlockingPair: 3`).
  - Minimum physical danger-zone edge gap: `3.12 m` (`minDangerZoneGapMeters: 3.12`).
- **Corridor-Sealing Hazards (`CORRIDOR_SEALING_HAZARD_TYPES`):** `ceiling_collapse`, `rotten_furniture_collapse`, `steam_pipe_burst`, and `exposed_electrical_wiring` receive stricter connectivity checks so they cannot lock out mandatory corridors without valid clearance/interaction paths.
- **Hiding Spot, Prop, Collectible & Enemy Coexistence:**
  - Never overlaps hiding spot footprints, hiding spot approach/entrance cones, or enemy spawn anchors.
  - Validates navigable passage clearance (`>= 1.60 m` in `propCollision.js`, `1.70 m` policy target) around wall-mounted and aftermath structures.
  - Enforces mounting geometry requirements per hazard type (e.g., solid adjacent wall for `wall_collapse`, `rotten_furniture_collapse`, `falling_water_tank`; intact corridor floor for `collapsing_floor_grate`; open corridor span for `ventilation_duct_collapse` / `falling_suspended_machinery`).
- **Sandbox Override Support (`sandboxConfig.js`, `mazeGenerator.js`):**
  - Supports per-type toggle, per-type quantity (`0–12`, category cap `40`), 9 placement preference profiles, manual grid cell placement, and hybrid manual + procedural fill.
  - `sandboxTopology.js` pre-validates layouts; `sandboxDiagnostics.js` verifies spawned runtime counts against requests.

---

## 3. Visual Decoy System & Floor Cutouts (`buildMazeMeshes.js`, `buildHazards.js`)

To prevent players from trivially spotting traps by silhouette alone, the Web version generates **9 visual decoy layers** (`DECOY_LAYER_KEYS` in `buildHazards.js`):

1. `ceilingCollapseDecoys`
2. `fallingPipesDecoys`
3. `steamPipeDecoys`
4. `electricalWiringDecoys`
5. `floorGrateDecoys`
6. `wallCollapseDecoys`
7. `waterTankDecoys` *(animated per frame via `stepWaterTankDecoys`)*
8. `suspendedMachineryDecoys`
9. `ventilationDuctDecoys`

- **Important Omission/Design Detail:** `rotten_furniture_collapse` is the **only** hazard without a dedicated decoy layer; it blends visually with static environmental furniture props (`desk_broken`, `storage_shelf`, etc.) from `buildEnvironmentalProps.js`.
- **Floor Cutouts (`resolveFloorGrateCutouts`):** `buildMazeMeshes.js` punches rectangular subtractive cutouts into the maze floor slab and wall plinths at both active `collapsing_floor_grate` cells and `floorGrateDecoys` cells so recessed utility pits are physically depressed below `y = 0`.
- **Sandbox Control:** Decoys can be toggled and scaled (`0–20`) via the `hazard_decoys` sandbox setting.

---

## 4. Runtime State Machine & Capsule-Aware Proximity

### 4.1 `HazardManager` (`src/game/three/HazardManager.js`)
- Owns a `Map<id, HazardAgent>` and a dedicated `THREE.Group` (`hazardGroup`) attached to the scene.
- `update(dt, playerContext)` iterates all active agents using **pre-allocated scratch result objects** (`triggeredHazards`, `hazardHits`, `movementEffects`) to avoid per-frame garbage collection.
- Tracks a monotonically incrementing collider version (`_colliderVersion`) and exposes `syncCollidersToIndex(propCollisionIndex, maze)` for O(1) fast-path skip when no hazard collider changed.
- Exposes `findNearestInteractable(...)` and `interactWithHazard(...)` for E/Left-Click dispatch.

### 4.2 `HazardAgent` Finite State Machine (`src/game/three/HazardAgent.js`)
Each hazard runs a deterministic state machine (`HAZARD_STATES`):

1. **`IDLE`** — Dormant trap waiting for proximity trigger.
2. **`WARNING`** — Telegraph phase (`0.90 s` – `1.50 s` depending on type): creaking, sparking, dripping pebbles/screws/dust, hissing, and spatial warning audio + subtitle.
3. **`ACTIVE`** — Lethal execution phase (`0.90 s` – `1.35 s`):
   - **8 Structural / One-Shot Collapse Types:** Deal damage during the active impact envelope (each player hit gated by `damageImmunityTimer` and single-impact flags), settle fallen debris/obstacle geometry, enable aftermath dynamic colliders, and automatically transition to **`DISABLED`** (`isPermanentlyCollapsed = true`). They **never reset or re-arm** on a cooldown timer.
   - **2 Persistent Active Types (`steam_pipe_burst`, `exposed_electrical_wiring`):** Remain permanently in **`ACTIVE`** dealing recurring damage whenever the player enters the plume or electrified tile (gated by `MazeSceneEngine.damageImmunityTimer`) until explicitly neutralized by `SteamRepairController` (tape repair) or `ElectricalWiringController` (breaker throw), which transitions them to **`DISABLED`**.
4. **`DISABLED`** — Neutralized or collapsed. Aftermath colliders remain active until cleared/repositioned by the hazard's corresponding interaction controller (or cleared via `clearAftermath()`).

### 4.3 Capsule-Aware One-Step-Ahead Proximity (`src/game/three/hazardProximity.js`)
- Uses each hazard's exact `getProximityDangerShape()` (oriented bounding box `obb`, `circle`, or `union` of circle + surge OBB for water tank).
- Evaluates the player's horizontal capsule (`radius`, position, and 1-step-ahead velocity projection) against the exact danger boundary rather than naive cell-center distance.
- Requires unobstructed wall & prop line-of-sight (`hasClearProximityLineOfSight`) so hazards never trigger through solid maze walls.

---

## 5. Damage, Slowdown, Warding Charm & Enemy Interaction

- **Damage Flow (`MazeSceneEngine.js` lines 8726–8820, 11926–11931):**
  - `hazardManager.update` emits `{ hazardId, type, damage }` entries in `hazardHits`.
  - `MazeSceneEngine.applyDamage(hit.damage, { hazardId, hazardType })` checks immunity (`damageImmunityTimer`), elevator sequence protection (`sequenceProtected`), and **Warding Charm** absorption (`wardingCharmsCount > 0` absorbs the hit, consumes 1 charm, sets immunity timer, and avoids health loss).
  - Unabsorbed damage decrements health, applies camera shake (`0.28` unless reduced motion), interrupts active hazard controllers (with a special exception so a self-steam tick does not cancel an in-progress `SteamRepairController` sequence), and dispatches `DAMAGE_PLAYER` to `gameReducer.js`.
- **Movement Slowdown (`MazeSceneEngine.js` lines 8931–8956, 11038–11041, 11932–11937):**
  - Currently triggered exclusively by `falling_water_tank`'s directional water surge (`surgeSpeedMultiplier: 0.62`, duration `1.8 s`), clamped to `[0.5, 1.0]`.
- **Enemy Interaction (Verified Indirect-Only):**
  - When a hazard transitions to triggered/active, `MazeSceneEngine` calls `this.emitSound(soundPos, soundRange, 0.55)` (`9.5 m` – `13.0 m` depending on hazard type). Clearing/interacting with hazards also emits `emitSound` when `emitSoundRange > 0`.
  - `EnemyAgent` investigates these sound events and avoids fallen hazard dynamic colliders registered in `maze.propColliders`.
  - **Enemies do NOT take damage from hazards and do NOT trigger dormant hazards.**

---

## 6. Dynamic Collision Pipeline (`propCollision.js` + `_syncHazardColliders`)

- `propCollision.js` maintains a cell-bucketed 2D spatial index (`OBB` and `circle` entries) with dynamic registration (`registerDynamicCollider`, `updateDynamicCollider`, `unregisterDynamicCollider`).
- When a hazard collapses or an interaction controller moves debris/furniture/pipes/machinery/ducts, `HazardAgent._syncColliderStates` updates its collider descriptors and increments the manager version.
- `MazeSceneEngine._syncHazardColliders({ allowPushOut: true })` syncs changed colliders into `this._propCollisionIndex`. If any collider newly enabled while the player is overlapping it, `resolveSafePushOut(...)` smoothly ejects the player to a valid walkable position without clipping into walls.
- **Step-Over Support:** `falling_pipes_fixtures` small/low pipes mark colliders with `traversable` / step-over height (`0.31 m`) and traversal slowdown (`0.78x`) when stepped over rather than carried.

---

## 7. The 10 Embodied Interaction Controllers

Every hazard type has a dedicated controller instantiated on `MazeSceneEngine` (lines 701–711), driving camera eye offsets, movement coupling/locking, `PlayerAnimator` upper/full-body pose weights, spatial audio, and live collider updates. They fall into **two architectural paradigms**:

| Paradigm | Controllers | Input & Gameplay Loop |
|---|---|---|
| **Free-Form Manipulation (Raycast + Carry/Drag)** | `CeilingRubbleController`, `RottenFurnitureController`, `FallingPipesController` | **Left-Click** raycasts target piece/obstacle to pick up (`0.64x` rubble, `0.62x/0.78x` pipe/fixture) or grip-push/drag (`0.44x` furniture; sprint disabled). **Right-Click** validates floor clearance and places carried item or releases grip. Surfaces crosshair hints via `centerCrosshairState.js` (suppressed when Flare Gun is equipped). |
| **Timed Staged Interaction (Commit-Threshold Sequences)** | `SteamRepairController` (`2.15 s`, saves partial progress), `ElectricalWiringController` (`1.95 s`, atomic commit `0.78`, detours around live tile), `FloorGrateController` (`2.15 s`, commit `0.80`), `WallCollapseController` (`2.70 s`, commit `0.86`), `FallingWaterTankController` (`2.75 s`, commit `0.86`), `FallingSuspendedMachineryController` (`2.85 s`, commit `0.86`, live OBB follow), `FallingVentilationDuctController` (`2.80 s`, commit `0.86`, 3-stage duct audio) | Triggered via **Left-Click / Primary Action** (`handlePrimaryAction` -> `hazardManager.interactWithHazard`). Positions player to validated standoff/approach anchor, plays procedural `PlayerAnimator` sequence, allows movement/damage interruption prior to commit threshold, then commits aftermath clearing or hazard deactivation atomically. |

---

## 8. Audio, Subtitles, Accessibility, UI & Persistence

- **Positional Audio & Subtitles (`HorrorAudioEngine.js` lines 2924–3010, 4569–4620; `audioSynthesis.js` lines 1772–2661):**
  - All cues synthesize in real time through Web Audio API nodes routed to `this.hazardAudioGain` (or `this.effectsGain`) with distance + wall-occlusion attenuation (`maxDistance = 18 m` for state cues, `14 m` for interactions).
  - `triggerHazardCue` covers both `warning` and `active` states for all 10 hazard types.
  - `triggerHazardInteractionCue` covers pickup, drop, push, tape repair, breaker throw, bolting, and clearing SFX.
  - `triggerDuctClearingStageCue` synthesizes 3 distinct stages (`brace`, `scrape_primary`, `scrape_sweep`) with active cleanup tracking (`stopDuctClearingCues`).
  - Every audible hazard cue emits a prioritized accessibility subtitle (`'hazard'` category).
- **Minimap (`src/game/mechanics/minimap.js` lines 606–642, 1044–1070):** Only **fog-of-war discovered** hazards render on the minimap — drawn as inverted orange warning triangles when active/armed and slate-gray when disabled.
- **High-Contrast Accessibility Outlines (`src/game/three/highContrastOutlines.js` lines 584–669):** Categorizes hazards into `hazardStructural` (red wireframes) and `hazardFloor` / `hazardElectrical` (amber wireframes).
- **Cloud Saves (`cloudSaveService.js` lines 239, 259; `cloudSaveRestoration.js` line 13):** Hazards are **NOT persisted** in save documents. `hazardRuntimeCooldowns` is explicitly stripped as transient state; hazards are deterministically regenerated from the run seed and level on restore.

---

## 9. Lifecycle Cleanup & Shared Resource Safety

- `MazeSceneEngine.dispose()` (lines 12274–12330) disposes `hazardManager` and all 10 interaction controllers, calling `stopDuctClearingCues({ immediate: true })` in `HorrorAudioEngine`.
- `disposeHazardMesh(root)` (`buildHazards.js` lines 12332–12565) nulls ~200 cached `userData` mesh/material references to break closure/GC retention cycles, traverses the subtree, and disposes ONLY geometries and materials where `!isSharedResource(res)` (`sharedResources.js`), guaranteeing pooled maze textures/materials/geometries remain intact across level transitions.
