# Web Hazards System — Complete Hazard Types & Behavior Specification

This document provides an exhaustive, source-verified inventory of all **10 hazard types** defined in `src/game/generation/hazardTypes.js`, `src/game/generation/hazardPlacement.js`, `src/game/three/HazardAgent.js`, `src/game/three/buildHazards.js`, and their 10 dedicated interaction controllers.

---

## Quick Comparison Matrix (All 10 Hazard Types)

| # | Exact ID (`HAZARD_TYPES`) | Display Name (`HAZARD_LABELS`) | Warn (s) | Active (s) | Damage | Sound Range (m) | Lifecycle Mode | Corridor-Sealing | Decoy Layer | Interaction Controller |
|---:|---|---|---:|---:|---:|---:|---|---|---|---|
| 1 | `ceiling_collapse` | Ceiling Collapse | `0.95` | `1.20` | `35` | `12.5` | 1-shot permanent collapse | Yes | `ceilingCollapseDecoys` | `CeilingRubbleController.js` |
| 2 | `rotten_furniture_collapse` | Rotten Furniture Collapse | `0.90` | `1.00` | `30` | `9.5` | 1-shot permanent collapse | Yes | **None** *(blends with static furniture props)* | `RottenFurnitureController.js` |
| 3 | `falling_pipes_fixtures` | Falling Pipes & Fixtures | `1.20` | `1.00` | `30` | `11.0` | 1-shot permanent collapse | No *(step-over 0.31m)* | `fallingPipesDecoys` | `FallingPipesController.js` |
| 4 | `steam_pipe_burst` | Steam Pipe Burst | `1.20` | `1.00`* | `30` | `11.0` | **Persistent Active** until repaired | Yes | `steamPipeDecoys` | `SteamRepairController.js` |
| 5 | `exposed_electrical_wiring` | Exposed Electrical Wiring | `1.30` | `0.90`* | `30` | `9.5` | **Persistent Active** until breaker thrown | Yes | `electricalWiringDecoys` | `ElectricalWiringController.js` |
| 6 | `collapsing_floor_grate` | Collapsing Floor Grate | `1.05` | `0.95` | `30` | `11.0` | 1-shot permanent collapse *(floor pit)* | No | `floorGrateDecoys` *(uses cutouts)* | `FloorGrateController.js` |
| 7 | `wall_collapse` | Wall Collapse | `1.40` | `0.95` | `35` | `12.5` | 1-shot permanent collapse | No | `wallCollapseDecoys` | `WallCollapseController.js` |
| 8 | `falling_water_tank` | Falling Water Tank | `1.45` | `1.35` | `30` | `12.5` | 1-shot + **0.62x surge slowdown (1.8s)** | No | `waterTankDecoys` *(animated)* | `FallingWaterTankController.js` |
| 9 | `falling_suspended_machinery` | Falling Suspended Machinery | `1.50` | `1.05` | `40` | `13.0` | 1-shot permanent collapse *(2-phase swing/crash)* | No | `suspendedMachineryDecoys` | `FallingSuspendedMachineryController.js` |
| 10 | `ventilation_duct_collapse` | Ventilation Duct Collapse | `1.40` | `1.00` | `35` | `12.0` | 1-shot permanent collapse | No | `ventilationDuctDecoys` | `FallingVentilationDuctController.js` |

*\*For `steam_pipe_burst` and `exposed_electrical_wiring`, `activeDuration` (`1.00s` / `0.90s`) controls the ramp-up/burst visual progression to full steady-state intensity; the hazard does **not** transition to `DISABLED` automatically and stays persistently `ACTIVE` until repaired/neutralized.*

---

## Shared Rules Across All 10 Hazards

- **Progression (`levelProgression.js`):** All 10 types are part of the Adventure Mode pool. Level 1–3 selects 2 types, scaling up to all 10 types by Level 31+ (`2 -> 3 -> 4 -> 5 -> 6 -> 7 -> 8 -> 9 -> 10`), with per-type counts scaling from `2` (L1–9) to `6` (L40+), capped at `60` total hazards and `35%` walkable occupancy.
- **Sandbox Availability (`sandboxConfig.js`):** All 10 types can be individually toggled on/off, assigned quantity `0–12` (total category cap `40`), assigned any of 9 placement preferences, or manually placed via `ManualGridEditorModal`.
- **Cooldown / Reset Behavior:** **No hazard uses an automatic re-arm cooldown.** Once triggered, 8 types collapse permanently (`isPermanentlyCollapsed = true`, `state = DISABLED`), while `steam_pipe_burst` and `exposed_electrical_wiring` stay persistently `ACTIVE` until neutralized. All hazards only reset when `HazardManager.resetHazardStates()` is called (e.g., level restart / run reset).
- **Enemy Interaction:** None of the 10 hazards damage enemies or trigger for enemies. Triggering or clearing a hazard emits a spatial `emitSound` event that attracts nearby enemies, and enabled dynamic colliders obstruct enemy pathing via `maze.propColliders`.
- **Warding Charm & Immunity:** Every hazard hit passes through `MazeSceneEngine.applyDamage`, meaning active `damageImmunityTimer` prevents multi-frame burst hits and a Warding Charm absorbs the hit completely.

