# THE ABYSS Web Sandbox Mode — Source File & Excerpt Manifest

This manifest accounts for every file extracted into `reference/web-sandbox-mode/`. All files under `src/` are **byte-for-byte verbatim copies** matching the original files in `Hannankhan203/Maze-Escape`, and all excerpts under `excerpts/` carry exact source file paths and 1-indexed line numbers.

---

## 1. Directory Summary

- **`src/` (49 files total):** Complete self-contained source modules + supporting background image + stylesheet.
- **`excerpts/` (6 files total):** Verbatim line-numbered integration snippets extracted from large mixed campaign/engine host files.
- **Root Documentation (11 Markdown files total):** Architecture, UI/config, world generation, enemy system, hiding spots, player/interactions, lifecycle/state, portability matrix, this manifest, verification/gaps, and `README.md`.
- **Standalone Audit Report:** `/docs/reports/WEB_SANDBOX_MODE_REFERENCE_AUDIT_REPORT.md`.

*(Zero `node_modules/`, `dist/`, `.git/`, `.env`, or Firebase service keys exist in `reference/web-sandbox-mode/`.)*

---

## 2. Verbatim Extracted Source Files (`reference/web-sandbox-mode/src/` — 49 Files)

### 2.1 Sandbox Core & UI (8 files)
| Relative Path (`src/...`) | Role in Sandbox Mode |
| :--- | :--- |
| `components/sandbox/DeveloperSandboxView.jsx` | Main Sandbox configuration screen: presets, seed input, category tabs, placement preferences, import/export, launch button |
| `components/sandbox/ManualGridEditorModal.jsx` | Interactive 2D maze preview grid editor for manual cell placements & validation |
| `components/sandbox/SandboxDiagnosticsModal.jsx` | Runtime verification report modal (`F1`/`Shift+D`), 7 rule checks, filterable entity inspector, "Edit in Manual Editor" |
| `game/sandbox/sandboxAccess.js` | Developer unlock state (`?devtools=1` non-prod, `?sandbox=1` sync, 7-click access code check, `isProductionEnvironment()`) |
| `game/sandbox/sandboxConfig.js` | Full 5-category / 56-item catalog, 11 presets, schema v1 normalization/validation, caps, JSON import/export |
| `game/sandbox/sandboxDiagnostics.js` | `extractLiveEntitiesFromEngine`, `generateLiveVerificationReport`, 7 verification rules & requested-vs-actual table |
| `game/sandbox/sandboxSession.js` | `GAME_MODES` (`standard`/`sandbox`) & `buildSandboxRuntimePayload` |
| `game/sandbox/sandboxTopology.js` | Deterministic 2D grid preview & walkable/corridor/room/dead-end classification for Manual Grid Editor |

### 2.2 Maze Generation & Entity Placement (`src/game/generation/` — 12 files)
| Relative Path (`src/...`) | Role in Sandbox Mode |
| :--- | :--- |
| `game/generation/mazeConfig.js` | Grid cell enums (`PATH`, `WALL`), min/max odd maze dimensions (`11..51`), braid limits |
| `game/generation/mazeGenerator.js` | Orchestrates maze carving, braiding, Sandbox rule resolution, coexistence, and strict placement counts |
| `game/generation/pathfinder.js` | BFS shortest path (`findShortestPath`) & reachability solver for Start->Keycards->Exit validation & Wayfinder |
| `game/generation/enemyPlacement.js` | `Wraith`/`Phantom`/`Revenant` placement, `allowEmpty: true` / 0-enemy handling, `>= 3`-tile start clearance, manual pins |
| `game/generation/hazardPlacement.js` | Places all 10 hazard types honoring Sandbox quantities, manual cells, preferences, and hiding clearance |
| `game/generation/hazardTypes.js` | Canonical `HAZARD_TYPES` (`10`), `STANDARD_HAZARD_TYPES`, `WALL_COLLAPSE_CONSTANTS` |
| `game/generation/hidingSpotPlacement.js` | Places all 8 hiding spot types, wall-side backing validation, manual placements, coexistence checks |
| `game/generation/collectiblePlacement.js` | Places all 11 non-keycard collectibles (`Soul Shards`, `Echo Pulse`, `Warding Charm`, etc.) cleanly |
| `game/generation/keycardPlacement.js` | Places `Resonance Keycard` objectives cleanly |
| `game/generation/environmentalPropPlacement.js` | Places 12 `PROP_TYPES` + `hazard_decoys` safely without sealing corridors or hiding spots |
| `game/generation/placementCoexistence.js` | Multi-layer conflict/clearance matrix across start/exit, hazards, hiding spots, props, collectibles, and enemies |
| `game/generation/placementPreferences.js` | Evaluates `auto`, `corners`, `corridors`, `dead_ends`, `intersections`, `rooms` topological preferences |

