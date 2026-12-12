# THE ABYSS — Source File Dependency Map & Extraction Index

This document indexes all **70 byte-for-byte extracted files** inside `./src/`, maps runtime data flow across layers, and classifies each module for portability to **THE ABYSS Android** (React Native + Expo SDK 58 + Three.js `0.187.0` + `expo-gl`).

---

## 1. End-to-End Runtime Dependency Flow

```
  [Browser DOM / Pointer Lock / Keyboard]
       │
       ├──► src/hooks/useContinuousInput.js ───► inputRef.current { forward, strafe, sprint }
       ├──► src/game/three/viewportPointerCapture.js ───► onLook(yawDelta, pitchDelta), onPrimaryAction(), onRightDown/Up()
       └──► src/App.jsx + src/components/game/MazeViewport3D.jsx (discrete keys: 1/2/R/L/H/Q/T/F/E/C/V/P)
                     │
                     ▼
        src/game/three/MazeSceneEngine.js (Unified Simulation Loop: stepFrame -> stepMovement)
            ├──► src/game/three/CameraRig.js (FP/TP/FreeLook basis, spring-arm collision, ADS FOV)
            ├──► src/game/world/gridCollision.js + propCollision.js (Wall & OBB iterative solver)
            ├──► src/game/three/CollectibleManager.js + collectiblePickup.js (Swept 3D capsule pickup)
            ├──► src/game/three/HazardManager.js + HazardAgent.js + 10 *Controller.js
            ├──► src/game/three/HidingSpotManager.js + HidingSpotAgent.js + 8 *HidingController.js
            ├──► src/game/three/PlayerAnimator.js + buildPlayer.js + playerVocalSystem.js
            ├──► src/game/three/FirstPersonWeaponRig.js + buildFlareGun.js + flareProjectilePhysics.js
            └──► src/game/engine/gameReducer.js (Abilities, health/ammo/keycards/level progression)
```

---

## 2. Complete Inventory of All 70 Extracted Reference Files

### Layer 1: Browser Shell, Input & HUD Adapters (Replace with RN/Touch Adapters on Android)

| Reference Path | Responsibility | Android Reuse Strategy |
| :--- | :--- | :--- |
| `src/App.jsx` | Root lifecycle, hardware touch gate, `P` pause listener, ability/level dispatchers | **Replace / Port Logic**: Extract dispatch patterns (`USE_PHANTOM_VEIL`, `SYNC_PLAYER_CELL`, etc.) into RN game screen |
| `src/hooks/useContinuousInput.js` | `KeyW/A/S/D` + `Arrow*` + `Shift` -> normalized `{ forward, strafe, sprint }` ref | **Replace**: Swap for virtual thumbstick + sprint lock ref emitting identical `{ forward, strafe, sprint }` object |
| `src/game/three/viewportPointerCapture.js` | Pointer Lock acquisition, mouse drag fallback, touch drag math (`sensitivity * 0.0022`) | **Replace / Port Formula**: Port sensitivity clamping & scaling formula into RN `PanResponder` / `GestureDetector` look pad |
| `src/game/three/fullscreenController.js` | Browser Fullscreen API + `Escape` hint toast + legacy touch mode helper | **Reference Only** (Android runs fullscreen natively via Expo StatusBar/NavigationBar) |
| `src/utils/deviceSupport.js` | Desktop vs Touch capability hardware detection | **Omit on Android** (Android app is natively touch-first) |
| `src/utils/persistence.js` | Settings normalization (`DEFAULT_KEY_BINDINGS`, `touchControls`, `touchLookSensitivity`, camera prefs) | **Port Defaults & Config Schema**: Swap `localStorage` for `AsyncStorage` / `expo-secure-store` |
| `src/components/settings/settingsConfig.js` | Settings schema & slider/option ranges (`mouseSensitivity`, `fov`, `thirdPersonCameraMode`, `cameraDistance`) | **Port Schema** |
| `src/components/gate/TouchUnsupportedScreen.jsx` | Desktop-only blocker screen | **Omit on Android** |
| `src/components/game/MazeViewport3D.jsx` | React-to-`MazeSceneEngine` bridge, keydown router, HUD ref sync, prompt banners | **Split & Port**: Retain ref sync & arbitration logic; swap DOM elements/events for RN `GLView` + HUD overlay |
| `src/components/game/CenterCrosshair.jsx` | Visual crosshair DOM SVG/CSS states | **Port to RN Animated/SVG View** |
| `src/components/game/Minimap3D.jsx` | HUD minimap canvas container + Wayfinder (`H`) trigger & 6s banner state | **Port to RN `react-native-svg` or `Skia` / Canvas**, keep `wayfinder.js` & `minimap.js` logic |
| `src/components/game/HowToPlayContent.jsx` | Help copy (audit note: contains historical `R` vs `Shift` doc discrepancy) | **Reference for UI Copy Audit** |
| `src/components/game/AbilitiesContent.jsx` | Ability cards copy (audit note: Echo Reveal is auto-triggered on pickup) | **Reference for UI Copy Audit** |

### Layer 2: Pure JS Simulation, State & Math Modules (**Directly Reusable 1:1 on Android!**)

