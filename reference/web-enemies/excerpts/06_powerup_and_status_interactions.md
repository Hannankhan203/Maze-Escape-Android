# Excerpt 06: Powerup & Status Interactions — Echo Pulse, Time Fragment, Phantom Veil, Watcher's Eye & Warding Charm

Verbatim excerpts tracing how every powerup affects enemy state, perception, time-dilation, minimap tracking, wireframe reveal overlays, and damage absorption.

## Powerup Definitions & Default Effect Durations
- **Original Source**: `src/game/mechanics/powerups.js`
- **Reference Copy**: `src/game/mechanics/powerups.js (direct reference; not duplicated into reference/web-enemies)`
- **Line Span**: `L1-L96`
- **Notes**: Canonical constants for phantom_veil, time_fragment, watchers_eye, and warding_charm.

```javascript
L1: import { CELL_TYPES } from '../generation/mazeConfig.js'
L2: import { isWithinBounds } from './gridBounds.js'
L3: 
L4: export const POWERUP_TYPES = {
L5:   WALL_PASS: 'wall_pass',
L6:   ECHO_REVEAL: 'echo_reveal',
L7:   COIN_MAGNET: 'coin_magnet',
L8: }
L9: 
L10: export const POWERUP_CONFIG = {
L11:   [POWERUP_TYPES.WALL_PASS]: {
L12:     type: POWERUP_TYPES.WALL_PASS,
L13:     label: 'Wall Pass',
L14:     shortLabel: 'Phase',
L15:     shortcut: 'Space',
L16:     description: 'Cross one interior wall on your next blocked move.',
L17:     durationMs: 0,
L18:   },
L19:   [POWERUP_TYPES.ECHO_REVEAL]: {
L20:     type: POWERUP_TYPES.ECHO_REVEAL,
L21:     label: 'Echo Reveal',
L22:     shortLabel: 'Echo',
L23:     shortcut: 'E',
L24:     description: 'Reveals the BFS shortest route to the exit gate.',
L25:     durationMs: 4500,
L26:   },
L27:   [POWERUP_TYPES.COIN_MAGNET]: {
L28:     type: POWERUP_TYPES.COIN_MAGNET,
L29:     label: 'Coin Magnet',
L30:     shortLabel: 'Magnet',
L31:     shortcut: 'Q',
L32:     description: 'Pulls nearby unobstructed coins within 2 tiles.',
L33:     durationMs: 6000,
L34:     radius: 2,
L35:   },
L36: }
L37: 
L38: export function createInitialInventory() {
L39:   return {
L40:     [POWERUP_TYPES.WALL_PASS]: 0,
L41:     [POWERUP_TYPES.ECHO_REVEAL]: 0,
L42:     [POWERUP_TYPES.COIN_MAGNET]: 0,
L43:   }
L44: }
L45: 
L46: export function createInitialActiveEffects() {
L47:   return {
L48:     wallPassArmed: false,
L49:     echoRevealRemainingMs: 0,
L50:     magnetRemainingMs: 0,
L51:   }
L52: }
L53: 
L54: /**
L55:  * Checks whether a single-use Wall Pass can cross an interior wall tile
L56:  * at (wallRow, wallCol) along `delta` and land on a walkable tile beyond it.
L57:  * Outer boundary walls and multi-wall blocks are always rejected.
L58:  */
L59: export function resolveWallPassStep(grid, wallRow, wallCol, delta) {
L60:   if (!Array.isArray(grid) || grid.length < 3 || !delta) {
L61:     return { allowed: false, reason: 'invalid', landing: null }
L62:   }
L63: 
L64:   const rows = grid.length
L65:   const cols = grid[0]?.length || 0
L66: 
L67:   // Never allow crossing the outer maze perimeter
L68:   const isOuterBoundary =
L69:     wallRow <= 0 ||
L70:     wallRow >= rows - 1 ||
L71:     wallCol <= 0 ||
L72:     wallCol >= cols - 1
L73: 
L74:   if (isOuterBoundary) {
L75:     return { allowed: false, reason: 'boundary', landing: null }
L76:   }
L77: 
L78:   const beyondRow = wallRow + delta.row
L79:   const beyondCol = wallCol + delta.col
L80: 
L81:   if (!isWithinBounds(grid, beyondRow, beyondCol)) {
L82:     return { allowed: false, reason: 'boundary', landing: null }
L83:   }
L84: 
L85:   if (grid[beyondRow][beyondCol] !== CELL_TYPES.PATH) {
L86:     return { allowed: false, reason: 'wall', landing: null }
L87:   }
L88: 
L89:   return {
L90:     allowed: true,
L91:     reason: null,
L92:     wallTile: { row: wallRow, col: wallCol },
L93:     landing: { row: beyondRow, col: beyondCol },
L94:   }
L95: }
L96: 
```