---

## Detailed Specifications (1–10)

### 1. Ceiling Collapse
- **Exact Identifier & Display Name:** `HAZARD_TYPES.CEILING_COLLAPSE` (`'ceiling_collapse'`) — `"Ceiling Collapse"`.
- **Gameplay Purpose:** Overhead structural crush trap that seals a corridor with fallen concrete slabs, forcing the player to either detour or physically pick up and relocate debris pieces.
- **Spawn & Placement Rules:** Requires walkable corridor/room cell with valid ceiling soffit clearance (`ceilingSoffitY`) and adjacent wall alignment (`wallSide`, `corridorAxis`, `collapseYaw`). Classified as corridor-sealing (`minBfsDistanceBlockingPair: 3`).
- **Activation & Triggering Conditions:** Triggers from `IDLE -> WARNING` when player capsule enters/projects into proximity window with unobstructed wall LOS (`hazardProximity.js`).
- **Player Detection / Proximity Shape:** Oriented bounding box (`obb`) centered at `dangerWorldPos` with `collapseYaw`, `[-dangerHalfW, +dangerHalfW]`, `[dangerMinLocalZ, dangerMaxLocalZ]`.
- **Damage & Gameplay Effects:** `35` HP during active impact window; spawns blocking fallen slab colliders (`isPermanentlyCollapsed = true`).
- **Visual Representation & Animations:** Cracked ceiling soffit patch + overhead cavity + hanging rebar; `WARNING` drops warning pebbles & widens cracks; `ACTIVE` drops heavy slabs + dust cloud; `DISABLED` shows settled rubble slabs & open ceiling hole. High-contrast outline: `hazardStructural` (red).
- **Audio Behavior:** `triggerHazardCue(..., 'ceiling_collapse', 'warning'|'active')` (groaning concrete crack -> heavy thunderous slab crash), `activationSoundRange: 12.5m`; interaction pickup/drop cues via `triggerHazardInteractionCue`.
- **Timing, Cooldown & Duration:** `warningDuration: 0.95s`, `activeDuration: 1.20s`, no cooldown (1-shot permanent collapse).
- **Collision & Interaction Behavior:** Fallen rubble registers dynamic OBB colliders. `CeilingRubbleController.js` allows **Left-Click** raycast pickup & two-handed carry (`0.64x` move speed, sprint disabled) of individual slabs/fragments and **Right-Click** validated floor placement (checks wall/prop/hiding clearance).
- **Level Progression / Difficulty Dependencies:** Eligible from Level 1 via deterministic selection stream.
- **Adventure & Sandbox Availability:** Both Adventure Mode and Developer Sandbox (includes decoy layer `ceilingCollapseDecoys`).
- **System Dependencies:** `hazardPlacement`, `HazardAgent`, `HazardManager`, `hazardProximity`, `buildHazards`, `CeilingRubbleController`, `propCollision`, `CameraRig`, `PlayerAnimator`, `centerCrosshairState`, `HorrorAudioEngine`, `audioSynthesis`, `buildMazeCeiling`.

---

