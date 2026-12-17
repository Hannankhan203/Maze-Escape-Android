# Excerpt 08: Cloud Save Restoration, Sandbox Diagnostics & React HUD/Minimap Integration

Verbatim excerpts covering incapacitation snapshot serialization & validation across cloud saves, Developer Sandbox enemy inspection/spawning hooks, and `MazeViewport3D.jsx` / `Minimap3D.jsx` HUD & minimap wiring.

## EnemyManager Snapshot Export & Cloud Restore Methods
- **Original Source**: `src/game/three/EnemyManager.js`
- **Reference Copy**: `reference/web-enemies/shared/EnemyManager.js`
- **Line Span**: `L597-L673`
- **Notes**: getIncapacitatedEnemySnapshots and restoreIncapacitatedEnemies.

```javascript
L597:   /**
L598:    * Returns an authoritative snapshot of all currently incapacitated enemies
L599:    * with their stable IDs, canonical types, remaining timers, and total durations.
L600:    */
L601:   getIncapacitatedEnemySnapshots() {
L602:     const snapshots = []
L603:     for (const agent of this.enemies.values()) {
L604:       if (!agent || agent.isDisposed) continue
L605:       const state = agent.getIncapacitationState?.()
L606:       if (!state?.incapacitated || !(state.remainingSec > 0)) continue
L607:       const canonicalType = normalizeFlareEnemyType(state.type)
L608:       if (!canonicalType) continue
L609:       const durationSec = Math.round(Math.max(state.remainingSec, state.durationSec || state.remainingSec) * 10) / 10
L610:       const remainingSec = Math.round(Math.max(0.1, Math.min(durationSec, state.remainingSec)) * 10) / 10
L611:       snapshots.push({
L612:         id: String(state.id),
L613:         type: canonicalType,
L614:         remainingSec,
L615:         durationSec,
L616:       })
L617:     }
L618:     snapshots.sort((a, b) => a.id.localeCompare(b.id))
L619:     return snapshots
L620:   }
L621: 
L622:   /**
L623:    * Safely restores saved incapacitated enemies matching current maze enemy IDs
L624:    * and canonical archetypes. Stale, expired, unknown, or mismatched entries are ignored.
L625:    */
L626:   restoreIncapacitatedEnemies(entries, level = null) {
L627:     if (!Array.isArray(entries) || entries.length === 0) {
L628:       return []
L629:     }
L630:     const resolvedLevel = Number.isFinite(Number(level))
L631:       ? Math.max(1, Math.floor(Number(level)))
L632:       : Math.max(1, Math.floor(Number(this.maze?.level) || 1))
L633:     const applied = []
L634:     const seenIds = new Set()
L635: 
L636:     for (let i = 0; i < entries.length; i += 1) {
L637:       const entry = entries[i]
L638:       if (!entry || typeof entry !== 'object') continue
L639:       const id = typeof entry.id === 'string' ? entry.id.trim() : ''
L640:       if (!id || seenIds.has(id)) continue
L641:       const agent = this.enemies.get(id)
L642:       if (!agent || agent.isDisposed) continue
L643: 
L644:       const canonicalType = normalizeFlareEnemyType(entry.type)
L645:       const agentType = normalizeFlareEnemyType(agent.type)
L646:       if (!canonicalType || !agentType || canonicalType !== agentType) continue
L647: 
L648:       const maxDurationForLevel = resolveEnemyIncapacitationDuration(agentType, resolvedLevel)
L649:       const rawRemaining = Number(entry.remainingSec)
L650:       if (!Number.isFinite(rawRemaining) || rawRemaining <= 0) continue
L651: 
L652:       const rawDuration = Number(entry.durationSec)
L653:       const safeDuration =
L654:         Number.isFinite(rawDuration) && rawDuration > 0
L655:           ? Math.min(maxDurationForLevel, Math.max(rawRemaining, rawDuration))
L656:           : maxDurationForLevel
L657:       const safeRemaining = Math.min(safeDuration, rawRemaining)
L658:       if (!(safeRemaining > 0)) continue
L659: 
L660:       if (agent.restoreIncapacitation?.(safeRemaining, safeDuration)) {
L661:         seenIds.add(id)
L662:         applied.push({
L663:           id,
L664:           type: agentType,
L665:           remainingSec: safeRemaining,
L666:           durationSec: safeDuration,
L667:         })
L668:       }
L669:     }
L670: 
L671:     return applied
L672:   }
L673: 
```

