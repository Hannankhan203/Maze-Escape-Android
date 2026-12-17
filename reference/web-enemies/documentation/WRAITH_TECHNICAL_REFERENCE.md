# Wraith Technical Reference (`wraith`)

> **Primary Source Files:**
> - `src/game/generation/enemyPlacement.js` (`ENEMY_TYPES.WRAITH`, `ENEMY_BASE_CONFIG.wraith`)
> - `src/game/three/EnemyAgent.js` (`ENEMY_ATTACK_VARIATIONS.wraith`, `_animateWraithIdle/Patrol/Chase`)
> - `src/game/three/buildEnemy.js` (`ENEMY_VISUAL_PRESETS.wraith`, `buildWraithRig`)
> - `src/game/three/wraithGeometry.js` (procedural geometry + vertex shading)
> - `src/game/mechanics/flareGunConfig.js` (incapacitation table, height `2.08m`)
> - `src/game/three/audioSynthesis.js` (spectral chime alert, heavy metallic/concrete step, hollow resonance vocal)

---

## 1. Identity & Gameplay Role

The **Wraith** (`'wraith'`) is the baseline yet highest-top-speed pursuer in THE ABYSS. Visually it manifests as an elongated, hovering pale-gray humanoid draped in torn dark burial robes that dissolve downward into semi-transparent mist tendrils without articulated knee joints. Mechanically, it features the highest `chaseSpeed` (`5.15 m/s` base, up to `6.4375 m/s` at high levels), direct BFS corridor steering, and mid-tier `25 HP` claw slashes.

---

## 2. Exact Stat Table & Level Scaling

| Property | Base (`Lv 1`) | Max Asymptotic Scalar (`levelProgression.js`) | Notes |
|---|---|---|---|
| `patrolSpeed` | `2.5` m/s | `1.25x` (`3.125` m/s) | Smooth floating glide |
| `investigateSpeed` | `3.5` m/s | `1.25x` (`4.375` m/s) | Brisk investigation drift |
| `chaseSpeed` | `5.15` m/s | `1.25x` (`6.4375` m/s) | Fastest base sprint of all three archetypes |
| `turnSpeed` | `7.5` rad/s | `1.0x` | Crisp yaw tracking (`~429.7 deg/s`) |
| `radius` | `0.55` m | `1.0x` | Collision circle & separation radius |
| `visionRange` | `13.5` m | `1.22x` (`16.47` m) | Longest base vision range |
| `visionFov` | `Math.PI * 0.65` (`117°`) | `1.0x` | Forward cone centered on torso yaw (no head-sweep multiplier) |
| `closeProximityRange` | `1.65` m | `1.0x` | 360° close awareness with wall LOS |
| `hearingSprintRange` | `11.0` m | `1.25x` (`13.75` m) | Multiplied by player hiding `noiseDamping` |
| `hearingWalkRange` | `4.5` m | `1.25x` (`5.625` m) | Multiplied by player hiding `noiseDamping` |
| `detectionDelay` | `0.32` s | down to `0.80x` (`0.256` s) | Suspicion fill delay before `CHASE` |
| `loseSightDuration` | `2.35` s | up to `1.15x` (`2.7025` s) | Longest sight-loss chase persistence |
| `searchDuration` | `3.2` s | up to `1.20x` (`3.84` s) | Patrol-like sweeping search around last seen cell |
| `idleDuration` | `1.8` s | `1.0x` | Dwell time at patrol waypoint |
| `attackRange` | `1.35` m | `1.0x` | Shortest base attack reach |
| `attackDuration` | `0.8` s | `1.0x` | Total swing lock |
| `attackHitDelay` | `0.38` s | `1.0x` | Exact moment hit triggers |
| `attackCooldown` | `1.75` s | down to `0.85x` (`1.4875` s) | Delay between swings |
| `attackDamage` | `25` HP | `1.0x` | Direct HP damage (1 Warding Charm if carried) |

### Flare Gun Dimensions & Incapacitation
- **Projectile Cylinder Radius**: `Math.max(0.44, 0.55 * 0.96) = 0.528` m
- **Projectile Cylinder Height**: `2.08` m (`ENEMY_FLARE_HIT_HEIGHT.wraith`)
- **Incapacitation Duration Curve** (`flareGunConfig.js:230-241`):
  - Level 1–2: `90s`
  - Level 3–5: `75s`
  - Level 6–10: `60s`
  - Level 11–15: `45s`
  - Level 16–22: `35s`
  - Level 23–29: `30s`
  - Level 30+: `25s`

---

## 3. AI & Behavioral Specifics

1. **Navigation Profile**: `_usesCollisionAwareNavigation()` returns `false` for `wraith`.
   - Uses grid BFS (`findShortestPath`) cell-center waypoints (`rawWaypoints`) with corridor corner smoothing (`_isSameCorridor`), skipping intermediate collinear waypoints, and direct target steering inside the same cell (`EnemyAgent.js:6187-6190`).
   - Relies on `_moveAlongPath`'s 10-angle local obstacle probe (`[±π/8, ±π/4, ±3π/8, ±π/2, ±5π/8]`) + `resolveGridCollision` (`propColliders` wall/prop sliding) to navigate around furniture props.
