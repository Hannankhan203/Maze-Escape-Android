# Enemy Audio, Visual Rendering & Shader Specification

> **Primary Source Files:** `src/game/three/buildEnemy.js`, `src/game/three/wraithGeometry.js`, `src/game/three/phantomGeometry.js`, `src/game/three/revenantGeometry.js`, `src/game/three/geometryOptimization.js`, `src/game/three/sharedResources.js`, `src/game/three/HorrorAudioEngine.js`, `src/game/three/audioSynthesis.js`, `src/game/three/EnemyAgent.js`

---

## 1. Procedural 3D Rendering & GPU Resource Pooling (`buildEnemy.js`)

THE ABYSS ships **zero external 3D model, texture, or audio asset files** for enemies. Every enemy mesh, joint rig, vertex-color shading gradient, GLSL shader particle cloud, and sound wave is synthesized at runtime.

### GPU Pooling Strategy (`buildEnemy.js:114-154`, `sharedResources.js`)
- **`enemyGeoPool`** (`Map<string, THREE.BufferGeometry>`): Caches every baked procedural BufferGeometry per archetype (`wraith:torsoSkin`, `phantom:headFlesh`, `revenant:particlesInner`, etc.) tagged with `markSharedResource()`.
- **`enemyMatPool`** (`Map<string, THREE.Material>`): Shares static PBR materials (`chassis`, `plating`, `shared:joints`, `spines`, Wraith `hardware`).
- **Per-Instance Resources** (created fresh per enemy and disposed inside `disposeEnemy(enemyGroup)`):
  1. `mats.sensor`: `THREE.MeshStandardMaterial` for ocular glow/color state tinting.
  2. `sensorLight`: `THREE.PointLight` (intensity `2.2–2.6`, decay `2`, capped at `maxEnemyLights = 3` per maze in `EnemyManager`).
  3. **Revenant Only**: `mats.hardware` (`THREE.PointsMaterial` with `onBeforeCompile` shader + `userData.particleUniforms`).
  4. **Watcher's Eye Overlay Rig**: `watchersEyeGroup` containing purple wireframe body cage (`0xa855f7`, `opacity: 0.72`, `depthTest: false`, `renderOrder: 60`), skull silhouette (`0xf0abfc`, `renderOrder: 61`), and floating gold threat ring halo (`0xfde047` torus @ `y = 2.38`, `renderOrder: 62`).

---

## 2. Archetype Visual Presets & Status Color Overrides

### Base Visual Presets (`ENEMY_VISUAL_PRESETS`, `buildEnemy.js:55-98`)

| Preset Key | Wraith | Phantom | Revenant |
|---|---|---|---|
| Scale `(X, Y, Z)` | `(1.0, 1.0, 1.0)` | `(0.90, 0.93, 0.95)` | `(1.12, 1.18, 1.12)` |
| `chassis` | `0x10141c` | `0x2c2722` | `0x0b0912` |
| `plating` | `0x9ab0c4` | `0x7b8072` (via vertexColors) | `0x1a1529` (0.48 alpha) |
| `spines` | `0x1a2230` (0.72 alpha) | `0x1d1a18` | `0x2d2444` (0.36 alpha) |
| `hardware` | `0x7a96ad` (0.42 alpha mist) | shares `chassis` | Custom GLSL PointsMaterial (`0.78` alpha) |
| `sensorNormal` | `0x7dd3fc` (Ice Cyan) | `0x14b8a6` (Muted Teal) | `0xf97316` (Ember Orange) |
| `sensorAlert` | `0xa5f3fc` (Bright Cyan) | `0xfacc15` (Alert Yellow) | `0xfb923c` (Bright Amber) |
| `sensorChase` | `0xf43f5e` (Rose Red) | `0xf43f5e` (Rose Red) | `0xff1e00` (Molten Crimson) |
| `lightDistance` | `8.5` m | `10.0` m | `8.0` m |
| `lightIntensity` | `2.2` | `2.4` | `2.6` |

### Dynamic Status Tinting (`updateEnemyVisualState`, `buildEnemy.js:1476-1593`)

1. **`INCAPACITATED`**: Sensor & light drop to burnt dim brown (`0x5c3624`, light intensity `0.08`, emissive `0.15`), Revenant `uMotionScale` slows to `0.25`.
2. **Echo Pulse Stun (`isStunned`)**: Overrides eyes/light to cyan (`0x38bdf8`, light intensity `0.25`, emissive `0.45`), freezes Revenant shader swirl (`uMotionScale = 0.0`).
3. **Standard States**:
   - `ATTACK`: `#ff0033`, light intensity `3.6`, emissive `1.8`, Revenant `uAlertBoost = 1.0`.
   - `CHASE`: `preset.sensorChase`, light intensity `lightIntensity * 1.35`, emissive `1.4`, Revenant `uAlertBoost = 1.0`.
   - `INVESTIGATE` / `SEARCH`: `preset.sensorAlert`, light intensity `lightIntensity * 1.05`, Revenant `uAlertBoost = 0.45`.
   - `PATROL` / `IDLE`: `preset.sensorNormal`, base light intensity, Revenant `uAlertBoost = 0.0`.
4. **Time Fragment Temporal Frost (`isTimeSlowed`)**: Lerps active ocular & light colors `0.28–0.32` toward temporal cyan (`0x67e8f9`), scales light intensity by `0.78x`, and slows shader drift to `uMotionScale = 0.25`.
5. **LOD Performance Culling (`EnemyAgent.js:6595-6630`)**: Agents beyond `34.0m` from player in non-critical states (`IDLE`/`PATROL`/`INVESTIGATE`/`SEARCH`) skip per-frame skeletal bone articulation updates while maintaining position and perception.

