import * as THREE from 'three';
import { CELL_TYPES } from '../generation/mazeConfig';
import { CELL_SIZE, gridToWorld } from '../world/worldCoords';
import { buildMazeMeshes, disposeMazeGroup } from './buildMazeMeshes';
import {
  applyEnvironmentConfig,
  buildEnvironment,
  disposeEnvironment,
  stepEnvironmentAtmosphere,
} from './buildEnvironment';
import {
  buildCeilingVents,
  disposeCeilingVents,
  pruneUnusedCeilingVentPools,
  syncCeilingVentsQuality,
} from './buildCeilingVents';
import {
  buildCeilingLights,
  disposeCeilingLights,
  stepCeilingLights,
  syncCeilingLightsQuality,
} from './buildCeilingLights';
import {
  buildElevatorScenery,
  disposeElevatorScenery,
  pruneUnusedElevatorSceneryPools,
  resolveElevatorShaftCutouts,
  syncElevatorSceneryQuality,
} from './buildElevatorScenery';
import {
  buildPlayer,
  disposePlayer,
  resolvePlayerStartOrientation,
  syncPlayerQuality,
} from './buildPlayer';
import { PlayerAnimator } from './PlayerAnimator';
import {
  PLAYER_TEXTURE_KEYS,
  pruneUnusedPlayerTexturePools,
  warmPlayerTextureFamily,
} from './playerTextures';
import { createMazeChunkLayout } from './spatialChunking';
import {
  getMazeSurfaceTextureSet,
  pruneUnusedMazeSurfacePools,
  syncMazeGroupSurfaceTextures,
  syncMazeSurfaceTextureAnisotropy,
  warmMazeSurfaceTexturePart,
} from './mazeSurfaceTextures';
import {
  CAMERA_RIG_DEFAULTS,
  DEFAULT_RENDER_QUALITY_PRESET,
  resolveRenderConfig,
} from './renderConfig';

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

function yieldToEventLoop() {
  return new Promise((resolve) => {
    setTimeout(resolve, 0);
  });
}

