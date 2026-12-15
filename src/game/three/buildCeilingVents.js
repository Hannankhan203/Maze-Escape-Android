import * as THREE from 'three';
import { CELL_TYPES } from '../generation/mazeConfig';
import { CELL_SIZE, gridToWorld } from '../world/worldCoords';
import { createRng, hashSeed } from '../../utils/rng';
import { MAZE_CEILING_CONFIG } from './buildMazeCeiling';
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
  buildChunkedLayerNode,
  createMazeChunkLayout,
  shouldChunkLayer,
  splitAxisAlignedBoxToChunks,
} from './spatialChunking';
import {
  DEFAULT_RENDER_QUALITY_PRESET,
  normalizeQualityPreset,
  shouldUseBumpMaps,
  shouldUseRoughnessMaps,
} from './renderConfig';
import { shouldUseSurfaceDetailMaps } from './mazeSurfaceTextures';
import {
  MAX_CACHED_QUALITY_PRESETS,
  applyMaterialTierToObject3D,
  createTieredMaterial,
  disposeMaterialWithTierPeer,
  getMaterialForQualityTier,
  isSharedResource,
  markSharedResource,
  nowMs,
  registerSharedPoolClearer,
  yieldToEventLoop,
} from './sharedResources';

/**
 * Overhead industrial ceiling ventilation ductwork & architectural vent grilles
 * for THE ABYSS Android (P03: Environmental Prop #18).
 *
 * Ported faithfully from the authoritative web reference into Android's native
 * Three.js / expo-gl architecture (zero CanvasTexture, zero onBeforeCompile,
 * zero external models/textures, zero dynamic lights):
 * - Shared procedural galvanized sheet-metal DataTexture set (Voronoi zinc
 *   spangle, directional brushed grain, lap panel seams, rivet dimples,
 *   cross-brake creases, oxidation accents, plus roughnessMap on balanced/high
 *   and bumpMap on high) with cooperative async warming & bounded LRU pooling.
 * - Girder-flank main X-trunks (y = 3.12..3.35m, strictly below 3.36m shear
 *   drop panels and 3.38m transverse ribs) segmented cleanly between
 *   perpendicular concrete girders with bolted beam-sleeve escutcheon collars,
 *   flange slip joints, trapeze hanger rods + angle cradles, and lateral
 *   cantilever brackets.
 * - Stepped under-rib secondary Z-trunks (y = 3.11..3.33m) with flanged X/Z
 *   cross-plenum manifolds and corner angle gussets.
 * - Connected branch takeoffs (T-takeoff collar -> stepped concentric reducer
 *   -> Z-branch -> optional 90-deg mitered elbow + X-branch -> upper plenum
 *   boot / riser) terminating in 4 architectural ceiling vent grille designs:
 *     1. `louvered_supply` (angled blades, center mullion; bent/missing blades
 *        on damaged/corroded units)
 *     2. `return_grille` (2x2 sub-panel grid frame with horizontal bars)
 *     3. `egg_crate` (modular criss-cross diffuser matrix)
 *     4. `damper_hatch` (riveted inspection access hatch + balancing lever tab)
 * - 4 weathering states (`intact`, `aged`, `damaged`, `corroded`).
 * - Strict vertical player/camera clearance (`y >= 3.06m`) and clean avoidance
 *   of elevator shaft cutouts and P02 overhead hazard decoys.
 * - Stores exact per-box AABB bounds (`storeBoxBounds: true`) so #19 electrical
 *   conduits can route cleanly around every duct trunk, flange, hanger, and grille.
 */

export const CEILING_VENT_CLEARANCE_MIN_Y = 3.06;

export const CEILING_VENT_TYPES = Object.freeze([
  'louvered_supply',
  'return_grille',
  'egg_crate',
  'damper_hatch',
]);

export const CEILING_VENT_CONDITIONS = Object.freeze([
  'intact',
  'aged',
  'damaged',
  'corroded',
]);

export const CEILING_VENT_PALETTE = Object.freeze({
  ductGalvanized: 0x4b5c70,
  ductHardware: 0x263242,
  ventCavity: 0x05080d,
  agedRustTint: 0x6f5949,
  corrodedRustTint: 0x5c3e2e,
});

const GALV_TEXTURE_SIZES = Object.freeze({
  performance: 96,
  balanced: 160,
  high: 256,
});

const galvanizedPool = new Map();
const galvanizedBuildStates = new Map();

function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

function clampByte(v) {
  if (v <= 0) return 0;
  if (v >= 255) return 255;
  return v | 0;
}

function hash2i(ix, iy, seed = 911) {
  let h = (ix * 374761393 + iy * 668265263 + seed * 1442695041) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h = h ^ (h >>> 16);
  return (h >>> 0) / 4294967295;
}

function valueNoiseTileable(u, v, period, seed) {
  const x = u * period;
  const y = v * period;
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = x - x0;
  const fy = y - y0;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);
  const ix0 = ((x0 % period) + period) % period;
  const iy0 = ((y0 % period) + period) % period;
  const ix1 = (ix0 + 1) % period;
  const iy1 = (iy0 + 1) % period;

  const n00 = hash2i(ix0, iy0, seed);
  const n10 = hash2i(ix1, iy0, seed);
  const n01 = hash2i(ix0, iy1, seed);
  const n11 = hash2i(ix1, iy1, seed);

  const nx0 = n00 + (n10 - n00) * sx;
  const nx1 = n01 + (n11 - n01) * sx;
  return nx0 + (nx1 - nx0) * sy;
}

function fbmTileable(u, v, basePeriod, seed, octaves = 3) {
  let value = 0;
  let amp = 0.55;
  let norm = 0;
  let period = basePeriod;
  for (let i = 0; i < octaves; i += 1) {
    value += valueNoiseTileable(u, v, period, seed + i * 193) * amp;
    norm += amp;
    amp *= 0.5;
    period *= 2;
  }
  return norm > 0 ? value / norm : 0.5;
}

function voronoiSpangleTileable(u, v, cells, seed) {
  const x = u * cells;
  const y = v * cells;
  const cx = Math.floor(x);
  const cy = Math.floor(y);
  let bestDist = 999;
  let bestVal = 0.5;

  for (let dy = -1; dy <= 1; dy += 1) {
    for (let dx = -1; dx <= 1; dx += 1) {
      const gx = cx + dx;
      const gy = cy + dy;
      const wx = ((gx % cells) + cells) % cells;
      const wy = ((gy % cells) + cells) % cells;
      const px = gx + hash2i(wx, wy, seed + 17);
      const py = gy + hash2i(wx, wy, seed + 43);
      const ddx = px - x;
      const ddy = py - y;
      const d2 = ddx * ddx + ddy * ddy;
      if (d2 < bestDist) {
        bestDist = d2;
        bestVal = hash2i(wx, wy, seed + 89);
      }
    }
  }
  return { shade: bestVal, edge: Math.sqrt(bestDist) };
}

function createGalvanizedDataTexture(data, size, isSRGB = false) {
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = 1;
  tex.colorSpace = isSRGB ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.needsUpdate = true;
  return markSharedResource(tex);
}

function resolveGalvanizedPresetArg(qualityPresetOrOptions) {
  if (
    qualityPresetOrOptions &&
    typeof qualityPresetOrOptions === 'object' &&
    !Array.isArray(qualityPresetOrOptions)
  ) {
    return normalizeQualityPreset(
      qualityPresetOrOptions.qualityPreset ??
        qualityPresetOrOptions.presetId ??
        DEFAULT_RENDER_QUALITY_PRESET
    );
  }
  return normalizeQualityPreset(qualityPresetOrOptions);
}

function createGalvanizedBuildState(presetId) {
  const size = GALV_TEXTURE_SIZES[presetId] || GALV_TEXTURE_SIZES.performance;
  const needRough = shouldUseRoughnessMaps(presetId);
  const needBump = shouldUseBumpMaps(presetId);
  return {
    presetId,
    size,
    needRough,
    needBump,
    row: 0,
    albedo: new Uint8Array(size * size * 4),
    rough: needRough ? new Uint8Array(size * size * 4) : null,
    bump: needBump ? new Uint8Array(size * size * 4) : null,
  };
}

