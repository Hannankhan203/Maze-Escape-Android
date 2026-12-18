# Web Hazards System — Line-Numbered Integration Excerpts

All excerpts below are taken verbatim from the authoritative original Web source files (preserving original relative file paths and 1-indexed line numbers).

---

## 1. Hazard Definitions & Registry

**File:** `src/game/generation/hazardTypes.js` (lines 1–72)

```js
 7: export const HAZARD_TYPES = Object.freeze({
 8:   CEILING_COLLAPSE: 'ceiling_collapse',
 9:   ROTTEN_FURNITURE_COLLAPSE: 'rotten_furniture_collapse',
10:   FALLING_PIPES_FIXTURES: 'falling_pipes_fixtures',
11:   STEAM_PIPE_BURST: 'steam_pipe_burst',
12:   EXPOSED_ELECTRICAL_WIRING: 'exposed_electrical_wiring',
13:   COLLAPSING_FLOOR_GRATE: 'collapsing_floor_grate',
14:   WALL_COLLAPSE: 'wall_collapse',
15:   FALLING_WATER_TANK: 'falling_water_tank',
16:   FALLING_SUSPENDED_MACHINERY: 'falling_suspended_machinery',
17:   VENTILATION_DUCT_COLLAPSE: 'ventilation_duct_collapse',
18: })
...
35: export const HAZARD_STATES = Object.freeze({
36:   IDLE: 'idle',
37:   WARNING: 'warning',
38:   ACTIVE: 'active',
39:   DISABLED: 'disabled',
40: })
```

**File:** `src/game/generation/placementCoexistence.js` (fairness policy & corridor-sealing classification)
- `CORRIDOR_SEALING_HAZARD_TYPES`: `ceiling_collapse`, `rotten_furniture_collapse`, `steam_pipe_burst`, `exposed_electrical_wiring`.
- `HAZARD_FAIRNESS_POLICY`: `minHardBfsDistance: 2`, `preferredBfsDistance: 4`, `minBfsDistanceBlockingPair: 3`, `minDangerZoneGapMeters: 3.12`.

---

## 2. Procedural Generation & Placement Integration

**File:** `src/game/generation/mazeGenerator.js` (calls `placeHazardsWithReport` & attaches `maze.hazards`, `maze.hazardPlacementReport`, `maze.hazardProgression`)
- Adventure Mode delegates hazard type selection & instance counts to `resolveHazardProgressionConfig(level, seed)` / `getHazardBudgetForLevel(...)` / `selectHazardsForLevel(...)` in `src/game/mechanics/levelProgression.js` (lines 1–1285).
- Sandbox Mode passes explicit per-type counts, enabled flags, placement preferences, and `manualPlacements` to `placeHazardsWithReport(...)` in `src/game/generation/hazardPlacement.js`.

**File:** `src/game/mechanics/levelProgression.js` (isolated PRNG & scaling summary)
- PRNG stream: `hazard-selection:level:${level}:seed:${seed}`
- Distinct types by level: L1–3 = `2`, L4–6 = `3`, L7–10 = `4`, L11–14 = `5`, L15–18 = `6`, L19–22 = `7`, L23–26 = `8`, L27–30 = `9`, L31+ = `10`.
- Per-type instances: L1–9 = `2`, L10–19 = `3`, L20–29 = `4`, L30–39 = `5`, L40+ = `6` (capped at `maxTotalHazards: 60` and `maxWalkableOccupancyRatio: 0.35`).

---

## 3. Scene Initialization, Floor Cutouts & Decoy Layers

**File:** `src/game/three/MazeSceneEngine.js` (lines 701–711, 1079 — instantiating all 10 controllers & manager)

```js
 701:     this.rubbleController = new CeilingRubbleController(this)
 702:     this.furnitureController = new RottenFurnitureController(this)
 703:     this.environmentalFurnitureController = new EnvironmentalFurnitureController(this)
 704:     this.pipesController = new FallingPipesController(this)
 705:     this.steamRepairController = new SteamRepairController(this)
 706:     this.electricalWiringController = new ElectricalWiringController(this)
 707:     this.floorGrateController = new FloorGrateController(this)
 708:     this.wallCollapseController = new WallCollapseController(this)
 709:     this.waterTankController = new FallingWaterTankController(this)
 710:     this.suspendedMachineryController = new FallingSuspendedMachineryController(this)
 711:     this.ventilationDuctController = new FallingVentilationDuctController(this)
...
1079:     this.hazardManager = new HazardManager(this.scene)
```

**File:** `src/game/three/MazeSceneEngine.js` (lines 10417–10422 — `setMaze` binding)

