# Excerpt 01: Enemy Registration, Archetype Configs & Level Spawning

Verbatim line-numbered source excerpts covering canonical enemy archetype IDs (`wraith`, `phantom`, `revenant`), base AI config constants, deterministic seeded spawning, start-safety exclusion zones, progressive roster scheduling, level stat scaling, and `EnemyManager` lifecycle spawning.

## Archetype IDs, Normalization & Base AI Configurations
- **Original Source**: `src/game/generation/enemyPlacement.js`
- **Reference Copy**: `reference/web-enemies/integration/enemyPlacement.js`
- **Line Span**: `L1-L189`
- **Notes**: Defines ENEMY_TYPES, normalizeEnemyType, ENEMY_BASE_CONFIG, SAFE_START_RADIUS, ENEMY_PLACEMENT_CONFIG, and start safety exclusion zones.

```javascript
L1: // Canonical enemy archetypes (Wraith, Phantom, Revenant) and deterministic placement engine.
L2: import { createRng, shuffleWithRng } from '../../utils/rng.js'
L3: import { getNavigationClearanceRadius, hasLineOfSightInMaze, isPointClearInMaze } from '../world/gridCollision.js'
L4: import { gridToWorld } from '../world/worldCoords.js'
L5: import { CELL_TYPES } from './mazeConfig.js'
L6: import {
L7:   analyzeWalkableGraph,
L8:   exploreReachableCells,
L9:   findCollisionAwarePath,
L10:   getPocketBehindBlockedCells,
L11: } from './pathfinder.js'
L12: import {
L13:   areCellsDirectlyOpen,
L14:   getHazardFootprint,
L15:   isCorridorSealingHazardType,
L16: } from './placementCoexistence.js'
L17: import { sortCandidatesByPreference } from './placementPreferences.js'
L18: 
L19: export const ENEMY_TYPES = {
L20:   WRAITH: 'wraith',
L21:   PHANTOM: 'phantom',
L22:   REVENANT: 'revenant',
L23: }
L24: 
L25: export const ENEMY_ARCHETYPES = {
L26:   [ENEMY_TYPES.WRAITH]: {
L27:     type: ENEMY_TYPES.WRAITH,
L28:     label: 'Wraith',
L29:     patrolSpeed: 2.5,
L30:     investigateSpeed: 3.5,
L31:     chaseSpeed: 5.15,
L32:     turnSpeed: 7.5,
L33:     radius: 0.55,
L34:     visionRange: 13.5,
L35:     visionFov: Math.PI * 0.65,
L36:     closeProximityRange: 1.65,
L37:     hearingSprintRange: 11.0,
L38:     hearingWalkRange: 4.5,
L39:     detectionDelay: 0.32,
L40:     loseSightDuration: 2.35,
L41:     searchDuration: 3.2,
L42:     idleDuration: 1.8,
L43:     attackRange: 1.35,
L44:     attackDuration: 0.8,
L45:     attackHitDelay: 0.38,
L46:     attackCooldown: 1.75,
L47:     attackDamage: 25,
L48:   },
L49:   [ENEMY_TYPES.PHANTOM]: {
L50:     type: ENEMY_TYPES.PHANTOM,
L51:     label: 'Phantom',
L52:     patrolSpeed: 2.85,
L53:     investigateSpeed: 4.2,
L54:     chaseSpeed: 4.75,
L55:     turnSpeed: 9.0,
L56:     radius: 0.5,
L57:     visionRange: 12.5,
L58:     visionFov: Math.PI * 0.78,
L59:     closeProximityRange: 2.0,
L60:     hearingSprintRange: 15.5,
L61:     hearingWalkRange: 7.8,
L62:     detectionDelay: 0.24,
L63:     loseSightDuration: 2.0,
L64:     searchDuration: 4.8,
L65:     idleDuration: 1.4,
L66:     attackRange: 1.4,
L67:     attackDuration: 0.68,
L68:     attackHitDelay: 0.32,
L69:     attackCooldown: 1.45,
L70:     attackDamage: 20,
L71:   },
L72:   [ENEMY_TYPES.REVENANT]: {
L73:     type: ENEMY_TYPES.REVENANT,
L74:     label: 'Revenant',
L75:     patrolSpeed: 1.85,
L76:     investigateSpeed: 2.55,
L77:     chaseSpeed: 3.65,
L78:     turnSpeed: 5.0,
L79:     radius: 0.64,
L80:     visionRange: 10.5,
L81:     visionFov: Math.PI * 0.55,
L82:     closeProximityRange: 1.5,
L83:     hearingSprintRange: 8.5,
L84:     hearingWalkRange: 3.5,
L85:     detectionDelay: 0.48,
L86:     loseSightDuration: 1.9,
L87:     searchDuration: 2.8,
L88:     idleDuration: 2.4,
L89:     attackRange: 2.05,
L90:     attackDuration: 1.05,
L91:     attackHitDelay: 0.58,
L92:     attackCooldown: 2.35,
L93:     attackDamage: 40,
L94:   },
L95: }
L96: 
L97: const DEFAULT_ROSTER = [ENEMY_TYPES.WRAITH, ENEMY_TYPES.PHANTOM, ENEMY_TYPES.REVENANT]
L98: 
L99: export function normalizeEnemyType(rawType) {
L100:   if (rawType && rawType in ENEMY_ARCHETYPES) {
L101:     return rawType
L102:   }
L103:   return ENEMY_TYPES.WRAITH
L104: }
L105: 
L106: export function getEnemyNavigationClearanceRadius(type = ENEMY_TYPES.WRAITH) {
L107:   const normType = normalizeEnemyType(type)
L108:   const physicalRadius = ENEMY_ARCHETYPES[normType]?.radius ?? 0.55
L109:   return getNavigationClearanceRadius(physicalRadius)
L110: }
L111: 
L112: function hasActiveMazePropColliders(maze) {
L113:   if (!maze?.propColliders) return false
L114:   if (Array.isArray(maze.propColliders.colliders)) {
L115:     return maze.propColliders.colliders.some((c) => c && c.enabled !== false)
L116:   }
L117:   return Array.isArray(maze.propColliders) && maze.propColliders.length > 0
L118: }
L119: 
L120: export function isSpawnCellNavigableForArchetype(maze, cell, type = ENEMY_TYPES.WRAITH) {
L121:   if (!maze?.grid || !cell) return false
L122:   if (maze.grid[cell.row]?.[cell.col] !== CELL_TYPES.PATH) return false
L123:   if (!hasActiveMazePropColliders(maze)) return true
L124: 
L125:   const normType = normalizeEnemyType(type)
L126:   const physRadius = ENEMY_ARCHETYPES[normType]?.radius ?? 0.55
L127:   const navClearance = getEnemyNavigationClearanceRadius(normType)
L128:   const targetWorld = gridToWorld(cell.row, cell.col, maze)
L129:   if (!targetWorld) return false
L130: 
L131:   if (
L132:     !isPointClearInMaze(targetWorld.x, targetWorld.z, maze, navClearance, {
L133:       ignoreTraversable: true,
L134:       includeEnemyOnly: true,
L135:     })
L136:   ) {
L137:     return false
L138:   }
L139: 
L140:   const startWorld = maze.start ? gridToWorld(maze.start.row, maze.start.col, maze) : null
L141:   if (!startWorld) return true
L142:   const reachRes = findCollisionAwarePath(maze, startWorld, targetWorld, {
L143:     clearanceRadius: navClearance,
L144:     physicalRadius: physRadius,
L145:     includeEnemyOnly: true,
L146:   })
L147:   return Boolean(reachRes?.found)
L148: }
L149: 
L150: export function resolveEnemyAiConfigForLevel(level = 1, type = ENEMY_TYPES.WRAITH, config = {}) {
L151:   const normLevel = Math.max(1, Math.floor(Number(level) || 1))
L152:   const normType = normalizeEnemyType(type)
L153:   const baseArchetype = ENEMY_ARCHETYPES[normType] || ENEMY_ARCHETYPES[ENEMY_TYPES.WRAITH]
L154:   const baseConfig = config && typeof config === 'object' ? config : {}
L155: 
L156:   const progress = (normLevel - 1) / ((normLevel - 1) + 25)
L157: 
L158:   const maxSpeedMult = normType === ENEMY_TYPES.REVENANT ? 1.20 : normType === ENEMY_TYPES.PHANTOM ? 1.30 : 1.25
L159:   const maxVisionMult = normType === ENEMY_TYPES.PHANTOM ? 1.28 : 1.22
L160:   const maxHearingMult = normType === ENEMY_TYPES.PHANTOM ? 1.32 : 1.25
L161:   const minDetectionDelayMult = 0.80
L162:   const minAttackCooldownMult = 0.85
L163: 
L164:   const speedMult = 1.0 + (maxSpeedMult - 1.0) * progress
L165:   const visionMult = 1.0 + (maxVisionMult - 1.0) * progress
L166:   const hearingMult = 1.0 + (maxHearingMult - 1.0) * progress
L167:   const detectionMult = 1.0 - (1.0 - minDetectionDelayMult) * progress
L168:   const cooldownMult = 1.0 - (1.0 - minAttackCooldownMult) * progress
L169: 
L170:   return {
L171:     ...baseArchetype,
L172:     patrolSpeed: Number((baseArchetype.patrolSpeed * speedMult).toFixed(2)),
L173:     investigateSpeed: Number((baseArchetype.investigateSpeed * speedMult).toFixed(2)),
L174:     chaseSpeed: Number((baseArchetype.chaseSpeed * speedMult).toFixed(2)),
L175:     visionRange: Number((baseArchetype.visionRange * visionMult).toFixed(2)),
L176:     hearingSprintRange: Number((baseArchetype.hearingSprintRange * hearingMult).toFixed(2)),
L177:     hearingWalkRange: Number((baseArchetype.hearingWalkRange * hearingMult).toFixed(2)),
L178:     detectionDelay: Number((baseArchetype.detectionDelay * detectionMult).toFixed(3)),
L179:     attackCooldown: Number((baseArchetype.attackCooldown * cooldownMult).toFixed(3)),
L180:     searchDuration: Number((baseArchetype.searchDuration * (1.0 + 0.2 * progress)).toFixed(2)),
L181:     loseSightDuration: Number((baseArchetype.loseSightDuration * (1.0 + 0.15 * progress)).toFixed(2)),
L182:     ...baseConfig,
L183:   }
L184: }
L185: 
L186: export function getEnemyArchetypeConfig(type = ENEMY_TYPES.WRAITH, level = 1, config = {}) {
L187:   return resolveEnemyAiConfigForLevel(level, type, config)
L188: }
L189: 
```

