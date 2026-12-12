# Weapons, Flashlight, Aiming, and Equipment in First-Person

> **Source Truth**: Extracted directly from `src/game/three/FirstPersonWeaponRig.js`, `src/game/three/buildFlareGun.js`, `src/game/mechanics/flareGunConfig.js`, `src/game/three/MazeSceneEngine.js`, and `src/components/game/centerCrosshairState.js`.

---

## 1. First-Person Weapon Architecture (`FirstPersonWeaponRig`)

Unlike third-person mode—which attaches `tp-flare-gun` directly to the player's `rightWeaponSocket` wrist pivot—first-person mode mounts a **dedicated camera-space rig** (`FirstPersonWeaponRig`, `src/game/three/FirstPersonWeaponRig.js`) directly as a child of `this.camera`:

- **Mounting**: `this.camera.add(this._fpWeaponRig.root)` (`MazeSceneEngine.js:1172`), scaled uniformly by **`FP_WEAPON_CAMERA_SCALE = 0.38`**.
- **Why `0.38` scale exists**:
  - Near-plane (`camera.near = 0.10m`) and corridor walls (`PLAYER_RADIUS = 0.75m`, model `0.34m`) would clip a `1:1` meter-scale outstretched arm into walls when standing flush near corners. Scaling to `0.38` places the entire arm + flare gun rig within `~0.11m–0.32m` in camera space—preserving exact 1:1 perspective relative to `eyeHeight = 1.65m` while preventing both near-plane slicing and wall clipping without requiring a second depth-clear render pass!
- **Geometry & Material Reuse**:
  - Reuses `buildArmSegmentGeometries` from `src/game/three/playerGeometry.js` (`side: -1` left glove/forearm for support & reload, `side: +1` right arm for trigger hand) and `PLAYER_MATERIAL_SPECS` / `getPlayerTextureSet()` from `playerTextures.js`.
  - Reuses `buildFlareGun({ namePrefix: 'fp-flare-gun', castShadow: false, receiveShadow: false })` from `src/game/three/buildFlareGun.js` anchored at `WEAPON_RIGHT_WRIST_SOCKET_POS = { x: -0.018, y: -0.085, z: -0.014 }` and `ROT = { x: -Math.PI / 2, y: 0, z: 0 }`.
  - Zero duplicate weapon meshes exist simultaneously: `MazeSceneEngine._syncWeaponPresentationVisibility()` ensures mutual exclusion between `fpWeaponRig`, world-body arms, and `tp-flare-gun`.

---

## 2. Positioning, Sway, Aim Down Sights (ADS), and Reload Animation

All weapon poses in `FirstPersonWeaponRig.update(delta, payload)` are solved procedurally in scaled camera space:

### A. Hip-Fire vs. Aim Down Sights (ADS)
- **Hip-fire origin (`hipPos`)**: `(0.175, -0.178, -0.345)` with slight inward cant (`hipRot = { x: 0.045, y: 0.085, z: -0.04 }`).
- **ADS origin (`adsPos`)**: `(0.018, -0.128, -0.278)`, `adsRot = (0, 0, 0)`—centering the orange/white front post and dual-notch rear sight directly along the screen center crosshair (`x = 0, y = 0`).
- **ADS FOV Zoom (`MazeSceneEngine._getEffectiveVerticalFov`)**:
  - When `cameraMode === 'first-person'`, `!effectiveTP`, `!_fpEmbodiedAwaitingSettle`, weapon active, and `_weaponAimWeight > 1e-4`:
  - Base vertical FOV narrows smoothly by up to **`5.5°`** (`1.5°` under `reducedMotion: true`) multiplied by `_weaponAimWeight`, updating `camera.fov` and `camera.updateProjectionMatrix()`.
- **Walk / Sprint / Look Sway**:
  - Walk & sprint drive vertical/horizontal bob from `stridePhase` (`adsWeight` attenuates bob by `82%` to steady iron-sight aiming).
  - Camera yaw/pitch velocity (`cameraYaw`, `cameraPitch`) drives damped inertia sway (`_yawSway`, `_pitchSway`, clamped `±0.032` and `±0.024`).

