# Web Hazards Reference Package — Manifest & SHA-256 Verification

**Package Directory:** `reference/web-hazards/`  
**Source Root:** Original THE ABYSS Web repository (`src/`)  
**Verification Method:** Node.js `crypto.createHash('sha256')` byte-for-byte digest comparison between original `src/...` files and copied `reference/web-hazards/src/...` files  
**Verification Result:** **59 / 59 files MATCHED (0 mismatches, 0 missing files)**  
**Total Extracted Source Volume:** **5,145,516 bytes** (**152,075 lines**)

---

## 1. Summary by File Classification

| Category | File Count | Purpose in Reference Package |
|---|---:|---|
| **Core Hazard** | 16 | Primary hazard definitions, placement, proximity, agent, manager, procedural builders, and all 10 physical interaction controllers. |
| **Direct Shared Dependency** | 20 | Modules directly imported (`depth = 1`) by the 16 core hazard files (math, RNG, collision, pathfinding, coexistence, progression, camera, animator, shared textures/resources). |
| **Transitive Shared Dependency** | 12 | Modules imported (`depth = 2`) by direct shared dependencies, completing 100% of the static ES import closure of the 16 core hazard files. |
| **Integration Host** | 11 | Direct runtime, generation, scene, audio, sandbox, and UI consumers/hosts required to reproduce orchestration, Web Audio synthesis, floor cutouts/decoys, high-contrast outlines, minimap icons, scoring, and sandbox verification. |
| **Total Verbatim Source Files** | **59** | **100% SHA-256 verified** |

---

## 2. Binary Assets Audit

An exhaustive inventory of `src/assets/` and `public/` confirmed the repository contains only two binary/static asset files:
- `src/assets/images/start_screen_background_1795627907701.jpg` (Start screen background — unrelated to hazards)
- `public/favicon.svg` (Browser tab icon — unrelated to hazards)

**Result:** **0 binary assets** (no 3D models, image textures, sprites, or audio files) are used by the Web Hazards system. All hazard meshes are procedurally constructed via Three.js primitives (`buildHazards.js`), all surface PBR maps are procedurally synthesized into `Uint8Array` `THREE.DataTexture` buffers (`mazeSurfaceTextures.js`), and all hazard audio cues are procedurally synthesized via Web Audio API (`audioSynthesis.js`).

---

## 3. Existing Reference Corpus Check

The workspace contains only the original Web repository (`src/`, `public/`, `package.json`). No pre-existing `reference/` packages existed prior to this extraction. Therefore, no external reference paths were deduplicated against, and the full required dependency closure is preserved cleanly under `reference/web-hazards/src/`.

---

## 4. Complete File & SHA-256 Verification Table

### 4.1 Core Hazard Files (16 Files)