## Navigable Placement Validation & Deterministic Spawner
- **Original Source**: `src/game/generation/enemyPlacement.js`
- **Reference Copy**: `reference/web-enemies/integration/enemyPlacement.js`
- **Line Span**: `L470-L1031`
- **Notes**: Safety buffer checking, hazard/keycard clearance, corridor-open checks, and placeEnemies deterministic generator.

```javascript
L470:       }
L471:     }
L472:   }
L473: 
L474:   const isCellHazardTrap = (key, row, col) => {
L475:     if (trappedPocketKeys.has(key)) return true
L476:     if (hazardFootprints.length === 0) return false
L477:     const cellWorld = gridToWorld(row, col, maze)
L478:     if (!cellWorld) return false
L479:     const deg = graphAnalysis?.degreeByKey?.get(key) || 0
L480: 
L481:     for (let i = 0; i < hazardFootprints.length; i += 1) {
L482:       const { hazard, foot } = hazardFootprints[i]
L483:       const manhattan = Math.abs(hazard.row - row) + Math.abs(hazard.col - col)
L484:       if (manhattan > 2) continue
L485:       if (!areCellsDirectlyOpen(maze.grid, hazard.row, hazard.col, row, col)) continue
L486: 
L487:       // Do not spawn enemy right beside a corridor-sealing hazard in a single-lane chokepoint
L488:       if (isCorridorSealingHazardType(hazard.type) && manhattan === 1 && deg <= 2) {
L489:         return true
L490:       }
L491: 
L492:       // Avoid spawning enemy inside active danger boxes/circles, water surge, or trigger envelope
L493:       for (let b = 0; b < foot.dangerBoxes.length; b += 1) {
L494:         const box = foot.dangerBoxes[b]
L495:         const dx = Math.max(box.minX - cellWorld.x, 0, cellWorld.x - box.maxX)
L496:         const dz = Math.max(box.minZ - cellWorld.z, 0, cellWorld.z - box.maxZ)
L497:         if (Math.hypot(dx, dz) < 0.75) return true
L498:       }
L499:       for (let c = 0; c < foot.dangerCircles.length; c += 1) {
L500:         const dc = foot.dangerCircles[c]
L501:         if (Math.hypot(cellWorld.x - dc.x, cellWorld.z - dc.z) < dc.radius + 0.55) return true
L502:       }
L503:       if (foot.waterSurge) {
L504:         const { originX, originZ, flowDirX, flowDirZ, surgeLength, surgeHalfWidth } = foot.waterSurge
L505:         const dx = cellWorld.x - originX
L506:         const dz = cellWorld.z - originZ
L507:         const along = dx * flowDirX + dz * flowDirZ
L508:         const perp = Math.abs(dx * -flowDirZ + dz * flowDirX)
L509:         if (along >= -0.25 && along <= surgeLength + 0.55 && perp <= surgeHalfWidth + 0.45) {
L510:           return true
L511:         }
L512:       }
L513:       if (
L514:         manhattan === 1 &&
L515:         hasLineOfSightInMaze(cellWorld.x, cellWorld.z, foot.triggerCenter.x, foot.triggerCenter.z, maze) &&
L516:         Math.hypot(cellWorld.x - foot.triggerCenter.x, cellWorld.z - foot.triggerCenter.z) < foot.triggerRadius + 0.1
L517:       ) {
L518:         return true
L519:       }
L520:     }
L521:     return false
L522:   }
L523: 
L524:   const keycardList = Array.isArray(options?.keycards) ? options.keycards : Array.isArray(maze.keycards) ? maze.keycards : []
L525:   for (const kc of keycardList) {
L526:     if (Number.isInteger(kc?.row) && Number.isInteger(kc?.col)) inviolableKeys.add(`${kc.row},${kc.col}`)
L527:   }
L528: 
L529:   // Non-inviolable exclusions (hiding spots, items, coins)
L530:   const itemExclusions = new Set()
L531:   const collectibleSource = options?.collectibles || maze.collectibles || null
L532:   const itemList = Array.isArray(collectibleSource?.items) ? collectibleSource.items : []
L533:   for (const item of itemList) {
L534:     if (Number.isInteger(item?.row) && Number.isInteger(item?.col)) {
L535:       itemExclusions.add(`${item.row},${item.col}`)
L536:     }
L537:   }
L538: 
L539:   const hidingList = Array.isArray(options?.hidingSpots) ? options.hidingSpots : Array.isArray(maze.hidingSpots) ? maze.hidingSpots : []
L540:   for (const hs of hidingList) {
L541:     if (Number.isInteger(hs?.row) && Number.isInteger(hs?.col)) {
L542:       itemExclusions.add(`${hs.row},${hs.col}`)
L543:     }
L544:   }
L545: 
L546:   const coinList = Array.isArray(collectibleSource?.coins) ? collectibleSource.coins : []
L547:   const powerUpList = Array.isArray(collectibleSource?.powerUps) ? collectibleSource.powerUps : []
L548:   const minorCollectibleExclusions = new Set()
L549:   for (const item of [...coinList, ...powerUpList]) {
L550:     if (Number.isInteger(item?.row) && Number.isInteger(item?.col)) {
L551:       minorCollectibleExclusions.add(`${item.row},${item.col}`)
L552:     }
L553:   }
L554: 
L555:   // Min safe path distance from start: at least 4 tiles (minimum 3 on tiny mazes)
L556:   const maxDistance = reachInfo.maxDistance || 10
L557:   const minSafeDist = Math.max(3, Math.min(5, Math.floor(maxDistance * 0.3)))
L558:   const minFarDist = Math.max(minSafeDist, Math.floor(maxDistance * 0.42))
L559: 
L560:   const primaryCandidates = []
L561:   const safeCandidates = []
L562:   const allSafeCandidates = []
L563:   const reserveCandidates = []
L564:   const hazardTrapReserveCandidates = []
L565: 
L566:   reachInfo.distances.forEach((dist, key) => {
L567:     const { row, col } = parseKey(key)
L568:     if (maze.grid[row]?.[col] !== CELL_TYPES.PATH) return
L569:     if (inviolableKeys.has(key)) return
L570:     if (dist < 3) return // Strict inviolable minimum path distance from start
L571: 
L572:     const hasItemOrHiding = itemExclusions.has(key)
L573:     const hasMinorCollectible = minorCollectibleExclusions.has(key)
L574:     const hasHazardConflict = isCellHazardTrap(key, row, col)
L575: 
L576:     const cellObj = { key, row, col, dist }
L577: 
L578:     if (!hasItemOrHiding && !hasMinorCollectible && !hasHazardConflict) {
L579:       allSafeCandidates.push(cellObj)
L580:       if (dist >= minFarDist) {
L581:         primaryCandidates.push(cellObj)
L582:       }
L583:       if (dist >= minSafeDist) {
L584:         safeCandidates.push(cellObj)
L585:       }
L586:     } else if (!hasItemOrHiding && !hasHazardConflict) {
L587:       // Cell only has minor coin/powerup
L588:       reserveCandidates.push(cellObj)
L589:     } else if (!hasItemOrHiding) {
L590:       hazardTrapReserveCandidates.push(cellObj)
L591:     }
L592:   })
L593: 
L594:   // Primary pool selection with graceful fallback
L595:   let candidatePool = primaryCandidates
L596:   if (candidatePool.length < requestedCount) {
L597:     candidatePool = safeCandidates
L598:   }
L599:   if (candidatePool.length < requestedCount) {
L600:     const combined = [...safeCandidates, ...reserveCandidates]
L601:     if (combined.length > candidatePool.length) {
L602:       candidatePool = combined
L603:     }
L604:   }
L605:   if (candidatePool.length < requestedCount && allSafeCandidates.length > candidatePool.length) {
L606:     candidatePool = [...allSafeCandidates, ...reserveCandidates]
L607:   }
L608:   if (candidatePool.length < requestedCount && hazardTrapReserveCandidates.length > 0) {
L609:     candidatePool = [...candidatePool, ...hazardTrapReserveCandidates]
L610:   }
L611: 
L612:   const preferenceCandidatePool =
L613:     allSafeCandidates.length > 0
L614:       ? [...allSafeCandidates, ...reserveCandidates]
L615:       : candidatePool
L616: 
L617:   if (candidatePool.length === 0 && preferenceCandidatePool.length === 0 && explicitPlacements.length === 0) {
L618:     return {
L619:       enemies: [],
L620:       report: {
L621:         requestedCount,
L622:         placedCount: 0,
L623:         missingCount: requestedCount,
L624:         candidateCellCount: 0,
L625:         fullySatisfied: false,
L626:         failures: [{ reason: 'no_valid_candidate_cells' }],
L627:       },
L628:     }
L629:   }
L630: 
L631:   candidatePool.sort((a, b) => b.dist - a.dist || a.row - b.row || a.col - b.col)
L632:   const shuffledSpawns = shuffleWithRng(candidatePool, rng)
L633:   const usedKeys = new Set()
L634:   const typeCounters = {
L635:     [ENEMY_TYPES.WRAITH]: 0,
L636:     [ENEMY_TYPES.PHANTOM]: 0,
L637:     [ENEMY_TYPES.REVENANT]: 0,
L638:   }
L639:   const requestedByType = {}
L640:   for (let i = 0; i < roster.length; i += 1) {
L641:     requestedByType[roster[i]] = (requestedByType[roster[i]] || 0) + 1
L642:   }
L643: 
L644:   // Safe pool for patrol routes (strictly excludes start zone, hazards, and tiny trapped pockets)
L645:   const patrolSource = candidatePool.length >= 4 ? candidatePool : safeCandidates.length > 0 ? safeCandidates : preferenceCandidatePool
L646:   const unblockedPatrolSource = trappedPocketKeys.size > 0
L647:     ? patrolSource.filter((c) => !trappedPocketKeys.has(c.key))
L648:     : patrolSource
L649:   const safePatrolPool = unblockedPatrolSource.length >= 4 ? unblockedPatrolSource : patrolSource
L650: 
L651:   const allowFallback = Boolean(options?.allowFallback)
L652:   const enemies = []
L653:   const preferenceStats = {}
L654:   const failures = []
L655:   const explicitZeroTypes = new Set()
L656:   const perArchQty = options?.enemyConfig?.perArchetypeQuantities || allocation?.perArchetypeQuantities || {}
L657:   for (const [arch, qty] of Object.entries(perArchQty)) {
L658:     if (qty === 0) explicitZeroTypes.add(arch)
L659:   }
L660: 
L661:   const rows = maze.grid.length
L662:   const cols = maze.grid[0]?.length || 0
L663:   const startKey = `${maze.start.row},${maze.start.col}`
L664:   const exitKey = maze.exit ? `${maze.exit.row},${maze.exit.col}` : null
L665:   const nonSafetyExclusions = new Set()
L666:   for (const h of hazardList) {
L667:     if (Number.isInteger(h?.row) && Number.isInteger(h?.col)) nonSafetyExclusions.add(`${h.row},${h.col}`)
L668:   }
L669:   for (const kc of keycardList) {
L670:     if (Number.isInteger(kc?.row) && Number.isInteger(kc?.col)) nonSafetyExclusions.add(`${kc.row},${kc.col}`)
L671:   }
L672:   for (const hs of hidingList) {
L673:     if (Number.isInteger(hs?.row) && Number.isInteger(hs?.col)) nonSafetyExclusions.add(`${hs.row},${hs.col}`)
L674:   }
L675: 
L676:   // Handle explicit manual placements first with full safety & structured diagnostics
L677:   let totalRequestedCount = requestedCount
L678:   for (let i = 0; i < explicitPlacements.length; i += 1) {
L679:     const req = explicitPlacements[i]
L680:     const normType = req?.type ? normalizeEnemyType(req.type) : null
L681:     if (!req || !req.type || !normType || !Number.isInteger(req.row) || !Number.isInteger(req.col)) {
L682:       failures.push({
L683:         type: req?.type || null,
L684:         archetype: req?.type || null,
L685:         row: req?.row,
L686:         col: req?.col,
L687:         manualId: req?.id || null,
L688:         isManual: true,
L689:         placementOrigin: 'manual',
L690:         stage: 'manual_validation',
L691:         reason: 'invalid_manual_coordinates',
L692:         instanceIndex: i,
L693:       })
L694:       continue
L695:     }
L696: 
L697:     if (explicitZeroTypes.has(normType) || options?.count === 0) {
L698:       failures.push({
L699:         type: normType,
L700:         archetype: normType,
L701:         row: req.row,
L702:         col: req.col,
L703:         manualId: req.id || null,
L704:         isManual: true,
L705:         placementOrigin: 'manual',
L706:         stage: 'manual_validation',
L707:         reason: 'quantity_zero_conflict',
L708:         instanceIndex: i,
L709:       })
L710:       continue
L711:     }
L712: 
L713:     const key = `${req.row},${req.col}`
L714:     if (req.row < 0 || req.row >= rows || req.col < 0 || req.col >= cols) {
L715:       failures.push({
L716:         type: normType,
L717:         archetype: normType,
L718:         row: req.row,
L719:         col: req.col,
L720:         manualId: req.id || null,
L721:         isManual: true,
L722:         placementOrigin: 'manual',
L723:         stage: 'manual_validation',
L724:         reason: 'out_of_bounds',
L725:         instanceIndex: i,
L726:       })
L727:       continue
L728:     }
L729: 
L730:     if (key === startKey || key === exitKey) {
L731:       failures.push({
L732:         type: normType,
L733:         archetype: normType,
L734:         row: req.row,
L735:         col: req.col,
L736:         manualId: req.id || null,
L737:         isManual: true,
L738:         placementOrigin: 'manual',
L739:         stage: 'manual_validation',
L740:         reason: 'start_or_exit_cell',
L741:         instanceIndex: i,
L742:       })
L743:       continue
L744:     }
L745: 
L746:     if (maze.grid[req.row]?.[req.col] !== CELL_TYPES.PATH) {
L747:       failures.push({
L748:         type: normType,
L749:         archetype: normType,
L750:         row: req.row,
L751:         col: req.col,
L752:         manualId: req.id || null,
L753:         isManual: true,
L754:         placementOrigin: 'manual',
L755:         stage: 'manual_validation',
L756:         reason: 'wall_cell',
L757:         instanceIndex: i,
L758:       })
L759:       continue
L760:     }
L761: 
L762:     const manhattanFromStart = Math.abs(req.row - maze.start.row) + Math.abs(req.col - maze.start.col)
L763:     if (manhattanFromStart < 3 || safety.allSafetyExclusions.has(key)) {
L764:       failures.push({
L765:         type: normType,
L766:         archetype: normType,
L767:         row: req.row,
L768:         col: req.col,
L769:         manualId: req.id || null,
L770:         isManual: true,
L771:         placementOrigin: 'manual',
L772:         stage: 'manual_validation',
L773:         reason: 'start_safety_clearance',
L774:         instanceIndex: i,
L775:       })
L776:       continue
L777:     }
L778: 
L779:     if (usedKeys.has(key)) {
L780:       failures.push({
L781:         type: normType,
L782:         archetype: normType,
L783:         row: req.row,
L784:         col: req.col,
L785:         manualId: req.id || null,
L786:         isManual: true,
L787:         placementOrigin: 'manual',
L788:         stage: 'manual_validation',
L789:         reason: 'duplicate_manual_coordinate',
L790:         instanceIndex: i,
L791:       })
L792:       continue
L793:     }
L794: 
L795:     if (nonSafetyExclusions.has(key)) {
L796:       failures.push({
L797:         type: normType,
L798:         archetype: normType,
L799:         row: req.row,
L800:         col: req.col,
L801:         manualId: req.id || null,
L802:         isManual: true,
L803:         placementOrigin: 'manual',
L804:         stage: 'manual_validation',
L805:         reason: 'entity_collision',
L806:         instanceIndex: i,
L807:       })
L808:       continue
L809:     }
L810: 
L811:     if (!isSpawnCellNavigableForArchetype(maze, { row: req.row, col: req.col }, normType)) {
L812:       failures.push({
L813:         type: normType,
L814:         archetype: normType,
L815:         row: req.row,
L816:         col: req.col,
L817:         manualId: req.id || null,
L818:         isManual: true,
L819:         placementOrigin: 'manual',
L820:         stage: 'manual_validation',
L821:         reason: 'insufficient_navigation_clearance',
L822:         instanceIndex: i,
L823:       })
L824:       continue
L825:     }
L826: 
L827:     usedKeys.add(key)
L828:     typeCounters[normType] = (typeCounters[normType] || 0) + 1
L829:     const id = `${normType}-${typeCounters[normType]}`
L830:     const chosen = { key, row: req.row, col: req.col, dist: reachInfo.distances.get(key) || 1 }
L831:     const patrolRoute = buildSectorPatrolRoute(chosen, safePatrolPool.length > 0 ? safePatrolPool : [chosen], rng)
L832:     const manualPref = req.placementPreference || options?.placementPreferences?.[normType] || 'manual'
L833:     enemies.push({
L834:       id,
L835:       type: normType,
L836:       spawnCell: { row: req.row, col: req.col },
L837:       patrolRoute,
L838:       isManual: true,
L839:       placementOrigin: 'manual',
L840:       manualId: req.id || null,
L841:       placementPreference: manualPref,
L842:     })
L843: 
L844:     const removeIdx = roster.indexOf(normType)
L845:     if (removeIdx !== -1) {
L846:       roster.splice(removeIdx, 1)
L847:     } else {
L848:       requestedByType[normType] = (requestedByType[normType] || 0) + 1
L849:       totalRequestedCount += 1
L850:     }
L851: 
L852:     if (!preferenceStats[normType]) {
L853:       preferenceStats[normType] = {
L854:         preference: manualPref,
L855:         requested: requestedByType[normType] || 0,
L856:         achievedCount: 0,
L857:         fallbackCount: 0,
L858:         failedCount: 0,
L859:       }
L860:     } else {
L861:       preferenceStats[normType].requested = requestedByType[normType] || 0
L862:     }
L863:     preferenceStats[normType].achievedCount += 1
L864:   }
L865: 
L866:   if (options?.reservedManualCells) {
L867:     const reserved =
L868:       options.reservedManualCells instanceof Set
L869:         ? Array.from(options.reservedManualCells)
L870:         : Array.isArray(options.reservedManualCells)
L871:           ? options.reservedManualCells
L872:           : []
L873:     for (let i = 0; i < reserved.length; i += 1) {
L874:       const cell = reserved[i]
L875:       if (typeof cell === 'string') usedKeys.add(cell)
L876:       else if (cell && Number.isInteger(cell.row) && Number.isInteger(cell.col)) {
L877:         usedKeys.add(`${cell.row},${cell.col}`)
L878:       }
L879:     }
L880:   }
L881: 
L882:   for (let i = 0; i < roster.length; i += 1) {
L883:     const type = roster[i]
L884:     const pref = options?.placementPreferences?.[type] || options?.placementPreference || 'auto'
L885:     if (!preferenceStats[type]) {
L886:       preferenceStats[type] = {
L887:         preference: pref,
L888:         requested: requestedByType[type] || 0,
L889:         achievedCount: 0,
L890:         fallbackCount: 0,
L891:         failedCount: 0,
L892:       }
L893:     }
L894: 
L895:     const poolForPref =
L896:       pref === 'auto' || pref === 'far_start' ? candidatePool : preferenceCandidatePool
L897:     const availablePool = poolForPref.filter((c) => !usedKeys.has(c.key))
L898:     const hasPropColliders = hasActiveMazePropColliders(maze)
L899:     const canOccupyWithNavClearance = (cell) =>
L900:       !hasPropColliders || isSpawnCellNavigableForArchetype(maze, cell, type)
L901: 
L902:     let chosen
L903:     let usedFallback = false
L904:     let failedClearance = false
L905:     if (pref === 'auto') {
L906:       chosen =
L907:         shuffledSpawns.find((c) => !usedKeys.has(c.key) && canOccupyWithNavClearance(c)) ||
L908:         availablePool.find((c) => canOccupyWithNavClearance(c))
L909:       if (!chosen && hasPropColliders && availablePool.length > 0) {
L910:         failedClearance = true
L911:       }
L912:     } else {
L913:       const prefRes = sortCandidatesByPreference(
L914:         availablePool,
L915:         pref,
L916:         {
L917:           grid: maze.grid,
L918:           rows: maze.rows ?? maze.grid.length,
L919:           cols: maze.cols ?? maze.grid[0]?.length,
L920:           start: maze.start,
L921:           exit: maze.exit,
L922:           maxDistance: reachInfo.maxDistance,
L923:           placedInstances: enemies.filter((e) => e.type === type),
L924:           allEntities: enemies,
L925:           allowFallback,
L926:         }
L927:       )
L928:       chosen = prefRes.sortedCandidates.find((c) => canOccupyWithNavClearance(c))
L929:       usedFallback = Boolean(prefRes.fallbackUsed || prefRes.preferredCount === 0)
L930:       if (!chosen) {
L931:         if (hasPropColliders && prefRes.sortedCandidates.length > 0) {
L932:           failedClearance = true
L933:         }
L934:         preferenceStats[type].failedCount += 1
L935:         failures.push({
L936:           type,
L937:           archetype: type,
L938:           isManual: false,
L939:           placementOrigin: 'automatic',
L940:           stage: 'preference_placement',
L941:           reason: failedClearance
L942:             ? 'insufficient_navigation_clearance'
L943:             : prefRes.reason ||
L944:               (availablePool.length === 0
L945:                 ? 'insufficient_valid_cells'
L946:                 : `strict_preference_${pref}_unavailable`),
L947:           instanceIndex: i,
L948:         })
L949:         continue
L950:       }
L951:     }
L952: 
L953:     if (!chosen) {
L954:       preferenceStats[type].failedCount += 1
L955:       failures.push({
L956:         type,
L957:         archetype: type,
L958:         isManual: false,
L959:         placementOrigin: 'automatic',
L960:         stage: 'candidate_allocation',
L961:         reason: failedClearance ? 'insufficient_navigation_clearance' : 'insufficient_valid_cells',
L962:         instanceIndex: i,
L963:       })
L964:       continue
L965:     }
L966: 
L967:     usedKeys.add(chosen.key)
L968:     typeCounters[type] = (typeCounters[type] || 0) + 1
L969:     if (usedFallback) {
L970:       preferenceStats[type].fallbackCount += 1
L971:     } else {
L972:       preferenceStats[type].achievedCount += 1
L973:     }
L974: 
L975:     const id = `${type}-${typeCounters[type]}`
L976:     const patrolRoute = buildSectorPatrolRoute(chosen, safePatrolPool.length > 0 ? safePatrolPool : [chosen], rng)
L977: 
L978:     enemies.push({
L979:       id,
L980:       type,
L981:       spawnCell: { row: chosen.row, col: chosen.col },
L982:       patrolRoute,
L983:       isManual: false,
L984:       placementOrigin: 'automatic',
L985:       manualId: null,
L986:       placementPreference: pref,
L987:     })
L988:   }
L989: 
L990:   const preferences = {}
L991:   for (const [type, stat] of Object.entries(preferenceStats)) {
L992:     const req = stat.requested || 0
L993:     const plc = typeCounters[type] || 0
L994:     preferences[type] = {
L995:       ...stat,
L996:       fallbackUsed: stat.fallbackCount > 0,
L997:       achieved:
L998:         req === 0
L999:           ? true
L1000:           : stat.preference === 'auto'
L1001:             ? plc > 0
L1002:             : stat.failedCount === 0 && stat.fallbackCount === 0 && plc === req,
L1003:     }
L1004:   }
L1005: 
L1006:   const missingCount = Math.max(0, totalRequestedCount - enemies.length)
L1007: 
L1008:   return {
L1009:     enemies,
L1010:     report: {
L1011:       requestedCount: totalRequestedCount,
L1012:       placedCount: enemies.length,
L1013:       missingCount,
L1014:       shortfallCount: missingCount,
L1015:       hadShortfall: missingCount > 0,
L1016:       candidateCellCount: preferenceCandidatePool.length,
L1017:       safetyExclusionCount: safety.allSafetyExclusions.size,
L1018:       requestedByType,
L1019:       placedByType: typeCounters,
L1020:       preferences,
L1021:       failures,
L1022:       fullySatisfied: missingCount === 0 && failures.length === 0,
L1023:     },
L1024:   }
L1025: }
L1026: 
L1027: export function placeEnemies(maze, options = {}) {
L1028:   return placeEnemiesWithReport(maze, options).enemies
L1029: }
L1030: 
L1031: 
```

