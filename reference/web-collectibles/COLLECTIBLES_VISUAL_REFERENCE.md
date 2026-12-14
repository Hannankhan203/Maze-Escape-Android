# THE ABYSS — Collectibles Visual, HUD, Audio & Minimap Reference

All colors, dimensions, animations, particle counts, lighting parameters, audio synthesis parameters, and UI behaviors verified directly from source.

---

## 1. World-Space 3D Procedural Models (`src/game/three/buildCollectibles.js`)

### Global Palette (`COLLECTIBLE_PALETTE`, lines 9–37)
| Key | Hex | Usage |
|---|---|---|
| `healthPrimary` / `healthGore` | `0xf43f5e` / `0xbe123c` | Health Capsule vial, halo & burst |
| `soulPrimary` / `soulCore` | `0xa855f7` / `0xe9d5ff` | Soul Shard spires & octahedral core |
| `compassPrimary` | `0x3b82f6` | Spectral Compass |
| `veilPrimary` | `0x06b6d4` | Phantom Veil |
| `energyPrimary` | `0x10b981` | Energy Cell plasma core & halo |
| `wardingPrimary` | `0xf59e0b` | Warding Charm |
| `timePrimary` | `0xec4899` | Time Fragment chronos ring & glow |
| `watchersPrimary` | `0x8b5cf6` | Watcher's Eye rim & pupil |
| `echoPulsePrimary` | `0x38bdf8` | Echo Pulse & Echo Reveal |
| `spiritLanternPrimary` | `0xfbbf24` | Spirit Lantern ember & halo |
| `flareAmmoPrimary` / `Case` / `Trim` / `Casing` / `Brass` / `Ember` | `0xd95b26` / `0x2a2f36` / `0x1a1e24` / `0x992f1c` / `0xa68542` / `0xf59e0b` | Flare Ammo rack & twin shells |
| `echoPathStep` / `echoPathFinal` | `0x38bdf8` / `0x6ee7b7` | Echo Reveal floor motes/rings |
| `keycardChassis` / `Primary` / `Core` / `Chip` | `0x0f172a` / `0x22d3ee` / `0x67e8f9` / `0xfbbf24` | Resonance Keycard |
| `gateUnlock` | `0x10b981` | Exit gate unlock burst |

### Per-Item 3D Assemblies & Idle Animation
All item meshes share pooled outer orbital ring `TorusGeometry(0.36, 0.022, 8, 24)` (`flare_ammo` uses `0.28, 0.014` and `keycard` uses `0.42, 0.024`). Deterministic phase offset per coordinate/ID is computed via FNV-1a `computePhaseOffset(id, row, col)` so items do not bob in lockstep. Animation in `CollectibleManager.js` is culled beyond `36m` (`maxAnimDistSq = 1296`).

- **Health Capsule (`baseY: 0.92`, `bobAmp: 0.11`, `bobFreq: 2.3`, `spinSpeed: 1.65`)**:
  - Semi-transparent crimson glass cylinder (`r=0.15, h=0.34, opacity=0.86`), silver hemisphere caps (`0xdbeafe, metalness 0.85`), glowing core cylinder (`0xffe4e6`, `emissiveIntensity 0.92`), intersecting white 3D medical cross boxes (`0.18×0.056×0.335`), tilted halo (`rotation.x = π/2.2`).
- **Soul Shards (`baseY: 0.92`, `bobAmp: 0.13`, `bobFreq: 2.0`, `spinSpeed: 1.9`)**:
  - 6-sided top & tapered bottom cones (`0xa855f7`, `opacity 0.92`), two angled 5-sided satellite shards (`±0.14` X), bright inner octahedron (`0xe9d5ff`, `emissiveIntensity 0.95`), tilted halo.
- **Energy Cell (`baseY: 0.90`, `bobAmp: 0.11`, `bobFreq: 2.5`, `spinSpeed: 1.75`)**:
  - 8-sided emerald core (`0xa7f3d0`, emissive `0x10b981`), slate-metal hex top/bottom caps (`0x1e293b`), gold cylindrical top terminal (`0xfbbf24`), center torus rib (`r=0.165`), halo.
