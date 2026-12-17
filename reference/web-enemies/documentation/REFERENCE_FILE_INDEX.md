# Reference File Index

Complete index of every file inside `/reference/web-enemies/` and external deliverables. Check `manifest.json` for exact byte counts and SHA-256 checksums.

---

## 1. Copied Source Files (35 Byte-for-Byte Web Sources)

### `enemies/` — Archetype Geometry Builders
| Reference Path | Original Path | Role |
|---|---|---|
| `enemies/wraith/wraithGeometry.js` | `src/game/three/wraithGeometry.js` | Wraith torso, neck, skull, sunken eyes, clawed arms, shredded robe & mist tendril BufferGeometries. |
| `enemies/phantom/phantomGeometry.js` | `src/game/three/phantomGeometry.js` | Phantom decayed flesh, burial coat, hair strands, legs/feet & sunken cataract eye BufferGeometries. |
| `enemies/revenant/revenantGeometry.js` | `src/game/three/revenantGeometry.js` | Revenant void core, outer shroud, featureless hood, long shadow claws & 128-mote `aPhase` particle cloud BufferGeometries. |

### `shared/` — Core Runtime FSM, Navigation & Collision
| Reference Path | Original Path | Role |
|---|---|---|
| `shared/EnemyAgent.js` | `src/game/three/EnemyAgent.js` | Complete 7-state FSM, perception pipeline, navigation, 12 attack variations, incapacitation collapse, and procedural animations. |
| `shared/EnemyManager.js` | `src/game/three/EnemyManager.js` | Active enemy registry, auto-spawning, light slot budgeting, 3-pass separation, Echo Pulse stun, Time Fragment slow, save snapshot/restore. |
| `shared/pathfinder.js` | `src/game/generation/pathfinder.js` | Grid BFS (`findShortestPath`) & 9x9 sub-cell prop-aware A\* (`findCollisionAwarePath`). |
| `shared/gridCollision.js` | `src/game/world/gridCollision.js` | Wall/prop movement sliding, substeps, corridor LOS (`hasLineOfSightInMaze`), and clearance validation. |
| `shared/propCollision.js` | `src/game/world/propCollision.js` | Prop OBB/circle collider index, dynamic door colliders, prop vision occlusion & melee LOS checks. |
| `shared/mazeConfig.js` | `src/game/generation/mazeConfig.js` | `CELL_TYPES` and maze dimension constants. |
| `shared/threeConfig.js` | `src/game/three/threeConfig.js` | Shared Three.js rendering/lighting constants. |
| `shared/worldCoords.js` | `src/game/world/worldCoords.js` | `CELL_SIZE`, `gridToWorld`, `worldToGrid`, and world directional math. |
| `shared/rng.js` | `src/utils/rng.js` | Seeded PRNG (`createRng`) used by deterministic enemy spawner. |

### `rendering/` — Rig Assembly, Shaders & GPU Pooling
| Reference Path | Original Path | Role |
|---|---|---|
| `rendering/buildEnemy.js` | `src/game/three/buildEnemy.js` | `ENEMY_VISUAL_PRESETS`, geometry/material pooling, rig factories, Revenant GLSL shader, Watcher's Eye overlay, state tinting & disposal. |
| `rendering/geometryOptimization.js` | `src/game/three/geometryOptimization.js` | Procedural geometry shading & merging utilities used by archetype geometry builders. |
| `rendering/sharedResources.js` | `src/game/three/sharedResources.js` | Pool tagging (`markSharedResource`, `isSharedResource`) & global pool clearer registration. |
| `rendering/highContrastOutlines.js` | `src/game/three/highContrastOutlines.js` | High-contrast outline rendering helpers supporting accessibility modes. |

### `audio/` — Spatial Engine & Procedural Synthesis
| Reference Path | Original Path | Role |
|---|---|---|
| `audio/HorrorAudioEngine.js` | `src/game/three/HorrorAudioEngine.js` | Enemy cue loop, distance/wall occlusion attenuation, concurrency caps (`maxActiveEnemyCues: 6`), priority eviction, adaptive music mood. |
| `audio/audioSynthesis.js` | `src/game/three/audioSynthesis.js` | Archetype Web Audio DSP synthesis recipes for alerts, footsteps, vocals, breaths, attacks, stun, flare hit, and incapacitation. |
| `audio/playerVocalSystem.js` | `src/game/three/playerVocalSystem.js` | Player vocal reaction definitions & breathing profiles co-hosted with `HorrorAudioEngine`. |
| `audio/sharedAudioContext.js` | `src/game/three/sharedAudioContext.js` | Shared Web Audio context lifecycle & unlock utility. |