## EnemyAgent Stun (Echo Pulse) & Time Fragment / Watcher's Eye Visual Reveal
- **Original Source**: `src/game/three/EnemyAgent.js`
- **Reference Copy**: `reference/web-enemies/shared/EnemyAgent.js`
- **Line Span**: `L1431-L1600`
- **Notes**: applyStun, applyTimeSlow, setWatchersEyeHighlight, and status light/emissive tinting.

```javascript
L1431:   setWatchersEyeReveal(revealed, elapsedSec = this._spectralTime) {
L1432:     this.isWatchersEyeRevealed = Boolean(revealed)
L1433:     if (this.mesh) {
L1434:       setEnemyWatchersEyeReveal(this.mesh, this.isWatchersEyeRevealed, elapsedSec)
L1435:     }
L1436:     return this.isWatchersEyeRevealed
L1437:   }
L1438: 
L1439:   clearTemporaryEffects() {
L1440:     this.isTimeSlowed = false
L1441:     this.speedMultiplier = 1.0
L1442:     this.isStunned = false
L1443:     this.stunTimer = 0
L1444:     this._preStunState = null
L1445:     this._lastStunEventId = null
L1446:     this.setWatchersEyeReveal(false, 0)
L1447:     if (this.mesh) {
L1448:       updateEnemyVisualState(this.mesh, this.state, {
L1449:         stunned: false,
L1450:         slowed: false,
L1451:       })
L1452:     }
L1453:   }
L1454: 
L1455:   isIncapacitated() {
L1456:     return Boolean(
L1457:       !this.isDisposed &&
L1458:         this.state === ENEMY_STATES.INCAPACITATED &&
L1459:         this.incapacitationTimer > 0
L1460:     )
L1461:   }
L1462: 
L1463:   applyStun(durationSec = ECHO_PULSE_STUN_DURATION_SEC, eventId = null) {
L1464:     if (this.isDisposed || this.isIncapacitated()) return false
L1465:     if (
L1466:       eventId !== null &&
L1467:       eventId !== undefined &&
L1468:       this._lastStunEventId === eventId
L1469:     ) {
L1470:       return false
L1471:     }
L1472: 
L1473:     const safeDuration = Math.max(0, Number(durationSec) || 0)
L1474:     if (safeDuration <= 0) return false
L1475: 
L1476:     if (eventId !== null && eventId !== undefined) {
L1477:       this._lastStunEventId = eventId
L1478:     }
L1479: 
L1480:     if (!this.isStunned) {
L1481:       if (this.state === ENEMY_STATES.ATTACK) {
L1482:         this.attackTimer = 0
L1483:         this.hasDealtDamageInAttack = false
L1484:         this._activeAttackVariation = null
L1485:         this._preStunState = ENEMY_STATES.CHASE
L1486:         this.state = ENEMY_STATES.CHASE
L1487:       } else {
L1488:         this._preStunState = this.state
L1489:       }
L1490:     }
L1491: 
L1492:     this.isStunned = true
L1493:     this.stunTimer = Math.max(this.stunTimer || 0, safeDuration)
L1494:     if (this.mesh) {
L1495:       updateEnemyVisualState(this.mesh, this.state, {
L1496:         stunned: true,
L1497:         slowed: this.isTimeSlowed,
L1498:       })
L1499:     }
L1500:     return true
L1501:   }
L1502: 
L1503:   _captureIncapStartPose() {
L1504:     const rig = this.mesh?.userData?.rig
L1505:     const p = this._incapStartPose
L1506:     if (!rig || !p) return
L1507: 
L1508:     const hipY = rig.restPose?.hipHeight ?? 1.0
L1509:     p.upperY = rig.upperBodyPivot?.position?.y ?? hipY
L1510:     p.lLegY = rig.leftLegPivot?.position?.y ?? hipY
L1511:     p.rLegY = rig.rightLegPivot?.position?.y ?? hipY
L1512:     p.uRx = rig.upperBodyPivot?.rotation?.x ?? 0
L1513:     p.uRy = rig.upperBodyPivot?.rotation?.y ?? 0
L1514:     p.uRz = rig.upperBodyPivot?.rotation?.z ?? 0
L1515:     p.lowerRobeRx = rig.lowerRobePivot?.rotation?.x ?? 0
L1516:     p.lowerRobeRz = rig.lowerRobePivot?.rotation?.z ?? 0
L1517:     p.nRx = rig.neckPivot?.rotation?.x ?? 0
L1518:     p.nRy = rig.neckPivot?.rotation?.y ?? 0
L1519:     p.nRz = rig.neckPivot?.rotation?.z ?? 0
L1520:     p.hRx = rig.headPivot?.rotation?.x ?? 0
L1521:     p.hRy = rig.headPivot?.rotation?.y ?? 0
L1522:     p.hRz = rig.headPivot?.rotation?.z ?? 0
L1523:     p.lArmRx = rig.leftArmPivot?.rotation?.x ?? 0
L1524:     p.lArmRy = rig.leftArmPivot?.rotation?.y ?? 0
L1525:     p.lArmRz = rig.leftArmPivot?.rotation?.z ?? 0
L1526:     p.rArmRx = rig.rightArmPivot?.rotation?.x ?? 0
L1527:     p.rArmRy = rig.rightArmPivot?.rotation?.y ?? 0
L1528:     p.rArmRz = rig.rightArmPivot?.rotation?.z ?? 0
L1529:     p.lElbRx = rig.leftElbowPivot?.rotation?.x ?? 0
L1530:     p.lElbRy = rig.leftElbowPivot?.rotation?.y ?? 0
L1531:     p.lElbRz = rig.leftElbowPivot?.rotation?.z ?? 0
L1532:     p.rElbRx = rig.rightElbowPivot?.rotation?.x ?? 0
L1533:     p.rElbRy = rig.rightElbowPivot?.rotation?.y ?? 0
L1534:     p.rElbRz = rig.rightElbowPivot?.rotation?.z ?? 0
L1535:     p.lWrRx = rig.leftWristPivot?.rotation?.x ?? 0
L1536:     p.lWrRy = rig.leftWristPivot?.rotation?.y ?? 0
L1537:     p.lWrRz = rig.leftWristPivot?.rotation?.z ?? 0
L1538:     p.rWrRx = rig.rightWristPivot?.rotation?.x ?? 0
L1539:     p.rWrRy = rig.rightWristPivot?.rotation?.y ?? 0
L1540:     p.rWrRz = rig.rightWristPivot?.rotation?.z ?? 0
L1541:     p.lLegRx = rig.leftLegPivot?.rotation?.x ?? 0
L1542:     p.lLegRz = rig.leftLegPivot?.rotation?.z ?? 0
L1543:     p.rLegRx = rig.rightLegPivot?.rotation?.x ?? 0
L1544:     p.rLegRz = rig.rightLegPivot?.rotation?.z ?? 0
L1545:     p.lKneeRx = rig.leftKneePivot?.rotation?.x ?? 0
L1546:     p.rKneeRx = rig.rightKneePivot?.rotation?.x ?? 0
L1547:   }
L1548: 
L1549:   _restoreRigRestHeightAndStance() {
L1550:     const rig = this.mesh?.userData?.rig
L1551:     if (!rig) return
L1552:     const hipY = rig.restPose?.hipHeight ?? 1.0
L1553:     if (this.mesh) {
L1554:       this.mesh.position.y = 0
L1555:     }
L1556:     if (rig.upperBodyPivot) {
L1557:       if (this.type === ENEMY_TYPES.PHANTOM) {
L1558:         rig.upperBodyPivot.rotation.set(-0.14, 0.05, -0.055)
L1559:       } else if (this.type === ENEMY_TYPES.REVENANT) {
L1560:         rig.upperBodyPivot.rotation.set(-0.11, 0, 0.035)
L1561:       } else {
L1562:         rig.upperBodyPivot.rotation.set(0, 0, 0)
L1563:       }
L1564:       if (rig.restPose?.hipHeight !== undefined) {
L1565:         rig.upperBodyPivot.position.y = hipY
L1566:       }
L1567:     }
L1568:     if (rig.lowerRobePivot) {
L1569:       rig.lowerRobePivot.rotation.set(0, 0, 0)
L1570:       rig.lowerRobePivot.scale.set(1, 1, 1)
L1571:     }
L1572:     if (rig.shroudPivot) {
L1573:       rig.shroudPivot.rotation.set(0, 0, 0)
L1574:       rig.shroudPivot.scale.set(1, 1, 1)
L1575:     }
L1576:     if (rig.neckPivot) rig.neckPivot.rotation.set(0, 0, 0)
L1577:     if (rig.headPivot) rig.headPivot.rotation.set(0, 0, 0)
L1578:     if (rig.leftElbowPivot) rig.leftElbowPivot.rotation.set(0, 0, 0)
L1579:     if (rig.rightElbowPivot) rig.rightElbowPivot.rotation.set(0, 0, 0)
L1580:     if (rig.leftWristPivot) rig.leftWristPivot.rotation.set(0, 0, 0)
L1581:     if (rig.rightWristPivot) rig.rightWristPivot.rotation.set(0, 0, 0)
L1582:     if (rig.leftKneePivot) rig.leftKneePivot.rotation.set(0, 0, 0)
L1583:     if (rig.rightKneePivot) rig.rightKneePivot.rotation.set(0, 0, 0)
L1584:     if (rig.leftArmPivot) rig.leftArmPivot.rotation.set(0, 0, 0)
L1585:     if (rig.rightArmPivot) rig.rightArmPivot.rotation.set(0, 0, 0)
L1586:     if (rig.leftLegPivot) {
L1587:       rig.leftLegPivot.rotation.set(0, 0, 0)
L1588:       if (this.type === ENEMY_TYPES.PHANTOM && rig.restPose?.hipHeight !== undefined) {
L1589:         rig.leftLegPivot.position.y = hipY
L1590:       }
L1591:     }
L1592:     if (rig.rightLegPivot) {
L1593:       rig.rightLegPivot.rotation.set(0, 0, 0)
L1594:       if (this.type === ENEMY_TYPES.PHANTOM && rig.restPose?.hipHeight !== undefined) {
L1595:         rig.rightLegPivot.position.y = hipY
L1596:       }
L1597:     }
L1598:     this._dampLimbs(10)
L1599:   }
L1600: 
```