function processGalvanizedRows(state, endRow) {
  const { size, needRough, needBump, albedo, rough, bump } = state;
  const limit = Math.min(size, endRow);
  const spangleCells = size >= 200 ? 18 : size >= 128 ? 14 : 10;

  for (let y = state.row; y < limit; y += 1) {
    const v = y / size;
    const seamV = Math.abs(v - 0.5);
    const edgeV = Math.min(v, 1 - v);
    const nearHorizSeam = seamV < 0.015 || edgeV < 0.012;
    const lapRidgeV =
      (seamV >= 0.012 && seamV < 0.026) || (edgeV >= 0.01 && edgeV < 0.024);

    // Cross-brake diagonal sheet-metal stiffening creases inside each half-sheet
    const localV = (v * 2) % 1;

    for (let x = 0; x < size; x += 1) {
      const u = x / size;
      const seamU = Math.abs(u - 0.5);
      const edgeU = Math.min(u, 1 - u);
      const nearVertSeam = seamU < 0.014 || edgeU < 0.011;
      const lapRidgeU =
        (seamU >= 0.011 && seamU < 0.024) || (edgeU >= 0.009 && edgeU < 0.022);

      // Voronoi crystalline zinc spangle + brushed directional rolling marks
      const vor = voronoiSpangleTileable(u, v, spangleCells, 317);
      const spangle = (vor.shade - 0.5) * 0.16;
      const crystalEdge = clamp((vor.edge - 0.45) * 0.18, 0, 0.07);
      const brush = (valueNoiseTileable(u * 0.25, v, 36, 409) - 0.5) * 0.075;
      const macroMottle = (fbmTileable(u, v, 6, 523, 3) - 0.5) * 0.14;
      const fineNoise = (hash2i(x, y, 619) - 0.5) * 0.04;

      // Subtle X-pattern cross-brake crease on duct sheet panels
      const localU = (u * 2) % 1;
      const diagA = Math.abs(localU - localV);
      const diagB = Math.abs(localU + localV - 1);
      const crossBrake =
        diagA < 0.02 || diagB < 0.02
          ? 0.032 * (1 - Math.min(diagA, diagB) / 0.02)
          : 0;

      // Localized condensation / rust oxidation patches along panel seams
      const rustMaskRaw = fbmTileable(u, v, 5, 733, 3);
      const seamProximity = nearHorizSeam || nearVertSeam || lapRidgeV || lapRidgeU ? 0.12 : 0;
      const rustAmount = clamp((rustMaskRaw + seamProximity - 0.68) * 3.1, 0, 0.72);

      // Rivet heads spaced along horizontal lap seam
      const rivetSpacing = 1 / 8;
      const rx = ((u + rivetSpacing * 0.5) % rivetSpacing) - rivetSpacing * 0.5;
      const ry = v - 0.532;
      const ry2 = v - 0.036;
      const rivetDist = Math.min(Math.hypot(rx, ry), Math.hypot(rx, ry2));
      const isRivet = rivetDist < 0.0125;
      const rivetHalo = rivetDist >= 0.0125 && rivetDist < 0.02;

      let val =
        0.56 +
        spangle -
        crystalEdge +
        brush +
        macroMottle +
        fineNoise +
        crossBrake;
      let heightVal = 0.5 + spangle * 0.45 + brush * 0.35 + crossBrake * 1.8;

      if (nearHorizSeam || nearVertSeam) {
        val -= 0.18;
        heightVal -= 0.3;
      } else if (lapRidgeV || lapRidgeU) {
        val += 0.045;
        heightVal += 0.12;
      }

      if (isRivet) {
        val += 0.11;
        heightVal += 0.34;
      } else if (rivetHalo) {
        val -= 0.055;
        heightVal -= 0.1;
      }

      val = clamp(val, 0.16, 0.88);

      // Cool zinc-steel base blended gently toward iron-oxide rust in oxidized spots
      let r = val * 0.86;
      let g = val * 0.94;
      let b = val * 1.03;

      if (rustAmount > 0.02) {
        const rustR = 0.44 + fineNoise * 0.3;
        const rustG = 0.25 + fineNoise * 0.2;
        const rustB = 0.16 + fineNoise * 0.12;
        r = r * (1 - rustAmount) + rustR * rustAmount;
        g = g * (1 - rustAmount) + rustG * rustAmount;
        b = b * (1 - rustAmount) + rustB * rustAmount;
        heightVal -= rustAmount * 0.14;
      }

      const idx = (y * size + x) * 4;
      albedo[idx] = clampByte(r * 255);
      albedo[idx + 1] = clampByte(g * 255);
      albedo[idx + 2] = clampByte(b * 255);
      albedo[idx + 3] = 255;

      if (needRough && rough) {
        let rv = 0.52 - spangle * 0.72 + rustAmount * 0.34 + macroMottle * 0.28;
        if (nearHorizSeam || nearVertSeam) rv += 0.18;
        if (isRivet) rv -= 0.1;
        const rb = clampByte(clamp(rv, 0.24, 0.94) * 255);
        rough[idx] = rb;
        rough[idx + 1] = rb;
        rough[idx + 2] = rb;
        rough[idx + 3] = 255;
      }

      if (needBump && bump) {
        const bb = clampByte(clamp(heightVal, 0.05, 0.98) * 255);
        bump[idx] = bb;
        bump[idx + 1] = bb;
        bump[idx + 2] = bb;
        bump[idx + 3] = 255;
      }
    }
  }

  state.row = limit;
}

function finalizeGalvanizedBuildState(state) {
  const { presetId, size, albedo, rough, bump } = state;
  const map = createGalvanizedDataTexture(albedo, size, true);
  const roughnessMap = rough ? createGalvanizedDataTexture(rough, size, false) : null;
  const bumpMap = bump ? createGalvanizedDataTexture(bump, size, false) : null;
  const bundle = {
    presetId,
    size,
    map,
    roughnessMap,
    bumpMap,
    disposed: false,
  };
  galvanizedPool.set(presetId, bundle);
  galvanizedBuildStates.delete(presetId);
  return bundle;
}

export function isCeilingVentPresetCached(
  qualityPreset = DEFAULT_RENDER_QUALITY_PRESET
) {
  const presetId = resolveGalvanizedPresetArg(qualityPreset);
  const cached = galvanizedPool.get(presetId);
  return Boolean(cached && !cached.disposed);
}

/**
 * Cooperatively warms the procedural galvanized sheet-metal DataTexture set in
 * bounded row slices without blocking the JS event loop on Android Hermes.
 */
export async function warmGalvanizedMetalTextureSetAsync(
  qualityPreset = DEFAULT_RENDER_QUALITY_PRESET,
  { shouldCancel = null, budgetMs = 8 } = {}
) {
  const presetId = resolveGalvanizedPresetArg(qualityPreset);
  const cached = galvanizedPool.get(presetId);
  if (cached && !cached.disposed) {
    galvanizedPool.delete(presetId);
    galvanizedPool.set(presetId, cached);
    return cached;
  }

  const isCancelled = () =>
    typeof shouldCancel === 'function' && Boolean(shouldCancel());
  if (isCancelled()) return null;

  let state = galvanizedBuildStates.get(presetId);
  if (!state) {
    state = createGalvanizedBuildState(presetId);
    galvanizedBuildStates.set(presetId, state);
  }

  const rowsPerChunk = state.size >= 200 ? 16 : 24;
  let sliceStart = nowMs();

  while (state.row < state.size) {
    if (isCancelled()) return null;
    processGalvanizedRows(state, state.row + rowsPerChunk);
    if (state.row < state.size && nowMs() - sliceStart >= budgetMs) {
      await yieldToEventLoop();
      if (isCancelled()) return null;
      sliceStart = nowMs();
    }
  }

  return finalizeGalvanizedBuildState(state);
}

export function getGalvanizedMetalTextureSet(
  qualityPreset = DEFAULT_RENDER_QUALITY_PRESET
) {
  const presetId = resolveGalvanizedPresetArg(qualityPreset);
  const cached = galvanizedPool.get(presetId);
  if (cached && !cached.disposed) {
    // Refresh LRU order
    galvanizedPool.delete(presetId);
    galvanizedPool.set(presetId, cached);
    return cached;
  }

  let state = galvanizedBuildStates.get(presetId);
  if (!state) {
    state = createGalvanizedBuildState(presetId);
  }
  processGalvanizedRows(state, state.size);
  return finalizeGalvanizedBuildState(state);
}

export function disposeCeilingVentPools() {
  for (const bundle of galvanizedPool.values()) {
    if (!bundle || bundle.disposed) continue;
    bundle.disposed = true;
    if (bundle.map) {
      bundle.map.userData = { ...(bundle.map.userData || {}), isDisposed: true };
      bundle.map.dispose();
    }
    if (bundle.roughnessMap) {
      bundle.roughnessMap.userData = {
        ...(bundle.roughnessMap.userData || {}),
        isDisposed: true,
      };
      bundle.roughnessMap.dispose();
    }
    if (bundle.bumpMap) {
      bundle.bumpMap.userData = {
        ...(bundle.bumpMap.userData || {}),
        isDisposed: true,
      };
      bundle.bumpMap.dispose();
    }
  }
  galvanizedPool.clear();
  galvanizedBuildStates.clear();
}