| # | Original Path | Copied Path | Bytes | Lines | SHA-256 (Original & Copy Identical) | Status |
|---:|---|---|---:|---:|---|---|
| 1 | `src/game/generation/hazardTypes.js` | `reference/web-hazards/src/game/generation/hazardTypes.js` | 2,010 | 72 | `a347fb39f866040f8d80a04dd384a9f35fbd1d5cffd7a7a0bf89c991cb874276` | MATCH |
| 2 | `src/game/generation/hazardPlacement.js` | `reference/web-hazards/src/game/generation/hazardPlacement.js` | 176,335 | 5,191 | `bb4d00415c3dc729e7d2309b277156921612c0698fe5164d90683c7480ac0657` | MATCH |
| 3 | `src/game/three/HazardAgent.js` | `reference/web-hazards/src/game/three/HazardAgent.js` | 195,602 | 5,274 | `a607dfa4bd0cf3e5cc80e8c6ba62e6d8c9be71ee02be06e8957d3cb792aefd4d` | MATCH |
| 4 | `src/game/three/HazardManager.js` | `reference/web-hazards/src/game/three/HazardManager.js` | 15,669 | 510 | `7c21bdc7b71c640a678911fc9657d0b8889082bdc0190aa63b43d55539e077ca` | MATCH |
| 5 | `src/game/three/hazardProximity.js` | `reference/web-hazards/src/game/three/hazardProximity.js` | 20,375 | 691 | `934f5a9fda59c12720a9eb3dbe1c88e70048df685d678d2a4f068bc637d5e3c3` | MATCH |
| 6 | `src/game/three/buildHazards.js` | `reference/web-hazards/src/game/three/buildHazards.js` | 471,457 | 12,566 | `85d6354db9417567c075b2396b8ebca26abe7818c0dc1f9142d2853753f52c2c` | MATCH |
| 7 | `src/game/three/CeilingRubbleController.js` | `reference/web-hazards/src/game/three/CeilingRubbleController.js` | 48,055 | 1,470 | `3ff6baa48280aba483301d009b3d53004dc3cb87e7dedc3acd5f7d5af186e2dc` | MATCH |
| 8 | `src/game/three/RottenFurnitureController.js` | `reference/web-hazards/src/game/three/RottenFurnitureController.js` | 37,642 | 1,178 | `06507db4d236aacbf5b7f784ea55f7aa9cb5344a6528bd7150ad1f11211fa676` | MATCH |
| 9 | `src/game/three/FallingPipesController.js` | `reference/web-hazards/src/game/three/FallingPipesController.js` | 61,816 | 1,910 | `d293870cdc21b317826f544bd38b4a17bdc0a0bb0fcfa598ae809f92fe9b0e58` | MATCH |
| 10 | `src/game/three/SteamRepairController.js` | `reference/web-hazards/src/game/three/SteamRepairController.js` | 19,357 | 646 | `d0cc42065af823534069a9bf9bedfb812bc0a3ff06afeeedfa07562a115fb7a1` | MATCH |
| 11 | `src/game/three/ElectricalWiringController.js` | `reference/web-hazards/src/game/three/ElectricalWiringController.js` | 37,098 | 1,135 | `8c9edf5ea2252a1ab668b1e121e0e6f438b0fa0b0961b16ae4bdd3e241974974` | MATCH |
| 12 | `src/game/three/FloorGrateController.js` | `reference/web-hazards/src/game/three/FloorGrateController.js` | 32,349 | 958 | `073f55f19a537d81cd349cd45d0be8c7d48710260c6197f7da3b7278a7a85f85` | MATCH |
| 13 | `src/game/three/WallCollapseController.js` | `reference/web-hazards/src/game/three/WallCollapseController.js` | 32,635 | 950 | `acea8a165bd47a9a6f2195de19e37c6fb7d768996fc888a7577a62e37e8bc116` | MATCH |
| 14 | `src/game/three/FallingWaterTankController.js` | `reference/web-hazards/src/game/three/FallingWaterTankController.js` | 31,747 | 976 | `300cb18030d563b785e39bf0e15a2ccbbb336809f55b46b74f4ed7c53104940e` | MATCH |
| 15 | `src/game/three/FallingSuspendedMachineryController.js` | `reference/web-hazards/src/game/three/FallingSuspendedMachineryController.js` | 37,223 | 1,117 | `57858381f27471c2e3eb2d0e5ee2a2b49152d3e81654d511530c4074ba43aac3` | MATCH |
| 16 | `src/game/three/FallingVentilationDuctController.js` | `reference/web-hazards/src/game/three/FallingVentilationDuctController.js` | 42,011 | 1,255 | `30c532fb3c4a3db69538c768f18d05cacc4328ce1a370ecae734a2ea2504f76d` | MATCH |

### 4.2 Direct Shared Dependencies (20 Files — Import Depth 1)

