# Phantom Technical Reference (`phantom`)

> **Primary Source Files:**
> - `src/game/generation/enemyPlacement.js` (`ENEMY_TYPES.PHANTOM`, `ENEMY_BASE_CONFIG.phantom`)
> - `src/game/three/EnemyAgent.js` (`ENEMY_ATTACK_VARIATIONS.phantom`, `_getPerceptionLookYaw`, `_animatePhantomIdle/Patrol/Chase`)
> - `src/game/three/buildEnemy.js` (`ENEMY_VISUAL_PRESETS.phantom`, `buildPhantomRig`)
> - `src/game/three/phantomGeometry.js` (procedural cadaverous body, burial coat, hair & sunken cataract eye geometry)
> - `src/game/mechanics/flareGunConfig.js` (incapacitation table, height `1.88m`)
> - `src/game/three/audioSynthesis.js` (dual telemetry ping alert, scurrying step, raspy shriek vocal)

---

## 1. Identity & Gameplay Role

The **Phantom** (`'phantom'`) is THE ABYSS's rapid-sensing acoustic stalker and ambush predator. Physically shorter and hunched (`scale: 0.90 x 0.93 x 0.95`, `radius: 0.50m`), it walks on uneven, crooked articulated legs with knee joints dressed in decayed burial rags and sparse matted hair. Mechanically, it compensates for a slightly lower top sprint (`4.75 m/s`) than the Wraith with the **fastest patrol (`2.85 m/s`) & investigate (`4.2 m/s`) speeds**, **widest FOV (`140.4°`) augmented by active head scanning**, **longest hearing ranges (`15.5m` sprint / `7.8m` walk)**, **quickest detection (`0.24s`)**, **longest search persistence (`4.8s`)**, **fastest turn speed (`9.0 rad/s`)**, and **rapid `1.45s` attack cooldown (`20 HP` per hit)**.

---

## 2. Exact Stat Table & Level Scaling

| Property | Base (`Lv 1`) | Max Asymptotic Scalar (`levelProgression.js`) | Notes |
|---|---|---|---|
| `patrolSpeed` | `2.85` m/s | `1.30x` (`3.705` m/s) | Fastest patrolling enemy |
| `investigateSpeed` | `4.2` m/s | `1.30x` (`5.46` m/s) | Urgently rushes toward noises |
| `chaseSpeed` | `4.75` m/s | `1.30x` (`6.175` m/s) | High-level scale reaches `6.175 m/s` |
| `turnSpeed` | `9.0` rad/s | `1.0x` | Snappiest pivot rate (`~515.7 deg/s`) |
| `radius` | `0.50` m | `1.0x` | Tightest footprint for squeezing past props |
| `visionRange` | `12.5` m | `1.28x` (`16.0` m) | Scales highest at late levels |
| `visionFov` | `Math.PI * 0.78` (`140.4°`) | `1.0x` | Widest vision cone + swept head look yaw |
| `closeProximityRange` | `2.0` m | `1.0x` | Largest 360° close awareness radius |
| `hearingSprintRange` | `15.5` m | `1.32x` (`20.46` m) | Highest acoustic sensitivity in the game |
| `hearingWalkRange` | `7.8` m | `1.32x` (`10.296` m) | Hears careless walking almost 2x farther than Wraith |
| `detectionDelay` | `0.24` s | down to `0.80x` (`0.192` s) | Fastest visual lock-on |
| `loseSightDuration` | `2.0` s | up to `1.15x` (`2.30` s) | Transitions cleanly into aggressive `4.8s` search |
| `searchDuration` | `4.8` s | up to `1.20x` (`5.76` s) | Persistent multi-waypoint local sweep |
| `idleDuration` | `1.4` s | `1.0x` | Shortest pause between patrols |
| `attackRange` | `1.4` m | `1.0x` | Moderate claw strike reach |
| `attackDuration` | `0.68` s | `1.0x` | Shortest strike cycle |
| `attackHitDelay` | `0.32` s | `1.0x` | Earliest damage frame |
| `attackCooldown` | `1.45` s | down to `0.85x` (`1.2325` s) | Fastest repeat attacks |
| `attackDamage` | `20` HP | `1.0x` | Lower burst than Wraith/Revenant, compensated by high attack cadence |

### Flare Gun Dimensions & Incapacitation
- **Projectile Cylinder Radius**: `Math.max(0.44, 0.50 * 0.96) = 0.48` m
- **Projectile Cylinder Height**: `1.88` m (`ENEMY_FLARE_HIT_HEIGHT.phantom`)
- **Incapacitation Duration Curve** (shared with Wraith, `flareGunConfig.js:230-241`):
  - Lv 1–2: `90s` | Lv 3–5: `75s` | Lv 6–10: `60s` | Lv 11–15: `45s` | Lv 16–22: `35s` | Lv 23–29: `30s` | Lv 30+: `25s`

---

## 3. Exclusive AI, Perception & Navigation Behaviors

1. **Dynamic Head-Sweep Vision Cone (`_getPerceptionLookYaw`, `EnemyAgent.js:3814-3833`)**:
   - While Wraith and Revenant orient vision strictly along torso `facingAngle`, **Phantom** adds `clamp(headPivot.rotation.y, -1.05, 1.05)` (`±60.16°`) to its world look angle! Because Phantom sweeps its crooked head side-to-side during `IDLE` and `SEARCH`, its effective peripheral scanning arc is dramatically wider.
2. **Prop-Occluded Vision & Melee LOS (`_usesPropVisionOcclusion`, `_usesPropMeleeOcclusion`)**:
   - Both return `true` for `phantom` (`EnemyAgent.js:2756-2760`). Environmental props (`VISION_OCCLUSION_MIN_HEIGHT = 1.25m`) realistically break Phantom line-of-sight and block blind strikes through solid furniture.
