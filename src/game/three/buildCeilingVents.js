import * as THREE from 'three';
import { CELL_TYPES } from '../generation/mazeConfig';
import { CELL_SIZE, gridToWorld } from '../world/worldCoords';
import { MAZE_CEILING_CONFIG } from './buildMazeCeiling';
import {
  FACE_BOT,
  FACE_TOP,
  buildMergedBoxesWithCulling,
  countKeptBoxTriangles,
} from './geometryOptimization';
import {
  buildChunkedLayerNode,
  createMazeChunkLayout,
  shouldChunkLayer,
  splitAxisAlignedBoxToChunks,
} from './spatialChunking';
import {
  DEFAULT_RENDER_QUALITY_PRESET,
  RENDER_QUALITY_PRESETS,
  normalizeQualityPreset,
} from './renderConfig';
import {
  MAX_CACHED_QUALITY_PRESETS,
  applyMaterialTierToObject3D,
  createTieredMaterial,
  disposeMaterialWithTierPeer,
  disposeTextureSafely,
  getActiveSharedPoolOwnerCount,
  getMaterialForQualityTier,
  isSharedResource,
  isTextureDisposed,
  markSharedResource,
  registerSharedPoolClearer,
  registerTextureAnisotropySyncer,
  runChunkedRowsAsync,
} from './sharedResources';

/**
 * Industrial ceiling ventilation grilles & overhead HVAC ductwork builder
 * for THE ABYSS Android.
 *
 * Ported from reference/web-initial-3d-scene/src/game/three/buildCeilingVents.js
 * with pure Uint8Array-backed procedural galvanized zinc-steel DataTextures
 * (zero CanvasTexture), strict vertical clearance (`y >= 3.06m`), shaft cutout
 * avoidance, merged/spatially-chunked draw calls, and live quality-preset sync.
 */

export const CEILING_VENT_CONFIG = Object.freeze({
  minClearanceY: 3.06,
  trunkWidth: 0.46,
  trunkHeight: 0.24,
  trunkCenterY: 3.44,
  grilleRecessDepth: 0.06,
  grilleFrameThickness: 0.045,
});

export const CEILING_VENT_PALETTE = Object.freeze({
  ductMetal: 0x5c6d82,
  hardwareSteel: 0x3b495c,
  cavityDark: 0x0b1018,
});

const GALVANIZED_SIZES = Object.freeze({
  performance: 64,
  balanced: 128,
  high: 256,
});

const ventTexturePool = new Map();
const ventPresetLastUsed = new Map();
const inFlightVentWarmers = new Map();
let ventLruSeq = 0;

function touchVentPresetLru(presetId) {
  ventLruSeq += 1;
  ventPresetLastUsed.set(presetId, ventLruSeq);
}

function isVentBundleUsable(bundle) {
  return Boolean(
    bundle &&
      !bundle.disposed &&
      bundle.map &&
      !isTextureDisposed(bundle.map) &&
      (!bundle.roughnessMap || !isTextureDisposed(bundle.roughnessMap)) &&
      (!bundle.bumpMap || !isTextureDisposed(bundle.bumpMap))
  );
}

function disposeVentBundle(bundle) {
  if (!bundle || bundle.disposed) return;
  bundle.disposed = true;
  disposeTextureSafely(bundle.map);
  disposeTextureSafely(bundle.roughnessMap);
  disposeTextureSafely(bundle.bumpMap);
}

function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

function hash2i(ix, iy, seed = 701) {
  let h = (ix * 374761393 + iy * 668265263 + seed * 1442695041) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h = h ^ (h >>> 16);
  return (h >>> 0) / 4294967295;
}

function createVentDataTexture(data, size, { srgb, anisotropy, qualityPreset }) {
  const tex = new THREE.DataTexture(
    data,
    size,
    size,
    THREE.RGBAFormat,
    THREE.UnsignedByteType
  );
  tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.anisotropy = Math.max(1, anisotropy || 1);
  tex.flipY = false;
  tex.userData = { qualityPreset, isDisposed: false };
  tex.needsUpdate = true;
  return markSharedResource(tex);
}

