# Excerpt 04: Movement, Dual-Tier Navigation, Prop Avoidance & Peer Separation

Verbatim excerpts covering Wraith BFS steering vs Phantom/Revenant off-center lane biasing + 9x9 collision-aware sub-cell A* + melee approach ring search, dynamic wall sliding, 10-angle obstacle avoidance, stuck recovery, and multi-enemy separation.

## Navigation Waypoints, Prop Pathfinding, Corner Arcs & Melee Approach Search
- **Original Source**: `src/game/three/EnemyAgent.js`
- **Reference Copy**: `reference/web-enemies/shared/EnemyAgent.js`
- **Line Span**: `L2876-L3813`
- **Notes**: Prop blocking checks, _selectClearLaneWaypoint, _findBestMeleeApproachPos, _navigateToCell, and _applyTurningMotion.

```javascript
L2876:   _getNavigationClearanceRadius() {
L2877:     const physicalRadius = Number.isFinite(this.config?.radius)
L2878:       ? Math.max(0.05, this.config.radius)
L2879:       : 0.64
L2880:     return getNavigationClearanceRadius(physicalRadius, NAV_CLEARANCE_MARGIN)
L2881:   }
L2882: 
L2883:   _resolveSafeTargetWorldPos(targetWorldPos, targetCell) {
L2884:     if (!this.maze) return null
L2885:     const clearanceRadius = this._getNavigationClearanceRadius()
L2886:     const physRadius = this.config?.radius || 0.64
L2887:     const fallbackCenter = targetCell ? gridToWorld(targetCell.row, targetCell.col, this.maze) : null
L2888:     if (
L2889:       !targetWorldPos ||
L2890:       !Number.isFinite(targetWorldPos.x) ||
L2891:       !Number.isFinite(targetWorldPos.z)
L2892:     ) {
L2893:       if (
L2894:         fallbackCenter &&
L2895:         !this._isPointClearForRevenant(fallbackCenter.x, fallbackCenter.z, clearanceRadius)
L2896:       ) {
L2897:         return (
L2898:           this._findClearDetourWaypoint(fallbackCenter, 1, 0, 0, clearanceRadius) || fallbackCenter
L2899:         )
L2900:       }
L2901:       return fallbackCenter
L2902:     }
L2903:     const rawCell = worldToGrid(targetWorldPos.x, targetWorldPos.z, this.maze)
L2904:     if (!rawCell || !isCellWalkable(rawCell.row, rawCell.col, this.maze)) {
L2905:       return fallbackCenter
L2906:     }
L2907:     if (this._isPointClearForRevenant(targetWorldPos.x, targetWorldPos.z, clearanceRadius)) {
L2908:       return { x: targetWorldPos.x, z: targetWorldPos.z }
L2909:     }
L2910:     const col = resolveGridCollision(targetWorldPos.x, targetWorldPos.z, this.maze, {
L2911:       radius: clearanceRadius,
L2912:       propColliders: this.maze.propColliders || null,
L2913:       passes: 3,
L2914:       includeEnemyOnly: true,
L2915:     })
L2916:     if (
L2917:       Number.isFinite(col?.x) &&
L2918:       Number.isFinite(col?.z) &&
L2919:       this._isPointClearForRevenant(col.x, col.z, physRadius)
L2920:     ) {
L2921:       return { x: col.x, z: col.z }
L2922:     }
L2923:     const detour = this._findClearDetourWaypoint(
L2924:       Number.isFinite(col?.x) && Number.isFinite(col?.z) ? col : targetWorldPos,
L2925:       1,
L2926:       0,
L2927:       this._avoidanceSide,
L2928:       clearanceRadius
L2929:     )
L2930:     if (detour) {
L2931:       return detour
L2932:     }
L2933:     if (Number.isFinite(col?.x) && Number.isFinite(col?.z)) {
L2934:       return { x: col.x, z: col.z }
L2935:     }
L2936:     return fallbackCenter
L2937:   }
L2938: 
L2939:   _isPointClearForRevenant(px, pz, radius = this._getNavigationClearanceRadius()) {
L2940:     if (!this.maze || !Number.isFinite(px) || !Number.isFinite(pz)) return false
L2941:     const safeRadius = Number.isFinite(radius)
L2942:       ? Math.max(0.05, radius)
L2943:       : this._getNavigationClearanceRadius()
L2944:     return isPointClearInMaze(px, pz, this.maze, safeRadius, { includeEnemyOnly: true })
L2945:   }
L2946: 
L2947:   _findClearDetourWaypoint(
L2948:     basePos,
L2949:     dirX,
L2950:     dirZ,
L2951:     preferSide = 0,
L2952:     radius = this._getNavigationClearanceRadius()
L2953:   ) {
L2954:     if (!basePos || !this.maze) return null
L2955:     const len = Math.hypot(dirX, dirZ)
L2956:     const ux = len > 1e-4 ? dirX / len : 1
L2957:     const uz = len > 1e-4 ? dirZ / len : 0
L2958:     const nx = -uz
L2959:     const nz = ux
L2960:     const signs = preferSide < 0 ? [-1, 1] : [1, -1]
L2961:     const offsets = [0.45, 0.72, 1.0, 1.28, 1.56]
L2962:     for (let o = 0; o < offsets.length; o += 1) {
L2963:       const off = offsets[o]
L2964:       for (let s = 0; s < signs.length; s += 1) {
L2965:         const cx = basePos.x + nx * off * signs[s]
L2966:         const cz = basePos.z + nz * off * signs[s]
L2967:         if (this._isPointClearForRevenant(cx, cz, radius)) {
L2968:           return { x: cx, z: cz }
L2969:         }
L2970:       }
L2971:     }
L2972:     // Also probe forward/backward diagonal shifts around central corridor props
L2973:     const diagOffsets = [
L2974:       [0.65, 0.65],
L2975:       [-0.65, 0.65],
L2976:       [0.65, -0.65],
L2977:       [-0.65, -0.65],
L2978:       [0.95, 0.95],
L2979:       [-0.95, 0.95],
L2980:       [0.95, -0.95],
L2981:       [-0.95, -0.95],
L2982:       [1.28, 1.28],
L2983:       [-1.28, 1.28],
L2984:       [1.28, -1.28],
L2985:       [-1.28, -1.28],
L2986:     ]
L2987:     for (let i = 0; i < diagOffsets.length; i += 1) {
L2988:       const cx = basePos.x + diagOffsets[i][0]
L2989:       const cz = basePos.z + diagOffsets[i][1]
L2990:       if (this._isPointClearForRevenant(cx, cz, radius)) {
L2991:         return { x: cx, z: cz }
L2992:       }
L2993:     }
L2994:     return null
L2995:   }
L2996: 
L2997:   _findBestMeleeApproachPos(
L2998:     playerWorldPos,
L2999:     radius = this._getNavigationClearanceRadius(),
L3000:     ignoreOwnerId = null
L3001:   ) {
L3002:     if (!playerWorldPos || !this.maze) return null
L3003:     const propColliders = this.maze.propColliders || null
L3004:     const navClearance = this._getNavigationClearanceRadius()
L3005:     const physClearance = this.config?.radius || Math.max(0.05, radius)
L3006:     const reachRange =
L3007:       this.type === ENEMY_TYPES.REVENANT && ignoreOwnerId
L3008:         ? (this.config.attackRange || 2.05) + 0.65
L3009:         : this.config.attackRange || 2.05
L3010:     const maxReach = Math.max(1.2, reachRange * 0.84)
L3011:     const strikePropClear = (px, pz) =>
L3012:       !propColliders ||
L3013:       hasUnobstructedPropLineOfSight(
L3014:         px,
L3015:         pz,
L3016:         playerWorldPos.x,
L3017:         playerWorldPos.z,
L3018:         propColliders,
L3019:         ignoreOwnerId
L3020:           ? { ignoreOwnerId, includeEnemyOnly: true }
L3021:           : { includeEnemyOnly: true }
L3022:       )
L3023: 
L3024:     const directCol = resolveGridCollision(playerWorldPos.x, playerWorldPos.z, this.maze, {
L3025:       radius: navClearance,
L3026:       propColliders,
L3027:       includeEnemyOnly: true,
L3028:     })
L3029:     if (
L3030:       Number.isFinite(directCol?.x) &&
L3031:       Number.isFinite(directCol?.z) &&
L3032:       Math.hypot(directCol.x - playerWorldPos.x, directCol.z - playerWorldPos.z) <= maxReach &&
L3033:       this._isPointClearForRevenant(directCol.x, directCol.z, physClearance) &&
L3034:       checkLineOfSight(directCol, playerWorldPos, this.maze) &&
L3035:       strikePropClear(directCol.x, directCol.z) &&
L3036:       checkCorridorLineOfSight(this.worldPos, directCol, this.maze, navClearance)
L3037:     ) {
L3038:       return { x: directCol.x, z: directCol.z }
L3039:     }
L3040: 
L3041:     // Sample clear ring around the player (e.g. when player stands right beside a hiding spot, wall, or crate)
L3042:     const ringRadii = [0.95, 1.32, 1.65, maxReach]
L3043:     const angleCount = 16
L3044:     let bestCand = null
L3045:     let bestScore = Infinity
L3046: 
L3047:     for (let pass = 0; pass < 2; pass += 1) {
L3048:       const testRadius = pass === 0 ? navClearance : physClearance
L3049:       for (let rIdx = 0; rIdx < ringRadii.length; rIdx += 1) {
L3050:         const r = ringRadii[rIdx]
L3051:         for (let aIdx = 0; aIdx < angleCount; aIdx += 1) {
L3052:           const ang = (aIdx / angleCount) * Math.PI * 2
L3053:           const cx = playerWorldPos.x + Math.cos(ang) * r
L3054:           const cz = playerWorldPos.z + Math.sin(ang) * r
L3055:           if (!this._isPointClearForRevenant(cx, cz, testRadius)) continue
L3056:           const cand = { x: cx, z: cz }
L3057:           if (!checkLineOfSight(cand, playerWorldPos, this.maze)) continue
L3058:           if (!strikePropClear(cx, cz)) continue
L3059:           const distFromSelf = Math.hypot(cx - this.worldPos.x, cz - this.worldPos.z)
L3060:           const directClear = checkCorridorLineOfSight(
L3061:             this.worldPos,
L3062:             cand,
L3063:             this.maze,
L3064:             testRadius
L3065:           )
L3066:           const score = distFromSelf + (directClear ? 0 : 1.8) + r * 0.25
L3067:           if (score < bestScore) {
L3068:             bestScore = score
L3069:             bestCand = cand
L3070:           }
L3071:         }
L3072:       }
L3073:       if (bestCand) break
L3074:     }
L3075: 
L3076:     if (bestCand) return bestCand
L3077:     if (
L3078:       Number.isFinite(directCol?.x) &&
L3079:       Number.isFinite(directCol?.z) &&
L3080:       this._isPointClearForRevenant(directCol.x, directCol.z, physClearance)
L3081:     ) {
L3082:       return { x: directCol.x, z: directCol.z }
L3083:     }
L3084:     return null
L3085:   }
L3086: 
L3087:   _buildPropDetourSegment(
L3088:     fromPos,
L3089:     toPos,
L3090:     clearanceRadius = this._getNavigationClearanceRadius(),
L3091:     corridorCells = null
L3092:   ) {
L3093:     if (!fromPos || !toPos || !this.maze) return null
L3094:     const safeClearance = Math.max(this._getNavigationClearanceRadius(), clearanceRadius || 0)
L3095:     const physClearance = this.config?.radius || 0.64
L3096: 
L3097:     // Primary prop-aware multi-obstacle route planner via 9x9 sub-cell A*
L3098:     const subRes = findCollisionAwarePath(this.maze, fromPos, toPos, {
L3099:       clearanceRadius: safeClearance,
L3100:       physicalRadius: physClearance,
L3101:       corridorCells,
L3102:       preferredLaneBias: this._avoidanceSide !== 0 ? this._avoidanceSide * 0.68 : 0,
L3103:       includeEnemyOnly: true,
L3104:     })
L3105:     if (subRes.found && subRes.waypoints.length > 0) {
L3106:       const lastWp = subRes.waypoints[subRes.waypoints.length - 1]
L3107:       const endDist = Math.hypot(lastWp.x - toPos.x, lastWp.z - toPos.z)
L3108:       if (endDist <= 0.12) {
L3109:         return subRes.waypoints
L3110:       }
L3111:       if (
L3112:         checkCorridorLineOfSight(lastWp, toPos, this.maze, safeClearance) ||
L3113:         checkCorridorLineOfSight(lastWp, toPos, this.maze, physClearance) ||
L3114:         (endDist <= 0.95 && this._isPointClearForRevenant(toPos.x, toPos.z, physClearance))
L3115:       ) {
L3116:         return [...subRes.waypoints, { x: toPos.x, z: toPos.z }]
L3117:       }
L3118:     }
L3119: 
L3120:     const dx = toPos.x - fromPos.x
L3121:     const dz = toPos.z - fromPos.z
L3122:     const dist = Math.hypot(dx, dz)
L3123:     if (dist < 0.25) return null
L3124:     const ux = dx / dist
L3125:     const uz = dz / dist
L3126:     const nx = -uz
L3127:     const nz = ux
L3128: 
L3129:     let startAnchor = fromPos
L3130:     let prefixAnchor = null
L3131:     if (!this._isPointClearForRevenant(fromPos.x, fromPos.z, safeClearance)) {
L3132:       const escapeOffsets = [
L3133:         [nx * 0.65, nz * 0.65],
L3134:         [-nx * 0.65, -nz * 0.65],
L3135:         [-ux * 0.55 + nx * 0.55, -uz * 0.55 + nz * 0.55],
L3136:         [-ux * 0.55 - nx * 0.55, -uz * 0.55 - nz * 0.55],
L3137:         [-ux * 0.75, -uz * 0.75],
L3138:         [nx * 1.05, nz * 1.05],
L3139:         [-nx * 1.05, -nz * 1.05],
L3140:       ]
L3141:       for (let ei = 0; ei < escapeOffsets.length; ei += 1) {
L3142:         const ex = fromPos.x + escapeOffsets[ei][0]
L3143:         const ez = fromPos.z + escapeOffsets[ei][1]
L3144:         if (this._isPointClearForRevenant(ex, ez, safeClearance)) {
L3145:           startAnchor = { x: ex, z: ez }
L3146:           prefixAnchor = startAnchor
L3147:           break
L3148:         }
L3149:       }
L3150:     }
L3151: 
L3152:     const adx = toPos.x - startAnchor.x
L3153:     const adz = toPos.z - startAnchor.z
L3154:     const adist = Math.hypot(adx, adz)
L3155:     if (adist < 0.2) {
L3156:       return prefixAnchor ? [prefixAnchor, toPos] : [toPos]
L3157:     }
L3158:     const aux = adx / adist
L3159:     const auz = adz / adist
L3160:     const anx = -auz
L3161:     const anz = aux
L3162:     const midX = (startAnchor.x + toPos.x) * 0.5
L3163:     const midZ = (startAnchor.z + toPos.z) * 0.5
L3164: 
L3165:     if (prefixAnchor && checkCorridorLineOfSight(startAnchor, toPos, this.maze, safeClearance)) {
L3166:       return [prefixAnchor, toPos]
L3167:     }
L3168: 
L3169:     const preferSign = this._avoidanceSide !== 0 ? this._avoidanceSide : 1
L3170:     const rawLat = [0.68, 1.02, 1.32]
L3171:     const lateralSteps = []
L3172:     for (let i = 0; i < rawLat.length; i += 1) {
L3173:       lateralSteps.push(rawLat[i] * preferSign)
L3174:       lateralSteps.push(-rawLat[i] * preferSign)
L3175:     }
L3176:     const alongFracs = [0.5, 0.35, 0.65]
L3177:     for (let li = 0; li < lateralSteps.length; li += 1) {
L3178:       const lat = lateralSteps[li]
L3179:       for (let fi = 0; fi < alongFracs.length; fi += 1) {
L3180:         const f = alongFracs[fi]
L3181:         const px = startAnchor.x + adx * f + anx * lat
L3182:         const pz = startAnchor.z + adz * f + anz * lat
L3183:         if (!this._isPointClearForRevenant(px, pz, safeClearance)) continue
L3184:         const pt = { x: px, z: pz }
L3185:         if (
L3186:           checkCorridorLineOfSight(startAnchor, pt, this.maze, safeClearance) &&
L3187:           checkCorridorLineOfSight(pt, toPos, this.maze, safeClearance)
L3188:         ) {
L3189:           return prefixAnchor ? [prefixAnchor, pt, toPos] : [pt, toPos]
L3190:         }
L3191:       }
L3192:     }
L3193: 
L3194:     const rawBox = [0.85, 1.18, 1.32]
L3195:     const boxLateral = []
L3196:     for (let i = 0; i < rawBox.length; i += 1) {
L3197:       boxLateral.push(rawBox[i] * preferSign)
L3198:       boxLateral.push(-rawBox[i] * preferSign)
L3199:     }
L3200:     for (let li = 0; li < boxLateral.length; li += 1) {
L3201:       const lat = boxLateral[li]
L3202:       const p1 = { x: startAnchor.x + anx * lat, z: startAnchor.z + anz * lat }
L3203:       const p2 = { x: toPos.x + anx * lat, z: toPos.z + anz * lat }
L3204:       if (
L3205:         this._isPointClearForRevenant(p1.x, p1.z, safeClearance) &&
L3206:         this._isPointClearForRevenant(p2.x, p2.z, safeClearance) &&
L3207:         checkCorridorLineOfSight(startAnchor, p1, this.maze, safeClearance) &&
L3208:         checkCorridorLineOfSight(p1, p2, this.maze, safeClearance) &&
L3209:         checkCorridorLineOfSight(p2, toPos, this.maze, safeClearance)
L3210:       ) {
L3211:         return prefixAnchor ? [prefixAnchor, p1, p2, toPos] : [p1, p2, toPos]
L3212:       }
L3213:       const m1 = { x: midX - aux * 0.75 + anx * lat, z: midZ - auz * 0.75 + anz * lat }
L3214:       const m2 = { x: midX + aux * 0.75 + anx * lat, z: midZ + auz * 0.75 + anz * lat }
L3215:       if (
L3216:         this._isPointClearForRevenant(m1.x, m1.z, safeClearance) &&
L3217:         this._isPointClearForRevenant(m2.x, m2.z, safeClearance) &&
L3218:         checkCorridorLineOfSight(startAnchor, m1, this.maze, safeClearance) &&
L3219:         checkCorridorLineOfSight(m1, m2, this.maze, safeClearance) &&
L3220:         checkCorridorLineOfSight(m2, toPos, this.maze, safeClearance)
L3221:       ) {
L3222:         return prefixAnchor ? [prefixAnchor, m1, m2, toPos] : [m1, m2, toPos]
L3223:       }
L3224:     }
L3225:     return null
L3226:   }
L3227: 
L3228:   /**
L3229:    * Coordinates staggered repath scheduling when running under EnemyManager,
L3230:    * while allowing urgent/immediate repaths and starvation-capped fallbacks.
L3231:    */
L3232:   _tryNavigateToCell(targetCell, options = {}) {
L3233:     if (!this.maze || !targetCell) return false
L3234:     const currentCell = this.getGridCell()
L3235:     if (!currentCell) return false
L3236: 
L3237:     const resolvedWorldTarget =
L3238:       options?.targetWorldPos ||
L3239:       (this.state === ENEMY_STATES.CHASE
L3240:         ? this.lastKnownPlayerPos
L3241:         : this.state === ENEMY_STATES.INVESTIGATE
L3242:           ? (this._lastHeardWorldPos || this.lastKnownPlayerPos)
L3243:           : null)
L3244: 
L3245:     if (currentCell.row === targetCell.row && currentCell.col === targetCell.col) {
L3246:       this._deferredRepathFrames = 0
L3247:       if (
L3248:         this._usesCollisionAwareNavigation() &&
L3249:         resolvedWorldTarget &&
L3250:         Number.isFinite(resolvedWorldTarget.x) &&
L3251:         Number.isFinite(resolvedWorldTarget.z)
L3252:       ) {
L3253:         const safeWp = this._resolveSafeTargetWorldPos(resolvedWorldTarget, targetCell)
L3254:         if (safeWp) {
L3255:           const clearanceRadius = this._getNavigationClearanceRadius()
L3256:           if (
L3257:             this.maze.propColliders &&
L3258:             !checkCorridorLineOfSight(this.worldPos, safeWp, this.maze, clearanceRadius)
L3259:           ) {
L3260:             const detour = this._buildPropDetourSegment(
L3261:               this.worldPos,
L3262:               safeWp,
L3263:               clearanceRadius,
L3264:               [currentCell]
L3265:             )
L3266:             this.currentPathWaypoints =
L3267:               detour && detour.length > 0 ? detour : [{ x: safeWp.x, z: safeWp.z }]
L3268:           } else {
L3269:             this.currentPathWaypoints = [{ x: safeWp.x, z: safeWp.z }]
L3270:           }
L3271:         } else {
L3272:           this.currentPathWaypoints = []
L3273:         }
L3274:       } else {
L3275:         this.currentPathWaypoints = []
L3276:       }
L3277:       this.currentPathIndex = 0
L3278:       this.targetGridCell = targetCell
L3279:       return true
L3280:     }
L3281: 
L3282:     const budget = options?.runtimeOptions?.repathBudget || null
L3283:     const urgent = Boolean(options?.urgent)
L3284: 
L3285:     if (!urgent && budget) {
L3286:       const maxDeferFrames = Math.max(2, Math.min(8, this._repathSlotCount))
L3287:       if (budget.remaining > 0) {
L3288:         budget.remaining -= 1
L3289:         this._deferredRepathFrames = 0
L3290:       } else if (this._deferredRepathFrames >= maxDeferFrames) {
L3291:         this._deferredRepathFrames = 0
L3292:       } else {
L3293:         this._deferredRepathFrames += 1
L3294:         return false
L3295:       }
L3296:     } else {
L3297:       this._deferredRepathFrames = 0
L3298:       if (budget && budget.remaining > 0) {
L3299:         budget.remaining -= 1
L3300:       }
L3301:     }
L3302: 
L3303:     return this._navigateToCell(targetCell, currentCell, resolvedWorldTarget)
L3304:   }
L3305: 
L3306:   /**
L3307:    * Selects a collision-clear lateral waypoint candidate for a corridor cell.
L3308:    * Evaluates the preferred lateral lane first; if blocked by a wall-side prop,
L3309:    * evaluates the opposite lateral lane before falling back to center or a local detour.
L3310:    */
L3311:   _selectClearLaneWaypoint(baseWp, perpX, perpZ, preferredBias, clearanceRadius, dirX, dirZ) {
L3312:     if (!baseWp) return null
L3313:     const absBias = Math.abs(preferredBias)
L3314:     if (absBias > 0.08) {
L3315:       const sign = preferredBias >= 0 ? 1 : -1
L3316:       const primaryMagnitudes = [absBias, 0.44]
L3317:       // 1) Try preferred lateral lane
L3318:       for (let i = 0; i < primaryMagnitudes.length; i += 1) {
L3319:         const mag = primaryMagnitudes[i]
L3320:         if (i > 0 && mag >= absBias) continue
L3321:         const cx = baseWp.x + perpX * (mag * sign)
L3322:         const cz = baseWp.z + perpZ * (mag * sign)
L3323:         if (this._isPointClearForRevenant(cx, cz, clearanceRadius)) {
L3324:           return { x: cx, z: cz, laneSide: sign }
L3325:         }
L3326:       }
L3327:       // 2) Try opposite lateral lane when preferred lane is obstructed by a prop
L3328:       const oppositeMagnitudes = [absBias, 0.56, 0.4]
L3329:       for (let i = 0; i < oppositeMagnitudes.length; i += 1) {
L3330:         const mag = oppositeMagnitudes[i]
L3331:         const cx = baseWp.x + perpX * (mag * -sign)
L3332:         const cz = baseWp.z + perpZ * (mag * -sign)
L3333:         if (this._isPointClearForRevenant(cx, cz, clearanceRadius)) {
L3334:           return { x: cx, z: cz, laneSide: -sign }
L3335:         }
L3336:       }
L3337:     }
L3338:     // 3) Both lateral lanes blocked or zero bias: test cell center
L3339:     if (this._isPointClearForRevenant(baseWp.x, baseWp.z, clearanceRadius)) {
L3340:       return { x: baseWp.x, z: baseWp.z, laneSide: 0 }
L3341:     }
L3342:     // 4) Center also blocked: probe local clear detour around obstacle
L3343:     const detour = this._findClearDetourWaypoint(
L3344:       baseWp,
L3345:       dirX,
L3346:       dirZ,
L3347:       preferredBias,
L3348:       clearanceRadius
L3349:     )
L3350:     if (detour) {
L3351:       return { x: detour.x, z: detour.z, laneSide: 0 }
L3352:     }
L3353:     return null
L3354:   }
L3355: 
L3356:   /**
L3357:    * Plans a path from current grid cell to destination grid cell using BFS + prop-aware
L3358:    * sub-cell A* routing, off-center corridor lane selection (with opposite-lane fallback),
L3359:    * corner-arc shaping, and authoritative clearance-verified string pulling.
L3360:    */
L3361:   _navigateToCell(targetCell, precomputedCurrentCell = null, targetWorldPos = null) {
L3362:     if (!this.maze || !targetCell) return false
L3363:     const currentCell = precomputedCurrentCell || this.getGridCell()
L3364:     if (!currentCell) return false
L3365: 
L3366:     const resolvedWorldTarget =
L3367:       targetWorldPos ||
L3368:       (this.state === ENEMY_STATES.CHASE
L3369:         ? this.lastKnownPlayerPos
L3370:         : this.state === ENEMY_STATES.INVESTIGATE
L3371:           ? (this._lastHeardWorldPos || this.lastKnownPlayerPos)
L3372:           : null)
L3373: 
L3374:     if (currentCell.row === targetCell.row && currentCell.col === targetCell.col) {
L3375:       if (
L3376:         this._usesCollisionAwareNavigation() &&
L3377:         resolvedWorldTarget &&
L3378:         Number.isFinite(resolvedWorldTarget.x) &&
L3379:         Number.isFinite(resolvedWorldTarget.z)
L3380:       ) {
L3381:         const safeWp = this._resolveSafeTargetWorldPos(resolvedWorldTarget, targetCell)
L3382:         if (safeWp) {
L3383:           const clearanceRadius = this._getNavigationClearanceRadius()
L3384:           if (
L3385:             this.maze.propColliders &&
L3386:             !checkCorridorLineOfSight(this.worldPos, safeWp, this.maze, clearanceRadius)
L3387:           ) {
L3388:             const detour = this._buildPropDetourSegment(
L3389:               this.worldPos,
L3390:               safeWp,
L3391:               clearanceRadius,
L3392:               [currentCell]
L3393:             )
L3394:             this.currentPathWaypoints =
L3395:               detour && detour.length > 0 ? detour : [{ x: safeWp.x, z: safeWp.z }]
L3396:           } else {
L3397:             this.currentPathWaypoints = [{ x: safeWp.x, z: safeWp.z }]
L3398:           }
L3399:         } else {
L3400:           this.currentPathWaypoints = []
L3401:         }
L3402:       } else {
L3403:         this.currentPathWaypoints = []
L3404:       }
L3405:       this.currentPathIndex = 0
L3406:       this.targetGridCell = targetCell
L3407:       return true
L3408:     }
L3409: 
L3410:     let pathResult = findShortestPath(this.maze.grid, currentCell, targetCell)
L3411:     let fallbackTargetCell = targetCell
L3412:     if (!pathResult.found || pathResult.path.length <= 1) {
L3413:       const neighbors = [
L3414:         { row: targetCell.row - 1, col: targetCell.col },
L3415:         { row: targetCell.row + 1, col: targetCell.col },
L3416:         { row: targetCell.row, col: targetCell.col - 1 },
L3417:         { row: targetCell.row, col: targetCell.col + 1 },
L3418:       ]
L3419:       let foundFallback = false
L3420:       for (const n of neighbors) {
L3421:         if (isCellWalkable(n.row, n.col, this.maze)) {
L3422:           const subRes = findShortestPath(this.maze.grid, currentCell, n)
L3423:           if (subRes.found && subRes.path.length > 1) {
L3424:             pathResult = subRes
L3425:             fallbackTargetCell = n
L3426:             foundFallback = true
L3427:             break
L3428:           }
L3429:         }
L3430:       }
L3431:       if (!foundFallback || !pathResult.found || pathResult.path.length <= 1) {
L3432:         this._failedNavAttempts += 1
L3433:         return false
L3434:       }
L3435:     }
L3436:     this._failedNavAttempts = 0
L3437: 
L3438:     // Convert cell path (skipping current starting cell) to world coordinates
L3439:     const rawWaypoints = []
L3440:     for (let i = 1; i < pathResult.path.length; i += 1) {
L3441:       const cell = pathResult.path[i]
L3442:       const isLast = i === pathResult.path.length - 1
L3443:       let wp = gridToWorld(cell.row, cell.col, this.maze)
L3444:       if (
L3445:         this._usesCollisionAwareNavigation() &&
L3446:         isLast &&
L3447:         resolvedWorldTarget &&
L3448:         fallbackTargetCell === targetCell
L3449:       ) {
L3450:         const safeEnd = this._resolveSafeTargetWorldPos(resolvedWorldTarget, targetCell)
L3451:         if (safeEnd) {
L3452:           wp = safeEnd
L3453:         }
L3454:       }
L3455:       if (wp) {
L3456:         rawWaypoints.push(wp)
L3457:       }
L3458:     }
L3459: 
L3460:     // Full-ground walkable navigation for collision-aware ground hunters (Revenant & Phantom):
L3461:     // 1) Compute lateral lane preference FIRST (never short-circuit to raw cell center before lane shaping)
L3462:     // 2) Shape off-center corridor lanes (with opposite-lane fallback when preferred lane is blocked)
L3463:     // 3) Shape 90-degree corners with clearance-safe inward diagonal arcs
L3464:     // 4) Route around single or staggered multi-prop obstacles via collision-aware sub-cell A*
L3465:     if (this._usesCollisionAwareNavigation() && rawWaypoints.length >= 1) {
L3466:       const clearanceRadius = this._getNavigationClearanceRadius()
L3467:       const startPos = { x: this.worldPos.x, z: this.worldPos.z }
L3468:       const pathCells = pathResult.path
L3469:       const startCellCenter = gridToWorld(pathCells[0].row, pathCells[0].col, this.maze)
L3470: 
L3471:       let currentLateralOffset = 0
L3472:       if (startCellCenter && pathCells.length >= 2) {
L3473:         const fdc = pathCells[1].col - pathCells[0].col
L3474:         const fdr = pathCells[1].row - pathCells[0].row
L3475:         const flen = Math.hypot(fdc, fdr) || 1
L3476:         const fPerpX = -fdr / flen
L3477:         const fPerpZ = fdc / flen
L3478:         currentLateralOffset = Math.max(
L3479:           -0.85,
L3480:           Math.min(
L3481:             0.85,
L3482:             (startPos.x - startCellCenter.x) * fPerpX + (startPos.z - startCellCenter.z) * fPerpZ
L3483:           )
L3484:         )
L3485:       }
L3486: 
L3487:       const rawFinalTarget = rawWaypoints[rawWaypoints.length - 1]
L3488:       let targetLaneBias = 0
L3489:       if (resolvedWorldTarget && pathCells.length >= 2) {
L3490:         const endCellCenter = gridToWorld(
L3491:           fallbackTargetCell.row,
L3492:           fallbackTargetCell.col,
L3493:           this.maze
L3494:         )
L3495:         const prevEndCell = pathCells[pathCells.length - 2]
L3496:         const ldc = fallbackTargetCell.col - prevEndCell.col
L3497:         const ldr = fallbackTargetCell.row - prevEndCell.row
L3498:         const llen = Math.hypot(ldc, ldr) || 1
L3499:         if (endCellCenter) {
L3500:           const lPerpX = -ldr / llen
L3501:           const lPerpZ = ldc / llen
L3502:           targetLaneBias = Math.max(
L3503:             -0.88,
L3504:             Math.min(
L3505:               0.88,
L3506:               (rawFinalTarget.x - endCellCenter.x) * lPerpX +
L3507:                 (rawFinalTarget.z - endCellCenter.z) * lPerpZ
L3508:             )
L3509:           )
L3510:         }
L3511:       } else {
L3512:         const lanePattern = [-0.62, 0.58, -0.48, 0.64, -0.54, 0.5]
L3513:         const laneIdx =
L3514:           ((this.currentPatrolIndex || 0) +
L3515:             fallbackTargetCell.row * 3 +
L3516:             fallbackTargetCell.col * 5) %
L3517:           lanePattern.length
L3518:         targetLaneBias = lanePattern[Math.abs(laneIdx)]
L3519:       }
L3520: 
L3521:       let desiredLaneBias =
L3522:         Math.abs(targetLaneBias) > 0.12
L3523:           ? targetLaneBias
L3524:           : Math.abs(currentLateralOffset) > 0.16
L3525:             ? currentLateralOffset
L3526:             : -0.52
L3527: 
L3528:       const preserveOffCenterLane = !resolvedWorldTarget
L3529:       let activeLaneBias = desiredLaneBias
L3530: 
L3531:       // Build shaped candidate points along the BFS path with opposite-lane fallback
L3532:       const shapedNodes = []
L3533:       for (let i = 0; i < rawWaypoints.length; i += 1) {
L3534:         const cellIdx = i + 1
L3535:         const cell = pathCells[cellIdx]
L3536:         const prevCell = pathCells[cellIdx - 1]
L3537:         const nextCell = cellIdx + 1 < pathCells.length ? pathCells[cellIdx + 1] : null
L3538:         const baseWp = rawWaypoints[i]
L3539:         const isLast = i === rawWaypoints.length - 1
L3540: 
L3541:         const dPrevCol = cell.col - prevCell.col
L3542:         const dPrevRow = cell.row - prevCell.row
L3543:         const segLen = Math.hypot(dPrevCol, dPrevRow) || 1
L3544:         const perpX = -dPrevRow / segLen
L3545:         const perpZ = dPrevCol / segLen
L3546:         let chosen = baseWp
L3547: 
L3548:         if (!isLast && nextCell) {
L3549:           const dNextCol = nextCell.col - cell.col
L3550:           const dNextRow = nextCell.row - cell.row
L3551:           const isTurn = dPrevCol !== dNextCol || dPrevRow !== dNextRow
L3552: 
L3553:           if (isTurn) {
L3554:             // Corner arc: shift smoothly inward toward turn bisector while respecting full 0.66m clearance
L3555:             const inX = dNextCol - dPrevCol
L3556:             const inZ = dNextRow - dPrevRow
L3557:             const inLen = Math.hypot(inX, inZ) || 1
L3558:             const cornerRadii = [0.76, 0.54, 0.34]
L3559:             let foundCornerArc = false
L3560:             for (let cr = 0; cr < cornerRadii.length; cr += 1) {
L3561:               const candX = baseWp.x + (inX / inLen) * cornerRadii[cr]
L3562:               const candZ = baseWp.z + (inZ / inLen) * cornerRadii[cr]
L3563:               if (this._isPointClearForRevenant(candX, candZ, clearanceRadius)) {
L3564:                 chosen = { x: candX, z: candZ }
L3565:                 foundCornerArc = true
L3566:                 break
L3567:               }
L3568:             }
L3569:             if (!foundCornerArc) {
L3570:               const laneCand = this._selectClearLaneWaypoint(
L3571:                 baseWp,
L3572:                 perpX,
L3573:                 perpZ,
L3574:                 activeLaneBias,
L3575:                 clearanceRadius,
L3576:                 dPrevCol,
L3577:                 dPrevRow
L3578:               )
L3579:               if (laneCand) {
L3580:                 chosen = { x: laneCand.x, z: laneCand.z }
L3581:               }
L3582:             }
L3583:           } else {
L3584:             // Straight corridor segment: apply lateral lane selection with opposite-lane fallback
L3585:             const segBias =
L3586:               i === 0 &&
L3587:               Math.abs(currentLateralOffset) > 0.16 &&
L3588:               Math.sign(currentLateralOffset) === Math.sign(activeLaneBias)
L3589:                 ? currentLateralOffset * 0.65 + activeLaneBias * 0.35
L3590:                 : activeLaneBias
L3591:             const laneCand = this._selectClearLaneWaypoint(
L3592:               baseWp,
L3593:               perpX,
L3594:               perpZ,
L3595:               segBias,
L3596:               clearanceRadius,
L3597:               dPrevCol,
L3598:               dPrevRow
L3599:             )
L3600:             if (laneCand) {
L3601:               chosen = { x: laneCand.x, z: laneCand.z }
L3602:               if (laneCand.laneSide !== 0) {
L3603:                 // Persist the open lane side across consecutive cells to prevent zig-zagging
L3604:                 activeLaneBias = Math.abs(desiredLaneBias) * laneCand.laneSide
L3605:               }
L3606:             }
L3607:           }
L3608:         } else if (isLast && !resolvedWorldTarget) {
L3609:           const laneCand = this._selectClearLaneWaypoint(
L3610:             baseWp,
L3611:             perpX,
L3612:             perpZ,
L3613:             activeLaneBias,
L3614:             clearanceRadius,
L3615:             dPrevCol,
L3616:             dPrevRow
L3617:           )
L3618:           if (laneCand) {
L3619:             chosen = { x: laneCand.x, z: laneCand.z }
L3620:           }
L3621:         }
L3622: 
L3623:         if (!this._isPointClearForRevenant(chosen.x, chosen.z, clearanceRadius)) {
L3624:           const detour = this._findClearDetourWaypoint(
L3625:             baseWp,
L3626:             dPrevCol,
L3627:             dPrevRow,
L3628:             activeLaneBias,
L3629:             clearanceRadius
L3630:           )
L3631:           if (detour) {
L3632:             chosen = detour
L3633:           } else {
L3634:             const safeFallback = this._resolveSafeTargetWorldPos(baseWp, cell)
L3635:             if (safeFallback) chosen = safeFallback
L3636:           }
L3637:         }
L3638: 
L3639:         shapedNodes.push({
L3640:           x: chosen.x,
L3641:           z: chosen.z,
L3642:           ...(preserveOffCenterLane ? { preserveLane: true } : {}),
L3643:         })
L3644:       }
L3645: 
L3646:       const finalTarget = shapedNodes[shapedNodes.length - 1]
L3647: 
L3648:       // Fast path (evaluated ONLY AFTER lane shaping so straight corridors preserve lateral lane offset):
L3649:       // Verify whether direct movement from startPos to lane-shaped finalTarget is clearance-safe
L3650:       // AND does not cut across a dead-center chord when transitioning between opposite lanes.
L3651:       const startToFinalMid = {
L3652:         x: (startPos.x + finalTarget.x) * 0.5,
L3653:         z: (startPos.z + finalTarget.z) * 0.5,
L3654:       }
L3655:       const crossesCenterOnPatrol =
L3656:         preserveOffCenterLane &&
L3657:         Math.abs(currentLateralOffset) > 0.22 &&
L3658:         Math.abs(activeLaneBias) > 0.22 &&
L3659:         Math.sign(currentLateralOffset) !== Math.sign(activeLaneBias)
L3660:       if (
L3661:         !crossesCenterOnPatrol &&
L3662:         this._isPointClearForRevenant(finalTarget.x, finalTarget.z, clearanceRadius) &&
L3663:         this._isPointClearForRevenant(startToFinalMid.x, startToFinalMid.z, clearanceRadius) &&
L3664:         checkCorridorLineOfSight(startPos, finalTarget, this.maze, clearanceRadius)
L3665:       ) {
L3666:         // When entering an off-center patrol lane from near-center, insert the first shaped lane
L3667:         // node so Revenant smoothly merges into the lateral lane rather than cutting a shallow diagonal
L3668:         if (
L3669:           preserveOffCenterLane &&
L3670:           shapedNodes.length >= 2 &&
L3671:           Math.abs(currentLateralOffset) < 0.22 &&
L3672:           checkCorridorLineOfSight(startPos, shapedNodes[0], this.maze, clearanceRadius) &&
L3673:           checkCorridorLineOfSight(shapedNodes[0], finalTarget, this.maze, clearanceRadius)
L3674:         ) {
L3675:           this.currentPathWaypoints = [shapedNodes[0], finalTarget]
L3676:         } else {
L3677:           this.currentPathWaypoints = [finalTarget]
L3678:         }
L3679:         this.currentPathIndex = 0
L3680:         this.targetGridCell = targetCell
L3681:         return true
L3682:       }
L3683: 
L3684:       // Drop first shaped node if it sits behind Revenant's progression toward node 1
L3685:       if (shapedNodes.length >= 2) {
L3686:         const n0 = shapedNodes[0]
L3687:         const n1 = shapedNodes[1]
L3688:         const to0X = n0.x - startPos.x
L3689:         const to0Z = n0.z - startPos.z
L3690:         const to1X = n1.x - startPos.x
L3691:         const to1Z = n1.z - startPos.z
L3692:         const segX = n1.x - n0.x
L3693:         const segZ = n1.z - n0.z
L3694:         const dotForward = to0X * segX + to0Z * segZ
L3695:         const d0 = Math.hypot(to0X, to0Z)
L3696:         const d1 = Math.hypot(to1X, to1Z)
L3697:         if (
L3698:           (dotForward < -0.15 || (d0 < 0.75 && d1 < Math.hypot(segX, segZ))) &&
L3699:           checkCorridorLineOfSight(startPos, n1, this.maze, clearanceRadius)
L3700:         ) {
L3701:           shapedNodes.shift()
L3702:         }
L3703:       }
L3704: 
L3705:       // Verify whether the shaped chain is completely clear of props & walls
L3706:       let shapedChainClear = true
L3707:       let prevCheckPt = startPos
L3708:       for (let i = 0; i < shapedNodes.length; i += 1) {
L3709:         const node = shapedNodes[i]
L3710:         if (
L3711:           !this._isPointClearForRevenant(node.x, node.z, clearanceRadius) ||
L3712:           !checkCorridorLineOfSight(prevCheckPt, node, this.maze, clearanceRadius)
L3713:         ) {
L3714:           shapedChainClear = false
L3715:           break
L3716:         }
L3717:         prevCheckPt = node
L3718:       }
L3719: 
L3720:       // If any segment along the route is obstructed by environmental props or narrow geometry,
L3721:       // invoke the global collision-aware sub-cell A* planner across the entire route so
L3722:       // staggered multi-prop clusters are solved globally.
L3723:       if (!shapedChainClear) {
L3724:         const globalSubPath = findCollisionAwarePath(this.maze, startPos, finalTarget, {
L3725:           clearanceRadius,
L3726:           physicalRadius: this.config?.radius || 0.64,
L3727:           corridorCells: pathCells,
L3728:           preferredLaneBias: activeLaneBias,
L3729:           preserveOffCenterLane,
L3730:           includeEnemyOnly: true,
L3731:         })
L3732:         if (globalSubPath.found && globalSubPath.waypoints.length > 0) {
L3733:           this.currentPathWaypoints = globalSubPath.waypoints
L3734:           this.currentPathIndex = 0
L3735:           this.targetGridCell = targetCell
L3736:           return true
L3737:         }
L3738:       }
L3739: 
L3740:       // Build dense candidate list with transition midpoints between shaped nodes
L3741:       const denseCandidates = []
L3742:       for (let i = 0; i < shapedNodes.length; i += 1) {
L3743:         if (i > 0) {
L3744:           const prev = shapedNodes[i - 1]
L3745:           const curr = shapedNodes[i]
L3746:           const mid = {
L3747:             x: (prev.x + curr.x) * 0.5,
L3748:             z: (prev.z + curr.z) * 0.5,
L3749:             ...(preserveOffCenterLane ? { preserveLane: true } : {}),
L3750:           }
L3751:           if (this._isPointClearForRevenant(mid.x, mid.z, clearanceRadius)) {
L3752:             denseCandidates.push(mid)
L3753:           }
L3754:         }
L3755:         denseCandidates.push(shapedNodes[i])
L3756:       }
L3757: 
L3758:       const smoothed = []
L3759:       let curPos = startPos
L3760:       let candIdx = -1
L3761:       const maxPasses = denseCandidates.length + 2
L3762: 
L3763:       for (let pass = 0; pass < maxPasses && candIdx < denseCandidates.length - 1; pass += 1) {
L3764:         let bestNextIdx = candIdx + 1
L3765:         // During off-center patrol, bound string-pulling to preserve lane waypoints along corridors
L3766:         const maxJump = preserveOffCenterLane
L3767:           ? Math.min(denseCandidates.length - 1, candIdx + 3)
L3768:           : denseCandidates.length - 1
L3769:         for (let j = maxJump; j > candIdx + 1; j -= 1) {
L3770:           if (checkCorridorLineOfSight(curPos, denseCandidates[j], this.maze, clearanceRadius)) {
L3771:             bestNextIdx = j
L3772:             break
L3773:           }
L3774:         }
L3775: 
L3776:         const chosen = denseCandidates[bestNextIdx]
L3777:         if (!checkCorridorLineOfSight(curPos, chosen, this.maze, clearanceRadius)) {
L3778:           const detourSeg = this._buildPropDetourSegment(
L3779:             curPos,
L3780:             chosen,
L3781:             clearanceRadius,
L3782:             pathCells
L3783:           )
L3784:           if (detourSeg && detourSeg.length > 0) {
L3785:             for (let d = 0; d < detourSeg.length; d += 1) {
L3786:               smoothed.push(detourSeg[d])
L3787:             }
L3788:             curPos = detourSeg[detourSeg.length - 1]
L3789:             candIdx = bestNextIdx
L3790:             continue
L3791:           }
L3792:           // Do not append an invalid/obstructed waypoint if a previous valid node exists
L3793:           if (!this._isPointClearForRevenant(chosen.x, chosen.z, clearanceRadius)) {
L3794:             candIdx = bestNextIdx
L3795:             continue
L3796:           }
L3797:         }
L3798: 
L3799:         smoothed.push(chosen)
L3800:         curPos = chosen
L3801:         candIdx = bestNextIdx
L3802:       }
L3803: 
L3804:       this.currentPathWaypoints = smoothed.length > 0 ? smoothed : shapedNodes
L3805:     } else {
L3806:       this.currentPathWaypoints = rawWaypoints
L3807:     }
L3808: 
L3809:     this.currentPathIndex = 0
L3810:     this.targetGridCell = targetCell
L3811:     return true
L3812:   }
L3813: 
```

