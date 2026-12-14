# THE ABYSS — Starting Lift & Extraction Lift: Source-to-Native Audit Report

**Audit Date:** 2026-12-14  
**Scope:** Read-only source-of-truth analysis of the **Starting Lift** and **Extraction Lift** sequences in the original web codebase (`Hannankhan203/Maze-Escape`) vs. the target native Android architecture (Expo SDK 58, React Native, JS/JSX, imperative Three.js via `expo-gl`).  
**Workspace Blocker Notice:** Only the original web codebase exists in `/app/applet`. The native Android/Expo project tree is **not present in this workspace**. Consequently, Section 2, Section 3, and all web-side architecture/mappings are 100% verified from inspected source files, while all current Android-side file statuses (Section 4, Android columns in Section 5, Android gap state in Section 6, and Section 10) are explicitly flagged as **BLOCKED / UNVERIFIED** pending inspection of the Android repository.

---

## 1. Executive Summary

### High-Level Findings

1. **The Starting Lift is actually three distinct subsystems across different entry paths:**
   - **2D Launch Curtain (`StartTransitionOverlay.jsx`):** Triggered on Fresh Game, Sandbox start, and Cloud Save restoration (`gameLaunchState === 'transitioning'`). Fades out menu ambience, unlocks Web Audio, enforces a 2600ms minimum curtain (320ms in reduced motion) while the 3D scene mounts and signals readiness, and enforces a 10,000ms safety timeout.
   - **3D Descent & Disembark (`ElevatorExitSequence.js` + `buildElevators.js` + `buildElevatorShafts.js`):** Runs inside `MazeSceneEngine.setMaze()` for Fresh Game, Replay Level, and non-transition loads (unless `skipSpawnSequence` or `_levelTransitionActive`). The broken industrial lift cabin drops `8.4m` down `maze-start-elevator-shaft` over `1.4s`, slams onto the floor at `y = 0` (`ELEVATOR_IMPACT`) with 28 pooled dust particles, camera shake, 6-layer shaft reverb SFX, and a delayed player landing grunt (`+70ms`), recovers posture (`IDLE_RECOVER`), turns out of a `0.38 rad` stagger offset (`TURN_TO_EXIT`), walks `1.96m` off the beveled deck onto corridor floor (`WALK_OFF`), and hands full player control over. Total duration is ~`4.26s` (normal) / ~`0.60s` (reduced motion), guarded by a `12,000ms` arrival watchdog in `App.jsx`.
   - **Inter-Level Transition & Cabin Camera Handoff (`elevatorLevelTransition.js` + `ElevatorTransitionOverlay.jsx` + `levelArrivalSequence.js` + `CameraRig.js`):** Triggered *only* on `Next Level` from `VictoryModal`. It closes 2D steel elevator doors (`520ms`), dispatches `ADVANCE_LEVEL` while sealed (`680ms+` travel until `mazeCommitted && sceneReady`), **skips** the 3D drop (`_levelTransitionActive = true`), and slides open the 2D doors (`560ms`) while `CameraRig.setArrivalCameraPose()` smoothly glides the camera from inside the start lift cabin to normal gameplay framing.

2. **The Extraction Lift is a continuous 9-stage 3D ascent sequence (`ElevatorExtractionSequence.js` + `buildElevators.js` + `buildElevatorShafts.js`):**
   - Triggered automatically in `MazeSceneEngine.stepMovement()` the moment the player enters an unlocked `maze.exit` cell during live stepping. It **defers** the reducer's `COMPLETE_EXIT_EXTRACTION` / `onCellChange` dispatch until the entire 3D ride finishes.
   - Stages progress through: `APPROACH_TURN` → `WALK_TO_THRESHOLD` (obstacle-avoidance path around corner H-columns and control console) → `CLIMB_THRESHOLD` (onto the `0.06m` deck) → `ENTER_CABIN` (`+0.24m` center-rear) → `TURN_AND_SETTLE` (facing outward doors) → `DOORS_CLOSING` (`0.76s`: 4 telescoping bi-parting leaves + electromagnetic crossbar + amber-to-green LED shift) → `DEPARTURE_PAUSE` (`0.48s` lock hold) → `DEPARTING` (`2.35s` smoothstepped `12.2m` ascent up `maze-exit-elevator-shaft` with counterweight drop, rotating sheaves, shrinking cables, `shaftDepthShader` GLSL darkness, progressive scene light/fog dimming above `2.2m`, cabin light fade above `4.4m`, sustained camera shake, and shaft-echo ascent audio) → `COMPLETED` (flushes deferred extraction callback → `COMPLETE_EXIT_EXTRACTION` → `VictoryModal`).

3. **Shared Protection & Coupling Across Both Sequences:**
   - During any active lift sequence, `MazeSceneEngine` computes `sequenceProtected = spawnActive || extractionActive || levelTransitionActive || arrivalActive`. While active, enemy AI updates/attacks, player damage, item magnets, hazards, HorrorDirector auto-events, hiding spots, and weapon firing are suppressed.
   - Both sequences rely heavily on browser/WebGL2 APIs that require native adaptation on Expo SDK 58 / `expo-gl`: specifically Web Audio (`AudioContext`, `ConvolverNode`, `WaveShaperNode`, `BiquadFilterNode`, `BufferSource`) and Three.js `Material.onBeforeCompile` custom GLSL hooks on OpenGL ES (`expo-gl`).

4. **Workspace Blocker:**
   - Because the Android project directory does not exist in `/app/applet`, current Android lift presence, `GLView` lifecycle integration, existing elevator meshes/textures, and native audio infrastructure cannot be observed directly.

---

## 2. Starting Lift — Complete Original Web Implementation Walkthrough

The "Starting Lift" experience spans three coordinated layers depending on how the level started.

### 2.1 Entry Triggers & Path Routing (`src/App.jsx` & `src/game/engine/levelArrivalSequence.js`)

| Launch Entry Path | State Trigger in `App.jsx` | `arrivalEntryPath` | 2D Curtain Used | 3D Starting Lift (`ElevatorExitSequence`) Used? | Inter-Level Cabin Camera Handoff Used? |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Fresh Game / Sandbox Test / Sandbox New Seed** | `handleStartGame()` / `handleStartSandboxTest()` → `gameLaunchState = 'transitioning'` | `FRESH_GAME` | `StartTransitionOverlay` (`minDurationMs`: `2600` normal / `320` reducedMotion) | **Yes** (starts on first frame after `setMaze()` once `MazeViewport3D` mounts) | No |
| **Cloud Save Restoration** | `restoreSavedGame()` → `gameLaunchState = 'transitioning'` | `CLOUD_RESTORE` | `StartTransitionOverlay` | **Yes** (if `skipSpawnSequence` is not passed) | No |
| **Replay Level (Same Seed / Pause Restart / Victory Replay)** | `handleRestartLevel()` / `handleReplayCompletedLevel()` → `createReplayLevelAction` | `REPLAY_LEVEL` | None (stays in `'playing'`) | **Yes** (`setMaze()` sets `_levelTransitionActive = false` and starts spawn sequence) | No |
| **Next Level (`VictoryModal` → Next Level)** | `handleNextLevel()` → `levelTransition.active = true` | `NEXT_LEVEL` | `ElevatorTransitionOverlay` (`520ms` close → `680ms+` travel → `560ms` open) | **No** (`_levelTransitionActive === true` suppresses `startSpawnSequence()`) | **Yes** (`computeInterLevelArrivalCameraPose()` via `CameraRig.setArrivalCameraPose()`) |

### 2.2 Layer A: Launch Transition Curtain (`src/components/game/StartTransitionOverlay.jsx` & `src/styles/maze.css`)

1. **Activation (`src/App.jsx:1278-1305`, `1765-1830`):**
   - `handleStartGame` unlocks `sharedAudioContextSync()`, fades out `StartScreenAmbienceController` via `fadeOut(1.5)`, dispatches `createNewGameAction()`, resets `victorySummary`, `pendingVictoryActionRunId`, `isSpawnIntroActive`, `isExtractionActive`, sets `arrivalEntryPathRef.current = ARRIVAL_ENTRY_PATHS.FRESH_GAME`, and sets `gameLaunchState = 'transitioning'`.
   - `StartTransitionOverlay` mounts at `z-index: 1000` over the `MazeViewport3D` (whose container receives `.maze-viewport-3d--transitioning { opacity: 0; pointer-events: none; visibility: hidden; }`).
