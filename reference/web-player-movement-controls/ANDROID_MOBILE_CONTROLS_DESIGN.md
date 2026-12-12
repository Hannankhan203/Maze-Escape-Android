# THE ABYSS — Android Mobile Controls Design Specification

Designed natively for portrait & landscape touchscreens on **THE ABYSS Android** (React Native + Expo SDK 58), preserving 100% of the underlying web movement math, speed multipliers, weapon ballistics, action priority, and stealth/hazard lockout invariants while eliminating desktop mouse/keyboard friction.

---

## 1. Design Principles & Ergonomic Screen Zoning

Never place floating keyboard labels ("Press W / LMB") on mobile. Divide the screen into **three non-overlapping multi-touch zones** with explicit **pointer-ID isolation** (`activePointerId` per gesture surface so thumbstick panning never injects yaw/pitch deltas into the look pad, and vice-versa):

```
┌─────────────────────────────────────────────────────────────────────────┐
│ [PAUSE]  [MINIMAP + WAYFINDER TAP]   [TOP CONTEXT PROMPT]   [CAM] [LGT] │
│  (P)                                                      [Q][T][F][E]  │
│                                                                         │
│                                 ( + )                                   │
│                            Center Crosshair                             │
│                                                                         │
│   ┌───────────────┐                             ┌───────────────────┐   │
│   │               │                             │         [AIM/ADS] │   │
│   │    VIRTUAL    │        TOUCH LOOK           │  [INTERACT /      │   │
│   │  THUMBSTICK   │         SURFACE             │   FIRE FLARE]     │   │
│   │  (+ SPRINT)   │                             │                   │   │
│   └───────────────┘                             │  [SLOT 1/2] [RLD] │   │
└─────────────────────────────────────────────────┴───────────────────────┘
```

---

## 2. Virtual Movement Thumbstick (Bottom-Left Zone)

Replaces `KeyW/A/S/D`, `Arrow*`, and `Shift` (`useContinuousInput.js`) while emitting the exact `{ forward, strafe, sprint }` ref object consumed by `MazeSceneEngine.stepMovement`:

1. **Floating-Origin Dynamic Center** (recommended default) or fixed base inside the bottom-left 40% × 55% safe zone: touches inside the zone anchor the stick center at touchdown (`touchOrigin`), eliminating thumb-reach misses.
2. **Deadzone & Analog Curve**:
   - Normalized stick displacement `r = clamp(dist / maxRadius, 0, 1)` where `maxRadius ≈ 56–64 dp`.
   - **Inner Deadzone**: `r < 0.14` -> `{ forward: 0, strafe: 0, sprint: false }`. (Crucial so thumb resting does NOT accidentally cancel single-spot timed hazards like Steam Repair or Floor Grate!).
   - **Rescaled Magnitude**: `scaledMag = clamp((r - 0.14) / 0.86, 0, 1)` mapped to subtle ease-in (`Math.pow(scaledMag, 1.15)`) for tight sneaking precision around exposed electrical arcs and grate rims while retaining smooth diagonal travel.
   - **Mapping**:
     - `strafe = (dx / dist) * scaledMag` (`+1` Right, `-1` Left)
     - `forward = (-dy / dist) * scaledMag` (`+1` Forward / up-screen, `-1` Backward)
   - Remember: `MazeSceneEngine.stepMovement` already multiplies speed by `Math.min(1, Math.hypot(rawX, rawZ))`, so partial stick tilt natively walks smoothly below `5.5 m/s`!
3. **Auto-Sprint Outer Threshold + Push-Up Sprint Lock**:
   - **Outer Sprint Band (`r >= 0.82` in forward cone `forward > 0.35`)**: Automatically sets `sprint: true` (`9.0 m/s`) while held!
   - **Auto-Blocked Sprint**: Remember `MazeSceneEngine` suppresses sprint automatically when carrying Rubble (`0.64x`), handling Rotten Furniture (`0.44x`), or holding Pipes (`0.62x`/`0.78x`) — render a muted/grey outer ring on the stick while carrying so players understand why they cannot sprint.
   - **Optional Sprint Lock Latch**: Dragging above `r >= 1.15` for `0.25s` snaps a visual lock glyph (`[LOCKED RUN]`), releasing when the thumb returns to center (`r < 0.14`).
   - **Critical Hazard-Cancel Guard**: Because touching the stick outside the `0.14` deadzone triggers `stepMovement` non-zero input (which aborts active Steam Repair / Electrical / Floor Grate / Wall Collapse / Water Tank / Machinery / Duct clearing!), show an **"HOLD STILL TO CLEAR — MOVE TO CANCEL"** micro-indicator around the stick ring during timed hazard work!

---

## 3. Multi-Touch Camera Look Pad (Right-Side + Center Background Surface)

Replaces Pointer Lock `mousemove` without requiring any click-to-lock acquisition:
- Consumes any touch starting outside HUD buttons & outside the left stick zone (`activeLookTouchId`).
- Converts per-frame delta `(dx, dy)` in density-independent points (`dp`) into `engine.applyLookDelta(yawDelta, pitchDelta)`:
  - Base scale: use web formula `-delta * touchLookSensitivity * 0.0022` (`DEFAULT_TOUCH_LOOK_SENSITIVITY = 1.8` already exists in `src/utils/persistence.js`!), scaled automatically by `0.68x` (`FLARE_ADS_SENSITIVITY_MULTIPLIER`) whenever the Flare Gun is in `AIMING` state!
  - Clamp per-event delta identically to `viewportPointerCapture.js` (`±0.45 rad` yaw, `±0.35 rad` pitch).
