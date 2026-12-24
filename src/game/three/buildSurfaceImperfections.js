import * as THREE from 'three';
import { createRng } from '../../utils/rng';
import { CELL_TYPES } from '../generation/mazeConfig';
import { PROP_PLACEMENT_SPECS } from '../generation/environmentalPropPlacement';
import { CELL_SIZE, WALL_HEIGHT, gridToWorld } from '../world/worldCoords';
import {
  FLOOR_DETAIL_ATLAS_UVS,
  GRAFFITI_ATLAS_UVS,
  WALL_DETAIL_ATLAS_UVS,
  normalizeWeatherSeed,
} from './mazeSurfaceTextures';
import { ELEVATOR_OUTER_BOUND } from './buildElevatorScenery';
import { MAZE_CEILING_CONFIG } from './mazeCeilingConfig';
import {
  buildChunkedLayerNode,
  createMazeChunkLayout,
  getLayerMeshes,
  shouldChunkLayer,
} from './spatialChunking';

/**
 * Prop #22 — Surface Imperfections and Graffiti for THE ABYSS Android.
 *
 * Implements the four non-colliding, spatially chunked concrete decal layers
 * ported from the authoritative web reference and calibrated to Android's
 * 3.0m wall height, coffered concrete ceiling bays/ribs, wall pilasters,
 * elevator threshold ramps/cutouts, and P01–P05 architectural fixtures:
 * - `maze-walls-graffiti`: selective stenciled facility markings & worn graffiti
 *   (9-variant 3x3 atlas, Manhattan spacing >= 4, shuffled non-repeating bag)
 * - `maze-walls-imperfections`: 16-variant 4x4 concrete cracks, aggregate spalls,
 *   mortar repairs, peeling dado paint, scrapes, anchor scars, rust bleed,
 *   efflorescence, hazard trim, utility IDs, honeycombs, crazing, scorch, coping traces
 * - `maze-floor-imperfections`: 16-variant 4x4 floor wear, fractures, boot scuffs,
 *   crate scrapes, edge grit, dried oil/rust/mineral rings, safety lines, bay IDs
 * - `maze-ceiling-imperfections`: ceiling-appropriate concrete soffit defects
 *   (reusing wallDetailMaterial cleanly inside open coffer bays)
 */

const DEFAULT_WALL_BODY_HEIGHT = Math.max(0.5, WALL_HEIGHT - 0.14);
const PILASTER_CLEAR_HALF_SPAN = 1.48;
const WALL_END_CLEAR_HALF_SPAN = 1.88;

const FACE_DIRS = [
  { dr: -1, dc: 0, nx: 0, nz: -1, tx: -1, tz: 0 }, // North (-Z)
  { dr: 1, dc: 0, nx: 0, nz: 1, tx: 1, tz: 0 }, // South (+Z)
  { dr: 0, dc: 1, nx: 1, nz: 0, tx: 0, tz: -1 }, // East (+X)
  { dr: 0, dc: -1, nx: -1, nz: 0, tx: 0, tz: 1 }, // West (-X)
];

export const WALL_ZONE_POOLS = Object.freeze({
  cleanAged: Object.freeze([0, 3, 2, 12]),
  structural: Object.freeze([0, 1, 2, 12, 13]),
  industrialWear: Object.freeze([4, 5, 6, 10, 11]),
  fixtureRepair: Object.freeze([3, 7, 8, 11, 14]),
  mineralExposure: Object.freeze([1, 2, 8, 9, 15]),
});
export const WALL_CORNER_POOL = Object.freeze([0, 1, 2, 6, 12, 13]);
// Variants safe to flip vertically (never invert gravity rust/drips, readable text, or chevrons)
const WALL_VERT_FLIP_SAFE = new Set([0, 2, 3, 4, 5, 6, 7, 9, 12, 13, 14]);
// Variants safe to flip horizontally (never mirror stenciled utility IDs)
const WALL_HORIZ_FLIP_SAFE = new Set([
  0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 12, 13, 14, 15,
]);

export const FLOOR_ZONE_POOLS = Object.freeze({
  cleanDry: Object.freeze([0, 3, 4, 5, 15]),
  heavyTraffic: Object.freeze([0, 3, 5, 6, 11, 12, 13]),
  structuralWear: Object.freeze([0, 1, 2, 3, 4, 14, 15]),
  utilitySpill: Object.freeze([2, 5, 6, 7, 8, 9, 10, 11]),
});
const FLOOR_EDGE_POOL = Object.freeze([1, 2, 7, 8, 9, 10, 13, 15]);
const FLOOR_CORNER_POOL = Object.freeze([1, 2, 3, 5, 6, 7, 9, 14]);
const FLOOR_ENTRANCE_POOL = Object.freeze([3, 4, 5, 6, 11, 12, 13]);
// Stencil bay text (#12) stays unmirrored for legibility
const FLOOR_HORIZ_FLIP_SAFE = new Set([
  0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 14, 15,
]);
const FLOOR_VERT_FLIP_SAFE = new Set([
  0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 14, 15,
]);
const FLOOR_DIRECTIONAL_VARIANTS = new Set([5, 6, 11, 12]);

export const CEILING_SOFFIT_POOLS = Object.freeze({
  cleanCast: Object.freeze([0, 3, 12, 13]),
  anchorUtility: Object.freeze([3, 7, 12, 14]),
  weatheredSeam: Object.freeze([0, 2, 9, 12, 13]),
});

function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function hash2i(ix, iy, seed = 1337) {
  let h = (ix * 374761393 + iy * 668265263 + seed * 1442695041) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h = h ^ (h >>> 16);
  return (h >>> 0) / 4294967295;
}

function samplePeriodicNoise(u, v, periodX, periodY, seed, periodicY = true) {
  const uWrap = u >= 0 && u < 1 ? u : ((u % 1) + 1) % 1;
  const fx = uWrap * periodX;
  const fy = periodicY
    ? (v >= 0 && v < 1 ? v : ((v % 1) + 1) % 1) * periodY
    : (v <= 0 ? 0 : v >= 0.9999 ? 0.9999 : v) * periodY;

  const x0 = Math.floor(fx);
  const y0 = Math.floor(fy);
  const tx = fx - x0;
  const ty = fy - y0;
  const sx = tx * tx * (3 - 2 * tx);
  const sy = ty * ty * (3 - 2 * ty);

  const ix0 = x0 < periodX ? x0 : x0 % periodX;
  const ix1 = ix0 + 1 < periodX ? ix0 + 1 : 0;
  const iy0 = periodicY
    ? y0 < periodY
      ? y0
      : y0 % periodY
    : y0 < 0
      ? 0
      : y0 >= periodY
        ? periodY - 1
        : y0;
  const iy1 = periodicY
    ? iy0 + 1 < periodY
      ? iy0 + 1
      : 0
    : iy0 + 1 >= periodY
      ? periodY - 1
      : iy0 + 1;

  const n00 = hash2i(ix0, iy0, seed);
  const n10 = hash2i(ix1, iy0, seed);
  const n01 = hash2i(ix0, iy1, seed);
  const n11 = hash2i(ix1, iy1, seed);

  const nx0 = n00 + (n10 - n00) * sx;
  const nx1 = n01 + (n11 - n01) * sx;
  return nx0 + (nx1 - nx0) * sy;
}

function samplePeriodicFbm(
  u,
  v,
  basePeriod,
  octaves,
  seed,
  periodicY = true
) {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let freq = basePeriod;
  for (let o = 0; o < octaves; o += 1) {
    sum += amp * samplePeriodicNoise(u, v, freq, freq, seed + o * 97, periodicY);
    norm += amp;
    amp *= 0.5;
    freq *= 2;
  }
  return norm > 0 ? sum / norm : 0.5;
}

function createIndexBufferArray(vertexCount, indexCount) {
  return vertexCount > 65535
    ? new Uint32Array(indexCount)
    : new Uint16Array(indexCount);
}