2. **4-Phase Internal State Machine (`StartTransitionOverlay.jsx`):**
   - Phase `'initial'`: Immediate mount, displays `LEVEL {level}` + `"INITIALIZING DESCENT..."` with CSS CRT scanlines (`.lv-start-transition__crt-overlay`), flicker, and faded start-screen image background (`.lv-start-transition__bg` fading over `2.2s`).
   - Phase `'descending'` (`+100ms` timer): Shows `"DESCENDING INTO SECTOR"` / `"Calibration complete. Entering containment zone."` with subtle CSS cabin shake (`.lv-start-transition__content { animation: lvCabinVibe 0.3s infinite ease-in-out }`).
   - Phase `'arriving'`: Triggered once `minDurationMs` (`2600ms` default, `320ms` reduced motion) elapses AND `isMazeReady === true`. Text updates to `"BREACH DETECTED"` / `"Airlock open. Proceed with caution."`
   - Phase `'complete'`: Fires `350ms` (or `50ms` reduced motion) after `'arriving'` and invokes `onTransitionComplete()`, switching `gameLaunchState` to `'playing'`.
   - **Safety Timeout:** A `10,000ms` timer guarantees `onTransitionComplete()` fires even if `isMazeReady` stalls.
   - Note: While `gameLaunchState === 'transitioning'`, `MazeViewport3D` sets `isPaused={true}` (`App.jsx:2691`), so the 3D `ElevatorExitSequence` sits at frame `0` (elevated at `y = 8.4m`) until `gameLaunchState` becomes `'playing'`, at which point `MazeSceneEngine.setPaused(false)` unpauses the tick loop and the 3D drop begins immediately as the curtain clears.

### 2.3 Layer B: 3D Starting Lift Geometry & Shaft (`src/game/three/buildElevators.js` & `src/game/three/buildElevatorShafts.js`)

1. **Placement & Orientation (`resolveElevatorLayout(maze, maze.start)`):**
   - Priority for facing open corridor (`CELL_TYPES.PATH`): East (`+X`, `yaw = -Math.PI/2`), South (`+Z`, `yaw = Math.PI`), North (`-Z`, `yaw = 0`), West (`-X`, `yaw = Math.PI/2`).
   - Local coordinate convention: `-Z` = `front` (primary corridor exit), `+Z` = `rear`, `-X` = `left`, `+X` = `right`.
   - Open sides receive beveled threshold ramps (`addRampApron`, `ELEVATOR_RAMP_WIDTH = 0.40m`) tapering cleanly from `ELEVATOR_DECK_TOP_Y = 0.06m` to floor `0.0m` across `ELEVATOR_DECK_HALF_SPAN (1.44m)` to `ELEVATOR_OUTER_BOUND (1.84m)`.
2. **Broken Start Elevator Construction (`createBrokenStartElevator`, `buildElevators.js:871-1470`):**
   - **Static Frame (`frameGroup`):** 4 weathered rusted H-beam corner columns (`±1.66, ±1.66`, height `~3.82m`), wall-backed bulkhead plates on closed sides, threshold collar plates, rusted crossbeams, dead warning lamps (`deadLampGlass`), hanging torn flex conduit, and 28 pooled impact dust puff `THREE.Sprite` particles (`getSharedDustTexture()` 32×32 alpha gradient).
   - **Movable Cabin (`cabinGroup`):** Rusted steel subfloor + diamond-plate floor deck (`y = 0.06m`), beveled steel perimeter frame, top crosshead beam (`y = 3.04m`) with twin forged clevis/thimble rope hitches, safety handrails on non-open sides, snapped/dangling side cable ends, and 2 main hoist `tensionCables` spanning up to `headAnchorY = 14.90m`.
   - **Shaft (`buildStartElevatorShaft`, `buildElevatorShafts.js:3437-4150`):** Named `maze-start-elevator-shaft`. Extends vertically above ceiling height (`~3.4m` to `15.4m+`), containing vertical T-section guide rails, warped cross-bracing, overspeed governor + flyweight housing, twin grooved head sheaves at shaft crown (`x = ±0.34, z = -0.18`), shaft-wall weathered textures, and `shaftDepthShader.js` vertical darkness fade (`darknessStartY: 3.1m`, `darknessFullY: 11.4m`, fade color `#030508`).
3. **Dynamic Runtime Sync (`updateStartElevator` / `setStartElevatorSequenceState`, `buildElevators.js:1472-1600`):**
   - Vertical offset is driven by `sequenceState.elevatorY` + subtle cable vibration/impact shudder (`0.025 * bounceNorm` decay).
   - `updateTensionCableSpan` dynamically scales Y-length of hoist cables from cabin crosshead hitch (`3.04m + cabY`) up to `14.90m` (when `alwaysConnect: true`, cables stay attached to sheaves even at rest `y = 0`).
   - Overhead twin sheaves (`cabinSheaves` + shaft `headSheaves`) spin proportionally to travel distance (`angle = cabY / sheaveRadius`).
   - `triggerStartElevatorLandingDust()` emits a ring of 28 sprites radially from `(±1.38, ±1.38)` with outward velocity, upward buoyancy, gravity settling, and smooth alpha fade over ~`1.15s`.

### 2.4 Layer C: 3D Descent & Exit Sequence (`src/game/three/ElevatorExitSequence.js` & `src/game/engine/spawnSequenceStages.js`)

1. **Sequence Trigger (`MazeSceneEngine.setMaze()`, lines `10530-10575`):**
   - Runs automatically when `maze?.start` exists, `!this._levelTransitionActive`, and `!this.config?.skipSpawnSequence`.
   - Places player at `gridToWorld(maze.start.row, maze.start.col, maze)`, resets yaw toward `resolveElevatorLayout` open direction, and calls `startSpawnSequence({ resetCamera: false, forceNotify: true })`.
2. **Stage Timings & Exact State Machine (`spawnSequenceStages.js` & `ElevatorExitSequence.js`):**

| Stage | Normal Duration | Reduced Motion | Lift `elevatorY` / Motion | Player Rig / Pose & Movement | Camera & Shake Behavior | Audio / FX Triggers |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `ELEVATOR_DESCEND` | `1.40s` | `0.18s` | Drops from `8.40m` → `0.0m` using `(t^1.42)` accelerating freefall curve; velocity peaks at end. | Standing inside cabin (`y = cabY + 0.06`), staggered initial yaw (`exitYaw + 0.38 rad`), subtle knee/torso brace. | Locked (`isArrivalLocked = true`). Follows player inside shaft; `CameraRig` clamps TP distance within `maxShaftRadius = 1.48 - camRadius`. | Fires `audioEngine.onStartElevatorDescent(descendDuration)` once at start (`_startDescentCueFired`). |
| `ELEVATOR_IMPACT` | `0.30s` | `0.06s` | `elevatorY = 0` + spring bounce compression (`shockwave` peaks). | Deep knee absorption (`knees -0.34`, `torsoDrop -0.09`, arms flare out, head snap down). | `shakeIntensity = 0.095` decaying exponentially (`shakePitch` / `shakeRoll` applied to `CameraRig`). | Fires `onStartElevatorImpact()`, triggers `playerVocalSystem.playElevatorLandingVocal()` (`+70ms`), emits `"Elevator impacted"` subtitle (priority 15), triggers `triggerStartElevatorLandingDust()` 28 sprites. |
| `ELEVATOR_SETTLE` | `0.66s` | `0.08s` | Residual shudder (`y = 0`). | Continuous 3-phase IK recovery: impact jolt → asymmetrical weight shift / balance loss → corrective foot step back onto center deck. | Decaying residual shake (`0.025`). | Mechanical cables settle. |
| `IDLE_RECOVER` | `0.26s` | `0.04s` | At rest (`0.0m`). | Smoothly interpolates hips, torso, knees, and arms to neutral standing posture at `y = 0.06m`. | Smooth transition toward gameplay eye height. | — |
| `TURN_TO_EXIT` | `0.34s` | `0.06s` | At rest. | Smoothstepped rotation from `exitYaw + 0.38 rad` → `exitYaw` (`yawDelta` cleared), with slight pivot footwork. | Camera yaw turns synchronously to face open corridor (`exitYaw`). | — |
| `WALK_OFF` | `1.08s` | `0.14s` | At rest. | Walks along `exitDirection` from `(0,0)` to distance `ELEVATOR_OUTER_BOUND + 0.12 = 1.96m` using quintic S-curve; `y` smoothly descends from `0.06m` across `1.44..1.84m` beveled ramp to `0.0m`; procedural walk cycle (`stridePhase`, hip sway, arm swing). | Smoothly trails player out of cabin onto corridor floor. | Footstep motion sample active. |
| `SETTLE` | `0.22s` | `0.04s` | At rest. | Brings gait to clean full-stop stance on corridor floor (`y = 0.0m`). | Settles into normal FP/TP offsets. | — |
| `COMPLETED` | — | — | `state.active = false` | Full WASD/touch/look/weapon/pause control unlocked (`isArrivalLocked = false`). | `CameraRig.update()` returns to standard player control; FP embodied body-follow enabled. | Safety timeout in `App.jsx` cleared. |

