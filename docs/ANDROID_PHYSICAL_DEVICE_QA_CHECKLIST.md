# Android Physical-Device QA Checklist — THE ABYSS

**Application:** THE ABYSS — Abandoned Underground Facility (`com.hannankhan203.theabyss`)  
**Version:** `1.0.0` (`versionCode: 1`) | **Expo SDK:** `58.0.0` (`~58.1.3`) | **React Native:** `0.88.2`  
**Build Under Test:** Preview APK (`eas build --platform android --profile preview`) or Signed Production AAB  
**Current Execution Status:** **NOT TESTED** *(No physical Android device or APK/AAB build available in build environment)*

---

## Target Devices

| Device | OS / Skin | Expected Chipset Tier / Notes | Build Installed | Date / Tester | Overall Status |
|---|---|---|---|---|---|
| **Redmi 13C** | Android 13/14 (MIUI / HyperOS) | Entry-tier Mali-G52 GPU; verify `performance` default/stability, notch/cutout safe areas, thermal throttling | `________________` | `__________` | **NOT TESTED** |
| **Samsung Galaxy A55** | Android 14/15 (One UI) | Mid-tier Xclipse 530 GPU; verify `balanced`/`high` presets, HalfFloat/PCF shadows, gesture navigation bar, audio focus | `________________` | `__________` | **NOT TESTED** |

Mark each item per device as **`PASS`**, **`FAIL`** (record repro steps + device logcat), or **`NOT TESTED`**. Do not mark `PASS` without direct hardware execution.

---

## 1. Application Startup & Navigation

| ID | Test Case | Expected Result | Redmi 13C | Galaxy A55 |
|---|---|---|---|---|
| QA-S01 | Cold launch from Android launcher | Splash screen appears cleanly on `#090D14` background without white flash; locks to landscape orientation | NOT TESTED | NOT TESTED |
| QA-S02 | Startup transition & fonts | Splash hides once bundled fonts load; Start screen renders with Space Grotesk / Inter / JetBrains Mono typography and ambient audio fades in | NOT TESTED | NOT TESTED |
| QA-S03 | Start screen actions | Primary menu buttons (`Start`, `Load`, `Settings`, `How to Play`, `About`, Account bar) respond reliably with >=44dp touch targets | NOT TESTED | NOT TESTED |
| QA-S04 | Settings & configuration | Audio sliders, graphics preset (`performance`, `balanced`, `high`), controls, and gameplay toggles update cleanly and persist across modal close | NOT TESTED | NOT TESTED |
| QA-S05 | About & How to Play | Sub-pages open smoothly inside safe areas, scroll properly in landscape, and dismiss via Back button or hardware Back key | NOT TESTED | NOT TESTED |
| QA-S06 | Authentication modal | Launch gate / AccountStatusBar modal renders without translucent-window keyboard flicker; Sign In, Create Account, Guest, and Sign Out behave cleanly | NOT TESTED | NOT TESTED |
| QA-S07 | Developer Sandbox | Hidden 7-tap gesture unlocks Developer Sandbox config; launching sandbox starts isolated test run and returns cleanly without touching Adventure saves | NOT TESTED | NOT TESTED |
| QA-S08 | Root Error Boundary (smoke) | Normal startup and navigation do not trip `ErrorBoundary`; forced dev-only render fault (if tested) displays `SYSTEM FAULT` screen with working Retry | NOT TESTED | NOT TESTED |

## 2. Core Gameplay

| ID | Test Case | Expected Result | Redmi 13C | Galaxy A55 |
|---|---|---|---|---|
| QA-G01 | Movement & camera look | Left virtual joystick moves smoothly; right-screen look drag rotates camera without drift or lockup | NOT TESTED | NOT TESTED |
| QA-G02 | Multi-touch input | Simultaneous left-thumb movement + right-thumb camera look + action button tap (sprint/flashlight/flare/interact) work concurrently | NOT TESTED | NOT TESTED |
| QA-G03 | Collectibles & weapons | Keycards, Soul Shards, abilities, and Flare Gun pickups update HUD counters/inventory, emit cues, and reject invalid/full pickups | NOT TESTED | NOT TESTED |
| QA-G04 | Flashlight & battery | Flashlight toggles on/off with SFX, illuminates corridor geometry, drains battery, enters critical flicker, and prevents re-lit use when empty | NOT TESTED | NOT TESTED |
| QA-G05 | Enemies & hiding spots | Enemies patrol, detect, chase, attack; cupboards/alcoves/crawlspaces hide player, block/drain safely, and trigger forced exit warnings correctly | NOT TESTED | NOT TESTED |
| QA-G06 | Elevator transitions | Starting lift arrival, inter-level descent (`ElevatorTransitionOverlay`), and extraction lift sequences animate, play cues, and queue subtitles without clipping | NOT TESTED | NOT TESTED |
| QA-G07 | Async maze rebuilding | Level advance swaps maze inside existing GL session (`setMaze`) without destroying EGL context or black-screening for multiple seconds | NOT TESTED | NOT TESTED |
| QA-G08 | Pause, resume, death, victory, restart | Hardware Back pauses gameplay cleanly; Pause menu, Game Over (`YOU DIED`), Victory, Same-Seed/New-Seed restart, and Exit to Main Menu restore clean state | NOT TESTED | NOT TESTED |

