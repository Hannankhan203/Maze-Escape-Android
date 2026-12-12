# THE ABYSS — Player Movement & Physics Audit

This audit captures every coordinate system rule, velocity equation, stamina/exhaustion rule, collision solver, prop/step-over solver, and slowdown modifier from `src/game/world/worldCoords.js`, `src/hooks/useContinuousInput.js`, `src/game/world/gridCollision.js`, `src/game/world/propCollision.js`, `src/game/three/MazeSceneEngine.js`, and `src/game/generation/hazardPlacement.js`.

---

## 1. World Coordinate System & Physical Dimensions

Defined in `src/game/world/worldCoords.js` and `src/game/three/collectiblePickup.js`:

| Constant | Value | Meaning |
| :--- | :--- | :--- |
| `CELL_SIZE` | `4.0 m` | Square size of each grid tile `(row, col)` |
| `WALL_HEIGHT` | `3.0 m` | Height of corridor walls (ceiling clear soffit `~3.0m–3.6m`) |
| `PLAYER_RADIUS` | `0.75 m` | Horizontal circle/capsule collision radius (diameter `1.50m` inside `4.0m` corridors) |
| `PLAYER_CAPSULE_HEIGHT` | `1.80 m` | Matches `DEFAULT_PLAYER_MODEL_CONFIG.height` (`buildPlayer.js`) |
| Origin `(0, 0, 0)` | Center of maze | `worldX = (col - (cols - 1) / 2) * CELL_SIZE`, `worldZ = (row - (rows - 1) / 2) * CELL_SIZE` |
| Cardinal Axes | `+X` East, `+Z` South, `+Y` Up | `row` increases South (`+Z`), `col` increases East (`+X`) |
| Angular Convention | `yaw = 0` faces North (`-Z`) | `forward = (-sin(yaw), 0, -cos(yaw))`, `right = (cos(yaw), 0, -sin(yaw))` |

---

## 2. Input Vector Normalization & Speed Formula

### A. Axis Normalization (`useContinuousInput.js` + `MazeSceneEngine.stepMovement`)
1. `forward` (`+1` W/Up, `-1` S/Down) and `strafe` (`+1` D/Right, `-1` A/Left) sum held directional keys.
2. In `useContinuousInput.js`, if `Math.hypot(forward, strafe) > 1`, both axes are divided by `mag` so keyboard diagonals never exceed `1.0`.
3. In `MazeSceneEngine.stepMovement(inputState, delta)`:
   - Re-reads `rawForward` and `rawStrafe` clamped to `[-1, 1]`.
   - Computes camera-basis world direction:
     - **Camera Basis Selection**:
       - `FREE_LOOK` (`cameraRig.isFreeLookActive()`): uses **`cameraRig.getCameraForwardVector()`** & **`cameraRig.getCameraRightVector()`** (`cameraYaw = orbitYaw`).
       - `FIRST_PERSON` & `THIRD_PERSON` (`character-follow`): uses **`cameraRig.getForwardVector()`** & **`cameraRig.getRightVector()`** (matches character `_yaw`).
     - `rawX = fwd.x * rawForward + right.x * rawStrafe`
     - `rawZ = fwd.z * rawForward + right.z * rawStrafe`
     - `mag = Math.hypot(rawX, rawZ)`
     - If `mag > 1e-6`: `dirX = rawX / mag`, `dirZ = rawZ / mag`, `moveScale = Math.min(1, mag)` (preserves analog thumbstick partial speed when `mag < 1`!).

### B. Speed Constants & Multipliers (`MazeSceneEngine.js`)

From `DEFAULT_MOVEMENT_CONFIG` (lines 176–182) and `stepMovement` (lines 9701–9800):