## Cloud Save Incapacitated Enemy Schema Validation & Clamping
- **Original Source**: `src/game/engine/cloudSaveRestoration.js`
- **Reference Copy**: `src/game/engine/cloudSaveRestoration.js (direct reference; not duplicated into reference/web-enemies)`
- **Line Span**: `L135-L190`
- **Notes**: restoreIncapacitatedEnemiesForMaze validates IDs, types, and level duration caps.

```javascript
L135: function restoreIncapacitatedEnemiesForMaze(rawEntries, maze, currentLevel, isDisabled) {
L136:   if (isDisabled || !Array.isArray(rawEntries) || rawEntries.length === 0) {
L137:     return []
L138:   }
L139:   const mazeEnemies = Array.isArray(maze?.enemies) ? maze.enemies : []
L140:   if (mazeEnemies.length === 0) {
L141:     return []
L142:   }
L143:   const enemiesById = new Map()
L144:   for (let i = 0; i < mazeEnemies.length; i += 1) {
L145:     const enemy = mazeEnemies[i]
L146:     const id = typeof enemy?.id === 'string' ? enemy.id.trim() : ''
L147:     const canonicalType = normalizeFlareEnemyType(enemy?.type)
L148:     if (id && canonicalType) {
L149:       enemiesById.set(id, canonicalType)
L150:     }
L151:   }
L152: 
L153:   const restored = []
L154:   const seenIds = new Set()
L155:   for (let i = 0; i < rawEntries.length; i += 1) {
L156:     const entry = rawEntries[i]
L157:     if (!entry || typeof entry !== 'object') continue
L158:     const id = typeof entry.id === 'string' ? entry.id.trim() : ''
L159:     if (!id || seenIds.has(id)) continue
L160:     const expectedType = enemiesById.get(id)
L161:     if (!expectedType) continue
L162: 
L163:     const savedType = normalizeFlareEnemyType(entry.type)
L164:     if (!savedType || savedType !== expectedType) continue
L165: 
L166:     const rawRemaining = Number(entry.remainingSec)
L167:     if (!Number.isFinite(rawRemaining) || rawRemaining <= 0) continue
L168: 
L169:     const maxForLevel = resolveEnemyIncapacitationDuration(expectedType, currentLevel)
L170:     const rawDuration = Number(entry.durationSec)
L171:     const safeDuration =
L172:       Number.isFinite(rawDuration) && rawDuration > 0
L173:         ? Math.round(Math.min(maxForLevel, Math.max(rawRemaining, rawDuration)) * 10) / 10
L174:         : maxForLevel
L175:     const safeRemaining = Math.round(Math.min(safeDuration, rawRemaining) * 10) / 10
L176:     if (!(safeRemaining > 0)) continue
L177: 
L178:     seenIds.add(id)
L179:     restored.push({
L180:       id,
L181:       type: expectedType,
L182:       remainingSec: safeRemaining,
L183:       durationSec: safeDuration,
L184:     })
L185:   }
L186: 
L187:   restored.sort((a, b) => a.id.localeCompare(b.id))
L188:   return restored
L189: }
L190: 
```

## MazeSceneEngine Incapacitated Enemy HUD Sync & Save Restoration Hooks
- **Original Source**: `src/game/three/MazeSceneEngine.js`
- **Reference Copy**: `reference/web-enemies/integration/MazeSceneEngine.js`
- **Line Span**: `L7690-L7775`
- **Notes**: Builds sorted UI snapshots and suppresses duplicate broadcasts.