- **Echo Reveal (`baseY: 0.92`, `bobAmp: 0.12`, `bobFreq: 2.2`, `spinSpeed: 1.85`)**:
  - Outer translucent cyan octahedron (`0.24`), glowing sky sphere core (`0.11`, `0xe0f2fe`), **two** crossed orbiting halos (`haloA`, `haloB`).
- **Time Fragment (`baseY: 0.92`, `bobAmp: 0.12`, `bobFreq: 2.1`, `spinSpeed: 1.6`)**:
  - Outer pink torus chronos ring (`0.28, 0.034`), twin 6-sided translucent pink hourglass cones (`0xfce7f3`), white/pink octahedron core (`0.09`), outer halo.
- **Watcher's Eye (`baseY: 0.92`, `bobAmp: 0.13`, `bobFreq: 2.2`, `spinSpeed: 1.7`)**:
  - Elliptically scaled violet torus rim (`scale 1.25, 0.65, 1`), bright violet-white octahedron pupil (`0.13`, `emissiveIntensity 0.98`), **two** crossed violet halos (`0xc084fc`).
- **Echo Pulse (`baseY: 0.90`, `bobAmp: 0.12`, `bobFreq: 2.6`, `spinSpeed: 2.0`)**:
  - Glowing sphere core (`0.14`, `0xe0f2fe`), nested inner (`r=0.24`) and outer (`r=0.35`) cyan tuning torus rings.
- **Spirit Lantern (`baseY: 0.92`, `bobAmp: 0.11`, `bobFreq: 2.3`, `spinSpeed: 1.65`)**:
  - Bronze hex base tray & cone roof (`0x78350f`), 4 corner struts (`0.13` offset), top hanging ring handle, floating glowing yellow octahedron ember (`0xfef08a`, `emissiveIntensity 0.98`), amber halo.
- **Flare Ammo (`baseY: 0.86`, `bobAmp: 0.075`, `bobFreq: 1.75`, `spinSpeed: 1.05`)**:
  - Tilted steel utility rack (`0.18, 0.25, -0.14` rad), side rails & top retaining strap (`0x2a2f36`/`0x1a1e24`), twin horizontal 26.5mm flare cartridges (`±0.062` X, rust-red casing `0x992f1c`, brass primer rim `0xa68542`, dark crimp cap, pulsing amber phosphor band `0xf59e0b` pulsing `0.48 ± 0.16` at `2.1 rad/s`), low-profile thin ember halo (`r=0.28, tube=0.014`).
- **Spectral Compass, Phantom Veil, Warding Charm (`baseY: 0.90`, `bobAmp: 0.12`, `bobFreq: 2.2`, `spinSpeed: 1.8`)**:
  - Share the **generic fallback geometric builder**: outer `DodecahedronGeometry(0.24, 0)` tinted in item primary color (`0x3b82f6`, `0x06b6d4`, `0xf59e0b`), inner white `OctahedronGeometry(0.12, 0)`, and single `0.36` torus halo.
- **Resonance Keycard (`baseY: 1.02`, `bobAmp: 0.15`, `bobFreq: 2.2`, `spinSpeed: 1.5`)**:
  - Dark slate slab chassis (`0.44×0.62×0.055`, `0x0f172a`), glowing cyan trim frame (`0.48×0.66×0.032`, `0x22d3ee`), cyan center gem (`0x67e8f9`, `OctahedronGeometry(0.145)`), gold contact chip (`0.16×0.11×0.068`, `0xfbbf24`), tilted orbital ring (`r=0.42`).

---

## 2. World-Space VFX, Lighting & Enemy Overlays

1. **Collection Particle Bursts** (`buildCollectionBurst`, pooled max 24 in `CollectibleManager`):
   - `10` unlit spheres (`SphereGeometry(0.06, 8, 8)`), burst speed `1.2–2.8 m/s` spherical + `+1.5` upward boost, gravity `-3.5 m/s²`, linear opacity fade `1 -> 0` over `0.46s`. Color matches `resolveBurstColor(kind)`.
