# Sandbox UI and Configuration Specification

All Sandbox UI lives in `src/components/sandbox/` and consumes schema/validation helpers from `src/game/sandbox/sandboxConfig.js` and `src/game/sandbox/sandboxTopology.js`.

---

## 1. Access Control & Entry Screen (`StartScreen.jsx`, `sandboxAccess.js`)

| Mechanism | Details | Source |
| :--- | :--- | :--- |
| **Title Multi-Click Gesture** | Clicking `"THE ABYSS"` `<h1>` **7 times within 3,500 ms** (`DEV_GESTURE_CLICKS = 7`, `DEV_GESTURE_WINDOW_MS = 3500`) opens the `"DEVELOPER ACCESS"` modal (`StartScreen.jsx:315-365`). Available in all environments. | `sandboxAccess.js:2-3`, `StartScreen.jsx:315-365,568` |
| **Authorization Modal** | Prompts `"Enter the facility security authorization code to unlock the Developer Testing Sandbox."` Calls `authenticateDeveloperCode(code)`. Valid code: `VITE_DEV_ACCESS_CODE` (when non-empty) or default `'dev escape'`. Writes `sessionStorage['maze_escape_dev_unlocked_v1'] = 'true'`. | `sandboxAccess.js:6,116-127` |
| **URL Query Shortcut (Non-Prod Only)** | `!isProductionEnvironment()` allows `?devtools=1` or `?devtools=true` (persisted to `sessionStorage`) and `?sandbox=1` (syncs straight to `'dev-sandbox'` view via `syncSandboxUrlParam()`). Both are blocked in production unless previously authorized in sessionStorage. | `sandboxAccess.js:9-115` |
| **Start Screen Entry Button** | Label: `"Developer Sandbox"` (`data-testid="start-dev-sandbox-btn"`). Visible only when `developerAccess === true`. Opens `DeveloperSandboxView` (`activeView = 'dev-sandbox'`). | `StartScreen.jsx:548-555` |

---

## 2. Persistence & Capacity Constraints (`sandboxConfig.js`)

- **Storage Key:** `localStorage['the-abyss:dev-sandbox:v1']` (automatically migrates legacy `'maze-escape:dev-sandbox:v1'`).
- **Schema Version:** `SANDBOX_CONFIG_VERSION = 1`.
- **Category Hard Caps (`SANDBOX_GLOBAL_LIMITS.categoryCaps`):**
  - `hazards`: **40** (`min: 0, max: 12` per hazard type)
  - `collectibles`: **70** (`min: 0, max: 12` default; `resonance_keycard`: `0..8`, `soul_shards`: `0..30`)
  - `hidingSpots`: **32** (`min: 0, max: 10` per hiding spot type)
  - `enemies`: **24** (`min: 0, max: 12` per enemy archetype: `wraith`, `phantom`, `revenant`)
  - `environmentalObjects`: **120** (`min: 0, max: 25` for quantity-eligible props; `hazard_decoys`: `0..20`; 9 architecture/singleton items are fixed boolean toggles)
- **Global Hard Cap (`SANDBOX_GLOBAL_LIMITS.maxTotalSpawnableEntities`):** **200** total explicit spawnable entities across all categories.
- **Dynamic Walkable-Tile Caps (`getItemQuantityLimits(categoryId, itemId, mazeDimensions)`):**
  - `effectiveMax = Math.min(base.max, Math.max(1, Math.floor(walkableCount * 0.25)))`
  - `effectiveCategoryMax = Math.min(categoryCap, Math.max(2, Math.floor(walkableCount * 0.4)))`
- **Dead/Unused Schema Field:** `customConfig` (`null` or plain object) is accepted by `sanitizeItemEntry()` / `importSandboxConfigJson()` (`sandboxConfig.js:585, 648-653, 2154`), preserved across normalization and JSON v1 export/import, and **not consumed by any maze generator or 3D engine system**.

---

## 3. Sandbox Configurator Controls (`DeveloperSandboxView.jsx`)

### 3.1 Top Options, Seed & Quick Presets