## _moveAlongPath, Peer Avoidance, Obstacle Steering & Stuck Detection
- **Original Source**: `src/game/three/EnemyAgent.js`
- **Reference Copy**: `reference/web-enemies/shared/EnemyAgent.js`
- **Line Span**: `L4051-L4387`
- **Notes**: Waypoint progression, lookahead skipping, multi-angle probe steering, and 3-stage stuck fallback.

```javascript
L4051:   /**
L4052:    * Advances position towards current target waypoint, rotating smoothly and avoiding walls.
L4053:    */
L4054:   _moveAlongPath(speed, delta, options = {}) {
L4055:     this.isMovingThisFrame = false
L4056:     if (!this.maze || this.currentPathWaypoints.length === 0) {
L4057:       this._needsImmediateRepath = true
L4058:       return { arrived: true, moved: false }
L4059:     }
L4060: 
L4061:     if (this.currentPathIndex >= this.currentPathWaypoints.length) {
L4062:       this._needsImmediateRepath = true
L4063:       return { arrived: true, moved: false }
L4064:     }
L4065: 
L4066:     let targetWp = this.currentPathWaypoints[this.currentPathIndex]
L4067:     while (
L4068:       this.currentPathIndex < this.currentPathWaypoints.length &&
L4069:       (!targetWp ||
L4070:         typeof targetWp.x !== 'number' ||
L4071:         typeof targetWp.z !== 'number' ||
L4072:         Number.isNaN(targetWp.x) ||
L4073:         Number.isNaN(targetWp.z))
L4074:     ) {
L4075:       this.currentPathIndex += 1
L4076:       targetWp = this.currentPathWaypoints[this.currentPathIndex]
L4077:     }
L4078:     if (this.currentPathIndex >= this.currentPathWaypoints.length || !targetWp) {
L4079:       this._needsImmediateRepath = true
L4080:       return { arrived: true, moved: false }
L4081:     }
L4082: 
L4083:     let dx = targetWp.x - this.worldPos.x
L4084:     let dz = targetWp.z - this.worldPos.z
L4085:     let dist = Math.hypot(dx, dz)
L4086: 
L4087:     const isIntermediateWp = this.currentPathIndex < this.currentPathWaypoints.length - 1
L4088:     const wpThreshold = isIntermediateWp
L4089:       ? (this.type === ENEMY_TYPES.REVENANT ? 0.55 : 0.45)
L4090:       : 0.28
L4091: 
L4092:     if (dist < wpThreshold) {
L4093:       this.currentPathIndex += 1
L4094:       while (
L4095:         this.currentPathIndex < this.currentPathWaypoints.length &&
L4096:         (!this.currentPathWaypoints[this.currentPathIndex] ||
L4097:           typeof this.currentPathWaypoints[this.currentPathIndex].x !== 'number' ||
L4098:           typeof this.currentPathWaypoints[this.currentPathIndex].z !== 'number' ||
L4099:           Number.isNaN(this.currentPathWaypoints[this.currentPathIndex].x) ||
L4100:           Number.isNaN(this.currentPathWaypoints[this.currentPathIndex].z))
L4101:       ) {
L4102:         this.currentPathIndex += 1
L4103:       }
L4104:       if (this.currentPathIndex >= this.currentPathWaypoints.length) {
L4105:         this._needsImmediateRepath = true
L4106:         return { arrived: true, moved: false }
L4107:       }
L4108:       targetWp = this.currentPathWaypoints[this.currentPathIndex]
L4109:       dx = targetWp.x - this.worldPos.x
L4110:       dz = targetWp.z - this.worldPos.z
L4111:       dist = Math.hypot(dx, dz)
L4112:     }
L4113: 
L4114:     // Dynamic corridor-clear lookahead: skip intermediate nodes when full clearance body has clean LOS,
L4115:     // without erasing intentional off-center patrol lane waypoints.
L4116:     if (this.currentPathIndex < this.currentPathWaypoints.length - 1 && !targetWp.preserveLane) {
L4117:       const lookaheadCap = Math.min(this.currentPathWaypoints.length - 1, this.currentPathIndex + 4)
L4118:       const useThickLOS = this._usesCollisionAwareNavigation()
L4119:       const clearanceRadius = useThickLOS ? this._getNavigationClearanceRadius() : 0
L4120:       for (let idx = lookaheadCap; idx > this.currentPathIndex; idx -= 1) {
L4121:         const candidateWp = this.currentPathWaypoints[idx]
L4122:         if (
L4123:           !candidateWp ||
L4124:           typeof candidateWp.x !== 'number' ||
L4125:           typeof candidateWp.z !== 'number' ||
L4126:           Number.isNaN(candidateWp.x) ||
L4127:           Number.isNaN(candidateWp.z)
L4128:         ) {
L4129:           continue
L4130:         }
L4131:         const clear = useThickLOS
L4132:           ? checkCorridorLineOfSight(this.worldPos, candidateWp, this.maze, clearanceRadius)
L4133:           : dist < 0.85 && checkLineOfSight(this.worldPos, candidateWp, this.maze)
L4134:         if (clear) {
L4135:           this.currentPathIndex = idx
L4136:           targetWp = candidateWp
L4137:           dx = targetWp.x - this.worldPos.x
L4138:           dz = targetWp.z - this.worldPos.z
L4139:           dist = Math.hypot(dx, dz)
L4140:           break
L4141:         }
L4142:       }
L4143:     }
L4144: 
L4145:     const desiredStepDist = speed * delta
L4146:     const stepDist = Math.min(dist, desiredStepDist)
L4147:     const baseDirX = dx / Math.max(1e-5, dist)
L4148:     const baseDirZ = dz / Math.max(1e-5, dist)
L4149:     let dirX = baseDirX
L4150:     let dirZ = baseDirZ
L4151: 
L4152:     // Soft predictive peer avoidance + tangent flanking when other active enemy agents share a passage
L4153:     const enemyPeers = Array.isArray(options?.enemyPeers) ? options.enemyPeers : null
L4154:     if (enemyPeers && enemyPeers.length > 1 && dist > 0.25 && speed > 0.05) {
L4155:       const selfRadius = Number.isFinite(this.config?.radius) ? this.config.radius : 0.55
L4156:       const selfY = Number.isFinite(this.worldPos?.y) ? this.worldPos.y : 0
L4157:       const goalScale = Math.min(1, Math.max(0.25, (dist - 0.25) / 0.85))
L4158:       let repX = 0
L4159:       let repZ = 0
L4160:       for (let i = 0; i < enemyPeers.length; i += 1) {
L4161:         const peer = enemyPeers[i]
L4162:         if (!peer || peer === this || peer.isDisposed || !peer.worldPos) continue
L4163:         const peerY = Number.isFinite(peer.worldPos.y) ? peer.worldPos.y : 0
L4164:         if (Math.abs(peerY - selfY) > 1.5) continue
L4165:         const peerRadius = Number.isFinite(peer.config?.radius) ? peer.config.radius : 0.55
L4166:         const desiredBuffer = selfRadius + peerRadius + 0.28
L4167:         const awayX = this.worldPos.x - peer.worldPos.x
L4168:         const awayZ = this.worldPos.z - peer.worldPos.z
L4169:         const pDist = Math.hypot(awayX, awayZ)
L4170:         if (pDist >= desiredBuffer) continue
L4171: 
L4172:         const urgency = (desiredBuffer - pDist) / Math.max(0.1, desiredBuffer)
L4173:         let nx
L4174:         let nz
L4175:         if (pDist > 1e-4) {
L4176:           nx = awayX / pDist
L4177:           nz = awayZ / pDist
L4178:         } else {
L4179:           const tieAngle = String(this.id) < String(peer.id) ? 0 : Math.PI
L4180:           nx = Math.cos(tieAngle)
L4181:           nz = Math.sin(tieAngle)
L4182:         }
L4183:         // Check if peer sits roughly ahead of intended travel direction
L4184:         const aheadDot = -(nx * baseDirX + nz * baseDirZ)
L4185:         repX += nx * (0.45 + urgency * 0.95) * goalScale
L4186:         repZ += nz * (0.45 + urgency * 0.95) * goalScale
L4187:         if (aheadDot > -0.25) {
L4188:           // Canonical 90-deg CCW tangent pushes any approaching pair to opposite world lanes cleanly
L4189:           const perpX = -nz
L4190:           const perpZ = nx
L4191:           const flankStrength = (0.35 + urgency * 0.85) * goalScale
L4192:           repX += perpX * flankStrength
L4193:           repZ += perpZ * flankStrength
L4194:         }
L4195:       }
L4196:       const repMag = Math.hypot(repX, repZ)
L4197:       if (repMag > 1e-4) {
L4198:         const clampedScale = Math.min(1.15, repMag) / repMag
L4199:         const combX = baseDirX + repX * clampedScale
L4200:         const combZ = baseDirZ + repZ * clampedScale
L4201:         const combMag = Math.hypot(combX, combZ)
L4202:         if (combMag > 1e-4) {
L4203:           dirX = combX / combMag
L4204:           dirZ = combZ / combMag
L4205:         }
L4206:       }
L4207:     }
L4208: 
L4209:     // Move forward with authoritative grid collision check
L4210:     const rawNextX = this.worldPos.x + dirX * stepDist
L4211:     const rawNextZ = this.worldPos.z + dirZ * stepDist
L4212:     const collisionOpts = {
L4213:       radius: this.config.radius,
L4214:       propColliders: this.maze?.propColliders || null,
L4215:       includeEnemyOnly: true,
L4216:     }
L4217: 
L4218:     let col = resolveGridCollision(rawNextX, rawNextZ, this.maze, collisionOpts)
L4219:     let actualMoveDist = Math.hypot(col.x - this.worldPos.x, col.z - this.worldPos.z)
L4220:     let usedAvoidanceSteer = false
L4221:     const moveTimeScale = this.isTimeSlowed ? Math.max(0.25, this.speedMultiplier) : 1.0
L4222:     const visualDelta = delta * moveTimeScale
L4223: 
L4224:     if (this._avoidanceSideTimer > 0) {
L4225:       this._avoidanceSideTimer = Math.max(0, this._avoidanceSideTimer - visualDelta)
L4226:       if (this._avoidanceSideTimer === 0) {
L4227:         this._avoidanceSide = 0
L4228:       }
L4229:     }
L4230: 
L4231:     // Frame-rate-independent multi-angle obstacle & corner avoidance steering:
L4232:     // Triggers whenever physical collision impedes forward velocity (< 55% of intended step)
L4233:     // regardless of refresh rate (30/60/120/144/240 FPS) or Time Fragment slow motion.
L4234:     const isImpededByObstacle =
L4235:       delta > 0 &&
L4236:       speed > 0.05 &&
L4237:       stepDist > 1e-6 &&
L4238:       (col.collided || col.hitProp || actualMoveDist < stepDist * 0.55) &&
L4239:       actualMoveDist < stepDist * 0.78
L4240: 
L4241:     if (isImpededByObstacle) {
L4242:       const preferSign = this._avoidanceSide !== 0 ? this._avoidanceSide : 1
L4243:       const baseMagnitudes = [
L4244:         Math.PI / 8,
L4245:         Math.PI / 4,
L4246:         (3 * Math.PI) / 8,
L4247:         Math.PI / 2,
L4248:         (5 * Math.PI) / 8,
L4249:       ]
L4250:       const steerAngles = []
L4251:       for (let i = 0; i < baseMagnitudes.length; i += 1) {
L4252:         steerAngles.push(baseMagnitudes[i] * preferSign)
L4253:         steerAngles.push(-baseMagnitudes[i] * preferSign)
L4254:       }
L4255: 
L4256:       const normActual = actualMoveDist / Math.max(1e-6, stepDist)
L4257:       let bestScore = normActual * (col.collided ? 0.45 : 0.85)
L4258:       let bestCol = col
L4259:       let bestDist = actualMoveDist
L4260:       let bestAngle = 0
L4261:       // Time-independent spatial lookahead probe (0.55m minimum) so high-FPS and slow-mo
L4262:       // evaluate identical obstacle geometry around corners and props
L4263:       const probeLookahead = Math.max(speed * 0.28, 0.55)
L4264: 
L4265:       for (let i = 0; i < steerAngles.length; i += 1) {
L4266:         const ang = steerAngles[i]
L4267:         const cosA = Math.cos(ang)
L4268:         const sinA = Math.sin(ang)
L4269:         const sx = dirX * cosA - dirZ * sinA
L4270:         const sz = dirX * sinA + dirZ * cosA
L4271:         const tryDist = stepDist * (Math.abs(ang) >= Math.PI * 0.5 ? 0.86 : 0.96)
L4272:         const candCol = resolveGridCollision(
L4273:           this.worldPos.x + sx * tryDist,
L4274:           this.worldPos.z + sz * tryDist,
L4275:           this.maze,
L4276:           collisionOpts
L4277:         )
L4278:         const candDist = Math.hypot(candCol.x - this.worldPos.x, candCol.z - this.worldPos.z)
L4279:         if (candDist <= 1e-6) continue
L4280: 
L4281:         const probeCol = resolveGridCollision(
L4282:           this.worldPos.x + sx * probeLookahead,
L4283:           this.worldPos.z + sz * probeLookahead,
L4284:           this.maze,
L4285:           collisionOpts
L4286:         )
L4287:         const probeDist = Math.hypot(probeCol.x - this.worldPos.x, probeCol.z - this.worldPos.z)
L4288:         const probeClearRatio = Math.min(1, probeDist / Math.max(1e-4, probeLookahead))
L4289: 
L4290:         const normCand = candDist / Math.max(1e-6, stepDist)
L4291:         const normProgress =
L4292:           ((candCol.x - this.worldPos.x) * dirX + (candCol.z - this.worldPos.z) * dirZ) /
L4293:           Math.max(1e-6, stepDist)
L4294:         const clearanceBonus = (candCol.collided ? 0 : 0.24) + probeClearRatio * 0.42
L4295:         const sideContinuityBonus =
L4296:           this._avoidanceSide !== 0 && Math.sign(ang) === this._avoidanceSide ? 0.55 : 0
L4297:         const score =
L4298:           normCand * 0.52 + normProgress * 0.52 + clearanceBonus + sideContinuityBonus
L4299:         if (score > bestScore && candDist > actualMoveDist * 1.02) {
L4300:           bestScore = score
L4301:           bestCol = candCol
L4302:           bestDist = candDist
L4303:           bestAngle = ang
L4304:         }
L4305:       }
L4306: 
L4307:       if (bestAngle !== 0) {
L4308:         usedAvoidanceSteer = true
L4309:         this._avoidanceSide = Math.sign(bestAngle)
L4310:         this._avoidanceSideTimer = 0.75
L4311:       }
L4312:       col = bestCol
L4313:       actualMoveDist = bestDist
L4314: 
L4315:       // Do not erase an active avoidance manoeuvre that is making measurable progress.
L4316:       // Only request an immediate repath after sustained blockage (>= 0.26s of < 32% progress).
L4317:       if (actualMoveDist < stepDist * 0.32) {
L4318:         this._avoidanceBlockedTimer = (this._avoidanceBlockedTimer || 0) + visualDelta
L4319:         if (this._usesCollisionAwareNavigation() && this._avoidanceBlockedTimer >= 0.26) {
L4320:           this._needsImmediateRepath = true
L4321:           this._avoidanceBlockedTimer = 0
L4322:         }
L4323:       } else {
L4324:         this._avoidanceBlockedTimer = Math.max(0, (this._avoidanceBlockedTimer || 0) - visualDelta * 1.5)
L4325:       }
L4326:     } else if (!col.collided && actualMoveDist >= stepDist * 0.8) {
L4327:       this._avoidanceBlockedTimer = 0
L4328:       this._avoidanceSideTimer = Math.max(0, this._avoidanceSideTimer - visualDelta * 2.5)
L4329:       if (this._avoidanceSideTimer === 0) {
L4330:         this._avoidanceSide = 0
L4331:       }
L4332:     }
L4333: 
L4334:     const moveDx = col.x - this.worldPos.x
L4335:     const moveDz = col.z - this.worldPos.z
L4336: 
L4337:     if (options?.faceTargetPos) {
L4338:       this._rotateTowardWorldPos(
L4339:         options.faceTargetPos.x,
L4340:         options.faceTargetPos.z,
L4341:         options.combatTurnRate || this.config.turnSpeed,
L4342:         visualDelta
L4343:       )
L4344:     } else {
L4345:       const faceX =
L4346:         usedAvoidanceSteer && actualMoveDist > stepDist * 0.15 ? moveDx / actualMoveDist : dirX
L4347:       const faceZ =
L4348:         usedAvoidanceSteer && actualMoveDist > stepDist * 0.15 ? moveDz / actualMoveDist : dirZ
L4349:       const targetYaw = Math.atan2(-faceX, -faceZ)
L4350:       let diff = targetYaw - this.yaw
L4351:       while (diff > Math.PI) diff -= Math.PI * 2
L4352:       while (diff < -Math.PI) diff += Math.PI * 2
L4353:       const turnAlpha = 1 - Math.exp(-this.config.turnSpeed * visualDelta)
L4354:       this.yaw += diff * turnAlpha
L4355:     }
L4356: 
L4357:     this.worldPos.x = col.x
L4358:     this.worldPos.z = col.z
L4359: 
L4360:     if (this.mesh) {
L4361:       this.mesh.position.x = this.worldPos.x
L4362:       this.mesh.position.z = this.worldPos.z
L4363:       this.mesh.rotation.y = this.yaw
L4364:     }
L4365: 
L4366:     // Articulate limbs during locomotion (damped across state transitions when delta > 0)
L4367:     const minActiveMove = Math.min(1e-4, stepDist * 0.1)
L4368:     if (actualMoveDist > minActiveMove && stepDist > 1e-6) {
L4369:       this.isMovingThisFrame = true
L4370:       this.stridePhase = (this.stridePhase + (actualMoveDist / 1.5) * (Math.PI * 2)) % (Math.PI * 2)
L4371:       const strideAmplitude =
L4372:         this.type === ENEMY_TYPES.REVENANT
L4373:           ? this.state === ENEMY_STATES.CHASE
L4374:             ? 0.7
L4375:             : 0.45
L4376:           : speed > 4
L4377:             ? 0.7
L4378:             : 0.45
L4379:       this._animateLimbs(this.stridePhase, strideAmplitude, visualDelta)
L4380:     } else {
L4381:       this.isMovingThisFrame = false
L4382:       this._dampLimbs(visualDelta)
L4383:     }
L4384: 
L4385:     return { arrived: false, moved: actualMoveDist > minActiveMove && stepDist > 1e-6 }
L4386:   }
L4387: 
```

