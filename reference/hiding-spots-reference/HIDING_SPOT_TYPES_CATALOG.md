# Hiding Spot Types Catalog (All 8 Canonical Archetypes)

Exact, source-verified specification of every hiding spot defined in [`hidingConfig.js`](source/src/game/mechanics/hidingConfig.js), [`buildHidingSpots.js`](source/src/game/three/buildHidingSpots.js), `HidingSpotAgent.js`, `PlayerAnimator.js`, and each type's dedicated `*HidingController.js`.

All local offsets use the convention established in [`hidingConfig.js`](source/src/game/mechanics/hidingConfig.js): **local `-Z` faces the backing wall**, **local `+Z` faces into the open corridor**, and local `+X` lies to the right along the wall when looking out from the wall (`wallYaw = 0` on a north wall has `-Z` north and `+Z` south).

---

## Summary Comparison Matrix

| # | `type` Identifier | Label / Short | Enclosure | Conceal | Max Dur | Warn Ratio (Warn Window) | Trigger R | Sound Ranges (In/Out/Eject) | Damping | Close Disc. R | Flashlight Range & Rate | `playerOffsetY` / `eyeHeight` |
| :-: | :--- | :--- | :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| 1 | `metal_cupboard` | Metal Cupboard / `Locker` | `enclosed` | `1.00` | `22s` | `0.72` (`6.16s` left) | `2.35m` | `4.2 / 4.6 / 8.5m` | `0.75` | `0` | `7.5m` @ `0.45/s` | `0.08m` / `1.34m` |
| 2 | `elevated_platform` | Elevated Platform / `Platform` | `elevated` | `0.94` | `25s` | `0.75` (`6.25s` left) | `2.45m` | `4.8 / 4.8 / 8.0m` | `0.85` | `0` | `9.5m` @ `0.52/s` | `1.88m` / `0.76m` |
| 3 | `pipe_crawlspace` | Pipe Crawlspace / `Crawl` | `crouched` | `0.96` | `20s` | `0.72` (`5.60s` left) | `2.35m` | `2.9 / 3.3 / 7.5m` | `0.65` | `0` | `7.2m` @ `0.42/s` | `0.00m` / `0.72m` |
| 4 | `machinery_hiding` | Compressor Housing / `Machinery` | `enclosed` | `0.98` | `18s` | `0.70` (`5.40s` left) | `2.45m` | `2.8 / 3.4 / 8.8m` | `0.52` | `0` | `8.0m` @ `0.46/s` | `0.12m` / `1.145m` |
| 5 | `wall_alcove` | Wall Alcove / `Alcove` | `recessed` | `0.89` | `26s` | `0.78` (`5.72s` left) | `2.25m` | `1.8 / 2.0 / 6.2m` | `0.88` | `2.15m` | `9.8m` @ `0.56/s` | `0.00m` / `1.24m` |
| 6 | `heavy_industrial_curtains` | Heavy Curtains / `Curtains` | `semi_enclosed` | `0.90` | `24s` | `0.76` (`5.76s` left) | `2.35m` | `1.6 / 1.9 / 5.5m` | `0.72` | `1.85m` | `9.2m` @ `0.54/s` | `0.00m` / `1.32m` |
| 7 | `floor_hatch` | Floor Hatch Pit / `Hatch` | `enclosed` | `1.00` | `21s` | `0.72` (`5.88s` left) | `2.40m` | `4.5 / 4.8 / 8.6m` | `0.65` | `0` | `6.5m` @ `0.42/s` | `-1.24m` / `1.14m` (`fpEyeHeight: 1.39m`) |
| 8 | `storage_shelves` | Storage Racks / `Shelves` | `crouched` | `0.91` | `24s` | `0.75` (`6.00s` left) | `2.35m` | `2.5 / 2.8 / 6.8m` | `0.80` | `1.95m` | `8.8m` @ `0.50/s` | `0.00m` / `0.88m` |

---

## Type 1: `metal_cupboard` (Metal Cupboard / Locker)

1. **Exact Identifier & Display Name**:
   - Identifier: `HIDING_SPOT_TYPES.METAL_CUPBOARD` (`'metal_cupboard'`)
   - Label / Short Label: `'Metal Cupboard'` / `'Locker'`
   - Prompts: `'Hide in Metal Locker'` / `'Exit Metal Locker'`
2. **Purpose & Intended Gameplay Behavior**:
   - Full-enclosure steel industrial locker providing maximum visual concealment (`1.00`) behind louvered steel double-wing/single-hinged door panel (`locker-door-pivot`), trading enclosed safety for loud door slams if held until forced timeout (`8.5m` eject sound).
3. **How & Where It Is Spawned**:
   - Procedural wall-backed spawning via `placeHidingSpotsWithReport`; requires wall backing (`requiresWall: true`). Allowed in Sandbox manual placement.
4. **Spawn Frequency, Placement Rules & Deterministic Generation**:
   - Preferred topologies: `['straight', 'corner', 'dead_end']`.
   - Footprint: `halfWidth: 0.64m`, `halfDepthBack: 0.34m`, `halfDepthFront: 0.34m`, `wallGap: 0.04m`.
   - Selection & quantity (`levelProgression.js`): uniformly eligible from Level 1 (`ALL_HIDING_SPOT_TYPES`); 4 of 8 types are shuffled deterministically per level/seed (`hiding-selection:level:${level}:seed:${seed}`), with `2–6` instances rolled per tier (`minInstancesPerType: 2`).
5. **Geometry & Construction Details**:
   - Built in `buildMetalCupboard` (`buildHidingSpots.js`): steel base plinth (`1.26 × 0.08 × 0.66m`), back wall (`1.24 × 1.98 × 0.04m`), left & right side walls (`0.045 × 1.98 × 0.64m`), roof (`1.28 × 0.055 × 0.68m`), interior black shadow liner (`1.12 × 1.88 × 0.56m`), top shelf (`1.14 × 0.03 × 0.44m`) & garment rail, front header/threshold trim, stencil plate (`0.22 × 0.10 × 0.015m`), articulated door pivot (`locker-door-pivot` hinged at local `X = -0.585, Z = 0.31m` with louvered vents, exterior handle at `+X` edge, and glowing status strip `hiding-indicator`).
6. **Dimensions, Position, Orientation & Spatial Properties**:
   - Overall ~`1.28m` wide × `2.08m` tall × `0.68m` deep.
   - `interiorLocal: { x: 0.08, y: 0.08, z: 0.006 }`, `entryLocal: { x: 0, z: 0.85 }`.
   - Note sideways interior posture: inside locker, player torso twists slightly sideways (`bodyYaw`) to clear the `0.56m`-deep locker interior without clipping back liner or closed door.