export function pruneUnusedCeilingVentPools(
  activeQualityPreset,
  { maxPresets = MAX_CACHED_QUALITY_PRESETS } = {}
) {
  const activeId = resolveGalvanizedPresetArg(activeQualityPreset);
  const limit = Math.max(1, Number.isFinite(maxPresets) ? Math.floor(maxPresets) : 1);
  if (galvanizedPool.has(activeId)) {
    const activeBundle = galvanizedPool.get(activeId);
    galvanizedPool.delete(activeId);
    galvanizedPool.set(activeId, activeBundle);
  }
  let evicted = 0;
  for (const [presetId, bundle] of Array.from(galvanizedPool.entries())) {
    if (galvanizedPool.size <= limit) break;
    if (presetId === activeId) continue;
    if (bundle && !bundle.disposed) {
      bundle.disposed = true;
      if (bundle.map) {
        bundle.map.userData = { ...(bundle.map.userData || {}), isDisposed: true };
        bundle.map.dispose();
      }
      if (bundle.roughnessMap) {
        bundle.roughnessMap.userData = {
          ...(bundle.roughnessMap.userData || {}),
          isDisposed: true,
        };
        bundle.roughnessMap.dispose();
      }
      if (bundle.bumpMap) {
        bundle.bumpMap.userData = {
          ...(bundle.bumpMap.userData || {}),
          isDisposed: true,
        };
        bundle.bumpMap.dispose();
      }
    }
    galvanizedPool.delete(presetId);
    galvanizedBuildStates.delete(presetId);
    evicted += 1;
  }
  return evicted;
}

export function getCeilingVentPoolStats() {
  let textures = 0;
  for (const bundle of galvanizedPool.values()) {
    if (!bundle || bundle.disposed) continue;
    if (bundle.map) textures += 1;
    if (bundle.roughnessMap) textures += 1;
    if (bundle.bumpMap) textures += 1;
  }
  return { presets: galvanizedPool.size, textures };
}

registerSharedPoolClearer(disposeCeilingVentPools);

// =============================================================================
// Geometry & Spatial Helpers
// =============================================================================

function buildMergedVentBoxLayer(
  boxes,
  layerName,
  material,
  chunkLayout,
  tileUnits,
  receiveShadow = true,
  storeBoxBounds = true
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
  });

  const chunkEntries = [];
  if (useChunks) {
    for (let cIdx = 0; cIdx < buckets.length; cIdx += 1) {
      if (buckets[cIdx].length === 0) continue;
      const geo = buildMergedBoxesWithCulling(buckets[cIdx], {
        tileUnits,
        worldTileUVs: true,
        storeBoxBounds,
        includeVertexColors: true,
      });
      if (geo) {
        chunkEntries.push({ chunkIndex: cIdx, geometry: geo });
      }
    }
  } else {
    const geo = buildMergedBoxesWithCulling(boxes, {
      tileUnits,
      worldTileUVs: true,
      storeBoxBounds,
      includeVertexColors: true,
    });
    if (geo) {
      chunkEntries.push({ chunkIndex: 0, geometry: geo });
    }
  }

  return buildChunkedLayerNode({
    layerName,
    chunkEntries,
    material,
    castShadow: false,
    receiveShadow,
    layout: useChunks ? chunkLayout : { ...chunkLayout, isChunked: false },
  });
}

function rectsOverlapXZ(aMinX, aMaxX, aMinZ, aMaxZ, bMinX, bMaxX, bMinZ, bMaxZ) {
  return aMinX < bMaxX && aMaxX > bMinX && aMinZ < bMaxZ && aMaxZ > bMinZ;
}

function rectOverlapsAnyCutout(minX, maxX, minZ, maxZ, cutouts, margin = 0.25) {
  if (!Array.isArray(cutouts) || cutouts.length === 0) return false;
  for (let i = 0; i < cutouts.length; i += 1) {
    const c = cutouts[i];
    if (!c) continue;
    if (
      rectsOverlapXZ(
        minX,
        maxX,
        minZ,
        maxZ,
        c.minX - margin,
        c.maxX + margin,
        c.minZ - margin,
        c.maxZ + margin
      )
    ) {
      return true;
    }
  }
  return false;
}

function collectOverheadDecoyFootprints(maze, overheadDecoysOverride = null) {
  const source =
    overheadDecoysOverride && typeof overheadDecoysOverride === 'object'
      ? overheadDecoysOverride
      : maze?.hazardDecoys && typeof maze.hazardDecoys === 'object'
        ? maze.hazardDecoys
        : null;
  if (!source) return [];

  const rects = [];
  const addLayer = (list, halfExtent) => {
    if (!Array.isArray(list)) return;
    for (let i = 0; i < list.length; i += 1) {
      const d = list[i];
      if (!d) continue;
      let wx = Number.isFinite(d.x) ? d.x : null;
      let wz = Number.isFinite(d.z) ? d.z : null;
      if (
        (wx === null || wz === null) &&
        Number.isInteger(d.row) &&
        Number.isInteger(d.col)
      ) {
        const wp = gridToWorld(d.row, d.col, maze);
        if (wp) {
          wx = wp.x;
          wz = wp.z;
        }
      }
      if (!Number.isFinite(wx) || !Number.isFinite(wz)) continue;
      rects.push({
        minX: wx - halfExtent,
        maxX: wx + halfExtent,
        minZ: wz - halfExtent,
        maxZ: wz + halfExtent,
      });
    }
  };

  // Overhead P02 decoy layers that occupy y >= 2.75m ceiling space
  addLayer(source.waterTankDecoys, 0.95);
  addLayer(source.suspendedMachineryDecoys, 0.95);
  addLayer(source.ventilationDuctDecoys, 0.85);
  addLayer(source.ceilingCollapseDecoys, 0.95);
  addLayer(source.fallingPipesDecoys, 0.85);

  return rects;
}

/**
 * Splits a 1D span `[start, end]` around any overlapping exclusion intervals
 * along the span axis, returning remaining safe sub-intervals >= `minLen`.
 */
function splitSpanAroundExclusions(
  start,
  end,
  fixedCenter,
  fixedHalfWidth,
  axis,
  exclusions,
  margin,
  minLen
) {
  let intervals = [{ a: start, b: end }];
  if (!Array.isArray(exclusions) || exclusions.length === 0) {
    return intervals.filter((iv) => iv.b - iv.a >= minLen);
  }

  for (let i = 0; i < exclusions.length; i += 1) {
    const ex = exclusions[i];
    if (!ex) continue;
    const crossMin = axis === 'x' ? ex.minZ - margin : ex.minX - margin;
    const crossMax = axis === 'x' ? ex.maxZ + margin : ex.maxX + margin;
    if (
      fixedCenter + fixedHalfWidth <= crossMin ||
      fixedCenter - fixedHalfWidth >= crossMax
    ) {
      continue;
    }
    const cutA = axis === 'x' ? ex.minX - margin : ex.minZ - margin;
    const cutB = axis === 'x' ? ex.maxX + margin : ex.maxZ + margin;

    const next = [];
    for (let j = 0; j < intervals.length; j += 1) {
      const iv = intervals[j];
      if (cutB <= iv.a || cutA >= iv.b) {
        next.push(iv);
      } else {
        if (cutA > iv.a + 0.05) next.push({ a: iv.a, b: cutA });
        if (cutB < iv.b - 0.05) next.push({ a: cutB, b: iv.b });
      }
    }
    intervals = next;
    if (intervals.length === 0) break;
  }

  return intervals.filter((iv) => iv.b - iv.a >= minLen);
}

function getConditionShade(condition, rng) {
  const jitter = (rng() - 0.5) * 0.05;
  switch (condition) {
    case 'aged':
      return clamp(0.86 + jitter, 0.78, 0.94);
    case 'damaged':
      return clamp(0.76 + jitter, 0.68, 0.86);
    case 'corroded':
      return clamp(0.68 + jitter, 0.6, 0.78);
    default:
      return clamp(0.96 + jitter, 0.88, 1.04);
  }
}

function pickCondition(rng) {
  const roll = rng();
  if (roll < 0.44) return 'intact';
  if (roll < 0.72) return 'aged';
  if (roll < 0.88) return 'damaged';
  return 'corroded';
}

function pickVentType(rng) {
  const roll = rng();
  if (roll < 0.36) return 'louvered_supply';
  if (roll < 0.64) return 'return_grille';
  if (roll < 0.84) return 'egg_crate';
  return 'damper_hatch';
}

function resolveTintForCondition(condition) {
  if (condition === 'aged') return CEILING_VENT_PALETTE.agedRustTint;
  if (condition === 'corroded') return CEILING_VENT_PALETTE.corrodedRustTint;
  return null;
}

/**
 * Appends a realistic ceiling vent grille (frame + corner fasteners + recessed
 * dark plenum cavity + design-specific louver/grid/hatch details) at `(cx, cz)`.
 * Supports both flush coffer mounts (`mountY = soffitY`) and branch-underside
 * mounts (`mountY = branchBottomY`), strictly preserving `y >= 3.06m`.
 */