```javascript
L7690: 
L7691:   getIncapacitatedEnemySnapshots() {
L7692:     if (this.isDisposed || !this.enemyManager) {
L7693:       return []
L7694:     }
L7695:     return this.enemyManager.getIncapacitatedEnemySnapshots()
L7696:   }
L7697: 
L7698:   applyRestoredIncapacitatedEnemies(entries) {
L7699:     if (this.isDisposed) return []
L7700:     const normalized = Array.isArray(entries) ? entries : []
L7701:     if (!this.enemyManager || !this._currentMaze || this.enemyManager.enemies.size === 0) {
L7702:       this._pendingRestoredIncapacitatedEnemies = normalized.length > 0 ? normalized : null
L7703:       if (normalized.length === 0) {
L7704:         this._syncIncapacitatedEnemiesToHud(true)
L7705:       }
L7706:       return []
L7707:     }
L7708:     this._pendingRestoredIncapacitatedEnemies = null
L7709:     const applied = this.enemyManager.restoreIncapacitatedEnemies(
L7710:       normalized,
L7711:       this._currentMaze?.level ?? 1
L7712:     )
L7713:     this._syncIncapacitatedEnemiesToHud(true)
L7714:     return applied
L7715:   }
L7716: 
L7717:   _buildIncapacitatedSyncPayload() {
L7718:     const snapshots = this.getIncapacitatedEnemySnapshots()
L7719:     const syncKey =
L7720:       snapshots.length === 0
L7721:         ? ''
L7722:         : snapshots
L7723:             .map(
L7724:               (entry) =>
L7725:                 `${entry.id}:${entry.type}:${Math.max(1, Math.ceil(entry.remainingSec))}:${entry.durationSec}`
L7726:             )
L7727:             .join('|')
L7728:     return { snapshots, syncKey }
L7729:   }
L7730: 
L7731:   _syncIncapacitatedEnemiesToHud(force = false) {
L7732:     if (this.isDisposed) return
L7733:     const { snapshots, syncKey } = this._buildIncapacitatedSyncPayload()
L7734:     if (!force && syncKey === this._lastIncapacitatedSyncKey) {
L7735:       return
L7736:     }
L7737:     this._lastIncapacitatedSyncKey = syncKey
L7738:     this._emitFlareStateChange(FLARE_FEEDBACK_TYPES.INCAPACITATED_SYNC, {
L7739:       incapacitatedEnemies: snapshots,
L7740:     })
L7741:   }
L7742: 
L7743:   _initFlarePools() {
L7744:     if (!this.scene || this._flareSharedGeometries) return
L7745: 
L7746:     // Pre-allocate persistent flare PointLights attached permanently to the scene with
L7747:     // visible = true and intensity = 0 while idle so NUM_POINT_LIGHTS never changes at runtime.
L7748:     const lightPoolCount = Math.max(1, Math.floor(Number(MAX_ACTIVE_FLARE_LIGHTS) || 2))
L7749:     this._flareLightPool = []
L7750:     for (let i = 0; i < lightPoolCount; i += 1) {
L7751:       const light = new THREE.PointLight(
L7752:         FLARE_PROJECTILE_LIGHT_COLOR,
L7753:         0,
L7754:         FLARE_PROJECTILE_LIGHT_DISTANCE,
L7755:         FLARE_LIGHT_DECAY
L7756:       )
L7757:       light.name = `flare-pooled-point-light-${i}`
L7758:       light.visible = true
L7759:       light.castShadow = false
L7760:       light.intensity = 0
L7761:       this.scene.add(light)
L7762:       this._flareLightPool.push({
L7763:         index: i,
L7764:         light,
L7765:         leased: false,
L7766:       })
L7767:     }
L7768: 
L7769:     // Pre-allocate shared projectile and impact geometries once per engine instance.
L7770:     const projSparkGeos = []
L7771:     for (let i = 0; i < 4; i += 1) {
L7772:       projSparkGeos.push(new THREE.SphereGeometry(0.022 - i * 0.003, 6, 4))
L7773:     }
L7774:     this._flareSharedGeometries = {
L7775:       projBodyGeo: new THREE.SphereGeometry(0.068, 10, 8),
```

