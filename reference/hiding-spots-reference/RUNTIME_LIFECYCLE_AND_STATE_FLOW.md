# Runtime Lifecycle & End-to-End 12-Stage Trace

Trace of a hiding spot across its complete lifetime inside a single maze run, from seed roll to Three.js GPU resource disposal.

---

## Stage 1 — Deterministic Level Selection & Quota Roll
- `getLevelConfig(level, baseSeed)` calls `selectHidingSpotTypesForLevel` (`levelProgression.js`) using `hiding-selection:level:${level}:seed:${seed}`.
- Uniformly shuffles all 8 `HIDING_SPOT_TYPES` and selects **4 active archetypes** for the level.
- Calls `allocateHidingSpotQuantitiesForLevel` (`hiding-allocation:level:${level}:seed:${seed}:type:${type}`), assigning `2–6` instances per type (`minInstancesPerType = 2`, capped by `24` or `18%` of walkable cells), then runs `coordinateHazardAndHidingCapacity`.

## Stage 2 — Wall-Backed Placement & Coexistence Pruning
- `generateMaze` (`mazeGenerator.js`) runs `placeHidingSpotsWithReport(maze)` using `(seed ^ 0x3b8e4c17) >>> 0`.
- Evaluates walkable cells bordering wall cells, validating pilaster/corner clearance (`0.08m / 0.46m / 0.04m`), `>= 1.92m` corridor passage opposite the spot, `>= 2` cell Start/Exit distance, and `entryAnchor` reachability.
- Downstream placement (`placementCoexistence.js`) guarantees hazards, flare ammo, enemies, and environmental props avoid `maze.hidingSpots` footprints and `entryAnchor` cells.

## Stage 3 — Floor Cutouts & Structural Mesh Build
- `buildMazeMeshes.js`, `buildEnvironment.js`, and `buildStructuralDeterioration.js` query `resolveFloorHatchCutouts(maze)` (`hidingSpotPlacement.js`).
- Any `floor_hatch` entry produces a `1.12m × 1.12m` `{ minX, maxX, minZ, maxZ }` rect subtracted via `subtractCutoutRectsFromBoxes` (`buildElevatorShafts.js`) from floor slabs, outer plinth, and floor decals.

## Stage 4 — Scene Instantiation & Dynamic Collider Registration
- `MazeSceneEngine.loadMaze(maze)` invokes `hidingSpotManager.setMaze(maze)`:
  - Constructs a `HidingSpotAgent` per spot spec, calling `buildHidingSpotMesh()` (`buildHidingSpots.js`) with pooled structural geometries/materials and per-instance animated door/curtain/indicator meshes.
  - Registers `HidingSpotAgent` root meshes onto `this.scene`, syncs graphics quality (`syncQuality`) and optional accessibility outlines (`syncHidingSpotHighContrast`).
  - `_syncHidingSpotColliders()` pushes each `getColliderSpecs()` OBB into `_propCollisionIndex` (`propCollision.js`), using `enabled: true, enemyOnly: false` for blocking units (`metal_cupboard`, `elevated_platform`, `pipe_crawlspace`, `machinery_hiding`, `storage_shelves`) and zero OBBs (`blocksWhenEmpty: false`) for flush/open units (`wall_alcove`, `heavy_industrial_curtains`, `floor_hatch`).

## Stage 5 — Per-Frame Proximity Scanning & Crosshair Prompting
- When player moves with Empty Hands (`!isFlareGunSelected`), `MazeSceneEngine._notifyStealthChange` polls `hidingSpotManager.findNearestInteractable(playerWorldPos)`.
- `HidingSpotAgent.canPlayerInteract` returns `true` only when `reenterCooldownSec <= 0`, `dist <= triggerRadius` (`2.25m–2.45m`), and `hasLineOfSightInMaze` to `entryAnchor` succeeds.
- `MazeViewport3D.jsx` renders the `"Left-Click: <interactPrompt>"` badge.

## Stage 6 — Interaction Trigger, Exclusion & Threat Denial
- Left-Click triggers `viewportPointerCapture.js` -> `engine.interact()`.
- Rejects cleanly if a hiding controller is already active or if `isHidingBlockingHazardInteraction()` indicates a carried/active hazard.
- `_tryHandleHidingDenial(targetSpot)` checks `_getSpottedDenialInfo`: active enemy `canSee`, recent chase `lastSeenTimer`, close investigating enemy, or `targetSpot.compromisedCooldownSec > 0` while threats are near. On denial: emits `onHidingDenied` toast (2.6s) + `'denied'` audio cue and aborts entry.

