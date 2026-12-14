# THE ABYSS — Complete Web Minimap Source-of-Truth Audit

**Audit Scope:** Read-only source-of-truth audit of the web game (`Hannankhan203/Maze-Escape`) minimap and integrated Wayfinder system.  
**Purpose:** Provide complete behavioral, architectural, visual, and lifecycle specifications to port the minimap faithfully to the Expo SDK 58 / React Native / `expo-gl` Android client.

---

## 1. Executive Summary

Despite the component filename `src/components/game/Minimap3D.jsx`, the web minimap does **not** use a Three.js `OrthographicCamera`, secondary Three.js `Scene`, `WebGLRenderTarget`, or WebGL viewport/scissor rendering pass.

Instead, the web minimap is a **React-hosted HTML5 2D `<canvas>` HUD overlay** mounted inside the bottom-left HUD slot (`.maze-hud-bottom-left`) on top of the full-viewport WebGL 3D canvas:

- **Core logic & 2D Canvas renderer:** `src/game/mechanics/minimap.js`
- **React HUD host & live frame bridge:** `src/components/game/Minimap3D.jsx`
- **Wayfinder objective pathfinder & compass formatter:** `src/game/mechanics/wayfinder.js` (using `findShortestPath` BFS from `src/game/generation/pathfinder.js`)
- **3D Engine & HUD integration:** `src/components/game/MazeViewport3D.jsx` receiving per-frame `MazeSceneEngine` payloads (`_onFrame`) and calling `minimapRef.current?.syncFrame(frameData)` imperatively (zero React state re-renders per frame).
- **Layout & visual styling:** `src/styles/maze.css` and `src/styles/tokens.css`.

Key verified behavioral pillars:
1. **Always visible during active 3D gameplay** (`data-minimap-permanent="true"`) whenever `maze` is truthy and `MazeViewport3D` is not in `gameLaunchState === 'transitioning'`. There is **no** user toggle or shortcut to hide the minimap.
2. **North-up fixed orientation**: The map never rotates; the player chevron and heading cone rotate around player position using camera `yaw` (`yaw = 0` faces North / `-Z` / `-row` / canvas up).
3. **Whole-maze auto-fit, no zoom**: Scales the entire `rows x cols` grid uniformly (`cellSize = Math.min(drawW / cols, drawH / rows)`) centered inside the canvas with 4px padding. No zoom controls exist.
4. **Strict progressive fog-of-war + anti-wallhack rules**: Unexplored cells remain `#060a11` fog; only discovered cells render walls/corridors/static pickups/hazards; enemies only render when within 5-tile unobstructed line-of-sight on a discovered cell OR within Watcher's Eye 10-tile wall-piercing radius.
5. **Client-ephemeral per-run state**: Exploration fog (`Uint8Array`) and Wayfinder hint count (`3` per run) reset whenever `runKey` changes (level change, new maze, or restart) and are **not** persisted in local or cloud saves.

---

## 2. Complete Rendering & Data Pipeline

### 2.1 End-to-End Runtime Flow

1. **Initialization (`MazeViewport3D.jsx` + `Minimap3D.jsx`)**:
   - `App.jsx` passes `maze`, `runId`, `currentLevel`, `playerCell`, `items`, `keycards`, `echoPath`, `activeEffects`, `objectivesEnabled`, `isExitLocked`, `controlsEnabled`, `engineConfig.wayfinderGuide`, etc. into `<MazeViewport3D />`.
   - `MazeViewport3D` renders `<Minimap3D ref={minimapRef} ... />` inside `.maze-hud-layer > .maze-hud-inner > .maze-hud-bottom > .maze-hud-bottom-left` whenever `!isTransitioning`.
   - `Minimap3D` computes `runKey = "${resolvedLevel}-${maze?.id || 'none'}-${maze?.seed ?? 's'}-${runId}"`.
   - Whenever `runKey` changes (or on first draw), `ensureExploration()` calls `createExplorationState(maze)` allocating `new Uint8Array(dims.rows * dims.cols)` and immediately calling `revealAroundCell(state, maze, maze.start)` if `maze.start` is valid (`revealStart !== false`).

