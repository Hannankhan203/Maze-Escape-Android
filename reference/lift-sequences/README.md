# THE ABYSS — Starting Lift & Extraction Lift Reference Bundle

This read-only reference archive collects every web source file, shader, audio synthesis helper, stylesheet, asset, and audit document required to understand and port the **Starting Lift**, **Inter-Level Lift Transition**, and **Extraction Lift** sequences to the native Android (Expo SDK 58 / React Native / `expo-gl`) codebase.

Original folder hierarchy is preserved beneath `reference/lift-sequences/`. No original production files were modified, renamed, moved, or deleted.

---

## 1. Included Audit Document

| Collected Path (`reference/lift-sequences/...`) | Original Source Path | Role |
| :--- | :--- | :--- |
| `docs/reports/ANDROID_LIFT_SEQUENCES_SOURCE_AUDIT.md` | `docs/reports/ANDROID_LIFT_SEQUENCES_SOURCE_AUDIT.md` | Complete line-level Starting Lift & Extraction Lift walkthrough, architecture risks, and Expo adaptation checklist. |

---

## 2. Starting Lift & Inter-Level Arrival Source Files

These files implement the launch curtain (`StartTransitionOverlay`), the 3D broken start lift drop/impact/walk-off (`ElevatorExitSequence`), and the inter-level 2D steel door transition + cabin camera handoff (`ElevatorTransitionOverlay` + `levelArrivalSequence`).

| Collected Path (`reference/lift-sequences/...`) | Original Source Path | Key Exports, Classes, Functions & Constants |
| :--- | :--- | :--- |
| `src/game/engine/spawnSequenceStages.js` | `src/game/engine/spawnSequenceStages.js` | `SPAWN_SEQUENCE_STAGES` (`IDLE`, `ELEVATOR_DESCEND`, `ELEVATOR_IMPACT`, `ELEVATOR_SETTLE`, `IDLE_RECOVER`, `TURN_TO_EXIT`, `WALK_OFF`, `SETTLE`, `COMPLETED`), `isSpawnStageActive`, `isSpawnStageBlockingControl`, `isSpawnStageInElevator` |
| `src/game/three/ElevatorExitSequence.js` | `src/game/three/ElevatorExitSequence.js` | `DEFAULT_SPAWN_SEQUENCE_CONFIG` (`startElevationY: 8.4`, `descendDuration: 1.4`, `impactDuration: 0.3`, `settleDuration: 0.66`, `idleRecoverDuration: 0.26`, `turnDuration: 0.34`, `walkDuration: 1.08`, `postWalkSettleDuration: 0.22`, `initialYawOffset: 0.38`, `exitDistance: 1.96`), `resolveElevatorExitTrajectory`, `ElevatorExitSequence`, `applyPoseAdjustments`, `computeBootMinRelY` |
| `src/game/engine/levelArrivalSequence.js` | `src/game/engine/levelArrivalSequence.js` | `ARRIVAL_SEQUENCE_PHASES`, `ARRIVAL_ENTRY_PATHS` (`FRESH_GAME`, `CLOUD_RESTORE`, `REPLAY_LEVEL`, `NEXT_LEVEL`), `DEFAULT_ARRIVAL_CONFIG`, `resolveArrivalConfig`, `resolveInterLevelArrivalPhase`, `resolveSpawnSequenceArrivalPhase`, `computeInterLevelArrivalCameraPose` |
| `src/game/engine/elevatorLevelTransition.js` | `src/game/engine/elevatorLevelTransition.js` | `ELEVATOR_TRANSITION_PHASES` (`IDLE`, `CLOSING_DOORS`, `TRAVELING`, `OPENING_DOORS`), `DEFAULT_ELEVATOR_TRANSITION_CONFIG` (`closeDoorsDurationMs: 520`, `minTravelDurationMs: 680`, `openDoorsDurationMs: 560`, `maxWaitTimeoutMs: 4500`), `computeDoorProgress`, `easeElevatorDoorProgress`, `isDoorScreenSealed`, `canReleaseDoorTravel` |
| `src/components/game/StartTransitionOverlay.jsx` | `src/components/game/StartTransitionOverlay.jsx` | `StartTransitionOverlay` (4-phase CRT/shaft curtain, `minDurationMs: 2600` / `320` reduced motion, `isMazeReady` latch, `10000ms` safety fallback) |
| `src/assets/images/start_screen_background_1795627907701.jpg` | `src/assets/images/start_screen_background_1795627907701.jpg` | Background facility artwork composited into `.lv-start-transition__bg` inside `StartTransitionOverlay.jsx` |
| `src/components/game/ElevatorTransitionOverlay.jsx` | `src/components/game/ElevatorTransitionOverlay.jsx` | `ElevatorTransitionOverlay` (2D bi-parting steel doors + hazard stripe + traveling cabin indicator panel driven by `elevatorLevelTransition`) |
| `src/game/three/StartScreenAmbienceController.js` | `src/game/three/StartScreenAmbienceController.js` | `StartScreenAmbienceController.fadeOut(1.5)` / `stopImmediate()` triggered during start transition launch in `App.jsx` |