2. **Echo Reveal Floor Markers** (`buildEchoMarkerMesh`):
   - Non-goal cells: `0x38bdf8` glowing sphere (`r=0.14`, `y=0.28`) + flat ground ring (`0.25–0.32`, `y=0.05`).
   - Goal cell (`maze.exit`): `0x6ee7b7` mint sphere (`r=0.20`, `emissiveIntensity 0.95`) + matching ring.
3. **Echo Pulse Shockwave** (`CollectibleManager` pool max 6):
   - Cyan flat `RingGeometry` expanding from `0.5m` to `maxRadius = 6 * CELL_SIZE` (`19.2m`) over `0.9s`.
4. **Spirit Lantern 3D Illumination** (`MazeSceneEngine.js:1175, 2504–2612`):
   - Player-attached `PointLight(0xfde68a, 0, 42, 1.3)` always in scene (`visible = true`, `castShadow = false`) to avoid mid-run shader recompiles.
   - Smoothstep ramps over `0.38s` to intensity `7.2 + sin(t * 5.2) * 0.45` (`pulse = 0` in `reducedMotion`), boosts ambient `+0.34`, hemi `+0.56`, fill `+0.38`, and cuts `fogExp2.density` by `48%`.
5. **Watcher's Eye Through-Wall Enemy Reveal** (`buildEnemy.js:1339–1467`):
   - Child group `maze-enemy-watchers-eye-reveal` with `depthTest: false, depthWrite: false, fog: false`:
     - Hull (`renderOrder: 60`): `CapsuleGeometry(0.42, 1.05)` `0xa855f7`, opacity `0.32`, pulses `±3%` scale at `4.2 rad/s`.
     - Wireframe (`renderOrder: 61`): `EdgesGeometry(Capsule(0.45, 1.08), 22)`, `0xf0abfc`, opacity `0.92`.
     - Overhead Beacon (`renderOrder: 62`, `y = 2.38`): `TorusGeometry(0.36, 0.032)`, `0xfde047`, opacity `0.9`, rotates Z at `1.8 rad/s` & scales `1 + 0.12*sin(t*5.4)`.
6. **Time Fragment Slow Tint** (`buildEnemy.js:1471, 1565–1575`):
   - Enemy sensor & eye colors lerp `28%` (`32%` Phantom) toward frost cyan `0x67e8f9` and scale emissive intensity by `0.74–0.78x`.
7. **Echo Pulse Stun Tint** (`buildEnemy.js:1516–1522`):
   - Sensor turns cyan `0x38bdf8`, emissive `0x0284c7`, dimmed intensity `0.25`.
8. **High-Contrast Outlines** (`highContrastOutlines.js:12–30, 520–582`):
   - Unlit wireframe (`fog: false, opacity: 0.94`):
     - `keycard`: cyan box `0x67e8f9` (`0.62 × 0.84 × 0.24`)
     - `echo_marker`: sky ring `0x7dd3fc` (`r=0.34, h=0.14`)
     - `echo_reveal`: `0x7dd3fc` box (`0.84 × 0.88 × 0.84`)
     - `spectral_compass`: `0x6ee7b7` box (`0.84 × 0.88 × 0.84`)
     - All other items: item `accentColor` box (`0.84 × 0.88 × 0.84`)
     - Exit gate: `0xfb7185` when locked → `0x34d399` when unlocked.

---

## 3. HUD & Screen Overlays (`MazeViewport3D.jsx`, `AbilitiesContent.jsx`, `Minimap3D.jsx`)

1. **Vitals & Objectives HUD (`maze-vitals-hud`, top-left)**:
   - Health bar (`0..100`), Stamina bar, Battery bar (`%`).
   - Flare Ammo badge: `Flare Ammo: {flareAmmo}/{maxFlareAmmo}` + `1/0` chamber indicator inside Equipment HUD (`maze-equipment-hud`, Empty Hands vs Flare Gun `{chamber}+{reserve}` + reload progress bar).
   - Resonance Keycards counter (hidden if `objectivesEnabled === false` or `totalKeys <= 0`): `Keys: {keysCollected}/{totalKeys} Locked|Open`.
   - Wayfinder button inside Minimap header: `Wayfinder [{hintsRemaining}]`.
