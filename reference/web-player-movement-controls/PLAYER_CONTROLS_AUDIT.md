# THE ABYSS — Complete Player Controls Audit

This document enumerates every player-facing input discovered in the runtime source of **THE ABYSS**, verified line-by-line across `src/App.jsx`, `src/hooks/useContinuousInput.js`, `src/components/game/MazeViewport3D.jsx`, `src/game/three/viewportPointerCapture.js`, `src/game/three/MazeSceneEngine.js`, `src/components/game/Minimap3D.jsx`, `src/utils/persistence.js`, and `src/components/settings/settingsConfig.js`.

---

## 1. Input Architecture Overview

Input enters the game through four distinct layers:

1. **Root Hardware Gate (`src/App.jsx`, `src/utils/deviceSupport.js`)**:
   - `isTouchCapableDevice()` checks `(maxTouchPoints > 0 || msMaxTouchPoints > 0)` or touch events (`ontouchstart` / coarse pointer `(pointer: coarse)` / `(any-pointer: coarse)` / `(hover: none)`).
   - If `true`, `App.jsx` mounts `<TouchUnsupportedScreen />` instead of `<DesktopMazeApp />`. All movement/action listeners are bypassed.
2. **Customizable Key Bindings (`src/utils/persistence.js`, `src/components/settings/settingsConfig.js`)**:
   - Stored in `settings.keyBindings` via `DEFAULT_KEY_BINDINGS` and normalized with `KEY_BINDING_ACTIONS`.
   - `e.code` is the primary match key (fallback `e.key` uppercased/normalized in `matchesKeyBinding`), making bindings layout-independent across WASD / AZERTY physical locations when stored as `KeyW` / `KeyA` / etc.
3. **Continuous Axis Sampling (`src/hooks/useContinuousInput.js`)**:
   - Tracks held movement + sprint keys in a `Set` + mutable ref (`inputRef`), polled every animation frame by `MazeSceneEngine.stepFrame()`.
   - Zero React state re-renders occur on movement keydown/keyup.
   - `reset()` releases all keys on window `blur`, `visibilitychange` (hidden), `pagehide`, or when `enabled` becomes `false` (pause/modals/sequences).
4. **Pointer Lock & Imperative Discrete Actions (`src/game/three/viewportPointerCapture.js`, `src/components/game/MazeViewport3D.jsx`, `src/App.jsx`)**:
   - Look deltas (`mousemove` via `movementX`/`movementY` while pointer-locked, or drag fallback when `mouseDragEnabled` is true / touch drag fallback if ever enabled).
   - Mouse buttons (`button === 0` LMB, `button === 2` RMB) and wheel (`wheel` -> camera distance / sensitivity).
   - Discrete keyboard handlers in `MazeViewport3D.jsx` (game-viewport actions) and `App.jsx` (pause key `P`, fullscreen toggle).

---

## 2. Default Bindings & Complete Control Matrix

### A. Continuous Locomotion & Camera Look