3. **Coordinate & Visibility Details:**
   - `computeBootMinRelY` + `applyPoseAdjustments` adjust lower-body leg bends and raise/lower `playerGroup.position.y` cleanly so boots never sink below the `0.06m` steel deck or ramp surface.
   - `MazeSceneEngine._syncFirstPersonHeadVisibility()` ensures FP head meshes remain hidden when camera is inside skull clearance so impact head-bob never clips near plane.
   - `HorrorAudioEngine` pending cue fallback: If Web Audio `ctx` was still suspended at `ELEVATOR_IMPACT`, `onStartElevatorImpact` flags `_pendingElevatorImpact = true` and `_pendingPlayerElevatorVocal = true` (valid for `4500ms`), flushing the impact cue + landing grunt immediately upon first user unlock.

### 2.5 Layer D: Inter-Level Transition & Arrival Handoff (`Next Level` Path)

Files: `src/game/engine/elevatorLevelTransition.js`, `src/components/game/ElevatorTransitionOverlay.jsx`, `src/game/engine/levelArrivalSequence.js`, `src/App.jsx:505-565, 960-1240`.

1. **Trigger:** Clicking **Next Level** inside `VictoryModal` invokes `handleNextLevel()` (`App.jsx:1123`).
2. **Phase Sequence (`DEFAULT_ELEVATOR_TRANSITION_CONFIG`):**
   - `CLOSING_DOORS` (`520ms` / `160ms` reduced): `ElevatorTransitionOverlay` (`z-index: 950`) slides two steel doors (`left: 0`, `right: 0`, width `50.5%`) inward (`translate3d`). Door easing uses cubic ease-in-out (`easeElevatorDoorProgress`).
   - `TRAVELING` (`680ms` min / `200ms` reduced, `4500ms` safety watchdog): Once sealed, `App.jsx` sets `pendingTransitionDispatchRef.current = true` and dispatches `createAdvanceLevelAction()` in a deferred `rAF` so the heavy procedural maze generation runs completely hidden behind sealed steel doors. Panel displays `"TRANSITIONING"`, `"ASCENDING TO LEVEL N"`, `"LEVEL M -> LEVEL N"`, subtle CSS cabin vibration, and animated progress bar. It waits until both `minTravelMs` completes AND `mazeCommitted && sceneReady` are true (via `handleLevelSceneReady`).
   - While `levelTransition.active` is true, `MazeSceneEngine.setLevelTransitionState({ active: true, phase })` keeps `_levelTransitionActive = true`, so when `setMaze()` loads the new level, it **skips** `startSpawnSequence()`, leaves the lift resting at `y = 0`, and places the player inside the starting lift cabin (`gridToWorld(maze.start)`).
   - `OPENING_DOORS` (`560ms` / `160ms` reduced): Doors part outward while `levelArrivalSequence.computeInterLevelArrivalCameraPose()` computes a smooth framing curve (`backOffset: 0.42 → 0`, `eyeOffsetY: -0.04 → 0`, `pitchOffset: -0.025 → 0`, `followDistanceCap: 0.92 → default`, `shoulderWeight: 0.25 → 1`) fed to `CameraRig.setArrivalCameraPose()`. Look/movement stay locked (`isArrivalLocked`) until doors finish opening and camera handoff completes (`ARRIVAL_SEQUENCE_PHASES.IDLE`), triggering `autosaveController.saveNow()` checkpoint for the new level.

---

## 3. Extraction Lift — Complete Original Web Implementation Walkthrough

Unlike the starting lift (broken/rusted, open drop, 2D inter-level curtain on transition), the **Extraction Lift** (`createExtractionElevator`) is an active, clean industrial cage with telescoping automated doors, indicator beacons, counterweight rigging, and a powered vertical shaft climb.

### 3.1 Trigger & Activation Conditions (`src/game/three/MazeSceneEngine.js:9996-10060`)

In `MazeSceneEngine.stepMovement()`, every frame resolves `currentCell = worldToGrid(x, z, maze)`. The Extraction Lift triggers **automatically without a button prompt** when ALL of the following are true:
1. `cellChanged === true` AND `currentCell` matches `maze.exit` (`row === exit.row && col === exit.col`).
2. `this._steppingInFrame === true` (prevents spurious triggers during teleport/init).
3. `!this.isExitLocked` (all required keycards for the level have been collected — note: if locked, `MazeSceneEngine` instead emits `locked_exit` sound/notice and blocks extraction).
4. `!this.hasWon && !this.isGameOver`.
5. `!this.config?.skipExtractionSequence` AND `!this._hasCompletedExtractionThisRun`.

**Crucial Deferred Commit Behavior (`MazeSceneEngine.js:10029-10054`):**
- Normally `stepMovement()` calls `onCellChange(currentCell)` immediately, which would dispatch `COMPLETE_EXIT_EXTRACTION` / `MOVE_PLAYER` and end the level right away.
- When the Extraction Sequence starts (`startExtractionSequence({ forceNotify: true })`), `MazeSceneEngine` stores `{ row, col }` in `this._pendingExtractionCellChange` and **withholds** calling `onCellChange` until `ElevatorExtractionSequence` reaches `COMPLETED`.
- If `skipExtractionSequence: true` (e.g., headless tests), `startExtractionSequence` fails/skips and `onCellChange` fires immediately as fallback.

### 3.2 Extraction Lift Geometry & Shaft (`buildElevators.js:1601-2764` & `buildElevatorShafts.js:4165-5080`)

1. **Color Palette & Dynamic State Machine (`setExtractionElevatorState` / `setExtractionElevatorSequenceState`):**
   - `locked`: Red/orange beacons (`0xef4444` / `0xf97316`), status light dimmed (`0.9`).
   - `unlocked`: Emerald green beacons (`0x10b981` / `0x6ee7b7`), illuminated deck strip & cabin lamp (`1.45`).
   - `extracting` (`sequenceState.active`): Amber caution (`0xf59e0b` / `0xfde68a`) while walking in & closing doors; switches to **confirmed bright green** (`0x10b981` / `0xa7f3d0`) once `doorCloseProgress >= 0.85` / `doorsLocked === true` (`confirmedGlow`).
2. **4-Leaf Telescoping Bi-Parting Doors & Locking Crossbar (`syncExtractionDoorPositions`):**
   - Positioned along the open threshold(s) (`front` `-Z` primarily; multi-open cells supported via `localSides`).
   - Each portal has 4 sliding door panels: Left Outer, Left Inner, Right Inner, Right Outer, plus an overhead mechanical locking crossbar (`crossbar`).
   - `doorCloseProgress` `0.0 → 1.0`:
     - `0.0`: Doors fully retracted into left/right jamb pockets (`gap = halfSpan`).
     - `0.0 → 0.72`: Inner leaves travel double distance (`2 * step`) and outer leaves travel `1 * step` to meet flush at center (`x = ±innerHalfWidth`); crossbar stays open (`-0.28m` / rotated).
     - `0.72 → 1.0`: Doors remain flush sealed (`progress = 1`), and `crossbarDrop` drives the heavy steel locking bar down (`barDropT`) to latch across the seam.
