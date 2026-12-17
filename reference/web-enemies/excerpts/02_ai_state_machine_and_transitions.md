# Excerpt 02: AI State Machine, Stun/Veil Overrides & Lifecycle Updates

Verbatim line-numbered excerpts for `ENEMY_STATES`, state construction, stun/recovery transitions, suspicion accumulation, chase/search/investigate persistence, Phantom-specific sound/search reactions, and the full `EnemyAgent.update()` state machine.

## ENEMY_STATES Enum & Archetype Vertical Thresholds
- **Original Source**: `src/game/three/EnemyAgent.js`
- **Reference Copy**: `reference/web-enemies/shared/EnemyAgent.js`
- **Line Span**: `L35-L67`
- **Notes**: Canonical AI states and vertical awareness threshold.

```javascript
L35: export const TIME_FRAGMENT_RADIUS_TILES = 8
L36: export const TIME_FRAGMENT_SPEED_MULTIPLIER = 0.5
L37: export const WATCHERS_EYE_RADIUS_TILES = 10
L38: export const ECHO_PULSE_RADIUS_TILES = 6
L39: export const ECHO_PULSE_STUN_DURATION_SEC = 2.0
L40: export const VERTICAL_AWARENESS_THRESHOLD = 1.15
L41: 
L42: export const ENEMY_STATES = {
L43:   IDLE: 'idle',
L44:   PATROL: 'patrol',
L45:   INVESTIGATE: 'investigate',
L46:   CHASE: 'chase',
L47:   SEARCH: 'search',
L48:   ATTACK: 'attack',
L49:   INCAPACITATED: 'incapacitated',
L50: }
L51: 
L52: export const DEFAULT_ENEMY_CONFIG = ENEMY_ARCHETYPES[ENEMY_TYPES.WRAITH]
L53: 
L54: function clampUnit(value) {
L55:   return value < 0 ? 0 : value > 1 ? 1 : value
L56: }
L57: 
L58: function smoothstep01(t) {
L59:   const c = clampUnit(t)
L60:   return c * c * (3 - 2 * c)
L61: }
L62: 
L63: function snapOut01(t, power = 2.2) {
L64:   const c = clampUnit(t)
L65:   return 1 - Math.pow(1 - c, power)
L66: }
L67: 
```

## EnemyAgent Constructor & State Initialization
- **Original Source**: `src/game/three/EnemyAgent.js`
- **Reference Copy**: `reference/web-enemies/shared/EnemyAgent.js`
- **Line Span**: `L1182-L1365`
- **Notes**: Per-instance AI, perception, attack variation, stun, incapacitation, and visual animation fields.

```javascript
L1182: export class EnemyAgent {
L1183:   constructor(id = 'wraith-1', options = {}) {
L1184:     this.id = id
L1185:     this.isDisposed = false
L1186:     this.type = normalizeEnemyType(options?.type || options?.archetype)
L1187:     this._configOverrides =
L1188:       options?.config && typeof options.config === 'object'
L1189:         ? { ...options.config }
L1190:         : null
L1191:     const level = Number(options?.level ?? options?.maze?.level ?? 1)
L1192:     const enemyConfig =
L1193:       options?.enemyConfig ??
L1194:       options?.maze?.enemyConfig ??
L1195:       options?.config ??
L1196:       null
L1197:     const archetypeConfig = getEnemyArchetypeConfig(this.type, level, enemyConfig)
L1198:     this.config = {
L1199:       ...archetypeConfig,
L1200:       ...(this._configOverrides || {}),
L1201:     }
L1202: 
L1203:     this.maze = options?.maze || null
L1204:     this.spawnCell = options?.spawnCell ? { ...options.spawnCell } : null
L1205:     this.isManual = Boolean(options?.isManual || options?.placementOrigin === 'manual')
L1206:     this.placementOrigin = options?.placementOrigin || (this.isManual ? 'manual' : 'automatic')
L1207:     this.manualId = options?.manualId || null
L1208:     this.placementPreference = options?.placementPreference || 'auto'
L1209:     this.state = ENEMY_STATES.PATROL
L1210:     this.worldPos = { x: 0, y: 0, z: 0 }
L1211:     this.yaw = Number.isFinite(options?.yaw) ? options.yaw : 0
L1212: 
L1213:     // Navigation and pathing
L1214:     this.patrolRoute = Array.isArray(options?.patrolRoute)
L1215:       ? [...options.patrolRoute]
L1216:       : []
L1217:     this.currentPatrolIndex = 0
L1218:     this.currentPathWaypoints = [] // array of { x, z }
L1219:     this.currentPathIndex = 0
L1220:     this.targetGridCell = null
L1221:     this.repathCooldown = 0
L1222:     this._repathSlot = Number.isInteger(options?.repathSlot) ? Math.max(0, options.repathSlot) : 0
L1223:     this._repathSlotCount = Number.isInteger(options?.repathSlotCount)
L1224:       ? Math.max(1, options.repathSlotCount)
L1225:       : 1
L1226:     this._needsImmediateRepath = false
L1227:     this._deferredRepathFrames = 0
L1228:     this._chaseStuckCount = 0
L1229:     this._stuckTimer = 0
L1230:     this._stuckRecoveryTimer = 0
L1231:     this._lastWorldPos = { x: this.worldPos.x, z: this.worldPos.z }
L1232:     this._stuckAnchorPos = { x: this.worldPos.x, z: this.worldPos.z }
L1233:     this._stuckAnchorTimer = 0
L1234:     this._avoidanceSide = 0
L1235:     this._avoidanceSideTimer = 0
L1236:     this._avoidanceBlockedTimer = 0
L1237:     this._hadChaseSightLastFrame = false
L1238:     this._failedNavAttempts = 0
L1239:     this.isMovingThisFrame = false
L1240:     this._hasLiveUpdate = false
L1241:     this._postAttackThreatTimer = 0
L1242:     this._postExitThreatTimer = 0
L1243:     this._lastHeardWorldPos = null
L1244:     this._lastInvestigatedSoundEvent = null
L1245:     this._lastInvestigatedSoundKey = null
L1246:     this._initialYaw = this.yaw
L1247:     this._initialSpawnPos = { x: this.worldPos.x, y: this.worldPos.y, z: this.worldPos.z }
L1248: 
L1249:     // Perception & AI state timers
L1250:     this.awareness = 0
L1251:     this.idleTimer = 0
L1252:     this.searchTimer = 0
L1253:     this.loseSightTimer = 0
L1254:     this.lastKnownPlayerPos = null
L1255:     this.lastKnownPlayerCell = null
L1256:     this.investigateTarget = null
L1257:     this.stridePhase = 0
L1258:     this.hoverPhase = 0
L1259: 
L1260:     // Combat & Attack state
L1261:     this.attackTimer = 0
L1262:     this.attackCooldownTimer = 0
L1263:     this.hasDealtDamageInAttack = false
L1264: 
L1265:     // Phase 4 collectible effect states (Time Fragment, Watcher's Eye, Echo Pulse)
L1266:     this.isTimeSlowed = false
L1267:     this.speedMultiplier = 1.0
L1268:     this.isWatchersEyeRevealed = false
L1269:     this.isStunned = false
L1270:     this.stunTimer = 0
L1271:     this._preStunState = null
L1272:     this._lastStunEventId = null
L1273: 
L1274:     // Flare Gun incapacitation state (authoritative, non-stacking)
L1275:     this.incapacitationTimer = 0
L1276:     this.incapacitationDuration = 0
L1277:     this._incapElapsed = 0
L1278: 
L1279:     // Runtime visual & accessibility settings + zero-allocation attack transition cache
L1280:     this._particlesEnabled =
L1281:       typeof options?.particlesEnabled === 'boolean' ? options.particlesEnabled : true
L1282:     this._reducedMotion = Boolean(options?.reducedMotion)
L1283:     this._spectralTime = 0
L1284:     this._alertBoost = 0
L1285:     this._attackRandom =
L1286:       typeof options?.attackRandom === 'function' ? options.attackRandom : Math.random
L1287:     this._activeAttackVariation = null
L1288:     this._lastAttackVariation = null
L1289:     this._attackPoseScratch = createEmptyAttackPoseScratch()
L1290:     this._attackStartPose = {
L1291:       ...createEmptyAttackPoseScratch(),
L1292:       upperY: 0,
L1293:     }
L1294:     this._incapStartPose = {
L1295:       ...createEmptyAttackPoseScratch(),
L1296:       upperY: 0,
L1297:       lLegY: 0,
L1298:       rLegY: 0,
L1299:     }
L1300: 
L1301:     // Procedural 3D Mesh
L1302:     this.mesh = buildEnemy({
L1303:       id: this.id,
L1304:       type: this.type,
L1305:       maze: this.maze,
L1306:       spawnCell: options?.spawnCell,
L1307:       position: options?.position,
L1308:       yaw: this.yaw,
L1309:       sensorLightEnabled: options?.sensorLightEnabled,
L1310:       config: options?.modelConfig,
L1311:     })
L1312: 
L1313:     if (this.mesh) {
L1314:       this.worldPos.x = this.mesh.position.x
L1315:       this.worldPos.y = this.mesh.position.y
L1316:       this.worldPos.z = this.mesh.position.z
L1317:     }
L1318:     this._initialSpawnPos = { x: this.worldPos.x, y: this.worldPos.y, z: this.worldPos.z }
L1319:     this._lastWorldPos = { x: this.worldPos.x, z: this.worldPos.z }
L1320:     this._stuckAnchorPos = { x: this.worldPos.x, z: this.worldPos.z }
L1321:     if (!this.spawnCell && this.maze) {
L1322:       const curCell = this.getGridCell()
L1323:       if (curCell) {
L1324:         this.spawnCell = { ...curCell }
L1325:       }
L1326:     }
L1327: 
L1328:     this._applyRuntimeVisualSettings()
L1329:     this._captureAttackStartPose()
L1330: 
L1331:     if (this.maze && this.patrolRoute.length === 0) {
L1332:       const curCell = this.getGridCell()
L1333:       this.patrolRoute = generateDefaultPatrolRoute(this.maze, curCell)
L1334:     }
L1335:   }
L1336: 
L1337:   _applyRuntimeVisualSettings() {
L1338:     const rig = this.mesh?.userData?.rig
L1339:     if (!rig) return
L1340:     if (rig.particleInner) {
L1341:       rig.particleInner.visible = Boolean(this._particlesEnabled)
L1342:     }
L1343:     if (rig.particleOuter) {
L1344:       rig.particleOuter.visible = Boolean(this._particlesEnabled)
L1345:     }
L1346:     if (rig.particleUniforms?.uMotionScale) {
L1347:       rig.particleUniforms.uMotionScale.value = this._reducedMotion ? 0.3 : 1.0
L1348:     }
L1349:   }
L1350: 
L1351:   setParticlesEnabled(enabled) {
L1352:     this._particlesEnabled = Boolean(enabled)
L1353:     this._applyRuntimeVisualSettings()
L1354:   }
L1355: 
L1356:   setReducedMotion(enabled) {
L1357:     this._reducedMotion = Boolean(enabled)
L1358:     this._applyRuntimeVisualSettings()
L1359:   }
L1360: 
L1361:   getType() {
L1362:     return this.type
L1363:   }
L1364: 
L1365:   getMesh() {
```