## Multi-Agent Separation & Wall-Pinned Reaction Transfer
- **Original Source**: `src/game/three/EnemyManager.js`
- **Reference Copy**: `reference/web-enemies/shared/EnemyManager.js`
- **Line Span**: `L674-L850`
- **Notes**: 3-iteration inverse-mass separation pass with collision clamp and live pose sync.

```javascript
L674:   /**
L675:    * Resolves pairwise physical overlap between active enemies using canonical archetype radii
L676:    * while strictly respecting maze wall and prop colliders (including wall-pinned reaction transfer).
L677:    */
L678:   _resolveEnemySeparation(delta = 0) {
L679:     const peers = this._peerList
L680:     const count = peers.length
L681:     if (count < 2 || !this.maze) return
L682: 
L683:     const propColliders = this.maze.propColliders || null
L684:     const maxPairStepPerFrame = Math.max(0.18, 6.0 * Math.max(0, delta))
L685:     const margin = 0.015
L686:     const passes = 3
L687: 
L688:     const getAgentRadius = (agent) => {
L689:       if (Number.isFinite(agent.config?.radius) && agent.config.radius > 0) {
L690:         return agent.config.radius
L691:       }
L692:       return ENEMY_ARCHETYPES[agent.type]?.radius ?? 0.55
L693:     }
L694: 
L695:     const getInverseMass = (agent) => {
L696:       if (agent.state === ENEMY_STATES.INCAPACITATED || agent.isIncapacitated?.()) {
L697:         return 0.15
L698:       }
L699:       if (agent.isStunned || agent.stunTimer > 0 || agent.state === ENEMY_STATES.ATTACK) {
L700:         return 0.25
L701:       }
L702:       if (agent.state === ENEMY_STATES.IDLE || agent.state === ENEMY_STATES.SEARCH) {
L703:         return 0.65
L704:       }
L705:       return 1.0
L706:     }
L707: 
L708:     const pickClearZeroDistAxis = (a, b, rA, rB, pairIdxSeed) => {
L709:       const dirs = [
L710:         [1, 0],
L711:         [0, 1],
L712:         [-1, 0],
L713:         [0, -1],
L714:         [Math.SQRT1_2, Math.SQRT1_2],
L715:         [-Math.SQRT1_2, Math.SQRT1_2],
L716:         [-Math.SQRT1_2, -Math.SQRT1_2],
L717:         [Math.SQRT1_2, -Math.SQRT1_2],
L718:       ]
L719:       let bestDir = dirs[pairIdxSeed % dirs.length]
L720:       let bestSpan = -1
L721:       const probe = 0.55
L722:       for (let d = 0; d < dirs.length; d += 1) {
L723:         const [ux, uz] = dirs[(pairIdxSeed + d) % dirs.length]
L724:         const colA = resolveGridCollision(
L725:           a.worldPos.x - ux * probe,
L726:           a.worldPos.z - uz * probe,
L727:           this.maze,
L728:           { radius: rA, propColliders, includeEnemyOnly: true }
L729:         )
L730:         const colB = resolveGridCollision(
L731:           b.worldPos.x + ux * probe,
L732:           b.worldPos.z + uz * probe,
L733:           this.maze,
L734:           { radius: rB, propColliders, includeEnemyOnly: true }
L735:         )
L736:         const span =
L737:           Math.hypot(colA.x - a.worldPos.x, colA.z - a.worldPos.z) +
L738:           Math.hypot(colB.x - b.worldPos.x, colB.z - b.worldPos.z)
L739:         if (span > bestSpan + 1e-4) {
L740:           bestSpan = span
L741:           bestDir = [ux, uz]
L742:         }
L743:       }
L744:       return bestDir
L745:     }
L746: 
L747:     const moveClamped = (agent, dx, dz, colOpts) => {
L748:       if (Math.hypot(dx, dz) <= 1e-6) return { mx: 0, mz: 0 }
L749:       const prevX = agent.worldPos.x
L750:       const prevZ = agent.worldPos.z
L751:       const col = resolveGridCollision(prevX + dx, prevZ + dz, this.maze, colOpts)
L752:       agent.worldPos.x = col.x
L753:       agent.worldPos.z = col.z
L754:       return { mx: col.x - prevX, mz: col.z - prevZ }
L755:     }
L756: 
L757:     for (let pass = 0; pass < passes; pass += 1) {
L758:       let anySeparated = false
L759:       for (let i = 0; i < count - 1; i += 1) {
L760:         const a = peers[i]
L761:         if (!a || a.isDisposed || !a.worldPos) continue
L762:         const rA = getAgentRadius(a)
L763:         const wA = getInverseMass(a)
L764:         const yA = Number.isFinite(a.worldPos.y) ? a.worldPos.y : 0
L765: 
L766:         for (let j = i + 1; j < count; j += 1) {
L767:           const b = peers[j]
L768:           if (!b || b.isDisposed || !b.worldPos) continue
L769:           const yB = Number.isFinite(b.worldPos.y) ? b.worldPos.y : 0
L770:           if (Math.abs(yA - yB) > 1.5) continue
L771: 
L772:           const rB = getAgentRadius(b)
L773:           const minDist = rA + rB + margin
L774:           const dx = b.worldPos.x - a.worldPos.x
L775:           const dz = b.worldPos.z - a.worldPos.z
L776:           const distSq = dx * dx + dz * dz
L777:           if (distSq >= minDist * minDist) continue
L778: 
L779:           const dist = Math.sqrt(distSq)
L780:           const overlap = minDist - dist
L781:           const step = Math.min(overlap, maxPairStepPerFrame)
L782:           if (step <= 1e-5) continue
L783: 
L784:           let nx
L785:           let nz
L786:           if (dist > 1e-4) {
L787:             nx = dx / dist
L788:             nz = dz / dist
L789:           } else {
L790:             const pairSeed = i * 5 + j * 11 + (String(a.id) < String(b.id) ? 0 : 3)
L791:             const [ux, uz] = pickClearZeroDistAxis(a, b, rA, rB, pairSeed)
L792:             nx = ux
L793:             nz = uz
L794:           }
L795: 
L796:           const wB = getInverseMass(b)
L797:           const totalW = Math.max(1e-4, wA + wB)
L798:           const pushA = step * (wA / totalW)
L799:           const pushB = step * (wB / totalW)
L800: 
L801:           const colOptsA = { radius: rA, propColliders, includeEnemyOnly: true }
L802:           const colOptsB = { radius: rB, propColliders, includeEnemyOnly: true }
L803: 
L804:           const reqAx = -nx * pushA
L805:           const reqAz = -nz * pushA
L806:           const reqBx = nx * pushB
L807:           const reqBz = nz * pushB
L808: 
L809:           const movedA = moveClamped(a, reqAx, reqAz, colOptsA)
L810:           const movedB = moveClamped(b, reqBx, reqBz, colOptsB)
L811: 
L812:           // Transfer unapplied separation if one agent is pinned against a wall or prop
L813:           const remAx = reqAx - movedA.mx
L814:           const remAz = reqAz - movedA.mz
L815:           if (Math.hypot(remAx, remAz) > 1e-4) {
L816:             moveClamped(b, -remAx, -remAz, colOptsB)
L817:           }
L818:           const remBx = reqBx - movedB.mx
L819:           const remBz = reqBz - movedB.mz
L820:           if (Math.hypot(remBx, remBz) > 1e-4) {
L821:             moveClamped(a, -remBx, -remBz, colOptsA)
L822:           }
L823: 
L824:           anySeparated = true
L825:         }
L826:       }
L827:       if (!anySeparated) break
L828:     }
L829: 
L830:     for (let i = 0; i < count; i += 1) {
L831:       const agent = peers[i]
L832:       if (agent?.mesh && agent.worldPos) {
L833:         agent.mesh.position.x = agent.worldPos.x
L834:         agent.mesh.position.z = agent.worldPos.z
L835:       }
L836:     }
L837:   }
L838: 
L839:   dispose() {
L840:     if (this.isDisposed) return false
L841:     this.isDisposed = true
L842: 
L843:     this.clear()
L844:     this.scene = null
L845:     this.maze = null
L846: 
L847:     return true
L848:   }
L849: }
L850: 
```

