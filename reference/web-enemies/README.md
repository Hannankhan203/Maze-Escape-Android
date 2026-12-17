# THE ABYSS (Web) — Enemy Reference Package (`01/01`)

This self-contained reference package extracts the definitive **Web** implementation of all three enemy archetypes in **THE ABYSS** (`wraith`, `phantom`, and `revenant`) from the original codebase (`97f58c4c-d030-40ec-a2b6-d7df69121891`).

**Purpose:** Enable accurate porting of **Wraith**, **Phantom**, and **Revenant** into the **THE ABYSS Android** project (Expo SDK ~58, React Native 0.88, JS/JSX, Three.js 0.187 via `expo-gl`, Hermes) with matching AI, perception, navigation, combat, rendering, spatial audio, status effects, and persistence semantics.

> **Read-Only Guarantee:** All 35 files under `audio/`, `enemies/`, `integration/`, `rendering/`, and `shared/` are exact byte-for-byte copies verified via SHA-256 against the original Web repository (`src/...`). No original Web file was modified.

---

## Directory Layout

- `enemies/` — Archetype-specific procedural geometry builders:
  - `enemies/wraith/wraithGeometry.js`
  - `enemies/phantom/phantomGeometry.js`
  - `enemies/revenant/revenantGeometry.js`
- `shared/` — Core shared enemy runtime, navigation, grid/prop collision, RNG, and coordinates (`EnemyAgent.js`, `EnemyManager.js`, `pathfinder.js`, `gridCollision.js`, `propCollision.js`, `mazeConfig.js`, `threeConfig.js`, `worldCoords.js`, `rng.js`).
- `rendering/` — Procedural rig assembly, GPU geometry/material pooling, GLSL spectral cloud shaders, disposal, and visual state updates (`buildEnemy.js`, `geometryOptimization.js`, `sharedResources.js`, `highContrastOutlines.js`).
- `audio/` — Spatial audio engine, attenuation/occlusion math, concurrency caps, procedural Web Audio synthesis, and voice context (`HorrorAudioEngine.js`, `audioSynthesis.js`, `playerVocalSystem.js`, `sharedAudioContext.js`).
- `integration/` — Enemy placement, level scaling, maze engine loop, hiding spot interactions, flare gun physics/config, minimap reveal, horror director, and coexistence rules.
- `excerpts/` — 8 line-numbered Markdown source excerpts spanning spawning, AI state machine, perception, navigation/collision, combat/flare incapacitation, powerups, rendering/audio, and save/sandbox/UI hooks.
- `documentation/` — 11 technical reference documents covering architecture, each enemy archetype, AI/perception, movement/combat, audio/rendering, world integration, shared dependencies, Web-to-Android porting guide, and file index.
- `manifest.json` — Full machine-readable file inventory, SHA-256 checksums, byte sizes, dependency graph, npm package versions, and exclusion rationale.

---

## Quick Start for Android Implementation

1. Start with `documentation/ENEMY_ARCHITECTURE.md` to understand the `EnemyManager` -> `EnemyAgent` -> `buildEnemy` hierarchy and shared vs. archetype-specific code split.
2. Read each archetype dossier:
   - `documentation/WRAITH_TECHNICAL_REFERENCE.md`
   - `documentation/PHANTOM_TECHNICAL_REFERENCE.md`
   - `documentation/REVENANT_TECHNICAL_REFERENCE.md`
3. Deep-dive subsystems in `ENEMY_AI_AND_PERCEPTION.md`, `ENEMY_MOVEMENT_AND_COMBAT.md`, `ENEMY_AUDIO_AND_RENDERING.md`, and `ENEMY_SPAWNING_AND_WORLD_INTEGRATION.md`.
4. Follow `documentation/WEB_TO_ANDROID_IMPLEMENTATION_GUIDE.md` for Expo / React Native 0.88 / Three.js 0.187 (`expo-gl`) / Hermes-specific integration guidance, material/GLSL shader porting, and Web Audio synthesis replacement strategies.
5. Verify every file and constant against `documentation/REFERENCE_FILE_INDEX.md` and `manifest.json`.