2. **Active Effects Banner (`maze-active-effects`)** — renders ONLY active timed effects + stackable Warding Shield:
   - `Time Slow · X.Xs`
   - `Watcher's Eye · X.Xs`
   - `Spirit Lantern · X.Xs`
   - `Phantom Veil · X.Xs`
   - `Compass · X.Xs`
   - `Warding Shield x{wardingCharmsCount}` (when `> 0`)
   - *(Notice: `echoRevealRemainingMs` is NOT given a banner pill here; it shows in 3D path, minimap, and Pause → Abilities.)*
3. **Manual Inventory Hotbar (`maze-manual-inventory`, bottom-center)** — ALWAYS renders ONLY the 4 manual abilities (`MANUAL_COLLECTIBLE_TYPES`):
   - `Phantom Veil` (default `[Q]`)
   - `Time Fragment` (default `[T]`)
   - `Watcher's Eye` (default `[F]`)
   - `Echo Pulse` (default `[E]`)
   - Each card displays icon glyph, bound key token, name, and count `x{N}` (clickable on pointer/touch or keyboard-triggered; dimmed when count is `0`, highlighted when active).
4. **Transient Toast Notices**:
   - `pickupNotice`: **`2400ms`** auto-dismiss (item pickup, manual ability activation, shield absorb, or full-vital rejection).
   - `gateNotice`: **`3200ms`** auto-dismiss (keycard acquisition `"Keycard Acquired (X/Y) — Z Remaining"` / `"Resonance Gate Unlocked — Proceed to Exit!"` / locked exit bump warning).
   - `flareNotice`: **`1050–1500ms`** auto-dismiss (equip, reload, empty click, enemy hit stun/incapacitation).
5. **Accessibility Subtitles (`AudioSubtitlesOverlay.jsx`, `subtitleQueue.js`)**:
   - Max 6 concurrent entries, `4500ms` lifetime:
     - `"Item collected: {itemType}"` (`priority 8`)
     - `"Inventory full / Pickup rejected: {itemType}"` (`priority 7`)
     - `"Ability activated: {abilityType}"` (`priority 10`)
     - `"Warding charm absorbed damage"` (`priority 12`)

---

## 4. Minimap Rendering (`src/game/mechanics/minimap.js`)

Background fog `#060a11`; discovered walls `#26354d`; discovered paths `#111a2b`; start cell indigo outline `rgba(129, 140, 248, 0.85)`; player arrow `#f59e0b` w/ `#fef3c7` stroke & heading cone `rgba(245, 158, 11, 0.24)`.

| Entity / Aura | Shape & Colors on Canvas (Drawn Only When Cell Discovered unless noted) |
|---|---|
| `health_capsule` | `#f43f5e` plus (`+`) cross |
| `soul_shards` | `#a855f7` diamond with `#e9d5ff` stroke |
| `energy_cell` | `#10b981` rectangle battery + `#fbbf24` top terminal + `#a7f3d0` border |
| `echo_reveal` | `#38bdf8` filled circle + `#e0f2fe` concentric outer ring |
| `time_fragment` | `#ec4899` bow-tie hourglass with `#fbcfe8` stroke |
| `watchers_eye` | `#8b5cf6` pointed eye diamond (`#ddd6fe` stroke) + `#fde047` circular pupil |
| `echo_pulse` | `#67e8f9` dot + `#06b6d4` concentric ring |
| `spirit_lantern` | `#fbbf24` 5-sided lantern silhouette with `#fef3c7` stroke |
| `spectral_compass` | `#3b82f6` circle with `#bfdbfe` stroke |
| `phantom_veil` | `#22d3ee` circle with `#cffafe` stroke |
| `warding_charm` | `#f59e0b` 6-point shield crest with `#fef3c7` stroke |
| `flare_ammo` | Falls into `else`: `#fbbf24` solid amber circle (smaller than Spirit Lantern, unstroked) |
| `resonance_keycard` | `#22d3ee` upward triangle with `#cffafe` stroke (hidden if `!objectivesEnabled`) |
| **Echo Path Dots** | `rgba(56, 189, 248, 0.72)` filled circles along discovered `echoPath` cells |
| **Spectral Compass Aura** | `rgba(59, 130, 246, 0.55)` stroke ring around player (`r = max(8, 1.85 * cellSize)`) |
| **Spirit Lantern Aura** | `rgba(251, 191, 36, 0.55)` stroke + `0.12` fill circle around player (`r = max(10, 2.2 * cellSize)`) |
| **Watcher's Eye Enemies** | Drawn **even behind fog/walls** within `10` tiles: Wraith/Phantom `#c084fc` 4-point star; Revenant `#a855f7` shielded hexagon (vs normal LOS red `#e11d48`/`#dc2626`) |
| **Exit Marker** | Locked: `#ef4444` square + `#fecaca` horizontal bar; Unlocked: `#10b981` square + `#a7f3d0` inner portal circle |
| **Wayfinder Ring** | Ring + directional triangle around player: cyan `#22d3ee` targeting keycard, emerald `#34d399` targeting exit |