7. **Materials, Textures, Lighting & Visual Appearance**:
   - Procedural `MeshStandardMaterial` palette: `lockerBlue` (`0x263847`), `darkSteel` (`0x28323e`), `midSteel` (`0x3b4859`), `rustedIron` (`0x453027`), `acousticDark` liner (`0x161b22`), `ochreStripe` (`0x9b7934`), and emissive `hiding-indicator` (`0x2dd4bf` teal idle, `0xf59e0b` amber warning, `0xef4444` red compromised). No raster textures or dedicated lights; casts & receives directional/point shadows (`NO_SHADOW_PART_PREFIXES` skips tiny hardware).
8. **Collision & Interaction Boundaries**:
   - OBB collider: `localX: 0, localZ: -0.02, halfW: 0.62, halfD: 0.32, blocksWhenEmpty: true`.
   - `triggerRadius: 2.35m`; `MazeSceneEngine` requires direct maze wall LOS to `entryAnchor` and checks `_getSpottedDenialInfo`.
   - `isSolidGroundSpot = true`: when occupied or transitioning (`_colliderSuppressed`), collider stays `enabled: true` with `enemyOnly: true` (`propCollision.js` blocks enemies and tall vision LOS).
9. **Player Entry & Exit Behavior**:
   - Orchestrated by [`MetalCupboardHidingController.js`](source/src/game/three/MetalCupboardHidingController.js) across phases: `ENTERING_OPEN` -> `ENTERING_STEP_IN` -> `ENTERING_CLOSE` -> `CONCEALED` -> (`EXITING_OPEN` -> `EXITING_STEP_OUT` -> `EXITING_CLOSE`, or forced `EJECT_*`).
   - Holsters Flare Gun immediately; calls `enterSpot` on completion or before lock-in; sets `cooldownSec: 0.35s` on voluntary exit (`1.1s` on forced eject).
10. **Camera Positioning & Movement Restrictions**:
    - Movement (`WASD`/Sprint) locked while entering/concealed/exiting.
    - FP eye: `eyeHeight: 1.34m` + `playerOffsetY: 0.08m` = `1.42m` world Y.
    - Look clamped to `yawHalfArc: 0.38π` (~±68.4° around outward corridor `wallYaw`), `minPitch: -0.45`, `maxPitch: 0.38`.
    - 3P uses `tpInteriorFrontView: true` (`tpViewDistance: 1.52`, `tpViewHeight: 1.32`, `tpViewSideOffset: 0.36`, `tpViewTargetHeight: 0.88`); door panel fades smoothly (`setDoorCutawayOpacity`) in 3P so the concealed player remains visible through the closed door.
11. **Enemy Detection & Interaction Behavior**:
    - `concealment: 1.0`, `closeDiscoveryRadius: 0`, `noiseDamping: 0.75`.
    - Enemies only discover a hidden player via: (a) `spottedEntering` (entered in LOS/denial bypass), (b) active flashlight inside `7.5m` (`flashlightExposureRate: 0.45/s`, `exposure >= 1.0`), (c) Revenant close proximity sense (`<= 3.8m` while patrolling/investigating or closer if `exposure` builds), or (d) hearing entry (`4.2m`), exit (`4.6m`), or forced eject (`8.5m`) noise bursts.
12. **Audio & Animation Behavior**:
    - Audio cues (`HorrorAudioEngine.onHidingInteraction` + `audioSynthesis.js` inline cues): metallic door latch/swing clunk on enter/exit, metallic thud/bang on forced eject, creaking rattle on warning. Subtitles: `'[Locker door shuts]'`, `'[Locker door creaks open]'`, `'[Stale air inside locker]'`, `'[Locker door bursts open]'`.
    - `PlayerAnimator` channel: `cupboard` (`blend, crouch, reach, pull, tuck, breath, doorAngle`) drives right-hand exterior handle pull, sideways turn, crouch tuck, and left-hand interior door pull.
13. **Gameplay Consequences & Edge Cases**:
    - `maxDurationSec: 22s`, `warningRatio: 0.72` (`15.84s` elapsed / `6.16s` left).
    - Revenant/Phantom attack during entry immediately calls `_abortAnyEnteringHidingController`. Damage while `CONCEALED` does not auto-eject unless game over triggers `reset()`.
14. **Responsible Source Files & Key Symbols**:
    - [`hidingConfig.js`](source/src/game/mechanics/hidingConfig.js) (`HIDING_SPOT_CONFIG.metal_cupboard`)
    - [`buildHidingSpots.js`](source/src/game/three/buildHidingSpots.js) (`buildMetalCupboard`, `updateMetalCupboardVisualState`)
    - [`MetalCupboardHidingController.js`](source/src/game/three/MetalCupboardHidingController.js) (`MetalCupboardHidingController`)
    - [`PlayerAnimator.js`](source/src/game/three/PlayerAnimator.js) (`cbBlend`, lines ~3120–3200, 5964–6007)

---

## Type 2: `elevated_platform` (Elevated Platform / Catwalk)

1. **Exact Identifier & Display Name**:
   - Identifier: `HIDING_SPOT_TYPES.ELEVATED_PLATFORM` (`'elevated_platform'`)
   - Label / Short Label: `'Elevated Platform'` / `'Platform'`
   - Prompts: `'Climb Elevated Platform'` / `'Climb Down Platform'`
2. **Purpose & Intended Gameplay Behavior**:
   - Vertical steel mezzanine platform (`+1.88m` deck height) reached via an overhead **ledge-grab pull-up bar** (no ladder), offering an elevated vantage where the player crouches prone/low above patrolling ground-level enemies while retaining full `360°` yaw look (`yawHalfArc: null`).
3. **How & Where It Is Spawned**:
   - Requires wall backing (`requiresWall: true`); preferred topologies: `['straight', 't_junction', 'corner']`. Excluded cleanly from ceiling hazards (`ceiling_collapse`, `falling_pipes_fixtures`, etc.) in `placementCoexistence.js`.
4. **Spawn Frequency, Placement Rules & Deterministic Generation**:
   - Footprint: `halfWidth: 0.82m`, `halfDepthBack: 0.52m`, `halfDepthFront: 0.52m`, `wallGap: 0.04m`.
   - Selection & quantity (`levelProgression.js`): uniformly eligible from Level 1 via seeded 4-of-8 shuffle (no `minLevel` gate); `minInstancesPerType: 2` per selected type.
5. **Geometry & Construction Details**:
   - Built in `buildElevatedPlatform` (`buildHidingSpots.js`): four vertical corner stanchions (`0.08 × 1.88 × 0.08m`) with floor footpads, front diagonal cross-braces, steel catwalk deck slab at `y = 1.84m` (`1.62 × 0.08 × 1.02m` top surface at `y = 1.88m`), perforated anti-slip deck plates, back & side toe-kick/guardrail bars (`y = 2.02–2.28m`), front **overhead grab bar** (`platform-grab-bar` at `y = 1.86m, z = +0.505m`), and `hiding-indicator` strip. Note: **no ladder rungs** exist in the 3D geometry.