function writeQuadUvs(uvs, uvBase, bounds, flipU = false, flipV = false) {
  const [rawU0, rawV0, rawU1, rawV1] = bounds;
  const u0 = flipU ? rawU1 : rawU0;
  const u1 = flipU ? rawU0 : rawU1;
  const v0 = flipV ? rawV1 : rawV0;
  const v1 = flipV ? rawV0 : rawV1;
  uvs[uvBase] = u0;
  uvs[uvBase + 1] = v0;
  uvs[uvBase + 2] = u1;
  uvs[uvBase + 3] = v0;
  uvs[uvBase + 4] = u1;
  uvs[uvBase + 5] = v1;
  uvs[uvBase + 6] = u0;
  uvs[uvBase + 7] = v1;
}

function writeQuadRgba(colors, cBase, r, g, b, a) {
  for (let k = 0; k < 4; k += 1) {
    const p = cBase + k * 4;
    colors[p] = r;
    colors[p + 1] = g;
    colors[p + 2] = b;
    colors[p + 3] = a;
  }
}

function shuffleInPlace(arr, rng) {
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  return arr;
}

function buildQuadBufferGeometry(count, positions, normals, uvs, colors) {
  const indices = createIndexBufferArray(count * 4, count * 6);
  for (let i = 0; i < count; i += 1) {
    const vBase = i * 4;
    const iBase = i * 6;
    indices[iBase] = vBase;
    indices[iBase + 1] = vBase + 1;
    indices[iBase + 2] = vBase + 2;
    indices[iBase + 3] = vBase;
    indices[iBase + 4] = vBase + 2;
    indices[iBase + 5] = vBase + 3;
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 4));
  geometry.setIndex(new THREE.BufferAttribute(indices, 1));
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  return geometry;
}

function buildChunkedDecalLayerNode({
  maze,
  layerName,
  count,
  positions,
  normals,
  uvs,
  colors,
  variantIndices,
  quadChunkIndices,
  material,
  chunkLayout: providedLayout = null,
}) {
  if (count <= 0) return null;
  const chunkLayout = providedLayout || createMazeChunkLayout(maze);
  const chunkCounts = new Uint32Array(chunkLayout.totalChunks);
  let occupiedChunks = 0;
  if (chunkLayout.isChunked && quadChunkIndices) {
    for (let i = 0; i < count; i += 1) {
      const cIdx = quadChunkIndices[i];
      if (chunkCounts[cIdx] === 0) {
        occupiedChunks += 1;
      }
      chunkCounts[cIdx] += 1;
    }
  }

  const useChunks = shouldChunkLayer({
    layout: chunkLayout,
    triangleCount: count * 2,
    occupiedChunks,
    forceWhenMultiChunk: true,
  });

  const chunkEntries = [];
  if (!useChunks) {
    chunkEntries.push({
      chunkIndex: 0,
      geometry: buildQuadBufferGeometry(count, positions, normals, uvs, colors),
    });
  } else {
    const subBuffers = new Array(chunkLayout.totalChunks);
    const cursors = new Uint32Array(chunkLayout.totalChunks);
    for (let cIdx = 0; cIdx < chunkLayout.totalChunks; cIdx += 1) {
      const n = chunkCounts[cIdx];
      if (n === 0) continue;
      subBuffers[cIdx] = {
        pos: new Float32Array(n * 4 * 3),
        norm: new Float32Array(n * 4 * 3),
        uv: new Float32Array(n * 4 * 2),
        col: new Float32Array(n * 4 * 4),
        variants: new Uint8Array(n),
      };
    }

    for (let i = 0; i < count; i += 1) {
      const cIdx = quadChunkIndices[i];
      const buf = subBuffers[cIdx];
      const q = cursors[cIdx];
      cursors[cIdx] = q + 1;
      buf.pos.set(positions.subarray(i * 12, i * 12 + 12), q * 12);
      buf.norm.set(normals.subarray(i * 12, i * 12 + 12), q * 12);
      buf.uv.set(uvs.subarray(i * 8, i * 8 + 8), q * 8);
      buf.col.set(colors.subarray(i * 16, i * 16 + 16), q * 16);
      buf.variants[q] = variantIndices[i];
    }

    for (let cIdx = 0; cIdx < chunkLayout.totalChunks; cIdx += 1) {
      const n = chunkCounts[cIdx];
      if (n === 0) continue;
      const buf = subBuffers[cIdx];
      chunkEntries.push({
        chunkIndex: cIdx,
        geometry: buildQuadBufferGeometry(
          n,
          buf.pos,
          buf.norm,
          buf.uv,
          buf.col
        ),
        variants: buf.variants,
        decalCount: n,
      });
    }
  }

  const node = buildChunkedLayerNode({
    layerName,
    chunkEntries,
    material,
    castShadow: false,
    receiveShadow: true,
    layout: useChunks ? chunkLayout : { ...chunkLayout, isChunked: false },
  });
  if (node) {
    node.userData = {
      ...(node.userData || {}),
      isSurfaceDecalLayer: true,
      decalCount: count,
      variantIndices,
    };
    if (useChunks) {
      const meshes = getLayerMeshes(node);
      for (let i = 0; i < meshes.length; i += 1) {
        meshes[i].userData = {
          ...(meshes[i].userData || {}),
          isSurfaceDecalLayer: true,
          decalCount: chunkEntries[i].decalCount,
          variantIndices: chunkEntries[i].variants,
        };
      }
    }
  }
  return node;
}

function collectHazardDecoyItems(maze, keys) {
  const hd = maze?.hazardDecoys;
  if (!hd || typeof hd !== 'object') return [];
  const source = hd.byLayer || hd;
  const out = [];
  for (let i = 0; i < keys.length; i += 1) {
    const arr = source[keys[i]];
    if (Array.isArray(arr)) {
      for (let j = 0; j < arr.length; j += 1) {
        out.push({ item: arr[j], layer: keys[i] });
      }
    }
  }
  return out;
}

const PROP_EXCLUSION_HEIGHTS = Object.freeze({
  desk_broken: 0.9,
  chair_broken: 0.96,
  chair_overturned: 0.72,
  filing_cabinet: 1.48,
  filing_cabinet_overturned: 0.76,
  storage_locker: 1.92,
  storage_shelf: 1.56,
  industrial_barrel: 0.98,
  wooden_crate: 0.72,
  toolbox: 0.44,
  electrical_panel: 2.25,
  debris_pile: 0.56,
});

function buildWallDecalExclusions(maze) {
  const boxes = [];
  const props = Array.isArray(maze?.environmentalProps)
    ? maze.environmentalProps
    : [];
  for (let i = 0; i < props.length; i += 1) {
    const p = props[i];
    if (!p || typeof p !== 'object') continue;
    let px = p.x;
    let pz = p.z;
    if (!Number.isFinite(px) || !Number.isFinite(pz)) {
      const wp = gridToWorld(p.row, p.col, maze);
      if (!wp) continue;
      px = wp.x + (Number(p.offsetX) || 0);
      pz = wp.z + (Number(p.offsetZ) || 0);
    }
    const yaw = Number.isFinite(p.yaw) ? p.yaw : Number(p.rotationYaw) || 0;
    const scale = Number.isFinite(p.scale) && p.scale > 0 ? p.scale : 1;
    const spec = PROP_PLACEMENT_SPECS?.[p.type];
    const hw = (spec?.halfW ?? 0.5) * scale + 0.12;
    const hd = (spec?.halfD ?? 0.5) * scale + 0.12;
    const cos = Math.abs(Math.cos(yaw));
    const sin = Math.abs(Math.sin(yaw));
    const ex = hw * cos + hd * sin;
    const ez = hw * sin + hd * cos;
    const isWallMount = p.type === 'electrical_panel';
    const maxY = isWallMount
      ? 2.25
      : (PROP_EXCLUSION_HEIGHTS[p.type] ?? 1.55) * scale + 0.1;
    boxes.push({
      minX: px - ex,
      maxX: px + ex,
      minY: isWallMount ? 0.95 : 0,
      maxY,
      minZ: pz - ez,
      maxZ: pz + ez,
    });
  }

  const wallDecoys = collectHazardDecoyItems(maze, [
    'wallCollapseDecoys',
    'waterTankDecoys',
    'electricalWiringDecoys',
    'steamPipeDecoys',
  ]);
  for (let i = 0; i < wallDecoys.length; i += 1) {
    const { item, layer } = wallDecoys[i];
    const wp =
      Number.isFinite(item?.x) && Number.isFinite(item?.z)
        ? { x: item.x, z: item.z }
        : gridToWorld(item?.row, item?.col, maze);
    if (!wp) continue;
    const rad = layer === 'wallCollapseDecoys' ? 1.15 : 0.72;
    boxes.push({
      minX: wp.x - rad,
      maxX: wp.x + rad,
      minY: layer === 'waterTankDecoys' ? 1.85 : 0,
      maxY: WALL_HEIGHT + 0.15,
      minZ: wp.z - rad,
      maxZ: wp.z + rad,
    });
  }

  return boxes;
}

