# Dependencies and Shared Utilities

Maps every external package, internal game module, shared resource pool, and platform API required by the hiding-spot subsystem.

---

## 1. External Package Dependencies

| Package | Usage in Web Hiding System | Pure JS / Cross-Platform? |
| :--- | :--- | :--- |
| `three` (`three/addons/environments/RoomEnvironment.js` in scene engine) | Core 3D math (`Vector3`, `Matrix4`, `MathUtils`), procedural geometries (`BoxGeometry`, `CylinderGeometry`), `MeshStandardMaterial`, `LineSegments`, `Group`, ray/bounds math. | Core `three` is pure JS and runs directly in React Native + `expo-gl`! |
| `react` | HUD state/rendering (`MazeViewport3D.jsx`), hook (`useContinuousInput.js`). | Native React runtime in Expo SDK 58 (view elements move from DOM JSX to React Native `<View>` / `<Text>`). |

Zero external 3D asset loaders (`GLTFLoader`), physics engines (`cannon`/`rapier`), or image decoding libraries are required by hiding spots because **100% of hiding geometry, materials, animations, and audio cues are procedurally generated**.

---

## 2. Internal Shared Utilities & Engines

| Utility Module | Functions / Symbols Consumed by Hiding System | Coupling Notes |
| :--- | :--- | :--- |
| `src/utils/rng.js` | `createRng`, `shuffleWithRng` | Zero browser dependencies; pure seeded PRNG (`mulberry32`/hash). Directly portable. |
| `src/game/world/worldCoords.js` | `CELL_SIZE` (`3.0m`), `PLAYER_RADIUS` (`0.35m`), `gridToWorld`, `worldToGrid` | Pure math. Directly portable. |
| `src/game/world/propCollision.js` | `buildPropCollisionIndex`, `registerDynamicCollider`, `updateDynamicCollider`, `unregisterDynamicCollidersByOwner`, `hasUnobstructedPropVisionLineOfSight`, `OPEN_OR_LOW_VISION_PROP_TYPES` | Pure math/Map spatial grid. Directly portable. |
| `src/game/world/gridCollision.js` | `hasLineOfSightInMaze`, `resolveGridCollision`, `moveWithSubsteps`, `sampleTraversableObstacleHeight` | Pure grid collision math. Directly portable. |
| `src/game/generation/mazeConfig.js` & `pathfinder.js` | `CELL_TYPES`, `exploreReachableCells` | Pure maze grid & BFS. Directly portable. |
| `src/game/three/sharedResources.js` | `markSharedResource`, `isSharedResource`, `registerSharedPoolClearer`, `releaseSharedPools` | Ref-counted shared Three.js geometry/material cache across `buildHidingSpots.js` & `highContrastOutlines.js`. Directly portable. |
| `src/game/three/buildElevatorShafts.js` | `subtractCutoutRectsFromBoxes` | Pure AABB subtraction math for `floor_hatch` cutouts (`1.12m × 1.12m`). Easily separable or reusable directly. |

---

## 3. Platform-Specific Browser APIs Used Around Hiding Spots

The following browser-only APIs appear **outside** pure hiding math/Three.js construction and must be replaced cleanly on Expo SDK 58 / Android:

| Browser / DOM API | Where Used | Replacement Strategy on Expo SDK 58 / React Native |
| :--- | :--- | :--- |
| `window` / `document` pointer lock, mouse wheel, `contextmenu`, `PointerEvent` (`buttons` bitmask) | `src/game/three/viewportPointerCapture.js`, `src/hooks/useContinuousInput.js` | React Native `PanResponder` / gesture touch regions + explicit on-screen HUD **Hide / Exit** & **Flashlight** action buttons. |
| Web Audio API (`AudioContext`, `AudioBuffer`, `GainNode`, `BiquadFilterNode`, `StereoPannerNode`) | `src/game/three/HorrorAudioEngine.js`, `src/game/three/audioSynthesis.js` | Pre-rendered procedural WAV/PCM buffers or `expo-av` / `expo-audio` sound pool with distance attenuation, or Web Audio bridge if using a custom audio library. |
| HTML DOM + `maze.css` (`.maze-hiding-hud`, `.maze-hiding-vignette`, `.maze-hiding-denied-notice`) | `src/components/game/MazeViewport3D.jsx`, `src/styles/maze.css` | React Native `<View>`, `<Text>`, `Animated` / Reanimated styles, and radial vignette overlay SVG/View (`pointerEvents="none"`). |
| `window.matchMedia('(prefers-reduced-motion: reduce)')` | `src/game/three/threeConfig.js` | React Native `AccessibilityInfo.isReduceMotionEnabled()` + in-app Settings toggle. |
