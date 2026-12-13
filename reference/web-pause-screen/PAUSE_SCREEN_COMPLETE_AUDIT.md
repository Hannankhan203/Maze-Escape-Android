# THE ABYSS — Web Pause Screen Complete Technical & Visual Audit

> **Source of Truth**: Original web version of **THE ABYSS** (`src/` & `index.html`).  
> **Scope**: Complete audit of production implementation only. No web production files were modified.  
> **Notation**: Throughout this audit, **Source-Defined Values** (exact literals, CSS rules, constants, conditions, and expressions directly extracted from source files) are explicitly separated from **Observations / Inferred Behavior** (browser runtime behavior or architectural implications).

---

## 1. Executive Overview

The Pause Screen in **THE ABYSS** is a full-viewport overlay (`position: fixed; inset: 0; z-index: 35`) rendered lazily on top of the frozen 3D WebGL maze viewport (`MazeViewport3D`) while keeping the active gameplay session mounted in memory.

Key architectural characteristics established from source:

- **Single authoritative trigger on Web**: Pause is toggled via a customizable keyboard shortcut (`settings.controls.keyBindings.pause`, default `'p'`, defined in `src/game/three/threeConfig.js:184` and handled in `src/App.jsx:904–956`). There is **no on-screen HUD Pause button** in `src/components/game/MazeViewport3D.jsx`.
- **Desktop-only web gate**: The web bootstrap (`src/main.jsx` + `src/utils/deviceSupport.js`) blocks all touch-capable devices with `TouchUnsupportedScreen`. Consequently, the web Pause Screen has no touch-specific pause gesture or HUD button.
- **Instant simulation, timer, input, and gameplay-audio freeze**: Opening Pause sets `controlsEnabled = false` and `audioPaused = true` in `src/App.jsx:621–626`, which stops keyboard/mouse/pointer-lock/fullscreen input, freezes `MazeSceneEngine` (`setPaused(true)`), stops `requestAnimationFrame`, pauses `HorrorAudioEngine` and `HorrorDirector`, stops the drift-free run stopwatch (`useRunTimer`), suspends the 200 ms ability cooldown loop (`TICK_ABILITIES`), and gates off cloud autosaves.
- **Dedicated procedural Pause ambience**: While paused, `src/game/three/PauseMenuAmbienceController.js` starts immediately (`startImmediate()`, 10 ms anti-click ramp) using the singleton Web Audio context (`src/game/three/sharedAudioContext.js`), playing a 3-bed claustrophobic underground facility soundscape with dual-tap vault echo and two sparse irregular event channels.
- **Unified full-screen menu + 6 embedded sub-pages + Auth modal**: `src/components/game/PauseScreen.jsx` shares visual DNA with the Start Screen (`.lv-start-screen.lv-start-screen--pause`, full-bleed background photograph with dark gradient scrim) and internally switches between the root menu (`'menu'`) and six full-page sub-views (`'save-game'`, `'load-game'`, `'abilities'`, `'settings'`, `'how-to-play'`, `'about'`), plus an embedded `AuthModal` (rendered via `Modal` at `z-index: 50`).
- **Live settings editing while paused**: Adjusting audio, controls, graphics, FOV, or accessibility in Pause -> Settings immediately updates `PauseMenuAmbienceController` (audio) and re-renders a single frozen frame in `MazeSceneEngine` (`if (this.isPaused) this.renderFrame()`) for FOV/graphics/high-contrast changes, while syncing to `localStorage` and Firestore (`useCloudSettingsSync`).

---

## 2. Complete Component Hierarchy

```text
RootErrorBoundary (src/components/common/RootErrorBoundary.jsx)
└── AuthProvider (src/context/AuthContext.jsx)
    └── App (src/App.jsx)
        └── GameShell (src/components/layout/GameShell.jsx)
            ├── MazeViewport3D (src/components/game/MazeViewport3D.jsx)  [remains mounted & frozen underneath]
            │   ├── <canvas> host (MazeSceneEngine — paused)
            │   ├── CenterCrosshair (hidden when isPaused === true)
            │   ├── AudioSubtitlesOverlay (unsubscribed & cleared when paused === true)
            │   └── HUD overlays (z-index: 20–25; wake/incap notices hidden when audioPaused === true)
            │
            └── LazyChunkBoundary (src/components/common/LazyChunkBoundary.jsx)  [custom Pause fallback UI]
                └── React.Suspense (fallback={null})
                    └── PauseScreen (src/components/game/PauseScreen.jsx) [key={isPauseOpen ? 'open' : 'closed'}]
                        ├── <div className="lv-start-backdrop" aria-hidden="true" />
                        │
                        ├── [WHEN activeView === 'menu']
                        │   ├── AccountStatusBar (src/components/auth/AccountStatusBar.jsx, placement="pause")
                        │   └── <div className="lv-start-container" data-testid="pause-actions">
                        │       ├── <header className="lv-start-header">
                        │       │   ├── <h1 className="lv-start-title">GAME PAUSED</h1>
                        │       │   └── <p className="lv-start-subtitle">Labyrinth Paused</p>
                        │       └── <div className="lv-start-actions lv-start-actions--pause [lv-start-actions--sandbox]">
                        │           ├── Button: "Save Game"
                        │           ├── Button: "Load Game"
                        │           ├── Button: "Abilities"
                        │           ├── Button: "Settings"
                        │           ├── Button: "How to Play"
                        │           ├── Button: "About / Credits"
                        │           ├── Button: "Restart" (or "Restart (Same Seed)" in Sandbox)
                        │           ├── [Sandbox only] Button: "Restart (New Seed)"
                        │           ├── [Sandbox only] Button: "Sandbox Config"
                        │           ├── [If onMainMenu] Button: "Main Menu"
                        │           └── Button#pause-resume-btn (variant="primary", spans 2 cols >=480px): "Resume"
                        │
                        ├── [WHEN activeView !== 'menu'] (<div className="lv-start-page">)
                        │   └── <div className="lv-start-page__inner">
                        │       ├── <header className="lv-start-page__header">
                        │       │   ├── <div className="lv-start-page__heading"> (Title + Subtitle)
                        │       │   └── Button (variant="secondary", size="sm"): "Back"
                        │       └── <div className="lv-start-page__body">
                        │           └── <div className="lv-start-page__content">
                        │               ├── ['save-game' | 'load-game'] -> SaveLoadView (src/components/save/SaveLoadView.jsx)
                        │               │   ├── Inline Overwrite Confirm (role="alertdialog", data-save-load-overlay="true")
                        │               │   ├── Inline Unsaved Progress Confirm (role="alertdialog", 3 actions)
                        │               │   ├── Inline Delete Confirm (role="alertdialog", data-save-load-overlay="true")
                        │               │   ├── Optional Slot Label Bar (save mode)
                        │               │   ├── Autosave Slot Section (load mode only)
                        │               │   └── Manual Save Slots 1–5 Grid
                        │               ├── ['abilities'] -> AbilitiesContent (src/components/game/AbilitiesContent.jsx)
                        │               │   ├── Counters (Keys + Soul Shards)
                        │               │   └── 12 Collectible/Power-up Status Cards
                        │               ├── ['settings'] -> SettingsView (src/components/settings/SettingsView.jsx)
                        │               │   ├── Sidebar Category Tabs (Audio, Mouse & Controls, Graphics, Gameplay)
                        │               │   ├── Sliders, ToggleSwitch, Segmented Controls, Keybind Table (incl. Pause)
                        │               │   └── Footer ("Reset Defaults" only; Back button hidden via showFooterBack={false})
                        │               ├── ['how-to-play'] -> HowToPlayContent (src/components/game/HowToPlayContent.jsx)
                        │               └── ['about'] -> AboutContent (src/components/game/AboutContent.jsx)
                        │
                        └── AuthModal (src/components/auth/AuthModal.jsx)  [always mounted in PauseScreen root]
                            └── Modal (src/components/common/Modal.jsx, z-index: 40/50, isLaunchGate={false})
                                └── Modes: 'profile' | 'sign_in' | 'create_account' | 'convert_guest'
```