```js
10417:     if (this.hazardManager) {
10418:       this.hazardManager.setMaze(maze, {
10419:         qualityPreset: this.graphicsConfig?.qualityPreset,
10420:       })
10421:       this._syncHazardColliders({ allowPushOut: false })
10422:     }
```

**File:** `src/game/three/buildMazeMeshes.js` (lines 170–470 & 748–975)
- Calls `resolveFloorGrateCutouts(maze, floorGrateDecoys)` to carve recessed floor/plinth pits for active & decoy floor grates.
- Builds all 9 visual decoy layers (`ceilingCollapseDecoys`, `fallingPipesDecoys`, `steamPipeDecoys`, `electricalWiringDecoys`, `floorGrateDecoys`, `wallCollapseDecoys`, `waterTankDecoys`, `suspendedMachineryDecoys`, `ventilationDuctDecoys`).

---

## 4. Per-Frame Update Loop, Triggering, Sound Attraction & Slowdown

**File:** `src/game/three/MazeSceneEngine.js` (lines 11904–11947, 12017, 12055)

```js
11904:     if (
11905:       this.hazardManager &&
11906:       !this.isGameOver &&
11907:       !this.hasWon &&
11908:       !sequenceProtected
11909:     ) {
11910:       const hazardResult = this.hazardManager.update(safeDelta, {
11911:         playerWorldPos: this._playerWorldPos,
11912:         playerGridCell: resolvePlayerGridCell(),
11913:         playerRadius: this.movementConfig?.radius ?? PLAYER_RADIUS,
11914:         playerVelocity: this._playerFrameVelocity,
11915:       })
11916:       this._syncHazardColliders({ allowPushOut: true })
11917:       if (hazardResult?.triggeredHazards?.length > 0) {
11918:         for (let i = 0; i < hazardResult.triggeredHazards.length; i += 1) {
11919:           const trigHaz = hazardResult.triggeredHazards[i]
11920:           const soundPos =
11921:             trigHaz?.dangerWorldPos || trigHaz?.getPosition?.() || this._playerWorldPos
11922:           const soundRange = Number(trigHaz?.config?.activationSoundRange) || 11.5
11923:           this.emitSound(soundPos, soundRange, 0.55)
11924:         }
11925:       }
11926:       if (hazardResult?.hazardHits?.length > 0) {
11927:         for (let i = 0; i < hazardResult.hazardHits.length; i += 1) {
11928:           const hit = hazardResult.hazardHits[i]
11929:           this.applyDamage(hit.damage, { hazardId: hit.hazardId, hazardType: hit.type })
11930:         }
11931:       }
11932:       if (hazardResult?.movementEffects) {
11933:         this.applyHazardSlowdown(
11934:           hazardResult.movementEffects.speedMultiplier,
11935:           hazardResult.movementEffects.duration
11936:         )
11937:       }
11938:     } else if (
11939:       this.hazardManager &&
11940:       !this.isGameOver &&
11941:       !this.hasWon &&
11942:       sequenceProtected
11943:     ) {
11944:       // Still advance environmental hazard visual timers while player rides elevator safely
11945:       this.hazardManager.update(safeDelta, null)
11946:       this._syncHazardColliders({ allowPushOut: false })
11947:     }
```

---

## 5. Dynamic Collider Sync & Safe Player Push-Out

**File:** `src/game/three/MazeSceneEngine.js` (lines 2151–2218)

```js
2151:   _syncHazardColliders({ allowPushOut = false } = {}) {
2152:     if (this.isDisposed || !this.hazardManager || !this._propCollisionIndex) {
2153:       return { changed: false, anyNewlyEnabled: false, pushed: false }
2154:     }
2155:     const syncRes = this.hazardManager.syncCollidersToIndex(
2156:       this._propCollisionIndex,
2157:       this._currentMaze
2158:     )
2159:     let pushed = false
2160:     if (
2161:       allowPushOut &&
2162:       syncRes.anyNewlyEnabled &&
...
2177:       const pushRes = resolveSafePushOut(
2178:         this._playerWorldPos.x,
2179:         this._playerWorldPos.z,
2180:         this._currentMaze,
2181:         {
2182:           radius: this.movementConfig.radius,
2183:           propColliders: this._propCollisionIndex,
2184:           ignoreTraversable: Boolean(this._isTraversingPipe),
2185:         }
2186:       )
```

---

## 6. Damage Handling, Warding Charm & Controller Interruption

**File:** `src/game/three/MazeSceneEngine.js` (lines 8744–8816)