3. **Counterweight, Tension Cables & Shaft (`maze-exit-elevator-shaft`):**
   - Counterweight block travels inversely inside rear guide tracks: `counterweightDrop = cabY * 0.7` (up to `~8.54m` downward travel relative to shaft top).
   - Overhead grooved sheaves rotate at `cabY / sheaveRadius`.
   - Cabin `tensionCables` scale vertically between `cabY + 3.04m` and shaft head anchor (`headAnchorY ≈ 15.8m`).
   - Inside cabin: overhead industrial caged worklight (`cabinInteriorLight`) illuminates the character/doors until ascending past `y > 4.4m`.

### 3.3 9-Stage Execution Walkthrough (`src/game/three/ElevatorExtractionSequence.js`)

When `startExtractionSequence()` runs, it captures:
- Player's current world position & yaw,
- Extraction cell center `(cellCenter.x, cellCenter.z)` and `doorOutwardYaw = layout.yaw`,
- Entrance vector toward the open corridor face (`dirX = -Math.sin(doorOutwardYaw), dirZ = -Math.cos(doorOutwardYaw)`),
- An **obstacle-avoidance waypoint (`approachWaypoint`)** if the player enters diagonally near a corner H-beam (`±1.66, ±1.66`) or the front-left control pedestal (`-1.44, -1.48`). If the player's entry vector passes within clearance margin of columns/console, it inserts an approach throat waypoint outside `ELEVATOR_OUTER_BOUND` aligned with the doorway center before walking onto the ramp.

| # | Stage (`EXTRACTION_SEQUENCE_STAGES`) | Normal Timing | Reduced Motion | Spatial Path & Lift Mechanics | Player Pose / Rig IK & Camera | Audio, Lighting & Effects |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| 1 | `APPROACH_TURN` | Dynamic: `0.12s..0.34s` (scaled by `yawDelta`) | `0.04s` | Player stationary at trigger point; rotates smoothly to face `approachTarget` (either `approachWaypoint` or cabin threshold). | Slight torso lean into turn; camera yaw rotates smoothly along (`CameraRig.setLookDirection` locked from user input). | Movement & pause disabled (`isExtractionActive = true`). |
| 2 | `WALK_TO_THRESHOLD` | Dynamic: `distance / walkSpeed` (~`0.4s..1.1s`) | `0.06s` | Moves via smoothstep/quintic curve to threshold apron (`local z ≈ -1.78m`), detouring cleanly through `approachWaypoint` if lateral offset > threshold. | Procedural walk gait (`stridePhase`), arm swing, boot height clamped to corridor floor/ramp. | Enemy AI, hazards, pickups, HorrorDirector frozen (`sequenceProtected = true`). |
| 3 | `CLIMB_THRESHOLD` | `0.32s` | `0.05s` | Traverses `0.40m` beveled ramp (`y: 0.0m → 0.06m`) into cabin doorway (`local z ≈ -1.25m`). | Additive step-up IK: lifted knee bend, ankle flexion, forward torso incline (`~0.11 rad`) to match climbing the deck lip. | — |
| 4 | `ENTER_CABIN` | Dynamic (~`0.42s..0.60s`) | `0.06s` | Walks across diamond-plate cabin deck at `y = 0.06m` to cabin boarding center `(0, 0.06, +0.24)`. | Decelerates smoothly into cabin; turns slightly if angled. | Cabin indicator lights switch to amber (`extracting`). |
| 5 | `TURN_AND_SETTLE` | `0.44s` (turn) + `0.22s` (settle) | `0.05s` | Rotates cleanly to `doorOutwardYaw` (facing out toward the closed maze behind the doorway); settles to balanced stance. | Feet planted shoulder-width, arms relaxed; camera settles cleanly facing the portal doors (in FP or TP behind player inside cabin). | — |
| 6 | `DOORS_CLOSING` | `0.76s` | `0.14s` | `t = 0..0.72`: 4 telescoping doors slide shut.<br>`t = 0.72..1.0`: Locking crossbar slams down (`doorsLocked = true`). | Player stands bracing inside cabin; subtle torso alertness; camera stays locked inside cabin (`followDistanceCap` / shaft sweep prevents clipping behind walls). | Triggers `audioEngine.onExtractionDoorsClose()` once (`_extractionDoorsCloseCueFired`) + subtitle `"Extraction doors closing"`. At lock (`progress >= 0.85`), beacons turn confirmed green. |
| 7 | `DEPARTURE_PAUSE` | `0.48s` | `0.08s` | Doors sealed (`doorCloseProgress = 1`), cab stationary (`y = 0`). | Pre-ascent tension brace: knees slightly flexed (`-0.06`), shoulders braced; camera steady inside sealed cage. | Triggers `audioEngine.onExtractionLockPause()` once (`_extractionLockPauseCueFired`) + subtitle `"Extraction lock engaged"`. |
| 8 | `DEPARTING` | `2.35s` | `0.32s` | Smoothstep/ease-in climb (`t^1.65`) from `elevatorY = 0` → `targetElevationY = 12.2m` up `maze-exit-elevator-shaft`. Counterweight drops `8.54m`, cables shorten, sheaves spin. | Player rides cabin (`y = cabY + 0.06`) in braced ascent posture. Camera rises inside cabin; `CameraRig` enforces `maxShaftRadius = 1.48 - camRadius` so TP orbit never clips outside shaft masonry; sustained `shakeIntensity = 0.042` (`shakePitch`/`shakeRoll`). | • Triggers `audioEngine.onExtractionDepart(2.35)` once + subtitle `"Extraction departing"`.<br>• Above `y > 2.2m`: `_syncExtractionShaftDarkness(cabY)` dims ambient/hemi/dir/fill lights down to `0.14x`, multiplies ceiling light scale down to `0.0`, and thickens `FogExp2` up to `2.45x`.<br>• Above `y > 4.4m`: `cabinInteriorLight` intensity smoothly fades to `0` into abyss darkness.<br>• `shaftDepthShader.js` shades shaft walls/cables/cab darker into `#030508` with altitude. |
| 9 | `COMPLETED` | — | — | Ascent stops at `12.2m`; `_hasCompletedExtractionThisRun = true`; `active = false`. | Player remains frozen at `y = 12.26m` behind victory modal until user selects Next Level / Replay / Menu. | 1. Invokes `_onExtractionComplete()` and flushes `_pendingExtractionCellChange` → `onCellChange` → dispatches `COMPLETE_EXIT_EXTRACTION`.<br>2. `audioEngine.onExitVictory()` silences ambient beds, lights, rain, thunder, music & plays exit victory chime.<br>3. `VictoryModal` opens with score breakdown (`FINALIZE_LEVEL_SCORE`). |

### 3.4 Post-Completion Transitions (`VictoryModal.jsx` & `App.jsx`)

- **Next Level:** Triggers `ElevatorTransitionOverlay` (`CLOSING_DOORS` → `TRAVELING` → `ADVANCE_LEVEL` → `OPENING_DOORS`), which runs in 2D steel doors, regenerates the maze for `level + 1`, resets `_syncExtractionShaftDarkness(0, { forceRestore: true })`, skips `ElevatorExitSequence`, and lands the player inside Level `N+1`'s starting cabin via `CameraRig.setArrivalCameraPose()`.
- **Replay Level / Play Again:** Dispatches `createReplayLevelAction`, resets `_hasCompletedExtractionThisRun = false`, restores scene lighting/fog, and re-runs `ElevatorExitSequence` (3D drop from `8.4m`) on the same seed.
- **Main Menu:** `resetGameplaySessionToStart()` cancels all spawn/extraction/arrival sequences, clears safety timeouts, and returns to `StartScreen`.

---

## 4. Android Implementation Findings (Per Sequence)

