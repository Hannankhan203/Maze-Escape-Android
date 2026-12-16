# THE ABYSS Web Sandbox Mode — Player Systems, Items, Hazards, Director & HUD

Sandbox Mode runs on the **exact same core first-person simulation loop** (`MazeSceneEngine`) as Standard Mode, but exposes configurable world populations plus **Developer HUD**, **Runtime Diagnostics (`F1` / `Shift+D`)**, and a **non-production Brightness Override**. Sandbox does **not** expose sliders to alter player health, stamina, speed, battery drain, or Flare Gun balance (`src/game/sandbox/sandboxConfig.js`).

---

## 1. Player Spawn, Stats, Movement & Collision

### 1.1 Spawn Position & Camera Orientation
- **Initial Cell:** `maze.start` (guaranteed open `CELL_TYPES.PATH` on row 1/interior deck).
- **World Coordinates (`src/game/world/worldCoords.js`):**
  - `CELL_SIZE = 4` meters per grid tile; `WALL_HEIGHT = 3` meters.
  - Maze center sits at world `(0, 0)`: `x = -(cols * CELL_SIZE) / 2 + (col + 0.5) * CELL_SIZE`, `z = -(rows * CELL_SIZE) / 2 + (row + 0.5) * CELL_SIZE`.
- **Spawn Intro & Yaw:** Controlled by `SpawnSequence` / `levelArrivalSequence.js`. Unless `skipSpawnSequence` is passed, arrival runs inside the broken start elevator (`broken_start_elevator`) or falls back cleanly when `broken_start_elevator` is disabled in Sandbox.

### 1.2 Player Baseline Stats & Controls
Defined in `src/game/three/MazeSceneEngine.js` (`lines 1142–1168`, `203–207`) and `src/game/mechanics/flareGunConfig.js`:

| Stat / System | Default Value | Rates / Rules | Source |
| :--- | :--- | :--- | :--- |
| **Health** | `100 / 100` | Restored by `health_capsule` (`+25%` max); damage reduced/blocked only by `warding_charm` | `gameReducer.js`, `collectiblesConfig.js` |
| **Walk / Sprint Speed** | `5.5 m/s` walk / `9.0 m/s` sprint | Collision radius `PLAYER_RADIUS = 0.75 m` (`worldCoords.js:13`) | `MazeSceneEngine.js:203-207` |
| **Sprint Stamina** | `100 / 100` | `staminaDrainRate = 32 /s`, `staminaRegenRate = 42 /s`, `recoveryDelay = 0.7 s`; sets `isExhausted` at `0` | `MazeSceneEngine.js:1143-1149` |
| **Flashlight** | `battery = 100 / 100`, active `false` | `batteryDrainRate = 4.0 /s` active, `batteryRechargeRate = 12.0 /s` passive/recharge; `SpotLight(0xfff9e6, 0..11.5, 48, 0.31*PI, 0.62, 1.35)` | `MazeSceneEngine.js:201, 1152-1160` |
| **Flare Gun Ammo** | `3 / 3` (`STARTING_FLARE_AMMO = 3`, `MAX_FLARE_AMMO = 3`) | `chamberLoaded = true` initially | `flareGunConfig.js:11-12` |
| **Camera FOV & Modes** | `65°` (`55°–85°`), First-Person default | Supports First-Person (`first-person`) and Third-Person (`third-person`: `close 2.4m`, `medium 4.2m`, `far 6.2m`, cycle key `V`) | `threeConfig.js:9-167` |

### 1.3 Collision, Step-Over & Safe Push-Out (`src/game/world/gridCollision.js`, `propCollision.js`)
- **`moveWithSubsteps` (`gridCollision.js:962`):** Distance-bounded substeps (`maxStep = max(0.15, radius * 0.45)`) against:
  1. `maze.grid` wall AABBs & outer world bounds.
  2. `propColliders` spatial bucket grid (`CELL_SIZE`-indexed OBBs & circles from environmental props, elevator frames, hiding spots, and hazard aftermath colliders).