## Level Progression Scaling & Roster Composition Schedule
- **Original Source**: `src/game/mechanics/levelProgression.js`
- **Reference Copy**: `reference/web-enemies/integration/levelProgression.js`
- **Line Span**: `L1246-L1500`
- **Notes**: Asymptotic stat curve and ENEMY_PROGRESSION_SCHEDULE from level 1 through 51+.

```javascript
L1246: export const ENEMY_PROGRESSION_SCHEDULE = Object.freeze([
L1247:   Object.freeze({
L1248:     minLevel: 1,
L1249:     maxLevel: 3,
L1250:     archetypes: ['wraith', 'phantom'],
L1251:     selectionMode: 'single_deterministic',
L1252:     maxArchetypes: 1,
L1253:     minCount: 2,
L1254:     maxCount: 3,
L1255:   }),
L1256:   Object.freeze({ minLevel: 4, maxLevel: 5, archetypes: ['wraith', 'phantom'], minCount: 3, maxCount: 4 }),
L1257:   Object.freeze({ minLevel: 6, maxLevel: 7, archetypes: ['wraith', 'phantom'], minCount: 4, maxCount: 4 }),
L1258:   Object.freeze({ minLevel: 8, maxLevel: 10, archetypes: ['wraith', 'phantom'], minCount: 4, maxCount: 5 }),
L1259:   Object.freeze({ minLevel: 11, maxLevel: 15, archetypes: ['wraith', 'phantom', 'revenant'], minCount: 6, maxCount: 9 }),
L1260:   Object.freeze({ minLevel: 16, maxLevel: 20, archetypes: ['wraith', 'phantom', 'revenant'], minCount: 8, maxCount: 11 }),
L1261:   Object.freeze({ minLevel: 21, maxLevel: 25, archetypes: ['wraith', 'phantom', 'revenant'], minCount: 10, maxCount: 13 }),
L1262:   Object.freeze({ minLevel: 26, maxLevel: 50, archetypes: ['wraith', 'phantom', 'revenant'], minCount: 12, maxCount: 18 }),
L1263:   Object.freeze({ minLevel: 51, maxLevel: Infinity, archetypes: ['wraith', 'phantom', 'revenant'], minCount: 16, maxCount: 24 }),
L1264: ])
L1265: 
L1266: export const DEFAULT_ENEMY_PROGRESSION_CONFIG = Object.freeze({
L1267:   schedule: ENEMY_PROGRESSION_SCHEDULE,
L1268:   maxTotalEnemies: 24,
L1269:   maxWalkableOccupancyRatio: 0.22,
L1270: })
L1271: 
L1272: export function resolveEnemyProgressionConfig(overrides = {}) {
L1273:   const src = overrides && typeof overrides === 'object' ? overrides : {}
L1274:   const allowEmpty = Boolean(src.allowEmpty)
L1275:   const availableArchetypes = Array.isArray(src.availableArchetypes)
L1276:     ? Array.from(
L1277:         new Set(
L1278:           src.availableArchetypes.filter((t) => typeof t === 'string' && t.trim().length > 0)
L1279:         )
L1280:       )
L1281:     : null
L1282:   return {
L1283:     allowEmpty,
L1284:     availableArchetypes,
L1285:     schedule: Array.isArray(src.schedule) && src.schedule.length > 0 ? src.schedule : ENEMY_PROGRESSION_SCHEDULE,
L1286:     maxTotalEnemies: Number.isFinite(src.maxTotalEnemies) && src.maxTotalEnemies >= 1 ? Math.floor(src.maxTotalEnemies) : DEFAULT_ENEMY_PROGRESSION_CONFIG.maxTotalEnemies,
L1287:     maxWalkableOccupancyRatio: typeof src.maxWalkableOccupancyRatio === 'number' && Number.isFinite(src.maxWalkableOccupancyRatio) && src.maxWalkableOccupancyRatio > 0 && src.maxWalkableOccupancyRatio <= 1 ? src.maxWalkableOccupancyRatio : DEFAULT_ENEMY_PROGRESSION_CONFIG.maxWalkableOccupancyRatio,
L1288:     perArchetypeQuantities: src.perArchetypeQuantities && typeof src.perArchetypeQuantities === 'object' ? src.perArchetypeQuantities : null,
L1289:   }
L1290: }
L1291: 
L1292: export function selectEnemiesForLevel(params = {}) {
L1293:   const { safeParams, normLevel, resolvedSeed } = resolveSeedAndLevel(params)
L1294:   const cfg = resolveEnemyProgressionConfig(safeParams.enemyConfig ?? safeParams.enemyProgression)
L1295:   const scheduleTier = cfg.schedule.find(
L1296:     (tier) => normLevel >= (tier.minLevel ?? 1) && normLevel <= (tier.maxLevel ?? Infinity)
L1297:   ) || cfg.schedule[cfg.schedule.length - 1]
L1298: 
L1299:   const hasExplicitPool = Boolean(cfg.allowEmpty && cfg.availableArchetypes !== null)
L1300:   const pool = hasExplicitPool
L1301:     ? [...cfg.availableArchetypes]
L1302:     : [...(scheduleTier.archetypes || ['wraith', 'phantom', 'revenant'])]
L1303:   const selectionSeed = `enemy-selection:level:${normLevel}:seed:${resolvedSeed}`
L1304: 
L1305:   const pickSingle =
L1306:     !hasExplicitPool &&
L1307:     pool.length > 1 &&
L1308:     (scheduleTier.maxArchetypes === 1 || scheduleTier.selectionMode === 'single_deterministic')
L1309: 
L1310:   const archetypes = pickSingle
L1311:     ? shuffleWithRng(pool, createRng(selectionSeed)).slice(0, 1)
L1312:     : pool
L1313: 
L1314:   return {
L1315:     level: normLevel,
L1316:     seed: resolvedSeed,
L1317:     selectionSeed,
L1318:     archetypes,
L1319:     candidateArchetypes: pool,
L1320:     isSingleArchetypeIntro: pickSingle,
L1321:     hasRevenant: archetypes.includes('revenant'),
L1322:   }
L1323: }
L1324: 
L1325: export function allocateEnemyQuantitiesForLevel(params = {}) {
L1326:   const { safeParams, normLevel, resolvedSeed } = resolveSeedAndLevel(params)
L1327:   const cfg = resolveEnemyProgressionConfig(safeParams.enemyConfig ?? safeParams.enemyProgression)
L1328:   const selection = safeParams.selection || selectEnemiesForLevel(params)
L1329: 
L1330:   const scheduleTier = cfg.schedule.find(
L1331:     (tier) => normLevel >= (tier.minLevel ?? 1) && normLevel <= (tier.maxLevel ?? Infinity)
L1332:   ) || cfg.schedule[cfg.schedule.length - 1]
L1333: 
L1334:   const allocationSeed = `enemy-allocation:level:${normLevel}:seed:${resolvedSeed}`
L1335:   const rng = createRng(allocationSeed)
L1336: 
L1337:   const estimatedWalkable = estimateMazeWalkableCells(
L1338:     safeParams.rows,
L1339:     safeParams.cols,
L1340:     safeParams.walkableCount
L1341:   )
L1342:   const capacityCap = Math.max(
L1343:     selection.archetypes.length,
L1344:     Math.min(cfg.maxTotalEnemies, Math.floor(estimatedWalkable * cfg.maxWalkableOccupancyRatio))
L1345:   )
L1346: 
L1347:   const archetypes = selection.archetypes
L1348:   const minC = scheduleTier.minCount ?? 2
L1349:   const maxC = scheduleTier.maxCount ?? 3
L1350:   let targetCount = minC >= maxC ? minC : minC + Math.floor(rng() * (maxC - minC + 1))
L1351: 
L1352:   let wasCapacityCapped = false
L1353:   if (targetCount > capacityCap) {
L1354:     targetCount = Math.max(selection.archetypes.length, capacityCap)
L1355:     wasCapacityCapped = true
L1356:   }
L1357: 
L1358:   const counts = {}
L1359:   for (const a of archetypes) {
L1360:     counts[a] = 0
L1361:   }
L1362: 
L1363:   const perArchetype =
L1364:     cfg.perArchetypeQuantities ||
L1365:     safeParams.enemyConfig?.perArchetypeQuantities ||
L1366:     safeParams.perArchetypeQuantities ||
L1367:     null
L1368:   if (cfg.allowEmpty && archetypes.length === 0) {
L1369:     return {
L1370:       level: normLevel,
L1371:       seed: resolvedSeed,
L1372:       allocationSeed,
L1373:       archetypes: [],
L1374:       targetCount: 0,
L1375:       archetypeCounts: {},
L1376:       roster: [],
L1377:       capacityCap: 0,
L1378:       wasCapacityCapped: false,
L1379:     }
L1380:   }
L1381:   if (perArchetype && typeof perArchetype === 'object') {
L1382:     const customCounts = {}
L1383:     let customTarget = 0
L1384:     for (const a of archetypes) {
L1385:       const q =
L1386:         perArchetype[a] !== undefined && perArchetype[a] !== null
L1387:           ? Math.max(0, Math.floor(Number(perArchetype[a]) || 0))
L1388:           : 1
L1389:       customCounts[a] = q
L1390:       customTarget += q
L1391:     }
L1392:     const maxSafe = Math.min(cfg.maxTotalEnemies, Math.max(0, estimatedWalkable - 4))
L1393:     let capped = false
L1394:     if (customTarget > maxSafe) {
L1395:       capped = true
L1396:       while (customTarget > maxSafe) {
L1397:         let trimmed = false
L1398:         for (let i = archetypes.length - 1; i >= 0 && customTarget > maxSafe; i -= 1) {
L1399:           const a = archetypes[i]
L1400:           if (customCounts[a] > 0) {
L1401:             customCounts[a] -= 1
L1402:             customTarget -= 1
L1403:             trimmed = true
L1404:           }
L1405:         }
L1406:         if (!trimmed) break
L1407:       }
L1408:     }
L1409:     const rosterList = []
L1410:     for (const a of archetypes) {
L1411:       const c = customCounts[a] || 0
L1412:       for (let i = 0; i < c; i += 1) {
L1413:         rosterList.push(a)
L1414:       }
L1415:     }
L1416:     return {
L1417:       level: normLevel,
L1418:       seed: resolvedSeed,
L1419:       allocationSeed,
L1420:       archetypes: [...archetypes],
L1421:       targetCount: customTarget,
L1422:       archetypeCounts: customCounts,
L1423:       roster: rosterList,
L1424:       capacityCap: maxSafe,
L1425:       wasCapacityCapped: capped,
L1426:     }
L1427:   }
L1428: 
L1429:   if (!selection.hasRevenant) {
L1430:     if (archetypes.length === 1) {
L1431:       counts[archetypes[0]] = targetCount
L1432:     } else if (archetypes.length > 1) {
L1433:       const startOffset = Math.floor(rng() * archetypes.length)
L1434:       for (let i = 0; i < targetCount; i += 1) {
L1435:         const type = archetypes[(startOffset + i) % archetypes.length]
L1436:         counts[type] = (counts[type] || 0) + 1
L1437:       }
L1438:     }
L1439:   } else {
L1440:     const nonRevenantPool = archetypes.filter((a) => a !== 'revenant')
L1441:     if (nonRevenantPool.length === 0) {
L1442:       counts['revenant'] = targetCount
L1443:     } else if (normLevel >= 11 && normLevel <= 15) {
L1444:       const revenantCount = targetCount >= 8 ? 2 : 1
L1445:       counts['revenant'] = revenantCount
L1446:       const rem = targetCount - revenantCount
L1447:       const orderedNonRev = nonRevenantPool.includes('phantom')
L1448:         ? ['phantom', ...nonRevenantPool.filter((a) => a !== 'phantom')]
L1449:         : nonRevenantPool
L1450:       for (let i = 0; i < rem; i += 1) {
L1451:         const type = orderedNonRev[i % orderedNonRev.length]
L1452:         counts[type] = (counts[type] || 0) + 1
L1453:       }
L1454:     } else {
L1455:       let revenantCount = Math.max(1, Math.floor(targetCount * 0.3))
L1456:       if (revenantCount >= targetCount) revenantCount = Math.max(1, targetCount - 2)
L1457:       counts['revenant'] = revenantCount
L1458:       const rem = targetCount - revenantCount
L1459:       const orderedNonRev = nonRevenantPool.includes('phantom')
L1460:         ? ['phantom', ...nonRevenantPool.filter((a) => a !== 'phantom')]
L1461:         : nonRevenantPool
L1462:       for (let i = 0; i < rem; i += 1) {
L1463:         const type = orderedNonRev[i % orderedNonRev.length]
L1464:         counts[type] = (counts[type] || 0) + 1
L1465:       }
L1466:     }
L1467:   }
L1468: 
L1469:   if (targetCount >= archetypes.length) {
L1470:     for (const a of archetypes) {
L1471:       if ((counts[a] || 0) === 0) {
L1472:         const maxType = Object.keys(counts).reduce((max, k) => counts[k] > counts[max] ? k : max, archetypes[0])
L1473:         if (counts[maxType] > 1) {
L1474:           counts[maxType] -= 1
L1475:           counts[a] += 1
L1476:         }
L1477:       }
L1478:     }
L1479:   }
L1480: 
L1481:   const rosterList = []
L1482:   for (const a of archetypes) {
L1483:     const c = counts[a] || 0
L1484:     for (let i = 0; i < c; i += 1) {
L1485:       rosterList.push(a)
L1486:     }
L1487:   }
L1488: 
L1489:   return {
L1490:     level: normLevel,
L1491:     seed: resolvedSeed,
L1492:     allocationSeed,
L1493:     archetypes: [...archetypes],
L1494:     targetCount,
L1495:     archetypeCounts: counts,
L1496:     roster: rosterList,
L1497:     capacityCap,
L1498:     wasCapacityCapped,
L1499:   }
L1500: }
```