## MazeSceneEngine Sandbox Enemy Getter & Spawning Hooks
- **Original Source**: `src/game/three/MazeSceneEngine.js`
- **Reference Copy**: `reference/web-enemies/integration/MazeSceneEngine.js`
- **Line Span**: `L2045-L2135`
- **Notes**: getEnemyManager, spawnEnemy, clearEnemies, and test helpers.

```javascript
L2045:   }
L2046: 
L2047:   getEnemyManager() {
L2048:     return this.enemyManager
L2049:   }
L2050: 
L2051:   spawnEnemy(options = {}) {
L2052:     const enemy = this.enemyManager ? this.enemyManager.spawnEnemy(options) : null
L2053:     if (enemy && this.graphicsConfig?.highContrast) {
L2054:       syncEnemyHighContrast(enemy.getMesh?.(), true)
L2055:     }
L2056:     return enemy
L2057:   }
L2058: 
L2059:   clearEnemies() {
L2060:     this.enemyManager?.clear()
L2061:   }
L2062: 
L2063:   clearHazards() {
L2064:     const wasTraversingPipe = Boolean(this._isTraversingPipe)
L2065:     this.hazardManager?.clear()
L2066:     if (this._propCollisionIndex) {
L2067:       clearDynamicColliders(this._propCollisionIndex, { excludeCategory: 'furniture' })
L2068:     }
L2069:     if (wasTraversingPipe && this._currentMaze && this._playerWorldPos) {
L2070:       const floorY = getElevatorFloorHeightAtWorld(
L2071:         this._playerWorldPos.x,
L2072:         this._playerWorldPos.z,
L2073:         this._currentMaze
L2074:       )
L2075:       this._resetPlayerVerticalState()
L2076:       this._playerWorldPos.y = floorY
L2077:       if (this._playerGroup) {
L2078:         this._playerGroup.position.y = floorY
L2079:       }
L2080:       this.cameraRig?.setPlayerPosition?.(
L2081:         this._playerWorldPos.x,
L2082:         floorY,
L2083:         this._playerWorldPos.z
L2084:       )
L2085:     }
L2086:     this._notifyStealthChange(true)
L2087:   }
L2088: 
L2089:   getHazardManager() {
L2090:     return this.hazardManager
L2091:   }
L2092: 
L2093:   getHidingSpotManager() {
L2094:     return this.hidingSpotManager
L2095:   }
L2096: 
L2097:   clearHidingSpots() {
L2098:     this.metalCupboardController?.reset?.()
L2099:     this.elevatedPlatformController?.reset?.()
L2100:     this.pipeCrawlspaceController?.reset?.()
L2101:     this.machineryController?.reset?.()
L2102:     this.wallAlcoveController?.reset?.()
L2103:     this.heavyCurtainsController?.reset?.()
L2104:     this.floorHatchController?.reset?.()
L2105:     this.storageShelvesController?.reset?.()
L2106:     this.hidingSpotManager?.clear()
L2107:     this.cameraRig?.clearHidingState?.()
L2108:     this._notifyStealthChange(true)
L2109:   }
L2110: 
L2111:   _syncHidingSpotColliders() {
L2112:     if (this.isDisposed || !this.hidingSpotManager || !this._propCollisionIndex) {
L2113:       return { changed: false }
L2114:     }
L2115:     const res = this.hidingSpotManager.syncCollidersToIndex(this._propCollisionIndex)
L2116:     // If a hiding spot collider was re-enabled (e.g. after exit/cancel) while an enemy stepped into
L2117:     // the suppressed footprint, slide the enemy cleanly clear so it never gets trapped by the spot OBB.
L2118:     if (res?.changed && this.enemyManager && this._currentMaze) {
L2119:       const enemies = this.enemyManager.getEnemies?.() || []
L2120:       for (let i = 0; i < enemies.length; i += 1) {
L2121:         const enemy = enemies[i]
L2122:         if (!enemy || enemy.isDisposed || !enemy.worldPos) continue
L2123:         const radius = enemy.config?.radius || 0.64
L2124:         const col = resolveGridCollision(enemy.worldPos.x, enemy.worldPos.z, this._currentMaze, {
L2125:           radius,
L2126:           propColliders: this._propCollisionIndex,
L2127:           includeEnemyOnly: true,
L2128:         })
L2129:         if (
L2130:           Number.isFinite(col?.x) &&
L2131:           Number.isFinite(col?.z) &&
L2132:           Math.hypot(col.x - enemy.worldPos.x, col.z - enemy.worldPos.z) > 0.02
L2133:         ) {
L2134:           enemy.worldPos.x = col.x
L2135:           enemy.worldPos.z = col.z
```

