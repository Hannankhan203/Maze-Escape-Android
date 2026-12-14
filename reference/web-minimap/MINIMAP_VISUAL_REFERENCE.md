# THE ABYSS — Web Minimap Visual & Layout Reference

> **Screenshot Availability Note:** Live runtime browser screenshots were **not** captured during this Phase 1 audit because this container environment has no Chromium/Chrome/Playwright browser binary installed (and modifying `package.json` or installing packages is out of bounds for this read-only audit). Every dimension, color, stroke width, font style, shape path, and breakpoint below is extracted verbatim from `src/styles/maze.css`, `src/styles/tokens.css`, and `src/game/mechanics/minimap.js`. No fictional screenshots or redesigned visuals were created.

---

## 1. Screen Placement & HUD Hierarchy

```
+-----------------------------------------------------------------------+
| .maze-viewport-3d (100vw x 100dvh, #0C121C)                           |
|   .maze-viewport-3d__stage (z-index: 10)                              |
|     [WebGL 3D Canvas (100% x 100%)]                                   |
|     .maze-damage-overlay (z-index: 4)                                 |
|     .maze-hud-layer (z-index: 20, pointer-events: none)               |
|       .maze-hud-inner (max-width: min(100%, 120rem);                  |
|                        ultrawide >=2560px: 96rem;                     |
|                        padding: clamp(0.6rem,1.5vh,1.125rem)          |
|                                 clamp(0.65rem,1.8vw,1.35rem))         |
|         +-----------------------------------------------------------+ |
|         | .maze-hud-top (Vitals top-left, timer center, inventory R)| |
|         +-----------------------------------------------------------+ |
|                                                                       |
|         +-----------------------------------------------------------+ |
|         | .maze-hud-bottom (grid: minmax(0,1fr) auto minmax(0,1fr)) | |
|         |                                                           | |
|         |  [Hint Banner: bottom: calc(100% + 0.25rem)] (if active)  | |
|         |  +-------------------+   [Hiding / Prompt]   [Equipment]  | |
|         |  | .maze-minimap     |     bottom-center     bottom-right | |
|         |  | (bottom-left)     |                                    | |
|         |  +-------------------+                                    | |
|         +-----------------------------------------------------------+ |
+-----------------------------------------------------------------------+
```

### Narrow Viewport Repositioning (`@media (max-width: 860px)`)
When width `<= 860px`, `.maze-hud-bottom` switches to a 2-row grid so the bottom-center prompts never collide with the minimap:
- **Row 1 (cols 1..2)**: `.maze-hud-bottom-center` (hiding HUD / interaction prompt), centered.
- **Row 2, Col 1**: `.maze-hud-bottom-left` (`.maze-minimap`), left-aligned.
- **Row 2, Col 2**: `.maze-hud-bottom-right` (equipment / flare gun HUD), right-aligned.
- Row/column gap: `1.75rem 0.65rem`.

---

## 2. Container Frame, Sizing & Typography

| Element / Selector | Exact CSS Specification |
| :--- | :--- |
| **`.maze-minimap`** | `position: relative; z-index: 18; box-sizing: border-box;`<br>`width: clamp(124px, min(11vw, 19vh), 184px);`<br>`aspect-ratio: 160 / 130;` (~1.2308:1 horizontal rectangle)<br>`height: auto; margin: 0; padding: 0; pointer-events: none; user-select: none;` |
| **Short-height breakpoint (`@media (max-height: 620px)`)** | `.maze-minimap { width: clamp(104px, min(11vw, 18vh), 160px); }` |
| **`.maze-minimap__body`** | `width: 100%; height: 100%; padding: 2px; border-radius: 9px;`<br>`border: 1px solid rgba(74, 98, 133, 0.62);`<br>`background-color: rgba(8, 12, 20, 0.88);`<br>`box-shadow: 0 4px 12px rgba(6, 9, 14, 0.55), 0 0 10px rgba(0, 0, 0, 0.52);`<br>`overflow: hidden;` |
| **`.maze-minimap__canvas`** | `width: 100%; height: 100%; border: 0; border-radius: 6px; background-color: #060a11;`<br>Fallback intrinsic attributes: `width={154} height={124}` (`MINIMAP_DEFAULT_WIDTH = 154`, `MINIMAP_DEFAULT_HEIGHT = 124`). Backing buffer scaled by `Math.min(2, Math.max(1, dpr))`. |
| **`.maze-minimap__hint-banner`** | Positioned above minimap: `position: absolute; left: 0; bottom: calc(100% + 0.25rem);`<br>`width: max-content; max-width: min(14rem, 52vw); padding: 0.2rem 0.45rem;`<br>`border-radius: 3px` (`--radius-xs`)`;`<br>`border: 1px solid rgba(52, 211, 153, 0.72);`<br>`background-color: rgba(8, 15, 22, 0.94);`<br>`font-family: 'JetBrains Mono', ui-monospace, 'SFMono-Regular', Menlo, Consolas, monospace;`<br>`font-size: 0.58rem; font-weight: 700; letter-spacing: 0.04em; text-transform: uppercase;`<br>`color: #6ee7b7; box-shadow: 0 4px 12px rgba(6, 9, 14, 0.55); pointer-events: none;` |
| **Hint Banner `@media (max-width: 860px)`** | `max-width: min(12rem, 55vw); font-size: 0.54rem; white-space: normal;` |