## EnemyManager Scene Binding, Auto-Spawning & Archetype Instantiation
- **Original Source**: `src/game/three/EnemyManager.js`
- **Reference Copy**: `reference/web-enemies/shared/EnemyManager.js`
- **Line Span**: `L1-L428`
- **Notes**: EnemyManager constructor, setMaze, spawnEnemy, spawnEnemies, dynamic light slot cap, and disposal.

```javascript
L1: // Multi-agent 3D enemy lifecycle manager for Wraith, Phantom, and Revenant archetypes.
L2: import {
L3:   ENEMY_ARCHETYPES,
L4:   ENEMY_TYPES,
L5:   getEnemyNavigationClearanceRadius,
L6:   normalizeEnemyType,
L7:   placeEnemies,
L8: } from '../generation/enemyPlacement.js'
L9: import { exploreReachableCells } from '../generation/pathfinder.js'
L10: import { isCellWalkable, isPointClearInMaze, resolveGridCollision } from '../world/gridCollision.js'
L11: import { CELL_SIZE, gridToWorld, worldToGrid } from '../world/worldCoords.js'
L12: import { setEnemySensorLightEnabled } from './buildEnemy.js'
L13: import {
L14:   ECHO_PULSE_RADIUS_TILES,
L15:   ECHO_PULSE_STUN_DURATION_SEC,
L16:   ENEMY_STATES,
L17:   EnemyAgent,
L18: } from './EnemyAgent.js'
L19: 
L20: import {
L21:   normalizeFlareEnemyType,
L22:   resolveEnemyIncapacitationDuration,
L23: } from '../mechanics/flareGunConfig.js'
L24: 
L25: const EMPTY_ENEMY_ATTACK_HITS = Object.freeze([])
L26: const EMPTY_RECOVERED_ENEMIES = Object.freeze([])
L27: const EMPTY_ENEMY_UPDATE_RESULT = Object.freeze({
L28:   attackHits: EMPTY_ENEMY_ATTACK_HITS,
L29:   recoveredEnemies: EMPTY_RECOVERED_ENEMIES,
L30: })
L31: 
L32: /**
L33:  * Manages multiple 3D enemy agents in the Three.js scene.
L34:  * Coordinates autonomous spawning, updates against player context,
L35:  * safe maze transitions, and leak-free resource disposal.
L36:  */
L37: export class EnemyManager {
L38:   constructor(scene = null, config = {}) {
L39:     this.scene = scene
L40:     this.config = {
L41:       autoSpawn: false,
L42:       count: 1,
L43:       particlesEnabled: true,
L44:       reducedMotion: false,
L45:       ...(config || {}),
L46:     }
L47: 
L48:     this.maze = null
L49:     this.enemies = new Map()
L50:     this.isDisposed = false
L51:     this._nextEnemyId = 1
L52:     this._nextEnemyTypeCounters = new Map()
L53:     this._repathBudget = { remaining: 1 }
L54:     this._appliedEchoPulseIds = new Set()
L55:     this._peerList = []
L56:     this._runtimeFrameOptions = {
L57:       repathBudget: this._repathBudget,
L58:       particlesEnabled: Boolean(this.config.particlesEnabled),
L59:       reducedMotion: Boolean(this.config.reducedMotion),
L60:       enemyPeers: this._peerList,
L61:     }
L62:   }
L63: 
L64:   setScene(scene) {
L65:     this.scene = scene || null
L66:   }
L67: 
L68:   getEnemies() {
L69:     return Array.from(this.enemies.values())
L70:   }
L71: 
L72:   getEnemy(id) {
L73:     return this.enemies.get(id) || null
L74:   }
L75: 
L76:   /**
L77:    * Selects a deterministic fallback spawn cell for an enemy that is walkable,
L78:    * collision-clear, safely distant from the player start, and never on maze.exit.
L79:    */
L80:   _pickSpawnCell(maze, preferredMinDistance = 6, enemyType = ENEMY_TYPES.WRAITH) {
L81:     if (!maze?.grid?.length || !maze.grid[0]?.length) return null
L82: 
L83:     const start = maze.start || { row: 1, col: 1 }
L84:     const exit = maze.exit || null
L85:     const minDist = Number.isFinite(preferredMinDistance)
L86:       ? Math.max(1, preferredMinDistance)
L87:       : 6
L88:     const normType = normalizeEnemyType(enemyType)
L89:     const clearanceRadius = getEnemyNavigationClearanceRadius(normType)
L90: 
L91:     const isForbiddenCell = (row, col) =>
L92:       (row === start.row && col === start.col) ||
L93:       (exit !== null && row === exit.row && col === exit.col)
L94: 
L95:     const occupiedKeys = new Set()
L96:     for (const existing of this.enemies.values()) {
L97:       if (!existing || existing.isDisposed) continue
L98:       const existingPos = existing.getPosition?.()
L99:       if (existingPos && Number.isFinite(existingPos.x) && Number.isFinite(existingPos.z)) {
L100:         const cell = worldToGrid(existingPos.x, existingPos.z, maze)
L101:         if (cell) {
L102:           occupiedKeys.add(`${cell.row},${cell.col}`)
L103:         }
L104:       } else if (existing.spawnCell) {
L105:         occupiedKeys.add(`${existing.spawnCell.row},${existing.spawnCell.col}`)
L106:       }
L107:     }
L108: 
L109:     const hasPropColliders = Boolean(
L110:       maze.propColliders &&
L111:         (Array.isArray(maze.propColliders.colliders)
L112:           ? maze.propColliders.colliders.length > 0
L113:           : Array.isArray(maze.propColliders) && maze.propColliders.length > 0)
L114:     )
L115:     const propOptions = hasPropColliders
L116:       ? {
L117:           propColliders: maze.propColliders,
L118:           ignoreTraversable: true,
L119:           includeEnemyOnly: true,
L120:         }
L121:       : null
L122: 
L123:     const isCollisionClear = (row, col) => {
L124:       if (!isCellWalkable(row, col, maze)) return false
L125:       const world = gridToWorld(row, col, maze)
L126:       if (!world) return false
L127:       return isPointClearInMaze(
L128:         world.x,
L129:         world.z,
L130:         maze,
L131:         clearanceRadius,
L132:         propOptions
L133:       )
L134:     }
L135: 
L136:     const pickBestCandidate = (candidates) => {
L137:       if (candidates.length === 0) return null
L138:       // Deterministic ordering: farthest from start first, then bottom-right tie-break.
L139:       candidates.sort(
L140:         (a, b) => b.dist - a.dist || b.row - a.row || b.col - a.col
L141:       )
L142: 
L143:       const tiers = [
L144:         (c) => !c.occupied && c.clear && c.dist >= minDist,
L145:         (c) => !c.occupied && c.clear,
L146:       ]
L147: 
L148:       for (let t = 0; t < tiers.length; t += 1) {
L149:         const predicate = tiers[t]
L150:         for (let i = 0; i < candidates.length; i += 1) {
L151:           if (predicate(candidates[i])) {
L152:             return { row: candidates[i].row, col: candidates[i].col }
L153:           }
L154:         }
L155:       }
L156:       return null
L157:     }
L158: 
L159:     const reachable = exploreReachableCells(maze.grid, start)
L160:     if (reachable.valid && reachable.distances?.size > 0) {
L161:       const reachableCandidates = []
L162:       for (const [key, dist] of reachable.distances.entries()) {
L163:         const commaIdx = key.indexOf(',')
L164:         if (commaIdx <= 0) continue
L165:         const row = Number(key.slice(0, commaIdx))
L166:         const col = Number(key.slice(commaIdx + 1))
L167:         if (!Number.isInteger(row) || !Number.isInteger(col)) continue
L168:         if (isForbiddenCell(row, col)) continue
L169:         if (!isCellWalkable(row, col, maze)) continue
L170: 
L171:         reachableCandidates.push({
L172:           row,
L173:           col,
L174:           dist,
L175:           occupied: occupiedKeys.has(key),
L176:           clear: isCollisionClear(row, col),
L177:         })
L178:       }
L179: 
L180:       const bestReachable = pickBestCandidate(reachableCandidates)
L181:       if (bestReachable) {
L182:         return bestReachable
L183:       }
L184:     }
L185: 
L186:     // Disconnected-grid fallback: deterministically scan walkable cells excluding start & exit.
L187:     const rows = maze.grid.length
L188:     const cols = maze.grid[0].length
L189:     const fallbackCandidates = []
L190:     for (let r = rows - 2; r >= 1; r -= 1) {
L191:       for (let c = cols - 2; c >= 1; c -= 1) {
L192:         if (isForbiddenCell(r, c)) continue
L193:         if (!isCellWalkable(r, c, maze)) continue
L194:         const dist = Math.abs(r - start.row) + Math.abs(c - start.col)
L195:         fallbackCandidates.push({
L196:           row: r,
L197:           col: c,
L198:           dist,
L199:           occupied: occupiedKeys.has(`${r},${c}`),
L200:           clear: isCollisionClear(r, c),
L201:         })
L202:       }
L203:     }
L204: 
L205:     return pickBestCandidate(fallbackCandidates)
L206:   }
L207: 
L208:   /**
L209:    * Spawns a new enemy agent and mounts its 3D procedural mesh to the scene.
L210:    */
L211:   spawnEnemy(options = {}) {
L212:     if (this.isDisposed) return null
L213: 
L214:     const enemyType = normalizeEnemyType(options?.type || options?.archetype)
L215:     const spawnCell =
L216:       options?.spawnCell ||
L217:       (!options?.position && this.maze
L218:         ? this._pickSpawnCell(this.maze, 6, enemyType)
L219:         : null)
L220:     if (this.maze && !options?.spawnCell && !options?.position && !spawnCell) {
L221:       return null
L222:     }
L223: 
L224:     let id = options?.id
L225:     if (!id) {
L226:       let nextIdx = (this._nextEnemyTypeCounters.get(enemyType) || 0) + 1
L227:       while (this.enemies.has(`${enemyType}-${nextIdx}`)) {
L228:         nextIdx += 1
L229:       }
L230:       this._nextEnemyTypeCounters.set(enemyType, nextIdx)
L231:       id = `${enemyType}-${nextIdx}`
L232:       this._nextEnemyId = Math.max(this._nextEnemyId + 1, nextIdx + 1)
L233:     }
L234: 
L235:     const explicitLightSetting =
L236:       typeof options?.sensorLightEnabled === 'boolean'
L237:         ? options.sensorLightEnabled
L238:         : undefined
L239:     let activeLightCount = 0
L240:     if (explicitLightSetting === undefined && Number.isFinite(this.config.maxEnemyLights)) {
L241:       for (const existing of this.enemies.values()) {
L242:         if (existing?.getMesh?.()?.userData?.rig?.sensorLight) {
L243:           activeLightCount += 1
L244:         }
L245:       }
L246:     }
L247:     const sensorLightEnabled =
L248:       explicitLightSetting !== undefined
L249:         ? explicitLightSetting
L250:         : Number.isFinite(this.config.maxEnemyLights)
L251:           ? activeLightCount < Math.max(0, Math.floor(this.config.maxEnemyLights))
L252:           : true
L253: 
L254:     const agent = new EnemyAgent(id, {
L255:       maze: this.maze,
L256:       type: enemyType,
L257:       difficulty: options?.difficulty ?? this.maze?.difficulty ?? null,
L258:       level: options?.level ?? this.maze?.level ?? 1,
L259:       enemyConfig: options?.enemyConfig ?? this.maze?.enemyConfig ?? null,
L260:       spawnCell,
L261:       position: options?.position,
L262:       yaw: options?.yaw,
L263:       sensorLightEnabled,
L264:       particlesEnabled:
L265:         typeof options?.particlesEnabled === 'boolean'
L266:           ? options.particlesEnabled
L267:           : Boolean(this.config.particlesEnabled),
L268:       reducedMotion:
L269:         typeof options?.reducedMotion === 'boolean'
L270:           ? options.reducedMotion
L271:           : Boolean(this.config.reducedMotion),
L272:       config: options?.config,
L273:       patrolRoute: options?.patrolRoute,
L274:       isManual: options?.isManual,
L275:       placementOrigin: options?.placementOrigin,
L276:       manualId: options?.manualId,
L277:       placementPreference: options?.placementPreference,
L278:     })
L279: 
L280:     const mesh = agent.getMesh()
L281:     if (mesh && this.scene) {
L282:       this.scene.add(mesh)
L283:     }
L284: 
L285:     this.enemies.set(id, agent)
L286:     this._syncRepathSlots()
L287:     return agent
L288:   }
L289: 
L290:   _syncRepathSlots() {
L291:     const count = Math.max(1, this.enemies.size)
L292:     let slot = 0
L293:     for (const agent of this.enemies.values()) {
L294:       agent.setRepathStagger?.(slot, count)
L295:       slot += 1
L296:     }
L297:   }
L298: 
L299:   removeEnemy(id) {
L300:     const agent = this.enemies.get(id)
L301:     if (!agent) return false
L302: 
L303:     agent.dispose()
L304:     this.enemies.delete(id)
L305:     this._syncRepathSlots()
L306:     return true
L307:   }
L308: 
L309:   clear() {
L310:     for (const agent of this.enemies.values()) {
L311:       agent.dispose()
L312:     }
L313:     this.enemies.clear()
L314:     this._peerList.length = 0
L315:     this._appliedEchoPulseIds.clear()
L316:   }
L317: 
L318:   /**
L319:    * Resets and updates all enemies for a new maze instance.
L320:    */
L321:   setMaze(maze, options = {}) {
L322:     this.clear()
L323:     this.maze = maze || null
L324:     this._nextEnemyId = 1
L325:     this._nextEnemyTypeCounters.clear()
L326: 
L327:     if (typeof options?.particlesEnabled === 'boolean') {
L328:       this.config.particlesEnabled = options.particlesEnabled
L329:       this._runtimeFrameOptions.particlesEnabled = options.particlesEnabled
L330:     }
L331:     if (typeof options?.reducedMotion === 'boolean') {
L332:       this.config.reducedMotion = options.reducedMotion
L333:       this._runtimeFrameOptions.reducedMotion = options.reducedMotion
L334:     }
L335: 
L336:     if (!maze) return
L337: 
L338:     const shouldAutoSpawn =
L339:       typeof options?.autoSpawn === 'boolean'
L340:         ? options.autoSpawn
L341:         : Boolean(this.config.autoSpawn)
L342: 
L343:     if (!shouldAutoSpawn) return
L344: 
L345:     const maxEnemyLights = Number.isFinite(options?.maxEnemyLights)
L346:       ? Math.max(0, Math.floor(options.maxEnemyLights))
L347:       : Number.isFinite(this.config.maxEnemyLights)
L348:         ? Math.max(0, Math.floor(this.config.maxEnemyLights))
L349:         : Infinity
L350: 
L351:     const explicitCount = Number.isInteger(options?.count)
L352:       ? options.count
L353:       : Number.isInteger(this.config.count) && options?.useLegacyCount
L354:         ? this.config.count
L355:         : undefined
L356: 
L357:     const hasExplicitOverrides =
L358:       Number.isInteger(options?.count) ||
L359:       (Array.isArray(options?.archetypes) && options.archetypes.length > 0)
L360: 
L361:     const generatedEnemies =
L362:       !hasExplicitOverrides && Array.isArray(maze.enemies) ? maze.enemies : null
L363:     const placements =
L364:       generatedEnemies !== null
L365:         ? generatedEnemies
L366:         : placeEnemies(maze, {
L367:             count: explicitCount,
L368:             archetypes: options?.archetypes || this.config.archetypes,
L369:             enemyAllocation: hasExplicitOverrides ? null : options?.enemyAllocation,
L370:           })
L371: 
L372:     if (placements.length > 0) {
L373:       for (let i = 0; i < placements.length; i += 1) {
L374:         const placement = placements[i]
L375:         this.spawnEnemy({
L376:           id: placement.id,
L377:           type: placement.type,
L378:           spawnCell: placement.spawnCell,
L379:           patrolRoute: placement.patrolRoute,
L380:           sensorLightEnabled: i < maxEnemyLights,
L381:           isManual: placement.isManual,
L382:           placementOrigin: placement.placementOrigin,
L383:           manualId: placement.manualId,
L384:           placementPreference: placement.placementPreference,
L385:           config: options?.config,
L386:         })
L387:       }
L388:       return
L389:     }
L390: 
L391:     // Fallback for tiny test mazes with explicit positive count
L392:     const fallbackCount = Number.isInteger(explicitCount) ? explicitCount : 0
L393:     const rawFallbackArchetypes =
L394:       Array.isArray(options?.archetypes) && options.archetypes.length > 0
L395:         ? options.archetypes
L396:         : Array.isArray(this.config.archetypes) && this.config.archetypes.length > 0
L397:           ? this.config.archetypes
L398:           : [ENEMY_TYPES.WRAITH]
L399:     const fallbackArchetypes = rawFallbackArchetypes.map(normalizeEnemyType)
L400:     const fallbackTypeCounts = {}
L401:     for (let i = 0; i < fallbackCount; i += 1) {
L402:       const fallbackType = fallbackArchetypes[i % fallbackArchetypes.length]
L403:       fallbackTypeCounts[fallbackType] = (fallbackTypeCounts[fallbackType] || 0) + 1
L404:       this.spawnEnemy({
L405:         id: `${fallbackType}-${fallbackTypeCounts[fallbackType]}`,
L406:         type: fallbackType,
L407:         sensorLightEnabled: i < maxEnemyLights,
L408:         config: options?.config,
L409:       })
L410:     }
L411:   }
L412: 
L413:   /**
L414:    * Resets spawn positions, AI states, awareness, navigation, temporary effects,
L415:    * and attack timers for all managed enemies.
L416:    */
L417:   resetEnemyStates() {
L418:     if (this.isDisposed) return
L419:     this._appliedEchoPulseIds.clear()
L420:     for (const agent of this.enemies.values()) {
L421:       if (typeof agent.resetState === 'function') {
L422:         agent.resetState()
L423:       } else {
L424:         agent.resetAttackState()
L425:       }
L426:     }
L427:   }
L428: 
```