## EnemyManager Echo Pulse Blast & Time Fragment Speed Dilation
- **Original Source**: `src/game/three/EnemyManager.js`
- **Reference Copy**: `reference/web-enemies/shared/EnemyManager.js`
- **Line Span**: `L429-L596`
- **Notes**: applyEchoPulse 2.5D radius calculation and Time Fragment 0.5x delta scale.

```javascript
L429:   /**
L430:    * Clears temporary collectible effects (Time Fragment slow, Watcher's Eye reveal,
L431:    * Echo Pulse stun) without resetting core enemy positions or patrol routes.
L432:    */
L433:   clearTemporaryEffects() {
L434:     if (this.isDisposed) return
L435:     for (const agent of this.enemies.values()) {
L436:       agent.clearTemporaryEffects?.()
L437:     }
L438:   }
L439: 
L440:   /**
L441:    * Applies an Echo Pulse stun centered at `originWorldPos`, affecting enemies within
L442:    * `radiusTiles` without allowing duplicate application from a single eventId.
L443:    */
L444:   applyEchoPulse(originWorldPos, options = {}) {
L445:     if (this.isDisposed || !originWorldPos) {
L446:       return { stunnedCount: 0, stunnedIds: [], duplicate: false }
L447:     }
L448: 
L449:     const eventId = options?.eventId ?? null
L450:     if (eventId !== null && eventId !== undefined) {
L451:       if (this._appliedEchoPulseIds.has(eventId)) {
L452:         return { stunnedCount: 0, stunnedIds: [], duplicate: true }
L453:       }
L454:       this._appliedEchoPulseIds.add(eventId)
L455:       if (this._appliedEchoPulseIds.size > 64) {
L456:         const oldest = this._appliedEchoPulseIds.values().next().value
L457:         this._appliedEchoPulseIds.delete(oldest)
L458:       }
L459:     }
L460: 
L461:     const radiusTiles =
L462:       Number.isFinite(Number(options?.radiusTiles)) && Number(options.radiusTiles) > 0
L463:         ? Number(options.radiusTiles)
L464:         : ECHO_PULSE_RADIUS_TILES
L465:     const durationSec =
L466:       Number.isFinite(Number(options?.durationSec)) && Number(options.durationSec) > 0
L467:         ? Number(options.durationSec)
L468:         : ECHO_PULSE_STUN_DURATION_SEC
L469:     const radiusWorld = radiusTiles * CELL_SIZE
L470: 
L471:     const stunnedIds = []
L472:     for (const agent of this.enemies.values()) {
L473:       const pos = agent.worldPos
L474:       if (!pos) continue
L475:       const dist = Math.hypot(pos.x - originWorldPos.x, pos.z - originWorldPos.z)
L476:       if (dist <= radiusWorld) {
L477:         if (agent.applyStun?.(durationSec, eventId)) {
L478:           stunnedIds.push(agent.id)
L479:         }
L480:       }
L481:     }
L482: 
L483:     return {
L484:       stunnedCount: stunnedIds.length,
L485:       stunnedIds,
L486:       duplicate: false,
L487:     }
L488:   }
L489: 
L490:   /**
L491:    * Dynamically adjusts the active enemy ocular PointLight budget without
L492:    * rebuilding enemies or interrupting AI states.
L493:    */
L494:   setMaxEnemyLights(maxLights) {
L495:     if (this.isDisposed) return 0
L496:     const limit = Number.isFinite(maxLights)
L497:       ? Math.max(0, Math.floor(maxLights))
L498:       : Infinity
L499:     this.config.maxEnemyLights = limit
L500: 
L501:     let activeCount = 0
L502:     for (const agent of this.enemies.values()) {
L503:       const enabled = activeCount < limit
L504:       if (setEnemySensorLightEnabled(agent.getMesh(), enabled)) {
L505:         activeCount += 1
L506:       }
L507:     }
L508:     return activeCount
L509:   }
L510: 
L511:   setParticlesEnabled(enabled) {
L512:     if (this.isDisposed) return false
L513:     const next = Boolean(enabled)
L514:     this.config.particlesEnabled = next
L515:     this._runtimeFrameOptions.particlesEnabled = next
L516:     for (const agent of this.enemies.values()) {
L517:       agent.setParticlesEnabled?.(next)
L518:     }
L519:     return next
L520:   }
L521: 
L522:   setReducedMotion(enabled) {
L523:     if (this.isDisposed) return false
L524:     const next = Boolean(enabled)
L525:     this.config.reducedMotion = next
L526:     this._runtimeFrameOptions.reducedMotion = next
L527:     for (const agent of this.enemies.values()) {
L528:       agent.setReducedMotion?.(next)
L529:     }
L530:     return next
L531:   }
L532: 
L533:   /**
L534:    * Updates all active enemy agents in the scene animation loop, collecting any attack hits.
L535:    */
L536:   update(delta = 0, playerContext = null, runtimeOptions = null) {
L537:     if (this.isDisposed || this.enemies.size === 0 || delta <= 0) {
L538:       return EMPTY_ENEMY_UPDATE_RESULT
L539:     }
L540: 
L541:     if (typeof runtimeOptions?.reducedMotion === 'boolean') {
L542:       const rm = Boolean(runtimeOptions.reducedMotion)
L543:       if (rm !== this.config.reducedMotion) {
L544:         this.setReducedMotion(rm)
L545:       }
L546:     }
L547:     if (typeof runtimeOptions?.particlesEnabled === 'boolean') {
L548:       const pe = Boolean(runtimeOptions.particlesEnabled)
L549:       if (pe !== this.config.particlesEnabled) {
L550:         this.setParticlesEnabled(pe)
L551:       }
L552:     }
L553: 
L554:     const maxRepathsPerFrame = Number.isInteger(this.config.maxRepathsPerFrame)
L555:       ? Math.max(1, this.config.maxRepathsPerFrame)
L556:       : 1
L557:     this._repathBudget.remaining = maxRepathsPerFrame
L558: 
L559:     this._peerList.length = 0
L560:     for (const agent of this.enemies.values()) {
L561:       if (agent && !agent.isDisposed && agent.worldPos) {
L562:         this._peerList.push(agent)
L563:       }
L564:     }
L565: 
L566:     let attackHits = null
L567:     let recoveredEnemies = null
L568:     for (const agent of this.enemies.values()) {
L569:       const res = agent.update(delta, playerContext, this._runtimeFrameOptions)
L570:       if (res?.attackHit) {
L571:         if (!attackHits) attackHits = []
L572:         attackHits.push(res.attackHit)
L573:       }
L574:       if (res?.recoveredFromIncapacitation) {
L575:         if (!recoveredEnemies) recoveredEnemies = []
L576:         recoveredEnemies.push({
L577:           enemyId: agent.id,
L578:           enemyType: normalizeFlareEnemyType(res.enemyType || agent.type) || agent.type,
L579:           worldPos: res.worldPos ? { x: res.worldPos.x, z: res.worldPos.z } : null,
L580:         })
L581:       }
L582:     }
L583: 
L584:     if (this._peerList.length >= 2 && this.maze) {
L585:       this._resolveEnemySeparation(delta)
L586:     }
L587: 
L588:     if (!attackHits && !recoveredEnemies) {
L589:       return EMPTY_ENEMY_UPDATE_RESULT
L590:     }
L591:     return {
L592:       attackHits: attackHits || EMPTY_ENEMY_ATTACK_HITS,
L593:       recoveredEnemies: recoveredEnemies || EMPTY_RECOVERED_ENEMIES,
L594:     }
L595:   }
L596: 
```

