# Sandbox Mode Architecture & Execution Flow

This document traces the complete, source-verified execution flow of **THE ABYSS** Web **Developer Sandbox Mode** across access control, UI state, maze generation, 3D scene setup, runtime loops, and teardown.

---

## 1. Entry & Mode Identification

### 1.1 Access Gating (`src/game/sandbox/sandboxAccess.js`, `src/components/game/StartScreen.jsx`)
Sandbox access is gated by `hasDeveloperAccess()` (`sandboxAccess.js:46-54`):
- **Production vs. Non-Production Detection (`isProductionEnvironment()`, lines 9–20):** Checks `import.meta.env?.PROD === true` or `NODE_ENV === 'production'` (or `hostname === 'localhost'` override return `false`? No: if `VITE_DEV_ACCESS_CODE` or prod flags are set, `isProductionEnvironment()` returns true when `MODE === 'production'` or `PROD === true` unless dev unlock flags apply). Specifically:
  - In **non-production**, `?devtools=1` or `?devtools=true` sets `sessionStorage['maze_escape_dev_unlocked_v1'] = 'true'` (`unlockDeveloperFromUrl()`, lines 56–70). Also, `?sandbox=1` (`hasSandboxUrlParam()`, lines 72–78) is permitted in non-prod to deep-link straight to `'dev-sandbox'` (`App.jsx:200-220`, `StartScreen.jsx:80-90`).
  - In **all environments (including production)**, users can unlock Sandbox via a secret multi-click gesture on the `<h1>` (`THE ABYSS`) title in `StartScreen.jsx:315-365`: **7 clicks within 3500 ms** opens the `"DEVELOPER ACCESS"` code modal. Submitting calls `authenticateDeveloperCode(code)` (`sandboxAccess.js:116-127`), comparing against `import.meta.env.VITE_DEV_ACCESS_CODE` or fallback `'dev escape'`, persisting unlock state in `sessionStorage['maze_escape_dev_unlocked_v1']`.
- Once `developerAccess === true`, `StartScreen.jsx:548-555` renders the `"Developer Sandbox"` button (`data-testid="start-dev-sandbox-btn"`).

### 1.2 Mode Identification & Payload (`src/game/sandbox/sandboxSession.js`, `src/game/engine/gameReducer.js`)
- `GAME_MODES = { STANDARD: 'standard', SANDBOX: 'sandbox' }` (`sandboxSession.js:6-9`).
- Launching Sandbox creates a normalized payload via `buildSandboxRuntimePayload(sandboxConfig)` (`sandboxSession.js:15-28`):
  - `mode: 'sandbox'`, `isSandbox: true`
  - `config`: sanitized v1 sandbox config (`normalizeSandboxConfig()`)
  - `summary`: `getSandboxConfigSummary(config)` (enabled counts per category, manual placement counts, seed, `objectivesEnabled`)
  - `enabledByCategory`, `objectivesEnabled`, `allowPreferenceFallback`
- `mazeGenerator.js:174-177` checks `hasSandboxOverride` and enforces `Math.max(defaultRows, 21)`, `Math.max(defaultCols, 21)`, and `Math.max(defaultBraid, 0.12)` unless explicitly overridden by caller rows/cols.
- `applyStartSandboxTransition()` (`gameReducer.js:1043-1109`) generates the maze, resets player stats (`health: 100`, `stamina: 100`, `battery: 100`, `flareAmmo: 3`, `chamberLoaded: true`), and sets `state.isSandbox = true`, `state.gameMode = 'sandbox'`, `state.sandboxConfig`, and `state.sandboxPayload`.

---

## 2. End-to-End 10-Step Execution Trace