## 3. Rendering & Performance

| ID | Test Case | Expected Result | Redmi 13C | Galaxy A55 |
|---|---|---|---|---|
| QA-R01 | Graphics presets (`performance`, `balanced`, `high`) | Switching presets applies expected texture/shadow/detail scaling without shader compilation errors or GL context loss | NOT TESTED | NOT TESTED |
| QA-R02 | Lighting & shadow stability | Flashlight cone, ambient/fog density, and dynamic shadow prewarming show no flickering, black walls, or NaN artifacts | NOT TESTED | NOT TESTED |
| QA-R03 | Minimap responsiveness | 2D terrain minimap renders player heading, hazards, objectives, and fog-of-war smoothly with zero frame spikes during movement | NOT TESTED | NOT TESTED |
| QA-R04 | Level transition frame stability | Transitioning between levels (e.g. Level 1 -> Level 2 -> Level 3) maintains audio/UI responsiveness during async rebuild | NOT TESTED | NOT TESTED |
| QA-R05 | Landscape & safe areas | HUD buttons, minimap, subtitle banner, modals, and pause overlay clear front camera cutouts, rounded corners, and gesture navigation bars | NOT TESTED | NOT TESTED |
| QA-R06 | Extended gameplay stability (20+ min) | Continuous play across multiple levels exhibits no progressive FPS collapse, native memory exhaustion, OOM crash, or severe thermal stall | NOT TESTED | NOT TESTED |

## 4. Audio & Android Lifecycle

| ID | Test Case | Expected Result | Redmi 13C | Galaxy A55 |
|---|---|---|---|---|
| QA-A01 | Music, ambience & SFX | Start ambience, pause ambience, enemy/hazard spatial cues, footsteps/vocals, collectibles, flashlight, and chase music all mix cleanly at configured sliders | NOT TESTED | NOT TESTED |
| QA-A02 | Audio focus & `duckOthers` | Playing external audio or triggering notification ducks cleanly rather than `mixWithOthers` collision; respects `MODIFY_AUDIO_SETTINGS` | NOT TESTED | NOT TESTED |
| QA-A03 | Call / interruption recovery | Incoming phone call or alarm pauses active playback cleanly and resumes appropriately without stuck looping audio or zombie players | NOT TESTED | NOT TESTED |
| QA-A04 | Headphone connect / disconnect | Plugging/unplugging wired or Bluetooth headset routes cleanly (and pausing/handling noisy disconnect gracefully without ear-blasting speaker spike) | NOT TESTED | NOT TESTED |
| QA-A05 | Background / foreground lifecycle | Pressing Home/Recent apps pauses loop timers, audio beds, and GL rendering; returning resumes cleanly without black GL surface or leaked players | NOT TESTED | NOT TESTED |

## 5. Persistence, Connectivity & Security

| ID | Test Case | Expected Result | Redmi 13C | Galaxy A55 |
|---|---|---|---|---|
| QA-P01 | Local settings persistence | Changed graphics/audio/controls settings remain intact after force-closing and relaunching the app | NOT TESTED | NOT TESTED |
| QA-P02 | Save / Load & Autosave | Manual save slots and autosave restore exact level, seed, inventory, health, score, timer, and position cleanly | NOT TESTED | NOT TESTED |
| QA-P03 | Offline cold launch | Launching in Airplane Mode succeeds with local guest / cached settings and displays clear non-crashing offline indicators where applicable | NOT TESTED | NOT TESTED |
| QA-P04 | Connectivity recovery | Re-enabling Wi-Fi/cellular mid-session restores cloud save/settings sync without duplicating writes or crashing | NOT TESTED | NOT TESTED |
| QA-P05 | Firebase Auth persistence | Authenticated user remains signed in across cold app restarts (`AsyncStorage` Firebase Auth persistence); explicit sign-out clears active cloud session | NOT TESTED | NOT TESTED |
| QA-P06 | Cloud save per-user isolation | Account A cannot read or overwrite Account B's `players/{uid}/saves` or `players/{uid}/settings`; Firestore denies cross-UID access | NOT TESTED | NOT TESTED |
| QA-P07 | Developer Sandbox isolation | Sandbox runs never overwrite Adventure manual saves, autosaves, or Firestore `players/{uid}` documents | NOT TESTED | NOT TESTED |
