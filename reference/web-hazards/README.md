# THE ABYSS — Web Hazards Reference Package (`reference/web-hazards/`)

**Status:** Read-only authoritative source snapshot & engineering reference  
**Authoritative Source:** Original THE ABYSS Web codebase (`src/`)  
**Android Implementation Status:** Deferred (not implemented in this task)  
**Target Android Stack:** Expo SDK 58, React Native 0.88, JavaScript & JSX only, Three.js 0.187, Expo GL, Expo Audio, Hermes

---

## Purpose

This directory preserves a self-contained, byte-for-byte verified reference snapshot of the complete **THE ABYSS Web Hazards System** — including all 16 core hazard modules, its complete 32-file static ES import closure (20 direct shared dependencies + 12 transitive shared dependencies), and 11 direct runtime, scene, audio, sandbox, and UI integration hosts — along with exhaustive architectural, behavioral, and Android porting documentation.

Every copied production file under `reference/web-hazards/src/` is preserved verbatim in its original relative directory path with **zero modifications, zero refactoring, and zero renames**, verified against the authoritative Web source via SHA-256 (59/59 files matched, 0 mismatches).

---

## Key Audit Highlights

- **10 Complete Hazard Types:** `ceiling_collapse`, `rotten_furniture_collapse`, `falling_pipes_fixtures`, `steam_pipe_burst`, `exposed_electrical_wiring`, `collapsing_floor_grate`, `wall_collapse`, `falling_water_tank`, `falling_suspended_machinery`, and `ventilation_duct_collapse`.
- **10 Dedicated Physical Interaction Controllers:** Every hazard has a first-person/third-person embodied interaction controller handling aftermath clearing, debris pickup/placement, furniture pushing/dragging, pipe transport, steam tape repair, electrical breaker throw, trench-cover bolting, or heavy-obstacle clearing.
- **Zero Binary Assets:** All hazard geometry (Three.js meshes), surface textures (`THREE.DataTexture` procedural RGBA buffers in `mazeSurfaceTextures.js`), and audio effects (Web Audio API synthesis in `audioSynthesis.js`) are 100% procedurally generated in JavaScript. No `.glb`, `.png`, `.jpg`, `.wav`, or `.mp3` assets are used by the Web Hazards system.
- **Clean Separation from Browser Globals:** All **16 core hazard files** contain **zero** DOM, HTML5 `<canvas>`, Web Audio, `window`, or `localStorage` calls. Browser-specific APIs are confined to host/audio/config adapters (`HorrorAudioEngine.js`, `audioSynthesis.js`, `MazeSceneEngine.js`, `minimap.js`, `sandboxConfig.js`, and `threeConfig.js`).
- **Workspace Scope Note:** The audited workspace contains only the authoritative Web codebase (`src/`, `public/`, `package.json`); no pre-existing `reference/` packages were present in this repository, so the full required closure is preserved directly inside `reference/web-hazards/src/`.

---

## Package Directory Layout

```text
reference/web-hazards/
├── README.md                            # This overview and navigation guide
├── MANIFEST.md                          # Complete 59-file inventory & SHA-256 verification table
├── DEPENDENCY_GRAPH.md                  # Module import/export closure, consumer matrix & diagrams
├── HAZARD_SYSTEM_ARCHITECTURE.md        # End-to-end runtime, generation, collision, audio & UI architecture
├── HAZARD_TYPES_AND_BEHAVIOR.md         # Exhaustive 13-point behavioral spec for all 10 hazard types
├── INTEGRATION_POINTS.md                # Line-numbered source excerpts for all key integration points
├── ANDROID_PORTING_GUIDE.md             # Phased Expo SDK 58 / RN 0.88 / Three.js 0.187 porting blueprint
├── COMPATIBILITY_AND_LIMITATIONS.md     # Android/Hermes/Expo GL/Expo Audio compatibility matrix & gaps
└── src/                                 # Verbatim original Web source closure (59 files, 5,145,516 bytes)
    ├── components/game/
    │   └── centerCrosshairState.js
    ├── game/
    │   ├── generation/                  # hazardTypes, hazardPlacement, mazeGenerator, placementCoexistence, ...
    │   ├── mechanics/                   # levelProgression, minimap, scoring, configs
    │   ├── sandbox/                     # sandboxConfig, sandboxTopology, sandboxDiagnostics
    │   ├── three/                       # HazardAgent, HazardManager, hazardProximity, buildHazards, 10 controllers, audio, scene
    │   └── world/                       # gridCollision, propCollision, worldCoords
    └── utils/
        └── rng.js
```

---

## Companion Standalone Report

The full 15-section executive audit and verification report is located at:

- `docs/reports/ANDROID_WEB_HAZARDS_REFERENCE_AUDIT_REPORT.md`

---

## Reading Order for Android Porting Engineers

1. **`HAZARD_TYPES_AND_BEHAVIOR.md`** — Understand all 10 hazard types, timings, damages, visual/audio cues, and controller mechanics.
2. **`HAZARD_SYSTEM_ARCHITECTURE.md`** — Trace the full lifecycle from deterministic placement and floor cutouts/decoys to frame updates, capsule proximity, dynamic OBB collision, interaction controllers, and disposal.
3. **`DEPENDENCY_GRAPH.md`** & **`MANIFEST.md`** — Distinguish hazard-only modules from shared Android gameplay systems that must be reused cleanly rather than duplicated.
4. **`INTEGRATION_POINTS.md`** — Inspect exact line-numbered Web call sites across scene engine, audio engine, generation, sandbox, and UI.
5. **`COMPATIBILITY_AND_LIMITATIONS.md`** & **`ANDROID_PORTING_GUIDE.md`** — Plan the Expo GL / Expo Audio / Hermes / touch-input adaptations before writing Android code.

---

## Governance Rules

- **Do not edit** any file inside `reference/web-hazards/src/`. These files are an immutable snapshot of the Web source of truth.
- When porting to Android, implement new Android modules under the Android app tree while consulting this reference package rather than importing from `reference/web-hazards/`.