function buildFloorDecalExclusions(maze, excludedCutouts) {
  const boxes = Array.isArray(excludedCutouts) ? [...excludedCutouts] : [];

  const addElevatorDeckRect = (cell) => {
    if (!cell) return;
    const wp = gridToWorld(cell.row, cell.col, maze);
    if (!wp) return;
    const half = ELEVATOR_OUTER_BOUND + 0.08;
    boxes.push({
      minX: wp.x - half,
      maxX: wp.x + half,
      minZ: wp.z - half,
      maxZ: wp.z + half,
    });
  };
  addElevatorDeckRect(maze?.start);
  addElevatorDeckRect(maze?.exit);

  const grateDecoys = collectHazardDecoyItems(maze, ['floorGrateDecoys']);
  for (let i = 0; i < grateDecoys.length; i += 1) {
    const d = grateDecoys[i].item;
    const wp = gridToWorld(d?.row, d?.col, maze);
    if (!wp) continue;
    const ox = Number.isFinite(d?.localPitOffset?.x) ? d.localPitOffset.x : 0;
    const oz = Number.isFinite(d?.localPitOffset?.z) ? d.localPitOffset.z : 0;
    const yaw = Number.isFinite(d?.grateYaw) ? d.grateYaw : 0;
    const cos = Math.abs(Math.cos(yaw));
    const sin = Math.abs(Math.sin(yaw));
    const ex = 0.78 * cos + 0.84 * sin + 0.08;
    const ez = 0.78 * sin + 0.84 * cos + 0.08;
    boxes.push({
      minX: wp.x + ox - ex,
      maxX: wp.x + ox + ex,
      minZ: wp.z + oz - ez,
      maxZ: wp.z + oz + ez,
    });
  }

  return boxes;
}

function buildCeilingDecalExclusions(maze, excludedCutouts) {
  const boxes = Array.isArray(excludedCutouts) ? [...excludedCutouts] : [];
  const ceilingDecoys = collectHazardDecoyItems(maze, [
    'ceilingCollapseDecoys',
    'ventilationDuctDecoys',
  ]);
  for (let i = 0; i < ceilingDecoys.length; i += 1) {
    const d = ceilingDecoys[i].item;
    const wp =
      Number.isFinite(d?.x) && Number.isFinite(d?.z)
        ? { x: d.x, z: d.z }
        : gridToWorld(d?.row, d?.col, maze);
    if (!wp) continue;
    boxes.push({
      minX: wp.x - 0.95,
      maxX: wp.x + 0.95,
      minZ: wp.z - 0.95,
      maxZ: wp.z + 0.95,
    });
  }
  return boxes;
}

function doesQuadOverlap3DBoxes(cx, centerY, cz, dir, extT, extY, boxes) {
  if (!boxes || boxes.length === 0) return false;
  const wallDepthPad = 0.28;
  const minX =
    cx -
    Math.abs(dir.tx) * extT -
    Math.abs(dir.nx) * wallDepthPad;
  const maxX =
    cx +
    Math.abs(dir.tx) * extT +
    Math.abs(dir.nx) * wallDepthPad;
  const minZ =
    cz -
    Math.abs(dir.tz) * extT -
    Math.abs(dir.nz) * wallDepthPad;
  const maxZ =
    cz +
    Math.abs(dir.tz) * extT +
    Math.abs(dir.nz) * wallDepthPad;
  const minY = centerY - extY;
  const maxY = centerY + extY;

  for (let i = 0; i < boxes.length; i += 1) {
    const b = boxes[i];
    if (
      maxX > b.minX &&
      minX < b.maxX &&
      maxY > b.minY &&
      minY < b.maxY &&
      maxZ > b.minZ &&
      minZ < b.maxZ
    ) {
      return true;
    }
  }
  return false;
}

function doesRectOverlapXZCutouts(cx, cz, extX, extZ, cutouts) {
  if (!cutouts || cutouts.length === 0) return false;
  for (let i = 0; i < cutouts.length; i += 1) {
    const cut = cutouts[i];
    if (!cut) continue;
    if (
      cx + extX > cut.minX &&
      cx - extX < cut.maxX &&
      cz + extZ > cut.minZ &&
      cz - extZ < cut.maxZ
    ) {
      return true;
    }
  }
  return false;
}

function pickAntiRepeatVariant(pool, rng, forbiddenSet, usageCounts = null) {
  const allowed = [];
  for (let i = 0; i < pool.length; i += 1) {
    if (!forbiddenSet.has(pool[i])) {
      allowed.push(pool[i]);
    }
  }
  const source = allowed.length > 0 ? allowed : pool;
  if (!usageCounts || source.length <= 1) {
    return source[Math.floor(rng() * source.length)];
  }
  let minCount = Infinity;
  for (let i = 0; i < source.length; i += 1) {
    const c = usageCounts.get(source[i]) || 0;
    if (c < minCount) minCount = c;
  }
  const leastUsed = [];
  for (let i = 0; i < source.length; i += 1) {
    if ((usageCounts.get(source[i]) || 0) <= minCount + 1) {
      leastUsed.push(source[i]);
    }
  }
  const pickFrom = leastUsed.length > 0 ? leastUsed : source;
  return pickFrom[Math.floor(rng() * pickFrom.length)];
}

function sampleRegionalWear(row, col, rows, cols, seedNum) {
  const u = (col + 0.5) / Math.max(4, cols);
  const v = (row + 0.5) / Math.max(4, rows);
  return samplePeriodicFbm(u * 2.4, v * 2.4, 4, 2, seedNum, false);
}

function sampleFloorZoneArchetype(row, col, rows, cols, seedA, seedB) {
  const u = (col + 0.5) / Math.max(4, cols);
  const v = (row + 0.5) / Math.max(4, rows);
  const a = samplePeriodicFbm(u * 1.95, v * 1.95, 4, 2, seedA, false);
  const b = samplePeriodicFbm(
    u * 2.25 + 0.31,
    v * 2.25 + 0.17,
    4,
    2,
    seedB,
    false
  );
  if (a < 0.43 && b < 0.52) return 'cleanDry';
  if (a >= 0.43 && b < 0.55) return 'heavyTraffic';
  if (a < 0.54 && b >= 0.52) return 'structuralWear';
  return 'utilitySpill';
}

function sampleWallZoneArchetype(row, col, rows, cols, seedA, seedB) {
  const u = (col + 0.5) / Math.max(4, cols);
  const v = (row + 0.5) / Math.max(4, rows);
  const a = samplePeriodicFbm(u * 1.9, v * 1.9, 4, 2, seedA, false);
  const b = samplePeriodicFbm(
    u * 2.2 + 0.37,
    v * 2.2 + 0.19,
    4,
    2,
    seedB,
    false
  );
  if (a < 0.42 && b < 0.54) return 'cleanAged';
  if (a >= 0.58 && b < 0.48) return 'structural';
  if (a < 0.5 && b >= 0.54) return 'industrialWear';
  if (a >= 0.5 && b >= 0.52 && b < 0.72) return 'fixtureRepair';
  return 'mineralExposure';
}

/**
 * Selects well-spaced exposed interior corridor wall faces and merges selective
 * weathered graffiti decals (all 9 variants in shuffled non-repeating cycles)
 * into a static or spatially chunked decal layer (`maze-walls-graffiti`).
 */
