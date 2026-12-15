# Hiding Spot Runtime Flow Diagrams

## 1. Procedural Generation & Scene Build Pipeline

```mermaid
flowchart TD
    A["Maze Generation (mazeGenerator.js)<br/>seed + level + grid + start/exit + keycards"] --> B["selectHidingSpotTypesForLevel<br/>(levelProgression.js)<br/>4 of 8 types (deterministic seeded weights)"]
    B --> C["allocateHidingSpotQuantitiesForLevel<br/>min 2 per type, scaled by level & maze size"]
    C --> D["placeHidingSpotsWithReport<br/>(hidingSpotPlacement.js, seed ^ 0x3b8e4c17)"]
    D --> D1["Scan valid wall-adjacent walkable cells<br/>Topology check + pilaster inset + passage >= 1.92m"]
    D1 --> D2["Assign entryAnchor, interiorAnchor, wallYaw<br/>Respect Start/Exit clearance (>= 2 tiles)"]
    D2 --> E["resolveFloorHatchCutouts<br/>(1.12m x 1.12m pit holes)"]
    D2 --> F["Subsequent Placement Passes:<br/>1. placeHazardsWithReport (placementCoexistence.js)<br/>2. placeCollectibles / enemyPlacement<br/>3. placeEnvironmentalProps"]
    E --> G["buildMazeMeshes / buildEnvironment / buildStructuralDeterioration<br/>subtractCutoutRectsFromBoxes()"]
    D2 --> H["HidingSpotManager.setMaze(maze)<br/>Builds HidingSpotAgent + buildHidingSpotMesh()<br/>Registers OBB colliders in propCollisionIndex"]
```

## 2. Player Input, Threat Validation & Controller Dispatch

```mermaid
flowchart TD
    INP["Desktop Input<br/>(viewportPointerCapture.js)"] -->|"Left-Click (Empty Hands)"| INT["MazeSceneEngine.interact()"]
    INP -->|"Right-Click (Hiding or Empty Hands)"| SEC["MazeSceneEngine.handleSecondaryAction()"]
    INT --> CHK_HID{"Any hiding controller active<br/>or hidingSpotManager.isPlayerHiding?"}
    CHK_HID -->|"Yes"| NOOP["Ignored (Use Right-Click to exit)"]
    CHK_HID -->|"No"| CHK_HAZ{"isHidingBlockingHazardInteraction()?"}
    CHK_HAZ -->|"Yes"| BLK["Reject (Hazard active)"]
    CHK_HAZ -->|"No"| NEAR["hidingSpotManager.findNearestInteractable()<br/>Check triggerRadius + reenterCooldownSec <= 0 + Wall LOS"]
    NEAR -->|"Spot found"| VAL["_tryHandleHidingDenial(targetSpot)<br/>Check active Enemy LOS, recent pursuit/investigation, compromisedCooldownSec"]
    VAL -->|"Denied"| DENY["Emit onHidingDenied UI notice<br/>Play 'denied' audio cue"]
    VAL -->|"Allowed"| DISP["Dispatch to matching controller.tryStartEnter(spot)<br/>Holster Flare Gun, suppress/enemyOnly collider, lock movement"]
    SEC -->|"Active hiding controller"| EXIT["activeController.tryStartExit()<br/>(blocked during mid-entry if controller disallows abort)"]
```

## 3. Per-Frame Runtime Update & Enemy AI Perception

```
MazeSceneEngine.update(delta)
  ├── 1. Step all 8 dedicated *HidingController.update(delta)
  │       ├── Advance entry/exit phase timers
  │       ├── Update _playerWorldPos & cameraYaw (or elevation Y)
  │       ├── Push external overrides to HidingSpotAgent (door/latch/curtain/cutaway)
  │       ├── Toggle agent.setCollidersSuppressed() -> _syncHidingSpotColliders()
  │       └── Write controller animation state -> _motionSample -> PlayerAnimator
  ├── 2. _enforceMidEntryRevenantThreatCancellation()
  │       └── Abort mid-entry if spotted/targeted closely by Revenant or Phantom
  ├── 3. hidingSpotManager.update(delta, { flashlightActive, reducedMotion, playerWorldPos })
  │       ├── If occupied: advance timeHiddenSec, exposure, flashlightLeak, warning
  │       ├── Emit 'warning' sound & HUD alert when crossing warningRatio or flashlight on
  │       └── If timeHiddenSec >= maxDurationSec -> trigger forced exit (controller.startExit({ forced: true }))
  ├── 4. hidingPerception = hidingSpotManager.getEnemyPerceptionContext(flashlightActive)
  ├── 5. enemyManager.update(delta, { ..., hidingSpot: hidingPerception })
  │       ├── EnemyAgent._checkPerception: check spottedEntering, exposure >= 1, flashlight range, closeDiscoveryRadius, Revenant close sense, elevated sightline
  │       ├── Chase navigation avoids enemyOnly OBB colliders
  │       └── On Phantom/Revenant hit during entry -> _abortAnyEnteringHidingController()
  ├── 6. _notifyStealthChange() -> MazeViewport3D HUD, vignette, timer, exposure meter
  └── 7. cameraRig.update(delta) -> 1P eye offsets / yaw-pitch clamps / 3P interior cutaway front view
```
