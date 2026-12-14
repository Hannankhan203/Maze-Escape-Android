# THE ABYSS — Minimap Exact Source References, Constants & Formulas

Verified directly against repository source files. Line numbers correspond to the original web files at audit time.

---

## 1. Constants (`src/game/mechanics/minimap.js`, `wayfinder.js`, `worldCoords.js`, `mazeConfig.js`)

```js
// src/game/mechanics/minimap.js:5-13
export const MINIMAP_LOGICAL_SIZE = 156
export const MINIMAP_DEFAULT_WIDTH = 154
export const MINIMAP_DEFAULT_HEIGHT = 124
export const MINIMAP_MAX_DPR = 2

export const SPIRIT_LANTERN_REVEAL_RADIUS_TILES = 8
export const SPECTRAL_COMPASS_REVEAL_RADIUS_TILES = 6
export const WATCHERS_EYE_REVEAL_RADIUS_TILES = 10
export const ENEMY_DIRECT_SIGHT_RADIUS_TILES = 5

// src/game/mechanics/wayfinder.js:4-5
export const DEFAULT_MAX_WAYFINDER_HINTS = 3
export const WAYFINDER_HINT_DURATION_MS = 5000

// src/game/world/worldCoords.js:11
export const CELL_SIZE = 4

// src/game/generation/mazeConfig.js:20-27
export const CELL_TYPES = { PATH: 0, WALL: 1 }
export const MIN_MAZE_DIMENSION = 5
export const MAX_MAZE_DIMENSION = 51
export const DEFAULT_BASE_MAZE_DIMENSION = 13

// src/game/three/threeConfig.js:176
DEFAULT_KEY_BINDINGS.wayfinder = 'h'
```

---

## 2. Core Mathematical Formulas

### 2.1 Grid <-> World <-> Minimap Canvas Mapping
From `src/game/world/worldCoords.js:68-108` and `src/game/mechanics/minimap.js:498-504, 720-724, 952-980, 1246-1250`:

```js
// World origin (top-left corner of cell [0,0], centered at (0,0))
originX = -(cols * CELL_SIZE) / 2
originZ = -(rows * CELL_SIZE) / 2

// Continuous world (x, z) -> clamped fractional grid position
colFrac = Math.max(0.5, Math.min(cols - 0.5, (worldPos.x - originX) / CELL_SIZE))
rowFrac = Math.max(0.5, Math.min(rows - 0.5, (worldPos.z - originZ) / CELL_SIZE))

// Canvas auto-fit cell size & centering offset
padding = 4
drawW = Math.max(1, width - padding * 2)
drawH = Math.max(1, height - padding * 2)
cellSize = Math.min(drawW / cols, drawH / rows)
offsetX = (width - cellSize * cols) / 2
offsetY = (height - cellSize * rows) / 2

// Fractional grid -> canvas logical CSS pixels
px = offsetX + colFrac * cellSize
py = offsetY + rowFrac * cellSize
```

### 2.2 Camera Yaw -> 2D Canvas Facing Vectors
From `src/game/three/CameraRig.js:71-74, 917-929` and `src/game/mechanics/minimap.js:1332-1336`:
- `yaw = 0` looks along `-Z` (North / `row - 1` / canvas up `-Y`).
- `yaw = -Math.PI / 2` looks along `+X` (East / `col + 1` / canvas right `+X`).

```js
const fx = -Math.sin(safeYaw) // forward X in canvas
const fy = -Math.cos(safeYaw) // forward Y in canvas
const rx = -fy                // right X = Math.cos(safeYaw)
const ry = fx                 // right Y = -Math.sin(safeYaw)
```

### 2.3 Relative Wayfinder Bearing
From `src/game/mechanics/wayfinder.js:100-120`:
```js
const forwardDot = dx * headingX + dy * headingY
const rightDot = dx * rightX + dy * rightY
const relativeBearingRad = normalizeAngleRad(Math.atan2(rightDot, forwardDot))
// |angle| <= PI/4 -> 'ahead', >= 3*PI/4 -> 'behind', > 0 -> 'right', < 0 -> 'left'
```

### 2.4 DPR Clamping & Resolution Sync
From `src/game/mechanics/minimap.js:803-865`:
```js
dpr = Math.min(2, Math.max(1, Number(devicePixelRatio) || 1))
targetWidth = Math.max(1, Math.round(safeWidth * dpr))
targetHeight = Math.max(1, Math.round(safeHeight * dpr))
// ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
```

---

## 3. Fog-of-War & Anti-Wallhack Algorithms