### 2.3 Shared Gameplay Mechanics (`src/game/mechanics/` — 12 files)
| Relative Path (`src/...`) | Role in Sandbox Mode |
| :--- | :--- |
| `game/mechanics/collectiblesConfig.js` | Catalog of all 12 collectible items, hotkeys (`Q/T/F/E`), durations, initial inventory/effects |
| `game/mechanics/flareGunConfig.js` | Ammo (`3/3`), 7-phase `1.65s` reload timeline, projectile constants, incapacitation milestones |
| `game/mechanics/flareProjectilePhysics.js` | Swept 3D segment vs floor/wall/prop/enemy-cylinder collision math |
| `game/mechanics/gridBounds.js` | Shared grid bounds validator (`isWithinBounds`) |
| `game/mechanics/hidingConfig.js` | All 8 hiding spot configs (`occupyDistance`, eye height, camera sway, detection mitigation) |
| `game/mechanics/levelProgression.js` | Seed derivation (`getLevelSeed`), dimension scaling, progression budgets (used at Level 1 in Sandbox) |
| `game/mechanics/minimap.js` | Privacy-safe fog-of-war minimap state (`Uint8Array`), Spirit Lantern/Watcher's Eye reveals, 2D canvas renderer |
| `game/mechanics/movement.js` | Grid-level movement helpers & wall-pass resolution |
| `game/mechanics/powerups.js` | Powerup helper calculations (`resolveWallPassStep`, durations) |
| `game/mechanics/runTimer.js` | Drift-free `performance.now()` stopwatch & `MM:SS.d` formatter |
| `game/mechanics/scoring.js` | Par time & star/score breakdown for `VictoryModal` (`Sandbox Test Complete`) |
| `game/mechanics/wayfinder.js` | Objective priority BFS targeter & directional bearing calculator |

### 2.4 World Coordinates & Collision (`src/game/world/` — 3 files)
| Relative Path (`src/...`) | Role in Sandbox Mode |
| :--- | :--- |
| `game/world/worldCoords.js` | `CELL_SIZE = 4`, `WALL_HEIGHT = 3`, `PLAYER_RADIUS = 0.75`, `gridToWorld`/`worldToGrid` |
| `game/world/gridCollision.js` | `resolveGridCollision`, `moveWithSubsteps`, `hasLineOfSightInMaze`, `resolveSafePushOut`, C1 step-over height |
| `game/world/propCollision.js` | OBB/circle collider index, `CELL_SIZE` spatial buckets, dynamic collider register/unregister |

### 2.5 Runtime Entity Managers, AI & Director (`src/game/three/` — 8 files)
| Relative Path (`src/...`) | Role in Sandbox Mode |
| :--- | :--- |
| `game/three/EnemyManager.js` | Enemy pool lifecycle, `fallbackCount = 0`, respawn/pause/incapacitation sync |
| `game/three/EnemyAgent.js` | Full Wraith, Phantom, Revenant AI state machines, A* navigation, LOS, attack/denial behavior |
| `game/three/HidingSpotManager.js` | Runtime hiding spot management, occupy/exit/compromise state, `getNearestInteractable()` |
| `game/three/HidingSpotAgent.js` | Per-spot mesh, animation, interior eye offset & exposure state |
| `game/three/HazardManager.js` | Hazard runtime loop, dynamic aftermath colliders, trigger/cooldown state |
| `game/three/CollectibleManager.js` | Active collectibles & keycards, magnet attraction (`Spectral Compass`), pickup checks |
| `game/three/HorrorDirector.js` | Scare event coordinator + `setLightEffectsSuppressed()` hook for Dev Brightness Override |
| `game/three/threeConfig.js` | FOV math, 3P camera presets, default key bindings, graphics presets, horror presets |

