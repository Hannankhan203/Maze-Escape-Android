# THE ABYSS — Environmental Props Master Technical Reference (Web Source of Truth)

> **Purpose:** Authoritative technical specification of all **22 environmental props and environmental object systems** in the THE ABYSS web version (`three@^0.187.0`), prepared strictly as a read-only reference for the upcoming Android implementation. All constants, dimensions, hex colors, PBR material values, placement rules, collision shapes, animation profiles, shader uniforms, and lifecycle hooks below are verified directly from the verbatim web source files copied into `docs/environmental-props-reference/source/`.

---

## 1. Authoritative 22-Item Scope & Classification

The web codebase defines the authoritative catalog of **22 environmental props / environmental objects** in `src/game/sandbox/sandboxConfig.js` (`ENVIRONMENTAL_OBJECT_TYPES`), spanning three functional groups:

| # | Identifier (`ENVIRONMENTAL_OBJECT_TYPES`) | Group | Primary Web Source File(s) |
|---|---|---|---|
| 1 | `desk_broken` | Group A: Core Floor/Wall Props | `environmentalPropPlacement.js`, `buildEnvironmentalProps.js`, `EnvironmentalFurnitureController.js` |
| 2 | `chair_broken` | Group A: Core Floor/Wall Props | `environmentalPropPlacement.js`, `buildEnvironmentalProps.js`, `EnvironmentalFurnitureController.js` |
| 3 | `chair_overturned` | Group A: Core Floor/Wall Props | `environmentalPropPlacement.js`, `buildEnvironmentalProps.js`, `EnvironmentalFurnitureController.js` |
| 4 | `filing_cabinet` | Group A: Core Floor/Wall Props | `environmentalPropPlacement.js`, `buildEnvironmentalProps.js`, `EnvironmentalFurnitureController.js` |
| 5 | `filing_cabinet_overturned` | Group A: Core Floor/Wall Props | `environmentalPropPlacement.js`, `buildEnvironmentalProps.js` |
| 6 | `storage_locker` | Group A: Core Floor/Wall Props | `environmentalPropPlacement.js`, `buildEnvironmentalProps.js`, `EnvironmentalFurnitureController.js` |
| 7 | `storage_shelf` | Group A: Core Floor/Wall Props | `environmentalPropPlacement.js`, `buildEnvironmentalProps.js`, `EnvironmentalFurnitureController.js` |
| 8 | `industrial_barrel` | Group A: Core Floor/Wall Props | `environmentalPropPlacement.js`, `buildEnvironmentalProps.js`, `EnvironmentalFurnitureController.js` |
| 9 | `wooden_crate` | Group A: Core Floor/Wall Props | `environmentalPropPlacement.js`, `buildEnvironmentalProps.js` |
| 10 | `toolbox` | Group A: Core Floor/Wall Props | `environmentalPropPlacement.js`, `buildEnvironmentalProps.js` |
| 11 | `electrical_panel` | Group A: Core Floor/Wall Props | `environmentalPropPlacement.js`, `buildEnvironmentalProps.js` |
| 12 | `debris_pile` | Group A: Core Floor/Wall Props | `environmentalPropPlacement.js`, `buildEnvironmentalProps.js` |
| 13 | `broken_start_elevator` | Group B: Interactive Environmental Elements | `buildElevators.js`, `ElevatorExitSequence.js`, `spawnSequenceStages.js` |
| 14 | `extraction_elevator` | Group B: Interactive Environmental Elements | `buildElevators.js`, `ElevatorExtractionSequence.js` |
| 15 | `keycard_exit_lock` | Group B: Interactive Environmental Elements | `buildElevators.js`, `buildElevatorShafts.js`, `MazeSceneEngine.js` |
| 16 | `hazard_decoys` | Group B: Interactive Environmental Elements | `hazardPlacement.js`, `buildHazards.js` (9 non-lethal fixture layers) |
| 17 | `ceiling_lights` | Group C: Facility Architecture Layers | `buildCeilingLights.js` |
| 18 | `ceiling_vents` | Group C: Facility Architecture Layers | `buildCeilingVents.js` |
| 19 | `ceiling_electrical` | Group C: Facility Architecture Layers | `buildCeilingElectrical.js` |
| 20 | `structural_deterioration` | Group C: Facility Architecture Layers | `buildStructuralDeterioration.js` |
| 21 | `elevator_shafts` | Group C: Facility Architecture Layers | `buildElevatorShafts.js`, `shaftDepthShader.js` |
| 22 | `surface_imperfections_graffiti` | Group C: Facility Architecture Layers | `mazeSurfaceTextures.js`, `buildMazeMeshes.js`, `buildMazeCeiling.js` |

### Borderline Systems Explicitly Excluded From the 22 Environmental Props

To prevent misclassification during Android porting, the following systems are **not** environmental props:

- **Base Structural Maze Geometry** (`buildMazeMeshes.js` walls/caps/floors, `buildMazeCeiling.js` ceiling slab/beams/ribs/pilasters, `buildEnvironment.js` / `undergroundBackdrop.js`): Included in the reference package *only* because the 22 environmental props anchor to, cut out, or composite onto them.
- **Active Hazards** (`HAZARD_TYPES` in `hazardTypes.js`, `HazardManager.js`, `HazardAgent.js`, and all 10 hazard controllers including `RottenFurnitureController.js`): Lethal/interactive traps (`ceiling_collapse`, `exposed_electrical_wiring`, `rusty_floor_grate`, `wall_collapse`, `falling_water_tank`, `falling_suspended_machinery`, `falling_ventilation_duct`, `rotten_furniture_collapse`, `steam_pipe`, `falling_pipes`). Only their **9 non-lethal camouflage fixtures** (`hazard_decoys`, item #16) are environmental props. Specifically, `RottenFurnitureController.js` drives the `rotten_furniture_collapse` *hazard*, not environmental furniture props (which are driven by `EnvironmentalFurnitureController.js`).
- **Hiding Spots** (`HIDING_SPOT_TYPES` in `hidingConfig.js`, `buildHidingSpots.js`, `HidingSpotManager.js`, and the 8 `*HidingController.js` files): Interactive player concealment fixtures (`metal_cupboard`, `storage_shelves`, `wall_alcove`, `heavy_curtains`, `machinery_enclosure`, `floor_hatch`, `pipe_crawlspace`, `elevated_platform`). Note that `storage_locker` (#6) and `storage_shelf` (#7) are *separate non-hiding* environmental props, even though they share visual themes with `metal_cupboard` and `storage_shelves`.
- **Collectibles & Gameplay Items** (`buildCollectibles.js`, `CollectibleManager.js`, `collectiblesConfig.js`): Includes `resonance_keycard`, batteries, flares, power-ups. Note that `keycard_exit_lock` (#15) is the *door/console lock state* on the extraction elevator, not the collectible keycard pickup itself.
- **Enemies & Player** (`buildEnemy.js`, `EnemyAgent.js`, `buildPlayer.js`, `FirstPersonWeaponRig.js`): Autonomous agents and player rigs.

---

## 2. Shared Coordinate System, Architecture & Cross-Cutting Systems

### 2.1 World Coordinates (`src/game/world/worldCoords.js`)
- `CELL_SIZE = 4.0` meters (`CELL_HALF = 2.0m`).
- `WALL_HEIGHT = 4.2` meters (`WALL_CAP_HEIGHT = 0.14m`, wall body height = `4.06m`).
- `PLAYER_RADIUS = 0.75` meters (`MIN_CORRIDOR_PASSAGE_WIDTH = PLAYER_RADIUS * 2 + 0.4 = 1.90m`).
- Ceiling soffit deck height: `WALL_HEIGHT = 4.2m`; structural beams/ribs hang below `4.2m` (`buildMazeCeiling.js`); ceiling electrical maintains minimum clearance `>= 3.05m`.
- `gridToWorld(row, col, maze)` maps grid indices `(row, col)` to world `(x, 0, z)` centered around the maze midpoint.
- Cardinal wall-anchor convention (`CARDINAL_DIRS` in `environmentalPropPlacement.js`): Local **`-Z`** faces the backing wall, local **`+Z`** faces into the corridor, and **`±X`** runs laterally along the wall face.
  - North wall (`dRow=-1, dCol=0`): `yaw = 0`
  - South wall (`dRow=+1, dCol=0`): `yaw = Math.PI`
  - West wall (`dRow=0, dCol=-1`): `yaw = Math.PI / 2`
  - East wall (`dRow=0, dCol=+1`): `yaw = -Math.PI / 2`
- Pilaster clearance math (matching `buildMazeCeiling.js` even-even wall-node pilasters): `PILASTER_PLINTH_OUTER_REACH = 0.08m`, `PILASTER_SEGMENT_INSET = 0.46m`, `PILASTER_SAFETY_PAD = 0.04m`, `SIDE_WALL_SAFETY_PAD = 0.06m`, `OPEN_CORNER_SAFETY_PAD = 0.10m`.

### 2.2 Deterministic PRNG (`src/utils/rng.js`)
- `createRng(seedInput)` uses FNV-1a string hashing into Mulberry32 (`0x6d2b79f5`). Every prop subsystem creates an isolated salted RNG stream (e.g., `${seed}-props-v1`, `${seed}-ceiling-lights-v1`, `${seed}-graffiti-v2`, etc.) so enabling/disabling one subsystem never shifts seeds for others.

### 2.3 Quality Presets & Procedural Textures (`mazeSurfaceTextures.js`)
`TEXTURE_QUALITY_PRESETS` drives all procedural `THREE.DataTexture` resolutions and anisotropy caps:

| Preset | `surfaceAlbedoSize` | `surfaceDataSize` | `capSize` | `atlasSize` | `atlasDataSize` | `propSize` | `ventSize` | `anisotropyCap` |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| `performance` | 128 | 64 | 64 | 128 | 64 | 64 | 64 | 1 |
| `balanced` | 256 | 128 | 128 | 256 | 128 | 128 | 128 | 4 |
| `high` | 512 | 256 | 256 | 512 | 256 | 256 | 256 | 8 |

### 2.4 Spatial Chunking & Instancing (`spatialChunking.js`, `geometryOptimization.js`)
- Large mazes are partitioned by `createMazeChunkLayout(maze)` into spatial chunks for frustum culling (`shouldChunkLayer`, `buildChunkedLayerNode`).
- Core environmental props (#1–#12) bucket every sub-part by `(geometry, material, chunkIndex)` into `THREE.InstancedMesh` batches (`props-instanced-<partName>[-chunk-cx-cz]`), applying per-instance tint via `setColorAt` and inflating bounding box/sphere (`±0.55m` XZ, `+0.65m` radius) for chunks containing animated furniture targets so frustum culling never clips tipping/drifting parts.
- Structural geometry builders (`buildCeilingVents.js`, `buildCeilingLights.js`, `buildCeilingElectrical.js`, `buildElevatorShafts.js`, `buildMazeCeiling.js`, `buildMazeMeshes.js`) use `buildMergedBoxesWithCulling` and `mergeIndexedGeometries` with explicit face culling bitmasks (`FACE_ALL`, `FACE_BOT`, `FACE_TOP`, `FACE_POS_X`, `FACE_NEG_X`, `FACE_POS_Z`, `FACE_NEG_Z`).

### 2.5 Resource Pooling & Disposal (`sharedResources.js`)
- Shared geometries, materials, and procedural textures are tagged with `markSharedResource(resource)` (`userData.__sharedResource = true`) so per-level `disposeObject3D` skips pooled resources while freeing level-local merged/instanced geometries.
- Global teardown registers pool clearers via `registerSharedPoolClearer(...)` (used by props, ceiling lights/vents/electrical, deterioration, elevators, shafts, hazards, and surface textures) and texture anisotropy syncers via `registerTextureAnisotropySyncer(...)`.

### 2.6 Collision Integration (`propCollision.js`, `gridCollision.js`)
- Authoritative 2D XZ collision shapes for core props are defined in `PROP_COLLIDER_SPECS` (and overridden dynamically per pose/variant by descriptor `shapes` / `worldShapes`), compiled into spatial hash cells by `buildPropCollisionIndex` in `propCollision.js`, and queried during player/enemy circle-vs-OBB resolution in `gridCollision.js`.
- Animated props (`chair_broken` tipping into `chair_overturned`, `chair_overturned` settling) dynamically update their active world OBBs via `EnvironmentalFurnitureController` and restore rest colliders on `reset()`.
- Elevator corner H-beams, closed cabin bulkheads, and the extraction control console publish solid collider descriptors via `getStartElevatorColliderDescriptors` and `getExtractionElevatorColliderDescriptors`, merged into `gridCollision.js`.

### 2.7 Shared Core Prop PBR Palette (`PROP_MATERIAL_PALETTE` in `buildEnvironmentalProps.js`)
All 12 core props use procedural `DataTexture` triplets (`rustMetal`, `steelGrime`, `agedPaint`, `weatheredWood`, `stainedPaper`) built at `propSize × propSize` (`64 / 128 / 256`) and bound to pooled `MeshStandardMaterial`s:

| Material Key | Hex Color | Roughness | Metalness | `envMapIntensity` | `bumpScale` | Texture Triplet |
|---|---|---:|---:|---:|---:|---|
| `rustyMetal` | `0x3b2820` | 0.95 | 0.14 | 0.22 | 0.032 | `rustMetal` |
| `darkSteel` | `0x262f3b` | 0.89 | 0.32 | 0.28 | 0.022 | `steelGrime` |
| `weatheredWood` | `0x45352a` | 0.94 | 0.02 | 0.22 | 0.036 | `weatheredWood` |
| `cabinetGreen` | `0x2a3731` | 0.91 | 0.12 | 0.25 | 0.024 | `agedPaint` |
| `lockerBlue` | `0x222d3a` | 0.91 | 0.15 | 0.25 | 0.024 | `agedPaint` |
| `warningYellow` | `0x56462b` | 0.92 | 0.10 | 0.24 | 0.028 | `agedPaint` |
| `paperWhite` | `0x777060` | 0.96 | 0.00 | 0.18 | 0.015 | `stainedPaper` |
| `debrisConcrete` | `0x2b394e` | 0.95 | 0.02 | 0.34 | 0.048 | `mazeSurface.wall` |
| `cableBlack` | `0x1a1f27` | 0.90 | 0.04 | 0.22 | 0.020 | `steelGrime` |
| `panelPaint` (vertex-colored) | `0xffffff` | 0.86 | 0.28 | 0.28 | 0.022 | `agedPaint` |
| Vertex-colored variants (`barrelPaint`, `crateWood`, `toolboxPaint`, `debrisMasonry`, etc.) | `0xffffff` | 0.86–0.95 | 0.02–0.28 | 0.22–0.34 | 0.022–0.048 | Matched triplet |

### 2.8 Core Prop Placement Counts & Weighted Pool (`environmentalPropPlacement.js`)
- Density targets (`PROP_COUNTS_BY_DENSITY`): `light: 24`, `medium: 55`, `heavy: 95` (level progression maps level index to density presets and caps; sandbox supports manual per-prop placement via `validateEnvironmentalPropManualPlacement` and `placeEnvironmentalPropsWithReport`).
- Weighted random pool (`PROP_WEIGHTED_POOL`, total weight = `107`):
  - `desk_broken`: 18 | `filing_cabinet`: 17 | `chair_broken`: 14 | `chair_overturned`: 14 | `storage_locker`: 10 | `storage_shelf`: 8 | `industrial_barrel`: 6 | `electrical_panel`: 6 | `wooden_crate`: 4 | `debris_pile`: 4 | `filing_cabinet_overturned`: 3 | `toolbox`: 3.
- Companion clustering: 65% chance to pull from a neighboring placed prop's `companions` list, encouraging realistic abandoned-office and utility clusters (desks with chairs/cabinets/debris; lockers/shelves with crates/barrels/toolboxes).
- Non-shadow-casting fine detail parts (`NON_SHADOW_CASTING_PROP_PARTS`): `desk-paper`, `desk-folder`, `desk-nails`, `chair-nails`, `chair-scattered-paper`, `cabinet-handles`, `cabinet-papers`, `cabinet-folders`, `cabinet-spilled-paper`, `locker-hardware`, `locker-contents`, `shelf-brackets`, `shelf-cargo-papers`, `shelf-cargo-detail`, `shelf-spill-papers`, `shelf-spill-debris`, `barrel-hoops`, `barrel-interior`, `barrel-contents`, `barrel-leakage`, `crate-brackets`, `toolbox-latches`, `toolbox-handle`, `panel-wall-cavity`, `panel-wall-recess`, `panel-wall-hardware`, `panel-interior`, `panel-breakers`, `panel-busbars`, `panel-service-loops`, `panel-hardware`, `panel-door-hardware`, `panel-warning`, `panel-cables`, `debris-slabs`, `debris-scree`, `debris-rebar`, `debris-cable`. All other primary hulls cast and receive shadows (`castShadow = true`, `receiveShadow = true`).

---

## 3. Complete Technical Specification of All 22 Environmental Props

---

### Prop 1: Broken Desk (`desk_broken`)
- **Exact Identifiers:** `ENVIRONMENTAL_OBJECT_TYPES.DESK_BROKEN` / `PROP_TYPES.DESK_BROKEN` (`'desk_broken'`).
- **Purpose & Visual Appearance:** Abandoned institutional wooden/steel office desk with missing or collapsed legs, warped/split desktop slabs, drawers in varied open/crooked/detached states, scattered folders, yellowed papers, and exposed fasteners.
- **Geometry & Dimensions:**
  - Placement footprint (`PROP_PLACEMENT_SPECS.desk_broken`): `halfWidth = 0.63m` (1.26m wide), `halfDepthBack = 0.36m`, `halfDepthFront = 0.36m` (0.72m deep), approximate height `~0.86m`.
  - Structural variants (`DESK_BROKEN_STRUCTURAL_VARIANTS`): `intact_4leg` (14), `front_left_broken` (20), `front_right_broken` (20), `rear_corner_damaged` (18), `two_leg_collapsed` (15), `warped_split_top` (13).
  - Drawer states (`DESK_DRAWER_STATES`): `closed` (22, `+0m`), `slightly_open` (24, `+0.04m`), `half_open` (18, `+0.09m`), `crooked` (14, `+0.075m`), `detached_face` (12, `+0.07m`), `exposed_rails` (10, `+0m`).
  - Damage styles (`DESK_DAMAGE_STYLES`): `aged_clean` and weathered/chipped/splintered surface presets; optional scattered paper/folder layouts (`paperLayout`, `hasScatteredPaper`) and detached leg/face parts.
- **Materials, Colors & Textures:** `weatheredWood` (`0x45352a`) with per-instance `woodTint`, `darkSteel` (`0x262f3b`) frames/rails, `rustyMetal` (`0x3b2820`) nails/hardware, `paperWhite` (`0x777060`) papers/folders.
- **Positioning, Rotation & Placement Rules:** Floor-anchored against corridor wall (`wallGap = 0.03m`, `maxYawJitter = 0.08 rad`, `scale = [0.92, 1.06]`, `wallMounted = false`). Eligible host for paired under-desk chairs (`tryBuildUnderDeskChairPlacement`). Companions: `chair_broken`, `chair_overturned`, `filing_cabinet`, `debris_pile`.
- **Animation, Physics & Collision:**
  - Solid OBB collider (`PROP_COLLIDER_SPECS.desk_broken`): `x=0, z=0, halfW=0.59m, halfD=0.33m, yaw=0` (scaled by prop `scale` and rotated by `yaw`).
  - Animated by `EnvironmentalFurnitureController` (proximity-triggered ambient horror micro-events):
    - `tabletop_settle`: Slight sag/settle rotation of unstable desktop + `desk_joint_snap` / `desk_creak` audio + dust motes.
    - `drawer`: Subtle rail-creep slide of open/crooked drawer + `desk_creak`.
    - `paper_flutter`: Micro-flutter of loose desk papers + `desk_paper_flutter` audio.
  - Respects `reducedMotion`, `particlesEnabled`, and `setPaused`.
- **Lighting & Shadows:** Primary desk hull/legs/drawer cast & receive shadows; `desk-paper`, `desk-folder`, `desk-nails` skip shadow casting (`NON_SHADOW_CASTING_PROP_PARTS`).
- **Dependencies & Shared Resources:** `environmentalPropPlacement.js`, `buildEnvironmentalProps.js`, `EnvironmentalFurnitureController.js`, `propCollision.js`, `HorrorAudioEngine.playFurnitureCue`.
- **Level/Procedural Variations:** Weighted pool weight `18` (highest of all 12 props); deterministic variant/drawer/paper rolls seeded from maze seed + placement index.

---

### Prop 2: Broken Chair (`chair_broken`)
- **Exact Identifiers:** `ENVIRONMENTAL_OBJECT_TYPES.CHAIR_BROKEN` / `PROP_TYPES.CHAIR_BROKEN` (`'chair_broken'`).
- **Purpose & Visual Appearance:** Upright damaged wooden/institutional office chair with cracked slats, uneven/shortened legs, optional missing stretchers, and scattered papers. Can dynamically tip over onto the floor when the player approaches.
- **Geometry & Dimensions:**
  - Placement footprint: `halfWidth = 0.36m`, `halfDepthBack = 0.22m`, `halfDepthFront = 0.29m`, height `~0.94m`.
  - Configurable `seatStyle`, `backrestStyle`, `stretcherStyle`, `damageStyle`, `stabilityProfile`, `wobbleConfig`, `tipOver`, and optional `detachedParts` / `hasScatteredPaper`.
- **Materials, Colors & Textures:** `weatheredWood` (`0x45352a`) + per-instance `woodTint`, `rustyMetal` (`0x3b2820`) nails/brackets, `paperWhite` (`0x777060`) scattered papers.
- **Positioning, Rotation & Placement Rules:** Wall-anchored (`wallGap = 0.05m`, `maxYawJitter = 0.22 rad`, `scale = [0.94, 1.08]`), or placed tucked/angled under a `desk_broken` (`tryBuildUnderDeskChairPlacement`) or leaning against an eligible host prop (`tryBuildPropSupportedChairPlacement`). Companions: `desk_broken`, `debris_pile`, `filing_cabinet`.
- **Animation, Physics & Collision:**
  - Rest OBB collider: `x=0, z=0.025m, halfW=0.21m, halfD=0.23m, yaw=0`.
  - Animated by `EnvironmentalFurnitureController`:
    - `tip_over`: Pre-validated fall arc (`chairTipSequenceCache`) tips the chair onto the floor with bounce damping, plays `chair_tip_full`, emits dust burst, and **dynamically swaps its collision OBB** in `propCollision.js` to match the fallen `chair_overturned` footprint.
    - `wobble`: Unstable 3-leg rocking oscillation + `chair_wobble` audio.
- **Lighting & Shadows:** Frame/seat/backrest cast & receive shadows; `chair-nails` and `chair-scattered-paper` do not cast shadows.
- **Dependencies & Shared Resources:** `environmentalPropPlacement.js`, `buildEnvironmentalProps.js`, `EnvironmentalFurnitureController.js`, `propCollision.js`.
- **Level/Procedural Variations:** Weighted pool weight `14`; tip-over eligibility requires pre-checked floor clearance so tipped chairs never clip walls or block minimum corridor width (`1.90m`).

---

### Prop 3: Overturned Chair (`chair_overturned`)
- **Exact Identifiers:** `ENVIRONMENTAL_OBJECT_TYPES.CHAIR_OVERTURNED` / `PROP_TYPES.CHAIR_OVERTURNED` (`'chair_overturned'`).
- **Purpose & Visual Appearance:** Knocked-over wooden chair already resting on its side or back on the corridor floor, conveying hasty evacuation or struggle.
- **Geometry & Dimensions:**
  - Placement footprint: `halfWidth = 0.43m`, `halfDepthBack = 0.32m`, `halfDepthFront = 0.32m`, height `~0.65m`.
  - Shares chair prototype geometry helpers (`chairPoseTransformCache`) rotated into stable floor-grounded resting attitudes with `seatStyle`, `backrestStyle`, `stretcherStyle`, `slipConfig`, and optional scattered papers/detached legs.
- **Materials, Colors & Textures:** `weatheredWood` (`0x45352a`) with `woodTint`, `rustyMetal` (`0x3b2820`) fasteners, `paperWhite` (`0x777060`) papers.
- **Positioning, Rotation & Placement Rules:** Floor-placed near walls or desks (`wallGap = 0.06m`, `maxYawJitter = 0.24 rad`, `scale = [0.94, 1.08]`). Companions: `desk_broken`, `debris_pile`, `toolbox`.
- **Animation, Physics & Collision:**
  - Solid OBB collider: `x=0, z=0, halfW=0.39m, halfD=0.20m, yaw=0.24 rad`.
  - Animated by `EnvironmentalFurnitureController`:
    - `fallen_settle`: Slight floor slide/settle with dynamic OBB collider update + `chair_overturned_settle` audio.
    - `fallen_rock`: Subtle rocking on curved/angled backrest + `chair_overturned_creak` audio.
- **Lighting & Shadows:** Primary frame casts & receives shadows; `chair-nails` and `chair-scattered-paper` skip shadow casting.
- **Dependencies & Shared Resources:** `environmentalPropPlacement.js`, `buildEnvironmentalProps.js`, `EnvironmentalFurnitureController.js`, `propCollision.js`.
- **Level/Procedural Variations:** Weighted pool weight `14`.

---

### Prop 4: Filing Cabinet (`filing_cabinet`)
- **Exact Identifiers:** `ENVIRONMENTAL_OBJECT_TYPES.FILING_CABINET` / `PROP_TYPES.FILING_CABINET` (`'filing_cabinet'`).
- **Purpose & Visual Appearance:** Tall institutional steel 4-drawer filing cabinet in dusty institutional olive-grey, featuring recessed drawer bays, metal pulls, label frames, dents, crooked or partially pulled drawers, hanging manila folders, and spilled papers.
- **Geometry & Dimensions:**
  - Placement footprint: `halfWidth = 0.28m`, `halfDepthBack = 0.30m`, `halfDepthFront = 0.45m` (plus drawer overhang via `getCabinetDrawerExtraFront`), height `~1.44m`.
  - Layouts (`FILING_CABINET_UPRIGHT_LAYOUTS`), drawer states (`CABINET_DRAWER_STATES_UPRIGHT`), interior content presets (`CABINET_INTERIOR_CONTENT_PRESETS`), damage presets (`CABINET_DAMAGE_PRESETS_UPRIGHT`), and spill styles (`CABINET_SPILL_STYLES`).
  - Supports corner placement (`tryBuildCornerCabinetPlacement`) and leaning/prop-supported arrangements (`tryBuildPropSupportedCabinetPlacement`).
- **Materials, Colors & Textures:** `cabinetGreen` (`0x2a3731`) with `cabinetTint`, `darkSteel` (`0x262f3b`) rails/interior, `rustyMetal` (`0x3b2820`) handles/corrosion, `paperWhite` (`0x777060`) files/spilled papers, `warningYellow` (`0x56462b`) manila folders.
- **Positioning, Rotation & Placement Rules:** Wall-anchored (`wallGap = 0.025m`, `maxYawJitter = 0.06 rad`, `scale = [0.94, 1.08]`). Companions: `desk_broken`, `chair_broken`, `debris_pile`, `filing_cabinet`.
- **Animation, Physics & Collision:**
  - Base OBB collider: `x=0, z=0.07m, halfW=0.265m, halfD=0.36m, yaw=0` (refined dynamically by `buildFilingCabinetColliderShapes` for open/detached drawers).
  - Animated by `EnvironmentalFurnitureController`:
    - `drawer_rail_creep`: Slow eerie glide of an unlocked drawer along its slide rails + `cabinet_drawer_rail` audio.
    - `panel_vibrate`: Metallic side-panel shudder/resonance + `cabinet_panel_vibrate` audio.
    - `drawer_settle`: Small gravity drop/clunk of a tilted drawer + `cabinet_drawer_settle` audio.
- **Lighting & Shadows:** Carcass and drawer bodies cast & receive shadows; `cabinet-handles`, `cabinet-papers`, `cabinet-folders`, `cabinet-spilled-paper` omit shadow casting.
- **Dependencies & Shared Resources:** `environmentalPropPlacement.js`, `buildEnvironmentalProps.js`, `EnvironmentalFurnitureController.js`, `propCollision.js`.
- **Level/Procedural Variations:** Weighted pool weight `17` (second highest of the 12 props).

---

### Prop 5: Overturned Filing Cabinet (`filing_cabinet_overturned`)
- **Exact Identifiers:** `ENVIRONMENTAL_OBJECT_TYPES.FILING_CABINET_OVERTURNED` / `PROP_TYPES.FILING_CABINET_OVERTURNED` (`'filing_cabinet_overturned'`).
- **Purpose & Visual Appearance:** Toppled steel filing cabinet lying on its side or face with jarred/detached drawers scattered adjacent to the carcass and clusters of yellowed file papers spilled across the floor.
- **Geometry & Dimensions:**
  - Placement footprint: `halfWidth = 0.71m`, `halfDepthBack = 0.48m`, `halfDepthFront = 0.48m`, height `~0.72m`.
  - Fallen poses (`FILING_CABINET_OVERTURNED_POSES` + `FILING_CABINET_OVERTURNED_FALLBACKS`), overturned drawer states (`CABINET_DRAWER_STATES_OVERTURNED`), detached drawer poses (`CABINET_DETACHED_DRAWER_POSES`, `resolveOverturnedDetachedDrawerPlacement`), and damage presets (`CABINET_DAMAGE_PRESETS_OVERTURNED`).
- **Materials, Colors & Textures:** Identical material set to `filing_cabinet`: `cabinetGreen` (`0x2a3731` + `cabinetTint`), `darkSteel` (`0x262f3b`), `rustyMetal` (`0x3b2820`), `paperWhite` (`0x777060`), `warningYellow` (`0x56462b`).
- **Positioning, Rotation & Placement Rules:** Wall/corridor-side floor placement (`wallGap = 0.04m`, `maxYawJitter = 0.12 rad`, `scale = [0.92, 1.04]`) verified against `checkCellCorridorClearanceForWorldShapes` to preserve `>= 1.90m` navigable passage. Companions: `filing_cabinet`, `debris_pile`, `chair_overturned`.
- **Animation, Physics & Collision:**
  - Base OBB collider: `x=0, z=-0.035m, halfW=0.61m, halfD=0.29m, yaw=0.22 rad` (extended by detached drawer OBBs via `buildFilingCabinetColliderShapes`).
  - Static prop (not animated by `EnvironmentalFurnitureController`).
- **Lighting & Shadows:** Fallen carcass and detached drawer shells cast & receive shadows; handles/papers/folders omit shadow casting.
- **Dependencies & Shared Resources:** `environmentalPropPlacement.js`, `buildEnvironmentalProps.js`, `propCollision.js` (`cabinetPoseTransformCache`, `cabinetDetachedDrawerPoseCache`).
- **Level/Procedural Variations:** Weighted pool weight `3` (intentionally rarer landmark obstruction).

---

### Prop 6: Storage Locker (`storage_locker`)
- **Exact Identifiers:** `ENVIRONMENTAL_OBJECT_TYPES.STORAGE_LOCKER` / `PROP_TYPES.STORAGE_LOCKER` (`'storage_locker'`).
- **Purpose & Visual Appearance:** Dual-bay industrial steel storage locker/cupboard in muted cold slate-blue with louvered vents, rust trim, hinged/bent/crooked or detached doors, interior shelves, coat rod, stored boxes/equipment, and optional floor spills. **Non-hiding prop** (distinct from the interactive `metal_cupboard` hiding spot).
- **Geometry & Dimensions:**
  - Placement footprint: `halfWidth = 0.59m`, `halfDepthBack = 0.28m`, `halfDepthFront = 0.48m`, height `~1.80–1.98m`.
  - Supports upright (`LOCKER_UPRIGHT_LAYOUTS`) and overturned (`LOCKER_OVERTURNED_POSES` + fallbacks) pose families, door states (`LOCKER_DOOR_STATES`, left/right quantized angles, crooked/bent flags, or floor-resting detached door via `resolveLockerDetachedDoorPlacement`), damage presets (`LOCKER_DAMAGE_PRESETS`), shelf layouts (`LOCKER_SHELF_LAYOUTS`), interior contents (`LOCKER_CONTENT_PRESETS`, `LOCKER_CONTENT_DENSITIES`), and floor spills (`LOCKER_SPILL_ARRANGEMENTS`).
  - Pooled sub-geometries: carcass (with vertex-colored dents via `shadeLockerSteelVertex`), rust trim, carcass hardware, left/right door panels & door hardware, shelves, coat rod, content pairs, and spill kits.
- **Materials, Colors & Textures:** `lockerBlue` (`0x222d3a`), `darkSteel` (`0x262f3b`), `rustyMetal` (`0x3b2820`), `weatheredWood` / `paperWhite` / `warningYellow` interior boxes & cargo.
- **Positioning, Rotation & Placement Rules:** Wall-anchored (`wallGap = 0.025m`, `maxYawJitter = 0.05 rad`, `scale = [0.95, 1.06]`) or corner-placed (`tryBuildCornerLockerPlacement`). Companions: `wooden_crate`, `industrial_barrel`, `toolbox`, `debris_pile`.
- **Animation, Physics & Collision:**
  - Multi-OBB collider (`PROP_COLLIDER_SPECS.storage_locker` & `buildStorageLockerColliderShapes`):
    - Carcass: `x=0, z=-0.05m, halfW=0.405m, halfD=0.225m, height=1.8m, blocksVision=true, partRole='carcass'`
    - Open door: `x=0.2588m, z=0.3103m, halfW=0.186m, halfD=0.022m, yaw=0.82 rad, height=1.66m, blocksVision=false, partRole='open_door'`
  - Animated by `EnvironmentalFurnitureController`:
    - `door_hinge_drift`: Slow hinge swing of an ajar locker door + `locker_hinge_creak` audio.
    - `hanging_door_micro`: Micro-sway of a bent/crooked hanging door.
    - `door_settle_rattle`: Metallic door rattle/settle + `locker_door_settle` audio.
- **Lighting & Shadows:** Carcass and doors cast & receive shadows; `locker-hardware` and `locker-contents` omit shadow casting.
- **Dependencies & Shared Resources:** `environmentalPropPlacement.js`, `buildEnvironmentalProps.js`, `EnvironmentalFurnitureController.js`, `propCollision.js`.
- **Level/Procedural Variations:** Weighted pool weight `10`; explicitly excluded from cells hosting hiding spots via `placementCoexistence.js`.

---

### Prop 7: Storage Shelf (`storage_shelf`)
- **Exact Identifiers:** `ENVIRONMENTAL_OBJECT_TYPES.STORAGE_SHELF` / `PROP_TYPES.STORAGE_SHELF` (`'storage_shelf'`).
- **Purpose & Visual Appearance:** Four-tier industrial slotted-angle steel shelving rack loaded with stacked crates, cans, files, binders, and utility gear, with sagging/collapsed tiers and spilled cargo. **Non-hiding prop** (distinct from the interactive `storage_shelves` hiding spot and the `rotten_furniture_collapse` hazard).
- **Geometry & Dimensions:**
  - Placement footprint: `halfWidth = 0.48m`, `halfDepthBack = 0.24m`, `halfDepthFront = 0.24m`, height `~1.44–1.56m`.
  - Tier heights (`SHELF_TIER_HEIGHTS`): `[0.12m, 0.52m, 0.96m, 1.40m]`.
  - Supports upright (`SHELF_UPRIGHT_LAYOUTS`) and overturned (`SHELF_OVERTURNED_POSES` + fallbacks) poses, structural presets (`SHELF_STRUCTURAL_PRESETS`), wear presets (`SHELF_WEAR_PRESETS`: galvanized/rusted tones via `shadeShelfSteelVertex`), content densities (`SHELF_CONTENT_DENSITIES`), content themes (`SHELF_CONTENT_THEMES` + `SHELF_THEME_CARGO_KITS`), and floor spills (`SHELF_SPILL_ARRANGEMENTS`).
- **Materials, Colors & Textures:** Vertex-colored galvanized/weathered steel frame & platforms (`darkSteel` / `rustyMetal` + `shelfTint`), plus cargo kit materials (`weatheredWood`, `paperWhite`, `warningYellow`, `lockerBlue`).
- **Positioning, Rotation & Placement Rules:** Wall-anchored (`wallGap = 0.025m`, `maxYawJitter = 0.06 rad`, `scale = [0.94, 1.06]`) or corner-placed (`tryBuildCornerStorageShelfPlacement`). Companions: `wooden_crate`, `industrial_barrel`, `toolbox`, `debris_pile`.
- **Animation, Physics & Collision:**
  - Base OBB collider: `x=0, z=0, halfW=0.46m, halfD=0.22m, height=1.44m, blocksVision=false, partRole='frame'` (refined by `buildStorageShelfColliderShapes` for overturned/detached shelf platforms).
  - Animated by `EnvironmentalFurnitureController`: loose shelf item micro-rattle & metallic resonance (`shelf_metal_resonance` audio).
- **Lighting & Shadows:** Frame and main cargo boxes cast & receive shadows; `shelf-brackets`, `shelf-cargo-papers`, `shelf-cargo-detail`, `shelf-spill-papers`, `shelf-spill-debris` omit shadow casting.
- **Dependencies & Shared Resources:** `environmentalPropPlacement.js`, `buildEnvironmentalProps.js`, `EnvironmentalFurnitureController.js`, `propCollision.js`.
- **Level/Procedural Variations:** Weighted pool weight `8`.

---

### Prop 8: Industrial Barrel (`industrial_barrel`)
- **Exact Identifiers:** `ENVIRONMENTAL_OBJECT_TYPES.INDUSTRIAL_BARREL` / `PROP_TYPES.INDUSTRIAL_BARREL` (`'industrial_barrel'`).
- **Purpose & Visual Appearance:** 55-gallon style industrial steel drum with rolled reinforcing hoops/chimes, analytical impact dents/crushing, weathered paint bands, sealed/open/detached lids, interior residue/contents, and organic floor leakage puddles.
- **Geometry & Dimensions:**
  - Placement footprint: `halfWidth = 0.35m`, `halfDepthBack = 0.35m`, `halfDepthFront = 0.35m`, height `~0.896–0.98m`.
  - Unified analytical deformation field (`deformBarrelPoint`) shared identically across barrel shell, rolled hoops, inner cavity liner, and lid so deformed parts never separate or clip.
  - Vertical (`BARREL_VERTICAL_LAYOUTS`) and overturned (`BARREL_OVERTURNED_POSES` + fallbacks) poses, damage presets (`BARREL_DAMAGE_PRESETS`), lid states (`BARREL_LID_STATES`), open content states (`BARREL_OPEN_CONTENT_STATES`), and active leakage presets (`BARREL_ACTIVE_LEAKAGE_PRESETS`, built with 18-lobe `createOrganicLeakPuddleGeometry`, thickness `0.004m`).
- **Materials, Colors & Textures:** Vertex-colored painted/corroded steel using `BARREL_FINISH_HEX`:
  - `faded_ochre_hazard`: `0x5c4a2d`
  - `industrial_slate`: `0x293442`
  - `oxidized_olive`: `0x2d3a30`
  - `rust_iron_raw`: `0x3e2a21`
  - `charred_soot_black`: `0x1e1f22`
  - `striped_warning_band`: `0x2a333f` (with `0x5d4b2c` stripe band)
  - Blended with rust (`0x3f271b`), soot (`0x141517`), and scratch (`0x4c545e`) vertex colors + `barrelTint`.
- **Positioning, Rotation & Placement Rules:** Wall-side or corner-placed (`wallGap = 0.04m`, `maxYawJitter = 0.40 rad`, `scale = [0.94, 1.08]`, `tryBuildCornerIndustrialBarrelPlacement`). Companions: `wooden_crate`, `storage_shelf`, `toolbox`.
- **Animation, Physics & Collision:**
  - Base OBB collider: `x=0, z=0, halfW=0.324m, halfD=0.324m, height=0.896m, blocksVision=false, partRole='shell'` (extended for overturned barrels and detached lids via `buildIndustrialBarrelColliderShapes`).
  - Animated by `EnvironmentalFurnitureController`:
    - `barrel_drip`: Periodic localized audio-only dripping cue (`barrel_drip`) for barrels with active leakage presets.
    - Thermal steel shudder / creak (`barrel_metal_creak` audio + subtle shell micro-shudder).
- **Lighting & Shadows:** Barrel shell & lid cast & receive shadows; `barrel-hoops`, `barrel-interior`, `barrel-contents`, `barrel-leakage` omit shadow casting.
- **Dependencies & Shared Resources:** `environmentalPropPlacement.js`, `buildEnvironmentalProps.js`, `EnvironmentalFurnitureController.js`, `propCollision.js`.
- **Level/Procedural Variations:** Weighted pool weight `6`.

---

### Prop 9: Wooden Crate (`wooden_crate`)
- **Exact Identifiers:** `ENVIRONMENTAL_OBJECT_TYPES.WOODEN_CRATE` / `PROP_TYPES.WOODEN_CRATE` (`'wooden_crate'`).
- **Purpose & Visual Appearance:** Heavy slatted industrial shipping crate with corner metal brackets, nailed planks, broken/missing slats, closed/ajar/detached lids, splinter clusters, interior packed cargo, and spilled supplies.
- **Geometry & Dimensions:**
  - Placement footprint: `halfWidth = 0.29m`, `halfDepthBack = 0.29m`, `halfDepthFront = 0.29m`, height `~0.562–0.68m`.
  - Damage presets (`WOODEN_CRATE_DAMAGE_PRESETS`), lid states (`WOODEN_CRATE_LID_STATES`), layout modes (`WOODEN_CRATE_LAYOUT_MODES`, upright/tilted/overturned + prop-supported via `tryBuildPropSupportedWoodenCratePlacement` and corner via `tryBuildCornerWoodenCratePlacement`), content densities & themes (`WOODEN_CRATE_CONTENT_DENSITIES`, `WOODEN_CRATE_CONTENT_THEMES`), spill arrangements (`WOODEN_CRATE_SPILL_ARRANGEMENTS`), plus detached lids, detached planks, and splinter clusters.
- **Materials, Colors & Textures:** Vertex-colored timber (`applyCrateWoodVertexColors`) across 4 `CRATE_FINISH_PALETTES`:
  - `damp_stained_timber` (base RGB `0.34, 0.255, 0.195`)
  - `dry_splintered_pine` (base RGB `0.45, 0.345, 0.24`)
  - `dark_oil_soaked_wood` (base RGB `0.255, 0.205, 0.168`)
  - `aged_bleached_slats` (base RGB `0.395, 0.365, 0.32`)
  - Combined with `weatheredWood` texture triplet, `crateTint`, and `rustyMetal` corner brackets.
- **Positioning, Rotation & Placement Rules:** Floor-placed (`wallGap = 0.035m`, `maxYawJitter = 0.20 rad`, `scale = [0.92, 1.08]`). Companions: `industrial_barrel`, `storage_shelf`, `toolbox`, `debris_pile`.
- **Animation, Physics & Collision:**
  - Base OBB collider: `x=0, z=0, halfW=0.282m, halfD=0.282m, height=0.562m, blocksVision=false, partRole='carcass'` (extended by `buildWoodenCrateColliderShapes`).
  - Static prop (not animated by `EnvironmentalFurnitureController`).
- **Lighting & Shadows:** Crate carcass, lid, and primary cargo cast & receive shadows; `crate-brackets` omits shadow casting.
- **Dependencies & Shared Resources:** `environmentalPropPlacement.js`, `buildEnvironmentalProps.js`, `propCollision.js` (`cratePoseTransformCache`, `crateDetachedPartPoseCache`).
- **Level/Procedural Variations:** Weighted pool weight `4`.

---

### Prop 10: Toolbox (`toolbox`)
- **Exact Identifiers:** `ENVIRONMENTAL_OBJECT_TYPES.TOOLBOX` / `PROP_TYPES.TOOLBOX` (`'toolbox'`).
- **Purpose & Visual Appearance:** Compact industrial hip-roof metal mechanics toolbox with carrying handle, dual latches, optional removable divider tray, open/ajar/detached lid, interior tools (wrenches, drivers, hardware), and spilled floor tools.
- **Geometry & Dimensions:**
  - Placement footprint: `halfWidth = 0.23m`, `halfDepthBack = 0.14m`, `halfDepthFront = 0.14m`, height `~0.275–0.42m`.
  - Pooled sub-parts: body (`getPooledToolboxBodyGeometry`), divider tray (`hasDividerTray`), lid, body hardware/latches, carrying handle (`handleState`, `latchState`), interior content parts, and floor spill parts.
- **Materials, Colors & Textures:** Vertex-colored chipped enamel (`applyToolboxPaintVertexColors`) across 5 `TOOLBOX_FINISH_PALETTES`:
  - `faded_industrial_red` (base RGB `0.46, 0.145, 0.125`)
  - `weathered_hazard_ochre` (base RGB `0.54, 0.39, 0.135`)
  - `chipped_slate_blue` (base RGB `0.21, 0.285, 0.36`)
  - `oxidized_olive` (base RGB `0.26, 0.305, 0.21`)
  - `dark_shop_gunmetal` (base RGB `0.22, 0.23, 0.245`)
  - Paired with `agedPaint` texture triplet, `toolboxTint`, `darkSteel`, and `rustyMetal`.
- **Positioning, Rotation & Placement Rules:** Floor-placed (`wallGap = 0.04m`, `maxYawJitter = 0.26 rad`, `scale = [0.94, 1.10]`). Companions: `wooden_crate`, `storage_shelf`, `electrical_panel`.
- **Animation, Physics & Collision:**
  - Solid OBB collider: `x=0, z=0, halfW=0.225m, halfD=0.135m, height=0.275m, blocksVision=false, partRole='body'`.
  - Static prop (not animated by `EnvironmentalFurnitureController`).
- **Lighting & Shadows:** Body and lid cast & receive shadows; `toolbox-latches` and `toolbox-handle` omit shadow casting.
- **Dependencies & Shared Resources:** `environmentalPropPlacement.js`, `buildEnvironmentalProps.js`, `propCollision.js` (`toolboxPoseTransformCache`, `toolboxDetachedPartPoseCache`).
- **Level/Procedural Variations:** Weighted pool weight `3`.

---

### Prop 11: Wall Electrical Panel (`electrical_panel`)
- **Exact Identifiers:** `ENVIRONMENTAL_OBJECT_TYPES.ELECTRICAL_PANEL` / `PROP_TYPES.ELECTRICAL_PANEL` (`'electrical_panel'`).
- **Purpose & Visual Appearance:** Wall-mounted industrial breaker/distribution panel recessed into a shallow concrete wall cavity with hinged/crooked/missing door, interior circuit breakers, copper busbars, service wiring loops, rigid conduit feeds, and faded warning decals. **Non-lethal decorative prop** (distinct from `exposed_electrical_wiring` hazard and its decoy).
- **Geometry & Dimensions:**
  - Placement footprint: `halfWidth = 0.29m`, `halfDepthBack = 0.10m`, `halfDepthFront = 0.10m`, mounted at upper chest/head height (`~2.28m` top clearance tracked by `buildStructuralDeterioration.js`).
  - Wall cavity back-Z clamped to `>= -0.098m` (`clampWallCavityBackZ`) so cavities never poke through thin walls.
  - Sub-parts: wall cavity & recess, enclosure carcass, enclosure hardware, interior breakers/busbars/service loops, hinged/detached door + door hardware, warning placard, and external conduit/cable runs (`getPooledElectricalPanelWiringGeometry`).
- **Materials, Colors & Textures:** `panelPaint` (`0xffffff`, `roughness=0.86`, `metalness=0.28`, `vertexColors=true`, `agedPaint` triplet) driven by 4 `ELECTRICAL_PANEL_FINISH_PALETTES`:
  - `slate_utility_blue` (base RGB `0.205, 0.275, 0.355`)
  - `industrial_grey_steel` (base RGB `0.245, 0.265, 0.29`)
  - `oxidized_cabinet_olive` (base RGB `0.235, 0.295, 0.245`)
  - `rusted_primer_brown` (base RGB `0.31, 0.215, 0.175`)
  - Plus `darkSteel`, `rustyMetal`, `warningYellow`, `cableBlack`.
- **Positioning, Rotation & Placement Rules:** Strictly wall-mounted (`wallMounted = true`, `wallGap = 0.002m`, `maxYawJitter = 0`, `scale = [0.95, 1.05]`). Placed via `tryBuildElectricalPanelPlacement` avoiding wall pilasters, wall alcoves, and wall-mounted hazards. Companions: `toolbox`, `industrial_barrel`, `debris_pile`.
- **Animation, Physics & Collision:**
  - Intentionally **non-blocking** (`PROP_COLLIDER_SPECS.electrical_panel = []`) so corridor movement stays fluid along walls. Validation shapes (`buildElectricalPanelValidationShapes`) still prevent visual overlaps with other props or structural deterioration.
  - Static prop (no sparks, no damage, no animation).
- **Lighting & Shadows:** Enclosure carcass and door cast & receive shadows; all 11 fine sub-parts (`panel-wall-cavity`, `panel-wall-recess`, `panel-wall-hardware`, `panel-interior`, `panel-breakers`, `panel-busbars`, `panel-service-loops`, `panel-hardware`, `panel-door-hardware`, `panel-warning`, `panel-cables`) omit shadow casting.
- **Dependencies & Shared Resources:** `environmentalPropPlacement.js`, `buildEnvironmentalProps.js`, `buildStructuralDeterioration.js` (registers wall exclusion rects).
- **Level/Procedural Variations:** Weighted pool weight `6`.

---

### Prop 12: Debris Pile (`debris_pile`)
- **Exact Identifiers:** `ENVIRONMENTAL_OBJECT_TYPES.DEBRIS_PILE` / `PROP_TYPES.DEBRIS_PILE` (`'debris_pile'`).
- **Purpose & Visual Appearance:** Grounded floor cluster of shattered concrete chunks, masonry slabs, fine scree/mortar gravel, bent exposed rebar rods, and snapped conduit/cable fragments resting along wall bases and corners.
- **Geometry & Dimensions:**
  - Placement footprint: `halfWidth = 0.44m`, `halfDepthBack = 0.35m`, `halfDepthFront = 0.30m`, low height `~0.52m` max.
  - Parameterized by `DEBRIS_PILE_SPREAD_PATTERNS`, `DEBRIS_PILE_FOOTPRINT_SCALES`, `DEBRIS_PILE_DENSITY_PRESETS`, `DEBRIS_PILE_COMPOSITION_THEMES`, and `DEBRIS_PILE_FINISH_PRESETS`.
  - Procedurally assembled from grounded polyhedral chunks (`createGroundedDebrisChunkPiece`) and fractured slabs (`createGroundedDebrisSlabPiece`), all vertices clamped inside the debris OBB (`clampVertexToDebrisObb`, `pad=0.012m`) so rubble never clips through walls or pilasters.
- **Materials, Colors & Textures:** `debrisConcrete` (`0x2b394e`, `mazeSurface.wall` triplet) and vertex-colored `debrisMasonry` driven by 4 `DEBRIS_FINISH_PALETTES`:
  - `dark_damp_concrete` (concrete `[0.155, 0.205, 0.278]`)
  - `soot_charred_masonry` (concrete `[0.122, 0.152, 0.202]`)
  - `aged_grey_mortar` (concrete `[0.182, 0.232, 0.300]`)
  - `oxidized_dust_plaster` (concrete `[0.178, 0.218, 0.272]`)
  - Plus `rustyMetal` rebar rods and `cableBlack` snapped cables.
- **Positioning, Rotation & Placement Rules:** Floor-anchored near walls (`wallGap = 0.05m`, `maxYawJitter = 0.35 rad`, `scale = [0.92, 1.08]`), validated via `checkDebrisPileWallPilasterAndCorridorClearance`. Companions: `desk_broken`, `chair_broken`, `filing_cabinet_overturned`.
- **Animation, Physics & Collision:**
  - Intentionally **non-blocking** (`PROP_COLLIDER_SPECS.debris_pile = []`) so the player walks over low rubble without snagging.
  - Static prop.
- **Lighting & Shadows:** Large concrete chunks cast & receive shadows; `debris-slabs`, `debris-scree`, `debris-rebar`, `debris-cable` omit shadow casting.
- **Dependencies & Shared Resources:** `environmentalPropPlacement.js`, `buildEnvironmentalProps.js`, `mazeSurfaceTextures.js`.
- **Level/Procedural Variations:** Weighted pool weight `4`.

---

### Prop 13: Broken Start Elevator (`broken_start_elevator`)
- **Exact Identifiers:** `ENVIRONMENTAL_OBJECT_TYPES.BROKEN_START_ELEVATOR` (`'broken_start_elevator'`), builder `createBrokenStartElevator` (`buildElevators.js`), sequence controller `ElevatorExitSequence` (`ElevatorExitSequence.js`).
- **Purpose & Visual Appearance:** Heavily rusted, battered industrial freight/service elevator cage where the player descends and crash-lands at the start of every level. Features diamond-plate steel deck, beveled entry ramp, 4 structural corner H-beam stanchions, battered sheet-steel side/back bulkheads, open ceiling escape grating, top crosshead beam, grooved traction sheave, stranded tension cables ascending into the vertical shaft (`y = 14.9m`), bent hazard kickplates, and an emergency ceiling cage lamp.
- **Geometry & Dimensions (`buildElevators.js`):**
  - Deck top height: `0.06m` (`deckThickness = 0.06m`).
  - Cabin half-span: `1.44m` (`2.88m × 2.88m` interior cage); entry threshold ramp length: `0.40m`; outer bound: `1.84m`.
  - Movable `cabinGroup` descends from elevated shaft height to `y = 0` during the intro sequence (`ElevatorExitSequence.js`, stages in `spawnSequenceStages.js`).
  - Includes a 28-point landing impact dust-puff `THREE.Points` burst (`dustTex` 32×32 radial `DataTexture`).
- **Materials, Colors & Textures:** Procedural `getElevatorTextureSet` (`DataTexture` triplets):
  - Rusted diamond-plate deck (`albedo`, `roughness`, `bump`)
  - Rusted battered panel steel (`albedo`, `roughness`, `bump`)
  - Weathered diagonal hazard stripe trim
  - Vertical depth-darkness GLSL shader (`applyShaftDepthDarknessShader` from `shaftDepthShader.js`) applied to upper cables/sheave/crosshead so upper hardware fades naturally into the dark hoistway above.
- **Positioning, Rotation & Placement Rules:** Centered on `maze.start` cell via `resolveElevatorLayout(maze, 'start')`, automatically oriented so its single open side faces an open corridor path cell (preferring longest straight sightline). Coordinates with `buildElevatorShafts.js` (`3.08m × 3.08m` ceiling cutout).
- **Animation, Physics & Collision:**
  - Driven by `ElevatorExitSequence` (`spawnSequenceStages.js`: `DESCENDING` -> `IMPACT_SETTLE` -> `RECOVERY` -> `COMPLETE`): cable descent, impact jolt/shake, 28-point dust burst, emergency lamp flicker, and audio cues (`onStartElevatorDescent`, `onStartElevatorImpact`, `playPlayerElevatorLandingVocal`).
  - Solid collision via `getStartElevatorColliderDescriptors`: 4 corner H-beams + 3 closed bulkhead walls (open exit side stays traversable once landing settles).
- **Lighting & Shadows:** Warm-amber/flickering emergency overhead cage light (`PointLight` / emissive fixture) controlled by sequence & graphics quality; cabin beams and walls cast/receive shadows.
- **Dependencies & Shared Resources:** `buildElevators.js`, `ElevatorExitSequence.js`, `spawnSequenceStages.js`, `shaftDepthShader.js`, `buildElevatorShafts.js`, `gridCollision.js`, `HorrorAudioEngine.js`.
- **Level/Procedural Variations:** Automatically rotates to match the open corridor direction of every procedural maze start cell; can be toggled independently in Developer Sandbox.

---

### Prop 14: Emergency Extraction Elevator (`extraction_elevator`)
- **Exact Identifiers:** `ENVIRONMENTAL_OBJECT_TYPES.EXTRACTION_ELEVATOR` (`'extraction_elevator'`), builder `createExtractionElevator` (`buildElevators.js`), sequence controller `ElevatorExtractionSequence` (`ElevatorExtractionSequence.js`).
- **Purpose & Visual Appearance:** Reinforced clean/maintained emergency extraction lift marking the level exit. Features clean diamond-plate deck, 4-leaf bi-parting telescoping steel doors, heavy portal surround header, control pedestal (status screen, keycard slot reader, illuminated call button), dual emergency warning beacons, top crosshead, dual grooved traction sheaves, and tension cables rising up to `y = 17.8m` into the exit shaft.
- **Geometry & Dimensions (`buildElevators.js`):**
  - Deck top height: `0.06m`; cabin half-span `1.44m`; entry threshold ramp `0.40m`; outer bound `1.84m`.
  - Bi-parting telescoping doors (`leftOuter`, `leftInner`, `rightInner`, `rightOuter`) smoothly interpolate open/closed (`p ∈ [0, 1]`).
  - Control pedestal located in local elevator space at `x = -1.44m, z = -1.48m` (next to the open doorway).
  - Tension cables extend up to `y = 17.8m` with `applyShaftDepthDarknessShader`.
- **Materials, Colors & Textures:** Procedural `getElevatorTextureSet` clean industrial variants (clean diamond plate, clean panel steel, crisp hazard stripes) plus emissive status screen, keycard reader LED, call button, and emergency beacons whose colors react dynamically to lock and extraction states.
- **Positioning, Rotation & Placement Rules:** Centered on `maze.exit` cell via `resolveElevatorLayout(maze, 'exit')`, facing the open approach corridor. Coordinates with `buildElevatorShafts.js` exit hoistway (`exitShaftTopY = 25.4m`).
- **Animation, Physics & Collision:**
  - Driven by `ElevatorExtractionSequence` (`IDLE` -> `ENTERING` -> `DOORS_CLOSING` -> `LOCK_PAUSE` -> `ASCENDING` -> `COMPLETE`): slides bi-parting doors closed (`onExtractionDoorsClose`), pauses for electromagnetic engagement (`onExtractionLockPause`), accelerates cabin upward into the shaft (`onExtractionDepart`) while syncing counterweight cables and shaft lighting via `syncExtractionShaftState`.
  - Solid collision via `getExtractionElevatorColliderDescriptors`: 4 corner stanchions, 3 closed bulkheads, control pedestal console (`x=-1.44, z=-1.48`), plus closed doors when locked.
- **Lighting & Shadows:** Practical interior cabin light + dual warning beacons + emissive display/header signage; shadows cast/received by frame and doors; invalidates overhead & flashlight shadow caches when lock/door state changes.
- **Dependencies & Shared Resources:** `buildElevators.js`, `ElevatorExtractionSequence.js`, `buildElevatorShafts.js`, `shaftDepthShader.js`, `gridCollision.js`, `HorrorAudioEngine.js`.
- **Level/Procedural Variations:** Present at every level exit; initial locked/unlocked state is controlled by level keycard requirements (`keycard_exit_lock`, #15).

---

### Prop 15: Keycard Exit Gate Lock (`keycard_exit_lock`)
- **Exact Identifiers:** `ENVIRONMENTAL_OBJECT_TYPES.KEYCARD_EXIT_LOCK` (`'keycard_exit_lock'`), state APIs `setExtractionElevatorState` / `updateExtractionElevator` / `setExitGateState` (`buildElevators.js`, `buildMazeMeshes.js`), `syncExtractionShaftState` (`buildElevatorShafts.js`), and `MazeSceneEngine.setExitLocked`.
- **Purpose & Visual Appearance:** Security lockdown apparatus and visual/behavioral state layer integrated directly onto the `extraction_elevator` (#14) and exit hoistway (`elevator_shafts`, #21). When locked, clamps a physical electromagnetic security crossbar (`lockBarGroup`) across the closed elevator doors and shifts console screens, reader LEDs, warning beacons, and shaft status indicators to red/orange alert; upon unlocking (collecting all required Resonance Keycards), retracts the crossbar, triggers an emerald unlock flash, opens the bi-parting doors, and switches indicators to green/emerald.
- **Geometry & Dimensions:**
  - `lockBarGroup`: Heavy electromagnetic security crossbar assembly spanning the extraction doorway with end-clamps and emissive lock status strips (defined inside `createExtractionElevator` in `buildElevators.js`).
  - Integrated status surfaces: control pedestal display screen, keycard slot LED ring, call button glow, overhead doorway header strip, and exit shaft beacon accents.
- **Materials, Colors & Textures:**
  - **Locked state:** Red/orange alert palette (`0xef4444` primary alert red, `0xf97316` warning orange), doors clamped at `p = 0`, crossbar engaged.
  - **Unlocked state:** Emerald/green ready palette (`0x10b981` primary green, `0x6ee7b7` highlight mint), `0.85s` unlock flash burst (`unlockFlash`), crossbar retracted, doors open (`p = 1`).
  - **Extracting state:** Amber/emerald ascent indicators synced across cabin beacons and shaft lights.
  - High-contrast accessibility mode updates exit gate outline colors via `syncExitGateOutlineColor`.
- **Positioning, Rotation & Placement Rules:** Mounted directly to the `extraction_elevator` doorway/console and `exitShaft` hoistway. In Developer Sandbox, can be toggled independently (`isSandboxItemEnabled`) to test locked vs. unlocked extraction behavior.
- **Animation, Physics & Collision:**
  - `MazeSceneEngine.setExitLocked(locked, options)`:
    - Cancels any active extraction sequence if re-locked.
    - Updates `setExitGateState` (retracting/engaging `lockBarGroup` and opening/closing doors).
    - Invalidates overhead ceiling-light and player flashlight shadow caches when lock state toggles.
    - Syncs `syncExtractionShaftState` on `this._elevatorShaftsGroup`.
    - Triggers `gate_unlock` burst particles (via `CollectibleManager`) and audio (`HorrorAudioEngine.onGateUnlocked` -> `triggerGateUnlockCue`).
  - Blocks player entry into the extraction elevator while locked.
- **Lighting & Shadows:** Emissive color transitions + beacon intensity shifts; shadow cache invalidation ensures closed vs. open doors cast accurate shadows immediately.
- **Dependencies & Shared Resources:** `buildElevators.js`, `buildElevatorShafts.js`, `buildMazeMeshes.js`, `MazeSceneEngine.js` (lines 2393–2438), `HorrorAudioEngine.js`.
- **Level/Procedural Variations:** Automatically locked on levels requiring Resonance Keycards (`totalKeys > 0`) until all keycards are collected; unlocked by default when no keycards are required or when disabled in sandbox.

---

### Prop 16: Safe Hazard Decoy Fixtures (`hazard_decoys`)
- **Exact Identifiers:** `ENVIRONMENTAL_OBJECT_TYPES.HAZARD_DECOYS` (`'hazard_decoys'`), placement functions in `hazardPlacement.js`, geometry builders & `stepWaterTankDecoys` in `buildHazards.js`.
- **Purpose & Visual Appearance:** Nine visually matching, **100% non-lethal** environmental camouflage fixture layers placed throughout the maze so players cannot trivially spot real hazards by silhouette alone. They reuse the exact pooled geometries and `HAZARD_PALETTE` materials of their active hazard counterparts, but never trigger, collapse, shock, scald, or deal damage.
- **The 9 Included Decoy Sub-Layers (Verified Complete):**
  1. **`maze-floor-grate-decoys`** (`placeFloorGrateDecoys` / `buildFloorGrateDecoys`): Flush intact cast-iron corridor floor grates (`grateIron: 0x353f4c`, `grateCurb: 0x262f3b`, `grateBolt: 0x5c6773`, `gratePit: 0x05080e`, `grateSubPipe: 0x151e2b`) over dark shallow drainage pits (uses `resolveFloorGrateCutouts` floor cutouts). Never collapses.
  2. **`maze-wall-collapse-decoys`** (`placeWallCollapseDecoys` / `buildWallCollapseDecoys`): Intact/hairline-cracked concrete wall sections matching `WALL_COLLAPSE_CRACK_LAYOUT` (`wallConcrete`, `wallCrack`, `wallCavity`, `wallRebar`). Never bursts outward.
  3. **`maze-water-tank-decoys`** (`placeWaterTankDecoys` / `buildWaterTankDecoys` + `stepWaterTankDecoys`): Structurally sound overhead industrial steel water tanks (wall-backed and ceiling-only variants; `tankSteel: 0x3b4a59`, `tankRust: 0x5c3422`, `tankBracket: 0x2a333e`, `tankPipe: 0x465564`, `waterLeak: 0x67b7d8`). **Only animated decoy layer**: `stepWaterTankDecoys` (called every frame in `MazeSceneEngine.js` line 12017) animates occasional slow condensation water drips (`decoyDripsInst` `InstancedMesh`, duty cycle `decoyDripDuty = 0.32`, parabolic fall `startY * (1 - u²)`, hidden when `reducedMotion = true`). Never falls.
  4. **`maze-suspended-machinery-decoys`** (`placeSuspendedMachineryDecoys` / `buildSuspendedMachineryDecoys`): Overhead hoists/gantries (`wallGantryDecoys` and `ceilGantryDecoys`; `machineryGantry: 0x1e2a3c`, `machineryHousing: 0x3b4856`, `machineryStripe: 0xb58524`, `machineryChain: 0x4d5764`, `machineryRust: 0x563222`). Never drops.
  5. **`maze-ventilation-duct-decoys`** (`placeVentilationDuctDecoys` / `buildVentilationDuctDecoys`): Overhead galvanized duct segments (`decoyBodyGalvGeo`, `decoyBodyHardwareGeo`, `decoyBodyRustGeo`, `decoyBodyCavityGeo`) + wall bulkhead collars (`decoyBulkheadGalvGeo`) + structural hangers matching `CEILING_VENT_PALETTE`. Never detaches.
  6. **`maze-ceiling-collapse-decoys`** (`placeCeilingCollapseDecoys` / `buildCeilingCollapseDecoys`): Intact/weathered overhead ceiling slab spall patches (`ceilingConcrete`, `ceilingSpall`, `ceilingCavity`, `ceilingCrack`, `ceilingRebar`). Never drops rubble.
  7. **`maze-electrical-wiring-decoys`** (`placeElectricalWiringDecoys` / `buildElectricalWiringDecoys`): De-energized wall-mounted and ceiling-mounted conduit boxes, locker-blue enclosures, caution plaques, and bundled cables (`wiringConduit: 0x4c5868`, `wiringHardware: 0x2b3440`, `wiringCable: 0x1a1f27`, `wiringCopper: 0xc8743a`, `wiringCaution: 0xb48a28`). Never sparks or arcs.
  8. **`maze-steam-pipe-decoys`** (`placeSteamPipeDecoys` / `buildSteamPipeDecoys`): Pressurized-looking wall and ceiling steam pipe runs with flanged collars and gaskets. Never vents scalding steam.
  9. **`maze-falling-pipes-decoys`** (`placeFallingPipesDecoys` / `buildFallingPipesDecoys`): Securely bracketed overhead wall and ceiling industrial pipe bundles. Never falls.
  - *Note on 10th Hazard Type (`rotten_furniture_collapse`):* Intentionally has **no separate decoy layer** in `hazardPlacement.js` / `buildHazards.js`, because regular environmental furniture props (`storage_shelf`, `storage_locker`, `filing_cabinet`, etc.) already provide visual camouflage.
- **Placement Rules & Coexistence:**
  - Each layer computes its target count via `resolveEnvironmentalCamouflageDecoyTargetCount(walkableCount)` (or dedicated constants in `hazardPlacement.js`) and calls `collectDecoyExclusions` to avoid start/exit cells, active hazards, hiding spots, collectibles, and conflicting wall faces.
  - Developer Sandbox supports cycling all 9 decoy layers via `placeSandboxHazardDecoysWithReport` (`DECOY_LAYER_KEYS`).
- **Materials, Shadows & Instancing:** Heavily instanced (`THREE.InstancedMesh`) using pooled geometries (`hazardGeoPool`) and pooled materials (`hazardMatPool`) shared with active hazards; disposed via `disposeHazardPools()`.
- **Dependencies & Shared Resources:** `hazardPlacement.js`, `hazardTypes.js`, `buildHazards.js`, `buildMazeMeshes.js`, `buildStructuralDeterioration.js` (exclusions), `MazeSceneEngine.js` (`stepWaterTankDecoys`).

---

### Prop 17: Ceiling Lights (`ceiling_lights`)
- **Exact Identifiers:** `ENVIRONMENTAL_OBJECT_TYPES.CEILING_LIGHTS` (`'ceiling_lights'`), `buildCeilingLights`, `stepCeilingLights`, `syncCeilingLightsQuality`, `invalidateOverheadShadowCache`, `disposeCeilingLightsPools` (`src/game/three/buildCeilingLights.js`).
- **Purpose & Visual Appearance:** Industrial facility overhead lighting fixtures mounted to the ceiling soffit/beams, creating tense pools of cool/warm fluorescent illumination punctuated by erratic flickering, burned-out dead fixtures, and periodic rolling sector power outages.
- **Geometry & Dimensions:**
  - Three distinct architectural fixture designs:
    1. `recessed_panel` — Flush/recessed troffer light housing with diffuser frame.
    2. `cage_bulkhead` — Wire-caged industrial bulkhead sconce/ceiling lamp.
    3. `fluorescent_batten` — Twin-tube suspended fluorescent batten with reflector hood.
  - Three operational states: `working`, `flickering`, `burned_out`.
  - All static fixture housings, metal cages, diffusers, and emissive lenses are merged/instanced and spatially chunked (`createMazeChunkLayout`).
- **Materials, Colors & Textures:**
  - Metal housings reuse `getGalvanizedMetalTextureSet` (from `buildCeilingVents.js`).
  - Soft volumetric glow halos use a procedural radial falloff `THREE.DataTexture` built inside `buildCeilingLights.js` (additive/transparent halo quads below active lenses).
  - Emissive bulb/diffuser materials dynamically modulate brightness per fixture state and outage phase.
- **Positioning, Rotation & Placement Rules:** Deterministically placed across corridor ceiling bays (`${seed}-ceiling-lights-v1`), avoiding elevator shaft cutouts, ceiling hazards, and overlapping ceiling vents/beams.
- **Animation, Interaction & Dynamic Lighting (`stepCeilingLights`):**
  - **Rolling Power Outage State Machine:** Periodically sweeps brief brownouts/outages across corridors (respects `reducedMotion`).
  - **Pooled Dynamic Lights (Budgeted by Quality Preset):**
    - `PointLight` pool: `0` (performance) / `2` (balanced) / `4` (high) nearest active fixtures smoothly reassigned with distance hysteresis to prevent popping.
    - Shadow-casting overhead `SpotLight` pool: `0` or `1` cached shadow-map light with dynamic shadow-caster hash + `invalidateOverheadShadowCache()` triggered when doors/props move.
  - **Audio Hook:** Drives `HorrorAudioEngine.updateCeilingLights(ceilingLightsGroup, context)` for localized fluorescent hum, ballast buzz, flicker pops, and power-outage drops.
- **Dependencies & Shared Resources:** `buildCeilingLights.js`, `buildCeilingVents.js` (`getGalvanizedMetalTextureSet`), `geometryOptimization.js`, `spatialChunking.js`, `sharedResources.js`, `MazeSceneEngine.js`, `HorrorAudioEngine.js`.
- **Level/Procedural Variations:** Quality synced live via `syncCeilingLightsQuality`; brightness override supported for Developer Sandbox.

---

### Prop 18: Ceiling Ventilation Ducts & Grilles (`ceiling_vents`)
- **Exact Identifiers:** `ENVIRONMENTAL_OBJECT_TYPES.CEILING_VENTS` (`'ceiling_vents'`), `buildCeilingVents`, `syncCeilingVentsQuality`, `getGalvanizedMetalTextureSet`, `disposeCeilingVentsPools` (`src/game/three/buildCeilingVents.js`).
- **Purpose & Visual Appearance:** Continuous overhead sheet-metal HVAC ductwork network running along corridor axes, complete with X/Z main rectangular trunks, flanged seam collars, hanger rods, branch takeoffs, tapered reducers, 90° elbows, dark interior cavity voids, and louvered intake/exhaust grilles.
- **Geometry & Dimensions:**
  - Procedural network routed along maze corridor runs: main trunks (X and Z axes), branch takeoffs, reducers, elbows, hanger brackets, and **4 distinct grille designs**.
  - **4 weathering conditions:** `intact`, `dusty`, `damaged`, `corroded`.
  - Built via face-culled merged boxes (`buildMergedBoxesWithCulling`) and spatially chunked (`buildChunkedLayerNode`).
- **Materials, Colors & Textures:**
  - **Shared Procedural Texture Generator (`getGalvanizedMetalTextureSet`):** Generates spangled galvanized zinc-steel `DataTexture` triplet (`map`, `roughnessMap`, `bumpMap`) at `ventSize × ventSize` (`64 / 128 / 256` per `TEXTURE_QUALITY_PRESETS`). **Crucial shared resource** reused by `ceiling_lights` (#17), `ceiling_electrical` (#19), `elevator_shafts` (#21), and `buildHazards.js` (`hazard_decoys` #16).
  - Palette (`CEILING_VENT_PALETTE`): `ductSteel`, `hardwareIron`, `cavityVoid`, plus corroded/rust accents.
- **Positioning, Rotation & Placement Rules:** Mounted beneath ceiling soffit (`y < 4.2m`), routing around elevator shaft cutouts (`resolveElevatorShaftCutouts`) and avoiding structural beam collisions.
- **Animation, Physics & Collision:** Purely static overhead architecture; above player head height (no player collision).
- **Lighting & Shadows:** Spatially chunked static meshes; receives shadow, shadow casting gated by performance/quality settings.
- **Dependencies & Shared Resources:** `buildCeilingVents.js`, `buildMazeCeiling.js`, `buildElevatorShafts.js`, `geometryOptimization.js`, `spatialChunking.js`, `sharedResources.js`, `mazeSurfaceTextures.js`.
- **Level/Procedural Variations:** Deterministic duct topology per maze seed; material quality live-switched via `syncCeilingVentsQuality`.

---

### Prop 19: Ceiling Conduit & Junction Boxes (`ceiling_electrical`)
- **Exact Identifiers:** `ENVIRONMENTAL_OBJECT_TYPES.CEILING_ELECTRICAL` (`'ceiling_electrical'`), `buildCeilingElectrical`, `syncCeilingElectricalQuality`, `disposeCeilingElectricalPools` (`src/game/three/buildCeilingElectrical.js`).
- **Purpose & Visual Appearance:** Overhead industrial electrical distribution infrastructure running along corridor ceilings and soffit edges: EMT steel conduit pipes, perforated cable trays, junction boxes with mounting straps, sagging cable loops, and local power feeds dropping into ceiling light fixtures and vent units.
- **Geometry & Dimensions:**
  - Enforces minimum overhead clearance **`>= 3.05m`** above the floor so player camera and props never intersect hanging loops.
  - Consolidates all geometry into **3 merged/chunked material layers** (galvanized conduit/trays, dark hardware/junction boxes, matte black sagging cables).
  - **3 condition states:** `intact`, `aged`, `damaged` (damaged sections include sagging wire loops and misaligned conduit couplings).
- **Materials, Colors & Textures:** Reuses `getGalvanizedMetalTextureSet` (from `buildCeilingVents.js`) for EMT conduits and cable trays, paired with dark hardware steel and matte rubber cable materials.
- **Positioning, Rotation & Placement Rules:** Traces corridor ceilings and routes feeds toward placed `ceiling_lights` (#17) and `ceiling_vents` (#18), avoiding elevator shaft cutouts and ceiling hazards.
- **Animation, Physics & Collision:** Static overhead visual layer; no collision.
- **Lighting & Shadows:** Spatially chunked; receives shadows; lightweight draw call footprint (3 material buckets per chunk).
- **Dependencies & Shared Resources:** `buildCeilingElectrical.js`, `buildCeilingVents.js` (`getGalvanizedMetalTextureSet`), `buildMazeCeiling.js`, `geometryOptimization.js`, `spatialChunking.js`, `sharedResources.js`.
- **Level/Procedural Variations:** Seed-driven routing and damage pockets; texture/material quality synced via `syncCeilingElectricalQuality`.

---

### Prop 20: Structural Concrete Deterioration (`structural_deterioration`)
- **Exact Identifiers:** `ENVIRONMENTAL_OBJECT_TYPES.STRUCTURAL_DETERIORATION` (`'structural_deterioration'`), `buildStructuralDeterioration`, `syncStructuralDeteriorationQuality`, `disposeStructuralDeteriorationPools` (`src/game/three/buildStructuralDeterioration.js`).
- **Purpose & Visual Appearance:** True **3D physical concrete damage geometry** (not flat decals) sculpted onto walls, ceilings, beams, ribs, and floors: jagged concrete spalls, terraced delamination pockets, darkened aggregate cavities, deeply recessed multi-branch fracture cracks, oxidized exposed rebar rods, wall-foot concrete chips, and floor slab expansion-joint spalls.
- **Geometry & Dimensions:**
  - **6 Deterioration Profiles (`DETERIORATION_PROFILES`):**
    1. `hairline_branch_crack`
    2. `chipped_edge_spall`
    3. `shallow_recessed_spall`
    4. `deep_cavity_fracture`
    5. `exposed_rebar_break`
    6. `formwork_seam_delamination`
  - **Surface-Specific Damage Families:**
    - Walls (`WALL_DAMAGE_FAMILIES`, max wall protrusion `0.042m`, max floor chip reach `0.135m`, min clear span width `0.56m`): `angular_slab_peel`, `formwork_seam_delamination`, `corner_shear_fracture`, `terraced_multi_depth_spall`, `multi_branch_crack_network`.
    - Ceilings (`CEILING_DAMAGE_FAMILIES` across `soffit`, `beam`, `rib`): `soffit_slab_delamination`, `beam_edge_spall`, `rib_shear_fracture`, `ceiling_branch_crack_network`.
    - Floors (`FLOOR_DAMAGE_FAMILIES`, relief clamped to `[0.002m, 0.014m]`, wall skirt margin `0.175m`, pilaster skirt margin `0.245m`): `slab_expansion_joint_spall`, `floor_flake_pockmark`, `corridor_corner_impact_fracture`, `floor_settlement_crack`.
  - Wall candidate budget: `clamp(round(candidates * 0.15 * seedDensityFactor * densityScale), min(6, candidates), round(98 * densityScale))`, with quality density scaling `QUALITY_DENSITY_SCALE = { performance: 0.58, balanced: 0.82, high: 1.0 }`.
- **Materials, Colors & Textures (`STRUCTURAL_DETERIORATION_PALETTE`):**
  - `spallConcrete` (`0x2f405b`, `roughness=0.95`, `bumpScale=0.062`, `polygonOffset -1/-1`, `mazeSurface.wall` triplet)
  - `cavityInterior` (`0x182130`, `roughness=0.97`, `bumpScale=0.072`, `polygonOffset -2/-2`, `mazeSurface.wall` triplet)
  - `fracturedCrack` (`0x0f1520`, `roughness=0.98`, `bumpScale=0.04`, `polygonOffset -3/-3`)
  - `exposedRebar` (`0x452b20`, `roughness=0.94`, `metalness=0.16`, `bumpScale=0.042`, `propTexSet.rustMetal` triplet)
  - `ceilingSpallConcrete` (`0x28384f`, `mazeSurface.ceiling` triplet), `ceilingCavityInterior` (`0x151e2c`)
  - `floorSpallConcrete` (`0x1f2d43`), `floorCavityInterior` (`0x101724`)
  - All materials enable `vertexColors: true` for ambient-occlusion edge darkening and regional tone matching.
- **Positioning, Rotation & Placement Rules:**
  - Uses regional 2D smooth-value stress noise (`sampleRegionalDamageField`) to create quiet intact zones alongside heavily weathered wings.
  - Comprehensive spatial-hash exclusion (`createBoxSpatialHash`) against **all** environmental props (including `DEFAULT_WALL_PROP_HEIGHTS`), active hazards, all 9 hazard decoys, hiding spots (including wall alcoves and floor hatches), elevator shaft cutouts, and wall pilasters so 3D spalls never Z-fight or intersect mounted fixtures.
- **Animation, Physics & Collision:** Static 3D surface relief (max protrusion `4.2cm` wall / `1.4cm` floor); zero collision impact.
- **Lighting & Shadows:** Spatially chunked via `buildChunkedLayerNode`; primary 3D wall spall rim optionally casts shadow (`cast3dShadows`), all cavities/cracks/floor/ceiling layers set `castShadow: false, receiveShadow: true`.
- **Dependencies & Shared Resources:** `buildStructuralDeterioration.js`, `environmentalPropPlacement.js`, `buildEnvironmentalProps.js` (`getEnvironmentalPropTextureSet`), `hazardPlacement.js`, `hidingSpotPlacement.js`, `hidingConfig.js`, `buildElevatorShafts.js`, `buildMazeCeiling.js`, `mazeSurfaceTextures.js`, `spatialChunking.js`, `sharedResources.js`.
- **Level/Procedural Variations:** Density scales with graphics quality preset (`0.58 / 0.82 / 1.0`); textures live-synced via `syncStructuralDeteriorationQuality`.

---

### Prop 21: Vertical Elevator Shaft Interiors (`elevator_shafts`)
- **Exact Identifiers:** `ENVIRONMENTAL_OBJECT_TYPES.ELEVATOR_SHAFTS` (`'elevator_shafts'`), `buildElevatorShafts`, `resolveElevatorShaftCutouts`, `subtractCutoutRectsFromBoxes`, `syncElevatorShaftsLighting`, `syncElevatorShaftsQuality`, `syncExtractionShaftState`, `disposeElevatorShaftPools` (`src/game/three/buildElevatorShafts.js`, `src/game/three/shaftDepthShader.js`).
- **Purpose & Visual Appearance:** Towering vertical concrete and steel hoistway shafts rising above both the `broken_start_elevator` (#13) and `extraction_elevator` (#14), creating dramatic vertical depth when players look upward. Includes ribbed reinforced-concrete shaft walls, vertical steel guide rails, moving counterweight assemblies with tensioned hoist cables, speed-governor sheaves and tensioners, sealed blind hoistway landings with stenciled subterranean floor plaques (`B-04`, `B-03`, `B-02`, `B-01`), structural cross-bracing, ladders/catwalks, and practical shaft service lights.
- **Geometry & Dimensions (`ELEVATOR_SHAFT_CONFIG` in `shaftDepthShader.js` & `buildElevatorShafts.js`):**
  - Ceiling cutout dimensions: **`3.08m × 3.08m`** centered over `maze.start` and `maze.exit` (`resolveElevatorShaftCutouts` subtracts these rects from `buildMazeCeiling.js` and `buildMazeMeshes.js` ceiling/deck boxes).
  - Shaft heights: `startShaftTopY = 22.8m`, `exitShaftTopY = 25.4m`.
  - Counterweight cables use a shared unit cylinder geometry (`sharedUnitCwRopeGeo`) scaled dynamically as the counterweight translates opposite the extraction cabin.
  - Sub-meshes tagged with `minQuality` (`'performance'`, `'balanced'`, `'high'`) so fine conduit/ladder/bracket detail steps down cleanly on lower presets (`syncElevatorShaftsQuality`).
- **Materials, Colors, Textures & Custom Shader:**
  - **Custom GLSL Shader (`shaftDepthShader.js`, `applyShaftDepthDarknessShader`, `customProgramCacheKey = 'elevator-shaft-depth-v3'`):** Injects vertical world-Y exponential/smoothstep depth attenuation (`computeShaftDepthVisibility`) into standard materials via `onBeforeCompile`, seamlessly plunging upper shaft walls, guide rails, cables, and plaques into abyssal darkness near the top of the hoistway without sharp clipping edges.
  - **Procedural Wire-Rope Texture Triplet (`getWireRopeTextureSet`):** `64×64` helical multi-strand steel wire-rope `DataTexture` triplet (`albedo`, `roughness`, `bump`) with per-span UV scaling (`scaleGeometryUVs`).
  - **Procedural Stencil Plaque Atlas (`getShaftPlaqueAtlasTexture`):** `256×256` 4-band procedural stencil texture rendering `B-04`, `B-03`, `B-02`, `B-01` using a 5×7 bitmap glyph table (`STENCIL_GLYPHS_5X7`), with separate weathered/clean variants for start vs. exit shafts.
  - Reuses `getMazeSurfaceTextureSet` concrete textures and `getGalvanizedMetalTextureSet` steel textures.
- **Positioning, Rotation & Placement Rules:** Anchored to `maze.start` and `maze.exit` using `resolveElevatorLayout` so guide rails, counterweight bay, and blind landings align with the elevator's open corridor face.
- **Animation, Physics & Collision:**
  - `syncExtractionShaftState`: Animates counterweight vertical displacement and counterweight cable scaling inversely to extraction elevator `departureProgress`, and switches exit-shaft status light colors (`locked` red/orange -> `unlocked` green -> `extracting` amber/emerald).
  - `syncElevatorShaftsLighting`: Syncs practical shaft `PointLight` intensities and flicker with engine lighting state and `reducedMotion`.
  - Above ceiling height (no floor collision).
- **Lighting & Shadows:** Dedicated practical shaft `PointLight`s (`decay = 2`) with quality-tier gating; shader depth-darkness blends upper geometry into ambient void.
- **Dependencies & Shared Resources:** `buildElevatorShafts.js`, `shaftDepthShader.js`, `buildElevators.js`, `buildCeilingVents.js`, `mazeSurfaceTextures.js`, `geometryOptimization.js`, `sharedResources.js`, `MazeSceneEngine.js`.
- **Level/Procedural Variations:** Start shaft (`22.8m`, corroded/damaged derelict state) vs. Exit shaft (`25.4m`, operational emergency extraction hoistway with live lock-state lighting).

---

### Prop 22: Surface Imperfections & Facility Graffiti (`surface_imperfections_graffiti`)
- **Exact Identifiers:** `ENVIRONMENTAL_OBJECT_TYPES.SURFACE_IMPERFECTIONS_GRAFFITI` (`'surface_imperfections_graffiti'`), `buildFloorImperfectionMesh`, `buildWallImperfectionMesh`, `buildCeilingImperfectionMesh`, `buildSelectiveGraffitiMesh`, `getMazeSurfaceTextureSet`, `applyWorldSpaceConcreteShader` (`src/game/three/mazeSurfaceTextures.js`, invoked from `buildMazeMeshes.js` and `buildMazeCeiling.js`).
- **Purpose & Visual Appearance:** Procedural surface-detail decal layers and facility markings overlaid onto concrete floors, walls, and ceiling soffits to eliminate repetitive tiling and tell environmental stories of decay, industrial signage, foot traffic, grease spills, and panicked survivor markings.
- **Geometry & Dimensions (4 Chunked Quad Decal Layers):**
  1. **`maze-walls-graffiti`** (`buildSelectiveGraffitiMesh`, `wallOffset = CELL_SIZE / 2 + 0.014 = 2.014m`):
     - Count: `clamp(round(candidates * 0.032), 2, 12)` per maze; Manhattan spacing `>= 4` cells; never placed in start/exit cells.
     - Size: `halfW = (0.64..1.08) * 0.95m`, `halfH = min(bodyHeight * 0.34, halfW * (0.68..0.98))`, random tilt `±0.055 rad`, opacity `0.54..0.82`.
     - **3×3 Graffiti Atlas (`buildGraffitiAtlasTexture`, `GRAFFITI_ATLAS_UVS`, 9 non-repeating bag variants):**
       - `0`: Sector stencil `"S-04"` + datum bars + rust slash (ochre/rust)
       - `1`: Wing stencil `"B-12"` + smudged datum underline (slate ink/soot)
       - `2`: Sector stencil `"SEC-2"` + crossed slash (ochre/soot)
       - `3`: Scratched chalk tally marks (asymmetric 5-group clusters)
       - `4`: Crossed dried-rust directional arrow
       - `5`: Soot smudge + caution ring & X
       - `6`: Pipe/drain zone `"W-7"` + downward warning chevrons
       - `7`: Faded industrial diagonal hazard stripes
       - `8`: Soot smear + scratched `"NO"` warning glyph
     - Horizontal U-flip restricted to non-text indices (`3..8`) so stencils stay readable.
  2. **`maze-walls-imperfections`** (`buildWallImperfectionMesh`, `wallOffset = CELL_SIZE / 2 + 0.006 = 2.006m`):
     - Zone-archetype weighted placement (`WALL_ZONE_POOLS`, `WALL_CORNER_POOL`, anti-repeat neighbor suppression).
     - **4×4 Wall Detail Atlas (`buildWallDetailAtlasTextures`, `WALL_DETAIL_ATLAS_UVS`, 16 variants with albedo + bump + roughness atlases):**
       `0` branching hairline crack, `1` vertical settlement crack, `2` chipped concrete aggregate cavity, `3` troweled mortar repair patch, `4` peeling ochre paint, `5` detached slate-teal dado paint, `6` diagonal equipment impact scrapes, `7` drilled anchor scars, `8` iron-oxide rust bleed, `9` chalky mineral efflorescence, `10` worn diagonal hazard stripe, `11` eroded stencil `"A-4"`, `12` casting honeycomb voids, `13` crazed map-cracking, `14` electrical arc carbon soot scorch, `15` dried lime seepage trace.
  3. **`maze-floor-imperfections`** (`buildFloorImperfectionMesh`, `yFloorDecal = 0.0045m`, excludes floor cutouts such as grates/hatches):
     - Corridor-topology aware (straight runs vs. corners/junctions vs. near start/exit thresholds; `FLOOR_ZONE_POOLS`).
     - **4×4 Floor Detail Atlas (`buildFloorDetailAtlasTextures`, `FLOOR_DETAIL_ATLAS_UVS`, 16 variants with albedo + bump + roughness atlases):**
       `0` hairline shrinkage cracks, `1` slab fracture with chipped pockets, `2` floor spall aggregate cavity, `3` troweled cement patch, `4` resurfacing skim-coat patch, `5` directional boot/heel foot-traffic scuffs, `6` heavy crate drag gouges, `7` wall-base dirt/grit buildup, `8` dried oil/hydraulic grease stain, `9` iron-oxide rust ring & anchor pit, `10` dried water puddle mineral tide ring, `11` faded ochre safety line, `12` abraded bay stencil `"B-04"`, `13` peeling slate-teal epoxy coating, `14` tool-drop impact star fracture, `15` crazed map-cracking & salt erosion.
  4. **`maze-ceiling-imperfections`** (`buildCeilingImperfectionMesh`, `yCeilingDecal = soffitY - 0.008m`, excludes elevator shaft cutouts):
     - Samples `CEILING_SOFFIT_POOLS` (`chance ∈ [0.07, 0.22]`, alpha `0.24..0.58`), reusing the 4×4 detail atlas with soffit-oriented normals.
- **Materials, Shaders & Rendering Configuration (`getMazeSurfaceTextureSet`):**
  - All decal layers use pooled `MeshStandardMaterial` with `vertexColors: true`, `transparent: true`, `alphaTest: 0.02`, `depthWrite: false`, `metalness: 0.01–0.015`, and `polygonOffset: true`:
    - `graffitiMaterial`: `roughness: 0.95`, `envMapIntensity: 0.32`, `polygonOffsetFactor: -2, polygonOffsetUnits: -2` (layered cleanly above wall imperfections).
    - `wallDetailMaterial`: `bumpScale: 0.052`, `roughness: 1.0` (modulated by `roughnessMap`), `envMapIntensity: 0.32`, `polygonOffsetFactor: -1, polygonOffsetUnits: -1`.
    - `floorDetailMaterial`: `bumpScale: 0.050`, `roughness: 1.0` (modulated by `roughnessMap`), `envMapIntensity: 0.30`, `polygonOffsetFactor: -1, polygonOffsetUnits: -1`.
  - Atlas resolution scales with `TEXTURE_QUALITY_PRESETS`: `atlasSize = 128 / 256 / 512`, `atlasDataSize = 64 / 128 / 256`.
  - Companion Base Surface Shader (`applyWorldSpaceConcreteShader`): Injects world-space low-frequency concrete weathering (`WORLD_WEATHER_COMMON_GLSL`, `getConcreteFragmentColorGlsl` modes `'floor'`, `'wall'`, `'cap'`, `'ceiling'`) onto base maze geometry beneath these decals so base slabs and decals share seamless macro-weathering.
- **Animation, Physics & Collision:** Purely static chunked decal geometry; zero collision, `castShadow = false`, `receiveShadow = true`.
- **Dependencies & Shared Resources:** `mazeSurfaceTextures.js`, `buildMazeMeshes.js`, `buildMazeCeiling.js`, `spatialChunking.js`, `sharedResources.js`, `worldCoords.js`, `rng.js`.
- **Level/Procedural Variations:** Seed-driven zone archetypes and regional wear; live quality swaps via `syncMazeGroupSurfaceTextures` and `syncWorldSpaceConcreteQuality`.

---

## 4. Lifecycle, Audio & Engine Integration Summary

| Lifecycle Phase | Engine / Controller Entry Point | Environmental Props Affected |
|---|---|---|
| **Level Generation** | `placeEnvironmentalProps` / `placeHazards` / `place*Decoys` | #1–#12, #16 |
| **Scene Construction** | `buildMazeMeshes` -> `buildEnvironmentalProps`, `buildElevators`, `buildElevatorShafts`, `buildCeilingLights`, `buildCeilingVents`, `buildCeilingElectrical`, `buildStructuralDeterioration`, `build*Decoys`, `build*ImperfectionMesh`, `buildSelectiveGraffitiMesh` | All 22 |
| **Collision Registration** | `buildPropCollisionIndex` (`propCollision.js`), `getStartElevatorColliderDescriptors`, `getExtractionElevatorColliderDescriptors` (`buildElevators.js`) -> `gridCollision.js` | #1–#10, #13, #14, #15 |
| **Per-Frame Update** | `EnvironmentalFurnitureController.update`, `stepCeilingLights`, `syncElevatorShaftsLighting`, `stepWaterTankDecoys`, `ElevatorExitSequence.update`, `ElevatorExtractionSequence.update` | #1–#4, #6–#8, #13–#17, #21 |
| **State / Lock Sync** | `MazeSceneEngine.setExitLocked` -> `setExitGateState` + `syncExtractionShaftState` + `invalidateOverheadShadowCache` | #14, #15, #17, #21 |
| **Graphics Quality Sync** | `syncEnvironmentalPropsQuality`, `syncCeilingLightsQuality`, `syncCeilingVentsQuality`, `syncCeilingElectricalQuality`, `syncStructuralDeteriorationQuality`, `syncElevatorShaftsQuality`, `syncMazeGroupSurfaceTextures`, `syncWorldSpaceConcreteQuality` | #1–#12, #17–#22 |
| **Audio Hooks** | `HorrorAudioEngine.playFurnitureCue` (15 cues), `updateCeilingLights`, `onStartElevatorDescent`, `onStartElevatorImpact`, `onGateUnlocked`, `onExtractionDoorsClose`, `onExtractionLockPause`, `onExtractionDepart` | #1–#4, #6–#8, #13–#15, #17 |
| **Level Reset & Disposal** | `EnvironmentalFurnitureController.reset/dispose`, `disposeMazeMeshes`, `clearSharedResourcePools` (`sharedResources.js`) | All 22 |
