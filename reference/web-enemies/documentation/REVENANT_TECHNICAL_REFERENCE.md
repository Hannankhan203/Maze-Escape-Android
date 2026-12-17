# Revenant Technical Reference (`revenant`)

> **Primary Source Files:**
> - `src/game/generation/enemyPlacement.js` (`ENEMY_TYPES.REVENANT`, `ENEMY_BASE_CONFIG.revenant`)
> - `src/game/mechanics/levelProgression.js` (unlocked at **Level 11** via `ENEMY_PROGRESSION_SCHEDULE`)
> - `src/game/three/EnemyAgent.js` (`ENEMY_ATTACK_VARIATIONS.revenant`, circling stalk, windup lunge, compromised hiding reach bonus, grounded elevation guards)
> - `src/game/three/buildEnemy.js` (`ENEMY_VISUAL_PRESETS.revenant`, `buildRevenantRig`, dual `THREE.Points` GLSL spectral mote shader)
> - `src/game/three/revenantGeometry.js` (abyssal core, dual translucent shrouds, 72-inner + 56-outer `aPhase` particle cloud buffers)
> - `src/game/mechanics/flareGunConfig.js` (half incapacitation window `45s→12s`, height `2.12m`)
> - `src/game/three/MazeSceneEngine.js` (`_enforceMidEntryRevenantThreatCancellation`)

---

## 1. Identity & Gameplay Role

The **Revenant** (`'revenant'`) is THE ABYSS's late-game apex terror, introduced starting at **Level 11** (`ENEMY_PROGRESSION_SCHEDULE`, `levelProgression.js:1322`). Towering over the player (`scale: 1.12 x 1.18 x 1.12`, `radius: 0.64m`, collider height `2.12m`), it is an abyssal shadow entity wrapped in layered obsidian-violet shrouds and surrounded by `128` rising additive GLSL shadow motes. While it moves slower (`1.85 m/s` patrol, `3.65 m/s` chase) and turns slower (`5.0 rad/s`), it compensates with **brutal `40 HP` strikes**, **massive `2.05m` attack reach (`+0.65m` bonus against compromised hiding spots = `2.70m`)**, **windup forward lunge**, **active circling stalk between swings**, **anti-cheese mid-entry hiding spot cancellation**, and **50% shorter Flare Gun incapacitation durations (`45s` Lv11 down to `12s` Lv30+)**—in fact, at Lv11–15 a Revenant is incapacitated for `25s` and scales down to `12s` by Lv30+.

---

## 2. Exact Stat Table & Level Scaling

| Property | Base | Max Asymptotic Scalar (`levelProgression.js`) | Notes |
|---|---|---|---|
| `patrolSpeed` | `1.85` m/s | `1.20x` (`2.22` m/s) | Heavy, inexorable glide |
| `investigateSpeed` | `2.55` m/s | `1.20x` (`3.06` m/s) | Methodical advance |
| `chaseSpeed` | `3.65` m/s | `1.20x` (`4.38` m/s) | Slower sprint offset by huge reach & windup lunge |
| `turnSpeed` | `5.0` rad/s | `1.0x` | Modulated during attack phases (`1.7x / 0.48x / 1.15x`) |
| `radius` | `0.64` m | `1.0x` | Widest body radius (navigation clearance checks enforce `>= 1.6m` corridors) |
| `visionRange` | `10.5` m | `1.22x` (`12.81` m) | Shorter range, tight focus |
| `visionFov` | `Math.PI * 0.55` (`99°`) | `1.0x` | Narrowest vision cone |
| `closeProximityRange` | `1.5` m | `1.0x` | **Blocked if `abs(playerY - enemyY) >= 1.15m`** (cannot sense through deck floors/hatches) |
| `hearingSprintRange` | `8.5` m | `1.25x` (`10.625` m) | Sprinting attracts it from mid-distance |
| `hearingWalkRange` | `3.5` m | `1.25x` (`4.375` m) | Lowest walk hearing range |
| `detectionDelay` | `0.48` s | down to `0.80x` (`0.384` s) | Longest initial spot delay |
| `loseSightDuration` | `1.9` s | up to `1.15x` (`2.185` s) | Shortest chase memory once LOS breaks |
| `searchDuration` | `2.8` s | up to `1.20x` (`3.36` s) | Focused search sweep |
| `idleDuration` | `2.4` s | `1.0x` | Longest stillness pause |
| `attackRange` | `2.05` m | `1.0x` | Longest base reach (`+0.65m = 2.70m` vs compromised hiding spots!) |
| `attackDuration` | `1.05` s | `1.0x` | Slowest telegraphed windup/cleave (`attackHitDelay = 0.58s`) |
| `attackHitDelay` | `0.58` s | `1.0x` | Heavy delayed impact frame |
| `attackCooldown` | `2.35` s | down to `0.85x` (`1.9975` s) | Stalks player in a circle during cooldown |
| `attackDamage` | `40` HP | `1.0x` | Devastating 3-hit lethal threshold from 100 HP |