---

## 3. Revenant GLSL Shader Details (`buildEnemy.js:350-412` & `revenantGeometry.js:885-931`)

- Two `THREE.Points` clouds (`particlesInner`: 72 vertices, `particlesOuter`: 56 vertices) carry custom attribute `float aPhase` (`[0, 1)`) and vertex `color` gradients (`0x5c3d99` → `0xb59dff`).
- Injected via `PointsMaterial.onBeforeCompile`:
  - **Vertex Injection (`#include <begin_vertex>`)**:
    ```glsl
    float moteSpeed = (0.18 + uAlertBoost * 0.14) * max(0.2, uMotionScale);
    float moteLife = fract(aPhase + uTime * moteSpeed);
    float cloudMinY = 0.12;
    float cloudSpanY = 1.96;
    float targetY = mod(position.y - cloudMinY + moteLife * cloudSpanY, cloudSpanY) + cloudMinY;
    float swirlAngle = moteLife * 6.2831853 + aPhase * 6.2831853;
    float swirlRadius = (0.045 + 0.032 * uAlertBoost) * uMotionScale;
    transformed.y = targetY;
    transformed.x += cos(swirlAngle) * swirlRadius;
    transformed.z += sin(swirlAngle) * swirlRadius;
    vMoteFade = sin(moteLife * 3.14159265);
    ```
  - **Fragment Injection (`#include <clipping_planes_fragment>`)**:
    ```glsl
    vec2 cxy = 2.0 * gl_PointCoord - 1.0;
    float r2 = dot(cxy, cxy);
    if (r2 > 1.0) discard;
    diffuseColor.a *= pow(1.0 - r2, 1.8) * vMoteFade * (0.88 + 0.28 * uAlertBoost);
    ```

---

## 4. Enemy Spatial Audio Pipeline (`HorrorAudioEngine.js` & `audioSynthesis.js`)

### Distance, Wall Occlusion & Panner Routing (`HorrorAudioEngine.js:328-518`)
- Evaluates `computeSpatialAudioAttenuation(sourcePos, listenerPos, maze, spatialOptions)`:
  - Distance attenuation with configurable `refDistance` (`~2.0m`), `maxDistance` (`16–24m`), and `rolloff` (`1.3–1.35`).
  - Wall-counting raycast (`countOccludingWalls`) applies lowpass muffling & gain reduction through intervening maze walls.
  - Skips Web Audio node creation entirely when computed `gain < SPATIAL_AUDIBILITY_GAIN_THRESHOLD` (`0.005`), saving audio voices on distant enemies.
- Routes surviving cues through Web Audio `PannerNode` (when `this.spatialAudio` is true) into dedicated sub-buses (`enemyVocalGain`, `enemyAttackGain`, `effectsGain`) + algorithmic `reverb` send.

### Concurrency Caps, Per-Category Cooldowns & Priority Eviction (`HorrorAudioEngine.js:100-116` & `4670-4915`)

| Concurrency Bucket | Category IDs | Priority | Bucket Cap | Cooldown | Max Distance |
|---|---|---|---|---|---|
| `footstep` | `FOOTSTEP` | `1` | `3` | Step interval (`0.36s` chase / `0.62s` walk) | `16–18` m |
| `breath` | `BREATH` | `2` | `2` | `3.5s` (`0.65x` chase, `1.35x` calm) | `14–16` m |
| `vocal` | `VOCAL` | `3` | `1` | `5.5s` (`0.55x` chase, `1.10x` calm) | `18–20` m |
| `stun` | `STUN`, `STUN_RECOVERY` | `4–5` | `3` | `0.25s` | `18–20` m |
| `alert` | `ALERT_INVESTIGATE`, `ALERT_CHASE` | `4–5` | `2` | `2.4s` inv / `2.0s` chase | `18` / `24` m |
| `attack` | `ATTACK_WINDUP`, `ATTACK_HIT` | `4–5` | `2` | `0.4s` windup | `16` m |
| `incap` | `INCAPACITATED`, `INCAP_RECOVERY` | `5–6` | `3` | Edge-triggered | `20` m |

- **Global Cap**: `maxActiveEnemyCues = 6`.
- Enemies are sorted nearest-to-listener first (`L4126-4132`). If a bucket or the global pool is full, `_evictLowestPriorityEnemyCue` steals a voice **only** if `incomingPriority > victim.priority` or `(equal priority && incomingGain > victim.gain + 0.02)`.

### Explicit Audio Events & Adaptive Music Triggers
- `onHidingDenied(reason, worldPos)` (`L2895`): Triggered when player tries entering a hiding spot while spotted or canceled mid-entry by Revenant.
- `onFlareImpact(worldPos, hitEnemy, enemyType)` (`L3056`): Sharp impact transient differentiated by `hitEnemy` (`410→92 Hz` sawtooth vs `210→68 Hz` triangle).
- `onEnemyIncapacitated(enemyType, worldPos, enemyId)` / `onEnemyRecovered(...)` (`L3083-3140`): Plays archetype-specific collapse & wake cues (`triggerEnemyIncapacitatedCue`).
- **Music Mood Escalation (`L4654-4660`)**: Any enemy in `CHASE` or `ATTACK` switches `MusicLayer` to `MUSIC_MOODS.CHASE`; any in `INVESTIGATE` or `SEARCH` switches to `MUSIC_MOODS.TENSION`; otherwise `MUSIC_MOODS.AMBIENT`.