> **CRITICAL AUDIT FINDING — WORKSPACE BLOCKER:**  
> The native Android (Expo SDK 58 / React Native / `expo-gl`) codebase is **not present in `/app/applet`**. Directory enumeration (`ls -la`, `list_dir`) and recursive searches (`grep -rnE "expo-gl|react-native|Expo" .`) returned **zero matches**.  
> As required by read-only audit accuracy rules, **no Android production file paths, module exports, or implementation statuses are fabricated below**. Every Android item is marked **BLOCKED / UNVERIFIED** with the exact inspection checklist needed once the Android repository is mounted.

### 4.1 Starting Lift — Android Status: **BLOCKED / UNVERIFIED**

| Capability Area | Verification Status | Exact Inspection Questions for Android Repo |
| :--- | :--- | :--- |
| **Launch Transition Curtain (`StartTransitionOverlay` equivalent)** | UNVERIFIED | Does Android have a React Native `Animated` / Reanimated modal or View overlay matching `StartTransitionOverlay` (~2.6s min + maze-ready latch + safety timeout), or does Play immediately mount `GLView`? |
| **Broken Start Elevator 3D Mesh & Shaft (`createBrokenStartElevator`, `maze-start-elevator-shaft`)** | UNVERIFIED | Does the native Three.js scene builder construct the broken lift frame, movable `cabinGroup`, 4 H-columns, beveled ramps (`ELEVATOR_OUTER_BOUND`), hoist cables, sheaves, dust sprites, and vertical shaft? |
| **3D Descent Sequence (`ElevatorExitSequence`)** | UNVERIFIED | Does the Android scene loop run the 8-stage `8.4m` freefall descent, impact bounce/dust, posture recovery, yaw turn, and `1.96m` walk-off, or does the player simply spawn stationary at `(start.row, start.col)` at `y = 0`? |
| **Camera Rig Framing & Shake (`CameraRig`)** | UNVERIFIED | Does the Android camera controller support `setArrivalCameraPose()`, `setShakePitch`/`setShakeRoll`, and shaft horizontal clamping (`maxShaftRadius`) during descent and landing? |
| **Touch / Look / Pause Lock (`isArrivalLocked`)** | UNVERIFIED | Are virtual joystick, touch-look drag, weapon/flashlight buttons, and pause button suppressed cleanly while descent/walk-off runs? |
| **Inter-Level Transition (`ElevatorTransitionOverlay` + `levelArrivalSequence`)** | UNVERIFIED | On Next Level, does Android show 2D native RN bi-parting steel doors (`520ms / 680ms+ / 560ms`) and skip the 3D drop in favor of the cabin camera glide, or does it hard-cut or re-run the drop? |
| **Audio Cues (`onStartElevatorDescent`, `onStartElevatorImpact`, `playElevatorLandingVocal`)** | UNVERIFIED | Are descent hum, 6-layer shaft reverb impact, and delayed `+70ms` landing grunt synthesized/loaded as native audio (`expo-av` / `expo-audio` PCM/WAV) or silent? |

### 4.2 Extraction Lift — Android Status: **BLOCKED / UNVERIFIED**

| Capability Area | Verification Status | Exact Inspection Questions for Android Repo |
| :--- | :--- | :--- |
| **Entry Trigger & Deferred Extraction Commit** | UNVERIFIED | When stepping onto an unlocked exit tile in Android, does it open `VictoryModal` / win screen immediately on cell entry, or does it defer completion until an extraction sequence finishes? |
| **Extraction Lift 3D Mesh & Telescoping Doors (`createExtractionElevator`)** | UNVERIFIED | Does Android build the extraction cabin, 4-leaf telescoping bi-parting doors, locking crossbar, locked/unlocked/extracting/confirmed LEDs, counterweight, sheaves, and vertical shaft (`maze-exit-elevator-shaft`)? |
| **9-Stage Extraction Sequence (`ElevatorExtractionSequence`)** | UNVERIFIED | Are `APPROACH_TURN` → obstacle-avoiding `WALK_TO_THRESHOLD` → `CLIMB_THRESHOLD` → `ENTER_CABIN` → `TURN_AND_SETTLE` → `DOORS_CLOSING` → `DEPARTURE_PAUSE` → `12.2m` `DEPARTING` implemented? |
| **Ascent Lighting, Fog & GLSL Shader (`shaftDepthShader.js`, `_syncExtractionShaftDarkness`)** | UNVERIFIED | Does `expo-gl` compile `onBeforeCompile` shader patches cleanly (OpenGL ES 2.0/3.0 GLSL compatibility), and does the scene dim lights (`0.14x`) and thicken fog (`2.45x`) above `2.2m`? |
| **Threat Suppression (`sequenceProtected`)** | UNVERIFIED | Are enemy chases/attacks, hazard triggers, and damage prevented while walking into and riding the extraction lift? |
| **Extraction Audio Cues (`onExtractionDoorsClose`, `onExtractionLockPause`, `onExtractionDepart`, `onExitVictory`)** | UNVERIFIED | Are door slide + lock latch + upward traction rumble + chime implemented cleanly in Android native audio, with background/pause lifecycle handling? |

---

## 5. Web-to-Android File Mapping Table

Because the Android codebase is absent from `/app/applet`, the **Android Path & Status** column documents verification status (`UNVERIFIED`) alongside the required target module scope under Expo SDK 58 (JS/JSX only).