> **Resulting CSS Sizes Across Common Viewports:**
> - **1920x1080**: `min(11vw=211.2, 19vh=205.2)` -> clamped to **184px x 150px**
> - **1440x900**: `min(158.4, 171)` -> **158px x 128px**
> - **1280x720**: `min(140.8, 136.8)` -> **137px x 111px**
> - **900x400 (`max-height: 620px`)**: `min(99, 72)` -> clamped up to **104px x 85px**

---

## 3. Canvas Palette, Geometry & Render Z-Order

Inside `renderMinimapCanvas()` (`src/game/mechanics/minimap.js:952-1443`), layout math uses `padding = 4`, `cellSize = Math.min((width - 8) / cols, (height - 8) / rows)`, centered at `(offsetX, offsetY)`. Entities draw strictly in the following **14-layer back-to-front order**:

### Layer 1–2: Terrain & Fog
| Feature | Condition | Visual Spec |
| :--- | :--- | :--- |
| **Unexplored Fog / Background** | Always | Solid fill `#060a11` over `(0, 0, width, height)` |
| **Explored Wall (`CELL_TYPES.WALL = 1`)** | `isCellDiscovered(r, c)` | `#26354d` square `fillRect(x, y, ceil(cellSize), ceil(cellSize))` |
| **Explored Corridor (`CELL_TYPES.PATH = 0`)** | `isCellDiscovered(r, c)` | `#111a2b` square `fillRect(x, y, ceil(cellSize), ceil(cellSize))` |

### Layer 3–5: Echo Path, Start & Exit Gates
| Feature | Condition | Visual Spec |
| :--- | :--- | :--- |
| **Echo Reveal Path Dots** | `echoRevealActive` & discovered step | Cyan circles `rgba(56, 189, 248, 0.72)`, radius `max(1.1, cellSize * 0.16)` at cell centers |
| **Start Elevator** | `maze.start` discovered | Outlined square, `r = max(2, cellSize * 0.24)`, `strokeStyle: 'rgba(129, 140, 248, 0.85)'`, `lineWidth: 1.25` |
| **Exit Gate (Locked)** | `maze.exit` discovered & `objectivesEnabled && isExitLocked` | Filled square `r = max(2.6, cellSize * 0.34)`, fill `#ef4444`, border `#fecaca` (`lineWidth: 1`), plus horizontal center lock bar (`±0.55r`) |
| **Exit Gate (Unlocked)** | `maze.exit` discovered & unlocked | Same square size, fill `#10b981`, border `#a7f3d0` (`lineWidth: 1`), plus inner circle radius `max(1.1, r * 0.45)` |

### Layer 6: Discovered Hazards
| State | Shape | Colors |
| :--- | :--- | :--- |
| **Active / Dormant / Warning** | Inverted warning triangle (`hx ± 0.85*hazR, hy - 0.7*hazR` to bottom point `hy + 0.9*hazR`; `hazR = max(1.9, cellSize * 0.24)`) | Fill `rgba(249, 115, 22, 0.85)`, stroke `#fed7aa`, `lineWidth: 0.8` |
| **Disabled (`state === 'disabled'`)** | Same inverted triangle | Fill `rgba(100, 116, 139, 0.55)`, stroke `#94a3b8`, `lineWidth: 0.8` |

### Layer 7: Discovered Collectibles (`itemRadius = max(1.8, cellSize * 0.22)`)
| Type | Shape | Colors / Details |
| :--- | :--- | :--- |
| `health_capsule` | Plus / Cross (`arm = max(2.1, r*1.15)`, `thick = max(1.2, arm*0.45)`) | Fill `#f43f5e` (no stroke) |
| `soul_shards` | Tall diamond crystal (`r = max(2.2, r*1.2)`, width `0.72r`) | Fill `#a855f7`, stroke `#e9d5ff` (`0.85px`) |
| `energy_cell` | Vertical battery cell (`bw = max(2.2, r*1.05)`, `bh = max(3.0, r*1.45)`) + top terminal cap | Body `#10b981`, cap `#fbbf24`, border `#a7f3d0` (`0.75px`) |
| `echo_reveal` | Bullseye dot + concentric outer ring (`1.35r`) | Inner fill `#38bdf8`, outer stroke `#e0f2fe` (`0.85px`) |
| `time_fragment` | Hourglass polygon (`r = max(2.1, r*1.15)`) | Fill `#ec4899`, stroke `#fbcfe8` (`0.8px`) |
| `watchers_eye` | Horizontal eye diamond (`rx = max(2.6, r*1.35)`, `ry = max(1.6, r*0.85)`) + iris dot (`max(1, r*0.42)`) | Body `#8b5cf6`, stroke `#ddd6fe` (`0.8px`), pupil `#fde047` |
| `echo_pulse` | Outer shockwave ring (`1.3r`) + inner core (`0.65r`) | Ring `#06b6d4` (`1.1px`), core `#67e8f9` |
| `spirit_lantern` | Lantern pentagon (`r = max(2.2, r*1.2)`) | Fill `#fbbf24`, stroke `#fef3c7` (`0.9px`) |
| `spectral_compass` | Filled circle (`1.1r`) | Fill `#3b82f6`, stroke `#bfdbfe` (`0.85px`) |
| `phantom_veil` | Filled circle (`1.05r`) | Fill `#22d3ee`, stroke `#cffafe` (`0.85px`) |
| `warding_charm` | 6-vertex shield/crest (`r = max(2.1, r*1.15)`) | Fill `#f59e0b`, stroke `#fef3c7` (`0.85px`) |
| *Fallback (incl. `flare_ammo`)* | Simple circle (`r`) | Fill `#fbbf24` |

