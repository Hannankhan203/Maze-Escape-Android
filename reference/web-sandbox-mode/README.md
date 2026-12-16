# THE ABYSS — Web Sandbox Mode Reference Package

**Source Repository:** `Hannankhan203/Maze-Escape` (THE ABYSS Web)  
**Audit Type:** Read-only, source-code-verified architecture extraction  
**Purpose:** Complete reference package for porting and verifying **Developer Sandbox Mode** in **THE ABYSS Android**.

---

## What Is Inside This Package

This folder preserves a byte-for-byte copy of every self-contained Sandbox module, maze generation and entity placement pipeline file, shared mechanics/collision module, Three.js runtime manager for entities and lighting/director, supporting stylesheet/asset, plus exact line-numbered excerpts for large mixed host files (`App.jsx`, `MazeSceneEngine.js`, `MazeViewport3D.jsx`, `gameReducer.js`, save guards, and procedural builders).

### Package Layout

```text
reference/web-sandbox-mode/
├── README.md                          # This overview & reading guide
├── SANDBOX_ARCHITECTURE.md            # Entry gates, module graph, 10-step runtime flow
├── SANDBOX_UI_AND_CONFIGURATION.md    # Every UI control, preset, cap, JSON schema, Manual Editor & Diagnostics
├── SANDBOX_WORLD_GENERATION.md        # Maze generation, seed flow, placement pipeline, structural toggles
├── SANDBOX_ENEMY_SYSTEM.md            # Enemy selection, 0-enemy guarantees, Wraith/Phantom/Revenant AI & lifecycle
├── SANDBOX_HIDING_SPOTS.md            # All 8 hiding spot types, coexistence, threat denial & colliders
├── SANDBOX_PLAYER_AND_INTERACTIONS.md # Spawn, movement, weapons/items, hazards, brightness override, HUD
├── SANDBOX_LIFECYCLE_AND_STATE.md     # Reducer state, pause/win/loss/restart, cleanup & cloud-save isolation
├── ANDROID_PORTABILITY_MATRIX.md      # Web-to-Android module mapping, traps & platform translation notes
├── SOURCE_FILE_MANIFEST.md            # Complete inventory of 49 copied files, 6 excerpt files & exclusions
├── SANDBOX_VERIFICATION_AND_GAPS.md   # Static audit coverage, dead/placeholder fields & edge cases
├── excerpts/                          # Verbatim line-numbered integration snippets from large mixed files
│   ├── App.sandbox.excerpt.js
│   ├── MazeSceneEngine.sandbox.excerpt.js
│   ├── MazeViewport3D.sandbox.excerpt.js
│   ├── gameReducer.sandbox.excerpt.js
│   ├── MenusAndSaves.sandbox.excerpt.js
│   └── ProceduralBuilders.sandbox.excerpt.js
└── src/                               # 49 verbatim copied source files + supporting asset
    ├── assets/images/start_screen_background_1795627907701.jpg
    ├── components/sandbox/            # DeveloperSandboxView, ManualGridEditorModal, SandboxDiagnosticsModal
    ├── game/generation/               # mazeGenerator + all placement/coexistence/pathfinder modules (12 files)
    ├── game/mechanics/                # levelProgression, hidingConfig, collectiblesConfig, flareGun, minimap, etc. (12 files)
    ├── game/sandbox/                  # sandboxAccess, sandboxConfig, sandboxDiagnostics, sandboxSession, sandboxTopology (5 files)
    ├── game/three/                    # EnemyManager, EnemyAgent, HidingSpotManager, HidingSpotAgent, HazardManager, CollectibleManager, HorrorDirector, threeConfig (8 files)
    ├── game/world/                    # worldCoords, gridCollision, propCollision (3 files)
    ├── styles/                        # sandbox.css
    └── utils/                         # rng, persistence, deviceSupport, haptics (4 files)
```

---

## Core Architectural Takeaways for Android

1. **Zero-Default-Enemy Safety Is Intentional and Explicit:** If no enemies are enabled (or quantities are set to `0`), `generateMaze()` sets `maze.enemies = []` with `enemyConfig.allowEmpty = true`. `MazeSceneEngine.setMaze()` and `EnemyManager.setMaze()` check `placements.length === 0` with `fallbackCount = 0` — **spawning zero enemies** unless explicitly configured.
2. **Strict Cloud-Save Isolation:** Sandbox runs set `isSandbox: true` and `gameMode: 'sandbox'`, persist configuration exclusively to `localStorage['the-abyss:dev-sandbox:v1']`, and are explicitly blocked from autosave, unsaved-progress prompts, cloud save serialization, and cloud restoration.
3. **Single-Player First-Person Loop with Configurable World Assembly:** Sandbox does **not** alter player movement speed, health (`100`), stamina (`100`), battery (`100`), flare ammo (`3`), or enemy AI stats. Instead, it controls **what exists in the generated maze** (56 items across 5 tabs: 10 hazards, 13 collectibles, 8 hiding spots, 3 enemy archetypes, and 22 environmental objects/architecture toggles), optional **deterministic seeds**, **exact grid cell manual placements**, **runtime placement diagnostics (`F1` / `Shift+D`)**, and a **dev-only brightness override** that suppresses `HorrorDirector` lighting events.
4. **Known Dead Field (`customConfig`):** `sandboxConfig.js` validates an optional `customConfig` field (`null` or plain object), which is preserved during normalization/import/export but **never consumed** by maze generation or runtime systems.

---

## Suggested Reading Order

1. Start with **`SANDBOX_ARCHITECTURE.md`** for the 10-step end-to-end execution trace.
2. Read **`SANDBOX_UI_AND_CONFIGURATION.md`** for exact control specs, limits, and JSON v1 import/export schemas.
3. Study **`SANDBOX_WORLD_GENERATION.md`**, **`SANDBOX_ENEMY_SYSTEM.md`**, and **`SANDBOX_HIDING_SPOTS.md`** for deterministic generation and entity behavior.
4. Review **`SANDBOX_PLAYER_AND_INTERACTIONS.md`** and **`SANDBOX_LIFECYCLE_AND_STATE.md`** for runtime interaction, brightness override, pause/restart, and memory cleanup.
5. Use **`ANDROID_PORTABILITY_MATRIX.md`**, **`SANDBOX_VERIFICATION_AND_GAPS.md`**, and **`SOURCE_FILE_MANIFEST.md`** to map modules to Kotlin/Android equivalents.
