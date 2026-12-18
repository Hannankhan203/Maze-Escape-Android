import * as THREE from 'three';
import { CELL_TYPES } from '../generation/mazeConfig';
import { resolveFloorHatchCutouts } from '../generation/hidingSpotPlacement';
import { resolveFloorGrateCutouts } from '../generation/hazardPlacement';
import { CELL_SIZE, WALL_HEIGHT, gridToWorld } from '../world/worldCoords';
import {
  createTieredMaterial,
  disposeMaterialWithTierPeer,
  isSharedResource,
} from './sharedResources';
import {
  applyFloorGeometrySurfaceDetails,
  getMazeSurfaceTextureSet,
  shouldUseSurfaceDetailMaps,
} from './mazeSurfaceTextures';
import { buildMazeCeiling } from './buildMazeCeiling';
import {
  buildFloorImperfectionMesh,
  buildSelectiveGraffitiMesh,
  buildWallImperfectionMesh,
} from './buildSurfaceImperfections';
import {
  buildChunkedLayerNode,
  createMazeChunkLayout,
} from './spatialChunking';
import {
  FACE_BOT,
  FACE_NEG_X,
  FACE_NEG_Z,
  FACE_POS_X,
  FACE_POS_Z,
  buildMergedBoxesWithCulling,
  buildOptimizedFloorGeometry,
} from './geometryOptimization';
import {
  DEFAULT_RENDER_QUALITY_PRESET,
  MAZE_MESH_PALETTE,
  shouldUseBumpMaps,
  shouldUseRoughnessMaps,
} from './renderConfig';
import {
  ENVIRONMENTAL_OBJECT_TYPES,
  SANDBOX_CATEGORY_IDS,
  isSandboxItemEnabled,
} from '../sandbox/sandboxConfig';

/**
 * Native 3D maze geometry builder for THE ABYSS Android.
 *
 * Consumes canonical `maze` (`maze.grid`) and builds:
 * - Continuous concrete floor slab with per-vertex wall-contact AO (`maze-floor`)
 * - Neighbor-face-culled merged concrete wall bodies (`maze-walls`)
 * - Merged precast concrete wall coping caps (`maze-wall-caps`)
 * - Separate architectural concrete ceiling group (`maze-ceiling-group`)
 *
 * Level 1 (13×13) renders in 6 total draw calls with zero internal shared wall
 * faces; larger mazes up to 51×51 partition cleanly via spatialChunking.js.
 */

export const FLOOR_THICKNESS = 0.25;
export const WALL_CAP_HEIGHT = 0.14;
export const WALL_CAP_SCALE = 0.94;

export { MAZE_MESH_PALETTE };

function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

function normalizeMergedFloorCutouts(hatchCutouts = [], grateCutouts = []) {
  const merged = [];
  const seenKeys = new Set();
  const appendList = (list) => {
    if (!Array.isArray(list)) return;
    for (let i = 0; i < list.length; i += 1) {
      const rect = list[i];
      if (!rect || typeof rect !== 'object') continue;
      const minX = Number(rect.minX);
      const maxX = Number(rect.maxX);
      const minZ = Number(rect.minZ);
      const maxZ = Number(rect.maxZ);
      if (
        !Number.isFinite(minX) ||
        !Number.isFinite(maxX) ||
        !Number.isFinite(minZ) ||
        !Number.isFinite(maxZ)
      ) {
        continue;
      }
      if (maxX - minX <= 1e-4 || maxZ - minZ <= 1e-4) {
        continue;
      }
      const key = `${minX.toFixed(4)}:${maxX.toFixed(4)}:${minZ.toFixed(4)}:${maxZ.toFixed(4)}`;
      if (seenKeys.has(key)) continue;
      seenKeys.add(key);
      merged.push({
        ...rect,
        minX,
        maxX,
        minZ,
        maxZ,
      });
    }
  };
  appendList(hatchCutouts);
  appendList(grateCutouts);
  return merged;
}

