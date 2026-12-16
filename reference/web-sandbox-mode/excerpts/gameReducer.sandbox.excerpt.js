// === src/game/engine/gameReducer.js : lines 1040-1140 (applyStartSandboxTransition) ===
1040:   })
1041: }
1042: 
1043: function applyStartSandboxTransition(state, action = {}) {
1044:   const payload = action?.sandboxPayload?.isSandbox
1045:     ? action.sandboxPayload
1046:     : buildSandboxRuntimePayload(action?.sandboxConfig ?? action?.maze?.sandboxConfig)
1047:   const targetLevel = DEFAULT_INITIAL_LEVEL
1048:   const hasExplicitBaseSeed =
1049:     action?.baseSeed !== undefined &&
1050:     action?.baseSeed !== null &&
1051:     action?.baseSeed !== ''
1052:   const baseSeed = hasExplicitBaseSeed
1053:     ? normalizeBaseSeed(action.baseSeed)
1054:     : payload.config.seed
1055:       ? normalizeBaseSeed(payload.config.seed)
1056:       : generateFreshBaseSeed(state?.baseSeed ?? state?.seed)
1057: 
1058:   const levelConfig = getLevelConfig(
1059:     targetLevel,
1060:     baseSeed,
1061:     action?.progressionConfig
1062:   )
1063:   const levelSeed = levelConfig.seed
1064:   const objectivesEnabled =
1065:     action?.objectivesEnabled !== undefined
1066:       ? action.objectivesEnabled !== false
1067:       : payload.objectivesEnabled
1068: 
1069:   const maze =
1070:     isMatchingPrebuiltMaze(action?.maze, levelConfig, levelSeed) &&
1071:     action?.maze?.isSandbox
1072:       ? synchronizeMazeMetadata(action.maze, levelConfig, levelSeed, baseSeed)
1073:       : synchronizeMazeMetadata(
1074:           generateMaze({
1075:             seed: levelSeed,
1076:             baseSeed,
1077:             level: targetLevel,
1078:             objectivesEnabled,
1079:             progressionConfig: action?.progressionConfig,
1080:             sandboxConfig: payload.config,
1081:           }),
1082:           levelConfig,
1083:           levelSeed,
1084:           baseSeed
1085:         )
1086: 
1087:   const { flareAmmo, maxFlareAmmo, chamberLoaded } = resolveInitialFlareState(action)
1088: 
1089:   return buildStateFromMaze(maze, levelSeed, (state?.eventCounter || 0) + 1, {
1090:     currentLevel: targetLevel,
1091:     levelsCompleted: 0,
1092:     highestLevelReached: targetLevel,
1093:     baseSeed,
1094:     objectivesEnabled,
1095:     isSandbox: true,
1096:     gameMode: GAME_MODES.SANDBOX,
1097:     sandboxConfig: payload.config,
1098:     sandboxPayload: payload,
1099:     maxHealth: action?.maxHealth ?? 100,
1100:     maxBattery: action?.maxBattery ?? 100,
1101:     flareAmmo,
1102:     maxFlareAmmo,
1103:     chamberLoaded,
1104:     levelBaseCumulativeScore: 0,
1105:     cumulativeScore: 0,
1106:     completedLevelScores: {},
1107:     runId: (state?.runId || 0) + 1,
1108:   })
1109: }
1110: 
1111: function appendEffects(existing, additions) {
1112:   if (!additions || additions.length === 0) return existing
1113:   const combined = [...existing, ...additions]
1114:   return combined.slice(-MAX_VISUAL_EFFECTS)
1115: }
1116: 
1117: function isSamePosition(a, b) {
1118:   return Boolean(a && b && a.row === b.row && a.col === b.col)
1119: }
1120: 
1121: function normalizePositionInput(action) {
1122:   if (
1123:     action?.position &&
1124:     Number.isInteger(action.position.row) &&
1125:     Number.isInteger(action.position.col)
1126:   ) {
1127:     return { row: action.position.row, col: action.position.col }
1128:   }
1129: 
1130:   if (Number.isInteger(action?.row) && Number.isInteger(action?.col)) {
1131:     return { row: action.row, col: action.col }
1132:   }
1133: 
1134:   return null
1135: }
1136: 
1137: /**
1138:  * Collects (or rejects on full vitals/battery) a collectible item at `position`.
1139:  * Health Capsules and Energy Cells activate immediately without entering inventory;
1140:  * Soul Shards immediately update bonus survival score; Echo Reveal increments ability inventory.

// === src/game/engine/gameReducer.js : lines 2675-2735 (START_SANDBOX & RESTORE_CLOUD_SAVE sandbox stripping) ===
2675:     }
2676: 
2677:     case 'START_SANDBOX': {
2678:       return applyStartSandboxTransition(state, action)
2679:     }
2680: 
2681:     case 'RESTORE_CLOUD_SAVE': {
2682:       const restored = action?.restoredState
2683:       if (
2684:         !restored ||
2685:         typeof restored !== 'object' ||
2686:         Boolean(restored.isSandbox) ||
2687:         Boolean(restored.sandboxConfig) ||
2688:         Boolean(restored.sandboxPayload) ||
2689:         (restored.gameMode !== undefined &&
2690:           restored.gameMode !== GAME_MODES.STANDARD) ||
2691:         !restored.maze ||
2692:         !Array.isArray(restored.maze.grid) ||
2693:         !restored.playerPos ||
2694:         !Number.isInteger(restored.playerPos.row) ||
2695:         !Number.isInteger(restored.playerPos.col)
2696:       ) {
2697:         return state
2698:       }
2699:       const nextRunId = Math.max(
2700:         (state?.runId || 0) + 1,
2701:         Number.isInteger(restored.runId) ? restored.runId : 1
2702:       )
2703:       const restoredMaxFlareAmmo = resolveFlareAmmoCap(
2704:         restored.maxFlareAmmo ?? MAX_FLARE_AMMO
2705:       )
2706:       const restoredFlareAmmo = normalizeFlareAmmo(
2707:         restored.flareAmmo,
2708:         restoredMaxFlareAmmo,
2709:         STARTING_FLARE_AMMO
2710:       )
2711:       const restoredChamberLoaded = normalizeFlareChamberLoaded(
2712:         restored.chamberLoaded,
2713:         restoredFlareAmmo
2714:       )
2715:       return {
2716:         ...restored,
2717:         isSandbox: false,
2718:         gameMode: GAME_MODES.STANDARD,
2719:         sandboxConfig: null,
2720:         sandboxPayload: null,
2721:         maxFlareAmmo: restoredMaxFlareAmmo,
2722:         flareAmmo: restoredFlareAmmo,
2723:         chamberLoaded: restoredChamberLoaded,
2724:         restoredIncapacitatedEnemies: Array.isArray(restored.restoredIncapacitatedEnemies)
2725:           ? restored.restoredIncapacitatedEnemies
2726:           : [],
2727:         runId: nextRunId,
2728:       }
2729:     }
2730: 
2731:     case 'SET_OBJECTIVES_ENABLED': {
2732:       const enabled = action.enabled !== false
2733:       if (Boolean(state.objectivesEnabled) === enabled) {
2734:         return state
2735:       }

