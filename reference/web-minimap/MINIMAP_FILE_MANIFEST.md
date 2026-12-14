# THE ABYSS — Minimap File Manifest

All files inspected in the web repository that implement, configure, invoke, style, persist, or document the minimap and Wayfinder systems.

---

## 1. Core Minimap & Wayfinder Modules (Direct Ownership)

| File | Role | Key Exports / Symbols |
| :--- | :--- | :--- |
| `src/game/mechanics/minimap.js` | Fog-of-war state, reveal algorithms, anti-wallhack LOS/entity filters, snapshot builder, DPR sync, and 2D Canvas renderer. | `MINIMAP_LOGICAL_SIZE`, `MINIMAP_DEFAULT_WIDTH`, `MINIMAP_DEFAULT_HEIGHT`, `MINIMAP_MAX_DPR`, `SPIRIT_LANTERN_REVEAL_RADIUS_TILES`, `SPECTRAL_COMPASS_REVEAL_RADIUS_TILES`, `WATCHERS_EYE_REVEAL_RADIUS_TILES`, `ENEMY_DIRECT_SIGHT_RADIUS_TILES`, `createExplorationState`, `isCellDiscovered`, `revealAroundCell`, `revealPathsInRadius`, `revealEchoPath`, `revealNearbyObjectivesInRadius`, `applyMinimapRevealEffects`, `hasCorridorLineOfSight`, `resolveVisibleMinimapEnemies`, `resolveVisibleMinimapHazards`, `buildMinimapSnapshot`, `resolveMinimapDpr`, `syncMinimapCanvasResolution`, `renderMinimapCanvas` |
| `src/components/game/Minimap3D.jsx` | React HUD container, `<canvas>` ref, imperative `syncFrame`/`triggerHint`/`getExplorationState`/`getSnapshot`/`getWayfinderState` API, Wayfinder route memo/cache, banner timer, ResizeObserver & DPR change listener. | `default` (`MemoizedMinimap3D`) |
| `src/game/mechanics/wayfinder.js` | Objective priority BFS solver (nearest uncollected keycard vs exit gate), cardinal & camera-relative bearing math, `O(1)` hint label formatter. | `DEFAULT_MAX_WAYFINDER_HINTS`, `WAYFINDER_HINT_DURATION_MS`, `normalizeAngleRad`, `computeCardinalDirection`, `computeRelativeDirection`, `resolveWayfinderObjectiveTarget`, `formatWayfinderHintFromResolved`, `computeWayfinderHint` |

---

## 2. Coordinate, Maze, Pathfinding & Gameplay Config Dependencies