function createGalvanizedBuildState(presetId) {
  const size = GALVANIZED_SIZES[presetId] || 64;
  const preset = RENDER_QUALITY_PRESETS[presetId];
  const anisotropy = preset?.textures?.anisotropyCap ?? 1;
  const generateDetailMaps = presetId !== 'performance';

  const albedoBytes = new Uint8Array(size * size * 4);
  const roughBytes = generateDetailMaps ? new Uint8Array(size * size * 4) : null;
  const bumpBytes = generateDetailMaps ? new Uint8Array(size * size * 4) : null;
  const cellFreq = 10;

  const processRows = (startY, endY) => {
    for (let y = startY; y < endY; y += 1) {
      const v = y / size;
      const cy = Math.floor(v * cellFreq);
      const seamV = Math.min(v % 0.5, 0.5 - (v % 0.5)) * size;
      for (let x = 0; x < size; x += 1) {
        const u = x / size;
        const cx = Math.floor(u * cellFreq);
        const seamU = Math.min(u % 0.5, 0.5 - (u % 0.5)) * size;

        // Galvanized zinc crystal spangle + fine brushed sheet streak
        const crystalA = hash2i(cx, cy, 211);
        const crystalB = hash2i((cx + 1) % cellFreq, (cy + 1) % cellFreq, 241);
        const fx = (u * cellFreq) % 1;
        const fy = (v * cellFreq) % 1;
        const spangle = (fx + fy > 1 ? crystalB : crystalA) - 0.5;
        const brush = (hash2i(x >> 1, y, 307) - 0.5) * 0.08;
        const grime =
          (hash2i(Math.floor(u * 4), Math.floor(v * 4), 409) - 0.5) * 0.14;

        const seamDist = Math.min(seamU, seamV);
        const seamGroove = seamDist < 1.6 ? (1 - seamDist / 1.6) * 0.28 : 0;

        const lum = clamp(
          0.74 + spangle * 0.14 + brush + grime - seamGroove,
          0.35,
          0.95
        );

        const p = (y * size + x) * 4;
        const rCol = clamp(Math.round((lum - 0.015) * 255), 0, 255);
        const gCol = clamp(Math.round(lum * 255), 0, 255);
        const bCol = clamp(Math.round((lum + 0.025) * 255), 0, 255);

        albedoBytes[p] = rCol;
        albedoBytes[p + 1] = gCol;
        albedoBytes[p + 2] = bCol;
        albedoBytes[p + 3] = 255;

        if (generateDetailMaps) {
          const rough = clamp(
            0.58 - spangle * 0.12 - grime * 0.18 + seamGroove * 0.35,
            0.34,
            0.92
          );
          const bump = clamp(
            0.56 + spangle * 0.16 + brush * 0.8 - seamGroove * 0.65,
            0.1,
            0.95
          );
          const rv = Math.round(rough * 255);
          const bv = Math.round(bump * 255);

          roughBytes[p] = rv;
          roughBytes[p + 1] = rv;
          roughBytes[p + 2] = rv;
          roughBytes[p + 3] = 255;

          bumpBytes[p] = bv;
          bumpBytes[p + 1] = bv;
          bumpBytes[p + 2] = bv;
          bumpBytes[p + 3] = 255;
        }
      }
    }
  };

  const finalize = () => ({
    map: createVentDataTexture(albedoBytes, size, {
      srgb: true,
      anisotropy,
      qualityPreset: presetId,
    }),
    roughnessMap: generateDetailMaps
      ? createVentDataTexture(roughBytes, size, {
          srgb: false,
          anisotropy,
          qualityPreset: presetId,
        })
      : null,
    bumpMap: generateDetailMaps
      ? createVentDataTexture(bumpBytes, size, {
          srgb: false,
          anisotropy,
          qualityPreset: presetId,
        })
      : null,
    size,
    qualityPreset: presetId,
    disposed: false,
  });

  return { size, processRows, finalize };
}

export function isCeilingVentPresetCached(
  qualityPreset = DEFAULT_RENDER_QUALITY_PRESET
) {
  const presetId = normalizeQualityPreset(qualityPreset);
  const key = `galvanized:${presetId}`;
  return isVentBundleUsable(ventTexturePool.get(key));
}

/**
 * Generates seamless brushed/spangled galvanized zinc-steel albedo, roughness,
 * and bump DataTextures sized per quality preset (64 / 128 / 256).
 */
export function getGalvanizedMetalTextureSet(
  qualityPreset = DEFAULT_RENDER_QUALITY_PRESET
) {
  const presetId = normalizeQualityPreset(qualityPreset);
  const key = `galvanized:${presetId}`;
  const cached = ventTexturePool.get(key);
  if (isVentBundleUsable(cached)) {
    touchVentPresetLru(presetId);
    return cached;
  }
  if (cached) {
    ventTexturePool.delete(key);
  }

  const state = createGalvanizedBuildState(presetId);
  state.processRows(0, state.size);
  const bundle = state.finalize();

  ventTexturePool.set(key, bundle);
  touchVentPresetLru(presetId);
  return bundle;
}