```js
8744:     const wardingCount = this._activeEffects?.wardingCharmsCount || 0
8745:     if (wardingCount > 0) {
...
8754:       if (typeof this._onPlayerDamage === 'function') {
8755:         this._onPlayerDamage({
8756:           damage: dmg,
...
8760:           hazardId: meta?.hazardId || null,
8761:           hazardType: meta?.hazardType || null,
8762:           isGameOver: false,
8763:           absorbedByWardingCharm: true,
8764:         })
8765:       }
8766:       return false
8767:     }
...
8780:     if (this.furnitureController?.isActive?.()) {
8781:       this.furnitureController.interruptHandling({ immediate: true, reason: 'damage' })
8782:     }
8783:     if (this.pipesController?.isActive?.()) {
8784:       this.pipesController.interruptHandling({ immediate: true, reason: 'damage' })
8785:     }
8786:     if (this.steamRepairController?.isActive?.()) {
8787:       const activeRepairHazardId =
8788:         this.steamRepairController.getActiveHazard?.()?.id || null
8789:       const isSelfSteamTick =
8790:         Boolean(meta?.hazardId) &&
8791:         Boolean(activeRepairHazardId) &&
8792:         meta.hazardId === activeRepairHazardId &&
8793:         !meta?.enemyId
8794:       if (!isSelfSteamTick) {
8795:         this.steamRepairController.interruptRepair({ immediate: true, reason: 'damage' })
8796:       }
8797:     }
8798:     if (this.electricalWiringController?.isActive?.()) {
8799:       this.electricalWiringController.interruptNeutralize({ immediate: true, reason: 'damage' })
8800:     }
8801:     if (this.floorGrateController?.isActive?.()) {
8802:       this.floorGrateController.interruptSecure({ immediate: true, reason: 'damage' })
8803:     }
8804:     if (this.wallCollapseController?.isActive?.()) {
8805:       this.wallCollapseController.interruptClear({ immediate: true, reason: 'damage' })
8806:     }
8807:     if (this.waterTankController?.isActive?.()) {
8808:       this.waterTankController.interruptClear({ immediate: true, reason: 'damage' })
8809:     }
8810:     if (this.suspendedMachineryController?.isActive?.()) {
8811:       this.suspendedMachineryController.interruptClear({ immediate: true, reason: 'damage' })
8812:     }
8813:     if (this.ventilationDuctController?.isActive?.()) {
8814:       this.ventilationDuctController.interruptClear({ immediate: true, reason: 'damage' })
8815:     }
```

**File:** `src/game/engine/gameReducer.js` (lines 2757–2809 — `DAMAGE_PLAYER` reducer branch updates `health`, `damageTaken`, and triggers `game_over` if health reaches `0`).

---

## 7. Primary & Secondary Input Dispatch (All 10 Controllers)

**File:** `src/game/three/MazeSceneEngine.js` (lines 5191–5225, 5264–5306 — `handlePrimaryAction` Left-Click dispatch)

```js
5194:     if (this.rubbleController) {
5195:       const rubbleTarget = this.rubbleController.updateTargeting?.(options?.ndc || null)
5196:       if (rubbleTarget?.piece) {
5197:         return this.rubbleController.tryPickup(options)
5198:       }
5199:     }
5200:     if (this.furnitureController) {
5201:       const furnTarget = this.furnitureController.updateTargeting?.(options?.ndc || null)
5202:       if (furnTarget?.hazard) {
5203:         return this.furnitureController.tryStartHandling(options)
5204:       }
5205:     }
5206:     if (this.pipesController) {
5207:       const pipesTarget = this.pipesController.updateTargeting?.(options?.ndc || null)
5208:       if (pipesTarget?.hazard) {
5209:         return this.pipesController.tryGripTarget
5210:           ? this.pipesController.tryGripTarget(options)
5211:           : this.pipesController.tryStartHandling(options)
5212:       }
5213:     }
...
5264:     if (this.hazardManager && !this.hasWon) {
5265:       const hazardRes = this.hazardManager.interactWithHazard(null, {
5266:         playerWorldPos: this._playerWorldPos,
5267:         playerGridCell: this.getPlayerGridCell(),
5268:         maze: this._currentMaze,
5269:         propColliders: this._propCollisionIndex,
5270:         engine: this,
5271:         ndc: options?.ndc || null,
5272:       })
```

**File:** `src/game/three/MazeSceneEngine.js` (lines 5505–5525 — `handleSecondaryAction` Right-Click place/release)

```js
5505:     if (this.furnitureController?.isHandling?.() || this.furnitureController?.isActive?.()) {
5506:       return this.furnitureController.tryRelease()
5507:     }
5508:     if (this.pipesController?.isHandling?.() || this.pipesController?.isActive?.()) {
5509:       return this.pipesController.releasePipe
5510:         ? this.pipesController.releasePipe()
5511:         : this.pipesController.tryRelease()
5512:     }
5513:     if (this.rubbleController) {
5514:       const res = this.rubbleController.tryPlace()
5515:       if (res?.handled) return res
5516:     }
```