### Flare Gun Dimensions & Hardened Resistance (`flareGunConfig.js:243-253`)
- **Projectile Cylinder Radius**: `Math.max(0.44, 0.64 * 0.96) = 0.6144` m
- **Projectile Cylinder Height**: `2.12` m (`ENEMY_FLARE_HIT_HEIGHT.revenant`)
- **Incapacitation Duration Curve** (dramatically more resistant than Wraith/Phantom):
  - Level 1–2: `45s`
  - Level 3–5: `38s`
  - Level 6–10: `32s`
  - Level 11–15 (First normal spawn): `25s`
  - Level 16–22: `20s`
  - Level 23–29: `16s`
  - Level 30+: `12s`

---

## 3. Exclusive Revenant Combat & Stealth Mechanics

1. **Three-Phase Turn Rate During Attack (`_applyTurningMotion`, `EnemyAgent.js:3685-3720`)**:
   - **Windup** (`progress < hitPhase`): `turnSpeed * 1.7` (tracks dodging players aggressively during windup!).
   - **Cleave/Follow** (`hitPhase <= progress < recoverPhase`): `turnSpeed * 0.48` (commits momentum into heavy cleave, creating a dodge window).
   - **Recovery**: `turnSpeed * 1.15`.
2. **Windup Forward Lunge (`EnemyAgent.js:5858-5876`)**:
   - Between `progress = 0.14` and `hitPhase` (`~0.55`), Revenant steps forward along its facing vector by `0.75 * delta * attackTimeScale` m/s (validated through `resolveGridCollision`), closing gap even mid-swing!
3. **Active Circling Stalk on Attack Cooldown (`EnemyAgent.js:5982-6025`)**:
   - When chasing in `CHASE` while `attackCooldownTimer > 0` and close to the player, instead of standing motionless, Revenant orbits laterally (`_circlingSign = ±1` based on instance ID hash) toward an ideal standoff distance of `1.18m` at `chaseSpeed * 0.46` (`~1.68 m/s`), constantly keeping pressure on the player while turning to face them.
4. **Hiding-Spot Reach Bonus & Strike Arc (`EnemyAgent.js:5897-5980`)**:
   - If the player is hidden inside a compromised hiding spot (excluding elevated spots above `1.15m`), Revenant gains **`+0.65m` bonus attack reach** (`2.70m` total base reach, `x 1.25 = 3.375m` maximum hit distance check!).
   - Uses a wide forward cleave cone (`dot >= Math.cos(Math.PI * 0.65)`, `±117°`).
5. **Grounded Vertical Separation & Mid-Entry Hiding Denial**:
   - `EnemyAgent.js:3947-3954`: Because Revenant is strictly ground-bound, if `Math.abs(playerY - enemyY) >= 1.15m` (e.g., player on an Elevated Platform or inside a Floor Hatch), close 360° omni-proximity detection is suppressed so it does not detect through solid ceiling/floor plates unless visual/noise conditions fire.
   - `MazeSceneEngine.js:3601`: `_enforceMidEntryRevenantThreatCancellation()` runs each frame; if a non-stunned, non-incapacitated Revenant detects or is actively chasing/attacking the player mid-hiding-entry (while Phantom Veil is inactive), it **immediately aborts the entry animation** (`reason: 'revenant_spotted_mid_entry'`), locks out that spot, and plays `audioEngine.onHidingDenied('revenant_spotted_mid_entry', ...)`.
6. **Prop-Aware Sub-Cell Navigation & Prop Occlusion**:
   - Both `_usesPropVisionOcclusion()`, `_usesPropMeleeOcclusion()`, and `_usesCollisionAwareNavigation()` return `true`. Uses `findCollisionAwarePath` 9x9 A\* around props and `_findBestMeleeApproachPos`.

---

## 4. Attack Variations (`ENEMY_ATTACK_VARIATIONS.revenant`, `EnemyAgent.js:613-969`)