| Original Web File (Exact Path) | Sequence Scope | Web Responsibility & Key Exports / Symbols | Android Path & Status | Native Adaptation Notes |
| :--- | :--- | :--- | :--- | :--- |
| `src/game/engine/spawnSequenceStages.js` | Starting Lift (3D) | `SPAWN_SEQUENCE_STAGES`, `isSpawnStageActive`, `isSpawnStageBlockingControl`, `isSpawnStageInElevator` | **UNVERIFIED** (Android tree absent) | Pure JS module — **zero DOM/browser deps**; portable verbatim into Android `src/game/engine/`. |
| `src/game/engine/levelArrivalSequence.js` | Starting Lift & Next Level | `ARRIVAL_SEQUENCE_PHASES`, `ARRIVAL_ENTRY_PATHS`, `DEFAULT_ARRIVAL_CONFIG`, `resolveInterLevelArrivalPhase`, `resolveSpawnSequenceArrivalPhase`, `computeInterLevelArrivalCameraPose` | **UNVERIFIED** (Android tree absent) | Pure JS math & state resolution — **portable verbatim** (uses `performance.now()` / `Date.now()`). |
| `src/game/engine/elevatorLevelTransition.js` | Inter-Level Transition | `ELEVATOR_TRANSITION_PHASES`, `DEFAULT_ELEVATOR_TRANSITION_CONFIG`, `computeDoorProgress`, `easeElevatorDoorProgress`, `isDoorScreenSealed` | **UNVERIFIED** (Android tree absent) | Pure JS — **portable verbatim**. Drives RN `Animated.Value` / Reanimated door translation. |
| `src/game/three/ElevatorExitSequence.js` | Starting Lift (3D) | `DEFAULT_SPAWN_SEQUENCE_CONFIG`, `resolveElevatorExitTrajectory`, `ElevatorExitSequence`, `applyPoseAdjustments`, `computeBootMinRelY` | **UNVERIFIED** (Android tree absent) | Pure JS + `THREE.MathUtils` / trig — **portable nearly verbatim**; couples to Android player rig & `CameraRig`. |
| `src/game/three/ElevatorExtractionSequence.js` | Extraction Lift | `EXTRACTION_SEQUENCE_STAGES`, `DEFAULT_EXTRACTION_SEQUENCE_CONFIG`, `resolveElevatorExtractionTrajectory`, `ElevatorExtractionSequence` | **UNVERIFIED** (Android tree absent) | Pure JS + obstacle-avoidance pathing + IK — **portable nearly verbatim**. |
| `src/game/three/buildElevators.js` | Both (3D Assets) | `ELEVATOR_DECK_TOP_Y`, `ELEVATOR_OUTER_BOUND`, `ELEVATOR_PALETTE`, `getElevatorTextureSet`, `resolveElevatorLayout`, `getElevatorFloorHeightAtWorld`, `getElevatorColliderDescriptors`, `createBrokenStartElevator`, `updateStartElevator`, `triggerStartElevatorLandingDust`, `createExtractionElevator`, `setExtractionElevatorState`, `setExtractionElevatorSequenceState`, `updateExtractionElevator` | **UNVERIFIED** (Android tree absent) | Uses `THREE.DataTexture` (`Uint8Array` RGBA). Verify `expo-gl` support for `SRGBColorSpace` / `RepeatWrapping` / `generateMipmaps: true` (`LinearMipmapLinearFilter` on NPOT/POT sizes `64/128/256`). |
| `src/game/three/buildElevatorShafts.js` | Both (3D Shafts) | `isElevatorShaftsEnabled`, `isElevatorPortalEnabled`, `resolveElevatorShaftCutouts`, `buildElevatorShafts`, `syncElevatorShaftsLighting`, `syncElevatorShaftsQuality`, `syncExtractionShaftState` | **UNVERIFIED** (Android tree absent) | Builds `maze-start-elevator-shaft` & `maze-exit-elevator-shaft`. Geometry count & point light count must be audited for mobile GPU budgets. |
| `src/game/three/shaftDepthShader.js` | Both (Shaders) | `ELEVATOR_SHAFT_CONFIG`, `ELEVATOR_SHAFT_PALETTE`, `computeShaftDepthVisibility`, `applyShaftDepthDarknessShader` | **UNVERIFIED** (Android tree absent) | **High risk:** Uses `material.onBeforeCompile` injecting custom vertex/fragment GLSL (`vShaftWorldY`). Must verify GLSL ES 1.00 / 3.00 precision & `customProgramCacheKey` in `expo-gl`. |
| `src/game/three/buildMazeMeshes.js` | Both (Scene Assembly) | Calls `createBrokenStartElevator`, `createExtractionElevator`, `buildElevatorShafts`; re-exports elevator update/state helpers (lines 74–114, 646–690, 849–856). | **UNVERIFIED** (Android tree absent) | Ensure Android scene builder mounts `startElevator`, `exitGate`, and `elevatorShaftsGroup` and wires cutouts into ceiling/conduit builders. |
| `src/game/three/MazeSceneEngine.js` | Both (Engine Orchestrator) | `startSpawnSequence`, `cancelSpawnSequence`, `startExtractionSequence`, `cancelExtractionSequence`, `setArrivalTransitionState`, `setLevelTransitionState`, `_syncExtractionShaftDarkness`, `stepMovement`, `setMaze` | **UNVERIFIED** (Android tree absent) | Adapt desktop `requestAnimationFrame` / PointerLock hooks to Android `GLView` render loop, touch input lock, and RN `AppState` pause handling. |
| `src/game/three/CameraRig.js` | Both + Arrival | `setArrivalCameraPose`, `clearArrivalCameraPose`, `setLookDirection`, `setShakePitch`, `setShakeRoll`, `_computeFirstPersonEyePosition`, `_computeTargetPose` | **UNVERIFIED** (Android tree absent) | Verify Android `CameraRig` preserves `maxShaftRadius` (`1.48 - camRadius`) clamp and arrival backOffset/eyeOffsetY/followDistanceCap logic. |
| `src/game/three/PlayerAnimator.js` | Both (Rig Sync) | `syncPlayerTransform`, procedural gait + additive IK handoff (`spawnSequence` / `extractionSequence` overrides). | **UNVERIFIED** (Android tree absent) | Verify 16-pivot hierarchy compatibility if Android uses shared player rig or simplified FP hands. |
| `src/game/three/HorrorAudioEngine.js` | Both (Audio Orchestration) | `onStartElevatorDescent`, `onStartElevatorImpact`, `onExtractionDoorsClose`, `onExtractionLockPause`, `onExtractionDepart`, `onExitVictory`, `stopElevatorCues`, `_expireStalePendingElevatorCues` | **UNVERIFIED** (Android tree absent) | **Major adaptation:** Web Audio `AudioContext` does not exist natively in RN. Needs `expo-av` / `expo-audio` / WebAudio-less pre-baked WAV/OGG assets or native PCM buffer synthesis. |
| `src/game/three/audioSynthesis.js` | Both (Procedural SFX) | `createUndergroundShaftImpulseResponse`, `triggerStartElevatorDescentCue`, `triggerStartElevatorImpactCue`, `triggerExtractionDoorCloseCue`, `triggerExtractionLockPauseCue`, `triggerExtractionDepartCue` | **UNVERIFIED** (Android tree absent) | **Major adaptation:** Uses `ConvolverNode`, `WaveShaperNode`, `BiquadFilterNode`, oscillators. Offline render to `.wav`/`.m4a` assets (or native DSP) required for Android. |
| `src/game/three/playerVocalSystem.js` | Starting Lift (Vocal) | `PLAYER_VOCAL_RECIPE_IDS.ELEVATOR_LANDING`, `getElevatorLandingVocalRecipe`, `playElevatorLandingVocal` | **UNVERIFIED** (Android tree absent) | Needs pre-rendered grunt audio asset or native audio cue scheduled `+70ms` after impact. |
| `src/game/engine/gameReducer.js` | Both (Game State) | `createNewGameAction`, `createReplayLevelAction`, `createAdvanceLevelAction`, `COMPLETE_EXIT_EXTRACTION`, `FINALIZE_LEVEL_SCORE` | **UNVERIFIED** (Android tree absent) | Pure JS Redux-style reducer — **portable verbatim**. |
| `src/components/game/StartTransitionOverlay.jsx` | Launch Curtain | 4-phase transition screen + `minDurationMs` + `isMazeReady` latch + `10000ms` safety timeout | **UNVERIFIED** (Android tree absent) | Rewrite HTML/CSS scanlines/animations using React Native `View`, `Text`, `Animated`/`Reanimated`, and `StyleSheet`. |
| `src/components/game/ElevatorTransitionOverlay.jsx` | Inter-Level Overlay | 2D bi-parting steel doors (`CLOSING_DOORS`, `TRAVELING`, `OPENING_DOORS`), progress fill, accessibility status | **UNVERIFIED** (Android tree absent) | Rewrite CSS `translate3d` doors & hazard stripes using RN `Animated.View` + `useNativeDriver: true` (`translateX`). |
| `src/components/game/MazeViewport3D.jsx` | Viewport Bridge | Mounts `MazeSceneEngine`, forwards `arrivalState`, `levelTransition`, `onSpawnSequenceChange`, `onExtractionSequenceChange`, `onExtractionComplete`, `onMazeReady` | **UNVERIFIED** (Android tree absent) | Bridges to `expo-gl` `GLView` (`onContextCreate`) instead of DOM `<div ref>` + `WebGLRenderer(canvas)`. |
| `src/components/game/VictoryModal.jsx` | Extraction End | Displays run stats, triggers `onNextLevel` / `onReplay` / `onReturnToMenu`, locks duplicate actions (`pendingVictoryActionRunId`) | **UNVERIFIED** (Android tree absent) | Native RN Modal / overlay consuming same reducer victory metrics. |
| `src/App.jsx` | Root Orchestrator | Manages `gameLaunchState`, `levelTransition` rAF loop, `arrivalState`, `12000ms` safety watchdog, autosave checkpoint, `StartScreenAmbienceController` fadeout | **UNVERIFIED** (Android tree absent) | Adapt DOM `pointerlock`, keyboard `Escape`, and `window.location` sandbox hooks to RN `BackHandler`, `AppState`, and touch controls. |
| `src/styles/maze.css` | UI Keyframes / Styles | Lines `2160–2520`: `.lv-start-transition*`, `.lv-elevator-transition*`, `@keyframes lvCabinVibe`, `lvFlickerAnim`, `lvBgFadeOut` | **UNVERIFIED** (Android tree absent) | Replace CSS rules/keyframes with RN `StyleSheet` & `Animated` loops (`Easing`). |

---

## 6. Missing Functionality & Behavioral Differences

### 6.1 Confirmed Platform / Architectural Differences (Web Source vs. Target Expo SDK 58 Constraint)