| Parameter | Authoritative Value | Notes |
| :--- | :--- | :--- |
| `walkSpeed` | **`5.5 m/s`** | Base walking speed |
| `sprintSpeed` | **`9.0 m/s`** | Base sprinting speed (`~1.636x` walk) |
| `freeLookTurnSpeed` | **`14.0 rad/s`** | Character yaw turn rate toward travel vector in TP `free-look` |
| **Carrying Rubble Multiplier** | **`0.64x`** (`~3.52 m/s` walk) | Forces sprint OFF (`RUBBLE_HANDLING_CONSTANTS.carrySpeedMultiplier`) |
| **Handling Rotten Furniture** | **`0.44x`** (`~2.42 m/s` walk) | Forces sprint OFF (`FURNITURE_INTERACTION_CONFIG.movementSpeedScale`), locks yaw facing shelf |
| **Carrying Loose Falling Pipe** | **`0.62x`** (`~3.41 m/s` walk) | Forces sprint OFF (`PIPES_INTERACTION_CONFIG.movementSpeedScale`) |
| **Handling Anchored Pipe Fixture** | **`0.78x`** (`~4.29 m/s` walk) | Forces sprint OFF (`PIPES_INTERACTION_CONFIG.fixtureMovementSpeedScale`) |
| **Stepping Over Fallen Pipe** | **`0.78x`** | Applied when traversing `falling_pipes_fixtures` aftermath (`FALLING_PIPES_TRAVERSAL_SPEED_SCALE`) |
| **Hazard Slowdown (Steam / Electrical)** | **`0.62x`** (clamped to `[0.5, 1.0]`) | Applied when `HazardAgent` surge/arc effect hits player (`surgeSpeedMultiplier: 0.62`, decays via `_hazardSlowdownTimer`) |
| **Acceleration / Deceleration** | **None (instant velocity)** | `stepDist = effectiveSpeed * moveScale * delta`. Stopping sets `actualSpeed = 0` immediately on release. |

### C. Delta-Time Handling
- `MazeSceneEngine` caps step delta (`maxStepDelta`, clamped in `stepMovement` so `delta <= 0.1s` or adaptive frame cap) and subdivides displacement into substeps via `moveWithSubsteps` (`maxStep = 0.25m` default inside `gridCollision.js`) so fast `9.0 m/s` sprinting never tunnels through walls or thin prop colliders even on frame drops.

---

## 3. Stamina & Exhaustion State Machine (`MazeSceneEngine.js`)

Verified in constructor lines `1143–1149`, `stepMovement` `9701–9727`, and `stepFrame` `11672–11683`:

| Variable | Value | Behavior |
| :--- | :--- | :--- |
| `maxStamina` | `100` | Initialized to `100` |
| `staminaDrainRate` | **`32 / sec`** (`3.125s` full sprint) | Drains ONLY when `requestingSprint && !isExhausted && mag > 0.1 && moved` |
| `staminaRegenRate` | **`42 / sec`** (`~2.38s` full recharge) | Regenerates when not sprinting AND `recoveryDelayTimer <= 0` |
| `recoveryDelay` | **`0.7 s`** | Reset to `0.7s` every tick stamina drains or hits exhaustion |
| **Exhaustion Hysteresis** | Enters at **`stamina <= 0`**, clears at **`stamina >= 35`** | Prevents 1-frame sprint jitter/stutter while stamina is recharging from zero |
| Forced Sprint Suppression | Rubble / Furniture / Pipes active | Clears `requestingSprint = false` even if Shift is held |

---

## 4. Collision Detection & Resolution Pipeline