function appendVentGrilleGeometry({
  hardwareBoxes,
  cavityBoxes,
  cx,
  cz,
  designType,
  condition,
  mountY,
  rng,
  yaw90 = false,
}) {
  const isDamper = designType === 'damper_hatch';
  const baseW = isDamper ? 0.66 : designType === 'return_grille' ? 0.76 : 0.72;
  const baseD = isDamper ? 0.66 : designType === 'return_grille' ? 0.58 : 0.52;
  const w = yaw90 ? baseD : baseW;
  const d = yaw90 ? baseW : baseD;

  const frameThickness = 0.044;
  const frameDepth = 0.046;
  // Clamp lowest grille element strictly >= CEILING_VENT_CLEARANCE_MIN_Y (3.06m)
  const flangeTopY = Math.max(mountY, CEILING_VENT_CLEARANCE_MIN_Y + frameDepth + 0.015);
  const frameBottomY = flangeTopY - frameDepth;
  const frameCy = frameBottomY + frameDepth * 0.5;
  const shade = getConditionShade(condition, rng);
  const rustTint = resolveTintForCondition(condition);

  // Outer perimeter mounting flange strips (4 sides)
  hardwareBoxes.push(
    {
      cx,
      cy: frameCy,
      cz: cz - d * 0.5 + frameThickness * 0.5,
      sx: w,
      sy: frameDepth,
      sz: frameThickness,
      shade,
      tint: rustTint,
      cullFaces: FACE_TOP,
    },
    {
      cx,
      cy: frameCy,
      cz: cz + d * 0.5 - frameThickness * 0.5,
      sx: w,
      sy: frameDepth,
      sz: frameThickness,
      shade,
      tint: rustTint,
      cullFaces: FACE_TOP,
    },
    {
      cx: cx - w * 0.5 + frameThickness * 0.5,
      cy: frameCy,
      cz,
      sx: frameThickness,
      sy: frameDepth,
      sz: Math.max(0.04, d - frameThickness * 2),
      shade: shade * 0.96,
      tint: rustTint,
      cullFaces: FACE_TOP,
    },
    {
      cx: cx + w * 0.5 - frameThickness * 0.5,
      cy: frameCy,
      cz,
      sx: frameThickness,
      sy: frameDepth,
      sz: Math.max(0.04, d - frameThickness * 2),
      shade: shade * 0.96,
      tint: rustTint,
      cullFaces: FACE_TOP,
    }
  );

  // 4 corner flange bolts / mounting tabs
  const boltOffX = w * 0.5 - frameThickness * 0.45;
  const boltOffZ = d * 0.5 - frameThickness * 0.45;
  const boltY = Math.max(CEILING_VENT_CLEARANCE_MIN_Y + 0.008, frameBottomY - 0.004);
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      hardwareBoxes.push({
        cx: cx + sx * boltOffX,
        cy: boltY,
        cz: cz + sz * boltOffZ,
        sx: 0.022,
        sy: 0.012,
        sz: 0.022,
        shade: shade * 0.85,
        cullFaces: FACE_TOP,
      });
    }
  }

  const innerW = Math.max(0.14, w - frameThickness * 2);
  const innerD = Math.max(0.14, d - frameThickness * 2);

  // Deep matte dark interior cavity backing behind blades / hatch
  cavityBoxes.push({
    cx,
    cy: flangeTopY - 0.012,
    cz,
    sx: innerW + 0.01,
    sy: 0.022,
    sz: innerD + 0.01,
    shade: 0.9,
    cullFaces: FACE_TOP,
  });

  if (designType === 'louvered_supply') {
    const alongX = w >= d;
    const bladeCount = 6;
    const span = alongX ? innerD : innerW;
    const bladeLen = (alongX ? innerW : innerD) - 0.014;
    const missingIdx =
      condition === 'damaged' || condition === 'corroded'
        ? Math.floor(rng() * bladeCount)
        : -1;
    const bentIdx =
      condition === 'damaged'
        ? (missingIdx + 2) % bladeCount
        : -1;

    for (let i = 0; i < bladeCount; i += 1) {
      if (i === missingIdx) continue;
      const t = (i + 0.5) / bladeCount - 0.5;
      const offset = t * (span - 0.04);
      const isBent = i === bentIdx;
      const bladeDrop = isBent ? 0.018 : 0;
      const bladeY = Math.max(
        CEILING_VENT_CLEARANCE_MIN_Y + 0.012,
        frameBottomY + 0.017 - bladeDrop
      );

      hardwareBoxes.push({
        cx: alongX ? cx : cx + offset,
        cy: bladeY,
        cz: alongX ? cz + offset : cz,
        sx: alongX ? bladeLen : 0.018,
        sy: isBent ? 0.032 : 0.024,
        sz: alongX ? 0.018 : bladeLen,
        shade: shade * (0.9 + (i % 2) * 0.06),
        tint: rustTint,
        cullFaces: FACE_TOP,
      });
    }

    // Central structural mullion stiffener bar
    hardwareBoxes.push({
      cx,
      cy: frameBottomY + 0.019,
      cz,
      sx: alongX ? 0.024 : innerW,
      sy: 0.026,
      sz: alongX ? innerD : 0.024,
      shade: shade * 0.92,
      tint: rustTint,
      cullFaces: FACE_TOP,
    });
  } else if (designType === 'return_grille') {
    // 2x2 sub-panel divider cross + horizontal return bars
    const alongX = w >= d;
    hardwareBoxes.push(
      {
        cx,
        cy: frameBottomY + 0.018,
        cz,
        sx: 0.024,
        sy: 0.03,
        sz: innerD,
        shade: shade * 0.94,
        tint: rustTint,
        cullFaces: FACE_TOP,
      },
      {
        cx,
        cy: frameBottomY + 0.018,
        cz,
        sx: innerW,
        sy: 0.03,
        sz: 0.024,
        shade: shade * 0.94,
        tint: rustTint,
        cullFaces: FACE_TOP,
      }
    );

    const barCount = 5;
    const span = alongX ? innerD : innerW;
    const barLen = alongX ? innerW : innerD;
    for (let i = 0; i < barCount; i += 1) {
      const t = (i + 0.5) / barCount - 0.5;
      const offset = t * (span - 0.05);
      if (Math.abs(offset) < 0.03) continue;
      hardwareBoxes.push({
        cx: alongX ? cx : cx + offset,
        cy: frameBottomY + 0.017,
        cz: alongX ? cz + offset : cz,
        sx: alongX ? barLen : 0.014,
        sy: 0.02,
        sz: alongX ? 0.014 : barLen,
        shade: shade * 0.88,
        tint: rustTint,
        cullFaces: FACE_TOP,
      });
    }
  } else if (designType === 'egg_crate') {
    // Criss-cross modular egg-crate diffuser grid
    const barsX = 4;
    const barsZ = 4;
    for (let i = 1; i <= barsX; i += 1) {
      const t = i / (barsX + 1) - 0.5;
      hardwareBoxes.push({
        cx: cx + t * innerW,
        cy: frameBottomY + 0.018,
        cz,
        sx: 0.013,
        sy: 0.024,
        sz: innerD,
        shade: shade * 0.9,
        tint: rustTint,
        cullFaces: FACE_TOP,
      });
    }
    for (let j = 1; j <= barsZ; j += 1) {
      const t = j / (barsZ + 1) - 0.5;
      hardwareBoxes.push({
        cx,
        cy: frameBottomY + 0.018,
        cz: cz + t * innerD,
        sx: innerW,
        sy: 0.024,
        sz: 0.013,
        shade: shade * 0.86,
        tint: rustTint,
        cullFaces: FACE_TOP,
      });
    }
  } else {
    // damper_hatch: solid access door panel with recessed seam, latch & balancing quadrant lever
    const crackedOffset = condition === 'damaged' ? 0.02 : 0;
    const hatchY = Math.max(
      CEILING_VENT_CLEARANCE_MIN_Y + 0.018,
      frameBottomY + 0.016 - crackedOffset
    );
    hardwareBoxes.push({
      cx,
      cy: hatchY,
      cz,
      sx: innerW - 0.028,
      sy: 0.022,
      sz: innerD - 0.028,
      shade: shade * 0.92,
      tint: rustTint,
      cullFaces: FACE_TOP,
    });
    // Twin hinge barrels along one side
    hardwareBoxes.push(
      {
        cx: cx - innerW * 0.44,
        cy: hatchY - 0.008,
        cz: cz - innerD * 0.24,
        sx: 0.032,
        sy: 0.018,
        sz: 0.06,
        shade: shade * 0.8,
        cullFaces: FACE_TOP,
      },
      {
        cx: cx - innerW * 0.44,
        cy: hatchY - 0.008,
        cz: cz + innerD * 0.24,
        sx: 0.032,
        sy: 0.018,
        sz: 0.06,
        shade: shade * 0.8,
        cullFaces: FACE_TOP,
      }
    );
    // Latch handle + external damper balancing quadrant lever tab
    hardwareBoxes.push(
      {
        cx: cx + innerW * 0.36,
        cy: Math.max(CEILING_VENT_CLEARANCE_MIN_Y + 0.01, hatchY - 0.015),
        cz,
        sx: 0.038,
        sy: 0.02,
        sz: 0.11,
        shade: shade * 0.78,
        cullFaces: FACE_TOP,
      },
      {
        cx: cx + innerW * 0.48,
        cy: Math.max(CEILING_VENT_CLEARANCE_MIN_Y + 0.012, frameBottomY + 0.006),
        cz: cz + innerD * 0.28,
        sx: 0.095,
        sy: 0.016,
        sz: 0.028,
        shade: shade * 0.84,
        tint: CEILING_VENT_PALETTE.agedRustTint,
        cullFaces: FACE_TOP,
      }
    );
  }

  return {
    width: w,
    depth: d,
    minY: frameBottomY,
    maxY: flangeTopY,
  };
}