---

## 3. Extraction Lift & Post-Extraction Source Files

These files implement the automatic 9-stage extraction sequence (`ElevatorExtractionSequence`) triggered on entering `maze.exit`, plus the deferred level-victory summary (`VictoryModal`).

| Collected Path (`reference/lift-sequences/...`) | Original Source Path | Key Exports, Classes, Functions & Constants |
| :--- | :--- | :--- |
| `src/game/three/ElevatorExtractionSequence.js` | `src/game/three/ElevatorExtractionSequence.js` | `EXTRACTION_SEQUENCE_STAGES` (`IDLE`, `APPROACH_TURN`, `WALK_TO_THRESHOLD`, `CLIMB_THRESHOLD`, `ENTER_CABIN`, `TURN_AND_SETTLE`, `DOORS_CLOSING`, `DEPARTURE_PAUSE`, `DEPARTING`, `COMPLETED`), `DEFAULT_EXTRACTION_SEQUENCE_CONFIG` (`doorsCloseDuration: 0.76`, `departurePauseDuration: 0.48`, `departDuration: 2.35`, `targetElevationY: 12.2`), `resolveElevatorExtractionTrajectory` (column/console obstacle-avoidance waypoints), `ElevatorExtractionSequence` |
| `src/components/game/VictoryModal.jsx` | `src/components/game/VictoryModal.jsx` | `VictoryModal` (displays post-extraction stats & drives `onNextLevel` → `ElevatorTransitionOverlay`, `onReplay` → 3D starting drop, `onReturnToMenu`) |
| `src/components/game/victoryModalState.js` | `src/components/game/victoryModalState.js` | `resolveVictoryModalViewModel` (ensures modal stays closed while `isLevelTransitioning` is active or exit is locked) |

---

## 4. Shared Lift Dependencies (Geometry, Shafts, Engine, Camera, Audio & State)

### 4.1 3D Lift Assets, Shafts, Shaders & Scene Mounting

