# Sandbox Hiding Spots Architecture & Runtime Interaction

Hiding spots share the exact placement, stealth, collision, and controller mechanics between Campaign and Sandbox, with Sandbox allowing fine-grained enable/disable, per-type quantities, preference tuning, and manual cell placement for all **8 hiding spot archetypes**.

---

## 1. Complete Catalog of All 8 Hiding Spot Types (`src/game/mechanics/hidingConfig.js`)

| Type ID (`HIDING_SPOT_TYPES`) | Display Label | Entry Type / Controller | Stealth Bonus / Detection Reduction | Noise / Special Properties | Sandbox Max Qty |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `'metal_cupboard'` | **Metal Cupboard** | `MetalCupboardHidingController.js` | High enclosure concealment (`concealment: 0.92`) | Door swing + latch audio; full visual barrier | `10` |
| `'elevated_platform'` | **Elevated Platform** | `ElevatedPlatformHidingController.js` | Vertical climb above floor sightline | Player Y raises onto platform deck; requires clearance above | `10` |
| `'pipe_crawlspace'` | **Pipe Crawlspace** | `PipeCrawlspaceHidingController.js` | Low crouch crawl beneath pipe cluster | Crouched eye height + constricted camera yaw | `10` |
| `'machinery_hiding'` | **Industrial Machinery** | `MachineryHidingController.js` | Concealed behind heavy turbine housing | Metallic industrial enclosure | `10` |
| `'wall_alcove'` | **Wall Alcove** | `WallAlcoveHidingController.js` | Recessed wall niche | Placement requires adjacent solid `CELL_TYPES.WALL` tile | `10` |
| `'heavy_industrial_curtains'` | **Heavy Curtains** | `HeavyCurtainsHidingController.js` | Soft cloth visual occlusion | Curtain drape sway animation on entry/exit | `10` |
| `'floor_hatch'` | **Floor Hatch** | `FloorHatchHidingController.js` | Sub-floor pit concealment (`concealment: 0.95`) | Hatch cover opens & seals above player; **dynamic enemyOnly solid floor collider** (`HidingSpotAgent.js`) | `10` |
| `'storage_shelves'` | **Storage Shelves** | `StorageShelvesHidingController.js` | Concealment behind stocked industrial rack | Tall shelving frame (`VISION_OCCLUSION_MIN_HEIGHT`) | `10` |

*(Exact per-type concealment multipliers, entry durations, exit durations, camera offsets, and light/fog tweaks are exported from `HIDING_SPOT_CONFIG` in `src/game/mechanics/hidingConfig.js`.)*

---

## 2. Placement & Coexistence Rules (`hidingSpotPlacement.js`, `placementCoexistence.js`)

1. **Sandbox Filtering (`resolveSandboxCategoryOptions()`):**
   - Only types with `enabled: true` (or manual placements for enabled types) are passed to `placeHidingSpotsWithReport()`.
   - When none are enabled, `maze.hidingSpots = []`.
2. **Coexistence Checks (`placementCoexistence.js:1-1853`):**
   - Hiding spots are placed **first** in the generation pipeline so hazards, props, enemies, and collectibles respect their footprints and `entryAnchor` tiles.
   - Structural validation checks:
     - Walkable corridor interior (never on `start`, `exit`, or outer boundary)
     - Adjacent wall availability (e.g., `wall_alcove` or cupboard back-wall alignment)
     - `minSpacing` between hiding spots
     - Unobstructed entry-approach tile (`entryAnchor`) so the player cannot get soft-locked entering or exiting
     - Non-interference with active hazard footprints (`rubble_collapse`, `steam_pipe`, etc.) and tall props.

---

## 3. Registration, Colliders & Threat Denial (`HidingSpotManager.js`, `HidingSpotAgent.js`, `MazeSceneEngine.js`)

### 3.1 Initialization (`HidingSpotManager.setMaze`)
- `HidingSpotManager.setMaze(maze)` creates one `HidingSpotAgent` per entry in `maze.hidingSpots`, adds its procedural 3D group (`buildHidingSpot.js`) to the scene, and connects two critical hooks from `MazeSceneEngine`:
  - **`setEntryBlocker(...)`:** Blocks hiding entry whenever `isHazardBlockingHidingEntry()` is true (e.g., player is mid-repair or carrying rubble/pipes).
  - **`setEntryValidator(...)`:** Calls `_tryHandleHidingDenial(spot)` to block hiding if an active **Phantom** or **Revenant** currently has line-of-sight or close pursuit range.

### 3.2 Dynamic Collider Synchronization (`_syncHidingSpotColliders` & `propCollision.js`)
- Hiding spots register dynamic OBB colliders in `maze.propColliders`:
  - Solid backing/frame structures (`hiding_metal_cupboard`, `hiding_machinery_hiding`, `hiding_storage_shelves`, `hiding_elevated_platform`, `hiding_pipe_crawlspace`) use calibrated `height` and `blocksVision` flags (`propCollision.js:10-49`) so **melee/collision and enemy vision raycasts treat low/open vs. tall props accurately**.
  - When a player hides inside an enclosed spot (like `floor_hatch` or `metal_cupboard`), `enemyOnly` collider flags prevent enemies from walking straight through the occupied hiding shell while ensuring the player can cleanly exit to `entryAnchor` without getting trapped.

### 3.3 Entering, Concealment & Forced Cancellation (`MazeSceneEngine.js:3515-3696`)
- **Enter/Exit Trigger:** Pressing `H` (or contextual `E` prompt when facing a spot) calls `hidingSpotManager.interactWithSpot(...)` -> triggers the spot's dedicated controller (`metalCupboardController`, `floorHatchController`, etc.).
- **First-Person Camera Transition:** Smoothly interpolates `CameraRig` into the spot's interior pose (`eyeOffset`, clamped look yaw/pitch, reduced flashlight bounce).
- **Stealth Effect:** While `isPlayerConcealedInHiding()` is `true`, `EnemyAgent._checkPerception()` applies the hiding spot's concealment factor, preventing Wraith/Phantom/Revenant visual spotting unless the enemy witnessed the player enter!
- **Mid-Entry Threat Cancellation (`_enforceMidEntryRevenantThreatCancellation()`, lines 3601–3629):** Every frame during an entry transition, `MazeSceneEngine` re-checks `_tryHandleHidingDenial(spot, { midEntry: true })`. If a Phantom or Revenant spots the player mid-entry, it immediately aborts the controller (`ctrl.cancel({ immediate: true, placeAtEntry: true })`), restores colliders, and calls `_notifyEnemiesOnHidingExit()` so enemies pursue the interrupted player.
- **Mutual Exclusion:** While concealed, entering, exiting, or during the `0.12s` first-person camera settle (`isFirstPersonCameraSettling()`), players cannot trigger hazards (`isHidingBlockingHazardInteraction()`) or fire/draw weapons (`BLOCKED_HIDING`).
