# THE ABYSS — Android Minimap Implementation Guide (Phase 2 Blueprint)

**Target Stack (per Phase 1 specification):**
- **Expo SDK 58**
- **React Native & JavaScript/JSX only** (no TypeScript)
- **Three.js via `expo-gl`** (imperative native Three.js rendering)
- **Existing `NativeGameplayViewport` and `NativeSceneSession` architecture**

> **Workspace Note:** Only the original web repository was present in this workspace during Phase 1; the native Android files (`NativeGameplayViewport`, `NativeSceneSession`, HUD modules) were not available here for direct inspection. Exact Android file paths and callback names inside `NativeSceneSession` / `NativeGameplayViewport` must be confirmed at the start of Phase 2 before integrating.

---

## 1. Reuse vs. Browser-Specific Adaptation Matrix

| Web Module / Capability | Android Classification | Reason & Phase 2 Action |
| :--- | :--- | :--- |
| **`createExplorationState`, `isCellDiscovered`, `revealAroundCell`, `revealPathsInRadius`, `revealEchoPath`, `revealNearbyObjectivesInRadius`, `applyMinimapRevealEffects`** (`minimap.js`) | **100% Pure JS Reusable** | Zero DOM/browser dependencies. Uses standard JS + `Uint8Array` + `Math.hypot`. |
| **`hasCorridorLineOfSight`, `resolveVisibleMinimapEnemies`, `resolveVisibleMinimapHazards`, `buildMinimapSnapshot`** (`minimap.js`) | **100% Pure JS Reusable** | Imports only `CELL_TYPES` and `CELL_SIZE`/`worldToGrid`. |
| **`wayfinder.js`** + **`findShortestPath`** (`pathfinder.js`) | **100% Pure JS Reusable** | Zero DOM APIs; reusable `TypedArray` BFS + `O(1)` `formatWayfinderHintFromResolved`. |
| **`worldCoords.js`** (`CELL_SIZE = 4`, `worldToGrid`, `gridToWorld`) | **100% Pure JS Reusable** | Identical 3D maze coordinate convention if `NativeSceneSession` keeps web world scale. |
| **`renderMinimapCanvas`** (`minimap.js:871-1443`) | **Browser 2D Canvas -> Adapt** | Calls `canvas.getContext('2d')` (`fillRect`, `strokeRect`, `arc`, `moveTo`, `lineTo`). Must be ported to the chosen RN/GL minimap renderer. |
| **`Minimap3D.jsx`** (`ResizeObserver`, `window.matchMedia`, `getBoundingClientRect`, `dataset`) | **Browser React DOM -> Replace** | Port state/ref logic (`liveMotionRef`, `explorationRef`, `revealSig`, `sig`, `wayfinderRouteCacheRef`, `hintTimeoutRef`) into a React Native HUD component using `onLayout` and `PixelRatio.get()`. |
| **`src/styles/maze.css`** (`clamp`, `vw/vh`, `aspect-ratio`, `box-shadow`) | **CSS -> RN `StyleSheet`** | Compute responsive width from `useWindowDimensions()`, `aspectRatio: 160 / 130`, `pointerEvents="none"`, RN border/radius/elevation. |
| **Keyboard `H` (`useContinuousInput`)** | **Keyboard -> Mobile Touch Trigger** | Web has no onscreen Wayfinder button because it gates out touch devices; Android requires an optional tactile HUD button (or dedicated tap target outside `pointerEvents="none"` minimap box) wired to `triggerHint()`. |

---

## 2. Recommended Rendering Strategy for Expo SDK 58 (`expo-gl`) + RN

Because the web minimap is a **2D HUD vector/grid overlay** (NOT a 3D `OrthographicCamera` scene), avoid mixing minimap UI geometry into the main 3D Three.js `Scene` or sharing the main 3D framebuffer's camera/depth state.

### Option A (Strongly Recommended): React Native Vector Overlay (`react-native-svg`) OR Lightweight RN HUD View Layer
If `react-native-svg` is installed (or permitted in Expo SDK 58):
- **Why it fits best**:
  - **Zero interference with `expo-gl`**: Never touches the GL context, `WebGLRenderer` viewport/scissor state, main `PerspectiveCamera` (FP/TP), torch `SpotLight` shadow maps, or damage/hiding post/vignette layers.
  - **1:1 primitive parity**: Every shape in `renderMinimapCanvas` (`fillRect`, `strokeRect`, `arc`, `beginPath/moveTo/lineTo/closePath`) maps directly to SVG `<Rect>`, `<Circle>`, `<Polygon>`, `<Path>` (or `<G>` transforms for player arrow & cone).
  - **Crisp vector edges at all Android DPIs** without managing a separate GL texture or 2D bitmap upload.