/**
 * Builds the procedural overhead HVAC ductwork network and connected ceiling
 * vent grilles for the maze, honoring structural girders/ribs, elevator shaft
 * cutouts, and P02 overhead hazard decoys.
 */
export function buildCeilingVents(
  maze,
  {
    qualityPreset = DEFAULT_RENDER_QUALITY_PRESET,
    chunkLayout: providedChunkLayout = null,
    excludedCutouts = [],
    overheadDecoys = null,
    worldSeed = null,
  } = {}
) {
  const grid = maze?.grid;
  if (!Array.isArray(grid) || grid.length === 0) return null;
  const rows = grid.length;
  const cols = Array.isArray(grid[0]) ? grid[0].length : 0;
  if (cols === 0) return null;

  const topLeft = gridToWorld(0, 0, maze);
  const bottomRight = gridToWorld(rows - 1, cols - 1, maze);
  if (!topLeft || !bottomRight) return null;

  const presetId = normalizeQualityPreset(qualityPreset);
  const useDetailMaps = shouldUseSurfaceDetailMaps(presetId);
  const useRoughness = shouldUseRoughnessMaps(presetId);
  const useBump = shouldUseBumpMaps(presetId);
  const useLambert = !useDetailMaps;

  const galvSet = getGalvanizedMetalTextureSet(presetId);
  const chunkLayout = providedChunkLayout || createMazeChunkLayout(maze);

  // Isolated deterministic RNG stream (never perturbs maze / P01 / P02 PRNGs)
  const resolvedSeed =
    maze?.seed !== undefined && maze?.seed !== null
      ? maze.seed
      : worldSeed !== undefined && worldSeed !== null
        ? worldSeed
        : `${rows}x${cols}`;
  const rng = createRng(`abyss:ceiling_vents:v2:${hashSeed(resolvedSeed)}`);

  const cfg = MAZE_CEILING_CONFIG;
  const soffitY = cfg.soffitY; // 3.60m
  const beamHalf = cfg.beamWidth * 0.5; // 0.39m

  // Main X-trunks run along girder flanks strictly BELOW 3.36m drop panels and
  // 3.38m transverse ribs while staying comfortably above 3.06m clearance!
  const mainTrunkW = 0.44;
  const mainTrunkH = 0.23;
  const mainTrunkBottomY = 3.12; // 3.12 .. 3.35m (< 3.36m drop panels & 3.38m ribs)
  const mainTrunkCy = mainTrunkBottomY + mainTrunkH * 0.5; // 3.235m

  // Secondary Z-trunks step slightly lower (3.11 .. 3.33m) to pass under ribs
  const crossTrunkW = 0.36;
  const crossTrunkH = 0.22;
  const crossTrunkBottomY = 3.11;
  const crossTrunkCy = crossTrunkBottomY + crossTrunkH * 0.5; // 3.22m

  // Branch ducts feeding individual ceiling grilles
  const branchW = 0.32;
  const branchH = 0.18;
  const branchBottomY = 3.15; // 3.15 .. 3.33m
  const branchCy = branchBottomY + branchH * 0.5; // 3.24m

  const floorWidth = cols * CELL_SIZE;
  const floorDepth = rows * CELL_SIZE;
  const centerX = (topLeft.x + bottomRight.x) * 0.5;
  const centerZ = (topLeft.z + bottomRight.z) * 0.5;
  const innerMinX = centerX - (floorWidth - 0.8) * 0.5;
  const innerMaxX = centerX + (floorWidth - 0.8) * 0.5;
  const innerMinZ = centerZ - (floorDepth - 0.8) * 0.5;
  const innerMaxZ = centerZ + (floorDepth - 0.8) * 0.5;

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

  // Combined horizontal exclusion zones (elevator shafts + overhead P02 decoys)
  const decoyRects = collectOverheadDecoyFootprints(maze, overheadDecoys);
  const allExclusions = [];
  if (Array.isArray(excludedCutouts)) {
    for (let i = 0; i < excludedCutouts.length; i += 1) {
      if (excludedCutouts[i]) allExclusions.push(excludedCutouts[i]);
    }
  }
  for (let i = 0; i < decoyRects.length; i += 1) {
    allExclusions.push(decoyRects[i]);
  }

  const ductBoxes = [];
  const hardwareBoxes = [];
  const cavityBoxes = [];
  const ductTrunks = [];
  const vents = [];

  // Build X boundaries between perpendicular evenColX girders so X-trunks
  // cleanly terminate into girder side faces with bolted beam-sleeve collars.
  const xBays = [];
  let cursorX = innerMinX;
  for (let i = 0; i < evenColXs.length; i += 1) {
    const bMin = evenColXs[i] - beamHalf;
    const bMax = evenColXs[i] + beamHalf;
    if (bMin - cursorX > 0.6) {
      xBays.push({ a: cursorX, b: bMin, hasLeftBeam: i > 0, hasRightBeam: true });
    }
    cursorX = bMax;
  }
  if (innerMaxX - cursorX > 0.6) {
    xBays.push({
      a: cursorX,
      b: innerMaxX,
      hasLeftBeam: evenColXs.length > 0,
      hasRightBeam: false,
    });
  }

  // Build Z boundaries between perpendicular evenRowZ girders for Z-trunks
  const zBays = [];
  let cursorZ = innerMinZ;
  for (let i = 0; i < evenRowZs.length; i += 1) {
    const bMin = evenRowZs[i] - beamHalf;
    const bMax = evenRowZs[i] + beamHalf;
    if (bMin - cursorZ > 0.6) {
      zBays.push({ a: cursorZ, b: bMin, hasNegBeam: i > 0, hasPosBeam: true });
    }
    cursorZ = bMax;
  }
  if (innerMaxZ - cursorZ > 0.6) {
    zBays.push({
      a: cursorZ,
      b: innerMaxZ,
      hasNegBeam: evenRowZs.length > 0,
      hasPosBeam: false,
    });
  }

  // =========================================================================
  // 1. Primary Girder-Flank X-Trunks (y = 3.12..3.35m, below 3.36m drop panels)
  // =========================================================================
  const xTrunkLines = [];
  for (let rIdx = 0; rIdx < evenRowZs.length; rIdx += 1) {
    // Run trunks on every second girder row (or every row on small mazes)
    if (evenRowZs.length >= 4 && rIdx % 2 === 1 && rng() > 0.35) continue;

    const girderZ = evenRowZs[rIdx];
    const side = rIdx % 2 === 0 ? 1 : -1;
    // Offset clear of girder flank (beamHalf 0.39 + 0.24 cantilever gap + half trunk)
    const trunkZ = girderZ + side * (beamHalf + 0.24 + mainTrunkW * 0.5);
    if (trunkZ - mainTrunkW * 0.5 < innerMinZ + 0.15) continue;
    if (trunkZ + mainTrunkW * 0.5 > innerMaxZ - 0.15) continue;

    const lineRecord = { girderZ, side, z: trunkZ, segments: [] };

    for (let bIdx = 0; bIdx < xBays.length; bIdx += 1) {
      const bay = xBays[bIdx];
      const safeSpans = splitSpanAroundExclusions(
        bay.a,
        bay.b,
        trunkZ,
        mainTrunkW * 0.5 + 0.06,
        'x',
        allExclusions,
        0.24,
        0.95
      );

      for (let sIdx = 0; sIdx < safeSpans.length; sIdx += 1) {
        const seg = safeSpans[sIdx];
        const segLen = seg.b - seg.a;
        const segCx = (seg.a + seg.b) * 0.5;
        const shade = 0.92 + (rng() - 0.5) * 0.08;

        // Galvanized sheet-metal rectangular X-trunk body
        ductBoxes.push({
          cx: segCx,
          cy: mainTrunkCy,
          cz: trunkZ,
          sx: segLen,
          sy: mainTrunkH,
          sz: mainTrunkW,
          shade,
        });

        const trunkEntry = {
          axis: 'x',
          girderZ,
          side,
          z: trunkZ,
          x: segCx,
          width: mainTrunkW,
          minX: seg.a,
          maxX: seg.b,
          minZ: trunkZ - mainTrunkW * 0.5,
          maxZ: trunkZ + mainTrunkW * 0.5,
          minY: mainTrunkBottomY,
          maxY: mainTrunkBottomY + mainTrunkH,
        };
        ductTrunks.push(trunkEntry);
        lineRecord.segments.push(trunkEntry);

        // Bolted beam-sleeve escutcheon collars where duct meets perpendicular girders
        if (bay.hasLeftBeam && Math.abs(seg.a - bay.a) < 0.04) {
          hardwareBoxes.push({
            cx: seg.a + 0.032,
            cy: mainTrunkCy,
            cz: trunkZ,
            sx: 0.064,
            sy: mainTrunkH + 0.075,
            sz: mainTrunkW + 0.085,
            shade: 0.78,
            cullFaces: FACE_NEG_X,
          });
        }
        if (bay.hasRightBeam && Math.abs(seg.b - bay.b) < 0.04) {
          hardwareBoxes.push({
            cx: seg.b - 0.032,
            cy: mainTrunkCy,
            cz: trunkZ,
            sx: 0.064,
            sy: mainTrunkH + 0.075,
            sz: mainTrunkW + 0.085,
            shade: 0.78,
            cullFaces: FACE_POS_X,
          });
        }

        // Slip-joint standing flanges + trapeze hanger cradles + lateral girder brackets
        const jointStep = 2.2;
        const count = Math.max(1, Math.floor(segLen / jointStep));
        for (let k = 1; k <= count; k += 1) {
          const jx = seg.a + (k * segLen) / (count + 1);
          // Standing flange collar
          hardwareBoxes.push({
            cx: jx,
            cy: mainTrunkCy,
            cz: trunkZ,
            sx: 0.045,
            sy: mainTrunkH + 0.048,
            sz: mainTrunkW + 0.056,
            shade: 0.82,
          });

          // Trapeze hanger rods + soffit anchor plates + bottom angle-iron cradle (y >= 3.095m)
          const hangerBottomY = mainTrunkBottomY - 0.022; // 3.098m >= 3.06m
          const rodH = soffitY - hangerBottomY;
          const rodCy = hangerBottomY + rodH * 0.5;
          const rodOffZ = mainTrunkW * 0.5 + 0.035;
          hardwareBoxes.push(
            {
              cx: jx,
              cy: hangerBottomY + 0.011,
              cz: trunkZ,
              sx: 0.042,
              sy: 0.022,
              sz: mainTrunkW + 0.11,
              shade: 0.74,
            },
            {
              cx: jx,
              cy: rodCy,
              cz: trunkZ - rodOffZ,
              sx: 0.02,
              sy: rodH,
              sz: 0.02,
              shade: 0.72,
              cullFaces: FACE_TOP,
            },
            {
              cx: jx,
              cy: rodCy,
              cz: trunkZ + rodOffZ,
              sx: 0.02,
              sy: rodH,
              sz: 0.02,
              shade: 0.72,
              cullFaces: FACE_TOP,
            },
            // Lateral cantilever bracket arm tying trunk to concrete girder flank
            {
              cx: jx,
              cy: mainTrunkBottomY + 0.02,
              cz: girderZ + side * (beamHalf + 0.12),
              sx: 0.04,
              sy: 0.04,
              sz: 0.25,
              shade: 0.76,
            }
          );
        }
      }
    }

    if (lineRecord.segments.length > 0) {
      xTrunkLines.push(lineRecord);
    }
  }

  // =========================================================================
  // 2. Secondary Girder-Flank Z-Trunks & Stepped X/Z Cross-Plenum Manifolds
  // =========================================================================
  for (let cIdx = 0; cIdx < evenColXs.length; cIdx += 1) {
    if (evenColXs.length >= 3 && cIdx % 2 === 1 && rng() > 0.3) continue;

    const girderX = evenColXs[cIdx];
    const side = cIdx % 2 === 0 ? 1 : -1;
    const trunkX = girderX + side * (beamHalf + 0.22 + crossTrunkW * 0.5);
    if (trunkX - crossTrunkW * 0.5 < innerMinX + 0.15) continue;
    if (trunkX + crossTrunkW * 0.5 > innerMaxX - 0.15) continue;

    for (let bIdx = 0; bIdx < zBays.length; bIdx += 1) {
      const bay = zBays[bIdx];
      const safeSpans = splitSpanAroundExclusions(
        bay.a,
        bay.b,
        trunkX,
        crossTrunkW * 0.5 + 0.06,
        'z',
        allExclusions,
        0.24,
        0.95
      );

      for (let sIdx = 0; sIdx < safeSpans.length; sIdx += 1) {
        const seg = safeSpans[sIdx];
        const segLen = seg.b - seg.a;
        const segCz = (seg.a + seg.b) * 0.5;
        const shade = 0.89 + (rng() - 0.5) * 0.07;

        ductBoxes.push({
          cx: trunkX,
          cy: crossTrunkCy,
          cz: segCz,
          sx: crossTrunkW,
          sy: crossTrunkH,
          sz: segLen,
          shade,
        });

        ductTrunks.push({
          axis: 'z',
          girderX,
          side,
          x: trunkX,
          z: segCz,
          width: crossTrunkW,
          minX: trunkX - crossTrunkW * 0.5,
          maxX: trunkX + crossTrunkW * 0.5,
          minZ: seg.a,
          maxZ: seg.b,
          minY: crossTrunkBottomY,
          maxY: crossTrunkBottomY + crossTrunkH,
        });

        // Beam-sleeve escutcheon collars at girder faces
        if (bay.hasNegBeam && Math.abs(seg.a - bay.a) < 0.04) {
          hardwareBoxes.push({
            cx: trunkX,
            cy: crossTrunkCy,
            cz: seg.a + 0.03,
            sx: crossTrunkW + 0.075,
            sy: crossTrunkH + 0.07,
            sz: 0.06,
            shade: 0.77,
            cullFaces: FACE_NEG_Z,
          });
        }
        if (bay.hasPosBeam && Math.abs(seg.b - bay.b) < 0.04) {
          hardwareBoxes.push({
            cx: trunkX,
            cy: crossTrunkCy,
            cz: seg.b - 0.03,
            sx: crossTrunkW + 0.075,
            sy: crossTrunkH + 0.07,
            sz: 0.06,
            shade: 0.77,
            cullFaces: FACE_POS_Z,
          });
        }

        // Standing flange & trapeze hanger at midpoint
        const hangerBottomY = crossTrunkBottomY - 0.02; // 3.09m >= 3.06m
        const rodH = soffitY - hangerBottomY;
        const rodCy = hangerBottomY + rodH * 0.5;
        const rodOffX = crossTrunkW * 0.5 + 0.032;
        hardwareBoxes.push(
          {
            cx: trunkX,
            cy: crossTrunkCy,
            cz: segCz,
            sx: crossTrunkW + 0.05,
            sy: crossTrunkH + 0.045,
            sz: 0.042,
            shade: 0.8,
          },
          {
            cx: trunkX,
            cy: hangerBottomY + 0.01,
            cz: segCz,
            sx: crossTrunkW + 0.1,
            sy: 0.02,
            sz: 0.04,
            shade: 0.74,
          },
          {
            cx: trunkX - rodOffX,
            cy: rodCy,
            cz: segCz,
            sx: 0.02,
            sy: rodH,
            sz: 0.02,
            shade: 0.72,
            cullFaces: FACE_TOP,
          },
          {
            cx: trunkX + rodOffX,
            cy: rodCy,
            cz: segCz,
            sx: 0.02,
            sy: rodH,
            sz: 0.02,
            shade: 0.72,
            cullFaces: FACE_TOP,
          }
        );

        // Stepped flanged X/Z cross-plenum manifold + 4 corner gussets at intersections
        for (let lx = 0; lx < xTrunkLines.length; lx += 1) {
          const xLine = xTrunkLines[lx];
          if (xLine.z < seg.a + 0.25 || xLine.z > seg.b - 0.25) continue;
          let crossesX = false;
          for (let sx = 0; sx < xLine.segments.length; sx += 1) {
            const xSeg = xLine.segments[sx];
            if (trunkX >= xSeg.minX + 0.2 && trunkX <= xSeg.maxX - 0.2) {
              crossesX = true;
              break;
            }
          }
          if (!crossesX) continue;

          const plenumW = crossTrunkW + 0.12;
          const plenumD = mainTrunkW + 0.12;
          const plenumBottomY = Math.max(CEILING_VENT_CLEARANCE_MIN_Y + 0.03, 3.095);
          const plenumH = 0.27;
          ductBoxes.push({
            cx: trunkX,
            cy: plenumBottomY + plenumH * 0.5,
            cz: xLine.z,
            sx: plenumW,
            sy: plenumH,
            sz: plenumD,
            shade: 0.86,
          });
          // 4 corner reinforcement gusset angles
          for (const gx of [-1, 1]) {
            for (const gz of [-1, 1]) {
              hardwareBoxes.push({
                cx: trunkX + gx * (plenumW * 0.5 + 0.02),
                cy: plenumBottomY + plenumH * 0.5,
                cz: xLine.z + gz * (plenumD * 0.5 + 0.02),
                sx: 0.055,
                sy: plenumH + 0.02,
                sz: 0.055,
                shade: 0.75,
              });
            }
          }
        }
      }
    }
  }

  // =========================================================================
  // 3. Connected Branch Runs + 4 Architectural Ceiling Vent Grilles
  // =========================================================================
  const isClearOfBeams = (x, z, halfW, halfD) => {
    for (let i = 0; i < evenRowZs.length; i += 1) {
      if (Math.abs(z - evenRowZs[i]) < beamHalf + halfD + 0.08) return false;
    }
    for (let i = 0; i < evenColXs.length; i += 1) {
      if (Math.abs(x - evenColXs[i]) < beamHalf + halfW + 0.08) return false;
    }
    return true;
  };

  const isClearOfExistingVents = (x, z, minSep = 1.65) => {
    for (let i = 0; i < vents.length; i += 1) {
      const v = vents[i];
      if (Math.hypot(x - v.x, z - v.z) < minSep) return false;
    }
    return true;
  };

  // Find nearest X-trunk segment that can feed a given corridor cell `(wx, wz)`
  const findNearestXTrunkSegment = (wx, wz) => {
    let best = null;
    let bestDist = Infinity;
    for (let i = 0; i < ductTrunks.length; i += 1) {
      const t = ductTrunks[i];
      if (t.axis !== 'x') continue;
      if (wx < t.minX + 0.35 || wx > t.maxX - 0.35) continue;
      const dz = Math.abs(wz - t.z);
      if (dz < bestDist && dz <= CELL_SIZE * 1.15) {
        bestDist = dz;
        best = t;
      }
    }
    return best;
  };

  const isNearSpecialCell = (r, c, target) => {
    if (!target || !Number.isInteger(target.row) || !Number.isInteger(target.col)) {
      return false;
    }
    return Math.abs(r - target.row) <= 1 && Math.abs(c - target.col) <= 1;
  };

  for (let r = 1; r < rows - 1; r += 1) {
    for (let c = 1; c < cols - 1; c += 1) {
      if (grid[r][c] !== CELL_TYPES.PATH) continue;
      if (isNearSpecialCell(r, c, maze.start) || isNearSpecialCell(r, c, maze.exit)) {
        continue;
      }

      // Target ~34% of walkable corridor cells for balanced industrial density
      if (rng() > 0.34) continue;

      const wp = gridToWorld(r, c, maze);
      if (!wp) continue;

      const designType = pickVentType(rng);
      const condition = pickCondition(rng);
      const yaw90 = rng() < 0.45;
      const approxHalf = 0.42;

      // Prefer mounting in an open sub-coffer offset away from odd-row ribs (ribHalf 0.21m)
      const isOddRow = r % 2 === 1;
      const offsetSign = rng() < 0.5 ? -1 : 1;
      const candZ = isOddRow ? wp.z + offsetSign * 0.92 : wp.z + offsetSign * 0.58;
      const candX = wp.x + (rng() - 0.5) * 0.52;

      if (
        candX - approxHalf < innerMinX + 0.2 ||
        candX + approxHalf > innerMaxX - 0.2 ||
        candZ - approxHalf < innerMinZ + 0.2 ||
        candZ + approxHalf > innerMaxZ - 0.2
      ) {
        continue;
      }
      if (!isClearOfBeams(candX, candZ, approxHalf, approxHalf)) continue;
      if (
        rectOverlapsAnyCutout(
          candX - approxHalf,
          candX + approxHalf,
          candZ - approxHalf,
          candZ + approxHalf,
          allExclusions,
          0.32
        )
      ) {
        continue;
      }
      if (!isClearOfExistingVents(candX, candZ, 2.2)) continue;

      // Check whether this grille sits directly on/near an X-trunk (branch-underside
      // mount) or in an open coffer connected via T-takeoff -> reducer -> branch -> boot
      const parentTrunk = findNearestXTrunkSegment(candX, candZ);
      let mountStyle = 'coffer_flush';
      let mountY = soffitY - 0.04; // 3.56m flush soffit mount
      let vx = candX;
      let vz = candZ;

      if (parentTrunk) {
        const dzToTrunk = vz - parentTrunk.z;
        const absDz = Math.abs(dzToTrunk);

        if (absDz < mainTrunkW * 0.5 + 0.46) {
          // Mount directly under a short stub plenum on the X-trunk underside
          vx = clamp(candX, parentTrunk.minX + 0.55, parentTrunk.maxX - 0.55);
          vz = parentTrunk.z;
          mountStyle = 'trunk_underside';
          mountY = mainTrunkBottomY + 0.008; // 3.128m -> grille bottom >= 3.075m
        } else {
          // Plumb a real connected branch duct from the X-trunk to the grille!
          const dirZ = dzToTrunk >= 0 ? 1 : -1;
          const takeoffZ = parentTrunk.z + dirZ * (mainTrunkW * 0.5);
          const reducerLen = 0.22;
          const branchStartZ = takeoffZ + dirZ * reducerLen;
          const branchEndZ = vz;
          const branchRunZ = Math.abs(branchEndZ - branchStartZ);

          // Ensure the branch run doesn't cross any cutout or overhead decoy
          const bMinZ = Math.min(takeoffZ, branchEndZ) - branchW * 0.5;
          const bMaxZ = Math.max(takeoffZ, branchEndZ) + branchW * 0.5;
          const branchClear = !rectOverlapsAnyCutout(
            vx - branchW * 0.5,
            vx + branchW * 0.5,
            bMinZ,
            bMaxZ,
            allExclusions,
            0.18
          );

          if (branchClear && branchRunZ >= 0.24) {
            const branchShade = 0.91 + (rng() - 0.5) * 0.06;
            // 1. T-takeoff flanged collar on main trunk wall
            hardwareBoxes.push({
              cx: vx,
              cy: branchCy,
              cz: takeoffZ + dirZ * 0.025,
              sx: branchW + 0.09,
              sy: branchH + 0.07,
              sz: 0.05,
              shade: 0.78,
            });
            // 2. Stepped concentric reducer housing
            ductBoxes.push({
              cx: vx,
              cy: branchCy,
              cz: takeoffZ + dirZ * (reducerLen * 0.5),
              sx: branchW + 0.04,
              sy: branchH + 0.025,
              sz: reducerLen,
              shade: branchShade * 0.95,
            });
            // 3. Z-branch duct run
            ductBoxes.push({
              cx: vx,
              cy: branchCy,
              cz: (branchStartZ + branchEndZ) * 0.5,
              sx: branchW,
              sy: branchH,
              sz: branchRunZ,
              shade: branchShade,
            });

            // Optional 90-deg mitered elbow + short X-branch jog when room permits
            const elbowJog = (rng() < 0.35 ? (rng() < 0.5 ? -1 : 1) * 0.42 : 0);
            if (
              elbowJog !== 0 &&
              isClearOfBeams(vx + elbowJog, vz, approxHalf, approxHalf) &&
              !rectOverlapsAnyCutout(
                vx + elbowJog - approxHalf,
                vx + elbowJog + approxHalf,
                vz - approxHalf,
                vz + approxHalf,
                allExclusions,
                0.26
              ) &&
              isClearOfExistingVents(vx + elbowJog, vz, 2.0)
            ) {
              // Mitered 90-degree elbow box
              hardwareBoxes.push({
                cx: vx,
                cy: branchCy,
                cz: vz,
                sx: branchW + 0.05,
                sy: branchH + 0.04,
                sz: branchW + 0.05,
                shade: 0.8,
              });
              const jogCx = vx + elbowJog * 0.5;
              ductBoxes.push({
                cx: jogCx,
                cy: branchCy,
                cz: vz,
                sx: Math.abs(elbowJog),
                sy: branchH,
                sz: branchW,
                shade: branchShade * 0.97,
              });
              vx += elbowJog;
            }

            // 4. Galvanized upper plenum boot rising up to soffit or holding underside grille
            const useBranchUnderside = designType !== 'damper_hatch' && rng() < 0.35;
            if (useBranchUnderside) {
              mountStyle = 'branch_underside';
              mountY = branchBottomY + 0.008; // 3.158m -> grille bottom >= 3.105m
              ductBoxes.push({
                cx: vx,
                cy: branchCy + 0.01,
                cz: vz,
                sx: 0.78,
                sy: branchH + 0.04,
                sz: 0.62,
                shade: branchShade * 0.93,
              });
            } else {
              // Vertical riser plenum boot from branch duct up to soffit grille
              const bootBottomY = branchBottomY;
              const bootTopY = soffitY;
              const bootH = bootTopY - bootBottomY;
              ductBoxes.push({
                cx: vx,
                cy: bootBottomY + bootH * 0.5,
                cz: vz,
                sx: 0.74,
                sy: bootH,
                sz: 0.56,
                shade: branchShade * 0.92,
                cullFaces: FACE_TOP,
              });
              mountStyle = 'coffer_flush';
              mountY = bootBottomY + 0.012;
            }
          } else {
            // Standalone flush soffit plenum boot when branch path is blocked
            const bootH = 0.12;
            ductBoxes.push({
              cx: vx,
              cy: soffitY - bootH * 0.5,
              cz: vz,
              sx: 0.74,
              sy: bootH,
              sz: 0.56,
              shade: 0.88,
              cullFaces: FACE_TOP,
            });
            mountY = soffitY - bootH + 0.01;
          }
        }
      } else {
        // Standalone flush soffit plenum boot in bays without an adjacent X-trunk
        const bootH = 0.12;
        ductBoxes.push({
          cx: vx,
          cy: soffitY - bootH * 0.5,
          cz: vz,
          sx: 0.74,
          sy: bootH,
          sz: 0.56,
          shade: 0.88,
          cullFaces: FACE_TOP,
        });
        mountY = soffitY - bootH + 0.01;
      }

      const geomInfo = appendVentGrilleGeometry({
        hardwareBoxes,
        cavityBoxes,
        cx: vx,
        cz: vz,
        designType,
        condition,
        mountY,
        rng,
        yaw90,
      });

      vents.push({
        id: `vent_${r}_${c}_${vents.length}`,
        row: r,
        col: c,
        x: vx,
        y: geomInfo.minY,
        z: vz,
        width: geomInfo.width,
        depth: geomInfo.depth,
        minY: geomInfo.minY,
        maxY: geomInfo.maxY,
        designType,
        type: designType,
        condition,
        mountStyle,
        yaw90,
      });
    }
  }

  // =========================================================================
  // 4. Create Tiered Materials & Spatially Chunked Merged Mesh Layers
  // =========================================================================
  const ductMat = createTieredMaterial(
    {
      color: CEILING_VENT_PALETTE.ductGalvanized,
      map: galvSet.map,
      roughnessMap: useRoughness ? galvSet.roughnessMap : null,
      bumpMap: useBump ? galvSet.bumpMap : null,
      bumpScale: useBump ? 0.018 : 0,
      roughness: 0.62,
      metalness: 0.58,
      vertexColors: true,
    },
    { useLambert }
  );

  const hardwareMat = createTieredMaterial(
    {
      color: CEILING_VENT_PALETTE.ductHardware,
      map: galvSet.map,
      roughnessMap: useRoughness ? galvSet.roughnessMap : null,
      bumpMap: useBump ? galvSet.bumpMap : null,
      bumpScale: useBump ? 0.014 : 0,
      roughness: 0.72,
      metalness: 0.46,
      vertexColors: true,
    },
    { useLambert }
  );

  const cavityMat = createTieredMaterial(
    {
      color: CEILING_VENT_PALETTE.ventCavity,
      roughness: 0.98,
      metalness: 0.02,
      vertexColors: true,
    },
    { useLambert }
  );

  const receiveShadow = !useLambert;
  const ductsNode = buildMergedVentBoxLayer(
    ductBoxes,
    'maze-ceiling-ducts',
    ductMat,
    chunkLayout,
    2.2,
    receiveShadow,
    true
  );
  const hardwareNode = buildMergedVentBoxLayer(
    hardwareBoxes,
    'maze-ceiling-duct-hardware',
    hardwareMat,
    chunkLayout,
    1.4,
    receiveShadow,
    true
  );
  const cavityNode = buildMergedVentBoxLayer(
    cavityBoxes,
    'maze-ceiling-vent-cavities',
    cavityMat,
    chunkLayout,
    1.4,
    false,
    true
  );

  const group = new THREE.Group();
  group.name = 'maze-ceiling-vents-group';
  if (ductsNode) group.add(ductsNode);
  if (hardwareNode) group.add(hardwareNode);
  if (cavityNode) group.add(cavityNode);

  group.userData = {
    isCeilingVents: true,
    qualityPreset: presetId,
    clearanceMinY: CEILING_VENT_CLEARANCE_MIN_Y,
    vents,
    ventMetadata: vents,
    ductTrunks,
    ductsNode,
    ductMesh: ductsNode,
    hardwareNode,
    ductHardwareMesh: hardwareNode,
    cavityNode,
    ventCavityMesh: cavityNode,
    ductMat,
    hardwareMat,
    cavityMat,
    ductBoxCount: ductBoxes.length,
    hardwareBoxCount: hardwareBoxes.length,
    cavityBoxCount: cavityBoxes.length,
  };

  return group;
}