6. **Dimensions, Position, Orientation & Spatial Properties**:
   - Overall `1.64m` wide × `2.30m` tall (railing top) × `1.04m` deep; deck surface at `y = 1.88m`.
   - `interiorLocal: { x: 0, y: 1.88, z: -0.06 }`, `entryLocal: { x: 0, z: 0.98 }`, `climbEdgeLocal: { x: 0, y: 1.86, z: 0.76 }`, `grabEdgeLocal: { x: 0, y: 1.86, z: 0.505 }`.
   - `verticalElevation: 1.88m`, `ledgeGrabHeight: 1.86m`.
7. **Materials, Textures, Lighting & Visual Appearance**:
   - `darkSteel`, `midSteel`, `rustedIron`, `copperBrass` grab bar / bolts, `ochreStripe` warning edge tape on front beam (`0x9b7934`), `rubberPad` foot pads.
8. **Collision & Interaction Boundaries**:
   - OBB collider: `localX: 0, localZ: -0.02, halfW: 0.78, halfD: 0.48, blocksWhenEmpty: true`.
   - Note: `elevated_platform` is **NOT** in `isSolidGroundSpot` in `HidingSpotAgent.js`! During `setCollidersSuppressed(true)` (while entering/concealed/exiting), `enabled` becomes `false` so its collider does not block climbing/dropping—AND `hiding_elevated_platform` is listed in `OPEN_OR_LOW_VISION_PROP_TYPES` in `propCollision.js` so its open under-frame **does not block enemy vision LOS across the corridor**.
   - `triggerRadius: 2.45m`.
9. **Player Entry & Exit Behavior**:
   - Orchestrated by [`ElevatedPlatformHidingController.js`](source/src/game/three/ElevatedPlatformHidingController.js): `ENTERING_APPROACH` -> `ENTERING_JUMP_GRAB` -> `ENTERING_PULL_UP` -> `ENTERING_MANTLE` -> `CONCEALED` -> `EXITING_DROP` -> `EXITING_LAND` (or forced eject drop).
   - `MazeSceneEngine._updatePlayerVerticalGrounding()` preserves elevated `y = 1.88` while `elevatedPlatformController.isManagingPlayerVertical()`.
10. **Camera Positioning & Movement Restrictions**:
    - Movement locked. FP eye: `playerOffsetY (1.88) + eyeHeight (0.76) = 2.64m` world height (`minPitch: -0.95` allows looking steeply down at patrolling enemies below; `maxPitch: 0.42`).
    - **Unrestricted `360°` yaw** (`yawHalfArc: null`) while concealed atop the catwalk.
    - 3P uses standard follow camera (`tpFollowDistance: 1.85`, `tpFollowHeight: 0.72`) without interior front cutaway (`tpInteriorFrontView` false).
11. **Enemy Detection & Interaction Behavior**:
    - `concealment: 0.94`, `closeDiscoveryRadius: 0`, `noiseDamping: 0.85`.
    - `EnemyAgent._checkPerception`: `elevatedSightlineDetected` check uses elevated height (`verticalElevation >= 1.2m`)—if an enemy is far enough horizontally (`dist >= 3.2m`) with clear angled LOS up to the deck while in alert/hunt states, or sees flashlight (`flashlightDetectRange: 9.5m`, rate `0.52/s`), detection builds; direct overhead ground pass-by stays harder to spot when quiet and dark.
12. **Audio & Animation Behavior**:
    - Entry/exit sound range `4.8m` (metal clank/boot thud); eject `8.0m`.
    - Subtitles: `'[Hauling up onto elevated platform]'`, `'[Dropping down from steel platform]'`, `'[Platform grating groans underfoot]'`, `'[Losing grip on elevated platform!]'`.
    - `PlayerAnimator`: closed-form **2-link sagittal analytical IK** (`L1 = 0.28m`, `L2 = 0.245m`) locking both 3D hands (`maze-player-hand-left/right`) cleanly onto `grabEdgeLocal` (`y = 1.86m, z = +0.505m`) during jump-grab, pull-up, mantle, and controlled descent!
13. **Gameplay Consequences & Edge Cases**:
    - `maxDurationSec: 25s`, `warningRatio: 0.75` (`6.25s` warning).
    - Falling off mid-abort snaps safely via `_updatePlayerVerticalGrounding` back to floor `y = 0`.
14. **Responsible Source Files & Key Symbols**:
    - [`hidingConfig.js`](source/src/game/mechanics/hidingConfig.js) (`HIDING_SPOT_CONFIG.elevated_platform`)
    - [`buildHidingSpots.js`](source/src/game/three/buildHidingSpots.js) (`buildElevatedPlatform`, `platform-grab-bar`)
    - [`ElevatedPlatformHidingController.js`](source/src/game/three/ElevatedPlatformHidingController.js)
    - [`PlayerAnimator.js`](source/src/game/three/PlayerAnimator.js) (`epBarLock`, lines ~6009–6133)

---

## Type 3: `pipe_crawlspace` (Pipe Crawlspace)

1. **Exact Identifier & Display Name**:
   - Identifier: `HIDING_SPOT_TYPES.PIPE_CRAWLSPACE` (`'pipe_crawlspace'`)
   - Label / Short Label: `'Pipe Crawlspace'` / `'Crawl'`
   - Prompts: `'Crawl Under Pipes'` / `'Exit Pipe Crawlspace'`
2. **Purpose & Intended Gameplay Behavior**:
   - Low mechanical pipe rack recess veiled by heavy strip curtains (`~1.10m` lower pipe clearance / `1.34m` header), forcing the player to crouch-sweep through vinyl curtain strips and crawl into a dark bay under pressurized pipes.
3. **How & Where It Is Spawned**:
   - Wall-backed (`requiresWall: true`); preferred topologies: `['straight', 'corner', 'dead_end']`.
4. **Spawn Frequency, Placement Rules & Deterministic Generation**:
   - Footprint: `halfWidth: 0.84m`, `halfDepthBack: 0.42m`, `halfDepthFront: 0.42m`, `wallGap: 0.04m`.
   - Selection & quantity (`levelProgression.js`): uniformly eligible from Level 1 via seeded 4-of-8 shuffle; `minInstancesPerType: 2` per selected type.
