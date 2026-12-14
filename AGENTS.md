This is an Expo/React Native mobile application. Prioritize mobile-first patterns, performance, and cross-platform compatibility.

## Expo has changed — do not trust your training data

Expo ships breaking changes every SDK release. APIs you remember are likely renamed, moved, or removed. Before writing any code that touches an Expo, EAS, or React Native API:

1. Read the major version of the `expo` package in `package.json`.
2. Fetch the matching versioned docs: `https://docs.expo.dev/versions/v<major>.0.0/`
3. For anything else, fetch https://docs.expo.dev/llms.txt — an index of all Expo docs with corrections to common LLM misconceptions. Follow its links to the specific page you need; never answer from memory.

## Commands

Use `bunx` instead of `npx` if the project uses bun (`bun.lock` present).

```bash
npx expo install <package>  # ALWAYS use instead of npm/yarn/pnpm/bun add — resolves SDK-compatible versions
npx expo start              # start the dev server
npx expo lint               # lint
npx tsc --noEmit            # typecheck
npx expo-doctor             # diagnose dependency and config issues
npx expo install --fix      # fix incompatible package versions
```

Run lint and typecheck before declaring any task done.

## Navigation & Routing

- Use **Expo Router** for all navigation. Routes live in `src/app/` — every file there is a screen, `_layout.tsx` files define navigators. Keep non-route code (components, hooks, utils) outside `src/app/`.
- Import `Link`, `router`, and `useLocalSearchParams` from `expo-router`.
- Docs: https://docs.expo.dev/router/introduction.md

## Building with EAS

Use EAS to build, sign, and submit the app in the cloud (`eas build`, `eas submit`) and to ship over-the-air updates (`eas update`) — no local Xcode or Android Studio required. Run EAS CLI as `bunx eas-cli <command>` in Bun projects, or `npx eas-cli@latest <command>` otherwise; substitute that for bare `eas` in docs examples.
Docs: https://docs.expo.dev/eas/index.md

## Rules

- If `ios/` and `android/` directories do not exist, they are generated (Continuous Native Generation). Never create or edit them by hand — configure native behavior in `app.json` and config plugins.
- Expo Go only includes its bundled native modules. After adding a library with native code, the app needs a development build: `npx expo run:ios|android` locally, or `eas build --profile development`.
- Prefer recommended Expo modules over third-party libraries, and check your available skills before adding dependencies. Docs: https://docs.expo.dev/versions/latest/index.md

## THE ABYSS Android — Lift Sequences Reference & Audit Context

- **Authoritative Audit Report:** `docs/reports/ANDROID_LIFT_SEQUENCES_NATIVE_AUDIT.md` (P01/04 complete; prior `Android source availability` blocker resolved).
- **Read-Only Reference Corpus:** `reference/lift-sequences/` (all 45 web reference files covering Starting Lift, Inter-Level Transition, Extraction Lift, audio synthesis, vocals, camera, and subtitles). Never edit, rename, move, or overwrite files under `reference/`.
- **Architecture & Language Rules (THE ABYSS Android):**
  - Keep all app code in JavaScript and JSX only (`src/**`, Expo SDK `~58.1.3` / React Native `0.88.2`, imperative `three` via `expo-gl` + `expo-audio`); do not introduce `.ts`/`.tsx`, WebView, React Three Fiber, `expo-three`, or native Kotlin modules.
  - **No `onBeforeCompile` / No `CanvasTexture`:** Android `buildElevatorScenery.js` replaces `shaftDepthShader.js` with baked vertex-color depth visibility (`computeShaftDepthVisibility`), CPU material scalars, `Uint8Array` `DataTexture` maps, and `scene.fog.density` modulation.
  - **Strict Light & Particle Budgets:** Respect `src/game/three/renderConfig.js` (`'performance'` preset allows `0` extra dynamic `PointLight`s; dust burst must pre-allocate and gate on `particlesEnabled && !reducedMotion`).
  - **Persistent EGL Context on Level Advance:** Inter-level descent (`ElevatorTransitionOverlay`) must swap mazes inside the existing `NativeSceneSession` via `setMaze()` rather than incrementing `viewportSessionKey` in `src/screens/GameplayScreen.jsx`.
  - **Native Lift Audio & Subtitles:** Web Audio synthesis (`audioSynthesis.js` / `playerVocalSystem.js`) must be ported as offline-rendered mono PCM WAV (`data:audio/wav;base64,...`) buffers via `expo-audio` following `src/game/audio/CollectibleSfxController.js`, paired with `AppState` cleanup and prioritized `subtitleQueue` handling.
- **Implementation Roadmap:** P01/04 Audit (complete) -> **P02/04** (articulated elevator cabs, ramps, telescoping doors, `propColliders`) -> **P03/04** (`ElevatorExitSequence`, `ElevatorExtractionSequence`, `sequenceProtected`, non-destructive `setMaze()`) -> **P04/04** (`ElevatorTransitionOverlay`, `runTimer` gating, procedural PCM WAV lift SFX/vocals, prioritized subtitles).
