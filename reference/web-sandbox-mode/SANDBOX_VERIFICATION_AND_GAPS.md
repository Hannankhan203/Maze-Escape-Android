# THE ABYSS Web Sandbox Mode — Audit Verification Scope & Identified Gaps

This document states the exact verification scope performed during this read-only audit and catalogs every confirmed edge case, placeholder/dead field, or architectural quirk observed directly in the Web Sandbox source code.

---

## 1. Verification Scope & Integrity Checks

| Check Performed | Result | Scope Notes |
| :--- | :--- | :--- |
| **Static Source-Code Trace** | Completed across all UI, reducer, generator, placement, mechanic, collision, AI, director, audio, save, and scene files | 100% trace from `StartScreen` unlock (`sandboxAccess.js`) -> `DeveloperSandboxView` -> `gameReducer` -> `generateMaze` -> `MazeSceneEngine` -> `SandboxDiagnosticsModal` & cleanup |
| **Byte-for-Byte Extraction Verification** | Verified `0` differences via `filecmp.cmp` across all **49** copied files in `reference/web-sandbox-mode/src/` | Preserves exact directory structure relative to repo `src/` |
| **Zero Production Modification Check** | Verified via workspace `find -newer` mtime comparison & directory checks | Zero production files added, modified, or deleted in the Web repository |
| **Live Browser / Playtest / Build Execution** | **Not executed** | Deliberately skipped per strict read-only reference-extraction scope (no automated tests, Playwright sessions, or Android compilation were run) |

---

## 2. Confirmed Source Gaps, Dead Fields & Edge Cases

### 2.1 Unused `customConfig` Schema Field (`sandboxConfig.js`)
- **Finding:** `sandboxConfig.js` normalizes, validates, exports, and imports a top-level optional `customConfig` property (`null` or plain object, nested inside v1 JSON payloads).
- **Reality in Source:** Neither `DeveloperSandboxView.jsx`, `sandboxSession.js`, `mazeGenerator.js`, nor `MazeSceneEngine.js` reads or applies `customConfig` during maze generation or runtime gameplay.
- **Android Guidance:** Keep `customConfig` nullable/ignored in Kotlin JSON serialization so imported Web Sandbox JSON configs do not fail schema parsing.

### 2.2 `quantity = 0` + Manual Placement Validation Conflict (`ManualGridEditorModal.jsx`, `sandboxDiagnostics.js`)
- **Finding:** An enabled item can simultaneously have `quantity: 0` and non-empty `manualPlacements` in raw/edited configs. `sandboxDiagnostics.js` (`line 857`) flags this as `exclusion_violated` if anything spawns, and `ManualGridEditorModal` warns (`quantityZeroConflict`) unless the user bumps `quantity >= manualPlacements.length`.
- **Android Guidance:** Enforce auto-incrementing `quantity` to `max(quantity, manualPlacements.length)` on manual pin creation or surface the same blocking validation warning cleanly.

### 2.3 Missing Controls Often Assumed to Exist (Not in Web Source)
By direct inspection of `sandboxConfig.js` and `DeveloperSandboxView.jsx`, Web Sandbox Mode does **NOT** include UI controls for:
- Grid dimension sliders / custom `rows` × `cols` overrides (`mazeGenerator.js:174-177` locks Sandbox defaults to minimum `21 × 21` and `braidFactor >= 0.12`, though `ManualGridEditorModal` & `sandboxTopology` can inspect any valid odd dimension).
- Difficulty preset selector (`Easy` / `Medium` / `Hard` / `Hardcore`).
- Player stat overrides (invincibility / God mode, infinite stamina, infinite battery, infinite flare ammo, movement speed multiplier).
- Enemy AI stat overrides (per-enemy speed, sight range, hearing radius, chase duration, damage) or live runtime entity spawner/console while inside the 3D scene.
- *(Runtime utilities inside `Sandbox` are limited to **World/Entity Configuration**, **Pinned/Random Seeds**, **Manual Grid Placements**, **Runtime Diagnostics (`F1`/`Shift+D`)**, and **Non-Production Brightness Override**.)*

### 2.4 Asymmetric Brightness Reset Between Restarts (`App.jsx:1490-1578`)
- `handleRestartSandboxNewSeed()` explicitly sets `setDevBrightnessOverride(false)` (`line 1533`).
- `handleRestartSandboxSameSeed()` intentionally omits resetting `devBrightnessOverride`, allowing a developer debugging a visual/collision issue on one seed to keep fullbright lighting active across retries.

### 2.5 Query Parameter vs Production Lockout (`sandboxAccess.js`)
- `?devtools=1` and `?sandbox=1` only work when `!isProductionEnvironment()`.
- However, once unlocked in a **production** build via the 7-tap `THE ABYSS` title gesture + access code, `sessionStorage['maze_escape_dev_unlocked_v1']` grants access to `DeveloperSandboxView` for that browser tab, while `canUseDevBrightness` (`App.jsx:267-269`) and `sandboxBrightnessAllowed` (`MazeViewport3D.jsx:284-288`) still hard-disable the **Brightness Override** button in production builds.

### 2.6 `ManualGridEditorModal` Auto-Switch & Cell Capacity Coexistence
- In `ManualGridEditorModal`, clicking a walkable cell assigns a manual placement for the selected item. Coexistence checks prevent overlapping incompatible entities (e.g., hazard inside hiding spot or enemy within `< 3` Manhattan distance of `maze.start`), returning structured reason codes displayed inline and echoed in `SandboxDiagnosticsModal`.

### 2.7 Desktop-Only Gate (`deviceSupport.js`) vs Mobile Port
- Web Sandbox refuses to boot on touch browsers via `App.jsx` -> `TouchUnsupportedScreen.jsx` / `deviceSupport.js`. This file is included in `reference/web-sandbox-mode/src/utils/deviceSupport.js` strictly to document why Web blocks mobile and must **not** be ported to Android.