5. **Geometry & Construction Details**:
   - Built in `buildPipeCrawlspace` (`buildHidingSpots.js`): rubber floor crawl mat (`1.56 × 0.025 × 0.78m`), left & right steel A-frames/uprights (`y = 0..1.85m`), horizontal manifold pipe runs (`y = 1.15m..1.72m`) with flanged valve wheels (`copperBrass`), overhead curtain rail header at `y = 1.34m`, **5 articulated vinyl curtain strips** (`crawl-curtain-strip-*`) that sweep laterally and swing like pendulums, plus `hiding-indicator`.
6. **Dimensions, Position, Orientation & Spatial Properties**:
   - Overall `1.68m` wide × `1.85m` tall × `0.84m` deep; under-pipe crouch ceiling clearance `1.1014m`.
   - `interiorLocal: { x: 0, y: 0, z: -0.175 }`, `entryLocal: { x: 0, z: 0.95 }`.
7. **Materials, Textures, Lighting & Visual Appearance**:
   - `darkSteel`, `midSteel`, `rustedIron` overhead pipes, `copperBrass` valves, `rubberPad` crawl mat, `heavyVinyl` (`0x1b232c`, double-sided transparent when faded for 3P cutaway) strips.
8. **Collision & Interaction Boundaries**:
   - OBB collider: `localX: 0, localZ: 0, halfW: 0.80, halfD: 0.38, blocksWhenEmpty: true`.
   - `isSolidGroundSpot = true` (`enemyOnly: true` while occupied/suppressed).
   - **Vision exception**: `hiding_pipe_crawlspace` is included in `OPEN_OR_LOW_VISION_PROP_TYPES` (`propCollision.js`) so open pipe framing does not block enemy tall LOS across corridors when empty.
   - `triggerRadius: 2.35m`.
9. **Player Entry & Exit Behavior**:
   - [`PipeCrawlspaceHidingController.js`](source/src/game/three/PipeCrawlspaceHidingController.js): deep crouch -> right-arm curtain sweep -> alternating low-crawl phase inside `z = -0.175m` -> curtain closes behind player (`_openProgress = 0` when settled so lower legs stay veiled).
10. **Camera Positioning & Movement Restrictions**:
    - Movement locked. FP eye: `eyeHeight: 0.72m` (low crouched height), `yawHalfArc: 0.52π` (~±93.6°), `minPitch: -0.35`, `maxPitch: 0.34`.
    - 3P uses `tpCrawlspaceFrontView: true` (`tpViewDistance: 1.56`, `tpViewHeight: 0.96`, `tpViewSideOffset: 0.44`, `tpViewTargetHeight: 0.54`), fading curtain cutaway (`setCurtainCutawayOpacity`) so player crouch is visible inside bay.
11. **Enemy Detection & Interaction Behavior**:
    - `concealment: 0.96`, `closeDiscoveryRadius: 0`, `noiseDamping: 0.65`.
    - Flashlight detect `7.2m` at `0.42/s`. Quiet entry/exit (`2.9m / 3.3m`), loud eject hiss (`7.5m`).
12. **Audio & Animation Behavior**:
    - Subtitles: `'[Crouching beneath pipes behind curtain]'`, `'[Parting curtain and crawling clear]'`, `'[Steam pressure rising in pipes]'`, `'[Pipe valve hisses sharply]'`.
    - `PlayerAnimator`: `pcCrawlPhase`, `pcSweep`, `pcCrouch`, `pcCrawlDrive`, `pcHeadScan` with deep spine lean (`-0.74`) and alternating arm/leg crawl cycle.
13. **Gameplay Consequences & Edge Cases**:
    - `maxDurationSec: 20s`, `warningRatio: 0.72` (`5.60s` warning).
    - Overstay eject triggers sharp steam hiss (`ejectSoundRange: 7.5m`).
14. **Responsible Source Files & Key Symbols**:
    - [`hidingConfig.js`](source/src/game/mechanics/hidingConfig.js), [`buildHidingSpots.js`](source/src/game/three/buildHidingSpots.js) (`buildPipeCrawlspace`), [`PipeCrawlspaceHidingController.js`](source/src/game/three/PipeCrawlspaceHidingController.js), [`PlayerAnimator.js`](source/src/game/three/PlayerAnimator.js) (`pcBlend`)

---

## Type 4: `machinery_hiding` (Compressor Housing / Machinery)

1. **Exact Identifier & Display Name**:
   - Identifier: `HIDING_SPOT_TYPES.MACHINERY_HIDING` (`'machinery_hiding'`)
   - Label / Short Label: `'Compressor Housing'` / `'Machinery'`
   - Prompts: `'Hide Inside Machinery Bay'` / `'Exit Machinery Bay'`
2. **Purpose & Intended Gameplay Behavior**:
   - Heavy hollowed industrial compressor turbine unit with a rotating flywheel, exterior cam-latch (`y = 0.93m`), interior D-handle, and tight maintenance alcove (`0.70m × 0.72m` interior bay). Lowest `maxDurationSec` (`18s`) due to overheating turbine housing, balanced by very high concealment (`0.98`) and strong noise damping (`0.52`).
3. **How & Where It Is Spawned**:
   - Wall-backed (`requiresWall: true`); preferred topologies: `['straight', 't_junction', 'corner']`.
4. **Spawn Frequency, Placement Rules & Deterministic Generation**:
   - Footprint: `halfWidth: 0.80m`, `halfDepthBack: 0.48m`, `halfDepthFront: 0.48m`, `wallGap: 0.04m`.
   - Selection & quantity (`levelProgression.js`): uniformly eligible from Level 1 via seeded 4-of-8 shuffle (no `minLevel` gate); `minInstancesPerType: 2` per selected type.
5. **Geometry & Construction Details**:
   - Built in `buildMachineryHiding` (`buildHidingSpots.js`): left turbine engine block (`-X` side) with spinning flywheel mesh (`_flywheelAngle` rotates at `3.8 rad/s`), cooling fins, pressure gauge, manifold pipes; right-side (`+X`) hollow maintenance bay with `1.58m` high door lintel, articulated access door hinged at `hingeLocal: { x: 0.7, y: 0.87, z: 0.38 }`, exterior rotating cam-latch (`latchLocal: { x: 0.12, y: 0.93, z: 0.405 }`), interior dark acoustic liner, and `hiding-indicator`.
6. **Dimensions, Position, Orientation & Spatial Properties**:
   - Overall `1.60m` wide × `1.92m` tall × `0.96m` deep; interior bay occupies `x ∈ [0.02, 0.72], z ∈ [-0.36, 0.36]`.
   - `interiorLocal: { x: 0.38, y: 0.12, z: -0.09 }`, `entryLocal: { x: -0.04, z: 0.92 }`, `triggerRadius: 2.45m`.