## MazeSceneEngine Main Frame Update Loop Around EnemyManager & Director
- **Original Source**: `src/game/three/MazeSceneEngine.js`
- **Reference Copy**: `reference/web-enemies/integration/MazeSceneEngine.js`
- **Line Span**: `L11835-L11910`
- **Notes**: Stepping EnemyManager, applying attack hits, waking notices, and flare projectile updates.

```javascript
L11835:     let enemyResult = null
L11836:     if (
L11837:       this.enemyManager &&
L11838:       !this.isGameOver &&
L11839:       !this.hasWon &&
L11840:       !sequenceProtected
L11841:     ) {
L11842:       enemyResult = this.enemyManager.update(
L11843:         safeDelta,
L11844:         {
L11845:           playerWorldPos: this._playerWorldPos,
L11846:           playerGridCell: resolvePlayerGridCell(),
L11847:           playerMotion: this._motionSample,
L11848:           playerHidden: sequenceProtected,
L11849:           hidingSpot: hidingPerception,
L11850:           activeEffects: effectiveActiveEffects,
L11851:           soundEvent: sequenceProtected ? null : this._soundEvent,
L11852:         },
L11853:         {
L11854:           particlesEnabled: Boolean(this.performanceProfile?.particlesEnabled),
L11855:           reducedMotion: Boolean(this.horrorDirector?.reducedMotion),
L11856:         }
L11857:       )
L11858:       if (!sequenceProtected && enemyResult?.attackHits?.length > 0) {
L11859:         for (let i = 0; i < enemyResult.attackHits.length; i += 1) {
L11860:           const hit = enemyResult.attackHits[i]
L11861:           if (
L11862:             hit.enemyType === ENEMY_TYPES.REVENANT ||
L11863:             hit.enemyType === 'revenant' ||
L11864:             hit.enemyType === ENEMY_TYPES.PHANTOM ||
L11865:             hit.enemyType === 'phantom'
L11866:           ) {
L11867:             const abortReason =
L11868:               hit.enemyType === ENEMY_TYPES.PHANTOM || hit.enemyType === 'phantom'
L11869:                 ? 'phantom_attack_during_entry'
L11870:                 : 'revenant_attack_during_entry'
L11871:             this._abortAnyEnteringHidingController(abortReason)
L11872:           }
L11873:           this.applyDamage(hit.damage, {
L11874:             enemyId: hit.enemyId,
L11875:             enemyType: hit.enemyType,
L11876:           })
L11877:         }
L11878:       }
L11879:       if (enemyResult?.recoveredEnemies?.length > 0) {
L11880:         for (let i = 0; i < enemyResult.recoveredEnemies.length; i += 1) {
L11881:           const rec = enemyResult.recoveredEnemies[i]
L11882:           this.audioEngine?.onEnemyRecovered?.(rec.enemyType, rec.worldPos, rec.enemyId)
L11883:           this._emitFlareStateChange(FLARE_FEEDBACK_TYPES.ENEMY_AWAKENED, {
L11884:             eventId: `wake-${this._mazeGenerationToken}-${++this._incapacitationEventSeq}`,
L11885:             enemyId: rec.enemyId ?? null,
L11886:             enemyType: rec.enemyType,
L11887:           })
L11888:         }
L11889:       }
L11890:       this._syncIncapacitatedEnemiesToHud(false)
L11891:       if (!sequenceProtected) {
L11892:         this._enforceMidEntryRevenantThreatCancellation()
L11893:       }
L11894:     }
L11895: 
L11896:     if (!weaponSteppedThisFrame) {
L11897:       this._updateWeaponStateMachine(safeDelta)
L11898:     }
L11899: 
L11900:     if (!this.isGameOver && !this.hasWon && !sequenceProtected) {
L11901:       this._updateFlareProjectiles(safeDelta)
L11902:     }
L11903: 
L11904:     if (
L11905:       this.hazardManager &&
L11906:       !this.isGameOver &&
L11907:       !this.hasWon &&
L11908:       !sequenceProtected
L11909:     ) {
L11910:       const hazardResult = this.hazardManager.update(safeDelta, {
```

