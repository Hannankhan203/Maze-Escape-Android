import * as THREE from 'three';
import { CELL_SIZE } from '../world/worldCoords';
import {
  FACE_NEG_X,
  FACE_NEG_Z,
  FACE_POS_X,
  FACE_POS_Z,
} from './geometryOptimization';

/**
 * Deterministic XZ spatial chunking utilities for THE ABYSS Android.
 *
 * Ported from reference/web-initial-3d-scene/src/game/three/spatialChunking.js.
 * Mazes <= 13×13 collapse to a single 1×1 chunk (zero splitting or extra draw
 * calls), while larger mazes up to 51×51 partition cleanly along canonical
 * CELL_SIZE grid boundaries for tight frustum culling.
 */

export const DEFAULT_SPATIAL_CHUNKING_CONFIG = Object.freeze({
  smallMazeMaxDim: 13,
  maxChunkCells: 9,
  minTrianglesToChunk: 900,
});

function splitCoordinateRanges(totalCells, chunkCount, origin, cellSize) {
  const ranges = [];
  for (let i = 0; i < chunkCount; i += 1) {
    const startCell = Math.floor((i * totalCells) / chunkCount);
    const endCell = Math.floor(((i + 1) * totalCells) / chunkCount);
    const min = origin + startCell * cellSize;
    const max = origin + endCell * cellSize;
    ranges.push({
      chunkCoord: i,
      startCell,
      endCell,
      cellCount: endCell - startCell,
      min,
      max,
      center: (min + max) * 0.5,
      size: (endCell - startCell) * cellSize,
    });
  }
  return ranges;
}

function findSplitBucket(value, splits, maxIndex) {
  for (let i = 0; i < splits.length; i += 1) {
    if (value < splits[i]) {
      return i;
    }
  }
  return maxIndex;
}

function sliceIntervalBySplits(minVal, maxVal, splits, eps = 1e-4) {
  const segments = [];
  let cursor = minVal;
  for (let i = 0; i < splits.length; i += 1) {
    const s = splits[i];
    if (s > cursor + eps && s < maxVal - eps) {
      segments.push([cursor, s]);
      cursor = s;
    }
  }
  if (maxVal - cursor > eps || segments.length === 0) {
    segments.push([cursor, maxVal]);
  }
  return segments;
}