### Stage 1: Grid Wall & Maze Bounds (`src/game/world/gridCollision.js`)
- `moveWithSubsteps(pos, deltaX, deltaZ, maze, radius = PLAYER_RADIUS, options)`:
  - Subdivides movement into `steps = Math.ceil(totalDist / 0.25)`.
  - At each substep, resolves player circle `(x, z, 0.75m)` against all `CELL_TYPES.WALL` tiles within a 3×3 neighborhood using circle-vs-AABB closest-point projection + normal push-out (`resolveGridCollision`).
  - Allows smooth **wall sliding** when approaching walls diagonally or hugging corners.
  - Enforces **Locked Exit Gate Blocking**: if `isExitLocked` is true (player hasn't collected required Resonance Keycards), the exit tile wall/gate acts as a solid barrier (`canEnterExitTile = false`).
  - Note: Interior 4m corridors comfortably accommodate `diameter = 1.50m`, leaving `2.50m` lateral margin even when centered, though pillars/props reduce local aisle width.

### Stage 2: Solid Environmental Props & Dynamic Hazards (`src/game/world/propCollision.js`)
- Supports three collider primitives attached to `maze.propColliders` / `dynamicColliders`:
  - **Circle** (`{ cx, cz, radius }`)
  - **AABB** (`{ minX, maxX, minZ, maxZ }`)
  - **Oriented Bounding Box (OBB)** (`{ cx, cz, halfW, halfD, yaw }`) — heavily used by rotten furniture shelves, fallen tanks, machinery skids, wall rubble slabs, and hiding enclosures.
- Iterative penetration solver runs **multiple relaxation passes** (`resolvePropCollision` alternating with `resolveGridCollision`) so pushing out of an OBB shelf never shoves the player into a corridor wall (and vice versa).
- **`traversable` Colliders (`stepHeight <= DEFAULT_MAX_STEP_HEIGHT`)**:
  - Prop colliders tagged `traversable: true` with `stepHeight <= 0.38m` (fallen overhead pipes at `0.31m` and low ceiling debris plates) are **skipped by horizontal blocking** and instead elevate the player's vertical floor support target `supportY`.

### Stage 3: Vertical Grounding, Step-Over & Gravity (`MazeSceneEngine.js` lines 209–213, 9423–9522)

| Constant | Value | Behavior |
| :--- | :--- | :--- |
| `DEFAULT_MAX_STEP_HEIGHT` | **`0.38 m`** | Maximum height player can walk over smoothly |
| `PLAYER_STEP_UP_SPEED` | **`6.0 m/s`** | Rate `playerWorldPos.y` climbs up onto traversable obstacle |
| `PLAYER_STEP_DOWN_SPEED` | **`6.0 m/s`** | Controlled descent rate when stepping down small ledges (`<= 0.18m`) |
| `PLAYER_RAMP_SNAP_DROP` | **`0.18 m`** | Threshold below which descending snaps smoothly via step-down rather than freefall |
| `PLAYER_TRAVERSAL_GRAVITY` | **`24.0 m/s²`** | Downward acceleration when drop `> 0.18m` |
| `PLAYER_MAX_FALL_SPEED` | **`12.0 m/s`** | Terminal vertical fall velocity |

- Player does **NOT** have an arbitrary manual Jump button (`Space` is not bound to jump). Vertical motion occurs automatically via step-over traversal, Elevator Spawn descent, Floor Hatch ladder/pit (`-1.24m`), and Elevated Platform haul-up (`+1.88m`).

---

## 5. Character Turning & Rotation Behavior

1. **First Person (`FIRST_PERSON`) & TP `character-follow`**:
   - Camera yaw and player look yaw (`_yaw`) stay locked 1:1 on look delta.
   - In **First-Person Embodied** (`_stepFirstPersonBodyFollow`): lower body tracks `lookYaw` with a **stationary deadzone of `40°` (`0.698 rad`)**, max anatomical lag `68°` (`1.187 rad`), catchup rate `7.5 rad/s` while standing still, and fast `14.0 rad/s` reconciliation as soon as movement starts.
2. **Third Person Free-Look (`THIRD_PERSON` + `free-look`)**:
   - Mouse/touch horizontal look modifies `cameraRig.orbitYaw` without rotating the character when stationary.
   - When moving (`mag > 1e-6`), desired facing is `targetYaw = Math.atan2(-dirX, -dirZ)` and character yaw smoothly interpolates toward `targetYaw` at `freeLookTurnSpeed = 14 rad/s` (meaning holding `S` turns the character to face the camera and run toward it!).
   - **Exception**: While gripping Rotten Furniture (`furnitureController.isHandling()`), character yaw remains locked facing the furniture unit (`targetYaw` override disabled), allowing authentic forward push and backward drag locomotion.
3. **Movement Interrupts (`stepMovement` lines 9582–9631)**:
   - Any non-zero movement axis (`|forward| > 0 || |strafe| > 0`) cancels active single-spot timed interactions (`SteamRepair`, `ElectricalWiring`, `FloorGrate`, `WallCollapse`, `FallingWaterTank`, `FallingSuspendedMachinery`, `FallingVentilationDuct`) and wakes idle interruption hooks.
   - Pressing **Sprint** (`inputState.sprint === true`), even with `forward = 0, strafe = 0`, immediately breaks out of timed clearing hazards (`FloorGrate`, `WallCollapse`, `WaterTank`, `SuspendedMachinery`, `VentilationDuct`).