/**
 * Cooperatively warms galvanized vent textures in bounded row slices without
 * blocking the Hermes UI thread. Deduplicates concurrent requests for the same
 * preset and skips GL texture allocation if cancelled before completion.
 */
export async function warmGalvanizedMetalTextureSetAsync(
  qualityPreset = DEFAULT_RENDER_QUALITY_PRESET,
  { shouldCancel = null, budgetMs = 8 } = {}
) {
  const presetId = normalizeQualityPreset(qualityPreset);
  const key = `galvanized:${presetId}`;

  while (true) {
    if (shouldCancel?.()) return null;
    const cached = ventTexturePool.get(key);
    if (isVentBundleUsable(cached)) {
      touchVentPresetLru(presetId);
      return cached;
    }

    const existingPromise = inFlightVentWarmers.get(key);
    if (!existingPromise) break;
    const resolved = await existingPromise;
    if (shouldCancel?.()) return null;
    if (isVentBundleUsable(resolved)) {
      touchVentPresetLru(presetId);
      return resolved;
    }
  }

  const task = (async () => {
    const state = createGalvanizedBuildState(presetId);
    const completed = await runChunkedRowsAsync(state.size, state.processRows, {
      shouldCancel,
      budgetMs,
      maxRowsPerSlice: 32,
      stepRows: 8,
    });
    if (!completed || shouldCancel?.()) {
      return null;
    }

    const latestCached = ventTexturePool.get(key);
    if (isVentBundleUsable(latestCached)) {
      touchVentPresetLru(presetId);
      return latestCached;
    }
    if (latestCached) {
      disposeVentBundle(latestCached);
      ventTexturePool.delete(key);
    }

    const bundle = state.finalize();
    ventTexturePool.set(key, bundle);
    touchVentPresetLru(presetId);
    return bundle;
  })();

  inFlightVentWarmers.set(key, task);
  try {
    return await task;
  } finally {
    if (inFlightVentWarmers.get(key) === task) {
      inFlightVentWarmers.delete(key);
    }
  }
}

export function disposeCeilingVentPools() {
  for (const bundle of ventTexturePool.values()) {
    disposeVentBundle(bundle);
  }
  ventTexturePool.clear();
  ventPresetLastUsed.clear();
  inFlightVentWarmers.clear();
}

export function pruneUnusedCeilingVentPools(
  keepPreset,
  { maxPresets = MAX_CACHED_QUALITY_PRESETS } = {}
) {
  if (getActiveSharedPoolOwnerCount() > 1) return 0;
  const resolvedKeep = normalizeQualityPreset(keepPreset);
  const keepKey = `galvanized:${resolvedKeep}`;
  touchVentPresetLru(resolvedKeep);

  const safeCap = Math.max(1, Math.floor(Number(maxPresets) || 1));
  if (ventTexturePool.size <= safeCap) {
    return 0;
  }

  const evictable = [];
  for (const [key, bundle] of ventTexturePool.entries()) {
    if (key === keepKey) continue;
    const presetId = bundle?.qualityPreset || key.replace('galvanized:', '');
    evictable.push({
      key,
      presetId,
      bundle,
      lastUsed: ventPresetLastUsed.get(presetId) || 0,
    });
  }
  evictable.sort((a, b) => a.lastUsed - b.lastUsed);

  let pruned = 0;
  let currentCount = ventTexturePool.size;
  for (let i = 0; i < evictable.length && currentCount > safeCap; i += 1) {
    const target = evictable[i];
    disposeVentBundle(target.bundle);
    ventTexturePool.delete(target.key);
    ventPresetLastUsed.delete(target.presetId);
    currentCount -= 1;
    pruned += 1;
  }
  return pruned;
}

export function getCeilingVentPoolStats() {
  return {
    entries: ventTexturePool.size,
  };
}

registerSharedPoolClearer(disposeCeilingVentPools);
registerTextureAnisotropySyncer((updateTex) => {
  for (const bundle of ventTexturePool.values()) {
    if (!isVentBundleUsable(bundle)) continue;
    updateTex(bundle.map);
    updateTex(bundle.roughnessMap);
    updateTex(bundle.bumpMap);
  }
});

function overlapsAnyCutout(minX, maxX, minZ, maxZ, cutouts, margin = 0.25) {
  if (!Array.isArray(cutouts) || cutouts.length === 0) return false;
  for (let i = 0; i < cutouts.length; i += 1) {
    const c = cutouts[i];
    if (!c) continue;
    if (
      minX < c.maxX + margin &&
      maxX > c.minX - margin &&
      minZ < c.maxZ + margin &&
      maxZ > c.minZ - margin
    ) {
      return true;
    }
  }
  return false;
}

