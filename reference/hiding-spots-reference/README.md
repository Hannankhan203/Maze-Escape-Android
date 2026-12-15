# THE ABYSS — Web Hiding Spots Android Reference Package

Authoritative read-only technical reference and verbatim source archive extracted from the **THE ABYSS** web codebase for porting the complete hiding-spot system to **Expo SDK 58 / React Native / JavaScript & JSX / imperative Three.js (`expo-gl`)**.

## Package Scope

- **8 Canonical Hiding Spot Types** (`HIDING_SPOT_TYPES` in [`hidingConfig.js`](source/src/game/mechanics/hidingConfig.js)):
  1. `metal_cupboard` — **Metal Cupboard / Locker**
  2. `elevated_platform` — **Elevated Platform**
  3. `pipe_crawlspace` — **Pipe Crawlspace**
  4. `machinery_hiding` — **Compressor Housing**
  5. `wall_alcove` — **Wall Alcove**
  6. `heavy_industrial_curtains` — **Heavy Curtains**
  7. `floor_hatch` — **Floor Hatch Pit**
  8. `storage_shelves` — **Storage Racks**
- **Exact Source Fidelity**: [`source/`](source/) contains **50 verbatim, byte-for-byte copied original web source files** preserving original relative paths, filenames, and extensions.

## Documentation Map

| Document | Purpose |
| :--- | :--- |
| [HIDING_SPOTS_COMPLETE_TECHNICAL_REFERENCE.md](HIDING_SPOTS_COMPLETE_TECHNICAL_REFERENCE.md) | System-wide architecture, file responsibilities, data structures, and subsystem contracts |
| [HIDING_SPOT_TYPES_CATALOG.md](HIDING_SPOT_TYPES_CATALOG.md) | Exhaustive 14-point specification for every single one of the 8 hiding spot types |
| [SPAWNING_AND_PROCEDURAL_GENERATION.md](SPAWNING_AND_PROCEDURAL_GENERATION.md) | Level progression selection, quota allocation, deterministic PRNG, wall/pilaster geometry clearances, Floor Hatch cutouts, and coexistence rules |
| [PLAYER_INTERACTION_AND_CAMERA.md](PLAYER_INTERACTION_AND_CAMERA.md) | Pointer arbitration, threat denial, all 8 transition state machines, 1P/3P/free-look camera modes, and cutaway transparency |
| [ENEMY_AI_AND_DETECTION.md](ENEMY_AI_AND_DETECTION.md) | Patrol routing, LOS/prop occlusion, spotted-entering compromise, flashlight leakage, Revenant close sensing, and exit alerting |
| [COLLISION_AND_GAMEPLAY_INTEGRATION.md](COLLISION_AND_GAMEPLAY_INTEGRATION.md) | Dual-layer (`enemyOnly`) dynamic OBB colliders, weapon holstering, damage/death/restart cleanup, and HUD/crosshair integration |
| [VISUALS_AUDIO_AND_ANIMATIONS.md](VISUALS_AUDIO_AND_ANIMATIONS.md) | Procedural Three.js geometry/materials, pooled geometries, `PlayerAnimator` 8-channel skeletal blending, and Web Audio synthesis cues |
| [RUNTIME_LIFECYCLE_AND_STATE_FLOW.md](RUNTIME_LIFECYCLE_AND_STATE_FLOW.md) | End-to-end 12-stage trace from level seed selection through disposal and restart |
| [SOURCE_FILE_INVENTORY.md](SOURCE_FILE_INVENTORY.md) | Complete index of all 50 copied files plus all inspected-only repository cross-references |
| [DEPENDENCIES_AND_SHARED_UTILITIES.md](DEPENDENCIES_AND_SHARED_UTILITIES.md) | NPM packages, internal helpers, shared resource pools, and browser vs. Expo dependencies |
| [ANDROID_PORTING_REQUIREMENTS.md](ANDROID_PORTING_REQUIREMENTS.md) | Architectural translation plan for **Expo SDK 58 / React Native / JS & JSX / imperative Three.js (`expo-gl`)** |
| [AUDIT_FINDINGS_AND_KNOWN_LIMITATIONS.md](AUDIT_FINDINGS_AND_KNOWN_LIMITATIONS.md) | Verified behaviors vs. inferred behavior, dead/unreachable code paths, audio gaps, and documentation mismatches |
| [diagrams/HIDING_SPOT_RUNTIME_FLOW.md](diagrams/HIDING_SPOT_RUNTIME_FLOW.md) | ASCII and Mermaid flowcharts for procedural spawning, interaction arbitration, per-frame ticking, and enemy perception |
| [diagrams/HIDING_SPOT_STATE_TRANSITIONS.md](diagrams/HIDING_SPOT_STATE_TRANSITIONS.md) | Phase timelines and state machines for occupancy, `enemyOnly` colliders, and all 8 dedicated transition controllers |

## Target Android Platform Context

This package is written strictly for reproducing the web implementation on **Android via Expo SDK 58, React Native, JavaScript/JSX, and imperative Three.js on `expo-gl`**. Every file in [`source/`](source/) is original web code and must be ported without React DOM, Vite, Web Audio DOM APIs, or browser Pointer Lock assumptions (mapped cleanly to React Native gesture/touch controls, Expo Audio / sound playback, and `expo-gl` WebGL contexts as detailed in [ANDROID_PORTING_REQUIREMENTS.md](ANDROID_PORTING_REQUIREMENTS.md)).