| Step | Stage | Primary Modules & Entry Points | Exact State & Side Effects |
| :--- | :--- | :--- | :--- |
| **1** | **Unlock & Enter Sandbox UI** | `sandboxAccess.js`, `StartScreen.jsx`, `App.jsx` | Unlock via `?devtools=1` (non-prod) or 7x click + code `'dev escape'`. Clicking `"Developer Sandbox"` switches `StartScreen` `activeView` to `'dev-sandbox'` and calls `syncSandboxUrlParam(true)`. `DeveloperSandboxView` lazy-loads (`App.jsx:233-254`, `StartScreen.jsx:436-455`). |
| **2** | **Configure Entities, Seed & Manual Cells** | `sandboxConfig.js`, `DeveloperSandboxView.jsx`, `ManualGridEditorModal.jsx`, `sandboxTopology.js` | Edits are normalized via `normalizeSandboxConfig()` and saved immediately to `localStorage['the-abyss:dev-sandbox:v1']`. Manual Editor runs `generateSandboxPreviewMaze()` (`sandboxTopology.js`) to inspect walls/start/exit and store coordinate overrides in `manualPlacements`. |
| **3** | **Click `"Start Test Level"`** | `DeveloperSandboxView.jsx`, `App.jsx:1428-1485`, `sandboxSession.js`, `gameReducer.js:1043-1109` | `handleStartSandboxTest` validates/saves config, sets `sandboxConfig`, syncs `?sandbox=1`, generates maze + dispatches `START_SANDBOX`, closes `StartTransitionOverlay`, and activates `MazeViewport3D` (`status: 'playing'`, `isSandbox: true`). |
| **4** | **World & Entity Generation** | `mazeGenerator.js:675-975`, `levelProgression.js`, `placementCoexistence.js`, `*Placement.js` | `generateMaze(options)` receives `{ sandboxConfig }`, resolves `seed` and min `21x21` grid, builds DFS+braid maze, selects start/exit, runs manual+auto placement in deterministic order (`hidingSpots -> hazards -> environmentalProps -> hazardDecoys -> enemies -> keycards -> collectibles`), attaches `maze.isSandbox = true`, `maze.gameMode = 'sandbox'`, `maze.sandboxConfig`, `maze.sandboxSummary`, `maze.sandboxValidationReport`. |
| **5** | **3D Engine & Maze Mounting** | `MazeViewport3D.jsx`, `MazeSceneEngine.js:10260-10599` | `viewportEngineConfig` passes `sandbox: activeSandboxPayload` (`App.jsx:2444`). `MazeSceneEngine.setMaze(maze)` sets `this.isSandboxMode = true`, clears prior entities, builds structural meshes (`buildMazeMeshes`, `buildMazeCeiling`, `buildElevators`, `buildElevatorShafts`, `buildStructuralDeterioration`) respecting `ENVIRONMENTAL_OBJECTS` toggles, builds `propColliders`, initializes start elevator & arrival sequence. |
| **6** | **Player Spawn & Camera Init** | `MazeSceneEngine.js`, `CameraRig.js`, `levelArrivalSequence.js` | Player spawns inside Start Elevator deck at `(maze.start.row, maze.start.col)` facing the corridor doorway (`_getStartCorridorYaw`). First-person controls (`WASD`, mouse look, `Shift` sprint, `L`/`F` flashlight, `1`/`2` flare gun, `E` interact, `H` hide) run identically to campaign mode. |
| **7** | **Enemies, Hiding Spots & Hazards Init** | `EnemyManager.js`, `HidingSpotManager.js`, `HazardManager.js`, `CollectibleManager.js` | `EnemyManager.setMaze(maze, { autoSpawn: true })` spawns **only** `maze.enemies` (**0 if empty**). `HidingSpotManager.setMaze(maze)` spawns all enabled hiding spots and syncs colliders. `HazardManager` & `CollectibleManager` spawn hazards, keycards (if enabled), and items. |
| **8** | **Gameplay Loop & Sandbox Diagnostics** | `MazeSceneEngine.stepFrame()`, `MazeViewport3D.jsx:2401-2476`, `SandboxDiagnosticsModal.jsx`, `sandboxDiagnostics.js` | `stepFrame` steps controls, enemies, hiding controllers, hazards, collectibles, flare physics, `HorrorDirector`, and `HorrorAudioEngine`. In Sandbox, HUD displays `"SANDBOX"` badge, `"DIAGNOSTICS"` button (`F1`/`Shift+D`), and `"TEST BRIGHTNESS: OFF/ON"` toggle (non-prod only). |
| **9** | **Brightness Override & Horror Interaction** | `MazeSceneEngine.js:6867-7036` | Toggling Brightness in non-prod Sandbox calls `horrorDirector.setLightEffectsSuppressed(true)`, lifts ambient/hemi/directional/fill lights, raises `scene.environmentIntensity >= 0.62`, reduces fog density to `<= 0.00075`, increases `toneMappingExposure >= 1.42`, suppresses ceiling light outages, and bypasses fog distance culling. |
| **10** | **Pause, Restart, Exit & Cleanup** | `PauseScreen.jsx`, `VictoryModal.jsx`, `App.jsx:1490-1610`, `MazeSceneEngine.js:10160-10285,12158-12473` | Pause & Game Over/Victory show **Restart (Same Seed)**, **Restart (New Seed)**, and **Sandbox Config / Return to Sandbox**. Restart calls `clearMaze()` -> `resetCombat()` -> `enemyManager.clear()` -> `setMaze(freshMaze)`. Returning to config/menu strips `?sandbox=1` or keeps `'dev-sandbox'` view; unmount disposes all Three.js geometries, materials, managers, controllers, and audio. |

---

## 3. Module Dependency Graph

```text
StartScreen.jsx ──(7x click / ?devtools=1)──► sandboxAccess.js
       │
       ▼ (lazy load 'dev-sandbox')
DeveloperSandboxView.jsx ◄──────────────────► sandboxConfig.js (localStorage persistence + JSON v1 + 11 presets)
       ├──► ManualGridEditorModal.jsx ───────► sandboxTopology.js (deterministic preview maze)
       └──► onStartTestLevel(config)
                  │
                  ▼
App.jsx ──► sandboxSession.js ──► gameReducer.js (START_SANDBOX)
                  │                     │
                  │                     ▼
                  │             mazeGenerator.js ──► levelProgression.js
                  │                               ├── hidingSpotPlacement.js
                  │                               ├── hazardPlacement.js (hazards + sandbox decoys)
                  │                               ├── environmentalPropPlacement.js
                  │                               ├── enemyPlacement.js (allowEmpty: true)
                  │                               ├── keycardPlacement.js
                  │                               ├── collectiblePlacement.js
                  │                               └── placementCoexistence.js
                  ▼
          MazeViewport3D.jsx ──► SandboxDiagnosticsModal.jsx ──► sandboxDiagnostics.js
                  │
                  ▼
          MazeSceneEngine.js
                  ├── EnemyManager.js ──► EnemyAgent.js (Wraith / Phantom / Revenant)
                  ├── HidingSpotManager.js ──► HidingSpotAgent.js + 8 Controllers
                  ├── HazardManager.js ──► HazardAgent.js + 10 Controllers
                  ├── CollectibleManager.js
                  ├── HorrorDirector.js + HorrorAudioEngine.js
                  └── buildMazeMeshes / Ceiling / Elevators / Shafts / Deterioration
```