- **Smooth C1 Step-Over (`sampleTraversableObstacleHeight`):** `DEFAULT_MAX_STEP_HEIGHT = 0.38 m` lets the player step smoothly onto low fallen pipes/debris rather than snagging.
- **Line-of-Sight Interaction Guard (`hasLineOfSightInMaze`):** 2D DDA ray check ensures players cannot trigger hiding spots, pickups, or hazards through solid wall tiles.
- **Dynamic Ejection (`resolveSafePushOut`):** When a dynamic collider enables (e.g., hazard collapse aftermath), safely pushes the player out toward open walkable tiles without clipping into walls.

### 1.4 Default Keyboard Bindings (`src/game/three/threeConfig.js:169-185`)
| Action | Key | Action | Key |
| :--- | :--- | :--- | :--- |
| Move (`W/A/S/D`) | `w`, `a`, `s`, `d` | Phantom Veil | `q` |
| Sprint | `shift` | Time Fragment | `t` |
| Toggle Flashlight | `l` | Watcher's Eye | `f` |
| Wayfinder Beacon | `h` | Echo Pulse | `e` |
| Reload Flare Gun | `r` | Cycle 3P Distance | `v` |
| Pause Game | `p` (plus `Esc` / pointer unlock) | Fire Flare Gun / Interact | Pointer Click (LMB) / `C` / context interact |
| **Sandbox Diagnostics** | **`F1` or `Shift + D`** | *(Hardcoded Sandbox modal toggle)* | `MazeViewport3D.jsx:337-342` |

---

## 2. Flare Gun Combat & Ballistics

1. **Manual Break-Action Reload (`flareGunConfig.js:79-149`):**
   - Total duration: **`1.65 s`** (`FLARE_RELOAD_DURATION_SEC`).
   - Fire cooldown: **`0.45 s`**; draw `0.28 s`; holster `0.22 s`.
   - **7 Choreography Phases:** `reach_unlatch` (`0.00–0.14`) -> `break_open` (`0.14–0.28`) -> `eject_spent` (`0.28–0.44`) -> `retrieve_shell` (`0.44–0.58`) -> `insert_shell` (`0.58–0.72`) -> `close_lock` (`0.72–0.88`) -> `return_ready` (`0.88–1.00`).
   - **Commit Point (`FLARE_RELOAD_COMMIT_PROGRESS = 0.7`):** Canceling reload before `70%` leaves `chamberLoaded = false`; after `70%` preserves loaded shell.
   - Blocked while hiding (`BLOCKED_HIDING`) or during hazard lockout (`BLOCKED_HAZARD`).
2. **Swept Ballistic Physics (`flareProjectilePhysics.js`):**
   - Launch speed `24.0 m/s`, gravity `2.6 m/s²`, radius `0.08 m`, max lifetime `1.85 s`, max range `32.0 m`, max simultaneous flare point lights `2`.
   - `resolveSweptFlareStep()` tests each substep against floor/ceiling, walls, solid props, and active upright enemy cylinders (`wraith` height `2.08m`, `phantom` `1.88m`, `revenant` `2.12m`, radius `max(0.44, baseRadius * 0.96)`). Walls strictly block hits behind cover.
3. **Enemy Incapacitation (`flareGunConfig.js:190-244, 284-322`):**
   - Sandbox runs at `level = 1`, yielding maximum incapacitation durations: **Wraith `90 s`**, **Phantom `90 s`**, **Revenant `45 s`**.

---

## 3. Collectibles, Keycards & Mutual Item Behavior

All 13 collectible entries configured in `Sandbox` (`12` `ALL_COLLECTIBLE_CATEGORIES` + `flare_ammo`) map directly to `src/game/mechanics/collectiblesConfig.js` and `CollectibleManager.js`:

| ID | Label | Trigger / Shortcut | Effect | Sandbox Notes |
| :--- | :--- | :--- | :--- | :--- |
| `health_capsule` | Health Capsule | Auto-pickup on contact | `+25%` max HP (rejected at `100%` HP) | Immediate heal, not stored |
| `soul_shards` | Soul Shards | Auto-pickup | `+125` score per shard | Tracks total & collected count |
| `energy_cell` | Energy Cell | Auto-pickup | `+30%` max battery (rejected at `100%` battery) | Immediate recharge |
| `echo_reveal` | Echo Reveal | Auto-pickup / active | Reveals BFS shortest route to exit on minimap (`4500 ms`) | Uses `pathfinder.js` |
| `spectral_compass` | Spectral Compass | Auto-pickup (`6000 ms`) | Pulls nearby `soul_shards` + reveals nearby items/keycards on minimap (`6` tiles) | Visual aura on minimap |
| `phantom_veil` | Phantom Veil | Stored, press **`Q`** (`4000 ms`) | Conceals player from enemy detection | Stackable in `state.inventory` |
| `warding_charm` | Warding Charm | Stored passive | Absorbs 1 enemy attack (one-hit shield) | Consumed automatically on hit |
| `time_fragment` | Time Fragment | Stored, press **`T`** (`5000 ms`) | Slows enemies within `8` tiles by `50%` | Stackable |
| `watchers_eye` | Watcher's Eye | Stored, press **`F`** (`6000 ms`) | Reveals enemies through walls within `10` tiles on minimap | Stackable |
| `echo_pulse` | Echo Pulse | Stored, press **`E`** (`2000 ms`) | Stuns enemies within `6` tiles for `2 s` | Stackable |
| `spirit_lantern` | Spirit Lantern | Auto-pickup (`8000 ms`) | Adds player `PointLight`, brightens nearby corridor + reveals `8` tile radius on minimap | Suppressed if Dev Brightness Override is ON |
| `resonance_keycard` | Resonance Keycard | Auto-pickup (`+300` score) | Required to unlock extraction elevator gate when `keycard_exit_lock` is active | If disabled or `0` spawned, gate starts unlocked (`MazeSceneEngine.js:10381`) |
| `flare_ammo` | Flare Ammo | Auto-pickup (`+2` rounds) | Restores up to `MAX_FLARE_AMMO = 3` rounds | Configurable independently (`0–12`) or auto-scaled via `resolveFlareAmmoSpawnPlan()` |

---

## 4. Hazards & Environmental Interaction

- **10 Interactive Hazard Types (`hazardTypes.js`, `HazardManager.js`):**
  1. `ceiling_collapse`
  2. `rotten_furniture_collapse`
  3. `falling_pipes_fixtures` (leaves traversable pipe obstacle `stepHeight <= 0.38m` handled by C1 step-over)
  4. `steam_pipe_burst`
  5. `exposed_electrical_wiring`
  6. `collapsing_floor_grate`
  7. `wall_collapse` (spawns multi-cluster `WALL_COLLAPSE_CONSTANTS` aftermath rubble colliders)
  8. `falling_water_tank`
  9. `falling_suspended_machinery`
  10. `ventilation_duct_collapse`
- Hazards execute a dormant -> warning -> active -> disabled/aftermath lifecycle inside `HazardAgent` + dedicated controllers, registering/updating dynamic aftermath colliders inside `MazeSceneEngine._propCollisionIndex`.
- **Safe Decoys (`hazard_decoys`):** Controlled under `Environmental Objects`, visually matching floor grates/pipes/ducts/tanks/wiring without lethality (`nonLethal: true`).
- **Coexistence (`placementCoexistence.js`):** Prevents hazards from overlapping hiding spot entrances/footprints so hide interactions stay unobstructed.

---

## 5. HorrorDirector, HorrorAudioEngine & Dev Brightness Override