function disposePartialSceneSubsystems(parts, scene) {
  if (parts.playerGroup) {
    try {
      disposePlayer(parts.playerGroup);
    } catch {
      // Ignore partial teardown errors.
    }
    parts.playerGroup = null;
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
}) {
  let activeConfig = resolveRenderConfig(initialConfig || {});
  let disposed = false;
  let activeQualityPreset =
    activeConfig.presetId || DEFAULT_RENDER_QUALITY_PRESET;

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
      if (parts.elevatorSceneryGroup) {
        syncElevatorSceneryQuality(parts.elevatorSceneryGroup, nextPreset);
      }
      if (parts.playerGroup) {
        syncPlayerQuality(parts.playerGroup, nextPreset);
      }
      // Dispose previous quality-tier DataTextures once all materials have
      // rebound to nextPreset so switching presets never stacks GPU memory.
      pruneUnusedMazeSurfacePools(nextPreset);
      pruneUnusedCeilingVentPools(nextPreset);
      pruneUnusedElevatorSceneryPools(nextPreset);
      pruneUnusedPlayerTexturePools(nextPreset);
    }

    if (activeRenderer) {
      syncMazeSurfaceTextureAnisotropy(activeRenderer);
    }
  };

  syncAllSubsystemsToConfig(activeConfig, renderer);

  return {
    root,
    mazeGroup: parts.mazeGroup,
    environmentGroup: parts.environmentGroup,
    elevatorSceneryGroup: parts.elevatorSceneryGroup,
    ceilingVentsGroup: parts.ceilingVentsGroup,
    ceilingLightsGroup: parts.ceilingLightsGroup,
    playerGroup: parts.playerGroup,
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
    update(_deltaSec, elapsedSec, frameOptions = {}) {
      if (disposed || frameOptions.paused) return;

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

      if (parts.ceilingLightsGroup) {
        stepCeilingLights(parts.ceilingLightsGroup, elapsedSec, {
          focusWorldPos,
          reducedMotion,
          highContrast,
          qualityPreset,
          paused: false,
        });
      }

      if (parts.environmentGroup) {
        stepEnvironmentAtmosphere(parts.environmentGroup, elapsedSec, {
          reducedMotion,
          paused: false,
          qualityPreset,
        });
      }
    },
    dispose() {
      if (disposed) return;
      disposed = true;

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
  const surfaceSet = getMazeSurfaceTextureSet({
    qualityPreset: activeQualityPreset,
  });
  const chunkLayout = maze ? createMazeChunkLayout(maze) : null;
  const shaftCutouts = maze ? resolveElevatorShaftCutouts(maze) : [];

  const parts = {
    root,
    environmentGroup: null,
    mazeGroup: null,
    elevatorSceneryGroup: null,
    ceilingVentsGroup: null,
    ceilingLightsGroup: null,
    playerGroup: null,
  };

  try {
    // 1. Underground Facility Environment, Vault Plinth, Backdrop, Fog & Global Lighting
    parts.environmentGroup = buildEnvironment(maze, {
      renderConfig: activeConfig,
      shaftCutouts,
      surfaceSet,
    });
    if (parts.environmentGroup) {
      root.add(parts.environmentGroup);
    }

    // 2. Procedural Concrete Maze Floor, Walls, Coping Caps & Coffered Ceiling (with Shaft Cutouts)
    if (maze) {
      parts.mazeGroup = buildMazeMeshes(maze, {
        qualityPreset: activeQualityPreset,
        shaftCutouts,
        chunkLayout,
      });
      if (parts.mazeGroup) {
        root.add(parts.mazeGroup);
      }
    }

    // 3. Static Architectural Start/Exit Elevator Portals & Vertical Shafts
    if (maze) {
      parts.elevatorSceneryGroup = buildElevatorScenery(maze, {
        qualityPreset: activeQualityPreset,
        shaftCutouts,
        startPreferredForward: playerOrientation?.forward || cameraPose.forward,
        surfaceSet,
      });
      if (parts.elevatorSceneryGroup) {
        root.add(parts.elevatorSceneryGroup);
      }
    }

    // 4. Ceiling Ventilation Grilles & Overhead HVAC Ductwork (y >= 3.06m)
    if (maze) {
      parts.ceilingVentsGroup = buildCeilingVents(maze, {
        qualityPreset: activeQualityPreset,
        chunkLayout,
        excludedCutouts: shaftCutouts,
      });
      if (parts.ceilingVentsGroup) {
        root.add(parts.ceilingVentsGroup);
      }
    }

    // 5. Industrial Ceiling Light Fixtures & Strictly Preset-Budgeted PointLight Pool (0 / 2 / 4)
    if (maze) {
      parts.ceilingLightsGroup = buildCeilingLights(maze, {
        qualityPreset: activeQualityPreset,
        chunkLayout,
        ventMetadata: parts.ceilingVentsGroup?.userData?.vents || [],
        ductTrunks: parts.ceilingVentsGroup?.userData?.ductTrunks || [],
        excludedCutouts: shaftCutouts,
      });
      if (parts.ceilingLightsGroup) {
        root.add(parts.ceilingLightsGroup);
      }
    }

    // 6. Stationary Procedural Third-Person Player Character at maze.start
    if (maze && startCell) {
      parts.playerGroup = buildPlayer({
        maze,
        spawnCell: startCell,
        yaw: playerOrientation?.yaw,
        qualityPreset: activeQualityPreset,
      });
      if (parts.playerGroup) {
        root.add(parts.playerGroup);
      }
    }

    return createMazeSceneController({
      scene,
      initialConfig: activeConfig,
      mazeSceneData,
      root,
      parts,
      shaftCutouts,
      playerOrientation,
      cameraPose,
      renderer: options?.renderer || null,
    });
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
    ceilingVentsGroup: null,
    ceilingLightsGroup: null,
    playerGroup: null,
  };

  const checkpoint = async () => {
    await yieldToEventLoop();
    if (isCancelled()) {
      disposePartialSceneSubsystems(parts, scene);
      return false;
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

    // Warm concrete surface texture families one at a time, yielding between each
    // pixel pass so StartTransitionOverlay stage timers remain responsive on Hermes.
    const concreteParts = ['floor', 'wall', 'cap', 'ceiling'];
    for (let i = 0; i < concreteParts.length; i += 1) {
      if (!(await checkpoint())) return null;
      warmMazeSurfaceTexturePart(concreteParts[i], {
        qualityPreset: activeQualityPreset,
      });
    }

    if (!(await checkpoint())) return null;
    const surfaceSet = getMazeSurfaceTextureSet({
      qualityPreset: activeQualityPreset,
    });

    // 1. Underground Facility Environment, Vault Plinth, Backdrop, Fog & Global Lighting
    parts.environmentGroup = buildEnvironment(maze, {
      renderConfig: activeConfig,
      shaftCutouts,
      surfaceSet,
    });
    if (parts.environmentGroup) {
      root.add(parts.environmentGroup);
    }

    // 2. Procedural Concrete Maze Floor, Walls, Coping Caps & Coffered Ceiling
    if (maze) {
      if (!(await checkpoint())) return null;
      parts.mazeGroup = buildMazeMeshes(maze, {
        qualityPreset: activeQualityPreset,
        shaftCutouts,
        chunkLayout,
      });
      if (parts.mazeGroup) {
        root.add(parts.mazeGroup);
      }
    }

    // 3. Static Architectural Start/Exit Elevator Portals & Vertical Shafts
    if (maze) {
      if (!(await checkpoint())) return null;
      parts.elevatorSceneryGroup = buildElevatorScenery(maze, {
        qualityPreset: activeQualityPreset,
        shaftCutouts,
        startPreferredForward: playerOrientation?.forward || cameraPose.forward,
        surfaceSet,
      });
      if (parts.elevatorSceneryGroup) {
        root.add(parts.elevatorSceneryGroup);
      }
    }

    // 4. Ceiling Ventilation Grilles & Overhead HVAC Ductwork
    if (maze) {
      if (!(await checkpoint())) return null;
      parts.ceilingVentsGroup = buildCeilingVents(maze, {
        qualityPreset: activeQualityPreset,
        chunkLayout,
        excludedCutouts: shaftCutouts,
      });
      if (parts.ceilingVentsGroup) {
        root.add(parts.ceilingVentsGroup);
      }
    }

    // 5. Industrial Ceiling Light Fixtures & Preset-Budgeted PointLight Pool
    if (maze) {
      if (!(await checkpoint())) return null;
      parts.ceilingLightsGroup = buildCeilingLights(maze, {
        qualityPreset: activeQualityPreset,
        chunkLayout,
        ventMetadata: parts.ceilingVentsGroup?.userData?.vents || [],
        ductTrunks: parts.ceilingVentsGroup?.userData?.ductTrunks || [],
        excludedCutouts: shaftCutouts,
      });
      if (parts.ceilingLightsGroup) {
        root.add(parts.ceilingLightsGroup);
      }
    }

    // 6. Warm player procedural texture families one at a time, then build player geometry
    if (maze && startCell) {
      for (let i = 0; i < PLAYER_TEXTURE_KEYS.length; i += 1) {
        if (!(await checkpoint())) return null;
        warmPlayerTextureFamily(PLAYER_TEXTURE_KEYS[i], {
          qualityPreset: activeQualityPreset,
        });
      }

      if (!(await checkpoint())) return null;
      parts.playerGroup = buildPlayer({
        maze,
        spawnCell: startCell,
        yaw: playerOrientation?.yaw,
        qualityPreset: activeQualityPreset,
      });
      if (parts.playerGroup) {
        root.add(parts.playerGroup);
      }
    }

    if (!(await checkpoint())) return null;

    return createMazeSceneController({
      scene,
      initialConfig: activeConfig,
      mazeSceneData,
      root,
      parts,
      shaftCutouts,
      playerOrientation,
      cameraPose,
      renderer: options?.renderer || null,
    });
  } catch (error) {
    disposePartialSceneSubsystems(parts, scene);
    throw error;
  }
}