## Stage 7 — Entry Choreography & Mid-Entry Threat Cancellation
- `MazeSceneEngine.interact()` matches `spot.type` to one of the 8 dedicated `*HidingController` instances (`controller.tryStartEnter(spot)`):
  - Holsters Flare Gun (`forceHolsterWeapon`) and blocks weapon drawing (`isWeaponGameplayBlocked`).
  - Locks `WASD`/Sprint movement (`stepMovement` skipped).
  - Suppresses spot collider (`setCollidersSuppressed(true)` -> `enemyOnly: true` on solid ground spots; `enabled: false` on `elevated_platform`) so player walks/climbs/crawls cleanly through doors/frames.
  - Drives `_playerWorldPos`, `cameraYaw`, `_playerVertical`, `HidingSpotAgent` door/latch/curtain/cutaway overrides, and `_motionSample` skeletal channels (`PlayerAnimator.js`).
  - Every frame prior to lock-in, `_enforceMidEntryRevenantThreatCancellation()` and Phantom/Revenant melee hits abort entry cleanly if intercepted.

## Stage 8 — Concealed State, Camera Framing & Exposure Tick
- Controller locks `agent.enter({ spottedEntering })` and configures `CameraRig.setHidingState(agent.getCameraPose())`:
  - Locks player at `interiorAnchor` (`y = 1.88m` for Platform, `y = -1.24m` for Floor Hatch).
  - Applies 1P `fpEyeHeight`/`eyeHeight` + `fpForwardOffset` + yaw/pitch clamps (`_clampHidingAngles`), or 3P `tpInteriorFrontView` / cutaway opacity (`0.12–0.28`).
  - `HidingSpotManager.update()` increments `timeHiddenSec`, evaluates `flashlightActive` (`+flashlightExposureRate/s`, immediate `warning = true`), calms non-flashlight exposure at `-0.25/s` down to post-warning ramp, updates indicator LED strips (`0x2dd4bf` -> `0xf59e0b` -> `0xef4444`), and emits `onStealthChange` to `MazeViewport3D` vignette/meter/timer.

## Stage 9 — Enemy Perception & Acoustic Attenuation
- `MazeSceneEngine.update()` feeds `getEnemyPerceptionContext(flashlightActive)` into `enemyManager.update()`:
  - Intact uncompromised cover hides the player from standard enemy cones and accelerates `loseSightTimer` chase decay (`×1.85`).
  - Footsteps/sounds attenuate via `noiseDamping` (`0.52–0.88`).
  - `EnemyAgent._checkPerception` trips `spotCompromised` on `spottedEntering`, `exposure >= 1.0`, active flashlight within `flashlightDetectRange` (`6.5m–9.8m`), `closeDiscoveryRadius` (`1.85m–2.15m` for open/semi-open spots), or elevated sightline (`verticalElevation >= 1.45m` when vertical gap `< 1.15m`).

## Stage 10 — Voluntary Exit vs. Forced Timeout Ejection
- **Voluntary Exit (`Right-Click`)**: `handleSecondaryAction()` -> `controller.tryStartExit()`. Plays exit animation, exits agent (`cooldownSec: 0.35–0.4s`), sets `compromisedCooldownSec = 2.5s` if compromised, restores `enemyOnly: false` after player clears `entryAnchor`, and notifies enemies via `_notifyEnemiesOnHidingExit`.
- **Forced Timeout (`timeHiddenSec >= maxDurationSec`)**: `HidingSpotManager.update()` calls `exitActiveSpot({ forced: true, cooldownSec: 1.1 })` (`compromisedCooldownSec = 3.5s`) and forces `controller.startExit({ forced: true })`, slamming doors/vents/hatches open with loud `ejectSoundRange` (`5.5m–8.8m`) that alerts nearby enemies to investigate `exitCell`.

## Stage 11 — Game Over, Retry, Save Exclusion & Level Transition
- On player death (`applyDamage` -> `isGameOver`), level retry, or elevator extraction:
  - `MazeSceneEngine` calls `reset()` on all 8 controllers, `hidingSpotManager.resetStates()`, `cameraRig.clearHidingState()`, and restores visible player mesh + floor grounding.
- On cloud save: `NON_RESTORABLE_RUNTIME_FIELDS` excludes `hidingSpotOccupancy`; save reload regenerates spots deterministically from seed and places the player clear in corridor space.

## Stage 12 — Level Unload & Disposal
- `MazeSceneEngine.clearHidingSpots()` / `MazeSceneEngine.dispose()`:
  - Calls `.dispose()` on all 8 dedicated `*HidingController` instances.
  - Calls `hidingSpotManager.dispose()` -> `detachFromCollisionIndex()` (unregisters all dynamic OBBs from `_propCollisionIndex`) and `spot.dispose()` -> `disposeHidingSpotMesh()` (removes scene children and disposes non-shared geometries/materials).
  - Releases shared geometry/material pools via `releaseSharedPools(ownerToken)`, freeing GPU memory once no engine owners remain.