2. **60fps Imperative Frame Sync (Zero React Re-Renders)**:
   - `MazeSceneEngine.stepFrame(delta)` builds/updates a single reusable `this._framePayload` object (`src/game/three/MazeSceneEngine.js:773-797, 11704-11733`) containing:
     - `playerGridCell` (`this.getPlayerGridCell()`)
     - `playerWorldPos` (`this._playerWorldPos` `{ x, y, z }`)
     - `yaw` (`this.cameraRig ? this.cameraRig.getLookDirection().yaw : 0`)
     - `enemyManager` (exposing `enemyManager.enemies` ES6 `Map`)
     - `hazardManager` (exposing `hazardManager.hazards` ES6 `Map`)
   - `MazeViewport3D`'s `onFrame` callback (`MazeViewport3D.jsx:1269`) calls `minimapRef.current?.syncFrame(frameData)`.
   - `Minimap3D`'s `syncFrame(frameData)` (`Minimap3D.jsx:595-618`) mutates `liveMotionRef.current` in place (`cell`, `worldPos`, `yaw`, `enemies`, `hazards`) and invokes `drawCanvas(false)`.

3. **Prop-Driven & Resize Draws (`Minimap3D.jsx`)**:
   - A `useEffect` (`Minimap3D.jsx:428-462`) triggers `drawCanvas(isRunChange)` when React props change (`maze`, `runId`, `playerCell`, `items`, `keycards`, `echoPath`, `minimapActiveEffects`, `hazards`, `enemies`, `objectivesEnabled`, `isExitLocked`, `wayfinderEnabled`, `activeHint`, etc.).
   - A resize/DPR `useEffect` (`Minimap3D.jsx:466-534`) uses `ResizeObserver` on `canvasRef.current`, `window.matchMedia('(resolution: ...dppx)')`, and `window.resize` to schedule a `requestAnimationFrame` redraw via `drawCanvas(false)`.