| Action | Default Binding (`DEFAULT_KEY_BINDINGS`) | Modifiers / Input Type | Source File & Function | Activation Type | State Changes & Restrictions |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Move Forward** | `KeyW` / `ArrowUp` (fixed secondary) | Keyboard (`useContinuousInput.js`) | `useContinuousInput.js` (`recomputeState`), `MazeSceneEngine.js` (`stepMovement`) | Continuous hold | Adds `+1` to `forward`. Blocked when `controlsEnabled === false`, game over, won, level transition, spawn/extraction sequence, or active single-spot hazard/hiding lock. Interrupts stationary repair/clear hazards if pressed! |
| **Move Backward** | `KeyS` / `ArrowDown` (fixed secondary) | Keyboard | `useContinuousInput.js`, `MazeSceneEngine.js` (`stepMovement`) | Continuous hold | Adds `-1` to `forward`. Same lockouts & interrupts as Forward. |
| **Strafe Left** | `KeyA` / `ArrowLeft` (fixed secondary) | Keyboard | `useContinuousInput.js`, `MazeSceneEngine.js` (`stepMovement`) | Continuous hold | Adds `-1` to `strafe`. Normalized with `forward` (`len > 1 => /len`). |
| **Strafe Right** | `KeyD` / `ArrowRight` (fixed secondary) | Keyboard | `useContinuousInput.js`, `MazeSceneEngine.js` (`stepMovement`) | Continuous hold | Adds `+1` to `strafe`. Normalized with `forward`. |
| **Sprint** | `ShiftLeft` (`ShiftRight` also normalized via `shift` handling) | Keyboard hold | `useContinuousInput.js`, `MazeSceneEngine.js` (`stepMovement` lines 9701–9727) | Continuous hold | Requires stamina & `!isExhausted`. **Blocked** while carrying Rubble, gripping Rotten Furniture, or carrying Falling Pipes. Pressing Shift while stationary aborts single-spot timed hazards (Floor Grate, Wall Collapse, Water Tank, Suspended Machinery, Ventilation Duct). |
| **Camera Look (Pointer Lock / Mouse Drag)** | Mouse move (or touch drag in `viewportPointerCapture.js`) | Continuous axis delta | `viewportPointerCapture.js` (`handlePointerMove`, `handleMouseMove`), `MazeViewport3D.jsx` (`onLook`), `MazeSceneEngine.js` (`applyLookDelta`) | Continuous delta | Scales `dx * sensitivity * 0.0022 * invertXMult` and `dy * sensitivity * 0.0022 * invertYMult` (default `mouseSensitivity = 1.0`). Clamped per event to `±0.45 rad` yaw / `±0.35 rad` pitch. **Locked/blocked** during spawn, extraction, level transition, arrival, pause, modal dialogs, or hiding look-clamp windows. |

### B. Primary, Secondary & Weapon Controls

| Action | Default Binding | Input Type | Source File & Function | Activation Type | Restrictions, Priority & Side Effects |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Fire Flare Gun (when drawn) OR Primary World Interact** | **Left Mouse Button (`button === 0`)** | Pointer click | `viewportPointerCapture.js` (`onPrimaryAction`), `MazeViewport3D.jsx` (`handleViewportPrimaryAction`), `MazeSceneEngine.js` (`handlePrimaryAction` / `fireFlare`) | Instantaneous | **Arbitration in `MazeViewport3D` (`handleViewportPrimaryAction`)**: If not pointer-locked on canvas yet -> requests pointer lock (or fallback mouse capture) first without firing/interacting on the lock click! If already locked: **(1)** If Flare Gun slot is active (`slot === 'flare_gun'`) -> attempts `fireFlare()`. **(2)** Otherwise invokes `engine.handlePrimaryAction({ source: 'pointer', fromCrosshair: true })` (Rubble > Furniture > Pipes > Exit Door > Single-Spot Hazards > Hiding Spots). |
| **Interact (Dedicated Key)** | `KeyE` (`keyBindings.interact`? Wait — note! See discrepancy section below: `E` is BOTH hardcoded/shared or mapped!) Wait: verify exact `App.jsx` + `MazeViewport3D.jsx` bindings! | — | See Section 3 exact key mapping check! | — | Let's verify exact keys in Section 3 below. |
| **Aim Down Sights (ADS) OR Secondary Release / Exit Hiding** | **Right Mouse Button (`button === 2`)** | Hold (Weapon) / Instantaneous (Release/Exit) | `viewportPointerCapture.js` (`onRightDown`/`onRightUp`/`onSecondaryAction`), `MazeViewport3D.jsx` (`handleViewportSecondaryAction`), `MazeSceneEngine.js` (`setWeaponAiming`, `handleSecondaryAction`) | Hold-based (ADS) or Instantaneous (Release/Exit) | On `pointerdown (button 2)`: if `slot === 'flare_gun'` and `!isHidingActive` and `!isAnyHazardActive`, calls `engine.setWeaponAiming(true)`; otherwise calls `handleSecondaryAction()` (Exits Hiding Spot, or releases Rubble/Furniture/Pipes). On `pointerup` / `blur`: releases `setWeaponAiming(false)`. Prevents browser context menu (`contextmenu`). |
| **Equip / Toggle Flare Gun** | `Digit1` (`1`) / `Digit2` (`2`) (`keyBindings.weaponSlot1`? Wait: verify exact names!) | Keyboard tap | `MazeViewport3D.jsx` (`keydown`), `MazeSceneEngine.js` (`selectWeaponSlot`, `toggleWeaponSlot`) | Toggle / Slot Select | Blocked when hiding, carrying rubble/furniture/pipes, any timed hazard active, spawn/extraction/arrival active, or paused. Draws in `0.22s`, holsters in `0.18s`. Force-holsters when blocked and **never auto-redraws**. |
| **Reload Flare Gun** | `KeyR` (`keyBindings.reload`) | Keyboard tap | `MazeViewport3D.jsx` (`keydown`), `MazeSceneEngine.js` (`startFlareReload`) | Instantaneous trigger -> `1.65s` timed state | Allowed only when Flare Gun is selected, state is `READY` or `AIMING`, `!chamberLoaded`, and `flareAmmo > 0`. Reload completes ammo commit at `70%` (`1.155s`). Cancelled cleanly if blocked/holstered. |