function buildVentChunkedLayer(
  boxes,
  layerName,
  material,
  chunkLayout,
  { castShadow = false, receiveShadow = false } = {}
) {
  if (!boxes || boxes.length === 0) return null;

  const buckets = chunkLayout.isChunked
    ? Array.from({ length: chunkLayout.totalChunks }, () => [])
    : null;
  let occupiedChunks = 0;

  if (buckets) {
    for (let i = 0; i < boxes.length; i += 1) {
      const box = boxes[i];
      if (box.rx || box.ry || box.rz) {
        const cIdx = chunkLayout.getChunkIndex(box.cx, box.cz);
        if (buckets[cIdx].length === 0) occupiedChunks += 1;
        buckets[cIdx].push(box);
      } else {
        const pieces = splitAxisAlignedBoxToChunks(box, chunkLayout);
        for (let j = 0; j < pieces.length; j += 1) {
          const piece = pieces[j];
          if (buckets[piece.chunkIndex].length === 0) occupiedChunks += 1;
          buckets[piece.chunkIndex].push(piece.item);
        }
      }
    }
  }

  const useChunks = shouldChunkLayer({
    layout: chunkLayout,
    triangleCount: countKeptBoxTriangles(boxes),
    occupiedChunks,
  });

  const chunkEntries = [];
  if (useChunks) {
    for (let cIdx = 0; cIdx < buckets.length; cIdx += 1) {
      if (buckets[cIdx].length === 0) continue;
      const geo = buildMergedBoxesWithCulling(buckets[cIdx], {
        tileUnits: 1.4,
        worldTileUVs: false,
        includeVertexColors: true,
      });
      if (geo) chunkEntries.push({ chunkIndex: cIdx, geometry: geo });
    }
  } else {
    const geo = buildMergedBoxesWithCulling(boxes, {
      tileUnits: 1.4,
      worldTileUVs: false,
      includeVertexColors: true,
    });
    if (geo) chunkEntries.push({ chunkIndex: 0, geometry: geo });
  }

  return buildChunkedLayerNode({
    layerName,
    chunkEntries,
    material,
    castShadow: Boolean(castShadow),
    receiveShadow: Boolean(receiveShadow),
    layout: useChunks ? chunkLayout : { ...chunkLayout, isChunked: false },
  });
}

function getConditionTint(condition) {
  switch (condition) {
    case 'corroded':
      return { r: 0.84, g: 0.68, b: 0.56 };
    case 'dusty':
      return { r: 0.78, g: 0.79, b: 0.8 };
    case 'damaged':
      return { r: 0.88, g: 0.85, b: 0.82 };
    default:
      return { r: 0.96, g: 0.98, b: 1.0 };
  }
}

/**
 * Builds ceiling-mounted HVAC ductwork trunks, sleeve collars, trapeze hangers,
 * branch takeoffs, and 4 weathered architectural vent grille types strictly
 * above `y >= 3.06m`.
 */