---

## 3. Source File Inventory

52 production source files and 1 supporting image asset were identified as part of the complete Pause Screen surface and its directly coupled runtime systems. Every file has been copied verbatim into `reference/web-pause-screen/source/` and cataloged in full in `PAUSE_SCREEN_FILE_MANIFEST.md`.

- **Core Pause UI & Sub-Views (8)**: `PauseScreen.jsx`, `AbilitiesContent.jsx`, `HowToPlayContent.jsx`, `AboutContent.jsx`, `SettingsView.jsx`, `useSettingsViewController.js`, `settingsConfig.js`, `SaveLoadView.jsx`
- **Account & Auth UI (5)**: `AccountStatusBar.jsx`, `AuthModal.jsx`, `AuthContext.jsx`, `useAuth.js`, `authErrors.js`
- **Common UI Primitives (7)**: `Button.jsx`, `Modal.jsx`, `modalEscape.js`, `modalFocus.js`, `ToggleSwitch.jsx`, `LazyChunkBoundary.jsx`, `GameShell.jsx`
- **App State, Viewport, Timers & Input Hooks (7)**: `App.jsx`, `MazeViewport3D.jsx`, `AudioSubtitlesOverlay.jsx`, `centerCrosshairState.js`, `useRunTimer.js`, `useContinuousInput.js`, `useCloudSettingsSync.js`
- **Audio, 3D Engine Pause, Input Controllers & Mechanics (11)**: `PauseMenuAmbienceController.js`, `sharedAudioContext.js`, `audioSynthesis.js`, `MazeSceneEngine.js`, `HorrorAudioEngine.js`, `HorrorDirector.js`, `threeConfig.js`, `fullscreenController.js`, `viewportPointerCapture.js`, `runTimer.js`, `collectiblesConfig.js`
- **Save/Restore, Services, Persistence & Platform Gate (6)**: `unsavedProgress.js`, `cloudSaveRestoration.js`, `cloudSaveService.js`, `cloudSettingsService.js`, `persistence.js`, `deviceSupport.js`
- **Stylesheets & Font Loader (8)**: `index.html`, `tokens.css`, `global.css`, `components.css`, `maze.css`, `settings.css`, `saveLoad.css`, `auth.css`
- **Assets (1)**: `src/assets/images/start_screen_background_1795627907701.jpg`

---

## 4. Dependency Relationships

```text
App.jsx (owns isPauseOpen, settings, state, runTimer, pauseAmbienceRef)
 ├── Keyboard listener (pauseKeyToken = settings.controls.keyBindings.pause || 'p')
 ├── Derives:
 │    ├── isPauseMenuActive = playing && isPauseOpen && !hasWon && !isGameOver && !isArrivalLocked
 │    ├── isMenuModalOpen   = playing && (isPauseOpen || isSettingsOpen) && !hasWon && !isGameOver && !isArrivalLocked
 │    ├── isAnyModalOpen    = isMenuModalOpen || sandboxDiagnostics || isArrivalLocked || hasWon || isGameOver
 │    ├── controlsEnabled   = playing && !isAnyModalOpen && !viewportError
 │    └── audioPaused       = !playing || isMenuModalOpen
 ├── Controls PauseMenuAmbienceController (startImmediate / stopImmediate / setSettings / dispose)
 │    └── Depends on sharedAudioContext.js + audioSynthesis.js (createNoiseBuffer)
 ├── Controls useRunTimer (isPaused = !isPlaying || isAnyModalOpen)
 │    └── Depends on runTimer.js
 ├── Controls TICK_ABILITIES interval & Autosave timers (both skipped when isAnyModalOpen)
 ├── Triggers useCloudSettingsSync.retryCloudSync() whenever isPauseOpen transitions to true
 ├── Passes controlsEnabled & audioPaused to MazeViewport3D
 │    ├── Calls engine.setPaused(audioPaused || showDiagnosticsModal || (!controlsEnabled && !isEngineAnimatedSequence))
 │    │    ├── Cancels RAF, halts stepFrame(), interrupts 6 active hazard-clearing controllers
 │    │    ├── Calls HorrorAudioEngine.setPaused(true)
 │    │    ├── Calls HorrorDirector.setPaused(true)
 │    │    └── Calls EnvironmentalFurnitureController.setPaused(true)
 │    ├── Exits Pointer Lock & Fullscreen (fullscreenController.js)
 │    ├── Disables useContinuousInput (resets held keys, removes key listeners)
 │    ├── Disables viewportPointerCapture (releases RMB aim, cancels drag-look, blocks clicks/wheel)
 │    └── Hides CenterCrosshair, AudioSubtitlesOverlay, and enemy incapacitation/wake notices
 └── Lazy-mounts PauseScreen (key={isPauseOpen ? 'open' : 'closed'}) inside LazyChunkBoundary + Suspense
      ├── AccountStatusBar -> useAuth() -> opens AuthModal
      ├── AuthModal -> Modal (modalEscape.js, modalFocus.js) -> useAuth()
      ├── SaveLoadView -> useAuth(), cloudSaveService.js, runTimer.js, App save/load callbacks (unsavedProgress.js, cloudSaveRestoration.js)
      ├── SettingsView -> useSettingsViewController.js, settingsConfig.js, threeConfig.js, ToggleSwitch.jsx -> App live setting handlers
      ├── AbilitiesContent -> collectiblesConfig.js, threeConfig.js (formatKeyTokenLabel)
      ├── HowToPlayContent (static JSX)
      └── AboutContent (static JSX)
```

---

## 5. Visual Design Specification

### 5.1 Design Tokens (Source-Defined — `src/styles/tokens.css`)

| Category | Token | Exact Value |
|---|---|---|
| **Backgrounds** | `--bg-canvas` | `#05070b` |
| | `--bg-surface` | `#0c1018` |
| | `--bg-surface-elevated` | `#121824` |
| | `--bg-surface-subtle` | `#080b11` |
| **Borders** | `--border-subtle` | `#1e283b` |
| | `--border-strong` | `#2e3d57` |
| **Text** | `--text-primary` | `#edf2fa` |
| | `--text-secondary` | `#94a3b8` |
| | `--text-muted` | `#64748b` |
| **Accents** | `--accent-primary` | `#e11d48` |
| | `--accent-primary-hover` | `#be123c` |
| | `--accent-primary-soft` | `rgba(225, 29, 72, 0.16)` |
| | `--accent-cyan` | `#22d3ee` |
| | `--accent-emerald` | `#10b981` |
| | `--accent-amber` | `#f59e0b` |
| | `--accent-danger` | `#ef4444` |
| **Typography** | `--font-sans` | `'Inter', system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif` |
| | `--font-display` | `'Space Grotesk', 'Inter', system-ui, sans-serif` |
| | `--font-mono` | `'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, monospace` |
| **Radii** | `--radius-sm` / `--radius-md` / `--radius-lg` / `--radius-xl` / `--radius-pill` | `4px` / `6px` / `10px` / `14px` / `999px` |
| **Spacing** | `--space-1` through `--space-12` | `4px, 8px, 12px, 16px, 20px, 24px, 32px, 40px, 48px` |
| **Shadows** | `--shadow-sm` / `--shadow-md` / `--shadow-lg` | `0 2px 6px rgba(0,0,0,0.5)`, `0 12px 32px rgba(0,0,0,0.65)`, `0 24px 64px rgba(0,0,0,0.8)` |
| | `--shadow-glow-primary` | `0 0 24px rgba(225, 29, 72, 0.4)` |
| **Transitions** | `--transition-fast` / `--transition-normal` / `--transition-slow` | `120ms` / `200ms` / `320ms` `cubic-bezier(0.22, 1, 0.36, 1)` |
| **Z-Index Layers** | `--z-base` / `--z-board` / `--z-hud` / `--z-backdrop` / `--z-modal` / `--z-toast` | `1` / `10` / `20` / `40` / `50` / `60` |