| # | Original Path | Copied Path | Bytes | Lines | SHA-256 (Original & Copy Identical) | Status |
|---:|---|---|---:|---:|---|---|
| 17 | `src/game/generation/mazeConfig.js` | `reference/web-hazards/src/game/generation/mazeConfig.js` | 3,506 | 99 | `673bccca2fb3d0c172ca885fc218b79d6170c7f3cd097bc361becb8a78ddeb67` | MATCH |
| 18 | `src/game/generation/pathfinder.js` | `reference/web-hazards/src/game/generation/pathfinder.js` | 46,733 | 1,551 | `c2aec312b54db59f2630186dda684a9106846873c87cc227bba81299941001b2` | MATCH |
| 19 | `src/game/generation/placementCoexistence.js` | `reference/web-hazards/src/game/generation/placementCoexistence.js` | 68,150 | 1,853 | `6c2e59c798aa58b7598ab55b7a7ac432520f75ab8500d8d4d2a60442c4ee5b11` | MATCH |
| 20 | `src/game/generation/placementPreferences.js` | `reference/web-hazards/src/game/generation/placementPreferences.js` | 37,862 | 948 | `cc1b3c8be54765451cc10c179824956931150000f8ade5235c4e92c671a0962b` | MATCH |
| 21 | `src/game/mechanics/levelProgression.js` | `reference/web-hazards/src/game/mechanics/levelProgression.js` | 76,734 | 2,190 | `e4c25d49de96a414723fe21c46cacff0ecefb89cfa5183e98ac7e5b93912b882` | MATCH |
| 22 | `src/game/three/CameraRig.js` | `reference/web-hazards/src/game/three/CameraRig.js` | 71,986 | 2,166 | `0201d281e543ed5cfb201f9634ae7fee2518d93eee8180ac3a368183de3ddbcb` | MATCH |
| 23 | `src/game/three/PlayerAnimator.js` | `reference/web-hazards/src/game/three/PlayerAnimator.js` | 316,321 | 7,691 | `75c66d1329e91c9482d573b8aa15e04e78317e98bccbe49af1d3fc84a167244e` | MATCH |
| 24 | `src/game/three/buildCeilingVents.js` | `reference/web-hazards/src/game/three/buildCeilingVents.js` | 63,725 | 2,100 | `883401e31be068361b9a24ba1bbe24a0f470e03e6c2a6cea223d625e11f73642` | MATCH |
| 25 | `src/game/three/buildElevators.js` | `reference/web-hazards/src/game/three/buildElevators.js` | 83,196 | 2,764 | `f8625e1501934cf3a34a4ac2e9180b15cab99ce1e97c0d33adf429d00751189c` | MATCH |
| 26 | `src/game/three/buildEnvironmentalProps.js` | `reference/web-hazards/src/game/three/buildEnvironmentalProps.js` | 499,382 | 13,746 | `c0baa32282f67b57f734a29bd2be9261e7521ac04bc2de718dddeade7a0fb5a0` | MATCH |
| 27 | `src/game/three/buildMazeCeiling.js` | `reference/web-hazards/src/game/three/buildMazeCeiling.js` | 27,431 | 829 | `0e12c663e0ec024b27cb2fdfe925f9ab9193e7acb0749fa974f750e3ab052f9d` | MATCH |
| 28 | `src/game/three/buildStructuralDeterioration.js` | `reference/web-hazards/src/game/three/buildStructuralDeterioration.js` | 278,920 | 8,147 | `b8c7c4e6a0f75848d4bc675fb8036079f71d38068b15b43c99dc9810ba29482b` | MATCH |
| 29 | `src/game/three/geometryOptimization.js` | `reference/web-hazards/src/game/three/geometryOptimization.js` | 22,583 | 825 | `284df213d3e95d3674e5c43f81a7bfd51957a03e3ba59e71ee45ef3ad1fbe94c` | MATCH |
| 30 | `src/game/three/mazeSurfaceTextures.js` | `reference/web-hazards/src/game/three/mazeSurfaceTextures.js` | 151,083 | 4,130 | `d841b01d06713bb5c3ad7e84600d53a1ffcb2ce18d68e55b5121e211bc53aa76` | MATCH |
| 31 | `src/game/three/sharedResources.js` | `reference/web-hazards/src/game/three/sharedResources.js` | 1,563 | 63 | `fc36d870e37b2f31f08f44a7dd4e25c083888dd3c26ce110fa664f8657cd11b0` | MATCH |
| 32 | `src/game/three/spatialChunking.js` | `reference/web-hazards/src/game/three/spatialChunking.js` | 16,562 | 584 | `fea3734d11206fe9542ddc1943255104f60f738cb658bc29a25aae4fb753a51` | MATCH |
| 33 | `src/game/world/gridCollision.js` | `reference/web-hazards/src/game/world/gridCollision.js` | 43,668 | 1,612 | `e72abf092726c0446482467e5d1e70ed89ed858e496cff38d7e00948e329598c` | MATCH |
| 34 | `src/game/world/propCollision.js` | `reference/web-hazards/src/game/world/propCollision.js` | 43,990 | 1,426 | `7b9aa0fd16ac1999fffb8dbc6762a4af8b57f980001fffe2a8afdece68057a79` | MATCH |
| 35 | `src/game/world/worldCoords.js` | `reference/web-hazards/src/game/world/worldCoords.js` | 3,545 | 140 | `a52dcb5f79de964cd82e5a898cf5529b1f14075292d3b73834bb2befc22bad13` | MATCH |
| 36 | `src/utils/rng.js` | `reference/web-hazards/src/utils/rng.js` | 1,237 | 52 | `d84fad29861768d262846870c7861cec6b486a567c8c33a8aa83c458222b198c` | MATCH |

