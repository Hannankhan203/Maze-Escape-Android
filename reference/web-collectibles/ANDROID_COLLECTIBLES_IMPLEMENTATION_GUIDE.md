# THE ABYSS — Android Collectibles Implementation Guide

**Target Stack (Strict):**
- **Expo SDK 58** + **React Native**
- **JavaScript / JSX ONLY** (NO TypeScript `.ts`/`.tsx`, NO Kotlin/Java/native Android gameplay modules)
- **Imperative Three.js via `expo-gl`** (`GLView` + `THREE.WebGLRenderer`, NO WebView, NO React DOM, NO Vite, NO React Three Fiber)

*(Note: This workspace contains only the original web codebase; no Android files exist here yet. Use this blueprint together with the verbatim web modules in `reference/web-collectibles/source/` when building in the Expo repository.)*

---

## 1. Direct Reuse vs. Platform Adaptation Matrix

Because both the web app and the target Expo app run JavaScript/JSX + imperative Three.js, **all pure JS domain logic can be ported virtually untouched (zero DOM dependencies)** while rendering, audio, persistence, and controls adapt cleanly to React Native + `expo-gl`:

| Subsystem | Web Source Module | Porting Strategy |
|---|---|---|
| Config & Constants | `collectiblesConfig.js`, `flareGunConfig.js`, `scoring.js`, `wayfinder.js`, `levelProgression.js` | **Copy 100% verbatim.** Pure JS ES modules; zero browser/DOM globals. |
| Placement & Pathfinding | `collectiblePlacement.js`, `keycardPlacement.js`, `placementPreferences.js`, `placementCoexistence.js`, `mazeGenerator.js`, `pathfinder.js` | **Copy 100% verbatim.** Verify `rng.js` uses pure JS PRNG (no `window.crypto` dependency required during seeded placement). |
| State Reducer & Logic | `gameReducer.js`, `unsavedProgress.js` | **Copy 100% verbatim.** Beware line 69–98 (`generateFreshBaseSeed`): use `expo-crypto` (`getRandomValues`) or safe fallback (`Math.random`) if `globalThis.crypto` is absent on Hermes. |
| Swept 3D Collision Math | `collectiblePickup.js` | **Copy 100% verbatim.** Pure Three.js `Vector3` / scalar math. |
| 3D Mesh Builders & Manager | `buildCollectibles.js`, `CollectibleManager.js`, `highContrastOutlines.js` | **Reuse with `expo-gl` WebGL checks.** See Section 3 for Three.js / Hermes / OpenGL ES 3.0 precautions. |
| Minimap Fog & Logic | `minimap.js` (`createExplorationState`, `applyMinimapRevealEffects`, `resolveVisibleMinimapEnemies`, `buildMinimapSnapshot`) | **Reuse fog/visibility math verbatim.** Replace `renderMinimapCanvas(canvas)` HTML5 2D Context with **`react-native-svg`** (see Section 4). |
| Audio Feedback | `HorrorAudioEngine.js` & `audioSynthesis.js` (Web Audio API oscillators) | **Replace Web Audio synthesis** with `expo-audio` / pre-rendered `.wav`/`.m4a` SFX assets triggered from the same `handleGameEvent` switch (Section 5). |
| HUD, Hotbar, Toasts & Subtitles | `MazeViewport3D.jsx`, `AbilitiesContent.jsx`, `Minimap3D.jsx`, `AudioSubtitlesOverlay.jsx` | **Rewrite in React Native** (`View`, `Text`, `Pressable`, `react-native-svg` icons) consuming identical reducer state props (Section 6). |
| Controls & Haptics | `useContinuousInput.js`, `utils/haptics.js` | **Replace keyboard listeners** with bottom-screen touch action buttons & gesture controls; replace `navigator.vibrate` with `expo-haptics` (Section 6). |
| Local / Cloud Persistence | `cloudSaveService.js`, `cloudSaveRestoration.js` | **Reuse validation & restoration verbatim.** Replace `window.localStorage` in settings/saves with `@react-native-async-storage/async-storage` or Firebase JS SDK (`firebase/firestore`). |

---

## 2. State Architecture & Game Loop Sync (React Native + `expo-gl`)

1. **Keep Reducer State Authoritative (`useReducer(gameReducer, ...)`):**
   - Preserve exact state shape: `items`, `keycards`, `inventory`, `activeEffects`, `flareAmmo`, `maxFlareAmmo`, `chamberLoaded`, `shardsCollected`, `shardBonus`, `nonShardCollectiblesCollected`, `collectibleBonus`, `keysCollected`, `totalKeys`, `isExitLocked`, `echoPath`, `lastEvent`.
   - Maintain `INVENTORY_COLLECTIBLE_TYPES` (`11` keys) and `createInitialActiveEffects()` (`6` timers + `wardingCharmsCount`) intact so save files match cross-platform if desired.

