# Collision, Physics, Lifecycle & Gameplay Integration

This document explains how hiding spots integrate with dynamic OBB collision, projectile physics, vertical grounding, weapon/hazard mutual exclusion, HUD overlays, game-over/reset cleanup, and cloud saves.

---

## 1. Dual-Layer Dynamic OBB Collision System (`propCollision.js` + `HidingSpotManager`)

Each hiding spot spec declares a `colliderSpec` inside `HIDING_SPOT_CONFIG[type].placement`:

### 1.1 Registered OBB Behavior
`HidingSpotManager.syncCollidersToIndex(collisionIndex)` syncs each `HidingSpotAgent`'s `getColliderSpecs()` into `_propCollisionIndex` whenever `spot.getColliderVersion()` changes:
- **`blocksWhenEmpty: false` (`wall_alcove`, `heavy_industrial_curtains`, `floor_hatch`)**:
  No dynamic OBB collider is ever registered (`getColliderSpecs()` returns `[]`). Players walk across closed floor hatches, curtain thresholds, and shallow wall recesses freely.
- **`blocksWhenEmpty: true`, Solid Ground (`metal_cupboard`, `machinery_hiding`, `pipe_crawlspace`, `storage_shelves`)**:
  - When **Empty & Idle**: `enabled: true, enemyOnly: false` — blocks both player (`radius = 0.35m`) and enemies from walking through the cabinet/rack/unit.
  - When **Occupied or Transitioning (`_colliderSuppressed === true`)**: `enabled: true, enemyOnly: true`!
    - Why? Player collision (`resolveGridCollision` with default `includeEnemyOnly: false`) ignores `enemyOnly` colliders so the player steps smoothly into and out of the interior anchor without getting pushed out or trapped inside the OBB.
    - Meanwhile, enemy navigation and enemy prop-LOS checks pass `{ includeEnemyOnly: true }`, keeping enemies physically outside the occupied spot and (except `pipe_crawlspace`) blocked by cupboard/machinery/shelves OBB sightlines!
- **`blocksWhenEmpty: true`, Elevated (`elevated_platform`)**:
  - Empty: `enabled: true, enemyOnly: false` (stanchions/frame block walk-through).
  - Transitioning/Occupied: `enabled: false` (suppressed completely so player can leap up/drop down without OBB lateral rejection).

### 1.2 Flare Projectile Collision Caveat (`flareProjectilePhysics.js`)
In `flareProjectilePhysics.js:206`, swept projectile collision skips `if (col.enemyOnly) continue`. Practically, players cannot fire the Flare Gun while hiding anyway (`BLOCKED_HIDING`), and empty spots have `enemyOnly: false` so flares collide with unoccupied lockers/machinery/shelves normally.

---

## 2. Vertical Grounding & Elevation Locks (`MazeSceneEngine`)

For spots that alter `player.position.y` (`elevated_platform: +1.88m`, `floor_hatch: -1.24m`):
- `MazeSceneEngine._updatePlayerVerticalGrounding()` normally snaps `playerWorldPos.y` smoothly to `sampleTraversableObstacleHeight` (floor `0.0m` or elevator deck heights).
- When `this.elevatedPlatformController?.isManagingPlayerVertical?.()` OR `this.floorHatchController?.isManagingPlayerVertical?.()` returns `true`, vertical grounding **yields control** cleanly to the active controller so the player is never slammed back to `y = 0` atop the platform or inside the pit.
- On abort, game-over, `setHealth` level reset, or `dispose()`, controllers release vertical lock and `_resetPlayerVerticalState()` restores floor grounding.

---

## 3. Weapon, Ability, Hazard & Pointer Capture Interactions