### Layer 8: Discovered Keycards
- Only drawn when `objectivesEnabled && Array.isArray(keycards)`:
- **Upward triangle**: `keyR = max(2.3, cellSize * 0.28)`, top `(kx, ky - keyR)`, bottom corners `(kx ± 0.9*keyR, ky + 0.8*keyR)`, fill `#22d3ee`, stroke `#cffafe`, `lineWidth: 0.85`.

### Layer 9: Visibility-Filtered Enemies (`enemyR = max(2.3, cellSize * 0.3)`)
| Enemy Type | Shape | Normal Direct LOS Palette | Watcher's Eye Palette |
| :--- | :--- | :--- | :--- |
| **`revenant`** | Outer circle (`1.24 * revR`) + 6-point armored shield (`revR = 1.18 * enemyR`) + inner core dot (`max(1.1, 0.28*revR)`) | Outer ring `rgba(251, 146, 60, 0.85)` (`1.15px`); Shield `#dc2626` / stroke `#fcd34d` (`1.05px`); Core `#fde68a` | Outer ring `rgba(217, 70, 239, 0.85)`; Shield `#a855f7` / stroke `#fae8ff`; Core `#faf5ff` |
| **`wraith` / `phantom`** | Outer circle (`1.25 * enemyR`) + 8-point star burst | Outer ring `rgba(244, 63, 94, 0.78)` (`0.9px`); Star `#e11d48` / stroke `#fecdd3` (`0.85px`) | Outer ring `rgba(192, 132, 252, 0.78)`; Star `#c084fc` / stroke `#f3e8ff` |

### Layer 10–14: Player Overlays & Directional Arrow (Around `(px, py)`)
1. **Wayfinder Compass Ring + Direction Pointer** (when `wayfinderEnabled` and `direction !== 'here'`):
   - Ring centered on player: `ringRadius = max(6, cellSize * 0.95)`.
   - Passive mode (`activeHint == null`): `lineWidth: 1`, ring stroke `rgba(34, 211, 238, 0.45)` (keycard) or `rgba(52, 211, 153, 0.42)` (exit), triangle `wingSize = 2.3`, tip at `ringRadius + 2.6`.
   - Active Beacon (`H` pressed, 5s): `lineWidth: 1.25`, ring stroke `rgba(34, 211, 238, 0.8)` (keycard) or `rgba(52, 211, 153, 0.72)` (exit), triangle `wingSize = 3.2`, tip at `ringRadius + 3.5`. Triangle fill: `#22d3ee` (keycard) or `#34d399` (exit).
2. **Spectral Compass Aura** (when active):
   - Ring centered on player: `compassR = max(8, cellSize * 1.85)`, `strokeStyle: 'rgba(59, 130, 246, 0.55)'`, `lineWidth: 1.1`.
3. **Spirit Lantern Aura** (when active):
   - Disc centered on player: `lanternR = max(10, cellSize * 2.2)`, `fillStyle: 'rgba(251, 191, 36, 0.12)'`, `strokeStyle: 'rgba(251, 191, 36, 0.55)'`, `lineWidth: 1.25`.
4. **Player Heading Cone**:
   - Triangle fan from `(px, py)` forward by `coneLen = max(7, cellSize * 1.45)`, half-width `coneHalf = max(3.5, cellSize * 0.6)`, fill `rgba(245, 158, 11, 0.24)`.
5. **Player Directional Arrow (Drawn Last)**:
   - Chevron/arrowhead (`arrowSize = max(3.2, cellSize * 0.44)`):
     - Tip: `(px, py) + f * arrowSize * 1.35`
     - Left/Right fins: `(px, py) - f * arrowSize * 0.8 ± r * arrowSize * 0.85`
     - Rear notch: `(px, py) - f * arrowSize * 0.35`
   - Fill `#f59e0b`, stroke `#fef3c7`, `lineWidth: 1`.