### 5.2 Complete Z-Index Stacking Context (Source-Defined)

| Layer | Z-Index | Source File |
|---|---|---|
| Base / 3D Canvas | `1` / `10` | `tokens.css:113–114` |
| Autosave Status Indicator | `15` | `saveLoad.css` |
| Audio Subtitles Overlay | `19` | `maze.css` |
| Gameplay HUD & Minimap / Widgets | `20`–`25` | `tokens.css:115`, `maze.css` |
| **Pause Screen (`.lv-start-screen--pause`)** | **`35`** | **`maze.css:2022`** |
| Modal Backdrop (`AuthModal`, Victory, Game Over) | `40` (`--z-backdrop`) | `tokens.css:116`, `components.css:126` |
| Modal Dialog (`AuthModal`, Victory, Game Over) | `50` (`--z-modal`) | `tokens.css:117`, `components.css:143` |
| Toast | `60` (`--z-toast`) | `tokens.css:118` |
| Elevator Level Transition Overlay | `950` | `maze.css` |
| Start Transition Overlay | `1000` | `maze.css` |

> **Observation**: Placing Pause Screen at `z-index: 35` ensures it completely covers all gameplay HUD widgets (`20–25`), subtitles (`19`), and autosave badges (`15`), while allowing `AuthModal` (`40/50`) and any Victory/Game Over/Transition overlay to stack cleanly above Pause.

### 5.3 Overall Layout, Background & Overlay (Source-Defined)

- **Root container** (`.lv-start-screen.lv-start-screen--pause`, `src/components/game/PauseScreen.jsx:200–213` + `src/styles/maze.css:1950–2047`):
  - `position: fixed; inset: 0; z-index: 35;`
  - `width: 100%; height: 100vh; height: 100dvh; max-height: 100dvh;`
  - `display: flex; flex-direction: column; align-items: center; justify-content: center;`
  - `padding: clamp(12px, 2.4vh, 24px) var(--space-6);` (24px horizontal)
  - `overflow-y: auto; overflow-x: hidden; overscroll-behavior: contain;`
  - **Inline background style** (`PauseScreen.jsx:206–212`):
    - `backgroundImage: linear-gradient(rgba(5, 7, 11, 0.76), rgba(5, 7, 11, 0.90)), url(${bgImage})`
    - `backgroundSize: 'cover'`, `backgroundPosition: 'center'`, `backgroundRepeat: 'no-repeat'`
    - Asset: `src/assets/images/start_screen_background_1795627907701.jpg`
  - **Atmospheric radial backdrop** (`.lv-start-backdrop`, `maze.css:1966–1971, 2035–2038`):
    - `position: fixed; inset: 0; pointer-events: none; z-index: 0;`
    - `background: radial-gradient(circle at 50% 35%, rgba(225, 29, 72, 0.14) 0%, transparent 65%), radial-gradient(circle at 20% 80%, rgba(16, 185, 129, 0.05) 0%, transparent 50%);`
- **Important Visual Note (Source-Defined)**: Unlike some games that blur the live 3D canvas directly, THE ABYSS web Pause Screen uses a **full-bleed opaque-scrim background image** (`rgba(5, 7, 11, 0.76)` to `0.90` over `start_screen_background_1795627907701.jpg`) with NO `backdrop-filter` on the root Pause container. (Semi-transparent frosted blur `backdrop-filter: blur(10px)` / `blur(12px)` is used on individual panels such as `AccountStatusBar`, `.lv-start-page__inner`, and `Modal` backdrop.)

### 5.4 Pause Main Menu Layout & Typography (Source-Defined)

- **Account Status Bar** (`AccountStatusBar.jsx` with `placement="pause"`, `auth.css:202–265`):
  - Positioned above menu container (`width: 100%; max-width: 720px; margin-bottom: var(--space-4); z-index: 2;`).
  - Flex row, `justify-content: space-between; align-items: center; gap: 12px; padding: 10px 14px; border-radius: 10px;`.
  - Background: `rgba(12, 16, 24, 0.78); border: 1px solid rgba(46, 61, 87, 0.75); backdrop-filter: blur(10px);`.
  - Shows status dot (emerald `#10b981` for email account, amber `#f59e0b` for anonymous guest, muted `#64748b` for signed out), identity label (email / `Guest Session` / `Not Signed In`), and action buttons (`Account` / `Upgrade` / `Sign In`).
  - Hidden when `activeView !== 'menu'`.
- **Menu Container** (`.lv-start-screen--pause .lv-start-container`, `maze.css:1973–1986, 2040–2047`):
  - `position: relative; z-index: 1; width: 100%; max-width: 720px; margin: auto 0;`
  - `display: flex; flex-direction: column; align-items: center; text-align: center; gap: clamp(14px, 2.4vh, 26px);`
- **Header** (`.lv-start-header`):
  - Title (`<h1>` `"GAME PAUSED"`):
    - `font-family: var(--font-display)` (`Space Grotesk`)
    - `font-size: clamp(2.1rem, 5.5vw, 3.6rem)` (Note: `.lv-start-title` base is `clamp(2.5rem, 6vw, 4.25rem)`, overridden on short viewports; base `font-weight: 800` — **Observation**: `index.html` loads Space Grotesk weights `500` and `700`, so `800` is browser-synthesized faux-bold from `700`).
    - `letter-spacing: 0.14em; text-transform: uppercase; line-height: 1.05; color: var(--text-primary) (#edf2fa);`
    - `text-shadow: 0 0 40px rgba(225, 29, 72, 0.35);`
  - Subtitle (`<p>` `"Labyrinth Paused"`):
    - `font-family: var(--font-sans)` (`Inter`), `font-size: clamp(0.85rem, 1.5vw, 1.05rem);`
    - `color: var(--text-secondary) (#94a3b8); letter-spacing: 0.18em; text-transform: uppercase;`
- **Action Button Grid** (`.lv-start-actions.lv-start-actions--pause`, `maze.css:2049–2071`):
  - `width: 100%; max-width: 600px; display: grid; grid-template-columns: 1fr; gap: 12px;`
  - At `@media (min-width: 480px)`: `grid-template-columns: repeat(2, minmax(0, 1fr));`
  - Resume button (`#pause-resume-btn` / `[data-testid="pause-resume-btn"]`): `grid-column: 1 / -1;` (spans full 2-column width at `>=480px`).
  - Exact button order (all `size="lg"`, `fullWidth`):
    1. `Save Game` (`secondary`)
    2. `Load Game` (`secondary`)
    3. `Abilities` (`secondary`)
    4. `Settings` (`secondary`)
    5. `How to Play` (`secondary`)
    6. `About / Credits` (`secondary`)
    7. `Restart` (`secondary`) — label changes to `Restart (Same Seed)` when `isSandbox === true`
    8. *(Sandbox only, if `onRestartNewSeed`)* `Restart (New Seed)` (`secondary`)
    9. *(Sandbox only, if `onReturnToSandbox`)* `Sandbox Config` (`secondary`)
    10. *(If `onMainMenu`)* `Main Menu` (`secondary`)
    11. `Resume` (`primary`, `id="pause-resume-btn"`, `data-testid="pause-resume-btn"`)