export function createMazeChunkLayout(maze, options = {}) {
  const grid = maze?.grid;
  const rows = grid?.length || maze?.rows || 1;
  const cols = grid?.[0]?.length || maze?.cols || 1;

  const smallMazeMaxDim =
    options.smallMazeMaxDim ?? DEFAULT_SPATIAL_CHUNKING_CONFIG.smallMazeMaxDim;
  const maxChunkCells = Math.max(
    4,
    options.maxChunkCells ?? DEFAULT_SPATIAL_CHUNKING_CONFIG.maxChunkCells
  );
  const minTrianglesToChunk = Math.max(
    1,
    options.minTrianglesToChunk ??
      DEFAULT_SPATIAL_CHUNKING_CONFIG.minTrianglesToChunk
  );

  const maxChunksPerAxis =
    Number.isFinite(options.maxChunksPerAxis) && options.maxChunksPerAxis >= 1
      ? Math.floor(options.maxChunksPerAxis)
      : null;

  const isSmallMaze = rows <= smallMazeMaxDim && cols <= smallMazeMaxDim;
  let chunkCols = isSmallMaze ? 1 : Math.max(1, Math.ceil(cols / maxChunkCells));
  let chunkRows = isSmallMaze ? 1 : Math.max(1, Math.ceil(rows / maxChunkCells));
  if (!isSmallMaze && maxChunksPerAxis !== null) {
    chunkCols = Math.min(chunkCols, maxChunksPerAxis);
    chunkRows = Math.min(chunkRows, maxChunksPerAxis);
  }
  const totalChunks = chunkCols * chunkRows;
  const isChunked = totalChunks > 1;

  const originX = -(cols * CELL_SIZE) * 0.5;
  const originZ = -(rows * CELL_SIZE) * 0.5;
  const totalWidth = cols * CELL_SIZE;
  const totalDepth = rows * CELL_SIZE;

  const colRanges = splitCoordinateRanges(cols, chunkCols, originX, CELL_SIZE).map(
    (r) => ({
      cx: r.chunkCoord,
      startCol: r.startCell,
      endCol: r.endCell,
      cellCount: r.cellCount,
      minX: r.min,
      maxX: r.max,
      centerX: r.center,
      width: r.size,
    })
  );
  const rowRanges = splitCoordinateRanges(rows, chunkRows, originZ, CELL_SIZE).map(
    (r) => ({
      cz: r.chunkCoord,
      startRow: r.startCell,
      endRow: r.endCell,
      cellCount: r.cellCount,
      minZ: r.min,
      maxZ: r.max,
      centerZ: r.center,
      depth: r.size,
    })
  );

  const splitXs = colRanges.slice(0, -1).map((r) => r.maxX);
  const splitZs = rowRanges.slice(0, -1).map((r) => r.maxZ);

  const chunks = [];
  for (let cz = 0; cz < chunkRows; cz += 1) {
    const r = rowRanges[cz];
    for (let cx = 0; cx < chunkCols; cx += 1) {
      const c = colRanges[cx];
      chunks.push({
        index: cz * chunkCols + cx,
        cx,
        cz,
        startCol: c.startCol,
        endCol: c.endCol,
        cellCols: c.cellCount,
        startRow: r.startRow,
        endRow: r.endRow,
        cellRows: r.cellCount,
        minX: c.minX,
        maxX: c.maxX,
        minZ: r.minZ,
        maxZ: r.maxZ,
        centerX: c.centerX,
        centerZ: r.centerZ,
        width: c.width,
        depth: r.depth,
      });
    }
  }

  const getChunkCoords = (x, z) => {
    const cx = isChunked ? findSplitBucket(x, splitXs, chunkCols - 1) : 0;
    const cz = isChunked ? findSplitBucket(z, splitZs, chunkRows - 1) : 0;
    return {
      cx,
      cz,
      index: cz * chunkCols + cx,
    };
  };

  const getChunkIndex = (x, z) => {
    const cx = isChunked ? findSplitBucket(x, splitXs, chunkCols - 1) : 0;
    const cz = isChunked ? findSplitBucket(z, splitZs, chunkRows - 1) : 0;
    return cz * chunkCols + cx;
  };

  return {
    rows,
    cols,
    chunkCols,
    chunkRows,
    totalChunks,
    isChunked,
    smallMazeMaxDim,
    maxChunkCells,
    maxChunksPerAxis,
    minTrianglesToChunk,
    originX,
    originZ,
    totalWidth,
    totalDepth,
    colRanges,
    rowRanges,
    splitXs,
    splitZs,
    chunks,
    getChunkCoords,
    getChunkIndex,
  };
}

/**
 * Slices an axis-aligned box along spatial chunk boundaries while culling the
 * internal cut faces so chunked girders and slabs remain seamless.
 */
export function splitAxisAlignedBoxToChunks(box, layout) {
  if (!box || !layout || !layout.isChunked) {
    return [{ chunkIndex: 0, item: box }];
  }

  const minX = box.cx - box.sx * 0.5;
  const maxX = box.cx + box.sx * 0.5;
  const minZ = box.cz - box.sz * 0.5;
  const maxZ = box.cz + box.sz * 0.5;

  const xSegs = sliceIntervalBySplits(minX, maxX, layout.splitXs);
  const zSegs = sliceIntervalBySplits(minZ, maxZ, layout.splitZs);

  if (xSegs.length === 1 && zSegs.length === 1) {
    return [{ chunkIndex: layout.getChunkIndex(box.cx, box.cz), item: box }];
  }

  const out = [];
  const baseCull = box.cullFaces || 0;
  for (let zi = 0; zi < zSegs.length; zi += 1) {
    const [z0, z1] = zSegs[zi];
    const cz = (z0 + z1) * 0.5;
    const sz = z1 - z0;
    for (let xi = 0; xi < xSegs.length; xi += 1) {
      const [x0, x1] = xSegs[xi];
      const cx = (x0 + x1) * 0.5;
      const sx = x1 - x0;
      if (sx <= 1e-5 || sz <= 1e-5) continue;

      let pieceCull = baseCull;
      if (xi > 0) pieceCull |= FACE_NEG_X;
      if (xi < xSegs.length - 1) pieceCull |= FACE_POS_X;
      if (zi > 0) pieceCull |= FACE_NEG_Z;
      if (zi < zSegs.length - 1) pieceCull |= FACE_POS_Z;

      out.push({
        chunkIndex: layout.getChunkIndex(cx, cz),
        item: {
          ...box,
          cx,
          cz,
          sx,
          sz,
          cullFaces: pieceCull,
        },
      });
    }
  }

  return out.length > 0
    ? out
    : [{ chunkIndex: layout.getChunkIndex(box.cx, box.cz), item: box }];
}