## Public Query Getters, Patrol Anchor Selection & State Reset
- **Original Source**: `src/game/three/EnemyAgent.js`
- **Reference Copy**: `reference/web-enemies/shared/EnemyAgent.js`
- **Line Span**: `L2470-L2631`
- **Notes**: Exposes snapshot, type, patrol index selection, and reset().

```javascript
L2470:   /**
L2471:    * Restores the agent to a clean initial gameplay state (spawn position, PATROL state,
L2472:    * zeroed awareness/targets/paths/timers/temporary effects, and rest rig pose) without
L2473:    * disposing shared geometry or materials.
L2474:    */
L2475:   resetState() {
L2476:     if (this.isDisposed) return
L2477:     const targetYaw = Number.isFinite(this._initialYaw) ? this._initialYaw : 0
L2478:     if (
L2479:       this.maze &&
L2480:       this.spawnCell &&
L2481:       Number.isInteger(this.spawnCell.row) &&
L2482:       Number.isInteger(this.spawnCell.col)
L2483:     ) {
L2484:       this.setGridPosition(this.spawnCell.row, this.spawnCell.col, { yaw: targetYaw })
L2485:     } else if (this._initialSpawnPos) {
L2486:       this.setPosition(
L2487:         this._initialSpawnPos.x,
L2488:         this._initialSpawnPos.y,
L2489:         this._initialSpawnPos.z,
L2490:         targetYaw
L2491:       )
L2492:     } else {
L2493:       this.yaw = targetYaw
L2494:       if (this.mesh) {
L2495:         this.mesh.rotation.y = this.yaw
L2496:       }
L2497:     }
L2498: 
L2499:     this.state = ENEMY_STATES.PATROL
L2500:     this.awareness = 0
L2501:     this.idleTimer = 0
L2502:     this.searchTimer = 0
L2503:     this.loseSightTimer = 0
L2504:     this.lastKnownPlayerPos = null
L2505:     this.lastKnownPlayerCell = null
L2506:     this.investigateTarget = null
L2507:     this.currentPathWaypoints = []
L2508:     this.currentPathIndex = 0
L2509:     this.currentPatrolIndex = 0
L2510:     this.targetGridCell = null
L2511:     this.repathCooldown = 0
L2512:     this._hasLiveUpdate = false
L2513:     this.stridePhase = 0
L2514:     this.hoverPhase = 0
L2515:     this.resetAttackState()
L2516:     this.state = ENEMY_STATES.PATROL
L2517:     this._lastWorldPos = { x: this.worldPos.x, z: this.worldPos.z }
L2518:     this._stuckAnchorPos = { x: this.worldPos.x, z: this.worldPos.z }
L2519:     if (this.mesh) {
L2520:       updateEnemyVisualState(this.mesh, this.state, { stunned: false, slowed: false })
L2521:     }
L2522:   }
L2523: 
L2524:   setRepathStagger(slot = 0, slotCount = 1) {
L2525:     this._repathSlot = Number.isInteger(slot) ? Math.max(0, slot) : 0
L2526:     this._repathSlotCount = Number.isInteger(slotCount) ? Math.max(1, slotCount) : 1
L2527:   }
L2528: 
L2529:   _getChaseRepathInterval() {
L2530:     if (this._repathSlotCount <= 1) {
L2531:       return 0.35
L2532:     }
L2533:     return 0.29 + (this._repathSlot % 8) * 0.0175
L2534:   }
L2535: 
L2536:   setMaze(maze, options = {}) {
L2537:     this.maze = maze || null
L2538:     if (options?.config && typeof options.config === 'object') {
L2539:       this._configOverrides = { ...options.config }
L2540:     }
L2541:     const level = Number(options?.level ?? maze?.level ?? 1)
L2542:     const enemyConfig = options?.enemyConfig ?? maze?.enemyConfig ?? null
L2543:     this.config = {
L2544:       ...getEnemyArchetypeConfig(this.type, level, enemyConfig),
L2545:       ...(this._configOverrides || {}),
L2546:     }
L2547:     this.currentPathWaypoints = []
L2548:     this.currentPathIndex = 0
L2549:     this.targetGridCell = null
L2550:     this.repathCooldown = 0
L2551:     this._needsImmediateRepath = false
L2552:     this._deferredRepathFrames = 0
L2553:     this._chaseStuckCount = 0
L2554:     this.awareness = 0
L2555:     this.idleTimer = 0
L2556:     this.searchTimer = 0
L2557:     this.loseSightTimer = 0
L2558:     this.lastKnownPlayerPos = null
L2559:     this.lastKnownPlayerCell = null
L2560:     this.investigateTarget = null
L2561:     this.resetAttackState()
L2562:     this.state = ENEMY_STATES.PATROL
L2563: 
L2564:     if (maze) {
L2565:       if (options?.spawnCell) {
L2566:         this.spawnCell = { ...options.spawnCell }
L2567:         this.setGridPosition(options.spawnCell.row, options.spawnCell.col)
L2568:       } else {
L2569:         const curCell = this.getGridCell()
L2570:         if (curCell) {
L2571:           this.spawnCell = { ...curCell }
L2572:         }
L2573:       }
L2574:       this._initialSpawnPos = { x: this.worldPos.x, y: this.worldPos.y, z: this.worldPos.z }
L2575:       this._initialYaw = this.yaw
L2576:       this._lastWorldPos = { x: this.worldPos.x, z: this.worldPos.z }
L2577:       this._stuckAnchorPos = { x: this.worldPos.x, z: this.worldPos.z }
L2578:       this.patrolRoute = options?.patrolRoute || generateDefaultPatrolRoute(maze, this.getGridCell())
L2579:       this.currentPatrolIndex = 0
L2580:     }
L2581:   }
L2582: 
L2583:   setPosition(x, y = 0, z = 0, yaw = undefined) {
L2584:     if (this.isDisposed) return
L2585:     this.worldPos.x = Number.isFinite(x) ? x : this.worldPos.x
L2586:     this.worldPos.y = Number.isFinite(y) ? y : this.worldPos.y
L2587:     this.worldPos.z = Number.isFinite(z) ? z : this.worldPos.z
L2588: 
L2589:     if (Number.isFinite(yaw)) {
L2590:       this.yaw = yaw
L2591:     }
L2592: 
L2593:     if (this.mesh) {
L2594:       this.mesh.position.set(this.worldPos.x, this.worldPos.y, this.worldPos.z)
L2595:       this.mesh.rotation.y = this.yaw
L2596:     }
L2597:   }
L2598: 
L2599:   setGridPosition(row, col, options = {}) {
L2600:     if (!this.maze) return
L2601:     const pos = gridToWorld(row, col, this.maze)
L2602:     if (pos) {
L2603:       this.setPosition(pos.x, 0, pos.z, options?.yaw)
L2604:     }
L2605:   }
L2606: 
L2607:   setPatrolRoute(route) {
L2608:     if (Array.isArray(route) && route.length > 0) {
L2609:       this.patrolRoute = [...route]
L2610:       this.currentPatrolIndex = 0
L2611:       this.currentPathWaypoints = []
L2612:       this.currentPathIndex = 0
L2613:     }
L2614:   }
L2615: 
L2616:   _rotateTowardWorldPos(targetX, targetZ, turnRate, delta) {
L2617:     const dx = targetX - this.worldPos.x
L2618:     const dz = targetZ - this.worldPos.z
L2619:     if (Math.hypot(dx, dz) <= 1e-4) return 0
L2620:     const targetYaw = Math.atan2(-dx, -dz)
L2621:     let diff = targetYaw - this.yaw
L2622:     while (diff > Math.PI) diff -= Math.PI * 2
L2623:     while (diff < -Math.PI) diff += Math.PI * 2
L2624:     const turnAlpha = 1 - Math.exp(-Math.max(0.5, turnRate) * Math.max(0, delta))
L2625:     this.yaw += diff * turnAlpha
L2626:     if (this.mesh) {
L2627:       this.mesh.rotation.y = this.yaw
L2628:     }
L2629:     return diff
L2630:   }
L2631: 
```

## Complete EnemyAgent.update() & AI State Transitions
- **Original Source**: `src/game/three/EnemyAgent.js`
- **Reference Copy**: `reference/web-enemies/shared/EnemyAgent.js`
- **Line Span**: `L5420-L6788`
- **Notes**: Full per-frame update: incapacitation tick, stun handling, perception update, IDLE/PATROL/INVESTIGATE/SEARCH/CHASE/ATTACK transitions, movement, audio triggers, and animations.