| Control / Button Label | Default Value | Options / Valid Range | Storage Location | Consumer | Immediate vs Restart |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **`Deterministic Seed` Input** | `null` (`Auto (Random)`) | Integer `1 .. 2147483647` (`MAX_SANDBOX_SEED`) or empty for Auto (`seed = null`) | `sandboxConfig.seed` -> `localStorage` | `generateMaze()`, `generateSandboxPreviewMaze()` | Persists immediately; regenerates world on Launch / Restart |
| **`Randomize Seed` / `Clear (Auto)`** | — | Picks fresh seed via `generateFreshBaseSeed()` or resets `seed = null` | `sandboxConfig.seed` | Same as above | Requires Launch / Restart |
| **`Allow Preference Fallback`** | `false` | Boolean (`true` / `false`) | `sandboxConfig.allowPreferenceFallback` | All `*Placement.js` via `resolveSandboxCategoryOptions()` | Requires Launch / Restart |
| **`Testing Presets` Bar (11 presets)** | `default` (`Default Sandbox`) | See Table 3.2 below | Overwrites or updates `sandboxConfig` via `applySandboxPreset()` | `DeveloperSandboxView` + `saveSandboxConfig()` | Applied in editor; requires Launch |
| **`Import / Export JSON`** | Collapsed (`Close JSON Panel`) | Canonical JSON wrapper (`app: 'The Abyss'`, `schemaVersion: 1`, `config`, `summary`) or `.json` upload (`max 2 MB`) | `localStorage` after confirmation dialog (`Confirm & Apply` / `Cancel`) | `exportSandboxConfigJson()` / `validateCompleteImportedSandboxConfig()` | Requires Launch |
| **`Open Manual Grid Editor`** | Modal closed | Opens lazy-loaded `ManualGridEditorModal` | `categories[cat].items[id].manualPlacements` | `mazeGenerator.js` manual-first pass | Saved into config in editor |
| **`Reset Configuration`** | — | Calls `resetSandboxConfig()` -> `createDefaultSandboxConfig()` | `localStorage` | `DeveloperSandboxView` | Requires Launch |
| **`Start Test Level`** | Enabled if `isConfigValid` | Blocked if `validation.errors` or `topologyValidation.errors` or `seedValidationError` non-empty | Saved to `localStorage`, copied into `START_SANDBOX` action | `App.handleStartSandboxTest` -> `generateMaze` | Starts active Sandbox session |

### 3.2 All 11 Built-In Presets (`SANDBOX_PRESETS` in `sandboxConfig.js:1620-1677`)

| Preset ID | UI Label | Summary of Configured Items |
| :--- | :--- | :--- |
| `default` | `Default Sandbox` | Standard balanced baseline (`defaultEnabled: true`, `quantity: null` Auto across all 56 items) |
| `chaotic_survival` | `Chaotic Survival` | `4 Wraith`, `4 Phantom`, `2 Revenant`, `2` of every hazard, minimal hiding (`1 Metal Cupboard`, `1 Wall Alcove`) |
| `dense_collectibles` | `Dense Collectibles` | High recovery & utility pickups (`3` health, `3` energy, `15` soul shards, `3` veil, `2` charm, `2` compass) + standard baseline |
| `minimal_hazards` | `Minimal Hazards` | `1 Ceiling Collapse`, all other 9 hazards `0`, **all 3 enemies disabled (`0`)** |
| `enemy_stress_test` | `Enemy Stress Test` | `4 Wraith` (`spread`), `4 Phantom` (`spread`), `2 Revenant` (`far_start`) |
| `hazard_stress_test` | `Hazard Stress Test` | `3` instances of all 10 hazard types (`placementPreference: 'corridors'`) |
| `manual_placement_test` | `Manual Placement Test` | Sample manual coordinates: `ceiling_collapse` at `(1,3)`, `exposed_electrical_wiring` at `(3,5)`, `wraith` at `(5,5)` |
| `single_entity_test` | `Single Entity Test` | Only `1` Ceiling Collapse (+ keycard & extraction elevator); **all other hazards, enemies, hiding spots, props disabled (`0`)** |
| `single_instance` | `Single Instance Test` | Additive modifier: sets every currently enabled spawnable item to `quantity = 1` |
| `dense_test` | `Dense Test` | Additive modifier: raises enabled spawnables up to `4` each within caps, sets `clustered` + `allowPreferenceFallback: true` |
| `spread_test` | `Spread Test` | Additive modifier: sets all enabled spawnables to `placementPreference: 'spread'` |

### 3.3 Category Tabs & Per-Item Controls

Every toggleable item sits inside one of **5 category tabs** (`Hazards`, `Collectibles`, `Hiding Spots`, `Enemies`, `Environment` [`Environmental Objects & Interactive Elements`]) with category actions **`Select All`** and **`Clear All`**. Each item card displays:
- **Enable Toggle** (`enabled`: `boolean`, `defaultEnabled: true` in `createDefaultSandboxConfig()`)
- **Quantity Stepper (`-` / input / `+` / `Auto`)** (`quantity`: `null` for procedural Auto, or `min .. max`). Setting `quantity: 0` displays **`Disabled (0)`**. Hidden for the 9 `Fixed System` items (`QUANTITY_INELIGIBLE_ENVIRONMENTAL_TYPES`).
- **Placement Dropdown (`Placement:`)** — 9 preferences (`PLACEMENT_PREFERENCES`, lines 436–446): `auto` (`Automatic / Balanced`), `near_start` (`Near Player Start`), `far_start` (`Far From Player Start`), `corridors` (`Near Corridors`), `dead_ends` (`Dead Ends`), `central` (`Central Area`), `spread` (`Spread Out`), `clustered` (`Clustered`), `isolated` (`Isolated`).
- **Manual Badge (`Manual: N`)** — displayed when `manualPlacements.length > 0`.

### 3.4 Complete Item Catalog Across All 5 Tabs (56 Items in `SANDBOX_CATEGORIES`)