### 5.5 Button Visual States (Source-Defined — `src/styles/components.css:1–123`)

- **Base `.lv-btn`**:
  - `font-family: var(--font-sans); font-weight: 600; border-radius: var(--radius-md) (6px);`
  - `border: 1px solid transparent; cursor: pointer; user-select: none; white-space: nowrap;`
  - `transition: background-color 120ms, border-color 120ms, color 120ms, box-shadow 120ms, transform 60ms ease-out;`
  - **Pressed (`:active:not(:disabled)`)**: `transform: translateY(2px);`
  - **Focus (`:focus-visible`)**: `outline: 2px solid var(--accent-primary) (#e11d48); outline-offset: 2px;` (global.css)
  - **Disabled**: `opacity: 0.45; cursor: not-allowed; pointer-events: none;`
- **Size `.lv-btn--lg`** (used on all Pause menu actions):
  - `height: 46px` (note `.lv-start-actions--pause .lv-btn` sets `min-height: 50px` on standard desktop height), `padding: 0 24px; font-size: 0.9375rem; letter-spacing: 0.03em;`
- **Size `.lv-btn--sm`** (used on sub-page `Back` button):
  - `height: 32px; padding: 0 12px; font-size: 0.8125rem;`
- **Variant `.lv-btn--primary`** (`Resume` button, primary modal confirms):
  - Idle: `background: var(--accent-primary) (#e11d48); color: #ffffff; border-color: #f43f5e; box-shadow: 0 2px 10px rgba(225, 29, 72, 0.3);`
  - Hover: `background: var(--accent-primary-hover) (#be123c); box-shadow: 0 0 20px rgba(225, 29, 72, 0.45);`
- **Variant `.lv-btn--secondary`** (all other Pause menu buttons & sub-page `Back`):
  - Idle: `background: rgba(18, 24, 36, 0.85); color: var(--text-primary) (#edf2fa); border-color: var(--border-strong) (#2e3d57);`
  - Hover: `background: #1a2233; border-color: #435578;`
- **Variant `.lv-btn--ghost`** (secondary dismiss / cancel buttons in dialogs):
  - Idle: `background: transparent; color: var(--text-secondary) (#94a3b8);`
  - Hover: `background: rgba(255, 255, 255, 0.06); color: var(--text-primary);`
- **Variant `.lv-btn--danger`** (permanent delete confirm in Save/Load):
  - Idle: `background: rgba(239, 68, 68, 0.16); color: #fca5a5; border-color: rgba(239, 68, 68, 0.5);`
  - Hover: `background: rgba(239, 68, 68, 0.28); border-color: #ef4444; color: #ffffff;`

### 5.6 Embedded Sub-Page Shell & Sub-View Styling (Source-Defined — `src/styles/settings.css:627–940`, `maze.css:1723–1905`, `saveLoad.css`)

- **Sub-Page Wrapper** (`.lv-start-screen--pause .lv-start-page`):
  - `width: 100%; height: 100%; display: flex; justify-content: center; align-items: stretch; z-index: 1; overflow: hidden;`
- **Inner Card** (`.lv-start-page__inner`):
  - `width: 100%; max-width: 960px; max-height: 100%; display: flex; flex-direction: column;`
  - `background: rgba(12, 16, 24, 0.88); border: 1px solid var(--border-strong) (#2e3d57); border-radius: var(--radius-xl) (14px);`
  - `backdrop-filter: blur(12px); box-shadow: var(--shadow-lg); overflow: hidden;`
- **Sub-Page Header** (`.lv-start-page__header`):
  - Flex row, `justify-content: space-between; align-items: center; gap: 16px; padding: 20px 24px;`
  - `border-bottom: 1px solid var(--border-subtle) (#1e283b); background: rgba(8, 11, 17, 0.65);`
  - Title: `Space Grotesk`, `clamp(1.25rem, 2.5vw, 1.65rem)`, `font-weight: 700`, `letter-spacing: 0.1em`, `text-transform: uppercase`.
  - Subtitle: `Inter`, `0.85rem`, `color: var(--text-secondary)`.
  - Right action: `<Button variant="secondary" size="sm">Back</Button>` (disabled while `isSaveLoadBusy === true`).
- **Sub-Page Scrollable Body** (`.lv-start-page__body`):
  - `flex: 1 1 auto; min-height: 0; overflow-y: auto; padding: 20px 24px;`
- **Abilities Sub-View** (`maze.css:1723–1905`):
  - Top 2-column counters bar (`.lv-pause-counters`: Keys & Soul Shards, collapses to 1 column at `<=380px`).
  - Detailed collectible grid (`.lv-pause-powerups--detailed`): 3 columns desktop, 2 columns `<=960px`, 1 column `<=640px`.
  - Each card (`.lv-pause-powerup`) shows inline SVG glyph, collectible name, description, live count/status (`Active X.Xs`, `xN`, `Ready`, `Empty`), and rebound hotkey badge (`.lv-pause-powerup__key` in `JetBrains Mono`) for manual abilities (`Q`, `T`, `F`, `E` by default).
  - State modifiers: `--empty` (`opacity: 0.6`), `--active` (emerald border/glow), `--echo_reveal.lv-pause-powerup--ready` (cyan highlight).

### 5.7 Animations, Transitions & Reduced Motion (Source-Defined)

- **Pause Screen Enter/Exit**: **No CSS animation or transition** is defined on `.lv-start-screen--pause` (instant mount/unmount controlled by `if (!isOpen) return null` in `PauseScreen.jsx:197`).
- **Buttons**: `120ms cubic-bezier(0.22, 1, 0.36, 1)` color/border/shadow hover transitions + `60ms ease-out` `translateY(2px)` active press.
- **AuthModal (`Modal.jsx` + `components.css:126–170`)**:
  - Backdrop fade-in: `@keyframes lvFadeIn` (`opacity: 0 -> 1`), `200ms cubic-bezier(0.22, 1, 0.36, 1)`.
  - Dialog slide-up: `@keyframes lvSlideUp` (`opacity: 0, translateY(10px) scale(0.985) -> opacity: 1, translateY(0) scale(1)`), `200ms cubic-bezier(0.22, 1, 0.36, 1)`.
- **Reduced Motion** (`global.css:101–116`): Under `@media (prefers-reduced-motion: reduce)`, all CSS animations and transitions collapse to `0.01ms !important` and `animation-iteration-count: 1 !important`.

### 5.8 Responsive Breakpoints (Source-Defined)

- **Width breakpoints**:
  - `min-width: 480px`: Pause menu action grid shifts from 1 column to 2 columns (`repeat(2, minmax(0, 1fr))`), with `Resume` spanning full width (`grid-column: 1 / -1`).
  - `max-width: 960px`: Abilities grid shifts from 3 columns to 2 columns.
  - `max-width: 780px`: Settings sidebar stacks horizontally above settings content panel.
  - `max-width: 720px`: AccountStatusBar wraps vertically; Save/Load slot grid adapts to 1 column.
  - `max-width: 640px` / `600px`: Abilities grid collapses to 1 column; sub-page padding tightens.
  - `max-width: 380px`: Abilities top counters stack to 1 column.