## MazeSceneEngine Active Effects & triggerEchoPulse Entry Point
- **Original Source**: `src/game/three/MazeSceneEngine.js`
- **Reference Copy**: `reference/web-enemies/integration/MazeSceneEngine.js`
- **Line Span**: `L2475-L2675`
- **Notes**: Active effect sync and player Echo Pulse invocation.

```javascript
L2475:       this.horrorDirector?.setPaused(Boolean(this.isPaused))
L2476:     }
L2477:     this._notifyStealthChange(true)
L2478:   }
L2479: 
L2480:   setActiveEffects(activeEffects = null) {
L2481:     if (this.isDisposed) return
L2482:     this._activeEffects =
L2483:       activeEffects && typeof activeEffects === 'object'
L2484:         ? { ...activeEffects }
L2485:         : null
L2486:     this._syncSpiritLanternLighting(0)
L2487:   }
L2488: 
L2489:   getSpiritLanternState() {
L2490:     const remainingMs =
L2491:       !this.isGameOver && !this.hasWon
L2492:         ? this._activeEffects?.spiritLanternRemainingMs || 0
L2493:         : 0
L2494:     return {
L2495:       active: Boolean(!this.isDisposed && remainingMs > 0),
L2496:       lightVisible: Boolean(this._spiritLanternLight?.visible),
L2497:       lightIntensity: this._spiritLanternLight?.intensity || 0,
L2498:       applied: this._spiritLanternApplied,
L2499:       blend: this._spiritLanternBlend,
L2500:       fogDensity: this._environment?.fog?.density ?? null,
L2501:     }
L2502:   }
L2503: 
L2504:   _syncSpiritLanternLighting(deltaSec = 0, options = {}) {
L2505:     if (this.isDisposed) return
L2506:     const remainingMs =
L2507:       !this.isGameOver && !this.hasWon
L2508:         ? this._activeEffects?.spiritLanternRemainingMs || 0
L2509:         : 0
L2510:     const isActive = remainingMs > 0
L2511:     const immediate = Boolean(options?.immediate)
L2512:     const safeDt = Number.isFinite(deltaSec) && deltaSec > 0 ? deltaSec : 0
L2513:     const rampDurationSec = 0.38
L2514: 
L2515:     if (immediate) {
L2516:       this._spiritLanternBlend = isActive ? 1 : 0
L2517:     } else if (isActive) {
L2518:       if (this._spiritLanternBlend <= 0) {
L2519:         // Minimal initial glow without popping fog or culling distance on frame 0
L2520:         this._spiritLanternBlend = 0.05
L2521:       }
L2522:       if (safeDt > 0 && this._spiritLanternBlend < 1) {
L2523:         this._spiritLanternBlend = Math.min(
L2524:           1,
L2525:           this._spiritLanternBlend + safeDt / rampDurationSec
L2526:         )
L2527:       }
L2528:     } else if (safeDt > 0 && this._spiritLanternBlend > 0) {
L2529:       this._spiritLanternBlend = Math.max(
L2530:         0,
L2531:         this._spiritLanternBlend - safeDt / rampDurationSec
L2532:       )
L2533:     }
L2534: 
L2535:     const blend = Math.max(0, Math.min(1, this._spiritLanternBlend))
L2536:     const ease = blend * blend * (3 - 2 * blend)
L2537: 
L2538:     if (this._spiritLanternLight) {
L2539:       // Keep permanently visible so Three.js NUM_POINT_LIGHTS stays constant and never triggers mid-run shader recompilation.
L2540:       if (!this._spiritLanternLight.visible) {
L2541:         this._spiritLanternLight.visible = true
L2542:       }
L2543:       if (blend > 0) {
L2544:         this._spiritLanternLight.position.set(
L2545:           this._playerWorldPos.x,
L2546:           this._playerWorldPos.y + 1.85,
L2547:           this._playerWorldPos.z
L2548:         )
L2549:         const pulse = this.horrorDirector?.reducedMotion
L2550:           ? 0
L2551:           : Math.sin(this._elapsedSec * 5.2) * 0.45
L2552:         this._spiritLanternLight.intensity = Math.max(
L2553:           isActive ? 0.15 : 0,
L2554:           (7.2 + pulse) * ease
L2555:         )
L2556:       } else {
L2557:         this._spiritLanternLight.intensity = 0
L2558:       }
L2559:     }
L2560: 
L2561:     if (this._devBrightnessOverride) {
L2562:       this._spiritLanternApplied = false
L2563:       return
L2564:     }
L2565: 
L2566:     const lights = this._environment?.lights
L2567:     const cfg = this._environment?.config
L2568:     const fog = this._environment?.fog
L2569:     if (blend > 0) {
L2570:       if (lights && cfg) {
L2571:         const lightsUnderHorror = Boolean(this.horrorDirector?._lightsModified)
L2572:         if (lights.ambientLight) {
L2573:           const targetAmbient = cfg.ambientIntensity + 0.34 * ease
L2574:           lights.ambientLight.intensity = lightsUnderHorror
L2575:             ? Math.max(lights.ambientLight.intensity, targetAmbient)
L2576:             : targetAmbient
L2577:         }
L2578:         if (lights.hemiLight) {
L2579:           const targetHemi = cfg.hemiIntensity + 0.56 * ease
L2580:           lights.hemiLight.intensity = lightsUnderHorror
L2581:             ? Math.max(lights.hemiLight.intensity, targetHemi)
L2582:             : targetHemi
L2583:         }
L2584:         if (lights.fillLight) {
L2585:           const targetFill = (cfg.fillIntensity ?? 0) + 0.38 * ease
L2586:           lights.fillLight.intensity = lightsUnderHorror
L2587:             ? Math.max(lights.fillLight.intensity, targetFill)
L2588:             : targetFill
L2589:         }
L2590:       }
L2591:       if (fog?.isFogExp2 && Number.isFinite(cfg?.fogDensity)) {
L2592:         fog.density = cfg.fogDensity * (1 - 0.48 * ease)
L2593:       }
L2594:       this._spiritLanternApplied = true
L2595:     } else if (this._spiritLanternApplied) {
L2596:       this._spiritLanternApplied = false
L2597:       if (lights && cfg && !this.horrorDirector?._lightsModified) {
L2598:         if (lights.ambientLight) {
L2599:           lights.ambientLight.intensity = cfg.ambientIntensity
L2600:         }
L2601:         if (lights.hemiLight) {
L2602:           lights.hemiLight.intensity = cfg.hemiIntensity
L2603:         }
L2604:         if (lights.fillLight) {
L2605:           lights.fillLight.intensity = cfg.fillIntensity ?? 0
L2606:         }
L2607:       }
L2608:       if (fog?.isFogExp2 && Number.isFinite(cfg?.fogDensity)) {
L2609:         fog.density = cfg.fogDensity
L2610:       }
L2611:     }
L2612:   }
L2613: 
L2614:   triggerEchoPulse(worldPos = null, options = {}) {
L2615:     if (this.isDisposed) {
L2616:       return { stunnedCount: 0, stunnedIds: [], duplicate: false }
L2617:     }
L2618: 
L2619:     const eventId = options?.eventId ?? null
L2620:     if (eventId !== null && eventId !== undefined) {
L2621:       if (this._handledEchoPulseIds.has(eventId)) {
L2622:         return { stunnedCount: 0, stunnedIds: [], duplicate: true }
L2623:       }
L2624:       this._handledEchoPulseIds.add(eventId)
L2625:       if (this._handledEchoPulseIds.size > 64) {
L2626:         const oldest = this._handledEchoPulseIds.values().next().value
L2627:         this._handledEchoPulseIds.delete(oldest)
L2628:       }
L2629:     }
L2630: 
L2631:     const origin = worldPos || this._playerWorldPos
L2632:     const stunResult = this.enemyManager
L2633:       ? this.enemyManager.applyEchoPulse(origin, options)
L2634:       : { stunnedCount: 0, stunnedIds: [], duplicate: false }
L2635: 
L2636:     this.collectibleManager?.spawnEchoPulse?.(origin, {
L2637:       radiusTiles: options?.radiusTiles || 6,
L2638:       durationSec: 0.9,
L2639:     })
L2640: 
L2641:     return stunResult
L2642:   }
L2643: 
L2644:   handleGameEvent(event) {
L2645:     if (this.isDisposed) return false
L2646: 
L2647:     let handledEchoPulse = false
L2648:     if (event?.echoPulse && event?.type !== 'item_collected') {
L2649:       const cell = event.echoPulse?.position || null
L2650:       const origin =
L2651:         cell &&
L2652:         this._currentMaze &&
L2653:         Number.isInteger(cell.row) &&
L2654:         Number.isInteger(cell.col)
L2655:           ? gridToWorld(cell.row, cell.col, this._currentMaze) || this._playerWorldPos
L2656:           : this._playerWorldPos
L2657:       const res = this.triggerEchoPulse(origin, {
L2658:         eventId: event.id,
L2659:         radiusTiles: event.echoPulse?.radius || 6,
L2660:         durationSec: (event.echoPulse?.duration || 2000) / 1000,
L2661:       })
L2662:       handledEchoPulse = !res?.duplicate
L2663:     }
L2664: 
L2665:     const audioHandled = Boolean(this.audioEngine?.handleGameEvent(event))
L2666:     return audioHandled || handledEchoPulse
L2667:   }
L2668: 
L2669:   getAudioEngine() {
L2670:     return this.audioEngine
L2671:   }
L2672: 
L2673:   unlockAudio() {
L2674:     if (this.isDisposed || !this.audioEngine) return false
L2675:     return this.audioEngine.unlock()
```