export function buildCeilingVents(
  maze,
  {
    qualityPreset = DEFAULT_RENDER_QUALITY_PRESET,
    chunkLayout: providedChunkLayout = null,
    excludedCutouts = [],
  } = {}
) {
  const grid = maze?.grid;
  if (!Array.isArray(grid) || grid.length === 0) return null;

  const rows = grid.length;
  const cols = Array.isArray(grid[0]) ? grid[0].length : 0;
  if (cols === 0) return null;

  const preset = normalizeQualityPreset(qualityPreset);
  const chunkLayout = providedChunkLayout || createMazeChunkLayout(maze);
  const soffitY = MAZE_CEILING_CONFIG.soffitY; // 3.60m
  const beamWidth = MAZE_CEILING_CONFIG.beamWidth; // 0.78m

  const ductBoxes = [];
  const hardwareBoxes = [];
  const cavityBoxes = [];
  const ductTrunks = [];
  const ventMetadata = [];

  // -------------------------------------------------------------------------
  // 1. Main Overhead Sheet-Metal HVAC Trunks (X-runs and Z-runs, y = 3.32..3.56)
  // -------------------------------------------------------------------------
  const trunkW = CEILING_VENT_CONFIG.trunkWidth;
  const trunkH = CEILING_VENT_CONFIG.trunkHeight;
  const trunkY = CEILING_VENT_CONFIG.trunkCenterY;
  const rowStride = rows >= 25 ? 6 : 4;
  const colStride = cols >= 25 ? 6 : 4;

  // X-axis main trunks running offset from odd corridor centers (clears center lights)
  for (let r = 3; r <= rows - 3; r += rowStride) {
    const wpStart = gridToWorld(r, 1, maze);
    const wpEnd = gridToWorld(r, cols - 2, maze);
    if (!wpStart || !wpEnd) continue;

    const zLine = wpStart.z + 1.05;
    let segStartX = null;

    for (let c = 1; c <= cols - 2; c += 1) {
      const cellPos = gridToWorld(r, c, maze);
      if (!cellPos) continue;
      const cellMinX = cellPos.x - CELL_SIZE * 0.5;
      const cellMaxX = cellPos.x + CELL_SIZE * 0.5;
      const blocked = overlapsAnyCutout(
        cellMinX,
        cellMaxX,
        zLine - trunkW * 0.5,
        zLine + trunkW * 0.5,
        excludedCutouts,
        0.35
      );

      if (!blocked) {
        if (segStartX === null) segStartX = cellMinX + 0.2;
      }
      if ((blocked || c === cols - 2) && segStartX !== null) {
        const segEndX = blocked ? cellMinX - 0.15 : cellMaxX - 0.2;
        const segLen = segEndX - segStartX;
        if (segLen >= 2.4) {
          const cx = (segStartX + segEndX) * 0.5;
          ductBoxes.push({
            cx,
            cy: trunkY,
            cz: zLine,
            sx: segLen,
            sy: trunkH,
            sz: trunkW,
            shade: 0.94,
            cullFaces: FACE_TOP,
          });
          ductTrunks.push({
            axis: 'x',
            minX: segStartX,
            maxX: segEndX,
            minZ: zLine - trunkW * 0.5,
            maxZ: zLine + trunkW * 0.5,
            y: trunkY,
          });

          // Flange collars & trapeze hanger brackets every 4m along trunk
          for (let fx = segStartX + 1.4; fx < segEndX - 1.0; fx += CELL_SIZE) {
            hardwareBoxes.push(
              {
                cx: fx,
                cy: trunkY,
                cz: zLine,
                sx: 0.08,
                sy: trunkH + 0.05,
                sz: trunkW + 0.06,
                shade: 0.86,
              },
              {
                cx: fx,
                cy: trunkY + trunkH * 0.5 + 0.05,
                cz: zLine - trunkW * 0.5 - 0.03,
                sx: 0.04,
                sy: 0.14,
                sz: 0.04,
                shade: 0.78,
              },
              {
                cx: fx,
                cy: trunkY + trunkH * 0.5 + 0.05,
                cz: zLine + trunkW * 0.5 + 0.03,
                sx: 0.04,
                sy: 0.14,
                sz: 0.04,
                shade: 0.78,
              }
            );
          }
        }
        segStartX = null;
      }
    }
  }

  // Z-axis secondary cross-trunks (slightly lower offset to cross X trunks cleanly)
  for (let c = 3; c <= cols - 3; c += colStride) {
    const wpStart = gridToWorld(1, c, maze);
    const wpEnd = gridToWorld(rows - 2, c, maze);
    if (!wpStart || !wpEnd) continue;

    const xLine = wpStart.x - 1.05;
    let segStartZ = null;
    const zTrunkY = trunkY - 0.04;

    for (let r = 1; r <= rows - 2; r += 1) {
      const cellPos = gridToWorld(r, c, maze);
      if (!cellPos) continue;
      const cellMinZ = cellPos.z - CELL_SIZE * 0.5;
      const cellMaxZ = cellPos.z + CELL_SIZE * 0.5;
      const blocked = overlapsAnyCutout(
        xLine - trunkW * 0.5,
        xLine + trunkW * 0.5,
        cellMinZ,
        cellMaxZ,
        excludedCutouts,
        0.35
      );

      if (!blocked) {
        if (segStartZ === null) segStartZ = cellMinZ + 0.2;
      }
      if ((blocked || r === rows - 2) && segStartZ !== null) {
        const segEndZ = blocked ? cellMinZ - 0.15 : cellMaxZ - 0.2;
        const segLen = segEndZ - segStartZ;
        if (segLen >= 2.4) {
          const cz = (segStartZ + segEndZ) * 0.5;
          ductBoxes.push({
            cx: xLine,
            cy: zTrunkY,
            cz,
            sx: trunkW * 0.88,
            sy: trunkH * 0.9,
            sz: segLen,
            shade: 0.9,
            cullFaces: FACE_TOP,
          });
          ductTrunks.push({
            axis: 'z',
            minX: xLine - trunkW * 0.44,
            maxX: xLine + trunkW * 0.44,
            minZ: segStartZ,
            maxZ: segEndZ,
            y: zTrunkY,
          });

          for (let fz = segStartZ + 1.6; fz < segEndZ - 1.0; fz += CELL_SIZE) {
            hardwareBoxes.push({
              cx: xLine,
              cy: zTrunkY,
              cz: fz,
              sx: trunkW * 0.96,
              sy: trunkH * 0.98,
              sz: 0.08,
              shade: 0.84,
            });
          }
        }
        segStartZ = null;
      }
    }
  }

  // -------------------------------------------------------------------------
  // 2. Architectural Ceiling Ventilation Grilles (4 Types x 4 Conditions)
  // -------------------------------------------------------------------------
  const ventTypes = ['double_louver', 'square_diffuser', 'linear_slot', 'damper_hatch'];
  const ventConditions = ['intact', 'dusty', 'damaged', 'corroded'];
  const maxVents = rows >= 35 ? 110 : rows >= 21 ? 64 : 28;

  for (let r = 1; r <= rows - 2; r += 1) {
    if (ventMetadata.length >= maxVents) break;
    for (let c = 1; c <= cols - 2; c += 1) {
      if (ventMetadata.length >= maxVents) break;
      if (grid[r][c] !== CELL_TYPES.PATH) continue;

      // Deterministic ~26% placement across walkable ceiling bays
      const pick = hash2i(r, c, 919);
      if (pick > 0.27) continue;

      const wp = gridToWorld(r, c, maze);
      if (!wp) continue;

      // Offset into north or south sub-coffer so vents never clash with odd-row ribs
      // or central cell ceiling lights.
      const subSideZ = hash2i(r, c, 947) > 0.5 ? 1 : -1;
      const subSideX = hash2i(r, c, 971) > 0.5 ? 1 : -1;
      const vx = wp.x + subSideX * 0.72;
      const vz = wp.z + subSideZ * 0.76;

      // Ensure vent clears structural girders and shaft cutouts
      const halfSpan = 0.42;
      if (
        overlapsAnyCutout(
          vx - halfSpan,
          vx + halfSpan,
          vz - halfSpan,
          vz + halfSpan,
          excludedCutouts,
          0.3
        )
      ) {
        continue;
      }

      // Skip if directly intersecting a primary trunk center
      let hitsTrunk = false;
      for (let t = 0; t < ductTrunks.length; t += 1) {
        const tr = ductTrunks[t];
        if (
          vx - halfSpan < tr.maxX + 0.08 &&
          vx + halfSpan > tr.minX - 0.08 &&
          vz - halfSpan < tr.maxZ + 0.08 &&
          vz + halfSpan > tr.minZ - 0.08
        ) {
          hitsTrunk = true;
          break;
        }
      }
      if (hitsTrunk) continue;

      const typeIdx = Math.floor(hash2i(r, c, 1009) * ventTypes.length) % ventTypes.length;
      const condRoll = hash2i(r, c, 1031);
      const condition =
        condRoll < 0.46
          ? ventConditions[0]
          : condRoll < 0.72
            ? ventConditions[1]
            : condRoll < 0.88
              ? ventConditions[2]
              : ventConditions[3];
      const ventType = ventTypes[typeIdx];
      const tint = getConditionTint(condition);

      const gw = ventType === 'linear_slot' ? 0.92 : ventType === 'double_louver' ? 0.78 : 0.66;
      const gd = ventType === 'linear_slot' ? 0.34 : ventType === 'double_louver' ? 0.52 : 0.66;
      const frameThick = CEILING_VENT_CONFIG.grilleFrameThickness;
      const frameH = 0.055;
      const frameCy = soffitY - frameH * 0.5; // 3.5725m -> strictly >= 3.06m

      // Dark recessed plenum cavity backing
      cavityBoxes.push({
        cx: vx,
        cy: soffitY - 0.015,
        cz: vz,
        sx: Math.max(0.18, gw - frameThick * 1.4),
        sy: 0.03,
        sz: Math.max(0.18, gd - frameThick * 1.4),
        shade: 1.0,
        cullFaces: FACE_TOP,
      });

      // Outer sheet-metal perimeter flange frame (4 bars)
      ductBoxes.push(
        {
          cx: vx,
          cy: frameCy,
          cz: vz - (gd - frameThick) * 0.5,
          sx: gw,
          sy: frameH,
          sz: frameThick,
          r: tint.r,
          g: tint.g,
          b: tint.b,
          cullFaces: FACE_TOP,
        },
        {
          cx: vx,
          cy: frameCy,
          cz: vz + (gd - frameThick) * 0.5,
          sx: gw,
          sy: frameH,
          sz: frameThick,
          r: tint.r,
          g: tint.g,
          b: tint.b,
          cullFaces: FACE_TOP,
        },
        {
          cx: vx - (gw - frameThick) * 0.5,
          cy: frameCy,
          cz: vz,
          sx: frameThick,
          sy: frameH,
          sz: Math.max(0.1, gd - frameThick * 2),
          r: tint.r * 0.96,
          g: tint.g * 0.96,
          b: tint.b * 0.96,
          cullFaces: FACE_TOP,
        },
        {
          cx: vx + (gw - frameThick) * 0.5,
          cy: frameCy,
          cz: vz,
          sx: frameThick,
          sy: frameH,
          sz: Math.max(0.1, gd - frameThick * 2),
          r: tint.r * 0.96,
          g: tint.g * 0.96,
          b: tint.b * 0.96,
          cullFaces: FACE_TOP,
        }
      );

      // Louver slats / diffuser blades / damper vane (hardware layer)
      const innerW = Math.max(0.16, gw - frameThick * 2);
      const innerD = Math.max(0.16, gd - frameThick * 2);
      const slatY = soffitY - 0.04;

      if (ventType === 'double_louver' || ventType === 'linear_slot') {
        const slatCount = ventType === 'linear_slot' ? 3 : 4;
        for (let s = 0; s < slatCount; s += 1) {
          const frac = (s + 0.5) / slatCount - 0.5;
          const isBent = condition === 'damaged' && s === 1;
          hardwareBoxes.push({
            cx: vx,
            cy: slatY - (isBent ? 0.025 : 0),
            cz: vz + frac * innerD * 0.86,
            sx: innerW * 0.96,
            sy: 0.014,
            sz: 0.042,
            rx: isBent ? 0.62 : 0.34,
            rz: isBent ? 0.14 : 0,
            r: tint.r * 0.92,
            g: tint.g * 0.92,
            b: tint.b * 0.92,
          });
        }
      } else if (ventType === 'square_diffuser') {
        // Concentric stepped HVAC supply diffuser rings
        for (const scale of [0.68, 0.36]) {
          hardwareBoxes.push({
            cx: vx,
            cy: slatY - (1 - scale) * 0.025,
            cz: vz,
            sx: innerW * scale,
            sy: 0.018,
            sz: innerD * scale,
            r: tint.r * 0.94,
            g: tint.g * 0.94,
            b: tint.b * 0.94,
            cullFaces: FACE_TOP,
          });
        }
      } else {
        // Industrial damper hatch with angled steel baffle plate
        const ajar = condition === 'damaged' ? 0.42 : 0.16;
        hardwareBoxes.push({
          cx: vx,
          cy: slatY - 0.03,
          cz: vz,
          sx: innerW * 0.9,
          sy: 0.022,
          sz: innerD * 0.88,
          rx: ajar,
          r: tint.r * 0.9,
          g: tint.g * 0.9,
          b: tint.b * 0.9,
        });
      }

      // Corner mounting flange bolt tabs (4 subtle steel tabs)
      const bxOff = gw * 0.44;
      const bzOff = gd * 0.44;
      hardwareBoxes.push({
        cx: vx - bxOff,
        cy: soffitY - 0.06,
        cz: vz - bzOff,
        sx: 0.035,
        sy: 0.02,
        sz: 0.035,
        shade: 0.72,
        cullFaces: FACE_TOP,
      });

      ventMetadata.push({
        row: r,
        col: c,
        x: vx,
        y: frameCy,
        z: vz,
        width: gw,
        depth: gd,
        type: ventType,
        condition,
        minY: soffitY - 0.12,
      });
    }
  }

  // Guarantee strict clearance verification metadata (never below 3.06m)
  const minVentY = Math.max(
    CEILING_VENT_CONFIG.minClearanceY,
    trunkY - trunkH * 0.5 - 0.05
  );

  const useDetailMaps = preset !== 'performance';
  const useLambert = !useDetailMaps;
  const galvTex = getGalvanizedMetalTextureSet(preset);
  const ductMat = createTieredMaterial(
    {
      color: CEILING_VENT_PALETTE.ductMetal,
      map: galvTex.map,
      roughnessMap: useDetailMaps ? galvTex.roughnessMap : null,
      bumpMap: useDetailMaps ? galvTex.bumpMap : null,
      bumpScale: 0.022,
      roughness: 0.64,
      metalness: 0.56,
      vertexColors: true,
    },
    { useLambert }
  );

  const hardwareMat = createTieredMaterial(
    {
      color: CEILING_VENT_PALETTE.hardwareSteel,
      roughness: 0.72,
      metalness: 0.46,
      vertexColors: true,
    },
    { useLambert }
  );

  const cavityMat = new THREE.MeshBasicMaterial({
    color: CEILING_VENT_PALETTE.cavityDark,
    fog: true,
  });

  const group = new THREE.Group();
  group.name = 'maze-ceiling-vents-group';

  const ductsNode = buildVentChunkedLayer(
    ductBoxes,
    'maze-ceiling-ducts',
    ductMat,
    chunkLayout,
    { castShadow: false, receiveShadow: true }
  );
  const hardwareNode = buildVentChunkedLayer(
    hardwareBoxes,
    'maze-ceiling-duct-hardware',
    hardwareMat,
    chunkLayout,
    { castShadow: false, receiveShadow: true }
  );
  const cavityNode = buildVentChunkedLayer(
    cavityBoxes,
    'maze-ceiling-vent-cavities',
    cavityMat,
    chunkLayout,
    { castShadow: false, receiveShadow: false }
  );

  if (ductsNode) group.add(ductsNode);
  if (hardwareNode) group.add(hardwareNode);
  if (cavityNode) group.add(cavityNode);

  group.userData = {
    isCeilingVents: true,
    ductsNode,
    hardwareNode,
    cavityNode,
    ductMat,
    hardwareMat,
    cavityMat,
    vents: ventMetadata,
    ductTrunks,
    ventCount: ventMetadata.length,
    trunkCount: ductTrunks.length,
    minClearanceY: minVentY,
    beamWidth,
  };

  syncCeilingVentsQuality(group, preset);
  return group;
}