2. **Perception Profile**:
   - Vision raycast checks `hasLineOfSightInMaze` (maze walls), and does **not** invoke prop vision occlusion (`_usesPropVisionOcclusion()` is `false` for `wraith`, `EnemyAgent.js:2756`).
   - Melee strike LOS also uses `hasLineOfSightInMaze` (`_usesPropMeleeOcclusion()` is `false` for `wraith`).
   - **No strike-arc restriction** during attack hit validation (only Phantom & Revenant apply directional cone checks at hit impact, `EnemyAgent.js:5962-5980`).
3. **Attack Variations** (`ENEMY_ATTACK_VARIATIONS.wraith`, `EnemyAgent.js:68-256`):
   - `'right_slash'` (diagonal upper-right claw cleave)
   - `'left_backhand'` (wide left-arm sweeping backhand slash)
   - `'double_rend'` (symmetric dual-claw overhead pounce & cross-rend)
   - `'lunging_thrust'` (deep torso crouch + right-arm linear spear thrust)
   - Selected non-repeatingly via `_selectAttackVariation()`.
   - Attack phases: Windup `[0 .. 0.34]`, Strike `[0.34 .. 0.56]`, Follow `[0.56 .. 0.72]`, Recover `[0.72 .. 1.0]`.

---

## 4. Visual Rig, Materials & Animation (`buildEnemy.js`, `wraithGeometry.js`)

### Palette & Visual Preset (`ENEMY_VISUAL_PRESETS.wraith`)
- Scale: `(1.0, 1.0, 1.0)` | `hipHeight = 1.08`, `lowerRobeOffsetY = 0.04`, `neckPivotOffsetY = 0.71`, `headPivotOffsetY = 0.20`, `shoulderOffsetY = 0.675`.
- Colors: `chassis: 0x10141c` (dark burial robe), `plating: 0x9ab0c4` (pale desiccated flesh), `spines: 0x1a2230` (upper shroud veil, `opacity: 0.72`), `hardware: 0x7a96ad` (emissive `0x1e3a52` @ `0.36`, `opacity: 0.42` spectral mist skirt & tendrils).
- Sensor/Eyes: `sensorNormal: 0x7dd3fc` (ice cyan), `sensorAlert: 0xa5f3fc` (bright cyan), `sensorChase: 0xf43f5e` (crimson-rose); PointLight `lightDistance: 8.5`, `lightIntensity: 2.2`, `emissiveIntensity: 0.85` (normal) up to `1.8` (attack).

### Procedural Geometry Hierarchy (`wraithGeometry.js`)
- `buildWraithTorsoGeometry()`: Ribbed/gaunt chest & clavicles (`wraith:torsoSkin`).
- `buildWraithNeckGeometry()`: Elongated bowed cervical column (`wraith:neckSkin`).
- `buildWraithHeadAndEyesGeometries()`: Hollowed skull-like cranium & deeply recessed sunken eye sockets (`wraith:headSkin`, `wraith:eyes`).
- `buildWraithUpperArmGeometry(sign)`, `buildWraithForearmGeometry(sign)`, `buildWraithClawHandGeometry(sign)`: Extra-long unnaturally thin arms (`upperArm -0.42m`, `forearm -0.44m`) terminating in 4-clawed elongated hands.
- `buildWraithRobeAndMistGeometries()`: `robeTorso`, `robeVeilUpper`, `robeSkirt`, translucent `mistVeil`, and twin dissolving `mistTendril` meshes (`legPivots.left/right` at `x = ±0.11, y = 0.02, z = 0.02` parented to `upperBodyPivot`).

### Procedural Skeletal Animation (`EnemyAgent.js` L4404–4660)
- **Idle**: Slow vertical hover sine (`±0.022m` @ `2.1 Hz`), gentle swaying torso yaw/roll, arms hanging slightly forward, tendrils trailing counter-phase, slow searching neck pan (`0.16 * sin`).
- **Patrol**: Steady hover float (`+0.028m` @ `2.8 Hz`), forward lean (`-0.07` pitch), soft hypnotic arm drift (`±0.14` pitch), trailing lower robe (`+0.08` pitch).
- **Chase**: Aggressive forward predatory pitch (`-0.28 + 0.04*sin`), elevated rapid hover pulse (`6.2 Hz`), raised hunting arms bent forward at elbows (`-0.68` elbow pitch) with claw wrists splayed wide, rapid tendril flutter.

---

## 5. Audio Identity (`audioSynthesis.js` + `HorrorAudioEngine.js`)

| Cue Category | Wraith Synthesis Signature (`audioSynthesis.js`) |
|---|---|
| **Alert (`investigate`)** | `spectral_chime` — soft bandpass sine drop `780 → 690 Hz` (`0.14s`, Q `1.5`, gain `0.058`) |
| **Alert (`chase`)** | Three-layer resonant spectral chord: `587 → 554 Hz` sine (`0.28s`), `1245 → 1175 Hz` highpass triangle (`0.22s`), `294 → 277 Hz` sub-octave sine (`0.26s`) |
| **Footstep** | Heavy metallic/concrete thud + subtle ghostly metallic ring; cadence `0.62s` walk / `0.36s` chase (`speedNormalized >= 0.85`) |
| **Vocal** | Hollow haunting bandpass groan (`650 Hz`), lower pitch formants |
| **Breath** | Cold whistling spectral exhale (`0.55–0.75s` swell) |
| **Attack Windup / Hit** | Shimmering blade-claw hiss on windup; sharp rending transient + sub-bass punch on strike |
| **Incap / Wake** | Spectral whine collapsing downward on flare hit; rising eerie harmonic whistle on awakening |
