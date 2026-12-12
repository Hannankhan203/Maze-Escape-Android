# THE ABYSS — Weapons, Equipment, World Interactions & Abilities Audit

Verified from `src/game/mechanics/flareGunConfig.js`, `flareProjectilePhysics.js`, `MazeSceneEngine.js` (`handlePrimaryAction`, `handleSecondaryAction`, `selectWeaponSlot`, `fireFlare`, `startFlareReload`), `buildFlareGun.js`, `centerCrosshairState.js`, `HazardManager.js`, `HazardAgent.js`, `HidingSpotManager.js`, `HidingSpotAgent.js`, `Minimap3D.jsx`, `wayfinder.js`, `collectiblesConfig.js`, and `gameReducer.js`.

---

## 1. Flare Gun Weapon System

### A. Constants & Parameters (`flareGunConfig.js`)

| Constant | Value | Meaning |
| :--- | :--- | :--- |
| `WEAPON_SLOTS` | `EMPTY_HANDS` (`'empty_hands'`), `FLARE_GUN` (`'flare_gun'`) | Two-slot toggle/selection model |
| `WEAPON_STATES` | `EMPTY_HANDS`, `DRAWING`, `READY`, `AIMING`, `FIRING`, `RELOADING`, `HOLSTERING`, `BLOCKED` | Full state machine |
| `FLARE_DRAW_DURATION_SEC` | **`0.22 s`** | Time to draw before firing/aiming is ready |
| `FLARE_HOLSTER_DURATION_SEC` | **`0.18 s`** | Time to holster to empty hands |
| `FLARE_FIRE_RECOVERY_DURATION_SEC` | **`0.20 s`** | Recoil / firing recovery lockout |
| `FLARE_RELOAD_DURATION_SEC` | **`1.65 s`** | Total break-action reload cycle |
| `FLARE_RELOAD_COMMIT_PROGRESS` | **`0.70`** (`~1.155 s`) | Progress where ammo decrements and chamber loads |
| `FLARE_AIM_FOV_REDUCTION_DEG` | **`8°`** | Smooth camera FOV zoom while aiming (`AIMING`) |
| `FLARE_ADS_SENSITIVITY_MULTIPLIER` | **`0.68x`** | Mouse/touch look sensitivity scaling while ADS |
| `FLARE_INITIAL_AMMO` / `FLARE_MAX_AMMO` | **`3` / `5`** | Starting shells / max reserve capacity (`+1..2` per pickup, verify `collectiblesConfig`) |
| `FLARE_PROJECTILE_SPEED` | **`36.0 m/s`** | Travel speed |
| `FLARE_PROJECTILE_GRAVITY` | **`4.2 m/s²`** | Subtle ballistic arc |
| `FLARE_PROJECTILE_RADIUS` | **`0.12 m`** | Swept projectile collision radius |
| `FLARE_PROJECTILE_MAX_LIFETIME_SEC` | **`3.2 s`** | Flight lifetime before burn-out |
| `FLARE_AIM_LOOKAHEAD_DISTANCE` | **`42.0 m`** | Reticle convergence ray distance |
| `FLARE_STUN_RADIUS` / `FLARE_IMPACT_LIGHT_RADIUS` | **`1.85 m` / `13.5 m`** | Direct hit / blast stun radius & illumination |
| `FLARE_ENEMY_STUN_DURATIONS_SEC` | Wraith **`3.5s`**, Phantom **`3.2s`**, Revenant **`2.8s`** | Enemy-archetype stun durations |
| `FLARE_NOISE_RANGE` | **`18.0 m`** | Sound alert broadcast to nearby enemies |

### B. Holster / Block Invariant (`MazeSceneEngine.js` 7320–7650)
- Entering any blocking state (spawn/extraction/level transition, paused/game-over, hiding spot, carrying rubble, gripping furniture/pipes, repairing/clearing any timed hazard) forces `EMPTY_HANDS` / `BLOCKED` and resets reload progress if `< 0.70`.
- **Critically**: Ending the block sets `state = EMPTY_HANDS` and **NEVER auto-redraws** the Flare Gun; the player must press `1` (`Digit1`) or toggle to draw again.