### 2.6 Utilities, Styles & Assets (`src/utils/`, `src/styles/`, `src/assets/` — 6 files)
| Relative Path (`src/...`) | Role in Sandbox Mode |
| :--- | :--- |
| `utils/rng.js` | `hashSeed` (FNV-1a) + `createRng` (Mulberry32) + `shuffleWithRng` |
| `utils/persistence.js` | Safe `localStorage` read/write helpers used by `sandboxConfig.js` |
| `utils/deviceSupport.js` | Desktop vs touch-hardware detection & permanent session lockout (flagged as Desktop-only web constraint) |
| `utils/haptics.js` | Browser `navigator.vibrate` wrappers |
| `styles/sandbox.css` | Complete CSS styling for `DeveloperSandboxView`, `ManualGridEditorModal`, `SandboxDiagnosticsModal`, HUD badge/buttons |
| `assets/images/start_screen_background_1795627907701.jpg` | Atmospheric facility backdrop referenced by `StartScreen.jsx` and `PauseScreen.jsx` |

---

## 3. Verbatim Integration Excerpts (`reference/web-sandbox-mode/excerpts/` — 6 Files)

Large mixed campaign/UI/engine files were **not** duplicated in full; instead, every Sandbox-relevant region is preserved verbatim with original file paths and line numbers:

| Excerpt File (`excerpts/...`) | Original Source File(s) & Included Line Ranges |
| :--- | :--- |
| `App.sandbox.excerpt.js` | `src/App.jsx`: `225–275` (loader/brightness gate), `1325–1615` (start/restart/return/manual-editor callbacks), `2410–2475` (`activeSandboxPayload`/`engineConfig`), `2680–2750` (`MazeViewport3D`/`StartScreen` props), `2830–2925` (`PauseScreen`, `VictoryModal`, Game Over modal) |
| `gameReducer.sandbox.excerpt.js` | `src/game/engine/gameReducer.js`: `1040–1140` (`applyStartSandboxTransition`), `2675–2735` (`START_SANDBOX` & `RESTORE_CLOUD_SAVE` sandbox rejection/stripping) |
| `MazeViewport3D.sandbox.excerpt.js` | `src/components/game/MazeViewport3D.jsx`: `275–355` (`isSandboxMode`, brightness state, `F1`/`Shift+D` listener), `2395–2480` (HUD cluster: `SANDBOX`, `DIAGNOSTICS`, `TEST BRIGHTNESS`), `3340–3385` (`SandboxDiagnosticsModal` mount) |
| `MazeSceneEngine.sandbox.excerpt.js` | `src/game/three/MazeSceneEngine.js`: `488–510` (constructor), `6865–7040` (`setDevBrightnessOverride` / `_applyDevBrightnessState`), `10260–10410` (`clearMaze` / `setMaze` sandbox resolution), `10565–10605` (`setSandboxConfig` / `getSandboxState`) |
| `MenusAndSaves.sandbox.excerpt.js` | `StartScreen.jsx` (`42–95, 315–365, 435–465, 540–585`), `PauseScreen.jsx` (`310–415`), `VictoryModal.jsx` (`20–145`), `SaveLoadView.jsx` (`1165–1186`), `autosaveController.js` (`145–175`), `unsavedProgress.js` (`205–237`), `cloudSaveRestoration.js` (`235–260`), `cloudSaveService.js` (`1145–1165`) |
| `ProceduralBuilders.sandbox.excerpt.js` | `buildMazeMeshes.js` (`710–775`), `buildMazeCeiling.js` (`670–755`), `buildElevators.js` (`90–145, 795–860`), `buildElevatorShafts.js` (`5–55`), `buildStructuralDeterioration.js` (`130–185`) — environmental object feature flags |

---

## 4. Explicitly Excluded Files & Rationale

- **`node_modules/`, `dist/`, `.git/`, `.env*`:** Build artifacts, git metadata, and environment files excluded to keep the reference package lightweight and clean.
- **Full `MazeSceneEngine.js` (12,475 lines), `App.jsx` (3,050+ lines), `HorrorAudioEngine.js` (4,000+ lines):** Replaced by exact line-numbered Sandbox excerpts because >90% of their bodies handle generic Three.js rendering, campaign transitions, or Web Audio synthesis buffers.
- **Cloud Auth & Campaign Save Screens (`AuthContext.jsx`, `AuthModal.jsx`, `firestore.rules`, `firebase.json`):** Excluded because Sandbox is explicitly quarantined from Firebase saves and progression; relevant exclusion guards are captured in `MenusAndSaves.sandbox.excerpt.js`.
- **Individual Mesh Geometry Builders & Controllers** (`buildEnemy.js`, `buildHidingSpots.js`, `buildHazards.js`, `FallingPipesController.js`, etc.): Three.js buffer geometry builders/animation helpers are WebGL-specific and must be natively modeled in Android SceneView/Filament rather than ported directly.