| Reference Path | Responsibility |
| :--- | :--- |
| `src/components/game/centerCrosshairState.js` | Pure priority resolver for reticle states (`INVALID`, `CARRYING`, `HANDLING`, `RELOADING`, `NEEDS_RELOAD`, `AIMING`, `READY`, prompts, `NORMAL`) |
| `src/game/engine/gameReducer.js` | Pure game state reducer (ammo, stamina/health, 4 triggered abilities, immediate pickups, keycards, pause, level completion) |
| `src/game/engine/levelArrivalSequence.js` | Arrival banner/fade lockout choreography |
| `src/game/engine/elevatorLevelTransition.js` | Inter-level elevator shaft transition timing |
| `src/game/engine/spawnSequenceStages.js` | Spawn/Extraction enum stages |
| `src/game/mechanics/movement.js` | Tile-level helpers & legacy `WALL_PASS` resolution helper |
| `src/game/mechanics/powerups.js` | Timed ability durations & default active-effect state |
| `src/game/mechanics/flareGunConfig.js` | Weapon slots/states, timings (`0.22s` draw, `0.18s` holster, `1.65s` reload, `0.70` commit, FOV `-8°`, ADS `0.68x`), reload timeline |
| `src/game/mechanics/flareProjectilePhysics.js` | Pure swept ballistic gravity/bounce physics for flare projectiles (`36 m/s`, `4.2 m/s²`, `0.12m` radius) |
| `src/game/mechanics/hidingConfig.js` | Canonical config & spot offset transforms for all 8 hiding spot types |
| `src/game/mechanics/collectiblesConfig.js` | Item definitions, durations, scoring & pickup metadata |
| `src/game/mechanics/wayfinder.js` | BFS shortest-path router toward active keycards or exit + relative bearing (`forward/left/right/behind`) |
| `src/game/mechanics/minimap.js` | Fog-of-war exploration state & progressive corridor ray reveal (note: separate drawing backend from `HTMLCanvasElement`) |
| `src/game/mechanics/gridBounds.js` | `isWithinBounds()` safety helper |
| `src/game/mechanics/levelProgression.js` | Level hazard & difficulty scaling |
| `src/game/generation/mazeConfig.js` | `CELL_TYPES` & grid constraint constants |
| `src/game/generation/hazardTypes.js` | Canonical `HAZARD_TYPES` & `WALL_COLLAPSE_CONSTANTS` |
| `src/game/world/worldCoords.js` | `CELL_SIZE = 4.0`, `WALL_HEIGHT = 3.0`, `PLAYER_RADIUS = 0.75`, `gridToWorld`, `worldToGrid` |
| `src/game/world/gridCollision.js` | `moveWithSubsteps`, `resolveGridCollision`, `hasLineOfSightInMaze`, locked exit gate collision |
| `src/game/world/propCollision.js` | Circle / AABB / OBB solid & traversable prop collision + LOS check |
| `src/game/three/threeConfig.js` | Graphics/performance presets (`qualityPreset`, shadow settings) |
| `src/game/three/hazardProximity.js` | Spatial danger & trigger zone tests for all 10 hazard geometries |
| `src/game/three/collectiblePickup.js` | Exact 3D continuous swept capsule (`PLAYER_RADIUS = 0.75`, `height = 1.80`) vs collectible collider CCD |

### Layer 3: Three.js Simulation, Rigging & Controllers (**Portable to `expo-gl` + Three.js `0.187.0`**)

| Reference Path | Notes for Android (`expo-gl`) |
| :--- | :--- |
| `src/game/three/MazeSceneEngine.js` | **Core Engine (`12,475` lines)**: Strip/swap `window`, `document.createElement('canvas')`, `requestAnimationFrame` if needed -> keep `stepFrame`, `stepMovement`, `handlePrimaryAction`, `handleSecondaryAction`, `applyLookDelta`, weapons & controllers intact |
| `src/game/three/CameraRig.js` | **100% Pure Three.js math**: FP, TP `character-follow` / `free-look`, `close/medium/far`, ADS FOV, wall pull-in |
| `src/game/three/buildPlayer.js`, `playerGeometry.js`, `playerTextures.js` | Procedural character rig; replace HTML `CanvasTexture` helpers in `playerTextures.js` with `DataTexture` / raw `Uint8Array` if needed by `expo-gl` |
| `src/game/three/PlayerAnimator.js` | **100% Pure Three.js math**: Locomotion, analytical `computeBootMinRelY` grounding, FP lean calibration, weapon poses, 18 override channels |
| `src/game/three/playerVocalSystem.js` | Web Audio API synthesis -> swap AudioContext with `expo-av` / `react-native-audio-api` or pre-rendered SFX cues |
| `src/game/three/FirstPersonWeaponRig.js`, `buildFlareGun.js` | **Pure Three.js**: Drives FP viewmodel sway/bob/ADS/7-phase reload + TP mounted flare gun |
| `src/game/three/ElevatorExitSequence.js`, `ElevatorExtractionSequence.js` | **Pure JS**: Scripted start & exit elevator animations/timelines |
| `src/game/three/CollectibleManager.js` | **Pure Three.js**: Spawns, bobs, magnetizes (Spectral Compass), pulses (Echo Pulse), and runs `findPhysicalPickups` |
| `src/game/three/HidingSpotManager.js`, `HidingSpotAgent.js` | **Pure Three.js**: Threat validation, exposure leak, prompt ranking for 8 hiding spot types |
| `src/game/three/*HidingController.js` (**8 files**) | `MetalCupboard`, `ElevatedPlatform`, `PipeCrawlspace`, `Machinery`, `WallAlcove`, `HeavyCurtains`, `FloorHatch`, `StorageShelves` |
| `src/game/three/HazardManager.js`, `HazardAgent.js` | **Pure Three.js**: Lifecycle, aftermath colliders, interaction routing, surge slowdown |
| `src/game/three/*Controller.js` (**10 hazard/aftermath files**) | `CeilingRubble`, `RottenFurniture`, `FallingPipes`, `SteamRepair`, `ElectricalWiring`, `FloorGrate`, `WallCollapse`, `FallingWaterTank`, `FallingSuspendedMachinery`, `FallingVentilationDuct` |