### C. Crosshair Ballistics & Convergence (`MazeSceneEngine.js` 8376–8560)
1. Resolves screen-center convergence target (`aimTarget`) by raycasting from `camera.position` along `camera.getWorldDirection()` (`rayLead = 0.45m` in TP, `0.12m` in FP, avoiding behind-camera walls) against world maze geometry, props, and enemies up to `FLARE_AIM_LOOKAHEAD_DISTANCE + (8m TP / 2m FP)`.
2. Reads physical muzzle world anchor from `_fpWeaponRig.getMuzzleWorldPosition()` (FP) or third-person right-hand `flareGun` muzzle socket (TP).
3. Performs a **point-blank muzzle sweep** `[eyePos -> muzzleAnchor]` against walls/props/enemies before launching so pressing the barrel flush against a wall or enemy hits cleanly instead of tunneling past the collider!

---

## 2. Primary vs Secondary Action Priority Pipeline

### `handlePrimaryAction(options)` (`MazeSceneEngine.js` 5153–5390)
1. **Weapon Override in `MazeViewport3D`**: When `slot === 'flare_gun'`, LMB invokes `fireFlare()` (or dry-click cue if chamber empty) and **never triggers world interactions** until holstered (`1` or `2`).
2. **Global Block Checks**: Blocked if disposed, game over, won, paused, no maze, spawn/extraction/level-transition/arrival active, any timed/continuous hazard or hiding transition currently active (`already_handling`), inside hiding (`hiding_requires_secondary`), or FP camera handoff settling (`camera_settling`).
3. **Priority Target Resolution**:
   - **Carrying Rubble Shortcut**: If currently carrying rubble, tries `rubbleController.tryPickup(options)` -> places/drops safely.
   - **Crosshair Center-Ray Priority** (`fromCrosshair = true`):
     1. Ceiling Rubble (`rubbleController`)
     2. Rotten Furniture (`furnitureController`)
     3. Falling Pipes (`pipesController`)
   - **Proximity Fallback** (if no ray hit): Rubble -> Furniture -> Pipes.
   - **Exit Door Extraction Check**: Adjacent walkable grid cell (`Manhattan <= 1` to `maze.exit`) and Euclidean horizontal dist `<= CELL_SIZE * 0.72` (`2.88m`). If `isExitLocked`, triggers locked-door feedback/sound; if unlocked, launches `startExtractionSequence()`.
   - **7 Single-Spot Hazards** (`hazardManager.interactWithHazard`): Steam Pipe Burst (`2.15s`), Exposed Electrical (`1.95s`), Collapsing Floor Grate (`2.15s`), Wall Collapse (`2.70s`), Falling Water Tank (`2.75s`), Suspended Machinery (`2.85s`), Ventilation Duct (`2.80s`).
   - **8 Hiding Spots** (`hidingSpotManager.findNearestInteractable`):
     - Evaluates **Threat Denial (`_tryHandleHidingDenial`)**: Wraith, Phantom, or Revenant actively watching/closing at lethal proximity can deny entry with contextual HUD feedback!
     - Dispatches to matching controller (`MetalCupboard`, `ElevatedPlatform`, `PipeCrawlspace`, `Machinery`, `WallAlcove`, `HeavyCurtains`, `FloorHatch`, `StorageShelves`).

### `handleSecondaryAction()` (`MazeSceneEngine.js` 5392–5528)
1. On **RMB Down**: If `slot === 'flare_gun'` and free -> begins **ADS (`setWeaponAiming(true)`)**.
2. Otherwise:
   - If active/concealed in any of the 8 Hiding Controllers -> `startExit({ forced: false })` (controller dynamically picks **Fast** exit if an enemy is within ~`6.2–8.6m` / chasing / has LOS, or **Cautious** exit when clear; can also escalate mid-exit if a monster approaches!).
   - Else if Furniture active -> `furnitureController.tryRelease()`.
   - Else if Pipes active -> `pipesController.releasePipe()` / `tryRelease()`.
   - Else if Rubble carrying -> `rubbleController.tryPlace()`.