2. **`TICK_ABILITIES` Timer & Pause Handling:**
   - On mobile, listen to React Native **`AppState`** (`'active'` vs `'background'`/`'inactive'`) in place of `document.hidden` / `window.blur` to pause the `TICK_ABILITIES` timer, freeze the `requestAnimationFrame` delta clamp (`<= 0.05s`), and reset touch movement axes.
   - Keep `skipCollectibles: true` in `SYNC_PLAYER_CELL` so swept 3D contact in `MazeSceneEngine` remains the sole pickup trigger in 3D play.

3. **Keep Mutable Ref Bridge Between `GLView` Loop and React UI:**
   - Do **not** call `setState` every frame inside `requestAnimationFrame`. Read `activeEffects`, `health`, `battery`, `flareAmmo`, and `playerWorldPos` via refs inside the `expo-gl` animation tick, and dispatch React actions (`COLLECT_ITEM`, `COLLECT_KEYCARD`, `FIRE_FLARE`, `DAMAGE_PLAYER`) only on discrete events—matching `MazeSceneEngine` + `App.jsx` identically.

---

## 3. Imperative Three.js (`expo-gl`) Rendering & Shader Precautions

1. **Spirit Lantern PointLight Shader Stability:**
   - Just like `MazeSceneEngine.js:1175–1179, 2539–2542`, **always add `_spiritLanternLight = new THREE.PointLight(0xfde68a, 0, 42, 1.3)` at scene initialization with `visible = true`, `intensity = 0`, and `castShadow = false`**.
   - Never toggle `.visible` on pickup; ramp `.intensity` over `0.38s` (`_syncSpiritLanternLighting`). On Android Adreno/Mali GPUs under `expo-gl`, changing active `NUM_POINT_LIGHTS` mid-level stalls the main JS/GL thread for shader recompilation!

2. **Shared Geometry & Material Pools (`buildCollectibles.js`):**
   - Retain `getPooledGeometry` / `getPooledMaterial` and `disposeCollectiblePools()` on scene teardown. Mobile GPUs hit OpenGL handle limits quickly if 30+ collectible meshes allocate unpooled geometries/materials per level.
   - Retain `_burstPool` (24 max) and `_echoPulsePool` (6 max) pre-allocated in `CollectibleManager.js` to eliminate GC pauses on pickup bursts.

3. **`depthTest: false` Watcher's Eye Overlay (`buildEnemy.js`):**
   - `MeshBasicMaterial` + `LineBasicMaterial` with `depthTest: false, depthWrite: false, fog: false` and `renderOrder: 60..62` works identically in Three.js under `expo-gl`. Keep `castShadow: false` and `receiveShadow: false`.
   - Note on `LineBasicMaterial` / `linewidth`: WebGL / OpenGL ES ignores `linewidth > 1`, which is already accounted for in `highContrastOutlines.js` and `watchersEye` wireframe (`EdgesGeometry`).

4. **Framerate & Animation Culling:**
   - `CollectibleManager.js` already skips bob/spin updates beyond `36m` (`maxAnimDistSq = 1296`). Preserve this on mobile for CPU savings on large Level 20+ mazes.

---

## 4. Minimap Port (`minimap.js` -> `react-native-svg`)

`minimap.js` splits cleanly into **data/visibility computation** (`buildMinimapSnapshot`, `applyMinimapRevealEffects`, `resolveVisibleMinimapEnemies`) and **2D Canvas drawing** (`renderMinimapCanvas`). In React Native (where `<canvas>` does not exist without heavy/slow WebGL-2D shims):

1. Run `applyMinimapRevealEffects(...)` and `buildMinimapSnapshot(...)` at ~10–15 Hz (or when `playerCell` / `items` / `keycards` / `activeEffects` change) using a ref-throttled snapshot emitter.
2. Pass the snapshot into a pure JSX `<MinimapSvg>` component built with **`react-native-svg`**:
   - `<Rect>` for background (`#060a11`), discovered walls (`#26354d`), paths (`#111a2b`), start outline, Energy Cell, and Exit gate (with `<Line>`/`<Circle>` for locked/unlocked state).
   - `<Polygon>` / `<Path>` for Soul Shards diamond, Health Capsule cross, Time Fragment hourglass, Watcher's Eye, Spirit Lantern, Warding Shield crest, Resonance Keycard triangle, enemy stars/hexagons, and player directional arrow.
   - `<Circle>` for Echo Path dots (`echoPath`), Spectral Compass aura (`rgba(59, 130, 246, 0.55)`), Spirit Lantern aura (`rgba(251, 191, 36, 0.55)`), Echo Pulse ring, and Wayfinder target ring.
   - **Why `react-native-svg` instead of `expo-2d-context`?** `react-native-svg` avoids competing with the main `expo-gl` WebGL context for frame time and draws crisp vector glyphs natively on Android UI threads.

---

## 5. Audio (`expo-audio`) & Haptics (`expo-haptics`) Port