### 3.1 `revealAroundCell` (`src/game/mechanics/minimap.js:121-177`)
1. Reveals `3x3` block `[row - 1 .. row + 1, col - 1 .. col + 1]`.
2. For each of 4 cardinal directions, marches `step = 1 .. corridorRange` (`4`):
   - Marks `(r, c)` discovered.
   - If `maze.grid[r][c] !== CELL_TYPES.PATH`, `break` (stops at wall without looking behind it).
   - Otherwise, marks the 2 perpendicular flanking cells discovered.

### 3.2 `hasCorridorLineOfSight` (`src/game/mechanics/minimap.js:401-442`)
```js
const dRow = toCell.row - fromCell.row
const dCol = toCell.col - fromCell.col
const dist = Math.hypot(dRow, dCol)
if (dist > maxDistanceTiles) return false // default maxDistanceTiles = 5
if (dist < 1e-4) return true

const steps = Math.max(2, Math.ceil(dist * 4))
for (let i = 1; i < steps; i += 1) {
  const t = i / steps
  const sampleRow = Math.floor(fromCell.row + 0.5 + dRow * t)
  const sampleCol = Math.floor(fromCell.col + 0.5 + dCol * t)
  if (!isInBounds(sampleRow, sampleCol, dims.rows, dims.cols)) return false
  if (maze.grid[sampleRow][sampleCol] === CELL_TYPES.WALL) return false
}
return true
```

### 3.3 `resolveVisibleMinimapEnemies` (`src/game/mechanics/minimap.js:465-599`)
- Visible if `(isWatchersEye && distTiles <= 10) || enemy.isWatchersEyeRevealed === true` (`visibilityReason: 'watchers_eye'`).
- Otherwise visible ONLY if `isCellDiscovered(exploration, row, col)` AND `hasCorridorLineOfSight(maze, playerCell, { row, col }, 5)` (`visibilityReason: 'line_of_sight'`).

---

## 4. Key Integration Points & Signatures

### 4.1 Engine Frame Payload (`src/game/three/MazeSceneEngine.js:11704-11733`)
```js
payload.playerGridCell = resolvePlayerGridCell()
payload.playerWorldPos = this._playerWorldPos
payload.yaw = this.cameraRig ? this.cameraRig.getLookDirection().yaw : 0
payload.enemyManager = this.enemyManager
payload.hazardManager = this.hazardManager
this._onFrame(payload)
```

### 4.2 Viewport Bridge (`src/components/game/MazeViewport3D.jsx:1269, 2977-2997`)
```jsx
// Inside engine.setFrameCallback:
minimapRef.current?.syncFrame(frameData)

// Mounted inside .maze-hud-bottom-left (gated by !isTransitioning):
<Minimap3D
  ref={minimapRef}
  maze={maze}
  runId={runId}
  currentLevel={resolvedCurrentLevel}
  playerCell={playerCell}
  items={items}
  keycards={keycards}
  echoPath={echoPath}
  activeEffects={minimapActiveEffects}
  hazards={maze?.hazards || null}
  enemies={maze?.enemies || null}
  objectivesEnabled={objectivesEnabled}
  isExitLocked={isExitLocked}
  controlsEnabled={isInteractive}
  wayfinderEnabled={wayfinderEnabled}
  spiritLanternActive={isSpiritLanternActive}
  echoRevealActive={isEchoRevealActive}
  watchersEyeActive={isWatchersEyeActive}
  spectralCompassActive={isSpectralCompassActive}
/>
```

### 4.3 `Minimap3D` Imperative Handle (`src/components/game/Minimap3D.jsx:592-664`)
- `syncFrame(frameData)`
- `triggerHint()`
- `getExplorationState()`
- `getSnapshot(options)`
- `getWayfinderState()`

### 4.4 `runKey` & Deduplication Signatures (`src/components/game/Minimap3D.jsx:55, 279-281, 310, 385-393`)
```js
const runKey = `${resolvedLevel}-${maze?.id || 'none'}-${maze?.seed ?? 's'}-${runId}`
const revealSig = `${data.runKey}|${activeCell.row},${activeCell.col}|${lantern}${echo}${compass}|${items.length}|${keycards.length}|${echoPath?.length || 0}`
const routeKey = `${data.runKey}|${activeCell.row},${activeCell.col}|${Boolean(objectivesEnabled)}|${Boolean(isExitLocked)}|${kSig}`
const sig = `${data.runKey}|${logicalWidth}x${logicalHeight}@${dpr}|${exploration.discoveredCount}|${wx},${wz}|${yawSig}|${items.length}|${keycards.length}|${isExitLocked}|${effectSig}|${enemyThreatSig}|${wfSig}`
```