## Developer Sandbox Diagnostics Enemy Extraction & Spawn Clearance Validation
- **Original Source**: `src/game/sandbox/sandboxDiagnostics.js`
- **Reference Copy**: `src/game/sandbox/sandboxDiagnostics.js (direct reference; not duplicated into reference/web-enemies)`
- **Line Span**: `L204-L265`
- **Notes**: Inspects live enemy archetypes, AI states, and manager registration.

```javascript
L204:   // 2. Enemies
L205:   const enemyManager = engine?.getEnemyManager?.() || null
L206:   const enemyList =
L207:     enemyManager?.getEnemies?.() ||
L208:     (Array.isArray(maze?.enemies) ? maze.enemies : [])
L209: 
L210:   for (let i = 0; i < enemyList.length; i += 1) {
L211:     const rawE = enemyList[i]
L212:     if (!rawE) continue
L213:     const eStateResult = typeof rawE.getState === 'function' ? rawE.getState() : null
L214:     const e = eStateResult && typeof eStateResult === 'object' ? { ...rawE, ...eStateResult } : rawE
L215:     const enemyType = e.type || e.archetype || 'unknown'
L216:     const enemyAiState = typeof eStateResult === 'string' ? eStateResult : (e.state || 'patrol')
L217:     const liveCell = typeof rawE.getGridCell === 'function' ? rawE.getGridCell() : null
L218:     const spawnCell = e.spawnCell || liveCell || e.currentCell || { row: e.row ?? 0, col: e.col ?? 0 }
L219:     const currentCell = liveCell || e.currentCell || spawnCell
L220:     const row = Number.isInteger(spawnCell.row) ? spawnCell.row : 0
L221:     const col = Number.isInteger(spawnCell.col) ? spawnCell.col : 0
L222:     const worldPos = {
L223:       x: e.worldPos?.x ?? e.position?.x ?? e.x ?? 0,
L224:       y: e.worldPos?.y ?? e.position?.y ?? e.y ?? 0,
L225:       z: e.worldPos?.z ?? e.position?.z ?? e.z ?? 0,
L226:     }
L227:     const meta = resolveOriginMeta(e, SANDBOX_CATEGORY_IDS.ENEMIES, enemyType, row, col)
L228:     const active = !e.isDisposed && e.active !== false
L229:     const ent = {
L230:       id: e.id || `enemy-${enemyType}-${row}-${col}-${i}`,
L231:       manualId: meta.manualId,
L232:       category: SANDBOX_CATEGORY_IDS.ENEMIES,
L233:       categoryLabel: 'Enemies',
L234:       type: enemyType,
L235:       label: ITEM_LABEL_LOOKUP.get(`${SANDBOX_CATEGORY_IDS.ENEMIES}:${enemyType}`) || String(enemyType).toUpperCase(),
L236:       gridCoord: { row, col },
L237:       currentGridCoord: currentCell,
L238:       worldPos,
L239:       seed,
L240:       status: enemyAiState,
L241:       active,
L242:       interactable: false,
L243:       distanceToPlayer: calcEuclideanDist(worldPos, playerWorldPos),
L244:       gridDistance: calcManhattanDist(currentCell, playerGridCell),
L245:       origin: meta.origin,
L246:       preference: meta.preference,
L247:       entityState: {
L248:         archetype: enemyType,
L249:         aiState: enemyAiState,
L250:         spawnCell: { row, col },
L251:         currentCell: { row: currentCell.row ?? row, col: currentCell.col ?? col },
L252:         stunned: Boolean(e.isStunned || e.stunTimer > 0),
L253:         slowed: Boolean(
L254:           e.isTimeSlowed ||
L255:             (e.speedMultiplier && e.speedMultiplier < 1) ||
L256:             (e.slowFactor && e.slowFactor < 1)
L257:         ),
L258:         watchersEyeRevealed: Boolean(e.isWatchersEyeRevealed),
L259:         registeredInManager: Boolean(enemyManager),
L260:       },
L261:     }
L262:     entities.push({ ...ent, ...computeEntityValidation(ent) })
L263:   }
L264: 
L265:   // 3. Hiding Spots
```