| System | Behavior During Hiding / Transition | Source Location |
| :--- | :--- | :--- |
| **Flare Gun** | Auto-holstered immediately on hiding entry via `forceHolsterWeapon`. `isWeaponGameplayBlocked()` blocks drawing, aiming, reloading, and firing (`FLARE_FEEDBACK_TYPES.BLOCKED_HIDING`). | `MazeSceneEngine.js:7167`, `MazeViewport3D.jsx:1076` |
| **Flashlight (`L`)** | Remains toggleable while concealed. Leaving beam active (`battery > 0`) triggers immediate `warning = true`, leaks `flashlightDetectRange`, and drains exposure resistance. | `MazeSceneEngine.js:11759`, `HidingSpotAgent.js:743` |
| **Hazards** | Mutually exclusive: cannot enter hiding while gripping/carrying/repairing any hazard (`_entryBlocker`), and cannot trigger hazard interactions while hiding (`isHidingBlockingHazardInteraction()`). | `MazeSceneEngine.js:3580–3640` |
| **Waypoint / Abilities** | Stored tactical abilities (`Phantom Veil`, `Time Fragment`, `Watcher's Eye`, `Echo Pulse`) and `Wayfinder (H)` remain functional from keyboard/HUD; `Phantom Veil` masks even a compromised hiding spot! | `EnemyAgent.js:3961` |

---

## 4. HUD, Crosshair, Vignette & Accessibility UI

1. **Enclosure Vignette (`MazeViewport3D.jsx:2319`, `maze.css:629–653`)**:
   Full-screen CSS radial vignette `.maze-hiding-vignette--active`, shifting to amber glow (`--warning`) or red pulse (`--compromised`). Respects `data-reduced-motion="true"`.
2. **Active Hiding HUD (`MazeViewport3D.jsx:3002–3047`, `maze.css:655–738`)**:
   - Header: `'COVER BLOWN'` (if `hidingCompromised`) or `` `HIDDEN · ${hidingSpotLabel}` ``, plus ceiling countdown seconds (`Math.ceil(hidingTimeRemainingSec) + 's'`).
   - Exposure bar (`.maze-hiding-hud__fill` width = `Math.round(hidingExposure * 100)%`, teal `#2dd4bf` -> amber `#f59e0b` -> red `#ef4444`).
   - Contextual alerts: `'Flashlight leaks cover! Turn off beam'` (priority if `hidingFlashlightLeak`) or `'Cover weakening — prepare to move'` (if `hidingWarning && !hidingCompromised`).
3. **Interaction Prompt Badge (`MazeViewport3D.jsx:3049–3068`)**:
   Shows `'Left-Click'` + `interactPrompt` when Empty Hands & nearby (`canInteract`), or `'Right-Click'` + `exitPrompt` when `isHiding`.
4. **Denial Toast (`MazeViewport3D.jsx:2788`, `1173–1186`)**:
   2.6s `.maze-hiding-denied-notice` alert when `_tryHandleHidingDenial` blocks entry.
5. **Crosshair (`centerCrosshairState.js:195`)**:
   Suppresses misleading Flare Gun reload prompts while `stealthState.isHiding` is true.
6. **High-Contrast Outlines (`highContrastOutlines.js:703–740`)**:
   `syncHidingSpotHighContrast(spotRoot, enabled)` wraps every hiding spot in a pooled teal wireframe box (`HIGH_CONTRAST_COLORS.hidingSpot = 0x2dd4bf`) dimensioned from `halfWidth`, `halfDepth`, and archetype height (`0.28m` Floor Hatch, `2.38m` Elevated Platform, `1.85m` Pipe Crawlspace, `2.15m` others).

---

## 5. Save/Load & Restart Lifecycle (`cloudSaveService.js`)

- `NON_RESTORABLE_RUNTIME_FIELDS` (`cloudSaveService.js:260`) explicitly strips **`hidingSpotOccupancy`** (along with live enemy positions and hazard runtime timers) from cloud save documents.
- On save restoration (`cloudSaveRestoration.js`), `maze.hidingSpots` is **deterministically regenerated** from `{ baseSeed, seed, currentLevel }` while the player spawns upright at their saved corridor/cell position (`exit`/`clearHidingSpots` ensure fresh unoccupied spot states).
- On level retry, game over, win, or unmount, `MazeSceneEngine` resets all 8 controllers (`reset()`), calls `hidingSpotManager.resetStates()`, clears `CameraRig` hiding pose, and restores player mesh visibility.