### 2. Rotten Furniture Collapse
- **Exact Identifier & Display Name:** `HAZARD_TYPES.ROTTEN_FURNITURE_COLLAPSE` (`'rotten_furniture_collapse'`) — `"Rotten Furniture Collapse"`.
- **Gameplay Purpose:** Wall-mounted decayed shelving/desk ambush that topples across a narrow corridor, crushing distracted players and creating a heavy movable barricade.
- **Spawn & Placement Rules:** Requires an adjacent solid wall anchor (`wallSide`, `wallYaw`) with sufficient open floor clearance across the collapse footprint. Classified as corridor-sealing.
- **Activation & Triggering Conditions:** Triggers `IDLE -> WARNING` via capsule-aware proximity + wall LOS.
- **Player Detection / Proximity Shape:** `obb` anchored at `cellWorldPos` rotated by `wallYaw` with `[dangerMinLocalX, dangerMaxLocalX]` and `[-dangerHalfD, +dangerHalfD]`.
- **Damage & Gameplay Effects:** `30` HP during topple impact; permanently blocks corridor with fallen furniture OBB collider until pushed/dragged aside.
- **Visual Representation & Animations:** Wall-anchored leaning industrial desk/storage shelf with buckled leg, ajar door, strained strap, and loose cargo. `WARNING` shudders & sheds splinters; `ACTIVE` topples forward scattering cargo & dust; `DISABLED` rests toppled on floor. High-contrast outline: `hazardStructural` (red).
- **Audio Behavior:** `triggerHazardCue(..., 'rotten_furniture_collapse', 'warning'|'active')` (creaking wood/metal -> heavy splintering crash), `activationSoundRange: 9.5m`; wood/metal scrape & grip SFX on handling.
- **Timing, Cooldown & Duration:** `warningDuration: 0.90s`, `activeDuration: 1.00s`, no cooldown (1-shot permanent collapse).
- **Collision & Interaction Behavior:** Dormant furniture has a narrow wall-side collider; collapsed furniture expands to block corridor. `RottenFurnitureController.js` lets player **Left-Click** to take a two-handed grip and perform coupled WASD push/drag (`0.44x` speed, sprint disabled) with live OBB collision validation, and **Right-Click** to release.
- **Level Progression / Difficulty Dependencies:** Eligible from Level 1.
- **Adventure & Sandbox Availability:** Both Adventure and Sandbox. **Noteworthy Web Implementation Detail:** This is the **ONLY** hazard type without a dedicated decoy layer in `DECOY_LAYER_KEYS`; it camouflages naturally among static environmental furniture props (`buildEnvironmentalProps.js`).
- **System Dependencies:** `hazardPlacement`, `HazardAgent`, `HazardManager`, `hazardProximity`, `buildHazards`, `RottenFurnitureController`, `propCollision`, `CameraRig`, `PlayerAnimator`, `centerCrosshairState`, `HorrorAudioEngine`, `audioSynthesis`, `buildEnvironmentalProps`.

---

### 3. Falling Pipes & Fixtures
- **Exact Identifier & Display Name:** `HAZARD_TYPES.FALLING_PIPES_FIXTURES` (`'falling_pipes_fixtures'`) — `"Falling Pipes & Fixtures"`.
- **Gameplay Purpose:** Overhead utility pipe or lighting fixture drop that damages on impact and leaves a physical obstacle the player can either step slowly over or pick up and move out of the way.
- **Spawn & Placement Rules:** Ceiling-mounted spanning or offset in corridor/room cells (`pipeYaw`, ceiling remnant mount). Not corridor-sealing because fallen pipes remain step-over traversable (`0.31m`).
- **Activation & Triggering Conditions:** Triggers `IDLE -> WARNING` via capsule-aware proximity + wall LOS.
- **Player Detection / Proximity Shape:** `obb` centered at `dangerWorldPos` rotated by `pipeYaw` with `[-dangerHalfW, +dangerHalfW]` and `[-dangerHalfD, +dangerHalfD]`.
- **Damage & Gameplay Effects:** `30` HP on impact; aftermath pipe collider supports step-over traversal (`stepOverHeight: 0.31m`, traversal speed `0.78x`) or manual relocation.
- **Visual Representation & Animations:** Overhead pipe/fixture suspended on strained left/right hanger rods; `WARNING` vibrates rods and drops paint/rust flakes; `ACTIVE` snaps hangers and slams pipe to floor with dust burst; `DISABLED` lies on floor. High-contrast outline: `hazardStructural` (red).
- **Audio Behavior:** `triggerHazardCue(..., 'falling_pipes_fixtures', 'warning'|'active')` (metallic groaning pings -> resonant metallic clatter), `activationSoundRange: 11.0m`; metallic pickup/drop cues on carry.
- **Timing, Cooldown & Duration:** `warningDuration: 1.20s`, `activeDuration: 1.00s`, no cooldown (1-shot permanent collapse).
- **Collision & Interaction Behavior:** Fallen pipe registers a traversable dynamic OBB collider. `FallingPipesController.js` supports **Left-Click** raycast pickup & carry (`0.62x` speed for heavy pipe, `0.78x` for smaller fixture; sprint disabled) and **Right-Click** validated placement.
- **Level Progression / Difficulty Dependencies:** Eligible from Level 1.
- **Adventure & Sandbox Availability:** Both Adventure and Sandbox (decoy layer: `fallingPipesDecoys`).
- **System Dependencies:** `hazardPlacement`, `HazardAgent`, `HazardManager`, `hazardProximity`, `buildHazards`, `FallingPipesController`, `propCollision`, `CameraRig`, `PlayerAnimator`, `centerCrosshairState`, `HorrorAudioEngine`, `audioSynthesis`.

---