/**
 * Live quality-preset synchronization for ceiling ventilation ductwork & grilles
 * without rebuilding geometry. Keeps all vent grilles visible across all three
 * presets while upgrading Lambert -> Standard+roughness -> Standard+roughness+bump.
 */
export function syncCeilingVentsQuality(
  ventsGroup,
  qualityPreset = DEFAULT_RENDER_QUALITY_PRESET
) {
  if (!ventsGroup?.userData?.isCeilingVents) return false;
  const presetId = normalizeQualityPreset(qualityPreset);
  const useDetailMaps = shouldUseSurfaceDetailMaps(presetId);
  const useRoughness = shouldUseRoughnessMaps(presetId);
  const useBump = shouldUseBumpMaps(presetId);
  const useLambert = !useDetailMaps;

  const galvSet = getGalvanizedMetalTextureSet(presetId);
  const ud = ventsGroup.userData;

  const updateTieredMat = (baseMat, bumpScale) => {
    if (!baseMat) return null;
    const activeMat = getMaterialForQualityTier(baseMat, useLambert);
    if (!activeMat) return null;

    if ('map' in activeMat) {
      activeMat.map = galvSet.map;
    }
    if ('roughnessMap' in activeMat) {
      activeMat.roughnessMap = useRoughness ? galvSet.roughnessMap : null;
    }
    if ('bumpMap' in activeMat) {
      activeMat.bumpMap = useBump ? galvSet.bumpMap : null;
      activeMat.bumpScale = useBump ? bumpScale : 0;
    }
    activeMat.needsUpdate = true;
    return activeMat;
  };

  const activeDuctMat = updateTieredMat(ud.ductMat, 0.018);
  const activeHardwareMat = updateTieredMat(ud.hardwareMat, 0.014);
  const activeCavityMat = ud.cavityMat
    ? getMaterialForQualityTier(ud.cavityMat, useLambert)
    : null;

  const wantReceiveShadow = !useLambert;

  if (ud.ductsNode) {
    applyMaterialTierToObject3D(ud.ductsNode, useLambert);
    ud.ductsNode.traverse((child) => {
      if (child.isMesh) {
        if (activeDuctMat) child.material = activeDuctMat;
        child.receiveShadow = wantReceiveShadow;
      }
    });
  }
  if (ud.hardwareNode) {
    ud.hardwareNode.visible = true;
    applyMaterialTierToObject3D(ud.hardwareNode, useLambert);
    ud.hardwareNode.traverse((child) => {
      if (child.isMesh) {
        if (activeHardwareMat) child.material = activeHardwareMat;
        child.receiveShadow = wantReceiveShadow;
      }
    });
  }
  if (ud.cavityNode) {
    applyMaterialTierToObject3D(ud.cavityNode, useLambert);
    ud.cavityNode.traverse((child) => {
      if (child.isMesh) {
        if (activeCavityMat) child.material = activeCavityMat;
        child.receiveShadow = false;
      }
    });
  }

  ud.qualityPreset = presetId;
  return true;
}