7. **Materials, Textures, Lighting & Visual Appearance**:
   - `oliveMetal` (`0x2e3b34`) turbine casing, `darkSteel`, `midSteel`, `copperBrass` gauges/valves, `rustedIron` exhaust, `acousticDark` interior bay. Continuous flywheel spin visually distinguishes it even while idle.
8. **Collision & Interaction Boundaries**:
   - OBB collider: `localX: 0, localZ: 0, halfW: 0.76, halfD: 0.44, blocksWhenEmpty: true`.
   - `isSolidGroundSpot = true` (`enemyOnly: true` while occupied/suppressed; blocks tall enemy LOS in `propCollision.js`).
9. **Player Entry & Exit Behavior**:
   - [`MachineryHidingController.js`](source/src/game/three/MachineryHidingController.js): approach -> unlatch exterior cam-latch (`setExternalLatchProgress`) -> swing hatch open (`setExternalDoorOpenProgress`) -> duck below `1.58m` lintel & step into `+0.38m` offset bay -> pull interior D-handle shut & re-latch.
   - `hidePlayerMesh: true` in `hidingConfig.js`, **explicitly overridden** in `MazeSceneEngine._applyPlayerVisibilityState()` during 3P when `machineryController.isConcealed()` so the player remains visible via door cutaway transparency (`setDoorCutawayOpacity`)!
10. **Camera Positioning & Movement Restrictions**:
    - Movement locked. FP eye: `eyeHeight: 1.145m + playerOffsetY: 0.12m = 1.265m` world Y; `yawHalfArc: 0.40π` (±72°), `minPitch: -0.38`, `maxPitch: 0.32`.
    - 3P uses `tpMachineryFrontView: true` (`tpViewDistance: 1.64`, `tpViewHeight: 1.10`, `tpViewSideOffset: -0.28`, `tpViewTargetHeight: 0.68`).
11. **Enemy Detection & Interaction Behavior**:
    - `concealment: 0.98`, `closeDiscoveryRadius: 0`, `noiseDamping: 0.52` (best acoustic masking—nearby flywheel covers entry `2.8m` & exit `3.4m` sounds), `flashlightDetectRange: 8.0m` (`0.46/s`), loudest eject sound (`8.8m`).
12. **Audio & Animation Behavior**:
    - Subtitles: `'[Slipping into compressor bay]'`, `'[Stepping clear of turbine]'`, `'[Turbine housing overheating]'`, `'[Compressor vents hot steam!]'`.
    - `PlayerAnimator`: `machBlend` / `machLatchTurn` / `machRightReach` / `machTuck` locks torso forward below `1.58m` lintel and tucks arms tightly across ribs inside bay.
13. **Gameplay Consequences & Edge Cases**:
    - Shortest timer (`maxDurationSec: 18s`, warning at `12.6s` / `5.4s` left); loudest eject (`8.8m`).
14. **Responsible Source Files & Key Symbols**:
    - [`hidingConfig.js`](source/src/game/mechanics/hidingConfig.js), [`buildHidingSpots.js`](source/src/game/three/buildHidingSpots.js) (`buildMachineryHiding`), [`MachineryHidingController.js`](source/src/game/three/MachineryHidingController.js), [`MazeSceneEngine.js`](source/src/game/three/MazeSceneEngine.js) (`_applyPlayerVisibilityState`)

---

## Type 5: `wall_alcove` (Wall Alcove)

1. **Exact Identifier & Display Name**:
   - Identifier: `HIDING_SPOT_TYPES.WALL_ALCOVE` (`'wall_alcove'`)
   - Label / Short Label: `'Wall Alcove'` / `'Alcove'`
   - Prompts: `'Hide in Wall Alcove'` / `'Leave Wall Alcove'`
2. **Purpose & Intended Gameplay Behavior**:
   - Open, doorless dark structural concrete recess (`recessed`) offering the **longest duration (`26s`)**, **quietest entry/exit (`1.8m / 2.0m`)**, and **highest noise damping (`0.88`)**, offset by the **lowest concealment (`0.89`)** and a **large `2.15m` close-discovery radius** if an enemy walks right past the opening.
3. **How & Where It Is Spawned**:
   - Wall-backed (`requiresWall: true`, tight `wallGap: 0.02m`); preferred topologies: `['straight', 'corner', 't_junction']`.
4. **Spawn Frequency, Placement Rules & Deterministic Generation**:
   - Footprint: `halfWidth: 0.72m`, `halfDepthBack: 0.38m`, `halfDepthFront: 0.38m`, `wallGap: 0.02m`.
   - Selection & quantity (`levelProgression.js`): uniformly eligible from Level 1 via seeded 4-of-8 shuffle; `minInstancesPerType: 2` per selected type.
5. **Geometry & Construction Details**:
   - Built in `buildWallAlcove` (`buildHidingSpots.js`): U-shaped dark concrete shadow niche with left/right chamfered side pillars (`concreteDark` `0x222c3b`), deep acoustic shadow backing (`0x161b22`), top concrete lintel, steel corner framing angles, and subtle top edge `hiding-indicator`. No doors or curtains.
6. **Dimensions, Position, Orientation & Spatial Properties**:
   - Overall `1.44m` wide × `2.18m` tall × `0.76m` deep.
   - `interiorLocal: { x: 0, y: 0, z: -0.12 }`, `entryLocal: { x: 0, z: 0.92 }`, `triggerRadius: 2.25m` (tightest trigger radius).
7. **Materials, Textures, Lighting & Visual Appearance**:
   - Matte `concreteDark`, `acousticDark` deep interior recess, `darkSteel` reinforcement brackets. Visual silhouette relies on dark niche shadow rather than mechanical barriers.
8. **Collision & Interaction Boundaries**:
   - `colliderSpec`: `kind: 'obb', localX: 0, localZ: -0.12, halfW: 0.68, halfD: 0.24, blocksWhenEmpty: false`.
   - **`blocksWhenEmpty: false`**: `HidingSpotAgent.getColliderSpecs()` returns `[]`—players and enemies can walk unobstructed past/across the alcove edge; there is **no solid OBB collider** for wall alcoves!
9. **Player Entry & Exit Behavior**:
   - [`WallAlcoveHidingController.js`](source/src/game/three/WallAlcoveHidingController.js): fast silent step-in, 180° turn to face corridor, slight wall-press crouch (`waCrouch`), and press against back wall. No door phase makes entry/exit very fast.
