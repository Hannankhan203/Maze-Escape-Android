import * as THREE from 'three';
import { CELL_TYPES } from '../generation/mazeConfig';
import { CELL_SIZE, gridToWorld } from '../world/worldCoords';
import {
  getMazeSurfaceTextureSet,
  shouldUseSurfaceDetailMaps,
} from './mazeSurfaceTextures';
import {
  buildChunkedLayerNode,
  createMazeChunkLayout,
  shouldChunkLayer,
  splitAxisAlignedBoxToChunks,
} from './spatialChunking';
import {
  FACE_BOT,
  FACE_NEG_X,
  FACE_NEG_Z,
  FACE_POS_X,
  FACE_POS_Z,
  FACE_TOP,
  buildMergedBoxesWithCulling,
  countKeptBoxTriangles,
} from './geometryOptimization';
import {
  DEFAULT_RENDER_QUALITY_PRESET,
  shouldUseRoughnessMaps,
} from './renderConfig';
import { createTieredMaterial } from './sharedResources';
import { subtractCutoutRectsFromBoxes } from './buildElevatorScenery';
import { buildCeilingImperfectionMesh } from './buildSurfaceImperfections';
import {
  ENVIRONMENTAL_OBJECT_TYPES,
  SANDBOX_CATEGORY_IDS,
  isSandboxItemEnabled,
} from '../sandbox/sandboxConfig';

/**
 * Architectural underground concrete ceiling builder for THE ABYSS Android.
 *
 * Ported from reference/web-initial-3d-scene/src/game/three/buildMazeCeiling.js,
 * strictly focused on the enclosed concrete roof deck, perimeter spandrels,
 * coffered girders & transverse ribs, and wall-engaged structural pilasters
 * (no optional vents, lighting fixtures, electrical runs, decals, or shaft cutouts).
 */

export const MAZE_CEILING_CONFIG = Object.freeze({
  soffitY: 3.6,
  slabThickness: 0.82,
  parapetHeight: 0.24,
  eaveOverhang: 1.15,
  spandrelBottomY: 2.94,
  beamBottomY: 3.04,
  beamWidth: 0.78,
  ribBottomY: 3.38,
  ribWidth: 0.42,
  pilasterPlinthHeight: 0.22,
  pilasterShaftTopY: 2.79,
  pilasterCapitalTopY: 3.05,
  pilasterProtrusion: 0.04,
});

export const MAZE_CEILING_PALETTE = Object.freeze({
  deck: 0x26354b, // Heavy cast concrete ceiling soffit
  beam: 0x2c3d56, // Reinforced structural concrete girders & ribs
  pillar: 0x31435e, // Wall-engaged concrete pilasters & capitals
});

function buildMergedBoxesGeometry(
  boxes,
  tileUnits = CELL_SIZE * 2,
  storeBoxBounds = false
) {
  return buildMergedBoxesWithCulling(boxes, {
    tileUnits,
    worldTileUVs: true,
    storeBoxBounds: Boolean(storeBoxBounds),
    includeVertexColors: true,
  });
}

function buildCeilingBoxLayer(
  boxes,
  layerName,
  material,
  chunkLayout,
  forceMultiChunk = false,
  castShadow = false,
  storeBoxBounds = false
) {
  if (!boxes || boxes.length === 0) return null;

  const buckets = chunkLayout.isChunked
    ? Array.from({ length: chunkLayout.totalChunks }, () => [])
    : null;
  let occupiedChunks = 0;

  if (buckets) {
    for (let i = 0; i < boxes.length; i += 1) {
      const pieces = splitAxisAlignedBoxToChunks(boxes[i], chunkLayout);
      for (let j = 0; j < pieces.length; j += 1) {
        const piece = pieces[j];
        if (buckets[piece.chunkIndex].length === 0) {
          occupiedChunks += 1;
        }
        buckets[piece.chunkIndex].push(piece.item);
      }
    }
  }

  const useChunks = shouldChunkLayer({
    layout: chunkLayout,
    triangleCount: countKeptBoxTriangles(boxes),
    occupiedChunks,
    forceWhenMultiChunk: forceMultiChunk,
  });

  const chunkEntries = [];
  if (useChunks) {
    for (let cIdx = 0; cIdx < buckets.length; cIdx += 1) {
      if (buckets[cIdx].length === 0) continue;
      const geo = buildMergedBoxesGeometry(
        buckets[cIdx],
        CELL_SIZE * 2,
        storeBoxBounds
      );
      if (geo) {
        chunkEntries.push({ chunkIndex: cIdx, geometry: geo });
      }
    }
  } else {
    const geo = buildMergedBoxesGeometry(boxes, CELL_SIZE * 2, storeBoxBounds);
    if (geo) {
      chunkEntries.push({ chunkIndex: 0, geometry: geo });
    }
  }

  return buildChunkedLayerNode({
    layerName,
    chunkEntries,
    material,
    castShadow: Boolean(castShadow),
    receiveShadow: true,
    layout: useChunks ? chunkLayout : { ...chunkLayout, isChunked: false },
  });
}

