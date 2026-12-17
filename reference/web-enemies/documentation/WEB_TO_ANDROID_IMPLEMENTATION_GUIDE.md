# Web-to-Android Implementation Guide

> **Target Android Stack:**
> - **Framework:** Expo SDK ~58 + React Native `0.88` (JavaScript / JSX)
> - **JS Engine:** Hermes
> - **3D Rendering:** `three` `0.187.x` over `expo-gl` (`GLView` + `Renderer` from `expo-three` or imperative `THREE.WebGLRenderer` bound to `expo-gl` WebGL2 context)
> - **Architecture:** Imperative Three.js scene management inside a ref-held engine controller (mirroring Web's `MazeSceneEngine` -> `EnemyManager` -> `EnemyAgent`), separate from React Native UI state.

**DO NOT modify Web source files.** Use this guide alongside the extracted JS files in `/reference/web-enemies/` when implementing enemies inside the Android repository.

---

## 1. Nearly Direct JS Port Layers (Pure JS / Engine-Agnostic)

Because Android runs JavaScript on Hermes with **Three.js 0.187** (identical major version to Web's `^0.187.0`), ~75% of the enemy codebase can be ported directly as plain JS modules with minimal or zero changes:

1. **Zero-DOM Pure Logic Modules (Copy & Wire Directly):**
   - `enemyPlacement.js`, `levelProgression.js`, `placementCoexistence.js`, `placementPreferences.js`, `rng.js`
   - `pathfinder.js`, `gridCollision.js`, `propCollision.js`, `worldCoords.js`, `mazeConfig.js`
   - `flareGunConfig.js`, `flareProjectilePhysics.js`, `hidingConfig.js`
   - `EnemyManager.js` and `EnemyAgent.js` contain **zero `window` / `document` DOM calls** inside their simulation, FSM, perception, navigation, attack, or animation loops!
   - **Action on Hermes**: Ensure no reliance on missing browser globals (none exist in `EnemyAgent.js`/`EnemyManager.js`; both rely purely on standard ES2022 `Math`, `Map`, `Set`, `Array`, and Three.js math/objects).

---

## 2. Three.js 0.187 on `expo-gl` (OpenGL ES 3.0) Porting Notes

### A. Procedural Geometry & Resource Pooling (`buildEnemy.js`, `*Geometry.js`)
- `wraithGeometry.js`, `phantomGeometry.js`, `revenantGeometry.js`, `geometryOptimization.js`, and `sharedResources.js` build standard `THREE.BufferGeometry` attributes (`position`, `normal`, `color`, `aPhase`) using Three.js math only.
- **Keep `enemyGeoPool` and `enemyMatPool`** verbatim! On mobile GPUs (Adreno/Mali), reusing shared `BufferGeometry` and `MeshStandardMaterial` across up to 24 concurrent enemies at Lv51+ drastically avoids shader recompilation hitches and VBO bloat.
- **Mobile Light Budget Guard**: Web caps enemy `PointLight` instances at `maxEnemyLights = 3` (`EnemyManager.js`). On Android mid-range devices, keep `maxEnemyLights <= 2` or `3` dynamically assigned to the nearest/most threatening enemies (`CHASE`/`ATTACK` or Revenant priority), and disable `castShadow` on enemy lights (already disabled in Web).

### B. Revenant GLSL Particle Shader (`onBeforeCompile` in `expo-gl`)
- Web injects vertex & fragment chunks into `THREE.PointsMaterial` (`buildEnemy.js:366-412`) using `#include <common>`, `#include <begin_vertex>`, and `#include <clipping_planes_fragment>`.
- **Important `expo-gl` / GLES 3.0 Compatibility Checkpoints**:
  1. Ensure `gl_PointSize` and `gl_PointCoord` work under `expo-gl` WebGL2/GLES3: Three.js 0.187 `PointsMaterial` compiles cleanly on GLES 3.0, **but** confirm `sizeAttenuation: true` renders expected screen radius across high-DPI Android displays (`PixelRatio.get()`). Note: in WebGL/GLES, `gl_PointSize` uses framebuffer pixels, so if your `expo-gl` `WebGLRenderer` uses `setPixelRatio(dpr)` while passing logical points, scale `PointsMaterial.size` appropriately (`0.068 * dprScale` if sprites look tiny, or verify visual size on device!).
  2. Avoid `discard` performance cliff on tiled GPUs if frame budget tightens—though for only `128` total points per Revenant (`72 + 56`), `discard` on circle corners is negligible.
  3. **Alternative ShaderMaterial Option**: If `onBeforeCompile` shader patching exhibits any `PointsMaterial` truncation differences on a specific Android GPU driver, replace `PointsMaterial` cleanly with a dedicated `THREE.ShaderMaterial` implementing the exact `aPhase`, `uTime`, `uMotionScale`, `uAlertBoost`, `vMoteFade` math from `buildEnemy.js:371-411`.

### C. Watcher's Eye Wireframe Overlay (`renderOrder 60–62`, `depthTest: false`)
- Works natively on `expo-gl` via `THREE.WireframeGeometry` + `LineBasicMaterial({ depthTest: false, transparent: true })` and `TorusGeometry`. Verify `renderer.sortObjects = true` (Three.js default) so `renderOrder` draws overlays after maze walls.

### D. Pre-Warming Pools on Level Load
- Trigger `buildEnemy({ type, sensorLightEnabled: false })` + `disposeEnemy` once during level initialization (or first spawn) for the level's active archetypes (`resolveEnemyCompositionForLevel`), avoiding frame drops on first encounter.

---

## 3. Replacing Web Audio (`HorrorAudioEngine.js` & `audioSynthesis.js`) on React Native / Android

**Critical Platform Difference:** Web uses `AudioContext` + real-time Web Audio oscillator/filter DSP synthesis (`audioSynthesis.js`, ~9,000 lines) + `PannerNode` 3D spatialization. **React Native / Hermes has no native Web Audio API (`AudioContext`)!**

### Recommended Android Audio Strategy (Preserving Web Cue Semantics)
Keep **all scheduling, priority, cooldown, occlusion & concurrency logic** from `HorrorAudioEngine.js` (`ENEMY_AUDIO_LIMITS`, `ENEMY_AUDIO_PRIORITIES`, `computeSpatialAudioAttenuation`, sorted listener distance loop `L4108-4915`), and swap ONLY the Web Audio playback leaves (`triggerEnemy*`):

1. **Recommended Approach — Pre-Baked Deterministic WAV/PCM Assets + `expo-av` / `react-native-audio-api` (or `expo-audio`)**:
   - Because every cue in `audioSynthesis.js` (`ENEMY_ALERT_SPECS`, `ENEMY_VOCAL_SPECS`, `ENEMY_BREATH_SPECS`, `ENEMY_STUN_SPECS`, `triggerEnemyFootstep`, `triggerEnemyAttackCue`, `triggerEnemyIncapacitatedCue`) is 100% deterministic synthesis, you can run `OfflineAudioContext` once during a build-time tool pass against Web's exact functions in `audioSynthesis.js` to export crisp mono `.wav`/`.m4a` clips per archetype & cue category (`wraith_alert_chase.wav`, `phantom_footstep_1.wav`, `revenant_attack_hit.wav`, etc.)!
   - Play those clips in Android with a pooled audio player capped at `maxActiveEnemyCues = 6`, applying computed `previewAttenuation.gain` (`volume`) and stereo pan (`(right · toSource)`) derived directly from `computeSpatialAudioAttenuation()`.
   - Wait: if you adopt `react-native-audio-api` (Web Audio API C++ native module for RN), even parts of `audioSynthesis.js` can run natively on C++ audio threads—verify Expo native compatibility if using prebuilt dev clients vs managed Expo Go.

2. **Wall Occlusion & Audibility Threshold Preserved Identically**:
   - Port `computeDistanceAttenuation`, `countOccludingWalls`, and `computeSpatialAudioAttenuation` straight into JS. Continue culling any enemy cue whose `gain < 0.005` (`SPATIAL_AUDIBILITY_GAIN_THRESHOLD`).
   - Preserve all `ENEMY_AUDIO_LIMITS` cooldowns (`chaseAlertCooldownSec: 2.0`, `vocalCooldownSec: 5.5`, `maxActiveEnemyCues: 6`, etc.) and edge triggers (`tracker.lastState`, `tracker.wasStunned`, `tracker.wasIncapacitated`).

---

## 4. Performance & Hermes Runtime Best Practices

1. **Zero-Allocation Hot Loop**:
   - `EnemyAgent.js` and `EnemyManager.js` already reuse scratch vectors and preallocated arrays (`_tempVec`, `_sortedEnemiesScratch`, `attackHits`, `recoveredEnemies`). Keep this discipline in React Native so Hermes GC never pauses a chase frame.
2. **Preserve `delta` Clamping & Pause Guards**:
   - Clamp frame `delta <= 0.05–0.10s` on app foreground resume (`AppState` `'background'` -> `'active'`) so an enemy doesn't warp through walls or burn incapacitation timers during OS task switches.
3. **Preserve 34m Skeletal LOD Skip**:
   - Keep `EnemyAgent.js`'s `> 34m` articulation skip for non-chase/attack enemies.
4. **React Native HUD Decoupling**:
   - **Never** pipe raw per-frame `enemy.worldPos` into React `setState` every `requestAnimationFrame`. Instead follow Web's exact pattern: mutate `enemyManager` imperatively inside the GL frame loop, update the minimap canvas/View via mutable ref/shared value, and only notify React state on discrete events (`incapacitatedEnemies` rounded to `0.1s`, `recoveredEnemies`, `attackHits`, `flareNotice`, `hidingDenied`).

---

## 5. Parity Checklist Before Shipping Android Enemies

- [ ] Canonical types `'wraith'`, `'phantom'`, `'revenant'` & `ENEMY_BASE_CONFIG` match byte-for-byte.
- [ ] `ENEMY_PROGRESSION_SCHEDULE` introduces Revenant strictly at Level 11 and scales asymptotically with `progress = (L-1)/((L-1)+25)`.
- [ ] Phantom adds `headPivot.rotation.y` (`±1.05 rad`) to vision look yaw and checks prop occlusion (`VISION_OCCLUSION_MIN_HEIGHT = 1.25m`).
- [ ] Revenant checks vertical distance `< 1.15m` for close omni-sense, performs `0.75 m/s` windup lunge, circles on cooldown, gets `+0.65m` hiding-spot reach bonus, and cancels mid-entry hiding.
- [ ] Flare Gun swept cylinder hitboxes use heights `2.08` / `1.88` / `2.12`, non-stacking durations (`90→25s` Wraith/Phantom, `45→12s` Revenant), and 3-stage collapse poses.
- [ ] All 5 powerups (`Phantom Veil`, `Time Fragment`, `Watcher's Eye`, `Echo Pulse`, `Warding Charm`) produce exact Web behavior.
- [ ] Cloud save restoration clamps `incapacitatedEnemies` against deterministic `maze.enemies` IDs and level duration caps.
