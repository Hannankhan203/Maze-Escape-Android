# THE ABYSS — Environmental Props Asset Index

> **Key Finding:** The web implementation of all **22 environmental props** uses **ZERO external raster image files, ZERO external 3D model files (`.glb`/`.gltf`/`.obj`), ZERO external HDRI maps, and ZERO pre-recorded audio files (`.mp3`/`.wav`/`.ogg`)**. Every texture, decal atlas, volumetric halo, particle sprite, custom shader, and sound effect is **100% procedurally generated in code** at runtime.

---

## 1. Repository Binary Asset Audit (Verification)

A full scan of the web workspace (`src/` and `public/`) found only **2** non-code visual asset files in the entire repository, **neither** of which is used by any of the 22 environmental props:

| Repository File | Actual Usage | Used by Any of the 22 Props? |
|---|---|---|
| `src/assets/images/start_screen_background_1795627907701.jpg` | Start screen 2D React UI background (`StartScreen.jsx`) | **No** (excluded from package) |
| `public/favicon.svg` | HTML browser tab favicon (`index.html`) | **No** (excluded from package) |

---

## 2. Procedural `THREE.DataTexture` Assets (All Generated in Code)

All procedural textures follow `TEXTURE_QUALITY_PRESETS` (`performance` / `balanced` / `high`) in `mazeSurfaceTextures.js` unless noted as fixed-size.

| # | Asset / Texture Generator | Source File | Resolution (`perf / bal / high`) | Channels & Format | Corresponding Environmental Props |
|---|---|---|---|---|---|
| 1 | `buildProceduralPropTextures` (`rustMetal` triplet) | `buildEnvironmentalProps.js` | `64 / 128 / 256` sq | RGBA `DataTexture` (`map` sRGB, `roughnessMap` Linear, `bumpMap` Linear) | Props #1–#12 (core furniture/industrial props), Prop #20 (`exposedRebar` in `buildStructuralDeterioration.js`) |
| 2 | `buildProceduralPropTextures` (`steelGrime` triplet) | `buildEnvironmentalProps.js` | `64 / 128 / 256` sq | RGBA `DataTexture` (`map`, `roughnessMap`, `bumpMap`) | Props #1–#12 (frames, rails, cables, hardware) |
| 3 | `buildProceduralPropTextures` (`agedPaint` triplet) | `buildEnvironmentalProps.js` | `64 / 128 / 256` sq | RGBA `DataTexture` (`map`, `roughnessMap`, `bumpMap`) | Props #4–#11 (cabinets, lockers, barrels, toolboxes, electrical panels) |
| 4 | `buildProceduralPropTextures` (`weatheredWood` triplet) | `buildEnvironmentalProps.js` | `64 / 128 / 256` sq | RGBA `DataTexture` (`map`, `roughnessMap`, `bumpMap`) | Props #1–#3, #6, #7, #9 (desks, chairs, crates, locker/shelf wood cargo) |
| 5 | `buildProceduralPropTextures` (`stainedPaper` triplet) | `buildEnvironmentalProps.js` | `64 / 128 / 256` sq | RGBA `DataTexture` (`map`, `roughnessMap`, `bumpMap`) | Props #1–#7 (scattered papers, files, folders, shelf/locker documents) |
| 6 | `getGalvanizedMetalTextureSet` | `buildCeilingVents.js` | `64 / 128 / 256` sq (`ventSize`) | RGBA `DataTexture` (`map`, `roughnessMap`, `bumpMap`) | **Shared across 5 systems:** Prop #18 (`ceiling_vents`), Prop #17 (`ceiling_lights`), Prop #19 (`ceiling_electrical`), Prop #21 (`elevator_shafts`), Prop #16 (`hazard_decoys` duct decoys) |
| 7 | Radial Ceiling Light Halo Texture | `buildCeilingLights.js` | Fixed procedural radial `DataTexture` | RGBA soft radial glow sprite | Prop #17 (`ceiling_lights` volumetric diffuser halos) |
| 8 | `getElevatorTextureSet` (Rusted & Clean Diamond Plate triplets) | `buildElevators.js` | Procedural `DataTexture` triplets | RGBA (`map`, `roughnessMap`, `bumpMap`) | Prop #13 (`broken_start_elevator` rusted), Prop #14 (`extraction_elevator` clean) |
| 9 | `getElevatorTextureSet` (Rusted & Clean Panel Steel triplets) | `buildElevators.js` | Procedural `DataTexture` triplets | RGBA (`map`, `roughnessMap`, `bumpMap`) | Prop #13 (`broken_start_elevator`), Prop #14 (`extraction_elevator`), Prop #15 (`keycard_exit_lock` doors/header) |
| 10 | `getElevatorTextureSet` (Weathered & Clean Hazard Stripes) | `buildElevators.js` | Procedural `DataTexture` | RGBA diagonal chevron strip | Prop #13 (`broken_start_elevator`), Prop #14 (`extraction_elevator`) |
| 11 | Elevator Landing Dust Puff Sprite | `buildElevators.js` | `32×32` fixed `DataTexture` | RGBA radial soft particle | Prop #13 (`broken_start_elevator` 28-point landing impact dust burst) |
| 12 | `getWireRopeTextureSet` | `buildElevatorShafts.js` | `64×64` fixed `DataTexture` | RGBA helical multi-strand triplet (`map`, `roughnessMap`, `bumpMap`) | Prop #21 (`elevator_shafts` hoist cables, counterweight ropes, governor lines) |
| 13 | `getShaftPlaqueAtlasTexture` | `buildElevatorShafts.js` | `256×256` fixed `DataTexture` (start & exit variants) | RGBA 4-band 5×7 glyph stencil atlas (`B-04`, `B-03`, `B-02`, `B-01`) | Prop #21 (`elevator_shafts` blind hoistway floor plaques) |
| 14 | `buildGraffitiAtlasTexture` (3×3 Atlas) | `mazeSurfaceTextures.js` | `128 / 256 / 512` sq (`atlasSize`) | RGBA transparent decal atlas (9 markings: `S-04`, `B-12`, `SEC-2`, tallies, arrow, caution X, `W-7`, stripes, `NO`) | Prop #22 (`surface_imperfections_graffiti` — `maze-walls-graffiti`) |
| 15 | `buildWallDetailAtlasTextures` (4×4 Atlas) | `mazeSurfaceTextures.js` | Albedo `128/256/512`, Bump & Roughness `64/128/256` | RGBA decal atlas triplet (16 wall wear/crack/paint/rust variants) | Prop #22 (`surface_imperfections_graffiti` — `maze-walls-imperfections` & `maze-ceiling-imperfections`) |
| 16 | `buildFloorDetailAtlasTextures` (4×4 Atlas) | `mazeSurfaceTextures.js` | Albedo `128/256/512`, Bump & Roughness `64/128/256` | RGBA decal atlas triplet (16 floor crack/scuff/oil/rust/stencil variants) | Prop #22 (`surface_imperfections_graffiti` — `maze-floor-imperfections`) |
| 17 | Base Concrete Surface Sets (`floor`, `wall`, `cap`, `ceiling`) | `mazeSurfaceTextures.js` | Albedo `128/256/512`, Data `64/128/256`, Cap `64/128/256` | RGBA triplets (`map`, `roughnessMap`, `bumpMap`) | Prop #12 (`debris_pile` concrete), Prop #20 (`structural_deterioration` wall/ceiling/floor spalls), Prop #21 (`elevator_shafts` concrete hoistway), Prop #22 host surfaces |