```javascript
L5420:   /**
L5421:    * Main per-frame AI update loop. Handles states, transitions, perception, navigation, and attacks.
L5422:    */
L5423:   update(delta = 0, playerContext = null, runtimeOptions = null) {
L5424:     if (this.isDisposed || !this.maze || !Number.isFinite(delta) || delta <= 0) {
L5425:       return null
L5426:     }
L5427: 
L5428:     if (runtimeOptions) {
L5429:       if (
L5430:         typeof runtimeOptions.particlesEnabled === 'boolean' &&
L5431:         runtimeOptions.particlesEnabled !== this._particlesEnabled
L5432:       ) {
L5433:         this.setParticlesEnabled(runtimeOptions.particlesEnabled)
L5434:       }
L5435:       if (
L5436:         typeof runtimeOptions.reducedMotion === 'boolean' &&
L5437:         runtimeOptions.reducedMotion !== this._reducedMotion
L5438:       ) {
L5439:         this.setReducedMotion(runtimeOptions.reducedMotion)
L5440:       }
L5441:     }
L5442: 
L5443:     let distToPlayer = Infinity
L5444:     if (playerContext?.playerWorldPos) {
L5445:       const dx = playerContext.playerWorldPos.x - this.worldPos.x
L5446:       const dz = playerContext.playerWorldPos.z - this.worldPos.z
L5447:       distToPlayer = Math.hypot(dx, dz)
L5448:     }
L5449: 
L5450:     const activeEffects = playerContext?.activeEffects || null
L5451:     const timeFragmentSlowed =
L5452:       Boolean(playerContext?.playerWorldPos) &&
L5453:       (activeEffects?.timeFragmentRemainingMs || 0) > 0 &&
L5454:       distToPlayer <= TIME_FRAGMENT_RADIUS_TILES * CELL_SIZE
L5455:     this.isTimeSlowed = timeFragmentSlowed
L5456:     this.speedMultiplier = timeFragmentSlowed ? TIME_FRAGMENT_SPEED_MULTIPLIER : 1.0
L5457:     const attackTimeScale = this.isTimeSlowed ? Math.max(0.25, this.speedMultiplier) : 1.0
L5458:     const scaledDelta = delta * attackTimeScale
L5459: 
L5460:     this._hasLiveUpdate = true
L5461:     this.isMovingThisFrame = false
L5462: 
L5463:     const watchersEyeRevealedEarly =
L5464:       Boolean(playerContext?.playerWorldPos) &&
L5465:       (activeEffects?.watchersEyeRemainingMs || 0) > 0 &&
L5466:       distToPlayer <= WATCHERS_EYE_RADIUS_TILES * CELL_SIZE
L5467: 
L5468:     if (this.state === ENEMY_STATES.INCAPACITATED) {
L5469:       this.setWatchersEyeReveal(watchersEyeRevealedEarly, this._spectralTime)
L5470:       this.awareness = 0
L5471:       this.loseSightTimer = 0
L5472:       this.isStunned = false
L5473:       this.stunTimer = 0
L5474:       this.incapacitationTimer = Math.max(0, this.incapacitationTimer - delta)
L5475:       this._incapElapsed += delta
L5476: 
L5477:       if (this.incapacitationTimer <= 0) {
L5478:         this._recoverFromIncapacitation()
L5479:         return {
L5480:           attackHit: null,
L5481:           state: this.state,
L5482:           enemyType: this.type,
L5483:           worldPos: { ...this.worldPos },
L5484:           isStunned: false,
L5485:           isIncapacitated: false,
L5486:           recoveredFromIncapacitation: true,
L5487:           isTimeSlowed: this.isTimeSlowed,
L5488:           speedMultiplier: this.speedMultiplier,
L5489:           isWatchersEyeRevealed: this.isWatchersEyeRevealed,
L5490:         }
L5491:       }
L5492: 
L5493:       this._animateIncapacitated()
L5494:       updateEnemyVisualState(this.mesh, this.state, {
L5495:         incapacitated: true,
L5496:         stunned: false,
L5497:         slowed: this.isTimeSlowed,
L5498:       })
L5499:       this._skipFarVisualArticulation = false
L5500: 
L5501:       return {
L5502:         attackHit: null,
L5503:         state: this.state,
L5504:         enemyType: this.type,
L5505:         worldPos: { ...this.worldPos },
L5506:         isStunned: false,
L5507:         isIncapacitated: true,
L5508:         incapacitationRemaining: this.incapacitationTimer,
L5509:         isTimeSlowed: this.isTimeSlowed,
L5510:         speedMultiplier: this.speedMultiplier,
L5511:         isWatchersEyeRevealed: this.isWatchersEyeRevealed,
L5512:       }
L5513:     }
L5514: 
L5515:     const motionScale = this._reducedMotion ? 0.35 : 1.0
L5516:     this.hoverPhase = (this.hoverPhase + delta * 2.1 * motionScale * attackTimeScale) % (Math.PI * 2)
L5517:     this.repathCooldown -= delta
L5518:     this.attackCooldownTimer = Math.max(0, this.attackCooldownTimer - delta * attackTimeScale)
L5519:     this._stuckRecoveryTimer = Math.max(0, this._stuckRecoveryTimer - scaledDelta)
L5520:     this._postAttackThreatTimer = Math.max(0, this._postAttackThreatTimer - scaledDelta)
L5521:     this._postExitThreatTimer = Math.max(0, this._postExitThreatTimer - scaledDelta)
L5522: 
L5523:     const disp = Math.hypot(this.worldPos.x - this._lastWorldPos.x, this.worldPos.z - this._lastWorldPos.z)
L5524:     const isMovingState =
L5525:       (this.state === ENEMY_STATES.CHASE ||
L5526:         this.state === ENEMY_STATES.INVESTIGATE ||
L5527:         this.state === ENEMY_STATES.PATROL) &&
L5528:       !this.isStunned &&
L5529:       this.stunTimer <= 0 &&
L5530:       this.state !== ENEMY_STATES.ATTACK &&
L5531:       this.state !== ENEMY_STATES.IDLE &&
L5532:       this.state !== ENEMY_STATES.SEARCH
L5533: 
L5534:     const perception = this._checkPerception(playerContext)
L5535:     if (!playerContext?.soundEvent && !perception.canHear) {
L5536:       this._lastInvestigatedSoundEvent = null
L5537:       this._lastInvestigatedSoundKey = null
L5538:     }
L5539:     const isHidden = perception.isHidden
L5540:     const ignoreCompromisedSpotId =
L5541:       perception.spotCompromised && playerContext?.hidingSpot?.spotId
L5542:         ? playerContext.hidingSpot.spotId
L5543:         : null
L5544:     const effectiveAttackRange =
L5545:       this.type === ENEMY_TYPES.REVENANT && perception.spotCompromised
L5546:         ? this.config.attackRange + 0.65
L5547:         : this.config.attackRange
L5548: 
L5549:     // Only suppress stuck detection when actively holding melee stance inside effectiveAttackRange
L5550:     // during attack cooldown with direct LOS. When outside effectiveAttackRange (trying to close
L5551:     // distance around a prop or corner for the next strike), stuck recovery must remain active.
L5552:     const isCloseCombatEngagement = Boolean(
L5553:       (this.type === ENEMY_TYPES.WRAITH ||
L5554:         this.type === ENEMY_TYPES.PHANTOM ||
L5555:         this.type === ENEMY_TYPES.REVENANT) &&
L5556:         this.state === ENEMY_STATES.CHASE &&
L5557:         (this.type !== ENEMY_TYPES.REVENANT || !isHidden) &&
L5558:         distToPlayer <= effectiveAttackRange &&
L5559:         this.attackCooldownTimer > 0 &&
L5560:         (!playerContext?.playerWorldPos ||
L5561:           ((this.type !== ENEMY_TYPES.REVENANT ||
L5562:             this._isWithinVerticalAwareness(playerContext.playerWorldPos)) &&
L5563:             checkLineOfSight(this.worldPos, playerContext.playerWorldPos, this.maze) &&
L5564:             ((this.type !== ENEMY_TYPES.PHANTOM && this.type !== ENEMY_TYPES.REVENANT) ||
L5565:               !this.maze?.propColliders ||
L5566:               hasUnobstructedPropLineOfSight(
L5567:                 this.worldPos.x,
L5568:                 this.worldPos.z,
L5569:                 playerContext.playerWorldPos.x,
L5570:                 playerContext.playerWorldPos.z,
L5571:                 this.maze.propColliders,
L5572:                 ignoreCompromisedSpotId
L5573:                   ? { ignoreOwnerId: ignoreCompromisedSpotId, includeEnemyOnly: true }
L5574:                   : { includeEnemyOnly: true }
L5575:               ))))
L5576:     )
L5577: 
L5578:     const hasActiveMovementPath =
L5579:       this.currentPathWaypoints.length > 0 &&
L5580:       this.currentPathIndex < this.currentPathWaypoints.length
L5581: 
L5582:     if (isCloseCombatEngagement) {
L5583:       this._stuckTimer = 0
L5584:       this._stuckAnchorTimer = 0
L5585:       this._stuckAnchorPos.x = this.worldPos.x
L5586:       this._stuckAnchorPos.z = this.worldPos.z
L5587:     } else if (isMovingState) {
L5588:       // Rolling net-displacement check catches oscillation/vibration that fools per-frame disp checks
L5589:       // Only runs while actively traversing a waypoint path (not while waiting at arrived target).
L5590:       let oscillatingInPlace = false
L5591:       if (hasActiveMovementPath) {
L5592:         this._stuckAnchorTimer += scaledDelta
L5593:         if (this._stuckAnchorTimer >= 0.45) {
L5594:           const netDisp = Math.hypot(
L5595:             this.worldPos.x - this._stuckAnchorPos.x,
L5596:             this.worldPos.z - this._stuckAnchorPos.z
L5597:           )
L5598:           if (netDisp < 0.22) {
L5599:             oscillatingInPlace = true
L5600:             this._stuckTimer += this._stuckAnchorTimer
L5601:             this._avoidanceSide = this._avoidanceSide !== 0 ? -this._avoidanceSide : 1
L5602:             this._avoidanceSideTimer = 0.75
L5603:             this.currentPathWaypoints = []
L5604:             this.currentPathIndex = 0
L5605:             this._needsImmediateRepath = true
L5606:             this.repathCooldown = 0
L5607:           }
L5608:           this._stuckAnchorPos.x = this.worldPos.x
L5609:           this._stuckAnchorPos.z = this.worldPos.z
L5610:           this._stuckAnchorTimer = 0
L5611:         }
L5612:       } else {
L5613:         this._stuckAnchorTimer = 0
L5614:         this._stuckAnchorPos.x = this.worldPos.x
L5615:         this._stuckAnchorPos.z = this.worldPos.z
L5616:       }
L5617: 
L5618:       if (disp < 0.04 * scaledDelta || oscillatingInPlace) {
L5619:         if (!oscillatingInPlace) {
L5620:           this._stuckTimer += scaledDelta
L5621:         }
L5622:         // Stage 1 (0.5s): Reassess target & request immediate repath
L5623:         if (this._stuckTimer >= 0.5 && this._stuckTimer < 1.0) {
L5624:           this._needsImmediateRepath = true
L5625:           this.repathCooldown = 0
L5626:         }
L5627:         // Stage 2 (1.0s): Reorient & clear stale waypoints
L5628:         else if (this._stuckTimer >= 1.0 && this._stuckTimer < 1.8) {
L5629:           this.currentPathWaypoints = []
L5630:           this.currentPathIndex = 0
L5631:           this._needsImmediateRepath = true
L5632:           this.repathCooldown = 0
L5633:         }
L5634:         // Stage 3 (1.8s): Fallback & resume alternative state
L5635:         else if (this._stuckTimer >= 1.8) {
L5636:           this._stuckTimer = 0
L5637:           this.currentPathWaypoints = []
L5638:           this.currentPathIndex = 0
L5639:           this._needsImmediateRepath = true
L5640:           this.repathCooldown = 0
L5641:           this._avoidanceSide = this._avoidanceSide !== 0 ? -this._avoidanceSide : 1
L5642:           this._avoidanceSideTimer = 0.85
L5643: 
L5644:           const isStuckHiddenPre = isHidden
L5645:           let revenantConeLOS = false
L5646:           if (
L5647:             this.type === ENEMY_TYPES.REVENANT &&
L5648:             !isStuckHiddenPre &&
L5649:             playerContext?.playerWorldPos &&
L5650:             distToPlayer <= 4.8 &&
L5651:             distToPlayer > 1e-5 &&
L5652:             this._isWithinVerticalAwareness(playerContext.playerWorldPos) &&
L5653:             this._hasClearRevenantVisionLOS(playerContext.playerWorldPos, ignoreCompromisedSpotId)
L5654:           ) {
L5655:             const lookYawPre = this._getPerceptionLookYaw()
L5656:             const fX = -Math.sin(lookYawPre)
L5657:             const fZ = -Math.cos(lookYawPre)
L5658:             const dotPre =
L5659:               (fX * (playerContext.playerWorldPos.x - this.worldPos.x) +
L5660:                 fZ * (playerContext.playerWorldPos.z - this.worldPos.z)) /
L5661:               distToPlayer
L5662:             revenantConeLOS = dotPre >= Math.cos(this.config.visionFov / 2)
L5663:           }
L5664:           const revenantVisibleClosePlayer = Boolean(
L5665:             this.type === ENEMY_TYPES.REVENANT &&
L5666:               !isStuckHiddenPre &&
L5667:               (this._canRevenantCloseSense(playerContext, distToPlayer, isStuckHiddenPre) ||
L5668:                 revenantConeLOS)
L5669:           )
L5670: 
L5671:           if (this.state === ENEMY_STATES.CHASE) {
L5672:             if (!revenantVisibleClosePlayer) {
L5673:               this.state = ENEMY_STATES.INVESTIGATE
L5674:               this.investigateTarget = this.lastKnownPlayerCell || this.getGridCell()
L5675:               this._stuckRecoveryTimer = 2.0
L5676:             }
L5677:           } else if (this.state === ENEMY_STATES.INVESTIGATE) {
L5678:             if (!revenantVisibleClosePlayer) {
L5679:               this.state = ENEMY_STATES.SEARCH
L5680:               this.searchTimer = this.config.searchDuration
L5681:             }
L5682:           } else if (this.state === ENEMY_STATES.PATROL && this.patrolRoute.length > 0) {
L5683:             this.currentPatrolIndex = (this.currentPatrolIndex + 1) % this.patrolRoute.length
L5684:           }
L5685:         }
L5686:       } else {
L5687:         this._stuckTimer = Math.max(0, this._stuckTimer - scaledDelta * 1.5)
L5688:       }
L5689:     } else {
L5690:       this._stuckTimer = 0
L5691:       this._stuckAnchorTimer = 0
L5692:       this._stuckAnchorPos.x = this.worldPos.x
L5693:       this._stuckAnchorPos.z = this.worldPos.z
L5694:     }
L5695:     this._lastWorldPos.x = this.worldPos.x
L5696:     this._lastWorldPos.z = this.worldPos.z
L5697: 
L5698:     this._skipFarVisualArticulation =
L5699:       Boolean(playerContext?.playerWorldPos) &&
L5700:       distToPlayer > 34 &&
L5701:       this.state !== ENEMY_STATES.ATTACK &&
L5702:       this.state !== ENEMY_STATES.CHASE
L5703: 
L5704:     if (this.type === ENEMY_TYPES.REVENANT) {
L5705:       const isChaseState =
L5706:         this.state === ENEMY_STATES.CHASE || this.state === ENEMY_STATES.ATTACK
L5707:       const isAlertState =
L5708:         this.state === ENEMY_STATES.INVESTIGATE || this.state === ENEMY_STATES.SEARCH
L5709:       if (!this._skipFarVisualArticulation) {
L5710:         this._updateRevenantSpectralEffects(
L5711:           isChaseState,
L5712:           isAlertState,
L5713:           delta,
L5714:           attackTimeScale,
L5715:           this.stunTimer > 0
L5716:         )
L5717:       } else {
L5718:         this._spectralTime =
L5719:           (this._spectralTime + delta * attackTimeScale * (this._reducedMotion ? 0.3 : 1.0)) % 1000
L5720:       }
L5721:     } else {
L5722:       this._spectralTime = (this._spectralTime + delta * attackTimeScale) % 1000
L5723:     }
L5724: 
L5725:     const watchersEyeRevealed =
L5726:       Boolean(playerContext?.playerWorldPos) &&
L5727:       (activeEffects?.watchersEyeRemainingMs || 0) > 0 &&
L5728:       distToPlayer <= WATCHERS_EYE_RADIUS_TILES * CELL_SIZE
L5729:     this.setWatchersEyeReveal(watchersEyeRevealed, this._spectralTime)
L5730: 
L5731:     // Echo Pulse stun freezes movement and interrupts attacks cleanly without corrupting state machine
L5732:     if (this.stunTimer > 0) {
L5733:       this.stunTimer = Math.max(0, this.stunTimer - scaledDelta)
L5734:       this._dampLimbs(scaledDelta * 0.45)
L5735:       if (!this._reducedMotion && this.mesh?.userData?.rig?.headPivot) {
L5736:         const rig = this.mesh.userData.rig
L5737:         rig.headPivot.rotation.x +=
L5738:           (0.28 - rig.headPivot.rotation.x) * (1 - Math.exp(-8 * scaledDelta))
L5739:       }
L5740: 
L5741:       if (this.stunTimer <= 0) {
L5742:         this.isStunned = false
L5743:         const targetState = this._preStunState || ENEMY_STATES.PATROL
L5744:         this._preStunState = null
L5745:         const perceptionNow = perception
L5746:         if (targetState === ENEMY_STATES.CHASE) {
L5747:           if (perceptionNow.isHidden) {
L5748:             this.state = ENEMY_STATES.INVESTIGATE
L5749:             this.investigateTarget =
L5750:               this.lastKnownPlayerCell ||
L5751:               playerContext?.playerGridCell ||
L5752:               this.getGridCell()
L5753:             if (this.investigateTarget) {
L5754:               this._tryNavigateToCell(this.investigateTarget, {
L5755:                 runtimeOptions,
L5756:                 urgent: true,
L5757:               })
L5758:             }
L5759:           } else {
L5760:             this.state = ENEMY_STATES.CHASE
L5761:             if (
L5762:               perceptionNow.canSee ||
L5763:               (this.type === ENEMY_TYPES.REVENANT
L5764:                 ? this._canRevenantCloseSense(playerContext, distToPlayer, perceptionNow.isHidden)
L5765:                 : Boolean(
L5766:                     playerContext?.playerWorldPos &&
L5767:                       distToPlayer <= Math.max(this.config.attackRange * 1.75, 3.6) &&
L5768:                       checkLineOfSight(this.worldPos, playerContext.playerWorldPos, this.maze)
L5769:                   ))
L5770:             ) {
L5771:               this.awareness = 1.0
L5772:               this.loseSightTimer = Math.max(this.loseSightTimer, this.config.loseSightDuration)
L5773:               if (playerContext?.playerWorldPos) {
L5774:                 this.lastKnownPlayerPos = { ...playerContext.playerWorldPos }
L5775:                 this.lastKnownPlayerCell = playerContext.playerGridCell
L5776:                   ? { ...playerContext.playerGridCell }
L5777:                   : worldToGrid(playerContext.playerWorldPos.x, playerContext.playerWorldPos.z, this.maze)
L5778:               }
L5779:             }
L5780:             this.repathCooldown = 0
L5781:             this._needsImmediateRepath = true
L5782:           }
L5783:         } else if (targetState === ENEMY_STATES.INVESTIGATE) {
L5784:           this.state = ENEMY_STATES.INVESTIGATE
L5785:           if (this.investigateTarget) {
L5786:             this._tryNavigateToCell(this.investigateTarget, {
L5787:               runtimeOptions,
L5788:               urgent: true,
L5789:             })
L5790:           } else {
L5791:             this.state = ENEMY_STATES.PATROL
L5792:           }
L5793:         } else {
L5794:           this.state = targetState
L5795:         }
L5796:       }
L5797: 
L5798:       updateEnemyVisualState(this.mesh, this.state, {
L5799:         stunned: this.isStunned,
L5800:         slowed: this.isTimeSlowed,
L5801:       })
L5802:       this._skipFarVisualArticulation = false
L5803: 
L5804:       return {
L5805:         attackHit: null,
L5806:         state: this.state,
L5807:         enemyType: this.type,
L5808:         worldPos: { ...this.worldPos },
L5809:         isStunned: this.isStunned,
L5810:         isTimeSlowed: this.isTimeSlowed,
L5811:         speedMultiplier: this.speedMultiplier,
L5812:         isWatchersEyeRevealed: this.isWatchersEyeRevealed,
L5813:       }
L5814:     }
L5815: 
L5816:     const verticalAttackDelta = playerContext?.playerWorldPos
L5817:       ? Math.abs((playerContext.playerWorldPos.y || 0) - (this.worldPos.y || 0))
L5818:       : 0
L5819:     const maxVerticalAttackReach = Number.isFinite(this.config?.verticalAttackReach)
L5820:       ? Math.max(0.1, this.config.verticalAttackReach)
L5821:       : 1.1
L5822:     const withinVerticalAttackReach = verticalAttackDelta <= maxVerticalAttackReach
L5823:     const hasDirectPlayerLOS = Boolean(
L5824:       playerContext?.playerWorldPos &&
L5825:         checkLineOfSight(this.worldPos, playerContext.playerWorldPos, this.maze)
L5826:     )
L5827:     const hasClearVisualAttackLOS =
L5828:       this.type === ENEMY_TYPES.REVENANT
L5829:         ? Boolean(
L5830:             withinVerticalAttackReach &&
L5831:               playerContext?.playerWorldPos &&
L5832:               this._hasClearRevenantVisionLOS(playerContext.playerWorldPos, ignoreCompromisedSpotId)
L5833:           )
L5834:         : hasDirectPlayerLOS
L5835:     const hasClearMeleeStrikeLOS = Boolean(
L5836:       hasDirectPlayerLOS &&
L5837:         withinVerticalAttackReach &&
L5838:         ((this.type !== ENEMY_TYPES.REVENANT && this.type !== ENEMY_TYPES.PHANTOM) ||
L5839:           !this.maze?.propColliders ||
L5840:           !playerContext?.playerWorldPos ||
L5841:           hasUnobstructedPropLineOfSight(
L5842:             this.worldPos.x,
L5843:             this.worldPos.z,
L5844:             playerContext.playerWorldPos.x,
L5845:             playerContext.playerWorldPos.z,
L5846:             this.maze.propColliders,
L5847:             ignoreCompromisedSpotId
L5848:               ? { ignoreOwnerId: ignoreCompromisedSpotId, includeEnemyOnly: true }
L5849:               : { includeEnemyOnly: true }
L5850:           ))
L5851:     )
L5852:     let attackHit = null
L5853: 
L5854:     // --- State Machine Transitions & Updates ---
L5855:     switch (this.state) {
L5856:       case ENEMY_STATES.ATTACK: {
L5857:         this.isMovingThisFrame = false
L5858:         this._hadChaseSightLastFrame = false
L5859:         const attackProgressPre = Math.min(1, this.attackTimer / Math.max(0.01, this.config.attackDuration))
L5860: 
L5861:         // Face player smoothly during attack (Revenant uses realistic 3-phase heavy combat tracking:
L5862:         // wind-up tracks live target, active cleave commits with damped turn, recovery reacquires;
L5863:         // hidden targets or tall opaque prop occlusion block Revenant tracking, rotation, and lunge)
L5864:         if (playerContext?.playerWorldPos) {
L5865:           const hasAttackSight =
L5866:             this.type === ENEMY_TYPES.REVENANT ? hasClearVisualAttackLOS : hasDirectPlayerLOS
L5867:           if (!isHidden && hasAttackSight) {
L5868:             this.awareness = 1.0
L5869:             this.loseSightTimer = Math.max(this.loseSightTimer, this.config.loseSightDuration)
L5870:             this.lastKnownPlayerPos = { ...playerContext.playerWorldPos }
L5871:             this.lastKnownPlayerCell = playerContext.playerGridCell
L5872:               ? { ...playerContext.playerGridCell }
L5873:               : worldToGrid(playerContext.playerWorldPos.x, playerContext.playerWorldPos.z, this.maze)
L5874:           }
L5875: 
L5876:           if (this.type === ENEMY_TYPES.REVENANT) {
L5877:             const isWindup = this.attackTimer < this.config.attackHitDelay
L5878:             const isRecovery = attackProgressPre >= 0.72
L5879:             if (!isHidden && hasClearVisualAttackLOS) {
L5880:               const turnRate = isWindup
L5881:                 ? this.config.turnSpeed * 1.7
L5882:                 : isRecovery
L5883:                   ? this.config.turnSpeed * 1.15
L5884:                   : this.config.turnSpeed * 0.48
L5885:               this._rotateTowardWorldPos(
L5886:                 playerContext.playerWorldPos.x,
L5887:                 playerContext.playerWorldPos.z,
L5888:                 turnRate,
L5889:                 delta * attackTimeScale
L5890:               )
L5891:             }
L5892: 
L5893:             // Subtle heavy forward lunge during windup if player is circling/backing out of close reach
L5894:             if (isWindup && !isHidden && hasClearMeleeStrikeLOS && distToPlayer > 1.15 && distToPlayer <= effectiveAttackRange * 1.35) {
L5895:               const ldx = playerContext.playerWorldPos.x - this.worldPos.x
L5896:               const ldz = playerContext.playerWorldPos.z - this.worldPos.z
L5897:               const ldist = Math.hypot(ldx, ldz) || 1
L5898:               const lungeStep = Math.min(distToPlayer - 1.05, 0.75 * delta * attackTimeScale)
L5899:               if (lungeStep > 0) {
L5900:                 const lCol = resolveGridCollision(
L5901:                   this.worldPos.x + (ldx / ldist) * lungeStep,
L5902:                   this.worldPos.z + (ldz / ldist) * lungeStep,
L5903:                   this.maze,
L5904:                   {
L5905:                     radius: this.config.radius,
L5906:                     propColliders: this.maze?.propColliders || null,
L5907:                     includeEnemyOnly: true,
L5908:                   }
L5909:                 )
L5910:                 this.worldPos.x = lCol.x
L5911:                 this.worldPos.z = lCol.z
L5912:                 if (this.mesh) {
L5913:                   this.mesh.position.x = lCol.x
L5914:                   this.mesh.position.z = lCol.z
L5915:                 }
L5916:               }
L5917:             }
L5918:           } else if (!isHidden) {
L5919:             this._rotateTowardWorldPos(
L5920:               playerContext.playerWorldPos.x,
L5921:               playerContext.playerWorldPos.z,
L5922:               this.type === ENEMY_TYPES.PHANTOM ? this.config.turnSpeed * 1.35 : 14,
L5923:               delta * attackTimeScale
L5924:             )
L5925:           }
L5926:         }
L5927: 
L5928:         this.attackTimer += delta * attackTimeScale
L5929:         const attackProgress = Math.min(1, this.attackTimer / this.config.attackDuration)
L5930:         this._animateAttack(attackProgress)
L5931: 
L5932:         // Damage strike window: check if strike connects at attackHitDelay
L5933:         // Ensures exactly one damage event per attack, never strikes through walls/props,
L5934:         // enforces vertical reach, and validates forward strike arc.
L5935:         if (this.attackTimer >= this.config.attackHitDelay && !this.hasDealtDamageInAttack) {
L5936:           this.hasDealtDamageInAttack = true
L5937:           const liveDist = playerContext?.playerWorldPos
L5938:             ? Math.hypot(
L5939:                 playerContext.playerWorldPos.x - this.worldPos.x,
L5940:                 playerContext.playerWorldPos.z - this.worldPos.z
L5941:               )
L5942:             : distToPlayer
L5943:           let withinStrikeArc = true
L5944:           if (
L5945:             (this.type === ENEMY_TYPES.REVENANT || this.type === ENEMY_TYPES.PHANTOM) &&
L5946:             playerContext?.playerWorldPos &&
L5947:             liveDist > 0.35
L5948:           ) {
L5949:             const fx = -Math.sin(this.yaw)
L5950:             const fz = -Math.cos(this.yaw)
L5951:             const toPx = (playerContext.playerWorldPos.x - this.worldPos.x) / liveDist
L5952:             const toPz = (playerContext.playerWorldPos.z - this.worldPos.z) / liveDist
L5953:             const dot = fx * toPx + fz * toPz
L5954:             // Revenant uses its wide heavy cleave cone; Phantom's dual-arm cross-slash uses a
L5955:             // forward ~201 deg arc (+/-100.8 deg) that forgives slight sidesteps while rejecting behind targets.
L5956:             const minArcDot =
L5957:               this.type === ENEMY_TYPES.PHANTOM
L5958:                 ? Math.cos(Math.PI * 0.56)
L5959:                 : Math.cos(Math.PI * 0.65)
L5960:             withinStrikeArc = dot >= minArcDot
L5961:           }
L5962:           if (
L5963:             !isHidden &&
L5964:             withinVerticalAttackReach &&
L5965:             liveDist <= effectiveAttackRange * 1.25 &&
L5966:             hasClearMeleeStrikeLOS &&
L5967:             withinStrikeArc
L5968:           ) {
L5969:             attackHit = {
L5970:               enemyId: this.id,
L5971:               enemyType: this.type,
L5972:               damage: this.config.attackDamage,
L5973:               position: { ...this.worldPos },
L5974:               playerPos: playerContext.playerWorldPos ? { ...playerContext.playerWorldPos } : null,
L5975:             }
L5976:           }
L5977:         }
L5978: 
L5979:         // When attack duration finishes, enter cooldown and recover smoothly into CHASE/INVESTIGATE
L5980:         if (this.attackTimer >= this.config.attackDuration) {
L5981:           this.attackCooldownTimer = this.config.attackCooldown
L5982:           this.attackTimer = 0
L5983:           this.hasDealtDamageInAttack = false
L5984:           this._activeAttackVariation = null
L5985:           this.currentPathWaypoints = []
L5986:           this.currentPathIndex = 0
L5987:           this._stuckTimer = 0
L5988:           this._stuckRecoveryTimer = 0
L5989:           this._chaseStuckCount = 0
L5990:           this._postAttackThreatTimer = 3.0
L5991: 
L5992:           const hasPostAttackCloseSense =
L5993:             this.type === ENEMY_TYPES.REVENANT
L5994:               ? this._canRevenantCloseSense(playerContext, distToPlayer, isHidden)
L5995:               : distToPlayer <= this.config.closeProximityRange && hasDirectPlayerLOS
L5996: 
L5997:           if (
L5998:             !isHidden &&
L5999:             (perception.canSee || hasPostAttackCloseSense || this.loseSightTimer > 0)
L6000:           ) {
L6001:             this.state = ENEMY_STATES.CHASE
L6002:             this.awareness = 1.0
L6003:             const hasRecoverySight =
L6004:               this.type === ENEMY_TYPES.REVENANT ? hasClearVisualAttackLOS : hasDirectPlayerLOS
L6005:             if (hasRecoverySight && playerContext?.playerWorldPos) {
L6006:               this.loseSightTimer = Math.max(this.loseSightTimer, this.config.loseSightDuration)
L6007:               this.lastKnownPlayerPos = { ...playerContext.playerWorldPos }
L6008:               this.lastKnownPlayerCell = playerContext.playerGridCell
L6009:                 ? { ...playerContext.playerGridCell }
L6010:                 : worldToGrid(playerContext.playerWorldPos.x, playerContext.playerWorldPos.z, this.maze)
L6011:             }
L6012:             this.repathCooldown = 0
L6013:             this._needsImmediateRepath = true
L6014:           } else {
L6015:             this.state = ENEMY_STATES.INVESTIGATE
L6016:             const fallbackCell = this.lastKnownPlayerCell || playerContext?.playerGridCell || this.getGridCell()
L6017:             this.investigateTarget = fallbackCell
L6018:             if (this.investigateTarget) {
L6019:               this._tryNavigateToCell(this.investigateTarget, {
L6020:                 runtimeOptions,
L6021:                 urgent: true,
L6022:                 targetWorldPos: this.lastKnownPlayerPos,
L6023:               })
L6024:             }
L6025:           }
L6026:         }
L6027:         break
L6028:       }
L6029: 
L6030:       case ENEMY_STATES.CHASE: {
L6031:         const closeCombatFaceRange = Math.max(effectiveAttackRange * 1.85, this.config.closeProximityRange || 2.0)
L6032:         const hasLiveCombatVisual = Boolean(
L6033:           !isHidden &&
L6034:             playerContext?.playerWorldPos &&
L6035:             (this.type === ENEMY_TYPES.REVENANT
L6036:               ? perception.canSee || this._canRevenantCloseSense(playerContext, distToPlayer, isHidden)
L6037:               : (this.type === ENEMY_TYPES.WRAITH || this.type === ENEMY_TYPES.PHANTOM) &&
L6038:                 (perception.canSee || (distToPlayer <= closeCombatFaceRange && hasDirectPlayerLOS)))
L6039:         )
L6040: 
L6041:         // Smoothly face the player whenever visible or in close combat proximity
L6042:         let combatYawDiff = 0
L6043:         if (hasLiveCombatVisual) {
L6044:           combatYawDiff = this._rotateTowardWorldPos(
L6045:             playerContext.playerWorldPos.x,
L6046:             playerContext.playerWorldPos.z,
L6047:             this.type === ENEMY_TYPES.REVENANT ? this.config.turnSpeed * 1.25 : this.config.turnSpeed,
L6048:             scaledDelta
L6049:           )
L6050:         }
L6051: 
L6052:         // Close-range attack check: strike immediately only with clear wall & prop LOS
L6053:         if (
L6054:           !isHidden &&
L6055:           distToPlayer <= effectiveAttackRange &&
L6056:           this.attackCooldownTimer <= 0 &&
L6057:           (!playerContext?.playerWorldPos || hasClearMeleeStrikeLOS)
L6058:         ) {
L6059:           this._enterAttackState(playerContext)
L6060:           break
L6061:         }
L6062: 
L6063:         // If in attack range with direct unobstructed melee LOS while cooldown active:
L6064:         // Hold stationary intimidating stance against a stationary player, but actively track and
L6065:         // reposition against circling/flanking players so Revenant never freezes like a statue!
L6066:         if (
L6067:           !isHidden &&
L6068:           distToPlayer <= effectiveAttackRange &&
L6069:           (!playerContext?.playerWorldPos || hasClearMeleeStrikeLOS)
L6070:         ) {
L6071:           const prevKnownPos = this.lastKnownPlayerPos
L6072:           const playerMovedInMelee = Boolean(
L6073:             prevKnownPos &&
L6074:               playerContext?.playerWorldPos &&
L6075:               Math.hypot(
L6076:                 playerContext.playerWorldPos.x - prevKnownPos.x,
L6077:                 playerContext.playerWorldPos.z - prevKnownPos.z
L6078:               ) > 0.012
L6079:           )
L6080:           this.awareness = 1.0
L6081:           this.loseSightTimer = this.config.loseSightDuration
L6082:           this._hadChaseSightLastFrame = true
L6083:           if (playerContext?.playerWorldPos) {
L6084:             this.lastKnownPlayerPos = { ...playerContext.playerWorldPos }
L6085:             this.lastKnownPlayerCell = playerContext.playerGridCell
L6086:               ? { ...playerContext.playerGridCell }
L6087:               : worldToGrid(playerContext.playerWorldPos.x, playerContext.playerWorldPos.z, this.maze)
L6088:           }
L6089: 
L6090:           let repositionMoved = false
L6091:           if (
L6092:             this.type === ENEMY_TYPES.REVENANT &&
L6093:             playerContext?.playerWorldPos &&
L6094:             playerMovedInMelee &&
L6095:             (Math.abs(combatYawDiff) > 0.22 || distToPlayer > 1.35)
L6096:           ) {
L6097:             const pDx = playerContext.playerWorldPos.x - this.worldPos.x
L6098:             const pDz = playerContext.playerWorldPos.z - this.worldPos.z
L6099:             const pDist = Math.hypot(pDx, pDz) || 1
L6100:             const desiredStandoff = 1.18
L6101:             const stalkSpeed = this.config.chaseSpeed * this.speedMultiplier * 0.46
L6102:             const approachGap = Math.max(0, pDist - desiredStandoff)
L6103:             const moveStep = Math.min(stalkSpeed * delta, Math.max(approachGap, stalkSpeed * delta * 0.55))
L6104:             if (moveStep > 1e-4) {
L6105:               const ux = pDx / pDist
L6106:               const uz = pDz / pDist
L6107:               const col = resolveGridCollision(
L6108:                 this.worldPos.x + ux * moveStep,
L6109:                 this.worldPos.z + uz * moveStep,
L6110:                 this.maze,
L6111:                 {
L6112:                   radius: this.config.radius,
L6113:                   propColliders: this.maze?.propColliders || null,
L6114:                   includeEnemyOnly: true,
L6115:                 }
L6116:               )
L6117:               const movedDist = Math.hypot(col.x - this.worldPos.x, col.z - this.worldPos.z)
L6118:               if (movedDist > 1e-4) {
L6119:                 this.worldPos.x = col.x
L6120:                 this.worldPos.z = col.z
L6121:                 if (this.mesh) {
L6122:                   this.mesh.position.x = col.x
L6123:                   this.mesh.position.z = col.z
L6124:                   this.mesh.rotation.y = this.yaw
L6125:                 }
L6126:                 this.isMovingThisFrame = true
L6127:                 this.stridePhase = (this.stridePhase + (movedDist / 1.5) * (Math.PI * 2)) % (Math.PI * 2)
L6128:                 this._animateLimbs(this.stridePhase, 0.32, scaledDelta)
L6129:                 repositionMoved = true
L6130:               }
L6131:             }
L6132:           }
L6133: 
L6134:           if (!repositionMoved) {
L6135:             this.isMovingThisFrame = false
L6136:             this._dampLimbs(scaledDelta)
L6137:           }
L6138:           this.currentPathWaypoints = []
L6139:           this.currentPathIndex = 0
L6140:           this._stuckTimer = 0
L6141:           this._needsImmediateRepath = true
L6142:           break
L6143:         }
L6144: 
L6145:         const revenantCloseCombatVisible = this._canRevenantCloseSense(
L6146:           playerContext,
L6147:           distToPlayer,
L6148:           isHidden
L6149:         )
L6150: 
L6151:         if (perception.canSee || revenantCloseCombatVisible) {
L6152:           this.awareness = 1.0
L6153:           this.loseSightTimer = this.config.loseSightDuration
L6154:           this._hadChaseSightLastFrame = true
L6155:           this.lastKnownPlayerPos = { ...playerContext.playerWorldPos }
L6156:           this.lastKnownPlayerCell = playerContext.playerGridCell
L6157:             ? { ...playerContext.playerGridCell }
L6158:             : worldToGrid(playerContext.playerWorldPos.x, playerContext.playerWorldPos.z, this.maze)
L6159: 
L6160:           const curCell = this.getGridCell()
L6161:           const pCell = this.lastKnownPlayerCell
L6162:           const inSameCell = Boolean(curCell && pCell && curCell.row === pCell.row && curCell.col === pCell.col)
L6163:           const usesCollisionAwareNav = this._usesCollisionAwareNavigation()
L6164:           const safeDirect =
L6165:             usesCollisionAwareNav && playerContext?.playerWorldPos
L6166:               ? this._resolveSafeTargetWorldPos(playerContext.playerWorldPos, pCell)
L6167:               : null
L6168:           const directTargetPos = safeDirect || playerContext?.playerWorldPos || null
L6169:           const clearanceRadius = this._getNavigationClearanceRadius()
L6170:           const hasCorridorSight = Boolean(
L6171:             directTargetPos &&
L6172:               (usesCollisionAwareNav
L6173:                 ? checkCorridorLineOfSight(this.worldPos, directTargetPos, this.maze, clearanceRadius)
L6174:                 : hasDirectPlayerLOS)
L6175:           )
L6176:           const directSteerCap =
L6177:             this.type === ENEMY_TYPES.REVENANT
L6178:               ? Math.max(18.0, (this.config.visionRange || 10.5) * 1.6)
L6179:               : Math.max(14.0, (this.config.visionRange || 12.5) * 1.25)
L6180:           const canCollisionAwareSteerDirect =
L6181:             usesCollisionAwareNav &&
L6182:             ((hasCorridorSight && distToPlayer <= directSteerCap) ||
L6183:               (inSameCell && !this.maze?.propColliders))
L6184: 
L6185:           if (
L6186:             canCollisionAwareSteerDirect ||
L6187:             (this.type === ENEMY_TYPES.WRAITH && inSameCell)
L6188:           ) {
L6189:             if (distToPlayer > effectiveAttackRange) {
L6190:               this.currentPathWaypoints = [
L6191:                 {
L6192:                   x: directTargetPos.x,
L6193:                   z: directTargetPos.z,
L6194:                 },
L6195:               ]
L6196:               this.currentPathIndex = 0
L6197:               this.targetGridCell = pCell
L6198:               this._needsImmediateRepath = false
L6199:               this._chaseStuckCount = 0
L6200:               this.repathCooldown = usesCollisionAwareNav && distToPlayer <= 5.0
L6201:                 ? 0.14
L6202:                 : this._getChaseRepathInterval()
L6203:             }
L6204:           } else if (
L6205:             usesCollisionAwareNav &&
L6206:             hasDirectPlayerLOS &&
L6207:             distToPlayer <= 6.5 &&
L6208:             (this._needsImmediateRepath ||
L6209:               this.repathCooldown <= 0 ||
L6210:               this.currentPathWaypoints.length === 0 ||
L6211:               this.currentPathIndex >= this.currentPathWaypoints.length)
L6212:           ) {
L6213:             // Player is visibly standing beside a hiding spot, wall, or prop collider:
L6214:             // compute the closest valid melee approach point and route smoothly around the exterior collider.
L6215:             const approachPos =
L6216:               this._findBestMeleeApproachPos(
L6217:                 playerContext.playerWorldPos,
L6218:                 this.config.radius,
L6219:                 perception.spotCompromised ? playerContext?.hidingSpot?.spotId || null : null
L6220:               ) || directTargetPos
L6221:             if (approachPos) {
L6222:               if (checkCorridorLineOfSight(this.worldPos, approachPos, this.maze, clearanceRadius)) {
L6223:                 this.currentPathWaypoints = [{ x: approachPos.x, z: approachPos.z }]
L6224:                 this.currentPathIndex = 0
L6225:                 this.targetGridCell = pCell
L6226:                 this._needsImmediateRepath = false
L6227:                 this._chaseStuckCount = 0
L6228:                 this.repathCooldown = 0.14
L6229:               } else {
L6230:                 const detour = this._buildPropDetourSegment(this.worldPos, approachPos, clearanceRadius)
L6231:                 if (detour && detour.length > 0) {
L6232:                   this.currentPathWaypoints = detour
L6233:                   this.currentPathIndex = 0
L6234:                   this.targetGridCell = pCell
L6235:                   this._needsImmediateRepath = false
L6236:                   this._chaseStuckCount = 0
L6237:                   this.repathCooldown = 0.18
L6238:                 } else if (this.lastKnownPlayerCell) {
L6239:                   const planned = this._tryNavigateToCell(this.lastKnownPlayerCell, {
L6240:                     runtimeOptions,
L6241:                     urgent: true,
L6242:                     targetWorldPos: approachPos,
L6243:                   })
L6244:                   if (planned) {
L6245:                     this._needsImmediateRepath = false
L6246:                     this._chaseStuckCount = 0
L6247:                     this.repathCooldown = 0.18
L6248:                   }
L6249:                 }
L6250:               }
L6251:             }
L6252:           } else if (this.lastKnownPlayerCell && (this._needsImmediateRepath || this.repathCooldown <= 0)) {
L6253:             const hasRemainingPath =
L6254:               this.currentPathWaypoints.length > 0 &&
L6255:               this.currentPathIndex < this.currentPathWaypoints.length
L6256:             const targetChanged =
L6257:               !this.targetGridCell ||
L6258:               Math.abs(this.lastKnownPlayerCell.row - this.targetGridCell.row) +
L6259:                 Math.abs(this.lastKnownPlayerCell.col - this.targetGridCell.col) >= 1
L6260:             const urgentCloseRange =
L6261:               distToPlayer <= Math.max(4.5, (this.config.closeProximityRange || 2.0) * 2.0)
L6262: 
L6263:             if (
L6264:               this._needsImmediateRepath ||
L6265:               targetChanged ||
L6266:               !hasRemainingPath ||
L6267:               urgentCloseRange ||
L6268:               this._chaseStuckCount >= 3
L6269:             ) {
L6270:               const urgent = Boolean(
L6271:                 this._needsImmediateRepath ||
L6272:                   urgentCloseRange ||
L6273:                   !this.targetGridCell ||
L6274:                   !hasRemainingPath ||
L6275:                   this._chaseStuckCount >= 3
L6276:               )
L6277:               const planned = this._tryNavigateToCell(this.lastKnownPlayerCell, {
L6278:                 runtimeOptions,
L6279:                 urgent,
L6280:                 targetWorldPos: playerContext?.playerWorldPos || this.lastKnownPlayerPos,
L6281:               })
L6282:               if (planned) {
L6283:                 this._needsImmediateRepath = false
L6284:                 this._chaseStuckCount = 0
L6285:                 this.repathCooldown =
L6286:                   this.type === ENEMY_TYPES.REVENANT && urgentCloseRange
L6287:                     ? 0.16
L6288:                     : this._getChaseRepathInterval()
L6289:               }
L6290:             } else {
L6291:               this.repathCooldown = this._getChaseRepathInterval()
L6292:             }
L6293:           }
L6294:         } else {
L6295:           // Lost direct line of sight (decays faster when player breaks LOS inside a hiding spot)
L6296:           if (this._hadChaseSightLastFrame) {
L6297:             // Immediately invalidate stale direct waypoint on corner LOS break so Revenant rounds corners smoothly
L6298:             this._hadChaseSightLastFrame = false
L6299:             this.currentPathWaypoints = []
L6300:             this.currentPathIndex = 0
L6301:             this._needsImmediateRepath = true
L6302:             this.repathCooldown = 0
L6303:           }
L6304:           this.loseSightTimer -= scaledDelta * (perception.isHidingSpotConcealed ? 1.85 : 1.0)
L6305:           if (this.loseSightTimer <= 0) {
L6306:             this.loseSightTimer = 0
L6307:             // Give up chase and investigate last known position
L6308:             this.state = ENEMY_STATES.INVESTIGATE
L6309:             this.investigateTarget = this.lastKnownPlayerCell
L6310:             this._chaseStuckCount = 0
L6311:             this._tryNavigateToCell(this.investigateTarget, {
L6312:               runtimeOptions,
L6313:               urgent: true,
L6314:               targetWorldPos: this.lastKnownPlayerPos,
L6315:             })
L6316:             break
L6317:           }
L6318:           const needsCornerPath =
L6319:             this._needsImmediateRepath ||
L6320:             this.currentPathWaypoints.length === 0 ||
L6321:             this.currentPathIndex >= this.currentPathWaypoints.length
L6322:           if (needsCornerPath && this.lastKnownPlayerCell) {
L6323:             const planned = this._tryNavigateToCell(this.lastKnownPlayerCell, {
L6324:               runtimeOptions,
L6325:               urgent: true,
L6326:               targetWorldPos: this.lastKnownPlayerPos,
L6327:             })
L6328:             if (planned) {
L6329:               this._needsImmediateRepath = false
L6330:               this._chaseStuckCount = 0
L6331:               this.repathCooldown = this._getChaseRepathInterval()
L6332:             }
L6333:           }
L6334:         }
L6335: 
L6336:         const rig = this.mesh?.userData?.rig
L6337:         if (rig?.headPivot) {
L6338:           rig.headPivot.rotation.y += (0 - rig.headPivot.rotation.y) * (1 - Math.exp(-8 * scaledDelta))
L6339:         }
L6340: 
L6341:         const chaseMove = this._moveAlongPath(
L6342:           this.config.chaseSpeed * this.speedMultiplier,
L6343:           delta,
L6344:           this.type === ENEMY_TYPES.REVENANT && hasLiveCombatVisual && distToPlayer <= 4.2
L6345:             ? {
L6346:                 faceTargetPos: playerContext.playerWorldPos,
L6347:                 combatTurnRate: this.config.turnSpeed * 1.25,
L6348:                 enemyPeers: runtimeOptions?.enemyPeers,
L6349:               }
L6350:             : {
L6351:                 enemyPeers: runtimeOptions?.enemyPeers,
L6352:               }
L6353:         )
L6354:         this._chaseStuckCount =
L6355:           chaseMove.moved || chaseMove.arrived ? 0 : this._chaseStuckCount + 1
L6356:         break
L6357:       }
L6358: 
L6359:       case ENEMY_STATES.INVESTIGATE: {
L6360:         const revenantCloseVisibleInv = this._canRevenantCloseSense(
L6361:           playerContext,
L6362:           distToPlayer,
L6363:           isHidden
L6364:         )
L6365: 
L6366:         if (
L6367:           !isHidden &&
L6368:           (perception.canSee || revenantCloseVisibleInv) &&
L6369:           distToPlayer <= effectiveAttackRange &&
L6370:           this.attackCooldownTimer <= 0 &&
L6371:           (!playerContext?.playerWorldPos || hasClearMeleeStrikeLOS)
L6372:         ) {
L6373:           this._enterAttackState(playerContext)
L6374:           break
L6375:         }
L6376: 
L6377:         const isCloseCombatInvestigate =
L6378:           this.type === ENEMY_TYPES.REVENANT
L6379:             ? this._canRevenantCloseSense(playerContext, distToPlayer, isHidden)
L6380:             : (this.type === ENEMY_TYPES.WRAITH || this.type === ENEMY_TYPES.PHANTOM) &&
L6381:               distToPlayer <= Math.max(this.config.attackRange * 1.6, (this.config.closeProximityRange || 2.0))
L6382: 
L6383:         if (
L6384:           !isHidden &&
L6385:           (perception.canSee || revenantCloseVisibleInv) &&
L6386:           (this._stuckRecoveryTimer <= 0 || isCloseCombatInvestigate)
L6387:         ) {
L6388:           this._stuckRecoveryTimer = 0
L6389:           this.state = ENEMY_STATES.CHASE
L6390:           this.awareness = 1.0
L6391:           this.loseSightTimer = Math.max(this.loseSightTimer, this.config.loseSightDuration)
L6392:           if (playerContext?.playerWorldPos) {
L6393:             this.lastKnownPlayerPos = { ...playerContext.playerWorldPos }
L6394:             this.lastKnownPlayerCell = playerContext.playerGridCell
L6395:               ? { ...playerContext.playerGridCell }
L6396:               : worldToGrid(playerContext.playerWorldPos.x, playerContext.playerWorldPos.z, this.maze)
L6397:           }
L6398:           this.repathCooldown = 0
L6399:           this._needsImmediateRepath = true
L6400:           break
L6401:         }
L6402: 
L6403:         // Phantoms and Revenants re-focus on fresh heard sounds while investigating
L6404:         if ((this.type === ENEMY_TYPES.PHANTOM || this.type === ENEMY_TYPES.REVENANT) && perception.canHear && perception.heardCell) {
L6405:           const hCell = perception.heardCell
L6406:           const soundWorld = playerContext?.soundEvent?.position || playerContext?.playerWorldPos || null
L6407:           if (soundWorld && Number.isFinite(soundWorld.x) && Number.isFinite(soundWorld.z)) {
L6408:             this._lastHeardWorldPos = { x: soundWorld.x, y: 0, z: soundWorld.z }
L6409:           }
L6410:           this._recordInvestigatedSound(playerContext, perception)
L6411:           if (
L6412:             !this.investigateTarget ||
L6413:             hCell.row !== this.investigateTarget.row ||
L6414:             hCell.col !== this.investigateTarget.col ||
L6415:             (this._usesCollisionAwareNavigation() && this.currentPathWaypoints.length === 0)
L6416:           ) {
L6417:             this.investigateTarget = hCell
L6418:             this._tryNavigateToCell(hCell, {
L6419:               runtimeOptions,
L6420:               urgent: true,
L6421:               targetWorldPos: this._lastHeardWorldPos,
L6422:             })
L6423:           }
L6424:         }
L6425: 
L6426:         const rig = this.mesh?.userData?.rig
L6427:         if (rig?.headPivot) {
L6428:           rig.headPivot.rotation.y += (0 - rig.headPivot.rotation.y) * (1 - Math.exp(-8 * scaledDelta))
L6429:         }
L6430: 
L6431:         if (this.currentPathWaypoints.length === 0 && this.investigateTarget) {
L6432:           const curCell = this.getGridCell()
L6433:           const hasContinuousTarget = Boolean(
L6434:             this._usesCollisionAwareNavigation() &&
L6435:               (this._lastHeardWorldPos || this.lastKnownPlayerPos) &&
L6436:               Math.hypot(
L6437:                 (this._lastHeardWorldPos?.x ?? this.lastKnownPlayerPos?.x) - this.worldPos.x,
L6438:                 (this._lastHeardWorldPos?.z ?? this.lastKnownPlayerPos?.z) - this.worldPos.z
L6439:               ) > 0.45
L6440:           )
L6441:           if (
L6442:             hasContinuousTarget ||
L6443:             (curCell && (curCell.row !== this.investigateTarget.row || curCell.col !== this.investigateTarget.col))
L6444:           ) {
L6445:             const planned = this._tryNavigateToCell(this.investigateTarget, {
L6446:               runtimeOptions,
L6447:               urgent: true,
L6448:               targetWorldPos: this._lastHeardWorldPos || this.lastKnownPlayerPos,
L6449:             })
L6450:             if (!planned) {
L6451:               this.state = ENEMY_STATES.SEARCH
L6452:               this.searchTimer = this.config.searchDuration
L6453:               break
L6454:             }
L6455:           }
L6456:         }
L6457: 
L6458:         const moveRes = this._moveAlongPath(
L6459:           this.config.investigateSpeed * this.speedMultiplier,
L6460:           delta,
L6461:           { enemyPeers: runtimeOptions?.enemyPeers }
L6462:         )
L6463:         if (moveRes.arrived) {
L6464:           // Arrived at investigation spot -> search area
L6465:           this.state = ENEMY_STATES.SEARCH
L6466:           this.searchTimer = this.config.searchDuration
L6467:         }
L6468:         break
L6469:       }
L6470: 
L6471:       case ENEMY_STATES.SEARCH: {
L6472:         const revenantCloseVisibleSearch = this._canRevenantCloseSense(
L6473:           playerContext,
L6474:           distToPlayer,
L6475:           isHidden
L6476:         )
L6477: 
L6478:         if (
L6479:           !isHidden &&
L6480:           (perception.canSee || revenantCloseVisibleSearch) &&
L6481:           distToPlayer <= effectiveAttackRange &&
L6482:           this.attackCooldownTimer <= 0 &&
L6483:           (!playerContext?.playerWorldPos || hasClearMeleeStrikeLOS)
L6484:         ) {
L6485:           this._enterAttackState(playerContext)
L6486:           break
L6487:         }
L6488: 
L6489:         const isCloseCombatSearch =
L6490:           this.type === ENEMY_TYPES.REVENANT
L6491:             ? this._canRevenantCloseSense(playerContext, distToPlayer, isHidden)
L6492:             : (this.type === ENEMY_TYPES.WRAITH || this.type === ENEMY_TYPES.PHANTOM) &&
L6493:               distToPlayer <= Math.max(this.config.attackRange * 1.6, (this.config.closeProximityRange || 2.0))
L6494: 
L6495:         if (
L6496:           !isHidden &&
L6497:           (perception.canSee || revenantCloseVisibleSearch) &&
L6498:           (this._stuckRecoveryTimer <= 0 || isCloseCombatSearch)
L6499:         ) {
L6500:           this._stuckRecoveryTimer = 0
L6501:           this.state = ENEMY_STATES.CHASE
L6502:           this.awareness = 1.0
L6503:           this.loseSightTimer = Math.max(this.loseSightTimer, this.config.loseSightDuration)
L6504:           if (playerContext?.playerWorldPos) {
L6505:             this.lastKnownPlayerPos = { ...playerContext.playerWorldPos }
L6506:             this.lastKnownPlayerCell = playerContext.playerGridCell
L6507:               ? { ...playerContext.playerGridCell }
L6508:               : worldToGrid(playerContext.playerWorldPos.x, playerContext.playerWorldPos.z, this.maze)
L6509:           }
L6510:           this.repathCooldown = 0
L6511:           this._needsImmediateRepath = true
L6512:           break
L6513:         }
L6514: 
L6515:         // If Revenant or Phantom hears a fresh sound while searching, investigate it immediately
L6516:         // (deduplicating stale/duplicate sound events so it does not loop on the sound it just reached)
L6517:         if (
L6518:           (this.type === ENEMY_TYPES.REVENANT || this.type === ENEMY_TYPES.PHANTOM) &&
L6519:           this._isFreshHeardSound(playerContext, perception) &&
L6520:           perception.canHear &&
L6521:           perception.heardCell
L6522:         ) {
L6523:           const soundWorld = playerContext?.soundEvent?.position || playerContext?.playerWorldPos || null
L6524:           if (soundWorld && Number.isFinite(soundWorld.x) && Number.isFinite(soundWorld.z)) {
L6525:             this._lastHeardWorldPos = { x: soundWorld.x, y: 0, z: soundWorld.z }
L6526:           }
L6527:           this._recordInvestigatedSound(playerContext, perception)
L6528:           this.state = ENEMY_STATES.INVESTIGATE
L6529:           this.investigateTarget = perception.heardCell
L6530:           this._tryNavigateToCell(perception.heardCell, {
L6531:             runtimeOptions,
L6532:             urgent: true,
L6533:             targetWorldPos: this._lastHeardWorldPos,
L6534:           })
L6535:           break
L6536:         }
L6537: 
L6538:         this._dampLimbs(scaledDelta)
L6539: 
L6540:         this.searchTimer = Math.max(0, this.searchTimer - scaledDelta)
L6541: 
L6542:         // Sweep head sensor back and forth smoothly while searching
L6543:         const rig = this.mesh?.userData?.rig
L6544:         if (rig?.headPivot) {
L6545:           const sweepSpeed = this.type === ENEMY_TYPES.PHANTOM ? 5.6 : 3.8
L6546:           const sweepAmp = (this.type === ENEMY_TYPES.PHANTOM ? 0.92 : 0.65) * motionScale
L6547:           const targetHeadY = Math.sin(this.searchTimer * sweepSpeed) * sweepAmp
L6548:           rig.headPivot.rotation.y +=
L6549:             (targetHeadY - rig.headPivot.rotation.y) * (1 - Math.exp(-8 * scaledDelta))
L6550:         }
L6551: 
L6552:         if (this.searchTimer <= 0) {
L6553:           this.state = ENEMY_STATES.PATROL
L6554:           this.currentPathWaypoints = []
L6555:           this.currentPathIndex = 0
L6556:         }
L6557:         break
L6558:       }
L6559: 
L6560:       case ENEMY_STATES.IDLE: {
L6561:         const revenantCloseSenseIdle = this._canRevenantCloseSense(
L6562:           playerContext,
L6563:           distToPlayer,
L6564:           isHidden
L6565:         )
L6566:         if (
L6567:           !isHidden &&
L6568:           (perception.canSee || revenantCloseSenseIdle) &&
L6569:           distToPlayer <= effectiveAttackRange &&
L6570:           this.attackCooldownTimer <= 0 &&
L6571:           (!playerContext?.playerWorldPos || hasClearMeleeStrikeLOS)
L6572:         ) {
L6573:           this._enterAttackState(playerContext)
L6574:           break
L6575:         }
L6576: 
L6577:         if (perception.canSee || revenantCloseSenseIdle) {
L6578:           if (this.type === ENEMY_TYPES.REVENANT && playerContext?.playerWorldPos) {
L6579:             this._rotateTowardWorldPos(
L6580:               playerContext.playerWorldPos.x,
L6581:               playerContext.playerWorldPos.z,
L6582:               this.config.turnSpeed * 0.9,
L6583:               scaledDelta
L6584:             )
L6585:           }
L6586:           this.awareness += scaledDelta / Math.max(0.01, this.config.detectionDelay || 0.3)
L6587:           if (this.awareness >= 1.0) {
L6588:             this.awareness = 1.0
L6589:             this.state = ENEMY_STATES.CHASE
L6590:             this.loseSightTimer = Math.max(this.loseSightTimer, this.config.loseSightDuration)
L6591:             if (playerContext?.playerWorldPos) {
L6592:               this.lastKnownPlayerPos = { ...playerContext.playerWorldPos }
L6593:               this.lastKnownPlayerCell = playerContext.playerGridCell
L6594:                 ? { ...playerContext.playerGridCell }
L6595:                 : worldToGrid(playerContext.playerWorldPos.x, playerContext.playerWorldPos.z, this.maze)
L6596:             }
L6597:             this.repathCooldown = 0
L6598:             this._needsImmediateRepath = true
L6599:             break
L6600:           }
L6601:         } else if (perception.canHear) {
L6602:           const soundWorld = playerContext?.soundEvent?.position || playerContext?.playerWorldPos || null
L6603:           if (soundWorld && Number.isFinite(soundWorld.x) && Number.isFinite(soundWorld.z)) {
L6604:             this._lastHeardWorldPos = { x: soundWorld.x, y: 0, z: soundWorld.z }
L6605:           }
L6606:           const soundCell =
L6607:             perception.heardCell ||
L6608:             playerContext.playerGridCell ||
L6609:             worldToGrid(playerContext.playerWorldPos.x, playerContext.playerWorldPos.z, this.maze)
L6610:           if (soundCell) {
L6611:             this._recordInvestigatedSound(playerContext, perception)
L6612:             this.state = ENEMY_STATES.INVESTIGATE
L6613:             this.investigateTarget = soundCell
L6614:             this._tryNavigateToCell(soundCell, {
L6615:               runtimeOptions,
L6616:               urgent: true,
L6617:               targetWorldPos: this._lastHeardWorldPos,
L6618:             })
L6619:             break
L6620:           }
L6621:         } else {
L6622:           this.awareness = Math.max(0, this.awareness - scaledDelta * 1.5)
L6623:         }
L6624: 
L6625:         this._dampLimbs(scaledDelta)
L6626:         this.idleTimer = Math.max(0, this.idleTimer - scaledDelta)
L6627: 
L6628:         if (this.idleTimer <= 0) {
L6629:           this.state = ENEMY_STATES.PATROL
L6630:           if (this.patrolRoute.length > 0) {
L6631:             this.currentPatrolIndex = (this.currentPatrolIndex + 1) % this.patrolRoute.length
L6632:             this._tryNavigateToCell(this.patrolRoute[this.currentPatrolIndex], {
L6633:               runtimeOptions,
L6634:               urgent: false,
L6635:             })
L6636:           }
L6637:         }
L6638:         break
L6639:       }
L6640: 
L6641:       case ENEMY_STATES.PATROL:
L6642:       default: {
L6643:         const revenantCloseSensePatrol = this._canRevenantCloseSense(
L6644:           playerContext,
L6645:           distToPlayer,
L6646:           isHidden
L6647:         )
L6648:         if (
L6649:           !isHidden &&
L6650:           (perception.canSee || revenantCloseSensePatrol) &&
L6651:           distToPlayer <= effectiveAttackRange &&
L6652:           this.attackCooldownTimer <= 0 &&
L6653:           (!playerContext?.playerWorldPos || hasClearMeleeStrikeLOS)
L6654:         ) {
L6655:           this._enterAttackState(playerContext)
L6656:           break
L6657:         }
L6658: 
L6659:         if (perception.canSee || revenantCloseSensePatrol) {
L6660:           if (this.type === ENEMY_TYPES.REVENANT && playerContext?.playerWorldPos) {
L6661:             this._rotateTowardWorldPos(
L6662:               playerContext.playerWorldPos.x,
L6663:               playerContext.playerWorldPos.z,
L6664:               this.config.turnSpeed * 0.9,
L6665:               scaledDelta
L6666:             )
L6667:           }
L6668:           this.awareness += scaledDelta / Math.max(0.01, this.config.detectionDelay || 0.3)
L6669:           if (this.awareness >= 1.0) {
L6670:             this.awareness = 1.0
L6671:             this.state = ENEMY_STATES.CHASE
L6672:             this.loseSightTimer = Math.max(this.loseSightTimer, this.config.loseSightDuration)
L6673:             if (playerContext?.playerWorldPos) {
L6674:               this.lastKnownPlayerPos = { ...playerContext.playerWorldPos }
L6675:               this.lastKnownPlayerCell = playerContext.playerGridCell
L6676:                 ? { ...playerContext.playerGridCell }
L6677:                 : worldToGrid(playerContext.playerWorldPos.x, playerContext.playerWorldPos.z, this.maze)
L6678:             }
L6679:             this.repathCooldown = 0
L6680:             this._needsImmediateRepath = true
L6681:             break
L6682:           }
L6683:         } else if (perception.canHear) {
L6684:           const soundWorld = playerContext?.soundEvent?.position || playerContext?.playerWorldPos || null
L6685:           if (soundWorld && Number.isFinite(soundWorld.x) && Number.isFinite(soundWorld.z)) {
L6686:             this._lastHeardWorldPos = { x: soundWorld.x, y: 0, z: soundWorld.z }
L6687:           }
L6688:           const soundCell =
L6689:             perception.heardCell ||
L6690:             playerContext.playerGridCell ||
L6691:             worldToGrid(playerContext.playerWorldPos.x, playerContext.playerWorldPos.z, this.maze)
L6692:           if (soundCell) {
L6693:             this._recordInvestigatedSound(playerContext, perception)
L6694:             this.state = ENEMY_STATES.INVESTIGATE
L6695:             this.investigateTarget = soundCell
L6696:             this._tryNavigateToCell(soundCell, {
L6697:               runtimeOptions,
L6698:               urgent: true,
L6699:               targetWorldPos: this._lastHeardWorldPos,
L6700:             })
L6701:             break
L6702:           }
L6703:         } else {
L6704:           this.awareness = Math.max(0, this.awareness - scaledDelta * 1.5)
L6705:         }
L6706: 
L6707:         // Phantoms scan slightly side-to-side while stalking corridors (smoothly damped)
L6708:         const rig = this.mesh?.userData?.rig
L6709:         if (rig?.headPivot) {
L6710:           const targetHeadY =
L6711:             this.type === ENEMY_TYPES.PHANTOM
L6712:               ? Math.sin(this.stridePhase * 0.5) * 0.35 * motionScale
L6713:               : 0
L6714:           rig.headPivot.rotation.y +=
L6715:             (targetHeadY - rig.headPivot.rotation.y) * (1 - Math.exp(-8 * scaledDelta))
L6716:         }
L6717: 
L6718:         let awaitingDeferredPatrolPath = false
L6719:         if (this.currentPathWaypoints.length === 0 && this.patrolRoute.length > 0) {
L6720:           const targetPatrol = this.patrolRoute[this.currentPatrolIndex]
L6721:           if (!targetPatrol || !isCellWalkable(targetPatrol.row, targetPatrol.col, this.maze)) {
L6722:             if (this.patrolRoute.length > 1) {
L6723:               this.currentPatrolIndex = (this.currentPatrolIndex + 1) % this.patrolRoute.length
L6724:               this._failedNavAttempts = 0
L6725:             }
L6726:           } else {
L6727:             const curCell = this.getGridCell()
L6728:             const alreadyAtTarget =
L6729:               curCell &&
L6730:               curCell.row === targetPatrol.row &&
L6731:               curCell.col === targetPatrol.col
L6732:             if (!alreadyAtTarget) {
L6733:               const planned = this._tryNavigateToCell(targetPatrol, {
L6734:                 runtimeOptions,
L6735:                 urgent: false,
L6736:               })
L6737:               if (!planned && this.currentPathWaypoints.length === 0) {
L6738:                 if (this._failedNavAttempts >= 2 && this.patrolRoute.length > 1) {
L6739:                   this.currentPatrolIndex = (this.currentPatrolIndex + 1) % this.patrolRoute.length
L6740:                   this._failedNavAttempts = 0
L6741:                 } else {
L6742:                   awaitingDeferredPatrolPath = true
L6743:                 }
L6744:               }
L6745:             } else {
L6746:               this.currentPatrolIndex = (this.currentPatrolIndex + 1) % this.patrolRoute.length
L6747:             }
L6748:           }
L6749:         }
L6750: 
L6751:         if (awaitingDeferredPatrolPath) {
L6752:           this._dampLimbs(scaledDelta)
L6753:         } else {
L6754:           const moveRes = this._moveAlongPath(
L6755:             this.config.patrolSpeed * this.speedMultiplier,
L6756:             delta,
L6757:             { enemyPeers: runtimeOptions?.enemyPeers }
L6758:           )
L6759:           if (moveRes.arrived) {
L6760:             this.state = ENEMY_STATES.IDLE
L6761:             this.idleTimer = this.config.idleDuration
L6762:             this.currentPathWaypoints = []
L6763:             this.currentPathIndex = 0
L6764:           }
L6765:         }
L6766:         break
L6767:       }
L6768:     }
L6769: 
L6770:     // Keep eye sensor light and color synced with AI state
L6771:     updateEnemyVisualState(this.mesh, this.state, {
L6772:       stunned: this.isStunned,
L6773:       slowed: this.isTimeSlowed,
L6774:     })
L6775:     this._skipFarVisualArticulation = false
L6776: 
L6777:     return {
L6778:       attackHit,
L6779:       state: this.state,
L6780:       enemyType: this.type,
L6781:       worldPos: { ...this.worldPos },
L6782:       isStunned: this.isStunned,
L6783:       isTimeSlowed: this.isTimeSlowed,
L6784:       speedMultiplier: this.speedMultiplier,
L6785:       isWatchersEyeRevealed: this.isWatchersEyeRevealed,
L6786:     }
L6787:   }
L6788: 
```