## Grid BFS & Collision-Aware Sub-Cell A* Pathfinder
- **Original Source**: `src/game/generation/pathfinder.js`
- **Reference Copy**: `reference/web-enemies/shared/pathfinder.js`
- **Line Span**: `L165-L255`
- **Notes**: Cell-level BFS findShortestPath.

```javascript
L165:  * Handles malformed grids or coordinates safely without throwing.
L166:  */
L167: export function findShortestPath(grid, start, exit) {
L168:   const gridCheck = isValidGrid(grid)
L169:   if (!gridCheck.valid) {
L170:     return {
L171:       found: false,
L172:       path: [],
L173:       distance: -1,
L174:       visitedCount: 0,
L175:       error: gridCheck.reason,
L176:     }
L177:   }
L178: 
L179:   const { rows, cols } = gridCheck
L180: 
L181:   if (!isValidCoord(start, rows, cols) || !isValidCoord(exit, rows, cols)) {
L182:     return {
L183:       found: false,
L184:       path: [],
L185:       distance: -1,
L186:       visitedCount: 0,
L187:       error: 'Start or exit coordinate is out of bounds.',
L188:     }
L189:   }
L190: 
L191:   if (grid[start.row][start.col] !== CELL_TYPES.PATH) {
L192:     return {
L193:       found: false,
L194:       path: [],
L195:       distance: -1,
L196:       visitedCount: 0,
L197:       error: 'Start coordinate is blocked by a wall.',
L198:     }
L199:   }
L200: 
L201:   if (grid[exit.row][exit.col] !== CELL_TYPES.PATH) {
L202:     return {
L203:       found: false,
L204:       path: [],
L205:       distance: -1,
L206:       visitedCount: 0,
L207:       error: 'Exit coordinate is blocked by a wall.',
L208:     }
L209:   }
L210: 
L211:   const startIdx = start.row * cols + start.col
L212:   const exitIdx = exit.row * cols + exit.col
L213: 
L214:   if (startIdx === exitIdx) {
L215:     return {
L216:       found: true,
L217:       path: [{ row: start.row, col: start.col }],
L218:       distance: 0,
L219:       visitedCount: 1,
L220:       error: null,
L221:     }
L222:   }
L223: 
L224:   const stamp = nextBfsStamp(rows * cols)
L225:   bfsVisitedStamp[startIdx] = stamp
L226:   bfsParentIdx[startIdx] = -1
L227:   bfsQueueIdx[0] = startIdx
L228: 
L229:   let head = 0
L230:   let tail = 1
L231:   let visitedCount = 1
L232: 
L233:   while (head < tail) {
L234:     const currentIdx = bfsQueueIdx[head]
L235:     head += 1
L236: 
L237:     if (currentIdx === exitIdx) {
L238:       let pathLen = 0
L239:       let trace = exitIdx
L240:       while (trace !== -1) {
L241:         pathLen += 1
L242:         trace = bfsParentIdx[trace]
L243:       }
L244: 
L245:       const path = new Array(pathLen)
L246:       trace = exitIdx
L247:       for (let p = pathLen - 1; p >= 0; p -= 1) {
L248:         const r = (trace / cols) | 0
L249:         const c = trace - r * cols
L250:         path[p] = { row: r, col: c }
L251:         trace = bfsParentIdx[trace]
L252:       }
L253: 
L254:       return {
L255:         found: true,
```

