import * as THREE from 'three';
import { CELL_TYPES } from '../generation/mazeConfig';
import { gridToWorld } from '../world/worldCoords';
import { buildMazeMeshes, disposeMazeGroup } from './buildMazeMeshes';
import { safePerfNow } from './session/performanceDiagnostics';
import {
  applyEnvironmentConfig,
  buildEnvironment,
  buildEnvironmentAsync,
  collectEnvironmentBackdropTextures,
  disposeEnvironment,
  prepareEnvironmentBackdropAsync,
  stepEnvironmentAtmosphere,
  stepSpiritLanternLighting,
} from './buildEnvironment';
import {
  buildCeilingVents,
  disposeCeilingVents,
  getGalvanizedMetalTextureSet,
  isCeilingVentPresetCached,
  pruneUnusedCeilingVentPools,
  syncCeilingVentsQuality,
  warmGalvanizedMetalTextureSetAsync,
} from './buildCeilingVents';
import {
  buildCeilingLights,
  disposeCeilingLights,
  stepCeilingLights,
  syncCeilingLightsQuality,
} from './buildCeilingLights';
import {
  buildCeilingElectrical,
  disposeCeilingElectrical,
  syncCeilingElectricalQuality,
} from './buildCeilingElectrical';
import {
  buildStructuralDeterioration,
  disposeStructuralDeterioration,
  pruneUnusedStructuralDeteriorationPools,
  syncStructuralDeteriorationQuality,
} from './buildStructuralDeterioration';
import { mergeAndBuildPropCollisionIndex } from '../world/propCollision';
import { resolveGridCollision } from '../world/gridCollision';
import {
  buildEnvironmentalProps,
  collectEnvironmentalPropPresetTextures,
  disposeEnvironmentalProps,
  isEnvironmentalPropPresetCached,
  pruneUnusedEnvironmentalPropPools,
  syncEnvironmentalPropsQuality,
  warmEnvironmentalPropTextureSetAsync,
} from './buildEnvironmentalProps';
import { EnvironmentalFurnitureController } from './EnvironmentalFurnitureController';
import {
  buildHazardDecoys,
  disposeHazardDecoys,
  pruneUnusedHazardDecoyPools,
  stepHazardDecoys,
  syncHazardDecoysQuality,
} from './buildHazardDecoys';
import {
  buildHazards,
  disposeHazards,
  pruneUnusedHazardPools,
  syncHazardsQuality,
} from './hazards/buildHazards';
import { HazardManager } from './hazards/HazardManager';
import {
  buildElevatorScenery,
  disposeElevatorScenery,
  getElevatorColliderDescriptors,
  getElevatorFloorHeightAtWorld,
  getElevatorTextureSet,
  getExtractionDeckOffsetY,
  getStartElevatorOffsetY,
  isElevatorPortalEnabled,
  isElevatorSceneryPresetCached,
  isElevatorShaftsEnabled,
  pruneUnusedElevatorSceneryPools,
  resolveElevatorShaftCutouts,
  setElevatorExitLockedState,
  setExtractionElevatorSequenceState,
  setStartElevatorSequenceState,
  stepElevatorLandingDustPool,
  syncElevatorLandingDustConfig,
  syncElevatorSceneryQuality,
  triggerElevatorLandingDust,
  updateExtractionElevatorScenery,
  updateStartElevatorScenery,
  warmElevatorTextureSetAsync,
} from './buildElevatorScenery';
import {
  buildElevatorShafts,
  disposeElevatorShafts,
  getShaftPlaqueAtlasTexture,
  getWireRopeTextureSet,
  isElevatorShaftPresetCached,
  pruneUnusedElevatorShaftPools,
  syncElevatorShaftsLighting,
  syncElevatorShaftsQuality,
  syncExtractionShaftState,
  warmElevatorShaftPools,
} from './buildElevatorShafts';
import { CollectibleManager } from './CollectibleManager';
import { EnemyManager } from './EnemyManager';
import { HidingSpotManager } from './HidingSpotManager';
import {
  buildHidingSpotMesh,
  collectHidingSpotPresetTextures,
  isHidingSpotPresetCached,
  pruneUnusedHidingSpotPools,
  syncHidingSpotQuality,
  updateHidingSpotVisualState,
  warmHidingSpotTextureSetAsync,
} from './buildHidingSpots';
import { applyHighContrastToScene } from './highContrastOutlines';
import {
  buildPlayer,
  disposePlayer,
  resolvePlayerStartOrientation,
  syncPlayerQuality,
} from './buildPlayer';
import { PlayerAnimator } from './PlayerAnimator';
import {
  PLAYER_TEXTURE_KEYS,
  getPlayerTextureSet,
  isPlayerTexturePresetCached,
  pruneUnusedPlayerTexturePools,
  warmPlayerTextureFamilyAsync,
} from './playerTextures';
import { createMazeChunkLayout } from './spatialChunking';
import {
  SURFACE_PART_KEYS,
  getMazeSurfaceTextureSet,
  isMazeSurfacePresetCached,
  pruneUnusedMazeSurfacePools,
  syncMazeGroupSurfaceTextures,
  syncMazeSurfaceTextureAnisotropy,
  warmMazeSurfaceTexturePartAsync,
} from './mazeSurfaceTextures';
import {
  CAMERA_RIG_DEFAULTS,
  DEFAULT_RENDER_QUALITY_PRESET,
  normalizeQualityPreset,
  resolveRenderConfig,
} from './renderConfig';
import {
  MAX_CACHED_QUALITY_PRESETS,
  nowMs,
  yieldToEventLoop,
} from './sharedResources';
import { FirstPersonWeaponRig } from './FirstPersonWeaponRig';
import {
  FLARE_PROJECTILE_GRAVITY,
  FLARE_PROJECTILE_MAX_DISTANCE,
  FLARE_PROJECTILE_MAX_LIFETIME_SEC,
  FLARE_PROJECTILE_RADIUS,
  FLARE_PROJECTILE_SPEED,
} from '../mechanics/flareGunConfig';
import { resolveSweptFlareStep } from '../mechanics/flareProjectilePhysics';
import {
  FLASHLIGHT_ANGLE,
  FLASHLIGHT_COLOR,
  FLASHLIGHT_DECAY,
  FLASHLIGHT_DISTANCE,
  FLASHLIGHT_PENUMBRA,
  FLASHLIGHT_SHADOW_SETTINGS,
  FLASHLIGHT_TP_BASE_HEIGHT,
  FLASHLIGHT_TP_POSITION,
  FLASHLIGHT_TP_TARGET_POSITION,
  resolveFlashlightShadowMapSize,
} from '../mechanics/flashlightConfig';
import {
  ENVIRONMENTAL_OBJECT_TYPES,
  SANDBOX_CATEGORY_IDS,
  isSandboxItemEnabled,
} from '../sandbox/sandboxConfig';

function isEnvEnabled(maze, itemType) {
  const sandboxConfig = maze?.sandboxConfig || null;
  return (
    !sandboxConfig ||
    isSandboxItemEnabled(
      sandboxConfig,
      SANDBOX_CATEGORY_IDS.ENVIRONMENTAL_OBJECTS,
      itemType
    )
  );
}

function resolveInitialExitLocked(maze) {
  if (!maze) return false;
  const keycardExitLockEnabled = isEnvEnabled(
    maze,
    ENVIRONMENTAL_OBJECT_TYPES.KEYCARD_EXIT_LOCK
  );
  const extractionElevatorEnabled = isEnvEnabled(
    maze,
    ENVIRONMENTAL_OBJECT_TYPES.EXTRACTION_ELEVATOR
  );
  if (!keycardExitLockEnabled || !extractionElevatorEnabled) {
    return false;
  }
  return Boolean(
    maze.objectivesEnabled !== false &&
      maze.keycardMetadata?.isExitLockedByDefault !== false &&
      Array.isArray(maze.keycards) &&
      maze.keycards.length > 0
  );
}

function resolveEffectiveExitLocked(maze, locked) {
  if (!locked) return false;
  if (!maze?.sandboxConfig) return Boolean(locked);
  return Boolean(
    locked &&
      isEnvEnabled(maze, ENVIRONMENTAL_OBJECT_TYPES.KEYCARD_EXIT_LOCK) &&
      isEnvEnabled(maze, ENVIRONMENTAL_OBJECT_TYPES.EXTRACTION_ELEVATOR)
  );
}

/**
 * Production native 3D underground facility maze scene builder for THE ABYSS Android.
 *
 * Composes all Prompt 3 + Prompt 4 + Prompt 5 static architectural, atmospheric,
 * and procedural third-person player character layers:
 * - Maze floor, neighbor-face-culled walls, precast wall caps, and coffered ceiling
 *   with clean vertical shaft cutouts above maze.start and maze.exit
 * - Underground facility environment: cavern sky dome, concrete sub-floor apron,
 *   vault plinth, instanced outer piers, cavern roof vault, overhead gantries,
 *   HVAC manifolds, draped catenary cables, warning beacons, dust motes, fog &
 *   shadowless global lighting
 * - Ceiling HVAC trunks & 4 weathered architectural vent grille types (y >= 3.06m)
 * - Industrial ceiling light fixtures (3 types, ~58/24/18 working/flickering/out)
 *   with strictly preset-budgeted non-shadow PointLights (0 / 2 / 4)
 * - Static architectural start/exit elevator portals & vertical shafts
 * - Stationary procedural third-person human explorer character placed at
 *   maze.start facing the first open corridor (East -> South -> North -> West)
 *
 * Supports live settings & quality-preset updates without rebuilding geometry,
 * clean pause/reducedMotion freezing, and deterministic idempotent disposal.
 */

const CAMERA_LOOK_TARGET_HEIGHT = CAMERA_RIG_DEFAULTS.targetHeight;
const CAMERA_INITIAL_DISTANCE_METERS = CAMERA_RIG_DEFAULTS.followDistance;
const CAMERA_INITIAL_YAW_OFFSET_RAD = 0.14;
const CAMERA_INITIAL_PITCH_RAD = -0.105;

function isWalkableCell(grid, row, col) {
  return (
    Array.isArray(grid) &&
    row >= 0 &&
    row < grid.length &&
    Array.isArray(grid[row]) &&
    col >= 0 &&
    col < grid[row].length &&
    grid[row][col] === CELL_TYPES.PATH
  );
}

function findInitialWalkableCell(maze) {
  const grid = maze?.grid;
  if (!Array.isArray(grid) || grid.length === 0) {
    return null;
  }

  const start = maze?.start;
  if (
    start &&
    Number.isInteger(start.row) &&
    Number.isInteger(start.col) &&
    isWalkableCell(grid, start.row, start.col)
  ) {
    return { row: start.row, col: start.col };
  }

  for (let r = 0; r < grid.length; r += 1) {
    const rowArr = grid[r];
    if (!Array.isArray(rowArr)) continue;
    for (let c = 0; c < rowArr.length; c += 1) {
      if (rowArr[c] === CELL_TYPES.PATH) {
        return { row: r, col: c };
      }
    }
  }

  return null;
}

function countOpenRun(grid, startRow, startCol, dRow, dCol) {
  let steps = 0;
  let r = startRow + dRow;
  let c = startCol + dCol;
  while (isWalkableCell(grid, r, c)) {
    steps += 1;
    r += dRow;
    c += dCol;
  }
  return steps;
}

/**
 * Computes a guaranteed-walkable initial camera vantage pose inside the open
 * corridor cell directly ahead of `maze.start` looking back toward the
 * stationary procedural player character so the entire ~1.80m silhouette
 * (boot soles to hair crown) is cleanly framed inside the broken start
 * elevator portal with zero wall or jamb occlusion.
 */
export function computeMazeCorridorCameraPose(maze, playerOrientation = null) {
  const defaultHoriz =
    CAMERA_INITIAL_DISTANCE_METERS * Math.cos(CAMERA_INITIAL_PITCH_RAD);
  const defaultHeight =
    CAMERA_LOOK_TARGET_HEIGHT -
    CAMERA_INITIAL_DISTANCE_METERS * Math.sin(CAMERA_INITIAL_PITCH_RAD);
  const fallbackPlayerAnchor = new THREE.Vector3(0, 0, 0);
  const fallbackPosition = new THREE.Vector3(
    defaultHoriz * Math.sin(CAMERA_INITIAL_YAW_OFFSET_RAD),
    defaultHeight,
    defaultHoriz * Math.cos(CAMERA_INITIAL_YAW_OFFSET_RAD)
  );
  const fallbackLookAt = new THREE.Vector3(0, CAMERA_LOOK_TARGET_HEIGHT, 0);
  const fallbackDir = new THREE.Vector3(1, 0, 0);

  const startCell = findInitialWalkableCell(maze);
  if (!startCell) {
    return {
      position: fallbackPosition,
      lookAt: fallbackLookAt,
      playerAnchor: fallbackPlayerAnchor,
      followDistance: CAMERA_INITIAL_DISTANCE_METERS,
      forward: fallbackDir,
      startCell: null,
      corridorRunCells: 0,
      orientation: null,
    };
  }

  const startWorld = gridToWorld(startCell.row, startCell.col, maze);
  if (!startWorld) {
    return {
      position: fallbackPosition,
      lookAt: fallbackLookAt,
      playerAnchor: fallbackPlayerAnchor,
      followDistance: CAMERA_INITIAL_DISTANCE_METERS,
      forward: fallbackDir,
      startCell,
      corridorRunCells: 0,
      orientation: null,
    };
  }

  const orientation =
    playerOrientation || resolvePlayerStartOrientation(maze, startCell);
  const forward = orientation.forward.clone().normalize();
  const right = new THREE.Vector3(-forward.z, 0, forward.x);

  const corridorRunCells = countOpenRun(
    maze.grid,
    startCell.row,
    startCell.col,
    orientation.dRow,
    orientation.dCol
  );

  // Place the initial free-look camera along the open corridor ahead of
  // maze.start at the canonical 4.2m medium third-person distance with a
  // gentle 3/4 lateral angle (~8 deg) and slight downward pitch (~-6 deg).
  // Even in a 1-cell corridor run (far wall at +6.0m), the camera sits >1.8m
  // clear of the far wall, >1.4m clear of corridor side walls, and >1.0m clear
  // of the broken elevator doorway jambs (±1.27m) while framing the entire
  // ~1.80m stationary player silhouette (boots to hair crown).
  const initialDistance = orientation.isOpen
    ? CAMERA_INITIAL_DISTANCE_METERS
    : 1.55;
  const horizDist = initialDistance * Math.cos(CAMERA_INITIAL_PITCH_RAD);
  const forwardDistance = horizDist * Math.cos(CAMERA_INITIAL_YAW_OFFSET_RAD);
  const lateralOffset = horizDist * Math.sin(CAMERA_INITIAL_YAW_OFFSET_RAD);
  const cameraY =
    CAMERA_LOOK_TARGET_HEIGHT -
    initialDistance * Math.sin(CAMERA_INITIAL_PITCH_RAD);

  const playerAnchor = new THREE.Vector3(startWorld.x, 0, startWorld.z);
  const position = new THREE.Vector3(
    startWorld.x + forward.x * forwardDistance + right.x * lateralOffset,
    cameraY,
    startWorld.z + forward.z * forwardDistance + right.z * lateralOffset
  );

  const lookAt = new THREE.Vector3(
    startWorld.x,
    CAMERA_LOOK_TARGET_HEIGHT,
    startWorld.z
  );

  return {
    position,
    lookAt,
    playerAnchor,
    followDistance: CAMERA_INITIAL_DISTANCE_METERS,
    forward,
    startCell,
    corridorRunCells,
    orientation,
  };
}