## MazeSceneEngine EnemyManager Initialization & SetMaze Wiring
- **Original Source**: `src/game/three/MazeSceneEngine.js`
- **Reference Copy**: `reference/web-enemies/integration/MazeSceneEngine.js`
- **Line Span**: `L1065-L1105`
- **Notes**: Scene engine setup of EnemyManager.

```javascript
L1065:         1,
L1066:         Math.round(canvasHost.clientHeight || hostRect?.height || 1)
L1067:       )
L1068:       this._lastViewportMetrics = null
L1069: 
L1070:     this.scene = new THREE.Scene()
L1071:     this.collectibleManager = new CollectibleManager(this.scene)
L1072:     this.enemyManager = new EnemyManager(this.scene, {
L1073:       autoSpawn: true,
L1074:       maxEnemyLights: this.performanceProfile.maxEnemyLights,
L1075:       particlesEnabled: this.performanceProfile.particlesEnabled,
L1076:       reducedMotion: Boolean(this.config.horrorDirector?.reducedMotion),
L1077:       ...(this.config.enemies || {}),
L1078:     })
L1079:     this.hazardManager = new HazardManager(this.scene)
L1080:     this.hidingSpotManager = new HidingSpotManager(this.scene)
L1081:     this.hidingSpotManager.setEntryValidator((spot, options) =>
L1082:       this._tryHandleHidingDenial(spot, {
L1083:         revenantOnly: Boolean(options?.revenantOnly),
L1084:         midEntry: Boolean(
L1085:           options?.midEntry ||
L1086:             (!options?.revenantOnly && this.isPlayerTransitioningHidingController())
L1087:         ),
L1088:         allowArchetypes: options?.allowArchetypes ?? null,
L1089:       })
L1090:     )
L1091:     this.hidingSpotManager.setEntryBlocker(() =>
L1092:       this.isHazardBlockingHidingEntry()
L1093:         ? { reason: 'hazard_interaction_active' }
L1094:         : null
L1095:     )
L1096:     this.audioEngine = new HorrorAudioEngine(this.config.audio)
L1097: 
L1098:     const initialFovRaw = Number(this.config.fov ?? this.config.camera?.fov ?? DEFAULT_CONFIG.fov)
L1099:     const initialFov = Number.isFinite(initialFovRaw)
L1100:       ? Math.max(MIN_CAMERA_FOV, Math.min(MAX_CAMERA_FOV, initialFovRaw))
L1101:       : DEFAULT_CONFIG.fov
L1102:     this.config.fov = initialFov
L1103:     this.cameraShakeEnabled =
L1104:       typeof this.config.cameraShake === 'boolean'
L1105:         ? this.config.cameraShake
```