### 5.1 HorrorDirector (`src/game/three/HorrorDirector.js`)
- Coordinates non-lethal scare events (`light_flicker`, `blackout`, `distant_silhouette`, `environmental_sound`, `presence_warning`, `scripted_scare`) weighted by player tension and proximity to enemies (`_tensionLevel`).
- Respects user Settings (`intensity`: `off`/`low`/`medium`/`high`, `visualScaresEnabled`, `reducedMotion`).
- **Light Suppression Hook (`setLightEffectsSuppressed(suppressed)`, `lines 271–276, 522–550`):** When Dev Brightness Override is enabled in Sandbox, `_applyLightScale()` and `_restoreBaselineLights()` immediately no-op so `HorrorDirector` flickers/blackouts cannot dim utility lighting. Audio cues and non-lighting director events continue normally.

### 5.2 HorrorAudioEngine (`src/game/three/HorrorAudioEngine.js`)
- Pure Web Audio procedural synthesizer (ambient beds, spatial enemy proximity cues, thunderstorm/rain bed, footsteps, reload mechanical clicks, jumpscare stingers).
- Paused synchronously via `audioEngine.setPaused(paused)` and silenced on win/game-over (`setHasWon`, `onGameOver`).

### 5.3 Dev Brightness Override (`MazeSceneEngine.js:6867-7036`)
Only permitted when `isSandboxMode && !isProductionEnvironment()` (also UI-gated by `canUseDevBrightness` in `App.jsx:267-269`):
- Saves current environment light intensities/colors, fog density, `scene.environmentIntensity`, and `renderer.toneMappingExposure` into `_savedLightingState`.
- Forces high-visibility neutral lighting:
  - `ambientLight`: intensity `1.72`, color `0xcbd5e1`
  - `hemiLight`: intensity `1.58`, sky `0xdbeafe`, ground `0x64748b`
  - `directionalLight`: intensity `1.15`, color `0xf1f5f9`
  - `fillLight`: intensity `0.85`, color `0xcbd5e1`
  - `scene.environmentIntensity >= 0.62` (from baseline `0.13`)
  - `fog.density <= min(cfg.fogDensity * 0.08, 0.00075)` + **bypasses fog distance culling** (`MazeSceneEngine.js:10747`)
  - `renderer.toneMappingExposure >= max(1.42, baseExposure * 1.14)`
- Reverts `_savedLightingState` atomically when toggled `OFF` or when exiting Sandbox.

---

## 6. Minimap, Wayfinder & Sandbox HUD

- **Fog-of-War Minimap (`minimap.js`):** Only renders discovered tiles (`Uint8Array`), revealed 3x3 vicinity + 4-tile cardinal sight rays, Spirit Lantern `8`-tile radius, Echo Reveal BFS path dots, Spectral Compass `6`-tile item/keycard radius, and direct LOS enemies (`5` tiles) or Watcher's Eye enemies (`10` tiles).
- **Wayfinder (`wayfinder.js`):** Guided by `H`, computes nearest reachable uncollected keycard first (if `objectivesEnabled && isExitLocked`), then Exit Gate, returning relative bearing + immediate next-step direction without leaking hidden map layout.
- **Run Timer & Scoring (`runTimer.js`, `scoring.js`):** Drift-free `performance.now()` stopwatch; `calculateRunScore` computes time bonus, HP bonus, shard bonus (`+125`), collectible bonus (`+100`), keycard bonus (`+300`), damage penalty, and `0–3` star rating for `VictoryModal` (`Sandbox Test Complete`), while **never submitting to cloud leaderboards/saves**.
- **Sandbox HUD Cluster (`MazeViewport3D.jsx:2401-2478`):** Renders in top HUD only when `isSandboxMode`:
  - Badge: **`SANDBOX`** (`data-testid="maze-sandbox-badge"`)
  - Button: **`DIAGNOSTICS`** (`data-testid="maze-sandbox-diagnostics-btn"`, opens `SandboxDiagnosticsModal`; also toggled via **`F1`** or **`Shift+D`**)
  - Button (non-prod only): **`TEST BRIGHTNESS: ON`** / **`TEST BRIGHTNESS: OFF`** (`data-testid="maze-sandbox-brightness-btn"`).