const CONCRETE_SURFACE_PARTS = SURFACE_PART_KEYS;

export function areMazeScenePresetTexturesCached(
  qualityPreset = DEFAULT_RENDER_QUALITY_PRESET
) {
  const presetId = normalizeQualityPreset(qualityPreset);
  return Boolean(
    isMazeSurfacePresetCached(presetId) &&
      isElevatorSceneryPresetCached(presetId) &&
      isElevatorShaftPresetCached(presetId) &&
      isCeilingVentPresetCached(presetId) &&
      isEnvironmentalPropPresetCached(presetId) &&
      isHidingSpotPresetCached(presetId) &&
      isPlayerTexturePresetCached(presetId)
  );
}

/**
 * Cooperatively warms every procedural DataTexture family required by
 * `qualityPreset` in bounded, cancellable slices without mutating any live
 * scene materials or pruning existing texture pools.
 *
 * Returns `true` when all texture families are ready in cache, or `false` if
 * cancelled before completion.
 */
export async function prepareMazeScenePresetResourcesAsync(
  qualityPreset = DEFAULT_RENDER_QUALITY_PRESET,
  { shouldCancel = null, budgetMs = 8 } = {}
) {
  const presetId = normalizeQualityPreset(qualityPreset);
  const isCancelled = () =>
    typeof shouldCancel === 'function' && Boolean(shouldCancel());

  if (isCancelled()) return false;
  if (areMazeScenePresetTexturesCached(presetId)) {
    return true;
  }

  for (let i = 0; i < CONCRETE_SURFACE_PARTS.length; i += 1) {
    if (isCancelled()) return false;
    const bundle = await warmMazeSurfaceTexturePartAsync(CONCRETE_SURFACE_PARTS[i], {
      qualityPreset: presetId,
      shouldCancel: isCancelled,
      budgetMs,
    });
    if (!bundle || isCancelled()) return false;
  }

  if (isCancelled()) return false;
  const elevBundle = await warmElevatorTextureSetAsync(presetId, {
    shouldCancel: isCancelled,
    budgetMs,
  });
  if (!elevBundle || isCancelled()) return false;

  if (isCancelled()) return false;
  warmElevatorShaftPools(presetId);

  if (isCancelled()) return false;
  const ventBundle = await warmGalvanizedMetalTextureSetAsync(presetId, {
    shouldCancel: isCancelled,
    budgetMs,
  });
  if (!ventBundle || isCancelled()) return false;

  if (isCancelled()) return false;
  const propBundle = await warmEnvironmentalPropTextureSetAsync(presetId, {
    shouldCancel: isCancelled,
    budgetMs,
  });
  if (!propBundle || isCancelled()) return false;

  if (isCancelled()) return false;
  const hidingBundle = await warmHidingSpotTextureSetAsync(presetId, {
    shouldCancel: isCancelled,
    budgetMs,
  });
  if (!hidingBundle || isCancelled()) return false;

  for (let i = 0; i < PLAYER_TEXTURE_KEYS.length; i += 1) {
    if (isCancelled()) return false;
    const playerBundle = await warmPlayerTextureFamilyAsync(PLAYER_TEXTURE_KEYS[i], {
      qualityPreset: presetId,
      shouldCancel: isCancelled,
      budgetMs,
    });
    if (!playerBundle || isCancelled()) return false;
  }

  return !isCancelled();
}

function disposePartialSceneSubsystems(parts, scene) {
  if (parts.enemyManager) {
    try {
      parts.enemyManager.dispose();
    } catch {
      // Ignore partial teardown errors.
    }
    parts.enemyManager = null;
  }
  if (parts.hidingSpotManager) {
    try {
      parts.hidingSpotManager.dispose();
    } catch {
      // Ignore partial teardown errors.
    }
    parts.hidingSpotManager = null;
  }
  if (parts.collectibleManager) {
    try {
      parts.collectibleManager.dispose();
    } catch {
      // Ignore partial teardown errors.
    }
    parts.collectibleManager = null;
  }
  if (parts.playerGroup) {
    try {
      disposePlayer(parts.playerGroup);
    } catch {
      // Ignore partial teardown errors.
    }
    parts.playerGroup = null;
  }
  if (parts.structuralDeteriorationGroup) {
    try {
      disposeStructuralDeterioration(parts.structuralDeteriorationGroup);
    } catch {
      // Ignore partial teardown errors.
    }
    parts.structuralDeteriorationGroup = null;
  }
  if (parts.ceilingElectricalGroup) {
    try {
      disposeCeilingElectrical(parts.ceilingElectricalGroup);
    } catch {
      // Ignore partial teardown errors.
    }
    parts.ceilingElectricalGroup = null;
  }
  if (parts.ceilingLightsGroup) {
    try {
      disposeCeilingLights(parts.ceilingLightsGroup);
    } catch {
      // Ignore partial teardown errors.
    }
    parts.ceilingLightsGroup = null;
  }
  if (parts.ceilingVentsGroup) {
    try {
      disposeCeilingVents(parts.ceilingVentsGroup);
    } catch {
      // Ignore partial teardown errors.
    }
    parts.ceilingVentsGroup = null;
  }
  if (parts.hazardManager) {
    try {
      parts.hazardManager.dispose();
    } catch {
      // Ignore partial teardown errors.
    }
    parts.hazardManager = null;
  }
  if (parts.hazardsGroup) {
    try {
      disposeHazards(parts.hazardsGroup);
    } catch {
      // Ignore partial teardown errors.
    }
    parts.hazardsGroup = null;
  }
  if (parts.hazardDecoysGroup) {
    try {
      disposeHazardDecoys(parts.hazardDecoysGroup);
    } catch {
      // Ignore partial teardown errors.
    }
    parts.hazardDecoysGroup = null;
  }
  if (parts.environmentalPropsGroup) {
    try {
      disposeEnvironmentalProps(parts.environmentalPropsGroup);
    } catch {
      // Ignore partial teardown errors.
    }
    parts.environmentalPropsGroup = null;
  }
  if (parts.elevatorShaftsGroup) {
    try {
      disposeElevatorShafts(parts.elevatorShaftsGroup);
    } catch {
      // Ignore partial teardown errors.
    }
    parts.elevatorShaftsGroup = null;
  }
  if (parts.elevatorSceneryGroup) {
    try {
      disposeElevatorScenery(parts.elevatorSceneryGroup);
    } catch {
      // Ignore partial teardown errors.
    }
    parts.elevatorSceneryGroup = null;
  }
  if (parts.mazeGroup) {
    try {
      disposeMazeGroup(parts.mazeGroup);
    } catch {
      // Ignore partial teardown errors.
    }
    parts.mazeGroup = null;
  }
  if (parts.environmentGroup) {
    try {
      disposeEnvironment(parts.environmentGroup, scene);
    } catch {
      // Ignore partial teardown errors.
    }
    parts.environmentGroup = null;
  }
  if (parts.root) {
    if (parts.root.parent) {
      parts.root.parent.remove(parts.root);
    }
    parts.root.clear();
  }
}