/**
 * Updates galvanized metal texture resolution and fine hardware visibility
 * live when the quality preset changes without rebuilding geometry.
 */
export function syncCeilingVentsQuality(
  ventsGroup,
  qualityPreset = DEFAULT_RENDER_QUALITY_PRESET
) {
  if (!ventsGroup || !ventsGroup.userData?.isCeilingVents) return;
  const preset = normalizeQualityPreset(qualityPreset);
  const ud = ventsGroup.userData;

  const useDetailMaps = preset !== 'performance';
  const useLambert = !useDetailMaps;

  if (ud.hardwareNode) {
    ud.hardwareNode.visible = useDetailMaps;
  }

  applyMaterialTierToObject3D(ventsGroup, useLambert);
  if (ud.ductMat) {
    ud.ductMat = getMaterialForQualityTier(ud.ductMat, useLambert);
  }
  if (ud.hardwareMat) {
    ud.hardwareMat = getMaterialForQualityTier(ud.hardwareMat, useLambert);
  }

  const galvTex = getGalvanizedMetalTextureSet(preset);
  if (ud.ductMat && galvTex) {
    let defineChanged = false;
    if (ud.ductMat.map !== galvTex.map) {
      if (Boolean(ud.ductMat.map) !== Boolean(galvTex.map)) {
        defineChanged = true;
      }
      ud.ductMat.map = galvTex.map;
    }
    const targetRoughness =
      useDetailMaps && !ud.ductMat.isMeshLambertMaterial
        ? galvTex.roughnessMap || null
        : null;
    if ('roughnessMap' in ud.ductMat && ud.ductMat.roughnessMap !== targetRoughness) {
      if (Boolean(ud.ductMat.roughnessMap) !== Boolean(targetRoughness)) {
        defineChanged = true;
      }
      ud.ductMat.roughnessMap = targetRoughness;
    }
    const targetBump =
      useDetailMaps && !ud.ductMat.isMeshLambertMaterial
        ? galvTex.bumpMap || null
        : null;
    if ('bumpMap' in ud.ductMat && ud.ductMat.bumpMap !== targetBump) {
      if (Boolean(ud.ductMat.bumpMap) !== Boolean(targetBump)) {
        defineChanged = true;
      }
      ud.ductMat.bumpMap = targetBump;
    }
    if (defineChanged) ud.ductMat.needsUpdate = true;
  }
}

export function disposeCeilingVents(ventsGroup) {
  if (!ventsGroup) return false;
  const disposedGeos = new Set();
  const disposedMats = new Set();

  ventsGroup.traverse((node) => {
    if (node.geometry && !isSharedResource(node.geometry) && !disposedGeos.has(node.geometry)) {
      disposedGeos.add(node.geometry);
      try {
        node.geometry.dispose?.();
      } catch {
        // Ignore already-disposed geometries.
      }
    }
    if (node.material) {
      const mats = Array.isArray(node.material) ? node.material : [node.material];
      for (let i = 0; i < mats.length; i += 1) {
        const m = mats[i];
        if (m && !isSharedResource(m) && !disposedMats.has(m)) {
          disposedMats.add(m);
          disposeMaterialWithTierPeer(m);
        }
      }
    }
  });

  if (ventsGroup.parent) {
    ventsGroup.parent.remove(ventsGroup);
  }
  ventsGroup.clear();
  return true;
}