Because the Android project tree is absent from `/app/applet`, **missing features in the current Android build cannot be audited directly**; however, inspecting the web source reveals the exact browser/WebGL2 dependencies that **cannot** run directly on Android and must be adapted:

1. **Procedural Web Audio DSP (`audioSynthesis.js` / `HorrorAudioEngine.js` / `playerVocalSystem.js`):**
   - **Web:** Generates all elevator descent rumbles, 6-layer impact blasts with 1.8s `ConvolverNode` shaft impulse reverb, door slide/clamp hydraulics, lock pause hum, extraction traction ascent, and formant-filtered landing exertion grunts at runtime via Web Audio nodes.
   - **Android Constraint:** React Native (without WebView) provides no Web Audio `AudioContext`. Android requires either pre-baked `.wav`/`.ogg` audio files rendered from these exact DSP recipes and played via `expo-av` / `expo-audio`, or a lightweight native PCM asset loader.
2. **Custom GLSL `onBeforeCompile` Shader Injection (`shaftDepthShader.js`):**
   - **Web:** Injects `#include <common>`, `#include <worldpos_vertex>`, and `#include <dithering_fragment>` into `MeshStandardMaterial` / `MeshBasicMaterial` / `MeshLambertMaterial` on WebGL2/WebGL1 desktop contexts.
   - **Android Constraint (`expo-gl`):** `expo-gl` exposes an OpenGL ES 2.0/3.0 context with stricter GLSL shader validation, uniform precision requirements, and Three.js version sensitivity. Shader compilation failures in `onBeforeCompile` can silently drop shaft or elevator cab meshes on Android GPUs if not tested cleanly against the exact pinned `three` version in the Android project.
3. **2D Transition Overlays (`StartTransitionOverlay.jsx`, `ElevatorTransitionOverlay.jsx`, `maze.css`):**
   - **Web:** Relies on fixed DOM `inset: 0`, CSS `repeating-linear-gradient`, `box-shadow`, `backdrop-filter`, and `@keyframes`.
   - **Android Constraint:** Must use React Native `View` / `Modal` / `Animated.View` with `useNativeDriver: true` (`transform: [{ translateX }]` for bi-parting doors, `opacity` fades), plus hardware Back button blocking (`BackHandler`) during `isArrivalLocked` and `levelTransition.active`.
4. **Input Locking & Focus Management (`App.jsx`, `MazeSceneEngine.js`):**
   - **Web:** Exits Pointer Lock on arrival/extraction, blocks WASD/Space/Tab/Escape, hides center crosshair.
   - **Android Constraint:** Must suppress virtual thumbsticks, touch-look swipe deltas, action/flashlight/flare/hide/pause buttons, and Android hardware back navigation while preserving `isArrivalLocked` and `isExtractionActive` guards.
5. **High-Density Geometry & Dynamic Lights (`buildElevatorShafts.js` & `buildElevators.js`):**
   - **Web:** Each shaft builds dozens of individual structural meshes (H-columns, guide rails, cross-braces, governors, sheaves, cables, decals) plus up to `28` dust sprite draws and `256x256` diamond-plate color/bump/roughness `DataTexture`s (`anisotropy = 4`).
   - **Android Constraint:** Mobile tile-based GPUs (`Adreno` / `Mali`) are sensitive to draw-call spikes and `anisotropy`. Android will likely need `qualityPreset: 'performance'` (`64x64`) or `'balanced'` (`128x128`) textures, merged static shaft geometries where possible, and explicit caps on real-time shadow casters inside the shaft.

### 6.2 Unaudited Current-Android Gaps

- **Current parity status is UNVERIFIED:** Whether the Android app already has static lift props, simplified spawn/exit logic, partial 2D overlays, or neither sequence cannot be determined until the Android workspace is inspected.

---

## 7. Required Reference Files & Context to Retain or Bring into Android Project

All original web files listed below should be retained **read-only** in reference documentation / planning context when implementing on Android (do not copy raw React DOM/Web Audio files into production Android source):

1. **Pure-JS Sequence & State Logic (Direct Reference / Portable Candidates):**
   - `src/game/engine/spawnSequenceStages.js`
   - `src/game/engine/levelArrivalSequence.js`
   - `src/game/engine/elevatorLevelTransition.js`
   - `src/game/three/ElevatorExitSequence.js`
   - `src/game/three/ElevatorExtractionSequence.js`
   - `src/game/engine/gameReducer.js` (specifically `createNewGameAction`, `createReplayLevelAction`, `createAdvanceLevelAction`, `COMPLETE_EXIT_EXTRACTION`, `FINALIZE_LEVEL_SCORE`)
2. **3D Lift Geometry, Shafts, Collision, Height & Shaders:**
   - `src/game/three/buildElevators.js` (exact dimensions `ELEVATOR_DECK_TOP_Y = 0.06`, `ELEVATOR_DECK_HALF_SPAN = 1.44`, `ELEVATOR_RAMP_WIDTH = 0.40`, `ELEVATOR_OUTER_BOUND = 1.84`, `resolveElevatorLayout`, `getElevatorFloorHeightAtWorld`, `getElevatorColliderDescriptors`, cabin/door/crossbar/counterweight/sheave animations, dust sprite pool)
   - `src/game/three/buildElevatorShafts.js` (`resolveElevatorShaftCutouts`, `buildStartElevatorShaft`, `buildExitElevatorShaft`, `syncExtractionShaftState`, head sheave/governor alignment at `headAnchorY = 14.90m` / `15.8m`)
   - `src/game/three/shaftDepthShader.js` (`ELEVATOR_SHAFT_CONFIG` bounds `3.1m..11.4m` and fade color `#030508`)
3. **Engine, Camera & Gameplay Protection Contracts:**
   - `src/game/three/MazeSceneEngine.js` (specifically `setMaze` lines `10530-10575`, `stepMovement` lines `9996-10060`, `sequenceProtected` frame gating lines `11850-12060`, `_syncExtractionShaftDarkness` lines `4697-4755`, and `setArrivalTransitionState` lines `4747-4840`)
   - `src/game/three/CameraRig.js` (`setArrivalCameraPose`, `clearArrivalCameraPose`, shaft radius clamp `1.48 - camRadius`, shake Euler composition)
4. **Audio Timing & Sound Design Reference (for baking/mapping native audio assets):**
   - `src/game/three/HorrorAudioEngine.js` (lines `3670-3812`, `4026-4086`)
   - `src/game/three/audioSynthesis.js` (lines `7365-8295`: frequency envelopes, durations, reverb decay `1.8s`, delay timings)
   - `src/game/three/playerVocalSystem.js` (lines `84-100`, `783-795`, `1639-1653`: `+70ms` landing grunt timing & priority `3`)
5. **UI Overlay Visual & Timing Reference:**
   - `src/components/game/StartTransitionOverlay.jsx`
   - `src/components/game/ElevatorTransitionOverlay.jsx`
   - `src/components/game/VictoryModal.jsx`
   - `src/App.jsx` (lines `505-565`, `960-1395`, `1765-1840`)
   - `src/styles/maze.css` (lines `2160-2520`)

---

## 8. Dependencies, Integration Points & Architectural Risks

### 8.1 Integration Points to Preserve Across Subsystems

- **Maze Geometry & Ceiling Cutouts (`buildMazeMeshes.js` → `buildElevatorShafts.js`):** Ceiling tiles, girders, overhead ducts, ceiling lights, and conduits *must* respect `resolveElevatorShaftCutouts(maze)` so corridor ceiling slabs do not slice through descending/ascending lift cabins or block the shaft opening.
- **Player Height & Ramp Walkability (`movement.js` / `MazeSceneEngine.js`):** `getElevatorFloorHeightAtWorld(x, z, maze)` provides seamless `0.00m ↔ 0.06m` ramp interpolation so neither the player nor camera jolts when crossing the portal lip during `WALK_OFF` or `CLIMB_THRESHOLD`.
- **Wall & Column Collision (`getElevatorColliderDescriptors`):** Corner H-columns (`±1.66, ±1.66`), closed-side bulkhead liners (`±1.76`), and the extraction control cabinet (`-1.44, -1.48`) leave `≥ 2.7m` center doorway clearance; `ElevatorExtractionSequence` obstacle-avoidance relies on those exact coordinates.
- **Run Timer & Pause System (`useRunTimer` / `App.jsx`):** Timer and enemy AI must remain paused/frozen while `StartTransitionOverlay` or `ElevatorTransitionOverlay` is active, and extraction completion (`hasWon = true`) stops timer progression cleanly.
- **Safety Watchdogs:** Web enforces 3 layers of deadlock protection (`10,000ms` StartTransitionOverlay, `4,500ms` ElevatorTransitionOverlay travel watchdog, `12,000ms` `isArrivalLocked` watchdog in `App.jsx`). Native Android needs equivalent `setTimeout` watchdogs tied to `AppState` cleanup.