### 4.3 Transitive Shared Dependencies (12 Files — Import Depth 2)

| # | Original Path | Copied Path | Bytes | Lines | SHA-256 (Original & Copy Identical) | Status |
|---:|---|---|---:|---:|---|---|
| 37 | `src/game/generation/enemyPlacement.js` | `reference/web-hazards/src/game/generation/enemyPlacement.js` | 34,776 | 1,031 | `ef9474ebb17eec527b06da0d4da188578bf9fe2fd71348ca4c6f13f6781b4043` | MATCH |
| 38 | `src/game/generation/environmentalPropPlacement.js` | `reference/web-hazards/src/game/generation/environmentalPropPlacement.js` | 388,386 | 12,183 | `a5183cd9d5e6353a340973a71cad40721936e56f93f1fe5d4458d124ab1a6f17` | MATCH |
| 39 | `src/game/generation/hidingSpotPlacement.js` | `reference/web-hazards/src/game/generation/hidingSpotPlacement.js` | 34,439 | 1,092 | `2cadd7bbedf874c642c12819b6ef29379680d0c69b69b6d23f7c1b0083cf2667` | MATCH |
| 40 | `src/game/mechanics/collectiblesConfig.js` | `reference/web-hazards/src/game/mechanics/collectiblesConfig.js` | 6,999 | 227 | `9c637ae0e08a37a72280d37e9f164833b1071afc4ef30525ebd60a30d4f783d7` | MATCH |
| 41 | `src/game/mechanics/flareGunConfig.js` | `reference/web-hazards/src/game/mechanics/flareGunConfig.js` | 23,331 | 734 | `335d5bf00c0b88aae52d4ee48c2bc8fe966cc812dc971849267a9c8a68be6478` | MATCH |
| 42 | `src/game/mechanics/hidingConfig.js` | `reference/web-hazards/src/game/mechanics/hidingConfig.js` | 15,662 | 555 | `4e8351aca3cbaaee5c3e74f4b1f1ebc31f1bfe9f7992bcee1cd4c5b5e023c580` | MATCH |
| 43 | `src/game/sandbox/sandboxConfig.js` | `reference/web-hazards/src/game/sandbox/sandboxConfig.js` | 83,097 | 2,453 | `3f0f089c5c8948e8756af3ae5d1e79c70dc9317d51cce7a0f0a24cee64e39837` | MATCH |
| 44 | `src/game/three/buildCeilingElectrical.js` | `reference/web-hazards/src/game/three/buildCeilingElectrical.js` | 64,420 | 2,161 | `a9195bb1560f82f8ff41f02671e12cbd22554c4f8fab348e583a61ceafe53e82` | MATCH |
| 45 | `src/game/three/buildCeilingLights.js` | `reference/web-hazards/src/game/three/buildCeilingLights.js` | 64,912 | 1,998 | `dbc794959ad97212897161574a4e67f293618f7729b6d68bfe8f401e23b0608d` | MATCH |
| 46 | `src/game/three/buildElevatorShafts.js` | `reference/web-hazards/src/game/three/buildElevatorShafts.js` | 163,569 | 5,333 | `c3998fa1bbacffbfc9fd27424d4226b6aff2a2de23eeacd69d86409c59c00a96` | MATCH |
| 47 | `src/game/three/shaftDepthShader.js` | `reference/web-hazards/src/game/three/shaftDepthShader.js` | 5,185 | 161 | `3e34f0e141a39e5620d1d8b1643f1c3fe14062491a332c74dfd572381769873b` | MATCH |
| 48 | `src/game/three/threeConfig.js` | `reference/web-hazards/src/game/three/threeConfig.js` | 21,705 | 771 | `e1faaa3e3c15b614c7e5534a77558f8584e8c12eb64e565cc10d12b439b6841d` | MATCH |

### 4.4 Runtime, Scene, Audio, Sandbox & UI Integration Hosts (11 Files)