### 4. Steam Pipe Burst
- **Exact Identifier & Display Name:** `HAZARD_TYPES.STEAM_PIPE_BURST` (`'steam_pipe_burst'`) — `"Steam Pipe Burst"`.
- **Gameplay Purpose:** Persistent scalding-steam corridor denial trap that forces players to either route around it or perform an exposed timed tape-patch repair from just outside the steam jet.
- **Spawn & Placement Rules:** Supports both wall-mounted (`mountType: 'wall'`) and ceiling-mounted (`mountType: 'ceiling'`) industrial pipes with rupture flange and valve wheel. Classified as corridor-sealing.
- **Activation & Triggering Conditions:** Triggers `IDLE -> WARNING -> ACTIVE` via proximity + LOS. **Remains persistently `ACTIVE` indefinitely** until repaired.
- **Player Detection / Proximity Shape:** `obb` centered at `cellWorldPos` rotated by `steamYaw` using `steamDangerCenterLocalX`, `steamDangerHalfW + playerFootprintPad`, and `[steamDangerMinLocalZ, steamDangerMaxLocalZ]`.
- **Damage & Gameplay Effects:** `30` HP recurring damage on contact with the active plume (rate-limited by `MazeSceneEngine.damageImmunityTimer`). No movement slowdown.
- **Visual Representation & Animations:** Pressurized pipe with union plates, gasket ring, valve wheel, condensation droplets, and volumetric multi-lobe steam cloud; `WARNING` hisses condensation; `ACTIVE` blasts dense billowing steam plume; `DISABLED` shows clamped & tape-wrapped repair patch (`repairPatchGroup`, `tapeWrapBandMeshes`). High-contrast outline: `hazardStructural` (red).
- **Audio Behavior:** `triggerHazardCue(..., 'steam_pipe_burst', 'warning'|'active')` (pressurized whine -> loud sustained steam roar), `activationSoundRange: 11.0m`; tape-wrap/seal SFX on repair.
- **Timing, Cooldown & Duration:** `warningDuration: 1.20s`, `activeDuration: 1.00s` (plume ramp), persistent until repaired. Repair duration: **`2.15s`** (`SteamRepairController.js`).
- **Collision & Interaction Behavior:** Pipe fixture has wall-side collider; steam plume itself is non-solid lethal volume. `SteamRepairController.js` positions player at a safe standoff outside the plume to wrap industrial tape around the rupture. **Unique Persistence Behavior:** If interrupted by movement or enemy damage, **partial `repairProgress` is preserved** on `mesh.userData.repairProgress` and resumes faster on the next attempt; self-steam ticks during repair are explicitly exempted from interrupting repair (`MazeSceneEngine.js` lines 8786–8797).
- **Level Progression / Difficulty Dependencies:** Eligible from Level 1.
- **Adventure & Sandbox Availability:** Both Adventure and Sandbox (decoy layer: `steamPipeDecoys`).
- **System Dependencies:** `hazardPlacement`, `HazardAgent`, `HazardManager`, `hazardProximity`, `buildHazards`, `SteamRepairController`, `propCollision`, `PlayerAnimator`, `HorrorAudioEngine`, `audioSynthesis`.

---

### 5. Exposed Electrical Wiring
- **Exact Identifier & Display Name:** `HAZARD_TYPES.EXPOSED_ELECTRICAL_WIRING` (`'exposed_electrical_wiring'`) — `"Exposed Electrical Wiring"`.
- **Gameplay Purpose:** Persistent electrified floor/corridor area denial hazard that must be neutralized by navigating around the live zone to throw a wall-mounted breaker lever.
- **Spawn & Placement Rules:** Supports wall-mounted (`mountType: 'wall'`) and ceiling-mounted (`mountType: 'ceiling'`) severed cable bundles paired with a junction box & breaker lever positioned safely adjacent to the live discharge tile. Classified as corridor-sealing.
- **Activation & Triggering Conditions:** Triggers `IDLE -> WARNING -> ACTIVE` via proximity + LOS. **Remains persistently `ACTIVE` indefinitely** until breaker is thrown.
- **Player Detection / Proximity Shape:** Rounded `obb` (`cornerRadius: electricalBoundaryTolerance`) centered at `cellWorldPos` (aligned to `wallYaw` for wall mounts, `0` for ceiling mounts).
- **Damage & Gameplay Effects:** `30` HP recurring electrocution damage whenever player footprint intersects live zone (gated by `damageImmunityTimer`).
- **Visual Representation & Animations:** Exposed copper cables, cracked insulation, animated crackling electric arc bolts (`arcBolts`), flying spark particles (`sparkMeshes`), flickering discharge glow (`glowMesh`), and junction box with hinged door & breaker lever (`breakerHandleGroup`). High-contrast outline: `hazardElectrical` (amber).
- **Audio Behavior:** `triggerHazardCue(..., 'exposed_electrical_wiring', 'warning'|'active')` (60Hz electrical buzz/snap -> crackling high-voltage arcs), `activationSoundRange: 9.5m`; heavy breaker clunk on neutralization.
- **Timing, Cooldown & Duration:** `warningDuration: 1.30s`, `activeDuration: 0.90s` (discharge ramp), persistent until neutralized. Neutralization duration: **`1.95s`**, atomic commit at progress **`0.78`** (`ElectricalWiringController.js`).
- **Collision & Interaction Behavior:** Junction box has compact wall collider. `ElectricalWiringController.js` calculates a safe **perimeter detour path** around the electrified tile to bring the player to the breaker box, opens the door, and throws the lever. Interrupting before `0.78` reverts the lever; completing disables arcs/sparks permanently (`state = DISABLED`).
- **Level Progression / Difficulty Dependencies:** Eligible from Level 1.
- **Adventure & Sandbox Availability:** Both Adventure and Sandbox (decoy layer: `electricalWiringDecoys`).
- **System Dependencies:** `hazardPlacement`, `HazardAgent`, `HazardManager`, `hazardProximity`, `buildHazards`, `ElectricalWiringController`, `propCollision`, `PlayerAnimator`, `HorrorAudioEngine`, `audioSynthesis`, `buildCeilingElectrical`.