export function buildSelectiveGraffitiMesh(
  maze,
  graffitiMaterial,
  bodyHeightOrOptions = DEFAULT_WALL_BODY_HEIGHT,
  extraOptions = {}
) {
  const opts =
    typeof bodyHeightOrOptions === 'object' && bodyHeightOrOptions !== null
      ? bodyHeightOrOptions
      : extraOptions || {};
  const bodyHeight = Number.isFinite(bodyHeightOrOptions)
    ? bodyHeightOrOptions
    : Number.isFinite(opts.bodyHeight)
      ? opts.bodyHeight
      : DEFAULT_WALL_BODY_HEIGHT;

  const grid = maze?.grid;
  if (!Array.isArray(grid) || grid.length === 0 || !graffitiMaterial) {
    return null;
  }

  const rows = grid.length;
  const cols = grid[0]?.length || 0;
  const candidates = [];

  const isSpecialCell = (r, c) =>
    (maze.start && maze.start.row === r && maze.start.col === c) ||
    (maze.exit && maze.exit.row === r && maze.exit.col === c);

  for (let r = 1; r < rows - 1; r += 1) {
    for (let c = 1; c < cols - 1; c += 1) {
      if (grid[r][c] !== CELL_TYPES.WALL) continue;
      for (let f = 0; f < FACE_DIRS.length; f += 1) {
        const dir = FACE_DIRS[f];
        const nr = r + dir.dr;
        const nc = c + dir.dc;
        if (nr <= 0 || nr >= rows - 1 || nc <= 0 || nc >= cols - 1) continue;
        if (grid[nr][nc] !== CELL_TYPES.PATH) continue;
        if (isSpecialCell(nr, nc)) continue;
        candidates.push({ r, c, dir });
      }
    }
  }

  if (candidates.length === 0) {
    return null;
  }

  const rng = createRng(`${maze.seed ?? maze.id ?? 'maze'}-graffiti-v2`);
  shuffleInPlace(candidates, rng);

  const wallExclusions = buildWallDecalExclusions(maze);
  const wallOffset = CELL_SIZE / 2 + 0.014;
  const targetCount = clamp(Math.round(candidates.length * 0.032), 2, 12);
  const chosen = [];
  const usedWallCells = new Set();

  for (let i = 0; i < candidates.length && chosen.length < targetCount; i += 1) {
    const cand = candidates[i];
    const wallKey = `${cand.r},${cand.c}`;
    if (usedWallCells.has(wallKey)) continue;

    let tooClose = false;
    for (let j = 0; j < chosen.length; j += 1) {
      const dist =
        Math.abs(chosen[j].r - cand.r) + Math.abs(chosen[j].c - cand.c);
      if (dist < 4) {
        tooClose = true;
        break;
      }
    }
    if (tooClose) continue;

    const wp = gridToWorld(cand.r, cand.c, maze);
    if (!wp) continue;
    const probeCx = wp.x + cand.dir.nx * wallOffset;
    const probeCz = wp.z + cand.dir.nz * wallOffset;
    if (
      doesQuadOverlap3DBoxes(
        probeCx,
        bodyHeight * 0.5,
        probeCz,
        cand.dir,
        0.55,
        0.48,
        wallExclusions
      )
    ) {
      continue;
    }

    usedWallCells.add(wallKey);
    chosen.push(cand);
  }

  if (chosen.length === 0) {
    return null;
  }

  const chunkLayout = opts.chunkLayout || createMazeChunkLayout(maze);
  const count = chosen.length;
  const positions = new Float32Array(count * 4 * 3);
  const normals = new Float32Array(count * 4 * 3);
  const uvs = new Float32Array(count * 4 * 2);
  const colors = new Float32Array(count * 4 * 4);
  const variantIndices = new Uint8Array(count);
  const quadChunkIndices = new Uint16Array(count);

  let variantBag = [];
  const nextVariant = () => {
    if (variantBag.length === 0) {
      variantBag = shuffleInPlace([0, 1, 2, 3, 4, 5, 6, 7, 8], rng);
    }
    return variantBag.pop();
  };

  for (let i = 0; i < count; i += 1) {
    const { r, c, dir } = chosen[i];
    const world = gridToWorld(r, c, maze);
    if (!world) continue;

    const qIdx = nextVariant();
    variantIndices[i] = qIdx;

    let halfW = (0.64 + rng() * 0.44) * 0.95;
    let halfH = Math.min(bodyHeight * 0.32, halfW * (0.68 + rng() * 0.3));
    const tilt = (rng() - 0.5) * 0.11;
    const cosT = Math.cos(tilt);
    const sinT = Math.sin(tilt);
    let extX = halfW * Math.abs(cosT) + halfH * Math.abs(sinT);
    let extY = halfW * Math.abs(sinT) + halfH * Math.abs(cosT);

    const hasPilasters = r % 2 === 0 && c % 2 === 0;
    const lateralLimit = hasPilasters
      ? PILASTER_CLEAR_HALF_SPAN
      : WALL_END_CLEAR_HALF_SPAN;
    const maxAllowedExtX = Math.max(0.2, lateralLimit - 0.04);
    const maxAllowedExtY = Math.max(0.2, (bodyHeight - 0.24) * 0.5);
    const fitScale = Math.min(
      1,
      maxAllowedExtX / Math.max(1e-4, extX),
      maxAllowedExtY / Math.max(1e-4, extY)
    );
    if (fitScale < 1) {
      halfW *= fitScale;
      halfH *= fitScale;
      extX *= fitScale;
      extY *= fitScale;
    }

    const minCenterY = extY + 0.1;
    const maxCenterY = Math.max(minCenterY, bodyHeight - extY - 0.1);
    const centerY = clamp(
      bodyHeight * (0.4 + rng() * 0.2),
      minCenterY,
      maxCenterY
    );

    const maxLatShift = Math.max(0, lateralLimit - extX - 0.02);
    const lateralShift = clamp((rng() - 0.5) * 0.72, -maxLatShift, maxLatShift);

    const cx = world.x + dir.nx * wallOffset + dir.tx * lateralShift;
    const cz = world.z + dir.nz * wallOffset + dir.tz * lateralShift;
    quadChunkIndices[i] = chunkLayout.getChunkIndex(world.x, world.z);

    const corners = [
      [-halfW, -halfH],
      [halfW, -halfH],
      [halfW, halfH],
      [-halfW, halfH],
    ];

    const vBase = i * 4;
    for (let k = 0; k < 4; k += 1) {
      const [lx, ly] = corners[k];
      const rx = lx * cosT - ly * sinT;
      const ry = lx * sinT + ly * cosT;
      const vIdx = (vBase + k) * 3;
      positions[vIdx] = cx + dir.tx * rx;
      positions[vIdx + 1] = centerY + ry;
      positions[vIdx + 2] = cz + dir.tz * rx;
      normals[vIdx] = dir.nx;
      normals[vIdx + 1] = 0;
      normals[vIdx + 2] = dir.nz;
    }

    // Flip U only for non-text variants (indices 3..8) so stencils stay readable
    const canFlipU = qIdx >= 3 && rng() < 0.45;
    writeQuadUvs(uvs, vBase * 2, GRAFFITI_ATLAS_UVS[qIdx], canFlipU, false);

    const tintTone = 0.82 + rng() * 0.16;
    const opacity = 0.54 + rng() * 0.28;
    writeQuadRgba(
      colors,
      vBase * 4,
      tintTone,
      tintTone * 0.98,
      tintTone * 0.95,
      opacity
    );
  }

  return buildChunkedDecalLayerNode({
    maze,
    layerName: 'maze-walls-graffiti',
    count,
    positions,
    normals,
    uvs,
    colors,
    variantIndices,
    quadChunkIndices,
    material: graffitiMaterial,
    chunkLayout,
  });
}

/**
 * Places 16 distinct architectural concrete details across exposed interior
 * walls (`maze-walls-imperfections`) with coherent regional personalities,
 * pilaster/portal/prop avoidance, and 2-cell anti-neighbor non-repetition.
 */