3. **Collision-Aware Sub-Cell A\* Navigation (`_usesCollisionAwareNavigation`)**:
   - Returns `true` for `phantom` (`EnemyAgent.js:2764`): uses off-center lane offsets (`[-0.62, 0.58, ...]`), inward corridor corner arcs, `findCollisionAwarePath` (9x9 sub-cell A\* when furniture obstructs a corridor), bounded string-pulling (`checkCorridorLineOfSight`), and `_findBestMeleeApproachPos` ring sampling around the player.
4. **Superior Acoustic Re-Targeting (`EnemyAgent.js:6121-6155` & `6308-6345`)**:
   - In `INVESTIGATE` (`L6121-6155`) and `SEARCH` (`L6308-6345`), if `perception.heardPlayer` fires while Phantom is searching or en route to an older noise, Phantom **immediately updates `investigateTarget` to the fresh sound**, deduplicates by `_lastSoundEventTime` so it doesn't spam identical path recalcs, and transitions `SEARCH -> INVESTIGATE` seamlessly.
   - Reacts immediately when a nearby player exits a hiding spot within `hearingWalkRange` (`EnemyAgent.js:6075-6092`).
5. **Strike Cone Guard (`EnemyAgent.js:5962-5980`)**:
   - Melee damage connects only if `dot(forward, toPlayer) >= Math.cos(Math.PI * 0.56)` (`±100.8°`) in addition to range (`effectiveAttackRange * 1.25`), vertical reach (`<= 1.1m`), wall LOS, and prop LOS.
6. **Attack Variations** (`ENEMY_ATTACK_VARIATIONS.phantom`, `EnemyAgent.js:257-612`):
   - `'frenzied_cross_slash'` (wide dual-hand X-tear)
   - `'snapping_uppercut'` (low crouch -> vicious rising right hook)
   - `'jerking_claw_jab'` (erratic stuttering torso twist + fast left-right jab)
   - `'ambush_pounce_swipe'` (predatory lunge forward + overhead smash swipe)
   - Curve timings: Windup `[0 .. 0.30]`, Strike `[0.30 .. 0.52]`, Follow `[0.52 .. 0.68]`, Recover `[0.68 .. 1.0]`.

---

## 4. Visual Rig, Materials & Animation (`buildEnemy.js`, `phantomGeometry.js`)

### Palette & Visual Preset (`ENEMY_VISUAL_PRESETS.phantom`)
- Scale: `(0.90, 0.93, 0.95)` | `hipHeight = 0.948`, `neckPivotOffsetY = 0.62`, `headPivotOffsetY = 0.14`, uneven shoulders `leftShoulderOffsetY = 0.545`, `rightShoulderOffsetY = 0.60`.
- Colors: `chassis: 0x2c2722` (rotting mud-stained burial coat/trousers), `plating: 0x7b8072` (cadaverous gray-olive skin, material base `0xffffff` tinted via vertex colors), `spines: 0x1d1a18` (dark matted hair strands), muted sunken cataract eyes (`sensorNormal: 0x14b8a6`, `sensorAlert: 0xfacc15`, `sensorChase: 0xf43f5e`, `emissiveIntensity: 0.32` normal -> muted glow vs Wraith/Revenant).
- PointLight: `lightDistance: 10.0`, `lightIntensity: 2.4`.

### Procedural Rig Hierarchy (`phantomGeometry.js`)
- Articulated bilateral legs with `legPivot` -> `kneePivot` (`phantom:thighTrouser` + asymmetric left/right `phantom:shinFootLeft/Right` bare decayed feet).
- Crooked hunched posture baked directly into rest rotations: `upperBodyPivot.rotation.set(-0.14, 0.05, -0.055)`, `neckPivot.rotation.set(-0.12, -0.03, 0.085)`, `headPivot.rotation.set(0.10, 0.02, -0.11)`.
- Sparse `headHair`, ragged `sleeveRag`, exposed flesh torso layered beneath torn coat (`torsoFlesh` + `torsoClothes`).

### Procedural Animation (`EnemyAgent.js` L4661–4960)
- **Idle**: Twitchy asymmetrical breathing, rapid micro-head-jerks (scanning corridors and updating `_getPerceptionLookYaw`), knee flex micro-shifts.
- **Patrol**: Limping/stalking biped stride (`Math.sin(walkPhase)` driving hips + asymmetric knee bend), swinging ragged coat tails & hanging arms.
- **Chase**: Fast predatory sprint gait with aggressive forward hunch (`-0.34` torso lean), wide pumping elbows, twitching head lock onto player.

---

## 5. Audio Identity (`audioSynthesis.js`)

| Cue Category | Phantom Synthesis Signature (`audioSynthesis.js`) |
|---|---|
| **Alert (`investigate`)** | `dual_telemetry_ping` — twin tight high-pitched pings (`1280 → 1410 Hz` + delayed `1350 → 1180 Hz`, `0.15s`) |
| **Alert (`chase`)** | Rapid shrieking sweep (`980 → 1180 Hz` bandpass `1350 Hz` -> staggered `1480 → 1390 Hz` + `740 → 695 Hz` octave burst, `0.27s`) |
| **Footstep** | Quick, sharp bone/gravel scurry clicks (`440→180 Hz` + crisp high-frequency grit) |
| **Vocal** | High raspy bandpass screech/whisper (`1250 Hz`, gain `0.16`) |
| **Breath** | Fast wet ragged panting/wheeze |
| **Attack Windup / Hit** | Sharp whistling claw slice + violent snapping transient |
| **Incap / Wake** | Rapid descending flutter-shriek on collapse; sharp ascending gasp-chitter on wake |