| File | Role | Key Exports / Relationship |
| :--- | :--- | :--- |
| `src/game/world/worldCoords.js` | Shared `(row, col) <-> (x, z)` centered world-coordinate system. | `CELL_SIZE = 4`, `gridToWorld`, `worldToGrid`, `getCellBounds`, `isValidGridPosition` |
| `src/game/generation/mazeConfig.js` | Grid cell type constants and odd dimension bounds (`5..51`) documented explicitly with minimap pixel-per-cell legibility constraints. | `CELL_TYPES` (`PATH: 0`, `WALL: 1`), `MIN_MAZE_DIMENSION = 5`, `MAX_MAZE_DIMENSION = 51` |
| `src/game/generation/pathfinder.js` | High-performance grid BFS shortest path solver using reusable typed arrays. | `findShortestPath(grid, start, end)` used by `wayfinder.js` |
| `src/game/mechanics/collectiblesConfig.js` | Authoritative collectible types and durations matching minimap icons & reveal timers. | `COLLECTIBLE_TYPES`, `COLLECTIBLE_CONFIG` (durations: Spirit Lantern 8000ms, Spectral Compass 6000ms, Watcher's Eye 6000ms, Echo Reveal 4500ms) |
| `src/game/generation/mazeGenerator.js` | Produces `maze` object (`grid`, `rows`, `cols`, `id`, `seed`, `level`, `start`, `exit`, `hazards`, `enemies`, `keycards`, `collectibles`). | Output passed to `MazeViewport3D` and `Minimap3D` |

---

## 3. 3D Engine, Camera, Input & HUD Host Integration

| File | Role | Key Symbols / Relationship |
| :--- | :--- | :--- |
| `src/components/game/MazeViewport3D.jsx` | Mounts `<Minimap3D />` in `.maze-hud-bottom-left`, passes `minimapActiveEffects`, wires `minimapRef.current?.syncFrame(frameData)`, gates `handleTriggerWayfinder`. | `minimapRef`, `handleTriggerWayfinder`, `wayfinderEnabled`, `minimapActiveEffects` |
| `src/game/three/MazeSceneEngine.js` | Executes 60fps simulation loop; emits reused `_framePayload` via `this._onFrame(payload)` (`playerGridCell`, `playerWorldPos`, `yaw`, `enemyManager`, `hazardManager`); pauses RAF loop via `setPaused`. | `stepFrame`, `setPaused`, `start`, `stop`, `dispose`, `_framePayload` |
| `src/game/three/CameraRig.js` | Defines `yaw` orientation convention (`0 = -Z / North`, `-PI/2 = +X / East`) matching minimap arrow/cone & Wayfinder math. | `getLookDirection()`, `getForwardVector()`, `getRightVector()` |
| `src/game/three/EnemyManager.js` | Holds live `this.enemies` (`Map<id, EnemyAgent>`) forwarded via `frameData.enemyManager.enemies`. | `this.enemies` |
| `src/game/three/EnemyAgent.js` | Provides per-enemy `id`, `type` (`wraith`/`phantom`/`revenant`), `worldPos`, `yaw`, `state`, `isDisposed`, `isWatchersEyeRevealed`, `getGridCell()`. | Runtime enemy state read by `resolveVisibleMinimapEnemies` |
| `src/game/three/HazardManager.js` | Holds live `this.hazards` (`Map<id, HazardAgent>`) forwarded via `frameData.hazardManager.hazards`. | `this.hazards` |
| `src/game/three/HazardAgent.js` | Provides per-hazard `id`, `type`, `row`, `col`, `state`, `isDisposed`. | Runtime hazard state read by `resolveVisibleMinimapHazards` |
| `src/hooks/useContinuousInput.js` | Listens for keyboard actions and triggers `onTriggerWayfinder` on single non-repeating keydown matching `bindings.wayfinder`. | `buildTokenActionMap`, `action.kind === 'wayfinder'` |

---

## 4. Styling, Overlays & Layering

| File | Role | Key Classes / Tokens |
| :--- | :--- | :--- |
| `src/styles/maze.css` | HUD grid (`maze-hud-layer`, `maze-hud-inner`, `maze-hud-bottom*`), minimap frame/canvas/hint-banner (`maze-minimap*`), responsive breakpoints (`1180px`, `860px`, `max-height: 620px`), pause/transition overlays. | `.maze-minimap`, `.maze-minimap__body`, `.maze-minimap__canvas`, `.maze-minimap__hint-banner`, `.lv-start-screen--pause` (`z-index: 35`), `.lv-elevator-transition` (`z-index: 950`), `.lv-start-transition` (`z-index: 1000`) |
| `src/styles/tokens.css` | Design tokens referenced by `.maze-minimap*` and HUD. | `--z-board: 10`, `--z-hud: 20`, `--z-backdrop: 40`, `--z-modal: 50`, `--shadow-slab`, `--radius-xs`, `--font-mono` |
| `src/components/game/PauseScreen.jsx` | Full-screen pause overlay (`z-index: 35`) covering HUD; embeds `SettingsView`, `AbilitiesContent`, `HowToPlayContent`. | Pause lifecycle |
| `src/components/game/ElevatorTransitionOverlay.jsx` | Bi-parting steel door transition overlay (`z-index: 950`) covering HUD between levels. | Inter-level transition lifecycle |
| `src/components/game/StartTransitionOverlay.jsx` | Initial facility descent overlay (`z-index: 1000`) while `gameLaunchState === 'transitioning'` unmounts stage content inside `MazeViewport3D`. | Initial launch transition |

---

## 5. Settings, Documentation UI, Persistence & Platform Gating

| File | Role | Key Symbols / Relationship |
| :--- | :--- | :--- |
| `src/game/three/threeConfig.js` | Defines `DEFAULT_KEY_BINDINGS.wayfinder = 'h'`, `KEY_BINDING_DEFINITIONS`, conflict detection, and key token formatting. | `DEFAULT_KEY_BINDINGS`, `KEY_BINDING_DEFINITIONS` |
| `src/components/settings/settingsConfig.js` | Exposes Gameplay Accessibility toggle `wayfinderGuide` (`defaultValue: true`) and Key Binding list in Settings UI. | `SETTINGS_SCHEMA.gameplay` (`wayfinderGuide`) |
| `src/App.jsx` | Wires `settings.gameplay.wayfinderGuide` into `engineConfig.wayfinderGuide` and `modalGameplaySettings`, manages `gameLaunchState`, `runId`, `state.isGameOver`, `state.hasWon`, and level transitions. | `engineConfig`, `modalGameplaySettings` |
| `src/utils/persistence.js` | Persists `gameplay.wayfinderGuide` and `controls.keyBindings.wayfinder` in `localStorage` (`the-abyss:settings:v1`). Does **not** persist minimap fog. | `DEFAULT_SETTINGS.gameplay.wayfinderGuide` |
| `src/services/cloudSettingsService.js` | Syncs `gameplay.wayfinderGuide` and `keyBindings` with Firestore. | Allowed gameplay setting keys |
| `src/services/cloudSaveService.js` & `src/game/engine/cloudSaveRestoration.js` | Defines `NON_RESTORABLE_RUNTIME_FIELDS` (contains `echoPath`); minimap exploration fog is never saved/restored. Restoration recomputes `echoPath` if Echo Reveal timer was active. | Cloud save schema boundary |
| `firestore.rules` | Validates `gameplay.wayfinderGuide is bool` and `kb.wayfinder` on Firestore user settings writes. | Lines 576, 628 |
| `src/components/game/HowToPlayContent.jsx` | Documents Wayfinder (`H`), Spirit Lantern (8 tiles / 8s), Echo Reveal (4.5s), Watcher's Eye (10 tiles / 6s), Spectral Compass. | Player-facing docs |
| `src/components/game/AbilitiesContent.jsx` | Displays active collectible timers and descriptions in Pause -> Abilities. | Abilities catalog |
| `src/utils/deviceSupport.js` | Blocks touch/mobile devices on the web build (explaining why web has keyboard-only Wayfinder trigger and no touch UI controls). | `inspectDeviceSupport` |

---

## 6. Verbatim Read-Only Reference Source Copies

Under `reference/web-minimap/source/`, verbatim copies of the core standalone web modules are preserved for reference during Android porting:
- `reference/web-minimap/source/src/game/mechanics/minimap.js`
- `reference/web-minimap/source/src/components/game/Minimap3D.jsx`
- `reference/web-minimap/source/src/game/mechanics/wayfinder.js`
- `reference/web-minimap/source/src/game/world/worldCoords.js`
- `reference/web-minimap/source/src/game/generation/mazeConfig.js`
- `reference/web-minimap/source/src/game/mechanics/collectiblesConfig.js`