/**
 * Builds the enclosed underground concrete ceiling group separated from walls
 * and floors so later lighting/atmosphere phases can adjust it independently.
 */
export function buildMazeCeiling(
  maze,
  {
    surfaceSet = null,
    qualityPreset = DEFAULT_RENDER_QUALITY_PRESET,
    chunkLayout: providedChunkLayout = null,
    shaftCutouts = [],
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

  const resolvedSurfaceSet =
    surfaceSet || getMazeSurfaceTextureSet({ qualityPreset });
  const useDetailMaps = shouldUseSurfaceDetailMaps(qualityPreset);
  const useRoughnessMaps = shouldUseRoughnessMaps(qualityPreset);
  const chunkLayout = providedChunkLayout || createMazeChunkLayout(maze);

  const floorWidth = cols * CELL_SIZE;
  const floorDepth = rows * CELL_SIZE;
  const centerX = (topLeft.x + bottomRight.x) * 0.5;
  const centerZ = (topLeft.z + bottomRight.z) * 0.5;
  const halfW = floorWidth * 0.5;
  const halfD = floorDepth * 0.5;

  const cfg = MAZE_CEILING_CONFIG;
  const ceilingGroup = new THREE.Group();
  ceilingGroup.name = 'maze-ceiling-group';

  // -------------------------------------------------------------------------
  // 1. Concrete Roof Slab & Perimeter Spandrel Enclosure (seals wall-to-soffit)
  // -------------------------------------------------------------------------
  const deckBoxes = [];
  const roofWidth = floorWidth + cfg.eaveOverhang * 2;
  const roofDepth = floorDepth + cfg.eaveOverhang * 2;

  // Main overhead concrete roof slab (top never visible from inside -> cull FACE_TOP)
  // Cleanly split around any vertical elevator shaft cutouts at start/exit.
  const mainDeckPieces = subtractCutoutRectsFromBoxes(
    [
      {
        cx: centerX,
        cy: cfg.soffitY + cfg.slabThickness * 0.5,
        cz: centerZ,
        sx: roofWidth,
        sy: cfg.slabThickness,
        sz: roofDepth,
        shade: 0.98,
        cullFaces: FACE_TOP,
      },
    ],
    shaftCutouts,
    0.01
  );
  for (let i = 0; i < mainDeckPieces.length; i += 1) {
    deckBoxes.push(mainDeckPieces[i]);
  }

  // Perimeter spandrel sealing walls (y = 2.94 .. 3.60) resting flush over outer walls
  const spandrelH = cfg.soffitY - cfg.spandrelBottomY;
  const spandrelCy = cfg.spandrelBottomY + spandrelH * 0.5;
  const spandrelThick = cfg.eaveOverhang + 0.35;
  const spandrelCenterOffsetX = halfW + (cfg.eaveOverhang - 0.35) * 0.5;
  const spandrelCenterOffsetZ = halfD + (cfg.eaveOverhang - 0.35) * 0.5;
  const sideSpanZ = floorDepth - 0.7;

  deckBoxes.push(
    {
      cx: centerX,
      cy: spandrelCy,
      cz: centerZ - spandrelCenterOffsetZ,
      sx: roofWidth,
      sy: spandrelH,
      sz: spandrelThick,
      shade: 0.92,
      cullFaces: FACE_TOP | FACE_NEG_Z,
    },
    {
      cx: centerX,
      cy: spandrelCy,
      cz: centerZ + spandrelCenterOffsetZ,
      sx: roofWidth,
      sy: spandrelH,
      sz: spandrelThick,
      shade: 0.92,
      cullFaces: FACE_TOP | FACE_POS_Z,
    },
    {
      cx: centerX - spandrelCenterOffsetX,
      cy: spandrelCy,
      cz: centerZ,
      sx: spandrelThick,
      sy: spandrelH,
      sz: sideSpanZ,
      shade: 0.9,
      cullFaces: FACE_TOP | FACE_NEG_X | FACE_POS_Z | FACE_NEG_Z,
    },
    {
      cx: centerX + spandrelCenterOffsetX,
      cy: spandrelCy,
      cz: centerZ,
      sx: spandrelThick,
      sy: spandrelH,
      sz: sideSpanZ,
      shade: 0.9,
      cullFaces: FACE_TOP | FACE_POS_X | FACE_POS_Z | FACE_NEG_Z,
    }
  );

  const useLambert = !useDetailMaps;
  const ceilingMat = createTieredMaterial(
    {
      color: MAZE_CEILING_PALETTE.deck,
      map: resolvedSurfaceSet.ceiling.map,
      roughnessMap: useRoughnessMaps ? resolvedSurfaceSet.ceiling.roughnessMap : null,
      bumpMap: null,
      roughness: 0.95,
      metalness: 0.015,
      vertexColors: true,
    },
    { useLambert }
  );

  const deckMesh = buildCeilingBoxLayer(
    deckBoxes,
    'maze-ceiling-deck',
    ceilingMat,
    chunkLayout,
    true
  );
  if (deckMesh) {
    ceilingGroup.add(deckMesh);
  }

  // -------------------------------------------------------------------------
  // 2. Coffered Concrete Girders, Secondary Transverse Ribs & Drop Flanges
  // -------------------------------------------------------------------------
  const beamBoxes = [];
  const beamH = cfg.soffitY - cfg.beamBottomY;
  const beamCy = cfg.beamBottomY + beamH * 0.5;
  const innerSpanX = floorWidth - 0.7;
  const innerSpanZ = floorDepth - 0.7;

  const evenRowZs = [];
  for (let r = 2; r <= rows - 3; r += 2) {
    const wp = gridToWorld(r, 0, maze);
    if (wp) evenRowZs.push(wp.z);
  }

  const evenColXs = [];
  for (let c = 2; c <= cols - 3; c += 2) {
    const wp = gridToWorld(0, c, maze);
    if (wp) evenColXs.push(wp.x);
  }

  // Continuous X-axis primary girders along structural even rows
  for (let i = 0; i < evenRowZs.length; i += 1) {
    beamBoxes.push({
      cx: centerX,
      cy: beamCy,
      cz: evenRowZs[i],
      sx: innerSpanX,
      sy: beamH,
      sz: cfg.beamWidth,
      shade: 0.97,
      cullFaces: FACE_TOP | FACE_POS_X | FACE_NEG_X,
    });
  }

  // Non-overlapping Z-axis primary girder segments between X-girders
  const zBoundaries = [centerZ - innerSpanZ * 0.5];
  for (let i = 0; i < evenRowZs.length; i += 1) {
    zBoundaries.push(evenRowZs[i] - cfg.beamWidth * 0.5);
    zBoundaries.push(evenRowZs[i] + cfg.beamWidth * 0.5);
  }
  zBoundaries.push(centerZ + innerSpanZ * 0.5);

  for (let cIdx = 0; cIdx < evenColXs.length; cIdx += 1) {
    const gx = evenColXs[cIdx];
    for (let s = 0; s < zBoundaries.length; s += 2) {
      const zA = zBoundaries[s];
      const zB = zBoundaries[s + 1];
      const segLen = zB - zA;
      if (segLen <= 0.05) continue;
      beamBoxes.push({
        cx: gx,
        cy: beamCy,
        cz: (zA + zB) * 0.5,
        sx: cfg.beamWidth,
        sy: beamH,
        sz: segLen,
        shade: 0.95,
        cullFaces: FACE_TOP | FACE_POS_Z | FACE_NEG_Z,
      });
    }
  }

  // Secondary recessed coffer ribs spanning bays along odd grid lines
  const ribH = cfg.soffitY - cfg.ribBottomY;
  const ribCy = cfg.ribBottomY + ribH * 0.5;
  const xBoundaries = [centerX - innerSpanX * 0.5];
  for (let i = 0; i < evenColXs.length; i += 1) {
    xBoundaries.push(evenColXs[i] - cfg.beamWidth * 0.5);
    xBoundaries.push(evenColXs[i] + cfg.beamWidth * 0.5);
  }
  xBoundaries.push(centerX + innerSpanX * 0.5);

  for (let r = 1; r <= rows - 2; r += 2) {
    const wp = gridToWorld(r, 0, maze);
    if (!wp) continue;
    for (let s = 0; s < xBoundaries.length; s += 2) {
      const xA = xBoundaries[s];
      const xB = xBoundaries[s + 1];
      const segLen = xB - xA;
      if (segLen <= 0.05) continue;
      const ribPieces = subtractCutoutRectsFromBoxes(
        [
          {
            cx: (xA + xB) * 0.5,
            cy: ribCy,
            cz: wp.z,
            sx: segLen,
            sy: ribH,
            sz: cfg.ribWidth,
            shade: 0.99,
            cullFaces: FACE_TOP | FACE_POS_X | FACE_NEG_X,
          },
        ],
        shaftCutouts,
        0.04
      );
      for (let k = 0; k < ribPieces.length; k += 1) {
        beamBoxes.push(ribPieces[k]);
      }
    }
  }

  // Shallow shear drop flanges nestled around girder intersections above wall piers
  const dropH = 0.24;
  const dropCy = cfg.soffitY - dropH * 0.5;
  const dropOff = cfg.beamWidth * 0.5 + 0.22;
  for (let r = 2; r <= rows - 3; r += 2) {
    for (let c = 2; c <= cols - 3; c += 2) {
      if (grid[r][c] !== CELL_TYPES.WALL) continue;
      const wp = gridToWorld(r, c, maze);
      if (!wp) continue;
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          beamBoxes.push({
            cx: wp.x + sx * dropOff,
            cy: dropCy,
            cz: wp.z + sz * dropOff,
            sx: 0.44,
            sy: dropH,
            sz: 0.44,
            shade: 0.91,
            cullFaces:
              FACE_TOP |
              (sx > 0 ? FACE_NEG_X : FACE_POS_X) |
              (sz > 0 ? FACE_NEG_Z : FACE_POS_Z),
          });
        }
      }
    }
  }

  const beamMat = createTieredMaterial(
    {
      color: MAZE_CEILING_PALETTE.beam,
      map: resolvedSurfaceSet.ceiling.map,
      roughnessMap: useRoughnessMaps ? resolvedSurfaceSet.ceiling.roughnessMap : null,
      bumpMap: null,
      roughness: 0.95,
      metalness: 0.02,
      vertexColors: true,
    },
    { useLambert }
  );

  const beamsMesh = buildCeilingBoxLayer(
    beamBoxes,
    'maze-ceiling-beams',
    beamMat,
    chunkLayout,
    false,
    false,
    true
  );
  if (beamsMesh) {
    ceilingGroup.add(beamsMesh);
  }

  // -------------------------------------------------------------------------
  // 3. Wall-Engaged Structural Pilasters (Plinth, Shaft & Corbel Capital)
  // -------------------------------------------------------------------------
  const pillarBoxes = [];
  const isPathAt = (r, c) =>
    r >= 0 && r < rows && c >= 0 && c < cols && grid[r][c] === CELL_TYPES.PATH;
  const isWallAt = (r, c) =>
    r >= 0 && r < rows && c >= 0 && c < cols && grid[r][c] === CELL_TYPES.WALL;

  const shaftH = cfg.pilasterShaftTopY - cfg.pilasterPlinthHeight;
  const shaftCy = cfg.pilasterPlinthHeight + shaftH * 0.5;
  const plinthCy = cfg.pilasterPlinthHeight * 0.5;
  const capH = cfg.pilasterCapitalTopY - cfg.pilasterShaftTopY;
  const capCy = cfg.pilasterShaftTopY + capH * 0.5;

  const cornerOffset = CELL_SIZE * 0.5 - 0.24 + cfg.pilasterProtrusion;
  const cornerOffPlinth = CELL_SIZE * 0.5 - 0.25 + cfg.pilasterProtrusion * 1.5;
  const cornerOffCap = CELL_SIZE * 0.5 - 0.24 + 0.12;

  let pilasterCount = 0;
  for (let r = 0; r < rows; r += 2) {
    for (let c = 0; c < cols; c += 2) {
      if (grid[r][c] !== CELL_TYPES.WALL) continue;
      const wp = gridToWorld(r, c, maze);
      if (!wp) continue;

      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          const exposed =
            isPathAt(r + sz, c) || isPathAt(r, c + sx) || isPathAt(r + sz, c + sx);
          if (!exposed) continue;

          pilasterCount += 1;
          const wallSideCull =
            (isWallAt(r + sz, c) ? (sx > 0 ? FACE_NEG_X : FACE_POS_X) : 0) |
            (isWallAt(r, c + sx) ? (sz > 0 ? FACE_NEG_Z : FACE_POS_Z) : 0);

          // Grounded stepped plinth foot (y = 0 .. 0.22m)
          pillarBoxes.push({
            cx: wp.x + sx * cornerOffPlinth,
            cy: plinthCy,
            cz: wp.z + sz * cornerOffPlinth,
            sx: 0.54,
            sy: cfg.pilasterPlinthHeight,
            sz: 0.54,
            shade: 0.88,
            cullFaces: FACE_BOT | wallSideCull,
          });
          // Reinforced concrete corner shaft (y = 0.22 .. 2.79m)
          pillarBoxes.push({
            cx: wp.x + sx * cornerOffset,
            cy: shaftCy,
            cz: wp.z + sz * cornerOffset,
            sx: 0.48,
            sy: shaftH,
            sz: 0.48,
            shade: 0.96,
            cullFaces: FACE_TOP | FACE_BOT | wallSideCull,
          });
          // Flared concrete corbel capital supporting girders (y = 2.79 .. 3.05m)
          pillarBoxes.push({
            cx: wp.x + sx * cornerOffCap,
            cy: capCy,
            cz: wp.z + sz * cornerOffCap,
            sx: 0.66,
            sy: capH,
            sz: 0.66,
            shade: 0.92,
            cullFaces: wallSideCull,
          });
        }
      }
    }
  }

  const pillarMat = createTieredMaterial(
    {
      color: MAZE_CEILING_PALETTE.pillar,
      map: resolvedSurfaceSet.ceiling.map,
      roughnessMap: useRoughnessMaps ? resolvedSurfaceSet.ceiling.roughnessMap : null,
      bumpMap: null,
      roughness: 0.94,
      metalness: 0.02,
      vertexColors: true,
    },
    { useLambert }
  );

  const pillarsMesh = buildCeilingBoxLayer(
    pillarBoxes,
    'maze-ceiling-pillars',
    pillarMat,
    chunkLayout,
    false,
    false
  );
  if (pillarsMesh) {
    ceilingGroup.add(pillarsMesh);
  }

  const imperfectionsEnabled =
    !maze?.sandboxConfig ||
    isSandboxItemEnabled(
      maze.sandboxConfig,
      SANDBOX_CATEGORY_IDS.ENVIRONMENTAL_OBJECTS,
      ENVIRONMENTAL_OBJECT_TYPES.SURFACE_IMPERFECTIONS_GRAFFITI
    );

  const ceilingImperfectionsMesh = imperfectionsEnabled
    ? buildCeilingImperfectionMesh(maze, resolvedSurfaceSet.wallDetailMaterial, {
        soffitY: cfg.soffitY,
        excludedCutouts: shaftCutouts,
        chunkLayout,
      })
    : null;
  if (ceilingImperfectionsMesh) {
    ceilingGroup.add(ceilingImperfectionsMesh);
  }

  ceilingGroup.userData = {
    isMazeCeiling: true,
    soffitY: cfg.soffitY,
    slabTopY: cfg.soffitY + cfg.slabThickness,
    beamBottomY: cfg.beamBottomY,
    spandrelBottomY: cfg.spandrelBottomY,
    deckMesh,
    beamsMesh,
    pillarsMesh,
    ceilingImperfectionsMesh,
    ceilingMat,
    beamMat,
    pillarMat,
    pilasterCount,
  };

  return ceilingGroup;
}
