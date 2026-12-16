# THE ABYSS Android Portability Matrix & Integration Guide

This matrix maps every audited Web Sandbox Mode module to its recommended **Android (Kotlin + Jetpack Compose + Filament/SceneView + Coroutines)** counterpart, alongside **non-negotiable parity rules** and **platform-specific traps**.

---

## 1. Module-by-Module Translation Matrix

| Web Module (`reference/web-sandbox-mode/...`) | Core Responsibility | Android Target Counterpart | Porting Complexity |
| :--- | :--- | :--- | :--- |
| `src/game/sandbox/sandboxAccess.js` | Dev access gate (7-tap gesture, passcode, session flag) & prod safety | Compose `MainMenuScreen` 7-tap gesture + `BuildConfig.DEBUG` / `SandboxGateRepository` | Low |
| `src/game/sandbox/sandboxConfig.js` | Schema v1 (5 categories, 56 items), 11 presets, caps, JSON export/import | Kotlin `@Serializable` data classes (`kotlinx.serialization`) + `DataStore<Preferences>` | Medium |
| `src/game/sandbox/sandboxSession.js` | Normalizes config -> `SandboxRuntimePayload` | Pure Kotlin mapper (`SandboxSessionFactory.kt`) | Low |
| `src/game/sandbox/sandboxTopology.js` | Preview topology metadata & cell classification (for manual grid editor) | Pure Kotlin (`SandboxTopology.kt`) — 1:1 math port | Low |
| `src/game/sandbox/sandboxDiagnostics.js` | Live entity extraction, 7 rule checks, comparison table, navigable failures | Kotlin `SandboxDiagnosticsEngine.kt` inspecting ECS/Entity managers + maze report | Medium |
| `src/components/sandbox/DeveloperSandboxView.jsx` | Config UI, presets, seed input, quantity sliders, placement preferences | Jetpack Compose `DeveloperSandboxScreen.kt` (Material 3 / Abyss theme) | Medium |
| `src/components/sandbox/ManualGridEditorModal.jsx` | Interactive 2D maze grid canvas to pin/delete manual entity placements | Compose `Canvas` + zoom/pan/tap grid editor (`ManualGridEditorDialog.kt`) | Medium–High |
| `src/components/sandbox/SandboxDiagnosticsModal.jsx` | Runtime verification report modal, filters, deep-link to Manual Editor | Compose `SandboxDiagnosticsDialog.kt` | Medium |
| `src/utils/rng.js` | Deterministic FNV-1a (`hashSeed`) + `Mulberry32` PRNG | Pure Kotlin using **explicit 32-bit unsigned (`UInt` / `Long` bitmasking `0xFFFFFFFFL`)** | **HIGH (Critical)** |
| `src/game/generation/*` (12 files) | Maze carving, braiding, pathfinder, coexistence, keycard/hazard/collectible/hiding/enemy/prop placement | Pure Kotlin domain package (`com.theabyss.game.generation.*`) | Medium (1:1 logic) |
| `src/game/mechanics/*` (12 files) | Collectibles, flare gun, flare physics, hiding rules, level progression, minimap, movement, scoring, wayfinder, runTimer | Pure Kotlin domain package (`com.theabyss.game.mechanics.*`) | Low–Medium (1:1 math) |
| `src/game/world/*` (3 files) | `CELL_SIZE=4`, `PLAYER_RADIUS=0.75`, AABB + OBB/circle collision & C1 step-over | Pure Kotlin `com.theabyss.game.world.*` (`Float` precision matching) | Low–Medium |
| `src/game/three/EnemyManager.js` & `EnemyAgent.js` | Enemy pool, `fallbackCount = 0`, 3 archetype AI FSMs, LOS, incapacitation | Android `EnemyManager` + `EnemyAgent` + Filament renderables | High |
| `src/game/three/HidingSpotManager.js` & `HidingSpotAgent.js` | 8 hiding types, occupy/exit/compromise state, threat denial, camera poses | Android `HidingSpotManager` + spot controllers | Medium–High |
| `src/game/three/HazardManager.js` & `collectibleManager.js` | Hazard triggers, aftermath colliders, collectible spin/bob & pickup checks | Android `HazardManager` & `CollectibleManager` | Medium–High |
| `src/game/three/HorrorDirector.js` | Event scheduler (`light_flicker`, `blackout`, silhouettes), `setLightEffectsSuppressed()` | Kotlin `HorrorDirector.kt` hooked into Filament `IndirectLight` / `LightManager` | Medium |
| `src/game/three/MazeSceneEngine.js` (excerpts) | 3D scene mounting, player loop, Dev Brightness Override, disposal | Android Filament `MazeSceneController.kt` | High |
| `src/game/three/HorrorAudioEngine.js` | Web Audio procedural synth beds, spatial attenuation, jumpscares | Android **`SoundPool` / Oboe / ExoPlayer** + spatial panning (`AudioTrack` / Oboe for continuous beds) | **HIGH** |
| `src/utils/deviceSupport.js` & `haptics.js` | Desktop-only touch lockout & browser `navigator.vibrate` | **Invert/Drop `deviceSupport.js`**; replace `haptics.js` with Android `VibratorManager` / `VibrationEffect` | Low |