export function buildWallImperfectionMesh(
  maze,
  wallDetailMaterial,
  bodyHeightOrOptions = DEFAULT_WALL_BODY_HEIGHT,
  extraOptions = {}
) {
  const opts =
    typeof bodyHeightOrOptions === 'object' && bodyHeightOrOptions !== null
      ? bodyHeightOrOptions
      : extraOptions || {};
  const bodyHeight = Number.isFinite(bodyHeightOrOptions)
    ? bodyHeightOrOptions
    : Number.isFinite(opts.bodyHeight)
      ? opts.bodyHeight
      : DEFAULT_WALL_BODY_HEIGHT;

  const grid = maze?.grid;
  if (!Array.isArray(grid) || grid.length === 0 || !wallDetailMaterial) {
    return null;
  }

  const rows = grid.length;
  const cols = grid[0]?.length || 0;
  const rng = createRng(`${maze.seed ?? maze.id ?? 'maze'}-wall-detail-v4`);
  const seedNum = Math.round(
    normalizeWeatherSeed(maze.seed ?? maze.id ?? 'maze') * 131
  );
  const zoneSeedA = seedNum + 401;
  const zoneSeedB = seedNum + 853;
  const wallExclusions = buildWallDecalExclusions(maze);
  const wallOffset = CELL_SIZE / 2 + 0.006;

  const isSpecialCell = (r, c) =>
    (maze.start && maze.start.row === r && maze.start.col === c) ||
    (maze.exit && maze.exit.row === r && maze.exit.col === c);

  const placements = [];
  const cellVariantHistory = new Map();

  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1) {
      if (grid[r][c] !== CELL_TYPES.WALL) continue;

      let exposedCount = 0;
      for (let f = 0; f < FACE_DIRS.length; f += 1) {
        const nr = r + FACE_DIRS[f].dr;
        const nc = c + FACE_DIRS[f].dc;
        if (
          nr >= 0 &&
          nr < rows &&
          nc >= 0 &&
          nc < cols &&
          grid[nr][nc] === CELL_TYPES.PATH
        ) {
          exposedCount += 1;
        }
      }
      if (exposedCount === 0) continue;

      const isCornerOrEnd = exposedCount >= 2;
      const hasPilasters = r % 2 === 0 && c % 2 === 0;
      const zoneType = sampleWallZoneArchetype(
        r,
        c,
        rows,
        cols,
        zoneSeedA,
        zoneSeedB
      );
      const regionalWear = sampleRegionalWear(
        r,
        c,
        rows,
        cols,
        zoneSeedA + 77
      );
      const baseChance =
        zoneType === 'cleanAged'
          ? isCornerOrEnd
            ? 0.16
            : 0.08
          : isCornerOrEnd
            ? 0.28
            : 0.16;
      const faceChance = clamp(
        baseChance + (regionalWear - 0.45) * 0.22,
        0.06,
        0.4
      );

      for (let f = 0; f < FACE_DIRS.length; f += 1) {
        const dir = FACE_DIRS[f];
        const nr = r + dir.dr;
        const nc = c + dir.dc;
        if (nr < 0 || nr >= rows || nc < 0 || nc >= cols) continue;
        if (grid[nr][nc] !== CELL_TYPES.PATH) continue;

        if (rng() > faceChance) continue;

        const forbidden = new Set();
        for (let dr = -2; dr <= 2; dr += 1) {
          for (let dc = -2; dc <= 2; dc += 1) {
            if (Math.abs(dr) + Math.abs(dc) > 2) continue;
            const prevList = cellVariantHistory.get(`${r + dr},${c + dc}`);
            if (prevList) {
              for (let k = 0; k < prevList.length; k += 1) {
                forbidden.add(prevList[k]);
              }
            }
          }
        }

        const useCornerPool = isCornerOrEnd && rng() < 0.48;
        const pool = useCornerPool
          ? WALL_CORNER_POOL
          : WALL_ZONE_POOLS[zoneType];
        const variant = pickAntiRepeatVariant(pool, rng, forbidden);

        let scaleW = 0.46 + rng() * 0.58;
        let scaleH = 0.42 + rng() * 0.54;
        if (
          variant === 3 ||
          variant === 4 ||
          variant === 5 ||
          variant === 10
        ) {
          scaleW = 0.64 + rng() * 0.68;
          scaleH = 0.36 + rng() * 0.36;
        } else if (variant === 7 || variant === 11 || variant === 14) {
          scaleW = 0.34 + rng() * 0.34;
          scaleH = 0.32 + rng() * 0.28;
        } else if (variant === 1 || variant === 8 || variant === 15) {
          scaleW = 0.34 + rng() * 0.34;
          scaleH = 0.54 + rng() * 0.44;
        }

        let halfW = Math.min(
          hasPilasters ? 1.28 : CELL_SIZE * 0.36,
          scaleW
        );
        let halfH = Math.min(bodyHeight * 0.34, scaleH);

        const tilt =
          variant === 8 || variant === 15 || variant === 11 || variant === 10
            ? (rng() - 0.5) * 0.08
            : variant === 3 || variant === 4 || variant === 5 || variant === 9
              ? (rng() - 0.5) * 0.24
              : (rng() - 0.5) * Math.PI * 0.65;

        const cosT = Math.cos(tilt);
        const sinT = Math.sin(tilt);
        let extX = halfW * Math.abs(cosT) + halfH * Math.abs(sinT);
        let extY = halfW * Math.abs(sinT) + halfH * Math.abs(cosT);

        const lateralLimit = hasPilasters
          ? PILASTER_CLEAR_HALF_SPAN
          : WALL_END_CLEAR_HALF_SPAN;
        const maxAllowedExtX = Math.max(0.2, lateralLimit - 0.04);
        const maxAllowedExtY = Math.max(0.2, (bodyHeight - 0.16) * 0.5);
        const fitScale = Math.min(
          1,
          maxAllowedExtX / Math.max(1e-4, extX),
          maxAllowedExtY / Math.max(1e-4, extY)
        );
        if (fitScale < 1) {
          halfW *= fitScale;
          halfH *= fitScale;
          extX *= fitScale;
          extY *= fitScale;
        }

        const maxShift = Math.max(0, lateralLimit - extX - 0.02);

        let lateralShift = (rng() * 2 - 1) * maxShift;
        if (
          (variant === 2 || variant === 12 || variant === 1) &&
          (isCornerOrEnd || rng() < 0.52)
        ) {
          const edgeSign = rng() < 0.5 ? -1 : 1;
          lateralShift = edgeSign * lerp(maxShift * 0.42, maxShift, rng());
        }
        lateralShift = clamp(lateralShift, -maxShift, maxShift);

        const minY = extY + 0.07;
        const maxY = Math.max(minY, bodyHeight - extY - 0.07);
        let centerY = lerp(minY, maxY, rng());

        if (variant === 15) {
          centerY = lerp(
            Math.max(minY, bodyHeight - extY - 0.34),
            maxY,
            rng()
          );
        } else if (variant === 9) {
          centerY =
            rng() < 0.65
              ? lerp(minY, Math.max(minY, Math.min(maxY, 0.58)), rng())
              : clamp(bodyHeight * 0.72 + (rng() - 0.5) * 0.2, minY, maxY);
        } else if (
          variant === 7 ||
          variant === 8 ||
          variant === 11 ||
          variant === 14
        ) {
          centerY = clamp(bodyHeight * (0.42 + rng() * 0.24), minY, maxY);
        } else if (
          variant === 4 ||
          variant === 5 ||
          variant === 6 ||
          variant === 10
        ) {
          centerY = clamp(bodyHeight * (0.18 + rng() * 0.22), minY, maxY);
        } else if (
          variant === 0 ||
          variant === 1 ||
          variant === 2 ||
          variant === 13
        ) {
          const pick = rng();
          if (pick < 0.38) {
            centerY = lerp(minY, Math.min(maxY, minY + 0.34), rng());
          } else if (pick < 0.74) {
            centerY = clamp(
              bodyHeight * 0.36 + (rng() - 0.5) * 0.2,
              minY,
              maxY
            );
          } else {
            centerY = clamp(
              bodyHeight * 0.74 + (rng() - 0.5) * 0.2,
              minY,
              maxY
            );
          }
        }
        centerY = clamp(centerY, minY, maxY);

        const flipU = WALL_HORIZ_FLIP_SAFE.has(variant) && rng() < 0.5;
        const flipV = WALL_VERT_FLIP_SAFE.has(variant) && rng() < 0.5;
        const tint = 0.8 + rng() * 0.16;
        const warmth = (rng() - 0.5) * 0.05;
        const alpha = 0.3 + rng() * 0.32;

        if (isSpecialCell(nr, nc)) continue;

        const world = gridToWorld(r, c, maze);
        if (!world) continue;
        const cx = world.x + dir.nx * wallOffset + dir.tx * lateralShift;
        const cz = world.z + dir.nz * wallOffset + dir.tz * lateralShift;
        if (
          doesQuadOverlap3DBoxes(
            cx,
            centerY,
            cz,
            dir,
            extX,
            extY,
            wallExclusions
          )
        ) {
          continue;
        }

        placements.push({
          r,
          c,
          dir,
          variant,
          halfW,
          halfH,
          centerY,
          lateralShift,
          tilt,
          flipU,
          flipV,
          tint,
          warmth,
          alpha,
        });

        const key = `${r},${c}`;
        const existing = cellVariantHistory.get(key);
        if (existing) {
          existing.push(variant);
        } else {
          cellVariantHistory.set(key, [variant]);
        }
      }
    }
  }

  if (placements.length === 0) {
    return null;
  }

  const chunkLayout = opts.chunkLayout || createMazeChunkLayout(maze);
  const count = placements.length;
  const positions = new Float32Array(count * 4 * 3);
  const normals = new Float32Array(count * 4 * 3);
  const uvs = new Float32Array(count * 4 * 2);
  const colors = new Float32Array(count * 4 * 4);
  const variantIndices = new Uint8Array(count);
  const quadChunkIndices = new Uint16Array(count);

  for (let i = 0; i < count; i += 1) {
    const p = placements[i];
    const world = gridToWorld(p.r, p.c, maze);
    if (!world) continue;

    variantIndices[i] = p.variant;
    const cx = world.x + p.dir.nx * wallOffset + p.dir.tx * p.lateralShift;
    const cz = world.z + p.dir.nz * wallOffset + p.dir.tz * p.lateralShift;
    quadChunkIndices[i] = chunkLayout.getChunkIndex(world.x, world.z);
    const cosT = Math.cos(p.tilt);
    const sinT = Math.sin(p.tilt);

    const corners = [
      [-p.halfW, -p.halfH],
      [p.halfW, -p.halfH],
      [p.halfW, p.halfH],
      [-p.halfW, p.halfH],
    ];

    const vBase = i * 4;
    for (let k = 0; k < 4; k += 1) {
      const [lx, ly] = corners[k];
      const rx = lx * cosT - ly * sinT;
      const ry = lx * sinT + ly * cosT;
      const vIdx = (vBase + k) * 3;
      positions[vIdx] = cx + p.dir.tx * rx;
      positions[vIdx + 1] = p.centerY + ry;
      positions[vIdx + 2] = cz + p.dir.tz * rx;
      normals[vIdx] = p.dir.nx;
      normals[vIdx + 1] = 0;
      normals[vIdx + 2] = p.dir.nz;
    }

    writeQuadUvs(
      uvs,
      vBase * 2,
      WALL_DETAIL_ATLAS_UVS[p.variant],
      p.flipU,
      p.flipV
    );
    writeQuadRgba(
      colors,
      vBase * 4,
      clamp(p.tint + p.warmth, 0.74, 1.04),
      clamp(p.tint, 0.74, 1.04),
      clamp(p.tint - p.warmth * 0.6, 0.74, 1.04),
      p.alpha
    );
  }

  return buildChunkedDecalLayerNode({
    maze,
    layerName: 'maze-walls-imperfections',
    count,
    positions,
    normals,
    uvs,
    colors,
    variantIndices,
    quadChunkIndices,
    material: wallDetailMaterial,
    chunkLayout,
  });
}