---

## 3. Center Crosshair Priority State (`centerCrosshairState.js`)

Strictly one mode displayed per frame, evaluated top-down:
1. `INVALID` (Red X/dot feedback): Failed pickup/placement/grip on Rubble, Furniture, or Pipes.
2. `CARRYING` / `HANDLING` (Active Hold): Carrying Rubble/Pipe or Pushing/Dragging Furniture.
3. **Flare Gun HUD** (`RELOADING` -> `NEEDS_RELOAD` -> `AIMING` -> `READY`): Suppresses Rubble/Furniture/Pipe prompts while gun is equipped!
4. **Interact Target Prompts**: Rubble > Furniture > Pipes.
5. `NORMAL` (Neutral minimal reticle).
*(Note: Single-spot hazards & hiding spots expose rich status on `stealthState.nearbyInteractable*` for contextual action prompt banners rather than overriding the central reticle).*

---

## 4. Flashlight, Wayfinder & Special Abilities

| Feature | Trigger | Parameters & Limits | Source |
| :--- | :--- | :--- | :--- |
| **Flashlight** | `L` (`keyBindings.flashlight`) | Battery max `100`, drain `4.0/sec` (`25s` runtime), recharge `12.0/sec` (`8.33s`) when OFF. Auto-extinguishes at `0`. **Inside Hiding**: staying lit leaks beam (`flashlightLeak = true`) and spikes `exposure` at `0.45/sec`, blowing cover! | `MazeSceneEngine.js` 1152–1160, 11684+, `HidingSpotManager.js` |
| **Wayfinder** | `H` (`keyBindings.wayfinder`) | **Max 3 charges per level** (`DEFAULT_MAX_WAYFINDER_HINTS = 3`). Computes shortest BFS path to remaining Resonance Keycards (if locked) or Exit Door (if unlocked). Shows HUD direction + distance banner for **`6,000 ms`**. | `wayfinder.js`, `Minimap3D.jsx` |
| **Phantom Veil** | `Q` (`keyBindings.usePhantomVeil`) | Consumes 1 stored charge -> stealths player from enemies for **`8,000 ms`**. | `gameReducer.js`, `collectiblesConfig.js` |
| **Time Fragment** | `T` (`keyBindings.useTimeFragment`) | Consumes 1 stored charge -> freezes/slows enemy patrols & chases for **`6,000 ms`**. | `gameReducer.js`, `collectiblesConfig.js` |
| **Watcher's Eye** | `F` (`keyBindings.useWatchersEye`) | Consumes 1 stored charge -> reveals enemy positions across fog-of-war on Minimap for **`12,000 ms`**. | `gameReducer.js`, `collectiblesConfig.js` |
| **Echo Pulse** | `E` (`keyBindings.useEchoPulse`) | Consumes 1 stored charge -> emits expanding cyan sonar pulse wave (`6 * CELL_SIZE = 24m`, `0.9s` wave) + sound ping. | `CollectibleManager.js`, `gameReducer.js` |
| **Immediate Pickups** | Swept 3D Capsule Contact | `SOUL_SHARDS`, `HEALTH_CAPSULE`, `ENERGY_CELL` (+battery/stamina), `FLARE_AMMO`, `SPECTRAL_COMPASS` (magnetizes shards within `6m` & expands minimap), `WARDING_CHARM`, `SPIRIT_LANTERN`, **`ECHO_REVEAL`** (renders 3D floor breadcrumb path immediately for `10,000 ms`), `RESONANCE_KEYCARD`. | `collectiblePickup.js`, `CollectibleManager.js`, `gameReducer.js` |