## MazeViewport3D Active Effects Sync & Incapacitated/Wake HUD Notices
- **Original Source**: `src/components/game/MazeViewport3D.jsx`
- **Reference Copy**: `src/components/game/MazeViewport3D.jsx (direct reference; not duplicated into reference/web-enemies)`
- **Line Span**: `L2845-L2915`
- **Notes**: Renders incapacitated enemy countdown badges and wake banners.

```javascript
L2845:                 ) : null}
L2846: 
L2847:                 {incapacitatedEnemies.length > 0 &&
L2848:                 !isGameOver &&
L2849:                 !hasWon &&
L2850:                 !isLevelTransitioning &&
L2851:                 !audioPaused ? (
L2852:                   <div
L2853:                     className="maze-incap-stack"
L2854:                     role="status"
L2855:                     aria-live="polite"
L2856:                     data-incapacitated-enemies-hud="true"
L2857:                   >
L2858:                     {incapacitatedEnemies.map((entry) => (
L2859:                       <div
L2860:                         key={entry.id}
L2861:                         className={[
L2862:                           'maze-incap-item',
L2863:                           `maze-incap-item--${entry.type}`,
L2864:                         ].join(' ')}
L2865:                         data-incap-enemy-id={entry.id}
L2866:                         data-incap-enemy-type={entry.type}
L2867:                       >
L2868:                         <span className="maze-incap-item__label">{entry.label}</span>
L2869:                         <span className="maze-incap-item__timer">
L2870:                           {formatIncapacitationCountdown(entry.remainingSec)}
L2871:                         </span>
L2872:                       </div>
L2873:                     ))}
L2874:                   </div>
L2875:                 ) : null}
L2876: 
L2877:                 {enemyWakeNotices.length > 0 &&
L2878:                 !isGameOver &&
L2879:                 !hasWon &&
L2880:                 !isLevelTransitioning &&
L2881:                 !audioPaused ? (
L2882:                   <div
L2883:                     className="maze-wake-stack"
L2884:                     role="status"
L2885:                     aria-live="assertive"
L2886:                     data-enemy-wake-notices-hud="true"
L2887:                   >
L2888:                     {enemyWakeNotices.map((notice) => (
L2889:                       <div
L2890:                         key={notice.eventId}
L2891:                         className={[
L2892:                           'maze-wake-notice',
L2893:                           `maze-wake-notice--${notice.enemyType}`,
L2894:                         ].join(' ')}
L2895:                         data-wake-enemy-type={notice.enemyType}
L2896:                       >
L2897:                         {notice.text}
L2898:                       </div>
L2899:                     ))}
L2900:                   </div>
L2901:                 ) : null}
L2902:               </div>
L2903: 
L2904:               {/* Top-Right Controls: Fullscreen Toggle */}
L2905:               <div className="maze-hud-top-right">
L2906:                 <button
L2907:                   type="button"
L2908:                   className={[
L2909:                     'maze-fullscreen-btn',
L2910:                     fullscreenState.isFullscreen ? 'maze-fullscreen-btn--active' : '',
L2911:                   ]
L2912:                     .filter(Boolean)
L2913:                     .join(' ')}
L2914:                   data-viewport-control="true"
L2915:                   data-fullscreen-toggle="true"
```