export function shouldChunkLayer({
  layout,
  triangleCount = 0,
  occupiedChunks = 0,
  minTrianglesForSpatialChunk = 90,
  minTrianglesWhenSpatiallyExtensive = 24,
  minTrianglesPerAddedDrawCall = 20,
  forceWhenMultiChunk = false,
} = {}) {
  if (!layout?.isChunked || occupiedChunks <= 1) {
    return false;
  }
  if (forceWhenMultiChunk) {
    return true;
  }
  if (triangleCount >= minTrianglesForSpatialChunk) {
    return true;
  }
  const addedDrawCalls = occupiedChunks - 1;
  return (
    triangleCount >= minTrianglesWhenSpatiallyExtensive &&
    addedDrawCalls > 0 &&
    triangleCount / addedDrawCalls >= minTrianglesPerAddedDrawCall
  );
}

/**
 * Builds either a single `THREE.Mesh` (when unchunked or 1 chunk) or a
 * `THREE.Group` of spatially chunked child meshes sharing `material` with
 * tight bounding spheres and frustum culling enabled.
 */
export function buildChunkedLayerNode({
  layerName,
  chunkEntries = [],
  material,
  castShadow = false,
  receiveShadow = false,
  frustumCulled = true,
  layout,
} = {}) {
  const validEntries = chunkEntries.filter((entry) => entry && entry.geometry);
  if (validEntries.length === 0) {
    return null;
  }

  if (!layout?.isChunked || validEntries.length === 1) {
    const entry = validEntries[0];
    entry.geometry.computeBoundingBox();
    entry.geometry.computeBoundingSphere();
    const mesh = new THREE.Mesh(entry.geometry, material);
    mesh.name = layerName;
    if (entry.position) {
      mesh.position.copy(entry.position);
    }
    mesh.castShadow = Boolean(castShadow);
    mesh.receiveShadow = Boolean(receiveShadow);
    mesh.frustumCulled = Boolean(frustumCulled);
    mesh.userData = {
      layerName,
      isSpatialChunk: false,
    };
    return mesh;
  }

  const group = new THREE.Group();
  group.name = layerName;
  group.userData = {
    isSpatialChunkGroup: true,
    layerName,
    chunkCols: layout.chunkCols,
    chunkRows: layout.chunkRows,
    chunkCount: validEntries.length,
  };

  for (let i = 0; i < validEntries.length; i += 1) {
    const entry = validEntries[i];
    const chunkMeta = layout.chunks[entry.chunkIndex] || {
      index: entry.chunkIndex,
      cx: i,
      cz: 0,
      minX: null,
      maxX: null,
      minZ: null,
      maxZ: null,
    };
    entry.geometry.computeBoundingBox();
    entry.geometry.computeBoundingSphere();

    const mesh = new THREE.Mesh(entry.geometry, material);
    mesh.name = `${layerName}-chunk-${chunkMeta.cx}-${chunkMeta.cz}`;
    if (entry.position) {
      mesh.position.copy(entry.position);
    }
    mesh.castShadow = Boolean(castShadow);
    mesh.receiveShadow = Boolean(receiveShadow);
    mesh.frustumCulled = Boolean(frustumCulled);
    mesh.userData = {
      isSpatialChunk: true,
      layerName,
      chunkIndex: chunkMeta.index,
      chunkX: chunkMeta.cx,
      chunkZ: chunkMeta.cz,
      chunkBounds: {
        minX: chunkMeta.minX,
        maxX: chunkMeta.maxX,
        minZ: chunkMeta.minZ,
        maxZ: chunkMeta.maxZ,
      },
    };
    group.add(mesh);
  }

  return group;
}

export function getLayerMeshes(target) {
  if (!target) return [];
  if (target.isMesh || target.isInstancedMesh) {
    return [target];
  }
  const meshes = [];
  if (typeof target.traverse === 'function') {
    target.traverse((node) => {
      if (node !== target && (node.isMesh || node.isInstancedMesh)) {
        meshes.push(node);
      }
    });
  } else if (Array.isArray(target.children)) {
    for (let i = 0; i < target.children.length; i += 1) {
      const child = target.children[i];
      if (child.isMesh || child.isInstancedMesh) {
        meshes.push(child);
      }
    }
  }
  return meshes;
}

/**
 * Partitions an array of world-positioned items into per-chunk buckets using
 * a `(item) => ({ x, z })` coordinate accessor.
 */