function createMazeSceneController({
  scene,
  initialConfig,
  mazeSceneData,
  root,
  parts,
  shaftCutouts,
  playerOrientation,
  cameraPose,
  renderer = null,
  deferInactiveShadowCast = false,
  onFurnitureCue = null,
  onFlareImpact = null,
}) {
  let activeConfig = resolveRenderConfig(initialConfig || {});
  let disposed = false;
  let activeQualityPreset =
    activeConfig.presetId || DEFAULT_RENDER_QUALITY_PRESET;
  const initialMaze = mazeSceneData?.maze ?? null;
  let currentExitLocked = resolveInitialExitLocked(initialMaze);
  let currentExtractionStage = 'idle';

  const playerAnimator = parts.playerGroup
    ? new PlayerAnimator(parts.playerGroup, {
        reducedMotion: activeConfig.reducedMotion,
      })
    : null;

  const lightingFocusWorldPos = parts.playerGroup
    ? new THREE.Vector3(
        parts.playerGroup.position.x,
        parts.playerGroup.position.y + CAMERA_LOOK_TARGET_HEIGHT,
        parts.playerGroup.position.z
      )
    : cameraPose.position.clone();

  const syncLightingFocus = (playerPos = null, fallbackCameraPos = null) => {
    const target =
      playerPos && Number.isFinite(playerPos.x) && Number.isFinite(playerPos.z)
        ? playerPos
        : parts.playerGroup?.position || fallbackCameraPos || null;

    if (target && Number.isFinite(target.x) && Number.isFinite(target.z)) {
      const targetY =
        target === fallbackCameraPos && Number.isFinite(target.y)
          ? target.y
          : (Number.isFinite(target.y) ? target.y : 0) +
            CAMERA_LOOK_TARGET_HEIGHT;
      lightingFocusWorldPos.set(target.x, targetY, target.z);
    }
    return lightingFocusWorldPos;
  };

  if (parts.playerGroup && parts.elevatorSceneryGroup) {
    const startDeckY = getElevatorFloorHeightAtWorld(
      parts.playerGroup.position.x,
      parts.playerGroup.position.z,
      parts.elevatorSceneryGroup
    );
    parts.playerGroup.position.y = startDeckY;
    if (cameraPose?.playerAnchor) {
      cameraPose.playerAnchor.y = startDeckY;
    }
  }

  const elevatorColliders = parts.elevatorSceneryGroup
    ? getElevatorColliderDescriptors(parts.elevatorSceneryGroup)
    : [];
  const hasHidingSpots = Boolean(parts.hidingSpotManager?.getCount?.() > 0);
  const hasHazards = Boolean(parts.hazardManager?.getCount?.() > 0);
  let propCollisionIndex = initialMaze
    ? mergeAndBuildPropCollisionIndex(initialMaze, elevatorColliders, {
        allowEmpty:
          hasHidingSpots || hasHazards || Boolean(initialMaze?.sandboxConfig),
      })
    : null;
  if (initialMaze && propCollisionIndex) {
    initialMaze.propColliders = propCollisionIndex;
  }
  if (propCollisionIndex && parts.hidingSpotManager && !parts.hidingSpotManager.isDisposed) {
    parts.hidingSpotManager.syncCollidersToIndex(propCollisionIndex);
  }
  if (propCollisionIndex && parts.hazardManager && !parts.hazardManager.isDisposed) {
    parts.hazardManager.syncCollidersToIndex(propCollisionIndex, initialMaze);
  }

  const environmentalFurnitureController =
    initialMaze && parts.environmentalPropsGroup
      ? new EnvironmentalFurnitureController({
          root,
          maze: initialMaze,
          propsGroup: parts.environmentalPropsGroup,
          propCollisionIndex,
          reducedMotion: Boolean(activeConfig.reducedMotion),
          particlesEnabled: activeConfig?.environment?.particlesEnabled !== false,
          qualityPreset: activeQualityPreset,
          onFurnitureCue,
        })
      : null;

  const initialPlayerX = Number.isFinite(parts.playerGroup?.position?.x)
    ? parts.playerGroup.position.x
    : 0;
  const initialPlayerY = Number.isFinite(parts.playerGroup?.position?.y)
    ? parts.playerGroup.position.y
    : 0;
  const initialPlayerZ = Number.isFinite(parts.playerGroup?.position?.z)
    ? parts.playerGroup.position.z
    : 0;
  const initialPlayerYaw = Number.isFinite(parts.playerGroup?.rotation?.y)
    ? parts.playerGroup.rotation.y
    : playerOrientation?.yaw ?? 0;

  // Single reusable flashlight rig / SpotLight pair matching web MazeSceneEngine.
  // Keep `spotlight.visible = true` permanently and toggle illumination via
  // `intensity` so Three.js shader light counts remain constant across gameplay.
  const flashlightRig = new THREE.Group();
  flashlightRig.name = 'maze-player-flashlight-rig';
  flashlightRig.rotation.order = 'YXZ';
  flashlightRig.position.set(
    initialPlayerX,
    initialPlayerY + FLASHLIGHT_TP_BASE_HEIGHT,
    initialPlayerZ
  );
  flashlightRig.rotation.set(0, initialPlayerYaw, 0);

  const initialShadowMapSize = resolveFlashlightShadowMapSize(
    activeQualityPreset
  );
  const initialShadowsEnabled = Boolean(
    !deferInactiveShadowCast &&
      activeConfig?.renderer?.shadowsEnabled &&
      (renderer?.shadowMap ? renderer.shadowMap.enabled : true)
  );

  const spotlight = new THREE.SpotLight(
    FLASHLIGHT_COLOR,
    0,
    FLASHLIGHT_DISTANCE,
    FLASHLIGHT_ANGLE,
    FLASHLIGHT_PENUMBRA,
    FLASHLIGHT_DECAY
  );
  spotlight.name = 'maze-player-flashlight';
  spotlight.castShadow = initialShadowsEnabled;
  spotlight.visible = true;
  spotlight.position.set(
    FLASHLIGHT_TP_POSITION.x,
    FLASHLIGHT_TP_POSITION.y,
    FLASHLIGHT_TP_POSITION.z
  );
  if (spotlight.shadow) {
    spotlight.shadow.autoUpdate = FLASHLIGHT_SHADOW_SETTINGS.autoUpdate;
    spotlight.shadow.needsUpdate = false;
    spotlight.shadow.focus = FLASHLIGHT_SHADOW_SETTINGS.focus;
    spotlight.shadow.bias = FLASHLIGHT_SHADOW_SETTINGS.bias;
    spotlight.shadow.normalBias = FLASHLIGHT_SHADOW_SETTINGS.normalBias;
    spotlight.shadow.radius = FLASHLIGHT_SHADOW_SETTINGS.radius;
    if (spotlight.shadow.mapSize) {
      spotlight.shadow.mapSize.set(initialShadowMapSize, initialShadowMapSize);
    }
    if (spotlight.shadow.camera) {
      spotlight.shadow.camera.near = FLASHLIGHT_SHADOW_SETTINGS.near;
      spotlight.shadow.camera.far = FLASHLIGHT_SHADOW_SETTINGS.far;
      spotlight.shadow.camera.fov = FLASHLIGHT_SHADOW_SETTINGS.fov;
      spotlight.shadow.camera.updateProjectionMatrix?.();
    }
  }

  const spotlightTarget = new THREE.Object3D();
  spotlightTarget.name = 'maze-player-flashlight-target';
  spotlightTarget.position.set(
    FLASHLIGHT_TP_TARGET_POSITION.x,
    FLASHLIGHT_TP_TARGET_POSITION.y,
    FLASHLIGHT_TP_TARGET_POSITION.z
  );
  spotlight.target = spotlightTarget;

  flashlightRig.add(spotlight);
  flashlightRig.add(spotlightTarget);
  root.add(flashlightRig);

  // Reusable camera-space first-person weapon & arms rig (mounted to camera by NativeSceneSession)
  const fpWeaponRig = new FirstPersonWeaponRig({
    qualityPreset: activeQualityPreset,
  });

  // Pooled flare projectile visuals (zero per-frame heap allocations)
  const MAX_FLARE_PROJECTILES = 6;
  const FLARE_IMPACT_LINGER_SEC = 0.28;
  const flareCoreGeo = new THREE.SphereGeometry(0.055, 8, 6);
  const flareHaloGeo = new THREE.SphereGeometry(0.115, 8, 6);
  const flareCoreMat = new THREE.MeshBasicMaterial({ color: 0xffd7a3 });
  const flareHaloMat = new THREE.MeshBasicMaterial({
    color: 0xff5a1f,
    transparent: true,
    opacity: 0.65,
    depthWrite: false,
  });
  const projectileRoot = new THREE.Group();
  projectileRoot.name = 'maze-flare-projectiles';
  root.add(projectileRoot);

  const flarePointLight = new THREE.PointLight(0xff7733, 0, 11, 1.8);
  flarePointLight.name = 'maze-flare-projectile-light';
  flarePointLight.castShadow = false;
  flarePointLight.visible = (activeConfig?.environment?.maxDynamicLights || 0) > 0;
  projectileRoot.add(flarePointLight);

  const projectilePool = [];
  for (let i = 0; i < MAX_FLARE_PROJECTILES; i += 1) {
    const group = new THREE.Group();
    group.name = `flare-projectile-${i}`;
    group.visible = false;

    const coreMesh = new THREE.Mesh(flareCoreGeo, flareCoreMat);
    coreMesh.name = `flare-projectile-core-${i}`;
    coreMesh.castShadow = false;
    coreMesh.receiveShadow = false;
    group.add(coreMesh);

    const haloMesh = new THREE.Mesh(flareHaloGeo, flareHaloMat);
    haloMesh.name = `flare-projectile-halo-${i}`;
    haloMesh.castShadow = false;
    haloMesh.receiveShadow = false;
    group.add(haloMesh);

    projectileRoot.add(group);
    projectilePool.push({
      active: false,
      impacted: false,
      age: 0,
      linger: 0,
      distance: 0,
      group,
      pos: new THREE.Vector3(),
      vel: new THREE.Vector3(),
    });
  }
  const projDirScratch = new THREE.Vector3();
  const projNextPosScratch = new THREE.Vector3();
  const activeMaze = mazeSceneData?.maze ?? null;

  const spawnFlareProjectile = ({
    origin,
    direction,
    speed = FLARE_PROJECTILE_SPEED,
  } = {}) => {
    if (disposed || !origin || !direction) return false;
    let slot = null;
    for (let i = 0; i < projectilePool.length; i += 1) {
      if (!projectilePool[i].active) {
        slot = projectilePool[i];
        break;
      }
    }
    if (!slot) {
      // Recycle oldest active projectile slot cleanly without allocating
      slot = projectilePool[0];
      for (let i = 1; i < projectilePool.length; i += 1) {
        if (projectilePool[i].age > slot.age) {
          slot = projectilePool[i];
        }
      }
    }
    projDirScratch
      .set(direction.x || 0, direction.y || 0, direction.z || -1)
      .normalize();
    const launchSpeed =
      Number.isFinite(speed) && speed > 0 ? speed : FLARE_PROJECTILE_SPEED;

    slot.active = true;
    slot.impacted = false;
    slot.age = 0;
    slot.linger = 0;
    slot.distance = 0;
    slot.pos.set(origin.x, origin.y, origin.z);
    slot.vel.copy(projDirScratch).multiplyScalar(launchSpeed);
    slot.group.position.copy(slot.pos);
    slot.group.scale.setScalar(1);
    slot.group.visible = true;
    return true;
  };

  const stepFlareProjectiles = (dt, impactCallback = onFlareImpact) => {
    const allowDynamicLight = (activeConfig?.environment?.maxDynamicLights || 0) > 0;
    let newestSlot = null;
    let newestAge = Infinity;
    const activeEnemies = parts.enemyManager?.getEnemies?.() || null;

    for (let i = 0; i < projectilePool.length; i += 1) {
      const slot = projectilePool[i];
      if (!slot.active) continue;

      slot.age += dt;
      if (slot.impacted) {
        slot.linger += dt;
        if (slot.linger >= FLARE_IMPACT_LINGER_SEC) {
          slot.active = false;
          slot.group.visible = false;
          continue;
        }
        const fadeScale = Math.max(0.15, 1 - slot.linger / FLARE_IMPACT_LINGER_SEC);
        slot.group.scale.setScalar(fadeScale);
      } else {
        if (
          slot.age >= FLARE_PROJECTILE_MAX_LIFETIME_SEC ||
          slot.distance >= FLARE_PROJECTILE_MAX_DISTANCE
        ) {
          slot.active = false;
          slot.group.visible = false;
          continue;
        }

        if (dt > 0) {
          slot.vel.y -= FLARE_PROJECTILE_GRAVITY * dt;
          const stepDx = slot.vel.x * dt;
          const stepDy = slot.vel.y * dt;
          const stepDz = slot.vel.z * dt;
          const stepLen = Math.hypot(stepDx, stepDy, stepDz);

          if (stepLen > 1e-6) {
            projNextPosScratch.set(
              slot.pos.x + stepDx,
              slot.pos.y + stepDy,
              slot.pos.z + stepDz
            );
            const swept = resolveSweptFlareStep(
              slot.pos,
              projNextPosScratch,
              activeMaze,
              propCollisionIndex,
              activeEnemies,
              { radius: FLARE_PROJECTILE_RADIUS }
            );
            if (swept?.hit) {
              const hitPt = swept.point || projNextPosScratch;
              slot.distance += Math.hypot(
                hitPt.x - slot.pos.x,
                hitPt.y - slot.pos.y,
                hitPt.z - slot.pos.z
              );
              slot.pos.set(hitPt.x, hitPt.y, hitPt.z);
              slot.impacted = true;
              slot.linger = 0;
              if (typeof impactCallback === 'function') {
                impactCallback(swept, slot);
              }
            } else {
              slot.pos.copy(projNextPosScratch);
              slot.distance += stepLen;
            }
          }
          slot.group.position.copy(slot.pos);
        }
      }

      if (slot.active && slot.age < newestAge) {
        newestAge = slot.age;
        newestSlot = slot;
      }
    }

    if (allowDynamicLight && newestSlot) {
      flarePointLight.position.copy(newestSlot.pos);
      flarePointLight.intensity = newestSlot.impacted
        ? Math.max(0, 3.2 * (1 - newestSlot.linger / FLARE_IMPACT_LINGER_SEC))
        : 3.2;
      if (!flarePointLight.visible) {
        flarePointLight.visible = true;
      }
    } else {
      flarePointLight.intensity = 0;
      flarePointLight.visible = allowDynamicLight;
    }
  };

  scene.add(root);

  const syncAllSubsystemsToConfig = (nextConfig, activeRenderer = null) => {
    activeConfig = resolveRenderConfig(nextConfig || {});
    const nextPreset = activeConfig.presetId || DEFAULT_RENDER_QUALITY_PRESET;
    const presetChanged = nextPreset !== activeQualityPreset;

    if (playerAnimator && !playerAnimator.isDisposed) {
      playerAnimator.setReducedMotion(activeConfig.reducedMotion);
    }

    if (parts.environmentGroup) {
      applyEnvironmentConfig(parts.environmentGroup, scene, activeConfig);
    }

    if (parts.ceilingLightsGroup) {
      syncCeilingLightsQuality(parts.ceilingLightsGroup, nextPreset, {
        reducedMotion: activeConfig.reducedMotion,
      });
      // Anchor pooled corridor PointLights near the player's current position so
      // the character and surrounding corridor share the exact scene lighting.
      stepCeilingLights(parts.ceilingLightsGroup, 0, {
        focusWorldPos: syncLightingFocus(),
        reducedMotion: activeConfig.reducedMotion,
        highContrast: activeConfig.highContrast,
        qualityPreset: nextPreset,
        paused: false,
      });
    }

    if (presetChanged) {
      activeQualityPreset = nextPreset;
      if (parts.mazeGroup) {
        syncMazeGroupSurfaceTextures(parts.mazeGroup, nextPreset);
      }
      if (parts.ceilingVentsGroup) {
        syncCeilingVentsQuality(parts.ceilingVentsGroup, nextPreset);
      }
      if (parts.ceilingElectricalGroup) {
        syncCeilingElectricalQuality(parts.ceilingElectricalGroup, nextPreset);
      } else if (
        nextPreset !== 'performance' &&
        activeMaze &&
        isEnvEnabled(activeMaze, ENVIRONMENTAL_OBJECT_TYPES.CEILING_ELECTRICAL)
      ) {
        parts.ceilingElectricalGroup = buildCeilingElectrical(activeMaze, {
          qualityPreset: nextPreset,
          ceilingGroup: parts.mazeGroup?.userData?.ceilingGroup || null,
          ceilingVentsGroup: parts.ceilingVentsGroup,
          ceilingLightsGroup: parts.ceilingLightsGroup,
          hazardDecoysGroup: parts.hazardDecoysGroup,
          ventMetadata:
            parts.ceilingVentsGroup?.userData?.ventMetadata ||
            parts.ceilingVentsGroup?.userData?.vents ||
            [],
          ductTrunks: parts.ceilingVentsGroup?.userData?.ductTrunks || [],
          lightFixtures: parts.ceilingLightsGroup?.userData?.fixtures || [],
          excludedCutouts: shaftCutouts,
          overheadDecoys: activeMaze.hazardDecoys || null,
        });
        if (parts.ceilingElectricalGroup) {
          root.add(parts.ceilingElectricalGroup);
        }
      }
      if (parts.structuralDeteriorationGroup) {
        syncStructuralDeteriorationQuality(parts.structuralDeteriorationGroup, nextPreset);
      }
      if (parts.elevatorSceneryGroup) {
        syncElevatorSceneryQuality(parts.elevatorSceneryGroup, nextPreset);
      }
      if (parts.elevatorShaftsGroup) {
        syncElevatorShaftsQuality(parts.elevatorShaftsGroup, nextPreset);
      }
      if (parts.environmentalPropsGroup) {
        syncEnvironmentalPropsQuality(parts.environmentalPropsGroup, nextPreset);
      }
      if (parts.hazardDecoysGroup) {
        syncHazardDecoysQuality(parts.hazardDecoysGroup, nextPreset);
      }
      if (parts.hazardManager && !parts.hazardManager.isDisposed) {
        parts.hazardManager.qualityPreset = nextPreset;
      }
      if (parts.playerGroup) {
        syncPlayerQuality(parts.playerGroup, nextPreset);
      }
      if (fpWeaponRig && !fpWeaponRig.isDisposed) {
        fpWeaponRig.syncQualityPreset(nextPreset);
      }
      if (parts.collectibleManager && !parts.collectibleManager.isDisposed) {
        parts.collectibleManager.setQualityPreset(nextPreset);
      }
      if (parts.hidingSpotManager && !parts.hidingSpotManager.isDisposed) {
        parts.hidingSpotManager.syncQuality(nextPreset);
      }
      if (parts.enemyManager && !parts.enemyManager.isDisposed) {
        parts.enemyManager.setQualityPreset(nextPreset);
      }
      // Bounded LRU pool retention: keep up to MAX_CACHED_QUALITY_PRESETS
      // (default 2) so toggling between two presets avoids full texture
      // regeneration while keeping GPU/JS memory strictly capped.
      const pruneOptions = { maxPresets: MAX_CACHED_QUALITY_PRESETS };
      pruneUnusedMazeSurfacePools(nextPreset, pruneOptions);
      pruneUnusedCeilingVentPools(nextPreset, pruneOptions);
      pruneUnusedElevatorSceneryPools(nextPreset, pruneOptions);
      pruneUnusedElevatorShaftPools(nextPreset, pruneOptions);
      pruneUnusedEnvironmentalPropPools(nextPreset, pruneOptions);
      pruneUnusedHidingSpotPools(nextPreset, pruneOptions);
      pruneUnusedHazardDecoyPools(nextPreset, pruneOptions);
      pruneUnusedHazardPools(nextPreset, pruneOptions);
      pruneUnusedStructuralDeteriorationPools(nextPreset, pruneOptions);
      pruneUnusedPlayerTexturePools(nextPreset, pruneOptions);
    }

    if (parts.hazardsGroup) {
      syncHazardsQuality(parts.hazardsGroup, nextPreset, {
        particlesEnabled: activeConfig?.environment?.particlesEnabled !== false,
        reducedMotion: Boolean(activeConfig?.reducedMotion),
      });
    }

    if (parts.hazardDecoysGroup && activeConfig?.reducedMotion) {
      stepHazardDecoys(parts.hazardDecoysGroup, 0, {
        reducedMotion: true,
        paused: false,
      });
    }

    if (environmentalFurnitureController && !environmentalFurnitureController.isDisposed) {
      environmentalFurnitureController.setConfig({
        reducedMotion: Boolean(activeConfig?.reducedMotion),
        particlesEnabled: activeConfig?.environment?.particlesEnabled !== false,
        qualityPreset: nextPreset,
      });
    }

    const allowFlareDynamicLight = (activeConfig?.environment?.maxDynamicLights || 0) > 0;
    flarePointLight.visible = allowFlareDynamicLight;
    if (!allowFlareDynamicLight) {
      flarePointLight.intensity = 0;
    }

    if (parts.elevatorSceneryGroup) {
      syncElevatorLandingDustConfig(parts.elevatorSceneryGroup, {
        qualityPreset: nextPreset,
        particlesEnabled: activeConfig?.environment?.particlesEnabled !== false,
        reducedMotion: Boolean(activeConfig?.reducedMotion),
      });
      setElevatorExitLockedState(parts.elevatorSceneryGroup, currentExitLocked, {
        highContrast: activeConfig.highContrast,
      });
    }
    if (parts.elevatorShaftsGroup) {
      syncExtractionShaftState(parts.elevatorShaftsGroup, {
        isExitLocked: currentExitLocked,
        stage: currentExtractionStage,
        highContrast: activeConfig.highContrast,
        reducedMotion: Boolean(activeConfig?.reducedMotion),
      });
      syncElevatorShaftsLighting(parts.elevatorShaftsGroup, 0, {
        reducedMotion: Boolean(activeConfig?.reducedMotion),
        highContrast: activeConfig.highContrast,
        paused: false,
      });
    }

    if (parts.enemyManager && !parts.enemyManager.isDisposed) {
      parts.enemyManager.setMaxEnemyLights(activeConfig?.environment?.maxDynamicLights ?? 1);
      parts.enemyManager.setParticlesEnabled(activeConfig?.environment?.particlesEnabled !== false);
      parts.enemyManager.setReducedMotion(Boolean(activeConfig?.reducedMotion));
      parts.enemyManager.setHighContrast(Boolean(activeConfig?.highContrast));
    }

    applyHighContrastToScene({
      maze: activeMaze,
      mazeGroup: parts.mazeGroup,
      elevatorSceneryGroup: parts.elevatorSceneryGroup,
      collectibleManager: parts.collectibleManager,
      hazardManager: parts.hazardManager,
      hidingSpotManager: parts.hidingSpotManager,
      enemyManager: parts.enemyManager,
      isExitLocked: currentExitLocked,
      enabled: activeConfig.highContrast,
    });

    if (activeRenderer) {
      syncMazeSurfaceTextureAnisotropy(activeRenderer);
    }
  };

  syncAllSubsystemsToConfig(activeConfig, renderer);

  // Controller-owned per-frame options scratch objects (zero allocations in update())
  const collectibleStepOptions = { evaluatePickups: false };
  const ceilingLightsStepOptions = {
    focusWorldPos: null,
    reducedMotion: false,
    highContrast: false,
    qualityPreset: activeQualityPreset,
    paused: false,
    suppressOutages: false,
    lightScale: 1,
  };
  const envAtmosphereStepOptions = {
    reducedMotion: false,
    paused: false,
    qualityPreset: activeQualityPreset,
  };
  const spiritLanternStepOptions = {
    active: false,
    playerPosition: null,
    dt: 0,
    reducedMotion: false,
    lightScale: 1,
    lightsUnderHorror: false,
  };

  const furnitureStepOptions = {
    playerPosition: null,
    cameraPosition: null,
    reducedMotion: false,
    paused: false,
  };
  const hazardDecoysStepOptions = {
    reducedMotion: false,
    paused: false,
    qualityPreset: activeQualityPreset,
  };
  const elevatorShaftLightingStepOptions = {
    reducedMotion: false,
    highContrast: false,
    paused: false,
    lightScale: 1,
  };
  const elevatorShaftExtractionStepOptions = {
    isExitLocked: currentExitLocked,
    stage: currentExtractionStage,
    highContrast: false,
    reducedMotion: false,
    elapsedSec: 0,
  };
  const hidingSpotStepOptions = {
    playerPosition: null,
    flashlightActive: false,
    reducedMotion: false,
  };

  return {
    root,
    mazeGroup: parts.mazeGroup,
    environmentGroup: parts.environmentGroup,
    elevatorSceneryGroup: parts.elevatorSceneryGroup,
    elevatorShaftsGroup: parts.elevatorShaftsGroup,
    environmentalPropsGroup: parts.environmentalPropsGroup,
    hazardsGroup: parts.hazardsGroup,
    hazardManager: parts.hazardManager,
    hazardDecoysGroup: parts.hazardDecoysGroup,
    environmentalFurnitureController,
    propColliders: propCollisionIndex,
    elevatorColliders,
    getElevatorFloorHeightAtWorld(x, z) {
      return getElevatorFloorHeightAtWorld(x, z, parts.elevatorSceneryGroup);
    },
    ceilingVentsGroup: parts.ceilingVentsGroup,
    ceilingLightsGroup: parts.ceilingLightsGroup,
    ceilingElectricalGroup: parts.ceilingElectricalGroup,
    structuralDeteriorationGroup: parts.structuralDeteriorationGroup,
    collectibleManager: parts.collectibleManager,
    hidingSpotManager: parts.hidingSpotManager,
    enemyManager: parts.enemyManager,
    playerGroup: parts.playerGroup,
    flashlightRig,
    spotlight,
    spotlightTarget,
    fpWeaponRig,
    spawnFlareProjectile,
    getActiveProjectileCount() {
      let count = 0;
      for (let i = 0; i < projectilePool.length; i += 1) {
        if (projectilePool[i].active) count += 1;
      }
      return count;
    },
    clearProjectiles() {
      for (let i = 0; i < projectilePool.length; i += 1) {
        projectilePool[i].active = false;
        projectilePool[i].group.visible = false;
      }
      flarePointLight.intensity = 0;
      flarePointLight.visible = (activeConfig?.environment?.maxDynamicLights || 0) > 0;
    },
    syncCollectibleState(state = {}) {
      if (disposed) return;
      const targetMaze = state.maze || activeMaze;
      if (parts.collectibleManager && targetMaze) {
        parts.collectibleManager.syncState({
          maze: targetMaze,
          items: state.items !== undefined ? state.items : undefined,
          keycards: state.keycards !== undefined ? state.keycards : undefined,
          echoPath: state.echoPath !== undefined ? state.echoPath : [],
          spawnBursts: state.spawnBursts !== false,
          isReset: Boolean(state.isReset),
        });
      }
      if (typeof state.isExitLocked === 'boolean') {
        currentExitLocked = resolveEffectiveExitLocked(
          targetMaze,
          state.isExitLocked
        );
        if (parts.elevatorSceneryGroup) {
          setElevatorExitLockedState(
            parts.elevatorSceneryGroup,
            currentExitLocked,
            { highContrast: activeConfig.highContrast }
          );
        }
        if (parts.elevatorShaftsGroup) {
          syncExtractionShaftState(parts.elevatorShaftsGroup, {
            isExitLocked: currentExitLocked,
            stage: currentExtractionStage,
            highContrast: activeConfig.highContrast,
            reducedMotion: Boolean(activeConfig?.reducedMotion),
          });
        }
      }
    },
    setExitLockedState(locked) {
      if (disposed) return;
      currentExitLocked = resolveEffectiveExitLocked(activeMaze, locked);
      if (parts.elevatorSceneryGroup) {
        setElevatorExitLockedState(
          parts.elevatorSceneryGroup,
          currentExitLocked,
          { highContrast: activeConfig.highContrast }
        );
      }
      if (parts.elevatorShaftsGroup) {
        syncExtractionShaftState(parts.elevatorShaftsGroup, {
          isExitLocked: currentExitLocked,
          stage: currentExtractionStage,
          highContrast: activeConfig.highContrast,
          reducedMotion: Boolean(activeConfig?.reducedMotion),
        });
      }
    },
    setStartElevatorSequenceState(seqState) {
      if (disposed || !parts.elevatorSceneryGroup) return false;
      return setStartElevatorSequenceState(parts.elevatorSceneryGroup, {
        ...(seqState || {}),
        reducedMotion: Boolean(activeConfig?.reducedMotion),
      });
    },
    getStartElevatorOffsetY() {
      if (disposed || !parts.elevatorSceneryGroup) return 0;
      return getStartElevatorOffsetY(parts.elevatorSceneryGroup);
    },
    triggerLandingDust(worldX, worldY, worldZ) {
      if (disposed || !parts.elevatorSceneryGroup) return 0;
      return triggerElevatorLandingDust(
        parts.elevatorSceneryGroup,
        worldX,
        worldY,
        worldZ
      );
    },
    setExtractionElevatorSequenceState(seqState) {
      if (disposed || !parts.elevatorSceneryGroup) return false;
      if (typeof seqState?.stage === 'string') {
        currentExtractionStage = seqState.stage;
      }
      if (parts.elevatorShaftsGroup) {
        syncExtractionShaftState(parts.elevatorShaftsGroup, {
          isExitLocked: currentExitLocked,
          stage: currentExtractionStage,
          highContrast: activeConfig.highContrast,
          reducedMotion: Boolean(activeConfig?.reducedMotion),
          elapsedSec: seqState?.elapsedSec,
        });
      }
      return setExtractionElevatorSequenceState(parts.elevatorSceneryGroup, {
        ...(seqState || {}),
        reducedMotion: Boolean(activeConfig?.reducedMotion),
      });
    },
    getExtractionDeckOffsetY() {
      if (disposed || !parts.elevatorSceneryGroup) return 0;
      return getExtractionDeckOffsetY(parts.elevatorSceneryGroup);
    },
    getExtractionDoorOpenProgress() {
      if (disposed || !parts.elevatorSceneryGroup?.userData) return 0;
      return parts.elevatorSceneryGroup.userData.extractionDoorProgress ?? 0;
    },
    spawnEchoPulse(worldPos, pulseOptions = {}) {
      if (disposed || !parts.collectibleManager) return null;
      return parts.collectibleManager.spawnEchoPulse(worldPos, pulseOptions);
    },
    playerAnimator,
    mazeSceneData,
    shaftCutouts,
    playerOrientation,
    cameraPose: {
      position: cameraPose.position,
      lookAt: cameraPose.lookAt,
      playerAnchor: cameraPose.playerAnchor,
      followDistance: cameraPose.followDistance,
    },
    isPresetResourcesCached(targetPreset) {
      if (disposed) return false;
      return areMazeScenePresetTexturesCached(
        targetPreset || activeQualityPreset
      );
    },
    collectPresetTextures(targetPreset) {
      if (disposed) return [];
      const resolvedPreset = normalizeQualityPreset(
        targetPreset || activeQualityPreset
      );
      const unique = new Set();
      const addTex = (tex) => {
        if (tex && tex.isTexture && !tex.userData?.isDisposed) {
          unique.add(tex);
        }
      };
      const addBundle = (bundle) => {
        if (!bundle || bundle.disposed) return;
        addTex(bundle.map);
        addTex(bundle.roughnessMap);
        addTex(bundle.bumpMap);
        addTex(bundle.panelMap);
        addTex(bundle.panelBump);
        addTex(bundle.hazardMap);
      };
      if (isMazeSurfacePresetCached(resolvedPreset)) {
        const surf = getMazeSurfaceTextureSet({ qualityPreset: resolvedPreset });
        addBundle(surf?.floor);
        addBundle(surf?.wall);
        addBundle(surf?.cap);
        addBundle(surf?.ceiling);
        addTex(surf?.graffitiAtlas);
        addTex(surf?.wallDetailAtlas);
        addTex(surf?.wallDetailBumpAtlas);
        addTex(surf?.wallDetailRoughnessAtlas);
        addTex(surf?.floorDetailAtlas);
        addTex(surf?.floorDetailBumpAtlas);
        addTex(surf?.floorDetailRoughnessAtlas);
      }
      if (
        isElevatorSceneryPresetCached(resolvedPreset) &&
        typeof getElevatorTextureSet === 'function'
      ) {
        addBundle(getElevatorTextureSet(resolvedPreset));
      }
      if (isElevatorShaftPresetCached(resolvedPreset)) {
        addBundle(getWireRopeTextureSet(resolvedPreset));
        addTex(getShaftPlaqueAtlasTexture('start', resolvedPreset));
        addTex(getShaftPlaqueAtlasTexture('exit', resolvedPreset));
      }
      if (isCeilingVentPresetCached(resolvedPreset)) {
        addBundle(getGalvanizedMetalTextureSet(resolvedPreset));
      }
      if (isEnvironmentalPropPresetCached(resolvedPreset)) {
        const propTextures = collectEnvironmentalPropPresetTextures(resolvedPreset);
        for (let i = 0; i < propTextures.length; i += 1) {
          addTex(propTextures[i]);
        }
      }
      if (isHidingSpotPresetCached(resolvedPreset)) {
        const hidingTextures = collectHidingSpotPresetTextures(resolvedPreset);
        for (let i = 0; i < hidingTextures.length; i += 1) {
          addTex(hidingTextures[i]);
        }
      }
      if (isPlayerTexturePresetCached(resolvedPreset)) {
        const playerSet = getPlayerTextureSet({ qualityPreset: resolvedPreset });
        for (let i = 0; i < PLAYER_TEXTURE_KEYS.length; i += 1) {
          addBundle(playerSet?.[PLAYER_TEXTURE_KEYS[i]]);
        }
      }
      if (resolvedPreset === 'high' && parts.environmentGroup) {
        const backdropTextures = collectEnvironmentBackdropTextures(
          parts.environmentGroup
        );
        for (let i = 0; i < backdropTextures.length; i += 1) {
          addTex(backdropTextures[i]);
        }
      }
      if (resolvedPreset === activeQualityPreset && root) {
        root.traverse((node) => {
          const mat = node?.material;
          if (!mat) return;
          const mats = Array.isArray(mat) ? mat : [mat];
          for (let i = 0; i < mats.length; i += 1) {
            const m = mats[i];
            if (!m) continue;
            if (m.map && !m.map.isRenderTargetTexture) addTex(m.map);
            if (m.roughnessMap && !m.roughnessMap.isRenderTargetTexture) {
              addTex(m.roughnessMap);
            }
            if (m.bumpMap && !m.bumpMap.isRenderTargetTexture) addTex(m.bumpMap);
            if (m.emissiveMap && !m.emissiveMap.isRenderTargetTexture) {
              addTex(m.emissiveMap);
            }
            if (m.alphaMap && !m.alphaMap.isRenderTargetTexture) {
              addTex(m.alphaMap);
            }
          }
        });
      }
      return Array.from(unique);
    },
    async preparePresetResourcesAsync(targetPreset, prepOptions = {}) {
      if (disposed) return false;
      const shouldCancel = () =>
        disposed ||
        (typeof prepOptions?.shouldCancel === 'function' &&
          Boolean(prepOptions.shouldCancel()));
      return prepareMazeScenePresetResourcesAsync(
        targetPreset || activeQualityPreset,
        {
          shouldCancel,
          budgetMs: prepOptions?.budgetMs ?? 8,
        }
      );
    },
    async prepareBackdropAsync(nextConfig, prepOptions = {}) {
      if (disposed || !parts.environmentGroup) return true;
      const shouldCancel = () =>
        disposed ||
        (typeof prepOptions?.shouldCancel === 'function' &&
          Boolean(prepOptions.shouldCancel()));
      return prepareEnvironmentBackdropAsync(
        parts.environmentGroup,
        nextConfig || activeConfig,
        {
          shouldCancel,
          budgetMs: prepOptions?.budgetMs ?? 6,
        }
      );
    },
    applyConfig(nextConfig, applyOptions = {}) {
      if (disposed || !nextConfig) return;
      syncAllSubsystemsToConfig(nextConfig, applyOptions?.renderer || null);
    },
    updatePlayerAnimation(deltaSec, playerState = null) {
      if (disposed || !playerAnimator || playerAnimator.isDisposed) return;
      playerAnimator.update(deltaSec, playerState);
    },
    resetPlayerAnimation() {
      if (disposed || !playerAnimator || playerAnimator.isDisposed) return;
      playerAnimator.reset();
    },
    resetEnvironmentalFurniture() {
      if (
        disposed ||
        !environmentalFurnitureController ||
        environmentalFurnitureController.isDisposed
      ) {
        return;
      }
      environmentalFurnitureController.reset();
    },
    resetHidingSpots() {
      if (
        disposed ||
        !parts.hidingSpotManager ||
        parts.hidingSpotManager.isDisposed
      ) {
        return;
      }
      parts.hidingSpotManager.resetStates();
    },
    resetHazards() {
      if (
        disposed ||
        !parts.hazardManager ||
        parts.hazardManager.isDisposed
      ) {
        return false;
      }
      parts.hazardManager.resetHazardStates(propCollisionIndex);
      return true;
    },
    syncHazardColliders() {
      if (
        disposed ||
        !parts.hazardManager ||
        parts.hazardManager.isDisposed ||
        !propCollisionIndex
      ) {
        return { changed: false, anyNewlyEnabled: false, rejectedIds: null };
      }
      return parts.hazardManager.syncCollidersToIndex(
        propCollisionIndex,
        activeMaze
      );
    },
    syncHidingSpotColliders() {
      if (
        disposed ||
        !parts.hidingSpotManager ||
        parts.hidingSpotManager.isDisposed ||
        !propCollisionIndex
      ) {
        return false;
      }
      const res = parts.hidingSpotManager.syncCollidersToIndex(propCollisionIndex);
      if (res?.changed && activeMaze && parts.enemyManager && !parts.enemyManager.isDisposed) {
        const enemies = parts.enemyManager.getEnemies();
        for (let i = 0; i < enemies.length; i += 1) {
          const enemy = enemies[i];
          if (!enemy || enemy.isDisposed || enemy.isIncapacitated()) continue;
          const pushed = resolveGridCollision(
            enemy.worldPos.x,
            enemy.worldPos.z,
            activeMaze,
            {
              radius: enemy.config?.radius || 0.5,
              propColliders: propCollisionIndex,
              passes: 3,
              includeEnemyOnly: true,
            }
          );
          if (
            Math.abs(pushed.x - enemy.worldPos.x) > 1e-4 ||
            Math.abs(pushed.z - enemy.worldPos.z) > 1e-4
          ) {
            enemy.setPosition(pushed.x, enemy.worldPos.y, pushed.z);
          }
        }
      }
      return Boolean(res?.changed);
    },
    syncHorrorLightScale(lightScale = 1, elapsedSec = 0, syncOptions = {}) {
      if (disposed) return false;
      const scale = Number.isFinite(lightScale) ? lightScale : 1;
      const reducedMotion = Boolean(
        syncOptions.reducedMotion ?? activeConfig.reducedMotion
      );
      const highContrast = Boolean(
        syncOptions.highContrast ?? activeConfig.highContrast
      );
      const qualityPreset = syncOptions.qualityPreset || activeQualityPreset;
      const underHorror = Boolean(
        syncOptions.lightsUnderHorror ?? Math.abs(scale - 1) > 1e-4
      );
      if (parts.ceilingLightsGroup) {
        ceilingLightsStepOptions.focusWorldPos = syncLightingFocus(
          syncOptions.playerPosition,
          syncOptions.cameraPosition
        );
        ceilingLightsStepOptions.reducedMotion = reducedMotion;
        ceilingLightsStepOptions.highContrast = highContrast;
        ceilingLightsStepOptions.qualityPreset = qualityPreset;
        ceilingLightsStepOptions.paused = false;
        ceilingLightsStepOptions.suppressOutages = true;
        ceilingLightsStepOptions.lightScale = scale;
        stepCeilingLights(
          parts.ceilingLightsGroup,
          elapsedSec,
          ceilingLightsStepOptions
        );
      }
      if (parts.elevatorShaftsGroup) {
        elevatorShaftLightingStepOptions.reducedMotion = reducedMotion;
        elevatorShaftLightingStepOptions.highContrast = highContrast;
        elevatorShaftLightingStepOptions.paused = false;
        elevatorShaftLightingStepOptions.lightScale = scale;
        syncElevatorShaftsLighting(
          parts.elevatorShaftsGroup,
          elapsedSec,
          elevatorShaftLightingStepOptions
        );
      }
      if (parts.environmentGroup) {
        spiritLanternStepOptions.active = Boolean(syncOptions.spiritLanternActive);
        spiritLanternStepOptions.playerPosition = syncOptions.playerPosition || null;
        spiritLanternStepOptions.dt = 0;
        spiritLanternStepOptions.reducedMotion = reducedMotion;
        spiritLanternStepOptions.lightScale = scale;
        spiritLanternStepOptions.lightsUnderHorror = underHorror;
        stepSpiritLanternLighting(
          parts.environmentGroup,
          scene,
          spiritLanternStepOptions
        );
      }
      return true;
    },
    update(deltaSec, elapsedSec, frameOptions = {}) {
      if (disposed || frameOptions.paused) return;

      const dt = Number.isFinite(deltaSec) && deltaSec > 0 ? Math.min(deltaSec, 0.1) : 0;
      const reducedMotion = Boolean(
        frameOptions.reducedMotion ?? activeConfig.reducedMotion
      );
      const highContrast = Boolean(
        frameOptions.highContrast ?? activeConfig.highContrast
      );
      const qualityPreset = frameOptions.qualityPreset || activeQualityPreset;
      const focusWorldPos = syncLightingFocus(
        frameOptions.playerPosition,
        frameOptions.cameraPosition
      );

      stepFlareProjectiles(dt, frameOptions.onFlareImpact || onFlareImpact);

      if (parts.collectibleManager && !frameOptions.collectiblesSteppedExternally) {
        parts.collectibleManager.update(
          dt,
          frameOptions.playerPosition || null,
          frameOptions.activeEffects || null,
          null,
          collectibleStepOptions
        );
      }

      const horrorLightScale = Number.isFinite(frameOptions.lightScale)
        ? frameOptions.lightScale
        : 1;
      const lightsUnderHorror = Boolean(frameOptions.lightsUnderHorror);

      if (parts.ceilingLightsGroup) {
        ceilingLightsStepOptions.focusWorldPos = focusWorldPos;
        ceilingLightsStepOptions.reducedMotion = reducedMotion;
        ceilingLightsStepOptions.highContrast = highContrast;
        ceilingLightsStepOptions.qualityPreset = qualityPreset;
        ceilingLightsStepOptions.paused = false;
        ceilingLightsStepOptions.suppressOutages = Boolean(
          frameOptions.suppressOutages
        );
        ceilingLightsStepOptions.lightScale = horrorLightScale;
        stepCeilingLights(
          parts.ceilingLightsGroup,
          elapsedSec,
          ceilingLightsStepOptions
        );
      }

      if (parts.elevatorSceneryGroup) {
        stepElevatorLandingDustPool(parts.elevatorSceneryGroup, dt);
        updateStartElevatorScenery(parts.elevatorSceneryGroup, dt, elapsedSec);
        updateExtractionElevatorScenery(parts.elevatorSceneryGroup, dt, elapsedSec);
      }

      if (parts.elevatorShaftsGroup) {
        elevatorShaftLightingStepOptions.reducedMotion = reducedMotion;
        elevatorShaftLightingStepOptions.highContrast = highContrast;
        elevatorShaftLightingStepOptions.paused = false;
        elevatorShaftLightingStepOptions.lightScale = horrorLightScale;
        syncElevatorShaftsLighting(
          parts.elevatorShaftsGroup,
          elapsedSec,
          elevatorShaftLightingStepOptions
        );

        elevatorShaftExtractionStepOptions.isExitLocked = currentExitLocked;
        elevatorShaftExtractionStepOptions.stage = currentExtractionStage;
        elevatorShaftExtractionStepOptions.highContrast = highContrast;
        elevatorShaftExtractionStepOptions.reducedMotion = reducedMotion;
        elevatorShaftExtractionStepOptions.elapsedSec = elapsedSec;
        syncExtractionShaftState(
          parts.elevatorShaftsGroup,
          elevatorShaftExtractionStepOptions
        );
      }

      if (
        environmentalFurnitureController &&
        !environmentalFurnitureController.isDisposed
      ) {
        furnitureStepOptions.playerPosition = frameOptions.playerPosition || null;
        furnitureStepOptions.cameraPosition = frameOptions.cameraPosition || null;
        furnitureStepOptions.reducedMotion = reducedMotion;
        furnitureStepOptions.paused = false;
        environmentalFurnitureController.update(dt, furnitureStepOptions);
      }

      if (
        parts.hidingSpotManager &&
        !parts.hidingSpotManager.isDisposed &&
        !frameOptions.hidingSpotsSteppedExternally
      ) {
        hidingSpotStepOptions.playerPosition = frameOptions.playerPosition || null;
        hidingSpotStepOptions.flashlightActive = Boolean(frameOptions.flashlightActive);
        hidingSpotStepOptions.reducedMotion = reducedMotion;
        const hidingRes = parts.hidingSpotManager.update(dt, hidingSpotStepOptions);
        if (hidingRes?.collidersDirty && propCollisionIndex) {
          parts.hidingSpotManager.syncCollidersToIndex(propCollisionIndex);
        }
      }

      if (parts.hazardDecoysGroup) {
        hazardDecoysStepOptions.reducedMotion = reducedMotion;
        hazardDecoysStepOptions.paused = false;
        hazardDecoysStepOptions.qualityPreset = qualityPreset;
        stepHazardDecoys(
          parts.hazardDecoysGroup,
          elapsedSec,
          hazardDecoysStepOptions
        );
      }

      if (parts.environmentGroup) {
        envAtmosphereStepOptions.reducedMotion = reducedMotion;
        envAtmosphereStepOptions.paused = false;
        envAtmosphereStepOptions.qualityPreset = qualityPreset;
        stepEnvironmentAtmosphere(
          parts.environmentGroup,
          elapsedSec,
          envAtmosphereStepOptions
        );
        spiritLanternStepOptions.active = Boolean(frameOptions.spiritLanternActive);
        spiritLanternStepOptions.playerPosition = frameOptions.playerPosition || null;
        spiritLanternStepOptions.dt = dt;
        spiritLanternStepOptions.reducedMotion = reducedMotion;
        spiritLanternStepOptions.lightScale = horrorLightScale;
        spiritLanternStepOptions.lightsUnderHorror = lightsUnderHorror;
        stepSpiritLanternLighting(
          parts.environmentGroup,
          scene,
          spiritLanternStepOptions
        );
      }
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      if (
        environmentalFurnitureController &&
        !environmentalFurnitureController.isDisposed
      ) {
        try {
          environmentalFurnitureController.dispose();
        } catch {
          // Ignore furniture controller teardown errors.
        }
      }
      elevatorColliders.length = 0;
      propCollisionIndex = null;
      ceilingLightsStepOptions.focusWorldPos = null;
      spiritLanternStepOptions.playerPosition = null;
      furnitureStepOptions.playerPosition = null;
      furnitureStepOptions.cameraPosition = null;
      hidingSpotStepOptions.playerPosition = null;

      if (spotlight) {
        spotlight.intensity = 0;
        if (spotlight.shadow?.map) {
          try {
            spotlight.shadow.map.dispose?.();
          } catch {
            // Ignore shadow map teardown errors.
          }
          spotlight.shadow.map = null;
        }
        if (spotlight.parent && typeof spotlight.parent.remove === 'function') {
          spotlight.parent.remove(spotlight);
        }
        try {
          spotlight.dispose?.();
        } catch {
          // Ignore spotlight teardown errors.
        }
        spotlight.target = null;
      }
      if (
        spotlightTarget &&
        spotlightTarget.parent &&
        typeof spotlightTarget.parent.remove === 'function'
      ) {
        spotlightTarget.parent.remove(spotlightTarget);
      }
      if (flashlightRig) {
        if (
          flashlightRig.parent &&
          typeof flashlightRig.parent.remove === 'function'
        ) {
          flashlightRig.parent.remove(flashlightRig);
        }
        flashlightRig.clear?.();
      }

      if (fpWeaponRig && !fpWeaponRig.isDisposed) {
        try {
          fpWeaponRig.dispose();
        } catch {
          // Ignore FP weapon rig teardown errors.
        }
      }

      for (let i = 0; i < projectilePool.length; i += 1) {
        projectilePool[i].active = false;
        projectilePool[i].group?.clear?.();
      }
      projectilePool.length = 0;
      try {
        flarePointLight?.dispose?.();
      } catch {
        // Ignore flare point light teardown errors.
      }
      flareCoreGeo?.dispose?.();
      flareHaloGeo?.dispose?.();
      flareCoreMat?.dispose?.();
      flareHaloMat?.dispose?.();
      if (projectileRoot?.parent) {
        projectileRoot.parent.remove(projectileRoot);
      }
      projectileRoot?.clear?.();

      if (playerAnimator && !playerAnimator.isDisposed) {
        try {
          playerAnimator.dispose();
        } catch {
          // Ignore animator teardown errors.
        }
      }

      disposePartialSceneSubsystems(parts, scene);

      if (scene) {
        scene.fog = null;
      }
    },
  };
}