1. **Audio Event Bus Compatibility:**
   - Port the `handleGameEvent(event)` deduplication pattern (`event.id === this._lastGameEventId`) into a clean JS `MobileAudioEngine.js` wrapper around **`expo-audio`** (`createAudioPlayer`).
   - Because Hermes/React Native lacks `AudioContext` oscillator graphs (`audioSynthesis.js`), pre-bake 15 short `.m4a`/`.wav` sound clips (1 per collectible type + `pickup_rejected` + `keycard_pickup` + `gate_unlocked` + `locked_exit` + `echo_pulse_blast` + `warding_absorb`) matching the musical intervals and textures documented in `COLLECTIBLES_VISUAL_REFERENCE.md` Section 5 (e.g., Health `F4-A4-C5-F5` chime, Soul Shard `D6-A6-D7` shimmer, Keycard `E5-A5-E6`, Flare Ammo metallic shell clink).
   - Map `audioSettings` (`masterVolume`, `sfxVolume`, `subtitlesEnabled`) directly onto `player.volume`.

2. **Haptics Mapping (`expo-haptics`):**
   - Replace `src/utils/haptics.js`:
     - `collectible`: `Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light)`
     - `keycard` / `gate_unlocked`: `Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)`
     - `ability`: `Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium)`
     - `warding_charm_absorbed` / `damage`: `Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy)`

---

## 6. Touch Controls & Mobile HUD Ergonomics

Replace keyboard shortcuts (`useContinuousInput.js`) with non-intrusive, ergonomic React Native HUD overlays rendered over `<GLView>`:

1. **Manual Ability Hotbar (`MANUAL_COLLECTIBLE_TYPES`):**
   - Render the **exact 4 active-slot buttons** (`Phantom Veil`, `Time Fragment`, `Watcher's Eye`, `Echo Pulse`) along the bottom-right / bottom-center safe area using `<Pressable>`.
   - Show icon SVG + numeric stack badge (`xN`) + circular or bar countdown overlay while active; disable press when `count <= 0` or while duration-locked (`phantom_veil`, `time_fragment`, `watchers_eye`), keeping `echo_pulse`'s unblocked press parity (or intentionally matching web behavior).
   - Remove desktop keyboard badge letters (`Q`, `T`, `F`, `E`) on touch-only sessions unless an external hardware keyboard is connected.

2. **Flare Gun & Wayfinder Touch Controls:**
   - Equip/Fire Flare Gun button + Reload badge (`{chamber}+{reserve}`, disabled during `1.65s` reload animation).
   - Tap on the Minimap card's `"Wayfinder ({remaining})"` pill button to trigger `computeWayfinderHint()` (3 hints/level, 5s ring/arrow).

3. **Vitals, Active Effect Pills & Notices:**
   - Top-left compact bars: Health, Stamina, Battery `%`, `Flare {ammo}/3`, and `Keys {collected}/{total}` (when `objectivesEnabled`).
   - Active effect pills (`Spirit Lantern`, `Compass`, `Phantom Veil`, `Time Slow`, `Watcher's Eye`, `Warding Shield xN`) positioned just below vitals with live `X.Xs` timer text.
   - Single-line floating toast container (`pointerEvents="none"`) enforcing web durations: `2400ms` item/ability/rejection notices, `3200ms` keycard/gate notices, `1050–1500ms` flare notices.
   - Subtitle queue container at bottom-center (`4500ms` auto-expire, max 6 lines, toggled by Accessibility → Subtitles setting).

---

## 7. Step-by-Step Android Porting Checklist

1. **Phase A — Pure Logic Drop-In**: Copy `collectiblesConfig.js`, `flareGunConfig.js`, `levelProgression.js`, `scoring.js`, `wayfinder.js`, `minimap.js` (non-canvas exports), `keycardPlacement.js`, `collectiblePlacement.js`, `mazeGenerator.js`, `collectiblePickup.js`, `gameReducer.js`, `cloudSaveRestoration.js`, `unsavedProgress.js` into `src/game/` inside the Expo repo. Verify Babel/Metro imports (`import * as THREE from 'three'`) resolve cleanly.
2. **Phase B — 3D Engine & `expo-gl`**: Port `buildCollectibles.js` and `CollectibleManager.js`. Add `_spiritLanternLight` at startup, wire `collectibleManager.update()` + swept `findPhysicalPickups()`, wire `buildEnemy.js` Watcher's Eye overlay and Time Fragment tint, and wire `applyEchoPulse()`.
3. **Phase C — RN HUD, Minimap SVG & Touch Controls**: Implement `<MinimapSvg>`, `<VitalsHud>`, `<ActiveEffectsBar>`, `<ManualAbilitiesBar>`, `<WayfinderButton>`, `<ToastBanner>`, `<SubtitlesOverlay>`, and `<AbilitiesModal>` in React Native JSX.
4. **Phase D — Audio, Haptics & Persistence**: Bundle procedural SFX `.m4a`/`.wav` cues via `expo-audio`, hook `expo-haptics`, and connect `cloudSaveService` / `AsyncStorage` + `AppState` pause lifecycle.
5. **Phase E — Cross-Verify Parity**: Confirm seeded maze + item coordinates + `STANDARD_SCORE_WEIGHTS` (`125`/`100`/`300`) + all 13 pickup colliders & durations match the web reference identically.
