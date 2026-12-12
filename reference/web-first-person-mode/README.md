# THE ABYSS — Web First-Person Camera Mode Reference Package

**Scope**: Complete, source-verified audit and reference extraction of the First-Person Camera Mode in the original **THE ABYSS** (`Hannankhan203/Maze-Escape`) web codebase, prepared as an implementation handoff for porting to the native **Expo SDK 58 / React Native 0.88.2 / Three.js 0.187 / expo-gl** Android client.

> **IMPORTANT BOUNDARY**: This is an **AUDIT AND REFERENCE EXTRACTION** package only. Zero production files (`src/`, `package.json`, `index.html`, etc.) were modified, refactored, or touched. Every web behavior documented below cites exact source paths, symbols, constants, and line numbers verified directly from the repository. All Android architecture and integration sections are explicitly separated as **Porting Design Recommendations**.

---

## Contents & Navigation

### Audit & Web Source Reference Documents
1. **[FIRST_PERSON_CAMERA_AUDIT.md](./FIRST_PERSON_CAMERA_AUDIT.md)**  
   Executive overview, runtime ownership chain, Three.js coordinate & Euler conventions, FOV pipeline, and summary table of critical web constants.
2. **[CAMERA_BEHAVIOUR_AND_TRANSITIONS.md](./CAMERA_BEHAVIOUR_AND_TRANSITIONS.md)**  
   Eye-level positioning, XZ lockstep vs. bounded vertical smoothing, pitch/yaw limits, wall/head clearance guards, hiding spot & arrival poses, `C`-key live switching, `0.35s` mode transition interpolation, and visibility handoff hysteresis.
3. **[PLAYER_VISIBILITY_AND_ANIMATION.md](./PLAYER_VISIBILITY_AND_ANIMATION.md)**  
   Embodied First-Person Body (`FP_EMBODIED`) vs. Full (`FULL`) presentation modes, per-mesh visibility rules, rear torso offset (`0.075m`), separated head visibility hysteresis, world-arm hiding vs. weapon rigging, stationary `40°`/`68°` body-follow deadzone, upper-spine twist/lean damping, and crouched hazard clearance.
4. **[WEAPONS_AND_EQUIPMENT_FIRST_PERSON.md](./WEAPONS_AND_EQUIPMENT_FIRST_PERSON.md)**  
   Camera-parented `FirstPersonWeaponRig` (`0.38` uniform scale), arm/flare-gun geometry reuse, ADS sight alignment and aspect-aware FOV zoom, 7-phase break-action reload (`1.65s`), center-screen raycast convergence with point-blank sweep, dynamic flashlight re-parenting, and `CenterCrosshair` state mapping.
5. **[SETTINGS_AND_PERSISTENCE_AUDIT.md](./SETTINGS_AND_PERSISTENCE_AUDIT.md)**  
   Canonical settings schema v2 (`gameplay.cameraMode`, `gameplay.thirdPersonCameraMode`, `gameplay.fieldOfView`, `gameplay.cameraShake`, `controls.mouseSensitivity`, `controls.touchLookSensitivity`, `controls.invertY`), fixed `C` keybinding, `localStorage` & Firestore (`players/{uid}/settings/preferences`) sync, and independence from run save slots.
6. **[SOURCE_FILE_DEPENDENCY_MAP.md](./SOURCE_FILE_DEPENDENCY_MAP.md)**  
   Complete dependency graph and classification of every audited web file (`DIRECT REFERENCE COPY`, `PARTIAL REFERENCE`, `ARCHITECTURAL REFERENCE ONLY`, `NOT REQUIRED`), detailing browser globals vs. pure JS/Three.js portability.

### Android Porting Specifications
7. **[ANDROID_PORTING_DESIGN.md](./ANDROID_PORTING_DESIGN.md)**  
   Target native architecture (`CameraRig`, `PlayerController`, `NativeSceneSession`), multi-touch pointer-ID gesture ownership, **explicit preservation of joystick touch-origin anchoring & sprint-to-look handoff**, sensitivity calibration, `expo-gl` portrait/landscape FOV handling, low-end mobile GPU/draw-call budgets, and AsyncStorage/Firestore persistence parity.
8. **[ANDROID_IMPLEMENTATION_HANDOFF.md](./ANDROID_IMPLEMENTATION_HANDOFF.md)**  
   Five-stage incremental implementation plan with file-by-file build targets, measurable acceptance criteria, third-person regression checklist, and risk register.

### Byte-for-Byte Web Source Copies (`src/`)
Identical, unmodified (`cmp`-verified) copies of the **15 closed, portable Three.js / pure JS** dependency-tree files:
- `src/game/three/CameraRig.js`
- `src/game/three/FirstPersonWeaponRig.js`
- `src/game/three/threeConfig.js`
- `src/game/three/buildFlareGun.js`
- `src/game/three/buildPlayer.js`
- `src/game/three/playerGeometry.js`
- `src/game/three/playerTextures.js`
- `src/game/three/geometryOptimization.js`
- `src/game/three/sharedResources.js`
- `src/game/mechanics/flareGunConfig.js`
- `src/game/mechanics/hidingConfig.js`
- `src/game/world/worldCoords.js`
- `src/game/generation/mazeConfig.js`
- `src/utils/rng.js`
- `src/components/game/centerCrosshairState.js`