---

## 3. Custom GLSL Shader Assets (Embedded in JS)

No standalone `.glsl`/`.vert`/`.frag` files exist; both custom shaders are injected into `MeshStandardMaterial` via Three.js `onBeforeCompile`:

| # | Shader Name / Cache Key | Source File | Purpose & Uniforms | Corresponding Environmental Props |
|---|---|---|---|---|
| 1 | `elevator-shaft-depth-v3` (`applyShaftDepthDarknessShader`) | `src/game/three/shaftDepthShader.js` | Applies vertical world-Y smoothstep/exponential darkness attenuation so upper shaft walls, guide rails, plaques, sheaves, and tension cables fade seamlessly into abyssal void overhead. | Prop #13 (`broken_start_elevator` upper cables/sheave), Prop #14 (`extraction_elevator` upper cables/sheaves), Prop #21 (`elevator_shafts`) |
| 2 | World-Space Concrete Weathering (`applyWorldSpaceConcreteShader`) | `src/game/three/mazeSurfaceTextures.js` | Injects `WORLD_WEATHER_COMMON_GLSL`, `WORLD_WEATHER_VERTEX_POS_GLSL`, and mode-specific fragment weathering (`'floor'`, `'wall'`, `'cap'`, `'ceiling'`) synced to `TEXTURE_QUALITY_PRESETS` (`resolveConcreteShaderDetail`). | Prop #22 (`surface_imperfections_graffiti` seamless integration with base concrete slabs) |

---

## 4. Procedural Web Audio Cue Inventory (Referenced, Not File-Based)

All prop-related sound effects are synthesized in real time via Web Audio API inside `src/game/three/HorrorAudioEngine.js` and `src/game/three/audioSynthesis.js` (no `.mp3`/`.wav`/`.ogg` files exist). Android implementations must recreate or map these cue hooks:

| Audio Subsystem | Method / Cue Identifier | Corresponding Environmental Props |
|---|---|---|
| **Furniture Micro-Events** | `playFurnitureCue(cueType, worldPos, options)` — 15 cues: `desk_joint_snap`, `desk_creak`, `desk_paper_flutter`, `chair_tip_full`, `chair_wobble`, `chair_overturned_settle`, `chair_overturned_creak`, `cabinet_drawer_rail`, `cabinet_panel_vibrate`, `cabinet_drawer_settle`, `locker_hinge_creak`, `locker_door_settle`, `shelf_metal_resonance`, `barrel_drip`, `barrel_metal_creak` | Props #1 (`desk_broken`), #2 (`chair_broken`), #3 (`chair_overturned`), #4 (`filing_cabinet`), #6 (`storage_locker`), #7 (`storage_shelf`), #8 (`industrial_barrel`) |
| **Ceiling Lights** | `updateCeilingLights(ceilingLightsGroup, context)` — localized ballast hum, flicker buzz, outage drop | Prop #17 (`ceiling_lights`) |
| **Start Elevator** | `onStartElevatorDescent(duration)`, `onStartElevatorImpact(options)`, `playPlayerElevatorLandingVocal(options)` | Prop #13 (`broken_start_elevator`) |
| **Extraction & Keycard Lock** | `onGateUnlocked()` (`triggerGateUnlockCue`), `onExtractionDoorsClose()`, `onExtractionLockPause()`, `onExtractionDepart(duration)` | Prop #14 (`extraction_elevator`), Prop #15 (`keycard_exit_lock`) |