| Collected Path (`reference/lift-sequences/...`) | Original Source Path | Key Exports, Classes, Functions & Constants |
| :--- | :--- | :--- |
| `src/game/three/buildElevators.js` | `src/game/three/buildElevators.js` | `ELEVATOR_DECK_TOP_Y` (`0.06`), `ELEVATOR_DECK_HALF_SPAN` (`1.44`), `ELEVATOR_RAMP_WIDTH` (`0.40`), `ELEVATOR_OUTER_BOUND` (`1.84`), `ELEVATOR_PALETTE`, `getElevatorTextureSet`, `resolveElevatorLayout`, `getElevatorFloorHeightAtWorld`, `getElevatorColliderDescriptors`, `createBrokenStartElevator`, `setStartElevatorSequenceState`, `triggerStartElevatorLandingDust` (28 pooled dust sprites), `updateStartElevator`, `createExtractionElevator`, `setExtractionElevatorState`, `setExtractionElevatorSequenceState`, `syncExtractionDoorPositions` (4 telescoping leaves + crossbar), `updateExtractionElevator` |
| `src/game/three/buildElevatorShafts.js` | `src/game/three/buildElevatorShafts.js` | `isElevatorShaftsEnabled`, `isElevatorPortalEnabled`, `resolveElevatorShaftCutouts`, `subtractCutoutRectsFromBoxes`, `buildElevatorShafts` (`maze-start-elevator-shaft` & `maze-exit-elevator-shaft`), `syncElevatorShaftsLighting`, `syncElevatorShaftsQuality`, `syncExtractionShaftState` (head sheaves & counterweight drop) |
| `src/game/three/shaftDepthShader.js` | `src/game/three/shaftDepthShader.js` | `ELEVATOR_SHAFT_CONFIG` (`darknessStartY: 3.1`, `darknessFullY: 11.4`), `ELEVATOR_SHAFT_PALETTE` (`abyssDarkColor: 0x030508`), `computeShaftDepthVisibility`, `applyShaftDepthDarknessShader` (`material.onBeforeCompile` GLSL hooks) |
| `src/game/three/buildMazeMeshes.js` | `src/game/three/buildMazeMeshes.js` | Mounts `startElevator`, `exitGate`, and `elevatorShaftsGroup`; re-exports `updateStartElevator`, `updateExtractionElevator`, `triggerStartElevatorLandingDust`, `setStartElevatorSequenceState`, `setExtractionElevatorSequenceState`, `setExtractionElevatorState` |
| `src/game/three/buildMazeCeiling.js` | `src/game/three/buildMazeCeiling.js` | Calls `resolveElevatorShaftCutouts` & `subtractCutoutRectsFromBoxes` so ceiling slabs/beams clear both shafts |
| `src/game/three/buildEnvironment.js` | `src/game/three/buildEnvironment.js` | Cuts terrain/backdrop around `resolveElevatorShaftCutouts` and owns `FogExp2` & scene lights dimmed by `_syncExtractionShaftDarkness` |
| `src/game/three/buildCeilingVents.js` | `src/game/three/buildCeilingVents.js` | Exports `getGalvanizedMetalTextureSet` imported by `buildElevatorShafts.js` (also avoids shaft cutouts) |
| `src/game/three/mazeSurfaceTextures.js` | `src/game/three/mazeSurfaceTextures.js` | Exports `getMazeSurfaceTextureSet` imported by `buildElevatorShafts.js` |
| `src/game/three/geometryOptimization.js` | `src/game/three/geometryOptimization.js` | Exports `mergeIndexedGeometries`, `buildMergedBoxesWithCulling`, and face-culling bitmasks imported by `buildElevatorShafts.js` & `buildMazeCeiling.js` |
| `src/game/three/spatialChunking.js` | `src/game/three/spatialChunking.js` | Spatial chunk helpers imported by `buildMazeCeiling.js`, `buildCeilingVents.js`, `mazeSurfaceTextures.js` |
| `src/game/three/sharedResources.js` | `src/game/three/sharedResources.js` | `markSharedResource`, `registerSharedPoolClearer`, `registerTextureAnisotropySyncer`, `acquireSharedPools`, `releaseSharedPools` |

### 4.2 Scene Engine, Camera, Player Rig & Coordinates

| Collected Path (`reference/lift-sequences/...`) | Original Source Path | Key Exports, Classes, Functions & Constants |
| :--- | :--- | :--- |
| `src/game/three/MazeSceneEngine.js` | `src/game/three/MazeSceneEngine.js` | Core orchestrator: `setMaze()` spawn trigger, `startSpawnSequence`, `cancelSpawnSequence`, `stepMovement()` exit detection & `_pendingExtractionCellChange`, `startExtractionSequence`, `cancelExtractionSequence`, `_syncExtractionShaftDarkness`, `setArrivalTransitionState`, `setLevelTransitionState`, `sequenceProtected` frame gating |
| `src/game/three/CameraRig.js` | `src/game/three/CameraRig.js` | `setArrivalCameraPose`, `clearArrivalCameraPose`, `setLookDirection`, `setShakePitch`, `setShakeRoll`, `_computeFirstPersonEyePosition`, `_computeTargetPose` (enforces `maxShaftRadius = 1.48 - camRadius` when `py > 2.15`) |
| `src/game/three/PlayerAnimator.js` | `src/game/three/PlayerAnimator.js` | `PlayerAnimator` syncing gait cadence & additive IK rig transforms during spawn and extraction sequences |
| `src/game/three/buildPlayer.js` | `src/game/three/buildPlayer.js` | Constructs the 16-pivot rig (`pelvisPivot`, `spinePivot`, `neckPivot`, `headPivot`, `shoulderPivots`, `elbowPivots`, `wristPivots`, `hipPivots`, `kneePivots`, `anklePivots`) targeted by `applyPoseAdjustments` |
| `src/game/world/worldCoords.js` | `src/game/world/worldCoords.js` | `CELL_SIZE` (`4`), `WALL_HEIGHT` (`3`), `PLAYER_RADIUS` (`0.75`), `gridToWorld`, `worldToGrid` |
| `src/game/three/threeConfig.js` | `src/game/three/threeConfig.js` | `CAMERA_MODES`, `DEFAULT_AUDIO_VOLUMES`, `resolveLookInputConfig`, `normalizeGraphicsSettings` |
| `src/game/generation/mazeConfig.js` | `src/game/generation/mazeConfig.js` | `CELL_TYPES` (`PATH: 0`, `WALL: 1`), `DEFAULT_BASE_MAZE_DIMENSION` |
| `src/utils/rng.js` | `src/utils/rng.js` | `createRng`, `hashSeed`, `shuffleWithRng` imported by texture/progression helpers |

