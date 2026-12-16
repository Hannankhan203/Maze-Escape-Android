# THE ABYSS Web Sandbox Mode — Lifecycle, State Transitions & Cleanup

This document traces the full React/Reducer/Engine state lifecycle of a Sandbox session from unlock through launch, pause, victory/game-over, seed restarts, diagnostics round-trips, cleanup, and cloud-save exclusion.

---

## 1. End-to-End State Machine

```text
StartScreen ('menu')
   │  └─ (Unlock: 7-tap title + code OR ?devtools=1 non-prod)
   ▼
StartScreen ('dev-sandbox')  ◄────────────────────────────────────────┐
   │  ├─ Configure / Import JSON / ManualGridEditorModal              │
   │  └─ Persist config -> localStorage['the-abyss:dev-sandbox:v1']   │
   │                                                                  │
   ▼  onStartSandboxTest(config)                                      │
App.handleStartSandboxTest()                                          │
   │  ├─ Dispatches START_SANDBOX -> gameReducer.applyStartSandboxTransition()
   │  ├─ syncSandboxUrlParam(true) [non-prod -> ?sandbox=1]           │
   │  └─ gameLaunchState = 'transitioning' -> 'playing'               │
   ▼                                                                  │
MazeViewport3D + MazeSceneEngine (isSandboxMode = true, level = 1)    │
   ├─► PauseScreen ('Esc' / 'P')                                      │
   │      ├─ Restart (Same Seed) -> REPLAY_LEVEL                      │
   │      ├─ Restart (New Seed)  -> fresh baseSeed + START_SANDBOX    │
   │      ├─ Sandbox Config      -> handleReturnToSandboxConfig() ────┤
   │      └─ Main Menu           -> handleReturnToMainMenu() ─────────┼─► StartScreen ('menu')
   ├─► Diagnostics Modal ('DIAGNOSTICS' btn / F1 / Shift+D)           │
   │      └─ "Edit in Manual Editor" -> handleOpenManualEditorFromSandbox(coord) ──┘
   ├─► Game Over Modal ("Claimed by the Dark")                        │
   │      ├─ Restart (Same Seed) -> handleRestartRun()                │
   │      ├─ New Seed            -> handleRestartSandboxNewSeed()     │
   │      ├─ Return to Sandbox   -> handleReturnToSandboxConfig() ────┤
   │      └─ Main Menu           -> handleReturnToMainMenu()          │
   └─► Victory Modal ("Sandbox Test Complete")                        │
          ├─ Return to Sandbox   -> handleReturnToSandboxConfig() ────┤
          ├─ Replay Test         -> handleReplayCompletedLevel()      │
          └─ Main Menu           -> handleReturnToMainMenu()          │
```

---

## 2. Entry, URL Sync & Session Storage (`src/game/sandbox/sandboxAccess.js`)

| Mechanism | Non-Production (`!isProductionEnvironment()`) | Production Build (`import.meta.env.PROD`) |
| :--- | :--- | :--- |
| **Title Gesture (`StartScreen.jsx:318-334`)** | 7 clicks on title within `3.5s` window opens `DEVELOPER ACCESS` modal (`default code: 'dev escape'` or `VITE_DEV_ACCESS_CODE`) | Same (`VITE_DEV_ACCESS_CODE` checked in constant time) |
| **Session Unlock Storage** | `sessionStorage['maze_escape_dev_unlocked_v1'] = 'true'` | Same (per-tab `sessionStorage` only) |
| **Query Param Activation** | `?devtools=1` auto-unlocks `developerAccess`; `?devtools=1&sandbox=1` boots directly into `'dev-sandbox'` view | Strictly **disabled** (both `isDeveloperAccessEnabled` query check and `isSandboxViewRequested` fail closed) |
| **URL Sync (`syncSandboxUrlParam`)** | `history.replaceState` toggles `?sandbox=1` when opening/closing Sandbox | No-op (`returns null`) |
| **Config Persistence (`sandboxConfig.js`)** | `localStorage['the-abyss:dev-sandbox:v1']` (migrates legacy `'maze-escape:dev-sandbox:v1'`) | Same (`localStorage` only; zero cloud writes) |

---