/**
 * Places 16 distinct horizontal concrete floor details (`maze-floor-imperfections`)
 * with regional zone coherence, wall/corner/entrance wear awareness, 2-cell
 * anti-neighbor non-repetition, and cutout/grate/ramp exclusions.
 */
export function buildFloorImperfectionMesh(
  maze,
  floorDetailMaterial,
  { excludedCutouts = [], chunkLayout: providedLayout = null } = {}
) {
  const grid = maze?.grid;
  if (!Array.isArray(grid) || grid.length === 0 || !floorDetailMaterial) {
    return null;
  }

  const cutouts = buildFloorDecalExclusions(maze, excludedCutouts);
  const atlasUvs = FLOOR_DETAIL_ATLAS_UVS;

  const rows = grid.length;
  const cols = grid[0]?.length || 0;
  const rng = createRng(`${maze.seed ?? maze.id ?? 'maze'}-floor-detail-v5`);
  const seedNum =
    Math.round(normalizeWeatherSeed(maze.seed ?? maze.id ?? 'maze') * 157) +
    911;
  const zoneSeedA = seedNum + 313;
  const zoneSeedB = seedNum + 787;
  const placements = [];
  const cellVariantHistory = new Map();
  const variantCounts = new Map();

  const isSpecialCell = (r, c) =>
    (maze.start && maze.start.row === r && maze.start.col === c) ||
    (maze.exit && maze.exit.row === r && maze.exit.col === c);

  const isNearEntranceOrExit = (r, c) => {
    const ds = maze.start
      ? Math.abs(maze.start.row - r) + Math.abs(maze.start.col - c)
      : 99;
    const de = maze.exit
      ? Math.abs(maze.exit.row - r) + Math.abs(maze.exit.col - c)
      : 99;
    return ds <= 2 || de <= 2;
  };

  const isPathAt = (r, c) =>
    r >= 0 && r < rows && c >= 0 && c < cols && grid[r][c] === CELL_TYPES.PATH;

  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1) {
      if (grid[r][c] !== CELL_TYPES.PATH || isSpecialCell(r, c)) continue;

      const nOpen = isPathAt(r - 1, c);
      const sOpen = isPathAt(r + 1, c);
      const eOpen = isPathAt(r, c + 1);
      const wOpen = isPathAt(r, c - 1);
      const openCount =
        (nOpen ? 1 : 0) +
        (sOpen ? 1 : 0) +
        (eOpen ? 1 : 0) +
        (wOpen ? 1 : 0);
      const isStraightNS = openCount === 2 && nOpen && sOpen;
      const isStraightEW = openCount === 2 && eOpen && wOpen;
      const isStraight = isStraightNS || isStraightEW;
      const isCornerOrJunction =
        openCount >= 3 || (openCount === 2 && !isStraight);
      const hasAdjacentWall = openCount < 4;
      const nearThreshold = isNearEntranceOrExit(r, c);

      const zoneType = sampleFloorZoneArchetype(
        r,
        c,
        rows,
        cols,
        zoneSeedA,
        zoneSeedB
      );
      const regionalWear = sampleRegionalWear(
        r,
        c,
        rows,
        cols,
        zoneSeedA + 67
      );
      const baseChance =
        zoneType === 'cleanDry'
          ? isCornerOrJunction
            ? 0.21
            : 0.11
          : isCornerOrJunction || nearThreshold
            ? 0.3
            : 0.17;
      const chance = clamp(
        baseChance + (regionalWear - 0.45) * 0.22,
        0.08,
        0.35
      );

      if (rng() > chance) continue;

      const forbidden = new Set();
      for (let dr = -2; dr <= 2; dr += 1) {
        for (let dc = -2; dc <= 2; dc += 1) {
          if (dr === 0 && dc === 0) continue;
          if (
            Math.abs(dr) + Math.abs(dc) > 2 &&
            (Math.abs(dr) > 1 || Math.abs(dc) > 1)
          ) {
            continue;
          }
          const prevList = cellVariantHistory.get(`${r + dr},${c + dc}`);
          if (prevList) {
            for (let k = 0; k < prevList.length; k += 1) {
              forbidden.add(prevList[k]);
            }
          }
        }
      }

      const nearEdgeRoll = hasAdjacentWall && rng() < 0.36;
      let pool;
      if (nearThreshold && rng() < 0.58) {
        pool = FLOOR_ENTRANCE_POOL;
      } else if (nearEdgeRoll) {
        pool = FLOOR_EDGE_POOL;
      } else if (isCornerOrJunction && rng() < 0.45) {
        pool = FLOOR_CORNER_POOL;
      } else {
        pool = FLOOR_ZONE_POOLS[zoneType];
      }

      // Keep damp/water ring (#10) as an occasional accent, never dominant
      const dampCount = variantCounts.get(10) || 0;
      if (dampCount >= 1 && dampCount / (placements.length + 1) > 0.12) {
        forbidden.add(10);
      }

      const variant = pickAntiRepeatVariant(
        pool,
        rng,
        forbidden,
        variantCounts
      );

      let halfW = 0.56 + rng() * 0.62;
      let halfD = 0.48 + rng() * 0.56;
      if (variant === 5 || variant === 6) {
        halfW = 0.66 + rng() * 0.66;
        halfD = 0.38 + rng() * 0.38;
      } else if (variant === 11 || variant === 12) {
        halfW = 0.52 + rng() * 0.48;
        halfD = 0.32 + rng() * 0.34;
      } else if (variant === 3 || variant === 4 || variant === 13) {
        halfW = 0.62 + rng() * 0.68;
        halfD = 0.52 + rng() * 0.56;
      } else if (variant === 2 || variant === 9 || variant === 14) {
        halfW = 0.42 + rng() * 0.42;
        halfD = 0.4 + rng() * 0.4;
      }

      const radiusBound = Math.hypot(halfW, halfD);
      const maxShift = Math.max(0.08, CELL_SIZE * 0.47 - radiusBound * 0.65);
      let shiftX = (rng() * 2 - 1) * maxShift * 0.65;
      let shiftZ = (rng() * 2 - 1) * maxShift * 0.65;

      const edgeAligned =
        nearEdgeRoll ||
        variant === 7 ||
        variant === 8 ||
        variant === 9 ||
        variant === 10;
      if (edgeAligned && hasAdjacentWall) {
        if (!wOpen) shiftX = -lerp(maxShift * 0.42, maxShift, rng());
        else if (!eOpen) shiftX = lerp(maxShift * 0.42, maxShift, rng());
        if (!nOpen) shiftZ = -lerp(maxShift * 0.42, maxShift, rng());
        else if (!sOpen) shiftZ = lerp(maxShift * 0.42, maxShift, rng());
      }

      let rot = rng() * Math.PI * 2;
      if (FLOOR_DIRECTIONAL_VARIANTS.has(variant)) {
        if (isStraightNS) {
          rot =
            (rng() < 0.5 ? Math.PI * 0.5 : -Math.PI * 0.5) +
            (rng() - 0.5) * 0.28;
        } else if (isStraightEW) {
          rot = (rng() < 0.5 ? 0 : Math.PI) + (rng() - 0.5) * 0.28;
        } else if (variant === 12) {
          rot = Math.floor(rng() * 4) * (Math.PI * 0.5) + (rng() - 0.5) * 0.14;
        }
      }

      const canFlipU = FLOOR_HORIZ_FLIP_SAFE.has(variant);
      const canFlipV = FLOOR_VERT_FLIP_SAFE.has(variant);
      const flipU = canFlipU && rng() < 0.5;
      const flipV = canFlipV && rng() < 0.5;
      const tint = 0.76 + rng() * 0.18;
      const warmth = (rng() - 0.5) * 0.05;
      const alpha = 0.22 + rng() * 0.3;

      const worldPos = gridToWorld(r, c, maze);
      let overlapsCutout = false;
      if (cutouts.length > 0 && worldPos) {
        const cx = worldPos.x + shiftX;
        const cz = worldPos.z + shiftZ;
        const cosR = Math.abs(Math.cos(rot));
        const sinR = Math.abs(Math.sin(rot));
        const extX = halfW * cosR + halfD * sinR + 0.08;
        const extZ = halfW * sinR + halfD * cosR + 0.08;
        overlapsCutout = doesRectOverlapXZCutouts(
          cx,
          cz,
          extX,
          extZ,
          cutouts
        );
      }

      if (!overlapsCutout) {
        placements.push({
          r,
          c,
          variant,
          halfW,
          halfD,
          shiftX,
          shiftZ,
          rot,
          flipU,
          flipV,
          tint,
          warmth,
          alpha,
        });
      }

      cellVariantHistory.set(`${r},${c}`, [variant]);
      variantCounts.set(variant, (variantCounts.get(variant) || 0) + 1);
    }
  }

  if (placements.length === 0) {
    return null;
  }

  const chunkLayout = providedLayout || createMazeChunkLayout(maze);
  const count = placements.length;
  const positions = new Float32Array(count * 4 * 3);
  const normals = new Float32Array(count * 4 * 3);
  const uvs = new Float32Array(count * 4 * 2);
  const colors = new Float32Array(count * 4 * 4);
  const variantIndices = new Uint8Array(count);
  const quadChunkIndices = new Uint16Array(count);

  const yFloorDecal = 0.0045;

  for (let i = 0; i < count; i += 1) {
    const p = placements[i];
    const world = gridToWorld(p.r, p.c, maze);
    if (!world) continue;

    variantIndices[i] = p.variant;
    const cx = world.x + p.shiftX;
    const cz = world.z + p.shiftZ;
    quadChunkIndices[i] = chunkLayout.getChunkIndex(world.x, world.z);
    const cosR = Math.cos(p.rot);
    const sinR = Math.sin(p.rot);

    const corners = [
      [-p.halfW, p.halfD],
      [p.halfW, p.halfD],
      [p.halfW, -p.halfD],
      [-p.halfW, -p.halfD],
    ];

    const vBase = i * 4;
    for (let k = 0; k < 4; k += 1) {
      const [lx, lz] = corners[k];
      const rx = lx * cosR - lz * sinR;
      const rz = lx * sinR + lz * cosR;
      const vIdx = (vBase + k) * 3;
      positions[vIdx] = cx + rx;
      positions[vIdx + 1] = yFloorDecal;
      positions[vIdx + 2] = cz + rz;
      normals[vIdx] = 0;
      normals[vIdx + 1] = 1;
      normals[vIdx + 2] = 0;
    }

    writeQuadUvs(uvs, vBase * 2, atlasUvs[p.variant], p.flipU, p.flipV);
    writeQuadRgba(
      colors,
      vBase * 4,
      clamp(p.tint + p.warmth, 0.68, 1.05),
      clamp(p.tint, 0.68, 1.05),
      clamp(p.tint - p.warmth * 0.6, 0.68, 1.05),
      p.alpha
    );
  }

  return buildChunkedDecalLayerNode({
    maze,
    layerName: 'maze-floor-imperfections',
    count,
    positions,
    normals,
    uvs,
    colors,
    variantIndices,
    quadChunkIndices,
    material: floorDetailMaterial,
    chunkLayout,
  });
}