- `'crushing_slam'` (massive two-handed overhead abyssal slam)
- `'sweeping_cleave'` (broad horizontal backhand scythe cleave)
- `'skewering_lunge'` (one-handed shadow spear thrust with torso rotation)
- `'rending_double_arc'` (alternating cross-diagonal twin rends)
- Timings: Windup `[0 .. 0.36]`, Strike `[0.36 .. 0.60]`, Follow `[0.60 .. 0.78]`, Recover `[0.78 .. 1.0]`.

---

## 5. Visual Rig, Materials & GLSL Particle Shader (`buildEnemy.js`, `revenantGeometry.js`)

### Palette & Visual Preset (`ENEMY_VISUAL_PRESETS.revenant`)
- Scale: `(1.12, 1.18, 1.12)` | `hipHeight = 1.05`, `neckPivotOffsetY = 0.65`, `headPivotOffsetY = 0.185`, asymmetrical shoulders (`left: 0.625`, `right: 0.555`), long thin arms (`upperArm -0.46m`, `forearm -0.49m`).
- Materials:
  - `chassis`: `0x0b0912` (opaque abyssal void core, `roughness: 0.88`, `vertexColors: true`).
  - `plating`: `0x1a1529` (translucent outer shroud & shoulder rags, `opacity: 0.48`, `depthWrite: false`, `DoubleSide`).
  - `spines`: `0x2d2444` (emissive `0x160e2a` @ `0.4`, head veil, `opacity: 0.36`, `depthWrite: false`).
  - `sensor`: Glowing eyes in dark featureless hood (`sensorNormal: 0xf97316` ember orange, `sensorAlert: 0xfb923c`, `sensorChase: 0xff1e00` fiery crimson, `emissiveIntensity: 0.95` normal).
  - `PointLight`: `lightDistance: 8.0`, `lightIntensity: 2.6` (highest base intensity).

### Custom GLSL Spectral Particle Shader (`buildEnemy.js:350-412` & `revenantGeometry.js:885-931`)
- Two additive `THREE.Points` layers (`particlesInner` = `72` motes, radius `0.16..0.38m`; `particlesOuter` = `56` motes, radius `0.36..0.72m`) with per-vertex `aPhase` (`[0, 1)`) and vertex RGB (`0x5c3d99` to `0xb59dff` abyssal violet).
- Shared `THREE.PointsMaterial` (`size: 0.068`, `blending: THREE.AdditiveBlending`, `depthWrite: false`, `opacity: 0.78`) customized via `onBeforeCompile` with uniforms:
  - `uTime` (accumulated scaled time)
  - `uMotionScale` (`0.25` when Time Fragment or incapacitated, `0.0` when stunned, `0.45` reduced motion, `1.0` normal)
  - `uAlertBoost` (`0.0` patrol/idle, `0.45` investigate/search, `1.0` chase/attack)
- **Vertex Shader** (`#include <begin_vertex>`): Loops `moteLife = fract(aPhase + uTime * (0.18 + uAlertBoost * 0.14) * max(0.2, uMotionScale))` vertically through `[0.12, 2.08]` (`cloudSpanY = 1.96`), swirls XZ radially by `0.045 + 0.032 * uAlertBoost`, and computes `vMoteFade = sin(moteLife * PI)`.
- **Fragment Shader** (`#include <clipping_planes_fragment>`): Circular radial soft disc (`if (dot(cxy, cxy) > 1.0) discard`) * `pow(1.0 - r2, 1.8) * vMoteFade * (0.88 + 0.28 * uAlertBoost)`.

---

## 6. Audio Identity (`audioSynthesis.js`)

| Cue Category | Revenant Synthesis Signature (`audioSynthesis.js`) |
|---|---|
| **Alert (`investigate`)** | `industrial_relay_pulse` — deep lowpass sub drop `185 → 142 Hz` (`0.16s`, filter `320 Hz`, gain `0.068`) |
| **Alert (`chase`)** | Sub-bass horn/relay blast: `215 → 96 Hz` bandpass (`390 Hz`) + `124 → 62 Hz` deep bass sine (`0.28s`) + `320 → 302 Hz` lowpass drone |
| **Footstep** | Heavy abyssal sub-thud (`55–120 Hz` impact) + dark cloth whoosh |
| **Vocal** | Deep cavernous abyssal growl (lowpass `380 Hz`, gain `0.22`) |
| **Breath** | Sub-harmonic rattling void inhale/exhale |
| **Attack Windup / Hit** | Heavy rushing shroud wind + crushing sub-bass ground impact (`40 HP` slam weight) |
| **Incap / Wake** | Deep distorted bass groan plummeting (`58 → 148 Hz` sawtooth + sub drop); menacing subterranean rumble rising on wake |
