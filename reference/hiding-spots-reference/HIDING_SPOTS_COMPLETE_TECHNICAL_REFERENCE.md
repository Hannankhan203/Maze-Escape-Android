# Hiding Spots Complete Technical Reference

This document maps the full end-to-end architecture of the hiding-spot system in **THE ABYSS** web codebase across configuration, procedural generation, Three.js scene management, 8 dedicated transition controllers, player animation, camera framing, enemy perception, collision indexing, procedural audio, HUD/UI, and save state handling.

---

## 1. Architectural Overview

Unlike single-state instant teleport lockers, THE ABYSS separates the hiding-spot system into **two cooperating layers** orchestrated by [`MazeSceneEngine.js`](source/src/game/three/MazeSceneEngine.js):

1. **Logical & Visual Entity Layer (`HidingSpotManager` + `HidingSpotAgent` + `buildHidingSpots`)**:
   - Owns spot lifecycle (`setMaze`, `resetStates`, `update`, `dispose`), procedural 3D meshes (`buildHidingSpotMesh`), occupancy flags (`isOccupied`, `timeHiddenSec`, `exposure`, `compromised`, `flashlightLeak`, `warning`), cooldown timers (`reenterCooldownSec`, `compromisedCooldownSec`), stealth HUD snapshots (`getStealthStatus`), and enemy AI context (`getEnemyPerceptionContext`).
   - Owns dynamic OBB collider registration into the shared spatial grid index (`propCollision.js`), toggling `enemyOnly` and `enabled` states via `_colliderVersion`.
2. **8 Dedicated Embodied Transition Controllers (`*HidingController.js`)**:
   - Drive multi-phase procedural entry and exit choreography (approach walk/turn, door/latch/curtain/hatch articulation, step-in/climb/crawl/descend kinematics, settled idle, and voluntary or forced timed-ejection exits).
   - Coordinate world-space player transforms (`_playerWorldPos`), yaw alignment, `CameraRig` 1P/3P cutaway poses, `HidingSpotAgent` external door/latch/curtain overrides and cutaway opacities, `_motionSample` skeletal channels for `PlayerAnimator`, and spatial audio triggers (`HorrorAudioEngine`).

---

## 2. Authoritative Module Responsibility Matrix