- **Height breakpoints** (crucial for landscape mobile / compact viewports — `maze.css:2074–2158` & `settings.css:777–939`):
  - `max-height: 800px`: Tightens pause container gap (`14px`), title size (`clamp(1.85rem, 4.2vw, 2.75rem)`), action grid gap (`10px`), button min-height (`44px`).
  - `max-height: 760px` / `720px`: Tightens sub-page header padding and title size.
  - `max-height: 700px` / `620px`: Further compacts pause padding (`10px 16px`), title (`clamp(1.6rem, 3.8vw, 2.25rem)`), button min-height (`40px`).
  - `max-height: 600px`: Ultra-compact mode — button min-height `36px`, grid gap `8px`, title `clamp(1.4rem, 3.4vw, 1.95rem)`.

---

## 6. Complete Interaction & Behavior Specification

### 6.1 Journey 1 — Activating Pause (`src/App.jsx:904–956`)

1. Player presses the configured `pause` key (default `'p'`, customizable in Settings -> Mouse & Controls -> Key Bindings -> `Pause Game`; stored in `settings.controls.keyBindings.pause`).
2. `App.jsx` attaches a `window` `keydown` listener when `gameLaunchState === 'playing'` and `!isArrivalLocked`.
3. Key matching uses `resolveInputKeyToken(event)` (`threeConfig.js:371–378`) compared against `normalizeBindingKeyToken(settings.controls.keyBindings.pause || 'p')`.
4. **Activation Guards (must ALL pass to toggle Pause)**:
   - `!event.repeat` (held key does not rapid-toggle)
   - `!event.ctrlKey && !event.altKey && !event.metaKey` (ignores browser shortcuts)
   - Not during keybind rebinding (`!document.querySelector('[data-keybind-listening="true"]')`)
   - Not when an editable text input/textarea/select/contentEditable is focused (`isEditableTarget(event.target)` — prevents typing `'p'` inside AuthModal or Save Slot Label from closing Pause)
   - Not when `state.hasWon || state.isGameOver || isArrivalLocked || isSettingsOpen || isDiagnosticsOpen`
   - When `isPauseOpen === true`, pressing the Pause key will **NOT** close Pause if any child overlay is active:
     - `[data-auth-overlay="true"]` (AuthModal open)
     - `[data-save-load-overlay="true"]` (Overwrite / Unsaved Progress / Delete confirm dialog open)
     - `[data-save-load-busy="true"]` (Firestore save/load/delete request in flight)
5. When eligible: `event.preventDefault()` is called and `setIsPauseOpen((prev) => !prev)` toggles pause state.
6. **CRITICAL SOURCE DISCREPANCY DOCUMENTED**:
   - `src/components/game/HowToPlayContent.jsx:60` states: *"Press P or Escape at any time to pause or resume your run..."*
   - **Actual source behavior**: In `src/App.jsx:904–956`, **`Escape` does NOT open Pause during gameplay** (only `pauseKeyToken`, default `'p'`, opens Pause; browsers intercept `Escape` to exit Pointer Lock and Fullscreen, and `threeConfig.js:248` lists `'escape'` in `RESERVED_FIXED_KEY_TOKENS`). Once Pause IS open, `PauseScreen.jsx:131–178` listens for `Escape` to navigate back from sub-views to `'menu'` or call `onResume()` when on `'menu'`.

### 6.2 Journey 2 — What Gameplay Systems Stop, Continue, or Change