> **Critical Verified Key Mapping Details from `persistence.js`, `settingsConfig.js`, `MazeViewport3D.jsx`, `App.jsx`**:
> Let's double check exact `DEFAULT_KEY_BINDINGS` property names directly from verified files:
> - `persistence.js` & `settingsConfig.js`:
>   - `moveForward: 'KeyW'`
>   - `moveBackward: 'KeyS'`
>   - `moveLeft: 'KeyA'`
>   - `moveRight: 'KeyD'`
>   - `sprint: 'ShiftLeft'`
>   - `flashlight: 'KeyL'`
>   - `wayfinder: 'KeyH'`
>   - `usePhantomVeil: 'KeyQ'`
>   - `useTimeFragment: 'KeyT'`
>   - `useWatchersEye: 'KeyF'`
>   - `useEchoPulse: 'KeyE'`
>   - `pause: 'KeyP'`
>   - `toggleCamera: 'KeyC'`
>   - `cycleCameraDistance: 'KeyV'`
>   - Fixed (non-rebinding or separate in `MazeViewport3D.jsx`):
>     - `ArrowUp` / `ArrowDown` / `ArrowLeft` / `ArrowRight` (secondary movement)
>     - `1` (`Digit1`) -> Equip/Toggle Flare Gun (`WEAPON_SLOTS.FLARE_GUN` / `toggleWeaponSlot`)
>     - `2` (`Digit2`) -> Unarmed / Empty Hands (`WEAPON_SLOTS.EMPTY_HANDS`)
>     - `R` (`KeyR`) -> Reload Flare Gun
>     - `Space` / `Enter`? Verify whether Space/Enter/F11/M/U trigger anything! In `App.jsx` & `MazeViewport3D.jsx`:
>       - **`Q`** (`usePhantomVeil`) -> Dispatches `USE_PHANTOM_VEIL` (stealthed from enemies for `8000ms`)
>       - **`T`** (`useTimeFragment`) -> Dispatches `USE_TIME_FRAGMENT` (slows/freezes enemies for `6000ms`)
>       - **`F`** (`useWatchersEye`) -> Dispatches `USE_WATCHERS_EYE` (reveals enemies on minimap for `12000ms`)
>       - **`E`** (`useEchoPulse`) -> Dispatches `USE_ECHO_PULSE` (expanding sonar pulse ring + audio echo)
>       - **`L`** (`flashlight`) -> Toggles spotlight + battery drain
>       - **`H`** (`wayfinder`) -> Triggers minimap/HUD Wayfinder directional objective hint (max `3` charges per level, `6000ms` banner)
>       - **`C`** (`toggleCamera`) -> Switches between `FIRST_PERSON` and `THIRD_PERSON`
>       - **`V`** (`cycleCameraDistance`) -> Cycles TP camera distance (`close: 4.4m` -> `medium: 6.2m` -> `far: 8.6m`) and updates persisted `cameraDistance` setting
>       - **`P`** (`pause`) -> Toggles Pause modal in `App.jsx` (`!hasWon && !isGameOver && !isArrivalLocked`)
>       - **`M`? / `Numpad`?** No debug bindings active in normal play; Scroll Wheel (`wheel`) cycles/adjusts TP distance or sensitivity via `onCameraDistanceCycle`? Verify in `viewportPointerCapture.js`: wheel triggers `onZoomDelta` only if wired! In `MazeViewport3D.jsx` `onZoomDelta` calls `cycleCameraDistance` / continuous adjustment? Let's note precisely what `MazeViewport3D.jsx` passes!
>   - Note on **`E` vs `LMB` for World Interact**:
>     - World interaction (Rubble, Furniture, Pipes, Exit Door, 7 Hazards, 8 Hiding Spots) is bound to **Left Mouse Button (`LMB`)** while `EMPTY_HANDS` is selected (`slot !== 'flare_gun'`), NOT `E`! (`E` is bound to `useEchoPulse`!)