## MazeSceneEngine Level Binding & Restored Incapacitation Transfer
- **Original Source**: `src/game/three/MazeSceneEngine.js`
- **Reference Copy**: `reference/web-enemies/integration/MazeSceneEngine.js`
- **Line Span**: `L10428-L10455`
- **Notes**: Attaches maze, performance profile light/particle caps, and pending incapacitation snapshots.

```javascript
L10428: 
L10429:     this._mazeGenerationToken += 1
L10430:     if (this.enemyManager) {
L10431:       this.enemyManager.setMaze(maze, {
L10432:         autoSpawn: true,
L10433:         ...(this.config.enemies || {}),
L10434:         maxEnemyLights: this.performanceProfile.maxEnemyLights,
L10435:         particlesEnabled: this.performanceProfile.particlesEnabled,
L10436:         reducedMotion: Boolean(this.horrorDirector?.reducedMotion),
L10437:       })
L10438:       if (Array.isArray(this._pendingRestoredIncapacitatedEnemies)) {
L10439:         const pending = this._pendingRestoredIncapacitatedEnemies
L10440:         this._pendingRestoredIncapacitatedEnemies = null
L10441:         this.enemyManager.restoreIncapacitatedEnemies(pending, maze?.level ?? 1)
L10442:       }
L10443:       this._syncIncapacitatedEnemiesToHud(true)
L10444:     }
L10445: 
L10446:     if (this.environmentalFurnitureController) {
L10447:       this.environmentalFurnitureController.setMaze(maze, nextGroup, {
L10448:         reducedMotion: Boolean(this.horrorDirector?.reducedMotion),
L10449:         particlesEnabled: Boolean(this.performanceProfile?.particlesEnabled),
L10450:         qualityPreset: this.performanceProfile?.qualityPreset || 'high',
L10451:       })
L10452:     }
L10453: 
L10454:     // Resolve starting corridor direction and spawn world coordinates
L10455:     const startWorld = maze.start
```