## Sub-Cell A* Prop-Aware Pathfinder (findCollisionAwarePath)
- **Original Source**: `src/game/generation/pathfinder.js`
- **Reference Copy**: `reference/web-enemies/shared/pathfinder.js`
- **Line Span**: `L650-L900`
- **Notes**: 9x9 sub-cell A* navigation used by Phantom and Revenant around environmental props.

```javascript
L650:  * Every visited node, diagonal transition, and smoothed segment is validated
L651:  * against the exact authoritative clearanceRadius used by physical movement.
L652:  */
L653: export function findCollisionAwarePath(maze, startWorldPos, targetWorldPos, options = {}) {
L654:   const grid = maze?.grid
L655:   const gridCheck = isValidGrid(grid)
L656:   if (
L657:     !gridCheck.valid ||
L658:     !startWorldPos ||
L659:     !targetWorldPos ||
L660:     !Number.isFinite(startWorldPos.x) ||
L661:     !Number.isFinite(startWorldPos.z) ||
L662:     !Number.isFinite(targetWorldPos.x) ||
L663:     !Number.isFinite(targetWorldPos.z)
L664:   ) {
L665:     return {
L666:       found: false,
L667:       waypoints: [],
L668:       expandedCount: 0,
L669:       usedFullSearch: false,
L670:     }
L671:   }
L672: 
L673:   const { rows, cols } = gridCheck
L674:   const clearanceRadius = Number.isFinite(options?.clearanceRadius)
L675:     ? Math.max(0.05, options.clearanceRadius)
L676:     : getNavigationClearanceRadius(0.64)
L677:   const physicalRadius = Number.isFinite(options?.physicalRadius)
L678:     ? Math.max(0.05, Math.min(clearanceRadius, options.physicalRadius))
L679:     : Math.max(0.05, clearanceRadius - NAV_CLEARANCE_MARGIN)
L680:   const comfortRadius = clearanceRadius + 0.14
L681:   const preferredLaneBias = Number.isFinite(options?.preferredLaneBias)
L682:     ? options.preferredLaneBias
L683:     : 0
L684:   const hasLanePreference = Math.abs(preferredLaneBias) > 0.12
L685:   const preserveOffCenterLane = Boolean(options?.preserveOffCenterLane)
L686:   const maxExpansionsScoped = Number.isInteger(options?.maxExpansionsScoped)
L687:     ? Math.max(500, options.maxExpansionsScoped)
L688:     : 15000
L689:   const maxExpansionsFull = Number.isInteger(options?.maxExpansionsFull)
L690:     ? Math.max(1000, options.maxExpansionsFull)
L691:     : 35000
L692:   const includeEnemyOnly = options?.includeEnemyOnly !== false
L693:   const clearanceOpts = { includeEnemyOnly }
L694: 
L695:   const totalWidth = cols * CELL_SIZE
L696:   const totalDepth = rows * CELL_SIZE
L697:   const originX = -totalWidth / 2
L698:   const originZ = -totalDepth / 2
L699:   const subStep = CELL_SIZE / SUBCELL_DIVISIONS
L700:   const subRows = rows * SUBCELL_DIVISIONS
L701:   const subCols = cols * SUBCELL_DIVISIONS
L702:   const totalSubNodes = subRows * subCols
L703: 
L704:   const nodeWorldX = (sc) => originX + (sc + 0.5) * subStep
L705:   const nodeWorldZ = (sr) => originZ + (sr + 0.5) * subStep
L706:   const clampSr = (sr) => Math.max(0, Math.min(subRows - 1, sr))
L707:   const clampSc = (sc) => Math.max(0, Math.min(subCols - 1, sc))
L708: 
L709:   const startSrRaw = clampSr(Math.floor((startWorldPos.z - originZ) / subStep))
L710:   const startScRaw = clampSc(Math.floor((startWorldPos.x - originX) / subStep))
L711:   const goalSrRaw = clampSr(Math.floor((targetWorldPos.z - originZ) / subStep))
L712:   const goalScRaw = clampSc(Math.floor((targetWorldPos.x - originX) / subStep))
L713: 
L714:   const runSubAStar = (corridorCells, maxExpansions) => {
L715:     const stamp = nextSubStamp(totalSubNodes)
L716:     let useCorridorMask = false
L717:     let maskStamp = 0
L718: 
L719:     if (Array.isArray(corridorCells) && corridorCells.length > 0) {
L720:       useCorridorMask = true
L721:       maskStamp = nextCorridorStamp(rows * cols)
L722:       for (let i = 0; i < corridorCells.length; i += 1) {
L723:         const cell = corridorCells[i]
L724:         if (!cell) continue
L725:         const rMin = Math.max(0, cell.row - 1)
L726:         const rMax = Math.min(rows - 1, cell.row + 1)
L727:         const cMin = Math.max(0, cell.col - 1)
L728:         const cMax = Math.min(cols - 1, cell.col + 1)
L729:         for (let r = rMin; r <= rMax; r += 1) {
L730:           const base = r * cols
L731:           for (let c = cMin; c <= cMax; c += 1) {
L732:             if (grid[r][c] === CELL_TYPES.PATH) {
L733:               corridorCellStamp[base + c] = maskStamp
L734:             }
L735:           }
L736:         }
L737:       }
L738:       // Always include start and goal cells in the mask
L739:       const sCellR = Math.floor(startSrRaw / SUBCELL_DIVISIONS)
L740:       const sCellC = Math.floor(startScRaw / SUBCELL_DIVISIONS)
L741:       const gCellR = Math.floor(goalSrRaw / SUBCELL_DIVISIONS)
L742:       const gCellC = Math.floor(goalScRaw / SUBCELL_DIVISIONS)
L743:       if (sCellR >= 0 && sCellR < rows && sCellC >= 0 && sCellC < cols) {
L744:         corridorCellStamp[sCellR * cols + sCellC] = maskStamp
L745:       }
L746:       if (gCellR >= 0 && gCellR < rows && gCellC >= 0 && gCellC < cols) {
L747:         corridorCellStamp[gCellR * cols + gCellC] = maskStamp
L748:       }
L749:     }
L750: 
L751:     const evaluateSubNode = (sr, sc, idx) => {
L752:       if (subClearStamp[idx] === stamp) {
L753:         return subClearState[idx]
L754:       }
L755:       subClearStamp[idx] = stamp
L756: 
L757:       const cellR = (sr / SUBCELL_DIVISIONS) | 0
L758:       const cellC = (sc / SUBCELL_DIVISIONS) | 0
L759:       if (grid[cellR][cellC] !== CELL_TYPES.PATH) {
L760:         subClearState[idx] = 2
L761:         return 2
L762:       }
L763:       if (useCorridorMask && corridorCellStamp[cellR * cols + cellC] !== maskStamp) {
L764:         subClearState[idx] = 2
L765:         return 2
L766:       }
L767: 
L768:       const wx = nodeWorldX(sc)
L769:       const wz = nodeWorldZ(sr)
L770:       if (!isPointClearInMaze(wx, wz, maze, clearanceRadius, clearanceOpts)) {
L771:         subClearState[idx] = 2
L772:         return 2
L773:       }
L774:       const comfortable = isPointClearInMaze(wx, wz, maze, comfortRadius, clearanceOpts)
L775:       const state = comfortable ? 3 : 1
L776:       subClearState[idx] = state
L777:       return state
L778:     }
L779: 
L780:     const snapAnchorNode = (rawSr, rawSc, worldPt, isStart) => {
L781:       let bestIdx = -1
L782:       let bestScore = Infinity
L783:       const maxRing = 9
L784:       const graceOpts = isStart
L785:         ? { startGraceRadius: physicalRadius, startGraceDist: 0.22, includeEnemyOnly }
L786:         : clearanceOpts
L787: 
L788:       for (let ring = 0; ring <= maxRing; ring += 1) {
L789:         const rMin = Math.max(0, rawSr - ring)
L790:         const rMax = Math.min(subRows - 1, rawSr + ring)
L791:         const cMin = Math.max(0, rawSc - ring)
L792:         const cMax = Math.min(subCols - 1, rawSc + ring)
L793:         for (let sr = rMin; sr <= rMax; sr += 1) {
L794:           for (let sc = cMin; sc <= cMax; sc += 1) {
L795:             if (ring > 0 && sr !== rMin && sr !== rMax && sc !== cMin && sc !== cMax) {
L796:               continue
L797:             }
L798:             const idx = sr * subCols + sc
L799:             const st = evaluateSubNode(sr, sc, idx)
L800:             if (st === 2) continue
L801:             const wx = nodeWorldX(sc)
L802:             const wz = nodeWorldZ(sr)
L803:             const dist = Math.hypot(wx - worldPt.x, wz - worldPt.z)
L804:             const directClear = isStart
L805:               ? isSegmentClearInMaze(worldPt, { x: wx, z: wz }, maze, clearanceRadius, graceOpts)
L806:               : isSegmentClearInMaze({ x: wx, z: wz }, worldPt, maze, clearanceRadius, clearanceOpts)
L807:             const score = dist + (directClear ? 0 : 1.5)
L808:             if (score < bestScore) {
L809:               bestScore = score
L810:               bestIdx = idx
L811:             }
L812:           }
L813:         }
L814:         if (bestIdx !== -1 && bestScore < 1.2) {
L815:           break
L816:         }
L817:       }
L818:       return bestIdx
L819:     }
L820: 
L821:     const startIdx = snapAnchorNode(startSrRaw, startScRaw, startWorldPos, true)
L822:     const goalIdx = snapAnchorNode(goalSrRaw, goalScRaw, targetWorldPos, false)
L823:     if (startIdx === -1 || goalIdx === -1) {
L824:       return { found: false, nodes: [], expandedCount: 0 }
L825:     }
L826: 
L827:     if (startIdx === goalIdx) {
L828:       const sr = (goalIdx / subCols) | 0
L829:       const sc = goalIdx - sr * subCols
L830:       return {
L831:         found: true,
L832:         nodes: [{ x: nodeWorldX(sc), z: nodeWorldZ(sr) }],
L833:         expandedCount: 1,
L834:       }
L835:     }
L836: 
L837:     const goalSr = (goalIdx / subCols) | 0
L838:     const goalSc = goalIdx - goalSr * subCols
L839: 
L840:     const octileHeuristic = (sr, sc) => {
L841:       const dr = Math.abs(sr - goalSr)
L842:       const dc = Math.abs(sc - goalSc)
L843:       const minD = dr < dc ? dr : dc
L844:       const maxD = dr > dc ? dr : dc
L845:       return (maxD - minD + minD * SUBCELL_SQRT2) * subStep
L846:     }
L847: 
L848:     subOpenStamp[startIdx] = stamp
L849:     subGScore[startIdx] = 0
L850:     subParentIdx[startIdx] = -1
L851:     const startH = octileHeuristic((startIdx / subCols) | 0, startIdx % subCols)
L852:     let heapSize = subHeapPush(0, startIdx, startH, startH)
L853:     let expandedCount = 0
L854: 
L855:     while (heapSize > 0 && expandedCount < maxExpansions) {
L856:       const curIdx = subHeapNodes[0]
L857:       heapSize = subHeapPop(heapSize)
L858: 
L859:       if (subClosedStamp[curIdx] === stamp) continue
L860:       subClosedStamp[curIdx] = stamp
L861:       expandedCount += 1
L862: 
L863:       if (curIdx === goalIdx) {
L864:         let len = 0
L865:         let trace = goalIdx
L866:         while (trace !== -1) {
L867:           len += 1
L868:           trace = subParentIdx[trace]
L869:         }
L870:         const nodes = new Array(len)
L871:         trace = goalIdx
L872:         for (let p = len - 1; p >= 0; p -= 1) {
L873:           const r = (trace / subCols) | 0
L874:           const c = trace - r * subCols
L875:           nodes[p] = { x: nodeWorldX(c), z: nodeWorldZ(r) }
L876:           trace = subParentIdx[trace]
L877:         }
L878:         return { found: true, nodes, expandedCount }
L879:       }
L880: 
L881:       const curSr = (curIdx / subCols) | 0
L882:       const curSc = curIdx - curSr * subCols
L883:       const curWx = nodeWorldX(curSc)
L884:       const curWz = nodeWorldZ(curSr)
L885:       const curG = subGScore[curIdx]
L886: 
L887:       for (let d = 0; d < SUBCELL_DIRS.length; d += 1) {
L888:         const dir = SUBCELL_DIRS[d]
L889:         const nSr = curSr + dir[0]
L890:         const nSc = curSc + dir[1]
L891:         if (nSr < 0 || nSr >= subRows || nSc < 0 || nSc >= subCols) continue
L892: 
L893:         const nIdx = nSr * subCols + nSc
L894:         if (subClosedStamp[nIdx] === stamp) continue
L895: 
L896:         const nState = evaluateSubNode(nSr, nSc, nIdx)
L897:         if (nState === 2) continue
L898: 
L899:         const nWx = nodeWorldX(nSc)
L900:         const nWz = nodeWorldZ(nSr)
```