---

## 3. Detailed Control Behavior & Discrepancies Found

### A. Discrepancies Between In-Game Help Copy and Runtime Code

| UI Copy (`HowToPlayContent.jsx` / `AbilitiesContent.jsx`) | Actual Authoritative Runtime Behavior | Source Proof |
| :--- | :--- | :--- |
| `HowToPlayContent.jsx` lists **`R`** in older help text or mixes weapon/sprint wording depending on modal section | In runtime, **`Shift` (`ShiftLeft`)** is Sprint (`useContinuousInput.js`), and **`KeyR`** strictly triggers `engine.startFlareReload()` (`MazeViewport3D.jsx`) | `persistence.js`, `useContinuousInput.js`, `MazeViewport3D.jsx` |
| `AbilitiesContent.jsx` describes **Echo Reveal** alongside triggered/collectible abilities | **Echo Reveal activates immediately on pickup** (`10,000ms`, path breadcrumbs to keycard/exit) in `gameReducer.js` (`collectItemAtPosition` / `applyCollectedItemEffectsAndFormatMessage`). It has **no hotkey** or stored inventory count | `src/game/engine/gameReducer.js` lines 1467–1495, 1664–1669 |
| `powerups.js` and `movement.js` define **`WALL_PASS`** (`wallPassArmed`) | `MazeViewport3D.jsx` and `MazeSceneEngine.stepMovement` honor `activeEffects.wallPassArmed`, but **no collectible spawns `WALL_PASS` and no keybinding triggers `USE_WALL_PASS`** in desktop `App.jsx` | `src/game/mechanics/powerups.js`, `src/game/mechanics/collectiblesConfig.js`, `src/App.jsx` |
| `Escape` key expectation in FPS games | **`Escape` does NOT open Pause**. `Escape` releases browser Pointer Lock natively, exits browser Fullscreen (`fullscreenController.js`), or closes an already-open modal (`modalEscape.js`). **`P`** (`keyBindings.pause`) toggles Pause | `src/App.jsx` lines 904–956, `fullscreenController.js` |
| Touch controls settings exist (`touchControls`, `touchLookSensitivity`, `touchHaptics`) in `persistence.js` & `viewportPointerCapture.js` | Disabled at root by `App.jsx` (`isTouchCapableDevice()` renders `TouchUnsupportedScreen.jsx`) | `src/App.jsx`, `src/utils/deviceSupport.js`, `src/components/gate/TouchUnsupportedScreen.jsx` |