### `integration/` — Spawning, Combat, Hiding & Engine Orchestration
| Reference Path | Original Path | Role |
|---|---|---|
| `integration/enemyPlacement.js` | `src/game/generation/enemyPlacement.js` | `ENEMY_TYPES`, `ENEMY_BASE_CONFIG`, start safety exclusion zones & deterministic `placeEnemies`. |
| `integration/levelProgression.js` | `src/game/mechanics/levelProgression.js` | `ENEMY_PROGRESSION_SCHEDULE` (Revenant @ Lv11) & asymptotic stat scaling. |
| `integration/mazeGenerator.js` | `src/game/generation/mazeGenerator.js` | Top-level deterministic maze generation invoking `placeEnemies`. |
| `integration/placementCoexistence.js` | `src/game/generation/placementCoexistence.js` | Multi-layer spawn exclusion rules across hazards, keycards, hiding spots, and props. |
| `integration/placementPreferences.js` | `src/game/generation/placementPreferences.js` | Soft spacing/reachability heuristics for placement. |
| `integration/hazardTypes.js` | `src/game/generation/hazardTypes.js` | Hazard definitions referenced when isolating enemy spawns from lethal traps. |
| `integration/collectiblesConfig.js` | `src/game/mechanics/collectiblesConfig.js` | Collectible/powerup IDs affecting enemies. |
| `integration/flareGunConfig.js` | `src/game/mechanics/flareGunConfig.js` | Flare projectile constants, enemy cylinder heights, level-scaled incapacitation tables. |
| `integration/flareProjectilePhysics.js` | `src/game/mechanics/flareProjectilePhysics.js` | Swept 3D ray-vs-cylinder enemy hit resolution (`resolveSweptFlareStep`). |
| `integration/hidingConfig.js` | `src/game/mechanics/hidingConfig.js` | All 8 hiding spot `noiseDamping`, `closeDiscoveryRadius`, and `flashlightDetectRange` parameters. |
| `integration/HidingSpotManager.js` | `src/game/three/HidingSpotManager.js` | Runtime hiding spot registry & state updates. |
| `integration/HidingSpotAgent.js` | `src/game/three/HidingSpotAgent.js` | Hiding spot visual doors/colliders & compromise state. |
| `integration/minimap.js` | `src/game/mechanics/minimap.js` | `WATCHERS_EYE_REVEAL_RADIUS_TILES = 10` enemy reveal filter. |
| `integration/HorrorDirector.js` | `src/game/three/HorrorDirector.js` | Threat tracking across live enemies driving horror pacing/stingers/light pulses. |
| `integration/MazeSceneEngine.js` | `src/game/three/MazeSceneEngine.js` | Master Three.js game engine wiring enemies, flares, damage, Warding Charm, Echo Pulse, hiding denial & save hooks. |

---

## 2. Line-Numbered Integration Excerpts (`excerpts/`)

1. `excerpts/01_enemy_registration_and_spawning.md`
2. `excerpts/02_ai_state_machine_and_transitions.md`
3. `excerpts/03_perception_vision_sound_hiding.md`
4. `excerpts/04_movement_navigation_and_collision.md`
5. `excerpts/05_combat_attacks_damage_and_flare_incap.md`
6. `excerpts/06_powerup_and_status_interactions.md`
7. `excerpts/07_audio_rendering_and_shaders.md`
8. `excerpts/08_save_restore_sandbox_and_ui_hooks.md`

---

## 3. Technical Documentation (`documentation/`) & Audit Report

1. `documentation/ENEMY_ARCHITECTURE.md`
2. `documentation/WRAITH_TECHNICAL_REFERENCE.md`
3. `documentation/PHANTOM_TECHNICAL_REFERENCE.md`
4. `documentation/REVENANT_TECHNICAL_REFERENCE.md`
5. `documentation/ENEMY_AI_AND_PERCEPTION.md`
6. `documentation/ENEMY_MOVEMENT_AND_COMBAT.md`
7. `documentation/ENEMY_AUDIO_AND_RENDERING.md`
8. `documentation/ENEMY_SPAWNING_AND_WORLD_INTEGRATION.md`
9. `documentation/SHARED_DEPENDENCIES.md`
10. `documentation/WEB_TO_ANDROID_IMPLEMENTATION_GUIDE.md`
11. `documentation/REFERENCE_FILE_INDEX.md`
12. Root Package Overview: `README.md`
13. Machine Manifest: `manifest.json`
14. Comprehensive Extraction Audit Report: `/docs/reports/WEB_ENEMY_REFERENCE_EXTRACTION_AUDIT_REPORT.md`