4. **Deduplication & Canvas Redraw (`Minimap3D.jsx:269-424`)**:
   - **Reveal deduplication (`revealSig`)**: `applyMinimapRevealEffects(...)` only runs when `force === true` or `revealSig` changes (depends on `runKey`, active `row,col`, `spiritLanternActive`, `echoRevealActive`, `spectralCompassActive`, `items.length`, `keycards.length`, `echoPath?.length`).
   - **Canvas resolution sync**: Measures CSS box via `canvas.getBoundingClientRect()` (falling back to `canvas.clientWidth/Height` or `canvasSizeRef`), then calls `syncMinimapCanvasResolution()` which caps backing resolution at `MINIMAP_MAX_DPR = 2`.
   - **Render deduplication (`sig`)**: Encodes `runKey`, `logicalWidth x logicalHeight @ dpr`, `discoveredCount`, `wx` (`worldPos.x.toFixed(2)`), `wz` (`worldPos.z.toFixed(2)`), `yaw` (`yaw.toFixed(2)`), `items.length`, `keycards.length`, `isExitLocked`, active effect flags, enemy threat signature (`eye:${Date.now() >> 7}` every ~128ms when Watcher's Eye is active so moving enemies animate even while player stands still, or `e:${wx},${wz}` otherwise), and Wayfinder direction/target. If `!force && sig === lastRenderSigRef.current`, skips `renderMinimapCanvas`.
   - Note subtle behavior: When `watchersEyeActive` is `false`, `enemyThreatSig` uses `e:${wx},${wz}`, meaning if the player stands completely stationary and no React props/DPR change, an enemy moving into direct 5-tile LOS will only trigger a canvas redraw when the player moves >=0.01m, turns >=0.01 rad, changes cell, or a prop updates! Wait—also note `MazeViewport3D` passes `enemies={maze?.enemies || null}` initially, which is overwritten by `frameData.enemyManager.enemies` once `syncFrame` runs.

---

## 3. Coordinate Conventions & Bounds Math

Verified from `src/game/world/worldCoords.js`, `src/game/three/CameraRig.js`, and `src/game/mechanics/minimap.js`:

- **World Grid Origin (`worldCoords.js:11, 69-74, 98-102`)**:
  - `CELL_SIZE = 4` world units (meters) per grid cell.
  - Maze is centered at `(0, 0)` on the X/Z plane:
    - `originX = -(cols * CELL_SIZE) / 2`
    - `originZ = -(rows * CELL_SIZE) / 2`
  - `+X` increases rightward across columns (`0 -> cols - 1`, East).
  - `+Z` increases downward across rows (`0 -> rows - 1`, South).
  - `-Z` decreases across rows (`row - 1`, North).
  - Grid center to world: `x = originX + (col + 0.5) * CELL_SIZE`, `z = originZ + (row + 0.5) * CELL_SIZE`.
  - World to fractional grid (`minimap.js:500-501, 722-723, 1248-1249`):
    - `colFrac = clamp((worldPos.x - originX) / CELL_SIZE, 0.5, cols - 0.5)`
    - `rowFrac = clamp((worldPos.z - originZ) / CELL_SIZE, 0.5, rows - 0.5)`
- **Player Yaw & Heading (`CameraRig.js:71-74, 917-929` & `minimap.js:1332-1336`)**:
  - `yaw = 0`: facing `-Z` (North / canvas up).
  - `yaw = -Math.PI / 2`: facing `+X` (East / canvas right).
  - Forward vector on 2D canvas:
    - `fx = -Math.sin(safeYaw)`
    - `fy = -Math.cos(safeYaw)`
  - Right perpendicular vector on 2D canvas:
    - `rx = -fy = Math.cos(safeYaw)`
    - `ry = fx = -Math.sin(safeYaw)`
  - In Third-Person `free-look` mode, note `MazeSceneEngine` (`MazeSceneEngine.js:11729`) passes `this.cameraRig.getLookDirection().yaw` (which is `this._yaw`, the character facing direction, NOT `_orbitYaw`).
- **Auto-Fit Bounds & Centering (`minimap.js:952-957`)**:
  - `padding = 4` (logical CSS pixels on all 4 sides)
  - `drawW = Math.max(1, width - padding * 2)`
  - `drawH = Math.max(1, height - padding * 2)`
  - `cellSize = Math.min(drawW / dims.cols, drawH / dims.rows)`
  - `offsetX = (width - cellSize * dims.cols) / 2`
  - `offsetY = (height - cellSize * dims.rows) / 2`
  - Supports odd-dimension grids from `MIN_MAZE_DIMENSION = 5` up to `MAX_MAZE_DIMENSION = 51` (`mazeConfig.js:25-26`).

---

## 4. Fog of War & Discovery Mechanics

Verified from `src/game/mechanics/minimap.js:48-395`:

1. **Data Structure**:
   - `discovered`: `Uint8Array(rows * cols)` where `0 = undiscovered`, `1 = discovered`.
   - `discoveredCount`: integer count of discovered cells.
   - `minRow, maxRow, minCol, maxCol`: incremental bounding box maintained in `markDiscovered()` so `renderMinimapCanvas()` iterates strictly `O(discovered bounding box)` rather than scanning all grid cells (`minimap.js:965-989`).

2. **Initial Reveal**:
   - `createExplorationState(maze)` immediately calls `revealAroundCell(state, maze, maze.start)` when `revealStart !== false`.

3. **Standard Movement Discovery (`revealAroundCell`, `corridorRange = 4`)**:
   - **3x3 neighborhood**: Marks all cells `[row - 1 .. row + 1, col - 1 .. col + 1]` discovered.
   - **4 cardinal sight rays**: For each cardinal direction (`N, S, E, W`), walks `step = 1..4`:
     - Marks `(r, c)` discovered.
     - If `maze.grid[r][c] !== CELL_TYPES.PATH` (e.g., `WALL`), stops immediately (reveals stopping wall face, never sees behind walls).
     - Otherwise, reveals both perpendicular flanking walls (`(r±1, c)` for East/West rays, `(r, c±1)` for North/South rays).

4. **Collectible / Powerup Map-Reveal Overrides (`applyMinimapRevealEffects`)**:
   - **Spirit Lantern** (`spiritLanternActive`, 8000ms duration):
     - `revealPathsInRadius` within Euclidean distance `<= SPIRIT_LANTERN_REVEAL_RADIUS_TILES (8)` tiles.
     - Reveals all open `PATH` cells in radius plus their 4 cardinal adjacent walls (`minimap.js:207-221`). Does **not** reveal enemies.
     - Draws amber aura ring + translucent fill (`lanternR = Math.max(10, cellSize * 2.2)`).
   - **Echo Reveal** (`echoRevealActive`, 4500ms duration):
     - `revealEchoPath` reveals every cell in `echoPath` plus its 4 cardinal neighbors (`minimap.js:243-255`).
     - Draws cyan dots (`rgba(56, 189, 248, 0.72)`, radius `Math.max(1.1, cellSize * 0.16)`) along discovered `echoPath` steps.
   - **Spectral Compass** (`spectralCompassActive`, 6000ms duration):
     - `revealNearbyObjectivesInRadius` checks `items` and `keycards` within Euclidean distance `<= SPECTRAL_COMPASS_REVEAL_RADIUS_TILES (6)` tiles; reveals only the item/keycard cell and its 4 cardinal adjacent cells without revealing intervening corridors (`minimap.js:291-315`).
     - Draws blue aura circle (`compassR = Math.max(8, cellSize * 1.85)`).
   - **Watcher's Eye** (`watchersEyeActive`, 6000ms duration):
     - Does **not** reveal maze fog/tiles; solely grants enemy visibility override within `WATCHERS_EYE_REVEAL_RADIUS_TILES = 10` tiles (or `enemy.isWatchersEyeRevealed === true`).

---

## 5. Entity, Threat & Objective Visibility Rules

- **Start & Exit Gates**: Visible iff their cell is in `exploration.discovered`. Exit color/glyph toggles dynamically between locked (`#ef4444` with horizontal bar) and unlocked (`#10b981` with inner circle) based on `objectivesEnabled && isExitLocked`.
- **Collectible Items**: Visible iff `isCellDiscovered(exploration, item.row, item.col)`. Collected items are removed from `items` prop array by `gameReducer` and immediately disappear from the minimap.
- **Keycards**: Visible iff `objectivesEnabled` is true AND `isCellDiscovered(exploration, key.row, key.col)`.
- **Hazards (`resolveVisibleMinimapHazards`)**:
  - Visible iff `!hazard.isDisposed` AND `isCellDiscovered(exploration, hazard.row, hazard.col)`.
  - Drawn as inverted warning triangle (`#f97316` at 0.85 alpha when dormant/warning/active; `#64748b` at 0.55 alpha when `hazard.state === 'disabled'`).
  - Note: Runtime `HazardManager` agents expose `.row`, `.col`, `.type`, `.state`, `.isDisposed`.
- **Enemies (`resolveVisibleMinimapEnemies`) — Anti-Wallhack Filter**:
  - Normalized from `frameData.enemyManager.enemies` (ES6 `Map`), `maze.enemies`, or array. Skips `!enemy || enemy.isDisposed`.
  - Resolves fractional position from `enemy.worldPos` (falling back to `getGridCell()`, `(row, col)`, or `spawnCell`).
  - Visible **only** under one of two conditions:
    1. **Watcher's Eye**: `((isWatchersEye && distTiles <= 10) || enemy.isWatchersEyeRevealed === true)` -> `visibilityReason = 'watchers_eye'` (purple/magenta icon).
    2. **Direct Line-of-Sight**: `isCellDiscovered(exploration, row, col)` AND `hasCorridorLineOfSight(maze, playerCell, enemyCell, 5)` (`ENEMY_DIRECT_SIGHT_RADIUS_TILES = 5`). LOS samples `steps = Math.max(2, Math.ceil(dist * 4))` points between cell centers `(row + 0.5, col + 0.5)` and rejects if any sample lands on `CELL_TYPES.WALL` -> `visibilityReason = 'line_of_sight'` (crimson/orange-red icon).
  - Visually differentiates **Revenant** (`enemy.type === 'revenant'`: 6-point armored shield + outer ring + glowing core) from **Wraith** / **Phantom** (`else`: 8-point spectral star + outer ring).

---

## 6. Wayfinder Navigation System (`wayfinder.js` & `Minimap3D.jsx`)

- **Setting**: `settings.gameplay.wayfinderGuide` (default `true`), stored in `localStorage` (`the-abyss:settings:v1`) and Firestore user settings (`cloudSettingsService.js`, `firestore.rules:628`).
- **Keybind**: `settings.controls.keyBindings.wayfinder` (default `'h'`, `Wayfinder Beacon`, customizable in Settings -> Key Bindings, validated against conflicts via `threeConfig.js`).
- **Objective Priority (`resolveWayfinderObjectiveTarget`)**:
  1. If `objectivesEnabled && isExitLocked && validKeycards.length > 0`: runs `findShortestPath(maze.grid, playerCell, candidate)` for each remaining keycard and picks the one with minimum BFS `distance`. (`targetType = 'keycard'`).
  2. Otherwise (or if no keycard is reachable): runs `findShortestPath` to `maze.exit` (`targetType = 'exit'`).
  - Note slight UI copy mismatch in `settingsConfig.js:297` ("towards nearest keycard") vs actual code which seamlessly switches from nearest keycard to exit gate once unlocked (matching `HowToPlayContent.jsx:25`).
- **Two Rendering Modes**:
  1. **Passive Compass Ring (Continuous while `wayfinderEnabled === true`)**:
     - `Minimap3D` caches BFS target (`wayfinderRouteCacheRef`) keyed by `${runKey}|${cell.row},${cell.col}|${objectivesEnabled}|${isExitLocked}|${keycardsSig}` so yaw/sub-cell movement recalculates bearings in `O(1)` (`formatWayfinderHintFromResolved`).
     - Renders a thin ring around the player (`radius = Math.max(6, cellSize * 0.95)`) and small cardinal directional triangle (`wingSize = 2.3`, cyan `#22d3ee` at `0.45` stroke alpha for keycard, emerald `#34d399` at `0.42` stroke alpha for exit) pointing toward `nextStep` (`north/south/east/west`).
  2. **Active Wayfinder Beacon (`H` key -> `triggerHint()`)**:
     - Gated by `controlsEnabled && wayfinderEnabled`, plus blocked by `MazeViewport3D` (`handleTriggerWayfinder`) during spawn sequence, arrival lock, extraction sequence, or level transition.
     - Limited to `DEFAULT_MAX_WAYFINDER_HINTS = 3` uses per `runKey`.
     - Brightens/enlarges the compass ring & arrow (`lineWidth = 1.25`, `wingSize = 3.2`, stroke alpha `0.8` / `0.72`, `tipOffset = +3.5`) and shows `.maze-minimap__hint-banner` above the minimap for `WAYFINDER_HINT_DURATION_MS = 5000` ms displaying e.g. `"Head North · Nearest Keycard (~12 steps)"` or `"Arrived at Exit Gate"`.

---

## 7. Lifecycle, Gameplay States & Responsive Behavior

- **Mounting & Visibility (`MazeViewport3D.jsx:2317, 2977`)**:
  - Rendered whenever `gameLaunchState === 'playing'` (and during `transitioning` wait—`!isTransitioning` unmounts stage children while `StartTransitionOverlay` z-index `1000` is shown).
  - Returns `null` if `!maze`.
- **Pause (`PauseScreen`)**:
  - `PauseScreen` renders as a full-screen `position: fixed; z-index: 35` overlay over the viewport/HUD (`z-index: 20`). `MazeSceneEngine.setPaused(true)` stops `requestAnimationFrame` (`MazeSceneEngine.js:2840-2848, 12100-12112`), freezing `syncFrame` updates while paused. Resuming restarts the loop cleanly.
- **Spawn / Arrival / Extraction Sequences**:
  - Minimap stays visible and updates `playerWorldPos`/`yaw` as the camera walks out of/into the elevator, **except** pressing `H` (`handleTriggerWayfinder`) is blocked during active spawn, arrival, extraction, or level transition sequences (`MazeViewport3D.jsx:460-467`).
- **Hiding Spots**:
  - Minimap remains visible while hiding (`HidingSpot` enclosure vignette sits at lower z-index inside the viewport before `.maze-hud-layer` `z-index: 20`). No hiding-specific minimap suppression exists.
- **Game Over & Victory (`hasWon || isGameOver`)**:
  - `MazeViewport3D` sets `isInteractive = false` (blocks Wayfinder `H`), sets `hasEffectsDisabled = true` (`minimapActiveEffects = null`, disabling Lantern/Echo/Watcher's Eye/Compass visual overlays on the minimap), while the Modal backdrop/dialog (`--z-backdrop: 40`, `--z-modal: 50`) and `.maze-damage-overlay--gameover` render over/under the HUD respectively.
- **Level Change / Restart (`runId` or `maze` change)**:
  - `runKey` updates -> `ensureExploration` creates a fresh `Uint8Array` exploration state, clears `liveMotionRef`, clears Wayfinder route cache & render signatures, and resets `hintState` (`remaining: 3`) automatically because `hintState.runKey !== runKey`.
- **Inter-Level Elevator Transition (`ElevatorTransitionOverlay`)**:
  - `position: fixed; z-index: 950` covers everything including HUD while doors close, next maze mounts, and doors open; new maze triggers `runKey` change so new level fog resets cleanly behind closed doors.
- **Desktop vs Mobile/Touch on Web**:
  - Web explicitly blocks touch-capable devices (`src/utils/deviceSupport.js` + `TouchUnsupportedScreen.jsx`). However, `.maze-hud-bottom` and `.maze-minimap` include responsive CSS rules for narrow windows (`<= 860px`) and short windows (`max-height: 620px`).

---

## 8. Explicitly Absent Features in Web Implementation

To ensure faithful parity without accidental scope creep, note what does **NOT** exist on web:
- **No Three.js minimap camera / render target** (`Minimap3D` is a pure 2D Canvas widget).
- **No user minimap hide/show/expand toggle keybind or button**.
- **No user zoom-in / zoom-out controls** (always auto-fits the whole maze grid).
- **No player-centered scrolling/clipping viewport** (the full maze grid rectangle is always mapped inside the canvas bounds).
- **No rotating-map / heading-up mode** (always fixed North-up; only player arrow + cone rotate).
- **No minimap click/touch/hover interactivity** (`pointer-events: none` on `.maze-minimap` and `.maze-minimap__hint-banner`).
- **No High-Contrast Mode CSS overrides** for `.maze-minimap` or canvas colors (`[data-high-contrast='true']` rules in `maze.css` target level/score HUD, crosshair, and equipment HUD, not `.maze-minimap`).
- **No LocalStorage or Cloud Save persistence** of discovered fog cells or remaining Wayfinder hint charges (`cloudSaveService` only saves level, player cell, inventory, active effects, and `echoPath` is in `NON_RESTORABLE_RUNTIME_FIELDS` recomputed on restore).
- **No distinct Wraith vs Phantom minimap icon** (both use the 8-point star; only `revenant` has a distinct shield shape).
- **No distinct icon for `flare_ammo`** (`renderMinimapCanvas` does not branch on `'flare_ammo'`, so if ever present in `items` it falls through to the default amber `#fbbf24` circle).
- **No onscreen clickable Wayfinder button** on web (only keyboard `H` triggers `triggerHint()`).