function buildMergedWallLayer(
  buckets,
  layerName,
  material,
  chunkLayout,
  options,
  shadowOptions = null
) {
  const chunkEntries = [];
  if (!chunkLayout.isChunked) {
    const geo = buildMergedBoxesWithCulling(buckets[0], options);
    if (geo) {
      chunkEntries.push({ chunkIndex: 0, geometry: geo });
    }
  } else {
    for (let cIdx = 0; cIdx < buckets.length; cIdx += 1) {
      if (buckets[cIdx].length === 0) continue;
      const geo = buildMergedBoxesWithCulling(buckets[cIdx], options);
      if (geo) {
        chunkEntries.push({ chunkIndex: cIdx, geometry: geo });
      }
    }
  }

  return buildChunkedLayerNode({
    layerName,
    chunkEntries,
    material,
    castShadow: shadowOptions ? Boolean(shadowOptions.castShadow) : true,
    receiveShadow: shadowOptions ? Boolean(shadowOptions.receiveShadow) : true,
    layout: chunkLayout,
  });
}

export function buildMazeMeshes(
  maze,
  {
    qualityPreset = DEFAULT_RENDER_QUALITY_PRESET,
    shaftCutouts = [],
    chunkLayout: externalChunkLayout = null,
  } = {}
) {
  const grid = maze?.grid;
  if (!Array.isArray(grid) || grid.length === 0) {
    return null;
  }

  const rows = grid.length;
  const cols = Array.isArray(grid[0]) ? grid[0].length : 0;
  if (cols === 0) {
    return null;
  }

  const topLeft = gridToWorld(0, 0, maze);
  const bottomRight = gridToWorld(rows - 1, cols - 1, maze);
  if (!topLeft || !bottomRight) {
    return null;
  }

  const root = new THREE.Group();
  root.name = 'maze-geometry-root';

  const surfaceSet = getMazeSurfaceTextureSet({ qualityPreset });
  const useDetailMaps = shouldUseSurfaceDetailMaps(qualityPreset);
  const useRoughnessMaps = shouldUseRoughnessMaps(qualityPreset);
  const useHeroBumpMaps = shouldUseBumpMaps(qualityPreset);
  const useLambert = !useDetailMaps;
  const chunkLayout = externalChunkLayout || createMazeChunkLayout(maze);

  const floorWidth = cols * CELL_SIZE;
  const floorDepth = rows * CELL_SIZE;
  const floorCenterX = (topLeft.x + bottomRight.x) * 0.5;
  const floorCenterZ = (topLeft.z + bottomRight.z) * 0.5;
  const floorHatchCutouts =
    Array.isArray(maze.floorHatchCutouts) && maze.floorHatchCutouts.length > 0
      ? maze.floorHatchCutouts
      : resolveFloorHatchCutouts(maze);
  const floorGrateCutouts = Array.isArray(maze.floorGrateCutouts)
    ? maze.floorGrateCutouts
    : resolveFloorGrateCutouts(maze);
  const mergedFloorCutouts = normalizeMergedFloorCutouts(
    floorHatchCutouts,
    floorGrateCutouts
  );
  const floorCutouts = [...shaftCutouts, ...mergedFloorCutouts];

  // -------------------------------------------------------------------------
  // 1. Continuous Textured Concrete Floor Slab (top flush at y = 0.0)
  // -------------------------------------------------------------------------
  const floorMat = createTieredMaterial(
    {
      color: MAZE_MESH_PALETTE.floor,
      map: surfaceSet.floor.map,
      roughnessMap: useRoughnessMaps ? surfaceSet.floor.roughnessMap : null,
      bumpMap: useHeroBumpMaps ? surfaceSet.floor.bumpMap : null,
      bumpScale: 0.048,
      roughness: 0.96,
      metalness: 0.015,
      vertexColors: true,
    },
    { useLambert }
  );

  const floorChunkEntries = [];
  if (!chunkLayout.isChunked) {
    const floorGeo = buildOptimizedFloorGeometry({
      width: floorWidth,
      depth: floorDepth,
      thickness: FLOOR_THICKNESS,
      segX: cols * 2,
      segZ: rows * 2,
      skipFaces: FACE_BOT,
      cutouts: mergedFloorCutouts,
      offsetX: floorCenterX,
      offsetZ: floorCenterZ,
    });
    applyFloorGeometrySurfaceDetails(
      floorGeo,
      maze,
      floorWidth,
      floorDepth,
      floorCenterX,
      floorCenterZ
    );
    floorChunkEntries.push({
      chunkIndex: 0,
      geometry: floorGeo,
      position: new THREE.Vector3(floorCenterX, -FLOOR_THICKNESS * 0.5, floorCenterZ),
    });
  } else {
    for (let i = 0; i < chunkLayout.chunks.length; i += 1) {
      const chunk = chunkLayout.chunks[i];
      let skipFaces = FACE_BOT;
      if (chunk.cx > 0) skipFaces |= FACE_NEG_X;
      if (chunk.cx < chunkLayout.chunkCols - 1) skipFaces |= FACE_POS_X;
      if (chunk.cz > 0) skipFaces |= FACE_NEG_Z;
      if (chunk.cz < chunkLayout.chunkRows - 1) skipFaces |= FACE_POS_Z;

      const chunkGeo = buildOptimizedFloorGeometry({
        width: chunk.width,
        depth: chunk.depth,
        thickness: FLOOR_THICKNESS,
        segX: chunk.cellCols * 2,
        segZ: chunk.cellRows * 2,
        skipFaces,
        cutouts: mergedFloorCutouts,
        offsetX: chunk.centerX,
        offsetZ: chunk.centerZ,
      });
      applyFloorGeometrySurfaceDetails(
        chunkGeo,
        maze,
        floorWidth,
        floorDepth,
        chunk.centerX,
        chunk.centerZ
      );
      floorChunkEntries.push({
        chunkIndex: chunk.index,
        geometry: chunkGeo,
        position: new THREE.Vector3(
          chunk.centerX,
          -FLOOR_THICKNESS * 0.5,
          chunk.centerZ
        ),
      });
    }
  }

  const floorMesh = buildChunkedLayerNode({
    layerName: 'maze-floor',
    chunkEntries: floorChunkEntries,
    material: floorMat,
    castShadow: false,
    receiveShadow: true,
    layout: chunkLayout,
  });
  if (floorMesh) {
    root.add(floorMesh);
  }

  // -------------------------------------------------------------------------
  // 2. Neighbor-Face-Culled Merged Concrete Walls & Precast Coping Caps
  // -------------------------------------------------------------------------
  const isWallAt = (r, c) =>
    r >= 0 && r < rows && c >= 0 && c < cols && grid[r][c] === CELL_TYPES.WALL;

  const bodyHeight = Math.max(0.5, WALL_HEIGHT - WALL_CAP_HEIGHT);
  const bodyCenterY = bodyHeight * 0.5;
  const capCenterY = bodyHeight + WALL_CAP_HEIGHT * 0.5;
  const capSpan = CELL_SIZE * WALL_CAP_SCALE;

  const wallBuckets = Array.from({ length: chunkLayout.totalChunks }, () => []);
  const capBuckets = Array.from({ length: chunkLayout.totalChunks }, () => []);

  let wallCount = 0;
  let pathCount = 0;
  let culledInternalWallFaces = 0;

  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1) {
      if (grid[r][c] !== CELL_TYPES.WALL) {
        pathCount += 1;
        continue;
      }

      const worldPos = gridToWorld(r, c, maze);
      if (!worldPos) continue;
      wallCount += 1;

      const { x, z } = worldPos;
      const chunkIdx = chunkLayout.getChunkIndex(x, z);

      // Cull bottom face (flush on floor) and every side face shared with an adjacent wall
      let wallCull = FACE_BOT;
      if (isWallAt(r - 1, c)) {
        wallCull |= FACE_NEG_Z;
        culledInternalWallFaces += 1;
      }
      if (isWallAt(r + 1, c)) {
        wallCull |= FACE_POS_Z;
        culledInternalWallFaces += 1;
      }
      if (isWallAt(r, c - 1)) {
        wallCull |= FACE_NEG_X;
        culledInternalWallFaces += 1;
      }
      if (isWallAt(r, c + 1)) {
        wallCull |= FACE_POS_X;
        culledInternalWallFaces += 1;
      }

      // Deterministic subtle per-column weathered concrete shade & chroma jitter
      const hashA = (((r * 73856093) ^ (c * 19349663)) >>> 0) / 4294967295;
      const hashB = (((r * 83492791) ^ (c * 2971215073)) >>> 0) / 4294967295;
      const wallTone = 0.89 + hashA * 0.16;
      const chromaShift = (hashB - 0.5) * 0.045;

      wallBuckets[chunkIdx].push({
        cx: x,
        cy: bodyCenterY,
        cz: z,
        sx: CELL_SIZE,
        sy: bodyHeight,
        sz: CELL_SIZE,
        cullFaces: wallCull,
        r: clamp(wallTone + chromaShift, 0.78, 1.12),
        g: clamp(wallTone + (hashB > 0.65 ? 0.012 : 0), 0.78, 1.12),
        b: clamp(wallTone - chromaShift * 0.6, 0.78, 1.12),
      });

      const capTone = 0.9 + hashA * 0.14;
      capBuckets[chunkIdx].push({
        cx: x,
        cy: capCenterY,
        cz: z,
        sx: capSpan,
        sy: WALL_CAP_HEIGHT,
        sz: capSpan,
        cullFaces: FACE_BOT,
        r: capTone,
        g: capTone,
        b: capTone,
      });
    }
  }

  let wallMat = null;
  let capMat = null;
  let wallNode = null;
  let capNode = null;

  if (wallCount > 0) {
    wallMat = createTieredMaterial(
      {
        color: MAZE_MESH_PALETTE.wallBody,
        map: surfaceSet.wall.map,
        roughnessMap: useRoughnessMaps ? surfaceSet.wall.roughnessMap : null,
        bumpMap: useHeroBumpMaps ? surfaceSet.wall.bumpMap : null,
        bumpScale: 0.056,
        roughness: 0.95,
        metalness: 0.015,
        vertexColors: true,
      },
      { useLambert }
    );

    capMat = createTieredMaterial(
      {
        color: MAZE_MESH_PALETTE.wallBevel,
        map: surfaceSet.cap.map,
        bumpMap: null,
        bumpScale: 0.032,
        roughness: 0.88,
        metalness: 0.03,
        vertexColors: true,
      },
      { useLambert }
    );

    wallNode = buildMergedWallLayer(
      wallBuckets,
      'maze-walls',
      wallMat,
      chunkLayout,
      {
        tileUnits: CELL_SIZE,
        worldTileUVs: false,
        fitVerticalUV: true,
        storeBoxBounds: false,
        includeVertexColors: true,
      }
    );

    capNode = buildMergedWallLayer(
      capBuckets,
      'maze-wall-caps',
      capMat,
      chunkLayout,
      {
        tileUnits: CELL_SIZE,
        worldTileUVs: false,
        fitVerticalUV: false,
        storeBoxBounds: false,
        includeVertexColors: true,
      },
      {
        castShadow: false,
        receiveShadow: false,
      }
    );

    if (wallNode) root.add(wallNode);
    if (capNode) root.add(capNode);
  }

  // -------------------------------------------------------------------------
  // 3. Separate Architectural Underground Concrete Ceiling Group
  // -------------------------------------------------------------------------
  const ceilingGroup = buildMazeCeiling(maze, {
    surfaceSet,
    qualityPreset,
    chunkLayout,
    shaftCutouts,
  });
  if (ceilingGroup) {
    root.add(ceilingGroup);
  }

  // -------------------------------------------------------------------------
  // 4. Prop #22 — Surface Imperfections & Selective Stenciled Graffiti Decals
  // -------------------------------------------------------------------------
  const imperfectionsEnabled =
    !maze?.sandboxConfig ||
    isSandboxItemEnabled(
      maze.sandboxConfig,
      SANDBOX_CATEGORY_IDS.ENVIRONMENTAL_OBJECTS,
      ENVIRONMENTAL_OBJECT_TYPES.SURFACE_IMPERFECTIONS_GRAFFITI
    );

  const floorImperfectionsMesh = imperfectionsEnabled
    ? buildFloorImperfectionMesh(maze, surfaceSet.floorDetailMaterial, {
        excludedCutouts: floorCutouts,
        chunkLayout,
      })
    : null;
  if (floorImperfectionsMesh) {
    root.add(floorImperfectionsMesh);
  }

  let wallImperfectionsMesh = null;
  let graffitiMesh = null;
  if (wallCount > 0 && imperfectionsEnabled) {
    wallImperfectionsMesh = buildWallImperfectionMesh(
      maze,
      surfaceSet.wallDetailMaterial,
      {
        bodyHeight,
        chunkLayout,
      }
    );
    if (wallImperfectionsMesh) {
      root.add(wallImperfectionsMesh);
    }

    graffitiMesh = buildSelectiveGraffitiMesh(maze, surfaceSet.graffitiMaterial, {
      bodyHeight,
      chunkLayout,
    });
    if (graffitiMesh) {
      root.add(graffitiMesh);
    }
  }

  root.userData = {
    mazeId: maze.id || null,
    rows,
    cols,
    wallCount,
    pathCount,
    culledInternalWallFaces,
    floorWidth,
    floorDepth,
    floorHatchCutouts,
    floorGrateCutouts,
    floorCutouts: mergedFloorCutouts,
    chunkLayout: {
      chunkCols: chunkLayout.chunkCols,
      chunkRows: chunkLayout.chunkRows,
      isChunked: chunkLayout.isChunked,
    },
    floorMesh,
    wallNode,
    capNode,
    ceilingGroup,
    floorImperfectionsMesh,
    wallImperfectionsMesh,
    graffitiMesh,
    ceilingImperfectionsMesh:
      ceilingGroup?.userData?.ceilingImperfectionsMesh || null,
    floorMat,
    wallMat,
    capMat,
    ceilingMat: ceilingGroup?.userData?.ceilingMat || null,
    beamMat: ceilingGroup?.userData?.beamMat || null,
    pillarMat: ceilingGroup?.userData?.pillarMat || null,
    pilasterCount: ceilingGroup?.userData?.pilasterCount || 0,
  };

  return root;
}