export function buildMazeScene(
  scene,
  renderConfig,
  mazeSceneData = null,
  options = {}
) {
  const onStageTiming =
    typeof options?.onInitStageTiming === 'function'
      ? options.onInitStageTiming
      : null;
  const activeConfig = resolveRenderConfig(renderConfig || {});
  const maze = mazeSceneData?.maze ?? null;
  const activeQualityPreset =
    activeConfig.presetId || DEFAULT_RENDER_QUALITY_PRESET;

  const root = new THREE.Group();
  root.name = 'native-maze-scene-root';

  const startCell = findInitialWalkableCell(maze);
  const playerOrientation = maze
    ? resolvePlayerStartOrientation(maze, startCell)
    : null;
  const cameraPose = computeMazeCorridorCameraPose(maze, playerOrientation);
  const texStartMs = onStageTiming ? safePerfNow() : 0;
  const surfaceSet = getMazeSurfaceTextureSet({
    qualityPreset: activeQualityPreset,
  });
  if (onStageTiming) {
    const texEndMs = safePerfNow();
    onStageTiming('proceduralTexturesAndAssets', texStartMs, texEndMs);
  }
  const chunkLayout = maze ? createMazeChunkLayout(maze) : null;
  const shaftCutouts = maze ? resolveElevatorShaftCutouts(maze) : [];

  const parts = {
    root,
    environmentGroup: null,
    mazeGroup: null,
    elevatorSceneryGroup: null,
    elevatorShaftsGroup: null,
    environmentalPropsGroup: null,
    hazardsGroup: null,
    hazardManager: null,
    hazardDecoysGroup: null,
    ceilingVentsGroup: null,
    ceilingLightsGroup: null,
    ceilingElectricalGroup: null,
    structuralDeteriorationGroup: null,
    collectibleManager: null,
    hidingSpotManager: null,
    enemyManager: null,
    playerGroup: null,
  };

  try {
    // 1. Underground Facility Environment, Vault Plinth, Backdrop, Fog & Global Lighting
    const envStartMs = onStageTiming ? safePerfNow() : 0;
    parts.environmentGroup = buildEnvironment(maze, {
      renderConfig: activeConfig,
      shaftCutouts,
      surfaceSet,
    });
    if (parts.environmentGroup) {
      root.add(parts.environmentGroup);
    }
    if (onStageTiming) {
      onStageTiming('environmentAndPropsConstruction', envStartMs, safePerfNow());
    }

    // 2. Procedural Concrete Maze Floor, Walls, Coping Caps & Coffered Ceiling (with Shaft Cutouts)
    if (maze) {
      const mazeStartMs = onStageTiming ? safePerfNow() : 0;
      parts.mazeGroup = buildMazeMeshes(maze, {
        qualityPreset: activeQualityPreset,
        shaftCutouts,
        chunkLayout,
      });
      if (parts.mazeGroup) {
        root.add(parts.mazeGroup);
      }
      if (onStageTiming) {
        onStageTiming('mazeGeometryConstruction', mazeStartMs, safePerfNow());
      }
    }

    // 3. Articulated Start/Exit Elevator Rigs, Ramps & Vertical Shafts
    const anyElevatorPortalEnabled = Boolean(
      maze &&
        (isElevatorPortalEnabled(maze, 'start') ||
          isElevatorPortalEnabled(maze, 'exit'))
    );
    const elevatorShaftsEnabled = Boolean(maze && isElevatorShaftsEnabled(maze));
    if (maze) {
      const elevStartMs = onStageTiming ? safePerfNow() : 0;
      const initialLocked = resolveInitialExitLocked(maze);
      if (anyElevatorPortalEnabled) {
        parts.elevatorSceneryGroup = buildElevatorScenery(maze, {
          qualityPreset: activeQualityPreset,
          shaftCutouts,
          startPreferredForward: playerOrientation?.forward || cameraPose.forward,
          surfaceSet,
          isExitLocked: initialLocked,
          particlesEnabled: activeConfig?.environment?.particlesEnabled !== false,
          reducedMotion: Boolean(activeConfig?.reducedMotion),
        });
        if (parts.elevatorSceneryGroup) {
          root.add(parts.elevatorSceneryGroup);
        }
      }
      if (elevatorShaftsEnabled) {
        parts.elevatorShaftsGroup = buildElevatorShafts(maze, {
          qualityPreset: activeQualityPreset,
          shaftCutouts,
          isExitLocked: initialLocked,
          highContrast: activeConfig.highContrast,
          reducedMotion: Boolean(activeConfig?.reducedMotion),
        });
        if (parts.elevatorShaftsGroup) {
          root.add(parts.elevatorShaftsGroup);
        }
      }
      if (onStageTiming) {
        onStageTiming('environmentAndPropsConstruction', elevStartMs, safePerfNow());
      }
    }

    // 3b. Core Environmental Props (#1–12)
    if (maze) {
      const propStartMs = onStageTiming ? safePerfNow() : 0;
      parts.environmentalPropsGroup = buildEnvironmentalProps(maze, {
        qualityPreset: activeQualityPreset,
      });
      if (parts.environmentalPropsGroup) {
        root.add(parts.environmentalPropsGroup);
      }
      if (onStageTiming) {
        onStageTiming('environmentAndPropsConstruction', propStartMs, safePerfNow());
      }
    }

    // 4. Ceiling Ventilation Grilles & Overhead HVAC Ductwork (y >= 3.06m)
    if (maze && isEnvEnabled(maze, ENVIRONMENTAL_OBJECT_TYPES.CEILING_VENTS)) {
      const ventStartMs = onStageTiming ? safePerfNow() : 0;
      parts.ceilingVentsGroup = buildCeilingVents(maze, {
        qualityPreset: activeQualityPreset,
        chunkLayout,
        excludedCutouts: shaftCutouts,
        overheadDecoys: maze.hazardDecoys || null,
      });
      if (parts.ceilingVentsGroup) {
        root.add(parts.ceilingVentsGroup);
      }
      if (onStageTiming) {
        onStageTiming('environmentAndPropsConstruction', ventStartMs, safePerfNow());
      }
    }

    // 4b. Non-Lethal Environmental Hazard Decoy Fixtures (Prop #16, 9 layers)
    if (maze && isEnvEnabled(maze, ENVIRONMENTAL_OBJECT_TYPES.HAZARD_DECOYS)) {
      const decoyStartMs = onStageTiming ? safePerfNow() : 0;
      parts.hazardDecoysGroup = buildHazardDecoys(maze, {
        qualityPreset: activeQualityPreset,
        chunkLayout,
      });
      if (parts.hazardDecoysGroup) {
        root.add(parts.hazardDecoysGroup);
      }
      if (onStageTiming) {
        onStageTiming('environmentAndPropsConstruction', decoyStartMs, safePerfNow());
      }
    }

    // 4c. Procedural Active Facility Hazard Geometry (P03) & Runtime Manager (P04)
    if (maze) {
      const hazStartMs = onStageTiming ? safePerfNow() : 0;
      parts.hazardsGroup = buildHazards(maze, {
        qualityPreset: activeQualityPreset,
        particlesEnabled: activeConfig?.environment?.particlesEnabled !== false,
        reducedMotion: Boolean(activeConfig?.reducedMotion),
      });
      if (parts.hazardsGroup) {
        root.add(parts.hazardsGroup);
      }
      parts.hazardManager = new HazardManager({
        scene: root,
        hazardsGroup: parts.hazardsGroup,
        qualityPreset: activeQualityPreset,
      });
      parts.hazardManager.setMaze(maze, {
        hazardsGroup: parts.hazardsGroup,
        qualityPreset: activeQualityPreset,
      });
      if (onStageTiming) {
        onStageTiming('actorsAndHazardsConstruction', hazStartMs, safePerfNow());
      }
    }

    // 5. Industrial Ceiling Light Fixtures & Strictly Preset-Budgeted PointLight Pool
    if (maze && isEnvEnabled(maze, ENVIRONMENTAL_OBJECT_TYPES.CEILING_LIGHTS)) {
      const lightStartMs = onStageTiming ? safePerfNow() : 0;
      parts.ceilingLightsGroup = buildCeilingLights(maze, {
        qualityPreset: activeQualityPreset,
        chunkLayout,
        ventMetadata: parts.ceilingVentsGroup?.userData?.ventMetadata || parts.ceilingVentsGroup?.userData?.vents || [],
        ductTrunks: parts.ceilingVentsGroup?.userData?.ductTrunks || [],
        excludedCutouts: shaftCutouts,
        overheadDecoys: maze.hazardDecoys || null,
      });
      if (parts.ceilingLightsGroup) {
        root.add(parts.ceilingLightsGroup);
      }
      if (onStageTiming) {
        onStageTiming('environmentAndPropsConstruction', lightStartMs, safePerfNow());
      }
    }

    // 5b. Overhead Electrical Conduits, Ladder Cable Trays & Junction Boxes (Prop #19, y >= 3.05m)
    if (
      maze &&
      activeQualityPreset !== 'performance' &&
      isEnvEnabled(maze, ENVIRONMENTAL_OBJECT_TYPES.CEILING_ELECTRICAL)
    ) {
      const elecStartMs = onStageTiming ? safePerfNow() : 0;
      parts.ceilingElectricalGroup = buildCeilingElectrical(maze, {
        qualityPreset: activeQualityPreset,
        chunkLayout,
        ceilingGroup: parts.mazeGroup?.userData?.ceilingGroup || null,
        ceilingVentsGroup: parts.ceilingVentsGroup,
        ceilingLightsGroup: parts.ceilingLightsGroup,
        hazardDecoysGroup: parts.hazardDecoysGroup,
        ventMetadata: parts.ceilingVentsGroup?.userData?.ventMetadata || parts.ceilingVentsGroup?.userData?.vents || [],
        ductTrunks: parts.ceilingVentsGroup?.userData?.ductTrunks || [],
        lightFixtures: parts.ceilingLightsGroup?.userData?.fixtures || [],
        excludedCutouts: shaftCutouts,
        overheadDecoys: maze.hazardDecoys || null,
      });
      if (parts.ceilingElectricalGroup) {
        root.add(parts.ceilingElectricalGroup);
      }
      if (onStageTiming) {
        onStageTiming('environmentAndPropsConstruction', elecStartMs, safePerfNow());
      }
    }

    // 5c. Structural Concrete Deterioration (Prop #20 — 11 wall/ceiling/floor 3D layers)
    if (maze && isEnvEnabled(maze, ENVIRONMENTAL_OBJECT_TYPES.STRUCTURAL_DETERIORATION)) {
      const detStartMs = onStageTiming ? safePerfNow() : 0;
      parts.structuralDeteriorationGroup = buildStructuralDeterioration(maze, {
        qualityPreset: activeQualityPreset,
        chunkLayout,
        ceilingGroup: parts.mazeGroup?.userData?.ceilingGroup || null,
        ceilingVentsGroup: parts.ceilingVentsGroup,
        ceilingLightsGroup: parts.ceilingLightsGroup,
        ceilingElectricalGroup: parts.ceilingElectricalGroup,
        hazardDecoysGroup: parts.hazardDecoysGroup,
        excludedCutouts: shaftCutouts,
      });
      if (parts.structuralDeteriorationGroup) {
        root.add(parts.structuralDeteriorationGroup);
      }
      if (onStageTiming) {
        onStageTiming('environmentAndPropsConstruction', detStartMs, safePerfNow());
      }
    }

    // 6. Collectible Items, Resonance Keycards, Echo Reveal Markers & Particle Bursts
    if (maze) {
      const actorStartMs = onStageTiming ? safePerfNow() : 0;
      parts.collectibleManager = new CollectibleManager(null);
      parts.collectibleManager.setQualityPreset(activeQualityPreset);
      parts.collectibleManager.setHighContrastEnabled(activeConfig.highContrast);
      if (parts.collectibleManager.rootGroup) {
        root.add(parts.collectibleManager.rootGroup);
      }
      parts.collectibleManager.syncState({
        maze,
        items: maze.collectibles?.items || [],
        keycards: maze.objectivesEnabled === false ? [] : maze.keycards || [],
        echoPath: [],
        spawnBursts: false,
        isReset: true,
      });

      // 6b. Hiding-Spot Manager & Archetype Meshes (P03–P06: metal_cupboard, elevated_platform, pipe_crawlspace, machinery_hiding, wall_alcove, heavy_industrial_curtains, floor_hatch, storage_shelves)
      parts.hidingSpotManager = new HidingSpotManager(null, {
        qualityPreset: activeQualityPreset,
        meshFactory: buildHidingSpotMesh,
        qualitySyncer: syncHidingSpotQuality,
        visualUpdater: updateHidingSpotVisualState,
        onAudioEvent:
          typeof options?.onHidingAudioEvent === 'function'
            ? options.onHidingAudioEvent
            : null,
      });
      if (parts.hidingSpotManager.rootGroup) {
        root.add(parts.hidingSpotManager.rootGroup);
      }
      parts.hidingSpotManager.setMaze(maze);

      // 6c. Autonomous Enemy AI Manager & 3D Horror Rigs
      parts.enemyManager = new EnemyManager(null, {
        qualityPreset: activeQualityPreset,
        maxEnemyLights: activeConfig?.environment?.maxDynamicLights ?? 1,
        particlesEnabled: activeConfig?.environment?.particlesEnabled !== false,
        reducedMotion: Boolean(activeConfig?.reducedMotion),
        highContrast: Boolean(activeConfig?.highContrast),
      });
      if (parts.enemyManager.rootGroup) {
        root.add(parts.enemyManager.rootGroup);
      }
      parts.enemyManager.setMaze(maze, {
        level: Number(maze?.level ?? 1),
        enemyConfig: maze?.enemyConfig ?? null,
      });
      if (onStageTiming) {
        onStageTiming('actorsAndHazardsConstruction', actorStartMs, safePerfNow());
      }
    }

    // 7. Stationary Procedural Third-Person Player Character at maze.start
    if (maze && startCell) {
      const playerStartMs = onStageTiming ? safePerfNow() : 0;
      parts.playerGroup = buildPlayer({
        maze,
        spawnCell: startCell,
        yaw: playerOrientation?.yaw,
        qualityPreset: activeQualityPreset,
      });
      if (parts.playerGroup) {
        root.add(parts.playerGroup);
      }
      if (onStageTiming) {
        onStageTiming('actorsAndHazardsConstruction', playerStartMs, safePerfNow());
      }
    }

    const ctrlStartMs = onStageTiming ? safePerfNow() : 0;
    const controller = createMazeSceneController({
      scene,
      initialConfig: activeConfig,
      mazeSceneData,
      root,
      parts,
      shaftCutouts,
      playerOrientation,
      cameraPose,
      renderer: options?.renderer || null,
      deferInactiveShadowCast: Boolean(options?.deferInactiveShadowCast),
      onFurnitureCue:
        typeof options?.onFurnitureCue === 'function'
          ? options.onFurnitureCue
          : null,
      onFlareImpact:
        typeof options?.onFlareImpact === 'function'
          ? options.onFlareImpact
          : null,
    });
    if (onStageTiming) {
      onStageTiming('sceneControllerCreate', ctrlStartMs, safePerfNow());
    }
    return controller;
  } catch (error) {
    disposePartialSceneSubsystems(parts, scene);
    throw error;
  }
}