### 8.2 Key Architectural Risks on Expo SDK 58 / `expo-gl`

1. **`shaftDepthShader` (`onBeforeCompile`) Compatibility Risk:**  
   `expo-gl` translates GLSL ES differently across Android GPU drivers (Adreno, Mali, PowerVR) and Three.js `r15x–r17x`. Unhandled `#include` anchors or missing `uniform` precision qualifiers can trigger runtime shader link errors, making elevator shafts invisible or crashing frame rendering. **Mitigation:** Validate against the Android repo's exact `three` version and provide a fallback to standard fog + `_syncExtractionShaftDarkness` light scaling if custom GLSL patching fails.
2. **Procedural `DataTexture` Mipmaps & ColorSpace on `expo-gl`:**  
   `buildElevators.js` generates `RGBAFormat` `Uint8Array` textures with `generateMipmaps = true`, `LinearMipmapLinearFilter`, `RepeatWrapping`, `SRGBColorSpace`, and `anisotropy = 4`. Some Android GLES implementations have quirks with `SRGBColorSpace` on procedural `DataTexture`s or non-unit anisotropy. **Mitigation:** Verify `renderer.capabilities.getMaxAnisotropy()` and `DataTexture` mipmap upload on target Android `expo-gl` build.
3. **Web Audio Synthesis Unavailability:**  
   Attempting to port `audioSynthesis.js` directly will fail cleanly or throw because `AudioContext` / `ConvolverNode` do not exist in Hermes/JSC. **Mitigation:** Pre-bake the 5 lift cues (`start_elevator_descent`, `start_elevator_impact`, `extraction_doors_close`, `extraction_lock_pause`, `extraction_depart`) plus `elevator_landing` player vocal into bundled `.wav`/`.m4a` assets played through the existing Android sound manager, respecting mute/volume settings and `AppState` backgrounding.
4. **Touch Look / Gesture Leakage During Sequences:**  
   On desktop, Pointer Lock exits cleanly; on Android, multi-touch `PanResponder` / Gesture Handler drags already in flight when stepping into `maze.exit` can keep mutating `cameraRig` yaw/pitch if not canceled/ignored at the gesture boundary as soon as `isExtractionActive` or `isArrivalLocked` flips `true`.
5. **High Draw-Call Overhead on `GLView`:**  
   Start + Exit shafts each construct many separate small `THREE.Mesh` ribs/bolts/pipes. Merging static shaft sub-geometries or instancing guide-rail brackets during `buildElevatorShafts` avoids FPS drops when the extraction doors close and the cab climbs.

---

## 9. Recommended Implementation Breakdown (Dependency-Ordered)

Once the Android codebase is accessible, execute implementation cleanly in this dependency order:

1. **Step 1 — Inspect & Baseline Existing Android Project (`Blocking Pre-Step`)**
   - Audit existing Android `GLView` engine, `CameraRig`, player presentation/rig, input controller, `gameReducer`, sound manager, and transition UI.
   - Verify exact pinned `three`, `expo`, and `expo-gl` package versions and any existing elevator/shaft placeholders.
2. **Step 2 — Port Pure-JS Sequence State Machines & Reducer Contracts**
   - Bring in / align `spawnSequenceStages.js`, `levelArrivalSequence.js`, `elevatorLevelTransition.js`, and verify `gameReducer` actions (`NEW_GAME`, `REPLAY_LEVEL`, `ADVANCE_LEVEL`, `COMPLETE_EXIT_EXTRACTION`, `FINALIZE_LEVEL_SCORE`).
3. **Step 3 — Port 3D Elevator & Shaft Geometry + Colliders + Floor Height (`buildElevators.js`, `buildElevatorShafts.js`, `shaftDepthShader.js`)**
   - Implement `resolveElevatorLayout`, `getElevatorFloorHeightAtWorld`, `getElevatorColliderDescriptors`, `createBrokenStartElevator`, `createExtractionElevator`, and `buildElevatorShafts` (respecting shaft ceiling cutouts and `expo-gl` texture/shader limits).
4. **Step 4 — Implement Starting Lift Descent & Exit (`ElevatorExitSequence` + `CameraRig` + `StartTransitionOverlay`)**
   - Wire RN `StartTransitionOverlay` curtain for Fresh Game / Cloud Restore (`2600ms` / `10s` safety watchdog).
   - Wire `ElevatorExitSequence` inside Android's `setMaze()` / frame step (`8.4m` drop, impact bounce, 28-sprite dust burst, camera shake, posture recovery, `1.96m` walk-off, `12s` safety watchdog, touch/pause locks, `sequenceProtected` threat suppression).
5. **Step 5 — Implement Extraction Lift Sequence (`ElevatorExtractionSequence` + Doors + Shaft Darkening)**
   - Wire automatic `maze.exit` cell-entry trigger with deferred `onCellChange` commit.
   - Implement 9-stage trajectory, 4-leaf telescoping door + crossbar animations, LED state palette transitions, `12.2m` ascent + counterweight/cable/sheave sync, progressive `_syncExtractionShaftDarkness` light/fog scaling, and `VictoryModal` completion handoff.
6. **Step 6 — Implement Inter-Level Next-Level Transition (`ElevatorTransitionOverlay` + `CameraRig.setArrivalCameraPose`)**
   - Wire RN animated bi-parting steel doors (`520ms` close → `680ms+` travel while regenerating maze → `560ms` open), suppress 3D drop on `NEXT_LEVEL`, and apply `computeInterLevelArrivalCameraPose()` cabin handoff.
7. **Step 7 — Native Lift Audio Cues, AppState Lifecycle & Edge-Case Hardening**
   - Export/bundle pre-baked `.wav`/`.m4a` SFX matching web timings (`descent`, `impact`, `+70ms` landing vocal, `doors_close`, `lock_pause`, `depart`, `victory`), wire mute/volume/subtitle callbacks, and verify clean cancellation on pause, backgrounding (`AppState`), level restart, and quit-to-menu.

---

## 10. Uncertainties & Items Requiring Further Inspection

All items below **require direct inspection of the native Android repository** before writing production implementation code:

1. **Repository & File Tree Structure:** Exact location and naming of Android JS/JSX modules (scene engine, camera controller, player rig/arms, audio manager, UI overlays, maze builder).
2. **Existing Lift Code:** Whether any partial elevator meshes, static exit portals, or loading screens already exist on Android that must be extended rather than duplicated.
3. **Player Rig Architecture on Android:** Does Android use the same 16-pivot third-person/FP-embodied character skeleton (allowing full `applyPoseAdjustments` knee/hip/arm IK), or an arms-only / camera-only FP rig (requiring `ElevatorExitSequence` and `ElevatorExtractionSequence` to drive camera offset/bob directly)?
4. **`three` & `expo-gl` Version Compatibility:** Exact `three` version in Android `package.json`, `WebGLRenderer` / `GLView` context parameters (GLES2 vs GLES3), and runtime verification of `shaftDepthShader.js` (`onBeforeCompile`) and `DataTexture` (`SRGBColorSpace` + mipmaps).
5. **Android Audio Subsystem:** Whether the project uses `expo-av`, `expo-audio`, or another sound engine, and how audio ducking, subtitle triggers, and focus/background interruptions are managed.
6. **Navigation, HUD & Modal Layering:** How `VictoryModal`, pause menu, touch controls overlay, and `BackHandler` coordinate with gameplay input locks (`isArrivalLocked`, `isExtractionActive`, `levelTransition.active`).