- **Optimization for up to 51x51 mazes (~2,601 cells)**:
  - Do **not** recreate 2,601 React `<Rect>` nodes every frame!
  - Split layers cleanly:
    1. **Explored Map Layer (Low-frequency)**: Only updates when `exploration.discoveredCount` changes (typically once per entered cell or powerup pickup). Can batch explored corridor runs or render a cached path string (`<Path d="..." />` — 1 path for discovered walls `#26354d`, 1 path for discovered corridors `#111a2b`), making 51x51 terrain render as **2 SVG Path nodes total**!
    2. **Dynamic Entity & Player Layer (Motion-frequency)**: Throttled to ~15–20 Hz (or thresholded via `sig` deduping) updating only visible items, keycards, hazards, LOS enemies, Wayfinder ring, powerup auras, and the player cone + chevron.

### Option B (If Pure Expo/RN Without Extra SVG Dependencies): Dedicated Three.js 2D Orthographic Scissor Pass on `expo-gl` OR Pre-Allocated RN Cell/Sprite Grid
- **Sub-option B1 (Secondary Orthographic Scene + Viewport/Scissor in `expo-gl`)**:
  - Keep a **completely separate** lightweight `THREE.Scene` + `THREE.OrthographicCamera` (2D top-down ortho in pixel/grid space) rendered **after** the main 3D world render using `renderer.setViewport(...)` + `renderer.setScissor(...)` + `renderer.setScissorTest(true)` + `renderer.clearDepth()`, then **immediately restore** `setScissorTest(false)` and full viewport!
  - **Strict Isolation Rules**:
    - Never add minimap meshes to the main 3D maze `scene`.
    - Wrap the minimap pass in `try/finally` restoring `autoClear`, `scissorTest`, `viewport`, and `camera`.
    - Use `THREE.DataTexture` (`RGBAFormat`, `NearestFilter`, `(cols, rows)`) updated ONLY when `exploration.discoveredCount` changes (`O(rows*cols)` 2.6KB byte write for 51x51 fog+walls+paths!), plus tiny instanced/pooled `MeshBasicMaterial` quads/shapes for player, enemies, items, keycards, hazards, and Wayfinder ring.
    - Frame/border & Hint Banner still render as clean React Native `<View>` / `<Text>` positioned over the scissor rectangle (or around it).
- **Important Caveat on Option B1**: If `NativeGameplayViewport` overlays RN touch controls / SafeArea padding / HUD margins dynamically, aligning a GL scissor box in physical pixels with RN `onLayout` bounds + `PixelRatio.get()` requires careful Y-axis flip (`glY = glHeight - (layoutY + layoutH) * dpr`). Option A (`react-native-svg`) completely avoids GL viewport coordinate fragility.

### Why NOT `WebGLRenderTarget` Top-Down 3D Camera?
Rendering the actual 3D wall meshes from above via an `OrthographicCamera` would **violate** the web minimap's exact visual design (flat `#26354d`/`#111a2b` cells, `#060a11` strict fog-of-war, 14 distinct symbolic 2D item/enemy/hazard shapes, no ceiling occlusion, and far lower GPU cost on low-end Android devices).

---

## 3. Safest Integration Points (`NativeGameplayViewport` & `NativeSceneSession`)

1. **Frame Telemetry Out of `NativeSceneSession` (Zero React Render Loop)**:
   - Reuse the web pattern: `NativeSceneSession` maintains a pre-allocated frame payload object (`playerGridCell`, `playerWorldPos`, `yaw`, `enemies`, `hazards`) and invokes an imperative `onMinimapFrame(payload)` (or `onFrame`) callback registered by `NativeGameplayViewport`.
   - `NativeGameplayViewport` forwards `frameData` straight to `minimapRef.current?.syncFrame(frameData)` via `useImperativeHandle` — **never** calling `setState` on every `requestAnimationFrame` tick.
2. **Coordinate & Yaw Parity Check**:
   - Confirm `NativeSceneSession`'s camera `yaw` uses the exact `CameraRig` convention (`yaw = 0` looking `-Z`, `yaw = -PI/2` looking `+X`). If Android's camera sign differs, adjust only the `fx, fy` sign at the adapter boundary while keeping `minimap.js` / `wayfinder.js` canonical.
   - Ensure `yaw` passed to minimap is the **character/look heading**, matching web (`this.cameraRig.getLookDirection().yaw`) even in third-person free-look.
3. **Touch Controls & Safe-Area Isolation**:
   - Place the minimap wrapper `<View pointerEvents="none">` in the bottom-left HUD anchor, respecting `react-native-safe-area-context` (`insets.left`, `insets.bottom`) so hardware display cutouts / gesture navigation bars never clip the minimap.
   - Because web uses `pointer-events: none`, Android movement joysticks or swipe-look zones underneath the bottom-left corner will continue receiving touches cleanly if `pointerEvents="none"` is preserved (only an explicit Wayfinder trigger button, if placed nearby, should opt into `pointerEvents="auto"`).