## Minimap3D Live Enemy Motion & Watcher's Eye Wiring
- **Original Source**: `src/components/game/Minimap3D.jsx`
- **Reference Copy**: `src/components/game/Minimap3D.jsx (direct reference; not duplicated into reference/web-enemies)`
- **Line Span**: `L380-L425`
- **Notes**: Integrates live enemy positions and Watcher's Eye state into minimap signature cache.

```javascript
L380:           ? `r${activeCell.row}`
L381:           : 'n'
L382:       const yawSig = Number.isFinite(motion.yaw) ? motion.yaw.toFixed(2) : '0'
L383:       const activeEnemies = motion.enemies ?? data.enemies
L384:       const activeHazards = motion.hazards ?? data.hazards ?? data.maze?.hazards
L385:       const enemyThreatSig =
L386:         data.watchersEyeActive && activeEnemies
L387:           ? `eye:${Date.now() >> 7}`
L388:           : activeEnemies
L389:             ? `e:${wx},${wz}`
L390:             : 'ne'
L391:       const effectSig = `${data.spiritLanternActive ? 1 : 0}${data.echoRevealActive ? 1 : 0}${data.watchersEyeActive ? 1 : 0}${data.spectralCompassActive ? 1 : 0}`
L392:       const wfSig = `${data.activeHint?.direction || ''}:${currentWayfinder?.direction || ''}:${currentWayfinder?.targetType || ''}`
L393:       const sig = `${data.runKey}|${logicalWidth}x${logicalHeight}@${dpr}|${exploration.discoveredCount}|${wx},${wz}|${yawSig}|${data.items.length}|${data.keycards.length}|${data.isExitLocked}|${effectSig}|${enemyThreatSig}|${wfSig}`
L394: 
L395:       if (!force && sig === lastRenderSigRef.current) {
L396:         return
L397:       }
L398:       lastRenderSigRef.current = sig
L399: 
L400:       renderMinimapCanvas(canvas, {
L401:         maze: data.maze,
L402:         exploration,
L403:         playerCell: activeCell,
L404:         playerWorldPos: motion.worldPos,
L405:         yaw: motion.yaw,
L406:         items: data.items,
L407:         keycards: data.keycards,
L408:         hazards: activeHazards,
L409:         enemies: activeEnemies,
L410:         echoPath: data.echoPath,
L411:         objectivesEnabled: data.objectivesEnabled,
L412:         isExitLocked: data.isExitLocked,
L413:         activeHint: data.activeHint,
L414:         wayfinderTarget: data.wayfinderEnabled ? currentWayfinder : null,
L415:         spiritLanternActive: data.spiritLanternActive,
L416:         echoRevealActive: data.echoRevealActive,
L417:         watchersEyeActive: data.watchersEyeActive,
L418:         spectralCompassActive: data.spectralCompassActive,
L419:         activeEffects: data.activeEffects,
L420:         logicalWidth,
L421:         logicalHeight,
L422:         dpr,
L423:       })
L424:     },
L425:     [ensureExploration]
```