export function bucketItemsByChunk(items, getCoords, layout) {
  if (!Array.isArray(items) || items.length === 0) {
    return {
      buckets: [[]],
      occupiedChunks: 0,
    };
  }

  const totalChunks = layout?.isChunked ? layout.totalChunks : 1;
  const buckets = Array.from({ length: totalChunks }, () => []);
  let occupiedChunks = 0;

  for (let i = 0; i < items.length; i += 1) {
    const item = items[i];
    const coords = getCoords(item);
    const cIdx = layout?.isChunked
      ? layout.getChunkIndex(coords.x, coords.z)
      : 0;
    if (buckets[cIdx].length === 0) {
      occupiedChunks += 1;
    }
    buckets[cIdx].push({ item, itemIndex: i });
  }

  return {
    buckets,
    occupiedChunks,
  };
}

/**
 * Builds either a single `THREE.InstancedMesh` (for small mazes <= 13x13) or a
 * `THREE.Group` of chunked `InstancedMesh` nodes with tight world bounding
 * boxes/spheres and optional per-item instance target lookups for flicker updates.
 */
export function buildChunkedInstancedLayerNode({
  layerName,
  items = [],
  geometry,
  material,
  getCoords,
  applyInstance,
  layout,
  castShadow = false,
  receiveShadow = false,
  frustumCulled = true,
  trackColors = false,
  minItemsToChunk = 6,
} = {}) {
  if (!Array.isArray(items) || items.length === 0 || !geometry || !material) {
    return {
      node: null,
      meshes: [],
      itemTargets: [],
    };
  }

  const { buckets, occupiedChunks } = bucketItemsByChunk(items, getCoords, layout);
  const useChunks =
    Boolean(layout?.isChunked) &&
    occupiedChunks > 1 &&
    items.length >= minItemsToChunk;

  const itemTargets = new Array(items.length);
  const meshes = [];
  const tempMatrix = new THREE.Matrix4();
  const tempColor = new THREE.Color();

  const buildSingleInstancedMesh = (entries, meshName, chunkMeta = null) => {
    const mesh = new THREE.InstancedMesh(geometry, material, entries.length);
    mesh.name = meshName;
    mesh.castShadow = Boolean(castShadow);
    mesh.receiveShadow = Boolean(receiveShadow);
    mesh.frustumCulled = Boolean(frustumCulled);

    for (let i = 0; i < entries.length; i += 1) {
      const { item, itemIndex } = entries[i];
      tempMatrix.identity();
      tempColor.setHex(0xffffff);
      applyInstance(item, i, mesh, tempMatrix, tempColor);
      mesh.setMatrixAt(i, tempMatrix);
      if (trackColors) {
        mesh.setColorAt(i, tempColor);
      }
      itemTargets[itemIndex] = {
        mesh,
        instanceIndex: i,
      };
    }

    mesh.instanceMatrix.needsUpdate = true;
    if (trackColors && mesh.instanceColor) {
      mesh.instanceColor.needsUpdate = true;
    }
    mesh.computeBoundingBox();
    mesh.computeBoundingSphere();

    mesh.userData = chunkMeta
      ? {
          isSpatialChunk: true,
          layerName,
          chunkIndex: chunkMeta.index,
          chunkX: chunkMeta.cx,
          chunkZ: chunkMeta.cz,
        }
      : {
          isSpatialChunk: false,
          layerName,
        };

    meshes.push(mesh);
    return mesh;
  };

  if (!useChunks) {
    const flatEntries = items.map((item, itemIndex) => ({ item, itemIndex }));
    const mesh = buildSingleInstancedMesh(flatEntries, layerName, null);
    return {
      node: mesh,
      meshes,
      itemTargets,
    };
  }

  const group = new THREE.Group();
  group.name = layerName;
  group.userData = {
    isSpatialChunkGroup: true,
    layerName,
    chunkCols: layout.chunkCols,
    chunkRows: layout.chunkRows,
    chunkCount: occupiedChunks,
  };

  for (let cIdx = 0; cIdx < buckets.length; cIdx += 1) {
    const entries = buckets[cIdx];
    if (entries.length === 0) continue;
    const chunkMeta = layout.chunks[cIdx] || { index: cIdx, cx: cIdx, cz: 0 };
    const mesh = buildSingleInstancedMesh(
      entries,
      `${layerName}-chunk-${chunkMeta.cx}-${chunkMeta.cz}`,
      chunkMeta
    );
    group.add(mesh);
  }

  return {
    node: group,
    meshes,
    itemTargets,
  };
}