---

### 6. Collapsing Floor Grate
- **Exact Identifier & Display Name:** `HAZARD_TYPES.COLLAPSING_FLOOR_GRATE` (`'collapsing_floor_grate'`) — `"Collapsing Floor Grate"`.
- **Gameplay Purpose:** Recessed industrial trench trap whose hinged grate leaves collapse into a sub-floor pit, damaging unwary players and creating an open pit hazard until secured with a bolted steel trench cover.
- **Spawn & Placement Rules:** Requires walkable floor cell with clearance from elevators and walls. **Requires subtractive floor/plinth cutout** computed by `resolveFloorGrateCutouts(...)` in `buildMazeMeshes.js` so the recessed shaft is genuinely cut below floor elevation `y = 0`.
- **Activation & Triggering Conditions:** Triggers `IDLE -> WARNING -> ACTIVE` via proximity + LOS.
- **Player Detection / Proximity Shape:** `obb` centered at `dangerWorldPos` rotated by `grateYaw` with `halfW = pitInnerHalfW + 0.04`, `halfD = pitInnerHalfD + 0.04`.
- **Damage & Gameplay Effects:** `30` HP during collapse active window; open collapsed pit acts as an impassable dynamic collider until bridged/secured.
- **Visual Representation & Animations:** Recessed dark pit shaft, sub-floor pipes, raised curb, left/right hinged grate leaves, bolts, and broken stubs. `WARNING` rattles bolts & drops fragments; `ACTIVE` swings grate leaves downward into pit with dust plume; `DISABLED` shows open pit until `FloorGrateController` reveals `securedCoverGroup` (bolted cover plate). High-contrast outline: `hazardFloor` (amber).
- **Audio Behavior:** `triggerHazardCue(..., 'collapsing_floor_grate', 'warning'|'active')` (creaking iron grate bolts -> metallic clang/collapse into pit), `activationSoundRange: 11.0m`; metallic clank & bolting SFX on securing.
- **Timing, Cooldown & Duration:** `warningDuration: 1.05s`, `activeDuration: 0.95s`, no cooldown (1-shot permanent collapse). Securing duration: **`2.15s`**, atomic commit at **`0.80`** (`FloorGrateController.js`).
- **Collision & Interaction Behavior:** Collapsed pit enables pit OBB collider blocking traversal; `FloorGrateController.js` crouches player at the curb edge (`getFirstPersonEyeOffsetY`), seats and bolts the trench cover plate, and clears the blocking pit collider upon commit (`0.80`).
- **Level Progression / Difficulty Dependencies:** Eligible from Level 1.
- **Adventure & Sandbox Availability:** Both Adventure and Sandbox (decoy layer: `floorGrateDecoys`, which also registers subtractive floor cutouts).
- **System Dependencies:** `hazardPlacement`, `HazardAgent`, `HazardManager`, `hazardProximity`, `buildHazards` (`resolveFloorGrateCutouts`), `buildMazeMeshes`, `FloorGrateController`, `propCollision`, `PlayerAnimator`, `HorrorAudioEngine`, `audioSynthesis`.

---