## Minimap Watcher's Eye 10-Tile Threat Reveal Logic
- **Original Source**: `src/game/mechanics/minimap.js`
- **Reference Copy**: `reference/web-enemies/integration/minimap.js`
- **Line Span**: `L455-L595`
- **Notes**: WATCHERS_EYE_REVEAL_RADIUS_TILES = 10 filtering, excluding incapacitated enemies when revealed.

```javascript
L455: 
L456: /**
L457:  * Centralizes enemy visibility on the minimap to prevent wallhacks:
L458:  * - Enemies are visible when Watcher's Eye is active (within WATCHERS_EYE_REVEAL_RADIUS_TILES = 10 tiles,
L459:  *   or if the enemy agent has `isWatchersEyeRevealed === true`).
L460:  * - Otherwise, enemies are visible ONLY if their cell has been discovered AND they are within
L461:  *   direct unobstructed corridor line-of-sight (`ENEMY_DIRECT_SIGHT_RADIUS_TILES = 5` tiles) of the player.
L462:  * - Enemies in unexplored areas (when Watcher's Eye is inactive) or behind walls out of sight
L463:  *   remain strictly concealed.
L464:  */
L465: export function resolveVisibleMinimapEnemies({
L466:   maze,
L467:   exploration,
L468:   enemies = [],
L469:   playerCell = null,
L470:   playerWorldPos = null,
L471:   watchersEyeActive = false,
L472:   activeEffects = null,
L473: } = {}) {
L474:   const dims = getGridDims(maze)
L475:   if (!dims || !exploration) return []
L476: 
L477:   const enemyList = normalizeCollectionToArray(enemies)
L478:   if (enemyList.length === 0) return []
L479: 
L480:   const isWatchersEye = Boolean(
L481:     watchersEyeActive || (activeEffects?.watchersEyeRemainingMs || 0) > 0
L482:   )
L483: 
L484:   let playerRow = Number.isInteger(playerCell?.row)
L485:     ? playerCell.row
L486:     : maze?.start?.row ?? 1
L487:   let playerCol = Number.isInteger(playerCell?.col)
L488:     ? playerCell.col
L489:     : maze?.start?.col ?? 1
L490:   let playerRowFrac = playerRow + 0.5
L491:   let playerColFrac = playerCol + 0.5
L492: 
L493:   if (
L494:     playerWorldPos &&
L495:     Number.isFinite(playerWorldPos.x) &&
L496:     Number.isFinite(playerWorldPos.z)
L497:   ) {
L498:     const originX = -(dims.cols * CELL_SIZE) / 2
L499:     const originZ = -(dims.rows * CELL_SIZE) / 2
L500:     playerColFrac = (playerWorldPos.x - originX) / CELL_SIZE
L501:     playerRowFrac = (playerWorldPos.z - originZ) / CELL_SIZE
L502:     playerRow = Math.max(0, Math.min(dims.rows - 1, Math.floor(playerRowFrac)))
L503:     playerCol = Math.max(0, Math.min(dims.cols - 1, Math.floor(playerColFrac)))
L504:   }
L505: 
L506:   const originX = -(dims.cols * CELL_SIZE) / 2
L507:   const originZ = -(dims.rows * CELL_SIZE) / 2
L508:   const visible = []
L509: 
L510:   for (let i = 0; i < enemyList.length; i += 1) {
L511:     const enemy = enemyList[i]
L512:     if (!enemy || enemy.isDisposed) continue
L513: 
L514:     let row = null
L515:     let col = null
L516:     let rowFrac = null
L517:     let colFrac = null
L518: 
L519:     const wPos = enemy.worldPos || enemy.position || null
L520:     if (wPos && Number.isFinite(wPos.x) && Number.isFinite(wPos.z)) {
L521:       colFrac = (wPos.x - originX) / CELL_SIZE
L522:       rowFrac = (wPos.z - originZ) / CELL_SIZE
L523:       const gridCell = worldToGrid(wPos.x, wPos.z, maze)
L524:       if (gridCell) {
L525:         row = gridCell.row
L526:         col = gridCell.col
L527:       } else {
L528:         row = Math.floor(rowFrac)
L529:         col = Math.floor(colFrac)
L530:       }
L531:     } else if (typeof enemy.getGridCell === 'function') {
L532:       const cell = enemy.getGridCell()
L533:       if (cell && Number.isInteger(cell.row) && Number.isInteger(cell.col)) {
L534:         row = cell.row
L535:         col = cell.col
L536:         rowFrac = row + 0.5
L537:         colFrac = col + 0.5
L538:       }
L539:     } else if (
L540:       Number.isInteger(enemy.row) &&
L541:       Number.isInteger(enemy.col)
L542:     ) {
L543:       row = enemy.row
L544:       col = enemy.col
L545:       rowFrac = row + 0.5
L546:       colFrac = col + 0.5
L547:     } else if (
L548:       enemy.spawnCell &&
L549:       Number.isInteger(enemy.spawnCell.row) &&
L550:       Number.isInteger(enemy.spawnCell.col)
L551:     ) {
L552:       row = enemy.spawnCell.row
L553:       col = enemy.spawnCell.col
L554:       rowFrac = row + 0.5
L555:       colFrac = col + 0.5
L556:     }
L557: 
L558:     if (!isInBounds(row, col, dims.rows, dims.cols)) continue
L559: 
L560:     const distTiles = Math.hypot(
L561:       (rowFrac ?? row + 0.5) - playerRowFrac,
L562:       (colFrac ?? col + 0.5) - playerColFrac
L563:     )
L564: 
L565:     let visibilityReason = null
L566:     if (
L567:       (isWatchersEye && distTiles <= WATCHERS_EYE_REVEAL_RADIUS_TILES) ||
L568:       enemy.isWatchersEyeRevealed === true
L569:     ) {
L570:       visibilityReason = 'watchers_eye'
L571:     } else if (
L572:       isCellDiscovered(exploration, row, col) &&
L573:       hasCorridorLineOfSight(
L574:         maze,
L575:         { row: playerRow, col: playerCol },
L576:         { row, col },
L577:         ENEMY_DIRECT_SIGHT_RADIUS_TILES
L578:       )
L579:     ) {
L580:       visibilityReason = 'line_of_sight'
L581:     }
L582: 
L583:     if (!visibilityReason) continue
L584: 
L585:     visible.push({
L586:       id: enemy.id || `enemy-${i + 1}`,
L587:       type: enemy.type || enemy.archetype || 'wraith',
L588:       row,
L589:       col,
L590:       rowFrac: Math.max(0.5, Math.min(dims.rows - 0.5, rowFrac ?? row + 0.5)),
L591:       colFrac: Math.max(0.5, Math.min(dims.cols - 0.5, colFrac ?? col + 0.5)),
L592:       yaw: Number.isFinite(enemy.yaw) ? enemy.yaw : 0,
L593:       state: enemy.state || 'patrol',
L594:       visibilityReason,
L595:     })
```