10. **Camera Positioning & Movement Restrictions**:
    - Movement locked. FP eye: `eyeHeight: 1.24m`, **`fpForwardOffset: 0.11m`** (pushes FP camera slightly forward out of the alcove recess so the chest/pillars don't clip), `yawHalfArc: 0.34π` (~±61.2° narrow arc), `minPitch: -0.55`, `maxPitch: 0.48`.
    - 3P uses `tpInteriorFrontView: true` (`tpViewDistance: 1.60`, `tpViewHeight: 1.44`, `tpViewSideOffset: 0.34`, `tpViewTargetHeight: 0.96`).
11. **Enemy Detection & Interaction Behavior**:
    - `concealment: 0.89` (lowest), **`closeDiscoveryRadius: 2.15m`** (largest close-discovery threat—any enemy coming within `2.15m` spots the player cleanly unless blocked by wall LOS), `flashlightDetectRange: 9.8m` (furthest leak radius, `0.56/s`).
12. **Audio & Animation Behavior**:
    - Quietest cues: enter `1.8m`, exit `2.0m`, eject `6.2m` (boot scrape). Subtitles: `'[Pressing into dark wall alcove]'`, `'[Stepping out of wall alcove]'`, `'[Shallow alcove offers thin cover]'`, `'[Foot scrapes concrete alcove]'`.
    - `PlayerAnimator`: light crouch (`waHipL/R ~0.62`), arms braced neatly against wall (`waSettle`).
13. **Gameplay Consequences & Edge Cases**:
    - Ideal for silent evasion far from enemy pathing, fatal if an enemy patrols directly along that wall corridor within `2.15m`.
14. **Responsible Source Files & Key Symbols**:
    - [`hidingConfig.js`](source/src/game/mechanics/hidingConfig.js), [`buildHidingSpots.js`](source/src/game/three/buildHidingSpots.js) (`buildWallAlcove`), [`WallAlcoveHidingController.js`](source/src/game/three/WallAlcoveHidingController.js), [`PlayerAnimator.js`](source/src/game/three/PlayerAnimator.js) (`waBlend`)

---

## Type 6: `heavy_industrial_curtains` (Heavy Curtains)

1. **Exact Identifier & Display Name**:
   - Identifier: `HIDING_SPOT_TYPES.HEAVY_INDUSTRIAL_CURTAINS` (`'heavy_industrial_curtains'`)
   - Label / Short Label: `'Heavy Curtains'` / `'Curtains'`
   - Prompts: `'Slip Behind Curtains'` / `'Part Curtains & Exit'`
2. **Purpose & Intended Gameplay Behavior**:
   - Wide overhead-rail heavy PVC strip curtain bay (`semi_enclosed`), enabling the quietest entry/exit across all enclosed/semi-enclosed cover (`1.6m / 1.9m`, eject `5.5m`) and long `24s` occupancy, balanced by moderate `0.90` concealment and `1.85m` close discovery if an enemy passes immediately adjacent.
3. **How & Where It Is Spawned**:
   - Wall-backed (`requiresWall: true`); preferred topologies: `['straight', 'corner', 't_junction']`. Widest hiding spot (`1.88m` wide), requiring wide straight/corner wall runs.
4. **Spawn Frequency, Placement Rules & Deterministic Generation**:
   - Footprint: `halfWidth: 0.94m`, `halfDepthBack: 0.52m`, `halfDepthFront: 0.52m`, `wallGap: 0.04m`.
   - Selection & quantity (`levelProgression.js`): uniformly eligible from Level 1 via seeded 4-of-8 shuffle; `minInstancesPerType: 2` per selected type.
5. **Geometry & Construction Details**:
   - Built in `buildHeavyIndustrialCurtains` (`buildHidingSpots.js`): steel ceiling beam/gantry rail (`1.84m` wide at `y = 2.15m`) supported by left/right side stanchions (`y = 0..2.18m`), **6 thick overlapping double-sided vinyl curtain strips** hanging down to `y = 0.03m` with weighted bottom hems (`heavyVinyl`), bilateral parting pivots (`curtainSweepLeft` / `curtainSweepRight` / `curtainForwardPush` / `curtainPendulum`), and `hiding-indicator`.
6. **Dimensions, Position, Orientation & Spatial Properties**:
   - Overall `1.88m` wide × `2.22m` tall × `1.04m` deep.
   - `interiorLocal: { x: 0, y: 0, z: -0.16 }`, `entryLocal: { x: 0, z: 0.98 }`, `triggerRadius: 2.35m`.
7. **Materials, Textures, Lighting & Visual Appearance**:
   - `heavyVinyl` (`0x1b232c`, translucent fading in 3P via `setCurtainCutawayOpacity`), `darkSteel` rail & stanchions, `rustedIron` brackets. Strips sway continuously (`_swayPhase` / `_swayAmp` amplified on enter/exit & warning draft).
8. **Collision & Interaction Boundaries**:
   - `colliderSpec`: `kind: 'obb', localX: 0, localZ: -0.16, halfW: 0.88, halfD: 0.36, blocksWhenEmpty: false`.
   - **`blocksWhenEmpty: false`** (`getColliderSpecs()` returns `[]`): players walk smoothly through vinyl curtains without static collider bounce.
9. **Player Entry & Exit Behavior**:
   - [`HeavyCurtainsHidingController.js`](source/src/game/three/HeavyCurtainsHidingController.js): step up -> bilateral reach with both hands to part left & right curtain wings -> step behind drape -> curtains settle shut with lingering pendulum sway (`_openProgress = 0.14` peep gap if idle fallback runs, controller drives clean parted-to-shut sweep).
10. **Camera Positioning & Movement Restrictions**:
    - Movement locked. FP eye: `eyeHeight: 1.32m` (near standing crouch), `yawHalfArc: 0.36π` (±64.8°), `minPitch: -0.65`, `maxPitch: 0.50`.
    - 3P uses `tpInteriorFrontView: true` (`tpViewDistance: 1.65`, `tpViewHeight: 1.52`, `tpViewSideOffset: 0.36`, `tpViewTargetHeight: 1.00`) + curtain cutaway opacity fade.
11. **Enemy Detection & Interaction Behavior**:
    - `concealment: 0.90`, `closeDiscoveryRadius: 1.85m`, `noiseDamping: 0.72`, `flashlightDetectRange: 9.2m` (`0.54/s`).
    - Quietest eject noise (`5.5m`—less likely to drag cross-map patrols than lockers/machinery).
12. **Audio & Animation Behavior**:
    - Soft rustling/vinyl flap audio cues on enter/exit (`1.6m / 1.9m`) and rail clatter (`5.5m`) on eject.
    - Subtitles: `'[Heavy vinyl curtains rustle]'`, `'[Parting heavy curtains]'`, `'[Curtains sway in draft]'`, `'[Curtain rail clatters]'`.
    - `PlayerAnimator`: `hcPartBlend` lifts both shoulders forward and abducts symmetrically to part curtains (`hcSweep`), then tucks hands while keeping upright quiet stance (`hcSettle`).
13. **Gameplay Consequences & Edge Cases**:
    - `maxDurationSec: 24s`, `warningRatio: 0.76` (`5.76s` warning).
14. **Responsible Source Files & Key Symbols**:
    - [`hidingConfig.js`](source/src/game/mechanics/hidingConfig.js), [`buildHidingSpots.js`](source/src/game/three/buildHidingSpots.js) (`buildHeavyIndustrialCurtains`), [`HeavyCurtainsHidingController.js`](source/src/game/three/HeavyCurtainsHidingController.js), [`PlayerAnimator.js`](source/src/game/three/PlayerAnimator.js) (`hcBlend`)

---

## Type 7: `floor_hatch` (Floor Hatch Pit)

1. **Exact Identifier & Display Name**:
   - Identifier: `HIDING_SPOT_TYPES.FLOOR_HATCH` (`'floor_hatch'`)
   - Label / Short Label: `'Floor Hatch Pit'` / `'Hatch'`
   - Prompts: `'Descend Floor Hatch'` / `'Climb Out of Hatch'`
2. **Purpose & Intended Gameplay Behavior**:
   - Sub-floor maintenance pit sunk beneath an articulated hinged floor grate (`playerOffsetY = -1.24m`), requiring a **real `1.12m × 1.12m` physical floor cutout** (`resolveFloorHatchCutouts`) in the concrete slab & outer plinth so the player physically descends a vertical steel ladder into an underground chamber. Maximum concealment (`1.00`) and shortest flashlight detect distance (`6.5m`).
3. **How & Where It Is Spawned**:
   - Wall-backed (`requiresWall: true`, large `wallGap: 0.22m` to give floor clearance); preferred topologies: `['straight', 'dead_end', 'corner']`. Excluded cleanly from `collapsing_floor_grate` and floor hazards (`placementCoexistence.js`).
4. **Spawn Frequency, Placement Rules & Deterministic Generation**:
   - Footprint: `halfWidth: 0.64m`, `halfDepthBack: 0.64m`, `halfDepthFront: 0.64m`, `wallGap: 0.22m`, **`pitHalfW: 0.56m, pitHalfD: 0.56m`** (drives exact floor cutout rect).
   - Selection & quantity (`levelProgression.js`): uniformly eligible from Level 1 via seeded 4-of-8 shuffle (no `minLevel` gate); `minInstancesPerType: 2` per selected type.
5. **Geometry & Construction Details**:
   - Built in `buildFloorHatch` (`buildHidingSpots.js`): steel deck collar rim (`y = 0.01m`), four sunken concrete/brick pit walls extending from `y = 0` down to `y = -1.26m`, pit floor plate (`y = -1.24m`), fixed vertical steel **ladder rails & 5 rungs** mounted inside the pit wall, heavy hinged diamond-plate/grated hatch lid (`hatch-lid-pivot` swinging upward around `-Z` back hinge), and `hiding-indicator`.
   - **Floor & Plinth Cutouts**: `resolveFloorHatchCutouts` (`hidingSpotPlacement.js`) computes `[minX, maxX, minZ, maxZ]` around `worldPos` (`±0.56m`), subtracted by `buildMazeMeshes.js`, `buildEnvironment.js`, and `buildStructuralDeterioration.js` via `subtractCutoutRectsFromBoxes` (`buildElevatorShafts.js`).
6. **Dimensions, Position, Orientation & Spatial Properties**:
   - Pit opening `1.12m × 1.12m` (`1.28m × 1.28m` collar), pit depth `1.24m` below corridor floor (`y = -1.24m`).
   - `interiorLocal: { x: 0, y: -1.24, z: -0.08 }`, `entryLocal: { x: 0, z: 1.05 }`, `triggerRadius: 2.40m`.
7. **Materials, Textures, Lighting & Visual Appearance**:
   - `darkSteel` collar/lid, `midSteel` rungs, `concreteDark` pit walls, `acousticDark` pit floor, `ochreStripe` hazard trim along hatch perimeter.
8. **Collision & Interaction Boundaries**:
   - `colliderSpec`: `kind: 'obb', localX: 0, localZ: 0, halfW: 0.60, halfD: 0.60, blocksWhenEmpty: false`.
   - **`blocksWhenEmpty: false`**: when closed (`openProgress = 0`), the closed grate supports foot traffic across the top; `FloorHatchHidingController` overrides lid swing during descent/climb.
9. **Player Entry & Exit Behavior**:
   - [`FloorHatchHidingController.js`](source/src/game/three/FloorHatchHidingController.js): approach -> bend & lift heavy hatch lid -> turn toward ladder -> climb down rung-by-rung (`fhLadderClimb`) to `y = -1.24m` -> lid closes to peep-slit (`0.18` open + `1.0` opaque in 1P; `0` closed + `0.28` cutaway opacity in 3P!).
   - `MazeSceneEngine._updatePlayerVerticalGrounding()` preserves sub-floor `y = -1.24` while `floorHatchController.isManagingPlayerVertical()`.
   - In 3P while concealed, `_applyPlayerVisibilityState()` keeps player mesh visible through the cutaway translucent lid.
10. **Camera Positioning & Movement Restrictions**:
    - Movement locked. FP eye: uses `fpEyeHeight: 1.39m` (`playerOffsetY (-1.24) + 1.39 = +0.15m` world Y, right at peep-slit level beneath the propped lid!); standard `eyeHeight: 1.14m` in config (`freeLookTargetHeight: 0.72`).
    - Unrestricted `360°` yaw (`yawHalfArc: null`), `minPitch: -0.35`, **`maxPitch: 0.85`** (allows looking steeply upward out of the hatch lid).
    - 3P uses follow camera (`tpFollowDistance: 1.28`, `tpFollowHeight: 1.98` overhead angle down through translucent hatch lid).
11. **Enemy Detection & Interaction Behavior**:
    - `concealment: 1.00`, `closeDiscoveryRadius: 0`, `noiseDamping: 0.65`, **`flashlightDetectRange: 6.5m`** (shortest flashlight leak range due to sub-floor pit walls, `0.42/s`).
    - Entry/exit sound (`4.5m / 4.8m`), eject lid slam (`8.6m`).
12. **Audio & Animation Behavior**:
    - Metallic hatch clank/scrape cues. Subtitles: `'[Heavy floor hatch clanks shut]'`, `'[Lifting floor hatch lid]'`, `'[Damp fumes filling maintenance pit]'`, `'[Hatch lid slams upward]'`.
    - `PlayerAnimator`: `fhLadderClimb` alternating rung reach + leg step (`fhLadderStep`), plus deep compact pit crouch tuck (`fhTuck`) keeping knees/head clear inside `1.12m × 1.12m × 1.24m` pit.
13. **Gameplay Consequences & Edge Cases**:
    - `maxDurationSec: 21s`, `warningRatio: 0.72` (`5.88s` warning).
    - **Note**: In `MazeSceneEngine.syncPlayerVisibility()` (line 6471), Floor Hatch cutaway checks `this.cameraRig?.getMode?.() === CAMERA_MODES.THIRD_PERSON` rather than `_getEffectiveThirdPersonPresentation()`, meaning mid-handoff 1P-to-3P transitions check raw camera mode.
14. **Responsible Source Files & Key Symbols**:
    - [`hidingConfig.js`](source/src/game/mechanics/hidingConfig.js), [`hidingSpotPlacement.js`](source/src/game/generation/hidingSpotPlacement.js) (`resolveFloorHatchCutouts`), [`buildElevatorShafts.js`](source/src/game/three/buildElevatorShafts.js) (`subtractCutoutRectsFromBoxes`), [`buildHidingSpots.js`](source/src/game/three/buildHidingSpots.js) (`buildFloorHatch`), [`FloorHatchHidingController.js`](source/src/game/three/FloorHatchHidingController.js), [`PlayerAnimator.js`](source/src/game/three/PlayerAnimator.js) (`fhBlend`)

---

## Type 8: `storage_shelves` (Storage Racks)

1. **Exact Identifier & Display Name**:
   - Identifier: `HIDING_SPOT_TYPES.STORAGE_SHELVES` (`'storage_shelves'`)
   - Label / Short Label: `'Storage Racks'` / `'Shelves'`
   - Prompts: `'Duck Behind Storage Racks'` / `'Step Out From Racks'`
2. **Purpose & Intended Gameplay Behavior**:
   - Industrial pallet/shelving rack stocked with wooden crates and hung with a camouflage tarpaulin flap (`door`-equivalent pivot), where the player parts the front tarp flap and ducks beneath the `1.355m` middle shelf deck behind stacked crates. Offers strong acoustic damping (`0.80`) and long `24s` duration, with `1.95m` close-discovery risk if an enemy inspects beside the open rack sides.
3. **How & Where It Is Spawned**:
   - Wall-backed (`requiresWall: true`); preferred topologies: `['straight', 'corner', 'dead_end']`.
4. **Spawn Frequency, Placement Rules & Deterministic Generation**:
   - Footprint: `halfWidth: 0.84m`, `halfDepthBack: 0.40m`, `halfDepthFront: 0.40m`, `wallGap: 0.04m`.
   - Selection & quantity (`levelProgression.js`): uniformly eligible from Level 1 via seeded 4-of-8 shuffle; `minInstancesPerType: 2` per selected type.
5. **Geometry & Construction Details**:
   - Built in `buildStorageShelves` (`buildHidingSpots.js`): 4 vertical steel uprights (`1.68m` wide × `2.10m` tall × `0.80m` deep), bottom/middle (`y = 1.355m` underside clearance)/top heavy-gauge steel shelf decks, stacked `timberCrate` boxes (`0x4b392b`) and toolboxes on upper/side bays leaving a hollow lower-center crawl gap (`x ≈ -0.02, z ≈ -0.06`), front draped `canvasTarp` flap (`0x2d352e`) hinged at middle deck edge (driven via `openProgress` / `doorCutawayOpacity` in `HidingSpotAgent`), plus `hiding-indicator`.
6. **Dimensions, Position, Orientation & Spatial Properties**:
   - Overall `1.68m` wide × `2.10m` tall × `0.80m` deep; mid-shelf clearance `1.355m`, bay interior `Z ∈ [-0.44, +0.3675]`.
   - `interiorLocal: { x: -0.02, y: 0, z: -0.06 }`, `entryLocal: { x: 0, z: 0.94 }`, `triggerRadius: 2.35m`.
7. **Materials, Textures, Lighting & Visual Appearance**:
   - `midSteel` uprights, `rustedIron` braces, `timberCrate` stacked crates, `canvasTarp` (`0x2d352e`, translucent fade in 3P cutaway), `ochreStripe` safety stripe.
8. **Collision & Interaction Boundaries**:
   - OBB collider: `localX: 0, localZ: -0.04, halfW: 0.80, halfD: 0.34, blocksWhenEmpty: true`.
   - `isSolidGroundSpot = true`: stays `enabled: true` (`enemyOnly: true` when occupied/suppressed); blocks tall enemy LOS in `propCollision.js`.
9. **Player Entry & Exit Behavior**:
   - [`StorageShelvesHidingController.js`](source/src/game/three/StorageShelvesHidingController.js): crouch-brace -> right-hand tarpaulin flap sweep -> angle shoulders sideways (`ssShoulderAngle`) to slip cleanly past crates -> duck tucked behind tarp & crates (`interiorLocal`), closing tarp behind player.
10. **Camera Positioning & Movement Restrictions**:
    - Movement locked. FP eye: `eyeHeight: 0.88m` (deep crouch below `1.355m` shelf deck), `yawHalfArc: 0.56π` (~±100.8° wide side-to-side peering), `minPitch: -0.38`, `maxPitch: 0.38`.
    - 3P uses `tpStorageShelvesFrontView: true` (`tpViewDistance: 1.66`, `tpViewHeight: 1.14`, `tpViewSideOffset: 0.40`, `tpViewTargetHeight: 0.64`) + tarp cutaway opacity fade (`setDoorCutawayOpacity`).
11. **Enemy Detection & Interaction Behavior**:
    - `concealment: 0.91`, `closeDiscoveryRadius: 1.95m`, `noiseDamping: 0.80`, `flashlightDetectRange: 8.8m` (`0.50/s`).
12. **Audio & Animation Behavior**:
    - Canvas/wood/rack clatter cues (`2.5m` enter, `2.8m` exit, `6.8m` eject).
    - Subtitles: `'[Slipping behind storage crates]'`, `'[Emerging from storage racks]'`, `'[Loose crate shifts on rack]'`, `'[Metal shelf rattles loudly]'`.
    - `PlayerAnimator`: `ssShoulderAngle` twists torso sideways into gap while folding shoulders/elbows tight (`ssTuck`) under the `1.355m` shelf deck.
13. **Gameplay Consequences & Edge Cases**:
    - `maxDurationSec: 24s`, `warningRatio: 0.75` (`6.00s` warning).
14. **Responsible Source Files & Key Symbols**:
    - [`hidingConfig.js`](source/src/game/mechanics/hidingConfig.js), [`buildHidingSpots.js`](source/src/game/three/buildHidingSpots.js) (`buildStorageShelves`), [`StorageShelvesHidingController.js`](source/src/game/three/StorageShelvesHidingController.js), [`PlayerAnimator.js`](source/src/game/three/PlayerAnimator.js) (`ssBlend`)