### 7. Wall Collapse
- **Exact Identifier & Display Name:** `HAZARD_TYPES.WALL_COLLAPSE` (`'wall_collapse'`) — `"Wall Collapse"`.
- **Gameplay Purpose:** Failing masonry wall section that blasts fractured concrete slabs outward into the corridor, dealing high crush damage and leaving a multi-OBB masonry rubble pile.
- **Spawn & Placement Rules:** Requires a solid structural wall face adjacent to a walkable corridor cell (`wallYaw`, `wallSide`) with sufficient corridor breadth for outward debris scatter.
- **Activation & Triggering Conditions:** Triggers `IDLE -> WARNING -> ACTIVE` via proximity + LOS.
- **Player Detection / Proximity Shape:** `obb` anchored at `cellWorldPos` rotated by `wallYaw` (`halfW = dangerHalfW + 0.04`, `[dangerMinLocalZ - 0.04, dangerMaxLocalZ + 0.04]`).
- **Damage & Gameplay Effects:** `35` HP during outward collapse blast; aftermath registers a **3-OBB masonry debris cluster** obstructing the corridor side.
- **Visual Representation & Animations:** Wall cavity recessed behind bulging cracked slabs & exposed rebar; `WARNING` cracks widen and drop mortar chunks; `ACTIVE` blasts slabs outward onto floor with dust clouds; `DISABLED` shows gaping wall cavity & fallen masonry mound. High-contrast outline: `hazardStructural` (red).
- **Audio Behavior:** `triggerHazardCue(..., 'wall_collapse', 'warning'|'active')` (deep structural grinding -> explosive masonry crumble), `activationSoundRange: 12.5m`; heavy stone clearing cues on interaction.
- **Timing, Cooldown & Duration:** `warningDuration: 1.40s`, `activeDuration: 0.95s`, no cooldown (1-shot permanent collapse). Clearing duration: **`2.70s`**, atomic commit at **`0.86`** (`WallCollapseController.js`).
- **Collision & Interaction Behavior:** 3-OBB aftermath cluster blocks passage until cleared. `WallCollapseController.js` executes a 2-cycle lift/stow + rubble sweep animation from a validated clear stance (`getFirstPersonEyeOffsetY`), smoothly shrinking/repositioning rubble meshes (`wallClearProgress`) and clearing aftermath colliders at `0.86`.
- **Level Progression / Difficulty Dependencies:** Eligible from Level 1.
- **Adventure & Sandbox Availability:** Both Adventure and Sandbox (decoy layer: `wallCollapseDecoys`).
- **System Dependencies:** `hazardPlacement`, `HazardAgent`, `HazardManager`, `hazardProximity`, `buildHazards`, `WallCollapseController`, `propCollision`, `PlayerAnimator`, `HorrorAudioEngine`, `audioSynthesis`, `buildStructuralDeterioration`.

---

### 8. Falling Water Tank
- **Exact Identifier & Display Name:** `HAZARD_TYPES.FALLING_WATER_TANK` (`'falling_water_tank'`) — `"Falling Water Tank"`.
- **Gameplay Purpose:** Elevated rusted industrial water tank that shears off its wall brackets, crushing the impact zone AND unleashing a directional flood surge down the corridor that slows player movement.
- **Spawn & Placement Rules:** Requires solid wall support (`wallBraceGroup`) plus clear downstream corridor direction (`flowDir`) for the directional surge zone (`surgeLength`, `surgeHalfWidth`).
- **Activation & Triggering Conditions:** Triggers `IDLE -> WARNING -> ACTIVE` via proximity + LOS.
- **Player Detection / Proximity Shape:** **Compound `union` shape:** Impact `circle` (`center: dangerWorldPos, radius: dangerRadius`) **UNION** directional surge `obb` oriented along `flowYaw = atan2(flowDir.x, flowDir.z)`, `[-surgeHalfWidth, +surgeHalfWidth]`, `[-0.62, surgeLength]`.
- **Damage & Gameplay Effects:** `30` HP in impact zone, **PLUS directional water surge slowdown** (`surgeStartProgress: 0.28`, `surgeSpeedMultiplier: 0.62`, `surgeSlowdownDuration: 1.8s`, delivered via `HazardAgent.lastMovementEffect` -> `MazeSceneEngine.applyHazardSlowdown`).
- **Visual Representation & Animations:** Wall-braced cylindrical tank with strained metal straps, seam leak, dripping droplets/streams (`leakDrops`, `leakStreams`), impact debris, animated surge water sheet + crest + spray + persistent floor puddle (`surgeSheetMesh`, `crestMesh`, `sprayMeshes`, `puddleMesh`). High-contrast outline: `hazardStructural` (red).
- **Audio Behavior:** `triggerHazardCue(..., 'falling_water_tank', 'warning'|'active')` (creaking straps/gurgling -> heavy metallic tank rupture + rushing water surge), `activationSoundRange: 12.5m`; tank shove SFX on clearing.
- **Timing, Cooldown & Duration:** `warningDuration: 1.45s`, `activeDuration: 1.35s`, no cooldown (1-shot permanent collapse). Clearing duration: **`2.75s`**, atomic commit at **`0.86`** (`FallingWaterTankController.js`).
- **Collision & Interaction Behavior:** Fallen tank registers an OBB collider blocking the corridor. `FallingWaterTankController.js` validates an approach side (`waterTankApproachDir`) and runs a brace/heave/reposition/shove sequence that pushes the fallen tank flush against the wall (`waterTankClearProgress`), freeing the corridor upon commit (`0.86`).
- **Level Progression / Difficulty Dependencies:** Eligible from Level 1.
- **Adventure & Sandbox Availability:** Both Adventure and Sandbox (includes **animated** decoy layer `waterTankDecoys`, ticked every frame in `MazeSceneEngine.js` line 12017 via `stepWaterTankDecoys`).
- **System Dependencies:** `hazardPlacement`, `HazardAgent`, `HazardManager`, `hazardProximity`, `buildHazards`, `FallingWaterTankController`, `propCollision`, `PlayerAnimator`, `HorrorAudioEngine`, `audioSynthesis`.