### B. Draw, Holster, Recoil & 7-Phase Break-Action Reload
Driven by `flareGunConfig.js` constants:
- Draw duration: `0.26s` (`FLARE_EQUIP_DRAW_SEC`); Holster duration: `0.20s` (`FLARE_EQUIP_HOLSTER_SEC`).
- Recoil kick: kicks barrel backward (`z + 0.055`), upward muzzle flip (`rot.x + 0.34 * (1 - 0.38 * aimWeight)`), and drops hammer spur (`setHammerCocked(false)`).
- Break-Action Reload (`FLARE_RELOAD_DURATION_SEC = 1.65s`, `evaluateFlareReloadTimeline`):
  1. `0.00–0.14`: Tilt/present weapon for left-hand thumb reach.
  2. `0.14–0.28`: Release top latch (`latchOpen = 0 -> 1`).
  3. `0.28–0.44`: Hinge break-action barrel open (`barrelBreak = 0 -> 1`, max `0.78 rad ≈ 45°`).
  4. `0.44–0.62`: Left hand extracts spent brass hull (`leftArm` reaches breech; spent casing pulls back along `+Z`).
  5. `0.62–0.80`: Left hand inserts fresh crimson flare shell (`chamberShellVisible = true`).
  6. `0.80–0.92`: Snap barrel shut (`barrelBreak -> 0`) + latch locks.
  7. `0.92–1.00`: Re-cock hammer spur & return to ready stance.

---

## 3. Ballistics Origin & Center-Screen Raycast Convergence

Projectile firing in `MazeSceneEngine` guarantees screen-center accuracy without shooting through walls at point-blank range:
1. **Aim Raycast**: Casts from `camera.position` along `camera.getWorldDirection()` up to `FLARE_AIM_RAY_DISTANCE` (`48m` in `flareGunConfig.js`), solving earliest intersection against maze walls, props, floor/ceiling, and enemies.
2. **Muzzle World Origin**: Reads `FirstPersonWeaponRig.getMuzzleWorldPosition()` in FP (or `tp-flare-gun` muzzle in TP) scaled/transformed into world coordinates.
3. **Point-Blank Guard**: Sweeps segment `[cameraEyePos -> muzzleWorldPos]` via `findEarliestEnvironmentHit`. If an obstacle lies between eye and muzzle (e.g., jammed right against a door or enemy), projectile spawns safely at/behind the obstruction impact so shots never tunnel behind walls!
4. **Convergence**: Otherwise, the projectile launches from `muzzleWorldPos` aimed directly toward the world `aimTargetPoint`.

---

## 4. Flashlight & Other Equipment in First-Person

- **Flashlight (`MazeSceneEngine._syncFlashlightRig`, lines 5500–5555)**:
  - SpotLight specs: color `0xfff9e6`, active intensity `11.5`, distance `48`, angle `Math.PI * 0.31`, penumbra `0.62`, decay `1.35`.
  - When `cameraMode === 'first-person'` AND `!effectiveTP`: `this.spotlight` and `this.spotlightTarget` are **re-parented directly to `this.camera`**:
    - `spotlight.position.set(0, -0.05, 0)`
    - `spotlightTarget.position.set(0, -0.05, -12)`
  - When in effective third-person: re-parented back to `this.flashlightRig` in scene space at chest height (`playerY + 1.35`, following look yaw/pitch).
- **Empty-Handed / Wayfinder / Collectibles**:
  - Wayfinder (`src/game/mechanics/wayfinder.js`) is a pure world-space breadcrumb/orb/guiding-light emitter + audio pulse—not a hand-held 3D object; zero special FP arm model exists for Wayfinder or Keycards.
  - When the Flare Gun is holstered (Key `1` or out of ammo / hazard interaction), `FirstPersonWeaponRig` hides and the world-body empty hands (`_fpWorldArmsHidden = false`) remain visible on the `FP_EMBODIED` body.

---

## 5. Persistent Crosshair Integration (`centerCrosshairState.js`)

`CenterCrosshair.jsx` & `centerCrosshairState.js` react dynamically to camera & weapon state:
- Displays reticle whenever `controlsEnabled && !hasWon && !isGameOver && !isPaused && !isTransitioning && !isLevelTransitioning && !isExtractionSequenceActive`.
- Distinct visual states: `WEAPON_AIMING` (tight crisp sight ring/ticks), `WEAPON_READY` (balanced reticle), `WEAPON_NEEDS_RELOAD` (amber prompt/gap), `VALID_TARGET` / `CARRYING` / `INVALID_PLACEMENT` (hazard repair overrides).
- Note: On web, pointer lock is required (`isPointerLocked`) to hide native cursor and engage mouse-look crosshair aiming; drag fallback also routes look deltas when not locked.