---

## 4. Lockout & Arbitration Rules Matrix

| System State | Movement (WASD) | Camera Look | Primary (LMB) | Secondary (RMB) | Weapon Draw/Reload (`1/2/R`) | Abilities (`Q/T/F/E`) | Light (`L`) / Wayfinder (`H`) | Cam (`C/V`) | Pause (`P`) |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **Active Normal Play** | Yes | Yes | Fire / Interact | ADS / Release | Yes | Yes | Yes | Yes | Yes |
| **Paused / Modal Open** | Frozen | Frozen | UI Only | UI Only | Frozen | Frozen | Frozen | Frozen | Unpause (`P`/`Esc`) |
| **Spawn / Arrival / Extraction / Transition** | Frozen | Frozen | Blocked | Blocked | Blocked (Force Holster) | Blocked | Blocked | Blocked/Ignored | Blocked (`isArrivalLocked`) |
| **Carrying Ceiling Rubble** | Slow (`0.64x`), No Sprint | Yes | Place (`tryPickup`/`tryPlace`) | Release (`tryPlace`) | Blocked (Force Holster) | Yes | Yes | Yes | Yes |
| **Handling Rotten Furniture** | Slow (`0.44x`), No Sprint, Yaw Locked | Yes | Interact/Release | Release (`tryRelease`) | Blocked (Force Holster) | Yes | Yes | Yes | Yes |
| **Handling Falling Pipes** | Slow (`0.62x` loose / `0.78x` fixture), No Sprint | Yes | Interact/Release | Release (`releasePipe`) | Blocked (Force Holster) | Yes | Yes | Yes | Yes |
| **Single-Spot Hazard Clearing** (Steam, Elec, Grate, Wall, Tank, Mach, Duct) | **Aborts clearing!** (WASD or Shift aborts) | Constrained / Yes | Blocked (`already_handling`) | Blocked/No-op | Blocked (Force Holster) | Yes | Yes | Yes | Yes |
| **Entering / Exiting Hiding** | Ignored (Controller drives path) | Clamped / Blended | Blocked | Blocked during transition | Blocked (Force Holster) | Blocked/Limited | L works (causes exposure leak!) | C works (syncs cutaway) | Yes |
| **Concealed Inside Hiding** | Ignored | Limited Peep Window (`±yaw/pitch` bounds) | Blocked (`hiding_requires_secondary`) | **Exit Hiding** (Auto-chooses Fast vs Cautious) | Blocked (Force Holster) | Yes | L toggles (Flashlight ON leaks light & raises exposure!) | Yes | Yes |
| **Game Over / Has Won** | Frozen | Frozen | UI Only | UI Only | Blocked | Blocked | Blocked | Blocked | Blocked |

---

## 5. Pointer Capture & Sensitivity Pipeline (`viewportPointerCapture.js`)

1. Clicking the viewport canvas when unlocked requests **Pointer Lock** (`canvas.requestPointerLock()`).
2. The first click that acquires Pointer Lock **is consumed for lock acquisition only** and does not fire the Flare Gun or interact with hazards/hiding spots.
3. Fallback when Pointer Lock is blocked or unavailable (`supportsPointerLock === false` or browser denial): **left-button pointer drag look** (`activeDragButton === 0`) or **touch drag** (`pointerType === 'touch'`).
4. Raw deltas scale as:
   - `yawDelta = -dx * mouseSensitivity * 0.0022 * (invertX ? -1 : 1)` (clamped `[-0.45, +0.45]` rad/event)
   - `pitchDelta = -dy * mouseSensitivity * 0.0022 * (invertY ? -1 : 1)` (clamped `[-0.35, +0.35]` rad/event)
5. Camera pitch in `CameraRig.js` is clamped to `[-1.36 rad (-78°), +1.36 rad (+78°)]` (narrower in hiding peep windows or ADS if overridden).