## 3. Reducer State Initialization & Actions (`src/game/engine/gameReducer.js`)

### 3.1 `START_SANDBOX` (`applyStartSandboxTransition`, `lines 1043–1109`)
1. Builds validated payload via `buildSandboxRuntimePayload(action.sandboxConfig)`.
2. Always starts on **`targetLevel = DEFAULT_INITIAL_LEVEL (1)`**; **`levelsCompleted = 0`**, **`cumulativeScore = 0`**, **`completedLevelScores = {}`**, increments `runId`.
3. Resolves **`baseSeed`**:
   - Explicit `action.baseSeed`, else normalized `payload.config.seed` (fixed seed mode), else `generateFreshBaseSeed(...)` (random seed mode).
4. Resolves `levelConfig = getLevelConfig(1, baseSeed)` and `objectivesEnabled = action.objectivesEnabled ?? payload.objectivesEnabled`.
5. Invokes `generateMaze({ seed: levelSeed, baseSeed, level: 1, objectivesEnabled, sandboxConfig: payload.config })`.
6. Sets reducer flags:
   - **`isSandbox: true`**
   - **`gameMode: GAME_MODES.SANDBOX ('sandbox')`**
   - **`sandboxConfig: payload.config`**
   - **`sandboxPayload: payload`**

### 3.2 Victory Behavior in Sandbox (`App.jsx`, `VictoryModal.jsx`)
- There is **no "Next Level" progression** button in Sandbox: `VictoryModal.jsx` renders **`Return to Sandbox`** as the primary CTA (`data-testid="victory-return-sandbox-btn"`), alongside **`Replay Test`** and **`Main Menu`**.
- `VictoryModal` displays `"Sandbox Test Complete"` and the banner badge `Mode: Developer Sandbox → Progression: Isolated Test Run`.

---

## 4. Restart Flows (`src/App.jsx:1490-1607`)

### 4.1 Restart (Same Seed) — `handleRestartSandboxSameSeed()`
- Available from Pause (`Restart (Same Seed)`), Game Over (`Restart (Same Seed)`), Victory (`Replay Test`), and `SandboxDiagnosticsModal`.
- Sets `arrivalEntryPath = ARRIVAL_ENTRY_PATHS.REPLAY_LEVEL`.
- Clears pause/settings/diagnostics overlays and timers, calls `getAutosaveController().markSessionBoundary()`, and dispatches **`createReplayLevelAction(current)`**, regenerating/re-mounting the exact same `baseSeed` + `sandboxConfig`.
- Note: intentionally **preserves `devBrightnessOverride`** if the developer toggled it ON while iterating on the same seed.

### 4.2 Restart (New Seed) — `handleRestartSandboxNewSeed()`
- Available from Pause (`Restart (New Seed)`), Game Over (`New Seed`), and `SandboxDiagnosticsModal`.
- Resets `devBrightnessOverride` back to `false`.
- Generates `freshSeed = generateFreshBaseSeed(current.baseSeed)`.
- If the active `sandboxConfig.seed` was pinned (`!== null`), updates `setSandboxSeed(nextConfig, freshSeed)` and persists to `localStorage` so the new seed stays consistent with UI state; if `seed === null` (Random Seed mode), keeps `seed: null` while passing `baseSeed: freshSeed` to `createStartSandboxAction()`.

### 4.3 Deep Link to Manual Editor — `handleOpenManualEditorFromSandbox(focusCoord)`
- Triggered inside `SandboxDiagnosticsModal` when inspecting a failed/navigable placement at `(row, col)`.
- Captures the live run's active `baseSeed`, stores `manualEditorRequest = { open: true, focusCoord, seed }`, and invokes `handleReturnToSandboxConfig()`, which dismounts gameplay back to `DeveloperSandboxView` and opens `ManualGridEditorModal` focused directly on that seed and cell coordinate.

---

## 5. Engine Mount, Maze Swap & Disposal Cleanup (`MazeSceneEngine.js`)