4. **Pause, First/Third-Person, Torch, and Modal Safety**:
   - When paused: freeze `NativeSceneSession` tick (just like web `MazeSceneEngine.setPaused`), keep `PauseScreen` / RN modal above HUD `zIndex`, and do **not** clear `explorationRef` until `runKey` actually changes on Restart / Next Level / Main Menu exit.
   - First-Person / Third-Person / Flashlight (Torch): Minimap reads only `playerWorldPos`, `playerGridCell`, `yaw`, and active collectible timers; toggling camera mode or torch never alters minimap camera/projection.
   - Game Over / Victory: Set `controlsEnabled = false` (blocks Wayfinder trigger) and pass `activeEffects = null` (`hasEffectsDisabled`), matching `MazeViewport3D.jsx:1901-1918`.

---

## 4. Android Visual & Responsive Sizing Translation

Translate `.maze-minimap` (`clamp(124px, min(11vw, 19vh), 184px)`, `aspect-ratio: 160 / 130`, `max-height: 620px` -> `clamp(104px, min(11vw, 18vh), 160px)`) to RN `useWindowDimensions()`:

```js
// Landscape phones typically have height 360..430dp -> triggers compact breakpoint
const minScale = height <= 620 ? 104 : 124
const maxScale = height <= 620 ? 160 : 184
const targetWidth = Math.round(
  Math.max(minScale, Math.min(maxScale, Math.min(width * 0.11, height * 0.19)))
)
// Note: On compact Android phones in landscape (e.g. 800x360), 0.18*360 = 64.8 -> clamps cleanly to 104dp x ~84.5dp (matching mazeConfig.js note: "106x84 mobile landscape")!
```

- **Outer Frame (`View`)**: `borderRadius: 9`, `borderWidth: 1`, `borderColor: 'rgba(74, 98, 133, 0.62)'`, `backgroundColor: 'rgba(8, 12, 20, 0.88)'`, `padding: 2`, `aspectRatio: 160 / 130`.
- **Inner Surface**: `borderRadius: 6`, `backgroundColor: '#060a11'`, `overflow: 'hidden'`.
- **Hint Banner**: `position: 'absolute'`, `left: 0`, `bottom: '100%'`, `marginBottom: 4`, `backgroundColor: 'rgba(8, 15, 22, 0.94)'`, `borderColor: 'rgba(52, 211, 153, 0.72)'`, `borderWidth: 1`, `borderRadius: 3`, monospace font (`Platform.select({ android: 'monospace' })`), `#6ee7b7` uppercase text.
- **Wayfinder Mobile Interaction**: Provide an accessible HUD trigger button (or tappable Wayfinder badge when `wayfinderEnabled` and `remainingHints > 0`) since Android users do not have a physical `H` key.

---

## 5. Performance Guidance (Low-End to Flagship Android)

1. **DPR Cap (`MINIMAP_MAX_DPR = 2`)**: Many Android devices report `PixelRatio.get()` of `3.0`–`3.5`; always cap any bitmap/texture/GL backing scale at `2.0` (`Math.min(2, Math.max(1, PixelRatio.get()))`).
2. **Throttling & Frame Deduplication**:
   - Port `revealSig` (re-run fog reveal only on cell change or effect/count change).
   - Port `sig` (skip redraw when `px/pz` hasn't moved `0.01`, `yaw` hasn't turned `0.01 rad`, and no entity/effect changed).
   - On low-end devices (or inside the GL/RN bridge), optionally cap minimap visual redraws to **20–30 Hz** (`50ms`/`33ms` interval) while keeping `revealAroundCell` responsive on cell transitions; the player barely notices difference at `104x85dp` while cutting JS-to-native bridge work by 50–66%.
3. **Avoid Per-Frame Allocations**:
   - Reuse `_framePayload` in `NativeSceneSession`.
   - Maintain `exploration.minRow..maxRow` / `minCol..maxCol` bounds so terrain loops only scan discovered area.
   - Cache Wayfinder BFS in `wayfinderRouteCacheRef` keyed by `(runKey, row, col, objectivesEnabled, isExitLocked, keycardsSig)` so camera turns never re-run BFS.
   - Reuse path strings/array buffers for terrain rendering (invalidate terrain path ONLY when `exploration.discoveredCount` changes).
4. **Enemy Stationary Update Edge Case**:
   - If using `sig` deduping like web, include a lightweight enemy movement/count hash or `watchersEye` tick bucket (~128–250ms) when enemies exist inside `5..10` tiles so approaching enemies animate smoothly on the minimap even while the player stands still.

---

## 6. Lifecycle & Cleanup Checklist

- **`runKey` reset** (`"${level}-${mazeId}-${seed}-${runId}"`): Reinitialize `createExplorationState(maze)`, clear `liveMotionRef`, clear Wayfinder BFS cache, cancel `hintTimeoutRef`, reset `remainingHints = 3`.
- **Background / AppState change**: Clear/pause Wayfinder hint timeout or let it expire cleanly without updating unmounted state.
- **Unmount / Exit to Menu**: Clear `hintTimeoutRef`, null `explorationRef` / `liveMotionRef` / caches, and if using a secondary GL texture/scene, explicitly call `.dispose()` on `DataTexture`, `BufferGeometry`, `Material`, and `WebGLRenderTarget` (if any) during `NativeSceneSession.dispose()`.