---

## 2. Critical Porting Traps & Parity Requirements

### Trap 1 — Zero-Enemy Guarantee Must Not Be Broken
- Web campaign helpers default `fallbackCount` to `>= 1`. In Sandbox, **zero enemies is a primary testing use case** (e.g., inspecting maze architecture or hazard colliders safely).
- Ensure Android's `EnemyPlacement` / `EnemyManager` checks `enemyConfig.allowEmpty == true` (or `isSandbox && placements.isEmpty()`) and spawns **0** enemies instead of falling back to a default Wraith.

### Trap 2 — Cross-Platform Deterministic Seed Parity (JavaScript vs Kotlin)
- Web uses JSON config v1 export/import with pinned integer/string `seed` values.
- Kotlin `Int` is **signed 32-bit** and standard `>>>` / `*` behaves subtly differently from JS IEEE-754 doubles during `Math.imul` unless masked properly!
- **Rule:** Port `src/utils/rng.js` using Kotlin **`UInt` or `Long` with `& 0xFFFFFFFFL`** for FNV-1a (`hashSeed`) and `Mulberry32`, matching JS `Math.imul` wrap-around bit-for-bit, so exporting a Sandbox `.json` config from Web and importing it into Android produces the **exact same maze, corridors, and placements**.

### Trap 3 — Touch Lockout (`deviceSupport.js`) & Input Model
- **Do NOT port `src/utils/deviceSupport.js` blocking logic!** Web Sandbox rejects touch devices via `TouchUnsupportedScreen.jsx`.
- On Android, replace desktop Pointer Lock + `WASD`/Mouse look with:
  - Virtual dual thumbsticks (left movement + sprint threshold, right look-drag) + touch buttons (`Flashlight`, `Fire Flare`, `Reload`, `Hide/Interact`, `Wayfinder`, `Q/T/F/E` quick slots), plus optional external Gamepad / Keyboard+Mouse support.
  - Keep `haptics.js` semantics by mapping durations (`light`, `damage`, `warning`, `pulse`) to Android `VibrationEffect.createWaveform` / `createOneShot`.

### Trap 4 — Coordinate System & Yaw Convention
- Web Three.js uses `+X` East (cols), `+Z` South (rows), `+Y` Up (`0` floor, `3` ceiling), with `yaw = 0` facing **North (`-Z`)** and forward vector `(-sin(yaw), -cos(yaw))`.
- Filament/SceneView uses the exact same right-handed Y-up coordinate frame (`-Z` forward at `yaw = 0`), making `worldCoords.js`, `gridCollision.js`, `wayfinder.js`, `minimap.js`, and `flareProjectilePhysics.js` directly portable without axis handedness swaps.

### Trap 5 — Dev Brightness Override & Light Suppression Order
- Do not merely increase camera exposure on Android without calling `horrorDirector.setLightEffectsSuppressed(true)`!
- Otherwise `HorrorDirector` background events (`light_flicker` / `blackout`) will overwrite your Filament `LightManager` / `IndirectLight` intensities on the next frame. Also gate Dev Brightness in Android with `!BuildConfig.RELEASE` (or explicit debug/dev build config) matching `!isProductionEnvironment()`.

### Trap 6 — Cloud Save Quarantine (`Firestore`)
- Mirror the 6-layer exclusion: Sandbox sessions on Android must NEVER write to Firebase Firestore save slots or campaign leaderboards (`gameMode == "sandbox"`, `isSandbox == true`), even if the user is signed into Firebase Auth. Keep Sandbox config solely in local `DataStore` / app-private JSON files (`the-abyss-dev-sandbox-v1.json`).

### Trap 7 — Unused `customConfig` Field
- `sandboxConfig.js` parses, preserves, and re-exports `config.customConfig` (`null` or plain object), even though the current Web runtime never reads it. Preserve it in Android's JSON serializer/deserializer (`Json { ignoreUnknownKeys = true }`) for full v1 schema backward/forward compatibility.