### 5.1 Engine Sandbox Sync (`lines 490–496, 10266–10283, 10313–10345, 10571–10601`)
- **`setSandboxConfig(sandboxPayload)`:** Updates `isSandboxMode`, `gameMode`, `sandboxConfig`, `sandboxSummary`; automatically disables `_devBrightnessOverride` if leaving sandbox or entering production.
- **`clearMaze()`:** Detaches colliders, clears `_environmentalProps` / `_hazardDecoys`, calls `collectibleManager.setMaze(null)`, `horrorDirector.setMaze(null)`, `audioEngine.setMaze(null)`, `cameraRig.setMaze(null)`, resets environment lighting, and turns off `_devBrightnessOverride` if `!this.isSandboxMode`.
- **`resetCombat(options)` (`lines 6616–6690`):** Restores full health, stamina (`100`), battery (`100`), flashlight (`false`), flare projectiles/weapon state, clears `_activeEffects` and `_soundEvent`, syncs exit gate lock, and resets all 18+ hazard/hiding controllers.
- **`dispose()` (`lines 12158–12430`):** Stops RAF loop, nulls all React event callbacks, cancels transitions, calls `clearMaze()` and `clearPlayer()`, disposes `HorrorDirector`, `CollectibleManager`, `EnemyManager`, `HazardManager`, `HidingSpotManager`, `HorrorAudioEngine`, every prop/hazard/hiding controller, `FirstPersonWeaponRig`, `PlayerAnimator`, `CameraRig`, Three.js spotlight/environment shadow maps, geometries, and materials.

### 5.2 Returning to Sandbox Config or Main Menu (`resetGameplaySessionToStart`, `App.jsx:1327-1373`)
- Cancels level transitions, arrival timeouts, and spawn sequences (`viewportEngineRef.current?.cancelSpawnSequence?.({ forceNotify: false })`).
- Stops pause ambience immediately (`pauseAmbienceRef.current?.stopImmediate()`).
- Resets all modal states + `devBrightnessOverride = false` + `isMazeReady = false`.
- Calls `getAutosaveController().markSessionBoundary()`, sets `gameLaunchState = 'start'`, dispatches `createNewGameAction(current)`, and switches `initialStartView` to `'dev-sandbox'` (for `Return to Sandbox`) or `'menu'` (for `Main Menu`), syncing `?sandbox=1` accordingly.

---

## 6. Cloud-Save, Autosave & Progression Exclusion Map

Sandbox Mode is quarantined from all persistent player progression across **six independent guards**:

| Guard Location | Check / Behavior |
| :--- | :--- |
| **`src/game/engine/autosaveController.js` (`line 152, 428`)** | `if (gameState.isSandbox || gameState.gameMode === GAME_MODES.SANDBOX) return false` — autosave scheduler never arms or writes in Sandbox. |
| **`src/game/engine/unsavedProgress.js` (`line 211`)** | Returns `false` immediately for Sandbox sessions — leaving Sandbox never triggers campaign "unsaved progress" warnings. |
| **`src/services/cloudSaveService.js` (`lines 1149–1160, 1890–1905, 2535–2563`)** | Rejects serialization/upload of any payload with `isSandbox`, `sandboxConfig`, `sandboxPayload`, or `gameMode !== 'standard'` with `INVALID_PAYLOAD`. |
| **`src/game/engine/cloudSaveRestoration.js` (`lines 243–253, 453–454`)** | Returns `unsupported_mode` failure if a corrupted/legacy document contains any Sandbox flags. |
| **`src/game/engine/gameReducer.js` (`lines 2681–2728`)** | `RESTORE_CLOUD_SAVE` ignores any state carrying `isSandbox`, `sandboxConfig`, `sandboxPayload`, or `gameMode !== 'standard'`, and explicitly stamps `isSandbox: false, gameMode: 'standard'` on valid restores. |
| **`src/components/save/SaveLoadView.jsx` (`lines 291–336, 1167–1185`)** | Displays warning banner (`data-testid="saveload-sandbox-notice"` — *"Developer Sandbox Active"*) and blocks saving Sandbox runs to campaign cloud slots (allows switching to Load Game to load a standard run). |
| **`src/App.jsx` (`lines 2710–2720`)** | Suppresses `<AutosaveStatusIndicator />` rendering while `state.isSandbox` is true. |
| **`firestore.rules` (referenced by `sandboxAccess.js:19-20`)** | Server-side Firestore Security Rules enforce `gameState.gameMode == 'standard'`. |
