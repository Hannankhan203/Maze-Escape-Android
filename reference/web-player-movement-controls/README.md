# THE ABYSS — Player Movement, Controls, Weapons, Animation & Camera Audit Handoff

## Overview

This directory is the **authoritative, read-only reference extraction and technical audit** of the original **THE ABYSS** (`Maze-Escape`) web codebase, focused exclusively on player input, locomotion, collision physics, character rigging and procedural animation, weapons/equipment, world interactions, player/camera state coupling, and the architecture required to implement native mobile controls in **THE ABYSS Android** (React Native + Expo SDK 58 + Three.js `0.187.0` + `expo-gl`).

All 70 source files inside `./src/` were copied **byte-for-byte** from the authoritative web repository without modification.

---

## Key Audit Takeaways

1. **Zero-Latency Crisp Physics + Layered Visual Smoothing**:
   - Planar translation (`MazeSceneEngine.stepMovement`) has **no inertia/acceleration ramp** (`speed * delta`); all stopping/blending smoothness lives in `PlayerAnimator` (`stateBlendRate`, `stopDampRate`), `CameraRig` (`positionSmoothing`, `rotationSmoothing`), and `FirstPersonWeaponRig` (spring-damped recoil/sway/bob).
   - Diagonal movement is normalized to unit length (`max = 1.0`) both in `useContinuousInput.js` and again in `MazeSceneEngine.stepMovement`.
2. **Coordinate & Angular System (`THREE.Object3D` Right-Handed)**:
   - `CELL_SIZE = 4.0m`, `WALL_HEIGHT = 3.0m`, `PLAYER_RADIUS = 0.75m`, `PLAYER_CAPSULE_HEIGHT = 1.80m`.
   - `+X` = East (`col + 1`), `+Z` = South (`row + 1`), `+Y` = Up.
   - `yaw = 0` faces `-Z` (North). Forward vector is `(-Math.sin(yaw), 0, -Math.cos(yaw))`; Right vector is `(Math.cos(yaw), 0, -Math.sin(yaw))`.
3. **Camera-Relative Steering With Dual Third-Person Modes**:
   - In `FIRST_PERSON` (`fp_embodied`) and `THIRD_PERSON` (`character-follow`), movement uses look/character yaw, and mouse/touch horizontal rotation turns the character immediately.
   - In `THIRD_PERSON` (`free-look`), horizontal input orbits camera `orbitYaw` independently of character facing while WASD translates along `cameraYaw` and slerps character yaw smoothly toward travel direction (`freeLookTurnSpeed = 14 rad/s`), except during heavy Rotten Furniture handling (rotation locks toward the shelf).
4. **Action Arbitration & Conflict Safety**:
   - Left-click / `E` interaction uses a strict priority pipeline (`MazeSceneEngine.handlePrimaryAction`): Rubble > Furniture > Pipes (crosshair raycast then proximity fallback) > Exit Door extraction > 7 Single-Spot Hazards > 8 Hiding Spots (with threat denial / mid-entry Revenant abort).
   - Right-click (`handleSecondaryAction`) cleanly exits hiding spots (selecting `fast` vs `cautious` exit dynamically based on enemy proximity/LOS) or releases carried rubble, grabbed furniture, or gripped pipes.
   - Weapon actions (`1`/`2` draw/holster, LMB fire, hold RMB ADS, `R` reload) route through a unified state machine that enforces **manual re-equip after any forced holster** and computes ballistic convergence from camera reticle raycast to physical muzzle anchor with point-blank sweep protection.
5. **UI Documentation Discrepancies Identified in Web Source**:
   - `HowToPlayContent.jsx` / `AbilitiesContent.jsx` list `R` as "Sprint" (or omit Pause/Wayfinder nuances), whereas actual runtime uses `Shift` (`keyBindings.sprint`) for Sprint and `R` (`keyBindings.reload` / `KEY_BINDINGS`) strictly for **Flare Gun Reload**.
   - `gameReducer.js` triggers `ECHO_REVEAL` immediately upon pickup (`collectItemAtPosition` -> 10,000 ms), unlike `PHANTOM_VEIL` (`Q`), `TIME_FRAGMENT` (`T`), `WATCHERS_EYE` (`F`), and `ECHO_PULSE` (`E`), which are stored charges activated on demand.
   - `WALL_PASS` exists in `powerups.js`, `movement.js`, `MazeViewport3D.jsx`, and `MazeSceneEngine.js` as a wired engine hook (`wallPassArmed`), though it is not assigned a live desktop collectible/hotkey trigger in `App.jsx` / `collectiblesConfig.js`.
   - `persistence.js`, `fullscreenController.js`, and `viewportPointerCapture.js` contain pre-existing touch settings (`touchControls`, `touchLookSensitivity`, `touchHaptics`) and touch drag handlers, while `App.jsx` currently gates any touch-capable browser to `TouchUnsupportedScreen.jsx`.

---

## Document Index

| Document | Scope |
| :--- | :--- |
| [`PLAYER_CONTROLS_AUDIT.md`](./PLAYER_CONTROLS_AUDIT.md) | Exhaustive inventory of every keyboard/mouse/touch binding, activation type, state lockouts, and UI-vs-runtime discrepancies |
| [`MOVEMENT_AND_PHYSICS_AUDIT.md`](./MOVEMENT_AND_PHYSICS_AUDIT.md) | Movement math, camera-relative projection, stamina/exhaustion, wall/prop/step-over/gravity collision, and speed modifiers |
| [`CHARACTER_ANIMATION_AUDIT.md`](./CHARACTER_ANIMATION_AUDIT.md) | Full skeletal rig hierarchy, idle/walk/sprint procedural biomechanics, 10 hazard channels, 8 hiding channels, FP embodied body-follow, and vocal cues |
| [`WEAPONS_AND_ACTIONS_AUDIT.md`](./WEAPONS_AND_ACTIONS_AUDIT.md) | Flare Gun state machine, ballistics/muzzle convergence, crosshair HUD arbitration, flashlight, wayfinder, abilities, hazards, and hiding controllers |
| [`PLAYER_STATE_AND_CAMERA_AUDIT.md`](./PLAYER_STATE_AND_CAMERA_AUDIT.md) | Player state machine, FP/TP camera modes, transition handoff thresholds, FP hazard near-plane clearance, spawn/extraction sequences |
| [`SOURCE_FILE_DEPENDENCY_MAP.md`](./SOURCE_FILE_DEPENDENCY_MAP.md) | Categorized index of all 70 extracted files, inter-module dependency graph, and Android reuse classification |
| [`ANDROID_MOBILE_CONTROLS_DESIGN.md`](./ANDROID_MOBILE_CONTROLS_DESIGN.md) | Complete native touch UX design: virtual thumbstick + sprint ring, multi-touch look pad, contextual buttons, weapon & hiding HUD controls |
| [`ANDROID_IMPLEMENTATION_HANDOFF.md`](./ANDROID_IMPLEMENTATION_HANDOFF.md) | Engineering blueprint for Expo SDK 58 / React Native / `expo-gl` (`Three.js 0.187.0`): adapter swaps, 60fps ref loop, pitfalls |