---

## 5. Procedural Audio & Haptic Cues (`audioSynthesis.js`, `HorrorAudioEngine.js`, `haptics.js`)

| Trigger / Item | Exact Synthesized Notes / Waveforms (`audioSynthesis.js`) | Haptic (`haptics.js`) |
|---|---|---|
| `health_capsule` | `[349.23, 440.0, 523.25, 698.46] Hz` (`F4->A4->C5->F5`), alternating sine/triangle, `55ms` stagger | `collectible`: `[16ms]` |
| `energy_cell` | Sawtooth sweep `290->920Hz` (`0.22s`) + sine `659.25->987.77Hz` at `+75ms` | `collectible`: `[16ms]` |
| `flare_ammo` | Triangle `540->310Hz` bandpass + sine `1320->1180Hz` (`+48ms`) + triangle `780->920Hz` (`+95ms`) | `collectible`: `[16ms]` |
| `soul_shards` | Ethereal shimmer `1174.66 -> 1760.0 -> 2349.32 Hz` (`D6->A6->D7`), pitch scaled `min(1.18, 1 + (shards-1)*0.025)` | `collectible`: `[16ms]` |
| `time_fragment` (pickup & use) | Downward sine `740->260Hz` (`0.38s`) + triangle `1108.73->554.37Hz` (`+55ms`) | `collectible` / `ability` `[18, 24, 28ms]` |
| `watchers_eye` (pickup & use) | `[587.33, 880.0, 1318.51] Hz` (`D5->A5->E6`) sine sweep, `65ms` stagger | `collectible` / `ability` |
| `echo_pulse` (pickup & use) | Sub sine drop `185->48Hz` (`0.42s`) + triangle bandpass `987.77->440Hz` (`+30ms`) | `collectible` / `ability` |
| `spirit_lantern` | `[440.0, 554.37, 659.25, 880.0] Hz` (`A4->C#5->E5->A5`) | `collectible` |
| `echo_reveal` | `[659.25, 830.61, 987.77, 1318.51] Hz` E-major rise (`60ms` stagger) | `collectible` |
| `spectral_compass` | `[523.25, 659.25, 783.99, 1046.5] Hz` C-major rise | `collectible` |
| `phantom_veil` (pickup & use) | `[493.88, 739.99, 987.77] Hz` | `collectible` / `ability` |
| `warding_charm` (pickup & absorb) | `[392.0, 587.33, 783.99] Hz` | `collectible` / absorb |
| Pickup Rejected | Low triangle double-tap `220->165Hz` + `185->140Hz` (`+65ms`) | None |
| `resonance_keycard` | `[659.25, 880, 1318.51] Hz` scaled up up to `+12%` by `keysCollected/totalKeys` | `keycard`: `[20, 28, 36ms]` |
| Gate Unlocked | Triangle `190->72Hz` + noise bandpass `600->1650Hz` + chord `[523.25, 659.25, 783.99, 1046.5] Hz` | `keycard` |
| Locked Exit Bump | Sawtooth double buzz `155->120Hz` + `130->96Hz` (`+130ms`) | Light bump |