---

## 8. Positional Audio, Subtitles & Staged Duct Clearing Cues

**File:** `src/game/three/HorrorAudioEngine.js` (lines 4569–4620 — state-transition monitoring)

```js
4569:     // 4. Environmental hazards positional state-change cues
4570:     const hazards = context.hazards
4571:     const suppressHazardCuesForSpawn = Boolean(context.isSpawnSequenceActive)
4572:     if (hazards) {
4573:       for (const hazard of hazards) {
4574:         if (!hazard || hazard.isDisposed) continue
4575:         const prevState = this._hazardStateMap.get(hazard.id)
4576:         const nextState = hazard.state
4577:         if (
4578:           !suppressHazardCuesForSpawn &&
4579:           prevState !== undefined &&
4580:           nextState !== prevState &&
4581:           (nextState === 'warning' || nextState === 'active')
4582:         ) {
4583:           const hazardSub = this._resolveHazardSubtitle(hazard.type, nextState)
4584:           if (hazardSub) {
4585:             const hazardMaxDistance = 18
4586:             const { dest, attenuation, isSpatiallyAudible } = this._createPositionalDestination(
4587:               hazard.worldPos,
4588:               {
4589:                 maxDistance: hazardMaxDistance,
4590:                 ttlMs: 800,
4591:                 targetBus: this.hazardAudioGain || this.effectsGain,
4592:                 sendToReverb: false,
4593:               }
4594:             )
...
4601:             if (dest) {
4602:               triggerHazardCue(this.ctx, dest, this.noiseBuffer, hazard.type, nextState)
4603:             }
```

**File:** `src/game/three/audioSynthesis.js`
- `triggerHazardCue` (lines 1772–2407): procedural Web Audio warning/active cues for all 10 types.
- `triggerHazardInteractionCue` (lines 2412–2578): interaction SFX.
- `triggerDuctClearingStageCue` (lines 2579–2661): 3-stage duct clearing SFX (`brace`, `scrape_primary`, `scrape_sweep`).

---

## 9. Developer Sandbox, Minimap, Outlines, Scoring & Cloud Save Integration

- **Sandbox Config (`src/game/sandbox/sandboxConfig.js`):** `HAZARD_LABELS`, `HAZARD_DECOYS` toggle/quantity (`0–20`), per-type quantity (`0–12`, category cap `40`), placement preferences, manual grid coordinates (`ManualGridEditorModal.jsx` line 58, `DeveloperSandboxView.jsx` line 63, `SandboxDiagnosticsModal.jsx` line 7).
- **Sandbox Topology & Diagnostics (`src/game/sandbox/sandboxTopology.js`, `src/game/sandbox/sandboxDiagnostics.js`):** Validates hazard spacing, connectivity, and runtime spawn parity.
- **Minimap (`src/game/mechanics/minimap.js` lines 606–642, 1044–1070):** Renders discovered hazards as inverted orange warning triangles (slate-gray when `disabled`).
- **High-Contrast Outlines (`src/game/three/highContrastOutlines.js` lines 584–669):** Classifies hazards into `hazardStructural` (red), `hazardFloor` (amber), `hazardElectrical` (amber).
- **Scoring (`src/game/mechanics/scoring.js` lines 15–16, 293–312):** Adds `msPerHazard: 450` (capped at `18000 ms`) to par time.
- **Cloud Saves (`src/services/cloudSaveService.js` lines 239, 259; `src/game/engine/cloudSaveRestoration.js` line 13):** Explicitly does not persist hazard runtime states; regenerates deterministically from seed on load.

---

## 10. Disposal & Shared Pool Protection

**File:** `src/game/three/MazeSceneEngine.js` (lines 12274–12330)
- Disposes `this.hazardManager` and all 10 interaction controllers, nulling references cleanly.

**File:** `src/game/three/buildHazards.js` (lines 12332–12565)

```js
12547:   root.traverse((node) => {
12548:     if (node.geometry && !isSharedResource(node.geometry)) {
12549:       geos.add(node.geometry)
12550:     }
12551:     if (node.material) {
12552:       const list = Array.isArray(node.material) ? node.material : [node.material]
12553:       for (let i = 0; i < list.length; i += 1) {
12554:         const m = list[i]
12555:         if (m && !isSharedResource(m)) mats.add(m)
12556:       }
12557:     }
12558:   })
12559:
12560:   for (const geo of geos) geo?.dispose?.()
12561:   for (const mat of mats) mat?.dispose?.()
```