| System | Behavior When Paused | Exact Source Mechanism |
|---|---|---|
| **3D Simulation & Physics** | **STOPPED** | `MazeSceneEngine.setPaused(true)` cancels `requestAnimationFrame` (`MazeSceneEngine.js:2840–2848`) and `stepFrame()` immediately returns `false` (`11014–11021`). On software WebGL fallback, a low-rate 200 ms idle timer runs without advancing simulation (`433–436`, `12100–12111`). |
| **Player Movement & Sprint** | **STOPPED & CLEARED** | `useContinuousInput.js` resets all held keys and detaches keyboard listeners when `controlsEnabled` is `false`. `MazeSceneEngine` zeroes `_motionSample.moved/isSprinting/actualSpeed`. |
| **Enemies (Wraith, Phantom, Revenant)** | **FROZEN IN PLACE** | Enemy AI, pathing, attack timers, stun/incapacitation timers, and mesh animation only advance inside `stepFrame()`, which does not execute while `this.isPaused === true`. |
| **Hazards & Environmental Props** | **FROZEN + ACTIVE INTERACTIONS INTERRUPTED** | All passive hazard ticks freeze (`stepFrame` halted). Any in-progress player hazard-clearing interaction is **immediately interrupted** with `reason: 'paused'` (`MazeSceneEngine.js:2780–2839`): Electrical Wiring (`interruptNeutralize`), Floor Grate (`interruptSecure`), Wall Collapse (`interruptClear`), Water Tank (`interruptClear`), Suspended Machinery (`interruptClear`), and Ventilation Duct (`interruptClear`). `EnvironmentalFurnitureController.setPaused(true)` freezes ambient furniture animation. |
| **Weapon / Flare Gun** | **FROZEN + AIM RELEASED** | `setWeaponAiming(false)` is called in both `MazeViewport3D.jsx` and `MazeSceneEngine.setPaused(true)`. Reload progress, draw/holster transitions, and recoil decay do not advance while `this.isPaused === true` (`7568–7650`). |
| **Horror Director** | **PAUSED + VISUAL RESET** | `HorrorDirector.setPaused(true)` (`HorrorDirector.js:386–401`) halts `update()`, invalidates decision caches, calls `_restoreBaselineLights()`, calls `_hideSilhouette()`, cancels active `DISTANT_SILHOUETTE` events, and flags `SCRIPTED_SCARE` silhouettes cancelled. |
| **Run Stopwatch Timer** | **PAUSED (ZERO DRIFT)** | `useRunTimer.js` calls `timer.sync(false)` (`runTimer.js:53–61`), committing elapsed ms up to the exact pause timestamp and clearing the 100 ms DOM tick interval. |
| **Timed Abilities / Power-Ups** | **PAUSED** | `App.jsx:862–902` exits its 200 ms `TICK_ABILITIES` `setInterval` effect whenever `isAnyModalOpen` is `true` — remaining durations (Phantom Veil, Time Fragment, Watcher's Eye, Spirit Lantern, Spectral Compass, Echo Reveal) freeze cleanly. |
| **Cloud Autosave** | **GATED OFF** | `App.jsx:1841–2057` skips both level-transition and periodic (15 s / 60 s) autosave scheduling while `isAnyModalOpen` is `true`. |
| **Gameplay Audio** | **STOPPED / SILENCED** | `HorrorAudioEngine.setPaused(true)` zeroes active master gain, silences ceiling light voices, stops active light/ambient/thunder/silhouette/director/enemy/furniture/elevator/duct/player-voice/audition cues, pauses ambient & thunderstorm rain beds, sets music mood to `SILENT`, and clears subtitles (`HorrorAudioEngine.js:2267–2303`). |
| **Pause Menu Ambience** | **STARTED IMMEDIATELY** | `PauseMenuAmbienceController.startImmediate()` starts a dedicated procedural claustrophobic horror soundscape (`App.jsx:640–664`). |
| **HUD / Subtitles / Crosshair** | **COVERED / HIDDEN** | `CenterCrosshair` hidden (`isPaused: Boolean(audioPaused)`), `AudioSubtitlesOverlay` unsubscribed and cleared (`paused={Boolean(audioPaused)}`), enemy incapacitation/wake notices hidden (`!audioPaused`), and remaining HUD covered by Pause overlay (`z-index: 35`). |
| **Settings Sync & Live Preview** | **ACTIVE** | Opening Pause invokes `retryCloudSync()` (`App.jsx:340–344`). Editing settings in Pause -> Settings immediately persists locally, schedules 700 ms debounced cloud write, updates `PauseMenuAmbienceController` smoothly, and triggers a single `renderFrame()` in `MazeSceneEngine` for graphics/FOV/high-contrast changes (`MazeSceneEngine.js:1676, 1838, 9170, 10728`). |

### 6.3 Journey 3 — Player Controls, Pointer Lock & Fullscreen

- `controlsEnabled` becomes `false` (`App.jsx:621`).
- `useContinuousInput.js` removes `keydown`, `keyup`, and `blur` listeners and zeroes all directional/sprint/action key flags.
- `viewportPointerCapture.js` sees `isGameplayInteractive() === false`: releases secondary RMB aim (`setWeaponAiming(false)`), clears active drag-look & releases pointer capture, and ignores `pointerdown`, `pointermove`, `contextmenu`, and `wheel` weapon-switch events.
- `MazeViewport3D.jsx` calls `document.exitPointerLock()` if pointer lock is active, and calls `fullscreenController.exitFullscreen()` when `!controlsEnabled && !isEngineAnimatedSequence`.
- Inside `PauseScreen.jsx`:
  - `useLayoutEffect` / `useEffect` focuses `#pause-resume-btn` on initial open and when returning from any sub-view back to `'menu'`.
  - When `AuthModal` opens over Pause, `Modal.jsx` + `modalFocus.js` traps `Tab` / `Shift+Tab` focus inside the modal and restores focus on close.

### 6.4 Journey 4 — Camera Behavior While Paused

- The Three.js `PerspectiveCamera` and `CameraRig` freeze at their exact pre-pause position, yaw, pitch, and mode (First-Person or Third-Person).
- Mouse movement, wheel scrolling, and camera toggle (`C`) / camera distance (`V`) keys do not move the camera while paused.
- If the player resizes the window or edits **Field of View**, **Third-Person Camera Mode**, **Render Resolution Scale**, **Volumetric Fog**, **Dust Motes**, or **High-Contrast Wall Outlines** inside Pause -> Settings, `MazeSceneEngine` updates the camera/renderer configuration and executes a single static `this.renderFrame()` (`MazeSceneEngine.js:1676, 1838, 9170, 10728`) so the paused scene reflects the change immediately upon resume.

### 6.5 Journey 5 — Enemies, Animations, Hazards & Timers

- Confirmed zero tick progression: `MazeSceneEngine.stepFrame()` returns early before incrementing `_elapsedSec`, combat immunity timers, camera shake decay, enemy AI updates, hazard triggers, or player/weapon animations.
- On resume (`MazeSceneEngine.setPaused(false)` at lines `2849–2862`), `this._lastTimestamp` is reset to `performance.now()` before requesting the next `requestAnimationFrame` frame, preventing any large `dt` spike after a long pause (and `tick()` additionally clamps `delta <= 0.05s` at line `12114`).
- `HorrorAudioEngine.setPaused(false)` enforces minimum resume cooldown floors (`_ambientEventTimer >= 4.0s`, `_thunderEventTimer >= 2.5s`) so ambient scares/thunder do not fire instantaneously on the exact resume frame (`HorrorAudioEngine.js:2305–2317`).

### 6.6 Journey 6 — Audio Architecture During Pause & Resume

- **Shared Context (`src/game/three/sharedAudioContext.js`)**: Single lazily-created browser `AudioContext` shared across Start Screen ambience, Pause Menu ambience, and gameplay `HorrorAudioEngine`. Never closed on pause/resume.
- **Pause Ambience (`src/game/three/PauseMenuAmbienceController.js`)**:
  - **Activation**: `startImmediate()` — builds graph on the shared context and ramps `gateGain` from `0.0001` to `1.0` linearly over `10 ms` (`ANTI_CLICK_START_SEC = 0.010`). Idempotent if already running.
  - **Gain Formula**: `targetSettingsGain = muted ? 0 : clamp(master, 0, 1) * clamp(ambience, 0, 1) * 0.80` (`BASE_PAUSE_AMBIENCE_GAIN = 0.80`).
  - **Master Chain**: `mixBus -> HPF (45 Hz, Q 0.7) -> Peaking EQ (+4.8 dB @ 760 Hz, Q 0.85) -> LPF (3900 Hz, Q 0.68) -> DynamicsCompressor (-14 dB, knee 18, ratio 4, attack 0.012s, release 0.18s) -> gateGain -> settingsGain -> ctx.destination`.
  - **3 Continuous Beds**:
    1. *Sub-pressure drone*: 4 oscillators tuned around F#/C# (`46.25 Hz`, `92.50 Hz`, `69.30 Hz`, detuned beat `46.58 Hz`) through lowpass filter + slow filter & amplitude LFOs.
    2. *Ventilation / shaft airflow*: 4-second looped pink noise (`createNoiseBuffer(ctx, 4.0)`) split into 3 parallel bandpass channels — duct rumble (`125 Hz`), metallic shaft (`440 Hz`), and hollow pipe (`665 Hz`) with LFO modulation.
    3. *Dissonant harmonic tension bed*: 3 sine/triangle oscillators forming minor-second / tritone intervals (`196.0 Hz`, `207.65 Hz`, `277.18 Hz`) through narrow resonant filter with slow breath LFO.
  - **Claustrophobic Vault Echo**: 2-tap feedback delay network (`0.14 s` and `0.23 s`) with damped lowpass return routed into `mixBus`.
  - **2 Sparse Irregular Event Schedulers** (max 2 concurrent active transients total, max 1 per channel):
    - *Industrial channel*: first delay `2.2–4.8 s`, subsequent `6.5–15.0 s` — randomly selects `metallic_knock`, `rusty_scrape`, `structural_groan`, or `pipe_surge`.
    - *Psychological channel*: first delay `4.5–9.0 s`, subsequent `11.0–24.0 s` — randomly selects `breath_whisper`, `reversed_swell`, or `dissonant_shimmer`.
  - **Live Settings**: `setSettings({ muted, master, ambience })` smoothly updates `settingsGain` (`tau = 0.045 s`); muting silences beds/echoes/transients and stops timers; unmuting restarts scheduling if still paused.
  - **Termination**: `stopImmediate()` synchronously cancels timers, detaches the active graph to a retiring pool, ramps retiring `gateGain` to `0.0001` over `10 ms`, and tears down/disconnects all retiring nodes after `18 ms` (`RETIRING_TEARDOWN_DELAY_MS = 18`). Safe across rapid Pause -> Resume -> Pause spamming.

### 6.7 Journey 7 — Selecting Resume

1. Triggered by: clicking `#pause-resume-btn` (`Resume`), pressing `Escape` while `activeView === 'menu'` (and no modal/keybind capture/busy save op), or pressing the `pause` keybinding (`P`) when eligible.
2. Calls `handleResumeFromPause` in `App.jsx` -> `setIsPauseOpen(false)`.
3. Effect cascade:
   - `PauseScreen` unmounts cleanly (and its `key` flips from `'open'` to `'closed'`).
   - `PauseMenuAmbienceController.stopImmediate()` runs immediately.
   - `isPauseMenuActive`, `isMenuModalOpen`, `isAnyModalOpen`, and `audioPaused` return to `false`; `controlsEnabled` returns to `true`.
   - `MazeSceneEngine.setPaused(false)` resets `_lastTimestamp`, restarts `requestAnimationFrame`, unpauses `HorrorAudioEngine`, `HorrorDirector`, and `EnvironmentalFurnitureController`.
   - `useRunTimer` calls `timer.sync(true)` to resume stopwatch without time jump.
   - `TICK_ABILITIES` 200 ms interval and autosave scheduler re-attach.
   - `useContinuousInput` and `viewportPointerCapture` resume accepting input; `CenterCrosshair` and `AudioSubtitlesOverlay` become active again.
4. **Pointer Lock Note (Source-Defined / Browser Requirement)**: Resuming from Pause does **not** automatically re-acquire Pointer Lock or Fullscreen; the player clicks the 3D viewport canvas to re-lock pointer look (standard browser user-gesture policy).

### 6.8 Journey 8 — Every Additional Pause Screen Action

| Action Button | Condition | Exact Behavior |
|---|---|---|
| **Save Game** | Always shown on menu | Switches `activeView` to `'save-game'`. Renders `SaveLoadView` (`mode="save"`, `context="pause"`). Lists Manual Slots 1–5 (Autosave isolated and read-only in Save mode). Allows optional slot label (max 64 chars). Saving to an occupied slot opens an inline `role="alertdialog"` (`data-save-load-overlay="true"`) overwrite confirmation. Blocked if signed out (prompts AuthModal) or in Sandbox mode (displays sandbox banner). While saving, `onBusyChange(true)` locks `Back`, `Escape`, and `P`. |
| **Load Game** | Always shown on menu | Switches `activeView` to `'load-game'`. Renders `SaveLoadView` (`mode="load"`, `context="pause"`). Shows dedicated Autosave slot + Manual Slots 1–5, plus permanent Delete button (with inline confirm) for manual slots. Before loading, checks `hasUnsavedSessionProgress()` (`unsavedProgress.js`): if unsaved progress exists, opens a 3-option inline `role="alertdialog"` (`Save Game` -> switches to Save view; `Load Without Saving` -> restores save; `Cancel`). On successful restoration (`cloudSaveRestoration.js`), `App.jsx` dispatches `RESTORE_CLOUD_SAVE`, resets timer to saved `playtimeMs`, closes Pause (`setIsPauseOpen(false)`), and enters the restored run. |
| **Abilities** | Always shown on menu | Switches `activeView` to `'abilities'`. Renders `AbilitiesContent` showing live Keys (`X / Y` + `LOCKED`/`UNLOCKED` when `objectivesEnabled`), Soul Shards (`X / Y` + `+bonus`), and all 12 collectible/power-up cards with live inventory counts, active countdown timers (frozen at pause value), descriptions, and currently bound hotkey badges. |
| **Settings** | Always shown on menu | Switches `activeView` to `'settings'`. Renders `SettingsView` (`isEmbedded={true}`, `showFooterBack={false}`) with 4 tabs: Audio, Mouse & Controls (including rebinding `Pause Game`), Graphics, Gameplay. Edits apply live, save to `localStorage`, and debounce-sync (700 ms) to Firestore if authenticated. Footer shows `Reset Defaults`. While listening for a keybind (`data-keybind-listening="true"`), `Escape` cancels the rebind instead of leaving Settings. |
| **How to Play** | Always shown on menu | Switches `activeView` to `'how-to-play'`. Renders `HowToPlayContent` (8 instructional sections covering Objectives, Movement, Flashlight, Collectibles, Flare Gun, Hazards & Hiding, Enemies, and Controls/Pausing). |
| **About / Credits** | Always shown on menu | Switches `activeView` to `'about'`. Renders `AboutContent` (Facility overview + technical credits). |
| **Restart** / **Restart (Same Seed)** | Always shown (`Restart (Same Seed)` if `isSandbox`) | Calls `onRestart`: in standard mode, calls `handleRestartRun` (closes Pause, resets game state & timer, restarts level); in sandbox mode, calls `handleRestartSandboxSameSeed` (closes Pause, restarts sandbox run with identical seed/config). |
| **Restart (New Seed)** | Only when `isSandbox && onRestartNewSeed` | Calls `handleRestartSandboxNewSeed`: closes Pause, generates fresh seed for current sandbox config, resets timer & engine. |
| **Sandbox Config** | Only when `isSandbox && onReturnToSandbox` | Calls `handleReturnToSandboxConfig`: closes Pause, stops gameplay session, returns to `DeveloperSandboxView` configuration screen. |
| **Main Menu** | When `onMainMenu` provided | Calls `handleReturnToMainMenu` -> `resetGameplaySessionToStart`: closes Pause (`setIsPauseOpen(false)`), stops pause ambience, tears down gameplay viewport, returns to `StartScreen` (`gameLaunchState = 'start'`). Note: No extra confirmation prompt on Main Menu or Restart in web source. |
| **AccountStatusBar Actions** | Visible only on `activeView === 'menu'` | Opens `AuthModal` in `'profile'`, `'convert_guest'`, or `'sign_in'` mode above Pause (`z-index: 50`). Signing in/out or upgrading a guest account updates `AuthContext`, triggers `useCloudSettingsSync` hydration/isolation, and keeps the paused gameplay session intact in memory. |
| **Sub-Page Back Button** | Visible on all 6 sub-views | Sets `activeView` back to `'menu'` (disabled while `isSaveLoadBusy === true`). Triggers focus restoration onto `#pause-resume-btn`. |

### 6.9 Journey 9 — Application Losing or Regaining Focus While Paused

- **Tab hidden (`document.visibilityState === 'hidden'` in `App.jsx:666–705`)**:
  - `pauseAmbienceRef.current?.stopImmediate()` stops Pause ambience immediately.
  - `suspendSharedAudioContext()` suspends the shared Web Audio context.
  - `useRunTimer.js` also listens to `visibilitychange` (already paused, remains paused).
  - `useCloudSettingsSync.js` flushes any pending debounced settings save immediately on `visibilitychange` (`hidden`) and `pagehide`.
- **Tab visible again (`document.visibilityState === 'visible'`)**:
  - `isPauseOpen` remains `true` (gameplay stays safely paused; never auto-resumes).
  - `resumeSharedAudioContext()` resumes audio context, and because `isPauseMenuActiveRef.current === true`, `pauseAmbienceRef.current?.startImmediate()` restarts the Pause Menu ambience.
  - `useCloudSettingsSync.js` calls `retryCloudSync()`.
- **Window `blur` while paused**:
  - Gameplay controls are already detached (`controlsEnabled === false`); Pause stays open.

### 6.10 Journey 10 — Interaction with Transitions & Other Overlays

- **Start Transition / Spawn Sequence (`ElevatorExitSequence`) / Arrival Lock (`isArrivalLocked`)**:
  - `isArrivalLocked` blocks Pause activation (`App.jsx:908`) and forces `isPauseMenuActive` / `PauseScreen isOpen` to `false`.
  - When a spawn sequence starts (`handleSpawnSequenceChange(true)`), `App.jsx` explicitly closes Pause (`setIsPauseOpen(false)`).
- **Victory / Game Over / Extraction**:
  - `!state.hasWon && !state.isGameOver` gates Pause off; `handleExtractionComplete` closes Pause (`setIsPauseOpen(false)`).
- **Developer Sandbox Diagnostics Modal (`isDiagnosticsOpen`)**:
  - Blocks Pause key activation while Diagnostics is open; both independently pause `MazeSceneEngine`.
- **Child Overlays inside Pause (`Escape` arbitration order)**:
  1. `SettingsView` keybind listener (`[data-keybind-listening="true"]`): `Escape` cancels keybind capture only (`useSettingsViewController.js`).
  2. `AuthModal` (`Modal.jsx` + `modalEscape.js`): Top-most dialog handles `Escape` to close `AuthModal` without closing `PauseScreen` (`PauseScreen.jsx:138–150` checks `isAuthModalOpen` and `[data-auth-overlay="true"]`).
  3. `SaveLoadView` inline confirm dialogs (`[data-save-load-overlay="true"]`): `SaveLoadView` handles `Escape` to dismiss the active Overwrite / Unsaved Progress / Delete confirmation; `PauseScreen.jsx:153–157` yields to it.
  4. `SaveLoadView` busy lock (`isSaveLoadBusy` / `[data-save-load-busy="true"]`): `Escape` is ignored until async Firestore operation completes.
  5. `PauseScreen` sub-view (`activeView !== 'menu'`): `Escape` returns to `activeView = 'menu'`.
  6. `PauseScreen` root menu (`activeView === 'menu'`): `Escape` calls `onResume()`.
- **Chunk Load Error Fallback (`LazyChunkBoundary.jsx` + `App.jsx:2924–2966`)**:
  - If the lazy `PauseScreen.jsx` bundle fails to load, `LazyChunkBoundary` renders a dedicated Pause fallback screen with title `"GAME PAUSED"`, message `"Unable to load pause menu module."`, and action buttons (`Retry`, `Main Menu`, `Resume`) so the player is never soft-locked.

---

## 7. Pause / Resume State Lifecycle

```text
[PLAYING: isPauseOpen=false]
   │  Press pauseKey (default 'p') [if !hasWon && !isGameOver && !isArrivalLocked && !isSettingsOpen && !isDiagnosticsOpen]
   ▼
[PAUSED / MENU: isPauseOpen=true, activeView='menu']
   │  • MazeSceneEngine.setPaused(true)  • HorrorAudioEngine.setPaused(true)  • HorrorDirector.setPaused(true)
   │  • useRunTimer paused               • TICK_ABILITIES stopped             • Autosave gated off
   │  • Pointer lock & fullscreen exited • PauseMenuAmbienceController.startImmediate()
   │  • useCloudSettingsSync.retryCloudSync()
   │
   ├──► Open Sub-View ('save-game' | 'load-game' | 'abilities' | 'settings' | 'how-to-play' | 'about')
   │      ├──► Back button or Escape (when no child confirm/keybind-capture/busy) ──► [PAUSED / MENU]
   │      └──► Load Cloud Save succeeds ──► RESTORE_CLOUD_SAVE + setIsPauseOpen(false) ──► [PLAYING (restored)]
   │
   ├──► AccountStatusBar action ──► [AUTH MODAL OPEN (z=50)] ──► Close / Escape ──► [PAUSED / MENU]
   ├──► Restart / Restart Same Seed / Restart New Seed ──► setIsPauseOpen(false) + reset run ──► [PLAYING (fresh)]
   ├──► Sandbox Config ──► setIsPauseOpen(false) + exit gameplay ──► [SANDBOX CONFIG]
   ├──► Main Menu ──► setIsPauseOpen(false) + resetGameplaySessionToStart ──► [START SCREEN]
   └──► Resume button / Escape (on menu) / pauseKey (when no child overlay)
          ▼
[PLAYING: isPauseOpen=false]
   • PauseMenuAmbienceController.stopImmediate()
   • MazeSceneEngine.setPaused(false) (resets _lastTimestamp, restarts RAF)
   • HorrorAudioEngine.setPaused(false) (4.0s ambient / 2.5s thunder resume delay floor)
   • HorrorDirector.setPaused(false)
   • useRunTimer.sync(true), TICK_ABILITIES & Autosave resumed
```

### Auto-Close Triggers (`setIsPauseOpen(false)` in `src/App.jsx`)
Pause is deterministically forced closed by: `handleResumeFromPause`, `handleRestartRun`, `handleNextLevel`, `handleReplayCompletedLevel`, `resetGameplaySessionToStart` (`handleReturnToMainMenu`, `handleReturnToSandboxConfig`), `handleStartSandboxTest`, `handleRestartSandboxSameSeed`, `handleRestartSandboxNewSeed`, `handleStartGame`, `handleRestoreCloudSave`, `handleSpawnSequenceChange(true)`, and `handleExtractionComplete`.

---

## 8. Relevant Assets & Original Paths

| Asset Type | Original Path | Copied Reference Path | Usage |
|---|---|---|---|
| **Background Image (JPEG)** | `src/assets/images/start_screen_background_1795627907701.jpg` | `reference/web-pause-screen/source/src/assets/images/start_screen_background_1795627907701.jpg` | Full-bleed background of `.lv-start-screen--pause` underneath `linear-gradient(rgba(5,7,11,0.76), rgba(5,7,11,0.90))`. |
| **Web Fonts (External CDN)** | `index.html` (`fonts.googleapis.com`) | `reference/web-pause-screen/source/index.html` | `Space Grotesk` (500, 700), `Inter` (400, 500, 600, 700), `JetBrains Mono` (400, 600, 700). |
| **Icons (Inline SVG)** | `AbilitiesContent.jsx`, `AuthModal.jsx`, `Modal.jsx` | Included in copied `.jsx` files | Zero external icon image/font files; all glyphs are inline `<svg>`. |
| **Pause Audio (Procedural)** | `src/game/three/PauseMenuAmbienceController.js` | Included in copied `.js` files | Zero external `.mp3`/`.wav`/`.ogg` files; 100% Web Audio API procedural synthesis. |

---

## 9. Important Implementation Details & Android Adaptation Highlights

1. **No HUD Pause Button on Web**: Android **must** add a touch-accessible HUD Pause button (and handle Android hardware Back button via `BackHandler`) because the web version relies exclusively on desktop keyboard `P` and blocks touch devices completely.
2. **State Reset on Close**: `PauseScreen` uses `key={isPauseOpen ? 'open' : 'closed'}` so reopening Pause always starts cleanly at `activeView = 'menu'` with `AuthModal` closed. Preserve this reset behavior on Android.
3. **Active Hazard-Clearing Interruption**: Pausing mid-interaction cancels 6 active hazard-clearing sequences (`electricalWiring`, `floorGrate`, `wallCollapse`, `waterTank`, `suspendedMachinery`, `ventilationDuct`) with `reason: 'paused'` and clears their player animation state. Ensure Android's engine pause mirrors this so animations never get stuck on resume.
4. **Procedural Web Audio Ambience**: React Native does not natively expose the browser Web Audio API. See `ANDROID_IMPLEMENTATION_GUIDE.md` for native reproduction strategies (pre-rendered looping beds + sparse native SFX clips with identical gain formula `muted ? 0 : master * ambience * 0.80` and instant 10 ms anti-click transitions).
5. **Copy Fix for Mobile**: Update the `HowToPlayContent` copy regarding pausing ("Press P or Escape...") to reflect Android's HUD Pause button and Android Back button.

---

## 10. Unresolved Questions / Unverified Behavior

- **Visual verification in a live browser**: Because this task is a strict static source audit and reference extraction (without running or modifying the app), exact rendered pixel appearance on specific monitor DPIs or browser font-weight synthesis of `Space Grotesk` weight `800` (from loaded `700`) is inferred from CSS + `index.html` rather than measured via live screenshots.
- **Native Android existing codebase**: This audit covers only the web repository; exact names of existing Android hooks/screens/contexts (e.g., Android's existing Three.js/GL engine wrapper, Firebase RN Auth, Cloud Save service, and Settings store) could not be inspected from this workspace and must be mapped at integration time using `ANDROID_IMPLEMENTATION_GUIDE.md`.
- **Optional external keyboard on Android tablets**: Web uses `settings.controls.keyBindings.pause` (default `'p'`). Whether the Android target supports external hardware keyboards in addition to touch HUD + Android Back button is an Android product decision left open in the guide.