| Layer | File | Core Responsibilities |
| :--- | :--- | :--- |
| **Config & Math** | [`hidingConfig.js`](source/src/game/mechanics/hidingConfig.js) | Defines `HIDING_SPOT_TYPES`, `ALL_HIDING_SPOT_TYPES`, `HIDING_SPOT_SELECTION_COUNT` (`4`), `MIN_HIDING_SPOT_INSTANCES_PER_TYPE` (`2`), `DEFAULT_HIDING_INTERACT_RANGE` (`2.35`), full `HIDING_SPOT_CONFIG` (stealth, audio ranges, subtitles, camera pose, anchors, OBB collider specs), and `localToWorldSpotOffset`. |
| **Level Allocation** | [`levelProgression.js`](source/src/game/mechanics/levelProgression.js) | `selectHidingSpotTypesForLevel` (seeded deterministic 4-of-8 subset selection with level weighting), `allocateHidingSpotQuantitiesForLevel` (campaign difficulty scaling and minimum quota enforcement), `computeMaxHidingSpotsForLevel`. |
| **Procedural Placement** | [`hidingSpotPlacement.js`](source/src/game/generation/hidingSpotPlacement.js) | Deterministic PRNG stream (`seed ^ 0x3b8e4c17`), wall adjacency checks, pilaster/corner safety checks, corridor passage width guarantee (`>= 1.92m`), start/exit clearance, type spacing, `resolveFloorHatchCutouts`, `validateHidingSpotManualPlacement`, and placement diagnostics reports. |
| **Coexistence & Order** | [`placementCoexistence.js`](source/src/game/generation/placementCoexistence.js), [`placementPreferences.js`](source/src/game/generation/placementPreferences.js), [`mazeGenerator.js`](source/src/game/generation/mazeGenerator.js) | Resolves hiding spots **after** core maze & keycards (`placeHidingSpotsWithReport` in `mazeGenerator.js`), **before** environmental hazards and props, preventing entrance blocking, hazard danger-zone overlaps, and doorway collisions. |
| **3D Construction & VFX** | [`buildHidingSpots.js`](source/src/game/three/buildHidingSpots.js) | Procedural Three.js geometry/material builders (shared geometry & material pools registered with `sharedResources.js`), articulated pivots (doors, cam-latches, vinyl curtains, grate hatch, tarp drapes), glowing teal/amber/red status indicator strips, dynamic shadows, and `updateHidingSpotVisualState`. |
| **Floor Cutouts** | [`buildMazeMeshes.js`](source/src/game/three/buildMazeMeshes.js), [`buildEnvironment.js`](source/src/game/three/buildEnvironment.js), [`buildStructuralDeterioration.js`](source/src/game/three/buildStructuralDeterioration.js), [`buildElevatorShafts.js`](source/src/game/three/buildElevatorShafts.js) | Subtracts `1.12m × 1.12m` rectangular cutouts (`resolveFloorHatchCutouts`) from concrete maze floor chunks, outer plinth, and floor structural wear overlays so Floor Hatch pits are physically hollowed openings into the underground pit mesh. |
| **Manager & Agent** | [`HidingSpotManager.js`](source/src/game/three/HidingSpotManager.js), [`HidingSpotAgent.js`](source/src/game/three/HidingSpotAgent.js) | Spot instances, nearest-interactable distance + maze LOS lookup (`canPlayerInteract`), entry blocker & threat validator hooks, `enterSpot` / `exitActiveSpot`, exposure/timer ticking, warning & forced ejection events, and collider index syncing. |
| **8 Dedicated Controllers** | `MetalCupboardHidingController.js`, `ElevatedPlatformHidingController.js`, `PipeCrawlspaceHidingController.js`, `MachineryHidingController.js`, `WallAlcoveHidingController.js`, `HeavyCurtainsHidingController.js`, `FloorHatchHidingController.js`, `StorageShelvesHidingController.js` | Multi-stage timed animations, collider suppression scheduling, cutaway opacity fading in 3P/1P, controller-driven door/latch/curtain motion, skeletal animation state emission, and interrupt handling (damage/attack aborts). |
| **Scene Engine** | [`MazeSceneEngine.js`](source/src/game/three/MazeSceneEngine.js) | Coordinates `interact()` / `handleSecondaryAction()`, weapon holstering (`forceHolsterWeapon`), threat validation (`_getSpottedDenialInfo`), mid-entry threat aborts (`_enforceMidEntryRevenantThreatCancellation`), movement/look locking, vertical grounding suppression (`elevated_platform`/`floor_hatch`), per-frame update ordering, high-contrast outlines, and full `dispose()`. |
| **Camera Rig** | [`CameraRig.js`](source/src/game/three/CameraRig.js) | Enforces `yawHalfArc`, `minPitch`, `maxPitch`, custom FP eye height (`fpEyeHeight` / `eyeHeight`) and forward offset (`fpForwardOffset`), interior front-cutaway 3P camera view (`tpInteriorFrontView`, `tpCrawlspaceFrontView`, `tpMachineryFrontView`, `tpStorageShelvesFrontView`), and wall-safe free-look orbit clamping. |
| **Player Animator** | [`PlayerAnimator.js`](source/src/game/three/PlayerAnimator.js) | Consumes 8 mutually blended procedural pose channels (`cupboard`, `elevatedPlatform`, `pipeCrawlspace`, `machinery`, `wallAlcove`, `heavyCurtains`, `floorHatch`, `storageShelves`) including closed-form 2-link sagittal arm IK for Elevated Platform bar grabs and `fpHidingCalib` near-plane chest protection in 1P. |
| **Enemy AI & Collision** | [`EnemyAgent.js`](source/src/game/three/EnemyAgent.js), [`propCollision.js`](source/src/game/world/propCollision.js), [`gridCollision.js`](source/src/game/world/gridCollision.js) | Perception checks (flashlight leak, compromised flag, `spottedEntering`, `closeDiscoveryRadius`, Revenant close sensing, elevated sightline detection), chase-path avoidance around hiding spot OBBs, `onPlayerExitedHiding`, and LOS wall/prop occlusion (`OPEN_OR_LOW_VISION_PROP_TYPES`). |
| **Audio** | [`HorrorAudioEngine.js`](source/src/game/three/HorrorAudioEngine.js), [`audioSynthesis.js`](source/src/game/three/audioSynthesis.js) | Procedural Web Audio synthesis for `'enter'`, `'exit'`, `'warning'`, `'eject'`, and `'denied'` events per archetype, emitted at 3D spatial position + audio subtitles. |
| **HUD, Input & Save** | [`MazeViewport3D.jsx`](source/src/components/game/MazeViewport3D.jsx), [`viewportPointerCapture.js`](source/src/game/three/viewportPointerCapture.js), [`maze.css`](source/src/styles/maze.css), [`cloudSaveService.js`](source/src/services/cloudSaveService.js) | Left-click/right-click routing, hiding vignette overlay, bottom-center hiding status meter & timer, denial toast notice, crosshair suppression (`centerCrosshairState.js`), and explicit exclusion of `hidingSpotOccupancy` from persisted saves. |