- **Important One-Tap Rule**: Looking / dragging NEVER triggers `handlePrimaryAction()` or `fireFlare()`. Firing and interacting live cleanly on explicit right-thumb action buttons!

---

## 4. Contextual Primary & Secondary Action Cluster (Bottom-Right Zone)

Maps `LMB`, `RMB`, `1/2`, and `R` cleanly to thumb-ergonomic dynamic buttons whose labels & visibility track live engine snapshots (`weaponState`, `stealthState`, `crosshairState`):

| Button | Position | Trigger Condition / Visibility | Action Executed | Visual Feedback |
| :--- | :--- | :--- | :--- | :--- |
| **PRIMARY INTERACT / FIRE** (`58–68 dp` main thumb button) | Bottom-right anchor | Always visible when `FLARE_GUN` equipped OR contextual target in range (`rubble`, `furniture`, `pipes`, `exitDoor`, `hazard`, `hidingSpot`) | **If `weaponSlot === FLARE_GUN`**: calls `engine.fireFlare()`.<br>**Else**: calls `engine.handlePrimaryAction({ fromCrosshair: true })`. | Dynamic icon + short label: `"FIRE FLARE"`, `"DRY CLICK"`, `"PICK UP RUBBLE"`, `"GRIP SHELF"`, `"FIX STEAM"`, `"HIDE"`, `"UNLOCKED EXIT"`, `"EXIT LOCKED"`. **Locked/hidden while inside hiding (`hiding_requires_secondary`)**. |
| **HOLD TO AIM (ADS)** (`48 dp` upper-left of Primary) | Above-left of Primary | Visible **ONLY when `weaponSlot === FLARE_GUN`** and `!isBlocked && state !== RELOADING` | **On `pressIn`**: `engine.setWeaponAiming(true)`.<br>**On `pressOut` / cancel**: `engine.setWeaponAiming(false)`. *(Also include toggle-ADS setting option for one-thumb players!)* | Crosshair tightens, FOV zooms `-8°`, button highlights amber. |
| **RELEASE / DROP / EXIT HIDING** (`54 dp` Secondary button) | Left of Primary (`~72 dp` spacing) | Visible **ONLY when** carrying Rubble, gripping Furniture/Pipes, **OR concealed inside any Hiding Spot** | Calls `engine.handleSecondaryAction()`. | Label adapts: `"DROP RUBBLE"`, `"RELEASE"`, `"EXIT HIDING"`, `"QUICK EXIT!"` (pulsing red border when an enemy is within threat radius!). |
| **RELOAD (`R`)** (`44 dp`) | Above Primary | Visible when `weaponSlot === FLARE_GUN`, `!chamberLoaded`, `flareAmmo > 0`, `state !== RELOADING` | Calls `engine.startFlareReload()`. | Circular progress arc (`0 -> 1.65s`, ammo commit mark at `70%`). |
| **FLARE GUN EQUIP / HOLSTER (`1/2`)** (`46 dp` pill/badge) | Edge above ADS/Reload | Visible anytime weapon selection isn't blocked; shows current reserve ammo count (`3/5`) + loaded pip | Calls `engine.toggleWeaponSlot()`. *(Auto-disabled/greyed with lock icon while hiding/carrying/clearing)* | Shows armed silhouette vs holstered hands + `"3/5"` shell badge. |

---

## 5. Persistent Utility & Ability HUD Mapping

| Web Control | Android Mobile Placement & Interaction |
| :--- | :--- |
| **`L` (Flashlight)** | Top-right utility icon with circular battery gauge ring (`0–100%`). If player is **inside hiding AND flashlight is ON**, flash an amber/red **"LIGHT LEAK!"** pulse directly on this button so players turn it off immediately! |
| **`C` (Camera FP/TP) & `V` (TP Distance)** | Top-right `FP/TP` mode toggle icon. Long-pressing `FP/TP` (or tapping a small attached `•` `1x/2x/3x` sub-chip when in TP) cycles `close (4.4m) -> medium (6.2m) -> far (8.6m)`. |
| **`H` (Wayfinder Pulse)** | Tapping directly on the **Minimap widget** (`top-left`, beside Pause) triggers `minimapRef.triggerHint()`, displaying remaining charges (`3` max per level) and the `6s` directional guidance banner! |
| **`Q / T / F / E` (Abilities)** | Compact 4-slot vertical or bottom-center strip **only rendering buttons with `count > 0` (or active countdown ring)**: Veil (Ghost icon), Time (Hourglass icon), Eye (Eye icon), Pulse (Sonar icon). Eliminates clutter when inventory is `0`. |
| **`P` (Pause)** | Top-left hardware-safe icon button (`hitSlop = 12dp`), plus Android hardware Back button handler calling the exact same `TOGGLE_PAUSE` guard (`!hasWon && !isGameOver && !isArrivalLocked`). |
| **Camera Lockouts (`spawn / extraction / transition / arrival`)** | Fade thumbstick + action cluster to `0%` opacity and disable `pointerEvents="none"` automatically while `controlsEnabled === false` so scripted elevator rides look cleanly cinematic. |