### 4.3 Audio, Player Vocals & Subtitles

| Collected Path (`reference/lift-sequences/...`) | Original Source Path | Key Exports, Classes, Functions & Constants |
| :--- | :--- | :--- |
| `src/game/three/HorrorAudioEngine.js` | `src/game/three/HorrorAudioEngine.js` | `onStartElevatorDescent`, `onStartElevatorImpact` (with `4500ms` pending queue & subtitle priority `15`), `onExtractionDoorsClose`, `onExtractionLockPause`, `onExtractionDepart`, `onExitVictory`, `stopElevatorCues` |
| `src/game/three/audioSynthesis.js` | `src/game/three/audioSynthesis.js` | `createUndergroundShaftImpulseResponse` (1.8s shaft reverb), `triggerStartElevatorDescentCue`, `triggerStartElevatorImpactCue` (6 layers), `triggerExtractionDoorCloseCue`, `triggerExtractionLockPauseCue`, `triggerExtractionDepartCue`, `triggerExitVictoryCue` |
| `src/game/three/playerVocalSystem.js` | `src/game/three/playerVocalSystem.js` | `PLAYER_VOCAL_RECIPE_IDS.ELEVATOR_LANDING`, `PLAYER_VOCAL_PRIORITIES.ELEVATOR_LANDING` (`3`), `getElevatorLandingVocalRecipe`, `playElevatorLandingVocal` (`+70ms` post-impact grunt) |
| `src/game/three/sharedAudioContext.js` | `src/game/three/sharedAudioContext.js` | `unlockSharedAudioContextSync`, `getSharedAudioContext`, `resumeSharedAudioContext` |
| `src/components/game/AudioSubtitlesOverlay.jsx` | `src/components/game/AudioSubtitlesOverlay.jsx` | Renders queued elevator audio subtitles (`"Elevator impacted"`, `"Extraction doors closing"`, `"Extraction lock engaged"`, `"Extraction departing"`) |
| `src/components/game/subtitleQueue.js` | `src/components/game/subtitleQueue.js` | `enqueueSubtitleEntry`, `createSubtitleQueueController`, `SUBTITLE_LIFETIME_MS` (`4500ms`) |

### 4.4 Root Orchestration, Game State, Mechanics & Stylesheet