/**
 * Cooperative, cancellable async scene builder that yields to the JS event loop
 * between procedural texture families and architectural subsystems so Android
 * Hermes runtimes never freeze the loading transition timers or React updates.
 */
export async function buildMazeSceneAsync(
  scene,
  renderConfig,
  mazeSceneData = null,
  options = {}
) {
  const isCancelled = () =>
    typeof options?.shouldCancel === 'function' && Boolean(options.shouldCancel());

  if (isCancelled()) return null;

  const onStageTiming =
    typeof options?.onInitStageTiming === 'function'
      ? options.onInitStageTiming
      : null;

  const activeConfig = resolveRenderConfig(renderConfig || {});
  const maze = mazeSceneData?.maze ?? null;
  const activeQualityPreset =
    activeConfig.presetId || DEFAULT_RENDER_QUALITY_PRESET;

  const root = new THREE.Group();
  root.name = 'native-maze-scene-root';

  const parts = {
    root,
    environmentGroup: null,
    mazeGroup: null,
    elevatorSceneryGroup: null,
    elevatorShaftsGroup: null,
    environmentalPropsGroup: null,
    hazardsGroup: null,
    hazardManager: null,
    hazardDecoysGroup: null,
    ceilingVentsGroup: null,
    ceilingLightsGroup: null,
    ceilingElectricalGroup: null,
    structuralDeteriorationGroup: null,
    collectibleManager: null,
    hidingSpotManager: null,
    enemyManager: null,
    playerGroup: null,
  };

  let lastYieldAtMs = nowMs();
  const checkpoint = async (forceYield = false) => {
    if (isCancelled()) {
      disposePartialSceneSubsystems(parts, scene);
      return false;
    }
    const elapsedSinceYield = nowMs() - lastYieldAtMs;
    if (forceYield || elapsedSinceYield >= 8) {
      await yieldToEventLoop();
      lastYieldAtMs = nowMs();
      if (isCancelled()) {
        disposePartialSceneSubsystems(parts, scene);
        return false;
      }
    }
    return true;
  };

  try {
    const startCell = findInitialWalkableCell(maze);
    const playerOrientation = maze
      ? resolvePlayerStartOrientation(maze, startCell)
      : null;
    const cameraPose = computeMazeCorridorCameraPose(maze, playerOrientation);
    const chunkLayout = maze ? createMazeChunkLayout(maze) : null;
    const shaftCutouts = maze ? resolveElevatorShaftCutouts(maze) : [];

    // Warm concrete surface texture families in bounded row slices so
    // StartTransitionOverlay timers remain responsive on Hermes.
    const concreteTexStartMs = onStageTiming ? safePerfNow() : 0;
    for (let i = 0; i < CONCRETE_SURFACE_PARTS.length; i += 1) {
      if (!(await checkpoint())) return null;
      const surfacePart = CONCRETE_SURFACE_PARTS[i];
      const warmed = await warmMazeSurfaceTexturePartAsync(surfacePart, {
        qualityPreset: activeQualityPreset,
        shouldCancel: isCancelled,
        budgetMs: 8,
      });
      if (!warmed || isCancelled()) {
        disposePartialSceneSubsystems(parts, scene);
        return null;
      }
    }

    if (!(await checkpoint())) return null;
    const surfaceSet = getMazeSurfaceTextureSet({
      qualityPreset: activeQualityPreset,
    });
    if (onStageTiming) {
      onStageTiming(
        'proceduralTexturesAndAssets',
        concreteTexStartMs,
        safePerfNow()
      );
    }

    // 1. Underground Facility Environment, Vault Plinth, Backdrop, Fog & Global Lighting
    const envAsyncStartMs = onStageTiming ? safePerfNow() : 0;
    parts.environmentGroup = await buildEnvironmentAsync(maze, {
      renderConfig: activeConfig,
      shaftCutouts,
      surfaceSet,
      checkpoint,
    });
    if (!parts.environmentGroup || isCancelled()) {
      disposePartialSceneSubsystems(parts, scene);
      return null;
    }
    root.add(parts.environmentGroup);
    if (onStageTiming) {
      onStageTiming(
        'environmentAndPropsConstruction',
        envAsyncStartMs,
        safePerfNow()
      );
    }

    // 2. Procedural Concrete Maze Floor, Walls, Coping Caps & Coffered Ceiling
    if (maze) {
      if (!(await checkpoint())) return null;
      const mazeAsyncStartMs = onStageTiming ? safePerfNow() : 0;
      parts.mazeGroup = buildMazeMeshes(maze, {
        qualityPreset: activeQualityPreset,
        shaftCutouts,
        chunkLayout,
      });
      if (parts.mazeGroup) {
        root.add(parts.mazeGroup);
      }
      if (onStageTiming) {
        onStageTiming('mazeGeometryConstruction', mazeAsyncStartMs, safePerfNow());
      }
    }

    // 3. Articulated Start/Exit Elevator Rigs, Ramps & Vertical Shafts
    const anyElevatorPortalEnabled = Boolean(
      maze &&
        (isElevatorPortalEnabled(maze, 'start') ||
          isElevatorPortalEnabled(maze, 'exit'))
    );
    const elevatorShaftsEnabled = Boolean(maze && isElevatorShaftsEnabled(maze));
    const ventsEnabled = Boolean(
      maze && isEnvEnabled(maze, ENVIRONMENTAL_OBJECT_TYPES.CEILING_VENTS)
    );
    const decoysEnabled = Boolean(
      maze && isEnvEnabled(maze, ENVIRONMENTAL_OBJECT_TYPES.HAZARD_DECOYS)
    );
    const lightsEnabled = Boolean(
      maze && isEnvEnabled(maze, ENVIRONMENTAL_OBJECT_TYPES.CEILING_LIGHTS)
    );
    const electricalEnabled = Boolean(
      maze && isEnvEnabled(maze, ENVIRONMENTAL_OBJECT_TYPES.CEILING_ELECTRICAL)
    );
    const deteriorationEnabled = Boolean(
      maze &&
        isEnvEnabled(maze, ENVIRONMENTAL_OBJECT_TYPES.STRUCTURAL_DETERIORATION)
    );

    if (maze) {
      const initialLocked = resolveInitialExitLocked(maze);
      if (anyElevatorPortalEnabled) {
        if (!(await checkpoint())) return null;
        const elevTexStartMs = onStageTiming ? safePerfNow() : 0;
        const elevWarmed = await warmElevatorTextureSetAsync(
          activeQualityPreset,
          {
            shouldCancel: isCancelled,
            budgetMs: 8,
          }
        );
        if (!elevWarmed || isCancelled()) {
          disposePartialSceneSubsystems(parts, scene);
          return null;
        }
        if (onStageTiming) {
          onStageTiming(
            'proceduralTexturesAndAssets',
            elevTexStartMs,
            safePerfNow()
          );
        }
        const elevBuildStartMs = onStageTiming ? safePerfNow() : 0;
        parts.elevatorSceneryGroup = buildElevatorScenery(maze, {
          qualityPreset: activeQualityPreset,
          shaftCutouts,
          startPreferredForward:
            playerOrientation?.forward || cameraPose.forward,
          surfaceSet,
          isExitLocked: initialLocked,
          particlesEnabled:
            activeConfig?.environment?.particlesEnabled !== false,
          reducedMotion: Boolean(activeConfig?.reducedMotion),
        });
        if (parts.elevatorSceneryGroup) {
          root.add(parts.elevatorSceneryGroup);
        }
        if (onStageTiming) {
          onStageTiming(
            'environmentAndPropsConstruction',
            elevBuildStartMs,
            safePerfNow()
          );
        }
      }

      if (elevatorShaftsEnabled) {
        if (!(await checkpoint())) return null;
        const shaftTexStartMs = onStageTiming ? safePerfNow() : 0;
        warmElevatorShaftPools(activeQualityPreset);
        if (onStageTiming) {
          const shaftTexEndMs = safePerfNow();
          onStageTiming('proceduralTexturesAndAssets', shaftTexStartMs, shaftTexEndMs);
        }
        const shaftBuildStartMs = onStageTiming ? safePerfNow() : 0;
        parts.elevatorShaftsGroup = buildElevatorShafts(maze, {
          qualityPreset: activeQualityPreset,
          shaftCutouts,
          isExitLocked: initialLocked,
          highContrast: activeConfig.highContrast,
          reducedMotion: Boolean(activeConfig?.reducedMotion),
        });
        if (parts.elevatorShaftsGroup) {
          root.add(parts.elevatorShaftsGroup);
        }
        if (onStageTiming) {
          onStageTiming(
            'environmentAndPropsConstruction',
            shaftBuildStartMs,
            safePerfNow()
          );
        }
      }
    }

    // 3b. Warm environmental prop procedural textures, then build Core Environmental Props (#1–12)
    if (
      maze &&
      (!Array.isArray(maze.environmentalProps) ||
        maze.environmentalProps.length > 0)
    ) {
      if (!(await checkpoint())) return null;
      const propTexStartMs = onStageTiming ? safePerfNow() : 0;
      const propTexWarmed = await warmEnvironmentalPropTextureSetAsync(
        activeQualityPreset,
        {
          shouldCancel: isCancelled,
          budgetMs: 8,
        }
      );
      if (!propTexWarmed || isCancelled()) {
        disposePartialSceneSubsystems(parts, scene);
        return null;
      }
      if (onStageTiming) {
        onStageTiming(
          'proceduralTexturesAndAssets',
          propTexStartMs,
          safePerfNow()
        );
      }
      if (!(await checkpoint())) return null;
      const propBuildStartMs = onStageTiming ? safePerfNow() : 0;
      parts.environmentalPropsGroup = buildEnvironmentalProps(maze, {
        qualityPreset: activeQualityPreset,
      });
      if (parts.environmentalPropsGroup) {
        root.add(parts.environmentalPropsGroup);
      }
      if (onStageTiming) {
        onStageTiming(
          'environmentAndPropsConstruction',
          propBuildStartMs,
          safePerfNow()
        );
      }
    }

    // 4. Ceiling Ventilation Grilles & Overhead HVAC Ductwork
    if (
      maze &&
      (ventsEnabled ||
        decoysEnabled ||
        lightsEnabled ||
        electricalEnabled ||
        elevatorShaftsEnabled)
    ) {
      if (!(await checkpoint())) return null;
      const galvTexStartMs = onStageTiming ? safePerfNow() : 0;
      const ventWarmed = await warmGalvanizedMetalTextureSetAsync(
        activeQualityPreset,
        {
          shouldCancel: isCancelled,
          budgetMs: 8,
        }
      );
      if (!ventWarmed || isCancelled()) {
        disposePartialSceneSubsystems(parts, scene);
        return null;
      }
      if (onStageTiming) {
        onStageTiming(
          'proceduralTexturesAndAssets',
          galvTexStartMs,
          safePerfNow()
        );
      }
      if (ventsEnabled) {
        const ventBuildStartMs = onStageTiming ? safePerfNow() : 0;
        parts.ceilingVentsGroup = buildCeilingVents(maze, {
          qualityPreset: activeQualityPreset,
          chunkLayout,
          excludedCutouts: shaftCutouts,
          overheadDecoys: maze.hazardDecoys || null,
        });
        if (parts.ceilingVentsGroup) {
          root.add(parts.ceilingVentsGroup);
        }
        if (onStageTiming) {
          onStageTiming(
            'environmentAndPropsConstruction',
            ventBuildStartMs,
            safePerfNow()
          );
        }
      }
    }

    // 4b. Non-Lethal Environmental Hazard Decoy Fixtures (Prop #16, 9 layers)
    if (maze && decoysEnabled) {
      if (!(await checkpoint())) return null;
      const decoyStartMs = onStageTiming ? safePerfNow() : 0;
      parts.hazardDecoysGroup = buildHazardDecoys(maze, {
        qualityPreset: activeQualityPreset,
        chunkLayout,
      });
      if (parts.hazardDecoysGroup) {
        root.add(parts.hazardDecoysGroup);
      }
      if (onStageTiming) {
        onStageTiming(
          'environmentAndPropsConstruction',
          decoyStartMs,
          safePerfNow()
        );
      }
    }

    // 4c. Procedural Active Facility Hazard Geometry (P03) & Runtime Manager (P04)
    if (maze) {
      if (!(await checkpoint())) return null;
      const hazStartMs = onStageTiming ? safePerfNow() : 0;
      parts.hazardsGroup = buildHazards(maze, {
        qualityPreset: activeQualityPreset,
        particlesEnabled: activeConfig?.environment?.particlesEnabled !== false,
        reducedMotion: Boolean(activeConfig?.reducedMotion),
      });
      if (parts.hazardsGroup) {
        root.add(parts.hazardsGroup);
      }
      parts.hazardManager = new HazardManager({
        scene: root,
        hazardsGroup: parts.hazardsGroup,
        qualityPreset: activeQualityPreset,
      });
      parts.hazardManager.setMaze(maze, {
        hazardsGroup: parts.hazardsGroup,
        qualityPreset: activeQualityPreset,
      });
      if (onStageTiming) {
        onStageTiming('actorsAndHazardsConstruction', hazStartMs, safePerfNow());
      }
    }

    // 5. Industrial Ceiling Light Fixtures & Preset-Budgeted PointLight Pool
    if (maze && lightsEnabled) {
      if (!(await checkpoint())) return null;
      const lightStartMs = onStageTiming ? safePerfNow() : 0;
      parts.ceilingLightsGroup = buildCeilingLights(maze, {
        qualityPreset: activeQualityPreset,
        chunkLayout,
        ventMetadata: parts.ceilingVentsGroup?.userData?.ventMetadata || parts.ceilingVentsGroup?.userData?.vents || [],
        ductTrunks: parts.ceilingVentsGroup?.userData?.ductTrunks || [],
        excludedCutouts: shaftCutouts,
        overheadDecoys: maze.hazardDecoys || null,
      });
      if (parts.ceilingLightsGroup) {
        root.add(parts.ceilingLightsGroup);
      }
      if (onStageTiming) {
        onStageTiming(
          'environmentAndPropsConstruction',
          lightStartMs,
          safePerfNow()
        );
      }
    }

    // 5b. Overhead Electrical Conduits, Ladder Cable Trays & Junction Boxes (Prop #19, y >= 3.05m)
    if (maze && activeQualityPreset !== 'performance' && electricalEnabled) {
      if (!(await checkpoint())) return null;
      const elecStartMs = onStageTiming ? safePerfNow() : 0;
      parts.ceilingElectricalGroup = buildCeilingElectrical(maze, {
        qualityPreset: activeQualityPreset,
        chunkLayout,
        ceilingGroup: parts.mazeGroup?.userData?.ceilingGroup || null,
        ceilingVentsGroup: parts.ceilingVentsGroup,
        ceilingLightsGroup: parts.ceilingLightsGroup,
        hazardDecoysGroup: parts.hazardDecoysGroup,
        ventMetadata: parts.ceilingVentsGroup?.userData?.ventMetadata || parts.ceilingVentsGroup?.userData?.vents || [],
        ductTrunks: parts.ceilingVentsGroup?.userData?.ductTrunks || [],
        lightFixtures: parts.ceilingLightsGroup?.userData?.fixtures || [],
        excludedCutouts: shaftCutouts,
        overheadDecoys: maze.hazardDecoys || null,
      });
      if (parts.ceilingElectricalGroup) {
        root.add(parts.ceilingElectricalGroup);
      }
      if (onStageTiming) {
        onStageTiming(
          'environmentAndPropsConstruction',
          elecStartMs,
          safePerfNow()
        );
      }
    }

    // 5c. Structural Concrete Deterioration (Prop #20 — 11 wall/ceiling/floor 3D layers)
    if (maze && deteriorationEnabled) {
      if (!(await checkpoint())) return null;
      const detStartMs = onStageTiming ? safePerfNow() : 0;
      parts.structuralDeteriorationGroup = buildStructuralDeterioration(maze, {
        qualityPreset: activeQualityPreset,
        chunkLayout,
        ceilingGroup: parts.mazeGroup?.userData?.ceilingGroup || null,
        ceilingVentsGroup: parts.ceilingVentsGroup,
        ceilingLightsGroup: parts.ceilingLightsGroup,
        ceilingElectricalGroup: parts.ceilingElectricalGroup,
        hazardDecoysGroup: parts.hazardDecoysGroup,
        excludedCutouts: shaftCutouts,
      });
      if (parts.structuralDeteriorationGroup) {
        root.add(parts.structuralDeteriorationGroup);
      }
      if (onStageTiming) {
        onStageTiming(
          'environmentAndPropsConstruction',
          detStartMs,
          safePerfNow()
        );
      }
    }

    // 6. Collectible Items, Resonance Keycards, Echo Reveal Markers & Particle Bursts
    if (maze) {
      if (!(await checkpoint())) return null;
      const collectStartMs = onStageTiming ? safePerfNow() : 0;
      parts.collectibleManager = new CollectibleManager(null);
      parts.collectibleManager.setQualityPreset(activeQualityPreset);
      parts.collectibleManager.setHighContrastEnabled(activeConfig.highContrast);
      if (parts.collectibleManager.rootGroup) {
        root.add(parts.collectibleManager.rootGroup);
      }
      parts.collectibleManager.syncState({
        maze,
        items: maze.collectibles?.items || [],
        keycards: maze.objectivesEnabled === false ? [] : maze.keycards || [],
        echoPath: [],
        spawnBursts: false,
        isReset: true,
      });
      if (onStageTiming) {
        onStageTiming(
          'actorsAndHazardsConstruction',
          collectStartMs,
          safePerfNow()
        );
      }

      // 6b. Hiding-Spot Manager & Archetype Meshes (P03–P06: metal_cupboard, elevated_platform, pipe_crawlspace, machinery_hiding, wall_alcove, heavy_industrial_curtains, floor_hatch, storage_shelves)
      if (!(await checkpoint())) return null;
      const hidingTexStartMs = onStageTiming ? safePerfNow() : 0;
      const hidingTexReady = await warmHidingSpotTextureSetAsync(
        activeQualityPreset,
        {
          shouldCancel: isCancelled,
          budgetMs: 8,
        }
      );
      if (!hidingTexReady || isCancelled()) {
        disposePartialSceneSubsystems(parts, scene);
        return null;
      }
      if (onStageTiming) {
        onStageTiming(
          'proceduralTexturesAndAssets',
          hidingTexStartMs,
          safePerfNow()
        );
      }
      if (!(await checkpoint())) return null;
      const hidingBuildStartMs = onStageTiming ? safePerfNow() : 0;
      parts.hidingSpotManager = new HidingSpotManager(null, {
        qualityPreset: activeQualityPreset,
        meshFactory: buildHidingSpotMesh,
        qualitySyncer: syncHidingSpotQuality,
        visualUpdater: updateHidingSpotVisualState,
        onAudioEvent:
          typeof options?.onHidingAudioEvent === 'function'
            ? options.onHidingAudioEvent
            : null,
      });
      if (parts.hidingSpotManager.rootGroup) {
        root.add(parts.hidingSpotManager.rootGroup);
      }
      parts.hidingSpotManager.setMaze(maze);
      if (onStageTiming) {
        onStageTiming(
          'actorsAndHazardsConstruction',
          hidingBuildStartMs,
          safePerfNow()
        );
      }

      // 6c. Autonomous Enemy AI Manager & 3D Horror Rigs
      if (!(await checkpoint())) return null;
      const enemyStartMs = onStageTiming ? safePerfNow() : 0;
      parts.enemyManager = new EnemyManager(null, {
        qualityPreset: activeQualityPreset,
        maxEnemyLights: activeConfig?.environment?.maxDynamicLights ?? 1,
        particlesEnabled: activeConfig?.environment?.particlesEnabled !== false,
        reducedMotion: Boolean(activeConfig?.reducedMotion),
        highContrast: Boolean(activeConfig?.highContrast),
      });
      if (parts.enemyManager.rootGroup) {
        root.add(parts.enemyManager.rootGroup);
      }
      parts.enemyManager.setMaze(maze, {
        level: Number(maze?.level ?? 1),
        enemyConfig: maze?.enemyConfig ?? null,
      });
      if (onStageTiming) {
        onStageTiming('actorsAndHazardsConstruction', enemyStartMs, safePerfNow());
      }
    }

    // 7. Warm player procedural texture families in bounded row slices, then build player geometry
    if (maze && startCell) {
      const playerTexStartMs = onStageTiming ? safePerfNow() : 0;
      for (let i = 0; i < PLAYER_TEXTURE_KEYS.length; i += 1) {
        if (!(await checkpoint())) return null;
        const familyKey = PLAYER_TEXTURE_KEYS[i];
        const playerWarmed = await warmPlayerTextureFamilyAsync(familyKey, {
          qualityPreset: activeQualityPreset,
          shouldCancel: isCancelled,
          budgetMs: 8,
        });
        if (!playerWarmed || isCancelled()) {
          disposePartialSceneSubsystems(parts, scene);
          return null;
        }
      }
      if (onStageTiming) {
        onStageTiming(
          'proceduralTexturesAndAssets',
          playerTexStartMs,
          safePerfNow()
        );
      }

      if (!(await checkpoint())) return null;
      const playerBuildStartMs = onStageTiming ? safePerfNow() : 0;
      parts.playerGroup = buildPlayer({
        maze,
        spawnCell: startCell,
        yaw: playerOrientation?.yaw,
        qualityPreset: activeQualityPreset,
      });
      if (parts.playerGroup) {
        root.add(parts.playerGroup);
      }
      if (onStageTiming) {
        onStageTiming(
          'actorsAndHazardsConstruction',
          playerBuildStartMs,
          safePerfNow()
        );
      }
    }

    if (!(await checkpoint())) return null;

    const ctrlStartMs = onStageTiming ? safePerfNow() : 0;
    const controller = createMazeSceneController({
      scene,
      initialConfig: activeConfig,
      mazeSceneData,
      root,
      parts,
      shaftCutouts,
      playerOrientation,
      cameraPose,
      renderer: options?.renderer || null,
      deferInactiveShadowCast: Boolean(options?.deferInactiveShadowCast),
      onFurnitureCue:
        typeof options?.onFurnitureCue === 'function'
          ? options.onFurnitureCue
          : null,
      onFlareImpact:
        typeof options?.onFlareImpact === 'function'
          ? options.onFlareImpact
          : null,
    });
    if (onStageTiming) {
      onStageTiming('sceneControllerCreate', ctrlStartMs, safePerfNow());
    }
    return controller;
  } catch (error) {
    disposePartialSceneSubsystems(parts, scene);
    throw error;
  }
}