/**
 * Safely and idempotently disposes all non-shared geometries and materials
 * owned by a maze geometry group without disturbing shared texture pools.
 */
export function disposeMazeGroup(group) {
  if (!group) return false;

  const disposedGeometries = new Set();
  const disposedMaterials = new Set();

  group.traverse((node) => {
    if (
      node.geometry &&
      !isSharedResource(node.geometry) &&
      !disposedGeometries.has(node.geometry)
    ) {
      disposedGeometries.add(node.geometry);
      try {
        node.geometry.dispose?.();
      } catch {
        // Ignore already-disposed geometries during teardown.
      }
    }

    if (node.material) {
      const materials = Array.isArray(node.material)
        ? node.material
        : [node.material];
      for (let i = 0; i < materials.length; i += 1) {
        const mat = materials[i];
        if (mat && !isSharedResource(mat) && !disposedMaterials.has(mat)) {
          disposedMaterials.add(mat);
          disposeMaterialWithTierPeer(mat);
        }
      }
    }
  });

  if (group.parent) {
    group.parent.remove(group);
  }
  group.clear();

  if (group.userData && typeof group.userData === 'object') {
    group.userData.floorMesh = null;
    group.userData.wallNode = null;
    group.userData.capNode = null;
    group.userData.ceilingGroup = null;
    group.userData.floorImperfectionsMesh = null;
    group.userData.wallImperfectionsMesh = null;
    group.userData.graffitiMesh = null;
    group.userData.ceilingImperfectionsMesh = null;
    group.userData.floorMat = null;
    group.userData.wallMat = null;
    group.userData.capMat = null;
    group.userData.ceilingMat = null;
    group.userData.beamMat = null;
    group.userData.pillarMat = null;
  }

  return true;
}