export function disposeCeilingVents(ventsGroup) {
  if (!ventsGroup) return;

  const disposedGeos = new Set();
  const disposedMats = new Set();
  const ud = ventsGroup.userData || {};

  ventsGroup.traverse((child) => {
    if (child.geometry && !isSharedResource(child.geometry) && !disposedGeos.has(child.geometry)) {
      disposedGeos.add(child.geometry);
      child.geometry.dispose();
    }
    if (child.material) {
      const mats = Array.isArray(child.material) ? child.material : [child.material];
      for (let i = 0; i < mats.length; i += 1) {
        const m = mats[i];
        if (!m || isSharedResource(m) || disposedMats.has(m)) continue;
        disposedMats.add(m);
        disposeMaterialWithTierPeer(m);
      }
    }
  });

  for (const key of ['ductMat', 'hardwareMat', 'cavityMat']) {
    const m = ud[key];
    if (m && !isSharedResource(m) && !disposedMats.has(m)) {
      disposedMats.add(m);
      disposeMaterialWithTierPeer(m);
    }
  }

  if (ventsGroup.parent) {
    ventsGroup.parent.remove(ventsGroup);
  }
  ventsGroup.clear();

  ud.ductsNode = null;
  ud.ductMesh = null;
  ud.hardwareNode = null;
  ud.ductHardwareMesh = null;
  ud.cavityNode = null;
  ud.ventCavityMesh = null;
  ud.ductMat = null;
  ud.hardwareMat = null;
  ud.cavityMat = null;
  ud.vents = null;
  ud.ventMetadata = null;
  ud.ductTrunks = null;
}