| Collected Path (`reference/lift-sequences/...`) | Original Source Path | Key Exports, Classes, Functions & Constants |
| :--- | :--- | :--- |
| `src/App.jsx` | `src/App.jsx` | Manages `gameLaunchState`, `StartTransitionOverlay`, `levelTransition` rAF loop (`ElevatorTransitionOverlay`), `arrivalState`, `isArrivalLocked`, `12000ms` safety watchdog, `handleExtractionSequenceChange`, `handleExtractionComplete`, `handleNextLevel`, `handleReplayCompletedLevel` |
| `src/components/game/MazeViewport3D.jsx` | `src/components/game/MazeViewport3D.jsx` | Mounts `MazeSceneEngine`, applies `.maze-viewport-3d--transitioning` while `StartTransitionOverlay` is open, forwards arrival/level-transition/extraction callbacks & `onMazeReady` |
| `src/game/engine/gameReducer.js` | `src/game/engine/gameReducer.js` | `createNewGameAction`, `createReplayLevelAction`, `createAdvanceLevelAction`, `COMPLETE_EXIT_EXTRACTION`, `FINALIZE_LEVEL_SCORE` |
| `src/game/mechanics/levelProgression.js` | `src/game/mechanics/levelProgression.js` | `normalizeLevel`, `getNextLevel`, `buildLevelMazeConfig` |
| `src/game/mechanics/runTimer.js` | `src/game/mechanics/runTimer.js` | `formatElapsedTime`, run-timer freeze/resume semantics across transitions & completion |
| `src/game/mechanics/scoring.js` | `src/game/mechanics/scoring.js` | `clampSafeScore`, level score finalization triggered on extraction completion |
| `src/styles/maze.css` | `src/styles/maze.css` | CSS classes/keyframes lines `2160–2520`: `.lv-start-transition*`, `.lv-elevator-transition*`, `.maze-viewport-3d--transitioning`, `@keyframes lvCabinVibe`, `lvFlickerAnim`, `lvBgFadeOut` |

---

## 5. Execution Relationships & Control Flow

1. **Fresh Game / Sandbox Start / Cloud Restore → Starting Lift:**
   - `App.jsx` (`handleStartGame` / `restoreSavedGame`) → unlocks `sharedAudioContext.js` + fades `StartScreenAmbienceController` → sets `gameLaunchState = 'transitioning'` → renders `StartTransitionOverlay.jsx` (`2600ms` min / `10s` max) while `MazeViewport3D.jsx` mounts `MazeSceneEngine.js` paused (`isPaused: true`) → `setMaze()` places start lift cab at `y = 8.4m` (`buildElevators.js`) inside `maze-start-elevator-shaft` (`buildElevatorShafts.js`) and calls `startSpawnSequence()`.
   - When `StartTransitionOverlay` finishes (`onTransitionComplete`), `gameLaunchState` flips to `'playing'`, `MazeSceneEngine` unpauses, `ElevatorExitSequence.js` drives `ELEVATOR_DESCEND` (`1.4s`) → `ELEVATOR_IMPACT` (`0.3s`: `triggerStartElevatorLandingDust()`, `CameraRig` shake, `HorrorAudioEngine.onStartElevatorImpact()` + `playerVocalSystem.playElevatorLandingVocal()`, `AudioSubtitlesOverlay`) → `ELEVATOR_SETTLE` → `IDLE_RECOVER` → `TURN_TO_EXIT` → `WALK_OFF` (`1.96m` off ramp) → `COMPLETED`, unlocking controls (`isArrivalLocked = false`).
2. **Replay Level → Starting Lift:**
   - `App.jsx` (`handleRestartLevel` / `handleReplayCompletedLevel`) dispatches `createReplayLevelAction` (`gameReducer.js`) with `_levelTransitionActive = false` → skips `StartTransitionOverlay` and immediately runs the 3D `ElevatorExitSequence` drop again.
3. **Unlocked Exit Cell → Extraction Lift:**
   - `MazeSceneEngine.stepMovement()` detects entry into `maze.exit` (`!isExitLocked && !hasWon`) → defers `onCellChange` in `_pendingExtractionCellChange` → calls `startExtractionSequence()` → `ElevatorExtractionSequence.js` executes `APPROACH_TURN` → `WALK_TO_THRESHOLD` → `CLIMB_THRESHOLD` → `ENTER_CABIN` → `TURN_AND_SETTLE` → `DOORS_CLOSING` (`0.76s`: 4 telescoping panels + crossbar + `onExtractionDoorsClose`) → `DEPARTURE_PAUSE` (`0.48s`: `onExtractionLockPause`) → `DEPARTING` (`2.35s`: `12.2m` ascent, counterweight drop, `_syncExtractionShaftDarkness` light/fog fade, `shaftDepthShader` GLSL fade, `CameraRig` shaft clamp + shake, `onExtractionDepart`) → `COMPLETED` → flushes `_pendingExtractionCellChange` → `COMPLETE_EXIT_EXTRACTION` → `onExitVictory()` → `VictoryModal.jsx`.