## Grid Collision & Corridor Line-of-Sight Primitives
- **Original Source**: `src/game/world/gridCollision.js`
- **Reference Copy**: `reference/web-enemies/shared/gridCollision.js`
- **Line Span**: `L888-L1215`
- **Notes**: resolveGridCollision, moveWithSubsteps, and hasLineOfSightInMaze.

```javascript
L888: export function resolveGridCollision(x, z, maze, options = {}) {
L889:   const radius = Number.isFinite(options?.radius)
L890:     ? Math.max(0, options.radius)
L891:     : PLAYER_RADIUS
L892:   const passes =
L893:     Number.isInteger(options?.passes) && options.passes > 0
L894:       ? options.passes
L895:       : DEFAULT_COLLISION_PASSES
L896:   const propColliders = options?.propColliders || maze?.propColliders || null
L897:   const allowStepOver = options?.allowStepOver === true
L898:   const maxStepHeight = Number.isFinite(options?.maxStepHeight)
L899:     ? Math.max(0, options.maxStepHeight)
L900:     : DEFAULT_MAX_STEP_HEIGHT
L901:   const includeEnemyOnly = options?.includeEnemyOnly === true || options?.actorType === 'enemy'
L902: 
L903:   const frame = acquireCollisionScratchFrame()
L904:   try {
L905:     if (
L906:       !Number.isFinite(x) ||
L907:       !Number.isFinite(z) ||
L908:       !computeMazeWorldBounds(maze, radius, frame.bounds)
L909:     ) {
L910:       return {
L911:         x: Number.isFinite(x) ? x : 0,
L912:         z: Number.isFinite(z) ? z : 0,
L913:         collided: false,
L914:         hitBoundary: false,
L915:         hitProp: false,
L916:         hitX: false,
L917:         hitZ: false,
L918:         steppedOverProp: false,
L919:         blockingCells: [],
L920:       }
L921:     }
L922: 
L923:     const blockingCells = []
L924:     const stepState = frame.stepState
L925:     runCollisionStep(
L926:       x,
L927:       z,
L928:       maze,
L929:       radius,
L930:       passes,
L931:       frame.bounds,
L932:       frame,
L933:       stepState,
L934:       blockingCells,
L935:       propColliders,
L936:       allowStepOver,
L937:       maxStepHeight,
L938:       includeEnemyOnly
L939:     )
L940: 
L941:     return {
L942:       x: stepState.x,
L943:       z: stepState.z,
L944:       collided: stepState.collided,
L945:       hitBoundary: stepState.hitBoundary,
L946:       hitProp: stepState.hitProp,
L947:       hitX: stepState.hitX,
L948:       hitZ: stepState.hitZ,
L949:       steppedOverProp: stepState.steppedOverProp,
L950:       blockingCells,
L951:     }
L952:   } finally {
L953:     releaseCollisionScratchFrame()
L954:   }
L955: }
L956: 
L957: /**
L958:  * Advances continuous X/Z movement using distance-bounded substeps so fast
L959:  * speeds or frame-time spikes cannot tunnel through maze walls, solid props,
L960:  * or boundaries.
L961:  */
L962: export function moveWithSubsteps(
L963:   startX,
L964:   startZ,
L965:   deltaX,
L966:   deltaZ,
L967:   maze,
L968:   options = {}
L969: ) {
L970:   const safeStartX = Number.isFinite(startX) ? startX : 0
L971:   const safeStartZ = Number.isFinite(startZ) ? startZ : 0
L972:   const safeDeltaX = Number.isFinite(deltaX) ? deltaX : 0
L973:   const safeDeltaZ = Number.isFinite(deltaZ) ? deltaZ : 0
L974: 
L975:   if (!maze?.grid) {
L976:     return {
L977:       x: safeStartX,
L978:       z: safeStartZ,
L979:       collided: false,
L980:       hitBoundary: false,
L981:       hitProp: false,
L982:       hitX: false,
L983:       hitZ: false,
L984:       steppedOverProp: false,
L985:       blockingCells: [],
L986:       substeps: 0,
L987:     }
L988:   }
L989: 
L990:   const radius = Number.isFinite(options?.radius)
L991:     ? Math.max(0.05, options.radius)
L992:     : PLAYER_RADIUS
L993:   const maxStep = Number.isFinite(options?.maxStep)
L994:     ? Math.max(0.05, options.maxStep)
L995:     : Math.max(0.15, radius * 0.45)
L996:   const passes =
L997:     Number.isInteger(options?.passes) && options.passes > 0
L998:       ? options.passes
L999:       : DEFAULT_COLLISION_PASSES
L1000:   const propColliders = options?.propColliders || maze?.propColliders || null
L1001:   const allowStepOver = options?.allowStepOver === true
L1002:   const maxStepHeight = Number.isFinite(options?.maxStepHeight)
L1003:     ? Math.max(0, options.maxStepHeight)
L1004:     : DEFAULT_MAX_STEP_HEIGHT
L1005:   const includeEnemyOnly = options?.includeEnemyOnly === true || options?.actorType === 'enemy'
L1006: 
L1007:   const distance = Math.hypot(safeDeltaX, safeDeltaZ)
L1008:   const steps =
L1009:     distance > 0 ? Math.max(1, Math.ceil(distance / maxStep)) : 1
L1010: 
L1011:   const stepX = safeDeltaX / steps
L1012:   const stepZ = safeDeltaZ / steps
L1013: 
L1014:   const frame = acquireCollisionScratchFrame()
L1015:   try {
L1016:     if (!computeMazeWorldBounds(maze, radius, frame.bounds)) {
L1017:       return {
L1018:         x: safeStartX + safeDeltaX,
L1019:         z: safeStartZ + safeDeltaZ,
L1020:         collided: false,
L1021:         hitBoundary: false,
L1022:         hitProp: false,
L1023:         hitX: false,
L1024:         hitZ: false,
L1025:         steppedOverProp: false,
L1026:         blockingCells: [],
L1027:         substeps: steps,
L1028:       }
L1029:     }
L1030: 
L1031:     let curX = safeStartX
L1032:     let curZ = safeStartZ
L1033:     let collided = false
L1034:     let hitBoundary = false
L1035:     let hitProp = false
L1036:     let hitX = false
L1037:     let hitZ = false
L1038:     let steppedOverProp = false
L1039:     const blockingCells = []
L1040:     const stepState = frame.stepState
L1041: 
L1042:     for (let i = 0; i < steps; i += 1) {
L1043:       runCollisionStep(
L1044:         curX + stepX,
L1045:         curZ + stepZ,
L1046:         maze,
L1047:         radius,
L1048:         passes,
L1049:         frame.bounds,
L1050:         frame,
L1051:         stepState,
L1052:         blockingCells,
L1053:         propColliders,
L1054:         allowStepOver,
L1055:         maxStepHeight,
L1056:         includeEnemyOnly
L1057:       )
L1058:       curX = stepState.x
L1059:       curZ = stepState.z
L1060: 
L1061:       if (stepState.collided) collided = true
L1062:       if (stepState.hitBoundary) hitBoundary = true
L1063:       if (stepState.hitProp) hitProp = true
L1064:       if (stepState.hitX) hitX = true
L1065:       if (stepState.hitZ) hitZ = true
L1066:       if (stepState.steppedOverProp) steppedOverProp = true
L1067:     }
L1068: 
L1069:     return {
L1070:       x: curX,
L1071:       z: curZ,
L1072:       collided,
L1073:       hitBoundary,
L1074:       hitProp,
L1075:       hitX,
L1076:       hitZ,
L1077:       steppedOverProp,
L1078:       blockingCells,
L1079:       substeps: steps,
L1080:     }
L1081:   } finally {
L1082:     releaseCollisionScratchFrame()
L1083:   }
L1084: }
L1085: 
L1086: /**
L1087:  * Checks whether an unobstructed straight-line 2D segment exists between
L1088:  * `(x0, z0)` and `(x1, z1)` across walkable cells in `maze.grid` (2D DDA).
L1089:  * Prevents players from triggering interactions through walls or around solid corners.
L1090:  */
L1091: export function hasLineOfSightInMaze(x0, z0, x1, z1, maze) {
L1092:   const grid = maze?.grid
L1093:   if (
L1094:     !Array.isArray(grid) ||
L1095:     grid.length === 0 ||
L1096:     !Array.isArray(grid[0]) ||
L1097:     !Number.isFinite(x0) ||
L1098:     !Number.isFinite(z0) ||
L1099:     !Number.isFinite(x1) ||
L1100:     !Number.isFinite(z1)
L1101:   ) {
L1102:     return false
L1103:   }
L1104: 
L1105:   const rows = grid.length
L1106:   const cols = grid[0].length
L1107:   if (cols === 0) return false
L1108: 
L1109:   const originX = -(cols * CELL_SIZE) / 2
L1110:   const originZ = -(rows * CELL_SIZE) / 2
L1111: 
L1112:   const gx0 = (x0 - originX) / CELL_SIZE
L1113:   const gz0 = (z0 - originZ) / CELL_SIZE
L1114:   const gx1 = (x1 - originX) / CELL_SIZE
L1115:   const gz1 = (z1 - originZ) / CELL_SIZE
L1116: 
L1117:   let col = Math.floor(gx0)
L1118:   let row = Math.floor(gz0)
L1119:   const endCol = Math.floor(gx1)
L1120:   const endRow = Math.floor(gz1)
L1121: 
L1122:   if (
L1123:     row < 0 ||
L1124:     row >= rows ||
L1125:     col < 0 ||
L1126:     col >= cols ||
L1127:     endRow < 0 ||
L1128:     endRow >= rows ||
L1129:     endCol < 0 ||
L1130:     endCol >= cols
L1131:   ) {
L1132:     return false
L1133:   }
L1134: 
L1135:   if (grid[row][col] !== CELL_TYPES.PATH || grid[endRow][endCol] !== CELL_TYPES.PATH) {
L1136:     return false
L1137:   }
L1138: 
L1139:   if (row === endRow && col === endCol) {
L1140:     return true
L1141:   }
L1142: 
L1143:   const dx = gx1 - gx0
L1144:   const dz = gz1 - gz0
L1145:   const stepCol = dx > 0 ? 1 : dx < 0 ? -1 : 0
L1146:   const stepRow = dz > 0 ? 1 : dz < 0 ? -1 : 0
L1147: 
L1148:   const tDeltaX = stepCol !== 0 ? Math.abs(1 / dx) : Infinity
L1149:   const tDeltaZ = stepRow !== 0 ? Math.abs(1 / dz) : Infinity
L1150: 
L1151:   let tMaxX =
L1152:     stepCol > 0
L1153:       ? (col + 1 - gx0) * tDeltaX
L1154:       : stepCol < 0
L1155:         ? (gx0 - col) * tDeltaX
L1156:         : Infinity
L1157:   let tMaxZ =
L1158:     stepRow > 0
L1159:       ? (row + 1 - gz0) * tDeltaZ
L1160:       : stepRow < 0
L1161:         ? (gz0 - row) * tDeltaZ
L1162:         : Infinity
L1163: 
L1164:   const maxSteps = rows + cols + 4
L1165:   for (let iter = 0; iter < maxSteps; iter += 1) {
L1166:     if (row === endRow && col === endCol) {
L1167:       return true
L1168:     }
L1169: 
L1170:     if (Math.abs(tMaxX - tMaxZ) <= 1e-7) {
L1171:       // Exact corner crossing: both adjacent orthogonal cells must be walkable
L1172:       const nextCol = col + stepCol
L1173:       const nextRow = row + stepRow
L1174:       if (
L1175:         nextCol < 0 ||
L1176:         nextCol >= cols ||
L1177:         nextRow < 0 ||
L1178:         nextRow >= rows ||
L1179:         grid[row][nextCol] !== CELL_TYPES.PATH ||
L1180:         grid[nextRow][col] !== CELL_TYPES.PATH ||
L1181:         grid[nextRow][nextCol] !== CELL_TYPES.PATH
L1182:       ) {
L1183:         return false
L1184:       }
L1185:       col = nextCol
L1186:       row = nextRow
L1187:       tMaxX += tDeltaX
L1188:       tMaxZ += tDeltaZ
L1189:     } else if (tMaxX < tMaxZ) {
L1190:       col += stepCol
L1191:       tMaxX += tDeltaX
L1192:       if (col < 0 || col >= cols || grid[row][col] !== CELL_TYPES.PATH) {
L1193:         return false
L1194:       }
L1195:     } else {
L1196:       row += stepRow
L1197:       tMaxZ += tDeltaZ
L1198:       if (row < 0 || row >= rows || grid[row][col] !== CELL_TYPES.PATH) {
L1199:         return false
L1200:       }
L1201:     }
L1202:   }
L1203: 
L1204:   return row === endRow && col === endCol
L1205: }
L1206: 
L1207: export function overlapsAnyActivePropCollider(
L1208:   x,
L1209:   z,
L1210:   radius,
L1211:   propColliders,
L1212:   ignoreTraversable = false,
L1213:   includeEnemyOnly = false
L1214: ) {
L1215:   if (
```