---

### 9. Falling Suspended Machinery
- **Exact Identifier & Display Name:** `HAZARD_TYPES.FALLING_SUSPENDED_MACHINERY` (`'falling_suspended_machinery'`) — `"Falling Suspended Machinery"`.
- **Gameplay Purpose:** Highest-damage overhead gantry hoist trap (`40` HP) whose suspended heavy motor/press swings and crashes down across the corridor, requiring a heavy heave/follow-step clearing effort.
- **Spawn & Placement Rules:** Requires overhead gantry/hanger clearance and corridor span (`machineryYaw`, `originWorldPos`, `dangerWorldPos`, `fallenMachineryWorldPos`).
- **Activation & Triggering Conditions:** Triggers `IDLE -> WARNING -> ACTIVE` via proximity + LOS.
- **Player Detection / Proximity Shape:** Two-phase `obb` spanning `originWorldPos`, `dangerWorldPos` (discharge swing zone), and `fallenMachineryWorldPos` (crash landing zone) rotated by `machineryYaw`.
- **Damage & Gameplay Effects:** **`40` HP (highest hazard damage in the game)** across the two-phase swing/crash envelope; aftermath drops a heavy blocking machinery chassis OBB collider.
- **Visual Representation & Animations:** Ceiling gantry rail, trolley, wall brackets, front/rear steel hoist cables (`rearCable`, `frontCable` + snapped stubs), pivoted heavy industrial machinery block (`machinePivotGroup`, `machineBodyGroup`). `WARNING` drops warning bolts & dust while cables strain; `ACTIVE` snaps cables sequentially causing a realistic pendulum swing & floor impact; `DISABLED` rests crashed on floor. High-contrast outline: `hazardStructural` (red).
- **Audio Behavior:** `triggerHazardCue(..., 'falling_suspended_machinery', 'warning'|'active')` (high-tension cable ping/groan -> deafening industrial steel slam), `activationSoundRange: 13.0m` (**loudest hazard** — attracts enemies from farthest away); heavy heave/scrape SFX on clearing.
- **Timing, Cooldown & Duration:** `warningDuration: 1.50s` (**longest warning telegraph**), `activeDuration: 1.05s`, no cooldown (1-shot permanent collapse). Clearing duration: **`2.85s`** (**longest clearing interaction**), atomic commit at **`0.86`** (`FallingSuspendedMachineryController.js`).
- **Collision & Interaction Behavior:** Crashed machinery registers dynamic OBB collider. `FallingSuspendedMachineryController.js` performs a deep crouch/brace/heave sequence with **live coupled player follow-step and live OBB collider tracking** throughout the push so the chassis slides cleanly out of the navigable corridor (`machineryClearProgress`, commit at `0.86`).
- **Level Progression / Difficulty Dependencies:** Eligible from Level 1.
- **Adventure & Sandbox Availability:** Both Adventure and Sandbox (decoy layer: `suspendedMachineryDecoys`).
- **System Dependencies:** `hazardPlacement`, `HazardAgent`, `HazardManager`, `hazardProximity`, `buildHazards`, `FallingSuspendedMachineryController`, `propCollision`, `PlayerAnimator`, `HorrorAudioEngine`, `audioSynthesis`.

---