4. **Victory Next Level → Inter-Level Transition:**
   - `VictoryModal.jsx` triggers `App.jsx:handleNextLevel()` → `elevatorLevelTransition.js` drives `ElevatorTransitionOverlay.jsx` (`CLOSING_DOORS` `520ms` → `TRAVELING` `680ms+` while `createAdvanceLevelAction` generates next maze behind closed doors) → `MazeSceneEngine` sees `_levelTransitionActive === true` so it skips the 3D drop and places player inside the resting start lift → `OPENING_DOORS` (`560ms`) + `levelArrivalSequence.computeInterLevelArrivalCameraPose()` via `CameraRig.setArrivalCameraPose()` smoothly pulls the camera from cabin interior into gameplay view.

---

## 6. Dependencies & Assets Not Included (By Design / External)

1. **Unrelated Game Systems Excluded per Collection Scope:**
   - Because `App.jsx`, `MazeSceneEngine.js`, `buildMazeMeshes.js`, `buildEnvironment.js`, `gameReducer.js`, `HorrorAudioEngine.js`, `VictoryModal.jsx`, and `MazeViewport3D.jsx` act as top-level game orchestrators, they import other subsystems that were **intentionally omitted** as unrelated to lift mechanics:
     - **Enemies, Hazards, Hiding Spots & Collectibles:** `EnemyAgent.js`, `EnemyManager.js`, `buildEnemy.js`, `revenantGeometry.js`, `phantomGeometry.js`, `wraithGeometry.js`, `HazardAgent.js`, `HazardManager.js`, `buildHazards.js`, `hazardTypes.js`, `hazardPlacement.js`, `HidingSpotAgent.js`, `HidingSpotManager.js`, `buildHidingSpots.js`, `CollectibleManager.js`, `buildCollectibles.js`, `collectiblesConfig.js`, all `CeilingRubbleController.js` / `FallingPipesController.js` / `*HidingController.js` controllers, `HorrorDirector.js`.
     - **Weapon / Combat / Maze Gen Internals:** `FirstPersonWeaponRig.js`, `buildFlareGun.js`, `flareGunConfig.js`, `flareProjectilePhysics.js`, `mazeGenerator.js`, `pathfinder.js`, `movement.js`, `wayfinder.js`, `powerups.js`.
     - **Non-Lift Environment Builders & Props:** `buildCeilingLights.js`, `buildCeilingElectrical.js`, `buildEnvironmentalProps.js`, `buildStructuralDeterioration.js`, `undergroundBackdrop.js`, `environmentalPropPlacement.js`, `highContrastOutlines.js`. *(Note: `buildElevatorShafts.js`, `buildElevators.js`, and `buildMazeCeiling.js` import `sandbox/sandboxConfig.js` only for optional dev toggles `isSandboxItemEnabled`; in production & Android both lifts default to enabled whenever `sandboxConfig` is omitted.)*
     - **Auth, Cloud Saves, Sandbox UI & Unrelated React UI:** `AuthContext.jsx`, `AuthModal.jsx`, `AccountStatusBar.jsx`, `SaveLoadView.jsx`, `autosaveController.js`, `cloudSaveRestoration.js`, `DeveloperSandboxView.jsx`, `ManualGridEditorModal.jsx`, `SandboxDiagnosticsModal.jsx`, `SettingsView.jsx`, `PauseScreen.jsx`, `StartScreen.jsx`, `Minimap3D.jsx`, `CenterCrosshair.jsx`, `TouchUnsupportedScreen.jsx`, `Button.jsx`, `Modal.jsx`, `StarRating.jsx`, `useContinuousInput.js`, `viewportPointerCapture.js`, `fullscreenController.js`, `PauseMenuAmbienceController.js`.
2. **External Packages (`node_modules`):**
   - `three` (including `three/examples/jsm/utils/BufferGeometryUtils.js`), `react`, `react-dom`, etc. are external npm dependencies defined in the web `package.json` and were not vendored into this reference directory.
3. **Android Native Files & Pre-Baked Audio Assets:**
   - The native Android (Expo SDK 58 / `expo-gl`) codebase is not present in this repository. Native RN overlays, touch-lock bindings, and pre-baked `.wav`/`.m4a` lift sound effects (replacing Web Audio synthesis in `audioSynthesis.js` / `playerVocalSystem.js`) must be authored or verified inside the Android repository itself.