- **Tab 1 — `Hazards` (10 items, Cap 40, per-item `0–12`):** `ceiling_collapse`, `rotten_furniture_collapse`, `falling_pipes_fixtures`, `steam_pipe_burst`, `exposed_electrical_wiring`, `collapsing_floor_grate`, `wall_collapse`, `falling_water_tank`, `falling_suspended_machinery`, `ventilation_duct_collapse`.
- **Tab 2 — `Collectibles` (13 items, Cap 70, default `0–12`):** `health_capsule`, `soul_shards` (`0–30`), `spectral_compass`, `phantom_veil`, `energy_cell`, `warding_charm`, `time_fragment`, `watchers_eye`, `echo_pulse`, `spirit_lantern`, `echo_reveal`, `resonance_keycard` (`0–8`), `flare_ammo` (`Flare Ammo`).
- **Tab 3 — `Hiding Spots` (8 items, Cap 32, per-item `0–10`):** `metal_cupboard`, `elevated_platform`, `pipe_crawlspace`, `machinery_hiding`, `wall_alcove`, `heavy_industrial_curtains`, `floor_hatch`, `storage_shelves`.
- **Tab 4 — `Enemies` (3 archetypes, Cap 24, per-item `0–12`):** `wraith` (`Wraith`), `phantom` (`Phantom`), `revenant` (`Revenant`).
- **Tab 5 — `Environment` (22 items, Cap 120):**
  - Quantity-eligible (`13` items): `hazard_decoys` (`0–20`) + all 12 `PROP_TYPES` (`0–25`: `desk_broken`, `chair_broken`, `chair_overturned`, `filing_cabinet`, `filing_cabinet_overturned`, `storage_locker`, `storage_shelf`, `industrial_barrel`, `wooden_crate`, `toolbox`, `electrical_panel`, `debris_pile`).
  - Fixed System boolean toggles (`9` items, `QUANTITY_INELIGIBLE_ENVIRONMENTAL_TYPES`): `broken_start_elevator`, `extraction_elevator`, `keycard_exit_lock`, `ceiling_lights`, `ceiling_vents`, `ceiling_electrical`, `structural_deterioration`, `elevator_shafts`, `surface_imperfections_graffiti`.

> **Controls Explicitly Absent in Web Source:** There is **no** Difficulty selector, **no** Grid Rows/Cols slider inside `DeveloperSandboxView` (Sandbox enforces `rows >= 21, cols >= 21` in `mazeGenerator.js:174-177`), **no** Player health/speed/stamina/flashlight/ammo multiplier sliders, **no** Enemy AI vision/speed/damage sliders, and **no** Timer/Goal override toggle. `resonance_keycard` + `keycard_exit_lock` govern whether the exit gate requires keycards.

---

## 4. Manual Grid Placement Editor (`ManualGridEditorModal.jsx`)

- **Preview Topology:** Uses `generateSandboxPreviewMaze(config, effectivePreviewSeed)` (`sandboxTopology.js`) which runs `generateMaze({ seed, level: 1, previewOnly: true, sandboxConfig })` so the editable 2D cell grid **matches the exact corridors, start cell, and exit cell** that will be generated at runtime for that seed.
- **Controls & Validation:** Category tabs, item palette, zoom (`-` / `+` / reset), keyboard + click grid placement, 50-step Undo/Redo history, cell inspector, `Back to Sandbox Settings`, and `Start Test Level with Manual Placements`. `validateAllManualPlacementsAgainstTopology()` flags out-of-bounds, wall, `start`, `exit`, restricted coexistence neighbor violations, and `quantity === 0` conflicts (`quantityZeroConflict`).

---

## 5. Runtime Diagnostics & HUD Controls (`MazeViewport3D.jsx`, `SandboxDiagnosticsModal.jsx`)

| Control | Trigger / Location | Behavior | Immediate vs Restart |
| :--- | :--- | :--- | :--- |
| **`SANDBOX` Badge** | Top-left HUD cluster (`maze-sandbox-hud-badge`) | Displays `"SANDBOX"` (`isSandboxMode === true`) | Runtime display |
| **`DIAGNOSTICS` Button** | Top-left HUD (`maze-sandbox-diagnostics-btn`) or **Hotkey `F1` / `Shift+D`** | Opens `SandboxDiagnosticsModal` (**4 tabs:** `Generation Summary`, `Requested vs Actual`, `Rule Verification`, `Live Entity Inspector`), exports diagnostics JSON, and pauses game input while open | Immediate overlay |
| **`TEST BRIGHTNESS: OFF / ON` Button** | Top-left HUD (`maze-sandbox-brightness-btn`) — **only when `!isProductionEnvironment()`** | Toggles `MazeSceneEngine.setDevBrightnessOverride(!enabled)` to inspect dark geometry/entities without `HorrorDirector` light flickers or distance fog culling | **Immediate** lighting & culling update |
| **Pause & End Screens** | `PauseScreen.jsx`, `VictoryModal.jsx`, `App.jsx` | Adds **`Restart (Same Seed)`**, **`Restart (New Seed)`**, and **`Sandbox Config` / `Return to Sandbox`** | Triggers full level regeneration or view switch |