### 10. Ventilation Duct Collapse
- **Exact Identifier & Display Name:** `HAZARD_TYPES.VENTILATION_DUCT_COLLAPSE` (`'ventilation_duct_collapse'`) — `"Ventilation Duct Collapse"`.
- **Gameplay Purpose:** Overhead galvanized sheet-metal HVAC trunk drop that crashes across a corridor and requires a validated sweep-path clearing maneuver with staged spatial audio cues.
- **Spawn & Placement Rules:** Requires ceiling rig/bulkhead alignment (`ductYaw`, `ceilingRigGroup`, `wallBulkheadGroup`) and clear corridor span.
- **Activation & Triggering Conditions:** Triggers `IDLE -> WARNING -> ACTIVE` via proximity + LOS.
- **Player Detection / Proximity Shape:** `obb` covering the duct drop envelope rotated by `ductYaw`.
- **Damage & Gameplay Effects:** `35` HP during drop impact; aftermath leaves a long sheet-metal duct trunk blocking the corridor.
- **Visual Representation & Animations:** Ceiling-mounted HVAC duct trunk on front/rear threaded hangers with wall bulkhead collar; `WARNING` rattles loose screws (`warnScrewMeshes`) & sheds dust; `ACTIVE` tears front/rear hangers and pivots/slams duct trunk to floor with impact dust; `DISABLED` lies across floor. High-contrast outline: `hazardStructural` (red).
- **Audio Behavior:** `triggerHazardCue(..., 'ventilation_duct_collapse', 'warning'|'active')` (tinny screw pings & sheet-metal groan -> hollow metallic duct crash), `activationSoundRange: 12.0m`. **Unique Staged Clearing Audio:** `FallingVentilationDuctController` invokes `HorrorAudioEngine.onDuctClearingStage(stage, worldPos)` (`triggerDuctClearingStageCue` in `audioSynthesis.js`) for 3 distinct stages (`'brace'`, `'scrape_primary'`, `'scrape_sweep'`), cleaned up immediately on interrupt/dispose via `stopDuctClearingCues`.
- **Timing, Cooldown & Duration:** `warningDuration: 1.40s`, `activeDuration: 1.00s`, no cooldown (1-shot permanent collapse). Clearing duration: **`2.80s`**, atomic commit at **`0.86`** (`FallingVentilationDuctController.js`).
- **Collision & Interaction Behavior:** Fallen trunk registers dynamic OBB collider. `FallingVentilationDuctController.js` validates the physical sweep arc clearance against walls/props, crouches/heaves and sweeps the long sheet-metal trunk clear of the walkway (`ductClearProgress`), committing at `0.86`.
- **Level Progression / Difficulty Dependencies:** Eligible from Level 1.
- **Adventure & Sandbox Availability:** Both Adventure and Sandbox (decoy layer: `ventilationDuctDecoys`).
- **System Dependencies:** `hazardPlacement`, `HazardAgent`, `HazardManager`, `hazardProximity`, `buildHazards`, `FallingVentilationDuctController`, `propCollision`, `PlayerAnimator`, `HorrorAudioEngine` (`onDuctClearingStage`/`stopDuctClearingCues`), `audioSynthesis` (`triggerDuctClearingStageCue`), `buildCeilingVents`.

---

## Verified Quirks, Edge Cases & Incomplete/Unsupported Behavior

1. **No Decoy Layer for `rotten_furniture_collapse`:** Only 9 decoy layers exist in `DECOY_LAYER_KEYS` (`buildHazards.js`). This is intentional because static environmental furniture (`desk_broken`, `storage_shelf`, etc.) already fills that visual silhouette.
2. **No Automatic Re-Arm / Cooldown System:** Although `cloudSaveService.js` line 259 still lists `'hazardRuntimeCooldowns'` in its stripped transient state keys, current runtime `HazardAgent.js` has **zero automatic re-arm cooldowns** (8 hazards are 1-shot permanent collapses; 2 hazards are persistent active until neutralized).
3. **No Enemy Damage from Hazards:** Verified across `EnemyAgent.js`, `EnemyManager.js`, `HazardAgent.js`, and `MazeSceneEngine.js` — hazards never damage or trigger for enemies.
4. **No Cloud Save Persistence of Hazard Runtime States:** Verified in `cloudSaveService.js` (line 239) and `cloudSaveRestoration.js` (line 13) — saving and restoring a run regenerates all hazards deterministically in their initial `IDLE` state from the level seed.
5. **Flare Gun Suppresses Free-Form Hazard Crosshair Hints:** Verified in `centerCrosshairState.js` — while the Flare Gun is equipped, Left-Click fires the flare rather than picking up rubble/furniture/pipes; players must scroll to Empty Hands (though `HowToPlayContent.jsx` notes auto-holster on direct hazard interactions).