| # | Original Path | Copied Path | Bytes | Lines | SHA-256 (Original & Copy Identical) | Status |
|---:|---|---|---:|---:|---|---|
| 49 | `src/game/generation/mazeGenerator.js` | `reference/web-hazards/src/game/generation/mazeGenerator.js` | 34,738 | 975 | `56c23db4ede80e3f93889983bd06516ba20681557f0ab92b9b63305c984cdb30` | MATCH |
| 50 | `src/game/three/buildMazeMeshes.js` | `reference/web-hazards/src/game/three/buildMazeMeshes.js` | 30,536 | 985 | `9b6c84b8a9cdaff2e3026db5ea1858c720af42a49c2a7ec9c0e0d256b41b30a7` | MATCH |
| 51 | `src/game/three/highContrastOutlines.js` | `reference/web-hazards/src/game/three/highContrastOutlines.js` | 23,148 | 796 | `ab5c096b14d9a9ca70e2a5252cd1d20acdbe71c3256c44d43fc93758dabb4a76` | MATCH |
| 52 | `src/game/three/audioSynthesis.js` | `reference/web-hazards/src/game/three/audioSynthesis.js` | 248,374 | 8,963 | `8c9710f8e87f604f0cf2c8056131a90ea8ac3fc6882ea7a80165411797d05bbd` | MATCH |
| 53 | `src/game/three/HorrorAudioEngine.js` | `reference/web-hazards/src/game/three/HorrorAudioEngine.js` | 212,617 | 6,220 | `9224e3843155dea2056815b401488a5245d4c7f2a2b825795be3107e9caf09f2` | MATCH |
| 54 | `src/game/three/MazeSceneEngine.js` | `reference/web-hazards/src/game/three/MazeSceneEngine.js` | 430,504 | 12,475 | `7ab017c4e8886aee71bec450c7a5f238984a799321abd2a52d7a1dcbcbdba55e` | MATCH |
| 55 | `src/game/sandbox/sandboxTopology.js` | `reference/web-hazards/src/game/sandbox/sandboxTopology.js` | 22,465 | 638 | `4014bf259b041ce0f9e6d4dd5c5a853e3c99ac7ad94e25b5de7033293bd7abf2` | MATCH |
| 56 | `src/game/sandbox/sandboxDiagnostics.js` | `reference/web-hazards/src/game/sandbox/sandboxDiagnostics.js` | 38,156 | 974 | `228f567c115f67000a8f956b3ea18b018627c11cd8465bfe2a52018e8ad3d015` | MATCH |
| 57 | `src/components/game/centerCrosshairState.js` | `reference/web-hazards/src/components/game/centerCrosshairState.js` | 9,466 | 316 | `8d7cfdc1da57917b6f1258bba8717a8119e4371e555f89b7cd94f68a333061db` | MATCH |
| 58 | `src/game/mechanics/minimap.js` | `reference/web-hazards/src/game/mechanics/minimap.js` | 45,414 | 1,445 | `c4b55378788c3b358020772ac06ea0c812592404679de2a29e703e33d3caee03` | MATCH |
| 59 | `src/game/mechanics/scoring.js` | `reference/web-hazards/src/game/mechanics/scoring.js` | 24,059 | 774 | `ee2e852f46c9a6c0cce05ed625a32cd9dd29d1b5b1b4ddbe9c42dd22fd4d0440` | MATCH |

---

## 5. Intentionally Excluded Unrelated Web Files (Documented Only via Line References)

To keep `reference/web-hazards/` clean and focused without copying unrelated Web application chrome, the following React/DOM/Firebase/engine files were **not copied**; their exact hazard-related hooks are documented with file paths and line numbers in `INTEGRATION_POINTS.md`:

- **React UI & Sandbox Modals:** `src/components/game/MazeViewport3D.jsx`, `src/components/game/CenterCrosshair.jsx`, `src/components/game/Minimap3D.jsx`, `src/components/game/HowToPlayContent.jsx`, `src/components/sandbox/DeveloperSandboxView.jsx`, `src/components/sandbox/ManualGridEditorModal.jsx`, `src/components/sandbox/SandboxDiagnosticsModal.jsx`.
- **State Reducer & Cloud Persistence:** `src/game/engine/gameReducer.js` (`DAMAGE_PLAYER` at lines 2757–2809), `src/services/cloudSaveService.js` (lines 239, 259 — explicitly confirms hazards are regenerated from seed rather than persisted), `src/game/engine/cloudSaveRestoration.js` (line 13).
- **Enemy AI Consumers:** `src/game/three/EnemyAgent.js` and `src/game/three/EnemyManager.js` (enemies react only via `maze.propColliders` avoidance and `soundEvent` investigation; they have zero direct imports of hazard modules and take no direct hazard damage).
- **NPM External Dependency:** `three` (`0.182.0` in Web `package.json` vs `0.187` target on Android) — external package, not copied.