/**
 * Places sparse, ceiling-appropriate concrete soffit imperfections facing strictly
 * downward (-Y) inside open coffer bays (`maze-ceiling-imperfections`), clearing
 * transverse ribs, primary girders, elevator shaft cutouts, and ceiling decoys.
 * Reuses pooled `wallDetailMaterial` so zero extra textures are allocated.
 */
export function buildCeilingImperfectionMesh(
  maze,
  wallDetailMaterial,
  {
    soffitY = MAZE_CEILING_CONFIG.soffitY,
    excludedCutouts = [],
    chunkLayout: providedLayout = null,
  } = {}
) {
  const grid = maze?.grid;
  if (!Array.isArray(grid) || grid.length === 0 || !wallDetailMaterial) {
    return null;
  }

  const cutouts = buildCeilingDecalExclusions(maze, excludedCutouts);
  const rows = grid.length;
  const cols = grid[0]?.length || 0;
  const rng = createRng(`${maze.seed ?? maze.id ?? 'maze'}-ceiling-detail-v1`);
  const seedNum =
    Math.round(normalizeWeatherSeed(maze.seed ?? maze.id ?? 'maze') * 179) +
    1409;
  const zoneSeedA = seedNum + 271;
  const zoneSeedB = seedNum + 643;
  const placements = [];
  const cellVariantHistory = new Map();
  const variantCounts = new Map();

  const isSpecialCell = (r, c) =>
    (maze.start && maze.start.row === r && maze.start.col === c) ||
    (maze.exit && maze.exit.row === r && maze.exit.col === c);

  const ribHalf = MAZE_CEILING_CONFIG.ribWidth * 0.5; // 0.21m on odd rows
  const beamHalf = MAZE_CEILING_CONFIG.beamWidth * 0.5; // 0.39m on even rows/cols
  const halfCell = CELL_SIZE * 0.5;

  for (let r = 1; r < rows - 1; r += 1) {
    for (let c = 1; c < cols - 1; c += 1) {
      if (grid[r][c] !== CELL_TYPES.PATH || isSpecialCell(r, c)) continue;

      const regionalWear = sampleRegionalWear(
        r,
        c,
        rows,
        cols,
        zoneSeedA + 53
      );
      const zoneRoll = sampleRegionalWear(r, c, rows, cols, zoneSeedB + 97);
      const chance = clamp(0.11 + (regionalWear - 0.45) * 0.16, 0.07, 0.22);
      if (rng() > chance) continue;

      const forbidden = new Set();
      for (let dr = -2; dr <= 2; dr += 1) {
        for (let dc = -2; dc <= 2; dc += 1) {
          if (dr === 0 && dc === 0) continue;
          if (
            Math.abs(dr) + Math.abs(dc) > 2 &&
            (Math.abs(dr) > 1 || Math.abs(dc) > 1)
          ) {
            continue;
          }
          const prevList = cellVariantHistory.get(`${r + dr},${c + dc}`);
          if (prevList) {
            for (let k = 0; k < prevList.length; k += 1) {
              forbidden.add(prevList[k]);
            }
          }
        }
      }

      const pool =
        zoneRoll < 0.36
          ? CEILING_SOFFIT_POOLS.cleanCast
          : zoneRoll < 0.68
            ? CEILING_SOFFIT_POOLS.weatheredSeam
            : CEILING_SOFFIT_POOLS.anchorUtility;

      const variant = pickAntiRepeatVariant(
        pool,
        rng,
        forbidden,
        variantCounts
      );

      // Compute clear soffit sub-bay bounds inside this cell (avoiding girder & rib intrusions)
      const xSide = c % 2 === 0 ? (rng() < 0.5 ? -1 : 1) : 0;
      const zSide = rng() < 0.5 ? -1 : 1;
      const bayMinX = xSide > 0 ? beamHalf + 0.08 : -halfCell + 0.42;
      const bayMaxX = xSide < 0 ? -beamHalf - 0.08 : halfCell - 0.42;
      const zCentralHalf = r % 2 === 0 ? beamHalf + 0.08 : ribHalf + 0.06;
      const bayMinZ = zSide > 0 ? zCentralHalf : -halfCell + 0.4;
      const bayMaxZ = zSide < 0 ? -zCentralHalf : halfCell - 0.4;

      const baySpanX = Math.max(0.2, bayMaxX - bayMinX);
      const baySpanZ = Math.max(0.2, bayMaxZ - bayMinZ);

      let halfW = 0.5 + rng() * 0.44;
      let halfD = 0.46 + rng() * 0.4;
      if (variant === 7 || variant === 14) {
        halfW = 0.38 + rng() * 0.28;
        halfD = 0.38 + rng() * 0.28;
      } else if (variant === 3 || variant === 9) {
        halfW = 0.58 + rng() * 0.44;
        halfD = 0.44 + rng() * 0.38;
      }

      const rot = rng() * Math.PI * 2;
      const absCos = Math.abs(Math.cos(rot));
      const absSin = Math.abs(Math.sin(rot));

      // Shrink proportionally if needed so rotated quad fits cleanly inside the coffer sub-bay
      let extX = halfW * absCos + halfD * absSin;
      let extZ = halfW * absSin + halfD * absCos;
      const maxFitScale = Math.min(
        1,
        (baySpanX * 0.46) / Math.max(0.05, extX),
        (baySpanZ * 0.46) / Math.max(0.05, extZ)
      );
      if (maxFitScale < 1) {
        halfW *= maxFitScale;
        halfD *= maxFitScale;
        extX *= maxFitScale;
        extZ *= maxFitScale;
      }

      const bayMidX = (bayMinX + bayMaxX) * 0.5;
      const bayMidZ = (bayMinZ + bayMaxZ) * 0.5;
      const maxJitterX = Math.max(0.02, baySpanX * 0.5 - extX - 0.03);
      const maxJitterZ = Math.max(0.02, baySpanZ * 0.5 - extZ - 0.03);

      const shiftX = bayMidX + (rng() * 2 - 1) * maxJitterX;
      const shiftZ = bayMidZ + (rng() * 2 - 1) * maxJitterZ;
      const flipU = rng() < 0.5;
      const flipV = rng() < 0.5;
      const tint = 0.8 + rng() * 0.18;
      const warmth = (rng() - 0.5) * 0.05;
      const alpha = 0.24 + rng() * 0.3;

      if (cutouts.length > 0) {
        const world = gridToWorld(r, c, maze);
        if (!world) continue;
        const qCx = world.x + shiftX;
        const qCz = world.z + shiftZ;
        if (
          doesRectOverlapXZCutouts(
            qCx,
            qCz,
            extX + 0.05,
            extZ + 0.05,
            cutouts
          )
        ) {
          continue;
        }
      }

      placements.push({
        r,
        c,
        variant,
        halfW,
        halfD,
        shiftX,
        shiftZ,
        rot,
        flipU,
        flipV,
        tint,
        warmth,
        alpha,
      });

      cellVariantHistory.set(`${r},${c}`, [variant]);
      variantCounts.set(variant, (variantCounts.get(variant) || 0) + 1);
    }
  }

  if (placements.length === 0) {
    return null;
  }

  const chunkLayout = providedLayout || createMazeChunkLayout(maze);
  const count = placements.length;
  const positions = new Float32Array(count * 4 * 3);
  const normals = new Float32Array(count * 4 * 3);
  const uvs = new Float32Array(count * 4 * 2);
  const colors = new Float32Array(count * 4 * 4);
  const variantIndices = new Uint8Array(count);
  const quadChunkIndices = new Uint16Array(count);

  const yCeilingDecal = soffitY - 0.008;

  for (let i = 0; i < count; i += 1) {
    const p = placements[i];
    const world = gridToWorld(p.r, p.c, maze);
    if (!world) continue;

    variantIndices[i] = p.variant;
    const cx = world.x + p.shiftX;
    const cz = world.z + p.shiftZ;
    quadChunkIndices[i] = chunkLayout.getChunkIndex(world.x, world.z);
    const cosR = Math.cos(p.rot);
    const sinR = Math.sin(p.rot);

    const corners = [
      [-p.halfW, -p.halfD],
      [p.halfW, -p.halfD],
      [p.halfW, p.halfD],
      [-p.halfW, p.halfD],
    ];

    const vBase = i * 4;
    for (let k = 0; k < 4; k += 1) {
      const [lx, lz] = corners[k];
      const rx = lx * cosR - lz * sinR;
      const rz = lx * sinR + lz * cosR;
      const vIdx = (vBase + k) * 3;
      positions[vIdx] = cx + rx;
      positions[vIdx + 1] = yCeilingDecal;
      positions[vIdx + 2] = cz + rz;
      normals[vIdx] = 0;
      normals[vIdx + 1] = -1;
      normals[vIdx + 2] = 0;
    }

    writeQuadUvs(
      uvs,
      vBase * 2,
      WALL_DETAIL_ATLAS_UVS[p.variant],
      p.flipU,
      p.flipV
    );
    writeQuadRgba(
      colors,
      vBase * 4,
      clamp(p.tint + p.warmth, 0.7, 1.02),
      clamp(p.tint, 0.7, 1.02),
      clamp(p.tint - p.warmth * 0.6, 0.7, 1.02),
      p.alpha
    );
  }

  return buildChunkedDecalLayerNode({
    maze,
    layerName: 'maze-ceiling-imperfections',
    count,
    positions,
    normals,
    uvs,
    colors,
    variantIndices,
    quadChunkIndices,
    material: wallDetailMaterial,
    chunkLayout,
  });
}