---

## 3. Canonical Data Shapes

### 3.1 Placement Descriptor (`maze.hidingSpots[]`)

Produced by `placeHidingSpotsWithReport` in [`hidingSpotPlacement.js`](source/src/game/generation/hidingSpotPlacement.js):

```js
{
  id: 'hiding-0',
  type: 'metal_cupboard',            // One of HIDING_SPOT_TYPES
  row: 7,
  col: 12,
  wallSide: 'north',                 // 'north' | 'south' | 'west' | 'east'
  wallRow: 6,
  wallCol: 12,
  wallYaw: 0,                        // Facing into corridor (+Z in spot local space)
  x: 10.0,
  y: 0,
  z: -8.62,                          // cellCenter + wallNormal * (CELL_HALF - wallDepth - wallGap)
  entryAnchor: { x, z },             // World coords of spot.placement.entryLocal
  interiorAnchor: { x, y, z },       // World coords of spot.placement.interiorLocal
  isManual: false,
  placementOrigin: 'automatic',      // 'automatic' | 'manual'
  manualId: null,
  placementPreference: 'auto',
}
```

### 3.2 Stealth Snapshot (`engine._stealthStateSnapshot` / `MazeViewport3D` UI)

Synchronized throttled/on-transition by `MazeSceneEngine._notifyStealthChange`:

```js
{
  isHiding: boolean,                 // true only once concealed (or transitioning via manager occupancy)
  hidingSpotId: string | null,
  hidingSpotType: string | null,
  hidingSpotLabel: string | null,    // e.g. 'Metal Cupboard'
  hidingExposure: number,            // 0.0 -> 1.0
  hidingTimeRemainingSec: number,    // maxDurationSec - timeHiddenSec
  hidingWarning: boolean,            // true if compromised || flashlightLeak || timeRatio >= warningRatio
  hidingFlashlightLeak: boolean,
  hidingCompromised: boolean,
  canInteract: boolean,
  nearbyInteractableKind: 'hiding_spot' | 'hazard' | null,
  nearbyInteractableId: string | null,
  nearbyInteractableLabel: string | null,
  // Plus hazard rubble/furniture/pipes interaction states
}
```

### 3.3 Enemy Perception Context (`hidingSpotManager.getEnemyPerceptionContext(flashlightActive)`)

Passed every frame from `MazeSceneEngine` into `enemyManager.update(...)`:

```js
{
  active: true,
  spotId: string,
  spotType: string,
  concealment: number,               // 0.89 .. 1.0
  exposure: number,                  // 0.0 .. 1.0
  compromised: boolean,
  spottedEntering: boolean,
  flashlightExposed: boolean,
  flashlightDetectRange: number,     // 6.5m .. 9.8m
  noiseDamping: number,              // 0.52 .. 0.88
  closeDiscoveryRadius: number,      // 0 or 1.85 .. 2.15m
  verticalElevation: number,         // 1.88m for elevated_platform, -1.24m for floor_hatch, else 0..0.12
}
```