## Prop Vision & Melee Line-of-Sight Occlusion Helpers
- **Original Source**: `src/game/world/propCollision.js`
- **Reference Copy**: `reference/web-enemies/shared/propCollision.js`
- **Line Span**: `L1305-L1426`
- **Notes**: hasUnobstructedPropLineOfSight and hasUnobstructedPropVisionLineOfSight.

```javascript
L1305:  * Checks whether the straight 2D line segment from `(x0, z0)` to `(x1, z1)` is
L1306:  * free of unrelated enabled solid prop/hazard colliders in `propColliders`.
L1307:  * Skips colliders owned by `ignoreOwnerId` and low step-over `traversable` obstacles.
L1308:  */
L1309: export function hasUnobstructedPropLineOfSight(
L1310:   x0,
L1311:   z0,
L1312:   x1,
L1313:   z1,
L1314:   propColliders,
L1315:   options = null
L1316: ) {
L1317:   if (
L1318:     !propColliders ||
L1319:     !Array.isArray(propColliders.colliders) ||
L1320:     !Array.isArray(propColliders.cellBuckets) ||
L1321:     propColliders.colliders.length === 0
L1322:   ) {
L1323:     return true
L1324:   }
L1325:   if (
L1326:     !Number.isFinite(x0) ||
L1327:     !Number.isFinite(z0) ||
L1328:     !Number.isFinite(x1) ||
L1329:     !Number.isFinite(z1)
L1330:   ) {
L1331:     return false
L1332:   }
L1333: 
L1334:   const dx = x1 - x0
L1335:   const dz = z1 - z0
L1336:   if (dx * dx + dz * dz < 1e-10) {
L1337:     return true
L1338:   }
L1339: 
L1340:   const ignoreOwnerId = options?.ignoreOwnerId ?? null
L1341:   const includeEnemyOnly = Boolean(options?.includeEnemyOnly)
L1342:   const visionOnly = Boolean(options?.visionOnly)
L1343:   const minVisionHeight = Number.isFinite(options?.minVisionHeight)
L1344:     ? options.minVisionHeight
L1345:     : VISION_OCCLUSION_MIN_HEIGHT
L1346:   const minX = x0 < x1 ? x0 : x1
L1347:   const maxX = x0 > x1 ? x0 : x1
L1348:   const minZ = z0 < z1 ? z0 : z1
L1349:   const maxZ = z0 > z1 ? z0 : z1
L1350: 
L1351:   const minCol = clamp(
L1352:     Math.floor((minX - propColliders.originX) / CELL_SIZE),
L1353:     0,
L1354:     propColliders.cols - 1
L1355:   )
L1356:   const maxCol = clamp(
L1357:     Math.floor((maxX - propColliders.originX) / CELL_SIZE),
L1358:     0,
L1359:     propColliders.cols - 1
L1360:   )
L1361:   const minRow = clamp(
L1362:     Math.floor((minZ - propColliders.originZ) / CELL_SIZE),
L1363:     0,
L1364:     propColliders.rows - 1
L1365:   )
L1366:   const maxRow = clamp(
L1367:     Math.floor((maxZ - propColliders.originZ) / CELL_SIZE),
L1368:     0,
L1369:     propColliders.rows - 1
L1370:   )
L1371: 
L1372:   const { cols, cellBuckets, colliders } = propColliders
L1373:   for (let r = minRow; r <= maxRow; r += 1) {
L1374:     const rowOffset = r * cols
L1375:     for (let c = minCol; c <= maxCol; c += 1) {
L1376:       const bucket = cellBuckets[rowOffset + c]
L1377:       if (!bucket || bucket.length === 0) continue
L1378:       for (let i = 0; i < bucket.length; i += 1) {
L1379:         const col = colliders[bucket[i]]
L1380:         if (!col || !col.enabled || col.traversable) continue
L1381:         if (col.enemyOnly && !includeEnemyOnly) continue
L1382:         if (visionOnly && !doesColliderBlockVision(col, minVisionHeight)) continue
L1383:         if (ignoreOwnerId && (col.ownerId === ignoreOwnerId || col.propId === ignoreOwnerId)) {
L1384:           continue
L1385:         }
L1386:         if (maxX < col.minX || minX > col.maxX || maxZ < col.minZ || minZ > col.maxZ) {
L1387:           continue
L1388:         }
L1389:         if (col.kind === COLLIDER_KIND_CIRCLE) {
L1390:           if (segmentIntersectsCircle(x0, z0, x1, z1, col)) {
L1391:             return false
L1392:           }
L1393:         } else if (segmentIntersectsOBB(x0, z0, x1, z1, col)) {
L1394:           return false
L1395:         }
L1396:       }
L1397:     }
L1398:   }
L1399: 
L1400:   return true
L1401: }
L1402: 
L1403: /**
L1404:  * Checks whether eye-level visual line-of-sight from `(x0, z0)` to `(x1, z1)` is
L1405:  * unobstructed by solid tall props/enclosures in `propColliders`.
L1406:  * Low props (crates, desks, chairs, barrels, toolboxes, traversable debris) and
L1407:  * open-frame racks do not block vision, keeping melee and vision rules separate.
L1408:  */
L1409: export function hasUnobstructedPropVisionLineOfSight(
L1410:   x0,
L1411:   z0,
L1412:   x1,
L1413:   z1,
L1414:   propColliders,
L1415:   options = null
L1416: ) {
L1417:   if (!propColliders) return true
L1418:   return hasUnobstructedPropLineOfSight(x0, z0, x1, z1, propColliders, {
L1419:     ...(options || {}),
L1420:     visionOnly: true,
L1421:   })
L1422: }
L1423: 
L1424: 
L1425: 
L1426: 
```
